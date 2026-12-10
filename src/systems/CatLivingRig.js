import * as THREE from 'three';

const DEFAULT_HEAD_WORLD_POS = new THREE.Vector3(0, 0.7621, 0.2684);
const DEFAULT_LEFT_EAR_PIVOT = new THREE.Vector3(0.115, 0.965, 0.34);
const DEFAULT_RIGHT_EAR_PIVOT = new THREE.Vector3(-0.115, 0.965, 0.34);

// 实测 gangzi-cat.glb Bind 空间左右眼精确中心（HeadGroup = (0, 0.7621, 0.2684)）
const BIND_EYE_CENTER_L = new THREE.Vector3(0.092, 0.854, 0.528);
const BIND_EYE_CENTER_R = new THREE.Vector3(-0.086, 0.856, 0.536);

const DEFAULT_EYE_OPTIONS = {
  offsetX: 0.089,
  offsetY: 0.092,
  offsetZ: 0.262,
  radius: 0.041,
};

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

function randRange(min, max) {
  return min + Math.random() * (max - min);
}

function toVector3(input, fallback) {
  if (!input) return fallback.clone();
  if (input.isVector3) return input.clone();
  if (Array.isArray(input) && input.length >= 3) {
    return new THREE.Vector3(input[0], input[1], input[2]);
  }
  if (typeof input === 'object' && 'x' in input && 'y' in input && 'z' in input) {
    return new THREE.Vector3(input.x, input.y, input.z);
  }
  return fallback.clone();
}

/**
 * 构建带锥度与末端透明度渐变的 3D 弯曲猫胡须几何体（零外部依赖）
 */
function createTaperedWhiskerGeometry(points, baseRadius = 0.0017, tipRadius = 0.00025, tubularSegments = 12, radialSegments = 5) {
  const curve = new THREE.CatmullRomCurve3(points);
  const frames = curve.computeFrenetFrames(tubularSegments, false);
  const positions = [];
  const normals = [];
  const colors = [];
  const indices = [];

  const P = new THREE.Vector3();
  const N = new THREE.Vector3();
  const v = new THREE.Vector3();

  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments;
    curve.getPointAt(t, P);

    const radius = lerp(baseRadius, tipRadius, Math.pow(t, 0.85));
    const shade = lerp(0.92, 1.0, t);
    const alpha = 1.0 - Math.pow(t, 2.2) * 0.72;

    const normal = frames.normals[i];
    const binormal = frames.binormals[i];

    for (let j = 0; j <= radialSegments; j++) {
      const angle = (j / radialSegments) * Math.PI * 2;
      const sin = Math.sin(angle);
      const cos = -Math.cos(angle);

      N.set(
        cos * normal.x + sin * binormal.x,
        cos * normal.y + sin * binormal.y,
        cos * normal.z + sin * binormal.z
      ).normalize();

      v.copy(P).addScaledVector(N, radius);
      positions.push(v.x, v.y, v.z);
      normals.push(N.x, N.y, N.z);
      colors.push(shade, shade * 0.99, shade * 0.96, alpha);
    }
  }

  const ringStride = radialSegments + 1;
  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * ringStride + j;
      const b = (i + 1) * ringStride + j;
      const c = (i + 1) * ringStride + (j + 1);
      const d = i * ringStride + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  geometry.setIndex(indices);
  return geometry;
}

/**
 * CatLivingRig (v3 柔性脊柱与肩胛滑移 + 全面生机升级版)
 * 为 15 骨加白狸花猫 `gangzi-cat.glb` 注入业界多层程序化生命力（60fps 零 GC）：
 * 1. 3D Bind 空间无缝程序化猫眼 Shader（视线追踪 / 微眼跳 / 情绪瞳孔缩放 / 眨眼 / 缓慢眯眼 / 笑眼）
 * 2. 3D Bind 空间 GPU 柔性脊柱与肩胛滑移（零额外骨骼 + 雅可比法线修正 + 关节/臀部保护）：
 *    - 左右肩胛骨交替滑动顶起（Scapula Piston）
 *    - 胸盆反相 S 型侧摆（Spine S-Wave）+ 脊柱柔顺弓背/舒展（Spine Arch）+ 后臀推进起伏（Haunch Drive）
 * 3. 可见的胸腹 + 肩颈叠加呼吸系统 + 步频耳尖微颤（与 CatQuadrupedGait 同频共振）
 * 4. 静止发呆歪头/张望/缓慢眯眼 + 凑近看镜头互动 + 实时飞机耳、雷达抖耳与 3D 渐变猫胡须
 */
export class CatLivingRig {
  constructor(catModel, renderer = null, options = {}) {
    this.catModel = catModel;
    this.renderer = renderer;
    this.options = options;

    this._furMaterialName = options.furMaterialName || 'GangziFur';
    this._headGroupName = options.headGroupName || 'HeadGroup';

    const leftPivot = toVector3(options.leftEarPivot || options.earPivotL, DEFAULT_LEFT_EAR_PIVOT);
    const rightPivot = toVector3(options.rightEarPivot || options.earPivotR, DEFAULT_RIGHT_EAR_PIVOT);

    this._eyeCfg = {
      ...DEFAULT_EYE_OPTIONS,
      ...(options.eyes || {}),
    };

    // 着色器共享 uniforms（每帧原地改值，零 GC 分配）
    this.uniforms = {
      uTime: { value: 0 },
      uWindFold: { value: 0 },
      uWindFlutter: { value: 0 },
      uEarTwitchL: { value: 0 },
      uEarTwitchR: { value: 0 },
      uEarSteer: { value: 0 },
      uEarPerky: { value: 0 },
      uEarStrideBob: { value: 0 },
      uEarPivotL: { value: leftPivot },
      uEarPivotR: { value: rightPivot },
      uBreath: { value: 0 },
      // v3 新增：Bind 空间柔性脊柱、肩胛滑移与后臀肌肉驱动 uniforms
      uShoulderL: { value: 0 },
      uShoulderR: { value: 0 },
      uSpineLatWave: { value: 0 },
      uSpineArch: { value: 0 },
      uHaunchL: { value: 0 },
      uHaunchR: { value: 0 },
      // v2：3D Bind 空间眼神、瞳孔、眨眼、眯眼、笑眼 uniforms
      uEyeCenterL: { value: BIND_EYE_CENTER_L.clone() },
      uEyeCenterR: { value: BIND_EYE_CENTER_R.clone() },
      uEyeGaze: { value: new THREE.Vector2(0, 0) },
      uPupilDilation: { value: 0.56 },
      uBlink: { value: 0.0 },
      uSquint: { value: 0.0 },
      uHappyArc: { value: 0.0 },
    };

    // 运行时基础状态
    this._elapsed = 0;
    this._breathPhase = 0;
    this._windFoldSmooth = 0;
    this._windFlutterSmooth = 0;
    this._steerSmooth = 0;

    // 独立抖耳状态
    this._nextTwitchTimer = randRange(1.8, 3.6);
    this._twitchL = { active: false, time: 0, duration: 0.26, amp: 1.0 };
    this._twitchR = { active: false, time: 0, duration: 0.26, amp: 1.0 };

    // 警觉竖耳 / 情绪反应状态
    this._perkyTimer = 0;
    this._perkyDuration = 0.85;
    this._perkyIntensity = 0;
    this._startleTimer = 0;
    this._happyTimer = 0;
    this._exciteTimer = 0;

    // 眨眼与缓慢眯眼状态
    this._blinkCooldown = randRange(2.4, 4.8);
    this._blinkActive = false;
    this._blinkTime = 0;
    this._blinkCloseDur = 0.095;
    this._blinkHoldDur = 0.024;
    this._blinkOpenDur = 0.165;
    this._blinkDoublePending = false;
    this._blinkDoubleGap = 0;
    this._blinkAmount = 0;

    this._slowBlinkActive = false;
    this._slowBlinkTime = 0;
    this._slowBlinkDur = 1.45;
    this._squintSmooth = 0;
    this._happySmooth = 0;
    this._pupilSmooth = 0.56;

    // 微眼跳（Micro-Saccades）与视线追踪状态
    this._saccadeTimer = randRange(0.7, 1.9);
    this._saccadeTarget = new THREE.Vector2(0, 0);
    this._saccadeCurrent = new THREE.Vector2(0, 0);
    this._gazeSmooth = new THREE.Vector2(0, 0);

    // 静止发呆微动作（歪头 / 缓慢眯眼 / 四处张望）
    this._idleTime = 0;
    this._idleActionCooldown = randRange(2.4, 4.6);
    this._idleAction = null;
    this._idleActionTimer = 0;
    this._idleActionDur = 0;
    this._idleTiltTarget = 0;
    this._idleGlanceTargetX = 0;
    this._idleGlanceTargetY = 0;

    // 凑近看镜头互动状态
    this._camGreetCooldown = 0;
    this._wasCamClose = false;
    this._camLookWeight = 0;

    // 叠加式头颈微动作平滑状态与防漂移缓存
    this._addHeadYaw = 0;
    this._addHeadPitch = 0;
    this._addHeadRoll = 0;
    this._headApplied = { x: 0, y: 0, z: 0 };
    this._headLastWritten = { x: NaN, y: NaN, z: NaN };
    this._neckApplied = { x: 0, y: 0, z: 0 };
    this._neckLastWritten = { x: NaN, y: NaN, z: NaN };

    // 复用临时向量（零 GC）
    this._tmpHeadWorld = new THREE.Vector3();
    this._tmpCamLocal = new THREE.Vector3();
    this._tmpHeadQuat = new THREE.Quaternion();
    this._tmpInvQuat = new THREE.Quaternion();

    // 胡须反应颤动
    this._whiskerImpulse = 0;

    // 挂载对象与待释放资源
    this.headGroup = null;
    this.neckBone = null;
    this._rigGroup = null;
    this._corneaL = null;
    this._corneaR = null;
    this._whiskerGroupL = null;
    this._whiskerGroupR = null;
    this._furMaterials = [];
    this._ownedGeometries = [];
    this._ownedMaterials = [];

    if (this.catModel) {
      this._initFurShaderAndMaterials();
      this._resolveHeadAndNeck();
      this._buildCorneas();
      this._buildWhiskers();
    }
  }

