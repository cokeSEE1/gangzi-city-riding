/**
 * 多层地形与桥面高度系统（HeightSystem）
 * 兼容旧版单值查询 getGroundHeight(x, z)，同时支持传入 currentY：
 * 当存在“桥面 + 桥下滨河道/水面”在相同 (x, z) 重叠时，
 * 仅返回满足 surfaceY <= currentY + maxStepUp 的最高可站立表面。
 */
export class HeightSystem {
  constructor({ baseHeightFn = null, maxStepUp = 0.85 } = {}) {
    this._baseHeightFn = typeof baseHeightFn === 'function' ? baseHeightFn : () => 0;
    this.maxStepUp = maxStepUp;
    this._groundZones = [];
    this._bridgeVolumes = [];
  }

  setBaseHeightFn(fn) {
    if (typeof fn === 'function') this._baseHeightFn = fn;
  }

  addGroundZone(zone) {
    if (zone) this._groundZones.push(zone);
  }

  /**
   * 注册支持引桥坡度的多层桥面体（如安顺廊桥、二环高架匝道）
   * zone: { minX, maxX, minZ, maxZ, getHeight(x, z) }
   */
  addBridgeVolume(volume) {
    if (volume && typeof volume.getHeight === 'function') {
      this._bridgeVolumes.push(volume);
    }
  }

  getGroundHeight(x, z, currentY = null) {
    let bestH = this._baseHeightFn(x, z);

    for (let i = 0; i < this._groundZones.length; i++) {
      const gz = this._groundZones[i];
      if (x >= gz.minX && x <= gz.maxX && z >= gz.minZ && z <= gz.maxZ && gz.height > bestH) {
        bestH = gz.height;
      }
    }

    if (this._bridgeVolumes.length > 0) {
      const capY = Number.isFinite(currentY) ? currentY + this.maxStepUp : Infinity;
      for (let i = 0; i < this._bridgeVolumes.length; i++) {
        const b = this._bridgeVolumes[i];
        if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
        const bh = b.getHeight(x, z);
        if (Number.isFinite(bh) && bh <= capY && bh > bestH) {
          bestH = bh;
        }
      }
    }

    return bestH;
  }
}
