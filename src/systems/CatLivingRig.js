import * as THREE from 'three';

const DEFAULT_HEAD_WORLD_POS = new THREE.Vector3(0, 0.7621, 0.2684);
const DEFAULT_LEFT_EAR_PIVOT = new THREE.Vector3(0.115, 0.965, 0.34);
const DEFAULT_RIGHT_EAR_PIVOT = new THREE.Vector3(-0.115, 0.965, 0.34);

const DEFAULT_EYE_OPTIONS = {
  offsetX: 0.085,
  offsetY: 0.098,
  offsetZ: 0.244,
  radius: 0.043,
};

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function randRange(min, max) {
  return min + Math.random() * (max - min);
}

function toVector3(input, fallback) {
  if (!input) return fallback.clone();
  if (input.isVector3) return input.clone();
  if (Array.isArray(input) && input.length >= 3) {
    return new THREE.Vector3(input[0], input[1], input[2]);
  }
  if (typeof input === 'object' && 'x' in input && 'y' in input && 'z' in input) {
    return new THREE.Vector3(input.x, input.y, input.z);
  }
  return fallback.clone();
}

/**
 * 构建带锥度与末端透明度渐变的 3D 弯曲猫胡须几何体（零外部依赖）
 */
function createTaperedWhiskerGeometry(points, baseRadius = 0.0017, tipRadius = 0.00025, tubularSegments = 12, radialSegments = 5) {
  const curve = new THREE.CatmullRomCurve3(points);
  const frames = curve.computeFrenetFrames(tubularSegments, false);
  const positions = [];
  const normals = [];
  const colors = [];
  const indices = [];

  const P = new THREE.Vector3();
  const N = new THREE.Vector3();
  const v = new THREE.Vector3();

  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments;
    curve.getPointAt(t, P);

    // 根部略粗、尖端极细
    const radius = lerp(baseRadius, tipRadius, Math.pow(t, 0.85));
    // 根部微暖白，尖端亮白微渐隐
    const shade = lerp(0.92, 1.0, t);
    const alpha = 1.0 - Math.pow(t, 2.2) * 0.72;

    const normal = frames.normals[i];
    const binormal = frames.binormals[i];

    for (let j = 0; j <= radialSegments; j++) {
      const angle = (j / radialSegments) * Math.PI * 2;
      const sin = Math.sin(angle);
      const cos = -Math.cos(angle);

      N.set(
        cos * normal.x + sin * binormal.x,
        cos * normal.y + sin * binormal.y,
        cos * normal.z + sin * binormal.z
      ).normalize();

      v.copy(P).addScaledVector(N, radius);
      positions.push(v.x, v.y, v.z);
      normals.push(N.x, N.y, N.z);
      colors.push(shade, shade * 0.99, shade * 0.96, alpha);
    }
  }

  const ringStride = radialSegments + 1;
  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * ringStride + j;
      const b = (i + 1) * ringStride + j;
      const c = (i + 1) * ringStride + (j + 1);
      const d = i * ringStride + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  geometry.setIndex(indices);
  return geometry;
}

/**
 * CatLivingRig
 * 为 14 骨加白狸花猫 `gangzi-cat.glb` 注入 60fps 零卡顿生命力：
 * 1. GangziFur Bind-Space 实时耳朵形变（风速飞机耳、独立雷达抖耳、弯道聆听、警觉竖耳）+ 胸腹柔和呼吸
 * 2. HeadGroup 自然随机眨眼上眼睑（支持单眨与连眨）
 * 3. 动态高反光玻璃角膜穹顶 + 3D 细腻渐变白色胡须（随风微颤）
 * 4. 去白内障灰膜高级毛发着色（克制 sheen 0.28 + darkGuard 护黑 + pow 1.12 对比度增强）
 */