  setEarPivots(leftPivot, rightPivot) {
    if (leftPivot) {
      this.uniforms.uEarPivotL.value.copy(toVector3(leftPivot, DEFAULT_LEFT_EAR_PIVOT));
    }
    if (rightPivot) {
      this.uniforms.uEarPivotR.value.copy(toVector3(rightPivot, DEFAULT_RIGHT_EAR_PIVOT));
    }
  }

  triggerEarPerky(intensity = 1.0) {
    this._perkyTimer = 0.0001;
    this._perkyDuration = 0.92;
    this._perkyIntensity = clamp(intensity, 0.4, 1.4);

    this._twitchL.active = true;
    this._twitchL.time = 0;
    this._twitchL.duration = 0.22;
    this._twitchL.amp = 0.85 * this._perkyIntensity;

    this._twitchR.active = true;
    this._twitchR.time = 0.03;
    this._twitchR.duration = 0.24;
    this._twitchR.amp = 0.85 * this._perkyIntensity;
  }

  triggerSlowBlink(duration = 1.45) {
    if (this._slowBlinkActive) return;
    this._slowBlinkActive = true;
    this._slowBlinkTime = 0;
    this._slowBlinkDur = duration;
  }

  triggerReaction(type) {
    switch (type) {
      case 'bell':
        this.triggerEarPerky(1.1);
        this._whiskerImpulse = Math.max(this._whiskerImpulse, 0.7);
        this._exciteTimer = Math.max(this._exciteTimer, 1.4);
        break;
      case 'meow':
        this.triggerEarPerky(0.95);
        this._whiskerImpulse = Math.max(this._whiskerImpulse, 1.0);
        this._happyTimer = Math.max(this._happyTimer, 1.35);
        this._exciteTimer = Math.max(this._exciteTimer, 1.6);
        this._startBlink({ closeDur: 0.13, holdDur: 0.08, openDur: 0.19, allowDouble: false });
        break;
      case 'fish':
        this.triggerEarPerky(1.25);
        this._whiskerImpulse = Math.max(this._whiskerImpulse, 1.15);
        this._happyTimer = Math.max(this._happyTimer, 1.85);
        this._exciteTimer = Math.max(this._exciteTimer, 2.6);
        this._startBlink({ closeDur: 0.10, holdDur: 0.04, openDur: 0.15, allowDouble: true });
        break;
      case 'bump':
        this._startleTimer = 0.48;
        this._whiskerImpulse = Math.max(this._whiskerImpulse, 1.25);
        this._exciteTimer = Math.max(this._exciteTimer, 1.2);
        this._startBlink({ closeDur: 0.075, holdDur: 0.045, openDur: 0.13, allowDouble: false });
        break;
      default:
        this.triggerEarPerky(0.8);
        break;
    }
  }

