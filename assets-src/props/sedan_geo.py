"""Sedan geometry (glTF coordinates). A generic boxy late-80s four-door sedan, no make/model.

Every builder returns Part objects tagged with an atlas ('hood', 'front', 'fender', 'body',
'glass') and an export object name. See sedan.py for baking, painting and export.
"""
import math

import numpy as np

from cbp import LAYOUT, Part, grid_part, grid_faces, grid_uv, merge_parts
import geo

CAR = LAYOUT['car']
HD = CAR['hood']
DENT = CAR['dent']
FIGHTERS = LAYOUT['fighters']
ZF = CAR['frontZ']                  # bumper front, 1.45
ZR = ZF - CAR['length']             # rear bumper, -3.30
HW = CAR['width'] / 2               # 0.89
X_HOOD = 0.80
AXLE_F = 0.50
AXLE_R = -2.22
WHEEL_R = 0.315
WHEEL_Y = 0.305                     # slightly squatted on its tyres
TRACK = 0.745
ARCH_R = 0.395
ARCH_Y = 0.30
ROCKER_Y = 0.30
Z_DOOR = -0.38                      # fender / front door gap
Z_BPIL = -1.46
Z_RDOOR_END = -2.50
Z_FACE = 1.362                      # fascia face at centre
Z_FENDER_END = 1.28
Z_QUARTER_END = -3.18


# ----------------------------------------------------------------------------- hood surface

def _yl(z):
    t = (HD['frontZ'] - z) / (HD['frontZ'] - HD['rearZ'])
    return HD['frontY'] + (HD['rearY'] - HD['frontY']) * t


def _crown(x):
    return HD['crown'] * (1.0 - np.clip(np.asarray(x) / X_HOOD, -1, 1) ** 2)


_fx = FIGHTERS['mango']['pos']
DELTA = _fx[1] - (_yl(_fx[2]) + _crown(_fx[0]))


def hood_smooth(x, z):
    """Smooth hood top (no dents): linear front->rear + parabolic crown, offset so the
    fighters' marks sit exactly on it."""
    return _yl(np.asarray(z)) + _crown(x) + DELTA


DINGS = [  # (x, z, radius, depth) small hail/elbow dings, away from the fighters' marks and the crumple
    (-0.62, 0.95, 0.045, 0.004), (0.58, 0.88, 0.05, 0.0035), (-0.05, -0.05, 0.06, 0.003),
    (0.40, -0.12, 0.04, 0.003), (-0.48, 0.02, 0.05, 0.004), (0.66, 0.28, 0.035, 0.003),
    (-0.70, 0.52, 0.04, 0.0035),
]

# ----------------------------------------------------------------------------- the crumple
# Art-directed front-end buckle (art/04, art/07): something hit the hood's front lip right of
# centre, notched the lip down and buckled the sheet behind it (a ridge across the hood, kinked
# where a valley runs back from the notch). The shape is laid out as a hand-placed TIN, then
# smoothed (Gaussian, CRUMPLE_BLUR) into a shallow sheet-metal buckle: the TIN's flat facets and
# star of creases read as a black pyramid pit under the low sun (art review, cycle 2). One crease
# stays crisp: the transverse fold (RIDGE_PTS, a small tent on top of the smoothed sheet), which
# catches the single highlight line. Outer ring at depth 0 with gentle slopes: no crater rim.
#
# This replaces the round dent of layout.car.dent (centre (0.05, 0.6), radius 0.28), whose rim
# sat under the fighters' marks; the runtime does not read car.dent (checked src/ and the other
# asset tracks), so the crumple's real extent is CRUMPLE_BOX below.
NOTCH_X = 0.06                      # lip notch (impact) x
CRUMPLE_PTS = [  # (x, z, depth mm; negative = pushed down, positive = buckled up)
    # lip line (z = hood frontZ): notch, its shoulders
    (-0.34, 1.22, 0.0), (-0.19, 1.22, -4.0), (-0.07, 1.22, -12.0), (NOTCH_X, 1.22, -26.0),
    (0.17, 1.22, -13.0), (0.29, 1.22, -5.0), (0.44, 1.22, 0.0),
    # outer ring (depth 0)
    (-0.36, 1.07, 0.0), (-0.30, 0.93, 0.0), (-0.17, 0.83, 0.0), (0.00, 0.78, 0.0),
    (0.17, 0.79, 0.0), (0.32, 0.85, 0.0), (0.43, 0.96, 0.0), (0.47, 1.09, 0.0),
    # transverse buckle ridge, kinked down where the valley crosses it
    (-0.24, 1.035, 2.5), (-0.11, 1.02, 8.0), (0.035, 0.985, -5.0), (0.15, 1.035, 10.0), (0.30, 1.05, 3.5),
    # valley running back from the notch (slightly left), dying out behind the ridge
    (0.05, 1.125, -17.0), (0.00, 0.885, -2.5),
    # facets between lip and ridge (front) and behind the ridge
    (-0.17, 1.14, -4.0), (0.23, 1.14, -7.0), (-0.14, 0.92, 1.0), (0.17, 0.92, 1.5),
]
CRUMPLE_BOX = (-0.36, 0.47, 0.78, 1.22)      # x0, x1, z0, z1 (dense hood sampling)
CRUMPLE_GAIN = 0.65                          # depth scale applied to CRUMPLE_PTS (half of cycle 2's 1.3)
CRUMPLE_BLUR = 0.022                         # Gaussian sigma (m) that smooths the TIN into a buckle
# the one crisp crease: the transverse fold, as a polyline (x, z) and a tent on the smoothed sheet
RIDGE_PTS = [(-0.24, 1.035), (-0.11, 1.02), (0.035, 0.988), (0.15, 1.035), (0.30, 1.05)]
RIDGE_H = 0.0012                             # tent height (m) at the middle of the fold
RIDGE_W = 0.012                              # tent half width (m)
# the valley running back from the notch: soft (no crease), but it holds grime in the paint
VALLEY_PTS = [(NOTCH_X, 1.22), (0.05, 1.125), (0.00, 0.885)]

# Gentle oil-can sag where the sleeper curls (layout.sleeper at (0.1, 0.42), y 0.975): the
# smooth hood is 0.985 there, so the sheet is dished a few mm (no rim, ~0.3 mm at the fighters).
SAG = dict(x=0.10, z=0.43, depth=0.0075, sigma=0.095)


def _delaunay(pts):
    """Bowyer-Watson Delaunay triangulation of a few dozen 2D points: list of CCW (i, j, k)."""
    P = np.asarray(pts, np.float64)
    n = len(P)
    lo, hi = P.min(0), P.max(0)
    c, s = (lo + hi) / 2, float((hi - lo).max()) * 20.0
    P = np.vstack([P, [c + (-s, -s), c + (s, -s), c + (0.0, s)]])

    def circ(t):
        (ax, ay), (bx, by), (cx, cy) = P[t[0]], P[t[1]], P[t[2]]
        d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by))
        a2, b2, c2 = ax * ax + ay * ay, bx * bx + by * by, cx * cx + cy * cy
        ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d
        uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d
        return ux, uy, (ax - ux) ** 2 + (ay - uy) ** 2

    tris = [(n, n + 1, n + 2)]
    cc = {tris[0]: circ(tris[0])}
    for i in range(n):
        px, py = P[i]
        bad = [t for t in tris if (px - cc[t][0]) ** 2 + (py - cc[t][1]) ** 2 < cc[t][2] - 1e-12]
        edges = {}
        for t in bad:
            for e in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])):
                k = tuple(sorted(e))
                edges[k] = edges.get(k, 0) + 1
        tris = [t for t in tris if t not in bad]
        for (a, b), cnt in edges.items():
            if cnt == 1:
                t = (a, b, i)
                tris.append(t)
                cc[t] = circ(t)
    out = []
    for t in tris:
        if max(t) >= n:
            continue
        (ax, ay), (bx, by), (cx, cy) = P[t[0]], P[t[1]], P[t[2]]
        cr = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
        if abs(cr) < 1e-10:
            continue
        out.append(t if cr > 0 else (t[0], t[2], t[1]))
    return out


_CV = np.array([(x, z, d * 1e-3 * CRUMPLE_GAIN) for x, z, d in CRUMPLE_PTS], np.float64)
_CT = _delaunay(_CV[:, :2])


def _tin_disp(x, z):
    """Piecewise-planar TIN displacement (metres) at hood points (x, z), z clamped to the lip;
    0 outside the TIN."""
    ob = np.zeros(x.shape)
    for (i, j, k) in _CT:
        (xa, za, da), (xc, zc, dc), (xe, ze, de) = _CV[i], _CV[j], _CV[k]
        den = (zc - ze) * (xa - xe) + (xe - xc) * (za - ze)
        l0 = ((zc - ze) * (x - xe) + (xe - xc) * (z - ze)) / den
        l1 = ((ze - za) * (x - xe) + (xa - xe) * (z - ze)) / den
        l2 = 1.0 - l0 - l1
        ins = (l0 >= -1e-9) & (l1 >= -1e-9) & (l2 >= -1e-9)
        ob = np.where(ins, l0 * da + l1 * dc + l2 * de, ob)
    return ob


def _polyline_dist(x, z, pts):
    """Distance from (x, z) to a polyline, and the arc-length parameter (0..1) of the nearest point."""
    best = np.full(x.shape, np.inf)
    s_best = np.zeros(x.shape)
    seg = [math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(pts[:-1], pts[1:])]
    tot, acc = sum(seg), 0.0
    for (a, b), L in zip(zip(pts[:-1], pts[1:]), seg):
        ex, ez = b[0] - a[0], b[1] - a[1]
        t = np.clip(((x - a[0]) * ex + (z - a[1]) * ez) / (L * L), 0, 1)
        d = np.hypot(x - (a[0] + t * ex), z - (a[1] + t * ez))
        better = d < best
        best = np.where(better, d, best)
        s_best = np.where(better, (acc + t * L) / tot, s_best)
        acc += L
    return best, s_best


# the TIN sampled on a 2.5 mm grid around the box and Gaussian-blurred once (edge-replicated: the
# TIN is constant in z past the lip and 0 at the other borders), then read back bilinearly
_GH = 0.0025
_GX = np.arange(CRUMPLE_BOX[0] - 0.09, CRUMPLE_BOX[1] + 0.09 + 1e-9, _GH)
_GZ = np.arange(CRUMPLE_BOX[2] - 0.09, CRUMPLE_BOX[3] + 0.09 + 1e-9, _GH)


def _blurred_tin():
    X, Z = np.meshgrid(_GX, np.minimum(_GZ, CRUMPLE_BOX[3]))
    D = _tin_disp(X, Z)
    s = CRUMPLE_BLUR / _GH
    r = int(math.ceil(3.0 * s))
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / s) ** 2)
    k /= k.sum()
    Dp = np.pad(D, r, mode='edge')
    Dp = np.stack([np.convolve(row, k, mode='valid') for row in Dp])            # along x
    Dp = np.stack([np.convolve(col, k, mode='valid') for col in Dp.T]).T        # along z
    return Dp


