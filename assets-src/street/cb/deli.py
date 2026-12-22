"""Marlin Deli: 4-storey brick walk-up on the left of the street, facade in plane x = -3.6 facing +X.

Groups returned by build() (each becomes one baked atlas / draw call):
  deli_lo     ground floor: piers, bulkheads, storefront, door vestibule, residential door
  deli_brick  ground-floor brick + graffiti in its own hand-packed 1024 px atlas (266 px/m beside the fight)
  deli_awning the MARLIN DELI awning (canvas, valance, flaps, frame)
  deli_wall   upper brick facade, reveals, string courses, party walls
  deli_trim   sashes + glass, sills, lintels, AC units, cornice, fire escape
  deli_int    shop interior seen through the glass (shelves, fridge, counter, tubes)
  deli_glass  storefront glass sheen (alpha blended overlay, baked reflection)
  glow        emissive cards (OPEN sign)
Facade coordinates: u = -z (runs left->right seen from the street), v = height, d = out of the wall (+X).
"""
import math
import random

from . import spec as S
from .kit import Frame, bracket, facing_x, lbox, lintel, moulding, oface, rect, reveal, sash_window, sill, \
    wall_with_openings
from .mesh import MB

R = random.Random(4127)


def U(z):
    return -z


def build():
    F = facing_x(S.FX, +1)
    lo, awn, wall, trim, intr = MB("deli_lo"), MB("deli_awning"), MB("deli_wall"), MB("deli_trim"), MB("deli_int")
    glass, glow, brick = MB("deli_glass"), MB("glow"), MB("deli_brick")
    global _POSTERS
    _POSTERS = MB("posters")
    _ground_floor(F, lo, glass, glow, brick)
    _awning(F, awn)
    _interior(F, intr)
    _upper(F, wall, trim)
    _cornice(F, trim)
    _fire_escape(F, trim)
    _sides(F, wall)
    return {"deli_lo": lo, "deli_brick": brick, "deli_awning": awn, "deli_wall": wall, "deli_trim": trim,
            "deli_int": intr, "deli_glass": glass, "glow": glow, "posters": _POSTERS}


_POSTERS = None


def _poster_rects():
    """UV rects of the poster atlas (written by tex/make_textures.py poster_atlas)."""
    import json
    import os
    path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "_build", "tex",
                        "posters_atlas.json")
    with open(path) as f:
        return json.load(f)["rects"]


# ---------------------------------------------------------------- ground floor

SF_U0, SF_U1 = U(S.SF_Z0), U(S.SF_Z1)        # -1.5 .. 7.5
DOOR_U = U(S.DOOR_Z)                         # 1.2
DOOR_U0, DOOR_U1 = DOOR_U - S.DOOR_W / 2, DOOR_U + S.DOOR_W / 2
RES_U = U(S.RES_DOOR_Z)                      # 9.15
SF_TOP = 3.42                                # storefront opening head (behind the valance)
BULK = 0.68                                  # bulkhead top
GLASS_D = -0.14                              # display glass plane
VEST_D = -0.75                               # door set back


def _ground_floor(F, mb, glass, glow, brick):
    u0, u1 = U(S.Z0), U(S.Z1)
    res_open = (RES_U - 0.58, RES_U + 0.58, 0.0, 2.95)
    _brick(F, brick)
    # piers flanking the storefront (cast-iron look, painted dark green)
    for uc in (SF_U0, SF_U1):
        lbox(mb, F, uc - 0.2, uc + 0.2, 0.0, SF_TOP + 0.1, -0.05, 0.1, "frame_green", skip=("back",), dens=1.3)
        lbox(mb, F, uc - 0.24, uc + 0.24, 0.0, 0.16, -0.05, 0.14, "stone_dark", skip=("back",), dens=0.8)
    # sign band above the storefront (mostly hidden under the awning)
    lbox(mb, F, SF_U0 - 0.2, SF_U1 + 0.2, SF_TOP, SF_TOP + 0.12, -0.05, 0.08, "frame_green", skip=("back",))
    # belt course at the 2nd-floor line
    moulding(mb, F, u0 - 0.02, u1 + 0.02, S.GF - 0.2, [(0.0, 0.0), (0.06, 0.03), (0.08, 0.16), (0.12, 0.2), (0.0, 0.2)],
             "stone", dens=0.8)
    # storefront: bulkhead, mullions, transom bar
    _storefront(F, mb, glass, glow)
    # residential entrance (far bay)
    _res_door(F, mb, res_open)
    # base course / water table along the brick
    for (a, b) in ((u0, SF_U0 - 0.24), (SF_U1 + 0.24, res_open[0]), (res_open[1], u1)):
        lbox(mb, F, a, b, -0.05, 0.42, -0.02, 0.035, "stone_dark", skip=("back",), dens=0.6)


BRICK_PX = 1024


