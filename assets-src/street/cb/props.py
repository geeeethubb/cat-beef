"""Street furniture baked into one atlas: lamp, newspaper box, hydrant, trash, parked car, manhole, litter.
Also the emissive lamp lens (cb_name lamp_glow) and the manhole steam cards (cb_name manhole_steam)."""
import math
import random

from .mesh import MB, add, mul, unit
from .util import LAYOUT

R = random.Random(77)
SW = LAYOUT["sidewalkLeft"]["height"]


def _lathe(mb, cx, cz, prof, mat, n=12, y0=0.0, smooth=True, dens=1.0, cap_top=True, inward=False):
    """Surface of revolution around a vertical axis. prof: [(r, y), ...] bottom -> top."""
    from .kit import oface
    rings = []
    for (r, y) in prof:
        rings.append([(cx + r * math.cos(2 * math.pi * i / n), y0 + y, cz + r * math.sin(2 * math.pi * i / n)) for i in range(n)])
    sgn = -1.0 if inward else 1.0
    for k in range(len(rings) - 1):
        a, b = rings[k], rings[k + 1]
        (r0, ya), (r1, yb) = prof[k], prof[k + 1]
        for i in range(n):
            j = (i + 1) % n
            th = 2 * math.pi * (i + 0.5) / n
            # profile-segment normal in (r, y): (dy, -dr), rotated around the axis
            dr, dy = r1 - r0, yb - ya
            nr, ny = dy, -dr
            nrm = (sgn * nr * math.cos(th), sgn * ny, sgn * nr * math.sin(th))
            oface(mb, [a[i], a[j], b[j], b[i]], nrm if abs(nr) + abs(ny) > 1e-9 else (0, 1, 0), mat, smooth=smooth,
                  share=smooth, dens=dens)
    if cap_top and prof[-1][0] > 1e-4:
        oface(mb, list(rings[-1]), (0, 1, 0), mat, dens=dens)


def lamp():
    mb = MB("lamp")
    glow = MB("lamp_glow")
    from . import spec as S
    x, y0, z = S.LAMP_POS
    # base + tapered octagonal pole
    _lathe(mb, x, z, [(0.2, 0.0), (0.2, 0.08), (0.16, 0.12), (0.15, 0.5), (0.12, 0.62), (0.1, 0.66)], "lamp_paint",
           n=8, y0=y0, smooth=False, dens=1.4, cap_top=False)
    _lathe(mb, x, z, [(0.1, 0.66), (0.065, 6.6)], "lamp_paint", n=8, y0=y0, smooth=True, dens=1.2, cap_top=False)
    # curved arm toward the street (+X): quadratic bezier from the pole top
    top = (x, y0 + 6.6, z)
    p1 = (x + 0.2, y0 + 7.55, z)
    p2 = (x + 2.3, y0 + 7.55, z)
    prev = top
    N = 7
    for k in range(1, N + 1):
        t = k / N
        q = tuple((1 - t) ** 2 * top[i] + 2 * (1 - t) * t * p1[i] + t * t * p2[i] for i in range(3))
        mb.cyl(prev, q, 0.055 - 0.015 * t, "lamp_paint", n=6, caps=False, smooth=True, dens=1.0)
        prev = q
    # cobra head housing: tapered box hanging at the arm end, lens underneath (glow)
    hx = x + 2.3
    hy = y0 + 7.5
    hl, hw = 0.85, 0.34
    pts_top = [(hx - 0.15, hy + 0.1, z - hw * 0.35), (hx - 0.15, hy + 0.1, z + hw * 0.35),
               (hx + hl, hy + 0.02, z + hw * 0.5), (hx + hl, hy + 0.02, z - hw * 0.5)]
    pts_bot = [(hx - 0.15, hy - 0.06, z - hw * 0.35), (hx - 0.15, hy - 0.06, z + hw * 0.35),
               (hx + hl, hy - 0.12, z + hw * 0.5), (hx + hl, hy - 0.12, z - hw * 0.5)]
    from .kit import oface
    oface(mb, pts_top, (0, 1, 0), "lamp_paint", dens=1.5)
    for i in range(4):
        j = (i + 1) % 4
        q = [pts_bot[i], pts_bot[j], pts_top[j], pts_top[i]]
        c = tuple(sum(p[k] for p in q) / 4 for k in range(3))
        n = (c[0] - (hx + hl / 2), 0.0, c[2] - z)
        oface(mb, q, unit(n) if abs(n[0]) + abs(n[2]) > 1e-6 else (1, 0, 0), "lamp_paint", dens=1.5)
    # lens (emissive, separate object for runtime control)
    lens = [(hx - 0.05, hy - 0.125, z - hw * 0.3), (hx - 0.05, hy - 0.125, z + hw * 0.3),
            (hx + hl - 0.08, hy - 0.16, z + hw * 0.42), (hx + hl - 0.08, hy - 0.16, z - hw * 0.42)]
    oface(glow, lens, (0, -1, 0), "lamp_lens")
    # bulge of the refractor
    c = (hx + hl * 0.45, hy - 0.23, z)
    for i in range(4):
        j = (i + 1) % 4
        oface(glow, [lens[i], lens[j], c], (0, -1, 0), "lamp_lens")
    # small sign on the pole: original street-name blade + no-parking pictogram
    sx, sy = x - 0.075, y0 + 2.5
    mb.box((sx - 0.012, sy, z - 0.15), (sx + 0.0, sy + 0.45, z + 0.15), "sign_noparking", dens=3.0)
    return mb, glow


