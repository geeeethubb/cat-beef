"""SDF grid -> high-res surface (OpenVDB) -> smoothed -> decimated faceted game mesh."""
import time

import bpy
import numpy as np

from . import bl
from .contract import bl_to_gl


def extract(f, grid):
    """Zero level set of `f` as (verts_gl (N,3), quads (F,4)) via the bundled OpenVDB."""
    import openvdb as vdb
    try:
        g = vdb.FloatGrid(float(3 * grid.h))
    except TypeError:
        g = vdb.FloatGrid()
    g.copyFromArray(np.ascontiguousarray(f, np.float32))
    g.transform = vdb.createLinearTransform(voxelSize=float(grid.h))
    pts, quads = g.convertToQuads(0.0)
    pts = np.asarray(pts, np.float64) + grid.lo[None, :]
    quads = np.asarray(quads, np.int64)
    # make sure the winding is outward (positive volume)
    v0, v1, v2 = pts[quads[:, 0]], pts[quads[:, 1]], pts[quads[:, 2]]
    vol = np.einsum("ij,ij->i", v0, np.cross(v1, v2)).sum()
    v3 = pts[quads[:, 3]]
    vol += np.einsum("ij,ij->i", v0, np.cross(v2, v3)).sum()
    if vol < 0:
        quads = quads[:, ::-1]
    return pts, quads.astype(np.int32)


def build_high(name, f, grid, smooth_iters=3):
    t0 = time.perf_counter()
    pts, quads = extract(f, grid)
    ob = bl.obj_from_gl(name, pts, quads)
    if smooth_iters:
        m = ob.modifiers.new("Smooth", "SMOOTH")
        m.factor = 0.5
        m.iterations = smooth_iters
        bl.apply_modifier(ob, m)
    return ob, time.perf_counter() - t0


def _sstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


DETAIL_FACTOR = 0.08


def detail_weights(P):
    """Per-vertex keep-detail weights (glTF coords). Calibrated with DETAIL_FACTOR so a 6.8k
    body spends ~2.8k tris on the head/ears, ~0.6k on the four paws and ~3.4k on body, legs and tail.
    Must stay < 1: Blender never collapses an edge whose (inverted) weight is exactly 0."""
    hc = np.array([0.0, 0.337, 0.25])
    d = np.linalg.norm((P - hc) / np.array([0.075, 0.07, 0.08]), axis=1)
    head = _sstep(1.05, 0.85, d)
    face = _sstep(0.235, 0.27, P[:, 2]) * head
    ears = (P[:, 1] > 0.375) * _sstep(0.015, 0.03, np.abs(P[:, 0])) * (P[:, 2] > 0.17)
    paws = _sstep(0.045, 0.03, P[:, 1])
    tail = _sstep(-0.20, -0.24, P[:, 2]) * (P[:, 1] > 0.05)
    base = 0.12 - 0.06 * paws - 0.06 * tail
    return np.minimum(0.92, np.maximum.reduce([base, head * 0.80, face * 0.92, ears * 0.75]))


def decimate(ob, target_tris, detail=None, detail_factor=DETAIL_FACTOR, symmetric=True):
    """Collapse-decimate in place to ~target_tris.

    detail: per-vertex weights in [0,1) (high = keep detail). Blender's COLLAPSE adds
    edge_length * (2 - w1 - w2) * factor to the quadric cost and never collapses an edge with a
    zero-weight vertex, so the group is inverted and the weights are kept below 1.
    """
    me = ob.data
    # triangulate first so the tri count is predictable
    m = ob.modifiers.new("Tri", "TRIANGULATE")
    bl.apply_modifier(ob, m)
    src = bl.tri_count(me)
    m = ob.modifiers.new("Decimate", "DECIMATE")
    m.decimate_type = "COLLAPSE"
    m.ratio = min(1.0, target_tris / float(src))
    m.use_collapse_triangulate = True
    if symmetric:
        m.use_symmetry = True
        m.symmetry_axis = "X"
    if detail is not None:
        vg = ob.vertex_groups.new(name="_detail")
        w = np.clip(detail, 0.0, 1.0)
        for val in np.unique(np.round(w, 2)):
            idx = np.nonzero(np.round(w, 2) == val)[0].tolist()
            vg.add(idx, float(val), "REPLACE")
        m.vertex_group = "_detail"
        m.invert_vertex_group = True
        m.vertex_group_factor = float(detail_factor)
    bl.apply_modifier(ob, m)
    if "_detail" in ob.vertex_groups:
        ob.vertex_groups.remove(ob.vertex_groups["_detail"])
    remove_mirror_fins(ob)
    return bl.tri_count(me)


