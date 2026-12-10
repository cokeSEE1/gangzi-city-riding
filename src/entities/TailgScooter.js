import * as THREE from 'three';
import { isPointInRamp, isFacingRamp, resolveVehicleCollisions } from './vehiclePhysics.js';

const UP_AXIS = new THREE.Vector3(0, 1, 0);
const DEFAULT_POSITION = new THREE.Vector3(-3.5, 0, -2.5);

/**
 * 黑色台铃（TAILG）电动踏板车核心几何与 14 骨高精刚子零穿模标定锚点
 * 坐标系：车体局部系 +Z 朝前、+Y 朝上、+X 朝左（单位：米 / 弧度）
 */
export const SCOOTER_RIG_CONFIG = {
  wheelRadius: 0.28,
  tireRadius: 0.068,
  rearAxleZ: -0.66,
  frontAxleZ: 0.64,
  steerPivotPosition: [0, 0.0, 0.50],
  leftGripLocal: [0.215, 0.925, 0.025],
  rightGripLocal: [-0.215, 0.925, 0.025],
  leftFootLocal: [0.155, 0.315, 0.200],
  rightFootLocal: [-0.155, 0.315, 0.200],
  catMount: {
    position: [0, 0.565, 0.095],
    rotation: [-0.20, 0, 0],
  },
};

const CAT_BONE_DEFAULTS = {
  frontUpperToLower: new THREE.Vector3(0, -0.170, -0.005),
  frontLowerToPaw: new THREE.Vector3(0, -0.154, 0.033),
  hindUpperToLower: new THREE.Vector3(0, -0.190, -0.030),
  hindLowerToPaw: new THREE.Vector3(0, -0.154, 0.085),
};

// 高弧度尾骨抬升，确保越过尾箱顶部零穿模
const TAIL_BASE_LIFT = [1.26, 0.48, 0.24, 0.08];
const TAIL_BASE_YAW = [0.20, 0.12, 0.05, 0.0];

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

function vec3FromArr(arr) {
  return new THREE.Vector3(arr[0], arr[1], arr[2]);
}

function isAnyKeyDown(keys, codes) {
  if (!keys) return false;
  if (typeof keys.has === 'function') {
    for (const c of codes) if (keys.has(c)) return true;
    return false;
  }
  for (const c of codes) if (keys[c]) return true;
  return false;
}

function createTubeBetween(start, end, radius, material, radialSegments = 10) {
  const dir = new THREE.Vector3().subVectors(end, start);
  const length = dir.length();
  const geometry = new THREE.CylinderGeometry(radius, radius, Math.max(length, 1e-5), radialSegments);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.copy(start).add(end).multiplyScalar(0.5);
  if (length > 1e-6) {
    mesh.quaternion.setFromUnitVectors(UP_AXIS, dir.normalize());
  }
  return mesh;
}

function createCurvedTube(points, radius, material, tubularSegments = 24, radialSegments = 10) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.45);
  const geometry = new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false);
  return new THREE.Mesh(geometry, material);
}

/**
 * 程序化生成清晰锐利的「TAILG 台铃」品牌标识贴花纹理
 */
