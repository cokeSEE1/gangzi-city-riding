#!/usr/bin/env python3
"""
把图生 3D 导出的毛发高模（百万面 + 8K 毛发束图集）一键转成可骑行的游戏模型。

流程：
  1. 导入 GLB，剔除胡须/浮毛（按 PCA 粗细识别的细长独立面片）
  2. 体素重建成单张干净曲面（毛发面片无法直接减面），丢弃悬浮碎块，再减面到目标三角面
  3. 归一化：身高缩放到目标值、按躯干中线与前后腿中点居中、贴地
  4. 从网格实测解剖点（四肢、躯干、头颈、尾巴）生成 14 根兼容骨骼
  5. 按实测几何写蒙皮权重（四肢/头/尾/躯干）
  6. Smart UV 展开后用 Cycles 把高模的颜色与法线烘焙到低模
  7. 导出 GLB（贴图转 JPEG）

用法：
  /Applications/Blender.app/Contents/MacOS/Blender --background --python \
    scripts/blender_build_highpoly_cat.py -- \
    --input 20261208170820_b0bb9f2e.glb

四肢骨骼的静止偏移严格沿用 src/entities/Bicycle.js 里写死的 IK 骨长
（前腿 upper→lower=(0,-0.17,-0.005)、lower→爪=(0,-0.154,0.033)；
  后腿 upper→lower=(0,-0.19,-0.030)、lower→爪=(0,-0.154,0.085)），
因此不需要改动游戏代码，爪子仍能准确落到握把和踏板上。

注意：所有几何测量都在 glTF 坐标系（x 右 / y 上 / z 前）下进行，
Blender 数组坐标 (x, y, z_up) 需先转成 (x, z_up, -y)。
"""
import argparse
import math
import os
import sys
import tempfile
import time

import bpy
import numpy as np
from mathutils import Vector

LEG_REST = {
    "Front": {"v1": Vector((0.0, -0.170, -0.005)), "v2": Vector((0.0, -0.154, 0.033))},
    "Hind": {"v1": Vector((0.0, -0.190, -0.030)), "v2": Vector((0.0, -0.154, 0.085))},
}
PAW_END_Y = 0.036  # 与旧骨架一致：IK 末端（爪心）离地高度


def parse_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else []
    base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    p = argparse.ArgumentParser()
    p.add_argument("--input", default=os.path.join(base_dir, "20261208170820_b0bb9f2e.glb"))
    p.add_argument("--output", default=os.path.join(base_dir, "public", "models", "gangzi-cat.glb"))
    p.add_argument("--rotate-y", type=float, default=0.0, help="绕竖直轴旋转（度），朝向不对时用")
    p.add_argument("--target-tris", type=int, default=60000)
    p.add_argument("--target-height", type=float, default=1.08)
    p.add_argument("--voxel", type=float, default=0.008, help="体素重建精度（米，原始模型尺度）")
    p.add_argument("--smooth-iters", type=int, default=20, help="重建后抹平毛发面片凹凸的平滑迭代次数")
    p.add_argument("--smooth-factor", type=float, default=0.5)
    p.add_argument("--protrusion-thick", type=float, default=0.010, help="嘴部细长残留（胡须）判定厚度（米）")
    p.add_argument("--tex-size", type=int, default=2048, help="烘焙贴图分辨率")
    p.add_argument("--jpeg-quality", type=int, default=85)
    p.add_argument("--keep-whiskers", action="store_true")
    p.add_argument("--debug-dir", default="", help="导出调试渲染图的目录")
    return p.parse_args(argv)


def log(msg):
    print(f"[Build] {msg}", flush=True)


def clamp(v, lo=0.0, hi=1.0):
    return lo if v < lo else (hi if v > hi else v)


def smoothstep(e0, e1, x):
    if e1 == e0:
        return 0.0 if x < e0 else 1.0
    t = clamp((x - e0) / (e1 - e0))
    return t * t * (3.0 - 2.0 * t)


def to_blender_vec(gltf_xyz):
    x, y, z = gltf_xyz
    return Vector((x, -z, y))


def to_gltf_xyz(bvec):
    return (bvec.x, bvec.z, -bvec.y)


def get_coords(me):
    co = np.empty(len(me.vertices) * 3, dtype=np.float32)
    me.vertices.foreach_get("co", co)
    return co.reshape(-1, 3)


