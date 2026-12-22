"""Cardboard box pile beside the sedan (art/06), plus a tin can and a crumpled newspaper.

glTF coordinates, metres. Every box is built in its own frame (origin = centre of the face that
rests on the ground, +Y up, printed front = +Z) and then placed with a yaw inside the pile frame
(layout.boxes.pos / yawDeg). boxes.py gives each box object that frame as its pivot.

Boxes are not cuboids: panels bulge, edges are rounded, corners are crushed, folds dent the
faces and the open box has 4 mm walls, a rim and four flaps hanging at different angles.
"""
import math

import numpy as np

from cbp import LAYOUT, Part, grid_faces, grid_uv

PILE = LAYOUT['boxes']
PILE_POS = np.array(PILE['pos'], np.float64)
PILE_YAW = PILE['yawDeg']
T_WALL = 0.0045            # corrugated board thickness
N_IN = (20, 16)            # interior samples per face (bake mesh; boxes.py decimates for export)


def roty(deg):
    a = math.radians(deg)
    c, s = math.cos(a), math.sin(a)
    # three.js rotation.y: x' = x c + z s, z' = -x s + z c
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]], np.float64)


def rotz(deg):
    a = math.radians(deg)
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]], np.float64)


def rotx(deg):
    a = math.radians(deg)
    c, s = math.cos(a), math.sin(a)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]], np.float64)


class BoxSpec:
    """name, size (w, d, h), pile-local (x, z), yaw, open?, label id, lying (roll deg about z),
    dents [(local point, inward dir, radius, depth)], folds [(face, (u0, v0, u1, v1) in 0..1, depth)]."""

    def __init__(self, name, size, at, yaw, label, open_=False, roll=0.0, y0=0.0, dents=(), folds=(),
                 flaps=None, sag=0.012, bulge=0.010, density=1.0, crush=()):
        self.name, self.size, self.at, self.yaw, self.label = name, size, at, yaw, label
        self.open, self.roll, self.y0 = open_, roll, y0
        self.dents, self.folds = list(dents), list(folds)
        self.crush = list(crush)      # [(corner, inward dir, depth)]: corner flattened into a creased facet
        self.flaps = flaps or {}
        self.sag, self.bulge, self.density = sag, bulge, density


W1, D1, H1 = 0.56, 0.40, 0.38
W2, D2, H2 = 0.52, 0.42, 0.40
W3, D3, H3 = 0.38, 0.30, 0.27
W4, D4, H4 = 0.46, 0.34, 0.32
W5, D5, H5 = 0.30, 0.24, 0.22

