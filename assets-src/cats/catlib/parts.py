"""Procedural secondary meshes, all in glTF/contract model space.

Each builder returns a dict:
  verts (N,3), faces (list or (F,3)), uv (N,2) or None, groups {bone: weights (N,)},
  aux (N,3) float attribute baked into the coat atlas (part id + local params).
Part ids in aux[:,0]:  0 body, 0.1 lid, 0.2 tooth, 0.3 gum, 0.4 tongue.
"""
import math

import numpy as np

from .anatomy import tail_curve  # noqa: F401  (re-export for callers)
from .sdf import normalize

AUX_LID, AUX_TOOTH, AUX_GUM, AUX_TONGUE = 0.1, 0.2, 0.3, 0.4


def _frame_eye(L, side):
    return L["eye_c_" + side], L["eye_n_" + side], L["eye_up_" + side], L["eye_u_" + side]


# ----------------------------------------------------------------------------- eyes

def eyeball(L, side, seg=20, rings=12):
    """UV sphere with its pole on the eye's forward axis; azimuthal-equidistant UVs."""
    E, n, up, u = _frame_eye(L, side)
    r = L["eye_r"]
    side_u = u if side == "L" else -u  # right-handed tangent basis (x_t, y_t, n)
    xt = normalize(np.cross(up, n))
    yt = np.cross(n, xt)
    verts, uvs = [], []
    # pole vertex
    verts.append(E + n * r)
    uvs.append((0.5, 0.5))
    for i in range(1, rings):
        th = math.pi * i / rings
        for j in range(seg):
            ph = 2 * math.pi * j / seg
            d = n * math.cos(th) + (xt * math.cos(ph) + yt * math.sin(ph)) * math.sin(th)
            verts.append(E + d * r)
            rr = 0.5 * th / math.pi
            uvs.append((0.5 + rr * math.cos(ph), 0.5 + rr * math.sin(ph)))
    verts.append(E - n * r)
    uvs.append((0.5, 0.0))
    faces = []
    for j in range(seg):
        faces.append((0, 1 + j, 1 + (j + 1) % seg))
    for i in range(rings - 2):
        a0 = 1 + i * seg
        b0 = 1 + (i + 1) * seg
        for j in range(seg):
            j1 = (j + 1) % seg
            faces.append((a0 + j, b0 + j, b0 + j1))
            faces.append((a0 + j, b0 + j1, a0 + j1))
    last = len(verts) - 1
    a0 = 1 + (rings - 2) * seg
    for j in range(seg):
        faces.append((a0 + j, last, a0 + (j + 1) % seg))
    verts = np.array(verts)
    faces = np.array(faces)
    nrm = np.cross(verts[faces[:, 1]] - verts[faces[:, 0]], verts[faces[:, 2]] - verts[faces[:, 0]])
    if np.mean(np.einsum("ij,ij->i", nrm, verts[faces].mean(1) - E)) < 0:
        faces = faces[:, ::-1]
    return dict(verts=verts, faces=faces, uv=np.array(uvs), groups={"eye_" + side: np.ones(len(verts))},
                aux=None)


# V3 (CatBeef-V3 PROMPTS.md: "define small chin and eyelids"; art 01): Mango's heavy scowl. A lower rest edge (12
# degrees before) puts more lid over the eye at every acting value, and a steeper pre-tilt (10 before) drops the
# inner corner toward the nose, so even his rest face glowers. Both stay inside the range the closed lid was checked
# over (cats4: 4 / 17 before, 12 / 10 after), so the blink still covers the window.
LID_SHAPE = {"mango": dict(edge_deg=8.0, pre_tilt_deg=15.0)}


