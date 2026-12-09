#!/usr/bin/env python3
"""
Blender 一键自动化导入、归一化、减面、14 骨自动蒙皮（含 HeadGroup + 13 骨 CatSkeleton）
并导出为 Three.js 可直接骑行的 public/models/gangzi-cat.glb。

用法（在 Mac 终端运行）：
  /Applications/Blender.app/Contents/MacOS/Blender --background --python \
    /Users/lanzhang/Desktop/刚子骑自行车/scripts/blender_rig_imported_cat.py -- \
    --input /Users/lanzhang/Desktop/刚子骑自行车/raw_gangzi.glb

可选参数：
  --rotate-y 180      如果图生 3D 模型朝向反了（如面向 -Z / +X / -X），可传 90 / -90 / 180 旋转校正
  --target-tris 32000 目标三角面数上限（默认 32000，兼顾 4K 贴图细节与 WebGL 60fps）
  --target-height 1.08 目标站立总高度（米，默认 1.08 与现有单车 100% 匹配）
  --tex-format JPEG   导出贴图格式：JPEG（体积最小 3~6MB）或 AUTO（保留原格式）
"""
import argparse
import math
import os
import sys

import bpy
from mathutils import Vector, Matrix


def parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1:]
    else:
        argv = []
    p = argparse.ArgumentParser()
    base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    p.add_argument("--input", default=os.path.join(base_dir, "raw_gangzi.glb"))
    p.add_argument("--output", default=os.path.join(base_dir, "public", "models", "gangzi-cat.glb"))
    p.add_argument("--rotate-y", type=float, default=0.0, help="绕竖直轴旋转角度（度）校正朝向")
    p.add_argument("--target-tris", type=int, default=32000)
    p.add_argument("--target-height", type=float, default=1.08)
    p.add_argument("--tex-format", choices=["JPEG", "AUTO"], default="JPEG")
    return p.parse_args(argv)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def clamp(v, lo=0.0, hi=1.0):
    return lo if v < lo else (hi if v > hi else v)


def smoothstep(e0, e1, x):
    if e1 == e0:
        return 0.0 if x < e0 else 1.0
    t = clamp((x - e0) / (e1 - e0))
    return t * t * (3.0 - 2.0 * t)


def dist_point_to_segment(p, a, b):
    ab = b - a
    len_sq = ab.length_squared
    if len_sq < 1e-10:
        return (p - a).length, 0.0
    t = clamp((p - a).dot(ab) / len_sq, 0.0, 1.0)
    proj = a + ab * t
    return (p - proj).length, t


def to_blender_vec(gltf_xyz):
    """glTF/Three.js (x, y_up, z_fwd) -> Blender (x, -z_fwd, y_up)"""
    x, y, z = gltf_xyz
    return Vector((x, -z, y))


def to_gltf_xyz(bvec):
    """Blender (x, y, z_up) -> glTF/Three.js (x, z_up, -y)"""
    return (bvec.x, bvec.z, -bvec.y)