BOXES = [
    # the open MARLIN DELI box, printed face toward the koBoxes camera (art/06)
    BoxSpec('box_1', (W1, D1, H1), (-0.10, 0.20), 30.0, 'marlin', open_=True,
            flaps={'front': 28.0, 'back': 22.0, 'left': 74.0, 'right': 118.0},
            crush=[((W1 / 2, H1, D1 / 2), (-0.45, -0.80, -0.40), 0.034)],
            dents=[((W1 / 2 - 0.03, H1 - 0.05, D1 / 2 - 0.02), (-0.5, -0.8, -0.3), 0.10, 0.008),
                   ((-W1 / 2, 0.05, D1 / 2), (0.7, 0, -0.7), 0.08, 0.012)],
            folds=[('left', (0.15, 0.20, 0.85, 0.75), 0.006), ('front', (0.08, 0.95, 0.30, 0.55), 0.004)],
            bulge=0.008, density=1.25),
    # closed produce box, taped, at the back of the pile
    BoxSpec('box_2', (W2, D2, H2), (-0.40, -0.30), -4.0, 'produce',
            dents=[((W2 / 2, H2, -D2 / 2), (-0.6, -0.7, 0.4), 0.10, 0.020)],
            folds=[('front', (0.62, 0.0, 0.90, 0.9), 0.005), ('right', (0.0, 0.62, 1.0, 0.46), 0.004)],
            sag=0.016, density=1.0),
    # smaller FRAGILE box stacked on box_2, skewed
    BoxSpec('box_3', (W3, D3, H3), (-0.36, -0.33), 17.0, 'fragile', y0=H2 - 0.012,
            dents=[((-W3 / 2, H3, D3 / 2), (0.6, -0.7, -0.4), 0.07, 0.014)],
            folds=[('front', (0.1, 0.3, 0.9, 0.42), 0.003)], sag=0.010, density=1.0),
    # knocked onto its side, crushed corner where something heavy landed
    BoxSpec('box_4', (W4, D4, H4), (0.58, -0.36), 52.0, 'marlin_small', roll=90.0,
            crush=[((W4 / 2, H4, D4 / 2), (-0.55, -0.60, -0.58), 0.052)],
            dents=[((W4 / 2 - 0.05, H4 - 0.05, D4 / 2 - 0.04), (-0.6, -0.6, -0.5), 0.12, 0.010),
                   ((0.0, H4, 0.0), (0, -1, 0), 0.16, 0.014)],
            folds=[('top', (0.2, 0.1, 0.7, 0.9), 0.006), ('front', (0.0, 0.3, 1.0, 0.7), 0.005)],
            sag=0.006, density=0.9),
    # small napkin box tossed on top of the knocked-over box_4 (clear of the sedan's front wheel)
    BoxSpec('box_5', (W5, D5, H5), (0.60, -0.37), 74.0, 'paper', y0=W4 - 0.014,
            dents=[((W5 / 2, H5, D5 / 2), (-0.6, -0.6, -0.5), 0.06, 0.012)],
            folds=[('front', (0.3, 1.0, 0.55, 0.0), 0.003)], sag=0.008, bulge=0.006, density=1.0),
]

# litter (pile-local): tin can lying on its side, crumpled newspaper
CAN = dict(at=(0.42, 0.58), yaw=-63.0, r=0.0375, h=0.112)
PAPER = dict(at=(-0.25, 0.72), yaw=25.0, size=(0.36, 0.27))


# ----------------------------------------------------------------------------- frames

def box_frame(b):
    """(R, t): box-local -> world. Pivot = centre of the ground contact face."""
    R_pile = roty(PILE_YAW)
    R = R_pile @ roty(b.yaw)
    lx, lz = b.at
    t = PILE_POS + R_pile @ np.array([lx, b.y0, lz])
    return R, t


def litter_frame(at, yaw):
    R_pile = roty(PILE_YAW)
    R = R_pile @ roty(yaw)
    t = PILE_POS + R_pile @ np.array([at[0], 0.0, at[1]])
    return R, t


# ----------------------------------------------------------------------------- rounded panel grids

def _ticks(n_in, r_frac, n_round=3):
    """Parameter samples in [-1, 1]: dense in the rounded border zone (width r_frac), coarse inside."""
    inner = np.linspace(-1 + r_frac, 1 - r_frac, n_in)
    lo = -1 + r_frac * np.linspace(0, 1, n_round + 1)[:-1]
    hi = 1 - r_frac * np.linspace(0, 1, n_round + 1)[:-1][::-1]
    return np.unique(np.round(np.concatenate([lo, inner, hi]), 9))


FACES = {
    # name: (normal, u axis, v axis) in box-local frame (unrolled box: front = +z)
    'front': ((0, 0, 1), (1, 0, 0), (0, 1, 0)),
    'back': ((0, 0, -1), (-1, 0, 0), (0, 1, 0)),
    'right': ((1, 0, 0), (0, 0, -1), (0, 1, 0)),
    'left': ((-1, 0, 0), (0, 0, 1), (0, 1, 0)),
    'top': ((0, 1, 0), (1, 0, 0), (0, 0, -1)),
    'bottom': ((0, -1, 0), (1, 0, 0), (0, 0, 1)),
}


def rounded_point(q, half, r):
    """Map points q on the surface of a box (half extents, centred) to a rounded box of radius r."""
    inner = half - r
    c = np.clip(q, -inner, inner)
    d = q - c
    n = np.linalg.norm(d, axis=-1, keepdims=True)
    return c + d / np.maximum(n, 1e-12) * r, d / np.maximum(n, 1e-12)


