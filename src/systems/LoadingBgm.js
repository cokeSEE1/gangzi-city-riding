/**
 * GTA V 风格开屏加载配乐系统（West Coast G-Funk · 92 BPM · C Minor · 16-Bar Loop）
 * - 优先检测并播放 public/audio/loading-bgm.mp3（严格校验 audio/* MIME，避免被 Vite SPA 回退误判）
 * - 未放置 MP3 时，使用内置 WebAudio 多轨合成器实时演奏：
 *   Boom-Bap 鼓组 + 西海岸 Funk Analog Bass + Rhodes 电钢琴 + 标志性 Portamento Whistle Lead + 夕阳 Pad + 过门弹拨
 * - 支持首次交互解锁淡入、右上角静音开关、以及「空降成都」时的低通闷化 + 音量淡出衔接
 */

const BPM = 92;
const STEPS_PER_BAR = 16;
const TOTAL_BARS = 16;
const SIXTEENTH_SEC = 60 / BPM / 4; // ~0.16304s
const SWING_AMOUNT = 0.024; // 58% West Coast swing on odd 16th steps

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// 4 小节一组循环的 C 小调和弦进行：Cm9 → Abmaj7 → Fm9 → G7sus4 / G7b9
const CHORD_PROGRESSION = [
  { root: 36, notes: [48, 55, 58, 62, 63] }, // Cm9 (C3, G3, Bb3, D4, Eb4)
  { root: 32, notes: [44, 51, 55, 56, 60] }, // Abmaj7 (Ab2, Eb3, G3, Ab3, C4)
  { root: 29, notes: [41, 48, 51, 55, 56] }, // Fm9 (F2, C3, Eb3, G3, Ab3)
  { root: 31, notes: [43, 50, 53, 55, 59] }, // G7sus4 -> G7 (G2, D3, F3, G3, B3)
];

// 16 步 Bass 律动模板（offset 为相对于当前和弦根音的半音偏移，null 为休止）
const BASS_PATTERNS = [
  // Bar 0 (Cm9)
  [0, null, null, 0, null, null, 12, null, 0, null, 7, null, 10, null, 7, null],
  // Bar 1 (Abmaj7)
  [0, null, null, 0, null, null, 12, null, 0, null, 7, null, 11, null, 7, null],
  // Bar 2 (Fm9)
  [0, null, null, 0, null, null, 12, null, 0, null, 7, null, 10, null, 7, null],
  // Bar 3 (G7 turnaround)
  [0, null, null, 0, null, null, 10, null, 7, null, 5, null, 3, null, 2, null],
];

// 标志性西海岸 G-Funk 高音滑音哨音旋律（在 16 小节的第 5-8 小节与第 13-16 小节切入）
const LEAD_HOOK_A = new Map([
  // Bar 4 (Cm9)
  [64, { midi: 79, dur: 4 }],
  [68, { midi: 82, dur: 2 }],
  [70, { midi: 84, dur: 4 }],
  [74, { midi: 82, dur: 2 }],
  [76, { midi: 79, dur: 4 }],
  // Bar 5 (Abmaj7)
  [80, { midi: 75, dur: 6 }],
  [86, { midi: 79, dur: 4 }],
  [90, { midi: 80, dur: 6 }],
  // Bar 6 (Fm9)
  [96, { midi: 77, dur: 4 }],
  [100, { midi: 79, dur: 2 }],
  [102, { midi: 80, dur: 4 }],
  [106, { midi: 79, dur: 2 }],
  [108, { midi: 75, dur: 4 }],
  // Bar 7 (G7)
  [112, { midi: 74, dur: 8 }],
  [120, { midi: 79, dur: 4 }],
  [124, { midi: 77, dur: 3 }],
]);

const LEAD_HOOK_B = new Map([
  // Bar 12 (Cm9 - 更高八度抬升呼应)
  [192, { midi: 84, dur: 4 }],
  [196, { midi: 87, dur: 2 }],
  [198, { midi: 86, dur: 4 }],
  [202, { midi: 84, dur: 2 }],
  [204, { midi: 82, dur: 4 }],
  // Bar 13 (Abmaj7)
  [208, { midi: 79, dur: 6 }],
  [214, { midi: 82, dur: 4 }],
  [218, { midi: 84, dur: 6 }],
  // Bar 14 (Fm9)
  [224, { midi: 80, dur: 4 }],
  [228, { midi: 82, dur: 2 }],
  [230, { midi: 84, dur: 4 }],
  [234, { midi: 82, dur: 2 }],
  [236, { midi: 79, dur: 4 }],
  // Bar 15 (G7 -> 回落至 Cm)
  [240, { midi: 79, dur: 6 }],
  [246, { midi: 77, dur: 4 }],
  [250, { midi: 74, dur: 5 }],
]);

