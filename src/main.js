import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import './style.css';
import { createWorld } from './scene/createWorld.js';
import { createBrandStores } from './scene/BrandStores.js';
import { createVehicleShopAndDock, VEHICLE_SHOP_CONFIG } from './scene/VehicleShopBuilding.js';
import { CatController } from './controller/CatController.js';
import { Bicycle } from './entities/Bicycle.js';
import { TailgScooter } from './entities/TailgScooter.js';
import { DeliveryCar, setSU7StudioEnv } from './entities/DeliveryCar.js';
import { WhalePlane } from './entities/WhalePlane.js';
import { FishManager } from './systems/FishCollectibles.js';
import { SoundFX } from './systems/AudioEffects.js';
import { ParticleSystem } from './systems/ParticleSystem.js';
import { CatLivingRig } from './systems/CatLivingRig.js';
import { CityMinimap } from './systems/CityMinimap.js';
import { CustomerManager } from './systems/DeliveryCustomers.js';
import { DeliveryGameSystem } from './systems/DeliveryGameSystem.js';
import { EconomySystem, SHARED_BIKE_CONFIG, SHARED_BIKES, VEHICLE_CATALOG } from './systems/EconomySystem.js';
import { VehicleShopUI } from './systems/VehicleShopUI.js';
import { CityInteractions } from './systems/CityInteractions.js';
import { GameFeelFX } from './systems/GameFeelFX.js';
import { FEATURE_FLAGS, WORLD_CONFIG } from './config/world.config.js';
import { SpatialHashGrid } from './world/SpatialHashGrid.js';
import { PerfHUD } from './systems/PerfHUD.js';
import { GtaLoadingScreen } from './ui/LoadingScreen.js';
import { LoadingBgm } from './systems/LoadingBgm.js';
import { WorldAudioSystem } from './systems/WorldAudioSystem.js';
import { VehicleAudioEngine } from './systems/VehicleAudioEngine.js';
import { VehicleFeedbackRouter } from './systems/VehicleFeedbackRouter.js';

const app = document.getElementById('app');
const statusBanner = document.getElementById('status-banner');
const statPos = document.getElementById('stat-pos');
const statSpeed = document.getElementById('stat-speed');
const statState = document.getElementById('stat-state');
const statFish = document.getElementById('stat-fish');
const statCombo = document.getElementById('stat-combo');
const statScore = document.getElementById('stat-score');
const interactPrompt = document.getElementById('interact-prompt');
const btnCamMode = document.getElementById('btn-cam-mode');
const btnReset = document.getElementById('btn-reset');
const btnMute = document.getElementById('btn-mute');
const btnTime = document.getElementById('btn-time');
const btnHelp = document.getElementById('btn-help');
const controlsDrawer = document.getElementById('controls-drawer');

let statusToastTimer = null;
function setHelpOpen(open) {
  if (!controlsDrawer) return;
  const next = Boolean(open);
  controlsDrawer.classList.toggle('is-collapsed', !next);
  if (btnHelp) {
    btnHelp.classList.toggle('active', next);
    btnHelp.setAttribute('aria-expanded', String(next));
  }
}

if (!FEATURE_FLAGS.enableFish && !FEATURE_FLAGS.enableDelivery) {
  document.querySelector('.score-panel')?.classList.add('hidden');
  const subtitle = document.querySelector('.subtitle');
  if (subtitle) {
    subtitle.textContent = '成都 1000×1000m 大世界 · 天府大道 / 锦江 / 二环高架 / 10 大地标骨架已开放';
  }
}

const scene = new THREE.Scene();
const BASE_FOV = WORLD_CONFIG.camera.baseFov;
const camera = new THREE.PerspectiveCamera(
  BASE_FOV,
  window.innerWidth / window.innerHeight,
  0.1,
  WORLD_CONFIG.camera.aerialFar
);
camera.position.set(0, 205, 78);
camera.lookAt(0, 0, 0);

// GTA V 风格加载界面 + 三段式云端俯冲入场镜头状态
const gtaIntro = {
  phase: 'loading', // 'loading' | 'diving' | 'done'
  elapsed: 0,
  lastStep: -1,
  diveFovPulse: 0,
  diveStartPos: new THREE.Vector3(0, 205, 78),
};

const worldAudio = new WorldAudioSystem();
const loadingBgm = new LoadingBgm({ getAudioContext: () => worldAudio.getContext() });

function _scheduleGtaDiveSound(ctx, stepIdx) {
  const now = ctx.currentTime;
  const dest = worldAudio.getBus('sfx') || ctx.destination;

  // 1. 低频沉重冲击（Sub-bass sweep）
  const osc = ctx.createOscillator();
  const subGain = ctx.createGain();
  osc.type = 'sine';
  const startFreq = stepIdx === 0 ? 110 : stepIdx === 1 ? 92 : 78;
  const endFreq = stepIdx === 0 ? 44 : stepIdx === 1 ? 38 : 32;
  osc.frequency.setValueAtTime(startFreq, now);
  osc.frequency.exponentialRampToValueAtTime(endFreq, now + 0.28);
  subGain.gain.setValueAtTime(0.001, now);
  subGain.gain.linearRampToValueAtTime(0.26, now + 0.015);
  subGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.34);
  osc.connect(subGain).connect(dest);
  osc.start(now);
  osc.stop(now + 0.36);

  // 2. 穿云低通气流噪点（Whoosh）
  const dur = 0.22;
  const bufLen = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < bufLen; i++) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / bufLen);
  }
  const noise = ctx.createBufferSource();
  noise.buffer = buf;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(420, now);
  filter.frequency.exponentialRampToValueAtTime(160, now + dur);
  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(0.001, now);
  noiseGain.gain.linearRampToValueAtTime(0.085, now + 0.025);
  noiseGain.gain.exponentialRampToValueAtTime(0.0008, now + dur);
  noise.connect(filter).connect(noiseGain).connect(dest);
  noise.start(now);
  noise.stop(now + dur + 0.02);
}

function playGtaDiveThump(stepIdx = 0) {
  try {
    if (sfx?.muted || loadingBgm?.muted || worldAudio?.muted) return;
    const ctx = worldAudio.getContext();
    if (!ctx) return;
    if (ctx.state === 'running') {
      _scheduleGtaDiveSound(ctx, stepIdx);
    } else {
      ctx
        .resume()
        .then(() => {
          if (ctx.state === 'running' && !sfx?.muted && !loadingBgm?.muted) {
            _scheduleGtaDiveSound(ctx, stepIdx);
          }
        })
        .catch(() => {});
    }
  } catch {
    // 忽略未解锁音频时的静默失败
  }
}

const gtaLoading = new GtaLoadingScreen({
  minDisplayMs: 1200,
  bgm: loadingBgm,
  onReadyToDive: () => {
    gtaIntro.phase = 'diving';
    gtaIntro.elapsed = 0;
    gtaIntro.lastStep = -1;
    gtaIntro.diveFovPulse = 7;
    gtaIntro.diveStartPos.copy(camera.position);
    gtaLoading.triggerDiveFlash();
    playGtaDiveThump(0);
  },
});

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.AgXToneMapping ?? THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.88;
app.appendChild(renderer.domElement);

function createSoftOutdoorStudioEnv(glRenderer) {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#DCE3EB');

  const topPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 18),
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#FFF8EE').multiplyScalar(2.4), side: THREE.DoubleSide })
  );
  topPanel.position.set(2, 10, 4);
  topPanel.rotation.x = Math.PI / 2;
  envScene.add(topPanel);

  const rimPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(12, 8),
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#E3EEFF').multiplyScalar(1.9), side: THREE.DoubleSide })
  );
  rimPanel.position.set(-8, 4, -7);
  rimPanel.lookAt(0, 1, 0);
  envScene.add(rimPanel);

  const bounceFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 24),
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#9C9992'), side: THREE.DoubleSide })
  );
  bounceFloor.position.set(0, -4, 0);
  bounceFloor.rotation.x = -Math.PI / 2;
  envScene.add(bounceFloor);

  const pmrem = new THREE.PMREMGenerator(glRenderer);
  const envRT = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  return envRT.texture;
}

scene.environment = createSoftOutdoorStudioEnv(renderer);
if ('environmentIntensity' in scene) {
  scene.environmentIntensity = 0.56;
}

// 为小米 SU7 加载高对比棚拍条形灯带 HDRI，赋予车身双层清漆与深色玻璃真实高光反射
new RGBELoader().load('/models/su7/t_env_light.hdr', (hdrTex) => {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envRT = pmrem.fromEquirectangular(hdrTex);
  setSU7StudioEnv(envRT.texture);
  hdrTex.dispose();
  pmrem.dispose();
});

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.07;
controls.maxPolarAngle = Math.PI * 0.485;
controls.minDistance = 1.4;
controls.maxDistance = 30;
controls.enabled = false;

// 城市底座 + 特性开关解耦（默认暂休品牌外卖店与外卖顾客，保留 4S 车行与全部载具）
const world = createWorld(scene);
const brandStores = FEATURE_FLAGS.enableBrandStores ? createBrandStores(scene, world.colliders) : null;
const vehicleShop = createVehicleShopAndDock(scene, world.colliders, world.addGroundZone);
if (brandStores && world.interactions && Array.isArray(world.interactions.shops)) {
  world.interactions.shops.push(...brandStores.interactiveShops);
}
const customerManager = FEATURE_FLAGS.enableDelivery ? new CustomerManager(scene) : null;
const spatialGrid = new SpatialHashGrid(WORLD_CONFIG.spatialGrid.cellSize);
spatialGrid.insertStaticList(world.colliders, new Set(world.dynamicColliders || []));
let lastColliderCandidates = 0;
let timeOfDay = 'day';

