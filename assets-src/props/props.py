"""Sidewalk props: milk crate (spectator seat), trash can, trash bags, gutter litter -> props.glb.

Run from the repo root (Blender 5.2 LTS, headless):
  B=../.cat-beef-tools/blender/blender-5.2.6-windows-x64/blender.exe
  "$B" -b --factory-startup --python-exit-code 1 -P assets-src/props/props.py -- [fast] [nocache]

Secondary props: 512 px atlases. The crate has its own RGBA atlas (alpha-tested windows,
cb_alphaTest 0.5); can + bags + litter share a JPG atlas. The sedan and the street proxies are in
the bake so the props sit in the same golden-hour light (the box pile is across the car, too far
away to matter).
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
import props_geo as PG  # noqa: E402
import sedan_geo as SG  # noqa: E402
import sedan_paint as SP  # noqa: E402
from cbp import log  # noqa: E402

ARGS = cbp.args()
FAST = 'fast' in ARGS
CACHE = 'nocache' not in ARGS
SPP = 48 if FAST else 256
TEX_DIR = os.path.join(cbp.BUILD, 'tex')
os.makedirs(TEX_DIR, exist_ok=True)
OUT_GLB = os.path.join(cbp.PUBLIC_SET, 'props.glb')

BAKE_KIND = {
    'crate': (0.04, 0.10, 0.05), 'crate_in': (0.02, 0.05, 0.025), 'crate_top': (0.05, 0.11, 0.06),
    'galv': (0.30, 0.30, 0.29), 'galv_in': (0.08, 0.08, 0.08), 'bag': (0.012, 0.012, 0.013),
    'cup': (0.6, 0.58, 0.52), 'wad': (0.45, 0.43, 0.38), 'soda': (0.3, 0.05, 0.04),
}
CAM_INTRO = dict(shot='intro')
CAM_COMBAT = dict(shot='combat')

# art/02: a near-black crate; a faint green survives in the shade, the sun turns it warm charcoal
GREEN = pt.lin('#232c25')
GREEN_FADE = pt.lin('#4b524c')
DIRT = pt.lin('#3a3128')


# ----------------------------------------------------------------------------- painters

def crate_local(P):
    """World -> crate-local (origin at the base centre on the sidewalk, unrotated)."""
    R = PG.roty(PG.CRATE['yaw'])
    t = np.array([PG.CRATE['pos'][0], PG.SIDEWALK_Y, PG.CRATE['pos'][1]])
    return (P - t) @ R


def crate_holes(L):
    """Alpha (1 = plastic, 0 = hole) for crate-local points L (..., 3): diamond lattice panels
    framed by posts and bands, handle slots in the top band of the long sides, square grid top."""
    c = PG.CRATE
    H = c['top'] - PG.SIDEWALK_Y
    ax, az = c['ax'], c['az']
    x, y, z = L[..., 0], L[..., 1], L[..., 2]
    k = PG.crate_flare(np.clip(y, 0, H), H)
    xu, zu = x / k, z / k
    z_face = np.abs(zu) / az >= np.abs(xu) / ax          # long sides (normal +-z) run along x
    along = np.where(z_face, xu, zu)
    half = np.where(z_face, ax, az)
    solid = np.ones(x.shape, np.float32)
    y0, y1 = c['band_lo'] + 0.005, H - c['band_hi'] - 0.005
    yc = 0.5 * (y0 + y1)
    panel = (np.abs(along) < half - c['post'] - 0.005) & (y > y0) & (y < y1)
    s, rib = 0.048, 0.0095
    q1 = (along + (y - yc)) / s + 0.5
    q2 = (along - (y - yc)) / s + 0.5
    d1 = np.abs(q1 - np.round(q1)) * s / math.sqrt(2)
    d2 = np.abs(q2 - np.round(q2)) * s / math.sqrt(2)
    hole = (d1 > rib / 2) & (d2 > rib / 2)
    # keep a rib around the panel border so no sliver triangles float at the frame
    border = (np.abs(along) > half - c['post'] - 0.005 - 0.006) | (y < y0 + 0.006) | (y > y1 - 0.006)
    solid[panel & hole & ~border] = 0.0
    # handle slots (stadium) in the top band of the long sides
    hw, hh, ys = 0.068, 0.0165, H - 0.046
    dx = np.maximum(np.abs(along) - (hw - hh), 0)
    slot = z_face & (dx * dx + (y - ys) ** 2 < hh * hh) & (y < H - 0.01)
    solid[slot] = 0.0
    # grid top: square holes inside a solid border, cross rib in the middle
    top = y > H - 0.016
    gx = np.abs(x) < ax - 0.036
    gz = np.abs(z) < az - 0.036
    cell = 0.036
    fx = np.mod(x + 10 * cell + cell / 2, cell)
    fz = np.mod(z + 10 * cell + cell / 2, cell)
    gh = (fx > 0.0085) & (fz > 0.0085) & (np.abs(x) > 0.013) & (np.abs(z) > 0.013)
    solid[top & gx & gz & gh] = 0.0
    return solid


def paint_crate(ctx):
    m = ctx.kind('crate', 'crate_in', 'crate_top')
    P, N = ctx.P, ctx.N
    L = crate_local(P)
    up = np.clip(N[..., 1], 0, 1)
    n2 = ctx.fbm(9.0, 4, (2, 6, 1))
    n3 = ctx.fbm(30.0, 3, (7, 1, 4))
    cc = pt.srgb_to_lin(pt.load_image(os.path.join(cbp.TEX_SRC, 'milk_crate_plastic', 'color.jpg'))[..., :3])
    lum = pt.luminance(cc)
    lo = pt.blur(lum, 10)
    hp = np.clip((lum - lo) / np.maximum(lo, 1e-3), -0.5, 0.8)[..., None]
    hpw = pt.triplanar(hp.astype(np.float32), P, N, 1.0 / 0.4)[..., 0]
    scr = pt.smoothstep(0.08, 0.3, hpw)                     # the CC0 map's pale scuff lines
    alb = np.zeros(P.shape, np.float32) + GREEN
    fade = np.clip(0.45 * up + 0.35 * pt.smoothstep(-0.2, 0.5, n2), 0, 1)   # UV-chalked plastic
    alb = pt.mix(alb, GREEN_FADE, fade[..., None] * 0.55)
    alb = pt.mix(alb, GREEN_FADE * 1.25, (scr * 0.5)[..., None])
    low = pt.smoothstep(0.07, 0.0, L[..., 1])
    alb = pt.mix(alb, DIRT, (np.clip(low * 0.8 + 0.3 * ctx.edge(4) * (0.5 + n3), 0, 1) * 0.6)[..., None])
    alb = alb * (1 + 0.3 * hpw[..., None])
    sc = SP.scratches(ctx, ctx.kind('crate', 'crate_top'), 22, 26, 0.9, 41) * 0.7
    alb = alb * (1 - 0.35 * sc[..., None])          # scuffed grooves holding dirt
    inside = ctx.kind('crate_in')
    alb[inside] = (alb * 0.5)[inside]
    solid = crate_holes(L)
    # wall thickness: darken the plastic around each hole (the hole sides face away from the light)
    rim = np.clip(pt.blur(1.0 - solid, 1.0) * 1.8, 0, 1) * solid
    alb = pt.mix(alb, alb * 0.4, rim[..., None])
    F = ctx.fresnel(0.04, 0)
    gl = SP.soft_gloss(ctx.gl[0], 1.2)
    col = ctx.E * (alb * ctx.dif + (F * 0.3 * (1 - fade * 0.8) * (1 - scr * 0.5))[..., None] * gl)
    ctx.out[m] = col[m]
    ctx.alpha[m] = solid[m]


def crate_alpha_image(ctx, name):
    """Blender image of the crate cut-out (row 0 = bottom, like the bakes) for alpha-aware bakes."""
    a = crate_holes(crate_local(ctx.P))
    a[~ctx.valid] = 1.0
    H, W = a.shape
    img = bpy.data.images.new(name, W, H, alpha=True, float_buffer=True)
    img.colorspace_settings.name = 'Non-Color'
    px = np.ones((H, W, 4), np.float32)
    px[..., :3] = a[..., None]
    img.pixels.foreach_set(px.ravel())
    img.update()
    return img, a


def attach_alpha(mats, img):
    """Cut the crate's holes into its bake materials so light (and its shadow) passes through."""
    for m in mats:
        nt = m.node_tree
        bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = img
        tex.interpolation = 'Closest'
        nt.links.new(tex.outputs['Color'], bsdf.inputs['Alpha'])
        nt.nodes.active = nt.nodes.get('BAKE_TARGET')


