"""Blender-side helpers for the Cat Beef hero-prop pipeline (sedan, boxes, props).

All geometry is authored in glTF/three.js world coordinates (metres, +Y up, the camera
looks toward -Z, the sedan front faces +Z) because src/render/layout.json uses them.
Conversion to Blender: Blender (x, y, z) = glTF (x, -z, y).

Pipeline per asset:
  parts (numpy) -> UV-pack islands per atlas -> Blender objects -> Cycles bakes of
  G-buffers (position, normal, part id) and lighting (diffuse, AO, glossy from a camera)
  -> numpy painting (lib/paint.py) -> JPG/PNG textures -> GLB with custom props (extras).
"""
import json
import math
import os
import sys
import time

import bpy
import bmesh
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
PROPS_DIR = os.path.dirname(HERE)
REPO = os.path.abspath(os.path.join(PROPS_DIR, '..', '..'))
BUILD = os.path.join(PROPS_DIR, '_build')
PUBLIC_SET = os.path.join(REPO, 'public', 'assets', 'set')
TEX_SRC = os.path.join(REPO, 'assets-src', 'textures')
os.makedirs(BUILD, exist_ok=True)
os.makedirs(PUBLIC_SET, exist_ok=True)

with open(os.path.join(REPO, 'src', 'render', 'layout.json'), 'r', encoding='utf-8') as fh:
    LAYOUT = json.load(fh)

T0 = time.perf_counter()


def log(*a):
    print('[%7.2fs]' % (time.perf_counter() - T0), *a)
    sys.stdout.flush()


def args():
    argv = sys.argv
    return argv[argv.index('--') + 1:] if '--' in argv else []


# ----------------------------------------------------------------------------- coordinates

def g2b(v):
    """glTF (x, y, z) -> Blender (x, -z, y). Works on (..., 3) arrays."""
    v = np.asarray(v, np.float64)
    return np.stack([v[..., 0], -v[..., 2], v[..., 1]], -1)


def b2g(v):
    v = np.asarray(v, np.float64)
    return np.stack([v[..., 0], v[..., 2], -v[..., 1]], -1)


def gvec(v):
    return Vector(g2b(np.asarray(v, np.float64)).tolist())


G2B = np.array([[1.0, 0.0, 0.0], [0.0, 0.0, -1.0], [0.0, 1.0, 0.0]])   # g2b as a matrix


def rot_y(deg):
    """3x3 rotation about glTF +Y (three.js rotation.y)."""
    a = math.radians(deg)
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]], np.float64)


# ----------------------------------------------------------------------------- scene reset

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    for coll in (bpy.data.objects, bpy.data.meshes, bpy.data.materials, bpy.data.images,
                 bpy.data.cameras, bpy.data.lights, bpy.data.worlds, bpy.data.curves):
        for b in list(coll):
            coll.remove(b)
    sc = bpy.context.scene
    sc.world = bpy.data.worlds.new('World')
    return sc


# ----------------------------------------------------------------------------- parts

KIND_IDS = {}


def kind_id(kind):
    if kind not in KIND_IDS:
        KIND_IDS[kind] = len(KIND_IDS) + 1
    return KIND_IDS[kind]


class Part:
    """A piece of geometry in glTF coordinates with per-vertex island UVs (metres)."""

    def __init__(self, name, V, F, UV=None, kind='paint', atlas='body', obj='body',
                 density=1.0, smooth=True, rot_ok=True, sharp=None, uv_fixed=None):
        self.name = name
        self.V = np.asarray(V, np.float64).reshape(-1, 3)
        if isinstance(F, np.ndarray):
            self.F = [tuple(int(i) for i in f) for f in F]
        else:
            self.F = [tuple(int(i) for i in f) for f in F]
        self.UV = None if UV is None else np.asarray(UV, np.float64).reshape(-1, 2)
        self.kind = kind
        self.atlas = atlas
        self.obj = obj
        self.density = density
        self.smooth = smooth
        self.rot_ok = rot_ok
        self.sharp = sharp          # per-part sharp angle (deg) or None
        self.uv_fixed = uv_fixed    # (u0, v0, u1, v1) region in atlas: skip packing
        self.index = -1
        if self.UV is None:
            self.UV = auto_planar_uv(self.V, self.F)

    def copy(self, **kw):
        p = Part(self.name, self.V.copy(), list(self.F), self.UV.copy(), self.kind, self.atlas,
                 self.obj, self.density, self.smooth, self.rot_ok, self.sharp, self.uv_fixed)
        for k, v in kw.items():
            setattr(p, k, v)
        return p

    def transformed(self, M=None, t=(0, 0, 0)):
        p = self.copy()
        if M is not None:
            p.V = p.V @ np.asarray(M).T
        p.V = p.V + np.asarray(t)
        return p

    def tri_count(self):
        return sum(len(f) - 2 for f in self.F)


def auto_planar_uv(V, F):
    """Project onto the plane perpendicular to the dominant average normal."""
    if len(F) == 0:
        return np.zeros((len(V), 2))
    n = np.zeros(3)
    for f in F[: min(len(F), 4000)]:
        a, b, c = V[f[0]], V[f[1]], V[f[2]]
        n += np.cross(b - a, c - a)
    ax = int(np.argmax(np.abs(n)))
    if ax == 0:
        return np.stack([V[:, 2] * np.sign(n[0] or 1), V[:, 1]], 1)
    if ax == 1:
        return np.stack([V[:, 0], -V[:, 2] * np.sign(n[1] or 1)], 1)
    return np.stack([V[:, 0] * np.sign(n[2] or 1), V[:, 1]], 1)


def grid_faces(nv, nu, closed_u=False, flip=False):
    """Quad faces for an (nv rows, nu cols) row-major vertex grid."""
    F = []
    cols = nu if closed_u else nu - 1
    for i in range(nv - 1):
        for j in range(cols):
            a = i * nu + j
            b = i * nu + (j + 1) % nu
            c = (i + 1) * nu + (j + 1) % nu
            d = (i + 1) * nu + j
            F.append((a, d, c, b) if flip else (a, b, c, d))
    return F


