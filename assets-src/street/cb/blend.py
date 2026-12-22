"""bpy glue: MB -> objects, node helpers, camera-aware atlas UVs, Cycles bakes, image output, GLB export."""
import math
import os
import time

import bmesh
import bpy
import numpy as np

from . import util
from .util import bl, p

LOG = []


def log(*a):
    s = " ".join(str(x) for x in a)
    print("[street]", s, flush=True)
    LOG.append(s)


class Timer:
    def __init__(self, label):
        self.label = label

    def __enter__(self):
        self.t = time.perf_counter()

    def __exit__(self, *a):
        log("%s: %.2fs" % (self.label, time.perf_counter() - self.t))


# ---------------------------------------------------------------- scene

def reset():
    bpy.context.preferences.filepaths.save_version = 0
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.images, bpy.data.lights, bpy.data.cameras, bpy.data.worlds):
        for b in list(coll):
            coll.remove(b)
    bpy.context.view_layer.update()


def coll(name):
    c = bpy.data.collections.get(name)
    if c is None:
        c = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(c)
    return c


def select_only(objs, active=None):
    vl = bpy.context.view_layer
    vl.update()
    for o in vl.objects:
        if o is not None:
            o.select_set(False)
    for o in objs:
        o.select_set(True)
    vl.objects.active = active or (objs[0] if objs else None)


# ---------------------------------------------------------------- MB -> object

_MAT_FACTORY = {}


def register_materials(factory):
    """factory: dict name -> callable(material) that builds the node tree."""
    _MAT_FACTORY.update(factory)


def get_mat(name):
    m = bpy.data.materials.get(name)
    if m is not None:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    fn = _MAT_FACTORY.get(name)
    if fn is None:
        base = name.split(":")[0]
        fn = _MAT_FACTORY.get(base)
    if fn is None:
        raise KeyError("no material builder for %r" % name)
    fn(m)
    return m


def to_object(mb, name, collection=None, props=None):
    me = bpy.data.meshes.new(name)
    verts = [bl(v) for v in mb.V]
    me.from_pydata(verts, [], [list(f) for f in mb.F])
    me.update(calc_edges=True)
    mats = []
    mat_index = {}
    for mname in mb.M:
        if mname not in mat_index:
            mat_index[mname] = len(mats)
            mats.append(mname)
    for mname in mats:
        me.materials.append(get_mat(mname))
    mi = np.array([mat_index[m] for m in mb.M], np.int32)
    me.polygons.foreach_set("material_index", mi)
    me.polygons.foreach_set("use_smooth", np.array(mb.S, bool))
    # tile UVs
    layers = set()
    for uv in mb.UV:
        if uv:
            layers.update(uv.keys())
    for lname in sorted(layers):
        lay = me.uv_layers.new(name=lname)
        data = np.zeros(len(me.loops) * 2, np.float32)
        li = 0
        for fi, f in enumerate(mb.F):
            uv = mb.UV[fi]
            if uv and lname in uv:
                for k in range(len(f)):
                    data[(li + k) * 2] = uv[lname][k][0]
                    data[(li + k) * 2 + 1] = uv[lname][k][1]
            li += len(f)
        lay.data.foreach_set("uv", data)
    a = me.attributes.new("dens", "FLOAT", "FACE")
    a.data.foreach_set("value", np.array(mb.D, np.float32))
    a = me.attributes.new("fattr", "INT", "FACE")
    a.data.foreach_set("value", np.array(mb.A, np.int32))
    me.validate(verbose=False)
    ob = bpy.data.objects.new(name, me)
    (collection or bpy.context.scene.collection).objects.link(ob)
    for k, v in (props or {}).items():
        ob[k] = v
    return ob


def join(objs, name):
    objs = [o for o in objs if o is not None]
    if not objs:
        return None
    if len(objs) == 1:
        objs[0].name = name
        return objs[0]
    select_only(objs, objs[0])
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    ob.data.name = name
    return ob


def tri_count(ob):
    lt = np.empty(len(ob.data.polygons), np.int32)
    ob.data.polygons.foreach_get("loop_total", lt)
    return int((lt - 2).sum())


# ---------------------------------------------------------------- node helpers