  update(dt, state = {}) {
    const safeDt = clamp(Number.isFinite(dt) ? dt : 0.016, 0, 0.08);
    const speedRatio = clamp(Number(state.speedRatio) || 0, 0, 1.5);
    const steerAngle = clamp(Number(state.steerAngle) || 0, -1.2, 1.2);
    const isMounted = Boolean(state.isMounted);
    const isJumping = Boolean(state.isJumping);
    const camera = state.camera || null;
    const isNight = Boolean(state.isNight);
    const gaitSync = state.gaitSync || null;

    this._elapsed += safeDt;
    this.uniforms.uTime.value = this._elapsed;

    if (this._happyTimer > 0) this._happyTimer = Math.max(0, this._happyTimer - safeDt);
    if (this._exciteTimer > 0) this._exciteTimer = Math.max(0, this._exciteTimer - safeDt);
    if (this._camGreetCooldown > 0) this._camGreetCooldown = Math.max(0, this._camGreetCooldown - safeDt);

    // 1. 胸腹 + 肩颈可见叠加呼吸节律（走路时适度衰减，避免与脊柱柔性波叠加过度）
    const breathFreq = lerp(1.95, 3.85, clamp(speedRatio, 0, 1));
    this._breathPhase += safeDt * breathFreq;
    const s1 = Math.sin(this._breathPhase);
    const s2 = Math.sin(this._breathPhase * 2.0 - 0.75);
    const breathWave = s1 * 0.74 + s2 * 0.22;
    const breathAmp = isJumping ? 0.65 : lerp(1.0, 1.38, clamp(speedRatio, 0, 1));
    const breathVal = breathWave * breathAmp;
    this.uniforms.uBreath.value = breathVal * (isMounted ? 1.0 : lerp(1.0, 0.55, clamp(speedRatio, 0, 1)));

    // 1b. GPU 柔性脊柱、肩胛滑移、后臀推进与耳尖步频轻颤（与 CatQuadrupedGait 同频共振）
    let targetShL = 0;
    let targetShR = 0;
    let targetLat = 0;
    let targetArch = 0;
    let targetHaL = 0;
    let targetHaR = 0;
    let targetEarBob = 0;

    if (!isMounted && gaitSync && gaitSync.moveBlend > 0.01 && !gaitSync.isJumping) {
      const p = gaitSync.phase * Math.PI * 2;
      const w = clamp(gaitSync.moveBlend, 0, 1);
      const gal = clamp(gaitSync.gallopBlend || 0, 0, 1);

      // 漫步四拍侧序：左前(FL)约在 0.23 触地承重，右前(FR)在 0.73，左后(HL)在 0.00，右后(HR)在 0.50
      const walkShL = Math.max(-0.25, Math.sin(p - 0.23 * Math.PI * 2 + 0.55));
      const walkShR = Math.max(-0.25, Math.sin(p - 0.73 * Math.PI * 2 + 0.55));
      const walkHaL = Math.max(-0.25, Math.sin(p + 0.45));
      const walkHaR = Math.max(-0.25, Math.sin(p - Math.PI + 0.45));
      const walkLat = Math.sin(p - 0.20 * Math.PI) * 0.85;
      const walkArch = Math.sin(p * 2.0 - 0.35 * Math.PI) * 0.22;

      // 疾驰：双肩略错拍同向发力，中背大幅柔顺弓背/舒展
      const galShL = Math.max(-0.2, Math.sin(p - 0.60 * Math.PI * 2 + 0.5));
      const galShR = Math.max(-0.2, Math.sin(p - 0.48 * Math.PI * 2 + 0.5));
      const galHaL = Math.max(-0.2, Math.sin(p + 0.4));
      const galHaR = Math.max(-0.2, Math.sin(p - 0.14 * Math.PI * 2 + 0.4));
      const galLat = Math.sin(p) * 0.25;
      const galArch = Math.max(-0.65, Math.sin(p - 0.45 * Math.PI) * 0.95);

      targetShL = lerp(walkShL, galShL, gal) * w;
      targetShR = lerp(walkShR, galShR, gal) * w;
      targetHaL = lerp(walkHaL, galHaL, gal) * w;
      targetHaR = lerp(walkHaR, galHaR, gal) * w;
      targetLat = lerp(walkLat, galLat, gal) * w;
      targetArch = lerp(walkArch, galArch, gal) * w;

      // 耳尖滞后步频约 60° 的轻柔颤动（Walk 2x 频，Gallop 1x 频）
      const earFreq = gal > 0.5 ? 1.0 : 2.0;
      targetEarBob = Math.sin(p * earFreq - 1.05) * lerp(0.11, 0.16, gal) * w;
    }

    const spineLerp = 1.0 - Math.exp(-safeDt * 14.0);
    this.uniforms.uShoulderL.value = lerp(this.uniforms.uShoulderL.value, targetShL, spineLerp);
    this.uniforms.uShoulderR.value = lerp(this.uniforms.uShoulderR.value, targetShR, spineLerp);
    this.uniforms.uSpineLatWave.value = lerp(this.uniforms.uSpineLatWave.value, targetLat, spineLerp);
    this.uniforms.uSpineArch.value = lerp(this.uniforms.uSpineArch.value, targetArch, spineLerp);
    this.uniforms.uHaunchL.value = lerp(this.uniforms.uHaunchL.value, targetHaL, spineLerp);
    this.uniforms.uHaunchR.value = lerp(this.uniforms.uHaunchR.value, targetHaR, spineLerp);
    this.uniforms.uEarStrideBob.value = lerp(this.uniforms.uEarStrideBob.value, targetEarBob, spineLerp);

    // 2. 风速飞机耳 + 迎风高频微颤
    let targetWindFold = Math.pow(clamp(speedRatio, 0, 1.25), 1.15) * (isMounted ? 0.92 : 0.65);
    if (isJumping) {
      targetWindFold = Math.max(targetWindFold, 0.42);
    }
    if (this._startleTimer > 0) {
      this._startleTimer = Math.max(0, this._startleTimer - safeDt);
      const startlePulse = Math.sin((this._startleTimer / 0.48) * Math.PI);
      targetWindFold = Math.max(targetWindFold, 0.95 * startlePulse);
    }

    const foldLerp = 1.0 - Math.exp(-safeDt * 7.5);
    this._windFoldSmooth = lerp(this._windFoldSmooth, targetWindFold, foldLerp);
    this.uniforms.uWindFold.value = this._windFoldSmooth;

    const targetFlutter = clamp(speedRatio * (isMounted ? 1.15 : 0.75) + (isJumping ? 0.45 : 0), 0, 1.35);
    this._windFlutterSmooth = lerp(this._windFlutterSmooth, targetFlutter, 1.0 - Math.exp(-safeDt * 9.0));
    this.uniforms.uWindFlutter.value = this._windFlutterSmooth;

    // 3. 弯道内侧耳聆听微倾
    const targetSteer = clamp(steerAngle * 1.25, -1.0, 1.0);
    this._steerSmooth = lerp(this._steerSmooth, targetSteer, 1.0 - Math.exp(-safeDt * 8.5));
    this.uniforms.uEarSteer.value = this._steerSmooth;

    // 4. 独立雷达抖耳（2~4 秒随机单耳灵动抖动）
    this._nextTwitchTimer -= safeDt;
    if (this._nextTwitchTimer <= 0) {
      this._nextTwitchTimer = randRange(2.0, 4.0);
      const pickLeft = Math.random() < 0.5;
      const slot = pickLeft ? this._twitchL : this._twitchR;
      if (!slot.active && speedRatio < 0.6) {
        slot.active = true;
        slot.time = 0;
        slot.duration = randRange(0.22, 0.34);
        slot.amp = randRange(0.7, 1.15);
      }
    }

    this.uniforms.uEarTwitchL.value = this._stepTwitch(this._twitchL, safeDt);
    this.uniforms.uEarTwitchR.value = this._stepTwitch(this._twitchR, safeDt);

    // 5. 警觉竖耳连抖两下
    if (this._perkyTimer > 0) {
      this._perkyTimer += safeDt;
      const p = this._perkyTimer / this._perkyDuration;
      if (p >= 1.0) {
        this._perkyTimer = 0;
        this.uniforms.uEarPerky.value = 0;
      } else {
        const env = Math.sin(Math.min(p * 4.5, 1.0) * Math.PI * 0.5) * Math.pow(1.0 - p, 1.35);
        const doubleFlick = 1.0 + 0.32 * Math.sin(p * Math.PI * 4.0) * (1.0 - p);
        this.uniforms.uEarPerky.value = env * doubleFlick * this._perkyIntensity;
      }
    } else {
      this.uniforms.uEarPerky.value = 0;
    }

    // 6. 静止发呆微动作状态机（起步时平滑归零，绝不带着歪头走路）
    const isIdle = speedRatio < 0.04 && !isJumping && Math.abs(steerAngle) < 0.08;
    const idleAtten = 1.0 - smoothstep(0.02, 0.22, speedRatio);
    let idleTilt = 0;
    let idleGlanceYaw = 0;
    let idleGlancePitch = 0;
    let idleEyeLeadX = 0;
    let idleEyeLeadY = 0;

    if (isIdle) {
      this._idleTime += safeDt;
      if (this._idleAction) {
        this._idleActionTimer += safeDt;
        const u = clamp(this._idleActionTimer / Math.max(0.01, this._idleActionDur), 0, 1);
        const envIn = smoothstep(0.0, 0.22, u);
        const envOut = 1.0 - smoothstep(0.72, 1.0, u);
        const env = envIn * envOut;

        if (this._idleAction === 'tilt') {
          idleTilt = this._idleTiltTarget * env;
          idleEyeLeadX = this._idleTiltTarget * 0.45 * env;
          idleEyeLeadY = 0.08 * env;
        } else if (this._idleAction === 'glance') {
          const eyeEnv = smoothstep(0.0, 0.12, u) * (1.0 - smoothstep(0.78, 1.0, u));
          const headEnv = smoothstep(0.10, 0.30, u) * (1.0 - smoothstep(0.70, 1.0, u));
          idleEyeLeadX = this._idleGlanceTargetX * 0.85 * eyeEnv;
          idleEyeLeadY = this._idleGlanceTargetY * 0.55 * eyeEnv;
          idleGlanceYaw = this._idleGlanceTargetX * 0.34 * headEnv;
          idleGlancePitch = this._idleGlanceTargetY * 0.12 * headEnv;
        }

        if (u >= 1.0) {
          this._idleAction = null;
          this._idleActionCooldown = randRange(3.0, 5.8);
        }
      } else if (this._idleTime > 1.4) {
        this._idleActionCooldown -= safeDt;
        if (this._idleActionCooldown <= 0) {
          const roll = Math.random();
          if (roll < 0.38) {
            this._idleAction = 'tilt';
            this._idleActionTimer = 0;
            this._idleActionDur = randRange(2.4, 3.6);
            this._idleTiltTarget = (Math.random() < 0.5 ? 1 : -1) * randRange(0.20, 0.30);
            this.triggerEarPerky(0.55);
          } else if (roll < 0.72) {
            this._idleAction = 'glance';
            this._idleActionTimer = 0;
            this._idleActionDur = randRange(2.2, 3.4);
            this._idleGlanceTargetX = (Math.random() < 0.5 ? 1 : -1) * randRange(0.45, 0.85);
            this._idleGlanceTargetY = randRange(-0.12, 0.24);
            this._startBlink({ closeDur: 0.085, holdDur: 0.02, openDur: 0.145, allowDouble: false });
          } else {
            this._idleAction = 'slowblink';
            this._idleActionTimer = 0;
            this._idleActionDur = 1.6;
            this.triggerSlowBlink(1.55);
          }
        }
      }
    } else {
      this._idleTime = 0;
      this._idleAction = null;
      this._idleActionCooldown = randRange(2.2, 4.2);
    }

    // 7. 凑近看镜头互动（Look-At-Camera）
    let camGazeX = 0;
    let camGazeY = 0;
    let camHeadYaw = 0;
    let camHeadPitch = 0;
    let camHeadRoll = 0;
    let targetCamWeight = 0;

    if (camera && this.headGroup) {
      this.headGroup.getWorldPosition(this._tmpHeadWorld);
      const dist = this._tmpHeadWorld.distanceTo(camera.position);

      if (dist > 0.18 && dist < 6.0) {
        const refNode = this.neckBone?.parent || this.headGroup.parent || this.catModel;
        refNode.getWorldQuaternion(this._tmpHeadQuat);
        this._tmpInvQuat.copy(this._tmpHeadQuat).invert();
        this._tmpCamLocal
          .subVectors(camera.position, this._tmpHeadWorld)
          .applyQuaternion(this._tmpInvQuat);

        if (this._tmpCamLocal.z > 0.12) {
          const horiz = Math.hypot(this._tmpCamLocal.x, this._tmpCamLocal.z);
          const yawToCam = Math.atan2(this._tmpCamLocal.x, this._tmpCamLocal.z);
          const pitchToCam = Math.atan2(this._tmpCamLocal.y, Math.max(0.05, horiz));
          const coneWeight = 1.0 - smoothstep(0.55, 1.22, Math.abs(yawToCam));
          const distWeight = 1.0 - smoothstep(1.8, 5.8, dist);
          const speedMask = 1.0 - smoothstep(0.25, 0.75, speedRatio);
          targetCamWeight = coneWeight * distWeight * speedMask;

          if (targetCamWeight > 0.05) {
            camGazeX = clamp(yawToCam * 1.15, -0.88, 0.88);
            camGazeY = clamp(pitchToCam * 1.05, -0.58, 0.65);
            camHeadYaw = clamp(yawToCam * 0.42, -0.34, 0.34);
            camHeadPitch = clamp(-pitchToCam * 0.28, -0.22, 0.18);
            const veryClose = 1.0 - smoothstep(1.6, 3.1, dist);
            camHeadRoll = clamp(-yawToCam * 0.22, -0.18, 0.18) * veryClose;

            if (dist < 3.0 && coneWeight > 0.45 && !this._wasCamClose && this._camGreetCooldown <= 0) {
              this._wasCamClose = true;
              this._camGreetCooldown = 8.5;
              this.triggerSlowBlink(1.4);
              this.triggerEarPerky(0.65);
            }
          }
        }
      }
      if (dist > 3.6 || targetCamWeight < 0.05) {
        this._wasCamClose = false;
      }
    }

    this._camLookWeight = lerp(this._camLookWeight, targetCamWeight, 1.0 - Math.exp(-safeDt * 5.5));

    // 8. 微眼跳（Micro-Saccades）+ 综合视线合成
    this._saccadeTimer -= safeDt;
    if (this._saccadeTimer <= 0) {
      this._saccadeTimer = randRange(0.75, 2.1);
      const amp = this._camLookWeight > 0.35 ? 0.065 : 0.11;
      this._saccadeTarget.set(randRange(-amp, amp), randRange(-amp * 0.65, amp * 0.65));
    }
    const sacRate = 1.0 - Math.exp(-safeDt * 24.0);
    this._saccadeCurrent.lerp(this._saccadeTarget, sacRate);

    const steerGazeX = clamp(steerAngle * 0.85, -0.68, 0.68);
    const baseGazeX = lerp(steerGazeX + idleEyeLeadX, camGazeX, this._camLookWeight);
    const baseGazeY = lerp(idleEyeLeadY + (isJumping ? 0.22 : 0), camGazeY, this._camLookWeight);

    const gazeRate = 1.0 - Math.exp(-safeDt * 15.0);
    this._gazeSmooth.x = lerp(this._gazeSmooth.x, clamp(baseGazeX + this._saccadeCurrent.x, -0.92, 0.92), gazeRate);
    this._gazeSmooth.y = lerp(this._gazeSmooth.y, clamp(baseGazeY + this._saccadeCurrent.y, -0.65, 0.68), gazeRate);
    this.uniforms.uEyeGaze.value.copy(this._gazeSmooth);

    // 9. 情绪驱动瞳孔缩放（Pupil Dilation）
    let targetPupil = isNight ? 0.78 : 0.56;
    if (speedRatio > 0.45) {
      targetPupil = lerp(targetPupil, 0.24, smoothstep(0.45, 1.0, speedRatio));
    }
    if (this._camLookWeight > 0.2) {
      targetPupil = Math.max(targetPupil, lerp(0.56, 0.82, this._camLookWeight));
    }
    if (this._exciteTimer > 0 || this._happyTimer > 0) {
      targetPupil = Math.max(targetPupil, 0.90);
    }
    if (this._startleTimer > 0) {
      targetPupil = 0.96;
    }
    this._pupilSmooth = lerp(this._pupilSmooth, targetPupil, 1.0 - Math.exp(-safeDt * 6.5));
    this.uniforms.uPupilDilation.value = this._pupilSmooth;

    // 10. 自然非对称眨眼 + 缓慢眯眼 + 开心笑眼
    this._updateBlinkAndExpressions(safeDt, speedRatio);

    // 11. 叠加式颈部/头部呼吸微点头 + 发呆歪头/张望 + 凑近看镜头（防漂移增量混合，走路时衰减呼吸点头避免打架）
    const targetAddYaw = lerp(idleGlanceYaw * idleAtten, camHeadYaw, this._camLookWeight);
    const targetAddPitch =
      breathVal * 0.022 * lerp(0.35, 1.0, idleAtten) +
      lerp(idleGlancePitch * idleAtten, camHeadPitch, this._camLookWeight);
    const targetAddRoll =
      lerp(idleTilt * idleAtten, camHeadRoll + idleTilt * 0.4 * idleAtten, this._camLookWeight) +
      Math.sin(this._elapsed * 0.7) * 0.012 * idleAtten;

    const headRate = 1.0 - Math.exp(-safeDt * 6.0);
    this._addHeadYaw = lerp(this._addHeadYaw, targetAddYaw, headRate);
    this._addHeadPitch = lerp(this._addHeadPitch, targetAddPitch, headRate);
    this._addHeadRoll = lerp(this._addHeadRoll, targetAddRoll, headRate);

    this._applyDriftProofAdditiveRotation(
      this.neckBone,
      this._neckApplied,
      this._neckLastWritten,
      this._addHeadPitch * 0.35,
      this._addHeadYaw * 0.35,
      this._addHeadRoll * 0.32
    );
    this._applyDriftProofAdditiveRotation(
      this.headGroup,
      this._headApplied,
      this._headLastWritten,
      this._addHeadPitch * 0.65,
      this._addHeadYaw * 0.65,
      this._addHeadRoll * 0.68
    );

    // 12. 3D 白色胡须随风、呼吸与情绪微颤
    this._updateWhiskers(safeDt, speedRatio, steerAngle, breathVal);
  }

