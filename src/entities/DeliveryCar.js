import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { isPointInRamp, isFacingRamp, resolveVehicleCollisions } from './vehiclePhysics.js';

const SU7_GLTF_URL = '/models/su7/sm_car.gltf';
const SU7_SCALE = 0.78;
let _su7TemplatePromise = null;
let _su7StudioEnv = null;
const _su7EnvMats = new Set();

export function setSU7StudioEnv(envTex) {
  _su7StudioEnv = envTex || null;
  for (const mat of _su7EnvMats) {
    if (!mat) continue;
    mat.envMap = _su7StudioEnv;
    mat.needsUpdate = true;
  }
}

function loadXiaomiSU7Template() {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (!_su7TemplatePromise) {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    _su7TemplatePromise = new Promise((resolve, reject) => {
      loader.load(
        SU7_GLTF_URL,
        (gltf) => resolve(gltf.scene),
        undefined,
        (err) => {
          console.error('[DeliveryCar] 加载小米 SU7 GLTF 模型失败:', err);
          _su7TemplatePromise = null;
          reject(err);
        },
      );
    });
  }
  return _su7TemplatePromise;
}

const STYLE_DEFAULTS = {
  micro: {
    style: 'micro', hex: 0xffb7c5, roofHex: 0xfff6e5,
    maxNormalSpeed: 13.5, maxSprintSpeed: 19.5, accel: 16,
    L: 2.6, W: 1.42, H: 1.52, wbF: 0.82, wbR: -0.8, track: 1.32, wr: 0.27, colR: 1.08,
    seatPos: [0, 0.48, 0.04], catScale: 0.78, trayPos: [0, 1.54, -0.22],
  },
  sedan: {
    style: 'sedan', hex: 0x26b2db, roofHex: 0x1a222c,
    maxNormalSpeed: 17.5, maxSprintSpeed: 26, accel: 22,
    L: 3.86, W: 1.66, H: 1.14, wbF: 1.22, wbR: -1.16, track: 1.52, wr: 0.285, colR: 1.32,
    seatPos: [0.28, 0.36, 0.02], catScale: 0.62, trayPos: [0, 1.16, -0.18],
  },
  supercar: {
    style: 'supercar', hex: 0xe63946, roofHex: 0x18181b,
    maxNormalSpeed: 20, maxSprintSpeed: 31, accel: 27,
    L: 3.6, W: 1.66, H: 1.32, wbF: 1.08, wbR: -1.06, track: 1.56, wr: 0.32, colR: 1.3,
    seatPos: [0, 0.33, -0.02], catScale: 0.72, trayPos: [0, 1.35, -0.28],
  },
};

const hasKey = (keys, ...names) => {
  if (!keys) return false;
  if (keys instanceof Set) return names.some((n) => keys.has(n));
  return names.some((n) => Boolean(keys[n]));
};

export class DeliveryCar {
  constructor(scene, { position = new THREE.Vector3(0, 0, -4), spec = null, showRoofTray = false, castShadow = true } = {}) {
    this._scene = scene;
    this._showRoofTray = Boolean(showRoofTray);
    this._castShadow = Boolean(castShadow);
    this._buildToken = 0;

    this.group = new THREE.Group();
    this.group.position.copy(position);

    // 贴地投影组与非簧载车轮组直接挂在 group 下，不随车身悬架俯仰/侧倾漂浮
    this._shadowGroup = new THREE.Group();
    this.group.add(this._shadowGroup);

    this._groundGroup = new THREE.Group();
    this.group.add(this._groundGroup);

    this.bodyGroup = new THREE.Group();
    this.group.add(this.bodyGroup);

    this._chassisGroup = new THREE.Group();
    this.bodyGroup.add(this._chassisGroup);

    this.seatAnchor = new THREE.Group();
    this.bodyGroup.add(this.seatAnchor);

    this.foodMountGroup = new THREE.Group();
    this.bodyGroup.add(this.foodMountGroup);

    this.steerAngle = 0;
    this.spec = null;

    this._speed = 0;
    this._vy = 0;
    this._y = position?.y ?? 0;
    this._isJumping = false;
    this._wasJumpHeld = false;
    this._rampCooldown = 0;
    this._bumpCooldown = 0;
    this._throttle = 0;
    this._wasBoosting = false;
    this._nightMode = false;
    this._hornTimer = 0;
    this._joyTimer = 0;
    this._suspY = 0;
    this._suspVel = 0;
    this._pitch = 0;
    this._roll = 0;
    this._driftSlip = 0;
    this._terrainPitch = 0;

    this._frontPivots = [];
    this._wheelMeshes = [];
    this._su7AxleWheels = [];
    this._contactShadowMats = [];
    this._headMats = [];
    this._tailMats = [];
    this._headCones = [];
    this._steerWheel = null;
    this._cabinLight = null;
    this._dashMat = null;
    this._trayGlowMat = null;
    this._roofTrayGroup = null;
    this._disposables = { geos: [], mats: [] };

    this.applySpec(spec || STYLE_DEFAULTS.micro);
    if (scene) scene.add(this.group);
  }

  _trackGeo(g) { this._disposables.geos.push(g); return g; }
  _trackMat(m) { this._disposables.mats.push(m); return m; }