def lid(L, side, edge_deg=12.0, pre_tilt_deg=10.0, seg=24, rings=10):
    """Upper-lid shell: spherical cap above a plane through the eye centre.

    The cap axis is the eye's up vector, pre-tilted about the eye normal so the lid edge follows
    the window slant (outer side higher). Lid edge elevation = edge_deg at rest.

    cats4 (c4-2): the rest edge rose from 4 to 12 degrees and the pre-tilt fell from 17 to 10, so every lid pose
    shows more eye (the acting's face-off lids, 0.32 on Mango and 0.40 on Cash, hid two thirds of it); the closed
    lid (58 degrees) still covers the larger window (anatomy.landmarks win_a / win_b) but for under 1.5 mm2 at the
    corner tips, which face sideways (the shipped 4 / 17 lids left 0.3 mm2 at the outer corner). Measured from the
    front on the window and lid geometry (the acting's tilt included): Cash at lids 0.40 shows 158 mm2 (89 before),
    Mango at 0.32 185 mm2 (110), wide open 289 (197)."""
    E, n, up, u = _frame_eye(L, side)
    s = 1.0 if side == "L" else -1.0
    r = L["lid_r"]
    # pre-tilt: rotate `up` about n so the outer side (u) is higher
    a = math.radians(pre_tilt_deg)
    axis = normalize(up * math.cos(a) - u * math.sin(a))
    xt = normalize(np.cross(axis, n))   # horizontal along the lid edge
    yt = np.cross(axis, xt)             # ~ forward (toward n)
    if np.dot(yt, n) < 0:
        yt = -yt
    polar_edge = math.pi / 2 - math.radians(edge_deg)
    verts, aux, uv = [], [], []
    verts.append(E + axis * r)
    aux.append((AUX_LID, 0.0, 0.5))
    uv.append((0.5, 0.5))
    for i in range(1, rings + 1):
        th = polar_edge * i / rings
        for j in range(seg):
            ph = 2 * math.pi * j / seg
            d = axis * math.cos(th) + (xt * math.cos(ph) + yt * math.sin(ph)) * math.sin(th)
            verts.append(E + d * r)
            aux.append((AUX_LID, i / rings, j / seg))
            # one azimuthal-equidistant island per lid (smart projection split the cap into slivers
            # that sampled the neighbouring mouth island's colour)
            rho = 0.5 * i / rings
            uv.append((0.5 + rho * math.cos(ph), 0.5 + rho * math.sin(ph)))
    faces = []
    for j in range(seg):
        faces.append((0, 1 + (j + 1) % seg, 1 + j))
    for i in range(rings - 1):
        a0 = 1 + i * seg
        b0 = 1 + (i + 1) * seg
        for j in range(seg):
            j1 = (j + 1) % seg
            faces.append((a0 + j, a0 + j1, b0 + j1))
            faces.append((a0 + j, b0 + j1, b0 + j))
    verts = np.array(verts)
    # make outward-facing (normal pointing away from E)
    f = np.array(faces)
    c = verts[f].mean(1)
    nrm = np.cross(verts[f[:, 1]] - verts[f[:, 0]], verts[f[:, 2]] - verts[f[:, 0]])
    if np.mean(np.einsum("ij,ij->i", nrm, c - E)) < 0:
        f = f[:, ::-1]
    return dict(verts=verts, faces=f, uv=np.array(uv), groups={"lid_" + side: np.ones(len(verts))}, aux=np.array(aux))


# ----------------------------------------------------------------------------- mouth

def _slot_point(L, x, a, b):
    """Slot frame: x lateral, a along the slot normal (up), b forward from the hinge."""
    return L["slot_H"] + np.array([x, 0.0, 0.0]) + L["slot_n"] * a + L["slot_f"] * b


def _cone(L, base_c, tip, r_base, seg=6, kind=AUX_TOOTH, flat=1.0):
    """Tooth cone: ring of `seg` verts around base_c, tip vertex, closed base."""
    ax = normalize(tip - base_c)
    t1 = normalize(np.cross(ax, np.array([0.0, 0.0, 1.0])) if abs(ax[2]) < 0.9 else np.cross(ax, np.array([1.0, 0, 0])))
    t2 = np.cross(ax, t1)
    verts = []
    for j in range(seg):
        ph = 2 * math.pi * j / seg
        verts.append(base_c + (t1 * math.cos(ph) * flat + t2 * math.sin(ph)) * r_base)
    verts.append(tip)
    verts.append(base_c - ax * r_base * 0.3)
    faces = []
    for j in range(seg):
        j1 = (j + 1) % seg
        faces.append((j, j1, seg))
        faces.append((j1, j, seg + 1))
    v = np.array(verts)
    f = np.array(faces)
    cen = v.mean(0)
    nrm = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    if np.mean(np.einsum("ij,ij->i", nrm, v[f].mean(1) - cen)) < 0:
        f = f[:, ::-1]
    aux = np.tile([kind, 0.0, 0.0], (len(v), 1))
    aux[seg, 1] = 1.0  # tip
    return v, f, aux