class NB:
    """Concise node-graph builder. Inputs accept sockets, numbers or tuples."""

    def __init__(self, mat, clear=True):
        self.mat = mat
        self.nt = mat.node_tree
        if clear:
            self.nt.nodes.clear()
        self.out = self.nt.nodes.get("Material Output") or self.new("ShaderNodeOutputMaterial")

    def new(self, t, **props):
        n = self.nt.nodes.new(t)
        for k, v in props.items():
            setattr(n, k, v)
        return n

    def _set(self, sock, v):
        if v is None:
            return
        if hasattr(v, "links") or isinstance(v, bpy.types.NodeSocket):
            self.nt.links.new(v, sock)
        else:
            if isinstance(v, (tuple, list)) and len(v) == 3 and sock.type == "RGBA":
                v = (v[0], v[1], v[2], 1.0)
            sock.default_value = v

    def link(self, a, b):
        self.nt.links.new(a, b)

    # coordinates
    def obj(self, scale=1.0, offset=(0, 0, 0), rot=(0, 0, 0)):
        tc = self.new("ShaderNodeTexCoord")
        mp = self.new("ShaderNodeMapping")
        self.link(tc.outputs["Object"], mp.inputs["Vector"])
        s = scale if isinstance(scale, (tuple, list)) else (scale, scale, scale)
        mp.inputs["Scale"].default_value = s
        mp.inputs["Location"].default_value = offset
        mp.inputs["Rotation"].default_value = rot
        return mp.outputs["Vector"]

    def uv(self, name="tile", scale=None, offset=None):
        n = self.new("ShaderNodeUVMap")
        n.uv_map = name
        if scale is None and offset is None:
            return n.outputs["UV"]
        mp = self.new("ShaderNodeMapping")
        self.link(n.outputs["UV"], mp.inputs["Vector"])
        if scale is not None:
            mp.inputs["Scale"].default_value = scale if isinstance(scale, (tuple, list)) else (scale, scale, 1)
        if offset is not None:
            mp.inputs["Location"].default_value = offset
        return mp.outputs["Vector"]

    def attr(self, name, kind="Fac"):
        n = self.new("ShaderNodeAttribute")
        n.attribute_name = name
        return n.outputs[kind]

    def img(self, path, colorspace="sRGB", alpha=False):
        mode = alpha if isinstance(alpha, str) else ("STRAIGHT" if alpha else "NONE")
        # keyed by folder + file: every CC0 set ships color.jpg / ao.jpg, and a basename key handed the first set
        # loaded (whichever material was built first) to every material, e.g. brick to the el steel and the stone
        key = "/".join(os.path.normpath(path).replace("\\", "/").split("/")[-2:])
        key += ("" if colorspace == "sRGB" else "#" + colorspace) + "#" + mode
        im = bpy.data.images.get(key)
        if im is None:
            im = bpy.data.images.load(path, check_existing=False)
            im.name = key
            im.colorspace_settings.name = colorspace
            im.alpha_mode = mode
        return im

    def tex(self, path, vec=None, cs="sRGB", proj="FLAT", blend=0.15, ext="REPEAT", interp="Linear", out="Color",
            alpha=False):
        n = self.new("ShaderNodeTexImage")
        n.image = self.img(path, cs, alpha)
        n.projection = proj
        n.projection_blend = blend
        n.extension = ext
        n.interpolation = interp
        if vec is not None:
            self.link(vec, n.inputs["Vector"])
        return n.outputs[out] if out else n

    def noise(self, vec=None, scale=5.0, detail=4.0, rough=0.5, dist=0.0, out="Fac", dims="3D"):
        n = self.new("ShaderNodeTexNoise")
        n.noise_dimensions = dims
        if vec is not None:
            self.link(vec, n.inputs["Vector"])
        n.inputs["Scale"].default_value = scale
        n.inputs["Detail"].default_value = detail
        n.inputs["Roughness"].default_value = rough
        n.inputs["Distortion"].default_value = dist
        return n.outputs[out]

    def voronoi(self, vec=None, scale=5.0, out="Distance", feature="F1", rand=1.0):
        n = self.new("ShaderNodeTexVoronoi")
        n.feature = feature
        if vec is not None:
            self.link(vec, n.inputs["Vector"])
        n.inputs["Scale"].default_value = scale
        n.inputs["Randomness"].default_value = rand
        return n.outputs[out]

    def wave(self, vec=None, scale=5.0, distortion=0.0, detail=2.0, kind="BANDS", direction="X", profile="SIN"):
        n = self.new("ShaderNodeTexWave")
        n.wave_type = kind
        if kind == "BANDS":
            n.bands_direction = direction
        n.wave_profile = profile
        if vec is not None:
            self.link(vec, n.inputs["Vector"])
        n.inputs["Scale"].default_value = scale
        n.inputs["Distortion"].default_value = distortion
        n.inputs["Detail"].default_value = detail
        return n.outputs["Fac"]

    def math(self, op, a, b=None, c=None, clamp=False):
        n = self.new("ShaderNodeMath", operation=op)
        n.use_clamp = clamp
        self._set(n.inputs[0], a)
        if b is not None:
            self._set(n.inputs[1], b)
        if c is not None:
            self._set(n.inputs[2], c)
        return n.outputs[0]

    def vmath(self, op, a, b=None, out=0):
        n = self.new("ShaderNodeVectorMath", operation=op)
        self._set(n.inputs[0], a)
        if b is not None:
            self._set(n.inputs[1], b)
        return n.outputs[out]

    def sep(self, vec):
        n = self.new("ShaderNodeSeparateXYZ")
        self._set(n.inputs[0], vec)
        return n.outputs["X"], n.outputs["Y"], n.outputs["Z"]

    def sepc(self, col):
        n = self.new("ShaderNodeSeparateColor")
        self._set(n.inputs[0], col)
        return n.outputs[0], n.outputs[1], n.outputs[2]

    def comb(self, x, y, z):
        n = self.new("ShaderNodeCombineXYZ")
        self._set(n.inputs[0], x)
        self._set(n.inputs[1], y)
        self._set(n.inputs[2], z)
        return n.outputs[0]

    def mix(self, a, b, fac, mode="MIX", clamp=True):
        n = self.new("ShaderNodeMix")
        n.data_type = "RGBA"
        n.blend_type = mode
        n.clamp_result = clamp
        ins = [s for s in n.inputs if s.type == "RGBA"]
        self._set(n.inputs["Factor"] if "Factor" in n.inputs else n.inputs[0], fac)
        self._set(ins[0], a)
        self._set(ins[1], b)
        outs = [s for s in n.outputs if s.type == "RGBA"]
        return outs[0]

    def mixf(self, a, b, fac):
        n = self.new("ShaderNodeMix")
        n.data_type = "FLOAT"
        ins = [s for s in n.inputs if s.type == "VALUE"]
        self._set(ins[0], fac)
        self._set(ins[1], a)
        self._set(ins[2], b)
        return [s for s in n.outputs if s.type == "VALUE"][0]

    def ramp(self, fac, stops, interp="LINEAR", out="Color"):
        n = self.new("ShaderNodeValToRGB")
        n.color_ramp.interpolation = interp
        els = n.color_ramp.elements
        while len(els) > 1:
            els.remove(els[-1])
        for i, (pos, col) in enumerate(stops):
            e = els[0] if i == 0 else els.new(pos)
            e.position = pos
            if isinstance(col, (int, float)):
                col = (col, col, col, 1.0)
            elif len(col) == 3:
                col = (col[0], col[1], col[2], 1.0)
            e.color = col
        self._set(n.inputs["Fac"], fac)
        return n.outputs[out]

    def hsv(self, col, h=0.5, s=1.0, v=1.0, fac=1.0):
        n = self.new("ShaderNodeHueSaturation")
        self._set(n.inputs["Hue"], h)
        self._set(n.inputs["Saturation"], s)
        self._set(n.inputs["Value"], v)
        self._set(n.inputs["Fac"], fac)
        self._set(n.inputs["Color"], col)
        return n.outputs["Color"]

    def ao(self, dist=0.3, samples=16, only_local=False, inside=False):
        n = self.new("ShaderNodeAmbientOcclusion")
        n.samples = samples
        n.only_local = only_local
        n.inside = inside
        n.inputs["Distance"].default_value = dist
        return n.outputs["AO"]

    def bump(self, height, strength=0.3, dist=0.01, normal=None):
        n = self.new("ShaderNodeBump")
        self._set(n.inputs["Height"], height)
        n.inputs["Strength"].default_value = strength
        n.inputs["Distance"].default_value = dist
        if normal is not None:
            self._set(n.inputs["Normal"], normal)
        return n.outputs["Normal"]

    def principled(self, base, rough=0.85, metal=0.0, spec=0.3, normal=None, emit=None, estr=0.0, alpha=None, coat=0.0):
        n = self.new("ShaderNodeBsdfPrincipled")
        self._set(n.inputs["Base Color"], base)
        self._set(n.inputs["Roughness"], rough)
        self._set(n.inputs["Metallic"], metal)
        self._set(n.inputs["Specular IOR Level"], spec)
        if normal is not None:
            self._set(n.inputs["Normal"], normal)
        if emit is not None:
            self._set(n.inputs["Emission Color"], emit)
            self._set(n.inputs["Emission Strength"], estr)
        if alpha is not None:
            self._set(n.inputs["Alpha"], alpha)
        if coat:
            self._set(n.inputs["Coat Weight"], coat)
        return n.outputs["BSDF"]

    def emission(self, col, strength=1.0):
        n = self.new("ShaderNodeEmission")
        self._set(n.inputs["Color"], col)
        self._set(n.inputs["Strength"], strength)
        return n.outputs["Emission"]

    def add_shader(self, a, b):
        n = self.new("ShaderNodeAddShader")
        self.link(a, n.inputs[0])
        self.link(b, n.inputs[1])
        return n.outputs[0]

    def mix_shader(self, a, b, fac):
        n = self.new("ShaderNodeMixShader")
        self._set(n.inputs[0], fac)
        self.link(a, n.inputs[1])
        self.link(b, n.inputs[2])
        return n.outputs[0]

    def output(self, shader):
        self.link(shader, self.out.inputs["Surface"])


