"""Tiny mesh builder in glTF/layout space (+Y up, street along Z, camera looks toward -Z).

Faces are CCW seen from outside. Every face owns its vertices unless `share=True` is passed, which keeps
flat-shaded bakes and per-face UV islands simple. Pure Python so it can be unit-tested without Blender.
"""
import math


def sub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def add(a, b):
    return (a[0] + b[0], a[1] + b[1], a[2] + b[2])


def mul(a, s):
    return (a[0] * s, a[1] * s, a[2] * s)


def dot(a, b):
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def length(a):
    return math.sqrt(dot(a, a))


def unit(a):
    l = length(a) or 1.0
    return (a[0] / l, a[1] / l, a[2] / l)


def lerp(a, b, t):
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)


def face_normal(pts):
    n = (0.0, 0.0, 0.0)
    for i in range(len(pts)):
        a, b = pts[i], pts[(i + 1) % len(pts)]
        n = add(n, ((a[1] - b[1]) * (a[2] + b[2]), (a[2] - b[2]) * (a[0] + b[0]), (a[0] - b[0]) * (a[1] + b[1])))
    return unit(n)


def face_axes(n):
    """(right, up) unit vectors for a face with outward normal n, seen from outside."""
    up = (0.0, 1.0, 0.0) if abs(n[1]) < 0.9 else ((0.0, 0.0, -1.0) if n[1] > 0 else (0.0, 0.0, 1.0))
    right = unit(cross(up, n))
    up = unit(cross(n, right))
    return right, up


def proj_uv(pts, scale=1.0, n=None, offset=(0.0, 0.0)):
    """World-space planar UVs in metres * scale (u right, v up as seen from outside)."""
    n = n or face_normal(pts)
    r, u = face_axes(n)
    return [(dot(q, r) * scale + offset[0], dot(q, u) * scale + offset[1]) for q in pts]


