/**
 * 10×10 城市区块流式显隐管理器（ChunkManager）
 * 将 1000×1000m 成都大世界划分为 100 个 100×100m 区块：
 * - 地面模式：仅显示玩家周围 320m 内的区块，大幅压低 Draw Calls
 * - 空中模式（鲸鱼飞机高度 ≥ 30m）：平滑扩大至 720m 视野半径，完整俯瞰全城
 * - 近景细节层（detailGroup）：仅在 165m 内显示雨棚/店招/灯笼/屋顶杂物，远景自动剔除
 */
export class ChunkManager {
  constructor(
    parentGroup,
    { worldSize = 1000, chunkSize = 100, groundRadius = 320, aerialRadius = 720, detailRadius = 165 } = {}
  ) {
    this.parentGroup = parentGroup;
    this.worldSize = worldSize;
    this.halfSize = worldSize * 0.5;
    this.chunkSize = chunkSize;
    this.gridCount = Math.round(worldSize / chunkSize);
    this.groundRadius = groundRadius;
    this.aerialRadius = aerialRadius;
    this.detailRadius = detailRadius;

    this.chunks = [];
    this.activeCount = 0;
    this.totalCount = this.gridCount * this.gridCount;
    this._lastUpdateX = Infinity;
    this._lastUpdateZ = Infinity;
    this._lastAerial = null;

    const GroupCtor = parentGroup.constructor;
    for (let cx = 0; cx < this.gridCount; cx++) {
      for (let cz = 0; cz < this.gridCount; cz++) {
        const group = new GroupCtor();
        group.name = `Chunk_${cx}_${cz}`;
        const detailGroup = new GroupCtor();
        detailGroup.name = `ChunkDetail_${cx}_${cz}`;
        group.add(detailGroup);

        const centerX = -this.halfSize + (cx + 0.5) * this.chunkSize;
        const centerZ = -this.halfSize + (cz + 0.5) * this.chunkSize;
        this.parentGroup.add(group);
        this.chunks.push({
          cx,
          cz,
          centerX,
          centerZ,
          group,
          detailGroup,
          hasContent: false,
        });
      }
    }
  }

  getChunkForPosition(x, z) {
    const cx = Math.max(0, Math.min(this.gridCount - 1, Math.floor((x + this.halfSize) / this.chunkSize)));
    const cz = Math.max(0, Math.min(this.gridCount - 1, Math.floor((z + this.halfSize) / this.chunkSize)));
    return this.chunks[cx * this.gridCount + cz];
  }

  addToChunk(x, z, object3D) {
    const chunk = this.getChunkForPosition(x, z);
    chunk.group.add(object3D);
    chunk.hasContent = true;
    return chunk;
  }

  update(focusPos, isAerial = false) {
    if (!focusPos) return;
    // 每移动 18m 或切换地面/空中模式时刷新一次区块显隐，零每帧开销
    const dxMove = focusPos.x - this._lastUpdateX;
    const dzMove = focusPos.z - this._lastUpdateZ;
    if (isAerial === this._lastAerial && dxMove * dxMove + dzMove * dzMove < 18 * 18) {
      return;
    }

    this._lastUpdateX = focusPos.x;
    this._lastUpdateZ = focusPos.z;
    this._lastAerial = isAerial;

    const radius = isAerial ? this.aerialRadius : this.groundRadius;
    const r2 = radius * radius;
    const detailR2 = (isAerial ? 210 : this.detailRadius) ** 2;
    let visibleCount = 0;

    for (let i = 0; i < this.chunks.length; i++) {
      const ch = this.chunks[i];
      if (!ch.hasContent) {
        ch.group.visible = false;
        continue;
      }
      const dx = ch.centerX - focusPos.x;
      const dz = ch.centerZ - focusPos.z;
      const d2 = dx * dx + dz * dz;
      const show = d2 <= r2;
      ch.group.visible = show;
      if (show) {
        ch.detailGroup.visible = d2 <= detailR2;
        visibleCount += 1;
      }
    }
    this.activeCount = visibleCount;
  }
}
