import { CHENGDU_METRICS } from './ChengduLayout.js';

/**
 * 基于直线段与圆弧段构建连续闭合的车道轨迹，支持 O(log N) 零 GC 弧长采样。
 * 坐标系约定：
 * - XZ 为水平面（+X 东，+Z 南），Y 为高度
 * - yaw = Math.atan2(dirX, dirZ) 对应车辆局部 +Z 轴朝向
 */

function makeLineSegment(x0, z0, x1, z1) {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  const dirX = len > 1e-6 ? dx / len : 0;
  const dirZ = len > 1e-6 ? dz / len : 1;
  const yaw = Math.atan2(dirX, dirZ);
  return {
    type: 'line',
    x0,
    z0,
    x1,
    z1,
    dirX,
    dirZ,
    yaw,
    length: len,
  };
}

function makeArcSegment(cx, cz, radius, startAngle, endAngle) {
  const delta = endAngle - startAngle;
  const len = Math.abs(delta) * radius;
  const sign = delta >= 0 ? 1 : -1;
  return {
    type: 'arc',
    cx,
    cz,
    radius,
    startAngle,
    delta,
    sign,
    length: len,
  };
}

function buildLoopPath(id, segments, options = {}) {
  const validSegments = segments.filter((s) => s && s.length > 1e-4);
  const cumLengths = new Float64Array(validSegments.length + 1);
  let total = 0;
  for (let i = 0; i < validSegments.length; i++) {
    total += validSegments[i].length;
    cumLengths[i + 1] = total;
  }

  function sample(dist, out = {}) {
    if (total <= 1e-6 || validSegments.length === 0) {
      out.x = 0;
      out.z = 0;
      out.dirX = 0;
      out.dirZ = 1;
      out.yaw = 0;
      return out;
    }

    const d = ((dist % total) + total) % total;

    let lo = 0;
    let hi = validSegments.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cumLengths[mid + 1] <= d) lo = mid + 1;
      else hi = mid;
    }

    const seg = validSegments[lo];
    const localD = d - cumLengths[lo];
    const t = seg.length > 1e-6 ? Math.min(1, Math.max(0, localD / seg.length)) : 0;

    if (seg.type === 'line') {
      out.x = seg.x0 + (seg.x1 - seg.x0) * t;
      out.z = seg.z0 + (seg.z1 - seg.z0) * t;
      out.dirX = seg.dirX;
      out.dirZ = seg.dirZ;
      out.yaw = seg.yaw;
    } else {
      const a = seg.startAngle + seg.delta * t;
      const cosA = Math.cos(a);
      const sinA = Math.sin(a);
      out.x = seg.cx + seg.radius * cosA;
      out.z = seg.cz + seg.radius * sinA;
      out.dirX = -sinA * seg.sign;
      out.dirZ = cosA * seg.sign;
      out.yaw = Math.atan2(out.dirX, out.dirZ);
    }
    return out;
  }

  return {
    id,
    label: options.label || id,
    elevationY: options.elevationY ?? 0,
    isElevated: Boolean(options.isElevated),
    baseSpeed: options.baseSpeed ?? 11.0,
    length: total,
    sample,
  };
}

function buildRoundedSquareLoop(id, radius, cornerRadius, clockwise, options = {}) {
  const R = radius;
  const r = Math.min(cornerRadius, R * 0.45);
  const segs = [];

  if (clockwise) {
    segs.push(makeLineSegment(-R + r, -R, R - r, -R));
    segs.push(makeArcSegment(R - r, -R + r, r, -Math.PI * 0.5, 0));
    segs.push(makeLineSegment(R, -R + r, R, R - r));
    segs.push(makeArcSegment(R - r, R - r, r, 0, Math.PI * 0.5));
    segs.push(makeLineSegment(R - r, R, -R + r, R));
    segs.push(makeArcSegment(-R + r, R - r, r, Math.PI * 0.5, Math.PI));
    segs.push(makeLineSegment(-R, R - r, -R, -R + r));
    segs.push(makeArcSegment(-R + r, -R + r, r, Math.PI, Math.PI * 1.5));
  } else {
    segs.push(makeLineSegment(-R, -R + r, -R, R - r));
    segs.push(makeArcSegment(-R + r, R - r, r, Math.PI, Math.PI * 0.5));
    segs.push(makeLineSegment(-R + r, R, R - r, R));
    segs.push(makeArcSegment(R - r, R - r, r, Math.PI * 0.5, 0));
    segs.push(makeLineSegment(R, R - r, R, -R + r));
    segs.push(makeArcSegment(R - r, -R + r, r, 0, -Math.PI * 0.5));
    segs.push(makeLineSegment(R - r, -R, -R + r, -R));
    segs.push(makeArcSegment(-R + r, -R + r, r, -Math.PI * 0.5, -Math.PI));
  }

  return buildLoopPath(id, segs, options);
}

