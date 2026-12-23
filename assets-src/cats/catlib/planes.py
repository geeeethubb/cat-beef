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
    near_slot = (np.abs(sa) < L["slot_t"] / 2 + 0.004) & (np.abs(x) < anatomy.slot_w_at(L, sb) + 0.006) & (sb > L["slot_back"] - 0.004)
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


# ----------------------------------------------------------------------------- designed planes (cats3)

# The hero cats' designed planes (build.py --hero_mesh designed): the decimated body is cut into the concept's
# anatomy-aligned crisp planes (art 02, 03, 08, 12), counted on the art: torso and shoulder planes 3-20 cm2
# (median about 6), limb planes 3-5 cm2 (three across a forearm, two or three along it), the head 1.5-3 cm2,
# the muzzle, eyes and nose 0.5-1 cm2, a toe about 1 cm2. VSA with a weak compactness term lets the planes run
# along the limbs and round the ribs (the L2,1 metric follows the directions of least curvature), the merge
# removes borders too faint to read, the flatten makes every plane flat with straight borders, and each plane
# gets ONE normal (set_plane_normals), averaged with its neighbours only across soft anatomical turns.
# Per zone: (seed angle deg, seed area cap m2, merge deg, merged area cap m2, VSA normal weight, flatten cap m)
DESIGN_ZONES = {
    "torso": (24.0, 0.00120, 9.0, 0.00140, 1.0, 0.0040),
    "limbs": (20.0, 0.00060, 8.0, 0.00070, 1.0, 0.0028),
    "tail": (22.0, 0.00080, 8.0, 0.00100, 1.0, 0.0035),
    "head": (18.0, 0.00030, 7.0, 0.00035, 1.2, 0.0012),
    "face": (16.0, 0.00010, 6.0, 0.00012, 1.4, 0.0008),
    "paws": (16.0, 0.00014, 6.0, 0.00016, 1.2, 0.0014),
}
# planes smaller than this fraction of their zone's merged-area cap join their flattest neighbour (slivers left
# where the seeds met)
DESIGN_MIN_FRAC = 0.22
ZONE_NAMES = ("torso", "limbs", "tail", "head", "face", "paws")


def _tail_zone(cen, J):
    """Faces on the tail: near the tail curve, past its root."""
    T = [J[n] for n in anatomy.TAIL_NAMES]
    pts = anatomy.catmull_rom(T, 6)
    best = np.full(len(cen), np.inf)
    bs = np.zeros(len(cen))
    sl = np.concatenate([[0.0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))])
    for i in range(len(pts) - 1):
        a, d = pts[i], pts[i + 1] - pts[i]
        ln = float(np.linalg.norm(d))
        t = np.clip((cen - a) @ (d / ln), 0.0, ln)
        q = a + t[:, None] * (d / ln)
        d2 = ((cen - q) ** 2).sum(1)
        m = d2 < best
        best[m] = d2[m]
        bs[m] = sl[i] + t[m]
    return (np.sqrt(best) < 0.075) & (bs > 0.012) & (cen[:, 2] < -0.20)


def design_zone_ids(cen, J):
    """Zone index (ZONE_NAMES) of every face centroid (glTF)."""
    head, face, paws = zones(cen)
    tail = _tail_zone(cen, J) & ~head
    limbs = (cen[:, 1] < 0.135) & ~paws & ~head & ~tail
    z = np.zeros(len(cen), np.int64)
    z[limbs] = 1
    z[tail] = 2
    z[head] = 3
    z[face] = 4
    z[paws] = 5
    return z


def _region_adjacency(V, T, label):
    """(region a, region b, shared border length) for every pair of neighbouring regions."""
    e = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]])
    f = np.tile(np.arange(len(T)), 3)
    es = np.sort(e, axis=1)
    key = es[:, 0] * (int(T.max()) + 1) + es[:, 1]
    o = np.argsort(key, kind="stable")
    ks, fs, eo = key[o], f[o], es[o]
    same = ks[1:] == ks[:-1]
    fa, fb = fs[:-1][same], fs[1:][same]
    ea = eo[:-1][same]
    la, lb = label[fa], label[fb]
    diff = la != lb
    ln = np.linalg.norm(V[ea[diff, 0]] - V[ea[diff, 1]], axis=1)
    a = np.minimum(la[diff], lb[diff])
    b = np.maximum(la[diff], lb[diff])
    K = int(label.max()) + 1
    pk = a * K + b
    u, inv = np.unique(pk, return_inverse=True)
    L = np.bincount(inv.ravel(), ln, len(u))
    return u // K, u % K, L