function applyBicycleTheme(bike, spec) {
  if (!bike || !spec) return;
  const hex = spec.frameColor ?? spec.hex ?? 0x2bb5a0;
  if (bike._materials?.lakeGreen) {
    bike._materials.lakeGreen.color.setHex(hex);
  }
  if (bike._materials?.lakeGreenDark) {
    bike._materials.lakeGreenDark.color.setHex(hex).multiplyScalar(0.75);
  }
  if (bike._parkRingOuter?.material) {
    bike._parkRingOuter.material.color.setHex(hex);
  }
  if (bike._parkRingInner?.material) {
    bike._parkRingInner.material.color.setHex(hex);
  }
  const topSpeed = spec.maxSpeed ?? 15.5;
  bike.maxNormalSpeed = Math.max(9.5, topSpeed * 0.78);
  bike.maxSprintSpeed = topSpeed;
  const accelBase = spec.accel ?? 11.8;
  bike.accelNormal = accelBase;
  bike.accelBoost = accelBase * 1.35;
  bike.jumpVelocity = spec.id === 'bike_mtb' ? 9.1 : 7.8;
}

function applyScooterTheme(scooter, spec) {
  if (!scooter || !spec) return;
  const hex = spec.hex ?? 0x111827;
  if (scooter._materials?.glossBlack) {
    scooter._materials.glossBlack.color.setHex(hex);
  }
  if (scooter._parkRingOuter?.material) {
    scooter._parkRingOuter.material.color.setHex(hex === 0x111827 ? 0xf43f5e : hex);
  }
  const topSpeed = spec.maxSpeed ?? 22.5;
  scooter.maxNormalSpeed = Math.max(13.5, topSpeed * 0.78);
  scooter.maxSprintSpeed = topSpeed;
  const accelBase = spec.accel ?? 16.5;
  scooter.accelNormal = accelBase;
  scooter.accelBoost = accelBase * 1.33;
}

// 1. 路边共享单车（中心广场停放区：左侧哈啰蓝、右侧美团黄，¥1.5/小时 · ¥4.5封顶）
const sharedHelloSpec = SHARED_BIKES.find((b) => b.id === 'shared_hellobike') || SHARED_BIKES[1];
const sharedMeituanSpec = SHARED_BIKES.find((b) => b.id === 'shared_meituan') || SHARED_BIKES[0];

const sharedHelloBike = new Bicycle(scene, { position: new THREE.Vector3(-4.2, world.getGroundHeight(-4.2, -3.6), -3.6) });
applyBicycleTheme(sharedHelloBike, sharedHelloSpec);

const sharedMeituanBike = new Bicycle(scene, { position: new THREE.Vector3(4.2, world.getGroundHeight(4.2, -3.6), -3.6) });
applyBicycleTheme(sharedMeituanBike, sharedMeituanSpec);

// 2. 出生点旁的梦幻鲸鱼飞机（免费可登机起飞！）
const whalePlane = new WhalePlane(scene, {
  position: new THREE.Vector3(5.6, world.getGroundHeight(5.6, 2.4), 2.4),
  rotationY: -Math.PI * 0.22
});

// 3. 刚子自有车库实体（初始全部隐藏，买车并提车出库后才现身！）
const ownedBike = new Bicycle(scene, { position: new THREE.Vector3(0, world.getGroundHeight(0, -6.2), -6.2) });
ownedBike.group.visible = false;

const ownedScooter = new TailgScooter(scene, { position: new THREE.Vector3(0, world.getGroundHeight(0, -6.2), -6.2) });
ownedScooter.group.visible = false;

const ownedCar = new DeliveryCar(scene, { position: new THREE.Vector3(0, world.getGroundHeight(0, -6.5), -6.5) });
ownedCar.setVisible(false);

const fishManager = FEATURE_FLAGS.enableFish ? new FishManager(scene, world.colliders, world.fishSpots) : null;
const perfHUD = FEATURE_FLAGS.enablePerfHUD ? new PerfHUD(document.body) : null;
if (perfHUD?.el && (FEATURE_FLAGS.enableFish || FEATURE_FLAGS.enableDelivery)) {
  perfHUD.el.style.top = '108px';
}
let lastPromptHtml = '';
let lastPromptVisible = false;
const sfx = new SoundFX({ worldAudio });
const vehicleAudio = new VehicleAudioEngine({ worldAudio, sfx });
const particles = new ParticleSystem(scene, 160);
const feelFX = new GameFeelFX(scene, camera, document.body);
const vehicleFeedback = new VehicleFeedbackRouter({ vehicleAudio, sfx, feelFX, particles });
const minimap = new CityMinimap(document.body, {
  bounds: world.bounds,
  world,
  brandStores: brandStores ? brandStores.stores : [],
  vehicleShop: VEHICLE_SHOP_CONFIG,
  size: 138,
  position: 'bottom-right'
});

const cityInteractions = new CityInteractions(scene, world.interactions, {
  onBusHonk: (_idx, busPos, vehicle) => {
    sfx.playBusHonk();
    const label = vehicle?.kind === 'car' ? '🚗 滴滴~ 礼让刚子!' : '🚌 滴滴~ 礼让刚子!';
    feelFX.popText(busPos, label, 'mint');
  },
  onPigeonsScatter: (fountainPos) => {
    sfx.playPigeonFlap();
    feelFX.popText(fountainPos, '🕊️ 咕咕咕!', 'white');
  },
  onShopReact: (shop, strong) => {
    if (strong) {
      feelFX.popText(new THREE.Vector3(shop.pos.x, 2.2, shop.pos.z), `✨ ${shop.name} 出餐啦!`, 'coral');
    }
  }
});

if (typeof window !== 'undefined') {
  window.__chengduTrafficStats = () => world.getTrafficStats?.() || null;
}

let deliveryBonusScore = 0;
function syncTotalScore() {
  if (statScore) {
    statScore.textContent = `${(fishManager ? fishManager.score : 0) + deliveryBonusScore}`;
  }
}

// 经济、展厅试坐 & 自有座驾状态
let activeOwnedSpec = null;
let mountedKey = null; // null | 'shared_meituan' | 'shared_hellobike' | 'owned' | 'showroom' | 'whale_plane'
let activeShowroomDisplay = null;
let showroomDriveWarnCooldown = 0;

function getActiveOwnedVehicle() {
  if (!activeOwnedSpec) return null;
  if (activeOwnedSpec.category === 'bicycle') return ownedBike;
  if (activeOwnedSpec.category === 'scooter') return ownedScooter;
  if (activeOwnedSpec.category === 'car') return ownedCar;
  return null;
}

function getVehicleTelemetryMeta() {
  if (mountedKey === 'whale_plane') {
    return { vehicleCategory: 'plane', vehicleId: 'whale_plane', vehicleStyle: 'aircraft' };
  }
  if (mountedKey === 'owned' && activeOwnedSpec) {
    return {
      vehicleCategory: activeOwnedSpec.category === 'bicycle' ? 'bicycle' : activeOwnedSpec.category,
      vehicleId: activeOwnedSpec.id || '',
      vehicleStyle: activeOwnedSpec.style || 'micro',
    };
  }
  if (mountedKey === 'shared_meituan' || mountedKey === 'shared_hellobike') {
    return { vehicleCategory: 'bicycle', vehicleId: mountedKey, vehicleStyle: 'shared' };
  }
  if (mountedKey === 'showroom' && activeShowroomDisplay?.spec) {
    const sp = activeShowroomDisplay.spec;
    return {
      vehicleCategory: sp.category === 'bicycle' ? 'bicycle' : sp.category,
      vehicleId: sp.id || '',
      vehicleStyle: sp.style || 'micro',
    };
  }
  return { vehicleCategory: null, vehicleId: '', vehicleStyle: '' };
}

function getActiveVehicle() {
  if (mountedKey === 'showroom') return activeShowroomDisplay?.vehicle || null;
  if (mountedKey === 'whale_plane') return whalePlane;
  if (mountedKey === 'shared_meituan') return sharedMeituanBike;
  if (mountedKey === 'shared_hellobike') return sharedHelloBike;
  if (mountedKey === 'owned') return getActiveOwnedVehicle();
  return null;
}

function getMountedLabel() {
  if (mountedKey === 'showroom' && activeShowroomDisplay) {
    return `试坐·${activeShowroomDisplay.spec.name}`;
  }
  if (mountedKey === 'whale_plane') return '鲸鱼飞机';
  if (mountedKey === 'shared_meituan') return '美团小黄车';
  if (mountedKey === 'shared_hellobike') return '哈啰单车';
  if (mountedKey === 'owned' && activeOwnedSpec) {
    if (activeOwnedSpec.category === 'car') return '汽车';
    if (activeOwnedSpec.category === 'scooter') return '电瓶车';
    return '单车';
  }
  return '';
}

