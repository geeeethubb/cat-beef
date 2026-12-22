"""Four silver el cars (original design, no agency marks) laid out along -Z from the origin.

Car 0's front face is at z = 0; car k spans z in [-(k*(L+gap)) - L, -(k*(L+gap))]. x = layout.train.x, wheels on
layout.el.railY. Runtime slides the root (cb_name 'train_root') along Z."""
import math

from .kit import oface
from .mesh import MB
from .util import LAYOUT

T = LAYOUT["train"]
E = LAYOUT["el"]
L = T["carLength"]
W = T["width"]
H = T["height"]
X = T["x"]
RAIL = E["railY"]
GAP = 0.9
N = T["cars"]

Y_FLOOR = RAIL + 0.42          # bottom of the body skirt
Y_BELT = RAIL + 1.25           # bottom of the window band
Y_WTOP = RAIL + 2.2            # top of the window band
Y_EAVE = RAIL + 2.95           # side wall top
Y_ROOF = RAIL + H              # roof crown


def car_offsets():
    return [-k * (L + GAP) for k in range(N)]


def _section():
    """Half cross-section (x >= 0) from the skirt bottom over the roof crown: list of (x, y, material)."""
    hw = W / 2
    pts = [(hw - 0.06, Y_FLOOR, "train_flute"), (hw, Y_FLOOR + 0.12, "train_flute"), (hw, Y_BELT - 0.06, "train_stripe"),
           (hw, Y_BELT + 0.06, "train_steel"), (hw, Y_WTOP, "train_steel"), (hw - 0.01, Y_EAVE, "train_roof")]
    for k in range(1, 6):
        a = math.radians(90 * k / 6)
        pts.append(((hw - 0.01) * math.cos(a), Y_EAVE + (Y_ROOF - Y_EAVE) * math.sin(a), "train_roof"))
    pts.append((0.0, Y_ROOF, "train_roof"))
    return pts


def car(z0):
    """One car with its front face at z0 (running toward -z)."""
    mb = MB("car")
    z1 = z0 - L
    half = _section()
    # right side (x>0) then left side mirrored: build both from the half profile
    for side in (1, -1):
        for i in range(len(half) - 1):
            (xa, ya, ma), (xb, yb, _) = half[i], half[i + 1]
            pa0, pb0 = (X + side * xa, ya, z0), (X + side * xb, yb, z0)
            pa1, pb1 = (X + side * xa, ya, z1), (X + side * xb, yb, z1)
            nx, ny = (yb - ya), -(xb - xa)          # outward for the right half walked bottom -> top
            n = (side * nx, ny, 0.0)
            mat = ma
            # the window band (between belt and window top) is split into windows / pillars / doors along z
            if abs(xa - W / 2) < 1e-6 and abs(xb - W / 2) < 1e-6 and ya >= Y_BELT + 0.05 and yb <= Y_WTOP + 1e-6:
                _window_band(mb, side, z0, z1, ya, yb)
                continue
            oface(mb, [pa0, pb0, pb1, pa1], n, mat, dens=1.0 if mat != "train_roof" else 0.6)
    # door panels overlay on the lower side (doors span floor to window top)
    for side in (1, -1):
        for dz in _door_centres(z0):
            x = X + side * (W / 2 + 0.008)
            pts = [(x, Y_FLOOR + 0.05, dz + 0.65), (x, Y_FLOOR + 0.05, dz - 0.65), (x, Y_WTOP + 0.05, dz - 0.65),
                   (x, Y_WTOP + 0.05, dz + 0.65)]
            oface(mb, pts, (side, 0, 0), "train_door", dens=1.2)
    # ends: flat bulkheads with a door window and a destination sign
    for zz, nz in ((z0, 1.0), (z1, -1.0)):
        ring = [(X + x, y) for (x, y, _) in half] + [(X - x, y) for (x, y, _) in reversed(half[1:-1])]
        pts = [(x, y, zz) for (x, y) in ring]
        oface(mb, pts, (0, 0, nz), "train_end", dens=0.8)
        oface(mb, [(X - 0.42, Y_BELT - 0.2, zz + nz * 0.01), (X + 0.42, Y_BELT - 0.2, zz + nz * 0.01),
                   (X + 0.42, Y_WTOP, zz + nz * 0.01), (X - 0.42, Y_WTOP, zz + nz * 0.01)], (0, 0, nz), "train_window",
              dens=1.0)
        oface(mb, [(X + 0.6, Y_WTOP + 0.12, zz + nz * 0.01), (X + 1.25, Y_WTOP + 0.12, zz + nz * 0.01),
                   (X + 1.25, Y_WTOP + 0.42, zz + nz * 0.01), (X + 0.6, Y_WTOP + 0.42, zz + nz * 0.01)], (0, 0, nz),
              "train_sign", dens=1.5)
    # underframe + bogies + wheels
    mb.box((X - W / 2 + 0.25, RAIL + 0.3, z1 + 0.4), (X + W / 2 - 0.25, Y_FLOOR, z0 - 0.4), "train_dark", skip=("+y",),
           dens=0.3)
    for bz in (z0 - 2.6, z1 + 2.6):
        mb.box((X - 1.05, RAIL + 0.22, bz - 1.3), (X + 1.05, RAIL + 0.62, bz + 1.3), "train_dark", skip=("+y",), dens=0.4)
        for wz in (bz - 0.95, bz + 0.95):
            for s in (-1, 1):
                cx = X + s * 0.78
                mb.cyl((cx - s * 0.06, RAIL + 0.4, wz), (cx + s * 0.06, RAIL + 0.4, wz), 0.4, "train_wheel", n=10,
                       dens=0.5)
    # roof AC pods
    for rz in (z0 - 3.5, z1 + 3.5):
        mb.box((X - 0.75, Y_ROOF - 0.08, rz - 1.4), (X + 0.75, Y_ROOF + 0.25, rz + 1.4), "train_roof", skip=("-y",),
               dens=0.5)
    return mb