def import_and_normalize_mesh(in_path, rotate_deg, target_height, target_tris):
    if not os.path.exists(in_path):
        raise FileNotFoundError(f"找不到输入模型: {in_path}\n请把图生 3D 导出的 .glb 放到该路径后重试。")

    bpy.ops.import_scene.gltf(filepath=in_path)
    meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
    if not meshes:
        raise RuntimeError("导入的 GLB 中未找到任何 Mesh 网格！")

    # 移除原始空骨架/灯光，仅保留角色网格并合并为单一对象
    bpy.ops.object.select_all(action="DESELECT")
    for obj in meshes:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if len(meshes) > 1:
        bpy.ops.object.join()

    cat_obj = bpy.context.view_layer.objects.active
    cat_obj.name = "GangziHighResMesh"

    # 清理其他非网格对象
    for obj in list(bpy.context.scene.objects):
        if obj != cat_obj:
            bpy.data.objects.remove(obj, do_unlink=True)

    # 先按用户指定角度绕 Blender Z 轴（即 glTF Y 轴）旋转
    if abs(rotate_deg) > 1e-4:
        cat_obj.rotation_euler[2] += math.radians(rotate_deg)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)

    # 计算世界包围盒
    def get_bounds(obj):
        pts = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
        xs = [p.x for p in pts]
        ys = [p.y for p in pts]
        zs = [p.z for p in pts]
        return min(xs), max(xs), min(ys), max(ys), min(zs), max(zs)

    min_x, max_x, min_y, max_y, min_z, max_z = get_bounds(cat_obj)
    dx, dy, dz = max_x - min_x, max_y - min_y, max_z - min_z

    # 若 X 轴跨度明显大于 Y 轴跨度，说明猫侧面朝前，自动旋转 90° 让身体沿前后轴（Blender Y / glTF Z）
    if dx > dy * 1.18 and abs(rotate_deg) < 1e-4:
        print(f"[AutoOrient] 检测到横向跨度 dx={dx:.3f} > dy={dy:.3f}，自动绕竖直轴旋转 90° 对齐前后轴")
        cat_obj.rotation_euler[2] += math.pi / 2.0
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
        min_x, max_x, min_y, max_y, min_z, max_z = get_bounds(cat_obj)
        dx, dy, dz = max_x - min_x, max_y - min_y, max_z - min_z

    # 统一缩放至 target_height（默认 1.08m，与现有单车和场景 100% 匹配），居中 X/Y，落地 Z=0
    scale = target_height / max(dz, 1e-5)
    cat_obj.scale = (scale, scale, scale)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

    min_x, max_x, min_y, max_y, min_z, max_z = get_bounds(cat_obj)
    cx = 0.5 * (min_x + max_x)
    cy = 0.5 * (min_y + max_y)
    cat_obj.location = (-cx, -cy, -min_z)
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)

    # 统计面数并按需保 UV 减面
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.quads_convert_to_tris()
    bpy.ops.object.mode_set(mode="OBJECT")

    cur_tris = len(cat_obj.data.polygons)
    print(f"[Normalize] 归一化后尺寸: W={max_x-min_x:.3f}m, L={max_y-min_y:.3f}m, H={max_z-min_z:.3f}m, tris={cur_tris:,}")

    if cur_tris > int(target_tris * 1.15):
        ratio = target_tris / float(cur_tris)
        mod = cat_obj.modifiers.new(name="WebGLDecimate", type="DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = max(0.08, min(1.0, ratio))
        mod.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=mod.name)
        print(f"[Decimate] 已减面至 {len(cat_obj.data.polygons):,} 三角面（完整保留原 UV 与贴图）")

    # 开启平滑着色
    for poly in cat_obj.data.polygons:
        poly.use_smooth = True

    return cat_obj


