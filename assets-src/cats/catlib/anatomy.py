"""Art-directed signed-distance anatomy of an adult tomcat, placed on the contract joints.

Everything is in contract / glTF model space (metres, +X cat's left, +Y up, +Z forward).
`landmarks()` returns the facial / body frames that the painter, the parts builder, the
weights and the shape keys share, so the eye windows, mouth slot and ears line up with
the separate meshes (eyeballs, lids, teeth) exactly.
"""
import math

import numpy as np

from . import sdf as _sdf
from .sdf import (Capsule, Chisel, Custom, Ellipsoid, Gem, Node, RoundBox, RoundCone, Sphere, TaperPrism, TriPrism,
                  normalize, rot_euler, rot_from_axes)

DEG = math.pi / 180.0


def _mx(p):
    q = np.array(p, np.float64)
    q[0] = -q[0]
    return q


def _sides():
    return ((1.0, "L"), (-1.0, "R"))


def _sx(p, s, w=1.0):
    """(x, y, z) mirrored to side s (x times s), x scaled by w."""
    return np.array([s * w * p[0], p[1], p[2]])


def _tuft(a, b, tip, thick=0.005, rnd=0.0010):
    """A fur tuft: a thin triangular plate through the base points a, b and the tip (art 02 hackles, art 03 cheek
    ruffs, the tufted tail tip). The plate is `thick` + 2 rnd thick across its own plane."""
    a, b, tip = (np.asarray(p, np.float64) for p in (a, b, tip))
    c = (a + b + tip) / 3.0
    u = normalize(b - a)
    n = normalize(np.cross(b - a, tip - a))
    v = np.cross(n, u)
    R = np.stack([u, v, n])
    pts = [tuple(float(q) for q in (R[:2] @ (p - c))) for p in (a, b, tip)]
    return TriPrism(c, R, pts, thick, rnd)


# ----------------------------------------------------------------------------- landmarks

# where the mouth slot's plane passes through the head (the cats3 jaw hinge); see landmarks()
SLOT_HINGE = np.array([0.0, 0.305, 0.232])


def landmarks(J):
    L = {}
    # --- eyes
    r_eye = 0.0158
    L["eye_r"] = r_eye
    L["lid_r"] = r_eye + 0.0005       # lid hugs the eyeball (no visible shelf)
    L["eye_rim"] = r_eye + 0.0021
    for s, side in _sides():
        E = J["eye_" + side].copy()
        n = normalize((s * math.sin(9 * DEG), 0.035, math.cos(9 * DEG)))
        up = normalize(np.array([0.0, 1.0, 0.0]) - n * n[1])
        u = np.cross(up, n) * s  # horizontal, pointing outward (+x for L)
        u = normalize(u)
        L["eye_c_" + side] = E
        L["eye_n_" + side] = n
        L["eye_up_" + side] = up
        L["eye_u_" + side] = u
    # almond window (in the eye tangent plane): half width/height and slant (outer corner up)
    # cats4 (c4-2): a wider, taller almond (15.0 x 8.0 mm before) so the iris reads at phone size; with the lid shells'
    # higher rest edge (parts.lid) Cash's face-off lids (0.40) show 158 mm2 of eye from the front instead of 89
    L["win_a"] = 0.0156
    L["win_b"] = 0.0088
    L["win_tilt"] = 13 * DEG
    L["win_drop"] = -0.0012  # shift the window centre down a touch (heavy upper lid)
    # --- mouth slot: plane through the lips' hinge line, tilted down toward the front. It stays where cats3 cut
    # the mouth (the jaw bone's old rest position, SLOT_HINGE): V2 moved the jaw BONE back and up toward the ear
    # base (cat_contract.json) so the mandible swings like a cat's, without moving the lips, teeth or paint
    H = SLOT_HINGE.copy()
    a = 7.5 * DEG
    n_s = np.array([0.0, math.cos(a), math.sin(a)])
    f_s = np.array([0.0, -math.sin(a), math.cos(a)])
    L["slot_H"] = H
    L["jaw_bone"] = J["jaw"].copy()
    L["slot_n"] = n_s
    L["slot_f"] = f_s
    L["slot_t"] = 0.0030      # thickness (rest gap between the lips)
    L["slot_w"] = 0.0245      # half width of the mouth cavity behind the commissure
    L["slot_back"] = 0.010    # starts this far in front of the hinge
    L["slot_front"] = 0.13
    # in front of the commissure the cut is wider than the muzzle and leaves through its sides (the lip line runs
    # back to the corner), so the open jaw shows the gape from the side (art 02, 03) instead of stretching a fur
    # wall across it; it widens from slot_w to slot_wf between slot_c0 and slot_c1 (the commissure)
    L["slot_wf"] = 0.0420
    L["slot_c0"] = 0.0350
    L["slot_c1"] = 0.0470
    # cats4 (c4-1): the flews. In front of the commissure, outside |x| = slot_fx0, the cut runs down and out (slope
    # slot_slope, at most slot_drop deep: anatomy.slot_drop_at), so the upper lip's sides hang over the outside of the
    # lower lip like a cat's flews and an ajar jaw (Mango's 3 degrees at 4.3-5.5 s) shows a lit lip line from the
    # side instead of the dark gap through the side of the muzzle (the fighters also move the commissure forward:
    # _build_hero_body)
    L["slot_drop"] = 0.0090
    L["slot_fx0"] = 0.0200
    L["slot_slope"] = 0.90
    # --- nose and muzzle
    L["nose_tip"] = np.array([0.0, 0.3295, 0.3105])
    L["nose_pts"] = [(-0.0076, 0.0031), (0.0076, 0.0031), (0.0, -0.0057)]  # nose leather (x, y about nose_tip)
    L["nose_bridge"] = np.array([0.0, 0.352, 0.292])
    L["pad_c_L"] = np.array([0.0156, 0.3080, 0.2945])
    L["pad_c_R"] = _mx(L["pad_c_L"])
    L["chin"] = np.array([0.0, 0.2835, 0.2905])
    L["cheek_L"] = np.array([0.050, 0.312, 0.250])
    L["cheek_R"] = _mx(L["cheek_L"])
    L["brow_L"] = np.array([0.027, 0.3650, 0.2865])
    L["brow_R"] = _mx(L["brow_L"])
    L["mouth_corner_L"] = np.array([0.0370, 0.2993, 0.2756])   # the commissure, where the lip line meets the cheek
    L["mouth_corner_R"] = _mx(L["mouth_corner_L"])
    # --- ears: base frame
    for s, side in _sides():
        B = J["ear_" + side] + np.array([s * 0.0015, -0.0045, 0.002])
        up = normalize((s * math.sin(26 * DEG), math.cos(26 * DEG), -0.06))
        fwd = normalize((s * math.sin(32 * DEG), 0.10, math.cos(32 * DEG)))
        fwd = normalize(fwd - up * float(np.dot(fwd, up)))
        v = np.cross(up, fwd) * s  # lateral in the ear plane, pointing outward
        v = normalize(v)
        L["ear_B_" + side] = B
        L["ear_up_" + side] = up
        L["ear_fwd_" + side] = fwd
        L["ear_v_" + side] = v
    # V3 (art 01: big round heads, ears set at the corners, not tall): the ear 8% shorter and 4% narrower before the
    # head set (headset.py) scales the head 1.10, so it ends 1% taller and 6% wider than V2's on a 10% bigger head
    L["ear_h"] = 0.0530 * EAR_SCALE[0]
    L["ear_pts"] = [(0.0, -0.0246 * EAR_SCALE[1]), (0.0, 0.0298 * EAR_SCALE[1]), (L["ear_h"], -0.0012 * EAR_SCALE[1])]  # (u, v): inner base, outer base, tip
    return L


def ear_frame(L, side):
    """Rows (v, u, w) -> world->local rotation for the ear plate (u up, v outward, w forward)."""
    return np.stack([L["ear_up_" + side], L["ear_v_" + side], L["ear_fwd_" + side]])


# ----------------------------------------------------------------------------- SDF helpers

class Almond(Custom):
    """Almond-shaped prism along the eye normal, carved from the eye centre outward."""

    def __init__(self, L, side, grow=0.0, depth0=-0.0025):
        E = L["eye_c_" + side]
        n, up, u = L["eye_n_" + side], L["eye_up_" + side], L["eye_u_" + side]
        a = L["win_a"] + grow
        b = L["win_b"] + grow
        R = 0.5 * (a * a / b + b)     # vesica circle radius
        c = R - b                     # circle centre offset
        tilt = L["win_tilt"]
        ct, st = math.cos(tilt), math.sin(tilt)
        drop = L["win_drop"]

        def fn(x, y, z):
            dx, dy, dz = x - E[0], y - E[1], z - E[2]
            pu = dx * u[0] + dy * u[1] + dz * u[2]
            pv = dx * up[0] + dy * up[1] + dz * up[2] - drop
            pn = dx * n[0] + dy * n[1] + dz * n[2]
            # slant: outer corner (pu > 0) up
            qu = pu * ct + pv * st
            qv = -pu * st + pv * ct
            # lower lid: a flatter arc that rises toward the outer corner (hard, level-browed stare)
            lower = qv < 0
            qv = np.where(lower, (qv - 0.10 * np.maximum(qu, 0.0)) * 1.12, qv)
            # vesica, pointed ends on the u axis: swap to IQ's (x=|v|, y=|u|)
            px = np.abs(qv)
            py = np.abs(qu)
            bb = math.sqrt(R * R - c * c)
            d_tip = np.sqrt(px * px + (py - bb) ** 2)
            d_arc = np.sqrt((px + c) ** 2 + py * py) - R
            dv = np.where((py - bb) * c > px * bb, d_tip, d_arc)
            return np.maximum(dv, depth0 - pn)

        ext = 0.03
        super().__init__(fn, E - ext, E + ext)


