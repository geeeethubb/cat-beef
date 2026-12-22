"""Shape iteration helper: SDF -> high mesh (+ optional decimated) -> Workbench contact sheet.

  blender -b --factory-startup --python-exit-code 1 -P assets-src/cats/shape_preview.py -- [variant] [voxel_mm] [tris]
Writes assets-src/cats/_build/preview/<variant>_{high,low}_sheet.png
"""
import os
import sys
import time

sys.dont_write_bytecode = True  # keep __pycache__ out of the source tree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402
import numpy as np  # noqa: E402

from catlib import anatomy, bl, contract, mesher, preview, sdf  # noqa: E402

args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
variant = args[0] if len(args) > 0 else "base"
voxel = float(args[1]) / 1000.0 if len(args) > 1 else 0.0016
tris = int(args[2]) if len(args) > 2 else 7600

bl.clear_scene()
J = contract.joints()
t0 = time.perf_counter()
node, L = anatomy.build_body(J, variant)
grid = sdf.Grid((-0.1, -0.004, -0.355), (0.1, 0.54, 0.34), voxel)
f = sdf.evaluate(node, grid)
t1 = time.perf_counter()
print("SDF grid", grid.shape, "eval %.2fs" % (t1 - t0))
high, th = mesher.build_high("high", f, grid, smooth_iters=2)
print("HIGH verts", len(high.data.vertices), "extract+smooth %.2fs" % th)
# stand-in eyeballs so the windows read correctly
for side in ("L", "R"):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=L["eye_r"], location=tuple(contract.gl_to_bl(L["eye_c_" + side])))
    e = bpy.context.active_object
    e.name = "eye_" + side
    mat = bpy.data.materials.new("eyeprev")
    mat.diffuse_color = (0.85, 0.75, 0.1, 1)
    e.data.materials.append(mat)
out = os.path.join(contract.BUILD_DIR, "preview")
preview.render_views(out, variant + "_high")
low = bpy.data.objects.new("low", high.data.copy())
bl.link(low)
high.hide_render = True
t2 = time.perf_counter()
n = mesher.decimate(low, tris, detail=mesher.detail_weights(mesher.verts_gl(low)))
bl.shade_flat(low.data)
print("LOW tris", n, "decimate %.2fs" % (time.perf_counter() - t2))
preview.render_views(out, variant + "_low")