/**
 * 构建一环路双向 C 型闭合环线（覆盖北一环、西一环、南一环，右侧通行）：
 * - 避开东一环 x=+140 无桥河段与西一环 (-140, -40) 跳台
 * - 东西向止于 x=+118（锦江河岸西侧干燥沥青路面），平滑 U 形掉头回行
 */
function buildInnerRingCLoop() {
  const ring = CHENGDU_METRICS.innerRing; // 140
  const off = 3.4;
  const rOut = ring + off; // 143.4
  const rIn = ring - off; // 136.6
  const xEastTurn = 118;
  const crOut = 8.5;
  const crIn = 7.5;

  const segs = [
    // 北一环外侧车道西行 (z = -143.4)
    makeLineSegment(xEastTurn, -rOut, -rOut + crOut, -rOut),
    // 西北外角逆时针圆弧
    makeArcSegment(-rOut + crOut, -rOut + crOut, crOut, -Math.PI * 0.5, -Math.PI),
    // 西一环外侧车道南行 (x = -143.4)
    makeLineSegment(-rOut, -rOut + crOut, -rOut, rOut - crOut),
    // 西南外角逆时针圆弧
    makeArcSegment(-rOut + crOut, rOut - crOut, crOut, Math.PI, Math.PI * 0.5),
    // 南一环外侧车道东行 (z = +143.4)
    makeLineSegment(-rOut + crOut, rOut, xEastTurn, rOut),
    // 南端 U 形掉头（从外侧 +143.4 逆时针转入内侧 +136.6）
    makeArcSegment(xEastTurn, ring, off, Math.PI * 0.5, -Math.PI * 0.5),
    // 南一环内侧车道西行 (z = +136.6)
    makeLineSegment(xEastTurn, rIn, -rIn + crIn, rIn),
    // 西南内角顺时针圆弧
    makeArcSegment(-rIn + crIn, rIn - crIn, crIn, Math.PI * 0.5, Math.PI),
    // 西一环内侧车道北行 (x = -136.6)
    makeLineSegment(-rIn, rIn - crIn, -rIn, -rIn + crIn),
    // 西北内角顺时针圆弧
    makeArcSegment(-rIn + crIn, -rIn + crIn, crIn, Math.PI, Math.PI * 1.5),
    // 北一环内侧车道东行 (z = -136.6)
    makeLineSegment(-rIn + crIn, -rIn, xEastTurn, -rIn),
    // 北端 U 形掉头（从内侧 -136.6 逆时针转入外侧 -143.4）
    makeArcSegment(xEastTurn, -ring, off, Math.PI * 0.5, -Math.PI * 0.5),
  ];

  return buildLoopPath('inner_ring_c_loop', segs, {
    label: '一环路双向',
    elevationY: 0,
    isElevated: false,
    baseSpeed: 10.8,
  });
}

/**
 * 构建天府大道南北双向 + 天府广场逆时针环岛闭合车道
 */