def _wquant(v, w, q):
    o = np.argsort(v)
    cw = np.cumsum(w[o])
    return float(v[o][min(len(v) - 1, int(np.searchsorted(cw, q * cw[-1])))])


def design_stats(V, T, label, zid):
    """Plane counts and areas per zone, and the dihedral angles between neighbouring planes (border-length
    weighted): the numbers the README compares with the concept's planes."""
    Nc, Cc, Ac = facets.region_planes(V, T, label)
    K = len(Ac)
    # a plane's zone: the zone holding most of its area
    _, area, _ = facets.face_data(V, T)
    za = np.zeros((K, len(ZONE_NAMES)))
    np.add.at(za, (label, zid), area)
    rz = za.argmax(1)
    out = {"planes": int(K), "tris": int(len(T))}
    for i, name in enumerate(ZONE_NAMES):
        m = rz == i
        if not m.any():
            continue
        A = Ac[m] * 1e4
        out[name] = {"planes": int(m.sum()), "area_cm2_median": round(float(np.median(A)), 2),
                     "p10": round(float(np.percentile(A, 10)), 2), "p90": round(float(np.percentile(A, 90)), 2),
                     "total_cm2": round(float(A.sum()), 1)}
    a, b, L = _region_adjacency(V, T, label)
    ang = np.degrees(np.arccos(np.clip((Nc[a] * Nc[b]).sum(1), -1.0, 1.0)))
    out["dihedral_deg"] = {"median": round(_wquant(ang, L, 0.5), 1), "p10": round(_wquant(ang, L, 0.1), 1),
                           "p90": round(_wquant(ang, L, 0.9), 1), "pairs": int(len(ang))}
    for i, name in enumerate(ZONE_NAMES):
        m = (rz[a] == i) & (rz[b] == i)
        if m.sum() > 5:
            out[name]["dihedral_median"] = round(_wquant(ang[m], L[m], 0.5), 1)
    return out


def absorb_small(V, T, label, min_area):
    """Merge every plane smaller than its faces' min_area (per face, the largest applies) into the neighbour whose
    plane is closest in angle (ties: the longer border). Smallest first; returns (labels, merges)."""
    n, area, _ = facets.face_data(V, T)
    K = int(label.max()) + 1
    Nr = np.zeros((K, 3))
    np.add.at(Nr, label, n * area[:, None])
    Ar = np.bincount(label, area, K)
    lim = np.zeros(K)
    np.maximum.at(lim, label, min_area)
    a, b, Lb = _region_adjacency(V, T, label)
    nbrs = [dict() for _ in range(K)]
    for i, j, l in zip(a.tolist(), b.tolist(), Lb.tolist()):
        nbrs[i][j] = nbrs[i].get(j, 0.0) + l
        nbrs[j][i] = nbrs[j].get(i, 0.0) + l
    parent = list(range(K))

    def find(r):
        while parent[r] != r:
            parent[r] = parent[parent[r]]
            r = parent[r]
        return r
    done = 0
    for r in np.argsort(Ar).tolist():
        if parent[r] != r or Ar[r] >= lim[r]:
            continue
        best, key = -1, None
        nr = Nr[r] / (np.linalg.norm(Nr[r]) + 1e-20)
        for q, l in nbrs[r].items():
            q = find(q)
            if q == r:
                continue
            nq = Nr[q] / (np.linalg.norm(Nr[q]) + 1e-20)
            k = (-float(nr @ nq), -l)
            if key is None or k < key:
                best, key = q, k
        if best < 0:
            continue
        parent[r] = best
        Nr[best] += Nr[r]
        Ar[best] += Ar[r]
        for q, l in nbrs[r].items():
            if q != best:
                nbrs[best][q] = nbrs[best].get(q, 0.0) + l
                nbrs[q][best] = nbrs[q].get(best, 0.0) + l
        done += 1
    root = np.array([find(i) for i in range(K)])
    _, out = np.unique(root[label], return_inverse=True)
    return out.ravel(), done