function spawnOwnedVehicleVisual(spec, spawnPose = null) {
  ownedBike.group.visible = false;
  ownedScooter.group.visible = false;
  ownedCar.setVisible(false);
  activeOwnedSpec = spec || null;
  if (!spec) return null;

  let sx = VEHICLE_SHOP_CONFIG.deliveryBayPos.x;
  let sz = VEHICLE_SHOP_CONFIG.deliveryBayPos.z;
  let rotY = VEHICLE_SHOP_CONFIG.deliveryBayPos.rotY;

  if (spawnPose && Number.isFinite(spawnPose.x) && Number.isFinite(spawnPose.z)) {
    sx = THREE.MathUtils.clamp(spawnPose.x, -world.bounds + 3, world.bounds - 3);
    sz = THREE.MathUtils.clamp(spawnPose.z, -world.bounds + 3, world.bounds - 3);
    rotY = spawnPose.rotY ?? 0;
  }

  const sy = world.getGroundHeight(sx, sz);
  let targetV = null;
  if (spec.category === 'bicycle') {
    applyBicycleTheme(ownedBike, spec);
    ownedBike.group.position.set(sx, sy, sz);
    ownedBike.group.rotation.set(0, rotY, 0);
    ownedBike.group.visible = true;
    targetV = ownedBike;
  } else if (spec.category === 'scooter') {
    applyScooterTheme(ownedScooter, spec);
    ownedScooter.group.position.set(sx, sy, sz);
    ownedScooter.group.rotation.set(0, rotY, 0);
    ownedScooter.group.visible = true;
    targetV = ownedScooter;
  } else if (spec.category === 'car') {
    ownedCar.applySpec(spec);
    ownedCar._y = sy;
    ownedCar.group.position.set(sx, sy, sz);
    ownedCar.group.rotation.set(0, rotY, 0);
    ownedCar.setVisible(true);
    ownedCar.setNightMode(timeOfDay === 'sunset');
    targetV = ownedCar;
  }
  return targetV;
}

function dismountCurrentVehicle(silent = false) {
  const activeV = getActiveVehicle();
  if (!activeV || !catModelRef) return;

  const wasShared = mountedKey === 'shared_meituan' || mountedKey === 'shared_hellobike';
  const wasShowroom = mountedKey === 'showroom';
  const prevDisplay = activeShowroomDisplay;
  const prevLabel = getMountedLabel();
  const prevMeta = getVehicleTelemetryMeta();

  activeV.dismountCat(catModelRef, scene, world.getGroundHeight);
  if (wasShowroom && prevDisplay) {
    // 展车复位并把刚子稳稳放在展车旁的展厅地板上
    prevDisplay.vehicle.group.position.copy(prevDisplay.homePos);
    prevDisplay.vehicle.group.rotation.y = prevDisplay.homeRotY;
    const b = VEHICLE_SHOP_CONFIG.interiorBounds;
    catModelRef.position.x = THREE.MathUtils.clamp(catModelRef.position.x, b.minX + 0.6, b.maxX - 0.6);
    catModelRef.position.z = THREE.MathUtils.clamp(catModelRef.position.z, b.minZ + 0.6, b.maxZ - 0.6);
    catModelRef.position.y = world.getGroundHeight(catModelRef.position.x, catModelRef.position.z);
  }

  mountedKey = null;
  activeShowroomDisplay = null;
  if (controller) controller.resetGait();

  let rentalSummary = null;
  if (wasShared) {
    rentalSummary = economy.stopSharedRental();
  }

  if (!silent) {
    vehicleAudio.onDismount(prevMeta.vehicleCategory || 'bicycle');
    vehicleFeedback.reset();
    particles.emitDust(catModelRef.position, 6);
    if (wasShowroom && prevDisplay) {
      const owned = economy.isOwned(prevDisplay.spec.id);
      setStatus(
        owned
          ? `已结束【${prevDisplay.spec.name}】展厅试坐 · 按 G 可直接提车开出车行！`
          : `已结束【${prevDisplay.spec.name}】试坐体验 · 满意的话按 G 花 ¥${prevDisplay.spec.price} 买下直接提车！`
      );
    } else if (wasShared && rentalSummary) {
      setStatus(
        `已锁车归还【${prevLabel}】（本次租金 ¥${rentalSummary.totalFee.toFixed(1)}）· 钱包剩余 ¥${economy.balance.toFixed(1)}`
      );
    } else {
      setStatus('已下车 · 按 WASD 漫步，靠近车辆按 E 上车，或走进西北角【刚子超级车行】逛实车');
    }
  }
}

const economy = new EconomySystem({
  onBalanceChange: ({ delta, reason }) => {
    if (shopUI && delta !== 0 && reason !== '共享单车租金') {
      shopUI.showMoneyDelta(delta, reason === '外卖配送费' ? '配送费' : '');
    }
  },
  onRentalEnd: () => {}
});

function handleAcquireOrEquip(vehicleId, isBuy, { fromShowroom = false } = {}) {
  const actorPos = getActiveActorPos();
  const nearOrInShop =
    fromShowroom ||
    vehicleShop.isInsideShowroom(actorPos) ||
    Math.hypot(actorPos.x - VEHICLE_SHOP_CONFIG.x, actorPos.z - VEHICLE_SHOP_CONFIG.z) < 16.0;

  if (mountedKey) {
    dismountCurrentVehicle(true);
  }

  const res = isBuy ? economy.buyVehicle(vehicleId) : economy.equipVehicle(vehicleId);
  if (!res.ok) {
    sfx.playBump();
    setStatus(`⚠️ ${res.reason}`);
    return false;
  }

  const spec = res.vehicle;
  let spawnPose = VEHICLE_SHOP_CONFIG.deliveryBayPos;
  if (!nearOrInShop && catModelRef) {
    const yaw = catModelRef.rotation.y;
    const dist = spec.category === 'car' ? 3.2 : 2.3;
    spawnPose = {
      x: catModelRef.position.x + Math.sin(yaw) * dist,
      z: catModelRef.position.z + Math.cos(yaw) * dist,
      rotY: yaw
    };
  }

  const v = spawnOwnedVehicleVisual(spec, spawnPose);
  vehicleShop.refreshOwnedVisuals(economy.ownedIds);
  sfx.playMissionSuccess();

  if (v) {
    // 如果是在车行内/展车旁买的，直接让刚子坐上新车在室外提车区开走！
    if (nearOrInShop && catModelRef && v.mountCat(catModelRef)) {
      mountedKey = 'owned';
      vehicleAudio.onMount(spec.category === 'bicycle' ? 'bicycle' : spec.category, spec.id);
    }
    const vp = v.getPosition();
    particles.emitSparkle(new THREE.Vector3(vp.x, 1.0, vp.z), 28);
    feelFX.popText(
      new THREE.Vector3(vp.x, 1.9, vp.z),
      isBuy ? `🎉 喜提 ${spec.name}！` : `✨ 已提车 ${spec.name}`,
      'gold'
    );
  }
  if (livingRig) livingRig.triggerReaction('fish');
  shopUI.close();
  syncShopUI();
  setStatus(
    mountedKey === 'owned'
      ? `🎉 恭喜刚子直接提车【${spec.name}】！已开到车行门口提车区，按 W 出发狂飙送外卖！`
      : `🎉 【${spec.name}】已停在你面前，靠近按 E 免费驾驶！`
  );
  return true;
}

const shopUI = new VehicleShopUI({
  economy,
  catalog: VEHICLE_CATALOG,
  onBuy: (vehicleId) => handleAcquireOrEquip(vehicleId, true),
  onEquip: (vehicleId) => handleAcquireOrEquip(vehicleId, false),
  onToggle: (open) => {
    if (open) activeKeys.clear();
  }
});

function syncShopUI() {
  const snap = economy.getSnapshot();
  const r = snap.rental;
  const bikeSpec = r.bikeId ? economy.getVehicleSpec(r.bikeId) : null;
  shopUI.update({
    balance: snap.balance,
    ownedIds: snap.ownedIds,
    equippedId: snap.equippedId,
    affordableCount: snap.affordableUnownedCount,
    rental: r.active
      ? {
          active: true,
          name: bikeSpec?.name || '共享单车',
          rate: SHARED_BIKE_CONFIG.ratePerHour,
          cap: SHARED_BIKE_CONFIG.capFee,
          cost: r.currentFee,
          capped: r.capped
        }
      : { active: false }
  });
}

// 同步存档已购状态到展厅立牌与室外提车区
vehicleShop.refreshOwnedVisuals(economy.ownedIds);
if (economy.equippedId) {
  const savedSpec = economy.getVehicleSpec(economy.equippedId);
  if (savedSpec) spawnOwnedVehicleVisual(savedSpec, { x: 0, z: -6.2, rotY: 0 });
}
syncShopUI();

const deliverySystem = FEATURE_FLAGS.enableDelivery
  ? new DeliveryGameSystem(scene, {
      customerManager,
      onOrderSpawn: (order) => {
        setStatus(`📦 新外卖单：去【${order.storeName}】取「${order.itemName}」→ 送给【${order.building} · ${order.customerName}】`);
      },
      onPickup: (order) => {
        sfx.playFishPickup(3);
        const p = order.store.pickupPos;
        const popPos = new THREE.Vector3(p.x, 1.4, p.z);
        particles.emitSparkle(popPos, 16);
        feelFX.popText(popPos, `📦 已取 ${order.itemName}!`, 'gold');
        if (livingRig) livingRig.triggerReaction('fish');
        const v = getActiveVehicle();
        if (v && typeof v.triggerJoy === 'function') v.triggerJoy();
        setStatus(`🛵 已拿到实体餐食【${order.itemName}】！快送到 ${order.building} · ${order.customerName} 手里！`);
      },
      onDeliver: (res) => {
        economy.addMoney(res.reward, '外卖配送费');
        syncShopUI();
        deliveryBonusScore = res.earnings * 10;
        syncTotalScore();
        sfx.playMissionSuccess();
        const cust = res.order.customer;
        const popPos = new THREE.Vector3(cust.x, 2.1, cust.z);
        particles.emitSparkle(popPos, 24);
        feelFX.popText(popPos, cust.thanks || `送达! +¥${res.reward}`, 'mint');
        cityInteractions.triggerDelivery(res.order.store.id);
        if (livingRig) livingRig.triggerReaction('fish');
        const v = getActiveVehicle();
        if (v && typeof v.triggerJoy === 'function') v.triggerJoy();
        const affordable = economy.getAffordableUnownedCount();
        const shopTip = affordable > 0 ? ` · 🏪 可去西北角 4S 车行试坐买新车啦！` : '';
        setStatus(
          `🎉 外卖送达 +¥${res.reward}！钱包现有 ¥${economy.balance.toFixed(1)}（累计 ${res.completedCount}单 · ${res.rank}）${shopTip}`
        );
      }
    })
  : null;

