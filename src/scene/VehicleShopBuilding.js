import * as THREE from 'three';
import { Bicycle } from '../entities/Bicycle.js';
import { TailgScooter } from '../entities/TailgScooter.js';
import { DeliveryCar } from '../entities/DeliveryCar.js';
import { VEHICLE_CATALOG } from '../systems/EconomySystem.js';

export const VEHICLE_SHOP_CONFIG = {
  x: -49.0,
  z: -50.0,
  w: 18.0,
  d: 16.0,
  h: 6.8,
  doorWidth: 7.0,
  entrancePos: { x: -49.0, z: -41.5 },
  deliveryBayPos: { x: -49.0, z: -37.2, rotY: 0 },
  interiorBounds: { minX: -57.2, maxX: -40.8, minZ: -57.2, maxZ: -42.5 }
};

function drawRoundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function makeCanvasTex(w, h, drawFn) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return null;
  }
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  drawFn(ctx, w, h);
  const tex = new THREE.CanvasTexture(c);
  if ('SRGBColorSpace' in THREE) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createShopSignTexture() {
  return makeCanvasTex(1024, 288, (ctx, w, h) => {
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#09111f');
    bg.addColorStop(0.5, '#10203a');
    bg.addColorStop(1, '#09111f');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 8;
    drawRoundRect(ctx, 14, 14, w - 28, h - 28, 22);
    ctx.stroke();

    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 3;
    drawRoundRect(ctx, 26, 26, w - 52, h - 52, 16);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = 22;
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 92px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('刚子超级车行 4S', w * 0.5, 108);

    ctx.shadowColor = '#fbbf24';
    ctx.shadowBlur = 12;
    ctx.fillStyle = '#fde68a';
    ctx.font = 'bold 34px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('欢迎进店逛车 · 实车试坐 · 买了直接提车', w * 0.5, 192);

    ctx.shadowBlur = 6;
    ctx.font = '38px "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
    ctx.fillText('🚲 自行车   🛵 电瓶车   🚗 汽车', w * 0.5, 242);
  });
}

function createZoneSignTexture(title, accentHex) {
  return makeCanvasTex(512, 112, (ctx, w, h) => {
    ctx.fillStyle = '#0f172a';
    drawRoundRect(ctx, 4, 4, w - 8, h - 8, 18);
    ctx.fill();
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 6;
    drawRoundRect(ctx, 6, 6, w - 12, h - 12, 16);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 46px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(title, w * 0.5, h * 0.52);
  });
}

function createPriceStandTexture(spec, isOwned = false) {
  return makeCanvasTex(384, 240, (ctx, w, h) => {
    ctx.fillStyle = '#0f172a';
    drawRoundRect(ctx, 0, 0, w, h, 20);
    ctx.fill();

    ctx.strokeStyle = isOwned ? '#34d399' : (spec.color || '#38bdf8');
    ctx.lineWidth = 8;
    drawRoundRect(ctx, 8, 8, w - 16, h - 16, 16);
    ctx.stroke();

    ctx.fillStyle = isOwned ? '#065f46' : '#1e293b';
    drawRoundRect(ctx, 18, 18, w - 36, 62, 12);
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 28px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(spec.name, w * 0.5, 50);

    ctx.fillStyle = isOwned ? '#34d399' : '#fde047';
    ctx.font = 'bold 52px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(isOwned ? '✓ 已拥有' : `¥${spec.price}`, w * 0.5, 130);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 22px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(isOwned ? '按 E 试坐 · 按 G 提车开走' : '按 E 试坐体验 · 按 G 买下提车', w * 0.5, 198);
  });
}

function createFloorTileTexture() {
  return makeCanvasTex(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#1b2434';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 3;
    const step = 64;
    for (let x = 0; x <= w; x += step) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    for (let y = 0; y <= h; y += step) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(56, 189, 248, 0.05)';
    for (let x = 0; x < w; x += step * 2) {
      for (let y = 0; y < h; y += step * 2) {
        ctx.fillRect(x + 2, y + 2, step - 4, step - 4);
      }
    }
  });
}

