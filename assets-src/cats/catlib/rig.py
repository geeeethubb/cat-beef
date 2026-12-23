"""Armature 'rig' (exact contract bones), skin weights and facial shape keys.

Bone orientation: every bone points +Z in Blender with roll 0, which exports to glTF with an
IDENTITY rest rotation. So in three.js every bone's local axes equal the model axes
(+X cat's left, +Y up, +Z forward) and bone.position equals the contract offset from its parent.
"""
import math

import bpy
import numpy as np
from mathutils import Vector

from . import bl
from .contract import bl_to_gl, gl_to_bl
from .sdf import normalize

BODY_EXCLUDE = {"eye_L", "eye_R", "lid_L", "lid_R", "whisker_L", "whisker_R"}


def build_armature(contract, name="rig"):
    arm = bpy.data.armatures.new(name + "_data")
    rig = bpy.data.objects.new(name, arm)
    bl.link(rig)
    bl.make_active(rig)
    bpy.ops.object.mode_set(mode="EDIT")
    for b in contract["bones"]:
        eb = arm.edit_bones.new(b["name"])
        h = Vector(gl_to_bl(b["pos"]))
        eb.head = h
        eb.tail = h + Vector((0.0, 0.0, 0.02))
        eb.roll = 0.0
    for b in contract["bones"]:
        if b["parent"]:
            arm.edit_bones[b["name"]].parent = arm.edit_bones[b["parent"]]
            arm.edit_bones[b["name"]].use_connect = False
    bpy.ops.object.mode_set(mode="OBJECT")
    for b in contract["bones"]:
        arm.bones[b["name"]].use_deform = bool(b.get("deform", True))
    return rig


# ----------------------------------------------------------------------------- weights

def _segments(J):
    """Weighting segments (glTF): deform body bones -> (head, tail)."""
    seg = {}
    kids = {
        "pelvis": "spine", "spine": "chest", "chest": "neck", "neck": "head",
        "tail_1": "tail_2", "tail_2": "tail_3", "tail_3": "tail_4", "tail_4": "tail_5", "tail_5": "tail_6", "tail_6": "tail_tip",
    }
    for a, b in kids.items():
        seg[a] = (J[a], J[b])
    seg["head"] = (J["head"], np.array([0.0, 0.345, 0.292]))
    for s in ("L", "R"):
        sx = 1.0 if s == "L" else -1.0
        seg["scapula_" + s] = (J["scapula_" + s], J["upperarm_" + s])
        seg["upperarm_" + s] = (J["upperarm_" + s], J["forearm_" + s])
        seg["forearm_" + s] = (J["forearm_" + s], J["paw_" + s])
        seg["paw_" + s] = (J["paw_" + s], J["toes_" + s])
        seg["toes_" + s] = (J["toes_" + s], J["socket_paw_" + s] + np.array([0, 0, 0.008]))
        seg["thigh_" + s] = (J["thigh_" + s], J["shin_" + s])
        seg["shin_" + s] = (J["shin_" + s], J["hock_" + s])
        seg["hock_" + s] = (J["hock_" + s], J["foot_" + s])
        seg["foot_" + s] = (J["foot_" + s], J["foot_" + s] + np.array([0, -0.004, 0.032]))
        seg["ear_" + s] = (J["ear_" + s], J["ear_" + s] + np.array([sx * 0.016, 0.04, 0.0]))
    return seg


def heat_weights(body, J, contract):
    """Blender bone-heat weights from a temporary armature whose bones follow the limbs."""
    seg = _segments(J)
    arm = bpy.data.armatures.new("_wt")
    wt = bpy.data.objects.new("_wt", arm)
    bl.link(wt)
    bl.make_active(wt)
    bpy.ops.object.mode_set(mode="EDIT")
    for name, (a, b) in seg.items():
        eb = arm.edit_bones.new(name)
        eb.head = Vector(gl_to_bl(a))
        eb.tail = Vector(gl_to_bl(b))
    parent = {b["name"]: b["parent"] for b in contract["bones"]}
    for name in seg:
        p = parent.get(name)
        while p and p not in seg:
            p = parent.get(p)
        if p:
            arm.edit_bones[name].parent = arm.edit_bones[p]
    bpy.ops.object.mode_set(mode="OBJECT")
    bl.make_active(wt, also_select=[body])
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    # collect
    n = len(body.data.vertices)
    names = list(seg.keys())
    W = np.zeros((n, len(names)))
    gi = {vg.index: vg.name for vg in body.vertex_groups}
    col = {nm: i for i, nm in enumerate(names)}
    for v in body.data.vertices:
        for g in v.groups:
            nm = gi.get(g.group)
            if nm in col:
                W[v.index, col[nm]] = g.weight
    # detach
    body.parent = None
    for m in list(body.modifiers):
        body.modifiers.remove(m)
    for vg in list(body.vertex_groups):
        body.vertex_groups.remove(vg)
    bpy.data.objects.remove(wt, do_unlink=True)
    bpy.data.armatures.remove(arm)
    return names, W


