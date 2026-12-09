import * as THREE from 'three';

export const BRAND_STORES = [
  { id: 'kfc', name: '肯德基 KFC', icon: '🍗', color: 0xe4002b, x: -17.0, z: -17.0, w: 9.2, d: 8.0, h: 6.4, facing: 'S', counterPos: { x: -17.0, y: 0.92, z: -12.1 }, pickupPos: { x: -17.0, z: -9.6 } },
  { id: 'luckin', name: '瑞幸咖啡', icon: '☕', color: 0x1d4ed8, x: -17.0, z: 17.0, w: 9.2, d: 8.0, h: 6.2, facing: 'N', counterPos: { x: -17.0, y: 0.92, z: 12.1 }, pickupPos: { x: -17.0, z: 9.6 } },
  { id: 'heytea', name: '喜茶 HEYTEA', icon: '🧋', color: 0x18181b, x: 17.0, z: 17.0, w: 9.2, d: 8.0, h: 6.2, facing: 'N', counterPos: { x: 17.0, y: 0.92, z: 12.1 }, pickupPos: { x: 17.0, z: 9.6 } },
  { id: 'mcdonalds', name: '麦当劳', icon: '🍔', color: 0xda291c, x: 49.0, z: -17.0, w: 8.2, d: 9.2, h: 6.4, facing: 'W', counterPos: { x: 44.1, y: 0.92, z: -17.0 }, pickupPos: { x: 41.6, z: -17.0 } },
];

const FACING_ROT = { S: 0, N: Math.PI, W: -Math.PI / 2, E: Math.PI / 2 };

function makeCanvasTex(w, h, drawFn, repeatX = 1, repeatY = 1) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  drawFn(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  if ('SRGBColorSpace' in THREE) tex.colorSpace = THREE.SRGBColorSpace;
  if (repeatX !== 1 || repeatY !== 1) {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  }
  tex.anisotropy = 4;
  return tex;
}

