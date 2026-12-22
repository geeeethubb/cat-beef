"""Texture painting for the sedan atlases (numpy, from baked G-buffers).

Painters write linear DISPLAY colour (what three.js should show after tone mapping) into
ctx.out; finish() converts it with paint.display_to_texture before the JPG/PNG is written.
Lighting comes from the bakes: display = E * (albedo * diffuse + specular * glossy).
"""
import math
import os

import numpy as np

import paint as pt
import look
import cbp
import sedan_geo as SG

_RUST = None
_DET = {}


def rust_tex():
    """CC0 'car_paint_rust' colour map (assets-src/textures), linear RGB, used as rust detail."""
    global _RUST
    if _RUST is None:
        p = os.path.join(cbp.TEX_SRC, 'car_paint_rust', 'color.jpg')
        _RUST = pt.srgb_to_lin(pt.load_image(p)[..., :3])
    return _RUST


def detail_maps():
    """Derived from the CC0 rusty-steel map: relative high-pass luminance (grain, mottling) and
    a fine rust-speckle mask (orange-ness). Used as world-space (triplanar) breakup layers."""
    if not _DET:
        rt = rust_tex()
        lum = pt.luminance(rt)
        lo = pt.blur(lum, 10)
        hp = np.clip((lum - lo) / np.maximum(lo, 1e-3), -0.6, 0.6)
        rr = rt[..., 0] - rt[..., 2]
        _DET['hp'] = hp[..., None].astype(np.float32)
        _DET['rust'] = pt.smoothstep(0.04, 0.16, rr)[..., None].astype(np.float32)
    return _DET


def _finite(img):
    """Camera-view glossy bakes contain NaN where the camera sees the back of a face: fill those
    texels from finite neighbours (then 0)."""
    img = np.asarray(img, np.float32)
    ok = np.isfinite(img).all(-1)
    if not ok.all():
        img = np.where(ok[..., None], img, 0.0).astype(np.float32)
        img = pt.dilate_fill(img, ok, iters=6)
        img[~np.isfinite(img)] = 0.0
    return np.maximum(img, 0.0)


class Ctx:
    """Per-atlas painting context built from decoded bakes."""

    def __init__(self, gb, parts, cams, seed=0, detail_tile=2.0):
        P, N, pidx, kid, valid, cov = cbp.decode_gbuffers(gb)
        self.P, self.N, self.pidx, self.kid, self.valid, self.cov = P, N, pidx, kid, valid, cov
        self.H, self.W = P.shape[:2]
        self.dif = np.maximum(gb['dif'][..., :3], 0.0)
        self.ao = np.clip(gb['ao'][..., 0], 0, 1)
        self.gl = [_finite(gb['gl%d' % i][..., :3]) for i in range(len(cams))]
        self.cams = cams
        # Texels a glossy bake camera sees from behind (or edge-on) get a meaningless reflection from
        # Cycles; keep them to a modest environment sheen tied to the local irradiance.
        lum_dif = pt.luminance(self.dif)[..., None]
        for i in range(len(cams)):
            back = (self._facing(i) < 0.05)[..., None]
            self.gl[i] = np.where(back, np.minimum(self.gl[i], 0.3 * lum_dif + 0.01), self.gl[i]).astype(np.float32)
        self.parts = parts
        self.noise = pt.Perlin(seed)
        self.E = look.exposure()
        v, u = np.mgrid[0:self.H, 0:self.W].astype(np.float32)
        self.U = (u + 0.5) / self.W
        self.Vv = (v + 0.5) / self.H
        self.out = np.zeros((self.H, self.W, 3), np.float32)
        self.alpha = np.ones((self.H, self.W), np.float32)
        self._edge = {}
        # world size of one texel step along v and u (metres)
        dv = np.zeros_like(P)
        du = np.zeros_like(P)
        dv[1:-1] = (P[2:] - P[:-2]) * 0.5
        du[:, 1:-1] = (P[:, 2:] - P[:, :-2]) * 0.5
        self.dPv, self.dPu = dv, du
        ts = np.maximum(np.linalg.norm(dv, axis=-1), np.linalg.norm(du, axis=-1))
        self.texel = np.clip(ts, 1e-4, 0.05)
        self.crease = np.zeros((self.H, self.W), np.float32)
        self.lipband = np.zeros((self.H, self.W), np.float32)
        self.detail_tile = detail_tile   # metres per repeat of the CC0 detail map (~1 texel : 1 texel)

    def kind(self, *names):
        m = np.zeros(self.kid.shape, bool)
        for n in names:
            m |= (self.kid == cbp.kind_id(n))
        return m & self.valid

    def part(self, *prefixes):
        idx = [p.index for p in self.parts if any(p.name.startswith(x) for x in prefixes)]
        return np.isin(self.pidx, idx) & self.valid

    def _facing(self, cam_i=0):
        c = np.asarray(self.cams[cam_i], np.float32)
        V = c[None, None, :] - self.P
        V /= np.maximum(np.linalg.norm(V, axis=-1, keepdims=True), 1e-6)
        return (self.N * V).sum(-1)

    def view_cos(self, cam_i=0):
        return np.clip(self._facing(cam_i), 0.0, 1.0)

    def fresnel(self, f0, cam_i=0, power=5.0):
        d = self._facing(cam_i)
        F = f0 + (1 - f0) * (1 - np.clip(d, 0, 1)) ** power
        # back-facing to the bake camera: no grazing glint is known there, use an angle-averaged value
        w = pt.smoothstep(-0.02, 0.12, d)
        return F * w + (f0 + (1 - f0) * 0.08) * (1 - w)

    def edge(self, px=10):
        """~1 near island borders (panel edges), 0 inside. Uses true (margin-free) coverage."""
        if px not in self._edge:
            c = self.cov.astype(np.float32)
            b = pt.blur(c, px)
            self._edge[px] = np.clip(1.0 - (b - 0.5) * 2.2, 0, 1) * self.valid
        return self._edge[px]

    def fbm(self, scale, oct=4, off=(0, 0, 0)):
        return self.noise.fbm3(self.P, scale, oct, offset=off)

    def line(self, dist, half_width):
        """Anti-aliased line mask from a world-space distance field (at least ~1 texel wide)."""
        hw = np.maximum(half_width, self.texel * 0.75)
        return np.clip(1.0 - (dist - hw) / np.maximum(self.texel, 1e-4), 0, 1)


def down_smear(ctx, src, n=30):
    """Smear src toward world-down in texture space (rust drips, grime streaks)."""
    yv, yu = ctx.dPv[..., 1], ctx.dPu[..., 1]
    use_v = np.abs(yv) >= np.abs(yu)
    out = src.astype(np.float32).copy()
    for axis, comp, sel in ((0, yv, use_v), (1, yu, ~use_v)):
        for sgn in (-1, 1):
            d = sel & (comp * sgn < -1e-6)
            if not d.any():
                continue
            sm = pt.blur_dir(src, n, axis, sgn)
            out = np.where(d, np.maximum(out, sm), out)
    return out


def scratches(ctx, mask, count, len_px, width_px, seed, dir_bias=None, curve=0.0):
    """Random line scratches in UV space restricted to mask. Returns (H, W) mask."""
    rng = np.random.default_rng(seed)
    ys, xs = np.nonzero(mask)
    if len(xs) == 0:
        return np.zeros(mask.shape, np.float32)
    pick = rng.integers(0, len(xs), count)
    segs, vals, widths = [], [], []
    for i in pick:
        x0, y0 = float(xs[i]), float(ys[i])
        L = rng.uniform(0.3, 1.0) * len_px
        if dir_bias is not None and rng.random() < 0.7:
            a = dir_bias + rng.normal(0, 0.25)
        else:
            a = rng.uniform(0, math.pi)
        nseg = 3 if curve else 1
        v = rng.uniform(0.35, 1.0)
        w = width_px * rng.uniform(0.6, 1.4)
        for k in range(nseg):
            a = a + (rng.normal(0, curve) if curve else 0)
            x1, y1 = x0 + math.cos(a) * L / nseg, y0 + math.sin(a) * L / nseg
            segs.append((x0, y0, x1, y1))
            vals.append(v)
            widths.append(w)
            x0, y0 = x1, y1
    m = pt.draw_segments(ctx.H, ctx.W, segs, np.array(widths), soft=0.9, value=np.array(vals))
    return m * mask


# ----------------------------------------------------------------------------- palette
# Dark charcoal-brown oxidised paint (art/04, 06, 07), chalky where the clear coat failed.

