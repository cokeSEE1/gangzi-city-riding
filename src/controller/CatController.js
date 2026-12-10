import * as THREE from 'three';
import { CatQuadrupedGait } from '../systems/CatQuadrupedGait.js';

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
    this.turnRate = 0;
    this.animTime = 0;
    this.gaitPhase = 0;
    this.landingSquash = 0;

    // 接入 15 骨程序化 2-Bone 脚掌 IK 猫步系统（Walk/Trot/Gallop 连续混合 + 防滑步锁脚 + 躯干头尾韵律）
    this.quadrupedGait = new CatQuadrupedGait(catModel, {
      getGroundHeight: this.getGroundHeight,
      walkSpeed: this.walkSpeed,
      sprintSpeed: this.sprintSpeed
    });

    // 保留旧版单节四肢兼容引用
    this.parts = {};
    this.basePose = {};
    const legacyNames = ['FrontLegL', 'FrontLegR', 'HindLegL', 'HindLegR', 'TorsoGroup', 'HeadGroup'];
    legacyNames.forEach((name) => {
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

    this.hasDualJointLegs = this.quadrupedGait.hasDualJointLegs;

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
          const topY = c.topY ?? c.height ?? 4.0;
          if (this.catModel.position.y >= topY - 0.14) {
            if (c.standable) {
              standableHeight = Math.max(standableHeight, topY);
            }
            continue;
          }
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

    const prevYaw = this.catModel.rotation.y;
    if (this.isMoving) {
      const targetYaw = Math.atan2(this.velocity.x, this.velocity.z);
      const diff = normalizeAngle(targetYaw - prevYaw);
      const turnLerp = 1 - Math.exp(-this.turnSpeed * delta);
      this.catModel.rotation.y = normalizeAngle(prevYaw + diff * turnLerp);
    }
    this.turnRate = delta > 1e-4 ? normalizeAngle(this.catModel.rotation.y - prevYaw) / delta : 0;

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
    if (this.hasDualJointLegs && this.quadrupedGait) {
      this.quadrupedGait.update(delta, {
        speed: this.currentSpeed,
        isMoving: this.isMoving,
        isJumping: this.isJumping,
        verticalVelocity: this.verticalVelocity,
        jumpVelocity: this.jumpVelocity,
        landingSquash: this.landingSquash,
        turnRate: this.turnRate,
        velocity: this.velocity
      });
      this.gaitPhase = this.quadrupedGait.gaitPhase * Math.PI * 2;
      return;
    }

    // 兼容旧版单节四肢
    const speedRatio = THREE.MathUtils.clamp(this.currentSpeed / this.sprintSpeed, 0, 1);
    const gaitFreq = 6.5 + speedRatio * 7.5;
    if (this.isMoving && !this.isJumping) {
      this.gaitPhase += delta * gaitFreq;
    }
    const upperAmp = this.isMoving ? (0.30 + speedRatio * 0.36) : 0;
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

  resetGait() {
    if (this.quadrupedGait) {
      this.quadrupedGait.resetFootAnchors();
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
      turnRate: this.turnRate,
      isMoving: this.isMoving,
      isSprinting: this.isSprinting,
      isJumping: this.isJumping,
      gaitSync: this.quadrupedGait ? this.quadrupedGait.getSyncState() : null
    };
  }

  reset() {
    const startY = this.getGroundHeight ? this.getGroundHeight(0, 0) : 0;
    this.catModel.position.set(0, startY, 0);
    this.catModel.rotation.set(0, 0, 0);
    this.velocity.set(0, 0, 0);
    this.verticalVelocity = 0;
    this.turnRate = 0;
    this.isJumping = false;
    this.isMoving = false;
    this.isSprinting = false;
    this.currentSpeed = 0;
    this.resetGait();
  }

  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
  }
}
