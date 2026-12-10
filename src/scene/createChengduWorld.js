import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CHENGDU_LANDMARKS, WORLD_CONFIG } from '../config/world.config.js';
import { ShadowController } from '../world/ShadowController.js';
import { HeightSystem } from '../world/HeightSystem.js';
import { ChunkManager } from '../world/ChunkManager.js';
import { createChengduLandmarksP1 } from './ChengduLandmarksP1.js';
import { createChengduBuildingFactory } from '../world/ChengduBuildingFactory.js';
import { createChengduBollardProps } from '../world/ChengduBollardProps.js';
import { TrafficCarManager } from '../world/TrafficCarManager.js';
import { optimizeGlbParts, scheduleGlbTask } from '../world/glbOptimizer.js';
import {
  CHENGDU_METRICS,
  RIVER_BRIDGES,
  getRiverCenterX,
  isInRiver,
  isOnMainRoad,
  isInReservedZone,
  getChengduDistrict,
} from '../world/ChengduLayout.js';

/**
 * 成都 1000×1000m 开放世界骨架生成器（阶段二：城市骨架灰盒 + 10×10 Chunk 流式加载）
 * - 天府大道南北中轴 + 蜀都大道东西干道 + 一环路 (±140m) + 二环高架 (±260m, 高 7.5m 含上下匝道)
 * - 锦江 S 弯水系 + 6 座跨江大桥
 * - 五大片区风格化灰盒建筑群与银杏/竹海植被（按 10×10 Chunk InstancedMesh 合批）
 * - 10 大成都地标预留基座与高空可读发光路标
 * - 外围 250m 低模天际线背景环 + 西岭雪山远景剪影
 */
