import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { optimizeGlbParts, scheduleGlbTask } from './glbOptimizer.js';

/**
 * 独立 LoadingManager：交通车流在进入城市后后台流式加载，
 * 绝不挂载 THREE.DefaultLoadingManager，避免阻塞 GTA 首屏开场进度条。
 */
const trafficLoadingManager = new THREE.LoadingManager();
const trafficGltfLoader = new GLTFLoader(trafficLoadingManager);
trafficGltfLoader.setMeshoptDecoder(MeshoptDecoder);

/**
 * 全城交通车共享深色反光车窗材质：
 * 彻底消除 KHR_materials_transmission 触发的整场景二次离屏渲染，
 * 并统一为非透明高质感隐私玻璃，避免透明排序与穿帮。
 */
const SHARED_TINTED_GLASS_MAT = new THREE.MeshStandardMaterial({
  name: 'Traffic_TintedGlass',
  color: 0x0d1724,
  metalness: 0.35,
  roughness: 0.08,
  envMapIntensity: 1.45,
  transparent: false,
});

const SHARED_SHADOW_GEO = new THREE.PlaneGeometry(1, 1);
SHARED_SHADOW_GEO.rotateX(-Math.PI / 2);

let _contactShadowMat = null;
function getContactShadowMaterial() {
  if (_contactShadowMat) return _contactShadowMat;
  let tex = null;
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createRadialGradient(64, 64, 14, 64, 64, 62);
    grad.addColorStop(0, 'rgba(10, 14, 22, 0.56)');
    grad.addColorStop(0.65, 'rgba(10, 14, 22, 0.24)');
    grad.addColorStop(1, 'rgba(10, 14, 22, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  _contactShadowMat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  return _contactShadowMat;
}

function disposeSubtree(obj) {
  if (!obj) return;
  obj.traverse((node) => {
    if (!node.isMesh) return;
    if (node.geometry) node.geometry.dispose();
    const mats = Array.isArray(node.material) ? node.material : [node.material];
    for (const m of mats) {
      if (m && m !== SHARED_TINTED_GLASS_MAT) {
        m.dispose?.();
      }
    }
  });
}

function isGlassMaterial(mat, nodeName = '') {
  if (!mat) return false;
  if (nodeName === 'Glass') return true;
  if (typeof mat.transmission === 'number' && mat.transmission > 0.01) return true;
  const name = String(mat.name || '').toLowerCase();
  if (name.includes('window') || name.includes('windshield') || name.includes('car_glass')) return true;
  if (mat.transparent && (mat.opacity ?? 1) < 0.92 && name.includes('glass')) return true;
  return false;
}

function extractBodyAccentColor(root) {
  const bodyNode = root.getObjectByName('body');
  const fallback = new THREE.Color(0x38bdf8);
  let candidate = null;

  const inspect = (node) => {
    node?.traverse?.((n) => {
      if (!n.isMesh || !n.material) return;
      const mats = Array.isArray(n.material) ? n.material : [n.material];
      for (const m of mats) {
        if (!m || !m.color || isGlassMaterial(m, n.name)) continue;
        const c = m.color;
        const sat = Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);
        if (!candidate || sat > 0.15) {
          candidate = c.clone();
          if (sat > 0.25) return;
        }
      }
    });
  };

  inspect(bodyNode);
  if (!candidate) inspect(root);
  return candidate || fallback;
}

function stripGlassAndTransmission(root) {
  root.traverse((node) => {
    if (!node.isMesh || !node.material) return;
    const isGlassNode = node.name === 'Glass' || node.parent?.name === 'Glass';
    if (Array.isArray(node.material)) {
      node.material = node.material.map((m) => (isGlassMaterial(m, isGlassNode ? 'Glass' : node.name) ? SHARED_TINTED_GLASS_MAT : m));
    } else if (isGlassMaterial(node.material, isGlassNode ? 'Glass' : node.name)) {
      node.material = SHARED_TINTED_GLASS_MAT;
    }
  });
}

function optimizeWheelGroup(wheelNode, rootContainer) {
  if (!wheelNode) return null;
  const wBox = new THREE.Box3().setFromObject(wheelNode);
  if (wBox.isEmpty()) return null;

  const center = wBox.getCenter(new THREE.Vector3());
  const size = wBox.getSize(new THREE.Vector3());

  // 将轮组分离到以轴心 (0,0,0) 为原点的临时容器中进行合批
  const pivot = new THREE.Group();
  const wrapper = new THREE.Group();
  pivot.add(wrapper);
  rootContainer.updateMatrixWorld(true);
  wrapper.attach(wheelNode);
  wrapper.position.set(-center.x, -center.y, -center.z);
  pivot.updateMatrixWorld(true);

  const { parts } = optimizeGlbParts(pivot, {
    centerXZ: false,
    groundMinY: false,
    classifyMaterial: (mat) => {
      if (mat === SHARED_TINTED_GLASS_MAT || isGlassMaterial(mat)) {
        return { bucket: 'tinted_glass', castShadow: false, receiveShadow: false };
      }
      return null;
    },
  });

  return {
    pos: [center.x, center.y, center.z],
    radius: Math.max(0.24, Math.min(0.52, size.y * 0.5)),
    parts,
  };
}