def design_planes(ob, L, J, cfg=None, vsa_iters=10, lam=0.03, flat_iters=5):
    """Cut the decimated hero body into designed planes (DESIGN_ZONES): seeds -> VSA -> merge -> VSA -> flatten.
    Not mirrored (the hero decimation is not symmetric). Writes the face attributes `region` (plane id) and `cc`
    (plane centroid, the painter's per-plane value) and returns design_stats plus the flatten moves."""
    cz = dict(DESIGN_ZONES, **(cfg or {}))
    me = ob.data
    P = bl_to_gl(bl.verts_np(me))
    T = bl.tris_np(me).astype(np.int64)
    _, _, cen = facets.face_data(P, T)
    zid = design_zone_ids(cen, J)
    tab = np.array([cz[n] for n in ZONE_NAMES], np.float64)
    ang, amax, mdeg, marea, wgt, capz = (tab[zid, i] for i in range(6))
    seed = facets.cluster(P, T, ang, amax, symmetric=False)
    label = facets.vsa(P, T, seed, iters=vsa_iters, lam=lam, weight=wgt, symmetric=False)
    label, merged = facets.merge_regions(P, T, label, mdeg, marea, symmetric=False)
    label = facets.vsa(P, T, label, iters=max(2, vsa_iters // 2), lam=lam, weight=wgt, symmetric=False)
    label, absorbed = absorb_small(P, T, label, marea * DESIGN_MIN_FRAC)
    # locks: the eye windows and the mouth slot stay put (eyeballs, lids and teeth fit them)
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    win = np.minimum(anatomy.Almond(L, "L").fn(x, y, z), anatomy.Almond(L, "R").fn(x, y, z))
    lock = paint.sstep(0.0015, 0.005, win)
    rel = P - L["slot_H"]
    sa, sb = rel @ L["slot_n"], rel @ L["slot_f"]
    near_slot = (np.abs(sa) < L["slot_t"] / 2 + 0.004) & (np.abs(x) < anatomy.slot_w_at(L, sb) + 0.006) & (sb > L["slot_back"] - 0.004)
    lock = np.where(near_slot, 0.0, lock)
    vcap = np.full(len(P), np.inf)
    np.minimum.at(vcap, T.ravel(), np.repeat(capz, 3))
    P2 = facets.flatten_ls(P, T, label, lock=lock, cap=vcap, iters=flat_iters, sym_planes=False)
    bl.set_verts(me, gl_to_bl(P2))
    cc = gl_to_bl(facets.cluster_centroids(P2, T, label))
    a = me.attributes.get("cc") or me.attributes.new("cc", "FLOAT_VECTOR", "FACE")
    a.data.foreach_set("vector", np.ascontiguousarray(cc, np.float32).ravel())
    r = me.attributes.get("region") or me.attributes.new("region", "INT", "FACE")
    r.data.foreach_set("value", np.ascontiguousarray(label, np.int32))
    moved = np.linalg.norm(P2 - P, axis=1)
    st = design_stats(P2, T, label, zid)
    st.update({"merged": int(merged), "absorbed": int(absorbed), "max_move_mm": round(float(moved.max()) * 1000, 2),
               "mean_move_mm": round(float(moved.mean()) * 1000, 3)})
    return st


# soft-normal zones, mirrored in x: (centre, radii, soft_deg). The armpits and the inner forelegs fold when the
# finisher's paw goes up past 140 degrees (attract seed 7, 6317-6750 ms): there a crisp plane border shaded as a
# dark vertical pleat on the chest, so their planes meet with smooth normals up to 40 degrees
SOFT_ZONES = (((0.040, 0.150, 0.140), (0.030, 0.060, 0.050), 40.0),
              # V2 (ART.md: selective smooth normals on the cheeks, the sternum and the ankle transitions; the
              # ears and the brow keep their planes): the breastbone and the throat turn as one curved chest
              # instead of abrupt planes and a straight neck-to-chest seam, the cheeks round into the muzzle, the
              # wrists and the hind ankles flow into the paws
              ((0.000, 0.190, 0.195), (0.034, 0.070, 0.042), 34.0),
              ((0.000, 0.258, 0.225), (0.034, 0.032, 0.040), 30.0),
              ((0.044, 0.310, 0.248), (0.022, 0.022, 0.028), 26.0),
              ((0.056, 0.042, 0.128), (0.022, 0.024, 0.026), 30.0),
              ((0.050, 0.030, -0.168), (0.022, 0.024, 0.030), 30.0))


def soft_zone_deg(P, soft_deg, zones=SOFT_ZONES):
    """Per-vertex soft angle: soft_deg, raised to a zone's angle inside its ellipsoid (smooth falloff)."""
    deg = np.full(len(P), float(soft_deg))
    for c, r, zdeg in zones:
        for sx in (1.0, -1.0):
            q = (P - np.array([sx * c[0], c[1], c[2]])) / np.array(r)
            d = np.sqrt((q * q).sum(1))
            w = np.clip((1.0 - d) / 0.35, 0.0, 1.0)
            w = w * w * (3 - 2 * w)
            deg = np.maximum(deg, soft_deg + (zdeg - soft_deg) * w)
    return deg


def set_plane_normals(ob, soft_deg=8.0, zones=SOFT_ZONES):
    """One normal per designed plane (custom split normals), averaged with the neighbouring planes at a vertex
    only where they meet at less than `soft_deg` (a soft anatomical turn shades as a gradient, every other border
    is a crisp edge; inside the SOFT_ZONES the limit rises to the zone's angle). Returns (corners, soft corners)."""
    me = ob.data
    P = bl_to_gl(bl.verts_np(me))
    T = bl.tris_np(me).astype(np.int64)
    label = region_labels(me)
    n, area, _ = facets.face_data(P, T)
    K = int(label.max()) + 1
    Nc = np.zeros((K, 3))
    np.add.at(Nc, label, n * area[:, None])
    Nc /= np.linalg.norm(Nc, axis=1, keepdims=True) + 1e-20
    # (vertex, plane) incidences weighted by the corner angle
    cv = T.ravel()
    cp = np.repeat(label, 3)
    A = P[T]
    ang = np.zeros((len(T), 3))
    for k in range(3):
        u = A[:, (k + 1) % 3] - A[:, k]
        v = A[:, (k + 2) % 3] - A[:, k]
        ang[:, k] = np.arccos(np.clip((u * v).sum(1) / (np.linalg.norm(u, axis=1) * np.linalg.norm(v, axis=1) + 1e-20), -1, 1))
    key = cv * K + cp
    uk, inv = np.unique(key, return_inverse=True)
    wv = np.bincount(inv.ravel(), ang.ravel(), len(uk))
    pv, pp = uk // K, uk % K
    # for every corner: sum of the normals of the planes at its vertex within soft_deg of its own plane
    order = np.argsort(pv, kind="stable")
    pv_s, pp_s, w_s = pv[order], pp[order], wv[order]
    start = np.searchsorted(pv_s, np.arange(len(P)))
    stop = np.searchsorted(pv_s, np.arange(len(P)), side="right")
    cos_lim = np.cos(np.radians(soft_zone_deg(P, soft_deg, zones)))
    out = Nc[cp].copy()
    soft = 0
    multi = np.nonzero((stop - start)[cv] > 1)[0]
    for c in multi.tolist():
        v = cv[c]
        p = cp[c]
        acc = np.zeros(3)
        mix = False
        for j in range(start[v], stop[v]):
            q = pp_s[j]
            if q == p or float(Nc[p] @ Nc[q]) > cos_lim[v]:
                acc += Nc[q] * w_s[j]
                mix = mix or q != p
        if mix:
            out[c] = acc / (np.linalg.norm(acc) + 1e-20)
            soft += 1
    me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), bool))
    me.normals_split_custom_set(gl_to_bl(out).tolist())
    me.update()
    return int(len(cv)), int(soft)