def rebake_dif(objs, mats, tag, sig, res, samples):
    path = os.path.join(cbp.BUILD, tag + '_dif2.npy')
    sp = os.path.join(cbp.BUILD, tag + '_dif2_sig.txt')
    if CACHE and os.path.exists(path) and os.path.exists(sp) and open(sp).read() == sig:
        log('bake cache hit:', tag + '_dif2')
        return np.load(path)
    cbp.set_bake_mode(mats, 'albedo')
    img = cbp.bake(objs, cbp.new_float_image(tag + '_dif2', res, res), 'DIFFUSE', samples=samples, margin=8,
                   pass_filter={'DIRECT', 'INDIRECT'})
    a = cbp.pixels(img)
    np.save(path, a)
    with open(sp, 'w') as fh:
        fh.write(sig)
    return a


def paint_trashcan(ctx):
    m = ctx.kind('galv', 'galv_in')
    if not m.any():
        return
    P, N = ctx.P, ctx.N
    n2 = ctx.fbm(6.0, 4, (3, 1, 7))
    n3 = ctx.fbm(22.0, 3, (5, 5, 2))
    n4 = ctx.fbm(60.0, 2, (1, 8, 3))
    f1, _ = pt.worley3(P, 38.0, seed=4)                       # zinc spangle
    spang = pt.smoothstep(0.0, 0.55, f1)
    alb = np.zeros(P.shape, np.float32) + pt.lin('#4e504d')
    alb = alb * (0.86 + 0.2 * spang[..., None] + 0.08 * n4[..., None])
    white = pt.smoothstep(0.15, 0.65, n2 + 0.3 * n3)          # white zinc-oxide bloom
    alb = pt.mix(alb, pt.lin('#8f918b'), (white * 0.4)[..., None])
    y = P[..., 1] - PG.SIDEWALK_Y
    # grime: run-off streaks down the sides, dark in the rib grooves and toward the ground
    stre = SP.down_smear(ctx, pt.smoothstep(0.45, 0.8, n3).astype(np.float32), 40)
    groove = pt.smoothstep(0.25, 0.75, 1 - ctx.ao)
    low = pt.smoothstep(0.16, 0.0, y)
    alb = pt.mix(alb, DIRT * 0.7, (np.clip(0.45 * stre + 0.6 * groove + 0.55 * low, 0, 0.85))[..., None])
    rust = pt.smoothstep(0.58, 0.82, n3 + 0.7 * low + 0.25 * ctx.edge(4))
    alb = pt.mix(alb, SP.RUST_LO * 1.4, (rust * 0.75)[..., None])
    alb[ctx.kind('galv_in')] *= 0.35
    sc = SP.scratches(ctx, m, 40, 18, 0.9, 31) * 0.6
    alb = alb * (1 - 0.40 * sc[..., None])          # dents and grooves holding grime
    F = ctx.fresnel(0.22, 0, 5.0)
    spec = F * 0.2 * (1 - white * 0.6) * (1 - rust) * (1 - 0.6 * groove)
    col = ctx.E * (alb * ctx.dif + spec[..., None] * SP.soft_gloss(ctx.gl[0], 0.8))
    ctx.out[m] = col[m]