_BLUR = _blurred_tin()


def _grid_sample(G, x, z):
    fx = np.clip((x - _GX[0]) / _GH, 0, len(_GX) - 1.001)
    fz = np.clip((z - _GZ[0]) / _GH, 0, len(_GZ) - 1.001)
    i, j = np.floor(fz).astype(int), np.floor(fx).astype(int)
    tz, tx = fz - i, fx - j
    return ((G[i, j] * (1 - tx) + G[i, j + 1] * tx) * (1 - tz)
            + (G[i + 1, j] * (1 - tx) + G[i + 1, j + 1] * tx) * tz)


def _ridge_tent(x, z):
    """The fold's crease: a tent of RIDGE_H over RIDGE_W, smooth at its feet ((1 - u)^2), dying out
    at both ends of RIDGE_PTS."""
    d, s = _polyline_dist(x, z, RIDGE_PTS)
    ends = np.sqrt(np.sin(math.pi * np.clip(s, 0, 1)))
    u = np.clip(d / RIDGE_W, 0, 1)
    return RIDGE_H * ends * (1 - u) ** 2


def crumple_disp(x, z):
    """Buckle displacement (metres) at hood points (x, z): the smoothed TIN plus the fold's crease;
    0 outside the sampled box."""
    x, z = np.broadcast_arrays(np.asarray(x, np.float64), np.asarray(z, np.float64))
    out = np.zeros(x.shape)
    box = (x > _GX[0]) & (x < _GX[-1]) & (z > _GZ[0]) & (z < CRUMPLE_BOX[3] + 0.25)
    if not box.any():
        return out
    xb, zb = x[box], np.minimum(z[box], CRUMPLE_BOX[3])
    out[box] = _grid_sample(_BLUR, xb, zb) + _ridge_tent(xb, zb)
    return out


# crease lines for the paint: (polyline, sign (+1 ridge, -1 valley), weight)
CREASE_LINES = [(RIDGE_PTS, 1, 1.0), (VALLEY_PTS, -1, 0.6)]


def sag_disp(x, z):
    s = SAG
    r2 = (np.asarray(x) - s['x']) ** 2 + (np.asarray(z) - s['z']) ** 2
    return -s['depth'] * np.exp(-r2 / (2 * s['sigma'] ** 2))


def dent_disp(x, z, detail=True):
    """Displacement (metres, negative = down): crumple + sleeper sag (+ small dings if detail)."""
    x, z = np.broadcast_arrays(np.asarray(x, np.float64), np.asarray(z, np.float64))
    d = crumple_disp(x, z) + sag_disp(x, z)
    if detail:
        for (gx, gz, gr, gd) in DINGS:
            q = ((x - gx) ** 2 + (z - gz) ** 2) / (gr * gr)
            d = d - gd * np.where(q < 1.0, (1.0 - q) ** 2, 0.0)
    return d


def dent_crease(x, z, width=0.006, sign=None):
    """0..1 mask of the buckle's crease lines for cracked paint / rust: the fold (sign +1, the one
    crisp crease) and the soft valley back from the notch (sign -1).
    width = half width (m) of the line; sign +1 = the ridge only, -1 = the valley only."""
    x, z = np.broadcast_arrays(np.asarray(x, np.float64), np.asarray(z, np.float64))
    m = np.zeros(x.shape)
    for pts, sgn, w in CREASE_LINES:
        if sign is not None and sgn != sign:
            continue
        d, s = _polyline_dist(x, z, pts)
        ends = np.sqrt(np.sin(math.pi * np.clip(s, 0, 1))) if sgn > 0 else 1.0
        m = np.maximum(m, np.clip(1.0 - d / width, 0, 1) * w * ends)
    return m


def lip_disp(x):
    """Crumple of the hood's front lip (positive up), as a function of x: the notch keeps going
    down through the roll (art/07 kinks the front edge), small waves elsewhere."""
    x = np.asarray(x, np.float64)
    d = 0.0010 * np.sin(x * 17.0 + 0.7) + 0.0006 * np.sin(x * 43.0 + 2.1)
    # the notch: a V pushed down and back at the impact x
    d += -0.006 * np.maximum(0.0, 1.0 - np.abs(x - NOTCH_X) / 0.11)
    # right corner bent up a little
    d += 0.0015 * np.clip((x - 0.55) / 0.25, 0, 1) ** 2
    return d


ROLL_A = 0.085   # roll-off horizontal semi axis (z); tight, so the front edge reads as a crisp line
ROLL_B = 0.042   # roll-off vertical semi axis
ROLL_T = math.radians(78.0)


HOOD_SLOPE = (HD['rearY'] - HD['frontY']) / (HD['frontZ'] - HD['rearZ'])   # y drop per +z


def roll_y(x, z):
    """Height of the hood's smooth front roll at station z >= frontZ (no crumple), at hood x.
    The fender tops and the fascia corners follow it, so the corners turn down with the hood."""
    dz = min(max((float(z) - HD['frontZ']) / ROLL_A, 0.0), math.sin(ROLL_T))
    t = math.asin(dz)
    zz = HD['frontZ'] + ROLL_A * dz
    return (float(hood_smooth(x, HD['frontZ'])) - HOOD_SLOPE * (zz - HD['frontZ']) - ROLL_B * (1 - math.cos(t))
            + float(lip_disp(x)) * (t / ROLL_T) ** 1.5)


def fender_top_y(z):
    """Fender top line height at station z (level with the hood edge, turning down with the roll)."""
    if z <= HD['frontZ']:
        return float(hood_smooth(X_HOOD, z)) - 0.003
    return roll_y(X_HOOD, z) - 0.003


def hood_lip_edge(x):
    """(z, y) of the hood's front edge at x (used by the fascia)."""
    z = HD['frontZ'] + ROLL_A * math.sin(ROLL_T)
    y = hood_smooth(x, HD['frontZ']) - ROLL_B * (1 - math.cos(ROLL_T))
    return z, y


def hood_top(x, z):
    """Final hood top height on the flat part (with dent)."""
    return hood_smooth(x, z) + dent_disp(x, z)


def _ticks(a, b, fine_a, fine_b, h_fine, h_coarse):
    """Sample positions in [a, b]: spacing h_fine inside [fine_a, fine_b], h_coarse outside."""
    pts = [a]
    x = a
    while x < b - 1e-9:
        h = h_fine if (fine_a - 0.02 <= x <= fine_b + 0.02) else h_coarse
        x = min(b, x + h)
        pts.append(x)
    return np.array(pts)


def hood_grid(dense=True):
    """Hood panel as a grid (rows along w front/back, cols along x). Returns G (nv, nu, 3)."""
    x0c, x1c, z0c, z1c = CRUMPLE_BOX
    hf, hc = (0.003, 0.008) if dense else (0.03, 0.06)
    xs = _ticks(-X_HOOD, X_HOOD, x0c, x1c, hf, hc)
    if dense:
        # extra columns near the side edges for the roll-down
        xs = np.unique(np.concatenate([xs, np.linspace(-X_HOOD, -X_HOOD + 0.03, 7), np.linspace(X_HOOD - 0.03, X_HOOD, 7)]))
    zs = _ticks(HD['rearZ'], HD['frontZ'], z0c, z1c, hf, hc)
    zs = zs[::-1]  # rows from front (high z) to rear
    nroll = 40 if dense else 7
    th = np.linspace(0, ROLL_T, nroll + 1)[1:]
    rows = []
    for x in [None]:
        pass
    X = xs
    # side hem columns (curl under)
    Xh = np.concatenate([[-X_HOOD + 0.012, -X_HOOD + 0.002], X, [X_HOOD - 0.002, X_HOOD - 0.012]])
    hem_drop = np.zeros_like(Xh)
    hem_drop[[0, -1]] = 0.017
    hem_drop[[1, -2]] = 0.011
    Xc = np.clip(Xh, -X_HOOD, X_HOOD)
    side_roll = 0.007 * np.clip((np.abs(Xc) - (X_HOOD - 0.025)) / 0.025, 0, 1) ** 2

    def row_flat(z):
        y = hood_top(Xc, z) - side_roll - hem_drop
        return np.stack([Xh, y, np.full_like(Xh, z)], 1)

    G = []
    # front hem (curl under the lip), front edge, roll-off, flat, rear roll, rear hem
    lip = lip_disp(Xc)
    slope = (HD['rearY'] - HD['frontY']) / (HD['frontZ'] - HD['rearZ'])  # y drop per +z
    y0 = hood_smooth(Xc, HD['frontZ']) + dent_disp(Xc, HD['frontZ']) - side_roll - hem_drop

    def roll_pt(t):
        z = HD['frontZ'] + ROLL_A * math.sin(t)
        y = y0 - slope * (z - HD['frontZ']) - ROLL_B * (1 - math.cos(t)) + lip * (t / ROLL_T) ** 1.5
        # lip buckle bites a little further back
        return z, y

    ze, ye = roll_pt(ROLL_T)
    for dzz, dyy in ((-0.022, -0.010), (-0.006, -0.008)):
        G.append(np.stack([Xh, ye + dyy, np.full_like(Xh, ze + dzz)], 1))
    for t in th[::-1]:
        z, y = roll_pt(t)
        G.append(np.stack([Xh, y, np.full_like(Xh, z)], 1))
    global HOOD_ROLL_ROWS
    HOOD_ROLL_ROWS = len(G)
    for z in zs:
        G.append(row_flat(z))
    # rear roll-down + hem under
    zr = HD['rearZ']
    r = row_flat(zr)
    for dz_, dy_ in ((-0.004, -0.005), (-0.009, -0.012), (0.006, -0.018)):
        rr = r.copy()
        rr[:, 2] = zr + dz_
        rr[:, 1] += dy_
        G.append(rr)
    G = np.array(G)
    # remove the duplicated first flat row (frontZ) vs roll t=0 handled by th[1:]
    return G


def _hood_density_x(x):
    """Relative texel density across the hood: the combat camera's wedge (|x| < 0.42), magnified
    most across the screen, gets ~3.4x the density of the sides (819 vs 238 px/m)."""
    ax = np.abs(np.asarray(x, np.float64))
    t = np.clip((ax - 0.42) / 0.22, 0, 1)
    return 1.55 - (1.55 - 0.45) * t * t * (3 - 2 * t)


def _hood_density_z(z, roll):
    """Relative texel density front to back: the lip roll and z in [0.25, 1.22] (what the combat
    and sleeper cameras see up close) get ~1.3x, the area under the windshield much less."""
    z = np.asarray(z, np.float64)
    t = np.clip((0.25 - z) / 0.40, 0, 1)
    d = 1.30 - (1.30 - 0.35) * t * t * (3 - 2 * t)
    return np.where(roll, 1.30, d)


