import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createAtlasSignMaterial } from './shaders/buildingFacadeShader.js';

/**
 * 成都特色 3D 建筑附属细节套件（低 Draw Call InstancedMesh 合批）
 * - 底层彩色遮阳雨棚（6 色条纹）
 * - 16 款成都竖向店招（老妈火锅、鹤鸣茶社、串串香、甜水面、冷吃兔、熊猫咖啡等，单 Draw Call 图集切换）
 * - 宽窄/骑楼红灯笼串
 * - 平屋顶设备套件（空调外机 / 水箱 / 屋顶花箱）
 */

function normalizeForMerge(geo) {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo.clone();
  if (!nonIndexed.attributes.normal) nonIndexed.computeVertexNormals();
  if (!nonIndexed.attributes.uv) {
    const count = nonIndexed.attributes.position.count;
    nonIndexed.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  // 删除切线等额外属性以免 merge 报错
  for (const key of Object.keys(nonIndexed.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv') {
      nonIndexed.deleteAttribute(key);
    }
  }
  return nonIndexed;
}

function safeMerge(geos) {
  const normalized = geos.map(normalizeForMerge);
  const merged = mergeGeometries(normalized, false);
  for (const g of normalized) g.dispose();
  return merged;
}

function createAwningGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(1.55, -0.52);
  shape.lineTo(1.55, -0.78);
  shape.lineTo(0, -0.14);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 3.4, bevelEnabled: false });
  geo.translate(0, 0, -1.7);
  geo.rotateY(-Math.PI / 2); // 朝 +Z 方向伸出
  return normalizeForMerge(geo);
}

function createSignGeometry() {
  // 竖向招牌板 + 2根侧挂金属支架
  const board = new THREE.BoxGeometry(0.18, 2.5, 0.78);
  board.translate(0, 0, 0.52);
  const armTop = new THREE.BoxGeometry(0.08, 0.08, 0.56);
  armTop.translate(0, 0.86, 0.28);
  const armBot = new THREE.BoxGeometry(0.08, 0.08, 0.56);
  armBot.translate(0, -0.86, 0.28);
  return safeMerge([board, armTop, armBot]);
}

function createLanternGeometry() {
  const body = new THREE.SphereGeometry(0.28, 10, 8);
  body.scale(1.0, 0.86, 1.0);
  const capTop = new THREE.CylinderGeometry(0.12, 0.14, 0.07, 8);
  capTop.translate(0, 0.24, 0);
  const capBot = new THREE.CylinderGeometry(0.12, 0.10, 0.09, 8);
  capBot.translate(0, -0.25, 0);
  const cord = new THREE.CylinderGeometry(0.018, 0.018, 0.28, 5);
  cord.translate(0, 0.38, 0);
  return safeMerge([body, capTop, capBot, cord]);
}

function createRoofUnitGeometry() {
  // 一体化屋顶设备组：双联空调外机 + 圆柱水箱
  const ac1 = new THREE.BoxGeometry(1.15, 0.85, 0.65);
  ac1.translate(-0.7, 0.425, 0);
  const ac2 = new THREE.BoxGeometry(1.15, 0.85, 0.65);
  ac2.translate(0.65, 0.425, 0);
  const tank = new THREE.CylinderGeometry(0.68, 0.68, 1.45, 10);
  tank.translate(0, 0.725, -1.05);
  return safeMerge([ac1, ac2, tank]);
}

function createAwningTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  for (let x = 0; x < 256; x += 32) {
    ctx.fillRect(x, 0, 16, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createSignAtlasPair() {
  const signs = [
    { text: '老妈火锅', bg: '#991b1b', fg: '#fef3c7', border: '#f59e0b' },
    { text: '鹤鸣茶社', bg: '#14532d', fg: '#fef9c3', border: '#a3e635' },
    { text: '串串香', bg: '#b45309', fg: '#ffffff', border: '#fde047' },
    { text: '甜水面', bg: '#1e3a8a', fg: '#fef3c7', border: '#38bdf8' },
    { text: '冷吃兔', bg: '#7c2d12', fg: '#ffedd5', border: '#fb923c' },
    { text: '熊猫咖啡', bg: '#1e293b', fg: '#f8fafc', border: '#34d399' },
    { text: '盖碗茶', bg: '#3f6212', fg: '#ecfccb', border: '#bef264' },
    { text: '小酒馆', bg: '#4c1d95', fg: '#fae8ff', border: '#e879f9' },
    { text: '钟水饺', bg: '#be123c', fg: '#fff1f2', border: '#fda4af' },
    { text: '担担面', bg: '#9a3412', fg: '#fef3c7', border: '#facc15' },
    { text: '川剧茶楼', bg: '#7f1d1d', fg: '#fde68a', border: '#f59e0b' },
    { text: '钵钵鸡', bg: '#0f766e', fg: '#f0fdfa', border: '#5eead4' },
    { text: '成都文创', bg: '#312e81', fg: '#e0e7ff', border: '#818cf8' },
    { text: '麻将茶坊', bg: '#065f46', fg: '#d1fae5', border: '#6ee7b7' },
    { text: '冰粉凉糕', bg: '#831843', fg: '#fdf2f8', border: '#f472b6' },
    { text: '宽窄书屋', bg: '#334155', fg: '#f1f5f9', border: '#94a3b8' },
  ];

  const diff = document.createElement('canvas');
  diff.width = 1024;
  diff.height = 1024;
  const dctx = diff.getContext('2d');

  const em = document.createElement('canvas');
  em.width = 1024;
  em.height = 1024;
  const ectx = em.getContext('2d');
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, 1024, 1024);

  const cell = 256;
  signs.forEach((s, idx) => {
    const col = idx % 4;
    const row = Math.floor(idx / 4);
    const x0 = col * cell;
    const y0 = row * cell;

    dctx.fillStyle = s.bg;
    dctx.fillRect(x0, y0, cell, cell);
    dctx.strokeStyle = s.border;
    dctx.lineWidth = 10;
    dctx.strokeRect(x0 + 14, y0 + 14, cell - 28, cell - 28);

    // 竖排文字
    dctx.fillStyle = s.fg;
    dctx.font = 'bold 42px "PingFang SC", "Microsoft YaHei", sans-serif';
    dctx.textAlign = 'center';
    dctx.textBaseline = 'middle';

    ectx.fillStyle = s.border;
    ectx.lineWidth = 4;
    ectx.strokeStyle = s.border;
    ectx.strokeRect(x0 + 16, y0 + 16, cell - 32, cell - 32);
    ectx.fillStyle = s.fg;
    ectx.font = 'bold 42px "PingFang SC", "Microsoft YaHei", sans-serif';
    ectx.textAlign = 'center';
    ectx.textBaseline = 'middle';

    const chars = [...s.text];
    const stepY = 176 / Math.max(chars.length, 3);
    const startY = y0 + 128 - ((chars.length - 1) * stepY) * 0.5;
    chars.forEach((ch, ci) => {
      const cy = startY + ci * stepY;
      dctx.fillText(ch, x0 + 128, cy);
      ectx.fillText(ch, x0 + 128, cy);
    });
  });

  const map = new THREE.CanvasTexture(diff);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const emissiveMap = new THREE.CanvasTexture(em);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  return { map, emissiveMap };
}

export function createChengduBuildingProps() {
  const awningGeo = createAwningGeometry();
  const signGeo = createSignGeometry();
  const lanternGeo = createLanternGeometry();
  const roofUnitGeo = createRoofUnitGeometry();

  const awningMat = new THREE.MeshStandardMaterial({
    map: createAwningTexture(),
    roughness: 0.72,
    metalness: 0.05,
  });

  const { map: signMap, emissiveMap: signEmMap } = createSignAtlasPair();
  const signMat = createAtlasSignMaterial(signMap, signEmMap);

  const lanternMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    emissive: 0xff4d2e,
    emissiveIntensity: 0.45,
    roughness: 0.45,
  });

  const roofUnitMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.6,
    metalness: 0.35,
  });

  const awningColors = [0x15803d, 0xb91c1c, 0x1d4ed8, 0xd97706, 0x7c2d12, 0x0f766e];
  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();

  function populateChunkDetails(detailGroup, detailItems) {
    const { awnings = [], signs = [], lanterns = [], roofUnits = [] } = detailItems;

    if (awnings.length > 0) {
      const inst = new THREE.InstancedMesh(awningGeo, awningMat, awnings.length);
      inst.castShadow = false;
      inst.receiveShadow = true;
      for (let i = 0; i < awnings.length; i++) {
        const a = awnings[i];
        dummy.position.set(a.x, a.y, a.z);
        dummy.rotation.set(0, a.rotY, 0);
        dummy.scale.set(a.scaleX || 1, 1, 1);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        tmpColor.setHex(awningColors[a.colorIdx % awningColors.length]);
        inst.setColorAt(i, tmpColor);
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      detailGroup.add(inst);
    }

    if (signs.length > 0) {
      const instGeo = signGeo.clone();
      const offsets = new Float32Array(signs.length * 2);
      for (let i = 0; i < signs.length; i++) {
        const tile = signs[i].tileIdx % 16;
        const col = tile % 4;
        const row = Math.floor(tile / 4);
        offsets[i * 2] = col * 0.25;
        offsets[i * 2 + 1] = 0.75 - row * 0.25; // Canvas Y 翻转对齐 WebGL UV
      }
      instGeo.setAttribute('aTileOffset', new THREE.InstancedBufferAttribute(offsets, 2));
      const inst = new THREE.InstancedMesh(instGeo, signMat, signs.length);
      inst.castShadow = false;
      for (let i = 0; i < signs.length; i++) {
        const s = signs[i];
        dummy.position.set(s.x, s.y, s.z);
        dummy.rotation.set(0, s.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      detailGroup.add(inst);
    }

    if (lanterns.length > 0) {
      const inst = new THREE.InstancedMesh(lanternGeo, lanternMat, lanterns.length);
      inst.castShadow = false;
      for (let i = 0; i < lanterns.length; i++) {
        const l = lanterns[i];
        dummy.position.set(l.x, l.y, l.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      detailGroup.add(inst);
    }

    if (roofUnits.length > 0) {
      const inst = new THREE.InstancedMesh(roofUnitGeo, roofUnitMat, roofUnits.length);
      inst.castShadow = false;
      inst.receiveShadow = true;
      for (let i = 0; i < roofUnits.length; i++) {
        const r = roofUnits[i];
        dummy.position.set(r.x, r.y, r.z);
        dummy.rotation.set(0, r.rotY, 0);
        dummy.scale.set(r.scale || 1, r.scale || 1, r.scale || 1);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      detailGroup.add(inst);
    }
  }

  function setTimeOfDay(mode) {
    const isSunset = mode === 'sunset';
    signMat.emissiveIntensity = isSunset ? 1.45 : 0.28;
    lanternMat.emissiveIntensity = isSunset ? 1.85 : 0.45;
  }

  return { populateChunkDetails, setTimeOfDay };
}