def news_box():
    mb = MB("newsbox")
    x, z = -3.05, 2.3
    y = SW
    w, d, h = 0.5, 0.42, 1.05
    # legs
    for dx in (-0.18, 0.18):
        for dz in (-0.18, 0.18):
            mb.box((x + dx - 0.02, y, z + dz - 0.02), (x + dx + 0.02, y + 0.32, z + dz + 0.02), "lamp_paint", dens=1.0)
    mb.box((x - d / 2, y + 0.32, z - w / 2), (x + d / 2, y + h, z + w / 2), "newsbox_blue", dens=2.0, skip=("-y",))
    # coin/window front (+X face) gets the authored front texture
    from .kit import facing_x, rect
    F = facing_x(x + d / 2 + 0.004, +1)
    rect(mb, F, -z - w / 2 + 0.03, -z + w / 2 - 0.03, y + 0.36, y + h - 0.04, 0.0, "newsbox_front", dens=3.0,
         uvfn=lambda u, v: ((u - (-z - w / 2 + 0.03)) / (w - 0.06), (v - (y + 0.36)) / (h - 0.4)))
    # sloped lid
    mb.box((x - d / 2 - 0.02, y + h, z - w / 2 - 0.02), (x + d / 2 + 0.04, y + h + 0.05, z + w / 2 + 0.02), "newsbox_blue",
           dens=2.0)
    return mb


def hydrant(x=-1.58, z=-11.6):
    mb = MB("hydrant")
    y = SW
    _lathe(mb, x, z, [(0.15, 0.0), (0.15, 0.05), (0.11, 0.07), (0.11, 0.5), (0.13, 0.52), (0.13, 0.57), (0.1, 0.6),
                      (0.09, 0.66), (0.05, 0.71), (0.02, 0.73)], "hydrant_paint", n=10, y0=y, smooth=True, dens=2.0)
    # side outlets + pentagon nut
    for sgn in (-1, 1):
        mb.cyl((x, y + 0.42, z), (x, y + 0.42, z + sgn * 0.19), 0.045, "hydrant_paint", n=8, dens=2.0)
    mb.cyl((x, y + 0.4, z), (x + 0.2, y + 0.4, z), 0.06, "hydrant_paint", n=8, dens=2.0)
    return mb


def trash_bags():
    mb = MB("bags")
    spots = [(-1.72, -7.7, 0.32), (-1.5, -8.15, 0.28), (-1.95, -8.35, 0.34), (-1.7, -8.75, 0.26), (-1.55, -7.25, 0.22),
             (-1.95, -7.95, 0.24)]
    for (x, z, r) in spots:
        _bag(mb, (x, SW, z), r, "bag_black" if R.random() < 0.8 else "bag_white", seed=int(x * 100 + z * 10))
    return mb