# ---------------------------------------------------------------- camera-aware texel density

def camera_density(ob, cams, px_h=1266, floor=0.12, cap=1.0, ref_px_per_m=None):
    """Per-face texel demand (px/m) = max over cameras of focal_px / depth, for faces facing and inside the frustum.
    Stored relative to ref in face attribute 'cdens' (multiplied with the authored 'dens')."""
    me = ob.data
    n = len(me.polygons)
    cen = np.empty(n * 3, np.float32)
    me.polygons.foreach_get("center", cen)
    cen = cen.reshape(-1, 3)
    nor = np.empty(n * 3, np.float32)
    me.polygons.foreach_get("normal", nor)
    nor = nor.reshape(-1, 3)
    aspect = 390.0 / 844.0
    demand = np.zeros(n, np.float32)
    for c in cams.values():
        cp = np.array(bl(c["pos"]), np.float32)
        ct = np.array(bl(c["target"]), np.float32)
        f = ct - cp
        f /= np.linalg.norm(f)
        r = np.cross(f, (0, 0, 1))
        r /= np.linalg.norm(r)
        u = np.cross(r, f)
        ty = math.tan(math.radians(c["fov"]) / 2)
        v = cen - cp
        z = v @ f
        ok = z > 0.3
        zx = np.maximum(z, 0.3)
        nx = (v @ r) / (zx * ty * aspect)
        ny = (v @ u) / (zx * ty)
        ok &= (np.abs(nx) < 1.25) & (np.abs(ny) < 1.25)
        facing = np.einsum("ij,ij->i", nor, cp[None, :] - cen) > 0
        ok &= facing
        focal = (px_h / 2.0) / ty
        # mild foreshortening credit: grazing faces need fewer texels across
        cosv = np.abs(np.einsum("ij,ij->i", nor, -(v / np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-6))))
        dem = focal / zx * (0.45 + 0.55 * np.sqrt(cosv))
        demand = np.where(ok, np.maximum(demand, dem), demand)
    ref = ref_px_per_m or max(float(np.percentile(demand[demand > 0], 90)) if np.any(demand > 0) else 1.0, 1.0)
    rel = np.clip(demand / ref, floor, cap)
    rel = np.where(demand > 0, rel, floor)
    a = me.attributes.get("cdens") or me.attributes.new("cdens", "FLOAT", "FACE")
    a.data.foreach_set("value", rel.astype(np.float32))
    return demand


