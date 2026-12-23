"""Procedural painted coats evaluated per texel in 3D (glTF space).

Inputs per texel: P position, N smooth normal, C face centroid (for facet-snapped pattern edges),
aux (part id / local params), ao. Output: sRGB uint8 texture.

Layers (bottom to top): base coat with dorsal/ventral countershading, markings (stripes, patches,
bib, muzzle, boots), facial details (nose leather, inner ears, lip line, eye rims, mouth interior),
warm/cool mottling, stroke-like fur noise along the fur flow, per-facet value jitter, baked AO.
"""
import math

import numpy as np

from . import anatomy
from .sdf import normalize

# ----------------------------------------------------------------------------- colour utils


def hex_lin(h):
    h = h.lstrip("#")
    c = np.array([int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)])
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def lin_srgb(c):
    c = np.clip(c, 0.0, 1.0)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)


def sstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    t = np.asarray(t)
    if t.ndim == 1:
        t = t[:, None]
    return a * (1 - t) + b * t


# ----------------------------------------------------------------------------- noise

def _hash3(ix, iy, iz, seed):
    h = (ix.astype(np.int64) * 73856093) ^ (iy.astype(np.int64) * 19349663) ^ (iz.astype(np.int64) * 83492791) ^ (seed * 2654435761)
    h = h & 0xFFFFFFFF
    h = ((h >> 16) ^ h) * 0x45D9F3B & 0xFFFFFFFF
    h = ((h >> 16) ^ h) * 0x45D9F3B & 0xFFFFFFFF
    h = (h >> 16) ^ h
    return (h & 0xFFFFFF).astype(np.float64) / float(0xFFFFFF)


def vnoise(P, freq, seed=0):
    """Value noise in [0,1] with quintic interpolation."""
    q = P * freq
    i = np.floor(q)
    f = q - i
    u = f * f * f * (f * (f * 6 - 15) + 10)
    ix, iy, iz = i[:, 0].astype(np.int64), i[:, 1].astype(np.int64), i[:, 2].astype(np.int64)
    acc = 0.0
    for dx in (0, 1):
        wx = u[:, 0] if dx else 1 - u[:, 0]
        for dy in (0, 1):
            wy = u[:, 1] if dy else 1 - u[:, 1]
            for dz in (0, 1):
                wz = u[:, 2] if dz else 1 - u[:, 2]
                acc = acc + wx * wy * wz * _hash3(ix + dx, iy + dy, iz + dz, seed)
    return acc


def fbm(P, freq, octaves=4, seed=0, gain=0.5):
    s, a, tot = 0.0, 1.0, 0.0
    for o in range(octaves):
        s = s + a * vnoise(P, freq * (2.0 ** o), seed + 17 * o)
        tot += a
        a *= gain
    return s / tot


def hash_point(C, seed=0):
    q = np.floor(C * 2000.0)
    return _hash3(q[:, 0].astype(np.int64), q[:, 1].astype(np.int64), q[:, 2].astype(np.int64), seed)


# ----------------------------------------------------------------------------- anatomy fields

def _seg_dist(P, a, b):
    ab = b - a
    t = np.clip(((P - a) @ ab) / max(1e-12, float(ab @ ab)), 0.0, 1.0)
    q = a + t[:, None] * ab
    return np.linalg.norm(P - q, axis=1), t


def flow_and_parts(P, J):
    """Fur flow direction per texel (blend of two nearest segments) and a coarse part label."""
    segs = []
    labels = []
    torso = [("pelvis", "spine"), ("spine", "chest"), ("chest", "neck"), ("neck", "head")]
    for a, b in torso:
        segs.append((J[b], J[a]))  # flow from head toward tail
        labels.append("torso")
    segs.append((J["head"] + np.array([0, 0.01, 0.08]), J["head"]))
    labels.append("head")
    for s in ("L", "R"):
        for a, b, lab in (("scapula_", "upperarm_", "fore"), ("upperarm_", "forearm_", "fore"), ("forearm_", "paw_", "fore"),
                          ("paw_", "toes_", "forepaw"), ("thigh_", "shin_", "hind"), ("shin_", "hock_", "hind"),
                          ("hock_", "foot_", "hind")):
            segs.append((J[a + s], J[b + s]))
            labels.append(lab + "_" + s)
        segs.append((J["foot_" + s] + np.array([0, 0.004, -0.01]), J["foot_" + s] + np.array([0, -0.004, 0.03])))
        labels.append("hindpaw_" + s)
    pts, rad = anatomy.tail_curve(J)
    for i in range(0, len(pts) - 1, 2):
        segs.append((pts[i], pts[min(i + 2, len(pts) - 1)]))
        labels.append("tail")
    D = np.stack([_seg_dist(P, a, b)[0] for a, b in segs], 1)
    order = np.argsort(D, axis=1)[:, :2]
    d0 = np.take_along_axis(D, order[:, :1], 1)[:, 0]
    d1 = np.take_along_axis(D, order[:, 1:2], 1)[:, 0]
    dirs = np.stack([normalize(b - a) for a, b in segs])
    w0 = 1.0 / (d0 + 1e-3) ** 2
    w1 = 1.0 / (d1 + 1e-3) ** 2
    flow = dirs[order[:, 0]] * w0[:, None] + dirs[order[:, 1]] * w1[:, None]
    flow /= np.linalg.norm(flow, axis=1, keepdims=True) + 1e-9
    lab = np.array(labels)[order[:, 0]]
    return flow, lab, D, segs, labels


def stroke_noise(P, flow, freq, stretch=5.0, seed=0):
    along = np.einsum("ij,ij->i", P, flow)
    q = P - flow * (along * (1 - 1.0 / stretch))[:, None]
    return fbm(q, freq, 3, seed, 0.55)


# ----------------------------------------------------------------------------- region masks

