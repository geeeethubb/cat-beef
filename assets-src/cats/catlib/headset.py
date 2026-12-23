"""V3 head set (CatBeef-V3 art 01: "bring the head down between the shoulder blades, build a shallow neck taper").

The anatomy (anatomy.py), the painter, the parts, the weights and the shape keys are all authored on the V2 joint
frame. The V3 head sits lower, a little further back and larger: a smooth space warp moves it there after export.
Inside the head (w = 1) the warp is a similarity (uniform scale `s` about `c`, then the offset `D`), so the head,
eyes, lids, teeth, whiskers, ears, the jaw hinge and every shape key keep their shapes exactly; behind the skull it
blends to identity through the neck (w falls along the chest -> head axis, a smoothstep from u0 to u1 of the
chest-to-head distance), so the body, the shoulders, the legs and the tail do not move at all and the neck between
them shortens into a shallow taper.

    W(p) = p + w(p) * ((s - 1) * (p - c) + D)

cat_contract.json holds the warped (shipped) rest positions; `unwarp` recovers the authoring frame for the build
(build.py: J_build = unwarp(J_contract)); `warp_glb` warps an exported GLB in place: the POSITION and NORMAL of
every mesh (all of them are in model space), the morph target deltas (dense or sparse), the bone nodes, the inverse
bind matrices and the chain guide. Pure numpy (no Blender), so a GLB can be re-set in a second for review.
"""
import json
import struct

import numpy as np

# the V3 set (glTF metres, +Y up, +Z forward): judged against art 01 (the cast) and 02 (the duck) at game framing
HEAD_SET = {
    "s": 1.10,                                   # head scale (the 01 heads are big and round against the body)
    "c": (0.0, 0.345, 0.245),                    # scale centre: the middle of the skull
    "D": (0.0, -0.028, -0.006),                  # then down 28 mm and back 6 mm (the neck shortens)
    "A": (0.0, 0.235, 0.100),                    # the blend axis: from the chest bone ...
    "B": (0.0, 0.330, 0.215),                    # ... to the V2 head bone
    "u0": 0.38,                                  # w = 0 up to here (fraction of |B - A|): the withers, the chest
    "u1": 0.88,                                  # w = 1 from here: the back of the skull and the cheek ruffs
}


def _cfg(cfg=None):
    c = dict(HEAD_SET)
    if cfg:
        c.update(cfg)
    A = np.array(c["A"], np.float64)
    B = np.array(c["B"], np.float64)
    ax = B - A
    L = float(np.linalg.norm(ax))
    return c, A, ax / L, L


def weight(P, cfg=None):
    """Blend weight of the head set at model-space points P (N, 3): 0 on the body, 1 on the head."""
    c, A, n, L = _cfg(cfg)
    u = ((np.asarray(P, np.float64) - A) @ n) / L
    t = np.clip((u - c["u0"]) / (c["u1"] - c["u0"]), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def warp(P, cfg=None):
    """V2 authoring frame -> V3 shipped frame."""
    c, A, n, L = _cfg(cfg)
    P = np.asarray(P, np.float64)
    w = weight(P, cfg)
    disp = (c["s"] - 1.0) * (P - np.array(c["c"])) + np.array(c["D"])
    return P + w[..., None] * disp


def unwarp(Q, cfg=None, iters=60):
    """V3 shipped frame -> V2 authoring frame (fixed-point iteration; exact to 1e-12 m inside the head and body)."""
    Q = np.asarray(Q, np.float64)
    P = Q.copy()
    for _ in range(iters):
        P = P - (warp(P, cfg) - Q)
    return P


def jacobian(P, cfg=None, eps=1e-5):
    """(N, 3, 3) Jacobians dW/dp (central differences)."""
    P = np.asarray(P, np.float64)
    out = np.empty((len(P), 3, 3))
    for k in range(3):
        e = np.zeros(3)
        e[k] = eps
        out[:, :, k] = (warp(P + e, cfg) - warp(P - e, cfg)) / (2 * eps)
    return out


def warp_normals(P, N, cfg=None):
    """Normals at P carried through the warp (inverse transpose of the Jacobian), unit length."""
    Jm = jacobian(P, cfg)
    M = np.linalg.inv(Jm).transpose(0, 2, 1)
    out = np.einsum("nij,nj->ni", M, np.asarray(N, np.float64))
    return out / np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-12)


# ----------------------------------------------------------------------------- GLB

_CT = {5126: np.float32, 5125: np.uint32, 5123: np.uint16, 5121: np.uint8}
_NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def _read(path):
    with open(path, "rb") as fh:
        data = fh.read()
    jlen = struct.unpack_from("<I", data, 12)[0]
    j = json.loads(data[20:20 + jlen])
    off = 20 + jlen
    blen = struct.unpack_from("<I", data, off)[0]
    return j, bytearray(data[off + 8:off + 8 + blen])


