"""Shared helpers for 2D texture authoring (system Python + Pillow + numpy)."""
import math
import os
import random
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
STREET = os.path.dirname(HERE)
sys.path.insert(0, STREET)
from cb.util import REPO, TEX, CC0, p  # noqa: E402

# Inter (SIL OFL 1.1) as bundled with the portable Blender in the tools folder next to the repo
# (override with CATBEEF_TOOLS=<tools dir>)
TOOLS = os.environ.get("CATBEEF_TOOLS") or os.path.join(os.path.dirname(REPO), ".cat-beef-tools")
INTER = os.path.join(TOOLS, "blender", "blender-5.2.6-windows-x64", "5.2", "datafiles", "fonts", "Inter.woff2")


def font(size, weight=800, opsz=None):
    """Inter (SIL OFL, bundled with Blender) at a given weight."""
    f = ImageFont.truetype(INTER, int(size))
    try:
        f.set_variation_by_axes([opsz or min(32, max(14, size / 4)), weight])
    except Exception:
        pass
    return f


def save(im, name, quality=92):
    path = p(TEX, name)
    if name.lower().endswith(".jpg"):
        im.convert("RGB").save(path, quality=quality, subsampling=0)
    else:
        im.save(path)
    return path


def rng(seed):
    return np.random.default_rng(seed)


def fbm(w, h, scale=64, octaves=5, seed=0, persistence=0.5, tile=False):
    """Smooth fractal noise in [0,1] (bicubic-upsampled random grids). tile=True makes it seamless."""
    r = rng(seed)
    acc = np.zeros((h, w), np.float32)
    amp, tot = 1.0, 0.0
    s = float(scale)
    for _ in range(octaves):
        gw, gh = max(2, int(round(w / s))), max(2, int(round(h / s)))
        g = r.random((gh, gw)).astype(np.float32)
        if tile:
            big = np.tile(g, (3, 3))
            im = Image.fromarray(big).resize((w * 3, h * 3), Image.BICUBIC)
            a = np.asarray(im, np.float32)[h:2 * h, w:2 * w]
        else:
            a = np.asarray(Image.fromarray(g).resize((w, h), Image.BICUBIC), np.float32)
        acc += a * amp
        tot += amp
        amp *= persistence
        s /= 2.0
        if s < 1.5:
            break
    acc /= tot
    lo, hi = np.percentile(acc, 1), np.percentile(acc, 99)
    return np.clip((acc - lo) / max(hi - lo, 1e-6), 0, 1)


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def to_img(a):
    return Image.fromarray(np.clip(a * 255 + 0.5, 0, 255).astype(np.uint8))


def arr(im):
    return np.asarray(im, np.float32) / 255.0


def load_cc0(name, kind="color", size=None):
    im = Image.open(p(CC0, name, kind + ".jpg"))
    im = im.convert("RGB" if kind == "color" else "L")
    if size:
        im = im.resize(size, Image.LANCZOS)
    return im


def drips(w, h, n, seed, x_range=None, y0_range=(0.0, 0.1), length=(0.1, 0.5), width=(2, 6), ss=1):
    """Vertical drip streak mask (L) - y measured from the top."""
    r = random.Random(seed)
    im = Image.new("L", (w, h), 0)
    d = ImageDraw.Draw(im)
    for _ in range(n):
        x = r.uniform(*(x_range or (0, w)))
        y0 = r.uniform(*y0_range) * h
        L = r.uniform(*length) * h
        wd = r.uniform(*width)
        steps = 12
        pts = []
        for k in range(steps + 1):
            t = k / steps
            pts.append((x + math.sin(t * 3 + x) * wd * 0.3, y0 + L * t))
        for k in range(steps):
            ww = max(1, int(wd * (1 - 0.7 * k / steps)))
            d.line([pts[k], pts[k + 1]], fill=int(255 * (1 - 0.6 * k / steps)), width=ww)
    return im.filter(ImageFilter.GaussianBlur(1.2))


