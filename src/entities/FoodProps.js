import * as THREE from 'three';

export const BRAND_MENUS = {
  kfc: ['香辣全家桶', '吮指原味鸡套餐', '劲脆鸡腿堡套餐'],
  luckin: ['生椰拿铁双杯', '冰美式 + 贝果', '丝绒拿铁套餐'],
  heytea: ['多肉葡萄芝士', '烤黑糖波波牛乳', '轻芝莓莓双杯'],
  mcdonalds: ['巨无霸大薯套餐', '麦辣鸡腿堡套餐', '麦乐鸡分享盒']
};

const texCache = new Map();

function getCanvasTex(key, w, h, drawFn) {
  if (texCache.has(key)) return texCache.get(key);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  drawFn(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  texCache.set(key, tex);
  return tex;
}

function mat(color, roughness = 0.7, metalness = 0.02, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
}

function drawGoldenArches(ctx, cx, cy, s) {
  ctx.save();
  ctx.strokeStyle = '#FFC72C';
  ctx.lineWidth = s * 0.16;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.44, cy + s * 0.36);
  ctx.bezierCurveTo(cx - s * 0.42, cy - s * 0.48, cx - s * 0.06, cy - s * 0.48, cx, cy + s * 0.18);
  ctx.bezierCurveTo(cx + s * 0.06, cy - s * 0.48, cx + s * 0.42, cy - s * 0.48, cx + s * 0.44, cy + s * 0.36);
  ctx.stroke();
  ctx.restore();
}

function drawDeerHead(ctx, cx, cy, s, color = '#FFFFFF') {
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.18, cy + s * 0.42);
  ctx.quadraticCurveTo(cx - s * 0.12, cy + s * 0.06, cx - s * 0.24, cy - s * 0.06);
  ctx.lineTo(cx + s * 0.18, cy - s * 0.18);
  ctx.quadraticCurveTo(cx + s * 0.34, cy - s * 0.16, cx + s * 0.34, cy - s * 0.04);
  ctx.quadraticCurveTo(cx + s * 0.24, cy + s * 0.04, cx + s * 0.12, cy + s * 0.05);
  ctx.quadraticCurveTo(cx + s * 0.14, cy + s * 0.26, cx + s * 0.18, cy + s * 0.42);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = s * 0.065;
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.06, cy - s * 0.14);
  ctx.quadraticCurveTo(cx - s * 0.2, cy - s * 0.42, cx - s * 0.36, cy - s * 0.46);
  ctx.moveTo(cx - s * 0.17, cy - s * 0.3);
  ctx.lineTo(cx - s * 0.1, cy - s * 0.46);
  ctx.moveTo(cx + s * 0.02, cy - s * 0.16);
  ctx.quadraticCurveTo(cx + s * 0.08, cy - s * 0.42, cx + s * 0.22, cy - s * 0.5);
  ctx.moveTo(cx + s * 0.08, cy - s * 0.33);
  ctx.lineTo(cx - s * 0.02, cy - s * 0.44);
  ctx.stroke();
  ctx.restore();
}

function createPaperBag({ w, h, d, color, handleColor, frontTex, foldedTop = false }) {
  const g = new THREE.Group();
  const baseMat = mat(color, 0.88);
  const darkMat = mat(new THREE.Color(color).multiplyScalar(0.72), 0.92);
  const frontMat = mat(0xffffff, 0.85, 0.02, { map: frontTex });
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    [baseMat, baseMat, darkMat, baseMat, frontMat, baseMat]
  );
  body.position.y = h / 2;
  g.add(body);

  const gussetMat = mat(new THREE.Color(color).multiplyScalar(0.84), 0.9);
  for (const s of [-1, 1]) {
    const crease = new THREE.Mesh(new THREE.BoxGeometry(0.002, h * 0.94, 0.004), gussetMat);
    crease.position.set(s * (w / 2 + 0.0005), h / 2, 0);
    g.add(crease);
  }

  if (foldedTop) {
    const cuff = new THREE.Mesh(new THREE.BoxGeometry(w + 0.004, 0.024, d * 0.55), baseMat);
    cuff.position.set(0, h - 0.006, 0.004);
    cuff.rotation.x = 0.22;
    g.add(cuff);
    const seal = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.018, 0.003), mat(0xda291c, 0.5));
    seal.position.set(0, h - 0.012, d * 0.28 + 0.006);
    g.add(seal);
  } else {
    const handleMat = mat(handleColor, 0.8);
    for (const s of [-1, 1]) {
      const handle = new THREE.Mesh(new THREE.TorusGeometry(w * 0.2, 0.0038, 8, 20, Math.PI), handleMat);
      handle.position.set(0, h - 0.004, s * (d * 0.36));
      g.add(handle);
    }
  }
  return g;
}

