import * as THREE from 'three';

const SOFT_POOL_SIZE = 200;
const SPARK_POOL_SIZE = 120;
const RING_POOL_SIZE = 8;

export class ParticleSystem {
  constructor(scene, _legacyMax = 160) {
    this.scene = scene;
    this._dummy = new THREE.Object3D();
    this._colorTmp = new THREE.Color();

    // 1. 柔和尘烟/胎烟/尾气 InstancedMesh 池（1 次 Draw Call）
    const softGeo = new THREE.IcosahedronGeometry(0.11, 0);
    const softMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.92,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    this._softInst = new THREE.InstancedMesh(softGeo, softMat, SOFT_POOL_SIZE);
    this._softInst.frustumCulled = false;
    this._softPool = [];
    this._softCursor = 0;

    for (let i = 0; i < SOFT_POOL_SIZE; i++) {
      this._softPool.push({
        active: false,
        age: 0,
        life: 0.5,
        gravity: 0,
        baseScale: 1,
        grow: 0,
        x: 0,
        y: -20,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rotY: 0,
      });
      this._dummy.position.set(0, -20, 0);
      this._dummy.scale.setScalar(0.0001);
      this._dummy.updateMatrix();
      this._softInst.setMatrixAt(i, this._dummy.matrix);
      this._softInst.setColorAt(i, this._colorTmp.setHex(0xd8e8d2));
    }
    this._softInst.instanceMatrix.needsUpdate = true;
    if (this._softInst.instanceColor) this._softInst.instanceColor.needsUpdate = true;
    this.scene.add(this._softInst);

    // 2. 高亮火花/星芒 InstancedMesh 池（AdditiveBlending，1 次 Draw Call）
    const sparkGeo = new THREE.OctahedronGeometry(0.085, 0);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this._sparkInst = new THREE.InstancedMesh(sparkGeo, sparkMat, SPARK_POOL_SIZE);
    this._sparkInst.frustumCulled = false;
    this._sparkPool = [];
    this._sparkCursor = 0;

    for (let i = 0; i < SPARK_POOL_SIZE; i++) {
      this._sparkPool.push({
        active: false,
        age: 0,
        life: 0.4,
        gravity: -8,
        baseScale: 1,
        x: 0,
        y: -20,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rotY: 0,
      });
      this._dummy.position.set(0, -20, 0);
      this._dummy.scale.setScalar(0.0001);
      this._dummy.updateMatrix();
      this._sparkInst.setMatrixAt(i, this._dummy.matrix);
      this._sparkInst.setColorAt(i, this._colorTmp.setHex(0xfde047));
    }
    this._sparkInst.instanceMatrix.needsUpdate = true;
    if (this._sparkInst.instanceColor) this._sparkInst.instanceColor.needsUpdate = true;
    this.scene.add(this._sparkInst);

    // 3. 落地气浪扩散环池
    const ringGeo = new THREE.RingGeometry(0.45, 0.72, 24);
    ringGeo.rotateX(-Math.PI / 2);
    this._rings = [];
    this._ringCursor = 0;
    for (let i = 0; i < RING_POOL_SIZE; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xfef3c7,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this._rings.push({ mesh, mat, active: false, age: 0, life: 0.42, maxRadius: 1.8 });
    }
  }

  _spawnSoft(pos, vx, vy, vz, life, colorHex, baseScale, gravity, grow = 0.6) {
    const idx = this._softCursor;
    this._softCursor = (this._softCursor + 1) % SOFT_POOL_SIZE;
    const p = this._softPool[idx];
    p.active = true;
    p.age = 0;
    p.life = life;
    p.gravity = gravity;
    p.baseScale = baseScale;
    p.grow = grow;
    p.x = pos.x;
    p.y = pos.y;
    p.z = pos.z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.rotY = Math.random() * Math.PI * 2;
    this._softInst.setColorAt(idx, this._colorTmp.setHex(colorHex));
    if (this._softInst.instanceColor) this._softInst.instanceColor.needsUpdate = true;
  }

