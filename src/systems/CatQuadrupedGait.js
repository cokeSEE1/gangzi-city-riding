import * as THREE from 'three';

// 保护 TailBone0（含臀部蒙皮权重）几乎不动以维持圆润猫屁股；
// gangzi-cat.glb 静息姿态的尾巴本身已带优雅弧度，只需微抬即可舒展摆动，绝不卷成紧球
const TAIL_WALK_LIFT = [0.02, 0.08, 0.08, 0.05];
const TAIL_SPRINT_LIFT = [-0.02, -0.08, -0.10, -0.06];
const TAIL_JUMP_LIFT = [0.03, 0.10, 0.08, 0.04];

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function dampFactor(rate, dt) {
  return 1 - Math.exp(-rate * dt);
}

function wrap01(v) {
  const m = v % 1;
  return m < 0 ? m + 1 : m;
}

function lerpPhase01(a, b, t) {
  let diff = ((b - a + 1.5) % 1) - 0.5;
  return wrap01(a + diff * t);
}

/**
 * CatQuadrupedGait (v4 真实猫科运动学重构版)
 * 专为无独立腕/踝骨的 15 骨加白狸花猫 `gangzi-cat.glb` 设计（60fps 零 GC）：
 * 1. 真实猫科四肢关节协同曲线（替代易致无腕骨白爪向上卷曲的激进 2-Bone IK）：
 *    - 迈步抬爪（Swing）时大腿前摆、小腿柔和向后收折（+X），呈现猫咪特有的“垂爪轻收 -> 优雅前探 -> 轻柔落掌”轮廓；
 *    - 支撑蹬地（Stance）时大腿匀速后扫，小腿微曲缓冲承重，彻底根除“翘脚尖/内八/超伸蛙踢”。
 * 2. 四拍侧序优雅猫步（Walk: HL->FL->HR->FR）-> 对角轻快小跑（Trot）-> 弹性腾跃疾驰（Gallop）丝滑混合。
 * 3. 可读且丝滑的 6-DOF 躯干全身联动（1x 频肩胯摇摆 + 2x 频步态起伏 + 冲刺弹性弓背）
 *    + 带相位滞后的头颈柔软随动 + 舒展 S 波摆尾（保护 TailBone0 圆润猫屁股）+ `getSyncState()` 相位总线。
 */
