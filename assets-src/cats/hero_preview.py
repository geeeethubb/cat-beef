"""Hero shape iteration (no UVs, bakes or paint): the hero-profile SDF -> high mesh -> irregular facets -> Workbench.

  blender -b --factory-startup --python-exit-code 1 -P assets-src/cats/hero_preview.py -- [variant] [--head] [--tris N]
          [--voxel MM] [--views face,face34,faceside] [--tag NAME] [--smooth]

variant: base (Mango and the spectators) or cash. --head evaluates only the head block at 1 mm (about 15 s), the
default is the whole cat at --voxel (1.5 mm). The decimated mesh (--tris, the hero default) is rendered flat-shaded,
so every facet shows at full strength (the runtime blends it with the smooth normal by cbFacet); --smooth renders
the smoothed high mesh instead. Writes assets-src/cats/_build/preview/<tag>_<view>.png and a sheet.
"""
import os
import sys
import time

sys.dont_write_bytecode = True  # keep __pycache__ out of the source tree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402

import build  # noqa: E402  (hero defaults and the decimation helper)
from catlib import anatomy, bl, contract, mesher, preview, sdf  # noqa: E402

args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def _opt(name, default):
    if "--" + name in args:
        i = args.index("--" + name)
        return args[i + 1]
    return default


variant = args[0] if args and not args[0].startswith("--") else "base"
head_only = "--head" in args
smooth = "--smooth" in args
opt = build.parse_args()   # reads the same -- options (hero_tris, round, ...)
voxel = float(_opt("voxel", "1.0" if head_only else "1.5")) / 1000.0
tag = _opt("tag", variant + ("_head" if head_only else ""))
views = _opt("views", "face,face34,faceside" if head_only else "front,side,q34,back,face,face34").split(",")

bl.clear_scene()
J = contract.joints()
t0 = time.perf_counter()
node, L = anatomy.build_body(J, variant, round_body=opt["round"], round_head=build.hero_round_head(opt, variant), tail_fluff=opt["tail_fluff"],
                             hero=True)
if head_only:
    grid = sdf.Grid((-0.095, 0.235, 0.15), (0.095, 0.45, 0.345), voxel)
else:
    grid = sdf.Grid(*build.HERO_GRID, voxel)
f = sdf.evaluate(node, grid)
print("[preview] grid", grid.shape, "eval %.1fs" % (time.perf_counter() - t0))
high, _ = mesher.build_high("high", f, grid, smooth_iters=3)
for side in ("L", "R"):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=L["eye_r"], location=tuple(contract.gl_to_bl(L["eye_c_" + side])))
    e = bpy.context.active_object
    e.name = "eye_" + side
    mat = bpy.data.materials.new("eyeprev")
    mat.diffuse_color = (0.85, 0.75, 0.1, 1)
    e.data.materials.append(mat)
out = os.path.join(contract.BUILD_DIR, "preview")
if smooth:
    bl.shade_smooth(high.data)
else:
    tris = int(opt["hero_tris"]) if not head_only else int(int(opt["hero_tris"]) * 0.45)
    w = build.hero_detail_weights(mesher.verts_gl(high), L, build.hero_weight_cfg(opt))
    n = mesher.decimate(high, tris, detail=w, detail_factor=float(opt["hero_detail"]), symmetric=False)
    bl.shade_flat(high.data)
    print("[preview] tris", n, "facets", mesher.facet_stats(high))
    import numpy as np
    Pg = mesher.verts_gl(high)
    cen = Pg[bl.tris_np(high.data)].mean(1)
    area = 0.5 * np.linalg.norm(np.cross(*(Pg[bl.tris_np(high.data)][:, 1:] - Pg[bl.tris_np(high.data)][:, :1]).transpose(1, 0, 2)), axis=1)
    head = (cen[:, 2] > 0.17) & (cen[:, 1] > 0.24)
    paws = cen[:, 1] < 0.04
    tail = (cen[:, 2] < -0.215) & (cen[:, 1] > 0.2)
    rest = ~(head | paws | tail)
    for k, m in (("head", head), ("paws", paws), ("tail", tail), ("body", rest)):
        print("[preview] region %-5s tris %5d  area cm2 median %.3f p90 %.3f max %.2f" % (
            k, m.sum(), np.median(area[m]) * 1e4, np.percentile(area[m], 90) * 1e4, area[m].max() * 1e4))
preview.render_views(out, tag, views=tuple(views), res=(640, 640))
print("[preview] wrote", os.path.join(out, tag + "_sheet.png"))
