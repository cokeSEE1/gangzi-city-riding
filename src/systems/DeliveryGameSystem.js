import * as THREE from 'three';
import { createFoodProp, BRAND_MENUS } from '../entities/FoodProps.js';
import { DELIVERY_CUSTOMERS } from './DeliveryCustomers.js';
import { BRAND_STORES } from '../scene/BrandStores.js';

const PICKUP_COLOR = 0xffa726;
const PICKUP_HEX = '#ffa726';
const DELIVER_COLOR = 0x10b981;
const DELIVER_HEX = '#10b981';

const TRIGGER_RADIUS = 3.8;
const ORDER_TIME_LIMIT = 75;
const NEXT_ORDER_DELAY = 2.5;
const ARROW_DISTANCE = 2.4;

const RANKS = [
  { min: 10, title: '全城单王刚子' },
  { min: 6, title: '金牌外卖猫' },
  { min: 3, title: '城市飞毛腿' },
  { min: 0, title: '实习猫骑手' },
];

function toVec3(p, out = new THREE.Vector3()) {
  if (!p) return out.set(0, 0, 0);
  if (Array.isArray(p)) return out.set(p[0] || 0, p[1] || 0, p[2] || 0);
  return out.set(p.x || 0, p.y || 0, p.z || 0);
}

function getRankTitle(count) {
  for (const r of RANKS) {
    if (count >= r.min) return r.title;
  }
  return RANKS[RANKS.length - 1].title;
}

function pickRandom(list, excludeId) {
  if (!list || !list.length) return null;
  if (list.length === 1) return list[0];
  const filtered = excludeId != null ? list.filter((i) => i.id !== excludeId) : list;
  const pool = filtered.length ? filtered : list;
  return pool[Math.floor(Math.random() * pool.length)];
}

export class DeliveryGameSystem {
  constructor(scene, { customerManager = null, onPickup = null, onDeliver = null, onOrderSpawn = null } = {}) {
    this.scene = scene;
    this.customerManager = customerManager;
    this.onPickup = onPickup;
    this.onDeliver = onDeliver;
    this.onOrderSpawn = onOrderSpawn;

    this.stage = 'cooldown';
    this.order = null;
    this.earnings = 0;
    this.completedCount = 0;
    this.streak = 0;
    this.rank = getRankTitle(0);

    this.elapsed = 0;
    this.cooldownTimer = 0;
    this.orderSeq = 0;
    this.lastStoreId = null;
    this.lastCustomerId = null;

    this.foodMesh = null;
    this.mountedParent = null;
    this.counterPos = new THREE.Vector3();
    this.pickupPos = new THREE.Vector3();
    this.customerPos = new THREE.Vector3();
    this.mountOffset = new THREE.Vector3(0, 0.25, 0);
    this._tmpVec = new THREE.Vector3();
    this._tmpVec2 = new THREE.Vector3();
    this._lastHudKey = '';
    this._toastTimer = null;

    this._initBeacon();
    this._initCounterGlow();
    this._initGuideArrow();
    this._initHUD();
    this.spawnOrder();
  }