def _seg_dist(P, a, b):
    ab = b - a
    t = np.clip(((P - a) @ ab) / max(1e-12, ab @ ab), 0, 1)
    q = a + t[:, None] * ab
    return np.linalg.norm(P - q, axis=1), t


def jaw_weight(P, L):
    """1 below the mouth slot plane in front of the hinge, 0 above; soft outside the slot."""
    H, n_s, f_s = L["slot_H"], L["slot_n"], L["slot_f"]
    d = P - H
    b = d @ f_s                 # forward of the hinge
    from .anatomy import slot_drop_at, slot_w_at
    a = d @ n_s + slot_drop_at(L, P[:, 0], b)   # height above the slot's mid-surface (cats4: stepped down at the flews)
    x = np.abs(P[:, 0])
    in_slot_lat = x < slot_w_at(L, b) + 0.0018
    in_slot_fwd = b > L["slot_back"] - 0.0015
    near_slot = in_slot_lat & in_slot_fwd & (np.abs(a) < L["slot_t"] / 2 + 0.0035)
    hard = (a < 0).astype(np.float64)
    soft = np.clip((0.0045 - a) / 0.0135, 0, 1)
    soft = soft * soft * (3 - 2 * soft)
    # in front of the commissure the slot cuts the muzzle through: everything below it is the lower jaw (the
    # soft band there pulled the lower lip's sides into the upper lip as the jaw opened)
    cut = np.clip((b - L["slot_c0"]) / (L["slot_c1"] - L["slot_c0"]), 0, 1)
    soft = soft + (hard - soft) * (cut * (np.abs(a) < 0.012))
    w = np.where(near_slot, hard, soft)
    # fade out behind the hinge and below / behind the chin into the throat. V2: the jaw bone sits behind and
    # above the slot's hinge line (toward the ear base), so the fade starts back at the bone: the cheek between
    # the bone and the mouth corner turns with the jaw a little, instead of tearing where the weight stops
    jb = float((L.get("jaw_bone", H) - H) @ f_s)
    front = np.clip((b - min(jb, -0.004)) / (0.018 - min(jb, -0.004)), 0, 1)
    w = w * front * front * (3 - 2 * front)
    throat = np.clip((P[:, 1] - 0.262) / 0.018, 0, 1)
    w = w * throat
    # only the head region (lateral limit = outer jowl)
    w = w * np.clip((0.066 - x) / 0.012, 0, 1)
    return np.clip(w, 0, 1)


def ear_weight(P, L, side):
    B, up, v, fwd = L["ear_B_" + side], L["ear_up_" + side], L["ear_v_" + side], L["ear_fwd_" + side]
    d = P - B
    u = d @ up
    lat = d @ v
    w_ = d @ fwd
    inside = (np.abs(lat) < 0.04) & (np.abs(w_) < 0.02)
    t = np.clip((u + 0.002) / 0.010, 0, 1)
    t = t * t * (3 - 2 * t)
    return np.where(inside, t, 0.0)


def fin_data(body):
    """(fin ids (N,) int, raised positions (N,3) glTF, base skin points (N,3) glTF) of a body carrying hackle fins
    (build.add_hackle_fins), or None."""
    me = body.data
    a = me.attributes.get("fin")
    if a is None:
        return None
    n = len(me.vertices)
    fid = np.empty(n, np.float32)
    a.data.foreach_get("value", fid)
    up = np.empty(n * 3, np.float32)
    me.attributes["fin_up"].data.foreach_get("vector", up)
    bs = np.empty(n * 3, np.float32)
    me.attributes["fin_base"].data.foreach_get("vector", bs)
    return np.round(fid).astype(np.int64), bl_to_gl(up.reshape(-1, 3).astype(np.float64)), bl_to_gl(bs.reshape(-1, 3).astype(np.float64))


