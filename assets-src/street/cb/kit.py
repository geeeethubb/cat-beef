"""Architectural kit on top of mesh.MB: facade frames, walls with openings, reveals, sash windows, mouldings.

A Frame maps facade coordinates (u right, v up, d out of the wall) to glTF space, so the same code builds walls
facing +X (the deli), -X (buildings across the street) or +/-Z (side walls).
"""
import math

from .mesh import MB, add, cross, dot, face_normal, mul, sub, unit


class Frame:
    def __init__(self, origin, right, up, normal):
        self.o = tuple(origin)
        self.r = unit(right)
        self.u = unit(up)
        self.n = unit(normal)

    def P(self, u, v, d=0.0):
        return add(self.o, add(add(mul(self.r, u), mul(self.u, v)), mul(self.n, d)))

    def dir(self, a, b, c):
        """World direction from local (right, up, normal) components."""
        return unit(add(add(mul(self.r, a), mul(self.u, b)), mul(self.n, c)))


def facing_x(x, sign=1):
    """Frame for a wall in plane x facing +X (sign=1, u runs toward -Z) or -X (u runs toward +Z)."""
    if sign > 0:
        return Frame((x, 0.0, 0.0), (0.0, 0.0, -1.0), (0.0, 1.0, 0.0), (1.0, 0.0, 0.0))
    return Frame((x, 0.0, 0.0), (0.0, 0.0, 1.0), (0.0, 1.0, 0.0), (-1.0, 0.0, 0.0))


def facing_z(z, sign=1):
    """Wall in plane z facing +Z (u runs toward +X) or -Z (u runs toward -X)."""
    if sign > 0:
        return Frame((0.0, 0.0, z), (1.0, 0.0, 0.0), (0.0, 1.0, 0.0), (0.0, 0.0, 1.0))
    return Frame((0.0, 0.0, z), (-1.0, 0.0, 0.0), (0.0, 1.0, 0.0), (0.0, 0.0, -1.0))


def oface(mb, pts, normal, mat, **kw):
    """Add a polygon, flipping the winding if needed so it faces `normal`."""
    if dot(face_normal(pts), normal) < 0:
        pts = list(reversed(pts))
        uv = kw.get("uv")
        if uv:
            kw["uv"] = {k: list(reversed(v)) for k, v in uv.items()}
    return mb.face(pts, mat, **kw)


def rect(mb, F, u0, u1, v0, v1, d, mat, normal=None, uvfn=None, **kw):
    """Rectangle in the facade plane at depth d, facing the frame normal (or `normal` in world space)."""
    pts = [F.P(u0, v0, d), F.P(u1, v0, d), F.P(u1, v1, d), F.P(u0, v1, d)]
    if uvfn:
        kw["uv"] = {"tile": [uvfn(u, v) for u, v in ((u0, v0), (u1, v0), (u1, v1), (u0, v1))]}
    return oface(mb, pts, normal or F.n, mat, **kw)


def lbox(mb, F, u0, u1, v0, v1, d0, d1, mat, skip=(), mats=None, **kw):
    """Box in facade coordinates. skip/mats keys: 'front','back','left','right','top','bottom'."""
    mats = mats or {}
    C = lambda u, v, d: F.P(u, v, d)
    faces = {
        "front": ([C(u0, v0, d1), C(u1, v0, d1), C(u1, v1, d1), C(u0, v1, d1)], F.n),
        "back": ([C(u0, v0, d0), C(u1, v0, d0), C(u1, v1, d0), C(u0, v1, d0)], mul(F.n, -1)),
        "left": ([C(u0, v0, d0), C(u0, v0, d1), C(u0, v1, d1), C(u0, v1, d0)], mul(F.r, -1)),
        "right": ([C(u1, v0, d0), C(u1, v0, d1), C(u1, v1, d1), C(u1, v1, d0)], F.r),
        "top": ([C(u0, v1, d0), C(u1, v1, d0), C(u1, v1, d1), C(u0, v1, d1)], F.u),
        "bottom": ([C(u0, v0, d0), C(u1, v0, d0), C(u1, v0, d1), C(u0, v0, d1)], mul(F.u, -1)),
    }
    for k, (pts, n) in faces.items():
        if k in skip:
            continue
        oface(mb, pts, n, mats.get(k, mat), **kw)