def build_compatible_14bone_armature_and_weights(cat_obj):
    """
    创建与 CatController.js / Bicycle.js 100% 命名与坐标对齐的骨骼系统：
      TorsoGroup
       ├── HeadGroup
       ├── FrontUpperL -> FrontLowerL
       ├── FrontUpperR -> FrontLowerR
       ├── HindUpperL  -> HindLowerL
       ├── HindUpperR  -> HindLowerR
       └── TailBone0 -> TailBone1 -> TailBone2 -> TailBone3
    所有骨骼使用竖直 +Z 短桩且 roll=0，确保 glTF 2.0 导出后绑定旋转严格为单位四元数 (0,0,0,1)！
    """
    # 与现有 body_builder.py / Bicycle.js 一致的 glTF 绑定坐标 (x, y_up, z_fwd)
    gltf_joints = {
        "TorsoGroup":  (0.0,    0.46,  0.00),
        "HeadGroup":   (0.0,    0.77,  0.34),
        "FrontUpperL": (0.118,  0.36,  0.225),
        "FrontLowerL": (0.118,  0.19,  0.220),
        "FrontUpperR": (-0.118, 0.36,  0.225),
        "FrontLowerR": (-0.118, 0.19,  0.220),
        "HindUpperL":  (0.132,  0.38, -0.215),
        "HindLowerL":  (0.132,  0.19, -0.245),
        "HindUpperR":  (-0.132, 0.38, -0.215),
        "HindLowerR":  (-0.132, 0.19, -0.245),
        "TailBone0":   (0.0,    0.45, -0.38),
        "TailBone1":   (0.0,    0.36, -0.52),
        "TailBone2":   (0.0,    0.32, -0.66),
        "TailBone3":   (0.0,    0.37, -0.80),
    }

    parents = {
        "TorsoGroup":  None,
        "HeadGroup":   "TorsoGroup",
        "FrontUpperL": "TorsoGroup",
        "FrontLowerL": "FrontUpperL",
        "FrontUpperR": "TorsoGroup",
        "FrontLowerR": "FrontUpperR",
        "HindUpperL":  "TorsoGroup",
        "HindLowerL":  "HindUpperL",
        "HindUpperR":  "TorsoGroup",
        "HindLowerR":  "HindUpperR",
        "TailBone0":   "TorsoGroup",
        "TailBone1":   "TailBone0",
        "TailBone2":   "TailBone1",
        "TailBone3":   "TailBone2",
    }

    arm_data = bpy.data.armatures.new("CatSkeleton")
    arm_obj = bpy.data.objects.new("CatRoot", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    arm_obj.select_set(True)

    bpy.ops.object.mode_set(mode="EDIT")
    ebones = {}
    for name, gpos in gltf_joints.items():
        eb = arm_data.edit_bones.new(name)
        head_b = to_blender_vec(gpos)
        eb.head = head_b
        eb.tail = head_b + Vector((0.0, 0.0, 0.08))
        eb.roll = 0.0
        eb.use_connect = False
        ebones[name] = eb

    for name, pname in parents.items():
        if pname is not None:
            ebones[name].parent = ebones[pname]

    bpy.ops.object.mode_set(mode="OBJECT")

    # 绑定网格到骨架（添加 Armature 修改器并由程序分配零失败平滑解剖权重）
    cat_obj.parent = arm_obj
    arm_mod = cat_obj.modifiers.new(name="CatArmature", type="ARMATURE")
    arm_mod.object = arm_obj

    vgroups = {name: cat_obj.vertex_groups.new(name=name) for name in gltf_joints.keys()}

    # 预构建 glTF 空间骨骼胶囊线段用于精确平滑权重分配
    fl_u, fl_l, fl_p = Vector((0.118, 0.36, 0.225)), Vector((0.118, 0.19, 0.220)), Vector((0.118, 0.02, 0.255))
    fr_u, fr_l, fr_p = Vector((-0.118, 0.36, 0.225)), Vector((-0.118, 0.19, 0.220)), Vector((-0.118, 0.02, 0.255))
    hl_u, hl_l, hl_p = Vector((0.132, 0.38, -0.215)), Vector((0.132, 0.19, -0.245)), Vector((0.132, 0.02, -0.165))
    hr_u, hr_l, hr_p = Vector((-0.132, 0.38, -0.215)), Vector((-0.132, 0.19, -0.245)), Vector((-0.132, 0.02, -0.165))

    t0, t1, t2, t3, t4 = (
        Vector((0.0, 0.45, -0.38)),
        Vector((0.0, 0.36, -0.52)),
        Vector((0.0, 0.32, -0.66)),
        Vector((0.0, 0.37, -0.80)),
        Vector((0.0, 0.44, -0.94)),
    )

    for v in cat_obj.data.vertices:
        gx, gy, gz = to_gltf_xyz(v.co)
        p = Vector((gx, gy, gz))
        weights = {}

        # 1) 头部权重（颈部以上平滑过渡到 HeadGroup）
        head_t = smoothstep(0.60, 0.72, gy + (gz - 0.20) * 0.35)
        if head_t > 0.01 and gz > 0.02:
            weights["HeadGroup"] = head_t
            weights["TorsoGroup"] = max(0.0, 1.0 - head_t)
        # 2) 尾巴 4 节权重（臀后 z < -0.34）
        elif gz < -0.34 and abs(gx) < 0.18:
            tail_t = smoothstep(-0.34, -0.44, gz)
            if tail_t > 0.01:
                d0, _ = dist_point_to_segment(p, t0, t1)
                d1, _ = dist_point_to_segment(p, t1, t2)
                d2, _ = dist_point_to_segment(p, t2, t3)
                d3, _ = dist_point_to_segment(p, t3, t4)
                inv = [math.exp(-((d / 0.095) ** 2)) for d in (d0, d1, d2, d3)]
                s_inv = sum(inv) or 1.0
                weights["TorsoGroup"] = 1.0 - tail_t
                weights["TailBone0"] = tail_t * inv[0] / s_inv
                weights["TailBone1"] = tail_t * inv[1] / s_inv
                weights["TailBone2"] = tail_t * inv[2] / s_inv
                weights["TailBone3"] = tail_t * inv[3] / s_inv
            else:
                weights["TorsoGroup"] = 1.0
        # 3) 四肢双关节权重（y < 0.44 区域按距离分配至最近腿骨 + 躯干过渡）
        elif gy < 0.44:
            legs = [
                ("FrontUpperL", "FrontLowerL", fl_u, fl_l, fl_p),
                ("FrontUpperR", "FrontLowerR", fr_u, fr_l, fr_p),
                ("HindUpperL",  "HindLowerL",  hl_u, hl_l, hl_p),
                ("HindUpperR",  "HindLowerR",  hr_u, hr_l, hr_p),
            ]
            best = None
            for u_name, l_name, pu, pl, pp in legs:
                du, tu = dist_point_to_segment(p, pu, pl)
                dl, tl = dist_point_to_segment(p, pl, pp)
                dmin = min(du, dl)
                if best is None or dmin < best[0]:
                    best = (dmin, u_name, l_name, du, dl)

            dmin, u_name, l_name, du, dl = best
            if dmin < 0.165:
                leg_blend = 1.0 - smoothstep(0.26, 0.43, gy)
                lower_t = smoothstep(0.24, 0.14, gy)
                w_torso = 1.0 - leg_blend
                w_lower = leg_blend * lower_t
                w_upper = leg_blend * (1.0 - lower_t)
                if w_torso > 0.005:
                    weights["TorsoGroup"] = w_torso
                if w_upper > 0.005:
                    weights[u_name] = w_upper
                if w_lower > 0.005:
                    weights[l_name] = w_lower
            else:
                weights["TorsoGroup"] = 1.0
        else:
            weights["TorsoGroup"] = 1.0

        # 归一化并写入前 4 个最大权重（严格符合 glTF 2.0 VEC4 蒙皮规范）
        top4 = sorted(weights.items(), key=lambda kv: kv[1], reverse=True)[:4]
        total = sum(w for _, w in top4) or 1.0
        for gname, w in top4:
            vgroups[gname].add([v.index], w / total, "REPLACE")

    print("[Rig] 已成功绑定 14 节兼容骨骼（TorsoGroup + HeadGroup + 4上腿 + 4下腿 + 4尾骨）并完成权重归一化")
    return arm_obj


def export_glb(out_path, tex_format):
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    export_kwargs = dict(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_skins=True,
        export_all_influences=False,
        export_normals=True,
        export_texcoords=True,
        export_materials="EXPORT",
        export_image_format=tex_format,
    )
    # 兼容 Blender 3.6 / 4.x 不同参数签名
    try:
        bpy.ops.export_scene.gltf(**export_kwargs)
    except TypeError:
        export_kwargs.pop("export_image_format", None)
        bpy.ops.export_scene.gltf(**export_kwargs)

    size = os.path.getsize(out_path)
    print(f"[Export] 成功导出 {out_path} ({size / (1024 * 1024):.2f} MB)")


def main():
    args = parse_args()
    clear_scene()
    cat_obj = import_and_normalize_mesh(args.input, args.rotate_y, args.target_height, args.target_tris)
    build_compatible_14bone_armature_and_weights(cat_obj)
    export_glb(args.output, args.tex_format)
    print("[Done] 全部完成！回到浏览器按 Cmd + Shift + R 刷新即可看到高精版刚子骑自行车！")


if __name__ == "__main__":
    main()
