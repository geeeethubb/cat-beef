"""glTF export + GLB JSON post-processing.

Post-process (pure JSON edit, binary chunk untouched):
  * scene root order puts 'rig' first, and inside 'rig' the bone hierarchy comes before any
    other child, so GLTFLoader's depth-first unique naming gives BONES the exact contract names
    (mesh nodes that share a name, e.g. eye_L, become eye_L_1 in three.js; userData.name keeps
    the exact name).
  * material factors that Blender's node tree cannot express cleanly (iris tint, emissive glow,
    roughness, double-sided whiskers).
  * per-plane morph normals for the body: the body ships one shared normal per designed plane
    (custom split normals, see catlib/planes), so each morph target also gets a NORMAL delta per
    plane (the plane's normal after the morph minus before), written as sparse accessors. A morph
    that tilts a plane re-lights it as one flat facet, like the old flat shading did.
  * smooth morph normals for the hero bodies (smooth_morph_meshes): their NORMAL is a smooth (split at sharp
    edges) vertex normal, so each morph target gets the smooth normal of the morphed surface minus the rest one,
    per vertex fan (vertices welded by position and normal), as sparse accessors.
  * primitive extras (e.g. limbWeightsLimited: the runtime's limb-weight patch was baked in).
  * smooth vertex normals for meshes exported without any (legacy path, eyeballs).
"""
import json
import struct

import bpy
import numpy as np

_CT = {5126: np.float32, 5125: np.uint32, 5123: np.uint16, 5121: np.uint8}
_NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def export_glb(path, objects, rig, normals=True):
    for o in bpy.context.view_layer.objects:
        if o is not None:
            o.select_set(False)
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_apply=False,
        export_yup=True, export_texcoords=True, export_normals=bool(normals), export_tangents=False,
        export_materials="EXPORT", export_image_format="AUTO", export_jpeg_quality=90,
        export_vertex_color="NONE", export_skins=True, export_influence_nb=4, export_all_influences=False,
        export_def_bones=False, export_morph=True, export_morph_normal=False, export_morph_tangent=False,
        export_try_sparse_sk=True, export_cameras=False, export_lights=False, export_extras=True,
        export_animations=False, use_mesh_edges=True, use_mesh_vertices=False, export_leaf_bone=False,
        export_rest_position_armature=True, export_reset_pose_bones=True)


def read_glb(path):
    with open(path, "rb") as fh:
        data = fh.read()
    magic, ver, length = struct.unpack("<III", data[:12])
    assert magic == 0x46546C67
    jlen, jtype = struct.unpack("<II", data[12:20])
    j = json.loads(data[20:20 + jlen].decode("utf-8"))
    rest = data[20 + jlen:]
    return j, rest


def write_glb(path, j, rest):
    js = json.dumps(j, separators=(",", ":")).encode("utf-8")
    pad = (4 - len(js) % 4) % 4
    js += b" " * pad
    total = 12 + 8 + len(js) + len(rest)
    with open(path, "wb") as fh:
        fh.write(struct.pack("<III", 0x46546C67, 2, total))
        fh.write(struct.pack("<II", len(js), 0x4E4F534A))
        fh.write(js)
        fh.write(rest)


def _split_bin(rest):
    blen, btype = struct.unpack("<II", rest[:8])
    assert btype == 0x004E4942
    return bytearray(rest[8:8 + blen])


def _join_bin(b):
    pad = (4 - len(b) % 4) % 4
    b = bytes(b) + b"\0" * pad
    return struct.pack("<II", len(b), 0x004E4942) + b


def _read_view(j, b, view_i, byte_off, count, dt, nc):
    bv = j["bufferViews"][view_i]
    off = bv.get("byteOffset", 0) + byte_off
    stride = bv.get("byteStride", 0) or dt.itemsize * nc
    raw = np.frombuffer(bytes(b[off:off + stride * (count - 1) + dt.itemsize * nc]), np.uint8)
    if stride == dt.itemsize * nc:
        return raw.copy().view(dt).reshape(count, nc)
    raw = np.frombuffer(bytes(b[off:off + stride * count]), np.uint8).reshape(count, stride)
    return raw[:, :dt.itemsize * nc].copy().view(dt).reshape(count, nc)


