import * as THREE from 'three';

const PIGEON_COUNT = 14;
const HEART_POOL_SIZE = 32;

/**
 * 《刚子城市骑行 3D》城市双向生态联动系统
 * 1. 喷泉广场 14 只低模白鸽（3 个 InstancedMesh：躯干+左翼+右翼，PECK/TAKEOFF/CIRCLE/LAND 状态机）
 * 2. 巡游小巴礼让与互动（靠近或按 F 时柔和减速礼让、大灯闪烁 2 下、双音小喇叭回调）
 * 3. 5 家主题商铺门口反馈（遮阳棚弹性微弹、店招暖光脉冲、爱心/星芒粒子上浮）
 */
export class CityInteractions {
  constructor(scene, interactions = {}, callbacks = {}) {
    this.scene = scene;
    this.fountain = interactions.fountain || { center: { x: 14.0, z: -14.0 }, radius: 4.8 };
    this.buses = Array.isArray(interactions.buses) ? interactions.buses : [];
    this.shops = Array.isArray(interactions.shops) ? interactions.shops : [];

    this.onBusHonk = typeof callbacks.onBusHonk === 'function' ? callbacks.onBusHonk : null;
    this.onShopReact = typeof callbacks.onShopReact === 'function' ? callbacks.onShopReact : null;
    this.onPigeonsScatter = typeof callbacks.onPigeonsScatter === 'function' ? callbacks.onPigeonsScatter : null;

    this._elapsed = 0;
    this._dummy = new THREE.Object3D();
    this._pigeonScatterCooldown = 0;
    this._honkGlobalCooldown = 0;

    // 1. 构建 14 只低模白鸽（仅 3 Draw Calls）
    this._pigeons = [];
    this._buildPigeons();

    // 2. 小巴礼让状态表
    this._busStates = this.buses.map(() => ({
      yieldTimer: 0,
      cooldown: 0,
      flashTimer: 0,
    }));

    // 3. 商铺弹性与发光状态表
    this._shopStates = this.shops.map((s) => ({
      id: s.id,
      bounceTimer: 0,
      glowTimer: 0,
      cooldown: 0,
      baseScaleY: s.awning ? s.awning.scale.y : 1,
    }));

    // 4. 共用商铺爱心/星芒粒子池（1 Draw Call）
    this._hearts = [];
    this._buildHeartPool();
  }