PAINT_DARK = pt.lin('#232222')
PAINT_MID = pt.lin('#34302d')
PAINT_FADED = pt.lin('#58585a')
PRIMER = pt.lin('#7b776e')
METAL = pt.lin('#9a958c')
DUST = pt.lin('#7a7264')
GRIME = pt.lin('#191512')
RUST_HI = pt.lin('#9c5a28')
RUST_LO = pt.lin('#3d2216')

# body panel shut lines (world z on the sides)
GAPS_Z = (SG.Z_DOOR - 0.002, SG.Z_BPIL, SG.Z_RDOOR_END)


def panel_gaps(ctx):
    """Dark shut lines + a dirt halo on the body sides."""
    P = ctx.P
    side = (np.abs(P[..., 0]) > 0.70) & (P[..., 1] > 0.30) & (P[..., 1] < 1.0)
    g = np.zeros(P.shape[:2], np.float32)
    halo = np.zeros(P.shape[:2], np.float32)
    for zg in GAPS_Z:
        d = np.abs(P[..., 2] - zg)
        g = np.maximum(g, ctx.line(d, 0.0022) * side)
        halo = np.maximum(halo, np.clip(1 - d / 0.02, 0, 1) * side)
    # door bottoms (rocker seam)
    dy = np.abs(P[..., 1] - 0.335)
    zr = (P[..., 2] < SG.Z_DOOR) & (P[..., 2] > SG.Z_RDOOR_END)
    g = np.maximum(g, ctx.line(dy, 0.0018) * side * zr)
    return g, halo


def rusty_paint(ctx, m, hood=False, heavy=1.0, seed=1):
    """Albedo, specular weight and roughness for weathered dark paint, plus the rust mask."""
    P, N = ctx.P, ctx.N
    n1 = ctx.fbm(1.3, 4, (3.1, 0.2, 7.7))
    n2 = ctx.fbm(4.4, 4, (11.0, 5.0, 2.0))
    n3 = ctx.fbm(16.0, 3, (1.0, 9.0, 4.0))
    n4 = ctx.fbm(52.0, 2, (7.0, 3.0, 9.0))
    up = np.clip(N[..., 1], 0, 1)
    det = detail_maps()
    hp = pt.triplanar(det['hp'], P, N, 1.0 / ctx.detail_tile)[..., 0]
    frust = pt.triplanar(det['rust'], P, N, 1.0 / ctx.detail_tile)[..., 0]
    t = np.clip(0.5 + 0.6 * n1 + 0.2 * n2, 0, 1)[..., None]
    alb = PAINT_DARK * (1 - t) + PAINT_MID * t
    # oxidised clear coat: chalky, lighter, matte; worse on sun-facing horizontal panels
    ox = pt.smoothstep(0.05, 0.7, 0.45 * n1 + 0.55 * n2 + 0.25 * up + 0.2 * n3)
    alb = pt.mix(alb, PAINT_FADED, (ox * 0.38)[..., None])
    edge = ctx.edge(12 if hood else 8)
    low = pt.smoothstep(0.52, 0.28, P[..., 1])
    f1, _ = pt.worley3(P, 8.0, seed=seed)
    # irregular pit clusters: cell distance warped by fine noise, gated by mid-scale noise
    pits = pt.smoothstep(0.24, 0.02, f1 + 0.10 * n3 + 0.06 * n4) * pt.smoothstep(0.0, 0.45, n2)
    if hood:
        r = (0.50 * n2 + 0.35 * n3 + 0.12 * n4 + 0.85 * edge ** 1.5 + 0.60 * low + 0.75 * pits) * heavy
        r = r + 0.95 * ctx.crease + 0.45 * ctx.lipband
    else:
        # rust where water sits on a real car, in bubbling patches (not a fringe on every edge):
        # rockers, the lips over the wheel arches, under the side trim, the lower corners
        y, zz = P[..., 1], P[..., 2]
        side = pt.smoothstep(0.35, 0.7, np.abs(N[..., 0]))
        patch = pt.smoothstep(-0.15, 0.35, n2 + 0.4 * n3)
        rocker = pt.smoothstep(0.43, 0.31, y) * side
        arch = np.zeros_like(y)
        for zc in (SG.AXLE_F, SG.AXLE_R):
            d = np.sqrt((zz - zc) ** 2 + (y - SG.ARCH_Y) ** 2) - SG.ARCH_R
            arch = np.maximum(arch, pt.smoothstep(0.075, 0.0, d) * (d > -0.02))
        arch = arch * side
        trim = np.exp(-((y - (SG.MOLDING_Y - 0.035)) / 0.02) ** 2) * side
        # front corners where the fender top turns down with the hood's roll (matches the hood's rusty lip)
        froll = pt.smoothstep(1.17, 1.25, zz) * pt.smoothstep(0.84, 0.89, y) * pt.smoothstep(0.70, 0.80, np.abs(P[..., 0]))
        r = (0.45 * n2 + 0.30 * n3 + 0.12 * n4 + 0.30 * edge ** 1.5 * patch + 0.30 * low
             + (0.55 * rocker + 0.70 * arch + 0.40 * trim) * (0.45 + 0.55 * patch) + 0.55 * froll + 0.75 * pits) * heavy
    rust = pt.smoothstep(0.64, 0.80, r)
    bubble = pt.smoothstep(0.52, 0.64, r) * (1 - rust)
    rt = pt.triplanar(rust_tex(), P, N, 1.0 / 0.9)
    lum = pt.luminance(rt)[..., None]
    rust_col = pt.mix(RUST_LO, RUST_HI, np.clip(lum * 3.0 - 0.15 + 0.35 * n4[..., None], 0, 1))
    chroma = np.clip(rt / np.maximum(lum, 1e-4), 0.6, 1.6)
    rust_col = rust_col * (0.8 + 0.2 * chroma)
    deep = pt.smoothstep(0.82, 1.08, r)[..., None]
    rust_col = pt.mix(rust_col, RUST_LO * 0.55, deep * 0.65)
    alb = pt.mix(alb, alb * 1.3 + 0.008, bubble[..., None] * 0.5)
    # blisters: paint lifted by the rust under it, in the bubbling zone around each patch
    fb_, _ = pt.worley3(P + 0.004 * np.stack([n4, n3, n4], -1), 70.0, seed=seed + 41)
    blister = pt.smoothstep(0.40, 0.12, fb_) * bubble
    alb = pt.mix(alb, alb * 1.18 + 0.004, (blister * 0.6)[..., None])
    # fine rust speckle where rust is likely but not yet a patch
    speck = frust * pt.smoothstep(0.30, 0.62, r) * (1 - rust)
    alb = pt.mix(alb, rust_col, (speck * 0.85)[..., None])
    alb = pt.mix(alb, rust_col, rust[..., None])
    spk = (pt.smoothstep(0.55, 0.85, n4 + 0.35 * pits) * (1 - rust) * 0.6)[..., None]
    alb = pt.mix(alb, RUST_LO, spk * 0.75)
    # scratches: primer / bare metal lines
    if hood:
        sc = np.maximum(scratches(ctx, m, 12, 150, 1.0, seed + 11, dir_bias=math.pi / 2, curve=0.12),
                        scratches(ctx, m, 260, 28, 0.9, seed + 12) * 0.5)
    else:
        sc = np.maximum(scratches(ctx, m, 15, 60, 1.0, seed + 13, curve=0.1),
                        scratches(ctx, m, 75, 12, 0.9, seed + 14) * 0.5)
    sc = sc * (1 - rust * 0.7) * (0.5 + 0.5 * pt.smoothstep(-0.3, 0.3, n2))
    if hood:
        scol = pt.mix(PRIMER, METAL, pt.smoothstep(0.0, 0.6, n3)[..., None])
        alb = pt.mix(alb, scol, (sc * 0.45)[..., None])
    else:
        # dark grooves holding dirt, not bright pen lines
        alb = alb * (1 - 0.40 * sc[..., None])
    # dust on upward faces, thicker in sheltered spots and toward the windshield
    dust = pt.smoothstep(0.45, 0.95, up) * np.clip(0.28 + 0.6 * pt.smoothstep(-0.25, 0.45, n2) + 0.4 * (1 - ctx.ao), 0, 1)
    if hood:
        dust = dust * (0.5 + 0.65 * pt.smoothstep(0.7, -0.3, P[..., 2]))
    dust = dust * np.clip(0.75 + 0.9 * hp, 0.3, 1.4)
    alb = pt.mix(alb, DUST, np.clip(dust * 0.32, 0, 0.6)[..., None])
    if hood:
        # faint mineral rings from dried rain drops
        fw, _ = pt.worley3(P, 24.0, seed=seed + 5)
        ring = pt.smoothstep(0.26, 0.31, fw) * pt.smoothstep(0.40, 0.33, fw) * pt.smoothstep(0.1, 0.5, n3)
        alb = pt.mix(alb, DUST * 1.25, (ring * up * 0.22)[..., None])
    # road grime low on the body, drips and grime streaks running down from rust
    grime = low * (0.55 + 0.45 * n3)
    alb = pt.mix(alb, GRIME, (grime * 0.55)[..., None])
    vert = np.clip(1 - np.abs(N[..., 1]) * 1.6, 0, 1)
    if not hood:
        streak = pt.smoothstep(0.0, 0.5, ctx.noise.fbm3(P * np.array([60.0, 3.0, 60.0], np.float32), 1.0, 2))
        drips = down_smear(ctx, (rust * vert).astype(np.float32), 34) * streak * (1 - rust) * vert
        alb = pt.mix(alb, RUST_LO * 1.2, (drips * 0.55)[..., None])
        g, halo = panel_gaps(ctx)
        alb = pt.mix(alb, GRIME * 0.6, (halo * 0.35)[..., None])
        alb = pt.mix(alb, np.zeros(3, np.float32) + 0.004, g[..., None])
    # rust freckles sized to this atlas' texel density (no sub-texel speckle)
    ppm = 1.0 / max(float(np.median(ctx.texel[m])) if m.any() else 0.004, 1e-4)
    s1, s2 = min(70.0, ppm / 8.0), min(170.0, ppm / 4.0)
    dens = np.clip(0.2 + 0.5 * pt.smoothstep(-0.3, 0.5, n2) + 0.6 * pt.smoothstep(0.3, 0.64, r), 0, 1)
    fr1, _ = pt.worley3(P, s1, seed=seed + 31)
    fr2, _ = pt.worley3(P, s2, seed=seed + 32)
    rad1 = 0.10 + 0.30 * dens * (0.5 + 0.5 * n4)
    rad2 = 0.12 + 0.22 * dens
    freck = (pt.smoothstep(rad1, rad1 * 0.55, fr1) * pt.smoothstep(0.15, 0.45, dens + 0.25 * n3)
             + 0.7 * pt.smoothstep(rad2, rad2 * 0.5, fr2) * pt.smoothstep(0.3, 0.6, dens + 0.3 * n4))
    freck = np.clip(freck, 0, 1) * (1 - rust)
    alb = pt.mix(alb, pt.mix(RUST_LO * 1.1, RUST_HI * 0.9, pt.smoothstep(-0.2, 0.5, n4)[..., None]),
                 (freck * 0.85)[..., None])
    alb = alb * (0.94 + 0.12 * n4[..., None]) * (1 + 0.5 * hp[..., None])
    if not hood:
        # panels aged differently (a junkyard door, a sun-bleached roof): value/hue per panel
        alb = alb * panel_tone(ctx, m)
        roof = ctx.part('roof', 'trunk') & m
        if roof.any():
            bleach = (pt.smoothstep(0.7, 0.95, N[..., 1]) * (0.6 + 0.4 * pt.smoothstep(-0.3, 0.4, n2)) * roof)
            alb = pt.mix(alb, PAINT_FADED * 1.08, (bleach * 0.30 * (1 - rust))[..., None])
            ox = np.maximum(ox, bleach * 0.8)
    spec_w = np.clip((1 - 0.7 * ox) * (1 - rust) * (1 - 0.55 * dust) * (1 - 0.6 * sc) * (1 - 0.5 * freck), 0, 1)
    rough = np.clip(0.2 + 0.6 * ox + 0.4 * dust, 0, 1)
    if not hood:
        # broken sheen: the clear coat survives in ragged islands, matte between them
        cn = 0.5 + 0.5 * ctx.noise.fbm3(P + 0.03 * np.stack([n2, n3, n2], -1), 7.0, 3, offset=(5.0, 2.0, 8.0))
        coat = pt.smoothstep(0.44, 0.50, cn + 0.06 * n4 - 0.15 * ox)
        spec_w = spec_w * (0.30 + 0.70 * coat)
        rough = np.clip(rough + 0.25 * (1 - coat), 0, 1)
    H = (0.00030 * n3 + 0.00004 * hp + 0.00022 * freck + 0.00035 * rust * (0.6 + 0.4 * n4)
         + 0.00045 * blister - 0.00008 * sc).astype(np.float32)
    return alb.astype(np.float32), spec_w.astype(np.float32), rough.astype(np.float32), rust, H