def face_grid(face, half, r, n_in=(5, 5), extra=None):
    """Grid (nv, nu, 3) for one face of a rounded box centred at 0, plus surface normals."""
    nrm, ua, va = (np.array(a, np.float64) for a in FACES[face])
    hu = abs(ua @ half)
    hv = abs(va @ half)
    hn = abs(nrm @ half)
    us = _ticks(n_in[0], min(0.45, r / hu * 1.0))
    vs = _ticks(n_in[1], min(0.45, r / hv * 1.0))
    U, V = np.meshgrid(us, vs)
    q = U[..., None] * hu * ua + V[..., None] * hv * va + hn * nrm
    p, n = rounded_point(q, half, r)
    return p, n, U, V


def flap_slab(name, w, h, t, hinge_c, axis_u, out_n, angle, bend, kind, obj, density, label=None, kink=0.0, fk=0.5,
              twist=0.0):
    """A flap: hinged at hinge_c along axis_u, rising along +y when angle = 0, rotated outward
    (toward out_n) by angle degrees, bent (curling) toward its tip and folded once along a
    crease at fraction fk of its height by kink degrees (two flat segments, like a flap that has
    been folded back). twist (deg) skews the crease so it is not parallel to the hinge.
    Two faces + edge strips. Returns parts."""
    nu = 7
    us = np.linspace(-w / 2, w / 2, nu)
    vs = np.unique(np.concatenate([np.linspace(0, h, 7), [fk * h - 0.003, fk * h + 0.003]]))
    nv = len(vs)
    Uu, Vv = np.meshgrid(us, vs)
    a = math.radians(angle)
    parts = []
    au = np.asarray(axis_u, np.float64)
    on = np.asarray(out_n, np.float64)
    up = np.array([0.0, 1.0, 0.0])

    def place(off_n):
        # flap direction rotates from up toward out_n; slight bend toward its tip
        frac = Vv / h
        # crease line skewed across the flap: its height fraction varies along u
        fku = fk + math.tan(math.radians(twist)) * (Uu / max(h, 1e-6)) * 0.5
        fold = np.clip((frac - fku) / 0.03 + 0.5, 0, 1)
        ang = a + math.radians(bend) * frac ** 1.5 + math.radians(kink) * fold
        dirv = np.cos(ang)[..., None] * up + np.sin(ang)[..., None] * on
        # accumulate along v with the bending direction (integrate)
        P = np.zeros(Uu.shape + (3,))
        for i in range(1, nv):
            P[i] = P[i - 1] + dirv[i - 1] * (vs[i] - vs[i - 1])
        nrm = np.cross(au, dirv)            # outer side of the flap
        nrm /= np.linalg.norm(nrm, axis=-1, keepdims=True)
        return hinge_c + Uu[..., None] * au + P + nrm * off_n

    outer = place(t * 0.5)
    inner = place(-t * 0.5)
    # orientation: outer face normal must point away from the box (toward on at angle 90)
    parts.append(_grid_part(name + '_o', outer, kind, obj, density, flip=False))
    parts.append(_grid_part(name + '_i', inner, kind + '_in', obj, density * 0.8, flip=True))
    # tip edge + side edges (corrugated board edges)
    tip = np.stack([outer[-1], inner[-1]], 0)
    parts.append(_grid_part(name + '_tip', tip, 'board_edge', obj, density * 0.6, flip=False))
    for side, j in (('l', 0), ('r', -1)):
        strip = np.stack([outer[:, j], inner[:, j]], 1)
        parts.append(_grid_part(name + '_e' + side, strip, 'board_edge', obj, density * 0.6, flip=(j == 0)))
    return parts


def _grid_part(name, G, kind, obj, density, flip=False, rot_ok=True):
    G = np.asarray(G, np.float64)
    nv, nu = G.shape[:2]
    F = grid_faces(nv, nu, flip=flip)
    return Part(name, G.reshape(-1, 3), F, grid_uv(G), kind=kind, atlas='boxes', obj=obj, density=density,
                rot_ok=rot_ok)