const TURNAROUND_PLUCK = [79, 82, 84, 87]; // C minor pentatonic turnaround accent

export class LoadingBgm {
  constructor({ mp3Url = '/audio/loading-bgm.mp3', targetVolume = 0.42, getAudioContext = null } = {}) {
    this.mp3Url = mp3Url;
    this.targetVolume = targetVolume;
    this._getAudioContext = getAudioContext;

    this.ctx = null;
    this.mixBus = null;
    this.masterFilter = null;
    this.masterGain = null;
    this.reverbSend = null;
    this.delaySend = null;
    this.noiseBuffer = null;

    this.playing = false;
    this.muted = false;
    this.fadingOut = false;
    this.sourceMode = 'synth'; // 'synth' | 'mp3'

    this._mp3ProbePromise = null;
    this._mp3Available = null;
    this._audioEl = null;
    this._mediaSource = null;

    this._schedulerId = null;
    this._fadeStopTimer = null;
    this._nextNoteTime = 0;
    this._currentStep = 0;
    this._leadVoice = null;
    this._lastLeadMidi = 79;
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

  _createSaturationCurve(amount = 2.4) {
    const samples = 512;
    const curve = new Float32Array(samples);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = Math.tanh(x * amount) / Math.tanh(amount);
    }
    return curve;
  }

