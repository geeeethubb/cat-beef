"""Shared paths, layout access, colour helpers. Pure Python (no bpy) so it runs in Blender and system Python."""
import json
import math
import os

HERE = os.path.dirname(os.path.abspath(__file__))
STREET = os.path.dirname(HERE)                      # assets-src/street
REPO = os.path.dirname(os.path.dirname(STREET))     # repo root
BUILD = os.path.join(STREET, "_build")              # gitignored working dir
TEX = os.path.join(BUILD, "tex")                    # authored 2D source textures (make_textures.py)
BAKE = os.path.join(BUILD, "bake")                  # raw bakes
CC0 = os.path.join(REPO, "assets-src", "textures")  # CC0 sets (see PROVENANCE.md there)
OUT = os.path.join(REPO, "public", "assets", "set")
LAYOUT_PATH = os.path.join(REPO, "src", "render", "layout.json")

with open(LAYOUT_PATH, "r", encoding="utf-8") as _f:
    LAYOUT = json.load(_f)

for _d in (BUILD, TEX, BAKE, OUT):
    os.makedirs(_d, exist_ok=True)


def p(*parts):
    return os.path.join(*parts).replace("\\", "/")


def cc0(name, kind="color"):
    return p(CC0, name, kind + ".jpg")


def tex(name):
    return p(TEX, name)


# ---------------------------------------------------------------- colour

def srgb_to_lin(c):
    c = float(c)
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def lin_to_srgb(c):
    c = min(max(float(c), 0.0), 1.0)
    return c * 12.92 if c <= 0.0031308 else 1.055 * c ** (1.0 / 2.4) - 0.055


def hex_rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))


def hex_lin(h):
    return tuple(srgb_to_lin(c) for c in hex_rgb(h))


def srgb_lin(r, g, b):
    """sRGB 0..255 ints -> linear tuple."""
    return (srgb_to_lin(r / 255.0), srgb_to_lin(g / 255.0), srgb_to_lin(b / 255.0))


# ---------------------------------------------------------------- vectors (layout / glTF space: +Y up, street along Z)

def norm(v):
    l = math.sqrt(sum(x * x for x in v)) or 1.0
    return tuple(x / l for x in v)


def bl(v):
    """glTF/layout (x, y, z) -> Blender (x, -z, y)."""
    return (v[0], -v[2], v[1])


def sun_dir_gl():
    """Direction the env sun light travels (layout.lights.envSunDir), normalised, glTF space."""
    return norm(LAYOUT["lights"]["envSunDir"])


def cameras():
    """Layout cameras as dicts with pos/target/fov (glTF space)."""
    out = {}
    for k, c in LAYOUT["cameras"].items():
        out[k] = {"pos": tuple(c["pos"]), "target": tuple(c["target"]), "fov": c["fovDeg"]}
    return out


# ---------------------------------------------------------------- three.js ACES Filmic (r188) and its inverse

_ACES_IN = ((0.59719, 0.35458, 0.04823), (0.07600, 0.90834, 0.01566), (0.02840, 0.13383, 0.83777))
_ACES_OUT = ((1.60475, -0.53108, -0.07367), (-0.10208, 1.10813, -0.00605), (-0.00327, -0.07276, 1.07602))


def _mv(m, v):
    return tuple(m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2] for i in range(3))


def aces(rgb, exposure=1.0):
    """three.js ACESFilmicToneMapping on a linear colour -> linear display colour (before sRGB encoding)."""
    v = tuple(c * exposure / 0.6 for c in rgb)
    v = _mv(_ACES_IN, v)
    v = tuple((x * (x + 0.0245786) - 0.000090537) / (x * (0.983729 * x + 0.4329510) + 0.238081) for x in v)
    v = _mv(_ACES_OUT, v)
    return tuple(min(max(x, 0.0), 1.0) for x in v)


def aces_inv(display, exposure=1.0, iters=40):
    """Linear scene colour whose ACES display value is `display` (linear). Newton with a numeric Jacobian."""
    x = [max(d, 1e-4) for d in display]
    for _ in range(iters):
        f = aces(x, exposure)
        r = [display[i] - f[i] for i in range(3)]
        if max(abs(t) for t in r) < 1e-6:
            break
        J = [[0.0] * 3 for _ in range(3)]
        for j in range(3):
            h = max(1e-5, x[j] * 1e-3)
            xp = list(x)
            xp[j] += h
            fp = aces(xp, exposure)
            for i in range(3):
                J[i][j] = (fp[i] - f[i]) / h
        # solve J dx = r (3x3 Cramer)
        a = J
        det = (a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0])
               + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]))
        if abs(det) < 1e-12:
            break
        dx = []
        for k in range(3):
            m = [row[:] for row in a]
            for i in range(3):
                m[i][k] = r[i]
            dk = (m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
                  + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]))
            dx.append(dk / det)
        x = [max(1e-5, x[i] + dx[i]) for i in range(3)]
    return tuple(x)
