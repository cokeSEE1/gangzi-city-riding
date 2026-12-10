/**
 * 载具专属声学引擎（100% WebAudio 程序化实时合成，零外部音频文件）
 * - 共享 WorldAudioSystem 的单一 AudioContext 与总线（支持 4S 展厅室内低通与 BGM 瞬态闪避）
 * - 频率避让：持续载具主声学位于 320Hz–4.2kHz，避开 BGM 50–250Hz 低频掩蔽
 * - 离地 25ms 瞬断地面接触声（胎噪/链条/刹车/漂移），突出腾空失重感
 */

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export class VehicleAudioEngine {
  constructor({ worldAudio, sfx = null } = {}) {
    this.worldAudio = worldAudio;
    this.sfx = sfx;

    this.ctx = null;
    this.vehicleBus = null;
    this.sfxBus = null;
    this.reverbSend = null;
    this.delaySend = null;

    this.muted = false;
    this._initialized = false;
    this._masterGain = null;
    this._contactGain = null;
    this._clipCurve = null;
    this._whiteNoise = null;
    this._pinkNoise = null;
    this._brownNoise = null;

    // 惰性构建的四类载具连续音轨节点组
    this._bikeRig = null;
    this._scooterRig = null;
    this._carRig = null;
    this._planeRig = null;

    // 连续状态跟踪（单车棘轮里程 / 保时捷换挡与回火 / 防抖）
    this._freehubAccum = 0;
    this._lastGear = 0;
    this._prevThrottle = 0;
    this._lastBurbleAt = 0;
    this._wasDrifting = false;
    this._lastHornAt = 0;
    this._lastRevAt = 0;
  }

  _isMuted() {
    return Boolean(this.muted || this.sfx?.muted || this.worldAudio?.muted);
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (!this.ctx || !this._masterGain) return;
    const now = this.ctx.currentTime;
    this._masterGain.gain.setTargetAtTime(this._isMuted() ? 0.0001 : 0.92, now, 0.04);
  }

  _ensureInit() {
    if (this._initialized) return true;
    const ctx = this.worldAudio?.getContext?.() || null;
    if (!ctx) return false;

    this.ctx = ctx;
    this.vehicleBus = this.worldAudio.getBus('vehicle') || ctx.destination;
    this.sfxBus = this.worldAudio.getBus('sfx') || ctx.destination;
    this.reverbSend = this.worldAudio.reverbSend || null;
    this.delaySend = this.worldAudio.delaySend || null;

    this._masterGain = ctx.createGain();
    this._masterGain.gain.value = this._isMuted() ? 0.0001 : 0.92;
    this._masterGain.connect(this.vehicleBus);

    // 地面接触总门控（起跳 25ms 内切断滚胎/链条/刹车/漂移摩擦）
    this._contactGain = ctx.createGain();
    this._contactGain.gain.value = 1.0;
    this._contactGain.connect(this._masterGain);

    this._clipCurve = this._makeClipCurve(2.2);
    this._whiteNoise = this._makeLoopNoise(ctx, 'white', 4.0);
    this._pinkNoise = this._makeLoopNoise(ctx, 'pink', 4.0);
    this._brownNoise = this._makeLoopNoise(ctx, 'brown', 4.0);

    this._initialized = true;
    return true;
  }

  _makeClipCurve(drive = 2.2) {
    const n = 512;
    const curve = new Float32Array(n);
    const norm = Math.tanh(drive);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = Math.tanh(x * drive) / norm;
    }
    return curve;
  }

  _makeLoopNoise(ctx, kind = 'white', durationSec = 4.0) {
    const len = Math.floor(ctx.sampleRate * durationSec);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let lastOut = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === 'pink') {
        b0 = 0.997 * b0 + w * 0.029;
        b1 = 0.985 * b1 + w * 0.032;
        b2 = 0.95 * b2 + w * 0.048;
        data[i] = (b0 + b1 + b2 + w * 0.08) * 0.68;
      } else if (kind === 'brown') {
        lastOut = (lastOut + 0.02 * w) / 1.02;
        data[i] = clamp(lastOut * 3.2, -1, 1);
      } else {
        data[i] = w;
      }
    }
    const fade = Math.min(2048, Math.floor(len * 0.05));
    for (let i = 0; i < fade; i++) {
      const t = i / fade;
      data[i] = data[i] * t + data[len - fade + i] * (1 - t);
    }
    return buf;
  }

  _ensureBikeRig() {
    if (this._bikeRig) return this._bikeRig;
    const ctx = this.ctx;

    const rollSrc = ctx.createBufferSource();
    rollSrc.buffer = this._pinkNoise;
    rollSrc.loop = true;
    const rollBp = ctx.createBiquadFilter();
    rollBp.type = 'bandpass';
    rollBp.frequency.value = 240;
    rollBp.Q.value = 0.85;
    const rollGain = ctx.createGain();
    rollGain.gain.value = 0.0001;
    rollSrc.connect(rollBp).connect(rollGain).connect(this._contactGain);
    rollSrc.start();

    const chainSrc = ctx.createBufferSource();
    chainSrc.buffer = this._whiteNoise;
    chainSrc.loop = true;
    const chainBp = ctx.createBiquadFilter();
    chainBp.type = 'bandpass';
    chainBp.frequency.value = 2600;
    chainBp.Q.value = 3.2;
    const chainGain = ctx.createGain();
    chainGain.gain.value = 0.0001;
    chainSrc.connect(chainBp).connect(chainGain).connect(this._contactGain);
    chainSrc.start(ctx.currentTime, 0.7);

    const brakeSrc = ctx.createBufferSource();
    brakeSrc.buffer = this._whiteNoise;
    brakeSrc.loop = true;
    const brakeBp = ctx.createBiquadFilter();
    brakeBp.type = 'bandpass';
    brakeBp.frequency.value = 1150;
    brakeBp.Q.value = 1.8;
    const brakeGain = ctx.createGain();
    brakeGain.gain.value = 0.0001;
    brakeSrc.connect(brakeBp).connect(brakeGain).connect(this._contactGain);
    brakeSrc.start(ctx.currentTime, 1.5);

    const squealOsc = ctx.createOscillator();
    squealOsc.type = 'triangle';
    squealOsc.frequency.value = 2320;
    const squealBp = ctx.createBiquadFilter();
    squealBp.type = 'bandpass';
    squealBp.frequency.value = 2400;
    squealBp.Q.value = 4.0;
    const squealGain = ctx.createGain();
    squealGain.gain.value = 0.0001;
    squealOsc.connect(squealBp).connect(squealGain).connect(this._contactGain);
    squealOsc.start();

    const driftSrc = ctx.createBufferSource();
    driftSrc.buffer = this._whiteNoise;
    driftSrc.loop = true;
    const driftBp = ctx.createBiquadFilter();
    driftBp.type = 'bandpass';
    driftBp.frequency.value = 1550;
    driftBp.Q.value = 1.5;
    const driftGain = ctx.createGain();
    driftGain.gain.value = 0.0001;
    driftSrc.connect(driftBp).connect(driftGain).connect(this._contactGain);
    driftSrc.start(ctx.currentTime, 2.2);

    this._bikeRig = { rollBp, rollGain, chainBp, chainGain, brakeGain, squealOsc, squealGain, driftGain };
    return this._bikeRig;
  }

  _ensureScooterRig() {
    if (this._scooterRig) return this._scooterRig;
    const ctx = this.ctx;

    const motorLp = ctx.createBiquadFilter();
    motorLp.type = 'lowpass';
    motorLp.frequency.value = 950;
    motorLp.Q.value = 1.4;
    const motorGain = ctx.createGain();
    motorGain.gain.value = 0.0001;

    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.value = 140;
    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = 280;
    const g2 = ctx.createGain();
    g2.gain.value = 0.36;

    const osc3 = ctx.createOscillator();
    osc3.type = 'sine';
    osc3.frequency.value = 560;
    const bp3 = ctx.createBiquadFilter();
    bp3.type = 'bandpass';
    bp3.frequency.value = 1800;
    bp3.Q.value = 2.5;
    const g3 = ctx.createGain();
    g3.gain.value = 0.14;

    osc1.connect(motorLp);
    osc2.connect(g2).connect(motorLp);
    osc3.connect(bp3).connect(g3).connect(motorLp);
    motorLp.connect(motorGain).connect(this._masterGain);
    osc1.start();
    osc2.start();
    osc3.start();

    const regenOsc = ctx.createOscillator();
    regenOsc.type = 'sine';
    regenOsc.frequency.value = 320;
    const regenBp = ctx.createBiquadFilter();
    regenBp.type = 'bandpass';
    regenBp.frequency.value = 320;
    regenBp.Q.value = 3.5;
    const regenGain = ctx.createGain();
    regenGain.gain.value = 0.0001;
    regenOsc.connect(regenBp).connect(regenGain).connect(this._masterGain);
    regenOsc.start();

    const discSrc = ctx.createBufferSource();
    discSrc.buffer = this._whiteNoise;
    discSrc.loop = true;
    const discBp = ctx.createBiquadFilter();
    discBp.type = 'bandpass';
    discBp.frequency.value = 3200;
    discBp.Q.value = 2.6;
    const discGain = ctx.createGain();
    discGain.gain.value = 0.0001;
    discSrc.connect(discBp).connect(discGain).connect(this._contactGain);
    discSrc.start(ctx.currentTime, 0.5);

    const rollSrc = ctx.createBufferSource();
    rollSrc.buffer = this._pinkNoise;
    rollSrc.loop = true;
    const rollBp = ctx.createBiquadFilter();
    rollBp.type = 'bandpass';
    rollBp.frequency.value = 240;
    rollBp.Q.value = 0.9;
    const rollGain = ctx.createGain();
    rollGain.gain.value = 0.0001;
    rollSrc.connect(rollBp).connect(rollGain).connect(this._contactGain);
    rollSrc.start(ctx.currentTime, 1.1);

    const driftSrc = ctx.createBufferSource();
    driftSrc.buffer = this._whiteNoise;
    driftSrc.loop = true;
    const driftBp = ctx.createBiquadFilter();
    driftBp.type = 'bandpass';
    driftBp.frequency.value = 1450;
    driftBp.Q.value = 1.6;
    const driftGain = ctx.createGain();
    driftGain.gain.value = 0.0001;
    driftSrc.connect(driftBp).connect(driftGain).connect(this._contactGain);
    driftSrc.start(ctx.currentTime, 2.4);

    this._scooterRig = {
      osc1, osc2, osc3, motorLp, motorGain,
      regenOsc, regenBp, regenGain,
      discGain, rollBp, rollGain, driftGain,
    };
    return this._scooterRig;
  }

  _ensureCarRig() {
    if (this._carRig) return this._carRig;
    const ctx = this.ctx;

    // 1. SU7 / Micro 电动声浪（Sub + 三度/五度/十度和弦）
    const evLp = ctx.createBiquadFilter();
    evLp.type = 'lowpass';
    evLp.frequency.value = 500;
    evLp.Q.value = 1.7;
    const evGain = ctx.createGain();
    evGain.gain.value = 0.0001;

    const evSub = ctx.createOscillator();
    evSub.type = 'sine';
    const evSubG = ctx.createGain();
    evSubG.gain.value = 0.48;
    const evTri = ctx.createOscillator();
    evTri.type = 'triangle';
    const evTriG = ctx.createGain();
    evTriG.gain.value = 0.34;
    const ev5th = ctx.createOscillator();
    ev5th.type = 'sine';
    const ev5thG = ctx.createGain();
    ev5thG.gain.value = 0.24;
    const ev10th = ctx.createOscillator();
    ev10th.type = 'sine';
    const ev10thG = ctx.createGain();
    ev10thG.gain.value = 0.14;

    evSub.connect(evSubG).connect(evGain);
    evTri.connect(evTriG).connect(evLp);
    ev5th.connect(ev5thG).connect(evLp);
    ev10th.connect(ev10thG).connect(evLp);
    evLp.connect(evGain).connect(this._masterGain);
    evSub.start();
    evTri.start();
    ev5th.start();
    ev10th.start();

    // 2. 保时捷 911 水平对置六缸合成咆哮
    const sportClip = ctx.createWaveShaper();
    sportClip.curve = this._clipCurve;
    const sportLp = ctx.createBiquadFilter();
    sportLp.type = 'lowpass';
    sportLp.frequency.value = 420;
    sportLp.Q.value = 2.1;
    const sportGain = ctx.createGain();
    sportGain.gain.value = 0.0001;

    const sp1 = ctx.createOscillator();
    sp1.type = 'sawtooth';
    const sp2 = ctx.createOscillator();
    sp2.type = 'sawtooth';
    const spSub = ctx.createOscillator();
    spSub.type = 'square';
    const spSubG = ctx.createGain();
    spSubG.gain.value = 0.32;

    sp1.connect(sportClip);
    sp2.connect(sportClip);
    spSub.connect(spSubG).connect(sportClip);
    sportClip.connect(sportLp).connect(sportGain).connect(this._masterGain);
    sp1.start();
    sp2.start();
    spSub.start();

    // 3. 路噪
    const roadSrc = ctx.createBufferSource();
    roadSrc.buffer = this._brownNoise;
    roadSrc.loop = true;
    const roadLp = ctx.createBiquadFilter();
    roadLp.type = 'lowpass';
    roadLp.frequency.value = 340;
    const roadGain = ctx.createGain();
    roadGain.gain.value = 0.0001;
    roadSrc.connect(roadLp).connect(roadGain).connect(this._contactGain);
    roadSrc.start(ctx.currentTime, 0.3);

    // 4. 漂移/急刹轮胎尖叫
    const screechClip = ctx.createWaveShaper();
    screechClip.curve = this._clipCurve;
    const screechGain = ctx.createGain();
    screechGain.gain.value = 0.0001;

    const sc1 = ctx.createOscillator();
    sc1.type = 'triangle';
    sc1.frequency.value = 820;
    const sc2 = ctx.createOscillator();
    sc2.type = 'sawtooth';
    sc2.frequency.value = 1240;
    const scLfo = ctx.createOscillator();
    scLfo.frequency.value = 18;
    const scLfoDepth = ctx.createGain();
    scLfoDepth.gain.value = 28;
    scLfo.connect(scLfoDepth);
    scLfoDepth.connect(sc1.frequency);
    scLfoDepth.connect(sc2.frequency);

    const scNoise = ctx.createBufferSource();
    scNoise.buffer = this._whiteNoise;
    scNoise.loop = true;
    const scBp = ctx.createBiquadFilter();
    scBp.type = 'bandpass';
    scBp.frequency.value = 2150;
    scBp.Q.value = 3.6;

    const scToneMix = ctx.createGain();
    scToneMix.gain.value = 0.24;
    const scNoiseMix = ctx.createGain();
    scNoiseMix.gain.value = 0.65;

    sc1.connect(scToneMix);
    sc2.connect(scToneMix);
    scToneMix.connect(screechClip);
    scNoise.connect(scBp).connect(scNoiseMix).connect(screechClip);
    screechClip.connect(screechGain).connect(this._contactGain);
    sc1.start();
    sc2.start();
    scLfo.start();
    scNoise.start(ctx.currentTime, 1.9);

    // 5. Shift 持续涡轮气流
    const boostSrc = ctx.createBufferSource();
    boostSrc.buffer = this._whiteNoise;
    boostSrc.loop = true;
    const boostBp = ctx.createBiquadFilter();
    boostBp.type = 'bandpass';
    boostBp.frequency.value = 1600;
    boostBp.Q.value = 1.4;
    const boostGain = ctx.createGain();
    boostGain.gain.value = 0.0001;
    boostSrc.connect(boostBp).connect(boostGain).connect(this._masterGain);
    boostSrc.start(ctx.currentTime, 2.7);

    this._carRig = {
      evSub, evTri, ev5th, ev10th, evLp, evGain,
      sp1, sp2, spSub, sportLp, sportGain,
      roadLp, roadGain,
      sc1, sc2, screechGain,
      boostGain,
    };
    return this._carRig;
  }

  _ensurePlaneRig() {
    if (this._planeRig) return this._planeRig;
    const ctx = this.ctx;

    // 1. 双涡扇叶片拍频推力（悬停时也发声）
    const fanLp = ctx.createBiquadFilter();
    fanLp.type = 'lowpass';
    fanLp.frequency.value = 420;
    const fanModGain = ctx.createGain();
    fanModGain.gain.value = 1.0;
    const fanGain = ctx.createGain();
    fanGain.gain.value = 0.0001;

    const fan1 = ctx.createOscillator();
    fan1.type = 'sine';
    fan1.frequency.value = 72;
    const fan2 = ctx.createOscillator();
    fan2.type = 'triangle';
    fan2.frequency.value = 144;
    const fan2G = ctx.createGain();
    fan2G.gain.value = 0.34;

    const fanLfo = ctx.createOscillator();
    fanLfo.frequency.value = 16;
    const fanLfoDepth = ctx.createGain();
    fanLfoDepth.gain.value = 0.22;
    fanLfo.connect(fanLfoDepth).connect(fanModGain.gain);

    fan1.connect(fanLp);
    fan2.connect(fan2G).connect(fanLp);
    fanLp.connect(fanModGain).connect(fanGain).connect(this._masterGain);
    fan1.start();
    fan2.start();
    fanLfo.start();

    // 2. 涡扇空气呼吸 + 爬升/俯冲气流
    const breathSrc = ctx.createBufferSource();
    breathSrc.buffer = this._pinkNoise;
    breathSrc.loop = true;
    const breathBp = ctx.createBiquadFilter();
    breathBp.type = 'bandpass';
    breathBp.frequency.value = 520;
    breathBp.Q.value = 1.2;
    const breathGain = ctx.createGain();
    breathGain.gain.value = 0.0001;
    breathSrc.connect(breathBp).connect(breathGain).connect(this._masterGain);
    breathSrc.start(ctx.currentTime, 0.8);

    // 3. 爬升空灵鲸鸣共鸣
    const climbOsc = ctx.createOscillator();
    climbOsc.type = 'sine';
    climbOsc.frequency.value = 240;
    const climbGain = ctx.createGain();
    climbGain.gain.value = 0.0001;
    climbOsc.connect(climbGain);
    climbGain.connect(this._masterGain);
    if (this.reverbSend) climbGain.connect(this.reverbSend);
    climbOsc.start();

    // 4. 彩虹加速水晶闪耀（C6 / D6 / G6 / A6）
    const shimmerGain = ctx.createGain();
    shimmerGain.gain.value = 0.0001;
    const shimmerHp = ctx.createBiquadFilter();
    shimmerHp.type = 'highpass';
    shimmerHp.frequency.value = 850;
    shimmerHp.connect(shimmerGain);
    shimmerGain.connect(this._masterGain);
    if (this.reverbSend) shimmerGain.connect(this.reverbSend);
    if (this.delaySend) shimmerGain.connect(this.delaySend);

    for (const freq of [1046.5, 1174.66, 1567.98, 1760.0]) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = 0.25;
      o.connect(g).connect(shimmerHp);
      o.start();
    }

    this._planeRig = {
      fan1, fan2, fanLfo, fanLp, fanGain,
      breathBp, breathGain,
      climbOsc, climbGain,
      shimmerGain,
    };
    return this._planeRig;
  }

  _silenceBike(now) {
    if (!this._bikeRig) return;
    const r = this._bikeRig;
    r.rollGain.gain.setTargetAtTime(0.0001, now, 0.06);
    r.chainGain.gain.setTargetAtTime(0.0001, now, 0.06);
    r.brakeGain.gain.setTargetAtTime(0.0001, now, 0.05);
    r.squealGain.gain.setTargetAtTime(0.0001, now, 0.05);
    r.driftGain.gain.setTargetAtTime(0.0001, now, 0.05);
  }

  _silenceScooter(now) {
    if (!this._scooterRig) return;
    const r = this._scooterRig;
    r.motorGain.gain.setTargetAtTime(0.0001, now, 0.06);
    r.regenGain.gain.setTargetAtTime(0.0001, now, 0.05);
    r.discGain.gain.setTargetAtTime(0.0001, now, 0.05);
    r.rollGain.gain.setTargetAtTime(0.0001, now, 0.06);
    r.driftGain.gain.setTargetAtTime(0.0001, now, 0.05);
  }

  _silenceCar(now) {
    if (!this._carRig) return;
    const r = this._carRig;
    r.evGain.gain.setTargetAtTime(0.0001, now, 0.07);
    r.sportGain.gain.setTargetAtTime(0.0001, now, 0.07);
    r.roadGain.gain.setTargetAtTime(0.0001, now, 0.06);
    r.screechGain.gain.setTargetAtTime(0.0001, now, 0.05);
    r.boostGain.gain.setTargetAtTime(0.0001, now, 0.06);
  }

  _silencePlane(now) {
    if (!this._planeRig) return;
    const r = this._planeRig;
    r.fanGain.gain.setTargetAtTime(0.0001, now, 0.08);
    r.breathGain.gain.setTargetAtTime(0.0001, now, 0.08);
    r.climbGain.gain.setTargetAtTime(0.0001, now, 0.08);
    r.shimmerGain.gain.setTargetAtTime(0.0001, now, 0.08);
  }

  update(dt, t = {}) {
    if (!this._initialized || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    this._masterGain.gain.setTargetAtTime(this._isMuted() ? 0.0001 : 0.92, now, 0.05);

    const type = t.vehicleCategory || null; // 'bicycle' | 'scooter' | 'car' | 'plane' | null
    if (!t.isMounted || !type) {
      this._silenceBike(now);
      this._silenceScooter(now);
      this._silenceCar(now);
      this._silencePlane(now);
      this._wasDrifting = false;
      this._freehubAccum = 0;
      return;
    }

    const speed = Math.abs(t.speed || 0);
    const speedRatio = clamp(t.speedRatio || 0, 0, 1);
    const throttle = clamp(t.throttle || 0, 0, 1);
    const isAccel = Boolean(t.isAccelerating);
    const isBraking = Boolean(t.isBraking);
    const isDrifting = Boolean(t.isDrifting);
    const isBoosting = Boolean(t.isBoosting);
    const isJumping = Boolean(t.isJumping);
    const vy = Number(t.vy) || 0;
    const thrustRatio = clamp(t.thrustRatio || 0, 0, 1.3);

    // 25ms 地面接触声学门控（起跳即失重静音）
    this._contactGain.gain.setTargetAtTime(isJumping ? 0.0001 : 1.0, now, 0.012);

    if (type !== 'bicycle') this._silenceBike(now);
    if (type !== 'scooter') this._silenceScooter(now);
    if (type !== 'car') this._silenceCar(now);
    if (type !== 'plane') this._silencePlane(now);

    if (type === 'bicycle') {
      const r = this._ensureBikeRig();
      const moving = speed > 0.3;
      r.rollBp.frequency.setTargetAtTime(180 + speedRatio * 520, now, 0.08);
      r.rollGain.gain.setTargetAtTime(moving ? 0.02 + 0.09 * Math.pow(speedRatio, 1.2) : 0.0001, now, 0.06);

      const crankPulse = 0.65 + 0.35 * Math.abs(Math.sin((t.crankAngle || 0) * 2));
      r.chainBp.frequency.setTargetAtTime(2400 + speedRatio * 1800, now, 0.06);
      r.chainGain.gain.setTargetAtTime(
        isAccel && moving ? (0.018 + 0.038 * speedRatio) * crankPulse : 0.0001,
        now,
        0.04,
      );

      // 溜车棘轮 "哒哒哒"
      if (!isAccel && !isBraking && speed > 1.2 && !isJumping) {
        const travel = Math.abs((t.wheelDelta || 0) * 0.44);
        this._freehubAccum += travel;
        const pitchStep = t.vehicleId === 'bike_road' ? 0.09 : 0.13;
        if (this._freehubAccum >= pitchStep) {
          this._freehubAccum %= pitchStep;
          this._triggerFreehubClick(now, t.vehicleId === 'bike_road');
        }
      } else {
        this._freehubAccum = 0;
      }

      const brakingActive = isBraking && speed > 1.2 && !isJumping;
      r.brakeGain.gain.setTargetAtTime(brakingActive ? 0.08 * speedRatio : 0.0001, now, 0.04);
      r.squealOsc.frequency.setTargetAtTime(2550 - speedRatio * 500 + Math.sin(now * 14) * 25, now, 0.03);
      r.squealGain.gain.setTargetAtTime(brakingActive ? 0.048 * speedRatio : 0.0001, now, 0.06);
      r.driftGain.gain.setTargetAtTime(isDrifting && !isJumping ? 0.13 : 0.0001, now, 0.03);
    } else if (type === 'scooter') {
      const r = this._ensureScooterRig();
      const moving = speed > 0.25;
      const f1 = 135 + speedRatio * 345;
      const isNiu = t.vehicleId === 'scooter_niu_orange';
      r.osc1.frequency.setTargetAtTime(f1, now, 0.04);
      r.osc2.frequency.setTargetAtTime(f1 * (isNiu ? 2.996 : 2.0), now, 0.04);
      r.osc3.frequency.setTargetAtTime(f1 * 4.02, now, 0.04);
      r.motorLp.frequency.setTargetAtTime(850 + speedRatio * 1500 + throttle * 900, now, 0.05);
      const motorLevel = !moving ? 0.0001 : isBoosting ? 0.18 : 0.06 + throttle * 0.08;
      r.motorGain.gain.setTargetAtTime(motorLevel, now, 0.05);

      const regenActive = isBraking && speed > 1.5;
      const regenHz = 160 + speedRatio * 480;
      r.regenOsc.frequency.setTargetAtTime(regenHz, now, 0.04);
      r.regenBp.frequency.setTargetAtTime(regenHz, now, 0.04);
      r.regenGain.gain.setTargetAtTime(regenActive ? 0.09 : 0.0001, now, 0.04);
      r.discGain.gain.setTargetAtTime(regenActive && !isJumping ? 0.065 : 0.0001, now, 0.04);

      r.rollBp.frequency.setTargetAtTime(220 + speedRatio * 360, now, 0.07);
      r.rollGain.gain.setTargetAtTime(moving ? 0.03 + 0.06 * speedRatio : 0.0001, now, 0.06);

      if (isDrifting && !this._wasDrifting && !isJumping) {
        this._triggerDriftChirp(now);
      }
      r.driftGain.gain.setTargetAtTime(isDrifting && !isJumping ? 0.12 : 0.0001, now, 0.03);
    } else if (type === 'car') {
      const r = this._ensureCarRig();
      const style = t.vehicleStyle || 'micro';
      const moving = speed > 0.2 || throttle > 0.05;

      if (style === 'supercar') {
        // 保时捷 911：5 挡虚拟变速箱 + 换挡爆音 + 松油门回火
        r.evGain.gain.setTargetAtTime(0.0001, now, 0.05);
        const bands = [0.22, 0.44, 0.66, 0.85, 1.01];
        let gear = 0;
        while (gear < bands.length - 1 && speedRatio > bands[gear]) gear += 1;
        const low = gear === 0 ? 0 : bands[gear - 1];
        const gearSpan = Math.max(0.12, bands[gear] - low);
        const rpm = clamp(0.26 + ((speedRatio - low) / gearSpan) * 0.74, 0.25, 1.0);

        if (gear > this._lastGear && isAccel) {
          this._triggerExhaustPop(now, 0.14);
        }
        this._lastGear = gear;

        if (this._prevThrottle > 0.5 && throttle < 0.25 && speedRatio > 0.52 && now - this._lastBurbleAt > 0.45) {
          this._lastBurbleAt = now;
          this._triggerExhaustPop(now + 0.04, 0.11);
          this._triggerExhaustPop(now + 0.13, 0.08);
        }

        const f = 78 + rpm * 185;
        r.sp1.frequency.setTargetAtTime(f, now, 0.03);
        r.sp2.frequency.setTargetAtTime(f * 1.004, now, 0.03);
        r.spSub.frequency.setTargetAtTime(f * 0.5, now, 0.03);
        r.sportLp.frequency.setTargetAtTime(340 + rpm * 2300 + throttle * 1100 + (isBoosting ? 550 : 0), now, 0.04);
        r.sportGain.gain.setTargetAtTime(moving ? 0.11 + throttle * 0.10 : 0.045, now, 0.05);
      } else if (style === 'sedan') {
        // 小米 SU7：未来感电动声浪和弦
        r.sportGain.gain.setTargetAtTime(0.0001, now, 0.05);
        const f = 128 + speedRatio * 290;
        r.evSub.frequency.setTargetAtTime(64 + speedRatio * 136, now, 0.04);
        r.evTri.frequency.setTargetAtTime(f, now, 0.04);
        r.ev5th.frequency.setTargetAtTime(f * 1.498, now, 0.04);
        r.ev10th.frequency.setTargetAtTime(f * 2.502, now, 0.04);
        r.evLp.frequency.setTargetAtTime(420 + speedRatio * 1850 + throttle * 1050 + (isBoosting ? 600 : 0), now, 0.05);
        r.evGain.gain.setTargetAtTime(moving ? 0.09 + throttle * 0.12 : 0.0001, now, 0.05);
      } else {
        // 五菱 MiniEV：轻巧都市电驱嗡鸣
        r.sportGain.gain.setTargetAtTime(0.0001, now, 0.05);
        const f = 165 + speedRatio * 275;
        r.evSub.frequency.setTargetAtTime(f * 0.5, now, 0.04);
        r.evTri.frequency.setTargetAtTime(f, now, 0.04);
        r.ev5th.frequency.setTargetAtTime(f * 1.5, now, 0.04);
        r.ev10th.frequency.setTargetAtTime(f * 2.0, now, 0.04);
        r.evLp.frequency.setTargetAtTime(1350 + throttle * 450, now, 0.05);
        r.evGain.gain.setTargetAtTime(moving ? 0.07 + throttle * 0.07 : 0.0001, now, 0.05);
      }

      // 路噪 & 轮胎尖叫 & Shift 持续推进
      r.roadLp.frequency.setTargetAtTime(300 + speedRatio * 650, now, 0.07);
      r.roadGain.gain.setTargetAtTime(speed > 0.3 ? 0.05 + 0.09 * speedRatio : 0.0001, now, 0.06);

      const screeching = !isJumping && (isDrifting || (isBraking && speed > 10.0));
      const slipBoost = clamp(Math.abs(t.steerAngle || 0) * 1.8, 0, 1);
      r.sc1.frequency.setTargetAtTime(810 + slipBoost * 90, now, 0.05);
      r.sc2.frequency.setTargetAtTime(1230 + slipBoost * 130, now, 0.05);
      r.screechGain.gain.setTargetAtTime(screeching ? 0.11 + slipBoost * 0.08 : 0.0001, now, 0.04);
      r.boostGain.gain.setTargetAtTime(isBoosting ? 0.09 : 0.0001, now, 0.05);
    } else if (type === 'plane') {
      const r = this._ensurePlaneRig();
      const baseHz = 68 + thrustRatio * 96;
      r.fan1.frequency.setTargetAtTime(baseHz, now, 0.06);
      r.fan2.frequency.setTargetAtTime(baseHz * 2.0, now, 0.06);
      r.fanLfo.frequency.setTargetAtTime(14 + thrustRatio * 24, now, 0.08);
      r.fanLp.frequency.setTargetAtTime(380 + thrustRatio * 520, now, 0.06);
      r.fanGain.gain.setTargetAtTime(0.07 + thrustRatio * 0.09, now, 0.08);

      const diveRush = vy < -0.4 ? clamp((-vy) / 15, 0, 1) * 0.08 : 0;
      const climbLift = vy > 0.4 ? clamp(vy / 16, 0, 1) : 0;
      r.breathBp.frequency.setTargetAtTime(460 + thrustRatio * 740 + (vy < -0.4 ? 320 : 0), now, 0.08);
      r.breathGain.gain.setTargetAtTime(0.04 + thrustRatio * 0.08 + diveRush, now, 0.08);

      r.climbOsc.frequency.setTargetAtTime(220 + Math.max(0, vy) * 14, now, 0.08);
      r.climbGain.gain.setTargetAtTime(climbLift > 0.05 ? 0.055 * climbLift : 0.0001, now, 0.08);
      r.shimmerGain.gain.setTargetAtTime(isBoosting ? 0.105 : 0.0001, now, 0.06);
    }

    this._wasDrifting = isDrifting;
    this._prevThrottle = throttle;
  }

  /* ---------------------------------------------------------------------- */
  /* 离散动作与事件音效                                                      */
  /* ---------------------------------------------------------------------- */

  _triggerFreehubClick(time, highSpec = false) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this._whiteNoise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    const jitter = 0.96 + Math.random() * 0.08;
    bp.frequency.setValueAtTime((highSpec ? 5200 : 3900) * jitter, time);
    bp.Q.value = 8.0;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, time);
    g.gain.linearRampToValueAtTime(highSpec ? 0.14 : 0.10, time + 0.0015);
    g.gain.exponentialRampToValueAtTime(0.0008, time + 0.012);
    src.connect(bp).connect(g).connect(this._contactGain);
    src.start(time, Math.random() * 2.0, 0.02);
  }

  _triggerDriftChirp(time) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(950, time);
    osc.frequency.exponentialRampToValueAtTime(1350, time + 0.065);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1200;
    bp.Q.value = 4.0;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, time);
    g.gain.linearRampToValueAtTime(0.11, time + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, time + 0.075);
    osc.connect(bp).connect(g).connect(this._contactGain);
    osc.start(time);
    osc.stop(time + 0.085);
  }

  _triggerExhaustPop(time, level = 0.12) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this._whiteNoise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(240 + Math.random() * 60, time);
    bp.Q.value = 2.0;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, time);
    g.gain.linearRampToValueAtTime(level, time + 0.006);
    g.gain.exponentialRampToValueAtTime(0.001, time + 0.08);
    src.connect(bp).connect(g).connect(this._masterGain);
    src.start(time, Math.random() * 1.5, 0.1);
  }

  onJump(type) {
    if (this._isMuted() || !this._ensureInit()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});

    if (type === 'bicycle') {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(180, now);
      osc.frequency.exponentialRampToValueAtTime(340, now + 0.09);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.18, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      osc.connect(g).connect(this._masterGain);
      osc.start(now);
      osc.stop(now + 0.12);

      const ping = ctx.createOscillator();
      ping.type = 'sine';
      ping.frequency.setValueAtTime(1450, now);
      const pg = ctx.createGain();
      pg.gain.setValueAtTime(0.07, now);
      pg.gain.exponentialRampToValueAtTime(0.0008, now + 0.08);
      ping.connect(pg).connect(this._masterGain);
      ping.start(now);
      ping.stop(now + 0.09);
    } else if (type === 'scooter') {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(145, now);
      osc.frequency.exponentialRampToValueAtTime(270, now + 0.11);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.22, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      osc.connect(g).connect(this._masterGain);
      osc.start(now);
      osc.stop(now + 0.14);

      const src = ctx.createBufferSource();
      src.buffer = this._whiteNoise;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 900;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.10, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      src.connect(bp).connect(ng).connect(this._masterGain);
      src.start(now, 0.2, 0.06);
    } else {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(115, now);
      osc.frequency.exponentialRampToValueAtTime(215, now + 0.13);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.24, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.connect(g).connect(this._masterGain);
      osc.start(now);
      osc.stop(now + 0.16);
    }
  }

  onLand(type, impactVy = 4.0) {
    if (this._isMuted() || !this._ensureInit()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const strength = clamp((impactVy - 1.5) / 12.0, 0.2, 1.0);

    if (type === 'plane') {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(155, now);
      osc.frequency.exponentialRampToValueAtTime(74, now + 0.09);
      osc.frequency.exponentialRampToValueAtTime(118, now + 0.19);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.24 * strength, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.connect(g).connect(this._masterGain);
      osc.start(now);
      osc.stop(now + 0.26);

      [0, 0.045, 0.095].forEach((off, idx) => {
        const b = ctx.createOscillator();
        b.type = 'sine';
        b.frequency.setValueAtTime(480 + idx * 140, now + off);
        b.frequency.exponentialRampToValueAtTime(840 + idx * 160, now + off + 0.04);
        const bg = ctx.createGain();
        bg.gain.setValueAtTime(0.08, now + off);
        bg.gain.exponentialRampToValueAtTime(0.0008, now + off + 0.045);
        b.connect(bg).connect(this._masterGain);
        b.start(now + off);
        b.stop(now + off + 0.05);
      });
      return;
    }

    // 橡胶轮胎着地闷响
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    const startHz = type === 'car' ? 92 : type === 'scooter' ? 98 : 115;
    const endHz = type === 'car' ? 32 : 42;
    sub.frequency.setValueAtTime(startHz, now);
    sub.frequency.exponentialRampToValueAtTime(endHz, now + 0.14);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime((type === 'car' ? 0.34 : 0.26) * strength, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    sub.connect(sg).connect(this._masterGain);
    sub.start(now);
    sub.stop(now + 0.2);

    if (type === 'bicycle') {
      // 金属车架共鸣与链条轻晃
      [620, 1180, 2350].forEach((freq, idx) => {
        const res = ctx.createOscillator();
        res.type = 'sine';
        res.frequency.setValueAtTime(freq, now);
        const rg = ctx.createGain();
        rg.gain.setValueAtTime((0.08 / (idx + 1)) * strength, now);
        rg.gain.exponentialRampToValueAtTime(0.0008, now + 0.065);
        res.connect(rg).connect(this._masterGain);
        res.start(now);
        res.stop(now + 0.075);
      });
    } else if (type === 'scooter') {
      // 双减震回弹 + 撑脚金属轻哒
      const click = ctx.createOscillator();
      click.type = 'triangle';
      click.frequency.setValueAtTime(980, now + 0.02);
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.09 * strength, now + 0.02);
      cg.gain.exponentialRampToValueAtTime(0.0008, now + 0.065);
      click.connect(cg).connect(this._masterGain);
      click.start(now + 0.02);
      click.stop(now + 0.075);
    }
  }

  onCrash(type, impactSpeed = 5.0) {
    if (this._isMuted() || !this._ensureInit()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const intensity = clamp(impactSpeed / 22.0, 0.22, 1.0);

    if (intensity > 0.35) {
      this.worldAudio?.duckMusic?.(-2.8, 0.16);
    }

    // 底盘低频冲击
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(type === 'car' ? 92 : 120, now);
    sub.frequency.exponentialRampToValueAtTime(type === 'car' ? 30 : 48, now + 0.16);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime((type === 'car' ? 0.34 : 0.26) * intensity, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    sub.connect(sg).connect(this._masterGain);
    sub.start(now);
    sub.stop(now + 0.21);

    if (type === 'bicycle') {
      [480, 790, 1420].forEach((freq) => {
        const o = ctx.createOscillator();
        o.type = 'triangle';
        o.frequency.setValueAtTime(freq, now);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.085 * intensity, now);
        g.gain.exponentialRampToValueAtTime(0.0008, now + 0.12);
        o.connect(g).connect(this._masterGain);
        o.start(now);
        o.stop(now + 0.13);
      });
    } else {
      // 错开 0 / 28 / 62ms 的塑料/金属碰撞碎响
      const offsets = type === 'car' ? [0, 0.028, 0.062] : [0, 0.032];
      offsets.forEach((off, idx) => {
        const src = ctx.createBufferSource();
        src.buffer = this._whiteNoise;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = idx === 0 ? 720 : idx === 1 ? 1280 : 2800;
        bp.Q.value = idx === 2 ? 2.8 : 1.4;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime((0.24 / (idx + 1)) * intensity, now + off);
        ng.gain.exponentialRampToValueAtTime(0.001, now + off + 0.085);
        src.connect(bp).connect(ng).connect(this._masterGain);
        src.start(now + off, Math.random() * 1.2, 0.09);
      });
    }
  }

  onBoostStart(type) {
    if (this._isMuted() || !this._ensureInit()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    this.worldAudio?.duckMusic?.(-2.4, 0.18);

    if (type === 'plane') {
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(freq, now + i * 0.035);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.11, now + i * 0.035);
        g.gain.exponentialRampToValueAtTime(0.0008, now + i * 0.035 + 0.24);
        o.connect(g);
        g.connect(this._masterGain);
        if (this.reverbSend) g.connect(this.reverbSend);
        o.start(now + i * 0.035);
        o.stop(now + i * 0.035 + 0.26);
      });
      return;
    }

    const src = ctx.createBufferSource();
    src.buffer = this._whiteNoise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 2.1;
    bp.frequency.setValueAtTime(300, now);
    bp.frequency.exponentialRampToValueAtTime(2400, now + 0.40);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(type === 'car' ? 0.20 : 0.14, now + 0.05);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.44);
    src.connect(bp).connect(ng).connect(this._masterGain);
    src.start(now, 0.1, 0.46);
  }

  onMount(type, id = '') {
    if (this._isMuted() || !this._ensureInit()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});

    if (type === 'bicycle') {
      if (String(id).startsWith('shared_')) {
        // 共享单车扫码解锁 "嘀-哒"
        [1046.5, 1567.98].forEach((f, i) => {
          const o = ctx.createOscillator();
          o.type = 'sine';
          o.frequency.setValueAtTime(f, now + i * 0.075);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.16, now + i * 0.075);
          g.gain.exponentialRampToValueAtTime(0.0008, now + i * 0.075 + 0.11);
          o.connect(g).connect(this.sfxBus);
          o.start(now + i * 0.075);
          o.stop(now + i * 0.075 + 0.12);
        });
      } else {
        // 自有单车踢起脚撑咔哒 + 铃铛微闪
        const click = ctx.createOscillator();
        click.type = 'triangle';
        click.frequency.setValueAtTime(640, now);
        click.frequency.exponentialRampToValueAtTime(240, now + 0.05);
        const cg = ctx.createGain();
        cg.gain.setValueAtTime(0.16, now);
        cg.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
        click.connect(cg).connect(this.sfxBus);
        click.start(now);
        click.stop(now + 0.07);
      }
    } else if (type === 'scooter') {
      // 电动车开机提示音 C6-E6-G6
      [1046.5, 1318.5, 1567.98].forEach((f, i) => {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(f, now + i * 0.055);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.14, now + i * 0.055);
        g.gain.exponentialRampToValueAtTime(0.0008, now + i * 0.055 + 0.12);
        o.connect(g).connect(this.sfxBus);
        o.start(now + i * 0.055);
        o.stop(now + i * 0.055 + 0.13);
      });
    } else if (type === 'car') {
      // 厚重关车门闷响 + 通电提示
      const door = ctx.createOscillator();
      door.type = 'sine';
      door.frequency.setValueAtTime(105, now);
      door.frequency.exponentialRampToValueAtTime(38, now + 0.09);
      const dg = ctx.createGain();
      dg.gain.setValueAtTime(0.28, now);
      dg.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      door.connect(dg).connect(this.sfxBus);
      door.start(now);
      door.stop(now + 0.12);

      [523.25, 783.99].forEach((f, i) => {
        const o = ctx.createOscillator();
        o.type = 'triangle';
        o.frequency.setValueAtTime(f, now + 0.12 + i * 0.06);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.11, now + 0.12 + i * 0.06);
        g.gain.exponentialRampToValueAtTime(0.0008, now + 0.12 + i * 0.06 + 0.14);
        o.connect(g).connect(this.sfxBus);
        o.start(now + 0.12 + i * 0.06);
        o.stop(now + 0.12 + i * 0.06 + 0.15);
      });
    } else if (type === 'plane') {
      // 鲸鱼飞机登机泡泡欢呼
      [440, 554.37, 659.25].forEach((f, i) => {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(f, now + i * 0.05);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.14, now + i * 0.05);
        g.gain.exponentialRampToValueAtTime(0.0008, now + i * 0.05 + 0.15);
        o.connect(g).connect(this.sfxBus);
        o.start(now + i * 0.05);
        o.stop(now + i * 0.05 + 0.16);
      });
    }
  }

  onDismount(type) {
    if (this._isMuted() || !this._ensureInit()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(type === 'car' ? 140 : 210, now);
    o.frequency.exponentialRampToValueAtTime(68, now + 0.08);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.10);
    o.connect(g).connect(this.sfxBus);
    o.start(now);
    o.stop(now + 0.11);
  }

  playHorn(type, style = 'sedan') {
    if (this._isMuted() || !this._ensureInit()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    if (now - this._lastHornAt < 0.18) return;
    this._lastHornAt = now;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});

    if (type === 'bicycle') {
      this.sfx?.playBell?.();
      return;
    }
    if (type === 'scooter') {
      this.sfx?.playScooterHorn?.();
      return;
    }
    if (type === 'plane') {
      // 鲸鱼空灵鲸鸣：320 -> 490 -> 380 Hz
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(320, now);
      o.frequency.exponentialRampToValueAtTime(490, now + 0.18);
      o.frequency.exponentialRampToValueAtTime(380, now + 0.48);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1400;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.22, now + 0.06);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.54);
      o.connect(lp).connect(g);
      g.connect(this.sfxBus);
      if (this.reverbSend) g.connect(this.reverbSend);
      o.start(now);
      o.stop(now + 0.56);
      return;
    }

    // 汽车真实双音大三度喇叭（SU7/911 415+523Hz；五菱 523+659Hz）
    const freqs = style === 'micro' ? [523.25, 659.25] : [415.3, 523.25];
    freqs.forEach((freq) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(freq, now);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1950;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.14, now + 0.015);
      g.gain.setValueAtTime(0.13, now + 0.22);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.30);
      o.connect(lp).connect(g).connect(this.sfxBus);
      o.start(now);
      o.stop(now + 0.32);
    });
  }

  playShowroomRev(style = 'sedan') {
    if (this._isMuted() || !this._ensureInit()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    if (now - this._lastRevAt < 0.7) return;
    this._lastRevAt = now;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});

    const o = ctx.createOscillator();
    o.type = style === 'supercar' ? 'sawtooth' : 'triangle';
    const f0 = style === 'supercar' ? 92 : 160;
    const f1 = style === 'supercar' ? 230 : 320;
    o.frequency.setValueAtTime(f0, now);
    o.frequency.exponentialRampToValueAtTime(f1, now + 0.22);
    o.frequency.exponentialRampToValueAtTime(f0 * 1.1, now + 0.55);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1600, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.14, now + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
    o.connect(lp).connect(g).connect(this._masterGain);
    o.start(now);
    o.stop(now + 0.6);
  }
}