def _box(c, half, R, kind):
    """Small oriented box (8 verts, 12 tris). R rows = local axes."""
    sx, sy, sz = half
    loc = np.array([[x, y, z] for x in (-sx, sx) for y in (-sy, sy) for z in (-sz, sz)])
    v = c + loc @ R
    f = np.array([[0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1],
                  [2, 3, 7], [2, 7, 6], [0, 2, 6], [0, 6, 4], [1, 5, 7], [1, 7, 3]])
    cen = v.mean(0)
    nrm = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    flip = np.einsum("ij,ij->i", nrm, v[f].mean(1) - cen) < 0
    f[flip] = f[flip][:, ::-1]
    aux = np.tile([kind, 0.0, 0.0], (len(v), 1))
    return v, f, aux


def mouth(L, hidden_rest=False):
    """Upper fangs/incisors (head), lower fangs/incisors + tongue (jaw), gum ridges.

    hidden_rest (hero cats): the closed mouth shows no tooth row (art 08). The incisors sit inside the lip walls
    and the fangs are a little shorter and further back, so at rest only the fang tips touch the lip gap; the
    open jaw and the snarl (which lifts the upper lip) still show four fangs, the gums and the tongue (art 03).
    The hero fangs also grow with the gape: each fang's tip vertex is partly skinned to the other jaw (upper tips
    20% to the jaw, lower tips 14% to the head), so the closed mouth hides them and a 35 degree gape draws the
    upper fangs out to about 1 cm and the lower ones to about 6 mm."""
    t = L["slot_t"]
    pieces = []  # (verts, faces, aux, bone)
    R_slot = np.stack([np.array([1.0, 0, 0]), L["slot_n"], L["slot_f"]])
    hr = 1.0 if hidden_rest else 0.0
    # upper canines: roots inside the upper lip, tips reach into the lower jaw at rest
    for s in (1.0, -1.0):
        base = _slot_point(L, s * 0.0118, t / 2 + 0.0022 + 0.0006 * hr, 0.0598 - 0.0030 * hr)
        tip = _slot_point(L, s * 0.0112, -t / 2 - 0.0026 + 0.0024 * hr, 0.0590 - 0.0030 * hr)
        v, f, a = _cone(L, base, tip, 0.00235 + 0.0004 * hr, seg=6, flat=0.8)
        pieces.append((v, f, a, "head", a[:, 1] * 0.27 * hr))
        # lower canines
        base = _slot_point(L, s * 0.0090, -t / 2 - 0.0020 - 0.0006 * hr, 0.0560 - 0.0030 * hr)
        tip = _slot_point(L, s * 0.0094, t / 2 + 0.0012 - 0.0030 * hr, 0.0566 - 0.0030 * hr)
        v, f, a = _cone(L, base, tip, 0.0019 + 0.0003 * hr, seg=6, flat=0.8)
        pieces.append((v, f, a, "jaw", a[:, 1] * 0.19 * hr))
    # incisors: small blocks between the canines
    for i in range(6):
        x = -0.0064 + i * 0.00256
        cu = _slot_point(L, x, t / 2 + 0.0005 + 0.0011 * hr, 0.0600 - 0.0012 * (abs(x) / 0.0064) ** 2 - 0.0010 * hr)
        v, f, a = _box(cu, (0.0010, 0.0013, 0.0007), R_slot, AUX_TOOTH)
        pieces.append((v, f, a, "head"))
        cl = _slot_point(L, x * 0.92, -t / 2 - 0.0004 - 0.0011 * hr, 0.0570 - 0.0012 * (abs(x) / 0.0064) ** 2 - 0.0010 * hr)
        v, f, a = _box(cl, (0.0009, 0.0011, 0.0006), R_slot, AUX_TOOTH)
        pieces.append((v, f, a, "jaw"))
    # gum ridges along the tooth rows (dark pink), just inside the walls
    for bone, aa, bb in (("head", t / 2 + 0.0006, 0.0585), ("jaw", -t / 2 - 0.0006, 0.0552)):
        segs = 8
        for k in range(segs):
            th0 = math.pi * (k / segs)
            th1 = math.pi * ((k + 1) / segs)
            rx, rz = 0.0128, 0.0075
            p0 = _slot_point(L, rx * math.cos(th0), aa, bb - rz * (1 - math.sin(th0)) * 0.0 - 0.006 * (1 - math.sin(th0)))
            p1 = _slot_point(L, rx * math.cos(th1), aa, bb - 0.006 * (1 - math.sin(th1)))
            c = (p0 + p1) / 2
            dirv = normalize(p1 - p0)
            R = np.stack([dirv, L["slot_n"], np.cross(dirv, L["slot_n"])])
            v, f, a = _box(c, (np.linalg.norm(p1 - p0) / 2 + 0.0004, 0.0011, 0.0012), R, AUX_GUM)
            pieces.append((v, f, a, bone))
    # tongue: flattened half-ellipsoid on the mouth floor (jaw)
    nu, nv = 10, 7
    tv, ta = [], []
    for i in range(nu + 1):
        fu = i / nu                       # back (0) -> tip (1)
        # cats4 (c4-1, hero cats): a broader tongue reaching nearer the incisors fills more of the open gape's floor with
        # lit pink (art 03); 0.016 + 0.037 fu and 10.8 mm before
        b = 0.016 - 0.001 * hr + fu * (0.037 + 0.002 * hr)
        half_w = (0.0108 + 0.0022 * hr) * math.sin(math.pi * (0.18 + 0.82 * fu) ** 0.8) if fu < 1 else 0.0
        for j in range(nv + 1):
            fv = j / nv * 2 - 1           # -1..1 across
            x = fv * max(half_w, 0.0006)
            hump = (1 - fv * fv) ** 0.6
            groove = 0.00045 * math.exp(-(fv / 0.22) ** 2)
            a = -t / 2 + 0.0004 + 0.0013 * hump * math.sin(math.pi * min(1.0, 0.15 + fu)) - groove
            if j in (0, nv):
                a = -t / 2 - 0.0016
            tv.append(_slot_point(L, x, a, b))
            ta.append((AUX_TONGUE, fu, (fv + 1) / 2))
    tf = []
    for i in range(nu):
        for j in range(nv):
            a0 = i * (nv + 1) + j
            b0 = (i + 1) * (nv + 1) + j
            tf.append((a0, a0 + 1, b0 + 1))
            tf.append((a0, b0 + 1, b0))
    tv = np.array(tv)
    tf = np.array(tf)
    # orient upward (+slot_n)
    nrm = np.cross(tv[tf[:, 1]] - tv[tf[:, 0]], tv[tf[:, 2]] - tv[tf[:, 0]])
    if np.mean(nrm @ L["slot_n"]) < 0:
        tf = tf[:, ::-1]
    pieces.append((tv, tf, np.array(ta), "jaw"))
    # merge
    verts, faces, aux, gh, gj = [], [], [], [], []
    off = 0
    for piece in pieces:
        v, f, a, bone = piece[:4]
        other = piece[4] if len(piece) > 4 else np.zeros(len(v))   # share skinned to the other bone (fang tips)
        verts.append(v)
        faces.append(f + off)
        aux.append(a)
        own = 1.0 - other
        gh.append(own if bone == "head" else other)
        gj.append(own if bone == "jaw" else other)
        off += len(v)
    return dict(verts=np.concatenate(verts), faces=np.concatenate(faces), uv=None,
                groups={"head": np.concatenate(gh), "jaw": np.concatenate(gj)}, aux=np.concatenate(aux))


