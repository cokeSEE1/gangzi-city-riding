/**
 * 2D 空间哈希网格（SpatialHashGrid）
 * 用于在大世界地图中将 O(N) 碰撞体全量遍历优化为 O(1) 邻域查询，
 * 使用整数 Cell Key 与复用查询缓冲，避免每帧产生临时对象触发 GC。
 */
export class SpatialHashGrid {
  constructor(cellSize = 20) {
    this.cellSize = Math.max(4, cellSize);
    this.invCellSize = 1 / this.cellSize;
    this._staticCells = new Map();
    this._dynamicColliders = [];
    this._queryBuffer = [];
    this._seenStamp = new WeakMap();
    this._stampCounter = 0;
    this.staticCount = 0;
  }

  _cellKey(cx, cz) {
    return (cx + 1024) * 2048 + (cz + 1024);
  }

  _getExtent(c) {
    if (Number.isFinite(c.radius)) return c.radius;
    const hx = Number.isFinite(c.halfW) ? c.halfW : 1;
    const hz = Number.isFinite(c.halfD) ? c.halfD : 1;
    return Math.hypot(hx, hz);
  }

  insertStatic(collider) {
    if (!collider || !Number.isFinite(collider.x) || !Number.isFinite(collider.z)) return;
    const r = this._getExtent(collider);
    const minCx = Math.floor((collider.x - r) * this.invCellSize);
    const maxCx = Math.floor((collider.x + r) * this.invCellSize);
    const minCz = Math.floor((collider.z - r) * this.invCellSize);
    const maxCz = Math.floor((collider.z + r) * this.invCellSize);

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const key = this._cellKey(cx, cz);
        let bucket = this._staticCells.get(key);
        if (!bucket) {
          bucket = [];
          this._staticCells.set(key, bucket);
        }
        bucket.push(collider);
      }
    }
    this.staticCount += 1;
  }

  insertStaticList(list, dynamicSet = null) {
    if (!Array.isArray(list)) return;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (!c) continue;
      if (dynamicSet && dynamicSet.has(c)) {
        this.registerDynamic(c);
      } else {
        this.insertStatic(c);
      }
    }
  }

  registerDynamic(collider) {
    if (!collider) return;
    if (!this._dynamicColliders.includes(collider)) {
      this._dynamicColliders.push(collider);
    }
  }

  clear() {
    this._staticCells.clear();
    this._dynamicColliders.length = 0;
    this.staticCount = 0;
  }

  /**
   * 查询 (x, z) 周围 radius 范围内的候选碰撞体。
   * 注意：默认复用内部数组 out，调用方在当帧消费完毕即可。
   */
  query(x, z, radius = 12, out = this._queryBuffer) {
    out.length = 0;
    this._stampCounter += 1;
    const stamp = this._stampCounter;

    const minCx = Math.floor((x - radius) * this.invCellSize);
    const maxCx = Math.floor((x + radius) * this.invCellSize);
    const minCz = Math.floor((z - radius) * this.invCellSize);
    const maxCz = Math.floor((z + radius) * this.invCellSize);

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const bucket = this._staticCells.get(this._cellKey(cx, cz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const item = bucket[i];
          if (this._seenStamp.get(item) === stamp) continue;
          this._seenStamp.set(item, stamp);
          out.push(item);
        }
      }
    }

    for (let i = 0; i < this._dynamicColliders.length; i++) {
      const dyn = this._dynamicColliders[i];
      if (!dyn) continue;
      const dx = dyn.x - x;
      const dz = dyn.z - z;
      const maxD = radius + this._getExtent(dyn);
      if (dx * dx + dz * dz <= maxD * maxD) {
        out.push(dyn);
      }
    }

    return out;
  }

  getStats() {
    return {
      cellCount: this._staticCells.size,
      staticCount: this.staticCount,
      dynamicCount: this._dynamicColliders.length,
    };
  }
}