  dispose() {
    if (this._rigGroup && this._rigGroup.parent) {
      this._rigGroup.parent.remove(this._rigGroup);
    }
    for (const geo of this._ownedGeometries) {
      geo.dispose();
    }
    for (const mat of this._ownedMaterials) {
      mat.dispose();
    }
    this._ownedGeometries.length = 0;
    this._ownedMaterials.length = 0;
    this._furMaterials.length = 0;
  }

  _applyDriftProofAdditiveRotation(bone, applied, lastWritten, dx, dy, dz) {
    if (!bone || !bone.rotation) return;
    const axes = [
      ['x', dx],
      ['y', dy],
      ['z', dz],
    ];
    for (let i = 0; i < 3; i++) {
      const [axis, delta] = axes[i];
      if (!Number.isNaN(lastWritten[axis]) && Math.abs(bone.rotation[axis] - lastWritten[axis]) < 1e-4) {
        bone.rotation[axis] -= applied[axis];
      }
      bone.rotation[axis] += delta;
      applied[axis] = delta;
      lastWritten[axis] = bone.rotation[axis];
    }
  }

  _stepTwitch(slot, dt) {
    if (!slot.active) return 0;
    slot.time += dt;
    const t = slot.time / slot.duration;
    if (t >= 1.0) {
      slot.active = false;
      return 0;
    }
    return Math.sin(t * Math.PI) * Math.cos(t * Math.PI * 1.5) * slot.amp;
  }

