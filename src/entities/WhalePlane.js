import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { resolveVehicleCollisions } from './vehiclePhysics.js';

const WHALE_PLANE_GLB_URL = '/models/whale-plane.glb';
let _whaleTemplatePromise = null;

function loadWhalePlaneTemplate() {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (!_whaleTemplatePromise) {
    const loader = new GLTFLoader();
    _whaleTemplatePromise = new Promise((resolve, reject) => {
      loader.load(
        WHALE_PLANE_GLB_URL,
        (gltf) => resolve(gltf.scene),
        undefined,
        (err) => {
          console.error('[WhalePlane] 加载鲸鱼飞机 GLB 模型失败:', err);
          _whaleTemplatePromise = null;
          reject(err);
        },
      );
    });
  }
  return _whaleTemplatePromise;
}

const hasKey = (keys, ...names) => {
  if (!keys) return false;
  if (keys instanceof Set) return names.some((n) => keys.has(n));
  return names.some((n) => Boolean(keys[n]));
};

const CAT_BONE_DEFAULTS = {
  frontUpperToLower: new THREE.Vector3(0, -0.170, -0.005),
  frontLowerToPaw: new THREE.Vector3(0, -0.154, 0.033),
  hindUpperToLower: new THREE.Vector3(0, -0.190, -0.030),
  hindLowerToPaw: new THREE.Vector3(0, -0.154, 0.085),
};

// 坐进开放式机舱时尾巴顺着座椅侧后方自然轻翘，避免穿入真皮靠背
const TAIL_PILOT_LIFT = [1.28, 0.52, 0.28, 0.12];
const TAIL_PILOT_YAW = [0.58, 0.38, 0.22, 0.10];

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function dampFactor(rate, dt) {
  return 1 - Math.exp(-rate * dt);
}

function normalizeAngle(rad) {
  let a = (rad + Math.PI) % (2 * Math.PI);
  if (a < 0) a += 2 * Math.PI;
  return a - Math.PI;
}

function captureRestTransform(node) {
  if (!node || !node.rotation || !node.position) return null;
  return {
    rx: node.rotation.x,
    ry: node.rotation.y,
    rz: node.rotation.z,
    order: node.rotation.order || 'XYZ',
    qx: node.quaternion ? node.quaternion.x : 0,
    qy: node.quaternion ? node.quaternion.y : 0,
    qz: node.quaternion ? node.quaternion.z : 0,
    qw: node.quaternion ? node.quaternion.w : 1,
    px: node.position.x,
    py: node.position.y,
    pz: node.position.z,
    sx: node.scale ? node.scale.x : 1,
    sy: node.scale ? node.scale.y : 1,
    sz: node.scale ? node.scale.z : 1,
  };
}

