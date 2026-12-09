import * as THREE from 'three';

const SKID_POOL_SIZE = 160;
const FLOAT_TEXT_POOL_SIZE = 12;

/**
 * 《刚子城市骑行 3D》高光瞬间与骑行手感特效模块
 * 1. 跳台飞跃 0.12s 微慢动作（timeScale 0.38 -> 1.0 平滑恢复）+ FOV 脉冲 + CSS 速度线
 * 2. 12 节点环形复用的屏幕空间 3D 投影飘字池（零 DOM GC）
 * 3. 160 片环形复用的漂移柔和白色胎痕（polygonOffset 防 Z-fighting）
 */
export class GameFeelFX {
  constructor(scene, camera, overlayContainer = null) {
    this.scene = scene;
    this.camera = camera;
    this.container = overlayContainer || (typeof document !== 'undefined' ? document.body : null);

    // 时间缩放与镜头脉冲状态
    this._hitstopHold = 0;
    this._timeScale = 1.0;
    this._fovPulse = 0;
    this._fovPulseTimer = 0;

    // 漂移胎痕环形池
    this._skids = [];
    this._skidHead = 0;
    this._lastSkidPos = null;
    this._dummy = new THREE.Object3D();
    this._colorTmp = new THREE.Color();
    this._projVec = new THREE.Vector3();

    this._initSkidMarks();
    this._speedLinesEl = null;
    this._floatPool = [];
    if (this.container && typeof document !== 'undefined') {
      this._initSpeedLines();
      this._initFloatTextPool();
    }
  }

  _initSkidMarks() {
    const geo = new THREE.PlaneGeometry(0.14, 0.42);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xf8fafc,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this._skidInst = new THREE.InstancedMesh(geo, mat, SKID_POOL_SIZE);
    this._skidInst.frustumCulled = false;

    for (let i = 0; i < SKID_POOL_SIZE; i++) {
      this._skids.push({ active: false, x: 0, y: -10, z: 0, yaw: 0, age: 0, maxAge: 2.2 });
      this._dummy.position.set(0, -10, 0);
      this._dummy.scale.setScalar(0.0001);
      this._dummy.updateMatrix();
      this._skidInst.setMatrixAt(i, this._dummy.matrix);
    }
    this._skidInst.instanceMatrix.needsUpdate = true;
    if (this.scene && typeof this.scene.add === 'function') {
      this.scene.add(this._skidInst);
    }
  }

  _initSpeedLines() {
    const el = document.createElement('div');
    el.className = 'speed-lines-overlay';
    el.style.cssText = [
      'position: fixed;',
      'inset: 0;',
      'pointer-events: none;',
      'z-index: 6;',
      'opacity: 0;',
      'transition: opacity 0.12s linear;',
      'background: repeating-conic-gradient(from 0deg at 50% 50%, rgba(255,255,255,0.22) 0deg 1.1deg, transparent 1.1deg 12deg);',
      '-webkit-mask-image: radial-gradient(circle at 50% 50%, transparent 56%, black 96%);',
      'mask-image: radial-gradient(circle at 50% 50%, transparent 56%, black 96%);',
    ].join(' ');
    this.container.appendChild(el);
    this._speedLinesEl = el;
  }

  _initFloatTextPool() {
    for (let i = 0; i < FLOAT_TEXT_POOL_SIZE; i++) {
      const el = document.createElement('div');
      el.style.cssText = [
        'position: fixed;',
        'left: 0;',
        'top: 0;',
        'pointer-events: none;',
        'z-index: 15;',
        'font-weight: 800;',
        'font-size: 16px;',
        'text-shadow: 0 2px 10px rgba(15, 23, 42, 0.55);',
        'white-space: nowrap;',
        'opacity: 0;',
        'will-change: transform, opacity;',
      ].join(' ');
      this.container.appendChild(el);
      this._floatPool.push({
        el,
        active: false,
        worldPos: new THREE.Vector3(),
        age: 0,
        duration: 1.1,
      });
    }
  }

  /**
   * 触发跳台飞跃微慢动作与镜头轻推回弹
   */
  triggerRampJump() {
    this._hitstopHold = 0.12;
    this._timeScale = 0.38;
    this._fovPulseTimer = 0.42;
  }

  /**
   * 触发漂移胎痕写入（按行驶间距节流）
   */
  emitSkid(pos, yaw) {
    if (!pos) return;
    if (this._lastSkidPos && Math.hypot(pos.x - this._lastSkidPos.x, pos.z - this._lastSkidPos.z) < 0.28) {
      return;
    }
    this._lastSkidPos = { x: pos.x, z: pos.z };

    const slot = this._skids[this._skidHead];
    this._skidHead = (this._skidHead + 1) % SKID_POOL_SIZE;
    slot.active = true;
    // 落在后轮附近位置
    slot.x = pos.x - Math.sin(yaw) * 0.72;
    slot.y = Math.max(0.035, (pos.y || 0) + 0.035);
    slot.z = pos.z - Math.cos(yaw) * 0.72;
    slot.yaw = yaw;
    slot.age = 0;
    slot.maxAge = 2.4;
  }

