"""Surrounding blocks, towers, water towers, chain-link fence.

bg_near  the two lots beyond the deli (modelled with the facade kit, baked atlas)
bg_far   everything further away: facade 'bays' quads mapped to cells of bg_bays.jpg, vertex-lit
fence    chain-link panels (alpha blended, vertex-lit); posts and rails join the props atlas
Heights on the sunny (+X) side are capped so no block shades the deli, the hood or the street around it."""
import math
import random

from . import spec as S
from .kit import facing_x, facing_z, lbox, lintel, moulding, oface, rect, reveal, sash_window, sill, wall_with_openings
from .mesh import MB, unit
from .util import LAYOUT, tex

R = random.Random(2026)
SUN = unit(tuple(-c for c in LAYOUT["lights"]["envSunDir"]))
XL = LAYOUT["sidewalkLeft"]["xMin"]          # -3.6 left building line
XR = LAYOUT["sidewalkRight"]["xMax"]         # 10.5 right building line


def texture_for(name):
    return {"bg_far": tex("bg_bays.jpg"), "fence": tex("fence.png")}[name]


def glow_texture():
    return tex("street_glow.png")


# ---------------------------------------------------------------- sun-safety height cap

def _key_points():
    pts = []
    for y in (0.3, 1.5, 3.0, 5.0, 8.0, 11.0, 14.0):
        for k in range(16):
            pts.append((XL + 0.05, y, S.Z0 + (S.Z1 - S.Z0) * k / 15))
    # the left sidewalk + the half of the street the gameplay cameras look across
    for i in range(10):
        for k in range(14):
            pts.append((XL + 0.1 + (3.0 - XL) * i / 9, 0.0, 6.0 - 22.0 * k / 13))
    for x in (-0.9, 0.0, 0.9):
        for y in (1.0, 1.5):
            for z in (-3.0, -1.5, 0.0, 1.4):
                pts.append((x, y, z))
    return pts


KEY = _key_points()


def height_cap(x0, x1, z0, z1):
    """Max building height (m) on footprint [x0,x1]x[z0,z1] that keeps every key point in sun."""
    za, zb = min(z0, z1), max(z0, z1)
    cap = 1e9
    sx, sy, sz = SUN
    for (px, py, pz) in KEY:
        tmin, tmax = 0.0, 1e9
        ok = True
        for (p, d, lo, hi) in ((px, sx, x0, x1), (pz, sz, za, zb)):
            if abs(d) < 1e-9:
                if p < lo or p > hi:
                    ok = False
                continue
            t0, t1 = (lo - p) / d, (hi - p) / d
            if t0 > t1:
                t0, t1 = t1, t0
            tmin, tmax = max(tmin, t0), min(tmax, t1)
        if ok and tmax > tmin:
            cap = min(cap, py + sy * tmin)
    return cap


# ---------------------------------------------------------------- bay atlas mapping

CELLS = {"red": [0, 1], "tan": [2, 3], "brown": [4, 5], "tower": [6, 7], "shutter": [8, 10], "shop": [9, 11],
         "cornice_red": [12], "cornice_tan": [13], "ghost": [14], "water": [15], "blank_red": [14], "blank": [14]}
EPS = 2.0 / 1024


def cell_uv(idx, fu0=0.0, fu1=1.0, fv0=0.0, fv1=1.0):
    cx, cy = idx % 4, idx // 4
    u0, u1 = cx / 4 + EPS, (cx + 1) / 4 - EPS
    v1, v0 = 1 - cy / 4 - EPS, 1 - (cy + 1) / 4 + EPS
    U = lambda f: u0 + (u1 - u0) * f
    V = lambda f: v0 + (v1 - v0) * f
    return [(U(fu0), V(fv0)), (U(fu1), V(fv0)), (U(fu1), V(fv1)), (U(fu0), V(fv1))]


