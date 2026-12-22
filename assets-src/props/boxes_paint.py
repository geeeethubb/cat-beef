"""Texture painting for the cardboard pile atlas (numpy, from baked G-buffers).

Same contract as sedan_paint: painters write linear display colour into ctx.out, lighting comes
from the bakes (display = E * albedo * diffuse (+ spec)), finish() inverts the ACES tone map.
Prints are original designs (MARLIN DELI is the game's own deli); no real brands.
"""
import math
import os

import numpy as np

import paint as pt
import cbp
import sedan_paint as SP

_CARD = {}

KRAFT = pt.lin('#a89276')
KRAFT_LT = pt.lin('#c0aa8c')
KRAFT_IN = pt.lin('#8a7558')
FLUTE = pt.lin('#d2c09e')
WET = pt.lin('#5e4a33')
TIDE = pt.lin('#43331f')
GRIME = pt.lin('#2b2219')
TAPE = pt.lin('#b8a27a')
STREET = pt.lin('#4a4540')


def card_maps():
    """CC0 ambientCG Cardboard004 colour: relative luminance detail + 'torn top layer' mask
    (its greyish low-saturation patches), both tileable."""
    if not _CARD:
        p = os.path.join(cbp.TEX_SRC, 'cardboard', 'color.jpg')
        c = pt.srgb_to_lin(pt.load_image(p)[..., :3])
        lum = pt.luminance(c)
        lo = pt.blur(lum, 12)
        _CARD['hp'] = np.clip((lum - lo) / np.maximum(lo, 1e-3), -0.5, 0.5)[..., None].astype(np.float32)
        sat = (c.max(-1) - c.min(-1)) / np.maximum(c.max(-1), 1e-3)
        _CARD['torn'] = pt.smoothstep(0.55, 0.35, sat)[..., None].astype(np.float32)
        _CARD['col'] = (c / np.maximum(lum[..., None], 1e-3)).astype(np.float32)
    return _CARD


def face_coords(ctx, p):
    """Mask + face-local (lu, lv) in 0..1 for a part (uses its packed atlas UV box)."""
    mm = (ctx.pidx == p.index) & ctx.valid
    lo, hi = p.UV.min(0), p.UV.max(0)
    lu = (ctx.U - lo[0]) / max(hi[0] - lo[0], 1e-6)
    lv = (ctx.Vv - lo[1]) / max(hi[1] - lo[1], 1e-6)
    return mm, lu, lv