# ---------------------------------------------------------------- atlas UVs

def atlas_unwrap(ob, uv_name="atlas", angle=58.0, margin=0.004, use_cdens=True, quick=False):
    """Smart-project a joined mesh, scale each island by its texel weight (authored dens * camera demand), pack."""
    me = ob.data
    if uv_name not in me.uv_layers:
        me.uv_layers.new(name=uv_name)
    me.uv_layers.active = me.uv_layers[uv_name]
    select_only([ob], ob)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(angle), island_margin=0.0, area_weight=0.0,
                             correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode="OBJECT")
    # island scaling
    bm = bmesh.new()
    bm.from_mesh(me)
    uvl = bm.loops.layers.uv[uv_name]
    dl = bm.faces.layers.float.get("dens")
    cl = bm.faces.layers.float.get("cdens")
    bm.faces.ensure_lookup_table()
    parent = list(range(len(bm.faces)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for e in bm.edges:
        lf = e.link_faces
        if len(lf) != 2:
            continue
        f0, f1 = lf[0], lf[1]
        # same island if the shared edge has identical UVs on both sides
        l0 = [l for l in f0.loops if l.edge == e][0]
        l1 = [l for l in f1.loops if l.edge == e][0]
        a0, b0 = l0[uvl].uv, l0.link_loop_next[uvl].uv
        a1, b1 = l1[uvl].uv, l1.link_loop_next[uvl].uv
        if (a0 - b1).length < 1e-5 and (b0 - a1).length < 1e-5:
            ra, rb = find(f0.index), find(f1.index)
            if ra != rb:
                parent[ra] = rb
    groups = {}
    for f in bm.faces:
        groups.setdefault(find(f.index), []).append(f)
    # cut long islands (a 15 m wall, an 8 m awning) into near-square chunks along their long axis, so one strip
    # does not cap the packing scale (and each chunk gets its own camera-driven density); chunks are told apart
    # by moving them far away before the repack
    chunks = []
    ncut = 0
    for faces in groups.values():
        if len(faces) < 4:
            chunks.append(faces)
            continue
        uvs = np.array([l[uvl].uv[:] for f in faces for l in f.loops])
        mn, mx = uvs.min(0), uvs.max(0)
        ext = mx - mn
        ax = int(ext[1] > ext[0])
        aspect = ext[ax] / max(ext[1 - ax], 1e-6)
        if aspect < 2.2:
            chunks.append(faces)
            continue
        n = int(min(6, max(2, round(aspect / 1.5))))
        parts = [[] for _ in range(n)]
        for f in faces:
            c = float(np.mean([l[uvl].uv[ax] for l in f.loops]))
            k = min(int((c - mn[ax]) / max(ext[ax], 1e-9) * n), n - 1)
            parts[k].append(f)
            if k:
                for l in f.loops:
                    uvv = l[uvl].uv
                    l[uvl].uv = (uvv[0] + 50.0 * k, uvv[1] + 50.0 * (ncut + 1))
        chunks.extend(pp for pp in parts if pp)
        ncut += 1
    for faces in chunks:
        ws = []
        areas = []
        for f in faces:
            w = f[dl] if dl is not None else 1.0
            if use_cdens and cl is not None:
                w *= f[cl]
            ws.append(w)
            areas.append(f.calc_area())
        ws = np.array(ws)
        areas = np.array(areas) + 1e-9
        order = np.argsort(ws)
        cum = np.cumsum(areas[order]) / areas.sum()
        w = float(ws[order][min(np.searchsorted(cum, 0.8), len(ws) - 1)])
        w = max(w, 1e-3)
        cu = np.zeros(2)
        cnt = 0
        for f in faces:
            for l in f.loops:
                cu += np.array(l[uvl].uv)
                cnt += 1
        cu /= max(cnt, 1)
        for f in faces:
            for l in f.loops:
                uvv = l[uvl].uv
                l[uvl].uv = ((uvv[0] - cu[0]) * w + cu[0], (uvv[1] - cu[1]) * w + cu[1])
    bm.to_mesh(me)
    bm.free()
    me.uv_layers.active = me.uv_layers[uv_name]
    select_only([ob], ob)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    kw = dict(rotate=True, scale=True, margin=margin, margin_method="FRACTION")
    try:
        bpy.ops.uv.pack_islands(shape_method="AABB" if quick else "CONCAVE", rotate_method="AXIS_ALIGNED", **kw)
    except TypeError:
        bpy.ops.uv.pack_islands(**kw)
    bpy.ops.object.mode_set(mode="OBJECT")
    return len(groups)


def uv_density_report(ob, uv_name, size):
    """Achieved texels/m (median, p10, p90) weighted by area."""
    me = ob.data
    uvd = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers[uv_name].data.foreach_get("uv", uvd)
    uvd = uvd.reshape(-1, 2) * size
    res = []
    for poly in me.polygons:
        idx = list(poly.loop_indices)
        if len(idx) < 3:
            continue
        pts = uvd[idx]
        a = 0.0
        for k in range(1, len(pts) - 1):
            e1 = pts[k] - pts[0]
            e2 = pts[k + 1] - pts[0]
            a += abs(e1[0] * e2[1] - e1[1] * e2[0]) * 0.5
        if poly.area > 1e-6:
            res.append((math.sqrt(a / poly.area), poly.area))
    if not res:
        return {}
    d = np.array(res)
    order = np.argsort(d[:, 0])
    cum = np.cumsum(d[order, 1]) / d[:, 1].sum()
    q = lambda t: float(d[order, 0][min(np.searchsorted(cum, t), len(d) - 1)])
    return {"p10": round(q(0.1), 1), "median": round(q(0.5), 1), "p90": round(q(0.9), 1), "area_m2": round(float(d[:, 1].sum()), 1)}


# ---------------------------------------------------------------- baking

def cycles_setup(samples=256, threshold=0.02, bounces=4, device="CPU"):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = device
    sc.cycles.samples = samples
    sc.cycles.use_adaptive_sampling = True
    sc.cycles.adaptive_threshold = threshold
    sc.cycles.max_bounces = bounces
    sc.cycles.diffuse_bounces = bounces
    sc.cycles.glossy_bounces = 2
    sc.cycles.transmission_bounces = 4
    sc.cycles.transparent_max_bounces = 8
    sc.cycles.sample_clamp_indirect = 6.0
    sc.cycles.use_denoising = False
    sc.render.bake.margin_type = "EXTEND"


def _bake_nodes(ob, image):
    """Add an active Image Texture node with `image` to every material of ob."""
    added = []
    for slot in ob.material_slots:
        m = slot.material
        if m is None:
            continue
        nt = m.node_tree
        n = nt.nodes.new("ShaderNodeTexImage")
        n.name = "__bake__"
        n.image = image
        nt.nodes.active = n
        n.select = True
        added.append((m, n))
    return added


def _remove_bake_nodes(added):
    for m, n in added:
        m.node_tree.nodes.remove(n)


def bake_image(ob, size, kind="COMBINED", margin=16, passes=None, uv_name="atlas", name=None, samples=None):
    sc = bpy.context.scene
    if samples:
        sc.cycles.samples = samples
    img = bpy.data.images.new(name or ("bake_" + ob.name), size, size, alpha=True, float_buffer=True)
    img.colorspace_settings.name = "Linear Rec.709" if "Linear Rec.709" in [c.name for c in bpy.types.ColorManagedInputColorspaceSettings.bl_rna.properties["name"].enum_items] else "Non-Color"
    img.generated_color = (0, 0, 0, 0)
    me = ob.data
    me.uv_layers.active = me.uv_layers[uv_name]
    added = _bake_nodes(ob, img)
    select_only([ob], ob)
    kw = dict(type=kind, margin=margin, margin_type="EXTEND", use_clear=True, target="IMAGE_TEXTURES",
              use_selected_to_active=False)
    if passes is not None:
        kw["pass_filter"] = set(passes)
    t0 = time.perf_counter()
    bpy.ops.object.bake(**kw)
    log("bake %s %s %dpx %.1fs" % (ob.name, kind, size, time.perf_counter() - t0))
    _remove_bake_nodes(added)
    px = np.empty(size * size * 4, np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(size, size, 4)
    bpy.data.images.remove(img)
    return px


def bake_vertex_light(ob, attr="Lit", samples=None):
    """Bake diffuse lighting (direct+indirect, no albedo) into a POINT float colour attribute."""
    sc = bpy.context.scene
    if samples:
        sc.cycles.samples = samples
    me = ob.data
    ca = me.color_attributes.get(attr) or me.color_attributes.new(attr, "FLOAT_COLOR", "POINT")
    me.color_attributes.active_color = ca
    select_only([ob], ob)
    t0 = time.perf_counter()
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, target="VERTEX_COLORS",
                        use_selected_to_active=False)
    log("bake vertex light %s (%d verts) %.1fs" % (ob.name, len(me.vertices), time.perf_counter() - t0))
    arr = np.empty(len(me.vertices) * 4, np.float32)
    ca.data.foreach_get("color", arr)
    return arr.reshape(-1, 4)


def _corner_geometry(ob):
    """Per-corner positions, per-corner polygon index, polygon centres and normals (object = world space)."""
    me = ob.data
    nl, npoly = len(me.loops), len(me.polygons)
    co = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    lv = np.empty(nl, np.int32)
    me.loops.foreach_get("vertex_index", lv)
    ls = np.empty(npoly, np.int32)
    lt = np.empty(npoly, np.int32)
    me.polygons.foreach_get("loop_start", ls)
    me.polygons.foreach_get("loop_total", lt)
    lp = np.repeat(np.arange(npoly, dtype=np.int32), lt)
    cen = np.empty(npoly * 3, np.float32)
    me.polygons.foreach_get("center", cen)
    nor = np.empty(npoly * 3, np.float32)
    me.polygons.foreach_get("normal", nor)
    return co[lv], lp, cen.reshape(-1, 3), nor.reshape(-1, 3), lv


def bake_probe_points(pts, nrm, samples=None, name="__probe__", eps=0.004, size=0.003):
    """Diffuse light (direct+indirect, no albedo) at arbitrary points with given normals.

    One tiny triangle per point, offset eps along its normal and invisible to every ray type, is vertex-baked;
    the three vertices of each triangle are averaged. Used instead of baking at mesh vertices, which sit exactly
    on corners where thin parts meet other geometry (inside a rail, a post or a wall) and bake to zero."""
    sc = bpy.context.scene
    if samples:
        sc.cycles.samples = samples
    n = len(pts)
    if n == 0:
        return np.zeros((0, 3), np.float32)
    nrm = nrm / np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-9)
    ref = np.where(np.abs(nrm[:, 2:3]) < 0.9, np.array([[0.0, 0.0, 1.0]]), np.array([[1.0, 0.0, 0.0]]))
    t1 = np.cross(ref, nrm)
    t1 /= np.maximum(np.linalg.norm(t1, axis=1, keepdims=True), 1e-9)
    t2 = np.cross(nrm, t1)
    base = pts + nrm * eps
    v = np.empty((n, 3, 3), np.float32)
    v[:, 0] = base - (t1 + t2) * size * 0.5
    v[:, 1] = base + t1 * size - (t1 + t2) * size * 0.5
    v[:, 2] = base + t2 * size - (t1 + t2) * size * 0.5
    me = bpy.data.meshes.new(name)
    me.vertices.add(n * 3)
    me.vertices.foreach_set("co", v.reshape(-1))
    me.loops.add(n * 3)
    me.loops.foreach_set("vertex_index", np.arange(n * 3, dtype=np.int32))
    me.polygons.add(n)
    me.polygons.foreach_set("loop_start", np.arange(0, n * 3, 3, dtype=np.int32))
    me.update(calc_edges=True)
    me.materials.append(get_mat("bake_white"))
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    for k in ("visible_shadow", "visible_diffuse", "visible_glossy", "visible_transmission", "visible_volume_scatter"):
        setattr(ob, k, False)
    ca = me.color_attributes.new("Lit", "FLOAT_COLOR", "POINT")
    me.color_attributes.active_color = ca
    select_only([ob], ob)
    t0 = time.perf_counter()
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, target="VERTEX_COLORS",
                        use_selected_to_active=False)
    arr = np.empty(n * 3 * 4, np.float32)
    ca.data.foreach_get("color", arr)
    log("bake probes %s (%d points) %.1fs" % (name, n, time.perf_counter() - t0))
    bpy.data.objects.remove(ob, do_unlink=True)
    bpy.data.meshes.remove(me)
    bpy.context.view_layer.update()
    return arr.reshape(n, 3, 4)[:, :, :3].mean(axis=1)