def blank_wall(mb, xa, xb, ya, yb, z, tw=3.0, th=0.42):
    """Party wall in the plane z (faces +Z), tiled with the plain-brick strip at the bottom of the ghost-sign cell
    (so the bricks keep their scale instead of one stretched cell)."""
    nx = max(1, int(round(abs(xb - xa) / tw)))
    ny = max(1, int(round((yb - ya) / th)))
    for i in range(nx):
        for j in range(ny):
            x0, x1 = xa + (xb - xa) * i / nx, xa + (xb - xa) * (i + 1) / nx
            y0, y1 = ya + (yb - ya) * j / ny, ya + (yb - ya) * (j + 1) / ny
            oface(mb, [(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)], (0, 0, 1), "bays",
                  uv={"tile": cell_uv(CELLS["ghost"][0], 0.0, 1.0, 0.0, 0.14)})


def bay_quad(mb, F, u0, u1, v0, v1, d, cell, glow=None, lit=False):
    rect_pts = [F.P(u0, v0, d), F.P(u1, v0, d), F.P(u1, v1, d), F.P(u0, v1, d)]
    oface(mb, rect_pts, F.n, "bays", uv={"tile": cell_uv(cell)})
    if lit and glow is not None:
        # window opening of the cell is ~ x 78..178, y 54..200 of 256 (top-down)
        w = u1 - u0
        h = v1 - v0
        wu0, wu1 = u0 + w * 78 / 256, u0 + w * 178 / 256
        wv1, wv0 = v1 - h * 54 / 256, v1 - h * 200 / 256
        k = R.randint(0, 3)
        gu0, gu1 = (512 + k * 128 + 4) / 1024, (512 + (k + 1) * 128 - 4) / 1024
        gv1, gv0 = 1 - 4 / 512, 1 - 188 / 512
        oface(glow, [F.P(wu0, wv0, d + 0.02), F.P(wu1, wv0, d + 0.02), F.P(wu1, wv1, d + 0.02), F.P(wu0, wv1, d + 0.02)],
              F.n, "glow_card", uv={"tile": [(gu0, gv0), (gu1, gv0), (gu1, gv1), (gu0, gv1)]})


# shop signs in bg_bays.jpg (tex/make_textures.py SHOP_SIGNS): (cell, top row, bottom row) of the sign band, px
SIGN_SLOTS = [(9, 18, 64), (11, 18, 64), (8, 18, 64), (10, 18, 64), (12, 164, 208), (12, 212, 254), (13, 164, 208),
              (13, 212, 254)]
_last = {"sign": -1, "cell": -1}


def _pick(options, key):
    """Random choice that never repeats the previous pick (adjacent shopfronts / signs)."""
    opts = [o for o in options if o != _last[key]] or list(options)
    c = R.choice(opts)
    _last[key] = c
    return c


def sign_quad(mb, F, a, b, gf_h, slot):
    """Sign overlay 3 cm proud of a ground-floor bay, covering the cell's own sign band with one of 8 signs."""
    cell, r0, r1 = SIGN_SLOTS[slot]
    w = b - a
    ua, ub = a + w * 6 / 256, a + w * 250 / 256
    va, vb = gf_h * (256 - 66) / 256, gf_h * (256 - 16) / 256
    uv = cell_uv(cell, 8 / 256, 248 / 256, (256 - r1) / 256, (256 - r0) / 256)
    oface(mb, [F.P(ua, va, 0.03), F.P(ub, va, 0.03), F.P(ub, vb, 0.03), F.P(ua, vb, 0.03)], F.n, "bays",
          uv={"tile": uv})
    # sign edges (top / bottom returns) so it reads as a board, not a decal
    oface(mb, [F.P(ua, vb, 0.0), F.P(ub, vb, 0.0), F.P(ub, vb, 0.03), F.P(ua, vb, 0.03)], F.u, "bays",
          uv={"tile": cell_uv(cell, 8 / 256, 248 / 256, (256 - r0 - 2) / 256, (256 - r0) / 256)})


