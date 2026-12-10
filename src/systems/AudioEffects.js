export class SoundFX {
  constructor({ worldAudio = null } = {}) {
    this.worldAudio = worldAudio;
    this.ctx = null;
    this.masterGain = null;
    this.noiseBuffer = null;
    this.muted = false;
    this.lastBumpAt = 0;

    const unlock = () => this._ensureContext();
    ['pointerdown', 'keydown', 'click', 'touchstart'].forEach((evt) => {
      window.addEventListener(evt, unlock, { passive: true, once: false });
    });
  }

  _ensureContext() {
    try {
      if (!this.ctx) {
        const sharedCtx = this.worldAudio?.getContext?.() || null;
        if (sharedCtx) {
          this.ctx = sharedCtx;
        } else {
          const AudioCtx = window.AudioContext || window.webkitAudioContext;
          if (!AudioCtx) return null;
          this.ctx = new AudioCtx();
        }
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : 0.42;
        const targetBus = this.worldAudio?.getBus?.('sfx') || this.ctx.destination;
        this.masterGain.connect(targetBus);

        const len = Math.floor(this.ctx.sampleRate * 0.6);
        this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = this.noiseBuffer.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  /**
   * 确保在 AudioContext 解锁（running）后立刻调度发声，防止首次按键丢音
   */
  _play(fn) {
    const ctx = this._ensureContext();
    if (!ctx || this.muted) return;
    if (ctx.state === 'running') {
      fn(ctx, ctx.currentTime);
    } else {
      ctx.resume().then(() => {
        if (!this.muted) fn(ctx, ctx.currentTime);
      }).catch(() => {});
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.42, this.ctx.currentTime, 0.02);
    }
  }

  playJump() {
    this._play((ctx, now) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(560, now + 0.14);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.32, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
      osc.connect(gain).connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.18);
    });
  }

  playLand() {
    this._play((ctx, now) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(58, now + 0.09);
      gain.gain.setValueAtTime(0.35, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      osc.connect(gain).connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.12);
    });
  }

  playFishPickup(combo = 1) {
    this._play((ctx, now) => {
      const scale = [523.25, 587.33, 659.25, 783.99, 880.0];
      const base = scale[Math.min(scale.length - 1, Math.max(0, combo - 1))];
      [base, base * 1.25].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const t0 = now + i * 0.065;
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t0);
        gain.gain.setValueAtTime(0.001, t0);
        gain.gain.linearRampToValueAtTime(0.36, t0 + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.22);
        osc.connect(gain).connect(this.masterGain);
        osc.start(t0);
        osc.stop(t0 + 0.24);
      });
    });
  }

  playBell() {
    this._play((ctx, now) => {
      [0, 0.11].forEach((delay) => {
        [1560, 3120, 4180].forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          const t0 = now + delay;
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, t0);
          gain.gain.setValueAtTime(0.001, t0);
          gain.gain.linearRampToValueAtTime(0.24 / (idx + 1), t0 + 0.006);
          gain.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.42);
          osc.connect(gain).connect(this.masterGain);
          osc.start(t0);
          osc.stop(t0 + 0.45);
        });
      });
    });
  }

  /**
   * 台铃电瓶车清脆电子喇叭（“嘀嘀！”）
   */
  playScooterHorn() {
    this._play((ctx, now) => {
      [0, 0.14].forEach((offset) => {
        [680, 850].forEach((freq) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          const t0 = now + offset;
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(freq, t0);
          const lp = ctx.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.setValueAtTime(2200, t0);
          gain.gain.setValueAtTime(0.001, t0);
          gain.gain.linearRampToValueAtTime(0.16, t0 + 0.01);
          gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.09);
          osc.connect(lp).connect(gain).connect(this.masterGain);
          osc.start(t0);
          osc.stop(t0 + 0.10);
        });
      });
    });
  }

  playMount() {
    this._play((ctx, now) => {
      [330, 440, 660].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const t0 = now + i * 0.05;
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t0);
        gain.gain.setValueAtTime(0.26, t0);
        gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.14);
        osc.connect(gain).connect(this.masterGain);
        osc.start(t0);
        osc.stop(t0 + 0.15);
      });
    });
  }

  playBump() {
    const nowMs = performance.now();
    if (nowMs - this.lastBumpAt < 250) return;
    this.lastBumpAt = nowMs;
    this._play((ctx, now) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(160, now);
      osc.frequency.exponentialRampToValueAtTime(62, now + 0.11);
      gain.gain.setValueAtTime(0.4, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(gain).connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.13);
    });
  }

  /**
   * 播放真实录制的家猫叫声（Wikimedia Commons 开源真实猫叫 MP3，3 条轮播，彻底告别合成器电子音）
   */
  _initRealMeows() {
    if (this._meowBase || typeof Audio === 'undefined') return;
    const audio = new Audio(
      'https://upload.wikimedia.org/wikipedia/commons/transcoded/6/62/Meow.ogg/Meow.ogg.mp3'
    );
    audio.preload = 'auto';
    audio.volume = 0.9;
    this._meowBase = audio;
  }

  playMeow() {
    if (this.muted || typeof Audio === 'undefined') return;
    try {
      this._initRealMeows();
      if (!this._meowBase) return;
      const clip = this._meowBase.cloneNode();
      clip.volume = 0.9;
      clip.playbackRate = 0.97 + Math.random() * 0.06;
      clip.play().catch(() => {
        this._meowBase.currentTime = 0;
        this._meowBase.play().catch(() => {});
      });
    } catch {
      // ignore playback error
    }
  }

  playBusHonk() {
    this._play((ctx, now) => {
      [0, 0.16].forEach((offset) => {
        [440, 554.37].forEach((freq) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          const t0 = now + offset;
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq, t0);
          gain.gain.setValueAtTime(0.001, t0);
          gain.gain.linearRampToValueAtTime(0.18, t0 + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.11);
          osc.connect(gain).connect(this.masterGain);
          osc.start(t0);
          osc.stop(t0 + 0.12);
        });
      });
    });
  }

  playPigeonFlap() {
    this._play((ctx, now) => {
      const dur = 0.48;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(950, now);
      filter.Q.value = 1.6;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      [0.02, 0.12, 0.22, 0.34].forEach((t, idx) => {
        const peak = 0.26 * (1 - idx * 0.14);
        gain.gain.linearRampToValueAtTime(peak, now + t);
        gain.gain.exponentialRampToValueAtTime(0.015, now + t + 0.08);
      });
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      src.connect(filter).connect(gain).connect(this.masterGain);
      src.start(now);
      src.stop(now + dur + 0.02);
    });
  }

  playMissionSuccess() {
    this._play((ctx, now) => {
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const t0 = now + i * 0.075;
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t0);
        gain.gain.setValueAtTime(0.001, t0);
        gain.gain.linearRampToValueAtTime(0.30, t0 + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.32);
        osc.connect(gain).connect(this.masterGain);
        osc.start(t0);
        osc.stop(t0 + 0.35);
      });
    });
  }

  playRampWhoosh() {
    this._play((ctx, now) => {
      const dur = 0.36;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(320, now);
      filter.frequency.exponentialRampToValueAtTime(1680, now + dur);
      filter.Q.value = 2.4;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.28, now + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      src.connect(filter).connect(gain).connect(this.masterGain);
      src.start(now);
      src.stop(now + dur + 0.02);
    });
  }
}