def _read_accessor(j, b, ai):
    """Dense array for an accessor (sparse accessors are densified on a zero / base array)."""
    a = j["accessors"][ai]
    dt = np.dtype(_CT[a["componentType"]])
    nc = _NC[a["type"]]
    if "bufferView" in a:
        out = _read_view(j, b, a["bufferView"], a.get("byteOffset", 0), a["count"], dt, nc)
    else:
        out = np.zeros((a["count"], nc), dt)
    sp = a.get("sparse")
    if sp:
        idt = np.dtype(_CT[sp["indices"]["componentType"]])
        ii = _read_view(j, b, sp["indices"]["bufferView"], sp["indices"].get("byteOffset", 0), sp["count"], idt, 1)[:, 0]
        vv = _read_view(j, b, sp["values"]["bufferView"], sp["values"].get("byteOffset", 0), sp["count"], dt, nc)
        out = out.copy()
        out[ii.astype(np.int64)] = vv
    return out


def _append_view(j, b, data, target=None):
    while len(b) % 4:
        b.append(0)
    off = len(b)
    b.extend(data)
    v = {"buffer": 0, "byteOffset": off, "byteLength": len(data)}
    if target is not None:
        v["target"] = target
    j["bufferViews"].append(v)
    return len(j["bufferViews"]) - 1


def _sparse_vec3(j, b, count, idx, vals):
    """Append a sparse float VEC3 accessor (zeros except idx -> vals); returns its index."""
    idx = np.asarray(idx, np.uint32)
    vals = np.asarray(vals, np.float32).reshape(-1, 3)
    if len(idx) == 0:          # spec: sparse.count >= 1
        idx = np.zeros(1, np.uint32)
        vals = np.zeros((1, 3), np.float32)
    iv = _append_view(j, b, idx.tobytes())
    vv = _append_view(j, b, vals.tobytes())
    j["accessors"].append({"componentType": 5126, "count": int(count), "type": "VEC3",
                           "sparse": {"count": int(len(idx)), "indices": {"bufferView": iv, "componentType": 5125},
                                      "values": {"bufferView": vv}}})
    return len(j["accessors"]) - 1


def _plane_groups(P, N, I):
    """Connected triangle groups that share one normal: union-find over vertices welded by
    position and normal (UV seams do not split a plane). Returns per-vertex and per-tri group ids."""
    key = np.concatenate([np.round(P / 1e-6), np.round(N / 2e-3)], 1).astype(np.int64)
    _, weld = np.unique(key, axis=0, return_inverse=True)
    weld = weld.ravel()
    parent = np.arange(weld.max() + 1)

    def find(a):
        r = a
        while parent[r] != r:
            r = parent[r]
        while parent[a] != r:
            parent[a], a = r, parent[a]
        return r
    W = weld[I]
    for t in range(len(I)):
        r0 = find(W[t, 0])
        for k in (1, 2):
            rk = find(W[t, k])
            if rk != r0:
                parent[max(rk, r0)] = min(rk, r0)
                r0 = min(rk, r0)
    roots = np.array([find(i) for i in range(len(parent))])
    _, gid_w = np.unique(roots, return_inverse=True)
    gv = gid_w.ravel()[weld]
    gt = gv[I[:, 0]]
    return gv, gt


def _group_normals(P, I, gt, ng):
    fn = np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]])   # area-weighted
    acc = np.zeros((ng, 3))
    np.add.at(acc, gt, fn)
    return acc / (np.linalg.norm(acc, axis=1, keepdims=True) + 1e-12)


