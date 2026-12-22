"""Hero sedan: geometry -> Cycles G-buffer + lighting bakes -> painted atlases -> sedan.glb.

Run from the repo root (Blender 5.2 LTS, headless):
  B=../.cat-beef-tools/blender/blender-5.2.6-windows-x64/blender.exe
  "$B" -b --factory-startup --python-exit-code 1 -P assets-src/props/sedan.py -- [fast] [nocache] [tris]

  fast     48 spp bakes for quick look iterations (separate cache entries)
  nocache  ignore cached bakes in assets-src/props/_build
  tris     print triangle counts per part and stop
  only=a,b repaint only these atlases, reuse the other textures already in _build/tex (iteration aid)
  decal    also bake/export sedan_ground_shadow (off by default: street.glb's bake has the car shadow)

Writes public/assets/set/sedan.glb (textures embedded). Texture masters and bake caches stay
in assets-src/props/_build/ (gitignored). Runtime conventions: see assets-src/props/README.md.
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
import sedan_geo as SG  # noqa: E402
import sedan_paint as SP  # noqa: E402
from cbp import log  # noqa: E402

ARGS = cbp.args()
FAST = 'fast' in ARGS
CACHE = 'nocache' not in ARGS
ONLY = set(next((a[5:].split(',') for a in ARGS if a.startswith('only=')), []))   # repaint only these atlases
WITH_DECAL = 'decal' in ARGS      # ground shadow decal (off: the street bake already has the car's shadow)
SPP = 48 if FAST else 256
TEX_DIR = os.path.join(cbp.BUILD, 'tex')
os.makedirs(TEX_DIR, exist_ok=True)
OUT_GLB = os.path.join(cbp.PUBLIC_SET, 'sedan.glb')
GLASS_BAKE_ALPHA = 0.72      # glass opacity for light/shadow while baking the other atlases
HOOD_TRIS = 5200
HEAD_EMISSIVE = 0.6    # rest emission of the headlight lens (lit base colour supplies the rest)

CAMS = {
    'combat': dict(shot='combat'),
    'sleeper': dict(shot='sleeper'),
    'koFront': dict(shot='koFront'),
    'intro': dict(shot='intro'),
    'front': dict(pos=[0.05, 1.10, 3.2], target=[0.0, 0.72, 1.3], fov=40),
}

# glossy: (camera, roughness) per bake; painters index them in this order
ATLASES = {
    'hood': dict(res=1024, ext='jpg', glossy=[('combat', 0.14), ('combat', 0.42)], ao=0.45, q=90, tile=1.6),
    'front': dict(res=1024, ext='jpg', glossy=[('front', 0.10), ('front', 0.32)], ao=0.25, q=90, tile=2.2),
    'fender': dict(res=1024, ext='jpg', glossy=[('koFront', 0.30)], ao=0.35, q=88, tile=1.6),
    'body': dict(res=1024, ext='jpg', glossy=[('intro', 0.12), ('intro', 0.38)], ao=0.35, q=88, tile=4.0),
    'glass': dict(res=512, ext='png', glossy=[('combat', 0.03), ('intro', 0.03)], ao=0.3, tile=4.0),
}

OBJ_NAMES = {'hood_surface': 'hood_surface', 'body': 'sedan_body', 'front': 'sedan_front', 'fender': 'sedan_fender',
             'glass': 'sedan_glass', 'headlight_L': 'headlight_L', 'headlight_R': 'headlight_R',
             'wheels': 'sedan_wheels'}

# bake-time albedo (only bounce light and what other surfaces see/reflect depend on it)
BAKE_KIND = {
    'hood': (0.035, 0.030, 0.026), 'paint': (0.035, 0.030, 0.026), 'paint_dark': (0.02, 0.018, 0.016),
    'cowl': (0.015, 0.014, 0.013), 'chrome': (0.30, 0.29, 0.27), 'emblem': (0.3, 0.3, 0.3),
    'rubber': (0.015, 0.015, 0.015), 'grille': (0.015, 0.015, 0.015), 'radiator': (0.008, 0.008, 0.008),
    'lens': (0.20, 0.17, 0.11), 'amber': (0.30, 0.12, 0.03), 'taillight': (0.15, 0.01, 0.01),
    'plate': (0.45, 0.42, 0.35), 'under': (0.012, 0.011, 0.010), 'interior': (0.02, 0.018, 0.016),
    'seat': (0.03, 0.02, 0.016), 'tyre': (0.015, 0.015, 0.015), 'steelwheel': (0.04, 0.04, 0.04),
    'mirror': (0.05, 0.05, 0.05), 'glass': (0.02, 0.025, 0.03),
}


# ----------------------------------------------------------------------------- 2D designs

def plate_image(main, top, bottom, W=512, H=256):
    """Invented licence plate ink mask (row 0 = bottom). No real state or agency."""
    img = np.zeros((H, W), np.float32)
    big = cbp.text_mask(main, W, int(H * 0.56), bold=0.025, squash=0.82, margin=0.08)
    y0 = int(H * 0.2)
    img[y0:y0 + big.shape[0]] = np.maximum(img[y0:y0 + big.shape[0]], big)
    t = cbp.text_mask(top, int(W * 0.62), int(H * 0.15), bold=0.01, margin=0.05)
    x0, yt = (W - t.shape[1]) // 2, int(H * 0.79)
    img[yt:yt + t.shape[0], x0:x0 + t.shape[1]] = np.maximum(img[yt:yt + t.shape[0], x0:x0 + t.shape[1]], t)
    b = cbp.text_mask(bottom, int(W * 0.34), int(H * 0.13), bold=0.01, margin=0.05)
    x0, yb = (W - b.shape[1]) // 2, int(H * 0.05)
    img[yb:yb + b.shape[0], x0:x0 + b.shape[1]] = np.maximum(img[yb:yb + b.shape[0], x0:x0 + b.shape[1]], b)
    # embossed border
    border = np.zeros((H, W), np.float32)
    k = 9
    border[k:k + 5, k:W - k] = 1
    border[H - k - 5:H - k, k:W - k] = 1
    border[k:H - k, k:k + 5] = 1
    border[k:H - k, W - k - 5:W - k] = 1
    # bolt holes
    yy, xx = np.mgrid[0:H, 0:W]
    for cx in (W * 0.2, W * 0.8):
        for cy in (H * 0.88, H * 0.12):
            border = np.maximum(border, np.clip(7 - np.hypot(xx - cx, yy - cy), 0, 1))
    return np.maximum(img, border * 0.9)


def sticker_image(W=128, H=72):
    """Faded inspection sticker (linear RGB, row 0 = bottom): '07' and a punched month row."""
    bg = pt.lin('#c99a3c')
    ink = pt.lin('#2a2218')
    img = np.zeros((H, W, 3), np.float32) + bg
    big = cbp.text_mask('07', int(W * 0.5), int(H * 0.62), bold=0.03, margin=0.04)
    y0, x0 = int(H * 0.30), int(W * 0.06)
    m = np.zeros((H, W), np.float32)
    m[y0:y0 + big.shape[0], x0:x0 + big.shape[1]] = big
    small = cbp.text_mask('PERMIT', int(W * 0.38), int(H * 0.22), bold=0.01, margin=0.04)
    m[int(H * 0.62):int(H * 0.62) + small.shape[0], int(W * 0.58):int(W * 0.58) + small.shape[1]] = np.maximum(
        m[int(H * 0.62):int(H * 0.62) + small.shape[0], int(W * 0.58):int(W * 0.58) + small.shape[1]], small)
    # month boxes along the bottom, one punched out
    for i in range(6):
        xa = int(W * (0.06 + i * 0.15))
        m[int(H * 0.08):int(H * 0.22), xa:xa + int(W * 0.11)] = np.maximum(
            m[int(H * 0.08):int(H * 0.22), xa:xa + int(W * 0.11)], 0.55 if i != 3 else 1.0)
    img = pt.mix(img, np.zeros_like(img) + ink, m[..., None])
    nz = pt.Perlin(4).fbm2(*np.mgrid[0:H, 0:W][::-1], scale=0.06, octaves=3)
    img = img * (0.85 + 0.25 * nz[..., None])
    return img.astype(np.float32)


# ----------------------------------------------------------------------------- painters per atlas

PLATE_F = None
PLATE_R = None
STICKER = None


def paint_atlas(name, ctx):
    if name == 'hood':
        SP.paint_hood(ctx)
    elif name == 'front':
        SP.paint_body_paint(ctx, kinds=('paint',), cam=1, heavy=1.05, seed=7)
        SP.paint_chrome(ctx, cam=0)
        SP.paint_plastic(ctx, ('grille',), '#151413', '#23211e', spec_k=0.45, cam=1)
        SP.paint_radiator(ctx)
        SP.paint_lens(ctx, cam=0)
        SP.paint_amber(ctx, cam=0)
        SP.paint_plastic(ctx, ('rubber',), '#111010', '#1c1a18', spec_k=0.25, cam=1)
        SP.paint_plate(ctx, PLATE_F, cam=1)
        SP.paint_flat(ctx, ('under',), '#0b0a09')
    elif name == 'fender':
        SP.paint_body_paint(ctx, kinds=('paint', 'cowl'), cam=0, heavy=1.1, seed=11)
        SP.paint_dark_paint(ctx, cam=0)
    elif name == 'body':
        SP.paint_body_paint(ctx, kinds=('paint',), cam=1, seed=13)
        SP.paint_dark_paint(ctx, cam=1)
        SP.paint_chrome(ctx, cam=0)
        SP.paint_plastic(ctx, ('rubber',), '#111010', '#1c1a18', spec_k=0.25, cam=1)
        SP.paint_taillight(ctx, cam=0)
        SP.paint_plate(ctx, PLATE_R, cam=1)
        SP.paint_mirror(ctx, cam=0)
        SP.paint_flat(ctx, ('interior',), '#151311')
        SP.paint_flat(ctx, ('seat',), '#2b201a', var=0.25, scale=12)
        SP.paint_tyre(ctx)
        SP.paint_steelwheel(ctx, cam=0)
        SP.paint_flat(ctx, ('under',), '#0b0a09')
    elif name == 'glass':
        SP.paint_glass(ctx, 0, 1, sticker=STICKER)


# ----------------------------------------------------------------------------- scene

def set_glass_alpha(v):
    m = bpy.data.materials.get('bk_glass_glass')
    if m is None:
        return
    bsdf = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Alpha'].default_value = v


def build_car():
    parts = SG.build(dense_hood=True)
    atlas_parts = {}
    for p in parts:
        atlas_parts.setdefault(p.atlas, []).append(p)
    for name, conf in ATLASES.items():
        s = cbp.pack_atlas(atlas_parts[name], conf['res'], gap_px=6 if conf['res'] >= 1024 else 4)
        log('atlas %-6s parts=%3d  %.0f px/m at density 1' % (name, len(atlas_parts[name]), s * conf['res']))
    by_obj = {}
    for p in parts:
        by_obj.setdefault(p.obj, []).append(p)
    objs, mats = {}, {}
    for oname, ps in by_obj.items():
        atlas = ps[0].atlas
        assert all(p.atlas == atlas for p in ps), oname
        ob = cbp.make_object(OBJ_NAMES[oname], ps)
        for k in ob['_kinds']:
            key = 'bk_%s_%s' % (atlas, k)
            m = bpy.data.materials.get(key) or cbp.bake_material(key, BAKE_KIND.get(k, (0.05, 0.05, 0.05)), 0.5, 0.0)
            ob.data.materials.append(m)
            mats.setdefault(atlas, {})[key] = m
        ob['_atlas'] = atlas
        objs[oname] = ob
        log('object %-13s parts=%3d tris=%6d' % (ob.name, len(ps), cbp.tri_count_obj(ob)))
    return parts, atlas_parts, objs, mats


def tri_report(parts):
    rows = sorted(((p.tri_count(), p.name, p.obj) for p in parts), reverse=True)
    tot = {}
    for t, n, o in rows:
        tot[o] = tot.get(o, 0) + t
    for t, n, o in rows[:40]:
        print('  %6d  %-16s %s' % (t, n, o))
    print('per object', tot, 'total', sum(tot.values()))


def ground_decal():
    """Folded decal mesh (street -> curb face -> sidewalk) for the car's baked shadow + contact AO."""
    path = [(x, 0.003) for x in (1.4, 1.0, 0.6, 0.25, -0.1, -0.45, -0.8, -1.147)]
    path += [(-1.147, 0.153)] + [(x, 0.153) for x in (-1.3, -1.65, -2.0, -2.4, -2.8, -3.2, -3.5)]
    path = np.array(path)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
    zs = np.linspace(-3.9, 3.6, 16)
    G = np.zeros((len(zs), len(path), 3))
    UV = np.zeros((len(zs), len(path), 2))
    for i, z in enumerate(zs):
        G[i, :, 0] = path[:, 0]
        G[i, :, 1] = path[:, 1]
        G[i, :, 2] = z
        UV[i, :, 0] = s / s[-1]
        UV[i, :, 1] = (z - zs[0]) / (zs[-1] - zs[0])
    F = cbp.grid_faces(len(zs), len(path), flip=False)   # +y up (and +x on the curb face)
    p = cbp.Part('ground_shadow', G.reshape(-1, 3), F, UV.reshape(-1, 2), kind='decal', atlas='decal', obj='decal',
                 uv_fixed=(0.0, 0.0, 1.0, 1.0))
    p.index = 1001
    return p


