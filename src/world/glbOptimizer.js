import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * 分帧调度队列：避免首屏 20+ 个 GLB 下载完成瞬间在同一帧内同步执行几何体合并导致主线程卡顿
 */
const _glbTaskQueue = [];
const _glbIdleCallbacks = [];
let _glbQueueScheduled = false;
let _glbTaskRunning = false;

function _notifyGlbIdleIfEmpty() {
  if (_glbTaskQueue.length > 0 || _glbTaskRunning) return;
  while (_glbIdleCallbacks.length > 0) {
    const cb = _glbIdleCallbacks.shift();
    try {
      cb();
    } catch (err) {
      console.error('[glbOptimizer] 空闲回调执行失败:', err);
    }
  }
}

function _flushGlbTaskQueue() {
  _glbQueueScheduled = false;
  _glbTaskRunning = true;
  const start = typeof performance !== 'undefined' ? performance.now() : 0;
  // 每帧最多执行 1~2 个任务（预算 ≤ 8ms），保证主线程流畅响应
  while (_glbTaskQueue.length > 0) {
    const fn = _glbTaskQueue.shift();
    try {
      fn();
    } catch (err) {
      console.error('[glbOptimizer] 分帧优化任务执行失败:', err);
    }
    if (typeof performance !== 'undefined' && performance.now() - start >= 8) {
      break;
    }
  }
  _glbTaskRunning = false;
  if (_glbTaskQueue.length > 0) {
    _scheduleFlush();
  } else {
    _notifyGlbIdleIfEmpty();
  }
}

function _scheduleFlush() {
  if (_glbQueueScheduled) return;
  _glbQueueScheduled = true;
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(_flushGlbTaskQueue);
  } else {
    setTimeout(_flushGlbTaskQueue, 0);
  }
}

export function scheduleGlbTask(fn) {
  if (typeof fn !== 'function') return;
  _glbTaskQueue.push(fn);
  _scheduleFlush();
}

export function getPendingGlbTaskCount() {
  return _glbTaskQueue.length + (_glbTaskRunning ? 1 : 0);
}

export function onGlbQueueIdle(cb) {
  if (typeof cb !== 'function') return;
  if (_glbTaskQueue.length === 0 && !_glbTaskRunning) {
    setTimeout(cb, 0);
    return;
  }
  _glbIdleCallbacks.push(cb);
}

/**
 * 将高开销的 MeshPhysicalMaterial 降级为 MeshStandardMaterial，
 * 消除 clearcoat / ior / specular 等片元着色器额外开销，同时完整保留 PBR 外观与自发光属性。
 */
export function downgradeToStandardMaterial(mat) {
  if (!mat || !mat.isMeshPhysicalMaterial) return mat;

  const std = new THREE.MeshStandardMaterial({
    name: mat.name,
    color: mat.color ? mat.color.clone() : new THREE.Color(0xffffff),
    map: mat.map || null,
    normalMap: mat.normalMap || null,
    normalScale: mat.normalScale ? mat.normalScale.clone() : new THREE.Vector2(1, 1),
    roughnessMap: mat.roughnessMap || null,
    metalnessMap: mat.metalnessMap || null,
    aoMap: mat.aoMap || null,
    aoMapIntensity: mat.aoMapIntensity ?? 1,
    emissive: mat.emissive ? mat.emissive.clone() : new THREE.Color(0x000000),
    emissiveMap: mat.emissiveMap || null,
    emissiveIntensity: mat.emissiveIntensity ?? 1,
    roughness: mat.roughness ?? 0.6,
    metalness: mat.metalness ?? 0.0,
    transparent: Boolean(mat.transparent),
    opacity: mat.opacity ?? 1,
    alphaTest: mat.alphaTest ?? 0,
    depthWrite: mat.depthWrite ?? true,
    side: mat.side ?? THREE.FrontSide,
    vertexColors: Boolean(mat.vertexColors),
    flatShading: Boolean(mat.flatShading),
  });

  return std;
}