  _buildPigeons() {
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.72 });
    const wingMat = new THREE.MeshStandardMaterial({ color: 0xdbe3ea, roughness: 0.68 });

    const bodyGeo = new THREE.SphereGeometry(0.13, 8, 6);
    bodyGeo.scale(0.75, 0.8, 1.35);

    const wingGeo = new THREE.BoxGeometry(0.24, 0.025, 0.14);
    // 将左翼原点移至翼根，绕 Z 轴翻折即可振翅
    const leftWingGeo = wingGeo.clone();
    leftWingGeo.translate(0.12, 0, 0);
    const rightWingGeo = wingGeo.clone();
    rightWingGeo.translate(-0.12, 0, 0);

    this._pigeonBodyInst = new THREE.InstancedMesh(bodyGeo, bodyMat, PIGEON_COUNT);
    this._pigeonWingLInst = new THREE.InstancedMesh(leftWingGeo, wingMat, PIGEON_COUNT);
    this._pigeonWingRInst = new THREE.InstancedMesh(rightWingGeo, wingMat, PIGEON_COUNT);

    this._pigeonBodyInst.castShadow = true;
    this._pigeonWingLInst.castShadow = false;
    this._pigeonWingRInst.castShadow = false;

    if (this.scene && typeof this.scene.add === 'function') {
      this.scene.add(this._pigeonBodyInst, this._pigeonWingLInst, this._pigeonWingRInst);
    }

    const cx = this.fountain.center.x;
    const cz = this.fountain.center.z;
    for (let i = 0; i < PIGEON_COUNT; i++) {
      const ang = (i / PIGEON_COUNT) * Math.PI * 2 + (i % 3) * 0.25;
      const r = 3.15 + (i % 4) * 0.42;
      const hx = cx + Math.cos(ang) * r;
      const hz = cz + Math.sin(ang) * r;
      this._pigeons.push({
        state: 'PECK', // PECK | TAKEOFF | CIRCLE | LAND
        x: hx,
        y: 0.26,
        z: hz,
        homeX: hx,
        homeZ: hz,
        yaw: ang + Math.PI * 0.5,
        orbitAngle: ang,
        orbitRadius: 4.0 + (i % 5) * 0.65,
        cruiseY: 3.6 + (i % 4) * 0.55,
        timer: 0,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  _buildHeartPool() {
    const geo = new THREE.OctahedronGeometry(0.16, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xff7b9c,
      emissive: 0xff4d79,
      emissiveIntensity: 0.65,
      roughness: 0.3,
    });
    this._heartInst = new THREE.InstancedMesh(geo, mat, HEART_POOL_SIZE);
    this._heartInst.castShadow = false;
    if (this.scene && typeof this.scene.add === 'function') {
      this.scene.add(this._heartInst);
    }
    for (let i = 0; i < HEART_POOL_SIZE; i++) {
      this._hearts.push({
        active: false,
        x: 0,
        y: -10,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 1.1,
      });
      this._dummy.position.set(0, -10, 0);
      this._dummy.scale.setScalar(0.0001);
      this._dummy.updateMatrix();
      this._heartInst.setMatrixAt(i, this._dummy.matrix);
    }
    this._heartInst.instanceMatrix.needsUpdate = true;
  }

  _emitHearts(x, y, z, count = 6) {
    let spawned = 0;
    for (let i = 0; i < this._hearts.length && spawned < count; i++) {
      const h = this._hearts[i];
      if (!h.active) {
        h.active = true;
        h.x = x + (Math.random() - 0.5) * 1.8;
        h.y = y + Math.random() * 0.6;
        h.z = z + (Math.random() - 0.5) * 1.8;
        h.vx = (Math.random() - 0.5) * 0.9;
        h.vy = 1.6 + Math.random() * 1.1;
        h.vz = (Math.random() - 0.5) * 0.9;
        h.life = 0;
        h.maxLife = 0.95 + Math.random() * 0.45;
        spawned += 1;
      }
    }
  }

  _scatterPigeons(force = false) {
    if (!force && this._pigeonScatterCooldown > 0) return false;
    let triggered = false;
    for (const p of this._pigeons) {
      if (p.state === 'PECK' || p.state === 'LAND') {
        p.state = 'TAKEOFF';
        p.timer = 0;
        triggered = true;
      }
    }
    if (triggered) {
      this._pigeonScatterCooldown = 5.2;
      if (this.onPigeonsScatter) {
        this.onPigeonsScatter(new THREE.Vector3(this.fountain.center.x, 1.5, this.fountain.center.z));
      }
    }
    return triggered;
  }

  _triggerBusYield(idx) {
    const bus = this.buses[idx];
    const st = this._busStates[idx];
    if (!bus?.group?.visible || !st || st.cooldown > 0) return false;
    st.yieldTimer = 2.5;
    st.flashTimer = 0.6;
    st.cooldown = 4.2;
    if (this.onBusHonk && this._honkGlobalCooldown <= 0) {
      this._honkGlobalCooldown = 0.7;
      const pos = bus?.group ? bus.group.position.clone() : new THREE.Vector3();
      this.onBusHonk(idx, pos, bus);
    }
    return true;
  }

  _triggerShop(idx, strong = false) {
    const shop = this.shops[idx];
    const st = this._shopStates[idx];
    if (!shop || !st) return false;
    if (!strong && st.cooldown > 0) return false;

    st.bounceTimer = 0.65;
    st.glowTimer = strong ? 2.2 : 1.5;
    st.cooldown = 3.0;
    this._emitHearts(shop.pos.x, 3.1, shop.pos.z, strong ? 10 : 5);
    if (this.onShopReact) {
      this.onShopReact(shop, strong);
    }
    return true;
  }

  /**
   * 刚子按 F 敲车铃时调用
   */
  triggerBell(pos) {
    if (!pos) return;
    // 1. 喷泉鸽群 12m 内惊起
    const fDist = Math.hypot(pos.x - this.fountain.center.x, pos.z - this.fountain.center.z);
    if (fDist <= 12.0) {
      this._scatterPigeons(false);
    }

    // 2. 巡游小巴与路网汽车 12m 内礼让鸣笛闪灯
    for (let i = 0; i < this.buses.length; i++) {
      const bus = this.buses[i];
      if (!bus?.group?.visible) continue;
      const bPos = bus.group.position;
      if (bPos && Math.abs((pos.y || 0) - bPos.y) < 5.5 && Math.hypot(pos.x - bPos.x, pos.z - bPos.z) <= 12.0) {
        this._triggerBusYield(i);
      }
    }

    // 3. 商铺 10m 内门口欢呼
    for (let i = 0; i < this.shops.length; i++) {
      const sp = this.shops[i].pos;
      if (Math.hypot(pos.x - sp.x, pos.z - sp.z) <= 10.0) {
        this._triggerShop(i, false);
      }
    }
  }

  /**
   * 刚子按 Q 喵喵叫时调用
   */
  triggerMeow(pos) {
    if (!pos) return;
    const fDist = Math.hypot(pos.x - this.fountain.center.x, pos.z - this.fountain.center.z);
    if (fDist <= 12.0) {
      this._scatterPigeons(false);
    }
    for (let i = 0; i < this.shops.length; i++) {
      const sp = this.shops[i].pos;
      if (Math.hypot(pos.x - sp.x, pos.z - sp.z) <= 9.0) {
        this._triggerShop(i, false);
      }
    }
  }

  /**
   * 送货任务送达某家商铺时触发强烈庆祝反馈
   */
  triggerDelivery(shopId) {
    const idx = this.shops.findIndex((s) => s.id === shopId);
    if (idx >= 0) {
      this._triggerShop(idx, true);
    }
  }

  update(dt, playerPos) {
    const safeDt = Math.min(Math.max(dt || 0, 0), 0.1);
    this._elapsed += safeDt;
    if (this._pigeonScatterCooldown > 0) {
      this._pigeonScatterCooldown = Math.max(0, this._pigeonScatterCooldown - safeDt);
    }
    if (this._honkGlobalCooldown > 0) {
      this._honkGlobalCooldown = Math.max(0, this._honkGlobalCooldown - safeDt);
    }

    // 1. 被动靠近检测（加入高度差校验，高空飞过不惊动地面鸽子和小巴）
    if (playerPos) {
      const fY = this.fountain.center.y ?? 0;
      const fDist = Math.hypot(playerPos.x - this.fountain.center.x, playerPos.z - this.fountain.center.z);
      if (fDist < 6.2 && Math.abs((playerPos.y || 0) - fY) < 5.5) {
        this._scatterPigeons(false);
      }
      for (let i = 0; i < this.buses.length; i++) {
        const bus = this.buses[i];
        if (!bus?.group?.visible) continue;
        const bPos = bus.group.position;
        if (bPos && Math.abs((playerPos.y || 0) - bPos.y) < 5.5 && Math.hypot(playerPos.x - bPos.x, playerPos.z - bPos.z) < 9.5) {
          this._triggerBusYield(i);
        }
      }
      for (let i = 0; i < this.shops.length; i++) {
        const sp = this.shops[i].pos;
        if (Math.abs((playerPos.y || 0) - (sp.y ?? 0)) < 5.5 && Math.hypot(playerPos.x - sp.x, playerPos.z - sp.z) < 6.0) {
          this._triggerShop(i, false);
        }
      }
    }

    // 2. 更新 14 只鸽子状态机与振翅矩阵
    this._updatePigeons(safeDt);

    // 3. 更新小巴礼让速度与前大灯闪烁
    this._updateBuses(safeDt);

    // 4. 更新商铺遮阳棚弹性与招牌暖光
    this._updateShops(safeDt);

    // 5. 更新爱心/星芒粒子池
    this._updateHearts(safeDt);
  }

  _updatePigeons(dt) {
    const cx = this.fountain.center.x;
    const cz = this.fountain.center.z;
    const d = this._dummy;

    for (let i = 0; i < this._pigeons.length; i++) {
      const p = this._pigeons[i];
      p.timer += dt;
      let wingFlap = 0.08;

      if (p.state === 'PECK') {
        // 地上轻微踱步与低头啄食
        const wobble = Math.sin(this._elapsed * 1.4 + p.phase) * 0.35;
        p.x = p.homeX + Math.cos(p.phase) * wobble;
        p.z = p.homeZ + Math.sin(p.phase) * wobble;
        p.y = 0.26;
        p.yaw += Math.sin(this._elapsed * 0.7 + p.phase) * dt * 0.4;
        wingFlap = 0.05;
      } else if (p.state === 'TAKEOFF') {
        const k = Math.min(1, p.timer / 0.65);
        p.orbitAngle += dt * 1.5;
        const targetX = cx + Math.cos(p.orbitAngle) * p.orbitRadius;
        const targetZ = cz + Math.sin(p.orbitAngle) * p.orbitRadius;
        p.x += (targetX - p.x) * Math.min(1, dt * 4.5);
        p.z += (targetZ - p.z) * Math.min(1, dt * 4.5);
        p.y = 0.26 + (p.cruiseY - 0.26) * (1 - (1 - k) * (1 - k));
        p.yaw = Math.atan2(-Math.sin(p.orbitAngle), Math.cos(p.orbitAngle));
        wingFlap = Math.sin(this._elapsed * 28.0 + p.phase) * 0.95;
        if (p.timer >= 0.65) {
          p.state = 'CIRCLE';
          p.timer = 0;
        }
      } else if (p.state === 'CIRCLE') {
        p.orbitAngle += dt * 1.45;
        p.x = cx + Math.cos(p.orbitAngle) * p.orbitRadius;
        p.z = cz + Math.sin(p.orbitAngle) * p.orbitRadius;
        p.y = p.cruiseY + Math.sin(this._elapsed * 3.0 + p.phase) * 0.25;
        p.yaw = Math.atan2(-Math.sin(p.orbitAngle), Math.cos(p.orbitAngle));
        wingFlap = Math.sin(this._elapsed * 20.0 + p.phase) * 0.72;
        if (p.timer >= 4.0) {
          p.state = 'LAND';
          p.timer = 0;
        }
      } else if (p.state === 'LAND') {
        const k = Math.min(1, p.timer / 1.15);
        p.x += (p.homeX - p.x) * Math.min(1, dt * 3.6);
        p.z += (p.homeZ - p.z) * Math.min(1, dt * 3.6);
        p.y = p.cruiseY * (1 - k) + 0.26 * k;
        p.yaw = Math.atan2(p.homeX - p.x, p.homeZ - p.z);
        wingFlap = Math.sin(this._elapsed * 14.0 + p.phase) * 0.38 * (1 - k * 0.6);
        if (k >= 1) {
          p.state = 'PECK';
          p.timer = 0;
        }
      }

      // 躯干实例
      d.position.set(p.x, p.y, p.z);
      d.rotation.set(p.state === 'PECK' ? Math.max(0, Math.sin(this._elapsed * 4.5 + p.phase)) * 0.35 : 0, p.yaw, 0);
      d.scale.setScalar(1);
      d.updateMatrix();
      this._pigeonBodyInst.setMatrixAt(i, d.matrix);

      // 左翼实例
      d.position.set(p.x, p.y + 0.03, p.z);
      d.rotation.set(0, p.yaw, wingFlap);
      d.updateMatrix();
      this._pigeonWingLInst.setMatrixAt(i, d.matrix);

      // 右翼实例
      d.position.set(p.x, p.y + 0.03, p.z);
      d.rotation.set(0, p.yaw, -wingFlap);
      d.updateMatrix();
      this._pigeonWingRInst.setMatrixAt(i, d.matrix);
    }

    this._pigeonBodyInst.instanceMatrix.needsUpdate = true;
    this._pigeonWingLInst.instanceMatrix.needsUpdate = true;
    this._pigeonWingRInst.instanceMatrix.needsUpdate = true;
  }

  _updateBuses(dt) {
    for (let i = 0; i < this.buses.length; i++) {
      const bus = this.buses[i];
      const st = this._busStates[i];
      if (!bus || !st) continue;

      if (st.cooldown > 0) st.cooldown = Math.max(0, st.cooldown - dt);

      if (st.yieldTimer > 0) {
        st.yieldTimer = Math.max(0, st.yieldTimer - dt);
        const target = bus.baseSpeed * 0.15;
        const nextSpeed = bus.getSpeed() + (target - bus.getSpeed()) * Math.min(1, dt * 6.0);
        bus.setSpeed(nextSpeed);
      }

      if (st.flashTimer > 0) {
        st.flashTimer = Math.max(0, st.flashTimer - dt);
        const blinkOn = Math.floor(st.flashTimer / 0.15) % 2 === 0;
        const nextIntensity = st.flashTimer > 0 ? (blinkOn ? 3.2 : 0.3) : null;
        if (typeof bus.setFlashIntensity === 'function') {
          bus.setFlashIntensity(nextIntensity);
        } else if (bus.headlightMat) {
          bus.headlightMat.emissiveIntensity = nextIntensity ?? 0.3;
        }
      }
    }
  }

  _updateShops(dt) {
    for (let i = 0; i < this.shops.length; i++) {
      const shop = this.shops[i];
      const st = this._shopStates[i];
      if (!shop || !st) continue;

      if (st.cooldown > 0) st.cooldown = Math.max(0, st.cooldown - dt);

      if (st.bounceTimer > 0 && shop.awning) {
        st.bounceTimer = Math.max(0, st.bounceTimer - dt);
        const k = st.bounceTimer / 0.65;
        shop.awning.scale.y = st.baseScaleY * (1 + Math.sin(k * Math.PI * 3.0) * 0.28 * k);
        if (st.bounceTimer <= 0) shop.awning.scale.y = st.baseScaleY;
      }

      if (st.glowTimer > 0 && shop.signMat) {
        st.glowTimer = Math.max(0, st.glowTimer - dt);
        const k = Math.min(1, st.glowTimer / 1.5);
        shop.signMat.emissive.setHex(0xffd27d);
        shop.signMat.emissiveIntensity = Math.sin(k * Math.PI) * 0.85;
        if (st.glowTimer <= 0) shop.signMat.emissiveIntensity = 0;
      }
    }
  }

  _updateHearts(dt) {
    const d = this._dummy;
    let dirty = false;
    for (let i = 0; i < this._hearts.length; i++) {
      const h = this._hearts[i];
      if (!h.active) continue;
      dirty = true;
      h.life += dt;
      if (h.life >= h.maxLife) {
        h.active = false;
        d.position.set(0, -10, 0);
        d.scale.setScalar(0.0001);
        d.updateMatrix();
        this._heartInst.setMatrixAt(i, d.matrix);
        continue;
      }
      const p = h.life / h.maxLife;
      h.x += h.vx * dt;
      h.y += h.vy * dt;
      h.z += h.vz * dt;
      h.vy *= Math.max(0, 1 - dt * 0.8);
      const scale = Math.sin(p * Math.PI) * 1.1;
      d.position.set(h.x, h.y, h.z);
      d.rotation.set(0, this._elapsed * 4.0 + i, 0);
      d.scale.setScalar(Math.max(0.001, scale));
      d.updateMatrix();
      this._heartInst.setMatrixAt(i, d.matrix);
    }
    if (dirty) {
      this._heartInst.instanceMatrix.needsUpdate = true;
    }
  }

  dispose() {
    for (const mesh of [this._pigeonBodyInst, this._pigeonWingLInst, this._pigeonWingRInst, this._heartInst]) {
      if (mesh && mesh.parent) mesh.parent.remove(mesh);
    }
  }
}
