import * as THREE from 'three';

export const DELIVERY_CUSTOMERS = [
  { id: 'sunshine_1', building: '阳光小区 1号楼', name: '小林', x: -41.5, z: -17.0, faceYaw: Math.PI / 2, shirt: 0x3b82f6, hair: 0x1e293b, thanks: '谢谢刚子骑手！热乎着呢！⭐' },
  { id: 'sunshine_2', building: '阳光小区 2号楼', name: '阿美', x: -41.5, z: 17.0, faceYaw: Math.PI / 2, shirt: 0xf472b6, hair: 0x451a03, thanks: '刚子送得好快！五星好评！⭐' },
  { id: 'star_a', building: '星河公寓 A座', name: '陈同学', x: -17.0, z: -41.5, faceYaw: 0, shirt: 0x10b981, hair: 0x0f172a, thanks: '救命外卖到了！刚子最棒！' },
  { id: 'star_b', building: '星河公寓 B座', name: '周小姐', x: 17.0, z: -41.5, faceYaw: 0, shirt: 0xa855f7, hair: 0x78350f, thanks: '太可爱啦！奖励小鱼干！🐟' },
  { id: 'tech_1', building: '科创大厦 1号楼', name: '张工', x: 41.5, z: 17.0, faceYaw: -Math.PI / 2, shirt: 0x0ea5e9, hair: 0x1e293b, thanks: '续命咖啡准时送达！👍' },
  { id: 'tech_2', building: '科创大厦 2号楼', name: '李经理', x: 49.0, z: 41.5, faceYaw: Math.PI, shirt: 0x6366f1, hair: 0x334155, thanks: '效率满分！金牌小猫骑手！' },
  { id: 'garden_3', building: '绿荫花园 3栋', name: '王阿姨', x: -17.0, z: 41.5, faceYaw: Math.PI, shirt: 0xf59e0b, hair: 0x475569, thanks: '乖猫咪辛苦啦，路上慢点骑！' },
  { id: 'harbor_5', building: '滨海雅苑 5栋', name: '小宇', x: 17.0, z: 41.5, faceYaw: Math.PI, shirt: 0xef4444, hair: 0x18181b, thanks: '哇是小猫送的外卖！好帅！' },
];

const CELEBRATE_DURATION = 4.0;
const LOOK_RANGE_SQ = 18 * 18;