function hasAnyTextureMap(mat) {
  return Boolean(
    mat.map ||
    mat.normalMap ||
    mat.roughnessMap ||
    mat.metalnessMap ||
    mat.aoMap ||
    mat.emissiveMap ||
    mat.alphaMap ||
    mat.bumpMap
  );
}

/**
 * 将属性安全转换为标准非交错 Float32BufferAttribute，避免 mergeAttributes 因数据类型不一致失败
 */
function toFloat32Attr(attr, itemSize) {
  const count = attr.count;
  const arr = new Float32Array(count * itemSize);
  for (let i = 0; i < count; i++) {
    arr[i * itemSize] = attr.getX(i);
    if (itemSize >= 2) arr[i * itemSize + 1] = attr.getY(i);
    if (itemSize >= 3) arr[i * itemSize + 2] = attr.getZ(i);
  }
  return new THREE.BufferAttribute(arr, itemSize);
}

/**
 * 将单个网格的几何体烘焙至局部中心坐标系，并把纯色材质颜色写入顶点色。
 * 保留索引缓冲（避免 toNonIndexed 造成 2~5 倍顶点膨胀），充分复用 GPU 顶点缓存。
 */
function bakeGeometryWithVertexColor(rawGeo, localMatrix, color) {
  const src = rawGeo.clone();
  src.applyMatrix4(localMatrix);

  const posAttr = src.attributes.position;
  const count = posAttr.count;

  // 统一构建索引数组（若原几何体无索引则生成顺序索引，确保 mergeGeometries 全程保留索引）
  let indexArray;
  if (src.index) {
    const srcIdx = src.index;
    const IndexCtor = count > 65535 ? Uint32Array : Uint16Array;
    indexArray = new IndexCtor(srcIdx.count);
    for (let i = 0; i < srcIdx.count; i++) {
      indexArray[i] = srcIdx.getX(i);
    }
  } else {
    const IndexCtor = count > 65535 ? Uint32Array : Uint16Array;
    indexArray = new IndexCtor(count);
    for (let i = 0; i < count; i++) {
      indexArray[i] = i;
    }
  }

  // 若存在负缩放镜像，在索引层翻转三角形绕序并重算法线，避免面片反面
  if (localMatrix.determinant() < 0) {
    for (let i = 0; i + 2 < indexArray.length; i += 3) {
      const tmp = indexArray[i + 1];
      indexArray[i + 1] = indexArray[i + 2];
      indexArray[i + 2] = tmp;
    }
    src.setIndex(new THREE.BufferAttribute(indexArray, 1));
    src.computeVertexNormals();
  } else if (!src.attributes.normal) {
    src.setIndex(new THREE.BufferAttribute(indexArray, 1));
    src.computeVertexNormals();
  }

  const clean = new THREE.BufferGeometry();
  clean.setAttribute('position', toFloat32Attr(src.attributes.position, 3));
  clean.setAttribute('normal', toFloat32Attr(src.attributes.normal, 3));
  clean.setIndex(new THREE.BufferAttribute(indexArray, 1));

  const existingColor = src.attributes.color;
  const colors = new Float32Array(count * 3);
  const cr = color ? color.r : 1;
  const cg = color ? color.g : 1;
  const cb = color ? color.b : 1;

  if (existingColor) {
    for (let i = 0; i < count; i++) {
      colors[i * 3] = existingColor.getX(i) * cr;
      colors[i * 3 + 1] = existingColor.getY(i) * cg;
      colors[i * 3 + 2] = existingColor.getZ(i) * cb;
    }
  } else {
    for (let i = 0; i < count; i++) {
      colors[i * 3] = cr;
      colors[i * 3 + 1] = cg;
      colors[i * 3 + 2] = cb;
    }
  }
  clean.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  src.dispose();
  return clean;
}

