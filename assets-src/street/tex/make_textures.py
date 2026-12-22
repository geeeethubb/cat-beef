"""Author every 2D source texture for the street set into assets-src/street/_build/tex/.

Run with system Python (Pillow + numpy):  python assets-src/street/tex/make_textures.py [names...]
All artwork is original: lettering is our own block alphabet (letters.py) or Inter (SIL OFL, bundled with Blender).
CC0 inputs (assets-src/textures/*) are only colour-graded / resampled here; see README.md for the list of edits.
"""
import math
import os
import random
import sys

sys.dont_write_bytecode = True   # keep __pycache__ out of the source tree
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageOps

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from common import (TEX, age_paper, arr, composite, dilate, display_to_scene, drips, fbm, font, lin_to_srgb_np,  # noqa: E402
                    load_cc0, save, smoothstep, to_img)
import letters  # noqa: E402

sys.path.insert(0, os.path.dirname(HERE))
from cb import spec  # noqa: E402

JOBS = {}


def job(fn):
    JOBS[fn.__name__] = fn
    return fn


# =============================================================== awning

@job
def awning_art():
    """RGBA: R lettering, G sun-fade, B stains/grime, A rust. u: z=+1.2 -> -7.2, v: valance bottom -> wall."""
    W, H = 4096, 1024
    m_per_px_u = spec.AW_LEN / W
    m_per_px_v = spec.AW_PROFILE / H
    v_val = spec.AW_VAL / spec.AW_PROFILE          # valance/slope boundary (from bottom)

    def vy(v):  # v (0 bottom .. 1 top) -> image row
        return (1.0 - v) * H

    ss = 2
    big = Image.new("L", (W * ss, H * ss), 0)
    d = ImageDraw.Draw(big)
    # main lettering on the slope: cap height in metres -> px (v direction), x squeeze for the u/v px ratio
    cap_m = 1.12
    cap_px = cap_m / m_per_px_v * ss
    xscale = m_per_px_v / m_per_px_u
    tw = letters.text_width(spec.AW_TEXT, tracking=80.0) * cap_px / letters.H * xscale
    x0 = (W * ss - tw) / 2
    slope_mid = v_val + (1 - v_val) * 0.47
    base_v = slope_mid - (cap_m / spec.AW_PROFILE) / 2
    letters.draw_text(d, spec.AW_TEXT, x0, vy(base_v) * ss, cap_px, tracking=80.0, xscale=xscale)
    # valance lettering (two groups so the far half reads from the combat camera)
    # The combat camera only sees the far half of the valance (z < -3), at a grazing angle: the deli's name goes
    # there, taller and stretched along the strip so it survives the foreshortening; the near half carries the menu.
    for text, cu, cap_v, stretch in (("SANDWICHES · COFFEE · 24 HRS", 0.25, 0.165, 1.0),
                                     ("MARLIN DELI", 0.71, 0.215, 1.7)):
        cap2 = cap_v / m_per_px_v * ss
        tw2 = letters.text_width(text, tracking=90.0) * cap2 / letters.H * xscale * stretch
        letters.draw_text(d, text, cu * W * ss - tw2 / 2, vy(v_val * 0.5 - cap_v / spec.AW_PROFILE / 2) * ss, cap2,
                          tracking=90.0, xscale=xscale * stretch)
    mask = arr(big.resize((W, H), Image.LANCZOS))
    # paint wear on letters: cracks + flaking
    crack = fbm(W, H, scale=24, octaves=5, seed=11)
    flake = fbm(W, H, scale=10, octaves=3, seed=12)
    lines = np.exp(-((crack - 0.5) / 0.012) ** 2)              # thin craquelure along noise iso-lines
    chips = smoothstep(0.80, 0.86, fbm(W, H, scale=6, octaves=3, seed=22))     # small paint chips off the letters
    wear = np.clip(lines * 0.7 + smoothstep(0.84, 0.93, flake) * 0.95 + chips * 0.9, 0, 1)
    wear *= 0.55 + 0.45 * fbm(W, H, scale=400, octaves=3, seed=21)   # some letters more worn than others
    R = mask * (1.0 - wear * 0.75)
    # sun fade: stronger high on the slope, broad blotches and vertical rain-wash streaks
    yy = np.linspace(1, 0, H)[:, None] * np.ones((1, W))
    blot = fbm(W, H, scale=300, octaves=5, seed=13)
    streak = fbm(W, H // 16, scale=12, octaves=3, seed=14)
    streak = np.asarray(Image.fromarray((streak * 255).astype(np.uint8)).resize((W, H), Image.BICUBIC), np.float32) / 255
    patch = smoothstep(0.55, 0.68, fbm(W, H, scale=520, octaves=4, seed=23))       # bleached panels (sun side)
    G = np.clip(0.12 + 0.38 * smoothstep(0.25, 1.0, yy) * (0.55 + 0.6 * blot) + 0.14 * streak + 0.30 * patch, 0, 1)
    # stains: drip marks from the top edge and from each frame rib, dirt band along valance bottom, blotches
    dm = drips(W, H, 140, seed=15, y0_range=(0.0, 0.05), length=(0.08, 0.5), width=(3, 9))
    rib_u = np.linspace(0.0, 1.0, 8)
    dm2 = drips(W, H, 60, seed=16, x_range=(0, W), y0_range=(0.0, 0.55), length=(0.05, 0.35), width=(2, 6))
    dm3 = drips(W, H, 90, seed=24, y0_range=(1 - v_val, 1 - v_val + 0.02), length=(0.04, 0.12),
                width=(3, 8))                                    # drips down the valance from the slope seam
    B = arr(dm) * 0.42 + arr(dm2) * 0.28 + arr(dm3) * 0.35
    hem = 0.5 + 0.5 * fbm(W, H, scale=80, octaves=4, seed=17)
    B += (smoothstep(0.80, 1.0, 1 - yy) * 0.38 + smoothstep(0.972, 1.0, 1 - yy) * 0.55) * hem   # dirty lower hem
    B += fbm(W, H, scale=220, octaves=6, seed=18) * 0.22
    # seam shadow where the valance hangs from the slope
    seam = np.exp(-((yy - v_val) / 0.01) ** 2) * 0.5
    B = np.clip(B + seam, 0, 1)
    # rust drips under the frame ribs (every ~1.2 m) and along the top bar
    A = np.zeros((H, W), np.float32)
    r = random.Random(19)
    rd = Image.new("L", (W, H), 0)
    dd = ImageDraw.Draw(rd)
    for u in rib_u:
        x = u * (W - 1)
        for _ in range(4):
            xx = x + r.uniform(-30, 30)
            y0 = r.uniform(0, 0.25) * H
            L = r.uniform(0.1, 0.45) * H
            for k in range(10):
                t0, t1 = k / 10, (k + 1) / 10
                dd.line([(xx + math.sin(t0 * 5) * 3, y0 + L * t0), (xx + math.sin(t1 * 5) * 3, y0 + L * t1)],
                        fill=int(230 * (1 - t0 * 0.8)), width=max(1, int(7 * (1 - t0 * 0.6))))
    A = arr(rd.filter(ImageFilter.GaussianBlur(2.0)))
    A = np.clip(A + smoothstep(0.93, 1.0, yy) * 0.35 * fbm(W, H, scale=40, seed=20), 0, 1)
    out = np.stack([R, G, B, A], axis=-1)
    im = Image.fromarray((np.clip(out, 0, 1) * 255).astype(np.uint8), "RGBA")
    save(im, "awning_art.png")


# =============================================================== ground

@job
def street_asphalt():
    """Warm dark asphalt (CC0 asphalt_02 graded), tiles every 3 m."""
    a = arr(load_cc0("asphalt_cracked"))
    ao = arr(load_cc0("asphalt_cracked", "ao"))[..., None]
    lum = a.mean(axis=2, keepdims=True)
    a = lum * 0.35 + a * 0.65
    # aged asphalt albedo ~0.11 linear (mean sRGB ~ (98, 90, 80)): dark, but it must read under the low sun
    a = a * np.array([1.29, 1.15, 1.0]) * (0.55 + 0.45 * ao)
    n = fbm(1024, 1024, scale=256, octaves=4, seed=31, tile=True)[..., None]
    a *= 0.88 + 0.24 * n
    # oil/tar stains, tileable
    st = fbm(1024, 1024, scale=180, octaves=6, seed=32, tile=True)[..., None]
    a = a * (0.9 + 0.12 * st)
    save(to_img(np.clip(a, 0, 1)), "street_asphalt.jpg")


@job
def street_walk():
    """Sidewalk atlas: 3 slab variants (1.5 m flags) + 4 curb strips. 1024^2, 2x2 quadrants of 512."""
    S = 512
    src = load_cc0("curb_concrete")
    srcao = load_cc0("curb_concrete", "ao")
    out = np.zeros((1024, 1024, 3), np.float32)
    r = random.Random(41)
    for q in range(3):
        qx, qy = q % 2, q // 2
        # crop a 1.5 m region of the 2.1 m source tile at a random offset/rotation
        off = (r.randint(0, 290), r.randint(0, 290))
        crop = src.crop((off[0], off[1], off[0] + 731, off[1] + 731)).resize((S, S), Image.LANCZOS)
        cao = srcao.crop((off[0], off[1], off[0] + 731, off[1] + 731)).resize((S, S), Image.LANCZOS)
        crop = crop.rotate(90 * r.randint(0, 3))
        a = arr(crop)
        lum = a.mean(axis=2, keepdims=True)
        a = lum * 0.55 + a * 0.45
        a = a * np.array([1.0, 0.985, 0.96]) * (0.75 + 0.25 * arr(cao)[..., None]) * 1.1
        n = fbm(S, S, scale=160, octaves=6, seed=42 + q)[..., None]
        a *= 0.9 + 0.16 * n
        # faint water stains + grime gathered along the joints
        st = fbm(S, S, scale=60, octaves=4, seed=50 + q)[..., None]
        a *= 0.96 + 0.06 * st
        yy, xx = np.mgrid[0:S, 0:S] / (S - 1.0)
        edge_d = np.minimum(np.minimum(xx, 1 - xx), np.minimum(yy, 1 - yy))[..., None]
        a *= 1 - 0.12 * np.exp(-edge_d / 0.03)
        im = to_img(np.clip(a, 0, 1)).convert("RGB")
        d = ImageDraw.Draw(im, "RGBA")
        for _ in range(r.randint(6, 18)):
            x, y = r.uniform(20, S - 20), r.uniform(20, S - 20)
            rr = r.uniform(2, 5)
            d.ellipse([x - rr, y - rr * 0.8, x + rr, y + rr * 0.8], fill=(40, 38, 36, r.randint(90, 170)))
        # cracks
        for _ in range(r.randint(0, 2)):
            x, y = r.uniform(0, S), r.uniform(0, S)
            ang = r.uniform(0, math.pi)
            pts = [(x, y)]
            for k in range(r.randint(6, 14)):
                ang += r.uniform(-0.6, 0.6)
                x += math.cos(ang) * r.uniform(8, 22)
                y += math.sin(ang) * r.uniform(8, 22)
                pts.append((x, y))
            d.line(pts, fill=(28, 26, 24, 200), width=2)
            d.line([(px + 1, py + 1) for px, py in pts], fill=(255, 255, 255, 30), width=1)
        # expansion joint along all four edges (half width each side -> tiles into a groove)
        j = 5
        for k in range(j):
            a_ = int(200 - k * 32)
            d.rectangle([0, k, S, k], fill=(20, 19, 18, a_))
            d.rectangle([0, S - 1 - k, S, S - 1 - k], fill=(20, 19, 18, a_))
            d.rectangle([k, 0, k, S], fill=(20, 19, 18, a_))
            d.rectangle([S - 1 - k, 0, S - 1 - k, S], fill=(20, 19, 18, a_))
        # chipped corner
        if r.random() < 0.6:
            c = r.randint(15, 40)
            d.polygon([(0, 0), (c, 0), (0, c)], fill=(55, 52, 48, 255))
        out[qy * S:(qy + 1) * S, qx * S:(qx + 1) * S] = arr(im)
    # curb strips in quadrant 3: four strips of 128 px (0.375 m tall) x 512 (1.5 m)
    for k in range(4):
        off = (r.randint(0, 500), r.randint(0, 890))
        strip = src.crop((off[0], off[1], off[0] + 512, off[1] + 128))
        a = arr(strip)
        lum = a.mean(axis=2, keepdims=True)
        a = (lum * 0.6 + a * 0.4) * np.array([0.88, 0.89, 0.9])
        yy = np.linspace(0, 1, 128)[:, None, None]
        # top of strip = curb top (lighter, worn arris), bottom = face into the gutter (darker, dirty)
        a *= 1.05 - 0.45 * smoothstep(0.45, 1.0, yy)
        a *= 1 - 0.15 * np.exp(-((yy - 0.42) / 0.03) ** 2)
        n = fbm(512, 128, scale=40, octaves=4, seed=60 + k)[..., None]
        a *= 0.85 + 0.25 * n
        out[512 + k * 128:512 + (k + 1) * 128, 512:1024] = np.clip(a, 0, 1)
    # concrete flags ~0.28 linear albedo (mean sRGB ~ 148): pale, as in the art
    save(to_img(np.clip(out * 1.72, 0, 1)), "street_walk.jpg")


# =============================================================== graffiti on the deli's lower facade

TAG_WORDS = ["KATZ", "MEOW", "SKRT", "TUNA", "PURR", "ZEKE", "NOVA", "DUKE", "SEAR", "MOSH", "RUFF", "OMG", "FLIX", "JAWZ"]
TAG_COLS = [(18, 18, 20), (24, 24, 30), (190, 30, 34), (40, 70, 170), (215, 215, 220), (230, 80, 150), (30, 140, 70)]


def tag(word, size, color, seed, weight=300):
    r = random.Random(seed)
    f = font(size, weight=weight)
    pad = int(size * 0.6)
    w = int(size * 0.75 * len(word) + pad * 2)
    h = int(size * 1.6 + pad)
    im = Image.new("L", (w, h), 0)
    d = ImageDraw.Draw(im)
    x = pad
    for ch in word:
        cim = Image.new("L", (int(size * 1.4), int(size * 1.6)), 0)
        cd = ImageDraw.Draw(cim)
        cd.text((size * 0.15, 0), ch, font=f, fill=255, stroke_width=max(1, size // 22), stroke_fill=255)
        cim = cim.transform(cim.size, Image.AFFINE, (1, r.uniform(0.25, 0.55), -size * 0.3, 0, 1, 0), Image.BICUBIC)
        cim = cim.rotate(r.uniform(-12, 12), Image.BICUBIC, expand=False)
        im.paste(255, (int(x), int(pad * 0.3 + r.uniform(-size * 0.12, size * 0.12))), cim)
        x += size * r.uniform(0.48, 0.62)
    # underline swoosh + star
    y = h - pad * 0.9
    pts = [(pad * 0.6 + k * (x - pad * 0.4) / 10, y + math.sin(k * 0.7 + seed) * size * 0.05) for k in range(11)]
    d.line(pts, fill=255, width=max(2, size // 16))
    if r.random() < 0.5:
        cx, cy, rr = x + size * 0.1, pad * 0.6, size * 0.18
        star = [(cx + math.cos(a) * (rr if k % 2 == 0 else rr * 0.45), cy + math.sin(a) * (rr if k % 2 == 0 else rr * 0.45))
                for k, a in enumerate(np.linspace(-math.pi / 2, 1.5 * math.pi, 11)[:-1])]
        d.polygon(star, outline=255, width=max(1, size // 20))
    bbox = im.getbbox()
    im = im.crop(bbox) if bbox else im
    return im, color


def throwup(word, size, fill, outline, seed, shadow=(60, 20, 30)):
    """Bubble-letter piece, letter by letter (each overlaps the previous) so the letterforms stay readable."""
    r = random.Random(seed)
    f = font(size, weight=900)
    w = int(size * 0.85 * len(word) + size * 1.2)
    h = int(size * 1.9)
    rgb = np.zeros((h, w, 3), np.float32)
    al = np.zeros((h, w), np.float32)
    x = size * 0.45
    grow = max(2, size // 12)
    ring = max(2, size // 13)
    for ch in word:
        cm = Image.new("L", (w, h), 0)
        cim = Image.new("L", (int(size * 1.3), int(size * 1.5)), 0)
        ImageDraw.Draw(cim).text((size * 0.1, 0), ch, font=f, fill=255)
        cim = cim.rotate(r.uniform(-12, 12), Image.BICUBIC)
        cm.paste(255, (int(x), int(size * 0.2 + r.uniform(-size * 0.1, size * 0.1))), cim)
        bub = dilate(cm, grow).filter(ImageFilter.GaussianBlur(size / 16)).point(lambda v: 255 if v > 100 else 0)
        ol = dilate(bub, ring)
        sh = ol.transform(ol.size, Image.AFFINE, (1, 0, -size * 0.09, 0, 1, -size * 0.07))
        rgb = composite(rgb, shadow, sh)
        al = np.maximum(al, arr(sh))
        rgb = composite(rgb, outline, ol)
        al = np.maximum(al, arr(ol))
        g = np.linspace(0, 1, h)[:, None, None]
        fillc = np.clip(np.array(fill, np.float32)[None, None, :] / 255 * (1.12 - 0.4 * g), 0, 1)
        bm = arr(bub)[..., None]
        rgb = rgb * (1 - bm) + fillc * bm
        # shine stroke on each letter
        sm = Image.new("L", (w, h), 0)
        bb = bub.getbbox()
        if bb:
            sx, sy = bb[0] + (bb[2] - bb[0]) * 0.28, bb[1] + (bb[3] - bb[1]) * 0.22
            ImageDraw.Draw(sm).line([(sx, sy + size * 0.06), (sx + size * 0.1, sy)], fill=255, width=max(2, size // 22))
            sm = Image.fromarray((arr(sm) * arr(bub) * 255).astype(np.uint8))
            rgb = composite(rgb, (255, 255, 255), sm, 0.85)
        x += size * r.uniform(0.6, 0.7)
    out = np.concatenate([rgb, al[..., None]], axis=-1)
    im = Image.fromarray((np.clip(out, 0, 1) * 255).astype(np.uint8), "RGBA")
    bb = im.getbbox()
    return im.crop(bb) if bb else im


def tag_drips(im_l, seed, n=6, length=0.5):
    """Add spray drips running down from a tag mask (L)."""
    r = random.Random(seed)
    w, h = im_l.size
    out = Image.new("L", (w, int(h * (1 + length))), 0)
    out.paste(im_l, (0, 0))
    d = ImageDraw.Draw(out)
    a = np.asarray(im_l)
    cols = np.where(a.max(axis=0) > 128)[0]
    if len(cols) == 0:
        return out
    for _ in range(n):
        x = int(r.choice(cols))
        ys = np.where(a[:, x] > 128)[0]
        y0 = int(ys.max())
        L = r.uniform(0.15, 1.0) * length * h
        wd = max(1, int(r.uniform(0.02, 0.05) * h))
        d.line([(x, y0), (x, y0 + L)], fill=255, width=wd)
        d.ellipse([x - wd, y0 + L - wd * 0.6, x + wd, y0 + L + wd * 1.2], fill=255)
    return out


def cat_stencil(size, seed):
    """Original stencil: a grumpy tomcat head with a notched ear."""
    im = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(im)
    s = size
    d.polygon([(0.12 * s, 0.38 * s), (0.2 * s, 0.05 * s), (0.4 * s, 0.25 * s)], fill=255)
    d.polygon([(0.88 * s, 0.38 * s), (0.8 * s, 0.05 * s), (0.6 * s, 0.25 * s)], fill=255)
    d.polygon([(0.80 * s, 0.07 * s), (0.86 * s, 0.13 * s), (0.82 * s, 0.17 * s)], fill=0)  # notch
    d.ellipse([0.1 * s, 0.2 * s, 0.9 * s, 0.92 * s], fill=255)
    d.polygon([(0.27 * s, 0.47 * s), (0.45 * s, 0.53 * s), (0.27 * s, 0.56 * s)], fill=0)
    d.polygon([(0.73 * s, 0.47 * s), (0.55 * s, 0.53 * s), (0.73 * s, 0.56 * s)], fill=0)
    d.polygon([(0.45 * s, 0.63 * s), (0.55 * s, 0.63 * s), (0.5 * s, 0.69 * s)], fill=0)
    d.arc([0.36 * s, 0.68 * s, 0.64 * s, 0.82 * s], 200, 340, fill=0, width=max(2, s // 30))
    for k in (-1, 1):
        for j in range(3):
            y = 0.66 * s + j * 0.04 * s
            d.line([(0.5 * s + k * 0.12 * s, y), (0.5 * s + k * 0.42 * s, y - 0.03 * s + j * 0.03 * s)], fill=0, width=max(1, s // 60))
    return im


@job
def deli_graffiti():
    """RGBA sheet over the deli's lower facade: u = (4.0 - z)/15, v = y/3.4. Painted only onto brick/bulkhead."""
    W, H = 4096, 928
    ppm_u = W / (spec.Z0 - spec.Z1)
    ppm_v = H / 3.4
    rgb = np.zeros((H, W, 3), np.float32)
    al = np.zeros((H, W), np.float32)

    def px(z, y):
        return (spec.Z0 - z) * ppm_u, (1 - y / 3.4) * H

    def paste(img_rgba, z, y, alpha=1.0):
        nonlocal rgb, al
        x0, y0 = px(z, y)
        x0, y0 = int(x0), int(y0)
        a = arr(img_rgba)
        h, w = a.shape[:2]
        xs, ys = max(0, x0), max(0, y0)
        xe, ye = min(W, x0 + w), min(H, y0 + h)
        if xe <= xs or ye <= ys:
            return
        sub = a[ys - y0:ye - y0, xs - x0:xe - x0]
        m = sub[..., 3:4] * alpha
        rgb[ys:ye, xs:xe] = rgb[ys:ye, xs:xe] * (1 - m) + sub[..., :3] * m
        al[ys:ye, xs:xe] = np.maximum(al[ys:ye, xs:xe], m[..., 0])

    def mono(mask_l, color, alpha=1.0, spray=True):
        m = arr(mask_l)
        if spray:
            halo = arr(mask_l.filter(ImageFilter.GaussianBlur(2.5))) * 0.35
            m = np.maximum(m, halo)
        out = np.zeros(m.shape + (4,), np.float32)
        out[..., :3] = np.array(color, np.float32) / 255
        out[..., 3] = m * alpha
        return Image.fromarray((out * 255).astype(np.uint8), "RGBA")

    def scale_to(im, h_m):
        k = h_m * ppm_v / im.height
        return im.resize((max(1, int(im.width * k * ppm_u / ppm_v)), max(1, int(im.height * k))), Image.LANCZOS)

    r = random.Random(77)
    # buffed paint-over patches (beige/grey rectangles of mismatched paint)
    def patch(z0, z1, y0, y1, col, a=0.92):
        x0, ya = px(z0, y1)
        x1, yb = px(z1, y0)
        pm = Image.new("L", (W, H), 0)
        ImageDraw.Draw(pm).rectangle([x0, ya, x1, yb], fill=255)
        pm = pm.filter(ImageFilter.GaussianBlur(1.5))
        n = fbm(W // 8, H // 8, scale=10, seed=r.randint(0, 999))
        n = np.asarray(Image.fromarray((n * 255).astype(np.uint8)).resize((W, H), Image.BICUBIC), np.float32) / 255
        m = arr(pm) * a * (0.75 + 0.25 * n)
        c = np.array(col, np.float32) / 255 * (0.9 + 0.15 * n[..., None])
        nonlocal rgb, al
        rgb = rgb * (1 - m[..., None]) + c * m[..., None]
        al = np.maximum(al, m)

    patch(3.7, 2.3, 0.2, 1.9, (150, 128, 108))
    patch(-8.0, -8.5, 0.3, 2.2, (128, 118, 104), 0.85)
    patch(-10.2, -10.95, 1.2, 2.6, (112, 92, 80), 0.9)

    def tag_at(z, y, h_m, seed, col=None, a=None, drip=None):
        wd = r.choice(TAG_WORDS)
        im, c = tag(wd, r.randint(100, 160), col or r.choice(TAG_COLS), seed=seed)
        if drip or (drip is None and r.random() < 0.45):
            im = tag_drips(im, seed, n=r.randint(3, 8), length=r.uniform(0.3, 0.9))
        paste(scale_to(mono(im, c, a or r.uniform(0.78, 1.0)), h_m), z, y)

    # zone A (z 4.0 .. 1.5): one big throw-up, one smaller piece, dense tags + wheatpaste
    paste(scale_to(throwup("KAT", 260, fill=(205, 210, 215), outline=(18, 18, 22), seed=5), 1.0), 3.9, 1.45)
    paste(scale_to(throwup("ZK", 200, fill=(225, 70, 55), outline=(250, 240, 220), seed=6), 0.62), 2.35, 2.75, 0.92)
    for k in range(14):
        tag_at(r.uniform(1.75, 3.95), r.uniform(0.45, 3.1), r.uniform(0.18, 0.45), 100 + k)
    # zone C (z -7.5 .. -11): residential bay, the most visible wall from the combat camera
    paste(scale_to(throwup("MEOW", 220, fill=(240, 190, 40), outline=(20, 20, 24), seed=7, shadow=(30, 60, 150)), 0.85), -7.62, 1.25)
    paste(scale_to(throwup("OK", 200, fill=(120, 200, 230), outline=(240, 240, 240), seed=8), 0.55), -10.15, 1.05, 0.9)
    for k in range(16):
        z = r.uniform(-7.6, -10.95)
        y = r.uniform(0.35, 2.9)
        if spec.RES_DOOR_Z - 0.75 < z < spec.RES_DOOR_Z + 0.8 and y < 2.5:
            y = r.uniform(2.55, 3.2)
        tag_at(z, y, r.uniform(0.16, 0.5), 300 + k)
    # bulkhead tags under the shop windows
    for k in range(9):
        z = r.uniform(1.2, -7.2)
        if abs(z - spec.DOOR_Z) < 0.85:
            continue
        tag_at(z, r.uniform(0.45, 0.6), r.uniform(0.14, 0.28), 400 + k, col=r.choice(TAG_COLS[:5]), drip=False)
    # wheatpaste posters, torn and layered (z 3.4..2.0, y 1.9..2.9)
    for k in range(3):
        pim = Image.new("RGB", (300, 420), (220, 210, 180))
        d = ImageDraw.Draw(pim)
        bg = r.choice([(30, 30, 30), (200, 60, 40), (230, 200, 60), (40, 90, 150)])
        d.rectangle([0, 0, 300, 420], fill=bg)
        d.text((20, 30), r.choice(["SAT", "LIVE", "FRI", "NOW"]), font=font(70, 900), fill=(240, 235, 220))
        d.text((20, 120), r.choice(["BLOCK\nPARTY", "MEOW\nMIXX", "ALLEY\nCATS"]), font=font(56, 800), fill=(240, 235, 220))
        d.rectangle([20, 300, 280, 330], fill=(240, 235, 220))
        pim = age_paper(pim, seed=200 + k, fade=0.45, yellow=0.3)
        rgba = pim.convert("RGBA")
        al_ = Image.new("L", rgba.size, 255)
        ad = ImageDraw.Draw(al_)
        for _ in range(4):
            x, y = r.uniform(0, 300), r.uniform(200, 420)
            ad.polygon([(x, y), (x + r.uniform(30, 120), y + r.uniform(-40, 40)), (x + r.uniform(-40, 40), 420)], fill=0)
        rgba.putalpha(al_)
        rgba = rgba.rotate(r.uniform(-3, 3), Image.BICUBIC, expand=True)
        paste(scale_to(rgba, 0.62), 2.95 - k * 0.5, 3.3 - r.uniform(0, 0.1), 0.95)
    # original cat stencils
    st = cat_stencil(400, 1)
    paste(scale_to(mono(st, (20, 20, 22), 0.85), 0.42), -10.3, 2.95)
    paste(scale_to(mono(st, (230, 230, 230), 0.8), 0.3), 1.45, 2.2)
    # stickers
    for k in range(25):
        z = r.choice([r.uniform(1.6, 1.25), r.uniform(-7.25, -7.5), r.uniform(-7.6, -8.4)])
        y = r.uniform(0.8, 2.2)
        sw = r.uniform(0.05, 0.11)
        s_im = Image.new("RGBA", (64, 40), r.choice([(240, 240, 235, 255), (230, 60, 50, 255), (250, 210, 40, 255), (40, 120, 200, 255)]))
        ImageDraw.Draw(s_im).rectangle([8, 12, 56, 26], fill=(20, 20, 20, 230))
        paste(scale_to(s_im, sw * 0.6), z, y, 0.9)
    out = np.concatenate([rgb, al[..., None]], axis=-1)
    save(Image.fromarray((np.clip(out, 0, 1) * 255).astype(np.uint8), "RGBA"), "deli_graffiti.png")


# =============================================================== posters (storefront glass)

def _poster_base(w, h, bg):
    im = Image.new("RGB", (w, h), bg)
    return im, ImageDraw.Draw(im)


def _ctext(d, w, y, text, f, fill, stroke=0, sfill=None):
    bb = d.textbbox((0, 0), text, font=f, stroke_width=stroke)
    d.text(((w - (bb[2] - bb[0])) / 2 - bb[0], y), text, font=f, fill=fill, stroke_width=stroke, stroke_fill=sfill)


POSTERS = {}


def poster(fn):
    POSTERS[fn.__name__] = fn
    return fn


@poster
def p_hero(w=512, h=720):
    im, d = _poster_base(w, h, (248, 200, 40))
    d.rectangle([0, 0, w, 120], fill=(200, 30, 28))
    _ctext(d, w, 8, "HERO", font(104, 900), (255, 245, 220))
    # sandwich
    d.rounded_rectangle([60, 210, 452, 300], 40, fill=(210, 150, 70))
    d.rectangle([70, 290, 442, 312], fill=(90, 160, 60))
    d.rectangle([66, 312, 446, 336], fill=(200, 60, 50))
    d.rectangle([70, 336, 442, 354], fill=(250, 220, 120))
    d.rounded_rectangle([60, 352, 452, 410], 30, fill=(200, 140, 60))
    for k in range(8):
        d.ellipse([90 + k * 45, 228, 100 + k * 45, 236], fill=(250, 235, 200))
    _ctext(d, w, 450, "ITALIAN COMBO", font(46, 800), (120, 20, 20))
    _ctext(d, w, 520, "$6.99", font(150, 900), (200, 30, 28), 4, (255, 250, 230))
    return im


@poster
def p_icecold(w=512, h=720):
    im, d = _poster_base(w, h, (24, 70, 150))
    for k in range(40):
        x, y = random.Random(k).uniform(0, w), random.Random(k + 99).uniform(0, h)
        d.ellipse([x, y, x + 6, y + 6], fill=(120, 170, 230))
    _ctext(d, w, 40, "ICE", font(140, 900), (240, 248, 255))
    _ctext(d, w, 190, "COLD", font(140, 900), (240, 248, 255))
    for k, c in enumerate([(200, 40, 40), (40, 160, 70), (240, 170, 30)]):
        x = 110 + k * 110
        d.rounded_rectangle([x, 400, x + 70, 600], 18, fill=c)
        d.rectangle([x + 22, 360, x + 48, 405], fill=c)
        d.rectangle([x + 8, 470, x + 62, 520], fill=(250, 250, 245))
    _ctext(d, w, 620, "2 FOR $3", font(70, 900), (255, 230, 80))
    return im


@poster
def p_missing(w=512, h=720):
    im, d = _poster_base(w, h, (238, 234, 222))
    _ctext(d, w, 36, "MISSING", font(92, 900), (20, 20, 20))
    # gold chain drawing (closed loop of links)
    cx, cy, rx, ry = w / 2, 330, 150, 110
    for k in range(22):
        a = 2 * math.pi * k / 22
        x, y = cx + rx * math.cos(a), cy + ry * math.sin(a)
        if k % 2 == 0:
            d.ellipse([x - 22, y - 13, x + 22, y + 13], outline=(150, 110, 20), width=9)
        else:
            d.ellipse([x - 13, y - 22, x + 13, y + 22], outline=(190, 150, 40), width=9)
    _ctext(d, w, 470, "GOLD CHAIN", font(62, 900), (20, 20, 20))
    _ctext(d, w, 545, "BIG REWARD", font(54, 800), (180, 30, 30))
    _ctext(d, w, 620, "ASK MANGO · NO QUESTIONS", font(26, 600), (40, 40, 40))
    return im


@poster
def p_fight(w=512, h=760):
    im, d = _poster_base(w, h, (20, 18, 16))
    d.rectangle([0, 0, w, 150], fill=(230, 120, 20))
    _ctext(d, w, 18, "FIGHT", font(120, 900), (20, 18, 16))
    _ctext(d, w, 175, "NIGHT", font(96, 900), (240, 230, 210))
    # two cat silhouettes facing off
    for side, col in ((-1, (235, 140, 40)), (1, (230, 230, 230))):
        cx = w / 2 + side * 120
        d.ellipse([cx - 70, 330, cx + 70, 470], fill=col)
        d.polygon([(cx - 60, 350), (cx - 40, 285), (cx - 10, 340)], fill=col)
        d.polygon([(cx + 60, 350), (cx + 40, 285), (cx + 10, 340)], fill=col)
    _ctext(d, w, 345, "VS", font(80, 900), (230, 40, 40))
    _ctext(d, w, 500, "MANGO  ·  CASH", font(52, 900), (240, 230, 210))
    _ctext(d, w, 580, "ON THE HOOD", font(44, 700), (230, 120, 20))
    _ctext(d, w, 660, "SAT 9 PM · NO RULES", font(34, 700), (200, 190, 170))
    return im


@poster
def p_fish(w=512, h=640):
    im, d = _poster_base(w, h, (30, 140, 140))
    _ctext(d, w, 34, "FRESH FISH", font(74, 900), (250, 245, 230))
    d.ellipse([110, 200, 380, 330], fill=(250, 245, 230))
    d.polygon([(370, 265), (450, 200), (450, 330)], fill=(250, 245, 230))
    d.ellipse([150, 245, 172, 267], fill=(30, 140, 140))
    _ctext(d, w, 380, "DAILY", font(90, 900), (255, 210, 80))
    _ctext(d, w, 510, "MARKET  3 BLOCKS  →", font(36, 800), (250, 245, 230))
    return im


@poster
def p_coffee(w=512, h=600):
    im, d = _poster_base(w, h, (110, 60, 30))
    _ctext(d, w, 26, "COFFEE", font(110, 900), (250, 235, 210))
    d.rounded_rectangle([170, 200, 340, 400], 20, fill=(250, 245, 235))
    d.arc([310, 240, 400, 340], -90, 90, fill=(250, 245, 235), width=18)
    for k in range(3):
        d.arc([190 + k * 45, 120, 230 + k * 45, 190], 180, 360, fill=(230, 210, 180), width=6)
    _ctext(d, w, 430, "ANY SIZE", font(44, 700), (250, 235, 210))
    _ctext(d, w, 485, "99¢", font(100, 900), (255, 210, 60))
    return im


@poster
def p_bec(w=600, h=420):
    im, d = _poster_base(w, h, (250, 240, 220))
    d.rectangle([0, 0, w, 90], fill=(220, 50, 40))
    _ctext(d, w, 12, "BACON EGG", font(70, 900), (255, 250, 235))
    _ctext(d, w, 110, "& CHEESE", font(80, 900), (220, 50, 40))
    _ctext(d, w, 220, "ON A ROLL", font(50, 800), (60, 40, 30))
    _ctext(d, w, 290, "$4.50", font(110, 900), (30, 30, 30))
    return im


@poster
def p_deliver(w=560, h=360):
    im, d = _poster_base(w, h, (255, 222, 0))
    _ctext(d, w, 26, "WE DELIVER", font(74, 900), (20, 20, 20))
    _ctext(d, w, 150, "555-0137", font(96, 900), (200, 30, 30))
    _ctext(d, w, 280, "OPEN LATE · 7 DAYS", font(40, 800), (20, 20, 20))
    return im


@poster
def p_help(w=500, h=380):
    im, d = _poster_base(w, h, (196, 156, 100))  # cardboard + marker
    r = random.Random(3)
    f = font(84, 700)
    d.text((40, 40), "HELP", font=f, fill=(20, 20, 30))
    d.text((60, 150), "WANTED", font=f, fill=(20, 20, 30))
    d.text((70, 280), "ask inside", font=font(44, 500), fill=(180, 30, 30))
    return im.rotate(r.uniform(-3, 3), Image.BICUBIC, fillcolor=(196, 156, 100))


@poster
def p_laundry(w=512, h=680):
    im, d = _poster_base(w, h, (90, 40, 120))
    _ctext(d, w, 34, "THE LANDLORD", font(60, 900), (255, 220, 90))
    _ctext(d, w, 110, "WASH & FOLD", font(64, 900), (250, 245, 255))
    d.rounded_rectangle([156, 220, 356, 440], 20, fill=(230, 230, 240))
    d.ellipse([186, 260, 326, 400], fill=(60, 110, 170))
    d.ellipse([216, 290, 296, 370], fill=(150, 200, 240))
    _ctext(d, w, 480, "24 HOURS", font(80, 900), (250, 245, 255))
    _ctext(d, w, 590, "QUARTERS ONLY", font(40, 700), (255, 220, 90))
    return im


@poster
def p_dj(w=512, h=720):
    im, d = _poster_base(w, h, (230, 60, 140))
    for k in range(8):
        d.ellipse([256 - 220 + k * 27, 300 - 220 + k * 27, 256 + 220 - k * 27, 300 + 220 - k * 27],
                  outline=(40, 10, 60) if k % 2 else (255, 200, 230), width=12)
    _ctext(d, w, 40, "DJ WHISKERS", font(64, 900), (30, 10, 50))
    _ctext(d, w, 560, "FRIDAY", font(110, 900), (255, 250, 255))
    return im


@poster
def p_atm(w=420, h=300):
    im, d = _poster_base(w, h, (20, 120, 60))
    _ctext(d, w, 40, "ATM", font(140, 900), (250, 250, 240))
    _ctext(d, w, 210, "INSIDE", font(56, 800), (250, 250, 240))
    return im


@poster
def p_noloiter(w=460, h=300):
    im, d = _poster_base(w, h, (250, 250, 245))
    d.rectangle([10, 10, w - 10, h - 10], outline=(200, 30, 30), width=14)
    _ctext(d, w, 50, "NO", font(90, 900), (200, 30, 30))
    _ctext(d, w, 160, "LOITERING", font(66, 900), (20, 20, 20))
    return im


@poster
def p_lostcat(w=300, h=400):
    """LOST CAT flyer: marker-drawn cat face, phone tear-off tabs along the bottom (some already torn off)."""
    im, d = _poster_base(w, h, (244, 240, 226))
    _ctext(d, w, 12, "LOST CAT", font(54, 900), (20, 20, 20))
    cx, cy = w / 2, 160
    d.ellipse([cx - 70, cy - 58, cx + 70, cy + 62], outline=(30, 30, 30), width=5, fill=(236, 150, 60))
    d.polygon([(cx - 64, cy - 26), (cx - 52, cy - 92), (cx - 18, cy - 54)], fill=(236, 150, 60), outline=(30, 30, 30))
    d.polygon([(cx + 64, cy - 26), (cx + 52, cy - 92), (cx + 18, cy - 54)], fill=(236, 150, 60), outline=(30, 30, 30))
    for sx in (-1, 1):
        d.ellipse([cx + sx * 30 - 11, cy - 14, cx + sx * 30 + 11, cy + 8], fill=(250, 250, 240), outline=(30, 30, 30), width=3)
        d.ellipse([cx + sx * 30 - 4, cy - 8, cx + sx * 30 + 4, cy + 4], fill=(20, 20, 20))
        for k in (-1, 0, 1):
            d.line([(cx + sx * 22, cy + 30 + k * 7), (cx + sx * 66, cy + 24 + k * 12)], fill=(30, 30, 30), width=2)
    d.polygon([(cx - 8, cy + 18), (cx + 8, cy + 18), (cx, cy + 27)], fill=(200, 80, 90))
    _ctext(d, w, 238, "ORANGE · ANSWERS TO", font(20, 700), (40, 40, 40))
    _ctext(d, w, 262, "\"MANGO\" (MAYBE)", font(26, 900), (180, 30, 30))
    rr = random.Random(41)
    for k in range(8):
        x0 = 8 + k * (w - 16) / 8
        if rr.random() < 0.35:
            continue                                   # torn-off tab
        d.rectangle([x0 + 2, 312, x0 + (w - 16) / 8 - 2, h - 6], outline=(60, 60, 60), width=1)
        tab = Image.new("RGBA", (int(h - 318), 22), (0, 0, 0, 0))
        ImageDraw.Draw(tab).text((2, 2), "555-0142", font=font(14, 700), fill=(30, 30, 30, 255))
        tab = tab.rotate(90, expand=True)
        im.paste(tab, (int(x0 + 6), 316), tab)
    for k in range(9):
        x = 8 + k * (w - 16) / 8
        d.line([(x, 306), (x, h)], fill=(120, 120, 120), width=1)
    return im


@poster
def p_cashonly(w=320, h=200):
    """Hand-lettered sign on a torn piece of cardboard."""
    im, d = _poster_base(w, h, (186, 148, 102))
    rr = random.Random(43)
    for k in range(0, w, 6):
        d.line([(k, 0), (k, h)], fill=(176, 138, 94), width=2)
    for _ in range(3):
        x, y = rr.uniform(0, w), rr.uniform(0, h)
        d.ellipse([x - 30, y - 18, x + 30, y + 18], fill=(170, 130, 88))
    _ctext(d, w, 26, "CASH", font(78, 900), (24, 22, 30))
    _ctext(d, w, 108, "ONLY !!", font(62, 900), (170, 26, 26))
    return im


@poster
def p_hiring(w=300, h=300):
    im, d = _poster_base(w, h, (250, 210, 40))
    d.rectangle([10, 10, w - 10, h - 10], outline=(30, 28, 24), width=6)
    _ctext(d, w, 34, "NOW", font(64, 900), (30, 28, 24))
    _ctext(d, w, 104, "HIRING", font(70, 900), (190, 30, 28))
    _ctext(d, w, 196, "ASK INSIDE", font(34, 800), (30, 28, 24))
    _ctext(d, w, 240, "NIGHT SHIFT", font(26, 700), (30, 28, 24))
    return im


@poster
def p_tape(w=96, h=32):
    """Masking tape: the strips holding the flyers to the glass."""
    im, d = _poster_base(w, h, (226, 212, 172))
    rr = random.Random(47)
    for k in range(0, w, 3):
        v = rr.randint(-10, 8)
        d.line([(k, 0), (k, h)], fill=(226 + v, 212 + v, 172 + v), width=3)
    for x in (0, w - 1):
        for y in range(0, h, 4):
            d.line([(x, y), (x + (3 if x == 0 else -3), y + 2)], fill=(200, 188, 150), width=1)
    return im


@job
def posters():
    for k, (name, fn) in enumerate(POSTERS.items()):
        im = fn()
        im = age_paper(im, seed=500 + k, fade=0.28 + 0.15 * (k % 3), yellow=0.22, creases=2 + k % 3, tears=(k % 2 == 0))
        im = im.resize((im.width * 3 // 4, im.height * 3 // 4), Image.LANCZOS)
        save(im, "poster_%s.png" % name[2:])


@job
def open_sign():
    w, h = 512, 256
    im = Image.new("RGB", (w, h), (12, 10, 14))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([10, 10, w - 10, h - 10], 30, outline=(60, 120, 255), width=12)
    m = letters.render_mask("OPEN", 140, pad=0.05, tracking=110)
    glow = m.filter(ImageFilter.GaussianBlur(10))
    x = (w - m.width) // 2
    y = (h - m.height) // 2
    base = arr(im)
    gl = np.zeros((h, w), np.float32)
    gl[y:y + m.height, x:x + m.width] = arr(glow)
    mm = np.zeros((h, w), np.float32)
    mm[y:y + m.height, x:x + m.width] = arr(m)
    base = composite(base, (255, 60, 50), gl, 0.8)
    base = composite(base, (255, 210, 200), mm)
    save(to_img(base), "open_sign.png")


@job
def shelves():
    """Deli interior: shelf rows of products (front faces), 1024x512 = 2.4 m x 2.15 m, 4 rows.  Products come in
    facings (runs of the same box / can / bottle side by side) so the rows read as goods from the street instead of
    colour noise; shelf lips with price strips, darker toward the back under each shelf."""
    W, H = 1024, 512
    im = Image.new("RGB", (W, H), (58, 52, 46))
    d = ImageDraw.Draw(im)
    r = random.Random(9)
    rows = 4
    rh = H / rows
    pal = [(196, 44, 40), (238, 196, 52), (44, 104, 184), (236, 234, 224), (46, 146, 72), (228, 116, 36), (126, 54, 136),
           (34, 34, 36), (246, 222, 184), (176, 24, 58)]
    for k in range(rows):
        y0 = k * rh
        base = y0 + rh - 14
        # shadow band under the shelf above
        for yy in range(int(y0), int(y0 + 18)):
            d.line([(0, yy), (W, yy)], fill=(36, 32, 28))
        x = 2
        while x < W - 8:
            kind = r.choice(["box", "box", "can", "bottle", "bag"])
            c = r.choice(pal)
            lc = r.choice(pal)
            n = r.randint(3, 8)
            pw = {"box": r.uniform(26, 40), "can": r.uniform(16, 22), "bottle": r.uniform(14, 20),
                  "bag": r.uniform(34, 50)}[kind]
            ph = {"box": r.uniform(0.55, 0.8), "can": r.uniform(0.35, 0.45), "bottle": r.uniform(0.6, 0.85),
                  "bag": r.uniform(0.5, 0.7)}[kind] * (rh - 22)
            for j in range(n):
                if x + pw > W - 2:
                    break
                x0, x1, top = x, x + pw - 2, base - ph
                if kind == "bottle":
                    d.rectangle([x0 + pw * 0.3, top, x1 - pw * 0.3, top + ph * 0.25], fill=c)
                    d.rectangle([x0, top + ph * 0.25, x1, base], fill=c)
                    d.rectangle([x0 + 1, top + ph * 0.5, x1 - 1, top + ph * 0.75], fill=lc)
                elif kind == "can":
                    d.rectangle([x0, top, x1, base], fill=c)
                    d.rectangle([x0, top + ph * 0.35, x1, top + ph * 0.6], fill=lc)
                    d.line([(x0, top + 1), (x1, top + 1)], fill=(200, 200, 196), width=2)
                elif kind == "bag":
                    d.polygon([(x0, base), (x0 + 3, top), (x1 - 3, top), (x1, base)], fill=c)
                    d.rectangle([x0 + 6, top + ph * 0.3, x1 - 6, top + ph * 0.55], fill=lc)
                else:
                    d.rectangle([x0, top, x1, base], fill=c)
                    d.rectangle([x0 + 3, top + ph * 0.2, x1 - 3, top + ph * 0.45], fill=lc)
                    d.line([(x1, top), (x1, base)], fill=tuple(int(v * 0.6) for v in c), width=2)
                x += pw
            x += r.uniform(4, 12)
        d.rectangle([0, y0 + rh - 14, W, y0 + rh - 10], fill=(244, 236, 120))  # price strip
        d.rectangle([0, y0 + rh - 10, W, y0 + rh], fill=(176, 176, 170))       # shelf lip
        for px_ in range(8, W, 64):
            d.rectangle([px_, y0 + rh - 14, px_ + 14, y0 + rh - 10], fill=(220, 60, 40))
    # uprights every 1.2 m
    for ux in (0, W // 2):
        d.rectangle([ux, 0, ux + 8, H], fill=(150, 150, 146))
    save(im, "int_shelves.png")


@job
def fridge():
    """Drinks fridge seen through glass doors: lit, bottles in rows. 512x768."""
    W, H = 512, 768
    im = Image.new("RGB", (W, H), (210, 225, 235))
    d = ImageDraw.Draw(im)
    r = random.Random(10)
    for k in range(5):
        y = 40 + k * 145
        d.rectangle([0, y + 120, W, y + 128], fill=(160, 170, 180))
        x = 6
        while x < W - 20:
            bw = r.uniform(22, 34)
            c = r.choice([(200, 40, 40), (40, 150, 60), (240, 180, 30), (230, 230, 220), (30, 60, 150), (150, 60, 20)])
            d.rounded_rectangle([x, y + 30, x + bw, y + 120], 6, fill=c)
            d.rectangle([x + bw * 0.3, y + 10, x + bw * 0.7, y + 32], fill=c)
            d.rectangle([x + 2, y + 60, x + bw - 2, y + 85], fill=(240, 240, 235))
            x += bw + 4
    for k in range(3):  # door frames
        x = k * W / 3
        d.rectangle([x, 0, x + 10, H], fill=(40, 40, 42))
    d.rectangle([0, 0, W, 16], fill=(40, 40, 42))
    save(im, "int_fridge.png")


@job
def menu_board():
    W, H = 1024, 384
    im = Image.new("RGB", (W, H), (22, 20, 18))
    d = ImageDraw.Draw(im)
    items = [("HERO", "6.99"), ("B.E.C.", "4.50"), ("TUNA MELT", "7.25"), ("PASTRAMI", "9.50"), ("COFFEE", ".99"),
             ("CHOP CHEESE", "7.75"), ("TURKEY CLUB", "8.25"), ("SODA", "1.75")]
    for k, (a, b) in enumerate(items):
        col = k // 4
        y = 30 + (k % 4) * 88
        x = 30 + col * 500
        d.text((x, y), a, font=font(46, 800), fill=(250, 240, 210))
        d.text((x + 360, y), b, font=font(46, 800), fill=(255, 200, 60))
    save(im, "int_menu.png")


# =============================================================== background facade bays (vertex-lit atlas)

BAY = 256          # px per cell; a cell is one bay ~3 m wide x one storey ~3 m tall
BAY_STYLES = {
    # name: (brick tint multiplier, hue shift (R,G,B mul), window frame colour)
    "red": ((0.62, 0.40, 0.32), (190, 180, 160)),
    "tan": ((0.86, 0.70, 0.52), (70, 60, 50)),
    "brown": ((0.46, 0.32, 0.25), (200, 190, 170)),
    "tower": ((0.50, 0.36, 0.28), (90, 84, 76)),
}


def _brick_cell(style, seed, w=BAY, h=BAY):
    tint, _ = BAY_STYLES[style]
    src = load_cc0("brick_red")
    r = random.Random(seed)
    # brick tile is 1.4 m; a 3 m cell shows ~2.1 tiles -> sample 2.14x the 1024 source
    big = src.resize((int(1024 * w / (1024 / 2.14 * 2.14) / 2.14 * 2.14), int(1024 * h / 1024)), Image.LANCZOS)
    reps = Image.new("RGB", (w, h))
    tile = src.resize((int(w / 2.14), int(h / 2.14)), Image.LANCZOS)
    ox, oy = r.randint(0, tile.width - 1), r.randint(0, tile.height - 1)
    for yy in range(-1, 4):
        for xx in range(-1, 4):
            reps.paste(tile, (xx * tile.width - ox, yy * tile.height - oy))
    a = arr(reps)
    lum = a.mean(axis=2, keepdims=True)
    a = (a * 0.6 + lum * 0.4) * np.array(tint)
    n = fbm(w, h, scale=64, octaves=4, seed=seed)[..., None]
    a *= 0.85 + 0.25 * n
    return a


def _window(a, x0, y0, x1, y1, frame, seed, kind="dark", sill=True, lintel=True):
    """Paint a recessed double-hung window into float image a (H,W,3), coords in px (y down)."""
    r = random.Random(seed)
    im = to_img(np.clip(a, 0, 1)).convert("RGB")
    d = ImageDraw.Draw(im, "RGBA")
    # reveal shadow (left + top darker: sky light from above, recess)
    d.rectangle([x0 - 3, y0 - 3, x1 + 3, y1 + 3], fill=(62, 50, 44, 255))
    # glass
    gl = Image.new("RGB", (x1 - x0, y1 - y0))
    gd = ImageDraw.Draw(gl)
    top = (70, 78, 92) if kind != "warm" else (120, 90, 60)
    bot = (30, 32, 36) if kind != "warm" else (60, 40, 28)
    for yy in range(y1 - y0):
        t = yy / max(1, y1 - y0 - 1)
        gd.line([(0, yy), (x1 - x0, yy)], fill=tuple(int(top[i] * (1 - t) + bot[i] * t) for i in range(3)))
    # sky reflection streak
    # soft sky reflection (was a hard pale wedge that read as a white glint on the sunlit rows)
    gd.polygon([(0, (y1 - y0) * 0.1), ((x1 - x0) * 0.5, 0), ((x1 - x0) * 0.8, 0), (0, (y1 - y0) * 0.55)], fill=(86, 88, 96))
    im.paste(gl, (x0, y0))
    # curtains / blinds / shades
    c = r.random()
    if c < 0.35:
        col = r.choice([(150, 60, 50), (190, 175, 140), (90, 110, 130), (160, 140, 90)])
        d.rectangle([x0, y0, x0 + (x1 - x0) * r.uniform(0.25, 0.45), y1], fill=col + (230,))
        d.rectangle([x1 - (x1 - x0) * r.uniform(0.25, 0.45), y0, x1, y1], fill=col + (230,))
    elif c < 0.6:
        yb = y0 + (y1 - y0) * r.uniform(0.25, 0.7)
        d.rectangle([x0, y0, x1, yb], fill=(205, 192, 160, 245))
        for k in range(int((yb - y0) / 4)):
            d.line([(x0, y0 + k * 4), (x1, y0 + k * 4)], fill=(170, 158, 130, 255))
    elif c < 0.7:
        d.rectangle([x0, y0, x1, y1], fill=(40, 40, 46, 255))  # dark room
    # sashes
    fw = max(3, (x1 - x0) // 14)
    d.rectangle([x0, y0, x1, y1], outline=frame + (255,), width=fw)
    ym = (y0 + y1) // 2 + r.randint(-4, 4)
    d.rectangle([x0, ym - fw // 2, x1, ym + fw // 2], fill=frame + (255,))
    if r.random() < 0.5:
        xm = (x0 + x1) // 2
        d.line([(xm, y0), (xm, ym)], fill=frame + (255,), width=max(2, fw // 2))
    if sill:
        d.rectangle([x0 - 8, y1 + 2, x1 + 8, y1 + 9], fill=(178, 166, 146, 255))
        d.rectangle([x0 - 8, y1 + 9, x1 + 8, y1 + 12], fill=(40, 32, 28, 200))
    if lintel:
        d.rectangle([x0 - 7, y0 - 16, x1 + 7, y0 - 4], fill=(170, 158, 138, 255))
    # AC unit sometimes
    if r.random() < 0.18:
        ax0 = x0 + (x1 - x0) * 0.15
        d.rectangle([ax0, y1 - 30, ax0 + (x1 - x0) * 0.7, y1], fill=(180, 172, 150, 255))
        for k in range(6):
            d.line([(ax0 + 4, y1 - 26 + k * 4), (ax0 + (x1 - x0) * 0.7 - 4, y1 - 26 + k * 4)], fill=(110, 104, 90, 255))
    # streaks below the sill
    out = arr(im)
    return out


def _cell_window(style, seed, kind="dark", wide=False):
    a = _brick_cell(style, seed)
    _, frame = BAY_STYLES[style]
    if style == "tower":
        for k in range(2):
            x0 = 30 + k * 120
            a = _window(a, x0, 70, x0 + 76, 190, frame, seed + k, kind, lintel=False)
        return a
    if wide:
        return _window(a, 40, 60, 216, 196, frame, seed, kind)
    return _window(a, 78, 54, 178, 200, frame, seed, kind)


SHOP_SIGNS = [
    # (text, band colour, text colour, style): 4 drawn in the ground-floor cells, 4 in the sign sheet (cornice
    # cells' unused lower strip); bg.py overlays a sign quad per ground bay, never the same sign twice in a row
    ("GROCERY", (222, 196, 64), (34, 28, 22), "plain"),
    ("LIQUORS", (36, 62, 112), (245, 238, 220), "border"),
    ("NAIL SPA", (196, 60, 98), (250, 240, 236), "plain"),
    ("PIZZA", (176, 40, 34), (250, 226, 120), "border"),
    ("TAQUERIA", (40, 112, 70), (250, 236, 200), "border"),
    ("BARBER", (240, 236, 226), (150, 30, 32), "stripe"),
    ("WIRELESS", (28, 28, 30), (90, 200, 230), "plain"),
    ("CHECKS CASHED", (230, 120, 40), (30, 24, 20), "plain"),
]


def _sign_band(im, box, sign, seed):
    """Paint one shop sign into box (x0, y0, x1, y1) of a PIL image: weathered band, lettering fitted to width."""
    text, band, ink, style = sign
    r = random.Random(seed)
    x0, y0, x1, y1 = box
    d = ImageDraw.Draw(im, "RGBA")
    d.rectangle([x0, y0, x1, y1], fill=band + (255,))
    if style == "border":
        d.rectangle([x0 + 3, y0 + 3, x1 - 3, y1 - 3], outline=ink + (255,), width=2)
    if style == "stripe":
        for k in range(x0, x1, 14):
            d.polygon([(k, y1), (k + 7, y1), (k + 13, y1 - 7), (k + 6, y1 - 7)], fill=(40, 70, 160, 255))
            d.polygon([(k + 7, y1), (k + 14, y1), (k + 20, y1 - 7), (k + 13, y1 - 7)], fill=(170, 30, 34, 255))
    hgt = (y1 - y0) * (0.62 if style != "stripe" else 0.5)
    size = hgt
    f = font(size, 800)
    while f.getlength(text) > (x1 - x0) * 0.88 and size > 10:
        size -= 1
        f = font(size, 800)
    tw = f.getlength(text)
    ty = y0 + ((y1 - y0) * (0.78 if style == "stripe" else 1.0) - size * 1.18) / 2
    d.text((x0 + (x1 - x0 - tw) / 2, ty), text, font=f, fill=ink + (255,))
    # weathering: sun fade toward the top, grime streaks, a missing chunk of paint now and then
    a = arr(im.crop((x0, y0, x1 + 1, y1 + 1)))
    hh, ww = a.shape[:2]
    yy = np.linspace(1, 0, hh)[:, None, None]
    n = fbm(ww, hh, scale=20, octaves=4, seed=seed)[..., None]
    a = a * (0.86 + 0.14 * n) + (0.08 * yy) * (1 - a)
    st = arr(drips(ww, hh, 10, seed + 1, length=(0.3, 0.9), width=(1, 3)))[..., None]
    a = a * (1 - 0.25 * st)
    im.paste(to_img(np.clip(a, 0, 1)), (x0, y0))
    if r.random() < 0.5:
        cx = r.randint(x0 + 10, x1 - 20)
        d.rectangle([cx, y0 + 2, cx + r.randint(6, 16), y0 + r.randint(5, 10)], fill=(120, 112, 100, 200))


def _storefront_base(style, seed):
    """Brick bay with the fascia (sign band area) and pilasters; returns PIL image."""
    a = _brick_cell(style, seed)
    im = to_img(np.clip(a, 0, 1)).convert("RGB")
    d = ImageDraw.Draw(im, "RGBA")
    d.rectangle([6, 14, 250, 70], fill=(70, 64, 58, 255))          # fascia behind the sign
    d.rectangle([6, 66, 250, 72], fill=(48, 42, 38, 255))          # sign shadow line
    return im


def _cell_shutter(style, seed, sign=None):
    """Closed shop: corrugated roll-down shutter (slat highlights + shadow lines), housing box, guide rails, bottom
    bar with a padlock, grime rising from the pavement, a couple of tags."""
    im = _storefront_base(style, seed)
    d = ImageDraw.Draw(im, "RGBA")
    r = random.Random(seed)
    base = r.choice([(150, 148, 140), (132, 128, 118), (160, 154, 140)])
    d.rectangle([10, 74, 246, 92], fill=(96, 92, 86, 255))           # housing box
    d.line([(10, 92), (246, 92)], fill=(60, 56, 52, 255), width=2)
    d.rectangle([10, 92, 18, 256], fill=(92, 88, 82, 255))          # guide rails
    d.rectangle([238, 92, 246, 256], fill=(92, 88, 82, 255))
    d.rectangle([18, 94, 238, 248], fill=base + (255,))
    for y in range(96, 246, 7):
        d.line([(18, y), (238, y)], fill=tuple(min(255, c + 34) for c in base) + (255,), width=2)    # slat crown
        d.line([(18, y + 4), (238, y + 4)], fill=tuple(int(c * 0.62) for c in base) + (255,), width=1)  # groove
    d.rectangle([18, 240, 238, 250], fill=(84, 80, 74, 255))         # bottom bar
    d.rectangle([118, 236, 134, 252], fill=(150, 120, 40, 255))      # padlock
    d.rectangle([122, 230, 130, 238], outline=(110, 108, 100, 255), width=2)
    for k in range(2):
        im2, col = tag(r.choice(TAG_WORDS), 60, r.choice(TAG_COLS), seed=seed * 7 + k)
        im2 = im2.resize((int(im2.width * 0.7), int(im2.height * 0.7)))
        ov = Image.new("RGBA", im2.size, col + (0,))
        ov.putalpha(im2)
        im.paste(ov, (r.randint(20, 120), r.randint(120, 200)), ov)
    a = arr(im)
    yy = np.linspace(0, 1, 256)[:, None, None]
    g = smoothstep(0.7, 1.0, yy) * (0.5 + 0.5 * fbm(256, 256, scale=30, octaves=4, seed=seed + 3)[..., None])
    a = a * (1 - 0.35 * g) + np.array([0.20, 0.16, 0.12]) * 0.35 * g
    im = to_img(np.clip(a, 0, 1)).convert("RGB")
    _sign_band(im, (8, 18, 248, 64), sign or SHOP_SIGNS[seed % len(SHOP_SIGNS)], seed + 11)
    return arr(im)


def _cell_shop(style, seed, sign=None):
    """Open shop: lit-but-shaded interior seen through the glass (dark under the ceiling, shelves of goods in rows,
    a counter), aluminium frame, door with a push bar, a sky reflection, a hand-written card in the window."""
    im = _storefront_base(style, seed)
    d = ImageDraw.Draw(im, "RGBA")
    r = random.Random(seed)
    frame = (86, 80, 72)
    d.rectangle([12, 74, 244, 256], fill=frame + (255,))
    gx0, gy0, gx1, gy1 = 20, 82, 236, 238
    # interior: ceiling shadow -> lit middle -> floor
    for y in range(gy0, gy1):
        t = (y - gy0) / (gy1 - gy0)
        lv = 0.42 + 0.5 * smoothstep(0.0, 0.35, t) - 0.25 * smoothstep(0.8, 1.0, t)
        d.line([(gx0, y), (gx1, y)], fill=(int(150 * lv), int(128 * lv), int(98 * lv), 255))
    # back shelves: rows of goods
    for row, yb in enumerate((128, 156, 184, 212)):
        d.rectangle([gx0, yb, gx1, yb + 3], fill=(70, 60, 50, 255))
        x = gx0 + r.randint(0, 6)
        while x < gx1 - 6:
            w = r.randint(5, 11)
            hh = r.randint(10, 22)
            c = r.choice([(190, 60, 44), (230, 200, 90), (70, 110, 170), (210, 210, 200), (90, 150, 80), (200, 120, 50)])
            sh = 0.75 + 0.25 * row / 3
            d.rectangle([x, yb - hh, x + w, yb], fill=tuple(int(v * sh) for v in c) + (255,))
            x += w + r.randint(1, 3)
    # counter / fridge glow on one side
    if r.random() < 0.5:
        d.rectangle([gx0 + 4, 196, gx0 + 84, gy1], fill=(120, 44, 36, 255))
        d.rectangle([gx0 + 4, 192, gx0 + 84, 198], fill=(170, 168, 160, 255))
    else:
        d.rectangle([gx1 - 70, 96, gx1 - 6, gy1], fill=(210, 220, 214, 255))
        for k in range(3):
            d.rectangle([gx1 - 66, 102 + k * 44, gx1 - 10, 140 + k * 44], fill=(150, 190, 170, 255))
    # door (right of centre) with push bar, mullion
    d.rectangle([150, 82, 154, 238], fill=frame + (255,))
    d.rectangle([154, 160, 200, 165], fill=(170, 166, 156, 255))
    # reflection and a card in the window
    d.polygon([(gx0, gy0 + 40), (gx0 + 60, gy0), (gx0 + 96, gy0), (gx0, gy0 + 90)], fill=(170, 180, 196, 46))
    d.rectangle([40, 100, 72, 124], fill=(236, 230, 210, 255))
    d.line([(44, 108), (68, 108)], fill=(180, 40, 30, 255), width=2)
    d.line([(44, 115), (64, 115)], fill=(60, 60, 60, 255), width=1)
    d.rectangle([12, 238, 244, 256], fill=(72, 66, 60, 255))         # bulkhead
    _sign_band(im, (8, 18, 248, 64), sign or SHOP_SIGNS[seed % len(SHOP_SIGNS)], seed + 13)
    return arr(im)


def _cell_cornice(style, seed):
    a = _brick_cell(style, seed)
    im = to_img(np.clip(a, 0, 1)).convert("RGB")
    d = ImageDraw.Draw(im, "RGBA")
    col = (120, 110, 96) if style != "tan" else (150, 140, 120)
    d.rectangle([0, 0, 256, 92], fill=col + (255,))
    d.rectangle([0, 92, 256, 110], fill=(50, 44, 38, 255))
    for k in range(0, 256, 16):
        d.rectangle([k + 3, 110, k + 11, 124], fill=col + (255,))
    for k in range(0, 256, 64):
        d.polygon([(k + 22, 110), (k + 42, 110), (k + 36, 160), (k + 28, 160)], fill=col + (255,))
    d.rectangle([0, 0, 256, 10], fill=(70, 64, 56, 255))
    # sign sheet (the cornice UVs only use rows 0..160): two extra shop signs per cornice cell
    k0 = 4 + (0 if style != "tan" else 2)
    for j, (y0, y1) in enumerate(((164, 208), (212, 254))):
        _sign_band(im, (8, y0, 248, y1), SHOP_SIGNS[k0 + j], seed * 10 + j)
    return arr(im)


def _cell_water_tower(seed):
    w = h = BAY
    a = np.zeros((h, w, 3), np.float32)
    r = random.Random(seed)
    for x in range(0, w, 10):
        c = np.array([0.32, 0.22, 0.15]) * r.uniform(0.75, 1.15)
        a[:, x:x + 9] = c
        a[:, x + 9:x + 10] = (0.12, 0.08, 0.06)
    for y in (40, 110, 180, 230):
        a[y:y + 6] = (0.18, 0.17, 0.16)
    n = fbm(w, h, scale=40, seed=seed)[..., None]
    a *= 0.8 + 0.35 * n
    dm = arr(drips(w, h, 30, seed, length=(0.2, 0.8)))[..., None]
    a *= 1 - 0.3 * dm
    return a


def _cell_blank(style, seed, ghost=False):
    a = _brick_cell(style, seed)
    if ghost:
        im = to_img(np.clip(a, 0, 1)).convert("RGB")
        d = ImageDraw.Draw(im, "RGBA")
        d.rectangle([10, 40, 246, 216], fill=(210, 190, 150, 70))
        d.text((24, 60), "FURS", font=font(70, 900), fill=(240, 220, 180, 90))
        d.text((24, 140), "& HATS", font=font(48, 900), fill=(240, 220, 180, 80))
        a = arr(im)
    return a


BAY_CELLS = [
    # row 0
    lambda: _cell_window("red", 1), lambda: _cell_window("red", 2), lambda: _cell_window("tan", 3),
    lambda: _cell_window("tan", 4),
    # row 1
    lambda: _cell_window("brown", 5), lambda: _cell_window("brown", 6, wide=True), lambda: _cell_window("tower", 7),
    lambda: _cell_window("tower", 8),
    # row 2
    lambda: _cell_shutter("red", 9, SHOP_SIGNS[2]), lambda: _cell_shop("tan", 10, SHOP_SIGNS[0]),
    lambda: _cell_shutter("brown", 11, SHOP_SIGNS[3]), lambda: _cell_shop("red", 12, SHOP_SIGNS[1]),
    # row 3
    lambda: _cell_cornice("red", 13), lambda: _cell_cornice("tan", 14), lambda: _cell_blank("red", 15, ghost=True),
    lambda: _cell_water_tower(16),
]


@job
def bg_bays():
    out = np.zeros((1024, 1024, 3), np.float32)
    for k, fn in enumerate(BAY_CELLS):
        cx, cy = k % 4, k // 4
        out[cy * BAY:(cy + 1) * BAY, cx * BAY:(cx + 1) * BAY] = np.clip(fn(), 0, 1)
    save(to_img(out), "bg_bays.jpg", quality=90)


@job
def glow_atlas():
    """Emissive cards: OPEN sign (top-left 512x256), lit windows (4 x 128x192 starting at y=256), shop glow strip."""
    W, H = 1024, 512
    im = Image.new("RGB", (W, H), (0, 0, 0))
    op = Image.open(os.path.join(TEX, "open_sign.png")).convert("RGB")
    im.paste(op.resize((512, 256)), (0, 0))
    r = random.Random(3)
    for k in range(4):
        x0, y0 = 512 + k * 128, 0
        cell = Image.new("RGB", (128, 192), (0, 0, 0))
        d = ImageDraw.Draw(cell)
        # k = 2: a dim room lit by a TV (critique: the old pale blue card read as a white sky glint at 1.6x)
        warm = [(255, 190, 110), (255, 214, 150), (78, 100, 150), (255, 170, 90)][k]
        for yy in range(192):
            t = yy / 191
            d.line([(0, yy), (128, yy)], fill=tuple(int(c * (0.65 + 0.35 * t)) for c in warm))
        if k in (0, 3):
            d.rectangle([0, 0, 34, 192], fill=(150, 70, 40))
            d.rectangle([94, 0, 128, 192], fill=(150, 70, 40))
        if k == 1:
            for yy in range(0, 80, 6):
                d.line([(0, yy), (128, yy)], fill=(200, 150, 90), width=2)
        if k == 2:
            d.rectangle([40, 120, 88, 150], fill=(150, 185, 245))
        d.rectangle([0, 0, 127, 191], outline=(30, 24, 20), width=6)
        d.rectangle([0, 92, 128, 100], fill=(30, 24, 20))
        im.paste(cell, (x0, y0))
    # shop interior glow strip
    strip = Image.new("RGB", (512, 128), (255, 220, 160))
    sd = ImageDraw.Draw(strip)
    for k in range(6):
        sd.rectangle([20 + k * 82, 60, 80 + k * 82, 128], fill=r.choice([(200, 90, 50), (240, 200, 120), (90, 120, 160)]))
    im.paste(strip, (512, 256))
    save(im, "street_glow.png")


@job
def fence_tex():
    """Chain-link panel, RGBA, tiles every 1.1 m (bg.fence): 16 diamonds (6.9 cm) per tile, galvanised wire drawn
    about 3x real thickness (30% coverage) so the mesh still reads from the fight cameras and its mipmaps fade to
    a grey haze under alpha blending instead of breaking into dots; rust bloom toward the bottom."""
    S_ = 512
    n_d = 16
    P = S_ / n_d
    yy, xx = np.mgrid[0:S_, 0:S_].astype(np.float32) + 0.5
    # two wire families along the diagonals; distance (px) to the nearest wire centre line
    d1 = np.abs(((xx + yy) / P) % 1.0 - 0.5) * P / math.sqrt(2)
    d2 = np.abs(((xx - yy) / P) % 1.0 - 0.5) * P / math.sqrt(2)
    half_w = 0.163 * (P / math.sqrt(2)) / 2                      # wire 3.7 px wide (16% of the wire spacing)
    a1 = np.clip(half_w + 0.5 - (P / math.sqrt(2) / 2 - d1), 0, 1)
    a2 = np.clip(half_w + 0.5 - (P / math.sqrt(2) / 2 - d2), 0, 1)
    alpha = np.maximum(a1, a2)
    # wire shading: round wire -> brighter centre line, the over-crossing family slightly lighter
    c1 = 1 - np.abs((P / math.sqrt(2) / 2 - d1) / max(half_w, 1e-3))
    c2 = 1 - np.abs((P / math.sqrt(2) / 2 - d2) / max(half_w, 1e-3))
    over = (np.floor((xx + yy) / P) + np.floor((xx - yy) / P)) % 2 == 0
    shade = np.where(a1 >= a2, 0.72 + 0.28 * np.clip(c1, 0, 1) * np.where(over, 1.0, 0.85),
                     0.72 + 0.28 * np.clip(c2, 0, 1) * np.where(over, 0.85, 1.0))
    galv = np.array([0.60, 0.61, 0.59], np.float32)
    rust = np.array([0.44, 0.31, 0.22], np.float32)
    rn = fbm(S_, S_, scale=90, octaves=4, seed=71, tile=True)
    rmask = smoothstep(0.55, 0.75, rn)[..., None]
    col = (galv * (1 - rmask) + rust * rmask) * shade[..., None]
    col *= (0.9 + 0.2 * fbm(S_, S_, scale=40, octaves=3, seed=72, tile=True))[..., None]
    out = np.concatenate([np.clip(col, 0, 1), alpha[..., None]], axis=-1)
    # holes: keep the wire colour in RGB (no dark fringe when the mipmaps average alpha)
    out[..., :3] = np.where(alpha[..., None] > 0.02, out[..., :3], (galv * 0.85)[None, None, :])
    save(Image.fromarray((out * 255 + 0.5).astype(np.uint8), "RGBA"), "fence.png")


@job
def steam_tex():
    """Two broad plume variants (256 x 512 each, side by side): narrow at the grate, billowing out to the full card
    width by mid height and thinning away near the top; lit warm from the sun side (+u), cooler in the folds."""
    W, H = 512, 512
    out = np.zeros((H, W, 4), np.float32)
    for k in range(2):
        x0 = k * 256
        w = 256
        bil = fbm(w, H, scale=46, octaves=5, seed=190 + k)
        fine = fbm(w, H, scale=14, octaves=3, seed=195 + k)
        sway_n = fbm(8, H, scale=90, octaves=2, seed=199 + k)[:, :1]
        yy = np.linspace(1, 0, H)[:, None]            # 0 at the grate (bottom row), 1 at the top
        xx = np.linspace(-1, 1, w)[None, :]
        sway = 0.35 * (sway_n - 0.5) * yy
        width = 0.22 + 0.78 * smoothstep(0.0, 0.55, yy)
        core = np.exp(-((xx - sway) / width) ** 2 * 2.2)
        puff = smoothstep(0.25, 0.75, bil * (0.7 + 0.45 * yy) + 0.2 * fine)
        edge = 1.0 - smoothstep(0.72, 0.98, np.abs(xx))          # never touch the card's side edges
        a = core * edge * (0.42 + 0.58 * puff) * smoothstep(0.0, 0.05, yy) * (1.0 - smoothstep(0.55, 0.98, yy))
        out[:, x0:x0 + w, 3] = np.clip(a * 0.62, 0, 1)
        lit = np.clip(0.55 + 0.45 * (xx - sway) + 0.35 * (puff - 0.5), 0, 1)
        warm = np.array([0.97, 0.90, 0.80], np.float32)
        cool = np.array([0.70, 0.70, 0.72], np.float32)
        out[:, x0:x0 + w, :3] = cool * (1 - lit[..., None]) + warm * lit[..., None]
    save(Image.fromarray((np.clip(out, 0, 1) * 255).astype(np.uint8), "RGBA"), "steam.png")


@job
def newsbox():
    W, H = 256, 512
    im = Image.new("RGB", (W, H), (34, 72, 140))
    d = ImageDraw.Draw(im)
    d.rectangle([12, 14, 244, 70], fill=(240, 236, 226))
    _ctext(d, W, 18, "THE DAILY", font(26, 800), (20, 30, 60))
    _ctext(d, W, 42, "CLAW", font(26, 900), (180, 30, 30))
    d.rectangle([22, 90, 234, 330], fill=(30, 30, 34))
    d.rectangle([32, 100, 224, 320], fill=(226, 222, 210))
    d.text((40, 110), "BEEF", font=font(44, 900), fill=(20, 20, 20))
    d.text((40, 160), "ON THE", font=font(26, 800), fill=(20, 20, 20))
    d.text((40, 190), "BLOCK", font=font(40, 900), fill=(180, 30, 30))
    for k in range(5):
        d.line([(40, 245 + k * 14), (210, 245 + k * 14)], fill=(130, 130, 130), width=4)
    d.rectangle([90, 360, 166, 400], fill=(170, 170, 170))
    d.rectangle([110, 372, 146, 380], fill=(20, 20, 20))
    _ctext(d, W, 420, "25c", font(36, 900), (240, 236, 226))
    im = age_paper(im, seed=44, fade=0.25, yellow=0.1, creases=0, tears=False)
    save(im, "newsbox_front.png")


@job
def grunge():
    """Tileable neutral grime for vertex-lit detail parts (multiplies the per-part colour), 1 m per tile."""
    W = 512
    base = fbm(W, W, scale=128, octaves=6, seed=71, tile=True)
    spots = fbm(W, W, scale=24, octaves=4, seed=72, tile=True)
    streak = fbm(W, W // 8, scale=8, octaves=3, seed=73, tile=True)
    streak = np.asarray(Image.fromarray((streak * 255).astype(np.uint8)).resize((W, W), Image.BICUBIC), np.float32) / 255
    v = 0.82 + 0.16 * base - 0.22 * smoothstep(0.7, 0.9, spots) - 0.1 * smoothstep(0.6, 0.85, streak)
    rust = smoothstep(0.72, 0.92, fbm(W, W, scale=60, octaves=5, seed=74, tile=True))
    rgb = np.stack([v, v, v], axis=-1)
    rgb = rgb * (1 - 0.35 * rust[..., None]) + np.array([0.55, 0.33, 0.18]) * 0.35 * rust[..., None] * v[..., None]
    save(to_img(np.clip(rgb, 0, 1)), "street_grunge.jpg", quality=88)


@job
def poster_atlas():
    """All storefront posters in one 1024^2 JPG (one vertex-lit draw call) + UV rects (Blender v-up) as JSON."""
    import json
    names = ["hero", "bec", "missing", "icecold", "fight", "coffee", "deliver", "help", "atm", "fish", "dj", "laundry",
             "noloiter", "lostcat", "cashonly", "hiring", "tape"]
    ims = {n: Image.open(os.path.join(TEX, "poster_%s.png" % n)).convert("RGB") for n in names}
    W = H = 1024
    pad = 6
    scale = 1.0
    while True:
        order = sorted(names, key=lambda n: -ims[n].size[1])
        x = y = 0
        row_h = 0
        place = {}
        ok = True
        for n in order:
            w, h = int(ims[n].size[0] * scale), int(ims[n].size[1] * scale)
            if x + w + pad > W:
                x, y = 0, y + row_h + pad
                row_h = 0
            if y + h + pad > H:
                ok = False
                break
            place[n] = (x, y, w, h)
            x += w + pad
            row_h = max(row_h, h)
        if ok:
            break
        scale *= 0.97
    atlas = Image.new("RGB", (W, H), (200, 190, 170))
    rects = {}
    for n, (x, y, w, h) in place.items():
        im = ims[n].resize((w, h), Image.LANCZOS)
        # bleed the edge pixels into the padding (mip safety)
        big = im.resize((w + pad, h + pad), Image.BILINEAR)
        atlas.paste(big, (max(0, x - pad // 2), max(0, y - pad // 2)))
        atlas.paste(im, (x, y))
        rects[n] = [x / W, 1.0 - (y + h) / H, (x + w) / W, 1.0 - y / H]
    save(atlas, "street_posters.jpg", quality=90)
    with open(os.path.join(TEX, "posters_atlas.json"), "w") as f:
        json.dump({"scale": scale, "rects": rects}, f, indent=1)


@job
def near_signs():
    """Sign bands for the two lots past the deli (original names), 1024x128 each."""
    for name, band, ink, words, sub in (("sign_laundro", (34, 74, 140), (246, 240, 226), "LAUNDROMAT", "WASH & FOLD"),
                                        ("sign_99", (226, 190, 52), (176, 32, 28), "99c & MORE", "OPEN 7 DAYS")):
        im = Image.new("RGB", (1024, 128), band)
        d = ImageDraw.Draw(im)
        d.rectangle([0, 0, 1023, 7], fill=tuple(int(c * 0.7) for c in band))
        d.rectangle([0, 120, 1023, 127], fill=tuple(int(c * 0.6) for c in band))
        f = font(86, 900)
        w = d.textlength(words, font=f)
        d.text((40, 14), words, font=f, fill=ink)
        f2 = font(34, 800)
        d.text((min(1024 - 40 - d.textlength(sub, font=f2), 80 + w), 52), sub, font=f2, fill=ink)
        a = arr(im)
        n = fbm(1024, 128, scale=40, octaves=4, seed=len(name))[..., None]
        a *= 0.86 + 0.2 * n
        dm = arr(drips(1024, 128, 40, len(name) + 3, length=(0.2, 0.7)))[..., None]
        a *= 1 - 0.25 * dm
        save(to_img(np.clip(a, 0, 1)), name + ".png")


# =============================================================== vista (matte painting inside the sky mesh)

@job
def vista():
    """street_vista.jpg: swatches for the far skyline in cb/sky.py VISTA_RECTS. Painted as display colours (what
    the phone should show: the art's hazy far towers, about (115-132, 95-105, 84-90) in shade) and stored
    ACES-inverted, because the sky mesh is unlit, unfogged and tone-mapped like everything else."""
    from cb import sky as SKY
    W, H = SKY.VISTA_W, SKY.VISTA_H
    disp = np.zeros((H, W, 3), np.float32)
    r = random.Random(808)

    def px(name):
        u0, v0, u1, v1 = SKY.VISTA_RECTS[name]
        return int(round(u0 * W)), int(round((1 - v1) * H)), int(round(u1 * W)), int(round((1 - v0) * H))

    def facade(name, base, win, lit_p, seed, glint=None, haze_base=0.22):
        x0, y0, x1, y1 = px(name)
        w, h = x1 - x0, y1 - y0
        span_u, span_v = SKY.VISTA_SPAN[name]
        a = np.ones((h, w, 3), np.float32) * np.array(base, np.float32) / 255.0
        n = fbm(w, h, scale=24, octaves=4, seed=seed)[..., None]
        a *= 0.93 + 0.12 * n
        ppm_u, ppm_v = w / span_u, h / span_v
        rr = random.Random(seed)
        im = to_img(np.clip(a, 0, 1)).convert("RGB")
        d = ImageDraw.Draw(im)
        floors = int(span_v / 3.0)
        cols = int(span_u / 3.0)
        for c in range(cols + 1):                       # piers between the window columns
            xp = c * 3.0 * ppm_u
            d.rectangle([xp - 0.35 * ppm_u, 0, xp + 0.35 * ppm_u, h], fill=tuple(int(cc * 0.95) for cc in base))
        for f in range(1, floors):
            yb = h - f * 3.0 * ppm_v                    # floor line (v up -> image y down)
            d.line([(0, yb), (w, yb)], fill=tuple(int(c * 0.9) for c in base), width=1)
            for c in range(cols):
                xc = (c + 0.5) * 3.0 * ppm_u
                ww, wh = 1.15 * ppm_u, 1.55 * ppm_v
                yt = yb - 0.85 * ppm_v - wh
                col = win
                t = rr.random()
                if t < lit_p:
                    col = (206, 166, 116)
                elif glint and t < lit_p + glint:
                    col = (214, 184, 150)
                elif t > 0.85:
                    col = tuple(int(cc * 1.12) for cc in win)
                d.rectangle([xc - ww / 2, yt, xc + ww / 2, yt + wh], fill=col)
        # parapet / cornice line at the very top and a darker base course
        d.rectangle([0, 0, w, max(2, int(0.6 * ppm_v))], fill=tuple(int(c * 0.84) for c in base))
        a = arr(im)
        # haze: the lower part of a far tower sits in thicker air (paler, toward the horizon colour)
        yy = np.linspace(0, 1, h)[:, None, None]
        hz = np.array(SKY.HORIZON, np.float32) / 255.0 * 0.82
        a = a * (1 - haze_base * yy ** 1.5) + hz * haze_base * yy ** 1.5
        disp[y0:y1, x0:x1] = a

    # art 04 far tower ~ (107, 84, 72): warm brown-grey, a little darker than the street-end haze
    facade("front", (108, 88, 77), (84, 71, 64), 0.025, 11)
    facade("side", (152, 117, 93), (114, 92, 80), 0.015, 12, glint=0.025)
    facade("dark", (94, 80, 72), (78, 67, 61), 0.02, 13)
    # low cross-street block: four buildings, shopfront band at the bottom
    x0, y0, x1, y1 = px("block")
    w, h = x1 - x0, y1 - y0
    ppm = w / SKY.VISTA_SPAN["block"][0]
    blk = np.zeros((h, w, 3), np.float32)
    im = Image.new("RGB", (w, h))
    d = ImageDraw.Draw(im)
    edges = [-34.0, -14.0, 4.0, 22.0, 40.0]
    tones = [(124, 98, 86), (132, 108, 92), (116, 96, 88), (128, 104, 90)]
    for k in range(4):
        a_ = int((edges[k] + 34.0) * ppm)
        b_ = int((edges[k + 1] + 34.0) * ppm)
        d.rectangle([a_, 0, b_, h], fill=tones[k])
        for f in range(1, 5):
            yb = h - (0.8 + 3.0 * f) * (h / SKY.VISTA_SPAN["block"][1])
            for c in range(int((edges[k + 1] - edges[k]) / 3.0)):
                xc = a_ + (c + 0.5) * 3.0 * ppm
                ww, wh = 1.1 * ppm, 1.5 * h / SKY.VISTA_SPAN["block"][1]
                col = (98, 84, 78) if r.random() > 0.05 else (204, 164, 112)
                d.rectangle([xc - ww / 2, yb - wh, xc + ww / 2, yb], fill=col)
        # shopfront band with a few lit fronts
        sb = h - 3.6 * h / SKY.VISTA_SPAN["block"][1]
        d.rectangle([a_, sb, b_, h], fill=(84, 72, 66))
        for c in range(int((edges[k + 1] - edges[k]) / 4.0)):
            xc = a_ + (c + 0.5) * 4.0 * ppm
            if r.random() < 0.45:
                d.rectangle([xc - 1.4 * ppm, sb + 4, xc + 1.4 * ppm, h - 2], fill=(176, 142, 104))
        d.rectangle([a_, 0, b_, 3], fill=tuple(int(c * 0.82) for c in tones[k]))
    blk = arr(im)
    yy = np.linspace(0, 1, h)[:, None, None]
    blk = blk * (1 - 0.25 * yy) + np.array(SKY.HORIZON, np.float32) / 255.0 * 0.8 * 0.25 * yy
    disp[y0:y1, x0:x1] = blk
    # water tower staves: lit toward the sun (azimuth of the sun around the tank)
    x0, y0, x1, y1 = px("water")
    w, h = x1 - x0, y1 - y0
    sun = np.array([-c for c in spec.LAYOUT["lights"]["envSunDir"]])
    sun_az = math.atan2(sun[2], sun[0])
    uu = (np.arange(w) + 0.5) / w * 2 * math.pi
    lam = np.clip(np.cos(uu - sun_az), 0, 1)[None, :, None]
    wt = np.array((86, 70, 62), np.float32) / 255 * (1 - lam) + np.array((150, 112, 86), np.float32) / 255 * lam
    wt = np.repeat(wt, h, axis=0)
    wt[:, ::6] *= 0.8
    for yb in (0.2, 0.45, 0.7):
        wt[int(h * (1 - yb * 0.8)) - 2:int(h * (1 - yb * 0.8)), :] *= 0.72
    wt[:int(h * 0.18)] = np.array((74, 62, 56), np.float32) / 255          # conical roof (top of the swatch)
    disp[y0:y1, x0:x1] = wt
    for name, col in (("roof", (96, 82, 74)), ("ground", (152, 130, 114))):
        x0, y0, x1, y1 = px(name)
        disp[y0:y1, x0:x1] = np.array(col, np.float32) / 255
    scene = display_to_scene(disp)
    out = lin_to_srgb_np(np.clip(scene, 0, 1))
    x0, y0, x1, y1 = px("white")
    out[max(0, y0 - 8):y1 + 8, max(0, x0 - 8):x1 + 8] = 1.0
    save(to_img(out.astype(np.float32)), "street_vista.jpg", quality=92)


if __name__ == "__main__":
    names = sys.argv[1:] or list(JOBS)
    for n in names:
        print("tex:", n, flush=True)
        JOBS[n]()