class MB:
    def __init__(self, name=""):
        self.name = name
        self.V = []
        self.F = []
        self.M = []
        self.UV = []    # per face: {layer: [(u, v), ...]} or None
        self.S = []     # smooth flag
        self.D = []     # texel density multiplier (atlas bakes)
        self.A = []     # per face extra int attribute (e.g. lit window id), default 0
        self._share = {}

    # ------------------------------------------------------------ primitives
    def vert(self, q, share=False):
        if share:
            key = (round(q[0], 5), round(q[1], 5), round(q[2], 5))
            i = self._share.get(key)
            if i is not None:
                return i
            self._share[key] = len(self.V)
        self.V.append((float(q[0]), float(q[1]), float(q[2])))
        return len(self.V) - 1

    def face(self, pts, mat, uv=None, smooth=False, dens=1.0, share=False, attr=0):
        if len(pts) < 3:
            return -1
        idx = tuple(self.vert(q, share) for q in pts)
        self.F.append(idx)
        self.M.append(mat)
        self.UV.append(uv)
        self.S.append(bool(smooth))
        self.D.append(float(dens))
        self.A.append(int(attr))
        return len(self.F) - 1

    def quad(self, a, b, c, d, mat, uv=None, **kw):
        return self.face([a, b, c, d], mat, uv=uv, **kw)

    def pquad(self, pts, mat, uvscale=None, uvoff=(0.0, 0.0), **kw):
        """Polygon with optional planar 'tile' UVs."""
        uv = {"tile": proj_uv(pts, uvscale, offset=uvoff)} if uvscale else None
        return self.face(pts, mat, uv=uv, **kw)

    def box(self, lo, hi, mat, skip=(), uvscale=None, mats=None, **kw):
        """Axis-aligned box. skip: subset of {'+x','-x','+y','-y','+z','-z'}. mats: per-side material override."""
        x0, y0, z0 = lo
        x1, y1, z1 = hi
        sides = {
            "+x": [(x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1)],
            "-x": [(x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0)],
            "+y": [(x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0)],
            "-y": [(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)],
            "+z": [(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)],
            "-z": [(x1, y0, z0), (x0, y0, z0), (x0, y1, z0), (x1, y1, z0)],
        }
        out = []
        for k, pts in sides.items():
            if k in skip:
                continue
            m = (mats or {}).get(k, mat)
            out.append(self.pquad(pts, m, uvscale=uvscale, **kw))
        return out

    def obox(self, center, size, axes, mat, skip=(), **kw):
        """Oriented box: axes = (ax, ay, az) unit vectors, size = (sx, sy, sz)."""
        ax, ay, az = axes
        hx, hy, hz = size[0] / 2, size[1] / 2, size[2] / 2

        def P(i, j, k):
            return add(center, add(add(mul(ax, i * hx), mul(ay, j * hy)), mul(az, k * hz)))

        sides = {
            "+x": [P(1, -1, 1), P(1, -1, -1), P(1, 1, -1), P(1, 1, 1)],
            "-x": [P(-1, -1, -1), P(-1, -1, 1), P(-1, 1, 1), P(-1, 1, -1)],
            "+y": [P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1), P(-1, 1, -1)],
            "-y": [P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1), P(-1, -1, 1)],
            "+z": [P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1)],
            "-z": [P(1, -1, -1), P(-1, -1, -1), P(-1, 1, -1), P(1, 1, -1)],
        }
        for k, pts in sides.items():
            if k not in skip:
                self.pquad(pts, mat, **kw)

    def beam(self, a, b, w, h, mat, up=(0.0, 1.0, 0.0), caps=True, **kw):
        """Rectangular bar from a to b, width w (side axis), height h (up axis)."""
        d = sub(b, a)
        L = length(d)
        if L < 1e-6:
            return
        f = unit(d)
        if abs(dot(f, up)) > 0.98:
            up = (1.0, 0.0, 0.0) if abs(f[0]) < 0.9 else (0.0, 0.0, 1.0)
        s = unit(cross(f, up))
        u = unit(cross(f, s))          # (s, u, f) right-handed -> obox faces point out of the bar
        c = mul(add(a, b), 0.5)
        self.obox(c, (w, h, L), (s, u, f), mat, skip=() if caps else ("+z", "-z"), **kw)

    def cyl(self, a, b, r, mat, n=8, caps=True, smooth=True, r2=None, **kw):
        """Cylinder (or cone with r2) from a to b."""
        d = sub(b, a)
        f = unit(d)
        ref = (0.0, 1.0, 0.0) if abs(f[1]) < 0.9 else (1.0, 0.0, 0.0)
        s = unit(cross(f, ref))
        u = cross(f, s)                # ring runs counter-clockwise about f -> side faces and caps point outward
        r2 = r if r2 is None else r2
        ring0, ring1 = [], []
        for i in range(n):
            t = 2 * math.pi * i / n
            o = add(mul(s, math.cos(t)), mul(u, math.sin(t)))
            ring0.append(add(a, mul(o, r)))
            ring1.append(add(b, mul(o, r2)))
        for i in range(n):
            j = (i + 1) % n
            self.face([ring0[i], ring0[j], ring1[j], ring1[i]], mat, smooth=smooth, share=smooth, **kw)
        if caps:
            self.face(list(reversed(ring0)), mat, **kw)
            self.face(ring1, mat, **kw)

    def prism(self, profile, a, b, mat, up=(0.0, 1.0, 0.0), caps=True, smooth=False, closed=True, **kw):
        """Extrude 2D profile [(s, u), ...] (CCW, in the plane perpendicular to a->b) from a to b.
        s runs along cross(dir, up), u along up."""
        d = unit(sub(b, a))
        side = unit(cross(d, up))
        upv = unit(cross(side, d))
        P0 = [add(a, add(mul(side, q[0]), mul(upv, q[1]))) for q in profile]
        P1 = [add(b, add(mul(side, q[0]), mul(upv, q[1]))) for q in profile]
        n = len(profile)
        rng = n if closed else n - 1
        for i in range(rng):
            j = (i + 1) % n
            self.face([P0[j], P0[i], P1[i], P1[j]], mat, smooth=smooth, **kw)
        if caps and closed:
            self.face(list(P0), mat, **kw)
            self.face(list(reversed(P1)), mat, **kw)

    # ------------------------------------------------------------ ops
    def extend(self, other):
        off = len(self.V)
        self.V.extend(other.V)
        self.F.extend(tuple(i + off for i in f) for f in other.F)
        self.M.extend(other.M)
        self.UV.extend(other.UV)
        self.S.extend(other.S)
        self.D.extend(other.D)
        self.A.extend(other.A)
        return self

    def xform(self, fn):
        self.V = [tuple(fn(v)) for v in self.V]
        self._share = {}
        return self

    def translate(self, t):
        return self.xform(lambda v: (v[0] + t[0], v[1] + t[1], v[2] + t[2]))

    def rot_y(self, deg, origin=(0.0, 0.0, 0.0)):
        c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
        ox, oy, oz = origin

        def f(v):
            x, z = v[0] - ox, v[2] - oz
            return (ox + c * x + s * z, v[1], oz - s * x + c * z)
        return self.xform(f)

    def set_dens(self, d):
        self.D = [d] * len(self.F)
        return self

    def tris(self):
        return sum(len(f) - 2 for f in self.F)

    def copy(self):
        m = MB(self.name)
        m.extend(self)
        return m


def face_area_minedge(pts):
    n = (0.0, 0.0, 0.0)
    for i in range(len(pts)):
        a, b = pts[i], pts[(i + 1) % len(pts)]
        n = add(n, ((a[1] - b[1]) * (a[2] + b[2]), (a[2] - b[2]) * (a[0] + b[0]), (a[0] - b[0]) * (a[1] + b[1])))
    area = length(n) / 2.0
    me = min(length(sub(pts[(i + 1) % len(pts)], pts[i])) for i in range(len(pts)))
    return area, me


def split_by(mb, pred, name_a=None, name_b=None):
    """Split faces into two MBs by pred(face_index, pts, mat) -> True for the second. Vertex sharing is preserved."""
    A, Bm = MB(name_a or mb.name), MB(name_b or (mb.name + "_b"))
    maps = ({}, {})
    for fi, f in enumerate(mb.F):
        pts = [mb.V[j] for j in f]
        k = 1 if pred(fi, pts, mb.M[fi]) else 0
        T = (A, Bm)[k]
        mp = maps[k]
        idx = []
        for j in f:
            if j not in mp:
                mp[j] = len(T.V)
                T.V.append(mb.V[j])
            idx.append(mp[j])
        T.F.append(tuple(idx))
        T.M.append(mb.M[fi])
        T.UV.append(mb.UV[fi])
        T.S.append(mb.S[fi])
        T.D.append(mb.D[fi])
        T.A.append(mb.A[fi])
    return A, Bm