def fin_weights(P, W, fd):
    """Each hackle fin moves with the skin it grows from: its vertices copy the weights of the body vertex nearest
    the skin point over the fin's base (heat weights inside the body are meaningless)."""
    fid, _, base = fd
    fin = fid > 0
    if not fin.any():
        return W
    W = W.copy()
    body_idx = np.nonzero(~fin)[0]
    Pb = P[body_idx]
    for f in np.unique(fid[fin]):
        vs = np.nonzero(fid == f)[0]
        b = base[vs[0]]
        j = body_idx[int(np.argmin(np.linalg.norm(Pb - b, axis=1)))]
        W[vs] = W[j]
    return W


def body_weights(body, J, L, contract, smooth_iters=2):
    names, W = heat_weights(body, J, contract)
    P = bl_to_gl(bl.verts_np(body.data))
    n = len(P)
    col = {nm: i for i, nm in enumerate(names)}
    # unweighted vertices: nearest segment fallback
    seg = _segments(J)
    empty = W.sum(1) < 1e-6
    if np.any(empty):
        D = np.stack([_seg_dist(P[empty], a, b)[0] for (a, b) in seg.values()], 1)
        W[np.nonzero(empty)[0], D.argmin(1)] = 1.0
    # side gating: no left-limb weights on the right side and vice versa
    for nm, i in col.items():
        if nm.endswith("_L"):
            W[P[:, 0] < -0.006, i] = 0
        elif nm.endswith("_R"):
            W[P[:, 0] > 0.006, i] = 0
    # head region belongs to the head (heat diffusion leaks neck into the face)
    head_c = np.array([0.0, 0.335, 0.25])
    dh = np.linalg.norm((P - head_c) * np.array([1.0, 1.0, 1.0]), axis=1)
    face = np.clip((0.062 - dh) / 0.02, 0, 1) * (P[:, 2] > 0.2)
    others = [i for nm, i in col.items() if nm not in ("head",) and not nm.startswith("ear_")]
    W[:, others] *= (1 - face)[:, None]
    W[:, col["head"]] += face
    # ears: near-rigid
    for s in ("L", "R"):
        we = ear_weight(P, L, s)
        W *= (1 - we)[:, None]
        W[:, col["ear_" + s]] = we + W[:, col["ear_" + s]] * 0
    # normalise
    S = W.sum(1, keepdims=True)
    S[S == 0] = 1
    W = W / S
    # smooth a little over the surface (keeps legs separate: diffusion follows the mesh)
    rows, cols = bl.vertex_neighbors_matrix(body.data)
    W = bl.laplacian_smooth_values(W, rows, cols, n, iters=smooth_iters, lam=0.45)   # denser meshes need more passes
    # jaw: hard split along the slot
    wj = jaw_weight(P, L)
    W *= (1 - wj)[:, None]
    names = names + ["jaw"]
    W = np.concatenate([W, wj[:, None]], 1)
    # the runtime's limb falloff (src/render/cat/cast.ts limitLimbWeights), baked here so lab and game
    # deform alike; the export flags the primitive (extras.limbWeightsLimited) so the runtime skips it
    W = limit_limb_weights(P, W, names, J)
    W = brisket_weights(P, W, names)
    # and the weights over the chest front are smoothed once more along the surface, so the hand-over from the
    # raised forelegs to the chest is spread over several rows of facets (a steep step folded into a crease)
    reg = brisket_region(P)[:, None]
    W = W * (1 - reg) + bl.laplacian_smooth_values(W, rows, cols, n, iters=8, lam=0.5) * reg
    fd = fin_data(body)
    if fd is not None:
        W = fin_weights(P, W, fd)
    # top-4 influences, renormalise
    idx = np.argsort(-W, axis=1)[:, 4:]
    np.put_along_axis(W, idx, 0.0, axis=1)
    W[W < 0.01] = 0
    S = W.sum(1, keepdims=True)
    S[S == 0] = 1
    W = W / S
    assign_groups(body, names, W)
    return names, W


# [bone, segment end, parent that inherits, r0 (full weight), r1 (no weight)] in metres: same table as
# limitLimbWeights in src/render/cat/cast.ts (keep the two in step)
LIMB_RULES = [(b + s, e + s, par, r0, r1) for s in ("_L", "_R")
              for b, e, par, r0, r1 in (("scapula", "upperarm", "chest", 0.03, 0.055),
                                        ("upperarm", "forearm", "chest", 0.034, 0.058),
                                        ("thigh", "shin", "pelvis", 0.042, 0.068))]


