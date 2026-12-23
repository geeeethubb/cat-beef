"""Cat Beef cat pipeline (headless Blender 5.2).

  blender -b --factory-startup --python-exit-code 1 -P assets-src/cats/build.py -- [--only mango,cash,base] [--voxel 1.5] [--tris 6800]
          [--dump_maps]   (also cache the bakes in _build/cache/ for repaint.py)
          [--profile hero|classic] [--hero_tris 11000] [--hero_res 1536] [--hero_ss 1] [--round 0.85] [--round_head 0.45]
          [--round_head_cash 0.22] [--tail_fluff 0.8] [--facet 0.2] [--soft_deg 8] [--hero_detail 0.40]
          [--hero_mesh designed|facets|planes] [--hero_w "body=0.10,face=0.30"] [--base_profile hero|classic]
          [--base_tris 8500] [--base_res 512] [--base_ss 2] [--sleeper_res 1024]

Profiles: with --profile hero (the default) every cat is built on rounded volumes cut into designed planes (cats3,
--hero_mesh designed): about --hero_tris body triangles for mango.glb and cash.glb (--hero_res coats), --base_tris
for cat_base.glb (the sleeper and the spectators, --base_res coats). The decimation keeps the face and ears dense;
variational shape approximation then groups the triangles into anatomy-sized planes per zone (planes.DESIGN_ZONES:
big on the torso and limbs, small on the face), flattens each plane and gives it one normal (custom split normals,
soft only where two planes meet within --soft_deg, or inside the armpit zones). The runtime blends a little of the
deformed triangle's own normal back in (primitive extras cbFacet, --facet). --hero_mesh facets is the cats2 mesh
(every triangle its own facet, --facet 0.9), --hero_mesh planes the earlier planarized small-plane mesh.
The hero anatomy is lean and leggy (a deep narrow chest, a tucked waist, slim tapering legs, round paws) with a soft
brow, cheek ruffs and a chest ruff that melts into the breastbone, a tufted tail tube (Mango's plume, Cash's bottle
brush) and (the fighters only) hackle fins that the 'hackles' morph raises; Cash keeps crisper head planes
(--round_head_cash) and a wedge skull, muzzle and brow. --base_profile classic or --profile classic build the
classic designed-plane meshes (cat_base then shares its UV layout with a classic mango.glb).

Builds public/assets/cats/{mango,cash,cat_base}.glb, coat_<name>.jpg, coats.json and
assets-src/cats/_build/report.json. Everything is procedural: SDF anatomy -> OpenVDB surface ->
QEM decimation (faceted) -> UV atlas -> Cycles bakes (position/normal/centroid/aux/AO) ->
numpy-painted coats -> contract rig + weights + shape keys -> glTF -> JSON post-process.
"""
import json
import math
import os
import sys
import time

sys.dont_write_bytecode = True  # keep __pycache__ out of the source tree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402
import numpy as np  # noqa: E402

from catlib import anatomy, atlas, bake, bl, coatpaint, contract, export, headset, mesher, paint, parts, planes, rig, sdf  # noqa: E402
from catlib.contract import bl_to_gl, gl_to_bl  # noqa: E402

T = {}
REPORT = {"timings_s": T}
FUR_BOUNCE = (0.085, 0.063, 0.042)   # emissive = coat x this (linear): warm fill in the shadow sides


def tick(key, t0):
    T[key] = round(time.perf_counter() - t0, 3)
    print("[cats] %-28s %7.2fs" % (key, T[key]))
    sys.stdout.flush()


def parse_args():
    a = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    opt = {"only": "base,mango,cash", "voxel": 1.5, "tris": 6800, "res": 1024, "ss": 2, "profile": "hero",
           "hero_tris": None, "hero_res": 1536, "hero_ss": 1, "base_tris": None, "base_res": 512, "base_ss": 2, "sleeper_res": 1024,
           "base_profile": "hero", "round": 0.85, "round_head": 0.45, "round_head_cash": 0.22, "tail_fluff": 0.8,
           "facet": None, "hero_detail": 0.40, "hero_mesh": "designed", "hero_w": "", "soft_deg": 8.0}
    i = 0
    while i < len(a):
        k = a[i].lstrip("-")
        if i + 1 < len(a) and not a[i + 1].startswith("--"):
            opt[k] = a[i + 1]
            i += 2
        else:
            opt[k] = True
            i += 1
    # mode defaults: the designed planes (cats3) carry more body triangles and a light facet blend; the cats2
    # irregular facets (--hero_mesh facets) fewer triangles and a strong one
    designed = opt["hero_mesh"] == "designed"
    for k, dv in (("hero_tris", (11000, 7000)), ("base_tris", (8500, 6000)), ("facet", (0.2, 0.9))):
        if opt[k] is None:
            opt[k] = dv[0] if designed else dv[1]
    opt["only"] = [s.strip() for s in str(opt["only"]).split(",") if s.strip()]
    opt["voxel"] = float(opt["voxel"]) / 1000.0
    opt["tris"] = int(opt["tris"])
    opt["res"] = int(opt["res"])
    opt["ss"] = max(1, int(opt["ss"]))
    for k in ("hero_tris", "hero_res", "hero_ss", "base_tris", "base_res", "base_ss", "sleeper_res"):
        opt[k] = max(1, int(opt[k]))
    for k in ("round", "round_head", "round_head_cash", "tail_fluff", "facet", "soft_deg"):
        opt[k] = float(opt[k])
    return opt


# ----------------------------------------------------------------------------- geometry

def hero_profile(opt, geo_variant):
    """Triangles, coat size and paint supersampling of a hero-profile mesh: the fighters (mango, cash) at --hero_*,
    cat_base (the sleeper and the four spectators, small on screen) at --base_tris / --base_res / --base_ss."""
    if geo_variant == "base":
        return {"tris": opt["base_tris"], "res": opt["base_res"], "ss": opt["base_ss"]}
    return {"tris": opt["hero_tris"], "res": opt["hero_res"], "ss": opt["hero_ss"]}


def hero_round_head(opt, variant):
    """Head softening for a hero variant: Cash keeps crisper head planes (his wedge face, art 08 and 12)."""
    return opt["round_head_cash"] if variant == "cash" else opt["round_head"]


