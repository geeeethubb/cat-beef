"""Street set build: geometry -> Cycles golden-hour bake -> street.glb + train.glb.

  blender -b --factory-startup --python-exit-code 1 -P assets-src/street/build.py -- [--quick] [--res 2048]
          [--samples 96] [--vsamples 256] [--expo 1.0] [--sky 1.35] [--amb 0.20,0.21,0.24] [--outdir DIR]
          [--save-blend]

--quick: 512 px atlases, few samples (layout/composition checks). Outputs: public/assets/set/street.glb, train.glb
(or --outdir, e.g. assets-src/street/_build/glb for review builds); working files (raw bakes, report.json,
optional .blend) in assets-src/street/_build/.
--sky scales the bake world (sky fill), --amb is a flat ambient floor (linear RGB, x albedo) added to every baked
value so occluded corners never crush to black under the runtime ACES curve. --floor r,g,b / --toe k: a soft warm
black level, out = x + floor * exp(-lum(x) / k), so the darkest baked radiance lands near (36, 29, 23) on screen
(the concept art's darkest el steel) while values above ~0.1 are untouched.
"""
import json
import math
import os
import sys
import time

sys.dont_write_bytecode = True   # keep __pycache__ out of the source tree
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import bmesh  # noqa: E402
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Vector  # noqa: E402

from cb import blend as B  # noqa: E402
from cb import bg, deli, el, ground, mats, props, sky, train  # noqa: E402
from cb import detail as DT  # noqa: E402
from cb.mesh import MB  # noqa: E402
from cb import util  # noqa: E402
from cb.util import LAYOUT, bl, hex_lin, p  # noqa: E402


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    a = {"quick": False, "res": 2048, "samples": 96, "vsamples": 256, "expo": 1.0, "save_blend": False,
         "amb": (0.20, 0.21, 0.24), "sky": 1.35, "outdir": None, "floor": (0.040, 0.031, 0.023), "toe": 0.03}
    i = 0
    while i < len(argv):
        k = argv[i]
        if k == "--quick":
            a["quick"] = True
        elif k == "--save-blend":
            a["save_blend"] = True
        elif k in ("--res", "--samples", "--vsamples"):
            a[k[2:]] = int(argv[i + 1])
            i += 1
        elif k in ("--expo", "--sky", "--toe"):
            a[k[2:]] = float(argv[i + 1])
            i += 1
        elif k in ("--amb", "--floor"):
            a[k[2:]] = tuple(float(x) for x in argv[i + 1].split(","))
            i += 1
        elif k == "--outdir":
            a["outdir"] = argv[i + 1]
            i += 1
        i += 1
    if a["quick"]:
        a["res"], a["samples"], a["vsamples"] = 512, 16, 32
    return a


ARGS = parse_args()
ATLAS_GROUPS = ("deli_lo", "deli_awning", "deli_wall", "deli_trim", "deli_int", "props", "bg_near")
REPORT = {"args": ARGS, "objects": {}, "textures": {}, "timings": {}}
WORK = p(util.BUILD, "out")
os.makedirs(WORK, exist_ok=True)


# ---------------------------------------------------------------- scene setup

def setup_lighting():
    sc = bpy.context.scene
    lt = LAYOUT["lights"]
    sun = bpy.data.lights.new("Sun", "SUN")
    sun.color = hex_lin(lt["envSunColor"])
    sun.energy = 4.6
    sun.angle = math.radians(2.2)
    ob = bpy.data.objects.new("Sun", sun)
    sc.collection.objects.link(ob)
    d = Vector(bl(lt["envSunDir"])).normalized()           # direction the light travels (Blender space)
    ob.rotation_euler = (-d).to_track_quat("Z", "Y").to_euler()
    w = bpy.data.worlds.new("World")
    sc.world = w
    sky.world_nodes(w, strength=0.95 * ARGS["sky"])
    try:
        w.light_settings.distance = 1.2   # AO distance used by AO shader nodes
    except Exception:
        pass
    sc.render.film_transparent = False
    sc.view_settings.view_transform = "Standard"


def no_rays(ob, shadow=False, diffuse=False, glossy=False, camera=True):
    ob.visible_shadow = shadow
    ob.visible_diffuse = diffuse
    ob.visible_glossy = glossy
    ob.visible_transmission = False
    ob.visible_volume_scatter = False
    ob.visible_camera = camera