def slot_drop_at(L, x, b):
    """How far the slot's mid-surface steps down (along -slot_n) at lateral x and distance b in front of the hinge
    (cats4, the flews): 0 inside |x| < slot_fx0 and behind the commissure; outside it the cut runs down and out at
    slot_slope (about 42 degrees), to at most slot_drop, so the upper lip's sides hang over the outside of the lower
    lip and the slit between them climbs inward instead of opening sideways."""
    D = L.get("slot_drop", 0.0)
    if not D:
        return np.zeros(np.broadcast(np.asarray(x), np.asarray(b)).shape)
    u = np.maximum(np.abs(np.asarray(x, np.float64)) - L["slot_fx0"], 0.0)
    e = 0.0015
    d = L["slot_slope"] * (np.sqrt(u * u + e * e) - e)
    d = D - np.sqrt((D - np.minimum(d, D)) ** 2 + 1e-8) + 1e-4      # a soft cap at D
    v = np.clip((np.asarray(b, np.float64) - (L["slot_c1"] - 0.001)) / 0.006, 0.0, 1.0)
    return np.maximum(d, 0.0) * (v * v * (3 - 2 * v))


def slot_w_at(L, b):
    """Half width of the mouth slot at distance b in front of the hinge (along slot_f): slot_w behind the
    commissure, slot_wf in front of it (through the sides of the muzzle)."""
    u = np.clip((np.asarray(b, np.float64) - L["slot_c0"]) / (L["slot_c1"] - L["slot_c0"]), 0.0, 1.0)
    return L["slot_w"] + (L["slot_wf"] - L["slot_w"]) * u * u * (3 - 2 * u)


def lip_outline(L, sample, n=56):
    """The head's outline in the mouth slot's plane: (b, x) rows, for each distance b in front of the hinge the
    largest |x| still inside the head just above and just below the cut (the outer edge of the lips), 0 past the
    front of the muzzle. `sample` evaluates the body's signed distance at (N, 3) glTF points. The painter's lip
    band and gum zone follow it (paint.Regions.lip_in)."""
    H, n_s, f_s = L["slot_H"], L["slot_n"], L["slot_f"]
    bs = np.linspace(L["slot_back"], 0.090, n)
    xs = np.linspace(0.0, 0.085, 341)
    out = []
    for b in bs:
        ext = []
        for a in (L["slot_t"] / 2 + 0.0015, -(L["slot_t"] / 2 + 0.0015)):
            Q = H[None, :] + np.outer(xs, (1.0, 0.0, 0.0)) + a * n_s[None, :] + b * f_s[None, :]
            inside = sample(Q) < 0
            ext.append(float(xs[inside].max()) if inside.any() else 0.0)
        out.append((float(b), min(ext)))
    return np.array(out)


class SlotBox(Custom):
    """The mouth slot: a thin rounded cut in the plane through the jaw hinge (landmarks), from slot_back to the
    front, slot_w_at(b) wide: the cavity behind the commissure, the full lip line in front of it."""

    def __init__(self, L, extra_w=0.0, extra_t=0.0):
        self.L = L
        self.t = L["slot_t"] + extra_t
        self.extra_w = extra_w
        H, n_s, f_s = L["slot_H"], L["slot_n"], L["slot_f"]
        z0, z1 = L["slot_back"], L["slot_front"]
        w = L["slot_wf"] + extra_w
        ends = [H + f_s * z0, H + f_s * z1]
        lo = np.min(ends, axis=0) - np.array([w, self.t + L.get("slot_drop", 0.0) + 0.001, self.t])
        hi = np.max(ends, axis=0) + np.array([w, self.t, self.t])
        lo[0], hi[0] = -w, w
        self.bmin, self.bmax = lo, hi

    def dist(self, x, y, z):
        L = self.L
        H, n_s, f_s = L["slot_H"], L["slot_n"], L["slot_f"]
        dx, dy, dz = x - H[0], y - H[1], z - H[2]
        a = dx * n_s[0] + dy * n_s[1] + dz * n_s[2]
        b = dx * f_s[0] + dy * f_s[1] + dz * f_s[2]
        r = self.t / 2
        z0, z1 = L["slot_back"], L["slot_front"]
        W = slot_w_at(L, b) + self.extra_w
        qx = np.abs(x) - (W - r)
        # the flews (landmarks slot_drop): outside slot_fx0 the cut runs down and out (the field keeps its zero set;
        # its slope there only steepens it, which the voxel extraction does not mind)
        qa = np.abs(a + slot_drop_at(L, x, b))
        qb = np.abs(b - (z0 + z1) / 2) - ((z1 - z0) / 2 - r)
        qx, qa, qb = np.broadcast_arrays(qx, qa, qb)
        out = np.sqrt(np.maximum(qx, 0) ** 2 + np.maximum(qa, 0) ** 2 + np.maximum(qb, 0) ** 2)
        return out + np.minimum(np.maximum(np.maximum(qx, qa), qb), 0.0) - r


# ----------------------------------------------------------------------------- ears

class EarPlate(Custom):
    """Cupped triangular plate in the ear frame (u up, v outward, w forward).

    Mid-surface bends forward toward the edges (w_mid = cup * v^2) so the back is convex and
    the front concave; thickness tapers from base to tip and toward the rim.
    """

    def __init__(self, L, side, t_base=0.0118, t_tip=0.0044, cup=10.0, rnd=0.0014):
        B = L["ear_B_" + side]
        Ru, Rv, Rw = L["ear_up_" + side], L["ear_v_" + side], L["ear_fwd_" + side]
        p0, p1, p2 = L["ear_pts"]
        h = L["ear_h"]
        from .sdf import _sd_triangle2d

        def fn(x, y, z):
            dx, dy, dz = x - B[0], y - B[1], z - B[2]
            pu = dx * Ru[0] + dy * Ru[1] + dz * Ru[2]
            pv = dx * Rv[0] + dy * Rv[1] + dz * Rv[2]
            pw = dx * Rw[0] + dy * Rw[1] + dz * Rw[2]
            d2 = _sd_triangle2d(pu, pv, p0, p1, p2)
            tu = np.clip(pu / h, 0.0, 1.0)
            t = t_base + (t_tip - t_base) * tu
            vc = pv - 0.0025
            wmid = cup * vc * vc - 0.0012
            dw = np.abs(pw - wmid) - t / 2
            out = np.sqrt(np.maximum(d2, 0) ** 2 + np.maximum(dw, 0) ** 2)
            inside = np.minimum(np.maximum(d2, dw), 0.0)
            return out + inside - rnd

        ext = 0.06
        super().__init__(fn, B - ext, B + ext)


EAR_SCALE = (0.92, 0.96)   # V3: ear height, base width (see landmarks)


def ear_node(L, side, variant):
    s = 1.0 if side == "L" else -1.0
    R_e = ear_frame(L, side)
    ear = Node("ear_" + side)
    ear.add(EarPlate(L, side, t_base=0.0124, t_tip=0.0058, rnd=0.0018))
    # inner-ear hollow (pink): deep cup that leaves a thick rim around it (art 01)
    eu, ev = EAR_SCALE
    Bc = L["ear_B_" + side] + L["ear_up_" + side] * 0.0234 * eu + L["ear_fwd_" + side] * 0.0101 + L["ear_v_" + side] * 0.0026 * ev
    R_c = np.stack([L["ear_v_" + side], L["ear_up_" + side], L["ear_fwd_" + side]])
    ear.sub(Ellipsoid(Bc, (0.0150 * ev, 0.0272 * eu, 0.0101), R_c), 0.0022)
    if variant == "cash" and side == "L":
        # the ragged double bite out of the outer edge near the tip (art 01); V3: deeper (7.4 / 5.8 mm before), so the
        # notch reads at game framing
        (u0, v0), (u1, v1) = L["ear_pts"][1], L["ear_pts"][2]
        ex, ey = (u1 - u0), (v1 - v0)
        el = math.hypot(ex, ey)
        ex, ey = ex / el, ey / el
        nx, ny = ey, -ex
        if ny < 0:
            nx, ny = -nx, -ny
        for t, depth, half, skew in ((0.56, 0.0100, 0.0052, 0.0012), (0.76, 0.0072, 0.0040, -0.0008)):
            pu, pv = u0 + (u1 - u0) * t, v0 + (v1 - v0) * t
            apex = (pu - nx * depth + ex * skew, pv - ny * depth + ey * skew)
            a1 = (pu + ex * half + nx * 0.005, pv + ey * half + ny * 0.005)
            a2 = (pu - ex * half + nx * 0.005, pv - ey * half + ny * 0.005)
            ear.sub(TriPrism(L["ear_B_" + side], R_e, [apex, a1, a2], 0.04, 0.0), 0.0)
    return ear


# ----------------------------------------------------------------------------- tail curve

TAIL_NAMES = ["tail_1", "tail_2", "tail_3", "tail_4", "tail_5", "tail_6", "tail_tip"]
TAIL_RADII = [0.0262, 0.0242, 0.0218, 0.0190, 0.0160, 0.0128, 0.0084]   # thick root, strong taper


def catmull_rom(P, n_per=6):
    P = [np.asarray(p, np.float64) for p in P]
    ext = [P[0] - (P[1] - P[0])] + P + [P[-1] + (P[-1] - P[-2])]
    out = []
    for i in range(1, len(ext) - 2):
        p0, p1, p2, p3 = ext[i - 1], ext[i], ext[i + 1], ext[i + 2]
        for k in range(n_per):
            t = k / n_per
            t2, t3 = t * t, t * t * t
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    out.append(P[-1])
    return np.array(out)


def tail_curve(J, n_per=5):
    P = [J[n] for n in TAIL_NAMES]
    tip = P[-1] + normalize(P[-1] - P[-2]) * 0.008
    P = P[:-1] + [tip]
    pts = catmull_rom(P, n_per)
    seg = np.linalg.norm(np.diff(pts, axis=0), axis=1)
    s = np.concatenate([[0], np.cumsum(seg)])
    knots = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(np.array(P), axis=0), axis=1))])
    knots = knots / knots[-1] * s[-1]
    rad = np.interp(s, knots, TAIL_RADII)
    return pts, rad


# ----------------------------------------------------------------------------- body

