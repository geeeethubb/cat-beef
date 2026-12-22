"""Signed-distance modelling on a dense numpy grid (negative inside).

All coordinates here are glTF / cat-contract model space: metres, +X = cat's left,
+Y up, +Z forward (the cat faces +Z). Conversion to Blender happens at mesh build.

Each primitive knows its axis-aligned bounds so it is only evaluated on the grid
block it can influence (bounds grown by the blend radius), which keeps a ~20 M voxel
grid with ~150 primitives to a few seconds.
"""
import math
import numpy as np

BIG = 1.0  # "far outside" value (metres)
# Softening of the faceted primitives, read when a primitive is CONSTRUCTED (anatomy sets it per section):
# 0 = as authored (Gem, TaperPrism and Chisel give big flat planes); 1 = their smooth counterparts (Gem -> its
# ellipsoid, TaperPrism -> a round cone of the same cross-section area, Chisel -> no cut). The hero cats use the
# rounded volumes and let the decimation and the runtime facet shading make the facets small.
ROUND = 0.0


def _v(a):
    return np.asarray(a, dtype=np.float64)


def normalize(v):
    v = _v(v)
    return v / max(1e-12, float(np.linalg.norm(v)))


def rot_from_axes(x_axis, y_axis):
    """Rotation matrix whose rows are the local axes (world -> local)."""
    x = normalize(x_axis)
    y = _v(y_axis) - x * float(np.dot(x, y_axis))
    y = normalize(y)
    z = np.cross(x, y)
    return np.stack([x, y, z])


def rot_euler(rx=0.0, ry=0.0, rz=0.0):
    """World->local matrix for a body rotated by XYZ euler (degrees), applied X then Y then Z."""
    rx, ry, rz = (math.radians(a) for a in (rx, ry, rz))
    cx, sx, cy, sy, cz, sz = math.cos(rx), math.sin(rx), math.cos(ry), math.sin(ry), math.cos(rz), math.sin(rz)
    Rx = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
    Ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    Rz = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    R = Rz @ Ry @ Rx  # local -> world
    return R.T


# ----------------------------------------------------------------------------- smooth ops

def smin(a, b, k):
    if k <= 0:
        return np.minimum(a, b)
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0.0, 1.0)
    return b * (1.0 - h) + a * h - k * h * (1.0 - h)


def smax(a, b, k):
    return -smin(-a, -b, k)


# ----------------------------------------------------------------------------- grid

class Grid:
    def __init__(self, lo, hi, h):
        self.h = float(h)
        lo = _v(lo)
        hi = _v(hi)
        # symmetric in x: samples at -K h .. K h
        K = int(math.ceil(max(abs(lo[0]), abs(hi[0])) / h))
        lo[0] = -K * h
        n = np.ceil((hi - lo) / h).astype(int) + 1
        n[0] = 2 * K + 1
        self.lo = lo
        self.shape = tuple(int(v) for v in n)
        self.axes = [lo[i] + self.h * np.arange(self.shape[i]) for i in range(3)]

    def block(self, bmin, bmax):
        bmin = _v(bmin)
        bmax = _v(bmax)
        i0 = np.floor((bmin - self.lo) / self.h).astype(int)
        i1 = np.ceil((bmax - self.lo) / self.h).astype(int) + 1
        i0 = np.clip(i0, 0, np.array(self.shape))
        i1 = np.clip(i1, 0, np.array(self.shape))
        if np.any(i1 <= i0):
            return None
        return tuple(slice(int(a), int(b)) for a, b in zip(i0, i1))

    def coords(self, sl):
        x = self.axes[0][sl[0]][:, None, None]
        y = self.axes[1][sl[1]][None, :, None]
        z = self.axes[2][sl[2]][None, None, :]
        return x, y, z


# ----------------------------------------------------------------------------- primitives

