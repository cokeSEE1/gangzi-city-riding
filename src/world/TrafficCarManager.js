import * as THREE from 'three';
import { CAR_MODEL_MANIFEST, CAR_MODEL_OVERRIDES } from 'virtual:car-manifest';
import { buildChengduTrafficLanes } from './TrafficRoadNetwork.js';
import { instantiateTrafficCar, startCarCatalogStream } from './TrafficCarAssetPipeline.js';
import { onGlbQueueIdle } from './glbOptimizer.js';

const MAX_TRAFFIC_SLOTS = 24;
const MIN_TRAFFIC_SLOTS = 14;
const NEAR_LOD_DIST = 75;
const MID_LOD_DIST = 210;

export class TrafficCarManager {
  constructor(worldRoot, { getGroundHeight = null } = {}) {
    this.worldRoot = worldRoot;
    this.getGroundHeight = getGroundHeight;
    this._isSunset = false;
    this._streamingStarted = false;
    this._cancelStream = null;

    this.group = new THREE.Group();
    this.group.name = 'ChengduTrafficCars';
    if (this.worldRoot) this.worldRoot.add(this.group);

    this.lanes = buildChengduTrafficLanes();
    this._laneById = new Map(this.lanes.map((l) => [l.id, l]));
    this._laneBuckets = this.lanes.map(() => []);

    this._activeManifest = (Array.isArray(CAR_MODEL_MANIFEST) ? CAR_MODEL_MANIFEST : []).filter((item) => {
      const ov = CAR_MODEL_OVERRIDES?.[item.fileName] || CAR_MODEL_OVERRIDES?.[item.id];
      return !ov?.disabled;
    });

    this._prototypes = [];
    this._slots = [];
    this._groundColliders = [];
    this._interactiveVehicles = [];
    this._poseTmp = { x: 0, z: 0, dirX: 0, dirZ: 1, yaw: 0 };
    this._dummy = new THREE.Object3D();

    const poolCount =
      this._activeManifest.length === 0
        ? 0
        : Math.min(MAX_TRAFFIC_SLOTS, Math.max(MIN_TRAFFIC_SLOTS, this._activeManifest.length));

    this._buildFarLodInstances(Math.max(1, poolCount));
    this._initTrafficSlots(poolCount);

    this._stats = {
      manifestCount: this._activeManifest.length,
      loadedCount: 0,
      slotCount: poolCount,
      readySlots: 0,
      nearCount: 0,
      midCount: 0,
      farCount: 0,
    };

    // 优先保证首屏地标与街区建筑优化完毕后再开始后台流式拉取车流模型，附带兜底定时器
    if (poolCount > 0) {
      let kicked = false;
      const kick = () => {
        if (kicked) return;
        kicked = true;
        this.startStreaming();
      };
      onGlbQueueIdle(kick);
      setTimeout(kick, 2500);
    }
  }