def proxies(col):
    """Shadow/bounce stand-in for the hero sedan (other track, not exported). sedan.glb ships no ground shadow, so
    the street bake carries it. The boxes and the crate are NOT proxied any more: boxes.glb and props.glb ship
    their own shadow decals (boxes_shadow, props_shadow), and the boxes fly away at the KO."""
    from cb.mesh import MB
    mb = MB("proxies")
    car = LAYOUT["car"]
    cx, cy, cz = car["center"]
    hl, hw = car["length"] / 2, car["width"] / 2
    zf = car.get("frontZ", cz + hl)
    zr = zf - car["length"]
    mb.box((cx - hw, 0.28, zr), (cx + hw, 0.95, zf), "proxy")
    mb.box((cx - hw + 0.12, 0.95, zr + 0.55), (cx + hw - 0.12, 1.4, zf - 1.85), "proxy")
    for zz in (zf - 0.85, zr + 0.85):
        for s in (-1, 1):
            mb.cyl((cx + s * (hw - 0.25), 0.33, zz), (cx + s * (hw + 0.0), 0.33, zz), 0.33, "proxy", n=10)
    ob = B.to_object(mb, "proxies", col)
    return ob


# ---------------------------------------------------------------- helpers

def copy_uvs(src, dst, uv_name="atlas"):
    """dst must have the same topology as src (instanced bays / cars)."""
    if uv_name not in dst.data.uv_layers:
        dst.data.uv_layers.new(name=uv_name)
    a = np.empty(len(src.data.loops) * 2, np.float32)
    src.data.uv_layers[uv_name].data.foreach_get("uv", a)
    dst.data.uv_layers[uv_name].data.foreach_set("uv", a)


def delete_faces_with_attr(ob, value=1):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    lay = bm.faces.layers.int.get("fattr")
    if lay is not None:
        kill = [f for f in bm.faces if f[lay] == value]
        bmesh.ops.delete(bm, geom=kill, context="FACES")
    bm.to_mesh(ob.data)
    bm.free()


def toe(rgb):
    """Soft warm black level on final radiance (see --floor / --toe)."""
    lum = rgb @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    return rgb + np.array(ARGS["floor"], np.float32) * np.exp(-np.maximum(lum, 0.0) / ARGS["toe"])[..., None]


def finish_atlas(name, px, expo, quality=88, albedo=None):
    """Ambient floor (albedo x --amb), scale, warm toe, box-filter 2x, write JPG; returns path."""
    rgb = px[..., :3]
    if albedo is not None:
        rgb = rgb + albedo * np.array(ARGS["amb"], np.float32)
    rgb = toe(rgb * expo)
    rgb = B.downsample2(rgb)
    np.save(p(WORK, name + "_raw.npy"), rgb.astype(np.float16))
    path = p(WORK, name + ".jpg")
    size = B.write_image(np.clip(rgb, 0, 1), path, quality=quality)
    REPORT["textures"][name + ".jpg"] = {"px": rgb.shape[1], "bytes": size}
    return path


def stats(name, arr):
    a = arr[..., :3].reshape(-1, 3)
    lum = a @ np.array([0.2126, 0.7152, 0.0722])
    nz = lum > 1e-4
    if nz.sum() == 0:
        return
    q = np.percentile(lum[nz], [5, 50, 95, 99.5])
    B.log("%s radiance luminance p5 %.3f p50 %.3f p95 %.3f p99.5 %.3f" % (name, *q))
    REPORT["timings"].setdefault("stats", {})[name] = [round(float(x), 4) for x in q]


def set_props(ob, **kw):
    for k, v in kw.items():
        ob[k] = v


# ---------------------------------------------------------------- main

