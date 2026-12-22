"""Designed planes on the decimated body: cluster -> variational refinement -> flatten -> one normal per plane.

The decimated mesh is grouped into planar regions (greedy seeds, then VSA Lloyd iterations so each region
is a compact, convex-ish plane), the vertices are relaxed onto their regions' planes (plane borders become
the straight intersection lines of neighbouring planes), and every face corner gets its region's plane
normal as a custom split normal. Exported with normals, each region then shades as ONE flat facet with a
crisp border, instead of every triangle shading on its own (the "crumpled foil" look). The labels are kept
in the face attribute `region` so the exporter post-process can rebuild per-plane morph normals.
"""
import numpy as np

from . import anatomy, bl, facets, paint
from .contract import bl_to_gl, gl_to_bl

HEAD_C = np.array([0.0, 0.338, 0.25])
HEAD_R = np.array([0.075, 0.075, 0.08])

# (angle deg, area cap m^2) of the greedy seeds; VSA then reshapes the regions
ZONES = {
    "body": (28.0, 0.0080),
    "head": (16.0, 0.00060),
    "face": (10.0, 0.00020),
    "paws": (18.0, 0.00040),
}
# merge neighbours closer than (deg) while the merged plane stays below (m^2)
MERGE = {
    "body": (11.0, 0.0110),
    "head": (8.0, 0.00080),
    "face": (6.0, 0.00025),
    "paws": (9.0, 0.00050),
}
# max vertex displacement while flattening (m)
CAPS = {"body": 0.008, "head": 0.0016, "paws": 0.0022}

# Hero cats (mango.glb, cash.glb): small facets on rounded volumes, like the concept's "low-poly sculpt" (art 02,
# 03, 08, 12: body facets 2-3 cm across, the face 5-8 mm). The regions are capped at a few square centimetres,
# the flatten barely moves the surface, and the shading comes from smooth normals (set_smooth_normals) that the
# runtime blends with the true facet normal, so the planes read as a crisp gem texture inside soft gradients.
HERO_ZONES = {
    "body": (16.0, 0.0013),
    "head": (10.0, 0.00016),
    "face": (7.0, 0.00006),
    "paws": (11.0, 0.00012),
}
HERO_MERGE = {
    "body": (5.0, 0.0015),
    "head": (3.5, 0.00019),
    "face": (2.5, 0.00007),
    "paws": (3.5, 0.00014),
}
HERO_CAPS = {"body": 0.0030, "head": 0.0008, "paws": 0.0010}


def zones(cen):
    head = (np.linalg.norm((cen - HEAD_C) / HEAD_R, axis=1) < 1.0) & (cen[:, 2] > 0.17)
    face = head & (cen[:, 2] > 0.255)
    paws = cen[:, 1] < 0.04
    return head, face, paws