function createDrumstick() {
  const g = new THREE.Group();
  const crustMat = mat(0xc87424, 0.85);
  const crispMat = mat(0xdc8c34, 0.9);
  const boneMat = mat(0xf3e5c8, 0.6);

  const meat = new THREE.Mesh(new THREE.SphereGeometry(0.025, 14, 12), crustMat);
  meat.scale.set(1.0, 1.48, 0.96);
  meat.position.y = 0.044;
  g.add(meat);

  const bumps = [
    [0.014, 0.056, 0.01, 0.012],
    [-0.015, 0.048, 0.011, 0.013],
    [0.006, 0.066, -0.012, 0.012],
    [-0.01, 0.032, -0.013, 0.011],
    [0.013, 0.036, -0.008, 0.011]
  ];
  for (const [x, y, z, r] of bumps) {
    const b = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 1), crispMat);
    b.position.set(x, y, z);
    g.add(b);
  }

  const bone = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0065, 0.036, 10), boneMat);
  bone.position.y = 0.005;
  g.add(bone);

  for (const s of [-1, 1]) {
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.0065, 8, 8), boneMat);
    tip.position.set(s * 0.0045, -0.013, 0);
    g.add(tip);
  }
  return g;
}

function buildKFC() {
  const root = new THREE.Group();

  const bucketTex = getCanvasTex('kfc_bucket', 512, 256, (ctx, w, h) => {
    const stripes = 16;
    const sw = w / stripes;
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#C8102E' : '#FFFFFF';
      ctx.fillRect(i * sw, 0, sw + 1, h);
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, 26);
    ctx.fillStyle = '#C8102E';
    ctx.fillRect(0, h - 18, w, 18);

    for (const cx of [w * 0.25, w * 0.75]) {
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.roundRect(cx - 66, h * 0.24, 132, 130, 14);
      ctx.fill();
      ctx.strokeStyle = '#1A1A1A';
      ctx.lineWidth = 4;
      ctx.stroke();

      ctx.fillStyle = '#1A1A1A';
      ctx.beginPath();
      ctx.arc(cx, h * 0.42, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(cx, h * 0.4, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1A1A1A';
      ctx.fillRect(cx - 10, h * 0.37, 20, 4);
      ctx.beginPath();
      ctx.moveTo(cx - 9, h * 0.51);
      ctx.lineTo(cx + 9, h * 0.51);
      ctx.lineTo(cx, h * 0.56);
      ctx.fill();

      ctx.fillStyle = '#C8102E';
      ctx.font = '900 44px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('KFC', cx, h * 0.66);
    }
  });

  const bucket = new THREE.Group();
  bucket.position.set(-0.056, 0, -0.005);

  const tub = new THREE.Mesh(
    new THREE.CylinderGeometry(0.086, 0.065, 0.162, 28),
    [mat(0xffffff, 0.55, 0.02, { map: bucketTex }), mat(0x9a5418, 0.9), mat(0xeeeeee, 0.7)]
  );
  tub.position.y = 0.081;
  bucket.add(tub);

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.086, 0.0055, 10, 28), mat(0xfafafa, 0.45));
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.162;
  bucket.add(rim);

  const legConfigs = [
    [-0.03, 0.156, 0.018, 0.32, 0.25, 0.42],
    [0.032, 0.16, 0.012, 0.24, -0.3, -0.38],
    [0.0, 0.164, -0.026, -0.36, 0.6, 0.1]
  ];
  for (const [x, y, z, rx, ry, rz] of legConfigs) {
    const leg = createDrumstick();
    leg.position.set(x, y, z);
    leg.rotation.set(rx, ry, rz);
    bucket.add(leg);
  }
  root.add(bucket);

  const colaTex = getCanvasTex('kfc_cola', 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#C8102E';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, h * 0.34, w, h * 0.3);
    ctx.fillStyle = '#C8102E';
    ctx.font = '900 38px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('KFC', w * 0.25, h * 0.49);
    ctx.fillText('KFC', w * 0.75, h * 0.49);
  });

  const cup = new THREE.Group();
  cup.position.set(0.092, 0, 0.02);
  const cupBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.041, 0.029, 0.142, 24),
    mat(0xffffff, 0.45, 0.02, { map: colaTex })
  );
  cupBody.position.y = 0.071;
  cup.add(cupBody);

  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.043, 0.044, 0.011, 24), mat(0xf7f7f7, 0.35));
  lid.position.y = 0.146;
  cup.add(lid);

  const straw = new THREE.Mesh(new THREE.CylinderGeometry(0.0036, 0.0036, 0.078, 10), mat(0xd9142b, 0.3));
  straw.position.set(0.006, 0.184, 0.004);
  straw.rotation.z = -0.14;
  cup.add(straw);
  root.add(cup);

  return root;
}

