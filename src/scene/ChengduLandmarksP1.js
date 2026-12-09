import * as THREE from 'three';
import { getRiverCenterX } from '../world/ChengduLayout.js';

/**
 * 成都首批 5 大高辨识度精雕地标 + 银杏飘叶与竹林氛围（方案 A 建筑质感升级版）
 * 1. IFS 爬墙大熊猫：香槟金幕墙细格纹理 + 底层挑高退台大堂与玻璃雨棚 + 玻璃护栏屋顶竹园 + 精雕爬墙熊猫
 * 2. 金融城天府双塔：退台收分塔冠 + 东西向高精玻璃幕墙昼夜亮灯 + 南北刚子像素猫 LED 灯光秀 + 首层柱廊
 * 3. 交子之环：双层流线橙红环桥 + 透明玻璃护栏 + 36片莲瓣雕塑 + 呼吸灯环 + 东西广场人行梯道
 * 4. 安顺廊桥·九眼桥：三孔石拱桥墩 + 雕花木格廊墙 + 曲线飞檐翘角重檐青瓦屋顶 + 双排暖光灯笼与河面倒影
 * 5. 天府熊猫塔 339：八肋收分混凝土塔身 + 玻璃观光电梯核 + 斜撑钢桁架 + 高精全景玻璃观光碟 + 航空警示灯
 */

