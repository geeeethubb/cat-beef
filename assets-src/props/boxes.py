"""Cardboard pile (art/06): geometry -> Cycles G-buffer + golden-hour bakes -> painted atlas -> boxes.glb.

Run from the repo root (Blender 5.2 LTS, headless):
  B=../.cat-beef-tools/blender/blender-5.2.6-windows-x64/blender.exe
  "$B" -b --factory-startup --python-exit-code 1 -P assets-src/props/boxes.py -- [fast] [nocache]

Writes public/assets/set/boxes.glb (textures embedded). The sedan and the street proxies are in
the bake as occluders / bounce, so the pile sits in the same light as the car and the street.
"""
import hashlib
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, 'lib'))
sys.path.insert(0, HERE)

import bpy  # noqa: E402
import numpy as np  # noqa: E402

import cbp  # noqa: E402
import paint as pt  # noqa: E402
import look  # noqa: E402
import boxes_geo as BG  # noqa: E402
import boxes_paint as BP  # noqa: E402
import sedan_paint as SP  # noqa: E402
import sedan_geo as SG  # noqa: E402
from cbp import log  # noqa: E402

ARGS = cbp.args()
FAST = 'fast' in ARGS
CACHE = 'nocache' not in ARGS
SPP = 48 if FAST else 256
TEX_DIR = os.path.join(cbp.BUILD, 'tex')
os.makedirs(TEX_DIR, exist_ok=True)
OUT_GLB = os.path.join(cbp.PUBLIC_SET, 'boxes.glb')
RES = 1024
BOX_TRIS = {'box_1': 1100, 'box_2': 520, 'box_3': 480, 'box_4': 520, 'box_5': 420}

BAKE_KIND = {
    'card': (0.30, 0.20, 0.11), 'card_in': (0.24, 0.16, 0.09), 'flap': (0.30, 0.20, 0.11),
    'flap_in': (0.26, 0.18, 0.10), 'board_edge': (0.32, 0.23, 0.13), 'can': (0.25, 0.24, 0.22),
    'can_end': (0.3, 0.3, 0.3), 'paper': (0.5, 0.48, 0.42),
}
CAM_KO = dict(shot='koBoxes')


# ----------------------------------------------------------------------------- print designs
# RGBA, linear ink colour + coverage, row 0 = bottom, sized to the face's aspect ratio.

def _blank(w_m, h_m, W=512):
    H = max(16, int(round(W * h_m / max(w_m, 1e-3))))
    return np.zeros((H, W, 4), np.float32)


def _stamp(img, mask, x0, y0, color, alpha=1.0):
    h, w = mask.shape
    H, W = img.shape[:2]
    xa, ya = max(0, x0), max(0, y0)
    xb, yb = min(W, x0 + w), min(H, y0 + h)
    if xa >= xb or ya >= yb:
        return
    sub = mask[ya - y0:yb - y0, xa - x0:xb - x0] * alpha
    reg = img[ya:yb, xa:xb]
    a_old = reg[..., 3:4]
    a_new = sub[..., None]
    out_a = a_new + a_old * (1 - a_new)
    rgb = (np.asarray(color, np.float32) * a_new + reg[..., :3] * a_old * (1 - a_new)) / np.maximum(out_a, 1e-6)
    reg[..., :3] = rgb
    reg[..., 3:4] = out_a


def _text(img, text, cx, cy, w_frac, h_frac, color, bold=0.03, squash=0.86, alpha=1.0, spacing=1.0):
    H, W = img.shape[:2]
    mw, mh = int(W * w_frac), int(H * h_frac)
    m = cbp.text_mask(text, mw, mh, bold=bold, squash=squash, margin=0.02, spacing=spacing)
    _stamp(img, m, int(W * cx - mw / 2), int(H * cy - mh / 2), color, alpha)


def _rect(img, x0, y0, x1, y1, color, alpha=1.0, frame=0.0):
    H, W = img.shape[:2]
    m = np.zeros((H, W), np.float32)
    xa, xb, ya, yb = int(W * x0), int(W * x1), int(H * y0), int(H * y1)
    m[ya:yb, xa:xb] = 1.0
    if frame > 0:
        f = max(1, int(frame * W))
        m[ya + f:yb - f, xa + f:xb - f] = 0.0
    _stamp(img, m, 0, 0, color, alpha)