function makeSignTexture(id) {
  return makeCanvasTex(1024, 256, (ctx, w, h) => {
    if (id === 'kfc') {
      ctx.fillStyle = '#e4002b';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, 16);
      ctx.fillRect(0, h - 16, w, 16);
      ctx.beginPath();
      ctx.arc(138, h / 2, 74, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#111111';
      ctx.stroke();
      ctx.fillStyle = '#111111';
      ctx.beginPath();
      ctx.arc(114, 118, 15, 0, Math.PI * 2);
      ctx.arc(162, 118, 15, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillRect(129, 115, 18, 5);
      ctx.beginPath();
      ctx.moveTo(116, 154); ctx.lineTo(160, 154);
      ctx.lineTo(138, 174); ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(118, 184); ctx.lineTo(138, 174); ctx.lineTo(158, 184);
      ctx.lineTo(158, 194); ctx.lineTo(138, 182); ctx.lineTo(118, 194);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.font = '900 112px "Arial Black", Impact, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillText('KFC', 248, h / 2 + 4);
      ctx.font = 'bold 84px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.fillText('肯德基', 555, h / 2 + 4);
    } else if (id === 'luckin') {
      ctx.fillStyle = '#1e3a8a';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.lineWidth = 6;
      ctx.strokeRect(14, 14, w - 28, h - 28);
      ctx.save();
      ctx.translate(132, 136);
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-22, 46); ctx.lineTo(-26, -6); ctx.lineTo(0, -24);
      ctx.lineTo(28, -4); ctx.lineTo(18, 36); ctx.lineTo(-6, 52);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-12, -20); ctx.lineTo(-34, -64); ctx.moveTo(-24, -44); ctx.lineTo(-48, -48);
      ctx.moveTo(-26, -50); ctx.lineTo(-14, -70);
      ctx.moveTo(12, -20); ctx.lineTo(34, -64); ctx.moveTo(24, -44); ctx.lineTo(48, -48);
      ctx.moveTo(26, -50); ctx.lineTo(14, -70);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = '#ffffff';
      ctx.textBaseline = 'middle';
      ctx.font = '700 66px "Helvetica Neue", Arial, sans-serif';
      ctx.fillText('luckin coffee', 238, 96);
      ctx.font = 'bold 62px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.fillText('瑞幸咖啡', 240, 176);
    } else if (id === 'heytea') {
      ctx.fillStyle = '#fafafa';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#18181b';
      ctx.lineWidth = 8;
      ctx.strokeRect(12, 12, w - 24, h - 24);
      ctx.save();
      ctx.translate(142, 132);
      ctx.strokeStyle = '#18181b';
      ctx.fillStyle = '#18181b';
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.arc(-8, -14, 48, Math.PI * 0.72, Math.PI * 1.92);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(-20, -28, 32, Math.PI * 0.9, Math.PI * 2.05);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(20, 8); ctx.lineTo(54, -4); ctx.lineTo(44, 44); ctx.lineTo(14, 40);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-2, 18); ctx.quadraticCurveTo(10, 26, 20, 16);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = '#18181b';
      ctx.textBaseline = 'middle';
      ctx.font = '800 84px "Helvetica Neue", Arial, sans-serif';
      ctx.fillText('HEYTEA', 250, 102);
      ctx.font = '600 66px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.fillText('喜 茶', 660, 104);
      ctx.font = '500 28px Arial, sans-serif';
      ctx.fillStyle = '#52525b';
      ctx.fillText('INSPIRATION OF TEA', 254, 182);
    } else {
      ctx.fillStyle = '#da291c';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ffc72c';
      ctx.fillRect(0, h - 16, w, 16);
      ctx.strokeStyle = '#ffc72c';
      ctx.lineWidth = 18;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(64, 194);
      ctx.quadraticCurveTo(96, 26, 130, 152);
      ctx.quadraticCurveTo(164, 26, 196, 194);
      ctx.stroke();

      ctx.fillStyle = '#ffc72c';
      ctx.textBaseline = 'middle';
      ctx.font = '900 72px "Arial Black", sans-serif';
      ctx.fillText("McDonald's", 242, 98);
      ctx.font = 'bold 68px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.fillText('麦 当 劳', 246, 180);
    }
  });
}

function makeAwningTexture(id) {
  return makeCanvasTex(512, 256, (ctx, w, h) => {
    if (id === 'kfc') {
      const stripes = 8;
      const sw = w / stripes;
      for (let i = 0; i < stripes; i++) {
        ctx.fillStyle = i % 2 === 0 ? '#e4002b' : '#ffffff';
        ctx.fillRect(i * sw, 0, sw + 1, h);
      }
      ctx.fillStyle = '#b91c1c';
      ctx.fillRect(0, h - 22, w, 22);
    } else if (id === 'luckin') {
      ctx.fillStyle = '#1e3a8a';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#2563eb';
      for (let i = 0; i < 16; i += 2) ctx.fillRect(i * 32, 0, 16, h);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, h - 24, w, 12);
    } else if (id === 'heytea') {
      ctx.fillStyle = '#27272a';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#e5e5e5';
      ctx.fillRect(0, h - 14, w, 6);
    } else {
      ctx.fillStyle = '#da291c';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ffc72c';
      ctx.fillRect(0, h - 28, w, 28);
      ctx.fillStyle = '#b91c1c';
      for (let i = 0; i < 8; i++) ctx.fillRect(i * 64, 0, 10, h - 28);
    }
  });
}

function makeWindowTexture(tint, warm) {
  return makeCanvasTex(512, 512, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, warm);
    g.addColorStop(0.65, tint);
    g.addColorStop(1, '#2c2520');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    for (const lx of [128, 256, 384]) {
      ctx.strokeStyle = 'rgba(30,25,20,0.65)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(lx, 0); ctx.lineTo(lx, 90);
      ctx.stroke();
      const rg = ctx.createRadialGradient(lx, 104, 6, lx, 104, 72);
      rg.addColorStop(0, 'rgba(255,248,210,0.95)');
      rg.addColorStop(0.4, 'rgba(255,214,135,0.45)');
      rg.addColorStop(1, 'rgba(255,190,100,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(lx - 72, 32, 144, 144);
    }
    ctx.fillStyle = 'rgba(40,32,26,0.42)';
    ctx.fillRect(0, h * 0.68, w, h * 0.32);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.moveTo(50, 0); ctx.lineTo(130, 0); ctx.lineTo(20, h); ctx.lineTo(-40, h);
    ctx.closePath();
    ctx.fill();
  });
}

