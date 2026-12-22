"""Elevated railway: riveted steel bents, plate girders, stringers, ties and rails over the street.

One 9 m bay is modelled in local space (bent at z=0, girders running to z=-9) and instanced along the line, so a
single baked atlas region serves every bay (the sun is fixed and the structure repeats).
"""
import math

from .mesh import MB
from .util import LAYOUT

E = LAYOUT["el"]
XC = E["xCenter"]
COLS = E["columnsX"]
DECK = E["deckY"]
RAIL = E["railY"]
SP = E["columnSpacingZ"]
GIRDER_X = (COLS[0] + 0.35, COLS[1] - 0.35)      # main plate girders (3.05, 6.55)
GAUGE = 1.435
RAILS_X = (XC - GAUGE / 2 - 0.035, XC + GAUGE / 2 + 0.035)
WEB_H = 1.15
CAP_Y0 = DECK - 1.05                                # transverse cap girder bottom


def bay_positions():
    zs = []
    z = E["zFrom"]
    while z > E["zTo"] + 1e-6:
        zs.append(z)
        z -= SP
    return zs


def _ibeam_x(mb, x, z0, z1, y0, y1, fw, tf, tw, mat, outer=0, dens=1.0):
    """I-section running along z at x: flanges fw wide, tf thick, web tw thick. outer: +1/-1 side seen from street."""
    pts = [(-fw / 2, y0), (fw / 2, y0), (fw / 2, y0 + tf), (tw / 2, y0 + tf), (tw / 2, y1 - tf), (fw / 2, y1 - tf),
           (fw / 2, y1), (-fw / 2, y1), (-fw / 2, y1 - tf), (-tw / 2, y1 - tf), (-tw / 2, y0 + tf), (-fw / 2, y0 + tf)]
    prof = [(x + px, py) for px, py in pts]
    # extrude along -z: prism(profile in (side, up) plane). side = cross(dir, up) with dir=(0,0,-1), up=(0,1,0)
    # cross((0,0,-1),(0,1,0)) = (1,0,0)  -> side = +X
    mb.prism([(px - x, py - 0.0) for px, py in prof], (x, 0.0, z0), (x, 0.0, z1), mat, caps=True, dens=dens)


def _hcol(mb, x, z, y0, y1, mat, dens=1.0):
    """Built-up H column, flanges facing +/-Z, 0.4 x 0.4 (kept for reference; bays use _laced_col)."""
    fw, tf, tw, dp = 0.42, 0.035, 0.03, 0.4
    pts = [(-dp / 2, -fw / 2), (-dp / 2 + tf, -fw / 2), (-dp / 2 + tf, -tw / 2), (dp / 2 - tf, -tw / 2),
           (dp / 2 - tf, -fw / 2), (dp / 2, -fw / 2), (dp / 2, fw / 2), (dp / 2 - tf, fw / 2), (dp / 2 - tf, tw / 2),
           (-dp / 2 + tf, tw / 2), (-dp / 2 + tf, fw / 2), (-dp / 2, fw / 2)]
    pts = [(b, a) for a, b in pts]
    ring0 = [(x + px, y0, z + pz) for px, pz in pts]
    ring1 = [(x + px, y1, z + pz) for px, pz in pts]
    n = len(pts)
    area = sum(pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1] for i in range(n))
    for i in range(n):
        j = (i + 1) % n
        q = [ring0[i], ring0[j], ring1[j], ring1[i]]
        if area > 0:
            q = list(reversed(q))
        mb.face(q, mat, dens=dens)


COL_W = 0.46          # laced column: outside of the two channels (square)
CH_FL = 0.1           # channel flange width
CH_TF = 0.014         # flange thickness
CH_TW = 0.012         # web thickness
LACE_W = 0.065        # flat lacing bar
LACE_T = 0.014
LACE_FAR_Z = -28.0    # bays beyond this (about 30 m from the fight) drop the lacing bars (attr 2)