def _bag(mb, c, r, mat, seed=0, n=10):
    """Garbage bag (critique: the bags read as spheres): slumped pear body spreading on the pavement, folds,
    a gathered neck and a tied knot with two ears; leans a little, as if dumped on the pile."""
    from .kit import oface
    rr = random.Random(seed)
    H = r * rr.uniform(1.8, 2.25)
    lx, lz = rr.uniform(-0.3, 0.3) * r, rr.uniform(-0.3, 0.3) * r
    ph = [rr.uniform(0, 6.28) for _ in range(3)]
    prof = [(0.0, 0.72), (0.07, 1.0), (0.22, 1.1), (0.4, 1.06), (0.58, 0.92), (0.72, 0.66), (0.83, 0.34), (0.9, 0.13)]
    rings, axis = [], []
    for t, sc in prof:
        y = c[1] + 0.005 + H * t
        ax_ = (c[0] + lx * t, y, c[2] + lz * t)
        ring = []
        for i in range(n):
            a = 2 * math.pi * i / n
            fold = 0.10 * math.sin(3 * a + ph[0]) + 0.07 * math.sin(5 * a + ph[1] + 3 * t) + 0.05 * math.sin(7 * a + ph[2])
            k = sc * (1.0 + fold * math.sin(math.pi * min(1.0, t * 1.2)))
            ring.append((ax_[0] + r * k * math.cos(a), y, ax_[2] + r * k * math.sin(a)))
        rings.append(ring)
        axis.append(ax_)
    for j in range(len(rings) - 1):
        a_, b_ = rings[j], rings[j + 1]
        mid = tuple((axis[j][q] + axis[j + 1][q]) / 2 for q in range(3))
        for i in range(n):
            k = (i + 1) % n
            q = [a_[i], a_[k], b_[k], b_[i]]
            cen = tuple(sum(p_[t] for p_ in q) / 4 for t in range(3))
            oface(mb, q, (cen[0] - mid[0], 0.25 * (j - 2), cen[2] - mid[2]), mat, smooth=True, share=True, dens=0.9)
    top = rings[-1]
    tip = (axis[-1][0], axis[-1][1] + H * 0.05, axis[-1][2])
    for i in range(n):
        k = (i + 1) % n
        oface(mb, [top[i], top[k], tip], (0, 1, 0), mat, smooth=True, share=True, dens=0.9)
    # knot ears: two flattened flaps sticking up and out of the neck
    for sgn in (-1, 1):
        a = ph[0] + (0 if sgn > 0 else math.pi)
        dx, dz = math.cos(a), math.sin(a)
        base = tip
        e0 = (base[0] - dz * 0.03, base[1], base[2] + dx * 0.03)
        e1 = (base[0] + dz * 0.03, base[1], base[2] - dx * 0.03)
        e2 = (base[0] + dx * r * 0.45, base[1] + r * 0.32, base[2] + dz * r * 0.45)
        oface(mb, [e0, e1, e2], (dz, 0.2, -dx), mat, dens=0.9)
        oface(mb, [e1, e0, e2], (-dz, 0.2, dx), mat, dens=0.9)


def _blob(mb, c, r, mat, seed=0, n=8, m=5):
    """Lumpy closed blob (garbage bag, crumpled paper) with a flattened bottom."""
    from .kit import oface
    rr = random.Random(seed)
    phase = [rr.uniform(0, 6.28) for _ in range(4)]
    rings = []
    for j in range(m + 1):
        th = math.pi * j / m
        ring = []
        for i in range(n):
            ph = 2 * math.pi * i / n
            k = 1.0 + 0.12 * math.sin(3 * ph + phase[0]) * math.sin(th) + 0.08 * math.sin(2 * th + phase[1])
            yk = 0.78 if math.cos(th) < 0 else 1.0
            ring.append((c[0] + r * k * math.sin(th) * math.cos(ph), c[1] + r * yk * math.cos(th),
                         c[2] + r * k * math.sin(th) * math.sin(ph)))
        rings.append(ring)
    for j in range(m):
        a, b = rings[j], rings[j + 1]
        for i in range(n):
            k = (i + 1) % n
            if j == 0:
                q = [a[i], b[i], b[k]]
            elif j == m - 1:
                q = [a[i], b[i], a[k]]
            else:
                q = [a[i], b[i], b[k], a[k]]
            cen = tuple(sum(p[t] for p in q) / len(q) for t in range(3))
            oface(mb, q, (cen[0] - c[0], cen[1] - c[1], cen[2] - c[2]), mat, smooth=True, share=True, dens=0.9)


def trash_can(x=-1.55, z=-14.6):
    mb = MB("can")
    y = SW
    _lathe(mb, x, z, [(0.2, 0.0), (0.27, 0.85), (0.285, 0.86), (0.285, 0.9)], "wire_basket", n=12, y0=y, smooth=True,
           dens=1.5, cap_top=False)
    # inside wall (seen over the rim) + trash surface
    _lathe(mb, x, z, [(0.26, 0.7), (0.275, 0.88)], "wire_basket", n=12, y0=y, smooth=True, dens=1.0, cap_top=False,
           inward=True)
    _lathe(mb, x, z, [(0.26, 0.72), (0.05, 0.8)], "trash_fill", n=12, y0=y, smooth=True, dens=1.0, cap_top=False)
    return mb