# (part prefix, side sign or 0, z range or None) -> (value, warm/cool shift): panels aged apart
PANEL_TONES = [
    ('fender', -1, None, 0.95, -0.02), ('fender', 1, None, 1.04, 0.01),
    ('doors', -1, (SG.Z_BPIL, SG.Z_DOOR), 1.08, -0.03),        # a junkyard door, a little cooler
    ('doors', 1, (SG.Z_RDOOR_END, SG.Z_BPIL), 0.93, 0.02),
    ('doors', -1, (SG.Z_QUARTER_END - 0.2, SG.Z_RDOOR_END), 0.96, 0.01),
    ('trunk', 0, None, 1.05, 0.02),
]


def panel_tone(ctx, m):
    """Per-panel albedo multiplier (H, W, 1|3)."""
    out = np.ones(ctx.P.shape, np.float32)
    x, z = ctx.P[..., 0], ctx.P[..., 2]
    for pre, sgn, zr, val, warm in PANEL_TONES:
        sel = ctx.part(pre) & m
        if sgn:
            sel &= (x * sgn) > 0
        if zr is not None:
            sel &= (z > zr[0]) & (z <= zr[1])
        if sel.any():
            out[sel] = np.array([val * (1 + warm), val, val * (1 - warm)], np.float32)
    return out


def shade(ctx, m, alb, spec_rgb, gloss, extra=None):
    """ctx.out[m] = E * (albedo * diffuse + spec * glossy) (+ extra)."""
    col = ctx.E * (alb * ctx.dif + spec_rgb * gloss)
    if extra is not None:
        col = col + extra
    ctx.out[m] = col[m]


def gloss_mix(ctx, rough, sharp_i=0, blur_i=1):
    if len(ctx.gl) == 1:
        return ctx.gl[0]
    return pt.mix(ctx.gl[sharp_i], ctx.gl[blur_i], np.clip(rough, 0, 1)[..., None])


# ----------------------------------------------------------------------------- painters

def soft_gloss(g, limit=1.6):
    """Compress sun glints in baked reflections of weathered paint (keeps sky/street reflections)."""
    return g / (1.0 + g / limit)


# ----------------------------------------------------------------------------- baked micro relief
# The look is baked (unlit), so fine relief that the mesh cannot carry is lit here: a height
# field H (metres) tilts the normal, and the change of n.L toward the low golden-hour sun is
# applied to the sun share of the diffuse bake. At 21 deg sun elevation a 3 deg facet tilt
# changes the sunlit value by ~15 %, which is what makes the concept art's hood "catch" grit.

SUN_TO = -np.asarray(cbp.LAYOUT['lights']['envSunDir'], np.float32)
SUN_TO = SUN_TO / np.linalg.norm(SUN_TO)


def tex_grad(ctx, H):
    """Per-texel finite differences of H along u and v, zero across island borders."""
    pid, val = ctx.pidx, ctx.valid
    gu = np.zeros_like(H)
    gv = np.zeros_like(H)
    gv[1:-1] = (H[2:] - H[:-2]) * 0.5
    gu[:, 1:-1] = (H[:, 2:] - H[:, :-2]) * 0.5
    okv = np.zeros(H.shape, bool)
    oku = np.zeros(H.shape, bool)
    okv[1:-1] = (pid[2:] == pid[:-2]) & val[2:] & val[:-2]
    oku[:, 1:-1] = (pid[:, 2:] == pid[:, :-2]) & val[:, 2:] & val[:, :-2]
    return np.where(oku, gu, 0.0), np.where(okv, gv, 0.0), oku & okv