/**
 * 优化 GLB 场景节点，返回合并后的渲染部件列表：
 * - 自动将 MeshPhysicalMaterial 降级为 MeshStandardMaterial
 * - 将所有无贴图纯色子网格按“材质桶”烘焙顶点色并保留索引合并为极少量 BufferGeometry（通常 15~82 Draw Calls -> 3~6 Draw Calls）
 * - 完整保留带贴图网格、自定义独立网格（如太古里曲面屏）以及昼夜自发光分组
 *
 * @param {THREE.Object3D} root - gltf.scene
 * @param {object} [options]
 * @param {number} [options.rotationY=0]
 * @param {number} [options.scale=1]
 * @param {boolean} [options.centerXZ=true]
 * @param {boolean} [options.groundMinY=true]
 * @param {(mat: THREE.Material) => ('separate' | { bucket?: string, isGlass?: boolean, castShadow?: boolean, receiveShadow?: boolean, preserveEmissive?: boolean, side?: number, opacity?: number, onMaterial?: (mat: THREE.Material) => void } | null)} [options.classifyMaterial]
 */
export function optimizeGlbParts(root, options = {}) {
  const {
    rotationY = 0,
    scale = 1,
    centerXZ = true,
    groundMinY = true,
    classifyMaterial = null,
  } = options;

  if (rotationY !== 0) root.rotation.y = rotationY;
  if (scale !== 1) root.scale.setScalar(scale);
  root.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());

  const dims = {
    w: Math.max(size.x, 1e-3),
    h: Math.max(size.y, 1e-3),
    d: Math.max(size.z, 1e-3),
  };

  const offsetMat = new THREE.Matrix4().makeTranslation(
    centerXZ ? -center.x : 0,
    groundMinY ? -box.min.y : 0,
    centerXZ ? -center.z : 0
  );

  const buckets = new Map();
  const separateParts = [];
  let sourceMeshCount = 0;

  root.traverse((node) => {
    if (!node.isMesh || !node.geometry) return;
    sourceMeshCount += 1;

    const localMatrix = new THREE.Matrix4().multiplyMatrices(offsetMat, node.matrixWorld);

    // 多材质网格保持独立，只做物理材质降级
    if (Array.isArray(node.material)) {
      const mats = node.material.map((m) => downgradeToStandardMaterial(m));
      separateParts.push({
        geometry: node.geometry,
        material: mats,
        localMatrix,
        isGlass: false,
        castShadow: true,
        receiveShadow: true,
      });
      return;
    }

    const mat = downgradeToStandardMaterial(node.material);
    if (!mat) return;

    const rule = classifyMaterial ? classifyMaterial(mat) : null;

    // 带贴图或显式要求独立的材质保持原样（保留 UV 与贴图）
    if (rule === 'separate' || rule?.separate || hasAnyTextureMap(mat)) {
      const isGlass = Boolean(rule && typeof rule === 'object' && rule.isGlass);
      if (rule && typeof rule === 'object' && rule.onMaterial) {
        rule.onMaterial(mat);
      }
      separateParts.push({
        geometry: node.geometry,
        material: mat,
        localMatrix,
        isGlass,
        castShadow: rule && typeof rule === 'object' && rule.castShadow !== undefined ? rule.castShadow : !isGlass,
        receiveShadow: rule && typeof rule === 'object' && rule.receiveShadow !== undefined ? rule.receiveShadow : !isGlass,
      });
      return;
    }

    const isGlass = Boolean(rule?.isGlass || mat.transparent);
    const hasEmissive = Boolean(
      rule?.preserveEmissive ||
      (mat.emissive && (mat.emissive.r > 0.01 || mat.emissive.g > 0.01 || mat.emissive.b > 0.01) && (mat.emissiveIntensity ?? 1) > 0.01)
    );

    let bucketKey;
    if (rule?.bucket) {
      // 同类自发光分组按自发光颜色细分子桶，避免不同霓虹/灯光颜色混色
      const emSuffix = hasEmissive && mat.emissive ? `_${mat.emissive.getHexString()}` : '';
      bucketKey = `custom_${rule.bucket}${emSuffix}`;
    } else if (isGlass) {
      const opKey = Math.round((rule?.opacity ?? mat.opacity ?? 0.5) * 10);
      bucketKey = `glass_${opKey}`;
    } else if (hasEmissive) {
      bucketKey = `emissive_${mat.emissive.getHexString()}`;
    } else if ((mat.metalness ?? 0) >= 0.45) {
      bucketKey = 'opaque_metal';
    } else if ((mat.roughness ?? 0.7) < 0.52) {
      bucketKey = 'opaque_smooth';
    } else {
      bucketKey = 'opaque_matte';
    }

    let entry = buckets.get(bucketKey);
    if (!entry) {
      entry = {
        key: bucketKey,
        geos: [],
        roughnessSum: 0,
        metalnessSum: 0,
        count: 0,
        isGlass,
        hasEmissive,
        sampleMat: mat,
        rule: rule || null,
      };
      buckets.set(bucketKey, entry);
    }

    const baked = bakeGeometryWithVertexColor(node.geometry, localMatrix, mat.color);
    entry.geos.push(baked);
    entry.roughnessSum += mat.roughness ?? 0.7;
    entry.metalnessSum += mat.metalness ?? 0.0;
    entry.count += 1;
  });

  const mergedParts = [];
  const identityMat = new THREE.Matrix4();

  for (const entry of buckets.values()) {
    const mergedGeo = entry.geos.length === 1
      ? entry.geos[0]
      : mergeGeometries(entry.geos, false);

    if (entry.geos.length > 1) {
      for (const g of entry.geos) g.dispose();
    }
    if (!mergedGeo) continue;

    const avgRoughness = entry.roughnessSum / entry.count;
    const avgMetalness = entry.metalnessSum / entry.count;
    const sample = entry.sampleMat;
    const rule = entry.rule;

    const mergedMat = new THREE.MeshStandardMaterial({
      name: sample.name || entry.key,
      color: 0xffffff,
      vertexColors: true,
      roughness: avgRoughness,
      metalness: avgMetalness,
      transparent: entry.isGlass,
      opacity: entry.isGlass ? (rule?.opacity ?? sample.opacity ?? 0.5) : 1,
      depthWrite: entry.isGlass ? false : true,
      side: rule?.side ?? sample.side ?? THREE.FrontSide,
      emissive: entry.hasEmissive && sample.emissive ? sample.emissive.clone() : new THREE.Color(0x000000),
      emissiveIntensity: entry.hasEmissive ? (sample.emissiveIntensity ?? 1) : 0,
    });

    if (rule?.onMaterial) {
      rule.onMaterial(mergedMat);
    }

    mergedParts.push({
      geometry: mergedGeo,
      material: mergedMat,
      localMatrix: identityMat,
      isGlass: entry.isGlass,
      castShadow: rule?.castShadow !== undefined ? rule.castShadow : (!entry.isGlass && !entry.hasEmissive),
      receiveShadow: rule?.receiveShadow !== undefined ? rule.receiveShadow : !entry.isGlass,
    });
  }

  const parts = [...mergedParts, ...separateParts];
  return {
    parts,
    dims,
    stats: {
      before: sourceMeshCount,
      after: parts.length,
    },
  };
}

/**
 * 将优化后的部件列表组装为标准 THREE.Group（适用于单体地标模型）
 */
export function buildOptimizedLandmarkGroup(root, options = {}) {
  const { parts, dims, stats } = optimizeGlbParts(root, options);
  const group = new THREE.Group();
  if (options.name) group.name = options.name;

  for (const part of parts) {
    const mesh = new THREE.Mesh(part.geometry, part.material);
    if (part.localMatrix && !part.localMatrix.equals(new THREE.Matrix4())) {
      mesh.applyMatrix4(part.localMatrix);
    }
    mesh.castShadow = part.castShadow;
    mesh.receiveShadow = part.receiveShadow;
    group.add(mesh);
  }

  return { group, dims, stats };
}
