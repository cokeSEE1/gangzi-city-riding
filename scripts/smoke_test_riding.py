#!/usr/bin/env python3
"""
胖胎复古大单车 + 刚子骑行姿态 7 项量化 & 视觉冒烟测试（TC-RIDE-01 ~ TC-RIDE-07）：
1. 同步校验最新 BIKE_RIG_CONFIG 的 6 项量化 IK 与防穿模净空。
2. 联合加载真实 public/models/gangzi-cat.glb（LBS 13骨实时 IK 蒙皮变形）+ 3D 胖胎复古单车几何体，
   渲染四视角人车合影 tests/smoke_riding_4views.png，供审美专家直接视觉审查！
"""
import json
import math
import os
import struct
import zlib

# 与 Bicycle.js BIKE_RIG_CONFIG 100% 同步
WHEEL_R = 0.44
TIRE_R = 0.055
REAR_Z = -0.76
FRONT_Z = 0.64
SADDLE_TOP = (0.0, 0.720, -0.240)
SEAT_CLUSTER = (0.0, 0.640, -0.220)
HEAD_TOP = (0.0, 0.720, 0.460)
STEER_PIVOT = (0.0, 0.0, 0.50)
LEFT_GRIP_LOCAL = (0.205, 0.820, -0.090)
RIGHT_GRIP_LOCAL = (-0.205, 0.820, -0.090)
CRANK_CENTER = (0.0, 0.580, -0.110)
CRANK_R = 0.085
PEDAL_X = 0.145
PEDAL_TOP_Y = 0.012
CAT_MOUNT_POS = (0.0, 0.560, 0.090)
CAT_MOUNT_ROT_X = -0.32

TORSO_W = (0.0, 0.46, 0.0)
FRONT_U_L = (0.118, -0.10, 0.225)
FRONT_U_R = (-0.118, -0.10, 0.225)
HIND_U_L = (0.132, -0.08, -0.215)
HIND_U_R = (-0.132, -0.08, -0.215)
FRONT_V1 = (0.0, -0.17, -0.005)
FRONT_V2 = (0.0, -0.154, 0.033)
HIND_V1 = (0.0, -0.19, -0.030)
HIND_V2 = (0.0, -0.154, 0.085)


def v_add(a, b): return (a[0] + b[0], a[1] + b[1], a[2] + b[2])
def v_sub(a, b): return (a[0] - b[0], a[1] - b[1], a[2] - b[2])
def v_scale(a, s): return (a[0] * s, a[1] * s, a[2] * s)
def v_dot(a, b): return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
def v_cross(a, b): return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])
def v_len(a): return math.sqrt(v_dot(a, a))
def v_norm(a):
    l = v_len(a) or 1.0
    return (a[0] / l, a[1] / l, a[2] / l)


def rot_x(p, a):
    c, s = math.cos(a), math.sin(a)
    return (p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c)


def rot_y(p, a):
    c, s = math.cos(a), math.sin(a)
    return (p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c)


def quat_from_axis_angle(ax, ang):
    ax = v_norm(ax)
    s = math.sin(ang * 0.5)
    return (ax[0] * s, ax[1] * s, ax[2] * s, math.cos(ang * 0.5))


def quat_from_unit_vectors(u, v):
    u, v = v_norm(u), v_norm(v)
    r = v_dot(u, v) + 1.0
    if r < 1e-6:
        ax = v_norm(v_cross((1.0, 0.0, 0.0), u) if abs(u[0]) < 0.9 else v_cross((0.0, 1.0, 0.0), u))
        return (ax[0], ax[1], ax[2], 0.0)
    c = v_cross(u, v)
    q = (c[0], c[1], c[2], r)
    l = math.sqrt(sum(k * k for k in q)) or 1.0
    return tuple(k / l for k in q)


def quat_inv(q): return (-q[0], -q[1], -q[2], q[3])


def quat_apply(q, v):
    qx, qy, qz, qw = q
    t = v_scale(v_cross((qx, qy, qz), v), 2.0)
    return v_add(v_add(v, v_scale(t, qw)), v_cross((qx, qy, qz), t))


def mat4_identity(): return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]


def mat4_mul(a, b):
    out = [0.0] * 16
    for col in range(4):
        for row in range(4):
            out[col * 4 + row] = (
                a[row] * b[col * 4] + a[4 + row] * b[col * 4 + 1]
                + a[8 + row] * b[col * 4 + 2] + a[12 + row] * b[col * 4 + 3]
            )
    return out


