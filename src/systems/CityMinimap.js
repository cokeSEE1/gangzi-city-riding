import { CHENGDU_DISTRICTS, CHENGDU_METRICS, getRiverCenterX } from '../world/ChengduLayout.js';
import { CHENGDU_LANDMARKS } from '../config/world.config.js';

/**
 * CityMinimap
 * 零外部依赖的半透明毛玻璃圆角城市小地图雷达
 * 支持成都 1000×1000m 大地图（五大片区、锦江 S 弯、天府/蜀都大道、一二环、10 大地标）与旧版 200×200 地图
 */
export class CityMinimap {
  constructor(container, options = {}) {
    this.container = container || (typeof document !== 'undefined' ? document.body : null);
    this.size = options.size || 150;
    this.position = options.position || 'bottom-right';
    this.world = options.world || null;
    this.brandStores = Array.isArray(options.brandStores) ? options.brandStores : [];
    this.vehicleShop = options.vehicleShop || null;
    this.bounds = this._normalizeBounds(options.bounds ?? this.world?.bounds);

    this._dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    this._padding = 14;
    this._mapSpan = this.size - this._padding * 2;
    this._startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();

    this.wrapper = null;
    this.canvas = null;
    this.ctx = null;
    this._staticCanvas = null;

    if (this.container && typeof document !== 'undefined') {
      this._createDOM();
      this._bakeStaticMap();
    }
  }

  update({
    actorPos = null,
    actorYaw = 0,
    bikePos = null,
    scooterPos = null,
    isMounted = false,
    fishPositions = [],
    missionTarget = null,
  } = {}) {
    if (!this.ctx) return;

    const ctx = this.ctx;
    const size = this.size;
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - this._startTime;
    const t = now * 0.001;

    ctx.clearRect(0, 0, size, size);

    if (this._staticCanvas) {
      ctx.drawImage(this._staticCanvas, 0, 0, size, size);
    }

    if (Array.isArray(fishPositions) && fishPositions.length > 0) {
      this._drawFishMarkers(ctx, fishPositions, t);
    }

    // 绘制当前外卖目标脉冲点（取餐橙金色 #ffa726 / 送餐翠绿色 #10b981）
    if (missionTarget && Number.isFinite(missionTarget.x) && Number.isFinite(missionTarget.z)) {
      const mp = this._worldToCanvas(missionTarget.x, missionTarget.z);
      const pulse = (t * 1.45) % 1.0;
      const hex = missionTarget.color || '#10b981';
      ctx.save();
      ctx.beginPath();
      ctx.arc(mp.x, mp.y, 4.5 + pulse * 8.0, 0, Math.PI * 2);
      ctx.strokeStyle = hex;
      ctx.globalAlpha = (1 - pulse) * 0.85;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(mp.x, mp.y, 4.0, 0, Math.PI * 2);
      ctx.fillStyle = hex;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    }

    if (bikePos && !isMounted) {
      const bp = this._worldToCanvas(bikePos.x, bikePos.z);
      this._drawBikeIcon(ctx, bp.x, bp.y, t);
    }
    if (scooterPos && !isMounted) {
      const sp = this._worldToCanvas(scooterPos.x, scooterPos.z);
      ctx.save();
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 5.2, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(17, 24, 39, 0.85)';
      ctx.fill();
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
    }

    if (actorPos) {
      const ap = this._worldToCanvas(actorPos.x, actorPos.z);
      this._drawActorArrow(ctx, ap.x, ap.y, actorYaw, isMounted);
    }

    this._drawCompassOverlay(ctx);
  }

  setVisible(visible) {
    if (this.wrapper) {
      this.wrapper.style.display = visible ? 'block' : 'none';
    }
  }

  dispose() {
    if (this.wrapper && this.wrapper.parentNode) {
      this.wrapper.parentNode.removeChild(this.wrapper);
    }
    this.wrapper = null;
    this.canvas = null;
    this.ctx = null;
    this._staticCanvas = null;
  }