def paint_bags(ctx):
    m = ctx.kind('bag')
    if not m.any():
        return
    P = ctx.P
    n3 = ctx.fbm(14.0, 3, (2, 9, 4))
    n4 = ctx.fbm(45.0, 2, (6, 3, 3))
    alb = np.zeros(P.shape, np.float32) + pt.lin('#0e0e0f')
    y = P[..., 1] - PG.SIDEWALK_Y
    alb = pt.mix(alb, pt.lin('#3d3a35'), (pt.smoothstep(0.07, 0.0, y) * 0.45 + 0.08 * np.clip(n4, 0, 1))[..., None])
    # stretched-plastic crinkles as micro relief (lit by the baked sun) + crinkle highlights
    wr = np.abs(np.sin(P[..., 0] * 70 + P[..., 2] * 40 + n3 * 9.0)) ** 8
    H = (0.0012 * n3 + 0.0004 * wr).astype(np.float32)
    dif, tilt, fit = SP.relit_diffuse(ctx, m, H, gain=1.0)
    F = ctx.fresnel(0.05, 0, 5.0)
    crinkle = np.clip(0.35 + 3.0 * tilt / 0.35, 0.0, 2.5)
    col = ctx.E * (alb * dif + (F * 0.2 * crinkle)[..., None] * SP.soft_gloss(ctx.gl[0], 0.55))
    ctx.out[m] = col[m]