def brisket_region(P):
    """0..1 mask of the chest front between the forelegs (the brisket), from the elbows up under the chain: its top
    used to stop at y 0.245, and the raised forelegs' full weights above that line folded a horizontal crease across
    the chest in the finisher wind-up (cats2 review, 6317-6750 ms); it now fades out over the throat."""
    y, z = P[:, 1], P[:, 2]
    return np.clip((y - 0.095) / 0.025, 0, 1) * np.clip((0.290 - y) / 0.045, 0, 1) * np.clip((z - 0.09) / 0.03, 0, 1)


def brisket_weights(P, W, names):
    """The brisket between the forelegs follows the chest: the scapula, upper-arm and forearm weights fade out toward
    the midline of the chest front (full at |x| >= 4 cm, none within 10 mm; the heat weights left 0.2-0.33 of each
    forearm on the midline), so two raised forelegs (the finisher wind-up) no longer both pull the middle of the chest
    and crumple it."""
    col = {nm: i for i, nm in enumerate(names)}
    if "chest" not in col:
        return W
    W = W.copy()
    x = np.abs(P[:, 0])
    region = brisket_region(P)
    # the chest front within 3 cm of the midline follows the chest alone: the wind-up swings an upper arm through
    # 150 degrees, and any share of it on the brisket folded a fan of vertical pleats (linear blend skinning
    # collapses a vertex between two so different rotations); the hand-over sits at the leg's own front instead
    keep = np.clip((x - 0.030) / 0.026, 0.0, 1.0)
    keep = keep * keep * (3 - 2 * keep)
    keep = 1 - region * (1 - keep)
    for s in ("_L", "_R"):
        for b in ("scapula" + s, "upperarm" + s, "forearm" + s):
            if b in col:
                shed = W[:, col[b]] * (1 - keep)
                W[:, col[b]] -= shed
                W[:, col["chest"]] += shed
    return W


def limit_limb_weights(P, W, names, J):
    """Fade each limb bone's weight out beyond its limb radius (distance to the bone segment in bind
    pose) and hand the shed weight to the parent body bone."""
    col = {nm: i for i, nm in enumerate(names)}
    W = W.copy()
    for b, e, par, r0, r1 in LIMB_RULES:
        if b not in col or par not in col:
            continue
        d, _ = _seg_dist(P, J[b], J[e])
        keep = np.clip((r1 - d) / (r1 - r0), 0.0, 1.0)
        shed = W[:, col[b]] * (1 - keep)
        W[:, col[b]] -= shed
        W[:, col[par]] += shed
    return W


def assign_groups(ob, names, W):
    for j, nm in enumerate(names):
        col = W[:, j]
        nz = np.nonzero(col > 0)[0]
        if len(nz) == 0:
            continue
        vg = ob.vertex_groups.get(nm) or ob.vertex_groups.new(name=nm)
        q = np.round(col[nz], 3)
        for val in np.unique(q):
            vg.add(nz[q == val].tolist(), float(val), "REPLACE")


def bind(ob, rig):
    m = ob.modifiers.new("Armature", "ARMATURE")
    m.object = rig
    m.use_vertex_groups = True
    ob.parent = None


# ----------------------------------------------------------------------------- shape keys

def _fall(d, r):
    t = np.clip(1 - (d / r) ** 2, 0, 1)
    return t * t


def _ell_fall(P, c, r):
    q = (P - c) / np.asarray(r)
    d = np.sqrt((q * q).sum(1))
    t = np.clip(1 - d * d, 0, 1)
    return t * t


def vertex_normals_gl(ob):
    me = ob.data
    nn = np.empty(len(me.vertices) * 3, np.float32)
    try:
        me.vertex_normals.foreach_get("vector", nn)
    except AttributeError:
        me.vertices.foreach_get("normal", nn)
    return bl_to_gl(nn.reshape(-1, 3).astype(np.float64))


MORPH_NAMES = ("cheek_puff_L", "cheek_puff_R", "snarl", "mouth_wu", "smug", "brow_angry", "brow_up", "nose_wrinkle", "hackles",
               "smug_L")


def _polyline_closest(P, pts):
    """Closest point on a polyline for each P: (point (N,3), arc length (N,))."""
    best_d = np.full(len(P), np.inf)
    best_q = np.zeros_like(P)
    best_s = np.zeros(len(P))
    acc = 0.0
    for a, b in zip(pts[:-1], pts[1:]):
        ab = b - a
        L2 = max(float(ab @ ab), 1e-12)
        t = np.clip(((P - a) @ ab) / L2, 0.0, 1.0)
        q = a + t[:, None] * ab
        d = np.linalg.norm(P - q, axis=1)
        m = d < best_d
        best_d[m], best_q[m], best_s[m] = d[m], q[m], acc + t[m] * math.sqrt(L2)
        acc += math.sqrt(L2)
    return best_q, best_s, best_d