function createSoapBubbleMaterial(hueOffset = 0) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    uniforms: {
      uOpacity: { value: 0.0 },
      uHueOffset: { value: hueOffset },
      uTime: { value: 0.0 },
    },
    vertexShader: `
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      uniform float uHueOffset;
      uniform float uTime;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
        float fresnel = pow(1.0 - ndotv, 2.15);

        // 柔和薄膜干涉彩虹色（青蓝 / 樱花粉 / 薰衣草紫 / 薄荷绿）
        float phase = fresnel * 1.25 + uHueOffset + uTime * 0.22 + N.y * 0.25;
        vec3 irid = 0.56 + 0.44 * cos(6.28318 * (phase + vec3(0.0, 0.33, 0.67)));
        vec3 bubbleTint = mix(vec3(0.86, 0.96, 1.0), irid, 0.78);

        // 顶部主高光点 + 底部柔和反光
        vec3 L1 = normalize(vec3(0.42, 0.85, 0.52));
        vec3 H1 = normalize(L1 + V);
        float spec1 = pow(max(dot(N, H1), 0.0), 58.0) * 1.65;

        vec3 L2 = normalize(vec3(-0.55, -0.35, -0.45));
        vec3 H2 = normalize(L2 + V);
        float spec2 = pow(max(dot(N, H2), 0.0), 18.0) * 0.45;

        vec3 col = bubbleTint * (0.85 + 0.35 * fresnel) + vec3(1.0) * (spec1 + spec2);
        float alpha = clamp(0.06 + fresnel * 0.76 + spec1 * 0.85, 0.0, 0.94) * uOpacity;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export class WhalePlane {
  constructor(
    scene,
    {
      position = new THREE.Vector3(5.6, 0, 2.4),
      rotationY = -Math.PI * 0.22,
      castShadow = true,
    } = {},
  ) {
    this._scene = scene;
    this._castShadow = Boolean(castShadow);
    this._homePosition = position.clone();
    this._homeRotationY = rotationY;

    this.group = new THREE.Group();
    this.group.position.copy(position);
    this.group.rotation.y = rotationY;

    // 贴地阴影与停机光环（始终贴紧地面，不随起飞漂浮）
    this._shadowGroup = new THREE.Group();
    this.group.add(this._shadowGroup);

    // 机身主体组（控制悬停起伏、俯仰、滚转侧倾）
    this.bodyGroup = new THREE.Group();
    this.group.add(this.bodyGroup);

    this._modelRoot = new THREE.Group();
    this.bodyGroup.add(this._modelRoot);

    // 驾驶舱刚子坐姿锚点（模型加载后会按 Pilot_Seat_Base 精确标定）
    this.seatAnchor = new THREE.Group();
    this.seatAnchor.position.set(0, 1.32, -0.20);
    this.bodyGroup.add(this.seatAnchor);

    // 方向盘左右手握持 IK 锚点 & 机舱脚踏 IK 锚点（模型加载后会精确绑定到方向盘与机舱地板）
    this.leftGripAnchor = new THREE.Object3D();
    this.leftGripAnchor.position.set(0.17, 1.88, 0.20);
    this.bodyGroup.add(this.leftGripAnchor);

    this.rightGripAnchor = new THREE.Object3D();
    this.rightGripAnchor.position.set(-0.17, 1.88, 0.20);
    this.bodyGroup.add(this.rightGripAnchor);

    this.leftFootAnchor = new THREE.Object3D();
    this.leftFootAnchor.position.set(0.14, 1.44, 0.06);
    this.bodyGroup.add(this.leftFootAnchor);

    this.rightFootAnchor = new THREE.Object3D();
    this.rightFootAnchor.position.set(-0.14, 1.44, 0.06);
    this.bodyGroup.add(this.rightFootAnchor);

    this.foodMountGroup = new THREE.Group();
    this.foodMountGroup.position.set(0, 1.78, -0.78);
    this.bodyGroup.add(this.foodMountGroup);

    // 尾部喷口锚点（模型加载后会精确对齐到 Rear_Thruster_RainbowCore）
    this._thrusterAnchor = new THREE.Group();
    this._thrusterAnchor.position.set(0, 0.95, -1.78);
    this.bodyGroup.add(this._thrusterAnchor);

    this.steerAngle = 0;
    this.spec = {
      id: 'whale_plane',
      name: '梦幻鲸鱼飞机',
      category: 'aircraft',
      maxNormalSpeed: 30,
      maxSprintSpeed: 52,
      accel: 28,
      maxAltitude: 115,
      climbSpeed: 16.0,
      descendSpeed: 15.0,
      colR: 1.85,
      W: 4.4,
      catScale: 0.60,
      catReclinePitch: -1.02,
    };

    this._speed = 0;
    this._vy = 0;
    this._y = position?.y ?? 0;
    this._altitude = 0;
    this._isFlying = false;
    this._wasAirborne = false;
    this._bumpCooldown = 0;
    this._throttle = 0;
    this._wasBoosting = false;
    this._nightMode = false;
    this._hornTimer = 0;
    this._joyTimer = 0;
    this._elapsed = 0;
    this._tailTime = 0;
    this._pitch = 0;
    this._roll = 0;
    this._bobY = 0;
    this._savedCatScale = null;

    // 刚子 14 骨驾驶员 IK 与次级动画状态
    this._cachedCatModel = null;
    this._catBones = null;
    this._catRestTransforms = null;
    this._smoothTorsoPitch = 0;
    this._smoothTorsoRoll = 0;
    this._smoothHeadYaw = 0;
    this._smoothHeadPitch = 0;
    this._smoothHeadRoll = 0;
    this._steeringWheelSpinGroup = null;
    this._steeringWheelSpinSign = 1;

    this._ikScratch = {
      targetWorld: new THREE.Vector3(),
      targetLocal: new THREE.Vector3(),
      dVec: new THREE.Vector3(),
      v1: new THREE.Vector3(),
      v2: new THREE.Vector3(),
      v2Rot: new THREE.Vector3(),
      pLocal: new THREE.Vector3(),
      e1Local: new THREE.Vector3(),
      e2Local: new THREE.Vector3(),
      e3Local: new THREE.Vector3(),
      e1Target: new THREE.Vector3(),
      e2Target: new THREE.Vector3(),
      e3Target: new THREE.Vector3(),
      fallback: new THREE.Vector3(),
      matLocal: new THREE.Matrix4(),
      matTarget: new THREE.Matrix4(),
      matUpper: new THREE.Matrix4(),
      euler: new THREE.Euler(0, 0, 0, 'XYZ'),
      // 在 -1.02 rad 后仰躯干局部系下精确对应机身纯垂直向下向量 (0, -1, 0)，确保肩-肘-爪处于垂直面内、俯视零折角彻底消除螳螂手
      frontPoleL: new THREE.Vector3(0, -0.5234, -0.8521).normalize(),
      frontPoleR: new THREE.Vector3(0, -0.5234, -0.8521).normalize(),
      hindPoleL: new THREE.Vector3(0.22, 0.48, 0.85).normalize(),
      hindPoleR: new THREE.Vector3(-0.22, 0.48, 0.85).normalize(),
      pawOffsetFront: CAT_BONE_DEFAULTS.frontLowerToPaw.clone(),
      pawOffsetHind: CAT_BONE_DEFAULTS.hindLowerToPaw.clone(),
    };

    // 动画节点引用
    this._fanPivots = [];
    this._sparkles = [];
    this._plumeNode = null;
    this._plumeBaseScale = new THREE.Vector3(1, 1, 1);
    this._thrusterGlowMats = [];
    this._cockpitGlowMats = [];
    this._contactShadowMat = null;
    this._parkRingOuter = null;
    this._parkRingInner = null;
    this._disposables = { geos: [], mats: [] };

    // 世界空间虹彩肥皂泡对象池
    this._bubblePool = [];
    this._bubbleCursor = 0;
    this._bubbleSpawnAccum = 0;
    this._tmpNozzleWorld = new THREE.Vector3();
    this._tmpBackDir = new THREE.Vector3();
    this._tmpRightDir = new THREE.Vector3();
    this._tmpUpDir = new THREE.Vector3();
    this._tmpQuat = new THREE.Quaternion();

    this._buildGroundShadowAndRing();
    this._initBubblePool();
    this._attachWhaleModel();

    if (scene) scene.add(this.group);
  }

  _trackGeo(g) {
    this._disposables.geos.push(g);
    return g;
  }

  _trackMat(m) {
    this._disposables.mats.push(m);
    return m;
  }

  _ensureCatBonesCached(catModel) {
    if (!catModel) return null;
    if (this._cachedCatModel === catModel && this._catBones) return this._catBones;

    const find = (name) =>
      typeof catModel.getObjectByName === 'function' ? catModel.getObjectByName(name) || null : null;

    const bones = {
      FrontUpperL: find('FrontUpperL'),
      FrontUpperR: find('FrontUpperR'),
      FrontLowerL: find('FrontLowerL'),
      FrontLowerR: find('FrontLowerR'),
      HindUpperL: find('HindUpperL'),
      HindUpperR: find('HindUpperR'),
      HindLowerL: find('HindLowerL'),
      HindLowerR: find('HindLowerR'),
      TailBone0: find('TailBone0'),
      TailBone1: find('TailBone1'),
      TailBone2: find('TailBone2'),
      TailBone3: find('TailBone3'),
      TorsoGroup: find('TorsoGroup'),
      NeckBone: find('NeckBone'),
      HeadGroup: find('HeadGroup'),
    };
    const rest = {};
    for (const [k, n] of Object.entries(bones)) {
      rest[k] = captureRestTransform(n);
    }

    this._cachedCatModel = catModel;
    this._catBones = bones;
    this._catRestTransforms = rest;
    return bones;
  }

  _restoreCatRestPose() {
    if (!this._catBones || !this._catRestTransforms) return;
    for (const [k, node] of Object.entries(this._catBones)) {
      const rest = this._catRestTransforms[k];
      if (!node || !rest) continue;
      if (node.position) node.position.set(rest.px, rest.py, rest.pz);
      if (node.rotation) {
        node.rotation.order = rest.order;
        node.rotation.set(rest.rx, rest.ry, rest.rz);
      }
      if (node.quaternion) node.quaternion.set(rest.qx, rest.qy, rest.qz, rest.qw);
      if (node.scale) node.scale.set(rest.sx, rest.sy, rest.sz);
    }
  }

  _solveTwoBoneIK(upperBone, lowerBone, targetWorld, defaultUpperToLower, pawLocalOffset, poleDir, bendSign = -1) {
    if (!upperBone || !lowerBone) return;
    const s = this._ikScratch;

    s.targetLocal.copy(targetWorld);
    if (upperBone.parent && typeof upperBone.parent.worldToLocal === 'function') {
      upperBone.parent.worldToLocal(s.targetLocal);
    }

    s.v1.copy(lowerBone.position);
    if (s.v1.lengthSq() < 1e-8) s.v1.copy(defaultUpperToLower);
    s.v2.copy(pawLocalOffset);

    const L1 = s.v1.length();
    const L2 = s.v2.length();
    if (L1 < 1e-6 || L2 < 1e-6) return;

    s.dVec.subVectors(s.targetLocal, upperBone.position);
    const rawDist = s.dVec.length();
    if (rawDist < 1e-6) return;

    const clampedDist = clamp(rawDist, Math.abs(L1 - L2) + 1e-4, L1 + L2 - 1e-4);
    const cosPhi = clamp((clampedDist * clampedDist - L1 * L1 - L2 * L2) / (2 * L1 * L2), -1, 1);
    const phi = bendSign * Math.acos(cosPhi);

    const alpha1 = Math.atan2(s.v1.z, s.v1.y);
    const alpha2 = Math.atan2(s.v2.z, s.v2.y);
    const beta = normalizeAngle(alpha1 + phi - alpha2);

    lowerBone.rotation.order = 'XYZ';
    lowerBone.rotation.set(beta, 0, 0);

    const cb = Math.cos(beta);
    const sb = Math.sin(beta);
    s.v2Rot.set(s.v2.x, s.v2.y * cb - s.v2.z * sb, s.v2.y * sb + s.v2.z * cb);
    s.pLocal.addVectors(s.v1, s.v2Rot);
    const pLen = s.pLocal.length();
    if (pLen < 1e-6) return;

    s.e1Local.copy(s.pLocal).multiplyScalar(1 / pLen);
    s.e2Local.copy(s.v1).addScaledVector(s.e1Local, -s.v1.dot(s.e1Local));
    if (s.e2Local.lengthSq() < 1e-10) {
      s.fallback.set(0, 0, -1);
      s.e2Local.copy(s.fallback).addScaledVector(s.e1Local, -s.fallback.dot(s.e1Local));
    }
    s.e2Local.normalize();
    s.e3Local.crossVectors(s.e1Local, s.e2Local).normalize();

    s.e1Target.copy(s.dVec).multiplyScalar(1 / rawDist);
    s.e2Target.copy(poleDir).addScaledVector(s.e1Target, -poleDir.dot(s.e1Target));
    if (s.e2Target.lengthSq() < 1e-10) {
      s.fallback.set(0, 0, -1);
      s.e2Target.copy(s.fallback).addScaledVector(s.e1Target, -s.fallback.dot(s.e1Target));
    }
    s.e2Target.normalize();
    s.e3Target.crossVectors(s.e1Target, s.e2Target).normalize();

    s.matLocal.makeBasis(s.e1Local, s.e2Local, s.e3Local).transpose();
    s.matTarget.makeBasis(s.e1Target, s.e2Target, s.e3Target);
    s.matUpper.multiplyMatrices(s.matTarget, s.matLocal);

    s.euler.setFromRotationMatrix(s.matUpper, 'XYZ');
    upperBone.rotation.order = 'XYZ';
    upperBone.rotation.set(s.euler.x, s.euler.y, s.euler.z);
  }

  _updateCatPilotAnimation(catModel, dt, speedRatio, climb, descend) {
    const bones = this._ensureCatBonesCached(catModel);
    const rest = this._catRestTransforms;
    if (!bones || !rest) return;

    const smoothRate = dt > 0 ? dampFactor(10, dt) : 1;
    const fastSmooth = dt > 0 ? dampFactor(14, dt) : 1;
    const energy = clamp(speedRatio + (this._isFlying ? 0.25 : 0), 0, 1);

    // 1. 躯干呼吸起伏 + 飞行压坡侧倾 + 爬升/俯冲俯仰
    const breathWave = Math.sin(this._elapsed * 2.4);
    const targetTorsoRoll = -this.steerAngle * (this._isFlying ? 0.22 : 0.12);
    const targetTorsoPitch =
      (climb ? -0.09 : descend ? 0.08 : 0) +
      breathWave * 0.014;

    this._smoothTorsoRoll = lerp(this._smoothTorsoRoll, targetTorsoRoll, smoothRate);
    this._smoothTorsoPitch = lerp(this._smoothTorsoPitch, targetTorsoPitch, smoothRate);

    if (bones.TorsoGroup && rest.TorsoGroup) {
      bones.TorsoGroup.position.set(
        rest.TorsoGroup.px,
        rest.TorsoGroup.py + breathWave * 0.005,
        rest.TorsoGroup.pz,
      );
      bones.TorsoGroup.rotation.x = rest.TorsoGroup.rx + this._smoothTorsoPitch;
      bones.TorsoGroup.rotation.y = rest.TorsoGroup.ry;
      bones.TorsoGroup.rotation.z = rest.TorsoGroup.rz + this._smoothTorsoRoll;
    }

    // 2. 头部灵动望向航向 + 补偿坐姿后仰角度，保证刚子平视前挡风玻璃外
    const joyRatio = clamp(this._joyTimer / 0.65, 0, 1);
    const joyWave = joyRatio > 0 ? Math.sin(this._elapsed * 22.0) * joyRatio : 0;
    const joyNod = joyRatio > 0 ? Math.sin(this._elapsed * 15.0) * 0.1 * joyRatio : 0;

    const idleLook = energy < 0.05 ? Math.sin(this._elapsed * 0.85) * 0.12 : 0;
    const targetHeadYaw = this.steerAngle * 0.68 + idleLook + joyWave * 0.22;
    // 借助新增的 NeckBone 颈骨与 HeadGroup 两段均分俯仰角，平视前方且后脑勺圆润无折痕
    const targetHeadPitch =
      -this.spec.catReclinePitch * 0.88 -
      this._smoothTorsoPitch * 0.55 +
      (climb ? -0.14 : descend ? 0.10 : 0) +
      joyNod;
    const targetHeadRoll = -this.steerAngle * 0.18 + joyWave * 0.16;

    this._smoothHeadYaw = lerp(this._smoothHeadYaw, targetHeadYaw, fastSmooth);
    this._smoothHeadPitch = lerp(this._smoothHeadPitch, targetHeadPitch, fastSmooth);
    this._smoothHeadRoll = lerp(this._smoothHeadRoll, targetHeadRoll, fastSmooth);

    if (bones.NeckBone && rest.NeckBone && bones.HeadGroup && rest.HeadGroup) {
      bones.NeckBone.rotation.x = rest.NeckBone.rx + this._smoothHeadPitch * 0.50;
      bones.NeckBone.rotation.y = rest.NeckBone.ry + this._smoothHeadYaw * 0.35;
      bones.NeckBone.rotation.z = rest.NeckBone.rz + this._smoothHeadRoll * 0.35;

      bones.HeadGroup.rotation.x = rest.HeadGroup.rx + this._smoothHeadPitch * 0.50;
      bones.HeadGroup.rotation.y = rest.HeadGroup.ry + this._smoothHeadYaw * 0.65;
      bones.HeadGroup.rotation.z = rest.HeadGroup.rz + this._smoothHeadRoll * 0.65;
    } else if (bones.HeadGroup && rest.HeadGroup) {
      bones.HeadGroup.rotation.x = rest.HeadGroup.rx + this._smoothHeadPitch;
      bones.HeadGroup.rotation.y = rest.HeadGroup.ry + this._smoothHeadYaw;
      bones.HeadGroup.rotation.z = rest.HeadGroup.rz + this._smoothHeadRoll;
    }

    // 刷新世界矩阵，使方向盘旋转后的左右握持点与机舱脚踏点世界坐标 100% 同步
    this.group.updateMatrixWorld(true);
    const s = this._ikScratch;

    // 3. 前爪 3D 双关节 IK：稳稳扶住鲸鱼飞机的圆形方向盘左右两侧，并随方向盘转动！
    if (bones.FrontUpperL && bones.FrontLowerL && this.leftGripAnchor) {
      this.leftGripAnchor.getWorldPosition(s.targetWorld);
      this._solveTwoBoneIK(
        bones.FrontUpperL,
        bones.FrontLowerL,
        s.targetWorld,
        CAT_BONE_DEFAULTS.frontUpperToLower,
        s.pawOffsetFront,
        s.frontPoleL,
        -1,
      );
    }
    if (bones.FrontUpperR && bones.FrontLowerR && this.rightGripAnchor) {
      this.rightGripAnchor.getWorldPosition(s.targetWorld);
      this._solveTwoBoneIK(
        bones.FrontUpperR,
        bones.FrontLowerR,
        s.targetWorld,
        CAT_BONE_DEFAULTS.frontUpperToLower,
        s.pawOffsetFront,
        s.frontPoleR,
        -1,
      );
    }

    // 4. 后爪 3D 双关节 IK：乖乖前伸蜷坐在机舱脚踏板上，不再站立穿模
    if (bones.HindUpperL && bones.HindLowerL && this.leftFootAnchor) {
      this.leftFootAnchor.getWorldPosition(s.targetWorld);
      this._solveTwoBoneIK(
        bones.HindUpperL,
        bones.HindLowerL,
        s.targetWorld,
        CAT_BONE_DEFAULTS.hindUpperToLower,
        s.pawOffsetHind,
        s.hindPoleL,
        1,
      );
    }
    if (bones.HindUpperR && bones.HindLowerR && this.rightFootAnchor) {
      this.rightFootAnchor.getWorldPosition(s.targetWorld);
      this._solveTwoBoneIK(
        bones.HindUpperR,
        bones.HindLowerR,
        s.targetWorld,
        CAT_BONE_DEFAULTS.hindUpperToLower,
        s.pawOffsetHind,
        s.hindPoleR,
        1,
      );
    }

    // 5. 4 节尾骨顺着座椅侧边自然轻摇，开心或飞行加速时摇得更欢快
    const tailFreq = lerp(3.0, 11.5, energy) + joyRatio * 5.0;
    this._tailTime += tailFreq * dt;
    const tailAmp = lerp(0.08, 0.22, energy) + joyRatio * 0.16;

    const tailBones = [
      ['TailBone0', bones.TailBone0],
      ['TailBone1', bones.TailBone1],
      ['TailBone2', bones.TailBone2],
      ['TailBone3', bones.TailBone3],
    ];
    for (let i = 0; i < tailBones.length; i++) {
      const [key, bone] = tailBones[i];
      const base = rest[key];
      if (!bone || !base) continue;
      const lag = i * 0.65;
      const segW = 0.6 + i * 0.22;
      const waveY = Math.sin(this._tailTime - lag) * tailAmp * segW;
      const waveX = Math.cos(this._tailTime * 0.85 - lag) * tailAmp * 0.18 * segW;
      bone.rotation.x = base.rx + TAIL_PILOT_LIFT[i] + waveX;
      bone.rotation.y = base.ry + TAIL_PILOT_YAW[i] + waveY - this.steerAngle * 0.12;
      bone.rotation.z = base.rz + waveY * 0.22;
    }
  }

  _initBubblePool() {
    if (!this._scene) return;
    const poolSize = 44;
    const sharedGeo = this._trackGeo(new THREE.SphereGeometry(1, 20, 16));
    this._bubbleGroup = new THREE.Group();
    this._bubbleGroup.name = 'WhalePlane_SoapBubblePool';
    this._scene.add(this._bubbleGroup);

    for (let i = 0; i < poolSize; i++) {
      const hueOffset = (i * 0.19) % 1.0;
      const mat = this._trackMat(createSoapBubbleMaterial(hueOffset));
      const mesh = new THREE.Mesh(sharedGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 6;
      this._bubbleGroup.add(mesh);

      this._bubblePool.push({
        mesh,
        mat,
        active: false,
        age: 0,
        life: 1.5,
        baseRadius: 0.16,
        vel: new THREE.Vector3(),
        wobblePhase: Math.random() * Math.PI * 2,
        wobbleFreq: 2.4 + Math.random() * 2.0,
        wobbleAmp: 0.35 + Math.random() * 0.45,
      });
    }
  }

  _spawnSoapBubble(thrustRatio = 0.2, burstBoost = 0) {
    if (!this._bubblePool.length) return;
    const b = this._bubblePool[this._bubbleCursor];
    this._bubbleCursor = (this._bubbleCursor + 1) % this._bubblePool.length;

    this.bodyGroup.updateMatrixWorld(true);
    this._thrusterAnchor.getWorldPosition(this._tmpNozzleWorld);
    this.bodyGroup.getWorldQuaternion(this._tmpQuat);

    this._tmpBackDir.set(0, 0, -1).applyQuaternion(this._tmpQuat).normalize();
    this._tmpRightDir.set(1, 0, 0).applyQuaternion(this._tmpQuat).normalize();
    this._tmpUpDir.set(0, 1, 0).applyQuaternion(this._tmpQuat).normalize();

    const angle = Math.random() * Math.PI * 2;
    const spreadR = 0.08 + Math.random() * (0.28 + burstBoost * 0.16);
    const sx = Math.cos(angle) * spreadR;
    const sy = Math.sin(angle) * spreadR;

    b.mesh.position
      .copy(this._tmpNozzleWorld)
      .addScaledVector(this._tmpBackDir, 0.12 + Math.random() * 0.18)
      .addScaledVector(this._tmpRightDir, sx)
      .addScaledVector(this._tmpUpDir, sy);

    const ejectSpeed = 2.6 + thrustRatio * 4.4 + burstBoost * 2.8 + Math.random() * 1.4;
    const radialSpread = 0.75 + thrustRatio * 0.95 + burstBoost * 0.9;
    b.vel
      .copy(this._tmpBackDir)
      .multiplyScalar(ejectSpeed)
      .addScaledVector(this._tmpRightDir, Math.cos(angle) * radialSpread * (0.6 + Math.random() * 0.8))
      .addScaledVector(this._tmpUpDir, Math.sin(angle) * radialSpread * 0.65 + 0.55 + Math.random() * 0.75);

    const sizeRoll = Math.random();
    if (sizeRoll < 0.22) {
      b.baseRadius = 0.26 + Math.random() * 0.12;
    } else if (sizeRoll < 0.68) {
      b.baseRadius = 0.14 + Math.random() * 0.1;
    } else {
      b.baseRadius = 0.075 + Math.random() * 0.055;
    }

    b.age = 0;
    b.life = 1.25 + Math.random() * 1.05;
    b.wobblePhase = Math.random() * Math.PI * 2;
    b.mat.uniforms.uHueOffset.value = Math.random();
    b.mat.uniforms.uOpacity.value = 0.0;
    b.mesh.scale.setScalar(b.baseRadius * 0.2);
    b.mesh.visible = true;
    b.active = true;
  }

  emitBubbleBurst(count = 10) {
    const n = Math.min(count, this._bubblePool.length);
    for (let i = 0; i < n; i++) {
      this._spawnSoapBubble(0.95, 1.0);
    }
  }

  _updateBubblePool(dt, isMounted, thrustRatio) {
    if (!this._bubblePool.length) return;

    const spawnRate = !this.group.visible
      ? 0
      : isMounted
        ? (this._isFlying ? 14.0 : 8.5) + thrustRatio * 14.0
        : 2.6;

    this._bubbleSpawnAccum += spawnRate * dt;
    let spawnedThisFrame = 0;
    while (this._bubbleSpawnAccum >= 1.0 && spawnedThisFrame < 4) {
      this._bubbleSpawnAccum -= 1.0;
      this._spawnSoapBubble(thrustRatio, 0);
      spawnedThisFrame++;
    }

    const airDrag = Math.exp(-2.35 * dt);
    for (let i = 0; i < this._bubblePool.length; i++) {
      const b = this._bubblePool[i];
      if (!b.active) continue;
      b.age += dt;
      if (b.age >= b.life) {
        b.active = false;
        b.mesh.visible = false;
        continue;
      }

      const u = b.age / b.life;
      b.vel.x *= airDrag;
      b.vel.z *= airDrag;
      b.vel.y = THREE.MathUtils.lerp(b.vel.y, 1.05, Math.min(1, dt * 1.9));

      const sway = Math.sin(this._elapsed * b.wobbleFreq + b.wobblePhase) * b.wobbleAmp;
      const swayZ = Math.cos(this._elapsed * (b.wobbleFreq * 0.85) + b.wobblePhase) * b.wobbleAmp;
      b.mesh.position.x += (b.vel.x + sway) * dt;
      b.mesh.position.y += b.vel.y * dt;
      b.mesh.position.z += (b.vel.z + swayZ) * dt;

      let scaleMul = 1.0;
      let opacity = 1.0;
      if (u < 0.14) {
        const k = u / 0.14;
        scaleMul = 0.18 + 0.82 * (1 - Math.pow(1 - k, 3));
        opacity = k;
      } else if (u > 0.82) {
        const k = (u - 0.82) / 0.18;
        scaleMul = 1.18 + k * 0.34;
        opacity = 1.0 - k * k;
      } else {
        const k = (u - 0.14) / 0.68;
        scaleMul = 1.0 + k * 0.18 + Math.sin(this._elapsed * 5.0 + b.wobblePhase) * 0.04;
        opacity = 1.0;
      }

      const radius = b.baseRadius * scaleMul;
      const squash = 1.0 + Math.sin(this._elapsed * 4.5 + b.wobblePhase) * 0.05;
      b.mesh.scale.set(radius * squash, radius / squash, radius * squash);
      b.mat.uniforms.uOpacity.value = opacity * (this._nightMode ? 1.0 : 0.92);
      b.mat.uniforms.uTime.value = this._elapsed;
    }
  }

  _buildGroundShadowAndRing() {
    const shadowGeo = this._trackGeo(new THREE.PlaneGeometry(4.4, 4.6).rotateX(-Math.PI * 0.5));
    const shadowMat = this._trackMat(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        uniforms: { uOpacity: { value: 0.36 } },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uOpacity;
          varying vec2 vUv;
          void main() {
            vec2 p = vUv * 2.0 - 1.0;
            float d = length(p);
            float core = 1.0 - smoothstep(0.18, 1.0, d);
            gl_FragColor = vec4(0.03, 0.06, 0.12, core * core * uOpacity);
          }
        `,
      }),
    );
    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.position.y = 0.012;
    shadowMesh.renderOrder = 1;
    this._shadowGroup.add(shadowMesh);
    this._contactShadowMat = shadowMat;

    const outerGeo = this._trackGeo(new THREE.RingGeometry(2.35, 2.52, 48).rotateX(-Math.PI * 0.5));
    const outerMat = this._trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x5cc8ff,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this._parkRingOuter = new THREE.Mesh(outerGeo, outerMat);
    this._parkRingOuter.position.y = 0.018;
    this._shadowGroup.add(this._parkRingOuter);

    const innerGeo = this._trackGeo(new THREE.RingGeometry(1.92, 2.0, 48).rotateX(-Math.PI * 0.5));
    const innerMat = this._trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x9be7ff,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this._parkRingInner = new THREE.Mesh(innerGeo, innerMat);
    this._parkRingInner.position.y = 0.016;
    this._shadowGroup.add(this._parkRingInner);
  }

  _repivotMeshForSpin(mesh) {
    if (!mesh || !mesh.parent || !mesh.geometry) return null;
    mesh.updateMatrixWorld(true);
    mesh.geometry.computeBoundingBox();
    const bb = mesh.geometry.boundingBox;
    if (!bb) return null;

    const localCenter = bb.getCenter(new THREE.Vector3());
    if (localCenter.lengthSq() < 1e-4) {
      return mesh;
    }

    const parent = mesh.parent;
    const pivot = new THREE.Group();
    pivot.name = `${mesh.name}_SpinPivot`;
    const centerInParent = localCenter.clone().applyMatrix4(mesh.matrix);
    pivot.position.copy(centerInParent);
    parent.add(pivot);

    pivot.add(mesh);
    mesh.position.sub(centerInParent);
    return pivot;
  }

  _setupSteeringWheelAndGrips(wheelNode, spokeNode) {
    if (!wheelNode || !wheelNode.parent) return;
    const parent = wheelNode.parent;
    this.bodyGroup.updateMatrixWorld(true);

    // 创建一个与方向盘倾斜轴完全对齐的枢轴组（Control_Wheel 局部 Y 轴即转向柱轴线）
    const wheelMount = new THREE.Group();
    wheelMount.name = 'ControlWheel_TiltMount';
    wheelMount.position.copy(wheelNode.position);
    wheelMount.quaternion.copy(wheelNode.quaternion);
    parent.add(wheelMount);

    const spinGroup = new THREE.Group();
    spinGroup.name = 'ControlWheel_SpinGroup';
    wheelMount.add(spinGroup);

    wheelMount.updateMatrixWorld(true);
    spinGroup.updateMatrixWorld(true);
    // 用 attach 保持轮圈与辐条世界姿态零偏移，同时随 spinGroup 绕局部 Y 轴转动
    spinGroup.attach(wheelNode);
    if (spokeNode) spinGroup.attach(spokeNode);

    this._steeringWheelSpinGroup = spinGroup;

    // 在方向盘轮圈 3 点/9 点正中内后侧挂上握持锚点（~95.9% 舒展臂长、肘部自然柔和下弯 ~19°，俯视笔直不撇成螳螂手）
    const gripA = new THREE.Object3D();
    gripA.position.set(0.152, 0.022, 0.0);
    spinGroup.add(gripA);

    const gripB = new THREE.Object3D();
    gripB.position.set(-0.152, 0.022, 0.0);
    spinGroup.add(gripB);

    this.bodyGroup.updateMatrixWorld(true);
    const posA = gripA.getWorldPosition(new THREE.Vector3());
    this.bodyGroup.worldToLocal(posA);
    if (posA.x >= 0) {
      this.leftGripAnchor = gripA;
      this.rightGripAnchor = gripB;
    } else {
      this.leftGripAnchor = gripB;
      this.rightGripAnchor = gripA;
    }

    // 校验左转（steerAngle > 0）时方向盘逆时针（左沉右升）转向符号
    const testAxis = new THREE.Vector3(0, 1, 0).applyQuaternion(
      wheelMount.getWorldQuaternion(new THREE.Quaternion()),
    );
    const bodyForward = new THREE.Vector3(0, 0, 1).applyQuaternion(
      this.bodyGroup.getWorldQuaternion(new THREE.Quaternion()),
    );
    // 轴线指向飞行员（-bodyForward）时，绕 +Y 逆时针旋转即为左转
    this._steeringWheelSpinSign = testAxis.dot(bodyForward) < 0 ? 1 : -1;
  }

  _attachWhaleModel() {
    loadWhalePlaneTemplate()
      .then((template) => {
        if (!template) return;
        const model = template.clone(true);

        // glTF 导出时鲸鱼机头朝向 -Z，旋转 PI 使其朝向游戏统一前进方向 +Z
        model.rotation.y = Math.PI;
        model.updateMatrixWorld(true);

        const bodyBounds = new THREE.Box3();
        const tmpBox = new THREE.Box3();
        model.traverse((node) => {
          if (!node.isMesh) return;
          if (node.name.startsWith('FX_')) return;
          tmpBox.setFromObject(node);
          if (!tmpBox.isEmpty()) bodyBounds.union(tmpBox);
        });
        if (bodyBounds.isEmpty()) {
          bodyBounds.setFromObject(model);
        }

        const center = bodyBounds.getCenter(new THREE.Vector3());
        model.position.x -= center.x;
        model.position.z -= center.z;
        model.position.y -= bodyBounds.min.y - 0.08;
        this._modelRoot.add(model);
        this._modelRoot.updateMatrixWorld(true);

        const fanMeshes = [];
        let seatBaseNode = null;
        let seatPadLowNode = null;
        let thrusterCoreNode = null;
        let controlWheelNode = null;
        let controlWheelSpokeNode = null;

        model.traverse((node) => {
          if (!node.isMesh) return;
          const name = node.name || '';
          const isFx = name.startsWith('FX_');
          const isGlass = name.includes('Glass') || name.includes('Windshield');
          node.castShadow = this._castShadow && !isFx && !isGlass;
          node.receiveShadow = !isFx && !isGlass;

          // 隐藏 GLB 里的静态不透明泡泡球，改用实时世界空间虹彩透明肥皂泡系统
          if (name.startsWith('FX_Bubble_')) {
            node.visible = false;
            return;
          }

          if (Array.isArray(node.material)) {
            node.material = node.material.map((m) => this._trackMat(m.clone()));
          } else if (node.material) {
            node.material = this._trackMat(node.material.clone());
          }

          if (name.includes('Engine_FanBlades')) {
            fanMeshes.push(node);
          } else if (name.startsWith('FX_Sparkle_')) {
            const glintMat = this._trackMat(
              new THREE.MeshBasicMaterial({
                color: 0xfffdf5,
                transparent: true,
                opacity: 0.9,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
              }),
            );
            node.material = glintMat;
            node.renderOrder = 7;
            this._sparkles.push({
              node,
              basePos: node.position.clone(),
              baseScale: node.scale.clone(),
              phase: this._sparkles.length * 1.15,
            });
          } else if (name === 'FX_Rainbow_Plume') {
            this._plumeNode = node;
            this._plumeBaseScale.copy(node.scale);
            const mat = Array.isArray(node.material) ? node.material[0] : node.material;
            if (mat) {
              mat.transparent = true;
              mat.opacity = 0.42;
              mat.depthWrite = false;
              mat.blending = THREE.AdditiveBlending;
              this._thrusterGlowMats.push({ mat, baseIntensity: mat.emissiveIntensity ?? 1.0 });
            }
          } else if (name === 'Rear_Thruster_RainbowCore') {
            thrusterCoreNode = node;
            const mat = Array.isArray(node.material) ? node.material[0] : node.material;
            if (mat) {
              this._thrusterGlowMats.push({ mat, baseIntensity: mat.emissiveIntensity ?? 1.2 });
            }
          } else if (name.includes('Cockpit_DialFace')) {
            const mat = Array.isArray(node.material) ? node.material[0] : node.material;
            if (mat) {
              this._cockpitGlowMats.push(mat);
            }
          } else if (name === 'Pilot_Seat_Base') {
            seatBaseNode = node;
          } else if (name === 'Pilot_Seat_PadLow') {
            seatPadLowNode = node;
          } else if (name === 'Control_Wheel') {
            controlWheelNode = node;
          } else if (name === 'Control_Wheel_Spoke') {
            controlWheelSpokeNode = node;
          }
        });

        for (const fan of fanMeshes) {
          const pivot = this._repivotMeshForSpin(fan);
          if (pivot) this._fanPivots.push(pivot);
        }

        // 绑定可旋转方向盘与左右爪实时抓握锚点
        if (controlWheelNode) {
          this._setupSteeringWheelAndGrips(controlWheelNode, controlWheelSpokeNode);
        }

        // 动态对齐尾喷口发射锚点到 Rear_Thruster_RainbowCore 中心
        if (thrusterCoreNode) {
          this.bodyGroup.updateMatrixWorld(true);
          const tBox = new THREE.Box3().setFromObject(thrusterCoreNode);
          const tCenterWorld = tBox.getCenter(new THREE.Vector3());
          this.bodyGroup.worldToLocal(tCenterWorld);
          this._thrusterAnchor.position.copy(tCenterWorld);
        }

        // 根据真实座垫包围盒精确标定刚子“坐姿”锚点与机舱脚踏锚点
        if (seatBaseNode) {
          this.bodyGroup.updateMatrixWorld(true);
          const seatBox = new THREE.Box3().setFromObject(seatBaseNode);
          const seatCenterWorld = seatBox.getCenter(new THREE.Vector3());
          const seatTopLocal = new THREE.Vector3(seatCenterWorld.x, seatBox.max.y, seatCenterWorld.z);
          this.bodyGroup.worldToLocal(seatTopLocal);

          // 计算靠背前缘 Z 坐标（+Z 朝向前方），确保刚子臀部与后腿完全落在靠背前方、不穿出靠背
          let backrestFrontZ = seatTopLocal.z - 0.14;
          if (seatPadLowNode && seatPadLowNode.geometry) {
            seatPadLowNode.geometry.computeBoundingBox();
            const gBox = seatPadLowNode.geometry.boundingBox;
            if (gBox) {
              const padToBody = new THREE.Matrix4()
                .copy(this.bodyGroup.matrixWorld)
                .invert()
                .multiply(seatPadLowNode.matrixWorld);
              const localPadBox = gBox.clone().applyMatrix4(padToBody);
              backrestFrontZ = localPadBox.max.z;
            }
          }

          const anchorZ = backrestFrontZ + 0.38;
          const anchorY = seatTopLocal.y + 0.05;

          // 刚子端坐靠背前，胸口与方向盘留出舒展空间、前爪自然前伸 92% 扶住方向盘不折进胸口
          this.seatAnchor.position.set(seatTopLocal.x, anchorY, anchorZ);
          // 后爪自然放在座垫前缘
          this.leftFootAnchor.position.set(
            seatTopLocal.x + 0.115,
            seatTopLocal.y + 0.015,
            anchorZ - 0.08,
          );
          this.rightFootAnchor.position.set(
            seatTopLocal.x - 0.115,
            seatTopLocal.y + 0.015,
            anchorZ - 0.08,
          );
        }

        this._updateLights(0);
      })
      .catch(() => {});
  }

  _updateLights(thrustRatio) {
    const nightBoost = this._nightMode ? 1.55 : 1.0;
    const hornFlash = this._hornTimer > 0 && Math.floor(this._hornTimer * 18) % 2 === 0 ? 1.6 : 1.0;
    for (let i = 0; i < this._thrusterGlowMats.length; i++) {
      const item = this._thrusterGlowMats[i];
      if ('emissiveIntensity' in item.mat) {
        item.mat.emissiveIntensity = item.baseIntensity * (0.85 + thrustRatio * 1.15) * nightBoost * hornFlash;
      }
    }
    for (let i = 0; i < this._cockpitGlowMats.length; i++) {
      const m = this._cockpitGlowMats[i];
      if ('emissiveIntensity' in m) {
        m.emissiveIntensity = this._nightMode ? 1.35 : 0.45;
      }
    }
  }

  setVisible(bool) {
    this.group.visible = Boolean(bool);
    if (this._bubbleGroup) this._bubbleGroup.visible = Boolean(bool);
  }

  getWheelAnchors() {
    this.group.updateMatrixWorld(true);
    return [this.group.localToWorld(new THREE.Vector3(0, 0.06, 0))];
  }

  getPosition() {
    return this.group.position;
  }

  getRotationY() {
    return this.group.rotation.y;
  }

  getAltitude() {
    return this._altitude;
  }

  isFlying() {
    return this._isFlying;
  }

  getMountDistance(pos) {
    if (!pos) return Infinity;
    const dx = pos.x - this.group.position.x;
    const dz = pos.z - this.group.position.z;
    return Math.hypot(dx, dz);
  }

  setNightMode(bool) {
    this._nightMode = Boolean(bool);
    this._updateLights(0);
  }

  ringBell() {
    this._hornTimer = 0.5;
    this.emitBubbleBurst(10);
  }

  triggerJoy() {
    this._joyTimer = 0.65;
    this.emitBubbleBurst(8);
  }

  reset(getGroundHeight = null) {
    this._speed = 0;
    this._vy = 0;
    this._altitude = 0;
    this._isFlying = false;
    this._pitch = 0;
    this._roll = 0;
    this.steerAngle = 0;
    if (this._steeringWheelSpinGroup) this._steeringWheelSpinGroup.rotation.y = 0;
    const gx = this._homePosition.x;
    const gz = this._homePosition.z;
    const gy = typeof getGroundHeight === 'function' ? getGroundHeight(gx, gz) : this._homePosition.y;
    this._y = gy;
    this.group.position.set(gx, gy, gz);
    this.group.rotation.set(0, this._homeRotationY, 0);
    this.bodyGroup.position.set(0, 0, 0);
    this.bodyGroup.rotation.set(0, 0, 0);
    for (let i = 0; i < this._bubblePool.length; i++) {
      this._bubblePool[i].active = false;
      this._bubblePool[i].mesh.visible = false;
    }
  }

  mountCat(catModel) {
    if (!catModel) return false;
    this._ensureCatBonesCached(catModel);
    if (catModel.parent) catModel.parent.remove(catModel);
    this._savedCatScale = catModel.scale.clone();
    catModel.scale.copy(this._savedCatScale).multiplyScalar(this.spec.catScale);
    this.seatAnchor.add(catModel);
    catModel.position.set(0, 0, 0);
    catModel.rotation.order = 'XYZ';
    catModel.rotation.set(this.spec.catReclinePitch, 0, 0);

    this._smoothTorsoPitch = 0;
    this._smoothTorsoRoll = 0;
    this._smoothHeadYaw = 0;
    this._smoothHeadPitch = 0;
    this._smoothHeadRoll = 0;

    this._updateCatPilotAnimation(catModel, 0, 0, false, false);
    this.emitBubbleBurst(8);
    return true;
  }

  dismountCat(catModel, scene, getGroundHeight = null) {
    if (!catModel) return;
    if (catModel.parent) catModel.parent.remove(catModel);
    if (this._savedCatScale) {
      catModel.scale.copy(this._savedCatScale);
      this._savedCatScale = null;
    }

    const gx = this.group.position.x;
    const gz = this.group.position.z;
    const groundY = typeof getGroundHeight === 'function' ? getGroundHeight(gx, gz) : 0;
    this._y = groundY;
    this._vy = 0;
    this._speed = 0;
    this._altitude = 0;
    this._isFlying = false;
    this._wasAirborne = false;
    this._throttle = 0;
    this._wasBoosting = false;
    this.steerAngle = 0;
    if (this._steeringWheelSpinGroup) this._steeringWheelSpinGroup.rotation.y = 0;
    this.group.position.y = groundY;

    const targetScene = scene || this._scene;
    if (targetScene) targetScene.add(catModel);
    const yaw = this.group.rotation.y;
    const sideOffset = this.spec.W * 0.5 + 0.65;
    const dx = gx + Math.cos(yaw) * sideOffset;
    const dz = gz - Math.sin(yaw) * sideOffset;
    const dy = typeof getGroundHeight === 'function' ? getGroundHeight(dx, dz) : groundY;
    catModel.position.set(dx, dy, dz);
    catModel.rotation.set(0, yaw, 0);
    this._restoreCatRestPose();
  }

  update(
    dt,
    {
      isMounted = false,
      keys = null,
      colliders = [],
      bounds = 92,
      catModel = null,
      getGroundHeight = null,
    } = {},
  ) {
    const step = Math.min(Math.max(dt || 0, 0), 0.05);
    this._elapsed += step;
    const s = this.spec;

    const fwd = isMounted && hasKey(keys, 'forward', 'w', 'W', 'KeyW', 'ArrowUp');
    const bwd = isMounted && hasKey(keys, 'backward', 's', 'S', 'KeyS', 'ArrowDown');
    const left = isMounted && hasKey(keys, 'left', 'a', 'A', 'KeyA', 'ArrowLeft');
    const right = isMounted && hasKey(keys, 'right', 'd', 'D', 'KeyD', 'ArrowRight');
    const sprint = isMounted && hasKey(keys, 'sprint', 'shift', 'Shift', 'ShiftLeft', 'ShiftRight');
    const climb = isMounted && hasKey(keys, 'jump', 'space', 'Space', ' ');
    const descend = isMounted && hasKey(keys, 'KeyC', 'ControlLeft', 'ControlRight', 'c', 'C');

    // 1. 水平推进与气动阻尼
    const maxSpd = sprint ? s.maxSprintSpeed : s.maxNormalSpeed;
    const maxRev = -9.5;
    const isAccelerating = Boolean(fwd && !bwd);
    let isBraking = false;

    if (this._bumpCooldown > 0) this._bumpCooldown = Math.max(0, this._bumpCooldown - step);
    const targetThrottle = isAccelerating || climb ? (sprint ? 1.0 : 0.8) : 0;
    this._throttle += (targetThrottle - this._throttle) * Math.min(1, step * 9);

    const isBoosting = Boolean(isMounted && sprint && (isAccelerating || climb));
    const justBoosted = isBoosting && !this._wasBoosting;
    this._wasBoosting = isBoosting;

    if (isAccelerating) {
      const accel = sprint ? s.accel * 1.45 : s.accel;
      this._speed += accel * step;
      if (this._speed > maxSpd) {
        this._speed += (maxSpd - this._speed) * Math.min(1, step * 5);
      }
    } else if (bwd) {
      if (this._speed > 0.8) {
        isBraking = true;
        this._speed = Math.max(0, this._speed - s.accel * 1.8 * step);
      } else {
        this._speed = Math.max(maxRev, this._speed - s.accel * 0.75 * step);
      }
    } else {
      const drag = isMounted ? (this._isFlying ? 4.2 : 6.8) : 11.0;
      if (Math.abs(this._speed) < drag * step) this._speed = 0;
      else this._speed -= Math.sign(this._speed) * drag * step;
    }

    const speedRatio = Math.min(1, Math.abs(this._speed) / Math.max(1, s.maxSprintSpeed));

    // 2. 航向转向与方向盘联动旋转
    const steerInput = (left ? 1 : 0) - (right ? 1 : 0);
    const targetSteer = steerInput * 0.58;
    this.steerAngle += (targetSteer - this.steerAngle) * Math.min(1, step * 8.5);

    if (this._steeringWheelSpinGroup) {
      this._steeringWheelSpinGroup.rotation.y = this.steerAngle * 1.35 * this._steeringWheelSpinSign;
    }

    if (Math.abs(this.steerAngle) > 0.005) {
      const movingRev = this._speed < -0.5 ? -1 : 1;
      const turnRate = this._isFlying ? 2.35 : (Math.abs(this._speed) > 0.4 ? 2.05 : 1.55);
      this.group.rotation.y += this.steerAngle * turnRate * movingRev * step;
    }

    const yaw = this.group.rotation.y;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    const vx = sinY * this._speed;
    const vz = cosY * this._speed;

    // 3. 3D 高度感知碰撞检测（带冷却 + 切向滑墙，降落屋顶时不横向推飞）
    const colRes = resolveVehicleCollisions({
      nextX: this.group.position.x + vx * step,
      nextZ: this.group.position.z + vz * step,
      vx,
      vz,
      speed: this._speed,
      forwardX: sinY,
      forwardZ: cosY,
      vehicleRadius: s.colR,
      vehicleY: this._y,
      colliders,
      defaultHeight: 3.8,
    });
    let nx = colRes.nextX;
    let nz = colRes.nextZ;
    this._speed = colRes.speed;
    let maxImpactSpeed = colRes.maxImpactSpeed;
    let impactNormal = colRes.impactNormal;

    let hitBound = false;
    let bnx = 0;
    let bnz = 0;
    if (nx > bounds) { nx = bounds; hitBound = true; bnx = -1; }
    else if (nx < -bounds) { nx = -bounds; hitBound = true; bnx = 1; }
    if (nz > bounds) { nz = bounds; hitBound = true; bnz = -1; }
    else if (nz < -bounds) { nz = -bounds; hitBound = true; bnz = 1; }

    if (hitBound) {
      const boundImpact = Math.abs(this._speed);
      if (boundImpact > 2.2 && boundImpact > maxImpactSpeed) {
        maxImpactSpeed = boundImpact;
        const len = Math.hypot(bnx, bnz) || 1;
        impactNormal = { x: bnx / len, z: bnz / len };
      }
      this._speed *= 0.45;
    }

    let bumped = false;
    if (maxImpactSpeed > 1.2 && this._bumpCooldown <= 0) {
      bumped = true;
      this._bumpCooldown = 0.28;
    }

    // 4. 垂直起飞 / 爬升 / 悬停 / 降落
    const baseGroundY = typeof getGroundHeight === 'function' ? getGroundHeight(nx, nz) : 0;
    const groundY = Math.max(baseGroundY, colRes.supportY);
    const wasFlying = this._isFlying;
    const wasAirborne = this._wasAirborne;
    let tookOff = false;
    let justLanded = false;
    let impactVy = 0;

    if (isMounted) {
      const climbBoost = sprint ? 1.25 : 1.0;
      if (climb) {
        const targetVy = s.climbSpeed * climbBoost;
        this._vy += (targetVy - this._vy) * Math.min(1, step * 6.5);
      } else if (descend) {
        const targetVy = -s.descendSpeed * climbBoost;
        this._vy += (targetVy - this._vy) * Math.min(1, step * 7.0);
      } else {
        this._vy += (0 - this._vy) * Math.min(1, step * 7.5);
        if (Math.abs(this._vy) < 0.04) this._vy = 0;
      }
    } else if (this._y > groundY + 0.02) {
      this._vy = -4.5;
    } else {
      this._vy = 0;
    }

    const maxY = groundY + s.maxAltitude;
    const prevVy = this._vy;
    this._y += this._vy * step;
    if (this._y > maxY) {
      this._y = maxY;
      this._vy = Math.min(0, this._vy);
    }
    if (this._y <= groundY) {
      this._y = groundY;
      this._vy = 0;
    }

    this._altitude = Math.max(0, this._y - groundY);
    this._isFlying = this._altitude > 0.25;
    if (!wasFlying && this._isFlying) {
      tookOff = true;
      this.emitBubbleBurst(12);
    }
    if (wasAirborne && !this._isFlying) {
      justLanded = true;
      impactVy = Math.max(1.8, Math.abs(prevVy));
    }
    this._wasAirborne = this._isFlying;

    this.group.position.set(nx, this._y, nz);

    // 5. 接地阴影与停机光环更新
    this._shadowGroup.position.y = -this._altitude;
    const shadowScale = 1 + Math.min(1.1, this._altitude * 0.045);
    this._shadowGroup.scale.set(shadowScale, 1, shadowScale);
    if (this._contactShadowMat) {
      const fade = Math.max(0.06, 1 - this._altitude * 0.032);
      this._contactShadowMat.uniforms.uOpacity.value = 0.36 * fade;
    }
    const showRing = !isMounted && this._altitude < 0.4;
    if (this._parkRingOuter && this._parkRingInner) {
      this._parkRingOuter.visible = showRing;
      this._parkRingInner.visible = showRing;
      if (showRing) {
        const pulse = 0.5 + 0.5 * Math.sin(this._elapsed * 2.6);
        this._parkRingOuter.material.opacity = 0.28 + pulse * 0.24;
        this._parkRingInner.material.opacity = 0.16 + (1 - pulse) * 0.2;
      }
    }

    // 6. 机身姿态
    if (this._hornTimer > 0) this._hornTimer = Math.max(0, this._hornTimer - step);
    if (this._joyTimer > 0) this._joyTimer = Math.max(0, this._joyTimer - step);

    const joyBounce = this._joyTimer > 0 ? Math.sin(this._joyTimer * Math.PI * 5.0) * 0.14 : 0;
    const hoverAmp = this._isFlying ? 0.09 : 0.038;
    const hoverBob = Math.sin(this._elapsed * (this._isFlying ? 2.8 : 2.1)) * hoverAmp;
    this._bobY += (hoverBob - this._bobY) * Math.min(1, step * 6);

    let targetPitch = 0;
    if (this._isFlying) {
      targetPitch = THREE.MathUtils.clamp(-this._vy * 0.028 + (fwd ? 0.055 : 0), -0.34, 0.32);
    } else if (climb) {
      targetPitch = -0.18;
    } else if (isBraking) {
      targetPitch = 0.06;
    } else if (fwd) {
      targetPitch = -0.04;
    }

    const bankGain = this._isFlying ? (0.42 + 0.22 * speedRatio) : 0.14;
    const targetRoll = -this.steerAngle * bankGain;

    this._pitch += (targetPitch - this._pitch) * Math.min(1, step * 6.5);
    this._roll += (targetRoll - this._roll) * Math.min(1, step * 6.5);

    this.bodyGroup.position.y = this._bobY + joyBounce;
    this.bodyGroup.rotation.set(this._pitch, 0, this._roll);

    // 7. 引擎风扇旋转 & 尾部彩虹尾焰/星芒/实时虹彩肥皂泡
    const thrustRatio = THREE.MathUtils.clamp(
      speedRatio * 0.75 + (climb ? 0.45 : 0) + (sprint && (fwd || climb) ? 0.35 : 0) + (this._isFlying ? 0.25 : 0),
      0,
      1.3,
    );
    const fanSpinSpeed = (isMounted ? 5.5 : 1.8) + thrustRatio * 22.0;
    for (let i = 0; i < this._fanPivots.length; i++) {
      this._fanPivots[i].rotation.z += fanSpinSpeed * step;
    }

    if (this._plumeNode) {
      const pulse = 1 + Math.sin(this._elapsed * 14.0) * 0.06;
      const lenScale = (0.65 + thrustRatio * 0.65) * pulse;
      const radScale = 0.85 + thrustRatio * 0.22;
      this._plumeNode.scale.set(
        this._plumeBaseScale.x * radScale,
        this._plumeBaseScale.y * radScale,
        this._plumeBaseScale.z * lenScale,
      );
    }

    for (let i = 0; i < this._sparkles.length; i++) {
      const sp = this._sparkles[i];
      const t = this._elapsed * 3.4 + sp.phase;
      sp.node.rotation.z = t * 0.8;
      const twinkle = 0.65 + 0.4 * Math.sin(t * 2.5) + thrustRatio * 0.22;
      sp.node.scale.copy(sp.baseScale).multiplyScalar(twinkle);
    }

    this._updateBubblePool(step, isMounted, thrustRatio);

    // 8. 驱动刚子 14 骨驾驶员姿态 + 方向盘双爪实时 IK + 机舱后爪蜷坐 IK
    if (isMounted && catModel && catModel.parent === this.seatAnchor) {
      catModel.position.set(0, Math.max(0, joyBounce * 0.25), 0);
      catModel.rotation.set(this.spec.catReclinePitch, 0, 0);
      this._updateCatPilotAnimation(catModel, step, speedRatio, climb, descend);
    }

    this._updateLights(thrustRatio);

    return {
      x: this.group.position.x,
      z: this.group.position.z,
      speed: this._speed,
      speedRatio,
      throttle: this._throttle,
      isMounted: Boolean(isMounted),
      isAccelerating,
      isBraking,
      isDrifting: false,
      isBoosting,
      justBoosted,
      isJumping: false,
      isFlying: this._isFlying,
      altitude: this._altitude,
      vy: this._vy,
      thrustRatio,
      isClimbing: climb,
      isDescending: descend,
      justJumped: false,
      rampJumped: false,
      tookOff,
      bumped,
      impactSpeed: bumped ? maxImpactSpeed : 0,
      impactNormal: bumped ? impactNormal : null,
      justLanded,
      impactVy,
      steerAngle: this.steerAngle,
    };
  }

  dispose() {
    this._disposables.geos.forEach((g) => g.dispose());
    this._disposables.mats.forEach((m) => m.dispose());
    this._disposables.geos.length = 0;
    this._disposables.mats.length = 0;
    if (this._bubbleGroup && this._bubbleGroup.parent) {
      this._bubbleGroup.parent.remove(this._bubbleGroup);
    }
    if (this.group.parent) this.group.parent.remove(this.group);
  }
}
