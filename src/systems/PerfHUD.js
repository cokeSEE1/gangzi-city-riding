/**
 * 轻量级实时性能监控浮窗（PerfHUD）
 * 用于成都 1000×1000m 大地图扩容期间实时监控 FPS、Draw Calls、三角面数与当前视距模式
 */
export class PerfHUD {
  constructor(container = document.body) {
    this.container = container;
    this.el = null;
    this._frames = 0;
    this._accum = 0;
    this._fps = 60;
    this._visible = false;
    this._onKeyDown = null;

    if (typeof document !== 'undefined' && this.container) {
      this._createDOM();
      this._bindToggleKey();
    }
  }

  _bindToggleKey() {
    if (typeof window === 'undefined') return;
    this._onKeyDown = (e) => {
      if (e.repeat || e.code !== 'F3') return;
      if (document.body?.classList.contains('gta-loading')) return;
      e.preventDefault();
      this.toggle();
    };
    window.addEventListener('keydown', this._onKeyDown);
  }

  setVisible(visible) {
    this._visible = Boolean(visible);
    if (!this.el) return;
    this.el.style.display = this._visible ? 'block' : 'none';
    if (this._visible) {
      this._accum = 0.35;
    }
  }

  toggle() {
    this.setVisible(!this._visible);
    return this._visible;
  }

  _createDOM() {
    const el = document.createElement('div');
    el.className = 'perf-hud';
    el.style.cssText = [
      'position: fixed;',
      'top: 16px;',
      'right: 16px;',
      'z-index: 20;',
      'padding: 8px 12px;',
      'border-radius: 12px;',
      'background: rgba(15, 23, 42, 0.72);',
      'backdrop-filter: blur(10px);',
      '-webkit-backdrop-filter: blur(10px);',
      'border: 1px solid rgba(255, 255, 255, 0.14);',
      'color: #e2e8f0;',
      'font-family: ui-monospace, SFMono-Regular, Menlo, monospace;',
      'font-size: 11px;',
      'line-height: 1.55;',
      'pointer-events: none;',
      'user-select: none;',
      'min-width: 158px;',
      'display: none;',
    ].join(' ');
    el.innerHTML = '<div>FPS: <strong>--</strong> · DC: <strong>--</strong></div><div>Tris: <strong>--</strong> · Mode: <strong>地面</strong></div>';
    this.container.appendChild(el);
    this.el = el;
  }

  update(
    rawDt,
    renderer,
    {
      altitude = 0,
      isAerial = false,
      colliderCandidates = 0,
      activeChunks = 0,
      totalChunks = 0,
      districtName = '',
    } = {}
  ) {
    if (!this.el || !this._visible) return;
    this._frames += 1;
    this._accum += rawDt;

    if (this._accum >= 0.35) {
      this._fps = Math.round(this._frames / this._accum);
      this._frames = 0;
      this._accum = 0;

      const info = renderer?.info?.render;
      const calls = info ? info.calls : 0;
      const tris = info ? Math.round(info.triangles / 1000) : 0;
      const fpsColor = this._fps >= 55 ? '#4ade80' : this._fps >= 40 ? '#facc15' : '#f87171';
      const modeText = isAerial ? `空中 ${Math.round(altitude)}m` : '地面';
      const chunkText = totalChunks > 0 ? ` · Chunks: <strong>${activeChunks}/${totalChunks}</strong>` : '';
      const areaLine = districtName ? `<div>片区: <strong style="color:#7dd3fc">${districtName}</strong></div>` : '';

      this.el.innerHTML =
        `<div>FPS: <strong style="color:${fpsColor}">${this._fps}</strong> · DC: <strong>${calls}</strong></div>` +
        `<div>Tris: <strong>${tris}k</strong> · Coll: <strong>${colliderCandidates}</strong></div>` +
        `<div>视图: <strong>${modeText}</strong>${chunkText}</div>` +
        areaLine;
    }
  }

  dispose() {
    if (typeof window !== 'undefined' && this._onKeyDown) {
      window.removeEventListener('keydown', this._onKeyDown);
      this._onKeyDown = null;
    }
    if (this.el && this.el.parentNode) {
      this.el.parentNode.removeChild(this.el);
    }
    this.el = null;
  }
}
