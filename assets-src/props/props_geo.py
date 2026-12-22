"""Sidewalk props: upside-down milk crate (the 'crate' spectator's seat), a dented galvanised
trash can, two trash bags and gutter litter. glTF coordinates (world), metres.

The crate's see-through windows are alpha-tested in its own RGBA texture (props.py); its walls
have an inner skin so the holes show a dark, thick plastic wall instead of a paper-thin one.
"""
import math

import numpy as np

from cbp import LAYOUT, Part, grid_faces, grid_uv

SIDEWALK_Y = LAYOUT['sidewalkLeft']['height']
CURB_X = LAYOUT['sidewalkLeft']['xMax']
_SPOT = {s['id']: s for s in LAYOUT['spectators']}
CRATE_SPOT = _SPOT['crate']
CRATE = dict(pos=(CRATE_SPOT['pos'][0], CRATE_SPOT['pos'][2]), top=CRATE_SPOT['pos'][1], yaw=CRATE_SPOT['yawDeg'] - 86.0,
             ax=0.23, az=0.18, r=0.028, wall=0.012, post=0.04, band_lo=0.045, band_hi=0.08, recess=0.004)
# trash can between the 'curb' spectator (z -4.6) and the street lamp (z -6.8)
CAN = dict(pos=(-1.78, -5.75), r0=0.235, r1=0.262, h=0.70, yaw=20.0)
BAGS = [dict(pos=(-1.52, -6.2), r=0.25, h=0.42, yaw=30.0, seed=3),
        dict(pos=(-2.12, -6.05), r=0.22, h=0.36, yaw=-50.0, seed=7)]


def roty(deg):
    a = math.radians(deg)
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]], np.float64)


def _gp(name, G, kind, obj, atlas, density=1.0, flip=False, closed_u=False, rot_ok=True):
    G = np.asarray(G, np.float64)
    nv, nu = G.shape[:2]
    if closed_u:
        G = np.concatenate([G, G[:, :1]], 1)
        nu += 1
    F = grid_faces(nv, nu, flip=flip)
    return Part(name, G.reshape(-1, 3), F, grid_uv(G), kind=kind, atlas=atlas, obj=obj, density=density,
                rot_ok=rot_ok)


def _gp_loop(name, G, kind, obj, atlas, density=1.0, flip=False, nsplit=2, start=0):
    """Closed-u grid split into nsplit open strips (seams at loop index start + k*n/nsplit)."""
    G = np.asarray(G, np.float64)
    n = G.shape[1]
    G = np.roll(G, -start, axis=1)
    G = np.concatenate([G, G[:, :1]], 1)
    cuts = [round(k * n / nsplit) for k in range(nsplit + 1)]
    return [_gp('%s_%d' % (name, k), G[:, cuts[k]:cuts[k + 1] + 1], kind, obj, atlas, density, flip=flip)
            for k in range(nsplit)]


def place(parts, pos_xz, y, yaw):
    R = roty(yaw)
    t = np.array([pos_xz[0], y, pos_xz[1]])
    for p in parts:
        p.V = p.V @ R.T + t
    return parts


# ----------------------------------------------------------------------------- milk crate

def rounded_rect(ax, az, r, cuts_x=(), cuts_z=(), n_fill=4, n_corner=5):
    """Closed loop (x, z) around a rounded rectangle (half extents ax, az, corner radius r); angles run
    from +x toward +z. Straight sides get n_fill even samples plus +-cuts (measured from the side
    centre) so panel edges land on vertices."""
    hx, hz = ax - r, az - r

    def side(L, cuts):
        s = set(np.round(np.linspace(-L, L, n_fill + 2)[1:-1], 6).tolist())
        for c in cuts:
            if c < L - 1e-4:
                s.add(round(c, 6))
                s.add(round(-c, 6))
        return sorted(s)

    pts = []
    for k, (cx, cz, a0) in enumerate(((hx, hz, 0), (-hx, hz, 90), (-hx, -hz, 180), (hx, -hz, 270))):
        for i in range(n_corner):
            a = math.radians(a0 + 90 * i / (n_corner - 1))
            pts.append((cx + r * math.cos(a), cz + r * math.sin(a)))
        if k == 0:
            pts += [(x, az) for x in side(hx, cuts_x)[::-1]]
        elif k == 1:
            pts += [(-ax, z) for z in side(hz, cuts_z)[::-1]]
        elif k == 2:
            pts += [(x, -az) for x in side(hx, cuts_x)]
        else:
            pts += [(ax, z) for z in side(hz, cuts_z)]
    return np.array(pts)