  _startBlink({ closeDur = 0.092, holdDur = 0.024, openDur = 0.165, allowDouble = true } = {}) {
    this._blinkActive = true;
    this._blinkTime = 0;
    this._blinkCloseDur = closeDur;
    this._blinkHoldDur = holdDur;
    this._blinkOpenDur = openDur;
    this._blinkDoublePending = allowDouble && Math.random() < 0.26;
    this._blinkDoubleGap = 0;
  }

  _updateBlinkAndExpressions(dt, speedRatio) {
    if (this._blinkDoubleGap > 0) {
      this._blinkDoubleGap -= dt;
      if (this._blinkDoubleGap <= 0) {
        this._startBlink({ closeDur: 0.085, holdDur: 0.016, openDur: 0.145, allowDouble: false });
      }
    } else if (!this._blinkActive && !this._slowBlinkActive) {
      this._blinkCooldown -= dt;
      if (this._blinkCooldown <= 0) {
        this._blinkCooldown = randRange(2.6, 5.2);
        this._startBlink({
          closeDur: randRange(0.085, 0.105),
          holdDur: 0.022,
          openDur: randRange(0.145, 0.19),
          allowDouble: true,
        });
      }
    }

    if (this._blinkActive) {
      this._blinkTime += dt;
      const tClose = this._blinkCloseDur;
      const tHoldEnd = tClose + this._blinkHoldDur;
      const tTotal = tHoldEnd + this._blinkOpenDur;

      if (this._blinkTime < tClose) {
        const k = this._blinkTime / tClose;
        this._blinkAmount = 1.0 - (1.0 - k) * (1.0 - k);
      } else if (this._blinkTime < tHoldEnd) {
        this._blinkAmount = 1.0;
      } else if (this._blinkTime < tTotal) {
        const k = (this._blinkTime - tHoldEnd) / this._blinkOpenDur;
        this._blinkAmount = Math.pow(1.0 - k, 1.85);
      } else {
        this._blinkActive = false;
        this._blinkAmount = 0;
        if (this._blinkDoublePending) {
          this._blinkDoublePending = false;
          this._blinkDoubleGap = randRange(0.08, 0.14);
        }
      }
    } else {
      this._blinkAmount = 0;
    }

    let slowBlinkVal = 0;
    if (this._slowBlinkActive) {
      this._slowBlinkTime += dt;
      const u = clamp(this._slowBlinkTime / Math.max(0.1, this._slowBlinkDur), 0, 1);
      const closeK = smoothstep(0.0, 0.32, u);
      const openK = 1.0 - smoothstep(0.64, 1.0, u);
      slowBlinkVal = closeK * openK * 0.92;
      if (u >= 1.0) {
        this._slowBlinkActive = false;
      }
    }

    const windSquint = smoothstep(0.55, 1.15, speedRatio) * 0.24;
    const targetSquint = clamp(Math.max(windSquint, slowBlinkVal * 0.55), 0, 0.95);
    this._squintSmooth = lerp(this._squintSmooth, targetSquint, 1.0 - Math.exp(-dt * 8.0));

    const targetHappy = this._happyTimer > 0 ? Math.min(1.0, this._happyTimer / 0.35) * 0.82 : 0.0;
    this._happySmooth = lerp(this._happySmooth, targetHappy, 1.0 - Math.exp(-dt * 9.0));

    this.uniforms.uBlink.value = clamp(Math.max(this._blinkAmount, slowBlinkVal), 0, 1);
    this.uniforms.uSquint.value = this._squintSmooth;
    this.uniforms.uHappyArc.value = this._happySmooth;
  }

  _updateWhiskers(dt, speedRatio, steerAngle, breathVal) {
    if (!this._whiskerGroupL || !this._whiskerGroupR) return;

    this._whiskerImpulse = Math.max(0, this._whiskerImpulse - dt * 2.8);

    const t = this._elapsed;
    const windAmp = 0.018 + speedRatio * 0.048 + this._whiskerImpulse * 0.068;
    const windSweep = speedRatio * 0.16;
    const breathNudge = breathVal * 0.014;

    const flutterL = Math.sin(t * 17.5) * windAmp + Math.sin(t * 29.0 + 1.1) * windAmp * 0.4;
    const flutterR = Math.sin(t * 18.2 + 0.9) * windAmp + Math.sin(t * 27.6 + 2.3) * windAmp * 0.4;

    this._whiskerGroupL.rotation.y = -windSweep + flutterL * 0.7 - steerAngle * 0.04;
    this._whiskerGroupL.rotation.z = flutterL * 0.55 + breathNudge;

    this._whiskerGroupR.rotation.y = windSweep - flutterR * 0.7 - steerAngle * 0.04;
    this._whiskerGroupR.rotation.z = -flutterR * 0.55 - breathNudge;
  }

  _initFurShaderAndMaterials() {
    const processed = new Set();

    this.catModel.traverse((node) => {
      if (!node.isMesh || !node.material) return;
      node.castShadow = true;
      node.receiveShadow = true;

      const isArray = Array.isArray(node.material);
      const list = isArray ? node.material : [node.material];
      let replaced = false;

      const nextList = list.map((mat) => {
        if (!mat) return mat;
        const matName = mat.name || '';
        const isFur = matName === this._furMaterialName || /GangziFur/i.test(matName);
        if (!isFur) return mat;

        let physicalMat = mat;
        if (!mat.isMeshPhysicalMaterial) {
          physicalMat = this._upgradeToPhysicalMaterial(mat);
          replaced = true;
        }

        if (!processed.has(physicalMat)) {
          processed.add(physicalMat);
          this._configureFurMaterial(physicalMat);
          this._furMaterials.push(physicalMat);
        }
        return physicalMat;
      });

      if (replaced) {
        node.material = isArray ? nextList : nextList[0];
      }
    });

    if (this._furMaterials.length === 0) {
      this.catModel.traverse((node) => {
        if (!node.isSkinnedMesh || !node.material) return;
        const mat = Array.isArray(node.material) ? node.material[0] : node.material;
        if (!mat || processed.has(mat)) return;

        let physicalMat = mat;
        if (!mat.isMeshPhysicalMaterial) {
          physicalMat = this._upgradeToPhysicalMaterial(mat);
          if (Array.isArray(node.material)) {
            node.material[0] = physicalMat;
          } else {
            node.material = physicalMat;
          }
        }
        processed.add(physicalMat);
        this._configureFurMaterial(physicalMat);
        this._furMaterials.push(physicalMat);
      });
    }
  }

