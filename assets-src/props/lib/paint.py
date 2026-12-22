"""Numpy texture-painting helpers for the hero-prop pipeline (no bpy needed).

Runs inside Blender's bundled Python (numpy 2.3 + OpenImageIO). All images are
float32 arrays shaped (H, W, C) with row 0 at the BOTTOM, matching Blender's
image pixel order and UV v=0. `save_*` flips rows when writing files.
"""
import math
import numpy as np

try:
    import OpenImageIO as oiio
except ImportError:  # pragma: no cover - only used outside Blender
    oiio = None


# ----------------------------------------------------------------------------- colour

def srgb_to_lin(c):
    c = np.asarray(c, np.float32)
    return np.where(c <= 0.04045, c / 12.92, ((np.maximum(c, 0) + 0.055) / 1.055) ** 2.4).astype(np.float32)


def lin_to_srgb(c):
    c = np.clip(np.asarray(c, np.float32), 0.0, 1.0)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1.0 / 2.4) - 0.055).astype(np.float32)


def hexrgb(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)], np.float32)


def lin(h):
    """'#rrggbb' (sRGB) -> linear RGB."""
    return srgb_to_lin(hexrgb(h))


# three.js ACESFilmicToneMapping (r188): out = clamp(Mout * RRT(Min * c * exposure / 0.6))
_M_IN = np.array([[0.59719, 0.35458, 0.04823],
                  [0.07600, 0.90834, 0.01566],
                  [0.02840, 0.13383, 0.83777]], np.float64)
_M_OUT = np.array([[1.60475, -0.53108, -0.07367],
                   [-0.10208, 1.10813, -0.00605],
                   [-0.00327, -0.07276, 1.07602]], np.float64)
_M_IN_INV = np.linalg.inv(_M_IN)
_M_OUT_INV = np.linalg.inv(_M_OUT)


def _rrt(v):
    a = v * (v + 0.0245786) - 0.000090537
    b = v * (0.983729 * v + 0.4329510) + 0.238081
    return a / b


def _rrt_inv(w):
    w = np.clip(w, -0.0003, 1.0)
    A = 0.983729 * w - 1.0
    B = 0.4329510 * w - 0.0245786
    C = 0.238081 * w + 0.000090537
    disc = np.maximum(B * B - 4 * A * C, 0.0)
    return (-B - np.sqrt(disc)) / (2 * A)


def aces(c, exposure=1.0):
    """Forward three.js ACES on linear RGB (..., 3)."""
    c = np.asarray(c, np.float64) * (exposure / 0.6)
    v = c @ _M_IN.T
    v = _rrt(v)
    return np.clip(v @ _M_OUT.T, 0.0, 1.0).astype(np.float32)


def aces_inv(y, exposure=1.0):
    """Linear scene colour that three.js ACES maps to display-linear y (..., 3)."""
    y = np.clip(np.asarray(y, np.float64), 0.0, 0.97)
    w = y @ _M_OUT_INV.T
    v = _rrt_inv(w)
    c = v @ _M_IN_INV.T
    return np.clip(c * (0.6 / exposure), 0.0, 1.0).astype(np.float32)


def display_to_texture(display_lin, strength=1.0):
    """Texture value (sRGB-encoded, 0..1) that shows display_lin on screen through three.js ACES.

    strength blends between no compensation (0) and exact inverse (1)."""
    inv = aces_inv(display_lin)
    out = display_lin * (1.0 - strength) + inv * strength
    return lin_to_srgb(out)


def soft_clip(x, knee=0.75, limit=0.95):
    """Smooth highlight shoulder: identity below knee, asymptotic to limit."""
    x = np.asarray(x, np.float32)
    over = np.maximum(x - knee, 0.0)
    span = limit - knee
    return np.where(x > knee, knee + span * (1.0 - np.exp(-over / span)), x).astype(np.float32)


def luminance(c):
    return (c[..., 0] * 0.2126 + c[..., 1] * 0.7152 + c[..., 2] * 0.0722).astype(np.float32)


def saturate(c, s):
    l = luminance(c)[..., None]
    return (l + (c - l) * s).astype(np.float32)


def mix(a, b, t):
    t = np.asarray(t, np.float32)
    if t.ndim and t.shape[-1] != 1 and np.ndim(a) == t.ndim + 1:
        t = t[..., None]
    return (a * (1.0 - t) + b * t).astype(np.float32)


