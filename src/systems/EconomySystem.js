const SAVE_KEY = 'gangzi_delivery_save_v2';
const INITIAL_BALANCE = 20000.0;

const roundMoney = (value) => Math.round((Number(value) + Number.EPSILON) * 10) / 10;

export const SHARED_BIKE_CONFIG = Object.freeze({
  ratePerHour: 1.5,
  capFee: 4.5,
  secondsPerGameHour: 60,
});

export const SHARED_BIKES = Object.freeze([
  Object.freeze({
    id: 'shared_meituan',
    name: '美团小黄车',
    category: 'shared',
    isShared: true,
    color: '#FFD100',
    frameColor: 0xffd100,
    hex: 0xffd100,
    maxSpeed: 13.5,
    accel: 10.5,
    ratePerHour: SHARED_BIKE_CONFIG.ratePerHour,
    capFee: SHARED_BIKE_CONFIG.capFee,
    stats: Object.freeze({ speed: 42, accel: 45, handling: 78 }),
    tag: '扫码即骑',
    desc: '路边随手扫码骑，¥1.5/小时，¥4.5封顶',
  }),
  Object.freeze({
    id: 'shared_hellobike',
    name: '哈啰单车',
    category: 'shared',
    isShared: true,
    color: '#1E88E5',
    frameColor: 0x1e88e5,
    hex: 0x1e88e5,
    maxSpeed: 13.8,
    accel: 10.8,
    ratePerHour: SHARED_BIKE_CONFIG.ratePerHour,
    capFee: SHARED_BIKE_CONFIG.capFee,
    stats: Object.freeze({ speed: 44, accel: 46, handling: 80 }),
    tag: '轻快共享',
    desc: '经典蓝白涂装，¥1.5/小时，¥4.5封顶',
  }),
]);