def grid_uv(G):
    """Arc-length UVs for a grid G (nv, nu, 3): u along rows, v along columns."""
    du = np.linalg.norm(np.diff(G, axis=1), axis=2)
    dv = np.linalg.norm(np.diff(G, axis=0), axis=2)
    U = np.concatenate([np.zeros((G.shape[0], 1)), np.cumsum(du, 1)], 1)
    Vv = np.concatenate([np.zeros((1, G.shape[1])), np.cumsum(dv, 0)], 0)
    # centre each row so islands stay roughly rectangular
    U = U - (U[:, -1:] - U[:, -1:].mean()) * 0.5
    return np.stack([U, Vv], -1).reshape(-1, 2)


def grid_part(name, G, flip=False, closed_u=False, **kw):
    G = np.asarray(G, np.float64)
    nv, nu = G.shape[:2]
    uv = grid_uv(G if not closed_u else np.concatenate([G, G[:, :1]], 1))
    if closed_u:
        # duplicate seam column for UVs
        Gc = np.concatenate([G, G[:, :1]], 1)
        F = grid_faces(nv, nu + 1, closed_u=False, flip=flip)
        return Part(name, Gc.reshape(-1, 3), F, uv, **kw)
    F = grid_faces(nv, nu, flip=flip)
    return Part(name, G.reshape(-1, 3), F, uv, **kw)


def merge_parts(name, parts, **kw):
    V, F, UV = [], [], []
    off = 0
    for p in parts:
        V.append(p.V)
        UV.append(p.UV)
        F.extend(tuple(i + off for i in f) for f in p.F)
        off += len(p.V)
    base = parts[0]
    d = dict(kind=base.kind, atlas=base.atlas, obj=base.obj, density=base.density, smooth=base.smooth,
             rot_ok=base.rot_ok, sharp=base.sharp)
    d.update(kw)
    return Part(name, np.concatenate(V), F, np.concatenate(UV), **d)


# ----------------------------------------------------------------------------- UV packing

def _shelf_pack(sizes, gap):
    """sizes: list of (w, h). Returns positions or None if it overflows the unit square."""
    order = sorted(range(len(sizes)), key=lambda i: -sizes[i][1])
    pos = [None] * len(sizes)
    x, y, shelf_h = gap, gap, 0.0
    for i in order:
        w, h = sizes[i]
        if w + 2 * gap > 1.0 or h + 2 * gap > 1.0:
            return None
        if x + w + gap > 1.0:
            x = gap
            y += shelf_h + gap
            shelf_h = 0.0
        if y + h + gap > 1.0:
            return None
        pos[i] = (x, y)
        x += w + gap
        shelf_h = max(shelf_h, h)
    return pos


def pack_atlas(parts, atlas_px=1024, gap_px=8, aspect=1.0):
    """Scale + place each part's UV island (metres * density) into [0,1]^2 in place.

    aspect = atlas width / height (for non-square atlases)."""
    gap = gap_px / atlas_px
    isl = []
    for p in parts:
        if p.uv_fixed is not None:
            continue
        uv = p.UV * p.density
        lo, hi = uv.min(0), uv.max(0)
        w, h = (hi - lo)
        rot = False
        if p.rot_ok and h > w * 1.25:
            rot = True
            w, h = h, w
        isl.append((p, lo, rot, max(w, 1e-4), max(h, 1e-4)))
    if not isl:
        return 1.0
    lo_s, hi_s = 1e-3, 100.0
    best = None
    for _ in range(40):
        s = math.sqrt(lo_s * hi_s)
        pos = _shelf_pack([(w * s / aspect, h * s) for (_, _, _, w, h) in isl], gap)
        if pos is None:
            hi_s = s
        else:
            lo_s = s
            best = (s, pos)
    s, pos = best
    for (p, lo, rot, w, h), (x, y) in zip(isl, pos):
        uv = (p.UV * p.density - lo)
        if rot:
            uv = np.stack([uv[:, 1], (hi_of(p) - lo)[0] - uv[:, 0]], 1)
        uv = uv * s
        uv[:, 0] /= aspect
        p.UV = uv + np.array([x, y])
    for p in parts:
        if p.uv_fixed is not None:
            u0, v0, u1, v1 = p.uv_fixed
            uv = p.UV
            lo, hi = uv.min(0), uv.max(0)
            p.UV = (uv - lo) / np.maximum(hi - lo, 1e-9) * np.array([u1 - u0, v1 - v0]) + np.array([u0, v0])
    return s


def hi_of(p):
    uv = p.UV * p.density
    return uv.max(0)


# ----------------------------------------------------------------------------- Blender objects

def make_object(name, parts, collection=None, sharp_angle=None):
    """Build one Blender mesh object from parts (glTF coords). Material slots per kind.

    Adds a corner colour attribute 'pid' = (part.index/1024, kind/64, 0, 1)."""
    V, F, UVc, mat_idx, smooth, pid = [], [], [], [], [], []
    kinds = []
    off = 0
    for p in parts:
        if p.kind not in kinds:
            kinds.append(p.kind)
    for p in parts:
        V.append(p.V)
        ki = kinds.index(p.kind)
        for f in p.F:
            F.append(tuple(i + off for i in f))
            UVc.extend(p.UV[i] for i in f)
            mat_idx.append(ki)
            smooth.append(p.smooth)
            pid.extend([(p.index / 1024.0, kind_id(p.kind) / 64.0, 0.0, 1.0)] * len(f))
        off += len(p.V)
    Vb = g2b(np.concatenate(V))
    me = bpy.data.meshes.new(name)
    me.from_pydata(Vb.tolist(), [], F)
    me.update(calc_edges=True)
    uvl = me.uv_layers.new(name='UVMap')
    uvl.data.foreach_set('uv', np.asarray(UVc, np.float32).ravel())
    me.polygons.foreach_set('material_index', np.asarray(mat_idx, np.int32))
    me.polygons.foreach_set('use_smooth', np.asarray(smooth, bool))
    attr = me.color_attributes.new(name='pid', type='FLOAT_COLOR', domain='CORNER')
    attr.data.foreach_set('color', np.asarray(pid, np.float32).ravel())
    if sharp_angle is not None:
        me.set_sharp_from_angle(angle=math.radians(sharp_angle))
    me.validate(verbose=False)
    ob = bpy.data.objects.new(name, me)
    (collection or bpy.context.scene.collection).objects.link(ob)
    ob['_kinds'] = kinds
    return ob