def sun_tilt(ctx, H):
    """Change of n.L toward the sun caused by height field H: (d_ndl, ndl)."""
    N = ctx.N
    ndl = (N * SUN_TO).sum(-1)
    Lt = SUN_TO - ndl[..., None] * N
    du, dv = ctx.dPu, ctx.dPv
    g11 = (du * du).sum(-1)
    g12 = (du * dv).sum(-1)
    g22 = (dv * dv).sum(-1)
    r1 = (du * Lt).sum(-1)
    r2 = (dv * Lt).sum(-1)
    det = g11 * g22 - g12 * g12
    gu, gv, ok = tex_grad(ctx, H)
    ok = ok & (det > 1e-14)
    safe = np.where(ok, det, 1.0)
    a = np.where(ok, (g22 * r1 - g12 * r2) / safe, 0.0)
    b = np.where(ok, (g11 * r2 - g12 * r1) / safe, 0.0)
    return (-(a * gu + b * gv)).astype(np.float32), ndl.astype(np.float32)


def fit_sun(ctx, m):
    """Fit the upper envelope of the diffuse bake as sky + b * max(n.L, 0): returns (sky, b)."""
    ndl = (ctx.N * SUN_TO).sum(-1)
    lum = pt.luminance(ctx.dif)
    sel = m & (ndl > 0.03)
    xs, ys = [], []
    edges = np.linspace(0.03, 1.0, 25)
    for i in range(len(edges) - 1):
        s_ = sel & (ndl >= edges[i]) & (ndl < edges[i + 1])
        if s_.sum() > 150:
            xs.append(float(ndl[s_].mean()))
            ys.append(float(np.percentile(lum[s_], 85)))
    if len(xs) < 3:
        return 0.12, 1.0
    b, a = np.polyfit(xs, ys, 1)
    return float(max(a, 0.02)), float(max(b, 0.1))


def relit_diffuse(ctx, m, H, gain=1.0):
    """Diffuse bake with the sun share re-lit through height field H. Returns (dif, tilt)."""
    sky, b = fit_sun(ctx, m)
    tilt, ndl = sun_tilt(ctx, H)
    tilt = np.clip(tilt * gain, -0.6, 0.6)
    lum = np.maximum(pt.luminance(ctx.dif), 1e-4)
    vis = np.clip((lum - sky) / np.maximum(b * np.maximum(ndl, 0.02), 1e-3), 0, 1)
    new = np.maximum(lum + b * vis * tilt, lum * 0.25)
    return (ctx.dif * (new / lum)[..., None]).astype(np.float32), tilt * vis, (sky, b)


# ----------------------------------------------------------------------------- hood

# Golden sheen for the combat camera (art/04: near-black paint with a sharp, broken golden band
# just in front of the fighters' paws). No real light can put its mirror glint there for this
# camera, so an art light is aimed to reflect off the hood at SHEEN_AT into the combat camera.
# The lobe is sharp (clear coat), cut into hard-edged islands where the clear coat survives,
# streaked by old wipes across the hood, and broken by rust, chips and the crumple's facets.
SHEEN_AT = (0.0, 0.50)           # hood point (x, z) where the sheen peaks
SHEEN_COL = pt.lin('#ffcf9e')


def _sheen_dir():
    cam = np.asarray(cbp.LAYOUT['cameras']['combat']['pos'], np.float64)
    x, z = SHEEN_AT
    X = np.array([x, float(SG.hood_smooth(x, z)), z])
    V = cam - X
    V /= np.linalg.norm(V)
    slope = (SG.HD['rearY'] - SG.HD['frontY']) / (SG.HD['frontZ'] - SG.HD['rearZ'])
    n = np.array([0.0, 1.0, slope])
    n /= np.linalg.norm(n)
    R = 2 * (n @ V) * n - V
    return (R / np.linalg.norm(R)).astype(np.float32)


SHEEN_TO = _sheen_dir()


def hood_sheen(ctx, tilt, spec_w, rough, cam_i=0, strength=0.5):
    """Sharp art-light lobe (peak = strength * spec_w) reflected into camera cam_i."""
    V = np.asarray(ctx.cams[cam_i], np.float32)[None, None, :] - ctx.P
    V /= np.maximum(np.linalg.norm(V, axis=-1, keepdims=True), 1e-6)
    Hh = V + SHEEN_TO
    Hh /= np.maximum(np.linalg.norm(Hh, axis=-1, keepdims=True), 1e-6)
    ndh = np.clip((ctx.N * Hh).sum(-1) + 0.8 * tilt, 0, 1)
    expo = 40.0 + 160.0 * (1 - np.clip(rough, 0, 1))
    lobe = ndh ** expo
    vis = np.clip(ctx.ao * 1.2, 0, 1)
    return (strength * lobe * spec_w * vis).astype(np.float32)


def warped(ctx, scale, octaves, off, warp=0.5):
    """fbm with domain warping: organic, lobed patch shapes instead of round noise blobs."""
    ws = scale * 2.6
    q = np.stack([ctx.noise.fbm3(ctx.P, ws, 2, offset=(off[0] + 3.1, off[1], off[2])),
                  ctx.noise.fbm3(ctx.P, ws, 2, offset=(off[0], off[1] + 5.7, off[2])),
                  ctx.noise.fbm3(ctx.P, ws, 2, offset=(off[0], off[1], off[2] + 9.3))], -1)
    return ctx.noise.fbm3(ctx.P + q * (warp / scale), scale, octaves, offset=off)


HOOD_BASE_A = pt.lin('#1f1d1b')
HOOD_BASE_B = pt.lin('#302c29')
HOOD_CHALK = pt.lin('#4f4943')
REFL_TINT = np.array([1.0, 0.92, 0.83], np.float32)    # warm the baked sky/street reflection a little