# keep-detail weights of the hero facets by region (--hero_w "face=0.7,body=0.1" overrides for experiments)
HERO_DETAIL = {"body": 0.02, "paws": 0.20, "head": 0.30, "face": 0.45, "ears": 0.50, "slot": 0.92, "eyes": 0.80}
# the designed planes (--hero_mesh designed) need fewer triangles in the face (its planes are 0.5-3 cm2, not single
# triangles) and more on the body, whose planes must keep a round silhouette
DESIGN_DETAIL = {"body": 0.10, "paws": 0.22, "head": 0.22, "face": 0.30, "ears": 0.45, "slot": 0.92, "eyes": 0.80}


def hero_weight_cfg(opt):
    cfg = dict(DESIGN_DETAIL if opt.get("hero_mesh") == "designed" else HERO_DETAIL)
    for kv in str(opt.get("hero_w") or "").split(","):
        if "=" in kv:
            k, v = kv.split("=")
            cfg[k.strip()] = float(v)
    return cfg


def hero_detail_weights(P, L=None, cfg=None):
    """Keep-detail weights of the hero facets (glTF): the face densest (eye windows and the mouth slot at full
    density, so the eyeballs, lids and teeth fit), then the head and ears, the paws, the body the coarsest: the
    body planes are a few square centimetres, big enough to read at the game's lenses (art 02, 08, 12). With the
    landmarks L the mouth slot keeps full density to its corners: coarse triangles there bridged the slot, and the
    open jaw stretched them into dark fur walls at the corners of the gape."""
    c = dict(HERO_DETAIL, **(cfg or {}))
    hc = np.array([0.0, 0.337, 0.25])
    d = np.linalg.norm((P - hc) / np.array([0.075, 0.07, 0.08]), axis=1)
    head = mesher._sstep(1.05, 0.85, d)
    face = mesher._sstep(0.235, 0.27, P[:, 2]) * head
    ears = (P[:, 1] > 0.375) * mesher._sstep(0.015, 0.03, np.abs(P[:, 0])) * (P[:, 2] > 0.17)
    paws = mesher._sstep(0.05, 0.03, P[:, 1])
    w = np.maximum.reduce([np.full(len(P), c["body"]), paws * c["paws"], head * c["head"], face * c["face"], ears * c["ears"]])
    if L is not None:
        rel = P - L["slot_H"]
        sa, sb = rel @ L["slot_n"], rel @ L["slot_f"]
        slot = (np.abs(sa) < 0.007) & (np.abs(P[:, 0]) < anatomy.slot_w_at(L, sb) + 0.008) & (sb > L["slot_back"] - 0.004) & (P[:, 2] > 0.2)
        w = np.where(slot, c["slot"], w)
        x, y, z = P[:, 0], P[:, 1], P[:, 2]
        win = np.minimum(anatomy.Almond(L, "L").fn(x, y, z), anatomy.Almond(L, "R").fn(x, y, z))
        w = np.maximum(w, c["eyes"] * mesher._sstep(0.006, 0.0025, win))
    return np.minimum(0.92, w)


def make_hackle_fins(sample, variant):
    """The fight-hackle fins (parts.hackle_fins) as their own object, standing (raised) for the UV atlas and the
    attribute bakes; join_hackle_fins puts them into the body at rest before the rig. Their raised positions, base
    skin points and fin ids ride along as POINT attributes (fin_up, fin_base, fin) for the weights and the 'hackles'
    shape key; strip_fin_attrs removes them before export."""
    d = parts.hackle_fins(sample, variant)
    fo = bl.obj_from_gl("hackles", d["up"], d["faces"])
    me = fo.data
    a = me.attributes.new("fin", "FLOAT", "POINT")
    a.data.foreach_set("value", np.ascontiguousarray(d["ids"], np.float32))
    bake.add_point_vec_attr(fo, "fin_up", gl_to_bl(d["up"]))
    bake.add_point_vec_attr(fo, "fin_base", gl_to_bl(d["base"]))
    bake.add_point_vec_attr(fo, "fin_rest", gl_to_bl(d["verts"]))
    bake.add_point_vec_attr(fo, "aux", np.zeros((len(d["verts"]), 3)))
    planes.set_smooth_normals(fo)
    return fo, {"fins": int(d["count"]), "tris": len(d["faces"]), "verts": int(len(d["verts"]))}


def _fin_rest(fo):
    me = fo.data
    r = np.empty(len(me.vertices) * 3, np.float32)
    me.attributes["fin_rest"].data.foreach_get("vector", r)
    return r.reshape(-1, 3).astype(np.float64)


def fins_to_rest(fo):
    """Fins back inside the back (before the AO bake and the join)."""
    bl.set_verts(fo.data, _fin_rest(fo))


def join_hackle_fins(body, fo):
    """Join the fins (at rest) into the body mesh: one primitive, one draw call, the 'hackles' key raises them."""
    fins_to_rest(fo)
    a = fo.data.attributes.get("fin_rest")
    if a is not None:
        fo.data.attributes.remove(a)
    bl.make_active(body, also_select=[fo])
    bpy.ops.object.join()
    return body


def strip_fin_attrs(body):
    for nm in ("fin", "fin_up", "fin_base"):
        a = body.data.attributes.get(nm)
        if a is not None:
            body.data.attributes.remove(a)


# SDF sampling boxes (glTF metres, lo and hi corners). The hero tail plume reaches z -0.388 and y 0.580 at rest: the
# classic box cut it off flat there (two 30-37 cm² caps on the back and top of the tail)
CLASSIC_GRID = ((-0.1, -0.004, -0.355), (0.1, 0.54, 0.34))
HERO_GRID = ((-0.105, -0.004, -0.425), (0.105, 0.62, 0.345))   # cats4: the bigger plume (was -0.1 .. 0.1, y 0.60, z -0.405)