function buildTianfuAveLoop() {
  const laneOff = 4.6;
  const plazaR = 13.8;
  const zNorthEnd = -325;
  const zSouthEnd = 246;
  const enterZ = Math.sqrt(plazaR * plazaR - laneOff * laneOff);

  const nwAngle = Math.atan2(-enterZ, -laneOff);
  const swAngle = -Math.PI * 2 + Math.atan2(enterZ, -laneOff);
  const seAngle = Math.atan2(enterZ, laneOff);
  const neAngle = Math.atan2(-enterZ, laneOff);

  const segs = [
    makeLineSegment(-laneOff, zNorthEnd, -laneOff, -enterZ),
    makeArcSegment(0, 0, plazaR, nwAngle, swAngle),
    makeLineSegment(-laneOff, enterZ, -laneOff, zSouthEnd),
    makeArcSegment(0, zSouthEnd, laneOff, Math.PI, 0),
    makeLineSegment(laneOff, zSouthEnd, laneOff, enterZ),
    makeArcSegment(0, 0, plazaR, seAngle, neAngle),
    makeLineSegment(laneOff, -enterZ, laneOff, zNorthEnd),
    makeArcSegment(0, zNorthEnd, laneOff, 0, -Math.PI),
  ];

  return buildLoopPath('tianfu_ave', segs, {
    label: '天府大道双向',
    elevationY: 0,
    isElevated: false,
    baseSpeed: 12.6,
  });
}

/**
 * 构建蜀都大道东西双向 + 天府广场逆时针环岛闭合车道
 */
function buildShuduAveLoop() {
  const laneOff = 4.2;
  const plazaR = 13.8;
  const xWestEnd = -435;
  const xEastEnd = 435;
  const enterX = Math.sqrt(plazaR * plazaR - laneOff * laneOff);

  const swAngle = Math.atan2(laneOff, -enterX);
  const seAngle = Math.atan2(laneOff, enterX);
  const neAngle = Math.atan2(-laneOff, enterX);
  const nwAngle = Math.atan2(-laneOff, -enterX);

  const segs = [
    makeLineSegment(xWestEnd, laneOff, -enterX, laneOff),
    makeArcSegment(0, 0, plazaR, swAngle, seAngle),
    makeLineSegment(enterX, laneOff, xEastEnd, laneOff),
    makeArcSegment(xEastEnd, 0, laneOff, Math.PI * 0.5, -Math.PI * 0.5),
    makeLineSegment(xEastEnd, -laneOff, enterX, -laneOff),
    makeArcSegment(0, 0, plazaR, neAngle, nwAngle),
    makeLineSegment(-enterX, -laneOff, xWestEnd, -laneOff),
    makeArcSegment(xWestEnd, 0, laneOff, -Math.PI * 0.5, -Math.PI * 1.5),
  ];

  return buildLoopPath('shudu_ave', segs, {
    label: '蜀都大道双向',
    elevationY: 0,
    isElevated: false,
    baseSpeed: 12.2,
  });
}

/**
 * 构建成都全城 6 条无冲突分道有向交通环线（右侧通行、平滑圆角转弯、全路障/桥墩/水系避让）
 */
export function buildChengduTrafficLanes() {
  const M = CHENGDU_METRICS;

  return [
    buildTianfuAveLoop(),
    buildShuduAveLoop(),
    buildInnerRingCLoop(),
    // 二环高架（中心线 ±260m，高 7.5m，半宽 6.0m）
    buildRoundedSquareLoop('viaduct_cw', M.viaductRing - 3.1, 8.0, true, {
      label: '二环高架内环',
      elevationY: M.viaductHeight,
      isElevated: true,
      baseSpeed: 14.5,
    }),
    buildRoundedSquareLoop('viaduct_ccw', M.viaductRing + 3.1, 9.0, false, {
      label: '二环高架外环',
      elevationY: M.viaductHeight,
      isElevated: true,
      baseSpeed: 15.0,
    }),
    // 二环地面辅道内圈（R=256.2，避开中心桥墩 ±1.4m、内侧匝道、水系与南二环双子塔基座）
    buildRoundedSquareLoop('second_ground_cw', M.viaductRing - 3.8, 7.5, true, {
      label: '二环地面辅道',
      elevationY: 0,
      isElevated: false,
      baseSpeed: 10.6,
    }),
  ];
}
