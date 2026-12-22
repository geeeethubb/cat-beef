"""Small bpy helpers (headless-safe)."""
import bpy
import numpy as np

from .contract import gl_to_bl


def clear_scene():
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.armatures, bpy.data.images,
                 bpy.data.cameras, bpy.data.lights, bpy.data.textures):
        for block in list(coll):
            try:
                coll.remove(block)
            except Exception:
                pass
    bpy.context.preferences.filepaths.save_version = 0


def link(ob):
    bpy.context.scene.collection.objects.link(ob)
    return ob


def make_active(ob, also_select=()):
    vl = bpy.context.view_layer
    vl.update()
    for o in vl.objects:
        if o is not None:
            o.select_set(False)
    for o in also_select:
        o.select_set(True)
    ob.select_set(True)
    vl.objects.active = ob


def mesh_from_numpy(name, verts, faces):
    verts = np.ascontiguousarray(verts, dtype=np.float32)
    if isinstance(faces, list):
        sizes = np.array([len(f) for f in faces], np.int32)
        flat = np.array([i for f in faces for i in f], np.int32)
    else:
        faces = np.ascontiguousarray(faces, dtype=np.int32)
        sizes = np.full(len(faces), faces.shape[1], np.int32)
        flat = faces.ravel()
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(verts))
    me.vertices.foreach_set("co", verts.ravel())
    me.loops.add(len(flat))
    me.loops.foreach_set("vertex_index", flat)
    me.polygons.add(len(sizes))
    starts = np.concatenate([[0], np.cumsum(sizes)[:-1]]).astype(np.int32)
    me.polygons.foreach_set("loop_start", starts)
    me.update(calc_edges=True)
    me.validate(verbose=False)
    return me


def obj_from_gl(name, verts_gl, faces):
    me = mesh_from_numpy(name + "_geo", gl_to_bl(verts_gl), faces)
    ob = bpy.data.objects.new(name, me)
    link(ob)
    return ob


def verts_np(me):
    co = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get("co", co)
    return co.reshape(-1, 3).astype(np.float64)


def set_verts(me, co):
    me.vertices.foreach_set("co", np.ascontiguousarray(co, np.float32).ravel())
    me.update()


def tris_np(me):
    """Return (F,3) triangle vertex indices (mesh must be triangulated)."""
    lt = np.empty(len(me.polygons), np.int32)
    me.polygons.foreach_get("loop_total", lt)
    assert np.all(lt == 3), "mesh not triangulated"
    lv = np.empty(len(me.loops), np.int32)
    me.loops.foreach_get("vertex_index", lv)
    return lv.reshape(-1, 3)


def tri_count(me):
    lt = np.empty(len(me.polygons), np.int32)
    me.polygons.foreach_get("loop_total", lt)
    return int((lt - 2).sum())


def apply_modifier(ob, mod):
    make_active(ob)
    bpy.ops.object.modifier_apply(modifier=mod.name)


def shade_flat(me):
    me.polygons.foreach_set("use_smooth", np.zeros(len(me.polygons), bool))
    me.update()


def shade_smooth(me):
    me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), bool))
    me.update()


def edges_np(me):
    e = np.empty(len(me.edges) * 2, np.int32)
    me.edges.foreach_get("vertices", e)
    return e.reshape(-1, 2)


def vertex_neighbors_matrix(me):
    """Sparse-ish adjacency as (rows, cols) arrays for numpy smoothing."""
    e = edges_np(me)
    rows = np.concatenate([e[:, 0], e[:, 1]])
    cols = np.concatenate([e[:, 1], e[:, 0]])
    return rows, cols


def laplacian_smooth_values(vals, rows, cols, n, iters=1, lam=0.5, mask=None):
    """Smooth per-vertex values (N,) or (N,k) over mesh edges."""
    v = vals.astype(np.float64).copy()
    deg = np.bincount(rows, minlength=n).astype(np.float64)
    deg[deg == 0] = 1
    for _ in range(iters):
        if v.ndim == 1:
            s = np.bincount(rows, weights=v[cols], minlength=n) / deg
        else:
            s = np.stack([np.bincount(rows, weights=v[cols, j], minlength=n) for j in range(v.shape[1])], 1) / deg[:, None]
        nv = v + lam * (s - v)
        if mask is not None:
            nv[~mask] = v[~mask]
        v = nv
    return v
