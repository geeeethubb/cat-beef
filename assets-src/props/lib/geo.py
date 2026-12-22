"""Procedural geometry builders (numpy, glTF coordinates) shared by sedan/boxes/props."""
import math

import numpy as np
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt

from cbp import Part, grid_part, grid_faces, grid_uv


def resample_polyline(P, n=None, step=None, closed=False):
    """Uniform arc-length resampling of a polyline P (k, d)."""
    P = np.asarray(P, np.float64)
    if closed:
        P = np.concatenate([P, P[:1]], 0)
    seg = np.linalg.norm(np.diff(P, axis=0), axis=1)
    s = np.concatenate([[0], np.cumsum(seg)])
    L = s[-1]
    if n is None:
        n = max(2, int(math.ceil(L / step)) + 1)
    t = np.linspace(0, L, n if not closed else n + 1)
    if closed:
        t = t[:-1]
    out = np.stack([np.interp(t, s, P[:, k]) for k in range(P.shape[1])], 1)
    return out


def catmull(P, samples_per_seg=8, closed=False, alpha=0.5):
    """Centripetal Catmull-Rom spline through control points P (k, d)."""
    P = np.asarray(P, np.float64)
    if closed:
        pts = np.concatenate([P[-1:], P, P[:2]], 0)
    else:
        pts = np.concatenate([2 * P[:1] - P[1:2], P, 2 * P[-1:] - P[-2:-1]], 0)
    out = []
    nseg = len(P) if closed else len(P) - 1
    for i in range(nseg):
        p0, p1, p2, p3 = pts[i], pts[i + 1], pts[i + 2], pts[i + 3]

        def tj(ti, a, b):
            return ti + max(np.linalg.norm(b - a), 1e-9) ** alpha
        t0 = 0.0
        t1 = tj(t0, p0, p1)
        t2 = tj(t1, p1, p2)
        t3 = tj(t2, p2, p3)
        for k in range(samples_per_seg):
            t = t1 + (t2 - t1) * k / samples_per_seg
            a1 = (t1 - t) / (t1 - t0) * p0 + (t - t0) / (t1 - t0) * p1
            a2 = (t2 - t) / (t2 - t1) * p1 + (t - t1) / (t2 - t1) * p2
            a3 = (t3 - t) / (t3 - t2) * p2 + (t - t2) / (t3 - t2) * p3
            b1 = (t2 - t) / (t2 - t0) * a1 + (t - t0) / (t2 - t0) * a2
            b2 = (t3 - t) / (t3 - t1) * a2 + (t - t1) / (t3 - t1) * a3
            out.append((t2 - t) / (t2 - t1) * b1 + (t - t1) / (t2 - t1) * b2)
    if not closed:
        out.append(P[-1])
    return np.array(out)


def rounded_rect(w, h, r, n=6, cx=0.0, cy=0.0):
    """CCW outline (k, 2) of a rounded rectangle centred at (cx, cy)."""
    r = min(r, w / 2 - 1e-6, h / 2 - 1e-6)
    pts = []
    for (ox, oy, a0) in ((w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90),
                         (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)):
        for k in range(n + 1):
            a = math.radians(a0 + 90 * k / n)
            pts.append((cx + ox + r * math.cos(a), cy + oy + r * math.sin(a)))
    return np.array(pts)


def frames_along(path, up_hint=(0, 1, 0)):
    """Rotation-minimising-ish frames (T, N, B) along a 3D path (k, 3)."""
    path = np.asarray(path, np.float64)
    k = len(path)
    T = np.zeros_like(path)
    T[1:-1] = path[2:] - path[:-2]
    T[0] = path[1] - path[0]
    T[-1] = path[-1] - path[-2]
    T /= np.linalg.norm(T, axis=1, keepdims=True)
    up = np.asarray(up_hint, np.float64)
    N = np.zeros_like(path)
    B = np.zeros_like(path)
    n0 = up - T[0] * np.dot(up, T[0])
    if np.linalg.norm(n0) < 1e-6:
        n0 = np.cross(T[0], [1, 0, 0])
    N[0] = n0 / np.linalg.norm(n0)
    for i in range(1, k):
        n = N[i - 1] - T[i] * np.dot(N[i - 1], T[i])
        if np.linalg.norm(n) < 1e-9:
            n = N[i - 1]
        N[i] = n / np.linalg.norm(n)
    B = np.cross(T, N)
    return T, N, B


