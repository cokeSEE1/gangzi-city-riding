import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createBuildingFacadeMaterial } from './shaders/buildingFacadeShader.js';
import { createChengduBuildingProps } from './ChengduBuildingProps.js';
import { optimizeGlbParts } from './glbOptimizer.js';

/**
 * 成都五大片区多原型 3D 建筑工厂（Batch 1 全面重构版）
 * - 15 种差异化建筑轮廓（退台商厦/骑楼连廊/L型转角、八角塔/三阶退台/椭圆塔、悬山民居/U型四合院/重檐茶楼、锯齿厂房/红砖烟囱/集装箱Loft、架空驿站/八角攒尖亭/错层民宿）
 * - 自适应世界尺度立面着色器：按真实开间(3.2m)与层高(3.4m)整数平铺，彻底消除缩放导致的窗户拉伸
 * - 集成 ChengduBuildingProps：近景自动生成彩色雨棚、16款成都竖向店招、红灯笼、屋顶设备套件
 */

function createCanvasTex(w, h, drawFn, repeatX = 1, repeatY = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  drawFn(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  return tex;
}

/**
 * 生成“单开间×单层高”标准化漫反射 + 夜灯自发光纹理对，供着色器按真实尺寸整数平铺
 */
function createSingleBayFacadePair(style) {
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = 256;
  diffCanvas.height = 256;
  const dctx = diffCanvas.getContext('2d');

  const emCanvas = document.createElement('canvas');
  emCanvas.width = 256;
  emCanvas.height = 256;
  const ectx = emCanvas.getContext('2d');
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, 256, 256);

  if (style === 'south') {
    // 金融城玻璃幕墙单元（2×2 窗格）
    dctx.fillStyle = '#233b54';
    dctx.fillRect(0, 0, 256, 256);
    dctx.fillStyle = '#476a8c';
    dctx.fillRect(0, 0, 256, 14);
    dctx.fillRect(0, 128, 256, 12);

    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < 2; c++) {
        const gx = c * 128 + 8;
        const gy = r * 128 + 16;
        const gw = 112;
        const gh = 104;
        const grad = dctx.createLinearGradient(gx, gy, gx, gy + gh);
        grad.addColorStop(0, (r + c) % 2 === 0 ? '#8ac0e3' : '#639cc4');
        grad.addColorStop(1, '#2f587c');
        dctx.fillStyle = grad;
        dctx.fillRect(gx, gy, gw, gh);
        dctx.fillStyle = 'rgba(255,255,255,0.22)';
        dctx.fillRect(gx, gy, gw, 8);

        if ((r * 3 + c) % 2 === 0) {
          ectx.fillStyle = r === 0 ? '#ffe69c' : '#bae6fd';
          ectx.fillRect(gx + 4, gy + 4, gw - 8, gh - 8);
        }
      }
    }
    dctx.fillStyle = '#a8bdd1';
    dctx.fillRect(126, 0, 4, 256);
  } else if (style === 'west') {
    // 宽窄老城川西粉墙 + 深木柱 + 传统花格木窗
    dctx.fillStyle = '#efe7d8';
    dctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 180; i++) {
      dctx.fillStyle = i % 2 === 0 ? 'rgba(175,160,138,0.14)' : 'rgba(255,252,244,0.18)';
      dctx.fillRect((i * 53) % 256, (i * 97) % 256, 12, 6);
    }
    // 木梁柱框架
    dctx.fillStyle = '#5c3a28';
    dctx.fillRect(0, 0, 18, 256);
    dctx.fillRect(238, 0, 18, 256);
    dctx.fillRect(0, 0, 256, 18);
    dctx.fillRect(0, 238, 256, 18);

    // 花格木窗
    const wx = 44, wy = 42, ww = 168, wh = 166;
    dctx.fillStyle = '#4a2c1d';
    dctx.fillRect(wx - 8, wy - 8, ww + 16, wh + 16);
    dctx.fillStyle = '#334857';
    dctx.fillRect(wx, wy, ww, wh);
    dctx.strokeStyle = '#7c4d35';
    dctx.lineWidth = 8;
    dctx.strokeRect(wx + 8, wy + 8, ww - 16, wh - 16);
    dctx.beginPath();
    dctx.moveTo(wx + ww * 0.5, wy); dctx.lineTo(wx + ww * 0.5, wy + wh);
    dctx.moveTo(wx, wy + wh * 0.5); dctx.lineTo(wx + ww, wy + wh * 0.5);
    dctx.stroke();

    ectx.fillStyle = '#ffb84d';
    ectx.fillRect(wx + 12, wy + 12, ww - 24, wh - 24);
  } else if (style === 'east') {
    // 东郊记忆红砖墙 + 黑钢工业格子窗
    dctx.fillStyle = '#a85243';
    dctx.fillRect(0, 0, 256, 256);
    const bh = 16, bw = 42;
    for (let r = 0; r < 16; r++) {
      const off = (r % 2) * 21;
      for (let c = -1; c < 7; c++) {
        const shade = ((r * 13 + c * 7) % 5) * 6;
        dctx.fillStyle = `rgb(${162 + shade}, ${76 + shade * 0.5}, ${62 + shade * 0.4})`;
        dctx.fillRect(c * bw + off + 1, r * bh + 1, bw - 2, bh - 2);
      }
    }
    const wx = 38, wy = 34, ww = 180, wh = 188;
    dctx.fillStyle = '#1e293b';
    dctx.fillRect(wx - 8, wy - 8, ww + 16, wh + 16);
    dctx.fillStyle = '#496378';
    dctx.fillRect(wx, wy, ww, wh);
    dctx.fillStyle = '#1e293b';
    dctx.fillRect(wx + ww / 3 - 2, wy, 4, wh);
    dctx.fillRect(wx + (ww * 2) / 3 - 2, wy, 4, wh);
    dctx.fillRect(wx, wy + wh / 2 - 2, ww, 4);

    ectx.fillStyle = '#ffd166';
    ectx.fillRect(wx + 6, wy + 6, ww - 12, wh - 12);
  } else if (style === 'north') {
    // 北区熊猫竹海原木格栅生态立面
    dctx.fillStyle = '#e8dec8';
    dctx.fillRect(0, 0, 256, 256);
    for (let x = 0; x < 256; x += 24) {
      dctx.fillStyle = x % 48 === 0 ? '#a87c4f' : '#bc8f5e';
      dctx.fillRect(x, 0, 10, 256);
    }
    dctx.fillStyle = '#6b4c32';
    dctx.fillRect(36, 44, 184, 168);
    dctx.fillStyle = '#6495a8';
    dctx.fillRect(46, 54, 164, 148);
    ectx.fillStyle = '#ffe082';
    ectx.fillRect(52, 60, 152, 136);
  } else {
    // 中区春熙路暖米石材 + 香槟金饰条 + 大落地商厦玻璃
    dctx.fillStyle = '#ece3d3';
    dctx.fillRect(0, 0, 256, 256);
    dctx.fillStyle = '#d4b483';
    dctx.fillRect(0, 0, 256, 12);
    const wx = 26, wy = 24, ww = 204, wh = 208;
    dctx.fillStyle = '#334155';
    dctx.fillRect(wx - 5, wy - 5, ww + 10, wh + 10);
    const grad = dctx.createLinearGradient(wx, wy, wx, wy + wh);
    grad.addColorStop(0, '#7ea8c4');
    grad.addColorStop(1, '#466a85');
    dctx.fillStyle = grad;
    dctx.fillRect(wx, wy, ww, wh);
    dctx.fillStyle = 'rgba(255,255,255,0.22)';
    dctx.fillRect(wx, wy, ww, 10);

    ectx.fillStyle = '#ffe29a';
    ectx.fillRect(wx + 6, wy + 6, ww - 12, wh - 12);
  }

  const map = new THREE.CanvasTexture(diffCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;

  const emissiveMap = new THREE.CanvasTexture(emCanvas);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;

  return { map, emissiveMap };
}

function createPitchedRoofGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(-0.56, 0);
  shape.lineTo(0.56, 0);
  shape.lineTo(0, 1.0);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 1.12, bevelEnabled: false });
  geo.translate(0, 0, -0.56);
  geo.computeVertexNormals();
  return geo;
}

function createSawtoothRoofGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(-0.52, 0);
  shape.lineTo(0.52, 0);
  shape.lineTo(0.52, 0.25);
  shape.lineTo(0.02, 1.0);
  shape.lineTo(0.0, 0.25);
  shape.lineTo(-0.52, 1.0);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 1.04, bevelEnabled: false });
  geo.translate(0, 0, -0.52);
  geo.computeVertexNormals();
  return geo;
}

export function createChengduBuildingFactory() {
  const propsSystem = createChengduBuildingProps();
  const gltfLoader = new GLTFLoader();

  // 金融城精雕摩天楼 GLB（南区八角切面高层原型，合并材质桶后按 Chunk InstancedMesh 合批）
  let southSkyscraperParts = null;
  let southSkyscraperDims = { w: 24.65, h: 63.03, d: 24.65 };
  const southSkyscraperGlowMats = [];
  const pendingSouthGlbChunks = [];
  let currentTimeOfDay = 'day';

  function attachSouthGlbToChunk(chunkGroup, items) {
    if (!southSkyscraperParts || !items.length) return;
    const worldMat = new THREE.Matrix4();
    const finalMat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const upAxis = new THREE.Vector3(0, 1, 0);

    for (const part of southSkyscraperParts) {
      const inst = new THREE.InstancedMesh(part.geometry, part.material, items.length);
      inst.castShadow = part.castShadow;
      inst.receiveShadow = part.receiveShadow;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        // 基座贴合人行道底板 (y=0.12)，按地块尺寸与天际线高度等比缩放
        const sx = (it.w + 4.8) / southSkyscraperDims.w;
        const sz = (it.d + 4.8) / southSkyscraperDims.d;
        const sy = Math.max(it.h, 30) / southSkyscraperDims.h;
        pos.set(it.x, 0.12, it.z);
        quat.setFromAxisAngle(upAxis, it.rotY || 0);
        scl.set(sx, sy, sz);
        worldMat.compose(pos, quat, scl);
        finalMat.multiplyMatrices(worldMat, part.localMatrix);
        inst.setMatrixAt(i, finalMat);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      chunkGroup.add(inst);
    }
  }

  gltfLoader.load(
    '/models/financial-city-skyscraper.glb',
    (gltf) => {
      const { parts, dims } = optimizeGlbParts(gltf.scene, {
        classifyMaterial: (mat) => {
          const mName = mat.name || '';
          if (mName.includes('Podium_Glass') || mName.includes('Railing_Glass') || mName.includes('Canopy_Glass')) {
            return { bucket: 'glass', isGlass: true, castShadow: false, receiveShadow: false };
          }
          if (mName.includes('Lobby_Warm_Glow') || mName.includes('Sconce_Glow')) {
            const base = mat.emissiveIntensity ?? 1.4;
            return {
              bucket: 'lobby_glow',
              preserveEmissive: true,
              castShadow: false,
              onMaterial: (m) => southSkyscraperGlowMats.push({ mat: m, day: base, sunset: base * 2.0 }),
            };
          }
          if (mName.includes('Curtain_Glass')) {
            return {
              bucket: 'curtain_glass',
              preserveEmissive: true,
              castShadow: true,
              onMaterial: (m) => {
                m.emissive = new THREE.Color(0x5288a8);
                m.emissiveIntensity = currentTimeOfDay === 'sunset' ? 0.42 : 0.04;
                southSkyscraperGlowMats.push({ mat: m, day: 0.04, sunset: 0.42 });
              },
            };
          }
          return null;
        },
      });

      southSkyscraperDims = {
        w: Math.max(dims.w, 1),
        h: Math.max(dims.h, 1),
        d: Math.max(dims.d, 1),
      };
      southSkyscraperParts = parts;
      const isSunset = currentTimeOfDay === 'sunset';
      for (const item of southSkyscraperGlowMats) {
        item.mat.emissiveIntensity = isSunset ? item.sunset : item.day;
      }
      for (const entry of pendingSouthGlbChunks) {
        attachSouthGlbToChunk(entry.chunkGroup, entry.items);
      }
      pendingSouthGlbChunks.length = 0;
    },
    undefined,
    (err) => {
      console.error('[ChengduBuildingFactory] 加载金融城摩天楼 GLB 失败:', err);
    }
  );

  // 西区宽窄巷子·川西青瓦悬山二层民居 GLB（合并材质桶后按 Chunk InstancedMesh 合批）
  let westHouseParts = null;
  let westHouseDims = { w: 7.585, h: 8.04, d: 6.133 };
  const westHouseGlowMats = [];
  const pendingWestGlbChunks = [];

  function attachWestGlbToChunk(chunkGroup, items) {
    if (!westHouseParts || !items.length) return;
    const worldMat = new THREE.Matrix4();
    const finalMat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const upAxis = new THREE.Vector3(0, 1, 0);

    for (const part of westHouseParts) {
      const inst = new THREE.InstancedMesh(part.geometry, part.material, items.length);
      inst.castShadow = part.castShadow;
      inst.receiveShadow = part.receiveShadow;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        // 等比缩放到地块范围，保持青瓦、栏杆、红灯笼与竹子比例不畸变，底面紧贴人行道 (y=0.12)
        const s = Math.min((it.w + 1.0) / westHouseDims.w, (it.d + 1.0) / westHouseDims.d);
        pos.set(it.x, 0.12, it.z);
        quat.setFromAxisAngle(upAxis, it.rotY || 0);
        scl.set(s, s, s);
        worldMat.compose(pos, quat, scl);
        finalMat.multiplyMatrices(worldMat, part.localMatrix);
        inst.setMatrixAt(i, finalMat);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      chunkGroup.add(inst);
    }
  }

  gltfLoader.load(
    '/models/western-sichuan-house.glb',
    (gltf) => {
      const { parts, dims } = optimizeGlbParts(gltf.scene, {
        classifyMaterial: (mat) => {
          const mName = mat.name || '';
          if (mName.includes('Lantern_Glow')) {
            return {
              bucket: 'lantern_glow',
              preserveEmissive: true,
              castShadow: false,
              onMaterial: (m) => westHouseGlowMats.push({ mat: m, day: 1.25, sunset: 2.6 }),
            };
          }
          if (mName.includes('Window_Glow')) {
            return {
              bucket: 'window_glow',
              preserveEmissive: true,
              castShadow: false,
              onMaterial: (m) => westHouseGlowMats.push({ mat: m, day: 0.08, sunset: 1.35 }),
            };
          }
          return null;
        },
      });

      westHouseDims = {
        w: Math.max(dims.w, 1),
        h: Math.max(dims.h, 1),
        d: Math.max(dims.d, 1),
      };
      westHouseParts = parts;
      const isSunset = currentTimeOfDay === 'sunset';
      for (const item of westHouseGlowMats) {
        item.mat.emissiveIntensity = isSunset ? item.sunset : item.day;
      }
      for (const entry of pendingWestGlbChunks) {
        attachWestGlbToChunk(entry.chunkGroup, entry.items);
      }
      pendingWestGlbChunks.length = 0;
    },
    undefined,
    (err) => {
      console.error('[ChengduBuildingFactory] 加载川西二层民居 GLB 失败:', err);
    }
  );

  // 西区宽窄巷子·川西挑廊二层木构民居 GLB（variant === 2，合并材质桶后按 Chunk InstancedMesh 合批）
  let westBalconyHouseParts = null;
  let westBalconyHouseDims = { w: 8.92, h: 8.5, d: 7.5 };
  const westBalconyHouseGlowMats = [];
  const pendingWestBalconyGlbChunks = [];

  function attachWestBalconyGlbToChunk(chunkGroup, items) {
    if (!westBalconyHouseParts || !items.length) return;
    const worldMat = new THREE.Matrix4();
    const finalMat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const upAxis = new THREE.Vector3(0, 1, 0);

    for (const part of westBalconyHouseParts) {
      const inst = new THREE.InstancedMesh(part.geometry, part.material, items.length);
      inst.castShadow = part.castShadow;
      inst.receiveShadow = part.receiveShadow;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        // 等比缩放到地块范围，保持挑廊木栏杆、双红灯笼、坡屋顶曲率与竹盆比例不畸变，底座贴合人行道 (y=0.12)
        const s = Math.min((it.w + 0.8) / westBalconyHouseDims.w, (it.d + 0.8) / westBalconyHouseDims.d);
        pos.set(it.x, 0.12, it.z);
        quat.setFromAxisAngle(upAxis, it.rotY || 0);
        scl.set(s, s, s);
        worldMat.compose(pos, quat, scl);
        finalMat.multiplyMatrices(worldMat, part.localMatrix);
        inst.setMatrixAt(i, finalMat);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      chunkGroup.add(inst);
    }
  }

  gltfLoader.load(
    '/models/chuanxi-two-story-house.glb',
    (gltf) => {
      const { parts, dims } = optimizeGlbParts(gltf.scene, {
        classifyMaterial: (mat) => {
          const mName = mat.name || '';
          if (mName.includes('KZ_Lantern_Glow')) {
            return {
              bucket: 'kz_lantern',
              preserveEmissive: true,
              castShadow: false,
              onMaterial: (m) => westBalconyHouseGlowMats.push({ mat: m, day: 1.4, sunset: 3.0 }),
            };
          }
          if (mName.includes('KZ_Window_Warm')) {
            return {
              bucket: 'kz_window',
              preserveEmissive: true,
              castShadow: false,
              onMaterial: (m) => westBalconyHouseGlowMats.push({ mat: m, day: 0.55, sunset: 1.95 }),
            };
          }
          return null;
        },
      });

      westBalconyHouseDims = {
        w: Math.max(dims.w, 1),
        h: Math.max(dims.h, 1),
        d: Math.max(dims.d, 1),
      };
      westBalconyHouseParts = parts;
      const isSunset = currentTimeOfDay === 'sunset';
      for (const item of westBalconyHouseGlowMats) {
        item.mat.emissiveIntensity = isSunset ? item.sunset : item.day;
      }
      for (const entry of pendingWestBalconyGlbChunks) {
        attachWestBalconyGlbToChunk(entry.chunkGroup, entry.items);
      }
      pendingWestBalconyGlbChunks.length = 0;
    },
    undefined,
    (err) => {
      console.error('[ChengduBuildingFactory] 加载川西挑廊二层木构民居 GLB 失败:', err);
    }
  );

  // 中区春熙路·四层转角骑楼商住洋楼 GLB（variant === 1，合并材质桶后按 Chunk InstancedMesh 合批）
  let centerShophouseParts = null;
  let centerShophouseDims = { w: 10.38, h: 15.2, d: 9.88 };
  const centerShophouseGlowMats = [];
  const pendingCenterShophouseGlbChunks = [];

  function attachCenterShophouseGlbToChunk(chunkGroup, items) {
    if (!centerShophouseParts || !items.length) return;
    const worldMat = new THREE.Matrix4();
    const finalMat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const upAxis = new THREE.Vector3(0, 1, 0);

    for (const part of centerShophouseParts) {
      const inst = new THREE.InstancedMesh(part.geometry, part.material, items.length);
      inst.castShadow = part.castShadow;
      inst.receiveShadow = part.receiveShadow;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        // 等比缩放到地块范围，保持四层转角骑楼、遮阳篷、灯箱与屋顶露台比例协调，底座紧贴人行道 (y=0.12)
        const s = Math.min((it.w + 0.8) / centerShophouseDims.w, (it.d + 0.8) / centerShophouseDims.d);
        pos.set(it.x, 0.12, it.z);
        quat.setFromAxisAngle(upAxis, it.rotY || 0);
        scl.set(s, s, s);
        worldMat.compose(pos, quat, scl);
        finalMat.multiplyMatrices(worldMat, part.localMatrix);
        inst.setMatrixAt(i, finalMat);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      chunkGroup.add(inst);
    }
  }

  gltfLoader.load(
    '/models/chunxi-arcade-shophouse.glb',
    (gltf) => {
      const { parts, dims } = optimizeGlbParts(gltf.scene, {
        classifyMaterial: (mat) => {
          const mName = mat.name || '';
          if (mName.includes('CB_Window_Glass') || mName.includes('CB_Railing_Glass')) {
            return { bucket: 'cb_glass', isGlass: true, castShadow: false, receiveShadow: false };
          }
          if (mName.includes('CB_Sign_Lightbox') || mName.includes('CB_Sign_Neon_Rim')) {
            return {
              bucket: 'cb_sign',
              preserveEmissive: true,
              castShadow: false,
              onMaterial: (m) => centerShophouseGlowMats.push({ mat: m, day: 0.9, sunset: 2.6 }),
            };
          }
          if (mName.includes('CB_Lantern_Glow')) {
            return {
              bucket: 'cb_lantern',
              preserveEmissive: true,
              castShadow: false,
              onMaterial: (m) => centerShophouseGlowMats.push({ mat: m, day: 1.2, sunset: 3.2 }),
            };
          }
          if (mName.includes('CB_Interior_Wall') || mName.includes('CB_Interior_Glow')) {
            return {
              bucket: 'cb_interior',
              preserveEmissive: true,
              castShadow: false,
              onMaterial: (m) => centerShophouseGlowMats.push({ mat: m, day: 0.45, sunset: 1.75 }),
            };
          }
          return null;
        },
      });

      centerShophouseDims = {
        w: Math.max(dims.w, 1),
        h: Math.max(dims.h, 1),
        d: Math.max(dims.d, 1),
      };
      centerShophouseParts = parts;
      const isSunset = currentTimeOfDay === 'sunset';
      for (const item of centerShophouseGlowMats) {
        item.mat.emissiveIntensity = isSunset ? item.sunset : item.day;
      }
      for (const entry of pendingCenterShophouseGlbChunks) {
        attachCenterShophouseGlbToChunk(entry.chunkGroup, entry.items);
      }
      pendingCenterShophouseGlbChunks.length = 0;
    },
    undefined,
    (err) => {
      console.error('[ChengduBuildingFactory] 加载春熙路转角骑楼商住楼 GLB 失败:', err);
    }
  );

  const styleCfg = {
    center: { bayWidth: 3.4, floorHeight: 3.6, groundHeight: 4.0, roofColor: 0xd9cbb5, plinthColor: 0x3b4859, roughness: 0.56, metalness: 0.16 },
    south: { bayWidth: 3.0, floorHeight: 3.4, groundHeight: 4.4, roofColor: 0x94a3b8, plinthColor: 0x1e293b, roughness: 0.28, metalness: 0.45 },
    west: { bayWidth: 3.2, floorHeight: 3.1, groundHeight: 0.8, roofColor: 0x303945, plinthColor: 0x6f6e68, roughness: 0.80, metalness: 0.04 },
    east: { bayWidth: 3.6, floorHeight: 3.8, groundHeight: 1.2, roofColor: 0x4b5563, plinthColor: 0x57534e, roughness: 0.78, metalness: 0.10 },
    north: { bayWidth: 3.2, floorHeight: 3.2, groundHeight: 0.6, roofColor: 0x7c5c3e, plinthColor: 0x5c4033, roughness: 0.82, metalness: 0.05 },
  };

  const facadeMaterials = {};
  for (const st of Object.keys(styleCfg)) {
    const { map, emissiveMap } = createSingleBayFacadePair(st);
    const c = styleCfg[st];
    facadeMaterials[st] = createBuildingFacadeMaterial({
      map,
      emissiveMap,
      bayWidth: c.bayWidth,
      floorHeight: c.floorHeight,
      groundHeight: c.groundHeight,
      roofColor: c.roofColor,
      plinthColor: c.plinthColor,
      roughness: c.roughness,
      metalness: c.metalness,
      cacheKey: `chengdu-facade-${st}-v2`,
    });
  }

  // 青瓦屋顶材质
  const tileTex = createCanvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#303945';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#1f2630';
    ctx.lineWidth = 3;
    for (let x = 0; x < w; x += 16) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 2;
    for (let y = 0; y < h; y += 24) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
  }, 3, 3);

  const roofMaterials = {
    center: new THREE.MeshStandardMaterial({ color: 0xd9cbb5, roughness: 0.72, metalness: 0.12 }),
    south: new THREE.MeshStandardMaterial({ color: 0xbce3ff, emissive: 0x38bdf8, emissiveIntensity: 0.16, roughness: 0.22, metalness: 0.55 }),
    west: new THREE.MeshStandardMaterial({ map: tileTex, roughness: 0.78, metalness: 0.08 }),
    east: new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.74, metalness: 0.28 }),
    north: new THREE.MeshStandardMaterial({ color: 0x7c5c3e, roughness: 0.82 }),
  };

  // 共享辅助材质
  const podiumTex = createCanvasTex(256, 128, (ctx, w, h) => {
    ctx.fillStyle = '#dfd5c3';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#3a556a';
    for (let x = 14; x < w; x += 64) {
      ctx.fillRect(x, 22, 46, 92);
      ctx.fillStyle = '#c49a5c';
      ctx.fillRect(x - 4, 14, 54, 10);
      ctx.fillStyle = '#3a556a';
    }
  }, 2, 1);

  const podiumEmTex = createCanvasTex(256, 128, (ctx, w, h) => {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ffcf70';
    for (let x = 18; x < w; x += 64) ctx.fillRect(x, 26, 38, 84);
  }, 2, 1);

  const sharedMats = {
    podium: new THREE.MeshStandardMaterial({
      map: podiumTex,
      emissive: 0xffffff,
      emissiveMap: podiumEmTex,
      emissiveIntensity: 0.08,
      roughness: 0.52,
      metalness: 0.15,
    }),
    wood: new THREE.MeshStandardMaterial({ color: 0x6b4228, roughness: 0.85 }),
    brickChimney: new THREE.MeshStandardMaterial({ color: 0x9c4638, roughness: 0.88 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.45, metalness: 0.55 }),
    neonScreen: new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x38bdf8, emissiveIntensity: 0.55, roughness: 0.2 }),
    container: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0.25 }),
  };

  // 共享基础几何体
  const geos = {
    box: new THREE.BoxGeometry(1, 1, 1),
    pitchedRoof: createPitchedRoofGeometry(),
    sawtoothRoof: createSawtoothRoofGeometry(),
    octTower: new THREE.CylinderGeometry(0.54, 0.56, 1, 8),
    cylTower: new THREE.CylinderGeometry(0.52, 0.54, 1, 16),
    octRoof: new THREE.ConeGeometry(0.62, 1, 8),
    chimney: new THREE.CylinderGeometry(0.75, 1.1, 1, 12),
    pillar: new THREE.CylinderGeometry(0.24, 0.28, 1, 8),
  };

  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();

  const tintByDist = {
    center: [0xffffff, 0xfdf6ec, 0xf4eee4, 0xfaf2e6],
    south: [0xffffff, 0xe8f4ff, 0xd8ecff, 0xf2f8ff],
    west: [0xffffff, 0xf7f1e6, 0xeee8dc, 0xfaf6ee],
    east: [0xffffff, 0xf5e2dc, 0xecd8d0, 0xfaeae4],
    north: [0xffffff, 0xf0f7ec, 0xe8f3e4, 0xf7faf4],
  };

  const containerColors = [0xc2410c, 0x0369a1, 0x15803d, 0xb45309, 0x334155];

  function pushBox(arr, x, y, z, w, h, d, rotY, colorHex) {
    arr.push({ x, y, z, w, h, d, rotY, colorHex });
  }

  /**
   * 为整个 Chunk 生成多原型建筑（主群组 + 近景细节群组）
   */
  function populateChunkBuildings(chunkGroup, detailGroup, buildings, colliders) {
    if (!buildings || buildings.length === 0) return;

    const bodyByDist = { center: [], south: [], west: [], east: [], north: [] };
    const podiumItems = [];
    const woodItems = [];
    const steelItems = [];
    const screenItems = [];
    const pitchedRoofs = []; // { x, y, z, w, h, d, rotY, distId }
    const sawtoothRoofs = [];
    const crownBoxes = [];   // { x, y, z, w, h, d, rotY, distId }
    const octTowers = [];
    const cylTowers = [];
    const octRoofs = [];
    const chimneys = [];
    const pillars = [];
    const containerItems = [];
    const southGlbTowers = [];
    const westGlbHouses = [];
    const westGlbBalconyHouses = [];
    const centerGlbShophouses = [];

    const detailItems = { awnings: [], signs: [], lanterns: [], roofUnits: [] };

    for (let idx = 0; idx < buildings.length; idx++) {
      const b = buildings[idx];
      const rotY = b.rotY || 0;
      const cos = Math.cos(rotY);
      const sin = Math.sin(rotY);
      const variant = b.variant ?? (idx % 3);
      const tints = tintByDist[b.distId] || tintByDist.center;
      const tint = tints[idx % tints.length];

      // 局部偏移转世界坐标辅助
      const toWorld = (lx, lz) => ({
        wx: b.x + lx * cos + lz * sin,
        wz: b.z - lx * sin + lz * cos,
      });

      if (b.distId === 'center') {
        if (variant === 0) {
          // 0. 退台商业综合体：宽裙房 + 缩进主塔 + 顶部发光冠
          const ph = 4.2;
          pushBox(podiumItems, b.x, ph * 0.5, b.z, b.w + 1.4, ph, b.d + 1.4, rotY, 0xffffff);
          pushBox(bodyByDist.center, b.x, b.h * 0.5, b.z, b.w * 0.86, b.h, b.d * 0.86, rotY, tint);
          pushBox(crownBoxes, b.x, b.h + 1.2, b.z, b.w * 0.62, 2.4, b.d * 0.62, rotY, 0xffffff);
          detailItems.roofUnits.push({ x: b.x + 1.2, y: b.h + 2.4, z: b.z, rotY, scale: 0.9 });
        } else if (variant === 1) {
          // 1. 春熙路转角骑楼商住洋楼（Blender 精雕 GLB InstancedMesh 合批，自带骑楼柱廊、条纹雨棚、竖向灯箱与屋顶露台）
          centerGlbShophouses.push({ x: b.x, z: b.z, w: b.w, h: b.h, d: b.d, rotY });
        } else {
          // 2. L 型转角百货楼：主翼 + 副翼错落 + 转角发光大屏
          const ph = 3.8;
          pushBox(podiumItems, b.x, ph * 0.5, b.z, b.w + 1.0, ph, b.d + 1.0, rotY, 0xffffff);
          const p1 = toWorld(-b.w * 0.16, 0);
          pushBox(bodyByDist.center, p1.wx, b.h * 0.5, p1.wz, b.w * 0.64, b.h, b.d * 0.94, rotY, tint);
          const p2 = toWorld(b.w * 0.18, -b.d * 0.16);
          pushBox(bodyByDist.center, p2.wx, b.h * 0.36, p2.wz, b.w * 0.56, b.h * 0.72, b.d * 0.62, rotY, tint);
          const scr = toWorld(b.w * 0.46, b.d * 0.32);
          pushBox(screenItems, scr.wx, 6.2, scr.wz, 3.8, 4.4, 0.45, rotY + Math.PI * 0.25, 0xffffff);
          detailItems.roofUnits.push({ x: p1.wx, y: b.h, z: p1.wz, rotY, scale: 1.0 });
        }

        // 春熙路沿街雨棚与成都竖向店招（variant === 1 的 GLB 已自带雨棚与灯箱招牌，避免重复叠加）
        if (variant !== 1) {
          const front = toWorld(0, b.d * 0.5 + 0.45);
          detailItems.awnings.push({ x: front.wx, y: 3.4, z: front.wz, rotY, scaleX: Math.min(2.4, b.w * 0.22), colorIdx: idx });
          const signPos = toWorld(b.w * 0.34, b.d * 0.5 + 0.15);
          detailItems.signs.push({ x: signPos.wx, y: 5.6 + (idx % 3) * 1.4, z: signPos.wz, rotY, tileIdx: idx * 3 + 1 });
        }
      } else if (b.distId === 'south') {
        if (variant === 0) {
          // 3. 金融城精雕八角切面摩天楼（Blender GLB InstancedMesh 合批）
          southGlbTowers.push({ x: b.x, z: b.z, w: b.w, h: b.h, d: b.d, rotY });
        } else {
          const ph = 4.6;
          pushBox(podiumItems, b.x, ph * 0.5, b.z, b.w + 1.6, ph, b.d + 1.6, rotY, 0xffffff);
          if (variant === 1) {
            // 4. 三阶错落退台总部大厦
            const h1 = b.h * 0.48;
            const h2 = b.h * 0.34;
            const h3 = b.h * 0.26;
            pushBox(bodyByDist.south, b.x, h1 * 0.5, b.z, b.w, h1, b.d, rotY, tint);
            const p2 = toWorld(b.w * 0.08, -b.d * 0.06);
            pushBox(bodyByDist.south, p2.wx, h1 + h2 * 0.5, p2.wz, b.w * 0.78, h2, b.d * 0.78, rotY, tint);
            const p3 = toWorld(-b.w * 0.06, b.d * 0.06);
            pushBox(bodyByDist.south, p3.wx, h1 + h2 + h3 * 0.5, p3.wz, b.w * 0.56, h3, b.d * 0.56, rotY, tint);
            pushBox(crownBoxes, p3.wx, h1 + h2 + h3 + 0.9, p3.wz, b.w * 0.52, 1.8, b.d * 0.52, rotY, 0xffffff);
          } else {
            // 5. 椭圆弧面写字楼
            cylTowers.push({ x: b.x, y: b.h * 0.5, z: b.z, w: b.w * 0.96, h: b.h, d: b.d * 0.78, rotY, colorHex: tint });
            cylTowers.push({ x: b.x, y: b.h + 2.2, z: b.z, w: b.w * 0.74, h: 4.4, d: b.d * 0.58, rotY, colorHex: 0xcbe8ff });
            detailItems.roofUnits.push({ x: b.x, y: b.h + 4.4, z: b.z, rotY, scale: 1.0 });
          }
        }
      } else if (b.distId === 'west') {
        if (variant === 0) {
          // 6. 川西青瓦悬山二层民居（Blender GLB InstancedMesh 合批，门前已自带双红灯笼与竹盆）
          westGlbHouses.push({ x: b.x, z: b.z, w: b.w, h: b.h, d: b.d, rotY });
        } else if (variant === 2) {
          // 8. 川西挑廊二层木构民居/茶楼（Blender 精雕 GLB InstancedMesh 合批，自带二层挑廊、红灯笼与竹盆）
          westGlbBalconyHouses.push({ x: b.x, z: b.z, w: b.w, h: b.h, d: b.d, rotY });
        } else {
          // 7. U 型围合川西四合院
          const wingH = Math.max(4.6, b.h * 0.72);
          const back = toWorld(0, -b.d * 0.28);
          pushBox(bodyByDist.west, back.wx, wingH * 0.5, back.wz, b.w, wingH, b.d * 0.42, rotY, tint);
          pitchedRoofs.push({ x: back.wx, y: wingH, z: back.wz, w: b.w * 1.04, h: 2.4, d: b.d * 0.46, rotY, distId: 'west' });
          for (const sx of [-1, 1]) {
            const side = toWorld(sx * b.w * 0.34, b.d * 0.14);
            pushBox(bodyByDist.west, side.wx, wingH * 0.45, side.wz, b.w * 0.32, wingH * 0.9, b.d * 0.56, rotY, tint);
            pitchedRoofs.push({ x: side.wx, y: wingH * 0.9, z: side.wz, w: b.w * 0.35, h: 1.8, d: b.d * 0.58, rotY: rotY + Math.PI * 0.5, distId: 'west' });
          }
          // 院门矮墙
          const gate = toWorld(0, b.d * 0.44);
          pushBox(woodItems, gate.wx, 1.4, gate.wz, b.w * 0.46, 2.8, 0.65, rotY, 0xffffff);

          // 宽窄老城挂红灯笼 + 茶楼木牌
          for (const lx of [-b.w * 0.32, 0, b.w * 0.32]) {
            const lp = toWorld(lx, b.d * 0.52);
            detailItems.lanterns.push({ x: lp.wx, y: Math.min(b.h - 0.2, 4.4), z: lp.wz });
          }
          if (idx % 2 === 0) {
            const sp = toWorld(-b.w * 0.36, b.d * 0.5 + 0.12);
            detailItems.signs.push({ x: sp.wx, y: 4.2, z: sp.wz, rotY, tileIdx: (idx * 5) % 16 });
          }
        }
      } else if (b.distId === 'east') {
        if (variant === 0) {
          // 9. 锯齿天窗红砖大厂房
          pushBox(bodyByDist.east, b.x, b.h * 0.5, b.z, b.w, b.h, b.d, rotY, tint);
          sawtoothRoofs.push({ x: b.x, y: b.h, z: b.z, w: b.w, h: 2.8, d: b.d, rotY, distId: 'east' });
        } else if (variant === 1) {
          // 10. 苏式红砖烟囱厂区
          pushBox(bodyByDist.east, b.x, b.h * 0.5, b.z, b.w * 0.92, b.h, b.d * 0.88, rotY, tint);
          const chPos = toWorld(b.w * 0.42, -b.d * 0.32);
          const chH = b.h + 11;
          chimneys.push({ x: chPos.wx, y: chH * 0.5, z: chPos.wz, h: chH });
          detailItems.roofUnits.push({ x: b.x - 1.2, y: b.h, z: b.z, rotY, scale: 1.0 });
        } else {
          // 11. 集装箱文创错拼 Loft
          const h1 = b.h * 0.52;
          const h2 = b.h * 0.48;
          pushBox(containerItems, b.x, h1 * 0.5, b.z, b.w, h1, b.d * 0.82, rotY, containerColors[idx % containerColors.length]);
          const topOff = toWorld(b.w * 0.12, b.d * 0.08);
          pushBox(containerItems, topOff.wx, h1 + h2 * 0.5, topOff.wz, b.w * 0.86, h2, b.d * 0.76, rotY + Math.PI * 0.5, containerColors[(idx + 2) % containerColors.length]);
          const stair = toWorld(-b.w * 0.42, b.d * 0.36);
          pushBox(steelItems, stair.wx, h1 * 0.7, stair.wz, 1.4, h1 * 1.4, 2.2, rotY, 0xffffff);
        }
        if (idx % 2 === 1) {
          const aw = toWorld(0, b.d * 0.48);
          detailItems.awnings.push({ x: aw.wx, y: 3.4, z: aw.wz, rotY, scaleX: 1.8, colorIdx: idx + 1 });
        }
      } else {
        // 北区·熊猫竹海
        if (variant === 0) {
          // 12. 架空竹木生态驿站
          const stiltH = 2.0;
          for (const [px, pz] of [[-b.w * 0.36, -b.d * 0.36], [b.w * 0.36, -b.d * 0.36], [-b.w * 0.36, b.d * 0.36], [b.w * 0.36, b.d * 0.36]]) {
            const p = toWorld(px, pz);
            pillars.push({ x: p.wx, y: stiltH * 0.5, z: p.wz, h: stiltH });
          }
          pushBox(woodItems, b.x, stiltH + 0.18, b.z, b.w * 1.08, 0.36, b.d * 1.08, rotY, 0xffffff);
          const bodyH = Math.max(3.6, b.h - stiltH);
          pushBox(bodyByDist.north, b.x, stiltH + bodyH * 0.5, b.z, b.w * 0.9, bodyH, b.d * 0.9, rotY, tint);
          pitchedRoofs.push({ x: b.x, y: stiltH + bodyH, z: b.z, w: b.w * 1.08, h: 2.3, d: b.d * 1.08, rotY, distId: 'north' });
        } else if (variant === 1) {
          // 13. 八角攒尖竹木生态亭
          octTowers.push({ x: b.x, y: b.h * 0.45, z: b.z, w: b.w * 0.78, h: b.h * 0.9, d: b.d * 0.78, rotY, colorHex: tint });
          octRoofs.push({ x: b.x, y: b.h * 0.9 + 1.4, z: b.z, w: b.w * 0.95, h: 2.8, d: b.d * 0.95, rotY });
        } else {
          // 14. 错层林间民宿小院
          const p1 = toWorld(-b.w * 0.16, 0);
          pushBox(bodyByDist.north, p1.wx, b.h * 0.5, p1.wz, b.w * 0.62, b.h, b.d * 0.9, rotY, tint);
          pitchedRoofs.push({ x: p1.wx, y: b.h, z: p1.wz, w: b.w * 0.68, h: 2.0, d: b.d * 0.96, rotY, distId: 'north' });
          const p2 = toWorld(b.w * 0.22, b.d * 0.12);
          const h2 = b.h * 0.72;
          pushBox(bodyByDist.north, p2.wx, h2 * 0.5, p2.wz, b.w * 0.48, h2, b.d * 0.66, rotY, tint);
          pitchedRoofs.push({ x: p2.wx, y: h2, z: p2.wz, w: b.w * 0.54, h: 1.7, d: b.d * 0.72, rotY, distId: 'north' });
        }
      }

      colliders.push({
        x: b.x,
        z: b.z,
        radius: Math.max(b.w, b.d) * 0.52,
        height: b.h + 2.5,
        standable: false,
      });
    }

    function buildInst(geo, mat, items, { castShadow = true, useColor = false, parent = chunkGroup } = {}) {
      if (!items.length) return;
      const inst = new THREE.InstancedMesh(geo, mat, items.length);
      inst.castShadow = castShadow;
      inst.receiveShadow = true;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(0, it.rotY || 0, 0);
        dummy.scale.set(it.w ?? it.scale ?? 1, it.h ?? it.scale ?? 1, it.d ?? it.scale ?? 1);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        if (useColor && it.colorHex !== undefined) {
          tmpColor.setHex(it.colorHex);
          inst.setColorAt(i, tmpColor);
        }
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      parent.add(inst);
    }

    buildInst(geos.box, sharedMats.podium, podiumItems);
    for (const distId of Object.keys(bodyByDist)) {
      buildInst(geos.box, facadeMaterials[distId], bodyByDist[distId], { useColor: true });
    }
    buildInst(geos.box, sharedMats.wood, woodItems);
    buildInst(geos.box, sharedMats.steel, steelItems, { castShadow: false });
    buildInst(geos.box, sharedMats.neonScreen, screenItems, { castShadow: false });
    buildInst(geos.box, sharedMats.container, containerItems, { useColor: true });

    buildInst(geos.octTower, facadeMaterials.south, octTowers, { useColor: true });
    buildInst(geos.cylTower, facadeMaterials.south, cylTowers, { useColor: true });
    buildInst(geos.octRoof, roofMaterials.north, octRoofs);
    buildInst(geos.chimney, sharedMats.brickChimney, chimneys);
    buildInst(geos.pillar, sharedMats.wood, pillars, { castShadow: false });

    // 分片区屋顶合批
    const westRoofs = pitchedRoofs.filter((r) => r.distId === 'west');
    const northRoofs = pitchedRoofs.filter((r) => r.distId === 'north');
    buildInst(geos.pitchedRoof, roofMaterials.west, westRoofs);
    buildInst(geos.pitchedRoof, roofMaterials.north, northRoofs);
    buildInst(geos.sawtoothRoof, roofMaterials.east, sawtoothRoofs);

    const centerCrowns = crownBoxes.filter((c) => c.distId !== 'south');
    const southCrowns = crownBoxes.filter((c) => c.distId === 'south');
    buildInst(geos.box, roofMaterials.center, centerCrowns);
    buildInst(geos.box, roofMaterials.south, southCrowns);

    // 金融城精雕摩天楼 GLB 按 Chunk 合批挂载
    if (southGlbTowers.length > 0) {
      if (southSkyscraperParts) {
        attachSouthGlbToChunk(chunkGroup, southGlbTowers);
      } else {
        pendingSouthGlbChunks.push({ chunkGroup, items: southGlbTowers });
      }
    }

    // 西区宽窄巷子·川西青瓦悬山二层民居 GLB 按 Chunk 合批挂载
    if (westGlbHouses.length > 0) {
      if (westHouseParts) {
        attachWestGlbToChunk(chunkGroup, westGlbHouses);
      } else {
        pendingWestGlbChunks.push({ chunkGroup, items: westGlbHouses });
      }
    }

    // 西区宽窄巷子·川西挑廊二层木构民居 GLB 按 Chunk 合批挂载
    if (westGlbBalconyHouses.length > 0) {
      if (westBalconyHouseParts) {
        attachWestBalconyGlbToChunk(chunkGroup, westGlbBalconyHouses);
      } else {
        pendingWestBalconyGlbChunks.push({ chunkGroup, items: westGlbBalconyHouses });
      }
    }

    // 中区春熙路·四层转角骑楼商住洋楼 GLB 按 Chunk 合批挂载
    if (centerGlbShophouses.length > 0) {
      if (centerShophouseParts) {
        attachCenterShophouseGlbToChunk(chunkGroup, centerGlbShophouses);
      } else {
        pendingCenterShophouseGlbChunks.push({ chunkGroup, items: centerGlbShophouses });
      }
    }

    // 填充近景细节群组（雨棚、竖向店招、红灯笼、屋顶杂物）
    if (detailGroup) {
      propsSystem.populateChunkDetails(detailGroup, detailItems);
    }
  }

  function setTimeOfDay(mode) {
    currentTimeOfDay = mode;
    const isSunset = mode === 'sunset';
    for (const st of Object.keys(facadeMaterials)) {
      facadeMaterials[st].emissiveIntensity = isSunset ? (st === 'south' ? 1.35 : 1.05) : 0.0;
    }
    for (const item of southSkyscraperGlowMats) {
      item.mat.emissiveIntensity = isSunset ? item.sunset : item.day;
    }
    for (const item of westHouseGlowMats) {
      item.mat.emissiveIntensity = isSunset ? item.sunset : item.day;
    }
    for (const item of westBalconyHouseGlowMats) {
      item.mat.emissiveIntensity = isSunset ? item.sunset : item.day;
    }
    for (const item of centerShophouseGlowMats) {
      item.mat.emissiveIntensity = isSunset ? item.sunset : item.day;
    }
    sharedMats.podium.emissiveIntensity = isSunset ? 1.15 : 0.08;
    sharedMats.neonScreen.emissiveIntensity = isSunset ? 1.65 : 0.55;
    roofMaterials.south.emissiveIntensity = isSunset ? 0.9 : 0.16;
    propsSystem.setTimeOfDay(mode);
  }

  return { populateChunkBuildings, setTimeOfDay };
}