function buildLuckin() {
  const root = new THREE.Group();

  const bagTex = getCanvasTex('luckin_bag', 512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#C89E6E';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#0022AB';
    ctx.beginPath();
    ctx.roundRect(w * 0.12, h * 0.18, w * 0.76, h * 0.62, 18);
    ctx.fill();
    drawDeerHead(ctx, w * 0.5, h * 0.43, 140, '#FFFFFF');
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 44px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('luckin coffee', w * 0.5, h * 0.68);
  });

  const bag = createPaperBag({
    w: 0.16,
    h: 0.205,
    d: 0.092,
    color: 0xc89e6e,
    handleColor: 0x0022ab,
    frontTex: bagTex
  });
  bag.position.set(-0.052, 0, -0.01);
  root.add(bag);

  const cupTex = getCanvasTex('luckin_cup', 512, 256, (ctx, w, h) => {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#0022AB';
    ctx.fillRect(0, h * 0.26, w, h * 0.48);
    for (const cx of [w * 0.25, w * 0.75]) {
      drawDeerHead(ctx, cx, h * 0.46, 58, '#FFFFFF');
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 18px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('luckin coffee', cx, h * 0.69);
    }
  });

  const cup = new THREE.Group();
  cup.position.set(0.086, 0, 0.022);

  const sleeve = new THREE.Mesh(
    new THREE.CylinderGeometry(0.040, 0.029, 0.138, 24),
    mat(0xffffff, 0.4, 0.02, { map: cupTex })
  );
  sleeve.position.y = 0.069;
  cup.add(sleeve);

  const coffee = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.036, 0.014, 24), mat(0x2b160b, 0.2));
  coffee.position.y = 0.134;
  cup.add(coffee);

  const iceMat = mat(0xe6f4ff, 0.12, 0.05, { transparent: true, opacity: 0.65 });
  for (const [x, z, r] of [[-0.011, 0.008, 0.4], [0.012, -0.006, 0.9], [0.0, 0.014, 0.2]]) {
    const ice = new THREE.Mesh(new THREE.BoxGeometry(0.013, 0.011, 0.013), iceMat);
    ice.position.set(x, 0.141, z);
    ice.rotation.set(r, r * 1.3, 0.2);
    cup.add(ice);
  }

  const lidMat = mat(0xffffff, 0.1, 0.05, { transparent: true, opacity: 0.34, depthWrite: false });
  const lidRim = new THREE.Mesh(new THREE.CylinderGeometry(0.043, 0.043, 0.01, 24), lidMat);
  lidRim.position.y = 0.141;
  cup.add(lidRim);

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(0.041, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
    lidMat
  );
  dome.scale.y = 0.62;
  dome.position.y = 0.145;
  cup.add(dome);

  const straw = new THREE.Mesh(new THREE.CylinderGeometry(0.0034, 0.0034, 0.095, 10), mat(0x0022ab, 0.3));
  straw.position.set(0.005, 0.184, 0.003);
  straw.rotation.z = -0.12;
  cup.add(straw);
  root.add(cup);

  return root;
}

