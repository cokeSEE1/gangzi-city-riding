# 刚子城市骑行 3D

基于 **Three.js + Vite** 的浏览器 3D 小游戏：一只根据实拍照片定制的加白狸花小猫「刚子」，骑着复古单车穿行在一座 200×200 的阳光城市里，收集鱼干、接外卖配送、解锁新座驾。

## 玩法

- **探索**：城市地图里散落鱼干（共 15 个），靠近即收集并计分，连续收集有 Combo 加成
- **座驾**：广场上的复古单车按 `E` 骑上出发；城市中还有台铃电动踏板车、小米 SU7 外卖车、梦幻鲸鱼飞机可交互
- **配送**：接单后按小地图指引把外卖送到对应顾客处
- **昼夜**：一键在白天 / 黄昏之间切换
- **镜头**：`1`–`5` 切换自由环绕、3/4 侧前、正侧、正背、第三人称跟随

## 键盘操作

| 按键 | 功能 |
|---|---|
| `W` `A` `S` `D` / 方向键 | 移动 / 骑行 |
| `Shift` | 冲刺 / 漂移 |
| `Space` | 跳跃（飞行时爬升） |
| `E` | 上 / 下车（上下机） |
| `F` | 车铃 / 喇叭 |
| `Q` | 喵喵叫 |
| `T` | 白天 / 黄昏切换 |
| `C` | 飞行时下降 |
| `1`–`5` | 切换镜头 |

右下角按钮可切换第三人称 / 自由视角、开关音效、重置位置。

## 快速启动

```bash
npm install
npm run dev
```

默认地址 `http://localhost:5173`（端口被占用时可 `npm run dev -- --port 5174`）。

## 项目结构

```text
├── index.html                    # 页面骨架与 HUD 浮层
├── public/models/
│   ├── gangzi-cat.glb            # 刚子 14 骨蒙皮模型（内嵌贴图）
│   ├── whale-plane.glb           # 鲸鱼飞机
│   └── su7/                      # 小米 SU7（gltf + bin + 贴图 + HDR 环境光）
├── scripts/
│   ├── blender_build_highpoly_cat.py   # Blender 中从零构建高精刚子并导出 glb
│   ├── blender_rig_imported_cat.py     # 为图生 3D 模型绑定骨骼并导出骑行姿态
│   ├── smoke_test_visual.py            # 模型四视图冒烟截图
│   └── smoke_test_riding.py            # 骑行四视角冒烟截图
├── tests/                        # 冒烟测试截图
└── src/
    ├── main.js                   # 场景入口：加载、摄像机、HUD、按键
    ├── scene/
    │   ├── createWorld.js        # 城市地形：道路、建筑、绿化、光照
    │   ├── BrandStores.js        # 街边品牌店
    │   └── VehicleShopBuilding.js# 座驾商店与码头
    ├── entities/                 # Bicycle / TailgScooter / DeliveryCar / WhalePlane / FoodProps
    ├── controller/CatController.js   # 移动、转向、跳跃与步态
    └── systems/                  # 骨骼生命感、鱼干、配送、经济、小地图、音效、粒子、特效
```

## 模型再生成

`.glb` 模型由 Blender 脚本生成，需要本机安装 Blender（`bpy`）：

```bash
blender --background --python scripts/blender_build_highpoly_cat.py
```

若从图生 3D 的原始模型出发，用 `blender_rig_imported_cat.py --input <raw.glb>` 绑定骨骼后导出到 `public/models/gangzi-cat.glb`。原始大模型与中间产物不入库（见 `.gitignore`）。