def paint_litter(ctx):
    P = ctx.P
    n3 = ctx.fbm(30.0, 3, (1, 4, 4))
    for kind, hexc in (('cup', '#d6cfc0'), ('wad', '#b3ad9e'), ('soda', '#8b1d16')):
        m = ctx.kind(kind)
        if not m.any():
            continue
        alb = np.zeros(P.shape, np.float32) + pt.lin(hexc)
        if kind == 'cup':
            for p in ctx.parts:
                if p.kind != 'cup':
                    continue
                lo, hi = p.UV.min(0), p.UV.max(0)
                lv = (ctx.Vv - lo[1]) / max(hi[1] - lo[1], 1e-6)
                band = ((lv > 0.35) & (lv < 0.62)).astype(np.float32)
                mm = (ctx.pidx == p.index) & ctx.valid
                a2 = pt.mix(alb, np.zeros_like(alb) + pt.lin('#6a4a30'), band[..., None])
                alb[mm] = a2[mm]
        if kind == 'soda':
            # plain red can (no brand): silver rims at both ends, scuffed silver on the crushed folds
            for p in ctx.parts:
                if p.kind != 'soda':
                    continue
                lo, hi = p.UV.min(0), p.UV.max(0)
                lv = (ctx.Vv - lo[1]) / max(hi[1] - lo[1], 1e-6)
                lu = (ctx.U - lo[0]) / max(hi[0] - lo[0], 1e-6)
                ends = ((lv < 0.12) | (lv > 0.88) | (lu < 0.12) | (lu > 0.88)).astype(np.float32)
                mm = (ctx.pidx == p.index) & ctx.valid
                a2 = pt.mix(alb, np.zeros_like(alb) + pt.lin('#a9a8a2'), ends[..., None] * 0.85)
                alb[mm] = a2[mm]
            alb = pt.mix(alb, np.zeros_like(alb) + pt.lin('#b9b8b2'), pt.smoothstep(0.55, 0.8, n3)[..., None] * 0.4)
        alb = pt.mix(alb, DIRT, (0.12 + 0.25 * np.clip(n3, 0, 1))[..., None])
        col = ctx.E * alb * ctx.dif
        ctx.out[m] = col[m]


# ----------------------------------------------------------------------------- build