class Regions:
    def __init__(self, P, N, C, J, L):
        self.P, self.N, self.C, self.J, self.L = P, N, C, J, L
        x, y, z = P[:, 0], P[:, 1], P[:, 2]
        self.ax = np.abs(x)
        self.flow, self.lab, self.D, self.segs, self.labels = flow_and_parts(P, J)
        # head membership
        hc = np.array([0.0, 0.338, 0.248])
        self.head = sstep(0.072, 0.052, np.linalg.norm((P - hc) * np.array([1.0, 1.05, 0.95]), axis=1)) * (z > 0.17)
        # slot frame coords
        H, n_s, f_s = L["slot_H"], L["slot_n"], L["slot_f"]
        rel = P - H
        self.sb = rel @ f_s
        # height above the slot's mid-surface (cats4: it runs down and out under the flews, anatomy.slot_drop_at)
        self.sdrop = anatomy.slot_drop_at(L, x, self.sb)
        self.sa = rel @ n_s + self.sdrop
        self.slot_w = anatomy.slot_w_at(L, self.sb)    # the slot's half width here (wide in front of the commissure)
        self.in_slot = (np.abs(self.sa) < L["slot_t"] / 2 + 0.0009) & (self.ax < self.slot_w + 0.0012) & (self.sb > L["slot_back"] - 0.002)
        # how far inside the lips' outer edge a slot texel lies, in the slot plane (hero builds: L["lip_out"])
        self.lip_in = None
        if L.get("lip_out") is not None:
            self.lip_in = np.full(len(P), 1.0)
            idx = np.nonzero(self.in_slot)[0]
            if len(idx):
                ob = np.asarray(L["lip_out"], np.float64)
                ob = ob[ob[:, 1] > 0]
                q = np.stack([self.ax[idx], self.sb[idx]], 1)
                seg_a = np.stack([ob[:-1, 1], ob[:-1, 0]], 1)
                seg_b = np.stack([ob[1:, 1], ob[1:, 0]], 1)
                # close the outline at the front (x = 0 past the last sample)
                seg_a = np.vstack([seg_a, [ob[-1, 1], ob[-1, 0]]])
                seg_b = np.vstack([seg_b, [0.0, ob[-1, 0] + 0.002]])
                best = np.full(len(idx), np.inf)
                for a0, b0 in zip(seg_a, seg_b):
                    d = b0 - a0
                    t = np.clip(((q - a0) @ d) / max(float(d @ d), 1e-12), 0, 1)
                    best = np.minimum(best, np.linalg.norm(q - (a0 + t[:, None] * d), axis=1))
                xo = np.interp(self.sb[idx], ob[:, 0], ob[:, 1], right=0.0)
                inside = self.ax[idx] < xo
                self.lip_in[idx] = np.where(inside, best, -best)
        # eye windows
        self.win = np.full(len(P), 1.0)
        for side in ("L", "R"):
            alm = anatomy.Almond(L, side)
            d = alm.fn(x, y, z)
            self.win = np.minimum(self.win, d)

    def ellipsoid(self, c, r, P=None):
        P = self.P if P is None else P
        q = (P - np.asarray(c)) / np.asarray(r)
        return np.sqrt((q * q).sum(1))

    def ear_coords(self, side, P=None):
        P = self.P if P is None else P
        L = self.L
        d = P - L["ear_B_" + side]
        return d @ L["ear_up_" + side], d @ L["ear_v_" + side], d @ L["ear_fwd_" + side]

    def inner_ear(self, P=None, N=None):
        P = self.P if P is None else P
        N = self.N if N is None else N
        L = self.L
        from .sdf import _sd_triangle2d
        m = np.zeros(len(P))
        for side in ("L", "R"):
            u, v, w = self.ear_coords(side, P)
            d2 = _sd_triangle2d(u, v, *L["ear_pts"])
            facing = N @ L["ear_fwd_" + side]
            front = (w > -0.0005) & (u > 0.004)
            mm = sstep(-0.0010, -0.0042, d2) * sstep(-0.1, 0.35, facing) * front
            m = np.maximum(m, mm)
        return m

    def ear_any(self, P=None):
        P = self.P if P is None else P
        from .sdf import _sd_triangle2d
        m = np.zeros(len(P))
        for side in ("L", "R"):
            u, v, w = self.ear_coords(side, P)
            d2 = _sd_triangle2d(u, v, *self.L["ear_pts"])
            m = np.maximum(m, (d2 < 0.002) & (u > 0.0) & (np.abs(w) < 0.012))
        return m.astype(np.float64)

    def muzzle(self, P=None, width=1.0):
        P = self.P if P is None else P
        L = self.L
        d = np.full(len(P), 9.0)
        for side in ("L", "R"):
            d = np.minimum(d, self.ellipsoid(L["pad_c_" + side] + np.array([0, -0.001, 0.002]), np.array([0.021, 0.0175, 0.02]) * width, P))
        d = np.minimum(d, self.ellipsoid(L["chin"] + np.array([0, -0.002, -0.004]), np.array([0.022, 0.016, 0.022]) * width, P))
        return sstep(1.12, 0.92, d)

    def muzzle_bold(self, P=None):
        """Concept cream muzzle (art/03, 08): the whisker pads and chin, widened, plus a band up each
        side of the nose to below the inner eye corner (the bridge between the bands stays orange)."""
        P = self.P if P is None else P
        m = self.muzzle(P, width=1.12)
        for s in (1.0, -1.0):
            a = np.array([s * 0.0118, 0.3190, 0.3010])     # beside the nose leather
            b = np.array([s * 0.0165, 0.3405, 0.2885])     # below the inner eye corner
            d, t = _seg_dist(P, a, b)
            w = 0.0068 - 0.0022 * t
            m = np.maximum(m, sstep(w * 1.15, w * 0.85, d))
        return m

    def bib(self, P=None, width=1.0):
        P = self.P if P is None else P
        pts = [np.array([0, 0.282, 0.27]), np.array([0, 0.255, 0.225]), np.array([0, 0.205, 0.185]), np.array([0, 0.155, 0.15]), np.array([0, 0.13, 0.09])]
        wid = [0.022, 0.034, 0.044, 0.042, 0.030]
        m = np.zeros(len(P))
        for i in range(len(pts) - 1):
            dd, t = _seg_dist(P * np.array([1.0, 1.0, 0.85]), pts[i] * np.array([1.0, 1.0, 0.85]), pts[i + 1] * np.array([1.0, 1.0, 0.85]))
            w = (wid[i] * (1 - t) + wid[i + 1] * t) * width
            m = np.maximum(m, sstep(w * 1.15, w * 0.85, dd))
        return m

    # front profile of the hero neck and chest at the midline (glTF y -> z of the surface, measured on cash.glb
    # cats3; the cat_base and Mango profiles are within a few mm): bib_front follows the surface, not a fixed path
    _FRONT_Y = (0.110, 0.120, 0.130, 0.140, 0.160, 0.170, 0.180, 0.190, 0.210, 0.220, 0.240, 0.250, 0.260, 0.270, 0.280, 0.292)
    _FRONT_Z = (0.158, 0.166, 0.174, 0.180, 0.191, 0.196, 0.205, 0.213, 0.217, 0.223, 0.239, 0.246, 0.259, 0.271, 0.285, 0.294)
    # half width of the white by height: narrow under the chin, a waist on the throat, full over the breastbone,
    # tapering into the belly strip (art 08, 12: one continuous white from the chin down the chest)
    _BIB_Y = (0.105, 0.125, 0.145, 0.170, 0.200, 0.230, 0.255, 0.275, 0.292)
    # V3 (art 01): the broad chest carries a broad bib (cats4: 0.020, 0.030, 0.040, 0.046, 0.044, 0.034, 0.025, 0.022, 0.018)
    _BIB_W = (0.024, 0.036, 0.048, 0.056, 0.054, 0.042, 0.030, 0.026, 0.020)
    # V3 (CatBeef-V3 review: "Cash's lower muzzle and bib form a single light column"; PROMPTS.md: "break the white
    # muzzle from the chest with a visible chin shadow"): the bib's white stops on the throat below the jaw (y, the
    # authoring frame), so a band of black fur parts the white chin from the chest (the V2 bib ran to y 0.29-0.30)
    _BIB_TOP = (0.250, 0.260)

    def bib_front(self, P=None, width=1.0, depth=0.036):
        """V2 tuxedo bib: the white runs unbroken from under the chin down the throat into the chest, bounded by a
        soft curved edge (a width that changes smoothly with height) on the front of the neck and chest. Replaces
        the capsule path of bib(), which sat 2-8 cm behind the hero chest and left a dark band under the chin and a
        straight top edge on the chest (the neck-to-chest seam)."""
        P = self.P if P is None else P
        y, z = P[:, 1], P[:, 2]
        ax = np.abs(P[:, 0])
        zf = np.interp(y, self._FRONT_Y, self._FRONT_Z)
        w = np.interp(y, self._BIB_Y, self._BIB_W) * width
        lat = sstep(1.12, 0.86, ax / w)
        front = sstep(-depth - 0.008, -depth + 0.006, z - zf)
        span = sstep(0.098, 0.112, y) * sstep(self._BIB_TOP[1], self._BIB_TOP[0], y)
        return lat * front * span

    def belly(self, P=None, N=None):
        P = self.P if P is None else P
        N = self.N if N is None else N
        y, z = P[:, 1], P[:, 2]
        down = sstep(0.05, -0.55, N[:, 1])
        torso_z = sstep(-0.24, -0.2, z) * sstep(0.2, 0.15, z)
        low = sstep(0.215, 0.17, y)
        return down * torso_z * low

    def belly_strip(self, half=0.022, P=None, N=None):
        """Narrow white strip along the underside continuing the bib (Cash, art 01/02)."""
        P = self.P if P is None else P
        N = self.N if N is None else N
        y, z = P[:, 1], P[:, 2]
        ax = np.abs(P[:, 0])
        hw = half * (1 + 0.18 * np.sin(z * 55.0))
        under = sstep(0.25, -0.35, N[:, 1])
        zr = sstep(-0.15, -0.10, z) * sstep(0.16, 0.11, z)
        return sstep(hw * 1.12, hw * 0.88, ax) * under * zr * sstep(0.19, 0.15, y)

    def blaze(self, P=None):
        """White blaze up the nose bridge, narrow between the eyes (inverted V, art 01)."""
        P = self.P if P is None else P
        top = np.array([0.0, 0.3575, 0.2905])
        bot = np.array([0.0, 0.3330, 0.3080])
        dd, t = _seg_dist(P * np.array([1.0, 1.0, 0.4]), top * np.array([1.0, 1.0, 0.4]), bot * np.array([1.0, 1.0, 0.4]))
        w = 0.0032 + 0.0085 * t
        return sstep(w * 1.15, w * 0.85, dd) * (P[:, 2] > 0.27)

    def pads(self):
        """Toe beans + palm pad on the soles (paw undersides, seen in art 05/06)."""
        P, N = self.P, self.N
        y = P[:, 1]
        sole = sstep(-0.35, -0.75, N[:, 1]) * sstep(0.008, 0.003, y)
        m = np.zeros(len(P))
        for s in (1.0, -1.0):
            for cx, cz, toe_z, dxs, rt, rp in ((0.0565, 0.1455, 0.1690, (0.0262, 0.0088), (0.0072, 0.0086), (0.0185, 0.0150)),
                                               (0.0505, -0.1590, -0.1355, (0.0232, 0.0078), (0.0064, 0.0078), (0.0165, 0.0135))):
                for dx in dxs:
                    for sg in (1.0, -1.0):
                        fz = -0.0045 if dx > 0.02 else 0.0042
                        c = np.array([s * cx + sg * dx, 0.0, toe_z + fz * (0.85 if cz < 0 else 1.0) - 0.001])
                        m = np.maximum(m, sstep(1.1, 0.85, self.ellipsoid(c, (rt[0], 0.02, rt[1]))))
                m = np.maximum(m, sstep(1.1, 0.85, self.ellipsoid(np.array([s * cx, 0.0, cz - 0.004]), (rp[0], 0.02, rp[1]))))
        return m * sole

    def inner_legs(self):
        x = self.P[:, 0]
        is_limb = np.char.startswith(self.lab.astype(str), "fore") | np.char.startswith(self.lab.astype(str), "hind")
        inward = -np.sign(x) * self.N[:, 0]
        return is_limb * sstep(0.0, 0.6, inward) * sstep(0.2, 0.12, self.P[:, 1])

    def paws(self, h_front=0.03, h_rear=0.03, soft=0.008):
        y, z = self.P[:, 1], self.P[:, 2]
        limb = self.ax > 0.028
        front = (z > 0.06) & limb
        rear = (z < -0.08) & limb
        hf = h_front + 0.004 * np.sin(self.P[:, 0] * 300.0)
        hr = h_rear + 0.004 * np.sin(self.P[:, 0] * 280.0 + 1.0)
        return np.where(front, sstep(hf + soft, hf - soft, y), 0.0) + np.where(rear, sstep(hr + soft, hr - soft, y), 0.0)

    def nose(self):
        L = self.L
        nt = L["nose_tip"]
        P = self.P
        # triangle in x-y facing forward, slightly inset
        from .sdf import _sd_triangle2d
        pts = [(u * 1.06, v * 1.06) for u, v in L["nose_pts"]]
        d2 = _sd_triangle2d(P[:, 0], P[:, 1] - nt[1], *pts)
        front = sstep(-0.012, -0.004, P[:, 2] - nt[2])
        return sstep(0.0012, -0.0006, d2) * front * (self.N[:, 2] > -0.2)

    def nose_outline(self):
        L = self.L
        nt = L["nose_tip"]
        P = self.P
        from .sdf import _sd_triangle2d
        pts = [(u * 1.06, v * 1.06) for u, v in L["nose_pts"]]
        d2 = _sd_triangle2d(P[:, 0], P[:, 1] - nt[1], *pts)
        front = sstep(-0.012, -0.004, P[:, 2] - nt[2])
        outline = sstep(0.0022, 0.0008, np.abs(d2)) * front
        # philtrum: thin line from the nose point down to the lip line
        below_nose = sstep(L["nose_pts"][2][1] + 0.0008, L["nose_pts"][2][1] - 0.0006, P[:, 1] - nt[1])
        above_lip = sstep(L["slot_t"] / 2, L["slot_t"] / 2 + 0.0015, self.sa)
        philtrum = sstep(0.0011, 0.0004, self.ax) * below_nose * above_lip * (P[:, 2] > 0.292)
        return np.maximum(outline, philtrum)

    def lips(self, w=(0.0028, 0.0012)):
        """The dark lip margin: fur within w[0] of the cut (full within w[1]) and the cut's own walls."""
        t = self.L["slot_t"]
        edge = (np.abs(self.sa) < t / 2 + 0.0026) & (self.ax < self.slot_w + 0.003) & (self.sb > 0.035)
        return edge.astype(np.float64) * sstep(w[0], w[1], np.abs(self.sa) - t / 2) * self.head

    def flews(self):
        """cats4 (c4-1): the cut's walls under the flews (outside slot_fx0, where it runs down and out), 0..1."""
        t = self.L["slot_t"]
        return (self.in_slot & (np.abs(self.sa) < t / 2 + 0.0006)).astype(np.float64) * sstep(0.0010, 0.0030, self.sdrop)

    def mouth_inside(self):
        t = self.L["slot_t"]
        # cats4: the slit under the flews is lip and fur, not the inside of the mouth
        return (self.in_slot & (np.abs(self.sa) < t / 2 + 0.0006)).astype(np.float64) * sstep(0.0030, 0.0010, self.sdrop)

    def eye_rim(self):
        """Dark lid margin: the upper window edge and the two corners only (the lower edge stays fur)."""
        base = sstep(0.0016, 0.0003, self.win) * self.head
        keep = np.zeros(len(self.P))
        for side in ("L", "R"):
            d = self.P - self.L["eye_c_" + side]
            v = d @ self.L["eye_up_" + side] - self.L["win_drop"]
            u = np.abs(d @ self.L["eye_u_" + side]) / self.L["win_a"]
            near = np.linalg.norm(d, axis=1) < 0.03
            k = np.maximum(sstep(-0.0025, 0.0015, v), sstep(0.62, 0.9, u))
            keep = np.maximum(keep, np.where(near, k, 0.0))
        return base * keep

    def eye_rim_full(self):
        """Dark lid line all round the eye window (concept): ~2.2 mm on the upper margin, ~1.4 mm below."""
        m = np.zeros(len(self.P))
        for side in ("L", "R"):
            d = self.P - self.L["eye_c_" + side]
            v = d @ self.L["eye_up_" + side] - self.L["win_drop"]
            near = np.linalg.norm(d, axis=1) < 0.03
            w = 0.0014 + 0.0008 * sstep(-0.003, 0.003, v)
            m = np.maximum(m, np.where(near, sstep(w, w * 0.3, self.win), 0.0))
        return m * self.head


