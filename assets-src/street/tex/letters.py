"""Original condensed sign-painter block alphabet (drawn as polygons, no font file involved).

Glyphs are defined in a unit box: cap height 1000, x from 0 to width. draw_text() rasterises at any scale with
Pillow (supersample for anti-aliasing). Only the letters the set needs are designed, plus a few extras.
"""
import math

from PIL import Image, ImageDraw

H = 1000.0
S = 165.0  # stroke


def _band(a, b, w):
    """Quad of width w (perpendicular) from a to b."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    l = math.hypot(dx, dy) or 1.0
    nx, ny = -dy / l * w / 2, dx / l * w / 2
    return [(a[0] + nx, a[1] + ny), (b[0] + nx, b[1] + ny), (b[0] - nx, b[1] - ny), (a[0] - nx, a[1] - ny)]


def _rrect(x0, y0, x1, y1, r, right_only=False, left_only=False):
    return ("rrect", (x0, y0, x1, y1, r, right_only, left_only))


def _poly(pts):
    return ("poly", pts)


def _cut(shape):
    return ("cut", shape)


def glyph(ch):
    """Return (width, [ops]) where ops are ('poly', pts) | ('rrect', ...) | ('cut', op). y up."""
    s = S
    if ch == "M":
        w = 640.0
        return w, [_poly([(0, 0), (s, 0), (s, H * 0.60), (w / 2 - s * 0.28, H * 0.20), (w / 2 + s * 0.28, H * 0.20),
                          (w - s, H * 0.60), (w - s, 0), (w, 0), (w, H), (w - s * 1.15, H), (w / 2, H * 0.47),
                          (s * 1.15, H), (0, H)])]
    if ch == "A":
        w = 580.0
        top = 0.12 * w
        dx = s * 0.98
        slope = (w / 2 - top) / H

        def xl(y):
            return dx + slope * y

        def xr(y):
            return w - dx - slope * y
        bar0, bar1 = H * 0.20, H * 0.20 + s * 0.8
        apex = (w / 2 - dx) / slope - 10.0
        return w, [
            _poly([(0, 0), (dx, 0), (xl(bar0), bar0), (xr(bar0), bar0), (w - dx, 0), (w, 0), (w / 2 + top, H), (w / 2 - top, H)]),
            _cut(_poly([(xl(bar1), bar1), (xr(bar1), bar1), (w / 2, apex)])),
        ]
    if ch == "R":
        w = 540.0
        bowl_y0 = H * 0.42
        ops = [
            _poly([(0, 0), (s, 0), (s, H), (0, H)]),
            _rrect(0, bowl_y0, w, H, (H - bowl_y0) * 0.48, right_only=True),
            _cut(_rrect(s, bowl_y0 + s * 0.9, w - s * 1.05, H - s * 0.9, (H - bowl_y0 - 1.8 * s) * 0.45, right_only=True)),
            _poly(_band((w * 0.40, bowl_y0 + s * 0.4), (w - s * 0.48, 0), s * 1.08)),
            _poly([(w - s * 1.05, 0), (w, 0), (w, s * 0.3), (w - s * 1.05, s * 0.3)]),
        ]
        return w, ops
    if ch == "L":
        w = 440.0
        return w, [_poly([(0, 0), (w, 0), (w, s * 0.95), (s, s * 0.95), (s, H), (0, H)])]
    if ch == "I":
        w = s * 1.08
        return w, [_poly([(0, 0), (w, 0), (w, H), (0, H)])]
    if ch == "N":
        w = 540.0
        return w, [
            _poly([(0, 0), (s, 0), (s, H), (0, H)]),
            _poly([(w - s, 0), (w, 0), (w, H), (w - s, H)]),
            _poly([(0, H), (s * 1.15, H), (w, 0), (w - s * 1.15, 0)]),
        ]
    if ch == "D":
        w = 550.0
        return w, [
            _rrect(0, 0, w, H, w * 0.46, right_only=True),
            _cut(_rrect(s, s * 0.95, w - s * 1.02, H - s * 0.95, (w - 2 * s) * 0.42, right_only=True)),
        ]
    if ch == "E":
        w = 440.0
        return w, [
            _poly([(0, 0), (w, 0), (w, s * 0.95), (s, s * 0.95), (s, H / 2 - s * 0.45), (w * 0.86, H / 2 - s * 0.45),
                   (w * 0.86, H / 2 + s * 0.45), (s, H / 2 + s * 0.45), (s, H - s * 0.95), (w, H - s * 0.95), (w, H), (0, H)]),
        ]
    if ch == "O":
        w = 560.0
        return w, [_rrect(0, 0, w, H, w * 0.46), _cut(_rrect(s, s * 0.95, w - s, H - s * 0.95, (w - 2 * s) * 0.42))]
    if ch == "P":
        w = 530.0
        bowl_y0 = H * 0.40
        return w, [
            _poly([(0, 0), (s, 0), (s, H), (0, H)]),
            _rrect(0, bowl_y0, w, H, (H - bowl_y0) * 0.48, right_only=True),
            _cut(_rrect(s, bowl_y0 + s * 0.9, w - s * 1.05, H - s * 0.9, (H - bowl_y0 - 1.8 * s) * 0.45, right_only=True)),
        ]
    if ch == "C":
        w = 540.0
        return w, [_rrect(0, 0, w, H, w * 0.46), _cut(_rrect(s, s * 0.95, w - s, H - s * 0.95, (w - 2 * s) * 0.42)),
                   _cut(_poly([(w * 0.55, H * 0.36), (w + 10, H * 0.36), (w + 10, H * 0.64), (w * 0.55, H * 0.64)]))]
    if ch == "T":
        w = 480.0
        return w, [_poly([(0, H - s * 0.95), (w, H - s * 0.95), (w, H), (0, H)]),
                   _poly([(w / 2 - s / 2, 0), (w / 2 + s / 2, 0), (w / 2 + s / 2, H), (w / 2 - s / 2, H)])]
    if ch == "S":
        w = 520.0
        ops = [
            _rrect(0, H / 2 - s * 0.5, w, H, (H / 2) * 0.45),
            _cut(_rrect(s, H / 2 + s * 0.45, w - s, H - s * 0.95, (H / 2 - 1.5 * s) * 0.4)),
            _rrect(0, 0, w, H / 2 + s * 0.5, (H / 2) * 0.45),
            _cut(_rrect(s, s * 0.95, w - s, H / 2 - s * 0.45, (H / 2 - 1.5 * s) * 0.4)),
            _poly([(s * 0.3, H / 2 - s * 0.5), (w - s * 0.3, H / 2 - s * 0.5), (w - s * 0.3, H / 2 + s * 0.5), (s * 0.3, H / 2 + s * 0.5)]),
            _cut(_poly([(w - s - 2, H / 2 + s * 0.5), (w + 5, H / 2 + s * 0.5), (w + 5, H * 0.79), (w - s - 2, H * 0.79)])),
            _cut(_poly([(-5, H * 0.21), (s + 2, H * 0.21), (s + 2, H / 2 - s * 0.5), (-5, H / 2 - s * 0.5)])),
        ]
        return w, ops
    if ch == "Y":
        w = 540.0
        return w, [_poly(_band((s * 0.5, H), (w / 2, H * 0.45), s * 1.1)), _poly(_band((w - s * 0.5, H), (w / 2, H * 0.45), s * 1.1)),
                   _poly([(w / 2 - s / 2, 0), (w / 2 + s / 2, 0), (w / 2 + s / 2, H * 0.5), (w / 2 - s / 2, H * 0.5)])]
    if ch == "G":
        w = 560.0
        return w, [_rrect(0, 0, w, H, w * 0.46), _cut(_rrect(s, s * 0.95, w - s, H - s * 0.95, (w - 2 * s) * 0.42)),
                   _cut(_poly([(w * 0.55, H * 0.55), (w + 10, H * 0.55), (w + 10, H * 0.70), (w * 0.55, H * 0.70)])),
                   _poly([(w * 0.5, H * 0.38), (w, H * 0.38), (w, H * 0.52), (w * 0.5, H * 0.52)])]
    if ch == "H":
        w = 540.0
        return w, [_poly([(0, 0), (s, 0), (s, H), (0, H)]), _poly([(w - s, 0), (w, 0), (w, H), (w - s, H)]),
                   _poly([(0, H / 2 - s * 0.45), (w, H / 2 - s * 0.45), (w, H / 2 + s * 0.45), (0, H / 2 + s * 0.45)])]
    if ch == "K":
        w = 540.0
        return w, [_poly([(0, 0), (s, 0), (s, H), (0, H)]), _poly(_band((s * 0.6, H * 0.36), (w - s * 0.5, H), s * 1.1)),
                   _poly(_band((w * 0.36, H * 0.56), (w - s * 0.5, 0), s * 1.12))]
    if ch == "F":
        w = 430.0
        return w, [_poly([(0, 0), (s, 0), (s, H / 2 - s * 0.45), (w * 0.82, H / 2 - s * 0.45), (w * 0.82, H / 2 + s * 0.45),
                          (s, H / 2 + s * 0.45), (s, H - s * 0.95), (w, H - s * 0.95), (w, H), (0, H)])]
    if ch == "U":
        w = 540.0
        return w, [_rrect(0, 0, w, H * 0.75, w * 0.46), _poly([(0, H * 0.35), (s, H * 0.35), (s, H), (0, H)]),
                   _poly([(w - s, H * 0.35), (w, H * 0.35), (w, H), (w - s, H)]),
                   _cut(_rrect(s, s * 0.95, w - s, H * 0.75, (w - 2 * s) * 0.42)), _cut(_poly([(s, H * 0.4), (w - s, H * 0.4), (w - s, H + 5), (s, H + 5)]))]
    if ch == "W":
        w = 700.0
        return w, [_poly(_band((s * 0.5, H), (w * 0.27, 0), s * 1.05)), _poly(_band((w * 0.27, 0), (w * 0.5, H * 0.75), s * 1.0)),
                   _poly(_band((w * 0.5, H * 0.75), (w * 0.73, 0), s * 1.0)), _poly(_band((w * 0.73, 0), (w - s * 0.5, H), s * 1.05))]
    if ch == "0":
        return glyph("O")
    if ch == "1":
        w = 300.0
        return w, [_poly([(w / 2 - s / 2, 0), (w / 2 + s / 2, 0), (w / 2 + s / 2, H), (w / 2 - s / 2, H)]),
                   _poly(_band((w / 2, H - s * 0.3), (0, H * 0.78), s * 0.9))]
    if ch == "4":
        w = 540.0
        return w, [_poly([(w - s * 1.6, 0), (w - s * 0.6, 0), (w - s * 0.6, H), (w - s * 1.6, H)]),
                   _poly([(0, H * 0.25), (w, H * 0.25), (w, H * 0.25 + s * 0.9), (0, H * 0.25 + s * 0.9)]),
                   _poly(_band((s * 0.5, H * 0.25 + s * 0.4), (w - s * 1.1, H - s * 0.2), s * 1.05))]
    if ch == "2":
        w = 520.0
        return w, [_rrect(0, H * 0.45, w, H, (H * 0.55) * 0.48), _cut(_rrect(s, H * 0.45 + s * 0.9, w - s, H - s * 0.95, (H * 0.55 - 1.8 * s) * 0.45)),
                   _cut(_poly([(-5, H * 0.45), (w * 0.5, H * 0.45), (w * 0.5, H * 0.72), (-5, H * 0.72)])),
                   _poly(_band((w - s * 0.6, H * 0.62), (s * 0.4, s * 0.6), s * 1.1)), _poly([(0, 0), (w, 0), (w, s * 0.95), (0, s * 0.95)])]
    if ch == "3":
        w = 520.0
        return w, [_rrect(0, H / 2 - s * 0.5, w, H, (H / 2) * 0.45), _cut(_rrect(s, H / 2 + s * 0.45, w - s, H - s * 0.95, (H / 2 - 1.5 * s) * 0.4)),
                   _rrect(0, 0, w, H / 2 + s * 0.5, (H / 2) * 0.45), _cut(_rrect(s, s * 0.95, w - s, H / 2 - s * 0.45, (H / 2 - 1.5 * s) * 0.4)),
                   _cut(_poly([(-5, H * 0.21), (s + 2, H * 0.21), (s + 2, H * 0.79), (-5, H * 0.79)])),
                   _cut(_poly([(-5, H / 2 - s * 0.46), (w * 0.3, H / 2 - s * 0.46), (w * 0.3, H / 2 + s * 0.46), (-5, H / 2 + s * 0.46)]))]
    if ch == "5":
        w = 520.0
        return w, [_poly([(0, H * 0.48), (s, H * 0.48), (s, H - s * 0.95), (w, H - s * 0.95), (w, H), (0, H)]),
                   _rrect(0, 0, w, H * 0.6, (H * 0.6) * 0.45), _cut(_rrect(s, s * 0.95, w - s, H * 0.6 - s * 0.9, (H * 0.6 - 1.8 * s) * 0.4)),
                   _cut(_poly([(-5, H * 0.18), (s + 2, H * 0.18), (s + 2, H * 0.48), (-5, H * 0.48)]))]
    if ch == "6":
        w = 520.0
        return w, [_rrect(0, 0, w, H * 0.6, (H * 0.6) * 0.45), _cut(_rrect(s, s * 0.95, w - s, H * 0.6 - s * 0.9, (H * 0.6 - 1.8 * s) * 0.4)),
                   _poly([(0, H * 0.3), (s, H * 0.3), (s, H - s * 0.95), (w * 0.9, H - s * 0.95), (w * 0.9, H), (0, H)])]
    if ch == "7":
        w = 500.0
        return w, [_poly([(0, H - s * 0.95), (w, H - s * 0.95), (w, H), (0, H)]), _poly(_band((w - s * 0.55, H - s * 0.5), (w * 0.3, 0), s * 1.08))]
    if ch == "8":
        w = 520.0
        return w, [_rrect(0, H / 2 - s * 0.5, w, H, (H / 2) * 0.45), _cut(_rrect(s, H / 2 + s * 0.45, w - s, H - s * 0.95, (H / 2 - 1.5 * s) * 0.4)),
                   _rrect(0, 0, w, H / 2 + s * 0.5, (H / 2) * 0.45), _cut(_rrect(s, s * 0.95, w - s, H / 2 - s * 0.45, (H / 2 - 1.5 * s) * 0.4))]
    if ch == "9":
        w = 520.0
        return w, [_rrect(0, H * 0.4, w, H, (H * 0.6) * 0.45), _cut(_rrect(s, H * 0.4 + s * 0.9, w - s, H - s * 0.95, (H * 0.6 - 1.8 * s) * 0.4)),
                   _poly([(w - s, 0), (w, 0), (w, H * 0.7), (w - s, H * 0.7)]), _poly([(w * 0.1, 0), (w, 0), (w, s * 0.95), (w * 0.1, s * 0.95)])]
    if ch == "·":
        w = s * 1.3
        return w, [_rrect(w / 2 - s * 0.45, H * 0.42, w / 2 + s * 0.45, H * 0.42 + s * 0.9, s * 0.45)]
    if ch == " ":
        return 300.0, []
    raise KeyError(ch)


def text_width(text, tracking=70.0):
    w = 0.0
    for i, ch in enumerate(text):
        gw, _ = glyph(ch)
        w += gw + (tracking if i < len(text) - 1 else 0)
    return w


def draw_text(draw, text, x, y, height, fill=255, tracking=70.0, xscale=1.0, slant=0.0):
    """Draw text with baseline-left at (x, y) in image pixels (y down). height = cap height in px."""
    k = height / H
    cx = x
    for i, ch in enumerate(text):
        gw, ops = glyph(ch)

        def tp(q):
            gx, gy = q
            return (cx + (gx + gy * slant) * k * xscale, y - gy * k)

        for op in ops:
            neg = op[0] == "cut"
            o = op[1] if neg else op
            col = 0 if neg else fill
            if o[0] == "poly":
                draw.polygon([tp(q) for q in o[1]], fill=col)
            else:
                x0, y0, x1, y1, r, ro, lo = o[1]
                X0, Y1 = tp((x0, y0))
                X1, Y0 = tp((x1, y1))
                rr = r * k * min(1.0, xscale * 1.0)
                if X1 - X0 < 1 or Y1 - Y0 < 1:
                    continue
                draw.rounded_rectangle([X0, Y0, X1, Y1], radius=max(0.0, min(rr, (X1 - X0) / 2, (Y1 - Y0) / 2)), fill=col)
                if ro:
                    draw.rectangle([X0, Y0, X0 + (X1 - X0) * 0.5, Y1], fill=col)
                if lo:
                    draw.rectangle([X0 + (X1 - X0) * 0.5, Y0, X1, Y1], fill=col)
        # clip strokes that overshoot the baseline / cap height
        X0, _ = tp((-tracking * 0.45, 0))
        X1, _ = tp((gw + tracking * 0.45, 0))
        draw.rectangle([X0, y, X1, y + height * 0.6], fill=0)
        draw.rectangle([X0, y - height * 1.6, X1, y - height], fill=0)
        cx += (gw + tracking) * k * xscale


def render_mask(text, height_px, pad=0.25, ss=4, tracking=70.0, xscale=1.0):
    """Standalone anti-aliased L mask of a text line."""
    k = height_px / H
    w = int(text_width(text, tracking) * k * xscale + 2 * pad * height_px)
    h = int(height_px * (1 + 2 * pad))
    im = Image.new("L", (w * ss, h * ss), 0)
    d = ImageDraw.Draw(im)
    draw_text(d, text, pad * height_px * ss, (h - pad * height_px) * ss, height_px * ss, tracking=tracking, xscale=xscale)
    return im.resize((w, h), Image.LANCZOS)