def sweep(name, path, section, closed_section=True, up=(0, 1, 0), scale=None, cap=False, **kw):
    """Sweep a 2D section (m, 2) [x along N(up-ish), y along B] along a 3D path (k, 3).

    Returns a grid Part (rows = path samples). scale: optional (k,) or (k, 2) per-sample scale."""
    path = np.asarray(path, np.float64)
    section = np.asarray(section, np.float64)
    T, N, B = frames_along(path, up)
    k, m = len(path), len(section)
    if scale is None:
        sc = np.ones((k, 2))
    else:
        sc = np.asarray(scale, np.float64)
        if sc.ndim == 1:
            sc = np.stack([sc, sc], 1)
    G = (path[:, None, :] + N[:, None, :] * (section[None, :, 0:1] * sc[:, None, 0:1])
         + B[:, None, :] * (section[None, :, 1:2] * sc[:, None, 1:2]))
    part = grid_part(name, G, closed_u=closed_section, **kw)
    if cap:
        parts = [part]
        for end, flip in ((0, True), (k - 1, False)):
            ring = G[end]
            c = ring.mean(0)
            V = np.concatenate([ring, c[None]], 0)
            F = [((i + 1) % m, i, m) if flip else (i, (i + 1) % m, m) for i in range(m)]
            uv = section * 1.0
            uv = np.concatenate([uv, uv.mean(0, keepdims=True)], 0)
            parts.append(Part(name + '_cap%d' % end, V, F, uv, kind=part.kind, atlas=part.atlas,
                              obj=part.obj, density=part.density * 0.5, smooth=False))
        return parts
    return part


def lathe(name, profile, segments, center, axis, ref, a0=0.0, a1=2 * math.pi, **kw):
    """Revolve a profile [(r, w)] around an axis through center.

    axis: unit axis vector, ref: unit vector perpendicular to axis (angle 0)."""
    profile = np.asarray(profile, np.float64)
    axis = np.asarray(axis, np.float64)
    axis = axis / np.linalg.norm(axis)
    ref = np.asarray(ref, np.float64)
    ref = ref - axis * np.dot(ref, axis)
    ref /= np.linalg.norm(ref)
    bit = np.cross(axis, ref)
    full = abs((a1 - a0) - 2 * math.pi) < 1e-6
    n = segments + (0 if full else 1)
    ang = a0 + (a1 - a0) * np.arange(n) / (segments if not full else segments)
    G = np.zeros((len(profile), n, 3))
    for i, (r, w) in enumerate(profile):
        G[i] = (np.asarray(center) + axis * w + (np.cos(ang)[:, None] * ref + np.sin(ang)[:, None] * bit) * r)
    if full:
        Gc = np.concatenate([G, G[:, :1]], 1)
    else:
        Gc = G
    rows, cols = Gc.shape[:2]
    # UV: u = angle * mean radius, v = profile arc length
    seg = np.linalg.norm(np.diff(profile, axis=0), axis=1)
    vv = np.concatenate([[0], np.cumsum(seg)])
    rm = max(profile[:, 0].mean(), 1e-3)
    uu = (np.arange(cols) / (cols - 1)) * (a1 - a0) * rm
    UV = np.stack(np.meshgrid(uu, vv), -1).reshape(-1, 2)
    F = grid_faces(rows, cols)
    return Part(name, Gc.reshape(-1, 3), F, UV, **kw)