def facade_bays(mb, glow, F, u0, u1, floors, style, gf_kind="shutter", gf_h=3.6, fh=3.0, lit_p=0.12, cornice=True):
    n = max(1, int(round((u1 - u0) / 3.0)))
    w = (u1 - u0) / n
    v = 0.0
    for i in range(n):
        a, b = u0 + w * i, u0 + w * (i + 1)
        kind = gf_kind if R.random() < 0.7 else ("shop" if gf_kind == "shutter" else "shutter")
        bay_quad(mb, F, a, b, 0.0, gf_h, 0.0, _pick(CELLS[kind], "cell"))
        sign_quad(mb, F, a, b, gf_h, _pick(range(len(SIGN_SLOTS)), "sign"))
    v = gf_h
    for f in range(floors - 1):
        for i in range(n):
            a, b = u0 + w * i, u0 + w * (i + 1)
            lit = R.random() < lit_p
            bay_quad(mb, F, a, b, v, v + fh, 0.0, R.choice(CELLS[style]), glow=glow, lit=lit)
        v += fh
    if cornice:
        ck = CELLS["cornice_tan" if style == "tan" else "cornice_red"][0]
        # cornice band: front face + soffit, slightly proud
        top = v + 1.0
        # one 3 m segment per cell width (a single quad spanning the facade ran its UVs into the next cells)
        ns = max(1, int(round((u1 - u0 + 0.2) / 3.0)))
        for k in range(ns):
            ca = u0 - 0.1 + (u1 - u0 + 0.2) * k / ns
            cb = u0 - 0.1 + (u1 - u0 + 0.2) * (k + 1) / ns
            oface(mb, [F.P(ca, v, 0.35), F.P(cb, v, 0.35), F.P(cb, top, 0.35), F.P(ca, top, 0.35)],
                  F.n, "bays", uv={"tile": cell_uv(ck, 0, 1, 0.45, 1.0)})
            oface(mb, [F.P(ca, v, 0.0), F.P(cb, v, 0.0), F.P(cb, v, 0.35), F.P(ca, v, 0.35)],
                  tuple(-c for c in F.u), "bays", uv={"tile": cell_uv(ck, 0, 1, 0.38, 0.45)})
        v = top
    return v


def side_wall(mb, F, u0, u1, v0, v1, cell="blank"):
    n = max(1, int(round((u1 - u0) / 3.0)))
    m = max(1, int(round((v1 - v0) / 3.0)))
    for i in range(n):
        for j in range(m):
            a, b = u0 + (u1 - u0) * i / n, u0 + (u1 - u0) * (i + 1) / n
            c, d = v0 + (v1 - v0) * j / m, v0 + (v1 - v0) * (j + 1) / m
            oface(mb, [F.P(a, c), F.P(b, c), F.P(b, d), F.P(a, d)], F.n, "bays",
                  uv={"tile": cell_uv(CELLS[cell][0])})


def water_tower(mb, x, y, z, r=1.6, h=3.2):
    """Wooden tank on steel legs with a conical roof."""
    n = 10
    ring0 = [(x + r * math.cos(2 * math.pi * i / n), y + 2.0, z + r * math.sin(2 * math.pi * i / n)) for i in range(n)]
    ring1 = [(p[0], p[1] + h, p[2]) for p in ring0]
    wc = CELLS["water"][0]
    for i in range(n):
        j = (i + 1) % n
        cu = cell_uv(wc, i / n, (i + 1) / n, 0.0, 1.0)
        oface(mb, [ring0[i], ring0[j], ring1[j], ring1[i]],
              (math.cos(2 * math.pi * (i + 0.5) / n), 0, math.sin(2 * math.pi * (i + 0.5) / n)), "bays", uv={"tile": cu})
    apex = (x, y + 2.0 + h + 1.3, z)
    for i in range(n):
        j = (i + 1) % n
        cu = cell_uv(wc, 0.1, 0.2, 0.05, 0.1)
        oface(mb, [ring1[i], ring1[j], apex], (math.cos(2 * math.pi * (i + 0.5) / n), 0.7,
                                               math.sin(2 * math.pi * (i + 0.5) / n)), "bays", uv={"tile": cu[:3]})
    for k in range(4):
        a = 2 * math.pi * (k + 0.5) / 4
        lx, lz = x + r * 0.8 * math.cos(a), z + r * 0.8 * math.sin(a)
        mb.box((lx - 0.08, y, lz - 0.08), (lx + 0.08, y + 2.0, lz + 0.08), "bays", skip=("-y", "+y"))
    return mb