export class CatQuadrupedGait {
  constructor(catModel, options = {}) {
    this.catModel = catModel;
    this.getGroundHeight = typeof options.getGroundHeight === 'function' ? options.getGroundHeight : null;
    this.walkSpeed = options.walkSpeed ?? 4.6;
    this.sprintSpeed = options.sprintSpeed ?? 8.6;

    this.gaitPhase = 0;
    this.animTime = 0;
    this._tailIdlePhase = 0;
    this._smoothTurnRate = 0;
    this._smoothMoveBlend = 0;
    this._smoothTrotBlend = 0;
    this._smoothGallopBlend = 0;

    // 6-DOF 躯干平滑状态
    this._smoothTorsoX = 0;
    this._smoothTorsoY = 0;
    this._smoothTorsoZ = 0;
    this._smoothTorsoPitch = 0;
    this._smoothTorsoRoll = 0;
    this._smoothTorsoYaw = 0;

    // 头颈分离平滑状态
    this._smoothNeckPitch = 0;
    this._smoothNeckYaw = 0;
    this._smoothNeckRoll = 0;
    this._smoothNeckSurgeZ = 0;
    this._smoothHeadPitch = 0;
    this._smoothHeadYaw = 0;
    this._smoothHeadRoll = 0;

    // 共享相位总线输出缓存（零 GC）
    this._syncState = {
      phase: 0,
      moveBlend: 0,
      trotBlend: 0,
      gallopBlend: 0,
      turnRate: 0,
      isJumping: false,
    };

    this.parts = {};
    this.basePose = {};
    const boneNames = [
      'TorsoGroup', 'NeckBone', 'HeadGroup',
      'FrontUpperL', 'FrontUpperR', 'HindUpperL', 'HindUpperR',
      'FrontLowerL', 'FrontLowerR', 'HindLowerL', 'HindLowerR',
      'TailBone0', 'TailBone1', 'TailBone2', 'TailBone3',
    ];
    for (const name of boneNames) {
      const node = catModel.getObjectByName(name);
      if (node) {
        this.parts[name] = node;
        this.basePose[name] = {
          pos: node.position.clone(),
          rot: node.rotation.clone(),
          scale: node.scale.clone(),
        };
      }
    }

    this.tailBones = ['TailBone0', 'TailBone1', 'TailBone2', 'TailBone3']
      .map((name) => ({ name, node: this.parts[name], base: this.basePose[name] }))
      .filter((item) => Boolean(item.node));

    this.hasDualJointLegs = Boolean(
      this.parts.FrontUpperL && this.parts.FrontLowerL &&
      this.parts.FrontUpperR && this.parts.FrontLowerR &&
      this.parts.HindUpperL && this.parts.HindLowerL &&
      this.parts.HindUpperR && this.parts.HindLowerR
    );

    this.legs = [];
    if (this.hasDualJointLegs) {
      const legSpecs = [
        { id: 'HL', upper: 'HindUpperL', lower: 'HindLowerL', isFront: false, side: 1, walkPhase: 0.00, trotPhase: 0.00, gallopPhase: 0.00 },
        { id: 'FL', upper: 'FrontUpperL', lower: 'FrontLowerL', isFront: true, side: 1, walkPhase: 0.25, trotPhase: 0.50, gallopPhase: 0.56 },
        { id: 'HR', upper: 'HindUpperR', lower: 'HindLowerR', isFront: false, side: -1, walkPhase: 0.50, trotPhase: 0.50, gallopPhase: 0.14 },
        { id: 'FR', upper: 'FrontUpperR', lower: 'FrontLowerR', isFront: true, side: -1, walkPhase: 0.75, trotPhase: 0.00, gallopPhase: 0.44 },
      ];
      for (const spec of legSpecs) {
        this.legs.push({
          ...spec,
          upperNode: this.parts[spec.upper],
          lowerNode: this.parts[spec.lower],
          upperBase: this.basePose[spec.upper],
          lowerBase: this.basePose[spec.lower],
          L1: spec.isFront ? 0.170 : 0.192,
          L2: spec.isFront ? 0.157 : 0.176,
          isSwing: false,
          currentPawWorld: new THREE.Vector3(),
          smoothUpperX: 0,
          smoothUpperZ: 0,
          smoothLowerX: 0,
        });
      }
    }
  }

  getSyncState() {
    return this._syncState;
  }

  resetFootAnchors() {
    // 兼容接口：重置平滑状态，确保下车/瞬移后无残余角度跳变
    for (let i = 0; i < this.legs.length; i++) {
      const leg = this.legs[i];
      leg.smoothUpperX = 0;
      leg.smoothUpperZ = 0;
      leg.smoothLowerX = 0;
      leg.isSwing = false;
    }
  }