def parked_car():
    """Generic boxy 80s sedan (no badges). Faces +Z (yaw 0 in layout)."""
    mb = MB("parked")
    px, py, pz = LAYOUT["parkedCar"]["pos"]
    yaw = LAYOUT["parkedCar"].get("yawDeg", 0)
    L_, W_ = 4.7, 1.8
    hw = W_ / 2
    # side profile (z, y) of the body, front at +z
    body = [(-2.35, 0.32), (2.3, 0.32), (2.36, 0.45), (2.32, 0.72), (1.25, 0.82), (-2.2, 0.86), (-2.36, 0.72), (-2.38, 0.45)]
    cabin = [(1.15, 0.84), (0.45, 1.33), (-1.05, 1.36), (-1.75, 0.86)]
    from .kit import oface

    def P(zz, yy, s):
        return (px + s * hw, py + yy, pz + zz)

    def band(prof, s_in, mat, closed=True, inset=0.0):
        n = len(prof)
        rng = range(n) if closed else range(n - 1)
        for i in rng:
            j = (i + 1) % n
            a, b = prof[i], prof[j]
            q = [(px - hw + inset, py + a[1], pz + a[0]), (px + hw - inset, py + a[1], pz + a[0]),
                 (px + hw - inset, py + b[1], pz + b[0]), (px - hw + inset, py + b[1], pz + b[0])]
            # outward normal from the profile segment direction
            dz, dy = b[0] - a[0], b[1] - a[1]
            nrm = (0.0, -dz, dy)
            oface(mb, q, unit(nrm) if abs(dz) + abs(dy) > 1e-9 else (0, 1, 0), mat, dens=1.2)

    band(body, 1, "car_paint")
    for s in (-1, 1):
        pts = [(px + s * hw, py + y, pz + zz) for zz, y in body]
        oface(mb, pts, (s, 0, 0), "car_paint", dens=1.2)
    # cabin (greenhouse) slightly narrower, windows on the sides and windshields
    ins = 0.1
    cab = cabin + [(-1.75, 0.84)]
    n = len(cabin)
    for i in range(n - 1):
        a, b = cabin[i], cabin[i + 1]
        q = [(px - hw + ins, py + a[1], pz + a[0]), (px + hw - ins, py + a[1], pz + a[0]),
             (px + hw - ins, py + b[1], pz + b[0]), (px - hw + ins, py + b[1], pz + b[0])]
        dz, dy = b[0] - a[0], b[1] - a[1]
        mat = "car_glass" if i != 1 else "car_paint"
        oface(mb, q, unit((0.0, -dz, dy)), mat, dens=1.2)
    for s in (-1, 1):
        pts = [(px + s * (hw - ins), py + y, pz + zz) for zz, y in cabin]
        oface(mb, pts, (s, 0, 0), "car_glass", dens=1.2)
        # pillars
        mb.box((px + s * (hw - ins) - 0.01, py + 0.86, pz - 0.38), (px + s * (hw - ins) + 0.01, py + 1.32, pz - 0.28),
               "car_paint", dens=1.0)
    # bumpers, lights, grille
    mb.box((px - hw - 0.02, py + 0.3, pz + 2.3), (px + hw + 0.02, py + 0.46, pz + 2.45), "chrome", dens=1.5)
    mb.box((px - hw - 0.02, py + 0.3, pz - 2.5), (px + hw + 0.02, py + 0.46, pz - 2.36), "chrome", dens=1.5)
    mb.box((px - 0.55, py + 0.48, pz + 2.33), (px + 0.55, py + 0.68, pz + 2.37), "car_grille", dens=2.0)
    for s in (-1, 1):
        mb.box((px + s * 0.78 - 0.17, py + 0.5, pz + 2.33), (px + s * 0.78 + 0.17, py + 0.66, pz + 2.37), "car_headlight",
               dens=2.0)
        mb.box((px + s * 0.72 - 0.17, py + 0.52, pz - 2.42), (px + s * 0.72 + 0.17, py + 0.7, pz - 2.36), "car_taillight",
               dens=2.0)
    # wheels
    for zz in (1.45, -1.45):
        for s in (-1, 1):
            cx = px + s * (hw - 0.12)
            mb.cyl((cx - 0.11, py + 0.33, pz + zz), (cx + 0.11, py + 0.33, pz + zz), 0.33, "tire", n=12, dens=1.0)
            mb.cyl((cx + s * 0.112, py + 0.33, pz + zz), (cx + s * 0.118, py + 0.33, pz + zz), 0.2, "chrome", n=10, dens=1.0)
    # dark underbody so the gap reads
    mb.box((px - hw + 0.1, py + 0.18, pz - 2.2), (px + hw - 0.1, py + 0.32, pz + 2.2), "tire", skip=("+y",), dens=0.3)
    if yaw:
        mb.rot_y(yaw, origin=(px, 0, pz))
    return mb


