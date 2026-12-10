import * as THREE from 'three';

const SKID_POOL_SIZE = 220;
const FLOAT_TEXT_POOL_SIZE = 12;

/**
 * 《刚子城市骑行 3D》高光瞬间与骑行手感特效模块
 * 1. 跳台微慢动作 + 撞击 30–60ms 顿帧（Hitstop）+ 方向性 Trauma 震屏
 * 2. 12 节点轮流复用的漫画描边飘字池（零 DOM GC）
 * 3. 220 片支持单/双后轮炭灰/白痕的 InstancedMesh 胎痕池
 * 4. 仅在加速/极速时激活的动态抖动漫画速度线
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
    this._fovPulsePeak = 6.0;
    this._fovPulseDuration = 0.42;

    // Trauma 震屏与方向性冲击状态
    this._trauma = 0;
    this._traumaTime = 0;
    this._kickX = 0;
    this._kickY = 0;
    this._kickZ = 0;
    this._rollKick = 0;
    this._shakeOffset = new THREE.Vector3();

    // 漂移/急刹胎痕环形池
    this._skids = [];
    this._skidHead = 0;
    this._lastSkidPos = null;
    this._dummy = new THREE.Object3D();
    this._colorTmp = new THREE.Color();
    this._projVec = new THREE.Vector3();

    this._initSkidMarks();
    this._speedLinesEl = null;
    this._speedLineTimer = 0;
    this._floatPool = [];
    this._floatCursor = 0;
    if (this.container && typeof document !== 'undefined') {
      this._initSpeedLines();
      this._initFloatTextPool();
    }
  }

  _initSkidMarks() {
    const geo = new THREE.PlaneGeometry(1.0, 0.44);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this._skidInst = new THREE.InstancedMesh(geo, mat, SKID_POOL_SIZE);
    this._skidInst.frustumCulled = false;

    for (let i = 0; i < SKID_POOL_SIZE; i++) {
      this._skids.push({ active: false, x: 0, y: -10, z: 0, yaw: 0, width: 0.16, age: 0, maxAge: 2.4 });
      this._dummy.position.set(0, -10, 0);
      this._dummy.scale.setScalar(0.0001);
      this._dummy.updateMatrix();
      this._skidInst.setMatrixAt(i, this._dummy.matrix);
      this._skidInst.setColorAt(i, this._colorTmp.setHex(0x22262e));
    }
    this._skidInst.instanceMatrix.needsUpdate = true;
    if (this._skidInst.instanceColor) this._skidInst.instanceColor.needsUpdate = true;
    if (this.scene && typeof this.scene.add === 'function') {
      this.scene.add(this._skidInst);
    }
  }

  _initSpeedLines() {
    const el = document.createElement('div');
    el.className = 'speed-lines-overlay';
    el.style.cssText = [
      'position: fixed;',
      'inset: -6%;',
      'pointer-events: none;',
      'z-index: 6;',
      'opacity: 0;',
      'transition: opacity 0.10s linear;',
      'background: repeating-conic-gradient(from 0deg at 50% 50%, rgba(255,255,255,0.22) 0deg 1.1deg, transparent 1.1deg 12deg);',
      '-webkit-mask-image: radial-gradient(circle at 50% 50%, transparent 56%, black 96%);',
      'mask-image: radial-gradient(circle at 50% 50%, transparent 56%, black 96%);',
      'will-change: opacity, transform;',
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
        'font-weight: 900;',
        'font-style: italic;',
        'font-size: 16px;',
        '-webkit-text-stroke: 1.1px #090d16;',
        'text-shadow: 2px 2px 0 #090d16, 0 4px 12px rgba(9, 13, 22, 0.72);',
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
        tiltDeg: 0,
      });
    }
  }

  /**
   * 触发跳台飞跃微慢动作与镜头轻推回弹
   */
  triggerRampJump() {
    this._hitstopHold = 0.12;
    this._timeScale = 0.38;
    this._fovPulsePeak = 6.0;
    this._fovPulseDuration = 0.42;
    this._fovPulseTimer = 0.42;
  }

  /**
   * 触发轻度 FOV 冲击（手动起跳 +3° / Shift 冲刺 +4.5°）
   */
  triggerFovKick(peakDeg = 4.5, durationSec = 0.32) {
    if (this._fovPulseTimer > 0.18) return;
    this._fovPulsePeak = peakDeg;
    this._fovPulseDuration = durationSec;
    this._fovPulseTimer = durationSec;
  }

  /**
   * 触发中重度碰撞顿帧（30–60ms 微冻结）
   */
  triggerImpactHitstop(strength = 0.5) {
    if (strength <= 0.3) return;
    const clamped = Math.min(1, Math.max(0, strength));
    this._hitstopHold = Math.max(this._hitstopHold, 0.03 + clamped * 0.03);
    this._timeScale = Math.min(this._timeScale, 0.04);
  }

  /**
   * 注入 Trauma 震屏与方向性撞击回弹
   */
  addTrauma(amount = 0.3, dirVec = null, rollSign = 0) {
    this._trauma = Math.min(1.0, this._trauma + Math.max(0, amount));
    if (dirVec) {
      const len = Math.hypot(dirVec.x || 0, dirVec.z || 0) || 1;
      const mag = Math.min(0.45, amount * 0.55);
      this._kickX += ((dirVec.x || 0) / len) * mag;
      this._kickZ += ((dirVec.z || 0) / len) * mag;
    }
    if (dirVec && typeof dirVec.y === 'number') {
      this._kickY += dirVec.y * Math.min(0.28, amount * 0.35);
    }
    if (rollSign) {
      this._rollKick = Math.max(-0.045, Math.min(0.045, this._rollKick + rollSign * amount * 0.04));
    }
  }

  /**
   * 触发漂移/急刹胎痕写入（支持单后轮或双后轮配置，按行驶间距节流）
   */
  emitSkid(pos, yaw, opts = {}) {
    if (!pos) return;
    if (this._lastSkidPos && Math.hypot(pos.x - this._lastSkidPos.x, pos.z - this._lastSkidPos.z) < 0.28) {
      return;
    }
    this._lastSkidPos = { x: pos.x, z: pos.z };

    const wheelOffsets = Array.isArray(opts.wheelOffsets) && opts.wheelOffsets.length
      ? opts.wheelOffsets
      : [{ x: 0, z: -0.72 }];
    const width = opts.width ?? 0.16;
    const colorHex = opts.color ?? 0x22262e;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);

    let colorDirty = false;
    for (const off of wheelOffsets) {
      const idx = this._skidHead;
      this._skidHead = (this._skidHead + 1) % SKID_POOL_SIZE;
      const slot = this._skids[idx];
      slot.active = true;
      slot.x = pos.x + off.x * cosY + off.z * sinY;
      slot.y = Math.max(0.035, (pos.y || 0) + 0.035);
      slot.z = pos.z - off.x * sinY + off.z * cosY;
      slot.yaw = yaw;
      slot.width = width;
      slot.age = 0;
      slot.maxAge = 2.6;
      this._skidInst.setColorAt(idx, this._colorTmp.setHex(colorHex));
      colorDirty = true;
    }
    if (colorDirty && this._skidInst.instanceColor) {
      this._skidInst.instanceColor.needsUpdate = true;
    }
  }

  /**
   * 在指定 3D 世界坐标弹出屏幕空间漫画飘字（轮流指针分配，不覆盖最老slot以外的活跃项）
   */
  popText(worldPos, text, style = 'gold') {
    if (!this._floatPool.length || !worldPos) return;
    let item = this._floatPool.find((f) => !f.active);
    if (!item) {
      item = this._floatPool[this._floatCursor];
      this._floatCursor = (this._floatCursor + 1) % FLOAT_TEXT_POOL_SIZE;
    }
    item.active = true;
    item.worldPos.set(worldPos.x, (worldPos.y || 0) + 0.95, worldPos.z);
    item.age = 0;
    item.duration = 1.15;
    item.tiltDeg = (Math.random() - 0.5) * 14;

    const palette = {
      gold: { color: '#fde047', size: '19px' },
      mint: { color: '#5eead4', size: '18px' },
      coral: { color: '#fb7185', size: '20px' },
      white: { color: '#ffffff', size: '16px' },
    }[style] || { color: '#fde047', size: '17px' };

    item.el.textContent = text;
    item.el.style.color = palette.color;
    item.el.style.fontSize = palette.size;
  }

  /**
   * 每帧更新，返回经过微慢动作缩放后的 simDt、FOV 脉冲与 Trauma 震屏位移/侧倾
   */
  update(rawDt, speedRatio = 0, isAirborne = false, isBoosting = false) {
    const clampedRaw = Math.min(Math.max(rawDt || 0, 0), 0.05);

    // 1. 时间微缩放平滑恢复
    if (this._hitstopHold > 0) {
      this._hitstopHold = Math.max(0, this._hitstopHold - clampedRaw);
    } else if (this._timeScale < 1.0) {
      this._timeScale = THREE.MathUtils.lerp(this._timeScale, 1.0, 1 - Math.exp(-14 * clampedRaw));
      if (1.0 - this._timeScale < 0.01) this._timeScale = 1.0;
    }

    const simDt = clampedRaw * this._timeScale;

    // 2. 跳台/冲刺 FOV 脉冲
    let fovDelta = 0;
    if (this._fovPulseTimer > 0) {
      this._fovPulseTimer = Math.max(0, this._fovPulseTimer - clampedRaw);
      const dur = Math.max(0.1, this._fovPulseDuration);
      const p = 1 - this._fovPulseTimer / dur;
      if (this._fovPulsePeak >= 5.5) {
        fovDelta = p < 0.32
          ? -3.5 * Math.sin((p / 0.32) * Math.PI)
          : this._fovPulsePeak * Math.sin(((p - 0.32) / 0.68) * Math.PI);
      } else {
        fovDelta = this._fovPulsePeak * Math.sin(p * Math.PI);
      }
    }

    // 3. Trauma 震屏与方向性冲击衰减
    this._trauma = Math.max(0, this._trauma - clampedRaw * 2.1);
    const kickDecay = Math.exp(-18 * clampedRaw);
    this._kickX *= kickDecay;
    this._kickY *= kickDecay;
    this._kickZ *= kickDecay;
    this._rollKick *= kickDecay;

    const shakeMag = this._trauma * this._trauma * 0.42;
    this._traumaTime += clampedRaw * 52;
    this._shakeOffset.set(
      this._kickX + (shakeMag > 0.001 ? Math.sin(this._traumaTime * 1.13) * shakeMag : 0),
      this._kickY + (shakeMag > 0.001 ? Math.cos(this._traumaTime * 1.47) * shakeMag * 0.85 : 0),
      this._kickZ + (shakeMag > 0.001 ? Math.sin(this._traumaTime * 0.89 + 1.1) * shakeMag * 0.6 : 0),
    );
    const shakeRoll = this._rollKick + (shakeMag > 0.001 ? Math.cos(this._traumaTime * 1.31) * this._trauma * 0.018 : 0);

    // 4. 屏幕边缘速度线强度（仅冲刺 / 地面腾空 / 极速 > 0.85 出现，带动态旋转抖动与金青色调）
    if (this._speedLinesEl) {
      const targetOp = isAirborne
        ? 0.62
        : isBoosting
          ? 0.42 + speedRatio * 0.30
          : speedRatio > 0.85
            ? (speedRatio - 0.85) * 3.4
            : 0;
      const clampedOp = Math.min(0.75, Math.max(0, targetOp));
      this._speedLinesEl.style.opacity = clampedOp.toFixed(3);
      if (clampedOp > 0.01) {
        this._speedLineTimer += clampedRaw;
        if (this._speedLineTimer >= 0.045) {
          this._speedLineTimer = 0;
          const jitterRot = (Math.random() - 0.5) * 6.5;
          const jitterScale = 1.0 + Math.random() * 0.045;
          this._speedLinesEl.style.transform = `rotate(${jitterRot.toFixed(2)}deg) scale(${jitterScale.toFixed(3)})`;
          const tint = isBoosting ? 'rgba(251, 191, 36, 0.25)' : 'rgba(255, 255, 255, 0.22)';
          this._speedLinesEl.style.background = `repeating-conic-gradient(from 0deg at 50% 50%, ${tint} 0deg 1.1deg, transparent 1.1deg 12deg)`;
        }
      }
    }

    // 5. 更新漂移胎痕淡出
    this._updateSkids(clampedRaw);

    // 6. 更新屏幕投影飘字
    this._updateFloatTexts(clampedRaw);

    return {
      simDt,
      fovDelta,
      timeScale: this._timeScale,
      shakeOffset: this._shakeOffset,
      shakeRoll,
    };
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
      d.scale.set(s.width * (0.45 + remain * 0.55), 1, 0.5 + remain * 0.5);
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
      this._projVec.y += p * 1.15;
      this._projVec.project(this.camera);

      if (this._projVec.z > 1) {
        item.el.style.opacity = '0';
        continue;
      }
      const sx = (this._projVec.x * 0.5 + 0.5) * w;
      const sy = (-this._projVec.y * 0.5 + 0.5) * h - p * 38;
      const scale = p < 0.14 ? 0.55 + (p / 0.14) * 0.67 : p < 0.28 ? 1.22 - ((p - 0.14) / 0.14) * 0.22 : 1.0 - p * 0.12;
      const opacity = p < 0.72 ? 1 : 1 - (p - 0.72) / 0.28;

      item.el.style.opacity = Math.max(0, opacity).toFixed(3);
      item.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%) rotate(${item.tiltDeg.toFixed(1)}deg) scale(${scale.toFixed(2)})`;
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