const activeKeys = new Set();
const EMPTY_KEYS = new Set();
const STEER_ONLY_KEYS = new Set();
let controller = null;
let catModelRef = null;
let catTorsoRef = null;
let livingRig = null;
let wasCatJumping = false;
let wasCatColliding = false;
let dustTimer = 0;
let cameraMode = 'follow';
let modelCenterY = 0.62;
let camRoll = 0;
const camShakeApplied = new THREE.Vector3();

const followOffsetWalk = new THREE.Vector3(0, 2.5, 4.6);
const followOffsetShowroom = new THREE.Vector3(0, 2.15, 3.7);
const followOffsetBike = new THREE.Vector3(0, 2.85, 5.6);
const followOffsetCar = new THREE.Vector3(0, 2.55, 6.0);
const followOffsetPlane = new THREE.Vector3(0, 3.2, 7.4);
const desiredCamPos = new THREE.Vector3();
const lookTarget = new THREE.Vector3();
const dustPos = new THREE.Vector3();

function getFoodMountConfig() {
  const activeV = getActiveVehicle();
  if (mountedKey === 'whale_plane') {
    return {
      mountTarget: whalePlane.foodMountGroup || whalePlane.bodyGroup,
      mountOffset: { x: 0, y: 0.02, z: 0 }
    };
  }
  if (mountedKey === 'owned' && activeOwnedSpec?.category === 'car') {
    return {
      mountTarget: ownedCar.foodMountGroup || ownedCar.bodyGroup,
      mountOffset: { x: 0, y: 0.02, z: 0 }
    };
  }
  if (mountedKey === 'owned' && activeOwnedSpec?.category === 'scooter') {
    return {
      mountTarget: ownedScooter.bodyGroup || ownedScooter.group,
      mountOffset: { x: 0, y: 0.77, z: -0.68 }
    };
  }
  if (activeV && mountedKey !== 'showroom') {
    return {
      mountTarget: activeV.basketGroup || activeV.group,
      mountOffset: { x: 0, y: 0.02, z: 0 }
    };
  }
  return {
    mountTarget: catTorsoRef || catModelRef,
    mountOffset: catTorsoRef
      ? { x: 0, y: 0.195, z: -0.16 }
      : { x: 0, y: 0.75, z: -0.16 }
  };
}

function findNearestShowroomDisplay(pos) {
  if (!pos) return null;
  let best = null;
  let bestDist = Infinity;
  for (const d of vehicleShop.showroomDisplays) {
    const dist = d.vehicle.getMountDistance(pos);
    if (dist <= d.mountRadius && dist < bestDist) {
      bestDist = dist;
      best = d;
    }
  }
  return best;
}

function getMountCandidates() {
  const list = [
    {
      key: 'whale_plane',
      vehicle: whalePlane,
      name: '梦幻鲸鱼飞机',
      isShared: false,
      category: 'aircraft',
      mountRadius: 3.6
    },
    {
      key: 'shared_meituan',
      vehicle: sharedMeituanBike,
      name: sharedMeituanSpec.name,
      isShared: true,
      bikeId: sharedMeituanSpec.id,
      mountRadius: 2.55
    },
    {
      key: 'shared_hellobike',
      vehicle: sharedHelloBike,
      name: sharedHelloSpec.name,
      isShared: true,
      bikeId: sharedHelloSpec.id,
      mountRadius: 2.55
    }
  ];
  const ownedV = getActiveOwnedVehicle();
  if (ownedV && activeOwnedSpec) {
    list.push({
      key: 'owned',
      vehicle: ownedV,
      name: activeOwnedSpec.name,
      isShared: false,
      category: activeOwnedSpec.category,
      mountRadius: activeOwnedSpec.category === 'car' ? 3.2 : 2.55
    });
  }
  return list;
}

function findNearestVehicleCandidate(pos) {
  if (!pos) return null;
  let best = null;
  let bestDist = Infinity;
  for (const cand of getMountCandidates()) {
    const d = cand.vehicle.getMountDistance(pos);
    if (d <= cand.mountRadius && d < bestDist) {
      bestDist = d;
      best = cand;
    }
  }
  return best;
}

function setStatus(text, isError = false) {
  if (!statusBanner) return;
  if (statusToastTimer) {
    clearTimeout(statusToastTimer);
    statusToastTimer = null;
  }
  statusBanner.textContent = text;
  statusBanner.classList.toggle('error', isError);
  if (document.body.classList.contains('gta-loading') && !isError) {
    statusBanner.classList.remove('is-visible');
    return;
  }
  statusBanner.classList.add('is-visible');
  if (!isError) {
    statusToastTimer = window.setTimeout(() => {
      statusBanner.classList.remove('is-visible');
      statusToastTimer = null;
    }, 3400);
  }
}

function toggleTimeOfDay() {
  timeOfDay = timeOfDay === 'day' ? 'sunset' : 'day';
  const isSunset = timeOfDay === 'sunset';
  if (typeof world.setTimeOfDay === 'function') {
    world.setTimeOfDay(timeOfDay);
  }
  if (brandStores) brandStores.setNightMode(isSunset);
  vehicleShop.setNightMode(isSunset);
  sharedMeituanBike.setNightMode(isSunset);
  sharedHelloBike.setNightMode(isSunset);
  whalePlane.setNightMode(isSunset);
  ownedBike.setNightMode(isSunset);
  ownedScooter.setNightMode(isSunset);
  ownedCar.setNightMode(isSunset);
  renderer.toneMappingExposure = isSunset ? 0.96 : 0.88;
  if (btnTime) {
    btnTime.textContent = isSunset ? '🌇 黄昏' : '☀️ 白天';
  }
  setStatus(
    isSunset
      ? '落日黄昏模式 · 城市街灯、4S 实车展厅与车灯已全部点亮！'
      : FEATURE_FLAGS.enableDelivery
        ? '晴朗城市模式 · 刚子打工送外卖攒钱去 4S 店逛车提豪车！'
        : '晴朗探索模式 · 自由驾驶 4S 车行座驾或乘鲸鱼飞机俯瞰城市！'
  );
}

function weldSplitNormals(geometry, tolerance = 1e-4) {
  if (!geometry || !geometry.attributes.position || !geometry.attributes.normal) return;
  const pos = geometry.attributes.position;
  const norm = geometry.attributes.normal;
  const buckets = new Map();
  const invTol = 1 / tolerance;

  for (let i = 0; i < pos.count; i++) {
    const key = `${Math.round(pos.getX(i) * invTol)}_${Math.round(pos.getY(i) * invTol)}_${Math.round(pos.getZ(i) * invTol)}`;
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    list.push(i);
  }

  const avg = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  for (const indices of buckets.values()) {
    if (indices.length <= 1) continue;
    avg.set(0, 0, 0);
    for (const idx of indices) {
      tmp.fromBufferAttribute(norm, idx);
      avg.add(tmp);
    }
    if (avg.lengthSq() > 1e-8) {
      avg.normalize();
      for (const idx of indices) {
        norm.setXYZ(idx, avg.x, avg.y, avg.z);
      }
    }
  }
  norm.needsUpdate = true;
}