def build_geometry(J, geo_variant, opt, anat=None, hero=False):
    t0 = time.perf_counter()
    anat = anat or geo_variant
    if hero:
        # cats4 (c4-3): the plush fighter body on Mango and Cash; cat_base keeps the cats3 body (anatomy.PLUSH)
        node, L = anatomy.build_body(J, anat, round_body=opt["round"], round_head=hero_round_head(opt, anat), tail_fluff=opt["tail_fluff"],
                                     hero=True, plush=geo_variant in ("mango", "cash"))
    else:
        node, L = anatomy.build_body(J, anat)
    grid = sdf.Grid(*(HERO_GRID if hero else CLASSIC_GRID), opt["voxel"])
    f = sdf.evaluate(node, grid)
    tick(geo_variant + ".sdf_eval", t0)

    # sampler for the chain guide and the hackle fins (trilinear on the grid)
    def sample(Q):
        g = (Q - grid.lo[None, :]) / grid.h
        i0 = np.clip(np.floor(g).astype(int), 0, np.array(grid.shape) - 2)
        fr = g - i0
        acc = 0.0
        for dx in (0, 1):
            for dy in (0, 1):
                for dz in (0, 1):
                    wgt = (fr[:, 0] if dx else 1 - fr[:, 0]) * (fr[:, 1] if dy else 1 - fr[:, 1]) * (fr[:, 2] if dz else 1 - fr[:, 2])
                    acc = acc + wgt * f[i0[:, 0] + dx, i0[:, 1] + dy, i0[:, 2] + dz]
        return acc
    if hero:   # the lips' outer edge in the slot plane, for the painter's lip band (paint.Regions.lip_in)
        L["lip_out"] = anatomy.lip_outline(L, sample)
    t0 = time.perf_counter()
    high, _ = mesher.build_high("high_" + geo_variant, f, grid, smooth_iters=3)
    tick(geo_variant + ".extract", t0)
    REPORT.setdefault(geo_variant, {})["high_verts"] = len(high.data.vertices)
    t0 = time.perf_counter()
    low = bpy.data.objects.new("body", high.data.copy())
    low.data.name = "body_geo"
    bl.link(low)
    facets_mesh = hero and opt["hero_mesh"] == "facets"
    designed = hero and opt["hero_mesh"] == "designed"
    if facets_mesh or designed:
        # irregular facets: collapse decimation without the X mirror (the mirror left non-manifold fins on the
        # midline), the face, ears and toes densest, the body the coarsest, so the planes differ in angle enough
        # for the runtime facet blend to show them (art 02, 08, 12: big crisp planes on the body)
        w = hero_detail_weights(mesher.verts_gl(low), L, hero_weight_cfg(opt))
        n = mesher.decimate(low, hero_profile(opt, geo_variant)["tris"], detail=w, detail_factor=float(opt["hero_detail"]),
                            symmetric=False)
    else:
        w = mesher.detail_weights(mesher.verts_gl(low))
        # hero planes: a weaker head bias (the body needs the density for round silhouettes and small facets)
        dfac = float(opt["hero_detail"]) if hero else float(opt.get("detail_factor", mesher.DETAIL_FACTOR))
        n = mesher.decimate(low, opt["hero_tris"] if hero else opt["tris"], detail=w, detail_factor=dfac)
    tick(geo_variant + ".decimate", t0)
    REPORT[geo_variant]["body_tris"] = n
    bpy.data.objects.remove(high, do_unlink=True)
    t0 = time.perf_counter()
    if designed:
        # the concept's designed planes (art 02, 03, 08, 12): the decimated triangles grouped into anatomy-aligned
        # planes, flattened, one normal per plane (averaged only across soft turns); the runtime adds a little of
        # the deformed triangle's own normal (cbFacet) so the planes stay crisp when skinning bends them
        REPORT[geo_variant]["planes"] = planes.design_planes(low, L, J)
        REPORT[geo_variant]["plane_normals"] = dict(zip(("corners", "soft"), planes.set_plane_normals(low, soft_deg=opt["soft_deg"])))
        REPORT[geo_variant]["facets"] = mesher.facet_stats(low)
        REPORT[geo_variant]["non_manifold"] = dict(zip(("many_faces", "open"), mesher.non_manifold_edges(low)))
    elif facets_mesh:
        # every triangle is its own facet: smooth normals split only at sharp edges (eye windows, the lip line, ear
        # rims); the runtime mixes the deformed triangle's own normal in by cbFacet
        REPORT[geo_variant]["sharp_edges"] = planes.set_smooth_normals(low)
        REPORT[geo_variant]["facets"] = mesher.facet_stats(low)
        REPORT[geo_variant]["non_manifold"] = dict(zip(("many_faces", "open"), mesher.non_manifold_edges(low)))
    elif hero:
        # small facets on the rounded volumes, smooth normals (the runtime adds the facet normal back)
        REPORT[geo_variant]["planes"] = planes.planarize_body(low, L, zones_cfg=planes.HERO_ZONES, caps=planes.HERO_CAPS,
                                                              merge_cfg=planes.HERO_MERGE)
        REPORT[geo_variant]["sharp_edges"] = planes.set_smooth_normals(low)
    else:
        REPORT[geo_variant]["planes"] = planes.planarize_body(low, L)
        planes.set_region_normals(low)      # one shared normal per designed plane (custom split normals)
    tick(geo_variant + ".planes", t0)

    return low, L, sample


def make_part(name, d, smooth=False):
    ob = bl.obj_from_gl(name, d["verts"], d["faces"].tolist() if isinstance(d["faces"], np.ndarray) else d["faces"])
    ob.data.name = name + "_geo"
    if d.get("uv") is not None:
        uvl = ob.data.uv_layers.new(name="UVMap")
        lv = np.empty(len(ob.data.loops), np.int32)
        ob.data.loops.foreach_get("vertex_index", lv)
        uvl.data.foreach_set("uv", np.ascontiguousarray(d["uv"][lv], np.float32).ravel())
    if d.get("aux") is not None:
        bake.add_point_vec_attr(ob, "aux", d["aux"])
    rig.assign_groups(ob, list(d["groups"].keys()), np.stack(list(d["groups"].values()), 1))
    if smooth:
        bl.shade_smooth(ob.data)
    return ob


# ----------------------------------------------------------------------------- UV atlas