function buildHeytea() {
  const root = new THREE.Group();

  const bagTex = getCanvasTex('heytea_bag', 512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#F6F1E7';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#181818';
    ctx.fillStyle = '#181818';
    ctx.lineWidth = 7;

    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.36, 42, 0.2, Math.PI * 1.75);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(w * 0.44, h * 0.42);
    ctx.lineTo(w * 0.56, h * 0.42);
    ctx.lineTo(w * 0.54, h * 0.48);
    ctx.lineTo(w * 0.46, h * 0.48);
    ctx.closePath();
    ctx.fill();

    ctx.font = '700 46px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('HEYTEA', w * 0.5, h * 0.59);
    ctx.font = '600 36px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('喜 茶', w * 0.5, h * 0.69);
  });

  const bag = createPaperBag({
    w: 0.162,
    h: 0.21,
    d: 0.092,
    color: 0xf6f1e7,
    handleColor: 0x1c1c1c,
    frontTex: bagTex
  });
  bag.position.set(-0.052, 0, -0.01);
  root.add(bag);

  const cup = new THREE.Group();
  cup.position.set(0.086, 0, 0.022);

  const pulp = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0325, 0.0295, 0.038, 24),
    mat(0x4b1852, 0.35)
  );
  pulp.position.y = 0.021;
  cup.add(pulp);

  const grapeMat = mat(0x360d3d, 0.25);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const berry = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 8), grapeMat);
    berry.position.set(Math.cos(a) * 0.018, 0.016 + (i % 2) * 0.012, Math.sin(a) * 0.018);
    cup.add(berry);
  }

  const tea = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0378, 0.0326, 0.068, 24),
    mat(0x824494, 0.3)
  );
  tea.position.y = 0.074;
  cup.add(tea);

  const cheese = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0398, 0.0379, 0.035, 24),
    mat(0xfff9ea, 0.55)
  );
  cheese.position.y = 0.1255;
  cup.add(cheese);

  const clearMat = mat(0xffffff, 0.08, 0.05, { transparent: true, opacity: 0.26, depthWrite: false });
  const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.0425, 0.0315, 0.148, 24), clearMat);
  shell.position.y = 0.074;
  cup.add(shell);

  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.009, 24), clearMat);
  lid.position.y = 0.15;
  cup.add(lid);

  const straw = new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.0042, 0.165, 10), mat(0x161616, 0.35));
  straw.position.set(0.006, 0.132, 0.004);
  straw.rotation.z = -0.11;
  cup.add(straw);
  root.add(cup);

  return root;
}

function createBigMac() {
  const g = new THREE.Group();
  const bunMat = mat(0xde9a52, 0.78);
  const pattyMat = mat(0x4b2615, 0.92);
  const cheeseMat = mat(0xffaa14, 0.45);
  const lettuceMat = mat(0x57a632, 0.8);

  const bottomBun = new THREE.Mesh(new THREE.CylinderGeometry(0.047, 0.045, 0.015, 22), bunMat);
  bottomBun.position.y = 0.0075;
  g.add(bottomBun);

  const patty1 = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.011, 22), pattyMat);
  patty1.position.y = 0.0205;
  g.add(patty1);

  const cheese1 = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.003, 0.078), cheeseMat);
  cheese1.position.y = 0.027;
  cheese1.rotation.y = 0.25;
  g.add(cheese1);

  const lettuce1 = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.0075, 8, 18), lettuceMat);
  lettuce1.rotation.x = Math.PI / 2;
  lettuce1.scale.z = 0.55;
  lettuce1.position.y = 0.0315;
  g.add(lettuce1);

  const midBun = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.011, 22), bunMat);
  midBun.position.y = 0.039;
  g.add(midBun);

  const patty2 = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.011, 22), pattyMat);
  patty2.position.y = 0.05;
  g.add(patty2);

  const cheese2 = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.003, 0.078), cheeseMat);
  cheese2.position.y = 0.0565;
  cheese2.rotation.y = 0.95;
  g.add(cheese2);

  const lettuce2 = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.0075, 8, 18), lettuceMat);
  lettuce2.rotation.x = Math.PI / 2;
  lettuce2.scale.z = 0.55;
  lettuce2.position.y = 0.061;
  g.add(lettuce2);

  const topBun = new THREE.Mesh(
    new THREE.SphereGeometry(0.047, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.5),
    mat(0xd7893b, 0.65)
  );
  topBun.scale.y = 0.52;
  topBun.position.y = 0.063;
  g.add(topBun);

  const seedMat = mat(0xfff1cc, 0.6);
  for (let i = 0; i < 12; i++) {
    const ring = i < 4 ? 0.015 : 0.031;
    const a = (i < 4 ? i / 4 : (i - 4) / 8) * Math.PI * 2 + 0.3;
    const seed = new THREE.Mesh(new THREE.SphereGeometry(0.0024, 6, 6), seedMat);
    seed.scale.set(1.5, 0.5, 0.9);
    const rNorm = ring / 0.047;
    const hY = Math.sqrt(Math.max(0, 1 - rNorm * rNorm)) * 0.047 * 0.52;
    seed.position.set(Math.cos(a) * ring, 0.0635 + hY, Math.sin(a) * ring);
    seed.rotation.y = a;
    g.add(seed);
  }
  return g;
}