def brick_layout():
    """Hand-packed islands of the deli_brick atlas (critique 7: inside deli_lo the brick got about 68 px/m and
    overShoulder needs about 330).  name -> (u0, u1, v0, v1, px per m, x0, y0): facade metres -> atlas pixels
    (v up, 8 px gutters).  Zone A, left of the storefront beside the fight, fills the full atlas height (266 px/m);
    the residential bay (C1, C2 and C3 over its door) gets the strip beside it (139 px/m); the band over the
    storefront, seen only in the gap under the valance from low cameras, 3 pieces below that (about 105 px/m).
    The strips hidden behind the base course, the sidewalk and the belt course are packed at 16 px/m."""
    u0, u1 = U(S.Z0), U(S.Z1)
    ra, rb, rt = RES_U - 0.58, RES_U + 0.58, 2.95
    base, belt = 0.42, S.GF - 0.2
    PX, g = float(BRICK_PX), 8.0
    isl = {}
    sA = (PX - 2 * g) / (belt - base)
    isl["A"] = (u0, SF_U0, base, belt, sA, g, g)
    xR = g + (SF_U0 - u0) * sA + g
    sC = (PX - g - xR - g) / ((ra - SF_U1) + (u1 - rb))
    isl["C1"] = (SF_U1, ra, base, belt, sC, xR, g)
    isl["C2"] = (rb, u1, base, belt, sC, xR + (ra - SF_U1) * sC + g, g)
    yC3 = g + (belt - base) * sC + g
    isl["C3"] = (ra, rb, rt, belt, sC, xR, yC3)
    yB = yC3 + (belt - rt) * sC + g
    nB = 3
    wB = (SF_U1 - SF_U0) / nB
    sB = min((PX - g - xR) / wB, (PX - g - yB - (nB - 1) * g) / (nB * (belt - SF_TOP)))
    for k in range(nB):
        isl["B%d" % k] = (SF_U0 + k * wB, SF_U0 + (k + 1) * wB, SF_TOP, belt, sB, xR, yB + k * ((belt - SF_TOP) * sB + g))
    us = sorted({u0, u1, SF_U0, SF_U1, ra, rb} | {SF_U0 + k * wB for k in range(1, nB)})
    vs = sorted({-0.05, 0.0, base, rt, SF_TOP, belt, S.GF})
    openings = [(SF_U0, SF_U1, 0.0, SF_TOP), (ra, rb, 0.0, rt)]
    cells, hidden = [], []
    for i in range(len(us) - 1):
        for j in range(len(vs) - 1):
            a, b, c, e = us[i], us[i + 1], vs[j], vs[j + 1]
            cu, cv = (a + b) / 2, (c + e) / 2
            if any(oa < cu < ob and oc < cv < oe for oa, ob, oc, oe in openings):
                continue
            key = next((k for k, r in isl.items() if r[0] <= cu <= r[1] and r[2] <= cv <= r[3]), None)
            if key is None:
                key = ("H", round(a, 4), round(c, 4))
                hidden.append((key, a, b, c, e))
            cells.append((a, b, c, e, key))
    # hidden strips: shelf-packed beside C3
    sH, gh = 16.0, 4.0
    hx0, hx1, hy1 = xR + (rb - ra) * sC + g, PX - g, yC3 + (belt - rt) * sC
    x, y, row = hx0, yC3, 0.0
    for key, a, b, c, e in sorted(hidden, key=lambda r: -(r[2] - r[1])):
        w, h = (b - a) * sH, (e - c) * sH
        if x + w > hx1:
            x, y, row = hx0, y + row + gh, 0.0
        isl[key] = (a, b, c, e, sH, x, y)
        x += w + gh
        row = max(row, h)
    assert y + row <= hy1, "deli_brick hidden strips overflow"
    return isl, cells


def _brick(F, mb):
    """Ground-floor brick wall (with the storefront and residential door openings) on the deli_brick atlas."""
    isl, cells = brick_layout()
    PX = float(BRICK_PX)

    def uv(r, u, v):
        return ((r[5] + (u - r[0]) * r[4]) / PX, (r[6] + (v - r[2]) * r[4]) / PX)

    for a, b, c, e, key in cells:
        r = isl[key]
        pts = [F.P(a, c), F.P(b, c), F.P(b, e), F.P(a, e)]
        oface(mb, pts, F.n, "brick_deli_tag", uv={"atlas": [uv(r, a, c), uv(r, b, c), uv(r, b, e), uv(r, a, e)]},
              share=True, dens=1.2)