def apply_deform(P, b, faceN=None):
    """Dents (crushed corners) on box-local points P (..., 3), box sized b.size (base at y=0)."""
    w, d, h = b.size
    out = P.copy()
    for (c, inward, dep) in getattr(b, 'crush', ()):
        # crushed corner: everything beyond a plane dep inside the corner is pushed onto it (a flat
        # facet with crisp creases where it meets the faces), lightly wrinkled
        c = np.asarray(c, np.float64)
        iv = np.asarray(inward, np.float64)
        iv = iv / np.linalg.norm(iv)
        k = np.clip(dep - (out - c) @ iv, 0, None)
        wr = 0.0022 * np.sin(out @ np.array([61.0, 37.0, 47.0])) * np.minimum(k / 0.012, 1.0)
        out = out + (k + wr)[..., None] * iv
    for (c, inward, rad, dep) in b.dents:
        c = np.asarray(c, np.float64)
        iv = np.asarray(inward, np.float64)
        iv = iv / np.linalg.norm(iv)
        q = np.linalg.norm(P - c, axis=-1) / rad
        f = np.where(q < 1, (1 - q * q) ** 2, 0.0)
        out = out + f[..., None] * iv * dep
    return out


def fold_disp(U, V, folds, face):
    """Shallow crease lines across a face (U, V in 0..1). Returns inward displacement (m)."""
    d = np.zeros(U.shape)
    for (fc, (u0, v0, u1, v1), dep) in folds:
        if fc != face:
            continue
        a = np.array([u0, v0])
        bb = np.array([u1, v1])
        ab = bb - a
        L = np.linalg.norm(ab)
        t = np.clip(((U - a[0]) * ab[0] + (V - a[1]) * ab[1]) / (L * L), 0, 1)
        px = a[0] + t * ab[0] - U
        py = a[1] + t * ab[1] - V
        dist = np.hypot(px, py)
        d = d + dep * np.maximum(0, 1 - dist / 0.09) ** 1.6 * np.sin(np.pi * t) ** 0.5
    return d


