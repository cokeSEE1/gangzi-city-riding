import * as THREE from 'three';
import { isPointInRamp, isFacingRamp, resolveVehicleCollisions } from './vehiclePhysics.js';

const UP_AXIS = new THREE.Vector3(0, 1, 0);
const DEFAULT_POSITION = new THREE.Vector3(3.2, 0, -2.5);

/**
 * 复古城市巡航单车核心几何与 14 骨高精刚子零穿模标定锚点
 * 坐标系：车体局部系 +Z 朝前、+Y 朝上、+X 朝左（单位：米 / 弧度）
 */
export const BIKE_RIG_CONFIG = {
  wheelRadius: 0.44,
  tireRadius: 0.055,
  rearAxleZ: -0.82,
  frontAxleZ: 0.72,
  saddleTop: [0, 0.720, -0.220],
  seatCluster: [0, 0.640, -0.200],
  headTopTube: [0, 0.720, 0.540],
  steerPivotPosition: [0, 0.0, 0.58],
  leftGripLocal: [0.195, 0.905, 0.065],
  rightGripLocal: [-0.195, 0.905, 0.065],
  crankCenter: [0, 0.580, -0.100],
  crankRadius: 0.085,
  pedalX: 0.145,
  pedalTopOffsetY: 0.012,
  catMount: {
    position: [0, 0.615, 0.220],
    rotation: [-0.24, 0, 0],
  },
};

// 14 骨高精刚子默认肢体段局部偏移（当骨骼子节点位置未显式提供时作为兜底）
const CAT_BONE_DEFAULTS = {
  frontUpperToLower: new THREE.Vector3(0, -0.170, -0.005),
  frontLowerToPaw: new THREE.Vector3(0, -0.154, 0.033),
  hindUpperToLower: new THREE.Vector3(0, -0.190, -0.030),
  hindLowerToPaw: new THREE.Vector3(0, -0.154, 0.085),
};

// 尾骨基准抬升与优雅偏航（确保高弧度抬起，与复古后货架零穿模）
const TAIL_BASE_LIFT = [1.18, 0.45, 0.22, 0.06];
const TAIL_BASE_YAW = [0.22, 0.14, 0.06, 0.0];

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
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

/**
 * 兼容 Set / Map / 普通键值对对象的按键状态读取
 */
function isAnyKeyDown(keys, codes) {
  if (!keys) return false;
  if (typeof keys.has === 'function') {
    for (const code of codes) {
      if (keys.has(code)) return true;
    }
    return false;
  }
  if (typeof keys.get === 'function') {
    for (const code of codes) {
      if (keys.get(code)) return true;
    }
    return false;
  }
  for (const code of codes) {
    if (keys[code]) return true;
  }
  return false;
}

/**
 * 在两点之间精准生成圆柱钢管
 */
function createTubeBetween(start, end, radius, material, radialSegments = 12) {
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

/**
 * 沿 CatmullRom 曲线生成优雅平滑的复古弯管
 */
function createCurvedTube(points, radius, material, tubularSegments = 28, radialSegments = 12) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.45);
  const geometry = new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false);
  return new THREE.Mesh(geometry, material);
}

/**
 * 生成奶油格子布纹理（用于升级版藤编车筐内衬，兼容无 DOM 环境）
 */
function createGinghamTexture() {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return null;
  }
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // 温暖奶油底色
  ctx.fillStyle = '#fbf5e6';
  ctx.fillRect(0, 0, size, size);

  const cell = 16;
  // 浅杏茶色横条与竖条叠加，形成治愈系复古格子布
  ctx.fillStyle = 'rgba(214, 152, 118, 0.32)';
  for (let y = 0; y < size; y += cell * 2) {
    ctx.fillRect(0, y, size, cell);
  }
  ctx.fillStyle = 'rgba(214, 152, 118, 0.32)';
  for (let x = 0; x < size; x += cell * 2) {
    ctx.fillRect(x, 0, cell, size);
  }
  // 细织线质感
  ctx.strokeStyle = 'rgba(180, 120, 86, 0.16)';
  ctx.lineWidth = 1;
  for (let i = 0; i < size; i += 4) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2.5, 2.5);
  if ('colorSpace' in texture && THREE.SRGBColorSpace) {
    texture.colorSpace = THREE.SRGBColorSpace;
  }
  return texture;
}

/**
 * 记录单个骨骼节点的初始旋转与位置（用于下车时无损还原）
 */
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
 * 《刚子 3D 城市骑行》Pixar 治愈系复古低跨步巡航单车 + 全身次级动态与 3D 解析 IK 系统
 * 面向 +Z，轮半径 0.44m，100% 对齐 BIKE_RIG_CONFIG，兼容 14 骨高精刚子模型
 */
