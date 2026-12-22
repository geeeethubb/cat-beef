"""Quick geometry preview: build a prop's parts and render Workbench views from layout cameras.

blender -b --factory-startup --python-exit-code 1 -P assets-src/props/preview_geo.py -- sedan [shot,...]
Writes assets-src/props/_build/preview_<asset>_<shot>.png
"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'lib'))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import numpy as np  # noqa: E402
import cbp  # noqa: E402

COLORS = {
    'hood': (0.30, 0.22, 0.17), 'paint': (0.34, 0.25, 0.19), 'paint_dark': (0.2, 0.15, 0.12), 'chrome': (0.8, 0.8, 0.82),
    'rubber': (0.05, 0.05, 0.05), 'grille': (0.12, 0.12, 0.12), 'radiator': (0.02, 0.02, 0.02), 'lens': (0.9, 0.85, 0.6),
    'amber': (0.9, 0.5, 0.1), 'taillight': (0.7, 0.05, 0.03), 'glass': (0.1, 0.15, 0.2), 'interior': (0.08, 0.07, 0.06),
    'seat': (0.15, 0.1, 0.08), 'tyre': (0.04, 0.04, 0.04), 'steelwheel': (0.3, 0.3, 0.3), 'under': (0.03, 0.03, 0.03),
    'plate': (0.9, 0.9, 0.85), 'emblem': (0.9, 0.9, 0.9), 'mirror': (0.5, 0.6, 0.7), 'cowl': (0.08, 0.08, 0.08),
    'shadow': (1, 0, 1),
}


def main():
    a = cbp.args()
    asset = a[0] if a else 'sedan'
    shots = a[1].split(',') if len(a) > 1 else ['combat', 'koFront', 'sleeper', 'intro', 'q34', 'side', 'front']
    cbp.reset()
    if asset == 'sedan':
        import sedan_geo as G
        parts = G.build(dense_hood=False)
        parts.append(G.hood_shadow_part())
    elif asset == 'boxes':
        import boxes_geo as G
        parts = G.build()
    else:
        import props_geo as G
        parts = G.build()
    by_obj = {}
    for p in parts:
        by_obj.setdefault(p.obj, []).append(p)
    tris = 0
    for name, ps in by_obj.items():
        if name == 'hood_shadow':
            continue
        ob = cbp.make_object(name, ps)
        for k in ob['_kinds']:
            m = bpy.data.materials.new(k)
            m.diffuse_color = (*COLORS.get(k, (0.5, 0.5, 0.5)), 1)
            ob.data.materials.append(m)
        t = cbp.tri_count_obj(ob)
        tris += t
        print('OBJ %-14s parts=%3d tris=%6d' % (name, len(ps), t))
    print('TOTAL TRIS', tris)
    # ground
    gp = cbp.Part('ground', np.array([(-6, 0, 6), (6, 0, 6), (6, 0, -8), (-6, 0, -8)]), [(0, 1, 2, 3)], kind='g')
    g = cbp.make_object('ground', [gp])
    m = bpy.data.materials.new('g')
    m.diffuse_color = (0.25, 0.24, 0.23, 1)
    g.data.materials.append(m)
    # placeholder cats as boxes at fighter marks
    for f in ('mango', 'cash'):
        pos = cbp.LAYOUT['fighters'][f]['pos']
        bpy.ops.mesh.primitive_cube_add(size=1, location=cbp.gvec([pos[0], pos[1] + 0.14, pos[2]]))
        c = bpy.context.active_object
        c.scale = (0.12, 0.45, 0.28)
        c.rotation_euler = (0, 0, np.radians(cbp.LAYOUT['fighters'][f]['yawDeg']))
        mm = bpy.data.materials.new('cat' + f)
        mm.diffuse_color = (0.85, 0.45, 0.1, 1) if f == 'mango' else (0.05, 0.05, 0.05, 1)
        c.data.materials.append(mm)
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'
    sh = sc.display.shading
    sh.light = 'STUDIO'
    sh.color_type = 'MATERIAL'
    sh.show_cavity = True
    sh.cavity_type = 'BOTH'
    sh.show_shadows = True
    # three.js renders single-sided: cull back faces so flipped parts show up as holes
    sh.show_backface_culling = True
    sc.display.shading.show_object_outline = False
    sc.render.resolution_x = 390
    sc.render.resolution_y = 844
    sc.render.resolution_percentage = 100
    extra = {
        'q34': dict(pos=[-3.6, 2.2, 4.6], target=[0.0, 0.7, -0.8], fov=40),
        'side': dict(pos=[-7.5, 1.2, -0.9], target=[0.0, 0.7, -0.9], fov=34),
        'front': dict(pos=[0.0, 0.9, 5.5], target=[0.0, 0.65, 0.0], fov=26),
        'rear34': dict(pos=[3.6, 2.0, -7.0], target=[0.0, 0.7, -1.0], fov=40),
        'top': dict(pos=[0.0, 9.0, -0.9], target=[0.0, 0.0, -0.9], fov=34),
        'grille': dict(pos=[0.25, 0.75, 2.4], target=[0.0, 0.68, 1.3], fov=40),
        'pile34': dict(pos=[3.2, 1.5, 2.6], target=[1.7, 0.25, 0.45], fov=40),
        'pileback': dict(pos=[0.6, 1.4, -1.6], target=[1.7, 0.25, 0.45], fov=44),
        'crate': dict(pos=[-0.6, 1.3, -1.0], target=[-2.0, 0.35, -3.2], fov=46),
        'curb': dict(pos=[0.2, 1.2, -2.4], target=[-1.5, 0.3, -5.4], fov=50),
    }
    for s in shots:
        if s in cbp.LAYOUT['cameras']:
            cam = cbp.make_camera('cam_' + s, shot=s)
        else:
            e = extra[s]
            cam = cbp.make_camera('cam_' + s, pos=e['pos'], target=e['target'], fov=e['fov'])
        sc.camera = cam
        if s in ('side', 'front', 'top', 'q34', 'rear34', 'pile34', 'pileback'):
            sc.render.resolution_x, sc.render.resolution_y = 900, 600
            cam.data.sensor_fit = 'VERTICAL'
        else:
            sc.render.resolution_x, sc.render.resolution_y = 390, 844
        sc.render.filepath = os.path.join(cbp.BUILD, 'preview_%s_%s.png' % (asset, s))
        bpy.ops.render.render(write_still=True)
        print('wrote', sc.render.filepath)


main()