def box_parts(b):
    """All parts of one box in box-local coordinates (before roll: lying boxes get rolled here)."""
    w, d, h = b.size
    half = np.array([w / 2, h / 2, d / 2])
    r = 0.010 if not b.open else 0.006
    parts = []
    obj = b.name
    roll = rotz(b.roll) if b.roll else None
    # after a 90 deg roll the box's local -x side rests on the ground: shift so base stays at y=0
    lift = np.array([0.0, h / 2, 0.0])
    if b.roll:
        lift = np.array([0.0, w / 2, 0.0])

    def to_local(P):
        P = P.copy()
        if roll is not None:
            P = P @ roll.T
        return P + lift

    dens = {'front': 1.5, 'right': 1.15, 'top': 1.1, 'left': 0.8, 'back': 0.6, 'bottom': 0.12}
    faces = ['front', 'back', 'right', 'left', 'bottom'] + ([] if b.open else ['top'])
    for f in faces:
        p, n, U, V = face_grid(f, half, r, n_in=N_IN)
        u01 = (U + 1) / 2
        v01 = (V + 1) / 2
        # panel bulge (filled box) / sag of the closed top
        wgt = np.clip(1 - U ** 2, 0, 1) * np.clip(1 - V ** 2, 0, 1)
        if f == 'top':
            p = p - n * (b.sag * wgt)[..., None]
        elif f != 'bottom':
            p = p + n * (b.bulge * wgt)[..., None]
        p = p - n * fold_disp(u01, v01, b.folds, f)[..., None]
        # box-local with base at y=0 (before roll), then dents in that frame
        pl = p + np.array([0.0, h / 2, 0.0])
        pl = apply_deform(pl, b)
        pl = pl - np.array([0.0, h / 2, 0.0])
        G = to_local(pl)
        kind = 'card'
        parts.append(_grid_part('%s_%s' % (b.name, f), G, kind, obj, dens[f] * b.density, rot_ok=False))
        parts[-1].face = f
        parts[-1].box = b.name
    if b.open:
        # inside walls + floor (slightly darker, lower density), rim strips joining outside and inside
        hi = half - np.array([T_WALL, 0, T_WALL])
        for f in ('front', 'back', 'right', 'left'):
            nrm, ua, va = (np.array(a, np.float64) for a in FACES[f])
            hu, hv, hn = abs(ua @ hi), abs(va @ half), abs(nrm @ hi)
            po, _, Uo, Vo = face_grid(f, half, r, n_in=N_IN)
            us = Uo[0]
            vs = np.linspace(-1 + T_WALL / half[1], 1, 5)
            U, V = np.meshgrid(us, vs)
            q = U[..., None] * hu * ua + V[..., None] * hv * va + hn * nrm
            wgt = np.clip(1 - U ** 2, 0, 1) * np.clip(1 - V ** 2, 0, 1)
            q = q + nrm * (b.bulge * 0.8 * wgt)[..., None]
            pl = apply_deform(q + np.array([0, h / 2, 0]), b) - np.array([0, h / 2, 0])
            parts.append(_grid_part('%s_in_%s' % (b.name, f), to_local(pl), 'card_in', obj, 0.55 * b.density,
                                    flip=True, rot_ok=True))
            # rim: outer top edge -> inner top edge (same columns)
            wo = np.clip(1 - Uo[-1] ** 2, 0, 1)
            top_o = po[-1] + nrm * (b.bulge * wo * 0.0)[..., None]
            rim = np.stack([top_o, q[-1]], 0)
            rim = apply_deform(rim + np.array([0, h / 2, 0]), b) - np.array([0, h / 2, 0])
            parts.append(_grid_part('%s_rim_%s' % (b.name, f), to_local(rim), 'board_edge', obj, 0.5,
                                    flip=False))
        # inner floor
        us = np.linspace(-1, 1, 5)
        U, V = np.meshgrid(us, us)
        q = np.stack([U * hi[0], np.full_like(U, -half[1] + T_WALL), -V * hi[2]], -1)
        parts.append(_grid_part('%s_in_floor' % b.name, to_local(q), 'card_in', obj, 0.4 * b.density, flip=False))
        # flaps: hinge on each top edge, width = edge length, height = d/2 (regular slotted carton)
        fh = d / 2 - 0.004
        for f, ang in b.flaps.items():
            nrm, ua, va = (np.array(a, np.float64) for a in FACES[f])
            hu = abs(ua @ half)
            edge_len = 2 * hu - 0.006
            hinge = nrm * (abs(nrm @ half) - T_WALL * 0.5) + np.array([0, half[1], 0])
            bend = {'front': 8.0, 'back': -6.0, 'left': 10.0, 'right': 22.0}[f]
            kink, fk, tw = {'front': (26.0, 0.46, 0.0), 'back': (-16.0, 0.55, 0.0), 'left': (20.0, 0.42, 0.0),
                            'right': (-24.0, 0.50, 0.0)}[f]
            fl = flap_slab('%s_flap_%s' % (b.name, f), edge_len, fh, T_WALL, hinge, ua, nrm, ang, bend, 'flap', obj,
                           0.9 * b.density, kink=kink, fk=fk, twist=tw)
            for p in fl:
                # the flaps follow the crushed corner / dents of the walls they hinge on
                p.V = apply_deform(p.V + np.array([0, h / 2, 0]), b) - np.array([0, h / 2, 0])
                p.V = to_local(p.V)
                p.flap = f
                p.box = b.name
            parts += fl
    for p in parts:
        p.box = b.name
    return parts


def to_world(parts, R, t):
    for p in parts:
        p.V = p.V @ R.T + t
    return parts


# ----------------------------------------------------------------------------- litter

