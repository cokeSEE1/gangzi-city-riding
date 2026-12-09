import * as THREE from 'three';
import { FEATURE_FLAGS, WORLD_CONFIG } from '../config/world.config.js';
import { ShadowController } from '../world/ShadowController.js';
import { HeightSystem } from '../world/HeightSystem.js';
import { createChengduWorld } from './createChengduWorld.js';

/**
 * 《刚子城市骑行 3D》地图入口
 * - 默认加载 1000×1000m 成都城市大世界（createChengduWorld）
 * - 支持 ?legacy=1 一键切回旧版 200×200 阳光外卖大都市
 */
export function createWorld(scene) {
  if (!FEATURE_FLAGS.useLegacyMap) {
    return createChengduWorld(scene);
  }
  const WORLD_SIZE = 200;
  const BOUNDS = 92.0;
  const PLAZA_RADIUS = 11.0;
  const FOUNTAIN_POS = { x: 16.0, z: -16.0 };

  const colliders = [];
  const ramps = [];
  const heightSystem = new HeightSystem();
  function addGroundZone(zone) {
    heightSystem.addGroundZone(zone);
  }
  function addBridgeVolume(volume) {
    heightSystem.addBridgeVolume(volume);
  }

  const worldRoot = new THREE.Group();
  worldRoot.name = 'SunnyDeliveryMetropolis';
  scene.add(worldRoot);

  // =========================================================================
  // 1. 程序化 Canvas 纹理工具
  // =========================================================================
  function createCanvasTexture(width, height, drawFn, repeatX = 1, repeatY = 1) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    drawFn(ctx, width, height);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = 4;
    return tex;
  }

  const asphaltTex = createCanvasTexture(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#878683';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 2400; i++) {
        const x = (i * 73) % w;
        const y = ((i * 137) + Math.floor(i / 19) * 11) % h;
        const shade = 122 + ((i * 29) % 26);
        ctx.fillStyle = `rgb(${shade}, ${shade - 1}, ${shade - 3})`;
        ctx.fillRect(x, y, 2, 2);
      }
    },
    30,
    30
  );

  const sidewalkTex = createCanvasTexture(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#efe3cf';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#dfd0b8';
      ctx.lineWidth = 3;
      for (let x = 0; x <= w; x += 64) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
      }
      for (let y = 0; y <= h; y += 64) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      }
    },
    8,
    8
  );

  const plazaTex = createCanvasTexture(
    512,
    512,
    (ctx, w, h) => {
      const cx = w / 2, cy = h / 2;
      ctx.fillStyle = '#f5ead6';
      ctx.fillRect(0, 0, w, h);
      for (const ring of [
        { r: 245, color: '#e6d5ba' },
        { r: 222, color: '#f7eedc' },
        { r: 165, color: '#eddcc1' },
        { r: 148, color: '#faf3e4' },
        { r: 80, color: '#f2dfbf' },
        { r: 64, color: '#fbf5e8' }
      ]) {
        ctx.beginPath(); ctx.arc(cx, cy, ring.r, 0, Math.PI * 2); ctx.fillStyle = ring.color; ctx.fill();
      }
      ctx.strokeStyle = 'rgba(196, 175, 145, 0.55)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * 64, cy + Math.sin(a) * 64);
        ctx.lineTo(cx + Math.cos(a) * 245, cy + Math.sin(a) * 245);
        ctx.stroke();
      }
      ctx.fillStyle = '#f2c777';
      ctx.beginPath(); ctx.arc(cx, cy, 24, 0, Math.PI * 2); ctx.fill();
    },
    1,
    1
  );

  const rampStripeTex = createCanvasTexture(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#f8c93e';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#2d3138';
      for (let i = -h; i < w + h; i += 64) {
        ctx.beginPath();
        ctx.moveTo(i, 0); ctx.lineTo(i + 32, 0); ctx.lineTo(i + 32 - h, h); ctx.lineTo(i - h, h);
        ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = '#d49448';
      ctx.fillRect(0, 0, 14, h);
      ctx.fillRect(w - 14, 0, 14, h);
    },
    1,
    1
  );

  function createBuildingPlaqueTexture(title, subtitle, accentHex) {
    return createCanvasTexture(
      512,
      128,
      (ctx, w, h) => {
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = accentHex;
        ctx.fillRect(0, 0, 18, h);
        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = 5;
        ctx.strokeRect(6, 6, w - 12, h - 12);

        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = 'bold 46px "PingFang SC", "Microsoft YaHei", sans-serif';
        ctx.fillText(title, w / 2 + 6, h * 0.42);
        ctx.fillStyle = '#cbd5e1';
        ctx.font = '600 22px "PingFang SC", sans-serif';
        ctx.fillText(subtitle, w / 2 + 6, h * 0.78);
      },
      1,
      1
    );
  }

  function createSkyTexture(topHex, midHex, bottomHex) {
    const tex = createCanvasTexture(
      32,
      256,
      (ctx, w, h) => {
        const grad = ctx.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0.0, topHex);
        grad.addColorStop(0.52, midHex);
        grad.addColorStop(0.82, bottomHex);
        grad.addColorStop(1.0, bottomHex);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
      },
      1,
      1
    );
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  const skyDayTex = createSkyTexture('#55a8f5', '#9cd8ff', '#fff2dc');
  const skySunsetTex = createSkyTexture('#3b4675', '#d97b6c', '#ffd08a');

  // =========================================================================
  // 2. 天空、灯光与雾效（覆盖 200×200 大地图）
  // =========================================================================
  scene.background = new THREE.Color(0x98d8ff);
  const fog = new THREE.Fog(0xcdeaff, 72, 210);
  scene.fog = fog;

  const skyMat = new THREE.MeshBasicMaterial({ map: skyDayTex, side: THREE.BackSide, depthWrite: false, fog: false });
  worldRoot.add(new THREE.Mesh(new THREE.SphereGeometry(195, 24, 16), skyMat));

  const sunDiscMat = new THREE.MeshBasicMaterial({ color: 0xfff8d6, fog: false });
  const sunDisc = new THREE.Mesh(new THREE.SphereGeometry(6.5, 16, 16), sunDiscMat);
  sunDisc.position.set(78, 86, 54);
  worldRoot.add(sunDisc);

  const hemiLight = new THREE.HemisphereLight(0xc2e8ff, 0xe8d5b8, 0.88);
  hemiLight.position.set(0, 60, 0);
  worldRoot.add(hemiLight);

  const sunDirOffset = new THREE.Vector3(48, 72, 38);
  const sunLight = new THREE.DirectionalLight(0xfff7e6, 1.42);
  sunLight.position.copy(sunDirOffset);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.width = WORLD_CONFIG.shadow.mapSize;
  sunLight.shadow.mapSize.height = WORLD_CONFIG.shadow.mapSize;
  sunLight.shadow.bias = -0.00025;
  sunLight.shadow.normalBias = 0.012;
  worldRoot.add(sunLight);
  worldRoot.add(sunLight.target);
  const shadowController = new ShadowController(sunLight, WORLD_CONFIG.shadow);
  shadowController.setSunDirection(sunDirOffset);

  const sharedMats = {
    asphalt: new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: 0.92, metalness: 0.02 }),
    sidewalk: new THREE.MeshStandardMaterial({ map: sidewalkTex, roughness: 0.86, metalness: 0.02 }),
    curb: new THREE.MeshStandardMaterial({ color: 0xdccbb0, roughness: 0.88 }),
    plaza: new THREE.MeshStandardMaterial({ map: plazaTex, roughness: 0.82 }),
    roadWhite: new THREE.MeshStandardMaterial({ color: 0xfbf9f3, roughness: 0.72 }),
    stoneLight: new THREE.MeshStandardMaterial({ color: 0xece2d0, roughness: 0.82 }),
    stoneMid: new THREE.MeshStandardMaterial({ color: 0xd8cab2, roughness: 0.86 }),
    grass: new THREE.MeshStandardMaterial({ color: 0x84c973, roughness: 0.88 }),
    foliageA: new THREE.MeshStandardMaterial({ color: 0x6ec06b, roughness: 0.82 }),
    foliageB: new THREE.MeshStandardMaterial({ color: 0x8ad173, roughness: 0.82 }),
    foliageC: new THREE.MeshStandardMaterial({ color: 0x58ab63, roughness: 0.84 }),
    trunk: new THREE.MeshStandardMaterial({ color: 0x8c6244, roughness: 0.92 }),
    darkIron: new THREE.MeshStandardMaterial({ color: 0x35454d, roughness: 0.55, metalness: 0.4 }),
    woodWarm: new THREE.MeshStandardMaterial({ color: 0xc98b52, roughness: 0.82 }),
    water: new THREE.MeshStandardMaterial({ color: 0x76d6e8, roughness: 0.16, metalness: 0.08, transparent: true, opacity: 0.86 }),
    ripple: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }),
    droplet: new THREE.MeshStandardMaterial({ color: 0xd9f7ff, roughness: 0.15, transparent: true, opacity: 0.85 }),
    cloud: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, emissive: 0xfff8ee, emissiveIntensity: 0.12 }),
    lampBulb: new THREE.MeshStandardMaterial({ color: 0xfff4d6, emissive: 0xffc663, emissiveIntensity: 0.12, roughness: 0.25 }),
    headlight: new THREE.MeshStandardMaterial({ color: 0xfff8dc, emissive: 0xffe296, emissiveIntensity: 0.2, roughness: 0.2 }),
    rampTop: new THREE.MeshStandardMaterial({ map: rampStripeTex, roughness: 0.7 }),
    rampSide: new THREE.MeshStandardMaterial({ color: 0xd4964c, roughness: 0.82 }),
    tire: new THREE.MeshStandardMaterial({ color: 0x2d3238, roughness: 0.85 }),
    busGlass: new THREE.MeshStandardMaterial({ color: 0x78b2cc, roughness: 0.18, metalness: 0.15 })
  };

  const windowMats = [
    new THREE.MeshStandardMaterial({ color: 0x5c859e, emissive: 0xffba52, emissiveIntensity: 0.0, roughness: 0.22, metalness: 0.12 }),
    new THREE.MeshStandardMaterial({ color: 0x6791aa, emissive: 0xffcc70, emissiveIntensity: 0.0, roughness: 0.24, metalness: 0.12 }),
    new THREE.MeshStandardMaterial({ color: 0x537b92, emissive: 0xffa640, emissiveIntensity: 0.0, roughness: 0.22, metalness: 0.12 })
  ];

  const sunsetPointLights = [];
  // 仅保留 1 盏中心广场暖光 PointLight，避免多盏动态点光源拖慢全场景片元着色器
  const plazaSunsetLight = new THREE.PointLight(0xffb85c, 0.0, 48, 1.4);
  plazaSunsetLight.position.set(0, 8, 0);
  worldRoot.add(plazaSunsetLight);
  sunsetPointLights.push(plazaSunsetLight);

  // =========================================================================
  // 3. 200×200 多环道路与街区人行道底板
  // =========================================================================
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE), sharedMats.asphalt);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  worldRoot.add(ground);

  const plazaDisc = new THREE.Mesh(new THREE.CylinderGeometry(PLAZA_RADIUS, PLAZA_RADIUS + 0.25, 0.06, 48), sharedMats.plaza);
  plazaDisc.position.set(0, 0.015, 0);
  plazaDisc.receiveShadow = true;
  worldRoot.add(plazaDisc);

  const plazaRim = new THREE.Mesh(new THREE.RingGeometry(PLAZA_RADIUS - 0.35, PLAZA_RADIUS + 0.2, 48), sharedMats.curb);
  plazaRim.rotation.x = -Math.PI / 2;
  plazaRim.position.y = 0.048;
  worldRoot.add(plazaRim);

  // 街区人行道板（内环 4 块 + 中环 12 块 + 外围 16 块，精准避开 x=0, z=0, ±32, ±66 道路）
  const sidewalkBoxGeo = new THREE.BoxGeometry(1, 0.14, 1);
  const blockRanges = [
    [-96, -71],
    [-61, -37],
    [-27, -5.4],
    [5.4, 27],
    [37, 61],
    [71, 96]
  ];
  for (const [x0, x1] of blockRanges) {
    for (const [z0, z1] of blockRanges) {
      const cx = (x0 + x1) * 0.5;
      const cz = (z0 + z1) * 0.5;
      const bw = x1 - x0;
      const bd = z1 - z0;
      // 内环 4 块略缩角以留出半径 11m 的中央广场
      const slab = new THREE.Mesh(sidewalkBoxGeo, sharedMats.sidewalk);
      slab.scale.set(bw, 1, bd);
      slab.position.set(cx, 0.07, cz);
      slab.receiveShadow = true;
      worldRoot.add(slab);
    }
  }

  // 道路白色虚线与斑马线（单次 InstancedMesh）
  const roadMarks = [];
  const pushMark = (x, z, w, d) => roadMarks.push({ x, z, w, d });

  // 十字主干道虚线
  for (let c = -88; c <= 88; c += 7) {
    if (Math.abs(c) < 13 || Math.abs(Math.abs(c) - 32) < 6 || Math.abs(Math.abs(c) - 66) < 6) continue;
    pushMark(c, 0, 2.8, 0.24);
    pushMark(0, c, 0.24, 2.8);
  }
  // 内环 (±32) 与外环 (±66) 虚线
  for (const ring of [32, 66]) {
    for (let c = -ring + 7; c <= ring - 7; c += 7) {
      if (Math.abs(c) < 6 || (ring === 66 && Math.abs(Math.abs(c) - 32) < 6)) continue;
      pushMark(c, -ring, 2.6, 0.22);
      pushMark(c, ring, 2.6, 0.22);
      pushMark(-ring, c, 0.22, 2.6);
      pushMark(ring, c, 0.22, 2.6);
    }
  }

  function addCrosswalk(cx, cz, horiz, width = 8.8) {
    for (let i = 0; i < 6; i++) {
      const off = -(width - 1.4) * 0.5 + (i / 5) * (width - 1.4);
      if (horiz) pushMark(cx, cz + off, 2.6, 0.58);
      else pushMark(cx + off, cz, 0.58, 2.6);
    }
  }
  addCrosswalk(0, -12.8, false);
  addCrosswalk(0, 12.8, false);
  addCrosswalk(-12.8, 0, true);
  addCrosswalk(12.8, 0, true);
  for (const r of [32, 66]) {
    addCrosswalk(0, -r + 5.8, false); addCrosswalk(0, -r - 5.8, false);
    addCrosswalk(0, r - 5.8, false); addCrosswalk(0, r + 5.8, false);
    addCrosswalk(-r + 5.8, 0, true); addCrosswalk(-r - 5.8, 0, true);
    addCrosswalk(r - 5.8, 0, true); addCrosswalk(r + 5.8, 0, true);
  }

  const markGeo = new THREE.PlaneGeometry(1, 1);
  markGeo.rotateX(-Math.PI / 2);
  const roadMarkInst = new THREE.InstancedMesh(markGeo, sharedMats.roadWhite, roadMarks.length);
  roadMarkInst.receiveShadow = true;
  const dummy = new THREE.Object3D();
  roadMarks.forEach((m, i) => {
    dummy.position.set(m.x, 0.03, m.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(m.w, 1, m.d);
    dummy.updateMatrix();
    roadMarkInst.setMatrixAt(i, dummy.matrix);
  });
  roadMarkInst.instanceMatrix.needsUpdate = true;
  worldRoot.add(roadMarkInst);

  // =========================================================================
  // 4. 喷泉小广场（位于东北内街区 (16, -16)）
  // =========================================================================
  const fountainGroup = new THREE.Group();
  fountainGroup.position.set(FOUNTAIN_POS.x, 0.14, FOUNTAIN_POS.z);
  worldRoot.add(fountainGroup);

  const fountainPad = new THREE.Mesh(new THREE.CylinderGeometry(5.0, 5.2, 0.05, 32), sharedMats.plaza);
  fountainPad.position.y = 0.02;
  fountainPad.receiveShadow = true;
  fountainGroup.add(fountainPad);

  const basinOuter = new THREE.Mesh(new THREE.CylinderGeometry(2.55, 2.75, 0.62, 16), sharedMats.stoneLight);
  basinOuter.position.y = 0.31;
  basinOuter.castShadow = true;
  fountainGroup.add(basinOuter);

  const basinRim = new THREE.Mesh(new THREE.TorusGeometry(2.52, 0.14, 10, 24), sharedMats.stoneMid);
  basinRim.rotation.x = Math.PI / 2;
  basinRim.position.y = 0.64;
  fountainGroup.add(basinRim);

  const fountainWater = new THREE.Mesh(new THREE.CylinderGeometry(2.38, 2.38, 0.08, 24), sharedMats.water);
  fountainWater.position.y = 0.56;
  fountainGroup.add(fountainWater);

  const pillar1 = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.58, 1.35, 12), sharedMats.stoneMid);
  pillar1.position.y = 1.15;
  fountainGroup.add(pillar1);

  const bowl2 = new THREE.Mesh(new THREE.CylinderGeometry(1.32, 0.52, 0.38, 16), sharedMats.stoneLight);
  bowl2.position.y = 1.78;
  fountainGroup.add(bowl2);

  const pillar2 = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.32, 0.85, 12), sharedMats.stoneMid);
  pillar2.position.y = 2.35;
  fountainGroup.add(pillar2);

  const bowl3 = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.28, 0.28, 14), sharedMats.stoneLight);
  bowl3.position.y = 2.72;
  fountainGroup.add(bowl3);

  const rippleRings = [];
  const rippleGeo = new THREE.RingGeometry(0.32, 0.42, 24);
  rippleGeo.rotateX(-Math.PI / 2);
  for (let i = 0; i < 3; i++) {
    const mat = sharedMats.ripple.clone();
    const ring = new THREE.Mesh(rippleGeo, mat);
    ring.position.y = 0.615 + i * 0.004;
    fountainGroup.add(ring);
    rippleRings.push({ mesh: ring, mat, phase: i / 3 });
  }

  const waterDrops = [];
  const dropGeo = new THREE.SphereGeometry(0.085, 7, 6);
  for (let i = 0; i < 18; i++) {
    const drop = new THREE.Mesh(dropGeo, sharedMats.droplet);
    fountainGroup.add(drop);
    waterDrops.push({ mesh: drop, angle: (i / 18) * Math.PI * 2, phase: (i * 0.19) % 1, speed: 0.72 + (i % 4) * 0.1, reach: 0.85 + (i % 3) * 0.48 });
  }

  colliders.push({ x: FOUNTAIN_POS.x, z: FOUNTAIN_POS.z, radius: 2.8, height: 3.2, standable: false });

  // =========================================================================
  // 5. 8 栋具名外卖收餐楼栋（带超大中文楼栋门牌）+ 外围城市天际线建筑
  // =========================================================================
  const pastelPalette = {
    cream: new THREE.MeshStandardMaterial({ color: 0xfff5e4, roughness: 0.85 }),
    pink: new THREE.MeshStandardMaterial({ color: 0xf2a89b, roughness: 0.85 }),
    mint: new THREE.MeshStandardMaterial({ color: 0xa6dec4, roughness: 0.85 }),
    brick: new THREE.MeshStandardMaterial({ color: 0xde7e6b, roughness: 0.86 }),
    yellow: new THREE.MeshStandardMaterial({ color: 0xfce092, roughness: 0.84 }),
    sky: new THREE.MeshStandardMaterial({ color: 0xb8d8f0, roughness: 0.82 }),
    peach: new THREE.MeshStandardMaterial({ color: 0xf7c29c, roughness: 0.85 }),
    slate: new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.78 })
  };

  const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  const windowGeo = new THREE.PlaneGeometry(1.1, 1.35);
  const windowFrameGeo = new THREE.BoxGeometry(1.22, 1.48, 0.08);
  const bushGeo = new THREE.DodecahedronGeometry(0.65, 1);

  // 所有建筑窗户与窗框统一收集后用 InstancedMesh 合批（4,800+ draw calls -> 4 draw calls）
  const windowFrameTransforms = [];
  const windowPaneTransforms = [[], [], []];

  function createBuilding(cfg) {
    const { x, z, w, d, h, palette, plaque = null, plaqueSide = 'S', accent = '#38bdf8' } = cfg;
    const group = new THREE.Group();
    group.position.set(x, 0.14, z);
    worldRoot.add(group);

    // 基座
    const plinth = new THREE.Mesh(unitBoxGeo, sharedMats.stoneMid);
    plinth.scale.set(w + 0.3, 0.7, d + 0.3);
    plinth.position.y = 0.35;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    group.add(plinth);

    // 主体
    const body = new THREE.Mesh(unitBoxGeo, pastelPalette[palette] || pastelPalette.cream);
    body.scale.set(w, h, d);
    body.position.y = h / 2 + 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    const topY = h + 0.5;
    const cornice = new THREE.Mesh(unitBoxGeo, sharedMats.stoneLight);
    cornice.scale.set(w + 0.4, 0.36, d + 0.4);
    cornice.position.y = topY + 0.15;
    group.add(cornice);

    // 屋顶绿植
    const roofGrass = new THREE.Mesh(unitBoxGeo, sharedMats.grass);
    roofGrass.scale.set(w - 1.4, 0.16, d - 1.4);
    roofGrass.position.y = topY + 0.35;
    group.add(roofGrass);
    for (let i = -1; i <= 1; i++) {
      const bush = new THREE.Mesh(bushGeo, i === 0 ? sharedMats.foliageB : sharedMats.foliageA);
      bush.position.set(i * w * 0.25, topY + 0.78, (i % 2 === 0 ? 1 : -1) * d * 0.16);
      group.add(bush);
    }

    // 窗户网格（收集变换矩阵，稍后统一 InstancedMesh 合批）
    const floors = Math.max(2, Math.floor((h - 1.8) / 2.9));
    const colsX = Math.max(2, Math.floor(w / 2.6));
    const colsZ = Math.max(2, Math.floor(d / 2.6));
    for (let f = 0; f < floors; f++) {
      const wy = 3.2 + f * 2.85;
      if (wy > topY - 1.0) break;
      const worldY = 0.14 + wy;
      for (let c = 0; c < colsX; c++) {
        const wx = -((colsX - 1) * 2.2) / 2 + c * 2.2;
        const matIdx = (f + c) % windowMats.length;
        for (const dir of [-1, 1]) {
          windowFrameTransforms.push({ x: x + wx, y: worldY, z: z + dir * (d / 2 + 0.02), ry: 0 });
          windowPaneTransforms[matIdx].push({
            x: x + wx,
            y: worldY,
            z: z + dir * (d / 2 + 0.07),
            ry: dir === -1 ? Math.PI : 0
          });
        }
      }
      for (let c = 0; c < colsZ; c++) {
        const wz = -((colsZ - 1) * 2.2) / 2 + c * 2.2;
        const matIdx = (f + c + 1) % windowMats.length;
        for (const dir of [-1, 1]) {
          windowFrameTransforms.push({ x: x + dir * (w / 2 + 0.02), y: worldY, z: z + wz, ry: Math.PI / 2 });
          windowPaneTransforms[matIdx].push({
            x: x + dir * (w / 2 + 0.07),
            y: worldY,
            z: z + wz,
            ry: dir === 1 ? Math.PI / 2 : -Math.PI / 2
          });
        }
      }
    }

    // 大楼门口雨棚 + 超大清晰中文楼栋门牌
    if (plaque) {
      const entry = new THREE.Group();
      if (plaqueSide === 'S') {
        entry.position.set(0, 0, d / 2 + 0.05);
      } else if (plaqueSide === 'N') {
        entry.position.set(0, 0, -d / 2 - 0.05);
        entry.rotation.y = Math.PI;
      } else if (plaqueSide === 'E') {
        entry.position.set(w / 2 + 0.05, 0, 0);
        entry.rotation.y = Math.PI / 2;
      } else if (plaqueSide === 'W') {
        entry.position.set(-w / 2 - 0.05, 0, 0);
        entry.rotation.y = -Math.PI / 2;
      }

      // 单元大堂玻璃门 + 门厅雨棚
      const door = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.6, 0.16), windowMats[0]);
      door.position.set(0, 1.35, 0.04);
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.18, 1.8), sharedMats.darkIron);
      canopy.position.set(0, 2.85, 0.9);
      entry.add(door, canopy);

      const plaqueTex = createBuildingPlaqueTexture(plaque.title, plaque.sub, accent);
      const plaqueMesh = new THREE.Mesh(
        new THREE.BoxGeometry(4.8, 1.25, 0.16),
        new THREE.MeshStandardMaterial({ map: plaqueTex, roughness: 0.4 })
      );
      plaqueMesh.position.set(0, 3.75, 0.16);
      entry.add(plaqueMesh);

      group.add(entry);
    }

    colliders.push({ x, z, radius: Math.max(w, d) * 0.52, height: h + 1.2, standable: false });
  }

  // 8 栋核心外卖收餐楼栋（与 DeliveryCustomers 门口坐标 100% 精准对齐）
  const namedDeliveryBuildings = [
    { x: -49, z: -17, w: 10.5, d: 10.5, h: 14.5, palette: 'cream', plaqueSide: 'E', accent: '#3b82f6', plaque: { title: '阳光小区 1号楼', sub: '外卖收餐点 · 小林' } },
    { x: -49, z: 17, w: 10.5, d: 10.5, h: 15.5, palette: 'peach', plaqueSide: 'E', accent: '#f472b6', plaque: { title: '阳光小区 2号楼', sub: '外卖收餐点 · 阿美' } },
    { x: -17, z: -49, w: 10.5, d: 10.5, h: 16.5, palette: 'mint', plaqueSide: 'S', accent: '#10b981', plaque: { title: '星河公寓 A座', sub: '外卖收餐点 · 陈同学' } },
    { x: 17, z: -49, w: 10.5, d: 10.5, h: 17.5, palette: 'pink', plaqueSide: 'S', accent: '#a855f7', plaque: { title: '星河公寓 B座', sub: '外卖收餐点 · 周小姐' } },
    { x: 49, z: 17, w: 11.0, d: 11.0, h: 20.0, palette: 'sky', plaqueSide: 'W', accent: '#0ea5e9', plaque: { title: '科创大厦 1号楼', sub: '写字楼大堂 · 张工' } },
    { x: 49, z: 49, w: 11.0, d: 11.0, h: 22.0, palette: 'slate', plaqueSide: 'N', accent: '#6366f1', plaque: { title: '科创大厦 2号楼', sub: '写字楼大堂 · 李经理' } },
    { x: -17, z: 49, w: 10.5, d: 10.5, h: 14.0, palette: 'yellow', plaqueSide: 'N', accent: '#f59e0b', plaque: { title: '绿荫花园 3栋', sub: '小区单元门 · 王阿姨' } },
    { x: 17, z: 49, w: 10.5, d: 10.5, h: 15.0, palette: 'brick', plaqueSide: 'N', accent: '#ef4444', plaque: { title: '滨海雅苑 5栋', sub: '小区单元门 · 小宇' } },
  ];

  // 外围天际线装饰高楼（丰富大地图视野层次）
  const skylineBuildings = [
    // (-49, -49) 预留给「刚子超级车行」3D 展厅
    { x: 49, z: -49, w: 11, d: 11, h: 19, palette: 'cream' },
    { x: -49, z: 49, w: 11, d: 11, h: 16, palette: 'mint' },
    { x: -82, z: -49, w: 12, d: 12, h: 22, palette: 'slate' },
    { x: -82, z: -17, w: 12, d: 12, h: 19, palette: 'peach' },
    { x: -82, z: 17, w: 12, d: 12, h: 21, palette: 'cream' },
    { x: -82, z: 49, w: 12, d: 12, h: 18, palette: 'pink' },
    { x: 82, z: -49, w: 12, d: 12, h: 24, palette: 'sky' },
    { x: 82, z: -17, w: 12, d: 12, h: 20, palette: 'yellow' },
    { x: 82, z: 17, w: 12, d: 12, h: 23, palette: 'slate' },
    { x: 82, z: 49, w: 12, d: 12, h: 19, palette: 'mint' },
    { x: -49, z: -82, w: 12, d: 12, h: 21, palette: 'brick' },
    { x: -17, z: -82, w: 12, d: 12, h: 18, palette: 'cream' },
    { x: 17, z: -82, w: 12, d: 12, h: 22, palette: 'sky' },
    { x: 49, z: -82, w: 12, d: 12, h: 20, palette: 'peach' },
    { x: -49, z: 82, w: 12, d: 12, h: 19, palette: 'yellow' },
    { x: -17, z: 82, w: 12, d: 12, h: 21, palette: 'pink' },
    { x: 17, z: 82, w: 12, d: 12, h: 18, palette: 'mint' },
    { x: 49, z: 82, w: 12, d: 12, h: 24, palette: 'slate' },
  ];

  for (const cfg of [...namedDeliveryBuildings, ...skylineBuildings]) {
    createBuilding(cfg);
  }

  // 合批渲染全部建筑窗框与 3 组发光玻璃窗（仅 4 次 Draw Call，完美保留黄昏亮灯）
  if (windowFrameTransforms.length > 0) {
    const frameInst = new THREE.InstancedMesh(windowFrameGeo, sharedMats.stoneLight, windowFrameTransforms.length);
    for (let i = 0; i < windowFrameTransforms.length; i++) {
      const t = windowFrameTransforms[i];
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.ry, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      frameInst.setMatrixAt(i, dummy.matrix);
    }
    frameInst.instanceMatrix.needsUpdate = true;
    worldRoot.add(frameInst);
  }
  for (let mIdx = 0; mIdx < windowPaneTransforms.length; mIdx++) {
    const list = windowPaneTransforms[mIdx];
    if (list.length === 0) continue;
    const paneInst = new THREE.InstancedMesh(windowGeo, windowMats[mIdx], list.length);
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.ry, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      paneInst.setMatrixAt(i, dummy.matrix);
    }
    paneInst.instanceMatrix.needsUpdate = true;
    worldRoot.add(paneInst);
  }

  // 外围绿篱边界 (±96)
  const hedgeGeo = new THREE.BoxGeometry(1, 1.5, 1);
  for (const [hx, hz, hw, hd] of [[0, -96.5, 194, 2], [0, 96.5, 194, 2], [-96.5, 0, 2, 194], [96.5, 0, 2, 194]]) {
    const h = new THREE.Mesh(hedgeGeo, sharedMats.foliageC);
    h.scale.set(hw, 1, hd);
    h.position.set(hx, 0.75, hz);
    worldRoot.add(h);
  }

  // =========================================================================
  // 6. 路灯、红绿灯、可跳跃花坛与行道树
  // =========================================================================
  const lampPoleGeo = new THREE.CylinderGeometry(0.08, 0.12, 4.4, 8);
  const lampOrbGeo = new THREE.SphereGeometry(0.24, 10, 8);
  function addStreetLamp(x, z) {
    const g = new THREE.Group();
    g.position.set(x, 0.14, z);
    worldRoot.add(g);
    const pole = new THREE.Mesh(lampPoleGeo, sharedMats.darkIron);
    pole.position.y = 2.2;
    pole.castShadow = true;
    const orb = new THREE.Mesh(lampOrbGeo, sharedMats.lampBulb);
    orb.position.set(0, 4.45, 0);
    g.add(pole, orb);
    colliders.push({ x, z, radius: 0.28, height: 4.5, standable: false });
  }
  for (const [lx, lz] of [
    [-6.2, -16], [6.2, -16], [-6.2, 16], [6.2, 16],
    [-16, -6.2], [16, -6.2], [-16, 6.2], [16, 6.2],
    [-26, -26], [26, -26], [-26, 26], [26, 26],
    [-38, -38], [38, -38], [-38, 38], [38, 38],
    [-60, -26], [60, -26], [-60, 26], [60, 26]
  ]) {
    addStreetLamp(lx, lz);
  }

  // 红绿灯
  const tlNSRed = new THREE.MeshStandardMaterial({ color: 0x441111, emissive: 0xff3b30, emissiveIntensity: 0.05 });
  const tlNSYellow = new THREE.MeshStandardMaterial({ color: 0x443311, emissive: 0xffcc00, emissiveIntensity: 0.05 });
  const tlNSGreen = new THREE.MeshStandardMaterial({ color: 0x114422, emissive: 0x34c759, emissiveIntensity: 1.8 });
  const tlEWRed = new THREE.MeshStandardMaterial({ color: 0x441111, emissive: 0xff3b30, emissiveIntensity: 1.8 });
  const tlEWYellow = new THREE.MeshStandardMaterial({ color: 0x443311, emissive: 0xffcc00, emissiveIntensity: 0.05 });
  const tlEWGreen = new THREE.MeshStandardMaterial({ color: 0x114422, emissive: 0x34c759, emissiveIntensity: 0.05 });

  const tlPoleGeo = new THREE.CylinderGeometry(0.09, 0.11, 4.6, 8);
  const tlBoxGeo = new THREE.BoxGeometry(0.46, 1.18, 0.36);
  const tlLensGeo = new THREE.SphereGeometry(0.11, 8, 8);
  function addTrafficLight(x, z, rotY, isNS) {
    const g = new THREE.Group();
    g.position.set(x, 0.14, z);
    g.rotation.y = rotY;
    worldRoot.add(g);
    const pole = new THREE.Mesh(tlPoleGeo, sharedMats.darkIron);
    pole.position.y = 2.3;
    const box = new THREE.Mesh(tlBoxGeo, sharedMats.darkIron);
    box.position.y = 4.15;
    g.add(pole, box);
    const mats = isNS ? [tlNSRed, tlNSYellow, tlNSGreen] : [tlEWRed, tlEWYellow, tlEWGreen];
    [4.48, 4.15, 3.82].forEach((y, i) => {
      const f = new THREE.Mesh(tlLensGeo, mats[i]); f.position.set(0, y, 0.16);
      const b = new THREE.Mesh(tlLensGeo, mats[i]); b.position.set(0, y, -0.16);
      g.add(f, b);
    });
    colliders.push({ x, z, radius: 0.28, height: 4.8, standable: false });
  }
  addTrafficLight(6.0, -26.5, 0, true);
  addTrafficLight(-6.0, 26.5, Math.PI, true);
  addTrafficLight(-26.5, -6.0, Math.PI / 2, false);
  addTrafficLight(26.5, 6.0, -Math.PI / 2, false);

  // 可站立花坛石台
  const flowerMats = [0xff7b89, 0xffd166, 0xff9f68, 0xc38fff].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7 }));
  const planterBaseGeo = new THREE.CylinderGeometry(1.12, 1.22, 0.61, 12);
  const planterSoilGeo = new THREE.CylinderGeometry(1.0, 1.0, 0.14, 12);
  const flowerHeadGeo = new THREE.DodecahedronGeometry(0.18, 0);
  for (const [fx, fz] of [[10.5, -10.5], [21.5, -10.5], [10.5, -21.5], [-9.2, -9.2], [-9.2, 9.2], [9.2, 9.2]]) {
    const g = new THREE.Group();
    g.position.set(fx, 0.14, fz);
    worldRoot.add(g);
    const base = new THREE.Mesh(planterBaseGeo, sharedMats.stoneLight); base.position.y = 0.305; base.castShadow = true;
    const soil = new THREE.Mesh(planterSoilGeo, sharedMats.grass); soil.position.y = 0.62;
    g.add(base, soil);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const fl = new THREE.Mesh(flowerHeadGeo, flowerMats[i % flowerMats.length]);
      fl.position.set(Math.cos(a) * 0.72, 0.75, Math.sin(a) * 0.72);
      g.add(fl);
    }
    colliders.push({ x: fx, z: fz, radius: 1.2, height: 0.75, standable: true });
  }

  // 行道树
  const trunkGeo = new THREE.CylinderGeometry(0.2, 0.3, 2.3, 8);
  const crownGeo = new THREE.IcosahedronGeometry(1.3, 1);
  const foliageCycle = [sharedMats.foliageA, sharedMats.foliageB, sharedMats.foliageC];
  const treeCoords = [
    [-25, -10], [-10, -25], [-25, 10], [-10, 25], [25, 10], [10, 25], [25, -10], [10, -25],
    [-39, -39], [39, -39], [-39, 39], [39, 39],
    [-59, -39], [59, -39], [-59, 39], [59, 39],
    [-39, -59], [39, -59], [-39, 59], [39, 59],
    [-72, -32], [72, -32], [-72, 32], [72, 32]
  ];
  treeCoords.forEach(([tx, tz], idx) => {
    const g = new THREE.Group();
    g.position.set(tx, 0.14, tz);
    worldRoot.add(g);
    const trunk = new THREE.Mesh(trunkGeo, sharedMats.trunk); trunk.position.y = 1.2; trunk.castShadow = true;
    const c1 = new THREE.Mesh(crownGeo, foliageCycle[idx % 3]); c1.position.y = 3.0; c1.castShadow = true;
    const c2 = new THREE.Mesh(crownGeo, sharedMats.foliageB); c2.position.set(0.6, 2.6, 0.35); c2.scale.setScalar(0.72);
    g.add(trunk, c1, c2);
    colliders.push({ x: tx, z: tz, radius: 0.72, height: 4.0, standable: false });
  });

  // =========================================================================
  // 7. 4 座黄黑骑行跳台（ramps）
  // =========================================================================
  const rampW = 3.2, rampL = 4.2, rampH = 1.05;
  const rampShape = new THREE.Shape();
  rampShape.moveTo(-rampL / 2, 0); rampShape.lineTo(rampL / 2, 0); rampShape.lineTo(rampL / 2, rampH); rampShape.closePath();
  const rampSideGeo = new THREE.ExtrudeGeometry(rampShape, { depth: rampW, bevelEnabled: false });
  rampSideGeo.translate(0, 0, -rampW / 2);
  rampSideGeo.rotateY(-Math.PI / 2);
  const rampDeckLen = Math.hypot(rampL, rampH);
  const rampSlopeAngle = Math.atan2(rampH, rampL);
  const rampDeckGeo = new THREE.BoxGeometry(rampW + 0.08, 0.1, rampDeckLen);

  for (const r of [
    { x: -19.0, z: 0.0, radius: 2.3, dirX: -1, dirZ: 0, boostY: 10.4 },
    { x: 0.0, z: 19.0, radius: 2.3, dirX: 0, dirZ: 1, boostY: 10.4 },
    { x: 16.0, z: -29.8, radius: 2.2, dirX: 1, dirZ: 0, boostY: 10.4 },
    { x: 0.0, z: -50.0, radius: 2.3, dirX: 0, dirZ: -1, boostY: 10.6 }
  ]) {
    const g = new THREE.Group();
    g.position.set(r.x, 0.02, r.z);
    g.rotation.y = Math.atan2(r.dirX, r.dirZ);
    worldRoot.add(g);
    const body = new THREE.Mesh(rampSideGeo, sharedMats.rampSide); body.castShadow = true;
    const deck = new THREE.Mesh(rampDeckGeo, sharedMats.rampTop);
    deck.position.set(0, rampH / 2 + 0.03, 0);
    deck.rotation.x = -rampSlopeAngle;
    g.add(body, deck);
    ramps.push(r);
  }

  // =========================================================================
  // 8. 天空蓬松白云
  // =========================================================================
  const clouds = [];
  const cloudPuffGeo = new THREE.IcosahedronGeometry(2.0, 1);
  for (let i = 0; i < 14; i++) {
    const cg = new THREE.Group();
    for (const [px, py, pz, ps] of [[0, 0, 0, 1.35], [-1.8, -0.25, 0.2, 0.95], [1.8, -0.2, -0.15, 1.05]]) {
      const puff = new THREE.Mesh(cloudPuffGeo, sharedMats.cloud);
      puff.position.set(px, py, pz);
      puff.scale.set(ps * 1.15, ps * 0.72, ps * 0.95);
      cg.add(puff);
    }
    cg.position.set(-95 + ((i * 29) % 190), 34 + (i % 4) * 4.5, -85 + ((i * 37) % 170));
    worldRoot.add(cg);
    clouds.push({ mesh: cg, speed: 0.8 + (i % 4) * 0.3 });
  }

  // =========================================================================
  // 9. 4 辆马卡龙色城市巡游小巴（2 辆内环 ±34.2 + 2 辆外环 ±68.2）
  // =========================================================================
  function sampleRingPose(dist, lane) {
    const side = lane * 2;
    const perim = side * 4;
    const d = ((dist % perim) + perim) % perim;
    const seg = Math.floor(d / side);
    const t = d - seg * side;
    let x = 0, z = 0, yaw = 0;
    if (seg === 0) { x = -lane + t; z = -lane; yaw = Math.PI / 2; }
    else if (seg === 1) { x = lane; z = -lane + t; yaw = 0; }
    else if (seg === 2) { x = lane - t; z = lane; yaw = -Math.PI / 2; }
    else { x = -lane; z = lane - t; yaw = Math.PI; }
    const cornerR = 4.5;
    if (t > side - cornerR) {
      const k = (t - (side - cornerR)) / cornerR;
      yaw -= (k * k * (3 - 2 * k)) * (Math.PI / 2);
    }
    return { x, z, yaw };
  }

  const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.28, 12);
  wheelGeo.rotateZ(Math.PI / 2);

  function createMiniBus(primaryHex, roofHex, startDist, lane) {
    const g = new THREE.Group();
    worldRoot.add(g);
    const bodyLowerMat = new THREE.MeshStandardMaterial({ color: primaryHex, roughness: 0.48 });
    const bodyUpperMat = new THREE.MeshStandardMaterial({ color: roofHex, roughness: 0.52 });
    const lower = new THREE.Mesh(new THREE.BoxGeometry(2.15, 1.05, 4.35), bodyLowerMat); lower.position.y = 0.88; lower.castShadow = true;
    const upper = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.92, 3.95), bodyUpperMat); upper.position.y = 1.82; upper.castShadow = true;
    const glass = new THREE.Mesh(new THREE.BoxGeometry(2.06, 0.62, 3.68), sharedMats.busGlass); glass.position.y = 1.78;
    g.add(lower, upper, glass);

    const busHlMat = sharedMats.headlight.clone();
    const hlGeo = new THREE.SphereGeometry(0.16, 8, 8);
    for (const sx of [-0.68, 0.68]) {
      const hl = new THREE.Mesh(hlGeo, busHlMat);
      hl.position.set(sx, 0.85, 2.18);
      g.add(hl);
    }

    const wheels = [];
    for (const [wx, wy, wz] of [[-1.08, 0.42, 1.32], [1.08, 0.42, 1.32], [-1.08, 0.42, -1.32], [1.08, 0.42, -1.32]]) {
      const w = new THREE.Mesh(wheelGeo, sharedMats.tire);
      w.position.set(wx, wy, wz);
      g.add(w);
      wheels.push(w);
    }

    const pose = sampleRingPose(startDist, lane);
    g.position.set(pose.x, 0, pose.z);
    g.rotation.y = pose.yaw;
    const collider = { x: pose.x, z: pose.z, radius: 1.95, height: 2.4, standable: false };
    colliders.push(collider);

    return { group: g, wheels, collider, headlightMat: busHlMat, dist: startDist, lane, baseSpeed: 5.8, currentSpeed: 5.8 };
  }

  const buses = [
    createMiniBus(0x7fd4b8, 0xfff7e8, 12.0, 34.2),
    createMiniBus(0xf5a39e, 0xfff7e8, 12.0 + 34.2 * 4, 34.2),
    createMiniBus(0x93c5fd, 0xfff7e8, 25.0, 68.2),
    createMiniBus(0xfde047, 0xfff7e8, 25.0 + 68.2 * 4, 68.2)
  ];

  // 15 条顺路小鱼干点位（遍布 200×200 主干道与跳台空中）
  const fishSpots = [
    { x: 0, y: 0.75, z: -9.0 },
    { x: 10.0, y: 0.75, z: 0 },
    { x: -10.0, y: 0.75, z: 0 },
    { x: 0, y: 0.75, z: 10.0 },
    { x: 16.0, y: 0.75, z: -10.5 },
    { x: 10.5, y: 1.45, z: -10.5 },
    { x: 24.0, y: 0.75, z: 0 },
    { x: 0, y: 0.75, z: -24.0 },
    { x: -22.5, y: 2.7, z: 0, bonus: true },
    { x: 0, y: 2.7, z: 22.5, bonus: true },
    { x: 19.6, y: 2.75, z: -29.8, bonus: true },
    { x: -32.0, y: 0.75, z: -16.0 },
    { x: -32.0, y: 0.75, z: 16.0 },
    { x: 32.0, y: 0.75, z: 16.0 },
    { x: 0, y: 2.75, z: -53.6, bonus: true }
  ];

  let elapsed = 0;

  function update(dt, focusPos = null, { isAerial = false } = {}) {
    const safeDt = Math.min(Math.max(dt || 0, 0), 0.08);
    elapsed += safeDt;

    // 大世界纹素吸附跟随阴影相机（支持地面 120m / 空中 340m 自动平滑切换）
    if (focusPos) {
      shadowController.update(focusPos, safeDt, isAerial);
    }

    for (const r of rippleRings) {
      const p = (elapsed * 0.42 + r.phase) % 1.0;
      r.mesh.scale.set(0.7 + p * 4.4, 1, 0.7 + p * 4.4);
      r.mat.opacity = Math.sin(p * Math.PI) * 0.55;
    }
    for (const d of waterDrops) {
      const p = (elapsed * d.speed + d.phase) % 1.0;
      const rad = p * d.reach;
      d.mesh.position.set(Math.cos(d.angle) * rad, Math.max(0.6, 3.05 + 1.35 * p - 3.8 * p * p), Math.sin(d.angle) * rad);
    }
    for (const c of clouds) {
      c.mesh.position.x += c.speed * safeDt;
      if (c.mesh.position.x > 110) c.mesh.position.x = -110;
    }

    const phase = elapsed % 10.0;
    const nsGreen = phase < 4.0, nsYellow = phase >= 4.0 && phase < 5.0;
    const ewGreen = phase >= 5.0 && phase < 9.0, ewYellow = phase >= 9.0;
    tlNSGreen.emissiveIntensity = nsGreen ? 1.9 : 0.04;
    tlNSYellow.emissiveIntensity = nsYellow ? 1.9 : 0.04;
    tlNSRed.emissiveIntensity = !nsGreen && !nsYellow ? 1.9 : 0.04;
    tlEWGreen.emissiveIntensity = ewGreen ? 1.9 : 0.04;
    tlEWYellow.emissiveIntensity = ewYellow ? 1.9 : 0.04;
    tlEWRed.emissiveIntensity = !ewGreen && !ewYellow ? 1.9 : 0.04;

    for (const bus of buses) {
      bus.currentSpeed += (bus.baseSpeed - bus.currentSpeed) * Math.min(1, safeDt * 3.0);
      const perim = bus.lane * 8;
      bus.dist = (bus.dist + bus.currentSpeed * safeDt) % perim;
      const pose = sampleRingPose(bus.dist, bus.lane);
      bus.group.position.set(pose.x, 0, pose.z);
      bus.group.rotation.y = pose.yaw;
      bus.collider.x = pose.x;
      bus.collider.z = pose.z;
      const spin = (bus.currentSpeed * safeDt) / 0.42;
      for (const w of bus.wheels) w.rotation.x += spin;
    }
  }

  function setTimeOfDay(mode) {
    const isSunset = mode === 'sunset';
    if (isSunset) {
      scene.background.setHex(0xe8906b);
      fog.color.setHex(0xf2a982);
      skyMat.map = skySunsetTex; skyMat.needsUpdate = true;
      sunDisc.position.set(-82, 26, -54); sunDiscMat.color.setHex(0xffb35c);
      hemiLight.color.setHex(0xffb280); hemiLight.groundColor.setHex(0x563d54); hemiLight.intensity = 0.62;
      sunDirOffset.set(-64, 28, -42);
      shadowController.setSunDirection(sunDirOffset);
      sunLight.color.setHex(0xff9652); sunLight.intensity = 0.84;
      sunLight.position.copy(sunLight.target.position).add(sunDirOffset);
      windowMats[0].emissiveIntensity = 1.45; windowMats[1].emissiveIntensity = 1.15; windowMats[2].emissiveIntensity = 0.92;
      sharedMats.lampBulb.emissiveIntensity = 2.4;
      for (const b of buses) b.headlightMat.emissiveIntensity = 2.2;
      for (const pl of sunsetPointLights) pl.intensity = 16.0;
    } else {
      scene.background.setHex(0x98d8ff);
      fog.color.setHex(0xcdeaff);
      skyMat.map = skyDayTex; skyMat.needsUpdate = true;
      sunDisc.position.set(78, 86, 54); sunDiscMat.color.setHex(0xfff8d6);
      hemiLight.color.setHex(0xc2e8ff); hemiLight.groundColor.setHex(0xe8d5b8); hemiLight.intensity = 0.88;
      sunDirOffset.set(48, 72, 38);
      shadowController.setSunDirection(sunDirOffset);
      sunLight.color.setHex(0xfff7e6); sunLight.intensity = 1.42;
      sunLight.position.copy(sunLight.target.position).add(sunDirOffset);
      windowMats[0].emissiveIntensity = 0.0; windowMats[1].emissiveIntensity = 0.0; windowMats[2].emissiveIntensity = 0.0;
      sharedMats.lampBulb.emissiveIntensity = 0.12;
      for (const b of buses) b.headlightMat.emissiveIntensity = 0.2;
      for (const pl of sunsetPointLights) pl.intensity = 0.0;
    }
  }

  setTimeOfDay('day');

  const interactions = {
    fountain: { center: FOUNTAIN_POS, radius: 5.0 },
    buses: buses.map((b) => ({
      group: b.group,
      baseSpeed: b.baseSpeed,
      headlightMat: b.headlightMat,
      getSpeed: () => b.currentSpeed,
      setSpeed: (v) => { b.currentSpeed = v; }
    })),
    shops: []
  };

  // 查询任意 (x, z, currentY) 处的实际地面/桥面顶面高度（接入多层 HeightSystem）
  const plazaR2 = (PLAZA_RADIUS + 0.25) * (PLAZA_RADIUS + 0.25);
  const fountainR2 = 5.2 * 5.2;
  heightSystem.setBaseHeightFn((x, z) => {
    let h = 0;
    if (x * x + z * z <= plazaR2) {
      h = 0.045;
    }
    let inX = false;
    for (let i = 0; i < blockRanges.length; i++) {
      if (x >= blockRanges[i][0] && x <= blockRanges[i][1]) { inX = true; break; }
    }
    if (inX) {
      for (let i = 0; i < blockRanges.length; i++) {
        if (z >= blockRanges[i][0] && z <= blockRanges[i][1]) {
          if (h < 0.14) h = 0.14;
          break;
        }
      }
    }
    const fdx = x - FOUNTAIN_POS.x;
    const fdz = z - FOUNTAIN_POS.z;
    if (fdx * fdx + fdz * fdz <= fountainR2 && h < 0.185) {
      h = 0.185;
    }
    return h;
  });

  function getGroundHeight(x, z, currentY = null) {
    return heightSystem.getGroundHeight(x, z, currentY);
  }

  return {
    colliders,
    dynamicColliders: buses.map((b) => b.collider),
    ramps,
    bounds: BOUNDS,
    fishSpots,
    interactions,
    getGroundHeight,
    addGroundZone,
    addBridgeVolume,
    heightSystem,
    shadowController,
    update,
    setTimeOfDay
  };
}