def fill_dark_corners(ob, lit_c, lp, thresh=2e-3, passes=6, keep=0.75):
    """Corners that still bake (near) zero: take the mean of the lit corners of their own face, then (for faces
    with no lit corner) keep * the mean of lit faces that share a vertex position. Returns (lit_c, stats)."""
    lum = lit_c @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    bad = lum < thresh
    npoly = int(lp.max()) + 1 if len(lp) else 0
    good = ~bad
    gsum = np.zeros((npoly, 3), np.float64)
    np.add.at(gsum, lp[good], lit_c[good])
    gcnt = np.bincount(lp[good], minlength=npoly)
    face_mean = np.where(gcnt[:, None] > 0, gsum / np.maximum(gcnt, 1)[:, None], 0.0)
    out = lit_c.copy()
    fix = bad & (gcnt[lp] > 0)
    out[fix] = face_mean[lp[fix]]
    dead = gcnt == 0
    stats = {"corners": int(len(lp)), "zero_corners": int(bad.sum()), "dead_faces": int(dead.sum())}
    if dead.any():
        # neighbour faces through shared (rounded) vertex positions
        me = ob.data
        co = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get("co", co)
        key = np.round(co.reshape(-1, 3) / 0.002).astype(np.int64)
        _, vid = np.unique(key, axis=0, return_inverse=True)
        lv = np.empty(len(me.loops), np.int32)
        me.loops.foreach_get("vertex_index", lv)
        cv = vid.reshape(-1)[lv]
        val = face_mean.copy()
        ok = ~dead
        for _ in range(passes):
            if ok.all():
                break
            vs = np.zeros((cv.max() + 1, 3), np.float64)
            vc = np.zeros(cv.max() + 1)
            m = ok[lp]
            np.add.at(vs, cv[m], val[lp[m]])
            np.add.at(vc, cv[m], 1)
            fs = np.zeros((npoly, 3), np.float64)
            fc = np.zeros(npoly)
            hit = vc[cv] > 0
            np.add.at(fs, lp[hit], vs[cv[hit]] / vc[cv[hit]][:, None])
            np.add.at(fc, lp[hit], 1)
            newly = (~ok) & (fc > 0)
            val[newly] = fs[newly] / fc[newly][:, None] * keep
            ok = ok | newly
        m = dead[lp] & ok[lp]
        out[m] = val[lp[m]]
        stats["dead_faces_left"] = int((~ok).sum())
    return out.astype(np.float32), stats