def hood_uv(G, roll_rows):
    """Arc-length UVs for the hood grid, weighted by _hood_density_x/z (metres * density)."""
    du = np.linalg.norm(np.diff(G, axis=1), axis=2)
    dv = np.linalg.norm(np.diff(G, axis=0), axis=2)
    xm = 0.5 * (G[:, 1:, 0] + G[:, :-1, 0])
    zm = 0.5 * (G[1:, :, 2] + G[:-1, :, 2])
    rr = np.zeros(G.shape[0] - 1, bool)
    rr[:roll_rows] = True
    U = np.concatenate([np.zeros((G.shape[0], 1)), np.cumsum(du * _hood_density_x(xm), 1)], 1)
    V = np.concatenate([np.zeros((1, G.shape[1])), np.cumsum(dv * _hood_density_z(zm, rr[:, None]), 0)], 0)
    U = U - (U[:, -1:] - U[:, -1:].mean()) * 0.5
    return np.stack([U, V], -1).reshape(-1, 2)


HOOD_ROLL_ROWS = None   # set by hood_grid: rows of the front hem + roll (front of the grid)


def hood_parts(dense=True):
    G = hood_grid(dense)
    p = grid_part('hood', G, kind='hood', atlas='hood', obj='hood_surface', density=1.0, rot_ok=False)
    p.UV = hood_uv(G, HOOD_ROLL_ROWS)
    return [p]


def hood_shadow_part():
    """Shadow catcher: follows the smooth hood, the sleeper sag and the crumple, 6-7 mm above."""
    x0c, x1c, z0c, z1c = CRUMPLE_BOX
    xs = _ticks(-X_HOOD + 0.01, X_HOOD - 0.01, min(x0c, SAG['x'] - 0.2), x1c, 0.045, 0.13)
    zs = _ticks(HD['rearZ'] + 0.01, HD['frontZ'] + 0.04, SAG['z'] - 0.2, z1c, 0.045, 0.13)[::-1]
    X, Z = np.meshgrid(xs, zs)
    zc = np.minimum(Z, HD['frontZ'])
    Y = hood_smooth(X, zc) + dent_disp(X, zc, detail=False) + 0.006
    # linear interpolation cuts across the crumple's ridges: keep clear of the crests
    Y += 0.002 * (np.abs(crumple_disp(X, zc)) > 1e-4)
    # follow the start of the roll-off
    over = np.clip(Z - HD['frontZ'], 0, None)
    Y -= (over / ROLL_A) ** 2 * ROLL_B * 0.5
    G = np.stack([X, Y, Z], -1)
    return grid_part('hood_shadow', G, kind='shadow', atlas='none', obj='hood_shadow', smooth=True)


# ----------------------------------------------------------------------------- side profiles

def _beltline(z):
    """Window sill height along the doors, kicking up under the C-pillar."""
    z = np.asarray(z, np.float64)
    base = 0.995 + 0.012 * np.clip((-0.38 - z) / 2.0, 0, 1)
    kick = 0.034 * np.clip((-2.36 - z) / 0.32, 0, 1) ** 1.6
    return base + kick


def _plan_k_front(z):
    t = np.clip((z - 1.16) / 0.135, 0, 0.995)
    return np.sqrt(1 - t * t)


def _plan_k_rear(z):
    t = np.clip((-3.06 - z) / 0.15, 0, 0.995)
    return np.sqrt(1 - t * t)


LOWER = [(0.856, ROCKER_Y), (0.874, 0.345), (0.885, 0.44), (0.8905, 0.58), (0.8925, 0.655),
         (0.8905, 0.67), (0.888, 0.76)]


def side_ctrl(panel, z):
    """Control points (x, y), bottom -> top, of the body side section at station z."""
    if panel == 'fender':
        yt = fender_top_y(z)
        top = [(0.886, yt - 0.10), (0.8845, yt - 0.045), (0.881, yt - 0.017), (0.873, yt - 0.004),
               (0.862, yt + 0.0005), (0.835, yt + 0.0015), (0.813, yt + 0.001), (0.806, yt - 0.005),
               (0.8035, yt - 0.022)]
    else:
        yb = float(_beltline(z))
        if z > -2.60:
            top = [(0.886, yb - 0.10), (0.8845, yb - 0.042), (0.881, yb - 0.015), (0.873, yb - 0.003),
                   (0.862, yb + 0.002), (0.848, yb + 0.004)]
        else:
            top = [(0.886, yb - 0.10), (0.8845, yb - 0.042), (0.881, yb - 0.015), (0.873, yb - 0.003),
                   (0.862, yb + 0.002), (0.835, yb + 0.003), (0.813, yb + 0.0025), (0.806, yb - 0.004),
                   (0.8035, yb - 0.022)]
    return LOWER + top


_PROFILE_CACHE = {}


def side_profile(panel, z, n_lower=14, n_top=26):
    """Dense resampled profile at station z: returns (pts (k,2), s (k,))."""
    key = (panel, round(float(z), 5))
    if key in _PROFILE_CACHE:
        return _PROFILE_CACHE[key]
    C = np.array(side_ctrl(panel, z), np.float64)
    P = geo.catmull(C, samples_per_seg=10)
    seg = np.linalg.norm(np.diff(P, axis=0), axis=1)
    s = np.concatenate([[0], np.cumsum(seg)])
    # plan-view taper at front/rear corners: pull x toward 0.80
    k = _plan_k_front(z) if panel == 'fender' else _plan_k_rear(z)
    P = P.copy()
    P[:, 0] = 0.80 + (P[:, 0] - 0.80) * k
    _PROFILE_CACHE[key] = (P, s)
    return P, s


def lift_side(panel, z, s):
    P, S = side_profile(panel, z)
    s = np.clip(s, 0, S[-1])
    return np.interp(s, S, P[:, 0]), np.interp(s, S, P[:, 1])


def s_of_y(panel, z, y):
    P, S = side_profile(panel, z)
    # lower part is monotonic in y
    k = int(np.argmax(P[:, 1] > 0.8)) or len(P)
    return float(np.interp(y, P[:k, 1], S[:k]))


def side_panel(panel, z0, z1, arch_zc, name, atlas, obj, density=1.0):
    """Body side (+x) between z0 < z1 with a wheel-arch notch centred at arch_zc. CDT in (z, s)."""
    stop = lambda z: side_profile(panel, z)[1][-1]
    outline = []
    # bottom, rear -> front, with arch notch
    za, zb = arch_zc - ARCH_R, arch_zc + ARCH_R
    zz = list(np.arange(z0, za, 0.09)) + [za]
    for z in zz:
        outline.append((z, 0.0))
    for a in np.linspace(math.pi, 0, 19)[1:-1]:
        z = arch_zc + ARCH_R * math.cos(a)
        y = ARCH_Y + ARCH_R * math.sin(a)
        outline.append((z, s_of_y(panel, z, y)))
    zz = [zb] + list(np.arange(zb + 0.09, z1, 0.09)) + [z1]
    for z in zz:
        outline.append((z, 0.0))
    # front edge up
    for s in np.linspace(0, stop(z1), 12)[1:]:
        outline.append((z1, s))
    # top, front -> rear (follow the profile end)
    ztop = np.linspace(z1, z0, int((z1 - z0) / 0.08) + 2)[1:]
    for z in ztop:
        outline.append((z, stop(z)))
    for s in np.linspace(stop(z0), 0, 12)[1:-1]:
        outline.append((z0, s))
    outline = np.array(outline)
    # remove near duplicates
    keep = [0]
    for i in range(1, len(outline)):
        if np.linalg.norm(outline[i] - outline[keep[-1]]) > 1e-4:
            keep.append(i)
    outline = outline[keep]
    if np.linalg.norm(outline[0] - outline[-1]) < 1e-4:
        outline = outline[:-1]
    # interior points: columns every 3.5 cm, rows dense at the shoulder
    P0, S0 = side_profile(panel, (z0 + z1) / 2)
    srow = list(np.arange(0.05, S0[-1] - 0.12, 0.085)) + list(np.linspace(S0[-1] - 0.12, S0[-1] - 0.004, 6))
    pts = []
    for z in np.arange(z0 + 0.04, z1, 0.085):
        st = stop(z)
        for s in srow:
            s2 = s * st / S0[-1]
            pts.append((z, s2))
    pts = np.array(pts)
    inside = geo.point_in_poly(pts, outline)
    pts = pts[inside]
    # keep away from boundary
    from geo import grid_points_in  # noqa
    dmin = np.full(len(pts), 9.0)
    a = outline
    b = np.roll(outline, -1, 0)
    for i in range(len(a)):
        ab = b[i] - a[i]
        t = np.clip(((pts - a[i]) @ ab) / max(ab @ ab, 1e-12), 0, 1)
        dmin = np.minimum(dmin, np.linalg.norm(pts - (a[i] + t[:, None] * ab), axis=1))
    pts = pts[dmin > 0.006]
    V2, tris = geo.cdt_fill(outline, (), pts)
    V = np.zeros((len(V2), 3))
    for i, (z, s) in enumerate(V2):
        x, y = lift_side(panel, z, s)
        V[i] = (x, y, z)
    F = [tuple(reversed(t)) for t in tris]  # outward (+x)
    UV = np.stack([V2[:, 0], V2[:, 1]], 1)
    return Part(name, V, F, UV, kind='paint', atlas=atlas, obj=obj, density=density, rot_ok=False)


def arch_lip(arch_zc, panel, name, atlas, obj, density=0.6):
    """Rolled inner lip of the wheel opening (+x side)."""
    pts = []
    for a in np.linspace(math.pi, 0, 41):
        z = arch_zc + ARCH_R * math.cos(a)
        y = ARCH_Y + ARCH_R * math.sin(a)
        s = s_of_y(panel, z, y)
        x, yy = lift_side(panel, z, s)
        pts.append((x, yy, z, math.cos(a), math.sin(a)))
    pts = np.array(pts)
    rows = []
    for (x, y, z, ca, sa) in pts:
        rows.append([(x, y, z), (x - 0.010, y + 0.004 * sa, z + 0.004 * ca),
                     (x - 0.028, y + 0.010 * sa, z + 0.010 * ca)])
    G = np.array(rows)
    return grid_part(name, G, kind='paint_dark', atlas=atlas, obj=obj, density=density, rot_ok=True)


def wheel_well(arch_zc, name, obj='body'):
    """Dark liner inside the wheel opening (+x)."""
    G = []
    for a in np.linspace(math.radians(-8), math.radians(188), 25):
        r = ARCH_R + 0.012
        z = arch_zc + r * math.cos(a)
        y = ARCH_Y + r * math.sin(a)
        G.append([(0.870, y, z), (0.74, y + 0.004, z), (0.58, y, z)])
    G = np.array(G)
    p1 = grid_part(name, G, kind='under', atlas='body', obj=obj, density=0.25, flip=True)
    # inner wall disc (x = 0.58, faces +x)
    ring = G[:, 2, :]
    c = np.array([0.58, ARCH_Y + 0.05, arch_zc])
    V = np.concatenate([ring, c[None]], 0)
    F = [(i + 1, i, len(ring)) for i in range(len(ring) - 1)]
    p2 = Part(name + '_wall', V, F, kind='under', atlas='body', obj=obj, density=0.2)
    return [p1, p2]


