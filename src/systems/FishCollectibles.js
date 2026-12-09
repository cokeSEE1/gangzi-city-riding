import * as THREE from 'three';

function createFishGroup(isBonus = false) {
  const group = new THREE.Group();
  const baseColor = isBonus ? 0xf59e0b : 0xfbbf24;
  const emissiveColor = isBonus ? 0xd97706 : 0xb45309;

  const bodyMat = new THREE.MeshStandardMaterial({
    color: baseColor,
    emissive: emissiveColor,
    emissiveIntensity: isBonus ? 0.55 : 0.35,
    roughness: 0.26,
    metalness: 0.35,
    transparent: true,
    opacity: 1
  });

  // 流线型鱼身
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.24, 18, 14), bodyMat);
  body.scale.set(1.35, 0.78, 0.48);
  body.castShadow = true;
  group.add(body);

  // 三角燕尾
  const tailGeo = new THREE.ConeGeometry(0.18, 0.26, 3);
  tailGeo.rotateZ(Math.PI / 2);
  const tail = new THREE.Mesh(tailGeo, bodyMat);
  tail.scale.set(1.0, 1.0, 0.35);
  tail.position.set(-0.34, 0, 0);
  group.add(tail);

  // 背鳍
  const fin = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.14, 3), bodyMat);
  fin.position.set(0.02, 0.19, 0);
  fin.rotation.z = -0.35;
  group.add(fin);

  // 可爱小眼睛
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x1e293b, transparent: true, opacity: 1 });
  [-0.09, 0.09].forEach((z) => {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), eyeMat);
    eye.position.set(0.18, 0.05, z);
    group.add(eye);
  });

  // 柔和发光金色光圈
  const ringMat = new THREE.MeshBasicMaterial({
    color: isBonus ? 0xfef08a : 0xfde047,
    transparent: true,
    opacity: 0.65,
    side: THREE.DoubleSide
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.42, 28), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = -0.38;
  group.add(ring);

  if (isBonus) {
    group.scale.setScalar(1.22);
  }

  return { group, mats: [bodyMat, eyeMat, ringMat], ring };
}

export class FishManager {
  constructor(scene, colliders = [], fishSpots = null) {
    this.scene = scene;
    this.colliders = colliders;
    this.fishSpots = Array.isArray(fishSpots) && fishSpots.length > 0 ? fishSpots : null;
    this.items = [];
    this.count = 0;
    this.score = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.time = 0;

    this._spawnAll();
    this.total = this.items.length;
  }

  _spawnAll() {
    if (this.fishSpots) {
      for (const spot of this.fishSpots) {
        this._addFish(spot.x, spot.y ?? 0.75, spot.z, Boolean(spot.bonus));
      }
      return;
    }

    // 兜底：选 3 块可站立石头，在顶部生成高分奖励鱼干
    const stones = this.colliders.filter((c) => c.standable).slice(0, 3);
    stones.forEach((st) => {
      this._addFish(st.x, st.height + 0.65, st.z, true);
    });

    const ringCount = 12;
    for (let i = 0; i < ringCount; i++) {
      const ang = (i / ringCount) * Math.PI * 2;
      let fx = Math.cos(ang) * 14.5;
      let fz = Math.sin(ang) * 13.5;

      for (const c of this.colliders) {
        if (!c.standable && Math.hypot(fx - c.x, fz - c.z) < c.radius + 1.4) {
          fx *= 0.85;
          fz *= 0.85;
        }
      }
      this._addFish(fx, 0.65, fz, false);
    }
  }

  _addFish(x, y, z, isBonus) {
    const { group, mats, ring } = createFishGroup(isBonus);
    group.position.set(x, y, z);
    this.scene.add(group);
    this.items.push({
      group,
      mats,
      ring,
      basePos: new THREE.Vector3(x, y, z),
      baseScale: isBonus ? 1.22 : 1.0,
      isBonus,
      collected: false,
      popTimer: 0,
      phase: Math.random() * Math.PI * 2
    });
  }

  update(dt, playerPos, pickupRadius = 1.2) {
    this.time += dt;
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.combo = 0;
      }
    }

    let collectedNow = false;
    let collectedPos = null;

    for (const item of this.items) {
      if (!item.collected) {
        // 悬浮呼吸 + 优雅自转
        item.group.position.y = item.basePos.y + Math.sin(this.time * 2.8 + item.phase) * 0.14;
        item.group.rotation.y += dt * (item.isBonus ? 2.4 : 1.7);
        const rPulse = 1 + Math.sin(this.time * 4.0 + item.phase) * 0.12;
        item.ring.scale.set(rPulse, rPulse, 1);

        if (playerPos) {
          const dx = playerPos.x - item.group.position.x;
          const dy = (playerPos.y + 0.55) - item.group.position.y;
          const dz = playerPos.z - item.group.position.z;
          if (Math.hypot(dx, dy, dz) < pickupRadius) {
            item.collected = true;
            item.popTimer = 0.25;
            this.count += 1;
            this.combo = this.comboTimer > 0 ? Math.min(5, this.combo + 1) : 1;
            this.comboTimer = 5.0;
            this.score += (item.isBonus ? 200 : 100) * this.combo;
            collectedNow = true;
            collectedPos = item.group.position.clone();
          }
        }
      } else if (item.popTimer > 0) {
        item.popTimer = Math.max(0, item.popTimer - dt);
        const p = 1 - item.popTimer / 0.25;
        item.group.scale.setScalar(item.baseScale * (1 + p * 0.9));
        item.group.position.y += dt * 1.8;
        item.group.rotation.y += dt * 12.0;
        item.mats.forEach((m) => { m.opacity = Math.max(0, 1 - p); });
        if (item.popTimer <= 0) {
          item.group.visible = false;
        }
      }
    }

    return {
      collectedNow,
      collectedPos,
      count: this.count,
      total: this.total,
      combo: this.combo,
      score: this.score,
      allCollected: this.count >= this.total
    };
  }

  getRemainingPositions() {
    const out = [];
    for (let i = 0; i < this.items.length; i += 1) {
      const item = this.items[i];
      if (!item.collected) {
        out.push({ x: item.basePos.x, y: item.basePos.y, z: item.basePos.z, bonus: item.isBonus });
      }
    }
    return out;
  }

  reset() {
    this.count = 0;
    this.score = 0;
    this.combo = 0;
    this.comboTimer = 0;
    for (const item of this.items) {
      item.collected = false;
      item.popTimer = 0;
      item.group.visible = true;
      item.group.position.copy(item.basePos);
      item.group.scale.setScalar(item.baseScale);
      item.mats.forEach((m, idx) => { m.opacity = idx === 2 ? 0.65 : 1.0; });
    }
  }
}
