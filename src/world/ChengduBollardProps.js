import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { optimizeGlbParts, scheduleGlbTask } from './glbOptimizer.js';

/**
 * 成都街道阻车石球、金属圆顶防撞柱 & 景观暖光地灯柱 GLB 实例化管理器
 * - 加载减面优化后的 public/models/stone-ball-bollard.glb (~24KB, 936 tris)、
 *   public/models/metal-dome-bollard.glb (~25KB, 1104 tris)
 *   与 public/models/bollard-light.glb (~73KB, 3730 tris)
 * - 按 Chunk detailGroup 分批构建 InstancedMesh，远景自动剔除，极低 Draw Call
 * - 支持昼夜切换时反光条与地灯柱暖光灯窗亮度联动增强
 */
export function createChengduBollardProps() {
  const gltfLoader = new GLTFLoader();

  let stoneParts = null;
  let metalParts = null;
  let lightParts = null;
  let guardrailParts = null;
  const reflectiveMats = [];
  const pendingStoneGroups = [];
  const pendingMetalGroups = [];
  const pendingLightGroups = [];
  const pendingGuardrailGroups = [];
  let currentTimeOfDay = 'day';

  const worldMat = new THREE.Matrix4();
  const finalMat = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const upAxis = new THREE.Vector3(0, 1, 0);

  function attachInstancedParts(parentGroup, parts, items, baseScale = 1.15) {
    if (!parts || !items || items.length === 0) return;

    for (const part of parts) {
      const inst = new THREE.InstancedMesh(part.geometry, part.material, items.length);
      inst.castShadow = part.castShadow;
      inst.receiveShadow = part.receiveShadow;

      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const s = (it.scale ?? 1.0) * baseScale;
        pos.set(it.x, it.y ?? 0.02, it.z);
        quat.setFromAxisAngle(upAxis, it.rotY ?? 0);
        scl.set(s, s, s);
        worldMat.compose(pos, quat, scl);
        finalMat.multiplyMatrices(worldMat, part.localMatrix);
        inst.setMatrixAt(i, finalMat);
      }

      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      parentGroup.add(inst);
    }
  }

  // 加载阻车石球 GLB
  gltfLoader.load(
    '/models/stone-ball-bollard.glb',
    (gltf) => {
      scheduleGlbTask(() => {
        const { parts } = optimizeGlbParts(gltf.scene, {
          centerXZ: true,
          groundMinY: true,
        });
        stoneParts = parts;
        for (const entry of pendingStoneGroups) {
          attachInstancedParts(entry.parentGroup, stoneParts, entry.items, 1.15);
        }
        pendingStoneGroups.length = 0;
      });
    },
    undefined,
    (err) => {
      console.error('[ChengduBollardProps] 加载 stone-ball-bollard.glb 失败:', err);
    }
  );

  // 加载金属圆顶防撞柱 GLB
  gltfLoader.load(
    '/models/metal-dome-bollard.glb',
    (gltf) => {
      scheduleGlbTask(() => {
        const { parts } = optimizeGlbParts(gltf.scene, {
          centerXZ: true,
          groundMinY: true,
          classifyMaterial: (mat) => {
            const mName = mat.name || '';
            if (mName.includes('ReflectiveWhite') || mName.includes('ReflectiveYellow')) {
              return {
                bucket: mName.includes('White') ? 'bollard_ref_white' : 'bollard_ref_yellow',
                preserveEmissive: true,
                castShadow: false,
                receiveShadow: true,
                onMaterial: (m) => {
                  const dayVal = 0.12;
                  const sunsetVal = 0.85;
                  m.emissiveIntensity = currentTimeOfDay === 'sunset' ? sunsetVal : dayVal;
                  reflectiveMats.push({ mat: m, day: dayVal, sunset: sunsetVal });
                },
              };
            }
            return null;
          },
        });
        metalParts = parts;
        for (const entry of pendingMetalGroups) {
          attachInstancedParts(entry.parentGroup, metalParts, entry.items, 1.15);
        }
        pendingMetalGroups.length = 0;
      });
    },
    undefined,
    (err) => {
      console.error('[ChengduBollardProps] 加载 metal-dome-bollard.glb 失败:', err);
    }
  );

  // 加载景观暖光地灯柱 GLB (~73KB, 3730 tris)
  gltfLoader.load(
    '/models/bollard-light.glb',
    (gltf) => {
      scheduleGlbTask(() => {
        const { parts } = optimizeGlbParts(gltf.scene, {
          centerXZ: true,
          groundMinY: true,
          classifyMaterial: (mat) => {
            const mName = mat.name || '';
            if (mName.includes('WarmGlow') || mName.includes('WarmLight')) {
              return {
                bucket: 'bollard_light_glow',
                preserveEmissive: true,
                castShadow: false,
                receiveShadow: false,
                onMaterial: (m) => {
                  const dayVal = 0.55;
                  const sunsetVal = 2.6;
                  m.emissiveIntensity = currentTimeOfDay === 'sunset' ? sunsetVal : dayVal;
                  reflectiveMats.push({ mat: m, day: dayVal, sunset: sunsetVal });
                },
              };
            }
            return null;
          },
        });
        lightParts = parts;
        for (const entry of pendingLightGroups) {
          attachInstancedParts(entry.parentGroup, lightParts, entry.items, 1.15);
        }
        pendingLightGroups.length = 0;
      });
    },
    undefined,
    (err) => {
      console.error('[ChengduBollardProps] 加载 bollard-light.glb 失败:', err);
    }
  );

  // 加载减面优化版道路护栏 GLB (~29.9KB, 1032 tris)
  gltfLoader.load(
    '/models/road-guardrail.glb',
    (gltf) => {
      scheduleGlbTask(() => {
        const { parts } = optimizeGlbParts(gltf.scene, {
          centerXZ: true,
          groundMinY: true,
        });
        guardrailParts = parts;
        for (const entry of pendingGuardrailGroups) {
          attachInstancedParts(entry.parentGroup, guardrailParts, entry.items, 1.0);
        }
        pendingGuardrailGroups.length = 0;
      });
    },
    undefined,
    (err) => {
      console.error('[ChengduBollardProps] 加载 road-guardrail.glb 失败:', err);
    }
  );

  function addStoneBollards(parentGroup, items, colliders = null) {
    if (!items || items.length === 0) return;
    if (colliders) {
      for (const it of items) {
        const s = (it.scale ?? 1.0) * 1.15;
        colliders.push({ x: it.x, z: it.z, radius: 0.28 * s, height: 0.62 * s, standable: false });
      }
    }
    if (stoneParts) {
      attachInstancedParts(parentGroup, stoneParts, items, 1.15);
    } else {
      pendingStoneGroups.push({ parentGroup, items });
    }
  }

  function addMetalBollards(parentGroup, items, colliders = null) {
    if (!items || items.length === 0) return;
    if (colliders) {
      for (const it of items) {
        const s = (it.scale ?? 1.0) * 1.15;
        colliders.push({ x: it.x, z: it.z, radius: 0.17 * s, height: 0.85 * s, standable: false });
      }
    }
    if (metalParts) {
      attachInstancedParts(parentGroup, metalParts, items, 1.15);
    } else {
      pendingMetalGroups.push({ parentGroup, items });
    }
  }

  function addLightBollards(parentGroup, items, colliders = null) {
    if (!items || items.length === 0) return;
    if (colliders) {
      for (const it of items) {
        const s = (it.scale ?? 1.0) * 1.15;
        colliders.push({ x: it.x, z: it.z, radius: 0.24 * s, height: 1.02 * s, standable: false });
      }
    }
    if (lightParts) {
      attachInstancedParts(parentGroup, lightParts, items, 1.15);
    } else {
      pendingLightGroups.push({ parentGroup, items });
    }
  }

  function addRoadGuardrails(parentGroup, items, colliders = null) {
    if (!items || items.length === 0) return;
    if (colliders) {
      for (const it of items) {
        const s = it.scale ?? 1.0;
        const rotY = it.rotY ?? 0;
        const cosR = Math.cos(rotY);
        const sinR = Math.sin(rotY);
        for (const off of [-0.82 * s, 0, 0.82 * s]) {
          colliders.push({
            x: it.x + off * cosR,
            z: it.z - off * sinR,
            radius: 0.26 * s,
            height: 1.03 * s,
            standable: false,
          });
        }
      }
    }
    if (guardrailParts) {
      attachInstancedParts(parentGroup, guardrailParts, items, 1.0);
    } else {
      pendingGuardrailGroups.push({ parentGroup, items });
    }
  }

  function setTimeOfDay(mode) {
    currentTimeOfDay = mode;
    const isSunset = mode === 'sunset';
    for (const item of reflectiveMats) {
      item.mat.emissiveIntensity = isSunset ? item.sunset : item.day;
    }
  }

  return {
    addStoneBollards,
    addMetalBollards,
    addLightBollards,
    addRoadGuardrails,
    setTimeOfDay,
  };
}