def bake_ground_shadow(car_objs, res=512):
    dp = ground_decal()
    ob = cbp.make_object('sedan_ground_shadow', [dp])
    m = cbp.bake_material('bk_decal', (0.08, 0.075, 0.07), 0.9, 0.0)
    ob.data.materials.append(m)
    sig_extra = ('decal', look.SUN_STRENGTH, look.SKY_STRENGTH, look.SUN_ANGLE,
                 cbp.geometry_signature(car_objs + [ob])[:16],
                 cbp.geometry_signature([o for o in bpy.context.scene.objects if o.name == 'ENV'])[:16])
    tag = 'sedan_decal'
    cache_ok = False
    sig = repr(sig_extra) + str(SPP)
    sp = os.path.join(cbp.BUILD, tag + '_sig.txt')
    f_on, f_off = os.path.join(cbp.BUILD, tag + '_on.npy'), os.path.join(cbp.BUILD, tag + '_off.npy')
    if CACHE and os.path.exists(sp) and open(sp).read() == sig and os.path.exists(f_on) and os.path.exists(f_off):
        on, off = np.load(f_on), np.load(f_off)
        cache_ok = True
        log('bake cache hit:', tag)
    if not cache_ok:
        cbp.set_bake_mode([m], 'albedo')
        img = cbp.bake([ob], cbp.new_float_image(tag + '_on', res, res), 'DIFFUSE', samples=max(SPP, 128), margin=4,
                       pass_filter={'DIRECT', 'INDIRECT'})
        on = cbp.pixels(img)
        for o in car_objs:
            o.hide_render = True
        img = cbp.bake([ob], cbp.new_float_image(tag + '_off', res, res), 'DIFFUSE', samples=max(SPP, 128), margin=4,
                       pass_filter={'DIRECT', 'INDIRECT'})
        off = cbp.pixels(img)
        for o in car_objs:
            o.hide_render = False
        np.save(f_on, on)
        np.save(f_off, off)
        open(sp, 'w').write(sig)
    lum_on = pt.luminance(np.maximum(on[..., :3], 0))
    lum_off = pt.luminance(np.maximum(off[..., :3], 0))
    ratio = np.clip(lum_on / np.maximum(lum_off, 1e-4), 0, 1)
    ratio = pt.blur(ratio, 1.2)
    alpha = np.clip(1.0 - ratio ** (1 / 2.2), 0, 0.93)
    # fade out at the decal border so it never shows an edge
    v, u = np.mgrid[0:res, 0:res].astype(np.float32) / (res - 1)
    border = pt.smoothstep(0.0, 0.04, np.minimum(np.minimum(u, 1 - u), np.minimum(v, 1 - v)))
    alpha = alpha * border
    rgb = np.zeros((res, res, 3), np.float32) + pt.lin_to_srgb(pt.lin('#0f1013'))
    path = os.path.join(TEX_DIR, 'sedan_shadow.png')
    pt.save_image(path, np.concatenate([rgb, alpha[..., None]], -1))
    log('ground shadow: alpha max %.2f mean %.3f' % (alpha.max(), alpha.mean()))
    return ob, path