export class CatLivingRig {
  /**
   * @param {THREE.Object3D} catModel 加载后的 GLTF 场景根节点
   * @param {THREE.WebGLRenderer} [renderer] 可选渲染器引用（用于环境/色彩空间协同）
   * @param {Object} [options]
   * @param {THREE.Vector3|number[]} [options.leftEarPivot] Bind 空间左耳枢轴
   * @param {THREE.Vector3|number[]} [options.rightEarPivot] Bind 空间右耳枢轴
   * @param {Object} [options.eyes] 双眼局部坐标与半径覆盖
   * @param {string} [options.furMaterialName='GangziFur'] 主毛发材质名
   * @param {string} [options.headGroupName='HeadGroup'] 头部节点名
   */
  constructor(catModel, renderer = null, options = {}) {
    this.catModel = catModel;
    this.renderer = renderer;
    this.options = options;

    this._furMaterialName = options.furMaterialName || 'GangziFur';
    this._headGroupName = options.headGroupName || 'HeadGroup';

    const leftPivot = toVector3(options.leftEarPivot || options.earPivotL, DEFAULT_LEFT_EAR_PIVOT);
    const rightPivot = toVector3(options.rightEarPivot || options.earPivotR, DEFAULT_RIGHT_EAR_PIVOT);

    this._eyeCfg = {
      ...DEFAULT_EYE_OPTIONS,
      ...(options.eyes || {}),
    };

    // 着色器共享 uniforms（每帧原地改值，零 GC 分配）
    this.uniforms = {
      uTime: { value: 0 },
      uWindFold: { value: 0 },
      uWindFlutter: { value: 0 },
      uEarTwitchL: { value: 0 },
      uEarTwitchR: { value: 0 },
      uEarSteer: { value: 0 },
      uEarPerky: { value: 0 },
      uEarPivotL: { value: leftPivot },
      uEarPivotR: { value: rightPivot },
      uBreath: { value: 0 },
    };

    // 运行时动画状态
    this._elapsed = 0;
    this._breathPhase = 0;
    this._windFoldSmooth = 0;
    this._windFlutterSmooth = 0;
    this._steerSmooth = 0;

    // 独立抖耳状态
    this._nextTwitchTimer = randRange(1.8, 3.6);
    this._twitchL = { active: false, time: 0, duration: 0.26, amp: 1.0 };
    this._twitchR = { active: false, time: 0, duration: 0.26, amp: 1.0 };

    // 警觉竖耳 / 反应状态
    this._perkyTimer = 0;
    this._perkyDuration = 0.85;
    this._perkyIntensity = 0;
    this._startleTimer = 0;

    // 眨眼状态
    this._blinkCooldown = randRange(2.8, 5.2);
    this._blinkActive = false;
    this._blinkTime = 0;
    this._blinkCloseDur = 0.11;
    this._blinkHoldDur = 0.025;
    this._blinkOpenDur = 0.135;
    this._blinkDoublePending = false;
    this._blinkDoubleGap = 0;
    this._blinkAmount = 0;

    // 胡须反应颤动
    this._whiskerImpulse = 0;

    // 挂载对象与待释放资源
    this.headGroup = null;
    this._rigGroup = null;
    this._eyelidL = null;
    this._eyelidR = null;
    this._corneaL = null;
    this._corneaR = null;
    this._whiskerGroupL = null;
    this._whiskerGroupR = null;
    this._furMaterials = [];
    this._ownedGeometries = [];
    this._ownedMaterials = [];

    if (this.catModel) {
      this._initFurShaderAndMaterials();
      this._resolveHeadGroup();
      this._buildEyelids();
      this._buildCorneas();
      this._buildWhiskers();
    }
  }

  /**
   * 外部动态校准 Bind 空间双耳枢轴坐标
   */
  setEarPivots(leftPivot, rightPivot) {
    if (leftPivot) {
      this.uniforms.uEarPivotL.value.copy(toVector3(leftPivot, DEFAULT_LEFT_EAR_PIVOT));
    }
    if (rightPivot) {
      this.uniforms.uEarPivotR.value.copy(toVector3(rightPivot, DEFAULT_RIGHT_EAR_PIVOT));
    }
  }

  /**
   * 警觉竖耳并连抖两下（敲车铃 / 喵喵叫 / 吃鱼干时触发）
   */
  triggerEarPerky(intensity = 1.0) {
    this._perkyTimer = 0.0001;
    this._perkyDuration = 0.92;
    this._perkyIntensity = clamp(intensity, 0.4, 1.4);

    // 立即启动双耳快速连抖（第一下立刻，第二下由 perky 曲线叠加）
    this._twitchL.active = true;
    this._twitchL.time = 0;
    this._twitchL.duration = 0.22;
    this._twitchL.amp = 0.85 * this._perkyIntensity;

    this._twitchR.active = true;
    this._twitchR.time = 0.03;
    this._twitchR.duration = 0.24;
    this._twitchR.amp = 0.85 * this._perkyIntensity;
  }

  /**
   * 触发拟真表情与耳朵反应
   * @param {'bell'|'meow'|'fish'|'bump'} type
   */
  triggerReaction(type) {
    switch (type) {
      case 'bell':
        this.triggerEarPerky(1.1);
        this._whiskerImpulse = Math.max(this._whiskerImpulse, 0.7);
        break;
      case 'meow':
        this.triggerEarPerky(0.95);
        this._whiskerImpulse = Math.max(this._whiskerImpulse, 1.0);
        // 喵喵叫伴随一次柔和开心眨眼
        this._startBlink({ closeDur: 0.14, holdDur: 0.06, openDur: 0.16, allowDouble: false });
        break;
      case 'fish':
        this.triggerEarPerky(1.25);
        this._whiskerImpulse = Math.max(this._whiskerImpulse, 1.15);
        this._startBlink({ closeDur: 0.11, holdDur: 0.03, openDur: 0.13, allowDouble: true });
        break;
      case 'bump':
        // 碰撞瞬间受惊压低一下耳朵并快速眨眼，随后回弹警觉
        this._startleTimer = 0.42;
        this._whiskerImpulse = Math.max(this._whiskerImpulse, 1.2);
        this._startBlink({ closeDur: 0.08, holdDur: 0.04, openDur: 0.12, allowDouble: false });
        break;
      default:
        this.triggerEarPerky(0.8);
        break;
    }
  }