export const VEHICLE_CATALOG = Object.freeze([
  // 自行车 (bicycle)
  Object.freeze({
    id: 'bike_vintage',
    name: '复古湖水绿单车',
    category: 'bicycle',
    price: 45,
    color: '#2bb5a0',
    hex: 0x2bb5a0,
    maxSpeed: 15.5,
    accel: 12.5,
    stats: Object.freeze({ speed: 52, accel: 55, handling: 82 }),
    tag: '治愈经典',
    desc: '自带藤编大车筐，省下共享单车租金！',
  }),
  Object.freeze({
    id: 'bike_road',
    name: '闪电竞速公路车',
    category: 'bicycle',
    price: 98,
    color: '#ef4444',
    hex: 0xef4444,
    maxSpeed: 18.5,
    accel: 15.0,
    stats: Object.freeze({ speed: 68, accel: 70, handling: 86 }),
    tag: '轻量破风',
    desc: '碳纤竞速涂装，平路冲刺嗖嗖的',
  }),
  Object.freeze({
    id: 'bike_mtb',
    name: '越野山地单车',
    category: 'bicycle',
    price: 138,
    color: '#10b981',
    hex: 0x10b981,
    maxSpeed: 19.2,
    accel: 15.8,
    stats: Object.freeze({ speed: 72, accel: 74, handling: 92 }),
    tag: '飞跃专精',
    desc: '高弹避震车架，过跳台飞得更高',
  }),

  // 电瓶车 (scooter)
  Object.freeze({
    id: 'scooter_tailg_black',
    name: '台铃超能 · 曜石黑',
    category: 'scooter',
    price: 168,
    color: '#111827',
    hex: 0x111827,
    maxSpeed: 22.5,
    accel: 18.5,
    stats: Object.freeze({ speed: 80, accel: 84, handling: 84 }),
    tag: '外卖神车',
    desc: '经典黑武士配红卡钳与大尾箱',
  }),
  Object.freeze({
    id: 'scooter_yadea_white',
    name: '雅迪冠能 · 珍珠白',
    category: 'scooter',
    price: 218,
    color: '#f1f5f9',
    hex: 0xf1f5f9,
    maxSpeed: 24.2,
    accel: 19.8,
    stats: Object.freeze({ speed: 85, accel: 88, handling: 88 }),
    tag: '丝滑续航',
    desc: '珍珠白亮面烤漆，提速安静顺滑',
  }),
  Object.freeze({
    id: 'scooter_niu_orange',
    name: '小牛旗舰 · 赛博橙',
    category: 'scooter',
    price: 288,
    color: '#f97316',
    hex: 0xf97316,
    maxSpeed: 26.5,
    accel: 22.0,
    stats: Object.freeze({ speed: 90, accel: 94, handling: 86 }),
    tag: '电摩钢炮',
    desc: '高功率电机，红绿灯起步一骑绝尘',
  }),

  // 汽车 (car)
  Object.freeze({
    id: 'car_wuling',
    name: '五菱宏光 MINIEV · 奶昔粉',
    category: 'car',
    price: 420,
    color: '#f472b6',
    hex: 0xf472b6,
    style: 'micro',
    maxSpeed: 29.0,
    accel: 21.0,
    stats: Object.freeze({ speed: 92, accel: 85, handling: 94 }),
    tag: '萌系代步',
    desc: '小巧好钻巷子，遮风挡雨送大单',
  }),
  Object.freeze({
    id: 'car_su7',
    name: '小米 SU7 · 海湾蓝',
    category: 'car',
    price: 680,
    color: '#38bdf8',
    hex: 0x38bdf8,
    style: 'sedan',
    maxSpeed: 34.0,
    accel: 25.5,
    stats: Object.freeze({ speed: 96, accel: 96, handling: 90 }),
    tag: '性能轿跑',
    desc: '流线轿跑+贯穿尾灯，全城回头率拉满',
  }),
  Object.freeze({
    id: 'car_porsche',
    name: '保时捷 911 · 竞速黄',
    category: 'car',
    price: 980,
    color: '#facc15',
    hex: 0xfacc15,
    style: 'supercar',
    maxSpeed: 38.5,
    accel: 29.0,
    stats: Object.freeze({ speed: 100, accel: 100, handling: 92 }),
    tag: '终极单王',
    desc: '大尾翼超跑送肯德基，猫生巅峰！',
  }),
]);

const VEHICLE_MAP = new Map(VEHICLE_CATALOG.map((v) => [v.id, v]));
const SHARED_BIKE_MAP = new Map(SHARED_BIKES.map((b) => [b.id, b]));

function createIdleRentalState() {
  return {
    active: false,
    bikeId: null,
    elapsedSec: 0,
    billedFee: 0,
    currentFee: 0,
    capped: false,
    outOfFunds: false,
  };
}

export class EconomySystem {
  constructor({
    onBalanceChange,
    onVehiclePurchased,
    onVehicleEquipped,
    onRentalTick,
    onRentalEnd,
  } = {}) {
    this._callbacks = {
      onBalanceChange: typeof onBalanceChange === 'function' ? onBalanceChange : null,
      onVehiclePurchased: typeof onVehiclePurchased === 'function' ? onVehiclePurchased : null,
      onVehicleEquipped: typeof onVehicleEquipped === 'function' ? onVehicleEquipped : null,
      onRentalTick: typeof onRentalTick === 'function' ? onRentalTick : null,
      onRentalEnd: typeof onRentalEnd === 'function' ? onRentalEnd : null,
    };

    this.balance = INITIAL_BALANCE;
    this.ownedIds = new Set();
    this.equippedId = null;
    this.rental = createIdleRentalState();

    this._load();
  }

