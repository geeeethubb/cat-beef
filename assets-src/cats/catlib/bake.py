"""Cycles bakes into the shared coat atlas: per-texel position, normal, face centroid, aux, AO.

Everything is baked as EMIT from attribute/geometry nodes into float images, so the painter can
evaluate the coat procedurally at every texel in 3D (no vertex-colour resolution limit).
"""
import time

import bpy
import numpy as np

from . import bl


def _cycles(samples=1):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = samples
    sc.cycles.use_adaptive_sampling = False
    sc.cycles.use_denoising = False
    if sc.world is None:
        sc.world = bpy.data.worlds.new("World")
    return sc


def _img(name, res, float_buf=True):
    img = bpy.data.images.get(name)
    if img:
        bpy.data.images.remove(img)
    img = bpy.data.images.new(name, res, res, alpha=True, float_buffer=float_buf)
    img.colorspace_settings.name = "Non-Color"
    img.generated_color = (0, 0, 0, 0)
    return img


def _emit_material(name, kind, attr=None):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    if kind == "position":
        g = nt.nodes.new("ShaderNodeNewGeometry")
        nt.links.new(g.outputs["Position"], em.inputs["Color"])
    elif kind == "normal":
        g = nt.nodes.new("ShaderNodeNewGeometry")
        nt.links.new(g.outputs["Normal"], em.inputs["Color"])
    elif kind == "attr":
        a = nt.nodes.new("ShaderNodeAttribute")
        a.attribute_name = attr
        a.attribute_type = "GEOMETRY"
        nt.links.new(a.outputs["Vector"], em.inputs["Color"])
    nt.links.new(em.outputs["Emission"], out.inputs["Surface"])
    tex = nt.nodes.new("ShaderNodeTexImage")
    return mat, tex


def _assign(objs, mat):
    saved = {}
    for o in objs:
        saved[o.name] = [m for m in o.data.materials]
        o.data.materials.clear()
        o.data.materials.append(mat)
    return saved


def _restore(objs, saved):
    for o in objs:
        o.data.materials.clear()
        for m in saved[o.name]:
            o.data.materials.append(m)


def _pixels(img):
    w, h = img.size
    buf = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(buf)
    return buf.reshape(h, w, 4)


def bake_maps(targets, occluders, res=1024, margin=10, ao_samples=96, ao_distance=0.06):
    """targets: objects sharing UVs in one atlas. Returns dict of (res,res,4) float arrays."""
    sc = _cycles(1)
    out = {}
    timings = {}
    hidden = []
    for o in bpy.context.scene.objects:
        if o.type == "MESH" and o not in targets and o not in occluders:
            if not o.hide_render:
                hidden.append(o)
                o.hide_render = True
    for kind, attr in (("position", None), ("normal", None), ("attr", "fc"), ("attr", "cc"), ("attr", "aux")):
        key = attr or kind
        mat, tex = _emit_material("_bake_" + key, kind, attr)
        img = _img("_b_" + key, res)
        tex.image = img
        mat.node_tree.nodes.active = tex
        saved = _assign(targets, mat)
        for o in occluders:
            o.hide_render = True
        bl.make_active(targets[0], also_select=targets[1:])
        t0 = time.perf_counter()
        bpy.ops.object.bake(type="EMIT", margin=margin, margin_type="EXTEND", use_clear=True,
                            target="IMAGE_TEXTURES", use_selected_to_active=False)
        timings["bake_" + key] = round(time.perf_counter() - t0, 3)
        out[key] = _pixels(img).copy()
        _restore(targets, saved)
    # AO with occluders visible
    for o in occluders:
        o.hide_render = False
    sc.cycles.samples = ao_samples
    sc.world.light_settings.distance = ao_distance
    mat, tex = _emit_material("_bake_ao", "position")
    img = _img("_b_ao", res)
    tex.image = img
    mat.node_tree.nodes.active = tex
    saved = _assign(targets, mat)
    bl.make_active(targets[0], also_select=targets[1:])
    t0 = time.perf_counter()
    bpy.ops.object.bake(type="AO", margin=margin, margin_type="EXTEND", use_clear=True,
                        target="IMAGE_TEXTURES", use_selected_to_active=False)
    timings["bake_ao"] = round(time.perf_counter() - t0, 3)
    out["ao"] = _pixels(img).copy()
    _restore(targets, saved)
    # coverage mask: texels written by the position bake (alpha)
    out["mask"] = out["position"][..., 3] > 0.5
    for o in hidden:
        o.hide_render = False
    return out, timings


def add_face_centroid_attr(ob, name="fc"):
    """FACE-domain FLOAT_VECTOR `name` = face centroid (Blender coords)."""
    me = ob.data
    c = np.empty(len(me.polygons) * 3, np.float32)
    me.polygons.foreach_get("center", c)
    a = me.attributes.get(name) or me.attributes.new(name, "FLOAT_VECTOR", "FACE")
    a.data.foreach_set("vector", c)


def add_point_vec_attr(ob, name, vals):
    me = ob.data
    a = me.attributes.get(name) or me.attributes.new(name, "FLOAT_VECTOR", "POINT")
    a.data.foreach_set("vector", np.ascontiguousarray(vals, np.float32).ravel())