def _write(path, j, b):
    js = json.dumps(j, separators=(",", ":")).encode("utf-8")
    js += b" " * ((4 - len(js) % 4) % 4)
    bb = bytes(b) + b"\x00" * ((4 - len(b) % 4) % 4)
    total = 12 + 8 + len(js) + 8 + len(bb)
    with open(path, "wb") as fh:
        fh.write(struct.pack("<III", 0x46546C67, 2, total))
        fh.write(struct.pack("<II", len(js), 0x4E4F534A))
        fh.write(js)
        fh.write(struct.pack("<II", len(bb), 0x004E4942))
        fh.write(bb)


def _view(j, bvi, byte_offset, count, nc, dt):
    bv = j["bufferViews"][bvi]
    off = bv.get("byteOffset", 0) + byte_offset
    stride = bv.get("byteStride", 0) or dt.itemsize * nc
    return off, stride


def _get(j, b, bvi, byte_offset, count, nc, dt):
    off, stride = _view(j, bvi, byte_offset, count, nc, dt)
    raw = np.frombuffer(bytes(b[off:off + stride * count]), np.uint8).reshape(count, stride)
    return raw[:, :dt.itemsize * nc].copy().view(dt).reshape(count, nc)


def _put(j, b, bvi, byte_offset, arr, nc, dt):
    arr = np.ascontiguousarray(arr, dt).reshape(-1, nc)
    off, stride = _view(j, bvi, byte_offset, len(arr), nc, dt)
    raw = arr.view(np.uint8).reshape(len(arr), dt.itemsize * nc)
    for i in range(len(arr)) if stride != dt.itemsize * nc else ():
        b[off + i * stride:off + i * stride + dt.itemsize * nc] = raw[i].tobytes()
    if stride == dt.itemsize * nc:
        b[off:off + raw.size] = raw.tobytes()


def acc_get(j, b, ai):
    """Dense values of accessor ai (sparse substitution applied), float64 (N, nc)."""
    a = j["accessors"][ai]
    dt = np.dtype(_CT[a["componentType"]])
    nc = _NC[a["type"]]
    if "bufferView" in a:
        out = _get(j, b, a["bufferView"], a.get("byteOffset", 0), a["count"], nc, dt).astype(np.float64)
    else:
        out = np.zeros((a["count"], nc))
    sp = a.get("sparse")
    if sp:
        idt = np.dtype(_CT[sp["indices"]["componentType"]])
        idx = _get(j, b, sp["indices"]["bufferView"], sp["indices"].get("byteOffset", 0), sp["count"], 1, idt).ravel()
        val = _get(j, b, sp["values"]["bufferView"], sp["values"].get("byteOffset", 0), sp["count"], nc, dt).astype(np.float64)
        out[idx.astype(np.int64)] = val
    return out


def acc_set(j, b, ai, dense):
    """Write dense values back in place (same layout; a sparse accessor writes only its own indices)."""
    a = j["accessors"][ai]
    dt = np.dtype(_CT[a["componentType"]])
    nc = _NC[a["type"]]
    dense = np.asarray(dense, np.float64).reshape(a["count"], nc)
    sp = a.get("sparse")
    if sp:
        idt = np.dtype(_CT[sp["indices"]["componentType"]])
        idx = _get(j, b, sp["indices"]["bufferView"], sp["indices"].get("byteOffset", 0), sp["count"], 1, idt).ravel().astype(np.int64)
        _put(j, b, sp["values"]["bufferView"], sp["values"].get("byteOffset", 0), dense[idx], nc, dt)
        if "bufferView" in a:
            # a sparse accessor over a base view: keep the base untouched outside the indices
            base = _get(j, b, a["bufferView"], a.get("byteOffset", 0), a["count"], nc, dt).astype(np.float64)
            keep = np.ones(a["count"], bool)
            keep[idx] = False
            if np.abs(dense[keep] - base[keep]).max(initial=0.0) > 1e-7:
                raise ValueError("sparse accessor %d changed outside its indices" % ai)
    else:
        _put(j, b, a["bufferView"], a.get("byteOffset", 0), dense, nc, dt)
    if "min" in a or a["type"] == "VEC3":
        a["min"] = [float(v) for v in dense.astype(dt).min(0)]
        a["max"] = [float(v) for v in dense.astype(dt).max(0)]


