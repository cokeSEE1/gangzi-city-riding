import * as THREE from 'three';

/**
 * 大世界跟随阴影控制器（Follow-Shadow Frustum + Texel Snapping）
 * 将主角坐标投影至光源视图空间按单个纹素跨度对齐，
 * 消除高速飙车（38m/s+）时的阴影边缘锯齿闪烁，并支持地面/空中视锥平滑切换。
 */
export class ShadowController {
  constructor(dirLight, options = {}) {
    this.dirLight = dirLight;
    this.mapSize = options.mapSize ?? 2048;
    this.groundFrustum = options.groundFrustum ?? 120;
    this.aerialFrustum = options.aerialFrustum ?? 340;
    this.sunDistance = options.sunDistance ?? 180;
    this.currentFrustum = this.groundFrustum;

    this._sunDir = new THREE.Vector3(48, 72, 38).normalize();
    this._target = new THREE.Vector3();
    this._lightPos = new THREE.Vector3();

    this._applyFrustum(this.currentFrustum);
  }

  setSunDirection(vec3) {
    if (vec3 && vec3.lengthSq() > 1e-6) {
      this._sunDir.copy(vec3).normalize();
    }
  }

  _applyFrustum(frustumSize) {
    const cam = this.dirLight?.shadow?.camera;
    if (!cam) return;
    const half = frustumSize * 0.5;
    cam.left = -half;
    cam.right = half;
    cam.top = half;
    cam.bottom = -half;
    cam.near = 10;
    cam.far = Math.max(260, this.sunDistance * 2.4);
    cam.updateProjectionMatrix();
  }

  update(focusPos, dt = 0.016, isAerial = false) {
    if (!this.dirLight || !focusPos) return;

    const targetFrustum = isAerial ? this.aerialFrustum : this.groundFrustum;
    if (Math.abs(this.currentFrustum - targetFrustum) > 0.5) {
      this.currentFrustum = THREE.MathUtils.lerp(
        this.currentFrustum,
        targetFrustum,
        1 - Math.exp(-3.5 * Math.min(dt, 0.05))
      );
      this._applyFrustum(this.currentFrustum);
    }

    const cam = this.dirLight.shadow.camera;
    const texelSize = this.currentFrustum / this.mapSize;

    // 1. 先定位到参考目标点，构造光源视图矩阵
    this._target.set(focusPos.x, 0, focusPos.z);
    this._lightPos.copy(this._target).addScaledVector(this._sunDir, this.sunDistance);
    this.dirLight.position.copy(this._lightPos);
    this.dirLight.target.position.copy(this._target);
    this.dirLight.target.updateMatrixWorld();
    cam.updateMatrixWorld();
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();

    // 2. 光源空间按 texelSize 吸附取整（Texel Snapping）
    this._target.applyMatrix4(cam.matrixWorldInverse);
    this._target.x = Math.floor(this._target.x / texelSize) * texelSize;
    this._target.y = Math.floor(this._target.y / texelSize) * texelSize;

    // 3. 反投影回世界空间
    this._target.applyMatrix4(cam.matrixWorld);
    this.dirLight.target.position.copy(this._target);
    this.dirLight.position.copy(this._target).addScaledVector(this._sunDir, this.sunDistance);
    this.dirLight.target.updateMatrixWorld();
  }
}