def add_plane_morph_normals(j, b, mesh_names, eps=2e-4):
    """For every morph target of the named meshes add a sparse NORMAL target: each plane's normal
    after the morph minus its rest normal, on every vertex of that plane. Returns stats."""
    stats = {}
    for m in j.get("meshes", []):
        if m.get("name") not in mesh_names:
            continue
        for p in m["primitives"]:
            if "NORMAL" not in p["attributes"] or not p.get("targets"):
                continue
            P = _read_accessor(j, b, p["attributes"]["POSITION"]).astype(np.float64)
            N = _read_accessor(j, b, p["attributes"]["NORMAL"]).astype(np.float64)
            I = _read_accessor(j, b, p["indices"]).astype(np.int64).reshape(-1, 3)
            gv, gt = _plane_groups(P, N, I)
            ng = int(gv.max()) + 1
            n0 = _group_normals(P, I, gt, ng)
            per = []
            names = (m.get("extras") or {}).get("targetNames") or [str(i) for i in range(len(p["targets"]))]
            for ti, tg in enumerate(p["targets"]):
                if "NORMAL" in tg or "POSITION" not in tg:
                    continue
                D = _read_accessor(j, b, tg["POSITION"]).astype(np.float64)
                n1 = _group_normals(P + D, I, gt, ng)
                dg = n1 - n0
                live = np.linalg.norm(dg, axis=1) > eps
                vi = np.nonzero(live[gv])[0]
                tg["NORMAL"] = _sparse_vec3(j, b, len(P), vi, dg[gv[vi]])
                per.append({"target": names[ti] if ti < len(names) else ti, "planes": int(live.sum()), "verts": int(len(vi)),
                            "max_deg": round(float(np.degrees(np.arcsin(np.clip(np.linalg.norm(dg, axis=1).max() / 2, 0, 1)) * 2)), 2)})
            stats[m["name"]] = {"planes": ng, "verts": int(len(P)), "targets": per}
    j["buffers"][0]["byteLength"] = len(b)
    return stats


def add_smooth_morph_normals(j, b, mesh_names, eps=2e-4):
    """For every morph target of the named meshes add a sparse NORMAL target for a smooth-shaded body: per
    vertex fan (welded by position and rest normal, so sharp edges keep their split), the area-weighted normal
    of the morphed fan minus the rest one. Returns stats."""
    stats = {}
    for m in j.get("meshes", []):
        if m.get("name") not in mesh_names:
            continue
        for p in m["primitives"]:
            if "NORMAL" not in p["attributes"] or not p.get("targets"):
                continue
            P = _read_accessor(j, b, p["attributes"]["POSITION"]).astype(np.float64)
            N = _read_accessor(j, b, p["attributes"]["NORMAL"]).astype(np.float64)
            I = _read_accessor(j, b, p["indices"]).astype(np.int64).reshape(-1, 3)
            key = np.concatenate([np.round(P / 1e-6), np.round(N / 2e-3)], 1).astype(np.int64)
            _, weld = np.unique(key, axis=0, return_inverse=True)
            weld = weld.ravel()
            ng = int(weld.max()) + 1
            W = weld[I]

            def fans(Q):
                fn = np.cross(Q[I[:, 1]] - Q[I[:, 0]], Q[I[:, 2]] - Q[I[:, 0]])
                acc = np.zeros((ng, 3))
                for k in range(3):
                    np.add.at(acc, W[:, k], fn)
                return acc / (np.linalg.norm(acc, axis=1, keepdims=True) + 1e-12)
            n0 = fans(P)
            per = []
            names = (m.get("extras") or {}).get("targetNames") or [str(i) for i in range(len(p["targets"]))]
            for ti, tg in enumerate(p["targets"]):
                if "NORMAL" in tg or "POSITION" not in tg:
                    continue
                D = _read_accessor(j, b, tg["POSITION"]).astype(np.float64)
                dg = fans(P + D) - n0
                live = np.linalg.norm(dg, axis=1) > eps
                vi = np.nonzero(live[weld])[0]
                tg["NORMAL"] = _sparse_vec3(j, b, len(P), vi, dg[weld[vi]])
                per.append({"target": names[ti] if ti < len(names) else ti, "verts": int(len(vi)),
                            "max_deg": round(float(np.degrees(np.arcsin(np.clip(np.linalg.norm(dg, axis=1).max() / 2, 0, 1)) * 2)), 2)})
            stats[m["name"]] = {"fans": ng, "verts": int(len(P)), "targets": per}
    j["buffers"][0]["byteLength"] = len(b)
    return stats