# ----------------------------------------------------------------------------- whiskers

def whiskers(L, per_side=4, seg=6):
    """Tapered crossed ribbons fanning out of each whisker pad."""
    verts, faces, gl, gr, uvs = [], [], [], [], []
    off = 0
    for s, side in ((1.0, "L"), (-1.0, "R")):
        pad = L["pad_c_" + side]
        for k in range(per_side):
            fk = k / (per_side - 1) - 0.5           # -0.5 .. 0.5 (top .. bottom)
            root = pad + np.array([s * 0.0105, 0.0042 - 0.0062 * (fk + 0.5), 0.0085 - 0.0018 * abs(fk)])
            length = 0.068 - 0.010 * abs(fk) + (0.006 if k == 1 else 0.0)
            # a fan from a little above level to down, swept out to the side: a whisker pointing forward and up off
            # the pad was foreshortened toward the camera in 3/4 close-ups into a short pale stroke under the eye
            # (a tear); swept to the side it reaches out past the cheek instead
            elev = math.radians(6 - 22 * (fk + 0.5))
            yaw = math.radians(-6 + 10 * (fk + 0.5))            # out to the side: the top one a little back
            d0 = normalize(np.array([s * math.cos(elev) * math.cos(yaw), math.sin(elev), math.cos(elev) * math.sin(yaw)]))
            droop = np.array([0.0, -1.0, -0.25])
            pts = []
            for i in range(seg + 1):
                tt = i / seg
                p = root + d0 * length * tt + droop * 0.010 * tt * tt
                pts.append(p)
            pts = np.array(pts)
            for ribbon in range(2):
                for i in range(seg + 1):
                    tt = i / seg
                    w = 0.00105 * (1 - tt) + 0.00018 * tt
                    tang = normalize(pts[min(i + 1, seg)] - pts[max(i - 1, 0)])
                    side_v = normalize(np.cross(tang, np.array([0.0, 1.0, 0.0]))) if ribbon == 0 else normalize(np.cross(tang, np.cross(tang, np.array([0.0, 1.0, 0.0]))))
                    verts.append(pts[i] + side_v * w)
                    verts.append(pts[i] - side_v * w)
                    uvs.append((0.0, tt))
                    uvs.append((1.0, tt))
                    gl += [1.0 if side == "L" else 0.0] * 2
                    gr += [1.0 if side == "R" else 0.0] * 2
                for i in range(seg):
                    a = off + 2 * i
                    faces.append((a, a + 1, a + 3))
                    faces.append((a, a + 3, a + 2))
                off += 2 * (seg + 1)
    verts = np.array(verts)
    return dict(verts=verts, faces=np.array(faces), uv=np.array(uvs),
                groups={"whisker_L": np.array(gl), "whisker_R": np.array(gr)}, aux=None)


