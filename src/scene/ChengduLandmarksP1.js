import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { getRiverCenterX } from '../world/ChengduLayout.js';
import { buildOptimizedLandmarkGroup } from '../world/glbOptimizer.js';

/**
 * 成都 10 大精雕地标 + 银杏飘叶与竹林氛围
 * - 9 大地标加载 Blender 精雕 GLB，统一通过 glbOptimizer 降级物理材质并按材质桶合并纯色子网格（大幅压低 Draw Calls）
 * - 安顺廊桥·九眼桥保持曲线飞檐重檐古廊桥程序化建模
 */

export const PHASE3_LANDMARK_IDS = new Set([
  'ifs_panda',
  'taikooli',
  'twin_towers',
  'jiaozi_ring',
  'anshun_bridge',
  'panda_tower_339',
  'global_center',
  'kuanzhai_jinli',
  'panda_base',
  'eastern_suburb',
]);

function makeCanvasTex(w, h, drawFn, repeatX = 1, repeatY = 1) {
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
 * 构建带真实弧度飞檐的中国传统歇山/悬山弧面坡屋顶（沿 X 跨度，前后挑檐微微上翘）
 */
function createCurvedChineseRoofGeo(spanX, halfZ, height) {
  const shape = new THREE.Shape();
  shape.moveTo(-halfZ, 0.25);
  shape.quadraticCurveTo(-halfZ * 0.52, height * 0.22, 0, height);
  shape.quadraticCurveTo(halfZ * 0.52, height * 0.22, halfZ, 0.25);
  shape.lineTo(halfZ * 0.92, -0.15);
  shape.lineTo(-halfZ * 0.92, -0.15);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, { depth: spanX, bevelEnabled: false, curveSegments: 10 });
  geo.translate(0, 0, -spanX * 0.5);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

export function createChengduLandmarksP1(worldRoot, landmarks, colliders) {
  const group = new THREE.Group();
  group.name = 'ChengduLandmarksP1';
  worldRoot.add(group);

  const byId = new Map();
  for (const lm of landmarks) byId.set(lm.id, lm);

  const gltfLoader = new GLTFLoader();

  // 安顺廊桥雕花木格窗纹理
  const latticeWallTex = makeCanvasTex(512, 256, (ctx, w, h) => {
    ctx.fillStyle = '#8f2222';
    ctx.fillRect(0, 0, w, h);
    for (let x = 16; x < w; x += 64) {
      ctx.fillStyle = '#f6d48a';
      ctx.fillRect(x, 24, 46, 160);
      ctx.strokeStyle = '#6b1818';
      ctx.lineWidth = 4;
      ctx.strokeRect(x, 24, 46, 160);
      ctx.beginPath();
      ctx.moveTo(x + 23, 24); ctx.lineTo(x + 23, 184);
      ctx.moveTo(x, 78); ctx.lineTo(x + 46, 78);
      ctx.moveTo(x, 130); ctx.lineTo(x + 46, 130);
      ctx.stroke();
    }
    ctx.fillStyle = '#5e1414';
    ctx.fillRect(0, 196, w, 60);
    ctx.fillStyle = '#d8a84e';
    ctx.fillRect(0, 192, w, 6);
  }, 3, 1);

  const mats = {
    goldMetal: new THREE.MeshStandardMaterial({ color: 0xd8a84e, roughness: 0.30, metalness: 0.70 }),
    vermilion: new THREE.MeshStandardMaterial({ color: 0x9e2121, roughness: 0.54 }),
    latticeWall: new THREE.MeshStandardMaterial({
      map: latticeWallTex,
      emissive: 0xffb84d,
      emissiveIntensity: 0.15,
      roughness: 0.62,
    }),
    roofTile: new THREE.MeshStandardMaterial({ color: 0x262e38, roughness: 0.72, metalness: 0.14 }),
    stoneArch: new THREE.MeshStandardMaterial({ color: 0xd8ccb8, roughness: 0.84 }),
    lanternGlow: new THREE.MeshStandardMaterial({
      color: 0xffdf85,
      emissive: 0xff9d2e,
      emissiveIntensity: 1.2,
      roughness: 0.22,
    }),
    bridgeGoldReflect: new THREE.MeshBasicMaterial({
      color: 0xffc663,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    }),
    beaconRed: new THREE.MeshStandardMaterial({
      color: 0xff3b30,
      emissive: 0xff2d20,
      emissiveIntensity: 2.2,
      roughness: 0.2,
    }),
    bambooStalk: new THREE.MeshStandardMaterial({ color: 0x4b9e56, roughness: 0.68 }),
    bambooLeaf: new THREE.MeshStandardMaterial({ color: 0x62bd68, roughness: 0.78 }),
    ginkgoLeaf: new THREE.MeshStandardMaterial({
      color: 0xf7c948,
      emissive: 0xd99b26,
      emissiveIntensity: 0.12,
      roughness: 0.65,
      side: THREE.DoubleSide,
    }),
  };

  let elapsed = 0;
  let isSunsetMode = false;

  // =========================================================================
  // 1. IFS 爬墙大熊猫 (ifs_panda) — 加载 Blender 精雕 GLB 模型
  // =========================================================================
  const ifsLm = byId.get('ifs_panda');
  const ifsGlowMats = [];
  if (ifsLm) {
    const ifs = new THREE.Group();
    ifs.name = 'IFS_Panda_Landmark';
    ifs.position.set(ifsLm.x, 0, ifsLm.z);
    group.add(ifs);

    gltfLoader.load(
      '/models/ifs-panda-building.glb',
      (gltf) => {
        const { group: model } = buildOptimizedLandmarkGroup(gltf.scene, {
          name: 'IFS_Panda_GLB',
          rotationY: Math.PI,
          scale: 2.05,
          classifyMaterial: (m) => {
            const mName = m.name || '';
            if (mName.includes('Glass')) {
              return { bucket: 'glass', isGlass: true, castShadow: false, receiveShadow: false };
            }
            if (mName.includes('Warm_Interior') || mName.includes('Sconce_Light')) {
              const base = m.emissiveIntensity ?? 1.5;
              return {
                bucket: 'ifs_glow',
                preserveEmissive: true,
                castShadow: false,
                onMaterial: (mat) => ifsGlowMats.push({ mat, base }),
              };
            }
            return null;
          },
        });

        ifs.add(model);
        if (isSunsetMode) {
          for (const item of ifsGlowMats) {
            item.mat.emissiveIntensity = item.base * 1.65;
          }
        }
      },
      undefined,
      (err) => {
        console.error('[ChengduLandmarksP1] 加载 IFS 爬墙大熊猫 GLB 模型失败:', err);
      }
    );

    colliders.push({ x: ifsLm.x, z: ifsLm.z, radius: 14.2, height: 27.5, standable: false });
  }

  // =========================================================================
  // 1.5 远洋太古里 (taikooli) — 加载 Blender 精雕新中式合院 GLB + 动态裸眼3D曲面屏
  // =========================================================================
  const taikooLm = byId.get('taikooli');
  const taikooGlowMats = [];
  let taikooLedCanvas = null;
  let taikooLedCtx = null;
  let taikooLedTex = null;
  let taikooLedMat = null;
  let taikooLedTimer = 0;

  function drawTaikooLED(timeSec, isSunset) {
    if (!taikooLedCtx || !taikooLedCanvas) return;
    const ctx = taikooLedCtx;
    const w = taikooLedCanvas.width;
    const h = taikooLedCanvas.height;

    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, isSunset ? '#071326' : '#081b30');
    bg.addColorStop(0.5, '#0b2942');
    bg.addColorStop(1, '#071526');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const drawSilkWave = (phase, amp, yBase, thickness, colors) => {
      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, colors[0]);
      grad.addColorStop(0.5, colors[1]);
      grad.addColorStop(1, colors[2]);
      ctx.strokeStyle = grad;
      ctx.lineWidth = thickness;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let x = 0; x <= w; x += 8) {
        const u = x / w;
        const y = h * yBase + Math.sin(u * Math.PI * 2.2 + timeSec * 1.15 + phase) * h * amp
          + Math.cos(u * Math.PI * 4.0 - timeSec * 0.7 + phase) * h * (amp * 0.25);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    drawSilkWave(0.0, 0.22, 0.52, 42, ['#0284c7', '#2dd4bf', '#38bdf8']);
    drawSilkWave(0.35, 0.19, 0.48, 22, ['#67e8f9', '#a5f3fc', '#22d3ee']);
    drawSilkWave(2.2, 0.20, 0.45, 36, ['#d97706', '#fbbf24', '#f59e0b']);
    drawSilkWave(2.45, 0.17, 0.44, 16, ['#fde68a', '#ffffff', '#fcd34d']);
    ctx.restore();

    if (taikooLedTex) taikooLedTex.needsUpdate = true;
  }

  if (taikooLm) {
    taikooLedCanvas = document.createElement('canvas');
    taikooLedCanvas.width = 512;
    taikooLedCanvas.height = 192;
    taikooLedCtx = taikooLedCanvas.getContext('2d');
    taikooLedTex = new THREE.CanvasTexture(taikooLedCanvas);
    taikooLedTex.colorSpace = THREE.SRGBColorSpace;
    drawTaikooLED(0, false);

    const taikoo = new THREE.Group();
    taikoo.name = 'TaikooLi_Courtyard_Landmark';
    taikoo.position.set(taikooLm.x, 0, taikooLm.z);
    group.add(taikoo);

    gltfLoader.load(
      '/models/taikooli-courtyard.glb',
      (gltf) => {
        const { group: model } = buildOptimizedLandmarkGroup(gltf.scene, {
          name: 'TaikooLi_Courtyard_GLB',
          scale: 1.22,
          classifyMaterial: (m) => {
            const mName = m.name || '';
            if (mName.includes('Curved_LED_Screen')) {
              return {
                separate: true,
                castShadow: false,
                receiveShadow: false,
                onMaterial: (mat) => {
                  mat.map = taikooLedTex;
                  mat.emissive = new THREE.Color(0xffffff);
                  mat.emissiveMap = taikooLedTex;
                  mat.emissiveIntensity = isSunsetMode ? 1.85 : 1.15;
                  mat.roughness = 0.15;
                  mat.needsUpdate = true;
                  taikooLedMat = mat;
                },
              };
            }
            if (mName.includes('Glass')) {
              return { bucket: 'glass', isGlass: true, castShadow: false, receiveShadow: false };
            }
            if (mName.includes('Water')) {
              return {
                bucket: 'water',
                isGlass: true,
                opacity: 0.85,
                castShadow: false,
                receiveShadow: true,
                onMaterial: (mat) => {
                  mat.roughness = 0.08;
                },
              };
            }
            if (mName.includes('Interior_Glow') || mName.includes('Interior_Wall') || mName.includes('Lamp_Glow')) {
              const base = m.emissiveIntensity ?? 1.2;
              return {
                bucket: 'taikoo_glow',
                preserveEmissive: true,
                castShadow: false,
                onMaterial: (mat) => taikooGlowMats.push({ mat, base }),
              };
            }
            return null;
          },
        });

        taikoo.add(model);
        if (isSunsetMode) {
          for (const item of taikooGlowMats) {
            item.mat.emissiveIntensity = item.base * 1.75;
          }
        }
      },
      undefined,
      (err) => {
        console.error('[ChengduLandmarksP1] 加载远洋太古里合院 GLB 模型失败:', err);
      }
    );

    colliders.push({ x: taikooLm.x, z: taikooLm.z, radius: 15.8, height: 12.6, standable: false });
  }

  // =========================================================================
  // 2. 金融城天府双塔 (twin_towers) — 加载 Blender 精雕双子塔 GLB 模型
  // =========================================================================
  const twinLm = byId.get('twin_towers');
  const twinGlowMats = [];
  if (twinLm) {
    const twins = new THREE.Group();
    twins.name = 'Twin_Towers_Landmark';
    twins.position.set(twinLm.x, 0, twinLm.z);
    group.add(twins);

    gltfLoader.load(
      '/models/twin-towers.glb',
      (gltf) => {
        const { group: model } = buildOptimizedLandmarkGroup(gltf.scene, {
          name: 'Twin_Towers_GLB',
          rotationY: (3 * Math.PI) / 4,
          scale: 2.7,
          classifyMaterial: (m) => {
            const mName = m.name || '';
            if (mName.includes('Warm_LED')) {
              const base = m.emissiveIntensity ?? 2.2;
              return {
                bucket: 'twin_led',
                preserveEmissive: true,
                castShadow: false,
                onMaterial: (mat) => twinGlowMats.push({ mat, base }),
              };
            }
            return null;
          },
        });

        twins.add(model);
        if (isSunsetMode) {
          for (const item of twinGlowMats) {
            item.mat.emissiveIntensity = item.base * 1.9;
          }
        }
      },
      undefined,
      (err) => {
        console.error('[ChengduLandmarksP1] 加载金融城天府双塔 GLB 模型失败:', err);
      }
    );

    colliders.push({ x: twinLm.x, z: twinLm.z, radius: 22.0, height: 11.5, standable: false });
    for (const sx of [-13.6, 13.6]) {
      colliders.push({ x: twinLm.x + sx, z: twinLm.z, radius: 10.5, height: 86.0, standable: false });
    }
  }

  // =========================================================================
  // 3. 交子之环 (jiaozi_ring) — 加载 Blender 精雕橙色波浪菱形网壳环桥 GLB 模型
  // =========================================================================
  const jiaoziLm = byId.get('jiaozi_ring');
  const jiaoziCanopyMats = [];
  if (jiaoziLm) {
    const jz = new THREE.Group();
    jz.name = 'Jiaozi_Ring_Landmark';
    jz.position.set(jiaoziLm.x, 0, jiaoziLm.z);
    group.add(jz);

    const jzScale = 1.70;
    const jzRotY = ((38 - 90) * Math.PI) / 180;

    gltfLoader.load(
      '/models/jiaozi-ring.glb',
      (gltf) => {
        const { group: model } = buildOptimizedLandmarkGroup(gltf.scene, {
          name: 'Jiaozi_Ring_GLB',
          rotationY: jzRotY,
          scale: jzScale,
          centerXZ: false,
          groundMinY: true,
          classifyMaterial: (m) => {
            const mName = m.name || '';
            if (mName.includes('Glass')) {
              return {
                bucket: 'jiaozi_glass',
                isGlass: true,
                opacity: 0.34,
                side: THREE.DoubleSide,
                castShadow: false,
                receiveShadow: false,
              };
            }
            if (mName.includes('Orange_Canopy')) {
              return {
                bucket: 'jiaozi_canopy',
                preserveEmissive: true,
                castShadow: true,
                onMaterial: (mat) => {
                  mat.emissive = new THREE.Color(0xd93814);
                  mat.emissiveIntensity = isSunsetMode ? 0.55 : 0.14;
                  jiaoziCanopyMats.push(mat);
                },
              };
            }
            return null;
          },
        });

        jz.add(model);
      },
      undefined,
      (err) => {
        console.error('[ChengduLandmarksP1] 加载交子之环 GLB 模型失败:', err);
      }
    );

    const pierR = 15.0 * jzScale;
    const pierH = 4.6 * jzScale;
    for (let k = 0; k < 8; k++) {
      const th = ((22.5 + k * 45.0) * Math.PI) / 180;
      const bx = pierR * Math.cos(th);
      const bz = -pierR * Math.sin(th);
      const px = bx * Math.cos(jzRotY) + bz * Math.sin(jzRotY);
      const pz = -bx * Math.sin(jzRotY) + bz * Math.cos(jzRotY);
      colliders.push({ x: jiaoziLm.x + px, z: jiaoziLm.z + pz, radius: 1.35, height: pierH, standable: false });
    }
  }

  // =========================================================================
  // 4. 安顺廊桥 · 九眼桥 (anshun_bridge) — 真实三孔石拱 + 弧面飞檐重檐古廊桥
  // =========================================================================
  const anshunLm = byId.get('anshun_bridge');
  if (anshunLm) {
    const rx = getRiverCenterX(anshunLm.z);
    const ab = new THREE.Group();
    ab.position.set(rx, 0.65, anshunLm.z);
    group.add(ab);

    const spanX = 44;
    const halfZ = 8.4;

    for (const ax of [-13, 0, 13]) {
      const arch = new THREE.Mesh(
        new THREE.TorusGeometry(5.6, 0.85, 8, 20, Math.PI),
        mats.stoneArch
      );
      arch.position.set(ax, -2.5, -halfZ - 0.1);
      ab.add(arch);

      const archS = arch.clone();
      archS.position.z = halfZ + 0.1;
      ab.add(archS);
    }

    const colGeo = new THREE.CylinderGeometry(0.32, 0.36, 6.2, 8);
    const colCoords = [];
    for (let x = -20; x <= 20; x += 4.0) {
      colCoords.push([x, -halfZ], [x, halfZ]);
    }
    const colInst = new THREE.InstancedMesh(colGeo, mats.vermilion, colCoords.length);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < colCoords.length; i++) {
      dummy.position.set(colCoords[i][0], 3.1, colCoords[i][1]);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      colInst.setMatrixAt(i, dummy.matrix);
    }
    colInst.instanceMatrix.needsUpdate = true;
    ab.add(colInst);

    for (const sz of [-halfZ - 0.18, halfZ + 0.18]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(spanX - 2, 2.2, 0.22), mats.latticeWall);
      wall.position.set(0, 1.35, sz);
      ab.add(wall);

      const eaveBeam = new THREE.Mesh(new THREE.BoxGeometry(spanX + 1.2, 0.78, 0.75), mats.vermilion);
      eaveBeam.position.set(0, 6.25, sz);
      ab.add(eaveBeam);
    }

    const wingRoofGeo = createCurvedChineseRoofGeo(spanX + 2.8, halfZ + 2.4, 3.8);
    const wingRoof = new THREE.Mesh(wingRoofGeo, mats.roofTile);
    wingRoof.position.set(0, 6.55, 0);
    wingRoof.castShadow = true;
    ab.add(wingRoof);

    const wingRidge = new THREE.Mesh(new THREE.BoxGeometry(spanX + 2.4, 0.42, 0.48), mats.goldMetal);
    wingRidge.position.set(0, 10.45, 0);
    ab.add(wingRidge);

    const midPavilion = new THREE.Mesh(new THREE.BoxGeometry(14.5, 4.2, 13.6), mats.latticeWall);
    midPavilion.position.set(0, 10.2, 0);
    ab.add(midPavilion);

    const midRoofGeo = createCurvedChineseRoofGeo(17.5, 9.2, 3.6);
    const midRoof = new THREE.Mesh(midRoofGeo, mats.roofTile);
    midRoof.position.set(0, 12.1, 0);
    midRoof.castShadow = true;
    ab.add(midRoof);

    const topRidge = new THREE.Mesh(new THREE.BoxGeometry(16.2, 0.55, 0.55), mats.goldMetal);
    topRidge.position.set(0, 15.85, 0);
    ab.add(topRidge);

    const lanternGeo = new THREE.SphereGeometry(0.46, 8, 6);
    const lanternCoords = [];
    for (let x = -20; x <= 20; x += 4.0) {
      lanternCoords.push([x, 5.55, -halfZ - 0.75], [x, 5.55, halfZ + 0.75]);
    }
    const lanternInst = new THREE.InstancedMesh(lanternGeo, mats.lanternGlow, lanternCoords.length);
    for (let i = 0; i < lanternCoords.length; i++) {
      dummy.position.set(lanternCoords[i][0], lanternCoords[i][1], lanternCoords[i][2]);
      dummy.scale.set(0.85, 1.18, 0.85);
      dummy.updateMatrix();
      lanternInst.setMatrixAt(i, dummy.matrix);
    }
    lanternInst.instanceMatrix.needsUpdate = true;
    ab.add(lanternInst);

    const reflection = new THREE.Mesh(new THREE.PlaneGeometry(42, 24), mats.bridgeGoldReflect);
    reflection.rotation.x = -Math.PI / 2;
    reflection.position.set(0, -0.64, 0);
    ab.add(reflection);
  }

  // =========================================================================
  // 5. 天府熊猫塔 339 (panda_tower_339) — 加载 Blender 精雕观光电视塔 GLB 模型
  // =========================================================================
  const t339Lm = byId.get('panda_tower_339');
  const tower339GlowMats = [];
  let towerBeaconMesh = null;
  if (t339Lm) {
    const t339 = new THREE.Group();
    t339.name = 'Panda_Tower_339_Landmark';
    t339.position.set(t339Lm.x, 0, t339Lm.z);
    group.add(t339);

    gltfLoader.load(
      '/models/panda-tower-339.glb',
      (gltf) => {
        const { group: model } = buildOptimizedLandmarkGroup(gltf.scene, {
          name: 'Panda_Tower_339_GLB',
          scale: 1.65,
          classifyMaterial: (m) => {
            const mName = m.name || '';
            if (mName.includes('Warm_LED')) {
              const base = m.emissiveIntensity ?? 3.5;
              return {
                bucket: 'tower339_led',
                preserveEmissive: true,
                castShadow: false,
                onMaterial: (mat) => tower339GlowMats.push({ mat, base }),
              };
            }
            return null;
          },
        });

        t339.add(model);
        if (isSunsetMode) {
          for (const item of tower339GlowMats) {
            item.mat.emissiveIntensity = item.base * 1.85;
          }
        }
      },
      undefined,
      (err) => {
        console.error('[ChengduLandmarksP1] 加载天府熊猫塔 339 GLB 模型失败:', err);
      }
    );

    towerBeaconMesh = new THREE.Mesh(new THREE.SphereGeometry(0.75, 10, 8), mats.beaconRed);
    towerBeaconMesh.position.y = 100.1;
    t339.add(towerBeaconMesh);

    colliders.push({ x: t339Lm.x, z: t339Lm.z, radius: 17.5, height: 100.1, standable: false });
  }

  // =========================================================================
  // 5.5 新世纪环球中心 (global_center) — 加载 Blender 精雕波浪玻璃屋顶综合体 GLB 模型
  // =========================================================================
  const globalCenterLm = byId.get('global_center');
  const globalCenterGlowMats = [];
  if (globalCenterLm) {
    const gc = new THREE.Group();
    gc.name = 'Global_Center_Landmark';
    gc.position.set(globalCenterLm.x, 0, globalCenterLm.z);
    group.add(gc);

    gltfLoader.load(
      '/models/global-center.glb',
      (gltf) => {
        const { group: model } = buildOptimizedLandmarkGroup(gltf.scene, {
          name: 'Global_Center_GLB',
          rotationY: Math.PI,
          scale: 2.65,
          classifyMaterial: (m) => {
            const mName = m.name || '';
            if (mName.includes('Warm_Entry_Glass')) {
              return {
                bucket: 'gc_entry_glass',
                preserveEmissive: true,
                castShadow: false,
                onMaterial: (mat) => {
                  mat.emissive = new THREE.Color(0xffb85c);
                  mat.emissiveIntensity = isSunsetMode ? 1.45 : 0.18;
                  globalCenterGlowMats.push({ mat, day: 0.18, sunset: 1.45 });
                },
              };
            }
            if (mName.includes('Vault_Glass') || mName.includes('Roof_Glass') || mName.includes('Curtain_Glass')) {
              return {
                bucket: 'gc_vault_glass',
                preserveEmissive: true,
                castShadow: true,
                onMaterial: (mat) => {
                  mat.emissive = new THREE.Color(0x38bdf8);
                  mat.emissiveIntensity = isSunsetMode ? 0.42 : 0.04;
                  globalCenterGlowMats.push({ mat, day: 0.04, sunset: 0.42 });
                },
              };
            }
            return null;
          },
        });

        gc.add(model);
      },
      undefined,
      (err) => {
        console.error('[ChengduLandmarksP1] 加载新世纪环球中心 GLB 模型失败:', err);
      }
    );

    colliders.push({ x: globalCenterLm.x, z: globalCenterLm.z, radius: 30.0, height: 25.0, standable: false });
    colliders.push({ x: globalCenterLm.x - 26.0, z: globalCenterLm.z, radius: 22.0, height: 25.0, standable: false });
    colliders.push({ x: globalCenterLm.x + 26.0, z: globalCenterLm.z, radius: 22.0, height: 25.0, standable: false });
  }

  // =========================================================================
  // 5.6 宽窄巷子 · 锦里茶馆 (kuanzhai_jinli) — 加载 Blender 精雕川西院落茶馆 GLB 模型
  // =========================================================================
  const kzLm = byId.get('kuanzhai_jinli');
  const kuanzhaiGlowMats = [];
  if (kzLm) {
    const kz = new THREE.Group();
    kz.name = 'Kuanzhai_Teahouse_Landmark';
    kz.position.set(kzLm.x, 0, kzLm.z);
    group.add(kz);

    const kzOffsetX = 5.5;
    gltfLoader.load(
      '/models/kuanzhai-teahouse.glb',
      (gltf) => {
        const { group: model } = buildOptimizedLandmarkGroup(gltf.scene, {
          name: 'Kuanzhai_Teahouse_GLB',
          rotationY: Math.PI,
          scale: 1.85,
          classifyMaterial: (m) => {
            const mName = m.name || '';
            if (mName.includes('TH_Window_Glow')) {
              return {
                bucket: 'th_window',
                preserveEmissive: true,
                castShadow: false,
                onMaterial: (mat) => {
                  mat.emissiveIntensity = isSunsetMode ? 1.85 : 0.55;
                  kuanzhaiGlowMats.push({ mat, day: 0.55, sunset: 1.85 });
                },
              };
            }
            if (mName.includes('TH_Lantern_Red')) {
              return {
                bucket: 'th_lantern',
                preserveEmissive: true,
                castShadow: false,
                onMaterial: (mat) => {
                  mat.emissiveIntensity = isSunsetMode ? 2.5 : 1.15;
                  kuanzhaiGlowMats.push({ mat, day: 1.15, sunset: 2.5 });
                },
              };
            }
            return null;
          },
        });

        model.position.x += kzOffsetX;
        kz.add(model);
      },
      undefined,
      (err) => {
        console.error('[ChengduLandmarksP1] 加载宽窄巷子·锦里茶馆 GLB 模型失败:', err);
      }
    );

    colliders.push({ x: kzLm.x + kzOffsetX, z: kzLm.z, radius: 10.5, height: 15.5, standable: false });
  }

  // =========================================================================
  // 5.7 大熊猫繁育研究基地 (panda_base) — 加载 Blender 精雕竹笋熊猫塔微缩景观 GLB
  // =========================================================================
  const pandaBaseLm = byId.get('panda_base');
  const pandaBaseGlowMats = [];
  if (pandaBaseLm) {
    const pb = new THREE.Group();
    pb.name = 'Panda_Base_Landmark';
    pb.position.set(pandaBaseLm.x, 0, pandaBaseLm.z);
    group.add(pb);

    gltfLoader.load(
      '/models/panda-base.glb',
      (gltf) => {
        const { group: model } = buildOptimizedLandmarkGroup(gltf.scene, {
          name: 'Panda_Base_GLB',
          scale: 3.4,
          classifyMaterial: (m) => {
            const mName = m.name || '';
            if (mName.includes('Lantern_Glow')) {
              const baseEmissive = m.emissiveIntensity ?? 1.8;
              return {
                bucket: 'pb_lantern',
                preserveEmissive: true,
                castShadow: false,
                onMaterial: (mat) => {
                  pandaBaseGlowMats.push({ mat, day: baseEmissive, sunset: baseEmissive * 2.1 });
                  if (isSunsetMode) {
                    mat.emissiveIntensity = baseEmissive * 2.1;
                  }
                },
              };
            }
            return null;
          },
        });

        pb.add(model);
      },
      undefined,
      (err) => {
        console.error('[ChengduLandmarksP1] 加载大熊猫繁育研究基地 GLB 模型失败:', err);
      }
    );

    colliders.push({ x: pandaBaseLm.x, z: pandaBaseLm.z, radius: 20.5, height: 42.0, standable: false });
  }

  // =========================================================================
  // 5.8 东郊记忆文创园 (eastern_suburb) — 加载 Blender 精雕工业红砖厂房微缩景观 GLB
  // =========================================================================
  const djLm = byId.get('eastern_suburb');
  const dongjiaoGlowMats = [];
  if (djLm) {
    const dj = new THREE.Group();
    dj.name = 'Dongjiao_Jiyi_Landmark';
    dj.position.set(djLm.x, 0, djLm.z);
    group.add(dj);

    gltfLoader.load(
      '/models/dongjiao-jiyi.glb',
      (gltf) => {
        const { group: model } = buildOptimizedLandmarkGroup(gltf.scene, {
          name: 'Dongjiao_Jiyi_GLB',
          scale: 2.2,
          classifyMaterial: (m) => {
            const mName = m.name || '';
            if (mName.includes('DJ_Glass')) {
              return { bucket: 'dj_glass', isGlass: true, castShadow: false, receiveShadow: false };
            }
            if (mName.includes('DJ_Neon') || mName.includes('DJ_Lamp_Glow')) {
              const baseEmissive = m.emissiveIntensity ?? 2.6;
              return {
                bucket: 'dj_glow',
                preserveEmissive: true,
                castShadow: false,
                onMaterial: (mat) => {
                  dongjiaoGlowMats.push({ mat, day: baseEmissive, sunset: baseEmissive * 1.9 });
                  if (isSunsetMode) {
                    mat.emissiveIntensity = baseEmissive * 1.9;
                  }
                },
              };
            }
            return null;
          },
        });

        dj.add(model);
      },
      undefined,
      (err) => {
        console.error('[ChengduLandmarksP1] 加载东郊记忆文创园 GLB 模型失败:', err);
      }
    );

    colliders.push({ x: djLm.x, z: djLm.z, radius: 19.5, height: 30.5, standable: false });
  }

  // =========================================================================
  // 6. 成都银杏飘叶 & 竹林点缀
  // =========================================================================
  const leafCount = 120;
  const leafGeo = new THREE.PlaneGeometry(0.45, 0.38);
  const leafInst = new THREE.InstancedMesh(leafGeo, mats.ginkgoLeaf, leafCount);
  group.add(leafInst);

  const leafSeeds = [];
  const leafZones = [
    [0, 0],
    [28, 26],
    [getRiverCenterX(95), 95],
    [0, 220],
  ];
  for (let i = 0; i < leafCount; i++) {
    const zc = leafZones[i % leafZones.length];
    leafSeeds.push({
      bx: zc[0] + (((i * 73) % 90) - 45),
      bz: zc[1] + (((i * 131) % 90) - 45),
      phase: (i * 0.37) % (Math.PI * 2),
      fallSpeed: 0.9 + (i % 5) * 0.25,
      swayAmp: 1.4 + (i % 4) * 0.5,
      maxH: 14 + (i % 6) * 2.5,
    });
  }

  const bambooClusters = [
    [getRiverCenterX(95) - 24, 0, 86], [getRiverCenterX(95) + 24, 0, 104],
    [-18, 0, -320], [18, 0, -320],
  ];
  const stalks = [];
  for (const [bx, by, bz] of bambooClusters) {
    for (let k = 0; k < 6; k++) {
      const ang = (k / 6) * Math.PI * 2;
      const r = 1.0 + (k % 3) * 0.7;
      stalks.push({
        x: bx + Math.cos(ang) * r,
        y: by,
        z: bz + Math.sin(ang) * r,
        h: 5.2 + (k % 4) * 1.1,
      });
    }
  }
  const stalkGeo = new THREE.CylinderGeometry(0.11, 0.14, 1, 6);
  const bambooCrownGeo = new THREE.DodecahedronGeometry(0.95, 0);
  const stalkInst = new THREE.InstancedMesh(stalkGeo, mats.bambooStalk, stalks.length);
  const bCrownInst = new THREE.InstancedMesh(bambooCrownGeo, mats.bambooLeaf, stalks.length);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < stalks.length; i++) {
    const st = stalks[i];
    dummy.position.set(st.x, st.y + st.h * 0.5, st.z);
    dummy.rotation.set(0, 0, (i % 2 === 0 ? 1 : -1) * 0.04);
    dummy.scale.set(1, st.h, 1);
    dummy.updateMatrix();
    stalkInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(st.x, st.y + st.h + 0.3, st.z);
    dummy.scale.set(1.1, 0.85, 1.1);
    dummy.updateMatrix();
    bCrownInst.setMatrixAt(i, dummy.matrix);
  }
  stalkInst.instanceMatrix.needsUpdate = true;
  bCrownInst.instanceMatrix.needsUpdate = true;
  group.add(stalkInst, bCrownInst);

  // =========================================================================
  // 7. 动画更新与昼夜灯光联动
  // =========================================================================
  const leafDummy = new THREE.Object3D();

  function update(dt) {
    elapsed += dt;

    taikooLedTimer += dt;
    if (taikooLedTimer >= 0.08) {
      taikooLedTimer = 0;
      drawTaikooLED(elapsed, isSunsetMode);
    }

    if (jiaoziCanopyMats.length > 0) {
      const base = isSunsetMode ? 0.55 : 0.14;
      const pulse = Math.sin(elapsed * 2.2) * (isSunsetMode ? 0.18 : 0.05);
      for (const m of jiaoziCanopyMats) {
        m.emissiveIntensity = base + pulse;
      }
    }

    if (towerBeaconMesh) {
      const blinkOn = Math.sin(elapsed * 4.2) > 0;
      mats.beaconRed.emissiveIntensity = blinkOn ? 3.2 : 0.25;
    }

    for (let i = 0; i < leafCount; i++) {
      const ls = leafSeeds[i];
      const y = ls.maxH - ((elapsed * ls.fallSpeed + ls.phase * 2.5) % ls.maxH);
      const swayX = Math.sin(elapsed * 1.4 + ls.phase) * ls.swayAmp;
      const swayZ = Math.cos(elapsed * 1.1 + ls.phase) * ls.swayAmp;
      leafDummy.position.set(ls.bx + swayX, Math.max(0.2, y), ls.bz + swayZ);
      leafDummy.rotation.set(elapsed * 1.8 + ls.phase, elapsed * 1.2, Math.sin(elapsed + ls.phase));
      leafDummy.scale.setScalar(1);
      leafDummy.updateMatrix();
      leafInst.setMatrixAt(i, leafDummy.matrix);
    }
    leafInst.instanceMatrix.needsUpdate = true;
  }

  function setTimeOfDay(mode) {
    isSunsetMode = mode === 'sunset';
    for (const item of ifsGlowMats) {
      item.mat.emissiveIntensity = isSunsetMode ? item.base * 1.65 : item.base;
    }
    for (const item of taikooGlowMats) {
      item.mat.emissiveIntensity = isSunsetMode ? item.base * 1.75 : item.base;
    }
    for (const item of twinGlowMats) {
      item.mat.emissiveIntensity = isSunsetMode ? item.base * 1.9 : item.base;
    }
    for (const item of tower339GlowMats) {
      item.mat.emissiveIntensity = isSunsetMode ? item.base * 1.85 : item.base;
    }
    for (const item of globalCenterGlowMats) {
      item.mat.emissiveIntensity = isSunsetMode ? item.sunset : item.day;
    }
    for (const item of kuanzhaiGlowMats) {
      item.mat.emissiveIntensity = isSunsetMode ? item.sunset : item.day;
    }
    for (const item of pandaBaseGlowMats) {
      item.mat.emissiveIntensity = isSunsetMode ? item.sunset : item.day;
    }
    for (const item of dongjiaoGlowMats) {
      item.mat.emissiveIntensity = isSunsetMode ? item.sunset : item.day;
    }
    for (const m of jiaoziCanopyMats) {
      m.emissiveIntensity = isSunsetMode ? 0.55 : 0.14;
    }
    if (taikooLedMat) {
      taikooLedMat.emissiveIntensity = isSunsetMode ? 1.85 : 1.15;
    }
    drawTaikooLED(elapsed, isSunsetMode);
    mats.latticeWall.emissiveIntensity = isSunsetMode ? 0.95 : 0.15;
    mats.lanternGlow.emissiveIntensity = isSunsetMode ? 2.6 : 1.05;
    mats.bridgeGoldReflect.opacity = isSunsetMode ? 0.45 : 0.18;
  }

  return { group, update, setTimeOfDay };
}