def manhole():
    mb = MB("manhole")
    x, y, z = LAYOUT["manhole"]["pos"]
    n = 20
    r = 0.36
    c = (x, y + 0.006, z)
    ring = [(x + r * math.cos(2 * math.pi * i / n), y + 0.006, z + r * math.sin(2 * math.pi * i / n)) for i in range(n)]
    for i in range(n):
        j = (i + 1) % n
        from .kit import oface
        oface(mb, [c, ring[i], ring[j]], (0, 1, 0), "manhole_iron", dens=3.0,
              uv={"tile": [(0.5, 0.5), (0.5 + 0.5 * math.cos(2 * math.pi * i / n), 0.5 - 0.5 * math.sin(2 * math.pi * i / n)),
                           (0.5 + 0.5 * math.cos(2 * math.pi * j / n), 0.5 - 0.5 * math.sin(2 * math.pi * j / n))]})
    return mb


def litter():
    """Small crumpled papers, cups and cans along the gutters and the deli front."""
    mb = MB("litter")
    rr = random.Random(5)
    spots = []
    for _ in range(14):
        spots.append((rr.uniform(-1.12, -0.6), 0.0, rr.uniform(-30, 6)))          # left gutter
    for _ in range(8):
        spots.append((rr.uniform(-3.4, -1.4), SW, rr.uniform(-12, 4)))           # left sidewalk
    for _ in range(8):
        spots.append((rr.uniform(7.2, 7.75), 0.0, rr.uniform(-30, 6)))           # right gutter
    for _ in range(6):
        spots.append((rr.uniform(2.6, 3.4), 0.0, rr.uniform(-24, 2)))            # along the fence
    for (x, y, z) in spots:
        kind = rr.random()
        if kind < 0.5:
            _blob(mb, (x, y + 0.03, z), rr.uniform(0.035, 0.06), "paper", seed=int(x * 1000 + z * 7), n=5, m=3)
        elif kind < 0.75:
            a = rr.uniform(0, math.pi)
            d = (math.cos(a) * 0.09, 0.0, math.sin(a) * 0.09)
            mb.cyl((x, y + 0.035, z), (x + d[0], y + 0.035, z + d[2]), 0.033, "can_red" if rr.random() < 0.5 else "can_silver",
                   n=6, dens=1.0)
        else:
            a = rr.uniform(0, math.pi)
            d = (math.cos(a) * 0.11, 0.0, math.sin(a) * 0.11)
            mb.cyl((x, y + 0.04, z), (x + d[0], y + 0.04, z + d[2]), 0.04, "cup_white", n=6, dens=1.0, r2=0.03)
    return mb


def steam():
    """One broad plume (critique 8): three near-parallel cards facing the fight cameras (+Z, yawed -20..+18 deg),
    2.0 m wide x 2.9 m tall, staggered in depth; two texture variants (steam.png halves), the third card mirrored.
    Transparent, unlit; the node origin sits on the manhole so the runtime can sway / scale it via cb_name."""
    mb = MB("manhole_steam")
    x, y, z = LAYOUT["manhole"]["pos"]
    W, H = 2.0, 2.9
    cards = [(-20.0, -0.12, 0.10, 0, False), (4.0, 0.05, -0.02, 1, False), (18.0, 0.18, -0.16, 0, True)]
    for yaw, dx, dz, var, mirror in cards:
        a = math.radians(yaw)
        ux, uz = math.cos(a) * W / 2, -math.sin(a) * W / 2
        cx, cz = x + dx, z + dz
        pts = [(cx - ux, y + 0.02, cz - uz), (cx + ux, y + 0.02, cz + uz), (cx + ux, y + H, cz + uz),
               (cx - ux, y + H, cz - uz)]
        u0, u1 = var * 0.5 + 0.002, (var + 1) * 0.5 - 0.002
        if mirror:
            u0, u1 = u1, u0
        mb.face(pts, "steam", uv={"tile": [(u0, 0.0), (u1, 0.0), (u1, 1.0), (u0, 1.0)]})
    return mb


def build():
    lamp_mb, glow = lamp()
    props = MB("props")
    for m in (lamp_mb, news_box(), hydrant(), trash_bags(), trash_can(), parked_car(), manhole(), litter()):
        props.extend(m)
    return {"props": props, "lamp_glow": glow, "steam": steam()}