# ----------------------------------------------------------------------------- coats

# Optional per-coat keys (defaults keep the other coats as they were):
#   face="bold"       concept head markings: a broad five-band forehead M, two cheek bars a side, a crisp cream
#                     muzzle that runs up the sides of the nose to the inner eye corners, a lid line all round
#   seamless=True     body patterns cross-fade between torso, legs and tail (no hard switch where the nearest
#                     bone changes), and the head markings blend in over the head mask
#   snap, edge        face-centroid snap of stripe/cream edges (0.55) and the stripe edge smoothstep
#   dry, wc           dry-brush streak amplitude (0.14) and warm/cool mottle per channel (0.10, 0.02, -0.08)
#   plane_light       painted top-front key lift/drop per plane (0.09, 0.04)
#   jit, jit_q, jit_tri, jit_temp   per-plane value jitter (0.055), quantised to jit_q levels (0 = off),
#                     per-triangle jitter (0.015) and per-plane temperature (0.025)
#   ao_k, ao_plane    AO strength on the body (0.72) and how much of it is the plane's mean AO (0)
COATS = {
    # light coat: calm planes (quantised low jitter, no dry brush, fine grain only), bold markings, plane AO
    "mango": dict(kind="tabby", base="#d39c64", back="#bf8248", stripe="#a3642f", cream="#f0dcb8", belly_tint="#ecd2a8",
                  nose="#de8c86", nose_line="#783a36", ear="#d79a8c", lip="#2e1a14", rim="#36200f", stripes=1.0,
                  stripe_w=0.50, stripe_freq=0.92, paw_h=(0.034, 0.03), muzzle=1.0, bib=1.0, belly=1.0, mottle=0.025,
                  strokes=0.045, face="bold", seamless=True, snap=0.0, edge=(0.36, 0.64), dry=0.0, wc=(0.04, 0.01, -0.03),
                  plane_light=(0.06, 0.03), jit=0.03, jit_q=3, jit_tri=0.0, jit_temp=0.012, ao_k=0.6, ao_plane=0.6),
    "cash": dict(kind="tuxedo", base="#2b2422", back="#221c1b", sheen="#5a463a", white="#ebe4d8", nose="#d48c8a",
                 nose_line="#5a3434", ear="#c48680", lip="#1a1212", rim="#0e0a0a", paw_h=(0.062, 0.05), mottle=0.10, strokes=0.10),
    # cats4 (c4-4, art 07): a soft cool-grey tabby (base #908777, stripes #3e372f at width 0.40 before: zebra bars)
    "sleeper": dict(kind="tabby", base="#8d887f", back="#78736b", stripe="#504b45", cream="#d8d2c6", belly_tint="#cbc5b8",
                    nose="#c98a86", nose_line="#5a3a34", ear="#c39a90", lip="#2a201a", rim="#2a201a", stripes=1.0,
                    stripe_w=0.32, stripe_freq=1.45, paw_h=(0.026, 0.024), muzzle=0.85, bib=0.55, belly=0.8, mottle=0.08, strokes=0.09),
    "brownTabby": dict(kind="tabby", base="#8e6a45", back="#6f5033", stripe="#36261a", cream="#d2bb98", belly_tint="#c6ad88",
                       nose="#b9746c", nose_line="#4a2e26", ear="#b88a80", lip="#2a1c14", rim="#2a1c14", stripes=1.0,
                       stripe_w=0.5, stripe_freq=1.15, paw_h=(0.03, 0.028), muzzle=0.8, bib=0.6, belly=0.8, mottle=0.08, strokes=0.09),
    "black": dict(kind="solid", base="#26201f", back="#1d1818", sheen="#4a3c35", nose="#3a2a2a", nose_line="#140f0f",
                  ear="#5a3a38", lip="#120d0d", rim="#0c0909", mottle=0.08, strokes=0.10),
    "calico": dict(kind="calico", base="#ebe4d8", orange="#cf7a34", black="#2a2321", nose="#d99a96", nose_line="#7a4c48",
                   ear="#d8a49a", lip="#4a3632", rim="#3a2a26", mottle=0.06, strokes=0.07),
    "grey": dict(kind="solid", base="#7b828c", back="#666d78", sheen="#a7adb6", nose="#8e7c82", nose_line="#3e3a40",
                 ear="#b09296", lip="#2c2a30", rim="#26252a", muzzle_light="#aeb2b8", mottle=0.07, strokes=0.16),
}