def to_gltf_array(co):
    """Blender (x, y, z_up) -> glTF (x, y_up, z_fwd)"""
    return np.stack([co[:, 0], co[:, 2], -co[:, 1]], axis=1)


def set_active(obj):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def compute_islands(me):
    nv, ne = len(me.vertices), len(me.edges)
    ev = np.empty(ne * 2, dtype=np.int32)
    me.edges.foreach_get("vertices", ev)
    ev = ev.reshape(-1, 2)
    label = np.arange(nv, dtype=np.int64)
    for _ in range(5000):
        m = np.minimum(label[ev[:, 0]], label[ev[:, 1]])
        new = label.copy()
        np.minimum.at(new, ev[:, 0], m)
        np.minimum.at(new, ev[:, 1], m)
        new = new[new]
        if np.array_equal(new, label):
            break
        label = new
    uniq, label = np.unique(label, return_inverse=True)
    order = np.argsort(label, kind="stable")
    bounds = np.searchsorted(label[order], np.arange(len(uniq) + 1))
    return [(order[bounds[c]:bounds[c + 1]]) for c in range(len(uniq))]


def delete_vertices(obj, mask):
    me = obj.data
    if not mask.any():
        return
    me.vertices.foreach_set("select", mask)
    me.edges.foreach_set("select", np.zeros(len(me.edges), dtype=bool))
    me.polygons.foreach_set("select", np.zeros(len(me.polygons), dtype=bool))
    set_active(obj)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_mode(type="VERT")
    bpy.ops.mesh.delete(type="VERT")
    bpy.ops.object.mode_set(mode="OBJECT")


# ---------------------------------------------------------------- 导入与清理
def import_model(in_path, rotate_deg):
    if not os.path.exists(in_path):
        raise FileNotFoundError(f"找不到输入模型: {in_path}")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=in_path)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not meshes:
        raise RuntimeError("导入的 GLB 中没有网格")
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if len(meshes) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = "GangziCat"
    for o in list(bpy.context.scene.objects):
        if o != obj:
            bpy.data.objects.remove(o, do_unlink=True)
    if abs(rotate_deg) > 1e-4:
        obj.rotation_euler[2] += math.radians(rotate_deg)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    co = get_coords(obj.data)
    log(f"导入完成：{len(obj.data.polygons):,} 面 / {len(co):,} 顶点，"
        f"尺寸 {(co.max(0) - co.min(0)).round(3).tolist()}")
    return obj


def remove_thin_strands(obj, max_thick=0.0025, min_len=0.025):
    """剔除胡须/浮毛：按 PCA 粗细挑出又细又长的独立面片。"""
    me = obj.data
    co = get_coords(me)
    kill = np.zeros(len(co), dtype=bool)
    islands = compute_islands(me)
    for idx in islands:
        if len(idx) < 8:
            continue
        s = co[idx]
        w = np.linalg.eigvalsh(np.cov((s - s.mean(0)).T))
        thick = math.sqrt(max(w[0] + w[1], 0.0) / 2.0)
        length = math.sqrt(max(w[2], 0.0)) * 2.0
        if thick < max_thick and length > min_len:
            kill[idx] = True
    n_kill = int(kill.sum())
    delete_vertices(obj, kill)
    log(f"细长面片清理：{len(islands):,} 个独立部件中剔除 {n_kill:,} 顶点（胡须/浮毛）")
    return n_kill


def keep_largest_island(obj):
    me = obj.data
    islands = compute_islands(me)
    if len(islands) <= 1:
        return
    biggest = max(islands, key=len)
    keep = np.zeros(len(me.vertices), dtype=bool)
    keep[biggest] = True
    drop = int((~keep).sum())
    delete_vertices(obj, ~keep)
    log(f"丢弃 {len(islands) - 1} 个悬浮碎块（{drop:,} 顶点）")