def add_smooth_normals(j, b, mesh_names, weld=1e-6):
    """Append area-weighted, position-welded vertex normals to the named meshes (in place).
    Everything else stays normal-less, so three.js renders it flat-shaded (faceted)."""
    for m in j.get("meshes", []):
        if m.get("name") not in mesh_names:
            continue
        for p in m["primitives"]:
            if p.get("mode", 4) != 4 or "NORMAL" in p["attributes"]:
                continue
            P = _read_accessor(j, b, p["attributes"]["POSITION"]).astype(np.float64)
            I = _read_accessor(j, b, p["indices"]).astype(np.int64).reshape(-1, 3)
            fn = np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]])
            N = np.zeros_like(P)
            for k in range(3):
                np.add.at(N, I[:, k], fn)
            key = np.round(P / weld).astype(np.int64)
            _, inv = np.unique(key, axis=0, return_inverse=True)
            inv = inv.ravel()
            acc = np.zeros((inv.max() + 1, 3))
            np.add.at(acc, inv, N)
            N = acc[inv]
            N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12
            vi = _append_view(j, b, N.astype(np.float32).tobytes(), 34962)
            j["accessors"].append({"bufferView": vi, "componentType": 5126,
                                   "count": int(len(N)), "type": "VEC3"})
            p["attributes"]["NORMAL"] = len(j["accessors"]) - 1
    j["buffers"][0]["byteLength"] = len(b)


def postprocess(path, bone_names, materials=None, extras=None, smooth_meshes=(), plane_meshes=(), prim_extras=None,
                smooth_morph_meshes=()):
    j, rest = read_glb(path)
    info = {}
    if smooth_meshes or plane_meshes or smooth_morph_meshes:
        b = _split_bin(rest)
        if smooth_meshes:
            add_smooth_normals(j, b, set(smooth_meshes))
        if plane_meshes:
            info["morph_normals"] = add_plane_morph_normals(j, b, set(plane_meshes))
        if smooth_morph_meshes:
            info["morph_normals"] = add_smooth_morph_normals(j, b, set(smooth_morph_meshes))
        rest = _join_bin(b)
    if prim_extras:
        for m in j.get("meshes", []):
            ex = prim_extras.get(m.get("name"))
            if ex:
                for p in m["primitives"]:
                    p.setdefault("extras", {}).update(ex)
    nodes = j["nodes"]
    name_of = {i: n.get("name") for i, n in enumerate(nodes)}
    rig_i = next(i for i, n in enumerate(nodes) if n.get("name") == "rig")
    bones = set(bone_names)
    # bone children first inside rig
    kids = nodes[rig_i].get("children", [])
    kids.sort(key=lambda c: (0 if (name_of[c] in bones and "mesh" not in nodes[c]) else 1, c))
    if kids:
        nodes[rig_i]["children"] = kids
    # rig first among scene roots
    for sc in j.get("scenes", []):
        sc["nodes"].sort(key=lambda c: (0 if c == rig_i else 1, c))
    # material factors
    if materials:
        for m in j.get("materials", []):
            spec = materials.get(m.get("name"))
            if not spec:
                continue
            pbr = m.setdefault("pbrMetallicRoughness", {})
            for k, v in spec.items():
                if k in ("baseColorFactor", "metallicFactor", "roughnessFactor"):
                    pbr[k] = v
                elif k == "emissiveFromBase":
                    if "baseColorTexture" in pbr:
                        m["emissiveTexture"] = {"index": pbr["baseColorTexture"]["index"]}
                    m["emissiveFactor"] = v
                elif k == "emissiveFactor":
                    m["emissiveFactor"] = v
                elif k == "doubleSided":
                    m["doubleSided"] = v
                elif k == "extras":
                    m.setdefault("extras", {}).update(v)
    if extras:
        j.setdefault("asset", {}).setdefault("extras", {}).update(extras)
    write_glb(path, j, rest)
    return info


def summarize(path):
    j, rest = read_glb(path)
    out = {"nodes": len(j["nodes"]), "meshes": {}, "images": len(j.get("images", [])), "materials": [m.get("name") for m in j.get("materials", [])]}
    for m in j.get("meshes", []):
        prims = []
        for p in m["primitives"]:
            acc = j["accessors"][p["indices"]] if "indices" in p else None
            pos = j["accessors"][p["attributes"]["POSITION"]]
            prims.append({"mode": p.get("mode", 4), "verts": pos["count"], "tris": (acc["count"] // 3) if acc else 0,
                          "targets": len(p.get("targets", [])), "attrs": sorted(p["attributes"].keys())})
        out["meshes"][m.get("name")] = {"prims": prims, "targetNames": (m.get("extras") or {}).get("targetNames")}
    return out