function isLightBulbMaterial(mat) {
  if (!mat) return false;
  const name = String(mat.name || '').toLowerCase();
  if (name.includes('car_ight') || name.includes('light') || name.includes('lamp') || name.includes('highbeam') || name.includes('signal')) {
    return !name.includes('black') && !name.includes('carbon') && !name.includes('trim');
  }
  if (mat.emissive && (mat.emissive.r > 0.05 || mat.emissive.g > 0.05 || mat.emissive.b > 0.05)) {
    return true;
  }
  return false;
}

function optimizeLightGroup(lightNode, rootContainer, kind) {
  if (!lightNode) return [];
  const isFront = kind === 'head';
  const defaultEmissive = isFront ? 0xffe6a6 : 0xff2434;

  // 若该灯组没有任何命名匹配的灯珠材质，则对非深色装饰件统一赋能发光，确保任何车型夜行/刹车均有灯光反馈
  let hasMatchedBulb = false;
  lightNode.traverse((n) => {
    if (!n.isMesh || !n.material) return;
    const mats = Array.isArray(n.material) ? n.material : [n.material];
    if (mats.some((m) => isLightBulbMaterial(m))) hasMatchedBulb = true;
  });

  const wrapper = new THREE.Group();
  rootContainer.updateMatrixWorld(true);
  wrapper.attach(lightNode);
  wrapper.updateMatrixWorld(true);

  const bulbPartFlags = new WeakSet();
  const { parts } = optimizeGlbParts(wrapper, {
    centerXZ: false,
    groundMinY: false,
    classifyMaterial: (mat) => {
      if (isGlassMaterial(mat)) {
        return { bucket: 'light_glass', castShadow: false, receiveShadow: false };
      }
      const name = String(mat.name || '').toLowerCase();
      const isDarkTrim = name.includes('black') || name.includes('carbon') || name.includes('plastic');
      const isBulb = hasMatchedBulb ? isLightBulbMaterial(mat) : !isDarkTrim;
      if (isBulb) {
        return {
          bucket: isFront ? 'traffic_headlight' : 'traffic_taillight',
          preserveEmissive: true,
          castShadow: false,
          receiveShadow: false,
          onMaterial: (m) => {
            m.emissive.setHex(defaultEmissive);
            m.emissiveIntensity = 0.25;
            bulbPartFlags.add(m);
          },
        };
      }
      return { castShadow: false, receiveShadow: false };
    },
  });

  return parts.map((part) => {
    const mats = Array.isArray(part.material) ? part.material : [part.material];
    const isBulb = mats.some((m) => bulbPartFlags.has(m));
    if (isBulb) {
      for (const m of mats) {
        if (m && m.emissive) {
          m.emissive.setHex(defaultEmissive);
          m.emissiveIntensity = 0.25;
        }
      }
    }
    return {
      ...part,
      lightKind: isBulb ? kind : null,
    };
  });
}

/**
 * 将单个下载完毕的汽车 GLB 规范化并合批为轻量化可复用原型：
 * - 统一朝向 (+Z 前进)、自动尺码夹紧、轮底精准贴地 (y = 0)
 * - 剔除 interior 与 ShaChe（省下 ~11.5%+ 无效面片）
 * - 强制替换所有透射/透明玻璃为共享隐私反光玻璃（消灭全屏 transmission 二次渲染）
 * - 按材质桶合并纯色壳体，分离 Wheel.F / Wheel.R（绕自身轴心转动）与 Light.F / Light.R
 */