def wall_with_openings(mb, F, u0, u1, v0, v1, openings, mat, d=0.0, **kw):
    """Planar wall [u0,u1]x[v0,v1] with rectangular holes [(ua, ub, va, vb), ...]. One connected island."""
    us = {u0, u1}
    vs = {v0, v1}
    for (a, b, c, e) in openings:
        us.update((a, b))
        vs.update((c, e))
    us = sorted(x for x in us if u0 <= x <= u1)
    vs = sorted(y for y in vs if v0 <= y <= v1)
    for i in range(len(us) - 1):
        for j in range(len(vs) - 1):
            cu, cv = (us[i] + us[i + 1]) / 2, (vs[j] + vs[j + 1]) / 2
            if any(a < cu < b and c < cv < e for (a, b, c, e) in openings):
                continue
            pts = [F.P(us[i], vs[j], d), F.P(us[i + 1], vs[j], d), F.P(us[i + 1], vs[j + 1], d), F.P(us[i], vs[j + 1], d)]
            oface(mb, pts, F.n, mat, share=True, **kw)


def reveal(mb, F, ua, ub, va, vb, depth, mat, sill_mat=None, head_mat=None, **kw):
    """Inner faces of an opening (jambs, sill, head) from the wall plane (d=0) to d=-depth."""
    d0, d1 = -depth, 0.0
    # left jamb (at ua) faces +right
    oface(mb, [F.P(ua, va, d0), F.P(ua, va, d1), F.P(ua, vb, d1), F.P(ua, vb, d0)], F.r, mat, **kw)
    oface(mb, [F.P(ub, va, d0), F.P(ub, va, d1), F.P(ub, vb, d1), F.P(ub, vb, d0)], mul(F.r, -1), mat, **kw)
    oface(mb, [F.P(ua, va, d0), F.P(ub, va, d0), F.P(ub, va, d1), F.P(ua, va, d1)], F.u, sill_mat or mat, **kw)
    oface(mb, [F.P(ua, vb, d0), F.P(ub, vb, d0), F.P(ub, vb, d1), F.P(ua, vb, d1)], mul(F.u, -1), head_mat or mat, **kw)


def sash_window(mb, F, uc, v0, w, h, depth, frame_mat, glass_mat, attr=0, split=0.52, muntins=0, open_lower=0.0,
                frame_w=0.055, **kw):
    """Double-hung window inside an opening (bottom v0, width w, height h). Glass at -depth, sashes slightly proud."""
    ua, ub = uc - w / 2, uc + w / 2
    gd = -depth - 0.02
    vm = v0 + h * split
    # glass panes (upper and lower), one quad each
    rect(mb, F, ua, ub, v0, v0 + h, gd, glass_mat, attr=attr, **kw)
    fw = frame_w
    fd0, fd1 = -depth - 0.015, -depth + 0.035
    # outer frame (head, sill rail, jambs)
    lbox(mb, F, ua, ub, v0 + h - fw, v0 + h, fd0, fd1, frame_mat, skip=("back", "top"), **kw)
    lbox(mb, F, ua, ub, v0, v0 + fw * 1.3, fd0, fd1, frame_mat, skip=("back", "bottom"), **kw)
    lbox(mb, F, ua, ua + fw, v0 + fw * 1.3, v0 + h - fw, fd0, fd1, frame_mat, skip=("back", "left", "top", "bottom"), **kw)
    lbox(mb, F, ub - fw, ub, v0 + fw * 1.3, v0 + h - fw, fd0, fd1, frame_mat, skip=("back", "right", "top", "bottom"), **kw)
    # meeting rail (lower sash sits proud of upper)
    lo = open_lower * (h * split - fw * 2)
    lbox(mb, F, ua + fw, ub - fw, vm - fw * 0.6 + lo, vm + fw * 0.6 + lo, fd0, fd1 + 0.02, frame_mat, skip=("back",), **kw)
    for k in range(1, muntins + 1):
        uu = ua + (ub - ua) * k / (muntins + 1)
        lbox(mb, F, uu - 0.012, uu + 0.012, vm, v0 + h - fw, fd0, fd1 - 0.01, frame_mat, skip=("back",), **kw)