def _storefront(F, mb, glass, glow):
    # opening reveal (jambs + head) from the facade to the glass line
    reveal(mb, F, SF_U0, SF_U1, 0.0, SF_TOP, 0.16, "store_metal", sill_mat="stone_dark")
    segs = [(SF_U0, DOOR_U0), (DOOR_U1, SF_U1)]
    # bulkheads with a raised panel
    for a, b in segs:
        lbox(mb, F, a, b, 0.12, BULK, -0.16, GLASS_D + 0.06, "bulkhead_tag", skip=("back",), dens=1.4)
        n = max(1, int(round((b - a) / 1.1)))
        for k in range(n):
            pa = a + (b - a) * k / n + 0.09
            pb = a + (b - a) * (k + 1) / n - 0.09
            lbox(mb, F, pa, pb, 0.24, BULK - 0.1, GLASS_D + 0.06, GLASS_D + 0.09, "bulkhead_tag", skip=("back",), dens=1.4)
        lbox(mb, F, a, b, BULK, BULK + 0.06, -0.18, GLASS_D + 0.1, "store_metal", skip=("back",))  # sill rail
    # mullions + transom bar
    mull = [SF_U0 + 0.05, -0.45, DOOR_U0, DOOR_U1, 3.7, 5.6, SF_U1 - 0.05]
    for uc in mull:
        lbox(mb, F, uc - 0.045, uc + 0.045, BULK, SF_TOP, -0.2, GLASS_D + 0.05, "store_metal", skip=("back",), dens=1.2)
    for a, b in segs:
        lbox(mb, F, a, b, 2.5, 2.58, -0.2, GLASS_D + 0.05, "store_metal", skip=("back",))
    # door vestibule
    lbox(mb, F, DOOR_U0, DOOR_U1, -0.02, 0.17, VEST_D, 0.02, "tile_floor", skip=("back", "bottom", "left", "right"))
    oface(mb, [F.P(DOOR_U0, 2.5, VEST_D), F.P(DOOR_U1, 2.5, VEST_D), F.P(DOOR_U1, 2.5, GLASS_D), F.P(DOOR_U0, 2.5, GLASS_D)],
          (0, -1, 0), "store_metal")
    for uu, side in ((DOOR_U0, 1), (DOOR_U1, -1)):
        # vestibule side returns: low bulkhead + glass above
        lbox(mb, F, uu - 0.03 if side > 0 else uu, uu if side > 0 else uu + 0.03, 0.12, BULK, VEST_D, GLASS_D,
             "bulkhead_tag")
    for uu in (DOOR_U0, DOOR_U1):
        pts = [F.P(uu, BULK, VEST_D), F.P(uu, BULK, GLASS_D), F.P(uu, 2.5, GLASS_D), F.P(uu, 2.5, VEST_D)]
        oface(glass, pts, F.r if uu == DOOR_U0 else tuple(-c for c in F.r), "glass_store", dens=0.6)
    # the door itself: aluminium frame, glass, push bar, kick plate
    dw0, dw1 = DOOR_U0 + 0.08, DOOR_U1 - 0.08
    dd = VEST_D
    lbox(mb, F, dw0 - 0.06, dw1 + 0.06, 0.17, 2.5, dd - 0.05, dd, "store_metal", skip=("front",), dens=0.5)
    for a, b, c, e in ((dw0 - 0.06, dw0 + 0.06, 0.17, 2.42), (dw1 - 0.06, dw1 + 0.06, 0.17, 2.42),
                       (dw0 - 0.06, dw1 + 0.06, 2.3, 2.5), (dw0 - 0.06, dw1 + 0.06, 0.17, 0.42)):
        lbox(mb, F, a, b, c, e, dd, dd + 0.05, "store_metal", skip=("back",), dens=1.2)
    lbox(mb, F, dw0 + 0.1, dw1 - 0.1, 1.02, 1.07, dd + 0.05, dd + 0.11, "galv", skip=("back",), dens=1.5)  # push bar
    lbox(mb, F, dw0 + 0.06, dw1 - 0.06, 0.42, 2.3, dd - 0.6, dd - 0.58, "int_dark", skip=("back",), dens=0.3)
    rect(glass, F, dw0 + 0.06, dw1 - 0.06, 0.42, 2.3, dd + 0.02, "glass_store", dens=0.6)
    # OPEN sign hanging inside the door glass (glow card) + its dark backing (baked)
    ou0, ou1, ov0, ov1 = DOOR_U - 0.36, DOOR_U + 0.36, 1.5, 1.86
    # OPEN sign lives in the top-left 512x256 of street_glow.png (1024x512)
    rect(glow, F, ou0, ou1, ov0, ov1, dd - 0.02, "glow_card",
         uvfn=lambda u, v: (0.5 * (u - ou0) / (ou1 - ou0), 0.5 + 0.5 * (v - ov0) / (ov1 - ov0)))
    lbox(mb, F, ou0 - 0.02, ou1 + 0.02, ov0 - 0.02, ov1 + 0.02, dd - 0.05, dd - 0.03, "int_dark", skip=("front",))
    # display glass + transom glass (sheen overlay)
    for a, b in segs:
        rect(glass, F, a, b, BULK + 0.06, SF_TOP, GLASS_D, "glass_store", dens=0.6)
    # posters taped inside the display glass (critique 7: 20-30, overlapping, taped, plastered in runs):
    # (name, u left, v bottom, width, tilt deg, layer) -- higher layers sit nearer the glass, over the lower ones
    posters = [("hero", -1.32, 0.86, 0.5, 0.0, 0), ("bec", -0.35, 1.9, 0.56, -1.5, 0), ("missing", -1.28, 1.58, 0.46, 1.0, 0),
               ("icecold", 2.05, 0.82, 0.5, 0.0, 0), ("fight", 2.68, 0.9, 0.5, -1.0, 0), ("coffee", 4.0, 0.85, 0.46, 1.5, 0),
               ("deliver", 4.62, 1.86, 0.56, 0.0, 0), ("help", 5.85, 0.85, 0.48, -2.0, 0), ("atm", 6.5, 1.62, 0.4, 0.0, 0),
               ("fish", 6.9, 0.82, 0.5, 1.0, 0), ("dj", 3.32, 1.62, 0.36, 0.0, 0), ("laundry", 5.02, 0.86, 0.42, -1.0, 1),
               ("noloiter", -0.32, 0.82, 0.42, 0.0, 0),
               # plastered runs and newer flyers over the old ones
               ("fight", 3.12, 0.98, 0.42, 2.5, 1), ("fight", 2.36, 1.6, 0.38, -3.0, 1), ("dj", 3.62, 1.72, 0.34, 4.0, 1),
               ("lostcat", -0.96, 1.02, 0.34, -2.0, 1), ("lostcat", 6.02, 1.56, 0.32, 3.0, 1),
               ("cashonly", 0.08, 1.5, 0.4, -4.0, 1), ("hiring", 4.28, 1.38, 0.3, 2.0, 1),
               ("missing", 7.04, 1.58, 0.36, -2.0, 1), ("icecold", 1.98, 1.56, 0.38, 1.5, 1),
               ("help", 5.22, 1.9, 0.36, 3.0, 2), ("noloiter", 4.9, 0.78, 0.3, -2.5, 2)]
    sizes = {"hero": (512, 720), "bec": (600, 420), "missing": (512, 720), "icecold": (512, 720), "fight": (512, 760),
             "coffee": (512, 600), "deliver": (560, 360), "help": (500, 380), "atm": (420, 300), "fish": (512, 640),
             "dj": (512, 720), "laundry": (512, 680), "noloiter": (460, 300), "lostcat": (300, 400),
             "cashonly": (320, 200), "hiring": (300, 300)}
    rects = _poster_rects()
    rng = random.Random(77)

    def quad(name, uc, vc, w, h, tilt, d, grid=(2, 3), crop=None):
        r0, s0, r1, s1 = rects[name]
        if crop:
            r0, r1 = r0 + (r1 - r0) * crop[0], r0 + (r1 - r0) * crop[1]
        c, sn = math.cos(math.radians(tilt)), math.sin(math.radians(tilt))
        gi, gj = grid

        def P(fu, fv):
            x, y = (fu - 0.5) * w, (fv - 0.5) * h
            return F.P(uc + c * x - sn * y, vc + sn * x + c * y, d)
        for i in range(gi):
            for j in range(gj):
                f0, f1, g0, g1 = i / gi, (i + 1) / gi, j / gj, (j + 1) / gj
                pts = [P(f0, g0), P(f1, g0), P(f1, g1), P(f0, g1)]
                uv = [(r0 + (r1 - r0) * fu, s0 + (s1 - s0) * fv) for fu, fv in ((f0, g0), (f1, g0), (f1, g1), (f0, g1))]
                oface(_POSTERS, pts, F.n, "posters", uv={"tile": uv}, share=True)

    for name, ua, va, w, tilt, layer in posters:
        pw, ph = sizes[name]
        h = w * ph / pw
        d = GLASS_D - 0.025 + 0.003 * layer
        uc, vc = ua + w / 2, va + h / 2
        quad(name, uc, vc, w, h, tilt, d)
        # masking tape on the top corners (and sometimes the bottom ones), a hair nearer the glass
        corners = [(-1, 1), (1, 1)] + ([(-1, -1), (1, -1)] if rng.random() < 0.4 else [])
        for sx, sy in corners:
            t = math.radians(tilt)
            x, y = sx * (w / 2 - 0.01), sy * (h / 2 - 0.01)
            tu = uc + math.cos(t) * x - math.sin(t) * y
            tv = vc + math.sin(t) * x + math.cos(t) * y
            ang = tilt + sx * sy * 45.0 + rng.uniform(-10, 10)
            quad("tape", tu, tv, 0.075, 0.025, ang, d + 0.0015, grid=(1, 1), crop=(rng.uniform(0, 0.3), rng.uniform(0.7, 1.0)))
    # back faces of the posters (seen from inside: plain paper) are skipped; interior never looks out