  _mat(opts) { return this._trackMat(new THREE.MeshStandardMaterial(opts)); }
  _mesh(geo, mat, pos = null, rot = null, parent = this._chassisGroup) {
    const m = new THREE.Mesh(this._trackGeo(geo), mat);
    if (pos) m.position.set(pos[0], pos[1], pos[2]);
    if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
    m.castShadow = this._castShadow;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  _clearChassis() {
    this._buildToken += 1;
    while (this._chassisGroup.children.length) {
      this._chassisGroup.remove(this._chassisGroup.children[0]);
    }
    while (this._groundGroup.children.length) {
      this._groundGroup.remove(this._groundGroup.children[0]);
    }
    while (this._shadowGroup.children.length) {
      this._shadowGroup.remove(this._shadowGroup.children[0]);
    }
    this._disposables.geos.forEach((g) => g.dispose());
    this._disposables.mats.forEach((m) => {
      _su7EnvMats.delete(m);
      m.dispose();
    });
    this._disposables.geos.length = 0;
    this._disposables.mats.length = 0;
    this._frontPivots.length = 0;
    this._wheelMeshes.length = 0;
    this._su7AxleWheels.length = 0;
    this._contactShadowMats.length = 0;
    this._headMats.length = 0;
    this._tailMats.length = 0;
    this._headCones.length = 0;
    this._steerWheel = null;
    this._cabinLight = null;
    this._dashMat = null;
    this._trayGlowMat = null;
    this._roofTrayGroup = null;
  }

  setRoofTrayVisible(bool) {
    this._showRoofTray = Boolean(bool);
    if (this._roofTrayGroup) {
      this._roofTrayGroup.visible = this._showRoofTray;
    }
  }

  applySpec(spec = {}) {
    const styleKey = STYLE_DEFAULTS[spec?.style] ? spec.style : (this.spec?.style || 'micro');
    const base = STYLE_DEFAULTS[styleKey];
    const hexVal = spec?.hex != null ? spec.hex : (spec?.color != null ? spec.color : base.hex);
    const maxNormal = spec?.maxNormalSpeed ?? (spec?.maxSpeed ? spec.maxSpeed * 0.72 : base.maxNormalSpeed);
    const maxSprint = spec?.maxSprintSpeed ?? (spec?.maxSpeed ?? base.maxSprintSpeed);
    this.spec = {
      ...base,
      ...spec,
      style: styleKey,
      hex: typeof hexVal === 'string' ? new THREE.Color(hexVal).getHex() : hexVal,
      maxNormalSpeed: maxNormal,
      maxSprintSpeed: maxSprint,
      accel: spec?.accel ?? base.accel,
    };

    this._clearChassis();
    this._buildCar(this.spec);
    this.seatAnchor.position.set(...this.spec.seatPos);
    this.foodMountGroup.position.set(...this.spec.trayPos);
    this._updateLightState(false);
  }

  _buildCar(s) {
    const paintMat = this._mat({ color: s.hex, roughness: 0.24, metalness: 0.35 });
    const trimMat = this._mat({ color: 0x1d2026, roughness: 0.6, metalness: 0.25 });
    const chromeMat = this._mat({ color: 0xe8edf2, roughness: 0.15, metalness: 0.9 });
    const glassMat = this._mat({
      color: 0xd8f1ff, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.28, depthWrite: false,
    });
    const headMat = this._mat({ color: 0xfff8dc, emissive: 0xffe4a0, emissiveIntensity: 0.35, roughness: 0.15 });
    const tailMat = this._mat({ color: 0xcc1122, emissive: 0xff1e2d, emissiveIntensity: 0.3, roughness: 0.2 });
    this._headMats.push(headMat);
    this._tailMats.push(tailMat);

    if (s.style === 'sedan') {
      this._buildRoofTray(s, trimMat);
      this._buildHeadCones(s);
      this._attachSU7Model(this._buildToken);
      return;
    }

    if (s.style === 'micro') this._buildMicro(s, paintMat, trimMat, chromeMat, glassMat, headMat, tailMat);
    else this._buildSupercar(s, paintMat, trimMat, chromeMat, glassMat, headMat, tailMat);

    this._buildWheels(s, trimMat, chromeMat);
    this._buildInterior(s, trimMat, chromeMat);
    this._buildRoofTray(s, trimMat);
    this._buildHeadCones(s);
  }

  _attachSU7Model(token) {
    loadXiaomiSU7Template().then((template) => {
      if (!template || token !== this._buildToken) return;
      const su7Wrap = new THREE.Group();
      const model = template.clone(true);
      model.rotation.y = -Math.PI * 0.5;
      model.scale.setScalar(SU7_SCALE);
      model.updateMatrixWorld(true);

      // 严格以轮胎底面 (Wheel) 为接地基准，并微压 1.4cm 模拟真实胎面受载形变
      const fullBounds = new THREE.Box3().setFromObject(model);
      const center = fullBounds.getCenter(new THREE.Vector3());
      const wheelGroup = model.getObjectByName('Wheel');
      const caliperGroup = model.getObjectByName('ShaChe');
      const wheelBounds = wheelGroup ? new THREE.Box3().setFromObject(wheelGroup) : fullBounds;
      model.position.x -= center.x;
      model.position.z -= center.z;
      model.position.y -= (wheelBounds.min.y + 0.014);
      su7Wrap.add(model);
      su7Wrap.updateMatrixWorld(true);

      const paintColor = this.spec?.hex ?? 0x26b2db;
      const paintMat = this._trackMat(new THREE.MeshPhysicalMaterial({
        color: paintColor,
        metalness: 0.48,
        roughness: 0.18,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        envMap: _su7StudioEnv,
        envMapIntensity: 1.45,
      }));
      _su7EnvMats.add(paintMat);

      const windowMat = this._trackMat(new THREE.MeshPhysicalMaterial({
        color: 0x0b1522,
        metalness: 0.14,
        roughness: 0.04,
        clearcoat: 1.0,
        clearcoatRoughness: 0.02,
        ior: 1.52,
        reflectivity: 1.0,
        transparent: true,
        opacity: 0.82,
        envMap: _su7StudioEnv,
        envMapIntensity: 1.85,
      }));
      _su7EnvMats.add(windowMat);

      const clonedMatMap = new Map();
      if (wheelGroup && wheelGroup.children?.length) {
        for (const w of wheelGroup.children) this._su7AxleWheels.push(w);
      }

      const upgradeMaterial = (srcMat, node) => {
        if (!srcMat) return srcMat;
        if (srcMat.name === 'Car_body') {
          if (srcMat.aoMap && !paintMat.aoMap) {
            paintMat.aoMap = srcMat.aoMap;
            paintMat.aoMapIntensity = 0.75;
          }
          return paintMat;
        }
        if (srcMat.name === 'Car_window') {
          return windowMat;
        }
        if (srcMat.name === 'Car_ight') {
          const lightMat = srcMat.clone();
          this._trackMat(lightMat);
          if (node.position.x > 0) this._headMats.push(lightMat);
          else this._tailMats.push(lightMat);
          return lightMat;
        }
        let mat = clonedMatMap.get(srcMat);
        if (!mat) {
          mat = srcMat.clone();
          clonedMatMap.set(srcMat, mat);
          this._trackMat(mat);
          if (
            mat.name === 'M_body_smoothblack' ||
            mat.name === 'M_wheel' ||
            mat.name === 'M_logo' ||
            mat.name === 'M_iron'
          ) {
            mat.envMap = _su7StudioEnv;
            mat.envMapIntensity = 1.25;
            _su7EnvMats.add(mat);
          }
        }
        return mat;
      };

      model.traverse((node) => {
        if (!node.isMesh) return;
        const isInterior = node.name.startsWith('interior');
        node.castShadow = this._castShadow && !isInterior;
        node.receiveShadow = !isInterior;
        node.material = Array.isArray(node.material)
          ? node.material.map((m) => upgradeMaterial(m, node))
          : upgradeMaterial(node.material, node);
      });

      // 将非簧载轮组与卡钳分离到 _groundGroup，车身俯仰/侧倾时车轮始终咬死地面
      const wheelMirror = new THREE.Group();
      wheelMirror.updateMatrixWorld(true);
      if (wheelGroup) wheelMirror.attach(wheelGroup);
      if (caliperGroup) wheelMirror.attach(caliperGroup);
      this._groundGroup.add(wheelMirror);

      // 紧凑柔和的车底环境光遮蔽（严格收在车身与轮距投影内，不溢出翼子板，与 2048 实时太阳阴影自然融合）
      const bodySize = fullBounds.getSize(new THREE.Vector3());
      const wheelSize = wheelBounds.getSize(new THREE.Vector3());
      const aoW = Math.min(bodySize.x * 0.92, wheelSize.x * 0.98);
      const aoL = bodySize.z * 0.90;
      const chassisAoGeo = this._trackGeo(new THREE.PlaneGeometry(aoW, aoL).rotateX(-Math.PI * 0.5));
      const chassisAoMat = this._trackMat(new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        uniforms: { uOpacity: { value: 0.42 } },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uOpacity;
          varying vec2 vUv;
          void main() {
            vec2 p = abs(vUv * 2.0 - 1.0);
            float d = length(pow(p, vec2(2.2)));
            float core = 1.0 - smoothstep(0.15, 1.0, d);
            gl_FragColor = vec4(0.02, 0.025, 0.04, core * core * uOpacity);
          }
        `,
      }));
      const chassisAoMesh = new THREE.Mesh(chassisAoGeo, chassisAoMat);
      chassisAoMesh.position.y = 0.008;
      chassisAoMesh.renderOrder = 1;
      this._shadowGroup.add(chassisAoMesh);
      this._contactShadowMats.push({ mat: chassisAoMat, baseOpacity: 0.42 });

      this._chassisGroup.add(su7Wrap);
      this._updateLightState(false);
    }).catch(() => {});
  }

  _buildMicro(s, paintMat, trimMat, chromeMat, glassMat, headMat, tailMat) {
    const roofMat = this._mat({ color: s.roofHex, roughness: 0.3, metalness: 0.15 });
    this._mesh(new THREE.BoxGeometry(1.38, 0.56, 2.5), paintMat, [0, 0.5, 0]);
    this._mesh(new THREE.BoxGeometry(1.42, 0.18, 0.22), trimMat, [0, 0.28, 1.22]);
    this._mesh(new THREE.BoxGeometry(1.42, 0.18, 0.22), trimMat, [0, 0.28, -1.22]);
    this._mesh(new THREE.BoxGeometry(1.36, 0.12, 2.3), trimMat, [0, 0.22, 0]);
    this._mesh(new THREE.BoxGeometry(0.86, 0.18, 0.06), trimMat, [0, 0.52, 1.25]);
    for (const sx of [-0.62, 0.62]) {
      this._mesh(new THREE.BoxGeometry(0.08, 0.66, 0.09), roofMat, [sx, 1.09, 0.68], [-0.14, 0, 0]);
      this._mesh(new THREE.BoxGeometry(0.08, 0.66, 0.11), roofMat, [sx, 1.1, -0.96], [0.06, 0, 0]);
      this._mesh(new THREE.BoxGeometry(0.09, 0.08, 1.72), roofMat, [sx, 1.44, -0.14]);
    }
    this._mesh(new THREE.BoxGeometry(1.32, 0.08, 0.26), roofMat, [0, 1.44, 0.66]);
    this._mesh(new THREE.BoxGeometry(1.32, 0.08, 0.72), roofMat, [0, 1.44, -0.68]);
    this._mesh(new THREE.BoxGeometry(1.22, 0.58, 0.04), glassMat, [0, 1.07, 0.72], [-0.14, 0, 0]);
    this._mesh(new THREE.BoxGeometry(1.22, 0.56, 0.04), glassMat, [0, 1.08, -0.98]);
    for (const sx of [-0.64, 0.64]) {
      this._mesh(new THREE.BoxGeometry(0.04, 0.56, 1.56), glassMat, [sx, 1.08, -0.14]);
    }
    for (const sx of [-0.48, 0.48]) {
      this._mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.06, 16), chromeMat, [sx, 0.6, 1.25], [Math.PI / 2, 0, 0]);
      this._mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.07, 16), headMat, [sx, 0.6, 1.26], [Math.PI / 2, 0, 0]);
      this._mesh(new THREE.BoxGeometry(0.24, 0.18, 0.06), tailMat, [sx, 0.6, -1.25]);
    }
  }

  _buildSedan(s, paintMat, trimMat, chromeMat, glassMat, headMat, tailMat) {
    const roofMat = this._mat({ color: s.roofHex, roughness: 0.2, metalness: 0.4 });
    this._mesh(new THREE.BoxGeometry(1.56, 0.44, 3.42), paintMat, [0, 0.44, 0]);
    this._mesh(new THREE.BoxGeometry(1.48, 0.18, 1.12), paintMat, [0, 0.64, 1.02], [0.1, 0, 0]);
    this._mesh(new THREE.BoxGeometry(1.52, 0.2, 0.92), paintMat, [0, 0.66, -1.16], [-0.08, 0, 0]);
    this._mesh(new THREE.BoxGeometry(1.58, 0.1, 0.32), trimMat, [0, 0.22, 1.62]);
    this._mesh(new THREE.BoxGeometry(1.56, 0.14, 0.28), trimMat, [0, 0.24, -1.62]);
    for (const sx of [-0.66, 0.66]) {
      this._mesh(new THREE.BoxGeometry(0.08, 0.66, 0.09), roofMat, [sx, 0.98, 0.64], [-0.56, 0, 0]);
      this._mesh(new THREE.BoxGeometry(0.08, 0.80, 0.09), roofMat, [sx, 1.01, -0.84], [0.70, 0, 0]);
      this._mesh(new THREE.BoxGeometry(0.09, 0.07, 1.1), roofMat, [sx, 1.30, -0.06]);
    }
    this._mesh(new THREE.BoxGeometry(1.36, 0.07, 0.24), roofMat, [0, 1.30, 0.42]);
    this._mesh(new THREE.BoxGeometry(1.36, 0.07, 0.52), roofMat, [0, 1.28, -0.44], [0.16, 0, 0]);
    this._mesh(new THREE.BoxGeometry(1.28, 0.68, 0.04), glassMat, [0, 0.97, 0.66], [-0.56, 0, 0]);
    this._mesh(new THREE.BoxGeometry(1.26, 0.84, 0.04), glassMat, [0, 1.01, -0.86], [0.70, 0, 0]);
    for (const sx of [-0.68, 0.68]) {
      this._mesh(new THREE.BoxGeometry(0.04, 0.52, 1.38), glassMat, [sx, 0.98, -0.08]);
    }
    for (const sx of [-0.54, 0.54]) {
      this._mesh(new THREE.BoxGeometry(0.32, 0.11, 0.14), headMat, [sx, 0.56, 1.67], [0.12, sx > 0 ? -0.22 : 0.22, 0]);
    }
    this._mesh(new THREE.BoxGeometry(1.44, 0.07, 0.06), tailMat, [0, 0.64, -1.72]);
    for (const sx of [-0.66, 0.66]) {
      this._mesh(new THREE.BoxGeometry(0.14, 0.14, 0.07), tailMat, [sx, 0.64, -1.71]);
    }
  }

  _buildSupercar(s, paintMat, trimMat, chromeMat, glassMat, headMat, tailMat) {
    const carbonMat = this._mat({ color: 0x16181d, roughness: 0.35, metalness: 0.45 });
    this._mesh(new THREE.BoxGeometry(1.62, 0.4, 3.5), paintMat, [0, 0.4, 0]);
    this._mesh(new THREE.BoxGeometry(1.68, 0.34, 1.32), paintMat, [0, 0.48, -0.96]);
    this._mesh(new THREE.BoxGeometry(1.46, 0.16, 1.14), paintMat, [0, 0.58, 1.06], [0.14, 0, 0]);
    this._mesh(new THREE.BoxGeometry(1.64, 0.1, 0.3), carbonMat, [0, 0.2, 1.66]);
    this._mesh(new THREE.BoxGeometry(1.64, 0.16, 0.3), carbonMat, [0, 0.24, -1.66]);
    for (const sx of [-0.64, 0.64]) {
      this._mesh(new THREE.BoxGeometry(0.08, 0.64, 0.09), carbonMat, [sx, 0.93, 0.58], [-0.60, 0, 0]);
      this._mesh(new THREE.BoxGeometry(0.08, 0.80, 0.09), carbonMat, [sx, 0.96, -0.84], [0.72, 0, 0]);
      this._mesh(new THREE.BoxGeometry(0.09, 0.07, 0.96), carbonMat, [sx, 1.24, -0.08]);
    }
    this._mesh(new THREE.BoxGeometry(1.32, 0.07, 0.22), carbonMat, [0, 1.24, 0.34]);
    this._mesh(new THREE.BoxGeometry(1.32, 0.07, 0.46), carbonMat, [0, 1.22, -0.44], [0.18, 0, 0]);
    this._mesh(new THREE.BoxGeometry(1.24, 0.66, 0.04), glassMat, [0, 0.92, 0.6], [-0.60, 0, 0]);
    this._mesh(new THREE.BoxGeometry(1.24, 0.84, 0.04), glassMat, [0, 0.96, -0.86], [0.72, 0, 0]);
    for (const sx of [-0.66, 0.66]) {
      this._mesh(new THREE.BoxGeometry(0.04, 0.50, 1.28), glassMat, [sx, 0.92, -0.1]);
    }
    for (const sx of [-0.56, 0.56]) {
      this._mesh(new THREE.SphereGeometry(0.18, 14, 12), paintMat, [sx, 0.58, 1.38]);
      this._mesh(new THREE.CylinderGeometry(0.135, 0.135, 0.06, 16), chromeMat, [sx, 0.61, 1.54], [Math.PI / 2 - 0.35, 0, 0]);
      this._mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.07, 16), headMat, [sx, 0.61, 1.56], [Math.PI / 2 - 0.35, 0, 0]);
    }
    this._mesh(new THREE.BoxGeometry(1.5, 0.08, 0.06), tailMat, [0, 0.6, -1.76]);
    for (const sx of [-0.46, 0.46]) {
      this._mesh(new THREE.BoxGeometry(0.06, 0.46, 0.14), carbonMat, [sx, 0.86, -1.56], [-0.22, 0, 0]);
    }
    this._mesh(new THREE.BoxGeometry(1.66, 0.06, 0.34), carbonMat, [0, 1.1, -1.64], [0.1, 0, 0]);
    for (const sx of [-0.84, 0.84]) {
      this._mesh(new THREE.BoxGeometry(0.04, 0.22, 0.38), paintMat, [sx, 1.1, -1.64]);
    }
    for (const sx of [-0.52, -0.36, 0.36, 0.52]) {
      this._mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.18, 12), chromeMat, [sx, 0.22, -1.78], [Math.PI / 2, 0, 0]);
    }
  }

  _buildWheels(s, trimMat, chromeMat) {
    const tireMat = this._mat({ color: 0x17181c, roughness: 0.85, metalness: 0.08 });
    const rimMat = s.style === 'micro' ? chromeMat : this._mat({ color: 0xbfc7d2, roughness: 0.25, metalness: 0.85 });
    const caliperMat = this._mat({ color: s.style === 'supercar' ? 0xf5c518 : 0xe63946, roughness: 0.3 });
    const wWidth = s.style === 'micro' ? 0.19 : 0.24;
    const positions = [
      [s.track / 2, s.wr, s.wbF, true],
      [-s.track / 2, s.wr, s.wbF, true],
      [s.track / 2, s.wr, s.wbR, false],
      [-s.track / 2, s.wr, s.wbR, false],
    ];
    for (const [wx, wy, wz, isFront] of positions) {
      const pivot = new THREE.Group();
      pivot.position.set(wx, wy, wz);
      this._chassisGroup.add(pivot);
      if (isFront) this._frontPivots.push(pivot);

      const wheel = new THREE.Group();
      pivot.add(wheel);
      this._wheelMeshes.push(wheel);

      this._mesh(new THREE.CylinderGeometry(s.wr, s.wr, wWidth, 20), tireMat, null, [0, 0, Math.PI / 2], wheel);
      const side = wx > 0 ? 1 : -1;
      if (s.style === 'micro') {
        this._mesh(new THREE.CylinderGeometry(s.wr * 0.58, s.wr * 0.58, wWidth + 0.02, 16), rimMat, null, [0, 0, Math.PI / 2], wheel);
      } else {
        this._mesh(new THREE.CylinderGeometry(s.wr * 0.68, s.wr * 0.68, wWidth + 0.01, 18), trimMat, null, [0, 0, Math.PI / 2], wheel);
        for (let i = 0; i < 5; i++) {
          const ang = (i * Math.PI * 2) / 5;
          this._mesh(
            new THREE.BoxGeometry(0.03, s.wr * 1.22, 0.055),
            rimMat,
            [side * (wWidth * 0.48), 0, 0],
            [ang, 0, 0],
            wheel,
          );
        }
        this._mesh(new THREE.BoxGeometry(0.05, 0.14, 0.09), caliperMat, [side * (wWidth * 0.25), 0.08, -0.08], null, pivot);
      }
    }
  }

  _buildInterior(s, trimMat, chromeMat) {
    const [sx, sy, sz] = s.seatPos;
    const seatMat = this._mat({ color: 0x3b2c24, roughness: 0.7 });
    this._dashMat = this._mat({ color: 0x162436, emissive: 0x38bdf8, emissiveIntensity: 0.35, roughness: 0.3 });
    this._mesh(new THREE.BoxGeometry(0.68, 0.12, 0.52), seatMat, [sx, sy - 0.06, sz]);
    this._mesh(new THREE.BoxGeometry(0.64, 0.52, 0.12), seatMat, [sx, sy + 0.22, sz - 0.24], [-0.15, 0, 0]);
    this._mesh(new THREE.BoxGeometry(1.18, 0.24, 0.34), trimMat, [0, sy + 0.24, sz + 0.52]);
    this._mesh(new THREE.BoxGeometry(0.46, 0.14, 0.04), this._dashMat, [0, sy + 0.32, sz + 0.36], [-0.25, 0, 0]);
    const swGroup = new THREE.Group();
    swGroup.position.set(0, sy + 0.28, sz + 0.34);
    swGroup.rotation.x = 0.38;
    this._chassisGroup.add(swGroup);
    this._mesh(new THREE.TorusGeometry(0.16, 0.026, 8, 20), trimMat, null, null, swGroup);
    this._mesh(new THREE.BoxGeometry(0.28, 0.032, 0.025), chromeMat, null, null, swGroup);
    this._mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.04, 12), trimMat, null, [Math.PI / 2, 0, 0], swGroup);
    this._steerWheel = swGroup;
    // 仪表盘与车顶托盘已有自发光表现，不额外挂载动态 PointLight
    this._cabinLight = null;
  }

  _buildRoofTray(s, trimMat) {
    const [tx, ty, tz] = s.trayPos;
    const trayGroup = new THREE.Group();
    trayGroup.visible = this._showRoofTray;
    this._chassisGroup.add(trayGroup);
    this._roofTrayGroup = trayGroup;

    this._trayGlowMat = this._mat({
      color: 0xffb703, emissive: 0xff9f1c, emissiveIntensity: 0.45, roughness: 0.25,
    });
    this._mesh(new THREE.BoxGeometry(0.84, 0.04, 0.68), trimMat, [tx, ty - 0.04, tz], null, trayGroup);
    this._mesh(new THREE.BoxGeometry(0.88, 0.035, 0.72), this._trayGlowMat, [tx, ty - 0.015, tz], null, trayGroup);
    for (const dx of [-0.34, 0.34]) {
      this._mesh(new THREE.BoxGeometry(0.05, 0.07, 0.62), trimMat, [tx + dx, ty - 0.08, tz], null, trayGroup);
    }
  }

  _buildHeadCones(s) {
    const coneMat = this._trackMat(new THREE.MeshBasicMaterial({
      color: 0xfff0c2, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }));
    const zFront = s.L / 2 + 1.85;
    const xOff = s.style === 'micro' ? 0.48 : 0.54;
    const yOff = s.style === 'micro' ? 0.54 : 0.52;
    for (const sx of [-xOff, xOff]) {
      const cone = this._mesh(new THREE.ConeGeometry(0.75, 3.8, 14, 1, true), coneMat, [sx, yOff - 0.16, zFront], [-Math.PI / 2 + 0.12, 0, 0]);
      cone.castShadow = false;
      cone.receiveShadow = false;
      cone.visible = false;
      this._headCones.push(cone);
    }
  }

  _updateLightState(isBraking) {
    const hornFlash = this._hornTimer > 0 && Math.floor(this._hornTimer * 18) % 2 === 0;
    const headIntensity = hornFlash ? 3.2 : (this._nightMode ? 1.8 : 0.35);
    const tailIntensity = isBraking ? 2.8 : (this._nightMode ? 1.15 : 0.28);
    for (const m of this._headMats) m.emissiveIntensity = headIntensity;
    for (const m of this._tailMats) m.emissiveIntensity = tailIntensity;
    for (const c of this._headCones) c.visible = this._nightMode || hornFlash;
    if (this._cabinLight) this._cabinLight.intensity = this._nightMode ? 1.35 : 0;
    if (this._dashMat) this._dashMat.emissiveIntensity = this._nightMode ? 1.1 : 0.35;
    if (this._trayGlowMat) this._trayGlowMat.emissiveIntensity = this._nightMode ? 1.2 : 0.45;
  }

  setVisible(bool) { this.group.visible = Boolean(bool); }
  getPosition() { return this.group.position; }
  getRotationY() { return this.group.rotation.y; }

  getMountDistance(pos) {
    if (!pos) return Infinity;
    const dx = pos.x - this.group.position.x;
    const dz = pos.z - this.group.position.z;
    return Math.hypot(dx, dz);
  }

  getWheelAnchors() {
    this.group.updateMatrixWorld(true);
    const s = this.spec;
    const halfTrack = (s?.track || 1.52) * 0.5;
    const rearZ = s?.wbR ?? -1.16;
    return [
      this.group.localToWorld(new THREE.Vector3(-halfTrack, 0.05, rearZ)),
      this.group.localToWorld(new THREE.Vector3(halfTrack, 0.05, rearZ)),
    ];
  }

  getExhaustAnchors() {
    this.group.updateMatrixWorld(true);
    const s = this.spec;
    const rearZ = -(s?.L || 3.6) * 0.5 - 0.06;
    if (s?.style === 'supercar') {
      return [
        this.group.localToWorld(new THREE.Vector3(-0.36, 0.32, rearZ)),
        this.group.localToWorld(new THREE.Vector3(0.36, 0.32, rearZ)),
      ];
    }
    return [this.group.localToWorld(new THREE.Vector3(0.42, 0.28, rearZ))];
  }

  setNightMode(bool) {
    this._nightMode = Boolean(bool);
    this._updateLightState(false);
  }

  ringBell() {
    this._hornTimer = 0.45;
    this._suspVel += 2.1;
  }

  triggerJoy() {
    this._joyTimer = 0.55;
    this._suspVel += 2.8;
  }

  mountCat(catModel) {
    if (!catModel) return false;
    if (catModel.parent) catModel.parent.remove(catModel);
    this._savedCatScale = catModel.scale.clone();
    const seatScale = this.spec?.catScale ?? 0.76;
    catModel.scale.copy(this._savedCatScale).multiplyScalar(seatScale);
    this.seatAnchor.add(catModel);
    catModel.position.set(0, 0, 0);
    catModel.rotation.set(0, 0, 0);
    return true;
  }

  dismountCat(catModel, scene, getGroundHeight = null) {
    if (!catModel) return;
    if (catModel.parent) catModel.parent.remove(catModel);
    if (this._savedCatScale) {
      catModel.scale.copy(this._savedCatScale);
      this._savedCatScale = null;
    }
    const targetScene = scene || this._scene;
    if (targetScene) targetScene.add(catModel);
    const yaw = this.group.rotation.y;
    const sideOffset = (this.spec?.W || 1.5) * 0.5 + 0.85;
    const dx = this.group.position.x + Math.cos(yaw) * sideOffset;
    const dz = this.group.position.z - Math.sin(yaw) * sideOffset;
    const dy = typeof getGroundHeight === 'function' ? getGroundHeight(dx, dz) : 0;
    catModel.position.set(dx, dy, dz);
    catModel.rotation.set(0, yaw, 0);
    this._speed = 0;
    this._vy = 0;
    this._isJumping = false;
    this.steerAngle = 0;
    this._throttle = 0;
    this._wasBoosting = false;
  }

  update(dt, { isMounted = false, keys = null, colliders = [], ramps = [], bounds = 92, catModel = null, getGroundHeight = null } = {}) {
    const step = Math.min(Math.max(dt || 0, 0), 0.05);
    const s = this.spec;
    const fwd = isMounted && hasKey(keys, 'forward', 'w', 'W', 'KeyW', 'ArrowUp');
    const bwd = isMounted && hasKey(keys, 'backward', 's', 'S', 'KeyS', 'ArrowDown');
    const left = isMounted && hasKey(keys, 'left', 'a', 'A', 'KeyA', 'ArrowLeft');
    const right = isMounted && hasKey(keys, 'right', 'd', 'D', 'KeyD', 'ArrowRight');
    const sprint = isMounted && hasKey(keys, 'sprint', 'shift', 'Shift', 'ShiftLeft', 'ShiftRight');
    const jumpHeld = isMounted && hasKey(keys, 'jump', 'space', 'Space', ' ');

    if (this._bumpCooldown > 0) this._bumpCooldown = Math.max(0, this._bumpCooldown - step);

    const isSedan = s.style === 'sedan';
    const maxSpd = sprint ? s.maxSprintSpeed : s.maxNormalSpeed;
    const maxRev = -s.maxNormalSpeed * 0.45;
    const isAccelerating = Boolean(fwd && !bwd);
    let isBraking = false;

    const targetThrottle = isAccelerating ? (sprint ? 1.0 : 0.8) : 0;
    this._throttle += (targetThrottle - this._throttle) * Math.min(1, step * 10);

    const isBoosting = Boolean(isAccelerating && sprint && !this._isJumping);
    const justBoosted = isBoosting && !this._wasBoosting;
    this._wasBoosting = isBoosting;

    if (isAccelerating) {
      const torqueCurve = isSedan ? (1 - 0.35 * Math.min(1, Math.max(0, this._speed) / Math.max(1, maxSpd))) : 1;
      const a = (sprint ? s.accel * (isSedan ? 1.28 : 1.32) : s.accel) * torqueCurve;
      this._speed += a * step;
      if (this._speed > maxSpd) this._speed += (maxSpd - this._speed) * Math.min(1, step * 5);
    } else if (bwd) {
      if (this._speed > 0.6) {
        isBraking = true;
        this._speed = Math.max(0, this._speed - s.accel * (isSedan ? 2.25 : 1.9) * step);
      } else {
        this._speed = Math.max(maxRev, this._speed - s.accel * 0.85 * step);
      }
    } else {
      const drag = isSedan
        ? (isMounted ? 3.2 : 9.5) + 0.018 * this._speed * this._speed
        : (isMounted ? 6.5 : 10.5);
      if (Math.abs(this._speed) < drag * step) this._speed = 0;
      else this._speed -= Math.sign(this._speed) * drag * step;
    }

    const speedRatio = Math.min(1, Math.abs(this._speed) / Math.max(1, s.maxSprintSpeed));
    const steerInput = (left ? 1 : 0) - (right ? 1 : 0);
    const maxSteer = isSedan ? THREE.MathUtils.lerp(0.52, 0.26, speedRatio * speedRatio) : 0.56;
    const targetSteer = steerInput * maxSteer;
    this.steerAngle += (targetSteer - this.steerAngle) * Math.min(1, step * (isSedan ? 8.5 : 11));

    const isDrifting = Boolean(
      isMounted && !this._isJumping && sprint && this._speed > s.maxNormalSpeed * 0.55 && Math.abs(steerInput) > 0.1,
    );

    if (Math.abs(this._speed) > 0.08) {
      const dir = this._speed >= 0 ? 1 : -1;
      const baseTurn = isSedan ? (isDrifting ? 2.15 : 1.85) : (isDrifting ? 2.55 : 2.15);
      const turnRate = baseTurn * (0.42 + 0.58 * Math.min(1, Math.abs(this._speed) / 6.5));
      this.group.rotation.y += this.steerAngle * turnRate * dir * step;
    }

    const yaw = this.group.rotation.y;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    const vx = sinY * this._speed;
    const vz = cosY * this._speed;

    const colRes = resolveVehicleCollisions({
      nextX: this.group.position.x + vx * step,
      nextZ: this.group.position.z + vz * step,
      vx,
      vz,
      speed: this._speed,
      forwardX: sinY,
      forwardZ: cosY,
      vehicleRadius: s.colR || 1.2,
      vehicleY: this._y,
      colliders,
      defaultHeight: 4.0,
    });
    let nx = colRes.nextX;
    let nz = colRes.nextZ;
    this._speed = colRes.speed;
    let maxImpactSpeed = colRes.maxImpactSpeed;
    let impactNormal = colRes.impactNormal;

    let hitBound = false;
    let bnx = 0;
    let bnz = 0;
    if (nx > bounds) { nx = bounds; hitBound = true; bnx = -1; }
    else if (nx < -bounds) { nx = -bounds; hitBound = true; bnx = 1; }
    if (nz > bounds) { nz = bounds; hitBound = true; bnz = -1; }
    else if (nz < -bounds) { nz = -bounds; hitBound = true; bnz = 1; }

    if (hitBound) {
      const boundImpact = Math.abs(this._speed);
      if (boundImpact > 2.2 && boundImpact > maxImpactSpeed) {
        maxImpactSpeed = boundImpact;
        const len = Math.hypot(bnx, bnz) || 1;
        impactNormal = { x: bnx / len, z: bnz / len };
      }
      this._speed *= 0.45;
    }

    let bumped = false;
    if (maxImpactSpeed > 1.2 && this._bumpCooldown <= 0) {
      bumped = true;
      this._bumpCooldown = 0.28;
      this._suspVel += 1.6 * Math.min(1, maxImpactSpeed / 14);
    }

    this.group.position.x = nx;
    this.group.position.z = nz;

    let rampJumped = false;
    let justLanded = false;
    let impactVy = 0;
    let justJumped = false;
    if (this._rampCooldown > 0) this._rampCooldown -= step;

    if (!this._isJumping && jumpHeld && !this._wasJumpHeld) {
      this._vy = 5.4;
      this._isJumping = true;
      justJumped = true;
      this._suspVel += 2.2;
    }
    this._wasJumpHeld = jumpHeld;

    if (!this._isJumping && this._rampCooldown <= 0 && this._speed > 4.2 && Array.isArray(ramps)) {
      for (let i = 0; i < ramps.length; i++) {
        const r = ramps[i];
        if (!r) continue;
        if (isFacingRamp(sinY, cosY, this._speed, r) && isPointInRamp(nx, nz, r)) {
          const defaultVy = Math.max(8.8, Math.min(14.5, this._speed * 0.65));
          const rampBoost = r.launchVy ?? r.boostVy ?? r.boostY;
          this._vy = typeof rampBoost === 'number' ? Math.max(rampBoost, defaultVy) : defaultVy;
          this._isJumping = true;
          this._rampCooldown = 0.75;
          this._suspVel += 2.6;
          rampJumped = true;
          break;
        }
      }
    }

    // 前轴/中心/后轴三点采样路面高度，过路缘石与广场台阶时底盘自然俯仰贴地
    let groundY = 0;
    let targetTerrainPitch = 0;
    if (typeof getGroundHeight === 'function') {
      const gCenter = getGroundHeight(nx, nz);
      const gFront = getGroundHeight(nx + sinY * s.wbF, nz + cosY * s.wbF);
      const gRear = getGroundHeight(nx + sinY * s.wbR, nz + cosY * s.wbR);
      groundY = Math.max(gCenter, (gFront + gRear) * 0.5);
      if (!this._isJumping) {
        const wheelBase = Math.max(0.5, s.wbF - s.wbR);
        targetTerrainPitch = THREE.MathUtils.clamp(-Math.atan2(gFront - gRear, wheelBase), -0.18, 0.18);
      }
    }
    groundY = Math.max(groundY, colRes.supportY);
    this._terrainPitch += (targetTerrainPitch - this._terrainPitch) * Math.min(1, step * 12);

    if (this._isJumping || this._y > groundY + 0.26) {
      this._isJumping = true;
      this._vy -= 24 * step;
      this._y += this._vy * step;
      if (this._y <= groundY) {
        impactVy = Math.abs(this._vy);
        this._y = groundY;
        this._vy = 0;
        this._isJumping = false;
        justLanded = true;
        this._suspVel -= 1.6 + Math.min(3.8, impactVy * 0.35);
      }
    } else {
      this._y += (groundY - this._y) * Math.min(1, step * 24);
    }
    this.group.position.y = this._y;

    // 接地阴影始终贴紧路面，腾空时按高度淡出并微扩散
    const altitude = Math.max(0, this._y - groundY);
    this._shadowGroup.position.y = -altitude;
    this._shadowGroup.rotation.x = this._terrainPitch;
    const shadowScale = 1 + Math.min(0.35, altitude * 0.08);
    this._shadowGroup.scale.set(shadowScale, 1, shadowScale);
    const shadowFade = Math.max(0.08, 1 - altitude * 0.22);
    for (let i = 0; i < this._contactShadowMats.length; i++) {
      const item = this._contactShadowMats[i];
      item.mat.uniforms.uOpacity.value = item.baseOpacity * shadowFade;
    }
    this._groundGroup.rotation.x = this._terrainPitch;

    if (this._hornTimer > 0) this._hornTimer = Math.max(0, this._hornTimer - step);
    if (this._joyTimer > 0) this._joyTimer = Math.max(0, this._joyTimer - step);

    const suspK = isSedan ? 58 : 42;
    const suspDamp = isSedan ? 10.5 : 7.5;
    this._suspVel += (-this._suspY * suspK - this._suspVel * suspDamp) * step;
    this._suspY = THREE.MathUtils.clamp(this._suspY + this._suspVel * step, -0.09, 0.14);

    const joyBounce = this._joyTimer > 0 ? Math.sin(this._joyTimer * Math.PI * 5.5) * 0.06 : 0;
    const aeroSquat = isSedan && !this._isJumping ? -0.022 * speedRatio * speedRatio : 0;
    const targetPitch = this._isJumping
      ? THREE.MathUtils.clamp(-this._vy * 0.025, -0.24, 0.24)
      : (isBraking
        ? (isSedan ? 0.075 : 0.095) * THREE.MathUtils.clamp(speedRatio * 1.35, 0.35, 1.0)
        : (fwd ? -(isSedan ? 0.028 : 0.035) * (sprint ? 1.35 : 1) : 0));
    const targetRoll = -this.steerAngle * Math.min(1, Math.abs(this._speed) / 14)
      * (isSedan ? (isDrifting ? 0.11 : 0.075) : (isDrifting ? 0.22 : 0.12));
    const targetDrift = isDrifting ? steerInput * (isSedan ? 0.09 : 0.2) : 0;

    this._pitch += (targetPitch - this._pitch) * Math.min(1, step * (isSedan ? 10.5 : 9));
    this._roll += (targetRoll - this._roll) * Math.min(1, step * (isSedan ? 10.5 : 9));
    this._driftSlip += (targetDrift - this._driftSlip) * Math.min(1, step * 8);

    this.bodyGroup.position.y = this._suspY + joyBounce + aeroSquat;
    this.bodyGroup.rotation.set(this._terrainPitch + this._pitch, this._driftSlip, this._roll);

    const wheelDelta = (this._speed * step) / Math.max(0.15, s.wr);
    for (const p of this._frontPivots) p.rotation.y = this.steerAngle;
    for (const w of this._wheelMeshes) w.rotation.x += wheelDelta;
    for (const w of this._su7AxleWheels) w.rotation.z -= wheelDelta;
    if (this._steerWheel) this._steerWheel.rotation.z = this.steerAngle * 2.2;
    if (isMounted && catModel && catModel.parent === this.seatAnchor) {
      catModel.rotation.y = this.steerAngle * 0.42;
      catModel.rotation.z = -this.steerAngle * 0.14;
      catModel.position.y = Math.max(0, joyBounce * 0.45);
    }

    this._updateLightState(isBraking);

    return {
      x: this.group.position.x,
      z: this.group.position.z,
      speed: this._speed,
      speedRatio,
      throttle: this._throttle,
      isMounted: Boolean(isMounted),
      isAccelerating,
      isBraking,
      isDrifting,
      isBoosting,
      justBoosted,
      isJumping: this._isJumping,
      isFlying: false,
      altitude,
      vy: this._vy,
      thrustRatio: 0,
      justJumped,
      rampJumped,
      tookOff: false,
      bumped,
      impactSpeed: bumped ? maxImpactSpeed : 0,
      impactNormal: bumped ? impactNormal : null,
      justLanded,
      impactVy,
      steerAngle: this.steerAngle,
    };
  }

  dispose() {
    this._clearChassis();
    if (this.group.parent) this.group.parent.remove(this.group);
  }
}