def decimate(ob, target):
    t0 = cbp.tri_count_obj(ob)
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
    global PLATE_F, PLATE_R, STICKER
    cbp.reset()
    parts, atlas_parts, objs, mats = build_car()
    if 'tris' in ARGS:
        tri_report(parts)
        return
    env, env_mats = cbp.build_env(include_deli=True)
    cbp.build_lights(look.SUN_STRENGTH, look.SKY_STRENGTH, look.SUN_ANGLE)
    cams = {k: cbp.make_camera('cam_' + k, **v) for k, v in CAMS.items()}
    cbp.setup_cycles(samples=SPP)
    car_objs = list(objs.values())
    scene_sig = (cbp.geometry_signature(car_objs + [env])[:16], look.SUN_STRENGTH, look.SKY_STRENGTH, look.SUN_ANGLE,
                 GLASS_BAKE_ALPHA, hashlib.md5(repr(sorted(BAKE_KIND.items())).encode()).hexdigest()[:8],
                 hashlib.md5(repr(sorted(cbp.ENV_KINDS.items())).encode()).hexdigest()[:8])
    PLATE_F = plate_image('CAT 8EEF', 'STREET LEAGUE', '1989')
    PLATE_R = PLATE_F
    STICKER = sticker_image()

    tex_paths = {}
    for name, conf in ATLASES.items():
        path = os.path.join(TEX_DIR, 'sedan_%s.%s' % (name, conf['ext']))
        if ONLY and name not in ONLY and os.path.exists(path):
            tex_paths[name] = path
            log('reusing', path)
            continue
        bobjs = [o for o in car_objs if o['_atlas'] == name]
        bmats = list(mats[name].values())
        glossy = [(cams[c], r) for c, r in conf['glossy']]
        set_glass_alpha(1.0 if name == 'glass' else GLASS_BAKE_ALPHA)
        gb = cbp.bake_gbuffers(bobjs, bmats, conf['res'], 'sedan_%s%s' % (name, '_fast' if FAST else ''), cache=CACHE,
                               light_samples=SPP, glossy=glossy, ao_dist=conf['ao'], ao_samples=max(32, SPP // 2),
                               extra=scene_sig)
        ctx = SP.Ctx(gb, atlas_parts[name], [list(cams[c]['_pos_g']) for c, r in conf['glossy']], seed=17,
                     detail_tile=conf['tile'])
        if name == 'hood':
            sel = ctx.kind('hood') & (ctx.N[..., 1] > 0.95)
            lum = pt.luminance(ctx.dif)[sel]
            log('hood diffuse irradiance: median %.3f p90 %.3f (REF_IRRADIANCE %.2f)' % (
                np.median(lum), np.percentile(lum, 90), look.REF_IRRADIANCE))
        paint_atlas(name, ctx)
        if getattr(ctx, 'fit_log', None):
            log(ctx.fit_log)
        bad = ~np.isfinite(ctx.out).all(-1)
        if bad.any():
            kinds = {k: v for k, v in cbp.KIND_IDS.items() if (bad & (ctx.kid == v)).any()}
            log('WARNING non-finite texels in %s: %d %s' % (name, bad.sum(), kinds))
            ctx.out[bad] = 0.0
            ctx.valid[bad] = False
        tex = SP.finish(ctx, premul_alpha=(conf['ext'] == 'png'))
        if conf['ext'] == 'png':
            pt.save_image(path, np.concatenate([tex, SP.finish_alpha(ctx)[..., None]], -1))
        else:
            pt.save_image(path, tex, quality=conf['q'])
        tex_paths[name] = path
        log('wrote', path, '%.0f KB' % (os.path.getsize(path) / 1024))
    set_glass_alpha(GLASS_BAKE_ALPHA)

    # The street set's own bake already carries the car's cast shadow and contact darkening on the
    # asphalt and sidewalk (verified with lab/set.html?files=street.glb), so the ground decal would
    # double it. Build it only on request: `-- decal`.
    decal, decal_path = bake_ground_shadow(car_objs) if WITH_DECAL else (None, None)

    # ---- export objects
    decimate(objs['hood_surface'], HOOD_TRIS)
    sp = SG.hood_shadow_part()
    sp.index = 1002
    hs = cbp.make_object('hood_shadow', [sp])
    imgs = {k: cbp.load_tex(v, 'sedan_' + k) for k, v in tex_paths.items()}
    dimg = cbp.load_tex(decal_path, 'sedan_shadow') if WITH_DECAL else None
    m_unlit = {k: cbp.export_material('sedan_' + k, imgs[k], alpha=(k == 'glass')) for k in imgs}
    # headlights: the baked lens is both the lit base colour and the emissive map. The game's
    # car alarm drives emissiveIntensity (0 at rest, 3.5 flashing), so the lens must not depend on
    # emission to be visible: at rest it is the Lambert-lit lens, in the lab lit + 0.6 emissive.
    m_head = cbp.export_material('sedan_headlight', imgs['front'], emissive_img=imgs['front'])
    m_shadow = cbp.export_material('sedan_hood_shadow', None, base_color=(0, 0, 0))
    m_decal = cbp.export_material('sedan_ground_shadow', dimg, alpha=True) if WITH_DECAL else None
    unlit = dict(cb_unlit=True, cb_castShadow=False, cb_receiveShadow=False)
    finalize(objs['hood_surface'], m_unlit['hood'], dict(unlit, cb_name='hood_surface'))
    finalize(objs['front'], m_unlit['front'], dict(unlit, cb_name='sedan_front'))
    finalize(objs['fender'], m_unlit['fender'], dict(unlit))
    finalize(objs['body'], m_unlit['body'], dict(unlit))
    finalize(objs['wheels'], m_unlit['body'], dict(unlit, cb_name='sedan_wheels'))
    finalize(objs['glass'], m_unlit['glass'], dict(unlit, cb_name='sedan_glass'))
    for side in ('L', 'R'):
        finalize(objs['headlight_' + side], m_head,
                 dict(cb_name='headlight_' + side, cb_emissive='#ffffff', cb_emissiveIntensity=HEAD_EMISSIVE,
                      cb_castShadow=False, cb_receiveShadow=False))
    finalize(hs, m_shadow, dict(cb_name='hood_shadow', cb_shadowCatcher=True, cb_shadowOpacity=0.5,
                                cb_receiveShadow=True, cb_castShadow=False))
    if WITH_DECAL:
        finalize(decal, m_decal, dict(unlit, cb_name='sedan_ground_shadow'))

    root = cbp.link_empty('sedan', (0, 0, 0))
    root['cb_name'] = 'sedan_root'
    body = cbp.link_empty('car_body', (0.0, SG.WHEEL_Y, (SG.AXLE_F + SG.AXLE_R) / 2), parent=root)
    body['cb_name'] = 'car_body'
    for k in ('hood_surface', 'front', 'fender', 'body', 'glass', 'headlight_L', 'headlight_R'):
        cbp.parent_keep(objs[k], body)
    cbp.parent_keep(hs, body)
    cbp.parent_keep(objs['wheels'], root)
    if WITH_DECAL:
        cbp.parent_keep(decal, root)
    export = [root, body, hs] + ([decal] if WITH_DECAL else []) + [objs[k] for k in objs]
    cbp.export_glb(OUT_GLB, export)
    rep = cbp.glb_report(OUT_GLB)
    log('GLB %.1f KB, %d draws, %d tris' % (rep['bytes'] / 1024, rep['draws'], rep['tris']))
    for n in rep['nodes']:
        log('  node %-20s tris=%-6s %s' % (n['name'], n.get('tris', '-'), n['extras']))
    for im in rep['images']:
        log('  image %-20s %s %.0f KB' % (im['name'], im['mime'], im['bytes'] / 1024))
    for m in rep['materials']:
        log('  material %-20s %s' % (m['name'], m['alphaMode']))


main()
