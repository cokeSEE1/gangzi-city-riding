/**
 * 成都开放世界自适应声景与动态配乐系统（无手动切台 UI，全状态自动响应）
 * - 底层环境声床：连续动态风声（随速度/高度变化）+ 远方城市微鸣 + 白天鸟鸣 / 黄昏晚风与虫鸣 + 电动车/鲸鱼飞机轻微运行音
 * - 动态配乐层（98 BPM 轻柔 Swing）：
 *   1. 白天漫游：明快 City-Pop / 轻爵士（Fmaj7 → Em7 → Dm7 → Cmaj7），随速度增减鼓组与五声弹拨旋律
 *   2. 黄昏漫游（按 T）：无缝切至温暖慵懒 Lo-fi（Fm9 → Dbmaj7 → Bbm7 → C7sus4）
 *   3. 鲸鱼飞机高空（>= 10m）：鼓组退场，切换空灵宽阔 Dream Synth Pad + 漂浮铃音琶音（Cmaj9 → Am9 → Fmaj7 → G6）
 * - 智能混音：步行更轻柔、骑行/飙车更通透、进入 4S 展厅室内自动加温暖低通滤镜
 * - 可选外挂覆盖：若存在 public/audio/world-bgm.mp3（严格校验 audio/*），优先循环播放该 MP3 并保留动态混音与环境声床
 */

const BPM = 98;
const STEPS_PER_BAR = 16;
const TOTAL_BARS = 8;
const SIXTEENTH_SEC = 60 / BPM / 4; // ~0.15306s
const SWING_OFFSET = 0.018;

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// 1. 白天晴朗成都：Fmaj7 → Em7 → Dm7 → Cmaj7
const DAY_CHORDS = [
  { root: 41, notes: [53, 57, 60, 64, 67] },
  { root: 40, notes: [52, 55, 59, 62, 67] },
  { root: 38, notes: [50, 53, 57, 60, 64] },
  { root: 36, notes: [48, 52, 55, 59, 62] },
];

// 2. 黄昏日落成都：Fm9 → Dbmaj7 → Bbm7 → C7sus4
const SUNSET_CHORDS = [
  { root: 41, notes: [53, 56, 60, 63, 67] },
  { root: 37, notes: [49, 53, 56, 60, 63] },
  { root: 34, notes: [46, 49, 53, 56, 60] },
  { root: 36, notes: [48, 53, 55, 58, 62] },
];

// 3. 高空鲸鱼飞行：Cmaj9 → Am9 → Fmaj7 → G6
const SKY_CHORDS = [
  { root: 36, notes: [48, 55, 59, 62, 64] },
  { root: 33, notes: [45, 52, 55, 59, 64] },
  { root: 41, notes: [53, 57, 60, 64, 67] },
  { root: 43, notes: [55, 59, 62, 64, 67] },
];

// C 大调五声/自然音阶明快点缀（白天骑行）
const DAY_MELODY = new Map([
  [2, 76], [6, 79], [10, 84], [14, 81],
  [18, 79], [22, 76], [26, 74], [30, 76],
  [34, 72], [38, 76], [42, 79], [46, 81],
  [50, 79], [54, 74], [58, 72], [62, 76],
  [66, 84], [70, 81], [74, 79], [78, 76],
  [82, 79], [86, 83], [90, 84], [94, 86],
  [98, 84], [102, 81], [106, 79], [110, 76],
  [114, 74], [118, 76], [122, 79], [126, 72],
]);

// F 小调五声慵懒旋律（黄昏慢游）
const SUNSET_MELODY = new Map([
  [2, 75], [8, 72], [12, 70],
  [18, 68], [24, 72], [28, 75],
  [34, 73], [40, 72], [44, 68],
  [50, 70], [56, 72], [60, 67],
  [66, 79], [72, 75], [76, 72],
  [82, 73], [88, 75], [92, 77],
  [98, 75], [104, 73], [108, 72],
  [114, 70], [120, 67], [124, 68],
]);

// 高空漂浮铃音琶音（鲸鱼飞机）
const SKY_ARP_OFFSETS = [0, 7, 12, 14, 16, 14, 12, 7];

