import * as THREE from 'three';
import './loading.css';
import { getPendingGlbTaskCount, onGlbQueueIdle } from '../world/glbOptimizer.js';

const SLIDES = [
  {
    src: '/loading/slide-1-chunxi.jpg',
    theme: 'chunxi',
    index: '01 / 04',
    en: 'CHUNXI ROAD',
    zh: '春熙路 IFS · 复古单车',
    kb: 'kb-a',
  },
  {
    src: '/loading/slide-2-kuanzhai.jpg',
    theme: 'kuanzhai',
    index: '02 / 04',
    en: 'KUANZHAI ALLEY',
    zh: '宽窄巷子 · 黑色电瓶车',
    kb: 'kb-b',
  },
  {
    src: '/loading/slide-3-su7.jpg',
    theme: 'su7',
    index: '03 / 04',
    en: 'FINANCIAL CITY',
    zh: '金融城双子塔 · 小米 SU7',
    kb: 'kb-a',
  },
  {
    src: '/loading/slide-4-whale.jpg',
    theme: 'whale',
    index: '04 / 04',
    en: 'JINJIANG SKYLINE',
    zh: '339 熊猫塔 & 安顺廊桥 · 鲸鱼飞机',
    kb: 'kb-b',
  },
];

const TIPS = [
  '按 E 可随时骑上路边共享单车，或登上出生点旁的梦幻鲸鱼飞机直冲 115 米高空。',
  '走进西北角「刚子超级车行 4S」展厅，可以按 E 试坐全部实车，看中直接按 G 提车开走。',
  '驾驶鲸鱼飞机时按 Space 起飞爬升、C 下降、Shift 彩虹加速，俯瞰 339 熊猫塔与金融城双子塔。',
  '按 T 可一键切换晴朗白天与落日黄昏，全城街灯、4S 展厅与车灯都会同步点亮。',
  '骑行中按 Shift 可冲刺或漂移过弯，按 F 摇车铃/按喇叭，按 Q 让刚子喵喵叫与路人互动。',
  '按数字键 1–4 可切换自由环绕与多角度写真镜头，按 5 随时恢复第三人称跟随视角。',
];

function getStageTextForUrl(url) {
  const u = String(url || '').toLowerCase();
  if (u.includes('gangzi-cat')) return '正在召唤刚子本喵…';
  if (u.includes('su7') || u.includes('vehicle-showroom')) return '正在给 4S 店小米 SU7 抛光…';
  if (u.includes('whale-plane')) return '正在给鲸鱼飞机加注彩虹燃料…';
  if (u.includes('ifs-panda') || u.includes('taikooli') || u.includes('chunxi')) return '正在搭建春熙路与 IFS 爬墙熊猫…';
  if (u.includes('kuanzhai') || u.includes('chuanxi') || u.includes('western-sichuan')) return '正在点亮宽窄巷子红灯笼…';
  if (u.includes('twin-towers') || u.includes('jiaozi') || u.includes('financial-city') || u.includes('global-center')) {
    return '正在点亮金融城双子塔与交子之环…';
  }
  if (u.includes('panda-tower-339') || u.includes('anshun') || u.includes('dongjiao') || u.includes('east-')) {
    return '正在组装 339 熊猫塔与东郊记忆…';
  }
  if (u.includes('panda-base') || u.includes('north-')) return '正在布置北湖熊猫基地竹林…';
  return '正在加载成都大世界资产…';
}

/**
 * GTA V 电影级加载界面控制器：
 * - 统一挂载到 THREE.DefaultLoadingManager 跟踪全城 GLB / HDRI 真实加载进度
 * - 加载完成后停驻在 100% 就绪态，由玩家点击或按 Space/Enter 触发空降（同时解锁音频）
 * - 支持 4 张刚子×成都美漫插画 2.5D 鼠标微视差、硬切转场与手动浏览
 */
