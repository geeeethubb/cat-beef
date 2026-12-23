"""Chart-based UV atlas for the body: seams along chart borders, angle-based unwrap, density-scaled pack.

Charts are grown from the triangle normals (greedy seeds, then a few variational iterations so each chart
is compact and nearly developable), kept apart on the head / body boundary so the head can get more
texels, and every chart border is marked as a seam. Blender's angle-based unwrap flattens each chart
with low stretch and no folds (smart projection folded thin, curved strips over themselves, which
painted the mouth interior onto the chin). Lids and mouth keep a smart projection (tiny parts).
"""
import math

import bmesh
import bpy
import numpy as np

from . import bl, facets
from .contract import bl_to_gl

HEAD_C = np.array([0.0, 0.338, 0.25])
HEAD_R = np.array([0.072, 0.075, 0.075])

# (max angle from the chart's mean normal deg, max chart area m^2)
CHARTS = {"body": (75.0, 0.060), "head": (62.0, 0.0080), "face": (50.0, 0.0030), "paws": (65.0, 0.0040)}
MIN_AREA = {"body": 0.0008, "head": 0.00015}
# V3: when set (build.UV_MIDLINE_SPLIT, per cat), no body chart crosses the midline behind the belly and below the
# croup (z < MIDLINE_ZY[0], y < MIDLINE_ZY[1], authoring frame): on the V3 Cash the heavy haunches turned the crotch
# into a deep saddle, and one chart grown across it from the right hind leg to the inside of the left folded over
# itself in the unwrap (2,442 to 3,425 shared texels in every pack and at every chart angle tried)
MIDLINE_SPLIT = False
MIDLINE_ZY = (-0.06, 0.20)


def _zones(C):
    dh = np.linalg.norm((C - HEAD_C) / HEAD_R, axis=1)
    head = (dh < 1.0) & (C[:, 2] > 0.17)
    face = head & (C[:, 2] > 0.255)
    paws = (C[:, 1] < 0.04) & ~head
    return head, face, paws


def merge_small(P, T, label, min_area):
    """Fold charts smaller than min_area (per face, m^2) into the neighbour they share most border with."""
    n, area, cen = facets.face_data(P, T)
    nb = facets.face_neighbors(T)
    label = label.copy()
    for _ in range(8):
        K = int(label.max()) + 1
        A = np.bincount(label, area, K)
        lim = np.zeros(K)
        np.maximum.at(lim, label, min_area)
        small = np.nonzero((A > 0) & (A < lim))[0]
        if len(small) == 0:
            break
        changed = False
        for c in small[np.argsort(A[small])]:
            faces = np.nonzero(label == c)[0]
            if len(faces) == 0:
                continue
            border = {}
            for f in faces.tolist():
                for g in nb[f]:
                    lg = int(label[g])
                    if lg != c:
                        border[lg] = border.get(lg, 0) + 1
            if not border:
                continue
            tgt = max(border.items(), key=lambda kv: (kv[1], -kv[0]))[0]
            label[faces] = tgt
            changed = True
        if not changed:
            break
    _, label = np.unique(label, return_inverse=True)
    return label.ravel()


def region_graph(T, region):
    """Adjacency (shared edge count) between plane regions."""
    nb = facets.face_neighbors(T)
    adj = {}
    for f, ns in enumerate(nb):
        a = int(region[f])
        for g in ns:
            b = int(region[g])
            if a != b:
                d = adj.setdefault(a, {})
                d[b] = d.get(b, 0) + 1
    return adj