  _initBeacon() {
    this.beaconGroup = new THREE.Group();
    this.beaconGroup.visible = false;

    const beamGeo = new THREE.CylinderGeometry(0.42, 0.95, 11, 24, 1, true);
    beamGeo.translate(0, 5.5, 0);
    this.beamMat = new THREE.MeshBasicMaterial({
      color: PICKUP_COLOR,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.beamMesh = new THREE.Mesh(beamGeo, this.beamMat);

    const coreGeo = new THREE.CylinderGeometry(0.14, 0.36, 10, 16, 1, true);
    coreGeo.translate(0, 5, 0);
    this.coreMat = new THREE.MeshBasicMaterial({
      color: PICKUP_COLOR,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.coreMesh = new THREE.Mesh(coreGeo, this.coreMat);

    const ringGeo = new THREE.RingGeometry(1.15, 1.55, 32);
    ringGeo.rotateX(-Math.PI / 2);
    this.ringMat = new THREE.MeshBasicMaterial({
      color: PICKUP_COLOR,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ringMesh = new THREE.Mesh(ringGeo, this.ringMat);
    this.ringMesh.position.y = 0.06;

    this.beaconGroup.add(this.beamMesh, this.coreMesh, this.ringMesh);
    this.scene.add(this.beaconGroup);
  }

  _initCounterGlow() {
    this.counterGlowGroup = new THREE.Group();
    this.counterGlowGroup.visible = false;

    const haloGeo = new THREE.RingGeometry(0.28, 0.56, 24);
    haloGeo.rotateX(-Math.PI / 2);
    this.haloMat = new THREE.MeshBasicMaterial({
      color: PICKUP_COLOR,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.haloMesh = new THREE.Mesh(haloGeo, this.haloMat);
    this.haloMesh.position.y = 0.03;

    this.counterLight = new THREE.PointLight(PICKUP_COLOR, 1.4, 4.5);
    this.counterLight.position.y = 0.65;

    this.counterGlowGroup.add(this.haloMesh, this.counterLight);
    this.scene.add(this.counterGlowGroup);
  }

  _initGuideArrow() {
    this.arrowGroup = new THREE.Group();
    this.arrowGroup.visible = false;

    const shape = new THREE.Shape();
    shape.moveTo(0, 0.52);
    shape.lineTo(0.36, -0.04);
    shape.lineTo(0.14, -0.04);
    shape.lineTo(0.14, -0.44);
    shape.lineTo(-0.14, -0.44);
    shape.lineTo(-0.14, -0.04);
    shape.lineTo(-0.36, -0.04);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.09,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.02,
      bevelSegments: 2,
    });
    geo.rotateX(Math.PI / 2);
    geo.translate(0, 0.045, 0);

    this.arrowMat = new THREE.MeshStandardMaterial({
      color: PICKUP_COLOR,
      emissive: PICKUP_COLOR,
      emissiveIntensity: 0.65,
      roughness: 0.25,
      metalness: 0.15,
      transparent: true,
      opacity: 0.92,
    });
    this.arrowMesh = new THREE.Mesh(geo, this.arrowMat);
    this.arrowGroup.add(this.arrowMesh);
    this.scene.add(this.arrowGroup);
  }

  _initHUD() {
    if (typeof document === 'undefined') return;
    if (!document.getElementById('delivery-hud-style')) {
      const style = document.createElement('style');
      style.id = 'delivery-hud-style';
      style.textContent = `
        .dgs-hud{position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:1200;
          width:min(450px,calc(100vw - 24px));padding:11px 16px;border-radius:16px;
          background:rgba(15,23,42,.72);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);
          border:1px solid rgba(255,255,255,.16);box-shadow:0 12px 32px rgba(0,0,0,.32);
          color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;
          pointer-events:none;user-select:none;transition:border-color .25s ease}
        .dgs-hud.pickup{border-color:rgba(255,167,38,.55)}
        .dgs-hud.deliver{border-color:rgba(16,185,129,.6)}
        .dgs-row{display:flex;align-items:center;justify-content:space-between;gap:10px}
        .dgs-badge{font-size:12px;font-weight:700;padding:3px 9px;border-radius:999px;
          background:rgba(255,255,255,.12);letter-spacing:.3px;white-space:nowrap}
        .dgs-badge.pickup{background:rgba(255,167,38,.22);color:#ffd180}
        .dgs-badge.deliver{background:rgba(16,185,129,.24);color:#6ee7b7}
        .dgs-stats{font-size:12px;color:#cbd5e1;display:flex;align-items:center;gap:8px;white-space:nowrap}
        .dgs-money{color:#fde047;font-weight:700}
        .dgs-rank{padding:2px 7px;border-radius:6px;background:rgba(255,255,255,.1);color:#e2e8f0;font-size:11px}
        .dgs-main{margin:7px 0 6px;display:flex;flex-direction:column;gap:3px}
        .dgs-store{font-size:15px;font-weight:700;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .dgs-customer{font-size:13px;color:#cbd5e1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .dgs-meta{font-size:12px;color:#94a3b8;padding-top:6px;border-top:1px solid rgba(255,255,255,.1)}
        .dgs-meta b{color:#f8fafc;font-weight:600}
        .dgs-timer.warn{color:#f87171!important}
        .dgs-toast{position:fixed;top:118px;left:50%;transform:translateX(-50%) translateY(-8px);
          z-index:1201;padding:8px 16px;border-radius:999px;background:rgba(15,23,42,.86);
          border:1px solid rgba(255,255,255,.2);color:#fff;font-size:13px;font-weight:600;
          box-shadow:0 8px 24px rgba(0,0,0,.3);opacity:0;pointer-events:none;
          transition:opacity .25s ease,transform .25s ease;white-space:nowrap}
        .dgs-toast.show{opacity:1;transform:translateX(-50%) translateY(0)}
      `;
      document.head.appendChild(style);
    }

    this.hudEl = document.createElement('div');
    this.hudEl.className = 'dgs-hud pickup';
    this.hudEl.innerHTML = `
      <div class="dgs-row">
        <span class="dgs-badge pickup" data-el="stage">🟡 去取餐</span>
        <div class="dgs-stats">
          <span class="dgs-money" data-el="money">¥0</span>
          <span data-el="count">0单</span>
          <span class="dgs-rank" data-el="rank">实习猫骑手</span>
        </div>
      </div>
      <div class="dgs-main">
        <div class="dgs-store" data-el="store">正在派单...</div>
        <div class="dgs-customer" data-el="customer">请稍候</div>
      </div>
      <div class="dgs-row dgs-meta">
        <span>距离 <b data-el="dist">--</b></span>
        <span>配送费 <b data-el="fee">¥0</b></span>
        <span>剩余 <b data-el="timer" class="dgs-timer">75s</b></span>
      </div>
    `;
    document.body.appendChild(this.hudEl);

    this.toastEl = document.createElement('div');
    this.toastEl.className = 'dgs-toast';
    document.body.appendChild(this.toastEl);

    this._els = {};
    this.hudEl.querySelectorAll('[data-el]').forEach((el) => {
      this._els[el.dataset.el] = el;
    });
  }

  _showToast(text, duration = 2200) {
    if (!this.toastEl) return;
    this.toastEl.textContent = text;
    this.toastEl.classList.add('show');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      if (this.toastEl) this.toastEl.classList.remove('show');
    }, duration);
  }

  _setVisualColor(colorHex) {
    this.beamMat.color.setHex(colorHex);
    this.coreMat.color.setHex(colorHex);
    this.ringMat.color.setHex(colorHex);
    this.arrowMat.color.setHex(colorHex);
    this.arrowMat.emissive.setHex(colorHex);
  }

  _clearCurrentFood() {
    if (this.foodMesh && this.foodMesh.parent) {
      this.foodMesh.parent.remove(this.foodMesh);
    }
    this.foodMesh = null;
    this.mountedParent = null;
  }

  _resolveItemName(store) {
    if (Array.isArray(store.items) && store.items.length) {
      return store.items[Math.floor(Math.random() * store.items.length)];
    }
    if (Array.isArray(store.menu) && store.menu.length) {
      return store.menu[Math.floor(Math.random() * store.menu.length)];
    }
    if (store.itemName) return store.itemName;
    const pool = BRAND_MENUS[store.id] || ['招牌外卖套餐'];
    return pool[Math.floor(Math.random() * pool.length)];
  }

  _resolveCustomerPos(customer) {
    if (this.customerManager?.getCustomerPosition) {
      const p = this.customerManager.getCustomerPosition(customer.id);
      if (p) return toVec3(p, this.customerPos);
    }
    return toVec3(customer.pos || customer.position || customer, this.customerPos);
  }

  spawnOrder() {
    const store = pickRandom(BRAND_STORES, this.lastStoreId);
    const customer = pickRandom(DELIVERY_CUSTOMERS, this.lastCustomerId);
    if (!store || !customer) return null;

    this._clearCurrentFood();
    this.customerManager?.setWaitingCustomer?.(null);

    this.lastStoreId = store.id;
    this.lastCustomerId = customer.id;
    this.orderSeq += 1;

    const itemName = this._resolveItemName(store);
    const fee = 12 + Math.floor(Math.random() * 11);
    const building = customer.building || customer.buildingName || customer.address || '目标楼栋';

    this.order = {
      id: `ORD-${this.orderSeq}`,
      store,
      storeName: store.name || store.id,
      itemName,
      customer,
      customerName: customer.name || '顾客',
      building,
      fee,
      timeLimit: ORDER_TIME_LIMIT,
      timeLeft: ORDER_TIME_LIMIT,
    };

    toVec3(store.counterPos || store.pickupPos, this.counterPos);
    toVec3(store.pickupPos || store.counterPos, this.pickupPos);
    this._resolveCustomerPos(customer);

    this.foodMesh = createFoodProp(store.id);
    if (this.foodMesh) {
      this.foodMesh.position.copy(this.counterPos);
      this.foodMesh.rotation.set(0, 0, 0);
      this.scene.add(this.foodMesh);
    }

    this.stage = 'pickup';
    this._setVisualColor(PICKUP_COLOR);
    this.beaconGroup.position.set(this.pickupPos.x, this.pickupPos.y, this.pickupPos.z);
    this.beaconGroup.visible = true;
    this.counterGlowGroup.position.copy(this.counterPos);
    this.counterGlowGroup.visible = true;
    this.arrowGroup.visible = true;

    this._lastHudKey = '';
    this.onOrderSpawn?.(this.order);
    return this.order;
  }

  _mountFoodTo(mountTarget, mountOffset, instant = false) {
    if (!this.foodMesh) return;
    const nextParent = mountTarget || this.scene;
    if (mountOffset) toVec3(mountOffset, this.mountOffset);
    else this.mountOffset.set(0, 0.2, 0);

    if (this.mountedParent !== nextParent) {
      this.foodMesh.updateMatrixWorld(true);
      this.foodMesh.getWorldPosition(this._tmpVec);
      if (this.foodMesh.parent) this.foodMesh.parent.remove(this.foodMesh);
      nextParent.add(this.foodMesh);
      nextParent.updateMatrixWorld(true);
      if (instant) {
        this.foodMesh.position.copy(this.mountOffset);
        this.foodMesh.rotation.set(0, 0, 0);
      } else {
        nextParent.worldToLocal(this._tmpVec);
        this.foodMesh.position.copy(this._tmpVec);
      }
      this.mountedParent = nextParent;
    }
  }

  _handlePickup(mountTarget, mountOffset) {
    this.stage = 'deliver';
    this.counterGlowGroup.visible = false;

    this._mountFoodTo(mountTarget, mountOffset, false);
    this.customerManager?.setWaitingCustomer?.(this.order.customer.id);
    this._resolveCustomerPos(this.order.customer);

    this._setVisualColor(DELIVER_COLOR);
    this.beaconGroup.position.set(this.customerPos.x, this.customerPos.y, this.customerPos.z);
    this.beaconGroup.visible = true;

    this._showToast(`🟡 已取餐：${this.order.storeName} · ${this.order.itemName}`);
    this.onPickup?.(this.order, this.foodMesh);
  }

  _handleDeliver() {
    const deliveredFood = this.foodMesh;
    if (deliveredFood && deliveredFood.parent) {
      deliveredFood.parent.remove(deliveredFood);
    }
    this.foodMesh = null;
    this.mountedParent = null;

    if (deliveredFood && this.customerManager?.deliverFoodToCustomer) {
      this.customerManager.deliverFoodToCustomer(this.order.customer.id, deliveredFood);
    }

    this.completedCount += 1;
    this.streak += 1;
    const streakBonus = this.streak >= 2 ? Math.min((this.streak - 1) * 3, 15) : 0;
    const totalReward = this.order.fee + streakBonus;
    this.earnings += totalReward;

    const prevRank = this.rank;
    this.rank = getRankTitle(this.completedCount);
    const rankMsg = this.rank !== prevRank ? ` · 晋升【${this.rank}】` : '';
    const bonusMsg = streakBonus > 0 ? `（含连单+¥${streakBonus}）` : '';

    this._showToast(`🟢 送达成功！+¥${totalReward}${bonusMsg}${rankMsg}`, 2600);

    const payload = {
      order: this.order,
      fee: this.order.fee,
      streakBonus,
      reward: totalReward,
      earnings: this.earnings,
      completedCount: this.completedCount,
      streak: this.streak,
      rank: this.rank,
    };

    this.stage = 'cooldown';
    this.cooldownTimer = NEXT_ORDER_DELAY;
    this.beaconGroup.visible = false;
    this.counterGlowGroup.visible = false;
    this.arrowGroup.visible = false;

    this.onDeliver?.(payload);
  }

  _handleTimeout() {
    this._clearCurrentFood();
    this.customerManager?.setWaitingCustomer?.(null);
    this.streak = 0;
    this.stage = 'cooldown';
    this.cooldownTimer = NEXT_ORDER_DELAY;
    this.beaconGroup.visible = false;
    this.counterGlowGroup.visible = false;
    this.arrowGroup.visible = false;
    this._showToast('⏱️ 订单超时，即将为您重新派单...', 2300);
  }

  _updateGuideArrow(px, py, pz, targetVec) {
    if (!targetVec || this.stage === 'cooldown') {
      this.arrowGroup.visible = false;
      return;
    }
    const dx = targetVec.x - px;
    const dz = targetVec.z - pz;
    const dist = Math.hypot(dx, dz);
    if (dist < 1.2) {
      this.arrowGroup.visible = false;
      return;
    }
    const inv = 1 / dist;
    const dirX = dx * inv;
    const dirZ = dz * inv;

    this.arrowGroup.visible = true;
    this.arrowGroup.position.set(
      px + dirX * ARROW_DISTANCE,
      py + 0.34 + Math.sin(this.elapsed * 5.2) * 0.08,
      pz + dirZ * ARROW_DISTANCE
    );
    this.arrowGroup.rotation.y = Math.atan2(dirX, dirZ);
  }

  _updateHUD(dist) {
    if (!this.hudEl || !this._els) return;
    const isPickup = this.stage === 'pickup';
    const isDeliver = this.stage === 'deliver';
    const sec = this.order ? Math.ceil(this.order.timeLeft) : 0;
    const distStr = dist != null ? `${Math.max(0, Math.round(dist))}m` : '--';
    const key = `${this.stage}|${this.order?.id}|${sec}|${distStr}|${this.earnings}|${this.completedCount}|${this.rank}`;
    if (key === this._lastHudKey) return;
    this._lastHudKey = key;

    this.hudEl.className = `dgs-hud ${isPickup ? 'pickup' : isDeliver ? 'deliver' : ''}`;
    this._els.stage.className = `dgs-badge ${isPickup ? 'pickup' : isDeliver ? 'deliver' : ''}`;
    this._els.stage.textContent = isPickup ? '🟡 去取餐' : isDeliver ? '🟢 配送中' : '✨ 派单中';
    this._els.money.textContent = `¥${this.earnings}`;
    this._els.count.textContent = `${this.completedCount}单`;
    this._els.rank.textContent = this.rank;

    if (this.order) {
      this._els.store.textContent = `${this.order.storeName} · ${this.order.itemName}`;
      this._els.customer.textContent = `送往：${this.order.building} · ${this.order.customerName}`;
      this._els.fee.textContent = `¥${this.order.fee}`;
      this._els.dist.textContent = distStr;
      this._els.timer.textContent = this.stage === 'cooldown' ? '即将派单' : `${sec}s`;
      this._els.timer.classList.toggle('warn', this.stage !== 'cooldown' && sec <= 15);
    }
  }

  update(dt, { pos, y, mountTarget = null, mountOffset = null } = {}) {
    const safeDt = Math.min(Math.max(dt || 0, 0), 0.1);
    this.elapsed += safeDt;

    const px = pos?.x ?? 0;
    const pz = pos?.z ?? 0;
    const py = y ?? pos?.y ?? 0;

    if (this.beaconGroup.visible) {
      const pulse = 1 + Math.sin(this.elapsed * 4.2) * 0.12;
      this.ringMesh.scale.set(pulse, pulse, 1);
      this.ringMesh.rotation.z += safeDt * 1.1;
      this.beamMat.opacity = 0.2 + Math.sin(this.elapsed * 3.5) * 0.06;
    }

    let activeTarget = null;
    let dist = null;

    if (this.stage === 'cooldown') {
      this.cooldownTimer -= safeDt;
      if (this.cooldownTimer <= 0) this.spawnOrder();
    } else if (this.order) {
      this.order.timeLeft = Math.max(0, this.order.timeLeft - safeDt);
      if (this.order.timeLeft <= 0) {
        this._handleTimeout();
      } else if (this.stage === 'pickup') {
        activeTarget = this.pickupPos;
        dist = Math.hypot(this.pickupPos.x - px, this.pickupPos.z - pz);

        if (this.foodMesh) {
          this.foodMesh.rotation.y += safeDt * 1.45;
          this.foodMesh.position.y = this.counterPos.y + 0.06 + Math.sin(this.elapsed * 3.2) * 0.05;
        }
        if (this.counterGlowGroup.visible) {
          const s = 1 + Math.sin(this.elapsed * 4) * 0.1;
          this.haloMesh.scale.set(s, s, 1);
        }
        if (dist <= TRIGGER_RADIUS) {
          this._handlePickup(mountTarget, mountOffset);
          activeTarget = this.customerPos;
          dist = Math.hypot(this.customerPos.x - px, this.customerPos.z - pz);
        }
      } else if (this.stage === 'deliver') {
        activeTarget = this.customerPos;
        dist = Math.hypot(this.customerPos.x - px, this.customerPos.z - pz);

        this._mountFoodTo(mountTarget, mountOffset, false);
        if (this.foodMesh) {
          const alpha = 1 - Math.exp(-12 * safeDt);
          if (mountTarget) {
            this.foodMesh.position.lerp(this.mountOffset, alpha);
            this.foodMesh.rotation.x += (0 - this.foodMesh.rotation.x) * alpha;
            this.foodMesh.rotation.y += (0 - this.foodMesh.rotation.y) * alpha;
            this.foodMesh.rotation.z += (0 - this.foodMesh.rotation.z) * alpha;
          } else {
            this._tmpVec2.set(
              px + this.mountOffset.x,
              py + (this.mountOffset.y || 0.85),
              pz + this.mountOffset.z
            );
            this.foodMesh.position.lerp(this._tmpVec2, alpha);
          }
        }
        if (dist <= TRIGGER_RADIUS) {
          this._handleDeliver();
          activeTarget = null;
          dist = null;
        }
      }
    }

    this._updateGuideArrow(px, py, pz, activeTarget);
    this._updateHUD(dist);

    return {
      stage: this.stage,
      target: activeTarget
        ? { x: activeTarget.x, z: activeTarget.z, color: this.stage === 'pickup' ? PICKUP_HEX : DELIVER_HEX }
        : null,
      order: this.order,
      earnings: this.earnings,
      completedCount: this.completedCount,
      rank: this.rank,
    };
  }

  reset() {
    this._clearCurrentFood();
    this.customerManager?.setWaitingCustomer?.(null);
    this.earnings = 0;
    this.completedCount = 0;
    this.streak = 0;
    this.rank = getRankTitle(0);
    this.cooldownTimer = 0;
    this.orderSeq = 0;
    this.lastStoreId = null;
    this.lastCustomerId = null;
    this._lastHudKey = '';
    this.spawnOrder();
  }

  dispose() {
    clearTimeout(this._toastTimer);
    this._clearCurrentFood();
    this.customerManager?.setWaitingCustomer?.(null);

    [this.beaconGroup, this.counterGlowGroup, this.arrowGroup].forEach((group) => {
      if (!group) return;
      group.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m) => m.dispose());
        }
      });
      this.scene.remove(group);
    });

    if (this.hudEl?.parentNode) this.hudEl.parentNode.removeChild(this.hudEl);
    if (this.toastEl?.parentNode) this.toastEl.parentNode.removeChild(this.toastEl);
    this.hudEl = null;
    this.toastEl = null;
    this._els = null;
  }
}