export const PHASE3_LANDMARK_IDS = new Set([
  'ifs_panda',
  'twin_towers',
  'jiaozi_ring',
  'anshun_bridge',
  'panda_tower_339',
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
  // 截面在 YZ 平面绘制，然后沿 X 拉伸
  shape.moveTo(-halfZ, 0.25); // 左侧翘角檐口
  shape.quadraticCurveTo(-halfZ * 0.52, height * 0.22, 0, height); // 优美下凹屋面曲线
  shape.quadraticCurveTo(halfZ * 0.52, height * 0.22, halfZ, 0.25); // 右侧屋面曲线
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

  // 高精地标专属程序化 PBR 贴图
  const ifsCurtainTex = makeCanvasTex(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#e8dfd0';
    ctx.fillRect(0, 0, w, h);
    const cols = 6;
    const rows = 6;
    const cw = w / cols;
    const ch = h / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const gx = c * cw + 6;
        const gy = r * ch + 8;
        const gw = cw - 12;
        const gh = ch - 14;
        const grad = ctx.createLinearGradient(gx, gy, gx, gy + gh);
        grad.addColorStop(0, '#78a5c2');
        grad.addColorStop(1, '#3f6a87');
        ctx.fillStyle = grad;
        ctx.fillRect(gx, gy, gw, gh);
        ctx.strokeStyle = '#d4a756';
        ctx.lineWidth = 3;
        ctx.strokeRect(gx, gy, gw, gh);
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        ctx.fillRect(gx + 2, gy + 2, gw - 4, 6);
      }
    }
  }, 2, 2);

  const ifsCurtainEmissive = makeCanvasTex(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);
    const cols = 6;
    const rows = 6;
    const cw = w / cols;
    const ch = h / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if ((r * 7 + c * 5) % 3 !== 0) {
          ctx.fillStyle = (r + c) % 2 === 0 ? '#ffe4a3' : '#ffd27d';
          ctx.fillRect(c * cw + 10, r * ch + 12, cw - 20, ch - 22);
        }
      }
    }
  }, 2, 2);

  const twinSideTex = makeCanvasTex(256, 512, (ctx, w, h) => {
    ctx.fillStyle = '#1e354d';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 20) {
      ctx.fillStyle = '#385b7c';
      ctx.fillRect(0, y, w, 4);
      for (let x = 0; x < w; x += 32) {
        ctx.fillStyle = ((x + y) % 64 === 0) ? '#5584a8' : '#3a668a';
        ctx.fillRect(x + 3, y + 5, 26, 13);
      }
    }
    ctx.fillStyle = '#cbd5e1';
    for (let x = 0; x <= w; x += 32) ctx.fillRect(x, 0, 2, h);
  }, 1, 2);

  const twinSideEmissive = makeCanvasTex(256, 512, (ctx, w, h) => {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 20) {
      for (let x = 0; x < w; x += 32) {
        if (((x * 3 + y * 7) % 11) < 5) {
          ctx.fillStyle = (y % 40 === 0) ? '#fde68a' : '#bae6fd';
          ctx.fillRect(x + 5, y + 6, 22, 11);
        }
      }
    }
  }, 1, 2);

  const latticeWallTex = makeCanvasTex(512, 256, (ctx, w, h) => {
    ctx.fillStyle = '#8f2222';
    ctx.fillRect(0, 0, w, h);
    // 雕花木格窗棂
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
    // 底部深红木裙板
    ctx.fillStyle = '#5e1414';
    ctx.fillRect(0, 196, w, 60);
    ctx.fillStyle = '#d8a84e';
    ctx.fillRect(0, 192, w, 6);
  }, 3, 1);

  const saucerGlassTex = makeCanvasTex(512, 128, (ctx, w, h) => {
    ctx.fillStyle = '#1e3a5f';
    ctx.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 24) {
      ctx.fillStyle = '#7dd3fc';
      ctx.fillRect(x + 3, 14, 18, h - 28);
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(x + 3, 14, 18, 12);
    }
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(0, 0, w, 12);
    ctx.fillRect(0, h - 12, w, 12);
  }, 4, 1);

  const mats = {
    limestone: new THREE.MeshStandardMaterial({ color: 0xf4eee2, roughness: 0.68, metalness: 0.06 }),
    goldMetal: new THREE.MeshStandardMaterial({ color: 0xd8a84e, roughness: 0.30, metalness: 0.70 }),
    ifsGlass: new THREE.MeshStandardMaterial({
      map: ifsCurtainTex,
      emissive: 0xffffff,
      emissiveMap: ifsCurtainEmissive,
      emissiveIntensity: 0.08,
      roughness: 0.22,
      metalness: 0.42,
    }),
    clearGlass: new THREE.MeshStandardMaterial({
      color: 0xbae6fd,
      roughness: 0.12,
      metalness: 0.25,
      transparent: true,
      opacity: 0.42,
    }),
    pandaWhite: new THREE.MeshStandardMaterial({ color: 0xfafbfc, roughness: 0.76 }),
    pandaBlack: new THREE.MeshStandardMaterial({ color: 0x161a20, roughness: 0.70 }),
    pandaPink: new THREE.MeshStandardMaterial({ color: 0xf4a5b8, roughness: 0.65 }),
    towerGlass: new THREE.MeshStandardMaterial({
      map: twinSideTex,
      emissive: 0xffffff,
      emissiveMap: twinSideEmissive,
      emissiveIntensity: 0.12,
      roughness: 0.22,
      metalness: 0.55,
    }),
    towerCrown: new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.22,
      roughness: 0.30,
      metalness: 0.55,
    }),
    jiaoziOrange: new THREE.MeshStandardMaterial({
      color: 0xf95b2a,
      emissive: 0xd93814,
      emissiveIntensity: 0.25,
      roughness: 0.34,
      metalness: 0.22,
    }),
    jiaoziGlow: new THREE.MeshStandardMaterial({
      color: 0xffd699,
      emissive: 0xff9436,
      emissiveIntensity: 0.9,
      roughness: 0.2,
    }),
    whiteSteel: new THREE.MeshStandardMaterial({ color: 0xeff3f7, roughness: 0.40, metalness: 0.38 }),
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
    tower339Body: new THREE.MeshStandardMaterial({ color: 0xedf2f7, roughness: 0.42, metalness: 0.26 }),
    tower339Cyan: new THREE.MeshStandardMaterial({
      map: saucerGlassTex,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.45,
      roughness: 0.18,
      metalness: 0.35,
    }),
    tower339Red: new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.45 }),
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

  // =========================================================================
  // 1. IFS 爬墙大熊猫 (ifs_panda)
  // =========================================================================
  const ifsLm = byId.get('ifs_panda');
  let pandaHeadGroup = null;
  if (ifsLm) {
    const ifs = new THREE.Group();
    ifs.position.set(ifsLm.x, 0, ifsLm.z);
    group.add(ifs);

    // 阶梯石材商业广场基座
    const plaza = new THREE.Mesh(new THREE.BoxGeometry(32, 0.32, 28), mats.limestone);
    plaza.position.y = 0.16;
    plaza.receiveShadow = true;
    ifs.add(plaza);

    // 底层挑高商业玻璃裙楼（大堂雨棚 + 香槟金柱廊）
    const groundCore = new THREE.Mesh(new THREE.BoxGeometry(22.5, 6.2, 18.8), mats.ifsGlass);
    groundCore.position.y = 3.2;
    groundCore.castShadow = true;
    ifs.add(groundCore);

    // 面向天府大道的主入口悬挑玻璃雨棚
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.35, 12.6), mats.goldMetal);
    canopy.position.set(-13.1, 5.2, 0);
    canopy.castShadow = true;
    ifs.add(canopy);
    for (const cz of [-5.2, 5.2]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 5.2, 8), mats.goldMetal);
      col.position.set(-14.6, 2.6, cz);
      ifs.add(col);
    }

    // 上部高精香槟金幕墙主体 + 四角石材转角柱
    const mainBody = new THREE.Mesh(new THREE.BoxGeometry(23.2, 18.2, 19.4), mats.ifsGlass);
    mainBody.position.y = 15.3;
    mainBody.castShadow = true;
    mainBody.receiveShadow = true;
    ifs.add(mainBody);

    for (const [cx, cz] of [[-11.6, -9.7], [11.6, -9.7], [-11.6, 9.7], [11.6, 9.7]]) {
      const cornerPier = new THREE.Mesh(new THREE.BoxGeometry(1.8, 24.4, 1.8), mats.limestone);
      cornerPier.position.set(cx, 12.2, cz);
      ifs.add(cornerPier);
    }

    // 香槟金水平腰线与屋顶透明玻璃护栏
    for (const ly of [6.3, 12.4, 18.4, 24.3]) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(24.0, 0.45, 20.2), mats.goldMetal);
      band.position.y = ly;
      ifs.add(band);
    }
    const roofRail = new THREE.Mesh(new THREE.BoxGeometry(22.6, 1.25, 18.8), mats.clearGlass);
    roofRail.position.y = 25.1;
    ifs.add(roofRail);

    // 屋顶雕塑花园草坪
    const roofGarden = new THREE.Mesh(
      new THREE.BoxGeometry(20.6, 0.35, 16.8),
      new THREE.MeshStandardMaterial({ color: 0x76bf69, roughness: 0.88 })
    );
    roofGarden.position.y = 24.45;
    ifs.add(roofGarden);

    // IFS 门头立体发光招牌
    const ifsSignTex = makeCanvasTex(512, 144, (ctx, w, h) => {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 6;
      ctx.strokeRect(5, 5, w - 10, h - 10);
      ctx.fillStyle = '#fde68a';
      ctx.font = 'bold 54px "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('IFS · 成都国际金融中心', w / 2, h * 0.43);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '600 24px "PingFang SC", sans-serif';
      ctx.fillText('I AM HERE · 爬墙大熊猫打卡点', w / 2, h * 0.79);
    });
    const ifsSign = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 3.0, 12.2),
      new THREE.MeshStandardMaterial({ map: ifsSignTex, emissive: 0xffffff, emissiveMap: ifsSignTex, emissiveIntensity: 0.32 })
    );
    ifsSign.position.set(-14.9, 6.9, 0);
    ifs.add(ifsSign);

    // 精雕巨型爬墙大熊猫（挂在 -X 面向天府大道的幕墙上，前爪紧扒屋顶！）
    const panda = new THREE.Group();
    panda.position.set(-12.6, 17.6, 0);
    ifs.add(panda);

    const torso = new THREE.Mesh(new THREE.SphereGeometry(3.6, 20, 16), mats.pandaWhite);
    torso.scale.set(0.88, 1.28, 0.98);
    torso.rotation.z = -0.14;
    torso.castShadow = true;
    panda.add(torso);

    const shoulderBand = new THREE.Mesh(new THREE.TorusGeometry(2.9, 0.88, 12, 24), mats.pandaBlack);
    shoulderBand.position.set(0.2, 2.25, 0);
    shoulderBand.rotation.x = Math.PI / 2;
    shoulderBand.rotation.y = 0.15;
    panda.add(shoulderBand);

    for (const sz of [-2.45, 2.45]) {
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.84, 3.1, 8, 12), mats.pandaBlack);
      arm.position.set(1.15, 4.65, sz);
      arm.rotation.z = -0.58;
      arm.castShadow = true;
      panda.add(arm);

      const paw = new THREE.Mesh(new THREE.SphereGeometry(0.98, 12, 10), mats.pandaBlack);
      paw.position.set(2.35, 6.45, sz * 0.92);
      paw.scale.set(1.22, 0.65, 1.0);
      panda.add(paw);
    }

    for (const sz of [-2.05, 2.05]) {
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.98, 2.25, 8, 12), mats.pandaBlack);
      leg.position.set(0.15, -3.55, sz);
      leg.rotation.z = 0.24;
      leg.castShadow = true;
      panda.add(leg);

      const foot = new THREE.Mesh(new THREE.SphereGeometry(1.08, 12, 10), mats.pandaBlack);
      foot.position.set(0.95, -4.85, sz);
      foot.scale.set(1.18, 0.75, 0.95);
      panda.add(foot);
    }

    const tail = new THREE.Mesh(new THREE.SphereGeometry(0.78, 12, 10), mats.pandaBlack);
    tail.position.set(-2.95, -2.1, 0);
    panda.add(tail);

    pandaHeadGroup = new THREE.Group();
    pandaHeadGroup.position.set(0.75, 5.5, 0);
    panda.add(pandaHeadGroup);

    const head = new THREE.Mesh(new THREE.SphereGeometry(2.6, 20, 16), mats.pandaWhite);
    head.scale.set(1.05, 0.96, 1.08);
    head.castShadow = true;
    pandaHeadGroup.add(head);

    // 立体微凸嘴吻
    const muzzle = new THREE.Mesh(new THREE.SphereGeometry(1.15, 12, 10), mats.pandaWhite);
    muzzle.position.set(-2.05, -0.45, 0);
    muzzle.scale.set(0.75, 0.72, 1.05);
    pandaHeadGroup.add(muzzle);

    for (const sz of [-1.88, 1.88]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.88, 12, 10), mats.pandaBlack);
      ear.position.set(-0.2, 2.2, sz);
      pandaHeadGroup.add(ear);
    }

    for (const sz of [-0.96, 0.96]) {
      const patch = new THREE.Mesh(new THREE.SphereGeometry(0.68, 12, 10), mats.pandaBlack);
      patch.position.set(-2.18, 0.35, sz);
      patch.scale.set(0.45, 1.15, 0.85);
      pandaHeadGroup.add(patch);

      const glint = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 6), mats.pandaWhite);
      glint.position.set(-2.48, 0.52, sz * 0.96);
      pandaHeadGroup.add(glint);
    }

    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 8), mats.pandaBlack);
    nose.position.set(-2.82, -0.35, 0);
    nose.scale.set(0.6, 0.55, 1.15);
    pandaHeadGroup.add(nose);

    for (const sz of [-1.62, 1.62]) {
      const blush = new THREE.Mesh(new THREE.SphereGeometry(0.4, 8, 6), mats.pandaPink);
      blush.position.set(-2.12, -0.48, sz);
      blush.scale.set(0.35, 0.7, 1.0);
      pandaHeadGroup.add(blush);
    }

    colliders.push({ x: ifsLm.x, z: ifsLm.z, radius: 14.2, height: 25.5, standable: false });
  }

  // =========================================================================
  // 2. 金融城天府双塔 + 刚子像素猫 LED 灯光秀 (twin_towers)
  // =========================================================================
  const twinLm = byId.get('twin_towers');
  let ledCanvas = null;
  let ledCtx = null;
  let ledTex = null;
  let ledScreenMat = null;
  let ledTimer = 0;

  function drawTwinTowerLED(timeSec, isSunset) {
    if (!ledCtx || !ledCanvas) return;
    const ctx = ledCtx;
    const w = ledCanvas.width;
    const h = ledCanvas.height;

    const grad = ctx.createLinearGradient(0, 0, 0, h);
    const shift = Math.sin(timeSec * 0.7) * 0.12;
    grad.addColorStop(0, isSunset ? '#1e1b4b' : '#0f294a');
    grad.addColorStop(Math.max(0.1, 0.45 + shift), isSunset ? '#9d174d' : '#1d4ed8');
    grad.addColorStop(1, isSunset ? '#ea580c' : '#0284c7');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    for (let y = 0; y < h; y += 10) ctx.fillRect(0, y, w, 2);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fde047';
    ctx.font = 'bold 42px "PingFang SC", sans-serif';
    ctx.fillText('成 都', w * 0.5, 68);
    ctx.fillStyle = '#7dd3fc';
    ctx.font = 'bold 20px monospace';
    ctx.fillText('CHENGDU', w * 0.5, 108);

    const bob = Math.sin(timeSec * 2.6) * 8;
    const blink = Math.sin(timeSec * 1.9) > 0.92;
    const px = 18;
    const startX = (w - 9 * px) * 0.5;
    const startY = 165 + bob;
    const catGrid = [
      '010000010',
      '121000121',
      '122111221',
      '122222221',
      '123222321',
      '144454441',
      '014444410',
      '001444100',
    ];
    const colorMap = {
      1: '#334155',
      2: '#d99b52',
      3: blink ? '#d99b52' : '#0f172a',
      4: '#ffffff',
      5: '#fb7185',
    };
    for (let r = 0; r < catGrid.length; r++) {
      for (let c = 0; c < catGrid[r].length; c++) {
        const ch = catGrid[r][c];
        if (ch === '0') continue;
        ctx.fillStyle = colorMap[ch];
        ctx.fillRect(startX + c * px, startY + r * px, px - 2, px - 2);
      }
    }

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 30px "PingFang SC", sans-serif';
    ctx.fillText('刚子来了', w * 0.5, 365);

    ctx.fillStyle = '#fda4af';
    ctx.font = 'bold 22px "PingFang SC", sans-serif';
    ctx.fillText('❤ I ❤ CD', w * 0.5, 412);

    const waveY = (timeSec * 90) % h;
    ctx.fillStyle = 'rgba(253, 224, 71, 0.35)';
    ctx.fillRect(0, waveY, w, 12);

    if (ledTex) ledTex.needsUpdate = true;
  }

  if (twinLm) {
    ledCanvas = document.createElement('canvas');
    ledCanvas.width = 256;
    ledCanvas.height = 512;
    ledCtx = ledCanvas.getContext('2d');
    ledTex = new THREE.CanvasTexture(ledCanvas);
    ledTex.colorSpace = THREE.SRGBColorSpace;
    drawTwinTowerLED(0, false);

    ledScreenMat = new THREE.MeshStandardMaterial({
      map: ledTex,
      emissive: 0xffffff,
      emissiveMap: ledTex,
      emissiveIntensity: 0.76,
      roughness: 0.22,
      metalness: 0.15,
    });

    const twins = new THREE.Group();
    twins.position.set(twinLm.x, 0, twinLm.z);
    group.add(twins);

    for (const sx of [-34, 34]) {
      const tower = new THREE.Group();
      tower.position.set(sx, 0, 0);
      twins.add(tower);

      // 首层挑高大堂裙楼 + 柱廊
      const podium = new THREE.Mesh(new THREE.BoxGeometry(25, 8.2, 23), mats.limestone);
      podium.position.y = 4.1;
      podium.castShadow = true;
      podium.receiveShadow = true;
      tower.add(podium);

      const lobbyGlass = new THREE.Mesh(new THREE.BoxGeometry(25.4, 5.4, 18), mats.ifsGlass);
      lobbyGlass.position.y = 3.2;
      tower.add(lobbyGlass);

      // 主塔体（高精玻璃幕墙，东西面也自带竖向窗框与黄昏亮灯！）
      const core = new THREE.Mesh(new THREE.BoxGeometry(16.6, 74, 15.6), mats.towerGlass);
      core.position.y = 45;
      core.castShadow = true;
      tower.add(core);

      // 两级退台收分玻璃塔冠 + 顶部发光天际线灯框
      const setback = new THREE.Mesh(new THREE.BoxGeometry(13.8, 7.5, 13.0), mats.towerCrown);
      setback.position.y = 85.5;
      tower.add(setback);

      const halo = new THREE.Mesh(new THREE.BoxGeometry(14.2, 0.9, 13.4), mats.jiaoziGlow);
      halo.position.y = 89.2;
      tower.add(halo);

      // 四角香槟金竖向结构棱柱
      for (const [fx, fz] of [[-8.4, -7.9], [8.4, -7.9], [-8.4, 7.9], [8.4, 7.9]]) {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.7, 79, 0.7), mats.goldMetal);
        fin.position.set(fx, 46, fz);
        tower.add(fin);
      }

      // 南北巨幅刚子像素猫 LED 幕墙
      const screenGeo = new THREE.PlaneGeometry(14.8, 64);
      const screenN = new THREE.Mesh(screenGeo, ledScreenMat);
      screenN.position.set(0, 47, -7.92);
      screenN.rotation.y = Math.PI;
      const screenS = new THREE.Mesh(screenGeo, ledScreenMat);
      screenS.position.set(0, 47, 7.92);
      tower.add(screenN, screenS);

      colliders.push({ x: twinLm.x + sx, z: twinLm.z, radius: 13.5, height: 90, standable: false });
    }
  }

  // =========================================================================
  // 3. 交子之环 (jiaozi_ring)
  // =========================================================================
  const jiaoziLm = byId.get('jiaozi_ring');
  let jiaoziPulseRing = null;
  if (jiaoziLm) {
    const jz = new THREE.Group();
    jz.position.set(jiaoziLm.x, 0, jiaoziLm.z);
    group.add(jz);

    const ringRadius = 24;
    const deckY = 9.8;

    const mainRing = new THREE.Mesh(new THREE.TorusGeometry(ringRadius, 2.35, 16, 60), mats.jiaoziOrange);
    mainRing.rotation.x = Math.PI / 2;
    mainRing.position.y = deckY;
    mainRing.scale.set(1, 1, 0.52);
    mainRing.castShadow = true;
    jz.add(mainRing);

    // 环形桥面玻璃护栏
    const outerRail = new THREE.Mesh(new THREE.CylinderGeometry(ringRadius + 2.1, ringRadius + 2.1, 1.35, 48, 1, true), mats.clearGlass);
    outerRail.position.y = deckY + 1.1;
    const innerRail = new THREE.Mesh(new THREE.CylinderGeometry(ringRadius - 2.1, ringRadius - 2.1, 1.35, 48, 1, true), mats.clearGlass);
    innerRail.position.y = deckY + 1.1;
    jz.add(outerRail, innerRail);

    jiaoziPulseRing = new THREE.Mesh(new THREE.TorusGeometry(ringRadius + 2.35, 0.3, 8, 60), mats.jiaoziGlow);
    jiaoziPulseRing.rotation.x = Math.PI / 2;
    jiaoziPulseRing.position.y = deckY + 0.45;
    jz.add(jiaoziPulseRing);

    const innerGlow = new THREE.Mesh(new THREE.TorusGeometry(ringRadius - 2.2, 0.25, 8, 60), mats.jiaoziGlow);
    innerGlow.rotation.x = Math.PI / 2;
    innerGlow.position.y = deckY - 0.35;
    jz.add(innerGlow);

    // 36 片莲瓣雕塑外缘鳍片
    const petalGeo = new THREE.BoxGeometry(0.45, 2.3, 3.3);
    const petalInst = new THREE.InstancedMesh(petalGeo, mats.jiaoziOrange, 36);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const wave = Math.sin(a * 6) * 0.55;
      dummy.position.set(Math.cos(a) * (ringRadius + 2.45), deckY + 0.65 + wave, Math.sin(a) * (ringRadius + 2.45));
      dummy.rotation.set(0, -a, 0.28);
      dummy.scale.set(1, 0.85 + Math.abs(wave) * 0.5, 1);
      dummy.updateMatrix();
      petalInst.setMatrixAt(i, dummy.matrix);
    }
    petalInst.instanceMatrix.needsUpdate = true;
    jz.add(petalInst);

    // 东西两侧 V 型钢桥墩 + 观景人行阶梯入口
    const strutGeo = new THREE.CylinderGeometry(0.55, 0.72, deckY + 0.8, 10);
    for (const [px, pz] of [[-23.5, -5.5], [-23.5, 5.5], [23.5, -5.5], [23.5, 5.5]]) {
      const s1 = new THREE.Mesh(strutGeo, mats.whiteSteel);
      s1.position.set(px, deckY * 0.5, pz);
      s1.rotation.x = pz > 0 ? -0.18 : 0.18;
      s1.castShadow = true;
      jz.add(s1);
      colliders.push({ x: jiaoziLm.x + px, z: jiaoziLm.z + pz, radius: 1.1, height: deckY, standable: false });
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

    // 桥下三孔锦江石拱桥墩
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

    // 两侧朱红立柱 + 雕花木格廊窗墙（中间宽敞通道可骑行/驾车穿桥而过）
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

    // 两侧雕花木格窗半墙（上半镂空看江景）
    for (const sz of [-halfZ - 0.18, halfZ + 0.18]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(spanX - 2, 2.2, 0.22), mats.latticeWall);
      wall.position.set(0, 1.35, sz);
      ab.add(wall);

      const eaveBeam = new THREE.Mesh(new THREE.BoxGeometry(spanX + 1.2, 0.78, 0.75), mats.vermilion);
      eaveBeam.position.set(0, 6.25, sz);
      ab.add(eaveBeam);
    }

    // 真实弧面曲线飞檐长廊青瓦顶（取代粗糙棱锥！）
    const wingRoofGeo = createCurvedChineseRoofGeo(spanX + 2.8, halfZ + 2.4, 3.8);
    const wingRoof = new THREE.Mesh(wingRoofGeo, mats.roofTile);
    wingRoof.position.set(0, 6.55, 0);
    wingRoof.castShadow = true;
    ab.add(wingRoof);

    // 长廊金色正脊
    const wingRidge = new THREE.Mesh(new THREE.BoxGeometry(spanX + 2.4, 0.42, 0.48), mats.goldMetal);
    wingRidge.position.set(0, 10.45, 0);
    ab.add(wingRidge);

    // 中央三层重檐高耸主阁楼（雕花木格二层 + 弧面重檐飞角顶）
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

    // 桥檐下双排暖金大红灯笼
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

    // 锦江水面金色灯影倒映
    const reflection = new THREE.Mesh(new THREE.PlaneGeometry(42, 24), mats.bridgeGoldReflect);
    reflection.rotation.x = -Math.PI / 2;
    reflection.position.set(0, -0.64, 0);
    ab.add(reflection);
  }

  // =========================================================================
  // 5. 天府熊猫塔 339 (panda_tower_339)
  // =========================================================================
  const t339Lm = byId.get('panda_tower_339');
  let towerBeaconMesh = null;
  if (t339Lm) {
    const t339 = new THREE.Group();
    t339.position.set(t339Lm.x, 0, t339Lm.z);
    group.add(t339);

    const basePad = new THREE.Mesh(new THREE.CylinderGeometry(19, 20.5, 1.2, 24), mats.limestone);
    basePad.position.y = 0.6;
    basePad.receiveShadow = true;
    t339.add(basePad);

    const podium = new THREE.Mesh(new THREE.CylinderGeometry(12.2, 14.2, 6.8, 16), mats.ifsGlass);
    podium.position.y = 4.4;
    podium.castShadow = true;
    t339.add(podium);

    // 收分八角主塔身 + 8 根竖向加强混凝土肋 + 透明观光电梯核
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 5.8, 62, 8), mats.tower339Body);
    shaft.position.y = 37;
    shaft.castShadow = true;
    t339.add(shaft);

    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.85, 60, 1.8), i % 2 === 0 ? mats.whiteSteel : mats.tower339Cyan);
      rib.position.set(Math.cos(a) * 4.3, 36, Math.sin(a) * 4.3);
      rib.rotation.y = -a;
      t339.add(rib);
    }

    // 观光碟下方 8 根斜撑钢桁架
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.35, 11.5, 6), mats.whiteSteel);
      brace.position.set(Math.cos(a) * 6.2, 57.5, Math.sin(a) * 6.2);
      brace.rotation.z = -Math.cos(a) * 0.58;
      brace.rotation.x = Math.sin(a) * 0.58;
      t339.add(brace);
    }

    // 双层飞碟状全景玻璃旋转观光厅
    const saucerLower = new THREE.Mesh(new THREE.CylinderGeometry(11.6, 6.4, 4.4, 24), mats.tower339Body);
    saucerLower.position.y = 62.5;
    saucerLower.castShadow = true;
    t339.add(saucerLower);

    const saucerGlass = new THREE.Mesh(new THREE.CylinderGeometry(11.9, 11.7, 3.6, 24), mats.tower339Cyan);
    saucerGlass.position.y = 66.4;
    t339.add(saucerGlass);

    const saucerUpper = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 11.8, 3.6, 24), mats.tower339Body);
    saucerUpper.position.y = 69.8;
    t339.add(saucerUpper);

    const goldRing = new THREE.Mesh(new THREE.TorusGeometry(12.0, 0.36, 8, 32), mats.goldMetal);
    goldRing.rotation.x = Math.PI / 2;
    goldRing.position.y = 64.5;
    t339.add(goldRing);

    const upperPod = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 4.6, 5.5, 16), mats.tower339Body);
    upperPod.position.y = 75.5;
    t339.add(upperPod);

    for (let s = 0; s < 5; s++) {
      const seg = new THREE.Mesh(
        new THREE.CylinderGeometry(Math.max(0.25, 1.4 - s * 0.25), 1.65 - s * 0.25, 4.2, 8),
        s % 2 === 0 ? mats.tower339Red : mats.whiteSteel
      );
      seg.position.y = 80 + s * 4.2;
      t339.add(seg);
    }

    towerBeaconMesh = new THREE.Mesh(new THREE.SphereGeometry(0.78, 10, 8), mats.beaconRed);
    towerBeaconMesh.position.y = 99.6;
    t339.add(towerBeaconMesh);

    colliders.push({ x: t339Lm.x, z: t339Lm.z, radius: 14.2, height: 99.6, standable: false });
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
    [22, 24.6, 22], [34, 24.6, 28],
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
  let elapsed = 0;
  let isSunsetMode = false;
  const leafDummy = new THREE.Object3D();

  function update(dt) {
    elapsed += dt;

    if (pandaHeadGroup) {
      pandaHeadGroup.rotation.y = Math.sin(elapsed * 0.9) * 0.16;
      pandaHeadGroup.rotation.z = Math.sin(elapsed * 1.35) * 0.06;
    }

    ledTimer += dt;
    if (ledTimer >= 0.125) {
      ledTimer = 0;
      drawTwinTowerLED(elapsed, isSunsetMode);
    }

    if (jiaoziPulseRing) {
      const base = isSunsetMode ? 1.85 : 0.75;
      mats.jiaoziGlow.emissiveIntensity = base + Math.sin(elapsed * 2.4) * 0.35;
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
    if (ledScreenMat) {
      ledScreenMat.emissiveIntensity = isSunsetMode ? 1.38 : 0.76;
    }
    mats.ifsGlass.emissiveIntensity = isSunsetMode ? 1.15 : 0.08;
    mats.towerGlass.emissiveIntensity = isSunsetMode ? 1.25 : 0.12;
    mats.towerCrown.emissiveIntensity = isSunsetMode ? 1.1 : 0.22;
    mats.latticeWall.emissiveIntensity = isSunsetMode ? 0.95 : 0.15;
    mats.jiaoziOrange.emissiveIntensity = isSunsetMode ? 0.65 : 0.22;
    mats.lanternGlow.emissiveIntensity = isSunsetMode ? 2.6 : 1.05;
    mats.bridgeGoldReflect.opacity = isSunsetMode ? 0.45 : 0.18;
    mats.tower339Cyan.emissiveIntensity = isSunsetMode ? 1.55 : 0.45;
    drawTwinTowerLED(elapsed, isSunsetMode);
  }

  return { group, update, setTimeOfDay };
}