# Hero-profile overrides (every cat on the hero profile, see build.py --profile hero). The runtime shades those
# bodies from smooth normals plus a facet term, so the coat no longer paints the light per plane: only a soft
# painted key on the smooth normal (plane_light), no plane-mean AO, a gentle continuous per-facet value and
# temperature jitter (the concept's subtle facet-to-facet variation), and painterly fur on top. Hero-only keys:
#   hair, grain       hair strokes along the fur flow (amplitude, frequency per metre, stretch along the flow) and
#                     a fine paper grain
#   eye_ao, throat_ao how much of the AO the eye sockets and the throat under the jaw lose (no eye bags or dewlap)
#   mouth_corner      gum pink of the gape's corner walls; mouth_deep the maroon fold on the slot's end walls
#                     (#2c0d10); mouth_ao how much AO the slot walls, teeth, gums and tongue lose
#   ear_tuft          colour of the painted hair tufts in the ear hollows
#   ruff_under        tabbies: how far the down-facing rims of the cheek-ruff locks turn cream (0.75)
#   gape, throat, fold_dark   the open mouth (cats3, art 03): the palate and floor (#7a2a30) going dark red toward
#                     the throat (#3c1216), the cheek walls behind the commissure (#4a1a1e): dark red, never black
#   lip_in            the inner lip, 2-4 mm inside the lips' edge (#5a2a28): dark maroon skin, not the outer lip colour
#   head_base, head_lift, head_stripe   tabbies: a lighter head fur between the bold markings, mixed in by
#                     head_lift, and the markings darkened to head_stripe x the stripe colour
#   bib_w, inner_legs tabbies: width of the cream bib (0.85) and strength of the cream inner legs (0.85)
#   white_edge        tuxedo: the smoothstep of the white's edge (0.35, 0.65); white_break its brush strokes
HERO_COATS = {
    # a deeper, redder ginger than the classic coat (art 03, 08, 12: lit fur about #aa6636 under the warm key, the
    # cream about #d9ac83), brushed: dry-brush streaks and hair strokes along the fur flow, a small per-facet value
    # step (every triangle is its own plane) so the facets read inside the smooth light, the painted key on the
    # smooth normal, no plane-mean AO, softer AO round the eyes (no eye bags) and on the cream throat
    # cats4 (c4-4): stripes #6c3e1c -> #5c3317 (value contrast 0.46-0.50 against the art's 0.52-0.57), the head 30%
    # toward grey (rendered head S 0.713 against art 03's 0.622), broken leg and tail rings
    "mango": dict(base="#a6743e", back="#8c5c32", stripe="#5c3317", cream="#d6ba93", belly_tint="#cdb28b",
                  head_base="#b4804a", head_lift=0.62, head_stripe=0.64, head_desat=0.30, ring_break=1.0, bib_w=0.75, belly=0.8, inner_legs=0.45,
                  stripe_w=0.52, edge=(0.34, 0.66), stripe_break=0.18, plane_light=(0.07, 0.035), ao_k=0.62, ao_plane=0.0,
                  jit=0.045, jit_q=0, jit_tri=0.0, jit_temp=0.010, mottle=0.03, strokes=0.09, dry=0.10,
                  hair=(0.12, 430.0, 5.0), grain=0.03, eye_ao=0.75, throat_ao=0.85, mouth_corner="#b65a5e",
                  mouth_ao=0.88, ear_tuft="#ecd8bc",
                  # v2fixd (C2R2-01): fur-tip band edges, broken torso bands, softer edges, fur locks at phone scale
                  stripe_flame=(0.0065, 85.0, 4.0), band_break=(0.5, 11.0), locks=(0.12, 80.0, 3.2)),
    # cool charcoal instead of warm brown-black (art 08: a grey-black coat with brushwork and a cool sheen)
    "cash": dict(base="#24272d", back="#1b1d22", sheen="#5b5e66", white="#ece9e2", white_break=0.06, white_edge=(0.26, 0.74), bib_front=True,
                 plane_light=(0.06, 0.03), ao_k=0.6,
                 ao_plane=0.0, jit=0.045, jit_q=0, jit_tri=0.0, jit_temp=0.01, mottle=0.08, strokes=0.11, dry=0.10,
                 hair=(0.10, 430.0, 5.0), grain=0.035, eye_ao=0.75, throat_ao=0.85, mouth_corner="#ad5358",
                 mouth_ao=0.88, ear_tuft="#cfcdc8", lid_sheen=("#6c707a", 0.70),
                 # v2fixd (C2R2-01): fur locks on the black and fur-tip edges on the white, at phone scale
                 locks=(0.2, 80.0, 3.2), white_flame=(0.22, 85.0, 4.0)),
    # cats4 (c4-4, art 07): the sleeper's stripes soft and broken, 70% strength
    # v2fixd: fur-tip bar edges, broken bars and fur locks (the review read "a faceted striped loaf")
    "sleeper": dict(stripe_k=0.58, stripe_break=0.16, edge=(0.16, 0.84), ring_break=0.7,
                    stripe_flame=(0.006, 80.0, 4.0), band_break=(0.55, 10.0), locks=(0.11, 75.0, 3.2)),
}

# Every other coat painted on a hero mesh (cat_base.glb: the sleeper and the spectators): the hero treatment
# without per-coat colour changes (soft painted key, no plane AO, gentle per-facet jitter, hair strokes, no eye
# bags, pink gape walls; the ear tufts need ear_tuft and stay off). No centroid snap (snap=0): on the designed
# planes a triangle spans several centimetres, and snapping the white or cream edge to its centroid cut black
# triangular notches into Cash's bib
# cats4 (c4-1): lighter slot walls (gape #7a2a30, inner lip #5a2a28, cheek walls #4a1a1e, AO kept 0.75 before), so an
# ajar jaw shows a lip line, not a black bar, and a gape reads pink (art 03); see also Regions.flews and the end walls
HERO_DEFAULT = dict(tail_r=0.115, ruff_under=0.75, gape="#9a4349", lip_in="#7a3836", fold_dark="#5c2428", snap=0.0, plane_light=(0.07, 0.035), ao_plane=0.0, jit=0.03, jit_q=0, jit_tri=0.0, jit_temp=0.01,
                    hair=(0.09, 430.0, 5.0), grain=0.03, eye_ao=0.75, throat_ao=0.85, mouth_corner="#ad5358",
                    mouth_ao=0.88)

# soft painted key in model space (top-front): plane lift, sheen
KEY = np.array([0.0, 0.82, 0.57]) / np.linalg.norm([0.0, 0.82, 0.57])

EYE_TINTS = {"mango": "#c8d43a", "cash": "#f2c21a", "sleeper": "#b8b040", "brownTabby": "#d2a826",
             "black": "#62c048", "calico": "#d6b62a", "grey": "#e0c02a"}
# the eye material's emissive as a share of the iris tint (0.28 unless listed): V2 lifts Cash's yellow iris so it
# reads against his black fur at phone size (ART.md); the runtime adds a painted catchlight (src/render/cat/eyes.ts)
EYE_GLOW = {"cash": 0.50, "mango": 0.34}   # cats4: brighter irises (0.42 / 0.28 before)


# forehead frame for the bold M: origin on the forehead plane above the nose bridge, v runs up and
# back over the crown (brow line v ~ -0.012, crown between the ears v ~ 0.045)
_FH_O = np.array([0.0, 0.372, 0.276])
_FH_UP = np.array([0.0, 0.8, -0.6])
_FH_N = np.array([0.0, 0.6, 0.8])
# five fanning bands (u = |x| is mirrored, so the centre band is one stroke): polyline in (u, v), half width
_M_STROKES = ((((0.0000, 0.0000), (0.0000, 0.0470)), 0.0034),
              (((0.0060, -0.0110), (0.0105, 0.0160), (0.0155, 0.0430)), 0.0028),
              (((0.0215, -0.0125), (0.0290, 0.0150), (0.0395, 0.0320)), 0.0034))
# cheek bars, drawn in the side (y, z) projection on the cheeks: polyline in (y, z), half width
_CHEEK_BARS = ((((0.3470, 0.2660), (0.3405, 0.2430), (0.3335, 0.2230)), 0.0031),
               (((0.3290, 0.2610), (0.3240, 0.2420), (0.3185, 0.2240)), 0.0028))


def _polyline_d(a, b, pts):
    """Distance from points (a, b) to a 2D polyline and the arc-length parameter (0..1)."""
    pts = np.asarray(pts, np.float64)
    seg = np.linalg.norm(np.diff(pts, axis=0), axis=1)
    tot, acc = float(seg.sum()), 0.0
    best = np.full(a.shape, 9.0)
    tb = np.zeros(a.shape)
    for (p0, p1), L in zip(zip(pts[:-1], pts[1:]), seg):
        e = p1 - p0
        t = np.clip(((a - p0[0]) * e[0] + (b - p0[1]) * e[1]) / float(e @ e), 0, 1)
        d = np.hypot(a - (p0[0] + t * e[0]), b - (p0[1] + t * e[1]))
        better = d < best
        best = np.where(better, d, best)
        tb = np.where(better, (acc + t * L) / tot, tb)
        acc += L
    return best, tb


def _strokes(a, b, strokes, taper0, taper1, soft):
    """0..1 coverage of painted strokes (polyline, half width) at points (a, b): each stroke narrows
    toward its start (taper0) and end (taper1); soft = half the edge transition (m)."""
    cov = np.zeros(a.shape)
    for pts, hw in strokes:
        d, t = _polyline_d(a, b, pts)
        w = hw * (1 - taper0 * sstep(0.35, 0.0, t)) * (1 - taper1 * sstep(0.7, 1.0, t))
        cov = np.maximum(cov, sstep(w + soft, w - soft, d))
    return cov


def _bold_face(R, P, seed):
    """Concept head markings (art/03, 05, 08) as 0..1: the forehead M as five broad bands (6-7 mm)
    fanning up from the brow over the crown, and two cheek bars a side from behind the outer eye
    corner back to the jowl. Distances are measured in the forehead plane / the cheek's side
    projection, so the strokes keep their width across the head's planes."""
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    ax = np.abs(x)
    v = (P - _FH_O) @ _FH_UP
    u = ax + 0.0008 * (fbm(P, 70.0, 2, seed + 7) - 0.5) * 2 + 0.0004 * np.sin(v * 420.0 + 0.8)
    facing = sstep(0.05, 0.35, R.N @ _FH_N)
    region = (sstep(-0.0175, -0.0125, v) * sstep(0.062, 0.045, v) * facing * (z > 0.2)
              * (1 - R.ear_any()) * sstep(0.0005, 0.0025, R.win))
    m_fore = _strokes(u, v, _M_STROKES, 0.45, 0.3, 0.0011) * region
    yy = y + 0.0007 * (fbm(P, 80.0, 2, seed + 8) - 0.5) * 2
    side = sstep(0.2, 0.45, np.abs(R.N[:, 0])) * sstep(0.040, 0.047, ax) * (z > 0.2)
    m_cheek = _strokes(yy, z, _CHEEK_BARS, 0.4, 0.45, 0.0009) * side * sstep(0.0005, 0.0025, R.win)
    return np.maximum(m_fore, m_cheek)