def paint_hood(ctx):
    """The fight floor (art/04, 06, 07): near-black warm paint with hard-edged islands of
    surviving clear coat that carry a sharp golden sheen, crusted rust along the lip, the hem
    and the crumple's creases, sparse rust blotches and flakes, a few dark scratch grooves,
    dust only toward the cowl and in the hem."""
    m = ctx.kind('hood')
    P, N = ctx.P, ctx.N
    x, z = P[..., 0], P[..., 2]
    up = np.clip(N[..., 1], 0, 1)
    n1 = ctx.fbm(1.3, 4, (3.1, 0.2, 7.7))
    n2 = ctx.fbm(4.4, 4, (11.0, 5.0, 2.0))
    n3 = ctx.fbm(16.0, 3, (1.0, 9.0, 4.0))
    n4 = ctx.fbm(52.0, 2, (7.0, 3.0, 9.0))
    n5 = ctx.fbm(150.0, 2, (2.0, 8.0, 5.0))
    det = detail_maps()
    hp = pt.triplanar(det['hp'], P, N, 1.0 / ctx.detail_tile)[..., 0]
    frust = pt.triplanar(det['rust'], P, N, 1.0 / ctx.detail_tile)[..., 0]
    edge = ctx.edge(12)
    lipz = SG.HD['frontZ']

    # crumple: the facets carry the read (baked shading); paint only cracks and rusts along the
    # folds near the impact notch, valleys hold a little grime, ridges catch a thin line
    crease = np.clip(pt.blur(SG.dent_crease(x, z, 0.0040).astype(np.float32), 0.7) * 1.2, 0, 1)
    halo_c = SG.dent_crease(x, z, 0.022).astype(np.float32)
    ridge = SG.dent_crease(x, z, 0.0028, sign=1).astype(np.float32)
    valley = np.clip(pt.blur(SG.dent_crease(x, z, 0.0035, sign=-1).astype(np.float32), 0.7), 0, 1)
    notch = np.clip(-SG.crumple_disp(x, z) / 0.020, 0, 1).astype(np.float32)
    nzone = (np.exp(-((x - SG.NOTCH_X) / 0.13) ** 2) * pt.smoothstep(lipz - 0.24, lipz - 0.03, z)).astype(np.float32)
    band = pt.smoothstep(lipz - 0.10, lipz + 0.03, z)
    buck = np.exp(-((x - SG.NOTCH_X) / 0.10) ** 2) * pt.smoothstep(lipz - 0.16, lipz, z)
    corner = pt.smoothstep(0.50, 0.80, np.abs(x)) * pt.smoothstep(lipz - 0.15, lipz + 0.05, z)
    lipband = np.clip(band * (0.55 + 0.45 * ctx.fbm(9.0, 3, (5, 5, 5))) + buck * 0.6 + corner * 0.4, 0, 1)
    hem = pt.smoothstep(0.765, 0.80, np.abs(x)) * (1 - pt.smoothstep(lipz, lipz + 0.06, z))
    rear = pt.smoothstep(-0.12, -0.28, z)

    # base paint + a few chalky patches of oxidised clear coat
    t = np.clip(0.5 + 0.6 * n1 + 0.25 * n2, 0, 1)[..., None]
    alb = HOOD_BASE_A * (1 - t) + HOOD_BASE_B * t
    ox = pt.smoothstep(0.12, 0.75, 0.45 * n1 + 0.55 * n2 + 0.2 * n3 + 0.15 * n5)
    clean = pt.smoothstep(0.25, -0.15, 0.6 * n1 + 0.5 * n2 + 0.15 * n3) * (1 - ox)
    alb = pt.mix(alb, HOOD_CHALK, (ox * 0.20)[..., None])
    alb = alb * (1 - 0.25 * clean[..., None])

    # surviving clear coat: hard but ragged-edged islands covering most of the panel (it flakes
    # off in pieces, it does not fade out); where it is gone the paint is dull and a little chalky
    cn = 0.5 + 0.5 * warped(ctx, 9.0, 3, (2.0, 7.0, 3.0), warp=0.55)
    coat = pt.smoothstep(0.44, 0.49, cn + 0.07 * n3 + 0.05 * n4 + 0.10 * clean - 0.12 * ox)
    alb = pt.mix(alb, HOOD_CHALK, (0.10 * (1 - coat))[..., None])
    # old wipe marks: faint bent arcs across the hood, only in a few patches
    Pw = P + 0.035 * np.stack([n1, n2, n2], -1)
    wipe = ctx.noise.fbm3(Pw * np.array([3.0, 3.0, 42.0], np.float32), 1.0, 2, offset=(4.0, 1.0, 7.0))
    wmask = pt.smoothstep(0.05, 0.45, n2 + 0.4 * n1)
    wipe = 0.5 + (pt.smoothstep(-0.30, 0.45, wipe + 0.3 * n2) - 0.5) * wmask

    # rust: crusted patches (lip, hem, creases, panel edges); sparse blotches and flakes elsewhere
    rn = warped(ctx, 11.0, 4, (8.0, 2.0, 5.0), warp=0.6)
    r = (0.42 * rn + 0.22 * n2 + 0.10 * n3 + 0.9 * edge ** 1.5 + (0.55 * crease + 0.15 * halo_c) * nzone
         + 0.55 * lipband + 0.5 * hem + 0.35 * rear + 0.20 * notch)
    rust = pt.smoothstep(0.66, 0.80, r)
    halo = pt.smoothstep(0.50, 0.66, r) * (1 - rust)
    warpP = P + 0.010 * np.stack([n3, n4, n3], -1)
    fb, idb = pt.worley3_id(warpP, 24.0, seed=8)
    dens = np.clip(0.08 + 0.30 * pt.smoothstep(-0.1, 0.55, n2 + 0.25 * n3) + 0.45 * pt.smoothstep(0.35, 0.66, r)
                   - 0.15 * clean, 0, 0.9)
    rad = 0.16 + 0.22 * (0.5 + 0.5 * n4)
    blot = (idb < dens) * pt.smoothstep(rad, rad * 0.62, fb)
    ring = (idb < dens) * pt.smoothstep(rad * 1.65, rad * 1.05, fb) * (1 - blot)
    freck = np.clip(blot + 0.45 * frust * pt.smoothstep(0.45, 0.72, r), 0, 1) * (1 - rust)
    # paint flakes: warped single cells, down to primer (rim) and rusty metal (core)
    fc, idc = pt.worley3_id(P + 0.02 * np.stack([n2, n3, n2], -1), 13.0, seed=12)
    chip_d = np.clip(0.03 + 0.5 * pt.smoothstep(0.25, 0.75, n2 + 0.5 * edge + 0.5 * lipband + 0.25 * halo_c), 0, 0.7)
    chip_r = 0.20 + 0.16 * (0.5 + 0.5 * n4)
    chip = (idc < chip_d) * pt.smoothstep(chip_r, chip_r * 0.78, fc + 0.06 * n4) * (1 - rust)
    chip_core = (idc < chip_d * 0.6) * pt.smoothstep(chip_r * 0.72, chip_r * 0.5, fc + 0.06 * n4) * chip

    rt = pt.triplanar(rust_tex(), P, N, 1.0 / 0.9)
    rl = pt.luminance(rt)[..., None]
    rust_col = pt.mix(RUST_LO, RUST_HI, np.clip(rl * 3.0 - 0.15 + 0.35 * n4[..., None], 0, 1))
    rust_col = rust_col * (0.8 + 0.2 * np.clip(rt / np.maximum(rl, 1e-4), 0.6, 1.6))
    deep = pt.smoothstep(0.86, 1.12, r)[..., None]
    rust_col = pt.mix(rust_col, RUST_LO * 0.55, deep * 0.6)
    frk_col = pt.mix(RUST_LO * 1.1, RUST_HI * 0.80, pt.smoothstep(-0.2, 0.5, n5)[..., None])
    alb = pt.mix(alb, alb * 0.6, (halo * 0.45 + ring * 0.40)[..., None])
    alb = pt.mix(alb, frk_col, (freck * 0.9)[..., None])
    alb = pt.mix(alb, PRIMER * 0.8, (chip * 0.7)[..., None])
    alb = pt.mix(alb, rust_col * 0.9, chip_core[..., None])
    alb = pt.mix(alb, rust_col, rust[..., None])

    # scratches: a few long wipes front-back, short random ones; dark grooves that hold dirt
    sc = np.maximum(scratches(ctx, m, 4, 170, 1.0, 14, dir_bias=math.pi / 2, curve=0.10),
                    scratches(ctx, m, 130, 26, 0.9, 15) * 0.6)
    sc = np.maximum(sc, scratches(ctx, m & (np.abs(z - 0.32) < 0.2) & (np.abs(x) < 0.55), 15, 40, 1.1, 16) * 0.9)
    sc = sc * (1 - rust * 0.8)
    alb = alb * (1 - 0.45 * sc[..., None])

    # dust: only toward the cowl, in the hem and a little in the notch
    grit = pt.smoothstep(0.30, 0.70, 0.5 + 0.45 * n5 + 0.35 * n4 + 0.25 * hp)
    dust = up * np.clip(0.02 + 0.22 * pt.smoothstep(0.1, 0.7, n2 - 0.3 * n1) * (1 - coat) + 0.35 * (1 - ctx.ao)
                        + 0.65 * rear + 0.20 * notch, 0, 1) * (1 - 0.8 * clean)
    dust = dust * (0.35 + 0.65 * grit)
    alb = pt.mix(alb, DUST, np.clip(dust * 0.15, 0, 0.5)[..., None])
    hemg = hem * (0.6 + 0.4 * n3)
    alb = pt.mix(alb, GRIME * 0.5, (hemg * 0.7)[..., None])
    alb = pt.mix(alb, GRIME * 0.6, np.clip(valley * 0.35 + notch * 0.25, 0, 0.7)[..., None])
    alb = alb * (0.92 + 0.16 * n4[..., None]) * (1 + 0.45 * hp[..., None])

    # micro relief (metres): orange peel, grain, raised rust crust and blisters, flakes, grooves
    H = (0.00025 * n3 + 0.00005 * n5 + 0.00004 * hp
         + 0.00020 * pt.blur(freck.astype(np.float32), 0.8) + 0.00035 * rust * (0.6 + 0.4 * n5)
         + 0.00010 * ox * n4 - 0.00012 * sc - 0.00020 * chip + 0.00005 * coat).astype(np.float32)
    dif, tilt, fit = relit_diffuse(ctx, m, H, gain=1.0)
    ctx.fit_log = 'hood sun fit: sky %.3f + %.3f*ndl' % fit

    spec_w = np.clip((1 - 0.65 * ox) * (1 - rust) * (1 - 0.6 * dust) * (1 - 0.6 * freck) * (1 - 0.6 * sc)
                     * (1 - 0.8 * chip) * (0.45 + 0.55 * coat), 0, 1.3)
    rough = np.clip(0.18 + 0.5 * ox + 0.4 * dust + 0.25 * (1 - coat), 0, 1)
    F = ctx.fresnel(0.04, 0, 5.0)
    bump = np.clip(1 + 3.0 * tilt / 0.33, 0.2, 2.4)[..., None]
    g_sharp = soft_gloss(ctx.gl[0]) * bump
    g_rough = soft_gloss(ctx.gl[1] if len(ctx.gl) > 1 else ctx.gl[0])
    w_sharp = (F * spec_w * (1 - rough) * 0.55)[..., None]
    w_rough = (F * spec_w * rough * 0.05)[..., None]
    col = ctx.E * (alb * dif + REFL_TINT * (w_sharp * g_sharp + w_rough * g_rough))
    # sheen: on the surviving clear coat, streaked by the wipes, broken by every defect
    sw_c = np.clip((1 - 0.7 * ox) * (1 - rust) * (1 - 0.7 * dust) * (1 - 0.7 * freck) * (1 - 0.5 * sc)
                   * (1 - 0.8 * chip) * (1 - 0.5 * ring) * (0.22 + 0.78 * coat) * (0.85 + 0.3 * wipe)
                   * (1 + 0.5 * clean), 0, 1.4)
    col = col + hood_sheen(ctx, tilt * 0.3, sw_c, rough, strength=0.6)[..., None] * SHEEN_COL
    # the front edge's crest and the crumple's ridges catch a thin golden line
    fwd = np.degrees(np.arctan2(N[..., 2], np.maximum(N[..., 1], 1e-3)))
    crest = np.exp(-((fwd - 21.0) / 4.0) ** 2) * (z > lipz)
    ridge_brk = pt.smoothstep(-0.15, 0.35, ctx.fbm(18.0, 2, (6.0, 1.0, 3.0)))   # the fold line catches light in pieces
    line = np.clip(crest * (0.35 + 0.65 * coat) + ridge * 0.28 * ridge_brk, 0, 1)
    line = line * (1 - rust) * (1 - 0.8 * chip) * (0.6 + 0.4 * pt.smoothstep(-0.4, 0.4, n3))
    col = col + (0.28 * line)[..., None] * SHEEN_COL
    ctx.out[m] = col[m]
    ctx.crease = crease
    ctx.lipband = lipband
    lum = pt.luminance(col)[m & (z > 0.25) & (z < lipz) & (np.abs(x) < 0.4)]
    ctx.fit_log += ' | hood display lum p5/50/95 %.3f %.3f %.3f | clear coat cover %.2f' % (
        tuple(np.percentile(lum, [5, 50, 95])) + (float(coat[m].mean()),))