export class Bicycle {
  /**
   * @param {THREE.Scene} scene
   * @param {object} [options]
   * @param {THREE.Vector3|{x:number,y?:number,z:number}} [options.position]
   * @param {number} [options.rotationY=0]
   * @param {boolean} [options.nightMode=false]
   */
  constructor(scene, options = {}) {
    this.scene = scene || null;

    // 尺寸与物理核心参数
    this.wheelRadius = BIKE_RIG_CONFIG.wheelRadius;
    this.tireRadius = BIKE_RIG_CONFIG.tireRadius;
    this.bikeRadius = 0.62;
    this.maxNormalSpeed = 12.8;
    this.maxSprintSpeed = 16.5;
    this.accelNormal = 11.8;
    this.accelBoost = 16.0;
    this.maxReverseSpeed = -4.5;
    this.jumpVelocity = 7.8;
    this.gravity = 22.0;

    // 根节点与倾斜车身容器
    this.group = new THREE.Group();
    this.group.name = 'VintageCruiserBicycle';

    const initPos = options.position ?? DEFAULT_POSITION;
    this.group.position.set(
      initPos.x ?? DEFAULT_POSITION.x,
      initPos.y ?? 0,
      initPos.z ?? DEFAULT_POSITION.z
    );
    this.group.rotation.y = options.rotationY ?? 0;

    this.bikeBody = new THREE.Group();
    this.bikeBody.name = 'BicycleBody';
    this.group.add(this.bikeBody);

    // 关键可动部件与 IK 目标锚点
    this.frontWheel = null;
    this.rearWheel = null;
    this.steerPivot = null;
    this.crankPivot = null;
    this.leftPedal = null;
    this.rightPedal = null;
    this.leftGripAnchor = null;
    this.rightGripAnchor = null;
    this.leftPedalAnchor = null;
    this.rightPedalAnchor = null;
    this.bellGroup = null;
    this.bellStriker = null;
    this.basketGroup = null;
    this.rearRackGroup = null;
    this.parkRing = null;
    this._parkRingOuter = null;
    this._parkRingInner = null;

    // 车灯系统引用
    this.isNightMode = false;
    this.headlightGroup = null;
    this.headlightLens = null;
    this.headlightBeam = null;
    this.headlightSpot = null;
    this.headlightTarget = null;
    this.taillightMesh = null;
    this.taillightHalo = null;
    this._brakeGlow = 0;

    // 运动与骑行状态
    this.isMounted = false;
    this.speed = 0;
    this.vy = 0;
    this.isJumping = false;
    this.isDrifting = false;
    this.isBraking = false;
    this.steerAngle = 0;
    this.roll = 0;
    this.pitch = 0;
    this.crankAngle = 0;
    this.crankPhase = 0; // 兼容旧引用别名

    // 次级动态与计时器
    this._animTime = 0;
    this._parkTime = 0;
    this._tailTime = 0;
    this._bellTimer = 0;
    this._joyTimer = 0;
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
    this._lastAccelInput = 0;

    // 小猫挂载与骨骼动画缓存
    this._originalCatParent = null;
    this._cachedCatModel = null;
    this._catBones = null;
    this._catRestTransforms = null;
    this._lastBounds = 37.5;

    // 3D 解析 IK 求解器复用缓存（零每帧 GC 分配）
    // 前肘向后下方微弯，后膝向前上方微弯，严格沿用已验证解剖极向量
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

    // 构建 Pixar 治愈系材质与复古城市巡航单车
    this._materials = this._createMaterials();
    this._buildBicycleGeometry();
    this._buildParkRing();

    // 开启车体阴影（光束/光环不投射阴影）
    this.bikeBody.traverse((obj) => {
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
    const ginghamTex = createGinghamTexture();

    return {
      // 经典湖水绿烤漆车架（轻量 Standard PBR 高光漆面，避免高开销 clearcoat）
      lakeGreen: new THREE.MeshStandardMaterial({
        color: 0x2ea394,
        roughness: 0.22,
        metalness: 0.28,
      }),
      lakeGreenDark: new THREE.MeshStandardMaterial({
        color: 0x207a6f,
        roughness: 0.28,
        metalness: 0.34,
      }),
      // 奶油色全包链罩与点缀漆面
      creamEnamel: new THREE.MeshStandardMaterial({
        color: 0xf7efe0,
        roughness: 0.26,
        metalness: 0.14,
      }),
      // 抛光镀铬金属
      chrome: new THREE.MeshStandardMaterial({
        color: 0xecf1f5,
        roughness: 0.16,
        metalness: 0.92,
      }),
      brushedMetal: new THREE.MeshStandardMaterial({
        color: 0xcbd2d8,
        roughness: 0.34,
        metalness: 0.80,
      }),
      chainDark: new THREE.MeshStandardMaterial({
        color: 0x3b4046,
        roughness: 0.48,
        metalness: 0.72,
      }),
      // 轮胎与米白复古胎壁
      tire: new THREE.MeshStandardMaterial({
        color: 0x272a2e,
        roughness: 0.86,
        metalness: 0.04,
      }),
      whitewall: new THREE.MeshStandardMaterial({
        color: 0xf3ead8,
        roughness: 0.72,
        metalness: 0.02,
      }),
      // 焦糖复古皮革（坐垫、握把、车筐皮带）
      leather: new THREE.MeshStandardMaterial({
        color: 0x8b522a,
        roughness: 0.62,
        metalness: 0.06,
      }),
      leatherDark: new THREE.MeshStandardMaterial({
        color: 0x64381a,
        roughness: 0.68,
        metalness: 0.05,
      }),
      // 暖光黄铜（车铃、铆钉、车头铭牌）
      brass: new THREE.MeshStandardMaterial({
        color: 0xe0aa4f,
        roughness: 0.22,
        metalness: 0.86,
      }),
      // 藤编车筐与奶油格子布
      wicker: new THREE.MeshStandardMaterial({
        color: 0xd4a46a,
        roughness: 0.82,
        metalness: 0.02,
      }),
      wickerDark: new THREE.MeshStandardMaterial({
        color: 0xab7a45,
        roughness: 0.86,
        metalness: 0.02,
      }),
      ginghamCloth: new THREE.MeshStandardMaterial({
        color: ginghamTex ? 0xffffff : 0xf9eedb,
        map: ginghamTex || null,
        roughness: 0.90,
        metalness: 0.0,
        side: THREE.DoubleSide,
      }),
      // 小鱼干与珊瑚红毛线球
      driedFish: new THREE.MeshStandardMaterial({
        color: 0xe7b462,
        roughness: 0.66,
        metalness: 0.04,
      }),
      driedFishFin: new THREE.MeshStandardMaterial({
        color: 0xc98b3e,
        roughness: 0.72,
        metalness: 0.02,
      }),
      coralYarn: new THREE.MeshStandardMaterial({
        color: 0xf06b5c,
        roughness: 0.92,
        metalness: 0.0,
      }),
      coralYarnDark: new THREE.MeshStandardMaterial({
        color: 0xd95143,
        roughness: 0.94,
        metalness: 0.0,
      }),
      // 踏板橡胶与反光片
      pedalRubber: new THREE.MeshStandardMaterial({
        color: 0x2e3237,
        roughness: 0.84,
        metalness: 0.06,
      }),
      amberReflector: new THREE.MeshStandardMaterial({
        color: 0xffae34,
        emissive: 0x553000,
        emissiveIntensity: 0.4,
        roughness: 0.22,
        metalness: 0.1,
      }),
      // 车头大灯发光灯面与光束
      headlightLens: new THREE.MeshStandardMaterial({
        color: 0xfff8e4,
        emissive: 0xffe4a0,
        emissiveIntensity: 0.18,
        roughness: 0.14,
        metalness: 0.08,
      }),
      headlightBeam: new THREE.MeshBasicMaterial({
        color: 0xffe8a8,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
      // 红色尾灯（夜间常亮，按 S 刹车高亮红光）
      tailLight: new THREE.MeshStandardMaterial({
        color: 0xe83b3b,
        emissive: 0xd91818,
        emissiveIntensity: 0.35,
        roughness: 0.20,
        metalness: 0.10,
      }),
      tailLightHalo: new THREE.MeshBasicMaterial({
        color: 0xff3030,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    };
  }

  /**
   * 构建升级版复古车轮：14 根交错辐条 + 米白复古胎壁 + 镀铬轮圈 + 中心轮毂盖
   */
  _createWheel(name, isRear = false) {
    const wheel = new THREE.Group();
    wheel.name = name;
    const m = this._materials;

    const wheelR = BIKE_RIG_CONFIG.wheelRadius; // 0.44
    const tireTube = BIKE_RIG_CONFIG.tireRadius; // 0.055
    const tireMajorR = wheelR - tireTube; // 0.385 -> 最外沿精确等于 0.440

    // 外胎
    const tireGeo = new THREE.TorusGeometry(tireMajorR, tireTube, 16, 44);
    tireGeo.rotateY(Math.PI / 2);
    wheel.add(new THREE.Mesh(tireGeo, m.tire));

    // 双侧米白复古胎壁环
    const wallMajorR = tireMajorR - 0.022;
    const wallGeo = new THREE.TorusGeometry(wallMajorR, 0.017, 10, 40);
    wallGeo.rotateY(Math.PI / 2);
    const wallL = new THREE.Mesh(wallGeo, m.whitewall);
    wallL.position.x = 0.036;
    const wallR = new THREE.Mesh(wallGeo, m.whitewall);
    wallR.position.x = -0.036;
    wheel.add(wallL, wallR);

    // 镀铬金属轮圈
    const rimRadius = tireMajorR - 0.048; // 0.337
    const rimGeo = new THREE.TorusGeometry(rimRadius, 0.017, 12, 44);
    rimGeo.rotateY(Math.PI / 2);
    wheel.add(new THREE.Mesh(rimGeo, m.chrome));

    // 中心轮毂、法兰盘与镀铬轮毂盖（Hub Caps）
    const hubGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.105, 16);
    hubGeo.rotateZ(Math.PI / 2);
    wheel.add(new THREE.Mesh(hubGeo, m.chrome));

    const flangeGeo = new THREE.CylinderGeometry(0.056, 0.056, 0.011, 18);
    flangeGeo.rotateZ(Math.PI / 2);
    const flangeL = new THREE.Mesh(flangeGeo, m.chrome);
    flangeL.position.x = 0.034;
    const flangeR = new THREE.Mesh(flangeGeo, m.chrome);
    flangeR.position.x = -0.034;
    wheel.add(flangeL, flangeR);

    // 双侧圆润中心轮毂盖
    const capGeo = new THREE.SphereGeometry(0.024, 14, 10);
    const capL = new THREE.Mesh(capGeo, m.chrome);
    capL.scale.set(0.62, 1, 1);
    capL.position.x = 0.056;
    const capR = new THREE.Mesh(capGeo, m.chrome);
    capR.scale.set(0.62, 1, 1);
    capR.position.x = -0.056;
    wheel.add(capL, capR);

    // 14 根镀铬辐条（左右法兰交错拉结到轮圈，带轻微切线交错角）
    const spokeCount = 14;
    const hubStartR = 0.044;
    const rimEndR = rimRadius - 0.010;
    for (let i = 0; i < spokeCount; i += 1) {
      const a0 = (i / spokeCount) * Math.PI * 2;
      const side = i % 2 === 0 ? 1 : -1;
      const crossOffset = side * 0.14;
      const pStart = new THREE.Vector3(
        side * 0.032,
        Math.cos(a0) * hubStartR,
        Math.sin(a0) * hubStartR
      );
      const pEnd = new THREE.Vector3(
        side * 0.004,
        Math.cos(a0 + crossOffset) * rimEndR,
        Math.sin(a0 + crossOffset) * rimEndR
      );
      const spoke = createTubeBetween(pStart, pEnd, 0.0038, m.chrome, 6);
      spoke.userData.noShadow = true;
      wheel.add(spoke);
    }

    // 气门嘴细节
    const valve = createTubeBetween(
      new THREE.Vector3(0, rimRadius - 0.01, 0),
      new THREE.Vector3(0, rimRadius - 0.048, 0),
      0.0045,
      m.brass,
      6
    );
    valve.userData.noShadow = true;
    wheel.add(valve);

    // 后轮右侧飞轮齿轮（Freewheel Sprocket）
    if (isRear) {
      const cogGroup = new THREE.Group();
      cogGroup.position.x = -0.048;

      const cogDiscGeo = new THREE.CylinderGeometry(0.046, 0.046, 0.010, 18);
      cogDiscGeo.rotateZ(Math.PI / 2);
      const cogDisc = new THREE.Mesh(cogDiscGeo, m.brushedMetal);
      cogDisc.userData.noShadow = true;
      cogGroup.add(cogDisc);

      const toothGeo = new THREE.BoxGeometry(0.009, 0.011, 0.009);
      for (let t = 0; t < 14; t += 1) {
        const ang = (t / 14) * Math.PI * 2;
        const tooth = new THREE.Mesh(toothGeo, m.chainDark);
        tooth.position.set(0, Math.cos(ang) * 0.048, Math.sin(ang) * 0.048);
        tooth.rotation.x = ang;
        tooth.userData.noShadow = true;
        cogGroup.add(tooth);
      }
      wheel.add(cogGroup);
    }

    return wheel;
  }

  /**
   * 构建弧形复古挡泥板与双侧细镀铬 V 型撑杆（Fender Stays）
   */
  _createFenderWithStays(axlePos, startAngle, arcLength, stayAngles, name) {
    const group = new THREE.Group();
    group.name = name;
    const m = this._materials;

    const fenderR = BIKE_RIG_CONFIG.wheelRadius + 0.028; // 0.468
    const segments = 28;
    const arcPoints = [];
    for (let i = 0; i <= segments; i += 1) {
      const a = startAngle + (i / segments) * arcLength;
      // a = 0 为正上方 (+Y)，正角度向后 (-Z)，负角度向前 (+Z)
      arcPoints.push(
        new THREE.Vector3(
          axlePos.x,
          axlePos.y + Math.cos(a) * fenderR,
          axlePos.z - Math.sin(a) * fenderR
        )
      );
    }

    // 宽弧形烤漆挡泥板（扁椭圆截面效果：主弧管 + 奶油色细中线）
    const curve = new THREE.CatmullRomCurve3(arcPoints);
    const fenderGeo = new THREE.TubeGeometry(curve, 30, 0.032, 10, false);
    // 沿 X 略宽、径向偏薄的挡泥板质感
    const fenderMesh = new THREE.Mesh(fenderGeo, m.lakeGreen);
    group.add(fenderMesh);

    // 奶油色复古装饰细条（贴在挡泥板外背脊）
    const stripePoints = arcPoints.map((pt) => {
      const dir = new THREE.Vector3().subVectors(pt, axlePos).normalize();
      return pt.clone().addScaledVector(dir, 0.025);
    });
    group.add(createCurvedTube(stripePoints, 0.0085, m.creamEnamel, 26, 6));

    // 左右 V 型细镀铬撑杆（Fender Stays）
    const hubL = new THREE.Vector3(axlePos.x + 0.056, axlePos.y, axlePos.z);
    const hubR = new THREE.Vector3(axlePos.x - 0.056, axlePos.y, axlePos.z);
    for (const a of stayAngles) {
      const tipY = axlePos.y + Math.cos(a) * fenderR;
      const tipZ = axlePos.z - Math.sin(a) * fenderR;
      const tipL = new THREE.Vector3(axlePos.x + 0.030, tipY, tipZ);
      const tipR = new THREE.Vector3(axlePos.x - 0.030, tipY, tipZ);
      group.add(
        createTubeBetween(hubL, tipL, 0.0042, m.chrome, 6),
        createTubeBetween(hubR, tipR, 0.0042, m.chrome, 6)
      );
    }

    return group;
  }

  /**
   * 构建奶油色复古全包链罩（Chain Guard）与可见链条感
   */
  _createChainGuard(bbPos, rearAxlePos) {
    const group = new THREE.Group();
    group.name = 'CreamVintageChainGuard';
    const m = this._materials;

    // 在 YZ 平面定义优雅水滴形全包链罩轮廓，再旋转到车身右侧 (-X)
    const dz = rearAxlePos.z - bbPos.z; // -0.72
    const dy = rearAxlePos.y - bbPos.y; // -0.14
    const dist = Math.hypot(dz, dy);
    const slopeAngle = Math.atan2(dy, -dz); // 从前盘到后飞轮的倾角

    const rFront = 0.096;
    const rRear = 0.050;

    // 在局部 2D 平面：原点在五通，+X 指向后轮方向，+Y 向上
    const shape = new THREE.Shape();
    shape.absarc(0, 0, rFront, -Math.PI * 0.5, Math.PI * 0.5, true);
    shape.lineTo(dist, rRear);
    shape.absarc(dist, 0, rRear, Math.PI * 0.5, -Math.PI * 0.5, true);
    shape.closePath();

    const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.026,
      bevelEnabled: true,
      bevelThickness: 0.006,
      bevelSize: 0.006,
      bevelSegments: 3,
      curveSegments: 20,
    });
    // 将 2D (+X->后方-Z, +Y->上方+Y, +Z->厚度) 映射到车体局部系
    extrudeGeo.rotateY(Math.PI / 2);

    const guardPivot = new THREE.Group();
    guardPivot.position.set(-0.088, bbPos.y, bbPos.z);
    guardPivot.rotation.x = slopeAngle;

    const guardMesh = new THREE.Mesh(extrudeGeo, m.creamEnamel);
    guardPivot.add(guardMesh);

    // 链罩表面湖水绿复古装饰细线与镀铬圆徽
    const trimBar = new THREE.Mesh(
      new THREE.BoxGeometry(0.006, 0.016, dist * 0.72),
      m.lakeGreen
    );
    trimBar.position.set(-0.005, 0.008, -dist * 0.44);
    guardPivot.add(trimBar);

    const badge = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.036, 0.008, 18),
      m.chrome
    );
    badge.rotation.z = Math.PI / 2;
    badge.position.set(-0.005, 0, 0);
    guardPivot.add(badge);

    group.add(guardPivot);

    // 内侧真实感上下链条（微微露在链罩内侧与后飞轮之间）
    const chainX = -0.058;
    const topStart = new THREE.Vector3(chainX, bbPos.y + 0.068, bbPos.z - 0.02);
    const topEnd = new THREE.Vector3(chainX, rearAxlePos.y + 0.042, rearAxlePos.z);
    const botStart = new THREE.Vector3(chainX, bbPos.y - 0.068, bbPos.z - 0.02);
    const botEnd = new THREE.Vector3(chainX, rearAxlePos.y - 0.042, rearAxlePos.z);
    group.add(
      createTubeBetween(topStart, topEnd, 0.0065, m.chainDark, 8),
      createTubeBetween(botStart, botEnd, 0.0065, m.chainDark, 8)
    );

    return group;
  }

  /**
   * 构建镀铬复古后货架（紧贴后挡泥板上方并位于猫尾弧线下方，确保零穿模）
   */
  _createRearRack(rearAxlePos, seatCluster) {
    const rack = new THREE.Group();
    rack.name = 'VintageChromeRearRack';
    const m = this._materials;

    // 货架平台位于后轮正上方偏后（z: -0.66 到 -1.04, y ≈ 0.92），猫尾抬升在更高弧线上方
    const deckY = 0.922;
    const zFront = -0.66;
    const zRear = -1.04;
    const halfW = 0.088;

    const fl = new THREE.Vector3(halfW, deckY, zFront);
    const fr = new THREE.Vector3(-halfW, deckY, zFront);
    const bl = new THREE.Vector3(halfW, deckY - 0.012, zRear);
    const br = new THREE.Vector3(-halfW, deckY - 0.012, zRear);

    // 货架外框与圆润尾弧
    rack.add(
      createTubeBetween(fl, bl, 0.0075, m.chrome, 8),
      createTubeBetween(fr, br, 0.0075, m.chrome, 8),
      createTubeBetween(fl, fr, 0.0075, m.chrome, 8),
      createCurvedTube(
        [
          bl,
          new THREE.Vector3(halfW * 0.55, deckY - 0.014, zRear - 0.032),
          new THREE.Vector3(0, deckY - 0.015, zRear - 0.042),
          new THREE.Vector3(-halfW * 0.55, deckY - 0.014, zRear - 0.032),
          br,
        ],
        0.0075,
        m.chrome,
        16,
        8
      )
    );

    // 货架横向承重横条 + 弹簧行李夹
    for (let i = 1; i <= 3; i += 1) {
      const t = i / 4;
      const z = lerp(zFront, zRear, t);
      const y = lerp(deckY, deckY - 0.012, t);
      rack.add(
        createTubeBetween(
          new THREE.Vector3(halfW, y, z),
          new THREE.Vector3(-halfW, y, z),
          0.005,
          m.chrome,
          6
        )
      );
    }

    // 复古弹簧夹（Spring Clamp）
    const clipL = new THREE.Vector3(halfW * 0.62, deckY + 0.014, zFront - 0.06);
    const clipR = new THREE.Vector3(-halfW * 0.62, deckY + 0.014, zFront - 0.06);
    const clipBL = new THREE.Vector3(halfW * 0.52, deckY + 0.004, zRear + 0.06);
    const clipBR = new THREE.Vector3(-halfW * 0.52, deckY + 0.004, zRear + 0.06);
    rack.add(
      createTubeBetween(clipL, clipBL, 0.0045, m.brushedMetal, 6),
      createTubeBetween(clipR, clipBR, 0.0045, m.brushedMetal, 6),
      createTubeBetween(clipBL, clipBR, 0.0045, m.brushedMetal, 6)
    );

    // 双侧斜撑杆连至后轮轴 + 前连接臂连至后上叉
    const axleL = new THREE.Vector3(0.066, rearAxlePos.y, rearAxlePos.z);
    const axleR = new THREE.Vector3(-0.066, rearAxlePos.y, rearAxlePos.z);
    rack.add(
      createTubeBetween(new THREE.Vector3(halfW, deckY - 0.005, -0.84), axleL, 0.0065, m.chrome, 8),
      createTubeBetween(new THREE.Vector3(-halfW, deckY - 0.005, -0.84), axleR, 0.0065, m.chrome, 8),
      createTubeBetween(new THREE.Vector3(halfW, deckY - 0.010, -0.99), axleL, 0.0055, m.chrome, 6),
      createTubeBetween(new THREE.Vector3(-halfW, deckY - 0.010, -0.99), axleR, 0.0055, m.chrome, 6)
    );

    // 优雅前撑臂连接至立管/后上叉（低位走线，绝不触碰猫尾）
    const stayAnchorL = new THREE.Vector3(0.036, seatCluster.y - 0.06, seatCluster.z - 0.22);
    const stayAnchorR = new THREE.Vector3(-0.036, seatCluster.y - 0.06, seatCluster.z - 0.22);
    rack.add(
      createTubeBetween(fl, stayAnchorL, 0.006, m.chrome, 6),
      createTubeBetween(fr, stayAnchorR, 0.006, m.chrome, 6)
    );

    return rack;
  }

  /**
   * 构建镀铬复古圆头大灯（带发光灯面、暖光体积光束与 SpotLight）
   */
  _createHeadlight() {
    const group = new THREE.Group();
    group.name = 'VintageChromeHeadlight';
    const m = this._materials;

    // 子弹头形镀铬灯壳
    const bodyGeo = new THREE.SphereGeometry(0.056, 20, 16);
    const body = new THREE.Mesh(bodyGeo, m.chrome);
    body.scale.set(1.0, 1.0, 1.38);
    group.add(body);

    // 镀铬前帽檐（Visor）
    const bezelGeo = new THREE.TorusGeometry(0.054, 0.007, 10, 24);
    const bezel = new THREE.Mesh(bezelGeo, m.chrome);
    bezel.position.z = 0.056;
    group.add(bezel);

    const visorGeo = new THREE.CylinderGeometry(0.058, 0.056, 0.038, 20, 1, true, -Math.PI * 0.42, Math.PI * 0.84);
    visorGeo.rotateX(Math.PI / 2);
    const visor = new THREE.Mesh(visorGeo, m.chrome);
    visor.position.set(0, 0.004, 0.068);
    group.add(visor);

    // 发光圆灯面
    const lensGeo = new THREE.SphereGeometry(0.051, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5);
    lensGeo.rotateX(Math.PI / 2);
    this.headlightLens = new THREE.Mesh(lensGeo, m.headlightLens);
    this.headlightLens.position.z = 0.048;
    group.add(this.headlightLens);

    // 夜晚/黄昏暖光体积光束（ConeGeometry，不投射阴影）
    const beamLen = 3.2;
    const beamGeo = new THREE.ConeGeometry(0.95, beamLen, 24, 1, true);
    beamGeo.translate(0, -beamLen * 0.5, 0);
    beamGeo.rotateX(-Math.PI / 2 + 0.14);
    this.headlightBeam = new THREE.Mesh(beamGeo, m.headlightBeam);
    this.headlightBeam.position.set(0, -0.005, 0.068);
    this.headlightBeam.visible = false;
    this.headlightBeam.userData.noShadow = true;
    group.add(this.headlightBeam);

    // 仅使用发光灯面 + 体积光锥表现车灯，避免每台自行车增加动态 SpotLight 拖慢渲染
    this.headlightSpot = null;
    this.headlightTarget = null;

    return group;
  }

  /**
   * 构建升级版藤编车筐：奶油格子布内衬 + 探出尾巴的小鱼干 + 珊瑚红毛线球
   */
  _createWovenBasket() {
    const basket = new THREE.Group();
    basket.name = 'UpgradedWovenBasket';
    const m = this._materials;

    const wBot = 0.25;
    const wTop = 0.32;
    const dBot = 0.18;
    const dTop = 0.23;
    const h = 0.19;

    // 筐底
    const bottom = new THREE.Mesh(new THREE.BoxGeometry(wBot, 0.016, dBot), m.wickerDark);
    bottom.position.y = -h * 0.5;
    basket.add(bottom);

    // 5 层交错藤编横带
    const levels = 5;
    for (let i = 0; i < levels; i += 1) {
      const t = (i + 0.5) / levels;
      const y = -h * 0.5 + t * h;
      const w = lerp(wBot, wTop, t);
      const d = lerp(dBot, dTop, t);
      const mat = i % 2 === 0 ? m.wicker : m.wickerDark;
      const stripH = 0.023;
      const thick = 0.012;

      const front = new THREE.Mesh(new THREE.BoxGeometry(w, stripH, thick), mat);
      front.position.set(0, y, d * 0.5);
      const back = new THREE.Mesh(new THREE.BoxGeometry(w, stripH, thick), mat);
      back.position.set(0, y, -d * 0.5);
      const left = new THREE.Mesh(new THREE.BoxGeometry(thick, stripH, d), mat);
      left.position.set(w * 0.5, y, 0);
      const right = new THREE.Mesh(new THREE.BoxGeometry(thick, stripH, d), mat);
      right.position.set(-w * 0.5, y, 0);
      basket.add(front, back, left, right);
    }

    // 竖向藤条加强筋
    for (let i = -2; i <= 2; i += 1) {
      const ratio = i / 2.2;
      const xBot = ratio * wBot * 0.5;
      const xTop = ratio * wTop * 0.5;
      basket.add(
        createTubeBetween(
          new THREE.Vector3(xBot, -h * 0.5, dBot * 0.5),
          new THREE.Vector3(xTop, h * 0.5, dTop * 0.5),
          0.007,
          m.wickerDark,
          6
        ),
        createTubeBetween(
          new THREE.Vector3(xBot, -h * 0.5, -dBot * 0.5),
          new THREE.Vector3(xTop, h * 0.5, -dTop * 0.5),
          0.007,
          m.wickerDark,
          6
        )
      );
    }
    for (let i = -1; i <= 1; i += 1) {
      const ratio = i / 1.4;
      const zBot = ratio * dBot * 0.5;
      const zTop = ratio * dTop * 0.5;
      basket.add(
        createTubeBetween(
          new THREE.Vector3(wBot * 0.5, -h * 0.5, zBot),
          new THREE.Vector3(wTop * 0.5, h * 0.5, zTop),
          0.007,
          m.wickerDark,
          6
        ),
        createTubeBetween(
          new THREE.Vector3(-wBot * 0.5, -h * 0.5, zBot),
          new THREE.Vector3(-wTop * 0.5, h * 0.5, zTop),
          0.007,
          m.wickerDark,
          6
        )
      );
    }

    // 顶部粗藤包边
    const rimY = h * 0.5 + 0.004;
    const rimThick = 0.018;
    const topF = new THREE.Mesh(new THREE.BoxGeometry(wTop + 0.018, rimThick, rimThick), m.wicker);
    topF.position.set(0, rimY, dTop * 0.5);
    const topB = new THREE.Mesh(new THREE.BoxGeometry(wTop + 0.018, rimThick, rimThick), m.wicker);
    topB.position.set(0, rimY, -dTop * 0.5);
    const topL = new THREE.Mesh(new THREE.BoxGeometry(rimThick, rimThick, dTop + 0.018), m.wicker);
    topL.position.set(wTop * 0.5, rimY, 0);
    const topR = new THREE.Mesh(new THREE.BoxGeometry(rimThick, rimThick, dTop + 0.018), m.wicker);
    topR.position.set(-wTop * 0.5, rimY, 0);
    basket.add(topF, topB, topL, topR);

    // 奶油格子布内衬（内胆 + 优雅翻出框边的布褶围边）
    const linerInner = new THREE.Mesh(
      new THREE.BoxGeometry(wBot - 0.014, h - 0.022, dBot - 0.014),
      m.ginghamCloth
    );
    linerInner.position.y = -0.004;
    basket.add(linerInner);

    // 四周翻边格子布裙边
    const cuffH = 0.042;
    const cuffY = rimY - 0.010;
    const cuffF = new THREE.Mesh(new THREE.BoxGeometry(wTop + 0.024, cuffH, 0.010), m.ginghamCloth);
    cuffF.position.set(0, cuffY, dTop * 0.5 + 0.008);
    const cuffB = new THREE.Mesh(new THREE.BoxGeometry(wTop + 0.024, cuffH, 0.010), m.ginghamCloth);
    cuffB.position.set(0, cuffY, -dTop * 0.5 - 0.008);
    const cuffL = new THREE.Mesh(new THREE.BoxGeometry(0.010, cuffH, dTop + 0.024), m.ginghamCloth);
    cuffL.position.set(wTop * 0.5 + 0.008, cuffY, 0);
    const cuffR = new THREE.Mesh(new THREE.BoxGeometry(0.010, cuffH, dTop + 0.024), m.ginghamCloth);
    cuffR.position.set(-wTop * 0.5 - 0.008, cuffY, 0);
    basket.add(cuffF, cuffB, cuffL, cuffR);

    // 探出尾巴的小鱼干（斜插在右侧篮内，分叉小鱼尾俏皮探出筐沿）
    const fishGroup = new THREE.Group();
    fishGroup.name = 'BasketDriedFish';
    fishGroup.position.set(-0.068, 0.088, 0.018);
    fishGroup.rotation.set(0.22, 0.35, 0.42);

    const fishBody = new THREE.Mesh(new THREE.SphereGeometry(0.036, 14, 12), m.driedFish);
    fishBody.scale.set(0.55, 1.85, 0.82);
    fishGroup.add(fishBody);

    // 分叉鱼尾探出顶部
    const tailGeo = new THREE.ConeGeometry(0.028, 0.056, 6);
    const tailUpper = new THREE.Mesh(tailGeo, m.driedFishFin);
    tailUpper.scale.set(0.45, 1, 1.15);
    tailUpper.position.set(0, 0.072, 0.008);
    tailUpper.rotation.set(-0.22, 0, Math.PI);
    const tailLower = new THREE.Mesh(tailGeo, m.driedFishFin);
    tailLower.scale.set(0.45, 0.9, 1.05);
    tailLower.position.set(0, 0.068, -0.012);
    tailLower.rotation.set(0.28, 0, Math.PI);
    fishGroup.add(tailUpper, tailLower);

    // 小背鳍
    const dorsalFin = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.034, 5), m.driedFishFin);
    dorsalFin.scale.set(0.4, 1, 1);
    dorsalFin.position.set(0, 0.018, 0.030);
    dorsalFin.rotation.x = 0.85;
    fishGroup.add(dorsalFin);
    basket.add(fishGroup);