def paint_card(ctx, prints, tapes, seed=3):
    kinds = ('card', 'card_in', 'flap', 'flap_in', 'board_edge')
    m = ctx.kind(*kinds)
    if not m.any():
        return
    P, N = ctx.P, ctx.N
    up = np.clip(N[..., 1], 0, 1)
    n1 = ctx.fbm(2.2, 4, (1.0, 4.0, 2.0))
    n2 = ctx.fbm(7.0, 4, (6.0, 2.0, 9.0))
    n3 = ctx.fbm(24.0, 3, (3.0, 8.0, 1.0))
    n4 = ctx.fbm(80.0, 2, (9.0, 1.0, 5.0))
    cm = card_maps()
    hp = pt.triplanar(cm['hp'], P, N, 1.0 / 0.55)[..., 0]
    torn = pt.triplanar(cm['torn'], P, N, 1.0 / 0.55)[..., 0]
    tint = pt.triplanar(cm['col'], P, N, 1.0 / 0.55)
    tint = np.clip(0.8 + 0.2 * tint, 0.6, 1.3)

    t = np.clip(0.5 + 0.5 * n1 + 0.3 * n2, 0, 1)[..., None]
    alb = pt.mix(KRAFT, KRAFT_LT, t * 0.6) * tint
    inside = ctx.kind('card_in', 'flap_in')
    alb[inside] = (pt.mix(KRAFT_IN, KRAFT, t * 0.4) * tint)[inside]

    # torn top liner exposes pale fluting; scuffs gather on edges and corners
    edge = ctx.edge(7)
    # scuffed edges and corners: the brown liner rubbed through to pale fibre, dirt pressed in
    scuff = np.clip(torn * pt.smoothstep(-0.2, 0.5, n2 + 0.6 * edge) + 0.75 * edge * pt.smoothstep(0.0, 0.5, n3), 0, 1)
    alb = pt.mix(alb, FLUTE * tint, (scuff * 0.65)[..., None])
    alb = pt.mix(alb, alb * 0.55, (edge * (0.45 + 0.45 * n3) * (1 - 0.5 * scuff))[..., None])

    # prints (ink sits under the scuffs, worn by handling)
    for p in ctx.parts:
        key = (getattr(p, 'box', None), getattr(p, 'face', None))
        if key not in prints:
            continue
        mm, lu, lv = face_coords(ctx, p)
        if not mm.any():
            continue
        img = prints[key]
        s = pt.sample_bilinear(img, np.clip(lu, 0, 1), np.clip(lv, 0, 1), wrap=False)
        wear = np.clip(0.88 - 0.55 * scuff - 0.25 * pt.smoothstep(0.2, 0.7, n3 + 0.3 * n4), 0.1, 1)
        a = (s[..., 3] * wear)[..., None]
        ink = s[..., :3] * (0.9 + 0.15 * hp[..., None])
        mix = pt.mix(alb, ink, a)
        alb[mm] = mix[mm]

    # packing tape on closed boxes: strip along the top seam folding down the two ends
    tape_m = np.zeros(P.shape[:2], np.float32)
    for p in ctx.parts:
        key = (getattr(p, 'box', None), getattr(p, 'face', None))
        if key not in tapes:
            continue
        mm, lu, lv = face_coords(ctx, p)
        if not mm.any():
            continue
        kind_, a0, a1, b0, b1 = tapes[key]
        if kind_ == 'h':        # band across u at lv in [a0, a1]
            band = pt.smoothstep(a0 - 0.004, a0 + 0.004, lv) * pt.smoothstep(a1 + 0.004, a1 - 0.004, lv)
        else:                   # band across v at lu in [a0, a1], from lv b0 to b1
            band = (pt.smoothstep(a0 - 0.004, a0 + 0.004, lu) * pt.smoothstep(a1 + 0.004, a1 - 0.004, lu)
                    * pt.smoothstep(b0 - 0.01, b0 + 0.01, lv))
        tape_m[mm] = np.maximum(tape_m[mm], band[mm])
    tape_m = tape_m * np.clip(1.0 - pt.smoothstep(0.55, 0.85, n3 + 0.4 * edge), 0, 1)  # peeled, torn ends
    wrinkle = 0.5 + 0.5 * np.sin(P[..., 0] * 340.0 + n3 * 6.0)
    talb = TAPE * (0.85 + 0.2 * wrinkle[..., None]) * (0.9 + 0.2 * n4[..., None])
    alb = pt.mix(alb, talb, (tape_m * 0.92)[..., None])

    # damp street: water wicked up from the ground with a dark, wavy tide line, grime at the base;
    # rain ran down the walls from the rim and dried in streaks
    yb = P[..., 1]
    wet_h = 0.06 + 0.045 * n2 + 0.018 * n3
    wet = pt.smoothstep(wet_h + 0.012, wet_h - 0.012, yb)
    tide = np.exp(-((yb - wet_h) / 0.006) ** 2) * 0.9
    alb = pt.mix(alb, WET * tint, (wet * 0.80)[..., None])
    alb = alb * (0.80 + 0.20 * pt.smoothstep(0.0, 0.30, yb))[..., None]     # street grime rising from the base
    alb = pt.mix(alb, TIDE, (tide * 0.6 * (1 - wet * 0.5))[..., None])
    vert = np.clip(1 - np.abs(N[..., 1]) * 1.6, 0, 1)
    runs = ctx.noise.fbm3(P * np.array([38.0, 2.5, 38.0], np.float32), 1.0, 2, offset=(3.0, 7.0, 1.0))
    runs = pt.smoothstep(0.25, 0.6, runs + 0.3 * n2) * vert * pt.smoothstep(0.05, 0.2, yb)
    alb = pt.mix(alb, WET * tint, (runs * 0.32)[..., None])
    # a few dried water stains: pale centres with dark rings
    fs, ids = pt.worley3_id(P + 0.02 * np.stack([n2, n3, n2], -1), 4.5, seed=seed + 7)
    rs = 0.22 + 0.12 * (0.5 + 0.5 * n3)
    stain_on = (ids < 0.5)
    st_ring = stain_on * np.exp(-((fs - rs) / 0.03) ** 2)
    st_in = stain_on * pt.smoothstep(rs, rs - 0.06, fs)
    alb = pt.mix(alb, WET * tint, (st_in * 0.25)[..., None])
    alb = pt.mix(alb, TIDE, (st_ring * 0.55)[..., None])
    low = pt.smoothstep(0.10, 0.0, yb)
    alb = pt.mix(alb, GRIME, (low * (0.35 + 0.3 * n3))[..., None])
    # water rings and boot-dust on top faces
    fw, _ = pt.worley3(P, 9.0, seed=seed + 2)
    ring = pt.smoothstep(0.30, 0.34, fw) * pt.smoothstep(0.42, 0.36, fw) * pt.smoothstep(0.0, 0.5, n2) * up
    alb = pt.mix(alb, WET, (ring * 0.35)[..., None])
    dust = up * pt.smoothstep(-0.1, 0.6, n2 + 0.3 * n4) * 0.3
    alb = pt.mix(alb, STREET * 1.6, dust[..., None])
    alb = alb * (1 + 0.45 * hp[..., None]) * (0.93 + 0.14 * n4[..., None])

    # corrugated board edges: flutes as alternating light/dark ribs along the strip
    bm = ctx.kind('board_edge')
    if bm.any():
        for p in ctx.parts:
            if p.kind != 'board_edge':
                continue
            mm, lu, lv = face_coords(ctx, p)
            if not mm.any():
                continue
            L = float(np.ptp(p.UV_m[:, 0])) if hasattr(p, 'UV_m') else 0.3
            rib = 0.5 + 0.5 * np.sin(lu * L / 0.0042 * 2 * math.pi)
            ecol = pt.mix(KRAFT * 0.55, FLUTE, rib[..., None] * 0.8)
            alb[mm] = ecol[mm]

    # micro relief: creases, crushed fibres, tape edges (baked into the sun-lit diffuse)
    rng = np.random.default_rng(seed)
    ys, xs = np.nonzero(m)
    segs, widths, vals = [], [], []
    for i in rng.integers(0, len(xs), 140):
        x0, y0 = float(xs[i]), float(ys[i])
        a = rng.uniform(0, math.pi)
        L = rng.uniform(15, 70)
        segs.append((x0, y0, x0 + math.cos(a) * L, y0 + math.sin(a) * L))
        widths.append(rng.uniform(1.0, 2.2))
        vals.append(rng.uniform(0.4, 1.0))
    creases = pt.draw_segments(ctx.H, ctx.W, segs, np.array(widths), soft=1.5, value=np.array(vals)) * m
    H = (0.00025 * n3 + 0.00006 * hp - 0.00045 * pt.blur(creases, 1.0) + 0.00012 * tape_m
         - 0.00015 * scuff).astype(np.float32)
    dif, tilt, fit = SP.relit_diffuse(ctx, m, H, gain=1.0)
    alb = pt.mix(alb, alb * 0.78, (creases * 0.5)[..., None])
    F = ctx.fresnel(0.04, 0, 5.0) if ctx.gl else 0.0
    col = ctx.E * alb * dif
    if ctx.gl:
        col = col + ctx.E * (F * tape_m * 0.35)[..., None] * SP.soft_gloss(ctx.gl[0], 1.2)
    ctx.out[m] = col[m]
    ctx.fit_log = 'card sun fit: sky %.3f + %.3f*ndl' % fit


