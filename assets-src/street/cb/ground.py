"""Street, sidewalks and curbs. Vertex-lit: tiling texture on UV 'tile' x baked light in COLOR_0.

The grid is a tensor grid whose spacing is fine where the gameplay cameras look (z ~ +6 .. -24) and coarse far away,
so the baked sun shadows of el columns, lamp, cars and buildings keep a usable resolution.
"""
import math
import random

from .mesh import MB
from .util import LAYOUT

L = LAYOUT
ST = L["street"]
SWL = L["sidewalkLeft"]
SWR = L["sidewalkRight"]
CURB_W = 0.15
SW_H = SWL.get("height", 0.15)
ASPHALT_TILE = 3.0
SLAB = 1.5


def _z_lines(z_hi, z_lo, fine=(6.0, -24.0), step_fine=0.3, step_mid=0.6, grow=1.18, max_step=4.0):
    """Monotonic list of z lines from z_hi down to z_lo, fine inside `fine`, growing outside."""
    zs = [z_hi]
    z = z_hi
    while z > z_lo + 1e-6:
        if fine[1] <= z <= fine[0] + 1e-6:
            st = step_fine
        elif z > fine[0]:
            st = step_mid
        else:
            st = min(max_step, max(step_mid, (fine[1] - z) * (grow - 1.0) + step_mid))
        z = max(z_lo, z - st)
        zs.append(z)
    return zs


def _x_lines(x0, x1, step):
    n = max(1, int(math.ceil((x1 - x0) / step - 1e-6)))
    return [x0 + (x1 - x0) * i / n for i in range(n + 1)]


def street():
    mb = MB("ground_street")
    x0, x1 = ST["xMin"], ST["xMax"]
    z_hi, z_lo = ST["zNear"], ST["zFar"]
    xs = _x_lines(x0, x1, 0.3)
    zs = _z_lines(z_hi, z_lo)
    s = 1.0 / ASPHALT_TILE
    for j in range(len(zs) - 1):
        for i in range(len(xs) - 1):
            a, b = xs[i], xs[i + 1]
            za, zb = zs[j], zs[j + 1]
            pts = [(a, 0.0, za), (b, 0.0, za), (b, 0.0, zb), (a, 0.0, zb)]
            uv = [(q[0] * s, -q[2] * s) for q in pts]
            mb.face(pts, "asphalt", uv={"tile": uv}, share=True)
    return mb


def _slab_uv(variant, rot, fu, fv):
    """UV inside the sidewalk atlas quadrant for a slab variant (0..2), rotation 0..3, local (fu, fv) in [0,1]."""
    for _ in range(rot):
        fu, fv = fv, 1.0 - fu
    qx, qy = variant % 2, variant // 2
    eps = 2.0 / 1024
    u = qx * 0.5 + eps + fu * (0.5 - 2 * eps)
    # atlas row 0 is the TOP of the image; Blender UV v=1 is the top
    v = 1.0 - (qy * 0.5 + eps + (1.0 - fv) * (0.5 - 2 * eps))
    return (u, v)


def _sidewalk(mb, xa, xb, z_hi, z_lo, seed, curb_x, curb_side):
    """Slab pavement between xa..xb (xb at the curb when curb_side=+1), subdivided for vertex lighting."""
    r = random.Random(seed)
    y = SW_H
    # slab columns across: full slabs from the building line, partial slab at the curb
    cols = []
    x = xa
    while x < xb - 1e-6:
        nx = min(xb, x + SLAB)
        cols.append((x, nx))
        x = nx
    z = z_hi
    while z > z_lo + 1e-6:
        nz = max(z_lo, z - SLAB)
        fine = -24.0 <= nz and z <= 8.0
        sub_z = 4 if fine else 1
        for (ca, cb) in cols:
            var = r.randint(0, 2)
            rot = r.randint(0, 3)
            sub_x = max(1, int(round((cb - ca) / 0.375))) if fine else 1
            for j in range(sub_z):
                for i in range(sub_x):
                    a = ca + (cb - ca) * i / sub_x
                    b = ca + (cb - ca) * (i + 1) / sub_x
                    za = z - (z - nz) * j / sub_z
                    zb = z - (z - nz) * (j + 1) / sub_z
                    pts = [(a, y, za), (b, y, za), (b, y, zb), (a, y, zb)]
                    uv = [_slab_uv(var, rot, (q[0] - ca) / SLAB, (z - q[2]) / SLAB) for q in pts]
                    mb.face(pts, "sidewalk", uv={"tile": uv}, share=False)
        z = nz


def _curb(mb, x_face, z_hi, z_lo, side, seed):
    """Curb top strip (CURB_W wide at y=SW_H) + vertical face at x_face facing `side` (+1 -> +X)."""
    r = random.Random(seed)
    y = SW_H
    xt0, xt1 = (x_face - CURB_W, x_face) if side > 0 else (x_face, x_face + CURB_W)
    z = z_hi
    while z > z_lo + 1e-6:
        fine = -24.0 <= z <= 8.0
        st = 0.75 if fine else 3.0
        nz = max(z_lo, z - st)
        k = r.randint(0, 3)
        # curb strip k occupies atlas rows [512 + k*128, 512 + (k+1)*128) of the right half
        v_top = 1.0 - (512 + k * 128 + 2) / 1024.0
        v_mid = 1.0 - (512 + k * 128 + 52) / 1024.0
        v_bot = 1.0 - (512 + k * 128 + 104) / 1024.0
        L_ = (z - nz) / SLAB * (0.5 - 4 / 1024)
        ua = 0.5 + 2 / 1024 + r.uniform(0.0, max(0.0, 0.5 - 4 / 1024 - L_))
        ub = ua + L_
        # top
        if side > 0:
            pts = [(xt0, y, z), (xt1, y, z), (xt1, y, nz), (xt0, y, nz)]
            uv = [(ua, v_top), (ua, v_mid), (ub, v_mid), (ub, v_top)]
        else:
            pts = [(xt0, y, z), (xt1, y, z), (xt1, y, nz), (xt0, y, nz)]
            uv = [(ua, v_mid), (ua, v_top), (ub, v_top), (ub, v_mid)]
        mb.face(pts, "sidewalk", uv={"tile": uv})
        # face
        if side > 0:
            pts = [(x_face, 0.0, z), (x_face, 0.0, nz), (x_face, y, nz), (x_face, y, z)]
        else:
            pts = [(x_face, 0.0, nz), (x_face, 0.0, z), (x_face, y, z), (x_face, y, nz)]
        uvf = [(ua, v_bot), (ub, v_bot), (ub, v_mid), (ua, v_mid)] if side > 0 else \
            [(ub, v_bot), (ua, v_bot), (ua, v_mid), (ub, v_mid)]
        mb.face(pts, "sidewalk", uv={"tile": uvf})
        z = nz


def sidewalks():
    mb = MB("ground_walk")
    # left: building line x=-3.6 .. curb top inner edge
    zn, zf = ST["zNear"], ST["zFar"]
    _sidewalk(mb, SWL["xMin"], SWL["xMax"] - CURB_W, zn, zf, 11, SWL["xMax"], +1)
    _curb(mb, SWL["xMax"], zn, zf, +1, 12)
    # right: curb at x=7.8 facing -X, pavement to 10.5
    _sidewalk(mb, SWR["xMin"] + CURB_W, SWR["xMax"], zn, zf, 13, SWR["xMin"], -1)
    _curb(mb, SWR["xMin"], zn, zf, -1, 14)
    return mb


def build():
    return {"ground_street": street(), "ground_walk": sidewalks()}