export class GtaLoadingScreen {
  constructor({ onReadyToDive = null, bgm = null, minDisplayMs = 1200, maxWaitMs = 14000 } = {}) {
    this.onReadyToDive = onReadyToDive;
    this.bgm = bgm;
    this.minDisplayMs = minDisplayMs;
    this.maxWaitMs = maxWaitMs;

    this.startTime = performance.now();
    this.targetProgress = 6;
    this.displayProgress = 0;
    this.assetsLoaded = false;
    this.catReady = false;
    this.glbQueueIdle = false;
    this.isReady = false;
    this.finished = false;
    this.slideIndex = 0;
    this.tipIndex = Math.floor(Math.random() * TIPS.length);

    this._pointerTargetX = 0;
    this._pointerTargetY = 0;
    this._pointerX = 0;
    this._pointerY = 0;

    this._slideTimer = null;
    this._tipTimer = null;
    this._rafId = null;
    this._safetyTimer = null;
    this._readyTimer = null;
    this._flashTimer = null;

    document.body.classList.add('gta-loading');
    this._buildDom();
    this._bindInteractions();
    this._initBgm();
    this._hookDefaultLoadingManager();
    this._startCarousels();
    this._startMainLoop();

    // 兜底保护：防止极端网络异常导致界面一直卡在 Loading
    this._safetyTimer = setTimeout(() => {
      if (!this.finished && !this.isReady) {
        this.assetsLoaded = true;
        this.catReady = true;
        this.glbQueueIdle = true;
        this._tryFinish();
      }
    }, this.maxWaitMs);
  }