def mat4_from_tq(t, q):
    x, y, z, w = q
    x2, y2, z2 = x + x, y + y, z + z
    xx, xy, xz = x * x2, x * y2, x * z2
    yy, yz, zz = y * y2, y * z2, z * z2
    wx, wy, wz = w * x2, w * y2, w * z2
    return [
        1 - (yy + zz), xy + wz, xz - wy, 0.0,
        xy - wz, 1 - (xx + zz), yz + wx, 0.0,
        xz + wy, yz - wx, 1 - (xx + yy), 0.0,
        t[0], t[1], t[2], 1.0,
    ]


def mat4_apply_point(m, p):
    x, y, z = p
    return (m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14])


def mat4_apply_dir(m, d):
    x, y, z = d
    ox, oy, oz = m[0] * x + m[4] * y + m[8] * z, m[1] * x + m[5] * y + m[9] * z, m[2] * x + m[6] * y + m[10] * z
    l = math.sqrt(ox * ox + oy * oy + oz * oz) or 1.0
    return (ox / l, oy / l, oz / l)


def bike_to_torso_local(p_bike):
    return v_sub(rot_x(v_sub(p_bike, CAT_MOUNT_POS), -CAT_MOUNT_ROT_X), TORSO_W)


def torso_local_to_bike(p_torso):
    return v_add(rot_x(v_add(p_torso, TORSO_W), CAT_MOUNT_ROT_X), CAT_MOUNT_POS)


def solve_ik_in_torso(u_pos, v1_rest, v2_rest, pole_dir, target_bike):
    t_loc = bike_to_torso_local(target_bike)
    L1, L2 = v_len(v1_rest), v_len(v2_rest)
    d_vec = v_sub(t_loc, u_pos)
    raw_d = v_len(d_vec)
    d = max(abs(L1 - L2) + 0.005, min(L1 + L2 - 0.004, raw_d))
    dir_d = v_scale(d_vec, 1.0 / (raw_d or 1.0))
    pole_p = v_norm(v_sub(pole_dir, v_scale(dir_d, v_dot(pole_dir, dir_d))))
    cos_a = max(-1.0, min(1.0, (L1 * L1 + d * d - L2 * L2) / (2.0 * L1 * d)))
    sin_a = math.sqrt(max(0.0, 1.0 - cos_a * cos_a))
    mid = v_add(v_add(u_pos, v_scale(dir_d, L1 * cos_a)), v_scale(pole_p, L1 * sin_a))

    q_u = quat_from_unit_vectors(v1_rest, v_sub(mid, u_pos))
    q_l = quat_from_unit_vectors(v2_rest, quat_apply(quat_inv(q_u), v_sub(t_loc, mid)))
    fk_mid = v_add(u_pos, quat_apply(q_u, v1_rest))
    fk_tip = v_add(fk_mid, quat_apply(q_u, quat_apply(q_l, v2_rest)))
    fk_bike = torso_local_to_bike(fk_tip)
    return q_u, q_l, fk_bike, v_len(v_sub(fk_bike, target_bike))


def get_targets(steer_angle, crank_angle):
    gl = v_add(STEER_PIVOT, rot_y(LEFT_GRIP_LOCAL, steer_angle))
    gr = v_add(STEER_PIVOT, rot_y(RIGHT_GRIP_LOCAL, steer_angle))
    pl = v_add(CRANK_CENTER, (PEDAL_X, -math.sin(crank_angle) * CRANK_R + PEDAL_TOP_Y, math.cos(crank_angle) * CRANK_R))
    pr = v_add(CRANK_CENTER, (-PEDAL_X, math.sin(crank_angle) * CRANK_R + PEDAL_TOP_Y, -math.cos(crank_angle) * CRANK_R))
    return gl, gr, pl, pr


# ==================== 3D 渲染：单车 + LBS 刚子合影 ====================
def add_tube_tris(tris, p1, p2, r, col, seg=10):
    d = v_sub(p2, p1)
    l = v_len(d)
    if l < 1e-5:
        return
    t = v_scale(d, 1.0 / l)
    ref = (1.0, 0.0, 0.0) if abs(t[0]) < 0.8 else (0.0, 1.0, 0.0)
    u = v_norm(v_cross(t, ref))
    v = v_cross(t, u)
    ring1, ring2 = [], []
    for i in range(seg):
        a = (i / seg) * 2.0 * math.pi
        off = v_add(v_scale(u, math.cos(a) * r), v_scale(v, math.sin(a) * r))
        ring1.append((v_add(p1, off), v_norm(off)))
        ring2.append((v_add(p2, off), v_norm(off)))
    for i in range(seg):
        j = (i + 1) % seg
        a0, na = ring1[i]; a1, _ = ring1[j]
        b0, _ = ring2[i]; b1, _ = ring2[j]
        tris.append((a0, a1, b1, col, na))
        tris.append((a0, b1, b0, col, na))


