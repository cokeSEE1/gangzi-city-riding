import * as THREE from 'three';

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/**
 * 统一载具反馈分发器（将 main.js 中零散的事件与粒子/音效/镜头反馈解耦）
 */
export class VehicleFeedbackRouter {
  constructor({ vehicleAudio, sfx, feelFX, particles }) {
    this.vehicleAudio = vehicleAudio;
    this.sfx = sfx;
    this.feelFX = feelFX;
    this.particles = particles;

    this._airTime = 0;
    this._driftTime = 0;
    this._dustTimer = 0;
    this._exhaustTimer = 0;
    this._lastCrashPopAt = -10;
    this._lastDriftPopAt = -10;
    this._nowSec = 0;
    this._backDir = new THREE.Vector3();
    this._tempPos = new THREE.Vector3();
  }

  reset() {
    this._airTime = 0;
    this._driftTime = 0;
    this._dustTimer = 0;
    this._exhaustTimer = 0;
  }

  handle(vState, ctx) {
    if (!vState || !ctx?.vehicle) return;

    const dt = Math.max(0, ctx.rawDt || 0);
    this._nowSec += dt;

    const { vehicle, vehicleCategory: type, livingRig } = ctx;
    const pos = vehicle.getPosition();
    const yaw = vehicle.getRotationY();
    const absSpeed = Math.abs(vState.speed || 0);
    const isAir = type === 'plane' ? Boolean(vState.isFlying) : Boolean(vState.isJumping);

    this._backDir.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    const wheelAnchors = typeof vehicle.getWheelAnchors === 'function' ? vehicle.getWheelAnchors() : [pos];

    if (isAir) {
      this._airTime += dt;
    }

    // 1. 手动起跳 / 跳台起飞 / 鲸鱼升空
    if (vState.justJumped) {
      this.vehicleAudio?.onJump?.(type);
      this.feelFX?.triggerFovKick?.(3.0, 0.25);
      for (const wp of wheelAnchors) {
        this.particles?.emitDust?.(wp, Math.max(3, Math.round(6 / wheelAnchors.length)));
      }
    }

    if (vState.tookOff) {
      this.sfx?.playRampWhoosh?.();
      this.feelFX?.popText?.(pos, '🐳 鲸鱼起飞!', 'mint');
      livingRig?.triggerReaction?.('fish');
    }

    if (vState.rampJumped) {
      this.sfx?.playJump?.();
      this.sfx?.playRampWhoosh?.();
      this.feelFX?.triggerRampJump?.();
      this.feelFX?.popText?.(pos, '🚀 完美起飞!', 'gold');
      this.particles?.emitSparkle?.(pos, 12);
      livingRig?.triggerReaction?.('fish');
    }

    // 2. Shift 加速点火
    if (vState.justBoosted) {
      this.vehicleAudio?.onBoostStart?.(type);
      this.feelFX?.triggerFovKick?.(4.5, 0.32);
      if (type === 'plane') {
        vehicle.emitBubbleBurst?.(6);
      } else if (typeof vehicle.getExhaustAnchors === 'function') {
        for (const ep of vehicle.getExhaustAnchors()) {
          this.particles?.emitExhaust?.(ep, this._backDir, true);
        }
      }
    }

    // 3. 落地冲击（按落速分级 + 气浪环 + 滞空特技奖励）
    if (vState.justLanded) {
      const impactVy = Math.max(1.5, vState.impactVy || 4.0);
      const landStrength = clamp((impactVy - 2.0) / 12.0, 0.15, 1.0);
      this.vehicleAudio?.onLand?.(type, impactVy);
      this.feelFX?.addTrauma?.(0.22 * landStrength, { x: 0, y: -1, z: 0 });
      this.particles?.emitShockwaveRing?.(
        pos,
        type === 'plane' ? 2.6 : 1.7,
        type === 'plane' ? 0xe0f2fe : 0xfef3c7,
      );
      if (type === 'plane') {
        vehicle.emitBubbleBurst?.(8);
      } else {
        for (const wp of wheelAnchors) {
          this.particles?.emitDust?.(wp, Math.round((5 + landStrength * 6) / wheelAnchors.length));
        }
      }
      if (this._airTime > 0.75) {
        this.feelFX?.popText?.(pos, '✨ 完美落地!', 'mint');
        livingRig?.triggerReaction?.('fish');
      }
      this._airTime = 0;
    } else if (!isAir) {
      this._airTime = 0;
    }

    // 4. 碰撞冲击（顿帧 + 方向性 Trauma 震屏 + 火花 + 漫画音效字）
    if (vState.bumped) {
      const impactSpeed = Math.max(2.0, vState.impactSpeed || absSpeed || 4.0);
      const hitStrength = clamp((impactSpeed - 2.5) / 16.0, 0.08, 1.0);
      this.vehicleAudio?.onCrash?.(type, impactSpeed);
      if (hitStrength > 0.3) {
        this.feelFX?.triggerImpactHitstop?.(hitStrength);
      }
      const norm = vState.impactNormal || this._backDir;
      const rollSign = Math.random() > 0.5 ? 1 : -1;
      this.feelFX?.addTrauma?.(0.28 + hitStrength * 0.55, norm, rollSign * hitStrength);
      this._tempPos.set(
        pos.x - (norm.x || 0) * 0.6,
        pos.y || 0,
        pos.z - (norm.z || 0) * 0.6,
      );
      this.particles?.emitImpactBurst?.(this._tempPos, norm, hitStrength);
      livingRig?.triggerReaction?.('bump');

      if (this._nowSec - this._lastCrashPopAt >= 2.5) {
        this._lastCrashPopAt = this._nowSec;
        const label = hitStrength > 0.7 ? '💥 咣当!' : hitStrength > 0.35 ? '咣!' : '咚!';
        const style = hitStrength > 0.7 ? 'coral' : hitStrength > 0.35 ? 'gold' : 'white';
        this.feelFX?.popText?.(pos, label, style);
      }
    }

    // 5. 漂移 / 急刹胎印、胎烟与漂移火花
    const isHardBrake = Boolean(vState.isBraking && absSpeed > 5.5 && !isAir && type !== 'plane');
    const isDriftGround = Boolean(vState.isDrifting && !isAir && type !== 'plane');
    if (isDriftGround) {
      this._driftTime += dt;
    } else {
      this._driftTime = 0;
    }

    if (isDriftGround || isHardBrake) {
      let skidOpts;
      if (type === 'car' && vehicle.spec) {
        const halfT = (vehicle.spec.track || 1.52) * 0.5;
        const rearZ = vehicle.spec.wbR ?? -1.16;
        skidOpts = {
          wheelOffsets: [{ x: -halfT, z: rearZ }, { x: halfT, z: rearZ }],
          width: 0.24,
          color: 0x1c2028,
        };
      } else {
        const rearZ = type === 'scooter' ? -0.66 : -0.82;
        skidOpts = {
          wheelOffsets: [{ x: 0, z: rearZ }],
          width: 0.15,
          color: 0x22262e,
        };
      }
      this.feelFX?.emitSkid?.(pos, yaw, skidOpts);

      this._dustTimer += dt;
      const interval = isDriftGround ? 0.04 : 0.06;
      if (this._dustTimer >= interval) {
        this._dustTimer = 0;
        for (const wp of wheelAnchors) {
          this.particles?.emitTireSmoke?.(wp, null, 2);
          if (isDriftGround && this._driftTime > 0.35) {
            this.particles?.emitDriftSparks?.(wp, this._backDir, 2);
          }
        }
      }

      if (isDriftGround && this._driftTime > 1.4 && this._nowSec - this._lastDriftPopAt >= 2.5) {
        this._lastDriftPopAt = this._nowSec;
        this.feelFX?.popText?.(pos, '🔥 漂移!', 'gold');
      }
    } else if (type !== 'plane' && absSpeed > 8.5 && !isAir) {
      this._dustTimer += dt;
      if (this._dustTimer >= 0.08) {
        this._dustTimer = 0;
        for (const wp of wheelAnchors) {
          this.particles?.emitDust?.(wp, 2);
        }
      }
    }

    // 6. 汽车加速尾气与喷焰
    if (type === 'car' && typeof vehicle.getExhaustAnchors === 'function' && (vState.isBoosting || (vState.isAccelerating && absSpeed > 4.0))) {
      this._exhaustTimer += dt;
      const exInterval = vState.isBoosting ? 0.045 : 0.11;
      if (this._exhaustTimer >= exInterval) {
        this._exhaustTimer = 0;
        for (const ep of vehicle.getExhaustAnchors()) {
          this.particles?.emitExhaust?.(ep, this._backDir, Boolean(vState.isBoosting));
        }
      }
    }
  }
}