  _spawnSpark(pos, vx, vy, vz, life, colorHex, baseScale, gravity) {
    const idx = this._sparkCursor;
    this._sparkCursor = (this._sparkCursor + 1) % SPARK_POOL_SIZE;
    const p = this._sparkPool[idx];
    p.active = true;
    p.age = 0;
    p.life = life;
    p.gravity = gravity;
    p.baseScale = baseScale;
    p.x = pos.x;
    p.y = pos.y;
    p.z = pos.z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.rotY = Math.random() * Math.PI * 2;
    this._sparkInst.setColorAt(idx, this._colorTmp.setHex(colorHex));
    if (this._sparkInst.instanceColor) this._sparkInst.instanceColor.needsUpdate = true;
  }

  emitDust(pos, count = 4) {
    if (!pos) return;
    for (let i = 0; i < count; i++) {
      this._spawnSoft(
        {
          x: pos.x + (Math.random() - 0.5) * 0.35,
          y: Math.max(0.06, pos.y + 0.08),
          z: pos.z + (Math.random() - 0.5) * 0.35,
        },
        (Math.random() - 0.5) * 1.4,
        0.7 + Math.random() * 0.9,
        (Math.random() - 0.5) * 1.4,
        0.38 + Math.random() * 0.22,
        0xd8e8d2,
        0.7 + Math.random() * 0.5,
        -0.4,
        0.5,
      );
    }
  }