def cdt_fill(outline, holes=(), interior=None, eps=1e-6):
    """Constrained Delaunay triangulation of a 2D polygon with holes and extra interior points.

    Returns (verts2d (n,2), tris list)."""
    verts = []
    edges = []
    faces = []

    def add_loop(loop):
        base = len(verts)
        for p in loop:
            verts.append(Vector((float(p[0]), float(p[1]))))
        n = len(loop)
        idx = list(range(base, base + n))
        for i in range(n):
            edges.append((base + i, base + (i + 1) % n))
        faces.append(idx)

    add_loop(outline)
    for h in holes:
        add_loop(h)
    if interior is not None:
        for p in interior:
            verts.append(Vector((float(p[0]), float(p[1]))))
    res = delaunay_2d_cdt(verts, edges, faces, 2, eps, True)
    vout = np.array([[v.x, v.y] for v in res[0]])
    tris = [tuple(f) for f in res[2]]
    # orient CCW
    out = []
    for f in tris:
        a, b, c = vout[f[0]], vout[f[1]], vout[f[2]]
        cr = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        out.append(f if cr > 0 else (f[0], f[2], f[1]))
    return vout, out


def point_in_poly(pts, poly):
    pts = np.asarray(pts, np.float64)
    poly = np.asarray(poly, np.float64)
    x, y = pts[:, 0], pts[:, 1]
    inside = np.zeros(len(pts), bool)
    x1, y1 = poly[:, 0], poly[:, 1]
    x2, y2 = np.roll(x1, -1), np.roll(y1, -1)
    for i in range(len(poly)):
        cond = (y1[i] > y) != (y2[i] > y)
        xint = (x2[i] - x1[i]) * (y - y1[i]) / (y2[i] - y1[i] + 1e-12) + x1[i]
        inside ^= cond & (x < xint)
    return inside


def grid_points_in(outline, holes, step, margin=None, jitter=0.0, seed=0):
    """Interior points on a grid (for even CDT density), away from the boundary by margin."""
    outline = np.asarray(outline)
    lo, hi = outline.min(0), outline.max(0)
    xs = np.arange(lo[0] + step * 0.5, hi[0], step)
    ys = np.arange(lo[1] + step * 0.5, hi[1], step)
    P = np.stack(np.meshgrid(xs, ys), -1).reshape(-1, 2)
    if jitter:
        rng = np.random.default_rng(seed)
        P = P + rng.uniform(-jitter, jitter, P.shape) * step
    keep = point_in_poly(P, outline)
    for h in holes:
        keep &= ~point_in_poly(P, h)
    P = P[keep]
    m = margin if margin is not None else step * 0.45
    allb = [outline] + list(holes)
    dmin = np.full(len(P), 1e9)
    for loop in allb:
        loop = np.asarray(loop)
        a = loop
        b = np.roll(loop, -1, 0)
        for i in range(len(loop)):
            ab = b[i] - a[i]
            t = np.clip(((P - a[i]) @ ab) / max(ab @ ab, 1e-12), 0, 1)
            d = np.linalg.norm(P - (a[i] + t[:, None] * ab), axis=1)
            dmin = np.minimum(dmin, d)
    return P[dmin > m]