def warp_glb(path, cfg=None, out=None):
    """Re-set the head of an exported cat GLB (the V2-frame export of build.py): see the module docstring. Returns a
    summary (bones moved, vertices moved, the smallest Jacobian determinant on the body)."""
    j, b = _read(path)
    nodes = j["nodes"]
    par = {}
    for i, n in enumerate(nodes):
        for ch in n.get("children", []):
            par[ch] = i

    def world_t(i):
        p = np.zeros(3)
        k = i
        while k is not None:
            p = p + np.array(nodes[k].get("translation", [0.0, 0.0, 0.0]), np.float64)
            k = par.get(k)
        return p

    skin = j["skins"][0]
    joints = skin["joints"]
    jw_old = {i: world_t(i) for i in joints}
    rep = {"bones": {}, "meshes": {}}
    # meshes: skinned ones sit at the scene root (model space); the chain guide hangs under the neck with a
    # translation that cancels the neck's, so its vertices are in model space too
    done = set()
    min_det = 1e9
    for ni, n in enumerate(nodes):
        if "mesh" not in n:
            continue
        mesh = j["meshes"][n["mesh"]]
        for prim in mesh["primitives"]:
            pa = prim["attributes"]["POSITION"]
            if pa in done:
                continue
            done.add(pa)
            P = acc_get(j, b, pa)
            Q = warp(P, cfg)
            na = prim["attributes"].get("NORMAL")
            N = acc_get(j, b, na) if na is not None else None
            N2 = warp_normals(P, N, cfg) if N is not None else None
            writes = []
            for t in prim.get("targets", []):
                d = acc_get(j, b, t["POSITION"]) if "POSITION" in t else np.zeros_like(P)
                if "POSITION" in t:
                    writes.append((t["POSITION"], warp(P + d, cfg) - Q))
                if "NORMAL" in t and N is not None:
                    # the morphed normal carried through the warp at the morphed point, minus the new base normal
                    dn = acc_get(j, b, t["NORMAL"])
                    newd = warp_normals(P + d, N + dn, cfg) - N2
                    newd[np.abs(dn).sum(1) == 0] = 0.0
                    writes.append((t["NORMAL"], newd))
            for ai, val in writes:
                acc_set(j, b, ai, val)
            if N2 is not None:
                acc_set(j, b, na, N2)
            acc_set(j, b, pa, Q)
            dets = np.linalg.det(jacobian(P, cfg))
            min_det = min(min_det, float(dets.min()))
            moved = np.linalg.norm(Q - P, axis=1)
            rep["meshes"][mesh["name"]] = {"verts": int(len(P)), "moved_gt_1mm": int((moved > 0.001).sum()), "max_mm": round(float(moved.max()) * 1000, 1)}
    # bones: warp the world positions, rewrite the local translations and the inverse bind matrices
    jw_new = {i: warp(jw_old[i][None, :], cfg)[0] for i in joints}
    for i in joints:
        p = par.get(i)
        pw = jw_new[p] if p in jw_new else (world_t(p) if p is not None else np.zeros(3))
        nodes[i]["translation"] = [float(v) for v in (jw_new[i] - pw)]
        mv = np.linalg.norm(jw_new[i] - jw_old[i])
        if mv > 1e-6:
            rep["bones"][nodes[i]["name"]] = [round(float(v), 4) for v in jw_new[i]]
    ia = skin["inverseBindMatrices"]
    M = acc_get(j, b, ia).reshape(-1, 16)
    for k, i in enumerate(joints):
        M[k, 12:15] = -jw_new[i]
    acc_set(j, b, ia, M)
    j["accessors"][ia].pop("min", None)
    j["accessors"][ia].pop("max", None)
    # non-joint children of joints (the chain guide): keep cancelling their parent's model-space translation
    for ni, n in enumerate(nodes):
        p = par.get(ni)
        if ni in jw_new or p not in jw_new or "mesh" not in n:
            continue
        n["translation"] = [float(v) for v in -jw_new[p]]
    rep["min_det"] = round(min_det, 3)
    _write(out or path, j, b)
    return rep


def authoring_contract(C, cfg=None):
    """The contract with its (shipped, V3) rest positions taken back to the V2 authoring frame (build.py)."""
    C2 = json.loads(json.dumps(C))
    for bn in C2["bones"]:
        bn["pos"] = [float(v) for v in unwarp(np.array([bn["pos"]], np.float64), cfg)[0]]
    return C2


def warp_contract(C, cfg=None):
    """The contract's rest positions moved by the head set (returns a new contract dict)."""
    C2 = json.loads(json.dumps(C))
    for bn in C2["bones"]:
        q = warp(np.array([bn["pos"]], np.float64), cfg)[0]
        bn["pos"] = [round(float(v), 4) + 0.0 for v in q]
    return C2