class Prim:
    """Base: subclasses implement dist(x, y, z) with broadcastable arrays and set bmin/bmax."""
    bmin = None
    bmax = None

    def dist(self, x, y, z):  # pragma: no cover
        raise NotImplementedError


def _local(p_c, R):
    dx, dy, dz = p_c
    lx = R[0, 0] * dx + R[0, 1] * dy + R[0, 2] * dz
    ly = R[1, 0] * dx + R[1, 1] * dy + R[1, 2] * dz
    lz = R[2, 0] * dx + R[2, 1] * dy + R[2, 2] * dz
    return lx, ly, lz


def _bounds_rot(c, half, R):
    """AABB of an oriented box with local half extents `half` and world->local R."""
    L = R.T  # local->world
    ext = np.abs(L) @ _v(half)
    return _v(c) - ext, _v(c) + ext


class Sphere(Prim):
    def __init__(self, c, r):
        self.c = _v(c)
        self.r = float(r)
        self.bmin, self.bmax = self.c - r, self.c + r

    def dist(self, x, y, z):
        return np.sqrt((x - self.c[0]) ** 2 + (y - self.c[1]) ** 2 + (z - self.c[2]) ** 2) - self.r


class Ellipsoid(Prim):
    """IQ's bound-corrected ellipsoid distance; R = world->local rotation (rows are axes)."""

    def __init__(self, c, r, R=None):
        self.c = _v(c)
        self.r = _v(r)
        self.R = None if R is None else _v(R)
        if self.R is None:
            self.bmin, self.bmax = self.c - self.r, self.c + self.r
        else:
            self.bmin, self.bmax = _bounds_rot(self.c, self.r, self.R)

    def dist(self, x, y, z):
        d = (x - self.c[0], y - self.c[1], z - self.c[2])
        if self.R is not None:
            d = _local(d, self.R)
        qx, qy, qz = d[0] / self.r[0], d[1] / self.r[1], d[2] / self.r[2]
        k0 = np.sqrt(qx * qx + qy * qy + qz * qz)
        k1 = np.sqrt((qx / self.r[0]) ** 2 + (qy / self.r[1]) ** 2 + (qz / self.r[2]) ** 2)
        return k0 * (k0 - 1.0) / np.maximum(k1, 1e-9)


class RoundCone(Prim):
    """Capsule with different end radii (exact, IQ)."""

    def __init__(self, a, b, ra, rb):
        self.a = _v(a)
        self.b = _v(b)
        self.ra = float(ra)
        self.rb = float(rb)
        r = max(ra, rb)
        self.bmin = np.minimum(self.a - ra, self.b - rb)
        self.bmax = np.maximum(self.a + ra, self.b + rb)

    def dist(self, x, y, z):
        a, b, r1, r2 = self.a, self.b, self.ra, self.rb
        ba = b - a
        l2 = float(np.dot(ba, ba))
        rr = r1 - r2
        a2 = l2 - rr * rr
        il2 = 1.0 / l2
        pax, pay, paz = x - a[0], y - a[1], z - a[2]
        yv = pax * ba[0] + pay * ba[1] + paz * ba[2]
        zv = yv - l2
        xvx = pax * l2 - ba[0] * yv
        xvy = pay * l2 - ba[1] * yv
        xvz = paz * l2 - ba[2] * yv
        x2 = xvx * xvx + xvy * xvy + xvz * xvz
        y2 = yv * yv * l2
        z2 = zv * zv * l2
        k = math.copysign(1.0, rr) * rr * rr * x2
        d1 = np.sqrt(x2 + z2) * il2 - r2
        d2 = np.sqrt(x2 + y2) * il2 - r1
        d3 = (np.sqrt(np.maximum(x2 * a2 * il2, 0.0)) + yv * rr) * il2 - r1
        return np.where(np.sign(zv) * a2 * z2 > k, d1, np.where(np.sign(yv) * a2 * y2 < k, d2, d3))


class Capsule(RoundCone):
    def __init__(self, a, b, r):
        super().__init__(a, b, r, r)