def _paw(paw, c, scale, toe_z, toe_r, toe_dx, toe_y, s, fore=True):
    """Chunky paw: faceted pad block + four faceted toe blocks with grooves between them (art 01/03)."""
    pr = np.array(scale)
    pad_dirs = [(0, 1, 0.15), ((0, -1, 0), 1.0), (1, 0.2, 0), (-1, 0.2, 0), (0, 0.25, 1), (0, 0.3, -1),
                (0.7, 0.6, 0.3), (-0.7, 0.6, 0.3), (0.7, 0.4, -0.6), (-0.7, 0.4, -0.6), (0.6, -0.4, 0.7), (-0.6, -0.4, 0.7)]
    paw.add(Gem(c, pr, dirs=pad_dirs, shrink=0.97, k=0.0012))
    toe_dirs = [(0, 1, 0.35), (0, -1, 0), (1, 0.1, 0), (-1, 0.1, 0), (0, 0.2, 1), (0, 0, -1),
                (0.6, 0.7, 0.4), (-0.6, 0.7, 0.4), (0.55, 0.0, 0.85), (-0.55, 0.0, 0.85), (0, -0.6, 0.8)]
    for dx, fz in toe_dx:
        tc = np.array([c[0] + dx * s, toe_y, toe_z + fz])
        paw.add(Gem(tc, toe_r, dirs=toe_dirs, shrink=0.97, k=0.001), 0.0022)
    # V2: a groove between each pair of toes over the top and the front of the paw (a cat's paw, not a mitt or a
    # fist): a thin blade-shaped dent along the toes, deepest at the front
    for (dx0, fz0), (dx1, fz1) in zip(toe_dx[:-1], toe_dx[1:]):
        gx = c[0] + 0.5 * (dx0 + dx1) * s
        gz = toe_z + 0.5 * (fz0 + fz1)
        paw.sub(Ellipsoid(np.array([gx, toe_y + 0.0062, gz + 0.0030]), (0.0011, 0.0058, toe_r[2] * 1.05),
                          rot_euler(rx=-28.0)), 0.0010)


def build_body(J, variant="base", round_body=0.0, round_head=None, tail_fluff=0.0, hero=False, plush=False):
    """round_body / round_head: softening of the faceted primitives (sdf.ROUND) for the body and the head
    (0 = the authored planes; the hero cats use rounded volumes). tail_fluff: the tail keeps more of its girth
    toward the tip (0 = the authored taper, 1 = the tip radius grows by about 60%; classic anatomy only). hero: the
    lean hero anatomy (_build_hero_body): slim legs, a deep narrow chest, a bushy tail of fur locks, chest and cheek
    ruffs and the hero head. The fight hackles are not part of the surface: build.make_hackle_fins adds fur fins to
    the fighters that the 'hackles' morph raises out of the back."""
    global PLUSH
    try:
        _sdf.ROUND = float(round_body)
        PLUSH = bool(plush)
        return _build_body(J, variant, float(round_body if round_head is None else round_head), float(tail_fluff), bool(hero))
    finally:
        _sdf.ROUND = 0.0
        PLUSH = False


# lean hero tail (art 02, 03, 08): a full brush to the end, the tip rounding off into a short plume
# cats4 (c4-3, art 02): a bigger plume, its volume growing toward the tip (0.0300 ... 0.0495, 0.0460, 0.0345 before)
HERO_TAIL_RADII = [0.0340, 0.0450, 0.0530, 0.0580, 0.0615, 0.0610, 0.0510]
HERO_TAIL_RADII_CATS3 = [0.0300, 0.0385, 0.0450, 0.0490, 0.0495, 0.0460, 0.0345]


def _pl(new, old):
    """cats4 plush fighter value (Mango, Cash) or the cats3 value (cat_base): see PLUSH."""
    return new if PLUSH else old


# set by build_body: the fighters get the cats4 plush body (c4-3); cat_base keeps the cats3 body (the sleeper's curl
# contact, which the ending track measures, does not move)
PLUSH = False


def _hero_torso(hv):
    """Lean torso (art 02, 06, 08): a narrow chest whose keel sits at the elbows, the ribs rising into a tucked
    waist, slim hips under a level back. The rest pose shows the legs from the elbow and the stifle down."""
    torso = Node("torso")
    rib_dirs = [((1, 0.05, 0), 0.985), ((-1, 0.05, 0), 0.985), (0, 1, 0), (0, -1, 0.1), (0, 0.2, 1), (0, 0.2, -1),
                (0.72, 0.7, 0), (-0.72, 0.7, 0), (0.7, -0.7, 0.05), (-0.7, -0.7, 0.05),
                (0.7, 0.1, 0.7), (-0.7, 0.1, 0.7), (0.7, 0.1, -0.7), (-0.7, 0.1, -0.7),
                (0, 0.7, 0.7), (0, 0.7, -0.7), (0, -0.7, 0.7), (0, -0.7, -0.7),
                (0.55, 0.55, 0.62), (-0.55, 0.55, 0.62), (0.55, -0.55, 0.62), (-0.55, -0.55, 0.62),
                (0.55, 0.55, -0.62), (-0.55, 0.55, -0.62), (0.55, -0.55, -0.62), (-0.55, -0.55, -0.62)]
    # V3 (CatBeef-V3 art 01, every cat): a heavy street tom's barrel, broad and deep, its floor low between the
    # elbows (the forelegs show from the elbow down, about a quarter of the shoulder height), a low round belly and
    # a wide croup: the cats4 barrel (0.070 x 0.087 x 0.108 at y 0.211) read as a long tube on stilts
    torso.add(Gem((0, 0.2030, 0.052), (0.0960 * hv, 0.1020, 0.1200), dirs=rib_dirs, shrink=0.965, k=0.002))   # ribs
    # the keel of the chest: deep and narrow between the elbows, its front the breastbone under the throat
    keel = [((1, 0.0, 0), 0.97), ((-1, 0.0, 0), 0.97), (0, -1, 0.05), (0, 0.3, 1), (0, 1, 0), (0, 0, -1),
            (0.7, -0.7, 0.1), (-0.7, -0.7, 0.1), (0.6, -0.45, 0.65), (-0.6, -0.45, 0.65), (0.7, 0.2, 0.7), (-0.7, 0.2, 0.7),
            (0, -0.6, 0.8), (0, -0.7, -0.7)]
    torso.add(Gem((0, 0.1530, 0.142), (0.0660 * hv, 0.0760, 0.0640), dirs=keel, shrink=0.965, k=0.002), 0.026)
    torso.add(Gem((0, 0.2050, -0.066), (0.0800 * hv, 0.0820, 0.1000), dirs=26, shrink=0.965, k=0.002), 0.034)   # belly
    torso.add(Gem((0, 0.1600, -0.098), (0.0560, 0.0420, 0.0700), dirs=14, shrink=0.95, k=0.002), 0.034)      # the low pouch
    torso.add(Gem((0, 0.2280, -0.180), (0.0740 * hv, 0.0620, 0.0860), dirs=rib_dirs, shrink=0.965, k=0.002), 0.032)  # croup
    torso.add(TaperPrism((0, 0.2540, 0.118), (0, 0.2480, -0.212), 0.0400, 0.0340, n=6, up=(0, 1, 0), phase=0.0), 0.024)  # back
    for s, side in _sides():   # the flanks: long, gently flattened sides over the ribs
        torso.sub(Chisel((s * 0.0835 * hv, 0.200, 0.040), (s, 0.06, 0.03), (s * 0.0880 * hv, 0.200, 0.040), (0.016, 0.060, 0.090)), 0.004)
    return torso


def _hero_foreleg(J, s, side, hv, blade=True):
    """Slim foreleg (art 02, 03, 06): shoulder and triceps close to the ribs, a long straight forearm that
    tapers to the wrist, a round paw with four toes. blade: the V2 shoulder-blade ridge (Mango and cat_base; Cash's
    heavier shoulders keep the cats3 line)."""
    sc_top = J["scapula_" + side]
    sh = J["upperarm_" + side]
    el = J["forearm_" + side]
    wr = J["paw_" + side]
    blade_axis = normalize(sh - sc_top)
    R_blade = rot_from_axes(np.array([s, 0.0, 0.0]), -blade_axis)
    leg = Node("fore_" + side)
    # cats4 (c4-3, art 01, 03, 12): sturdy forelegs, the forearm nearly as wide as the paw (no thin sticks)
    # V3 (CatBeef-V3 art 01): heavy shoulders that rise round the neck, thick shaped forelegs (a broad upper arm and
    # triceps, a forearm that swells at the front below the elbow and narrows to a sturdy wrist) and big round paws
    leg.add(Gem((sc_top + sh) / 2 + np.array([s * 0.0050, 0.006, -0.006]), (0.0300 * hv, 0.0600, 0.0440), R_blade, dirs=14, shrink=0.95))
    leg.add(Gem(np.array([s * 0.0600, 0.1950, 0.1220]), (0.0400 * hv, 0.0560, 0.0480), dirs=18, shrink=0.95), 0.014)   # shoulder
    # V2 (ART.md: "a shoulder blade sliding under skin"): the blade's top edge beside the withers, a faceted ridge about
    # 2 cm above and 1 cm behind the scapula joint. Measured on mango.glb: the back rises 6-9 mm at 4-5 cm off the
    # spine (z 8-15 cm) and 1-2 mm at the spine, so a shallow groove runs between the blades; those vertices carry
    # about 0.7 scapula_* weight (rig.LIMB_RULES), so the ridge rides the scapula when a pose moves it (the reach, the
    # guard). Cash has none: his build with it fell back to a convex UV pack (1238 overlapping texels, 8% fewer px/cm)
    if blade:
        leg.add(Gem(np.array([s * 0.0420, 0.2925, 0.1100]), (0.0120 * hv, 0.0105, 0.0260), rot_euler(rx=-6.0), dirs=14, shrink=0.96), 0.010)
    leg.add(TaperPrism(sh, el, 0.0440 * hv, 0.0320, n=6, up=(0, 0, 1), phase=0.0), 0.012)                         # upper arm
    tri_c = np.array([s * 0.0590, 0.1560, 0.1010])
    leg.add(Gem(tri_c, (0.0330 * hv, 0.0520, 0.0340), rot_from_axes(np.array([s, 0, 0.0]), normalize(sh - el)), dirs=14, shrink=0.95), 0.012)
    leg.add(Gem(np.array([s * 0.0590, 0.1170, 0.1050]), (0.0175, 0.0180, 0.0175), dirs=14, shrink=0.97), 0.006)   # elbow point
    # forearm: thick, its front swelling below the elbow, tapering to a sturdy wrist (no tube)
    leg.add(TaperPrism(el + np.array([0, 0, 0.002]), wr + np.array([0, 0.006, -0.002]), 0.0315, 0.0250, n=6, up=(0, 0, 1), phase=0.0), 0.004)
    leg.add(Gem(np.array([s * 0.0590, 0.0900, 0.1220]), (0.0300, 0.0400, 0.0285), dirs=14, shrink=0.95), 0.012)
    leg.add(Gem(wr + np.array([0, 0.0055, 0.004]), (0.0245, 0.0140, 0.0245), dirs=14, shrink=0.96), 0.008)   # wrist
    paw = Node("forepaw_" + side)
    cx = s * 0.0565
    _paw(paw, np.array([cx, 0.0245, 0.1440]), (0.0375, 0.0265, 0.0420), 0.1650, (0.0114, 0.0162, 0.0172),
         ((-0.0265, -0.0045), (-0.0088, 0.0040), (0.0088, 0.0040), (0.0265, -0.0045)), 0.0162, s)
    leg.add(paw, 0.012)
    return leg