def bake_light_corners(ob, samples=None, pull=0.3, eps=0.004):
    """Per-corner diffuse light for a vertex-lit mesh: probes pulled `pull` of the way from each corner toward its
    face centre and eps off the face, zero corners filled from their face / neighbours. -> (lit_c, lp, lv, stats)"""
    pos_c, lp, cen, nor, lv = _corner_geometry(ob)
    pts = pos_c + (cen[lp] - pos_c) * pull
    lit = bake_probe_points(pts, nor[lp], samples=samples, name="__probe_" + ob.name, eps=eps)
    raw = lit
    lit, st = fill_dark_corners(ob, lit, lp)
    log("probe light %s: %s" % (ob.name, st))
    st["_raw"] = raw
    st["_pts"] = pts
    return lit, lp, lv, st


def corners_to_points(ob, lit_c, lv):
    """Average per-corner values into a POINT attribute (shared vertices get the mean of their corners)."""
    nv = len(ob.data.vertices)
    s = np.zeros((nv, 3), np.float64)
    c = np.zeros(nv)
    np.add.at(s, lv, lit_c)
    np.add.at(c, lv, 1)
    return (s / np.maximum(c, 1)[:, None]).astype(np.float32)


def bake_albedo(ob, size, uv_name="atlas", margin=24, samples=4):
    """Diffuse colour (albedo) bake on the atlas UVs, same layout as bake_image: (size, size, 3) linear."""
    sc = bpy.context.scene
    keep = sc.cycles.samples
    px = bake_image(ob, size, "DIFFUSE", margin=margin, passes={"COLOR"}, uv_name=uv_name, samples=samples,
                    name="albedo_" + ob.name)
    sc.cycles.samples = keep
    return px[..., :3]