export function buildTrafficCarPrototype(gltfScene, meta, override = {}) {
  const rootContainer = new THREE.Group();
  gltfScene.rotation.y = -Math.PI * 0.5;
  rootContainer.add(gltfScene);
  rootContainer.updateMatrixWorld(true);

  const rawBox = new THREE.Box3().setFromObject(rootContainer);
  const rawSize = rawBox.getSize(new THREE.Vector3());
  const baseScale = typeof override.scale === 'number' && override.scale > 0 ? override.scale : 0.78;
  let scale = baseScale;

  // 自动尺码归一化，避免超宽超跑或加长老爷车越出车道边界
  const maxWidth = 1.86;
  const maxLength = 4.55;
  const minLength = 3.45;
  if (rawSize.z * scale < minLength && rawSize.z > 0.1) {
    scale = minLength / rawSize.z;
  }
  if (rawSize.x * scale > maxWidth && rawSize.x > 0.1) {
    scale = Math.min(scale, maxWidth / rawSize.x);
  }
  if (rawSize.z * scale > maxLength && rawSize.z > 0.1) {
    scale = Math.min(scale, maxLength / rawSize.z);
  }

  rootContainer.scale.setScalar(scale);
  rootContainer.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(rootContainer);
  const wheelNode = rootContainer.getObjectByName('Wheel');
  const wheelBox = wheelNode ? new THREE.Box3().setFromObject(wheelNode) : scaledBox;
  const center = scaledBox.getCenter(new THREE.Vector3());
  const finalSize = scaledBox.getSize(new THREE.Vector3());

  rootContainer.position.set(-center.x, -wheelBox.min.y + 0.005, -center.z);
  rootContainer.updateMatrixWorld(true);

  // 1. 剔除驾驶舱内饰与远景刹车卡钳
  const toRemove = [];
  rootContainer.traverse((node) => {
    const n = node.name || '';
    if (n === 'interior' || n.startsWith('interior.') || n === 'ShaChe' || n.startsWith('ShaChe.')) {
      toRemove.push(node);
    }
  });
  for (const node of toRemove) {
    node.parent?.remove(node);
    disposeSubtree(node);
  }

  // 2. 提取代表车漆色 & 清洗玻璃/透射材质
  const accentColor = extractBodyAccentColor(rootContainer);
  stripGlassAndTransmission(rootContainer);

  // 3. 分离并优化前后轮组（按各轮轴中心独立合批）
  const wheelF = rootContainer.getObjectByName('Wheel.F');
  const wheelR = rootContainer.getObjectByName('Wheel.R');
  const frontWheel = optimizeWheelGroup(wheelF, rootContainer);
  const rearWheel = optimizeWheelGroup(wheelR, rootContainer);

  // 4. 分离并优化前后灯组（保留自发光通道以驱动夜间亮灯与刹车灯）
  const lightF = rootContainer.getObjectByName('Light.F');
  const lightR = rootContainer.getObjectByName('Light.R');
  const headLightParts = optimizeLightGroup(lightF, rootContainer, 'head');
  const tailLightParts = optimizeLightGroup(lightR, rootContainer, 'tail');

  // 5. 合批剩余静态车身（body + misc + 隐私玻璃）
  const { parts: staticParts, stats } = optimizeGlbParts(rootContainer, {
    centerXZ: false,
    groundMinY: false,
    classifyMaterial: (mat) => {
      if (mat === SHARED_TINTED_GLASS_MAT || isGlassMaterial(mat)) {
        return { bucket: 'tinted_glass', castShadow: false, receiveShadow: false };
      }
      return null;
    },
  });

  // 将静态玻璃桶直接替换为共享实例，减少 GPU 材质切换
  for (const part of staticParts) {
    if (!Array.isArray(part.material) && part.material?.name === 'Traffic_TintedGlass') {
      part.material.dispose?.();
      part.material = SHARED_TINTED_GLASS_MAT;
    }
  }

  const avgWheelR =
    frontWheel && rearWheel
      ? (frontWheel.radius + rearWheel.radius) * 0.5
      : frontWheel?.radius || rearWheel?.radius || 0.34;

  return {
    id: meta.id,
    fileName: meta.fileName,
    dims: {
      w: Math.max(1.2, finalSize.x),
      h: Math.max(0.9, finalSize.y),
      l: Math.max(2.6, finalSize.z),
    },
    wheelRadius: avgWheelR,
    accentColor,
    staticParts,
    frontWheel,
    rearWheel,
    headLightParts,
    tailLightParts,
    stats,
  };
}

function appendPartsToGroup(parts, targetGroup, { castShadow = true, shadowCollector = null, lightMatsCollector = null } = {}) {
  const identity = new THREE.Matrix4();
  for (const part of parts) {
    let material = part.material;
    if (part.lightKind && lightMatsCollector) {
      // 仅克隆轻量车灯材质以支持单车独立刹车与闪灯，几何体与车身材质全部零拷贝共享
      if (Array.isArray(material)) {
        material = material.map((m) => (m ? m.clone() : m));
        for (const m of material) {
          if (m && m.emissive) lightMatsCollector.push(m);
        }
      } else if (material) {
        material = material.clone();
        if (material.emissive) lightMatsCollector.push(material);
      }
    }

    const mesh = new THREE.Mesh(part.geometry, material);
    if (part.localMatrix && !part.localMatrix.equals(identity)) {
      mesh.applyMatrix4(part.localMatrix);
    }
    const shouldCast = Boolean(castShadow && part.castShadow);
    mesh.castShadow = shouldCast;
    mesh.receiveShadow = Boolean(part.receiveShadow);
    if (shouldCast && shadowCollector) {
      shadowCollector.push(mesh);
    }
    targetGroup.add(mesh);
  }
}