def add_torus_wheel_tris(tris, center, R, r, col, seg_u=24, seg_v=10):
    cx, cy, cz = center
    for iu in range(seg_u):
        a0 = (iu / seg_u) * 2.0 * math.pi
        a1 = ((iu + 1) / seg_u) * 2.0 * math.pi
        p0 = (cx, cy + R * math.sin(a0), cz + R * math.cos(a0))
        p1 = (cx, cy + R * math.sin(a1), cz + R * math.cos(a1))
        add_tube_tris(tris, p0, p1, r, col, seg=8)


def build_bike_preview_tris():
    tris = []
    teal = (42, 157, 143)
    chrome = (218, 224, 232)
    tire = (36, 41, 51)
    leather = (168, 93, 52)
    wicker = (207, 160, 110)

    rear = (0.0, WHEEL_R, REAR_Z)
    front = (0.0, WHEEL_R, FRONT_Z)
    add_torus_wheel_tris(tris, rear, WHEEL_R - TIRE_R, TIRE_R, tire)
    add_torus_wheel_tris(tris, front, WHEEL_R - TIRE_R, TIRE_R, tire)
    # 车架
    add_tube_tris(tris, CRANK_CENTER, SEAT_CLUSTER, 0.024, teal)
    add_tube_tris(tris, SEAT_CLUSTER, HEAD_TOP, 0.023, teal)
    add_tube_tris(tris, CRANK_CENTER, (0.0, 0.58, 0.51), 0.026, teal)
    add_tube_tris(tris, HEAD_TOP, (0.0, 0.58, 0.51), 0.030, teal)
    add_tube_tris(tris, SEAT_CLUSTER, (0.0, SADDLE_TOP[1] - 0.03, SADDLE_TOP[2]), 0.017, chrome)
    for x in (-0.082, 0.082):
        add_tube_tris(tris, (x * 0.45, CRANK_CENTER[1], CRANK_CENTER[2]), (x, rear[1], rear[2]), 0.015, teal)
        add_tube_tris(tris, (x * 0.35, SEAT_CLUSTER[1], SEAT_CLUSTER[2]), (x, rear[1], rear[2]), 0.014, teal)
        add_tube_tris(tris, (x * 0.45, 0.62, 0.51), (x, front[1], front[2]), 0.016, teal)
    # 坐垫与车把
    add_tube_tris(tris, (0.0, SADDLE_TOP[1] - 0.02, SADDLE_TOP[2] - 0.14), (0.0, SADDLE_TOP[1] - 0.02, SADDLE_TOP[2] + 0.14), 0.065, leather)
    stem_top = v_add(STEER_PIVOT, (0.0, 0.84, 0.00))
    gl = v_add(STEER_PIVOT, LEFT_GRIP_LOCAL)
    gr = v_add(STEER_PIVOT, RIGHT_GRIP_LOCAL)
    add_tube_tris(tris, v_add(STEER_PIVOT, (0.0, 0.70, -0.02)), stem_top, 0.018, chrome)
    add_tube_tris(tris, stem_top, gl, 0.016, chrome)
    add_tube_tris(tris, stem_top, gr, 0.016, chrome)
    add_tube_tris(tris, v_add(gl, (-0.04, 0, 0.02)), v_add(gl, (0.04, 0, -0.02)), 0.026, leather)
    add_tube_tris(tris, v_add(gr, (0.04, 0, 0.02)), v_add(gr, (-0.04, 0, -0.02)), 0.026, leather)
    # 镂空车筐边框
    bc = v_add(STEER_PIVOT, (0.0, 0.91, 0.25))
    for dy in (-0.06, 0.0, 0.06):
        add_tube_tris(tris, (bc[0] - 0.13, bc[1] + dy, bc[2] + 0.095), (bc[0] + 0.13, bc[1] + dy, bc[2] + 0.095), 0.012, wicker)
        add_tube_tris(tris, (bc[0] - 0.13, bc[1] + dy, bc[2] - 0.095), (bc[0] + 0.13, bc[1] + dy, bc[2] - 0.095), 0.012, wicker)
        add_tube_tris(tris, (bc[0] - 0.13, bc[1] + dy, bc[2] - 0.095), (bc[0] - 0.13, bc[1] + dy, bc[2] + 0.095), 0.012, wicker)
        add_tube_tris(tris, (bc[0] + 0.13, bc[1] + dy, bc[2] - 0.095), (bc[0] + 0.13, bc[1] + dy, bc[2] + 0.095), 0.012, wicker)
    # 踏板
    _, _, pl, pr = get_targets(0.0, 0.0)
    add_tube_tris(tris, (pl[0] - 0.045, pl[1] - 0.01, pl[2]), (pl[0] + 0.045, pl[1] - 0.01, pl[2]), 0.018, tire)
    add_tube_tris(tris, (pr[0] - 0.045, pr[1] - 0.01, pr[2]), (pr[0] + 0.045, pr[1] - 0.01, pr[2]), 0.018, tire)
    return tris


