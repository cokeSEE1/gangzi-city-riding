/**
 * 载具公共物理与碰撞/跳台辅助函数（Bicycle / TailgScooter / DeliveryCar / WhalePlane 共用）
 */

export function isPointInRamp(x, z, ramp) {
  if (!ramp) return false;

  if (
    typeof ramp.minX === 'number' &&
    typeof ramp.maxX === 'number' &&
    typeof ramp.minZ === 'number' &&
    typeof ramp.maxZ === 'number'
  ) {
    return x >= ramp.minX && x <= ramp.maxX && z >= ramp.minZ && z <= ramp.maxZ;
  }

  const rx = ramp.x ?? ramp.position?.x ?? 0;
  const rz = ramp.z ?? ramp.position?.z ?? 0;
  const dx = x - rx;
  const dz = z - rz;

  if (typeof ramp.width === 'number' && typeof ramp.length === 'number') {
    const rotY = ramp.rotY ?? ramp.rotationY ?? ramp.rotation ?? 0;
    const cos = Math.cos(-rotY);
    const sin = Math.sin(-rotY);
    const localX = dx * cos - dz * sin;
    const localZ = dx * sin + dz * cos;
    return (
      Math.abs(localX) <= ramp.width * 0.5 + 0.35 &&
      Math.abs(localZ) <= ramp.length * 0.5 + 0.35
    );
  }

  const radius = ramp.radius ?? ramp.r ?? 1.65;
  return Math.hypot(dx, dz) <= radius;
}

export function isFacingRamp(forwardX, forwardZ, speed, ramp) {
  if (!ramp || speed <= 0) return false;
  if (typeof ramp.dirX === 'number' && typeof ramp.dirZ === 'number') {
    const len = Math.hypot(ramp.dirX, ramp.dirZ);
    if (len > 1e-5) {
      const dot = (forwardX * ramp.dirX + forwardZ * ramp.dirZ) / len;
      return dot > 0.25;
    }
  }
  return true;
}

export function resolveVehicleCollisions({
  nextX,
  nextZ,
  vx,
  vz,
  speed,
  forwardX,
  forwardZ,
  vehicleRadius,
  vehicleY,
  colliders,
  defaultHeight = 4.0,
}) {
  let x = nextX;
  let z = nextZ;
  let curVx = vx;
  let curVz = vz;
  let curSpeed = speed;
  let supportY = 0;
  let maxImpactSpeed = 0;
  let impactNormal = null;

  if (!Array.isArray(colliders)) {
    return { nextX: x, nextZ: z, speed: curSpeed, supportY, maxImpactSpeed, impactNormal };
  }

  for (let i = 0; i < colliders.length; i += 1) {
    const c = colliders[i];
    if (!c) continue;

    const cx = c.x ?? c.position?.x ?? 0;
    const cz = c.z ?? c.position?.z ?? 0;
    const cr = c.radius ?? c.r ?? 0.6;
    const typeStr = String(c.type ?? c.kind ?? '').toLowerCase();
    const isStandable =
      typeStr.includes('rock') ||
      typeStr.includes('stone') ||
      Boolean(c.standable) ||
      Boolean(c.walkable) ||
      Boolean(c.canJumpOn);
    const topY = c.topY ?? c.height ?? (isStandable ? 0.65 : defaultHeight);

    const dx = x - cx;
    const dz = z - cz;
    const dSq = dx * dx + dz * dz;
    const minDist = vehicleRadius + cr;

    if (dSq < minDist * minDist) {
      if (vehicleY >= topY - 0.22) {
        if (isStandable) {
          supportY = Math.max(supportY, topY);
        }
        continue;
      }

      const dist = Math.sqrt(dSq);
      const nx = dist > 1e-5 ? dx / dist : forwardX;
      const nz = dist > 1e-5 ? dz / dist : forwardZ;
      x = cx + nx * minDist;
      z = cz + nz * minDist;

      const inwardDot = curVx * nx + curVz * nz;
      if (inwardDot < 0) {
        curVx -= inwardDot * nx;
        curVz -= inwardDot * nz;
        curSpeed = (curVx * forwardX + curVz * forwardZ) * 0.88;
        const impact = Math.abs(inwardDot);
        if (impact > maxImpactSpeed) {
          maxImpactSpeed = impact;
          impactNormal = { x: nx, z: nz };
        }
      }
    }
  }

  return { nextX: x, nextZ: z, speed: curSpeed, supportY, maxImpactSpeed, impactNormal };
}