  _createReverbBuffer(ctx, durationSec = 1.8) {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const decay = Math.pow(1 - i / length, 2.4);
        data[i] = (Math.random() * 2 - 1) * decay;
      }
    }
    return buffer;
  }

  _createNoiseBuffer(ctx, durationSec = 1.0) {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  _ensureGraph() {
    if (this.ctx) return this.ctx;
    const ctx =
      (typeof this._getAudioContext === 'function' ? this._getAudioContext() : null) ||
      (() => {
        const AC = window.AudioContext || window.webkitAudioContext;
        return AC ? new AC() : null;
      })();
    if (!ctx) return null;

    this.ctx = ctx;
    this.noiseBuffer = this._createNoiseBuffer(ctx, 1.0);

    // Master Studio Bus: mixBus -> masterFilter -> warmSat -> compressor -> masterGain -> destination
    this.mixBus = ctx.createGain();
    this.mixBus.gain.value = 0.92;

    this.masterFilter = ctx.createBiquadFilter();
    this.masterFilter.type = 'lowpass';
    this.masterFilter.frequency.value = 16000;
    this.masterFilter.Q.value = 0.7;

    const warmSat = ctx.createWaveShaper();
    warmSat.curve = this._createSaturationCurve(1.8);
    warmSat.oversample = '2x';

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 18;
    compressor.ratio.value = 3.5;
    compressor.attack.value = 0.008;
    compressor.release.value = 0.18;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0.0001;

    this.mixBus.connect(this.masterFilter);
    this.masterFilter.connect(warmSat);
    warmSat.connect(compressor);
    compressor.connect(this.masterGain);
    this.masterGain.connect(ctx.destination);

    // Band-limited stereo Reverb Bus (260Hz - 4200Hz)
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.34;
    const revHp = ctx.createBiquadFilter();
    revHp.type = 'highpass';
    revHp.frequency.value = 260;
    const revLp = ctx.createBiquadFilter();
    revLp.type = 'lowpass';
    revLp.frequency.value = 4200;
    const convolver = ctx.createConvolver();
    convolver.buffer = this._createReverbBuffer(ctx, 1.8);
    this.reverbSend.connect(revHp);
    revHp.connect(revLp);
    revLp.connect(convolver);
    convolver.connect(this.mixBus);

    // Dotted-8th low-passed Echo Bus (0.489s at 92 BPM)
    this.delaySend = ctx.createGain();
    this.delaySend.gain.value = 0.28;
    const delayNode = ctx.createDelay(1.0);
    delayNode.delayTime.value = 0.489;
    const delayLp = ctx.createBiquadFilter();
    delayLp.type = 'lowpass';
    delayLp.frequency.value = 2600;
    const delayFb = ctx.createGain();
    delayFb.gain.value = 0.36;
    const delayReturn = ctx.createGain();
    delayReturn.gain.value = 0.55;

    this.delaySend.connect(delayNode);
    delayNode.connect(delayLp);
    delayLp.connect(delayFb);
    delayFb.connect(delayNode);
    delayLp.connect(delayReturn);
    delayReturn.connect(this.mixBus);

    return ctx;
  }

  async start({ fromUserGesture = false } = {}) {
    if (this.fadingOut) return false;
    const ctx = this._ensureGraph();
    if (!ctx) return false;

    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        return false;
      }
    }

    if (ctx.state !== 'running') {
      return false;
    }

    if (this.playing) {
      if (!this.muted) {
        this._rampGain(this.targetVolume, 0.35);
      }
      return true;
    }

    const useMp3 = await this._probeMp3();
    if (this.fadingOut) return false;

    const now = ctx.currentTime;
    this.masterFilter.frequency.cancelScheduledValues(now);
    this.masterFilter.frequency.setValueAtTime(16000, now);

    if (useMp3) {
      const startedMp3 = await this._startMp3();
      if (startedMp3) {
        this.sourceMode = 'mp3';
        this.playing = true;
        this._rampGain(this.muted ? 0.0001 : this.targetVolume, fromUserGesture ? 0.65 : 0.85);
        return true;
      }
    }

    this.sourceMode = 'synth';
    this.playing = true;
    this._startSynthScheduler();
    this._rampGain(this.muted ? 0.0001 : this.targetVolume, fromUserGesture ? 0.65 : 0.85);
    return true;
  }

  async _startMp3() {
    try {
      if (!this._audioEl) {
        this._audioEl = new Audio(this.mp3Url);
        this._audioEl.loop = true;
        this._audioEl.preload = 'auto';
        this._mediaSource = this.ctx.createMediaElementSource(this._audioEl);
        this._mediaSource.connect(this.masterFilter);
      }
      await this._audioEl.play();
      return true;
    } catch {
      return false;
    }
  }

  _rampGain(target, durationSec) {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const safeTarget = Math.max(0.0001, target);
    const current = Math.max(0.0001, this.masterGain.gain.value);
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(current, now);
    this.masterGain.gain.linearRampToValueAtTime(safeTarget, now + Math.max(0.04, durationSec));
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (!this.ctx || !this.masterGain || this.fadingOut) return;
    if (this.playing) {
      this._rampGain(this.muted ? 0.0001 : this.targetVolume, 0.14);
    }
  }

  async toggleMute() {
    if (!this.playing) {
      this.muted = false;
      const ok = await this.start({ fromUserGesture: true });
      return { playing: ok, muted: this.muted };
    }
    this.setMuted(!this.muted);
    return { playing: this.playing, muted: this.muted };
  }

  fadeOutForDive(durationSec = 1.65) {
    if (this.fadingOut) return;
    this.fadingOut = true;

    if (!this.ctx || !this.playing) {
      this.stop();
      return;
    }

    const now = this.ctx.currentTime;
    const currentFreq = Math.max(220, this.masterFilter.frequency.value);
    const currentGain = Math.max(0.0001, this.masterGain.gain.value);

    this.masterFilter.frequency.cancelScheduledValues(now);
    this.masterFilter.frequency.setValueAtTime(currentFreq, now);
    this.masterFilter.frequency.exponentialRampToValueAtTime(220, now + durationSec);

    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(currentGain, now);
    this.masterGain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    clearTimeout(this._fadeStopTimer);
    this._fadeStopTimer = setTimeout(() => {
      this.stop();
    }, Math.ceil((durationSec + 0.12) * 1000));
  }

  stop() {
    clearInterval(this._schedulerId);
    this._schedulerId = null;
    clearTimeout(this._fadeStopTimer);
    this._fadeStopTimer = null;
    this.playing = false;

    if (this._leadVoice) {
      try {
        this._leadVoice.stop();
      } catch {
        // ignore
      }
      this._leadVoice = null;
    }

    if (this._audioEl) {
      try {
        this._audioEl.pause();
      } catch {
        // ignore
      }
    }
  }

  getState() {
    return {
      playing: this.playing,
      muted: this.muted,
      source: this.sourceMode,
    };
  }

  /* ---------------------------------------------------------------------- */
  /* 16-Bar West Coast G-Funk Lookahead Sequencer                           */
  /* ---------------------------------------------------------------------- */

  _startSynthScheduler() {
    clearInterval(this._schedulerId);
    this._currentStep = 0;
    this._nextNoteTime = this.ctx.currentTime + 0.06;

    const lookaheadMs = 45;
    const scheduleAheadSec = 0.16;

    this._schedulerId = setInterval(() => {
      if (!this.playing || !this.ctx || this.ctx.state !== 'running') return;
      while (this._nextNoteTime < this.ctx.currentTime + scheduleAheadSec) {
        const swingOffset = this._currentStep % 2 === 1 ? SWING_AMOUNT : 0;
        this._scheduleStep(this._currentStep, this._nextNoteTime + swingOffset);
        this._nextNoteTime += SIXTEENTH_SEC;
        this._currentStep = (this._currentStep + 1) % (TOTAL_BARS * STEPS_PER_BAR);
      }
    }, lookaheadMs);
  }

  _scheduleStep(step, time) {
    const bar = Math.floor(step / STEPS_PER_BAR);
    const stepInBar = step % STEPS_PER_BAR;
    const chordIdx = bar % CHORD_PROGRESSION.length;
    const chord = CHORD_PROGRESSION[chordIdx];

    // 1. Boom-Bap 鼓组：Kick (0, 3?, 7, 10) + Snare (4, 12) + Swung Hi-Hat + Vinyl Dust
    if (stepInBar === 0 || stepInBar === 7 || stepInBar === 10 || (bar % 2 === 1 && stepInBar === 3)) {
      this._triggerKick(time, stepInBar === 0 ? 1.0 : 0.78);
    }
    if (stepInBar === 4 || stepInBar === 12) {
      this._triggerSnare(time, 1.0);
    } else if (bar % 2 === 1 && stepInBar === 15) {
      this._triggerSnare(time, 0.24); // Ghost snare
    }

    if (stepInBar % 2 === 0) {
      const isOpen = stepInBar === 14 && bar % 2 === 1;
      const accent = stepInBar % 4 === 0 ? 0.65 : 0.38;
      this._triggerHat(time, accent, isOpen);
    } else if (stepInBar === 9 || stepInBar === 13) {
      this._triggerHat(time, 0.22, false); // Skip ghost hat
    }

    if (stepInBar === 0 && bar % 2 === 0) {
      this._triggerVinylWarmth(time);
    }

    // 2. 西海岸 Analog Funk Bassline
    const bassOffset = BASS_PATTERNS[chordIdx][stepInBar];
    if (bassOffset !== null && bassOffset !== undefined) {
      const bassDur = stepInBar === 0 || stepInBar === 6 ? SIXTEENTH_SEC * 2.4 : SIXTEENTH_SEC * 1.45;
      this._triggerBass(time, midiToFreq(chord.root + bassOffset), bassDur);
    }

    // 3. Rhodes 电钢琴和弦（第 1 拍长垫音 + 反拍轻点缀）
    if (stepInBar === 0) {
      this._triggerRhodesChord(time, chord.notes, SIXTEENTH_SEC * 10.5, 0.22);
    } else if (stepInBar === 10) {
      this._triggerRhodesChord(time, chord.notes.slice(1), SIXTEENTH_SEC * 3.8, 0.13);
    }

    // 4. 夕阳温暖 Analog String Pad（Bar 8–15 铺底提升情绪张力）
    if (bar >= 8 && stepInBar === 0) {
      const padNotes = chord.notes.slice(1, 4).map((n) => n + 12);
      this._triggerPad(time, padNotes, SIXTEENTH_SEC * 16.5);
    }

    // 5. 标志性 G-Funk Portamento Whistle Lead（Bar 4–7 & Bar 12–15）
    const leadNote = LEAD_HOOK_A.get(step) || LEAD_HOOK_B.get(step);
    if (leadNote) {
      this._triggerGfunkLead(time, leadNote.midi, leadNote.dur * SIXTEENTH_SEC);
    }

    // 6. 第 8 小节 & 第 16 小节结尾的细腻五声过门拨弦
    if ((bar === 7 || bar === 15) && stepInBar >= 12) {
      const pluckIdx = stepInBar - 12;
      this._triggerTurnaroundPluck(time, midiToFreq(TURNAROUND_PLUCK[pluckIdx]), SIXTEENTH_SEC * 2.2);
    }
  }

  _triggerKick(time, vel = 1.0) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, time);
    osc.frequency.exponentialRampToValueAtTime(44, time + 0.12);

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(0.72 * vel, time + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.34);

    osc.connect(gain).connect(this.mixBus);
    osc.start(time);
    osc.stop(time + 0.36);
  }

  _triggerSnare(time, vel = 1.0) {
    const ctx = this.ctx;

    // 鼓腔基频冲击
    const bodyOsc = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    bodyOsc.type = 'triangle';
    bodyOsc.frequency.setValueAtTime(195, time);
    bodyOsc.frequency.exponentialRampToValueAtTime(112, time + 0.08);
    bodyGain.gain.setValueAtTime(0.28 * vel, time);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, time + 0.14);
    bodyOsc.connect(bodyGain).connect(this.mixBus);
    bodyOsc.start(time);
    bodyOsc.stop(time + 0.16);

    // 响弦/拍手脆响噪声
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1350;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2600;
    bp.Q.value = 0.7;

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.001, time);
    nGain.gain.linearRampToValueAtTime(0.32 * vel, time + 0.004);
    nGain.gain.exponentialRampToValueAtTime(0.001, time + 0.21);

    noise.connect(hp).connect(bp).connect(nGain);
    nGain.connect(this.mixBus);
    if (vel > 0.5) {
      const send = ctx.createGain();
      send.gain.value = 0.26;
      nGain.connect(send).connect(this.reverbSend);
    }
    noise.start(time);
    noise.stop(time + 0.23);
  }

  _triggerHat(time, vel = 0.5, isOpen = false) {
    const ctx = this.ctx;
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 6800;

    const dur = isOpen ? 0.22 : 0.055;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(0.16 * vel, time + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0008, time + dur);

    noise.connect(hp).connect(gain).connect(this.mixBus);
    noise.start(time);
    noise.stop(time + dur + 0.02);
  }

  _triggerBass(time, freq, dur) {
    const ctx = this.ctx;
    const saw1 = ctx.createOscillator();
    const saw2 = ctx.createOscillator();
    const sub = ctx.createOscillator();
    saw1.type = 'sawtooth';
    saw2.type = 'sawtooth';
    sub.type = 'sine';
    saw1.frequency.setValueAtTime(freq, time);
    saw2.frequency.setValueAtTime(freq * 1.005, time);
    sub.frequency.setValueAtTime(freq, time);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 3.2;
    filter.frequency.setValueAtTime(Math.min(1800, freq * 8), time);
    filter.frequency.exponentialRampToValueAtTime(Math.max(160, freq * 2.2), time + dur * 0.85);

    const sawMix = ctx.createGain();
    sawMix.gain.value = 0.22;
    const subMix = ctx.createGain();
    subMix.gain.value = 0.34;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, time);
    env.gain.linearRampToValueAtTime(0.7, time + 0.014);
    env.gain.setValueAtTime(0.58, time + dur * 0.65);
    env.gain.exponentialRampToValueAtTime(0.001, time + dur);

    saw1.connect(sawMix);
    saw2.connect(sawMix);
    sawMix.connect(filter).connect(env);
    sub.connect(subMix).connect(env);
    env.connect(this.mixBus);

    saw1.start(time);
    saw2.start(time);
    sub.start(time);
    saw1.stop(time + dur + 0.03);
    saw2.stop(time + dur + 0.03);
    sub.stop(time + dur + 0.03);
  }

  _triggerRhodesChord(time, midiNotes, dur, level = 0.2) {
    const ctx = this.ctx;
    const chordBus = ctx.createGain();
    chordBus.gain.setValueAtTime(0.001, time);
    chordBus.gain.linearRampToValueAtTime(level, time + 0.025);
    chordBus.gain.exponentialRampToValueAtTime(0.001, time + dur);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2800, time);
    lp.frequency.exponentialRampToValueAtTime(1150, time + dur);

    chordBus.connect(lp);
    lp.connect(this.mixBus);
    lp.connect(this.reverbSend);
    lp.connect(this.delaySend);

    const perVoice = 1 / Math.max(1, midiNotes.length);
    for (const midi of midiNotes) {
      const f = midiToFreq(midi);
      const oscA = ctx.createOscillator();
      const oscB = ctx.createOscillator();
      const tine = ctx.createOscillator();
      oscA.type = 'sine';
      oscB.type = 'triangle';
      tine.type = 'sine';
      oscA.frequency.setValueAtTime(f, time);
      oscB.frequency.setValueAtTime(f * 1.003, time);
      tine.frequency.setValueAtTime(f * 4, time);

      const gA = ctx.createGain();
      const gB = ctx.createGain();
      const gTine = ctx.createGain();
      gA.gain.value = 0.65 * perVoice;
      gB.gain.value = 0.35 * perVoice;
      gTine.gain.setValueAtTime(0.22 * perVoice, time);
      gTine.gain.exponentialRampToValueAtTime(0.001, time + 0.14);

      oscA.connect(gA).connect(chordBus);
      oscB.connect(gB).connect(chordBus);
      tine.connect(gTine).connect(chordBus);

      oscA.start(time);
      oscB.start(time);
      tine.start(time);
      oscA.stop(time + dur + 0.05);
      oscB.stop(time + dur + 0.05);
      tine.stop(time + 0.18);
    }
  }

  _triggerGfunkLead(time, midi, dur) {
    const ctx = this.ctx;
    const targetFreq = midiToFreq(midi);
    const startFreq = midiToFreq(this._lastLeadMidi ?? midi);
    this._lastLeadMidi = midi;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.type = 'sine';
    osc2.type = 'triangle';

    // Portamento 滑音进入目标音高
    osc1.frequency.setValueAtTime(startFreq, time);
    osc1.frequency.exponentialRampToValueAtTime(targetFreq, time + 0.085);
    osc2.frequency.setValueAtTime(startFreq * 1.002, time);
    osc2.frequency.exponentialRampToValueAtTime(targetFreq * 1.002, time + 0.085);

    // 5.5Hz LFO 柔和揉弦
    const lfo = ctx.createOscillator();
    const lfoDepth = ctx.createGain();
    lfo.frequency.value = 5.5;
    lfoDepth.gain.setValueAtTime(0.0, time);
    lfoDepth.gain.linearRampToValueAtTime(6.0, time + 0.18);
    lfo.connect(lfoDepth);
    lfoDepth.connect(osc1.frequency);
    lfoDepth.connect(osc2.frequency);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 3200;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, time);
    env.gain.linearRampToValueAtTime(0.18, time + 0.045);
    env.gain.setValueAtTime(0.15, time + Math.max(0.06, dur * 0.72));
    env.gain.exponentialRampToValueAtTime(0.001, time + dur);

    const g1 = ctx.createGain();
    const g2 = ctx.createGain();
    g1.gain.value = 0.72;
    g2.gain.value = 0.28;

    osc1.connect(g1).connect(filter);
    osc2.connect(g2).connect(filter);
    filter.connect(env);
    env.connect(this.mixBus);
    env.connect(this.reverbSend);
    env.connect(this.delaySend);

    osc1.start(time);
    osc2.start(time);
    lfo.start(time);
    osc1.stop(time + dur + 0.04);
    osc2.stop(time + dur + 0.04);
    lfo.stop(time + dur + 0.04);
  }

  _triggerPad(time, midiNotes, dur) {
    const ctx = this.ctx;
    const padBus = ctx.createGain();
    padBus.gain.setValueAtTime(0.001, time);
    padBus.gain.linearRampToValueAtTime(0.09, time + dur * 0.35);
    padBus.gain.exponentialRampToValueAtTime(0.001, time + dur);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1100;

    padBus.connect(lp);
    lp.connect(this.mixBus);
    lp.connect(this.reverbSend);

    const perVoice = 1 / Math.max(1, midiNotes.length);
    for (const midi of midiNotes) {
      const f = midiToFreq(midi);
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, time);
      const g = ctx.createGain();
      g.gain.value = perVoice;
      osc.connect(g).connect(padBus);
      osc.start(time);
      osc.stop(time + dur + 0.05);
    }
  }

  _triggerTurnaroundPluck(time, freq, dur) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, time);

    const bp = ctx.createBiquadFilter();
    bp.type = 'lowpass';
    bp.frequency.setValueAtTime(3600, time);
    bp.frequency.exponentialRampToValueAtTime(900, time + dur);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, time);
    env.gain.linearRampToValueAtTime(0.11, time + 0.005);
    env.gain.exponentialRampToValueAtTime(0.001, time + dur);

    osc.connect(bp).connect(env);
    env.connect(this.mixBus);
    env.connect(this.delaySend);
    osc.start(time);
    osc.stop(time + dur + 0.04);
  }

  _triggerVinylWarmth(time) {
    const ctx = this.ctx;
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2200;
    bp.Q.value = 1.4;

    const gain = ctx.createGain();
    gain.gain.value = 0.012;

    noise.connect(bp).connect(gain).connect(this.mixBus);
    noise.start(time);
    noise.stop(time + 0.95);
  }
}