def _uv_area_ratio(ob, face_mask):
    me = ob.data
    tri = bl.tris_np(me)
    co = bl.verts_np(me)
    uv = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers.active.data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 3, 2).astype(np.float64)
    a3 = 0.5 * np.linalg.norm(np.cross(co[tri[:, 1]] - co[tri[:, 0]], co[tri[:, 2]] - co[tri[:, 0]]), axis=1)
    e1 = uv[:, 1] - uv[:, 0]
    e2 = uv[:, 2] - uv[:, 0]
    a2 = 0.5 * np.abs(e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0])
    m = face_mask
    return a2[m].sum() / max(a3[m].sum(), 1e-12)


def _scale_uv_faces(ob, face_mask, s):
    me = ob.data
    uv = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers.active.data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2)
    ls = np.empty(len(me.polygons), np.int32)
    me.polygons.foreach_get("loop_start", ls)
    lt = np.empty(len(me.polygons), np.int32)
    me.polygons.foreach_get("loop_total", lt)
    loops = np.concatenate([np.arange(a, a + b) for a, b in zip(ls[face_mask], lt[face_mask])]) if face_mask.any() else np.array([], int)
    uv[loops] *= s
    me.uv_layers.active.data.foreach_set("uv", uv.ravel())


def _smart(ob, face_mask, angle=66.0):
    me = ob.data
    if not me.uv_layers:
        me.uv_layers.new(name="UVMap")
    bl.make_active(ob)
    me.polygons.foreach_set("select", face_mask)
    me.update()
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_mode(type="FACE")
    bpy.ops.uv.smart_project(angle_limit=math.radians(angle), island_margin=0.0, area_weight=0.0,
                             correct_aspect=True, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode="OBJECT")


def _loop_uvs(me):
    uv = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers.active.data.foreach_get("uv", uv)
    return uv.reshape(-1, 2).astype(np.float64)


def _set_loop_uvs(me, uv):
    me.uv_layers.active.data.foreach_set("uv", np.ascontiguousarray(uv, np.float32).ravel())


def _island_loops(ob):
    """Loop indices of each UV island (faces joined across edges whose UVs match at both ends)."""
    import bmesh
    me = ob.data
    bm = bmesh.new()
    bm.from_mesh(me)
    uvl = bm.loops.layers.uv.active
    parent = list(range(len(bm.faces)))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a
    for e in bm.edges:
        lk = list(e.link_loops)
        if len(lk) != 2:
            continue
        la, lb = lk
        a1, a2 = la[uvl].uv, la.link_loop_next[uvl].uv
        if lb.vert == la.vert:
            b1, b2 = lb[uvl].uv, lb.link_loop_next[uvl].uv
        else:
            b1, b2 = lb.link_loop_next[uvl].uv, lb[uvl].uv
        if (a1 - b1).length < 1e-6 and (a2 - b2).length < 1e-6:
            ra, rb = find(la.face.index), find(lb.face.index)
            if ra != rb:
                parent[max(ra, rb)] = min(ra, rb)
    roots = [find(f.index) for f in bm.faces]
    bm.free()
    ls = np.empty(len(me.polygons), np.int32)
    me.polygons.foreach_get("loop_start", ls)
    lt = np.empty(len(me.polygons), np.int32)
    me.polygons.foreach_get("loop_total", lt)
    groups = {}
    for fi, r in enumerate(roots):
        groups.setdefault(r, []).append(fi)
    return [np.concatenate([np.arange(ls[f], ls[f] + lt[f]) for f in faces]) for _, faces in sorted(groups.items())]


def _pad_islands(ob, pad):
    """Inflate every UV island of `ob` along its principal axes by `pad` (UV units) so the next pack leaves a moat
    of about `pad` around it. Returns what _unpad_islands needs."""
    me = ob.data
    uv = _loop_uvs(me)
    rec = []
    for loops in _island_loops(ob):
        q = uv[loops]
        c = q.mean(0)
        d = q - c
        _, E = np.linalg.eigh(d.T @ d)
        loc = d @ E
        h = np.maximum(np.abs(loc).max(0), 1e-5)
        infl = (loc * ((h + pad) / h)) @ E.T
        rec.append((loops, d.copy(), infl))
        uv[loops] = c + infl
    _set_loop_uvs(me, uv)
    return rec


def _unpad_islands(ob, rec):
    """Put each island's own shape where the packer placed its inflated copy (same rotation and scale)."""
    me = ob.data
    uv = _loop_uvs(me)
    for loops, d, infl in rec:
        b = uv[loops]
        c2 = b.mean(0)
        A = infl[:, 0] + 1j * infl[:, 1]
        B = (b[:, 0] - c2[0]) + 1j * (b[:, 1] - c2[1])
        z = (np.conj(A) * B).sum() / max(float((np.abs(A) ** 2).sum()), 1e-18)
        r = (c2[0] + 1j * c2[1]) + z * (d[:, 0] + 1j * d[:, 1])
        uv[loops] = np.stack([r.real, r.imag], 1)
    _set_loop_uvs(me, uv)


def _pack(objs, margin, shape="CONCAVE"):
    bl.make_active(objs[0], also_select=objs[1:])
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    try:
        bpy.ops.uv.pack_islands(rotate=True, rotate_method="ANY", scale=True, margin_method="FRACTION", margin=margin,
                                shape_method=shape)
    except TypeError as exc:
        print("pack_islands fallback:", exc)
        bpy.ops.uv.pack_islands(rotate=True, margin=margin)
    bpy.ops.object.mode_set(mode="OBJECT")


UV_OVERLAP_MAX = 200   # texels at 1024 shared by two triangles that still keep the concave pack (see unwrap_atlas)
UV_RECHART_DEG = (68.0, 61.0)   # V3: flatter body charts to try when both packs still overlap (CHARTS["body"] 75)
UV_MIDLINE_SPLIT = ("cash",)    # V3: cats whose body charts never cross the hind midline (atlas.MIDLINE_SPLIT)