  _buildFarLodInstances(capacity) {
    const bodyGeo = new THREE.BoxGeometry(1, 1, 1);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.42,
      metalness: 0.35,
    });
    this._farBodyInst = new THREE.InstancedMesh(bodyGeo, bodyMat, capacity);
    this._farBodyInst.frustumCulled = false;
    this._farBodyInst.castShadow = false;
    this._farBodyInst.receiveShadow = false;

    const lightGeo = new THREE.BoxGeometry(0.84, 0.24, 1.02);
    const lightMat = new THREE.MeshStandardMaterial({
      color: 0xfff4d6,
      emissive: 0xffd27d,
      emissiveIntensity: 0.25,
      roughness: 0.25,
    });
    this._farLightMat = lightMat;
    this._farLightInst = new THREE.InstancedMesh(lightGeo, lightMat, capacity);
    this._farLightInst.frustumCulled = false;
    this._farLightInst.castShadow = false;
    this._farLightInst.receiveShadow = false;

    const tmpColor = new THREE.Color(0x38bdf8);
    this._dummy.position.set(0, -80, 0);
    this._dummy.scale.setScalar(0.0001);
    this._dummy.updateMatrix();
    for (let i = 0; i < capacity; i++) {
      this._farBodyInst.setMatrixAt(i, this._dummy.matrix);
      this._farBodyInst.setColorAt(i, tmpColor);
      this._farLightInst.setMatrixAt(i, this._dummy.matrix);
    }
    this._farBodyInst.instanceMatrix.needsUpdate = true;
    if (this._farBodyInst.instanceColor) this._farBodyInst.instanceColor.needsUpdate = true;
    this._farLightInst.instanceMatrix.needsUpdate = true;

    this.group.add(this._farBodyInst, this._farLightInst);
  }

  _initTrafficSlots(poolCount) {
    if (poolCount <= 0 || this.lanes.length === 0) return;

    // 先统计每条车道分配到的槽位数量，以便均匀错开初始弧长里程
    const laneSlotAssignments = this.lanes.map(() => []);
    for (let i = 0; i < poolCount; i++) {
      const laneIdx = i % this.lanes.length;
      laneSlotAssignments[laneIdx].push(i);
    }

    for (let laneIdx = 0; laneIdx < this.lanes.length; laneIdx++) {
      const lane = this.lanes[laneIdx];
      const slotIds = laneSlotAssignments[laneIdx];
      const count = slotIds.length;
      if (count === 0) continue;

      for (let k = 0; k < count; k++) {
        const slotIndex = slotIds[k];
        const frac = (k + 0.35 + ((slotIndex * 37) % 10) * 0.03) / count;
        const startDist = (frac % 1) * lane.length;
        const pose = lane.sample(startDist, { x: 0, z: 0, dirX: 0, dirZ: 1, yaw: 0 });
        const initY = lane.isElevated
          ? lane.elevationY
          : (typeof this.getGroundHeight === 'function' ? this.getGroundHeight(pose.x, pose.z, 0) : 0);

        const carGroup = new THREE.Group();
        carGroup.visible = false;
        carGroup.position.set(pose.x, initY, pose.z);
        carGroup.rotation.set(0, pose.yaw, 0);
        this.group.add(carGroup);

        const collider = lane.isElevated
          ? null
          : { x: 99999, z: 99999, radius: 1.55, height: 1.75, standable: false };
        if (collider) {
          this._groundColliders.push(collider);
        }

        const slot = {
          index: slotIndex,
          laneIdx,
          lane,
          dist: startDist,
          x: pose.x,
          z: pose.z,
          y: initY,
          dirX: pose.dirX,
          dirZ: pose.dirZ,
          yaw: pose.yaw,
          pitch: 0,
          baseSpeed: lane.baseSpeed * (0.94 + ((slotIndex * 13) % 7) * 0.02),
          currentSpeed: lane.baseSpeed,
          overrideSpeed: null,
          yieldOverrideTimer: 0,
          isBraking: false,
          flashIntensity: null,
          ready: false,
          group: carGroup,
          detailGroup: null,
          frontAxle: null,
          rearAxle: null,
          shadowMeshes: [],
          headlightMats: [],
          taillightMats: [],
          wheelRadius: 0.34,
          dims: { w: 1.75, h: 1.25, l: 4.1 },
          accentColor: new THREE.Color(0x38bdf8),
          collider,
          _shadowsEnabled: true,
          _lastHeadIntensity: -1,
          _lastTailIntensity: -1,
          _farHidden: true,
        };

        this._slots[slotIndex] = slot;
        this._laneBuckets[laneIdx].push(slot);

        this._interactiveVehicles.push({
          kind: 'car',
          group: carGroup,
          baseSpeed: slot.baseSpeed,
          headlightMat: null,
          getSpeed: () => slot.currentSpeed,
          setSpeed: (v) => {
            slot.currentSpeed = v;
            slot.yieldOverrideTimer = 0.22;
          },
          setFlashIntensity: (intensity) => {
            slot.flashIntensity = intensity;
          },
        });
      }
    }
  }

  _populateSlot(slot, proto) {
    if (!slot || !proto || slot.ready) return;

    const instance = instantiateTrafficCar(proto);
    const ov = CAR_MODEL_OVERRIDES?.[proto.fileName] || CAR_MODEL_OVERRIDES?.[proto.id];
    if (ov && typeof ov.speed === 'number' && ov.speed > 1) {
      slot.overrideSpeed = ov.speed;
      slot.baseSpeed = ov.speed;
    }

    slot.detailGroup = instance.detailGroup;
    slot.frontAxle = instance.frontAxle;
    slot.rearAxle = instance.rearAxle;
    slot.shadowMeshes = instance.shadowMeshes;
    slot.headlightMats = instance.headlightMats;
    slot.taillightMats = instance.taillightMats;
    slot.wheelRadius = instance.wheelRadius;
    slot.dims = instance.dims;
    slot.accentColor.copy(instance.accentColor);
    slot.group.add(instance.detailGroup);

    if (slot.collider) {
      slot.collider.radius = Math.max(1.25, Math.min(1.85, Math.max(proto.dims.w, proto.dims.l * 0.45) * 0.72));
      slot.collider.height = Math.max(1.2, proto.dims.h);
      slot.collider.x = slot.x;
      slot.collider.z = slot.z;
    }

    if (this._farBodyInst.instanceColor) {
      this._farBodyInst.setColorAt(slot.index, slot.accentColor);
      this._farBodyInst.instanceColor.needsUpdate = true;
    }

    slot.ready = true;
    slot.group.visible = true;
    this._applySlotLights(slot, true);
    this._stats.readySlots += 1;
  }

  _applySlotLights(slot, force = false) {
    const headVal =
      slot.flashIntensity !== null
        ? slot.flashIntensity
        : this._isSunset
          ? 2.6
          : 0.25;
    if (force || Math.abs(headVal - slot._lastHeadIntensity) > 0.01) {
      slot._lastHeadIntensity = headVal;
      for (let i = 0; i < slot.headlightMats.length; i++) {
        slot.headlightMats[i].emissiveIntensity = headVal;
      }
    }

    const tailVal = slot.isBraking ? 3.5 : this._isSunset ? 1.85 : 0.25;
    if (force || Math.abs(tailVal - slot._lastTailIntensity) > 0.01) {
      slot._lastTailIntensity = tailVal;
      for (let i = 0; i < slot.taillightMats.length; i++) {
        slot.taillightMats[i].emissiveIntensity = tailVal;
      }
    }
  }

  _setSlotCastShadow(slot, enabled) {
    if (slot._shadowsEnabled === enabled) return;
    slot._shadowsEnabled = enabled;
    for (let i = 0; i < slot.shadowMeshes.length; i++) {
      slot.shadowMeshes[i].castShadow = enabled;
    }
  }

  _hideFarProxy(slot) {
    if (slot._farHidden) return;
    slot._farHidden = true;
    this._dummy.position.set(0, -80, 0);
    this._dummy.rotation.set(0, 0, 0);
    this._dummy.scale.setScalar(0.0001);
    this._dummy.updateMatrix();
    this._farBodyInst.setMatrixAt(slot.index, this._dummy.matrix);
    this._farLightInst.setMatrixAt(slot.index, this._dummy.matrix);
    return true;
  }

  startStreaming() {
    if (this._streamingStarted || this._activeManifest.length === 0) return;
    this._streamingStarted = true;

    let nextSlotToFill = 0;
    this._cancelStream = startCarCatalogStream(this._activeManifest, CAR_MODEL_OVERRIDES, {
      concurrency: 2,
      onPrototypeReady: (proto) => {
        this._prototypes.push(proto);
        this._stats.loadedCount = this._prototypes.length;

        while (nextSlotToFill < this._slots.length && this._slots[nextSlotToFill]?.ready) {
          nextSlotToFill += 1;
        }
        if (nextSlotToFill < this._slots.length) {
          this._populateSlot(this._slots[nextSlotToFill], proto);
          nextSlotToFill += 1;
        }
      },
      onComplete: () => {
        if (this._prototypes.length === 0) return;
        let pIdx = 0;
        for (let i = 0; i < this._slots.length; i++) {
          const slot = this._slots[i];
          if (slot && !slot.ready) {
            this._populateSlot(slot, this._prototypes[pIdx % this._prototypes.length]);
            pIdx += 1;
          }
        }
      },
    });
  }

  setTimeOfDay(mode) {
    this._isSunset = mode === 'sunset';
    if (this._farLightMat) {
      this._farLightMat.emissiveIntensity = this._isSunset ? 2.4 : 0.25;
    }
    for (let i = 0; i < this._slots.length; i++) {
      const slot = this._slots[i];
      if (slot?.ready) {
        this._applySlotLights(slot, true);
      }
    }
  }

  update(dt, focusPos = null, { isAerial = false, getGroundHeight = null } = {}) {
    const safeDt = Math.min(Math.max(dt || 0, 0), 0.08);
    if (safeDt <= 0 || this._slots.length === 0) return;

    const groundFn = getGroundHeight || this.getGroundHeight;
    let farDirty = false;
    let nearCount = 0;
    let midCount = 0;
    let farCount = 0;

    for (let lIdx = 0; lIdx < this._laneBuckets.length; lIdx++) {
      const laneCars = this._laneBuckets[lIdx];
      const len = laneCars.length;
      if (len === 0) continue;

      const lane = this.lanes[lIdx];
      const laneLen = lane.length;
      if (len > 1) {
        laneCars.sort((a, b) => a.dist - b.dist);
      }

      for (let i = 0; i < len; i++) {
        const car = laneCars[i];
        if (!car.ready) continue;

        if (car.yieldOverrideTimer > 0) {
          car.yieldOverrideTimer = Math.max(0, car.yieldOverrideTimer - safeDt);
          if (car.yieldOverrideTimer === 0) {
            car.flashIntensity = null;
          }
        }

        let targetSpeed = car.baseSpeed;
        let braking = false;

        // 1. 同车道前车跟车防追尾
        if (len > 1) {
          const ahead = laneCars[(i + 1) % len];
          if (ahead.ready) {
            const gap = (ahead.dist - car.dist + laneLen) % laneLen;
            if (gap < 15.0) {
              const factor = Math.max(0, Math.min(1, (gap - 6.8) / 8.2));
              targetSpeed = Math.min(targetSpeed, ahead.currentSpeed * 0.9 + factor * (car.baseSpeed * 0.25));
              if (gap < 7.5) {
                targetSpeed = 0;
                braking = true;
              } else if (factor < 0.55) {
                braking = true;
              }
            }
          }
        }

        // 2. 礼让前方玩家（仅限同高度层正前方窄走廊内）
        if (focusPos && Math.abs((focusPos.y ?? 0) - car.y) < 3.4) {
          const dx = focusPos.x - car.x;
          const dz = focusPos.z - car.z;
          const fwd = dx * car.dirX + dz * car.dirZ;
          const lat = Math.abs(dx * car.dirZ - dz * car.dirX);
          if (fwd > 0.4 && fwd < 11.5 && lat < 2.55) {
            targetSpeed = 0;
            braking = true;
          }
        }

        // 3. 响应 CityInteractions（按 F 鸣笛/靠近礼让）
        if (car.yieldOverrideTimer > 0) {
          targetSpeed = Math.min(targetSpeed, car.baseSpeed * 0.15);
          braking = true;
        }

        car.isBraking = braking;
        const dampRate = braking ? 7.5 : 2.6;
        car.currentSpeed += (targetSpeed - car.currentSpeed) * Math.min(1, safeDt * dampRate);
        if (car.currentSpeed < 0.02 && targetSpeed === 0) car.currentSpeed = 0;

        car.dist = (car.dist + car.currentSpeed * safeDt) % laneLen;
        const pose = lane.sample(car.dist, this._poseTmp);
        car.x = pose.x;
        car.z = pose.z;
        car.dirX = pose.dirX;
        car.dirZ = pose.dirZ;
        let yawDelta = pose.yaw - car.yaw;
        while (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
        while (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
        car.yaw += yawDelta * Math.min(1, safeDt * 12);

        // 4. 桥面高程贴合与平滑俯仰角
        if (lane.isElevated) {
          car.y = lane.elevationY;
          car.pitch = 0;
        } else if (typeof groundFn === 'function') {
          const hCenter = groundFn(car.x, car.z, car.y);
          const hFront = groundFn(car.x + car.dirX * 1.6, car.z + car.dirZ * 1.6, car.y);
          const hRear = groundFn(car.x - car.dirX * 1.6, car.z - car.dirZ * 1.6, car.y);
          const targetPitch = Math.max(-0.28, Math.min(0.28, -Math.atan2(hFront - hRear, 3.2)));
          const smooth = 1 - Math.exp(-12 * safeDt);
          car.y += (hCenter - car.y) * smooth;
          car.pitch += (targetPitch - car.pitch) * smooth;
        }

        car.group.position.set(car.x, car.y, car.z);
        car.group.rotation.set(car.pitch, car.yaw, 0);

        if (car.collider) {
          car.collider.x = car.x;
          car.collider.z = car.z;
        }

        // 5. 三级距离与高空 LOD 切换
        const distToFocus = focusPos ? Math.hypot(car.x - focusPos.x, car.z - focusPos.z) : 0;

        if (!isAerial && distToFocus < NEAR_LOD_DIST) {
          nearCount += 1;
          if (car.detailGroup && !car.detailGroup.visible) car.detailGroup.visible = true;
          this._setSlotCastShadow(car, true);

          const spin = (car.currentSpeed * safeDt) / Math.max(0.2, car.wheelRadius);
          if (car.frontAxle) car.frontAxle.rotation.x += spin;
          if (car.rearAxle) car.rearAxle.rotation.x += spin;

          this._applySlotLights(car);
          if (this._hideFarProxy(car)) farDirty = true;
        } else if (!isAerial && distToFocus < MID_LOD_DIST) {
          midCount += 1;
          if (car.detailGroup && !car.detailGroup.visible) car.detailGroup.visible = true;
          this._setSlotCastShadow(car, false);
          this._applySlotLights(car);
          if (this._hideFarProxy(car)) farDirty = true;
        } else {
          farCount += 1;
          if (car.detailGroup && car.detailGroup.visible) car.detailGroup.visible = false;
          car._farHidden = false;

          const bodyH = car.dims.h * 0.72;
          this._dummy.position.set(car.x, car.y + bodyH * 0.5 + 0.18, car.z);
          this._dummy.rotation.set(car.pitch, car.yaw, 0);
          this._dummy.scale.set(car.dims.w * 0.92, bodyH, car.dims.l * 0.92);
          this._dummy.updateMatrix();
          this._farBodyInst.setMatrixAt(car.index, this._dummy.matrix);

          this._dummy.position.set(car.x, car.y + 0.45, car.z);
          this._dummy.scale.set(car.dims.w * 0.85, 0.25, car.dims.l * 0.94);
          this._dummy.updateMatrix();
          this._farLightInst.setMatrixAt(car.index, this._dummy.matrix);
          farDirty = true;
        }
      }
    }

    if (farDirty) {
      this._farBodyInst.instanceMatrix.needsUpdate = true;
      this._farLightInst.instanceMatrix.needsUpdate = true;
    }

    this._stats.nearCount = nearCount;
    this._stats.midCount = midCount;
    this._stats.farCount = farCount;
  }

  getDynamicColliders() {
    return this._groundColliders;
  }

  getInteractiveVehicles() {
    return this._interactiveVehicles;
  }

  getStats() {
    return { ...this._stats };
  }

  dispose() {
    this._cancelStream?.();
    this._cancelStream = null;
  }
}