def _hero_hindleg(J, s, side, hv):
    """Slim hind leg (art 02, 06): a flat-sided haunch, a lean gaskin, a fine hock and a long metatarsus."""
    hip = J["thigh_" + side]
    kn = J["shin_" + side]
    hk = J["hock_" + side]
    ft = J["foot_" + side]
    leg = Node("hind_" + side)
    femur = normalize(kn - hip)
    R_th = rot_from_axes(np.array([s, 0, 0.0]), -femur)
    haunch_dirs = [((1, 0, 0), 0.96), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1),
                   (0.7, 0.7, 0), (-0.7, 0.7, 0), (0.7, -0.7, 0), (-0.7, -0.7, 0), (0.7, 0, 0.7), (0.7, 0, -0.7),
                   (-0.7, 0, 0.7), (-0.7, 0, -0.7), (0, 0.7, 0.7), (0, 0.7, -0.7), (0, -0.7, 0.7), (0, -0.7, -0.7)]
    # cats4 (c4-3, art 02, 08): full haunches and a sturdy gaskin and hock
    # V3 (art 01): big round haunches, a thick gaskin and hock, broad hind paws
    leg.add(Gem(np.array([s * 0.0560, 0.1920, -0.1660]), (0.0470 * hv, 0.0740, 0.0740), R_th, dirs=haunch_dirs, shrink=0.95))
    leg.add(TaperPrism(hip + np.array([s * 0.002, 0.0, -0.004]), kn + np.array([0, 0.0, 0.002]), 0.0470, 0.0290, n=6, up=(0, 0, 1)), 0.014)
    leg.add(TaperPrism(kn, hk, 0.0310, 0.0190, n=6, up=(0, 0, -1)), 0.004)
    shin = normalize(hk - kn)
    leg.add(Gem(np.array([s * 0.0500, 0.1050, -0.1600]), (0.0265, 0.0380, 0.0295), rot_from_axes(np.array([s, 0, 0.0]), -shin), dirs=14, shrink=0.95), 0.010)
    leg.add(Gem(hk + np.array([0, 0.002, 0.0]), (0.0148, 0.0148, 0.0148), dirs=14, shrink=0.97), 0.002)
    # V2: a distinct hock, the heel point (calcaneus) standing out behind the joint with the tendon running up
    # from it into the gaskin
    leg.add(Gem(hk + np.array([0, 0.0050, -0.0105]), (0.0092, 0.0140, 0.0095), rot_euler(rx=-25.0), dirs=14, shrink=0.96), 0.0040)
    leg.add(TaperPrism(hk + np.array([0, 0.010, -0.010]), kn + np.array([0, -0.0095, -0.037]), 0.0060, 0.0100, n=5, up=(0, 0, -1)), 0.0060)
    leg.add(TaperPrism(hk, ft + np.array([0, 0.006, 0.002]), 0.0185, 0.0200, n=6, up=(0, 0, 1)), 0.003)
    paw = Node("hindpaw_" + side)
    cx = s * 0.0505
    _paw(paw, np.array([cx, 0.0225, -0.1585]), (0.0335, 0.0240, 0.0385), -0.1395, (0.0102, 0.0146, 0.0156),
         ((-0.0240, -0.0038), (-0.0080, 0.0036), (0.0080, 0.0036), (0.0240, -0.0038)), 0.0156, s)
    leg.add(paw, 0.010)
    return leg


def _hero_neck(hv, variant):
    """Neck under a fur ruff (art 02, 03): a slimmer column, the scruff lower, the throat full; Mango's chest ruff
    fluffs out under the chain (the chain guide is traced on the neck without the ruff tips, so it sinks in)."""
    neck = Node("neck")
    # V3 (art 01): a short, thick neck (headset.py lowers the head onto it) under a broad scruff that rises between
    # the shoulder blades, a full throat
    neck.add(TaperPrism((0, 0.2335, 0.118), (0, 0.3100, 0.205), 0.0640 * hv, 0.0600 * hv, n=8, up=(0, 1, 0), phase=22.5))
    neck.add(Gem((0, 0.3020, 0.1600), (0.0600 * hv, 0.0420, 0.0580), dirs=18, shrink=0.95), 0.018)    # scruff
    neck.add(Gem((0, 0.2540, 0.2020), (0.0560 * hv, 0.0400, 0.0450), dirs=18, shrink=0.95), 0.018)    # throat
    neck.add(Gem((0, 0.2700, 0.2230), (0.0520 * hv, 0.0290, 0.0420), dirs=18, shrink=0.95), 0.020)    # under the jowls
    return neck


def _chest_ruff(hv, heavy):
    """Chest ruff / bib (art 03, 08, 12): one broad soft mass of fur on the breastbone that melts into the chest,
    its lower edge broken by three chunky soft points (round cones with a broad base, blended wide). No thin locks:
    their plates read as a torn-paper fringe on Cash's bib and as a crumpled lump under Mango's chain. The mass
    lies along the breastbone, its top forward under the jowls and its foot back on the keel (cats3: tilted the
    other way, its foot stood 2 cm proud of the chest, a shelf whose shadow was the horizontal chest crease of the
    finisher wind-up), and the points follow the chest down instead of hanging off it."""
    ruff = Node("ruff")
    RF = RUFF   # V3: the broad chest's ruff on every cat (RUFF_CATS3, the cats3 ruff, is kept for reference)
    ruff.add(Ellipsoid(RF["c"], (RF["r"][0] * hv, RF["r"][1], RF["r"][2]), rot_euler(rx=RF["rx"])))
    for x, y, z, ln, r in RF["pts"]:
        for s in ((1.0,) if x == 0.0 else (1.0, -1.0)):
            base = np.array([s * x * hv, y + 0.010, z + 0.004])
            tip = np.array([s * x * hv * 1.10, y - ln, z - RF["tip_back"] * ln])
            ruff.add(RoundCone(base, tip, r, RF["tip_r"]), RF["pt_k"])
    return ruff


# chest ruff shape (see _chest_ruff); k is its blend into the body
# cats4 (c4-3): a fuller ruff (0.040 x 0.052 x 0.0205 before) 4 mm further forward over the deeper brisket
# (the fighters; cat_base keeps RUFF_CATS3)
RUFF_CATS3 = dict(c=(0.0, 0.2180, 0.1930), r=(0.0400, 0.0520, 0.0205), rx=36.0, k=0.022, tip_back=0.55, tip_r=0.0040, pt_k=0.012,
                  pts=((0.0, 0.1880, 0.1990, 0.0140, 0.0110), (0.0215, 0.1920, 0.1950, 0.0120, 0.0100)))
RUFF_CATS4 = dict(c=(0.0, 0.2170, 0.1970), r=(0.0460, 0.0560, 0.0240), rx=36.0, k=0.022, tip_back=0.55, tip_r=0.0045, pt_k=0.012,
                  pts=((0.0, 0.1860, 0.2030, 0.0160, 0.0120), (0.0240, 0.1900, 0.1990, 0.0140, 0.0110)))
# V3 (art 01): the broad, deep chest's ruff, wider and fuller over the lower keel
RUFF = dict(c=(0.0, 0.2120, 0.2030), r=(0.0600, 0.0640, 0.0300), rx=36.0, k=0.024, tip_back=0.55, tip_r=0.0050, pt_k=0.012,
            pts=((0.0, 0.1800, 0.2080, 0.0160, 0.0130), (0.0280, 0.1840, 0.2040, 0.0140, 0.0120)))