def main():
    fp_l = v_norm((0.55, 0.62, 0.56))
    fp_r = v_norm((-0.55, 0.62, 0.56))
    hp_l = v_norm((0.20, 0.45, 0.87))
    hp_r = v_norm((-0.20, 0.45, 0.87))

    # TC-RIDE-01 ~ TC-RIDE-06
    gl, gr, pl, pr = get_targets(0.0, 0.0)
    q_fl_u, q_fl_l, _, e_fl = solve_ik_in_torso(FRONT_U_L, FRONT_V1, FRONT_V2, fp_l, gl)
    q_fr_u, q_fr_l, _, e_fr = solve_ik_in_torso(FRONT_U_R, FRONT_V1, FRONT_V2, fp_r, gr)
    assert max(e_fl, e_fr) < 0.06
    print(f"[PASS] TC-RIDE-01 直行前爪握把贴合: errL={e_fl:.2e}m, errR={e_fr:.2e}m (< 0.06m)")

    max_turn = 0.0
    for sa in (-0.34, 0.34):
        tgl, tgr, _, _ = get_targets(sa, 0.0)
        _, _, _, e1 = solve_ik_in_torso(FRONT_U_L, FRONT_V1, FRONT_V2, fp_l, tgl)
        _, _, _, e2 = solve_ik_in_torso(FRONT_U_R, FRONT_V1, FRONT_V2, fp_r, tgr)
        max_turn = max(max_turn, e1, e2)
    assert max_turn < 0.07
    print(f"[PASS] TC-RIDE-02 左右满舵转向跟随: max_err={max_turn:.2e}m (< 0.07m)")

    max_pedal = 0.0
    for deg in (0, 90, 180, 270):
        _, _, tpl, tpr = get_targets(0.0, math.radians(deg))
        _, _, _, e1 = solve_ik_in_torso(HIND_U_L, HIND_V1, HIND_V2, hp_l, tpl)
        _, _, _, e2 = solve_ik_in_torso(HIND_U_R, HIND_V1, HIND_V2, hp_r, tpr)
        max_pedal = max(max_pedal, e1, e2)
    assert max_pedal < 0.07
    print(f"[PASS] TC-RIDE-03 360° 全周期后爪蹬踏: max_err={max_pedal:.2e}m (< 0.07m)")

    rump_bike = torso_local_to_bike((0.0, -0.20, -0.26))
    belly_bike = torso_local_to_bike((0.0, -0.22, 0.08))
    saddle_gap = rump_bike[1] - SADDLE_TOP[1]
    t_tube = max(0.0, min(1.0, (belly_bike[2] - SEAT_CLUSTER[2]) / (HEAD_TOP[2] - SEAT_CLUSTER[2])))
    tube_top = SEAT_CLUSTER[1] + (HEAD_TOP[1] - SEAT_CLUSTER[1]) * t_tube + 0.023
    tube_gap = belly_bike[1] - tube_top
    assert saddle_gap >= -0.015 and tube_gap >= 0.0
    print(f"[PASS] TC-RIDE-04 躯干防穿模净空: 臀距坐垫={saddle_gap:+.4f}m, 肚皮距上管={tube_gap:+.4f}m")

    min_tire_gap = 1e9
    for deg in range(0, 360, 15):
        _, _, tpl, _ = get_targets(0.0, math.radians(deg))
        min_tire_gap = min(min_tire_gap, math.hypot(tpl[1] - WHEEL_R, tpl[2] - REAR_Z) - WHEEL_R)
    assert min_tire_gap > 0.0
    print(f"[PASS] TC-RIDE-05 踏板与后轮胎防穿模净空: min_YZ_gap={min_tire_gap:+.4f}m (> 0)")

    # TC-RIDE-07: 联合渲染真实 LBS 刚子 + 胖胎单车四视图（正面、3/4侧、正侧、背面）
    import smoke_test_visual as stv
    base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    glb_path = os.path.join(base_dir, "public", "models", "gangzi-cat.glb")
    data = open(glb_path, "rb").read()
    jlen, _ = struct.unpack("<II", data[12:20])
    gltf = json.loads(data[20:20 + jlen].decode("utf-8"))
    bin_data = data[20 + jlen + 8:]
    textures = [stv.decode_png_rgba(bin_data[gltf["bufferViews"][im["bufferView"]]["byteOffset"]:gltf["bufferViews"][im["bufferView"]]["byteOffset"] + gltf["bufferViews"][im["bufferView"]]["byteLength"]]) for im in gltf.get("images", [])]

    def read_acc(idx):
        acc = gltf["accessors"][idx]
        bv = gltf["bufferViews"][acc["bufferView"]]
        off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
        cnt, ct, tp = acc["count"], acc["componentType"], acc["type"]
        if tp == "VEC3": return [struct.unpack_from("<fff", bin_data, off + i * 12) for i in range(cnt)]
        if tp == "VEC2": return [struct.unpack_from("<ff", bin_data, off + i * 8) for i in range(cnt)]
        if tp == "VEC4" and ct == 5121: return [struct.unpack_from("<BBBB", bin_data, off + i * 4) for i in range(cnt)]
        if tp == "VEC4" and ct == 5126: return [struct.unpack_from("<ffff", bin_data, off + i * 16) for i in range(cnt)]
        if tp == "MAT4": return [list(struct.unpack_from("<16f", bin_data, off + i * 64)) for i in range(cnt)]
        fmt = "<H" if ct == 5123 else "<I"
        return [struct.unpack_from(fmt, bin_data, off + i * (2 if ct == 5123 else 4))[0] for i in range(cnt)]

    q_hl_u, q_hl_l, _, _ = solve_ik_in_torso(HIND_U_L, HIND_V1, HIND_V2, hp_l, pl)
    q_hr_u, q_hr_l, _, _ = solve_ik_in_torso(HIND_U_R, HIND_V1, HIND_V2, hp_r, pr)

    quat_overrides = {
        "CatRoot": (CAT_MOUNT_POS, quat_from_axis_angle((1, 0, 0), CAT_MOUNT_ROT_X)),
        "HeadGroup": (None, quat_from_axis_angle((1, 0, 0), 0.24)),
        "FrontUpperL": (None, q_fl_u), "FrontLowerL": (None, q_fl_l),
        "FrontUpperR": (None, q_fr_u), "FrontLowerR": (None, q_fr_l),
        "HindUpperL": (None, q_hl_u), "HindLowerL": (None, q_hl_l),
        "HindUpperR": (None, q_hr_u), "HindLowerR": (None, q_hr_l),
        "TailBone0": (None, quat_from_axis_angle((1, 0, 0), 1.55)),
        "TailBone1": (None, quat_from_axis_angle((1, 0, 0), 0.52)),
        "TailBone2": (None, quat_from_axis_angle((1, 0, 0), 0.12)),
        "TailBone3": (None, quat_from_axis_angle((1, 0, 0), -0.20)),
    }

    world_mats = {}
    def compute_w(n_idx, parent_m):
        node = gltf["nodes"][n_idx]
        name = node.get("name", "")
        t = tuple(node.get("translation", [0.0, 0.0, 0.0]))
        q = (0.0, 0.0, 0.0, 1.0)
        if name in quat_overrides:
            ot, oq = quat_overrides[name]
            if ot is not None: t = ot
            if oq is not None: q = oq
        wm = mat4_mul(parent_m, mat4_from_tq(t, q))
        world_mats[n_idx] = wm
        for ch in node.get("children", []):
            compute_w(ch, wm)

    compute_w(gltf["scenes"][0]["nodes"][0], mat4_identity())
    skin = gltf["skins"][0]
    ibms = read_acc(skin["inverseBindMatrices"])
    skin_mats = [mat4_mul(world_mats[j], ibms[k]) for k, j in enumerate(skin["joints"])]

    min_tail_gap = 1e9
    fender_r = WHEEL_R + 0.022
    tris = build_bike_preview_tris()
    for n_idx, node in enumerate(gltf["nodes"]):
        if "mesh" not in node: continue
        is_sk = "skin" in node
        is_torso_tail = node.get("name") == "TorsoTailSkinned"
        wm = world_mats[n_idx]
        for prim in gltf["meshes"][node["mesh"]]["primitives"]:
            rp, rn, uv, inds = read_acc(prim["attributes"]["POSITION"]), read_acc(prim["attributes"]["NORMAL"]), read_acc(prim["attributes"]["TEXCOORD_0"]), read_acc(prim["indices"])
            if is_sk:
                ja, wa = read_acc(prim["attributes"]["JOINTS_0"]), read_acc(prim["attributes"]["WEIGHTS_0"])
                pos, nrm = [], []
                for i in range(len(rp)):
                    px = py = pz = nx = ny = nz = 0.0
                    for k in range(4):
                        wk = wa[i][k]
                        if wk <= 0: continue
                        sm = skin_mats[ja[i][k]]
                        tp = mat4_apply_point(sm, rp[i]); tn = mat4_apply_dir(sm, rn[i])
                        px += wk * tp[0]; py += wk * tp[1]; pz += wk * tp[2]
                        nx += wk * tn[0]; ny += wk * tn[1]; nz += wk * tn[2]
                    nl = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
                    pos.append((px, py, pz)); nrm.append((nx / nl, ny / nl, nz / nl))
                    if is_torso_tail and uv[i][1] >= 0.56:
                        gap = math.hypot(py - WHEEL_R, pz - REAR_Z) - fender_r
                        if gap < min_tail_gap:
                            min_tail_gap = gap
            else:
                pos = [mat4_apply_point(wm, p) for p in rp]
                nrm = [mat4_apply_dir(wm, n) for n in rn]
            mat_obj = gltf["materials"][prim["material"]]
            if mat_obj.get("alphaMode") == "BLEND":
                continue
            pbr = mat_obj["pbrMetallicRoughness"]
            tex = textures[gltf["textures"][pbr["baseColorTexture"]["index"]]["source"]] if "baseColorTexture" in pbr else None
            fc = None if tex else tuple(c * 255.0 for c in pbr["baseColorFactor"][:3])
            for k in range(0, len(inds), 3):
                i0, i1, i2 = inds[k], inds[k + 1], inds[k + 2]
                if tex:
                    tw, th, tbuf = tex
                    ua = ((uv[i0][0] + uv[i1][0] + uv[i2][0]) / 3.0) % 1.0
                    va = max(0.0, min(1.0, (uv[i0][1] + uv[i1][1] + uv[i2][1]) / 3.0))
                    off = (min(th - 1, int(va * (th - 1))) * tw + min(tw - 1, int(ua * (tw - 1)))) * 4
                    col = (tbuf[off], tbuf[off + 1], tbuf[off + 2])
                else:
                    col = fc
                nv = v_norm(v_add(v_add(nrm[i0], nrm[i1]), nrm[i2]))
                tris.append((pos[i0], pos[i1], pos[i2], col, nv))

    assert min_tail_gap > 0.01, f"Tail clips rear tire/fender: min_tail_gap={min_tail_gap:+.4f}m"
    print(f"[PASS] TC-RIDE-06 尾巴与后轮/挡泥板防穿模净空: min_tail_gap={min_tail_gap:+.4f}m (> 0.01m)")

    pw, ph = 300, 300
    panels = [
        stv.render_panel(tris, pw, ph, yaw=0.0, pitch=0.14, scale=125.0, y_offset=0.82),
        stv.render_panel(tris, pw, ph, yaw=-0.65, pitch=0.14, scale=125.0, y_offset=0.82),
        stv.render_panel(tris, pw, ph, yaw=-math.pi / 2, pitch=0.08, scale=125.0, y_offset=0.82),
        stv.render_panel(tris, pw, ph, yaw=math.pi, pitch=0.16, scale=125.0, y_offset=0.82),
    ]
    fw, fh, fbuf = stv.stitch_horizontal(panels, pw, ph)
    out_img = os.path.join(base_dir, "tests", "smoke_riding_4views.png")
    with open(out_img, "wb") as f:
        f.write(stv.encode_png_rgb(fw, fh, fbuf))
    print(f"[PASS] TC-RIDE-07 人车合影四视图视觉验收渲染: {out_img}")


if __name__ == "__main__":
    main()