def crate_flare(y, H):
    """Stackable crates flare toward the open end (here the bottom)."""
    return 1.0 + 0.018 * (1 - y / H)


def crate_parts():
    """Upside-down crate (art/02): outer walls with a recessed lattice panel framed by corner posts
    and top/bottom bands, an inner skin, the grid top (old base) and the ground rim."""
    c = CRATE
    ax, az, r, t = c['ax'], c['az'], c['r'], c['wall']
    H = c['top'] - SIDEWALK_Y
    post, bl, bh, rec = c['post'], c['band_lo'], c['band_hi'], c['recess']
    cx_ = (ax - post, ax - post - 0.005)
    cz_ = (az - post, az - post - 0.005)
    loop = rounded_rect(ax, az, r, cx_, cz_)
    loop_in = rounded_rect(ax - t, az - t, max(r - t, 0.006), cx_, cz_)
    ys = [0.0, 0.006, 0.03, bl, bl + 0.005, 0.12, 0.19, H - bh - 0.005, H - bh, H - 0.035, H - 0.012, H - 0.003, H]
    # panel (recessed) vertices: on a straight side, inside the posts, between the bands
    on_z = np.abs(np.abs(loop[:, 1]) - az) < 1e-6
    on_x = np.abs(np.abs(loop[:, 0]) - ax) < 1e-6
    along = np.where(on_z, np.abs(loop[:, 0]), np.abs(loop[:, 1]))
    half = np.where(on_z, ax, az)
    in_panel = (on_z | on_x) & (along <= half - post - 0.005 + 1e-6)
    nrm = np.zeros((len(loop), 2))
    nrm[on_z, 1] = np.sign(loop[on_z, 1])
    nrm[on_x, 0] = np.sign(loop[on_x, 0])
    rows, rows_in = [], []
    for y in ys:
        k = crate_flare(y, H)
        rr = 1.0 if y < H - 0.012 else 1.0 - 0.06 * (y - (H - 0.012)) / 0.012
        xz = loop * k * rr
        if bl + 0.005 - 1e-6 <= y <= H - bh - 0.005 + 1e-6:
            xz = xz - (rec * in_panel)[:, None] * nrm
        rows.append(np.stack([xz[:, 0], np.full(len(loop), y), xz[:, 1]], -1))
    for y in ys[:-2]:
        k = crate_flare(y, H)
        rows_in.append(np.stack([loop_in[:, 0] * k, np.full(len(loop_in), min(y, H - t)), loop_in[:, 1] * k], -1))
    parts = []
    parts += _gp_loop('crate_wall', np.array(rows), 'crate', 'crate', 'crate', 1.0, flip=True)
    parts += _gp_loop('crate_wall_in', np.array(rows_in), 'crate_in', 'crate', 'crate', 0.5, flip=False)
    # grid top (the crate's base) and its underside; corners pulled inside the rounded outline
    n = 9
    us = np.linspace(-1, 1, n)
    U, V = np.meshgrid(us, us)
    hx, hz = ax * 0.94 - 0.004, az * 0.94 - 0.004
    top = np.stack([U * hx, np.full_like(U, H), -V * hz], -1)
    rc = r * 0.94 - 0.004
    for (i, j) in ((0, 0), (0, n - 1), (n - 1, 0), (n - 1, n - 1)):
        x, z = top[i, j, 0], top[i, j, 2]
        top[i, j, 0] = np.sign(x) * (hx - rc * (1 - math.sqrt(0.5)))
        top[i, j, 2] = np.sign(z) * (hz - rc * (1 - math.sqrt(0.5)))
    sq = np.maximum(np.abs(U), np.abs(V))
    top[..., 1] -= 0.004 * (1 - sq ** 2)          # sags a little under the cat
    parts.append(_gp('crate_top', top, 'crate_top', 'crate', 'crate', 1.0, flip=False, rot_ok=False))
    und = np.stack([U * (ax - t) * 0.98, np.full_like(U, H - t), -V * (az - t) * 0.98], -1)
    parts.append(_gp('crate_top_in', und, 'crate_in', 'crate', 'crate', 0.5, flip=True))
    # cap: the rounded shoulder ring down onto the grid's outline
    ring_o = rows[-1]
    ring_t = []
    for (x, y, z) in ring_o:
        s = max(abs(x) / hx, abs(z) / hz)
        ring_t.append((x / s, H, z / s) if s > 1 else (x, H, z))
    cap = np.stack([ring_o, np.array(ring_t)], 0)
    parts += _gp_loop('crate_cap', cap, 'crate', 'crate', 'crate', 0.6, flip=True)
    rim = np.stack([np.array(rows_in[0]), np.array(rows[0])], 0)
    parts += _gp_loop('crate_rim', rim, 'crate_in', 'crate', 'crate', 0.3, flip=True)
    return place(parts, CRATE['pos'], SIDEWALK_Y, CRATE['yaw'])