def paint_body_paint(ctx, kinds=('paint', 'cowl'), cam=0, heavy=1.0, seed=5, spec_k=0.5):
    m = ctx.kind(*kinds)
    if not m.any():
        return
    alb, spec_w, rough, rust, H = rusty_paint(ctx, m, hood=False, heavy=heavy, seed=seed)
    if 'cowl' in kinds:
        cm = ctx.kind('cowl')
        alb[cm] = alb[cm] * 0.5
    dif, tilt, fit = relit_diffuse(ctx, m, H, gain=1.0)
    F = ctx.fresnel(0.04, cam, 5.0)
    spec = (F * spec_w * spec_k * (1 - 0.6 * rough))[..., None]
    gl = soft_gloss(ctx.gl[cam]) * np.clip(1 + 2.0 * tilt / 0.33, 0.3, 2.0)[..., None]
    col = ctx.E * (alb * dif + spec * gl)
    ctx.out[m] = col[m]
    side = m & (np.abs(ctx.N[..., 0]) > 0.7)
    if side.any():
        lum = lambda a: np.median(pt.luminance(a)[side])
        ctx.fit_log = (getattr(ctx, 'fit_log', '') or '') + ' | body sides: alb %.3f dif %.3f E*alb*dif %.3f E*spec*gl %.3f' % (
            lum(alb), lum(dif), lum(ctx.E * alb * dif), lum(ctx.E * spec * gl))


def paint_dark_paint(ctx, cam=0):
    m = ctx.kind('paint_dark')
    if not m.any():
        return
    alb, spec_w, rough, rust, H = rusty_paint(ctx, m, hood=False, heavy=1.35, seed=9)
    alb = alb * 0.65
    F = ctx.fresnel(0.04, cam)
    shade(ctx, m, alb, (F * spec_w * 0.35)[..., None], soft_gloss(ctx.gl[cam]))


def paint_chrome(ctx, cam=0, seed=21):
    m = ctx.kind('chrome', 'emblem')
    if not m.any():
        return
    n2 = ctx.fbm(7.0, 4, (2, 8, 1))
    n4 = ctx.fbm(55.0, 2, (4, 1, 6))
    f1, _ = pt.worley3(ctx.P, 26.0, seed=seed)
    pits = pt.smoothstep(0.30, 0.08, f1) * pt.smoothstep(-0.1, 0.4, n2)
    haze = pt.smoothstep(-0.2, 0.6, n2 + 0.4 * ctx.edge(6))
    rustm = np.clip(pits * 0.9 + pt.smoothstep(0.55, 0.8, n2 + 0.5 * ctx.edge(5)) * 0.8, 0, 1)
    low = pt.smoothstep(0.42, 0.30, ctx.P[..., 1])
    alb = np.zeros(ctx.P.shape, np.float32) + pt.lin('#2a2826')
    alb = pt.mix(alb, pt.lin('#5c5850'), haze[..., None] * 0.6)
    rt = pt.triplanar(rust_tex(), ctx.P, ctx.N, 1.0 / 0.5)
    alb = pt.mix(alb, rt * 1.1, rustm[..., None])
    alb = pt.mix(alb, GRIME, (low * 0.5)[..., None])
    f0 = 0.62 * (1 - 0.55 * haze) * (1 - rustm)
    F = ctx.fresnel(f0, cam, 5.0) * (1 - rustm)
    tint = np.array([1.0, 0.96, 0.90], np.float32)
    spec = F[..., None] * tint * (0.9 + 0.2 * n4[..., None])
    shade(ctx, m, alb, spec, ctx.gl[cam])


def paint_plastic(ctx, kinds, base, top_fade, spec_k=0.4, cam=0, dusty=1.0):
    m = ctx.kind(*kinds)
    if not m.any():
        return
    n2 = ctx.fbm(6.0, 3, (9, 2, 5))
    n4 = ctx.fbm(50.0, 2, (1, 2, 3))
    up = np.clip(ctx.N[..., 1], 0, 1)
    alb = np.zeros(ctx.P.shape, np.float32) + pt.lin(base)
    alb = pt.mix(alb, pt.lin(top_fade), (pt.smoothstep(0.3, 0.9, up) * (0.5 + 0.5 * n2))[..., None] * 0.8)
    dust = pt.smoothstep(0.55, 0.95, up) * (0.4 + 0.4 * n2) * dusty
    alb = pt.mix(alb, DUST, (dust * 0.5)[..., None])
    alb = alb * (0.92 + 0.16 * n4[..., None])
    F = ctx.fresnel(0.04, cam)
    shade(ctx, m, alb, (F * spec_k * (1 - dust))[..., None], ctx.gl[cam])


def paint_radiator(ctx):
    m = ctx.kind('radiator')
    if not m.any():
        return
    fins = 0.5 + 0.5 * np.sin(ctx.P[..., 0] * 2 * math.pi / 0.004)
    rows = 0.5 + 0.5 * np.sin(ctx.P[..., 1] * 2 * math.pi / 0.03)
    alb = np.zeros(ctx.P.shape, np.float32) + pt.lin('#0d0c0b')
    alb = alb * (0.7 + 0.3 * fins[..., None] + 0.2 * rows[..., None])
    shade(ctx, m, alb, 0.0, 0.0)