def planarize_body(ob, L, zones_cfg=None, caps=None, vsa_iters=12, flat_iters=5, lam=0.08, merge_cfg=None):
    zc = dict(ZONES, **(zones_cfg or {}))
    cp = dict(CAPS, **(caps or {}))
    mg = dict(MERGE, **(merge_cfg or {}))
    me = ob.data
    P = bl_to_gl(bl.verts_np(me))
    T = bl.tris_np(me).astype(np.int64)
    _, _, cen = facets.face_data(P, T)
    head, face, paws = zones(cen)
    ang = np.full(len(T), zc["body"][0])
    amax = np.full(len(T), zc["body"][1])
    ang[head], amax[head] = zc["head"]
    ang[face], amax[face] = zc["face"]
    ang[paws], amax[paws] = zc["paws"]
    seed = facets.cluster(P, T, ang, amax, symmetric=True)
    before = facets.cluster_stats(P, T, seed)
    # tighter planes on the face (the normal term weighs more there), looser on the body
    wgt = np.ones(len(T))
    wgt[head] = 1.6
    wgt[face] = 2.4
    label = facets.vsa(P, T, seed, iters=vsa_iters, lam=lam, weight=wgt, symmetric=True) if vsa_iters else seed
    # remove low-contrast borders (they cannot be straightened), then let the planes settle again
    mdeg = np.full(len(T), mg["body"][0])
    marea = np.full(len(T), mg["body"][1])
    mdeg[head], marea[head] = mg["head"]
    mdeg[face], marea[face] = mg["face"]
    mdeg[paws], marea[paws] = mg["paws"]
    label, merged = facets.merge_regions(P, T, label, mdeg, marea, symmetric=True)
    if vsa_iters:
        label = facets.vsa(P, T, label, iters=max(2, vsa_iters // 2), lam=lam, weight=wgt, symmetric=True)
    vsa_stats = facets.cluster_stats(P, T, label)
    vsa_stats["merged"] = merged
    # locks: eye windows and mouth slot stay put (the eyeball / lid / teeth meshes fit them)
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    win = np.minimum(anatomy.Almond(L, "L").fn(x, y, z), anatomy.Almond(L, "R").fn(x, y, z))
    lock = paint.sstep(0.0015, 0.005, win)
    rel = P - L["slot_H"]
    sa, sb = rel @ L["slot_n"], rel @ L["slot_f"]
    near_slot = (np.abs(sa) < L["slot_t"] / 2 + 0.004) & (np.abs(x) < L["slot_w"] + 0.006) & (sb > L["slot_back"] - 0.004)
    lock = np.where(near_slot, 0.0, lock)
    vh = (np.linalg.norm((P - HEAD_C) / HEAD_R, axis=1) < 1.0) & (z > 0.17)
    cap = np.where(vh, cp["head"], np.where(y < 0.04, cp["paws"], cp["body"]))
    P2 = facets.flatten_ls(P, T, label, lock=lock, cap=cap, iters=flat_iters)
    bl.set_verts(me, gl_to_bl(P2))
    after = facets.cluster_stats(P2, T, label)
    cc = gl_to_bl(facets.cluster_centroids(P2, T, label))
    a = me.attributes.get("cc") or me.attributes.new("cc", "FLOAT_VECTOR", "FACE")
    a.data.foreach_set("vector", np.ascontiguousarray(cc, np.float32).ravel())
    r = me.attributes.get("region") or me.attributes.new("region", "INT", "FACE")
    r.data.foreach_set("value", np.ascontiguousarray(label, np.int32))
    moved = np.linalg.norm(P2 - P, axis=1)
    Nc, _, Ac = facets.region_planes(P2, T, label)
    big = np.sort(Ac)[::-1]
    return {"seed": before, "vsa": vsa_stats, "after": after, "max_move_mm": round(float(moved.max()) * 1000, 2),
            "mean_move_mm": round(float(moved.mean()) * 1000, 3),
            "regions_head": int(len(np.unique(label[head]))), "regions_body": int(len(np.unique(label[~head]))),
            "largest_cm2": [round(float(v) * 1e4, 1) for v in big[:5]]}


def region_labels(me):
    r = me.attributes.get("region")
    lab = np.empty(len(me.polygons), np.int32)
    r.data.foreach_get("value", lab)
    return lab.astype(np.int64)


def set_region_normals(ob):
    """Custom split normals: every corner of a face gets its region's plane normal (symmetric planes exact)."""
    me = ob.data
    P = bl_to_gl(bl.verts_np(me))
    T = bl.tris_np(me).astype(np.int64)
    label = region_labels(me)
    _, _, cen = facets.face_data(P, T)
    Nc, Cc, _ = facets.region_planes(P, T, label)
    Nc, _ = facets.symmetrize_planes(Nc, Cc, label, cen)
    fn = gl_to_bl(Nc[label])
    me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), bool))
    ln = np.repeat(fn, 3, axis=0)
    me.normals_split_custom_set(ln.tolist())
    me.update()
    return Nc, label


def region_normal_attr(ob, name="cn"):
    """FACE attribute with the region plane normal (Blender coords), baked for the painter."""
    me = ob.data
    P = bl_to_gl(bl.verts_np(me))
    T = bl.tris_np(me).astype(np.int64)
    label = region_labels(me)
    _, _, cen = facets.face_data(P, T)
    Nc, Cc, _ = facets.region_planes(P, T, label)
    Nc, _ = facets.symmetrize_planes(Nc, Cc, label, cen)
    a = me.attributes.get(name) or me.attributes.new(name, "FLOAT_VECTOR", "FACE")
    a.data.foreach_set("vector", np.ascontiguousarray(gl_to_bl(Nc[label]), np.float32).ravel())


def set_smooth_normals(ob, sharp_deg=62.0):
    """Smooth shading normals for the hero cats: every face smooth, edges sharper than `sharp_deg` (ear rims,
    the mouth slot lips, the eye-window rims) split. The runtime blends these with the true facet normal of the
    deformed triangle (src/render/cat/facets.ts), so the volumes shade round and the planes stay visible.
    Returns the number of sharp edges."""
    import bmesh
    me = ob.data
    me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), bool))
    me.update()
    bm = bmesh.new()
    bm.from_mesh(me)
    lim = np.radians(sharp_deg)
    n = 0
    for e in bm.edges:
        sharp = (not e.is_manifold) or e.calc_face_angle(0.0) > lim
        e.smooth = not sharp
        n += int(sharp)
    bm.to_mesh(me)
    bm.free()
    if hasattr(me, "free_normals_split"):
        me.free_normals_split()
    me.update()
    return n