  /**
   * 在指定 3D 世界坐标弹出屏幕空间飘字
   * @param {THREE.Vector3|{x:number,y:number,z:number}} worldPos
   * @param {string} text
   * @param {'gold'|'mint'|'coral'|'white'} [style='gold']
   */
  popText(worldPos, text, style = 'gold') {
    if (!this._floatPool.length || !worldPos) return;
    const item = this._floatPool.find((f) => !f.active) || this._floatPool[0];
    item.active = true;
    item.worldPos.set(worldPos.x, (worldPos.y || 0) + 0.9, worldPos.z);
    item.age = 0;
    item.duration = 1.15;

    const palette = {
      gold: { color: '#fde047', size: '18px' },
      mint: { color: '#5eead4', size: '17px' },
      coral: { color: '#fda4af', size: '16px' },
      white: { color: '#ffffff', size: '15px' },
    }[style] || { color: '#fde047', size: '16px' };

    item.el.textContent = text;
    item.el.style.color = palette.color;
    item.el.style.fontSize = palette.size;
  }

  /**
   * 每帧更新，返回经过微慢动作缩放后的 simDt 与镜头 fovDelta
   */
  update(rawDt, speedRatio = 0, isAirborne = false) {
    const clampedRaw = Math.min(Math.max(rawDt || 0, 0), 0.05);

    // 1. 时间微缩放平滑恢复
    if (this._hitstopHold > 0) {
      this._hitstopHold = Math.max(0, this._hitstopHold - clampedRaw);
    } else if (this._timeScale < 1.0) {
      this._timeScale = THREE.MathUtils.lerp(this._timeScale, 1.0, 1 - Math.exp(-10 * clampedRaw));
      if (1.0 - this._timeScale < 0.01) this._timeScale = 1.0;
    }

    const simDt = clampedRaw * this._timeScale;

    // 2. 跳台镜头 FOV 脉冲（起跳轻推 -4° 再回弹 +6°）
    let fovDelta = 0;
    if (this._fovPulseTimer > 0) {
      this._fovPulseTimer = Math.max(0, this._fovPulseTimer - clampedRaw);
      const p = 1 - this._fovPulseTimer / 0.42;
      fovDelta = p < 0.32 ? -4.0 * Math.sin((p / 0.32) * Math.PI) : 6.0 * Math.sin(((p - 0.32) / 0.68) * Math.PI);
    }

    // 3. 屏幕边缘速度线强度
    if (this._speedLinesEl) {
      const targetOp = isAirborne ? 0.65 : speedRatio > 0.72 ? (speedRatio - 0.72) * 2.1 : 0;
      this._speedLinesEl.style.opacity = Math.min(0.75, Math.max(0, targetOp)).toFixed(3);
    }

    // 4. 更新漂移胎痕淡出
    this._updateSkids(clampedRaw);

    // 5. 更新屏幕投影飘字
    this._updateFloatTexts(clampedRaw);

    return { simDt, fovDelta, timeScale: this._timeScale };
  }

  _updateSkids(dt) {
    let dirty = false;
    const d = this._dummy;
    for (let i = 0; i < this._skids.length; i++) {
      const s = this._skids[i];
      if (!s.active) continue;
      dirty = true;
      s.age += dt;
      if (s.age >= s.maxAge) {
        s.active = false;
        d.position.set(0, -10, 0);
        d.scale.setScalar(0.0001);
        d.updateMatrix();
        this._skidInst.setMatrixAt(i, d.matrix);
        continue;
      }
      const remain = 1 - s.age / s.maxAge;
      d.position.set(s.x, s.y, s.z);
      d.rotation.set(0, s.yaw, 0);
      d.scale.set(0.35 + remain * 0.65, 1, 0.5 + remain * 0.5);
      d.updateMatrix();
      this._skidInst.setMatrixAt(i, d.matrix);
    }
    if (dirty) {
      this._skidInst.instanceMatrix.needsUpdate = true;
    }
  }

  _updateFloatTexts(dt) {
    if (!this.camera || !this._floatPool.length) return;
    const w = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const h = typeof window !== 'undefined' ? window.innerHeight : 720;

    for (const item of this._floatPool) {
      if (!item.active) continue;
      item.age += dt;
      if (item.age >= item.duration) {
        item.active = false;
        item.el.style.opacity = '0';
        continue;
      }
      const p = item.age / item.duration;
      this._projVec.copy(item.worldPos);
      this._projVec.y += p * 1.1;
      this._projVec.project(this.camera);

      if (this._projVec.z > 1) {
        item.el.style.opacity = '0';
        continue;
      }
      const sx = (this._projVec.x * 0.5 + 0.5) * w;
      const sy = (-this._projVec.y * 0.5 + 0.5) * h - p * 36;
      const scale = p < 0.15 ? 0.7 + (p / 0.15) * 0.42 : 1.12 - p * 0.16;
      const opacity = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3;

      item.el.style.opacity = Math.max(0, opacity).toFixed(3);
      item.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(2)})`;
    }
  }

  dispose() {
    if (this._skidInst && this._skidInst.parent) this._skidInst.parent.remove(this._skidInst);
    if (this._speedLinesEl && this._speedLinesEl.parentNode) this._speedLinesEl.parentNode.removeChild(this._speedLinesEl);
    for (const item of this._floatPool) {
      if (item.el.parentNode) item.el.parentNode.removeChild(item.el);
    }
  }
}