  _buildDom() {
    const existingEl = document.getElementById('gta-loader-root');
    if (existingEl) {
      this.el = existingEl;
    } else {
      const s0 = SLIDES[0];
      this.el = document.createElement('div');
      this.el.className = 'gta-loader';
      this.el.innerHTML = `
        <div class="gta-letterbox-top" aria-hidden="true"></div>
        <div class="gta-letterbox-bottom" aria-hidden="true"></div>
        <div class="gta-slides"></div>
        <div class="gta-vignette" aria-hidden="true"></div>
        <div class="gta-halftone" aria-hidden="true"></div>
        <div class="gta-dust" aria-hidden="true"></div>
        <div class="gta-cut-flash" aria-hidden="true"></div>
        <div class="gta-topbar">
          <div class="gta-district-tag">
            <div class="gta-district-inner">
              <span class="gta-district-index">${s0.index}</span>
              <span class="gta-district-sep">·</span>
              <span class="gta-district-en">${s0.en}</span>
              <span class="gta-district-zh">${s0.zh}</span>
            </div>
          </div>
          <div class="gta-topbar-right">
            <button id="gta-bgm-btn" type="button" class="gta-bgm-btn is-waiting" aria-label="切换加载音乐">
              <span class="gta-bgm-inner">
                <span class="gta-bgm-bars" aria-hidden="true"><i></i><i></i><i></i></span>
                <span class="gta-bgm-label">BGM · 点击开启</span>
              </span>
            </button>
            <div class="gta-slide-nav" aria-label="切换场景海报">
              <button type="button" class="gta-nav-btn" data-dir="-1" aria-label="上一张">‹</button>
              <div class="gta-slide-dots"></div>
              <button type="button" class="gta-nav-btn" data-dir="1" aria-label="下一张">›</button>
            </div>
          </div>
        </div>
        <div class="gta-footer">
          <div class="gta-brand-block">
            <div class="gta-kicker">OPEN WORLD · 1000×1000M</div>
            <div class="gta-title">GANGZI</div>
            <div class="gta-edition-badge"><span>CHENGDU EDITION</span></div>
            <div class="gta-tip-row">
              <div class="gta-tip-text">${TIPS[this.tipIndex]}</div>
            </div>
          </div>
          <div class="gta-status-block">
            <div class="gta-loading-state">
              <span class="gta-stage-text">正在初始化成都街区…</span>
              <span class="gta-percent">0%</span>
              <span class="gta-spinner" aria-hidden="true"></span>
            </div>
            <div class="gta-ready-state" aria-hidden="true">
              <button id="gta-dive-btn" class="gta-dive-btn" type="button">
                <span class="gta-dive-btn-inner">
                  <span class="gta-dive-btn-label">空降成都</span>
                  <span class="gta-dive-btn-key">SPACE / CLICK</span>
                </span>
              </button>
              <div class="gta-ready-hint">← → 切换欣赏成都 4 大片区</div>
            </div>
          </div>
        </div>
      `;
      document.body.appendChild(this.el);
    }

    this.flashEl = document.createElement('div');
    this.flashEl.className = 'gta-dive-flash';
    document.body.appendChild(this.flashEl);

    const slidesContainer = this.el.querySelector('.gta-slides');
    const dotsContainer = this.el.querySelector('.gta-slide-dots');
    dotsContainer.innerHTML = '';
    this.slideEls = [];
    this.dotEls = [];

    SLIDES.forEach((slide, idx) => {
      let slideEl =
        idx === 0 && existingEl
          ? slidesContainer.querySelector(`.gta-slide[data-theme="${slide.theme}"]`)
          : null;

      if (slideEl) {
        const existingImg = slideEl.querySelector('.gta-slide-img');
        if (existingImg) {
          if (existingImg.complete) {
            if (existingImg.naturalWidth > 0) {
              existingImg.classList.add('is-loaded');
            } else {
              existingImg.remove();
            }
          } else {
            existingImg.addEventListener('load', () => {
              existingImg.classList.add('is-loaded');
            });
            existingImg.addEventListener('error', () => {
              existingImg.remove();
            });
          }
        }
      } else {
        slideEl = document.createElement('div');
        slideEl.className = `gta-slide ${slide.kb}${idx === 0 ? ' is-active' : ''}`;
        slideEl.dataset.theme = slide.theme;

        const img = document.createElement('img');
        img.className = 'gta-slide-img';
        img.alt = `${slide.en} · ${slide.zh}`;
        img.decoding = 'async';
        img.loading = idx === 0 ? 'eager' : 'lazy';
        img.addEventListener('load', () => {
          img.classList.add('is-loaded');
        });
        img.addEventListener('error', () => {
          img.remove();
        });
        img.src = slide.src;
        slideEl.appendChild(img);
        slidesContainer.appendChild(slideEl);
      }

      this.slideEls.push(slideEl);

      const dotEl = document.createElement('button');
      dotEl.type = 'button';
      dotEl.className = `gta-slide-dot${idx === 0 ? ' is-active' : ''}`;
      dotEl.setAttribute('aria-label', `查看第 ${idx + 1} 张海报：${slide.zh}`);
      dotEl.addEventListener('click', (e) => {
        e.stopPropagation();
        this._unlockBgmFromGesture();
        this._goToSlide(idx);
      });
      dotsContainer.appendChild(dotEl);
      this.dotEls.push(dotEl);
    });

    this.cutFlashEl = this.el.querySelector('.gta-cut-flash');
    this.districtIndexEl = this.el.querySelector('.gta-district-index');
    this.districtEnEl = this.el.querySelector('.gta-district-en');
    this.districtZhEl = this.el.querySelector('.gta-district-zh');
    this.tipTextEl = this.el.querySelector('.gta-tip-text');
    this.stageTextEl = this.el.querySelector('.gta-stage-text');
    this.percentEl = this.el.querySelector('.gta-percent');
    this.readyStateEl = this.el.querySelector('.gta-ready-state');
    this.diveBtnEl = this.el.querySelector('#gta-dive-btn');
    this.bgmBtnEl = this.el.querySelector('#gta-bgm-btn');
    this.bgmLabelEl = this.el.querySelector('.gta-bgm-label');
    this.navEls = Array.from(this.el.querySelectorAll('.gta-nav-btn'));

    this._syncSlideLabel(0);
    if (this.tipTextEl) {
      this.tipTextEl.textContent = TIPS[this.tipIndex];
    }
  }