# ---------------------------------------------------------------- near lots (full kit, baked atlas)

def near_lot(mb, z_hi, z_lo, floors, brick, frame, seed, sign=None):
    F = facing_x(XL, +1)
    r = random.Random(seed)
    u0, u1 = -z_hi, -z_lo
    gf = 3.9
    uf = 3.0
    top = gf + uf * (floors - 1)
    n = max(2, int(round((u1 - u0) / 1.9)))
    wins = []
    ops = []
    for k in range(floors - 1):
        vf = gf + uf * k
        for i in range(n):
            uc = u0 + (u1 - u0) * (i + 0.5) / n
            va, vb = vf + 0.85, vf + 0.85 + 1.55
            ops.append((uc - 0.45, uc + 0.45, va, vb))
            wins.append((k, i, uc, va, vb))
    # storefront opening on the ground floor
    sf = (u0 + 0.5, u1 - 0.5, 0.0, 3.1)
    wall_with_openings(mb, F, u0, u1, -0.05, top, ops + [sf], brick, dens=0.8)
    for (k, i, uc, va, vb) in wins:
        reveal(mb, F, uc - 0.45, uc + 0.45, va, vb, 0.18, brick, sill_mat="stone")
        sash_window(mb, F, uc, va, 0.9, vb - va, 0.12, frame, "glass", attr=r.randint(0, 9), dens=0.8)
        sill(mb, F, uc, va, 1.05, "stone", dens=0.6)
        lintel(mb, F, uc, vb, 1.1, "stone", hgt=0.22, dens=0.6)
    # roll-down shutter (half up) + sign band in the storefront
    reveal(mb, F, sf[0], sf[1], 0.0, sf[3], 0.25, "store_metal")
    lbox(mb, F, sf[0], sf[1], 1.7, sf[3], -0.25, -0.2, "shutter", skip=("back",), dens=0.9)
    lbox(mb, F, sf[0], sf[1], 0.15, 1.7, -0.6, -0.55, "int_dark", skip=("back",), dens=0.3)
    lbox(mb, F, sf[0] - 0.1, sf[1] + 0.1, sf[3], sf[3] + 0.7, -0.02, 0.12, "sign_band", skip=("back",), dens=0.9)
    if sign:
        a, b, c, e = sf[0] - 0.1, sf[1] + 0.1, sf[3], sf[3] + 0.7
        rect(mb, F, a, b, c, e, 0.124, sign, dens=1.6,
             uvfn=lambda u, v: ((u - a) / (b - a), (v - c) / (e - c)))
    # cornice
    moulding(mb, F, u0 - 0.05, u1 + 0.05, top, [(0.0, 0.0), (0.1, 0.0), (0.14, 0.05), (0.45, 0.1), (0.5, 0.3),
                                               (0.5, 0.42), (0.0, 0.42)], "cornice_metal", dens=0.6)
    lbox(mb, F, u0, u1, top + 0.42, top + 0.7, -0.3, 0.0, "stone", skip=("back",), dens=0.3)
    return top + 0.7


# ---------------------------------------------------------------- fence