class TuftTube(Custom):
    """A tube of fur round a polyline whose radius carries chunky tufts (art 02: Mango's plume, Cash's bottle
    brush; art 01, 06, 08: the resting tails are full, softly tufted tubes). The radius is r0(s) * (1 + h), h the
    highest tuft over the point: tufts sit in staggered rings, each one rising slowly from its base to a soft
    point combed toward the tip, then falling back over `drop` (a shallow step, not a flap), its width narrowing to
    the point. One continuous surface: no thin plates, no crevices for the AO to darken, the outline gently
    spiky where the tuft points pass the silhouette. The field is |p - c(s)| - R(s, theta) divided by `lip`
    (a Lipschitz bound for the radius slopes), so blends and the voxel extraction stay well behaved."""

    def __init__(self, pts, rad, ups, rings, amp, length, drop, width, fade_in=(0.015, 0.06), lip=1.35):
        self.pts = np.asarray(pts, np.float64)
        self.rad = np.asarray(rad, np.float64)
        seg = np.diff(self.pts, axis=0)
        self.seg_len = np.linalg.norm(seg, axis=1)
        self.sl = np.concatenate([[0.0], np.cumsum(self.seg_len)])
        self.tan = seg / self.seg_len[:, None]
        U = np.asarray(ups, np.float64)
        self.ups = U / np.linalg.norm(U, axis=1, keepdims=True)
        self.rings = rings            # list of (s_tip, [theta...])
        self.amp, self.length, self.drop, self.width = float(amp), float(length), float(drop), float(width)
        self.fade_in = fade_in
        self.lip = float(lip)
        rmax = float(self.rad.max()) * (1.0 + self.amp) + 0.004
        self.bmin = self.pts.min(0) - rmax
        self.bmax = self.pts.max(0) + rmax

    def radius(self, s, th):
        """Tufted radius at arc length s (m) and angle th (rad, round the 'up' frame)."""
        r0 = np.interp(s, self.sl, self.rad)
        h = np.zeros_like(s)
        a0, a1 = self.fade_in
        fade = np.clip((s - a0) / (a1 - a0), 0.0, 1.0)
        fade = fade * fade * (3 - 2 * fade)
        for s_tip, thetas in self.rings:
            u = (s - s_tip) / self.length                       # -1 at the tuft's base, 0 at its point
            live = (u > -1.0) & (u < self.drop / self.length)
            if not live.any():
                continue
            rise = np.clip(u + 1.0, 0.0, 1.0) ** 1.5
            fall = np.clip(1.0 - u * self.length / self.drop, 0.0, 1.0)
            fall = fall * fall * (3 - 2 * fall)
            f = np.where(u <= 0.0, rise, fall)
            w = self.width * (0.40 + 0.60 * np.clip(-u, 0.0, 1.0)) + 1e-6   # narrows to the point
            for t0 in thetas:
                dth = np.angle(np.exp(1j * (th - t0)))
                g = np.clip(1.0 - (dth / w) ** 2, 0.0, 1.0)
                h = np.maximum(h, f * g)
        return r0 * (1.0 + self.amp * h * fade)

    def dist(self, x, y, z):
        X, Y, Z = np.broadcast_arrays(x, y, z)
        shp = X.shape
        P = np.stack([X.ravel(), Y.ravel(), Z.ravel()], 1).astype(np.float64)
        out = np.empty(len(P), np.float32)
        A = self.pts[:-1]
        for c0 in range(0, len(P), 400000):
            Q = P[c0:c0 + 400000]
            best = np.full(len(Q), np.inf)
            bi = np.zeros(len(Q), np.int64)
            bt = np.zeros(len(Q))
            for i in range(len(A)):
                v = Q - A[i]
                t = np.clip(v @ self.tan[i], 0.0, self.seg_len[i])
                d2 = ((v - t[:, None] * self.tan[i]) ** 2).sum(1)
                m = d2 < best
                best[m] = d2[m]
                bi[m] = i
                bt[m] = t[m]
            c = A[bi] + bt[:, None] * self.tan[bi]
            fr = (bt / self.seg_len[bi])[:, None]
            up = self.ups[bi] * (1 - fr) + self.ups[bi + 1] * fr
            tg = self.tan[bi]
            up = up - tg * (up * tg).sum(1, keepdims=True)
            up /= np.linalg.norm(up, axis=1, keepdims=True) + 1e-12
            sd = np.cross(tg, up)
            v = Q - c
            th = np.arctan2((v * sd).sum(1), (v * up).sum(1))
            s = self.sl[bi] + bt
            out[c0:c0 + 400000] = (np.sqrt(best) - self.radius(s, th)) / self.lip
        return out.reshape(shp)


def tail_tufts(heavy):
    """Tuft layout of the hero tails: (ring spacing m, tufts per ring, amplitude, tuft length / spacing, drop /
    spacing, half width as a fraction of the angle between tufts). Mango (art 02, 03): a curled plume of broad
    soft tufts; Cash (art 02, 12): a fuller bottle brush, more and narrower points."""
    if heavy:
        return {"spacing": 0.031, "per": 7, "amp": _pl(0.20, 0.19), "length": 1.45, "drop": 0.42, "width": 0.80}
    return {"spacing": 0.037, "per": 5, "amp": _pl(0.18, 0.16), "length": 1.50, "drop": 0.45, "width": 0.78}


def _hero_tail(J, heavy, brush=1.0):
    """Big bushy tail (art 02, 03, 08): a thick tube full to the end (TuftTube), its fur in chunky tufts combed
    toward the tip in staggered rings, the outline gently spiky, the end a soft plume. Cash's bottle brush has more,
    narrower tufts. The 'hackles' morph puffs the whole tube out from its curve (rig.hackles_key)."""
    tail = Node("tail")
    tb = 1.03 if heavy else 1.0
    tail.add(RoundCone((0, 0.243, -0.232), J["tail_1"] + np.array([0, -0.002, 0.004]), 0.0290 * tb, HERO_TAIL_RADII[0] * tb))
    # V2: the root grows out of the pelvis (the tail was a tube stuck on the croup): a broad fairing from the top of
    # the croup that narrows into the tail
    tail.add(RoundCone((0, 0.2360, -0.2000), (0, 0.2480, -0.2470), 0.0400 * tb, 0.0300 * tb), 0.020)
    P = [J[n] for n in TAIL_NAMES]
    tip = P[-1] + normalize(P[-1] - P[-2]) * _pl(0.026, 0.022)
    P = P[:-1] + [tip]
    pts = catmull_rom(P, 8)
    seg = np.linalg.norm(np.diff(pts, axis=0), axis=1)
    sl = np.concatenate([[0], np.cumsum(seg)])
    knots = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(np.array(P), axis=0), axis=1))])
    knots = knots / knots[-1] * sl[-1]
    radii = list(HERO_TAIL_RADII if PLUSH else HERO_TAIL_RADII_CATS3)
    rad = np.interp(sl, knots, radii) * tb
    # the plume's end: the last 4 cm round off to a soft point (the end cap of the closest-point field)
    total = float(sl[-1])
    endl = _pl(0.050, 0.045)
    endw = np.clip((sl - (total - endl)) / endl, 0.0, 1.0)
    rad = rad * (1.0 - _pl(0.76, 0.80) * endw ** _pl(2.0, 1.6))
    frames = _tube_frames(pts)
    cfg = tail_tufts(heavy)
    sp = cfg["spacing"]
    per = cfg["per"]
    rng = np.random.default_rng(11 if heavy else 7)
    rings = []
    s_tip = 0.055
    k = 0
    while s_tip < total + 0.004:
        th = [2 * math.pi * (j + 0.5 * (k % 2)) / per + 0.35 + float(rng.uniform(-0.18, 0.18)) for j in range(per)]
        rings.append((s_tip, th))
        s_tip += sp
        k += 1
    tail.add(TuftTube(pts, rad, frames, rings, amp=cfg["amp"] * brush, length=cfg["length"] * sp, drop=cfg["drop"] * sp,
                      width=cfg["width"] * math.pi / per), 0.006)
    return tail


def _hero_cheek_ruffs(heavy):
    """Cheek ruffs (art 03, 08): a full mass of fur behind each jowl, under the ear (behind the jaw hinge), with
    two chunky soft points combed back, out and down: round cones from a broad base to a soft tip, blended wide,
    so the outline is gently spiky and the ruff shades like the head (the thin lock plates of cats2 read as black
    blades on Cash and pale angular plates on Mango)."""
    node = Node("ruffs")
    # cats4 (c4-3, art 01, 08): broader ruffs (Cash's were tucked in at 0.96 / 0.88 of Mango's): the mass 2.5 mm
    # further out and fuller, its points 5-7 mm longer
    if not PLUSH:   # cat_base: the cats3 ruffs
        w = 0.96 if heavy else 1.0
        sc = 0.88 if heavy else 1.0
        for s, side in _sides():
            R = rot_euler(ry=s * 24.0, rz=s * 12.0)
            node.add(Ellipsoid(np.array([s * 0.0520 * w, 0.2990, 0.2195]), np.array([0.0190, 0.0265, 0.0200]) * sc, R))
            for base, tip, rb in (((0.0555, 0.3060, 0.2190), (0.0745, 0.3010, 0.2080), 0.0120),
                                  ((0.0545, 0.2860, 0.2200), (0.0700, 0.2740, 0.2115), 0.0110)):
                node.add(RoundCone(_sx(base, s, w), _sx(tip, s, w * (0.97 if heavy else 1.0)), rb * sc, 0.0058 * sc), 0.0090)
        return node
    w = 1.02 if heavy else 1.0
    sc = 1.0 if heavy else 1.04
    for s, side in _sides():
        R = rot_euler(ry=s * 24.0, rz=s * 12.0)
        node.add(Ellipsoid(np.array([s * 0.0545 * w, 0.2985, 0.2195]), np.array([0.0215, 0.0290, 0.0215]) * sc, R))
        for base, tip, rb in (((0.0575, 0.3065, 0.2190), (0.0810, 0.3015, 0.2070), 0.0135),
                              ((0.0565, 0.2855, 0.2200), (0.0770, 0.2725, 0.2105), 0.0125)):
            node.add(RoundCone(_sx(base, s, w), _sx(tip, s, w * (0.97 if heavy else 1.0)), rb * sc, 0.0064 * sc), 0.0090)
    return node