def bevel_box(name, size, bevel=0.01, seg=2, center=(0, 0, 0), M=None, **kw):
    """Rounded-edge box (superellipsoid-like via a cube grid projected to a rounded box)."""
    sx, sy, sz = [s / 2 for s in size]
    n = 2 + 2 * seg
    parts = []
    # Build each face as a grid, then push vertices to the rounded-box surface
    faces_def = [((1, 0, 0), (0, 0, -1), (0, 1, 0)), ((-1, 0, 0), (0, 0, 1), (0, 1, 0)),
                 ((0, 1, 0), (1, 0, 0), (0, 0, -1)), ((0, -1, 0), (1, 0, 0), (0, 0, 1)),
                 ((0, 0, 1), (1, 0, 0), (0, 1, 0)), ((0, 0, -1), (-1, 0, 0), (0, 1, 0))]
    half = np.array([sx, sy, sz])
    inner = np.maximum(half - bevel, 1e-5)

    def dist_ticks(extent):
        # ticks across a face: dense near edges for the bevel
        b = min(bevel, extent * 0.49)
        t = [-extent]
        for k in range(1, seg + 1):
            t.append(-extent + b * (1 - math.cos(math.pi / 2 * k / seg)))
        t2 = [-x for x in t[::-1]]
        return np.array(t + t2)

    out_V, out_F, out_UV = [], [], []
    off = 0
    for nrm, uax, vax in faces_def:
        nrm, uax, vax = map(np.array, (nrm, uax, vax))
        eu = float(np.abs(uax) @ half)
        ev = float(np.abs(vax) @ half)
        en = float(np.abs(nrm) @ half)
        tu = dist_ticks(eu)
        tv = dist_ticks(ev)
        U, Vv = np.meshgrid(tu, tv)
        G = nrm * en + U[..., None] * uax + Vv[..., None] * vax
        # rounded box projection
        q = np.clip(G, -inner, inner)
        d = G - q
        dl = np.linalg.norm(d, axis=-1, keepdims=True)
        G = q + d / np.maximum(dl, 1e-9) * np.minimum(dl, bevel)
        nv, nu = G.shape[:2]
        out_V.append(G.reshape(-1, 3))
        out_F.extend(tuple(i + off for i in f) for f in grid_faces(nv, nu))
        out_UV.append(grid_uv(G))
        off += nv * nu
    V = np.concatenate(out_V)
    if M is not None:
        V = V @ np.asarray(M).T
    V = V + np.asarray(center)
    return Part(name, V, out_F, np.concatenate(out_UV), **kw), out_UV


def weld(part, tol=1e-6):
    """Merge coincident vertices (keeps the first UV)."""
    V = part.V
    key = np.round(V / tol).astype(np.int64)
    _, idx, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    inv = inv.reshape(-1)
    p = part.copy()
    p.V = V[idx]
    p.UV = part.UV[idx]
    F = []
    for f in part.F:
        g = [int(inv[i]) for i in f]
        # drop degenerate
        gg = []
        for i in g:
            if not gg or gg[-1] != i:
                gg.append(i)
        if len(gg) > 1 and gg[0] == gg[-1]:
            gg.pop()
        if len(set(gg)) >= 3:
            F.append(tuple(gg))
    p.F = F
    return p


def flip_faces(part):
    p = part.copy()
    p.F = [tuple(reversed(f)) for f in part.F]
    return p


def mirror_x(part, name=None):
    p = part.copy()
    p.V = part.V * np.array([-1, 1, 1])
    p.F = [tuple(reversed(f)) for f in part.F]
    p.UV = part.UV * np.array([-1, 1])
    if name:
        p.name = name
    return p


def split_components(part, name_fmt='{name}{i}'):
    """Split a part into face-connected components (shared vertex indices), each a new Part
    with compacted vertices and the original island UVs. Returns them sorted by face count."""
    F = part.F
    parent = list(range(len(part.V)))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for f in F:
        r0 = find(f[0])
        for v in f[1:]:
            r = find(v)
            if r != r0:
                parent[r] = r0
    groups = {}
    for f in F:
        groups.setdefault(find(f[0]), []).append(f)
    out = []
    for i, fs in enumerate(sorted(groups.values(), key=len, reverse=True)):
        used = sorted({v for f in fs for v in f})
        remap = {v: k for k, v in enumerate(used)}
        p = part.copy()
        p.name = name_fmt.format(name=part.name, i=i)
        p.V = part.V[used]
        p.UV = part.UV[used]
        p.F = [tuple(remap[v] for v in f) for f in fs]
        out.append(p)
    return out