# ----------------------------------------------------------------------------- front end

def fascia_curve(n=121):
    """Plan curve (x, z) of the front fascia from the left side end to the right side end."""
    pts = []
    # right half: centre -> corner -> side
    xs = np.linspace(0, 0.80, 33)
    for x in xs:
        pts.append((x, Z_FACE - 0.012 * (x / 0.80) ** 2))
    zc = Z_FACE - 0.012
    for a in np.linspace(0, math.pi / 2, 13)[1:]:
        pts.append((0.80 + 0.076 * math.sin(a), 1.24 + (zc - 1.24) * math.cos(a)))
    right = np.array(pts)
    left = right[1:][::-1] * np.array([-1, 1])
    P = np.concatenate([left, right], 0)
    seg = np.linalg.norm(np.diff(P, axis=0), axis=1)
    t = np.concatenate([[0], np.cumsum(seg)])
    t -= t[len(left)]  # t = 0 at the centre
    return P, t


def fascia_top(x):
    """Top edge height of the fascia under the hood lip, rising to the fender at the corners."""
    x = np.asarray(x, np.float64)
    _, yl = hood_lip_edge(0.0)
    ylip = np.array([hood_lip_edge(float(v))[1] for v in np.clip(np.atleast_1d(x), -0.8, 0.8)])
    base = ylip - 0.016
    ax = np.abs(np.atleast_1d(x))
    corner = np.clip((ax - 0.76) / 0.12, 0, 1)
    # plan z of the fascia at x (fascia_curve): face, then the corner arc back to the side
    zc = Z_FACE - 0.012
    zf = np.where(ax <= 0.80, Z_FACE - 0.012 * (np.minimum(ax, 0.8) / 0.80) ** 2,
                  1.24 + (zc - 1.24) * np.cos(np.arcsin(np.clip((ax - 0.80) / 0.076, 0, 1))))
    yf = np.array([fender_top_y(float(v)) for v in zf]) - 0.004
    return base * (1 - corner) + yf * corner


def _header_cover(x, z):
    """Highest y the header cap may reach at (x, z) and stay hidden under the hood or fender."""
    ax = abs(x)
    if ax > X_HOOD - 0.025 and z <= Z_FENDER_END:
        return fender_top_y(z) - 0.026          # below the fender's inner flange
    if ax <= X_HOOD - 0.025:
        if z <= HD['frontZ']:
            return float(hood_top(x, z)) - 0.006
        return roll_y(x, z) + float(crumple_disp(x, HD['frontZ'])) - 0.006
    return 1e9


OPEN_GRILLE = (-0.405, 0.405, 0.556, 0.812)
OPEN_HEAD = (0.418, 0.742, 0.566, 0.804)    # |x| range, y range
OPEN_CORNER_T = (0.752, None)