  emitSparkle(pos, count = 12) {
    if (!pos) return;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const spd = 1.6 + Math.random() * 2.2;
      this._spawnSpark(
        pos,
        Math.cos(ang) * spd,
        2.0 + Math.random() * 2.2,
        Math.sin(ang) * spd,
        0.48 + Math.random() * 0.24,
        i % 2 === 0 ? 0xfde047 : 0xfb923c,
        0.55 + Math.random() * 0.45,
        -6.5,
      );
    }
  }

  emitTireSmoke(pos, vel = null, count = 3) {
    if (!pos) return;
    const vxBase = vel?.x || 0;
    const vzBase = vel?.z || 0;
    for (let i = 0; i < count; i++) {
      this._spawnSoft(
        {
          x: pos.x + (Math.random() - 0.5) * 0.24,
          y: Math.max(0.08, pos.y + 0.08),
          z: pos.z + (Math.random() - 0.5) * 0.24,
        },
        vxBase * 0.2 + (Math.random() - 0.5) * 0.9,
        0.85 + Math.random() * 0.75,
        vzBase * 0.2 + (Math.random() - 0.5) * 0.9,
        0.46 + Math.random() * 0.26,
        i % 2 === 0 ? 0x94a3b8 : 0xcbd5e1,
        0.85 + Math.random() * 0.55,
        0.2,
        1.25,
      );
    }
  }

  emitDriftSparks(pos, backDir = null, count = 4) {
    if (!pos) return;
    const bx = backDir?.x ?? 0;
    const bz = backDir?.z ?? -1;
    for (let i = 0; i < count; i++) {
      const spd = 2.6 + Math.random() * 2.8;
      this._spawnSpark(
        {
          x: pos.x + (Math.random() - 0.5) * 0.16,
          y: Math.max(0.06, pos.y + 0.06),
          z: pos.z + (Math.random() - 0.5) * 0.16,
        },
        bx * spd + (Math.random() - 0.5) * 1.4,
        1.1 + Math.random() * 1.5,
        bz * spd + (Math.random() - 0.5) * 1.4,
        0.24 + Math.random() * 0.16,
        i % 3 === 0 ? 0xfef08a : 0xf97316,
        0.48 + Math.random() * 0.35,
        -10.5,
      );
    }
  }

  emitImpactBurst(pos, normal = null, intensity = 0.7) {
    if (!pos) return;
    const nx = normal?.x ?? 0;
    const nz = normal?.z ?? 0;
    const count = Math.round(8 + intensity * 12);
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (2.2 + Math.random() * 4.2) * (0.6 + intensity * 0.7);
      this._spawnSpark(
        { x: pos.x, y: (pos.y || 0) + 0.45, z: pos.z },
        Math.cos(ang) * spd * 0.75 + nx * 3.4 * intensity,
        2.2 + Math.random() * 3.4 * (0.5 + intensity),
        Math.sin(ang) * spd * 0.75 + nz * 3.4 * intensity,
        0.34 + Math.random() * 0.24,
        i % 3 === 0 ? 0xffffff : i % 2 === 0 ? 0xfde047 : 0xfb7185,
        0.65 + intensity * 0.55,
        -12.0,
      );
    }
  }

  emitShockwaveRing(pos, radius = 1.8, color = 0xfef3c7) {
    if (!pos) return;
    const r = this._rings[this._ringCursor];
    this._ringCursor = (this._ringCursor + 1) % RING_POOL_SIZE;
    r.active = true;
    r.age = 0;
    r.life = 0.40;
    r.maxRadius = radius;
    r.mat.color.setHex(color);
    r.mat.opacity = 0.58;
    r.mesh.position.set(pos.x, Math.max(0.05, (pos.y || 0) + 0.05), pos.z);
    r.mesh.scale.setScalar(0.35);
    r.mesh.visible = true;
  }

  emitExhaust(pos, backDir = null, isBoosting = false) {
    if (!pos) return;
    const bx = backDir?.x ?? 0;
    const bz = backDir?.z ?? -1;
    if (isBoosting) {
      for (let i = 0; i < 2; i++) {
        this._spawnSpark(
          pos,
          bx * (3.2 + Math.random() * 1.8) + (Math.random() - 0.5) * 0.5,
          0.25 + Math.random() * 0.45,
          bz * (3.2 + Math.random() * 1.8) + (Math.random() - 0.5) * 0.5,
          0.18 + Math.random() * 0.1,
          i === 0 ? 0x38bdf8 : 0xfb923c,
          0.55 + Math.random() * 0.3,
          -1.0,
        );
      }
    } else {
      this._spawnSoft(
        pos,
        bx * 1.4 + (Math.random() - 0.5) * 0.35,
        0.35 + Math.random() * 0.3,
        bz * 1.4 + (Math.random() - 0.5) * 0.35,
        0.34 + Math.random() * 0.16,
        0xe2e8f0,
        0.48 + Math.random() * 0.25,
        0.4,
        0.8,
      );
    }
  }

  _updateInstancedPool(pool, inst, delta, spinRate, useGrow) {
    let dirty = false;
    const d = this._dummy;
    for (let i = 0; i < pool.length; i++) {
      const p = pool[i];
      if (!p.active) continue;
      dirty = true;
      p.age += delta;
      if (p.age >= p.life) {
        p.active = false;
        d.position.set(0, -20, 0);
        d.scale.setScalar(0.0001);
        d.updateMatrix();
        inst.setMatrixAt(i, d.matrix);
        continue;
      }
      const t = p.age / p.life;
      p.vy += p.gravity * delta;
      p.x += p.vx * delta;
      p.y += p.vy * delta;
      p.z += p.vz * delta;
      p.rotY += delta * spinRate;

      const s = useGrow
        ? Math.max(0.01, p.baseScale * (1 + t * p.grow) * (1 - t * 0.85))
        : Math.max(0.01, p.baseScale * (1 - t));
      d.position.set(p.x, p.y, p.z);
      d.rotation.set(0, p.rotY, 0);
      d.scale.setScalar(s);
      d.updateMatrix();
      inst.setMatrixAt(i, d.matrix);
    }
    if (dirty) inst.instanceMatrix.needsUpdate = true;
  }

  update(dt) {
    const delta = Math.min(Math.max(dt || 0, 0), 0.05);
    this._updateInstancedPool(this._softPool, this._softInst, delta, 3.2, true);
    this._updateInstancedPool(this._sparkPool, this._sparkInst, delta, 8.5, false);

    for (let i = 0; i < this._rings.length; i++) {
      const r = this._rings[i];
      if (!r.active) continue;
      r.age += delta;
      if (r.age >= r.life) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const t = r.age / r.life;
      const easeOut = 1 - Math.pow(1 - t, 3);
      r.mesh.scale.setScalar(0.35 + easeOut * r.maxRadius);
      r.mat.opacity = 0.58 * (1 - t);
    }
  }
}