def remove_thin_protrusions(obj, max_thick=0.010):
    """剔除重建后仍粘在嘴部的细长残留（胡须）：沿法线反方向量局部厚度，只在头部前段生效。"""
    from mathutils.bvhtree import BVHTree

    me = obj.data
    co = get_coords(me)
    nv = len(co)
    nrm = np.empty(nv * 3, dtype=np.float32)
    me.vertices.foreach_get("normal", nrm)
    nrm = nrm.reshape(-1, 3)
    bvh = BVHTree.FromPolygons([Vector(c) for c in co], [tuple(p.vertices) for p in me.polygons])

    g = to_gltf_array(co)
    mn, mx = g.min(0), g.max(0)
    height = float(mx[1] - mn[1])
    zone = (g[:, 2] > mx[2] - 0.15 * height) & (g[:, 1] > mn[1] + 0.38 * height) & (g[:, 1] < mx[1] - 0.07 * height)

    thin = np.zeros(nv, dtype=bool)
    for i in np.nonzero(zone)[0]:
        n = Vector(nrm[i])
        hit = bvh.ray_cast(Vector(co[i]) - n * 0.0008, -n, max_thick * 1.5)
        if hit[0] is not None and hit[3] < max_thick:
            thin[i] = True
    if not thin.any():
        return 0
    delete_vertices(obj, thin)
    set_active(obj)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.fill_holes(sides=16)
    bpy.ops.object.mode_set(mode="OBJECT")
    log(f"嘴部细长残留清理：剔除 {int(thin.sum())} 顶点")
    return int(thin.sum())


def rebuild_clean_surface(obj, voxel, target_tris, smooth_iters=20, smooth_factor=0.5, protrusion_thick=0.010):
    t0 = time.time()
    set_active(obj)
    obj.data.remesh_voxel_size = voxel
    obj.data.remesh_voxel_adaptivity = 0.0
    bpy.ops.object.voxel_remesh()
    log(f"体素重建({voxel * 1000:.1f}mm)：{len(obj.data.polygons):,} 面，用时 {time.time() - t0:.1f}s")

    keep_largest_island(obj)

    if smooth_iters > 0:
        mod = obj.modifiers.new("FurSmooth", "SMOOTH")
        mod.factor = smooth_factor
        mod.iterations = smooth_iters
        bpy.ops.object.modifier_apply(modifier=mod.name)
        log(f"表面抹平 {smooth_iters} 次迭代（消除毛发面片凹凸，避免减面后满是尖刺）")

    if protrusion_thick > 0:
        remove_thin_protrusions(obj, protrusion_thick)

    set_active(obj)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.quads_convert_to_tris()
    bpy.ops.object.mode_set(mode="OBJECT")
    cur = len(obj.data.polygons)
    if cur > target_tris:
        mod = obj.modifiers.new("WebGLDecimate", "DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = target_tris / float(cur)
        mod.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=mod.name)
    for p in obj.data.polygons:
        p.use_smooth = True
    log(f"减面完成：{cur:,} -> {len(obj.data.polygons):,} 三角面")
    return obj


# ---------------------------------------------------------------- 实测工具
def cluster_2d(pts, cell=0.02, min_pts=150):
    """把水平面点集按连通格聚成块，返回按点数降序的下标数组列表。"""
    if len(pts) == 0:
        return []
    mn = pts.min(0)
    gx = np.floor((pts[:, 0] - mn[0]) / cell).astype(int)
    gz = np.floor((pts[:, 1] - mn[1]) / cell).astype(int)
    nx, nz = gx.max() + 1, gz.max() + 1
    grid = np.zeros((nx, nz), dtype=bool)
    grid[gx, gz] = True
    vis = np.zeros_like(grid)
    blobs = []
    for i in range(nx):
        for j in range(nz):
            if not grid[i, j] or vis[i, j]:
                continue
            stack = [(i, j)]
            vis[i, j] = True
            cells = []
            while stack:
                a, b = stack.pop()
                cells.append((a, b))
                for da, db in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    aa, bb = a + da, b + db
                    if 0 <= aa < nx and 0 <= bb < nz and grid[aa, bb] and not vis[aa, bb]:
                        vis[aa, bb] = True
                        stack.append((aa, bb))
            m = np.zeros(len(pts), dtype=bool)
            for a, b in cells:
                m |= (gx == a) & (gz == b)
            if m.sum() >= min_pts:
                blobs.append(np.nonzero(m)[0])
    return sorted(blobs, key=lambda b: -len(b))


def _blob_stats(rows):
    return {
        "c": (float(rows[:, 0].mean()), float(rows[:, 2].mean())),
        "r": float(max(rows[:, 0].max() - rows[:, 0].min(), rows[:, 2].max() - rows[:, 2].min()) / 2),
    }