function createDeliveryBayTexture() {
  return makeCanvasTex(512, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(16, 185, 129, 0.20)';
    drawRoundRect(ctx, 10, 10, w - 20, h - 20, 18);
    ctx.fill();

    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 8;
    ctx.setLineDash([20, 12]);
    drawRoundRect(ctx, 16, 16, w - 32, h - 32, 14);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#ecfdf5';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 42px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('🎉 室外提车区', w * 0.5, h * 0.38);
    ctx.fillStyle = '#a7f3d0';
    ctx.font = 'bold 26px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('展厅购车后直接在此开走', w * 0.5, h * 0.72);
  });
}

function createParkingPadTexture(theme) {
  const isBlue = theme === 'blue';
  const primary = isBlue ? '#0284c7' : '#d97706';
  const light = isBlue ? '#38bdf8' : '#facc15';
  const fillBg = isBlue ? 'rgba(14, 116, 144, 0.22)' : 'rgba(202, 138, 4, 0.22)';

  return makeCanvasTex(512, 320, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = fillBg;
    drawRoundRect(ctx, 10, 10, w - 20, h - 20, 16);
    ctx.fill();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 8;
    drawRoundRect(ctx, 14, 14, w - 28, h - 28, 14);
    ctx.stroke();

    ctx.strokeStyle = light;
    ctx.lineWidth = 4;
    ctx.setLineDash([18, 12]);
    drawRoundRect(ctx, 26, 26, w - 52, h - 52, 10);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 3;
    for (let i = 1; i <= 3; i++) {
      const sx = 30 + ((w - 60) / 4) * i;
      ctx.beginPath();
      ctx.moveTo(sx, 36);
      ctx.lineTo(sx, h - 98);
      ctx.stroke();
    }

    ctx.fillStyle = primary;
    drawRoundRect(ctx, 44, h - 86, w - 88, 52, 10);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 34px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('🚲 共享单车停车区', w * 0.5, h - 60);
  });
}

function createDockSignTexture(theme) {
  const accent = theme === 'blue' ? '#38bdf8' : '#facc15';
  const headerBg = theme === 'blue' ? '#0369a1' : '#b45309';

  return makeCanvasTex(512, 640, (ctx, w, h) => {
    ctx.fillStyle = '#0f172a';
    drawRoundRect(ctx, 0, 0, w, h, 28);
    ctx.fill();

    ctx.strokeStyle = accent;
    ctx.lineWidth = 10;
    drawRoundRect(ctx, 12, 12, w - 24, h - 24, 22);
    ctx.stroke();

    ctx.fillStyle = headerBg;
    drawRoundRect(ctx, 24, 24, w - 48, 130, 16);
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 54px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('🚲 共享单车', w * 0.5, 90);

    ctx.fillStyle = '#1e293b';
    drawRoundRect(ctx, 34, 184, w - 68, 220, 16);
    ctx.fill();

    ctx.fillStyle = accent;
    ctx.font = 'bold 42px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('¥1.5 / 小时', w * 0.5, 250);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 34px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('· ¥4.5 封顶 ·', w * 0.5, 315);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '24px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('规范停放 · 随借随还', w * 0.5, 368);

    ctx.fillStyle = accent;
    drawRoundRect(ctx, 34, 438, w - 68, 152, 18);
    ctx.fill();

    ctx.fillStyle = '#09111f';
    ctx.font = 'bold 38px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('靠近按 E 扫码骑走', w * 0.5, 514);
  });
}

function applyDisplayVehiclePaint(vehicle, spec) {
  if (!vehicle || !spec) return;
  if (spec.category === 'bicycle') {
    if (vehicle._materials?.lakeGreen) vehicle._materials.lakeGreen.color.setHex(spec.hex);
    if (vehicle._materials?.lakeGreenDark) vehicle._materials.lakeGreenDark.color.setHex(spec.hex).multiplyScalar(0.75);
    if (vehicle.parkRing) vehicle.parkRing.visible = false;
  } else if (spec.category === 'scooter') {
    if (vehicle._materials?.glossBlack) vehicle._materials.glossBlack.color.setHex(spec.hex);
    if (vehicle.parkRing) vehicle.parkRing.visible = false;
  }
}