def _build_body(J, variant, round_head, tail_fluff, hero=False):
    L = landmarks(J)
    root = Node("cat")
    heavy = variant == "cash"          # Cash: heavier neck, shoulders, jowls and tail base (art 01/02)
    hv = 1.10 if heavy else 1.0
    if hero:
        return _build_hero_body(J, L, variant, round_head, heavy, 1.07 if heavy else 1.0, chest_ruff=True)

    # ---------------------------------------------------------------- torso (faceted masses, tight blends)
    torso = Node("torso")
    rib_dirs = [((1, 0.05, 0), 0.985), ((-1, 0.05, 0), 0.985), (0, 1, 0), (0, -1, 0.1), (0, 0.2, 1), (0, 0.2, -1),
                (0.72, 0.7, 0), (-0.72, 0.7, 0), (0.7, -0.7, 0.05), (-0.7, -0.7, 0.05),
                (0.7, 0.1, 0.7), (-0.7, 0.1, 0.7), (0.7, 0.1, -0.7), (-0.7, 0.1, -0.7),
                (0, 0.7, 0.7), (0, 0.7, -0.7), (0, -0.7, 0.7), (0, -0.7, -0.7),
                (0.55, 0.55, 0.62), (-0.55, 0.55, 0.62), (0.55, -0.55, 0.62), (-0.55, -0.55, 0.62),
                (0.55, 0.55, -0.62), (-0.55, 0.55, -0.62), (0.55, -0.55, -0.62), (-0.55, -0.55, -0.62)]
    torso.add(Gem((0, 0.200, 0.072), (0.079 * hv, 0.090, 0.108), dirs=rib_dirs, shrink=0.965, k=0.002))   # rib barrel
    torso.add(Gem((0, 0.170, 0.140), (0.062 * hv, 0.066, 0.052), dirs=26, shrink=0.965, k=0.002), 0.024)  # deep brisket
    torso.add(Gem((0, 0.212, -0.070), (0.057, 0.059, 0.092), dirs=26, shrink=0.965, k=0.002), 0.032)       # waist / abdomen
    torso.add(Gem((0, 0.166, -0.105), (0.046, 0.030, 0.064), dirs=14, shrink=0.95, k=0.002), 0.024)      # belly pouch
    torso.add(Gem((0, 0.229, -0.184), (0.068, 0.054, 0.082), dirs=rib_dirs, shrink=0.965, k=0.002), 0.032)  # croup / hips
    torso.add(TaperPrism((0, 0.250, 0.118), (0, 0.246, -0.212), 0.035, 0.030, n=6, up=(0, 1, 0), phase=0.0), 0.022)  # back
    # flat flanks: shave the rib barrel's sides (art 01/02 big side planes)
    for s, side in _sides():
        torso.sub(Chisel((s * 0.0735 * hv, 0.198, 0.06), (s, 0.08, 0.04), (s * 0.079, 0.198, 0.06), (0.016, 0.055, 0.075)), 0.004)
    root.add(torso)

    # ---------------------------------------------------------------- shoulders + forelegs
    for s, side in _sides():
        sc_top = J["scapula_" + side]
        sh = J["upperarm_" + side]
        el = J["forearm_" + side]
        wr = J["paw_" + side]
        blade_axis = normalize(sh - sc_top)
        R_blade = rot_from_axes(np.array([s, 0.0, 0.0]), -blade_axis)
        leg = Node("fore_" + side)
        # scapula blade + shoulder muscle mass (faceted)
        leg.add(Gem((sc_top + sh) / 2 + np.array([s * 0.0075, 0.004, -0.006]), (0.025 * hv, 0.052, 0.039), R_blade, dirs=14, shrink=0.95))
        leg.add(Gem(np.array([s * 0.066, 0.192, 0.118]), (0.037 * hv, 0.049, 0.044), dirs=18, shrink=0.95), 0.014)
        # upper arm + triceps
        leg.add(TaperPrism(sh, el, 0.0400 * hv, 0.0298, n=6, up=(0, 0, 1), phase=0.0), 0.012)
        tri_c = np.array([s * 0.0600, 0.157, 0.1015])
        leg.add(Gem(tri_c, (0.0290, 0.047, 0.0300), rot_from_axes(np.array([s, 0, 0.0]), normalize(sh - el)), dirs=14, shrink=0.95), 0.012)
        leg.add(Gem(np.array([s * 0.0585, 0.1185, 0.1055]), (0.0155, 0.0155, 0.0155), dirs=14, shrink=0.97), 0.005)  # elbow point
        # forearm: six-sided, flat front face, a wrist bulge above the paw
        leg.add(TaperPrism(el + np.array([0, 0, 0.002]), wr + np.array([0, 0.006, -0.002]), 0.0298, 0.0240, n=6, up=(0, 0, 1), phase=0.0), 0.0)
        leg.add(Gem(np.array([s * 0.0605, 0.088, 0.1235]), (0.0255, 0.037, 0.0225), dirs=14, shrink=0.95), 0.012)
        leg.add(Gem(wr + np.array([0, 0.004, 0.004]), (0.0262, 0.0140, 0.0262), dirs=14, shrink=0.96), 0.008)  # wrist bulge
        # paw: 1.25x bigger than before (art 01: paw width ~ half the head width)
        paw = Node("forepaw_" + side)
        cx = s * 0.0565
        _paw(paw, np.array([cx, 0.0225, 0.1455]), (0.0356, 0.0240, 0.0410), 0.1690, (0.0106, 0.0150, 0.0168),
             ((-0.0262, -0.0045), (-0.0088, 0.0042), (0.0088, 0.0042), (0.0262, -0.0045)), 0.0150, s)
        leg.add(paw, 0.012)
        root.add(leg, 0.022)

    # ---------------------------------------------------------------- hind legs
    for s, side in _sides():
        hip = J["thigh_" + side]
        kn = J["shin_" + side]
        hk = J["hock_" + side]
        ft = J["foot_" + side]
        leg = Node("hind_" + side)
        femur = normalize(kn - hip)
        R_th = rot_from_axes(np.array([s, 0, 0.0]), -femur)
        # haunch: big faceted teardrop of muscle from the hip to the knee, flat outer plane
        haunch_dirs = [((1, 0, 0), 0.96), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1),
                       (0.7, 0.7, 0), (-0.7, 0.7, 0), (0.7, -0.7, 0), (-0.7, -0.7, 0), (0.7, 0, 0.7), (0.7, 0, -0.7),
                       (-0.7, 0, 0.7), (-0.7, 0, -0.7), (0, 0.7, 0.7), (0, 0.7, -0.7), (0, -0.7, 0.7), (0, -0.7, -0.7)]
        leg.add(Gem(np.array([s * 0.054, 0.188, -0.166]), (0.0390, 0.065, 0.068), R_th, dirs=haunch_dirs, shrink=0.95))  # local +x is outward
        leg.add(TaperPrism(hip + np.array([s * 0.002, 0.0, -0.004]), kn + np.array([0, 0.0, 0.002]), 0.045, 0.027, n=6, up=(0, 0, 1)), 0.016)
        # stifle + gaskin + calf
        leg.add(TaperPrism(kn, hk, 0.0272, 0.0158, n=6, up=(0, 0, -1)), 0.0)
        shin = normalize(hk - kn)
        leg.add(Gem(np.array([s * 0.0520, 0.104, -0.158]), (0.0210, 0.033, 0.0250), rot_from_axes(np.array([s, 0, 0.0]), -shin), dirs=14, shrink=0.95), 0.01)
        # hock (heel point) + metatarsus
        leg.add(Gem(hk + np.array([0, 0.002, 0.0]), (0.0132, 0.0132, 0.0132), dirs=14, shrink=0.97), 0.0)
        leg.add(TaperPrism(hk, ft + np.array([0, 0.006, 0.002]), 0.0142, 0.0170, n=6, up=(0, 0, 1)), 0.0)
        paw = Node("hindpaw_" + side)
        cx = s * 0.0505
        _paw(paw, np.array([cx, 0.0205, -0.1590]), (0.0318, 0.0210, 0.0372), -0.1355, (0.0095, 0.0132, 0.0146),
             ((-0.0232, -0.0038), (-0.0078, 0.0038), (0.0078, 0.0038), (0.0232, -0.0038)), 0.0135, s)
        leg.add(paw, 0.01)
        root.add(leg, 0.026)

    # ---------------------------------------------------------------- neck (thick, faceted)
    neck = Node("neck")
    neck.add(TaperPrism((0, 0.232, 0.118), (0, 0.312, 0.207), 0.058 * hv, 0.052 * hv, n=8, up=(0, 1, 0), phase=22.5))
    neck.add(Gem((0, 0.303, 0.163), (0.050 * hv, 0.039, 0.053), dirs=18, shrink=0.95), 0.018)      # scruff
    neck.add(Gem((0, 0.257, 0.203), (0.045 * hv, 0.033, 0.038), dirs=18, shrink=0.95), 0.018)      # throat / dewlap
    neck.add(Gem((0, 0.271, 0.224), (0.044 * hv, 0.026, 0.040), dirs=18, shrink=0.95), 0.020)      # fills under the jowls
    root.add(neck, 0.03)

    # ---------------------------------------------------------------- head
    body_round = _sdf.ROUND
    _sdf.ROUND = round_head
    root.add(head_node(L, J, variant), 0.026)
    _sdf.ROUND = body_round

    # ---------------------------------------------------------------- tail (faceted sweep)
    tail = Node("tail")
    tb = 1.08 if heavy else 1.0
    tail.add(RoundCone((0, 0.243, -0.232), J["tail_1"] + np.array([0, -0.002, 0.004]), 0.029 * tb, TAIL_RADII[0] * tb))
    pts, rad = tail_curve(J)
    rad = rad * np.interp(np.arange(len(rad)), [0, len(rad) - 1], [tb, 1.0])
    if tail_fluff > 0:   # a thick, soft tail to the end (art 02, 08): the taper eases off toward the tip
        u = np.linspace(0.0, 1.0, len(rad))
        rad = rad * (1.0 + tail_fluff * (0.62 * u ** 1.6 + 0.10 * u))
    frames = _tube_frames(pts)
    for i in range(len(pts) - 1):
        tail.add(TaperPrism(pts[i], pts[i + 1], rad[i] * 0.97, rad[i + 1] * 0.97, n=6, up=frames[i], phase=0.0, end_round=1.02), 0.003)
    root.add(tail, 0.02)

    # ---------------------------------------------------------------- carves (after every union)
    for s, side in _sides():
        root.sub(Almond(L, side), 0.0012)
    root.sub(SlotBox(L), 0.0)
    # ground clip (flat soles)
    root.sub(RoundBox((0, -0.05, 0), (0.2, 0.05, 0.5), 0.0), 0.002)
    return root, L