def detect_paws(g, height):
    """在 glTF 坐标下找四只爪子的落点（最低 6% 高度的水平切片聚类）。"""
    low = g[g[:, 1] < g[:, 1].min() + height * 0.06]
    blobs = [low[i] for i in cluster_2d(low[:, [0, 2]])]
    paws = {}
    if len(blobs) >= 4:
        blobs = sorted(blobs[:4], key=lambda b: -b[:, 2].mean())  # z 大的是前腿
        front = sorted(blobs[:2], key=lambda b: -b[:, 0].mean())  # x 大的是左侧
        hind = sorted(blobs[2:4], key=lambda b: -b[:, 0].mean())
        for name, b in (("FrontL", front[0]), ("FrontR", front[1]),
                        ("HindL", hind[0]), ("HindR", hind[1])):
            paws[name] = _blob_stats(b)
        log(f"爪子聚类：{len(blobs)} 块 -> " + ", ".join(
            f"{k}(x={v['c'][0]:+.3f}, z={v['c'][1]:+.3f}, r={v['r']:.3f})" for k, v in paws.items()))
        return paws

    log(f"警告：爪子聚类得到 {len(blobs)} 块，退回中位数切分")
    midline = float(np.median(low[:, 0]))
    for sname, smask in (("L", low[:, 0] > midline), ("R", low[:, 0] <= midline)):
        s = low[smask]
        zmed = float(np.median(s[:, 2]))
        for fname, fmask in (("Front", s[:, 2] > zmed), ("Hind", s[:, 2] <= zmed)):
            paws[f"{fname}{sname}"] = _blob_stats(s[fmask])
    return paws


def detect_leg_tops(g, height, paws):
    """腿顶：小腿与腹底交界附近（16%~22% 高度）里离爪子最近的那一块。"""
    y0 = g[:, 1].min()
    band = g[(g[:, 1] > y0 + height * 0.16) & (g[:, 1] < y0 + height * 0.22)]
    blobs = [band[i] for i in cluster_2d(band[:, [0, 2]], min_pts=80)]
    tops = {}
    for name, paw in paws.items():
        px, pz = paw["c"]
        best = None
        for b in blobs:
            d = math.hypot(b[:, 0].mean() - px, b[:, 2].mean() - pz)
            if best is None or d < best[0]:
                best = (d, b)
        if best is not None and best[0] < 0.16:
            rows = best[1]
        else:
            rows = band[np.hypot(band[:, 0] - px, band[:, 2] - pz) < 0.14]
        tops[name] = {
            "c": (float(rows[:, 0].mean()), float(rows[:, 1].mean()), float(rows[:, 2].mean())),
            "r": float(max(rows[:, 0].max() - rows[:, 0].min(), rows[:, 2].max() - rows[:, 2].min()) / 2),
        }
    return tops


# ---------------------------------------------------------------- 归一化
def normalize_objects(objs, target_height):
    g = to_gltf_array(get_coords(objs[0].data))
    height = float(g[:, 1].max() - g[:, 1].min())
    scale = target_height / height
    band = g[(g[:, 1] > g[:, 1].min() + height * 0.45) & (g[:, 1] < g[:, 1].min() + height * 0.62)]
    midline_x = float((band[:, 0].min() + band[:, 0].max()) / 2)
    paws = detect_paws(g, height)
    front_z = (paws["FrontL"]["c"][1] + paws["FrontR"]["c"][1]) / 2
    hind_z = (paws["HindL"]["c"][1] + paws["HindR"]["c"][1]) / 2
    mid_z = (front_z + hind_z) / 2
    min_y = float(g[:, 1].min())

    for o in objs:
        set_active(o)
        o.scale = (scale, scale, scale)
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        # glTF 平移 (-mx, -min_y, -mid_z) -> Blender 平移 (-mx, +mid_z, -min_y)
        o.location = (-midline_x * scale, mid_z * scale, -min_y * scale)
        bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)

    g2 = to_gltf_array(get_coords(objs[0].data))
    log(f"归一化：缩放 {scale:.4f}，躯干中线 x={midline_x:.3f}，前后腿中点 z={mid_z:.3f}")
    log(f"归一化后 glTF 包围盒 min={g2.min(0).round(3).tolist()} max={g2.max(0).round(3).tolist()}")