def occluders():
    """The sedan as a dark occluder/bouncer in the bake (coarse hood, one material)."""
    parts = SG.build(dense_hood=False)
    for p in parts:
        p.index = 1003
    car = cbp.make_object('car_occluder', parts)
    m = cbp.bake_material('occ_car', (0.03, 0.027, 0.024), 0.45, 0.0)
    car.data.materials.clear()
    car.data.materials.append(m)
    car.data.polygons.foreach_set('material_index', np.zeros(len(car.data.polygons), np.int32))
    return [car]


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
    parts = PG.build()
    for i, p in enumerate(parts):
        p.index = i
    crate_p = [p for p in parts if p.atlas == 'crate']
    rest_p = [p for p in parts if p.atlas == 'props']
    sc_ = cbp.pack_atlas(crate_p, 512, gap_px=4)
    sr_ = cbp.pack_atlas(rest_p, 512, gap_px=4)
    log('atlas crate %.0f px/m, props %.0f px/m (density 1)' % (sc_ * 512, sr_ * 512))
    by_obj = {}
    for p in parts:
        by_obj.setdefault(p.obj, []).append(p)
    objs, mats = {}, {}
    for oname, ps in by_obj.items():
        ob = cbp.make_object(oname, ps)
        for k in ob['_kinds']:
            if k not in mats:
                metal = 0.7 if k == 'galv' else 0.0
                rough = {'galv': 0.4, 'bag': 0.25}.get(k, 0.8)
                mats[k] = cbp.bake_material('bk_props_' + k, BAKE_KIND[k], rough, metal)
            ob.data.materials.append(mats[k])
        objs[oname] = ob
        log('object %-12s parts=%3d tris=%6d' % (oname, len(ps), cbp.tri_count_obj(ob)))
    env, env_mats = cbp.build_env(include_deli=True)
    occ = occluders()
    cbp.build_lights(look.SUN_STRENGTH, look.SKY_STRENGTH, look.SUN_ANGLE)
    cam_i = cbp.make_camera('cam_intro', **CAM_INTRO)
    cbp.setup_cycles(samples=SPP)
    scene_sig = (cbp.geometry_signature([env] + occ)[:16], look.SUN_STRENGTH, look.SKY_STRENGTH, look.SUN_ANGLE,
                 hashlib.md5(repr(sorted(BAKE_KIND.items())).encode()).hexdigest()[:8],
                 hashlib.md5(repr(sorted(cbp.ENV_KINDS.items())).encode()).hexdigest()[:8])
    tex_paths = {}
    for atlas, objn in (('crate', ['crate']), ('props', ['trashcan', 'props_litter'])):
        bobjs = [objs[n] for n in objn]
        bm = [mats[k] for k in mats if any(k in list(o['_kinds']) for o in bobjs)]
        tag = 'props_%s%s' % (atlas, '_fast' if FAST else '')
        gb = cbp.bake_gbuffers(bobjs, bm, 512, tag, cache=CACHE,
                               light_samples=SPP, glossy=[(cam_i, 0.3)], ao_dist=0.3, ao_samples=max(32, SPP // 2),
                               extra=scene_sig)
        ctx = SP.Ctx(gb, crate_p if atlas == 'crate' else rest_p, [list(cam_i['_pos_g'])], seed=29, detail_tile=0.5)
        if atlas == 'crate':
            # light through the lattice: re-bake the diffuse with the holes cut into the bake materials
            aimg, a = crate_alpha_image(ctx, 'crate_alpha')
            attach_alpha(bm, aimg)
            sig = repr((cbp.geometry_signature(bobjs)[:16], scene_sig, SPP, hashlib.md5(a.tobytes()).hexdigest()[:10]))
            gb = dict(gb)
            gb['dif'] = rebake_dif(bobjs, bm, tag, sig, 512, SPP)
            ctx = SP.Ctx(gb, crate_p, [list(cam_i['_pos_g'])], seed=29, detail_tile=0.5)
        if atlas == 'crate':
            paint_crate(ctx)
        else:
            paint_trashcan(ctx)
            paint_bags(ctx)
            paint_litter(ctx)
        bad = ~np.isfinite(ctx.out).all(-1)
        if bad.any():
            ctx.out[bad] = 0.0
            ctx.valid[bad] = False
        tex = SP.finish(ctx)
        if atlas == 'crate':
            a = SP.finish_alpha(ctx)
            a = (a > 0.5).astype(np.float32)          # binary cutout (alpha-tested at runtime)
            path = os.path.join(TEX_DIR, 'props_crate.png')
            pt.save_image(path, np.concatenate([tex, a[..., None]], -1))
        else:
            path = os.path.join(TEX_DIR, 'props.jpg')
            pt.save_image(path, tex, quality=88)
        tex_paths[atlas] = path
        log('wrote', path, '%.0f KB' % (os.path.getsize(path) / 1024))

    # contact shadows: crate patch + trash-can/bag patch in one decal (left / right halves)
    dps = PG.decal_parts()
    for i, dp in enumerate(dps):
        dp.index = 1001 + i
        lo, hi = dp.UV.min(0), dp.UV.max(0)
        uv = (dp.UV - lo) / np.maximum(hi - lo, 1e-9)
        dp.UV = uv * np.array([0.5, 1.0]) + np.array([0.5 * i, 0.0])
    dob = cbp.make_object('props_shadow', dps)
    dmat = cbp.bake_material('bk_props_decal', (0.26, 0.24, 0.215), 0.9, 0.0)
    dob.data.materials.append(dmat)
    casters = [objs['crate'], objs['trashcan'], objs['props_litter']]
    ratio = cbp.bake_shadow_ratio('props_decal', dob, dmat, casters, res=512, samples=max(SPP, 128),
                                  sig_extra=repr(scene_sig), cache=CACHE)
    vis = cbp.bake_sun_visibility('props_decal', dob, dmat, casters, res=512, samples=max(SPP, 128),
                                  sig_extra=repr(scene_sig), cache=CACHE)
    alpha = cbp.shadow_alpha(pt.blur(ratio, 1.0), pt.blur(vis, 0.8))
    v, u = np.mgrid[0:512, 0:512].astype(np.float32) / 511
    uu = np.mod(u * 2, 1.0)
    alpha *= pt.smoothstep(0.0, 0.08, np.minimum(np.minimum(uu, 1 - uu), np.minimum(v, 1 - v)))
    rgb = np.zeros((512, 512, 3), np.float32) + pt.lin_to_srgb(pt.lin('#100f0e'))
    dpath = os.path.join(TEX_DIR, 'props_shadow.png')
    pt.save_image(dpath, np.concatenate([rgb, alpha[..., None]], -1))
    log('contact shadow: alpha max %.2f mean %.3f' % (alpha.max(), alpha.mean()))

    # ---- export
    m_crate = cbp.export_material('props_crate', cbp.load_tex(tex_paths['crate'], 'props_crate'), alpha='clip')
    m_rest = cbp.export_material('props', cbp.load_tex(tex_paths['props'], 'props'))
    m_dec = cbp.export_material('props_shadow', cbp.load_tex(dpath, 'props_shadow'), alpha=True)
    unlit = dict(cb_unlit=True, cb_castShadow=False, cb_receiveShadow=False)
    finalize(objs['crate'], m_crate, dict(unlit, cb_name='crate', cb_alphaTest=0.5))
    finalize(objs['trashcan'], m_rest, dict(unlit, cb_name='trashcan'))
    finalize(objs['props_litter'], m_rest, dict(unlit, cb_name='props_litter'))
    finalize(dob, m_dec, dict(unlit, cb_name='props_shadow'))
    # pivots: crate at its base centre (top = layout crate spot y), trash can at its base centre
    cbp.set_pivot(objs['crate'], (PG.CRATE['pos'][0], PG.SIDEWALK_Y, PG.CRATE['pos'][1]), PG.roty(PG.CRATE['yaw']))
    cbp.set_pivot(objs['trashcan'], (PG.CAN['pos'][0], PG.SIDEWALK_Y, PG.CAN['pos'][1]), PG.roty(PG.CAN['yaw']))
    root = cbp.link_empty('props', (0, 0, 0))
    root['cb_name'] = 'props_root'
    exp = [objs['crate'], objs['trashcan'], objs['props_litter'], dob]
    for ob in exp:
        cbp.parent_keep(ob, root)
    cbp.export_glb(OUT_GLB, [root] + exp)
    rep = cbp.glb_report(OUT_GLB)
    log('GLB %.1f KB, %d draws, %d tris' % (rep['bytes'] / 1024, rep['draws'], rep['tris']))
    for n in rep['nodes']:
        log('  node %-14s tris=%-6s %s' % (n['name'], n.get('tris', '-'), n['extras']))
    for im in rep['images']:
        log('  image %-14s %s %.0f KB' % (im['name'], im['mime'], im['bytes'] / 1024))
    for mm in rep['materials']:
        log('  material %-14s %s' % (mm['name'], mm['alphaMode']))


main()