  /**
   * 每帧更新（60fps 零内存分配）
   * @param {number} dt 帧间隔（秒）
   * @param {Object} [state]
   * @param {number} [state.speedRatio=0] 速度比例（0~1，冲刺可略大于 1）
   * @param {number} [state.steerAngle=0] 转向角（弧度，正值左转、负值右转）
   * @param {boolean} [state.isMounted=false] 是否在骑车
   * @param {boolean} [state.isJumping=false] 是否在跳跃
   */
  update(dt, state = {}) {
    const safeDt = clamp(Number.isFinite(dt) ? dt : 0.016, 0, 0.08);
    const speedRatio = clamp(Number(state.speedRatio) || 0, 0, 1.5);
    const steerAngle = clamp(Number(state.steerAngle) || 0, -1.2, 1.2);
    const isMounted = Boolean(state.isMounted);
    const isJumping = Boolean(state.isJumping);

    this._elapsed += safeDt;
    this.uniforms.uTime.value = this._elapsed;

    // 1. 胸腹呼吸节律（运动或骑行时呼吸略微加快）
    const breathFreq = lerp(2.1, 4.2, clamp(speedRatio, 0, 1));
    this._breathPhase += safeDt * breathFreq;
    const breathWave = Math.sin(this._breathPhase) * 0.65 + Math.sin(this._breathPhase * 2.0 - 0.6) * 0.18;
    const breathAmp = isJumping ? 0.55 : lerp(0.85, 1.25, clamp(speedRatio, 0, 1));
    this.uniforms.uBreath.value = breathWave * breathAmp;

    // 2. 风速飞机耳 + 迎风高频微颤
    let targetWindFold = Math.pow(clamp(speedRatio, 0, 1.25), 1.15) * (isMounted ? 0.92 : 0.72);
    if (isJumping) {
      targetWindFold = Math.max(targetWindFold, 0.42);
    }
    if (this._startleTimer > 0) {
      this._startleTimer = Math.max(0, this._startleTimer - safeDt);
      const startlePulse = Math.sin((this._startleTimer / 0.42) * Math.PI);
      targetWindFold = Math.max(targetWindFold, 0.95 * startlePulse);
    }

    const foldLerp = 1.0 - Math.exp(-safeDt * 7.5);
    this._windFoldSmooth = lerp(this._windFoldSmooth, targetWindFold, foldLerp);
    this.uniforms.uWindFold.value = this._windFoldSmooth;

    const targetFlutter = clamp(speedRatio * (isMounted ? 1.15 : 0.75) + (isJumping ? 0.45 : 0), 0, 1.35);
    this._windFlutterSmooth = lerp(this._windFlutterSmooth, targetFlutter, 1.0 - Math.exp(-safeDt * 9.0));
    this.uniforms.uWindFlutter.value = this._windFlutterSmooth;

    // 3. 弯道内侧耳聆听微倾
    const targetSteer = clamp(steerAngle * 1.25, -1.0, 1.0);
    this._steerSmooth = lerp(this._steerSmooth, targetSteer, 1.0 - Math.exp(-safeDt * 8.5));
    this.uniforms.uEarSteer.value = this._steerSmooth;

    // 4. 独立雷达抖耳（2~4 秒随机单耳灵动抖动）
    this._nextTwitchTimer -= safeDt;
    if (this._nextTwitchTimer <= 0) {
      this._nextTwitchTimer = randRange(2.0, 4.0);
      const pickLeft = Math.random() < 0.5;
      const slot = pickLeft ? this._twitchL : this._twitchR;
      if (!slot.active) {
        slot.active = true;
        slot.time = 0;
        slot.duration = randRange(0.22, 0.34);
        slot.amp = randRange(0.7, 1.15);
      }
    }

    this.uniforms.uEarTwitchL.value = this._stepTwitch(this._twitchL, safeDt);
    this.uniforms.uEarTwitchR.value = this._stepTwitch(this._twitchR, safeDt);

    // 5. 警觉竖耳连抖两下（triggerEarPerky）
    if (this._perkyTimer > 0) {
      this._perkyTimer += safeDt;
      const p = this._perkyTimer / this._perkyDuration;
      if (p >= 1.0) {
        this._perkyTimer = 0;
        this.uniforms.uEarPerky.value = 0;
      } else {
        // 迅速竖起 + 两下高频萌抖 + 柔和回落
        const env = Math.sin(Math.min(p * 4.5, 1.0) * Math.PI * 0.5) * Math.pow(1.0 - p, 1.35);
        const doubleFlick = 1.0 + 0.32 * Math.sin(p * Math.PI * 4.0) * (1.0 - p);
        this.uniforms.uEarPerky.value = env * doubleFlick * this._perkyIntensity;
      }
    } else {
      this.uniforms.uEarPerky.value = 0;
    }

    // 6. 自然眨眼更新
    this._updateBlink(safeDt);

    // 7. 3D 白色胡须随风与情绪微颤
    this._updateWhiskers(safeDt, speedRatio, steerAngle);
  }

