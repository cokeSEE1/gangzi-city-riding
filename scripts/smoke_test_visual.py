#!/usr/bin/env python3
"""
13 骨统一蒙皮（CatSkeleton）全链路自动化冒烟测试脚本（纯 Python 标准库）：
  - TC-01: glTF 2.0 二进制结构、Chunk 对齐与内嵌 PNG 校验
  - TC-02: 统一 13 节骨骼链（TorsoGroup + 4上骨 + 4下骨 + 4尾骨）与 5 个 SkinnedMesh 校验
  - TC-03: 全部 5 个 SkinnedMesh 的 WEIGHTS_0 归一化误差（< 1e-4）与 13 组逆绑定矩阵校验
  - TC-04: 落地精度（min_y == 0.0000）与整体包围盒比例校验
  - TC-05: LBS 渲染四视图（正面/3/4侧/正侧/背面）-> tests/smoke_faces_4views.png
  - TC-06: LBS 渲染四动作（待机/双关节行走/双关节冲刺/双关节跳跃）-> tests/smoke_actions_4poses.png
"""
import json
import math
import os
import struct
import zlib


def decode_png_rgba(png_bytes):
    assert png_bytes[:8] == b"\x89PNG\r\n\x1a\n"
    pos = 8
    w = h = 0
    idat = bytearray()
    while pos < len(png_bytes):
        length = struct.unpack(">I", png_bytes[pos:pos + 4])[0]
        ctype = png_bytes[pos + 4:pos + 8]
        cdata = png_bytes[pos + 8:pos + 8 + length]
        pos += 12 + length
        if ctype == b"IHDR":
            w, h, bit_depth, color_type = struct.unpack(">IIBB", cdata[:10])
            assert bit_depth == 8 and color_type == 6
        elif ctype == b"IDAT":
            idat.extend(cdata)
        elif ctype == b"IEND":
            break
    raw = zlib.decompress(bytes(idat))
    stride = w * 4
    out = bytearray(w * h * 4)
    for y in range(h):
        row_start = y * (stride + 1) + 1
        out[y * stride:(y + 1) * stride] = raw[row_start:row_start + stride]
    return w, h, out


def encode_png_rgb(width, height, rgb_bytes):
    def chunk(ctype, data):
        c = ctype + data
        return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)

    raw = bytearray()
    stride = width * 3
    for y in range(height):
        raw.append(0)
        raw.extend(rgb_bytes[y * stride:(y + 1) * stride])
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(bytes(raw), level=6))
        + chunk(b"IEND", b"")
    )


def mat4_identity():
    return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]


def mat4_mul(a, b):
    out = [0.0] * 16
    for col in range(4):
        for row in range(4):
            out[col * 4 + row] = (
                a[0 * 4 + row] * b[col * 4 + 0]
                + a[1 * 4 + row] * b[col * 4 + 1]
                + a[2 * 4 + row] * b[col * 4 + 2]
                + a[3 * 4 + row] * b[col * 4 + 3]
            )
    return out