def paint_can(ctx, label):
    m = ctx.kind('can', 'can_end')
    if not m.any():
        return
    P = ctx.P
    n2 = ctx.fbm(30.0, 3, (2, 5, 8))
    n4 = ctx.fbm(120.0, 2, (5, 2, 1))
    alb = np.zeros(P.shape, np.float32) + pt.lin('#3b3936')
    spec = np.zeros(P.shape[:2], np.float32) + 0.55
    rustm = pt.smoothstep(0.35, 0.75, n2 + 0.4 * ctx.edge(4))
    for p in ctx.parts:
        if p.kind != 'can':
            continue
        mm, lu, lv = face_coords(ctx, p)
        s = pt.sample_bilinear(label, np.mod(lu, 1.0), np.clip((lv - 0.17) / 0.66, 0, 1), wrap=False)
        on = ((lv > 0.17) & (lv < 0.83)).astype(np.float32) * s[..., 3]
        torn = pt.smoothstep(0.45, 0.7, n2 + 0.2 * n4)
        on = on * (1 - torn)
        lab = s[..., :3] * (0.8 + 0.25 * n4[..., None])
        a2 = pt.mix(alb, lab, on[..., None])
        alb[mm] = a2[mm]
        spec[mm] = (spec * (1 - on) + 0.06 * on)[mm]
    alb = pt.mix(alb, SP.RUST_LO * 1.4, (rustm * 0.6)[..., None])
    spec = spec * (1 - rustm)
    F = ctx.fresnel(0.55, 0, 5.0)
    gl = ctx.gl[0] if ctx.gl else 0.0
    col = ctx.E * (alb * ctx.dif + (F * spec)[..., None] * gl * np.array([1.0, 0.97, 0.92], np.float32))
    ctx.out[m] = col[m]


def paint_paper(ctx, page):
    m = ctx.kind('paper')
    if not m.any():
        return
    n2 = ctx.fbm(14.0, 3, (4, 4, 1))
    alb = np.zeros(ctx.P.shape, np.float32) + pt.lin('#c3bba7')
    for p in ctx.parts:
        if p.kind != 'paper':
            continue
        mm, lu, lv = face_coords(ctx, p)
        # the page image's rows run the other way to the sheet's v: sample 1 - v so the masthead
        # reads upright from the street ("THE DAILY BEEF", not upside down)
        s = pt.sample_bilinear(page, np.clip(lu, 0, 1), np.clip(1 - lv, 0, 1), wrap=False)
        a2 = pt.mix(alb, s[..., :3], s[..., 3:4])
        if p.name.endswith('_bot'):
            a2 = a2 * 0.8
        alb[mm] = a2[mm]
    alb = pt.mix(alb, pt.lin('#7b6a52'), (pt.smoothstep(0.1, 0.7, n2) * 0.35)[..., None])   # water/grime
    alb = pt.mix(alb, GRIME, (ctx.edge(5) * 0.3)[..., None])
    col = ctx.E * alb * ctx.dif
    ctx.out[m] = col[m]