def fence():
    fz = LAYOUT["fence"]
    x = fz["x"]
    z0, z1 = fz["zFrom"], fz["zTo"]
    h = fz["height"]
    panel = MB("fence")
    posts = MB("fence_posts")
    tile = 1.1
    n = int(math.ceil((z0 - z1) / 3.0))
    for i in range(n):
        za = z0 - (z0 - z1) * i / n
        zb = z0 - (z0 - z1) * (i + 1) / n
        # mesh panel, subdivided for vertex light (0.5 m cells)
        nz_, ny_ = max(1, int((za - zb) / 0.5)), max(1, int(h / 0.5))
        for a in range(nz_):
            for b in range(ny_):
                zA = za - (za - zb) * a / nz_
                zB = za - (za - zb) * (a + 1) / nz_
                yA = 0.06 + (h - 0.1) * b / ny_
                yB = 0.06 + (h - 0.1) * (b + 1) / ny_
                pts = [(x, yA, zA), (x, yA, zB), (x, yB, zB), (x, yB, zA)]
                uv = [((-q[2]) / tile, q[1] / tile) for q in pts]
                panel.face(pts, "fence_mesh", uv={"tile": uv}, share=True)
        # post
        posts.cyl((x, 0.0, za), (x, h + 0.05, za), 0.045, "galv", n=6, caps=True, smooth=True, dens=0.8)
    posts.cyl((x, 0.0, z1), (x, h + 0.05, z1), 0.045, "galv", n=6, caps=True, smooth=True, dens=0.8)
    posts.cyl((x, h - 0.02, z0), (x, h - 0.02, z1), 0.022, "galv", n=6, caps=False, smooth=True, dens=0.6)
    posts.cyl((x, 0.08, z0), (x, 0.08, z1), 0.016, "galv", n=6, caps=False, smooth=True, dens=0.4)
    # concrete jersey barrier along the base where the fence meets the street
    return panel, posts


# ---------------------------------------------------------------- build

