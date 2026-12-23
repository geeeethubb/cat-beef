"""Hero shape iteration (no UVs, bakes or paint): the hero-profile SDF -> high mesh -> irregular facets -> Workbench.

  blender -b --factory-startup --python-exit-code 1 -P assets-src/cats/hero_preview.py -- [variant] [--head] [--tris N]
          [--voxel MM] [--views face,face34,faceside] [--tag NAME] [--smooth] [--hero_mesh designed]

variant: base (Mango and the spectators) or cash. --head evaluates only the head block at 1 mm (about 15 s), the
default is the whole cat at --voxel (1.5 mm). The decimated mesh (--tris, the hero default) is rendered flat-shaded,
so every facet shows at full strength (the runtime blends it with the smooth normal by cbFacet); --hero_mesh designed
cuts it into the designed planes and renders their normals (planes.design_planes, set_plane_normals); --smooth
renders the smoothed high mesh instead. Writes assets-src/cats/_build/preview/<tag>_<view>.png and a sheet.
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
J = contract.authoring_joints()   # V3: the V2 authoring frame (headset.py)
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
    if opt["hero_mesh"] == "designed":
        # the designed planes with their normals (one per plane, soft turns averaged), as the build ships them
        from catlib import planes
        st = planes.design_planes(high, L, J)
        print("[preview] designed planes", st)
        print("[preview] plane normals (corners, soft)", planes.set_plane_normals(high, soft_deg=float(opt["soft_deg"])))
    else:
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
        if not m.any():
            continue
        print("[preview] region %-5s tris %5d  area cm2 median %.3f p90 %.3f max %.2f" % (
            k, m.sum(), np.median(area[m]) * 1e4, np.percentile(area[m], 90) * 1e4, area[m].max() * 1e4))
    # cheek-ruff lock rims that face down and out: the low combat lens sees them unlit (dark notches behind the eye)
    T = Pg[bl.tris_np(high.data)]
    fn = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])
    fn /= np.linalg.norm(fn, axis=1, keepdims=True) + 1e-12
    band = (np.abs(cen[:, 0]) > 0.060) & (cen[:, 1] > 0.25) & (cen[:, 1] < 0.335) & (cen[:, 2] > 0.185) & (cen[:, 2] < 0.235)
    under = band & (fn[:, 1] < -0.45) & (fn[:, 0] * np.sign(cen[:, 0]) > 0.25)
    print("[preview] cheek band tris %d, down-and-out facets %d, area %.2f cm2 (largest %.2f)" % (
        band.sum(), under.sum(), area[under].sum() * 1e4, (area[under].max() if under.any() else 0.0) * 1e4))
    # the same band seen from three game frames (seed 7: chew 1930, combat lens 4300, tell 6100): Mango's right
    # cheek in the head bone's rest frame, the camera position and the key light direction probed in the game.
    # A facet the camera sees while the key misses it reads as a dark notch.
    shots = {"1930": ((-0.640, -0.064, 0.815), (-0.977, 0.109, 0.180)),
             "4300": ((-0.995, 0.136, 0.494), (-0.883, 0.349, -0.314)),
             "6100": ((-1.210, -0.199, 1.305), (-0.907, 0.400, -0.130))}
    right = band & (cen[:, 0] < 0)
    for k, (cam, key) in shots.items():
        see = right & (np.einsum("ij,ij->i", fn, np.asarray(cam) - cen) > 0)
        dark = see & (fn @ np.asarray(key) < 0.12)
        print("[preview] shot %s: right cheek band seen %.2f cm2, key-dark %.2f cm2 in %d facets (largest %.2f)" % (
            k, area[see].sum() * 1e4, area[dark].sum() * 1e4, dark.sum(), (area[dark].max() if dark.any() else 0.0) * 1e4))
preview.render_views(out, tag, views=tuple(views), res=(640, 640))
print("[preview] wrote", os.path.join(out, tag + "_sheet.png"))