def uv_overlap(objs, res=1024):
    """Texels of a res x res atlas covered by two or more triangles of `objs` (texel centres strictly inside), one
    of them on the body (objs[0]; overlaps between the small parts' own islands do not count).
    The concave packer can nest an island inside another one's outline when that outline crosses itself: on
    the cats3 Cash it put a shoulder chart over the side of the white bib, which painted black wedges on it."""
    cnt = np.zeros((res, res), np.int16)
    body = np.zeros((res, res), bool)
    for oi, ob in enumerate(objs):
        for A in atlas.uv_tris(ob.data) * res:
            lo = np.floor(A.min(0)).astype(int)
            hi = np.ceil(A.max(0)).astype(int)
            x0, y0 = max(lo[0], 0), max(lo[1], 0)
            x1, y1 = min(hi[0], res), min(hi[1], res)
            if x1 <= x0 or y1 <= y0:
                continue
            xs, ys = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(y0, y1) + 0.5)
            (ax, ay), (bx, by), (cx, cy) = A
            d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
            if abs(d) < 1e-12:
                continue
            l1 = ((by - cy) * (xs - cx) + (cx - bx) * (ys - cy)) / d
            l2 = ((cy - ay) * (xs - cx) + (ax - cx) * (ys - cy)) / d
            inside = (l1 > 1e-4) & (l2 > 1e-4) & (1 - l1 - l2 > 1e-4)
            iy, ix = (ys[inside] - 0.5).astype(int), (xs[inside] - 0.5).astype(int)
            cnt[iy, ix] += 1
            if oi == 0:
                body[iy, ix] = True
    return int(((cnt > 1) & body).sum())


def _atlas_pass(body, extras, head_density, margin, mouth_moat):
    """One chart + unwrap + pack pass of unwrap_atlas (see there)."""
    lab, head, st = atlas.body_atlas(body)
    ref = atlas.normalize_density(body, lab, head, head_density)
    for ob, dens in extras:
        m = np.ones(len(ob.data.polygons), bool)
        if not ob.data.uv_layers:
            _smart(ob, m, 70.0)
        r = _uv_area_ratio(ob, m)
        _scale_uv_faces(ob, m, math.sqrt(ref * dens / r))
    # pack everything together; then once more with the mouth islands inflated, and shrink them back. The exact
    # (concave) island shapes pack tightest; when that leaves islands overlapping (uv_overlap), pack by convex
    # hulls instead
    objs = [body] + [o for o, _ in extras]

    def pack_all(shape):
        _pack(objs, margin, shape)
        pads = [(o, _pad_islands(o, mouth_moat)) for o, _ in extras if o.name.startswith("mouth")] if mouth_moat > 0 else []
        if pads:
            _pack(objs, margin, shape)
            for o, rec in pads:
                _unpad_islands(o, rec)
            st["mouth_islands"] = sum(len(rec) for _, rec in pads)
    # A few dozen shared texels are a hock or toe chart folding over itself (the same colour on both sides; the
    # convex packer leaves as many or more: 55 against 29 on Mango); a nested island covers thousands (2727 on the
    # cats3 Cash's bib). The convex hulls cost about a tenth of the texel density (9.5 -> 8.5 px/cm on Mango), so
    # they are kept for that case only.
    pack_all("CONCAVE")
    st["uv_overlap_concave"] = uv_overlap(objs)
    st["pack_shape"] = "CONCAVE"
    if st["uv_overlap_concave"] > UV_OVERLAP_MAX:
        pack_all("CONVEX")
        st["pack_shape"] = "CONVEX"
        st["uv_overlap_convex"] = uv_overlap(objs)
        if st["uv_overlap_convex"] >= st["uv_overlap_concave"]:
            pack_all("CONCAVE")
            st["pack_shape"] = "CONCAVE"
    st["uv_overlap"] = uv_overlap(objs)
    return lab, head, st


def unwrap_atlas(body, extras, L, head_density=1.8, margin=0.0035, mouth_moat=0.006):
    """Body: charts + seams + angle-based unwrap (catlib/atlas), one texel density per zone.
    Lids: their own single azimuthal island (parts.lid). Mouth: smart projection.
    Then everything is packed into one atlas. The mouth's many small islands (red gums, white teeth, pink tongue)
    get an extra moat of `mouth_moat` so their colours do not bleed into a neighbouring fur chart through
    mipmaps and JPEG chroma subsampling."""
    # V3: a body chart that folds over itself in the angle-based unwrap survives both packs (the V3 Cash's right hind
    # leg folded into the crotch: 2442 texels, his white boot painted under the tail); re-chart the body with flatter
    # charts (CHARTS["body"] angle) until the atlas is clean, keeping the first pass whenever it already is
    body_chart = atlas.CHARTS["body"]
    tries = []
    try:
        for ang in (body_chart[0],) + tuple(a for a in UV_RECHART_DEG if a < body_chart[0]):
            atlas.CHARTS["body"] = (ang, body_chart[1])
            lab, head, st = _atlas_pass(body, extras, head_density, margin, mouth_moat)
            tries.append([ang, st["uv_overlap"]])
            if st["uv_overlap"] <= UV_OVERLAP_MAX:
                break
    finally:
        atlas.CHARTS["body"] = body_chart
    if len(tries) > 1:
        st["rechart_deg_overlap"] = tries
    objs = [body] + [o for o, _ in extras]
    # report usage + texel density (px / cm at 1024)
    tot2 = 0.0
    for ob in objs:
        uv = atlas.uv_tris(ob.data)
        e1 = uv[:, 1] - uv[:, 0]
        e2 = uv[:, 2] - uv[:, 0]
        tot2 += 0.5 * np.abs(e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]).sum()
    r, a3 = atlas.stretch(body)
    dens = np.sqrt(r) * 1024 / 100.0
    st.update({"uv_used": round(float(tot2), 3), "head_faces": int(head.sum()),
               "px_per_cm_body": round(float(np.average(dens[~head], weights=a3[~head])), 2),
               "px_per_cm_head": round(float(np.average(dens[head], weights=a3[head])), 2),
               "flipped_after_pack": int(atlas.flipped(body.data, lab).sum())})
    return st


# ----------------------------------------------------------------------------- textures