  /**
   * 释放本模块新建的辅助几何体与材质（不影响原 GLB 资产）
   */
  dispose() {
    if (this._rigGroup && this._rigGroup.parent) {
      this._rigGroup.parent.remove(this._rigGroup);
    }
    for (const geo of this._ownedGeometries) {
      geo.dispose();
    }
    for (const mat of this._ownedMaterials) {
      mat.dispose();
    }
    this._ownedGeometries.length = 0;
    this._ownedMaterials.length = 0;
    this._furMaterials.length = 0;
  }

  _stepTwitch(slot, dt) {
    if (!slot.active) return 0;
    slot.time += dt;
    const t = slot.time / slot.duration;
    if (t >= 1.0) {
      slot.active = false;
      return 0;
    }
    // 快速后甩再弹回的阻尼脉冲
    return Math.sin(t * Math.PI) * Math.cos(t * Math.PI * 1.5) * slot.amp;
  }

  _startBlink({ closeDur = 0.11, holdDur = 0.025, openDur = 0.135, allowDouble = true } = {}) {
    this._blinkActive = true;
    this._blinkTime = 0;
    this._blinkCloseDur = closeDur;
    this._blinkHoldDur = holdDur;
    this._blinkOpenDur = openDur;
    this._blinkDoublePending = allowDouble && Math.random() < 0.28;
    this._blinkDoubleGap = 0;
  }

  _updateBlink(dt) {
    if (!this._eyelidL || !this._eyelidR) return;

    if (this._blinkDoubleGap > 0) {
      this._blinkDoubleGap -= dt;
      if (this._blinkDoubleGap <= 0) {
        this._startBlink({ closeDur: 0.095, holdDur: 0.015, openDur: 0.12, allowDouble: false });
      }
    } else if (!this._blinkActive) {
      this._blinkCooldown -= dt;
      if (this._blinkCooldown <= 0) {
        this._blinkCooldown = randRange(2.8, 5.5);
        this._startBlink({
          closeDur: randRange(0.095, 0.12),
          holdDur: 0.022,
          openDur: randRange(0.12, 0.155),
          allowDouble: true,
        });
      }
    }

    if (this._blinkActive) {
      this._blinkTime += dt;
      const tClose = this._blinkCloseDur;
      const tHoldEnd = tClose + this._blinkHoldDur;
      const tTotal = tHoldEnd + this._blinkOpenDur;

      if (this._blinkTime < tClose) {
        // 迅速平滑闭合
        const k = this._blinkTime / tClose;
        this._blinkAmount = 1.0 - (1.0 - k) * (1.0 - k);
      } else if (this._blinkTime < tHoldEnd) {
        this._blinkAmount = 1.0;
      } else if (this._blinkTime < tTotal) {
        // 自然回弹睁开
        const k = (this._blinkTime - tHoldEnd) / this._blinkOpenDur;
        this._blinkAmount = 1.0 - k * k * (3.0 - 2.0 * k);
      } else {
        this._blinkActive = false;
        this._blinkAmount = 0;
        if (this._blinkDoublePending) {
          this._blinkDoublePending = false;
          this._blinkDoubleGap = randRange(0.08, 0.14);
        }
      }
    } else {
      this._blinkAmount = 0;
    }

    const visible = this._blinkAmount > 0.01;
    this._eyelidL.visible = visible;
    this._eyelidR.visible = visible;

    if (visible) {
      // 完全睁开时藏于眼眶上沿内部（-1.52 rad），闭合时覆满整个眼球（0.16 rad）
      const pitch = lerp(-1.52, 0.16, this._blinkAmount);
      this._eyelidL.rotation.x = pitch;
      this._eyelidR.rotation.x = pitch;
    }
  }