def _arrows(img, cx, cy, size, color, alpha=1.0):
    """'This side up' double arrow pictogram."""
    H, W = img.shape[:2]
    m = np.zeros((H, W), np.float32)
    s = size * W
    for dx in (-0.32, 0.32):
        x = W * cx + dx * s
        y = H * cy
        poly = [(x - 0.07 * s, y - 0.45 * s), (x + 0.07 * s, y - 0.45 * s), (x + 0.07 * s, y + 0.1 * s),
                (x + 0.2 * s, y + 0.1 * s), (x, y + 0.45 * s), (x - 0.2 * s, y + 0.1 * s), (x - 0.07 * s, y + 0.1 * s)]
        m = np.maximum(m, pt.fill_polygon(H, W, poly))
    m[int(H * cy - 0.55 * s):int(H * cy - 0.49 * s), int(W * cx - 0.45 * s):int(W * cx + 0.45 * s)] = 1.0
    _stamp(img, m, 0, 0, color, alpha)


def _rotate(img, deg):
    H, W = img.shape[:2]
    a = math.radians(deg)
    v, u = np.mgrid[0:H, 0:W].astype(np.float32)
    cx, cy = W / 2, H / 2
    x = (u - cx) * math.cos(a) - (v - cy) * math.sin(a) * (H / H) + cx
    y = (u - cx) * math.sin(a) + (v - cy) * math.cos(a) + cy
    return pt.sample_bilinear(img, (x + 0.5) / W, (y + 0.5) / H, wrap=False) * (
        ((x >= 0) & (x < W) & (y >= 0) & (y < H))[..., None])


INK = pt.lin('#2a1c13')
INK_GREEN = pt.lin('#2b442c')
INK_RED = pt.lin('#93271b')
INK_BLUE = pt.lin('#283a52')


def make_prints(face_sizes):
    """{(box, face): RGBA} for the printed panels. face_sizes[(box, face)] = (w_m, h_m)."""
    pr = {}

    def new(key):
        w, h = face_sizes[key]
        return _blank(w, h)

    k = ('box_1', 'front')
    img = new(k)
    _text(img, 'MARLIN', 0.5, 0.70, 0.80, 0.25, INK, bold=0.035, squash=0.80)
    _text(img, 'DELI', 0.5, 0.44, 0.48, 0.23, INK, bold=0.035, squash=0.80)
    _rect(img, 0.05, 0.11, 0.95, 0.22, INK_RED, 0.95)
    _text(img, 'SANDWICHES  -  COFFEE', 0.5, 0.165, 0.62, 0.06, (0.60, 0.53, 0.40), bold=0.01, squash=0.9)
    pr[k] = img
    k = ('box_1', 'right')
    img = new(k)
    _text(img, 'MARLIN DELI', 0.5, 0.62, 0.78, 0.14, INK, bold=0.03, squash=0.82)
    _arrows(img, 0.5, 0.32, 0.30, INK, 0.9)
    pr[k] = img
    k = ('box_1', 'left')
    img = new(k)
    _text(img, 'THIS SIDE UP', 0.5, 0.78, 0.7, 0.10, INK, bold=0.02)
    _arrows(img, 0.5, 0.5, 0.32, INK, 0.9)
    pr[k] = img
    k = ('box_2', 'front')
    img = new(k)
    _text(img, 'BAY ST.', 0.5, 0.70, 0.56, 0.20, INK_GREEN, bold=0.03, squash=0.84)
    _text(img, 'PRODUCE', 0.5, 0.45, 0.80, 0.21, INK_GREEN, bold=0.035, squash=0.80)
    _rect(img, 0.08, 0.24, 0.92, 0.27, INK_GREEN, 0.9)
    _text(img, 'NET WT 40 LB', 0.5, 0.15, 0.40, 0.07, INK_GREEN, bold=0.01)
    pr[k] = img
    k = ('box_2', 'right')
    img = new(k)
    _text(img, 'KEEP COOL', 0.5, 0.66, 0.62, 0.13, INK_GREEN, bold=0.025)
    _arrows(img, 0.5, 0.36, 0.28, INK_GREEN, 0.85)
    pr[k] = img
    k = ('box_3', 'front')
    img = new(k)
    inner = _blank(*face_sizes[k])
    _rect(inner, 0.14, 0.34, 0.86, 0.70, INK_RED, 0.95, frame=0.018)
    _text(inner, 'FRAGILE', 0.5, 0.52, 0.62, 0.24, INK_RED, bold=0.035, squash=0.85)
    _text(inner, 'HANDLE WITH CARE', 0.5, 0.24, 0.6, 0.08, INK, bold=0.01)
    pr[k] = _rotate(inner, -7.0)
    k = ('box_4', 'front')
    img = new(k)
    _text(img, 'MARLIN DELI', 0.5, 0.58, 0.82, 0.20, INK, bold=0.035, squash=0.82)
    _rect(img, 0.06, 0.26, 0.94, 0.34, INK_RED, 0.9)
    pr[k] = img
    k = ('box_5', 'front')
    img = new(k)
    _text(img, 'NAPKINS', 0.5, 0.62, 0.74, 0.22, INK_BLUE, bold=0.03, squash=0.84)
    _text(img, '500 CT', 0.5, 0.36, 0.36, 0.13, INK_BLUE, bold=0.02)
    pr[k] = img
    return pr