def _build_hero_body(J, L, variant, round_head, heavy, hv, chest_ruff=True):
    """The hero anatomy (every shipped cat): lean and leggy (art 02, 06), big fur volumes (tail, cheek and chest
    ruffs), the head of head_node(hero=True). The fight hackles are not in the surface: they are fur fins the
    'hackles' shape key raises out of the back (build.py)."""
    if PLUSH:
        # cats4 (c4-1): the fighters' commissure 6 mm further forward and the cavity behind it 4 mm narrower (slot_w
        # 24.5 mm, the ramp at 35-47 mm before), so a wide jaw opens a narrower gape between the corners (Cash's
        # CHEWED OUT close-up, art 03) and the ajar mouth's lip line loses its darkest back end, where the side view
        # looked through the corner into the cavity; L is the dict the painter, the parts and the rig all read
        L["slot_w"] = 0.0205
        L["slot_c0"] = 0.0410
        L["slot_c1"] = 0.0530
        L["mouth_corner_L"] = L["mouth_corner_L"] + np.array([-0.0060, -0.0008, 0.0060])
        L["mouth_corner_R"] = _mx(L["mouth_corner_L"])
    root = Node("cat")
    root.add(_hero_torso(hv))
    for s, side in _sides():
        root.add(_hero_foreleg(J, s, side, hv, blade=not heavy), 0.020)
    for s, side in _sides():
        root.add(_hero_hindleg(J, s, side, hv), 0.024)
    root.add(_hero_neck(hv, variant), 0.028)
    if chest_ruff:
        root.add(_chest_ruff(hv, heavy), RUFF["k"])
    body_round = _sdf.ROUND
    _sdf.ROUND = round_head
    root.add(head_node(L, J, variant, hero=True), 0.026)
    _sdf.ROUND = body_round
    root.add(_hero_tail(J, heavy), 0.020)
    for s, side in _sides():
        root.sub(Almond(L, side), 0.0012)
    root.sub(SlotBox(L), 0.0)
    root.sub(RoundBox((0, -0.05, 0), (0.2, 0.05, 0.5), 0.0), 0.002)
    return root, L


def _tube_frames(pts):
    """Parallel-transported 'up' vectors along a polyline (keeps prism faces lined up segment to segment)."""
    t = [normalize(pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]) for i in range(len(pts))]
    up = normalize(np.cross(t[0], np.array([1.0, 0.0, 0.0])))
    out = []
    for i in range(len(pts)):
        up = up - t[i] * float(np.dot(up, t[i]))
        up = normalize(up)
        out.append(up)
    return out