# ---------------------------------------------------------------- 解剖点实测
def measure_landmarks(g):
    mn, mx = g.min(0), g.max(0)
    height = float(mx[1] - mn[1])
    band = g[(g[:, 1] > mn[1] + height * 0.45) & (g[:, 1] < mn[1] + height * 0.62)]
    midline_x = float((band[:, 0].min() + band[:, 0].max()) / 2)
    body_w = float(band[:, 0].max() - band[:, 0].min())

    paws = detect_paws(g, height)
    tops = detect_leg_tops(g, height, paws)
    legs = {}
    for name in paws:
        legs[name] = {"paw": paws[name]["c"], "r": paws[name]["r"],
                      "top": tops[name]["c"], "r_top": tops[name]["r"]}

    front_z = (legs["FrontL"]["paw"][1] + legs["FrontR"]["paw"][1]) / 2
    hind_z = (legs["HindL"]["paw"][1] + legs["HindR"]["paw"][1]) / 2
    span = front_z - hind_z
    front_top_z = (legs["FrontL"]["top"][2] + legs["FrontR"]["top"][2]) / 2
    hind_top_z = (legs["HindL"]["top"][2] + legs["HindR"]["top"][2]) / 2

    # 躯干中段：前后腿顶之间、远离四条腿的腿轴，只看中间那段身体
    keep = np.abs(g[:, 0] - midline_x) < 0.35 * body_w
    keep &= (g[:, 2] > hind_top_z + 0.02) & (g[:, 2] < front_top_z - 0.02)
    for name, leg in legs.items():
        px, pz = leg["paw"]
        tx, _, tz = leg["top"]
        ab = np.array([tx - px, tz - pz])
        lsq = float(ab @ ab)
        t = np.clip(((g[:, 0] - px) * ab[0] + (g[:, 2] - pz) * ab[1]) / max(lsq, 1e-9), 0.0, 1.0)
        dist = np.hypot(g[:, 0] - (px + t * ab[0]), g[:, 2] - (pz + t * ab[1]))
        keep &= dist > leg["r"] + 0.04
    torso = g[keep]
    belly_y = float(torso[:, 1].min())
    back_y = float(torso[:, 1].max())

    tail_ramp0 = hind_top_z - 0.12
    tail_ramp1 = tail_ramp0 - 0.10
    tail = g[g[:, 2] < tail_ramp1]
    zmax_tail, zmin_tail = float(tail[:, 2].max()), float(tail[:, 2].min())
    edges = np.linspace(zmax_tail, zmin_tail, 6)
    tail_pts = []
    for i in range(5):
        m = (tail[:, 2] <= edges[i]) & (tail[:, 2] >= edges[i + 1])
        seg = tail[m]
        tail_pts.append((float(seg[:, 0].mean()), float(seg[:, 1].mean()), float(seg[:, 2].mean())))

    head = g[(g[:, 1] > belly_y + 0.22) & (g[:, 2] > front_top_z + 0.08)]
    lm = {
        "midline_x": midline_x, "body_w": body_w, "height": height,
        "legs": legs, "front_z": front_z, "hind_z": hind_z, "span": span,
        "belly_y": belly_y, "back_y": back_y,
        "front_top_z": front_top_z, "hind_top_z": hind_top_z,
        "tail_ramp0": tail_ramp0, "tail_ramp1": tail_ramp1, "tail_pts": tail_pts,
        "head_front_z": float(head[:, 2].max()), "head_top_y": float(head[:, 1].max()),
    }
    log(f"实测：腹底 y={belly_y:.3f} 背顶 y={back_y:.3f} 躯干中线 x={midline_x:.3f}")
    log(f"实测：前腿 z={front_z:.3f}（腿顶 z={front_top_z:.3f}） 后腿 z={hind_z:.3f}（腿顶 z={hind_top_z:.3f}）")
    for n, lg in legs.items():
        log(f"  {n}: 爪(x={lg['paw'][0]:+.3f}, z={lg['paw'][1]:+.3f}) r={lg['r']:.3f} "
            f"腿顶(x={lg['top'][0]:+.3f}, y={lg['top'][1]:.3f}, z={lg['top'][2]:+.3f})")
    log(f"实测：尾巴 z {zmax_tail:.3f} -> {zmin_tail:.3f}，骨点 "
        f"{[(round(p[0], 3), round(p[1], 3), round(p[2], 3)) for p in tail_pts]}")
    log(f"实测：头前缘 z={lm['head_front_z']:.3f} 头顶 y={lm['head_top_y']:.3f}")
    return lm