def charts_from_regions(P, T, region, head, ang_deg, amax, min_area, smooth_passes=4):
    """Grow charts over the plane regions (their borders are straight, so chart outlines are too)."""
    Nr, Cr, Ar = facets.region_planes(P, T, region)
    K = len(Nr)
    hr = np.bincount(region, head.astype(np.float64), K) > 0.5 * np.bincount(region, minlength=K)
    # the join key: head / body, and with MIDLINE_SPLIT the side of the midline in the hind saddle
    side = np.zeros(K)
    if MIDLINE_SPLIT:
        hind = (Cr[:, 2] < MIDLINE_ZY[0]) & (Cr[:, 1] < MIDLINE_ZY[1])
        side = np.where(hind, np.sign(np.where(np.abs(Cr[:, 0]) > 0.004, Cr[:, 0], 0.0)) + 2.0, 0.0)
    hr = hr.astype(np.float64) * 10.0 + side
    cosl = np.cos(np.radians(ang_deg))
    adj = region_graph(T, region)
    lab = np.full(K, -1, np.int64)
    k = 0
    for s in np.argsort(-Ar).tolist():
        if lab[s] >= 0 or Ar[s] <= 0:
            continue
        lab[s] = k
        acc = Nr[s] * Ar[s]
        area = Ar[s]
        lim_c = cosl[s]
        lim_a = amax[s]
        frontier = list(adj.get(s, {}).keys())
        while frontier:
            # best candidate first: the one most aligned with the chart normal
            nrm = acc / (np.linalg.norm(acc) + 1e-20)
            frontier = [r for r in set(frontier) if lab[r] < 0 and hr[r] == hr[s]]
            if not frontier:
                break
            dots = np.array([Nr[r] @ nrm for r in frontier])
            i = int(np.argmax(dots))
            r = frontier[i]
            if dots[i] < lim_c or area + Ar[r] > lim_a:
                break
            lab[r] = k
            acc = acc + Nr[r] * Ar[r]
            area += Ar[r]
            frontier.extend(adj.get(r, {}).keys())
        k += 1
    lab[lab < 0] = np.arange(k, k + int((lab < 0).sum()))
    # smooth outlines: a region bordering mostly another chart (same zone) joins it if its normal fits
    for _ in range(smooth_passes):
        Kc = int(lab.max()) + 1
        Cn = np.zeros((Kc, 3))
        np.add.at(Cn, lab, Nr * Ar[:, None])
        Cn /= np.linalg.norm(Cn, axis=1, keepdims=True) + 1e-20
        moved = 0
        for r in range(K):
            own = lab[r]
            tally = {}
            for q, w in adj.get(r, {}).items():
                if hr[q] == hr[r]:
                    tally[lab[q]] = tally.get(lab[q], 0) + w
            if not tally:
                continue
            best = max(tally.items(), key=lambda kv: (kv[1], -kv[0]))[0]
            if best != own and tally[best] > 1.6 * tally.get(own, 0) and Nr[r] @ Cn[best] > cosl[r]:
                lab[r] = best
                moved += 1
        if not moved:
            break
    # fold tiny charts into their best neighbour
    for _ in range(6):
        Kc = int(lab.max()) + 1
        A = np.bincount(lab, Ar, Kc)
        small = [c for c in np.argsort(A).tolist() if 0 < A[c] < min_area[np.nonzero(lab == c)[0][0]]] if Kc else []
        if not small:
            break
        for c in small:
            members = np.nonzero(lab == c)[0]
            if len(members) == 0:
                continue
            tally = {}
            for r in members.tolist():
                for q, w in adj.get(r, {}).items():
                    if lab[q] != c and hr[q] == hr[r]:
                        tally[lab[q]] = tally.get(lab[q], 0) + w
            if tally:
                lab[members] = max(tally.items(), key=lambda kv: (kv[1], -kv[0]))[0]
    _, lab = np.unique(lab, return_inverse=True)
    return lab.ravel()[region]


def charts(P, T, head):
    """Chart label per triangle; charts never straddle the head / body boundary."""
    _, _, cen = facets.face_data(P, T)
    _, face, paws = _zones(cen)
    ang = np.full(len(T), CHARTS["body"][0])
    amax = np.full(len(T), CHARTS["body"][1])
    ang[head], amax[head] = CHARTS["head"]
    ang[face], amax[face] = CHARTS["face"]
    ang[paws], amax[paws] = CHARTS["paws"]
    out = np.zeros(len(T), np.int64)
    k = 0
    for zone in (head, ~head):
        idx = np.nonzero(zone)[0]
        if len(idx) == 0:
            continue
        # sub-mesh of the zone (triangles keep their vertex ids; unused vertices are harmless)
        lab = facets.cluster(P, T[idx], ang[idx], amax[idx], symmetric=False)
        lab = facets.vsa(P, T[idx], lab, iters=6, lam=0.25, symmetric=False)
        lab = merge_small(P, T[idx], lab, MIN_AREA["head"] if zone is head else MIN_AREA["body"])
        _, lab = np.unique(lab, return_inverse=True)
        out[idx] = lab.ravel() + k
        k = int(out[idx].max()) + 1
    return out


def mark_seams(me, label):
    """Seam on every edge whose two faces carry different labels (and on open edges)."""
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    n = 0
    for e in bm.edges:
        fs = e.link_faces
        seam = bool(len(fs) != 2 or label[fs[0].index] != label[fs[1].index])
        e.seam = seam
        n += int(seam)
    bm.to_mesh(me)
    bm.free()
    me.update()
    return n


def unwrap_selected(ob, method="ANGLE_BASED"):
    bl.make_active(ob)
    me = ob.data
    me.polygons.foreach_set("select", np.ones(len(me.polygons), bool))
    me.update()
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_mode(type="FACE")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.unwrap(method=method, fill_holes=True, correct_aspect=True, margin=0.0)
    bpy.ops.object.mode_set(mode="OBJECT")