def hackles_key(body, P, N, J):
    """'hackles' (fight, art 02): the fur stands up along the spine and the tail. The fins hidden in the back
    (fighters) stand up and out, the back's fur lifts a little, the tail puffs into a bottle brush (its locks
    move out furthest, so the outline gets spikier). Zero everywhere at rest."""
    from .anatomy import TAIL_NAMES, catmull_rom
    d = np.zeros_like(P)
    fd = fin_data(body)
    fin = np.zeros(len(P), bool)
    if fd is not None:
        fid, up, _ = fd
        fin = fid > 0
        d[fin] = up[fin] - P[fin]
    # the tail puffs out from its curve, from nothing at the root to full by tail_2
    Tj = [J[n] for n in TAIL_NAMES]
    Tj = Tj[:-1] + [Tj[-1] + normalize(Tj[-1] - Tj[-2]) * 0.010]
    pts = catmull_rom(Tj, 8)
    q, sl, dist = _polyline_closest(P, pts)
    wt = np.clip(sl / 0.05, 0.0, 1.0) * (dist < 0.115) * (P[:, 2] < -0.200) * ~fin
    wt = wt * wt * (3 - 2 * wt)
    d += (P - q) * (0.30 * wt)[:, None]
    # the back's fur lifts (withers to croup, top of the body)
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    band = np.clip(1.0 - np.abs(x) / 0.055, 0.0, 1.0) * np.clip((N[:, 1] - 0.15) / 0.35, 0.0, 1.0)
    band = band * np.clip((z + 0.215) / 0.04, 0.0, 1.0) * np.clip((0.175 - z) / 0.04, 0.0, 1.0) * (y > 0.2) * ~fin
    d += N * (0.0035 * band)[:, None]
    return d