def save_jpg(rgb8, path, quality=90):
    """rgb8: (h, w, 3) uint8, row 0 = bottom (Blender convention)."""
    h, w, _ = rgb8.shape
    img = bpy.data.images.new("_save", w, h, alpha=False, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    px = np.concatenate([rgb8.astype(np.float32) / 255.0, np.ones((h, w, 1), np.float32)], -1)
    img.pixels.foreach_set(px.ravel())
    img.filepath_raw = path
    img.file_format = "JPEG"
    sc = bpy.context.scene
    sc.render.image_settings.file_format = "JPEG"
    sc.render.image_settings.quality = quality
    try:
        img.save(filepath=path, quality=quality)
    except TypeError:
        img.save_render(path, scene=sc)
    bpy.data.images.remove(img)


# paint_atlas / paint_texels / downsample live in catlib/coatpaint.py (no bpy), so repaint.py can run the same
# painter on the bakes cached by --dump_maps
paint_atlas = coatpaint.paint_atlas
downsample = coatpaint.downsample


# ----------------------------------------------------------------------------- materials

def fur_material(name, img_path, double_sided=False, image=None):
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = image or bpy.data.images.load(img_path, check_existing=False)
    tex.image.colorspace_settings.name = "sRGB"
    mat.use_backface_culling = not double_sided
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.88
    bsdf.inputs["Metallic"].default_value = 0.0
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def plain_material(name, rgb, rough=0.5, img_path=None):
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    if img_path:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(img_path, check_existing=False)
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    mat.use_backface_culling = False
    return mat


def set_material(ob, mat):
    ob.data.materials.clear()
    ob.data.materials.append(mat)


# ----------------------------------------------------------------------------- main

def build_variant_geometry(J, C, geo_variant, opt, with_chain, anat=None, hero=False):
    """Everything up to (and including) bakes for one geometric variant."""
    body, L, sample = build_geometry(J, geo_variant, opt, anat=anat, hero=hero)
    # the fighters' hackle fins: their own UV islands, standing for the attribute bakes (at rest they are slivers
    # inside the back); back to rest before the AO bake, so the back's AO never sees them
    fins = None
    if hero and geo_variant in ("mango", "cash"):
        fins, REPORT[geo_variant]["hackle_fins"] = make_hackle_fins(sample, anat)
    t0 = time.perf_counter()
    eyes = {s: make_part("eye_" + s, parts.eyeball(L, s), smooth=True) for s in ("L", "R")}
    lid_kw = parts.LID_SHAPE.get(geo_variant, {}) if hero else {}   # V3: Mango's scowl lids
    lids = {s: make_part("lid_" + s, parts.lid(L, s, **lid_kw), smooth=True) for s in ("L", "R")}
    mouth = make_part("mouth", parts.mouth(L, hidden_rest=hero))
    wh = make_part("whiskers", dict(parts.whiskers(L), uv=None))   # plain material: no UVs (validator: unused TEXCOORD_0)
    tick(geo_variant + ".parts", t0)
    chain = None
    if with_chain:
        loop = parts.chain_guide(L, J, sample)
        me = bpy.data.meshes.new("chain_guide_geo")
        me.from_pydata(gl_to_bl(loop).tolist(), [(i, (i + 1) % len(loop)) for i in range(len(loop))], [])
        me.update()
        chain = bpy.data.objects.new("chain_guide", me)
        bl.link(chain)
        REPORT[geo_variant]["chain_guide_lowest_y"] = round(float(loop[:, 1].min()), 4)
    # atlas
    t0 = time.perf_counter()
    bake.add_point_vec_attr(body, "aux", np.zeros((len(body.data.vertices), 3)))
    bake.add_face_centroid_attr(body)
    if body.data.attributes.get("cc") is None:   # hero facets: every triangle is its own plane for the painter
        bake.add_face_centroid_attr(body, "cc")
    for o in (lids["L"], lids["R"], mouth) + ((fins,) if fins is not None else ()):
        bake.add_face_centroid_attr(o)
        bake.add_face_centroid_attr(o, "cc")
    extras = [(lids["L"], 1.6), (lids["R"], 1.6), (mouth, 1.4)] + ([(fins, 1.0)] if fins is not None else [])
    atlas.MIDLINE_SPLIT = hero and geo_variant in UV_MIDLINE_SPLIT
    try:
        uvinfo = unwrap_atlas(body, extras, L)
    finally:
        atlas.MIDLINE_SPLIT = False
    uvinfo["midline_split"] = bool(hero and geo_variant in UV_MIDLINE_SPLIT)
    REPORT[geo_variant]["uv"] = uvinfo
    tick(geo_variant + ".uv", t0)
    # bakes
    t0 = time.perf_counter()
    targets = [body, lids["L"], lids["R"], mouth] + ([fins] if fins is not None else [])
    occl = [eyes["L"], eyes["R"]]
    wh.hide_render = True
    ss = hero_profile(opt, geo_variant)["ss"] if hero else opt["ss"]
    res = hero_profile(opt, geo_variant)["res"] if hero else opt["res"]
    before_ao = (lambda: fins_to_rest(fins)) if fins is not None else None
    maps, bt = bake.bake_maps(targets, occl, res=res * ss, margin=12 * ss * res // 1024, ao_samples=int(opt.get("ao_spp", 128)),
                              ao_distance=0.055, before_ao=before_ao)
    if fins is not None:
        REPORT[geo_variant]["fin_texels"] = fin_texel_ao(fins, maps)
    wh.hide_render = False
    T.update({geo_variant + "." + k: v for k, v in bt.items()})
    tick(geo_variant + ".bakes", t0)
    if opt.get("dump_maps"):
        t0 = time.perf_counter()
        coatpaint.dump_maps(geo_variant, maps, L)   # _build/cache/: repaint.py paints from these
        tick(geo_variant + ".dump_maps", t0)
    return dict(body=body, L=L, eyes=eyes, lids=lids, mouth=mouth, whiskers=wh, chain=chain, maps=maps, fins=fins)


def fin_texel_ao(body, maps):
    """The AO of the fin texels (baked at rest, inside the back: black) from their height on the raised fin: dark at
    the base where the fin leaves the fur, light at the tip. Fin texels are found by their baked face centroid
    (the fc attribute, stored at rest)."""
    fid, up, base = rig.fin_data(body)
    me = body.data
    tri = bl.tris_np(me)
    fin_face = np.nonzero(fid[tri[:, 0]] > 0)[0]
    fcs = np.empty(len(me.polygons) * 3, np.float32)
    me.attributes["fc"].data.foreach_get("vector", fcs)
    fcs = fcs.reshape(-1, 3)
    key = {tuple(np.round(fcs[f] * 2e4).astype(np.int64)): f for f in fin_face.tolist()}
    fc = maps["fc"][..., :3].reshape(-1, 3)
    mask = maps["mask"].ravel()
    cand = np.nonzero(mask)[0]
    q = np.round(fc[cand] * 2e4).astype(np.int64)
    face = np.array([key.get(tuple(v), -1) for v in q])
    hit = cand[face >= 0]
    if len(hit) == 0:
        return 0
    pos = bl_to_gl(maps["position"][..., :3].reshape(-1, 3)[hit].astype(np.float64))
    b = base[tri[face[face >= 0], 0]]
    h = np.linalg.norm(pos - b, axis=1)
    t = np.clip(h / 0.022, 0.0, 1.0)
    ao = maps["ao"].reshape(-1, 4).copy()
    ao[hit, :3] = (0.50 + 0.48 * t)[:, None]
    maps["ao"] = ao.reshape(maps["ao"].shape)
    return int(len(hit))


def rig_variant(G, J, C, smooth_iters=2):
    t0 = time.perf_counter()
    rg = rig.build_armature(C, "rig")
    names, W = rig.body_weights(G["body"], J, G["L"], C, smooth_iters=smooth_iters)
    tick("weights", t0)
    t0 = time.perf_counter()
    rig.shape_keys(G["body"], G["L"], J)
    strip_fin_attrs(G["body"])
    tick("shape_keys", t0)
    for o in [G["body"], G["eyes"]["L"], G["eyes"]["R"], G["lids"]["L"], G["lids"]["R"], G["mouth"], G["whiskers"]]:
        rig.bind(o, rg)
    if G["chain"] is not None:
        ch = G["chain"]
        mw = ch.matrix_world.copy()
        ch.parent = rg
        ch.parent_type = "BONE"
        ch.parent_bone = "neck"
        ch.matrix_world = mw
    # custom properties -> glTF extras
    G["body"]["cb_part"] = "body"
    for s in ("L", "R"):
        G["eyes"][s]["cb_part"] = "eye_" + s
        G["eyes"][s]["cb_smooth"] = True
        G["lids"][s]["cb_part"] = "lid_" + s
    G["mouth"]["cb_part"] = "mouth"
    G["whiskers"]["cb_part"] = "whiskers"
    G["whiskers"]["cb_doubleSide"] = True
    if G["chain"] is not None:
        G["chain"]["cb_part"] = "chain_guide"
        G["chain"]["cb_guide"] = True
    return rg


def main():
    opt = parse_args()
    t_all = time.perf_counter()
    bl.clear_scene()
    # V3 head set (catlib/headset.py): cat_contract.json holds the shipped rest positions; the anatomy, the parts, the
    # paint, the weights and the shape keys are authored on the V2 frame, which unwarp recovers, and warp_glb lowers
    # and enlarges the head of every export (the bones and the mesh together)
    C_ship = contract.load_contract()
    C = headset.authoring_contract(C_ship)
    J = contract.joints(C)
    os.makedirs(contract.PUBLIC_DIR, exist_ok=True)
    os.makedirs(contract.BUILD_DIR, exist_ok=True)
    pub = contract.PUBLIC_DIR
    bone_names = [b["name"] for b in C["bones"]]
    # iris
    iris = paint.iris_texture(256)
    iris_path = os.path.join(contract.BUILD_DIR, "iris.jpg").replace("\\", "/")
    save_jpg(paint.to_srgb8(iris), iris_path, 92)
    coats_manifest = {}
    jobs = []   # (geometry key, anatomy variant, outputs, hero profile)
    if opt["profile"] == "classic":
        if "base" in opt["only"] or "mango" in opt["only"]:
            jobs.append(("base", "base", [c for c in ("base", "mango") if c in opt["only"]], False))
        if "cash" in opt["only"]:
            jobs.append(("cash", "cash", ["cash"], False))
    else:
        if "base" in opt["only"]:
            jobs.append(("base", "base", ["base"], opt["base_profile"] == "hero"))
        if "mango" in opt["only"]:
            jobs.append(("mango", "base", ["mango"], True))
        if "cash" in opt["only"]:
            jobs.append(("cash", "cash", ["cash"], True))
    for geo, anat, outs, hero in jobs:
        bl.clear_scene()
        G = build_variant_geometry(J, C, geo, opt, with_chain=("mango" in outs), anat=anat, hero=hero)
        # paint coats for this geometry
        t0 = time.perf_counter()
        textures = {}
        coat_list = []
        hero_size = hero_profile(opt, geo)["res"] if hero else 1024
        if "mango" in outs:
            coat_list.append(("mango", hero_size))
        bs = None
        if "base" in outs:
            bs = hero_size if hero else 512
            # the sleeper gets a bigger coat (art 07: the close sleeper shot); cat_base.glb embeds a bs-size copy
            # (the runtime puts coat_sleeper.jpg on the sleeper, so the embedded one only backs up a failed load)
            sl = max(bs, opt["sleeper_res"]) if hero else bs
            coat_list += [("sleeper", sl), ("brownTabby", bs), ("black", bs), ("calico", bs), ("grey", bs)]
        if "cash" in outs:
            coat_list.append(("cash", hero_size))
        bake_res = G["maps"]["mask"].shape[0]
        ss = hero_profile(opt, geo)["ss"] if hero else opt["ss"]
        for coat, size in coat_list:
            t1 = time.perf_counter()
            # paint at 2x the output size (or the bake size if smaller), then box-filter down: 4 samples/texel
            stride = max(1, bake_res // (size * ss)) if bake_res >= size * ss else 1
            lin = paint_atlas(G["maps"], J, G["L"], coat, stride=stride, hero=hero)
            if size < lin.shape[0]:
                lin = downsample(lin, lin.shape[0] // size)
            path = os.path.join(pub, "coat_%s.jpg" % coat).replace("\\", "/")
            save_jpg(paint.to_srgb8(lin), path, 86 if size >= 2048 else (90 if size >= 1024 else 88))
            textures[coat] = path
            if coat == "sleeper" and bs is not None and size > bs and size % bs == 0:
                emb = os.path.join(contract.BUILD_DIR, "coat_sleeper_embed.jpg").replace("\\", "/")
                save_jpg(paint.to_srgb8(downsample(lin, size // bs)), emb, 88)
                textures["sleeper_embed"] = emb
            coats_manifest[coat] = {"texture": "coat_%s.jpg" % coat, "size": size, "iris": paint.EYE_TINTS[coat],
                                    "glb": "cash.glb" if coat == "cash" else ("mango.glb" if coat == "mango" else "cat_base.glb")}
            tick("paint." + coat, t1)
        tick(geo + ".paint_all", t0)
        if G.get("fins") is not None:   # the fins join the body at rest (one primitive, one draw call)
            join_hackle_fins(G["body"], G["fins"])
            G["fins"] = None
            REPORT[geo]["body_tris"] = bl.tri_count(G["body"].data)
        rg = rig_variant(G, J, C, smooth_iters=5 if hero else 2)
        # materials + export per output
        for out_name in outs:
            coat = {"base": "sleeper", "mango": "mango", "cash": "cash"}[out_name]
            for o in [G["body"], G["lids"]["L"], G["lids"]["R"], G["mouth"], G["eyes"]["L"], G["eyes"]["R"], G["whiskers"]]:
                o.data.materials.clear()
            for mname in ("fur", "fur_parts", "eye", "whisker"):
                if mname in bpy.data.materials:
                    bpy.data.materials.remove(bpy.data.materials[mname])
            fur = fur_material("fur", textures.get(coat + "_embed", textures[coat]))
            fur_parts = fur_material("fur_parts", None, double_sided=True,
                                     image=fur.node_tree.nodes["Image Texture"].image)
            eye = plain_material("eye", (1, 1, 1), 0.25, iris_path)
            whm = plain_material("whisker", (0.9, 0.88, 0.84), 0.6)
            set_material(G["body"], fur)
            for o in [G["lids"]["L"], G["lids"]["R"], G["mouth"]]:
                set_material(o, fur_parts)
            for s in ("L", "R"):
                set_material(G["eyes"][s], eye)
            set_material(G["whiskers"], whm)
            objs = [rg, G["body"], G["eyes"]["L"], G["eyes"]["R"], G["lids"]["L"], G["lids"]["R"], G["mouth"], G["whiskers"]]
            if out_name == "mango" and G["chain"] is not None:
                objs.append(G["chain"])
            rg["cb_cat"] = out_name
            rg["cb_coat"] = coat
            fname = {"base": "cat_base.glb", "mango": "mango.glb", "cash": "cash.glb"}[out_name]
            path = os.path.join(pub, fname).replace("\\", "/")
            t1 = time.perf_counter()
            export.export_glb(path, objs, rg, normals=True)
            tint = paint.hex_lin(paint.EYE_TINTS[coat]).tolist()
            # warm bounce in the shadow sides (the coat itself as a faint emissive): hero cats only, the
            # runtime's applyCoat swaps only .map on the shared cat_base material
            fur_spec = {"roughnessFactor": 0.86, "metallicFactor": 0.0}
            if out_name in ("mango", "cash"):
                fur_spec["emissiveFromBase"] = list(FUR_BOUNCE)
            body_extras = {"limbWeightsLimited": True}
            if hero:
                body_extras["cbFacet"] = round(opt["facet"], 3)   # runtime: blend of the facet normal into the smooth one
            info = export.postprocess(path, bone_names, materials={
                "eye": {"baseColorFactor": tint + [1.0], "roughnessFactor": 0.22, "metallicFactor": 0.0,
                        "emissiveFromBase": [t * paint.EYE_GLOW.get(coat, 0.28) for t in tint], "doubleSided": False},   # closed spheres
                "fur": dict(fur_spec, doubleSided=False),
                "fur_parts": dict(fur_spec, doubleSided=True),
                "whisker": {"baseColorFactor": [0.86, 0.84, 0.8, 1.0], "roughnessFactor": 0.55, "metallicFactor": 0.0, "doubleSided": True},
            }, extras={"cb_cat": out_name, "cb_coat": coat, "generator": "assets-src/cats/build.py",
                       "cb_profile": "hero" if hero else "classic"},
                smooth_meshes=("eye_L_geo", "eye_R_geo"), plane_meshes=() if hero else ("body_geo",),
                smooth_morph_meshes=("body_geo",) if hero else (), prim_extras={"body_geo": body_extras})
            info["headset"] = headset.warp_glb(path)
            tick("export." + out_name, t1)
            REPORT.setdefault("files", {})[fname] = {"bytes": os.path.getsize(path), "summary": export.summarize(path),
                                                     "postprocess": info}
    # manifest
    man_path = os.path.join(pub, "coats.json")
    old = {}
    if os.path.exists(man_path):
        with open(man_path, "r", encoding="utf-8") as fh:
            try:
                old = json.load(fh).get("coats", {})
            except Exception:
                old = {}
    old.update(coats_manifest)
    with open(man_path, "w", encoding="utf-8", newline="\n") as fh:   # LF on every host (.gitattributes)
        json.dump({"_doc": "Coat textures share cat_base.glb's UV layout, except coat_mango.jpg and coat_cash.jpg: mango.glb and cash.glb have their own hero meshes and UVs (a classic-profile build puts mango.glb back on the cat_base mesh). iris = eye material colour (multiplies the greyscale iris texture; emissive = iris * 0.28 (Mango 0.34, Cash 0.50): paint.EYE_GLOW). bounce = the fur's warm-bounce emissive factor: mango.glb and cash.glb ship emissive = coat texture x bounce; cat_base.glb ships none because a coat swap that changes only .map would leave the old coat in the emissive (set emissiveMap to the new coat texture and emissive to bounce to match).",
                   "bounce": [round(float(t), 4) for t in FUR_BOUNCE],
                   "coats": old}, fh, indent=2)
    tick("total", t_all)
    with open(os.path.join(contract.BUILD_DIR, "report.json"), "w", encoding="utf-8") as fh:
        json.dump(REPORT, fh, indent=2, default=str)
    print("REPORT_JSON: " + json.dumps(REPORT, default=str))


if __name__ == "__main__":
    main()