  _updateWhiskers(dt, speedRatio, steerAngle) {
    if (!this._whiskerGroupL || !this._whiskerGroupR) return;

    this._whiskerImpulse = Math.max(0, this._whiskerImpulse - dt * 2.8);

    const t = this._elapsed;
    const windAmp = 0.015 + speedRatio * 0.048 + this._whiskerImpulse * 0.065;
    const windSweep = speedRatio * 0.16;

    const flutterL = Math.sin(t * 17.5) * windAmp + Math.sin(t * 29.0 + 1.1) * windAmp * 0.4;
    const flutterR = Math.sin(t * 18.2 + 0.9) * windAmp + Math.sin(t * 27.6 + 2.3) * windAmp * 0.4;

    // 左胡须向 +X 展开，向后吹即绕 Y 轴负向偏转；右胡须向 -X 展开，向后吹即绕 Y 轴正向偏转
    this._whiskerGroupL.rotation.y = -windSweep + flutterL * 0.7 - steerAngle * 0.04;
    this._whiskerGroupL.rotation.z = flutterL * 0.55;

    this._whiskerGroupR.rotation.y = windSweep - flutterR * 0.7 - steerAngle * 0.04;
    this._whiskerGroupR.rotation.z = -flutterR * 0.55;
  }

  /**
   * 查找并升级 GangziFur 材质，注入 Bind-Space 实时耳朵/呼吸顶点着色器与去灰膜片元着色器
   */
  _initFurShaderAndMaterials() {
    const processed = new Set();

    this.catModel.traverse((node) => {
      if (!node.isMesh || !node.material) return;
      node.castShadow = true;
      node.receiveShadow = true;

      const isArray = Array.isArray(node.material);
      const list = isArray ? node.material : [node.material];
      let replaced = false;

      const nextList = list.map((mat) => {
        if (!mat) return mat;
        const matName = mat.name || '';
        const isFur = matName === this._furMaterialName || /GangziFur/i.test(matName);
        if (!isFur) return mat;

        let physicalMat = mat;
        if (!mat.isMeshPhysicalMaterial) {
          physicalMat = this._upgradeToPhysicalMaterial(mat);
          replaced = true;
        }

        if (!processed.has(physicalMat)) {
          processed.add(physicalMat);
          this._configureFurMaterial(physicalMat);
          this._furMaterials.push(physicalMat);
        }
        return physicalMat;
      });

      if (replaced) {
        node.material = isArray ? nextList : nextList[0];
      }
    });

    // 若模型未显式命名 GangziFur，兜底作用于首个蒙皮主材质，确保开箱即生效
    if (this._furMaterials.length === 0) {
      this.catModel.traverse((node) => {
        if (!node.isSkinnedMesh || !node.material) return;
        const mat = Array.isArray(node.material) ? node.material[0] : node.material;
        if (!mat || processed.has(mat)) return;

        let physicalMat = mat;
        if (!mat.isMeshPhysicalMaterial) {
          physicalMat = this._upgradeToPhysicalMaterial(mat);
          if (Array.isArray(node.material)) {
            node.material[0] = physicalMat;
          } else {
            node.material = physicalMat;
          }
        }
        processed.add(physicalMat);
        this._configureFurMaterial(physicalMat);
        this._furMaterials.push(physicalMat);
      });
    }
  }

  _upgradeToPhysicalMaterial(src) {
    const dst = new THREE.MeshPhysicalMaterial({
      name: src.name || this._furMaterialName,
      color: src.color ? src.color.clone() : new THREE.Color(0xffffff),
      map: src.map || null,
      normalMap: src.normalMap || null,
      normalScale: src.normalScale ? src.normalScale.clone() : new THREE.Vector2(1, 1),
      roughnessMap: src.roughnessMap || null,
      metalnessMap: src.metalnessMap || null,
      aoMap: src.aoMap || null,
      aoMapIntensity: src.aoMapIntensity ?? 1.0,
      emissive: src.emissive ? src.emissive.clone() : new THREE.Color(0x000000),
      emissiveMap: src.emissiveMap || null,
      emissiveIntensity: src.emissiveIntensity ?? 1.0,
      roughness: src.roughness ?? 0.85,
      metalness: src.metalness ?? 0.0,
      side: src.side,
      transparent: src.transparent,
      opacity: src.opacity,
      alphaTest: src.alphaTest,
      vertexColors: src.vertexColors,
    });
    this._ownedMaterials.push(dst);
    return dst;
  }