function makeStoneTexture() {
  return makeCanvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#e7e5e0';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 420; i++) {
      const x = (i * 73) % w;
      const y = (i * 137) % h;
      const r = 1 + (i % 4);
      ctx.fillStyle = i % 3 === 0 ? '#d6d3cb' : (i % 3 === 1 ? '#b8b5ad' : '#f4f2ed');
      ctx.fillRect(x, y, r, r);
    }
  });
}

function makePickupBadgeTex(bg, fg, label) {
  return makeCanvasTex(512, 128, (ctx, w, h) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 48px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillText(label, w / 2, h / 2 + 2);
  });
}

function buildKfcBucketRooftop(glowMats) {
  const pivot = new THREE.Group();
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(1.15, 1.28, 0.32, 24),
    new THREE.MeshStandardMaterial({ color: 0xe4002b, roughness: 0.4 })
  );
  base.position.y = 0.16;
  pivot.add(base);

  const spinner = new THREE.Group();
  spinner.position.y = 0.32;
  pivot.add(spinner);

  const bucketTex = makeCanvasTex(512, 256, (ctx, w, h) => {
    const n = 10;
    const sw = w / n;
    for (let i = 0; i < n; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#e4002b' : '#ffffff';
      ctx.fillRect(i * sw, 0, sw + 1, h);
    }
    ctx.fillStyle = '#e4002b';
    ctx.fillRect(0, 88, w, 76);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 58px "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('KFC', w * 0.25, 128);
    ctx.fillText('KFC', w * 0.75, 128);
  });

  const bucketMat = new THREE.MeshStandardMaterial({
    map: bucketTex,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: bucketTex,
    emissiveIntensity: 0.15,
    roughness: 0.35,
  });
  glowMats.push(bucketMat);

  const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.72, 1.58, 24), bucketMat);
  bucket.position.y = 0.79;
  bucket.castShadow = true;
  spinner.add(bucket);

  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.95, 0.08, 10, 24),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 })
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 1.58;
  spinner.add(rim);

  const fryMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.75 });
  const boneMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.6 });
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const leg = new THREE.Group();
    const meat = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), fryMat);
    meat.scale.set(1.0, 1.35, 0.9);
    const bone = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.42, 8), boneMat);
    bone.position.y = 0.44;
    leg.add(meat, bone);
    leg.position.set(Math.cos(a) * 0.42, 1.56, Math.sin(a) * 0.42);
    leg.rotation.set(0.38 * Math.sin(a), a, -0.38 * Math.cos(a));
    spinner.add(leg);
  }

  bucket.onBeforeRender = () => {
    spinner.rotation.y = performance.now() * 0.00085;
  };
  return pivot;
}

function buildMcdArchesRooftop(glowMats) {
  const group = new THREE.Group();
  const base = new THREE.Mesh(
    new THREE.BoxGeometry(3.4, 0.34, 1.1),
    new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.45 })
  );
  base.position.y = 0.17;
  group.add(base);

  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xffc72c,
    emissive: 0xffa800,
    emissiveIntensity: 0.22,
    metalness: 0.55,
    roughness: 0.24,
  });
  glowMats.push(goldMat);

  const archGeo = new THREE.TorusGeometry(0.92, 0.16, 14, 32, Math.PI);
  for (const offsetX of [-0.68, 0.68]) {
    const arch = new THREE.Mesh(archGeo, goldMat);
    arch.scale.set(0.76, 1.62, 1.0);
    arch.position.set(offsetX, 0.32, 0);
    arch.castShadow = true;
    group.add(arch);
  }
  return group;
}