def sill(mb, F, uc, v, w, mat, proj=0.07, hgt=0.07, **kw):
    lbox(mb, F, uc - w / 2, uc + w / 2, v - hgt, v, -0.02, proj, mat, skip=("back",), **kw)


def lintel(mb, F, uc, v, w, mat, hgt=0.26, proj=0.025, keystone=False, **kw):
    lbox(mb, F, uc - w / 2, uc + w / 2, v, v + hgt, -0.02, proj, mat, skip=("back",), **kw)
    if keystone:
        lbox(mb, F, uc - 0.09, uc + 0.09, v - 0.03, v + hgt + 0.03, -0.02, proj + 0.03, mat, skip=("back",), **kw)


def moulding(mb, F, u0, u1, v, profile, mat, **kw):
    """Horizontal moulding along u at height v. profile: list of (d, dv) points from the wall outward (CCW in d,v)."""
    pts0 = [F.P(u0, v + dv, d) for d, dv in profile]
    pts1 = [F.P(u1, v + dv, d) for d, dv in profile]
    n = len(profile)
    for i in range(n - 1):
        q = [pts0[i], pts1[i], pts1[i + 1], pts0[i + 1]]
        # outward normal of this strip: perpendicular to the profile segment, pointing away from the wall
        dd = profile[i + 1][0] - profile[i][0]
        dvv = profile[i + 1][1] - profile[i][1]
        nloc = (dvv, -dd)  # rotate segment (d, v) by -90deg -> points outward for a profile walked bottom->top
        nw = add(mul(F.n, nloc[0]), mul(F.u, nloc[1]))
        if abs(nloc[0]) + abs(nloc[1]) < 1e-9:
            continue
        oface(mb, q, unit(nw), mat, **kw)
    # end caps (profile is expected to start and end on the wall, d = 0)
    if n >= 3:
        oface(mb, [F.P(u0, v + dv, d) for d, dv in profile], mul(F.r, -1), mat, **kw)
        oface(mb, [F.P(u1, v + dv, d) for d, dv in profile], F.r, mat, **kw)


def bracket(mb, F, uc, v_top, w, h, proj, mat, **kw):
    """Scroll-ish corbel under a cornice: tapered block (wide at top, narrow at bottom)."""
    prof = [(0.0, 0.0), (proj * 0.35, 0.0), (proj * 0.55, h * 0.35), (proj, h * 0.8), (proj, h), (0.0, h)]
    for side, uu in ((-1, uc - w / 2), (1, uc + w / 2)):
        pts = [F.P(uu, v_top - h + q[1], q[0]) for q in prof]
        oface(mb, pts, mul(F.r, side), mat, **kw)
    for i in range(len(prof) - 1):
        a, b = prof[i], prof[i + 1]
        if a[0] == 0 and b[0] == 0:
            continue
        q = [F.P(uc - w / 2, v_top - h + a[1], a[0]), F.P(uc + w / 2, v_top - h + a[1], a[0]),
             F.P(uc + w / 2, v_top - h + b[1], b[0]), F.P(uc - w / 2, v_top - h + b[1], b[0])]
        dd, dvv = b[0] - a[0], b[1] - a[1]
        nw = add(mul(F.n, dvv), mul(F.u, -dd))
        oface(mb, q, unit(nw), mat, **kw)


def pipe(mb, a, b, r, mat, n=6, caps=False, **kw):
    mb.cyl(a, b, r, mat, n=n, caps=caps, smooth=False, **kw)


def bar(mb, a, b, w, mat, h=None, **kw):
    mb.beam(a, b, w, h or w, mat, **kw)