# ----------------------------------------------------------------------------- chain guide

def chain_guide(L, J, sdf_sample, n=24, offset=0.010):
    """Closed 24-vertex loop around the neck base, lowest point near socket_chain.

    sdf_sample(points (M,3)) -> signed distance. Ray-marches outward from the loop centre in
    a tilted plane to find the fur surface, then pushes the loop out by `offset`.

    The loop's length is the chain's length (its links keep the rest spacing). cats3's chest ruff lies along the
    breastbone instead of jutting out under the throat, so at the old 6.8 mm the loop came out 418.7 mm round against
    cats2's 433.6: the shorter chain rode up the throat in the finisher wind-up, where the fur stands 13 mm proud of
    the runtime chest collider, and a third of it vanished into the chest (6550-6583 ms). 10 mm gives 437.4 mm.
    """
    sc = J["socket_chain"]
    # V3 (CatBeef-V3 PROMPTS.md: "the collar rides the shoulder line"; art 01): the loop's plane leans back so its
    # back runs over the withers and its sides over the shoulder blades, the base of the short V3 neck, instead of
    # climbing the scruff (V2: centre (0, 0.287, 0.152)); its front still passes under the throat at socket_chain
    c = np.array([0.0, 0.278, 0.140])
    front = normalize(sc - c)
    side = np.array([1.0, 0.0, 0.0])
    pts = []
    for k in range(n):
        ph = 2 * math.pi * k / n
        d = normalize(front * math.cos(ph) + side * math.sin(ph))
        # march
        ts = np.linspace(0.0, 0.12, 241)
        q = c[None, :] + ts[:, None] * d[None, :]
        f = sdf_sample(q)
        idx = np.nonzero(f > 0)[0]
        i = int(idx[0]) if len(idx) else len(ts) - 1
        t0 = ts[max(i - 1, 0)]
        t1 = ts[i]
        f0, f1 = f[max(i - 1, 0)], f[i]
        tz = t0 + (t1 - t0) * (0 - f0) / (f1 - f0 + 1e-12)
        pts.append(c + d * (tz + offset))
    pts = np.array(pts)
    # smooth the loop a little (2 passes)
    for _ in range(2):
        pts = 0.5 * pts + 0.25 * (np.roll(pts, 1, 0) + np.roll(pts, -1, 0))
    return pts


