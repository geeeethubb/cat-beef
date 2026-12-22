"""Shape + plane iteration helper (no UVs, bakes or paint).

  blender -b --factory-startup --python-exit-code 1 -P assets-src/cats/plane_preview.py -- [variant] [voxel_mm] [tris] [views] [tag]

SDF -> high mesh -> decimated -> designed planes (catlib/planes) with one normal per plane, rendered with
Workbench studio light. Writes assets-src/cats/_build/preview/<tag>_{high,planes}_sheet.png and stats.
views: comma list from catlib/preview.VIEWS or 'all' (default front,side,q34,back,face,face34).
"""
import json
import os
import sys
import time

sys.dont_write_bytecode = True  # keep __pycache__ out of the source tree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402

from catlib import anatomy, bl, contract, mesher, planes, preview, sdf  # noqa: E402

args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
variant = args[0] if len(args) > 0 else "base"
voxel = float(args[1]) / 1000.0 if len(args) > 1 else 0.0015
tris = int(args[2]) if len(args) > 2 else 6800
views = args[3] if len(args) > 3 else "front,side,q34,back,face,face34"
tag = args[4] if len(args) > 4 else variant
views = tuple(preview.VIEWS.keys()) if views == "all" else tuple(v for v in views.split(",") if v)
high_only = "--high" in args

bl.clear_scene()
J = contract.joints()
t0 = time.perf_counter()
node, L = anatomy.build_body(J, variant)
grid = sdf.Grid((-0.1, -0.004, -0.355), (0.1, 0.54, 0.34), voxel)
f = sdf.evaluate(node, grid)
print("SDF grid", grid.shape, "eval %.2fs" % (time.perf_counter() - t0))
high, th = mesher.build_high("high", f, grid, smooth_iters=3)
for side in ("L", "R"):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=L["eye_r"], location=tuple(contract.gl_to_bl(L["eye_c_" + side])))
    e = bpy.context.active_object
    e.name = "eye_" + side
    mat = bpy.data.materials.new("eyeprev")
    mat.diffuse_color = (0.85, 0.75, 0.1, 1)
    e.data.materials.append(mat)
    bl.shade_smooth(e.data)
out = os.path.join(contract.BUILD_DIR, "preview")
bl.shade_smooth(high.data)
preview.render_views(out, tag + "_high", views=views)
if high_only:
    sys.exit(0)
low = bpy.data.objects.new("low", high.data.copy())
bl.link(low)
high.hide_render = True
t2 = time.perf_counter()
n = mesher.decimate(low, tris, detail=mesher.detail_weights(mesher.verts_gl(low)))
print("LOW tris", n, "decimate %.2fs" % (time.perf_counter() - t2))
t3 = time.perf_counter()
st = planes.planarize_body(low, L)
planes.set_region_normals(low)
print("PLANES %.2fs" % (time.perf_counter() - t3), json.dumps(st))
preview.render_views(out, tag + "_planes", views=views)
with open(os.path.join(out, tag + "_stats.json"), "w", encoding="utf-8") as fh:
    json.dump({"tris": n, "planes": st}, fh, indent=1)