def make_tapes():
    """(box, face) -> ('h', lv0, lv1, -, -) band along u, or ('v', lu0, lu1, lv_from, -)."""
    t = {}
    for b in ('box_2', 'box_3', 'box_5', 'box_4'):
        t[(b, 'top')] = ('h', 0.42, 0.58, 0, 0)
        for f in ('left', 'right'):
            t[(b, f)] = ('v', 0.40, 0.60, 0.80, 0)
    # the open box was taped shut and cut open: tape ends left on the front and back walls
    t[('box_1', 'front')] = ('v', 0.45, 0.57, 0.88, 0)
    t[('box_1', 'back')] = ('v', 0.43, 0.55, 0.84, 0)
    return t


def can_label(W=512, H=160):
    img = np.zeros((H, W, 4), np.float32)
    img[..., :3] = pt.lin('#c8b994')
    img[..., 3] = 1.0
    _rect(img, 0.0, 0.0, 1.0, 0.18, INK_RED, 0.95)
    _rect(img, 0.0, 0.82, 1.0, 1.0, INK_RED, 0.95)
    for cx in (0.25, 0.75):
        _text(img, 'TOMATOES', cx, 0.52, 0.42, 0.36, INK_RED, bold=0.03, squash=0.85)
    return img


def newspaper_page(w_m, h_m, W=512):
    """Invented paper 'THE DAILY BEEF': masthead, rules, a photo block, grey text columns."""
    H = int(W * h_m / w_m)
    img = np.zeros((H, W, 4), np.float32)
    ink = pt.lin('#2b2a28')
    grey = pt.lin('#6d6a64')
    _text(img, 'THE DAILY BEEF', 0.5, 0.90, 0.86, 0.12, ink, bold=0.02, squash=0.9)
    _rect(img, 0.04, 0.82, 0.96, 0.828, ink, 0.9)
    _rect(img, 0.04, 0.47, 0.48, 0.79, pt.lin('#3c3a37'), 0.85)
    _text(img, 'HOOD WAR ON BAY ST.', 0.73, 0.76, 0.46, 0.06, ink, bold=0.02)
    rng = np.random.default_rng(3)
    cols = [(0.52, 0.96, 0.70, 0.47), (0.04, 0.27, 0.43, 0.05), (0.29, 0.50, 0.43, 0.05), (0.52, 0.73, 0.43, 0.05),
            (0.75, 0.96, 0.43, 0.05)]
    for (x0, x1, y_top, y_bot) in cols:
        y = y_top
        while y > y_bot:
            ln = rng.uniform(0.7, 1.0) * (x1 - x0)
            _rect(img, x0, y - 0.008, x0 + ln, y, grey, 0.75)
            y -= 0.022
    return img