  update(dt, state = {}) {
    const delta = clamp(Number.isFinite(dt) ? dt : 0.016, 0.0001, 0.05);
    this.animTime += delta;

    const speed = Number(state.speed) || 0;
    const isMoving = Boolean(state.isMoving);
    const isJumping = Boolean(state.isJumping);
    const verticalVelocity = Number(state.verticalVelocity) || 0;
    const jumpVelocity = Number(state.jumpVelocity) || 7.8;
    const landingSquash = clamp(Number(state.landingSquash) || 0, 0, 1);
    const turnRate = clamp(Number(state.turnRate) || 0, -6, 6);

    const speedRatio = clamp(speed / this.sprintSpeed, 0, 1);
    const targetMoveBlend = isMoving && !isJumping ? clamp(speed / 0.9, 0, 1) : 0;
    // 普通 WASD 步行（4.6 m/s）保持优雅四拍侧序猫步，Shift 冲刺（8.6 m/s）切入疾驰
    const targetTrot = isMoving && !isJumping ? smoothstep(4.2, 6.4, speed) : 0;
    const targetGallop = isMoving && !isJumping ? smoothstep(6.0, 8.2, speed) : 0;

    this._smoothMoveBlend = lerp(this._smoothMoveBlend, targetMoveBlend, dampFactor(10, delta));
    this._smoothTrotBlend = lerp(this._smoothTrotBlend, targetTrot, dampFactor(6.0, delta));
    this._smoothGallopBlend = lerp(this._smoothGallopBlend, targetGallop, dampFactor(5.5, delta));
    this._smoothTurnRate = lerp(this._smoothTurnRate, turnRate, dampFactor(8.5, delta));

    // 1. 步态相位推进：漫步 ~2.15Hz（舒展从容）-> 小跑 ~2.6Hz -> 冲刺疾驰 ~3.05Hz
    const gaitHz = lerp(1.55, 2.15, smoothstep(0.2, this.walkSpeed, speed))
                 + 0.40 * this._smoothTrotBlend
                 + 0.50 * this._smoothGallopBlend;
    if (isMoving && !isJumping) {
      this.gaitPhase = wrap01(this.gaitPhase + delta * gaitHz);
    } else if (Math.abs(this._smoothTurnRate) > 0.35 && !isJumping) {
      this.gaitPhase = wrap01(this.gaitPhase + delta * 1.65);
    }

    const dfWalkToTrot = lerp(0.60, 0.50, this._smoothTrotBlend);
    const dutyFactor = lerp(dfWalkToTrot, 0.38, this._smoothGallopBlend);

    // 2. 6-DOF 躯干全身联动 + 生理滞后头颈
    this._updateTorsoAndHead(delta, speedRatio, isJumping, verticalVelocity, jumpVelocity, landingSquash);

    // 3. 真实猫科四肢双关节协调曲线（零翘脚尖、零超伸、流畅步态）
    if (this.hasDualJointLegs) {
      this._updateLegs(delta, speedRatio, dutyFactor, isMoving, isJumping, verticalVelocity, jumpVelocity);
    }

    // 4. 舒展 S 波摆尾（严格保护 TailBone0 圆润猫屁股）
    this._updateTail(delta, speedRatio, isMoving, isJumping);

    // 5. 刷新共享相位总线
    this._syncState.phase = this.gaitPhase;
    this._syncState.moveBlend = this._smoothMoveBlend;
    this._syncState.trotBlend = this._smoothTrotBlend;
    this._syncState.gallopBlend = this._smoothGallopBlend;
    this._syncState.turnRate = this._smoothTurnRate;
    this._syncState.isJumping = isJumping;
  }