const THEMES = {
  kfc: {
    wall: 0xf8f5f2, accent: 0xe4002b, trim: 0x222222,
    winTint: '#d48b54', winWarm: '#ffe6b8',
    counterBody: 0xffffff, counterTop: 0xf1f5f9, counterStrip: 0xe4002b,
    badgeBg: '#e4002b', badgeFg: '#ffffff', badgeText: 'KFC 取餐处',
  },
  luckin: {
    wall: 0xf8fafc, accent: 0x1e3a8a, trim: 0x1e3a8a,
    winTint: '#c8a986', winWarm: '#ffefd0',
    counterBody: 0x1e3a8a, counterTop: 0xffffff, counterStrip: 0x3b82f6,
    badgeBg: '#1e3a8a', badgeFg: '#ffffff', badgeText: '瑞幸自提台',
  },
  heytea: {
    wall: 0xf3f0e8, accent: 0xd6d3cb, trim: 0x18181b,
    winTint: '#b9a790', winWarm: '#fff2d6',
    counterBody: 0xe7e5e0, counterTop: 0xd6d3cb, counterStrip: 0x18181b,
    badgeBg: '#18181b', badgeFg: '#fafafa', badgeText: 'HEYTEA 取茶口',
  },
  mcdonalds: {
    wall: 0xda291c, accent: 0xffc72c, trim: 0x27272a,
    winTint: '#cf8f53', winWarm: '#ffe8b5',
    counterBody: 0xda291c, counterTop: 0xffc72c, counterStrip: 0x27272a,
    badgeBg: '#ffc72c', badgeFg: '#991b1b', badgeText: '麦当劳取餐处',
  },
};

