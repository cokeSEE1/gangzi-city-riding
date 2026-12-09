import * as THREE from 'three';

/**
 * 成都五大片区程序化建筑原型与高清 PBR 材质工厂（方案 A）
 * - 为中区(春熙路)、南区(金融城)、西区(宽窄老城)、东区(东郊记忆)、北区(熊猫竹海)
 *   分别提供高精 512×512 程序化立面漫反射 + 黄昏自发光窗户贴图，以及专属屋顶/裙楼几何原型
 * - 全城继续采用按 Chunk 分组的 InstancedMesh 合批渲染，画质跃升的同时保持 Mac 60 FPS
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
 * 生成“漫反射 + 黄昏夜灯自发光”成对高清 512×512 建筑立面贴图
 */
function createFacadePair(style) {
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = 512;
  diffCanvas.height = 512;
  const dctx = diffCanvas.getContext('2d');

  const emCanvas = document.createElement('canvas');
  emCanvas.width = 512;
  emCanvas.height = 512;
  const ectx = emCanvas.getContext('2d');
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, 512, 512);

  if (style === 'south') {
    // 金融城摩天写字楼：细密银蓝玻璃幕墙 + 金属竖梃 + 随机暖白/冰蓝办公室夜灯
    dctx.fillStyle = '#243b53';
    dctx.fillRect(0, 0, 512, 512);

    const cols = 8;
    const rows = 12;
    const cw = 512 / cols;
    const ch = 512 / rows;
    for (let r = 0; r < rows; r++) {
      // 金属层间铝板腰线
      dctx.fillStyle = '#3c5a78';
      dctx.fillRect(0, r * ch, 512, 7);
      for (let c = 0; c < cols; c++) {
        const hash = (r * 31 + c * 17 + r * c * 7) % 19;
        const gx = c * cw + 4;
        const gy = r * ch + 9;
        const gw = cw - 8;
        const gh = ch - 13;

        const grad = dctx.createLinearGradient(gx, gy, gx, gy + gh);
        grad.addColorStop(0, hash % 3 === 0 ? '#7fb3d5' : '#5d93b8');
        grad.addColorStop(1, '#31587a');
        dctx.fillStyle = grad;
        dctx.fillRect(gx, gy, gw, gh);

        // 玻璃斜向高光反射
        dctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
        dctx.fillRect(gx, gy, gw, 5);

        // 随机亮灯办公室（黄昏/夜间自动点亮）
        if (hash < 7) {
          ectx.fillStyle = hash % 2 === 0 ? '#ffe599' : '#bae6fd';
          ectx.fillRect(gx + 2, gy + 2, gw - 4, gh - 4);
        }
      }
    }
    // 细竖向不锈钢压条
    dctx.fillStyle = '#9fb3c8';
    for (let c = 0; c <= cols; c++) {
      dctx.fillRect(c * cw - 1, 0, 2, 512);
    }
  } else if (style === 'west') {
    // 宽窄巷子川西民居：米白粉墙 + 深褐木柱 + 传统花格木窗 + 暖黄室内灯光
    dctx.fillStyle = '#eee6d8';
    dctx.fillRect(0, 0, 512, 512);

    // 墙面柔和灰泥质感
    for (let i = 0; i < 600; i++) {
      dctx.fillStyle = i % 2 === 0 ? 'rgba(180,168,148,0.16)' : 'rgba(255,252,245,0.20)';
      dctx.fillRect((i * 83) % 512, (i * 127) % 512, 16, 8);
    }

    // 底部青石勒脚
    dctx.fillStyle = '#8b8a84';
    dctx.fillRect(0, 442, 512, 70);
    dctx.fillStyle = '#6f6e68';
    dctx.fillRect(0, 440, 512, 5);

    // 深木色承重立柱与横梁
    dctx.fillStyle = '#5c3a28';
    for (const x of [0, 166, 336, 496]) dctx.fillRect(x, 0, 16, 512);
    for (const y of [0, 224, 434]) dctx.fillRect(0, y, 512, 14);

    // 二层与一层川西木格花窗
    const winBoxes = [
      [34, 48, 114, 138], [200, 48, 114, 138], [368, 48, 114, 138],
      [34, 268, 114, 140], [200, 268, 114, 140], [368, 268, 114, 140],
    ];
    winBoxes.forEach(([wx, wy, ww, wh], idx) => {
      dctx.fillStyle = '#4a2c1d';
      dctx.fillRect(wx - 6, wy - 6, ww + 12, wh + 12);
      dctx.fillStyle = '#3b4d59';
      dctx.fillRect(wx, wy, ww, wh);
      // 十字花格窗棂
      dctx.strokeStyle = '#7c4d35';
      dctx.lineWidth = 5;
      dctx.strokeRect(wx + 6, wy + 6, ww - 12, wh - 12);
      dctx.beginPath();
      dctx.moveTo(wx + ww * 0.5, wy); dctx.lineTo(wx + ww * 0.5, wy + wh);
      dctx.moveTo(wx, wy + wh * 0.5); dctx.lineTo(wx + ww, wy + wh * 0.5);
      dctx.stroke();

      if (idx % 2 === 0 || idx === 4) {
        ectx.fillStyle = '#ffb84d';
        ectx.fillRect(wx + 8, wy + 8, ww - 16, wh - 16);
      }
    });
  } else if (style === 'east') {
    // 东郊记忆红砖文创厂房：错缝红砖墙 + 黑钢工业大格子窗
    dctx.fillStyle = '#a85243';
    dctx.fillRect(0, 0, 512, 512);

    const bh = 16;
    const bw = 42;
    for (let r = 0; r < 512 / bh; r++) {
      const off = (r % 2) * (bw * 0.5);
      for (let c = -1; c < 512 / bw + 1; c++) {
        const shade = ((r * 13 + c * 7) % 5) * 6;
        dctx.fillStyle = `rgb(${164 + shade}, ${78 + shade * 0.5}, ${64 + shade * 0.4})`;
        dctx.fillRect(c * bw + off + 1, r * bh + 1, bw - 2, bh - 2);
      }
    }

    // 工业黑钢框架大窗（3×2）
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < 3; c++) {
        const wx = 26 + c * 164;
        const wy = 34 + r * 244;
        const ww = 128;
        const wh = 176;
        dctx.fillStyle = '#1f2937';
        dctx.fillRect(wx - 7, wy - 7, ww + 14, wh + 14);
        dctx.fillStyle = '#475f73';
        dctx.fillRect(wx, wy, ww, wh);
        // 工业铁窗细格
        dctx.fillStyle = '#1f2937';
        for (let i = 1; i < 3; i++) dctx.fillRect(wx + (ww / 3) * i - 2, wy, 4, wh);
        for (let j = 1; j < 4; j++) dctx.fillRect(wx, wy + (wh / 4) * j - 2, ww, 4);

        if ((r + c) % 2 === 0) {
          ectx.fillStyle = '#ffd166';
          ectx.fillRect(wx + 4, wy + 4, ww - 8, wh - 8);
        }
      }
    }
  } else if (style === 'north') {
    // 北区熊猫基地竹木生态屋：原木立板 + 柔和米白抹灰 + 宽大观景窗
    dctx.fillStyle = '#e8dec8';
    dctx.fillRect(0, 0, 512, 512);
    // 竖向原木格栅
    for (let x = 0; x < 512; x += 24) {
      dctx.fillStyle = x % 48 === 0 ? '#a87c4f' : '#bc8f5e';
      dctx.fillRect(x, 0, 10, 512);
    }
    // 观景大玻璃窗
    for (const [wx, wy, ww, wh] of [[42, 76, 180, 160], [290, 76, 180, 160], [42, 286, 428, 160]]) {
      dctx.fillStyle = '#6b4c32';
      dctx.fillRect(wx - 8, wy - 8, ww + 16, wh + 16);
      dctx.fillStyle = '#6495a8';
      dctx.fillRect(wx, wy, ww, wh);
      ectx.fillStyle = '#ffe082';
      ectx.fillRect(wx + 6, wy + 6, ww - 12, wh - 12);
    }
  } else {
    // 中区春熙路现代商厦：暖米石材框架 + 大落地商铺玻璃 + 香槟金饰条
    dctx.fillStyle = '#ece3d3';
    dctx.fillRect(0, 0, 512, 512);

    const cols = 4;
    const rows = 6;
    const cw = 512 / cols;
    const ch = 512 / rows;
    for (let r = 0; r < rows; r++) {
      // 香槟金层间饰条
      dctx.fillStyle = '#d4b483';
      dctx.fillRect(0, r * ch, 512, 6);
      for (let c = 0; c < cols; c++) {
        const wx = c * cw + 12;
        const wy = r * ch + 14;
        const ww = cw - 24;
        const wh = ch - 22;

        dctx.fillStyle = '#334155';
        dctx.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);

        const grad = dctx.createLinearGradient(wx, wy, wx, wy + wh);
        grad.addColorStop(0, '#78a2be');
        grad.addColorStop(1, '#486b85');
        dctx.fillStyle = grad;
        dctx.fillRect(wx, wy, ww, wh);
        // 窗帘/玻璃反光细节
        dctx.fillStyle = 'rgba(255,255,255,0.22)';
        dctx.fillRect(wx, wy, ww, 6);

        const hash = (r * 19 + c * 11) % 7;
        if (hash < 4) {
          ectx.fillStyle = hash % 2 === 0 ? '#ffd88a' : '#fff3c4';
          ectx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
        }
      }
    }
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

