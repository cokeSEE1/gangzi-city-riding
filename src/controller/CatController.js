import * as THREE from 'three';

function normalizeAngle(angle) {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export class CatController {
  constructor(catModel, options = {}) {
    this.catModel = catModel;
    this.bounds = options.bounds ?? 37.15;
    this.colliders = options.colliders ?? [];
    this.queryColliders = typeof options.queryColliders === 'function' ? options.queryColliders : null;
    this.getGroundHeight = typeof options.getGroundHeight === 'function' ? options.getGroundHeight : null;
    this.getExtraColliders = typeof options.getExtraColliders === 'function' ? options.getExtraColliders : null;
    this.catRadius = options.catRadius ?? 0.48;
    this.walkSpeed = options.walkSpeed ?? 4.6;
    this.sprintSpeed = options.sprintSpeed ?? 8.6;
    this.turnSpeed = options.turnSpeed ?? 10.5;
    this.gravity = options.gravity ?? 22.0;
    this.jumpVelocity = options.jumpVelocity ?? 7.8;

    this.keys = new Set();
    this.velocity = new THREE.Vector3();
    this.verticalVelocity = 0;
    this.isJumping = false;
    this.isMoving = false;
    this.isSprinting = false;
    this.isColliding = false;
    this.currentSpeed = 0;
    this.animTime = 0;
    this.gaitPhase = 0;
    this.landingSquash = 0;

    // 绑定统一 13 骨 CatSkeleton 节点（含双关节四肢 + 4 节波浪尾骨）
    this.parts = {};
    this.basePose = {};
    const names = [
      'TorsoGroup',
      'HeadGroup',
      'FrontUpperL', 'FrontUpperR', 'HindUpperL', 'HindUpperR',
      'FrontLowerL', 'FrontLowerR', 'HindLowerL', 'HindLowerR',
      'TailBone0', 'TailBone1', 'TailBone2', 'TailBone3',
      // 兼容旧版单节节点名
      'FrontLegL', 'FrontLegR', 'HindLegL', 'HindLegR', 'TailPivot'
    ];
    names.forEach((name) => {
      const node = this.catModel.getObjectByName(name);
      if (node) {
        this.parts[name] = node;
        this.basePose[name] = {
          pos: node.position.clone(),
          rot: node.rotation.clone(),
          scale: node.scale.clone()
        };
      }
    });

    this.tailBones = ['TailBone0', 'TailBone1', 'TailBone2', 'TailBone3']
      .map((n) => ({ name: n, node: this.parts[n], base: this.basePose[n] }))
      .filter((item) => Boolean(item.node));

    this.hasDualJointLegs = Boolean(this.parts.FrontUpperL && this.parts.FrontLowerL);

    this._onKeyDown = (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      if (e.code === 'Space' && !this.isJumping) {
        this.isJumping = true;
        this.verticalVelocity = this.jumpVelocity;
      }
      this.keys.add(e.code);
    };

    this._onKeyUp = (e) => {
      this.keys.delete(e.code);
    };

    this._onBlur = () => {
      this.keys.clear();
    };

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
  }

  update(dt) {
    const delta = Math.min(dt, 0.05);
    this.animTime += delta;

    let inputX = 0;
    let inputZ = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) inputZ -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) inputZ += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) inputX -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) inputX += 1;

    const hasInput = inputX !== 0 || inputZ !== 0;
    this.isSprinting = hasInput && (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'));
    const targetSpeed = hasInput ? (this.isSprinting ? this.sprintSpeed : this.walkSpeed) : 0;

    let targetVx = 0;
    let targetVz = 0;
    if (hasInput) {
      const len = Math.hypot(inputX, inputZ);
      targetVx = (inputX / len) * targetSpeed;
      targetVz = (inputZ / len) * targetSpeed;
    }

    const accelLerp = 1 - Math.exp(-(hasInput ? 12 : 10) * delta);
    this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, targetVx, accelLerp);
    this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, targetVz, accelLerp);

    // 2. 障碍物与停放车辆碰撞解析（平滑贴边滑行，花坛支持跳上站立）
    let nextX = this.catModel.position.x + this.velocity.x * delta;
    let nextZ = this.catModel.position.z + this.velocity.z * delta;
    let standableHeight = -Infinity;
    this.isColliding = false;

    const resolveColliderList = (list) => {
      if (!list) return;
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        if (!c) continue;
        const dx = nextX - c.x;
        const dz = nextZ - c.z;
        const dist = Math.hypot(dx, dz);
        const minDist = this.catRadius + c.radius;

        if (dist < minDist) {
          if (c.standable && this.catModel.position.y >= c.height - 0.14) {
            standableHeight = Math.max(standableHeight, c.height);
          } else {
            this.isColliding = true;
            const nx = dist > 1e-5 ? dx / dist : 1;
            const nz = dist > 1e-5 ? dz / dist : 0;
            nextX = c.x + nx * minDist;
            nextZ = c.z + nz * minDist;
            const vn = this.velocity.x * nx + this.velocity.z * nz;
            if (vn < 0) {
              this.velocity.x -= vn * nx;
              this.velocity.z -= vn * nz;
            }
          }
        }
      }
    };

    resolveColliderList(this.queryColliders ? this.queryColliders(nextX, nextZ) : this.colliders);
    if (this.getExtraColliders) {
      resolveColliderList(this.getExtraColliders());
    }

    // 围栏边界限位与切向滑行
    if (nextX > this.bounds) { nextX = this.bounds; this.velocity.x = Math.min(0, this.velocity.x); this.isColliding = true; }
    if (nextX < -this.bounds) { nextX = -this.bounds; this.velocity.x = Math.max(0, this.velocity.x); this.isColliding = true; }
    if (nextZ > this.bounds) { nextZ = this.bounds; this.velocity.z = Math.min(0, this.velocity.z); this.isColliding = true; }
    if (nextZ < -this.bounds) { nextZ = -this.bounds; this.velocity.z = Math.max(0, this.velocity.z); this.isColliding = true; }

    this.catModel.position.x = nextX;
    this.catModel.position.z = nextZ;

    const baseGround = this.getGroundHeight
      ? this.getGroundHeight(nextX, nextZ, this.catModel.position.y)
      : 0;
    const groundHeight = Math.max(baseGround, standableHeight);

    this.currentSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    this.isMoving = this.currentSpeed > 0.12;

    if (this.isMoving) {
      const targetYaw = Math.atan2(this.velocity.x, this.velocity.z);
      const diff = normalizeAngle(targetYaw - this.catModel.rotation.y);
      const turnLerp = 1 - Math.exp(-this.turnSpeed * delta);
      this.catModel.rotation.y = normalizeAngle(this.catModel.rotation.y + diff * turnLerp);
    }

    // 3. 垂直重力与平滑上下台阶（人行道/展厅地板自动贴合，不穿模也不误触跳跃）
    if (this.isJumping || this.catModel.position.y > groundHeight + 0.24) {
      this.isJumping = true;
      this.verticalVelocity -= this.gravity * delta;
      this.catModel.position.y += this.verticalVelocity * delta;
      if (this.catModel.position.y <= groundHeight) {
        this.catModel.position.y = groundHeight;
        this.verticalVelocity = 0;
        this.isJumping = false;
        this.landingSquash = 1.0;
      }
    } else {
      const diffY = groundHeight - this.catModel.position.y;
      if (Math.abs(diffY) < 0.002) {
        this.catModel.position.y = groundHeight;
      } else {
        this.catModel.position.y = THREE.MathUtils.lerp(this.catModel.position.y, groundHeight, 1 - Math.exp(-24 * delta));
      }
    }
    if (this.landingSquash > 0) {
      this.landingSquash = Math.max(0, this.landingSquash - delta * 6.5);
    }

    this._updateAnimation(delta);
  }

  _updateAnimation(delta) {
    const speedRatio = THREE.MathUtils.clamp(this.currentSpeed / this.sprintSpeed, 0, 1);
    const gaitFreq = 6.5 + speedRatio * 7.5;
    if (this.isMoving && !this.isJumping) {
      this.gaitPhase += delta * gaitFreq;
    }

    const upperAmp = this.isMoving ? (0.30 + speedRatio * 0.36) : 0;
    const lowerBend = this.isMoving ? (0.38 + speedRatio * 0.34) : 0;

    if (this.hasDualJointLegs) {
      // 双关节自然猫步：小跑对角相位 (FL:0, HR:0.2π, FR:π, HL:1.2π)
      const legConfigs = [
        { upper: 'FrontUpperL', lower: 'FrontLowerL', phase: 0.0, isFront: true },
        { upper: 'HindUpperR', lower: 'HindLowerR', phase: 0.2 * Math.PI, isFront: false },
        { upper: 'FrontUpperR', lower: 'FrontLowerR', phase: Math.PI, isFront: true },
        { upper: 'HindUpperL', lower: 'HindLowerL', phase: 1.2 * Math.PI, isFront: false }
      ];

      legConfigs.forEach(({ upper, lower, phase, isFront }) => {
        const uNode = this.parts[upper];
        const lNode = this.parts[lower];
        const uBase = this.basePose[upper];
        const lBase = this.basePose[lower];
        if (!uNode || !lNode) return;

        let targetU = uBase.rot.x;
        let targetL = lBase.rot.x;

        if (this.isJumping) {
          // 跳跃：前腿上抬微屈收爪，后腿随 vy 蓄力屈伸
          const vyNorm = THREE.MathUtils.clamp(this.verticalVelocity / this.jumpVelocity, -1, 1);
          if (isFront) {
            targetU += -0.45 - 0.12 * vyNorm;
            targetL += 0.58;
          } else {
            targetU += 0.42 - 0.22 * vyNorm;
            targetL += -0.35 + 0.20 * vyNorm;
          }
        } else if (this.isMoving) {
          const p = this.gaitPhase + phase;
          // 摆动期上骨前摆、下骨滞后柔和屈曲避地；支撑期平滑伸展推进
          const swingU = -Math.sin(p) * upperAmp;
          const liftFold = Math.max(0, Math.sin(p - 0.35 * Math.PI)) * lowerBend;
          targetU += swingU;
          targetL += isFront ? liftFold : -liftFold * 0.85;
        }

        uNode.rotation.x = THREE.MathUtils.lerp(uNode.rotation.x, targetU, 0.30);
        lNode.rotation.x = THREE.MathUtils.lerp(lNode.rotation.x, targetL, 0.32);
      });
    } else {
      // 兼容旧版单节四肢
      const swingA = Math.sin(this.gaitPhase) * upperAmp;
      const swingB = Math.sin(this.gaitPhase + Math.PI) * upperAmp;
      const applyLegacy = (name, ang) => {
        const node = this.parts[name];
        if (!node) return;
        const base = this.basePose[name];
        const target = base.rot.x + (this.isJumping ? (name.startsWith('Front') ? -0.45 : 0.45) : ang);
        node.rotation.x = THREE.MathUtils.lerp(node.rotation.x, target, 0.28);
      };
      applyLegacy('FrontLegL', swingA);
      applyLegacy('HindLegR', swingA);
      applyLegacy('FrontLegR', swingB);
      applyLegacy('HindLegL', swingB);
    }

    if (this.parts.TorsoGroup) {
      const base = this.basePose.TorsoGroup;
      const walkBob = this.isMoving && !this.isJumping ? Math.abs(Math.sin(this.gaitPhase)) * (0.036 + speedRatio * 0.032) : 0;
      const idleBreath = Math.sin(this.animTime * 2.4) * 0.009;
      this.parts.TorsoGroup.position.y = base.pos.y + walkBob + idleBreath - this.landingSquash * 0.05;
      const squashY = 1 - this.landingSquash * 0.08;
      const squashXZ = 1 + this.landingSquash * 0.045;
      this.parts.TorsoGroup.scale.set(
        base.scale.x * squashXZ,
        base.scale.y * squashY,
        base.scale.z * squashXZ
      );
    }

    if (this.parts.HeadGroup) {
      const base = this.basePose.HeadGroup;
      this.parts.HeadGroup.rotation.z = base.rot.z + Math.sin(this.animTime * 1.6) * 0.036;
      this.parts.HeadGroup.rotation.x = base.rot.x + (this.isJumping ? -0.14 : 0);
    }

    // 4 节尾骨相位延迟行进波甩尾
    if (this.tailBones.length > 0) {
      const w = this.isMoving ? (4.6 + speedRatio * 4.2) : 2.8;
      const phi = 0.72;
      const ampScale = this.isMoving ? (1.0 + speedRatio * 0.55) : 0.72;
      const baseAmps = [0.07, 0.14, 0.22, 0.30];
      const baseLifts = [0.02, 0.04, 0.06, 0.08];

      this.tailBones.forEach((tb, i) => {
        const amp = (baseAmps[i] ?? 0.2) * ampScale;
        const phase = w * this.animTime - i * phi;
        const jumpLift = this.isJumping ? 0.10 : 0;
        tb.node.rotation.y = tb.base.rot.y + amp * Math.sin(phase);
        tb.node.rotation.x = tb.base.rot.x + (baseLifts[i] ?? 0.05) + jumpLift + 0.25 * amp * Math.cos(phase);
      });
    }
  }

  getPosition() {
    return this.catModel.position;
  }

  getState() {
    return {
      x: this.catModel.position.x,
      z: this.catModel.position.z,
      speed: this.currentSpeed,
      isMoving: this.isMoving,
      isSprinting: this.isSprinting,
      isJumping: this.isJumping
    };
  }

  reset() {
    const startY = this.getGroundHeight ? this.getGroundHeight(0, 0) : 0;
    this.catModel.position.set(0, startY, 0);
    this.catModel.rotation.set(0, 0, 0);
    this.velocity.set(0, 0, 0);
    this.verticalVelocity = 0;
    this.isJumping = false;
    this.isMoving = false;
    this.isSprinting = false;
    this.currentSpeed = 0;
  }

  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
  }
}