function buildMcDonalds() {
  const root = new THREE.Group();

  const bagTex = getCanvasTex('mcd_bag', 512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#B88956';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#DA291C';
    ctx.beginPath();
    ctx.roundRect(w * 0.16, h * 0.22, w * 0.68, h * 0.56, 20);
    ctx.fill();
    drawGoldenArches(ctx, w * 0.5, h * 0.52, 210);
  });

  const bag = createPaperBag({
    w: 0.145,
    h: 0.2,
    d: 0.088,
    color: 0xb88956,
    handleColor: 0xb88956,
    frontTex: bagTex,
    foldedTop: true
  });
  bag.position.set(-0.072, 0, -0.018);
  root.add(bag);

  const friesGroup = new THREE.Group();
  friesGroup.position.set(0.056, 0, -0.028);

  const boxGeo = new THREE.CylinderGeometry(0.046, 0.033, 0.092, 4);
  boxGeo.rotateY(Math.PI / 4);
  const box = new THREE.Mesh(boxGeo, mat(0xda291c, 0.55));
  box.scale.set(1.16, 1, 0.58);
  box.position.y = 0.046;
  friesGroup.add(box);

  const mTex = getCanvasTex('mcd_m', 128, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    drawGoldenArches(ctx, w * 0.5, h * 0.52, 92);
  });
  const mBadge = new THREE.Mesh(
    new THREE.PlaneGeometry(0.038, 0.038),
    mat(0xffffff, 0.5, 0.02, { map: mTex, transparent: true })
  );
  mBadge.position.set(0, 0.045, 0.0175);
  mBadge.rotation.x = -0.058;
  friesGroup.add(mBadge);

  const fryColors = [0xffca38, 0xf4b626, 0xfad04c];
  const frySpecs = [
    [-0.024, 0.092, 0.005, 0.06, 0.18, 0.086],
    [-0.014, 0.102, -0.004, -0.08, 0.09, 0.098],
    [-0.004, 0.106, 0.004, 0.05, 0.02, 0.102],
    [0.007, 0.104, -0.005, -0.07, -0.05, 0.098],
    [0.017, 0.098, 0.004, 0.06, -0.14, 0.092],
    [0.025, 0.088, -0.003, -0.05, -0.22, 0.084],
    [-0.018, 0.096, 0.009, 0.14, 0.12, 0.088],
    [0.0, 0.1, 0.009, 0.13, -0.02, 0.092],
    [0.014, 0.094, -0.009, -0.14, -0.1, 0.088]
  ];
  frySpecs.forEach(([x, y, z, rx, rz, len], i) => {
    const fry = new THREE.Mesh(
      new THREE.BoxGeometry(0.008, len, 0.008),
      mat(fryColors[i % fryColors.length], 0.72)
    );
    fry.position.set(x, y, z);
    fry.rotation.set(rx, (i * 0.5) % 1.2, rz);
    friesGroup.add(fry);
  });
  root.add(friesGroup);

  const burger = createBigMac();
  burger.position.set(0.072, 0, 0.052);
  root.add(burger);

  return root;
}

const BUILDERS = {
  kfc: buildKFC,
  luckin: buildLuckin,
  heytea: buildHeytea,
  mcdonalds: buildMcDonalds
};

export function createFoodProp(brandId) {
  const key = BUILDERS[brandId] ? brandId : 'kfc';
  const group = BUILDERS[key]();
  group.name = `food_prop_${key}`;
  group.userData.brandId = key;
  group.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  return group;
}