# ----------------------------------------------------------------------------- build

def car_occluder():
    """The sedan as a dark occluder/bouncer in the bake (coarse hood, one material)."""
    parts = SG.build(dense_hood=False)
    for p in parts:
        p.index = 1003
    ob = cbp.make_object('car_occluder', parts)
    m = cbp.bake_material('occ_car', (0.03, 0.027, 0.024), 0.45, 0.0)
    ob.data.materials.clear()
    ob.data.materials.append(m)
    ob.data.polygons.foreach_set('material_index', np.zeros(len(ob.data.polygons), np.int32))
    return ob, m


def decimate(ob, target):
    t0 = cbp.tri_count_obj(ob)
    if t0 <= target:
        return
    mod = ob.modifiers.new('dec', 'DECIMATE')
    mod.decimate_type = 'COLLAPSE'
    mod.ratio = min(1.0, target / max(t0, 1))
    mod.use_collapse_triangulate = True
    cbp.select_only([ob], ob)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    log('decimated %s %d -> %d tris' % (ob.name, t0, cbp.tri_count_obj(ob)))


def finalize(ob, mat, props):
    me = ob.data
    me.materials.clear()
    me.materials.append(mat)
    me.polygons.foreach_set('material_index', np.zeros(len(me.polygons), np.int32))
    a = me.color_attributes.get('pid')
    if a is not None:
        me.color_attributes.remove(a)
    for k in list(ob.keys()):
        if k.startswith('_'):
            del ob[k]
    for k, v in props.items():
        ob[k] = v