class RoundBox(Prim):
    def __init__(self, c, half, rnd=0.0, R=None):
        self.c = _v(c)
        self.half = _v(half)
        self.rnd = float(rnd)
        self.R = None if R is None else _v(R)
        hb = self.half + self.rnd
        if self.R is None:
            self.bmin, self.bmax = self.c - hb, self.c + hb
        else:
            self.bmin, self.bmax = _bounds_rot(self.c, hb, self.R)

    def dist(self, x, y, z):
        d = (x - self.c[0], y - self.c[1], z - self.c[2])
        if self.R is not None:
            d = _local(d, self.R)
        qx = np.abs(d[0]) - self.half[0]
        qy = np.abs(d[1]) - self.half[1]
        qz = np.abs(d[2]) - self.half[2]
        out = np.sqrt(np.maximum(qx, 0) ** 2 + np.maximum(qy, 0) ** 2 + np.maximum(qz, 0) ** 2)
        inside = np.minimum(np.maximum(qx, np.maximum(qy, qz)), 0.0)
        return out + inside - self.rnd


class HalfSpace(Prim):
    """Inside where (p - c) . n < 0. Bounded only by the user-supplied box."""

    def __init__(self, c, n, bmin, bmax):
        self.c = _v(c)
        self.n = normalize(n)
        self.bmin, self.bmax = _v(bmin), _v(bmax)

    def dist(self, x, y, z):
        return (x - self.c[0]) * self.n[0] + (y - self.c[1]) * self.n[1] + (z - self.c[2]) * self.n[2]


def _sd_triangle2d(px, py, p0, p1, p2):
    """IQ exact 2D triangle distance (vectorised)."""
    e0 = (p1[0] - p0[0], p1[1] - p0[1])
    e1 = (p2[0] - p1[0], p2[1] - p1[1])
    e2 = (p0[0] - p2[0], p0[1] - p2[1])
    v0 = (px - p0[0], py - p0[1])
    v1 = (px - p1[0], py - p1[1])
    v2 = (px - p2[0], py - p2[1])

    def seg(v, e):
        t = np.clip((v[0] * e[0] + v[1] * e[1]) / (e[0] * e[0] + e[1] * e[1]), 0.0, 1.0)
        return (v[0] - e[0] * t, v[1] - e[1] * t)

    pq0, pq1, pq2 = seg(v0, e0), seg(v1, e1), seg(v2, e2)
    s = math.copysign(1.0, e0[0] * e2[1] - e0[1] * e2[0])
    d0 = (pq0[0] ** 2 + pq0[1] ** 2, s * (v0[0] * e0[1] - v0[1] * e0[0]))
    d1 = (pq1[0] ** 2 + pq1[1] ** 2, s * (v1[0] * e1[1] - v1[1] * e1[0]))
    d2 = (pq2[0] ** 2 + pq2[1] ** 2, s * (v2[0] * e2[1] - v2[1] * e2[0]))
    dd = np.minimum(np.minimum(d0[0], d1[0]), d2[0])
    ss = np.minimum(np.minimum(d0[1], d1[1]), d2[1])
    return -np.sqrt(dd) * np.sign(ss)