def build():
    near = MB("bg_near")
    far = MB("bg_far")
    far_r = MB("bg_far_r")
    glow = MB("glow_bg")
    # near lots beyond the deli: (z_hi, z_lo, floors, brick, frame)
    tops = {}
    tops[(S.Z1, -18.6)] = near_lot(near, S.Z1, -18.6, 5, "brick_tan", "frame_green", 1, sign="sign_laundro")
    tops[(-18.6, -26.0)] = near_lot(near, -18.6, -26.0, 4, "brick_brown", "frame_white", 2, sign="sign_99")
    # exposed party wall of the taller near lot above the deli roof (faces +Z, toward the cameras)
    Fz = facing_z(S.Z1, +1)
    t0 = tops[(S.Z1, -18.6)]
    if t0 > S.ROOF + 0.75:
        oface(near, [Fz.P(XL - 12.0, S.ROOF + 0.7), Fz.P(XL, S.ROOF + 0.7), Fz.P(XL, t0), Fz.P(XL - 12.0, t0)],
              (0, 0, 1), "brick_dark", dens=0.3)
    # left row further down (bays)
    F = facing_x(XL, +1)
    left = [(-26.0, -33.5, 6, "red"), (-33.5, -41.0, 4, "tan"), (-41.0, -50.0, 5, "brown"), (-50.0, -61.0, 6, "red"),
            (-61.0, -72.0, 4, "tan"), (-72.0, -84.0, 5, "brown")]
    prev_top = tops[(-18.6, -26.0)]
    for (za, zb, fl, st) in left:
        top = facade_bays(far, glow, F, -za, -zb, fl, st, gf_kind=R.choice(["shutter", "shop"]))
        # side wall toward the camera if taller than the previous lot
        if top > prev_top + 0.5:
            if R.random() < 0.4:
                oface(far, [(XL - 10.0, prev_top, za), (XL, prev_top, za), (XL, top, za), (XL - 10.0, top, za)],
                      (0, 0, 1), "bays", uv={"tile": cell_uv(CELLS["ghost"][0])})
            else:
                blank_wall(far, XL - 10.0, XL, prev_top, top, za)
        prev_top = top
    # near-camera lot (behind the deli corner)
    facade_bays(far, glow, F, -14.0, -S.Z0, 4, "tan", gf_kind="shop")
    # right row (faces -X) and towers: own mesh, baked without casting shadows (they would put the street, the
    # hood and the deli in shade under this low sun), so they keep their full heights
    Fr = facing_x(XR, -1)
    right = [(14.0, 6.0, 4, "brown"), (6.0, -2.0, 3, "red"), (-2.0, -12.0, 4, "tan"), (-12.0, -20.0, 3, "red"),
             (-20.0, -28.0, 4, "brown"), (-28.0, -38.0, 5, "tan"), (-38.0, -47.0, 4, "red"), (-47.0, -58.0, 6, "brown"),
             (-58.0, -70.0, 5, "red"), (-70.0, -84.0, 6, "tan")]
    caps = []
    prev_top = 0.0
    for (za, zb, fl, st) in right:
        cap = height_cap(XR, XR + 14.0, zb, za)
        h_des = 3.6 + 3.0 * (fl - 1) + 1.0
        caps.append((za, zb, round(cap, 2), fl))
        u0, u1 = zb, za        # facing -X: u runs toward +Z
        top = facade_bays(far_r, glow, Fr, u0, u1, fl, st, gf_kind=R.choice(["shutter", "shop"]), lit_p=0.22,
                          cornice=True)
        if top > prev_top + 0.5 and prev_top > 0:
            blank_wall(far_r, XR, XR + 10.0, prev_top, top, za)
        prev_top = top
    # towers (hazy silhouettes) with water towers
    towers = [(-28.0, -16.0, -38.0, -50.0, 15), (15.0, 27.0, -50.0, -62.0, 16), (-24.0, -13.0, -62.0, -74.0, 13)]
    for (x0, x1, za, zb, fl) in towers:
        H = 3.2 * fl
        # +Z face
        Fz = facing_z(za, +1)
        n = max(1, int(round((x1 - x0) / 3.0)))
        for i in range(n):
            for f in range(fl):
                a, b = x0 + (x1 - x0) * i / n, x0 + (x1 - x0) * (i + 1) / n
                bay_quad(far_r, Fz, a, b, f * 3.2, (f + 1) * 3.2, 0.0, R.choice(CELLS["tower"]), glow=glow,
                         lit=R.random() < 0.08)
        # face toward the street
        if x1 < 0:
            Fx = facing_x(x1, +1)
            uu0, uu1 = -za, -zb
        else:
            Fx = facing_x(x0, -1)
            uu0, uu1 = zb, za
        n = max(1, int(round((za - zb) / 3.0)))
        for i in range(n):
            for f in range(fl):
                a, b = uu0 + (uu1 - uu0) * i / n, uu0 + (uu1 - uu0) * (i + 1) / n
                bay_quad(far_r, Fx, a, b, f * 3.2, (f + 1) * 3.2, 0.0, R.choice(CELLS["tower"]), glow=glow,
                         lit=R.random() < 0.08)
        water_tower(far_r, (x0 + x1) / 2 + 1.5, H, (za + zb) / 2 + 1.0)
    # water towers on a few mid-rise roofs
    water_tower(far, XL - 5.0, 3.6 + 3.0 * 5 + 1.0, -30.0, r=1.3, h=2.8)
    water_tower(far, XL - 6.0, 3.6 + 3.0 * 5 + 1.0, -55.0, r=1.4, h=3.0)
    panel, posts = fence()
    return {"bg_near": near, "bg_far": far, "bg_far_r": far_r, "fence": panel, "_fence_posts": posts, "_glow_bg": glow,
            "_caps": caps}