def _tabby_stripes(R, P, freq=1.0, width=0.5, seed=3, face="classic", seamless=False, tail_r=0.030, ring_break=0.0,
                   flame=None, band_break=None):
    """Stripe intensity (0..1) for a mackerel/bold tabby, from 3D position P (glTF).

    Torso, shoulders and haunches share one set of broad bands that wrap the barrel (curving back
    as they run down the flank); the lower legs get horizontal bands; the tail gets rings along
    its spline; the head gets the forehead 'M' and cheek bars. Every coordinate is continuous, so
    no segment seams (which read as scribbles at a distance). seamless=True also cross-fades the
    regions (torso / limbs / tail by distance to their bones, head by the head mask) instead of
    switching on the nearest bone's label; face="bold" draws the concept head (_bold_face).

    v2fixd (C2R2-01: "Mango's stripes are flat geometric bands that wrap the body"): flame=(metres, freq, stretch)
    pushes every band edge back and forth along the fur flow with streaks that change fast across the flow, so the
    edges become combs of fur tips pointing down the coat (art 02) at a size that survives phone framing (teeth about
    1/freq apart); band_break=(amount, freq) breaks the torso bands into dashes and blotches like a mackerel tabby's.
    """
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    ax = np.abs(x)
    J = R.J
    warp = (fbm(P, 13.0, 3, seed) - 0.5) * 0.030
    warp2 = (fbm(P, 38.0, 2, seed + 1) - 0.5) * 0.009
    if flame is not None:
        f_m, f_freq, f_str = flame
        # streaks along the flow (head to tail on the torso, down the legs, out along the tail), shifting each edge
        # along the flow by up to f_m: the torso bands and the leg rings take it through warp2, the tail rings below
        fl = f_m * np.tanh(2.0 * (stroke_noise(P, R.flow, f_freq, f_str, seed + 51) - 0.5) * 2)
        warp2 = warp2 + fl
    # torso bands
    phi = np.arctan2(ax, y - 0.205)                  # 0 at the spine top, ~pi/2 at the flank
    period = 0.066 / freq
    phase_t = (z - 0.023 * phi ** 1.6 + warp + warp2) / period
    band_t = 0.5 + 0.5 * np.cos(2 * math.pi * phase_t)
    bands = sstep(1 - width - 0.14, 1 - width + 0.14, band_t)
    if band_break is not None:
        bands = bands * (1 - band_break[0] * sstep(0.50, 0.30, fbm(P, band_break[1], 2, seed + 52)))
    torso = bands * (1 - sstep(1.95, 2.45, phi))
    dorsal = sstep(0.020, 0.007, ax + warp2) * sstep(0.22, 0.25, y) * sstep(-0.26, -0.2, z) * sstep(0.17, 0.12, z)
    torso = np.maximum(torso, dorsal * 0.8)
    # lower legs: horizontal bands, upper legs continue the torso bands
    lp = (y + 0.6 * warp + warp2) / (0.036 / freq)
    if ring_break > 0:
        # cats4 (c4-4): the leg bands lose their lathe-turned regularity: a slow phase wander round and along the leg
        # (up to a third of a period) and bands that thin out or break on part of the leg (art 02, 08)
        lp = lp + ring_break * 0.34 * (fbm(P, 11.0, 2, seed + 19) - 0.5) * 2
    legs = sstep(1 - width * 0.95 - 0.15, 1 - width * 0.95 + 0.15, 0.5 + 0.5 * np.cos(2 * math.pi * lp))
    if ring_break > 0:
        legs = legs * (1 - ring_break * 0.55 * sstep(0.52, 0.30, fbm(P, 16.0, 2, seed + 20)))
    labs = R.lab.astype(str)
    fore = np.char.startswith(labs, "fore")
    hind = np.char.startswith(labs, "hind")
    up_w = np.where(fore, sstep(0.122, 0.17, y), sstep(0.105, 0.15, y))
    leg = legs * (1 - up_w) + bands * up_w
    # tail rings
    pts, rad = anatomy.tail_curve(J)
    dmin = np.full(len(P), 9.0)
    smin_ = np.zeros(len(P))
    acc = 0.0
    for i in range(len(pts) - 1):
        d, t = _seg_dist(P, pts[i], pts[i + 1])
        L_ = np.linalg.norm(pts[i + 1] - pts[i])
        better = d < dmin
        dmin = np.where(better, d, dmin)
        smin_ = np.where(better, acc + t * L_, smin_)
        acc += L_
    tw = 0.006 * (fbm(P, 30, 2, seed + 9) - 0.5)
    if ring_break > 0:   # cats4 (c4-4): the tail rings wander and break round the tube (art 02, 08)
        tw = tw + ring_break * 0.016 * (fbm(P, 9.0, 2, seed + 21) - 0.5) * 2
    if flame is not None:
        tw = tw - fl
    ring = 0.5 + 0.5 * np.cos(2 * math.pi * (smin_ + tw) / (0.045 / freq))
    if ring_break > 0:
        ring = ring * (1 - ring_break * 0.45 * sstep(0.50, 0.28, fbm(P, 13.0, 2, seed + 22)))
    tail = sstep(1 - width - 0.08, 1 - width + 0.08, ring) * (dmin < tail_r)
    # neck necklace rings (faint)
    neck_phase = (y * 0.6 - z * 0.8) / 0.028
    neck = sstep(0.6, 0.85, 0.5 + 0.5 * np.cos(2 * math.pi * neck_phase)) * 0.6
    neck_zone = sstep(0.15, 0.2, z) * (1 - R.head) * (y > 0.21)
    if seamless:
        # cross-fade by distance to each region's bones (12 mm), not by the nearest bone's label
        up_w = np.where(z > 0, sstep(0.122, 0.17, y), sstep(0.105, 0.15, y))
        leg = legs * (1 - up_w) + bands * up_w
        tail = sstep(1 - width - 0.08, 1 - width + 0.08, ring) * sstep(tail_r + 0.004, tail_r - 0.004, dmin)
        labels = np.array(R.labels)
        kinds = (np.char.startswith(labels, "fore") | np.char.startswith(labels, "hind"), labels == "tail", labels == "torso")
        dk = np.stack([R.D[:, k].min(1) for k in kinds], 1)
        wk = sstep(0.012, 0.0, dk - dk.min(1, keepdims=True))
        wk /= wk.sum(1, keepdims=True)
        out = wk[:, 0] * leg + wk[:, 1] * tail + wk[:, 2] * torso
        out = np.maximum(out * (1 - neck_zone), neck * neck_zone)
        headm = _bold_face(R, P, seed) if face == "bold" else _classic_face(R, P, seed)
        return np.clip(out * (1 - R.head) + headm * R.head, 0, 1)
    head = _classic_face(R, P, seed)
    is_limb = fore | hind
    is_tail = R.lab == "tail"
    is_torso = (R.lab == "torso") & ~(R.head > 0.5)
    out = np.where(is_limb, leg, 0.0)
    out = np.where(is_tail, np.maximum(tail, out), out)
    out = np.where(is_torso, torso, out)
    out = np.maximum(out * (1 - neck_zone), neck * neck_zone)
    out = np.where(R.head > 0.5, head, out * (1 - R.head))
    return np.clip(out, 0, 1)


def _classic_face(R, P, seed):
    """The original head markings: a thin forehead M (two strokes a side) and banded cheek bars."""
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    ax = np.abs(x)
    fh = (y > 0.352) & (z > 0.19)
    wig = 0.0015 * np.sin((y - 0.35) * 260 + 0.6) + 0.0010 * (fbm(P, 90.0, 2, seed + 7) - 0.5)
    q = np.stack([ax + wig, y, z], 1)
    m_d = np.full(len(P), 9.0)
    for a, b in (((0.0225, 0.3600, 0.2840), (0.0215, 0.3840, 0.2630)),     # outer strokes (upright)
                 ((0.0075, 0.3600, 0.2950), (0.0125, 0.3830, 0.2700))):    # inner strokes (the V of the M)
        dd, _ = _seg_dist(q * np.array([1.0, 1.0, 0.35]), np.array(a) * np.array([1.0, 1.0, 0.35]), np.array(b) * np.array([1.0, 1.0, 0.35]))
        m_d = np.minimum(m_d, dd)
    m_fore = sstep(0.0022, 0.0012, m_d) * fh
    cheek_phase = (y - 0.326 + 0.32 * (z - 0.262)) / 0.0105
    bars = 0.5 + 0.5 * np.cos(2 * math.pi * cheek_phase)
    m_cheek = sstep(0.55, 0.78, bars) * sstep(0.03, 0.045, ax) * sstep(0.30, 0.312, y) * sstep(0.35, 0.338, y) * (z > 0.2)
    return np.maximum(m_fore, m_cheek)