  _updateTorsoAndHead(delta, speedRatio, isJumping, verticalVelocity, jumpVelocity, landingSquash) {
    const torso = this.parts.TorsoGroup;
    const torsoBase = this.basePose.TorsoGroup;
    const moveB = this._smoothMoveBlend;
    const trotB = this._smoothTrotBlend;
    const gallopB = this._smoothGallopBlend;
    const TAU = Math.PI * 2;
    const p2pi = this.gaitPhase * TAU;

    // 略微沉肩（-1.2cm），让步态重心稳健贴地
    const athleticCrouch = -0.012 * moveB - 0.010 * gallopB;

    // Y 垂直柔和起伏：漫步 2x 频 ±1.9cm 轻盈弹感 -> 冲刺 1x 频 ±4.6cm 弹性腾跃
    const walkBobY = Math.sin(p2pi * 2.0 - 0.35 * Math.PI) * lerp(0.019, 0.025, trotB) * (1 - gallopB);
    const gallopBobY = Math.sin(p2pi - 0.30 * Math.PI) * 0.046 * gallopB;
    const idleBreathY = Math.sin(this.animTime * 2.0) * 0.005 * (1 - moveB * 0.7);
    const targetTorsoY = (isJumping ? 0.020 : (athleticCrouch + (walkBobY + gallopBobY) * moveB + idleBreathY))
                       - landingSquash * 0.045;

    // X 横向重心转移（1x 步频，优雅猫步肩胯摇摆）：漫步 ±2.1cm -> 冲刺收敛至 ±0.7cm
    const shiftAmp = lerp(lerp(0.021, 0.012, trotB), 0.007, gallopB);
    const targetTorsoX = isJumping ? 0 : Math.sin(p2pi - 0.20 * Math.PI) * shiftAmp * moveB;

    // Z 前后柔涌
    const walkSurgeZ = Math.cos(p2pi * 2.0) * 0.010 * (1 - gallopB);
    const gallopSurgeZ = Math.cos(p2pi) * 0.028 * gallopB;
    const targetTorsoZ = isJumping ? 0 : (walkSurgeZ + gallopSurgeZ) * moveB;

    // Pitch 俯仰：漫步带自然前倾（+2.8°）+ 柔和 ±3.8° 脊柱波动；冲刺展开 ±12.5° 弹性弓背
    let targetPitch = 0;
    if (isJumping) {
      const vyNorm = clamp(verticalVelocity / jumpVelocity, -1, 1);
      targetPitch = -vyNorm * 0.24;
    } else {
      const walkForwardLean = 0.048 * moveB * (1 - gallopB * 0.35);
      const walkPitch = Math.sin(p2pi * 2.0 + 0.35 * Math.PI) * lerp(0.062, 0.075, trotB) * (1 - gallopB);
      const gallopPitch = Math.sin(p2pi + 0.20 * Math.PI) * 0.22 * gallopB;
      targetPitch = walkForwardLean + (walkPitch + gallopPitch) * moveB;
    }

    // Roll 横滚（1x 步频，清晰可读的猫步肩胯轻倾）：漫步 ±5.2° + 转弯压弯
    const rollAmp = lerp(lerp(0.090, 0.056, trotB), 0.042, gallopB);
    const weightRoll = Math.sin(p2pi - 0.15 * Math.PI) * rollAmp * moveB;
    const turnBank = clamp(-this._smoothTurnRate * (0.048 + 0.050 * speedRatio), -0.19, 0.19);
    const targetRoll = isJumping ? turnBank * 0.5 : (weightRoll + turnBank);

    // Yaw 偏航（1x 步频，优雅猫步扭胯）：漫步 ±5.8°
    const yawAmp = lerp(lerp(0.100, 0.060, trotB), 0.040, gallopB);
    const targetYaw = isJumping ? 0 : Math.cos(p2pi - 0.25 * Math.PI) * yawAmp * moveB;

    const torsoLerp = dampFactor(12, delta);
    this._smoothTorsoX = lerp(this._smoothTorsoX, targetTorsoX, torsoLerp);
    this._smoothTorsoY = lerp(this._smoothTorsoY, targetTorsoY, torsoLerp);
    this._smoothTorsoZ = lerp(this._smoothTorsoZ, targetTorsoZ, torsoLerp);
    this._smoothTorsoPitch = lerp(this._smoothTorsoPitch, targetPitch, torsoLerp);
    this._smoothTorsoRoll = lerp(this._smoothTorsoRoll, targetRoll, torsoLerp);
    this._smoothTorsoYaw = lerp(this._smoothTorsoYaw, targetYaw, torsoLerp);

    if (torso && torsoBase) {
      torso.position.set(
        torsoBase.pos.x + this._smoothTorsoX,
        torsoBase.pos.y + this._smoothTorsoY,
        torsoBase.pos.z + this._smoothTorsoZ
      );
      torso.rotation.order = 'XYZ';
      torso.rotation.set(
        torsoBase.rot.x + this._smoothTorsoPitch,
        torsoBase.rot.y + this._smoothTorsoYaw,
        torsoBase.rot.z + this._smoothTorsoRoll
      );
      const squashY = 1 - landingSquash * 0.07;
      const squashXZ = 1 + landingSquash * 0.035;
      torso.scale.set(
        torsoBase.scale.x * squashXZ,
        torsoBase.scale.y * squashY,
        torsoBase.scale.z * squashXZ
      );
    }

    // --- 颈部与头部：柔和反相稳像 + 生理滞后轻点与颈部前引 ---
    const counterPitch = lerp(0.55, 0.65, gallopB);
    const counterRoll = lerp(0.58, 0.68, gallopB);
    const bobFreq = gallopB > 0.5 ? 1.0 : 2.0;

    const neckPhi = this.gaitPhase - 0.09;
    const headPhi = this.gaitPhase - 0.16;
    const headBobAmp = lerp(0.048, 0.088, gallopB) * moveB;

    const neckFollowPitch = isJumping ? -0.05 : Math.sin(TAU * bobFreq * neckPhi + 0.35 * Math.PI) * headBobAmp * 0.60;
    const headFollowPitch = isJumping ? -0.05 : Math.sin(TAU * bobFreq * headPhi + 0.35 * Math.PI) * headBobAmp * 0.40;
    const turnLookYaw = clamp(this._smoothTurnRate * 0.15, -0.34, 0.34);

    const targetNeckSurgeZ = isJumping ? 0.012 : (0.010 * moveB + Math.cos(TAU * bobFreq * neckPhi) * lerp(0.012, 0.022, gallopB) * moveB);

    const targetNeckPitch = -this._smoothTorsoPitch * counterPitch * 0.48 + neckFollowPitch;
    const targetNeckRoll = -this._smoothTorsoRoll * counterRoll * 0.48;
    const targetNeckYaw = turnLookYaw * 0.38 - this._smoothTorsoYaw * 0.38;

    const targetHeadPitch = -this._smoothTorsoPitch * counterPitch * 0.52 + headFollowPitch;
    const targetHeadRoll = -this._smoothTorsoRoll * counterRoll * 0.52 + Math.sin(this.animTime * 1.4) * 0.015 * (1 - moveB);
    const targetHeadYaw = turnLookYaw * 0.62 - this._smoothTorsoYaw * 0.44;

    const headLerp = dampFactor(11, delta);
    this._smoothNeckPitch = lerp(this._smoothNeckPitch, targetNeckPitch, headLerp);
    this._smoothNeckRoll = lerp(this._smoothNeckRoll, targetNeckRoll, headLerp);
    this._smoothNeckYaw = lerp(this._smoothNeckYaw, targetNeckYaw, headLerp);
    this._smoothNeckSurgeZ = lerp(this._smoothNeckSurgeZ, targetNeckSurgeZ, headLerp);

    this._smoothHeadPitch = lerp(this._smoothHeadPitch, targetHeadPitch, headLerp);
    this._smoothHeadRoll = lerp(this._smoothHeadRoll, targetHeadRoll, headLerp);
    this._smoothHeadYaw = lerp(this._smoothHeadYaw, targetHeadYaw, headLerp);

    const neck = this.parts.NeckBone;
    const neckBase = this.basePose.NeckBone;
    const head = this.parts.HeadGroup;
    const headBase = this.basePose.HeadGroup;

    if (neck && neckBase && head && headBase) {
      neck.position.set(neckBase.pos.x, neckBase.pos.y, neckBase.pos.z + this._smoothNeckSurgeZ);
      neck.rotation.set(
        neckBase.rot.x + this._smoothNeckPitch,
        neckBase.rot.y + this._smoothNeckYaw,
        neckBase.rot.z + this._smoothNeckRoll
      );
      head.rotation.set(
        headBase.rot.x + this._smoothHeadPitch,
        headBase.rot.y + this._smoothHeadYaw,
        headBase.rot.z + this._smoothHeadRoll
      );
    } else if (head && headBase) {
      head.rotation.set(
        headBase.rot.x + this._smoothNeckPitch + this._smoothHeadPitch,
        headBase.rot.y + this._smoothNeckYaw + this._smoothHeadYaw,
        headBase.rot.z + this._smoothNeckRoll + this._smoothHeadRoll
      );
    }
  }