def _vprism(mb, prof, x, z, y0, y1, mat, dens=1.0, attr=0):
    """Vertical prism (no caps) of a closed profile [(x, z), ...] in either winding; normals point out of the solid."""
    from .kit import oface
    n = len(prof)
    area = sum(prof[i][0] * prof[(i + 1) % n][1] - prof[(i + 1) % n][0] * prof[i][1] for i in range(n))
    sg = 1.0 if area > 0 else -1.0
    for i in range(n):
        j = (i + 1) % n
        a, b = prof[i], prof[j]
        ex, ez = b[0] - a[0], b[1] - a[1]
        q = [(x + a[0], y0, z + a[1]), (x + b[0], y0, z + b[1]), (x + b[0], y1, z + b[1]), (x + a[0], y1, z + a[1])]
        oface(mb, q, (sg * ez, 0.0, -sg * ex), mat, dens=dens, attr=attr)


def _laced_col(mb, x, z, y0, y1, mat, dens=1.0):
    """Twin-channel latticed column (art 02 / 06): two channels, webs facing -X and +X, flanges toed in; the +Z and
    -Z faces are open and carry riveted tie plates at both ends and X-lacing between them.  The cameras look down -Z,
    so the lacing reads as a lattice with the street showing through.  Lacing bars carry attr=2 (far LOD)."""
    h = COL_W / 2
    fl, tf, tw = CH_FL, CH_TF, CH_TW
    for sx in (-1, 1):
        c = [(-h, -h), (-h + fl, -h), (-h + fl, -h + tf), (-h + tw, -h + tf), (-h + tw, h - tf), (-h + fl, h - tf),
             (-h + fl, h), (-h, h)]
        _vprism(mb, [(sx * px, pz) for px, pz in c], x, z, y0, y1, mat, dens=dens)
    ya, yb = y0 + 0.42, y1 - 0.55
    d = h + LACE_T / 2
    for sg in (1, -1):
        zf = z + sg * h
        zo = zf + sg * LACE_T
        lo_z, hi_z = min(zf, zo), max(zf, zo)
        for (p0, p1) in ((y0 + 0.02, ya), (yb, y1 - 0.02)):
            mb.box((x - h, p0, lo_z), (x + h, p1, hi_z), mat, skip=("-z",) if sg > 0 else ("+z",), dens=dens)
        span = yb - ya
        npan = max(2, int(round(span / 0.5)))
        ph = span / npan
        w_in = h - LACE_W * 0.5
        for k in range(npan):
            yl, yh = ya + k * ph, ya + (k + 1) * ph
            for (u0, u1) in ((-w_in, w_in), (w_in, -w_in)):
                mb.beam((x + u0, yl, z + sg * d), (x + u1, yh, z + sg * d), LACE_W, LACE_T, mat, up=(0.0, 0.0, 1.0),
                        caps=False, dens=0.5, attr=2)


def _gusset(mb, cx, side, y_top, reach, drop, mat, dens=0.8):
    """Flared knee plate in the bent plane (z = 0): from the column face up to the cap girder, concave edge."""
    from .kit import oface
    x0 = cx + side * COL_W / 2
    n = 7
    arc = []
    for k in range(n + 1):
        # concave quarter-ellipse from (x0, y_top - drop) to (x0 + side*reach, y_top)
        ang = k / n * math.pi / 2
        arc.append((x0 + side * reach * (1 - math.cos(ang)), y_top - drop * (1 - math.sin(ang))))
    th = 0.022
    # triangle fan from the corner (the plate is star-shaped about it), one tri per arc segment
    for k in range(n):
        for zz, nz in ((th / 2, 1.0), (-th / 2, -1.0)):
            oface(mb, [(x0, y_top, zz), (arc[k][0], arc[k][1], zz), (arc[k + 1][0], arc[k + 1][1], zz)], (0.0, 0.0, nz),
                  mat, dens=dens)
    pts = arc + [(x0, y_top)]
    # edge (flange angle) along the curve
    for k in range(len(pts) - 2):
        (ax_, ay), (bx, by) = pts[k], pts[k + 1]
        q = [(ax_, ay, -0.07), (bx, by, -0.07), (bx, by, 0.07), (ax_, ay, 0.07)]
        ex, ey = bx - ax_, by - ay
        nrm = (ey * -side, -ex * -side, 0.0)
        # outward = away from the column/girder corner (x0, y_top)
        mx, my = (ax_ + bx) / 2 - x0, (ay + by) / 2 - y_top
        if nrm[0] * mx + nrm[1] * my < 0:
            nrm = (-nrm[0], -nrm[1], 0.0)
        oface(mb, q, nrm, mat, dens=0.5)