def paint_lens(ctx, cam=0):
    """Headlight lens (art/04, 06, 07): yellowed, vertically fluted glass over a silvered
    parabolic reflector (dark bulb shield at the centre, a bright ring, dimmer toward the rim),
    three horizontal steps, an off-centre sky glint and a streak on the convex glass, grime
    packed along the bottom and the edges.

    The lens is also the headlight object's emissive map: the runtime raises its
    emissiveIntensity for the car-alarm flash, so the reflector ring is kept warm."""
    m = ctx.kind('lens')
    if not m.any():
        return
    P = ctx.P
    out = np.zeros(P.shape, np.float32)
    a, b = SG.OPEN_HEAD[0], SG.OPEN_HEAD[1]
    nz = ctx.fbm(22.0, 3, (2, 2, 2))
    nf = ctx.fbm(90.0, 2, (5, 1, 3))
    glass = pt.lin('#b0965c')        # aged, yellowed polycarbonate/glass
    hi = pt.lin('#f0ddb0')
    lo = pt.lin('#45392a')
    for sgn in (-1, 1):
        cx = sgn * (a + b) / 2
        cy = (SG.OPEN_HEAD[2] + SG.OPEN_HEAD[3]) / 2
        w, h = (b - a) / 2, (SG.OPEN_HEAD[3] - SG.OPEN_HEAD[2]) / 2
        lx = (P[..., 0] - cx) / w
        ly = (P[..., 1] - cy) / h
        side = (np.sign(P[..., 0]) == sgn) & m
        r = np.sqrt(lx ** 2 + (ly * 1.25) ** 2)
        # reflector seen through the flutes
        ring = np.exp(-((r - 0.42) / 0.20) ** 2)
        shield = pt.smoothstep(0.17, 0.09, r)
        bowl = (0.28 + 0.72 * ring) * (1 - 0.55 * shield) + 0.45 * pt.smoothstep(0.05, 0.0, r)
        bowl = np.clip(bowl * (1 - 0.35 * pt.smoothstep(0.62, 1.0, r)), 0, 1)
        # vertical flutes: each a little cylinder lens with a bright and a dark side
        f = np.mod((lx + 1) * 0.5 * 15.0, 1.0)
        rib_hi = pt.smoothstep(0.55, 0.80, f) * pt.smoothstep(0.98, 0.86, f)
        rib_lo = pt.smoothstep(0.30, 0.02, f)
        g = np.mod((ly + 1) * 0.5 * 3.0, 1.0)
        step = pt.smoothstep(0.05, 0.0, g) + pt.smoothstep(0.95, 1.0, g)
        col = pt.mix(lo, glass, (0.22 + 0.78 * bowl)[..., None])
        col = pt.mix(col, hi, (rib_hi * (0.28 + 0.45 * bowl))[..., None])
        col = col * (1 - 0.45 * rib_lo - 0.55 * np.clip(step, 0, 1))[..., None]
        # sky glint on the convex glass, upper and toward the grille, plus one diagonal streak
        gx, gy = -0.38 * sgn, 0.48
        glint = np.exp(-((lx - gx) / 0.24) ** 2 - ((ly - gy) / 0.15) ** 2)
        d = (lx * sgn * 0.55 + ly * 0.83) - 0.30
        streak = np.exp(-(d / 0.045) ** 2) * (0.6 + 0.4 * pt.smoothstep(-0.3, 0.4, nz)) * pt.smoothstep(1.0, 0.6, r)
        col = col + hi * (0.40 * glint + 0.16 * streak)[..., None]
        # grime: packed along the bottom and the rim, speckled, a few clear streaks from rain
        rim = pt.smoothstep(0.72, 1.0, np.maximum(np.abs(lx), np.abs(ly)))
        dirt = pt.smoothstep(-0.15, -1.0, ly) * 0.75 + rim * 0.55 + 0.25 * np.clip(nz, 0, 1)
        dirt = dirt * (0.75 + 0.5 * pt.smoothstep(-0.2, 0.4, nf))
        rain = pt.smoothstep(0.55, 0.85, np.abs(np.sin(lx * 9.0 + nz * 2.0))) * pt.smoothstep(0.0, -0.9, ly)
        dirt = np.clip(dirt - 0.35 * rain, 0, 1)
        col = pt.mix(col, pt.lin('#3b3226'), (dirt * 0.62)[..., None])
        out[side] = col[side]
    F = ctx.fresnel(0.05, cam)
    lit = 0.55 + 0.45 * np.clip(ctx.dif / look.REF_IRRADIANCE, 0, 2)
    disp = (out * lit * 0.62 + ctx.E * F[..., None] * ctx.gl[cam] * 0.8) * 0.72   # unlit at rest: ~30% dimmer
    ctx.out[m] = disp[m]


def paint_amber(ctx, cam=0):
    m = ctx.kind('amber')
    if not m.any():
        return
    P = ctx.P
    rib = np.abs(np.sin(P[..., 1] * math.pi / 0.012))
    n = ctx.fbm(20.0, 3, (3, 3, 3))
    col = pt.lin('#a1561a') * (0.55 + 0.35 * rib[..., None] + 0.15 * n[..., None])
    dirt = pt.smoothstep(0.66, 0.58, P[..., 1]) * 0.5 + 0.2 * np.clip(n, 0, 1)
    col = pt.mix(col, pt.lin('#3a2a1c'), dirt[..., None])
    lit = 0.4 + 0.6 * np.clip(ctx.dif / look.REF_IRRADIANCE, 0, 2)
    F = ctx.fresnel(0.05, cam)
    disp = col * lit * 0.5 + ctx.E * F[..., None] * ctx.gl[cam]
    ctx.out[m] = disp[m]


def paint_taillight(ctx, cam=0):
    m = ctx.kind('taillight')
    if not m.any():
        return
    P = ctx.P
    rib = np.abs(np.sin(P[..., 0] * math.pi / 0.02))
    col = pt.lin('#6a0d08') * (0.6 + 0.4 * rib[..., None])
    band = (np.abs(P[..., 1] - 0.80) < 0.012)
    col[band] = pt.lin('#2a1a16')
    lit = 0.35 + 0.65 * np.clip(ctx.dif / look.REF_IRRADIANCE, 0, 2)
    F = ctx.fresnel(0.05, cam)
    disp = col * lit * 0.6 + ctx.E * F[..., None] * ctx.gl[cam]
    ctx.out[m] = disp[m]


def paint_plate(ctx, text_img, cam=0):
    """text_img: (h, w) ink mask of the (invented) plate design in plate-local UV."""
    m = ctx.kind('plate')
    if not m.any():
        return
    out = np.zeros(ctx.P.shape, np.float32)
    for p in [p for p in ctx.parts if p.kind == 'plate']:
        mm = (ctx.pidx == p.index) & ctx.valid
        if not mm.any():
            continue
        lo, hi = p.UV.min(0), p.UV.max(0)
        lu = np.clip((ctx.U - lo[0]) / (hi[0] - lo[0]), 0, 1)
        lv = np.clip((ctx.Vv - lo[1]) / (hi[1] - lo[1]), 0, 1)
        t = pt.sample_bilinear(text_img[..., None], lu, lv, wrap=False)[..., 0]
        base = np.zeros(ctx.P.shape, np.float32) + pt.lin('#c9c2a8')
        ink = np.zeros(ctx.P.shape, np.float32) + pt.lin('#2a3442')
        col = pt.mix(base, ink, t[..., None])
        n = ctx.fbm(25.0, 3, (6, 1, 2))
        border = pt.smoothstep(0.38, 0.5, np.maximum(np.abs(lu - 0.5), np.abs(lv - 0.5)))
        rust = pt.smoothstep(0.35, 0.7, n + 0.6 * border)
        col = pt.mix(col, RUST_LO * 1.3, rust[..., None] * 0.8)
        col = pt.mix(col, GRIME, (0.25 + 0.2 * n)[..., None])
        out[mm] = col[mm]
    F = ctx.fresnel(0.04, cam)
    shade(ctx, m, out, (F * 0.3)[..., None], ctx.gl[cam])


def wheel_frames():
    """(centre, axle axis) per wheel, matching sedan_geo.build()."""
    out = []
    for xs, zc, st in ((SG.TRACK, SG.AXLE_F, 9.0), (-SG.TRACK, SG.AXLE_F, 9.0), (SG.TRACK, SG.AXLE_R, 0.0),
                       (-SG.TRACK, SG.AXLE_R, 0.0)):
        sgn = 1 if xs > 0 else -1
        a = math.radians(st)
        axis = np.array([sgn * math.cos(a), 0, -sgn * math.sin(a)], np.float32)
        out.append((np.array([xs, SG.WHEEL_Y, zc], np.float32), axis))
    return out


def _wheel_coords(P, c, axis):
    d = P - c
    w = (d * axis).sum(-1)
    radial = d - w[..., None] * axis
    r = np.linalg.norm(radial, axis=-1)
    side = np.cross(axis, np.array([0, 1, 0], np.float32))
    ang = np.arctan2(radial[..., 1], (radial * side).sum(-1))
    return d, w, r, ang


def paint_tyre(ctx):
    m = ctx.kind('tyre')
    if not m.any():
        return
    P = ctx.P
    out = np.zeros(P.shape, np.float32)
    for (c, axis) in wheel_frames():
        d, w, r, ang = _wheel_coords(P, c, axis)
        sel = m & (np.linalg.norm(d, axis=-1) < 0.36)
        if not sel.any():
            continue
        col = np.zeros(P.shape, np.float32) + pt.lin('#141312')
        side = np.abs(w) > 0.085
        ring = np.abs(r - 0.262) < 0.003
        # raised but unreadable sidewall lettering band (no brand)
        letters = (np.abs(r - 0.243) < 0.010) & (np.sin(ang * 46) > 0.15) & (np.sin(ang * 3.0) > -0.3)
        col[side] = pt.lin('#23211f')
        col[side & ring] = pt.lin('#2e2b28')
        col[side & letters] = pt.lin('#302d2a')
        tread = ~side & (r > 0.296)
        groove = (np.abs(w) < 0.008) | (np.abs(np.abs(w) - 0.045) < 0.005) | (np.sin(ang * 64 + w * 40) > 0.75)
        col[tread & groove] = pt.lin('#070707')
        n = ctx.fbm(14.0, 3, (1, 1, 9))
        dirt = np.clip(pt.smoothstep(0.35, 0.0, P[..., 1]) * 0.7 + 0.3 * np.clip(n, 0, 1), 0, 1)
        col = pt.mix(col, pt.lin('#4a4238'), dirt[..., None] * 0.45)
        out[sel] = col[sel]
    shade(ctx, m, out, 0.0, 0.0)