  _bindInteractions() {
    this._onNavClick = (e) => {
      e.stopPropagation();
      this._unlockBgmFromGesture();
      const dir = Number(e.currentTarget?.dataset?.dir || 1);
      this._goToSlide(this.slideIndex + dir);
    };
    this.navEls.forEach((btn) => btn.addEventListener('click', this._onNavClick));

    this._onTopbarRightPointer = (e) => e.stopPropagation();
    this.topbarRightEl = this.el.querySelector('.gta-topbar-right');
    this.topbarRightEl?.addEventListener('pointerdown', this._onTopbarRightPointer);

    this._onBgmBtnClick = async (e) => {
      e.stopPropagation();
      if (!this.bgm || this.finished) return;
      await this.bgm.toggleMute();
      this._syncBgmUi();
    };
    this.bgmBtnEl?.addEventListener('click', this._onBgmBtnClick);

    this._onDiveBtnClick = (e) => {
      e.stopPropagation();
      this._triggerDive();
    };
    this.diveBtnEl?.addEventListener('click', this._onDiveBtnClick);

    this._onLoaderClick = (e) => {
      if (this.finished) return;
      if (e.target.closest('.gta-topbar-right')) return;
      if (!this.isReady) {
        this._unlockBgmFromGesture();
        return;
      }
      this._triggerDive();
    };
    this.el.addEventListener('click', this._onLoaderClick);

    this._onKeyDown = (e) => {
      if (this.finished) return;
      if (e.code === 'ArrowLeft') {
        e.preventDefault();
        this._unlockBgmFromGesture();
        this._goToSlide(this.slideIndex - 1);
        return;
      }
      if (e.code === 'ArrowRight') {
        e.preventDefault();
        this._unlockBgmFromGesture();
        this._goToSlide(this.slideIndex + 1);
        return;
      }
      if (this.isReady && (e.code === 'Space' || e.code === 'Enter')) {
        e.preventDefault();
        this._triggerDive();
      }
    };
    window.addEventListener('keydown', this._onKeyDown);

    this._onPointerMove = (e) => {
      if (this.finished) return;
      const w = window.innerWidth || 1;
      const h = window.innerHeight || 1;
      this._pointerTargetX = (e.clientX / w - 0.5) * 2;
      this._pointerTargetY = (e.clientY / h - 0.5) * 2;
    };
    window.addEventListener('pointermove', this._onPointerMove, { passive: true });
  }

  async _initBgm() {
    if (!this.bgm) {
      if (this.bgmBtnEl) this.bgmBtnEl.style.display = 'none';
      return;
    }
    await this.bgm.start({ fromUserGesture: false });
    this._syncBgmUi();
  }

  async _unlockBgmFromGesture() {
    if (!this.bgm || this.finished || this.bgm.muted || this.bgm.playing) return;
    await this.bgm.start({ fromUserGesture: true });
    this._syncBgmUi();
  }

  _syncBgmUi() {
    if (!this.bgmBtnEl || !this.bgm) return;
    const { playing, muted } = this.bgm.getState();
    this.bgmBtnEl.classList.remove('is-waiting', 'is-playing', 'is-muted');
    if (muted) {
      this.bgmBtnEl.classList.add('is-muted');
      if (this.bgmLabelEl) this.bgmLabelEl.textContent = 'BGM · OFF';
    } else if (playing) {
      this.bgmBtnEl.classList.add('is-playing');
      if (this.bgmLabelEl) this.bgmLabelEl.textContent = 'BGM · ON';
    } else {
      this.bgmBtnEl.classList.add('is-waiting');
      if (this.bgmLabelEl) this.bgmLabelEl.textContent = 'BGM · 点击开启';
    }
  }

  _syncSlideLabel(idx) {
    const s = SLIDES[idx];
    if (!s) return;
    if (this.districtIndexEl) this.districtIndexEl.textContent = s.index;
    if (this.districtEnEl) this.districtEnEl.textContent = s.en;
    if (this.districtZhEl) this.districtZhEl.textContent = s.zh;
  }