const loader = new GLTFLoader();
loader.load(
  '/models/gangzi-cat.glb',
  (gltf) => {
    catModelRef = gltf.scene;
    catTorsoRef = catModelRef.getObjectByName('TorsoGroup') || null;
    catModelRef.traverse((child) => {
      if (!child.isMesh) return;
      child.castShadow = true;
      child.receiveShadow = true;
      weldSplitNormals(child.geometry);
    });

    livingRig = new CatLivingRig(catModelRef, renderer, {
      leftEarPivot: [0.115, 0.965, 0.34],
      rightEarPivot: [-0.115, 0.965, 0.34],
      eyes: { offsetX: 0.085, offsetY: 0.098, offsetZ: 0.244, radius: 0.043 }
    });

    catModelRef.position.y = world.getGroundHeight(0, 0);
    scene.add(catModelRef);

    const box = new THREE.Box3().setFromObject(catModelRef);
    modelCenterY = (box.min.y + box.max.y) * 0.52;

    // 步行时为室外所有可见且未骑乘的自行车、电瓶车、汽车实时生成多圆碰撞体
    const walkVehicleColliders = [];
    function pushVehicleCircles(v, offsets, radius, height) {
      const p = v.getPosition();
      const yaw = v.getRotationY();
      const s = Math.sin(yaw);
      const c = Math.cos(yaw);
      for (let i = 0; i < offsets.length; i++) {
        walkVehicleColliders.push({
          x: p.x + s * offsets[i],
          z: p.z + c * offsets[i],
          radius,
          height,
          standable: false
        });
      }
    }
    function getWalkVehicleColliders() {
      walkVehicleColliders.length = 0;
      if (whalePlane.group.visible && mountedKey !== 'whale_plane' && whalePlane.getAltitude() < 1.5) {
        pushVehicleCircles(whalePlane, [-1.0, 0, 1.0], 1.05, 2.2);
      }
      if (sharedHelloBike.group.visible && mountedKey !== 'shared_hellobike') {
        pushVehicleCircles(sharedHelloBike, [-0.42, 0.42], 0.36, 1.0);
      }
      if (sharedMeituanBike.group.visible && mountedKey !== 'shared_meituan') {
        pushVehicleCircles(sharedMeituanBike, [-0.42, 0.42], 0.36, 1.0);
      }
      if (mountedKey !== 'owned') {
        if (ownedBike.group.visible) {
          pushVehicleCircles(ownedBike, [-0.42, 0.42], 0.36, 1.0);
        }
        if (ownedScooter.group.visible) {
          pushVehicleCircles(ownedScooter, [-0.42, 0.42], 0.42, 1.1);
        }
        if (ownedCar.group.visible) {
          if (ownedCar.spec?.style === 'micro') {
            pushVehicleCircles(ownedCar, [-0.55, 0.55], 0.72, 1.5);
          } else {
            pushVehicleCircles(ownedCar, [-0.95, 0, 0.95], 0.80, 1.4);
          }
        }
      }
      return walkVehicleColliders;
    }

    controller = new CatController(catModelRef, {
      bounds: world.bounds,
      colliders: world.colliders,
      queryColliders: (x, z) => {
        const list = spatialGrid.query(x, z, WORLD_CONFIG.spatialGrid.queryRadiusWalk);
        lastColliderCandidates = list.length;
        return list;
      },
      getGroundHeight: world.getGroundHeight,
      getExtraColliders: getWalkVehicleColliders,
      catRadius: 0.48
    });
    const ord = deliverySystem ? deliverySystem.order : null;
    setStatus(
      !FEATURE_FLAGS.enableDelivery && !FEATURE_FLAGS.enableFish
        ? `刚子探索模式就绪（外卖与小鱼干暂休）· 可去西北角 4S 车行试坐买车，或按 E 乘鲸鱼飞机（Space 爬升至 115m）！`
        : activeOwnedSpec
          ? `刚子回归！钱包 ¥${economy.balance.toFixed(1)}，可随时走进西北角【刚子超级车行 4S】试坐逛新车！`
          : ord
            ? `刚子兜里只有 ¥${economy.balance.toFixed(1)}！先骑共享单车送外卖挣钱，再去西北角 4S 展厅进店逛车试坐、买了直接提车！`
            : `刚子兜里只有 ¥${economy.balance.toFixed(1)}！去西北角【刚子超级车行 4S】可以进店试坐全部 9 款实车！`
    );
    gtaLoading.markCatReady();
  },
  undefined,
  (err) => {
    console.error('加载 GLB 模型失败:', err);
    setStatus('模型加载失败：请确认 public/models/gangzi-cat.glb 已生成', true);
    gtaLoading.markCatReady();
  }
);

function getActiveActorPos() {
  const v = getActiveVehicle();
  if (v) return v.getPosition();
  return catModelRef ? catModelRef.position : new THREE.Vector3();
}

function getActiveActorYaw() {
  const v = getActiveVehicle();
  if (v) return v.getRotationY();
  return catModelRef ? catModelRef.rotation.y : 0;
}

function enterFreeOrbitMode() {
  if (!catModelRef) return;
  cameraMode = 'free';
  controls.enabled = true;
  controls.enablePan = false;
  if (btnCamMode) {
    btnCamMode.textContent = '自由视角';
    btnCamMode.classList.remove('active');
  }
  const p = getActiveActorPos();
  const centerY = getActiveVehicle() ? 0.95 : modelCenterY;
  controls.target.set(p.x, p.y + centerY, p.z);
  controls.update();
  setStatus('自由视角：鼠标左键拖动围绕刚子 360° 旋转，滚轮缩放（按 5 恢复跟随）');
}

function switchInspectView(label, localOffset) {
  if (!catModelRef) return;
  cameraMode = 'inspect';
  controls.enabled = true;
  controls.enablePan = false;
  if (btnCamMode) {
    btnCamMode.textContent = label;
    btnCamMode.classList.remove('active');
  }
  const p = getActiveActorPos();
  const rotated = localOffset.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), getActiveActorYaw());
  camera.position.copy(p).add(rotated);
  if (mountedKey === 'showroom' || vehicleShop.isInsideShowroom(p)) {
    const b = VEHICLE_SHOP_CONFIG.interiorBounds;
    camera.position.x = THREE.MathUtils.clamp(camera.position.x, b.minX + 0.6, b.maxX - 0.6);
    camera.position.z = Math.max(camera.position.z, b.minZ + 0.6);
    camera.position.y = Math.min(camera.position.y, VEHICLE_SHOP_CONFIG.h - 0.8);
  }
  controls.target.set(p.x, p.y + modelCenterY, p.z);
  controls.update();
  setStatus(`当前：${label}（按 5 恢复跟随）`);
}

window.addEventListener('keydown', (e) => {
  if (gtaIntro.phase !== 'done' || shopUI.isOpen()) return;
  activeKeys.add(e.code);
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
    e.preventDefault();
  }

  if (e.repeat) return;

  // 按 E：上车 / 展厅试坐 / 下车
  if (e.code === 'KeyE' && catModelRef && controller) {
    const activeV = getActiveVehicle();
    if (!activeV) {
      // 优先检查是否在 4S 展厅的某台实车旁边 -> 上车试坐体验（不可开走！）
      const nearDisplay = findNearestShowroomDisplay(catModelRef.position);
      if (nearDisplay) {
        if (nearDisplay.vehicle.mountCat(catModelRef)) {
          mountedKey = 'showroom';
          activeShowroomDisplay = nearDisplay;
          sfx.playMount();
          if (livingRig) livingRig.triggerReaction('bell');
          const owned = economy.isOwned(nearDisplay.spec.id);
          setStatus(
            `🪑 正在展厅试坐【${nearDisplay.spec.name}】！可转方向盘(A/D)、按喇叭(F)、切视角(1-4)体验，但不能开出去哦！${owned ? '按 G 直接提车开走' : `按 G 花 ¥${nearDisplay.spec.price} 买下直接提车`}（按 E 下车）`
          );
          return;
        }
      }

      const cand = findNearestVehicleCandidate(catModelRef.position);
      if (cand) {
        if (cand.isShared && economy.balance <= 0.05) {
          sfx.playBump();
          setStatus('⚠️ 余额不足 ¥0.1，暂时无法扫码共享单车！先步行送一单外卖挣钱吧！');
          return;
        }
        if (cand.vehicle.mountCat(catModelRef)) {
          mountedKey = cand.key;
          const meta = getVehicleTelemetryMeta();
          vehicleAudio.onMount(meta.vehicleCategory, meta.vehicleId);
          particles.emitDust(cand.vehicle.getPosition(), 8);
          if (livingRig) livingRig.triggerReaction('bell');
          if (cand.key === 'whale_plane') {
            setStatus('🐳 已登上【梦幻鲸鱼飞机】！按 Space 起飞爬升 · C 下降 · WASD 飞行 · Shift 彩虹加速 · E 降落下机');
          } else if (cand.isShared) {
            economy.startSharedRental(cand.bikeId);
            syncShopUI();
            setStatus(`🚲 已扫码骑上【${cand.name}】！计费 ¥1.5/小时（¥4.5封顶），快去送外卖挣钱买自己的车！`);
          } else {
            setStatus(`✨ 已驾驶自有座驾【${cand.name}】（永久免费 · 极速送餐）！`);
          }
        }
      }
    } else {
      dismountCurrentVehicle(false);
    }
  }

  // 按 G：在 4S 展厅中看中实车（站旁边或正在试坐）直接买下并提车开走！
  if (e.code === 'KeyG' && catModelRef) {
    const targetDisplay =
      mountedKey === 'showroom'
        ? activeShowroomDisplay
        : findNearestShowroomDisplay(catModelRef.position);
    if (targetDisplay) {
      const spec = targetDisplay.spec;
      const alreadyOwned = economy.isOwned(spec.id);
      if (!alreadyOwned && economy.balance < spec.price) {
        const diff = Math.max(0.1, spec.price - economy.balance).toFixed(1);
        sfx.playBump();
        feelFX.popText(
          new THREE.Vector3(targetDisplay.homePos.x, 1.8, targetDisplay.homePos.z),
          `💰 还差 ¥${diff}`,
          'coral'
        );
        setStatus(`💰 余额不足，购买【${spec.name}】还差 ¥${diff}！可以先按 E 坐上去过过瘾，送几单外卖再来提车！`);
      } else {
        handleAcquireOrEquip(spec.id, !alreadyOwned, { fromShowroom: true });
      }
    }
  }

  if (e.code === 'KeyF') {
    const activeV = getActiveVehicle();
    const meta = getVehicleTelemetryMeta();
    if (activeV && meta.vehicleCategory) {
      activeV.ringBell?.();
      vehicleAudio.playHorn(meta.vehicleCategory, meta.vehicleStyle);
    } else {
      sharedMeituanBike.ringBell();
      sfx.playBell();
    }
    if (livingRig) livingRig.triggerReaction('bell');
    cityInteractions.triggerBell(pos);
  }

  if (e.code === 'KeyQ') {
    const pos = getActiveActorPos();
    sfx.playMeow();
    if (livingRig) livingRig.triggerReaction('meow');
    const activeV = getActiveVehicle();
    if (activeV && typeof activeV.triggerJoy === 'function') activeV.triggerJoy();
    cityInteractions.triggerMeow(pos);
    feelFX.popText(new THREE.Vector3(pos.x, pos.y + 1.0, pos.z), '🐱 喵~!', 'coral');
    if (catModelRef) {
      particles.emitSparkle(new THREE.Vector3(pos.x, pos.y + 1.15, pos.z), 6);
    }
  }

  if (e.code === 'KeyH' && controlsDrawer) {
    setHelpOpen(controlsDrawer.classList.contains('is-collapsed'));
  }

  if (e.code === 'Escape' && controlsDrawer && !controlsDrawer.classList.contains('is-collapsed')) {
    setHelpOpen(false);
  }

  if (e.code === 'KeyT') {
    toggleTimeOfDay();
  }

  if (!catModelRef) return;
  if (e.code === 'Digit1') enterFreeOrbitMode();
  else if (e.code === 'Digit2') switchInspectView('3/4 侧前视图', new THREE.Vector3(1.65, 0.88, 1.95));
  else if (e.code === 'Digit3') switchInspectView('正侧面视图', new THREE.Vector3(2.45, 0.78, 0));
  else if (e.code === 'Digit4') switchInspectView('正背面视图', new THREE.Vector3(0, 0.84, -2.35));
  else if (e.code === 'Digit5') {
    cameraMode = 'follow';
    controls.enabled = false;
    if (btnCamMode) {
      btnCamMode.textContent = '第三人称';
      btnCamMode.classList.add('active');
    }
    setStatus(mountedKey ? `${getMountedLabel()}跟随视角` : '城市漫步跟随视角');
  }
});