def _res_door(F, mb, op):
    a, b, c, e = op
    reveal(mb, F, a, b, 0.0, e, 0.32, "stone", sill_mat="stone")
    # steps
    lbox(mb, F, a - 0.1, b + 0.1, -0.05, 0.15, -0.32, 0.28, "stone", skip=("back",), dens=0.8)
    lbox(mb, F, a, b, 0.15, 0.3, -0.32, 0.0, "stone", skip=("back",), dens=0.8)
    # door + transom
    lbox(mb, F, a, b, 0.3, 2.42, -0.36, -0.3, "door_green", skip=("back",), dens=1.2)
    for k in range(2):
        for j in range(3):
            pa, pb = a + 0.12 + k * (b - a - 0.24) / 2, a + 0.12 + (k + 1) * (b - a - 0.24) / 2 - 0.06
            pc, pd = 0.45 + j * 0.62, 0.45 + (j + 1) * 0.62 - 0.08
            lbox(mb, F, pa, pb, pc, pd, -0.3, -0.27, "door_green", skip=("back",), dens=1.2)
    lbox(mb, F, a, b, 2.42, 2.5, -0.36, -0.26, "frame_white", skip=("back",))
    rect(mb, F, a + 0.05, b - 0.05, 2.5, e - 0.05, -0.34, "glass", attr=3)
    lbox(mb, F, b - 0.2, b - 0.1, 1.0, 1.15, -0.3, -0.24, "galv", skip=("back",), dens=2.0)  # knob plate
    # intercom panel + house number plate on the jamb wall
    lbox(mb, F, b + 0.12, b + 0.3, 1.25, 1.6, 0.0, 0.03, "galv", skip=("back",), dens=2.0)
    # lintel over the door
    lintel(mb, F, (a + b) / 2, e, b - a + 0.3, "stone", hgt=0.3, keystone=True, dens=0.9)