/**
 * 构建川西青瓦人字坡屋顶（单位尺寸 1×1×1，可任意按 w, h, d 缩放）
 */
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

/**
 * 构建东郊记忆锯齿形工业厂房屋顶（双锯齿，单位尺寸 1×1×1）
 */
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
  // 5 大片区高精立面材质
  const facadeStyles = ['center', 'south', 'west', 'east', 'north'];
  const facadeMaterials = {};
  for (const st of facadeStyles) {
    const { map, emissiveMap } = createFacadePair(st);
    facadeMaterials[st] = new THREE.MeshStandardMaterial({
      map,
      emissive: 0xffffff,
      emissiveMap,
      emissiveIntensity: 0.0,
      roughness: st === 'south' ? 0.32 : st === 'center' ? 0.56 : 0.78,
      metalness: st === 'south' ? 0.42 : st === 'center' ? 0.16 : 0.05,
    });
  }

  // 青瓦屋顶纹理
  const tileTex = createCanvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#303945';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#1f2630';
    ctx.lineWidth = 3;
    for (let x = 0; x < w; x += 16) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
    ctx.lineWidth = 2;
    for (let y = 0; y < h; y += 24) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
  }, 3, 3);

  const roofMaterials = {
    center: new THREE.MeshStandardMaterial({ color: 0xd9cbb5, roughness: 0.72, metalness: 0.12 }),
    south: new THREE.MeshStandardMaterial({
      color: 0xcbe4f9,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.12,
      roughness: 0.25,
      metalness: 0.55,
    }),
    west: new THREE.MeshStandardMaterial({ map: tileTex, roughness: 0.78, metalness: 0.08 }),
    east: new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.74, metalness: 0.28 }),
    north: new THREE.MeshStandardMaterial({ color: 0x7c5c3e, roughness: 0.82 }),
  };

  // 底层商业裙楼/台基材质（暖色透明橱窗感）
  const podiumTex = createCanvasTex(256, 128, (ctx, w, h) => {
    ctx.fillStyle = '#d6cab6';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#3a556a';
    for (let x = 14; x < w; x += 64) {
      ctx.fillRect(x, 22, 46, 92);
      ctx.fillStyle = '#c49a5c';
      ctx.fillRect(x - 4, 14, 54, 10);
      ctx.fillStyle = '#3a556a';
    }
  }, 2, 1);

  const podiumEmissiveTex = createCanvasTex(256, 128, (ctx, w, h) => {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ffcf70';
    for (let x = 18; x < w; x += 64) {
      ctx.fillRect(x, 26, 38, 84);
    }
  }, 2, 1);

  const podiumMat = new THREE.MeshStandardMaterial({
    map: podiumTex,
    emissive: 0xffffff,
    emissiveMap: podiumEmissiveTex,
    emissiveIntensity: 0.08,
    roughness: 0.55,
    metalness: 0.15,
  });

  // 共享几何体
  const geometries = {
    box: new THREE.BoxGeometry(1, 1, 1),
    pitchedRoof: createPitchedRoofGeometry(),
    sawtoothRoof: createSawtoothRoofGeometry(),
  };

  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();

  // 轻微色调变化（保持每片区建筑自然层次，不破坏高清立面纹理）
  const tintByDistrict = {
    center: [0xffffff, 0xfdf6ec, 0xf5efe6, 0xfaf3e8],
    south: [0xffffff, 0xe8f4ff, 0xdceeff, 0xf2f8ff],
    west: [0xffffff, 0xf7f1e6, 0xeee8dc, 0xfaf6ee],
    east: [0xffffff, 0xf5e2dc, 0xecd8d0, 0xfaeae4],
    north: [0xffffff, 0xf0f7ec, 0xe8f3e4, 0xf7faf4],
  };

  /**
   * 将某个 Chunk 内的建筑列表按片区类型合批生成 3 层精细建筑（裙楼 + 立面主体 + 专属屋顶/退台）
   */
  function populateChunkBuildings(chunkGroup, buildings, colliders) {
    if (!buildings || buildings.length === 0) return;

    const byDist = new Map();
    for (const b of buildings) {
      let arr = byDist.get(b.distId);
      if (!arr) {
        arr = [];
        byDist.set(b.distId, arr);
      }
      arr.push(b);
    }

    // 所有需要裙楼基座的中/南/东区建筑合并成一个裙楼 InstancedMesh（1 Draw Call）
    const podiumList = buildings.filter((b) => b.distId === 'center' || b.distId === 'south' || b.distId === 'east');
    if (podiumList.length > 0) {
      const podInst = new THREE.InstancedMesh(geometries.box, podiumMat, podiumList.length);
      podInst.castShadow = true;
      podInst.receiveShadow = true;
      for (let i = 0; i < podiumList.length; i++) {
        const b = podiumList[i];
        const ph = b.distId === 'south' ? 4.4 : 3.6;
        dummy.position.set(b.x, ph * 0.5, b.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(b.w + 1.2, ph, b.d + 1.2);
        dummy.updateMatrix();
        podInst.setMatrixAt(i, dummy.matrix);
      }
      podInst.instanceMatrix.needsUpdate = true;
      chunkGroup.add(podInst);
    }

    for (const [distId, list] of byDist.entries()) {
      const bodyMat = facadeMaterials[distId] || facadeMaterials.center;
      const roofMat = roofMaterials[distId] || roofMaterials.center;
      const tints = tintByDistrict[distId] || tintByDistrict.center;

      // 1) 主体立面 InstancedMesh
      const bodyInst = new THREE.InstancedMesh(geometries.box, bodyMat, list.length);
      bodyInst.castShadow = true;
      bodyInst.receiveShadow = true;

      // 2) 专属屋顶 / 退台塔冠 InstancedMesh
      const roofGeo =
        distId === 'west' || distId === 'north'
          ? geometries.pitchedRoof
          : distId === 'east'
            ? geometries.sawtoothRoof
            : geometries.box;
      const roofInst = new THREE.InstancedMesh(roofGeo, roofMat, list.length);
      roofInst.castShadow = true;

      for (let i = 0; i < list.length; i++) {
        const b = list[i];
        const rotY = b.rotY || 0;

        // 建筑主体
        dummy.position.set(b.x, b.h * 0.5, b.z);
        dummy.rotation.set(0, rotY, 0);
        dummy.scale.set(b.w, b.h, b.d);
        dummy.updateMatrix();
        bodyInst.setMatrixAt(i, dummy.matrix);

        tmpColor.setHex(tints[i % tints.length]);
        bodyInst.setColorAt(i, tmpColor);

        // 片区专属屋顶或退台塔冠
        if (distId === 'west' || distId === 'north') {
          const roofH = distId === 'west' ? 2.8 + (i % 3) * 0.5 : 2.2;
          dummy.position.set(b.x, b.h, b.z);
          dummy.rotation.set(0, rotY, 0);
          dummy.scale.set(b.w, roofH, b.d);
          dummy.updateMatrix();
          roofInst.setMatrixAt(i, dummy.matrix);
        } else if (distId === 'east') {
          dummy.position.set(b.x, b.h, b.z);
          dummy.rotation.set(0, rotY, 0);
          dummy.scale.set(b.w, 2.6, b.d);
          dummy.updateMatrix();
          roofInst.setMatrixAt(i, dummy.matrix);
        } else if (distId === 'south') {
          // 金融城摩天楼退台收分上层 + 发光玻璃塔冠
          const crownH = Math.max(4.5, b.h * 0.22);
          dummy.position.set(b.x, b.h + crownH * 0.5, b.z);
          dummy.rotation.set(0, rotY, 0);
          dummy.scale.set(b.w * 0.72, crownH, b.d * 0.72);
          dummy.updateMatrix();
          roofInst.setMatrixAt(i, dummy.matrix);
        } else {
          // 春熙路商厦女儿墙与屋顶采光阁楼
          const pentH = 2.0 + (i % 2) * 0.8;
          dummy.position.set(b.x, b.h + pentH * 0.5, b.z);
          dummy.rotation.set(0, rotY, 0);
          dummy.scale.set(b.w * 0.68, pentH, b.d * 0.68);
          dummy.updateMatrix();
          roofInst.setMatrixAt(i, dummy.matrix);
        }

        colliders.push({
          x: b.x,
          z: b.z,
          radius: Math.max(b.w, b.d) * 0.55,
          height: b.h + 2,
          standable: false,
        });
      }

      bodyInst.instanceMatrix.needsUpdate = true;
      if (bodyInst.instanceColor) bodyInst.instanceColor.needsUpdate = true;
      roofInst.instanceMatrix.needsUpdate = true;

      chunkGroup.add(bodyInst, roofInst);
    }
  }

  function setTimeOfDay(mode) {
    const isSunset = mode === 'sunset';
    for (const st of facadeStyles) {
      facadeMaterials[st].emissiveIntensity = isSunset ? (st === 'south' ? 1.35 : 1.1) : 0.0;
    }
    podiumMat.emissiveIntensity = isSunset ? 1.15 : 0.08;
    roofMaterials.south.emissiveIntensity = isSunset ? 0.85 : 0.12;
  }

  return { populateChunkBuildings, setTimeOfDay };
}