  _goToSlide(nextIndex, { resetTimer = true } = {}) {
    if (this.finished) return;
    const total = SLIDES.length;
    const normalized = ((nextIndex % total) + total) % total;
    if (normalized === this.slideIndex) return;

    this.slideIndex = normalized;

    if (this.cutFlashEl) {
      clearTimeout(this._flashTimer);
      this.cutFlashEl.classList.add('is-flash');
      this._flashTimer = setTimeout(() => {
        this.cutFlashEl?.classList.remove('is-flash');
      }, 140);
    }

    this.slideEls.forEach((el, i) => {
      if (i === this.slideIndex) {
        el.classList.remove('is-active');
        void el.offsetWidth;
        el.classList.add('is-active');
      } else {
        el.classList.remove('is-active');
      }
    });
    this.dotEls.forEach((dot, i) => dot.classList.toggle('is-active', i === this.slideIndex));
    this._syncSlideLabel(this.slideIndex);

    if (resetTimer) {
      this._restartSlideTimer();
    }
  }

  _hookDefaultLoadingManager() {
    const manager = THREE.DefaultLoadingManager;
    const prevOnProgress = manager.onProgress;
    const prevOnLoad = manager.onLoad;
    const prevOnError = manager.onError;

    manager.onProgress = (url, itemsLoaded, itemsTotal) => {
      if (typeof prevOnProgress === 'function') prevOnProgress(url, itemsLoaded, itemsTotal);
      if (this.finished || this.isReady) return;
      const ratio = itemsTotal > 0 ? itemsLoaded / itemsTotal : 0.5;
      this.targetProgress = Math.max(this.targetProgress, 8 + ratio * 80);
      this.setStageText(getStageTextForUrl(url));
    };

    manager.onLoad = () => {
      if (typeof prevOnLoad === 'function') prevOnLoad();
      if (this.finished || this.isReady) return;
      this.assetsLoaded = true;
      this.targetProgress = Math.max(this.targetProgress, 90);
      this.setStageText('正在合并成都街区网格与材质…');
      this._waitForGlbQueue();
    };

    manager.onError = (url) => {
      if (typeof prevOnError === 'function') prevOnError(url);
      console.warn('[GtaLoadingScreen] 资源加载异常（已跳过）:', url);
    };
  }

  _waitForGlbQueue() {
    if (getPendingGlbTaskCount() === 0) {
      this.glbQueueIdle = true;
      this.targetProgress = Math.max(this.targetProgress, 98);
      this._tryFinish();
      return;
    }
    onGlbQueueIdle(() => {
      this.glbQueueIdle = true;
      this.targetProgress = Math.max(this.targetProgress, 98);
      this._tryFinish();
    });
  }

  markCatReady() {
    this.catReady = true;
    this.targetProgress = Math.max(this.targetProgress, 65);
    if (this.assetsLoaded && !this.glbQueueIdle) {
      this._waitForGlbQueue();
    } else {
      this._tryFinish();
    }
  }

  setStageText(text) {
    if (this.stageTextEl && text) {
      this.stageTextEl.textContent = text;
    }
  }

  triggerDiveFlash() {
    if (!this.flashEl) return;
    this.flashEl.classList.add('is-pulse');
    setTimeout(() => {
      this.flashEl?.classList.remove('is-pulse');
    }, 160);
  }

  _restartSlideTimer() {
    clearInterval(this._slideTimer);
    this._slideTimer = setInterval(() => {
      if (this.finished) return;
      this._goToSlide(this.slideIndex + 1, { resetTimer: false });
    }, 5200);
  }

  _startCarousels() {
    this._restartSlideTimer();

    this._tipTimer = setInterval(() => {
      if (this.finished || !this.tipTextEl) return;
      this.tipTextEl.style.opacity = '0';
      setTimeout(() => {
        if (this.finished || !this.tipTextEl) return;
        this.tipIndex = (this.tipIndex + 1) % TIPS.length;
        this.tipTextEl.textContent = TIPS[this.tipIndex];
        this.tipTextEl.style.opacity = '1';
      }, 300);
    }, 5600);
  }