def bay(detail=True):
    """One bay in local space: bent at z=0, span to z=-SP."""
    from .kit import oface
    mb = MB("el_bay")
    z0, z1 = 0.0, -SP
    # --- bent: columns, pedestals, knee braces, cap girder
    for cx in COLS:
        # pedestal: concrete footing with a chamfered top, cast base plate
        mb.box((cx - 0.48, 0.0, -0.48), (cx + 0.48, 0.42, 0.48), "el_concrete", skip=("-y", "+y"), dens=0.8)
        lo, hi = 0.48, 0.34
        for k in range(4):
            c0, s0 = math.cos(math.pi / 2 * k), math.sin(math.pi / 2 * k)

            def P(r, y, u, c0=c0, s0=s0):
                return (cx + c0 * r - s0 * u, y, s0 * r + c0 * u)
            oface(mb, [P(lo, 0.42, -lo), P(lo, 0.42, lo), P(hi, 0.56, hi), P(hi, 0.56, -hi)], (c0, 0.7, s0),
                  "el_concrete", dens=0.8)
        mb.box((cx - 0.34, 0.56, -0.34), (cx + 0.34, 0.62, 0.34), "el_steel", skip=("-y",), dens=0.8)
        _laced_col(mb, cx, 0.0, 0.62, CAP_Y0, "el_steel", dens=1.2)
        # flared knee plates up into the cap girder: a long one toward the deck centre, a short one outside
        sgn = 1 if cx < XC else -1
        _gusset(mb, cx, sgn, CAP_Y0, 1.05, 1.15, "el_steel")
        _gusset(mb, cx, -sgn, CAP_Y0, 0.3, 0.5, "el_steel")
    # cap girder (box girder across the street)
    mb.box((COLS[0] - 0.45, CAP_Y0, -0.3), (COLS[1] + 0.45, DECK, 0.3), "el_steel", dens=1.2)
    for k in range(9):
        xs = COLS[0] - 0.35 + (COLS[1] - COLS[0] + 0.7) * k / 8
        mb.box((xs - 0.05, CAP_Y0 + 0.03, 0.29), (xs + 0.05, DECK - 0.03, 0.315), "el_steel", skip=("-z",), dens=0.8,
               attr=1)
    # --- main plate girders along the bay
    for gi, gx in enumerate(GIRDER_X):
        _ibeam_x(mb, gx, z0 - 0.3, z1 + 0.3, DECK - WEB_H, DECK, 0.42, 0.04, 0.03, "el_steel", dens=1.3)
        outer = -1 if gi == 0 else 1
        if detail:
            n = 6
            for k in range(n):
                zz = z0 - 0.3 - (SP - 0.6) * (k + 0.5) / n
                side = outer
                xo = gx + side * 0.015
                mb.box((xo if side > 0 else xo - 0.11, DECK - WEB_H + 0.04, zz - 0.06),
                       (xo + 0.11 if side > 0 else xo, DECK - 0.04, zz + 0.06), "el_steel",
                       skip=("-x",) if side > 0 else ("+x",), dens=0.9, attr=1)
            # cover plates on the bottom flange near mid-span
            mb.box((gx - 0.22, DECK - WEB_H - 0.03, z1 + 2.2), (gx + 0.22, DECK - WEB_H, z0 - 2.2), "el_steel", dens=0.6,
                   skip=("+y",), attr=1)
    # lateral X-bracing between the girders at bottom-flange level
    if detail:
        yb = DECK - WEB_H + 0.08
        for (za, zb) in ((z0 - 0.4, z0 - SP / 2), (z0 - SP / 2, z1 + 0.4)):
            mb.beam((GIRDER_X[0], yb, za), (GIRDER_X[1], yb, zb), 0.08, 0.08, "el_steel", dens=0.5, caps=False, attr=1)
            mb.beam((GIRDER_X[1], yb, za), (GIRDER_X[0], yb, zb), 0.08, 0.08, "el_steel", dens=0.5, caps=False, attr=1)
    # --- stringers under the rails, ties, rails, guard timbers, walkway rail
    for rx in RAILS_X:
        _ibeam_x(mb, rx, z0, z1, DECK, DECK + 0.42, 0.3, 0.03, 0.02, "el_steel", dens=0.6)
    tie_y0, tie_y1 = DECK + 0.42, DECK + 0.62
    nt = int(SP / 0.75)
    for k in range(nt):
        zz = z0 - (k + 0.5) * SP / nt
        mb.box((COLS[0] + 0.05, tie_y0, zz - 0.12), (COLS[1] - 0.05, tie_y1, zz + 0.12), "el_tie", skip=("-y",), dens=0.7)
    for rx in RAILS_X:
        # rail: web + head on a base
        mb.box((rx - 0.07, tie_y1, z1), (rx + 0.07, tie_y1 + 0.03, z0), "el_rail", skip=("-y", "+z", "-z"), dens=0.5)
        mb.box((rx - 0.015, tie_y1 + 0.03, z1), (rx + 0.015, RAIL - 0.05, z0), "el_rail", skip=("-y", "+z", "-z", "+y"), dens=0.5)
        mb.box((rx - 0.036, RAIL - 0.05, z1), (rx + 0.036, RAIL, z0), "el_rail", skip=("-y", "+z", "-z"), dens=0.6)
    for gx in (COLS[0] + 0.1, COLS[1] - 0.1):
        mb.box((gx - 0.1, tie_y1, z1), (gx + 0.1, tie_y1 + 0.16, z0), "el_tie", skip=("-y", "+z", "-z"), dens=0.5)
    # handrail only along the far (east) edge: the street-side rail hid the train's window band from hood height.
    # The street-side fascia stops at DECK + 0.25 (was + 0.62) for the same reason.
    ex = COLS[1] + 0.05
    for k in range(4):
        zz = z0 - k * SP / 4
        mb.box((ex - 0.03, DECK + 0.62, zz - 0.03), (ex + 0.03, RAIL + 1.0, zz + 0.03), "el_steel", skip=("-y", "+y"),
               dens=0.4, attr=1)
    mb.beam((ex, RAIL + 1.0, z0), (ex, RAIL + 1.0, z1), 0.05, 0.05, "el_steel", caps=False, dens=0.4)
    mb.beam((ex, RAIL + 0.5, z0), (ex, RAIL + 0.5, z1), 0.035, 0.035, "el_steel", caps=False, dens=0.4)
    mb.box((ex - 0.05, DECK - 0.05, z1), (ex + 0.05, DECK + 0.62, z0), "el_steel", skip=("+z", "-z"), dens=0.8)
    ex = COLS[0] - 0.05
    mb.box((ex - 0.05, DECK - 0.05, z1), (ex + 0.05, DECK + 0.25, z0), "el_steel", skip=("+z", "-z"), dens=0.8)
    return mb


def build(quick=False):
    """Returns (template bay MB, list of z offsets)."""
    return bay(detail=True), bay_positions()