    // 珊瑚红毛线球（带绕线纹理环与俏皮垂落毛线尾）
    const yarnGroup = new THREE.Group();
    yarnGroup.name = 'CoralYarnBall';
    yarnGroup.position.set(0.062, 0.078, 0.015);

    const yarnCore = new THREE.Mesh(new THREE.SphereGeometry(0.058, 18, 14), m.coralYarn);
    yarnGroup.add(yarnCore);

    const wrapAngles = [
      [0.3, 0.1, 0.2],
      [1.1, 0.7, -0.4],
      [-0.6, 1.3, 0.8],
      [0.8, -0.9, 0.5],
      [-1.2, 0.2, -0.6],
    ];
    for (let i = 0; i < wrapAngles.length; i += 1) {
      const [rx, ry, rz] = wrapAngles[i];
      const strand = new THREE.Mesh(
        new THREE.TorusGeometry(0.056, 0.0085, 8, 22),
        i % 2 === 0 ? m.coralYarnDark : m.coralYarn
      );
      strand.rotation.set(rx, ry, rz);
      yarnGroup.add(strand);
    }
    // 垂在筐外的一小截俏皮毛线头
    const yarnTail = createCurvedTube(
      [
        new THREE.Vector3(0.042, 0.020, 0.030),
        new THREE.Vector3(0.075, 0.038, 0.088),
        new THREE.Vector3(0.095, -0.018, 0.105),
      ],
      0.006,
      m.coralYarnDark,
      12,
      6
    );
    yarnGroup.add(yarnTail);
    basket.add(yarnGroup);