# ----------------------------------------------------------------------------- hackles

def top_line(sample, x, z, y_hi=0.40, y_lo=0.16, step=0.0005):
    """Height of the body's top surface over (x, z) from the SDF sampler (highest y inside)."""
    x = np.atleast_1d(np.asarray(x, np.float64))
    z = np.atleast_1d(np.asarray(z, np.float64))
    ys = np.arange(y_hi, y_lo, -step)
    Q = np.stack([np.repeat(x, len(ys)), np.tile(ys, len(x)), np.repeat(z, len(ys))], 1)
    f = sample(Q).reshape(len(x), len(ys))
    inside = f < 0
    first = np.argmax(inside, axis=1)
    return ys[first]


def _fin_rows(variant):
    """(x, z0, z1, count, height scale, outward tilt deg) of each row of fight hackles (art 02): a centre crest
    from the withers back over the croup, a lower row either side of it. cats4 (c4-5): fewer, broader tufts."""
    if variant == "cash":   # art 02: a tall ragged crest from behind the neck over the whole back
        return [(0.0, 0.168, -0.178, 12, 1.0, 0.0), (0.020, 0.150, -0.150, 9, 0.74, 24.0), (-0.020, 0.137, -0.163, 9, 0.74, -24.0)]
    return [(0.0, 0.142, -0.150, 10, 1.0, 0.0), (0.019, 0.122, -0.118, 7, 0.72, 22.0), (-0.019, 0.108, -0.132, 7, 0.72, -22.0)]


def _fin_height(variant, z):
    """Raised height of the crest along the back (m): tallest over the shoulders and mid-back."""
    if variant == "cash":
        return float(np.interp(z, [-0.18, -0.10, 0.0, 0.08, 0.17], [0.018, 0.028, 0.034, 0.031, 0.019]))
    return float(np.interp(z, [-0.15, -0.08, 0.0, 0.07, 0.14], [0.011, 0.018, 0.023, 0.021, 0.013]))