def link_empty(name, loc_g=(0, 0, 0), parent=None):
    e = bpy.data.objects.new(name, None)
    e.empty_display_size = 0.2
    bpy.context.scene.collection.objects.link(e)
    e.location = gvec(loc_g)
    if parent is not None:
        e.parent = parent
        e.matrix_parent_inverse = parent.matrix_world.inverted()
    return e


def parent_keep(child, parent):
    bpy.context.view_layer.update()
    mw = child.matrix_world.copy()
    child.parent = parent
    child.matrix_parent_inverse = parent.matrix_world.inverted()
    child.matrix_world = mw


def select_only(objs, active=None):
    vl = bpy.context.view_layer
    vl.update()
    for o in vl.objects:
        if o is not None:
            o.select_set(False)
    for o in objs:
        o.select_set(True)
    vl.objects.active = active or (objs[0] if objs else None)


def tri_count_obj(ob):
    me = ob.data
    lt = np.empty(len(me.polygons), np.int32)
    me.polygons.foreach_get('loop_total', lt)
    return int((lt - 2).sum())


# ----------------------------------------------------------------------------- materials

def node_mat(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    return m, nt


def bake_material(name, albedo=(0.5, 0.5, 0.5), rough=0.6, metal=0.0, emit=None):
    """Material used while baking: Principled BSDF (switchable), Emission (for id pass),
    an Image Texture node that receives bakes."""
    m, nt = node_mat(name)
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    bsdf.inputs['Base Color'].default_value = (*albedo, 1.0)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    if 'Specular IOR Level' in bsdf.inputs:
        bsdf.inputs['Specular IOR Level'].default_value = 0.5
    em = nt.nodes.new('ShaderNodeEmission')
    attr = nt.nodes.new('ShaderNodeAttribute')
    attr.attribute_name = 'pid'
    attr.attribute_type = 'GEOMETRY'
    nt.links.new(attr.outputs['Color'], em.inputs['Color'])
    em.inputs['Strength'].default_value = 1.0
    nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.name = 'BAKE_TARGET'
    nt.nodes.active = tex
    m['_albedo'] = list(albedo)
    m['_rough'] = rough
    m['_metal'] = metal
    if emit is not None:
        em2 = nt.nodes.new('ShaderNodeEmission')
        em2.name = 'SELF_EMIT'
        em2.inputs['Color'].default_value = (*emit[:3], 1.0)
        em2.inputs['Strength'].default_value = emit[3] if len(emit) > 3 else 1.0
        add = nt.nodes.new('ShaderNodeAddShader')
        add.name = 'ADD'
        nt.links.new(bsdf.outputs['BSDF'], add.inputs[0])
        nt.links.new(em2.outputs['Emission'], add.inputs[1])
        nt.links.new(add.outputs['Shader'], out.inputs['Surface'])
    return m


def set_bake_mode(mats, mode, rough=None):
    """mode: 'diffuse' (white dielectric, rough 1), 'albedo' (bounce colours),
    'glossy' (white metal at given roughness or per-material), 'id' (emission of pid)."""
    for m in mats:
        nt = m.node_tree
        out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
        bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
        em = next(n for n in nt.nodes if n.type == 'EMISSION' and n.name != 'SELF_EMIT')
        add = nt.nodes.get('ADD')
        for l in list(out.inputs['Surface'].links):
            nt.links.remove(l)
        if mode == 'id':
            nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
            continue
        if add is not None and mode == 'albedo':
            nt.links.new(add.outputs['Shader'], out.inputs['Surface'])
        else:
            nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
        if mode == 'albedo':
            bsdf.inputs['Base Color'].default_value = (*m['_albedo'], 1.0)
            bsdf.inputs['Roughness'].default_value = 1.0
            bsdf.inputs['Metallic'].default_value = 0.0
        elif mode == 'glossy':
            bsdf.inputs['Base Color'].default_value = (1, 1, 1, 1)
            bsdf.inputs['Roughness'].default_value = m['_rough'] if rough is None else rough
            bsdf.inputs['Metallic'].default_value = 1.0
        elif mode == 'diffuse':
            bsdf.inputs['Base Color'].default_value = (*m['_albedo'], 1.0)
            bsdf.inputs['Roughness'].default_value = 1.0
            bsdf.inputs['Metallic'].default_value = 0.0


def export_material(name, color_img=None, alpha=False, emissive_img=None, base_color=(1, 1, 1),
                    double=False):
    """Simple Principled material for glTF export (runtime replaces it per loadSet.ts)."""
    m, nt = node_mat(name)
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    bsdf.inputs['Base Color'].default_value = (*base_color, 1.0)
    bsdf.inputs['Roughness'].default_value = 0.8
    bsdf.inputs['Metallic'].default_value = 0.0
    if color_img is not None:
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = color_img
        tex.interpolation = 'Linear'
        nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
        if alpha == 'clip':
            # Math > Round on alpha: the glTF exporter writes alphaMode MASK (cutoff 0.5)
            rnd = nt.nodes.new('ShaderNodeMath')
            rnd.operation = 'ROUND'
            nt.links.new(tex.outputs['Alpha'], rnd.inputs[0])
            nt.links.new(rnd.outputs['Value'], bsdf.inputs['Alpha'])
        elif alpha:
            nt.links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
    if emissive_img is not None:
        tex2 = nt.nodes.new('ShaderNodeTexImage')
        tex2.image = emissive_img
        nt.links.new(tex2.outputs['Color'], bsdf.inputs['Emission Color'])
        bsdf.inputs['Emission Strength'].default_value = 1.0
    if alpha and alpha != 'clip':
        try:
            m.surface_render_method = 'BLENDED'
        except Exception:
            pass
        try:
            m.blend_method = 'BLEND'
        except Exception:
            pass
    m.use_backface_culling = not double
    return m


def load_tex(path, name=None, colorspace='sRGB'):
    img = bpy.data.images.load(path, check_existing=False)
    img.name = name or os.path.basename(path)
    img.colorspace_settings.name = colorspace
    return img


# ----------------------------------------------------------------------------- environment

def env_parts(include_deli=True):
    """Coarse proxies of the street set (layout.json) for bounce light, occlusion and reflections."""
    L = LAYOUT
    P = []

    def box(name, x0, x1, y0, y1, z0, z1, kind):
        V = np.array([[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
                      [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], float)
        F = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (2, 3, 7, 6), (1, 2, 6, 5), (0, 4, 7, 3)]
        P.append(Part(name, V, F, kind=kind, atlas='env', obj='env'))

    def quad(name, a, b, c, d, kind):
        P.append(Part(name, np.array([a, b, c, d], float), [(0, 1, 2, 3)], kind=kind, atlas='env', obj='env'))

    st = L['street']
    sl, sr = L['sidewalkLeft'], L['sidewalkRight']
    # street ground (big)
    quad('street', (sl['xMax'], 0, 40), (sr['xMin'], 0, 40), (sr['xMin'], 0, -120), (sl['xMax'], 0, -120), 'env_asphalt')
    box('sidewalkL', -40, sl['xMax'], -0.5, sl['height'], -120, 40, 'env_concrete')
    box('sidewalkR', sr['xMin'], 40, -0.5, sr['height'], -120, 40, 'env_concrete')
    if include_deli:
        d = L['deli']
        fx = d['facadeX']
        top = d['floors'] * d['floorHeight']
        # facade wall (brick), storefront glass band, awning
        box('deli_wall', fx - 0.4, fx, 0, top, -60, 40, 'env_brick')
        sf = d['storefront']
        quad('deli_glass', (fx + 0.01, 0.35, sf['zTo']), (fx + 0.01, 0.35, sf['zFrom']),
             (fx + 0.01, sf['height'], sf['zFrom']), (fx + 0.01, sf['height'], sf['zTo']), 'env_shopglass')
        aw = d['awning']
        quad('awning', (fx, aw['y'] + 0.55, aw['zTo']), (fx, aw['y'] + 0.55, aw['zFrom']),
             (fx + aw['depth'], aw['y'] - 0.15, aw['zFrom']), (fx + aw['depth'], aw['y'] - 0.15, aw['zTo']), 'env_awning')
        quad('awning_u', (fx + aw['depth'], aw['y'] - 0.15, aw['zTo']), (fx + aw['depth'], aw['y'] - 0.15, aw['zFrom']),
             (fx, aw['y'] + 0.55, aw['zFrom']), (fx, aw['y'] + 0.55, aw['zTo']), 'env_awning')
        quad('awning_v', (fx + aw['depth'], aw['y'] - 0.15, aw['zTo']), (fx + aw['depth'], aw['y'] - 0.15, aw['zFrom']),
             (fx + aw['depth'], aw['y'] - 0.6, aw['zFrom']), (fx + aw['depth'], aw['y'] - 0.6, aw['zTo']), 'env_awning')
    # buildings on the right beyond the el and far down the street
    # distant blocks beyond the el: kept low enough that the golden-hour sun (from +x, 21 deg)
    # still reaches the street and the hood, as in the concept art
    box('bldg_right', 20.0, 26.0, 0, 10, -120, 40, 'env_brick_far')
    box('bldg_end', -20, 20, 0, 30, -95, -90, 'env_brick_far')
    # elevated train structure
    el = L['el']
    x0, x1 = el['xCenter'] - el['width'] / 2 - 0.2, el['xCenter'] + el['width'] / 2 + 0.2
    # the street set's el deck is an open girder/tie lattice (its sidewalk stays sunlit with stripe
    # shadows), so the proxy deck is mostly transparent to the sun (build_env)
    box('el_deck', x0, x1, el['deckY'] - 0.7, el['deckY'], el['zTo'], el['zFrom'], 'env_eldeck')
    z = el['zFrom']
    while z > el['zTo']:
        for cx in el['columnsX']:
            box('el_col', cx - 0.18, cx + 0.18, 0, el['deckY'] - 0.7, z - 0.18, z + 0.18, 'env_steel')
        z -= el['columnSpacingZ']
    # fence (thin, partially transparent in the bake)
    fe = L['fence']
    quad('fence', (fe['x'], 0, fe['zFrom']), (fe['x'], 0, fe['zTo']), (fe['x'], fe['height'], fe['zTo']),
         (fe['x'], fe['height'], fe['zFrom']), 'env_fence')
    return P


ENV_KINDS = {
    'env_asphalt': dict(albedo=(0.075, 0.068, 0.062), rough=0.9),
    'env_concrete': dict(albedo=(0.26, 0.24, 0.215), rough=0.9),
    'env_brick': dict(albedo=(0.20, 0.085, 0.055), rough=0.9),
    'env_brick_far': dict(albedo=(0.16, 0.085, 0.065), rough=0.9),
    # dim warm shop interior: the street set's storefront reads dark from the hood, and a bright
    # proxy here turns the hood's grazing reflection into a milky veil
    'env_shopglass': dict(albedo=(0.03, 0.03, 0.03), rough=0.1, emit=(1.0, 0.78, 0.5, 0.22)),
    'env_awning': dict(albedo=(0.05, 0.10, 0.06), rough=0.9),
    'env_steel': dict(albedo=(0.06, 0.05, 0.045), rough=0.7),
    'env_eldeck': dict(albedo=(0.06, 0.05, 0.045), rough=0.7, alpha=0.18),
    'env_fence': dict(albedo=(0.12, 0.12, 0.12), rough=0.6),
}


def build_env(include_deli=True):
    parts = env_parts(include_deli)
    for i, p in enumerate(parts):
        p.index = 1000
    ob = make_object('ENV', parts)
    mats = {}
    for k in ob['_kinds']:
        spec = ENV_KINDS[k]
        m = bake_material('env_' + k, spec['albedo'], spec['rough'], 0.0, spec.get('emit'))
        ob.data.materials.append(m)
        mats[k] = m
    # chain-link fence and el deck lattice: mostly transparent to light
    for k, alpha in (('env_fence', 0.35), ('env_eldeck', ENV_KINDS['env_eldeck']['alpha'])):
        fm = mats.get(k)
        if fm is not None:
            bsdf = next(n for n in fm.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
            bsdf.inputs['Alpha'].default_value = alpha
    return ob, list(mats.values())


def sun_dir_b():
    d = np.asarray(LAYOUT['lights']['envSunDir'], np.float64)
    d = d / np.linalg.norm(d)
    return g2b(d)


def build_lights(sun_strength=7.0, sky_strength=1.0, sun_angle_deg=2.0):
    """Golden-hour sun along layout.lights.envSunDir + gradient sky world."""
    from paint import hexrgb, srgb_to_lin
    L = LAYOUT['lights']
    sc = bpy.context.scene
    ld = bpy.data.lights.new('Sun', 'SUN')
    ld.energy = sun_strength
    ld.color = tuple(float(c) for c in srgb_to_lin(hexrgb(L['envSunColor'])) / max(srgb_to_lin(hexrgb(L['envSunColor']))))
    ld.angle = math.radians(sun_angle_deg)
    sun = bpy.data.objects.new('Sun', ld)
    sc.collection.objects.link(sun)
    d = Vector(sun_dir_b().tolist())
    sun.rotation_mode = 'QUATERNION'
    sun.rotation_quaternion = d.to_track_quat('-Z', 'Y')

    w = sc.world
    w.use_nodes = True
    nt = w.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputWorld')
    bg = nt.nodes.new('ShaderNodeBackground')
    tc = nt.nodes.new('ShaderNodeTexCoord')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    nt.links.new(tc.outputs['Generated'], sep.inputs[0])
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    # z of view direction: -1..1 -> map 0..1 via math
    mz = nt.nodes.new('ShaderNodeMapRange')
    mz.inputs['From Min'].default_value = -0.05
    mz.inputs['From Max'].default_value = 0.7
    nt.links.new(sep.outputs['Z'], mz.inputs['Value'])
    nt.links.new(mz.outputs['Result'], ramp.inputs['Fac'])
    hz = srgb_to_lin(hexrgb(L['fogColor']))
    zen = srgb_to_lin(hexrgb(L['skyColor']))
    gnd = srgb_to_lin(hexrgb(L['groundColor'])) * 0.6
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[0].color = (*gnd, 1)
    e1 = ramp.color_ramp.elements.new(0.07)
    e1.color = (*(hz * 1.15), 1)
    ramp.color_ramp.elements[1].position = 1.0
    ramp.color_ramp.elements[1].color = (*zen, 1)
    e2 = ramp.color_ramp.elements.new(0.35)
    e2.color = (*(hz * 0.55 + zen * 0.45), 1)
    # sun glow: pow(max(dot(dir, sunTo), 0), k)
    dot = nt.nodes.new('ShaderNodeVectorMath')
    dot.operation = 'DOT_PRODUCT'
    nt.links.new(tc.outputs['Generated'], dot.inputs[0])
    sd = -sun_dir_b()
    dot.inputs[1].default_value = tuple(float(x) for x in sd)
    mx = nt.nodes.new('ShaderNodeMath')
    mx.operation = 'MAXIMUM'
    mx.inputs[1].default_value = 0.0
    nt.links.new(dot.outputs['Value'], mx.inputs[0])
    pw = nt.nodes.new('ShaderNodeMath')
    pw.operation = 'POWER'
    pw.inputs[1].default_value = 12.0
    nt.links.new(mx.outputs['Value'], pw.inputs[0])
    glow = nt.nodes.new('ShaderNodeMix')
    glow.data_type = 'RGBA'
    glow.blend_type = 'ADD'
    nt.links.new(pw.outputs['Value'], glow.inputs['Factor'])
    nt.links.new(ramp.outputs['Color'], glow.inputs['A'])
    sc_lin = srgb_to_lin(hexrgb(L['envSunColor']))
    glow.inputs['B'].default_value = (*(sc_lin * 1.6), 1)
    nt.links.new(glow.outputs['Result'], bg.inputs['Color'])
    bg.inputs['Strength'].default_value = sky_strength
    nt.links.new(bg.outputs['Background'], out.inputs['Surface'])
    return sun


def make_camera(name, shot=None, pos=None, target=None, fov=None, w=390, h=844):
    """Camera from a layout.cameras shot (vertical fov, three.js convention)."""
    if shot is not None:
        s = LAYOUT['cameras'][shot]
        pos, target, fov = s['pos'], s['target'], s['fovDeg']
    cd = bpy.data.cameras.new(name)
    cd.sensor_fit = 'VERTICAL'
    cd.angle_y = math.radians(fov)
    cd.clip_start = 0.05
    cd.clip_end = 300
    ob = bpy.data.objects.new(name, cd)
    bpy.context.scene.collection.objects.link(ob)
    p = gvec(pos)
    t = gvec(target)
    ob.location = p
    ob.rotation_mode = 'QUATERNION'
    ob.rotation_quaternion = (t - p).to_track_quat('-Z', 'Y')
    ob['_pos_g'] = list(pos)
    return ob


# ----------------------------------------------------------------------------- baking

def setup_cycles(samples=128, adaptive=True, threshold=0.02):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = samples
    sc.cycles.use_adaptive_sampling = adaptive
    sc.cycles.adaptive_threshold = threshold
    sc.cycles.max_bounces = 6
    sc.cycles.diffuse_bounces = 3
    sc.cycles.glossy_bounces = 2
    sc.cycles.transparent_max_bounces = 4
    sc.cycles.transmission_bounces = 2
    sc.cycles.use_denoising = False
    sc.cycles.caustics_reflective = False
    sc.cycles.caustics_refractive = False
    sc.cycles.sample_clamp_indirect = 4.0
    sc.render.threads_mode = 'AUTO'
    sc.render.bake.margin_type = 'EXTEND'
    return sc


def new_float_image(name, w, h):
    img = bpy.data.images.new(name, w, h, alpha=True, float_buffer=True)
    img.colorspace_settings.name = 'Non-Color'
    img.generated_color = (0, 0, 0, 0)
    return img


def assign_target(objs, img):
    for ob in objs:
        for slot in ob.material_slots:
            m = slot.material
            if m is None:
                continue
            tex = m.node_tree.nodes.get('BAKE_TARGET')
            tex.image = img
            m.node_tree.nodes.active = tex


def bake(objs, img, kind, samples=64, margin=8, pass_filter=None, view_from='ABOVE_SURFACE', camera=None,
         normal_space='OBJECT'):
    sc = bpy.context.scene
    sc.cycles.samples = samples
    sc.render.bake.view_from = view_from
    if camera is not None:
        sc.camera = camera
    assign_target(objs, img)
    select_only(objs, objs[0])
    kw = dict(type=kind, margin=margin, margin_type='EXTEND', use_clear=False, target='IMAGE_TEXTURES',
              use_selected_to_active=False)
    if pass_filter is not None:
        kw['pass_filter'] = set(pass_filter)
    if kind == 'NORMAL':
        kw['normal_space'] = normal_space
    t = time.perf_counter()
    bpy.ops.object.bake(**kw)
    log('  bake %-9s %4d spp %s -> %.1fs' % (kind, samples, sorted(pass_filter or []), time.perf_counter() - t))
    return img


def pixels(img):
    w, h = img.size
    buf = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(buf)
    return buf.reshape(h, w, 4)


def bake_gbuffers(objs, mats, res, tag, cache=True, light_samples=256, glossy=(), ao_dist=0.5,
                  ao_samples=128, extra=None):
    """Bake position/normal/id/coverage/diffuse/ao (+ glossy per (camera, roughness)).

    Returns dict of numpy arrays (H, W, 4), row 0 = bottom. Cached in _build/<tag>_*.npy keyed
    by a geometry signature."""
    W, H = res if isinstance(res, (tuple, list)) else (res, res)
    gsig = [(c.name, [round(v, 4) for row in c.matrix_world for v in row], round(c.data.angle_y, 5), r)
            for (c, r) in glossy]
    sig = geometry_signature(objs) + '|%dx%d|%d|%s|%s|%s|%d' % (W, H, light_samples, gsig, ao_dist, extra, ao_samples)
    sig_path = os.path.join(BUILD, tag + '_sig.txt')
    names = ['pos', 'nrm', 'pid', 'cov', 'dif', 'ao'] + ['gl%d' % i for i in range(len(glossy))]
    if cache and os.path.exists(sig_path) and open(sig_path).read() == sig and all(
            os.path.exists(os.path.join(BUILD, '%s_%s.npy' % (tag, n))) for n in names):
        log('bake cache hit:', tag)
        return {n: np.load(os.path.join(BUILD, '%s_%s.npy' % (tag, n))) for n in names}
    log('baking', tag, '%dx%d' % (W, H))
    out = {}
    sc = bpy.context.scene
    set_bake_mode(mats, 'albedo')
    img = bake(objs, new_float_image(tag + '_cov', W, H), 'POSITION', samples=1, margin=0)
    out['cov'] = pixels(img)
    img = bake(objs, new_float_image(tag + '_pos', W, H), 'POSITION', samples=1, margin=8)
    out['pos'] = pixels(img)
    img = bake(objs, new_float_image(tag + '_nrm', W, H), 'NORMAL', samples=1, margin=8)
    out['nrm'] = pixels(img)
    set_bake_mode(mats, 'id')
    img = bake(objs, new_float_image(tag + '_pid', W, H), 'EMIT', samples=1, margin=8)
    out['pid'] = pixels(img)
    set_bake_mode(mats, 'albedo')
    img = bake(objs, new_float_image(tag + '_dif', W, H), 'DIFFUSE', samples=light_samples, margin=8,
               pass_filter={'DIRECT', 'INDIRECT'})
    out['dif'] = pixels(img)
    sc.world.light_settings.distance = ao_dist
    img = bake(objs, new_float_image(tag + '_ao', W, H), 'AO', samples=ao_samples, margin=8)
    out['ao'] = pixels(img)
    for i, (cam, rough) in enumerate(glossy):
        set_bake_mode(mats, 'glossy', rough=rough)
        img = bake(objs, new_float_image(tag + '_gl%d' % i, W, H), 'GLOSSY', samples=max(64, light_samples // 2),
                   margin=8, pass_filter={'DIRECT', 'INDIRECT'}, view_from='ACTIVE_CAMERA', camera=cam)
        out['gl%d' % i] = pixels(img)
    set_bake_mode(mats, 'albedo')
    for n in names:
        np.save(os.path.join(BUILD, '%s_%s.npy' % (tag, n)), out[n])
    with open(sig_path, 'w') as fh:
        fh.write(sig)
    return out


def geometry_signature(objs):
    import hashlib
    h = hashlib.sha1()
    for ob in sorted(objs, key=lambda o: o.name):
        me = ob.data
        co = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get('co', co)
        uv = np.empty(len(me.loops) * 2, np.float32)
        me.uv_layers[0].data.foreach_get('uv', uv)
        h.update(ob.name.encode())
        h.update(np.round(co, 5).tobytes())
        h.update(np.round(uv, 5).tobytes())
        h.update(str([round(v, 5) for row in ob.matrix_world for v in row]).encode())
        a = me.color_attributes.get('pid')
        if a is not None:
            pc = np.empty(len(a.data) * 4, np.float32)
            a.data.foreach_get('color', pc)
            h.update(np.round(pc, 5).tobytes())
        h.update(str([m.name if m else '' for m in me.materials]).encode())
    return h.hexdigest()


def decode_gbuffers(gb):
    """Convert baked arrays into glTF-space position/normal, part index, kind id, masks."""
    pos = b2g(gb['pos'][..., :3]).astype(np.float32)
    n = gb['nrm'][..., :3] * 2.0 - 1.0
    nrm = b2g(n).astype(np.float32)
    nrm /= np.maximum(np.linalg.norm(nrm, axis=-1, keepdims=True), 1e-6)
    pidx = np.round(gb['pid'][..., 0] * 1024.0).astype(np.int32)
    kid = np.round(gb['pid'][..., 1] * 64.0).astype(np.int32)
    valid = gb['pid'][..., 3] > 0.5
    cov = gb['cov'][..., 3] > 0.5
    return pos, nrm, pidx, kid, valid, cov


# ----------------------------------------------------------------------------- export

def export_glb(path, objs, extra_select=()):
    sel = list(objs) + list(extra_select)
    select_only(sel, sel[0])
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True, export_extras=True,
        export_yup=True, export_apply=False, export_texcoords=True, export_normals=True,
        export_tangents=False, export_materials='EXPORT', export_image_format='AUTO',
        export_vertex_color='NONE', export_cameras=False, export_lights=False,
        export_animations=False, export_skins=False, export_morph=False)
    log('exported', path, '%.1f KB' % (os.path.getsize(path) / 1024))


def glb_report(path):
    """Parse a GLB: images (mime, bytes), meshes, tris, materials, node extras."""
    import struct
    with open(path, 'rb') as fh:
        data = fh.read()
    magic, ver, length = struct.unpack_from('<III', data, 0)
    clen, ctype = struct.unpack_from('<II', data, 12)
    js = json.loads(data[20:20 + clen].decode('utf-8'))
    rep = {'bytes': len(data), 'nodes': [], 'images': [], 'tris': 0, 'draws': 0}
    acc = js.get('accessors', [])
    for m in js.get('meshes', []):
        for pr in m['primitives']:
            rep['draws'] += 0
    for n in js.get('nodes', []):
        e = {'name': n.get('name'), 'extras': n.get('extras', {})}
        if 'mesh' in n:
            tris = 0
            for pr in js['meshes'][n['mesh']]['primitives']:
                if 'indices' in pr:
                    tris += acc[pr['indices']]['count'] // 3
                rep['draws'] += 1
            e['tris'] = tris
            rep['tris'] += tris
        rep['nodes'].append(e)
    for im in js.get('images', []):
        bv = js['bufferViews'][im['bufferView']]
        rep['images'].append({'name': im.get('name'), 'mime': im.get('mimeType'), 'bytes': bv['byteLength']})
    rep['materials'] = [{'name': m.get('name'), 'alphaMode': m.get('alphaMode', 'OPAQUE')} for m in js.get('materials', [])]
    return rep


# ----------------------------------------------------------------------------- text masks

_FONT_CACHE = {}


def font(path=None):
    """Load a font for text masks. Default: Blender's bundled Inter (SIL OFL 1.1)."""
    if path is None:
        bdir = os.path.dirname(bpy.app.binary_path)
        ver = '%d.%d' % bpy.app.version[:2]
        path = os.path.join(bdir, ver, 'datafiles', 'fonts', 'Inter.woff2')
    if path not in _FONT_CACHE:
        _FONT_CACHE[path] = bpy.data.fonts.load(path, check_existing=True)
    return _FONT_CACHE[path]


def text_mask(text, W, H, fnt=None, bold=0.0, align='CENTER', margin=0.06, squash=1.0, italic=0.0,
              spacing=1.0, lines_gap=1.1):
    """Rasterise text into an (H, W) float mask (row 0 = bottom), fitted inside the box.

    bold: Blender text offset (in em units, ~0.0-0.04). squash: horizontal scale (<1 condensed)."""
    from paint import raster_triangles
    cu = bpy.data.curves.new('txt', 'FONT')
    cu.body = text
    cu.font = fnt or font()
    cu.offset = bold
    cu.shear = italic
    cu.space_character = spacing
    cu.space_line = lines_gap
    cu.align_x = align
    cu.align_y = 'CENTER'
    cu.fill_mode = 'BOTH'
    cu.resolution_u = 6
    ob = bpy.data.objects.new('txt', cu)
    bpy.context.scene.collection.objects.link(ob)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    me.calc_loop_triangles()
    co = np.array([v.co[:2] for v in me.vertices], np.float64)
    tris = np.array([t.vertices[:] for t in me.loop_triangles], np.int64)
    bpy.data.objects.remove(ob)
    bpy.data.curves.remove(cu)
    if len(tris) == 0:
        bpy.data.meshes.remove(me)
        return np.zeros((H, W), np.float32)
    co[:, 0] *= squash
    lo, hi = co.min(0), co.max(0)
    size = hi - lo
    sx = (W * (1 - 2 * margin)) / max(size[0], 1e-9)
    sy = (H * (1 - 2 * margin)) / max(size[1], 1e-9)
    s = min(sx, sy)
    c = (lo + hi) / 2
    px = (co - c) * s + np.array([W / 2, H / 2])
    uv = px / np.array([W, H])
    T = uv[tris]
    # 2x supersample for AA
    img, cov = raster_triangles(H * 2, W * 2, T, np.ones((len(T), 1), np.float32))
    bpy.data.meshes.remove(me)
    m = cov.reshape(H, 2, W, 2).mean(axis=(1, 3))
    return m.astype(np.float32)


# ----------------------------------------------------------------------------- contact-shadow decals

def bake_shadow_ratio(tag, decal_ob, decal_mat, occluders, res=512, samples=128, sig_extra='', cache=True):
    """Bake the ground under `occluders` twice (with / without them) and return the light ratio
    (res, res) in 0..1 (1 = unshadowed). Cached in _build/<tag>_on/off.npy."""
    sig = repr((sig_extra, samples, res, geometry_signature(list(occluders) + [decal_ob])[:16]))
    sp = os.path.join(BUILD, tag + '_sig.txt')
    f_on, f_off = os.path.join(BUILD, tag + '_on.npy'), os.path.join(BUILD, tag + '_off.npy')
    if cache and os.path.exists(sp) and open(sp).read() == sig and os.path.exists(f_on) and os.path.exists(f_off):
        on, off = np.load(f_on), np.load(f_off)
        log('bake cache hit:', tag)
    else:
        set_bake_mode([decal_mat], 'albedo')
        img = bake([decal_ob], new_float_image(tag + '_on', res, res), 'DIFFUSE', samples=samples, margin=4,
                   pass_filter={'DIRECT', 'INDIRECT'})
        on = pixels(img)
        for o in occluders:
            o.hide_render = True
        img = bake([decal_ob], new_float_image(tag + '_off', res, res), 'DIFFUSE', samples=samples, margin=4,
                   pass_filter={'DIRECT', 'INDIRECT'})
        off = pixels(img)
        for o in occluders:
            o.hide_render = False
        np.save(f_on, on)
        np.save(f_off, off)
        with open(sp, 'w') as fh:
            fh.write(sig)
    from paint import luminance
    lum_on = luminance(np.maximum(on[..., :3], 0))
    lum_off = luminance(np.maximum(off[..., :3], 0))
    return np.clip(lum_on / np.maximum(lum_off, 1e-4), 0, 1)


def bake_sun_visibility(tag, decal_ob, decal_mat, occluders, res=512, samples=128, sig_extra='', cache=True):
    """Direct-sun visibility (0..1) on a decal plane, caused by `occluders` only: sky world off, DIRECT
    pass, baked with and without them. Texels the environment already shadows read 1."""
    sig = repr(('sunvis', sig_extra, samples, res, geometry_signature(list(occluders) + [decal_ob])[:16]))
    sp = os.path.join(BUILD, tag + '_sun_sig.txt')
    f_on, f_off = os.path.join(BUILD, tag + '_sun_on.npy'), os.path.join(BUILD, tag + '_sun_off.npy')
    if cache and os.path.exists(sp) and open(sp).read() == sig and os.path.exists(f_on) and os.path.exists(f_off):
        on, off = np.load(f_on), np.load(f_off)
        log('bake cache hit:', tag + '_sun')
    else:
        w = bpy.context.scene.world
        bgs = [n for n in w.node_tree.nodes if n.type == 'BACKGROUND']
        keep = [n.inputs['Strength'].default_value for n in bgs]
        for n in bgs:
            n.inputs['Strength'].default_value = 0.0
        set_bake_mode([decal_mat], 'albedo')
        img = bake([decal_ob], new_float_image(tag + '_sun_on', res, res), 'DIFFUSE', samples=samples, margin=4,
                   pass_filter={'DIRECT'})
        on = pixels(img)
        for o in occluders:
            o.hide_render = True
        img = bake([decal_ob], new_float_image(tag + '_sun_off', res, res), 'DIFFUSE', samples=samples, margin=4,
                   pass_filter={'DIRECT'})
        off = pixels(img)
        for o in occluders:
            o.hide_render = False
        for n, s in zip(bgs, keep):
            n.inputs['Strength'].default_value = s
        np.save(f_on, on)
        np.save(f_off, off)
        with open(sp, 'w') as fh:
            fh.write(sig)
    from paint import luminance
    lon = luminance(np.maximum(on[..., :3], 0))
    loff = luminance(np.maximum(off[..., :3], 0))
    lit = loff > 0.05 * max(float(loff.max()), 1e-6)
    return np.where(lit, np.clip(lon / np.maximum(loff, 1e-6), 0, 1), 1.0).astype(np.float32)


def shadow_alpha(ratio, sun_vis, sun_share=0.73, limit=0.9):
    """Decal alpha (sRGB-space darkening over the street's own bake) from the full light ratio
    (contact / sky occlusion) and the sun visibility. sun_share 0.73 matches the street bake,
    whose sun shadows sit at ~0.55-0.6 of the lit sidewalk."""
    final = np.minimum(ratio, 1.0 - sun_share * (1.0 - sun_vis))
    return np.clip(1.0 - np.maximum(final, 0) ** (1 / 2.2), 0, limit)


def set_pivot(ob, loc_g, R_g):
    """Give `ob` (mesh built in world coordinates) the pivot loc_g with rotation R_g (3x3, glTF
    space): the mesh moves into that local frame and the object transform puts it back."""
    from mathutils import Matrix
    Rb = G2B @ np.asarray(R_g, np.float64) @ G2B.T
    M = np.eye(4)
    M[:3, :3] = Rb
    M[:3, 3] = gvec(loc_g)
    Mm = Matrix(M.tolist())
    ob.data.transform(Mm.inverted())
    ob.data.update()
    ob.matrix_world = Mm