def smoothstep(e0, e1, x):
    t = np.clip((np.asarray(x, np.float32) - e0) / (e1 - e0), 0.0, 1.0)
    return (t * t * (3.0 - 2.0 * t)).astype(np.float32)


# ----------------------------------------------------------------------------- noise

class Perlin:
    """Vectorised improved Perlin gradient noise in 2D/3D, deterministic per seed."""

    def __init__(self, seed=0):
        rng = np.random.default_rng(seed)
        p = rng.permutation(256).astype(np.int32)
        self.p = np.concatenate([p, p]).astype(np.int32)
        g = rng.normal(size=(256, 3)).astype(np.float32)
        self.g3 = g / np.linalg.norm(g, axis=1, keepdims=True)
        a = rng.uniform(0, 2 * np.pi, 256).astype(np.float32)
        self.g2 = np.stack([np.cos(a), np.sin(a)], 1)

    @staticmethod
    def _fade(t):
        return t * t * t * (t * (t * 6 - 15) + 10)

    def noise3(self, x, y, z):
        x = np.asarray(x, np.float32)
        y = np.asarray(y, np.float32)
        z = np.asarray(z, np.float32)
        xi = np.floor(x).astype(np.int32)
        yi = np.floor(y).astype(np.int32)
        zi = np.floor(z).astype(np.int32)
        xf, yf, zf = x - xi, y - yi, z - zi
        xi &= 255
        yi &= 255
        zi &= 255
        u, v, w = self._fade(xf), self._fade(yf), self._fade(zf)
        p, g = self.p, self.g3
        out = 0.0
        res = np.zeros_like(xf)
        for dx in (0, 1):
            for dy in (0, 1):
                for dz in (0, 1):
                    h = p[p[p[xi + dx] + yi + dy] + zi + dz]
                    gr = g[h]
                    d = gr[..., 0] * (xf - dx) + gr[..., 1] * (yf - dy) + gr[..., 2] * (zf - dz)
                    wx = u if dx else 1 - u
                    wy = v if dy else 1 - v
                    wz = w if dz else 1 - w
                    res += d * wx * wy * wz
        return res * 1.6

    def noise2(self, x, y):
        x = np.asarray(x, np.float32)
        y = np.asarray(y, np.float32)
        xi = np.floor(x).astype(np.int32)
        yi = np.floor(y).astype(np.int32)
        xf, yf = x - xi, y - yi
        xi &= 255
        yi &= 255
        u, v = self._fade(xf), self._fade(yf)
        p, g = self.p, self.g2
        res = np.zeros_like(xf)
        for dx in (0, 1):
            for dy in (0, 1):
                h = p[p[xi + dx] + yi + dy]
                gr = g[h]
                d = gr[..., 0] * (xf - dx) + gr[..., 1] * (yf - dy)
                res += d * (u if dx else 1 - u) * (v if dy else 1 - v)
        return res * 1.45

    def fbm3(self, P, scale=1.0, octaves=5, lac=2.03, gain=0.5, offset=(0.0, 0.0, 0.0)):
        """P: (..., 3) world points. Returns roughly [-1, 1]."""
        P = np.asarray(P, np.float32)
        x = P[..., 0] * scale + offset[0]
        y = P[..., 1] * scale + offset[1]
        z = P[..., 2] * scale + offset[2]
        amp, tot, norm = 1.0, np.zeros(P.shape[:-1], np.float32), 0.0
        for i in range(octaves):
            tot += amp * self.noise3(x, y, z)
            norm += amp
            amp *= gain
            x, y, z = x * lac + 17.3, y * lac + 5.1, z * lac + 31.7
        return tot / norm

    def fbm2(self, x, y, scale=1.0, octaves=5, lac=2.03, gain=0.5):
        x = np.asarray(x, np.float32) * scale
        y = np.asarray(y, np.float32) * scale
        amp, tot, norm = 1.0, np.zeros(np.broadcast(x, y).shape, np.float32), 0.0
        for i in range(octaves):
            tot += amp * self.noise2(x, y)
            norm += amp
            amp *= gain
            x, y = x * lac + 11.7, y * lac + 3.3
        return tot / norm


