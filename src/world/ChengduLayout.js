import { CHENGDU_LANDMARKS, WORLD_CONFIG } from '../config/world.config.js';

/**
 * 成都 1000×1000m 城市骨架几何与分区规则（纯数学模块）
 * 坐标系：x ∈ [-500, +500]（西 -X / 东 +X），z ∈ [-500, +500]（北 -Z / 南 +Z）
 * 被 3D 世界生成器、碰撞/高度系统与小地图共同引用，确保 100% 几何一致。
 */
export const CHENGDU_METRICS = Object.freeze({
  worldSize: WORLD_CONFIG.targetCitySize, // 1000
  halfSize: WORLD_CONFIG.targetCitySize * 0.5, // 500
  bounds: WORLD_CONFIG.targetBounds, // 485
  chunkSize: WORLD_CONFIG.chunkSize, // 100
  plazaRadius: 16.0,
  tianfuHalfW: 9.5, // 天府大道 19m 宽
  shuduHalfW: 8.5, // 蜀都大道 17m 宽
  innerRing: 140, // 一环路 ±140m
  innerRingHalfW: 6.5,
  viaductRing: 260, // 二环高架 ±260m
  viaductHalfW: 6.0,
  viaductHeight: 7.5,
  riverHalfW: 16.0,
});

export const CHENGDU_DISTRICTS = Object.freeze({
  center: { id: 'center', name: '中区·春熙路天府广场', color: '#fef3c7', mapTint: 'rgba(251, 191, 36, 0.14)' },
  south: { id: 'south', name: '南区·金融城高新南', color: '#bae6fd', mapTint: 'rgba(56, 189, 248, 0.14)' },
  west: { id: 'west', name: '西区·宽窄巷子锦里', color: '#fed7aa', mapTint: 'rgba(251, 146, 60, 0.14)' },
  east: { id: 'east', name: '东区·猛追湾东郊记忆', color: '#fecaca', mapTint: 'rgba(248, 113, 113, 0.13)' },
  north: { id: 'north', name: '北区·大熊猫生态竹海', color: '#bbf7d0', mapTint: 'rgba(52, 211, 153, 0.15)' },
});

/**
 * 锦江 S 弯中心线 X(z)
 * 北起 (-40, -500) 经春熙路东侧 (155, 95 安顺廊桥) 蜿蜒向东南 (310, 500)
 */
export function getRiverCenterX(z) {
  const t = (z + 500) / 1000; // 0 (北) -> 1 (南)
  const baseLine = -45 + t * 355; // 从西偏北流向东南
  const sCurve = Math.sin(t * Math.PI * 2.15 - 0.55) * 68;
  return baseLine + sCurve;
}

export function isInRiver(x, z, extraMargin = 0) {
  const rx = getRiverCenterX(z);
  return Math.abs(x - rx) <= CHENGDU_METRICS.riverHalfW + extraMargin;
}

/**
 * 跨江大桥位置定义（保证所有主干道与环线顺畅跨过锦江）
 */
export const RIVER_BRIDGES = Object.freeze([
  { id: 'bridge_north_ring', name: '府青路跨江桥', z: -260, halfLenZ: 10, deckY: 0.45 },
  { id: 'bridge_inner_n', name: '红星路跨江桥', z: -140, halfLenZ: 9, deckY: 0.45 },
  { id: 'bridge_shudu', name: '蜀都大道锦江桥', z: 0, halfLenZ: 10.5, deckY: 0.45 },
  { id: 'bridge_anshun', name: '安顺廊桥', z: 95, halfLenZ: 9.5, deckY: 0.65 },
  { id: 'bridge_inner_s', name: '南一环锦江桥', z: 140, halfLenZ: 9, deckY: 0.45 },
  { id: 'bridge_south_ring', name: '南二环跨江桥', z: 260, halfLenZ: 10, deckY: 0.45 },
]);

export function isOnRiverBridge(x, z) {
  const rx = getRiverCenterX(z);
  if (Math.abs(x - rx) > CHENGDU_METRICS.riverHalfW + 10) return false;
  for (let i = 0; i < RIVER_BRIDGES.length; i++) {
    const b = RIVER_BRIDGES[i];
    if (Math.abs(z - b.z) <= b.halfLenZ) return true;
  }
  return false;
}

/**
 * 判断 (x, z) 是否位于地面主干道或广场（用于避免程序化建筑/树木侵入道路）
 */
export function isOnMainRoad(x, z, margin = 0) {
  const m = CHENGDU_METRICS;
  // 天府广场中心圆盘
  if (x * x + z * z <= (m.plazaRadius + margin) * (m.plazaRadius + margin)) return true;
  // 天府大道（南北轴 x = 0）
  if (Math.abs(x) <= m.tianfuHalfW + margin) return true;
  // 蜀都大道（东西轴 z = 0）
  if (Math.abs(z) <= m.shuduHalfW + margin) return true;
  // 一环路（±140）
  if (Math.abs(Math.abs(x) - m.innerRing) <= m.innerRingHalfW + margin && Math.abs(z) <= m.innerRing + m.innerRingHalfW + margin) {
    return true;
  }
  if (Math.abs(Math.abs(z) - m.innerRing) <= m.innerRingHalfW + margin && Math.abs(x) <= m.innerRing + m.innerRingHalfW + margin) {
    return true;
  }
  // 二环地面辅道（±260）
  if (Math.abs(Math.abs(x) - m.viaductRing) <= m.viaductHalfW + 2 + margin && Math.abs(z) <= m.viaductRing + m.viaductHalfW + 2 + margin) {
    return true;
  }
  if (Math.abs(Math.abs(z) - m.viaductRing) <= m.viaductHalfW + 2 + margin && Math.abs(x) <= m.viaductRing + m.viaductHalfW + 2 + margin) {
    return true;
  }
  // 次干道网格（±380）
  if (Math.abs(Math.abs(x) - 380) <= 5.5 + margin || Math.abs(Math.abs(z) - 380) <= 5.5 + margin) {
    return true;
  }
  return false;
}

/**
 * 判断 (x, z) 是否在 4S 车行、喷泉广场或 10 大地标预留净空区内
 */
export function isInReservedZone(x, z, extra = 0) {
  // 4S 超级车行 (-49, -50) 与门口提车区
  if (x >= -64 - extra && x <= -34 + extra && z >= -64 - extra && z <= -28 + extra) return true;
  // 中心喷泉小广场 (22, -22)
  if (Math.hypot(x - 22, z + 22) <= 10 + extra) return true;
  // 10 大地标预留净空圈
  for (let i = 0; i < CHENGDU_LANDMARKS.length; i++) {
    const lm = CHENGDU_LANDMARKS[i];
    const clearR = lm.id === 'global_center' ? 48 : lm.id === 'panda_base' ? 54 : lm.id === 'twin_towers' ? 36 : 28;
    if (Math.hypot(x - lm.x, z - lm.z) <= clearR + extra) return true;
  }
  return false;
}

/**
 * 返回 (x, z) 所属的成都五大片区元数据
 */
export function getChengduDistrict(x, z) {
  if (Math.abs(x) <= 132 && Math.abs(z) <= 132) return CHENGDU_DISTRICTS.center;
  if (z < -150) return CHENGDU_DISTRICTS.north;
  if (z > 145) return CHENGDU_DISTRICTS.south;
  if (x < -132) return CHENGDU_DISTRICTS.west;
  return CHENGDU_DISTRICTS.east;
}