  _getStorage() {
    try {
      if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
        return globalThis.localStorage;
      }
    } catch {
      return null;
    }
    return null;
  }

  _load() {
    const storage = this._getStorage();
    if (!storage) return;

    try {
      const raw = storage.getItem(SAVE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (!data || typeof data !== 'object') return;

      if (typeof data.balance === 'number' && Number.isFinite(data.balance) && data.balance >= 0) {
        this.balance = roundMoney(data.balance);
      }

      if (Array.isArray(data.ownedIds)) {
        this.ownedIds = new Set(data.ownedIds.filter((id) => VEHICLE_MAP.has(id)));
      }

      if (typeof data.equippedId === 'string' && this.ownedIds.has(data.equippedId)) {
        this.equippedId = data.equippedId;
      } else {
        this.equippedId = null;
      }
    } catch {
      this.balance = INITIAL_BALANCE;
      this.ownedIds = new Set();
      this.equippedId = null;
    }
  }

  _save() {
    const storage = this._getStorage();
    if (!storage) return;

    try {
      const payload = {
        balance: this.balance,
        ownedIds: Array.from(this.ownedIds),
        equippedId: this.equippedId,
      };
      storage.setItem(SAVE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota or privacy mode errors
    }
  }

  addMoney(amount, reason = '') {
    const delta = roundMoney(amount);
    if (!Number.isFinite(delta) || delta <= 0) return this.balance;

    this.balance = roundMoney(this.balance + delta);
    this._save();
    this._callbacks.onBalanceChange?.({
      balance: this.balance,
      delta,
      reason,
    });
    return this.balance;
  }

  spendMoney(amount, reason = '') {
    const cost = roundMoney(amount);
    if (!Number.isFinite(cost) || cost <= 0) return false;
    if (this.balance < cost) return false;

    this.balance = roundMoney(Math.max(0, this.balance - cost));
    this._save();
    this._callbacks.onBalanceChange?.({
      balance: this.balance,
      delta: -cost,
      reason,
    });
    return true;
  }

  startSharedRental(bikeId = SHARED_BIKES[0].id) {
    if (this.rental.active) {
      this.stopSharedRental();
    }

    const validBikeId = SHARED_BIKE_MAP.has(bikeId) ? bikeId : SHARED_BIKES[0].id;
    this.rental = {
      active: true,
      bikeId: validBikeId,
      elapsedSec: 0,
      billedFee: 0,
      currentFee: 0,
      capped: false,
      outOfFunds: this.balance <= 0,
    };

    const state = {
      active: this.rental.active,
      bikeId: this.rental.bikeId,
      elapsedSec: this.rental.elapsedSec,
      currentFee: this.rental.currentFee,
      capped: this.rental.capped,
      outOfFunds: this.rental.outOfFunds,
    };
    this._callbacks.onRentalTick?.(state);
    return state;
  }

  updateRental(dt) {
    if (!this.rental.active) {
      return {
        active: false,
        elapsedSec: 0,
        currentFee: 0,
        capped: false,
        outOfFunds: false,
      };
    }

    if (typeof dt === 'number' && Number.isFinite(dt) && dt > 0) {
      this.rental.elapsedSec += dt;
    }

    const { ratePerHour, capFee, secondsPerGameHour } = SHARED_BIKE_CONFIG;
    const rawFee = (this.rental.elapsedSec / secondsPerGameHour) * ratePerHour;
    const targetFee = Math.min(capFee, roundMoney(rawFee));
    const deltaFee = roundMoney(targetFee - this.rental.billedFee);

    if (deltaFee > 0) {
      if (this.balance > 0) {
        const deduct = roundMoney(Math.min(this.balance, deltaFee));
        this.balance = roundMoney(Math.max(0, this.balance - deduct));
        this.rental.billedFee = roundMoney(this.rental.billedFee + deduct);
        this.rental.currentFee = this.rental.billedFee;
        this.rental.outOfFunds = deduct < deltaFee || this.balance <= 0;
        this._save();
        this._callbacks.onBalanceChange?.({
          balance: this.balance,
          delta: -deduct,
          reason: '共享单车租金',
        });
      } else {
        this.rental.outOfFunds = true;
      }
    } else if (this.balance > 0) {
      this.rental.outOfFunds = false;
    }

    this.rental.capped = targetFee >= capFee;

    const result = {
      active: this.rental.active,
      bikeId: this.rental.bikeId,
      elapsedSec: this.rental.elapsedSec,
      currentFee: this.rental.currentFee,
      capped: this.rental.capped,
      outOfFunds: this.rental.outOfFunds,
    };
    this._callbacks.onRentalTick?.(result);
    return result;
  }

  stopSharedRental() {
    if (!this.rental.active) return null;

    const summary = {
      bikeId: this.rental.bikeId,
      totalFee: this.rental.billedFee,
      elapsedSec: this.rental.elapsedSec,
      capped: this.rental.capped,
    };

    this.rental = createIdleRentalState();
    this._save();
    this._callbacks.onRentalEnd?.(summary);
    return summary;
  }

  buyVehicle(vehicleId) {
    const vehicle = VEHICLE_MAP.get(vehicleId) || null;
    if (!vehicle) {
      return { ok: false, reason: '未找到该车型', vehicle: null };
    }
    if (this.ownedIds.has(vehicleId)) {
      return { ok: false, reason: '已拥有该座驾', vehicle };
    }
    if (this.balance < vehicle.price) {
      return { ok: false, reason: '余额不足', vehicle };
    }

    const paid = this.spendMoney(vehicle.price, `购入 ${vehicle.name}`);
    if (!paid) {
      return { ok: false, reason: '扣款失败', vehicle };
    }

    this.ownedIds.add(vehicleId);
    this.equippedId = vehicleId;
    this._save();

    this._callbacks.onVehiclePurchased?.({ vehicle, balance: this.balance });
    this._callbacks.onVehicleEquipped?.({ vehicle });

    return { ok: true, reason: '购买成功', vehicle };
  }

  equipVehicle(vehicleId) {
    if (vehicleId === null) {
      this.equippedId = null;
      this._save();
      this._callbacks.onVehicleEquipped?.({ vehicle: null });
      return { ok: true, reason: '已收起自有座驾', vehicle: null };
    }

    const vehicle = VEHICLE_MAP.get(vehicleId) || null;
    if (!vehicle || !this.ownedIds.has(vehicleId)) {
      return { ok: false, reason: '尚未拥有该座驾', vehicle: null };
    }

    this.equippedId = vehicleId;
    this._save();
    this._callbacks.onVehicleEquipped?.({ vehicle });
    return { ok: true, reason: '切换成功', vehicle };
  }

  isOwned(id) {
    return this.ownedIds.has(id);
  }

  getVehicleSpec(id) {
    if (!id) return null;
    return VEHICLE_MAP.get(id) || SHARED_BIKE_MAP.get(id) || null;
  }

  getAffordableUnownedCount() {
    let count = 0;
    for (const vehicle of VEHICLE_CATALOG) {
      if (!this.ownedIds.has(vehicle.id) && this.balance >= vehicle.price) {
        count += 1;
      }
    }
    return count;
  }

  getSnapshot() {
    return {
      balance: this.balance,
      ownedIds: Array.from(this.ownedIds),
      equippedId: this.equippedId,
      equippedVehicle: this.equippedId ? VEHICLE_MAP.get(this.equippedId) || null : null,
      rental: { ...this.rental },
      affordableUnownedCount: this.getAffordableUnownedCount(),
    };
  }

  reset() {
    this.balance = INITIAL_BALANCE;
    this.ownedIds = new Set();
    this.equippedId = null;
    this.rental = createIdleRentalState();

    const storage = this._getStorage();
    if (storage) {
      try {
        storage.removeItem(SAVE_KEY);
      } catch {
        // Ignore storage errors
      }
    }

    this._callbacks.onBalanceChange?.({
      balance: this.balance,
      delta: 0,
      reason: '存档重置',
    });
    this._callbacks.onVehicleEquipped?.({ vehicle: null });
    return this.getSnapshot();
  }
}
