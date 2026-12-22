"""Quick Workbench / Eevee previews of meshes in Blender for shape iteration."""
import math
import os
import subprocess

import bpy
import numpy as np
from mathutils import Euler, Vector

from .contract import gl_to_bl

VIEWS = {
    # name: (camera location (glTF), target (glTF), ortho_scale or None for persp lens)
    "front": ((0.0, 0.25, 1.6), (0.0, 0.25, 0.0), 0.62),
    "side": ((1.6, 0.25, -0.01), (0.0, 0.25, -0.01), 0.72),
    "top": ((0.0, 1.8, -0.01), (0.0, 0.0, -0.01), 0.72),
    "back": ((0.0, 0.27, -1.6), (0.0, 0.27, 0.0), 0.62),
    "q34": ((0.85, 0.55, 1.05), (0.0, 0.22, 0.0), None),
    "face": ((0.0, 0.335, 0.75), (0.0, 0.335, 0.26), 0.2),
    "face34": ((0.32, 0.37, 0.62), (0.0, 0.335, 0.255), 0.22),
    "faceside": ((0.55, 0.335, 0.25), (0.0, 0.335, 0.25), 0.2),
}


def setup_scene(engine="BLENDER_WORKBENCH", res=(640, 640)):
    sc = bpy.context.scene
    sc.render.engine = engine
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = False
    if engine == "BLENDER_WORKBENCH":
        sh = sc.display.shading
        sh.light = "STUDIO"
        sh.color_type = "VERTEX" if any(o.type == "MESH" and o.data.color_attributes for o in sc.objects) else "MATERIAL"
        sh.show_cavity = False
        sh.show_object_outline = False
        sh.background_type = "VIEWPORT"
        sh.background_color = (0.32, 0.30, 0.28)
    if sc.world is None:
        sc.world = bpy.data.worlds.new("World")
    return sc


def _camera():
    cam = bpy.data.objects.get("_PreviewCam")
    if cam is None:
        cd = bpy.data.cameras.new("_PreviewCam")
        cam = bpy.data.objects.new("_PreviewCam", cd)
        bpy.context.scene.collection.objects.link(cam)
    bpy.context.scene.camera = cam
    return cam


def look_at(cam, loc_gl, tgt_gl, ortho=None, lens=50.0):
    loc = Vector(gl_to_bl(loc_gl))
    tgt = Vector(gl_to_bl(tgt_gl))
    cam.location = loc
    d = tgt - loc
    cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    if ortho:
        cam.data.type = "ORTHO"
        cam.data.ortho_scale = ortho
    else:
        cam.data.type = "PERSP"
        cam.data.lens = lens
    cam.data.clip_start = 0.01
    cam.data.clip_end = 20


def render_views(out_dir, tag, views=("front", "side", "q34", "back", "face", "face34"), res=(640, 640), engine="BLENDER_WORKBENCH", tile=True):
    os.makedirs(out_dir, exist_ok=True)
    sc = setup_scene(engine, res)
    cam = _camera()
    files = []
    for v in views:
        loc, tgt, ortho = VIEWS[v]
        look_at(cam, loc, tgt, ortho)
        p = os.path.join(out_dir, "%s_%s.png" % (tag, v)).replace("\\", "/")
        sc.render.filepath = p
        bpy.ops.render.render(write_still=True)
        files.append(p)
    if tile and len(files) > 1:
        cols = 3
        rows = int(math.ceil(len(files) / cols))
        args = ["ffmpeg", "-y", "-loglevel", "error"]
        for f in files:
            args += ["-i", f]
        # pad to full grid with the last image
        n = len(files)
        layout = "|".join("%d_%d" % ((i % cols) * res[0], (i // cols) * res[1]) for i in range(n))
        sheet = os.path.join(out_dir, "%s_sheet.png" % tag).replace("\\", "/")
        args += ["-filter_complex", "xstack=inputs=%d:layout=%s:fill=gray" % (n, layout), sheet]
        subprocess.run(args, check=False)
        files.append(sheet)
    return files