    // 两条挂在车把上的焦糖皮革固定带
    const strapGeo = new THREE.BoxGeometry(0.018, 0.055, 0.010);
    const strapL = new THREE.Mesh(strapGeo, m.leather);
    strapL.position.set(0.082, rimY + 0.012, -dTop * 0.5 - 0.008);
    const strapR = new THREE.Mesh(strapGeo, m.leather);
    strapR.position.set(-0.082, rimY + 0.012, -dTop * 0.5 - 0.008);
    basket.add(strapL, strapR);

    // 仅保留筐底投射阴影，其余细碎藤条与装饰品免投阴影以大幅减轻阴影图负担
    basket.traverse((obj) => {
      if (obj.isMesh && obj !== bottom) {
        obj.userData.noShadow = true;
      }
    });

    return basket;
  }

  /**
   * 构建整车：优雅复古低跨步城市车架 + 全包链罩 + 14 辐条车轮 + 后货架 + 车灯 + 升级车筐
   * 严格对齐 BIKE_RIG_CONFIG 的全部零穿模锚点
   */
  _buildBicycleGeometry() {
    const m = this._materials;
    const cfg = BIKE_RIG_CONFIG;

    const wheelY = cfg.wheelRadius; // 0.44
    const rearAxleZ = cfg.rearAxleZ; // -0.82
    const frontAxleZ = cfg.frontAxleZ; // +0.72
    const rearAxlePos = new THREE.Vector3(0, wheelY, rearAxleZ);

    const bbPos = vec3FromArr(cfg.crankCenter); // (0, 0.580, -0.100)
    const seatCluster = vec3FromArr(cfg.seatCluster); // (0, 0.640, -0.200)
    const headTopTube = vec3FromArr(cfg.headTopTube); // (0, 0.720, 0.540)
    const saddleTop = vec3FromArr(cfg.saddleTop); // (0, 0.720, -0.220)

    const headTop = new THREE.Vector3(0, 0.752, 0.532);
    const headBot = new THREE.Vector3(0, 0.550, 0.586);
    const rearAxleL = new THREE.Vector3(0.058, wheelY, rearAxleZ);
    const rearAxleR = new THREE.Vector3(-0.058, wheelY, rearAxleZ);

    // 1. 后轮（带 14 辐条、米白胎壁、中心轮毂盖与右侧飞轮）
    this.rearWheel = this._createWheel('RearWheel', true);
    this.rearWheel.position.copy(rearAxlePos);
    this.bikeBody.add(this.rearWheel);

    // 2. 优雅复古低跨步（Step-Through）湖水绿烤漆车架
    const frameGroup = new THREE.Group();
    frameGroup.name = 'StepThroughCruiserFrame';

    // 头管 + 上下镀铬碗组（Headset Cups）+ 黄铜车头徽标
    frameGroup.add(createTubeBetween(headBot, headTop, 0.026, m.lakeGreen, 16));
    const headsetTop = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.029, 0.018, 16), m.chrome);
    headsetTop.position.copy(headTop);
    headsetTop.rotation.x = 0.26;
    const headsetBot = new THREE.Mesh(new THREE.CylinderGeometry(0.029, 0.032, 0.018, 16), m.chrome);
    headsetBot.position.copy(headBot);
    headsetBot.rotation.x = 0.26;
    const headBadge = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.008, 14), m.brass);
    headBadge.rotation.x = Math.PI / 2 + 0.26;
    headBadge.position.set(0, 0.655, 0.584);
    frameGroup.add(headsetTop, headsetBot, headBadge);

    // 主低跨步曲线下管（柔和 S/U 弧线，从头管下方顺滑下沉再优雅汇入五通，与猫腹留出充裕空间）
    const mainDownTube = createCurvedTube(
      [
        new THREE.Vector3(0, 0.578, 0.576),
        new THREE.Vector3(0, 0.455, 0.365),
        new THREE.Vector3(0, 0.435, 0.130),
        bbPos.clone(),
      ],
      0.023,
      m.lakeGreen,
      32,
      14
    );
    frameGroup.add(mainDownTube);

    // 优雅复古低跨步副曲梁（从 headTopTube 平行下弯再柔顺汇入 seatCluster）
    const stepThroughUpper = createCurvedTube(
      [
        headTopTube.clone(),
        new THREE.Vector3(0, 0.555, 0.360),
        new THREE.Vector3(0, 0.525, 0.115),
        seatCluster.clone(),
      ],
      0.017,
      m.lakeGreen,
      32,
      12
    );
    frameGroup.add(stepThroughUpper);

    // 双弯梁间小巧复古加强短撑
    frameGroup.add(
      createTubeBetween(
        new THREE.Vector3(0, 0.440, 0.260),
        new THREE.Vector3(0, 0.538, 0.260),
        0.010,
        m.lakeGreenDark,
        10
      )
    );

    // 立管段（连接五通与坐管束）+ 坐管镀铬快拆夹
    frameGroup.add(createTubeBetween(bbPos, seatCluster, 0.024, m.lakeGreen, 14));
    const seatClamp = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.024, 16), m.chrome);
    seatClamp.position.copy(seatCluster);
    seatClamp.rotation.x = -0.35;
    frameGroup.add(seatClamp);

    // 五通套筒（Bottom Bracket Shell）
    const bbShell = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.125, 16), m.lakeGreenDark);
    bbShell.rotation.z = Math.PI / 2;
    bbShell.position.copy(bbPos);
    frameGroup.add(bbShell);

    // 后下叉（微弯外扩避开后胎）与后上叉
    frameGroup.add(
      createCurvedTube(
        [
          new THREE.Vector3(0.038, bbPos.y - 0.012, bbPos.z - 0.01),
          new THREE.Vector3(0.068, 0.505, -0.44),
          rearAxleL,
        ],
        0.013,
        m.lakeGreen,
        18,
        10
      ),
      createCurvedTube(
        [
          new THREE.Vector3(-0.038, bbPos.y - 0.012, bbPos.z - 0.01),
          new THREE.Vector3(-0.068, 0.505, -0.44),
          rearAxleR,
        ],
        0.013,
        m.lakeGreen,
        18,
        10
      ),
      createCurvedTube(
        [
          new THREE.Vector3(0.028, seatCluster.y - 0.012, seatCluster.z - 0.01),
          new THREE.Vector3(0.056, 0.575, -0.48),
          rearAxleL,
        ],
        0.0115,
        m.lakeGreen,
        18,
        10
      ),
      createCurvedTube(
        [
          new THREE.Vector3(-0.028, seatCluster.y - 0.012, seatCluster.z - 0.01),
          new THREE.Vector3(-0.056, 0.575, -0.48),
          rearAxleR,
        ],
        0.0115,
        m.lakeGreen,
        18,
        10
      )
    );

    // 后挡泥板 + 双侧细镀铬 V 型撑杆
    const rearFender = this._createFenderWithStays(
      rearAxlePos,
      -0.24,
      Math.PI * 0.76,
      [0.95, 1.72],
      'RearFender'
    );
    frameGroup.add(rearFender);

    // 后挡泥板红色尾灯（带镀铬底座与刹车高亮光晕）
    const tailAngle = 1.24;
    const tailR = cfg.wheelRadius + 0.055;
    const tailPos = new THREE.Vector3(
      0,
      rearAxlePos.y + Math.cos(tailAngle) * tailR,
      rearAxlePos.z - Math.sin(tailAngle) * tailR
    );
    const tailGroup = new THREE.Group();
    tailGroup.name = 'RearTailLight';
    tailGroup.position.copy(tailPos);
    tailGroup.rotation.x = tailAngle - Math.PI * 0.5;

    const tailHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.028, 14), m.chrome);
    tailHousing.rotation.x = Math.PI / 2;
    this.taillightMesh = new THREE.Mesh(new THREE.SphereGeometry(0.021, 14, 10), m.tailLight);
    this.taillightMesh.scale.set(1.0, 1.15, 0.85);
    this.taillightMesh.position.z = -0.014;

    this.taillightHalo = new THREE.Mesh(new THREE.SphereGeometry(0.058, 12, 10), m.tailLightHalo);
    this.taillightHalo.position.z = -0.022;
    this.taillightHalo.userData.noShadow = true;

    tailGroup.add(tailHousing, this.taillightMesh, this.taillightHalo);
    frameGroup.add(tailGroup);

    // 奶油色复古全包链罩 + 内侧链条
    frameGroup.add(this._createChainGuard(bbPos, rearAxlePos));

    // 镀铬复古后货架（确保位于尾巴下方不穿模）
    this.rearRackGroup = this._createRearRack(rearAxlePos, seatCluster);
    frameGroup.add(this.rearRackGroup);

    this.bikeBody.add(frameGroup);

    // 3. 焦糖复古皮坐垫（顶面严格对齐 saddleTop: [0, 0.720, -0.220]）
    const saddleGroup = new THREE.Group();
    saddleGroup.name = 'VintageLeatherSaddle';

    const saddleCenterY = saddleTop.y - 0.032; // 0.688 -> 球顶精确到 0.720
    const saddleCenterZ = saddleTop.z;

    // 镀铬坐杆
    saddleGroup.add(
      createTubeBetween(
        seatCluster,
        new THREE.Vector3(0, saddleCenterY - 0.012, saddleCenterZ),
        0.015,
        m.chrome,
        12
      )
    );

    // 复古宽后窄前皮革坐面
    const saddleRear = new THREE.Mesh(new THREE.SphereGeometry(0.102, 18, 12), m.leather);
    saddleRear.scale.set(1.12, 0.314, 1.05);
    saddleRear.position.set(0, saddleCenterY, saddleCenterZ - 0.012);
    saddleGroup.add(saddleRear);

    const saddleNose = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.064, 0.155, 14), m.leather);
    saddleNose.rotation.x = Math.PI / 2;
    saddleNose.scale.set(1.0, 1.0, 0.48);
    saddleNose.position.set(0, saddleCenterY - 0.002, saddleCenterZ + 0.068);
    saddleGroup.add(saddleNose);

    // 后缘 5 颗复古黄铜铆钉
    for (let i = -2; i <= 2; i += 1) {
      const ang = i * 0.34;
      const rivet = new THREE.Mesh(new THREE.SphereGeometry(0.0065, 8, 6), m.brass);
      rivet.position.set(
        Math.sin(ang) * 0.092,
        saddleCenterY + 0.014,
        saddleCenterZ - 0.012 - Math.cos(ang) * 0.088
      );
      saddleGroup.add(rivet);
    }

    // 坐垫下方双镀铬避震弹簧
    const springGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.042, 10);
    const springL = new THREE.Mesh(springGeo, m.chrome);
    springL.position.set(0.048, saddleCenterY - 0.034, saddleCenterZ - 0.042);
    const springR = new THREE.Mesh(springGeo, m.chrome);
    springR.position.set(-0.048, saddleCenterY - 0.034, saddleCenterZ - 0.042);
    saddleGroup.add(springL, springR);

    this.bikeBody.add(saddleGroup);

    // 4. 牙盘、曲柄与自水平踏板组（严格使用 crankCenter / crankRadius / pedalX / pedalTopOffsetY）
    this.crankPivot = new THREE.Group();
    this.crankPivot.name = 'CrankPivot';
    this.crankPivot.position.copy(bbPos);

    // 带星形镂空感的前大牙盘（右侧 -X）
    const chainringGroup = new THREE.Group();
    chainringGroup.position.x = -0.064;
    const ringOuter = new THREE.Mesh(new THREE.TorusGeometry(0.070, 0.008, 8, 28), m.chrome);
    ringOuter.rotation.y = Math.PI / 2;
    chainringGroup.add(ringOuter);
    for (let i = 0; i < 5; i += 1) {
      const a = (i / 5) * Math.PI * 2;
      chainringGroup.add(
        createTubeBetween(
          new THREE.Vector3(0, 0, 0),
          new THREE.Vector3(0, Math.cos(a) * 0.066, Math.sin(a) * 0.066),
          0.006,
          m.chrome,
          6
        )
      );
    }
    this.crankPivot.add(chainringGroup);

    const crankRadius = cfg.crankRadius; // 0.085
    const pedalX = cfg.pedalX; // 0.145
    const crankArmGeo = new THREE.BoxGeometry(0.015, crankRadius + 0.016, 0.024);

    // 左曲柄（+X，初始向上）与右曲柄（-X，初始向下）
    const leftArm = new THREE.Mesh(crankArmGeo, m.chrome);
    leftArm.position.set(0.086, crankRadius * 0.5, 0);
    const rightArm = new THREE.Mesh(crankArmGeo, m.chrome);
    rightArm.position.set(-0.086, -crankRadius * 0.5, 0);
    this.crankPivot.add(leftArm, rightArm);

    // 左右自水平踏板（带复古琥珀反光片与防滑纹）+ 踏板顶面 IK 锚点
    const buildPedal = (name, xPos, yPos) => {
      const pedal = new THREE.Group();
      pedal.name = name;
      pedal.position.set(xPos, yPos, 0);

      const body = new THREE.Mesh(new THREE.BoxGeometry(0.084, 0.022, 0.066), m.pedalRubber);
      const axlePin = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.095, 8), m.chrome);
      axlePin.rotation.z = Math.PI / 2;
      axlePin.position.x = xPos > 0 ? -0.028 : 0.028;

      const reflF = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.009, 0.006), m.amberReflector);
      reflF.position.z = 0.034;
      const reflB = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.009, 0.006), m.amberReflector);
      reflB.position.z = -0.034;

      const anchor = new THREE.Object3D();
      anchor.name = `${name}IKTarget`;
      anchor.position.set(0, cfg.pedalTopOffsetY, 0);

      pedal.add(body, axlePin, reflF, reflB, anchor);
      return { pedal, anchor };
    };

    const leftP = buildPedal('LeftPedal', pedalX, crankRadius);
    this.leftPedal = leftP.pedal;
    this.leftPedalAnchor = leftP.anchor;
    this.crankPivot.add(this.leftPedal);

    const rightP = buildPedal('RightPedal', -pedalX, -crankRadius);
    this.rightPedal = rightP.pedal;
    this.rightPedalAnchor = rightP.anchor;
    this.crankPivot.add(this.rightPedal);

    this.bikeBody.add(this.crankPivot);

    // 5. 可转向总成（steerPivot）：精致弯曲前叉 + 前轮 + 镀铬把立 + 复古弯把 + 刹车手柄 + 铜车铃 + 复古圆头大灯 + 升级车筐
    const steerPos = vec3FromArr(cfg.steerPivotPosition); // (0, 0, 0.58)
    const frontLocalZ = frontAxleZ - steerPos.z; // +0.14
    const frontAxleLocal = new THREE.Vector3(0, wheelY, frontLocalZ);

    this.steerPivot = new THREE.Group();
    this.steerPivot.name = 'SteerPivot';
    this.steerPivot.position.copy(steerPos);

    // 前轮
    this.frontWheel = this._createWheel('FrontWheel', false);
    this.frontWheel.position.copy(frontAxleLocal);
    this.steerPivot.add(this.frontWheel);

    // 镀铬前叉肩（Fork Crown）与优雅前掠双曲线前叉腿
    const forkCrown = new THREE.Mesh(new THREE.BoxGeometry(0.124, 0.028, 0.046), m.chrome);
    forkCrown.position.set(0, 0.545, 0.008);
    this.steerPivot.add(forkCrown);

    this.steerPivot.add(
      createCurvedTube(
        [
          new THREE.Vector3(0.052, 0.545, 0.008),
          new THREE.Vector3(0.058, 0.480, 0.068),
          new THREE.Vector3(0.058, wheelY, frontLocalZ),
        ],
        0.0135,
        m.lakeGreen,
        16,
        10
      ),
      createCurvedTube(
        [
          new THREE.Vector3(-0.052, 0.545, 0.008),
          new THREE.Vector3(-0.058, 0.480, 0.068),
          new THREE.Vector3(-0.058, wheelY, frontLocalZ),
        ],
        0.0135,
        m.lakeGreen,
        16,
        10
      )
    );

    // 前挡泥板 + 双侧细镀铬 V 型撑杆
    const frontFender = this._createFenderWithStays(
      frontAxleLocal,
      -0.68,
      Math.PI * 0.56,
      [-0.48, 0.85],
      'FrontFender'
    );
    this.steerPivot.add(frontFender);

    // 镀铬鹅颈把立（Quill Stem）
    const stemBase = new THREE.Vector3(0, 0.745, -0.046);
    const stemKnee = new THREE.Vector3(0, 0.922, -0.070);
    const stemClampPos = new THREE.Vector3(0, 0.922, 0.030);
    this.steerPivot.add(
      createCurvedTube(
        [stemBase, new THREE.Vector3(0, 0.895, -0.066), stemKnee, stemClampPos],
        0.0155,
        m.chrome,
        20,
        12
      )
    );
    const stemClamp = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.044, 14), m.chrome);
    stemClamp.rotation.z = Math.PI / 2;
    stemClamp.position.copy(stemClampPos);
    this.steerPivot.add(stemClamp);

    // 优雅复古弯把（精准穿过 leftGripLocal / rightGripLocal，确保刚子前爪稳握把套正中）
    const gripL = vec3FromArr(cfg.leftGripLocal); // (0.195, 0.905, 0.065)
    const gripR = vec3FromArr(cfg.rightGripLocal); // (-0.195, 0.905, 0.065)

    const barMidL = new THREE.Vector3(0.115, 0.926, 0.088);
    const barMidR = new THREE.Vector3(-0.115, 0.926, 0.088);
    const barEndL = new THREE.Vector3(0.242, 0.892, 0.022);
    const barEndR = new THREE.Vector3(-0.242, 0.892, 0.022);

    const handlebarCurve = new THREE.CatmullRomCurve3(
      [barEndR, gripR, barMidR, stemClampPos, barMidL, gripL, barEndL],
      false,
      'catmullrom',
      0.45
    );
    const handlebarMesh = new THREE.Mesh(
      new THREE.TubeGeometry(handlebarCurve, 44, 0.013, 12, false),
      m.chrome
    );
    this.steerPivot.add(handlebarMesh);

    // 左右复古皮革缝线握把（以 gripL / gripR 为正中心对称包裹）
    const gripStartL = new THREE.Vector3().lerpVectors(barMidL, gripL, 0.45);
    const gripStartR = new THREE.Vector3().lerpVectors(barMidR, gripR, 0.45);
    this.steerPivot.add(
      createCurvedTube([gripStartL, gripL, barEndL], 0.0195, m.leatherDark, 14, 12),
      createCurvedTube([gripStartR, gripR, barEndR], 0.0195, m.leatherDark, 14, 12)
    );

    // 握把两端镀铬堵头
    const capGeo = new THREE.SphereGeometry(0.0185, 10, 8);
    const endCapL = new THREE.Mesh(capGeo, m.chrome);
    endCapL.position.copy(barEndL);
    const endCapR = new THREE.Mesh(capGeo, m.chrome);
    endCapR.position.copy(barEndR);
    this.steerPivot.add(endCapL, endCapR);

    // 左右刹车手柄（Brake Levers）+ 优雅刹车走线
    const buildBrakeLever = (side) => {
      const s = side; // +1 左, -1 右
      const leverGroup = new THREE.Group();
      const clampPt = new THREE.Vector3(s * 0.145, 0.918, 0.083);
      const leverClamp = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.022, 10), m.brushedMetal);
      leverClamp.rotation.z = Math.PI / 2;
      leverClamp.position.copy(clampPt);
      leverGroup.add(leverClamp);

      // 弯弧铝合金刹车拉杆（位于握把前方，方便抓握）
      const blade = createCurvedTube(
        [
          new THREE.Vector3(s * 0.150, 0.912, 0.098),
          new THREE.Vector3(s * 0.182, 0.896, 0.114),
          new THREE.Vector3(s * 0.214, 0.884, 0.088),
        ],
        0.0055,
        m.chrome,
        12,
        8
      );
      leverGroup.add(blade);

      // 弧形黑色刹车拉线（顺滑垂向头管）
      const cable = createCurvedTube(
        [
          new THREE.Vector3(s * 0.142, 0.905, 0.092),
          new THREE.Vector3(s * 0.088, 0.805, 0.105),
          new THREE.Vector3(s * 0.028, 0.695, 0.005),
        ],
        0.0032,
        m.tire,
        14,
        6
      );
      leverGroup.add(cable);
      return leverGroup;
    };
    this.steerPivot.add(buildBrakeLever(1), buildBrakeLever(-1));

    // 左右握把实时 IK 目标锚点（精确位于 leftGripLocal / rightGripLocal）
    this.leftGripAnchor = new THREE.Object3D();
    this.leftGripAnchor.name = 'LeftGripIKTarget';
    this.leftGripAnchor.position.copy(gripL);
    this.steerPivot.add(this.leftGripAnchor);

    this.rightGripAnchor = new THREE.Object3D();
    this.rightGripAnchor.name = 'RightGripIKTarget';
    this.rightGripAnchor.position.copy(gripR);
    this.steerPivot.add(this.rightGripAnchor);

    // 复古黄铜车铃（装在右侧车把内侧，支持 ringBell() 动画）
    this.bellGroup = new THREE.Group();
    this.bellGroup.name = 'VintageBrassBell';
    this.bellGroup.position.set(-0.098, 0.946, 0.084);

    const bellBase = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.012, 14), m.chrome);
    const bellDome = new THREE.Mesh(
      new THREE.SphereGeometry(0.028, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.58),
      m.brass
    );
    bellDome.position.y = 0.004;
    const bellKnob = new THREE.Mesh(new THREE.SphereGeometry(0.007, 8, 8), m.brass);
    bellKnob.position.y = 0.033;

    this.bellStriker = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.008, 0.010), m.brass);
    this.bellStriker.position.set(0.024, 0.006, 0.012);
    this.bellStriker.rotation.y = 0.4;

    this.bellGroup.add(bellBase, bellDome, bellKnob, this.bellStriker);
    this.steerPivot.add(this.bellGroup);

    // 镀铬复古圆头大灯（安装在前叉肩前方支架上，位于车筐下方清晰探出）
    this.headlightGroup = this._createHeadlight();
    this.headlightGroup.position.set(0, 0.618, 0.215);
    this.steerPivot.add(this.headlightGroup);

    // 大灯复古镀铬弯支架
    this.steerPivot.add(
      createCurvedTube(
        [
          new THREE.Vector3(0, 0.555, 0.026),
          new THREE.Vector3(0, 0.578, 0.145),
          new THREE.Vector3(0, 0.608, 0.205),
        ],
        0.0065,
        m.chrome,
        12,
        6
      )
    );

    // 升级藤编车筐（奶油格子布内衬 + 小鱼干 + 珊瑚红毛线球）
    this.basketGroup = this._createWovenBasket();
    this.basketGroup.position.set(0, 0.785, 0.205);
    this.steerPivot.add(this.basketGroup);

    // 车筐双镀铬斜撑杆（连至前叉肩）
    this.steerPivot.add(
      createTubeBetween(
        new THREE.Vector3(0.088, 0.692, 0.195),
        new THREE.Vector3(0.048, 0.552, 0.016),
        0.006,
        m.chrome,
        6
      ),
      createTubeBetween(
        new THREE.Vector3(-0.088, 0.692, 0.195),
        new THREE.Vector3(-0.048, 0.552, 0.016),
        0.006,
        m.chrome,
        6
      )
    );

    this.bikeBody.add(this.steerPivot);
  }

  /**
   * 构建停放时地面柔和呼吸的青绿色光环
   */
  _buildParkRing() {
    this.parkRing = new THREE.Group();
    this.parkRing.name = 'ParkRing';
    this.parkRing.position.y = 0.016;

    const outerMat = new THREE.MeshBasicMaterial({
      color: 0x2ee6c5,
      transparent: true,
      opacity: 0.52,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const outerGeo = new THREE.RingGeometry(0.95, 1.12, 48);
    outerGeo.rotateX(-Math.PI / 2);
    this._parkRingOuter = new THREE.Mesh(outerGeo, outerMat);
    this._parkRingOuter.castShadow = false;
    this._parkRingOuter.receiveShadow = false;

    const innerMat = new THREE.MeshBasicMaterial({
      color: 0x7ef7e0,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const innerGeo = new THREE.RingGeometry(0.54, 0.95, 48);
    innerGeo.rotateX(-Math.PI / 2);
    this._parkRingInner = new THREE.Mesh(innerGeo, innerMat);
    this._parkRingInner.castShadow = false;
    this._parkRingInner.receiveShadow = false;

    this.parkRing.add(this._parkRingOuter, this._parkRingInner);
    this.group.add(this.parkRing);
  }

  /**
   * 缓存 14 骨高精刚子骨骼引用与初始旋转/位置（兼容 13/14 骨与旧单节回退）
   */
  _ensureCatBonesCached(catModel) {
    if (!catModel) return null;
    if (this._cachedCatModel === catModel && this._catBones) {
      return this._catBones;
    }

    const find = (name) =>
      typeof catModel.getObjectByName === 'function'
        ? catModel.getObjectByName(name) || null
        : null;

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
      NeckGroup: find('NeckGroup'),
      // 兼容回退节点
      FrontLegL: find('FrontLegL'),
      FrontLegR: find('FrontLegR'),
      HindLegL: find('HindLegL'),
      HindLegR: find('HindLegR'),
      TailPivot: find('TailPivot'),
    };

    const rest = {};
    for (const [key, node] of Object.entries(bones)) {
      rest[key] = captureRestTransform(node);
    }

    this._cachedCatModel = catModel;
    this._catBones = bones;
    this._catRestTransforms = rest;
    return bones;
  }

  _restoreCatRestPose() {
    if (!this._catBones || !this._catRestTransforms) return;
    for (const [key, node] of Object.entries(this._catBones)) {
      const rest = this._catRestTransforms[key];
      if (node && rest) {
        if (node.position) {
          node.position.set(rest.px, rest.py, rest.pz);
        }
        if (node.rotation) {
          node.rotation.order = rest.order;
          node.rotation.set(rest.rx, rest.ry, rest.rz);
        }
        if (node.quaternion) {
          node.quaternion.set(rest.qx, rest.qy, rest.qz, rest.qw);
        }
        if (node.scale) {
          node.scale.set(rest.sx, rest.sy, rest.sz);
        }
      }
    }
  }

  /**
   * 实时解析 3D 二连杆逆运动学（Analytical 3D Two-Bone IK with Pole Vector）
   */
  _solveTwoBoneIK(
    upperBone,
    lowerBone,
    targetWorld,
    defaultUpperToLower,
    pawLocalOffset,
    poleDir,
    bendSign = -1
  ) {
    if (!upperBone || !lowerBone) return;
    const s = this._ikScratch;

    s.targetLocal.copy(targetWorld);
    if (upperBone.parent && typeof upperBone.parent.worldToLocal === 'function') {
      upperBone.parent.worldToLocal(s.targetLocal);
    }

    s.v1.copy(lowerBone.position);
    if (s.v1.lengthSq() < 1e-8) {
      s.v1.copy(defaultUpperToLower);
    }
    s.v2.copy(pawLocalOffset);

    const L1 = s.v1.length();
    const L2 = s.v2.length();
    if (L1 < 1e-6 || L2 < 1e-6) return;

    s.dVec.subVectors(s.targetLocal, upperBone.position);
    const rawDist = s.dVec.length();
    if (rawDist < 1e-6) return;

    const minReach = Math.abs(L1 - L2) + 1e-4;
    const maxReach = L1 + L2 - 1e-4;
    const clampedDist = clamp(rawDist, minReach, maxReach);

    const cosPhi = clamp(
      (clampedDist * clampedDist - L1 * L1 - L2 * L2) / (2 * L1 * L2),
      -1,
      1
    );
    const phi = bendSign * Math.acos(cosPhi);

    const alpha1 = Math.atan2(s.v1.z, s.v1.y);
    const alpha2 = Math.atan2(s.v2.z, s.v2.y);
    const beta = normalizeAngle(alpha1 + phi - alpha2);

    lowerBone.rotation.order = 'XYZ';
    lowerBone.rotation.set(beta, 0, 0);

    const cb = Math.cos(beta);
    const sb = Math.sin(beta);
    s.v2Rot.set(
      s.v2.x,
      s.v2.y * cb - s.v2.z * sb,
      s.v2.y * sb + s.v2.z * cb
    );
    s.pLocal.addVectors(s.v1, s.v2Rot);
    const pLen = s.pLocal.length();
    if (pLen < 1e-6) return;

    s.e1Local.copy(s.pLocal).multiplyScalar(1 / pLen);
    s.e2Local.copy(s.v1).addScaledVector(s.e1Local, -s.v1.dot(s.e1Local));
    if (s.e2Local.lengthSq() < 1e-10) {
      s.fallback.set(0, 0, -1);
      s.e2Local.copy(s.fallback).addScaledVector(s.e1Local, -s.fallback.dot(s.e1Local));
      if (s.e2Local.lengthSq() < 1e-10) {
        s.fallback.set(0, -1, 0);
        s.e2Local.copy(s.fallback).addScaledVector(s.e1Local, -s.fallback.dot(s.e1Local));
      }
    }
    s.e2Local.normalize();
    s.e3Local.crossVectors(s.e1Local, s.e2Local).normalize();

    s.e1Target.copy(s.dVec).multiplyScalar(1 / rawDist);
    s.e2Target.copy(poleDir).addScaledVector(s.e1Target, -poleDir.dot(s.e1Target));
    if (s.e2Target.lengthSq() < 1e-10) {
      s.fallback.set(0, 0, -1);
      s.e2Target.copy(s.fallback).addScaledVector(s.e1Target, -s.fallback.dot(s.e1Target));
      if (s.e2Target.lengthSq() < 1e-10) {
        s.fallback.set(0, -1, 0);
        s.e2Target.copy(s.fallback).addScaledVector(s.e1Target, -s.fallback.dot(s.e1Target));
      }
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

  // ==================== 公共 API ====================

  /**
   * 返回 pos 与自行车中心的水平（XZ）距离
   */
  getMountDistance(pos) {
    if (!pos) return Infinity;
    const dx = (pos.x ?? 0) - this.group.position.x;
    const dz = (pos.z ?? 0) - this.group.position.z;
    return Math.hypot(dx, dz);
  }

  /**
   * 返回自行车世界坐标（THREE.Vector3）
   */
  getPosition() {
    return this.group.position;
  }

  /**
   * 返回自行车当前偏航角（绕 Y 轴）
   */
  getRotationY() {
    return this.group.rotation.y;
  }

  /**
   * 触发复古铜车铃抖动动画，并让刚子开心晃头呼应
   */
  ringBell() {
    this._bellTimer = 0.68;
    this._joyTimer = Math.max(this._joyTimer, 0.55);
  }

  /**
   * 吃小鱼干/得分时触发刚子开心晃头与轻快摇尾反应
   */
  triggerJoy() {
    this._joyTimer = 1.15;
  }

  /**
   * 切换夜晚/黄昏车灯模式（自动点亮圆头大灯暖光束与尾灯常亮红光）
   * @param {boolean} enabled
   */
  setNightMode(enabled) {
    this.isNightMode = Boolean(enabled);
    const m = this._materials;

    if (m.headlightLens) {
      m.headlightLens.emissiveIntensity = this.isNightMode ? 2.6 : 0.16;
    }
    if (this.headlightBeam) {
      this.headlightBeam.visible = this.isNightMode;
      m.headlightBeam.opacity = this.isNightMode ? 0.22 : 0.0;
    }
    if (this.headlightSpot) {
      this.headlightSpot.intensity = this.isNightMode ? 3.8 : 0.0;
    }

    this._updateTailLightMaterial();
  }

  /**
   * 将小猫挂载到自行车坐垫正上方并立即解算首帧 3D IK 与自然坐姿
   */
  mountCat(catModel) {
    if (!catModel) return false;

    this._originalCatParent = catModel.parent || this.scene || null;
    this._ensureCatBonesCached(catModel);

    const [px, py, pz] = BIKE_RIG_CONFIG.catMount.position;
    const [rx, ry, rz] = BIKE_RIG_CONFIG.catMount.rotation;

    this.bikeBody.add(catModel);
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

  /**
   * 将小猫移回场景，安全放置在自行车右侧地面上并无损还原全部骨骼
   */
  dismountCat(catModel, scene, getGroundHeight = null) {
    const targetParent = scene || this._originalCatParent || this.scene;
    const groundAt = (x, z) => (typeof getGroundHeight === 'function' ? getGroundHeight(x, z) : 0);

    if (catModel && targetParent && typeof targetParent.add === 'function') {
      const rightOffset = new THREE.Vector3(-1.15, 0, 0).applyAxisAngle(
        UP_AXIS,
        this.group.rotation.y
      );
      let safeX = this.group.position.x + rightOffset.x;
      let safeZ = this.group.position.z + rightOffset.z;

      if (typeof this._lastBounds === 'number') {
        const limit = Math.max(1, this._lastBounds - 0.5);
        safeX = clamp(safeX, -limit, limit);
        safeZ = clamp(safeZ, -limit, limit);
      }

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
    this.bikeBody.rotation.set(0, 0, 0);
    if (this.steerPivot) this.steerPivot.rotation.y = 0;
    if (this.parkRing) this.parkRing.visible = true;
    this._updateTailLightMaterial();
  }

  /**
   * 每帧更新自行车物理、城市跳台飞跃、碰撞、车灯与刚子全身次级动态 + 3D 双关节 IK
   */
  update(dt, { isMounted = this.isMounted, keys, colliders, ramps = [], bounds, catModel, getGroundHeight = null } = {}) {
    const safeDt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
    this.isMounted = Boolean(isMounted);
    if (typeof bounds === 'number' && Number.isFinite(bounds)) {
      this._lastBounds = bounds;
    }
    const groundAt = (x, z) => (typeof getGroundHeight === 'function' ? getGroundHeight(x, z) : 0);

    this._animTime += safeDt;
    this._updateBellAnimation(safeDt);
    if (this._joyTimer > 0) {
      this._joyTimer = Math.max(0, this._joyTimer - safeDt);
    }

    // 1. 未上车状态：仅更新停放呼吸光环与车体自然回正
    if (!this.isMounted) {
      this._updateParkRing(safeDt);
      this.isBraking = false;
      this._brakeGlow = lerp(this._brakeGlow, 0, dampFactor(10, safeDt));
      this._updateTailLightMaterial();

      if (safeDt > 0) {
        const relax = dampFactor(8, safeDt);
        this.roll = lerp(this.roll, 0, relax);
        this.pitch = lerp(this.pitch, 0, relax);
        this.steerAngle = lerp(this.steerAngle, 0, relax);
        this.bikeBody.rotation.z = this.roll;
        this.bikeBody.rotation.x = this.pitch;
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
        wheelDelta: 0,
        crankAngle: this.crankAngle,
      };
    }

    if (this.parkRing && this.parkRing.visible) {
      this.parkRing.visible = false;
    }

    if (safeDt <= 0) {
      const staticRatio = clamp(Math.abs(this.speed) / this.maxSprintSpeed, 0, 1);
      if (catModel) {
        this._updateCatRidingAnimation(catModel, 0, staticRatio, false, this.isBraking);
      }
      return {
        x: this.group.position.x,
        z: this.group.position.z,
        speed: this.speed,
        speedRatio: staticRatio,
        throttle: this._throttle,
        isMounted: true,
        isAccelerating: false,
        isBraking: this.isBraking,
        isDrifting: this.isDrifting,
        isBoosting: false,
        justBoosted: false,
        isJumping: this.isJumping,
        isFlying: false,
        altitude: 0,
        vy: this.vy,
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
        wheelDelta: 0,
        crankAngle: this.crankAngle,
      };
    }

    this._bumpCooldown = Math.max(0, this._bumpCooldown - safeDt);
    this._rampCooldown = Math.max(0, this._rampCooldown - safeDt);

    // 2. 读取键盘输入
    const forwardDown = isAnyKeyDown(keys, ['KeyW', 'ArrowUp', 'w', 'W']);
    const brakeDown = isAnyKeyDown(keys, ['KeyS', 'ArrowDown', 's', 'S']);
    const leftDown = isAnyKeyDown(keys, ['KeyA', 'ArrowLeft', 'a', 'A']);
    const rightDown = isAnyKeyDown(keys, ['KeyD', 'ArrowRight', 'd', 'D']);
    const shiftDown = isAnyKeyDown(keys, ['ShiftLeft', 'ShiftRight', 'Shift']);
    const spaceDown = isAnyKeyDown(keys, ['Space', ' ']);

    const turnInput = (leftDown ? 1 : 0) - (rightDown ? 1 : 0);

    // 3. 纵向加减速与刹车状态（仅在实际前进滑行且按 S 时触发刹车）
    const maxForward = shiftDown ? this.maxSprintSpeed : this.maxNormalSpeed;
    const isAccelerating = forwardDown && !brakeDown;
    const isBraking = brakeDown && !forwardDown && this.speed > 0.3;
    this.isBraking = isBraking;
    this._lastAccelInput = isAccelerating ? (shiftDown ? 1.35 : 1.0) : (isBraking ? -1.0 : 0);
    const targetThrottle = isAccelerating ? (shiftDown ? 1.0 : 0.78) : 0;
    this._throttle = lerp(this._throttle, targetThrottle, dampFactor(10, safeDt));

    const isBoosting = Boolean(isAccelerating && shiftDown && !this.isJumping);
    const justBoosted = isBoosting && !this._wasBoosting;
    this._wasBoosting = isBoosting;

    if (isAccelerating) {
      const accel = shiftDown ? this.accelBoost : this.accelNormal;
      this.speed = Math.min(maxForward, this.speed + accel * safeDt);
    } else if (brakeDown && !forwardDown) {
      if (this.speed > 0.25) {
        this.speed = Math.max(0, this.speed - 24.5 * safeDt);
      } else {
        this.speed = Math.max(this.maxReverseSpeed, this.speed - 8.5 * safeDt);
      }
    } else {
      const drag = shiftDown ? 3.0 : 4.4;
      if (Math.abs(this.speed) <= drag * safeDt) {
        this.speed = 0;
      } else {
        this.speed -= Math.sign(this.speed) * drag * safeDt;
      }
    }

    if (this.speed > maxForward) {
      this.speed = lerp(this.speed, maxForward, dampFactor(5.5, safeDt));
    }

    // 更新刹车尾灯红光平滑过渡
    const targetBrakeGlow = isBraking ? 1.0 : 0.0;
    this._brakeGlow = lerp(this._brakeGlow, targetBrakeGlow, dampFactor(16, safeDt));
    this._updateTailLightMaterial();

    // 4. 转向、漂移与车身压弯倾斜
    const absSpeed = Math.abs(this.speed);
    const speedRatio = clamp(absSpeed / this.maxSprintSpeed, 0, 1);

    this.isDrifting =
      shiftDown &&
      this.speed > 7.0 &&
      Math.abs(turnInput) > 0.1 &&
      !this.isJumping;

    const maxHandlebarAngle = lerp(0.48, 0.26, speedRatio);
    const targetSteer = turnInput * maxHandlebarAngle;
    this.steerAngle = lerp(this.steerAngle, targetSteer, dampFactor(13, safeDt));
    if (this.steerPivot) {
      this.steerPivot.rotation.y = this.steerAngle;
    }

    if (absSpeed > 0.08) {
      const moveDir = this.speed >= 0 ? 1 : -1;
      const steerAuthority = clamp(absSpeed / 2.6, 0.18, 1.0);
      const driftBoost = this.isDrifting ? 1.28 : 1.0;
      const baseTurnRate = lerp(2.35, 1.85, speedRatio);
      const yawRate = turnInput * moveDir * baseTurnRate * steerAuthority * driftBoost;
      this.group.rotation.y += yawRate * safeDt;
    }

    const leanStrength = this.isDrifting ? 0.38 : 0.26;
    const targetRoll =
      -turnInput * leanStrength * clamp(absSpeed / 6.0, 0, 1) * (this.speed >= 0 ? 1 : -0.4);
    this.roll = lerp(this.roll, targetRoll, dampFactor(10, safeDt));
    this.bikeBody.rotation.z = this.roll;

    // 5. 手动跳跃输入
    let justJumped = false;
    if (spaceDown && !this._spaceWasDown && !this.isJumping) {
      this.vy = this.jumpVelocity;
      this.isJumping = true;
      justJumped = true;
      this._suspVel += 2.2;
      this._squashY = 1.08;
    }
    this._spaceWasDown = spaceDown;

    // 6. 水平位移与障碍物/边界防穿模碰撞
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
      defaultHeight: 4.0,
    });
    let nextX = colRes.nextX;
    let nextZ = colRes.nextZ;
    this.speed = colRes.speed;
    let supportY = colRes.supportY;
    let maxImpactSpeed = colRes.maxImpactSpeed;
    let impactNormal = colRes.impactNormal;

    // 边界限制
    let minX = -this._lastBounds;
    let maxX = this._lastBounds;
    let minZ = -this._lastBounds;
    let maxZ = this._lastBounds;
    if (typeof bounds === 'number' && Number.isFinite(bounds)) {
      minX = -bounds;
      maxX = bounds;
      minZ = -bounds;
      maxZ = bounds;
    } else if (bounds && typeof bounds === 'object') {
      minX = bounds.minX ?? minX;
      maxX = bounds.maxX ?? maxX;
      minZ = bounds.minZ ?? minZ;
      maxZ = bounds.maxZ ?? maxZ;
    }

    let hitBound = false;
    let bnx = 0;
    let bnz = 0;
    if (nextX < minX) {
      nextX = minX;
      hitBound = true;
      bnx = 1;
    } else if (nextX > maxX) {
      nextX = maxX;
      hitBound = true;
      bnx = -1;
    }
    if (nextZ < minZ) {
      nextZ = minZ;
      hitBound = true;
      bnz = 1;
    } else if (nextZ > maxZ) {
      nextZ = maxZ;
      hitBound = true;
      bnz = -1;
    }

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

    // 7. 城市跳台飞跃检测（正向驶过 ramps 区域自动腾空飞跃）
    let rampJumped = false;
    if (
      Array.isArray(ramps) &&
      ramps.length > 0 &&
      !this.isJumping &&
      this._rampCooldown <= 0 &&
      this.speed > 4.5
    ) {
      for (let i = 0; i < ramps.length; i += 1) {
        const ramp = ramps[i];
        const minSpeed = ramp?.minSpeed ?? 4.5;
        if (
          this.speed > minSpeed &&
          isFacingRamp(forwardX, forwardZ, this.speed, ramp) &&
          isPointInRamp(nextX, nextZ, ramp)
        ) {
          const defaultLaunchVy = clamp(9.4 + (this.speed - 4.5) * 0.26, 9.4, 12.2);
          const rampBoost = ramp?.launchVy ?? ramp?.boostVy ?? ramp?.boostY;
          this.vy = typeof rampBoost === 'number' ? Math.max(rampBoost, defaultLaunchVy) : defaultLaunchVy;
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

    // 8. 垂直重力抛物线与平滑上下人行道/展厅台阶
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

    // 弹簧悬架 + 挤压拉伸 + 刹车点头（按速度比例缩放）
    this._suspVel += (-this._suspY * 52 - this._suspVel * 9.0) * safeDt;
    this._suspY = clamp(this._suspY + this._suspVel * safeDt, -0.08, 0.12);
    this._squashY = lerp(this._squashY, 1.0, dampFactor(14, safeDt));
    const xzScale = 1 / Math.sqrt(Math.max(0.85, this._squashY));
    this.bikeBody.position.y = this._suspY;
    this.bikeBody.scale.set(xzScale, this._squashY, xzScale);

    // 跳跃腾空时的抬头/压头俯仰感 + 急刹前俯
    const targetPitch = this.isJumping
      ? clamp(-this.vy * 0.032, -0.24, 0.24)
      : isBraking && this.speed > 1.0
        ? 0.095 * clamp(speedRatio * 1.4, 0.3, 1.0)
        : 0;
    this.pitch = lerp(this.pitch, targetPitch, dampFactor(12, safeDt));
    this.bikeBody.rotation.x = this.pitch;

    // 9. 驱动前后轮、曲柄与自水平踏板旋转
    const distStep = this.speed * safeDt;
    const wheelDelta = distStep / this.wheelRadius;
    if (this.frontWheel) this.frontWheel.rotation.x += wheelDelta;
    if (this.rearWheel) this.rearWheel.rotation.x += wheelDelta;

    const crankDelta = distStep / 0.23;
    this.crankAngle += crankDelta;
    this.crankPhase = this.crankAngle;
    if (this.crankPivot) {
      this.crankPivot.rotation.x = this.crankAngle;
    }
    if (this.leftPedal) this.leftPedal.rotation.x = -this.crankAngle;
    if (this.rightPedal) this.rightPedal.rotation.x = -this.crankAngle;

    // 10. 驱动刚子全身次级动态（呼吸/蹬车摇摆/冲刺前倾/刹车后仰/灵动头部微表情）+ 实时 3D 双关节 IK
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
      wheelDelta,
      crankAngle: this.crankAngle,
    };
  }

  getWheelAnchors() {
    this.group.updateMatrixWorld(true);
    const v = new THREE.Vector3(0, 0.05, BIKE_RIG_CONFIG.rearAxleZ);
    return [this.group.localToWorld(v)];
  }

  _updateTailLightMaterial() {
    const m = this._materials;
    if (!m || !m.tailLight) return;

    const baseEmissive = this.isNightMode ? 1.35 : 0.35;
    const brakeBoost = this._brakeGlow * 2.85;
    m.tailLight.emissiveIntensity = baseEmissive + brakeBoost;

    if (this.taillightHalo && m.tailLightHalo) {
      const haloOpacity = (this.isNightMode ? 0.14 : 0.0) + this._brakeGlow * 0.38;
      this.taillightHalo.visible = haloOpacity > 0.01;
      m.tailLightHalo.opacity = haloOpacity;
      const haloScale = 1.0 + this._brakeGlow * 0.45;
      this.taillightHalo.scale.setScalar(haloScale);
    }
  }

  _updateParkRing(dt) {
    if (!this.parkRing) return;
    this.parkRing.visible = true;
    this._parkTime += dt;

    const wave = 0.5 + 0.5 * Math.sin(this._parkTime * 2.6);
    const scale = lerp(0.95, 1.07, wave);
    this.parkRing.scale.set(scale, 1, scale);

    if (this._parkRingOuter && this._parkRingOuter.material) {
      this._parkRingOuter.material.opacity = lerp(0.32, 0.68, wave);
    }
    if (this._parkRingInner && this._parkRingInner.material) {
      this._parkRingInner.material.opacity = lerp(0.10, 0.28, wave);
    }
  }

  _updateBellAnimation(dt) {
    if (!this.bellGroup || this._bellTimer <= 0) return;
    this._bellTimer = Math.max(0, this._bellTimer - dt);
    const ratio = this._bellTimer / 0.68;
    const shake = Math.sin(this._bellTimer * 70) * 0.24 * ratio;
    this.bellGroup.rotation.z = shake;
    this.bellGroup.rotation.x = shake * 0.45;
    if (this.bellStriker) {
      this.bellStriker.rotation.y = 0.4 + Math.sin(this._bellTimer * 54) * 0.38 * ratio;
    }
    if (this._bellTimer <= 0) {
      this.bellGroup.rotation.set(0, 0, 0);
      if (this.bellStriker) this.bellStriker.rotation.y = 0.4;
    }
  }

  /**
   * 刚子全身次级动态 + 4 肢实时 3D 双关节 IK + 4 节高弧度迎风尾骨
   * 先更新 TorsoGroup 与 HeadGroup 的生命感微动，再刷新世界矩阵并解算四肢 IK，
   * 确保无论呼吸、摇摆、冲刺前倾还是刹车后仰，前爪始终锁死握把、后爪始终锁死踏板！
   */
  _updateCatRidingAnimation(catModel, dt, speedRatio, isAccelerating, isBraking) {
    const bones = this._ensureCatBonesCached(catModel);
    const rest = this._catRestTransforms;
    if (!bones || !rest) return;

    const smoothRate = dt > 0 ? dampFactor(10, dt) : 1;
    const fastSmooth = dt > 0 ? dampFactor(14, dt) : 1;

    // ==================== 1) 躯干蹬车韵律摇摆、呼吸、冲刺前倾与刹车后仰 ====================
    const breathWave = Math.sin(this._animTime * 2.55);
    const pedalWave = Math.sin(this.crankAngle);
    const pedalDouble = Math.sin(this.crankAngle * 2.0);
    const energy = clamp(speedRatio, 0, 1);

    // 骑得越快越有劲：左右微倾 + 上下轻弹 + 呼吸起伏
    const targetTorsoRoll =
      pedalWave * lerp(0.012, 0.082, energy) - this.steerAngle * 0.10;
    const accelPitch = isAccelerating
      ? lerp(0.075, 0.145, energy) * (this._lastAccelInput > 1.1 ? 1.25 : 1.0)
      : isBraking
        ? -0.115 * clamp(Math.abs(this.speed) / 4.5 + 0.35, 0.35, 1.0)
        : 0;
    const jumpTorsoPitch = this.isJumping ? clamp(-this.vy * 0.014, -0.10, 0.10) : 0;
    const targetTorsoPitch = accelPitch + jumpTorsoPitch + breathWave * 0.016;

    this._smoothTorsoRoll = lerp(this._smoothTorsoRoll, targetTorsoRoll, smoothRate);
    this._smoothTorsoPitch = lerp(this._smoothTorsoPitch, targetTorsoPitch, smoothRate);

    if (bones.TorsoGroup && rest.TorsoGroup) {
      const pedalBobY = Math.abs(pedalDouble) * lerp(0.002, 0.016, energy);
      const breathBobY = breathWave * 0.0055;
      bones.TorsoGroup.position.set(
        rest.TorsoGroup.px,
        rest.TorsoGroup.py + pedalBobY + breathBobY,
        rest.TorsoGroup.pz
      );
      bones.TorsoGroup.rotation.x = rest.TorsoGroup.rx + this._smoothTorsoPitch;
      bones.TorsoGroup.rotation.y = rest.TorsoGroup.ry + pedalWave * lerp(0.008, 0.045, energy);
      bones.TorsoGroup.rotation.z = rest.TorsoGroup.rz + this._smoothTorsoRoll;
    }

    // ==================== 2) 灵动头部微表情（提前望向弯道 + 迎风点动 + 跳跃抬头 + 敲铃/吃鱼干开心晃头） ====================
    const joyRatio = clamp(this._joyTimer / 1.15, 0, 1);
    const joyWave = joyRatio > 0 ? Math.sin(this._animTime * 22.0) * joyRatio : 0;
    const joyNod = joyRatio > 0 ? Math.sin(this._animTime * 15.0) * 0.10 * joyRatio : 0;

    // 停驻待机时轻微好奇张望，骑行时顺着转向提前望向弯道
    const idleLookYaw = energy < 0.04 ? Math.sin(this._animTime * 0.9) * 0.10 : 0;
    const targetHeadYaw =
      this.steerAngle * 0.68 + idleLookYaw + joyWave * 0.24;

    // 补偿 catMount.rotation[0] (-0.24) 与躯干前倾，让刚子自然目视前方
    const windNod =
      Math.sin(this.crankAngle * 2.0 - 0.55) * lerp(0.008, 0.045, energy) +
      Math.sin(this._animTime * 5.2) * 0.012 * energy;
    const jumpLookUp = this.isJumping
      ? -0.15 - clamp(this.vy * 0.012, -0.05, 0.12)
      : 0;
    const targetHeadPitch =
      0.18 - this._smoothTorsoPitch * 0.65 + windNod + jumpLookUp + joyNod;

    const targetHeadRoll =
      -this.steerAngle * 0.16 + joyWave * 0.18 - this._smoothTorsoRoll * 0.35;

    this._smoothHeadYaw = lerp(this._smoothHeadYaw, targetHeadYaw, fastSmooth);
    this._smoothHeadPitch = lerp(this._smoothHeadPitch, targetHeadPitch, fastSmooth);
    this._smoothHeadRoll = lerp(this._smoothHeadRoll, targetHeadRoll, fastSmooth);

    if (bones.HeadGroup && rest.HeadGroup) {
      bones.HeadGroup.rotation.x = rest.HeadGroup.rx + this._smoothHeadPitch;
      bones.HeadGroup.rotation.y = rest.HeadGroup.ry + this._smoothHeadYaw;
      bones.HeadGroup.rotation.z = rest.HeadGroup.rz + this._smoothHeadRoll;
    }

    // 同步整车与小猫世界矩阵，保证握把与踏板的世界坐标 100% 最新
    this.group.updateMatrixWorld(true);

    const s = this._ikScratch;

    // ==================== 3) 前肢实时 3D 双关节 IK（向后下方微弯极向量，锁死左右握把） ====================
    if (bones.FrontUpperL && bones.FrontLowerL && this.leftGripAnchor) {
      this.leftGripAnchor.getWorldPosition(s.targetWorld);
      this._solveTwoBoneIK(
        bones.FrontUpperL,
        bones.FrontLowerL,
        s.targetWorld,
        CAT_BONE_DEFAULTS.frontUpperToLower,
        s.pawOffsetFront,
        s.frontPoleL,
        -1
      );
    } else if (bones.FrontLegL && rest.FrontLegL) {
      bones.FrontLegL.rotation.x = rest.FrontLegL.rx - 0.65 - this.steerAngle * 0.15;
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
        -1
      );
    } else if (bones.FrontLegR && rest.FrontLegR) {
      bones.FrontLegR.rotation.x = rest.FrontLegR.rx - 0.65 + this.steerAngle * 0.15;
    }

    // ==================== 4) 后肢实时 3D 双关节 IK（向前上方微弯极向量，360° 精准踩踏） ====================
    if (bones.HindUpperL && bones.HindLowerL && this.leftPedalAnchor) {
      this.leftPedalAnchor.getWorldPosition(s.targetWorld);
      this._solveTwoBoneIK(
        bones.HindUpperL,
        bones.HindLowerL,
        s.targetWorld,
        CAT_BONE_DEFAULTS.hindUpperToLower,
        s.pawOffsetHind,
        s.hindPoleL,
        1
      );
    } else if (bones.HindLegL && rest.HindLegL) {
      bones.HindLegL.rotation.x = rest.HindLegL.rx - 0.22 + Math.sin(this.crankAngle) * 0.42;
    }

    if (bones.HindUpperR && bones.HindLowerR && this.rightPedalAnchor) {
      this.rightPedalAnchor.getWorldPosition(s.targetWorld);
      this._solveTwoBoneIK(
        bones.HindUpperR,
        bones.HindLowerR,
        s.targetWorld,
        CAT_BONE_DEFAULTS.hindUpperToLower,
        s.pawOffsetHind,
        s.hindPoleR,
        1
      );
    } else if (bones.HindLegR && rest.HindLegR) {
      bones.HindLegR.rotation.x =
        rest.HindLegR.rx - 0.22 + Math.sin(this.crankAngle + Math.PI) * 0.42;
    }

    // ==================== 5) 4 节尾骨基准抬升 + 迎风波浪摆动 + 开心加速摇尾 ====================
    const joyTailBoost = joyRatio * 5.5;
    const tailFreq = lerp(3.4, 13.0, energy) + joyTailBoost;
    this._tailTime += tailFreq * dt;

    const tailAmp = lerp(0.11, 0.28, energy) + joyRatio * 0.18;
    const windLift = lerp(0.02, 0.16, energy) + (this.isJumping ? 0.12 : 0);

    const tailBones = [
      ['TailBone0', bones.TailBone0],
      ['TailBone1', bones.TailBone1],
      ['TailBone2', bones.TailBone2],
      ['TailBone3', bones.TailBone3],
    ];

    let hasSegmentedTail = false;
    for (let i = 0; i < tailBones.length; i += 1) {
      const [key, bone] = tailBones[i];
      const base = rest[key];
      if (!bone || !base) continue;
      hasSegmentedTail = true;

      const lag = i * 0.65;
      const segWeight = 0.65 + i * 0.24;
      const waveY = Math.sin(this._tailTime - lag) * tailAmp * segWeight;
      const waveX = Math.cos(this._tailTime * 0.85 - lag) * tailAmp * 0.22 * segWeight;

      bone.rotation.x = base.rx + TAIL_BASE_LIFT[i] + windLift * (0.35 + i * 0.14) + waveX;
      bone.rotation.y = base.ry + TAIL_BASE_YAW[i] + waveY - this.steerAngle * 0.16;
      bone.rotation.z = base.rz + waveY * 0.28;
    }

    if (!hasSegmentedTail && bones.TailPivot && rest.TailPivot) {
      const sway = Math.sin(this._tailTime) * lerp(0.24, 0.56, energy);
      bones.TailPivot.rotation.x = rest.TailPivot.rx + TAIL_BASE_LIFT[0] * 0.65 + windLift;
      bones.TailPivot.rotation.y = rest.TailPivot.ry + TAIL_BASE_YAW[0] + sway - this.steerAngle * 0.22;
      bones.TailPivot.rotation.z = rest.TailPivot.rz + sway * 0.24;
    }
  }
}