  _upgradeToPhysicalMaterial(src) {
    const dst = new THREE.MeshPhysicalMaterial({
      name: src.name || this._furMaterialName,
      color: src.color ? src.color.clone() : new THREE.Color(0xffffff),
      map: src.map || null,
      normalMap: src.normalMap || null,
      normalScale: src.normalScale ? src.normalScale.clone() : new THREE.Vector2(1, 1),
      roughnessMap: src.roughnessMap || null,
      metalnessMap: src.metalnessMap || null,
      aoMap: src.aoMap || null,
      aoMapIntensity: src.aoMapIntensity ?? 1.0,
      emissive: src.emissive ? src.emissive.clone() : new THREE.Color(0x000000),
      emissiveMap: src.emissiveMap || null,
      emissiveIntensity: src.emissiveIntensity ?? 1.0,
      roughness: src.roughness ?? 0.85,
      metalness: src.metalness ?? 0.0,
      side: src.side,
      transparent: src.transparent,
      opacity: src.opacity,
      alphaTest: src.alphaTest,
      vertexColors: src.vertexColors,
    });
    this._ownedMaterials.push(dst);
    return dst;
  }

  _configureFurMaterial(mat) {
    mat.roughness = Math.max(mat.roughness ?? 0.84, 0.82);
    mat.metalness = 0.0;
    mat.envMapIntensity = 0.42;
    mat.sheen = 0.28;
    mat.sheenRoughness = 0.72;
    if (mat.sheenColor && mat.sheenColor.setHex) {
      mat.sheenColor.setHex(0xf6efe6);
    } else {
      mat.sheenColor = new THREE.Color(0xf6efe6);
    }

    const uniforms = this.uniforms;
    const prevCompile = mat.onBeforeCompile;

    mat.customProgramCacheKey = () => 'gangzi-cat-living-rig-v3-spine-eyes-breath';

    mat.onBeforeCompile = (shader, renderer) => {
      if (typeof prevCompile === 'function') {
        prevCompile(shader, renderer);
      }

      for (const key of Object.keys(uniforms)) {
        shader.uniforms[key] = uniforms[key];
      }

      // ---------- 顶点着色器：耳部形变 + GPU 柔性脊柱/肩胛滑移/后臀起伏 + 胸腹呼吸 ----------
      const vertexUniformDecls = /* glsl */ `
        uniform float uTime;
        uniform float uWindFold;
        uniform float uWindFlutter;
        uniform float uEarTwitchL;
        uniform float uEarTwitchR;
        uniform float uEarSteer;
        uniform float uEarPerky;
        uniform float uEarStrideBob;
        uniform vec3 uEarPivotL;
        uniform vec3 uEarPivotR;
        uniform float uBreath;
        uniform float uShoulderL;
        uniform float uShoulderR;
        uniform float uSpineLatWave;
        uniform float uSpineArch;
        uniform float uHaunchL;
        uniform float uHaunchR;
        varying vec3 vGangziBindPos;

        vec3 gangziRotateEar(vec3 v, float rx, float ry, float rz) {
          float cx = cos(rx);
          float sx = sin(rx);
          v = vec3(v.x, v.y * cx - v.z * sx, v.y * sx + v.z * cx);

          float cz = cos(rz);
          float sz = sin(rz);
          v = vec3(v.x * cz - v.y * sz, v.x * sz + v.y * cz, v.z);

          float cy = cos(ry);
          float sy = sin(ry);
          v = vec3(v.x * cy + v.z * sy, v.y, -v.x * sy + v.z * cy);
          return v;
        }

        void gangziComputeEarDeform(vec3 bindPos, out float weight, out vec3 pivot, out vec3 angles) {
          float earYMask = smoothstep(0.955, 1.005, bindPos.y);
          float earZMask = smoothstep(0.18, 0.23, bindPos.z) * (1.0 - smoothstep(0.50, 0.56, bindPos.z));
          float leftMask = earYMask * earZMask * smoothstep(0.042, 0.072, bindPos.x);
          float rightMask = earYMask * earZMask * smoothstep(-0.042, -0.072, bindPos.x);

          float isLeft = step(0.0, bindPos.x);
          float side = isLeft > 0.5 ? 1.0 : -1.0;
          pivot = isLeft > 0.5 ? uEarPivotL : uEarPivotR;
          float rawMask = isLeft > 0.5 ? leftMask : rightMask;

          float distFromPivot = length(bindPos - pivot);
          float radialGuard = 1.0 - smoothstep(0.24, 0.34, distFromPivot);
          weight = rawMask * radialGuard;

          float tipFactor = smoothstep(0.96, 1.08, bindPos.y);
          float twitch = isLeft > 0.5 ? uEarTwitchL : uEarTwitchR;
          float innerTurn = max(0.0, uEarSteer * side);
          float flutter = sin(uTime * 29.0 + side * 1.65 + bindPos.y * 14.0) * 0.055 * uWindFlutter * (0.35 + 0.65 * tipFactor);

          float rx = -0.44 * uWindFold
                     - 0.24 * twitch
                     - 0.14 * innerTurn
                     + 0.20 * uEarPerky
                     + uEarStrideBob * (0.45 + 0.55 * tipFactor)
                     + flutter * 0.7;

          float splay = 0.56 * uWindFold
                        + 0.28 * twitch
                        + 0.22 * innerTurn
                        - 0.24 * uEarPerky
                        + uEarStrideBob * 0.40 * tipFactor
                        + flutter;
          float rz = -side * splay;

          float ry = side * (0.22 * uWindFold + 0.34 * twitch + 0.28 * innerTurn - 0.14 * uEarPerky);
          angles = vec3(rx, ry, rz) * weight;
        }

        // v3: 纯 Bind 空间 GPU 柔性脊柱、肩胛滑移与后臀肌肉起伏（严守 NeckBone / 四肢根 / TailBone0 零撕裂保护）
        vec3 gangziEvalSpineDisp(vec3 p) {
          if (p.z < -0.465 || p.z > 0.42 || p.y < 0.22 || p.y > 0.77) {
            return vec3(0.0);
          }

          vec3 disp = vec3(0.0);

          // 关节保护罩（0 = 锁死保护，1 = 自由形变）
          float dNeck = length((p - vec3(0.0, 0.656, 0.165)) * vec3(1.4, 1.0, 1.2));
          float neckGuard = smoothstep(0.045, 0.105, dNeck);

          float dFrontSock = length(vec3(abs(p.x) - 0.090, p.y - 0.360, p.z - 0.250));
          float frontSockGuard = smoothstep(0.055, 0.135, dFrontSock);

          float dHindSock = length(vec3(abs(p.x) - 0.138, p.y - 0.380, p.z + 0.332));
          float hindSockGuard = smoothstep(0.065, 0.150, dHindSock);

          float jointGuard = neckGuard * frontSockGuard * hindSockGuard;

          // 1. 左右肩胛骨交替滑动顶起 (Scapula Piston)
          float scapZ = smoothstep(0.06, 0.16, p.z) * (1.0 - smoothstep(0.29, 0.38, p.z));
          float scapY = smoothstep(0.42, 0.54, p.y) * (1.0 - smoothstep(0.70, 0.77, p.y));
          float scapMaskL = scapZ * scapY * smoothstep(0.015, 0.070,  p.x) * neckGuard;
          float scapMaskR = scapZ * scapY * smoothstep(0.015, 0.070, -p.x) * neckGuard;

          float scapLift = scapMaskL * uShoulderL + scapMaskR * uShoulderR;
          float scapDiff = scapMaskL * uShoulderL - scapMaskR * uShoulderR;
          disp.y += scapLift * 0.022;
          disp.z += scapLift * 0.008;
          disp.x += scapDiff * 0.004;

          // 2. 胸盆反相 S 型侧摆 (Spine S-Wave)
          float torsoY = smoothstep(0.22, 0.29, p.y) * (1.0 - smoothstep(0.72, 0.77, p.y));
          float torsoZ = smoothstep(-0.455, -0.35, p.z) * (1.0 - smoothstep(0.28, 0.41, p.z));
          float sPhase = clamp((p.z + 0.04) / 0.38, -1.0, 1.0);
          float sWave = sin(sPhase * 3.14159265);
          float latMask = torsoY * torsoZ * jointGuard;
          disp.x += sWave * uSpineLatWave * 0.018 * latMask;
          disp.y += sWave * uSpineLatWave * p.x * 0.036 * latMask;

          // 3. 脊柱柔顺弓背 / 舒展 (Spine Arch)
          float uArch = clamp((p.z + 0.05) / 0.25, -1.0, 1.0);
          float archBell = 0.5 * (1.0 + cos(uArch * 3.14159265));
          float archYWeight = mix(0.55, 1.0, smoothstep(0.28, 0.62, p.y));
          float archMask = archBell * torsoY * jointGuard;
          disp.y += uSpineArch * 0.035 * archMask * archYWeight;
          disp.z += -sin(uArch * 3.14159265) * uSpineArch * 0.010 * torsoY * jointGuard;

          // 4. 后臀肌肉推进起伏 (Haunch Drive, 严守 z > -0.455 不挤压圆润屁股与尾根)
          float haunchZ = smoothstep(-0.455, -0.365, p.z) * (1.0 - smoothstep(-0.24, -0.14, p.z));
          float haunchY = smoothstep(0.40, 0.50, p.y) * (1.0 - smoothstep(0.68, 0.76, p.y));
          float haunchMaskL = haunchZ * haunchY * smoothstep(0.015, 0.080,  p.x);
          float haunchMaskR = haunchZ * haunchY * smoothstep(0.015, 0.080, -p.x);
          float haunchLift = haunchMaskL * uHaunchL + haunchMaskR * uHaunchR;
          float haunchDiff = haunchMaskL * uHaunchL - haunchMaskR * uHaunchR;
          disp.y += haunchLift *  0.017;
          disp.z += haunchLift * -0.006;
          disp.x += haunchDiff *  0.005;

          return disp;
        }
      `;

      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        `#include <common>\n${vertexUniformDecls}`
      );

      shader.vertexShader = shader.vertexShader.replace(
        '#include <beginnormal_vertex>',
        /* glsl */ `
        #include <beginnormal_vertex>
        vGangziBindPos = position;
        vec3 gangziSpineDisp = gangziEvalSpineDisp(position);
        if (dot(gangziSpineDisp, gangziSpineDisp) > 1e-10) {
          const float gEps = 0.008;
          vec3 gDX = (gangziEvalSpineDisp(position + vec3(gEps, 0.0, 0.0)) - gangziSpineDisp) / gEps;
          vec3 gDY = (gangziEvalSpineDisp(position + vec3(0.0, gEps, 0.0)) - gangziSpineDisp) / gEps;
          vec3 gDZ = (gangziEvalSpineDisp(position + vec3(0.0, 0.0, gEps)) - gangziSpineDisp) / gEps;
          objectNormal = normalize(objectNormal - vec3(
            dot(gDX, objectNormal),
            dot(gDY, objectNormal),
            dot(gDZ, objectNormal)
          ));
        }
        {
          float gEarW;
          vec3 gEarPivot;
          vec3 gEarAngles;
          gangziComputeEarDeform(position, gEarW, gEarPivot, gEarAngles);
          if (gEarW > 0.0001) {
            objectNormal = normalize(gangziRotateEar(objectNormal, gEarAngles.x, gEarAngles.y, gEarAngles.z));
          }
        }
        `
      );

      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        transformed += gangziSpineDisp;
        {
          float gEarW;
          vec3 gEarPivot;
          vec3 gEarAngles;
          gangziComputeEarDeform(position, gEarW, gEarPivot, gEarAngles);
          if (gEarW > 0.0001) {
            vec3 rel = transformed - gEarPivot;
            transformed = gEarPivot + gangziRotateEar(rel, gEarAngles.x, gEarAngles.y, gEarAngles.z);
          }

          // 清晰可见的胸腹 + 肩背呼吸起伏
          float breathY = smoothstep(0.24, 0.38, position.y) * (1.0 - smoothstep(0.64, 0.74, position.y));
          float breathZ = smoothstep(-0.22, -0.04, position.z) * (1.0 - smoothstep(0.24, 0.36, position.z));
          float breathMask = breathY * breathZ;
          if (breathMask > 0.0001) {
            vec3 chestCenter = vec3(0.0, 0.48, 0.08);
            vec3 radial = position - chestCenter;
            float rLen = length(radial.xy);
            vec2 expandXY = rLen > 0.001 ? (radial.xy / rLen) : vec2(0.0, 1.0);
            float breathOffset = uBreath * 0.022 * breathMask;
            transformed.x += expandXY.x * breathOffset * 1.18;
            transformed.y += expandXY.y * breathOffset * 0.85 + uBreath * 0.0085 * breathMask;
            transformed.z += max(0.0, radial.z) * uBreath * 0.048 * breathMask;
          }
        }
        `
      );

      // ---------- 片元着色器：3D Bind 空间无接缝活猫眼 ----------
      const fragUniformDecls = /* glsl */ `
        uniform float uTime;
        uniform vec3 uEyeCenterL;
        uniform vec3 uEyeCenterR;
        uniform vec2 uEyeGaze;
        uniform float uPupilDilation;
        uniform float uBlink;
        uniform float uSquint;
        uniform float uHappyArc;
        varying vec3 vGangziBindPos;

        vec4 gangziEvalEye(vec3 bindPos, vec3 eyeCenter, float sideSign) {
          if (bindPos.z < 0.485 || bindPos.y < 0.79 || bindPos.y > 0.92) {
            return vec4(0.0);
          }
          vec3 d = bindPos - eyeCenter;
          vec3 axisX = normalize(vec3(0.927, 0.0, -0.375 * sideSign));
          vec3 axisY = vec3(0.0, 1.0, 0.0);
          vec3 axisZ = normalize(vec3(0.375 * sideSign, 0.0, 0.927));

          if (dot(d, axisZ) < -0.028) return vec4(0.0);

          float ex = dot(d, axisX) / 0.0395;
          float ey = dot(d, axisY) / 0.0415;
          float r = length(vec2(ex, ey));
          if (r >= 1.0) return vec4(0.0);

          float eyeMask = 1.0 - smoothstep(0.76, 0.99, r);
          vec2 gazeShift = vec2(uEyeGaze.x * 0.34, uEyeGaze.y * 0.28);
          vec2 p = vec2(ex, ey) - gazeShift;
          float pr = length(p);

          float angle = atan(p.y, p.x);
          float fibers = 0.5 + 0.5 * sin(angle * 24.0 + sin(angle * 7.0) * 1.4);
          vec3 irisInner = vec3(0.76, 0.56, 0.19);
          vec3 irisMid   = vec3(0.56, 0.39, 0.12);
          vec3 irisOuter = vec3(0.19, 0.13, 0.05);
          vec3 col = mix(irisInner, irisMid, smoothstep(0.28, 0.72, pr));
          col *= (0.90 + 0.16 * fibers);
          col = mix(col, irisOuter, smoothstep(0.66, 0.96, pr));
          col *= mix(0.62, 1.0, smoothstep(0.78, 0.18, ey));

          float dil = clamp(uPupilDilation, 0.12, 0.98);
          float pupilRx = mix(0.14, 0.62, dil);
          float pupilRy = mix(0.58, 0.65, dil);
          float pupilD = length(vec2(p.x / pupilRx, p.y / pupilRy));
          float pupilMask = 1.0 - smoothstep(0.84, 1.02, pupilD);
          col = mix(col, vec3(0.012, 0.013, 0.018), pupilMask);

          vec2 glint1Pos = vec2(0.24, 0.30) + gazeShift * 0.22;
          float g1 = 1.0 - smoothstep(0.07, 0.21, length(vec2(ex, ey) - glint1Pos));
          vec2 glint2Pos = vec2(-0.20, -0.26) + gazeShift * 0.15;
          float g2 = (1.0 - smoothstep(0.04, 0.12, length(vec2(ex, ey) - glint2Pos))) * 0.55;
          col += vec3(1.0, 0.99, 0.96) * (g1 * 0.92 + g2);

          float upperDrop = clamp(max(uBlink * 1.92, uSquint * 0.85), 0.0, 2.0);
          float upperLine = 0.96 - upperDrop - ex * ex * 0.14;
          float upperLidMask = smoothstep(upperLine - 0.09, upperLine + 0.05, ey);

          float lowerRise = uSquint * 0.34 + uHappyArc * (0.68 - ex * ex * 0.42);
          float lowerLine = -0.96 + lowerRise;
          float lowerLidMask = 1.0 - smoothstep(lowerLine - 0.05, lowerLine + 0.09, ey);

          float lidMask = clamp(max(upperLidMask, lowerLidMask), 0.0, 1.0);
          vec3 lidFurCol = mix(vec3(0.32, 0.26, 0.21), vec3(0.42, 0.36, 0.30), smoothstep(-0.6, 0.6, ey));
          float lashEdge = smoothstep(0.18, 0.0, abs(ey - upperLine)) * step(0.04, upperDrop)
                         + smoothstep(0.15, 0.0, abs(ey - lowerLine)) * step(0.08, lowerRise);
          lidFurCol = mix(lidFurCol, vec3(0.08, 0.06, 0.05), clamp(lashEdge * 0.78, 0.0, 0.85));

          col = mix(col, lidFurCol, lidMask);
          return vec4(col, eyeMask);
        }
      `;

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <common>',
        `#include <common>\n${fragUniformDecls}`
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        /* glsl */ `
        #include <map_fragment>
        float gangziLuma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        float gangziDarkGuard = smoothstep(0.035, 0.22, gangziLuma);
        diffuseColor.rgb = pow(max(diffuseColor.rgb, vec3(0.0001)), vec3(1.12));

        vec4 gEyeL = gangziEvalEye(vGangziBindPos, uEyeCenterL, 1.0);
        vec4 gEyeR = gangziEvalEye(vGangziBindPos, uEyeCenterR, -1.0);
        float gEyeAlpha = clamp(max(gEyeL.a, gEyeR.a), 0.0, 1.0);
        if (gEyeAlpha > 0.001) {
          vec3 gEyeCol = gEyeL.a >= gEyeR.a ? gEyeL.rgb : gEyeR.rgb;
          diffuseColor.rgb = mix(diffuseColor.rgb, gEyeCol, gEyeAlpha);
          gangziDarkGuard *= (1.0 - gEyeAlpha * 0.85);
        }
        `
      );

