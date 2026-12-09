import * as THREE from 'three';

export class ParticleSystem {
  constructor(scene, maxParticles = 140) {
    this.scene = scene;
    this.maxParticles = maxParticles;
    this.pool = [];
    this.cursor = 0;

    const geo = new THREE.IcosahedronGeometry(0.11, 0);
    for (let i = 0; i < maxParticles; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0xd9ead3,
        roughness: 0.9,
        transparent: true,
        opacity: 0
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.pool.push({
        mesh,
        mat,
        active: false,
        age: 0,
        life: 0.5,
        gravity: 0,
        baseScale: 1,
        vx: 0,
        vy: 0,
        vz: 0
      });
    }
  }

  _spawn(pos, vx, vy, vz, life, colorHex, baseScale, gravity) {
    const p = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % this.maxParticles;
    p.active = true;
    p.age = 0;
    p.life = life;
    p.gravity = gravity;
    p.baseScale = baseScale;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.mat.color.setHex(colorHex);
    p.mat.opacity = 0.9;
    p.mesh.position.copy(pos);
    p.mesh.scale.setScalar(baseScale);
    p.mesh.visible = true;
  }

  emitDust(pos, count = 4) {
    for (let i = 0; i < count; i++) {
      const jitter = new THREE.Vector3(
        pos.x + (Math.random() - 0.5) * 0.35,
        Math.max(0.06, pos.y + 0.08),
        pos.z + (Math.random() - 0.5) * 0.35
      );
      this._spawn(
        jitter,
        (Math.random() - 0.5) * 1.4,
        0.7 + Math.random() * 0.9,
        (Math.random() - 0.5) * 1.4,
        0.38 + Math.random() * 0.22,
        0xd8e8d2,
        0.7 + Math.random() * 0.5,
        -0.4
      );
    }
  }

  emitSparkle(pos, count = 12) {
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const spd = 1.6 + Math.random() * 2.2;
      this._spawn(
        pos,
        Math.cos(ang) * spd,
        2.0 + Math.random() * 2.2,
        Math.sin(ang) * spd,
        0.48 + Math.random() * 0.24,
        i % 2 === 0 ? 0xfde047 : 0xfb923c,
        0.55 + Math.random() * 0.45,
        -6.5
      );
    }
  }

  update(dt) {
    const delta = Math.min(dt, 0.05);
    for (let i = 0; i < this.maxParticles; i++) {
      const p = this.pool[i];
      if (!p.active) continue;
      p.age += delta;
      if (p.age >= p.life) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      const t = p.age / p.life;
      p.vy += p.gravity * delta;
      p.mesh.position.x += p.vx * delta;
      p.mesh.position.y += p.vy * delta;
      p.mesh.position.z += p.vz * delta;
      p.mesh.rotation.y += delta * 5.0;
      p.mesh.scale.setScalar(Math.max(0.01, p.baseScale * (1 - t)));
      p.mat.opacity = 0.9 * (1 - t);
    }
  }
}