export function createBrandStores(scene, colliders) {
  const interactiveShops = [];
  const signMats = [];
  const windowMats = [];
  const glowMats = [];
  const nightLights = [];
  const stoneTex = makeStoneTexture();

  for (const store of BRAND_STORES) {
    const theme = THEMES[store.id];
    const isEW = store.facing === 'W' || store.facing === 'E';
    const localW = isEW ? store.d : store.w;
    const localD = isEW ? store.w : store.d;
    const h = store.h;

    const root = new THREE.Group();
    root.name = `brand_store_${store.id}`;
    root.position.set(store.x, 0, store.z);
    root.rotation.y = FACING_ROT[store.facing] || 0;

    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(localW + 0.36, 0.18, localD + 0.36),
      new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.85 })
    );
    plinth.position.y = 0.09;
    plinth.receiveShadow = true;
    root.add(plinth);

    const wallMat = new THREE.MeshStandardMaterial({ color: theme.wall, roughness: 0.65 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(localW, h, localD), wallMat);
    body.position.y = h / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    root.add(body);

    const accentMat = new THREE.MeshStandardMaterial({ color: theme.accent, roughness: 0.45 });
    const trimMat = new THREE.MeshStandardMaterial({ color: theme.trim, roughness: 0.5, metalness: 0.2 });

    const roofFascia = new THREE.Mesh(
      new THREE.BoxGeometry(localW + 0.28, 0.44, localD + 0.28),
      store.id === 'heytea' ? trimMat : accentMat
    );
    roofFascia.position.y = h + 0.14;
    roofFascia.castShadow = true;
    root.add(roofFascia);

    if (store.id === 'kfc') {
      const band = new THREE.Mesh(new THREE.BoxGeometry(localW + 0.1, 0.55, localD + 0.1), accentMat);
      band.position.y = 3.65;
      root.add(band);
    } else if (store.id === 'luckin') {
      const upper = new THREE.Mesh(new THREE.BoxGeometry(localW + 0.06, 2.25, localD + 0.06), accentMat);
      upper.position.y = h - 1.12;
      root.add(upper);
    } else if (store.id === 'heytea') {
      const slatGeo = new THREE.BoxGeometry(0.14, h - 0.5, 0.12);
      for (let i = 0; i < 4; i++) {
        const sx = -localW / 2 + 0.35 + i * 0.28;
        const slat = new THREE.Mesh(slatGeo, accentMat);
        slat.position.set(sx, h / 2, localD / 2 + 0.04);
        root.add(slat);
      }
    } else if (store.id === 'mcdonalds') {
      const yellowBand = new THREE.Mesh(new THREE.BoxGeometry(localW + 0.12, 0.28, localD + 0.12), accentMat);
      yellowBand.position.y = 3.55;
      root.add(yellowBand);
    }

    const winTex = makeWindowTexture(theme.winTint, theme.winWarm);
    const winMat = new THREE.MeshStandardMaterial({
      map: winTex,
      emissive: new THREE.Color(0xffdfa6),
      emissiveMap: winTex,
      emissiveIntensity: 0.14,
      roughness: 0.18,
      metalness: 0.25,
    });
    windowMats.push(winMat);

    const winW = localW * 0.54;
    const winH = 2.65;
    const frontZ = localD / 2;

    const winFrame = new THREE.Mesh(new THREE.BoxGeometry(winW + 0.24, winH + 0.2, 0.14), trimMat);
    winFrame.position.set(-localW * 0.14, 0.18 + winH / 2, frontZ + 0.02);
    root.add(winFrame);

    const winGlass = new THREE.Mesh(new THREE.PlaneGeometry(winW, winH), winMat);
    winGlass.position.set(-localW * 0.14, 0.18 + winH / 2, frontZ + 0.1);
    root.add(winGlass);

    for (const side of [-1, 1]) {
      const sw = localD * 0.52;
      const sFrame = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.2, sw + 0.2), trimMat);
      sFrame.position.set(side * (localW / 2 + 0.02), 1.55, 0);
      root.add(sFrame);
      const sGlass = new THREE.Mesh(new THREE.PlaneGeometry(sw, 2.02), winMat);
      sGlass.position.set(side * (localW / 2 + 0.09), 1.55, 0);
      sGlass.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      root.add(sGlass);
    }

    const doorX = localW * 0.30;
    const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.72, 2.58, 0.14), trimMat);
    doorFrame.position.set(doorX, 1.47, frontZ + 0.02);
    root.add(doorFrame);
    const doorGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.52, 2.42), winMat);
    doorGlass.position.set(doorX, 1.47, frontZ + 0.1);
    root.add(doorGlass);
    const handle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.03, 0.72, 8),
      new THREE.MeshStandardMaterial({ color: 0xe5e7eb, metalness: 0.8, roughness: 0.2 })
    );
    handle.position.set(doorX - 0.52, 1.25, frontZ + 0.16);
    root.add(handle);

    const signTex = makeSignTexture(store.id);
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: signTex,
      emissiveIntensity: 0.28,
      roughness: 0.32,
    });
    signMats.push(signMat);

    const signW = localW * 0.88;
    const signH = 1.48;
    const signY = h - 0.96;
    const signBox = new THREE.Mesh(new THREE.BoxGeometry(signW + 0.18, signH + 0.16, 0.24), trimMat);
    signBox.position.set(0, signY, frontZ + 0.14);
    signBox.castShadow = true;
    root.add(signBox);

    const signFace = new THREE.Mesh(new THREE.PlaneGeometry(signW, signH), signMat);
    signFace.position.set(0, signY, frontZ + 0.27);
    root.add(signFace);

    const awningTex = makeAwningTexture(store.id);
    const awningMat = new THREE.MeshStandardMaterial({ map: awningTex, roughness: 0.6 });
    const awning = new THREE.Group();
    awning.position.set(0, 3.16, frontZ + 0.84);
    const slope = new THREE.Mesh(new THREE.BoxGeometry(localW * 0.92, 0.12, 1.72), awningMat);
    slope.rotation.x = 0.22;
    slope.castShadow = true;
    slope.receiveShadow = true;
    awning.add(slope);
    const valance = new THREE.Mesh(new THREE.BoxGeometry(localW * 0.92, 0.26, 0.08), awningMat);
    valance.position.set(0, -0.24, 0.82);
    awning.add(valance);
    root.add(awning);

    const ledMat = new THREE.MeshStandardMaterial({
      color: 0xfff7ed,
      emissive: 0xffd599,
      emissiveIntensity: 0.2,
    });
    glowMats.push(ledMat);
    const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(localW * 0.84, 0.06, 0.08), ledMat);
    ledStrip.position.set(0, 2.98, frontZ + 0.12);
    root.add(ledStrip);

    if (store.id === 'kfc') {
      const bucket = buildKfcBucketRooftop(glowMats);
      bucket.position.set(0, h + 0.36, 0.4);
      root.add(bucket);
    } else if (store.id === 'mcdonalds') {
      const arches = buildMcdArchesRooftop(glowMats);
      arches.position.set(0, h + 0.36, 0.4);
      root.add(arches);
    } else if (store.id === 'luckin') {
      const roofCube = new THREE.Mesh(
        new THREE.BoxGeometry(1.7, 1.1, 0.55),
        new THREE.MeshStandardMaterial({ color: 0x1e3a8a, emissive: 0x1d4ed8, emissiveIntensity: 0.2, roughness: 0.35 })
      );
      roofCube.position.set(0, h + 0.9, 0.4);
      glowMats.push(roofCube.material);
      root.add(roofCube);
    } else if (store.id === 'heytea') {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.9, 0.28), trimMat);
      frame.position.set(0, h + 0.8, 0.5);
      root.add(frame);
    }

    const counterDist = Math.hypot(store.counterPos.x - store.x, store.counterPos.z - store.z);
    const counterH = store.counterPos.y;
    const isHeytea = store.id === 'heytea';
    const counterBodyMat = new THREE.MeshStandardMaterial({
      color: theme.counterBody,
      map: isHeytea ? stoneTex : null,
      roughness: isHeytea ? 0.78 : 0.45,
    });
    const counterTopMat = new THREE.MeshStandardMaterial({
      color: theme.counterTop,
      map: isHeytea ? stoneTex : null,
      roughness: isHeytea ? 0.55 : 0.3,
    });

    const counterBody = new THREE.Mesh(new THREE.BoxGeometry(2.05, counterH - 0.08, 0.78), counterBodyMat);
    counterBody.position.set(0, (counterH - 0.08) / 2, counterDist);
    counterBody.castShadow = true;
    counterBody.receiveShadow = true;
    root.add(counterBody);

    const counterTop = new THREE.Mesh(new THREE.BoxGeometry(2.22, 0.08, 0.90), counterTopMat);
    counterTop.position.set(0, counterH - 0.04, counterDist);
    counterTop.castShadow = true;
    counterTop.receiveShadow = true;
    root.add(counterTop);

    const counterBadge = new THREE.Mesh(
      new THREE.PlaneGeometry(1.55, 0.38),
      new THREE.MeshStandardMaterial({
        map: makePickupBadgeTex(theme.badgeBg, theme.badgeFg, theme.badgeText),
        roughness: 0.4,
      })
    );
    counterBadge.position.set(0, counterH * 0.52, counterDist + 0.40);
    root.add(counterBadge);

    scene.add(root);

    if (Array.isArray(colliders)) {
      colliders.push({ x: store.x, z: store.z, radius: Math.max(store.w, store.d) * 0.50 });
    }

    interactiveShops.push({
      id: store.id,
      name: store.name,
      pos: store.pickupPos,
      awning,
      signMat,
    });
  }

  function setNightMode(isNight) {
    const night = Boolean(isNight);
    for (const m of signMats) m.emissiveIntensity = night ? 1.35 : 0.28;
    for (const m of windowMats) m.emissiveIntensity = night ? 1.15 : 0.14;
    for (const m of glowMats) m.emissiveIntensity = night ? 1.2 : 0.2;
  }

  return { stores: BRAND_STORES, interactiveShops, setNightMode };
}