  _normalizeBounds(raw) {
    if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
      return { minX: -raw, maxX: raw, minZ: -raw, maxZ: raw };
    }
    if (raw && typeof raw === 'object') {
      if (
        Number.isFinite(raw.minX) &&
        Number.isFinite(raw.maxX) &&
        Number.isFinite(raw.minZ) &&
        Number.isFinite(raw.maxZ)
      ) {
        return { minX: raw.minX, maxX: raw.maxX, minZ: raw.minZ, maxZ: raw.maxZ };
      }
      if (Number.isFinite(raw.halfSize) && raw.halfSize > 0) {
        const h = raw.halfSize;
        return { minX: -h, maxX: h, minZ: -h, maxZ: h };
      }
      if (Number.isFinite(raw.x) && Number.isFinite(raw.z)) {
        const hx = Math.abs(raw.x) || 40;
        const hz = Math.abs(raw.z) || 40;
        return { minX: -hx, maxX: hx, minZ: -hz, maxZ: hz };
      }
    }
    return { minX: -92, maxX: 92, minZ: -92, maxZ: 92 };
  }

  _createDOM() {
    const wrapper = document.createElement('div');
    wrapper.className = 'city-minimap-radar';

    const verticalPos = this.position === 'top-right' ? 'top: 112px;' : 'bottom: 84px;';
    wrapper.style.cssText = [
      'position: fixed;',
      verticalPos,
      'right: 16px;',
      `width: ${this.size}px;`,
      `height: ${this.size}px;`,
      'border-radius: 16px;',
      'background: rgba(15, 23, 42, 0.72);',
      'backdrop-filter: blur(12px);',
      '-webkit-backdrop-filter: blur(12px);',
      'border: 1px solid rgba(255, 255, 255, 0.18);',
      'box-shadow: 0 10px 30px rgba(0, 0, 0, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.12);',
      'overflow: hidden;',
      'z-index: 11;',
      'pointer-events: none;',
      'user-select: none;',
    ].join(' ');

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(this.size * this._dpr);
    canvas.height = Math.round(this.size * this._dpr);
    canvas.style.width = `${this.size}px`;
    canvas.style.height = `${this.size}px`;
    canvas.style.display = 'block';

    const ctx = canvas.getContext('2d');
    ctx.scale(this._dpr, this._dpr);

    wrapper.appendChild(canvas);
    this.container.appendChild(wrapper);

    this.wrapper = wrapper;
    this.canvas = canvas;
    this.ctx = ctx;
  }

  _bakeStaticMap() {
    const offscreen = document.createElement('canvas');
    offscreen.width = Math.round(this.size * this._dpr);
    offscreen.height = Math.round(this.size * this._dpr);
    const ctx = offscreen.getContext('2d');
    ctx.scale(this._dpr, this._dpr);

    const s = this.size;
    const cx = s * 0.5;
    const cy = s * 0.5;
    const pad = this._padding;
    const span = this._mapSpan;
    const half = span * 0.5;

    const bgGrad = ctx.createRadialGradient(cx, cy, 8, cx, cy, s * 0.65);
    bgGrad.addColorStop(0, 'rgba(30, 48, 66, 0.56)');
    bgGrad.addColorStop(1, 'rgba(15, 23, 42, 0.22)');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, s, s);

    if (this.world?.mapType === 'chengdu') {
      this._bakeChengduStaticLayer(ctx, cx, cy);
    } else {
      // 旧版 200x200 双环大城市底图
      const pInner = this._worldToCanvas(-32, -32);
      const pInner2 = this._worldToCanvas(32, 32);
      const pOuter = this._worldToCanvas(-66, -66);
      const pOuter2 = this._worldToCanvas(66, 66);

      ctx.save();
      this._roundRectPath(ctx, pOuter.x, pOuter.y, pOuter2.x - pOuter.x, pOuter2.y - pOuter.y, 10);
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.25)';
      ctx.lineWidth = 4.5;
      ctx.stroke();

      this._roundRectPath(ctx, pInner.x, pInner.y, pInner2.x - pInner.x, pInner2.y - pInner.y, 6);
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.30)';
      ctx.lineWidth = 4.5;
      ctx.stroke();

      ctx.strokeStyle = 'rgba(226, 232, 240, 0.32)';
      ctx.lineWidth = 5.5;
      ctx.beginPath();
      ctx.moveTo(cx, pOuter.y);
      ctx.lineTo(cx, pOuter2.y);
      ctx.moveTo(pOuter.x, cy);
      ctx.lineTo(pOuter2.x, cy);
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, 9.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(226, 232, 240, 0.24)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(52, 211, 153, 0.26)';
      ctx.fill();
      ctx.restore();
    }

    // 4 家品牌外卖店固定地标点
    const brandColors = {
      kfc: '#ef4444',
      luckin: '#3b82f6',
      heytea: '#f8fafc',
      mcdonalds: '#facc15',
    };
    for (const store of this.brandStores) {
      const sp = this._worldToCanvas(store.x, store.z);
      ctx.save();
      ctx.fillStyle = brandColors[store.id] || '#fb923c';
      ctx.fillRect(sp.x - 3, sp.y - 3, 6, 6);
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.9)';
      ctx.lineWidth = 1;
      ctx.strokeRect(sp.x - 3, sp.y - 3, 6, 6);
      ctx.restore();
    }

    // 3D 刚子超级车行金色 4S 地标
    if (this.vehicleShop && Number.isFinite(this.vehicleShop.x) && Number.isFinite(this.vehicleShop.z)) {
      const vp = this._worldToCanvas(this.vehicleShop.x, this.vehicleShop.z);
      ctx.save();
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(vp.x - 4.5, vp.y - 4.5, 9, 9);
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(vp.x - 4.5, vp.y - 4.5, 9, 9);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 7px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('4S', vp.x, vp.y + 0.5);
      ctx.restore();
    }

    this._staticCanvas = offscreen;
  }

  _bakeChengduStaticLayer(ctx, cx, cy) {
    const m = CHENGDU_METRICS;
    const pTopLeft = this._worldToCanvas(-m.bounds, -m.bounds);
    const pBotRight = this._worldToCanvas(m.bounds, m.bounds);
    const pN = this._worldToCanvas(-m.bounds, -150);
    const pS = this._worldToCanvas(-m.bounds, 145);
    const pCenterTL = this._worldToCanvas(-132, -132);
    const pCenterBR = this._worldToCanvas(132, 132);

    // 1. 成都五大片区柔和色块
    ctx.save();
    ctx.fillStyle = CHENGDU_DISTRICTS.north.mapTint;
    ctx.fillRect(pTopLeft.x, pTopLeft.y, pBotRight.x - pTopLeft.x, pN.y - pTopLeft.y);
    ctx.fillStyle = CHENGDU_DISTRICTS.south.mapTint;
    ctx.fillRect(pTopLeft.x, pS.y, pBotRight.x - pTopLeft.x, pBotRight.y - pS.y);
    ctx.fillStyle = CHENGDU_DISTRICTS.west.mapTint;
    ctx.fillRect(pTopLeft.x, pN.y, pCenterTL.x - pTopLeft.x, pS.y - pN.y);
    ctx.fillStyle = CHENGDU_DISTRICTS.east.mapTint;
    ctx.fillRect(pCenterBR.x, pN.y, pBotRight.x - pCenterBR.x, pS.y - pN.y);
    ctx.fillStyle = CHENGDU_DISTRICTS.center.mapTint;
    ctx.fillRect(pCenterTL.x, pCenterTL.y, pCenterBR.x - pCenterTL.x, pCenterBR.y - pCenterTL.y);
    ctx.restore();

    // 2. 锦江 S 弯水系
    ctx.save();
    ctx.beginPath();
    for (let z = -m.bounds; z <= m.bounds; z += 25) {
      const pt = this._worldToCanvas(getRiverCenterX(z), z);
      if (z === -m.bounds) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    }
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();

    // 3. 道路骨架：外围次干道 (±380)、二环高架 (±260)、一环路 (±140)、天府/蜀都十字主轴
    const pInner1 = this._worldToCanvas(-m.innerRing, -m.innerRing);
    const pInner2 = this._worldToCanvas(m.innerRing, m.innerRing);
    const pVia1 = this._worldToCanvas(-m.viaductRing, -m.viaductRing);
    const pVia2 = this._worldToCanvas(m.viaductRing, m.viaductRing);
    const pOut1 = this._worldToCanvas(-380, -380);
    const pOut2 = this._worldToCanvas(380, 380);

    ctx.save();
    this._roundRectPath(ctx, pOut1.x, pOut1.y, pOut2.x - pOut1.x, pOut2.y - pOut1.y, 6);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // 二环高架（淡琥珀高亮线）
    this._roundRectPath(ctx, pVia1.x, pVia1.y, pVia2.x - pVia1.x, pVia2.y - pVia1.y, 7);
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.58)';
    ctx.lineWidth = 2.8;
    ctx.stroke();

    // 一环路
    this._roundRectPath(ctx, pInner1.x, pInner1.y, pInner2.x - pInner1.x, pInner2.y - pInner1.y, 5);
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.42)';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // 天府大道（南北）与蜀都大道（东西）
    ctx.strokeStyle = 'rgba(241, 245, 249, 0.52)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(cx, pTopLeft.y);
    ctx.lineTo(cx, pBotRight.y);
    ctx.moveTo(pTopLeft.x, cy);
    ctx.lineTo(pBotRight.x, cy);
    ctx.stroke();
    ctx.restore();

    // 4. 天府中心广场圆盘
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, 4.8, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(254, 240, 138, 0.55)';
    ctx.fill();
    ctx.restore();

    // 5. 10 大成都地标标点（P1 金色 / P2 天青 / P3 翠绿）
    const priorityColors = { 1: '#facc15', 2: '#38bdf8', 3: '#34d399' };
    for (const lm of CHENGDU_LANDMARKS) {
      const lp = this._worldToCanvas(lm.x, lm.z);
      ctx.save();
      ctx.beginPath();
      ctx.arc(lp.x, lp.y, lm.priority === 1 ? 2.8 : 2.3, 0, Math.PI * 2);
      ctx.fillStyle = priorityColors[lm.priority] || '#e2e8f0';
      ctx.fill();
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.lineWidth = 0.9;
      ctx.stroke();
      ctx.restore();
    }
  }

  _worldToCanvas(wx, wz) {
    const { minX, maxX, minZ, maxZ } = this.bounds;
    const spanX = Math.max(maxX - minX, 0.001);
    const spanZ = Math.max(maxZ - minZ, 0.001);

    const nx = Math.max(0, Math.min(1, (wx - minX) / spanX));
    const nz = Math.max(0, Math.min(1, (wz - minZ) / spanZ));

    return {
      x: this._padding + nx * this._mapSpan,
      y: this._padding + nz * this._mapSpan,
    };
  }

  _drawFishMarkers(ctx, fishPositions, t) {
    for (let i = 0; i < fishPositions.length; i++) {
      const item = fishPositions[i];
      if (!item || item.collected === true) continue;

      const pos = item.position || item;
      if (!Number.isFinite(pos.x) || !Number.isFinite(pos.z)) continue;

      const p = this._worldToCanvas(pos.x, pos.z);
      const pulse = 0.5 + 0.5 * Math.sin(t * 4.6 + i * 1.15);

      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.2 + pulse * 1.8, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(250, 204, 21, ${(0.18 + pulse * 0.2).toFixed(3)})`;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(p.x, p.y, 1.8 + pulse * 0.4, 0, Math.PI * 2);
      ctx.fillStyle = '#fde047';
      ctx.fill();
    }
  }

  _drawBikeIcon(ctx, x, y, t) {
    const pulse = 0.5 + 0.5 * Math.sin(t * 3.2);
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.arc(0, 0, 6.2 + pulse * 1.2, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(45, 212, 191, ${(0.14 + pulse * 0.1).toFixed(3)})`;
    ctx.fill();
    ctx.strokeStyle = 'rgba(45, 212, 191, 0.65)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  }

  _drawActorArrow(ctx, x, y, actorYaw, isMounted) {
    const angle = Math.PI - (Number.isFinite(actorYaw) ? actorYaw : 0);

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    const coneGrad = ctx.createRadialGradient(0, 0, 1, 0, -10, 16);
    coneGrad.addColorStop(0, isMounted ? 'rgba(94, 234, 212, 0.36)' : 'rgba(255, 255, 255, 0.30)');
    coneGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = coneGrad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 16, -Math.PI * 0.72, -Math.PI * 0.28);
    ctx.closePath();
    ctx.fill();

    if (isMounted) {
      ctx.beginPath();
      ctx.arc(0, 0, 7.2, 0, Math.PI * 2);
      ctx.strokeStyle = '#2dd4bf';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.moveTo(0, -6.5);
    ctx.lineTo(4.6, 4.6);
    ctx.lineTo(0, 2.2);
    ctx.lineTo(-4.6, 4.6);
    ctx.closePath();

    ctx.fillStyle = isMounted ? '#99f6e4' : '#ffffff';
    ctx.fill();
    ctx.strokeStyle = isMounted ? '#0f766e' : '#0f172a';
    ctx.lineWidth = 1.2;
    ctx.lineJoin = 'round';
    ctx.stroke();

    ctx.restore();
  }

  _drawCompassOverlay(ctx) {
    ctx.save();
    ctx.font = '700 9px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
    ctx.fillText('N', this.size * 0.5, 4);
    ctx.restore();
  }

  _roundRectPath(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }
}