  /**
   * 真实猫科双节四肢运动学（+X = 向后摆/弯折，-X = 向前伸）：
   * - 支撑相（Stance）：上臂从前伸（-reach）匀速向后扫至蹬离（+push），小腿保持挺直微柔，脚掌稳踏地面。
   * - 摆动相（Swing）：上臂从后方流畅前摆，小腿在抬爪中段柔和向后收折（+tuck，绝不向前反卷翘脚尖！），
   *   落地前舒展归零，呈现出自然灵动的真实猫咪迈步弧线。
   */
  _updateLegs(delta, speedRatio, dutyFactor, isMoving, isJumping, verticalVelocity, jumpVelocity) {
    const moveB = this._smoothMoveBlend;
    const gallopB = this._smoothGallopBlend;
    const isTurningInPlace = !isMoving && Math.abs(this._smoothTurnRate) > 0.35 && !isJumping;
    const activeStepping = (isMoving || isTurningInPlace) && !isJumping;

    const k = dampFactor(18, delta);

    // 幅度随速度从优雅猫步舒展过渡到冲刺大步幅
    const frontFwd = lerp(0.36, 0.56, speedRatio);   // 前腿向前迈（-X）
    const frontBack = lerp(0.28, 0.44, speedRatio);  // 前腿向后蹬（+X）
    const frontTuck = lerp(0.46, 0.68, speedRatio);  // 前小腿抬爪向后收折（+X，垂爪感！）

    const hindFwd = lerp(0.34, 0.54, speedRatio);    // 后腿向前迈（-X）
    const hindBack = lerp(0.32, 0.52, speedRatio);   // 后腿向后蹬（+X）
    const hindTuck = lerp(0.34, 0.52, speedRatio);   // 后飞节抬爪柔和收折（+X）

    for (let i = 0; i < this.legs.length; i++) {
      const leg = this.legs[i];
      let targetUpperX = 0;
      let targetUpperZ = 0;
      let targetLowerX = 0;

      if (isJumping) {
        const vyNorm = clamp(verticalVelocity / jumpVelocity, -1, 1);
        if (leg.isFront) {
          targetUpperX = -0.34 - 0.14 * vyNorm;
          targetLowerX = 0.42 + 0.10 * vyNorm;
        } else {
          targetUpperX = 0.32 + 0.18 * vyNorm;
          targetLowerX = 0.18 - 0.12 * vyNorm;
        }
        leg.isSwing = true;
      } else if (activeStepping) {
        const pWalkTrot = lerpPhase01(leg.walkPhase, leg.trotPhase, this._smoothTrotBlend);
        const legOffset = lerpPhase01(pWalkTrot, leg.gallopPhase, gallopB);
        const localPhase = wrap01(this.gaitPhase - legOffset);

        const ampScale = isTurningInPlace ? 0.35 : moveB;
        const fwd = (leg.isFront ? frontFwd : hindFwd) * ampScale;
        const back = (leg.isFront ? frontBack : hindBack) * ampScale;
        const tuck = (leg.isFront ? frontTuck : hindTuck) * ampScale;

        if (localPhase < dutyFactor) {
          // 支撑相：匀速由前向后蹬地
          leg.isSwing = false;
          const u = clamp(localPhase / Math.max(0.05, dutyFactor), 0, 1);
          targetUpperX = lerp(-fwd, back, u);

          // 支撑中段轻微承重缓冲（前腿微挺、后腿蹬离微伸）
          const midWeight = Math.sin(u * Math.PI);
          if (leg.isFront) {
            targetLowerX = -0.06 * midWeight * ampScale + 0.08 * smoothstep(0.75, 1.0, u) * ampScale;
          } else {
            targetLowerX = 0.06 * midWeight * ampScale - 0.10 * smoothstep(0.65, 1.0, u) * ampScale;
          }
        } else {
          // 摆动相：平滑前摆 + 柔和向后收爪（垂爪过顶、落前舒展）
          leg.isSwing = true;
          const u = clamp((localPhase - dutyFactor) / Math.max(0.05, 1.0 - dutyFactor), 0, 1);
          const swingU = smoothstep(0, 1, u);
          targetUpperX = lerp(back, -fwd, swingU);

          // 前倾偏峰收爪包络：刚离地迅速轻收小腿，摆到最前方时完全舒展准备轻放地面
          const peakU = 0.38;
          let tuckEnv = 0;
          if (u < peakU) {
            tuckEnv = Math.sin((u / peakU) * Math.PI * 0.5);
          } else {
            tuckEnv = Math.cos(((u - peakU) / (1.0 - peakU)) * Math.PI * 0.5);
          }
          tuckEnv = Math.pow(Math.max(0, tuckEnv), 0.9);
          targetLowerX = tuck * tuckEnv;
        }

        // 极轻微的猫步内收（~2.2°），不内八也不外撇
        targetUpperZ = -leg.side * 0.038 * ampScale * (leg.isSwing ? 0.4 : 1.0);
      } else {
        leg.isSwing = false;
      }

      leg.smoothUpperX = lerp(leg.smoothUpperX, targetUpperX, k);
      leg.smoothUpperZ = lerp(leg.smoothUpperZ, targetUpperZ, k);
      leg.smoothLowerX = lerp(leg.smoothLowerX, targetLowerX, k);

      leg.upperNode.rotation.order = 'XYZ';
      leg.upperNode.rotation.set(
        leg.upperBase.rot.x + leg.smoothUpperX,
        leg.upperBase.rot.y,
        leg.upperBase.rot.z + leg.smoothUpperZ
      );

      leg.lowerNode.rotation.order = 'XYZ';
      leg.lowerNode.rotation.set(
        leg.lowerBase.rot.x + leg.smoothLowerX,
        leg.lowerBase.rot.y,
        leg.lowerBase.rot.z
      );
    }
  }