def shape_keys(body, L, J):
    """Author the contract morph targets as displacement fields (glTF space)."""
    P = bl_to_gl(bl.verts_np(body.data))
    N = vertex_normals_gl(body)
    H, n_s, f_s = L["slot_H"], L["slot_n"], L["slot_f"]
    rel = P - H
    b = rel @ f_s
    x = P[:, 0]
    from .anatomy import slot_drop_at
    a = rel @ n_s + slot_drop_at(L, x, b)       # cats4: the flews belong to the upper lip
    upper = np.clip(a / 0.0015, 0, 1)            # above the lip line
    lower = np.clip(-a / 0.0015, 0, 1)
    keys = {}

    # cheek puff (gum wad): bulge outward around the cheek socket
    for s, side in ((1, "L"), (-1, "R")):
        c = np.array([s * 0.060, 0.307, 0.262])
        w = _ell_fall(P, c, (0.034, 0.030, 0.036)) * np.clip((s * x - 0.010) / 0.012, 0, 1)
        out = normalize(np.array([s * 1.0, -0.15, 0.25]))
        dirv = 0.55 * N + 0.45 * out[None, :]
        dirv /= np.linalg.norm(dirv, axis=1, keepdims=True)
        keys["cheek_puff_" + side] = dirv * (0.0140 * w)[:, None]

    # snarl: upper lip lifts over the fangs, nose wrinkles, lower lip drops a touch
    lip = _ell_fall(P, np.array([0.0, 0.302, 0.300]), (0.040, 0.020, 0.028)) * upper * (b > 0.030)
    over_fang = np.exp(-((np.abs(x) - 0.0125) / 0.0095) ** 2)
    lift = np.clip(lip * 1.6, 0, 1) * (0.3 + 0.7 * over_fang)
    d = np.zeros_like(P)
    d += n_s[None, :] * (0.0070 * lift)[:, None]       # the upper lip curls up off the fangs (art 03) ...
    d += -f_s[None, :] * (0.0022 * lift)[:, None]      # ... and back, baring the gum
    nose = _ell_fall(P, np.array([0.0, 0.340, 0.302]), (0.018, 0.016, 0.018))
    d += np.array([0, -0.0018, -0.0010])[None, :] * nose[:, None]
    low = _ell_fall(P, np.array([0.0, 0.290, 0.294]), (0.030, 0.014, 0.022)) * lower
    d += -n_s[None, :] * (0.0022 * low)[:, None]
    keys["snarl"] = d

    # mouth_wu: lips purse forward and gather toward the middle
    m = np.clip(_ell_fall(P, np.array([0.0, 0.298, 0.300]), (0.036, 0.022, 0.030)) * 1.4, 0, 1) * (b > 0.03)
    d = np.zeros_like(P)
    d[:, 0] = -x * 0.36 * m
    d += f_s[None, :] * (0.0058 * m)[:, None]
    d += n_s[None, :] * (np.where(a > 0, -0.0008, 0.0010) * m)[:, None]
    keys["mouth_wu"] = d

    # smug: right corner (cat's right = -X) up and back, right cheek raised; left corner down a hair
    cR = L["mouth_corner_R"]
    wR = _ell_fall(P, cR, (0.020, 0.016, 0.020))
    wcheek = _ell_fall(P, np.array([-0.04, 0.318, 0.258]), (0.024, 0.018, 0.024))
    cL = L["mouth_corner_L"]
    wL = _ell_fall(P, cL, (0.014, 0.012, 0.014))
    d = np.zeros_like(P)
    wR = np.clip(wR * 1.5, 0, 1)
    d += np.array([-0.0012, 0.0062, -0.0016])[None, :] * wR[:, None]
    d += np.array([-0.0010, 0.0034, 0.0006])[None, :] * wcheek[:, None]
    d += np.array([0.0, -0.0018, 0.0])[None, :] * wL[:, None]
    keys["smug"] = d
    # smug_L (cats3, appended after hackles): the same smirk on the cat's left corner (+X), the corner nearer the
    # camera when Cash faces Mango (stage left); the right corner drops a hair
    wL2 = np.clip(_ell_fall(P, cL, (0.020, 0.016, 0.020)) * 1.5, 0, 1)
    wcheek2 = _ell_fall(P, np.array([0.04, 0.318, 0.258]), (0.024, 0.018, 0.024))
    wR2 = _ell_fall(P, cR, (0.014, 0.012, 0.014))
    d = np.zeros_like(P)
    d += np.array([0.0012, 0.0062, -0.0016])[None, :] * wL2[:, None]
    d += np.array([0.0010, 0.0034, 0.0006])[None, :] * wcheek2[:, None]
    d += np.array([0.0, -0.0018, 0.0])[None, :] * wR2[:, None]
    keys["smug_L"] = d

    # brows: ridge above each eye window
    dA = np.zeros_like(P)
    dU = np.zeros_like(P)
    for s, side in ((1, "L"), (-1, "R")):
        E = L["eye_c_" + side]
        c = L["brow_" + side] + np.array([0, 0.0010, 0.008])
        w = np.clip(_ell_fall(P, c, (0.030, 0.019, 0.026)) * 1.6, 0, 1) * np.clip((P[:, 1] - (E[1] + 0.004)) / 0.004, 0, 1)
        inner = np.clip(1.25 - (s * x - 0.004) / 0.030, 0.35, 1.0)   # inner end moves most
        dA += (np.array([0, -0.0058, 0.0016])[None, :] * (w * inner)[:, None])
        dA[:, 0] += -s * 0.0022 * w * inner
        dU += (np.array([0, 0.0056, 0.0006])[None, :] * (w * (0.6 + 0.4 * inner))[:, None])
        dU[:, 0] += s * 0.0010 * w
    keys["brow_angry"] = dA
    keys["brow_up"] = dU

    # nose wrinkle: bridge compresses with two ridges
    w = np.clip(_ell_fall(P, np.array([0.0, 0.343, 0.298]), (0.019, 0.018, 0.018)) * 1.5, 0, 1)
    ridge = np.sin((P[:, 1] - 0.334) / 0.0065 * math.pi)
    d = np.array([0, -0.0022, -0.0008])[None, :] * w[:, None] + N * (0.0013 * ridge * w)[:, None]
    keys["nose_wrinkle"] = d

    keys["hackles"] = hackles_key(body, P, N, J)

    # write shape keys (contract order)
    if body.data.shape_keys is None:
        body.shape_key_add(name="Basis", from_mix=False)
    base = bl.verts_np(body.data)
    for name in MORPH_NAMES:
        sk = body.shape_key_add(name=name, from_mix=False)
        sk.value = 0.0
        co = base + gl_to_bl(keys[name])
        sk.data.foreach_set("co", np.ascontiguousarray(co, np.float32).ravel())
    return keys