def main():
    cbp.reset()
    parts = BG.build()
    for i, p in enumerate(parts):
        p.index = i
        p.UV_m = p.UV.copy()
    face_sizes = {}
    for p in parts:
        if getattr(p, 'face', None):
            span = np.ptp(p.UV, axis=0)
            face_sizes[(p.box, p.face)] = (float(span[0]), float(span[1]))
    s = cbp.pack_atlas(parts, RES, gap_px=6)
    log('atlas boxes parts=%d  %.0f px/m at density 1' % (len(parts), s * RES))
    by_obj = {}
    for p in parts:
        by_obj.setdefault(p.obj, []).append(p)
    objs, mats = {}, {}
    for oname, ps in by_obj.items():
        ob = cbp.make_object(oname, ps)
        for k in ob['_kinds']:
            if k not in mats:
                mats[k] = cbp.bake_material('bk_boxes_' + k, BAKE_KIND[k], 0.85 if k != 'can' else 0.3,
                                            0.0 if k != 'can' else 0.8)
            ob.data.materials.append(mats[k])
        objs[oname] = ob
        log('object %-12s parts=%3d tris=%6d' % (oname, len(ps), cbp.tri_count_obj(ob)))
    env, env_mats = cbp.build_env(include_deli=True)
    car, car_mat = car_occluder()
    cbp.build_lights(look.SUN_STRENGTH, look.SKY_STRENGTH, look.SUN_ANGLE)
    cam = cbp.make_camera('cam_koBoxes', **CAM_KO)
    cbp.setup_cycles(samples=SPP)
    box_objs = list(objs.values())
    scene_sig = (cbp.geometry_signature([env, car])[:16], look.SUN_STRENGTH, look.SKY_STRENGTH, look.SUN_ANGLE,
                 hashlib.md5(repr(sorted(BAKE_KIND.items())).encode()).hexdigest()[:8],
                 hashlib.md5(repr(sorted(cbp.ENV_KINDS.items())).encode()).hexdigest()[:8])
    gb = cbp.bake_gbuffers(box_objs, list(mats.values()), RES, 'boxes%s' % ('_fast' if FAST else ''), cache=CACHE,
                           light_samples=SPP, glossy=[(cam, 0.25)], ao_dist=0.35, ao_samples=max(32, SPP // 2),
                           extra=scene_sig)
    ctx = SP.Ctx(gb, parts, [list(cam['_pos_g'])], seed=23, detail_tile=0.55)
    prints = make_prints(face_sizes)
    BP.paint_card(ctx, prints, make_tapes())
    log(ctx.fit_log)
    BP.paint_can(ctx, can_label())
    pw, ph = BG.PAPER['size']
    BP.paint_paper(ctx, newspaper_page(pw, ph))
    bad = ~np.isfinite(ctx.out).all(-1)
    if bad.any():
        log('WARNING non-finite texels: %d' % bad.sum())
        ctx.out[bad] = 0.0
        ctx.valid[bad] = False
    tex = SP.finish(ctx)
    tex_path = os.path.join(TEX_DIR, 'boxes.jpg')
    pt.save_image(tex_path, tex, quality=88)
    log('wrote', tex_path, '%.0f KB' % (os.path.getsize(tex_path) / 1024))

    # contact shadow decal (boxes + litter on/off; car and street stay in both bakes)
    dp = BG.decal_part()
    dp.index = 1001
    lo, hi = dp.UV.min(0), dp.UV.max(0)
    dp.UV = (dp.UV - lo) / np.maximum(hi - lo, 1e-9)
    dob = cbp.make_object('boxes_shadow', [dp])
    dmat = cbp.bake_material('bk_boxes_decal', (0.075, 0.068, 0.062), 0.9, 0.0)
    dob.data.materials.append(dmat)
    ratio = cbp.bake_shadow_ratio('boxes_decal', dob, dmat, box_objs, res=512, samples=max(SPP, 128),
                                  sig_extra=repr(scene_sig), cache=CACHE)
    vis = cbp.bake_sun_visibility('boxes_decal', dob, dmat, box_objs, res=512, samples=max(SPP, 128),
                                  sig_extra=repr(scene_sig), cache=CACHE)
    alpha = cbp.shadow_alpha(pt.blur(ratio, 1.0), pt.blur(vis, 0.8))
    v, u = np.mgrid[0:512, 0:512].astype(np.float32) / 511
    alpha *= pt.smoothstep(0.0, 0.06, np.minimum(np.minimum(u, 1 - u), np.minimum(v, 1 - v)))
    rgb = np.zeros((512, 512, 3), np.float32) + pt.lin_to_srgb(pt.lin('#0f0e0d'))
    dpath = os.path.join(TEX_DIR, 'boxes_shadow.png')
    pt.save_image(dpath, np.concatenate([rgb, alpha[..., None]], -1))
    log('contact shadow: alpha max %.2f mean %.3f' % (alpha.max(), alpha.mean()))

    # ---- export: one object per box with its pivot at the base centre (layout yaw applied)
    for b in BG.BOXES:
        ob = objs[b.name]
        decimate(ob, BOX_TRIS.get(b.name, 600))
        R, t = BG.box_frame(b)
        cbp.set_pivot(ob, t, R)
    cR, ct = BG.litter_frame(BG.CAN['at'], BG.CAN['yaw'])
    img = cbp.load_tex(tex_path, 'boxes')
    m_box = cbp.export_material('boxes', img)
    m_dec = cbp.export_material('boxes_shadow', cbp.load_tex(dpath, 'boxes_shadow'), alpha=True)
    unlit = dict(cb_unlit=True, cb_castShadow=False, cb_receiveShadow=False)
    for b in BG.BOXES:
        finalize(objs[b.name], m_box, dict(unlit, cb_name=b.name))
    finalize(objs['boxes_litter'], m_box, dict(unlit, cb_name='boxes_litter'))
    finalize(dob, m_dec, dict(unlit, cb_name='boxes_shadow'))
    root = cbp.link_empty('boxes', (0, 0, 0))
    root['cb_name'] = 'boxes_root'
    for ob in box_objs + [dob]:
        cbp.parent_keep(ob, root)
    cbp.export_glb(OUT_GLB, [root, dob] + box_objs)
    rep = cbp.glb_report(OUT_GLB)
    log('GLB %.1f KB, %d draws, %d tris' % (rep['bytes'] / 1024, rep['draws'], rep['tris']))
    for n in rep['nodes']:
        log('  node %-14s tris=%-6s %s' % (n['name'], n.get('tris', '-'), n['extras']))
    for im in rep['images']:
        log('  image %-14s %s %.0f KB' % (im['name'], im['mime'], im['bytes'] / 1024))


main()