def uv_tris(me):
    uv = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers.active.data.foreach_get("uv", uv)
    return uv.reshape(-1, 3, 2).astype(np.float64)


def flipped(me, label):
    """Faces whose UV winding disagrees with the majority of their chart (folds)."""
    uv = uv_tris(me)
    e1 = uv[:, 1] - uv[:, 0]
    e2 = uv[:, 2] - uv[:, 0]
    sa = e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]
    K = int(label.max()) + 1
    maj = np.bincount(label, np.sign(sa), K)
    return np.sign(sa) * np.sign(maj[label]) < 0


def stretch(ob):
    """Area-weighted mean / p95 of the 3D-vs-UV area ratio deviation per face (after a global scale)."""
    me = ob.data
    tri = bl.tris_np(me)
    co = bl.verts_np(me)
    a3 = 0.5 * np.linalg.norm(np.cross(co[tri[:, 1]] - co[tri[:, 0]], co[tri[:, 2]] - co[tri[:, 0]]), axis=1)
    uv = uv_tris(me)
    e1 = uv[:, 1] - uv[:, 0]
    e2 = uv[:, 2] - uv[:, 0]
    a2 = 0.5 * np.abs(e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0])
    r = a2 / np.maximum(a3, 1e-12)
    return r, a3


def body_atlas(body):
    """Charts + seams + angle-based unwrap of the body. Returns (chart labels, head mask, stats)."""
    me = body.data
    if not me.uv_layers:
        me.uv_layers.new(name="UVMap")
    P = bl_to_gl(bl.verts_np(me))
    T = bl.tris_np(me).astype(np.int64)
    _, _, cen = facets.face_data(P, T)
    head = _zones(cen)[0]
    if me.attributes.get("region") is not None:
        r = me.attributes.get("region")
        region = np.empty(len(me.polygons), np.int32)
        r.data.foreach_get("value", region)
        region = region.astype(np.int64)
        _, face, paws = _zones(cen)
        Nr, _, _ = facets.region_planes(P, T, region)
        K = len(Nr)
        # per-region thresholds from the zone of their faces
        ang = np.full(K, CHARTS["body"][0])
        amax = np.full(K, CHARTS["body"][1])
        mina = np.full(K, MIN_AREA["body"])
        for zone, key in ((paws, "paws"), (head, "head"), (face, "face")):
            zr = np.bincount(region, zone.astype(np.float64), K) > 0.5 * np.bincount(region, minlength=K)
            ang[zr], amax[zr] = CHARTS[key]
            if key != "paws":
                mina[zr] = MIN_AREA["head"]
        lab = charts_from_regions(P, T, region, head, ang, amax, mina)
        head = np.bincount(lab, head.astype(np.float64), int(lab.max()) + 1)[lab] > 0.5 * np.bincount(lab, minlength=int(lab.max()) + 1)[lab]
    else:
        lab = charts(P, T, head)
    seams = mark_seams(me, lab)
    unwrap_selected(body)
    fl = flipped(me, lab)
    st = {"charts": int(lab.max()) + 1, "charts_head": int(len(np.unique(lab[head]))), "seam_edges": int(seams),
          "flipped_faces": int(fl.sum())}
    return lab, head, st


def chart_islands_scale(ob, label, mask, s):
    """Scale whole charts (all loops of the charts in `mask`) about their own UV centroid by s."""
    me = ob.data
    uv = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers.active.data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 3, 2).astype(np.float64)
    for c in np.unique(label[mask]):
        f = label == c
        ctr = uv[f].reshape(-1, 2).mean(0)
        uv[f] = ctr + (uv[f] - ctr) * s
    me.uv_layers.active.data.foreach_set("uv", uv.astype(np.float32).ravel())


def normalize_density(ob, label, head, head_density):
    """Every chart gets the same texel density (body) or head_density x that (head)."""
    me = ob.data
    r, a3 = stretch(ob)
    a2 = r * a3
    uv = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers.active.data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 3, 2).astype(np.float64)
    K = int(label.max()) + 1
    A3 = np.bincount(label, a3, K)
    A2 = np.bincount(label, a2, K)
    ref = A2[~np.isin(np.arange(K), np.unique(label[head]))].sum() / max(A3[~np.isin(np.arange(K), np.unique(label[head]))].sum(), 1e-12)
    for c in range(K):
        if A2[c] <= 0:
            continue
        want = ref * (head_density if head[label == c].any() else 1.0)
        s = math.sqrt(want / (A2[c] / A3[c]))
        f = label == c
        ctr = uv[f].reshape(-1, 2).mean(0)
        uv[f] = ctr + (uv[f] - ctr) * s
    me.uv_layers.active.data.foreach_set("uv", uv.astype(np.float32).ravel())
    return ref