def age_paper(im, seed, fade=0.35, yellow=0.25, creases=3, tears=True, dirt=0.25):
    """Sun-faded, yellowed, creased poster."""
    r = random.Random(seed)
    a = arr(im.convert("RGB"))
    h, w = a.shape[:2]
    lum = a.mean(axis=2, keepdims=True)
    a = a * (1 - fade) + (lum * 0.6 + 0.4) * fade
    paper = np.array([0.93, 0.86, 0.70], np.float32)
    a = a * (1 - yellow) + a * paper * yellow + paper * yellow * 0.15
    n = fbm(w, h, scale=w / 3, octaves=5, seed=seed)
    a *= (1 - dirt * 0.5 + dirt * 0.5 * n)[..., None]
    out = to_img(np.clip(a, 0, 1)).convert("RGB")
    d = ImageDraw.Draw(out, "RGBA")
    for _ in range(creases):
        if r.random() < 0.5:
            y = r.uniform(0.2, 0.8) * h
            d.line([(0, y), (w, y + r.uniform(-8, 8))], fill=(255, 255, 255, 40), width=2)
            d.line([(0, y + 2), (w, y + 2)], fill=(0, 0, 0, 35), width=1)
        else:
            x = r.uniform(0.2, 0.8) * w
            d.line([(x, 0), (x + r.uniform(-8, 8), h)], fill=(255, 255, 255, 40), width=2)
            d.line([(x + 2, 0), (x + 2, h)], fill=(0, 0, 0, 35), width=1)
    # tape on corners
    for cx, cy in ((0, 0), (w, 0)):
        if r.random() < 0.8:
            tw = w * 0.16
            d.polygon([(cx - tw * 0.2 if cx else -2, cy + 4), (cx + (tw if cx == 0 else -tw), cy + 4),
                       (cx + (tw if cx == 0 else -tw), cy + 26), (cx - tw * 0.2 if cx else -2, cy + 26)], fill=(230, 225, 200, 120))
    if tears and r.random() < 0.7:
        # torn bottom corner (painted as dark backing showing through)
        cx = 0 if r.random() < 0.5 else w
        s = r.uniform(0.12, 0.3) * w
        d.polygon([(cx, h), (cx + (s if cx == 0 else -s), h), (cx, h - s * r.uniform(0.6, 1.4))], fill=(22, 18, 14, 255))
    return out


def edge(mask_im, width):
    """Outline ring of a mask (L) of given pixel width."""
    big = mask_im.filter(ImageFilter.MaxFilter(width * 2 + 1))
    return Image.fromarray(np.clip(arr(big) - arr(mask_im), 0, 1) * 255).convert("L") if False else _sub(big, mask_im)


def _sub(a, b):
    return to_img(np.clip(arr(a) - arr(b), 0, 1))


def dilate(mask_im, r):
    return mask_im.filter(ImageFilter.MaxFilter(r * 2 + 1))


def composite(base_rgb, color, mask_l, alpha=1.0):
    """Paint `color` over base through mask (numpy float arrays)."""
    m = (arr(mask_l) if isinstance(mask_l, Image.Image) else mask_l)[..., None] * alpha
    return base_rgb * (1 - m) + np.array(color, np.float32)[None, None, :] / 255.0 * m


# ---------------------------------------------------------------- three.js ACESFilmic (r188), vectorised

_ACES_IN = np.array(((0.59719, 0.35458, 0.04823), (0.07600, 0.90834, 0.01566), (0.02840, 0.13383, 0.83777)), np.float64)
_ACES_OUT = np.array(((1.60475, -0.53108, -0.07367), (-0.10208, 1.10813, -0.00605), (-0.00327, -0.07276, 1.07602)),
                     np.float64)


def srgb_to_lin_np(x):
    x = np.asarray(x, np.float64)
    return np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4)


def lin_to_srgb_np(x):
    x = np.clip(np.asarray(x, np.float64), 0.0, 1.0)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1.0 / 2.4) - 0.055)


def aces_np(rgb):
    """Scene-linear (..., 3) -> display-linear after three.js ACESFilmicToneMapping (exposure 1)."""
    v = np.asarray(rgb, np.float64) / 0.6
    v = v @ _ACES_IN.T
    v = (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081)
    v = v @ _ACES_OUT.T
    return np.clip(v, 0.0, 1.0)


def display_to_scene(display_srgb01, iters=40):
    """sRGB display colours (0..1, (..., 3)) -> scene-linear values that three's ACES shows as those colours.
    Multiplicative fixed point per channel (the ACES matrices only mix channels mildly for these colours)."""
    tgt = np.clip(srgb_to_lin_np(display_srgb01), 1e-5, 0.999)
    x = tgt.copy()
    for _ in range(iters):
        f = np.maximum(aces_np(x), 1e-6)
        x = np.clip(x * (tgt / f) ** 0.85, 1e-6, 16.0)
    return x