class TriPrism(Prim):
    """2D triangle (in local u,v) extruded +-t/2 along local w, rounded by rnd.

    R rows are (u, v, w) world axes. pts are three (u, v) pairs. t may be a callable of
    the local u coordinate to taper the plate.
    """

    def __init__(self, c, R, pts, t, rnd=0.0):
        self.c = _v(c)
        self.R = _v(R)
        self.pts = [tuple(map(float, p)) for p in pts]
        self.t = t
        self.rnd = float(rnd)
        us = [p[0] for p in self.pts]
        vs = [p[1] for p in self.pts]
        tmax = t if not callable(t) else max(t(u) for u in np.linspace(min(us), max(us), 9))
        lo = np.array([min(us), min(vs), -tmax / 2]) - self.rnd
        hi = np.array([max(us), max(vs), tmax / 2]) + self.rnd
        cen = (lo + hi) / 2
        half = (hi - lo) / 2
        wc = self.c + self.R.T @ cen
        self.bmin, self.bmax = _bounds_rot(wc, half, self.R)

    def dist(self, x, y, z):
        lu, lv, lw = _local((x - self.c[0], y - self.c[1], z - self.c[2]), self.R)
        d2 = _sd_triangle2d(lu, lv, *self.pts)
        th = self.t(lu) if callable(self.t) else self.t
        dw = np.abs(lw) - th / 2
        out = np.sqrt(np.maximum(d2, 0) ** 2 + np.maximum(dw, 0) ** 2)
        inside = np.minimum(np.maximum(d2, dw), 0.0)
        return out + inside - self.rnd


class Chisel(Prim):
    """Solid to SUBTRACT: the part of an ellipsoidal zone that lies beyond a cutting plane.

    Use as node.sub(Chisel(...), k): inside the zone the surface is shaved flat along the plane
    (normal n points out of the kept material), outside the zone nothing changes. Make the zone
    contain the whole cap the plane removes, so the cut has no step at the zone border.
    """

    def __init__(self, c, n, zc, zr, zR=None):
        self.c = _v(c)
        self.n = normalize(n)
        self.zone = Ellipsoid(zc, zr, zR)
        self.bmin, self.bmax = self.zone.bmin, self.zone.bmax
        self.lift = 0.006 * float(ROUND)   # rounded volumes: the cutting plane moves out (a shallower shave)

    def dist(self, x, y, z):
        pl = (x - self.c[0]) * self.n[0] + (y - self.c[1]) * self.n[1] + (z - self.c[2]) * self.n[2] - self.lift
        return np.maximum(-pl, self.zone.dist(x, y, z))


def _smax_list(ds, k):
    d = ds[0]
    for e in ds[1:]:
        d = smax(d, e, k) if k > 0 else np.maximum(d, e)
    return d


class Polytope(Prim):
    """Convex polytope: intersection of planes (local unit normal u_i, offset h_i: u_i . q <= h_i) around c.

    R = world->local rotation (rows are local axes). k rounds the edges slightly (smooth max). `half` is a
    local half-extent box that bounds the solid (used for block evaluation)."""

    def __init__(self, c, planes, half, R=None, k=0.0008):
        self.c = _v(c)
        self.R = np.eye(3) if R is None else _v(R)
        self.U = np.array([normalize(u) for u, _ in planes])
        self.h = np.array([float(h) for _, h in planes])
        self.k = float(k)
        hb = _v(half) + 0.002
        self.bmin, self.bmax = _bounds_rot(self.c, hb, self.R)

    def dist(self, x, y, z):
        lx, ly, lz = _local((x - self.c[0], y - self.c[1], z - self.c[2]), self.R)
        ds = [self.U[i, 0] * lx + self.U[i, 1] * ly + self.U[i, 2] * lz - self.h[i] for i in range(len(self.h))]
        return _smax_list(ds, self.k)


GEM_DIRS = {
    # axis-aligned + 8 corners: a chunky 14-sided gem (truncated octahedron family)
    14: [(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)]
        + [(sx, sy, sz) for sx in (1, -1) for sy in (1, -1) for sz in (1, -1)],
    # axis-aligned + 12 edge directions (rhombicuboctahedron family)
    18: [(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)]
        + [(sx, sy, 0) for sx in (1, -1) for sy in (1, -1)]
        + [(sx, 0, sz) for sx in (1, -1) for sz in (1, -1)]
        + [(0, sy, sz) for sy in (1, -1) for sz in (1, -1)],
    26: [(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)]
        + [(sx, sy, 0) for sx in (1, -1) for sy in (1, -1)]
        + [(sx, 0, sz) for sx in (1, -1) for sz in (1, -1)]
        + [(0, sy, sz) for sy in (1, -1) for sz in (1, -1)]
        + [(sx, sy, sz) for sx in (1, -1) for sy in (1, -1) for sz in (1, -1)],
}