export function createVehicleShopAndDock(scene, colliders, addGroundZone = null) {
  const cfg = VEHICLE_SHOP_CONFIG;
  const root = new THREE.Group();
  root.name = 'WalkInVehicleShopAndDock';
  scene.add(root);

  const hw = cfg.w * 0.5; // 9.0
  const hd = cfg.d * 0.5; // 8.0
  const { w, d, h } = cfg;

  // 注册展厅精装地板 (y=0.18) 与迎宾红毯 (y=0.195) 高度，防止猫猫脚和车轮穿模
  if (typeof addGroundZone === 'function') {
    addGroundZone({ minX: cfg.x - hw, maxX: cfg.x + hw, minZ: cfg.z - hd, maxZ: cfg.z + hd, height: 0.18 });
    addGroundZone({ minX: cfg.x - 1.5, maxX: cfg.x + 1.5, minZ: cfg.z - 1.0, maxZ: cfg.z + 7.8, height: 0.195 });
  }

  // 仅给四周外墙添加碰撞体，南侧正门 7m 宽通道和展厅内部完全敞开可自由走进去逛！
  if (Array.isArray(colliders)) {
    // 北墙 (z = cfg.z - hd)
    for (let x = cfg.x - hw; x <= cfg.x + hw; x += 2.2) {
      colliders.push({ x, z: cfg.z - hd, radius: 0.7, height: h, standable: false });
    }
    // 西墙 & 东墙 (x = cfg.x ± hw)
    for (let z = cfg.z - hd + 2.0; z <= cfg.z + hd; z += 2.2) {
      colliders.push({ x: cfg.x - hw, z, radius: 0.7, height: h, standable: false });
      colliders.push({ x: cfg.x + hw, z, radius: 0.7, height: h, standable: false });
    }
    // 南墙左右两侧（中间留出 x ∈ [-52.5, -45.5] 共 7m 宽大门洞！）
    for (const sx of [-57.0, -55.0, -53.2, -44.8, -43.0, -41.0]) {
      colliders.push({ x: sx, z: cfg.z + hd, radius: 0.65, height: h, standable: false });
    }
  }

  const emissiveTargets = [];
  const nightLights = [];

  const frameMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.78, roughness: 0.26 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.32 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x93c5fd,
    metalness: 0.2,
    roughness: 0.08,
    transparent: true,
    opacity: 0.22,
    depthWrite: false
  });
  const skylightMat = new THREE.MeshStandardMaterial({
    color: 0xe0f2fe,
    metalness: 0.1,
    roughness: 0.08,
    transparent: true,
    opacity: 0.16,
    depthWrite: false
  });
  const cyanStripMat = new THREE.MeshStandardMaterial({
    color: 0x7dd3fc,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.9
  });
  const goldStripMat = new THREE.MeshStandardMaterial({
    color: 0xfde68a,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.85
  });
  emissiveTargets.push(
    { mat: cyanStripMat, day: 0.75, night: 2.6 },
    { mat: goldStripMat, day: 0.75, night: 2.4 }
  );

  // ================= 1. 可走进内部逛的 3D 刚子超级车行 4S 展厅 =================
  const shop = new THREE.Group();
  shop.position.set(cfg.x, 0, cfg.z);
  root.add(shop);

  // 展厅精装水磨石地板（紧贴地面，刚子无台阶障碍直接走入）
  const floorTex = createFloorTileTexture();
  if (floorTex) {
    floorTex.wrapS = THREE.RepeatWrapping;
    floorTex.wrapT = THREE.RepeatWrapping;
    floorTex.repeat.set(4, 4);
  }
  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex,
    color: floorTex ? 0xffffff : 0x1b2434,
    roughness: 0.32,
    metalness: 0.22
  });
  const floor = new THREE.Mesh(new THREE.BoxGeometry(w, 0.06, d), floorMat);
  floor.position.y = 0.15;
  floor.receiveShadow = true;
  shop.add(floor);

  // 中央迎宾红毯通道（从门口直通汽车展区）
  const carpetMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.85 });
  const carpet = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.02, 8.8), carpetMat);
  carpet.position.set(0, 0.185, 3.4);
  carpet.receiveShadow = true;
  shop.add(carpet);

  for (const sx of [-1.52, 1.52]) {
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.025, 8.8), goldStripMat);
    edge.position.set(sx, 0.188, 3.4);
    shop.add(edge);
  }

  // 北侧主背景墙（实墙 + 科技感竖向光带）
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.36), frameMat);
  backWall.position.set(0, h * 0.5, -hd + 0.18);
  backWall.castShadow = true;
  backWall.receiveShadow = true;
  shop.add(backWall);

  for (const lx of [-6.0, -2.0, 2.0, 6.0]) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.14, h - 1.2, 0.08), cyanStripMat);
    rib.position.set(lx, h * 0.5, -hd + 0.40);
    shop.add(rib);
  }

  // 四角与门框立柱
  const colGeo = new THREE.BoxGeometry(0.42, h, 0.42);
  for (const [cx, cz] of [[-hw, hd], [hw, hd], [-hw, -hd], [hw, -hd], [-3.6, hd], [3.6, hd]]) {
    const col = new THREE.Mesh(colGeo, frameMat);
    col.position.set(cx, h * 0.5, cz);
    col.castShadow = true;
    shop.add(col);
  }

  // 南侧落地玻璃幕墙（左右各一段，中间 7m 完全敞开！）
  const sideFrontW = (w - cfg.doorWidth) * 0.5; // 5.5m
  for (const sign of [-1, 1]) {
    const gx = sign * (cfg.doorWidth * 0.5 + sideFrontW * 0.5);
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(sideFrontW - 0.3, h - 0.8), glassMat);
    pane.position.set(gx, h * 0.5, hd);
    shop.add(pane);
    const lowRail = new THREE.Mesh(new THREE.BoxGeometry(sideFrontW, 0.35, 0.2), trimMat);
    lowRail.position.set(gx, 0.32, hd);
    shop.add(lowRail);
  }

  // 敞开大门顶部横梁与迎宾雨棚
  const doorHeader = new THREE.Mesh(new THREE.BoxGeometry(cfg.doorWidth + 0.6, 1.5, 0.32), frameMat);
  doorHeader.position.set(0, h - 0.75, hd);
  shop.add(doorHeader);

  const canopy = new THREE.Mesh(new THREE.BoxGeometry(9.0, 0.24, 2.2), frameMat);
  canopy.position.set(0, 4.8, hd + 1.1);
  canopy.castShadow = true;
  shop.add(canopy);

  const canopyStrip = new THREE.Mesh(new THREE.BoxGeometry(9.04, 0.08, 0.08), goldStripMat);
  canopyStrip.position.set(0, 4.7, hd + 2.2);
  shop.add(canopyStrip);

  // 东西两侧通透玻璃幕墙
  const sideGlassGeo = new THREE.PlaneGeometry(d - 0.6, h - 0.8);
  for (const sign of [-1, 1]) {
    const sg = new THREE.Mesh(sideGlassGeo, glassMat);
    sg.position.set(sign * hw, h * 0.5, 0);
    sg.rotation.y = sign > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
    shop.add(sg);
    const curb = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.35, d), trimMat);
    curb.position.set(sign * hw, 0.32, 0);
    shop.add(curb);
  }

  // 屋顶周边框架 + 半透明采光天窗（防止第三人称镜头在展厅内被不透明天花板遮挡）
  for (const [bx, bz, bw, bd] of [
    [0, hd, w + 0.8, 0.9],
    [0, -hd, w + 0.8, 0.9],
    [-hw, 0, 0.9, d + 0.8],
    [hw, 0, 0.9, d + 0.8]
  ]) {
    const rim = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.48, bd), frameMat);
    rim.position.set(bx, h, bz);
    shop.add(rim);
  }
  const skylight = new THREE.Mesh(new THREE.PlaneGeometry(w - 1.0, d - 1.0), skylightMat);
  skylight.rotation.x = -Math.PI * 0.5;
  skylight.position.y = h + 0.1;
  shop.add(skylight);

  const roofGlowFront = new THREE.Mesh(new THREE.BoxGeometry(w + 0.84, 0.12, 0.12), cyanStripMat);
  roofGlowFront.position.set(0, h - 0.18, hd + 0.45);
  shop.add(roofGlowFront);

  // 屋顶巨幅发光霓虹招牌
  const signTex = createShopSignTexture();
  const signFaceMat = new THREE.MeshStandardMaterial({
    map: signTex,
    emissiveMap: signTex,
    emissive: 0xffffff,
    emissiveIntensity: 0.75,
    roughness: 0.3,
    metalness: 0.2
  });
  emissiveTargets.push({ mat: signFaceMat, day: 0.65, night: 2.15 });

  const signCabinet = new THREE.Mesh(new THREE.BoxGeometry(13.2, 3.0, 0.44), frameMat);
  signCabinet.position.set(0, h + 1.85, hd - 0.3);
  signCabinet.castShadow = true;
  shop.add(signCabinet);

  const signFront = new THREE.Mesh(new THREE.PlaneGeometry(12.8, 2.8), signFaceMat);
  signFront.position.set(0, h + 1.85, hd - 0.06);
  shop.add(signFront);

  // 3 个分区吊挂灯牌（自行车区 / 电瓶车区 / 汽车区）
  const zoneSigns = [
    { text: '🚲 自行车体验区', accent: '#34d399', pos: [-6.4, 3.8, 1.5], rotY: Math.PI * 0.5 },
    { text: '🛵 电瓶车体验区', accent: '#f97316', pos: [6.4, 3.8, 1.5], rotY: -Math.PI * 0.5 },
    { text: '🚗 豪华汽车展台', accent: '#38bdf8', pos: [0, 4.4, -7.2], rotY: 0 }
  ];
  for (const zs of zoneSigns) {
    const zTex = createZoneSignTexture(zs.text, zs.accent);
    const zMat = new THREE.MeshStandardMaterial({
      map: zTex,
      emissiveMap: zTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.55,
      roughness: 0.3
    });
    emissiveTargets.push({ mat: zMat, day: 0.45, night: 1.6 });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.92), zMat);
    mesh.position.set(zs.pos[0], zs.pos[1], zs.pos[2]);
    mesh.rotation.y = zs.rotY;
    shop.add(mesh);
  }

  // 展厅室内合并为 1 盏主聚光灯（降低全场景片元着色器光照循环开销）
  const interiorLight = new THREE.PointLight(0xe0f2fe, 1.3, 26, 1.3);
  interiorLight.position.set(0, h - 0.9, 0);
  shop.add(interiorLight);
  nightLights.push({ light: interiorLight, day: 0.95, night: 4.0 });

  // ================= 2. 展厅内 9 台实车展位（可走近、可上车试坐、不可开走） =================
  const showroomVehiclesGroup = new THREE.Group();
  showroomVehiclesGroup.name = 'ShowroomDisplayVehicles';
  root.add(showroomVehiclesGroup);

  const bikeSpecs = VEHICLE_CATALOG.filter((v) => v.category === 'bicycle');
  const scooterSpecs = VEHICLE_CATALOG.filter((v) => v.category === 'scooter');
  const carSpecs = VEHICLE_CATALOG.filter((v) => v.category === 'car');

  // 展台底座顶面在 y = 0.18 + 0.03 = 0.21，展车轮胎精准贴合展台顶面
  const displaySlots = [
    // 西侧自行车区（3 台，朝东 +X）
    ...bikeSpecs.map((spec, i) => ({
      spec,
      worldPos: new THREE.Vector3(cfg.x - 6.2, 0.21, cfg.z + 4.4 - i * 2.8),
      rotY: Math.PI * 0.5,
      padSize: [2.2, 1.6],
      standOffset: new THREE.Vector3(1.45, 0, -0.55),
      standRotY: Math.PI * 0.5,
      mountRadius: 2.1
    })),
    // 东侧电瓶车区（3 台，朝西 -X）
    ...scooterSpecs.map((spec, i) => ({
      spec,
      worldPos: new THREE.Vector3(cfg.x + 6.2, 0.21, cfg.z + 4.4 - i * 2.8),
      rotY: -Math.PI * 0.5,
      padSize: [2.4, 1.7],
      standOffset: new THREE.Vector3(-1.55, 0, -0.55),
      standRotY: -Math.PI * 0.5,
      mountRadius: 2.2
    })),
    // 北侧汽车大展台（3 台，朝南 +Z）
    ...carSpecs.map((spec, i) => ({
      spec,
      worldPos: new THREE.Vector3(cfg.x - 4.8 + i * 4.8, 0.21, cfg.z - 4.0),
      rotY: 0,
      padSize: [3.2, 4.4],
      standOffset: new THREE.Vector3(1.45, 0, 2.05),
      standRotY: 0,
      mountRadius: 2.95
    }))
  ];

  const showroomDisplays = [];

  for (const slot of displaySlots) {
    const { spec, worldPos, rotY, padSize, standOffset, standRotY, mountRadius } = slot;

    // 发光展台底座
    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(padSize[0], 0.06, padSize[1]),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.65, roughness: 0.25 })
    );
    plinth.position.set(worldPos.x, 0.18, worldPos.z);
    plinth.receiveShadow = true;
    root.add(plinth);

    const rimMat = new THREE.MeshStandardMaterial({
      color: spec.hex,
      emissive: spec.hex,
      emissiveIntensity: 0.85
    });
    emissiveTargets.push({ mat: rimMat, day: 0.75, night: 2.0 });
    const rim = new THREE.Mesh(
      new THREE.BoxGeometry(padSize[0] + 0.08, 0.03, padSize[1] + 0.08),
      rimMat
    );
    rim.position.set(worldPos.x, 0.165, worldPos.z);
    root.add(rim);

    // 创建真实 3D 实体展车（挂载至 showroomVehiclesGroup 便于远距剔除，关闭静态展车投射阴影）
    let vehicle = null;
    if (spec.category === 'bicycle') {
      vehicle = new Bicycle(null, { position: worldPos.clone(), rotationY: rotY });
      applyDisplayVehiclePaint(vehicle, spec);
    } else if (spec.category === 'scooter') {
      vehicle = new TailgScooter(null, { position: worldPos.clone(), rotationY: rotY });
      applyDisplayVehiclePaint(vehicle, spec);
    } else {
      vehicle = new DeliveryCar(null, { position: worldPos.clone(), spec, showRoofTray: false, castShadow: false });
      vehicle.group.rotation.y = rotY;
    }
    vehicle.group.traverse((obj) => {
      if (obj.isMesh) obj.castShadow = false;
    });
    showroomVehiclesGroup.add(vehicle.group);

    // 为每台实车展车添加贴合车身轮廓的多圆碰撞体，防止刚子步行穿过展车
    if (Array.isArray(colliders)) {
      const sinY = Math.sin(rotY);
      const cosY = Math.cos(rotY);
      if (spec.category === 'bicycle') {
        for (const off of [-0.42, 0.42]) {
          colliders.push({ x: worldPos.x + sinY * off, z: worldPos.z + cosY * off, radius: 0.36, height: 1.0, standable: false });
        }
      } else if (spec.category === 'scooter') {
        for (const off of [-0.42, 0.42]) {
          colliders.push({ x: worldPos.x + sinY * off, z: worldPos.z + cosY * off, radius: 0.42, height: 1.1, standable: false });
        }
      } else if (spec.style === 'micro') {
        for (const off of [-0.55, 0.55]) {
          colliders.push({ x: worldPos.x + sinY * off, z: worldPos.z + cosY * off, radius: 0.72, height: 1.5, standable: false });
        }
      } else {
        for (const off of [-0.95, 0, 0.95]) {
          colliders.push({ x: worldPos.x + sinY * off, z: worldPos.z + cosY * off, radius: 0.80, height: 1.4, standable: false });
        }
      }
    }

    // 展车旁价格立牌
    const standGroup = new THREE.Group();
    standGroup.position.set(
      worldPos.x + standOffset.x,
      0.18,
      worldPos.z + standOffset.z
    );
    standGroup.rotation.y = standRotY;
    root.add(standGroup);

    const standPost = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.95, 10), trimMat);
    standPost.position.y = 0.48;
    standGroup.add(standPost);

    const standTex = createPriceStandTexture(spec, false);
    const standFaceMat = new THREE.MeshStandardMaterial({
      map: standTex,
      emissiveMap: standTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.28,
      roughness: 0.35
    });
    const standCard = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.58, 0.05), frameMat);
    standCard.position.set(0, 1.02, 0);
    standCard.rotation.x = -0.25;
    standGroup.add(standCard);

    const standFace = new THREE.Mesh(new THREE.PlaneGeometry(0.88, 0.54), standFaceMat);
    standFace.position.set(0, 1.02, 0.028);
    standFace.rotation.x = -0.25;
    standGroup.add(standFace);

    showroomDisplays.push({
      id: spec.id,
      spec,
      vehicle,
      homePos: worldPos.clone(),
      homeRotY: rotY,
      mountRadius,
      rimMat,
      standFaceMat,
      _ownedDrawn: false
    });
  }

  // 室外提车区地贴（就在大门正前方 (-49, -37.2)）
  const bayTex = createDeliveryBayTexture();
  const bayMat = new THREE.MeshStandardMaterial({
    map: bayTex,
    transparent: true,
    roughness: 0.7,
    polygonOffset: true,
    polygonOffsetFactor: -2
  });
  const bayPad = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 2.8), bayMat);
  bayPad.rotation.x = -Math.PI * 0.5;
  bayPad.position.set(cfg.deliveryBayPos.x, 0.16, cfg.deliveryBayPos.z);
  root.add(bayPad);

  // ================= 3. 中心广场「共享单车停放区」 =================
  const dockZones = [
    { x: -4.2, z: -3.6, theme: 'blue', signOffsetX: -2.25, signRotY: 0.32 },
    { x: 4.2, z: -3.6, theme: 'yellow', signOffsetX: 2.25, signRotY: -0.32 }
  ];

  for (const zone of dockZones) {
    const zGroup = new THREE.Group();
    zGroup.position.set(zone.x, 0, zone.z);
    root.add(zGroup);

    const padTex = createParkingPadTexture(zone.theme);
    const padMat = new THREE.MeshStandardMaterial({
      map: padTex,
      transparent: true,
      roughness: 0.75,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -2
    });
    const pad = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 2.25), padMat);
    pad.rotation.x = -Math.PI * 0.5;
    pad.position.y = 0.03;
    pad.receiveShadow = true;
    zGroup.add(pad);

    const stripColor = zone.theme === 'blue' ? 0x38bdf8 : 0xfacc15;
    const dockStripMat = new THREE.MeshStandardMaterial({
      color: stripColor,
      emissive: stripColor,
      emissiveIntensity: 0.45
    });
    emissiveTargets.push({ mat: dockStripMat, day: 0.35, night: 2.6 });

    const curb = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.1, 0.12), frameMat);
    curb.position.set(0, 0.05, -1.16);
    zGroup.add(curb);

    const ledBar = new THREE.Mesh(new THREE.BoxGeometry(3.46, 0.04, 0.05), dockStripMat);
    ledBar.position.set(0, 0.11, -1.14);
    zGroup.add(ledBar);

    const signGroup = new THREE.Group();
    signGroup.position.set(zone.signOffsetX, 0, -0.3);
    signGroup.rotation.y = zone.signRotY;
    zGroup.add(signGroup);

    const postBase = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.08, 16), frameMat);
    postBase.position.y = 0.04;
    signGroup.add(postBase);

    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.055, 2.05, 12), trimMat);
    post.position.y = 1.05;
    post.castShadow = true;
    signGroup.add(post);

    const boardFrame = new THREE.Mesh(new THREE.BoxGeometry(0.96, 1.18, 0.08), frameMat);
    boardFrame.position.y = 1.56;
    boardFrame.castShadow = true;
    signGroup.add(boardFrame);

    const infoTex = createDockSignTexture(zone.theme);
    const infoMat = new THREE.MeshStandardMaterial({
      map: infoTex,
      emissiveMap: infoTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.2,
      roughness: 0.35
    });
    emissiveTargets.push({ mat: infoMat, day: 0.18, night: 1.35 });

    const frontFace = new THREE.Mesh(new THREE.PlaneGeometry(0.88, 1.1), infoMat);
    frontFace.position.set(0, 1.56, 0.044);
    signGroup.add(frontFace);

    const backFace = new THREE.Mesh(new THREE.PlaneGeometry(0.88, 1.1), infoMat);
    backFace.position.set(0, 1.56, -0.044);
    backFace.rotation.y = Math.PI;
    signGroup.add(backFace);

    const topLed = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.04, 0.12), dockStripMat);
    topLed.position.set(0, 2.17, 0);
    signGroup.add(topLed);
  }

  let isNight = false;

  function setNightMode(enabled) {
    isNight = Boolean(enabled);
    for (const t of emissiveTargets) {
      t.mat.emissiveIntensity = isNight ? t.night : t.day;
    }
    for (const l of nightLights) {
      l.light.intensity = isNight ? l.night : l.day;
    }
    for (const d of showroomDisplays) {
      d.vehicle.setNightMode?.(isNight);
    }
  }

  function refreshOwnedVisuals(ownedIds) {
    const ownedSet = ownedIds instanceof Set ? ownedIds : new Set(ownedIds || []);
    for (const d of showroomDisplays) {
      const isOwned = ownedSet.has(d.id);
      if (isOwned !== d._ownedDrawn) {
        d._ownedDrawn = isOwned;
        const nextTex = createPriceStandTexture(d.spec, isOwned);
        if (nextTex) {
          d.standFaceMat.map = nextTex;
          d.standFaceMat.emissiveMap = nextTex;
          d.standFaceMat.needsUpdate = true;
        }
        const tint = isOwned ? 0x10b981 : d.spec.hex;
        d.rimMat.color.setHex(tint);
        d.rimMat.emissive.setHex(tint);
      }
    }
  }

  function isInsideShowroom(pos) {
    if (!pos) return false;
    const b = cfg.interiorBounds;
    return pos.x >= b.minX && pos.x <= b.maxX && pos.z >= b.minZ && pos.z <= b.maxZ;
  }

  function update(_dt, actorPos = null) {
    // 玩家远离 4S 展厅 (> 52m) 时自动隐藏 9 台高精室内展车，节省 1,100+ Draw Call
    if (actorPos) {
      const dx = actorPos.x - cfg.x;
      const dz = actorPos.z - cfg.z;
      showroomVehiclesGroup.visible = dx * dx + dz * dz < 52 * 52;
    }
    if (!showroomVehiclesGroup.visible) return;
    // 展车保持在展台原位，不漂移
    for (const d of showroomDisplays) {
      d.vehicle.group.position.x = d.homePos.x;
      d.vehicle.group.position.z = d.homePos.z;
    }
  }

  setNightMode(false);

  return {
    shopConfig: VEHICLE_SHOP_CONFIG,
    showroomDisplays,
    isInsideShowroom,
    refreshOwnedVisuals,
    setNightMode,
    update
  };
}