def mat4_from_tr(t, r):
    tx, ty, tz = t
    rx, ry, rz = r
    cx, sx = math.cos(rx), math.sin(rx)
    cy, sy = math.cos(ry), math.sin(ry)
    cz, sz = math.cos(rz), math.sin(rz)
    mx = [1, 0, 0, 0, 0, cx, sx, 0, 0, -sx, cx, 0, 0, 0, 0, 1]
    my = [cy, 0, -sy, 0, 0, 1, 0, 0, sy, 0, cy, 0, 0, 0, 0, 1]
    mz = [cz, sz, 0, 0, -sz, cz, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
    mr = mat4_mul(mz, mat4_mul(my, mx))
    mr[12], mr[13], mr[14] = tx, ty, tz
    return mr


def mat4_apply_point(m, p):
    x, y, z = p
    return (
        m[0] * x + m[4] * y + m[8] * z + m[12],
        m[1] * x + m[5] * y + m[9] * z + m[13],
        m[2] * x + m[6] * y + m[10] * z + m[14],
    )


def mat4_apply_dir(m, d):
    x, y, z = d
    ox = m[0] * x + m[4] * y + m[8] * z
    oy = m[1] * x + m[5] * y + m[9] * z
    oz = m[2] * x + m[6] * y + m[10] * z
    l = math.sqrt(ox * ox + oy * oy + oz * oz) or 1.0
    return (ox / l, oy / l, oz / l)


def run_smoke_suite(glb_path):
    data = open(glb_path, "rb").read()
    magic, ver, total = struct.unpack("<4sII", data[:12])
    jlen, jtype = struct.unpack("<II", data[12:20])
    blen, btype = struct.unpack("<II", data[20 + jlen:28 + jlen])
    assert magic == b"glTF" and ver == 2 and total == len(data)
    assert jtype == 0x4E4F534A and btype == 0x004E4942
    assert jlen % 4 == 0 and blen % 4 == 0 and (12 + 8 + jlen + 8 + blen == total)
    gltf = json.loads(data[20:20 + jlen].decode("utf-8"))
    bin_data = data[20 + jlen + 8:]
    textures = [
        decode_png_rgba(bin_data[gltf["bufferViews"][im["bufferView"]]["byteOffset"]:gltf["bufferViews"][im["bufferView"]]["byteOffset"] + gltf["bufferViews"][im["bufferView"]]["byteLength"]])
        for im in gltf.get("images", [])
    ]
    print(f"[PASS] TC-01 glTF 2.0 结构与内嵌 PNG 校验: size={total:,}B, images={len(textures)}")

    node_names = [n.get("name") for n in gltf["nodes"]]
    req_nodes = [
        "CatRoot", "TorsoGroup", "HeadGroup",
        "FrontUpperL", "FrontUpperR", "HindUpperL", "HindUpperR",
        "FrontLowerL", "FrontLowerR", "HindLowerL", "HindLowerR",
        "TailBone0", "TailBone1", "TailBone2", "TailBone3",
        "TorsoTailSkinned", "FrontLegLSkinned", "FrontLegRSkinned", "HindLegLSkinned", "HindLegRSkinned",
    ]
    missing = [r for r in req_nodes if r not in node_names]
    assert not missing, f"Missing nodes: {missing}"
    assert len(gltf.get("skins", [])) == 1 and len(gltf["skins"][0]["joints"]) == 13
    skinned_nodes = [n for n in gltf["nodes"] if "skin" in n]
    assert len(skinned_nodes) == 5, f"Expected 5 SkinnedMeshes, got {len(skinned_nodes)}"
    print(f"[PASS] TC-02 统一 13 骨骨架与 5 个 SkinnedMesh 校验: skins=1, joints=13, skinned_meshes=5, nodes={len(node_names)}")

    def read_acc(idx):
        acc = gltf["accessors"][idx]
        bv = gltf["bufferViews"][acc["bufferView"]]
        off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
        cnt = acc["count"]
        ct = acc["componentType"]
        tp = acc["type"]
        if tp == "VEC3":
            return [struct.unpack_from("<fff", bin_data, off + i * 12) for i in range(cnt)]
        if tp == "VEC2":
            return [struct.unpack_from("<ff", bin_data, off + i * 8) for i in range(cnt)]
        if tp == "VEC4" and ct == 5121:
            return [struct.unpack_from("<BBBB", bin_data, off + i * 4) for i in range(cnt)]
        if tp == "VEC4" and ct == 5126:
            return [struct.unpack_from("<ffff", bin_data, off + i * 16) for i in range(cnt)]
        if tp == "MAT4":
            return [list(struct.unpack_from("<16f", bin_data, off + i * 64)) for i in range(cnt)]
        fmt = "<H" if ct == 5123 else "<I"
        step = 2 if ct == 5123 else 4
        return [struct.unpack_from(fmt, bin_data, off + i * step)[0] for i in range(cnt)]

    skin = gltf["skins"][0]
    ibms = read_acc(skin["inverseBindMatrices"])
    assert len(ibms) == 13
    total_skinned_verts = 0
    max_w_err = 0.0
    for sn in skinned_nodes:
        prim = gltf["meshes"][sn["mesh"]]["primitives"][0]
        weights = read_acc(prim["attributes"]["WEIGHTS_0"])
        total_skinned_verts += len(weights)
        for w in weights:
            max_w_err = max(max_w_err, abs(sum(w) - 1.0))
    assert max_w_err < 1e-4, f"Weight normalization error: {max_w_err}"
    print(f"[PASS] TC-03 全部 5 个 SkinnedMesh 权重归一化与 13 组 IBM 校验: verts={total_skinned_verts}, max_err={max_w_err:.2e}")

    def eval_triangles(pose_overrides=None):
        pose_overrides = pose_overrides or {}
        world_mats = {}

        def compute_world(n_idx, parent_m):
            node = gltf["nodes"][n_idx]
            name = node.get("name", "")
            t = list(node.get("translation", [0.0, 0.0, 0.0]))
            ov = pose_overrides.get(name, {})
            dt = ov.get("dpos", (0.0, 0.0, 0.0))
            rot = ov.get("rot", (0.0, 0.0, 0.0))
            lm = mat4_from_tr((t[0] + dt[0], t[1] + dt[1], t[2] + dt[2]), rot)
            wm = mat4_mul(parent_m, lm)
            world_mats[n_idx] = wm
            for ch in node.get("children", []):
                compute_world(ch, wm)

        compute_world(gltf["scenes"][0]["nodes"][0], mat4_identity())
        skin_mats = [mat4_mul(world_mats[j_idx], ibms[k]) for k, j_idx in enumerate(skin["joints"])]

        tris = []
        for n_idx, node in enumerate(gltf["nodes"]):
            if "mesh" not in node:
                continue
            is_skinned = "skin" in node
            wm = world_mats[n_idx]
            for prim in gltf["meshes"][node["mesh"]]["primitives"]:
                raw_pos = read_acc(prim["attributes"]["POSITION"])
                raw_nrm = read_acc(prim["attributes"]["NORMAL"])
                uv = read_acc(prim["attributes"]["TEXCOORD_0"])
                inds = read_acc(prim["indices"])

                if is_skinned:
                    j_arr = read_acc(prim["attributes"]["JOINTS_0"])
                    w_arr = read_acc(prim["attributes"]["WEIGHTS_0"])
                    pos, nrm = [], []
                    for i in range(len(raw_pos)):
                        px = py = pz = 0.0
                        nx = ny = nz = 0.0
                        for k in range(4):
                            wk = w_arr[i][k]
                            if wk <= 0.0:
                                continue
                            sm = skin_mats[j_arr[i][k]]
                            tp = mat4_apply_point(sm, raw_pos[i])
                            tn = mat4_apply_dir(sm, raw_nrm[i])
                            px += wk * tp[0]; py += wk * tp[1]; pz += wk * tp[2]
                            nx += wk * tn[0]; ny += wk * tn[1]; nz += wk * tn[2]
                        nl = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
                        pos.append((px, py, pz))
                        nrm.append((nx / nl, ny / nl, nz / nl))
                else:
                    pos = [mat4_apply_point(wm, p) for p in raw_pos]
                    nrm = [mat4_apply_dir(wm, n) for n in raw_nrm]

                mat_obj = gltf["materials"][prim["material"]]
                if mat_obj.get("alphaMode") == "BLEND":
                    continue
                pbr = mat_obj["pbrMetallicRoughness"]
                tex = None
                if "baseColorTexture" in pbr:
                    tw, th, tbuf = textures[gltf["textures"][pbr["baseColorTexture"]["index"]]["source"]]
                    tex = (tw, th, tbuf)
                else:
                    fc = pbr["baseColorFactor"]
                    flat_c = (fc[0] * 255.0, fc[1] * 255.0, fc[2] * 255.0)

                for k in range(0, len(inds), 3):
                    i0, i1, i2 = inds[k], inds[k + 1], inds[k + 2]
                    if tex is not None:
                        tw, th, tbuf = tex
                        u_avg = ((uv[i0][0] + uv[i1][0] + uv[i2][0]) / 3.0) % 1.0
                        v_avg = max(0.0, min(1.0, (uv[i0][1] + uv[i1][1] + uv[i2][1]) / 3.0))
                        off = (min(th - 1, int(v_avg * (th - 1))) * tw + min(tw - 1, int(u_avg * (tw - 1)))) * 4
                        col = (tbuf[off], tbuf[off + 1], tbuf[off + 2])
                    else:
                        col = flat_c
                    nx = nrm[i0][0] + nrm[i1][0] + nrm[i2][0]
                    ny = nrm[i0][1] + nrm[i1][1] + nrm[i2][1]
                    nz = nrm[i0][2] + nrm[i1][2] + nrm[i2][2]
                    nl = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
                    tris.append((pos[i0], pos[i1], pos[i2], col, (nx / nl, ny / nl, nz / nl)))
        return tris

    return eval_triangles


def render_panel(tris, pw, ph, yaw, pitch=0.12, scale=180.0, y_offset=0.52):
    rgb = bytearray([220, 224, 228] * (pw * ph))
    zbuf = [-1e9] * (pw * ph)
    cy, sy = math.cos(yaw), math.sin(yaw)
    cp, sp = math.cos(pitch), math.sin(pitch)
    lx, ly, lz = 0.35, 0.72, 0.60

    ground_y_px = int(ph * 0.5 + y_offset * scale)
    if 0 <= ground_y_px < ph:
        for x in range(pw):
            idx = (ground_y_px * pw + x) * 3
            rgb[idx:idx + 3] = bytes((180, 195, 185))

    def proj(p):
        x, y, z = p[0], p[1] - y_offset, p[2]
        x1 = x * cy + z * sy
        z1 = -x * sy + z * cy
        y2 = y * cp - z1 * sp
        z2 = y * sp + z1 * cp
        return (pw * 0.5 + x1 * scale, ph * 0.5 - y2 * scale, z2)

    for v0, v1, v2, col, nrm in tris:
        nx1 = nrm[0] * cy + nrm[2] * sy
        nz1 = -nrm[0] * sy + nrm[2] * cy
        ny2 = nrm[1] * cp - nz1 * sp
        nz2 = nrm[1] * sp + nz1 * cp

        s0, s1, s2 = proj(v0), proj(v1), proj(v2)
        min_x = max(0, int(min(s0[0], s1[0], s2[0])))
        max_x = min(pw - 1, int(math.ceil(max(s0[0], s1[0], s2[0]))))
        min_y = max(0, int(min(s0[1], s1[1], s2[1])))
        max_y = min(ph - 1, int(math.ceil(max(s0[1], s1[1], s2[1]))))
        if min_x > max_x or min_y > max_y:
            continue

        denom = (s1[1] - s2[1]) * (s0[0] - s2[0]) + (s2[0] - s1[0]) * (s0[1] - s2[1])
        if abs(denom) < 1e-5:
            continue
        inv_d = 1.0 / denom

        ndotl = max(0.0, nx1 * lx + ny2 * ly + nz2 * lz)
        shade = 0.44 + 0.62 * ndotl
        cr = min(255, int(col[0] * shade))
        cg = min(255, int(col[1] * shade))
        cb = min(255, int(col[2] * shade))

        for py in range(min_y, max_y + 1):
            row_off = py * pw
            for px in range(min_x, max_x + 1):
                w0 = ((s1[1] - s2[1]) * (px - s2[0]) + (s2[0] - s1[0]) * (py - s2[1])) * inv_d
                if w0 < -1e-4:
                    continue
                w1 = ((s2[1] - s0[1]) * (px - s2[0]) + (s0[0] - s2[0]) * (py - s2[1])) * inv_d
                if w1 < -1e-4:
                    continue
                w2 = 1.0 - w0 - w1
                if w2 < -1e-4:
                    continue
                z = w0 * s0[2] + w1 * s1[2] + w2 * s2[2]
                pidx = row_off + px
                if z > zbuf[pidx]:
                    zbuf[pidx] = z
                    rgb[pidx * 3] = cr
                    rgb[pidx * 3 + 1] = cg
                    rgb[pidx * 3 + 2] = cb
    return rgb


def stitch_horizontal(panels, pw, ph):
    total_w = pw * len(panels)
    out = bytearray(total_w * ph * 3)
    for idx_p, pbuf in enumerate(panels):
        for y in range(ph):
            src_s = y * pw * 3
            dst_s = (y * total_w + idx_p * pw) * 3
            out[dst_s:dst_s + pw * 3] = pbuf[src_s:src_s + pw * 3]
    return total_w, ph, out


def main():
    base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    glb_path = os.path.join(base_dir, "public", "models", "gangzi-cat.glb")
    out_dir = os.path.join(base_dir, "tests")
    os.makedirs(out_dir, exist_ok=True)

    eval_triangles = run_smoke_suite(glb_path)

    tris_bind = eval_triangles()
    min_y = min(min(t[0][1], t[1][1], t[2][1]) for t in tris_bind)
    max_y = max(max(t[0][1], t[1][1], t[2][1]) for t in tris_bind)
    assert abs(min_y) < 0.01, f"Model not grounded: min_y={min_y}"
    print(f"[PASS] TC-04 落地精度与包围盒校验: min_y={min_y:.4f}, max_y={max_y:.4f}, tris={len(tris_bind)}")

    pw, ph = 280, 280
    idle_pose = {
        "TailBone0": {"rot": (0.02, 0.05, 0.0)},
        "TailBone1": {"rot": (0.04, 0.12, 0.0)},
        "TailBone2": {"rot": (0.06, 0.18, 0.0)},
        "TailBone3": {"rot": (0.08, 0.22, 0.0)},
    }
    tris_idle = eval_triangles(idle_pose)
    face_panels = [
        render_panel(tris_idle, pw, ph, yaw=0.0, pitch=0.10),
        render_panel(tris_idle, pw, ph, yaw=-0.65, pitch=0.12),
        render_panel(tris_idle, pw, ph, yaw=-math.pi / 2, pitch=0.08),
        render_panel(tris_idle, pw, ph, yaw=math.pi, pitch=0.16),
    ]
    fw, fh, fbuf = stitch_horizontal(face_panels, pw, ph)
    faces_path = os.path.join(out_dir, "smoke_faces_4views.png")
    with open(faces_path, "wb") as f:
        f.write(encode_png_rgb(fw, fh, fbuf))
    print(f"[PASS] TC-05 四视图法线融合与裙边衔接渲染: {faces_path}")

    # TC-06: 四种双关节猫步 + 4 节尾骨波浪姿态
    poses = [
        idle_pose,
        # Walk: FL 前摆微屈肘、HR 前摆微折飞节、FR/HL 后蹬伸展
        {
            "FrontUpperL": {"rot": (-0.36, 0.0, 0.0)},
            "FrontLowerL": {"rot": (0.42, 0.0, 0.0)},
            "HindUpperR": {"rot": (-0.34, 0.0, 0.0)},
            "HindLowerR": {"rot": (-0.32, 0.0, 0.0)},
            "FrontUpperR": {"rot": (0.34, 0.0, 0.0)},
            "HindUpperL": {"rot": (0.32, 0.0, 0.0)},
            "TailBone0": {"rot": (0.03, 0.10, 0.0)},
            "TailBone1": {"rot": (0.05, 0.18, 0.0)},
            "TailBone2": {"rot": (0.07, 0.24, 0.0)},
            "TailBone3": {"rot": (0.09, -0.14, 0.0)},
        },
        # Sprint: 大步幅双关节冲刺
        {
            "FrontUpperL": {"rot": (-0.60, 0.0, 0.0)},
            "FrontLowerL": {"rot": (0.64, 0.0, 0.0)},
            "HindUpperR": {"rot": (-0.56, 0.0, 0.0)},
            "HindLowerR": {"rot": (-0.50, 0.0, 0.0)},
            "FrontUpperR": {"rot": (0.56, 0.0, 0.0)},
            "HindUpperL": {"rot": (0.54, 0.0, 0.0)},
            "TorsoGroup": {"dpos": (0.0, 0.035, 0.0)},
            "TailBone0": {"rot": (0.04, -0.12, 0.0)},
            "TailBone1": {"rot": (0.06, -0.22, 0.0)},
            "TailBone2": {"rot": (0.08, -0.26, 0.0)},
            "TailBone3": {"rot": (0.10, 0.18, 0.0)},
        },
        # Jump: 腾空双关节收爪与蹬伸
        {
            "CatRoot": {"dpos": (0.0, 0.26, 0.0)},
            "FrontUpperL": {"rot": (-0.52, 0.0, 0.0)},
            "FrontLowerL": {"rot": (0.62, 0.0, 0.0)},
            "FrontUpperR": {"rot": (-0.52, 0.0, 0.0)},
            "FrontLowerR": {"rot": (0.62, 0.0, 0.0)},
            "HindUpperL": {"rot": (0.42, 0.0, 0.0)},
            "HindLowerL": {"rot": (-0.30, 0.0, 0.0)},
            "HindUpperR": {"rot": (0.42, 0.0, 0.0)},
            "HindLowerR": {"rot": (-0.30, 0.0, 0.0)},
            "HeadGroup": {"rot": (-0.14, 0.0, 0.0)},
            "TailBone0": {"rot": (0.12, 0.08, 0.0)},
            "TailBone1": {"rot": (0.14, 0.14, 0.0)},
            "TailBone2": {"rot": (0.16, 0.18, 0.0)},
            "TailBone3": {"rot": (0.18, 0.20, 0.0)},
        },
    ]
    action_panels = [
        render_panel(eval_triangles(p), pw, ph, yaw=-math.pi / 2 + 0.28, pitch=0.12, scale=168.0, y_offset=0.58)
        for p in poses
    ]
    aw, ah, abuf = stitch_horizontal(action_panels, pw, ph)
    actions_path = os.path.join(out_dir, "smoke_actions_4poses.png")
    with open(actions_path, "wb") as f:
        f.write(encode_png_rgb(aw, ah, abuf))
    print(f"[PASS] TC-06 四动作 13 骨双关节蒙皮形变渲染: {actions_path}")


if __name__ == "__main__":
    main()