def main():
    t_all = time.perf_counter()
    B.reset()
    sc = bpy.context.scene
    B.register_materials(mats.library())
    col = B.coll("street")
    setup_lighting()
    B.cycles_setup(samples=ARGS["samples"], threshold=0.03, bounces=4)
    sc.render.bake.margin = 24

    groups = {}
    with B.Timer("geometry"):
        G = {}
        G.update(deli.build())
        G.update(ground.build())
        G.update(props.build())
        G.update(bg.build())
        REPORT["right_row_caps"] = G.pop("_caps")
        G["props"].extend(G.pop("_fence_posts"))
        G["glow"].extend(G.pop("_glow_bg"))
        # thin / small parts leave the atlases -> one vertex-lit detail mesh
        det = MB("detail")
        for k in ATLAS_GROUPS:
            if k in G:
                G[k], d = DT.split(G[k])
                REPORT["objects"].setdefault(k, {})["detail_faces"] = len(d.F)
                det.extend(d)
        G["detail"] = det
        objs = {}
        for k, mb in G.items():
            objs[k] = B.to_object(mb, "street_" + k, col)
        # el: template bay (atlas part) + instances; the bays' thin parts go to one vertex-lit mesh
        bay_mb, bay_z = el.build()
        bay_mb, bay_det = DT.split(bay_mb)
        bays = []
        el_det = MB("el_detail")
        for i, z in enumerate(bay_z):
            m = bay_mb.copy().translate((0.0, 0.0, z))
            bays.append(B.to_object(m, "el_bay_%02d" % i, col))
            d = bay_det.copy().translate((0.0, 0.0, z))
            if z < el.LACE_FAR_Z:
                d = DT.drop_attr(d, 2)            # column lacing only within ~30 m of the fight
            el_det.extend(DT.drop_attr(d, 1) if z < -40.0 else d)
        el_det_ob = B.to_object(el_det, "street_el_detail", col)
        tpl_i = min(range(len(bay_z)), key=lambda i: abs(bay_z[i] - 5.0))
        # train cars
        cars_mb, gang_mb = train.build()
        cars = [B.to_object(c, "train_car_%d" % i, col) for i, c in enumerate(cars_mb)]
        gang = B.to_object(gang_mb, "train_gangways", col)
        prox = proxies(col)
    # bake-time ray visibility
    for k in ("deli_glass", "steam"):
        no_rays(objs[k])
    for c in cars + [gang]:
        c.visible_shadow = False           # the train moves: never bake its shadow into the street
    objs["bg_far_r"].visible_shadow = False  # right row + towers: full height, but no shade on street/hood/deli
    cams = util.cameras()

    # ---------------- atlas bakes (COMBINED)
    # (group, output px, does the el deck shade it?)  The el's deck shadow on the deli ground floor and the
    # sidewalk in front of it is dropped on purpose (art direction: the awning and storefront read sunlit).
    ATLAS = [("deli_awning", 1024, False), ("deli_lo", 1024, False), ("deli_brick", deli.BRICK_PX, False),
             ("deli_wall", 1024, False), ("deli_trim", 1024, False), ("deli_int", 1024, False), ("props", 512, True),
             ("bg_near", 1024, True), ("el", 1024, True)]
    MANUAL_UV = {"deli_brick"}           # hand-packed in cb/deli.py brick_layout(): no smart project / repack
    baked = {}

    def el_shadow(on):
        for b_ in bays + [el_det_ob]:
            b_.visible_shadow = on

    for name, out_px, elsh in ATLAS:
        ob = bays[tpl_i] if name == "el" else objs.get(name)
        if ob is None:
            continue
        out_px = out_px // 4 if ARGS["quick"] else out_px
        el_shadow(elsh)
        with B.Timer("unwrap " + name):
            if name in MANUAL_UV:
                n = len(deli.brick_layout()[0])
            else:
                B.camera_density(ob, cams, floor=0.35, cap=3.0)
                n = B.atlas_unwrap(ob, margin=(2.5 if ARGS["quick"] else 5.0) / out_px, quick=ARGS["quick"])
            REPORT["objects"].setdefault(name, {})["islands"] = n
            REPORT["objects"][name]["uv_density_px_m"] = B.uv_density_report(ob, "atlas", out_px)
        t0 = time.perf_counter()
        px = B.bake_image(ob, out_px * 2, "COMBINED", margin=24, samples=ARGS["samples"])
        alb = B.bake_albedo(ob, out_px * 2)
        REPORT["timings"]["bake_" + name] = round(time.perf_counter() - t0, 1)
        stats(name, px)
        baked[name] = finish_atlas("street_" + name, px, ARGS["expo"], albedo=alb)
    el_shadow(True)
    # train (its own atlas; sunlit from the same fixed sun as it never turns)
    tob = cars[0]
    with B.Timer("unwrap train"):
        B.atlas_unwrap(tob, margin=0.006, use_cdens=False, quick=ARGS["quick"])
    for c in cars + [gang]:
        c.visible_shadow = True
    t0 = time.perf_counter()
    px = B.bake_image(tob, ARGS["res"], "COMBINED", margin=24, samples=ARGS["samples"])   # -> 1024 px (256 quick)
    alb = B.bake_albedo(tob, ARGS["res"])
    REPORT["timings"]["bake_train"] = round(time.perf_counter() - t0, 1)
    stats("train", px)
    train_tex = finish_atlas("train_body", px, ARGS["expo"], albedo=alb)
    for c in cars + [gang]:
        c.visible_shadow = False

    # ---------------- glass sheen (reflection bake on a mirror material)
    gob = objs["deli_glass"]
    no_rays(gob, camera=True)
    B.atlas_unwrap(gob, margin=0.01, use_cdens=False, quick=True)
    px = B.bake_image(gob, 512 if not ARGS["quick"] else 256, "COMBINED", margin=8, samples=max(16, ARGS["samples"] // 2))
    refl = B.downsample2(px[..., :3]) * ARGS["expo"]
    lum = refl @ np.array([0.2126, 0.7152, 0.0722])
    alpha = np.clip(0.16 + 0.55 * np.sqrt(np.clip(lum, 0, 1)), 0.16, 0.6)[..., None]
    glass_png = p(WORK, "street_glass.png")
    B.write_image(np.concatenate([np.clip(refl, 0, 1), alpha], axis=-1), glass_png)

    # ---------------- vertex light bakes
    vlit = {"ground_street": "asphalt", "ground_walk": "sidewalk", "posters": "posters"}
    for k in ("bg_far", "bg_far_r", "fence", "decals"):
        if k in objs:
            vlit[k] = None
    white = B.get_mat("bake_white")
    for name in list(vlit):
        ob = objs[name]
        el_shadow(name != "ground_walk")
        t0 = time.perf_counter()
        saved = None
        if name == "fence":
            # the chain-link cutout would put probes in the holes (fully transparent -> zero diffuse): bake the
            # panel as an opaque white sheet, then give it back its material so it shades the rest as a mesh
            saved = [s_.material for s_ in ob.material_slots]
            for s_ in ob.material_slots:
                s_.material = white
        lit_c, lp_, lv_, st_ = B.bake_light_corners(ob, samples=ARGS["vsamples"])
        st_.pop("_raw"), st_.pop("_pts")
        REPORT["objects"].setdefault(name, {})["probe"] = st_
        pts_ = B.corners_to_points(ob, lit_c, lv_)
        ca = ob.data.color_attributes.get("Lit") or ob.data.color_attributes.new("Lit", "FLOAT_COLOR", "POINT")
        ca.data.foreach_set("color", np.concatenate([pts_, np.ones((len(pts_), 1), np.float32)], axis=1).ravel())
        if saved is not None:
            for s_, m_ in zip(ob.material_slots, saved):
                s_.material = m_
        REPORT["timings"]["vbake_" + name] = round(time.perf_counter() - t0, 1)
    objs["bg_far"] = B.join([objs["bg_far"], objs.pop("bg_far_r")], "street_bg_far")
    vlit.pop("bg_far_r")
    # detail meshes last: remember per-face tints, then bake light on a plain white diffuse, per corner (probes
    # pulled toward each face centre: the corners of thin parts sit inside the parts they meet)
    det_tint = {}
    det_lit = {}
    det_mat = {}
    for dob in (objs["detail"], el_det_ob):
        names = [s_.material.name if s_.material else "" for s_ in dob.material_slots]
        mi = np.empty(len(dob.data.polygons), np.int32)
        dob.data.polygons.foreach_get("material_index", mi)
        det_tint[dob.name] = np.array([DT.DETAIL_TINT.get(names[i], (0.5, 0.5, 0.5)) for i in mi], np.float32)
        det_mat[dob.name] = (names, mi)
        dob.data.materials.clear()
        dob.data.materials.append(white)
    for dob in (objs["detail"], el_det_ob):
        el_shadow(True)
        t0 = time.perf_counter()
        lit_c, lp_, lv_, st_ = B.bake_light_corners(dob, samples=ARGS["vsamples"])
        det_lit[dob.name] = (lit_c, lp_)
        raw_, pts_ = st_.pop("_raw"), st_.pop("_pts")
        # per-material share of corners whose probe saw no light (before the fill), with a few sample positions
        names_, mi_ = det_mat[dob.name]
        zl = (raw_ @ np.array([0.2126, 0.7152, 0.0722], np.float32)) < 2e-3
        cm = mi_[lp_]
        zb = {}
        for k_ in np.unique(cm):
            sel = cm == k_
            zz = np.nonzero(sel & zl)[0]
            zb[names_[k_]] = {"corners": int(sel.sum()), "zero": round(float(zl[sel].mean()), 3),
                              "at": [[round(float(c), 2) for c in pts_[q]] for q in zz[:: max(1, len(zz) // 4)][:4]]}
        st_["zero_by_mat"] = zb
        REPORT["objects"].setdefault(dob.name, {})["probe"] = st_
        REPORT["timings"]["vbake_" + dob.name] = round(time.perf_counter() - t0, 1)

    if ARGS["save_blend"]:
        bpy.ops.wm.save_as_mainfile(filepath=p(util.BUILD, "street_baked.blend"))

    # ---------------- export materials + props
    export = []
    expo = ARGS["expo"]

    def atlas_export(ob, tex_path, mat_name, **pr):
        m = B.export_material(mat_name, tex_path)
        B.finalize_for_export(ob, m, keep_uv="atlas")
        set_props(ob, cb_unlit=True, **pr)
        export.append(ob)

    el_shadow(True)
    for name, _, _ in ATLAS:
        if name != "el" and name in baked:
            atlas_export(objs[name], baked[name], "street_" + name)
    # el: copy template UVs to all bays, LOD far bays, join
    for i, b in enumerate(bays):
        if b is not bays[tpl_i]:
            copy_uvs(bays[tpl_i], b)
    for i, b in enumerate(bays):
        if bay_z[i] < -40.0:
            delete_faces_with_attr(b, 1)
        if bay_z[i] < el.LACE_FAR_Z:
            delete_faces_with_attr(b, 2)
    el_ob = B.join(bays, "street_el")
    atlas_export(el_ob, baked["el"], "street_el")
    # vertex-lit
    tile_tex = {"asphalt": util.tex("street_asphalt.jpg"), "sidewalk": util.tex("street_walk.jpg"),
                "posters": util.tex("street_posters.jpg")}
    for name, kind in vlit.items():
        ob = objs[name]
        ca = ob.data.color_attributes["Lit"]
        a = np.empty(len(ob.data.vertices) * 4, np.float32)
        ca.data.foreach_get("color", a)
        a = a.reshape(-1, 4)
        texp = tile_tex.get(kind) if kind else bg.texture_for(name)
        rho = DT.grunge_mean(texp) if texp else 0.5          # mean linear albedo of the tiled texture
        lit_f = (a[:, :3] + np.array(ARGS["amb"], np.float32)) * expo
        a[:, :3] = toe(lit_f * rho) / rho
        a[:, 3] = 1.0
        ca.data.foreach_set("color", a.ravel())
        REPORT["objects"].setdefault(name, {})["tex_mean_lin"] = round(rho, 4)
        m = B.export_material("street_" + name, texp, vertex_color="Lit", blend=(name == "fence"),
                              double=(name == "fence"))
        B.finalize_for_export(ob, m, keep_uv="tile", keep_color="Lit")
        set_props(ob, cb_unlit=True)
        if name == "fence":
            # alpha BLEND (the mipmaps fade the wire to a grey haze instead of alpha-test dots); the tiny alpha test
            # only discards empty texels so they do not write depth; origin at the panel centre for sorting
            set_props(ob, cb_alphaTest=0.02, cb_doubleSide=True)
            fz = LAYOUT["fence"]
            B.set_origin(ob, bl((fz["x"], fz["height"] / 2, (fz["zFrom"] + fz["zTo"]) / 2)))
        export.append(ob)
    # detail: per-corner colour = baked light x tint / mean(grunge), one draw call
    gpath = util.tex("street_grunge.jpg")
    gmean = DT.grunge_mean(gpath)
    REPORT["grunge_mean_lin"] = gmean
    for dob in (objs["detail"], el_det_ob):
        me = dob.data
        lit_c, lp = det_lit[dob.name]
        tint = det_tint[dob.name]
        col_ = toe((lit_c + np.array(ARGS["amb"], np.float32)) * tint[lp] * expo) / gmean
        ca = me.color_attributes.new("Col", "FLOAT_COLOR", "CORNER")
        ca.data.foreach_set("color", np.concatenate([col_, np.ones((len(col_), 1), np.float32)], axis=1).ravel())
    dj = B.join([objs["detail"], el_det_ob], "street_detail")
    m = B.export_material("street_detail", gpath, vertex_color="Col")
    B.finalize_for_export(dj, m, keep_uv="tile", keep_color="Col")
    set_props(dj, cb_unlit=True)
    export.append(dj)
    # glass sheen overlay
    m = B.export_material("street_glass", glass_png, blend=True)
    B.finalize_for_export(gob, m, keep_uv="atlas")
    set_props(gob, cb_unlit=True)
    export.append(gob)
    # glow cards (emissive, Lambert path in loadSet)
    gl = objs["glow"]
    m = B.export_material("street_glow", None, color=(0.0, 0.0, 0.0), emissive_path=bg.glow_texture())
    B.finalize_for_export(gl, m, keep_uv="tile")
    set_props(gl, cb_emissive="#ffffff", cb_emissiveIntensity=1.6)
    export.append(gl)
    lg = objs["lamp_glow"]
    m = B.export_material("street_lamp_glow", None, color=(0.0, 0.0, 0.0))
    B.finalize_for_export(lg, m, keep_uv=None)
    set_props(lg, cb_name="lamp_glow", cb_emissive="#ffd29e", cb_emissiveIntensity=2.4)
    export.append(lg)
    # steam
    st = objs["steam"]
    m = B.export_material("street_steam", util.tex("steam.png"), blend=True, double=True)
    B.finalize_for_export(st, m, keep_uv="tile")
    set_props(st, cb_unlit=True, cb_doubleSide=True, cb_name="manhole_steam")
    B.set_origin(st, bl(tuple(LAYOUT["manhole"]["pos"])))
    export.append(st)
    # sky dome + vista matte painting (vertex colours x street_vista.jpg, unlit, no fog, drawn first)
    smb = sky.dome()
    n_dome = len(smb.V)
    smb.extend(sky.vista())
    sob = B.to_object(smb, "street_sky", col)
    cols = sky.vertex_colors(smb, n_dome)
    ca = sob.data.color_attributes.new("Lit", "FLOAT_COLOR", "POINT")
    ca.data.foreach_set("color", np.array([c + (1.0,) for c in cols], np.float32).ravel())
    m = B.export_material("street_sky", util.tex("street_vista.jpg"), vertex_color="Lit")
    B.finalize_for_export(sob, m, keep_uv="tile", keep_color="Lit")
    set_props(sob, cb_unlit=True, cb_sky=True, cb_fog=False)
    export.append(sob)

    # ---------------- remove bake-only objects and export street.glb
    for o in [prox]:
        bpy.data.objects.remove(o, do_unlink=True)
    bpy.context.view_layer.update()
    for o in export:
        REPORT["objects"].setdefault(o.name, {})["tris"] = B.tri_count(o)
    out_dir = ARGS["outdir"] or util.OUT
    os.makedirs(out_dir, exist_ok=True)
    out_street = p(out_dir, "street.glb")
    B.export_glb(export, out_street)
    REPORT["street_glb_bytes"] = os.path.getsize(out_street)

    # ---------------- train.glb: root empty (cb_name train_root) + one joined body
    for i, c in enumerate(cars):
        if i:
            copy_uvs(cars[0], c)
    tb = B.join(cars, "train_body")
    m = B.export_material("train_body", train_tex)
    B.finalize_for_export(tb, m, keep_uv="atlas")
    set_props(tb, cb_unlit=True)
    root = bpy.data.objects.new("train_root", None)
    col.objects.link(root)
    root["cb_name"] = "train_root"
    tb.parent = root
    bpy.data.objects.remove(gang, do_unlink=True)
    REPORT["objects"]["train_body"] = {"tris": B.tri_count(tb)}
    out_train = p(out_dir, "train.glb")
    B.export_glb([root, tb], out_train)
    REPORT["train_glb_bytes"] = os.path.getsize(out_train)

    REPORT["timings"]["total"] = round(time.perf_counter() - t_all, 1)
    REPORT["tris_street"] = sum(v.get("tris", 0) for k, v in REPORT["objects"].items() if k.startswith("street_"))
    with open(p(util.BUILD, "report.json"), "w") as f:
        json.dump(REPORT, f, indent=1)
    B.log("done", json.dumps({k: REPORT[k] for k in ("street_glb_bytes", "train_glb_bytes", "tris_street")}))


main()