export class WorldAudioSystem {
  constructor({ mp3Url = '/audio/world-bgm.mp3' } = {}) {
    this.mp3Url = mp3Url;

    this.ctx = null;
    this.masterGain = null;
    this.compressor = null;
    this.ambienceBus = null;
    this.sfxBus = null;
    this.vehicleBus = null;
    this.vehicleIndoorFilter = null;
    this.musicBus = null;
    this.musicFilter = null;
    this.musicGain = null;
    this.musicDuckGain = null;
    this.reverbSend = null;
    this.delaySend = null;

    this._noiseBuffer = null;
    this._windSource = null;
    this._windFilter = null;
    this._windGain = null;
    this._citySource = null;
    this._cityFilter = null;
    this._cityGain = null;

    this._mp3ProbePromise = null;
    this._mp3Available = null;
    this._audioEl = null;
    this._mediaSource = null;

    this.started = false;
    this.muted = false;
    this._schedulerId = null;
    this._nextNoteTime = 0;
    this._currentStep = 0;
    this._wildlifeTimer = 3.5;

    // 实时状态（由 update(dt, state) 驱动）
    this._state = {
      speedRatio: 0,
      altitude: 0,
      timeOfDay: 'day',
      isMounted: false,
      vehicleCategory: null,
      isWhalePlane: false,
      inShowroom: false,
    };
    this._grooveEnergy = 0.25;
    this._melodyEnergy = 0.3;

    this._unlockListener = () => {
      if (this.started && this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    };
  }

  async _probeMp3() {
    if (this._mp3Available !== null) return this._mp3Available;
    if (!this._mp3ProbePromise) {
      this._mp3ProbePromise = fetch(this.mp3Url, { method: 'HEAD' })
        .then((res) => {
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          this._mp3Available = Boolean(res.ok && ct.startsWith('audio/'));
          return this._mp3Available;
        })
        .catch(() => {
          this._mp3Available = false;
          return false;
        });
    }
    return this._mp3ProbePromise;
  }

  _createLoopingPinkNoise(ctx, durationSec = 4.0) {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.08) * 0.65;
    }
    // 交叉淡入淡出首尾，避免循环爆音
    const fadeLen = Math.min(2048, Math.floor(length * 0.05));
    for (let i = 0; i < fadeLen; i++) {
      const t = i / fadeLen;
      data[i] = data[i] * t + data[length - fadeLen + i] * (1 - t);
    }
    return buffer;
  }

  _createReverbBuffer(ctx, durationSec = 2.0) {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const decay = Math.pow(1 - i / length, 2.5);
        data[i] = (Math.random() * 2 - 1) * decay;
      }
    }
    return buffer;
  }

  _ensureGraph() {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;

    const ctx = new AC();
    this.ctx = ctx;
    this._noiseBuffer = this._createLoopingPinkNoise(ctx, 4.0);

    // 总线：压缩器 -> masterGain -> destination
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 18;
    compressor.ratio.value = 3.0;
    compressor.attack.value = 0.01;
    compressor.release.value = 0.22;
    this.compressor = compressor;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0.0001 : 0.86;

    compressor.connect(this.masterGain);
    this.masterGain.connect(ctx.destination);

    // 0. 公共 SFX 与载具总线（共享同一 AudioContext 与母带压缩）
    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = 0.92;
    this.sfxBus.connect(compressor);

    this.vehicleIndoorFilter = ctx.createBiquadFilter();
    this.vehicleIndoorFilter.type = 'lowpass';
    this.vehicleIndoorFilter.frequency.value = 16000;
    this.vehicleIndoorFilter.Q.value = 0.65;

    this.vehicleBus = ctx.createGain();
    this.vehicleBus.gain.value = 0.88;
    this.vehicleBus.connect(this.vehicleIndoorFilter);
    this.vehicleIndoorFilter.connect(compressor);

    // 1. 环境声床总线（仅在 start() 后才淡入环境音）
    this.ambienceBus = ctx.createGain();
    this.ambienceBus.gain.value = 0.0001;
    this.ambienceBus.connect(compressor);

    // 2. 自适应配乐总线：musicBus -> musicFilter -> musicGain -> musicDuckGain -> compressor
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0.9;

    this.musicFilter = ctx.createBiquadFilter();
    this.musicFilter.type = 'lowpass';
    this.musicFilter.frequency.value = 3400;
    this.musicFilter.Q.value = 0.65;

    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = 0.0001;

    this.musicDuckGain = ctx.createGain();
    this.musicDuckGain.gain.value = 1.0;

    this.musicBus.connect(this.musicFilter);
    this.musicFilter.connect(this.musicGain);
    this.musicGain.connect(this.musicDuckGain);
    this.musicDuckGain.connect(compressor);

    // 3. 共享空间混响（接入 musicFilter 之后或 musicBus 之内，随室内低通一起变化）
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.32;
    const revLp = ctx.createBiquadFilter();
    revLp.type = 'lowpass';
    revLp.frequency.value = 3800;
    const convolver = ctx.createConvolver();
    convolver.buffer = this._createReverbBuffer(ctx, 2.0);
    this.reverbSend.connect(revLp);
    revLp.connect(convolver);
    convolver.connect(this.musicBus);

    // 4. 柔和立体声延迟（用于鲸鱼飞机空灵铃音 & 轻点缀）
    this.delaySend = ctx.createGain();
    this.delaySend.gain.value = 0.26;
    const delay = ctx.createDelay(1.0);
    delay.delayTime.value = 0.38;
    const delayLp = ctx.createBiquadFilter();
    delayLp.type = 'lowpass';
    delayLp.frequency.value = 2200;
    const delayFb = ctx.createGain();
    delayFb.gain.value = 0.28;
    const delayOut = ctx.createGain();
    delayOut.gain.value = 0.5;
    this.delaySend.connect(delay);
    delay.connect(delayLp);
    delayLp.connect(delayFb);
    delayFb.connect(delay);
    delayLp.connect(delayOut);
    delayOut.connect(this.musicBus);

    // 连续声源 A：动态风声
    this._windSource = ctx.createBufferSource();
    this._windSource.buffer = this._noiseBuffer;
    this._windSource.loop = true;
    this._windFilter = ctx.createBiquadFilter();
    this._windFilter.type = 'bandpass';
    this._windFilter.frequency.value = 360;
    this._windFilter.Q.value = 0.9;
    this._windGain = ctx.createGain();
    this._windGain.gain.value = 0.015;
    this._windSource.connect(this._windFilter).connect(this._windGain).connect(this.ambienceBus);
    this._windSource.start();

    // 连续声源 B：远方城市底噪（温暖低频空气感）
    this._citySource = ctx.createBufferSource();
    this._citySource.buffer = this._noiseBuffer;
    this._citySource.loop = true;
    this._cityFilter = ctx.createBiquadFilter();
    this._cityFilter.type = 'lowpass';
    this._cityFilter.frequency.value = 260;
    this._cityGain = ctx.createGain();
    this._cityGain.gain.value = 0.026;
    this._citySource.connect(this._cityFilter).connect(this._cityGain).connect(this.ambienceBus);
    this._citySource.start(ctx.currentTime, 1.3);

    return ctx;
  }

  getContext() {
    return this._ensureGraph();
  }

  getBus(name = 'sfx') {
    this._ensureGraph();
    if (name === 'vehicle') return this.vehicleBus;
    if (name === 'ambience') return this.ambienceBus;
    return this.sfxBus;
  }

  duckMusic(db = -2.8, holdSec = 0.16) {
    if (!this.ctx || !this.musicDuckGain || !this.started) return;
    const now = this.ctx.currentTime;
    const target = Math.max(0.25, Math.min(1.0, Math.pow(10, db / 20)));
    this.musicDuckGain.gain.cancelScheduledValues(now);
    this.musicDuckGain.gain.setValueAtTime(this.musicDuckGain.gain.value, now);
    this.musicDuckGain.gain.linearRampToValueAtTime(target, now + 0.02);
    this.musicDuckGain.gain.setTargetAtTime(1.0, now + 0.04, Math.max(0.06, holdSec));
  }

  async start({ muted = false } = {}) {
    if (this.started) return;
    this.muted = Boolean(muted);
    const ctx = this._ensureGraph();
    if (!ctx) return;

    this.started = true;
    ['pointerdown', 'keydown', 'touchstart'].forEach((evt) => {
      window.addEventListener(evt, this._unlockListener, { passive: true });
    });

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const targetMaster = this.muted ? 0.0001 : 0.86;
    this.masterGain.gain.setTargetAtTime(targetMaster, now, 0.12);
    this.ambienceBus.gain.cancelScheduledValues(now);
    this.ambienceBus.gain.setValueAtTime(0.0001, now);
    this.ambienceBus.gain.linearRampToValueAtTime(0.9, now + 1.8);
    this.musicGain.gain.cancelScheduledValues(now);
    this.musicGain.gain.setValueAtTime(0.0001, now);
    this.musicGain.gain.linearRampToValueAtTime(0.22, now + 1.8);

    const useMp3 = await this._probeMp3();
    if (!this.started) return;

    if (useMp3) {
      const ok = await this._startMp3();
      if (ok) return;
    }

    this._startMusicScheduler();
  }

  async _startMp3() {
    try {
      this._audioEl = new Audio(this.mp3Url);
      this._audioEl.loop = true;
      this._audioEl.preload = 'auto';
      this._mediaSource = this.ctx.createMediaElementSource(this._audioEl);
      this._mediaSource.connect(this.musicBus);
      await this._audioEl.play();
      return true;
    } catch {
      return false;
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(this.muted ? 0.0001 : 0.86, now, 0.08);
  }

  update(dt, state = {}) {
    if (!this.started || !this.ctx || this.ctx.state !== 'running') return;

    const speedRatio = Math.max(0, Math.min(1, Number(state.speedRatio) || 0));
    const altitude = Math.max(0, Number(state.altitude) || 0);
    const timeOfDay = state.timeOfDay === 'sunset' ? 'sunset' : 'day';
    const isMounted = Boolean(state.isMounted);
    const vehicleCategory = state.vehicleCategory || null;
    const isWhalePlane = Boolean(state.isWhalePlane);
    const inShowroom = Boolean(state.inShowroom);

    this._state = {
      speedRatio,
      altitude,
      timeOfDay,
      isMounted,
      vehicleCategory,
      isWhalePlane,
      inShowroom,
    };

    const isSkyMode = isWhalePlane && altitude >= 10;
    const now = this.ctx.currentTime;

    // 1. 动态风声：步行微风 -> 骑行呼啸 -> 高空云端气流
    const altFactor = Math.min(1, altitude / 60);
    const windLevel = inShowroom
      ? 0.004
      : isSkyMode
        ? 0.045 + speedRatio * 0.055 + altFactor * 0.03
        : 0.012 + speedRatio * (isMounted ? 0.055 : 0.022);
    const windFreq = inShowroom
      ? 240
      : isSkyMode
        ? 440 + speedRatio * 480 + altFactor * 180
        : 310 + speedRatio * 520;
    this._windGain.gain.setTargetAtTime(windLevel, now, 0.14);
    this._windFilter.frequency.setTargetAtTime(windFreq, now, 0.14);

    // 2. 城市空气底噪：室内更轻、高空渐弱
    const cityLevel = inShowroom ? 0.010 : isSkyMode ? 0.007 : timeOfDay === 'sunset' ? 0.022 : 0.026;
    const cityFreq = inShowroom ? 160 : timeOfDay === 'sunset' ? 210 : 280;
    this._cityGain.gain.setTargetAtTime(cityLevel, now, 0.25);
    this._cityFilter.frequency.setTargetAtTime(cityFreq, now, 0.25);

    // 3. 室内展厅载具声学低通滤镜
    if (this.vehicleIndoorFilter) {
      this.vehicleIndoorFilter.frequency.setTargetAtTime(inShowroom ? 1400 : 16000, now, 0.14);
    }

    // 4. 配乐智能混音（室内闷音 / 步行柔和 / 飙车通透 / 空中空灵）
    const targetCutoff = inShowroom
      ? 1150
      : isSkyMode
        ? 9800
        : isMounted
          ? (timeOfDay === 'sunset' ? 3200 : 4400) + speedRatio * 7800
          : (timeOfDay === 'sunset' ? 2400 : 3300) + speedRatio * 1800;
    const targetMusicGain = inShowroom
      ? 0.19
      : isSkyMode
        ? 0.34
        : isMounted
          ? 0.26 + speedRatio * 0.10
          : 0.20 + speedRatio * 0.04;

    this.musicFilter.frequency.setTargetAtTime(targetCutoff, now, 0.18);
    this.musicGain.gain.setTargetAtTime(targetMusicGain, now, 0.22);

    // 5. 动能层强度（用于控制鼓组与旋律活跃度）
    const targetGroove = isSkyMode
      ? 0
      : isMounted
        ? 0.55 + speedRatio * 0.45
        : 0.24 + speedRatio * 0.36;
    const targetMelody = isSkyMode
      ? 0.85
      : isMounted
        ? 0.45 + speedRatio * 0.55
        : 0.28 + speedRatio * 0.35;

    const smooth = 1 - Math.exp(-3.2 * Math.max(0.001, dt || 0.016));
    this._grooveEnergy += (targetGroove - this._grooveEnergy) * smooth;
    this._melodyEnergy += (targetMelody - this._melodyEnergy) * smooth;

    // 6. 有机城市自然点缀（白天稀疏鸟鸣 / 黄昏晚风虫鸣，户外低空触发）
    if (!inShowroom && altitude < 35 && dt > 0) {
      this._wildlifeTimer -= dt;
      if (this._wildlifeTimer <= 0) {
        this._wildlifeTimer = timeOfDay === 'day' ? 4.2 + Math.random() * 4.5 : 5.0 + Math.random() * 5.0;
        if (timeOfDay === 'day') {
          this._triggerBirdChirp(now + 0.05);
        } else {
          this._triggerEveningShimmer(now + 0.05);
        }
      }
    }
  }

  stop() {
    this.started = false;
    clearInterval(this._schedulerId);
    this._schedulerId = null;

    ['pointerdown', 'keydown', 'touchstart'].forEach((evt) => {
      window.removeEventListener(evt, this._unlockListener);
    });

    [this._windSource, this._citySource].forEach((node) => {
      if (!node) return;
      try {
        node.stop();
      } catch {
        // ignore
      }
    });

    if (this._audioEl) {
      try {
        this._audioEl.pause();
      } catch {
        // ignore
      }
    }
  }

  /* ---------------------------------------------------------------------- */
  /* 自适应探索配乐调度器 & 自然点缀                                        */
  /* ---------------------------------------------------------------------- */

  _startMusicScheduler() {
    clearInterval(this._schedulerId);
    this._currentStep = 0;
    this._nextNoteTime = this.ctx.currentTime + 0.08;

    this._schedulerId = setInterval(() => {
      if (!this.started || !this.ctx || this.ctx.state !== 'running') return;
      while (this._nextNoteTime < this.ctx.currentTime + 0.16) {
        const swing = this._currentStep % 2 === 1 ? SWING_OFFSET : 0;
        this._scheduleMusicStep(this._currentStep, this._nextNoteTime + swing);
        this._nextNoteTime += SIXTEENTH_SEC;
        this._currentStep = (this._currentStep + 1) % (TOTAL_BARS * STEPS_PER_BAR);
      }
    }, 50);
  }

  _scheduleMusicStep(step, time) {
    const bar = Math.floor(step / STEPS_PER_BAR);
    const stepInBar = step % STEPS_PER_BAR;
    const isSkyMode = this._state.isWhalePlane && this._state.altitude >= 10;
    const isSunset = this._state.timeOfDay === 'sunset';

    const chords = isSkyMode ? SKY_CHORDS : isSunset ? SUNSET_CHORDS : DAY_CHORDS;
    const chord = chords[Math.floor(bar / 2) % chords.length]; // 每 2 小节换一个和弦，呼吸感更强

    if (isSkyMode) {
      // 高空鲸鱼模式：宽阔 Dream Pad + 漂浮铃音琶音
      if (stepInBar === 0 && bar % 2 === 0) {
        this._playDreamPad(time, chord.notes, SIXTEENTH_SEC * 32.5);
      }
      if (stepInBar % 4 === 0) {
        const arpIdx = (bar * 4 + stepInBar / 4) % SKY_ARP_OFFSETS.length;
        const note = chord.notes[0] + 12 + SKY_ARP_OFFSETS[arpIdx];
        this._playSkyBell(time, midiToFreq(note), SIXTEENTH_SEC * 4.5);
      }
      return;
    }

    // 地面探索模式：温暖电钢琴和弦 + 贝斯 + 随速度渐入的轻快节奏与旋律
    if (stepInBar === 0 && bar % 2 === 0) {
      this._playWarmEpChord(time, chord.notes, SIXTEENTH_SEC * 24, isSunset ? 0.16 : 0.19);
    } else if (stepInBar === 10 && bar % 2 === 1 && this._grooveEnergy > 0.35) {
      this._playWarmEpChord(time, chord.notes.slice(1), SIXTEENTH_SEC * 4.5, 0.09);
    }

    // 贝斯（第 1 拍与第 7/11 拍轻拨）
    if (stepInBar === 0 || (stepInBar === 6 && this._grooveEnergy > 0.3) || (stepInBar === 10 && this._grooveEnergy > 0.45)) {
      const offset = stepInBar === 6 ? 7 : 0;
      this._playWarmBass(time, midiToFreq(chord.root + offset), SIXTEENTH_SEC * 3.2);
    }

    // 轻柔鼓组：随速度平滑增减（步行安静、飙车带感）
    const g = this._grooveEnergy;
    if (g > 0.15) {
      if (stepInBar === 0 || (stepInBar === 10 && g > 0.5)) {
        this._playSoftKick(time, 0.35 + g * 0.4);
      }
      if ((stepInBar === 4 || stepInBar === 12) && g > 0.34) {
        this._playRimOrBrush(time, (g - 0.25) * 0.55);
      }
      if (stepInBar % 2 === 0 && g > 0.42) {
        this._playSoftHat(time, (stepInBar % 4 === 0 ? 0.26 : 0.14) * g);
      }
    }

    // 旋律点缀（五声拨弦/电钢单音）
    const melodyMap = isSunset ? SUNSET_MELODY : DAY_MELODY;
    const melodyMidi = melodyMap.get(step);
    if (melodyMidi && (stepInBar === 2 || this._melodyEnergy > 0.45)) {
      this._playMelodyPluck(time, midiToFreq(melodyMidi), SIXTEENTH_SEC * 3.5, isSunset ? 0.08 : 0.10 * (0.6 + this._melodyEnergy * 0.5));
    }
  }

  _playWarmEpChord(time, midiNotes, dur, level = 0.18) {
    const ctx = this.ctx;
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(0.001, time);
    bus.gain.linearRampToValueAtTime(level, time + 0.04);
    bus.gain.exponentialRampToValueAtTime(0.001, time + dur);

    bus.connect(this.musicBus);
    bus.connect(this.reverbSend);

    const perVoice = 1 / Math.max(1, midiNotes.length);
    for (const m of midiNotes) {
      const f = midiToFreq(m);
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, time);
      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(f * 1.0025, time);

      const g1 = ctx.createGain();
      const g2 = ctx.createGain();
      g1.gain.value = 0.72 * perVoice;
      g2.gain.value = 0.28 * perVoice;

      osc.connect(g1).connect(bus);
      osc2.connect(g2).connect(bus);
      osc.start(time);
      osc2.start(time);
      osc.stop(time + dur + 0.04);
      osc2.stop(time + dur + 0.04);
    }
  }

  _playWarmBass(time, freq, dur) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, time);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(380, time);
    lp.frequency.exponentialRampToValueAtTime(140, time + dur);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(0.32, time + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, time + dur);

    osc.connect(lp).connect(gain).connect(this.musicBus);
    osc.start(time);
    osc.stop(time + dur + 0.03);
  }

  _playSoftKick(time, vel = 0.5) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(118, time);
    osc.frequency.exponentialRampToValueAtTime(46, time + 0.11);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(0.45 * vel, time + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.28);

    osc.connect(gain).connect(this.musicBus);
    osc.start(time);
    osc.stop(time + 0.30);
  }

  _playRimOrBrush(time, vel = 0.4) {
    const ctx = this.ctx;
    const noise = ctx.createBufferSource();
    noise.buffer = this._noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1850;
    bp.Q.value = 1.2;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(0.20 * vel, time + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.11);

    noise.connect(bp).connect(gain).connect(this.musicBus);
    noise.start(time);
    noise.stop(time + 0.13);
  }

  _playSoftHat(time, vel = 0.2) {
    const ctx = this.ctx;
    const noise = ctx.createBufferSource();
    noise.buffer = this._noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7200;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(0.12 * vel, time + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0008, time + 0.048);

    noise.connect(hp).connect(gain).connect(this.musicBus);
    noise.start(time);
    noise.stop(time + 0.06);
  }

  _playMelodyPluck(time, freq, dur, level = 0.10) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, time);
    const overtone = ctx.createOscillator();
    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(freq * 2, time);

    const g1 = ctx.createGain();
    const g2 = ctx.createGain();
    g1.gain.value = 0.78;
    g2.gain.value = 0.22;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, time);
    env.gain.linearRampToValueAtTime(level, time + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0008, time + dur);

    osc.connect(g1).connect(env);
    overtone.connect(g2).connect(env);
    env.connect(this.musicBus);
    env.connect(this.reverbSend);
    env.connect(this.delaySend);

    osc.start(time);
    overtone.start(time);
    osc.stop(time + dur + 0.04);
    overtone.stop(time + dur + 0.04);
  }

  _playDreamPad(time, midiNotes, dur) {
    const ctx = this.ctx;
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(0.001, time);
    bus.gain.linearRampToValueAtTime(0.14, time + dur * 0.28);
    bus.gain.exponentialRampToValueAtTime(0.001, time + dur);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1650;

    bus.connect(lp);
    lp.connect(this.musicBus);
    lp.connect(this.reverbSend);

    const perVoice = 1 / Math.max(1, midiNotes.length);
    for (const m of midiNotes) {
      const f = midiToFreq(m);
      const o1 = ctx.createOscillator();
      const o2 = ctx.createOscillator();
      o1.type = 'triangle';
      o2.type = 'sawtooth';
      o1.frequency.setValueAtTime(f, time);
      o2.frequency.setValueAtTime(f * 1.004, time);
      const g1 = ctx.createGain();
      const g2 = ctx.createGain();
      g1.gain.value = 0.65 * perVoice;
      g2.gain.value = 0.35 * perVoice;
      o1.connect(g1).connect(bus);
      o2.connect(g2).connect(bus);
      o1.start(time);
      o2.start(time);
      o1.stop(time + dur + 0.05);
      o2.stop(time + dur + 0.05);
    }
  }

  _playSkyBell(time, freq, dur) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, time);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, time);
    env.gain.linearRampToValueAtTime(0.09, time + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0008, time + dur);

    osc.connect(env);
    env.connect(this.musicBus);
    env.connect(this.reverbSend);
    env.connect(this.delaySend);
    osc.start(time);
    osc.stop(time + dur + 0.04);
  }

  _triggerBirdChirp(time) {
    const ctx = this.ctx;
    const base = 2400 + Math.random() * 900;
    const chirps = Math.random() > 0.4 ? [0, 0.13] : [0, 0.12, 0.25];
    for (const offset of chirps) {
      const t0 = time + offset;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(base, t0);
      osc.frequency.exponentialRampToValueAtTime(base * (1.18 + Math.random() * 0.16), t0 + 0.055);
      osc.frequency.exponentialRampToValueAtTime(base * 0.92, t0 + 0.09);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0008, t0);
      gain.gain.linearRampToValueAtTime(0.032, t0 + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.095);

      osc.connect(gain).connect(this.ambienceBus);
      osc.start(t0);
      osc.stop(t0 + 0.11);
    }
  }

  _triggerEveningShimmer(time) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(3400 + Math.random() * 500, time);

    const lfo = ctx.createOscillator();
    lfo.frequency.value = 18;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.012;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0008, time);
    gain.gain.linearRampToValueAtTime(0.018, time + 0.18);
    gain.gain.exponentialRampToValueAtTime(0.0008, time + 0.72);

    lfo.connect(lfoGain).connect(gain.gain);
    osc.connect(gain).connect(this.ambienceBus);
    osc.start(time);
    lfo.start(time);
    osc.stop(time + 0.76);
    lfo.stop(time + 0.76);
  }
}