      if (shader.fragmentShader.includes('#include <lights_physical_fragment>')) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <lights_physical_fragment>',
          /* glsl */ `
          #include <lights_physical_fragment>
          #ifdef USE_SHEEN
            material.sheenColor *= gangziDarkGuard;
          #endif
          `
        );
      }
    };

    mat.needsUpdate = true;
  }

  _resolveHeadAndNeck() {
    this.neckBone = this.catModel.getObjectByName('NeckBone') || null;
    let head = this.catModel.getObjectByName(this._headGroupName);
    if (!head) {
      this.catModel.traverse((node) => {
        if (!head && /HeadGroup|Head/i.test(node.name || '')) {
          head = node;
        }
      });
    }

    if (head) {
      this.headGroup = head;
      this._rigGroup = new THREE.Group();
      this._rigGroup.name = 'CatLivingRigAttachments';
      this.headGroup.add(this._rigGroup);
    } else {
      this.headGroup = new THREE.Group();
      this.headGroup.name = 'CatLivingRigFallbackHead';
      this.headGroup.position.copy(DEFAULT_HEAD_WORLD_POS);
      this.catModel.add(this.headGroup);
      this._rigGroup = this.headGroup;
    }
  }

  _buildCorneas() {
    const corneaRadius = (this._eyeCfg.radius || 0.041) + 0.002;
    const corneaGeo = new THREE.SphereGeometry(
      corneaRadius,
      20,
      14,
      0,
      Math.PI,
      0,
      Math.PI
    );
    this._ownedGeometries.push(corneaGeo);

    const corneaMat = new THREE.MeshPhysicalMaterial({
      name: 'GangziCorneaMat',
      color: new THREE.Color(0xffffff),
      transparent: true,
      opacity: 0.12,
      roughness: 0.02,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      ior: 1.45,
      reflectivity: 1.0,
      envMapIntensity: 1.85,
      depthWrite: false,
    });
    this._ownedMaterials.push(corneaMat);

    const makeCornea = (bindCenter, sideSign, name) => {
      const mesh = new THREE.Mesh(corneaGeo, corneaMat);
      mesh.name = name;
      mesh.position.set(
        bindCenter.x - DEFAULT_HEAD_WORLD_POS.x,
        bindCenter.y - DEFAULT_HEAD_WORLD_POS.y,
        bindCenter.z - DEFAULT_HEAD_WORLD_POS.z
      );
      mesh.rotation.y = sideSign * 0.22;
      mesh.renderOrder = 2;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      this._rigGroup.add(mesh);
      return mesh;
    };

    this._corneaL = makeCornea(BIND_EYE_CENTER_L, 1, 'CorneaDomeL');
    this._corneaR = makeCornea(BIND_EYE_CENTER_R, -1, 'CorneaDomeR');
  }

  _buildWhiskers() {
    const whiskerMat = new THREE.MeshStandardMaterial({
      name: 'GangziWhiskerMat',
      color: new THREE.Color(0xffffff),
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      roughness: 0.35,
      metalness: 0.0,
      depthWrite: false,
    });
    this._ownedMaterials.push(whiskerMat);

    const specs = [
      { y0: 0.016, z0: 0.008, len: 0.155, lift: 0.016, droop: -0.008, sweep: -0.024 },
      { y0: 0.002, z0: 0.012, len: 0.172, lift: 0.006, droop: -0.020, sweep: -0.032 },
      { y0: -0.012, z0: 0.006, len: 0.148, lift: -0.004, droop: -0.032, sweep: -0.028 },
    ];

    const buildSide = (sideSign, name) => {
      const group = new THREE.Group();
      group.name = name;
      group.position.set(sideSign * 0.068, 0.004, 0.286);

      for (const s of specs) {
        const pts = [
          new THREE.Vector3(0, s.y0, s.z0),
          new THREE.Vector3(sideSign * s.len * 0.36, s.y0 + s.lift, s.z0 + s.sweep * 0.25),
          new THREE.Vector3(sideSign * s.len * 0.72, s.y0 + s.droop * 0.55, s.z0 + s.sweep * 0.65),
          new THREE.Vector3(sideSign * s.len, s.y0 + s.droop, s.z0 + s.sweep),
        ];
        const geo = createTaperedWhiskerGeometry(pts, 0.0017, 0.00022, 10, 5);
        this._ownedGeometries.push(geo);

        const mesh = new THREE.Mesh(geo, whiskerMat);
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        mesh.renderOrder = 3;
        group.add(mesh);
      }

      this._rigGroup.add(group);
      return group;
    };

    this._whiskerGroupL = buildSide(1, 'WhiskersL');
    this._whiskerGroupR = buildSide(-1, 'WhiskersR');
  }
}