def _door_centres(z0):
    return [z0 - 2.4, z0 - L / 2, z0 - L + 2.4]


def _window_band(mb, side, z0, z1, ya, yb):
    x = X + side * W / 2
    doors = _door_centres(z0)
    # window bays between doors: windows 1.1 m wide with 0.25 m pillars
    edges = [z0 - 0.35]
    for dc in doors:
        edges += [dc + 0.75, dc - 0.75]
    edges.append(z1 + 0.35)
    edges = sorted(edges, reverse=True)
    segs = [(edges[i], edges[i + 1]) for i in range(0, len(edges), 2)]
    cuts = [(za, zb, "bay") for (za, zb) in segs]
    prev = z0
    for (za, zb, kind) in cuts:
        if prev > za + 1e-6:
            oface(mb, [(x, ya, prev), (x, ya, za), (x, yb, za), (x, yb, prev)], (side, 0, 0), "train_steel", dens=1.0)
        n = max(1, int(round((za - zb) / 1.35)))
        for k in range(n):
            wa = za - (za - zb) * k / n
            wb = za - (za - zb) * (k + 1) / n
            p = 0.13
            oface(mb, [(x, ya, wa), (x, ya, wa - p), (x, yb, wa - p), (x, yb, wa)], (side, 0, 0), "train_steel", dens=1.0)
            oface(mb, [(x, ya, wb + p), (x, ya, wb), (x, yb, wb), (x, yb, wb + p)], (side, 0, 0), "train_steel", dens=1.0)
            oface(mb, [(x, ya, wa - p), (x, ya, wb + p), (x, yb, wb + p), (x, yb, wa - p)], (side, 0, 0), "train_window",
                  dens=1.2)
        prev = zb
    if prev > z1 + 1e-6:
        oface(mb, [(x, ya, prev), (x, ya, z1), (x, yb, z1), (x, yb, prev)], (side, 0, 0), "train_steel", dens=1.0)
    # door windows (inside the door strips)
    for dc in doors:
        oface(mb, [(x + side * 0.012, ya + 0.05, dc + 0.55), (x + side * 0.012, ya + 0.05, dc - 0.55),
                   (x + side * 0.012, yb - 0.05, dc - 0.55), (x + side * 0.012, yb - 0.05, dc + 0.55)], (side, 0, 0),
              "train_window", dens=1.2)


def gangways():
    mb = MB("gangways")
    for k in range(N - 1):
        za = -k * (L + GAP) - L
        zb = za - GAP
        mb.box((X - 0.6, Y_FLOOR + 0.1, zb), (X + 0.6, Y_WTOP + 0.2, za), "train_dark", skip=("+z", "-z"), dens=0.3)
    return mb


def build():
    return [car(z0) for z0 in car_offsets()], gangways()