def paint(R, coat_name, aux, ao, P_snap=None, ao_plane=None, hero=False):
    """Return linear RGB (M,3). ao_plane: each texel's plane-mean AO (coatpaint), for cfg["ao_plane"].
    hero: apply HERO_COATS (the dense hero meshes with runtime facet shading)."""
    cfg = dict(COATS[coat_name], **(dict(HERO_DEFAULT, **HERO_COATS.get(coat_name, {})) if hero else {}))
    P, N = R.P, R.N
    M = len(P)
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    seed = sum(ord(ch) * (i + 1) for i, ch in enumerate(coat_name)) % 997
    C = R.C if P_snap is None else P_snap
    snap = cfg.get("snap", 0.55)
    bold = cfg.get("face") == "bold"
    kind = cfg["kind"]
    pale = np.zeros(M)
    pid = np.round(aux[:, 0] * 10).astype(int)
    lidm = pid == 1
    base = hex_lin(cfg["base"])
    col = np.tile(base, (M, 1))
    # countershading: darker along the back, lighter underneath
    top = sstep(0.0, 0.85, N[:, 1]) * sstep(0.17, 0.26, y) * (1 - R.head)
    if "back" in cfg:
        col = mix(col, np.tile(hex_lin(cfg["back"]), (M, 1)), top * 0.75)
    if kind == "tabby":
        sargs = (cfg.get("stripe_freq", 1.0), cfg["stripe_w"], seed, cfg.get("face", "classic"), cfg.get("seamless", False),
                 cfg.get("tail_r", 0.030), cfg.get("ring_break", 0.0), cfg.get("stripe_flame"), cfg.get("band_break"))
        st = _tabby_stripes(R, P, *sargs)
        if snap > 0:
            st_c = _tabby_stripes(R, C, *sargs)
            st = st * (1 - snap * 0.55) + st_c * snap * 0.55   # cleaner bands; facets still nudge the edge
        if cfg.get("stripe_break", 0.0) > 0:   # hero: the bars' edges break into brush strokes along the fur flow
            brk = (stroke_noise(P, R.flow, 210.0, 6.0, seed + 17) - 0.5) * 2
            st = st + cfg["stripe_break"] * brk * sstep(0.08, 0.35, st) * sstep(0.92, 0.65, st)
        st = sstep(*cfg.get("edge", (0.25, 0.75)), st)
        stripe = np.tile(hex_lin(cfg["stripe"]), (M, 1))
        if "head_base" in cfg:
            # hero (art 03): the head fur between the bold markings is a lighter ginger that catches the key, and the
            # markings themselves are darker, so the forehead M and the cheek bars keep their contrast in shade
            col = mix(col, np.tile(hex_lin(cfg["head_base"]), (M, 1)), R.head * cfg.get("head_lift", 0.5))
            stripe = stripe * (1 - (1 - cfg.get("head_stripe", 1.0)) * R.head)[:, None]
        cream = hex_lin(cfg["cream"])
        muzzle = R.muzzle_bold if bold else R.muzzle
        bib_w = cfg.get("bib_w", 0.85)
        light = np.maximum.reduce([muzzle() * cfg.get("muzzle", 1.0), R.bib(width=bib_w) * cfg.get("bib", 1.0),
                                   R.belly() * cfg.get("belly", 1.0), R.inner_legs() * cfg.get("inner_legs", 0.85),
                                   np.clip(R.paws(*cfg["paw_h"]), 0, 1)])
        if snap > 0:
            lightC = np.maximum.reduce([muzzle(C) * cfg.get("muzzle", 1.0), R.bib(C, width=bib_w) * cfg.get("bib", 1.0)])
            light = np.clip(light * (1 - snap * 0.5) + lightC * snap * 0.5, 0, 1)
        if bold:
            light = sstep(0.3, 0.7, light)     # crisp cream edges (the concept's muzzle and bib are clean shapes)
        col = mix(col, stripe, st * (1 - light) * cfg.get("stripe_k", 0.92))
        col = mix(col, np.tile(cream, (M, 1)), light)
        pale = light
        # lighter fur around the eyes / under the eye (classic tabby "spectacles")
        spect = np.zeros(M)
        for side in ("L", "R"):
            e = R.L["eye_c_" + side]
            spect = np.maximum(spect, sstep(1.25, 0.9, R.ellipsoid(e + np.array([0, -0.008, 0.004]), (0.024, 0.012, 0.02))))
        col = mix(col, np.tile(cream, (M, 1)), spect * 0.45 * (R.win > 0.001) * ((1 - st) if bold else 1.0))
        if cfg.get("ruff_under", 0.0) > 0:
            # hero: cream under the cheek-ruff locks. The low combat lens looks up into them, where the key light
            # never reaches: in ginger fur their down-facing rims read as dark notches behind the eye
            ru = np.zeros(M)
            for sx in (1.0, -1.0):
                ru = np.maximum(ru, sstep(1.0, 0.75, R.ellipsoid((sx * 0.070, 0.292, 0.212), (0.024, 0.040, 0.030))))
            ru = ru * sstep(-0.15, -0.50, N[:, 1]) * (pid == 0)
            col = mix(col, np.tile(cream, (M, 1)), ru * cfg["ruff_under"])
    elif kind == "tuxedo":
        white = hex_lin(cfg["white"])
        mz = R.muzzle(width=1.18)
        # white blaze up the sides of the nose (inverted V), lower cheeks white
        # V3: the white of the lower cheeks stops above the jaw line (the chin shadow below it stays black)
        lower_cheek = sstep(0.307, 0.296, y) * sstep(0.272, 0.281, y) * sstep(0.058, 0.04, R.ax) * R.head * (z > 0.225)
        bibf = (lambda Q=None: R.bib_front(Q)) if cfg.get("bib_front") else (lambda Q=None: R.bib(Q, width=1.2))
        w = np.maximum.reduce([mz, lower_cheek, R.blaze(), bibf(), R.belly_strip(),
                               np.clip(R.paws(*cfg["paw_h"], soft=0.006), 0, 1)])
        wC = np.maximum.reduce([R.muzzle(C, width=1.18), bibf(C)])
        w = np.clip(w * (1 - snap * 0.6) + wC * snap * 0.6, 0, 1)
        if cfg.get("white_break", 0.0) > 0:   # hero: soft fur edges on the white (strokes along the fur flow)
            brk = (stroke_noise(P, R.flow, 210.0, 6.0, seed + 17) - 0.5) * 2
            w = w + cfg["white_break"] * brk * sstep(0.10, 0.4, w) * sstep(0.9, 0.6, w)
        if "white_flame" in cfg:   # v2fixd: the white's edge breaks into fur tips along the flow at phone scale
            wf_amp, wf_freq, wf_str = cfg["white_flame"]
            wfl = np.tanh(2.0 * (stroke_noise(P, R.flow, wf_freq, wf_str, seed + 54) - 0.5) * 2)
            w = w + wf_amp * wfl * sstep(0.02, 0.35, w) * sstep(0.98, 0.65, w)
        w = sstep(*cfg.get("white_edge", (0.35, 0.65)), w)
        pale = w
        # sheen on the black: warm brown lift on the up / key facing planes only
        sheen = sstep(0.2, 0.9, fbm(P, 9.0, 3, seed + 4)) * 0.5 * sstep(0.15, 0.75, N @ KEY)
        col = mix(col, np.tile(hex_lin(cfg["sheen"]), (M, 1)), sheen * (1 - w))
        col = mix(col, np.tile(white, (M, 1)), w)
        # the white gets a faint grey shading in the creases
        col = col * (1 - 0.08 * w * (1 - fbm(P, 40.0, 2, seed + 2)))[:, None]
    elif kind == "calico":
        orange, black = hex_lin(cfg["orange"]), hex_lin(cfg["black"])
        # big bold patches (art 08): low-frequency noise, biased to the back, head and tail
        n1 = fbm(P * np.array([1.0, 1.0, 0.7]), 4.6, 4, seed + 1)
        n2 = fbm(P * np.array([1.0, 1.0, 0.7]) + 3.1, 4.2, 4, seed + 2)
        c1 = fbm(C * np.array([1.0, 1.0, 0.7]), 4.6, 4, seed + 1)
        c2 = fbm(C * np.array([1.0, 1.0, 0.7]) + 3.1, 4.2, 4, seed + 2)
        n1 = n1 * (1 - snap) + c1 * snap
        n2 = n2 * (1 - snap) + c2 * snap
        whiteish = np.maximum.reduce([R.muzzle(width=1.25), R.bib(width=1.3), R.belly(), np.clip(R.paws(0.05, 0.045), 0, 1)])
        topside = sstep(-0.2, 0.5, N[:, 1]) * 0.6 + 0.4
        patchy = (1 - whiteish) * topside
        # one side of the face orange, the other black (classic split calico mask)
        face_bias = R.head * np.where(x > 0, 0.12, -0.12)
        o = sstep(0.47, 0.52, n1 + face_bias) * patchy
        b = sstep(0.50, 0.55, n2 - face_bias) * patchy * (1 - o * 0.85)
        col = mix(col, np.tile(orange, (M, 1)), o)
        col = mix(col, np.tile(black, (M, 1)), b)
        pale = whiteish * (1 - o) * (1 - b)
    elif kind == "solid":
        if "sheen" in cfg:
            sheen = sstep(0.25, 0.95, fbm(P, 8.0, 3, seed + 4)) * 0.45 * sstep(0.1, 0.75, N @ KEY)
            col = mix(col, np.tile(hex_lin(cfg["sheen"]), (M, 1)), sheen)
        if "muzzle_light" in cfg:
            col = mix(col, np.tile(hex_lin(cfg["muzzle_light"]), (M, 1)), np.maximum(R.muzzle(width=1.1), R.bib(width=0.9) * 0.6) * 0.8)

    # ----------------------------------------------------------- fur texture layers
    warm_cool = fbm(P, 7.0, 3, seed + 11) - 0.5
    mottle = (fbm(P, 26.0, 3, seed + 12) - 0.5) * 2
    strokes = (stroke_noise(P, R.flow, 160.0, 5.0, seed + 13) - 0.5) * 2
    # dry brush: long streaks along the fur flow (75 / m, stretched 7x), hard-edged like a loaded brush
    db = stroke_noise(P, R.flow, 75.0, 7.0, seed + 14)
    dry = (sstep(0.40, 0.62, db) - 0.5) * 2
    lum = 1 + cfg["mottle"] * mottle + cfg["strokes"] * strokes + cfg.get("dry", 0.14) * dry * (1 - 0.5 * lidm)
    if "hair" in cfg:   # fine painted hair strokes along the fur flow (hero coats)
        h_amp, h_freq, h_str = cfg["hair"]
        hair = (stroke_noise(P, R.flow, h_freq, h_str, seed + 15) - 0.5) * 2
        lum = lum + h_amp * np.tanh(2.2 * hair)
    if "locks" in cfg:   # v2fixd: fur clumps along the flow (about 1/freq across, stretch x longer), read at phone size
        l_amp, l_freq, l_str = cfg["locks"]
        lk = np.tanh(1.8 * (stroke_noise(P, R.flow, l_freq, l_str, seed + 53) - 0.5) * 2)
        lum = lum + l_amp * lk * (1 - 0.6 * R.head) * (1 - lidm)
    if cfg.get("grain", 0.0) > 0:
        lum = lum + cfg["grain"] * (vnoise(P, 620.0, seed + 16) - 0.5) * 2
    col = col * lum[:, None]
    # painted plane light: each plane lifted / dropped by how much it faces a soft top-front key (+-9%)
    kd = np.clip(N @ KEY, -1, 1)
    pl_up, pl_dn = cfg.get("plane_light", (0.09, 0.04))
    col = col * (1 + pl_up * np.maximum(kd, 0) - pl_dn * np.maximum(-kd, 0))[:, None]
    col = col * (1 + warm_cool[:, None] * np.array(cfg.get("wc", (0.10, 0.02, -0.08))))
    # per-facet value/temperature jitter (painterly planes): per cluster, plus a little per triangle
    CC = getattr(R, "CC", C)
    jit = (hash_point(CC, seed + 21) - 0.5) * 2
    q = cfg.get("jit_q", 0)
    if q:   # a few value steps, not a continuum: neighbouring planes differ by a clear, calm amount
        jit = np.round((jit + 1) / 2 * (q - 1)) / (q - 1) * 2 - 1
    jt = (hash_point(CC, seed + 22) - 0.5) * 2
    jtri = (hash_point(C, seed + 23) - 0.5) * 2
    col = col * (1 + cfg.get("jit", 0.055) * jit + cfg.get("jit_tri", 0.015) * jtri)[:, None]
    jtt = cfg.get("jit_temp", 0.025)
    col = col * (1 + jt[:, None] * np.array([jtt, 0.0, -jtt]))

    # ----------------------------------------------------------- facial details
    inner = R.inner_ear()
    ear_pink = hex_lin(cfg["ear"])
    ear_detail = 1 + 0.18 * (stroke_noise(P, np.tile(np.array([0, 1.0, 0]), (M, 1)), 260.0, 6.0, seed + 31) - 0.5)
    col = mix(col, ear_pink[None, :] * ear_detail[:, None], inner * 0.92)
    if "ear_tuft" in cfg:   # hero: light hair tufts rising from the base of the ear hollow (art 03, 08)
        tuft = np.zeros(M)
        for side, sgn in (("L", 1.0), ("R", -1.0)):
            u, v, w = R.ear_coords(side, P)
            up = np.tile(R.L["ear_up_" + side], (M, 1))
            hairs = sstep(0.42, 0.72, stroke_noise(P, up, 320.0, 9.0, seed + 41 + (side == "R")))
            tuft = np.maximum(tuft, hairs * (1 - sstep(0.010, 0.026, u)) * (sgn * x > 0))
        col = mix(col, np.tile(hex_lin(cfg["ear_tuft"]), (M, 1)), tuft * inner * 0.85)
    nose = R.nose()
    col = mix(col, np.tile(hex_lin(cfg["nose"]), (M, 1)), nose)
    col = mix(col, np.tile(hex_lin(cfg["nose_line"]), (M, 1)), R.nose_outline() * 0.85)
    # cats4 (c4-1): the hero lip margin is 0.7-1.8 mm of fur (2.8 mm before), so the closed or ajar mouth reads as a line
    col = mix(col, np.tile(hex_lin(cfg["lip"]), (M, 1)), R.lips(*(((0.0018, 0.0007),) if "mouth_corner" in cfg else ())) * 0.95)
    rim = (R.eye_rim_full() if bold else R.eye_rim()) * (1 - lidm)
    col = mix(col, np.tile(hex_lin(cfg["rim"]), (M, 1)), rim * 0.95)
    col = mix(col, np.tile(hex_lin(cfg.get("pad", cfg["nose"])), (M, 1)), R.pads() * 0.92)
    # mouth interior (slot walls): palate pink-red, darker toward the throat
    mi = R.mouth_inside()
    depth = sstep(0.065, 0.02, R.sb)
    sbf = 0.0686 - 0.035 * np.clip(R.ax / 0.0245, 0, 1.2) ** 2
    if "mouth_corner" in cfg and R.lip_in is not None:
        # cats3 (art 03): the slot leaves through the sides of the muzzle in front of the commissure, so the open
        # jaw shows the inside of the lips from the side. Measured from the lips' outer edge (R.lip_in): the dark
        # lip margin (2-3 mm), gum pink for about a centimetre, then the palate and the floor going maroon toward
        # the throat. The cavity's side walls behind the commissure (and the commissure's own ramp) are the inner
        # cheek deep in the gape: dark maroon, warming only along the lips, no bands
        li = R.lip_in
        # art 03: a dark maroon gape that goes almost black toward the throat behind the tongue (cats4: from 6.4 cm in
        # front of the hinge back to 2.6, 7.2 to 3.4 before, so the corners of an ajar mouth look into red, not black)
        depth = sstep(0.064, 0.026, R.sb)
        deep = mix(np.tile(hex_lin(cfg.get("gape", "#8a3a3a")), (M, 1)), np.tile(hex_lin(cfg.get("throat", "#3c1216")), (M, 1)), depth)
        gum = mix(deep, np.tile(hex_lin(cfg["mouth_corner"]), (M, 1)), sstep(0.0130, 0.0055, li) * (1 - 0.55 * depth) * 0.92)
        end_wall = sstep(R.slot_w - 0.0045, R.slot_w - 0.0015, R.ax)
        h = np.abs(R.sa) / (R.L["slot_t"] / 2)
        # cats4 (c4-1): mostly gum pink, a darker fold only along the middle (it was fold_dark all over: the broad
        # maroon side panels of Cash's CHEWED OUT gape)
        wall = mix(np.tile(hex_lin(cfg.get("fold_dark", "#4a1a1e")), (M, 1)), mix(gum, np.tile(hex_lin(cfg["mouth_corner"]), (M, 1)), 0.6),
                   0.35 + 0.55 * sstep(0.10, 0.70, h))
        gum = mix(gum, wall, end_wall)
        # the inner lip: 2-4 mm of dark maroon skin (art 03), not the outer lip's near-black, which made the
        # chewing mouth's few-degree gap a black bar the length of the muzzle
        # cats4: 1-2.6 mm (it was 1.8-4.2 mm, the thick maroon band round Cash's gape)
        gum = mix(gum, np.tile(hex_lin(cfg.get("lip_in", cfg["lip"])), (M, 1)), sstep(0.0026, 0.0010, li))
    elif "mouth_corner" in cfg:
        # the gape's corner walls are gum pink (art 03): only the throat behind the tongue goes dark, and the lip
        # band is the front 4 mm, so the walls the open jaw stretches at the corners read pink, not black
        corner = sstep(0.010, 0.020, R.ax)
        gum = mix(np.tile(hex_lin(cfg.get("gape", "#8a3a3a")), (M, 1)), np.tile(hex_lin("#2a0e10"), (M, 1)), depth * (1 - corner))
        gum = mix(gum, np.tile(hex_lin(cfg["mouth_corner"]), (M, 1)), corner * (1 - 0.5 * depth))
        # the lip band stops short of the slot's end walls: sbf curves back to the corners, so the band used to
        # cover the end walls, and the open jaw stretched them into dark striped panels at the corners of the gape
        end_wall = sstep(R.L["slot_w"] - 0.0045, R.L["slot_w"] - 0.0015, R.ax)
        # the open jaw stretches each end wall (3 mm tall at rest) into a panel facing the camera in profile: gum pink
        # along the two lips (|sa| near slot_t / 2) and toward the lip line, a maroon fold between (art 03); all gum
        # pink it read as a bright red panel. It still reads as a maroon panel in profile (README, known gaps)
        lit = np.maximum(sstep(0.7, 0.98, np.abs(R.sa) / (R.L["slot_t"] / 2)), 0.1 * sstep(sbf - 0.018, sbf - 0.005, R.sb))
        if cfg.get("commissure", True):
            # the commissure (art 03): the end walls are the cheek skin the gape stretches at the corners of the mouth.
            # They wear the fur round them along both lips and fall into a deep fold down their middle (a shadowed
            # crease, not a plate), with the dark lip margin at the lips: one flat maroon read as a panel in the growl
            # profile, and the fur all the way across read as a pale box wall on Cash's white muzzle
            h = np.abs(R.sa) / (R.L["slot_t"] / 2)
            crease = 0.82 * (1 - sstep(0.12, 0.80, h))
            wall = mix(col * (1 - 0.25 * (1 - sstep(0.5, 0.95, h)))[:, None], np.tile(hex_lin(cfg.get("fold_dark", "#2e1416")), (M, 1)), crease)
            wall = mix(wall, np.tile(hex_lin(cfg["lip"]), (M, 1)), sstep(0.80, 0.98, h) * 0.85)
        else:
            wall = mix(np.tile(hex_lin(cfg.get("mouth_deep", "#2c0d10")), (M, 1)), np.tile(hex_lin(cfg["mouth_corner"]), (M, 1)), lit)
        gum = mix(gum, wall, end_wall)
        gum = mix(gum, np.tile(hex_lin(cfg["lip"]), (M, 1)), sstep(sbf - 0.006, sbf - 0.002, R.sb) * (1 - end_wall))
    else:
        end_wall = 0.0
        gum = mix(np.tile(hex_lin("#8a3a3a"), (M, 1)), np.tile(hex_lin("#2a0e10"), (M, 1)), depth)
        # the first few mm behind the lip line are lip-dark, so the closed mouth reads as a line
        gum = mix(gum, np.tile(hex_lin(cfg["lip"]), (M, 1)), sstep(sbf - 0.012, sbf - 0.004, R.sb))
    # palate ridges on the roof only (on the end walls they striped the gape's side panels)
    ridges = 1 + 0.18 * np.cos(R.sb / 0.0042 * 2 * math.pi) * (R.sa > 0) * (1 - end_wall)
    col = mix(col, gum * ridges[:, None], mi)
    if "mouth_corner" in cfg:
        # cats4 (c4-1): the walls of the cut under the flews are what an ajar jaw shows from the side (the upper lip's
        # inner skin and the top of the lower lip): lit pink lip skin, a little darker toward the outside, instead of
        # the lip margin's near-black (with full AO it was the black bar along Mango's mouth at 4.3-5 s)
        fl = R.flews()
        fcol = mix(np.tile(hex_lin(cfg["mouth_corner"]), (M, 1)), np.tile(hex_lin(cfg.get("lip_in", cfg["lip"])), (M, 1)),
                   0.5 * sstep(0.0040, 0.0085, R.sdrop))
        col = mix(col, fcol, fl)

    # ----------------------------------------------------------- parts (lids / teeth / tongue)
    if np.any(lidm):
        # lids wear the surrounding fur (painted at a point pushed out to the brow, see build.paint_atlas);
        # only the last ~1.5 mm before the edge is the dark lid margin
        edge = aux[lidm, 1]  # 0 top .. 1 edge
        lc = col[lidm]
        if cfg.get("lid_sheen"):
            # V3 (PROMPTS.md: Cash's "lid contrast"): a cool sheen band along the lid's roll, just above the dark margin,
            # so the heavy lid reads as its own form over the iris instead of melting into the black head
            sh, amt = cfg["lid_sheen"]
            band = sstep(0.52, 0.76, edge) * (1.0 - sstep(0.84, 0.90, edge))
            lc = mix(lc, np.tile(hex_lin(sh), (lidm.sum(), 1)), amt * band)
        lc = mix(lc, np.tile(hex_lin(cfg["rim"]), (lidm.sum(), 1)), sstep(*((0.86, 0.93) if bold else (0.915, 0.955)), edge))
        col[lidm] = lc
    tooth = pid == 2
    if np.any(tooth):
        tip = aux[tooth, 1]
        col[tooth] = mix(np.tile(hex_lin("#e9e2cf"), (tooth.sum(), 1)), np.tile(hex_lin("#fbf8ef"), (tooth.sum(), 1)), tip)
    gumm = pid == 3
    if np.any(gumm):
        col[gumm] = hex_lin("#7a2c30")
    tongue = pid == 4
    if np.any(tongue):
        fu, fv = aux[tongue, 1], aux[tongue, 2]
        tcol = mix(np.tile(hex_lin("#b2545c"), (tongue.sum(), 1)), np.tile(hex_lin("#de8a8e"), (tongue.sum(), 1)), sstep(0.0, 0.8, fu))
        groove = np.exp(-((fv - 0.5) / 0.08) ** 2)
        tcol = tcol * (1 - 0.25 * groove)[:, None]
        col[tongue] = tcol

    if cfg.get("head_desat", 0.0) > 0:
        # cats4 (c4-4): the head fur and its markings toward grey (luma kept), not the nose, ears or mouth
        keep = np.maximum.reduce([R.nose(), inner, mi, R.flews(), R.pads()])
        lum_ = (col @ np.array([0.2126, 0.7152, 0.0722]))[:, None]
        col = mix(col, np.repeat(lum_, 3, 1), (R.head * (1 - keep) * (pid == 0) * cfg["head_desat"]))
    # ----------------------------------------------------------- baked AO
    a = np.clip(ao, 0, 1)
    if ao_plane is not None and cfg.get("ao_plane", 0.0) > 0:
        a = a * (1 - cfg["ao_plane"]) + np.clip(ao_plane, 0, 1) * cfg["ao_plane"]   # planes read as planes
    body_part = pid == 0
    throat = sstep(1.0, 0.6, R.ellipsoid((0.0, 0.262, 0.212), (0.045, 0.034, 0.045)))
    soft = np.clip(np.maximum(pale, throat), 0, 1)
    strength = np.where(body_part, cfg.get("ao_k", 0.72) - 0.27 * soft, 0.45)
    if "mouth_ao" in cfg:   # hero: the gape reads pink and lit (art 03), not a black box: little AO on the slot walls,
        # the teeth, the gums and the tongue (the painted depth still darkens the throat)
        strength = strength * (1 - cfg["mouth_ao"] * np.where(body_part, np.maximum(mi, R.flews()), np.isin(pid, (2, 3, 4)) * 0.7))
    if "eye_ao" in cfg:   # hero coats: the eye sockets and the throat under the jaw keep little AO (eye bags, grey dewlap)
        eyes = np.zeros(M)
        for side in ("L", "R"):
            eyes = np.maximum(eyes, sstep(1.0, 0.55, R.ellipsoid(R.L["eye_c_" + side] + np.array([0, -0.004, 0]), (0.030, 0.026, 0.028))))
        under = sstep(1.0, 0.5, R.ellipsoid((0.0, 0.272, 0.228), (0.048, 0.03, 0.05)))
        strength = strength * (1 - cfg["eye_ao"] * eyes) * (1 - cfg.get("throat_ao", 0.0) * np.maximum(throat, under) * (pid == 0))
    occl = 1 - strength * (1 - a)
    tint = np.stack([occl ** 0.9, occl ** 1.0, occl ** 1.12], 1)  # warm shadows
    col = col * tint
    return np.clip(col, 0, 1)