  _updateTail(delta, speedRatio, isMoving, isJumping) {
    if (!this.tailBones.length) return;

    const moveB = this._smoothMoveBlend;
    const gallopB = this._smoothGallopBlend;
    const p2pi = this.gaitPhase * Math.PI * 2;
    this._tailIdlePhase += delta * 2.0;

    const turnCounter = clamp(-this._smoothTurnRate * 0.10, -0.34, 0.34);
    // TailBone0 严格限幅 0.14 保护圆润猫屁股，能量交给 TailBone1~3 舒展摆动
    const segWeights = [0.14, 0.80, 1.15, 1.40];

    for (let i = 0; i < this.tailBones.length; i++) {
      const tb = this.tailBones[i];
      const lag = i * 0.65;
      const w = segWeights[i] ?? 1.0;

      const baseLift = isJumping
        ? (TAIL_JUMP_LIFT[i] ?? 0.08)
        : lerp(TAIL_WALK_LIFT[i] ?? 0.06, TAIL_SPRINT_LIFT[i] ?? -0.06, gallopB);

      const idleYaw = Math.sin(this._tailIdlePhase - lag) * 0.08 * w;
      const walkYaw = Math.sin(p2pi + Math.PI * 0.80 - lag) * lerp(0.16, 0.10, gallopB) * w;
      const yawWave = lerp(idleYaw, walkYaw, moveB) + turnCounter * (0.38 + i * 0.24);

      const idlePitch = Math.cos(this._tailIdlePhase * 0.85 - lag) * 0.025 * w;
      const movePitch = gallopB > 0.1
        ? -Math.sin(p2pi + 0.2 * Math.PI - lag * 0.5) * 0.16 * gallopB * w
        : Math.cos(p2pi * 2.0 - lag * 0.6) * 0.03 * w;
      const pitchWave = lerp(idlePitch, movePitch, moveB);

      const targetRx = tb.base.rot.x + baseLift + pitchWave;
      const targetRy = tb.base.rot.y + yawWave;
      const targetRz = tb.base.rot.z + yawWave * 0.22;

      const k = dampFactor(10, delta);
      tb.node.rotation.x = lerp(tb.node.rotation.x, targetRx, k);
      tb.node.rotation.y = lerp(tb.node.rotation.y, targetRy, k);
      tb.node.rotation.z = lerp(tb.node.rotation.z, targetRz, k);
    }
  }
}