/**
 * 基于原型创建轻量级交通车辆实例（共享全部 BufferGeometry 与静态材质）
 */
export function instantiateTrafficCar(proto) {
  const detailGroup = new THREE.Group();
  const shadowMeshes = [];
  const headlightMats = [];
  const taillightMats = [];

  appendPartsToGroup(proto.staticParts, detailGroup, {
    castShadow: true,
    shadowCollector: shadowMeshes,
  });
  appendPartsToGroup(proto.headLightParts, detailGroup, {
    castShadow: false,
    lightMatsCollector: headlightMats,
  });
  appendPartsToGroup(proto.tailLightParts, detailGroup, {
    castShadow: false,
    lightMatsCollector: taillightMats,
  });

  let frontAxle = null;
  if (proto.frontWheel) {
    frontAxle = new THREE.Group();
    frontAxle.position.set(...proto.frontWheel.pos);
    appendPartsToGroup(proto.frontWheel.parts, frontAxle, {
      castShadow: true,
      shadowCollector: shadowMeshes,
    });
    detailGroup.add(frontAxle);
  }

  let rearAxle = null;
  if (proto.rearWheel) {
    rearAxle = new THREE.Group();
    rearAxle.position.set(...proto.rearWheel.pos);
    appendPartsToGroup(proto.rearWheel.parts, rearAxle, {
      castShadow: true,
      shadowCollector: shadowMeshes,
    });
    detailGroup.add(rearAxle);
  }

  // 贴地柔和接触阴影，关闭实时太阳投射时依然保持扎实抓地感
  const contactShadow = new THREE.Mesh(SHARED_SHADOW_GEO, getContactShadowMaterial());
  contactShadow.position.y = 0.02;
  contactShadow.scale.set(proto.dims.w * 1.08, 1, proto.dims.l * 1.04);
  contactShadow.renderOrder = -1;
  detailGroup.add(contactShadow);

  return {
    detailGroup,
    frontAxle,
    rearAxle,
    shadowMeshes,
    headlightMats,
    taillightMats,
    wheelRadius: proto.wheelRadius,
    dims: proto.dims,
    accentColor: proto.accentColor,
  };
}

/**
 * 按受控并发队列在后台流式加载全部汽车 GLB，并按帧预算错峰执行合批。
 */
export function startCarCatalogStream(manifest, overrides = {}, { concurrency = 2, onPrototypeReady, onComplete } = {}) {
  const activeItems = (Array.isArray(manifest) ? manifest : []).filter((item) => {
    const ov = overrides?.[item.fileName] || overrides?.[item.id];
    return !ov?.disabled;
  });

  if (activeItems.length === 0) {
    onComplete?.();
    return () => {};
  }

  // Fisher-Yates 洗牌，确保每次进城都能立刻看到多样超跑组合
  const queue = activeItems.slice();
  for (let i = queue.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = queue[i];
    queue[i] = queue[j];
    queue[j] = tmp;
  }

  let cursor = 0;
  let inFlight = 0;
  let cancelled = false;

  const pump = () => {
    if (cancelled) return;
    if (cursor >= queue.length && inFlight === 0) {
      onComplete?.();
      return;
    }

    while (!cancelled && inFlight < concurrency && cursor < queue.length) {
      const meta = queue[cursor++];
      const ov = overrides?.[meta.fileName] || overrides?.[meta.id] || {};
      inFlight += 1;

      trafficGltfLoader.load(
        meta.url,
        (gltf) => {
          if (cancelled) {
            inFlight -= 1;
            return;
          }
          scheduleGlbTask(() => {
            try {
              if (!cancelled && gltf?.scene) {
                const proto = buildTrafficCarPrototype(gltf.scene, meta, ov);
                onPrototypeReady?.(proto, meta);
              }
            } catch (err) {
              console.warn(`[TrafficCarAssetPipeline] 优化车辆模型失败 (${meta.fileName}):`, err);
            } finally {
              inFlight -= 1;
              pump();
            }
          });
        },
        undefined,
        (err) => {
          console.warn(`[TrafficCarAssetPipeline] 加载车辆模型失败 (${meta.fileName}):`, err);
          inFlight -= 1;
          pump();
        }
      );
    }
  };

  pump();

  return () => {
    cancelled = true;
  };
}