# ---------------------------------------------------------------- 骨骼与权重
def build_rig(obj, lm):
    midline_x = lm["midline_x"]
    belly_y, back_y = lm["belly_y"], lm["back_y"]
    neck_y = back_y - 0.10
    neck_z = lm["front_top_z"] + 0.06
    torso_y = (belly_y + back_y) / 2

    joints = {"TorsoGroup": (midline_x, torso_y, 0.0), "HeadGroup": (midline_x, neck_y, neck_z)}
    for name, leg in lm["legs"].items():
        kind = "Front" if name.startswith("Front") else "Hind"
        v1, v2 = LEG_REST[kind]["v1"], LEG_REST[kind]["v2"]
        paw_end = Vector((leg["paw"][0], PAW_END_Y, leg["paw"][1]))
        upper = paw_end - v1 - v2
        lower = upper + v1
        joints[f"{kind}Upper{name[-1]}"] = (upper.x, upper.y, upper.z)
        joints[f"{kind}Lower{name[-1]}"] = (lower.x, lower.y, lower.z)
    for i, p in enumerate(lm["tail_pts"][:4]):
        joints[f"TailBone{i}"] = p

    parents = {
        "TorsoGroup": None, "HeadGroup": "TorsoGroup",
        "FrontUpperL": "TorsoGroup", "FrontLowerL": "FrontUpperL",
        "FrontUpperR": "TorsoGroup", "FrontLowerR": "FrontUpperR",
        "HindUpperL": "TorsoGroup", "HindLowerL": "HindUpperL",
        "HindUpperR": "TorsoGroup", "HindLowerR": "HindUpperR",
        "TailBone0": "TorsoGroup", "TailBone1": "TailBone0",
        "TailBone2": "TailBone1", "TailBone3": "TailBone2",
    }

    arm_data = bpy.data.armatures.new("CatSkeleton")
    arm_obj = bpy.data.objects.new("CatRoot", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    set_active(arm_obj)
    bpy.ops.object.mode_set(mode="EDIT")
    ebones = {}
    for name, gpos in joints.items():
        eb = arm_data.edit_bones.new(name)
        head_b = to_blender_vec(gpos)
        eb.head = head_b
        eb.tail = head_b + Vector((0.0, 0.0, 0.08))  # 竖直短桩 + roll=0 => glTF 绑定旋转为单位四元数
        eb.roll = 0.0
        eb.use_connect = False
        ebones[name] = eb
    for name, pname in parents.items():
        if pname is not None:
            ebones[name].parent = ebones[pname]
    bpy.ops.object.mode_set(mode="OBJECT")

    obj.parent = arm_obj
    mod = obj.modifiers.new(name="CatArmature", type="ARMATURE")
    mod.object = arm_obj
    vgroups = {name: obj.vertex_groups.new(name=name) for name in joints}

    leg_defs = []
    for name, leg in lm["legs"].items():
        kind = "Front" if name.startswith("Front") else "Hind"
        r = min(leg["r"], leg["r_top"])
        leg_defs.append({
            "upper": f"{kind}Upper{name[-1]}", "lower": f"{kind}Lower{name[-1]}",
            "a": (leg["paw"][0], PAW_END_Y, leg["paw"][1]), "b": leg["top"],
            "r_in": r, "r_out": r * 1.9, "lower_y": joints[f"{kind}Lower{name[-1]}"][1],
        })
    for kind in ("Front", "Hind"):
        pair = [d for d in leg_defs if d["upper"].startswith(kind)]
        if len(pair) == 2:
            gap = abs(pair[0]["a"][0] - pair[1]["a"][0])
            for d in pair:
                d["r_out"] = min(d["r_out"], gap * 0.5 * 0.95)

    t_pts = [Vector(p) for p in lm["tail_pts"]]
    seg_len = sum((t_pts[i + 1] - t_pts[i]).length for i in range(4)) / 4.0
    sigma = max(0.04, 0.6 * seg_len)
    ramp0, ramp1 = lm["tail_ramp0"], lm["tail_ramp1"]

    co = get_coords(obj.data)
    g = to_gltf_array(co)
    counts = {k: 0 for k in joints}
    for i in range(len(g)):
        gx, gy, gz = float(g[i, 0]), float(g[i, 1]), float(g[i, 2])
        p = Vector((gx, gy, gz))
        w = {}
        tail_t = smoothstep(ramp0, ramp1, gz)
        head_t = smoothstep(0.0, 0.10, (gz - neck_z) + 0.5 * (gy - neck_y))
        rest = max(0.0, 1.0 - tail_t - head_t)

        if tail_t > 0.005:
            inv = []
            for k in range(4):
                d, _ = _dist_seg(p, t_pts[k], t_pts[k + 1])
                inv.append(math.exp(-((d / sigma) ** 2)))
            s = sum(inv) or 1.0
            for k in range(4):
                wk = tail_t * inv[k] / s
                if wk > 0.004:
                    w[f"TailBone{k}"] = wk
        if head_t > 0.005:
            w["HeadGroup"] = head_t

        if rest > 0.005:
            best = None
            for d in leg_defs:
                a, b = d["a"], d["b"]
                t = clamp((gy - a[1]) / max(b[1] - a[1], 1e-5))
                ax = a[0] + t * (b[0] - a[0])
                az = a[2] + t * (b[2] - a[2])
                dist = math.hypot(gx - ax, gz - az)
                if best is None or dist < best[0]:
                    best = (dist, d)
            dist, d = best
            leg_field = 1.0 - smoothstep(d["r_in"], d["r_out"], dist)
            height_field = 1.0 - smoothstep(belly_y, belly_y + 0.17, gy)
            wl = rest * leg_field * height_field
            if wl > 0.005:
                lower_t = smoothstep(d["lower_y"] + 0.03, d["lower_y"] - 0.03, gy)
                w[d["lower"]] = wl * lower_t
                w[d["upper"]] = wl * (1.0 - lower_t)
            rest -= wl
        if rest > 0.005:
            w["TorsoGroup"] = rest

        top = sorted(w.items(), key=lambda kv: kv[1], reverse=True)[:4]
        total = sum(x for _, x in top) or 1.0
        for gname, val in top:
            vgroups[gname].add([i], val / total, "REPLACE")
            counts[gname] += 1

    log("权重完成：" + ", ".join(f"{k}={counts[k]}" for k in joints))
    return arm_obj, joints


def _dist_seg(p, a, b):
    ab = b - a
    lsq = ab.length_squared
    if lsq < 1e-10:
        return (p - a).length, 0.0
    t = clamp((p - a).dot(ab) / lsq)
    return (p - (a + ab * t)).length, t


# ---------------------------------------------------------------- UV 与烘焙
def make_material(tex_size):
    mat = bpy.data.materials.new("GangziFur")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if bsdf is None:
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        out = next((n for n in nt.nodes if n.type == "OUTPUT_MATERIAL"), None)
        if out is None:
            out = nt.nodes.new("ShaderNodeOutputMaterial")
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    base_img = bpy.data.images.new("gangzi_base", tex_size, tex_size, alpha=True)
    base_img.colorspace_settings.name = "sRGB"
    norm_img = bpy.data.images.new("gangzi_normal", tex_size, tex_size, alpha=True)
    norm_img.colorspace_settings.name = "Non-Color"

    base_node = nt.nodes.new("ShaderNodeTexImage")
    base_node.image = base_img
    norm_tex = nt.nodes.new("ShaderNodeTexImage")
    norm_tex.image = norm_img
    norm_map = nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(norm_tex.outputs["Color"], norm_map.inputs["Color"])
    nt.links.new(norm_map.outputs["Normal"], bsdf.inputs["Normal"])
    nt.links.new(base_node.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.9
    bsdf.inputs["Metallic"].default_value = 0.0
    return mat, nt, bsdf, base_node, base_img, norm_tex, norm_img


def unwrap_and_bake(low, high, tex_size):
    set_active(low)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.003)
    bpy.ops.object.mode_set(mode="OBJECT")
    log("UV 展开完成")

    mat, nt, bsdf, base_node, base_img, norm_tex, norm_img = make_material(tex_size)
    low.data.materials.clear()
    low.data.materials.append(mat)

    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 1

    def bake(kind, node, **kw):
        bpy.ops.object.select_all(action="DESELECT")
        high.select_set(True)
        low.select_set(True)
        bpy.context.view_layer.objects.active = low
        nt.nodes.active = node
        t0 = time.time()
        bpy.ops.object.bake(type=kind, use_selected_to_active=True, cage_extrusion=0.02,
                            max_ray_distance=0.06, margin=8, use_clear=True, **kw)
        log(f"烘焙 {kind} 完成，用时 {time.time() - t0:.1f}s")

    bake("DIFFUSE", base_node, pass_filter={"COLOR"})
    bake("NORMAL", norm_tex, normal_space="TANGENT")
    nt.nodes.active = base_node

    tmpdir = tempfile.mkdtemp(prefix="gangzi_bake_")
    for img, fill in ((base_img, (0.8, 0.8, 0.8)), (norm_img, (0.5, 0.5, 1.0))):
        px = np.empty(img.size[0] * img.size[1] * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        px = px.reshape(-1, 4)
        hole = px[:, 3] < 0.5
        if hole.any():
            mean = px[~hole][:, :3].mean(0) if (~hole).any() else np.array(fill)
            px[hole, :3] = mean
            px[hole, 3] = 1.0
            img.pixels.foreach_set(px.reshape(-1))
        path = os.path.join(tmpdir, f"{img.name}.png")
        img.filepath_raw = path
        img.file_format = "PNG"
        img.save()
        log(f"贴图 {img.name}: 空洞 {int(hole.sum()):,} 像素已填充 -> {path}")
    return mat


# ---------------------------------------------------------------- 导出
def export_glb(low, arm_obj, out_path, quality):
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    low.select_set(True)
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    kwargs = dict(
        filepath=out_path, export_format="GLB", use_selection=True,
        export_yup=True, export_skins=True, export_all_influences=False,
        export_normals=True, export_texcoords=True, export_materials="EXPORT",
        export_image_format="JPEG",
    )
    try:
        bpy.ops.export_scene.gltf(export_image_quality=quality, **kwargs)
    except TypeError:
        bpy.ops.export_scene.gltf(**kwargs)
    log(f"导出 {out_path}（{os.path.getsize(out_path) / 1048576:.2f} MB）")


def debug_render(obj, outdir):
    if not outdir:
        return
    os.makedirs(outdir, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "STUDIO"
    scene.display.shading.color_type = "TEXTURE"
    scene.render.resolution_x = 900
    scene.render.resolution_y = 900
    world = bpy.data.worlds.new("W")
    scene.world = world
    world.color = (0.25, 0.25, 0.28)
    cam_data = bpy.data.cameras.new("Cam")
    cam_data.type = "ORTHO"
    cam = bpy.data.objects.new("Cam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    g = to_gltf_array(get_coords(obj.data))
    mn, mx = g.min(0), g.max(0)
    c = (mn + mx) / 2
    cam_data.ortho_scale = max(mx - mn) * 1.1
    views = {
        "side": (Vector((mx[0] + 5, -c[2], c[1])), Vector((-1, 0, 0))),
        "front": (Vector((c[0], -(mx[2] + 5), c[1])), Vector((0, 1, 0))),
        "34": (Vector((c[0] + 3, -(mx[2] + 3), c[1] + 2)), Vector((-3, 3, -2))),
    }
    for name, (pos, d) in views.items():
        cam.location = pos
        cam.rotation_euler = d.normalized().to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(outdir, f"final_{name}.png")
        bpy.ops.render.render(write_still=True)
    log(f"调试渲染输出到 {outdir}")


def main():
    args = parse_args()
    t_all = time.time()
    obj = import_model(args.input, args.rotate_y)
    if not args.keep_whiskers:
        remove_thin_strands(obj)

    high = obj.copy()
    high.data = obj.data.copy()
    high.name = "GangziHighPoly"
    bpy.context.collection.objects.link(high)

    low = rebuild_clean_surface(obj, args.voxel, args.target_tris, args.smooth_iters,
                                args.smooth_factor, args.protrusion_thick)
    normalize_objects([low, high], args.target_height)

    lm = measure_landmarks(to_gltf_array(get_coords(low.data)))
    arm_obj, joints = build_rig(low, lm)
    log("关节(glTF)：" + ", ".join(f"{k}=({v[0]:+.3f},{v[1]:+.3f},{v[2]:+.3f})" for k, v in joints.items()))

    unwrap_and_bake(low, high, args.tex_size)
    debug_render(low, args.debug_dir)

    bpy.data.objects.remove(high, do_unlink=True)
    export_glb(low, arm_obj, args.output, args.jpeg_quality)
    log(f"全部完成，总用时 {time.time() - t_all:.1f}s")


if __name__ == "__main__":
    main()