# ---------------------------------------------------------------- awning

def _awning_profile(t):
    """t in [0,1] along the slope from the wall (0) to the front edge (1) -> (d, v)."""
    return (S.AW_DEPTH * t, S.AW_TOP + (S.AW_Y + S.AW_VAL - S.AW_TOP) * t)


def _awning(F, mb):
    ua, ub = U(S.AW_Z0), U(S.AW_Z1)        # -1.2 .. 7.2
    L = ub - ua
    prof = S.AW_PROFILE
    slope = S.AW_SLOPE_LEN
    nu = 28
    nt = 6
    ribs = 7

    def sag(u, t):
        # canvas sags between ribs and toward the front bar, wrinkles near the wall
        k = (u - ua) / L * ribs
        between = math.sin(math.pi * (k - math.floor(k))) ** 2
        return -0.035 * between * math.sin(math.pi * t) - 0.012 * math.sin(u * 7.3 + t * 3) * t * (1 - t)

    def P(u, t, off=0.0):
        d, v = _awning_profile(t)
        s = sag(u, t) + off
        # displace along the slope normal (outward/up), approx (+1.156, +1)/|.| in (d,v)
        nd, nv = 0.756, 0.655
        return F.P(u, v + nv * s, d + nd * s)

    def UV(u, t):
        # v_tex: 0 valance bottom, AW_VAL/prof at the front edge top, 1 at the wall
        return ((u - ua) / L, (S.AW_VAL + slope * (1.0 - t)) / prof)

    # the canvas is cut into 4 segments (separate vertices) so the atlas packs 4 near-square islands instead of
    # one 8.4 m strip; each segment keeps its own shared vertices
    segs = [MB("aw_seg%d" % k) for k in range(4)]
    for i in range(nu):
        u0 = ua + L * i / nu
        u1 = ua + L * (i + 1) / nu
        mb_all, mb = mb, segs[i * len(segs) // nu]
        for j in range(nt):
            t0, t1 = j / nt, (j + 1) / nt
            pts = [P(u0, t1), P(u1, t1), P(u1, t0), P(u0, t0)]
            uv = [UV(u0, t1), UV(u1, t1), UV(u1, t0), UV(u0, t0)]
            oface(mb, pts, F.dir(0, 0.76, 0.65), "canvas", uv={"tile": uv}, share=True, dens=2.6)
            # underside
            ptsu = [P(u0, t1, -0.012), P(u1, t1, -0.012), P(u1, t0, -0.012), P(u0, t0, -0.012)]
            oface(mb, ptsu, F.dir(0, -0.76, -0.65), "canvas_under", share=True, dens=0.15)
        # valance (front face + back face)
        d = S.AW_DEPTH
        vt, vb = S.AW_Y + S.AW_VAL, S.AW_Y
        ripple = lambda u: 0.012 * math.sin(u * 5.1)
        pts = [F.P(u0, vb, d + ripple(u0)), F.P(u1, vb, d + ripple(u1)), F.P(u1, vt, d + ripple(u1)),
               F.P(u0, vt, d + ripple(u0))]
        uv = [(UV(u0, 1.0)[0], 0.0), (UV(u1, 1.0)[0], 0.0), UV(u1, 1.0), UV(u0, 1.0)]
        oface(mb, pts, F.n, "canvas", uv={"tile": uv}, share=True, dens=2.6)
        ptsb = [F.P(u0, vb, d - 0.012 + ripple(u0)), F.P(u1, vb, d - 0.012 + ripple(u1)),
                F.P(u1, vt, d - 0.012 + ripple(u1)), F.P(u0, vt, d - 0.012 + ripple(u0))]
        oface(mb, ptsb, tuple(-c for c in F.n), "canvas_under", share=True, dens=0.15)
        mb = mb_all
    for sg in segs:
        mb.extend(sg)
    # side flaps (triangle + valance strip) at both ends
    for uu, nside in ((ua, -1), (ub, 1)):
        tri = [F.P(uu, S.AW_TOP, 0.0), F.P(uu, S.AW_Y + S.AW_VAL, S.AW_DEPTH), F.P(uu, S.AW_Y, S.AW_DEPTH),
               F.P(uu, S.AW_Y + 0.25, 0.0)]
        uvs = [(0.02, 0.98), (0.1, 0.16), (0.1, 0.0), (0.02, 0.22)]
        oface(mb, tri, tuple(c * nside for c in F.r), "canvas", uv={"tile": uvs}, dens=1.2)
        oface(mb, [F.P(uu - nside * 0.012, S.AW_TOP, 0.0), F.P(uu - nside * 0.012, S.AW_Y + S.AW_VAL, S.AW_DEPTH),
                   F.P(uu - nside * 0.012, S.AW_Y, S.AW_DEPTH), F.P(uu - nside * 0.012, S.AW_Y + 0.25, 0.0)],
              tuple(-c * nside for c in F.r), "canvas_under", dens=0.1)
    # frame: wall rail, front rail, arms
    lbox(mb, F, ua - 0.03, ub + 0.03, S.AW_TOP - 0.03, S.AW_TOP + 0.05, -0.02, 0.05, "awning_frame", skip=("back",))
    for k in range(ribs + 1):
        uu = ua + L * k / ribs
        a = F.P(uu, S.AW_Y + 0.55, 0.0)
        b = F.P(uu, S.AW_Y + S.AW_VAL - 0.04, S.AW_DEPTH - 0.05)
        mb.beam(a, b, 0.035, 0.035, "awning_frame", dens=0.6)


# ---------------------------------------------------------------- interior (seen through the glass)

def _interior(F, mb):
    a, b = SF_U0 + 0.1, SF_U1 - 0.1
    d0, d1 = -6.0, -0.22
    v0, v1 = 0.17, 3.7
    inward = lambda n: tuple(-c for c in n)
    # floor (tiles), ceiling, back wall, side walls -- normals point into the room
    oface(mb, [F.P(a, v0, d0), F.P(b, v0, d0), F.P(b, v0, d1), F.P(a, v0, d1)], F.u, "tile_floor", share=True, dens=0.45)
    oface(mb, [F.P(a, v1, d0), F.P(b, v1, d0), F.P(b, v1, d1), F.P(a, v1, d1)], inward(F.u), "int_ceiling", share=True, dens=0.25)
    rect(mb, F, a, b, v0, v1, d0, "int_wall", share=True, dens=0.4)
    oface(mb, [F.P(a, v0, d0), F.P(a, v0, d1), F.P(a, v1, d1), F.P(a, v1, d0)], F.r, "int_wall", share=True, dens=0.35)
    oface(mb, [F.P(b, v0, d0), F.P(b, v0, d1), F.P(b, v1, d1), F.P(b, v1, d0)], inward(F.r), "int_wall", share=True, dens=0.35)
    # back wall shelving (image), two runs
    for (sa, sb) in ((a + 0.1, 2.9), (3.1, 5.5)):
        rect(mb, F, sa, sb, 0.3, 2.45, d0 + 0.42, "int_shelves", dens=0.6,
             uvfn=lambda u, v, sa=sa, sb=sb: ((u - sa) / (sb - sa) * (sb - sa) / 2.4, (v - 0.3) / 2.15))
        lbox(mb, F, sa - 0.04, sb + 0.04, v0, 2.5, d0, d0 + 0.42, "int_shelf", skip=("back", "front"), dens=0.3)
        lbox(mb, F, sa - 0.04, sb + 0.04, 2.45, 2.52, d0, d0 + 0.45, "int_shelf", skip=("back",), dens=0.3)
    # drinks fridge (lit) at the back right
    fa, fb = 5.7, b - 0.05
    lbox(mb, F, fa - 0.05, fb, v0, 2.35, d0, d0 + 0.75, "int_dark", skip=("back",), dens=0.3)
    rect(mb, F, fa, fb - 0.05, 0.25, 2.25, d0 + 0.76, "int_fridge", dens=0.7,
         uvfn=lambda u, v: ((u - fa) / (fb - 0.05 - fa), (v - 0.25) / 2.0))
    # centre gondola parallel to the window
    ga, gb = 1.9, 5.3
    gd0, gd1 = -3.6, -2.75
    lbox(mb, F, ga, gb, v0, 1.45, gd0, gd1, "int_shelf", skip=("front", "back"), dens=0.3)
    rect(mb, F, ga + 0.02, gb - 0.02, 0.22, 1.42, gd1 + 0.005, "int_shelves", dens=0.6,
         uvfn=lambda u, v: ((u - ga) / 2.4, (v - 0.22) / 1.2 * 0.56))
    # counter + register at the front left
    lbox(mb, F, a, a + 1.45, v0, 1.05, -2.3, -1.45, "counter", skip=("back", "left"), dens=0.6)
    lbox(mb, F, a, a + 1.55, 1.05, 1.1, -2.35, -1.38, "counter_top", skip=("back", "left"), dens=0.5)
    lbox(mb, F, a + 0.25, a + 0.62, 1.1, 1.38, -2.1, -1.75, "int_dark", skip=("back",), dens=0.8)
    # menu board on the back wall, above the left shelving
    rect(mb, F, a + 0.2, a + 2.6, 2.62, 3.42, d0 + 0.02, "int_menu", dens=0.7,
         uvfn=lambda u, v: ((u - a - 0.2) / 2.4, (v - 2.62) / 0.8))
    # fluorescent fixtures hung on rods so the tubes sit below the storefront head (SF_TOP 3.42) and read through
    # the upper glass from the street: housing (metal) + two lit tubes, three rows deep
    ty = 3.22
    for dz in (-1.2, -2.9, -4.6):
        for k in range(4):
            ta = a + 0.4 + k * (b - a - 0.8) / 4
            tb = ta + (b - a - 0.8) / 4 - 0.35
            lbox(mb, F, ta - 0.03, tb + 0.03, ty + 0.06, ty + 0.12, dz - 0.16, dz + 0.16, "store_metal", dens=0.2)
            for off in (-0.06, 0.06):
                lbox(mb, F, ta, tb, ty, ty + 0.06, dz + off - 0.025, dz + off + 0.025, "tube", skip=("top",), dens=0.15)
            for uu in (ta + 0.1, tb - 0.1):
                lbox(mb, F, uu - 0.008, uu + 0.008, ty + 0.12, v1, dz - 0.008, dz + 0.008, "store_metal", dens=0.1)


# ---------------------------------------------------------------- upper floors

WIN_U = [U(z) for z in S.WIN_Z]


def _upper(F, mb, trim):
    u0, u1 = U(S.Z0), U(S.Z1)
    openings = []
    wins = []
    for k in range(S.FLOORS - 1):
        vf = S.GF + S.UF * k
        for i, uc in enumerate(WIN_U):
            va = vf + S.SILL_OFF
            vb = va + S.WIN_H
            openings.append((uc - S.WIN_W / 2, uc + S.WIN_W / 2, va, vb))
            wins.append((k, i, uc, va, vb))
    wall_with_openings(mb, F, u0, u1, S.GF, S.ROOF, openings, "brick_deli", dens=1.0)
    lit = {(0, 1), (2, 6), (1, 3)}
    ac = {(0, 2): 0.0, (1, 0): 0.15, (1, 5): -0.1, (2, 3): 0.05, (0, 7): 0.0}
    for (k, i, uc, va, vb) in wins:
        reveal(mb, F, uc - S.WIN_W / 2, uc + S.WIN_W / 2, va, vb, 0.2, "brick_deli", sill_mat="stone")
        attr = R.randint(0, 9)
        gm = "glass_lit" if (k, i) in lit else "glass"
        frame = "frame_white" if (i + k) % 3 else "frame_green"
        open_lower = 0.0
        if (k, i) in ac:
            open_lower = 0.25
        sash_window(trim, F, uc, va, S.WIN_W, S.WIN_H, 0.12, frame, gm, attr=attr, open_lower=open_lower, dens=1.1)
        sill(trim, F, uc, va, S.WIN_W + 0.16, "stone", dens=0.9)
        lintel(trim, F, uc, vb, S.WIN_W + 0.24, "stone", keystone=(k == 0), dens=0.9)
        if (k, i) in ac:
            off = ac[(k, i)]
            aw, ah = 0.66, 0.42
            ub0, ub1 = uc - aw / 2 + off * 0.3, uc + aw / 2 + off * 0.3
            lbox(trim, F, ub0, ub1, va + 0.02, va + 0.02 + ah, -0.14, 0.42, "ac_unit", skip=("back",), dens=1.6)
            # support bracket
            trim.beam(F.P(uc - 0.2, va - 0.35, 0.0), F.P(uc - 0.2, va + 0.02, 0.36), 0.03, 0.03, "iron")
            trim.beam(F.P(uc + 0.2, va - 0.35, 0.0), F.P(uc + 0.2, va + 0.02, 0.36), 0.03, 0.03, "iron")
            # side wing panels
            lbox(trim, F, ub0 - 0.14, ub0, va + 0.06, va + ah - 0.04, -0.12, -0.1, "frame_white", skip=("back",))
            lbox(trim, F, ub1, ub1 + 0.14, va + 0.06, va + ah - 0.04, -0.12, -0.1, "frame_white", skip=("back",))
    # floor-line string courses on the upper floors
    for k in range(1, S.FLOORS - 1):
        v = S.GF + S.UF * k + S.SILL_OFF - 0.1
        moulding(mb, F, u0, u1, v, [(0.0, 0.0), (0.035, 0.0), (0.035, 0.09), (0.0, 0.09)], "stone", dens=0.5)


def _cornice(F, mb):
    u0, u1 = U(S.Z0) - 0.05, U(S.Z1) + 0.05
    v = S.ROOF
    # frieze panel + dentil band + crown
    lbox(mb, F, u0, u1, v - 0.45, v, -0.02, 0.06, "cornice_metal", skip=("back",), dens=0.8)
    moulding(mb, F, u0, u1, v, [(0.0, 0.0), (0.12, 0.0), (0.16, 0.06), (0.5, 0.1), (0.56, 0.18), (0.62, 0.42),
                                (0.66, 0.5), (0.66, 0.58), (0.0, 0.58)], "cornice_metal", dens=0.9)
    n = 48
    for k in range(n):
        uc = u0 + 0.15 + (u1 - u0 - 0.3) * k / (n - 1)
        lbox(mb, F, uc - 0.05, uc + 0.05, v - 0.04, v + 0.06, 0.06, 0.18, "cornice_metal", skip=("back", "top"), dens=0.5)
    for uc in [u0 + 0.1] + [(WIN_U[i] + WIN_U[i + 1]) / 2 for i in range(len(WIN_U) - 1)] + [u1 - 0.1]:
        bracket(mb, F, uc, v + 0.1, 0.16, 0.62, 0.5, "cornice_metal", dens=0.8)
    # parapet behind the cornice
    lbox(mb, F, u0, u1, v + 0.58, v + 0.75, -0.4, 0.0, "stone", skip=("back",), dens=0.3)


def _fire_escape(F, mb):
    ua, ub = U(S.FIRE_Z0), U(S.FIRE_Z1)       # 6.95 .. 10.7
    dep = 1.05
    for k in range(S.FLOORS - 1):
        vp = S.GF + S.UF * k + S.SILL_OFF - 0.12
        # platform deck (grating) + edge angles
        lbox(mb, F, ua, ub, vp - 0.04, vp, 0.0, dep, "grating", skip=("back",), dens=0.7)
        lbox(mb, F, ua, ub, vp - 0.12, vp, dep - 0.04, dep, "iron", skip=("back",), dens=0.5)
        # railing: top rail, mid rail, posts, balusters
        top = vp + 0.95
        for v_, w_ in ((top, 0.04), (vp + 0.48, 0.025)):
            mb.beam(F.P(ua, v_, dep - 0.02), F.P(ub, v_, dep - 0.02), w_, w_, "iron", dens=0.5)
            for uu in (ua, ub):
                mb.beam(F.P(uu, v_, 0.0), F.P(uu, v_, dep - 0.02), w_, w_, "iron", dens=0.5)
        nb_ = int((ub - ua) / 0.2)
        for j in range(nb_ + 1):
            uu = ua + (ub - ua) * j / nb_
            w_ = 0.035 if j % 5 == 0 else 0.016
            mb.beam(F.P(uu, vp, dep - 0.02), F.P(uu, top, dep - 0.02), w_, w_, "iron", dens=0.4)
        for uu in (ua, ub):
            for j in range(1, 5):
                dd = dep * j / 5
                mb.beam(F.P(uu, vp, dd), F.P(uu, top, dd), 0.016, 0.016, "iron", dens=0.4)
        # brackets under the platform
        for uu in (ua + 0.15, (ua + ub) / 2, ub - 0.15):
            mb.beam(F.P(uu, vp - 0.75, 0.0), F.P(uu, vp - 0.05, dep - 0.08), 0.035, 0.035, "iron", dens=0.4)
        # stair up to the next platform (diagonal stringers + treads)
        if k < S.FLOORS - 2:
            vn = vp + S.UF
            s0, s1 = ua + 0.35, ub - 0.55
            if k % 2:
                s0, s1 = s1, s0
            sd0, sd1 = 0.3, 0.85
            for dd in (sd0, sd1):
                mb.beam(F.P(s0, vp, dd), F.P(s1, vn, dd), 0.03, 0.14, "iron", dens=0.4)
            nsteps = 11
            for j in range(1, nsteps):
                t = j / nsteps
                uu = s0 + (s1 - s0) * t
                vv = vp + (vn - vp) * t
                lbox(mb, F, uu - 0.1, uu + 0.1, vv - 0.025, vv, sd0, sd1, "grating", skip=("back",), dens=0.3)
            # stair handrail
            mb.beam(F.P(s0, vp + 0.9, sd1 + 0.04), F.P(s1, vn + 0.9, sd1 + 0.04), 0.03, 0.03, "iron", dens=0.3)
    # drop ladder hanging from the lowest platform
    vp0 = S.GF + S.SILL_OFF - 0.12
    la, lb = ub - 0.95, ub - 0.5
    lv0 = vp0 - 2.3
    for uu in (la, lb):
        mb.beam(F.P(uu, lv0, dep + 0.06), F.P(uu, vp0 + 1.0, dep + 0.06), 0.03, 0.05, "iron", dens=0.4)
    for j in range(11):
        vv = lv0 + 0.12 + j * 0.3
        mb.beam(F.P(la, vv, dep + 0.06), F.P(lb, vv, dep + 0.06), 0.022, 0.022, "iron", dens=0.3)
    # counterweight arm
    mb.beam(F.P(lb, vp0 + 1.0, dep + 0.06), F.P(lb + 0.45, vp0 + 0.55, dep + 0.06), 0.03, 0.03, "iron")


def _sides(F, mb):
    """Party walls at both ends of the deli above the neighbours (not seen by the gameplay cameras, closes the bake)."""
    u0, u1 = U(S.Z0), U(S.Z1)
    for uu, sgn in ((u0, -1), (u1, 1)):
        oface(mb, [F.P(uu, 0.0, 0.0), F.P(uu, 0.0, -14.0), F.P(uu, S.ROOF + 0.75, -14.0), F.P(uu, S.ROOF + 0.75, 0.0)],
              tuple(c * sgn for c in F.r), "brick_dark", dens=0.05)