def head_node(L, J, variant, hero=False):
    """Tomcat head carved from faceted masses: flat-topped cranium, V brow ridge, cheek blocks, heavy
    jowls, a boxy muzzle with rounded-box whisker pads, a rounded inverted-triangle nose on a bridge,
    a squared chin, thick ears with a deep hollow."""
    heavy = variant == "cash"
    hj = 1.06 if heavy else 1.0
    hjw = np.array([1.13, 1.03, 1.08]) if heavy else np.ones(3)   # Cash: wide tomcat jowls (art 01)
    # hero Cash (art 08, 12): a narrower wedge of a face, the cheek side planes angled back toward the ears, the
    # jowls heavy and low instead of wide
    wedge = hero and heavy
    if wedge:
        hjw = np.array([1.02, 1.10, 1.06])
    head = Node("head")
    # cranium: faceted dome with a broad flat top and forehead
    cr = [(0, 1, 0.1), ((0, 0.58, 0.82), 0.97), (0.42, 0.72, 0.55), (-0.42, 0.72, 0.55), (0.6, 0.45, 0.66), (-0.6, 0.45, 0.66),
          (0.55, 0.83, 0.0), (-0.55, 0.83, 0.0), (0.9, 0.42, 0.1), (-0.9, 0.42, 0.1), (1, 0.0, 0.12), (-1, 0.0, 0.12),
          (0, 0.75, -0.66), (0.5, 0.65, -0.57), (-0.5, 0.65, -0.57), (0, 0.15, -1), (0.75, 0.2, -0.63), (-0.75, 0.2, -0.63),
          (0, -1, 0), (0.7, -0.7, 0.1), (-0.7, -0.7, 0.1), ((0, -0.3, 0.95), 0.96), (0.85, -0.2, 0.5), (-0.85, -0.2, 0.5)]
    if wedge:   # Cash (art 08, 12): a broader, flatter skull, the top of the wedge
        head.add(Gem((0, 0.3478, 0.2275), (0.0590, 0.0428, 0.0530), dirs=cr, shrink=0.985, k=0.0015))
    else:
        head.add(Gem((0, 0.3485, 0.2285), (0.0565, 0.0452, 0.0525), dirs=cr, shrink=0.985, k=0.0015))   # bigger skull (art 02 head/chest)
    # forehead block between the brows (flat front, two side planes)
    fh = [((0, 0.42, 0.91), 0.97), (0.7, 0.35, 0.62), (-0.7, 0.35, 0.62), (0, -1, 0.3), (0, 0, -1), (1, 0, 0), (-1, 0, 0), (0, 0.8, 0.6),
          (0.5, 0.7, 0.5), (-0.5, 0.7, 0.5)]
    if hero:   # a round forehead (the block's planes left a ridge and a step across the brow)
        head.add(Ellipsoid((0, 0.3590, 0.2480), (0.0350, 0.0215, 0.032)), 0.016)
    else:
        head.add(Gem((0, 0.3590, 0.2480), (0.0350, 0.0215, 0.032), dirs=fh, shrink=1.0), 0.016)
    if hero:
        # face mass: the face plane round the eyes comes forward to the eyeballs, so they sit in almond sockets
        # under the brow instead of bulging from rings with a crease (the eye bags) below them
        head.add(Ellipsoid((0, 0.3380, 0.2620), (0.0500, 0.0300, 0.0340)), 0.012)
    # V3 (art 01, "round the cheek pads into the face", no faceted cheeks): the jowls are rounder volumes
    head_round = _sdf.ROUND
    _sdf.ROUND = max(head_round, 0.80)
    for s, side in _sides():
        # jowl: the big tomcat cheek mass, flat side plane and a flat front plane under the eye
        jw = [((s, 0.05, -0.45 if wedge else 0.0), 0.97), (s * 0.75, -0.65, 0.05), (0, -1, 0.1), ((s * 0.25, -0.1, 1), 0.96), (s * 0.7, 0.0, 0.7),
              (s * 0.35, -0.6, 0.72), (s * 0.6, 0.8, 0.1), (s * 0.3, 0.62, 0.72), (0, 0, -1), (s * 0.7, 0, -0.7), (-s, 0, 0), (0, 1, 0),
              (s * 0.85, 0.45, 0.25), (s * 0.85, -0.3, 0.42), (s * 0.55, -0.82, -0.15)]
        # cats4 (c4-3, art 01, 08): Cash's broad cheeks (x scale 0.95, centre 34.0 mm before)
        head.add(Gem(np.array([s * (0.0352 if wedge else 0.0398 + 0.003 * (hjw[0] - 1) / 0.13), 0.3115 if wedge else 0.3105, 0.2425]),
                     np.array([0.0385, 0.0345, 0.0390]) * (np.array([1.04, 1.08, 1.08]) if wedge else hjw * np.array([1.08, 1.04, 1.04])),
                     dirs=jw, shrink=0.955), 0.012)
        lj = [((s, -0.1, 0.0), 0.97), (s * 0.7, -0.7, 0.1), ((0, -1, 0.15), 0.96), (s * 0.4, -0.3, 0.86), (s * 0.7, 0.3, 0.6), (0, 0, -1),
              (s * 0.7, 0, -0.7), (-s, 0, 0), (0, 1, 0)]
        head.add(Gem(np.array([s * (0.0375 if wedge else 0.0448 + 0.003 * (hjw[0] - 1) / 0.13), 0.2915 if wedge else 0.2935, 0.2335]),
                     np.array([0.0305, 0.0228, 0.0310]) * (np.array([0.86, 1.08, 1.04]) if wedge else hjw * np.array([1.04, 1.0, 1.0])),
                     dirs=lj, shrink=0.955), 0.01)
        # cheekbone block under the eye
        if wedge:
            head.add(Gem(np.array([s * 0.0380, 0.3325, 0.2590]), (0.0178, 0.0122, 0.0212), dirs=14, shrink=0.95), 0.008)
        else:
            head.add(Gem(np.array([s * 0.0405, 0.3325, 0.2575]), (0.0192, 0.0122, 0.0212), dirs=14, shrink=0.95), 0.008)
        if hero:
            # V3 (art 01; PROMPTS.md: Cash's "cheek arches into the ear base"): a soft mass up the side of the head
            # from the top of the jowl to under the outer ear base, so the outline runs round from the jowl to the
            # ear instead of pinching in at the temple
            x0 = 0.0560 if wedge else 0.0600
            head.add(RoundCone(np.array([s * x0, 0.3180, 0.2320]), np.array([s * (x0 + 0.002), 0.3620, 0.2140]), 0.0170, 0.0120), 0.014)
    _sdf.ROUND = head_round
    if hero:
        # cheek ruffs (art 03, 08): behind the jowls under the ears (behind the jaw hinge, so the jaw never pulls
        # on them), one mass per side with soft spikes
        head.add(_hero_cheek_ruffs(heavy), 0.008)
    # muzzle block: flat front, angled sides, sloping top
    mz = [((0, -0.1, 1), 0.95), (0, 1, 0.35), (0.95, 0.05, 0.3), (-0.95, 0.05, 0.3), (0.6, 0.1, 0.8), (-0.6, 0.1, 0.8),
          (0, -1, 0.1), (0, 0, -1), (0.6, 0.6, 0.5), (-0.6, 0.6, 0.5)]
    if wedge:
        # Cash (art 08, 12; V2 ART.md): ONE continuous short wedge from the cheeks to a small triangular nose (it
        # was a flat-fronted block with two pad blocks on it above a squared jaw): a round cone from between the
        # cheeks, where it melts into the jowls, narrowing to the nose leather, and a soft flat-topped mass under
        # the bridge that carries the top plane forward
        head.add(RoundCone((0, 0.3230, 0.2600), (0, 0.3236, 0.2930), 0.0236, 0.0118), 0.016)
        head.add(Ellipsoid((0, 0.3262, 0.2840), (0.0200, 0.0118, 0.0230), rot_euler(rx=-10.0)), 0.012)
    else:
        head.add(Gem((0, 0.3205, 0.2835), (0.0225, 0.0165, 0.0195), dirs=mz, shrink=0.96), 0.009)
    # whisker pads: rounded boxes, turned out and tipped down
    pad_dirs = [((0, -0.05, 1), 0.97), (1, 0, 0.25), (-1, 0, 0.25), (0, 1, 0.3), (0, -1, 0.2), (0.62, 0.55, 0.55), (-0.62, 0.55, 0.55),
                (0.62, -0.55, 0.55), (-0.62, -0.55, 0.55), (0.75, 0, 0.66), (-0.75, 0, 0.66), (0, 0.7, 0.71), (0, -0.7, 0.71), (0, 0, -1)]
    for s, side in _sides():
        R_pad = rot_euler(rx=6.0, ry=s * 20.0, rz=-s * 8.0)
        if wedge:
            # round whisker pads melted into the wedge and the cheeks (no box planes, no crease round them)
            head.add(Ellipsoid(L["pad_c_" + side] + np.array([s * 0.0002, 0.0002, -0.0036]), (0.0150, 0.0118, 0.0126), R_pad), 0.0105)
        elif hero:
            # V3 (art 01): Mango's round whisker pads melted into the face (the faceted pad blocks read as boxes)
            head.add(Ellipsoid(L["pad_c_" + side] + np.array([s * 0.0018, -0.0002, -0.0032]), (0.0172, 0.0128, 0.0134), R_pad), 0.0095)
        else:
            head.add(Gem(L["pad_c_" + side] + np.array([s * 0.0022, -0.0002, -0.0030]), (0.0178, 0.0128, 0.0132), R_pad, dirs=pad_dirs,
                         shrink=0.975, k=0.0012), 0.0070)
    # philtrum notch: the pads meet in a W along the upper lip
    head.sub(Ellipsoid((0, 0.2965, 0.3055), (0.0032, 0.0052, 0.012)), 0.0018)
    nt = L["nose_tip"]
    R_nose = rot_euler(rx=-14.0)
    if hero:
        # a broad, low bridge from between the eyes to the nose leather: it starts below the brow line, so there is
        # no knob between the brows (the old four-sided bar's round top end), and the nose sits on it, not as a beak
        bdir = normalize(np.array([0.0, -0.81, 0.59]))
        head.add(Ellipsoid((0, 0.3440, 0.2985), (0.0135, 0.0130, 0.0062), rot_from_axes((1.0, 0.0, 0.0), bdir)), 0.012)
        if wedge:
            head.add(TaperPrism((0, 0.3560, 0.2860), (0, 0.3370, 0.3030), 0.0108, 0.0088, n=4, up=(0, 0.62, 0.78), phase=45.0), 0.0065)
        nsc = 0.90 if wedge else 1.0   # Cash: a small triangular nose at the end of the wedge
        head.add(TriPrism(np.array([0.0, nt[1] + 0.0004, nt[2] - 0.0060]), R_nose,
                          [(-0.0084 * nsc, 0.0034 * nsc), (0.0084 * nsc, 0.0034 * nsc), (0.0, -0.0064 * nsc)], 0.0052, 0.0018), 0.0040)
    else:
        # nose bridge: four-sided, broad flat top, from between the eyes down to the nose leather
        head.add(TaperPrism((0, 0.3580, 0.2880), (0, 0.3375, 0.3035), 0.0082, 0.0066, n=4, up=(0, 0.62, 0.78), phase=45.0), 0.0072)
        # nose leather: rounded inverted triangle set into the muzzle front, front face tipped up
        head.add(TriPrism(np.array([0.0, nt[1] + 0.0004, nt[2] - 0.0045]), R_nose,
                          [(-0.0084, 0.0034), (0.0084, 0.0034), (0.0, -0.0064)], 0.0062, 0.0018), 0.0024)
    for s, side in _sides():   # nostril slits under the leather's upper corners
        head.sub(Ellipsoid(np.array([s * 0.0040, nt[1] - 0.0008, nt[2] + 0.0004]), (0.0018, 0.0008, 0.0030),
                           rot_euler(rz=s * 28.0)), 0.0006)
    if wedge:
        # Cash: a chin that tapers under the jaw, the lower lip tucked in behind and under the round pads (the
        # squared chin block read as a box hinged under the muzzle)
        head.add(Ellipsoid(L["chin"] + np.array([0, 0.0022, -0.0120]), (0.0108, 0.0080, 0.0118), rot_euler(rx=12.0)), 0.0075)
        # the lower lip: a slim roll under the slot, tucked in behind the pads, that still covers the lower incisors
        # (hidden at rest, art 08)
        head.add(Ellipsoid((0, 0.2928, 0.2850), (0.0122, 0.0048, 0.0074)), 0.0045)
        for s, side in _sides():   # jaw line: a slimmer bar converging on the narrow chin
            head.add(TaperPrism(np.array([s * 0.0075, 0.2885, 0.2735]), np.array([s * 0.0385, 0.2945, 0.2335]), 0.0080, 0.0140 * hj,
                                n=6, up=(0, -1, 0.2)), 0.010)
    elif hero:
        # V3 (art 01): Mango's small, round chin under the pads (the squared chin block read as a box); it keeps the
        # old block's front, so the lower lip still covers the lower incisors at rest
        head.add(Ellipsoid(L["chin"] + np.array([0, 0.0016, -0.0085]), (0.0122, 0.0090, 0.0118), rot_euler(rx=8.0)), 0.0065)
        for s, side in _sides():   # jaw line: a bar from the chin back to the lower jowl
            head.add(TaperPrism(np.array([s * 0.0095, 0.2875, 0.2770]), np.array([s * 0.0405, 0.2935, 0.2335]), 0.0095, 0.0145 * hj,
                                n=5, up=(0, -1, 0.2)), 0.009)
    else:
        # squared chin: flat front and underside
        ch = [((0, -0.1, 1), 0.95), ((0, -1, 0.15), 0.95), (1, -0.2, 0.4), (-1, -0.2, 0.4), (0, -0.7, 0.7), (0.6, -0.3, 0.7),
              (-0.6, -0.3, 0.7), (0, 0, -1), (0, 1, 0)]
        head.add(Gem(L["chin"] + np.array([0, 0.0015, -0.008]), (0.0135, 0.0098, 0.0125), dirs=ch, shrink=0.96), 0.006)
        for s, side in _sides():   # jaw line: faceted bar from the chin back to the lower jowl
            head.add(TaperPrism(np.array([s * 0.0095, 0.2875, 0.2770]), np.array([s * 0.0405, 0.2935, 0.2335]), 0.0098, 0.0150 * hj,
                                n=5, up=(0, -1, 0.2)), 0.009)
    # heavy V brow ridge: a sharp-edged bar over each eye, its inner end lower (the frown). Rounded heads keep it
    # mostly planar: a fully round bar reads as a sausage over the eye, the concept's brow is a fur ridge (art 03)
    if hero:
        # a soft brow shelf over each eye (art 03, 08): one flattened mass along the brow line that melts into the
        # forehead and the face mass (no bar, no crease above it), its outer end inside the skull outline
        # heavier than cats2 (art 03: Mango's brow overhangs the almond eye; art 08, 12: Cash's is a hard ridge, its
        # inner end low, a standing scowl that brow_angry deepens)
        for s, side in _sides():
            if wedge:
                b_out = np.array([s * 0.0420, 0.3668, 0.2712])
                b_in = np.array([s * 0.0092, 0.3522, 0.2982])
            else:
                b_out = np.array([s * 0.0412, 0.3656, 0.2722])
                b_in = np.array([s * 0.0096, 0.3540, 0.2962])
            ax = normalize(b_out - b_in)
            nb = normalize(np.array([0.0, 0.42, 0.91]))
            half = float(np.linalg.norm(b_out - b_in)) / 2 + 0.003
            if wedge:
                c = (b_out + b_in) / 2 - nb * 0.0002
                head.add(Gem(c, (half, 0.0086, 0.0094), rot_from_axes(ax, nb), dirs=14, shrink=0.95), 0.0080)
            else:
                # V3 (art 01): Mango's heavier scowling brow over the almond
                c = (b_out + b_in) / 2 - nb * 0.0004
                head.add(Ellipsoid(c, (half, 0.0084, 0.0092), rot_from_axes(ax, nb)), 0.009)
        for s, side in _sides():
            head.add(Sphere(L["eye_c_" + side], L["eye_rim"]), 0.004)
    else:
        head_round = _sdf.ROUND
        _sdf.ROUND = head_round * 0.3
        for s, side in _sides():
            b_out = np.array([s * 0.0470, 0.3665, 0.2675])
            b_in = np.array([s * 0.0085, 0.3545, 0.2955])
            head.add(TaperPrism(b_out, b_in, 0.0074, 0.0060, n=4, up=(0, 0.55, 0.84), phase=45.0, end_round=1.2), 0.0060)
        _sdf.ROUND = head_round
        # frown furrow between the brows
        head.sub(Ellipsoid((0, 0.3632, 0.2935), (0.0036, 0.0085, 0.0060)), 0.003)
        # fur fill around the eyeballs (keeps the eyeball inside the head outside the window)
        for s, side in _sides():
            head.add(Sphere(L["eye_c_" + side], L["eye_rim"]), 0.006)
    # carved planes over the whole head: forehead and crown flats, jaw underside (the hero head keeps its round
    # forehead: the shave's zone border showed as a step across the brow)
    if not hero:
        head.sub(Chisel((0, 0.3742, 0.2700), (0, 0.6, 0.8), (0, 0.376, 0.264), (0.030, 0.014, 0.018)), 0.003)
    # ears: cupped plates with a thick rim and a deep hollow
    for s, side in _sides():
        head.add(ear_node(L, side, variant), 0.010)
    return head