# ---------------------------------------------------------------- image output

def lin_to_srgb_np(x):
    x = np.clip(x, 0.0, 1.0)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1.0 / 2.4) - 0.055)


def srgb_to_lin_np(x):
    return np.where(x <= 0.04045, x / 12.92, np.power((x + 0.055) / 1.055, 2.4))


def downsample2(px):
    h, w = px.shape[:2]
    return px.reshape(h // 2, 2, w // 2, 2, -1).mean(axis=(1, 3))


def write_image(arr_lin_rgba_or_rgb, path, quality=90, srgb=True, flip=True):
    """Write a float linear image (H,W,3|4, bottom-up Blender order) as sRGB JPG/PNG via OpenImageIO."""
    import OpenImageIO as oiio
    a = np.asarray(arr_lin_rgba_or_rgb, np.float32)
    if flip:
        a = a[::-1]
    ch = a.shape[2]
    if srgb:
        rgb = lin_to_srgb_np(a[..., :3])
        if ch == 4:
            a = np.concatenate([rgb, np.clip(a[..., 3:4], 0, 1)], axis=-1)
        else:
            a = rgb
    a8 = np.clip(np.round(a * 255.0), 0, 255).astype(np.uint8)
    h, w, ch = a8.shape
    spec = oiio.ImageSpec(w, h, ch, oiio.UINT8)
    if path.lower().endswith((".jpg", ".jpeg")):
        spec.attribute("Compression", "jpeg:%d" % quality)
        spec.attribute("jpeg:subsampling", "4:2:0")
    out = oiio.ImageOutput.create(path)
    out.open(path, spec)
    out.write_image(a8)
    out.close()
    return os.path.getsize(path)


# ---------------------------------------------------------------- export material + GLB

def export_material(name, image_path=None, color=(1, 1, 1), vertex_color=None, alpha_clip=None, blend=False,
                    emissive_path=None, double=False):
    """Simple Principled material the glTF exporter understands: baseColor (texture [* COLOR_0])."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nb = NB(m)
    base = color
    alpha = None
    if image_path:
        t = nb.new("ShaderNodeTexImage")
        t.image = bpy.data.images.load(image_path, check_existing=True)
        t.image.colorspace_settings.name = "sRGB"
        t.interpolation = "Linear"
        uvn = nb.new("ShaderNodeUVMap")
        uvn.uv_map = "UVMap"
        nb.link(uvn.outputs["UV"], t.inputs["Vector"])
        base = t.outputs["Color"]
        if alpha_clip is not None or blend:
            t.image.alpha_mode = "STRAIGHT"
            alpha = t.outputs["Alpha"]
    if vertex_color:
        vc = nb.new("ShaderNodeVertexColor")
        vc.layer_name = vertex_color
        if image_path:
            base = nb.mix(base, vc.outputs["Color"], 1.0, "MULTIPLY", clamp=False)
        else:
            base = vc.outputs["Color"]
    emit = None
    if emissive_path:
        te = nb.new("ShaderNodeTexImage")
        te.image = bpy.data.images.load(emissive_path, check_existing=True)
        te.image.colorspace_settings.name = "sRGB"
        uvn = nb.new("ShaderNodeUVMap")
        uvn.uv_map = "UVMap"
        nb.link(uvn.outputs["UV"], te.inputs["Vector"])
        emit = te.outputs["Color"]
    sh = nb.principled(base, rough=1.0, metal=0.0, spec=0.0, alpha=alpha, emit=emit, estr=1.0 if emit is not None else 0.0)
    nb.output(sh)
    m.use_backface_culling = not double
    if alpha_clip is not None:
        try:
            m.surface_render_method = "DITHERED"
        except Exception:
            pass
        m["gltf_alpha_cutoff"] = alpha_clip
        try:
            m.blend_method = "CLIP"
            m.alpha_threshold = alpha_clip
        except Exception:
            pass
    elif blend:
        try:
            m.surface_render_method = "BLENDED"
        except Exception:
            pass
        try:
            m.blend_method = "BLEND"
        except Exception:
            pass
    return m


def set_origin(ob, center):
    """Move the object origin to `center` (Blender coords) without moving the geometry: the glTF node then carries
    the translation, which three.js uses to sort transparent meshes and as the pivot for runtime animation."""
    from mathutils import Matrix, Vector
    c = Vector(center)
    ob.data.transform(Matrix.Translation(-c))
    ob.location = c


def finalize_for_export(ob, mat, keep_uv="atlas", keep_color=None):
    """Replace materials with `mat`, keep one UV layer (renamed UVMap) and optionally one colour attribute."""
    me = ob.data
    me.materials.clear()
    me.materials.append(mat)
    me.polygons.foreach_set("material_index", np.zeros(len(me.polygons), np.int32))
    for lay in list(me.uv_layers):
        if lay.name != keep_uv:
            me.uv_layers.remove(lay)
    if keep_uv and keep_uv in me.uv_layers:
        me.uv_layers[keep_uv].name = "UVMap"
    for ca in list(me.color_attributes):
        if ca.name != keep_color:
            me.color_attributes.remove(ca)
    for a in list(me.attributes):
        if a.name in ("dens", "cdens", "fattr"):
            me.attributes.remove(a)
    me.polygons.foreach_set("use_smooth", np.zeros(len(me.polygons), bool))


def export_glb(objs, path):
    select_only(objs, objs[0])
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_apply=False, export_yup=True,
        export_texcoords=True, export_normals=True, export_tangents=False, export_materials="EXPORT",
        export_image_format="AUTO", export_vertex_color="MATERIAL", export_all_vertex_colors=False,
        export_extras=True, export_cameras=False, export_lights=False, export_animations=False,
        export_skins=False, export_morph=False)
    log("exported %s %.1f KB" % (path, os.path.getsize(path) / 1024))