def iris_texture(res=256):
    """Greyscale-structured iris (tinted by the material colour): slit pupil, limbal ring, streaks.

    cats4 (c4-2): the iris reads at phone size. It fills the whole visible window (to 72 degrees from the front pole,
    62 before: the window's corners showed the dark limbus, so a narrowed eye read as a short yellow slit), stays
    bright to its rim with a lighter outer ring against the dark fur (it darkened by up to 62% toward the limbus),
    keeps only a thin dark limbal line at the very edge, and the vertical slit pupil is fully black and a little
    wider (about 4 mm across at the centre, tapering to points)."""
    yy, xx = np.mgrid[0:res, 0:res]
    u = (xx + 0.5) / res
    v = (yy + 0.5) / res
    dx, dy = u - 0.5, v - 0.5
    r = np.sqrt(dx * dx + dy * dy)          # 0.5 == back pole; theta = r * pi * 2
    theta = r * 2 * 180.0                    # degrees from the front pole
    ang = np.arctan2(dy, dx)
    iris_edge = 72.0
    col = np.ones((res, res, 3))
    # radial streaks, a soft inner collarette and a lighter outer ring (the rim reads against black fur)
    P = np.stack([np.cos(ang) * 3, np.sin(ang) * 3, theta / 20.0], -1).reshape(-1, 3)
    streak = fbm(P * np.array([6.0, 6.0, 1.0]), 1.0, 3, 5).reshape(res, res)
    lum = 0.80 + 0.16 * (streak - 0.5) - 0.10 * sstep(6.0, 16.0, theta) * sstep(30.0, 20.0, theta)
    lum = lum + 0.12 * sstep(iris_edge - 30, iris_edge - 12, theta) * sstep(iris_edge - 1, iris_edge - 6, theta)
    col = col * lum[..., None]
    # a thin dark limbal line at the very edge, then the (hidden) sclera
    ring = sstep(iris_edge - 4, iris_edge, theta)
    col = col * (1 - 0.80 * ring)[..., None]
    # slit pupil (vertical): a lens shape in the projected disc, pointed top and bottom
    px = dx / 0.5 * 180 / iris_edge
    py = dy / 0.5 * 180 / iris_edge
    half = 0.10 * np.sqrt(np.clip(1.0 - (py / 0.80) ** 2, 0.0, 1.0)) + 1e-4
    pm = sstep(1.18, 0.82, np.abs(px) / half) * (np.abs(py) < 0.80)
    col = col * (1 - 1.0 * pm)[..., None]
    out = np.clip(col, 0, 1)
    return out


def to_srgb8(lin):
    return (lin_srgb(lin) * 255 + 0.5).astype(np.uint8)