window.addEventListener('keyup', (e) => {
  activeKeys.delete(e.code);
});

window.addEventListener('blur', () => {
  activeKeys.clear();
});

if (btnCamMode) {
  btnCamMode.addEventListener('click', () => {
    if (cameraMode === 'follow') {
      enterFreeOrbitMode();
    } else {
      cameraMode = 'follow';
      controls.enabled = false;
      btnCamMode.textContent = '第三人称';
      btnCamMode.classList.add('active');
    }
  });
}

if (btnTime) {
  btnTime.addEventListener('click', () => toggleTimeOfDay());
}

if (btnMute) {
  let muted = false;
  btnMute.addEventListener('click', () => {
    muted = !muted;
    sfx.setMuted(muted);
    loadingBgm.setMuted(muted);
    worldAudio.setMuted(muted);
    vehicleAudio.setMuted(muted);
    btnMute.textContent = muted ? '🔇' : '🔊';
    btnMute.setAttribute('aria-pressed', String(muted));
  });
}

if (btnHelp && controlsDrawer) {
  btnHelp.addEventListener('click', (e) => {
    e.stopPropagation();
    setHelpOpen(controlsDrawer.classList.contains('is-collapsed'));
  });
  document.addEventListener('pointerdown', (e) => {
    if (controlsDrawer.classList.contains('is-collapsed')) return;
    const target = e.target;
    if (target instanceof Node && !controlsDrawer.contains(target) && !btnHelp.contains(target)) {
      setHelpOpen(false);
    }
  });
}

if (btnReset) {
  btnReset.addEventListener('click', () => {
    dismountCurrentVehicle(true);
    economy.reset();
    spawnOwnedVehicleVisual(null);
    vehicleShop.refreshOwnedVisuals(economy.ownedIds);
    if (controller) controller.reset();
    sharedHelloBike.group.position.set(-4.2, world.getGroundHeight(-4.2, -3.6), -3.6);
    sharedHelloBike.group.rotation.set(0, 0, 0);
    sharedMeituanBike.group.position.set(4.2, world.getGroundHeight(4.2, -3.6), -3.6);
    sharedMeituanBike.group.rotation.set(0, 0, 0);
    whalePlane.reset(world.getGroundHeight);
    if (fishManager) fishManager.reset();
    if (deliverySystem) deliverySystem.reset();
    deliveryBonusScore = 0;
    if (statFish) statFish.textContent = '0 / 15';
    syncTotalScore();
    if (statCombo) statCombo.classList.add('hidden');
    syncShopUI();
    setStatus('已重置为初始状态：钱包 ¥20000.0，可以直接去西北角 4S 展厅随便买车提车！');
  });
}

const clock = new THREE.Clock();
let lastSpeedRatio = 0;
let lastAirborne = false;
let lastIsBoosting = false;