def worley3(P, scale, seed=0, jitter=0.9):
    """F1 and F2 cellular distances (in cell units) for points P (..., 3)."""
    P = np.asarray(P, np.float32) * scale
    rng = np.random.default_rng(seed)
    table = rng.uniform(0.5 - jitter / 2, 0.5 + jitter / 2, (4096, 3)).astype(np.float32)
    base = np.floor(P).astype(np.int64)
    f1 = np.full(P.shape[:-1], 9.0, np.float32)
    f2 = np.full(P.shape[:-1], 9.0, np.float32)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                c = base + np.array([dx, dy, dz])
                h = ((c[..., 0] * 73856093) ^ (c[..., 1] * 19349663) ^ (c[..., 2] * 83492791)) & 4095
                fp = c + table[h]
                d = np.sqrt(((P - fp) ** 2).sum(-1))
                f2 = np.where(d < f1, f1, np.minimum(f2, d))
                f1 = np.minimum(f1, d)
    return f1, f2


def worley3_id(P, scale, seed=0, jitter=0.9):
    """F1 cellular distance (cell units) and a uniform 0..1 random value per nearest feature cell,
    so a sparse subset of cells can be chosen (id < density) instead of fading every cell."""
    P = np.asarray(P, np.float32) * scale
    rng = np.random.default_rng(seed)
    table = rng.uniform(0.5 - jitter / 2, 0.5 + jitter / 2, (4096, 3)).astype(np.float32)
    rnd = rng.uniform(0.0, 1.0, 4096).astype(np.float32)
    base = np.floor(P).astype(np.int64)
    f1 = np.full(P.shape[:-1], 9.0, np.float32)
    idv = np.zeros(P.shape[:-1], np.float32)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                c = base + np.array([dx, dy, dz])
                h = ((c[..., 0] * 73856093) ^ (c[..., 1] * 19349663) ^ (c[..., 2] * 83492791)) & 4095
                d = np.sqrt(((P - (c + table[h])) ** 2).sum(-1))
                closer = d < f1
                idv = np.where(closer, rnd[h], idv)
                f1 = np.minimum(f1, d)
    return f1, idv


def hash01(*ints):
    h = 0
    for i in ints:
        h = (h * 1000003) ^ int(i)
    return ((h * 2654435761) & 0xFFFFFFFF) / 4294967296.0


# ----------------------------------------------------------------------------- 2D image ops

def box_blur(img, r, axis):
    if r <= 0:
        return img
    r = int(r)
    pad = [(0, 0)] * img.ndim
    pad[axis] = (r + 1, r)
    a = np.pad(img, pad, mode='edge').astype(np.float32)
    c = np.cumsum(a, axis=axis)
    n = img.shape[axis]
    hi = np.take(c, np.arange(2 * r + 1, 2 * r + 1 + n), axis=axis)
    lo = np.take(c, np.arange(0, n), axis=axis)
    return ((hi - lo) / (2 * r + 1)).astype(np.float32)


def blur(img, sigma):
    """Approximate gaussian (3 box passes) in both axes. img (H, W) or (H, W, C)."""
    if sigma <= 0.3:
        return img.astype(np.float32)
    r = max(1, int(round(math.sqrt(12 * sigma * sigma / 3 + 1) / 2)))
    out = img.astype(np.float32)
    for _ in range(3):
        out = box_blur(out, r, 0)
        out = box_blur(out, r, 1)
    return out


def blur_dir(img, r, axis, sign):
    """One-sided smear (e.g. rust drips run downward). sign=+1 spreads values toward higher
    indices along axis, sign=-1 toward lower indices. Linear falloff over r texels."""
    out = img.astype(np.float32).copy()
    acc = img.astype(np.float32).copy()
    for k in range(1, int(r) + 1):
        acc = np.roll(acc, sign, axis=axis)
        out = np.maximum(out, acc * (1.0 - k / (r + 1)))
    return out


def dilate_fill(rgb, mask, iters=16):
    """Fill texels outside mask by repeatedly averaging valid neighbours (UV gutter padding)."""
    rgb = rgb.astype(np.float32).copy()
    m = mask.astype(np.float32).copy()
    for _ in range(iters):
        if m.min() > 0.5:
            break
        acc = np.zeros_like(rgb)
        cnt = np.zeros(m.shape, np.float32)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)):
            mm = np.roll(np.roll(m, dy, 0), dx, 1)
            acc += np.roll(np.roll(rgb * m[..., None], dy, 0), dx, 1)
            cnt += mm
        new = (cnt > 0) & (m < 0.5)
        rgb[new] = acc[new] / cnt[new][:, None]
        m[new] = 1.0
    return rgb