class Gem(Polytope):
    """Faceted ellipsoid: planes tangent to the ellipsoid (radii r, local frame R) at chosen normals.

    dirs: a GEM_DIRS key or a list whose items are a local direction (x, y, z) or ((x, y, z), s) where s
    scales that face's tangent offset (< 1 shaves it deeper: a flatter, bigger face). Tangent planes
    circumscribe the ellipsoid, so `shrink` pulls every face in to keep roughly the same volume."""

    def __init__(self, c, r, R=None, dirs=14, shrink=0.94, k=0.0008):
        r = _v(r)
        dl = GEM_DIRS[dirs] if isinstance(dirs, int) else dirs
        planes = []
        for d in dl:
            if len(d) == 2 and not isinstance(d[0], (int, float)):
                d, s = d
            else:
                s = 1.0
            u = normalize(d)
            h = math.sqrt((r[0] * u[0]) ** 2 + (r[1] * u[1]) ** 2 + (r[2] * u[2]) ** 2)
            planes.append((u, h * shrink * s))
        super().__init__(c, planes, r * 1.05, R, k)
        self.round = float(ROUND)
        self.ell = Ellipsoid(c, r, R) if self.round > 0 else None   # about the gem's volume

    def dist(self, x, y, z):
        d = super().dist(x, y, z)
        if self.ell is None:
            return d
        return d * (1.0 - self.round) + self.ell.dist(x, y, z) * self.round


class TaperPrism(Prim):
    """Faceted limb segment: an n-sided prism from a (inscribed radius ra) to b (rb), its side faces tilted
    to follow the taper, with round ends (a round cone slightly larger than the prism clips the caps).
    `up` orients the first face (projected perpendicular to the axis); phase rotates the faces (degrees)."""

    def __init__(self, a, b, ra, rb, n=6, up=(0, 0, 1), phase=0.0, k=0.0008, end_round=1.18, squash=None):
        self.a = _v(a)
        self.b = _v(b)
        ax = self.b - self.a
        Lh = float(np.linalg.norm(ax))
        self.ax = ax / Lh
        self.L = Lh
        up = _v(up) - self.ax * float(np.dot(self.ax, up))
        if np.linalg.norm(up) < 1e-6:
            up = np.cross(self.ax, [1.0, 0, 0])
        e1 = normalize(up)
        e2 = np.cross(self.ax, e1)
        self.planes = []
        sq = (1.0, 1.0) if squash is None else squash   # scale of the cross-section along e1 / e2
        for i in range(n):
            th = math.radians(phase) + 2 * math.pi * i / n
            u = e1 * math.cos(th) + e2 * math.sin(th)
            # inscribed radius of an ellipse-scaled polygon along u
            rs = math.sqrt((sq[0] * math.cos(th)) ** 2 + (sq[1] * math.sin(th)) ** 2)
            ra_i, rb_i = ra * rs, rb * rs
            # face plane contains a + u*ra_i and b + u*rb_i: normal = u tilted by the taper
            t = (rb_i - ra_i) / Lh
            nrm = normalize(u - self.ax * t)
            off = float(np.dot(nrm, self.a + u * ra_i))
            self.planes.append((nrm, off))
        self.k = float(k)
        R = max(ra, rb) * max(sq) * 1.25
        self.cone = RoundCone(self.a, self.b, ra * max(sq) * end_round, rb * max(sq) * end_round)
        self.bmin = np.minimum(self.a, self.b) - R
        self.bmax = np.maximum(self.a, self.b) + R
        # smooth counterpart: a round cone with the polygon's cross-section area (n-gon of inscribed radius r)
        self.round = float(ROUND)
        area_r = math.sqrt(n * math.tan(math.pi / n) / math.pi) * math.sqrt(sq[0] * sq[1])
        self.rc = RoundCone(self.a, self.b, ra * area_r, rb * area_r) if self.round > 0 else None

    def dist(self, x, y, z):
        ds = [self.cone.dist(x, y, z)]
        for nrm, off in self.planes:
            ds.append(x * nrm[0] + y * nrm[1] + z * nrm[2] - off)
        d = _smax_list(ds, self.k)
        if self.rc is None:
            return d
        return d * (1.0 - self.round) + self.rc.dist(x, y, z) * self.round