def hackle_fins(sample, variant, sink=0.0050, seed=5):
    """Fight hackles (art 02) as soft tufts of fur that the 'hackles' shape key raises out of the back.

    cats4 (c4-5): each tuft is a closed, blunt, combed-back mound (the cats3 fins were thin triangular blades, 6 mm at
    the base and 1.6 mm at the tip, that read as a saw-tooth of black shards at hackles 1): a five-point base ring
    along the spine sunk `sink` under the skin (14 mm across on the crest, 11 on the side rows, overlapping its
    neighbours by about a third), a full ring at 40% of the height, a narrower one at 78% and a short rounded top,
    each ring combed further back toward the tail, so the raised crest reads as a ragged ridge of fur rather than a
    row of spikes. At rest (key 0) the rings and the top lie in small rings under the base, inside the body, so the
    back is flat and smooth; at 1 they stand up and lean back out of the fur. Returns verts (rest), up (raised),
    faces, base (the skin point over each tuft's base, for the weights) and fin ids, all glTF."""
    rng = np.random.default_rng(seed)
    verts, up, faces, base, ids = [], [], [], [], []
    m = 5
    k = 0
    for x0, z0, z1, n, hs, tilt in _fin_rows(variant):
        zs = np.linspace(z0, z1, n)
        spacing = abs(z1 - z0) / max(n - 1, 1)
        for i, zc in enumerate(zs):
            zc = zc + rng.uniform(-0.15, 0.15) * spacing
            x = x0 + (0.0030 * (1 if i % 2 else -1) if x0 == 0.0 else rng.uniform(-0.002, 0.002))
            half = 0.5 * spacing * (1.30 if x0 == 0.0 else 1.20)
            bw = (0.0070 if x0 == 0.0 else 0.0055) * rng.uniform(0.9, 1.1)
            h = 0.80 * _fin_height(variant, zc) * hs * rng.uniform(0.85, 1.10)
            lean = rng.uniform(0.85, 1.15)          # top offset back / height (about 40-50 degrees)
            ta = math.radians(tilt + rng.uniform(-6.0, 6.0))
            out = np.array([math.sin(ta), math.cos(ta), 0.0])
            lat = np.array([math.cos(ta), -math.sin(ta), 0.0])     # across the tuft, perpendicular to out
            ph = [2 * math.pi * (j + 0.25) / m for j in range(m)]
            bx = np.array([x + lat[0] * bw * math.cos(p) for p in ph])
            bz = np.array([zc + half * math.sin(p) for p in ph])
            by = top_line(sample, bx, bz) - sink * out[1]
            ring0 = [np.array([bx[j] - sink * out[0], by[j], bz[j]]) for j in range(m)]
            S = np.array([x, float(top_line(sample, [x], [zc])[0]), zc])   # skin over the middle of the base
            back = np.array([0.0, 0.0, -1.0])

            def ring(c, fl, fz):
                return [c + lat * (fl * bw * math.cos(p)) + np.array([0.0, 0.0, fz * half * math.sin(p)]) for p in ph]
            # raised: a full ring at 40% of the height, a narrower one at 78%, a short rounded top, combed back
            ring1 = ring(S + out * (0.40 * h) + back * (lean * 0.30 * h), 0.85, 0.70)
            ring2 = ring(S + out * (0.78 * h) + back * (lean * 0.68 * h), 0.55, 0.42)
            T = S + out * h + back * (lean * h)
            # rest: the rings and the top folded into small rings under the base, inside the body
            R0 = S - out * (sink + 0.0025)
            ring1_rest = ring(R0, 0.40, 0.40)
            ring2_rest = ring(R0 - out * 0.0010, 0.25, 0.25)
            T_rest = S - out * (sink + 0.0045)
            rest = ring0 + ring1_rest + ring2_rest + [T_rest]
            raised = ring0 + ring1 + ring2 + [T]
            o = len(verts)
            verts += rest
            up += raised
            base += [S] * (3 * m + 1)
            ids += [k + 1] * (3 * m + 1)
            Rr = np.array(raised)
            tip = 3 * m
            bands = []                                                          # (faces, a point inside the tuft there)
            bands.append(([(0, j, j + 1) for j in range(1, m - 1)], Rr[:2 * m].mean(0)))   # base cap (under the skin)
            for r0, r1 in ((0, m), (m, 2 * m)):
                fb = []
                for j in range(m):
                    j1 = (j + 1) % m
                    fb += [(r0 + j, r0 + j1, r1 + j1), (r0 + j, r1 + j1, r1 + j)]
                bands.append((fb, Rr[r0:r1 + m].mean(0)))
            bands.append(([(2 * m + j, 2 * m + (j + 1) % m, tip) for j in range(m)], (Rr[2 * m:3 * m].mean(0) * 2 + Rr[m:2 * m].mean(0)) / 3))
            for fb, cen in bands:
                for a_, b_, c_ in fb:
                    nrm = np.cross(Rr[b_] - Rr[a_], Rr[c_] - Rr[a_])
                    if np.dot(nrm, (Rr[a_] + Rr[b_] + Rr[c_]) / 3 - cen) < 0:
                        b_, c_ = c_, b_
                    faces.append((o + a_, o + b_, o + c_))
            k += 1
    return {"verts": np.array(verts), "up": np.array(up), "faces": faces, "base": np.array(base), "ids": np.array(ids, np.float64),
            "count": k}