function normalizeAngle(rad) {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function renderLabelCanvas(canvas, text, mode = 'idle') {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const isWaiting = mode === 'waiting';
  const isCelebrate = mode === 'celebrate';
  const bg = isWaiting
    ? 'rgba(245, 158, 11, 0.95)'
    : isCelebrate
      ? 'rgba(16, 185, 129, 0.94)'
      : 'rgba(15, 23, 42, 0.78)';
  const border = isWaiting
    ? '#fef08a'
    : isCelebrate
      ? '#a7f3d0'
      : 'rgba(255, 255, 255, 0.35)';
  const fg = isWaiting ? '#1e1b4b' : '#f8fafc';

  drawRoundedRect(ctx, 14, 18, w - 28, h - 36, 36);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = isWaiting ? 6 : 3.5;
  ctx.strokeStyle = border;
  ctx.stroke();

  ctx.font = 'bold 34px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = fg;
  const prefix = isWaiting ? '👋 ' : isCelebrate ? '⭐ ' : '';
  ctx.fillText(`${prefix}${text}`, w / 2, h / 2 + 2, w - 68);
}

export class CustomerManager {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.root.name = 'DeliveryCustomersRoot';
    this.scene.add(this.root);

    this.customers = new Map();
    this.list = [];
    this._time = 0;
    this._disposed = false;

    this._sharedGeos = this._createSharedGeometries();
    this._sharedMats = this._createSharedMaterials();
    this._ownedMats = [];
    this._ownedTextures = [];

    DELIVERY_CUSTOMERS.forEach((cfg, index) => {
      const customer = this._buildCustomer(cfg, index);
      this.customers.set(cfg.id, customer);
      this.list.push(customer);
      this.root.add(customer.root);
    });
  }

  _createSharedGeometries() {
    return {
      head: new THREE.SphereGeometry(0.28, 16, 14),
      hairCap: new THREE.SphereGeometry(0.295, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58),
      hairBang: new THREE.BoxGeometry(0.38, 0.09, 0.14),
      eye: new THREE.SphereGeometry(0.036, 10, 8),
      eyeShine: new THREE.SphereGeometry(0.013, 6, 6),
      cheek: new THREE.SphereGeometry(0.038, 8, 6),
      torso: new THREE.CylinderGeometry(0.21, 0.25, 0.66, 14),
      collar: new THREE.TorusGeometry(0.14, 0.032, 8, 16),
      arm: new THREE.CapsuleGeometry(0.075, 0.34, 6, 10),
      hand: new THREE.SphereGeometry(0.078, 10, 8),
      leg: new THREE.CapsuleGeometry(0.085, 0.36, 6, 10),
      shoe: new THREE.BoxGeometry(0.16, 0.1, 0.24),
      shadow: new THREE.CircleGeometry(0.46, 20),
      waitRingOuter: new THREE.RingGeometry(0.68, 0.92, 32),
      waitRingInner: new THREE.CircleGeometry(0.68, 28),
    };
  }

  _createSharedMaterials() {
    return {
      skin: new THREE.MeshStandardMaterial({ color: 0xffd7b5, roughness: 0.72, metalness: 0.02 }),
      eye: new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.2 }),
      eyeShine: new THREE.MeshBasicMaterial({ color: 0xffffff }),
      cheek: new THREE.MeshBasicMaterial({ color: 0xfb7185, transparent: true, opacity: 0.45 }),
      collar: new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.8 }),
      pants: new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.85 }),
      shoe: new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.75 }),
      shadow: new THREE.MeshBasicMaterial({
        color: 0x000000,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      }),
    };
  }

  _buildCustomer(cfg, index) {
    const g = this._sharedGeos;
    const m = this._sharedMats;

    const shirtMat = new THREE.MeshStandardMaterial({ color: cfg.shirt, roughness: 0.75, metalness: 0.05 });
    const hairMat = new THREE.MeshStandardMaterial({ color: cfg.hair, roughness: 0.8 });
    const waitRingMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const waitDiscMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this._ownedMats.push(shirtMat, hairMat, waitRingMat, waitDiscMat);

    const root = new THREE.Group();
    root.name = `Customer_${cfg.id}`;
    root.position.set(cfg.x, 0, cfg.z);
    root.rotation.y = cfg.faceYaw;

    const shadow = new THREE.Mesh(g.shadow, m.shadow);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.02;
    root.add(shadow);

    const waitRingGroup = new THREE.Group();
    waitRingGroup.position.y = 0.035;
    waitRingGroup.visible = false;
    const outerRing = new THREE.Mesh(g.waitRingOuter, waitRingMat);
    outerRing.rotation.x = -Math.PI / 2;
    const innerDisc = new THREE.Mesh(g.waitRingInner, waitDiscMat);
    innerDisc.rotation.x = -Math.PI / 2;
    waitRingGroup.add(outerRing, innerDisc);
    root.add(waitRingGroup);

    const body = new THREE.Group();
    root.add(body);

    const leftLegPivot = new THREE.Group();
    leftLegPivot.position.set(0.11, 0.56, 0);
    const rightLegPivot = new THREE.Group();
    rightLegPivot.position.set(-0.11, 0.56, 0);

    for (const pivot of [leftLegPivot, rightLegPivot]) {
      const leg = new THREE.Mesh(g.leg, m.pants);
      leg.position.y = -0.25;
      leg.castShadow = true;
      const shoe = new THREE.Mesh(g.shoe, m.shoe);
      shoe.position.set(0, -0.51, 0.04);
      shoe.castShadow = true;
      pivot.add(leg, shoe);
      body.add(pivot);
    }

    const torso = new THREE.Mesh(g.torso, shirtMat);
    torso.position.y = 0.91;
    torso.castShadow = true;
    body.add(torso);

    const collar = new THREE.Mesh(g.collar, m.collar);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 1.24;
    body.add(collar);

    const leftArmPivot = new THREE.Group();
    leftArmPivot.position.set(0.29, 1.18, 0);
    const leftArm = new THREE.Mesh(g.arm, shirtMat);
    leftArm.position.y = -0.22;
    leftArm.castShadow = true;
    const leftHand = new THREE.Mesh(g.hand, m.skin);
    leftHand.position.y = -0.45;
    leftArmPivot.add(leftArm, leftHand);
    body.add(leftArmPivot);

    const rightArmPivot = new THREE.Group();
    rightArmPivot.position.set(-0.29, 1.18, 0);
    const rightArm = new THREE.Mesh(g.arm, shirtMat);
    rightArm.position.y = -0.22;
    rightArm.castShadow = true;
    const rightHand = new THREE.Mesh(g.hand, m.skin);
    rightHand.position.y = -0.45;
    const handAnchor = new THREE.Group();
    handAnchor.name = `HandAnchor_${cfg.id}`;
    handAnchor.position.set(0, -0.5, 0.08);
    rightArmPivot.add(rightArm, rightHand, handAnchor);
    body.add(rightArmPivot);

    const headGroup = new THREE.Group();
    headGroup.position.y = 1.48;
    body.add(headGroup);

    const head = new THREE.Mesh(g.head, m.skin);
    head.castShadow = true;
    headGroup.add(head);

    const hairCap = new THREE.Mesh(g.hairCap, hairMat);
    hairCap.position.y = 0.02;
    hairCap.rotation.x = -0.18;
    hairCap.castShadow = true;
    headGroup.add(hairCap);

    const hairBang = new THREE.Mesh(g.hairBang, hairMat);
    hairBang.position.set(0, 0.16, 0.21);
    hairBang.rotation.x = 0.25;
    headGroup.add(hairBang);

    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(g.eye, m.eye);
      eye.position.set(side * 0.1, 0.02, 0.25);
      const shine = new THREE.Mesh(g.eyeShine, m.eyeShine);
      shine.position.set(side * 0.1 + 0.012, 0.036, 0.278);
      const cheek = new THREE.Mesh(g.cheek, m.cheek);
      cheek.position.set(side * 0.16, -0.05, 0.215);
      cheek.scale.set(1.2, 0.65, 0.5);
      headGroup.add(eye, shine, cheek);
    }

    const labelText = `${cfg.building} · ${cfg.name}`;
    const labelCanvas = document.createElement('canvas');
    labelCanvas.width = 512;
    labelCanvas.height = 112;
    renderLabelCanvas(labelCanvas, labelText, 'idle');

    const labelTexture = new THREE.CanvasTexture(labelCanvas);
    labelTexture.colorSpace = THREE.SRGBColorSpace;
    labelTexture.minFilter = THREE.LinearFilter;
    this._ownedTextures.push(labelTexture);

    const labelMat = new THREE.SpriteMaterial({
      map: labelTexture,
      transparent: true,
      depthTest: true,
      depthWrite: false,
    });
    this._ownedMats.push(labelMat);

    const labelSprite = new THREE.Sprite(labelMat);
    labelSprite.position.set(0, 2.28, 0);
    labelSprite.scale.set(2.55, 0.56, 1);
    root.add(labelSprite);

    return {
      ...cfg,
      state: 'idle',
      phase: index * 0.85,
      celebrateTimer: 0,
      heldFood: null,
      root,
      body,
      torso,
      headGroup,
      leftArmPivot,
      rightArmPivot,
      leftLegPivot,
      rightLegPivot,
      handAnchor,
      shadow,
      waitRingGroup,
      waitRingMat,
      waitDiscMat,
      labelSprite,
      labelCanvas,
      labelTexture,
      labelText,
      labelMode: 'idle',
    };
  }

  _setLabelMode(c, mode) {
    if (c.labelMode === mode) return;
    c.labelMode = mode;
    renderLabelCanvas(c.labelCanvas, c.labelText, mode);
    c.labelTexture.needsUpdate = true;
    const scaleMult = mode === 'waiting' ? 1.15 : mode === 'celebrate' ? 1.08 : 1.0;
    c.labelSprite.scale.set(2.55 * scaleMult, 0.56 * scaleMult, 1);
  }

  _clearHeldFood(c) {
    if (!c.heldFood) return;
    c.handAnchor.remove(c.heldFood);
    c.heldFood = null;
  }

  setWaitingCustomer(customerId) {
    if (this._disposed) return;
    for (const c of this.list) {
      if (c.id === customerId) {
        if (c.state === 'celebrate') {
          this._clearHeldFood(c);
          c.celebrateTimer = 0;
        }
        c.state = 'waiting';
        c.waitRingGroup.visible = true;
        this._setLabelMode(c, 'waiting');
      } else if (c.state !== 'celebrate') {
        c.state = 'idle';
        c.waitRingGroup.visible = false;
        this._setLabelMode(c, 'idle');
      } else {
        c.waitRingGroup.visible = false;
      }
    }
  }

  deliverFoodToCustomer(customerId, foodMesh) {
    if (this._disposed) return false;
    const c = this.customers.get(customerId);
    if (!c) return false;

    this._clearHeldFood(c);

    if (foodMesh) {
      if (foodMesh.parent) foodMesh.parent.remove(foodMesh);
      foodMesh.position.set(0, 0, 0);
      foodMesh.rotation.set(0, 0, 0);
      c.handAnchor.add(foodMesh);
      c.heldFood = foodMesh;
    }

    c.state = 'celebrate';
    c.celebrateTimer = CELEBRATE_DURATION;
    c.waitRingGroup.visible = false;
    this._setLabelMode(c, 'celebrate');
    return true;
  }

  getCustomer(customerId) {
    return this.customers.get(customerId) || null;
  }

  update(dt, playerPos) {
    if (this._disposed) return;
    const delta = Math.min(Math.max(dt || 0, 0), 0.1);
    this._time += delta;
    const t = this._time;
    const lerpAlpha = Math.min(1, delta * 10);

    for (const c of this.list) {
      const p = t + c.phase;

      let targetHeadYaw = 0;
      if (playerPos) {
        const dx = playerPos.x - c.x;
        const dz = playerPos.z - c.z;
        const distSq = dx * dx + dz * dz;
        if (distSq > 0.01 && distSq < LOOK_RANGE_SQ) {
          const relYaw = normalizeAngle(Math.atan2(dx, dz) - c.faceYaw);
          if (Math.abs(relYaw) < 2.2) {
            targetHeadYaw = THREE.MathUtils.clamp(relYaw, -0.75, 0.75);
          }
        }
      }
      c.headGroup.rotation.y += (targetHeadYaw - c.headGroup.rotation.y) * Math.min(1, delta * 7);

      if (c.state === 'celebrate') {
        c.celebrateTimer -= delta;
        if (c.celebrateTimer <= 0) {
          this._clearHeldFood(c);
          c.celebrateTimer = 0;
          c.state = 'idle';
          this._setLabelMode(c, 'idle');
        }
      }

      if (c.state === 'celebrate') {
        const hopWave = Math.abs(Math.sin(t * 7.5 + c.phase));
        const jumpY = hopWave * 0.42;
        c.body.position.y = jumpY;
        c.body.scale.set(1 - hopWave * 0.05, 1 + hopWave * 0.08, 1 - hopWave * 0.05);

        const cheer = Math.sin(t * 14 + c.phase) * 0.25;
        c.rightArmPivot.rotation.z = THREE.MathUtils.lerp(c.rightArmPivot.rotation.z, -2.55 + cheer, lerpAlpha);
        c.rightArmPivot.rotation.x = THREE.MathUtils.lerp(c.rightArmPivot.rotation.x, -0.25, lerpAlpha);
        c.leftArmPivot.rotation.z = THREE.MathUtils.lerp(c.leftArmPivot.rotation.z, 2.55 - cheer, lerpAlpha);
        c.leftArmPivot.rotation.x = THREE.MathUtils.lerp(c.leftArmPivot.rotation.x, -0.25, lerpAlpha);

        const legKick = Math.sin(t * 7.5 + c.phase) * 0.28;
        c.leftLegPivot.rotation.x = legKick;
        c.rightLegPivot.rotation.x = -legKick;
        c.headGroup.rotation.z = Math.sin(t * 10 + c.phase) * 0.1;

        const shadowScale = 1 - jumpY * 0.65;
        c.shadow.scale.set(shadowScale, shadowScale, 1);
        c.labelSprite.position.y = 2.34 + jumpY * 0.65;
      } else if (c.state === 'waiting') {
        const bob = Math.abs(Math.sin(p * 3.6)) * 0.07;
        c.body.position.y = THREE.MathUtils.lerp(c.body.position.y, bob, lerpAlpha);
        c.body.scale.set(1, 1 + Math.sin(p * 3.6) * 0.025, 1);

        const wave = Math.sin(t * 10.5) * 0.42;
        c.rightArmPivot.rotation.z = THREE.MathUtils.lerp(c.rightArmPivot.rotation.z, -2.62 + wave, lerpAlpha);
        c.rightArmPivot.rotation.x = THREE.MathUtils.lerp(c.rightArmPivot.rotation.x, -0.35, lerpAlpha);

        c.leftArmPivot.rotation.z = THREE.MathUtils.lerp(c.leftArmPivot.rotation.z, 0.16, lerpAlpha);
        c.leftArmPivot.rotation.x = THREE.MathUtils.lerp(c.leftArmPivot.rotation.x, Math.sin(p * 3.6) * 0.12, lerpAlpha);
        c.leftLegPivot.rotation.x = THREE.MathUtils.lerp(c.leftLegPivot.rotation.x, 0, lerpAlpha);
        c.rightLegPivot.rotation.x = THREE.MathUtils.lerp(c.rightLegPivot.rotation.x, 0, lerpAlpha);
        c.headGroup.rotation.z = Math.sin(t * 5.25) * 0.08;

        const pulse = 1 + Math.sin(t * 5.0) * 0.14;
        c.waitRingGroup.scale.set(pulse, 1, pulse);
        c.waitRingGroup.rotation.y = t * 1.1;
        c.waitRingMat.opacity = 0.65 + Math.sin(t * 5.0) * 0.25;
        c.waitDiscMat.opacity = 0.14 + Math.sin(t * 5.0) * 0.08;

        c.shadow.scale.set(1, 1, 1);
        c.labelSprite.position.y = 2.36 + Math.sin(t * 4.0) * 0.08;
      } else {
        const breath = Math.sin(p * 2.1);
        c.body.position.y = THREE.MathUtils.lerp(c.body.position.y, breath * 0.018, lerpAlpha);
        c.body.scale.set(1 - breath * 0.012, 1 + breath * 0.018, 1 - breath * 0.012);

        const sway = Math.sin(p * 1.4) * 0.07;
        c.rightArmPivot.rotation.z = THREE.MathUtils.lerp(c.rightArmPivot.rotation.z, -0.09, lerpAlpha);
        c.rightArmPivot.rotation.x = THREE.MathUtils.lerp(c.rightArmPivot.rotation.x, sway, lerpAlpha);
        c.leftArmPivot.rotation.z = THREE.MathUtils.lerp(c.leftArmPivot.rotation.z, 0.09, lerpAlpha);
        c.leftArmPivot.rotation.x = THREE.MathUtils.lerp(c.leftArmPivot.rotation.x, -sway, lerpAlpha);

        c.leftLegPivot.rotation.x = THREE.MathUtils.lerp(c.leftLegPivot.rotation.x, 0, lerpAlpha);
        c.rightLegPivot.rotation.x = THREE.MathUtils.lerp(c.rightLegPivot.rotation.x, 0, lerpAlpha);
        c.headGroup.rotation.z = THREE.MathUtils.lerp(c.headGroup.rotation.z, Math.sin(p * 0.9) * 0.03, lerpAlpha);

        c.shadow.scale.set(1, 1, 1);
        c.labelSprite.position.y = THREE.MathUtils.lerp(c.labelSprite.position.y, 2.28, lerpAlpha);
      }
    }
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;

    for (const c of this.list) {
      this._clearHeldFood(c);
    }

    if (this.root.parent) {
      this.root.parent.remove(this.root);
    }

    Object.values(this._sharedGeos).forEach((geo) => geo.dispose());
    Object.values(this._sharedMats).forEach((mat) => mat.dispose());
    this._ownedMats.forEach((mat) => mat.dispose());
    this._ownedTextures.forEach((tex) => tex.dispose());

    this._ownedMats.length = 0;
    this._ownedTextures.length = 0;
    this.customers.clear();
    this.list.length = 0;
  }
}