export function createChengduWorld(scene) {
  const M = CHENGDU_METRICS;
  const BOUNDS = M.bounds; // 485
  const FOUNTAIN_POS = { x: 22.0, z: -22.0 };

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
  worldRoot.name = 'ChengduOpenWorld';
  scene.add(worldRoot);

  // =========================================================================
  // 1. 程序化 Canvas 纹理工具（零外部图片依赖，建筑立面自带窗格纹理）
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

  const terrainTex = createCanvasTexture(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#dde6d5';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(180, 195, 175, 0.35)';
      ctx.lineWidth = 2;
      for (let i = 0; i <= w; i += 64) {
        ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, h); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(w, i); ctx.stroke();
      }
      for (let i = 0; i < 600; i++) {
        const x = (i * 53) % w;
        const y = ((i * 97) + Math.floor(i / 13) * 7) % h;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(160, 192, 148, 0.25)' : 'rgba(235, 226, 204, 0.25)';
        ctx.fillRect(x, y, 4, 4);
      }
    },
    48,
    48
  );

  const asphaltTex = createCanvasTexture(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#6f747c';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 1800; i++) {
        const x = (i * 73) % w;
        const y = ((i * 137) + Math.floor(i / 17) * 11) % h;
        const s = 102 + ((i * 23) % 24);
        ctx.fillStyle = `rgb(${s},${s + 2},${s + 5})`;
        ctx.fillRect(x, y, 2, 2);
      }
    },
    40,
    40
  );


  const plazaTex = createCanvasTexture(
    512,
    512,
    (ctx, w, h) => {
      const cx = w / 2;
      const cy = h / 2;
      ctx.fillStyle = '#f4ead6';
      ctx.fillRect(0, 0, w, h);
      // 太阳神鸟灵感同心圆环（成都城市徽记）
      for (const ring of [
        { r: 244, color: '#e3d0b0' },
        { r: 220, color: '#f7eedd' },
        { r: 162, color: '#ead5b3' },
        { r: 140, color: '#faf3e5' },
        { r: 82, color: '#f2c76e' },
        { r: 58, color: '#fbf5e8' },
      ]) {
        ctx.beginPath();
        ctx.arc(cx, cy, ring.r, 0, Math.PI * 2);
        ctx.fillStyle = ring.color;
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(217, 155, 62, 0.55)';
      ctx.lineWidth = 4;
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * 58, cy + Math.sin(a) * 58);
        ctx.lineTo(cx + Math.cos(a + 0.25) * 140, cy + Math.sin(a + 0.25) * 140);
        ctx.stroke();
      }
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
    },
    1,
    1
  );

  function createLandmarkSignTexture(name, district, accent = '#f59e0b') {
    return createCanvasTexture(
      512,
      160,
      (ctx, w, h) => {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = accent;
        ctx.lineWidth = 8;
        ctx.strokeRect(6, 6, w - 12, h - 12);
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = 'bold 46px "PingFang SC", "Microsoft YaHei", sans-serif';
        ctx.fillText(name, w * 0.5, 62);
        ctx.fillStyle = '#fde68a';
        ctx.font = 'bold 26px "PingFang SC", "Microsoft YaHei", sans-serif';
        ctx.fillText(district, w * 0.5, 118);
      },
      1,
      1
    );
  }

  // =========================================================================
  // 2. 无限远大气天空着色器、动态雾效与跟随阴影（彻底解决远裁剪面裁切）
  // =========================================================================
  scene.background = new THREE.Color(0xcfe9ff);
  const fog = new THREE.Fog(0xcfe9ff, 180, 780);
  scene.fog = fog;

  const skyUniforms = {
    uTopColor: { value: new THREE.Color(0x3a8be8) },
    uMidColor: { value: new THREE.Color(0x88c8ff) },
    uHorizonColor: { value: new THREE.Color(0xcfe9ff) },
    uGroundColor: { value: new THREE.Color(0xd6e6d8) },
    uSunDir: { value: new THREE.Vector3(110, 165, 88).normalize() },
    uSunColor: { value: new THREE.Color(0xfff6dc) },
    uSunHaloColor: { value: new THREE.Color(0xffe8b6) },
    uCloudColor: { value: new THREE.Color(0xffffff) },
    uCloudOpacity: { value: 0.34 },
    uTime: { value: 0 },
  };

  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
    depthFunc: THREE.LessEqualDepth,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = normalize(position);
        mat4 rotView = mat4(mat3(viewMatrix));
        vec4 clipPos = projectionMatrix * rotView * vec4(position, 1.0);
        gl_Position = clipPos.xyww;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTopColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uGroundColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uSunHaloColor;
      uniform vec3 uCloudColor;
      uniform float uCloudOpacity;
      uniform float uTime;
      varying vec3 vWorldDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float valueNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 4; i++) {
          v += a * valueNoise(p);
          p = rot * p * 2.03;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float y = dir.y;

        // 地平线以上三段平滑大气渐变，地平线处与 fog.color 完全一致
        vec3 skyCol;
        if (y >= 0.0) {
          float lowT = smoothstep(0.0, 0.28, y);
          float highT = smoothstep(0.22, 0.88, y);
          skyCol = mix(uHorizonColor, uMidColor, lowT);
          skyCol = mix(skyCol, uTopColor, highT);
        } else {
          float downT = smoothstep(0.0, -0.35, y);
          skyCol = mix(uHorizonColor, uGroundColor, downT);
        }

        // 太阳光晕（米氏散射柔和光环 + 清晰日轮）
        vec3 sunDir = normalize(uSunDir);
        float sunDot = max(dot(dir, sunDir), 0.0);
        float wideHalo = pow(sunDot, 7.0) * 0.28;
        float tightHalo = pow(sunDot, 72.0) * 0.52;
        float sunCore = smoothstep(0.9982, 0.9994, sunDot);
        skyCol += uSunHaloColor * (wideHalo + tightHalo);
        skyCol = mix(skyCol, uSunColor * 1.15, sunCore);

        // 高空柔和卷云薄雾（靠近地平线自动淡出，不产生拉伸伪影）
        if (y > 0.03) {
          vec2 cloudUv = dir.xz / (y + 0.18) * 1.45;
          cloudUv += vec2(uTime * 0.012, uTime * 0.004);
          float n = fbm(cloudUv);
          float wisps = smoothstep(0.52, 0.80, n);
          float horizonFade = smoothstep(0.03, 0.24, y) * (1.0 - smoothstep(0.82, 1.0, y) * 0.35);
          skyCol = mix(skyCol, uCloudColor, wisps * horizonFade * uCloudOpacity);
        }

        gl_FragColor = vec4(skyCol, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 20), skyMat);
  skyDome.frustumCulled = false;
  skyDome.renderOrder = -1000;
  worldRoot.add(skyDome);

  const hemiLight = new THREE.HemisphereLight(0xc4e9ff, 0xe8d7bc, 0.90);
  hemiLight.position.set(0, 120, 0);
  worldRoot.add(hemiLight);

  const sunDirOffset = new THREE.Vector3(110, 165, 88);
  const sunLight = new THREE.DirectionalLight(0xfff7e6, 1.45);
  sunLight.position.copy(sunDirOffset);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.width = WORLD_CONFIG.shadow.mapSize;
  sunLight.shadow.mapSize.height = WORLD_CONFIG.shadow.mapSize;
  sunLight.shadow.bias = -0.00025;
  sunLight.shadow.normalBias = 0.015;
  worldRoot.add(sunLight);
  worldRoot.add(sunLight.target);
  const shadowController = new ShadowController(sunLight, WORLD_CONFIG.shadow);
  shadowController.setSunDirection(sunDirOffset);

  const sharedMats = {
    terrain: new THREE.MeshStandardMaterial({ map: terrainTex, roughness: 0.92, metalness: 0.02 }),
    outerTerrain: new THREE.MeshStandardMaterial({ color: 0xd0dcc8, roughness: 0.95 }),
    asphalt: new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: 0.90, metalness: 0.02 }),
    viaductDeck: new THREE.MeshStandardMaterial({ color: 0x7b828c, roughness: 0.85, metalness: 0.05 }),
    viaductRail: new THREE.MeshStandardMaterial({ color: 0xdbe2ea, roughness: 0.72 }),
    concrete: new THREE.MeshStandardMaterial({ color: 0xc9cfd6, roughness: 0.85 }),
    plaza: new THREE.MeshStandardMaterial({ map: plazaTex, roughness: 0.80 }),
    roadWhite: new THREE.MeshStandardMaterial({ color: 0xfbf9f3, roughness: 0.72 }),
    roadGold: new THREE.MeshStandardMaterial({ color: 0xf6c453, roughness: 0.65 }),
    trunk: new THREE.MeshStandardMaterial({ color: 0x7a573e, roughness: 0.92 }),
    foliage: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82 }),
    darkIron: new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.55, metalness: 0.4 }),
    lampBulb: new THREE.MeshStandardMaterial({ color: 0xfff4d6, emissive: 0xffc663, emissiveIntensity: 0.15, roughness: 0.25 }),
    water: new THREE.MeshStandardMaterial({ color: 0x4fc3d9, roughness: 0.18, metalness: 0.14, transparent: true, opacity: 0.86 }),
    bankStone: new THREE.MeshStandardMaterial({ color: 0xd7cbb6, roughness: 0.88 }),
    stoneLight: new THREE.MeshStandardMaterial({ color: 0xece2d0, roughness: 0.82 }),
    stoneMid: new THREE.MeshStandardMaterial({ color: 0xd8cab2, roughness: 0.86 }),
    ripple: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }),
    droplet: new THREE.MeshStandardMaterial({ color: 0xd9f7ff, roughness: 0.15, transparent: true, opacity: 0.85 }),
    cloud: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, emissive: 0xfff8ee, emissiveIntensity: 0.12 }),
    rampTop: new THREE.MeshStandardMaterial({ map: rampStripeTex, roughness: 0.7 }),
    rampSide: new THREE.MeshStandardMaterial({ color: 0xd4964c, roughness: 0.82 }),
    tire: new THREE.MeshStandardMaterial({ color: 0x2d3238, roughness: 0.85 }),
    busGlass: new THREE.MeshStandardMaterial({ color: 0x78b2cc, roughness: 0.18, metalness: 0.15 }),
    headlight: new THREE.MeshStandardMaterial({ color: 0xfff8dc, emissive: 0xffe296, emissiveIntensity: 0.25, roughness: 0.2 }),
    backdropBuilding: new THREE.MeshStandardMaterial({ color: 0xbac7d6, roughness: 0.9 }),
    mountainRock: new THREE.MeshStandardMaterial({ color: 0x8da4be, roughness: 0.95 }),
    mountainSnow: new THREE.MeshStandardMaterial({ color: 0xf4f8fc, roughness: 0.85 }),
  };

  // =========================================================================
  // 3. 1000×1000m 地面底板 + 主干道骨架（天府大道 / 蜀都大道 / 一环 / 二环辅道）
  // =========================================================================
  const outerGround = new THREE.Mesh(new THREE.PlaneGeometry(1700, 1700), sharedMats.outerTerrain);
  outerGround.rotation.x = -Math.PI / 2;
  outerGround.position.y = -0.18;
  worldRoot.add(outerGround);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(M.worldSize, M.worldSize), sharedMats.terrain);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.02;
  ground.receiveShadow = true;
  worldRoot.add(ground);

  // 主干道路面条带（避免重叠 Z-fighting，略微抬高至 y = 0.01）
  function addRoadStrip(x, z, w, d, y = 0.01) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), sharedMats.asphalt);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    mesh.receiveShadow = true;
    worldRoot.add(mesh);
  }

  // 天府大道（南北中轴 x=0, 宽 19m）与蜀都大道（东西干道 z=0, 宽 17m）
  addRoadStrip(0, 0, M.tianfuHalfW * 2, M.worldSize, 0.012);
  addRoadStrip(0, 0, M.worldSize, M.shuduHalfW * 2, 0.016);

  // 一环路 (±140m)
  const r1 = M.innerRing;
  const r1w = M.innerRingHalfW * 2;
  addRoadStrip(0, -r1, r1 * 2 + r1w, r1w, 0.014);
  addRoadStrip(0, r1, r1 * 2 + r1w, r1w, 0.014);
  addRoadStrip(-r1, 0, r1w, r1 * 2 + r1w, 0.014);
  addRoadStrip(r1, 0, r1w, r1 * 2 + r1w, 0.014);

  // 二环地面辅道 (±260m)
  const r2 = M.viaductRing;
  const r2w = (M.viaductHalfW + 2) * 2;
  addRoadStrip(0, -r2, r2 * 2 + r2w, r2w, 0.013);
  addRoadStrip(0, r2, r2 * 2 + r2w, r2w, 0.013);
  addRoadStrip(-r2, 0, r2w, r2 * 2 + r2w, 0.013);
  addRoadStrip(r2, 0, r2w, r2 * 2 + r2w, 0.013);

  // 外围次干道 (±380m)
  addRoadStrip(0, -380, 960, 11, 0.011);
  addRoadStrip(0, 380, 960, 11, 0.011);
  addRoadStrip(-380, 0, 11, 960, 0.011);
  addRoadStrip(380, 0, 11, 960, 0.011);

  // 天府广场中心圆盘 (0, 0)
  const plazaDisc = new THREE.Mesh(
    new THREE.CylinderGeometry(M.plazaRadius, M.plazaRadius + 0.3, 0.08, 48),
    sharedMats.plaza
  );
  plazaDisc.position.set(0, 0.02, 0);
  plazaDisc.receiveShadow = true;
  worldRoot.add(plazaDisc);

  // 道路标线合批（1 次 InstancedMesh）
  const markTransforms = [];
  for (let c = -476; c <= 476; c += 12) {
    if (Math.abs(c) < 20 || Math.abs(Math.abs(c) - r1) < 10 || Math.abs(Math.abs(c) - r2) < 12) continue;
    markTransforms.push({ x: 0, z: c, w: 0.32, d: 4.6 });
    markTransforms.push({ x: c, z: 0, w: 4.6, d: 0.32 });
  }
  for (const ring of [r1, r2]) {
    for (let c = -ring + 14; c <= ring - 14; c += 14) {
      if (Math.abs(c) < 12) continue;
      markTransforms.push({ x: c, z: -ring, w: 4.0, d: 0.28 });
      markTransforms.push({ x: c, z: ring, w: 4.0, d: 0.28 });
      markTransforms.push({ x: -ring, z: c, w: 0.28, d: 4.0 });
      markTransforms.push({ x: ring, z: c, w: 0.28, d: 4.0 });
    }
  }
  const markGeo = new THREE.PlaneGeometry(1, 1);
  markGeo.rotateX(-Math.PI / 2);
  const roadMarkInst = new THREE.InstancedMesh(markGeo, sharedMats.roadWhite, markTransforms.length);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < markTransforms.length; i++) {
    const mt = markTransforms[i];
    dummy.position.set(mt.x, 0.035, mt.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(mt.w, 1, mt.d);
    dummy.updateMatrix();
    roadMarkInst.setMatrixAt(i, dummy.matrix);
  }
  roadMarkInst.instanceMatrix.needsUpdate = true;
  worldRoot.add(roadMarkInst);

  // =========================================================================
  // 4. 锦江 S 弯水系 + 石砌河堤 + 6 座跨江大桥
  // =========================================================================
  function buildJinjiangRiver() {
    const segs = 120;
    const hw = M.riverHalfW;
    const positions = [];
    const uvs = [];
    const indices = [];

    const bankLPositions = [];
    const bankRPositions = [];
    const bankIndices = [];

    for (let i = 0; i <= segs; i++) {
      const z = -500 + (i / segs) * 1000;
      const cx = getRiverCenterX(z);
      positions.push(cx - hw, -0.04, z);
      positions.push(cx + hw, -0.04, z);
      uvs.push(0, i * 0.2, 1, i * 0.2);

      // 左右石砌堤岸
      bankLPositions.push(cx - hw - 2.6, 0.26, z, cx - hw + 0.4, 0.26, z);
      bankRPositions.push(cx + hw - 0.4, 0.26, z, cx + hw + 2.6, 0.26, z);

      if (i < segs) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, c, b, b, c, d);
        bankIndices.push(a, c, b, b, c, d);
      }
    }

    const riverGeo = new THREE.BufferGeometry();
    riverGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    riverGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    riverGeo.setIndex(indices);
    riverGeo.computeVertexNormals();
    const riverMesh = new THREE.Mesh(riverGeo, sharedMats.water);
    riverMesh.receiveShadow = true;
    worldRoot.add(riverMesh);

    for (const bPos of [bankLPositions, bankRPositions]) {
      const bGeo = new THREE.BufferGeometry();
      bGeo.setAttribute('position', new THREE.Float32BufferAttribute(bPos, 3));
      bGeo.setIndex(bankIndices);
      bGeo.computeVertexNormals();
      const bMesh = new THREE.Mesh(bGeo, sharedMats.bankStone);
      bMesh.receiveShadow = true;
      worldRoot.add(bMesh);
    }

    // 6 座跨江大桥（支持车辆直接平稳通过锦江；安顺廊桥由 Blender 精雕三孔石拱 GLB 替换，不叠加平直灰桥板）
    for (const br of RIVER_BRIDGES) {
      const rx = getRiverCenterX(br.z);
      const spanX = M.riverHalfW * 2 + 12;
      const spanZ = br.halfLenZ * 2;

      if (br.id !== 'bridge_anshun') {
        const deck = new THREE.Mesh(new THREE.BoxGeometry(spanX, 0.45, spanZ), sharedMats.concrete);
        deck.position.set(rx, br.deckY - 0.225, br.z);
        deck.receiveShadow = true;
        deck.castShadow = true;
        worldRoot.add(deck);

        // 桥面沥青
        const roadTop = new THREE.Mesh(new THREE.PlaneGeometry(spanX - 0.4, spanZ - 1.4), sharedMats.asphalt);
        roadTop.rotation.x = -Math.PI / 2;
        roadTop.position.set(rx, br.deckY + 0.015, br.z);
        roadTop.receiveShadow = true;
        worldRoot.add(roadTop);

        // 南北双侧护栏
        for (const side of [-1, 1]) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(spanX, 0.85, 0.45), sharedMats.stoneLight);
          rail.position.set(rx, br.deckY + 0.42, br.z + side * (br.halfLenZ - 0.25));
          rail.castShadow = true;
          worldRoot.add(rail);
        }
      }

      addGroundZone({
        minX: rx - spanX * 0.5,
        maxX: rx + spanX * 0.5,
        minZ: br.z - br.halfLenZ,
        maxZ: br.z + br.halfLenZ,
        height: br.deckY,
      });
    }
  }
  buildJinjiangRiver();

  // =========================================================================
  // 5. 二环高架环线 (±260m, 高度 7.5m) + 桥墩 + 4 座可通行上下匝道
  // =========================================================================
  function buildSecondRingViaduct() {
    const R = M.viaductRing; // 260
    const H = M.viaductHeight; // 7.5
    const W = M.viaductHalfW * 2; // 12
    const fullLen = R * 2 + W;

    // 4 条高架桥面
    const segments = [
      { x: 0, z: -R, w: fullLen, d: W },
      { x: 0, z: R, w: fullLen, d: W },
      { x: -R, z: 0, w: W, d: fullLen },
      { x: R, z: 0, w: W, d: fullLen },
    ];

    for (const seg of segments) {
      const deck = new THREE.Mesh(new THREE.BoxGeometry(seg.w, 0.75, seg.d), sharedMats.viaductDeck);
      deck.position.set(seg.x, H - 0.375, seg.z);
      deck.receiveShadow = true;
      deck.castShadow = true;
      worldRoot.add(deck);

      // 两侧白色护栏
      if (seg.w > seg.d) {
        for (const s of [-1, 1]) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(seg.w, 0.9, 0.38), sharedMats.viaductRail);
          rail.position.set(seg.x, H + 0.45, seg.z + s * (W * 0.5 - 0.2));
          worldRoot.add(rail);
        }
      } else {
        for (const s of [-1, 1]) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.9, seg.d), sharedMats.viaductRail);
          rail.position.set(seg.x + s * (W * 0.5 - 0.2), H + 0.45, seg.z);
          worldRoot.add(rail);
        }
      }

      addBridgeVolume({
        minX: seg.x - seg.w * 0.5,
        maxX: seg.x + seg.w * 0.5,
        minZ: seg.z - seg.d * 0.5,
        maxZ: seg.z + seg.d * 0.5,
        surfaceY: H,
        maxStepUp: 2.2,
      });
    }

    // 桥墩 InstancedMesh（避开十字主干道与锦江河道）
    const pierCoords = [];
    for (let c = -R; c <= R; c += 26) {
      if (Math.abs(c) < 18) continue;
      if (!isInRiver(c, -R, 4)) pierCoords.push([c, -R]);
      if (!isInRiver(c, R, 4)) pierCoords.push([c, R]);
      if (!isInRiver(-R, c, 4)) pierCoords.push([-R, c]);
      if (!isInRiver(R, c, 4)) pierCoords.push([R, c]);
    }
    const pierGeo = new THREE.CylinderGeometry(1.15, 1.35, H - 0.7, 10);
    const pierInst = new THREE.InstancedMesh(pierGeo, sharedMats.concrete, pierCoords.length);
    pierInst.castShadow = true;
    pierInst.receiveShadow = true;
    for (let i = 0; i < pierCoords.length; i++) {
      const [px, pz] = pierCoords[i];
      dummy.position.set(px, (H - 0.7) * 0.5, pz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      pierInst.setMatrixAt(i, dummy.matrix);
      colliders.push({ x: px, z: pz, radius: 1.4, height: H, standable: false });
    }
    pierInst.instanceMatrix.needsUpdate = true;
    worldRoot.add(pierInst);

    // 4 座可通行高架上下匝道（沿二环内侧平行接入，坡度平滑，支持骑行与开车直上二环！）
    const rampLen = 48;
    const rampW = 7.0;
    const rampSlope = Math.atan2(H, rampLen);
    const rampHyp = Math.hypot(rampLen, H);
    const viaductRamps = [
      // 北侧匝道：位于 z = -R + 9.5，从 x = -90 (地面) 上升到 x = -42 (二环高架)
      { axis: 'x', x0: -90, x1: -42, z: -R + 9.5 },
      // 南侧匝道：位于 z = +R - 9.5，从 x = 90 (地面) 上升到 x = 42 (二环高架)
      { axis: 'x', x0: 90, x1: 42, z: R - 9.5 },
      // 西侧匝道：位于 x = -R + 9.5，从 z = 90 (地面) 上升到 z = 42 (二环高架)
      { axis: 'z', z0: 90, z1: 42, x: -R + 9.5 },
      // 东侧匝道：位于 x = +R - 9.5，从 z = -90 (地面) 上升到 z = -42 (二环高架)
      { axis: 'z', z0: -90, z1: -42, x: R - 9.5 },
    ];

    for (const vr of viaductRamps) {
      if (vr.axis === 'x') {
        const cx = (vr.x0 + vr.x1) * 0.5;
        const dir = vr.x1 > vr.x0 ? 1 : -1;
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(rampHyp, 0.5, rampW), sharedMats.viaductDeck);
        mesh.position.set(cx, H * 0.5 - 0.25, vr.z);
        mesh.rotation.z = dir * rampSlope;
        mesh.receiveShadow = true;
        worldRoot.add(mesh);

        // 顶部连接段接到主桥
        const link = new THREE.Mesh(new THREE.BoxGeometry(10, 0.6, 12), sharedMats.viaductDeck);
        link.position.set(vr.x1 + dir * 4, H - 0.3, vr.z + (vr.z < 0 ? -4.5 : 4.5));
        worldRoot.add(link);

        const minX = Math.min(vr.x0, vr.x1);
        const maxX = Math.max(vr.x0, vr.x1);
        addBridgeVolume({
          minX,
          maxX,
          minZ: vr.z - rampW * 0.5,
          maxZ: vr.z + rampW * 0.5,
          surfaceY: (x) => Math.max(0, Math.min(H, ((x - vr.x0) / (vr.x1 - vr.x0)) * H)),
          maxStepUp: 1.8,
        });
        addBridgeVolume({
          minX: vr.x1 - 5,
          maxX: vr.x1 + 9,
          minZ: Math.min(vr.z - 4, vr.z < 0 ? -R - 6 : R - 14),
          maxZ: Math.max(vr.z + 4, vr.z < 0 ? -R + 14 : R + 6),
          surfaceY: H,
          maxStepUp: 2.0,
        });
      } else {
        const cz = (vr.z0 + vr.z1) * 0.5;
        const dir = vr.z1 > vr.z0 ? 1 : -1;
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(rampW, 0.5, rampHyp), sharedMats.viaductDeck);
        mesh.position.set(vr.x, H * 0.5 - 0.25, cz);
        mesh.rotation.x = -dir * rampSlope;
        mesh.receiveShadow = true;
        worldRoot.add(mesh);

        const link = new THREE.Mesh(new THREE.BoxGeometry(12, 0.6, 10), sharedMats.viaductDeck);
        link.position.set(vr.x + (vr.x < 0 ? -4.5 : 4.5), H - 0.3, vr.z1 + dir * 4);
        worldRoot.add(link);

        const minZ = Math.min(vr.z0, vr.z1);
        const maxZ = Math.max(vr.z0, vr.z1);
        addBridgeVolume({
          minX: vr.x - rampW * 0.5,
          maxX: vr.x + rampW * 0.5,
          minZ,
          maxZ,
          surfaceY: (_x, z) => Math.max(0, Math.min(H, ((z - vr.z0) / (vr.z1 - vr.z0)) * H)),
          maxStepUp: 1.8,
        });
        addBridgeVolume({
          minX: Math.min(vr.x - 4, vr.x < 0 ? -R - 6 : R - 14),
          maxX: Math.max(vr.x + 4, vr.x < 0 ? -R + 14 : R + 6),
          minZ: vr.z1 - 5,
          maxZ: vr.z1 + 9,
          surfaceY: H,
          maxStepUp: 2.0,
        });
      }
    }
  }
  buildSecondRingViaduct();

  // =========================================================================
  // 6. 中心喷泉小广场（兼容白鸽群与喷泉水花互动）
  // =========================================================================
  const fountainGroup = new THREE.Group();
  fountainGroup.position.set(FOUNTAIN_POS.x, 0.04, FOUNTAIN_POS.z);
  worldRoot.add(fountainGroup);

  const fountainPad = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 5.4, 0.08, 32), sharedMats.plaza);
  fountainPad.position.y = 0.02;
  fountainPad.receiveShadow = true;
  fountainGroup.add(fountainPad);

  const basinOuter = new THREE.Mesh(new THREE.CylinderGeometry(2.55, 2.75, 0.62, 16), sharedMats.stoneLight);
  basinOuter.position.y = 0.31;
  basinOuter.castShadow = true;
  fountainGroup.add(basinOuter);

  const fountainWater = new THREE.Mesh(new THREE.CylinderGeometry(2.38, 2.38, 0.08, 24), sharedMats.water);
  fountainWater.position.y = 0.56;
  fountainGroup.add(fountainWater);

  const pillar1 = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.52, 1.5, 12), sharedMats.stoneMid);
  pillar1.position.y = 1.2;
  fountainGroup.add(pillar1);

  const bowl2 = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 0.45, 0.35, 16), sharedMats.stoneLight);
  bowl2.position.y = 1.9;
  fountainGroup.add(bowl2);

  const rippleRings = [];
  const rippleGeo = new THREE.RingGeometry(0.32, 0.42, 24);
  rippleGeo.rotateX(-Math.PI / 2);
  for (let i = 0; i < 3; i++) {
    const mat = sharedMats.ripple.clone();
    const ring = new THREE.Mesh(rippleGeo, mat);
    ring.position.y = 0.62 + i * 0.004;
    fountainGroup.add(ring);
    rippleRings.push({ mesh: ring, mat, phase: i / 3 });
  }

  const waterDrops = [];
  const dropGeo = new THREE.SphereGeometry(0.085, 7, 6);
  for (let i = 0; i < 16; i++) {
    const drop = new THREE.Mesh(dropGeo, sharedMats.droplet);
    fountainGroup.add(drop);
    waterDrops.push({
      mesh: drop,
      angle: (i / 16) * Math.PI * 2,
      phase: (i * 0.19) % 1,
      speed: 0.72 + (i % 4) * 0.1,
      reach: 0.85 + (i % 3) * 0.48,
    });
  }
  colliders.push({ x: FOUNTAIN_POS.x, z: FOUNTAIN_POS.z, radius: 2.8, height: 3.2, standable: false });

  // =========================================================================
  // 7. 5×5 大区块高合批流式加载（保持 10×10 确定性街区排布，Draw Calls 压低 65%+）
  // =========================================================================
  const chunkContainer = new THREE.Group();
  chunkContainer.name = 'ChengduChunks';
  worldRoot.add(chunkContainer);
  const chunkManager = new ChunkManager(chunkContainer, {
    worldSize: M.worldSize,
    chunkSize: M.chunkSize,
    groundRadius: 320,
    aerialRadius: 560,
    groundShadowRadius: 210,
    aerialShadowRadius: 280,
  });

  // 确定性伪随机函数，保证每次启动城市排布完全一致
  let seed = 20260339;
  function rand() {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  // 方案 A：五大片区精细建筑原型与高清昼夜立面工厂 + 街区石材人行道底板 + 街道阻车石球/金属防撞柱
  const buildingFactory = createChengduBuildingFactory();
  const bollardProps = createChengduBollardProps();
  const sidewalkPadMat = new THREE.MeshStandardMaterial({ color: 0xe6dcc9, roughness: 0.86, metalness: 0.02 });

  const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 2.4, 7);
  const crownGeo = new THREE.IcosahedronGeometry(1.45, 1);
  const lampPoleGeo = new THREE.CylinderGeometry(0.08, 0.12, 4.6, 6);
  const lampBulbGeo = new THREE.SphereGeometry(0.24, 8, 6);
  const tmpColor = new THREE.Color();

  // 按 5×5 渲染大区块归集 10×10 确定性生成的数据，确保每栋建筑/树木/路灯/阻车柱坐标 100% 不变
  const renderBuckets = chunkManager.chunks.map((chunk) => ({
    chunk,
    buildings: [],
    trees: [],
    lamps: [],
    stoneBollards: [],
    metalBollards: [],
    guardrails: [],
  }));

  for (let cx = 0; cx < 10; cx++) {
    for (let cz = 0; cz < 10; cz++) {
      const minX = -500 + cx * 100;
      const minZ = -500 + cz * 100;
      const rx = Math.min(chunkManager.gridCount - 1, Math.floor((cx * 100) / chunkManager.chunkSize));
      const rz = Math.min(chunkManager.gridCount - 1, Math.floor((cz * 100) / chunkManager.chunkSize));
      const bucket = renderBuckets[rx * chunkManager.gridCount + rz];
      const { buildings, trees, lamps, stoneBollards, metalBollards, guardrails } = bucket;

      // 打破呆板 22m 均匀棋盘格：按片区密度、天际线高度场与留白口袋广场生成错落街区
      const centerDist = getChengduDistrict(minX + 50, minZ + 50);
      const step = centerDist.id === 'west' ? 18 : centerDist.id === 'south' ? 25 : 21;

      for (let gx = minX + 11; gx < minX + 95; gx += step) {
        for (let gz = minZ + 11; gz < minZ + 95; gz += step) {
          const jx = gx + (rand() - 0.5) * (step * 0.36);
          const jz = gz + (rand() - 0.5) * (step * 0.36);
          if (Math.abs(jx) > 474 || Math.abs(jz) > 474) continue;
          if (isInRiver(jx, jz, 11)) continue;
          if (isInReservedZone(jx, jz, 7)) continue;
          if (isOnMainRoad(jx, jz, 9)) continue;

          const dist = getChengduDistrict(jx, jz);
          const baseOrtho = Math.floor(rand() * 4) * (Math.PI * 0.5);
          const microYaw = (dist.id === 'west' || dist.id === 'north') ? (rand() - 0.5) * 0.14 : 0;
          const rotY = baseOrtho + microYaw;
          const variant = Math.floor(rand() * 3);

          // 天际线高度场：核心与金融城高耸，外围自然起伏过渡
          const radial = Math.hypot(jx, jz);
          const skylineBoost = Math.max(0.72, 1.25 - radial / 650);

          if (dist.id === 'north') {
            // 北区熊猫基地：55% 大留白给茂密竹海 + 架空驿站/八角亭/错层小院
            if (rand() < 0.24) {
              buildings.push({ x: jx, z: jz, w: 9.5 + rand() * 3.5, d: 8.8 + rand() * 3.5, h: 4.8 + rand() * 3.6, distId: dist.id, rotY, variant });
            } else {
              trees.push({ x: jx, z: jz, scale: 1.1 + rand() * 0.7, tint: 0x3da864 });
              trees.push({ x: jx + 4.5, z: jz - 3.5, scale: 0.9 + rand() * 0.6, tint: 0x52c478 });
            }
          } else if (dist.id === 'west') {
            // 西区宽窄巷子/锦里：18m 细密街区 + 16% 口袋院坝留白
            if (rand() < 0.72) {
              const isCourtyard = variant === 1;
              buildings.push({
                x: jx,
                z: jz,
                w: (isCourtyard ? 11.5 : 8.5) + rand() * 3.5,
                d: (isCourtyard ? 10.5 : 8.0) + rand() * 3.5,
                h: 5.5 + rand() * 4.5,
                distId: dist.id,
                rotY,
                variant,
              });
            } else {
              trees.push({ x: jx, z: jz, scale: 1.0 + rand() * 0.4, tint: 0xf0bc42 });
            }
          } else if (dist.id === 'south') {
            // 南区金融城：25m 大地块 + 25% 开放广场 + 八角/退台/椭圆摩天楼群
            if (rand() < 0.75) {
              buildings.push({
                x: jx,
                z: jz,
                w: 12 + rand() * 5.0,
                d: 11.5 + rand() * 5.0,
                h: (22 + rand() * 36) * skylineBoost,
                distId: dist.id,
                rotY,
                variant,
              });
            } else {
              trees.push({ x: jx, z: jz, scale: 1.0 + rand() * 0.35, tint: 0xf4c44e });
            }
          } else if (dist.id === 'east') {
            // 东区猛追湾/东郊记忆：锯齿厂房 / 红砖烟囱 / 集装箱错拼 Loft
            if (rand() < 0.72) {
              buildings.push({
                x: jx,
                z: jz,
                w: 10.5 + rand() * 4.5,
                d: 9.5 + rand() * 4.5,
                h: 9.5 + rand() * 14,
                distId: dist.id,
                rotY,
                variant,
              });
            } else {
              trees.push({ x: jx, z: jz, scale: 1.0 + rand() * 0.4, tint: 0x6ec06b });
            }
          } else {
            // 中区春熙路：退台商厦 / 骑楼连廊 / L 型转角百货
            if (rand() < 0.76) {
              buildings.push({
                x: jx,
                z: jz,
                w: 10.5 + rand() * 4.5,
                d: 10 + rand() * 4.5,
                h: (14 + rand() * 20) * skylineBoost,
                distId: dist.id,
                rotY,
                variant,
              });
            } else {
              trees.push({ x: jx, z: jz, scale: 1.0 + rand() * 0.35, tint: 0xf5c84c });
            }
          }
        }
      }

      // 沿天府大道、蜀都大道、一环路补充银杏行道树、路灯与路缘阻车石球/金属防撞柱
      for (let t = minX + 16; t < minX + 98; t += 28) {
        const candidates = [
          [t, 11.5],
          [t, -11.5],
        ];
        for (const [lx, lz] of candidates) {
          if (lz >= minZ && lz < minZ + 100 && Math.abs(lx) > 22 && !isInRiver(lx, lz, 4) && !isInReservedZone(lx, lz, 2)) {
            lamps.push([lx, lz, lz > 0 ? -Math.PI * 0.5 : Math.PI * 0.5]);
            if (Math.abs(lx) > 30) trees.push({ x: lx + 6, z: lz + (lz > 0 ? 3 : -3), scale: 0.95, tint: 0xf4c542 });
            const bz = lz > 0 ? 9.6 : -9.6;
            const dist = getChengduDistrict(lx, bz);
            const targetArr = (dist.id === 'center' || dist.id === 'west') ? stoneBollards : metalBollards;
            for (const off of [-2.2, 2.2]) {
              const bx = lx + off;
              if (!isInRiver(bx, bz, 4) && !isInReservedZone(bx, bz, 2)) {
                targetArr.push({ x: bx, y: 0.02, z: bz, rotY: 0 });
              }
            }
            for (const goff of [12.7, 15.3]) {
              const gx = lx + goff;
              if (
                Math.abs(gx) > 24 &&
                Math.abs(gx) < 470 &&
                Math.abs(Math.abs(gx) - r1) > 16 &&
                Math.abs(Math.abs(gx) - r2) > 16 &&
                Math.abs(Math.abs(gx) - 380) > 12 &&
                !isInRiver(gx, bz, 5) &&
                !isInReservedZone(gx, bz, 3)
              ) {
                guardrails.push({ x: gx, y: 0.02, z: bz, rotY: 0 });
              }
            }
          }
        }
      }
      for (let t = minZ + 16; t < minZ + 98; t += 28) {
        const candidates = [
          [12.5, t],
          [-12.5, t],
        ];
        for (const [lx, lz] of candidates) {
          if (lx >= minX && lx < minX + 100 && Math.abs(lz) > 22 && !isInRiver(lx, lz, 4) && !isInReservedZone(lx, lz, 2)) {
            lamps.push([lx, lz, lx > 0 ? 0 : Math.PI]);
            if (Math.abs(lz) > 30) trees.push({ x: lx + (lx > 0 ? 3.2 : -3.2), z: lz + 6, scale: 0.95, tint: 0xf4c542 });
            const bx = lx > 0 ? 10.5 : -10.5;
            const dist = getChengduDistrict(bx, lz);
            const targetArr = (dist.id === 'center' || dist.id === 'west') ? stoneBollards : metalBollards;
            for (const off of [-2.2, 2.2]) {
              const bz = lz + off;
              if (!isInRiver(bx, bz, 4) && !isInReservedZone(bx, bz, 2)) {
                targetArr.push({ x: bx, y: 0.02, z: bz, rotY: Math.PI * 0.5 });
              }
            }
            for (const goff of [12.7, 15.3]) {
              const gz = lz + goff;
              if (
                Math.abs(gz) > 24 &&
                Math.abs(gz) < 470 &&
                Math.abs(Math.abs(gz) - r1) > 16 &&
                Math.abs(Math.abs(gz) - r2) > 16 &&
                Math.abs(Math.abs(gz) - 380) > 12 &&
                !isInRiver(bx, gz, 5) &&
                !isInReservedZone(bx, gz, 3)
              ) {
                guardrails.push({ x: bx, y: 0.02, z: gz, rotY: Math.PI * 0.5 });
              }
            }
          }
        }
      }
    }
  }

  const ginkgoTints = new Set([0xf0bc42, 0xf4c44e, 0xf5c84c, 0xf4c542]);
  const ginkgoChunkBindings = [];
  const planeTreeTint = 0x6ec06b;
  const planeTreeChunkBindings = [];
  const lampChunkBindings = [];
  const lotusLampGlassMats = [];
  const chineseLampGlowMats = [];
  let currentTimeOfDay = 'day';

  function populatePlaceholderTrees(targetGroup, list) {
    const trunkInst = new THREE.InstancedMesh(trunkGeo, sharedMats.trunk, list.length);
    const crownInst = new THREE.InstancedMesh(crownGeo, sharedMats.foliage, list.length);
    crownInst.castShadow = true;
    for (let i = 0; i < list.length; i++) {
      const tr = list[i];
      dummy.position.set(tr.x, 1.2 * tr.scale, tr.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(tr.scale, tr.scale, tr.scale);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(tr.x, 3.2 * tr.scale, tr.z);
      dummy.scale.set(tr.scale, tr.scale * 1.05, tr.scale);
      dummy.updateMatrix();
      crownInst.setMatrixAt(i, dummy.matrix);
      tmpColor.setHex(tr.tint);
      crownInst.setColorAt(i, tmpColor);
    }
    trunkInst.instanceMatrix.needsUpdate = true;
    crownInst.instanceMatrix.needsUpdate = true;
    if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;
    trunkInst.computeBoundingSphere();
    crownInst.computeBoundingSphere();
    targetGroup.add(trunkInst, crownInst);
    return [trunkInst, crownInst];
  }

  for (const { chunk, buildings, trees, lamps, stoneBollards, metalBollards, guardrails } of renderBuckets) {
    // 1) 本 Chunk 15种精细建筑原型 + 近景细节套件（雨棚/店招/灯笼/屋顶设备）+ 街区石材人行道底板
    if (buildings.length > 0) {
      buildingFactory.populateChunkBuildings(chunk.group, chunk.detailGroup, buildings, colliders);

      const urbanPads = buildings.filter((b) => b.distId !== 'north');
      if (urbanPads.length > 0) {
        const padInst = new THREE.InstancedMesh(unitBoxGeo, sidewalkPadMat, urbanPads.length);
        padInst.receiveShadow = true;
        for (let i = 0; i < urbanPads.length; i++) {
          const b = urbanPads[i];
          dummy.position.set(b.x, 0.06, b.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(b.w + 5.6, 0.14, b.d + 5.6);
          dummy.updateMatrix();
          padInst.setMatrixAt(i, dummy.matrix);
        }
        padInst.instanceMatrix.needsUpdate = true;
        padInst.computeBoundingSphere();
        chunk.group.add(padInst);
      }
      chunk.hasContent = true;
    }

    // 2) 本 Chunk 树木合批（银杏升级为 ginkgo-tree.glb，东区法国梧桐升级为 plane-tree.glb，北区竹林保持低模合批）
    if (trees.length > 0) {
      const ginkgoTrees = [];
      const planeTrees = [];
      const otherTrees = [];
      for (let i = 0; i < trees.length; i++) {
        const tr = trees[i];
        colliders.push({ x: tr.x, z: tr.z, radius: 0.72 * tr.scale, height: 4.2 * tr.scale, standable: false });
        if (ginkgoTints.has(tr.tint)) ginkgoTrees.push(tr);
        else if (tr.tint === planeTreeTint) planeTrees.push(tr);
        else otherTrees.push(tr);
      }
      if (otherTrees.length > 0) {
        populatePlaceholderTrees(chunk.group, otherTrees);
      }
      if (ginkgoTrees.length > 0) {
        const fallbackMeshes = populatePlaceholderTrees(chunk.group, ginkgoTrees);
        ginkgoChunkBindings.push({ chunk, ginkgoTrees, fallbackMeshes });
      }
      if (planeTrees.length > 0) {
        const fallbackMeshes = populatePlaceholderTrees(chunk.group, planeTrees);
        planeTreeChunkBindings.push({ chunk, planeTrees, fallbackMeshes });
      }
      chunk.hasContent = true;
    }

    // 3) 本 Chunk 路灯合批（2 Draw Calls: 灯杆 + 灯泡）
    if (lamps.length > 0) {
      const poleInst = new THREE.InstancedMesh(lampPoleGeo, sharedMats.darkIron, lamps.length);
      const bulbInst = new THREE.InstancedMesh(lampBulbGeo, sharedMats.lampBulb, lamps.length);
      for (let i = 0; i < lamps.length; i++) {
        const [lx, lz] = lamps[i];
        dummy.position.set(lx, 2.3, lz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        poleInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(lx, 4.65, lz);
        dummy.updateMatrix();
        bulbInst.setMatrixAt(i, dummy.matrix);

        colliders.push({ x: lx, z: lz, radius: 0.28, height: 4.7, standable: false });
      }
      poleInst.instanceMatrix.needsUpdate = true;
      bulbInst.instanceMatrix.needsUpdate = true;
      poleInst.computeBoundingSphere();
      bulbInst.computeBoundingSphere();
      chunk.group.add(poleInst, bulbInst);
      lampChunkBindings.push({ chunk, lamps, fallbackMeshes: [poleInst, bulbInst] });
      chunk.hasContent = true;
    }

    // 4) 本 Chunk 街道阻车石球 & 金属防撞柱（挂入 detailGroup，远景自动剔除）
    if (stoneBollards.length > 0) {
      bollardProps.addStoneBollards(chunk.detailGroup, stoneBollards, colliders);
      chunk.hasContent = true;
    }
    if (metalBollards.length > 0) {
      bollardProps.addMetalBollards(chunk.detailGroup, metalBollards, colliders);
      chunk.hasContent = true;
    }
    if (guardrails.length > 0) {
      bollardProps.addRoadGuardrails(chunk.detailGroup, guardrails, colliders);
      chunk.hasContent = true;
    }
  }

  // 天府广场四象限斜角 & 中心喷泉小广场阻车石球护栏（避开四向主干道入口）
  const plazaStoneItems = [];
  const plazaBollardR = M.plazaRadius - 0.55;
  for (const baseDeg of [35, 125, 215, 305]) {
    for (let k = 0; k < 4; k++) {
      const ang = ((baseDeg + k * 6.5) * Math.PI) / 180;
      plazaStoneItems.push({
        x: Math.cos(ang) * plazaBollardR,
        y: 0.06,
        z: Math.sin(ang) * plazaBollardR,
        rotY: -ang,
      });
    }
  }
  for (const baseDeg of [40, 50, 130, 140, 220, 230, 310, 320]) {
    const ang = (baseDeg * Math.PI) / 180;
    plazaStoneItems.push({
      x: FOUNTAIN_POS.x + Math.cos(ang) * 4.95,
      y: 0.08,
      z: FOUNTAIN_POS.z + Math.sin(ang) * 4.95,
      rotY: -ang,
    });
  }
  bollardProps.addStoneBollards(worldRoot, plazaStoneItems, colliders);

  // 天府广场内环景观节点、中心喷泉小广场四角与锦江/主干道人行道景观暖光地灯柱（bollard-light.glb）
  const lightBollardItems = [];
  const plazaLightR = M.plazaRadius - 2.3;
  for (const deg of [26, 64, 116, 154, 206, 244, 296, 334]) {
    const ang = (deg * Math.PI) / 180;
    lightBollardItems.push({
      x: Math.cos(ang) * plazaLightR,
      y: 0.06,
      z: Math.sin(ang) * plazaLightR,
      rotY: -ang,
    });
  }
  for (const deg of [0, 90, 180, 270]) {
    const ang = (deg * Math.PI) / 180;
    lightBollardItems.push({
      x: FOUNTAIN_POS.x + Math.cos(ang) * 4.95,
      y: 0.08,
      z: FOUNTAIN_POS.z + Math.sin(ang) * 4.95,
      rotY: -ang,
    });
  }
  // 沿天府大道与蜀都大道靠近核心区的人行道景观节点补充暖光地灯柱
  for (const { chunk, lamps } of renderBuckets) {
    const chunkLights = [];
    for (let i = 0; i < lamps.length; i += 2) {
      const [lx, lz] = lamps[i];
      let bx = lx;
      let bz = lz;
      let rotY = 0;
      if (Math.abs(Math.abs(lz) - 11.5) < 0.2) {
        bx = lx - 1.8;
        bz = lz + (lz > 0 ? 0.55 : -0.55);
        rotY = lz > 0 ? Math.PI : 0;
      } else {
        bx = lx + (lx > 0 ? 0.55 : -0.55);
        bz = lz - 1.8;
        rotY = lx > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
      }
      if (isInRiver(bx, bz, 4) || isInReservedZone(bx, bz, 2)) continue;
      chunkLights.push({ x: bx, y: 0.02, z: bz, rotY });
    }
    if (chunkLights.length > 0) {
      bollardProps.addLightBollards(chunk.detailGroup, chunkLights, colliders);
      chunk.hasContent = true;
    }
  }
  bollardProps.addLightBollards(worldRoot, lightBollardItems, colliders);

  // 异步加载 Blender 减面优化版双分类垃圾桶 GLB（121.6 KB / 5,902 tris），合并为 2 Draw Calls 的 InstancedMesh 沿主干道与广场人行道布置
  const trashBinPlacements = [
    { x: 14.2, z: -15.6, rotY: -Math.PI * 0.25 },
    { x: -14.2, z: 15.6, rotY: Math.PI * 0.75 },
    { x: 16.5, z: -22.0, rotY: -Math.PI * 0.5 },
  ];
  for (const { lamps } of renderBuckets) {
    for (let i = 0; i < lamps.length; i += 2) {
      const [lx, lz] = lamps[i];
      let bx = lx;
      let bz = lz;
      let rotY = 0;
      if (Math.abs(Math.abs(lz) - 11.5) < 0.2) {
        bx = lx + 1.8;
        bz = lz + (lz > 0 ? 0.6 : -0.6);
        rotY = lz > 0 ? Math.PI : 0;
      } else {
        bx = lx + (lx > 0 ? 0.6 : -0.6);
        bz = lz + 1.8;
        rotY = lx > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
      }
      if (isInRiver(bx, bz, 4) || isInReservedZone(bx, bz, 2)) continue;
      trashBinPlacements.push({ x: bx, z: bz, rotY });
    }
  }
  for (const tb of trashBinPlacements) {
    colliders.push({ x: tb.x, z: tb.z, radius: 0.65, height: 1.35, standable: false });
  }
  if (trashBinPlacements.length > 0) {
    const trashLoader = new GLTFLoader();
    trashLoader.load(
      '/models/trash-bin.glb',
      (gltf) => {
        scheduleGlbTask(() => {
          const { parts } = optimizeGlbParts(gltf.scene, {
            scale: 1.15,
            centerXZ: true,
            groundMinY: true,
          });
          const binGroup = new THREE.Group();
          binGroup.name = 'ChengduTrashBins';
          const matDummy = new THREE.Object3D();
          const identityMat = new THREE.Matrix4();
          for (const part of parts) {
            let geom = part.geometry;
            if (part.localMatrix && !part.localMatrix.equals(identityMat)) {
              geom = part.geometry.clone();
              geom.applyMatrix4(part.localMatrix);
            }
            const inst = new THREE.InstancedMesh(geom, part.material, trashBinPlacements.length);
            inst.castShadow = part.castShadow;
            inst.receiveShadow = part.receiveShadow;
            for (let i = 0; i < trashBinPlacements.length; i++) {
              const tb = trashBinPlacements[i];
              matDummy.position.set(tb.x, 0.02, tb.z);
              matDummy.rotation.set(0, tb.rotY, 0);
              matDummy.scale.set(1, 1, 1);
              matDummy.updateMatrix();
              inst.setMatrixAt(i, matDummy.matrix);
            }
            inst.instanceMatrix.needsUpdate = true;
            inst.computeBoundingSphere();
            binGroup.add(inst);
          }
          worldRoot.add(binGroup);
        });
      },
      undefined,
      (err) => {
        console.warn('[ChengduWorld] trash-bin.glb 加载失败:', err);
      }
    );
  }

  // 异步加载 Blender 减面优化版成都公交站台 GLB（162.5 KB / 6,122 tris / 含 3 张打包贴图），沿天府大道、蜀都大道与一环路公交线人行道布置
  const busShelterCandidates = [
    // 天府广场周边（出生点附近立即可见）
    { x: 30, z: -13.4, rotY: 0 },
    { x: -34, z: 13.4, rotY: Math.PI },
    { x: -14.4, z: 38, rotY: Math.PI * 0.5 },
    { x: 14.4, z: -48, rotY: -Math.PI * 0.5 },
    // 天府大道沿线
    { x: 14.4, z: 96, rotY: -Math.PI * 0.5 },
    { x: -14.4, z: -102, rotY: Math.PI * 0.5 },
    { x: 14.4, z: 204, rotY: -Math.PI * 0.5 },
    { x: -14.4, z: -204, rotY: Math.PI * 0.5 },
    // 蜀都大道沿线
    { x: 96, z: -13.4, rotY: 0 },
    { x: -96, z: 13.4, rotY: Math.PI },
    { x: 204, z: 13.4, rotY: Math.PI },
    { x: -204, z: -13.4, rotY: 0 },
    // 一环路公交巡游线（与一环小巴呼应）
    { x: -72, z: -149.2, rotY: 0 },
    { x: 72, z: 149.2, rotY: Math.PI },
    { x: -149.2, z: 72, rotY: Math.PI * 0.5 },
    { x: 149.2, z: -72, rotY: -Math.PI * 0.5 },
  ];
  const busShelterPlacements = busShelterCandidates.filter(
    (s) => !isInRiver(s.x, s.z, 6) && !isInReservedZone(s.x, s.z, 4)
  );
  for (const bs of busShelterPlacements) {
    colliders.push({ x: bs.x, z: bs.z, radius: 2.15, height: 3.0, standable: false });
  }
  if (busShelterPlacements.length > 0) {
    const shelterLoader = new GLTFLoader();
    shelterLoader.load(
      '/models/bus-shelter.glb',
      (gltf) => {
        scheduleGlbTask(() => {
          const { parts } = optimizeGlbParts(gltf.scene, {
            scale: 1.08,
            centerXZ: true,
            groundMinY: true,
          });
          const shelterGroup = new THREE.Group();
          shelterGroup.name = 'ChengduBusShelters';
          const matDummy = new THREE.Object3D();
          const identityMat = new THREE.Matrix4();
          for (const part of parts) {
            let geom = part.geometry;
            if (part.localMatrix && !part.localMatrix.equals(identityMat)) {
              geom = part.geometry.clone();
              geom.applyMatrix4(part.localMatrix);
            }
            const inst = new THREE.InstancedMesh(geom, part.material, busShelterPlacements.length);
            inst.castShadow = part.castShadow;
            inst.receiveShadow = part.receiveShadow;
            for (let i = 0; i < busShelterPlacements.length; i++) {
              const bs = busShelterPlacements[i];
              matDummy.position.set(bs.x, 0.02, bs.z);
              matDummy.rotation.set(0, bs.rotY, 0);
              matDummy.scale.set(1, 1, 1);
              matDummy.updateMatrix();
              inst.setMatrixAt(i, matDummy.matrix);
            }
            inst.instanceMatrix.needsUpdate = true;
            inst.computeBoundingSphere();
            shelterGroup.add(inst);
          }
          worldRoot.add(shelterGroup);
        });
      },
      undefined,
      (err) => {
        console.warn('[ChengduWorld] bus-shelter.glb 加载失败:', err);
      }
    );
  }

  // 异步加载 Blender 减面优化版蜀都大道悬臂红绿灯 GLB（163.5 KB / 6,218 tris / 含烘焙 512×256 路牌贴图），
  // 使用 centerXZ: false 保持灯杆底座位于原点，通过 InstancedMesh 合批布置于天府广场及蜀都大道一环路口人行道
  const trafficLightGlowMats = [];
  let isTrafficLightSunset = false;
  const trafficLightCandidates = [
    // 天府广场东西口（蜀都大道）
    { x: -21.0, z: 10.0, rotY: -Math.PI * 0.5 },
    { x: -21.0, z: -10.0, rotY: Math.PI * 0.5 },
    { x: 21.0, z: 10.0, rotY: -Math.PI * 0.5 },
    { x: 21.0, z: -10.0, rotY: Math.PI * 0.5 },
    // 天府广场南北口（天府大道）
    { x: 11.2, z: -21.5, rotY: 0 },
    { x: -11.2, z: 21.5, rotY: Math.PI },
    // 蜀都大道 × 西一环路口
    { x: -149.5, z: 10.0, rotY: -Math.PI * 0.5 },
    { x: -130.5, z: -10.0, rotY: Math.PI * 0.5 },
    // 蜀都大道 × 东一环路口
    { x: 130.5, z: 10.0, rotY: -Math.PI * 0.5 },
    { x: 149.5, z: -10.0, rotY: Math.PI * 0.5 },
  ];
  const trafficLightPlacements = trafficLightCandidates.filter(
    (p) => !isInRiver(p.x, p.z, 5)
  );
  for (const tl of trafficLightPlacements) {
    colliders.push({ x: tl.x, z: tl.z, radius: 0.42, height: 6.4, standable: false });
  }
  if (trafficLightPlacements.length > 0) {
    const trafficLightLoader = new GLTFLoader();
    trafficLightLoader.load(
      '/models/traffic-light-shudu.glb',
      (gltf) => {
        scheduleGlbTask(() => {
          const { parts } = optimizeGlbParts(gltf.scene, {
            scale: 1.18,
            centerXZ: false,
            groundMinY: true,
          });
          const tlGroup = new THREE.Group();
          tlGroup.name = 'ChengduTrafficLights';
          const matDummy = new THREE.Object3D();
          const identityMat = new THREE.Matrix4();
          for (const part of parts) {
            let geom = part.geometry;
            if (part.localMatrix && !part.localMatrix.equals(identityMat)) {
              geom = part.geometry.clone();
              geom.applyMatrix4(part.localMatrix);
            }
            if (part.material && part.material.emissive && part.material.emissiveIntensity > 0.5) {
              const baseIntensity = part.material.emissiveIntensity;
              trafficLightGlowMats.push({ mat: part.material, baseIntensity });
              if (isTrafficLightSunset) {
                part.material.emissiveIntensity = baseIntensity * 1.45;
              }
            }
            const inst = new THREE.InstancedMesh(geom, part.material, trafficLightPlacements.length);
            inst.castShadow = part.castShadow;
            inst.receiveShadow = part.receiveShadow;
            for (let i = 0; i < trafficLightPlacements.length; i++) {
              const tl = trafficLightPlacements[i];
              matDummy.position.set(tl.x, 0.02, tl.z);
              matDummy.rotation.set(0, tl.rotY, 0);
              matDummy.scale.set(1, 1, 1);
              matDummy.updateMatrix();
              inst.setMatrixAt(i, matDummy.matrix);
            }
            inst.instanceMatrix.needsUpdate = true;
            inst.computeBoundingSphere();
            tlGroup.add(inst);
          }
          worldRoot.add(tlGroup);
        });
      },
      undefined,
      (err) => {
        console.warn('[ChengduWorld] traffic-light-shudu.glb 加载失败:', err);
      }
    );
  }

  // 异步加载 Blender 减面优化版园林绿植三件套 GLB（flowerbed 185.3 KB / trimmed-hedge 94.4 KB / grass-tuft 14.4 KB），
  // 烘焙顶点色零贴图并通过 optimizeGlbParts + InstancedMesh 合批（全场仅 4~5 Draw Calls）沿广场与主干道人行道绿化带布置
  const flowerbedPlacements = [];
  const hedgePlacements = [];
  const grassTuftPlacements = [];

  // 天府广场四象限外缘花坛 + 草丛点缀
  const plazaFlowerR = M.plazaRadius + 1.45;
  for (const deg of [45, 135, 225, 315]) {
    const ang = (deg * Math.PI) / 180;
    const fx = Math.cos(ang) * plazaFlowerR;
    const fz = Math.sin(ang) * plazaFlowerR;
    flowerbedPlacements.push({ x: fx, z: fz, rotY: -ang, scale: 1.08 });
    for (const offDeg of [-9, 9]) {
      const gAng = ((deg + offDeg) * Math.PI) / 180;
      grassTuftPlacements.push({
        x: Math.cos(gAng) * (plazaFlowerR + 0.35),
        z: Math.sin(gAng) * (plazaFlowerR + 0.35),
        rotY: gAng * 2.1,
        scale: 1.05 + (Math.abs(offDeg) % 3) * 0.1,
      });
    }
  }

  // 中心喷泉小广场四角花坛 + 草丛
  for (const deg of [45, 135, 225, 315]) {
    const ang = (deg * Math.PI) / 180;
    const fx = FOUNTAIN_POS.x + Math.cos(ang) * 6.3;
    const fz = FOUNTAIN_POS.z + Math.sin(ang) * 6.3;
    if (!isOnMainRoad(fx, fz, 1.5)) {
      flowerbedPlacements.push({ x: fx, z: fz, rotY: -ang, scale: 1.02 });
      for (const side of [-1, 1]) {
        const tx = -Math.sin(ang) * side * 1.75;
        const tz = Math.cos(ang) * side * 1.75;
        grassTuftPlacements.push({
          x: fx + tx,
          z: fz + tz,
          rotY: ang + side * 1.2,
          scale: side > 0 ? 1.15 : 0.95,
        });
      }
    }
  }

  // 天府大道与蜀都大道人行道绿化带（避开路灯/垃圾桶/防撞柱与主干道路面）
  for (const { lamps } of renderBuckets) {
    for (let i = 0; i < lamps.length; i++) {
      const [lx, lz] = lamps[i];
      const isShudu = Math.abs(Math.abs(lz) - 11.5) < 0.2;
      const gx = isShudu ? lx + 14.0 : lx + (lx > 0 ? 2.1 : -2.1);
      const gz = isShudu ? lz + (lz > 0 ? 2.1 : -2.1) : lz + 14.0;
      const rotY = isShudu ? Math.PI * 0.5 : 0;
      if (Math.abs(gx) > 465 || Math.abs(gz) > 465) continue;
      if (isInRiver(gx, gz, 4.5) || isInReservedZone(gx, gz, 3.0) || isOnMainRoad(gx, gz, 1.5)) continue;

      if (i % 2 === 0) {
        flowerbedPlacements.push({ x: gx, z: gz, rotY, scale: 1.05 });
      } else {
        hedgePlacements.push({ x: gx, z: gz, rotY, scale: 1.18 });
      }
      for (const endSign of [-1, 1]) {
        const offset = endSign * 1.7;
        const tx = gx + (isShudu ? offset : 0);
        const tz = gz + (isShudu ? 0 : offset);
        if (!isInRiver(tx, tz, 4.0) && !isInReservedZone(tx, tz, 2.5) && !isOnMainRoad(tx, tz, 1.0)) {
          grassTuftPlacements.push({
            x: tx,
            z: tz,
            rotY: ((tx * 1.7 + tz * 2.3) % 6.2831853),
            scale: endSign > 0 ? 1.18 : 0.96,
          });
        }
      }
    }
  }

  for (const fb of flowerbedPlacements) {
    colliders.push({ x: fb.x, z: fb.z, radius: 1.0, height: 0.78, standable: false });
  }
  for (const hg of hedgePlacements) {
    colliders.push({ x: hg.x, z: hg.z, radius: 0.85, height: 0.88, standable: false });
  }

  const gardenLoader = new GLTFLoader();
  function loadInstancedGardenAsset(url, groupName, placements, classifyMaterial) {
    if (placements.length === 0) return;
    gardenLoader.load(
      url,
      (gltf) => {
        scheduleGlbTask(() => {
          const { parts } = optimizeGlbParts(gltf.scene, {
            scale: 1.0,
            centerXZ: true,
            groundMinY: true,
            classifyMaterial,
          });
          const grp = new THREE.Group();
          grp.name = groupName;
          const matDummy = new THREE.Object3D();
          const identityMat = new THREE.Matrix4();
          for (const part of parts) {
            let geom = part.geometry;
            if (part.localMatrix && !part.localMatrix.equals(identityMat)) {
              geom = part.geometry.clone();
              geom.applyMatrix4(part.localMatrix);
            }
            const inst = new THREE.InstancedMesh(geom, part.material, placements.length);
            inst.castShadow = part.castShadow;
            inst.receiveShadow = part.receiveShadow;
            for (let i = 0; i < placements.length; i++) {
              const p = placements[i];
              matDummy.position.set(p.x, 0.02, p.z);
              matDummy.rotation.set(0, p.rotY, 0);
              matDummy.scale.setScalar(p.scale || 1.0);
              matDummy.updateMatrix();
              inst.setMatrixAt(i, matDummy.matrix);
            }
            inst.instanceMatrix.needsUpdate = true;
            inst.computeBoundingSphere();
            grp.add(inst);
          }
          worldRoot.add(grp);
        });
      },
      undefined,
      (err) => {
        console.warn(`[ChengduWorld] ${url} 加载失败:`, err);
      }
    );
  }

  loadInstancedGardenAsset(
    '/models/flowerbed.glb',
    'ChengduFlowerbeds',
    flowerbedPlacements,
    (mat) => {
      const n = (mat.name || '').toLowerCase();
      if (n.includes('foliage') || n.includes('flower') || n.includes('leaf') || n.includes('petal')) {
        return { bucket: 'foliage', side: THREE.DoubleSide, castShadow: true, receiveShadow: true };
      }
      return null;
    }
  );

  loadInstancedGardenAsset(
    '/models/trimmed-hedge.glb',
    'ChengduTrimmedHedges',
    hedgePlacements,
    (mat) => {
      const n = (mat.name || '').toLowerCase();
      if (n.includes('leaf') || n.includes('leaves')) {
        return { bucket: 'foliage', side: THREE.DoubleSide, castShadow: true, receiveShadow: true };
      }
      return null;
    }
  );

  loadInstancedGardenAsset(
    '/models/grass-tuft.glb',
    'ChengduGrassTufts',
    grassTuftPlacements,
    () => ({ bucket: 'grass', side: THREE.DoubleSide, castShadow: false, receiveShadow: true })
  );

  // 异步加载 Blender 减面优化版路面细节三件套 GLB（manhole-cover 96KB / drain-grate 19KB / speed-bump 52KB），
  // 通过 optimizeGlbParts + InstancedMesh 合批沿主干道、一环路及关键路口布置（无碰撞阻挡，可直接平滑碾压/骑行通过）
  const manholePlacements = [
    { x: 3.6, z: -20.5, rotY: 0.4 },
    { x: -3.6, z: 20.5, rotY: 2.1 },
    { x: -20.5, z: -3.4, rotY: 1.2 },
    { x: 20.5, z: 3.4, rotY: 3.8 },
  ];
  for (let z = -440, idx = 0; z <= 440; z += 42, idx++) {
    if (
      Math.abs(z) < 26 ||
      Math.abs(Math.abs(z) - r1) < 12 ||
      Math.abs(Math.abs(z) - r2) < 14 ||
      Math.abs(Math.abs(z) - 380) < 10
    ) {
      continue;
    }
    const mx = idx % 2 === 0 ? 4.2 : -4.2;
    if (!isInRiver(mx, z, 5) && !isInReservedZone(mx, z, 2)) {
      manholePlacements.push({ x: mx, z, rotY: (mx * 0.7 + z * 1.1) % 6.2831853 });
    }
  }
  for (let x = -440, idx = 0; x <= 440; x += 42, idx++) {
    if (
      Math.abs(x) < 26 ||
      Math.abs(Math.abs(x) - r1) < 12 ||
      Math.abs(Math.abs(x) - r2) < 14 ||
      Math.abs(Math.abs(x) - 380) < 10
    ) {
      continue;
    }
    const mz = idx % 2 === 0 ? 3.8 : -3.8;
    if (!isInRiver(x, mz, 5) && !isInReservedZone(x, mz, 2)) {
      manholePlacements.push({ x, z: mz, rotY: (x * 0.7 + mz * 1.1) % 6.2831853 });
    }
  }
  for (let t = -r1 + 28, idx = 0; t <= r1 - 28; t += 56, idx++) {
    if (Math.abs(t) < 16) continue;
    const off = idx % 2 === 0 ? 2.8 : -2.8;
    const ringSpots = [
      [t, -r1 + off],
      [t, r1 + off],
      [-r1 + off, t],
      [r1 + off, t],
    ];
    for (const [mx, mz] of ringSpots) {
      if (!isInRiver(mx, mz, 5) && !isInReservedZone(mx, mz, 2)) {
        manholePlacements.push({ x: mx, z: mz, rotY: (mx * 0.7 + mz * 1.1) % 6.2831853 });
      }
    }
  }

  const drainGratePlacements = [];
  const tianfuCurbX = M.tianfuHalfW - 0.35;
  for (let z = -448; z <= 448; z += 32) {
    if (
      Math.abs(z) < 24 ||
      Math.abs(Math.abs(z) - r1) < 14 ||
      Math.abs(Math.abs(z) - r2) < 16 ||
      Math.abs(Math.abs(z) - 380) < 10
    ) {
      continue;
    }
    for (const side of [-1, 1]) {
      const dx = side * tianfuCurbX;
      if (!isInRiver(dx, z, 6) && !isInReservedZone(dx, z, 3)) {
        drainGratePlacements.push({ x: dx, z, rotY: 0 });
      }
    }
  }
  const shuduCurbZ = M.shuduHalfW - 0.35;
  for (let x = -448; x <= 448; x += 32) {
    if (
      Math.abs(x) < 24 ||
      Math.abs(Math.abs(x) - r1) < 14 ||
      Math.abs(Math.abs(x) - r2) < 16 ||
      Math.abs(Math.abs(x) - 380) < 10
    ) {
      continue;
    }
    for (const side of [-1, 1]) {
      const dz = side * shuduCurbZ;
      if (!isInRiver(x, dz, 6) && !isInReservedZone(x, dz, 3)) {
        drainGratePlacements.push({ x, z: dz, rotY: Math.PI * 0.5 });
      }
    }
  }
  for (let t = -r1 + 28; t <= r1 - 28; t += 48) {
    if (Math.abs(t) < 18) continue;
    for (const curbOffset of [r1 - 6.15, r1 + 6.15]) {
      const ringDrains = [
        { x: t, z: -curbOffset, rotY: Math.PI * 0.5 },
        { x: t, z: curbOffset, rotY: Math.PI * 0.5 },
        { x: -curbOffset, z: t, rotY: 0 },
        { x: curbOffset, z: t, rotY: 0 },
      ];
      for (const rd of ringDrains) {
        if (!isInRiver(rd.x, rd.z, 6) && !isInReservedZone(rd.x, rd.z, 3)) {
          drainGratePlacements.push(rd);
        }
      }
    }
  }

  const speedBumpPlacements = [];
  function addSpeedBumpStrip(cx, cz, axis, segCount = 3) {
    if (isInRiver(cx, cz, 5)) return;
    const step = 1.32;
    const start = -((segCount - 1) * 0.5) * step;
    const rotY = axis === 'x' ? Math.PI * 0.5 : 0;
    for (let i = 0; i < segCount; i++) {
      const off = start + i * step;
      const sx = axis === 'x' ? cx + off : cx;
      const sz = axis === 'z' ? cz + off : cz;
      speedBumpPlacements.push({ x: sx, z: sz, rotY });
    }
  }
  const speedBumpStrips = [
    // 天府广场四向出入口
    [4.6, -23.5, 'x', 3], [-4.6, -23.5, 'x', 3],
    [4.6, 23.5, 'x', 3], [-4.6, 23.5, 'x', 3],
    [23.5, 4.1, 'z', 3], [23.5, -4.1, 'z', 3],
    [-23.5, 4.1, 'z', 3], [-23.5, -4.1, 'z', 3],
    // 4S 车行入口前
    [-49, -27.5, 'x', 4],
    // 蜀都大道 × 东西一环路口前
    [124, 4.1, 'z', 3], [124, -4.1, 'z', 3],
    [-124, 4.1, 'z', 3], [-124, -4.1, 'z', 3],
    // 天府大道 × 南北一环路口前
    [4.6, 124, 'x', 3], [-4.6, 124, 'x', 3],
    [4.6, -124, 'x', 3], [-4.6, -124, 'x', 3],
    // 交子之环南北入口
    [4.6, 196, 'x', 3], [-4.6, 196, 'x', 3],
    [4.6, 244, 'x', 3], [-4.6, 244, 'x', 3],
    // 熊猫基地入口前
    [4.6, -304, 'x', 3], [-4.6, -304, 'x', 3],
  ];
  for (const [bx, bz, axis, count] of speedBumpStrips) {
    addSpeedBumpStrip(bx, bz, axis, count);
  }

  const roadSurfaceLoader = new GLTFLoader();
  function loadRoadSurfaceAsset(url, groupName, placements, { scale = 1.0, y = 0.016 } = {}) {
    if (placements.length === 0) return;
    roadSurfaceLoader.load(
      url,
      (gltf) => {
        scheduleGlbTask(() => {
          const { parts } = optimizeGlbParts(gltf.scene, {
            scale,
            centerXZ: true,
            groundMinY: true,
          });
          const grp = new THREE.Group();
          grp.name = groupName;
          const matDummy = new THREE.Object3D();
          const identityMat = new THREE.Matrix4();
          for (const part of parts) {
            let geom = part.geometry;
            if (part.localMatrix && !part.localMatrix.equals(identityMat)) {
              geom = part.geometry.clone();
              geom.applyMatrix4(part.localMatrix);
            }
            const inst = new THREE.InstancedMesh(geom, part.material, placements.length);
            inst.castShadow = false;
            inst.receiveShadow = true;
            for (let i = 0; i < placements.length; i++) {
              const p = placements[i];
              matDummy.position.set(p.x, y, p.z);
              matDummy.rotation.set(0, p.rotY, 0);
              matDummy.scale.set(1, 1, 1);
              matDummy.updateMatrix();
              inst.setMatrixAt(i, matDummy.matrix);
            }
            inst.instanceMatrix.needsUpdate = true;
            inst.computeBoundingSphere();
            grp.add(inst);
          }
          worldRoot.add(grp);
        });
      },
      undefined,
      (err) => {
        console.warn(`[ChengduWorld] ${url} 加载失败:`, err);
      }
    );
  }

  loadRoadSurfaceAsset('/models/manhole-cover.glb', 'ChengduManholeCovers', manholePlacements, { scale: 1.25, y: 0.018 });
  loadRoadSurfaceAsset('/models/drain-grate.glb', 'ChengduDrainGrates', drainGratePlacements, { scale: 1.1, y: -0.04 });
  loadRoadSurfaceAsset('/models/speed-bump.glb', 'ChengduSpeedBumps', speedBumpPlacements, { scale: 1.3, y: 0.015 });

  // 异步加载 Blender 减面优化版银杏树 GLB（173.8 KB / 4,636 tris / 4 材质），按 Chunk 合批替换为 InstancedMesh
  if (ginkgoChunkBindings.length > 0) {
    const ginkgoLoader = new GLTFLoader();
    ginkgoLoader.load(
      '/models/ginkgo-tree.glb',
      (gltf) => {
        scheduleGlbTask(() => {
          const { parts } = optimizeGlbParts(gltf.scene, {
            centerXZ: true,
            groundMinY: true,
            classifyMaterial: (mat) => {
              const mName = mat.name || '';
              if (mName.includes('Leaves')) {
                return { bucket: 'ginkgo_leaves', side: THREE.DoubleSide, castShadow: true, receiveShadow: false };
              }
              return null;
            },
          });
          if (parts.length === 0) return;

          const identityMat = new THREE.Matrix4();
          const bakedParts = parts.map((part) => {
            let geom = part.geometry;
            if (part.localMatrix && !part.localMatrix.equals(identityMat)) {
              geom = part.geometry.clone();
              geom.applyMatrix4(part.localMatrix);
            }
            return {
              geometry: geom,
              material: part.material,
              castShadow: part.castShadow,
              receiveShadow: part.receiveShadow,
            };
          });

          const ginkgoDummy = new THREE.Object3D();
          for (const { chunk, ginkgoTrees, fallbackMeshes } of ginkgoChunkBindings) {
            for (const part of bakedParts) {
              const inst = new THREE.InstancedMesh(part.geometry, part.material, ginkgoTrees.length);
              inst.castShadow = part.castShadow;
              inst.receiveShadow = part.receiveShadow;
              for (let i = 0; i < ginkgoTrees.length; i++) {
                const tr = ginkgoTrees[i];
                const s = 1.32 * tr.scale;
                const yaw = ((tr.x * 13.7 + tr.z * 7.3) % 6.2831853);
                ginkgoDummy.position.set(tr.x, 0.02, tr.z);
                ginkgoDummy.rotation.set(0, yaw, 0);
                ginkgoDummy.scale.set(s, s, s);
                ginkgoDummy.updateMatrix();
                inst.setMatrixAt(i, ginkgoDummy.matrix);
              }
              inst.instanceMatrix.needsUpdate = true;
              inst.computeBoundingSphere();
              chunk.group.add(inst);
            }
            for (const fm of fallbackMeshes) {
              chunk.group.remove(fm);
            }
          }
        });
      },
      undefined,
      (err) => {
        console.warn('[createChengduWorld] ginkgo-tree.glb 加载失败，保留低模占位银杏树:', err);
      }
    );
  }

  // 按片区分流路灯：西区(宽窄/锦里)、北区(熊猫基地)及蜀都大道核心段采用中式仿古宫灯路灯 chinese-street-lamp.glb，其余现代干道采用双臂莲花路灯 lotus-street-lamp.glb
  const isChineseLampSpot = (lx, lz) => {
    const dist = getChengduDistrict(lx, lz);
    if (dist.id === 'west' || dist.id === 'north') return true;
    return Math.abs(Math.abs(lz) - 11.5) < 0.25 && Math.abs(lx) < 90;
  };
  const lotusLampBindings = [];
  const chineseLampBindings = [];
  for (const binding of lampChunkBindings) {
    const chineseList = [];
    const lotusList = [];
    for (const item of binding.lamps) {
      if (isChineseLampSpot(item[0], item[1])) chineseList.push(item);
      else lotusList.push(item);
    }
    binding.pendingLoaders = (chineseList.length > 0 ? 1 : 0) + (lotusList.length > 0 ? 1 : 0);
    if (lotusList.length > 0) lotusLampBindings.push({ binding, chunk: binding.chunk, lamps: lotusList });
    if (chineseList.length > 0) chineseLampBindings.push({ binding, chunk: binding.chunk, lamps: chineseList });
  }
  const finishLampFallback = (binding) => {
    binding.pendingLoaders -= 1;
    if (binding.pendingLoaders <= 0 && !binding.fallbackRemoved) {
      binding.fallbackRemoved = true;
      for (const fm of binding.fallbackMeshes) {
        binding.chunk.group.remove(fm);
      }
    }
  };

  // 异步加载 Blender 减面优化版双臂莲花路灯 GLB（146.2 KB / 6,166 tris / 4 材质），按 Chunk 合批替换为 InstancedMesh
  if (lotusLampBindings.length > 0) {
    const lotusLampLoader = new GLTFLoader();
    lotusLampLoader.load(
      '/models/lotus-street-lamp.glb',
      (gltf) => {
        scheduleGlbTask(() => {
          gltf.scene.updateMatrixWorld(true);
          const parts = [];
          gltf.scene.traverse((child) => {
            if (!child.isMesh || !child.geometry) return;
            const geom = child.geometry.clone();
            geom.applyMatrix4(child.matrixWorld);
            const mat = child.material;
            const matName = (mat && mat.name) || '';
            const isGlass = child.name.includes('LotusGlass') || matName.includes('LotusGlass');
            if (isGlass && mat) {
              mat.emissive = new THREE.Color(0xffd28a);
              mat.emissiveIntensity = currentTimeOfDay === 'sunset' ? 2.4 : 0.25;
              lotusLampGlassMats.push(mat);
            }
            parts.push({
              geometry: geom,
              material: mat,
              castShadow: !isGlass,
              receiveShadow: !isGlass,
            });
          });
          if (parts.length === 0) return;

          const lampDummy = new THREE.Object3D();
          for (const { binding, chunk, lamps } of lotusLampBindings) {
            for (const part of parts) {
              const inst = new THREE.InstancedMesh(part.geometry, part.material, lamps.length);
              inst.castShadow = part.castShadow;
              inst.receiveShadow = part.receiveShadow;
              for (let i = 0; i < lamps.length; i++) {
                const [lx, lz, rotY = 0] = lamps[i];
                lampDummy.position.set(lx, 0.02, lz);
                lampDummy.rotation.set(0, rotY, 0);
                lampDummy.scale.setScalar(1.08);
                lampDummy.updateMatrix();
                inst.setMatrixAt(i, lampDummy.matrix);
              }
              inst.instanceMatrix.needsUpdate = true;
              inst.computeBoundingSphere();
              chunk.group.add(inst);
            }
            finishLampFallback(binding);
          }
        });
      },
      undefined,
      (err) => {
        console.warn('[createChengduWorld] lotus-street-lamp.glb 加载失败，保留低模占位路灯:', err);
      }
    );
  }

  // 异步加载 Blender 减面优化版中式仿古宫灯路灯 GLB（182.0 KB / 4,988 tris），经 optimizeGlbParts 合并为 4 Draw Calls 的 InstancedMesh
  const heroChineseLamps = [
    { x: -16.5, z: -16.5, yaw: Math.PI * 0.25 },
    { x: 16.5, z: -16.5, yaw: -Math.PI * 0.25 },
    { x: -16.5, z: 16.5, yaw: Math.PI * 0.75 },
    { x: 16.5, z: 16.5, yaw: -Math.PI * 0.75 },
  ];
  for (const hl of heroChineseLamps) {
    colliders.push({ x: hl.x, z: hl.z, radius: 0.34, height: 4.3, standable: false });
  }
  if (chineseLampBindings.length > 0 || heroChineseLamps.length > 0) {
    const chineseLampLoader = new GLTFLoader();
    chineseLampLoader.load(
      '/models/chinese-street-lamp.glb',
      (gltf) => {
        scheduleGlbTask(() => {
          const { parts } = optimizeGlbParts(gltf.scene, {
            scale: 1.0,
            centerXZ: false,
            groundMinY: true,
            classifyMaterial: (mat) => {
              const n = (mat.name || '').toLowerCase();
              if (n.includes('lanternglow') || n.includes('glow')) {
                return { bucket: 'lamp_lantern_glow', castShadow: false, receiveShadow: false };
              }
              return null;
            },
          });
          if (parts.length === 0) return;

          const identityMat = new THREE.Matrix4();
          const isSunsetNow = currentTimeOfDay === 'sunset';
          const bakedParts = parts.map((part) => {
            let geom = part.geometry;
            if (part.localMatrix && !part.localMatrix.equals(identityMat)) {
              geom = part.geometry.clone();
              geom.applyMatrix4(part.localMatrix);
            }
            if (part.bucket === 'lamp_lantern_glow' || (part.material && part.material.emissive && part.material.emissive.getHex() > 0)) {
              part.material.emissiveIntensity = isSunsetNow ? 2.8 : 0.55;
              chineseLampGlowMats.push(part.material);
            }
            return {
              geometry: geom,
              material: part.material,
              castShadow: part.castShadow,
              receiveShadow: part.receiveShadow,
            };
          });

          const lampDummy = new THREE.Object3D();
          if (heroChineseLamps.length > 0) {
            const heroLampGroup = new THREE.Group();
            heroLampGroup.name = 'ChengduHeroChineseLamps';
            for (const part of bakedParts) {
              const inst = new THREE.InstancedMesh(part.geometry, part.material, heroChineseLamps.length);
              inst.castShadow = part.castShadow;
              inst.receiveShadow = part.receiveShadow;
              for (let i = 0; i < heroChineseLamps.length; i++) {
                const hl = heroChineseLamps[i];
                lampDummy.position.set(hl.x, 0.04, hl.z);
                lampDummy.rotation.set(0, hl.yaw, 0);
                lampDummy.scale.set(1, 1, 1);
                lampDummy.updateMatrix();
                inst.setMatrixAt(i, lampDummy.matrix);
              }
              inst.instanceMatrix.needsUpdate = true;
              inst.computeBoundingSphere();
              heroLampGroup.add(inst);
            }
            worldRoot.add(heroLampGroup);
          }

          for (const { binding, chunk, lamps } of chineseLampBindings) {
            for (const part of bakedParts) {
              const inst = new THREE.InstancedMesh(part.geometry, part.material, lamps.length);
              inst.castShadow = part.castShadow;
              inst.receiveShadow = part.receiveShadow;
              for (let i = 0; i < lamps.length; i++) {
                const [lx, lz] = lamps[i];
                const isShudu = Math.abs(Math.abs(lz) - 11.5) < 0.25;
                const yaw = isShudu
                  ? (lz > 0 ? Math.PI : 0)
                  : (lx > 0 ? -Math.PI * 0.5 : Math.PI * 0.5);
                lampDummy.position.set(lx, 0.02, lz);
                lampDummy.rotation.set(0, yaw, 0);
                lampDummy.scale.set(1, 1, 1);
                lampDummy.updateMatrix();
                inst.setMatrixAt(i, lampDummy.matrix);
              }
              inst.instanceMatrix.needsUpdate = true;
              inst.computeBoundingSphere();
              chunk.group.add(inst);
            }
            finishLampFallback(binding);
          }
        });
      },
      undefined,
      (err) => {
        console.warn('[createChengduWorld] chinese-street-lamp.glb 加载失败，保留低模占位路灯:', err);
      }
    );
  }

  // 异步加载 Blender 减面优化版法国梧桐 GLB（206.1 KB / 4,958 tris），替换东区绿树并在天府广场外侧人行道点缀 4 棵精品展示树
  const heroPlaneTrees = [
    { x: 25.5, z: 15.5, scale: 1.05 },
    { x: -25.5, z: 15.5, scale: 1.02 },
    { x: -25.5, z: -15.5, scale: 1.08 },
    { x: 31.5, z: -15.5, scale: 1.04 },
  ];
  for (const ht of heroPlaneTrees) {
    colliders.push({ x: ht.x, z: ht.z, radius: 0.78 * ht.scale, height: 4.6 * ht.scale, standable: false });
  }
  if (planeTreeChunkBindings.length > 0 || heroPlaneTrees.length > 0) {
    const planeLoader = new GLTFLoader();
    planeLoader.load(
      '/models/plane-tree.glb',
      (gltf) => {
        scheduleGlbTask(() => {
          const { parts } = optimizeGlbParts(gltf.scene, {
            centerXZ: true,
            groundMinY: true,
            classifyMaterial: (mat) => {
              if (mat.name && mat.name.includes('Leaves')) {
                return { bucket: 'leaves', side: THREE.DoubleSide, castShadow: true, receiveShadow: false };
              }
              return null;
            },
          });
          if (parts.length === 0) return;

          const identityMat = new THREE.Matrix4();
          const bakedParts = parts.map((part) => {
            let geom = part.geometry;
            if (part.localMatrix && !part.localMatrix.equals(identityMat)) {
              geom = part.geometry.clone();
              geom.applyMatrix4(part.localMatrix);
            }
            return {
              geometry: geom,
              material: part.material,
              castShadow: part.castShadow,
              receiveShadow: part.receiveShadow,
            };
          });

          const ptDummy = new THREE.Object3D();
          const mountPlaneInstances = (targetGroup, list) => {
            for (const part of bakedParts) {
              const inst = new THREE.InstancedMesh(part.geometry, part.material, list.length);
              inst.castShadow = part.castShadow;
              inst.receiveShadow = part.receiveShadow;
              for (let i = 0; i < list.length; i++) {
                const tr = list[i];
                const s = 1.22 * tr.scale;
                const yaw = ((tr.x * 11.3 + tr.z * 9.7) % 6.2831853);
                ptDummy.position.set(tr.x, 0.02, tr.z);
                ptDummy.rotation.set(0, yaw, 0);
                ptDummy.scale.set(s, s, s);
                ptDummy.updateMatrix();
                inst.setMatrixAt(i, ptDummy.matrix);
              }
              inst.instanceMatrix.needsUpdate = true;
              inst.computeBoundingSphere();
              targetGroup.add(inst);
            }
          };

          if (heroPlaneTrees.length > 0) {
            const heroGroup = new THREE.Group();
            heroGroup.name = 'ChengduHeroPlaneTrees';
            mountPlaneInstances(heroGroup, heroPlaneTrees);
            worldRoot.add(heroGroup);
          }

          for (const { chunk, planeTrees, fallbackMeshes } of planeTreeChunkBindings) {
            mountPlaneInstances(chunk.group, planeTrees);
            for (const fm of fallbackMeshes) {
              chunk.group.remove(fm);
            }
          }
        });
      },
      undefined,
      (err) => {
        console.warn('[createChengduWorld] plane-tree.glb 加载失败，保留低模占位绿树:', err);
      }
    );
  }

  // =========================================================================
  // 8. 10 大成都地标预留基座与灰盒轮廓 + 发光路标（常驻可见，便于高空导航）
  // =========================================================================
  const landmarkRoot = new THREE.Group();
  landmarkRoot.name = 'ChengduLandmarkGreyboxes';
  worldRoot.add(landmarkRoot);

  const landmarkAccentByPriority = { 1: '#f59e0b', 2: '#38bdf8', 3: '#34d399' };

  // 阶段三：首批 5 大高辨识度精雕地标 + 成都银杏飘叶/竹林氛围
  const landmarksP1 = createChengduLandmarksP1(worldRoot, CHENGDU_LANDMARKS, colliders);

  const p1SignHeights = {
    ifs_panda: 31,
    taikooli: 18,
    twin_towers: 93,
    jiaozi_ring: 19,
    anshun_bridge: 26.5,
    panda_tower_339: 105,
    global_center: 33,
    kuanzhai_jinli: 20,
    panda_base: 47,
    eastern_suburb: 35,
  };

  function buildLandmarkSign(lm) {
    const g = new THREE.Group();
    const posX = lm.id === 'anshun_bridge' ? getRiverCenterX(lm.z) : lm.x;
    g.position.set(posX, 0, lm.z);
    landmarkRoot.add(g);

    const accentHex = landmarkAccentByPriority[lm.priority] || '#38bdf8';
    const signY = p1SignHeights[lm.id] ?? 26;

    // 高空与地面均清晰可读的中文地标悬浮灯牌
    const signTex = createLandmarkSignTexture(lm.name, lm.district, accentHex);
    const signMat = new THREE.MeshBasicMaterial({ map: signTex, side: THREE.DoubleSide });
    const signBoard = new THREE.Mesh(new THREE.PlaneGeometry(18, 5.6), signMat);
    signBoard.position.y = signY;
    g.add(signBoard);
  }

  for (const lm of CHENGDU_LANDMARKS) {
    buildLandmarkSign(lm);
  }

  // =========================================================================
  // 9. 外围 250m 低模城市天际线背景环 + 西岭雪山远景剪影
  // =========================================================================
  function buildOuterBackdropAndMountains() {
    const backdropCount = 160;
    const bdInst = new THREE.InstancedMesh(unitBoxGeo, sharedMats.backdropBuilding, backdropCount);
    for (let i = 0; i < backdropCount; i++) {
      const ang = (i / backdropCount) * Math.PI * 2 + (rand() - 0.5) * 0.04;
      const rad = 540 + rand() * 190;
      const bx = Math.cos(ang) * rad;
      const bz = Math.sin(ang) * rad;
      const bw = 18 + rand() * 24;
      const bd = 18 + rand() * 24;
      const bh = 22 + rand() * 68;
      dummy.position.set(bx, bh * 0.5, bz);
      dummy.rotation.set(0, rand() * Math.PI, 0);
      dummy.scale.set(bw, bh, bd);
      dummy.updateMatrix();
      bdInst.setMatrixAt(i, dummy.matrix);
    }
    bdInst.instanceMatrix.needsUpdate = true;
    worldRoot.add(bdInst);

    // 西侧远景：西岭雪山（"窗含西岭千秋雪"，x ≈ -760m）
    const peakGeo = new THREE.ConeGeometry(120, 190, 6);
    const snowGeo = new THREE.ConeGeometry(52, 82, 6);
    for (let i = 0; i < 7; i++) {
      const mz = -560 + i * 185;
      const scaleH = 0.85 + (i % 3) * 0.25;
      const rock = new THREE.Mesh(peakGeo, sharedMats.mountainRock);
      rock.position.set(-780 - (i % 2) * 55, 90 * scaleH, mz);
      rock.scale.set(1.1, scaleH, 1.3);
      worldRoot.add(rock);

      const snow = new THREE.Mesh(snowGeo, sharedMats.mountainSnow);
      snow.position.set(rock.position.x, 148 * scaleH, mz);
      snow.scale.set(1.08, scaleH, 1.25);
      worldRoot.add(snow);
    }
  }
  buildOuterBackdropAndMountains();

  // =========================================================================
  // 10. 骑行跳台 + 天空蓬松白云 + 6 辆成都巡游小巴（含 2 辆行驶在二环高架上！）
  // =========================================================================
  const rampW = 3.4, rampL = 4.6, rampH = 1.1;
  const rampShape = new THREE.Shape();
  rampShape.moveTo(-rampL / 2, 0); rampShape.lineTo(rampL / 2, 0); rampShape.lineTo(rampL / 2, rampH); rampShape.closePath();
  const rampSideGeo = new THREE.ExtrudeGeometry(rampShape, { depth: rampW, bevelEnabled: false });
  rampSideGeo.translate(0, 0, -rampW / 2);
  rampSideGeo.rotateY(-Math.PI / 2);
  const rampDeckGeo = new THREE.BoxGeometry(rampW + 0.08, 0.1, Math.hypot(rampL, rampH));
  const rampSlopeAngle = Math.atan2(rampH, rampL);

  for (const r of [
    { x: -24, z: 0, radius: 2.4, dirX: -1, dirZ: 0, boostY: 10.8 },
    { x: 0, z: 32, radius: 2.4, dirX: 0, dirZ: 1, boostY: 10.8 },
    { x: 0, z: -60, radius: 2.4, dirX: 0, dirZ: -1, boostY: 10.8 },
    { x: 0, z: 165, radius: 2.4, dirX: 0, dirZ: 1, boostY: 11.2 },
    { x: -140, z: -40, radius: 2.4, dirX: 0, dirZ: -1, boostY: 10.8 },
  ]) {
    const g = new THREE.Group();
    g.position.set(r.x, 0.02, r.z);
    g.rotation.y = Math.atan2(r.dirX, r.dirZ);
    worldRoot.add(g);
    const body = new THREE.Mesh(rampSideGeo, sharedMats.rampSide);
    const deck = new THREE.Mesh(rampDeckGeo, sharedMats.rampTop);
    deck.position.set(0, rampH / 2 + 0.03, 0);
    deck.rotation.x = -rampSlopeAngle;
    g.add(body, deck);
    ramps.push(r);
  }

  // 天空蓬松白云（覆盖 1000×1000 高空，改用平滑球体避免低模棱角）
  const clouds = [];
  const cloudPuffGeo = new THREE.SphereGeometry(4.6, 12, 10);
  for (let i = 0; i < 24; i++) {
    const cg = new THREE.Group();
    for (const [px, py, pz, ps] of [[0, 0, 0, 1.4], [-4.2, -0.6, 0.5, 1.0], [4.2, -0.5, -0.4, 1.1]]) {
      const puff = new THREE.Mesh(cloudPuffGeo, sharedMats.cloud);
      puff.position.set(px, py, pz);
      puff.scale.set(ps * 1.25, ps * 0.65, ps * 0.95);
      cg.add(puff);
    }
    cg.position.set(-480 + ((i * 89) % 960), 96 + (i % 5) * 14, -460 + ((i * 113) % 920));
    worldRoot.add(cg);
    clouds.push({ mesh: cg, speed: 1.6 + (i % 4) * 0.5 });
  }

  // 巡游小巴（2 辆一环路 ±140，2 辆二环高架 ±260 y=7.5m）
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
    return { x, z, yaw };
  }

  const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.28, 10);
  wheelGeo.rotateZ(Math.PI / 2);

  function createMiniBus(primaryHex, roofHex, startDist, lane, elevationY = 0) {
    const g = new THREE.Group();
    worldRoot.add(g);
    const lower = new THREE.Mesh(new THREE.BoxGeometry(2.15, 1.05, 4.35), new THREE.MeshStandardMaterial({ color: primaryHex, roughness: 0.48 }));
    lower.position.y = 0.88;
    const upper = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.92, 3.95), new THREE.MeshStandardMaterial({ color: roofHex, roughness: 0.52 }));
    upper.position.y = 1.82;
    const glass = new THREE.Mesh(new THREE.BoxGeometry(2.06, 0.62, 3.68), sharedMats.busGlass);
    glass.position.y = 1.78;
    g.add(lower, upper, glass);

    const busHlMat = sharedMats.headlight.clone();
    const hlGeo = new THREE.SphereGeometry(0.16, 6, 6);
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
    g.position.set(pose.x, elevationY, pose.z);
    g.rotation.y = pose.yaw;
    const collider = { x: pose.x, z: pose.z, radius: 1.95, height: 2.4, standable: false };
    if (elevationY < 1) colliders.push(collider);

    return { group: g, wheels, collider, headlightMat: busHlMat, dist: startDist, lane, elevationY, baseSpeed: 10.5, currentSpeed: 10.5 };
  }

  const buses = [
    createMiniBus(0x34d399, 0xfff7e8, 40, M.innerRing, 0),
    createMiniBus(0xf59e0b, 0xfff7e8, 40 + M.innerRing * 4, M.innerRing, 0),
    createMiniBus(0x38bdf8, 0xfff7e8, 120, M.viaductRing, M.viaductHeight),
    createMiniBus(0xf472b6, 0xfff7e8, 120 + M.viaductRing * 4, M.viaductRing, M.viaductHeight),
  ];

  // 城市动态豪车/街车流（自动扫描 public/models/cars/*.glb 并按成都分道有向路网巡游）
  const trafficManager = new TrafficCarManager(worldRoot, { getGroundHeight });
  const trafficGroundColliders = trafficManager.getDynamicColliders();
  for (const tc of trafficGroundColliders) {
    colliders.push(tc);
  }

  // =========================================================================
  // 11. 多层高度查询与每帧更新（Chunk 裁剪 + 跟随阴影 + 动态雾距）
  // =========================================================================
  const plazaR2 = (M.plazaRadius + 0.3) * (M.plazaRadius + 0.3);
  heightSystem.setBaseHeightFn((x, z) => {
    if (x * x + z * z <= plazaR2) return 0.06;
    if (Math.hypot(x - FOUNTAIN_POS.x, z - FOUNTAIN_POS.z) <= 5.4) return 0.1;
    return 0.02;
  });

  function getGroundHeight(x, z, currentY = null) {
    return heightSystem.getGroundHeight(x, z, currentY);
  }

  let elapsed = 0;

  function update(dt, focusPos = null, { isAerial = false } = {}) {
    const safeDt = Math.min(Math.max(dt || 0, 0), 0.08);
    elapsed += safeDt;
    skyUniforms.uTime.value = elapsed;

    if (focusPos) {
      shadowController.update(focusPos, safeDt, isAerial);
      chunkManager.update(focusPos, isAerial);
    }
    landmarksP1.update(safeDt);

    // 地面/空中动态平滑雾效距离
    const targetNear = isAerial ? 360 : 180;
    const targetFar = isAerial ? 1480 : 760;
    fog.near = THREE.MathUtils.lerp(fog.near, targetNear, 1 - Math.exp(-3 * safeDt));
    fog.far = THREE.MathUtils.lerp(fog.far, targetFar, 1 - Math.exp(-3 * safeDt));

    for (const r of rippleRings) {
      const p = (elapsed * 0.42 + r.phase) % 1.0;
      r.mesh.scale.set(0.7 + p * 4.4, 1, 0.7 + p * 4.4);
      r.mat.opacity = Math.sin(p * Math.PI) * 0.55;
    }
    for (const d of waterDrops) {
      const p = (elapsed * d.speed + d.phase) % 1.0;
      const rad = p * d.reach;
      d.mesh.position.set(Math.cos(d.angle) * rad, Math.max(0.6, 2.5 + 1.3 * p - 3.6 * p * p), Math.sin(d.angle) * rad);
    }
    for (const c of clouds) {
      c.mesh.position.x += c.speed * safeDt;
      if (c.mesh.position.x > 520) c.mesh.position.x = -520;
    }

    for (const bus of buses) {
      bus.currentSpeed += (bus.baseSpeed - bus.currentSpeed) * Math.min(1, safeDt * 3.0);
      const perim = bus.lane * 8;
      bus.dist = (bus.dist + bus.currentSpeed * safeDt) % perim;
      const pose = sampleRingPose(bus.dist, bus.lane);
      bus.group.position.set(pose.x, bus.elevationY, pose.z);
      bus.group.rotation.y = pose.yaw;
      bus.collider.x = pose.x;
      bus.collider.z = pose.z;
      const spin = (bus.currentSpeed * safeDt) / 0.42;
      for (const w of bus.wheels) w.rotation.x += spin;
    }

    trafficManager.update(safeDt, focusPos, { isAerial, getGroundHeight });
  }

  function setTimeOfDay(mode) {
    const isSunset = mode === 'sunset';
    currentTimeOfDay = mode;
    isTrafficLightSunset = isSunset;
    landmarksP1.setTimeOfDay(mode);
    buildingFactory.setTimeOfDay(mode);
    bollardProps.setTimeOfDay(mode);
    trafficManager.setTimeOfDay(mode);
    if (isSunset) {
      scene.background.setHex(0xeaa07b);
      fog.color.setHex(0xeaa07b);
      skyUniforms.uTopColor.value.setHex(0x28345e);
      skyUniforms.uMidColor.value.setHex(0xc46868);
      skyUniforms.uHorizonColor.value.setHex(0xeaa07b);
      skyUniforms.uGroundColor.value.setHex(0x8c645a);
      skyUniforms.uSunColor.value.setHex(0xffd28a);
      skyUniforms.uSunHaloColor.value.setHex(0xff8e52);
      skyUniforms.uCloudColor.value.setHex(0xffc9a6);
      skyUniforms.uCloudOpacity.value = 0.42;
      hemiLight.color.setHex(0xffb280); hemiLight.groundColor.setHex(0x523b54); hemiLight.intensity = 0.66;
      sunDirOffset.set(-140, 48, -90);
      skyUniforms.uSunDir.value.copy(sunDirOffset).normalize();
      shadowController.setSunDirection(sunDirOffset);
      sunLight.color.setHex(0xff9652); sunLight.intensity = 0.88;
      sharedMats.lampBulb.emissiveIntensity = 2.6;
      for (const m of lotusLampGlassMats) m.emissiveIntensity = 2.4;
      for (const m of chineseLampGlowMats) m.emissiveIntensity = 2.8;
      for (const b of buses) b.headlightMat.emissiveIntensity = 2.4;
      for (const g of trafficLightGlowMats) g.mat.emissiveIntensity = g.baseIntensity * 1.45;
    } else {
      scene.background.setHex(0xcfe9ff);
      fog.color.setHex(0xcfe9ff);
      skyUniforms.uTopColor.value.setHex(0x3a8be8);
      skyUniforms.uMidColor.value.setHex(0x88c8ff);
      skyUniforms.uHorizonColor.value.setHex(0xcfe9ff);
      skyUniforms.uGroundColor.value.setHex(0xd6e6d8);
      skyUniforms.uSunColor.value.setHex(0xfff6dc);
      skyUniforms.uSunHaloColor.value.setHex(0xffe8b6);
      skyUniforms.uCloudColor.value.setHex(0xffffff);
      skyUniforms.uCloudOpacity.value = 0.34;
      hemiLight.color.setHex(0xc4e9ff); hemiLight.groundColor.setHex(0xe8d7bc); hemiLight.intensity = 0.90;
      sunDirOffset.set(110, 165, 88);
      skyUniforms.uSunDir.value.copy(sunDirOffset).normalize();
      shadowController.setSunDirection(sunDirOffset);
      sunLight.color.setHex(0xfff7e6); sunLight.intensity = 1.45;
      sharedMats.lampBulb.emissiveIntensity = 0.15;
      for (const m of lotusLampGlassMats) m.emissiveIntensity = 0.25;
      for (const m of chineseLampGlowMats) m.emissiveIntensity = 0.55;
      for (const b of buses) b.headlightMat.emissiveIntensity = 0.25;
      for (const g of trafficLightGlowMats) g.mat.emissiveIntensity = g.baseIntensity;
    }
  }

  setTimeOfDay('day');
  // 初始按原点刷新一次区块可见性
  chunkManager.update({ x: 0, z: 0 }, false);

  const interactions = {
    fountain: { center: FOUNTAIN_POS, radius: 5.2 },
    buses: [
      ...buses.map((b) => ({
        kind: 'bus',
        group: b.group,
        baseSpeed: b.baseSpeed,
        headlightMat: b.headlightMat,
        getSpeed: () => b.currentSpeed,
        setSpeed: (v) => { b.currentSpeed = v; },
      })),
      ...trafficManager.getInteractiveVehicles(),
    ],
    shops: [],
  };

  return {
    mapType: 'chengdu',
    colliders,
    dynamicColliders: [
      ...buses.filter((b) => b.elevationY < 1).map((b) => b.collider),
      ...trafficGroundColliders,
    ],
    ramps,
    bounds: BOUNDS,
    fishSpots: [],
    landmarks: CHENGDU_LANDMARKS,
    interactions,
    getGroundHeight,
    getDistrict: getChengduDistrict,
    addGroundZone,
    addBridgeVolume,
    heightSystem,
    shadowController,
    chunkManager,
    trafficManager,
    getTrafficStats: () => trafficManager.getStats(),
    update,
    setTimeOfDay,
  };
}