  _startMainLoop() {
    const tick = () => {
      if (this.finished) return;

      if (!this.isReady) {
        const diff = this.targetProgress - this.displayProgress;
        this.displayProgress += Math.max(diff * 0.14, diff > 0.2 ? 0.45 : 0);
        if (this.displayProgress > this.targetProgress) {
          this.displayProgress = this.targetProgress;
        }
        const pct = Math.min(100, Math.round(this.displayProgress));
        if (this.percentEl) this.percentEl.textContent = `${pct}%`;
      }

      // 2.5D 鼠标微视差平滑插值（插画与前景 UI 反向微移）
      this._pointerX += (this._pointerTargetX - this._pointerX) * 0.08;
      this._pointerY += (this._pointerTargetY - this._pointerY) * 0.08;
      this.el.style.setProperty('--px', `${(-this._pointerX * 16).toFixed(2)}px`);
      this.el.style.setProperty('--py', `${(-this._pointerY * 10).toFixed(2)}px`);
      this.el.style.setProperty('--ui-px', `${(this._pointerX * 6).toFixed(2)}px`);
      this.el.style.setProperty('--ui-py', `${(this._pointerY * 4).toFixed(2)}px`);

      this._rafId = requestAnimationFrame(tick);
    };
    this._rafId = requestAnimationFrame(tick);
  }

  _tryFinish() {
    if (this.finished || this.isReady || this._readyTimer) return;
    if (!this.assetsLoaded || !this.catReady || !this.glbQueueIdle) return;

    this.targetProgress = 100;
    this.setStageText('成都街区已就绪…');

    const elapsed = performance.now() - this.startTime;
    const waitMore = Math.max(180, this.minDisplayMs - elapsed);
    this._readyTimer = setTimeout(() => {
      this._readyTimer = null;
      this._enterReadyState();
    }, waitMore);
  }

  _enterReadyState() {
    if (this.finished || this.isReady) return;
    this.isReady = true;
    this.displayProgress = 100;
    if (this.percentEl) this.percentEl.textContent = '100%';
    this.el.classList.add('is-ready');
    this.readyStateEl?.setAttribute('aria-hidden', 'false');
  }

  _triggerDive() {
    if (this.finished || !this.isReady) return;
    this.finished = true;

    clearInterval(this._slideTimer);
    clearInterval(this._tipTimer);
    clearTimeout(this._safetyTimer);
    clearTimeout(this._readyTimer);
    clearTimeout(this._flashTimer);
    if (this._rafId) cancelAnimationFrame(this._rafId);

    this.navEls.forEach((btn) => btn.removeEventListener('click', this._onNavClick));
    this.topbarRightEl?.removeEventListener('pointerdown', this._onTopbarRightPointer);
    this.bgmBtnEl?.removeEventListener('click', this._onBgmBtnClick);
    this.diveBtnEl?.removeEventListener('click', this._onDiveBtnClick);
    this.el.removeEventListener('click', this._onLoaderClick);
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('pointermove', this._onPointerMove);

    this.bgm?.fadeOutForDive(1.65);
    this.el.classList.add('is-exiting');

    // 在用户点击/按键的同步调用栈内直接触发，确保浏览器允许 AudioContext 解锁发声
    if (typeof this.onReadyToDive === 'function') {
      this.onReadyToDive();
    }

    setTimeout(() => {
      this.el?.remove();
    }, 620);
  }

  revealHud() {
    document.body.classList.remove('gta-loading');
    this._showArrivalBanner();
    setTimeout(() => {
      this.flashEl?.remove();
    }, 450);
  }

  _showArrivalBanner() {
    const banner = document.createElement('div');
    banner.className = 'gta-arrival-banner';
    banner.innerHTML = `
      <div class="gta-arrival-kicker">WELCOME TO</div>
      <div class="gta-arrival-title">CHENGDU · 成都</div>
      <div class="gta-arrival-line"></div>
    `;
    document.body.appendChild(banner);

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        banner.classList.add('is-visible');
      });
    });

    setTimeout(() => {
      banner.classList.add('is-leaving');
      setTimeout(() => {
        banner.remove();
      }, 520);
    }, 2400);
  }
}