def fascia_parts():
    """Front fascia ribbon with openings + header cap strip. CDT in (t, y)."""
    P, T = fascia_curve()
    tL, tR = T[0], T[-1]
    ybot = 0.47
    xs_ = P[:, 0]

    def top_t(t):
        x = np.interp(t, T, xs_)
        return float(fascia_top(x)[0])

    outline = [(t, ybot) for t in np.linspace(tL, tR, 41)]
    outline += [(tR, y) for y in np.linspace(ybot, top_t(tR), 8)[1:]]
    outline += [(t, top_t(t)) for t in np.linspace(tR, tL, 61)[1:]]
    outline += [(tL, y) for y in np.linspace(top_t(tL), ybot, 8)[1:-1]]
    outline = np.array(outline)

    def t_of_x(x):
        return float(np.interp(x, xs_[len(xs_) // 2:], T[len(T) // 2:])) if x >= 0 else -t_of_x(-x)

    holes = []
    g = OPEN_GRILLE
    holes.append(geo.rounded_rect(t_of_x(g[1]) - t_of_x(g[0]), g[3] - g[2], 0.014, 4,
                                  cx=0.0, cy=(g[2] + g[3]) / 2)[::-1])
    for sgn in (-1, 1):
        a, b = OPEN_HEAD[0], OPEN_HEAD[1]
        ta, tb = sorted((t_of_x(sgn * a), t_of_x(sgn * b)))
        holes.append(geo.rounded_rect(tb - ta, OPEN_HEAD[3] - OPEN_HEAD[2], 0.018, 4,
                                      cx=(ta + tb) / 2, cy=(OPEN_HEAD[2] + OPEN_HEAD[3]) / 2)[::-1])
        # corner lamp opening wraps the corner
        tc0 = t_of_x(0.752) if sgn > 0 else -t_of_x(0.752)
        tc1 = (tR - 0.035) if sgn > 0 else (tL + 0.035)
        ta, tb = sorted((tc0, tc1))
        holes.append(geo.rounded_rect(tb - ta, 0.214, 0.012, 3, cx=(ta + tb) / 2, cy=0.685)[::-1])
    pts = geo.grid_points_in(outline, holes, 0.045, margin=0.01)
    V2, tris = geo.cdt_fill(outline, holes, pts)
    V = np.zeros((len(V2), 3))
    for i, (t, y) in enumerate(V2):
        x = np.interp(t, T, P[:, 0])
        z = np.interp(t, T, P[:, 1])
        # slight rake back toward the top
        rake = -0.018 * (y - ybot) / 0.4
        V[i] = (x, y, z + rake * (1 if abs(x) < 0.80 else 0.6))
    F = [tuple(f) for f in tris]   # CCW in (t, y) = outward +z
    # orientation check: normal should face +z at centre
    parts = [Part('fascia', V, F, np.stack([V2[:, 0], V2[:, 1]], 1), kind='paint', atlas='front', obj='front',
                  density=1.0, rot_ok=False)]
    # header cap: from fascia top edge back under the hood lip
    rows = []
    for t in np.linspace(tL, tR, 49):
        x = np.interp(t, T, P[:, 0])
        z = np.interp(t, T, P[:, 1]) - 0.018 * (top_t(t) - ybot) / 0.4
        y = top_t(t)
        xb = x * (0.995 if abs(x) < 0.79 else 0.985)
        row = [(x, y, z), (x, y + 0.006, z - 0.012), (xb, y + 0.010, z - 0.05), (xb * 0.99, y + 0.012, 1.17)]
        # keep the cap under whatever covers it (the fender top at the corners): no wedges poking up
        row = [(px, min(py, _header_cover(px, pz)), pz) for px, py, pz in row]
        rows.append(row)
    G = np.array(rows).transpose(1, 0, 2)
    parts.append(grid_part('header', G, kind='paint', atlas='front', obj='front', density=0.7, rot_ok=True))
    return parts, T, P


def grille_parts():
    x0, x1, y0, y1 = OPEN_GRILLE
    W, H = x1 - x0, y1 - y0
    zf = Z_FACE - 0.004
    parts = []
    # surround frame: rounded-rect ring swept with a rounded profile
    ring = geo.rounded_rect(W + 0.006, H + 0.006, 0.016, 5, 0, (y0 + y1) / 2)
    ring3 = np.array([(x, y, zf) for x, y in ring])
    ring3 = geo.resample_polyline(np.concatenate([ring3, ring3[:1]]), step=0.032)[:-1]
    # section in (N = outward from ring centre in-plane, B = +z) frame: build manually
    c = np.array([0, (y0 + y1) / 2, zf])
    sec = [(-0.018, -0.030), (-0.017, -0.004), (-0.012, 0.006), (-0.004, 0.010), (0.004, 0.010),
           (0.010, 0.006), (0.013, 0.000), (0.013, -0.006)]
    rows = []
    for p in ring3:
        d = p - c
        d[2] = 0
        d /= np.linalg.norm(d)
        # map ring point outward: use superellipse normal approx
        rows.append([p + d * a + np.array([0, 0, b]) for a, b in sec])
    G = np.array(rows + rows[:1])
    parts.append(grid_part('grille_frame', G, kind='chrome', atlas='front', obj='front', density=1.0, rot_ok=True))
    # backing (radiator) recessed
    zb = zf - 0.055
    xs = np.linspace(x0 - 0.01, x1 + 0.01, 9)
    ys = np.linspace(y0 - 0.01, y1 + 0.01, 4)
    X, Y = np.meshgrid(xs, ys)
    G = np.stack([X, Y, np.full_like(X, zb)], -1)
    parts.append(grid_part('grille_back', G, kind='radiator', atlas='front', obj='front', density=0.6))
    # tunnel walls between frame and backing
    loop = geo.rounded_rect(W - 0.004, H - 0.004, 0.012, 3, 0, (y0 + y1) / 2)
    loop3 = np.array([(x, y, 0.0) for x, y in loop])
    G = np.array([[(x, y, zf - 0.024 * k) for k in (0, 1, 2)] for x, y, _ in np.concatenate([loop3, loop3[:1]])])
    G2 = np.array([[(x, y, zf - 0.006 - 0.025 * k) for k in range(3)] for x, y in np.concatenate([loop, loop[:1]])])
    parts.append(grid_part('grille_tunnel', G2.transpose(1, 0, 2), kind='grille', atlas='front', obj='front', density=0.5))
    # horizontal slats: 8, inclined, rounded nose (art/07)
    n = 8
    gapy = H / n
    for i in range(n):
        yc = y0 + gapy * (i + 0.5)
        sec2 = [(0.005, -0.030), (0.0072, -0.010), (0.0056, 0.003), (0.0, 0.0055), (-0.0056, 0.003),
                (-0.0072, -0.010), (-0.005, -0.030)]
        rows = []
        for x in np.linspace(x0 + 0.004, x1 - 0.004, 9):
            zz = zf - 0.008 - 0.004 * (x / 0.4) ** 2
            rows.append([(x, yc + a, zz + b) for a, b in sec2])
        G = np.array(rows)
        parts.append(grid_part('slat%d' % i, G, kind='grille', atlas='front', obj='front', density=0.9, rot_ok=True))
    # vertical dividers
    for xv in (-0.135, 0.135):
        rows = []
        for y in np.linspace(y0 + 0.004, y1 - 0.004, 7):
            rows.append([(xv + a, y, zf - 0.012 + b) for a, b in
                         [(-0.005, -0.04), (-0.005, -0.004), (-0.003, 0.0), (0.003, 0.0), (0.005, -0.004), (0.005, -0.04)]])
        parts.append(grid_part('vbar', np.array(rows), kind='grille', atlas='front', obj='front', density=0.6, rot_ok=True))
    # invented emblem: chrome shield with a horizontal bar, centre-top of the grille
    em = []
    shield = [(-0.034, 0.024), (0.034, 0.024), (0.036, 0.004), (0.022, -0.020), (0.0, -0.030), (-0.022, -0.020), (-0.036, 0.004)]
    shield = geo.catmull(np.array(shield), 4, closed=True)
    cy = y1 - 0.052
    ring = np.array([(x, cy + y) for x, y in shield])
    zc = zf + 0.003
    outer = np.array([(x, y, zc) for x, y in ring])
    inner = np.array([(x * 0.82, cy + (y - cy) * 0.82, zc + 0.008) for x, y in ring])
    G = np.array([outer, inner])
    G = np.concatenate([G, G[:, :1]], 1)
    parts.append(grid_part('emblem_ring', G, kind='chrome', atlas='front', obj='front', density=2.0, flip=True))
    c = np.array([0, cy, zc + 0.010])
    V = np.concatenate([inner, c[None]])
    F = [((i + 1) % len(inner), i, len(inner)) for i in range(len(inner))]
    parts.append(Part('emblem_face', V, F, kind='emblem', atlas='front', obj='front', density=2.0))
    return parts


def headlight_parts(sgn):
    """Bezel (front atlas, body) + lens + corner lamp lens (headlight object) for side sgn."""
    a, b = OPEN_HEAD[0], OPEN_HEAD[1]
    y0, y1 = OPEN_HEAD[2], OPEN_HEAD[3]
    W, H = b - a, y1 - y0
    cx = sgn * (a + b) / 2
    cy = (y0 + y1) / 2
    zf = Z_FACE - 0.012 * (cx / 0.80) ** 2 - 0.004
    parts = []
    ring = geo.rounded_rect(W + 0.004, H + 0.004, 0.02, 5, cx, cy)
    ring = geo.resample_polyline(np.concatenate([ring, ring[:1]]), step=0.024)
    c = np.array([cx, cy])
    sec = [(0.010, -0.002), (0.010, 0.004), (0.006, 0.009), (0.0, 0.010), (-0.006, 0.008), (-0.010, 0.003),
           (-0.011, -0.006), (-0.012, -0.020)]
    rows = []
    for p in ring:
        d = p - c
        n = d / max(np.linalg.norm(d), 1e-9)
        # approximate rounded-rect normal by snapping to dominant axis away from corners
        nx, ny = n
        zz = zf - 0.012 * ((p[0]) / 0.80) ** 2 * 0
        rows.append([(p[0] + nx * u, p[1] + ny * u, zf + v) for u, v in sec])
    G = np.array(rows)
    parts.append(grid_part('bezel%+d' % sgn, G, kind='chrome', atlas='front', obj='front', density=1.2, rot_ok=True,
                           flip=True))
    # lens: slightly convex, recessed
    nx_, ny_ = 13, 9
    xs = np.linspace(-1, 1, nx_)
    ys = np.linspace(-1, 1, ny_)
    X, Y = np.meshgrid(xs, ys)
    lens_w, lens_h = W - 0.012, H - 0.012
    # rounded-rect shaping of the outer ring
    Xp = X * lens_w / 2
    Yp = Y * lens_h / 2
    r = 0.014
    qx = np.clip(np.abs(Xp) - (lens_w / 2 - r), 0, None)
    qy = np.clip(np.abs(Yp) - (lens_h / 2 - r), 0, None)
    over = np.hypot(qx, qy)
    sc = np.where(over > r, r / np.maximum(over, 1e-9), 1.0)
    Xp = np.sign(Xp) * (np.minimum(np.abs(Xp), lens_w / 2 - r) + qx * sc)
    Yp = np.sign(Yp) * (np.minimum(np.abs(Yp), lens_h / 2 - r) + qy * sc)
    Z = zf - 0.016 + 0.007 * (1 - X ** 2) * (1 - Y ** 2)
    G = np.stack([cx + Xp, cy + Yp, Z], -1)
    lens = grid_part('lens%+d' % sgn, G, kind='lens', atlas='front', obj='headlight_' + ('L' if sgn > 0 else 'R'),
                     density=1.6, rot_ok=False)
    parts.append(lens)
    return parts


def corner_lamp_parts(sgn, T, P):
    """Amber wrap-around corner lamp lens + chrome trim, following the fascia corner."""
    tR = T[-1]
    xs_ = P[:, 0]
    ts = np.linspace(float(np.interp(0.752, xs_[len(xs_) // 2:], T[len(T) // 2:])) - 0.006, tR - 0.028, 15)
    rows = []
    for t in ts:
        x = np.interp(t, T, P[:, 0])
        z = np.interp(t, T, P[:, 1])
        # outward normal of the plan curve
        dt = 0.003
        x2, z2 = np.interp(t + dt, T, P[:, 0]), np.interp(t + dt, T, P[:, 1])
        tx, tz = x2 - x, z2 - z
        L = math.hypot(tx, tz)
        nx, nz = tz / L, -tx / L
        row = []
        for y in np.linspace(0.574, 0.797, 7):
            bulge = 0.004 * (1 - ((y - 0.685) / 0.105) ** 2)
            rake = -0.018 * (y - 0.47) / 0.4 * (1 if abs(x) < 0.80 else 0.6)   # = the fascia's
            row.append((x + nx * (bulge - 0.0025), y, z + nz * (bulge - 0.0025) + rake))
        rows.append(row)
    G = np.array(rows).transpose(1, 0, 2)
    p = grid_part('corner%+d' % sgn, G, kind='amber', atlas='front', obj='headlight_L', density=1.2, rot_ok=False)
    if sgn < 0:
        p = geo.mirror_x(p)
        p.obj = 'headlight_R'
    return [p]


def bumper_curve(zfront, zside, half=0.86, n=61, sidez_end=1.16):
    pts = []
    for x in np.linspace(0, 0.80, 25):
        pts.append((x, zfront - 0.035 * (x / 0.86) ** 2))
    z_c = zfront - 0.035 * (0.80 / 0.86) ** 2
    for a in np.linspace(0, math.pi / 2, 11)[1:]:
        pts.append((0.80 + (HW - 0.003 - 0.80) * math.sin(a), sidez_end + (z_c - sidez_end) * math.cos(a)))
    right = np.array(pts)
    left = right[1:][::-1] * np.array([-1, 1])
    return np.concatenate([left, right], 0)


def bumper_parts(front=True):
    if front:
        C = bumper_curve(ZF, None, sidez_end=1.16)
        yc = 0.402
        atlas, obj = 'front', 'front'
    else:
        C = bumper_curve(-ZR, None, sidez_end=3.08)  # mirrored later
        yc = 0.415
        atlas, obj = 'body', 'body'
    path = np.array([(x, yc, z) for x, z in C])
    path = geo.resample_polyline(path, step=0.06 if front else 0.09)
    sec = [(0.086, -0.085), (0.088, -0.045), (0.085, -0.006), (0.074, 0.002), (0.040, 0.008),
           (-0.040, 0.008), (-0.072, 0.002), (-0.082, -0.008), (-0.084, -0.045), (-0.080, -0.08)]
    # frame: N = up, B = outward horizontal. build manually
    rows = []
    for i in range(len(path)):
        p = path[i]
        q = path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]
        q[1] = 0
        q /= np.linalg.norm(q)
        out = np.array([-q[2], 0, q[0]])  # outward for a path running left -> right around the front
        rows.append([p + np.array([0, a, 0]) + out * b for a, b in sec])
    G = np.array(rows)
    bar = grid_part('bumper' if front else 'rbumper', G, kind='chrome', atlas=atlas, obj=obj, density=1.0 if front else 0.6,
                    rot_ok=True, flip=False)
    parts = [bar]
    # rubber rub strip; on the front it stops short of the licence plate (end caps taper into the
    # chrome) so the plate joke reads in full
    sec2 = [(0.017, 0.006), (0.016, 0.015), (0.0, 0.017), (-0.016, 0.015), (-0.017, 0.006)]

    def strip_rows(pth, taper_lo=False, taper_hi=False):
        s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pth, axis=0), axis=1))])
        rows = []
        for i in range(len(pth)):
            p = pth[i]
            q = pth[min(i + 1, len(pth) - 1)] - pth[max(i - 1, 0)]
            q[1] = 0
            q /= np.linalg.norm(q)
            out = np.array([-q[2], 0, q[0]])
            k = 1.0
            if taper_lo:
                k = min(k, math.sin(0.5 * math.pi * min(s[i] / 0.025, 1.0)))
            if taper_hi:
                k = min(k, math.sin(0.5 * math.pi * min((s[-1] - s[i]) / 0.025, 1.0)))
            rows.append([p + np.array([0, (a * (0.45 + 0.55 * k)) - 0.004, 0]) + out * (0.004 + (b - 0.004) * k)
                         for a, b in sec2])
        return np.array(rows)

    if front:
        gap = 0.172
        for sel, lo, hi in ((path[:, 0] < -gap, False, True), (path[:, 0] > gap, True, False)):
            piece = path[sel]
            # exact end at |x| = gap, plus close samples so the taper is smooth
            end = (piece[-1] if hi else piece[0]).copy()
            end[0] = -gap if hi else gap
            inner = piece[-1] if hi else piece[0]
            d = inner - end
            L = float(np.linalg.norm(d))
            extra = [end + d * (t / L) for t in (0.008, 0.016, 0.026) if t < L - 0.004]
            if hi:
                piece = np.concatenate([piece, np.array(extra[::-1]).reshape(-1, 3), end[None]])
            else:
                piece = np.concatenate([end[None], np.array(extra).reshape(-1, 3), piece])
            parts.append(grid_part('rubstrip', strip_rows(piece, lo, hi), kind='rubber', atlas=atlas, obj=obj,
                                   density=0.8, rot_ok=True))
    else:
        parts.append(grid_part('rrubstrip', strip_rows(path), kind='rubber', atlas=atlas, obj=obj,
                               density=0.4, rot_ok=True))
    # end caps (closing the sweep ends)
    for end in (0, -1):
        ringp = G[end]
        c = ringp.mean(0)
        V = np.concatenate([ringp, c[None]])
        m = len(ringp)
        F = [(i, i + 1, m) for i in range(m - 1)]
        if end != 0:
            F = [tuple(reversed(f)) for f in F]
        parts.append(Part('bcap', V, F, kind='rubber', atlas=atlas, obj=obj, density=0.3))
    if not front:
        for p in parts:
            p.V = p.V * np.array([1, 1, -1])
            p.F = [tuple(reversed(f)) for f in p.F]
    return parts


def plate_part(front=True):
    w, h = 0.305, 0.152
    if front:
        z = ZF + 0.012
        y = 0.385
        x0 = 0.0
        sgn = 1
    else:
        z = ZR - 0.004
        y = 0.70
        x0 = 0.0
        sgn = -1
    xs = np.linspace(-w / 2, w / 2, 5)
    ys = np.linspace(-h / 2, h / 2, 3)
    X, Y = np.meshgrid(xs, ys)
    G = np.stack([x0 + X * sgn, y + Y, np.full_like(X, z) + 0.006 * Y / h * sgn], -1)
    return Part('plate_f' if front else 'plate_r', G.reshape(-1, 3), grid_faces(3, 5),
                np.stack([X.ravel(), Y.ravel()], 1), kind='plate', atlas='front' if front else 'body',
                obj='front' if front else 'body', density=1.6 if front else 0.8, rot_ok=False)


def valance_parts():
    """Below the front bumper: dark lower valance + air dam lip."""
    rows = []
    for x in np.linspace(-0.84, 0.84, 29):
        zf = Z_FACE - 0.02 - 0.02 * (x / 0.84) ** 2
        rows.append([(x, 0.24, zf + 0.01), (x, 0.275, zf), (x, 0.33, zf - 0.005), (x, 0.47, zf - 0.008)])
    G = np.array(rows).transpose(1, 0, 2)
    return [grid_part('valance', G, kind='under', atlas='front', obj='front', density=0.4, rot_ok=True)]


# ----------------------------------------------------------------------------- greenhouse

GH_BOT_Y = None


def _ring(kind):
    """Closed loop (x, y, z) for the greenhouse bottom (beltline) or top (roof edge) ring.

    Returned as segments with explicit parameter breakpoints so rulings align with pillars."""
    pass


def greenhouse_parts():
    """Windshield, side windows, rear window, pillars, roof. Ruled surface between rings."""
    # key stations along each side: (z_bottom, z_top) for rulings, bottom at beltline, top at roof rail
    # front corner (A-pillar) region and rear corner (C-pillar) handled by ring corners.
    nb = 1.0
    # ring definition helpers --------------------------------------------------
    def bottom_pt(x, z):
        return np.array([x, float(_beltline(z)) + 0.004, z])

    # bottom ring: front edge (windshield base), right side, rear edge (backlight base), left side
    WB_Z, WB_X = -0.405, 0.690
    BB_Z, BB_X = -2.640, 0.700
    TOPY = 1.378
    RT_ZF, RT_ZR, RT_X = -1.020, -2.090, 0.640
    rows_t = np.array([0.0, 0.03, 0.08, 0.2, 0.35, 0.5, 0.65, 0.8, 0.92, 0.97, 1.0])

    # sampled correspondence: list of (bottom point, top point, tag)
    pairs = []

    def front_edge(n=17):
        out = []
        for u in np.linspace(-1, 1, n):
            xb = u * WB_X
            zb = WB_Z + 0.030 * (1 - u * u)
            yb = 1.030 + 0.006 * (1 - u * u)
            xt = u * (RT_X - 0.028)
            zt = RT_ZF + 0.022 * (1 - u * u)
            yt = TOPY + 0.018 * (1 - u * u)
            out.append(((xb, yb, zb), (xt, yt, zt), 'wind'))
        return out

    def corner(front, sgn, n=6):
        out = []
        for k in range(1, n + 1):
            a = k / (n + 1)
            if front:
                # from windshield side edge to side window front edge
                b0 = np.array([sgn * WB_X, 1.030, WB_Z])
                b1 = np.array([sgn * 0.846, float(_beltline(-0.56)) + 0.004, -0.56])
                t0 = np.array([sgn * (RT_X - 0.028), TOPY, RT_ZF])
                t1 = np.array([sgn * RT_X, TOPY - 0.004, RT_ZF - 0.03])
            else:
                b0 = np.array([sgn * 0.846, float(_beltline(-2.56)) + 0.004, -2.56])
                b1 = np.array([sgn * BB_X, 1.070, BB_Z])
                t0 = np.array([sgn * RT_X, TOPY - 0.004, RT_ZR + 0.03])
                t1 = np.array([sgn * (RT_X - 0.03), TOPY, RT_ZR])
            ang = a * math.pi / 2
            # circular-ish blend
            wa = 1 - math.cos(ang) if front else math.sin(ang)
            wa = a
            bc = b0 * (1 - a) + b1 * a
            tc = t0 * (1 - a) + t1 * a
            # push outward to round the corner
            bulge = math.sin(a * math.pi) * 0.035
            bc = bc + np.array([sgn * bulge * 0.6, 0, (bulge if front else -bulge) * 0.8])
            tc = tc + np.array([sgn * bulge * 0.3, 0, (bulge if front else -bulge) * 0.3])
            out.append((tuple(bc), tuple(tc), 'apil' if front else 'cpil'))
        return out

    def side(sgn):
        # rulings: (z_bottom, z_top, tag)
        st = [(-0.56, RT_ZF - 0.03, 'apil'), (-0.62, RT_ZF - 0.06, 'frame'), (-0.66, RT_ZF - 0.085, 'win1'),
              (-1.00, -1.20, 'win1'), (-1.405, -1.415, 'win1'), (-1.43, -1.44, 'frame'),
              (-1.45, -1.45, 'bpil'), (-1.53, -1.53, 'bpil'), (-1.55, -1.545, 'frame'),
              (-1.57, -1.565, 'win2'), (-2.00, -1.85, 'win2'), (-2.30, -2.00, 'win2'),
              (-2.34, -2.03, 'frame'), (-2.40, -2.06, 'cpil'), (-2.56, RT_ZR + 0.03, 'cpil')]
        out = []
        for zb, zt, tag in st:
            out.append(((sgn * 0.846, float(_beltline(zb)) + 0.004, zb), (sgn * RT_X, TOPY - 0.004, zt), tag))
        return out

    def rear_edge(n=15):
        out = []
        for u in np.linspace(1, -1, n):
            xb = u * BB_X
            zb = BB_Z - 0.022 * (1 - u * u)
            yb = 1.070 + 0.004 * (1 - u * u)
            xt = u * (RT_X - 0.03)
            zt = RT_ZR - 0.020 * (1 - u * u)
            yt = TOPY + 0.016 * (1 - u * u)
            out.append(((xb, yb, zb), (xt, yt, zt), 'back'))
        return out

    seq = []
    seq += front_edge()                     # left -> right across the windshield
    seq += corner(True, 1)
    seq += side(1)
    seq += corner(False, 1)
    seq += rear_edge()                      # right -> left
    seq += corner(False, -1)[::-1]
    seq += [((-b[0], b[1], b[2]), (-t[0], t[1], t[2]), tg) for (b, t, tg) in side(1)][::-1]
    seq += corner(True, -1)[::-1]
    B = np.array([s[0] for s in seq])
    Tp = np.array([s[1] for s in seq])
    tags = [s[2] for s in seq]
    n = len(seq)
    G = np.zeros((len(rows_t), n, 3))
    for i, t in enumerate(rows_t):
        bulge = 4 * t * (1 - t)
        P = B * (1 - t) + Tp * t
        # outward bulge: horizontal direction away from cabin centre
        c = np.array([0, 0, -1.55])
        d = P - c
        d[:, 1] = 0
        d /= np.linalg.norm(d, axis=1, keepdims=True)
        G[i] = P + d * bulge * 0.014
    # classify faces into glass/body by ruling tags and row
    parts = []
    Gc = np.concatenate([G, G[:, :1]], 1)
    tags_c = tags + tags[:1]
    nv, nu = Gc.shape[:2]
    V = Gc.reshape(-1, 3)
    UVg = grid_uv(Gc)
    glassF, bodyF, trimF = [], [], []
    for i in range(nv - 1):
        for j in range(nu - 1):
            a, b, c, d = i * nu + j, i * nu + j + 1, (i + 1) * nu + j + 1, (i + 1) * nu + j
            ta, tb = tags_c[j], tags_c[j + 1]
            f = (a, b, c, d)  # outward
            win_row = 1 <= i <= len(rows_t) - 3
            frame_row = i in (0, len(rows_t) - 2)
            if ta in ('wind', 'back') and tb in ('wind', 'back') and win_row:
                glassF.append(f)
            elif ta == tb and ta in ('win1', 'win2') and win_row:
                glassF.append(f)
            elif (ta in ('win1', 'win2', 'frame', 'wind', 'back') and tb in ('win1', 'win2', 'frame', 'wind', 'back')) \
                    and (frame_row or 'frame' in (ta, tb) or {ta, tb} & {'wind', 'back'}):
                trimF.append(f)
            else:
                bodyF.append(f)
    # one UV island per window / pillar / trim strip (the ring UVs pack badly as one strip)
    for gp in geo.split_components(Part('glass', V, glassF, UVg, kind='glass', atlas='glass', obj='glass',
                                        density=1.0, rot_ok=True)):
        cz = gp.V[:, 2].mean()
        if cz > -1.0:
            gp.name, gp.density = 'windshield', 2.4
        elif cz < -2.3:
            gp.name, gp.density = 'backlight', 0.7
        parts.append(gp)
    parts += geo.split_components(Part('pillars', V, bodyF, UVg, kind='paint', atlas='body', obj='body', density=0.9,
                                       rot_ok=True))
    parts += geo.split_components(Part('wtrim', V, trimF, UVg, kind='rubber', atlas='body', obj='body', density=0.5,
                                       rot_ok=True))
    # roof panel from the top ring
    top = Gc[-1]
    rr = []
    for k, t in enumerate(np.linspace(0, 1, 9)):
        rr.append(top * (1 - t) + np.array([0, 0, -1.555]) * t)
    Rg = np.array(rr)
    # lift roof centre for crown
    cen = Rg.copy()
    for k in range(Rg.shape[0]):
        t = k / (Rg.shape[0] - 1)
        cen[k, :, 1] = top[:, 1] * (1 - t) + (TOPY + 0.03) * t - 0.004 * t * t
        # pull centre region toward a rectangle rather than a point
    # better: build roof as an x/z grid clipped to top ring
    xs = np.linspace(-RT_X, RT_X, 13)
    zs = np.linspace(RT_ZF + 0.02, RT_ZR - 0.02, 13)
    X, Z = np.meshgrid(xs, zs)
    # shrink to the ring's rounded outline: scale x by ring half-width at z
    Y = TOPY + 0.005 + 0.024 * (1 - (X / RT_X) ** 2) * (1 - ((Z + 1.555) / 0.56) ** 8)
    # drip-rail lip at the sides
    Gr = np.stack([X, Y, Z], -1)
    parts.append(grid_part('roof', Gr, kind='paint', atlas='body', obj='body', density=0.9, rot_ok=True))
    # drip rails
    for sgn in (-1, 1):
        path = np.array([(sgn * (RT_X + 0.004), TOPY + 0.004, z) for z in np.linspace(RT_ZF - 0.02, RT_ZR + 0.02, 30)])
        sec = [(-0.006, -0.012), (0.004, -0.010), (0.008, 0.0), (0.004, 0.006), (-0.004, 0.004)]
        rows = [[p + np.array([sgn * b, a, 0]) for a, b in sec] for p in path]
        pr = grid_part('drip%+d' % sgn, np.array(rows), kind='rubber', atlas='body', obj='body', density=0.3, rot_ok=True)
        if sgn < 0:
            pr.F = [tuple(reversed(f)) for f in pr.F]
        parts.append(pr)
    return parts, (B, Tp, tags)


def cowl_parts():
    """Cowl between hood rear edge and windshield base, wider than the hood, with wiper bases."""
    xs = np.linspace(-0.875, 0.875, 41)
    rows = []
    for zz, dy in ((HD['rearZ'] - 0.012, -0.012), (HD['rearZ'] - 0.03, 0.0), (-0.375, 0.010), (-0.395, 0.016), (-0.43, 0.012)):
        row = []
        for x in xs:
            yb = float(hood_smooth(min(abs(x), X_HOOD) * np.sign(x), HD['rearZ'])) - 0.004
            row.append((x, yb + dy, zz + 0.03 * (1 - (x / 0.875) ** 2) * (zz < -0.37)))
        rows.append(row)
    G = np.array(rows)
    return [grid_part('cowl', G, kind='cowl', atlas='fender', obj='fender', density=0.8, rot_ok=True)]


def trunk_parts():
    xs = np.linspace(-0.80, 0.80, 13)
    zs = np.linspace(-2.665, -3.19, 7)
    X, Z = np.meshgrid(xs, zs)
    t = (Z + 2.665) / (-3.19 + 2.665)
    Y = 1.071 - 0.028 * t + 0.013 * (1 - (X / 0.8) ** 2)
    G = np.stack([X, Y, Z], -1)
    p = grid_part('trunk', G, kind='paint', atlas='body', obj='body', density=0.8, rot_ok=True)
    # rear roll-down edge
    rows = [G[-1]]
    for dz, dy in ((-0.012, -0.010), (-0.020, -0.03)):
        r = G[-1].copy()
        r[:, 2] += dz
        r[:, 1] += dy
        rows.append(r)
    p2 = grid_part('trunk_edge', np.array(rows), kind='paint', atlas='body', obj='body', density=0.6, rot_ok=True)
    return [p, p2]


def rear_fascia_parts():
    """Rear face ribbon with tail-light lenses (simple, mostly seen from afar)."""
    parts = []
    rows = []
    xs = np.concatenate([np.linspace(-0.872, -0.80, 4), np.linspace(-0.74, 0.74, 9), np.linspace(0.80, 0.872, 4)])
    for x in xs:
        z = -3.222 + 0.008 * (x / 0.8) ** 2
        if abs(x) > 0.80:
            z += 0.09 * ((abs(x) - 0.80) / 0.072) ** 2
        rows.append([(x, y, z) for y in np.linspace(0.47, 1.025, 7)])
    G = np.array(rows).transpose(1, 0, 2)
    p = grid_part('rearface', G, kind='paint', atlas='body', obj='body', density=0.6, rot_ok=True, flip=True)
    parts.append(p)
    # tail lights: proud lenses
    for sgn in (-1, 1):
        rows = []
        for x in np.linspace(0.34, 0.83, 13):
            z = -3.226 + 0.008 * (x / 0.8) ** 2 - 0.006
            if x > 0.80:
                z += 0.09 * ((x - 0.80) / 0.072) ** 2
            rows.append([(sgn * x, y, z) for y in np.linspace(0.71, 0.905, 5)])
        G = np.array(rows).transpose(1, 0, 2)
        pt = grid_part('tail%+d' % sgn, G, kind='taillight', atlas='body', obj='body', density=0.7, rot_ok=True)
        if sgn > 0:
            pt.F = [tuple(reversed(f)) for f in pt.F]
        parts.append(pt)
    return parts


def underbody_parts():
    outline = [(-0.86, 1.33), (0.86, 1.33), (0.86, -3.15), (-0.86, -3.15)]
    holes = []
    for zc in (AXLE_F, AXLE_R):
        for sgn in (-1, 1):
            x0, x1 = sorted((sgn * 0.57, sgn * 0.87))
            holes.append([(x0, zc - 0.40), (x0, zc + 0.40), (x1, zc + 0.40), (x1, zc - 0.40)])
    V2, tris = geo.cdt_fill(np.array(outline), [np.array(h) for h in holes], None)
    V = np.stack([V2[:, 0], np.full(len(V2), 0.255), V2[:, 1]], 1)
    F = [tuple(f) for f in tris]
    # faces down: (x, z) CCW -> normal +y? check: (x,z) plane with y up; CCW in (x,z) gives -y normal
    return [Part('underbody', V, F, np.stack([V2[:, 0], V2[:, 1]], 1), kind='under', atlas='body', obj='body', density=0.08)]


def inner_body_parts():
    """Dark inner shell behind panel gaps: engine bay block under the hood and cabin tub."""
    parts = []
    p, _ = geo.bevel_box('engbay', (1.50, 0.52, 1.50), bevel=0.03, seg=1, center=(0, 0.57, 0.50), kind='under',
                         atlas='body', obj='body', density=0.05)
    parts.append(p)
    return parts


# ----------------------------------------------------------------------------- details

def _mirror_section(x, nu=20):
    """Door-mirror housing cross-section at local x (-0.075 root .. 0.075 tip): rounded front,
    flat back (the glass side, -z), growing toward the tip."""
    t = (x + 0.075) / 0.15
    h = 0.058 + 0.028 * t ** 0.7
    zb, zf = -0.026, 0.012 + 0.018 * t ** 0.7
    a = np.linspace(0, 2 * np.pi, nu, endpoint=False)
    cz, cy = np.cos(a), np.sin(a)
    ef = 2.0 / 2.2
    eb = 2.0 / 5.0
    e = np.where(cz > 0, ef, eb)
    zz = np.sign(cz) * np.abs(cz) ** e
    yy = np.sign(cy) * np.abs(cy) ** (2.0 / 2.5)
    mid, half = (zf + zb) / 2, (zf - zb) / 2
    y = yy * h / 2 - 0.004 * t * (cz > 0) * cz          # the outer front edge dips a little (aero)
    z = mid + zz * half
    return np.stack([np.full(nu, x), y, z], -1), h


def mirror_parts(sgn):
    """Lofted mirror housing (not a box): tapered superellipse sections, domed tip, short stalk."""
    parts = []
    base = np.array([sgn * 0.875, 1.045, -0.56])
    rows = [_mirror_section(x)[0] for x in np.linspace(-0.075, 0.075, 7)]
    tip, _ = _mirror_section(0.075)
    c = tip.mean(0)
    for s, dx in ((0.72, 0.007), (0.40, 0.011), (0.06, 0.013)):
        rows.append((tip - c) * s + c + np.array([dx, 0, 0]))
    G = np.array(rows)
    M = np.array([[math.cos(0.25), 0, math.sin(0.25)], [0, 1, 0], [-math.sin(0.25), 0, math.cos(0.25)]])
    off = base + np.array([sgn * 0.075, 0.03, 0.0])
    if sgn < 0:
        G[..., 0] *= -1
    p = grid_part('mirror', G, flip=(sgn > 0), closed_u=True, kind='paint_dark', atlas='body', obj='body',
                  density=0.9, rot_ok=True)
    p.V = p.V @ M.T + off
    parts.append(p)
    # stalk
    s, _ = geo.bevel_box('mstalk', (0.06, 0.03, 0.05), bevel=0.008, seg=1, center=(sgn * 0.03, 0.0, 0.0), kind='rubber',
                         atlas='body', obj='body', density=0.4)
    s.V = s.V + base
    parts.append(s)
    # glass seated in the flat back (toward -z), following the housing's taper
    (_, h0), (_, h1) = _mirror_section(-0.058), _mirror_section(0.066)
    zg = -0.0268
    V = np.array([(-0.058, -h0 / 2 + 0.012, zg), (0.066, -h1 / 2 + 0.012, zg), (0.066, h1 / 2 - 0.012, zg),
                  (-0.058, h0 / 2 - 0.012, zg)])
    if sgn < 0:
        V[:, 0] *= -1
    V = V @ M.T + off
    F = [(0, 3, 2, 1)] if sgn > 0 else [(0, 1, 2, 3)]
    parts.append(Part('mglass', V, F, kind='mirror', atlas='body', obj='body', density=1.0))
    return parts


def handle_parts(sgn):
    parts = []
    for z in (-1.30, -2.36):
        p, _ = geo.bevel_box('handle', (0.016, 0.022, 0.13), bevel=0.006, seg=1,
                             center=(sgn * 0.890, 0.872, z), kind='chrome', atlas='body', obj='body', density=0.8)
        parts.append(p)
    return parts


MOLDING_Y = 0.628
MOLDING_GAP = 0.28      # half-width of the break at each wheel opening (arch meets the strip at +-0.25)


def molding_parts(sgn):
    """Black rub strip at the character line: fender tip, doors, quarter. It breaks at both wheel
    openings (a continuous strip would bridge the arches in mid-air) and tapers into the panel
    at every end."""
    parts = []
    prot = np.array([-0.002, 0.006, 0.0075, 0.006, -0.002])     # out of the panel
    hgt = np.array([-0.022, -0.016, 0.0, 0.016, 0.022])
    segs = [(1.12, AXLE_F + MOLDING_GAP), (AXLE_F - MOLDING_GAP, AXLE_R + MOLDING_GAP), (AXLE_R - MOLDING_GAP, -3.08)]
    for z0, z1 in segs:
        n = max(8, int((z0 - z1) / 0.09))
        ends = [z0 - d for d in (0.0, 0.008, 0.018, 0.03)] + [z1 + d for d in (0.0, 0.008, 0.018, 0.03)]
        zs = np.unique(np.concatenate([np.linspace(z0, z1, n), ends]))[::-1]
        rows = []
        for z in zs:
            panel = 'fender' if z > Z_DOOR else 'door'
            s = s_of_y(panel, z, MOLDING_Y)
            x, y = lift_side(panel, z, s)
            d = min(z0 - z, z - z1)
            k = math.sin(0.5 * math.pi * min(max(d / 0.03, 0.0), 1.0))
            px = -0.002 + (prot + 0.002) * k
            hy = hgt * (0.35 + 0.65 * k)
            rows.append([(x + a, y + b, z) for a, b in zip(px, hy)])
        p = grid_part('molding', np.array(rows), kind='rubber', atlas='body', obj='body', density=0.5, rot_ok=True)
        if sgn < 0:
            p = geo.mirror_x(p)
        else:
            p.F = [tuple(reversed(f)) for f in p.F]
        parts.append(p)
    return parts


def wiper_parts():
    parts = []
    for px, length, ang in ((-0.30, 0.50, 4.0), (0.32, 0.47, 3.0)):
        base = np.array([px, 1.040, -0.372])
        # lying along the windshield base toward -x (parked)
        pts = []
        for t in np.linspace(0, 1, 10):
            x = px - length * t
            z = -0.385 - 0.02 * t - 0.05 * math.sin(t * math.pi) * 0.3
            y = 1.042 + 0.012 * t
            pts.append((x, y, z))
        pts = np.array(pts)
        sec = [(-0.006, -0.003), (0.006, -0.003), (0.006, 0.004), (-0.006, 0.004)]
        rows = [[p + np.array([0, b, a]) for a, b in sec] for p in pts]
        parts.append(grid_part('wiperarm', np.array(rows), kind='rubber', atlas='body', obj='body', density=0.4,
                               closed_u=True, rot_ok=True))
        # blade lower, against the glass
        pts2 = pts + np.array([0, -0.006, -0.014])
        sec2 = [(-0.004, -0.008), (0.004, -0.008), (0.004, 0.004), (-0.004, 0.004)]
        rows = [[p + np.array([0, b, a]) for a, b in sec2] for p in pts2]
        parts.append(grid_part('wiperblade', np.array(rows), kind='rubber', atlas='body', obj='body', density=0.4,
                               closed_u=True, rot_ok=True))
        # pivot cap
        p, _ = geo.bevel_box('wpivot', (0.03, 0.02, 0.03), bevel=0.008, seg=1, center=base + (0, 0.006, 0), kind='rubber',
                             atlas='body', obj='body', density=0.3)
        parts.append(p)
    return parts


def antenna_parts():
    path = np.array([(0.835, y, -0.22) for y in np.linspace(0.985, 1.72, 5)])
    sec = [(0.0025 * math.cos(a), 0.0025 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 7)[:-1]]
    rows = [[p + np.array([a, 0, b]) for a, b in sec] for p in path]
    # black mast (a bright chrome line read as a scratch on the screen between the fighters)
    p = grid_part('antenna', np.array(rows), kind='rubber', atlas='body', obj='body', density=0.3, closed_u=True)
    p.F = [tuple(reversed(f)) for f in p.F]
    return [p]


def interior_parts():
    parts = []
    # dashboard
    p, _ = geo.bevel_box('dash', (1.62, 0.20, 0.34), bevel=0.04, seg=1, center=(0, 0.95, -0.60), kind='interior',
                         atlas='body', obj='body', density=0.25)
    parts.append(p)
    # instrument hood
    p, _ = geo.bevel_box('binn', (0.40, 0.06, 0.14), bevel=0.02, seg=1, center=(-0.37, 1.06, -0.66), kind='interior',
                         atlas='body', obj='body', density=0.2)
    parts.append(p)
    # steering wheel (torus) + column
    prof = [(0.19 + 0.014 * math.cos(a), 0.014 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 7)]
    ax = np.array([0, math.sin(math.radians(25)), math.cos(math.radians(25))])
    sw = geo.lathe('wheel', prof, 18, center=(-0.37, 0.985, -0.83), axis=ax, ref=(1, 0, 0), kind='interior',
                   atlas='body', obj='body', density=0.2)
    parts.append(sw)
    # seats
    for sx in (-0.37, 0.37):
        parts.append(geo.bevel_box('seatb', (0.50, 0.14, 0.52), bevel=0.05, seg=1, center=(sx, 0.52, -1.30),
                                   kind='seat', atlas='body', obj='body', density=0.25)[0])
        b, _ = geo.bevel_box('seatk', (0.50, 0.62, 0.14), bevel=0.05, seg=1, center=(0, 0, 0), kind='seat',
                             atlas='body', obj='body', density=0.25)
        M = np.array([[1, 0, 0], [0, math.cos(-0.22), -math.sin(-0.22)], [0, math.sin(-0.22), math.cos(-0.22)]])
        b.V = b.V @ M.T + np.array([sx, 0.86, -1.58])
        parts.append(b)
        h, _ = geo.bevel_box('seath', (0.26, 0.17, 0.10), bevel=0.04, seg=1, center=(sx, 1.25, -1.665), kind='seat',
                             atlas='body', obj='body', density=0.2)
        parts.append(h)
    # rear bench
    parts.append(geo.bevel_box('benchb', (1.44, 0.14, 0.50), bevel=0.05, seg=1, center=(0, 0.50, -2.20), kind='seat',
                               atlas='body', obj='body', density=0.15)[0])
    b, _ = geo.bevel_box('benchk', (1.44, 0.56, 0.14), bevel=0.05, seg=1, center=(0, 0, 0), kind='seat',
                         atlas='body', obj='body', density=0.15)
    M = np.array([[1, 0, 0], [0, math.cos(-0.30), -math.sin(-0.30)], [0, math.sin(-0.30), math.cos(-0.30)]])
    b.V = b.V @ M.T + np.array([0, 0.82, -2.44])
    parts.append(b)
    # parcel shelf, floor, headliner, door cards, firewall
    def quad(name, a, b_, c, d, kind='interior', dens=0.1):
        parts.append(Part(name, np.array([a, b_, c, d], float), [(0, 1, 2, 3)], kind=kind, atlas='body', obj='body', density=dens))
    quad('shelf', (-0.80, 1.045, -2.42), (0.80, 1.045, -2.42), (0.80, 1.045, -2.66), (-0.80, 1.045, -2.66))
    quad('floor', (-0.84, 0.33, -0.70), (0.84, 0.33, -0.70), (0.84, 0.33, -2.50), (-0.84, 0.33, -2.50))
    quad('headliner', (-0.66, 1.355, -2.10), (0.66, 1.355, -2.10), (0.66, 1.355, -1.00), (-0.66, 1.355, -1.00))
    quad('firewall', (0.84, 0.33, -0.70), (-0.84, 0.33, -0.70), (-0.84, 0.95, -0.52), (0.84, 0.95, -0.52))
    for sgn in (-1, 1):
        a = (sgn * 0.835, 0.34, -0.45)
        b_ = (sgn * 0.835, 0.34, -2.55)
        c = (sgn * 0.835, 1.0, -2.55)
        d = (sgn * 0.835, 1.0, -0.45)
        if sgn < 0:
            quad('doorcard', a, b_, c, d, dens=0.12)     # faces the cabin
        else:
            quad('doorcard', b_, a, d, c, dens=0.12)
    return parts


# ----------------------------------------------------------------------------- wheels

def wheel_parts(xs, zc, steer_deg=0.0, name='wheel'):
    """Tyre + steel wheel with dog-dish cap. Outer face toward sign(xs)."""
    sgn = 1 if xs > 0 else -1
    a = math.radians(steer_deg)
    axis = np.array([sgn * math.cos(a), 0, -sgn * math.sin(a)])
    c = np.array([xs, WHEEL_Y, zc])
    tire = [(0.186, -0.088), (0.250, -0.101), (0.293, -0.093), (0.312, -0.066),
            (0.316, -0.022), (0.316, 0.022), (0.312, 0.066), (0.293, 0.093), (0.262, 0.101), (0.225, 0.099),
            (0.186, 0.088)]
    seg = 28 if abs(zc - AXLE_F) < 0.1 else 22
    parts = [geo.lathe(name + '_tyre', tire, seg, center=c, axis=axis, ref=(0, 1, 0), kind='tyre', atlas='body',
                       obj='wheels', density=0.55)]
    rim = [(0.186, 0.088), (0.176, 0.076), (0.165, 0.056), (0.128, 0.050), (0.112, 0.058),
           (0.090, 0.066), (0.045, 0.071), (0.0, 0.0725)]
    parts.append(geo.lathe(name + '_rim', rim, seg, center=c, axis=axis, ref=(0, 1, 0), kind='steelwheel', atlas='body',
                           obj='wheels', density=0.9))
    inner = [(0.186, -0.088), (0.17, -0.07), (0.10, -0.06), (0.0, -0.06)]
    parts.append(geo.lathe(name + '_in', inner[::-1], 10, center=c, axis=axis, ref=(0, 1, 0), kind='under', atlas='body',
                           obj='wheels', density=0.1))
    # squash the contact patch: tyre bulge near ground
    for p in parts:
        V = p.V
        low = V[:, 1] < 0.03
        V[low, 1] = np.maximum(V[low, 1], 0.004) * 0.6 + 0.0015
        bul = np.clip((0.06 - V[:, 1]) / 0.06, 0, 1)
        side = (V[:, 0] - xs) * sgn
        V[:, 0] += sgn * 0.006 * bul * np.clip(np.abs(side) / 0.1, 0, 1) * np.sign(side + 1e-9) * sgn
        p.V = V
    return parts


# ----------------------------------------------------------------------------- assembly

def build(dense_hood=True):
    parts = []
    parts += hood_parts(dense_hood)
    # body sides
    for sgn in (1, -1):
        L = sgn < 0
        dens_f = 1.0 if L else 0.75
        fen = side_panel('fender', Z_DOOR, Z_FENDER_END, AXLE_F, 'fender', 'fender', 'fender', density=dens_f)
        door = side_panel('door', Z_QUARTER_END, Z_DOOR - 0.004, AXLE_R, 'doors', 'body', 'body', density=1.0)
        lipf = arch_lip(AXLE_F, 'fender', 'archlip_f', 'fender', 'fender', 0.7 if L else 0.5)
        lipr = arch_lip(AXLE_R, 'door', 'archlip_r', 'body', 'body', 0.5)
        wells = wheel_well(AXLE_F, 'well_f') + wheel_well(AXLE_R, 'well_r')
        side = [fen, door, lipf, lipr] + wells + handle_parts(1) + molding_parts(1) + mirror_parts(1)
        if L:
            side = [geo.mirror_x(p) for p in side]
            for p in side:
                if p.name in ('molding',):
                    pass
        for p in side:
            p.name = p.name + ('_L' if L else '_R')
        parts += side
    fparts, T, P = fascia_parts()
    parts += fparts
    parts += grille_parts()
    for sgn in (1, -1):
        hp = headlight_parts(sgn)
        parts += hp
        parts += corner_lamp_parts(sgn, T, P)
    parts += bumper_parts(True)
    parts += bumper_parts(False)
    parts += [plate_part(True), plate_part(False)]
    parts += valance_parts()
    gh, _ = greenhouse_parts()
    parts += gh
    parts += cowl_parts()
    parts += trunk_parts()
    parts += rear_fascia_parts()
    parts += underbody_parts()
    parts += inner_body_parts()
    parts += wiper_parts()
    parts += antenna_parts()
    parts += interior_parts()
    # wheels: front steered toward the curb (left)
    for xs, zc, st, nm in ((TRACK, AXLE_F, 9.0, 'wFR'), (-TRACK, AXLE_F, 9.0, 'wFL'), (TRACK, AXLE_R, 0.0, 'wRR'),
                           (-TRACK, AXLE_R, 0.0, 'wRL')):
        parts += wheel_parts(xs, zc, st, nm)
    for i, p in enumerate(parts):
        p.index = i
    return parts