def paint_steelwheel(ctx, cam=0):
    m = ctx.kind('steelwheel')
    if not m.any():
        return
    P = ctx.P
    alb = np.zeros(P.shape, np.float32)
    spec = np.zeros(P.shape[:2], np.float32)
    for (c, axis) in wheel_frames():
        d, w, r, ang = _wheel_coords(P, c, axis)
        sel = m & (np.linalg.norm(d, axis=-1) < 0.30)
        if not sel.any():
            continue
        n = ctx.fbm(20.0, 3, (5, 5, 1))
        col = np.zeros(P.shape, np.float32) + pt.lin('#26241f')
        rustm = pt.smoothstep(0.1, 0.6, n + 0.5 * (r > 0.165))
        col = pt.mix(col, RUST_LO * 1.4, rustm[..., None] * 0.7)
        slot = (np.abs(r - 0.138) < 0.012) & (np.cos(ang * 6) > 0.55)
        col[slot] = pt.lin('#050505')
        cap = r < 0.105
        capc = pt.mix(np.zeros(P.shape, np.float32) + pt.lin('#3a3936'), RUST_LO, (np.clip(n, 0, 1) * 0.5)[..., None])
        col[cap] = capc[cap]
        sp = np.zeros(P.shape[:2], np.float32)
        sp[cap] = 0.55
        for k in range(5):
            a = k * 2 * math.pi / 5 + 0.3
            lugc = np.hypot(r * np.cos(ang) - 0.07 * math.cos(a), r * np.sin(ang) - 0.07 * math.sin(a))
            col[(lugc < 0.009) & ~cap] = pt.lin('#5a5852')
        alb[sel] = col[sel]
        spec[sel] = sp[sel]
    F = ctx.fresnel(0.04, cam)
    shade(ctx, m, alb, (spec * F + F * 0.15)[..., None], ctx.gl[cam])


def paint_flat(ctx, kinds, hexcol, var=0.15, scale=8.0, dust=0.0):
    m = ctx.kind(*kinds)
    if not m.any():
        return
    n = ctx.fbm(scale, 3, (2, 7, 3))
    alb = (np.zeros(ctx.P.shape, np.float32) + pt.lin(hexcol)) * (1 + var * n[..., None])
    if dust:
        up = np.clip(ctx.N[..., 1], 0, 1)
        alb = pt.mix(alb, DUST, (pt.smoothstep(0.5, 0.95, up) * dust)[..., None])
    shade(ctx, m, alb, 0.0, 0.0)


def paint_mirror(ctx, cam=0):
    m = ctx.kind('mirror')
    if not m.any():
        return
    shade(ctx, m, np.zeros(ctx.P.shape, np.float32) + 0.01, 0.55, ctx.gl[cam])


STICKER_BOX = (-0.56, -0.45, 1.065, 1.125)   # windshield inspection sticker (x0, x1, y0, y1)


GLASS_TINT = np.array([1.0, 0.88, 0.74], np.float32)   # warm golden-hour reflections (red >= blue)


def blur_in(img, mask, sigma):
    """Gaussian blur of img restricted to mask (no bleeding from outside the island)."""
    mk = mask.astype(np.float32)
    num = pt.blur(img * mk[..., None], sigma)
    den = pt.blur(mk, sigma)[..., None]
    return np.where(mk[..., None] > 0, num / np.maximum(den, 1e-4), img).astype(np.float32)


def paint_glass(ctx, cam_wind=0, cam_side=1, sticker=None):
    """Glass RGBA: thin warm reflection over a dark cabin, a little dust, clean wiper arcs.
    Alpha = what the glass hides of the cabin (reflectance + dust), kept low so the warm dark
    interior reads through instead of a milky veil.

    three.js blends in display (sRGB) space, so finish(premul_alpha=True) stores c / alpha."""
    m = ctx.kind('glass')
    P, N = ctx.P, ctx.N
    wind = m & (P[..., 2] > -1.06) & (np.abs(N[..., 2]) > 0.35)
    back = m & (P[..., 2] < -2.0) & (np.abs(N[..., 2]) > 0.35)
    side = m & ~wind & ~back
    out = np.zeros(P.shape, np.float32)
    alpha = np.zeros(P.shape[:2], np.float32)
    n2 = ctx.fbm(5.0, 4, (3, 3, 8))
    n3 = ctx.fbm(18.0, 3, (8, 2, 2))
    for name, sel, ci in (('wind', wind, cam_wind), ('back', back, cam_side), ('side', side, cam_side)):
        if not sel.any():
            continue
        F = ctx.fresnel(0.04, ci, 5.0)
        g = ctx.gl[ci]
        if name == 'wind':
            # the sharp bake mirrored a facade edge as a hard vertical seam: soften the reflection
            g = blur_in(g, sel, 14.0)
        refl = g * ctx.E * F[..., None] * 0.55 * GLASS_TINT
        dust = np.clip(0.30 + 0.35 * n2 + 0.10 * n3 + 0.3 * ctx.edge(14), 0, 1)
        if name == 'wind':
            for px in (-0.30, 0.32):
                dx = P[..., 0] - px
                dz = P[..., 2] + 0.37
                dy = P[..., 1] - 1.04
                rr = np.sqrt(dx * dx + dy * dy + dz * dz)
                swept = pt.smoothstep(0.56, 0.47, rr) * pt.smoothstep(0.07, 0.13, rr) * (dx < 0.05)
                dust = dust * (1 - 0.8 * swept)
        dcol = pt.lin('#6e6457') * (0.35 + 0.65 * np.clip(ctx.dif / look.REF_IRRADIANCE, 0, 1.5))
        col = refl + pt.lin('#141a1e') * 0.01 + dcol * (dust * 0.10)[..., None]
        a = np.clip(0.16 + 0.45 * F + dust * 0.08 + pt.luminance(refl) * 0.25, 0, 0.9)
        out[sel] = col[sel]
        alpha[sel] = a[sel]
    if sticker is not None:
        x0, x1, y0, y1 = STICKER_BOX
        lu = (P[..., 0] - x0) / (x1 - x0)
        lv = (P[..., 1] - y0) / (y1 - y0)
        inside = wind & (lu > 0) & (lu < 1) & (lv > 0) & (lv < 1)
        if inside.any():
            t = pt.sample_bilinear(sticker, np.clip(lu, 0, 1), np.clip(lv, 0, 1), wrap=False)
            lit = 0.35 + 0.65 * np.clip(ctx.dif / look.REF_IRRADIANCE, 0, 1.4)
            out[inside] = (t[..., :3] * lit * 0.75)[inside]
            alpha[inside] = 0.97
    ctx.out[m] = out[m]
    ctx.alpha[m] = alpha[m]
    if wind.any():
        ctx.fit_log = 'windshield alpha median %.2f, refl lum median %.3f' % (
            float(np.median(alpha[wind])), float(np.median(pt.luminance(out)[wind])))


def finish(ctx, fill=True, premul_alpha=False):
    """Display-linear -> highlight shoulder -> inverse ACES -> sRGB texture (H, W, 3)."""
    disp = pt.soft_clip(np.maximum(ctx.out, 0), knee=0.78, limit=0.97)
    if premul_alpha:
        a = np.maximum(ctx.alpha, 0.05)[..., None]
        s = np.clip(pt.lin_to_srgb(disp) / a, 0, 0.985)
        disp = pt.srgb_to_lin(s)
    tex = pt.display_to_texture(disp, look.ACES_COMP)
    if fill:
        tex = pt.dilate_fill(tex, ctx.valid, iters=24)
        miss = ~ctx.valid
        if miss.any() and ctx.valid.any():
            tex[miss] = tex[ctx.valid].mean(0)
    return tex


def finish_alpha(ctx, fill=True):
    a = ctx.alpha.copy()
    if fill:
        a = pt.dilate_fill(a[..., None], ctx.valid, iters=24)[..., 0]
    return np.clip(a, 0, 1)