def resize_nearest(img, h, w):
    H, W = img.shape[:2]
    yi = (np.arange(h) * H / h).astype(np.int32)
    xi = (np.arange(w) * W / w).astype(np.int32)
    return img[yi][:, xi]


def sample_bilinear(img, u, v, wrap=True):
    """Sample img (H, W, C) at normalised coords u, v (row 0 = v 0). Tiling when wrap."""
    H, W = img.shape[:2]
    x = np.asarray(u, np.float32) * W - 0.5
    y = np.asarray(v, np.float32) * H - 0.5
    x0 = np.floor(x).astype(np.int64)
    y0 = np.floor(y).astype(np.int64)
    fx = (x - x0)[..., None]
    fy = (y - y0)[..., None]
    if wrap:
        x0m, x1m = x0 % W, (x0 + 1) % W
        y0m, y1m = y0 % H, (y0 + 1) % H
    else:
        x0m, x1m = np.clip(x0, 0, W - 1), np.clip(x0 + 1, 0, W - 1)
        y0m, y1m = np.clip(y0, 0, H - 1), np.clip(y0 + 1, 0, H - 1)
    a = img[y0m, x0m]
    b = img[y0m, x1m]
    c = img[y1m, x0m]
    d = img[y1m, x1m]
    return ((a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy).astype(np.float32)


def triplanar(img, P, N, scale, sharp=4.0):
    """Tiling texture projected in world space (P metres, N unit normals), blended by normal."""
    w = np.abs(N) ** sharp
    w = w / np.maximum(w.sum(-1, keepdims=True), 1e-6)
    sx = sample_bilinear(img, P[..., 2] * scale, P[..., 1] * scale)
    sy = sample_bilinear(img, P[..., 0] * scale, P[..., 2] * scale)
    sz = sample_bilinear(img, P[..., 0] * scale, P[..., 1] * scale)
    return (sx * w[..., 0:1] + sy * w[..., 1:2] + sz * w[..., 2:3]).astype(np.float32)


# ----------------------------------------------------------------------------- rasterisers

def draw_segments(H, W, segs, width, soft=1.0, value=None):
    """Anti-aliased thick line segments into an (H, W) float mask.

    segs: (K, 4) array of x0, y0, x1, y1 in PIXELS (row index = y). width in pixels.
    value: optional (K,) per-segment intensity."""
    out = np.zeros((H, W), np.float32)
    segs = np.asarray(segs, np.float32)
    if value is None:
        value = np.ones(len(segs), np.float32)
    hw = np.broadcast_to(np.asarray(width, np.float32), (len(segs),))
    for (x0, y0, x1, y1), val, w in zip(segs, value, hw):
        pad = w + soft + 1
        xa, xb = int(max(0, math.floor(min(x0, x1) - pad))), int(min(W, math.ceil(max(x0, x1) + pad)))
        ya, yb = int(max(0, math.floor(min(y0, y1) - pad))), int(min(H, math.ceil(max(y0, y1) + pad)))
        if xa >= xb or ya >= yb:
            continue
        yy, xx = np.mgrid[ya:yb, xa:xb].astype(np.float32)
        dx, dy = x1 - x0, y1 - y0
        L2 = dx * dx + dy * dy
        t = np.clip(((xx - x0) * dx + (yy - y0) * dy) / max(L2, 1e-6), 0, 1)
        d = np.hypot(xx - (x0 + t * dx), yy - (y0 + t * dy))
        a = np.clip((w * 0.5 + soft * 0.5 - d) / soft, 0, 1) * val
        out[ya:yb, xa:xb] = np.maximum(out[ya:yb, xa:xb], a)
    return out


def fill_polygon(H, W, poly, ss=2):
    """Rasterise a simple polygon (K, 2) in pixel coords to an anti-aliased (H, W) mask."""
    poly = np.asarray(poly, np.float32)
    xa, ya = np.floor(poly.min(0)).astype(int) - 1
    xb, yb = np.ceil(poly.max(0)).astype(int) + 2
    xa, ya = max(xa, 0), max(ya, 0)
    xb, yb = min(xb, W), min(yb, H)
    out = np.zeros((H, W), np.float32)
    if xa >= xb or ya >= yb:
        return out
    sub = (np.arange(ss) + 0.5) / ss
    gy, gx = np.mgrid[ya:yb, xa:xb].astype(np.float32)
    acc = np.zeros(gx.shape, np.float32)
    x1, y1 = poly[:, 0], poly[:, 1]
    x2, y2 = np.roll(x1, -1), np.roll(y1, -1)
    for sy in sub:
        for sx in sub:
            px, py = gx + sx, gy + sy
            inside = np.zeros(px.shape, bool)
            for i in range(len(poly)):
                cond = ((y1[i] > py) != (y2[i] > py))
                xint = (x2[i] - x1[i]) * (py - y1[i]) / (y2[i] - y1[i] + 1e-12) + x1[i]
                inside ^= cond & (px < xint)
            acc += inside
    out[ya:yb, xa:xb] = acc / (ss * ss)
    return out


def raster_triangles(H, W, uv_tris, values):
    """Rasterise UV triangles (T, 3, 2) in [0,1] UV (v up = row up) with per-triangle values (T, C).

    Returns (H, W, C) image and (H, W) coverage. Nearest sampling at texel centres."""
    T = len(uv_tris)
    C = values.shape[1]
    out = np.zeros((H, W, C), np.float32)
    cov = np.zeros((H, W), np.float32)
    P = uv_tris * np.array([W, H], np.float32)
    for t in range(T):
        p = P[t]
        xa, ya = np.floor(p.min(0)).astype(int)
        xb, yb = np.ceil(p.max(0)).astype(int) + 1
        xa, ya, xb, yb = max(xa, 0), max(ya, 0), min(xb, W), min(yb, H)
        if xa >= xb or ya >= yb:
            continue
        gy, gx = np.mgrid[ya:yb, xa:xb].astype(np.float32) + 0.5
        (x0, y0), (x1, y1), (x2, y2) = p
        den = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
        if abs(den) < 1e-12:
            continue
        l0 = ((y1 - y2) * (gx - x2) + (x2 - x1) * (gy - y2)) / den
        l1 = ((y2 - y0) * (gx - x2) + (x0 - x2) * (gy - y2)) / den
        l2 = 1 - l0 - l1
        ins = (l0 >= -1e-4) & (l1 >= -1e-4) & (l2 >= -1e-4)
        sl = out[ya:yb, xa:xb]
        sl[ins] = values[t]
        cov[ya:yb, xa:xb][ins] = 1.0
    return out, cov


# ----------------------------------------------------------------------------- image I/O (OIIO)

def load_image(path, linear=False):
    """Load an image file as float32 (H, W, C), row 0 = bottom. sRGB files are returned
    in their stored (sRGB-encoded) values unless linear=True."""
    inp = oiio.ImageInput.open(path)
    if inp is None:
        raise IOError('cannot open ' + path)
    spec = inp.spec()
    px = inp.read_image(format=oiio.FLOAT)
    inp.close()
    px = np.asarray(px, np.float32).reshape(spec.height, spec.width, spec.nchannels)[::-1].copy()
    if linear:
        px[..., :3] = srgb_to_lin(px[..., :3])
    return px


def save_image(path, img, quality=90):
    """Save float (H, W, C) in [0,1] (already encoded), row 0 = bottom. JPG / PNG by extension."""
    img = np.clip(np.asarray(img, np.float32), 0, 1)
    if img.ndim == 2:
        img = img[..., None]
    h, w, c = img.shape
    data = (img[::-1] * 255.0 + 0.5).astype(np.uint8)
    spec = oiio.ImageSpec(w, h, c, oiio.UINT8)
    if path.lower().endswith(('.jpg', '.jpeg')):
        spec.attribute('Compression', 'jpeg:%d' % quality)
        spec.attribute('jpeg:subsampling', '4:2:0')
    if path.lower().endswith('.png'):
        spec.attribute('png:compressionLevel', 9)
    out = oiio.ImageOutput.create(path)
    if out is None:
        raise IOError('cannot create ' + path)
    out.open(path, spec)
    out.write_image(data)
    out.close()


def save_float(path, img):
    """Debug/cache dump of float data as .npy (fast, exact)."""
    np.save(path, np.asarray(img, np.float32))