function createTailgBadgeTexture(compact = false) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = compact ? 256 : 512;
  canvas.height = compact ? 128 : 160;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // 深曜石黑底 + 银红边线
  ctx.fillStyle = '#111418';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#e11d48';
  ctx.lineWidth = compact ? 4 : 6;
  ctx.strokeRect(6, 6, canvas.width - 12, canvas.height - 12);

  if (compact) {
    // 车头盾牌徽标
    ctx.fillStyle = '#e11d48';
    ctx.beginPath();
    ctx.arc(canvas.width / 2, 42, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 28px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('T', canvas.width / 2, 43);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 32px Arial, sans-serif';
    ctx.fillText('TAILG 台铃', canvas.width / 2, 96);
  } else {
    // 车身侧面长条拉花
    ctx.fillStyle = '#e11d48';
    ctx.fillRect(22, 26, 14, canvas.height - 52);

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 58px Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('TAILG', 52, 68);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '700 34px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('台铃电动车', 256, 70);

    ctx.fillStyle = '#e11d48';
    ctx.font = '700 20px Arial, sans-serif';
    ctx.fillText('LONG RANGE · E-SCOOTER', 52, 122);
  }

  const tex = new THREE.CanvasTexture(canvas);
  if ('colorSpace' in tex && THREE.SRGBColorSpace) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  return tex;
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

/**
 * 黑色台铃（TAILG）电动踏板车 + 14 骨猫 IK 骑行系统
 */
export class TailgScooter {
  constructor(scene, options = {}) {
    this.scene = scene || null;

    this.wheelRadius = SCOOTER_RIG_CONFIG.wheelRadius;
    this.bikeRadius = 0.65;
    this.maxNormalSpeed = 15.5;
    this.maxSprintSpeed = 21.0;
    this.accelNormal = 16.5;
    this.accelBoost = 22.0;
    this.maxReverseSpeed = -5.0;
    this.jumpVelocity = 8.4;
    this.gravity = 22.0;

    this.group = new THREE.Group();
    this.group.name = 'BlackTailgScooter';

    const initPos = options.position ?? DEFAULT_POSITION;
    this.group.position.set(
      initPos.x ?? DEFAULT_POSITION.x,
      initPos.y ?? 0,
      initPos.z ?? DEFAULT_POSITION.z
    );
    this.group.rotation.y = options.rotationY ?? 0;

    this.bodyGroup = new THREE.Group();
    this.bodyGroup.name = 'TailgScooterBody';
    this.group.add(this.bodyGroup);

    // 关键部件引用
    this.frontWheel = null;
    this.rearWheel = null;
    this.steerPivot = null;
    this.leftGripAnchor = null;
    this.rightGripAnchor = null;
    this.leftFootAnchor = null;
    this.rightFootAnchor = null;
    this.parkRing = null;
    this._parkRingOuter = null;

    // 灯光系统
    this.isNightMode = false;
    this.headlightLens = null;
    this.headlightBeam = null;
    this.headlightSpot = null;
    this.taillightMesh = null;
    this.taillightHalo = null;
    this._brakeGlow = 0;

    // 骑行物理状态
    this.isMounted = false;
    this.speed = 0;
    this.vy = 0;
    this.isJumping = false;
    this.isDrifting = false;
    this.isBraking = false;
    this.steerAngle = 0;
    this.roll = 0;
    this.pitch = 0;

    this._animTime = 0;
    this._parkTime = 0;
    this._tailTime = 0;
    this._joyTimer = 0;
    this._hornPulse = 0;
    this._bumpCooldown = 0;
    this._rampCooldown = 0;
    this._throttle = 0;
    this._wasBoosting = false;
    this._suspY = 0;
    this._suspVel = 0;
    this._squashY = 1;
    this._spaceWasDown = false;
    this._smoothTorsoPitch = 0;
    this._smoothTorsoRoll = 0;
    this._smoothHeadYaw = 0;
    this._smoothHeadPitch = 0;
    this._smoothHeadRoll = 0;

    this._originalCatParent = null;
    this._cachedCatModel = null;
    this._catBones = null;
    this._catRestTransforms = null;
    this._lastBounds = 54.0;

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
      frontPoleL: new THREE.Vector3(0.45, -0.58, -0.68).normalize(),
      frontPoleR: new THREE.Vector3(-0.45, -0.58, -0.68).normalize(),
      hindPoleL: new THREE.Vector3(0.20, 0.45, 0.87).normalize(),
      hindPoleR: new THREE.Vector3(-0.20, 0.45, 0.87).normalize(),
      pawOffsetFront: CAT_BONE_DEFAULTS.frontLowerToPaw.clone(),
      pawOffsetHind: CAT_BONE_DEFAULTS.hindLowerToPaw.clone(),
    };

    this._materials = this._createMaterials();
    this._buildScooterGeometry();
    this._buildParkRing();

    this.bodyGroup.traverse((obj) => {
      if (obj.isMesh && !obj.userData?.noShadow) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });

    this.setNightMode(Boolean(options.nightMode));

    if (this.scene && typeof this.scene.add === 'function') {
      this.scene.add(this.group);
    }
  }

  _createMaterials() {
    const sideDecal = createTailgBadgeTexture(false);
    const frontBadge = createTailgBadgeTexture(true);

    return {
      // 曜石黑亮面烤漆外壳（高性能标准 PBR）
      glossBlack: new THREE.MeshStandardMaterial({
        color: 0x16191f,
        roughness: 0.16,
        metalness: 0.42,
      }),
      // 哑光磨砂黑踏板与塑料件
      matteBlack: new THREE.MeshStandardMaterial({
        color: 0x20242b,
        roughness: 0.78,
        metalness: 0.12,
      }),
      // 钛银金属饰条与轮毂
      titaniumSilver: new THREE.MeshStandardMaterial({
        color: 0xbec7d1,
        roughness: 0.25,
        metalness: 0.85,
      }),
      // 台铃标志性炽热红点缀（卡钳、尾箱饰条）
      tailgRed: new THREE.MeshStandardMaterial({
        color: 0xe11d48,
        roughness: 0.32,
        metalness: 0.2,
      }),
      sideDecalMat: new THREE.MeshStandardMaterial({
        map: sideDecal,
        color: sideDecal ? 0xffffff : 0x111418,
        roughness: 0.25,
        metalness: 0.2,
      }),
      frontBadgeMat: new THREE.MeshStandardMaterial({
        map: frontBadge,
        color: frontBadge ? 0xffffff : 0x111418,
        roughness: 0.22,
        metalness: 0.25,
      }),
      tire: new THREE.MeshStandardMaterial({
        color: 0x1b1d21,
        roughness: 0.88,
        metalness: 0.04,
      }),
      seatLeather: new THREE.MeshStandardMaterial({
        color: 0x27272a,
        roughness: 0.65,
        metalness: 0.06,
      }),
      dashScreen: new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        emissive: 0x22d3ee,
        emissiveIntensity: 0.85,
        roughness: 0.15,
      }),
      headlightLens: new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        emissive: 0xe0f2fe,
        emissiveIntensity: 0.55,
        roughness: 0.12,
      }),
      headlightBeam: new THREE.MeshBasicMaterial({
        color: 0xe0f2fe,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
      tailLight: new THREE.MeshStandardMaterial({
        color: 0xef4444,
        emissive: 0xdc2626,
        emissiveIntensity: 0.45,
        roughness: 0.2,
      }),
      tailLightHalo: new THREE.MeshBasicMaterial({
        color: 0xff2a2a,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
      amberSignal: new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xd97706,
        emissiveIntensity: 0.35,
        roughness: 0.25,
      }),
    };
  }

  _createScooterWheel(name, isRear = false) {
    const wheel = new THREE.Group();
    wheel.name = name;
    const m = this._materials;
    const wheelR = SCOOTER_RIG_CONFIG.wheelRadius;
    const tireTube = SCOOTER_RIG_CONFIG.tireRadius;
    const majorR = wheelR - tireTube;

    // 宽厚真空胖胎
    const tireGeo = new THREE.TorusGeometry(majorR, tireTube, 14, 32);
    tireGeo.rotateY(Math.PI / 2);
    const tire = new THREE.Mesh(tireGeo, m.tire);
    tire.scale.set(1.35, 1, 1);
    wheel.add(tire);

    // 运动五辐轮毂
    const rimGeo = new THREE.TorusGeometry(majorR - 0.04, 0.018, 8, 28);
    rimGeo.rotateY(Math.PI / 2);
    wheel.add(new THREE.Mesh(rimGeo, m.titaniumSilver));

    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.14, 16), m.matteBlack);
    hub.rotation.z = Math.PI / 2;
    wheel.add(hub);

    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      wheel.add(
        createTubeBetween(
          new THREE.Vector3(0, Math.cos(a) * 0.04, Math.sin(a) * 0.04),
          new THREE.Vector3(0, Math.cos(a) * (majorR - 0.04), Math.sin(a) * (majorR - 0.04)),
          0.012,
          m.titaniumSilver,
          6
        )
      );
    }

    // 碟刹盘与红色运动卡钳
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.008, 20), m.titaniumSilver);
    disc.rotation.z = Math.PI / 2;
    disc.position.x = isRear ? -0.075 : 0.075;
    wheel.add(disc);

    const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.055, 0.045), m.tailgRed);
    caliper.position.set(isRear ? -0.078 : 0.078, 0.085, -0.05);
    wheel.add(caliper);

    return wheel;
  }

  _buildScooterGeometry() {
    const m = this._materials;
    const cfg = SCOOTER_RIG_CONFIG;
    const wheelY = cfg.wheelRadius;

    // 1. 后轮 + 后双避震减震器 + 后摇臂
    this.rearWheel = this._createScooterWheel('ScooterRearWheel', true);
    this.rearWheel.position.set(0, wheelY, cfg.rearAxleZ);
    this.bodyGroup.add(this.rearWheel);

    for (const sx of [-0.115, 0.115]) {
      // 后平叉
      this.bodyGroup.add(
        createTubeBetween(
          new THREE.Vector3(sx, 0.27, -0.18),
          new THREE.Vector3(sx, wheelY, cfg.rearAxleZ),
          0.022,
          m.matteBlack,
          8
        )
      );
      // 红色螺旋弹簧避震
      this.bodyGroup.add(
        createTubeBetween(
          new THREE.Vector3(sx, wheelY + 0.02, cfg.rearAxleZ + 0.04),
          new THREE.Vector3(sx, 0.50, cfg.rearAxleZ + 0.22),
          0.018,
          m.tailgRed,
          8
        )
      );
    }

    // 后挡泥板
    const rearFender = createCurvedTube(
      [
        new THREE.Vector3(0, wheelY + 0.30, cfg.rearAxleZ + 0.18),
        new THREE.Vector3(0, wheelY + 0.32, cfg.rearAxleZ - 0.14),
        new THREE.Vector3(0, wheelY + 0.12, cfg.rearAxleZ - 0.33),
      ],
      0.065,
      m.matteBlack,
      16,
      8
    );
    rearFender.scale.set(1.4, 0.45, 1);
    this.bodyGroup.add(rearFender);

    // 2. 平坦脚踏板（Flat Footboard）与底盘电池仓
    const deckBox = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.62), m.matteBlack);
    deckBox.position.set(0, 0.23, 0.14);
    this.bodyGroup.add(deckBox);

    // 两侧黑色烤漆防撞侧裙 + 钛银装饰条
    for (const sx of [-0.215, 0.215]) {
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.11, 0.60), m.glossBlack);
      skirt.position.set(sx, 0.23, 0.14);
      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.026, 0.54), m.titaniumSilver);
      trim.position.set(sx + Math.sign(sx) * 0.014, 0.23, 0.14);
      this.bodyGroup.add(skirt, trim);
    }

    // 3. 流线型后座仓主体（黑亮烤漆 + 两侧 TAILG 台铃贴花）
    const rearBody = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.28, 0.68), m.glossBlack);
    rearBody.position.set(0, 0.43, -0.34);
    this.bodyGroup.add(rearBody);

    // 后部圆润弧形收缩壳
    const rearTailCap = new THREE.Mesh(new THREE.SphereGeometry(0.20, 14, 12), m.glossBlack);
    rearTailCap.scale.set(1.0, 0.72, 1.15);
    rearTailCap.position.set(0, 0.43, -0.66);
    this.bodyGroup.add(rearTailCap);

    // 车身两侧「TAILG 台铃电动车」醒目标志拉花
    const decalGeo = new THREE.PlaneGeometry(0.56, 0.16);
    const decalL = new THREE.Mesh(decalGeo, m.sideDecalMat);
    decalL.position.set(0.204, 0.44, -0.34);
    decalL.rotation.y = Math.PI / 2;
    const decalR = new THREE.Mesh(decalGeo, m.sideDecalMat);
    decalR.position.set(-0.204, 0.44, -0.34);
    decalR.rotation.y = -Math.PI / 2;
    this.bodyGroup.add(decalL, decalR);

    // 4. 加厚黑色皮质鞍座（顶面 y ≈ 0.635，匹配 catMount）
    const saddleMain = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.10, 0.54), m.seatLeather);
    saddleMain.position.set(0, 0.60, -0.24);
    this.bodyGroup.add(saddleMain);

    const saddleFront = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 0.10, 14), m.seatLeather);
    saddleFront.position.set(0, 0.60, 0.02);
    this.bodyGroup.add(saddleFront);

    // 5. 黑色台铃小尾箱（置于坐垫后方低位，确保猫尾高弧线绝对零穿模）
    const trunkGroup = new THREE.Group();
    trunkGroup.name = 'TailgRearTrunk';
    trunkGroup.position.set(0, 0.63, -0.68);
    const trunkLower = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.20, 0.30), m.glossBlack);
    const trunkLid = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.06, 0.31), m.matteBlack);
    trunkLid.position.y = 0.11;
    // 尾箱红色反光饰条
    const trunkReflector = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.032, 0.018), m.tailgRed);
    trunkReflector.position.set(0, 0.02, -0.154);
    trunkGroup.add(trunkLower, trunkLid, trunkReflector);
    this.bodyGroup.add(trunkGroup);

    // 6. 红色 LED 刹车尾灯（位于尾壳正后方）
    this.taillightMesh = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.055, 0.035), m.tailLight);
    this.taillightMesh.position.set(0, 0.48, -0.84);
    this.taillightHalo = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), m.tailLightHalo);
    this.taillightHalo.position.set(0, 0.48, -0.86);
    this.taillightHalo.userData.noShadow = true;
    this.bodyGroup.add(this.taillightMesh, this.taillightHalo);

    // 7. 转向总成（steerPivot）：前减震、前轮、流线黑前面板、LED大灯、TAILG盾徽、宽把与后视镜
    const steerPos = vec3FromArr(cfg.steerPivotPosition);
    const frontLocalZ = cfg.frontAxleZ - steerPos.z;
    this.steerPivot = new THREE.Group();
    this.steerPivot.name = 'ScooterSteerPivot';
    this.steerPivot.position.copy(steerPos);

    this.frontWheel = this._createScooterWheel('ScooterFrontWheel', false);
    this.frontWheel.position.set(0, wheelY, frontLocalZ);
    this.steerPivot.add(this.frontWheel);

    // 前挡泥板
    const frontFender = new THREE.Mesh(
      new THREE.CylinderGeometry(0.33, 0.33, 0.16, 16, 1, true, -Math.PI * 0.45, Math.PI * 0.72),
      m.glossBlack
    );
    frontFender.rotation.z = Math.PI / 2;
    frontFender.position.set(0, wheelY, frontLocalZ);
    this.steerPivot.add(frontFender);

    // 双液压前减震叉
    for (const sx of [-0.085, 0.085]) {
      this.steerPivot.add(
        createTubeBetween(
          new THREE.Vector3(sx, wheelY, frontLocalZ),
          new THREE.Vector3(sx, 0.62, 0.0),
          0.020,
          m.titaniumSilver,
          10
        )
      );
    }

    // 黑色流线型前面板护盾（Front Apron）
    const apronMain = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.56, 0.20), m.glossBlack);
    apronMain.position.set(0, 0.62, 0.03);
    apronMain.rotation.x = -0.22;
    this.steerPivot.add(apronMain);

    // 前面板正中「TAILG 台铃」盾形徽标
    const frontBadgeMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.11), m.frontBadgeMat);
    frontBadgeMesh.position.set(0, 0.76, 0.135);
    frontBadgeMesh.rotation.x = -0.22;
    this.steerPivot.add(frontBadgeMesh);

    // LED 矩阵大灯（前护板中下部）
    const hlBezel = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.11, 0.05), m.matteBlack);
    hlBezel.position.set(0, 0.56, 0.135);
    hlBezel.rotation.x = -0.22;
    this.headlightLens = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.075, 0.03), m.headlightLens);
    this.headlightLens.position.set(0, 0.56, 0.155);
    this.headlightLens.rotation.x = -0.22;
    this.steerPivot.add(hlBezel, this.headlightLens);

    // 两侧小橙色转向灯
    for (const sx of [-0.145, 0.145]) {
      const sig = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.03, 0.03), m.amberSignal);
      sig.position.set(sx, 0.68, 0.125);
      sig.rotation.x = -0.22;
      this.steerPivot.add(sig);
    }

    // 夜间暖白前照灯体积光束与 SpotLight
    const beamLen = 4.2;
    const beamGeo = new THREE.ConeGeometry(1.15, beamLen, 20, 1, true);
    beamGeo.translate(0, -beamLen * 0.5, 0);
    beamGeo.rotateX(-Math.PI / 2 + 0.16);
    this.headlightBeam = new THREE.Mesh(beamGeo, m.headlightBeam);
    this.headlightBeam.position.set(0, 0.54, 0.18);
    this.headlightBeam.visible = false;
    this.headlightBeam.userData.noShadow = true;
    this.steerPivot.add(this.headlightBeam);

    // 使用自发光矩阵大灯 + 体积光束替代动态 SpotLight，减少全场景片元光照循环
    this.headlightSpot = null;

    // 车头灯罩与液晶仪表盘
    const headCowling = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.13, 0.14), m.glossBlack);
    headCowling.position.set(0, 0.93, 0.04);
    const dash = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.065, 0.02), m.dashScreen);
    dash.position.set(0, 0.96, -0.025);
    dash.rotation.x = -0.65;
    this.steerPivot.add(headCowling, dash);

    // 宽把手与橡胶握把
    const gripL = vec3FromArr(cfg.leftGripLocal);
    const gripR = vec3FromArr(cfg.rightGripLocal);
    this.steerPivot.add(
      createCurvedTube(
        [
          new THREE.Vector3(-0.27, 0.92, 0.01),
          gripR,
          new THREE.Vector3(0, 0.94, 0.04),
          gripL,
          new THREE.Vector3(0.27, 0.92, 0.01),
        ],
        0.018,
        m.matteBlack,
        24,
        10
      )
    );

    // 左右圆润复古后视镜
    for (const sx of [-1, 1]) {
      this.steerPivot.add(
        createTubeBetween(
          new THREE.Vector3(sx * 0.14, 0.96, 0.03),
          new THREE.Vector3(sx * 0.24, 1.12, 0.02),
          0.008,
          m.matteBlack,
          6
        )
      );
      const mirror = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.016, 14), m.glossBlack);
      mirror.rotation.x = Math.PI / 2;
      mirror.position.set(sx * 0.24, 1.13, 0.02);
      this.steerPivot.add(mirror);
    }

    // 握把 IK 目标锚点
    this.leftGripAnchor = new THREE.Object3D();
    this.leftGripAnchor.position.copy(gripL);
    this.rightGripAnchor = new THREE.Object3D();
    this.rightGripAnchor.position.copy(gripR);
    this.steerPivot.add(this.leftGripAnchor, this.rightGripAnchor);

    // 平坦脚踏板 IK 目标锚点（在 bodyGroup 下）
    this.leftFootAnchor = new THREE.Object3D();
    this.leftFootAnchor.position.copy(vec3FromArr(cfg.leftFootLocal));
    this.rightFootAnchor = new THREE.Object3D();
    this.rightFootAnchor.position.copy(vec3FromArr(cfg.rightFootLocal));
    this.bodyGroup.add(this.leftFootAnchor, this.rightFootAnchor);

    this.bodyGroup.add(this.steerPivot);
  }

  _buildParkRing() {
    this.parkRing = new THREE.Group();
    this.parkRing.position.y = 0.018;
    const mat = new THREE.MeshBasicMaterial({
      color: 0xf43f5e,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const geo = new THREE.RingGeometry(0.95, 1.12, 48);
    geo.rotateX(-Math.PI / 2);
    this._parkRingOuter = new THREE.Mesh(geo, mat);
    this.parkRing.add(this._parkRingOuter);
    this.group.add(this.parkRing);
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
      HeadGroup: find('HeadGroup'),
    };
    const rest = {};
    for (const [k, n] of Object.entries(bones)) rest[k] = captureRestTransform(n);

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

  getMountDistance(pos) {
    if (!pos) return Infinity;
    return Math.hypot((pos.x ?? 0) - this.group.position.x, (pos.z ?? 0) - this.group.position.z);
  }

  getPosition() {
    return this.group.position;
  }

  getRotationY() {
    return this.group.rotation.y;
  }

  ringBell() {
    this._hornPulse = 0.45;
    this._joyTimer = Math.max(this._joyTimer, 0.55);
  }

  triggerJoy() {
    this._joyTimer = 1.15;
  }

  setNightMode(enabled) {
    this.isNightMode = Boolean(enabled);
    const m = this._materials;
    if (m.headlightLens) {
      m.headlightLens.emissiveIntensity = this.isNightMode ? 2.8 : 0.55;
    }
    if (this.headlightBeam) {
      this.headlightBeam.visible = this.isNightMode;
      m.headlightBeam.opacity = this.isNightMode ? 0.22 : 0.0;
    }
    if (this.headlightSpot) {
      this.headlightSpot.intensity = this.isNightMode ? 4.2 : 0.0;
    }
    this._updateTailLightMaterial();
  }

  mountCat(catModel) {
    if (!catModel) return false;
    this._originalCatParent = catModel.parent || this.scene || null;
    this._ensureCatBonesCached(catModel);

    const [px, py, pz] = SCOOTER_RIG_CONFIG.catMount.position;
    const [rx, ry, rz] = SCOOTER_RIG_CONFIG.catMount.rotation;

    this.bodyGroup.add(catModel);
    catModel.position.set(px, py, pz);
    catModel.rotation.order = 'XYZ';
    catModel.rotation.set(rx, ry, rz);

    this.isMounted = true;
    this._spaceWasDown = false;
    this._smoothTorsoPitch = 0;
    this._smoothTorsoRoll = 0;
    this._smoothHeadYaw = 0;
    this._smoothHeadPitch = 0;
    this._smoothHeadRoll = 0;
    if (this.parkRing) this.parkRing.visible = false;

    this._updateCatRidingAnimation(catModel, 0, 0, false, false);
    return true;
  }

  dismountCat(catModel, scene, getGroundHeight = null) {
    const targetParent = scene || this._originalCatParent || this.scene;
    const groundAt = (x, z) => (typeof getGroundHeight === 'function' ? getGroundHeight(x, z) : 0);
    if (catModel && targetParent && typeof targetParent.add === 'function') {
      const rightOffset = new THREE.Vector3(-1.15, 0, 0).applyAxisAngle(UP_AXIS, this.group.rotation.y);
      const limit = Math.max(1, this._lastBounds - 0.5);
      const safeX = clamp(this.group.position.x + rightOffset.x, -limit, limit);
      const safeZ = clamp(this.group.position.z + rightOffset.z, -limit, limit);

      targetParent.add(catModel);
      catModel.position.set(safeX, groundAt(safeX, safeZ), safeZ);
      catModel.rotation.set(0, this.group.rotation.y, 0);
      this._restoreCatRestPose();
    }

    this.isMounted = false;
    this.speed = 0;
    this.vy = 0;
    this.isJumping = false;
    this.isDrifting = false;
    this.isBraking = false;
    this._brakeGlow = 0;
    this._rampCooldown = 0;
    this.steerAngle = 0;
    this.roll = 0;
    this.pitch = 0;
    this.group.position.y = groundAt(this.group.position.x, this.group.position.z);
    this.bodyGroup.rotation.set(0, 0, 0);
    if (this.steerPivot) this.steerPivot.rotation.y = 0;
    if (this.parkRing) this.parkRing.visible = true;
    this._updateTailLightMaterial();
  }

  update(dt, { isMounted = this.isMounted, keys, colliders, ramps = [], bounds, catModel, getGroundHeight = null } = {}) {
    const safeDt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
    this.isMounted = Boolean(isMounted);
    if (typeof bounds === 'number' && Number.isFinite(bounds)) {
      this._lastBounds = bounds;
    }
    const groundAt = (x, z) => (typeof getGroundHeight === 'function' ? getGroundHeight(x, z) : 0);

    this._animTime += safeDt;
    if (this._joyTimer > 0) this._joyTimer = Math.max(0, this._joyTimer - safeDt);
    if (this._hornPulse > 0) this._hornPulse = Math.max(0, this._hornPulse - safeDt);
    this._updateHeadlightFlash();

    if (!this.isMounted) {
      this._parkTime += safeDt;
      if (this.parkRing) {
        this.parkRing.visible = true;
        const wave = 0.5 + 0.5 * Math.sin(this._parkTime * 2.6);
        this.parkRing.scale.setScalar(lerp(0.95, 1.07, wave));
        if (this._parkRingOuter?.material) {
          this._parkRingOuter.material.opacity = lerp(0.32, 0.72, wave);
        }
      }
      this.isBraking = false;
      this._brakeGlow = lerp(this._brakeGlow, 0, dampFactor(10, safeDt));
      this._updateTailLightMaterial();
      if (safeDt > 0) {
        const relax = dampFactor(8, safeDt);
        this.roll = lerp(this.roll, 0, relax);
        this.pitch = lerp(this.pitch, 0, relax);
        this.steerAngle = lerp(this.steerAngle, 0, relax);
        this.bodyGroup.rotation.z = this.roll;
        this.bodyGroup.rotation.x = this.pitch;
        if (this.steerPivot) this.steerPivot.rotation.y = this.steerAngle;
        const restY = groundAt(this.group.position.x, this.group.position.z);
        if (this.group.position.y > restY) {
          this.group.position.y = Math.max(restY, this.group.position.y - 6 * safeDt);
        } else if (this.group.position.y < restY) {
          this.group.position.y = restY;
        }
      }
      return {
        x: this.group.position.x,
        z: this.group.position.z,
        speed: 0,
        speedRatio: 0,
        throttle: 0,
        isMounted: false,
        isAccelerating: false,
        isBraking: false,
        isDrifting: false,
        isBoosting: false,
        justBoosted: false,
        isJumping: false,
        isFlying: false,
        altitude: 0,
        vy: 0,
        thrustRatio: 0,
        justJumped: false,
        rampJumped: false,
        tookOff: false,
        bumped: false,
        impactSpeed: 0,
        impactNormal: null,
        justLanded: false,
        impactVy: 0,
        steerAngle: this.steerAngle,
      };
    }

    if (this.parkRing) this.parkRing.visible = false;
    this._bumpCooldown = Math.max(0, this._bumpCooldown - safeDt);
    this._rampCooldown = Math.max(0, this._rampCooldown - safeDt);

    const forwardDown = isAnyKeyDown(keys, ['KeyW', 'ArrowUp']);
    const brakeDown = isAnyKeyDown(keys, ['KeyS', 'ArrowDown']);
    const leftDown = isAnyKeyDown(keys, ['KeyA', 'ArrowLeft']);
    const rightDown = isAnyKeyDown(keys, ['KeyD', 'ArrowRight']);
    const shiftDown = isAnyKeyDown(keys, ['ShiftLeft', 'ShiftRight', 'Shift']);
    const spaceDown = isAnyKeyDown(keys, ['Space']);

    const turnInput = (leftDown ? 1 : 0) - (rightDown ? 1 : 0);
    const maxForward = shiftDown ? this.maxSprintSpeed : this.maxNormalSpeed;
    const isAccelerating = forwardDown && !brakeDown;
    const isBraking = brakeDown && !forwardDown && this.speed > 0.3;
    this.isBraking = isBraking;
    const targetThrottle = isAccelerating ? (shiftDown ? 1.0 : 0.78) : 0;
    this._throttle = lerp(this._throttle, targetThrottle, dampFactor(10, safeDt));

    const isBoosting = Boolean(isAccelerating && shiftDown && !this.isJumping);
    const justBoosted = isBoosting && !this._wasBoosting;
    this._wasBoosting = isBoosting;

    if (isAccelerating) {
      // 电动电机瞬时扭矩：起步更快更丝滑
      const accel = shiftDown ? this.accelBoost : this.accelNormal;
      this.speed = Math.min(maxForward, this.speed + accel * safeDt);
    } else if (brakeDown && !forwardDown) {
      if (this.speed > 0.25) {
        this.speed = Math.max(0, this.speed - 28.0 * safeDt);
      } else {
        this.speed = Math.max(this.maxReverseSpeed, this.speed - 10.0 * safeDt);
      }
    } else {
      const drag = 3.8;
      this.speed = Math.abs(this.speed) <= drag * safeDt ? 0 : this.speed - Math.sign(this.speed) * drag * safeDt;
    }

    if (this.speed > maxForward) {
      this.speed = lerp(this.speed, maxForward, dampFactor(5.5, safeDt));
    }

    this._brakeGlow = lerp(this._brakeGlow, isBraking ? 1.0 : 0.0, dampFactor(16, safeDt));
    this._updateTailLightMaterial();

    const absSpeed = Math.abs(this.speed);
    const speedRatio = clamp(absSpeed / this.maxSprintSpeed, 0, 1);

    this.isDrifting = shiftDown && this.speed > 8.0 && Math.abs(turnInput) > 0.1 && !this.isJumping;

    const targetSteer = turnInput * lerp(0.45, 0.24, speedRatio);
    this.steerAngle = lerp(this.steerAngle, targetSteer, dampFactor(13, safeDt));
    if (this.steerPivot) this.steerPivot.rotation.y = this.steerAngle;

    if (absSpeed > 0.08) {
      const moveDir = this.speed >= 0 ? 1 : -1;
      const steerAuth = clamp(absSpeed / 2.2, 0.2, 1.0);
      const yawRate = turnInput * moveDir * lerp(2.4, 1.9, speedRatio) * steerAuth * (this.isDrifting ? 1.26 : 1.0);
      this.group.rotation.y += yawRate * safeDt;
    }

    const targetRoll =
      -turnInput * (this.isDrifting ? 0.36 : 0.25) * clamp(absSpeed / 6.0, 0, 1) * (this.speed >= 0 ? 1 : -0.4);
    this.roll = lerp(this.roll, targetRoll, dampFactor(10, safeDt));
    this.bodyGroup.rotation.z = this.roll;

    let justJumped = false;
    if (spaceDown && !this._spaceWasDown && !this.isJumping) {
      this.vy = this.jumpVelocity;
      this.isJumping = true;
      justJumped = true;
      this._suspVel += 2.2;
      this._squashY = 1.08;
    }
    this._spaceWasDown = spaceDown;

    const yaw = this.group.rotation.y;
    const forwardX = Math.sin(yaw);
    const forwardZ = Math.cos(yaw);
    const vx = forwardX * this.speed;
    const vz = forwardZ * this.speed;

    const colRes = resolveVehicleCollisions({
      nextX: this.group.position.x + vx * safeDt,
      nextZ: this.group.position.z + vz * safeDt,
      vx,
      vz,
      speed: this.speed,
      forwardX,
      forwardZ,
      vehicleRadius: this.bikeRadius,
      vehicleY: this.group.position.y,
      colliders,
      defaultHeight: 0.75,
    });
    let nextX = colRes.nextX;
    let nextZ = colRes.nextZ;
    this.speed = colRes.speed;
    let supportY = colRes.supportY;
    let maxImpactSpeed = colRes.maxImpactSpeed;
    let impactNormal = colRes.impactNormal;

    const limit = typeof bounds === 'number' ? bounds : this._lastBounds;
    let hitBound = false;
    let bnx = 0;
    let bnz = 0;
    if (nextX < -limit) { nextX = -limit; hitBound = true; bnx = 1; }
    else if (nextX > limit) { nextX = limit; hitBound = true; bnx = -1; }
    if (nextZ < -limit) { nextZ = -limit; hitBound = true; bnz = 1; }
    else if (nextZ > limit) { nextZ = limit; hitBound = true; bnz = -1; }

    if (hitBound) {
      const boundImpact = Math.abs(this.speed);
      if (boundImpact > 2.2 && boundImpact > maxImpactSpeed) {
        maxImpactSpeed = boundImpact;
        const len = Math.hypot(bnx, bnz) || 1;
        impactNormal = { x: bnx / len, z: bnz / len };
      }
      this.speed *= 0.45;
    }

    let bumped = false;
    if (maxImpactSpeed > 1.2 && this._bumpCooldown <= 0) {
      bumped = true;
      this._bumpCooldown = 0.25;
      this._suspVel += 1.4 * clamp(maxImpactSpeed / 12, 0.25, 1.0);
    }

    this.group.position.x = nextX;
    this.group.position.z = nextZ;
    supportY = Math.max(supportY, groundAt(nextX, nextZ));

    // 城市跳台飞跃
    let rampJumped = false;
    if (Array.isArray(ramps) && !this.isJumping && this._rampCooldown <= 0 && this.speed > 4.5) {
      for (const ramp of ramps) {
        if (isFacingRamp(forwardX, forwardZ, this.speed, ramp) && isPointInRamp(nextX, nextZ, ramp)) {
          const defaultVy = clamp(10.0 + (this.speed - 4.5) * 0.25, 10.0, 12.8);
          this.vy = typeof ramp.boostY === 'number' ? Math.max(ramp.boostY, defaultVy) : defaultVy;
          this.isJumping = true;
          this._rampCooldown = 0.65;
          this._joyTimer = Math.max(this._joyTimer, 0.75);
          this._suspVel += 2.6;
          this._squashY = 1.09;
          rampJumped = true;
          break;
        }
      }
    }

    let justLanded = false;
    let impactVy = 0;
    if (this.isJumping || this.group.position.y > supportY + 0.26) {
      this.vy -= this.gravity * safeDt;
      let nextY = this.group.position.y + this.vy * safeDt;
      if (nextY <= supportY) {
        if (this.isJumping || this.vy < -1.8) {
          justLanded = true;
          impactVy = Math.abs(this.vy);
          this._suspVel -= 1.6 + Math.min(3.6, impactVy * 0.34);
          this._squashY = 0.90;
        }
        nextY = supportY;
        this.vy = 0;
        this.isJumping = false;
      } else {
        this.isJumping = true;
      }
      this.group.position.y = nextY;
    } else {
      this.group.position.y = lerp(this.group.position.y, supportY, dampFactor(24, safeDt));
      this.vy = 0;
      this.isJumping = false;
    }

    this._suspVel += (-this._suspY * 54 - this._suspVel * 9.5) * safeDt;
    this._suspY = clamp(this._suspY + this._suspVel * safeDt, -0.08, 0.12);
    this._squashY = lerp(this._squashY, 1.0, dampFactor(14, safeDt));
    const xzScale = 1 / Math.sqrt(Math.max(0.85, this._squashY));
    this.bodyGroup.position.y = this._suspY;
    this.bodyGroup.scale.set(xzScale, this._squashY, xzScale);

    const targetPitch = this.isJumping
      ? clamp(-this.vy * 0.03, -0.24, 0.24)
      : isAccelerating
        ? -0.025
        : isBraking && this.speed > 1.0
          ? 0.095 * clamp(speedRatio * 1.4, 0.3, 1.0)
          : 0;
    this.pitch = lerp(this.pitch, targetPitch, dampFactor(12, safeDt));
    this.bodyGroup.rotation.x = this.pitch;

    const wheelDelta = (this.speed * safeDt) / this.wheelRadius;
    if (this.frontWheel) this.frontWheel.rotation.x += wheelDelta;
    if (this.rearWheel) this.rearWheel.rotation.x += wheelDelta;

    if (catModel) {
      this._updateCatRidingAnimation(catModel, safeDt, speedRatio, isAccelerating, isBraking);
    }

    return {
      x: this.group.position.x,
      z: this.group.position.z,
      speed: this.speed,
      speedRatio,
      throttle: this._throttle,
      isMounted: true,
      isAccelerating,
      isBraking,
      isDrifting: this.isDrifting,
      isBoosting,
      justBoosted,
      isJumping: this.isJumping,
      isFlying: false,
      altitude: Math.max(0, this.group.position.y - supportY),
      vy: this.vy,
      thrustRatio: 0,
      justJumped,
      rampJumped,
      tookOff: false,
      bumped,
      impactSpeed: bumped ? maxImpactSpeed : 0,
      impactNormal: bumped ? impactNormal : null,
      justLanded,
      impactVy,
      steerAngle: this.steerAngle,
    };
  }

  getWheelAnchors() {
    this.group.updateMatrixWorld(true);
    const v = new THREE.Vector3(0, 0.05, SCOOTER_RIG_CONFIG.rearAxleZ);
    return [this.group.localToWorld(v)];
  }

  _updateHeadlightFlash() {
    const m = this._materials;
    if (!m?.headlightLens) return;
    const hornFlash = this._hornPulse > 0 && Math.floor(this._hornPulse * 18) % 2 === 0;
    m.headlightLens.emissiveIntensity = hornFlash ? 4.2 : (this.isNightMode ? 2.8 : 0.55);
    if (this.headlightBeam && m.headlightBeam) {
      this.headlightBeam.visible = this.isNightMode || hornFlash;
      m.headlightBeam.opacity = hornFlash ? 0.34 : (this.isNightMode ? 0.22 : 0.0);
    }
    if (this.headlightSpot) {
      this.headlightSpot.intensity = hornFlash ? 5.6 : (this.isNightMode ? 4.2 : 0.0);
    }
  }

  _updateTailLightMaterial() {
    const m = this._materials;
    if (!m?.tailLight) return;
    m.tailLight.emissiveIntensity = (this.isNightMode ? 1.5 : 0.45) + this._brakeGlow * 2.8;
    if (this.taillightHalo && m.tailLightHalo) {
      const op = (this.isNightMode ? 0.16 : 0.0) + this._brakeGlow * 0.42;
      this.taillightHalo.visible = op > 0.01;
      m.tailLightHalo.opacity = op;
      this.taillightHalo.scale.setScalar(1.0 + this._brakeGlow * 0.45);
    }
  }

  _updateCatRidingAnimation(catModel, dt, speedRatio, isAccelerating, isBraking) {
    const bones = this._ensureCatBonesCached(catModel);
    const rest = this._catRestTransforms;
    if (!bones || !rest) return;

    const smoothRate = dt > 0 ? dampFactor(10, dt) : 1;
    const fastSmooth = dt > 0 ? dampFactor(14, dt) : 1;

    const breathWave = Math.sin(this._animTime * 2.5);
    const energy = clamp(speedRatio, 0, 1);

    // 电瓶车巡航时身体随路感与呼吸轻柔起伏，压弯随转向微倾
    const roadHum = Math.sin(this._animTime * 16.0) * 0.0025 * energy;
    const targetTorsoRoll = -this.steerAngle * 0.14 + Math.sin(this._animTime * 2.2) * 0.015 * energy;
    const accelPitch = isAccelerating ? 0.085 * energy : isBraking ? -0.10 : 0;
    const targetTorsoPitch = accelPitch + breathWave * 0.015 + (this.isJumping ? clamp(-this.vy * 0.012, -0.09, 0.09) : 0);

    this._smoothTorsoRoll = lerp(this._smoothTorsoRoll, targetTorsoRoll, smoothRate);
    this._smoothTorsoPitch = lerp(this._smoothTorsoPitch, targetTorsoPitch, smoothRate);

    if (bones.TorsoGroup && rest.TorsoGroup) {
      bones.TorsoGroup.position.set(
        rest.TorsoGroup.px,
        rest.TorsoGroup.py + breathWave * 0.005 + roadHum,
        rest.TorsoGroup.pz
      );
      bones.TorsoGroup.rotation.x = rest.TorsoGroup.rx + this._smoothTorsoPitch;
      bones.TorsoGroup.rotation.y = rest.TorsoGroup.ry;
      bones.TorsoGroup.rotation.z = rest.TorsoGroup.rz + this._smoothTorsoRoll;
    }

    const joyRatio = clamp(this._joyTimer / 1.15, 0, 1);
    const joyWave = joyRatio > 0 ? Math.sin(this._animTime * 22.0) * joyRatio : 0;
    const joyNod = joyRatio > 0 ? Math.sin(this._animTime * 15.0) * 0.10 * joyRatio : 0;

    const targetHeadYaw = this.steerAngle * 0.65 + (energy < 0.04 ? Math.sin(this._animTime * 0.9) * 0.10 : 0) + joyWave * 0.24;
    const targetHeadPitch = 0.16 - this._smoothTorsoPitch * 0.6 + (this.isJumping ? -0.14 : 0) + joyNod;
    const targetHeadRoll = -this.steerAngle * 0.16 + joyWave * 0.18;

    this._smoothHeadYaw = lerp(this._smoothHeadYaw, targetHeadYaw, fastSmooth);
    this._smoothHeadPitch = lerp(this._smoothHeadPitch, targetHeadPitch, fastSmooth);
    this._smoothHeadRoll = lerp(this._smoothHeadRoll, targetHeadRoll, fastSmooth);

    if (bones.HeadGroup && rest.HeadGroup) {
      bones.HeadGroup.rotation.x = rest.HeadGroup.rx + this._smoothHeadPitch;
      bones.HeadGroup.rotation.y = rest.HeadGroup.ry + this._smoothHeadYaw;
      bones.HeadGroup.rotation.z = rest.HeadGroup.rz + this._smoothHeadRoll;
    }

    this.group.updateMatrixWorld(true);
    const s = this._ikScratch;

    // 前爪握把 IK
    if (bones.FrontUpperL && bones.FrontLowerL && this.leftGripAnchor) {
      this.leftGripAnchor.getWorldPosition(s.targetWorld);
      this._solveTwoBoneIK(bones.FrontUpperL, bones.FrontLowerL, s.targetWorld, CAT_BONE_DEFAULTS.frontUpperToLower, s.pawOffsetFront, s.frontPoleL, -1);
    }
    if (bones.FrontUpperR && bones.FrontLowerR && this.rightGripAnchor) {
      this.rightGripAnchor.getWorldPosition(s.targetWorld);
      this._solveTwoBoneIK(bones.FrontUpperR, bones.FrontLowerR, s.targetWorld, CAT_BONE_DEFAULTS.frontUpperToLower, s.pawOffsetFront, s.frontPoleR, -1);
    }

    // 后爪稳稳踩在平坦脚踏板上（无需蹬踏旋转）
    if (bones.HindUpperL && bones.HindLowerL && this.leftFootAnchor) {
      this.leftFootAnchor.getWorldPosition(s.targetWorld);
      this._solveTwoBoneIK(bones.HindUpperL, bones.HindLowerL, s.targetWorld, CAT_BONE_DEFAULTS.hindUpperToLower, s.pawOffsetHind, s.hindPoleL, 1);
    }
    if (bones.HindUpperR && bones.HindLowerR && this.rightFootAnchor) {
      this.rightFootAnchor.getWorldPosition(s.targetWorld);
      this._solveTwoBoneIK(bones.HindUpperR, bones.HindLowerR, s.targetWorld, CAT_BONE_DEFAULTS.hindUpperToLower, s.pawOffsetHind, s.hindPoleR, 1);
    }

    // 4 节高弧度迎风摇摆尾巴（避开黑色尾箱）
    const tailFreq = lerp(3.4, 12.5, energy) + joyRatio * 5.0;
    this._tailTime += tailFreq * dt;
    const tailAmp = lerp(0.11, 0.26, energy) + joyRatio * 0.18;
    const windLift = lerp(0.03, 0.16, energy) + (this.isJumping ? 0.12 : 0);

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
      const segW = 0.65 + i * 0.24;
      const waveY = Math.sin(this._tailTime - lag) * tailAmp * segW;
      const waveX = Math.cos(this._tailTime * 0.85 - lag) * tailAmp * 0.22 * segW;
      bone.rotation.x = base.rx + TAIL_BASE_LIFT[i] + windLift * (0.35 + i * 0.14) + waveX;
      bone.rotation.y = base.ry + TAIL_BASE_YAW[i] + waveY - this.steerAngle * 0.16;
      bone.rotation.z = base.rz + waveY * 0.28;
    }
  }
}