def remove_mirror_fins(ob):
    """Delete zero-volume fins left on the mirror plane by symmetric COLLAPSE.

    Symmetric decimation occasionally emits a triangle (m, b, b') with m on the midline and its
    reversed twin, sharing duplicate edges. The glTF exporter's validate() would drop one twin and
    leave a one-sided flap with two open edges; deleting both twins (and the loose edges / verts
    they leave) and merging the duplicate edges restores a closed 2-manifold. Returns the number
    of faces removed.
    """
    import bmesh
    me = ob.data
    bm = bmesh.new()
    bm.from_mesh(me)
    groups = {}
    for f in bm.faces:
        groups.setdefault(frozenset(v.index for v in f.verts), []).append(f)
    dup = [f for fs in groups.values() if len(fs) > 1 for f in fs]
    if dup:
        bmesh.ops.delete(bm, geom=dup, context="FACES_ONLY")
        bmesh.ops.delete(bm, geom=[e for e in bm.edges if not e.link_faces], context="EDGES")
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_edges], context="VERTS")
        bm.to_mesh(me)
    bm.free()
    # the twins' duplicate edges remain; validate() merges them so both sides share one edge
    me.validate(verbose=False)
    me.update()
    return len(dup)


def verts_gl(ob):
    return bl_to_gl(bl.verts_np(ob.data))


def non_manifold_edges(ob):
    """(edges with more than two faces, open edges) of a mesh."""
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    many = sum(1 for e in bm.edges if len(e.link_faces) > 2)
    open_ = sum(1 for e in bm.edges if len(e.link_faces) == 1)
    bm.free()
    return many, open_


def facet_stats(ob):
    """Edge length (mm), facet area (cm^2) and dihedral angle (deg) statistics of a triangulated mesh: how big
    the facets are and how much neighbouring facets differ, which is what the runtime facet blend can show."""
    import bmesh
    me = ob.data
    P = verts_gl(ob)
    tri = bl.tris_np(me)
    e = np.concatenate([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]])
    ln = np.linalg.norm(P[e[:, 0]] - P[e[:, 1]], axis=1) * 1000
    fn = np.cross(P[tri[:, 1]] - P[tri[:, 0]], P[tri[:, 2]] - P[tri[:, 0]])
    area = 0.5 * np.linalg.norm(fn, axis=1)
    bm = bmesh.new()
    bm.from_mesh(me)
    dih = np.array([e.calc_face_angle(0.0) for e in bm.edges if len(e.link_faces) == 2]) * 180.0 / np.pi
    bm.free()
    return {"edge_mm_median": round(float(np.median(ln)), 2), "edge_mm_p90": round(float(np.percentile(ln, 90)), 2),
            "facet_cm2_median": round(float(np.median(area) * 1e4), 3), "facet_cm2_p90": round(float(np.percentile(area, 90) * 1e4), 3),
            "facet_cm2_max": round(float(area.max() * 1e4), 2),
            "dihedral_deg_median": round(float(np.median(dih)), 2), "dihedral_deg_p90": round(float(np.percentile(dih, 90)), 2),
            "dihedral_deg_p99": round(float(np.percentile(dih, 99)), 2)}