# ----------------------------------------------------------------------------- trash can

def lathe(name, prof, n, kind, obj, atlas, density=1.0, flip=False, dents=(), split=0):
    """prof: [(radius, y)] bottom->top. Returns a closed-u grid part around +y."""
    ang = np.linspace(0, 2 * np.pi, n, endpoint=False)
    rows = []
    for (r, y) in prof:
        rows.append(np.stack([r * np.cos(ang), np.full(n, y), -r * np.sin(ang)], -1))
    G = np.array(rows)
    for (a0, y0, rad, dep) in dents:
        d = np.array([math.cos(a0), 0, -math.sin(a0)])
        P = G.copy()
        c = d * prof[0][0] + np.array([0, y0, 0])
        q = np.linalg.norm(P - c, axis=-1) / rad
        f = np.where(q < 1, (1 - q * q) ** 2, 0.0)
        radial = np.stack([np.cos(ang), np.zeros(n), -np.sin(ang)], -1)[None]
        G = G - f[..., None] * radial * dep
    if split:
        return _gp_loop(name, G, kind, obj, atlas, density, flip=flip, nsplit=split, start=n // 4)
    return _gp(name, G, kind, obj, atlas, density, flip=flip, closed_u=True)


def trashcan_parts():
    c = CAN
    r0, r1, h = c['r0'], c['r1'], c['h']
    prof = [(r0 - 0.012, 0.0), (r0, 0.012), (r0 + 0.002, 0.03)]
    for band in (0.17, 0.35, 0.53):
        for dy, dr in ((-0.025, 0.0), (-0.012, 0.007), (0.0, 0.009), (0.012, 0.007), (0.025, 0.0)):
            y = band + dy
            prof.append((r0 + (r1 - r0) * y / h + dr, y))
    prof += [(r1 - 0.002, h - 0.03), (r1, h - 0.012), (r1 + 0.008, h - 0.006), (r1 + 0.009, h), (r1 - 0.004, h)]
    dents = [(0.6, 0.30, 0.13, 0.022), (2.4, 0.55, 0.10, 0.014), (4.2, 0.12, 0.09, 0.012)]
    body = lathe('can_body', prof, 28, 'galv', 'trashcan', 'props', 1.25, flip=False, dents=dents, split=2)
    inner = lathe('can_inner', [(r1 - 0.006, h), (r1 - 0.008, h - 0.20)], 28, 'galv_in', 'trashcan', 'props', 0.3,
                  flip=False)
    # lid: shallow dome sitting askew, with a handle bar
    lid_prof = [(r1 + 0.02, -0.01), (r1 + 0.022, 0.0), (r1 + 0.012, 0.012), (r1 * 0.8, 0.035), (r1 * 0.45, 0.055),
                (0.04, 0.062), (0.0, 0.063)]
    lid = lathe('can_lid', lid_prof, 28, 'galv', 'trashcan', 'props', 0.9, flip=False)
    lid_u = lathe('can_lid_u', [(0.0, 0.0), (r1 + 0.02, -0.01)], 28, 'galv_in', 'trashcan', 'props', 0.2, flip=False)
    handle = []
    for sgn in (-1, 1):
        handle.append(np.array([[sgn * 0.07, 0.064, -0.012], [sgn * 0.07, 0.064, 0.012], [sgn * 0.06, 0.095, 0.012],
                                [sgn * 0.06, 0.095, -0.012]]))
    hb = np.array([[-0.06, 0.095, -0.012], [0.06, 0.095, -0.012], [0.06, 0.095, 0.012], [-0.06, 0.095, 0.012]])
    hparts = [Part('can_handle_a', handle[0], [(0, 1, 2, 3)], kind='galv', atlas='props', obj='trashcan', density=0.5),
              Part('can_handle_b', handle[1], [(3, 2, 1, 0)], kind='galv', atlas='props', obj='trashcan', density=0.5),
              Part('can_handle_t', hb, [(3, 2, 1, 0)], kind='galv', atlas='props', obj='trashcan', density=0.5)]
    # the handle is a thin strap: give it a back side
    hparts += [Part(p.name + '_b', p.V.copy(), [tuple(reversed(f)) for f in p.F], kind='galv', atlas='props',
                    obj='trashcan', density=0.3) for p in list(hparts)]
    lid_parts = [lid, lid_u] + hparts
    # tilt the lid (ajar) and drop it onto the rim
    tilt = math.radians(7.0)
    Rt = np.array([[1, 0, 0], [0, math.cos(tilt), -math.sin(tilt)], [0, math.sin(tilt), math.cos(tilt)]])
    for p in lid_parts:
        p.V = p.V @ Rt.T + np.array([0.015, h - 0.004, 0.01])
    parts = body + [inner] + lid_parts
    return place(parts, c['pos'], SIDEWALK_Y, c['yaw'])


# ----------------------------------------------------------------------------- trash bags

def bag_parts(b, obj='props_litter'):
    rng = np.random.default_rng(b['seed'])
    nu, nv = 22, 13
    th = np.linspace(0, 2 * np.pi, nu, endpoint=False)
    ph = np.linspace(0.0, np.pi, nv)
    TH, PH = np.meshgrid(th, ph)
    r, h = b['r'], b['h']
    x = np.sin(PH) * np.cos(TH)
    z = -np.sin(PH) * np.sin(TH)
    y = -np.cos(PH)
    lump = np.zeros_like(x)
    for _ in range(14):
        d = rng.normal(size=3)
        d /= np.linalg.norm(d)
        k = rng.uniform(0.06, 0.17)
        lump += k * np.clip(x * d[0] + y * d[1] + z * d[2], 0, 1) ** 4
    # creases where the bag is pulled tight around its contents
    lump -= 0.035 * np.abs(np.sin(TH * 3 + PH * 2.0 + rng.uniform(0, 6))) ** 6
    R = r * (1 + lump - 0.04)
    X = x * R
    Z = z * R
    Y = (y + 1) * 0.5 * h * (1 + 0.5 * lump)
    # slump: wider low, flat on the ground
    w = 1 + 0.25 * np.clip(1 - Y / h, 0, 1) ** 2
    X *= w
    Z *= w
    Y = np.maximum(Y, 0.0) + 0.002
    # neck + knot at the top
    neck = np.clip((Y - 0.86 * h) / (0.14 * h), 0, 1)
    X *= (1 - 0.7 * neck)
    Z *= (1 - 0.7 * neck)
    Y = Y - 0.25 * h * neck * 0.3
    G = np.stack([X, Y, Z], -1)
    parts = _gp_loop('bag%d' % b['seed'], G, 'bag', obj, 'props', 0.6, flip=False)
    # knot ears
    top = np.array([0.0, Y.max(), 0.0])
    for k in range(2):
        a = rng.uniform(0, 2 * np.pi)
        d = np.array([math.cos(a), 0.6, -math.sin(a)])
        d /= np.linalg.norm(d)
        side = np.cross(d, [0, 1, 0])
        side /= np.linalg.norm(side) + 1e-9
        L = rng.uniform(0.07, 0.11)
        quad = np.array([top - side * 0.02, top + side * 0.02, top + d * L + side * 0.012, top + d * L - side * 0.012])
        parts.append(Part('bag%d_ear%d' % (b['seed'], k), quad, [(0, 1, 2, 3)], kind='bag', atlas='props', obj=obj,
                          density=0.5))
        parts.append(Part('bag%d_earb%d' % (b['seed'], k), quad[::-1].copy(), [(0, 1, 2, 3)], kind='bag', atlas='props',
                          obj=obj, density=0.3))
    return place(parts, b['pos'], SIDEWALK_Y, b['yaw'])


# ----------------------------------------------------------------------------- gutter litter

def cup_parts(pos, yaw, obj='props_litter'):
    """Paper coffee cup on its side in the gutter (street level)."""
    prof = [(0.026, 0.0), (0.028, 0.004), (0.040, 0.085), (0.042, 0.088), (0.039, 0.090)]
    ang = np.linspace(0, 2 * np.pi, 14, endpoint=False)
    rows = [np.stack([np.full(14, y), r * np.cos(ang), -r * np.sin(ang)], -1) for (r, y) in prof]
    G = np.array(rows)
    G[..., 1] += 0.040                 # lying on its side, axis along x
    G[..., 1] *= 0.88                  # a little squashed
    parts = [_gp('cup', G, 'cup', obj, 'props', 1.2, flip=True, closed_u=True)]
    return place(parts, pos, 0.0, yaw)


def wad_parts(pos, r, seed, obj='props_litter', kind='wad'):
    rng = np.random.default_rng(seed)
    nu, nv = 9, 6
    th = np.linspace(0, 2 * np.pi, nu, endpoint=False)
    ph = np.linspace(0.15, np.pi - 0.1, nv)
    TH, PH = np.meshgrid(th, ph)
    x = np.sin(PH) * np.cos(TH)
    z = -np.sin(PH) * np.sin(TH)
    y = -np.cos(PH)
    R = r * (1 + 0.28 * rng.uniform(-1, 1, x.shape))
    G = np.stack([x * R, (y + 1) * R * 0.8, z * R], -1)
    return place([_gp('wad%d' % seed, G, kind, obj, 'props', 1.0, flip=False, closed_u=True)], pos, 0.0,
                 rng.uniform(0, 360))


def flat_can_parts(pos, yaw, obj='props_litter'):
    """Crushed soda can (plain red, no brand), flattened on the asphalt."""
    ang = np.linspace(0, 2 * np.pi, 12, endpoint=False)
    xs = np.linspace(-0.06, 0.06, 6)
    rows = []
    for x in xs:
        pinch = 0.55 + 0.45 * abs(x) / 0.06
        rows.append(np.stack([np.full(12, x), 0.012 + 0.010 * np.sin(ang) * pinch, 0.033 * np.cos(ang)], -1))
    G = np.array(rows)
    return place([_gp('sodacan', G, 'soda', obj, 'props', 1.2, flip=True, closed_u=True)], pos, 0.0, yaw)


def litter_parts():
    gx = CURB_X + 0.12          # gutter, just off the curb face on the street
    parts = []
    parts += cup_parts((gx + 0.05, -3.35), 70.0)
    parts += wad_parts((gx + 0.02, -4.05), 0.035, 11)
    parts += flat_can_parts((gx + 0.10, -5.05), -35.0)
    parts += wad_parts((gx + 0.06, -6.35), 0.03, 12)
    parts += wad_parts((-1.62, -5.32), 0.032, 13)           # on the sidewalk by the trash can (sidewalk height)
    parts[-1].V[:, 1] += SIDEWALK_Y
    return parts


def build():
    parts = crate_parts() + trashcan_parts()
    for b in BAGS:
        parts += bag_parts(b)
    parts += litter_parts()
    return parts


DECALS = [('crate', (-3.10, -1.85), (-3.0, -1.66)), ('can', (-3.45, -1.16), (-6.56, -3.95))]


def decal_parts():
    """Two contact-shadow patches on the sidewalk, stretched toward -x/+z where the 21 deg sun throws
    the shadows: under the crate, and under the can + bags. (name, (x0, x1), (z0, z1))."""
    out = []
    for name, (x0, x1), (z0, z1) in DECALS:
        x1 = min(x1, CURB_X - 0.01)              # stay on the sidewalk top
        xs = np.linspace(x0, x1, 10)
        zs = np.linspace(z0, z1, 12)[::-1]
        X, Z = np.meshgrid(xs, zs)
        G = np.stack([X, np.full_like(X, SIDEWALK_Y + 0.003), Z], -1)
        out.append(_gp('shadow_' + name, G, 'shadow', 'props_shadow', 'decal', 1.0, flip=False, rot_ok=False))
    return out