function animate() {
  requestAnimationFrame(animate);
  const rawDt = Math.min(clock.getDelta(), 0.05);
  const { simDt: dt, fovDelta, shakeOffset, shakeRoll } = feelFX.update(
    rawDt,
    lastSpeedRatio,
    lastAirborne,
    lastIsBoosting,
  );

  const frameActorPos = catModelRef ? getActiveActorPos() : null;
  const actorAltitude =
    mountedKey === 'whale_plane'
      ? whalePlane.getAltitude()
      : frameActorPos
        ? frameActorPos.y
        : 0;
  const isIntroHigh = gtaIntro.phase === 'loading' || (gtaIntro.phase === 'diving' && gtaIntro.elapsed < 1.35);
  const isAerial = isIntroHigh || actorAltitude >= WORLD_CONFIG.camera.aerialAltitudeThreshold;

  if (typeof world.update === 'function') {
    world.update(dt, frameActorPos, { isAerial });
  }

  const targetFar = isAerial ? WORLD_CONFIG.camera.aerialFar : WORLD_CONFIG.camera.groundFar;
  if (Math.abs(camera.far - targetFar) > 1) {
    camera.far = THREE.MathUtils.lerp(camera.far, targetFar, 1 - Math.exp(-3.5 * rawDt));
    camera.updateProjectionMatrix();
  }
  if (showroomDriveWarnCooldown > 0) {
    showroomDriveWarnCooldown = Math.max(0, showroomDriveWarnCooldown - rawDt);
  }

  const keysForSim = gtaIntro.phase !== 'done' || shopUI.isOpen() ? EMPTY_KEYS : activeKeys;
  let currentSpeed = 0;
  let speedRatio = 0;
  let steerAngle = 0;
  let actorJumping = false;
  let walkGaitSync = null;
  let lastVehicleState = null;

  if (catModelRef && controller) {
    // 共享单车实时计费
    if (mountedKey === 'shared_meituan' || mountedKey === 'shared_hellobike') {
      const rentalState = economy.updateRental(dt);
      if (rentalState.outOfFunds) {
        dismountCurrentVehicle(true);
        sfx.playBump();
        setStatus('💸 余额已扣完，共享单车自动锁车！先步行送一单外卖挣钱吧！');
      }
      syncShopUI();
    }

    const currentActiveV = getActiveVehicle();
    const allDrivableVehicles = [whalePlane, sharedMeituanBike, sharedHelloBike, ownedBike, ownedScooter, ownedCar];

    if (mountedKey === 'showroom' && activeShowroomDisplay) {
      // 展厅试坐模式：只能转方向盘/车把、按喇叭、喵叫，绝对不能开出去！
      for (const v of allDrivableVehicles) {
        if (v.group.visible) {
          const vp = v.getPosition();
          v.update(dt, { isMounted: false, keys: EMPTY_KEYS, colliders: spatialGrid.query(vp.x, vp.z, 6), ramps: world.ramps || [], bounds: world.bounds, catModel: null, getGroundHeight: world.getGroundHeight });
        }
      }

      STEER_ONLY_KEYS.clear();
      for (const code of ['KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight']) {
        if (keysForSim.has(code)) STEER_ONLY_KEYS.add(code);
      }

      const triedDrive =
        keysForSim.has('KeyW') ||
        keysForSim.has('KeyS') ||
        keysForSim.has('ArrowUp') ||
        keysForSim.has('ArrowDown');

      if (triedDrive && showroomDriveWarnCooldown <= 0) {
        showroomDriveWarnCooldown = 1.2;
        activeShowroomDisplay.vehicle.ringBell?.();
        if (activeShowroomDisplay.spec.category === 'bicycle') sfx.playBell();
        else vehicleAudio.playShowroomRev(activeShowroomDisplay.spec.style);
        const hp = activeShowroomDisplay.homePos;
        feelFX.popText(
          new THREE.Vector3(hp.x, 1.9, hp.z),
          '🔒 展厅试坐不能开出去！按 G 买下提车',
          'gold'
        );
      }

      activeShowroomDisplay.vehicle.update(dt, {
        isMounted: true,
        keys: STEER_ONLY_KEYS,
        colliders: [],
        ramps: [],
        bounds: world.bounds,
        catModel: catModelRef,
        getGroundHeight: () => activeShowroomDisplay.homePos.y
      });
      // 锁死展车位置与朝向在展台上
      activeShowroomDisplay.vehicle.group.position.copy(activeShowroomDisplay.homePos);
      activeShowroomDisplay.vehicle.group.rotation.y = activeShowroomDisplay.homeRotY;
      if ('speed' in activeShowroomDisplay.vehicle) activeShowroomDisplay.vehicle.speed = 0;
      if ('_speed' in activeShowroomDisplay.vehicle) activeShowroomDisplay.vehicle._speed = 0;

      steerAngle = activeShowroomDisplay.vehicle.steerAngle || 0;
      currentSpeed = 0;
      speedRatio = 0;
      actorJumping = false;

      if (statPos) {
        statPos.textContent = `X: ${activeShowroomDisplay.homePos.x.toFixed(1)} · Z: ${activeShowroomDisplay.homePos.z.toFixed(1)}`;
      }
      if (statSpeed) statSpeed.textContent = '0 km/h';
      if (statState) statState.textContent = '展厅试坐中';
    } else if (currentActiveV) {
      for (const v of allDrivableVehicles) {
        if (v !== currentActiveV && v.group.visible) {
          const vp = v.getPosition();
          v.update(dt, { isMounted: false, keys: EMPTY_KEYS, colliders: spatialGrid.query(vp.x, vp.z, 6), ramps: world.ramps || [], bounds: world.bounds, catModel: null, getGroundHeight: world.getGroundHeight });
        }
      }

      const activeVp = currentActiveV.getPosition();
      const activeVehicleColliders = spatialGrid.query(
        activeVp.x,
        activeVp.z,
        WORLD_CONFIG.spatialGrid.queryRadiusVehicle
      );
      lastColliderCandidates = activeVehicleColliders.length;
      const vState = currentActiveV.update(dt, {
        isMounted: true,
        keys: keysForSim,
        colliders: activeVehicleColliders,
        ramps: world.ramps || [],
        bounds: world.bounds,
        catModel: catModelRef,
        getGroundHeight: world.getGroundHeight
      });
      lastVehicleState = vState;
      currentSpeed = Math.abs(vState.speed || 0);
      speedRatio = vState.speedRatio ?? THREE.MathUtils.clamp(currentSpeed / 18.0, 0, 1);
      steerAngle = currentActiveV.steerAngle || 0;
      actorJumping = Boolean(vState.isJumping);

      const activeMeta = getVehicleTelemetryMeta();
      vehicleFeedback.handle(vState, {
        ...activeMeta,
        vehicle: currentActiveV,
        mountedKey,
        rawDt,
        livingRig,
      });

      if (statPos) statPos.textContent = `X: ${vState.x.toFixed(1)} · Z: ${vState.z.toFixed(1)}`;
      if (statSpeed) statSpeed.textContent = `${Math.round(currentSpeed * 3.6)} km/h`;
      if (statState) {
        const prefix = getMountedLabel();
        if (mountedKey === 'whale_plane') {
          statState.textContent = vState.isFlying
            ? `${prefix}飞行 · ${(vState.altitude || 0).toFixed(1)}m`
            : currentSpeed > 0.3
              ? `${prefix}滑行`
              : `${prefix}待机`;
        } else {
          statState.textContent = vState.isJumping
            ? `${prefix}飞跃`
            : vState.isBraking
              ? `${prefix}刹车`
              : vState.isDrifting
                ? `${prefix}漂移`
                : currentSpeed > 0.3
                  ? `${prefix}${FEATURE_FLAGS.enableDelivery ? '送餐' : '疾驰'}`
                  : `${prefix}待机`;
        }
      }
    } else {
      for (const v of allDrivableVehicles) {
        if (v.group.visible) {
          const vp = v.getPosition();
          v.update(dt, { isMounted: false, keys: EMPTY_KEYS, colliders: spatialGrid.query(vp.x, vp.z, 6), ramps: world.ramps || [], bounds: world.bounds, catModel: null, getGroundHeight: world.getGroundHeight });
        }
      }

      if (!shopUI.isOpen()) {
        controller.update(dt);
      }
      const st = controller.getState();
      currentSpeed = st.speed;
      speedRatio = THREE.MathUtils.clamp(currentSpeed / 8.6, 0, 1);
      steerAngle = THREE.MathUtils.clamp((st.turnRate || 0) * 0.14, -0.75, 0.75);
      actorJumping = Boolean(st.isJumping);
      walkGaitSync = st.gaitSync || null;

      if (st.isJumping && !wasCatJumping) {
        sfx.playJump();
        particles.emitDust(catModelRef.position, 5);
      } else if (!st.isJumping && wasCatJumping) {
        sfx.playLand();
        particles.emitDust(catModelRef.position, 6);
      }
      wasCatJumping = st.isJumping;

      if (controller.isColliding && !wasCatColliding && currentSpeed > 1.2) {
        sfx.playBump();
        feelFX.addTrauma(0.24);
        if (livingRig) livingRig.triggerReaction('bump');
      }
      wasCatColliding = controller.isColliding;

      if (st.isSprinting && !st.isJumping) {
        dustTimer += dt;
        if (dustTimer >= 0.09) {
          dustTimer = 0;
          particles.emitDust(catModelRef.position, 2);
        }
      }

      if (statPos) statPos.textContent = `X: ${st.x.toFixed(1)} · Z: ${st.z.toFixed(1)}`;
      if (statSpeed) statSpeed.textContent = `${Math.round(st.speed * 3.6)} km/h`;
      if (statState) {
        const inside = vehicleShop.isInsideShowroom(catModelRef.position);
        statState.textContent = st.isJumping
          ? '跳跃中'
          : inside
            ? '逛 4S 车行'
            : st.isSprinting
              ? '冲刺跑'
              : st.isMoving
                ? '街头漫步'
                : '广场待机';
      }
    }

    const actorPos = getActiveActorPos();
    vehicleShop.update(dt, actorPos);
    if (interactPrompt) {
      let nextPromptHtml = '';
      if (mountedKey === 'showroom' && activeShowroomDisplay) {
        const sp = activeShowroomDisplay.spec;
        const owned = economy.isOwned(sp.id);
        const canBuy = economy.balance >= sp.price;
        nextPromptHtml = owned
          ? `🪑 试坐【${sp.name}】中（不可开出展厅）· 按 <kbd>G</kbd> 直接提车开走 · 按 <kbd>E</kbd> 下车`
          : canBuy
            ? `🪑 试坐【${sp.name} · ¥${sp.price}】中（不可开出展厅）· 按 <kbd>G</kbd> 买下直接提车 · 按 <kbd>E</kbd> 下车`
            : `🪑 试坐【${sp.name} · ¥${sp.price}】中（还差 ¥${(sp.price - economy.balance).toFixed(1)}）· 按 <kbd>E</kbd> 下车`;
      } else if (!currentActiveV) {
        const nearDisplay = findNearestShowroomDisplay(catModelRef.position);
        if (nearDisplay) {
          const sp = nearDisplay.spec;
          const owned = economy.isOwned(sp.id);
          const canBuy = economy.balance >= sp.price;
          nextPromptHtml = owned
            ? `✨【${sp.name} · 已拥有】按 <kbd>E</kbd> 试坐体验 · 按 <kbd>G</kbd> 直接提车开走`
            : canBuy
              ? `🏪【${sp.name} · ¥${sp.price}】按 <kbd>E</kbd> 坐上去试坐 · 按 <kbd>G</kbd> 立即购买提车`
              : `🏪【${sp.name} · ¥${sp.price}】按 <kbd>E</kbd> 坐上去试坐体验（购车还差 ¥${(sp.price - economy.balance).toFixed(1)}）`;
        } else {
          const nearCand = findNearestVehicleCandidate(catModelRef.position);
          if (nearCand) {
            nextPromptHtml = nearCand.key === 'whale_plane'
              ? `🐳 按 <kbd>E</kbd> 登上【${nearCand.name}】（免费试飞 · Space 起飞）`
              : nearCand.isShared
                ? `按 <kbd>E</kbd> 扫码骑走【${nearCand.name}】（¥1.5/小时 · ¥4.5封顶）`
                : `按 <kbd>E</kbd> 驾驶自有座驾【${nearCand.name}】（免费骑行）`;
          }
        }
      } else if (mountedKey === 'whale_plane') {
        const alt = whalePlane.getAltitude().toFixed(1);
        nextPromptHtml = `🐳 梦幻鲸鱼飞机（高度 ${alt}m）· <kbd>Space</kbd> 起飞/爬升 · <kbd>C</kbd> 下降 · <kbd>Shift</kbd> 加速 · <kbd>E</kbd> 下机`;
      }

      const shouldShow = Boolean(nextPromptHtml);
      if (shouldShow && nextPromptHtml !== lastPromptHtml) {
        interactPrompt.innerHTML = nextPromptHtml;
        lastPromptHtml = nextPromptHtml;
      }
      if (shouldShow !== lastPromptVisible) {
        interactPrompt.classList.toggle('hidden', !shouldShow);
        lastPromptVisible = shouldShow;
      }
    }

    lastSpeedRatio = speedRatio;
    lastAirborne = actorJumping && Boolean(currentActiveV) && mountedKey !== 'showroom';
    lastIsBoosting = Boolean(lastVehicleState?.isBoosting && currentActiveV && mountedKey !== 'showroom');

    if (livingRig) {
      livingRig.update(dt, {
        speedRatio,
        steerAngle,
        isMounted: Boolean(currentActiveV),
        isJumping: actorJumping,
        camera,
        isNight: timeOfDay === 'sunset',
        gaitSync: currentActiveV ? null : walkGaitSync
      });
    }

    cityInteractions.update(dt, actorPos);
    if (customerManager) {
      customerManager.update(dt, actorPos);
    }

    let deliveryState = { stage: 'idle', target: null };
    if (deliverySystem) {
      const { mountTarget, mountOffset } = getFoodMountConfig();
      deliveryState = deliverySystem.update(dt, {
        pos: actorPos,
        y: actorPos.y,
        mountTarget,
        mountOffset
      });
    }
    ownedCar.setRoofTrayVisible(
      deliveryState.stage === 'deliver' &&
      mountedKey === 'owned' &&
      activeOwnedSpec?.category === 'car'
    );

    if (fishManager) {
      const fishRes = fishManager.update(dt, actorPos, currentActiveV ? 1.55 : 1.20);
      if (fishRes.collectedNow) {
        sfx.playFishPickup(fishRes.combo);
        if (livingRig) livingRig.triggerReaction('fish');
        if (currentActiveV && typeof currentActiveV.triggerJoy === 'function') currentActiveV.triggerJoy();
        if (fishRes.collectedPos) {
          particles.emitSparkle(fishRes.collectedPos, 16);
          const label = actorJumping ? `+${200 * fishRes.combo} 完美飞跃!` : `+${100 * fishRes.combo} 小鱼干!`;
          feelFX.popText(fishRes.collectedPos, label, 'gold');
        }
        if (statFish) statFish.textContent = `${fishRes.count} / ${fishRes.total}`;
        syncTotalScore();
        if (statCombo) {
          if (fishRes.combo > 1) {
            statCombo.textContent = `x${fishRes.combo}`;
            statCombo.classList.remove('hidden');
          } else {
            statCombo.classList.add('hidden');
          }
        }
        if (fishRes.allCollected) {
          sfx.playMissionSuccess();
          setStatus(`🎉 城市 15 条小鱼干全部收集完成！去 4S 展厅喜提保时捷 911 吧！`);
        }
      }
    }

    const ownedV = getActiveOwnedVehicle();
    minimap.update({
      actorPos,
      actorYaw: getActiveActorYaw(),
      bikePos: mountedKey === 'shared_meituan' ? null : sharedMeituanBike.getPosition(),
      scooterPos: ownedV && mountedKey !== 'owned' ? ownedV.getPosition() : null,
      isMounted: Boolean(currentActiveV),
      fishPositions: fishManager ? fishManager.getRemainingPositions() : [],
      missionTarget: deliveryState.target
    });

    if (gtaIntro.phase === 'diving') {
      gtaIntro.diveFovPulse *= Math.exp(-8 * rawDt);
    } else if (gtaIntro.diveFovPulse !== 0) {
      gtaIntro.diveFovPulse = 0;
    }

    const metaForCam = getVehicleTelemetryMeta();
    const fovSpan = !currentActiveV || mountedKey === 'showroom'
      ? 6
      : metaForCam.vehicleCategory === 'plane'
        ? 22
        : metaForCam.vehicleCategory === 'car'
          ? 19
          : metaForCam.vehicleCategory === 'scooter'
            ? 15
            : 13;
    const brakeFov = lastVehicleState?.isBraking && currentSpeed > 2 ? -2.5 * speedRatio : 0;
    const targetFov =
      BASE_FOV +
      fovSpan * Math.pow(speedRatio, 1.35) +
      brakeFov +
      fovDelta +
      gtaIntro.diveFovPulse;
    if (Math.abs(camera.fov - targetFov) > 0.05) {
      camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, 1 - Math.exp(-6 * rawDt));
      camera.updateProjectionMatrix();
    }

    if (gtaIntro.phase === 'loading') {
      // 加载期间镜头高空缓慢巡航俯瞰成都全景
      const t = performance.now() * 0.00018;
      camera.position.set(Math.sin(t) * 28, 205, 78 + Math.cos(t) * 14);
      lookTarget.set(actorPos.x, actorPos.y + 4, actorPos.z);
      camera.lookAt(lookTarget);
    } else if (gtaIntro.phase === 'diving') {
      // GTA V 经典三段式高空俯冲落地转场
      gtaIntro.elapsed += rawDt;
      const el = gtaIntro.elapsed;
      const easeOutCubic = (x) => 1 - Math.pow(1 - THREE.MathUtils.clamp(x, 0, 1), 3);
      const finalPos = desiredCamPos.copy(actorPos).add(followOffsetWalk);

      if (el < 0.65) {
        const p = easeOutCubic(el / 0.65);
        camera.position.set(
          THREE.MathUtils.lerp(gtaIntro.diveStartPos.x, actorPos.x, p),
          THREE.MathUtils.lerp(gtaIntro.diveStartPos.y, 96, p),
          THREE.MathUtils.lerp(gtaIntro.diveStartPos.z, actorPos.z + 38, p)
        );
      } else if (el < 1.30) {
        if (gtaIntro.lastStep < 1) {
          gtaIntro.lastStep = 1;
          gtaIntro.diveFovPulse = 7;
          gtaLoading.triggerDiveFlash();
          playGtaDiveThump(1);
        }
        const p = easeOutCubic((el - 0.65) / 0.65);
        camera.position.set(
          actorPos.x,
          THREE.MathUtils.lerp(96, 26, p),
          THREE.MathUtils.lerp(actorPos.z + 38, actorPos.z + 14, p)
        );
      } else if (el < 2.25) {
        if (gtaIntro.lastStep < 2) {
          gtaIntro.lastStep = 2;
          gtaIntro.diveFovPulse = 7;
          gtaLoading.triggerDiveFlash();
          playGtaDiveThump(2);
        }
        const p = easeOutCubic((el - 1.30) / 0.95);
        camera.position.set(
          THREE.MathUtils.lerp(actorPos.x, finalPos.x, p),
          THREE.MathUtils.lerp(26, finalPos.y, p),
          THREE.MathUtils.lerp(actorPos.z + 14, finalPos.z, p)
        );
      } else {
        camera.position.copy(finalPos);
        gtaIntro.phase = 'done';
        gtaIntro.diveFovPulse = 0;
        camera.fov = BASE_FOV;
        camera.updateProjectionMatrix();
        gtaLoading.revealHud();
        worldAudio.start({ muted: sfx.muted || loadingBgm.muted });
      }

      lookTarget.set(actorPos.x, actorPos.y + modelCenterY, actorPos.z);
      camera.lookAt(lookTarget);
      controls.target.copy(lookTarget);
    } else if (cameraMode === 'follow') {
      camShakeApplied.set(0, 0, 0);
      const inShowroom = mountedKey === 'showroom' || vehicleShop.isInsideShowroom(actorPos);
      let targetCamRoll = 0;
      let camFollowRate = 6.5;

      if (currentActiveV) {
        const yaw = currentActiveV.getRotationY();
        const isCar =
          (mountedKey === 'owned' && activeOwnedSpec?.category === 'car') ||
          (mountedKey === 'showroom' && activeShowroomDisplay?.spec.category === 'car');
        if (mountedKey === 'showroom') {
          // 展厅试坐使用车头斜前 3/4 展示视角（面向展厅中央），彻底避免穿出背后实墙
          const frontShowcaseOff = new THREE.Vector3(isCar ? 2.1 : 1.5, isCar ? 1.85 : 1.65, isCar ? 3.8 : 2.9);
          frontShowcaseOff.applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
          desiredCamPos.copy(actorPos).add(frontShowcaseOff);
        } else {
          const baseOff = mountedKey === 'whale_plane' ? followOffsetPlane : (isCar ? followOffsetCar : followOffsetBike);
          const backOffset = baseOff.clone();
          if (mountedKey !== 'whale_plane' && actorAltitude > 0.25) {
            backOffset.y += Math.min(1.4, actorAltitude * 0.22);
            backOffset.z += Math.min(1.8, actorAltitude * 0.25);
          }
          if (lastIsBoosting) {
            backOffset.z += 0.65;
            camFollowRate = 4.8;
          }
          backOffset.applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw + Math.PI);
          desiredCamPos.copy(actorPos).add(backOffset);

          const maxRoll = (lastVehicleState?.isDrifting || mountedKey === 'whale_plane') ? 0.06 : 0.035;
          targetCamRoll = THREE.MathUtils.clamp(-steerAngle * 0.12 * (0.3 + speedRatio * 0.7), -maxRoll, maxRoll);
        }
      } else {
        desiredCamPos.copy(actorPos).add(inShowroom ? followOffsetShowroom : followOffsetWalk);
      }
      if (inShowroom) {
        const b = VEHICLE_SHOP_CONFIG.interiorBounds;
        desiredCamPos.x = THREE.MathUtils.clamp(desiredCamPos.x, b.minX + 0.6, b.maxX - 0.6);
        desiredCamPos.z = Math.max(desiredCamPos.z, b.minZ + 0.6);
        desiredCamPos.y = Math.min(desiredCamPos.y, VEHICLE_SHOP_CONFIG.h - 0.8);
      }
      camera.position.lerp(desiredCamPos, 1 - Math.exp(-camFollowRate * rawDt));
      camera.position.add(shakeOffset);

      const lookHeight = mountedKey === 'whale_plane' ? 1.35 : (currentActiveV ? 0.95 : modelCenterY);
      lookTarget.set(actorPos.x, actorPos.y + lookHeight, actorPos.z);
      camera.lookAt(lookTarget);
      camRoll = THREE.MathUtils.lerp(camRoll, targetCamRoll, 1 - Math.exp(-7 * rawDt));
      camera.rotateZ(camRoll + shakeRoll);
      controls.target.copy(lookTarget);
    } else if (cameraMode === 'free') {
      camera.position.sub(camShakeApplied);
      lookTarget.set(actorPos.x, actorPos.y + (currentActiveV ? 0.95 : modelCenterY), actorPos.z);
      camera.position.add(lookTarget).sub(controls.target);
      controls.target.copy(lookTarget);
      controls.update();
      camera.position.add(shakeOffset);
      camShakeApplied.copy(shakeOffset);
    } else {
      camera.position.sub(camShakeApplied);
      controls.update();
      camera.position.add(shakeOffset);
      camShakeApplied.copy(shakeOffset);
    }

    if (gtaIntro.phase === 'done') {
      const meta = getVehicleTelemetryMeta();
      const inShowroom = mountedKey === 'showroom' || vehicleShop.isInsideShowroom(actorPos);
      const activeDriving = Boolean(currentActiveV && mountedKey !== 'showroom');

      worldAudio.update(rawDt, {
        speedRatio,
        altitude: actorAltitude,
        timeOfDay,
        isMounted: activeDriving,
        vehicleCategory: meta.vehicleCategory,
        isWhalePlane: mountedKey === 'whale_plane',
        inShowroom,
      });

      vehicleAudio.update(rawDt, {
        ...(lastVehicleState || {}),
        ...meta,
        isMounted: activeDriving,
        speed: currentSpeed,
        speedRatio,
        steerAngle,
      });
    }
  } else {
    controls.update();
  }

  particles.update(dt);
  renderer.render(scene, camera);
  if (perfHUD) {
    perfHUD.update(rawDt, renderer, {
      altitude: actorAltitude,
      isAerial,
      colliderCandidates: lastColliderCandidates,
      activeChunks: world.chunkManager?.activeCount ?? 0,
      totalChunks: world.chunkManager?.totalCount ?? 0,
      districtName: world.getDistrict && frameActorPos ? world.getDistrict(frameActorPos.x, frameActorPos.z).name : ''
    });
  }
}
animate();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
