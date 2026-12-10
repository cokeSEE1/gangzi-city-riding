import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createBuildingFacadeMaterial } from './shaders/buildingFacadeShader.js';
import { createChengduBuildingProps } from './ChengduBuildingProps.js';
import { optimizeGlbParts, scheduleGlbTask } from './glbOptimizer.js';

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
    for (const it of items) {
      if (it.collider) it.collider.height = 0.12 + Math.max(it.h, 30);
    }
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
      scheduleGlbTask(() => {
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
      });
    },
    undefined,
    (err) => {
      console.error('[ChengduBuildingFactory] 加载金融城摩天楼 GLB 失败:', err);
    }
  );

  // 金融城三阶错落退台总部大厦 GLB（南区 variant === 1，合并材质桶后按 Chunk InstancedMesh 合批）
  let southTerracedHqParts = null;
  let southTerracedHqDims = { w: 16.8, h: 31.3, d: 16.8 };
  const southTerracedHqGlowMats = [];
  const pendingSouthTerracedHqGlbChunks = [];

  function attachSouthTerracedHqGlbToChunk(chunkGroup, items) {
    if (!southTerracedHqParts || !items.length) return;
    for (const it of items) {
      if (it.collider) it.collider.height = 0.12 + Math.max(it.h, 28);
    }
    const worldMat = new THREE.Matrix4();
    const finalMat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const upAxis = new THREE.Vector3(0, 1, 0);

    for (const part of southTerracedHqParts) {
      const inst = new THREE.InstancedMesh(part.geometry, part.material, items.length);
      inst.castShadow = part.castShadow;
      inst.receiveShadow = part.receiveShadow;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        // 基座贴合人行道底板 (y=0.12)，按地块尺寸与天际线高度协调缩放
        const sx = (it.w + 3.6) / southTerracedHqDims.w;
        const sz = (it.d + 3.6) / southTerracedHqDims.d;
        const sy = Math.max(it.h, 28) / southTerracedHqDims.h;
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
    '/models/financial-city-terraced-hq.glb',
    (gltf) => {
      scheduleGlbTask(() => {
      const { parts, dims } = optimizeGlbParts(gltf.scene, {
        classifyMaterial: (mat) => {
          const mName = mat.name || '';
          if (mName.includes('MTB_Podium_Glass') || mName.includes('MTB_Railing_Glass')) {
            return { bucket: 'terraced_glass', isGlass: true, castShadow: false, receiveShadow: false };
          }
          if (mName.includes('MTB_Interior_WarmGlow') || mName.includes('MTB_Bollard_LightGlow') || mName.includes('MTB_Penthouse_WarmGlass')) {
            const base = mat.emissiveIntensity ?? 1.4;
            return {
              bucket: 'terraced_warm_glow',
              preserveEmissive: true,
              castShadow: false,
              onMaterial: (m) => southTerracedHqGlowMats.push({ mat: m, day: base, sunset: base * 1.9 }),
            };
          }
          if (mName.includes('MTB_Tower_BlueGlass')) {
            return {
              bucket: 'terraced_curtain_glass',
              preserveEmissive: true,
              castShadow: true,
              onMaterial: (m) => {
                m.emissive = new THREE.Color(0x5288a8);
                m.emissiveIntensity = currentTimeOfDay === 'sunset' ? 0.40 : 0.04;
                southTerracedHqGlowMats.push({ mat: m, day: 0.04, sunset: 0.40 });
              },
            };
          }
          return null;
        },
      });

      southTerracedHqDims = {
        w: Math.max(dims.w, 1),
        h: Math.max(dims.h, 1),
        d: Math.max(dims.d, 1),
      };
      southTerracedHqParts = parts;
      const isSunset = currentTimeOfDay === 'sunset';
      for (const item of southTerracedHqGlowMats) {
        item.mat.emissiveIntensity = isSunset ? item.sunset : item.day;
      }
      for (const entry of pendingSouthTerracedHqGlbChunks) {
        attachSouthTerracedHqGlbToChunk(entry.chunkGroup, entry.items);
      }
      pendingSouthTerracedHqGlbChunks.length = 0;
      });
    },
    undefined,
    (err) => {
      console.error('[ChengduBuildingFactory] 加载金融城三阶错落退台总部大厦 GLB 失败:', err);
    }
  );

  // 金融城精雕椭圆弧面写字楼 GLB（南区 variant === 2，合并材质桶后按 Chunk InstancedMesh 合批）
  let southOvalTowerParts = null;
  let southOvalTowerDims = { w: 14.28, h: 23.8, d: 10.88 };
  const southOvalTowerGlowMats = [];
  const pendingSouthOvalGlbChunks = [];

  function attachSouthOvalGlbToChunk(chunkGroup, items) {
    if (!southOvalTowerParts || !items.length) return;
    for (const it of items) {
      if (it.collider) it.collider.height = 0.12 + Math.max(it.h, 28);
    }
    const worldMat = new THREE.Matrix4();
    const finalMat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const upAxis = new THREE.Vector3(0, 1, 0);

    for (const part of southOvalTowerParts) {
      const inst = new THREE.InstancedMesh(part.geometry, part.material, items.length);
      inst.castShadow = part.castShadow;
      inst.receiveShadow = part.receiveShadow;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const sx = (it.w + 3.2) / southOvalTowerDims.w;
        const sz = (it.d + 3.2) / southOvalTowerDims.d;
        const sy = Math.max(it.h, 28) / southOvalTowerDims.h;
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
    '/models/financial-city-oval-tower.glb',
    (gltf) => {
      scheduleGlbTask(() => {
      const { parts, dims } = optimizeGlbParts(gltf.scene, {
        classifyMaterial: (mat) => {
          const mName = mat.name || '';
          if (mName.includes('OT_Glass_Canopy') || mName.includes('OT_Glass_Lobby')) {
            return { bucket: 'oval_glass', isGlass: true, castShadow: false, receiveShadow: false };
          }
          if (mName.includes('OT_Glass_Blue')) {
            return { bucket: 'oval_curtain_glass', isGlass: true, castShadow: false, receiveShadow: false };
          }
          if (mName.includes('OT_Interior_Warm') || mName.includes('OT_Lobby_Glow')) {
            return {
              bucket: 'oval_warm_glow',
              preserveEmissive: true,
              castShadow: false,
              onMaterial: (m) => southOvalTowerGlowMats.push({ mat: m, day: 1.2, sunset: 2.6 }),
            };
          }
          if (mName.includes('OT_Interior_Soft')) {
            return {
              bucket: 'oval_soft_glow',
              preserveEmissive: true,
              castShadow: false,
              onMaterial: (m) => southOvalTowerGlowMats.push({ mat: m, day: 0.6, sunset: 1.6 }),
            };
          }
          return null;
        },
      });

      southOvalTowerDims = {
        w: Math.max(dims.w, 1),
        h: Math.max(dims.h, 1),
        d: Math.max(dims.d, 1),
      };
      southOvalTowerParts = parts;
      const isSunset = currentTimeOfDay === 'sunset';
      for (const item of southOvalTowerGlowMats) {
        item.mat.emissiveIntensity = isSunset ? item.sunset : item.day;
      }
      for (const entry of pendingSouthOvalGlbChunks) {
        attachSouthOvalGlbToChunk(entry.chunkGroup, entry.items);
      }
      pendingSouthOvalGlbChunks.length = 0;
      });
    },
    undefined,
    (err) => {
      console.error('[ChengduBuildingFactory] 加载金融城椭圆弧面写字楼 GLB 失败:', err);
    }
  );

  // 西区宽窄巷子·川西青瓦悬山二层民居 GLB（合并材质桶后按 Chunk InstancedMesh 合批）
  let westHouseParts = null;
  let westHouseDims = { w: 7.585, h: 8.04, d: 6.133 };
  const westHouseGlowMats = [];
  const pendingWestGlbChunks = [];

  function attachWestGlbToChunk(chunkGroup, items) {
    if (!westHouseParts || !items.length) return;
    for (const it of items) {
      if (it.collider) {
        const s = Math.min((it.w + 1.0) / westHouseDims.w, (it.d + 1.0) / westHouseDims.d);
        it.collider.height = 0.12 + s * westHouseDims.h * 0.95;
      }
    }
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
      scheduleGlbTask(() => {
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
      });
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
    for (const it of items) {
      if (it.collider) {
        const s = Math.min((it.w + 0.8) / westBalconyHouseDims.w, (it.d + 0.8) / westBalconyHouseDims.d);
        it.collider.height = 0.12 + s * westBalconyHouseDims.h * 0.95;
      }
    }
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
      scheduleGlbTask(() => {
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
      });
    },
    undefined,
    (err) => {
      console.error('[ChengduBuildingFactory] 加载川西挑廊二层木构民居 GLB 失败:', err);
    }
  );

  // 西区宽窄巷子·U型围合川西两层四合院 GLB（variant === 1，合并材质桶后按 Chunk InstancedMesh 合批）
  let westCourtyardParts = null;
  let westCourtyardDims = { w: 10.48, h: 7.45, d: 10.48 };
  const westCourtyardGlowMats = [];
  const pendingWestCourtyardGlbChunks = [];

  function attachWestCourtyardGlbToChunk(chunkGroup, items) {
    if (!westCourtyardParts || !items.length) return;
    for (const it of items) {
      if (it.collider) {
        const s = Math.min((it.w + 0.8) / westCourtyardDims.w, (it.d + 0.8) / westCourtyardDims.d);
        it.collider.height = 0.12 + s * westCourtyardDims.h * 0.95;
      }
    }
    const worldMat = new THREE.Matrix4();
    const finalMat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const upAxis = new THREE.Vector3(0, 1, 0);

    for (const part of westCourtyardParts) {
      const inst = new THREE.InstancedMesh(part.geometry, part.material, items.length);
      inst.castShadow = part.castShadow;
      inst.receiveShadow = part.receiveShadow;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        // 等比缩放到地块范围，保持青瓦歇山顶、东西厢房、院墙木门与竹景比例不畸变，底座紧贴人行道 (y=0.12)
        const s = Math.min((it.w + 0.8) / westCourtyardDims.w, (it.d + 0.8) / westCourtyardDims.d);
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
    '/models/chuanxi-courtyard.glb',
    (gltf) => {
      scheduleGlbTask(() => {
      const { parts, dims } = optimizeGlbParts(gltf.scene, {
        classifyMaterial: (mat) => {
          const mName = mat.name || '';
          if (mName.includes('Lantern_Glow')) {
            return {
              bucket: 'courtyard_lantern',
              preserveEmissive: true,
              castShadow: false,
              onMaterial: (m) => westCourtyardGlowMats.push({ mat: m, day: 1.4, sunset: 3.2 }),
            };
          }
          return null;
        },
      });

      westCourtyardDims = {
        w: Math.max(dims.w, 1),
        h: Math.max(dims.h, 1),
        d: Math.max(dims.d, 1),
      };
      westCourtyardParts = parts;
      const isSunset = currentTimeOfDay === 'sunset';
      for (const item of westCourtyardGlowMats) {
        item.mat.emissiveIntensity = isSunset ? item.sunset : item.day;
      }
      for (const entry of pendingWestCourtyardGlbChunks) {
        attachWestCourtyardGlbToChunk(entry.chunkGroup, entry.items);
      }
      pendingWestCourtyardGlbChunks.length = 0;
      });
    },
    undefined,
    (err) => {
      console.error('[ChengduBuildingFactory] 加载川西两层四合院 GLB 失败:', err);
    }
  );

  // 中区春熙路·四层转角骑楼商住洋楼 GLB（variant === 1，合并材质桶后按 Chunk InstancedMesh 合批）
  let centerShophouseParts = null;
  let centerShophouseDims = { w: 10.38, h: 15.2, d: 9.88 };
  const centerShophouseGlowMats = [];
  const pendingCenterShophouseGlbChunks = [];

  function attachCenterShophouseGlbToChunk(chunkGroup, items) {
    if (!centerShophouseParts || !items.length) return;
    for (const it of items) {
      if (it.collider) {
        const s = Math.min((it.w + 0.8) / centerShophouseDims.w, (it.d + 0.8) / centerShophouseDims.d);
        it.collider.height = 0.12 + s * centerShophouseDims.h * 0.95;
      }
    }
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
      scheduleGlbTask(() => {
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
      });
    },
    undefined,
    (err) => {
      console.error('[ChengduBuildingFactory] 加载春熙路转角骑楼商住楼 GLB 失败:', err);
    }
  );

  // 中区春熙路·退台商业综合体 GLB（variant === 0，合并材质桶后按 Chunk InstancedMesh 合批）
  let centerMallParts = null;
  let centerMallDims = { w: 17.3, h: 18.6, d: 17.3 };
  const centerMallGlowMats = [];
  const pendingCenterMallGlbChunks = [];

  function attachCenterMallGlbToChunk(chunkGroup, items) {
    if (!centerMallParts || !items.length) return;
    for (const it of items) {
      if (it.collider) {
        const s = Math.min((it.w + 1.4) / centerMallDims.w, (it.d + 1.4) / centerMallDims.d);
        it.collider.height = 0.12 + s * centerMallDims.h * 0.95;
      }
    }
    const worldMat = new THREE.Matrix4();
    const finalMat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const upAxis = new THREE.Vector3(0, 1, 0);

    for (const part of centerMallParts) {
      const inst = new THREE.InstancedMesh(part.geometry, part.material, items.length);
      inst.castShadow = part.castShadow;
      inst.receiveShadow = part.receiveShadow;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        // 等比缩放到地块范围，保持石材裙楼、双跑室外楼梯、条纹雨棚与屋顶玻璃中庭比例协调，底座紧贴人行道 (y=0.12)
        const s = Math.min((it.w + 1.4) / centerMallDims.w, (it.d + 1.4) / centerMallDims.d);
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
    '/models/chunxi-boutique-mall.glb',
    (gltf) => {
      scheduleGlbTask(() => {
      const { parts, dims } = optimizeGlbParts(gltf.scene, {
        classifyMaterial: (mat) => {
          const mName = mat.name || '';
          if (mName.includes('Mall_Mat_Glass_Railing') || mName.includes('Mall_Mat_Glass_Skylight')) {
            return { bucket: 'mall_glass', isGlass: true, castShadow: false, receiveShadow: false };
          }
          if (mName.includes('Mall_Mat_Glass_Blue')) {
            return {
              bucket: 'mall_curtain_glass',
              preserveEmissive: true,
              castShadow: true,
              onMaterial: (m) => {
                m.emissive = new THREE.Color(0x4b7f9e);
                m.emissiveIntensity = currentTimeOfDay === 'sunset' ? 0.38 : 0.04;
                centerMallGlowMats.push({ mat: m, day: 0.04, sunset: 0.38 });
              },
            };
          }
          if (mName.includes('Mall_Mat_Lightbox_Glow') || mName.includes('Mall_Mat_Sconce_Glow')) {
            return {
              bucket: 'mall_sign',
              preserveEmissive: true,
              castShadow: false,
              onMaterial: (m) => centerMallGlowMats.push({ mat: m, day: 1.0, sunset: 2.6 }),
            };
          }
          if (mName.includes('Mall_Mat_Interior_Glow')) {
            return {
              bucket: 'mall_interior',
              preserveEmissive: true,
              castShadow: false,
              onMaterial: (m) => centerMallGlowMats.push({ mat: m, day: 0.55, sunset: 1.85 }),
            };
          }
          return null;
        },
      });

      centerMallDims = {
        w: Math.max(dims.w, 1),
        h: Math.max(dims.h, 1),
        d: Math.max(dims.d, 1),
      };
      centerMallParts = parts;
      const isSunset = currentTimeOfDay === 'sunset';
      for (const item of centerMallGlowMats) {
        item.mat.emissiveIntensity = isSunset ? item.sunset : item.day;
      }
      for (const entry of pendingCenterMallGlbChunks) {
        attachCenterMallGlbToChunk(entry.chunkGroup, entry.items);
      }
      pendingCenterMallGlbChunks.length = 0;
      });
    },
    undefined,
    (err) => {
      console.error('[ChengduBuildingFactory] 加载春熙路退台商业综合体 GLB 失败:', err);
    }
  );

  // 中区春熙路·L型转角百货楼（带曲面发光大屏）GLB（variant === 2，合并材质桶后按 Chunk InstancedMesh 合批）
  let centerCornerMallParts = null;
  let centerCornerMallDims = { w: 13.86, h: 14.43, d: 13.86 };
  const centerCornerMallGlowMats = [];
  const pendingCenterCornerMallGlbChunks = [];

  function attachCenterCornerMallGlbToChunk(chunkGroup, items) {
    if (!centerCornerMallParts || !items.length) return;
    for (const it of items) {
      if (it.collider) {
        const s = Math.min((it.w + 1.2) / centerCornerMallDims.w, (it.d + 1.2) / centerCornerMallDims.d);
        it.collider.height = 0.12 + s * centerCornerMallDims.h * 0.95;
      }
    }
    const worldMat = new THREE.Matrix4();
    const finalMat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const upAxis = new THREE.Vector3(0, 1, 0);

    for (const part of centerCornerMallParts) {
      const inst = new THREE.InstancedMesh(part.geometry, part.material, items.length);
      inst.castShadow = part.castShadow;
      inst.receiveShadow = part.receiveShadow;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        // 等比缩放到地块范围，保持L形转角石材立面、曲面LED大屏、条纹遮阳篷与屋顶露台比例协调，底座紧贴人行道 (y=0.12)
        const s = Math.min((it.w + 1.2) / centerCornerMallDims.w, (it.d + 1.2) / centerCornerMallDims.d);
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
    '/models/chunxi-corner-mall.glb',
    (gltf) => {
      scheduleGlbTask(() => {
      const { parts, dims } = optimizeGlbParts(gltf.scene, {
        classifyMaterial: (mat) => {
          const mName = mat.name || '';
          if (mName.includes('CM_Mat_Billboard_Screen')) {
            return {
              separate: true,
              castShadow: false,
              receiveShadow: false,
              onMaterial: (m) => centerCornerMallGlowMats.push({ mat: m, day: 0.95, sunset: 1.9 }),
            };
          }
          if (mName.includes('CM_Mat_Skylight_Glass')) {
            return { bucket: 'cm_skylight', isGlass: true, castShadow: false, receiveShadow: false };
          }
          if (mName.includes('CM_Mat_Glass')) {
            return {
              bucket: 'cm_glass',
              preserveEmissive: true,
              castShadow: true,
              onMaterial: (m) => {
                m.emissive = new THREE.Color(0x4b7f9e);
                m.emissiveIntensity = currentTimeOfDay === 'sunset' ? 0.36 : 0.04;
                centerCornerMallGlowMats.push({ mat: m, day: 0.04, sunset: 0.36 });
              },
            };
          }
          if (mName.includes('CM_Mat_Lamp_Glow')) {
            return {
              bucket: 'cm_lamp',
              preserveEmissive: true,
              castShadow: false,
              onMaterial: (m) => centerCornerMallGlowMats.push({ mat: m, day: 1.2, sunset: 3.0 }),
            };
          }
          if (mName.includes('CM_Mat_Interior_Glow')) {
            return {
              bucket: 'cm_interior',
              preserveEmissive: true,
              castShadow: false,
              onMaterial: (m) => centerCornerMallGlowMats.push({ mat: m, day: 0.55, sunset: 1.85 }),
            };
          }
          return null;
        },
      });

      centerCornerMallDims = {
        w: Math.max(dims.w, 1),
        h: Math.max(dims.h, 1),
        d: Math.max(dims.d, 1),
      };
      centerCornerMallParts = parts;
      const isSunset = currentTimeOfDay === 'sunset';
      for (const item of centerCornerMallGlowMats) {
        item.mat.emissiveIntensity = isSunset ? item.sunset : item.day;
      }
      for (const entry of pendingCenterCornerMallGlbChunks) {
        attachCenterCornerMallGlbToChunk(entry.chunkGroup, entry.items);
      }
      pendingCenterCornerMallGlbChunks.length = 0;
      });
    },
    undefined,
    (err) => {
      console.error('[ChengduBuildingFactory] 加载春熙路L型转角百货楼 GLB 失败:', err);
    }
  );

  // 东区猛追湾东郊记忆·苏式红砖烟囱厂房 GLB（variant === 1，合并材质桶后按 Chunk InstancedMesh 合批）
  let eastFactoryParts = null;
  let eastFactoryDims = { w: 7.1, h: 10.68, d: 7.7 };
  const eastFactoryGlowMats = [];
  const pendingEastFactoryGlbChunks = [];

  function attachEastFactoryGlbToChunk(chunkGroup, items) {
    if (!eastFactoryParts || !items.length) return;
    for (const it of items) {
      if (it.collider) {
        const s = Math.min((it.w + 1.2) / eastFactoryDims.w, (it.d + 1.2) / eastFactoryDims.d);
        it.collider.height = 0.12 + s * eastFactoryDims.h * 0.80;
      }
    }
    const worldMat = new THREE.Matrix4();
    const finalMat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const upAxis = new THREE.Vector3(0, 1, 0);

    for (const part of eastFactoryParts) {
      const inst = new THREE.InstancedMesh(part.geometry, part.material, items.length);
      inst.castShadow = part.castShadow;
      inst.receiveShadow = part.receiveShadow;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        // 等比缩放到地块范围，保持红砖比例与圆柱烟囱不畸变，底座人行道贴合地面 (y=0.12)
        const s = Math.min((it.w + 1.2) / eastFactoryDims.w, (it.d + 1.2) / eastFactoryDims.d);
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
    '/models/east-brick-chimney-factory.glb',
    (gltf) => {
      scheduleGlbTask(() => {
      const { parts, dims } = optimizeGlbParts(gltf.scene, {
        classifyMaterial: (mat) => {
          const mName = mat.name || '';
          if (mName.includes('Factory_Mat_Glass')) {
            return {
              bucket: 'east_factory_glass',
              preserveEmissive: true,
              castShadow: true,
              onMaterial: (m) => {
                m.emissive = new THREE.Color(0xffcf70);
                m.emissiveIntensity = currentTimeOfDay === 'sunset' ? 0.58 : 0.04;
                eastFactoryGlowMats.push({ mat: m, day: 0.04, sunset: 0.58 });
              },
            };
          }
          if (mName.includes('Factory_Mat_LampGlow')) {
            return {
              bucket: 'east_factory_lamp',
              preserveEmissive: true,
              castShadow: false,
              onMaterial: (m) => eastFactoryGlowMats.push({ mat: m, day: 1.4, sunset: 3.2 }),
            };
          }
          return null;
        },
      });

      eastFactoryDims = {
        w: Math.max(dims.w, 1),
        h: Math.max(dims.h, 1),
        d: Math.max(dims.d, 1),
      };
      eastFactoryParts = parts;
      const isSunset = currentTimeOfDay === 'sunset';
      for (const item of eastFactoryGlowMats) {
        item.mat.emissiveIntensity = isSunset ? item.sunset : item.day;
      }
      for (const entry of pendingEastFactoryGlbChunks) {
        attachEastFactoryGlbToChunk(entry.chunkGroup, entry.items);
      }
      pendingEastFactoryGlbChunks.length = 0;
      });
    },
    undefined,
    (err) => {
      console.error('[ChengduBuildingFactory] 加载东区红砖烟囱厂房 GLB 失败:', err);
    }
  );

  // 东区猛追湾东郊记忆·锯齿天窗红砖大厂房 GLB（variant === 0，合并材质桶后按 Chunk InstancedMesh 合批）
  let eastSawtoothParts = null;
  let eastSawtoothDims = { w: 11.7, h: 7.57, d: 14.97 };
  const eastSawtoothGlowMats = [];
  const pendingEastSawtoothGlbChunks = [];

  function attachEastSawtoothGlbToChunk(chunkGroup, items) {
    if (!eastSawtoothParts || !items.length) return;
    for (const it of items) {
      if (it.collider) {
        const s = Math.min((it.w + 1.2) / eastSawtoothDims.w, (it.d + 1.2) / eastSawtoothDims.d);
        it.collider.height = 0.12 + s * eastSawtoothDims.h * 0.95;
      }
    }
    const worldMat = new THREE.Matrix4();
    const finalMat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const upAxis = new THREE.Vector3(0, 1, 0);

    for (const part of eastSawtoothParts) {
      const inst = new THREE.InstancedMesh(part.geometry, part.material, items.length);
      inst.castShadow = part.castShadow;
      inst.receiveShadow = part.receiveShadow;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        // 等比缩放到地块范围，保持四跨锯齿天窗、红砖拱窗、玻璃雨棚串灯与人行道底座比例协调，底座紧贴地面 (y=0.12)
        const s = Math.min((it.w + 1.2) / eastSawtoothDims.w, (it.d + 1.2) / eastSawtoothDims.d);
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
    '/models/east-sawtooth-brick-factory.glb',
    (gltf) => {
      scheduleGlbTask(() => {
      const { parts, dims } = optimizeGlbParts(gltf.scene, {
        classifyMaterial: (mat) => {
          const mName = mat.name || '';
          if (mName.includes('Sawtooth_Mat_Glass')) {
            return { bucket: 'east_sawtooth_glass', isGlass: true, opacity: 0.34, castShadow: false, receiveShadow: false };
          }
          if (mName.includes('Sawtooth_Mat_WarmBulb')) {
            return {
              bucket: 'east_sawtooth_bulb',
              preserveEmissive: true,
              castShadow: false,
              onMaterial: (m) => eastSawtoothGlowMats.push({ mat: m, day: 1.5, sunset: 3.4 }),
            };
          }
          if (mName.includes('Sawtooth_Mat_InteriorGlow')) {
            return {
              bucket: 'east_sawtooth_intglow',
              preserveEmissive: true,
              castShadow: false,
              onMaterial: (m) => eastSawtoothGlowMats.push({ mat: m, day: 0.9, sunset: 2.4 }),
            };
          }
          return null;
        },
      });

      eastSawtoothDims = {
        w: Math.max(dims.w, 1),
        h: Math.max(dims.h, 1),
        d: Math.max(dims.d, 1),
      };
      eastSawtoothParts = parts;
      const isSunset = currentTimeOfDay === 'sunset';
      for (const item of eastSawtoothGlowMats) {
        item.mat.emissiveIntensity = isSunset ? item.sunset : item.day;
      }
      for (const entry of pendingEastSawtoothGlbChunks) {
        attachEastSawtoothGlbToChunk(entry.chunkGroup, entry.items);
      }
      pendingEastSawtoothGlbChunks.length = 0;
      });
    },
    undefined,
    (err) => {
      console.error('[ChengduBuildingFactory] 加载东区锯齿天窗红砖大厂房 GLB 失败:', err);
    }
  );

  // 东区猛追湾东郊记忆·集装箱文创错拼 Loft（咖啡馆）GLB（variant === 2，合并材质桶后按 Chunk InstancedMesh 合批）
  let eastContainerLoftParts = null;
  let eastContainerLoftDims = { w: 10.0, h: 5.58, d: 9.05 };
  const eastContainerLoftGlowMats = [];
  const pendingEastContainerLoftGlbChunks = [];

  function attachEastContainerLoftGlbToChunk(chunkGroup, items) {
    if (!eastContainerLoftParts || !items.length) return;
    for (const it of items) {
      if (it.collider) {
        const s = Math.min((it.w + 1.2) / eastContainerLoftDims.w, (it.d + 1.2) / eastContainerLoftDims.d);
        it.collider.height = 0.12 + s * eastContainerLoftDims.h * 0.95;
      }
    }
    const worldMat = new THREE.Matrix4();
    const finalMat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const upAxis = new THREE.Vector3(0, 1, 0);

    for (const part of eastContainerLoftParts) {
      const inst = new THREE.InstancedMesh(part.geometry, part.material, items.length);
      inst.castShadow = part.castShadow;
      inst.receiveShadow = part.receiveShadow;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        // 等比缩放到地块范围，保持集装箱波纹板、木露台与钢楼梯比例不畸变，底座紧贴人行道 (y=0.12)
        const s = Math.min((it.w + 1.2) / eastContainerLoftDims.w, (it.d + 1.2) / eastContainerLoftDims.d);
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
    '/models/east-container-loft.glb',
    (gltf) => {
      scheduleGlbTask(() => {
      const { parts, dims } = optimizeGlbParts(gltf.scene, {
        classifyMaterial: (mat) => {
          const mName = mat.name || '';
          if (mName.includes('CC_Mat_Glass_GLTF')) {
            return { bucket: 'east_loft_glass', isGlass: true, opacity: 0.30, castShadow: false, receiveShadow: false };
          }
          if (mName.includes('CC_Mat_Warm_Bulb')) {
            return {
              bucket: 'east_loft_bulb',
              preserveEmissive: true,
              castShadow: false,
              onMaterial: (m) => eastContainerLoftGlowMats.push({ mat: m, day: 1.5, sunset: 3.6 }),
            };
          }
          if (mName.includes('CC_Mat_Interior_Wall')) {
            return {
              bucket: 'east_loft_interior',
              preserveEmissive: true,
              castShadow: false,
              onMaterial: (m) => {
                m.emissive = new THREE.Color(0xffcf86);
                m.emissiveIntensity = currentTimeOfDay === 'sunset' ? 0.65 : 0.08;
                eastContainerLoftGlowMats.push({ mat: m, day: 0.08, sunset: 0.65 });
              },
            };
          }
          return null;
        },
      });

      eastContainerLoftDims = {
        w: Math.max(dims.w, 1),
        h: Math.max(dims.h, 1),
        d: Math.max(dims.d, 1),
      };
      eastContainerLoftParts = parts;
      const isSunset = currentTimeOfDay === 'sunset';
      for (const item of eastContainerLoftGlowMats) {
        item.mat.emissiveIntensity = isSunset ? item.sunset : item.day;
      }
      for (const entry of pendingEastContainerLoftGlbChunks) {
        attachEastContainerLoftGlbToChunk(entry.chunkGroup, entry.items);
      }
      pendingEastContainerLoftGlbChunks.length = 0;
      });
    },
    undefined,
    (err) => {
      console.error('[ChengduBuildingFactory] 加载东区集装箱文创错拼 Loft GLB 失败:', err);
    }
  );

  // 北区熊猫竹海·架空竹木生态驿站 GLB（variant === 0，合并材质桶后按 Chunk InstancedMesh 合批）
  let northStationParts = null;
  let northStationDims = { w: 4.52, h: 5.28, d: 4.52 };
  const northStationGlowMats = [];
  const pendingNorthStationGlbChunks = [];

  function attachNorthStationGlbToChunk(chunkGroup, items) {
    if (!northStationParts || !items.length) return;
    for (const it of items) {
      if (it.collider) {
        const s = Math.min((it.w + 0.8) / northStationDims.w, (it.d + 0.8) / northStationDims.d);
        it.collider.height = 0.12 + s * northStationDims.h * 0.95;
      }
    }
    const worldMat = new THREE.Matrix4();
    const finalMat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const upAxis = new THREE.Vector3(0, 1, 0);

    for (const part of northStationParts) {
      const inst = new THREE.InstancedMesh(part.geometry, part.material, items.length);
      inst.castShadow = part.castShadow;
      inst.receiveShadow = part.receiveShadow;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        // 等比缩放到地块范围，保持石阶基座、架空木柱、竹栏杆、胶囊木窗与木瓦屋顶比例不畸变，底座贴合地面 (y=0.12)
        const s = Math.min((it.w + 0.8) / northStationDims.w, (it.d + 0.8) / northStationDims.d);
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
    '/models/north-bamboo-stilt-station.glb',
    (gltf) => {
      scheduleGlbTask(() => {
      const { parts, dims } = optimizeGlbParts(gltf.scene, {
        rotationY: -Math.PI * 0.5,
        classifyMaterial: (mat) => {
          const mName = mat.name || '';
          if (mName.includes('BP_Window_Glass')) {
            return { bucket: 'bp_glass', isGlass: true, opacity: 0.28, castShadow: false, receiveShadow: false };
          }
          if (mName.includes('BP_Lantern_Paper')) {
            return {
              bucket: 'bp_lantern',
              preserveEmissive: true,
              castShadow: false,
              onMaterial: (m) => northStationGlowMats.push({ mat: m, day: 1.35, sunset: 3.0 }),
            };
          }
          return null;
        },
      });

      northStationDims = {
        w: Math.max(dims.w, 1),
        h: Math.max(dims.h, 1),
        d: Math.max(dims.d, 1),
      };
      northStationParts = parts;
      const isSunset = currentTimeOfDay === 'sunset';
      for (const item of northStationGlowMats) {
        item.mat.emissiveIntensity = isSunset ? item.sunset : item.day;
      }
      for (const entry of pendingNorthStationGlbChunks) {
        attachNorthStationGlbToChunk(entry.chunkGroup, entry.items);
      }
      pendingNorthStationGlbChunks.length = 0;
      });
    },
    undefined,
    (err) => {
      console.error('[ChengduBuildingFactory] 加载北区架空竹木生态驿站 GLB 失败:', err);
    }
  );

  // 北区熊猫竹海·错层林间熊猫民宿小院 GLB（variant === 2，合并材质桶后按 Chunk InstancedMesh 合批）
  let northHomestayParts = null;
  let northHomestayDims = { w: 8.2, h: 6.1, d: 8.2 };
  const northHomestayGlowMats = [];
  const pendingNorthHomestayGlbChunks = [];

  function attachNorthHomestayGlbToChunk(chunkGroup, items) {
    if (!northHomestayParts || !items.length) return;
    for (const it of items) {
      if (it.collider) {
        const s = Math.min((it.w + 0.8) / northHomestayDims.w, (it.d + 0.8) / northHomestayDims.d);
        it.collider.height = 0.12 + s * northHomestayDims.h * 0.95;
      }
    }
    const worldMat = new THREE.Matrix4();
    const finalMat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const upAxis = new THREE.Vector3(0, 1, 0);

    for (const part of northHomestayParts) {
      const inst = new THREE.InstancedMesh(part.geometry, part.material, items.length);
      inst.castShadow = part.castShadow;
      inst.receiveShadow = part.receiveShadow;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        // 等比缩放到地块范围，保持二层错层木屋、熊猫门徽、露台、石砌围边与翠竹比例不畸变，底座紧贴地面 (y=0.12)
        const s = Math.min((it.w + 0.8) / northHomestayDims.w, (it.d + 0.8) / northHomestayDims.d);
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
    '/models/panda-homestay-courtyard.glb',
    (gltf) => {
      scheduleGlbTask(() => {
      const { parts, dims } = optimizeGlbParts(gltf.scene, {
        classifyMaterial: (mat) => {
          const mName = mat.name || '';
          if (mName.includes('PH_Lantern_Glow')) {
            return {
              bucket: 'ph_lantern',
              preserveEmissive: true,
              castShadow: false,
              onMaterial: (m) => northHomestayGlowMats.push({ mat: m, day: 1.35, sunset: 3.1 }),
            };
          }
          if (mName.includes('PH_Window_WarmGlow')) {
            return {
              bucket: 'ph_window',
              preserveEmissive: true,
              castShadow: false,
              onMaterial: (m) => northHomestayGlowMats.push({ mat: m, day: 0.45, sunset: 1.95 }),
            };
          }
          return null;
        },
      });

      northHomestayDims = {
        w: Math.max(dims.w, 1),
        h: Math.max(dims.h, 1),
        d: Math.max(dims.d, 1),
      };
      northHomestayParts = parts;
      const isSunset = currentTimeOfDay === 'sunset';
      for (const item of northHomestayGlowMats) {
        item.mat.emissiveIntensity = isSunset ? item.sunset : item.day;
      }
      for (const entry of pendingNorthHomestayGlbChunks) {
        attachNorthHomestayGlbToChunk(entry.chunkGroup, entry.items);
      }
      pendingNorthHomestayGlbChunks.length = 0;
      });
    },
    undefined,
    (err) => {
      console.error('[ChengduBuildingFactory] 加载北区熊猫民宿小院 GLB 失败:', err);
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
    const southGlbTerracedHqs = [];
    const southGlbOvalTowers = [];
    const westGlbHouses = [];
    const westGlbBalconyHouses = [];
    const westGlbCourtyards = [];
    const centerGlbShophouses = [];
    const centerGlbMalls = [];
    const centerGlbCornerMalls = [];
    const eastGlbSawtooths = [];
    const eastGlbFactories = [];
    const eastGlbContainerLofts = [];

    const northGlbStations = [];
    const northGlbHomestays = [];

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

      const collider = {
        x: b.x,
        z: b.z,
        radius: Math.max(b.w, b.d) * 0.48,
        height: b.h,
        standable: false,
      };
      colliders.push(collider);

      if (b.distId === 'center') {
        if (variant === 0) {
          // 0. 春熙路退台商业综合体（Blender 精雕 GLB InstancedMesh 合批，自带两层石材裙楼、条纹雨棚、双跑室外楼梯与屋顶玻璃中庭）
          centerGlbMalls.push({ x: b.x, z: b.z, w: b.w, h: b.h, d: b.d, rotY, collider });
        } else if (variant === 1) {
          // 1. 春熙路转角骑楼商住洋楼（Blender 精雕 GLB InstancedMesh 合批，自带骑楼柱廊、条纹雨棚、竖向灯箱与屋顶露台）
          centerGlbShophouses.push({ x: b.x, z: b.z, w: b.w, h: b.h, d: b.d, rotY, collider });
        } else {
          // 2. 春熙路 L 型转角百货楼（Blender 精雕 GLB InstancedMesh 合批，自带曲面发光大屏、条纹遮阳篷、退台露台与屋顶设备）
          centerGlbCornerMalls.push({ x: b.x, z: b.z, w: b.w, h: b.h, d: b.d, rotY, collider });
        }
      } else if (b.distId === 'south') {
        if (variant === 0) {
          // 3. 金融城精雕八角切面摩天楼（Blender GLB InstancedMesh 合批）
          southGlbTowers.push({ x: b.x, z: b.z, w: b.w, h: b.h, d: b.d, rotY, collider });
        } else if (variant === 2) {
          // 5. 金融城精雕椭圆弧面写字楼（Blender GLB InstancedMesh 合批，自带石材裙楼、玻璃雨棚、14层银边椭圆塔楼、暖光顶层阁楼与绿化花坛）
          southGlbOvalTowers.push({ x: b.x, z: b.z, w: b.w, h: b.h, d: b.d, rotY, collider });
        } else {
          // 4. 金融城三阶错落退台总部大厦（Blender 精雕 GLB InstancedMesh 合批，自带深色石材裙楼、空中露台绿植与屋顶玻璃阳光房）
          southGlbTerracedHqs.push({ x: b.x, z: b.z, w: b.w, h: b.h, d: b.d, rotY, collider });
        }
      } else if (b.distId === 'west') {
        if (variant === 0) {
          // 6. 川西青瓦悬山二层民居（Blender GLB InstancedMesh 合批，门前已自带双红灯笼与竹盆）
          westGlbHouses.push({ x: b.x, z: b.z, w: b.w, h: b.h, d: b.d, rotY, collider });
        } else if (variant === 2) {
          // 8. 川西挑廊二层木构民居/茶楼（Blender 精雕 GLB InstancedMesh 合批，自带二层挑廊、红灯笼与竹盆）
          westGlbBalconyHouses.push({ x: b.x, z: b.z, w: b.w, h: b.h, d: b.d, rotY, collider });
        } else {
          // 7. U 型围合川西两层四合院（Blender 精雕 GLB InstancedMesh 合批，自带正房、东西厢房、木栅院门、石水井、翠竹与红灯笼）
          westGlbCourtyards.push({ x: b.x, z: b.z, w: b.w, h: b.h, d: b.d, rotY, collider });
        }
      } else if (b.distId === 'east') {
        if (variant === 0) {
          // 9. 锯齿天窗红砖大厂房（Blender 精雕 GLB InstancedMesh 合批，自带四跨锯齿天窗、红砖拱窗、玻璃雨棚串灯与屋顶烟囱管道）
          eastGlbSawtooths.push({ x: b.x, z: b.z, w: b.w, h: b.h, d: b.d, rotY, collider });
        } else if (variant === 1) {
          // 10. 苏式红砖烟囱厂区（Blender 精雕 GLB InstancedMesh 合批，自带高耸红砖烟囱、卸货平台、铁艺消防梯与屋顶管道设备）
          eastGlbFactories.push({ x: b.x, z: b.z, w: b.w, h: b.h, d: b.d, rotY, collider });
        } else {
          // 11. 集装箱文创错拼 Loft（Blender 精雕双层集装箱咖啡馆 GLB InstancedMesh 合批，自带橙蓝绿三色错拼箱体、木露台、双跑钢楼梯、暖光壁灯与室内卡座）
          eastGlbContainerLofts.push({ x: b.x, z: b.z, w: b.w, h: b.h, d: b.d, rotY, collider });
        }
      } else {
        // 北区·熊猫竹海
        if (variant === 0) {
          // 12. 架空竹木生态驿站（Blender 精雕 GLB InstancedMesh 合批，自带石阶庭院、麻绳木柱、竹栏杆、胶囊木窗、微翘木瓦屋顶与暖光纸灯笼）
          northGlbStations.push({ x: b.x, z: b.z, w: b.w, h: b.h, d: b.d, rotY, collider });
        } else if (variant === 1) {
          // 13. 八角攒尖竹木生态亭
          octTowers.push({ x: b.x, y: b.h * 0.45, z: b.z, w: b.w * 0.78, h: b.h * 0.9, d: b.d * 0.78, rotY, colorHex: tint });
          octRoofs.push({ x: b.x, y: b.h * 0.9 + 1.4, z: b.z, w: b.w * 0.95, h: 2.8, d: b.d * 0.95, rotY });
          collider.height = b.h * 0.9 + 2.6;
        } else {
          // 14. 错层林间民宿小院（Blender 精雕 GLB InstancedMesh 合批，自带熊猫主题二层错层木屋、采光天窗、挑空露台、门廊壁灯、石砌小院、翠竹与竹筒流水）
          northGlbHomestays.push({ x: b.x, z: b.z, w: b.w, h: b.h, d: b.d, rotY, collider });
        }
      }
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

    // 金融城三阶错落退台总部大厦 GLB 按 Chunk 合批挂载
    if (southGlbTerracedHqs.length > 0) {
      if (southTerracedHqParts) {
        attachSouthTerracedHqGlbToChunk(chunkGroup, southGlbTerracedHqs);
      } else {
        pendingSouthTerracedHqGlbChunks.push({ chunkGroup, items: southGlbTerracedHqs });
      }
    }

    // 金融城精雕椭圆弧面写字楼 GLB 按 Chunk 合批挂载
    if (southGlbOvalTowers.length > 0) {
      if (southOvalTowerParts) {
        attachSouthOvalGlbToChunk(chunkGroup, southGlbOvalTowers);
      } else {
        pendingSouthOvalGlbChunks.push({ chunkGroup, items: southGlbOvalTowers });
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

    // 西区宽窄巷子·U型围合川西两层四合院 GLB 按 Chunk 合批挂载
    if (westGlbCourtyards.length > 0) {
      if (westCourtyardParts) {
        attachWestCourtyardGlbToChunk(chunkGroup, westGlbCourtyards);
      } else {
        pendingWestCourtyardGlbChunks.push({ chunkGroup, items: westGlbCourtyards });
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

    // 中区春熙路·退台商业综合体 GLB 按 Chunk 合批挂载
    if (centerGlbMalls.length > 0) {
      if (centerMallParts) {
        attachCenterMallGlbToChunk(chunkGroup, centerGlbMalls);
      } else {
        pendingCenterMallGlbChunks.push({ chunkGroup, items: centerGlbMalls });
      }
    }

    // 中区春熙路·L型转角百货楼（曲面大屏）GLB 按 Chunk 合批挂载
    if (centerGlbCornerMalls.length > 0) {
      if (centerCornerMallParts) {
        attachCenterCornerMallGlbToChunk(chunkGroup, centerGlbCornerMalls);
      } else {
        pendingCenterCornerMallGlbChunks.push({ chunkGroup, items: centerGlbCornerMalls });
      }
    }

    // 东区猛追湾东郊记忆·锯齿天窗红砖大厂房 GLB 按 Chunk 合批挂载
    if (eastGlbSawtooths.length > 0) {
      if (eastSawtoothParts) {
        attachEastSawtoothGlbToChunk(chunkGroup, eastGlbSawtooths);
      } else {
        pendingEastSawtoothGlbChunks.push({ chunkGroup, items: eastGlbSawtooths });
      }
    }

    // 东区猛追湾东郊记忆·苏式红砖烟囱厂房 GLB 按 Chunk 合批挂载
    if (eastGlbFactories.length > 0) {
      if (eastFactoryParts) {
        attachEastFactoryGlbToChunk(chunkGroup, eastGlbFactories);
      } else {
        pendingEastFactoryGlbChunks.push({ chunkGroup, items: eastGlbFactories });
      }
    }

    // 东区猛追湾东郊记忆·集装箱文创错拼 Loft GLB 按 Chunk 合批挂载
    if (eastGlbContainerLofts.length > 0) {
      if (eastContainerLoftParts) {
        attachEastContainerLoftGlbToChunk(chunkGroup, eastGlbContainerLofts);
      } else {
        pendingEastContainerLoftGlbChunks.push({ chunkGroup, items: eastGlbContainerLofts });
      }
    }

    // 北区熊猫竹海·架空竹木生态驿站 GLB 按 Chunk 合批挂载
    if (northGlbStations.length > 0) {
      if (northStationParts) {
        attachNorthStationGlbToChunk(chunkGroup, northGlbStations);
      } else {
        pendingNorthStationGlbChunks.push({ chunkGroup, items: northGlbStations });
      }
    }

    // 北区熊猫竹海·错层林间熊猫民宿小院 GLB 按 Chunk 合批挂载
    if (northGlbHomestays.length > 0) {
      if (northHomestayParts) {
        attachNorthHomestayGlbToChunk(chunkGroup, northGlbHomestays);
      } else {
        pendingNorthHomestayGlbChunks.push({ chunkGroup, items: northGlbHomestays });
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
    for (const item of southTerracedHqGlowMats) {
      item.mat.emissiveIntensity = isSunset ? item.sunset : item.day;
    }
    for (const item of southOvalTowerGlowMats) {
      item.mat.emissiveIntensity = isSunset ? item.sunset : item.day;
    }
    for (const item of westHouseGlowMats) {
      item.mat.emissiveIntensity = isSunset ? item.sunset : item.day;
    }
    for (const item of westBalconyHouseGlowMats) {
      item.mat.emissiveIntensity = isSunset ? item.sunset : item.day;
    }
    for (const item of westCourtyardGlowMats) {
      item.mat.emissiveIntensity = isSunset ? item.sunset : item.day;
    }
    for (const item of centerShophouseGlowMats) {
      item.mat.emissiveIntensity = isSunset ? item.sunset : item.day;
    }
    for (const item of centerMallGlowMats) {
      item.mat.emissiveIntensity = isSunset ? item.sunset : item.day;
    }
    for (const item of centerCornerMallGlowMats) {
      item.mat.emissiveIntensity = isSunset ? item.sunset : item.day;
    }
    for (const item of eastSawtoothGlowMats) {
      item.mat.emissiveIntensity = isSunset ? item.sunset : item.day;
    }
    for (const item of eastFactoryGlowMats) {
      item.mat.emissiveIntensity = isSunset ? item.sunset : item.day;
    }
    for (const item of eastContainerLoftGlowMats) {
      item.mat.emissiveIntensity = isSunset ? item.sunset : item.day;
    }
    for (const item of northStationGlowMats) {
      item.mat.emissiveIntensity = isSunset ? item.sunset : item.day;
    }
    for (const item of northHomestayGlowMats) {
      item.mat.emissiveIntensity = isSunset ? item.sunset : item.day;
    }
    sharedMats.podium.emissiveIntensity = isSunset ? 1.15 : 0.08;
    sharedMats.neonScreen.emissiveIntensity = isSunset ? 1.65 : 0.55;
    roofMaterials.south.emissiveIntensity = isSunset ? 0.9 : 0.16;
    propsSystem.setTimeOfDay(mode);
  }

  return { populateChunkBuildings, setTimeOfDay };
}
