/**
 * 成都大世界全局配置与功能开关（Feature Flags）
 * 支持 URL 查询参数覆盖，方便随时回归测试旧玩法：
 *   ?delivery=1  启用外卖配送与顾客系统
 *   ?fish=1      启用小鱼干收集系统
 *   ?stores=1    启用旧版 4 家品牌外卖店
 *   ?perf=0      关闭性能监控浮窗
 *   ?legacy=1    切回旧版 200×200 地图
 */

function readUrlFlag(name, defaultValue) {
  if (typeof window === 'undefined' || !window.location) return defaultValue;
  try {
    const params = new URLSearchParams(window.location.search);
    if (!params.has(name)) return defaultValue;
    const raw = String(params.get(name)).toLowerCase();
    return raw === '1' || raw === 'true' || raw === 'on';
  } catch {
    return defaultValue;
  }
}

export const FEATURE_FLAGS = Object.freeze({
  enableDelivery: readUrlFlag('delivery', false),
  enableFish: readUrlFlag('fish', false),
  enableBrandStores: readUrlFlag('stores', false),
  enablePerfHUD: readUrlFlag('perf', true),
  useLegacyMap: readUrlFlag('legacy', false),
});

export const WORLD_CONFIG = Object.freeze({
  // 阶段 1 先在现有 200×200 地图上跑通大世界引擎底座，阶段 2 切换至 1000×1000 成都骨架
  targetCitySize: 1000,
  targetBounds: 485,
  chunkSize: 100,
  backdropRingWidth: 250,

  camera: Object.freeze({
    baseFov: 44,
    groundFar: 650,
    aerialFar: 1600,
    aerialAltitudeThreshold: 30,
  }),

  shadow: Object.freeze({
    mapSize: 2048,
    groundFrustum: 120,
    aerialFrustum: 340,
    sunDistance: 180,
  }),

  spatialGrid: Object.freeze({
    cellSize: 20,
    queryRadiusWalk: 8,
    queryRadiusVehicle: 14,
  }),
});

/**
 * 成都 1000×1000m 地标蓝图注册表（坐标范围 [-500, +500]，-Z 为北，+Z 为南）
 * 阶段 2/3 将直接按此注册表生成城市骨架、3 级 LOD 地标与大地图传送点
 */
export const CHENGDU_LANDMARKS = Object.freeze([
  { id: 'ifs_panda', name: 'IFS 爬墙大熊猫', district: '中区·春熙路', x: 28, z: 26, priority: 1 },
  { id: 'taikooli', name: '远洋太古里', district: '中区·春熙路', x: 78, z: 28, priority: 2 },
  { id: 'anshun_bridge', name: '安顺廊桥 · 九眼桥', district: '中东·锦江', x: 155, z: 95, priority: 1 },
  { id: 'panda_tower_339', name: '天府熊猫塔 (339)', district: '东区·猛追湾', x: 260, z: -110, priority: 1 },
  { id: 'twin_towers', name: '金融城天府双塔', district: '南区·金融城', x: 0, z: 280, priority: 1 },
  { id: 'jiaozi_ring', name: '交子之环', district: '南区·金融城', x: 0, z: 220, priority: 1 },
  { id: 'global_center', name: '新世纪环球中心', district: '南区·高新南', x: 0, z: 410, priority: 2 },
  { id: 'kuanzhai_jinli', name: '宽窄巷子 · 锦里茶馆', district: '西区·老城', x: -250, z: 30, priority: 2 },
  { id: 'panda_base', name: '大熊猫繁育研究基地', district: '北区·生态竹海', x: 0, z: -360, priority: 3 },
  { id: 'eastern_suburb', name: '东郊记忆文创园', district: '东区·成华', x: 350, z: -140, priority: 3 },
]);