def can_parts():
    """Tin can on its side: body with rolled beads, rims, a lid with a ring; label band kind 'can_label'."""
    r, h = CAN['r'], CAN['h']
    na = 20
    ang = np.linspace(0, 2 * np.pi, na + 1)
    # profile along the axis (x local): (x, radius)
    prof = [(-h / 2, r * 0.90), (-h / 2 + 0.002, r * 0.99), (-h / 2 + 0.006, r), (-h / 2 + 0.012, r * 0.985),
            (-h / 2 + 0.016, r), (h / 2 - 0.016, r), (h / 2 - 0.012, r * 0.985), (h / 2 - 0.006, r),
            (h / 2 - 0.002, r * 0.99), (h / 2, r * 0.90)]
    rows = []
    for (x, rr) in prof:
        rows.append(np.stack([np.full(na + 1, x), rr * np.cos(ang), rr * np.sin(ang)], -1))
    G = np.array(rows)
    # crush: one side pressed in
    dent = np.exp(-((G[..., 0] - 0.01) / 0.03) ** 2) * np.clip(np.cos(ang - 0.6), 0, None) ** 3
    G[..., 1:] *= (1 - 0.18 * dent)[..., None]
    parts = [_grid_part('can_body', G, 'can', 'boxes_litter', 1.6, flip=False)]
    for sgn, nm in ((-1, 'can_end_a'), (1, 'can_end_b')):
        rr = np.linspace(r * 0.90, 0.0, 4)
        rows = [np.stack([np.full(na + 1, sgn * (h / 2 - 0.003 * (i > 0))), q * np.cos(ang), q * np.sin(ang)], -1)
                for i, q in enumerate(rr)]
        parts.append(_grid_part(nm, np.array(rows), 'can_end', 'boxes_litter', 1.2, flip=(sgn < 0)))
    R, t = litter_frame(CAN['at'], CAN['yaw'])
    for p in parts:
        p.V[:, 1] += r * 0.97          # resting on the ground (axis horizontal)
    return to_world(parts, R, t)


def paper_parts():
    """Crumpled newspaper sheet: a folded, wrinkled grid lying on the ground."""
    w, d = PAPER['size']
    nu, nv = 12, 9
    us = np.linspace(-w / 2, w / 2, nu)
    vs = np.linspace(-d / 2, d / 2, nv)
    U, V = np.meshgrid(us, vs)
    rng = np.random.default_rng(5)
    # crumple: sum of random folds + lifted corners
    Y = np.zeros_like(U) + 0.004
    for _ in range(7):
        a = rng.uniform(0, np.pi)
        off = rng.uniform(-0.1, 0.1)
        dist = U * math.cos(a) + V * math.sin(a) - off
        Y += rng.uniform(0.006, 0.016) * np.maximum(0, 1 - np.abs(dist) / rng.uniform(0.03, 0.06))
    corner = np.clip((np.abs(U) / (w / 2)) * (np.abs(V) / (d / 2)), 0, 1) ** 2
    Y += 0.035 * corner * (U > 0) * (V < 0) + 0.02 * corner * (U < 0) * (V > 0)
    # centre fold (newspaper half)
    Y += 0.012 * np.maximum(0, 1 - np.abs(U) / 0.04)
    G = np.stack([U, Y, V], -1)
    top = _grid_part('paper_top', G, 'paper', 'boxes_litter', 1.3, flip=True)
    bot = _grid_part('paper_bot', G - np.array([0, 0.0015, 0]), 'paper', 'boxes_litter', 0.3, flip=False)
    R, t = litter_frame(PAPER['at'], PAPER['yaw'])
    return to_world([top, bot], R, t)


# ----------------------------------------------------------------------------- assembly

def build():
    parts = []
    for b in BOXES:
        R, t = box_frame(b)
        parts += to_world(box_parts(b), R, t)
    parts += can_parts()
    parts += paper_parts()
    return parts


def decal_part(pad=0.55, n=18):
    """Ground contact-shadow plane under the pile (street, y = 3 mm), in world space."""
    R = roty(PILE_YAW)
    # long golden-hour shadows run toward -x / +z (the 0.67 m stack throws ~1.7 m)
    xs = np.linspace(-1.95, 1.05 + pad * 0.3, n)
    zs = np.linspace(-0.95 - pad * 0.3, 1.75, n)
    X, Z = np.meshgrid(xs, zs[::-1])
    L = np.stack([X, np.full_like(X, 0.003), Z], -1)
    G = L @ R.T + PILE_POS
    G[..., 1] = 0.003
    return _grid_part('boxes_shadow', G, 'shadow', 'boxes_shadow', 1.0, flip=False)