  _configureFurMaterial(mat) {
    // 4. 高级毛发物理参数（克制 sheen 0.28，避免发白灰膜）
    mat.roughness = Math.max(mat.roughness ?? 0.84, 0.82);
    mat.metalness = 0.0;
    mat.envMapIntensity = 0.42;
    mat.sheen = 0.28;
    mat.sheenRoughness = 0.72;
    if (mat.sheenColor && mat.sheenColor.setHex) {
      mat.sheenColor.setHex(0xf6efe6);
    } else {
      mat.sheenColor = new THREE.Color(0xf6efe6);
    }

    const uniforms = this.uniforms;
    const prevCompile = mat.onBeforeCompile;

    mat.customProgramCacheKey = () => 'gangzi-cat-living-rig-v1';

    mat.onBeforeCompile = (shader, renderer) => {
      if (typeof prevCompile === 'function') {
        prevCompile(shader, renderer);
      }

      // 绑定共享 uniforms
      shader.uniforms.uTime = uniforms.uTime;
      shader.uniforms.uWindFold = uniforms.uWindFold;
      shader.uniforms.uWindFlutter = uniforms.uWindFlutter;
      shader.uniforms.uEarTwitchL = uniforms.uEarTwitchL;
      shader.uniforms.uEarTwitchR = uniforms.uEarTwitchR;
      shader.uniforms.uEarSteer = uniforms.uEarSteer;
      shader.uniforms.uEarPerky = uniforms.uEarPerky;
      shader.uniforms.uEarPivotL = uniforms.uEarPivotL;
      shader.uniforms.uEarPivotR = uniforms.uEarPivotR;
      shader.uniforms.uBreath = uniforms.uBreath;

      // ---------- 顶点着色器：Bind 空间耳部 3D 枢轴形变 + 胸腹呼吸 ----------
      const vertexUniformDecls = /* glsl */ `
        uniform float uTime;
        uniform float uWindFold;
        uniform float uWindFlutter;
        uniform float uEarTwitchL;
        uniform float uEarTwitchR;
        uniform float uEarSteer;
        uniform float uEarPerky;
        uniform vec3 uEarPivotL;
        uniform vec3 uEarPivotR;
        uniform float uBreath;

        vec3 gangziRotateEar(vec3 v, float rx, float ry, float rz) {
          // 绕 X 轴（前后仰俯：负值为飞机耳后压）
          float cx = cos(rx);
          float sx = sin(rx);
          v = vec3(v.x, v.y * cx - v.z * sx, v.y * sx + v.z * cx);

          // 绕 Z 轴（向外侧压平/竖起）
          float cz = cos(rz);
          float sz = sin(rz);
          v = vec3(v.x * cz - v.y * sz, v.x * sz + v.y * cz, v.z);

          // 绕 Y 轴（雷达转向聆听）
          float cy = cos(ry);
          float sy = sin(ry);
          v = vec3(v.x * cy + v.z * sy, v.y, -v.x * sy + v.z * cy);
          return v;
        }

        void gangziComputeEarDeform(vec3 bindPos, out float weight, out vec3 pivot, out vec3 angles) {
          // 精准匹配新版猫耳坐标：EarL x=[0.04,0.21], EarR x=[-0.22,-0.04], y=[0.96,1.08], z=[0.21,0.52]
          // 严格保护头顶中线 abs(x) <= 0.04（权重恒为 0）
          float earYMask = smoothstep(0.955, 1.005, bindPos.y);
          float earZMask = smoothstep(0.18, 0.23, bindPos.z) * (1.0 - smoothstep(0.50, 0.56, bindPos.z));
          float leftMask = earYMask * earZMask * smoothstep(0.042, 0.072, bindPos.x);
          float rightMask = earYMask * earZMask * smoothstep(-0.042, -0.072, bindPos.x);

          float isLeft = step(0.0, bindPos.x);
          float side = isLeft > 0.5 ? 1.0 : -1.0;
          pivot = isLeft > 0.5 ? uEarPivotL : uEarPivotR;
          float rawMask = isLeft > 0.5 ? leftMask : rightMask;

          // 耳枢轴距离保护（覆盖耳尖最大距离 ~0.234m），避免误拉额头或后脑勺顶点
          float distFromPivot = length(bindPos - pivot);
          float radialGuard = 1.0 - smoothstep(0.24, 0.34, distFromPivot);
          weight = rawMask * radialGuard;

          float tipFactor = smoothstep(0.96, 1.08, bindPos.y);
          float twitch = isLeft > 0.5 ? uEarTwitchL : uEarTwitchR;

          // 弯道内侧耳轻柔侧倾聆听（左转 uEarSteer > 0 时左耳侧倾）
          float innerTurn = max(0.0, uEarSteer * side);

          // 高频迎风微颤（耳尖振幅更明显）
          float flutter = sin(uTime * 29.0 + side * 1.65 + bindPos.y * 14.0) * 0.055 * uWindFlutter * (0.35 + 0.65 * tipFactor);

          // 绕 X 轴：风速后压 + 抖耳回弹 + 警觉竖耳微前倾
          float rx = -0.44 * uWindFold
                     - 0.24 * twitch
                     - 0.14 * innerTurn
                     + 0.20 * uEarPerky
                     + flutter * 0.7;

          // 绕 Z 轴：飞机耳向外压低（左耳负角、右耳正角），警觉竖耳向内挺立
          float splay = 0.56 * uWindFold
                        + 0.28 * twitch
                        + 0.22 * innerTurn
                        - 0.24 * uEarPerky
                        + flutter;
          float rz = -side * splay;

          // 绕 Y 轴：雷达独立转动与转向聆听
          float ry = side * (0.22 * uWindFold + 0.34 * twitch + 0.28 * innerTurn - 0.14 * uEarPerky);

          angles = vec3(rx, ry, rz) * weight;
        }
      `;

      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        `#include <common>\n${vertexUniformDecls}`
      );

      // 同步旋转法线（在 skinnormal_vertex 之前的 Bind 空间）
      shader.vertexShader = shader.vertexShader.replace(
        '#include <beginnormal_vertex>',
        /* glsl */ `
        #include <beginnormal_vertex>
        {
          float gEarW;
          vec3 gEarPivot;
          vec3 gEarAngles;
          gangziComputeEarDeform(position, gEarW, gEarPivot, gEarAngles);
          if (gEarW > 0.0001) {
            objectNormal = normalize(gangziRotateEar(objectNormal, gEarAngles.x, gEarAngles.y, gEarAngles.z));
          }
        }
        `
      );

      // 在 skinning_vertex 之前的 Bind 空间施加耳朵旋转与胸腹呼吸微起伏
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        {
          float gEarW;
          vec3 gEarPivot;
          vec3 gEarAngles;
          gangziComputeEarDeform(transformed, gEarW, gEarPivot, gEarAngles);
          if (gEarW > 0.0001) {
            vec3 rel = transformed - gEarPivot;
            transformed = gEarPivot + gangziRotateEar(rel, gEarAngles.x, gEarAngles.y, gEarAngles.z);
          }

          // 胸腔/腹部呼吸微起伏（0.28 < y < 0.65 && -0.15 < z < 0.30）
          float breathY = smoothstep(0.28, 0.40, transformed.y) * (1.0 - smoothstep(0.54, 0.65, transformed.y));
          float breathZ = smoothstep(-0.15, -0.02, transformed.z) * (1.0 - smoothstep(0.18, 0.30, transformed.z));
          float breathMask = breathY * breathZ;
          if (breathMask > 0.0001) {
            vec3 chestCenter = vec3(0.0, 0.46, 0.075);
            vec3 radial = transformed - chestCenter;
            float rLen = length(radial.xy);
            vec2 expandXY = rLen > 0.001 ? (radial.xy / rLen) : vec2(0.0, -1.0);
            float breathOffset = uBreath * 0.0075 * breathMask;
            transformed.x += expandXY.x * breathOffset * 1.15;
            transformed.y += expandXY.y * breathOffset * 0.72;
            transformed.z += radial.z * uBreath * 0.018 * breathMask;
          }
        }
        `
      );

      // ---------- 片元着色器：去白内障灰膜（darkGuard + pow 1.12 对比度增强） ----------
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        /* glsl */ `
        #include <map_fragment>
        float gangziLuma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        float gangziDarkGuard = smoothstep(0.035, 0.22, gangziLuma);
        diffuseColor.rgb = pow(max(diffuseColor.rgb, vec3(0.0001)), vec3(1.12));
        `
      );

      // 保护黑瞳孔与深虎斑不被 sheen 白雾洗灰（作用于 lights_physical_fragment 后的 material.sheenColor）
      if (shader.fragmentShader.includes('#include <lights_physical_fragment>')) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <lights_physical_fragment>',
          /* glsl */ `
          #include <lights_physical_fragment>
          #ifdef USE_SHEEN
            material.sheenColor *= gangziDarkGuard;
          #endif
          `
        );
      }
    };

    mat.needsUpdate = true;
  }

  /**
   * 定位 HeadGroup（若不存在则按已知 Bind 世界坐标创建兜底节点）
   */
  _resolveHeadGroup() {
    let head = this.catModel.getObjectByName(this._headGroupName);
    if (!head) {
      this.catModel.traverse((node) => {
        if (!head && /HeadGroup|Head/i.test(node.name || '')) {
          head = node;
        }
      });
    }

    if (head) {
      this.headGroup = head;
      this._rigGroup = new THREE.Group();
      this._rigGroup.name = 'CatLivingRigAttachments';
      this.headGroup.add(this._rigGroup);
    } else {
      this.headGroup = new THREE.Group();
      this.headGroup.name = 'CatLivingRigFallbackHead';
      this.headGroup.position.copy(DEFAULT_HEAD_WORLD_POS);
      this.catModel.add(this.headGroup);
      this._rigGroup = this.headGroup;
    }
  }

  /**
   * 2. 自然眨眼：一对极薄浅褐灰上眼睑弧片（平时藏于眼眶上沿内部）
   */
  _buildEyelids() {
    const { offsetX, offsetY, offsetZ, radius } = this._eyeCfg;
    const lidRadius = radius + 0.0018;

    // 覆盖眼球前半球的上眼睑弧片，绕 X 轴旋转即可沿眼球表面贴合闭合
    const lidGeo = new THREE.SphereGeometry(
      lidRadius,
      18,
      12,
      0,
      Math.PI,
      0,
      Math.PI * 0.56
    );
    this._ownedGeometries.push(lidGeo);

    const lidMat = new THREE.MeshStandardMaterial({
      name: 'GangziEyelidMat',
      color: new THREE.Color(0x8a7969),
      roughness: 0.88,
      metalness: 0.0,
      envMapIntensity: 0.35,
      side: THREE.DoubleSide,
    });
    this._ownedMaterials.push(lidMat);

    const makeLid = (sideSign, name) => {
      const pivot = new THREE.Group();
      pivot.name = name;
      pivot.position.set(sideSign * offsetX, offsetY, offsetZ);
      // 略微贴合猫眼眶外倾角
      pivot.rotation.y = sideSign * 0.14;
      pivot.rotation.z = -sideSign * 0.06;

      const mesh = new THREE.Mesh(lidGeo, lidMat);
      mesh.rotation.x = -1.52;
      mesh.visible = false;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      pivot.add(mesh);

      this._rigGroup.add(pivot);
      return mesh;
    };

    this._eyelidL = makeLid(1, 'EyelidPivotL');
    this._eyelidR = makeLid(-1, 'EyelidPivotR');
  }

  /**
   * 3A. 动态玻璃角膜高光穹顶
   */
  _buildCorneas() {
    const { offsetX, offsetY, offsetZ, radius } = this._eyeCfg;
    const corneaRadius = radius + 0.0028;

    // 仅覆盖眼球朝前的穹顶半球，避免多余背面折射
    const corneaGeo = new THREE.SphereGeometry(
      corneaRadius,
      20,
      14,
      0,
      Math.PI,
      0,
      Math.PI
    );
    this._ownedGeometries.push(corneaGeo);

    const corneaMat = new THREE.MeshPhysicalMaterial({
      name: 'GangziCorneaMat',
      color: new THREE.Color(0xffffff),
      transparent: true,
      opacity: 0.14,
      roughness: 0.02,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      ior: 1.45,
      reflectivity: 1.0,
      envMapIntensity: 1.9,
      depthWrite: false,
    });
    this._ownedMaterials.push(corneaMat);

    const makeCornea = (sideSign, name) => {
      const mesh = new THREE.Mesh(corneaGeo, corneaMat);
      mesh.name = name;
      mesh.position.set(sideSign * offsetX, offsetY, offsetZ);
      mesh.rotation.y = sideSign * 0.14;
      mesh.renderOrder = 2;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      this._rigGroup.add(mesh);
      return mesh;
    };

    this._corneaL = makeCornea(1, 'CorneaDomeL');
    this._corneaR = makeCornea(-1, 'CorneaDomeR');
  }

  /**
   * 3B. 两侧各 3 根极细渐变白色 3D 胡须（随风微颤）
   */
  _buildWhiskers() {
    const whiskerMat = new THREE.MeshStandardMaterial({
      name: 'GangziWhiskerMat',
      color: new THREE.Color(0xffffff),
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      roughness: 0.35,
      metalness: 0.0,
      depthWrite: false,
    });
    this._ownedMaterials.push(whiskerMat);

    // 3 根胡须的局部弧线配置（从吻部嘴垫向外自然垂弯）
    const specs = [
      { y0: 0.016, z0: 0.008, len: 0.155, lift: 0.016, droop: -0.008, sweep: -0.024 },
      { y0: 0.002, z0: 0.012, len: 0.172, lift: 0.006, droop: -0.020, sweep: -0.032 },
      { y0: -0.012, z0: 0.006, len: 0.148, lift: -0.004, droop: -0.032, sweep: -0.028 },
    ];

    const buildSide = (sideSign, name) => {
      const group = new THREE.Group();
      group.name = name;
      // HeadGroup 局部吻部两侧根点
      group.position.set(sideSign * 0.068, 0.004, 0.286);

      for (const s of specs) {
        const pts = [
          new THREE.Vector3(0, s.y0, s.z0),
          new THREE.Vector3(sideSign * s.len * 0.36, s.y0 + s.lift, s.z0 + s.sweep * 0.25),
          new THREE.Vector3(sideSign * s.len * 0.72, s.y0 + s.droop * 0.55, s.z0 + s.sweep * 0.65),
          new THREE.Vector3(sideSign * s.len, s.y0 + s.droop, s.z0 + s.sweep),
        ];
        const geo = createTaperedWhiskerGeometry(pts, 0.0017, 0.00022, 10, 5);
        this._ownedGeometries.push(geo);

        const mesh = new THREE.Mesh(geo, whiskerMat);
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        mesh.renderOrder = 3;
        group.add(mesh);
      }

      this._rigGroup.add(group);
      return group;
    };

    this._whiskerGroupL = buildSide(1, 'WhiskersL');
    this._whiskerGroupR = buildSide(-1, 'WhiskersR');
  }
}