class Custom(Prim):
    def __init__(self, fn, bmin, bmax):
        self.fn = fn
        self.bmin, self.bmax = _v(bmin), _v(bmax)

    def dist(self, x, y, z):
        return self.fn(x, y, z)


# ----------------------------------------------------------------------------- CSG tree

class Node:
    """A group of (op, child, k) evaluated in order on its own block.

    op: 'add' (smooth union), 'sub' (smooth subtraction), 'int' (smooth intersection).
    The first child should be an 'add'.
    """

    def __init__(self, name=""):
        self.name = name
        self.items = []

    def add(self, prim, k=0.0):
        self.items.append(("add", prim, float(k)))
        return self

    def sub(self, prim, k=0.0):
        self.items.append(("sub", prim, float(k)))
        return self

    def inter(self, prim, k=0.0):
        self.items.append(("int", prim, float(k)))
        return self

    @property
    def bmin(self):
        mins = [p.bmin for op, p, k in self.items if op == "add"]
        return np.min(np.stack(mins), 0)

    @property
    def bmax(self):
        maxs = [p.bmax for op, p, k in self.items if op == "add"]
        return np.max(np.stack(maxs), 0)

    def max_k(self):
        m = 0.0
        for op, p, k in self.items:
            m = max(m, k)
            if isinstance(p, Node):
                m = max(m, p.max_k())
        return m


def evaluate(node, grid, margin=None):
    """Evaluate a Node tree on the whole grid. Returns float32 array (negative inside)."""
    if margin is None:
        margin = node.max_k() + 3 * grid.h
    f = np.full(grid.shape, BIG, np.float32)
    full = tuple(slice(0, n) for n in grid.shape)
    _eval_node_block(node, grid, f, full, margin)
    return f


def _eval_node_block(node, grid, sub, sl, margin):
    """Evaluate node into `sub`, a local array covering grid block `sl`."""
    off = np.array([s.start for s in sl])
    shp = np.array(sub.shape)
    for op, prim, k in node.items:
        bsl = grid.block(prim.bmin - margin, prim.bmax + margin)
        if bsl is None:
            continue
        # intersect with the parent block
        a = np.maximum([s.start for s in bsl], off)
        b = np.minimum([s.stop for s in bsl], off + shp)
        if np.any(b <= a):
            if op == "int":
                sub[...] = BIG
            continue
        gsl = tuple(slice(int(i), int(j)) for i, j in zip(a, b))
        lsl = tuple(slice(int(i - o), int(j - o)) for i, j, o in zip(a, b, off))
        if isinstance(prim, Node):
            inner = np.full(tuple(int(j - i) for i, j in zip(a, b)), BIG, np.float32)
            _eval_node_block(prim, grid, inner, gsl, margin)
            d = inner
        else:
            x, y, z = grid.coords(gsl)
            d = prim.dist(x, y, z)
            d = np.broadcast_to(d, tuple(int(j - i) for i, j in zip(a, b))).astype(np.float32)
        cur = sub[lsl]
        if op == "add":
            sub[lsl] = smin(cur, d, k)
        elif op == "sub":
            sub[lsl] = smax(cur, -d, k)
        elif op == "int":
            res = smax(cur, d, k)
            keep = np.full_like(sub, BIG)
            keep[lsl] = res
            sub[...] = keep
