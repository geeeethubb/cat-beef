"""Cycles source materials for the street bake scene (never exported; the bake flattens them).

Object space == world space here (every object has an identity transform), Blender axes: X across the street,
Y down the street (= -glTF Z), Z up. Box projection keeps brick courses horizontal on every wall.
"""
from .blend import NB
from .util import cc0, tex, srgb_lin, hex_lin

# ---------------------------------------------------------------- shared building blocks


def _height_grime(nb, base, top_h=1.2, strength=0.45, color=(0.05, 0.035, 0.025)):
    """Street grime: darker and browner toward the ground (Blender Z)."""
    _, _, z = nb.sep(nb.obj())
    t = nb.math("DIVIDE", z, top_h)
    t = nb.math("MINIMUM", nb.math("MAXIMUM", t, 0.0), 1.0)
    g = nb.math("POWER", nb.math("SUBTRACT", 1.0, t), 1.6)
    n = nb.noise(nb.obj(), scale=3.0, detail=6.0, rough=0.6)
    g = nb.math("MULTIPLY", g, nb.math("ADD", 0.55, nb.math("MULTIPLY", n, 0.9)))
    return nb.mix(base, color, nb.math("MULTIPLY", g, strength), "MIX")


def _streaks(nb, base, scale=6.0, strength=0.25, color=(0.03, 0.025, 0.02)):
    """Vertical soot/water streaks: noise stretched along Z."""
    vec = nb.obj(scale=(scale, scale, scale * 0.08))
    n = nb.noise(vec, scale=1.0, detail=3.0, rough=0.55)
    m = nb.ramp(n, [(0.52, 0.0), (0.72, 1.0)])
    m = nb.math("MULTIPLY", nb.sepc(m)[0], strength)
    return nb.mix(base, color, m, "MIX")


def _ao_dirt(nb, base, dist=0.35, strength=0.5, color=(0.04, 0.03, 0.02)):
    a = nb.ao(dist=dist, samples=8)
    d = nb.math("POWER", nb.math("SUBTRACT", 1.0, a), 0.8)
    return nb.mix(base, color, nb.math("MULTIPLY", d, strength), "MIX")


def _worn_paint(nb, paint, under, scale=3.0, amount=0.35, vec=None):
    """Chipped paint over an underlayer (rust/primer/wood)."""
    n = nb.noise(vec or nb.obj(), scale=scale, detail=8.0, rough=0.7)
    m = nb.ramp(n, [(0.5 + 0.25 * (1 - amount), 0.0), (0.52 + 0.25 * (1 - amount), 1.0)])
    return nb.mix(paint, under, nb.sepc(m)[0], "MIX")


# ---------------------------------------------------------------- building shell


def brick_builder(tint=(0.78, 0.6, 0.52), dark=0.0, grime=0.5, scale=1.0 / 1.4, hue=0.5, sat=0.9, streak=0.22, soot_top=0.0):
    def build(m):
        nb = NB(m)
        vec = nb.obj(scale=scale)
        col = nb.tex(cc0("brick_red"), vec, proj="BOX", blend=0.2)
        ao = nb.tex(cc0("brick_red", "ao"), vec, cs="Non-Color", proj="BOX", blend=0.2)
        col = nb.hsv(col, h=hue, s=sat, v=1.0)
        col = nb.mix(col, tint, 1.0, "MULTIPLY")
        # per-brick-ish variation (burnt bricks)
        var = nb.noise(nb.obj(scale=(9.0, 9.0, 26.0)), scale=1.0, detail=1.0, rough=0.3)
        col = nb.mix(col, nb.mix(col, (0.32, 0.18, 0.14), 1.0, "MULTIPLY"), nb.math("MULTIPLY", nb.sepc(nb.ramp(var, [(0.55, 0.0), (0.75, 1.0)]))[0], 0.5))
        col = nb.mix(col, ao, 0.65, "MULTIPLY")
        if dark:
            col = nb.mix(col, (0, 0, 0), dark, "MIX")
        col = _streaks(nb, col, scale=4.0, strength=streak)
        col = _height_grime(nb, col, top_h=1.6, strength=grime)
        col = _ao_dirt(nb, col, dist=0.25, strength=0.45)
        if soot_top:
            _, _, z = nb.sep(nb.obj())
            t = nb.math("SUBTRACT", z, 9.0)
            t = nb.math("MULTIPLY", nb.math("MINIMUM", nb.math("MAXIMUM", t, 0.0), 4.0), 0.25 * soot_top)
            col = nb.mix(col, (0.04, 0.035, 0.03), t, "MIX")
        h = nb.tex(cc0("brick_red", "ao"), vec, cs="Non-Color", proj="BOX", blend=0.2)
        nb.output(nb.principled(col, rough=0.9, spec=0.25, normal=nb.bump(h, 0.6, 0.02)))
    return build


def stone_builder(base=(0.55, 0.5, 0.43), grime=0.55):
    def build(m):
        nb = NB(m)
        vec = nb.obj(scale=0.5)
        c = nb.tex(cc0("curb_concrete"), vec, proj="BOX", blend=0.25)
        c = nb.mix(c, base, 0.75, "MULTIPLY")
        c = nb.mix(c, base, 0.45, "MIX")
        c = _streaks(nb, c, scale=7.0, strength=0.35)
        c = _ao_dirt(nb, c, dist=0.15, strength=0.6)
        c = _height_grime(nb, c, top_h=1.0, strength=grime)
        nb.output(nb.principled(c, rough=0.85, spec=0.3))
    return build


def paint_builder(color, under=(0.2, 0.09, 0.04), wear=0.3, rough=0.6, grime=0.35, scale=4.0):
    def build(m):
        nb = NB(m)
        c = _worn_paint(nb, color, under, scale=scale, amount=wear)
        n = nb.noise(nb.obj(), scale=20.0, detail=4.0)
        c = nb.mix(c, nb.mix(c, (0.5, 0.5, 0.5), 1.0, "MULTIPLY"), nb.math("MULTIPLY", n, 0.25))
        c = _ao_dirt(nb, c, dist=0.12, strength=0.55)
        c = _height_grime(nb, c, top_h=0.8, strength=grime)
        nb.output(nb.principled(c, rough=rough, spec=0.35))
    return build


def flat_builder(color, rough=0.8, spec=0.2, emit=None, estr=0.0):
    def build(m):
        nb = NB(m)
        nb.output(nb.principled(color, rough=rough, spec=spec, emit=emit, estr=estr))
    return build


def glass_builder(tint=(0.05, 0.055, 0.06), rough=0.08, curtain=None):
    """Window glass for bakes: dark base + strong glossy so the Combined bake picks up the reflected street."""
    def build(m):
        nb = NB(m)
        base = tint
        if curtain:
            # faint shapes behind the glass: per-window variation from face attribute 'fattr'
            r = nb.attr("fattr")
            v = nb.math("FRACT", nb.math("MULTIPLY", r, 0.618))
            base = nb.mix(tint, curtain, nb.math("MULTIPLY", nb.math("GREATER_THAN", v, 0.55), 0.6))
        dirt = nb.noise(nb.obj(), scale=6.0, detail=6.0)
        rr = nb.math("ADD", rough, nb.math("MULTIPLY", dirt, 0.25))
        nb.output(nb.principled(base, rough=rr, spec=1.0, metal=0.0))
    return build


def canvas_builder():
    """Awning canvas: faded green, weave detail, MARLIN DELI lettering from the authored mask (UV 'tile')."""
    def build(m):
        nb = NB(m)
        uv = nb.uv("tile")
        weave = nb.tex(cc0("awning_canvas"), nb.obj(scale=1.0 / 0.3), proj="BOX", blend=0.3)
        wl = nb.sepc(nb.hsv(weave, s=0.0))[0]
        # blue-leaning greens: under the orange sun they read as the art's faded olive canvas
        green = srgb_lin(64, 98, 88)
        faded = srgb_lin(116, 136, 120)
        art = nb.tex(tex("awning_art.png"), uv, cs="Non-Color", ext="EXTEND", out=None, alpha="CHANNEL_PACKED")
        # art.png: R = lettering mask, G = fade/sun-bleach, B = stains/grime, A = rust drips
        r, g, b = nb.sepc(art.outputs["Color"])
        c = nb.mix(green, faded, g, "MIX")
        c = nb.mix(c, srgb_lin(222, 200, 160), r, "MIX")
        c = nb.mix(c, srgb_lin(40, 32, 22), nb.math("MULTIPLY", b, 0.85), "MIX")
        c = nb.mix(c, srgb_lin(96, 52, 26), nb.math("MULTIPLY", art.outputs["Alpha"], 0.8), "MIX")
        c = nb.mix(c, nb.mix(c, (0.62, 0.62, 0.62), 1.0, "MULTIPLY"), nb.math("MULTIPLY", nb.math("SUBTRACT", 1.0, wl), 0.9))
        c = _ao_dirt(nb, c, dist=0.2, strength=0.4)
        nb.output(nb.principled(c, rough=0.95, spec=0.15, normal=nb.bump(wl, 0.25, 0.004)))
    return build


def image_builder(path, rough=0.7, spec=0.25, fade=0.0, emit=0.0, alpha_path=None, grime=0.2):
    """Image on UV 'tile' (posters, signs). fade: sun bleaching toward a warm paper tone."""
    def build(m):
        nb = NB(m)
        c = nb.tex(path, nb.uv("tile"), ext="EXTEND")
        if fade:
            c = nb.mix(c, srgb_lin(214, 196, 160), fade, "MIX")
        c = _ao_dirt(nb, c, dist=0.1, strength=grime)
        if emit:
            nb.output(nb.add_shader(nb.principled(c, rough=rough, spec=spec), nb.emission(c, emit)))
        else:
            nb.output(nb.principled(c, rough=rough, spec=spec))
    return build


def concrete_builder(path, scale, tint=(1, 1, 1), grime=0.35, ao_path=None):
    """Ground materials: the SAME tiling texture (UV 'tile') that ships in the GLB, so vertex lighting matches."""
    def build(m):
        nb = NB(m)
        uv = nb.uv("tile")
        c = nb.tex(path, uv)
        nb.output(nb.principled(c, rough=0.9, spec=0.2))
    return build


def steel_builder(paint=(0.12, 0.13, 0.11), rust_amount=0.55, scale=0.5, rust_runs=0.0):
    def build(m):
        nb = NB(m)
        vec = nb.obj(scale=scale)
        rust = nb.tex(cc0("el_steel"), vec, proj="BOX", blend=0.25)
        rust = nb.hsv(rust, s=1.15, v=0.95)
        c = _worn_paint(nb, paint, rust, scale=2.5, amount=rust_amount)
        c = _streaks(nb, c, scale=5.0, strength=0.3, color=(0.09, 0.04, 0.02))
        if rust_runs > 0:
            # long orange-brown rust runs below joints and rivet lines (art 02 / 06 columns and girders)
            c = _streaks(nb, c, scale=2.4, strength=rust_runs, color=(0.15, 0.055, 0.018))
        c = _ao_dirt(nb, c, dist=0.3, strength=0.55)
        h = nb.tex(cc0("el_steel", "ao"), vec, cs="Non-Color", proj="BOX", blend=0.25)
        nb.output(nb.principled(c, rough=0.7, metal=0.25, spec=0.4, normal=nb.bump(h, 0.35, 0.01)))
    return build


def emit_builder(color, strength):
    def build(m):
        nb = NB(m)
        nb.output(nb.emission(color, strength))
    return build


def interior_builder(path=None, color=(0.3, 0.25, 0.2), uvscale=None):
    def build(m):
        nb = NB(m)
        c = color
        if path:
            c = nb.tex(path, nb.uv("tile"))
        nb.output(nb.principled(c, rough=0.75, spec=0.3))
    return build


def _graffiti(nb, col):
    """Overlay the authored graffiti sheet on +X-facing deli surfaces: u=(4+Yb)/15, v=Zb/3.4 (Blender coords)."""
    x, y, z = nb.sep(nb.obj())
    u = nb.math("DIVIDE", nb.math("ADD", y, 4.0), 15.0)
    v = nb.math("DIVIDE", z, 3.4)
    t = nb.tex(tex("deli_graffiti.png"), nb.comb(u, v, 0.0), ext="CLIP", out=None, alpha=True)
    geo = nb.new("ShaderNodeNewGeometry")
    nx, _, _ = nb.sep(geo.outputs["Normal"])
    facing = nb.math("GREATER_THAN", nx, 0.6)
    a = nb.math("MULTIPLY", t.outputs["Alpha"], facing)
    return nb.mix(col, t.outputs["Color"], a, "MIX"), a


def tagged_brick_builder(**kw):
    inner = brick_builder(**kw)

    def build(m):
        inner(m)
        nb = NB(m, clear=False)
        bsdf = [n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"][0]
        src = bsdf.inputs["Base Color"].links[0].from_socket
        col, a = _graffiti(nb, src)
        nb.link(col, bsdf.inputs["Base Color"])
        # spray paint is a little glossier than brick
        nb.link(nb.math("SUBTRACT", 0.9, nb.math("MULTIPLY", a, 0.35)), bsdf.inputs["Roughness"])
    return build


def tagged_paint_builder(color, **kw):
    inner = paint_builder(color, **kw)

    def build(m):
        inner(m)
        nb = NB(m, clear=False)
        bsdf = [n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"][0]
        src = bsdf.inputs["Base Color"].links[0].from_socket
        col, a = _graffiti(nb, src)
        nb.link(col, bsdf.inputs["Base Color"])
    return build


def tile_floor_builder():
    def build(m):
        nb = NB(m)
        x, y, z = nb.sep(nb.obj())
        cell = 0.3
        fx = nb.math("FLOOR", nb.math("DIVIDE", x, cell))
        fy = nb.math("FLOOR", nb.math("DIVIDE", y, cell))
        chk = nb.math("MODULO", nb.math("ADD", fx, fy), 2.0)
        chk = nb.math("ABSOLUTE", chk)
        c = nb.mix(srgb_lin(196, 186, 164), srgb_lin(52, 48, 44), chk, "MIX")
        n = nb.noise(nb.obj(), scale=3.0, detail=5.0)
        c = nb.mix(c, srgb_lin(90, 76, 60), nb.math("MULTIPLY", n, 0.35), "MIX")
        nb.output(nb.principled(c, rough=0.35, spec=0.5))
    return build


def ac_builder():
    def build(m):
        nb = NB(m)
        geo = nb.new("ShaderNodeNewGeometry")
        nx, ny, nz = nb.sep(geo.outputs["Normal"])
        # louvres on the street-facing side, plain sheet elsewhere
        w = nb.wave(nb.obj(), scale=55.0, kind="BANDS", direction="Z", profile="SIN")
        lv = nb.math("GREATER_THAN", nb.math("MULTIPLY", nb.math("GREATER_THAN", nx, 0.5), w), 0.55)
        base = srgb_lin(178, 170, 150)
        c = nb.mix(base, srgb_lin(60, 56, 50), nb.math("MULTIPLY", lv, 0.7), "MIX")
        c = _streaks(nb, c, scale=9.0, strength=0.4, color=srgb_lin(96, 60, 30))
        c = _ao_dirt(nb, c, dist=0.1, strength=0.5)
        nb.output(nb.principled(c, rough=0.5, spec=0.4, metal=0.2))
    return build


def grating_builder():
    def build(m):
        nb = NB(m)
        w1 = nb.wave(nb.obj(), scale=30.0, kind="BANDS", direction="X", profile="SIN")
        w2 = nb.wave(nb.obj(), scale=30.0, kind="BANDS", direction="Y", profile="SIN")
        g = nb.math("MULTIPLY", w1, w2)
        c = nb.mix(srgb_lin(56, 48, 40), srgb_lin(90, 56, 34), nb.math("MULTIPLY", g, 0.6), "MIX")
        nb.output(nb.principled(c, rough=0.6, metal=0.3, spec=0.4))
    return build


def lit_glass_builder(color=(1.0, 0.62, 0.3), strength=1.6, period=2.95, z0=0.0, base=0.55):
    """Lit interior behind glass: emission brighter toward the top of each storey (period) + dark gloss."""
    def build(m):
        nb = NB(m)
        r = nb.attr("fattr")
        v = nb.math("FRACT", nb.math("MULTIPLY", r, 0.618))
        cur = nb.mix(color, nb.mix(color, srgb_lin(150, 60, 40), 1.0, "MULTIPLY"), nb.math("GREATER_THAN", v, 0.5))
        x, y, z = nb.sep(nb.obj())
        f = nb.math("FRACT", nb.math("DIVIDE", nb.math("SUBTRACT", z, z0), period))
        grad = nb.math("ADD", base, nb.math("MULTIPLY", f, 0.6))
        e = nb.emission(cur, nb.math("MULTIPLY", grad, strength))
        g = nb.principled((0.02, 0.02, 0.02), rough=0.1, spec=1.0)
        nb.output(nb.add_shader(e, g))
    return build


def mirror_glass_builder():
    """Storefront glass for its own sheen bake: pure reflection (dielectric with high spec)."""
    def build(m):
        nb = NB(m)
        dirt = nb.noise(nb.obj(), scale=8.0, detail=6.0)
        rr = nb.math("ADD", 0.04, nb.math("MULTIPLY", dirt, 0.12))
        nb.output(nb.principled((0.0, 0.0, 0.0), rough=rr, spec=1.0, metal=1.0))
    return build


def emissive_image_builder(path, strength=3.0):
    def build(m):
        nb = NB(m)
        c = nb.tex(path, nb.uv("tile"), ext="EXTEND")
        nb.output(nb.add_shader(nb.principled(c, rough=0.4, spec=0.3), nb.emission(c, strength)))
    return build


def car_paint_builder(color):
    def build(m):
        nb = NB(m)
        vec = nb.obj(scale=0.6)
        rust = nb.tex(cc0("car_paint_rust"), vec, proj="BOX", blend=0.3)
        c = nb.mix(color, nb.mix(color, rust, 1.0, "MULTIPLY"), 0.35)
        dust = nb.noise(nb.obj(), scale=2.5, detail=6.0)
        c = nb.mix(c, srgb_lin(150, 130, 110), nb.math("MULTIPLY", dust, 0.45))
        c = _height_grime(nb, c, top_h=0.8, strength=0.45)
        nb.output(nb.principled(c, rough=0.55, spec=0.45, coat=0.2))
    return build


def stainless_builder(flutes=False, darker=0.0):
    def build(m):
        nb = NB(m)
        base = srgb_lin(186, 188, 192)
        n = nb.noise(nb.obj(scale=(1.0, 0.05, 1.0)), scale=4.0, detail=6.0)
        c = nb.mix(base, srgb_lin(120, 118, 114), nb.math("MULTIPLY", n, 0.5))
        if darker:
            c = nb.mix(c, (0, 0, 0), darker)
        c = _streaks(nb, c, scale=3.0, strength=0.35, color=srgb_lin(70, 56, 44))
        c = _ao_dirt(nb, c, dist=0.15, strength=0.5)
        normal = None
        if flutes:
            w = nb.wave(nb.obj(), scale=32.0, kind="BANDS", direction="Y", profile="SIN")
            normal = nb.bump(w, 0.5, 0.004)
        # bakes see glossy from the face normal: a mostly-metal side would mirror the brick street and turn brown,
        # so keep it a satin, mostly-diffuse light grey that reads as stainless in the haze (art 01/04)
        nb.output(nb.principled(c, rough=0.5, metal=0.3, spec=0.5, normal=normal))
    return build


def stripe_builder():
    def build(m):
        nb = NB(m)
        _, _, z = nb.sep(nb.obj())
        t = nb.math("FRACT", nb.math("MULTIPLY", nb.math("SUBTRACT", z, 7.0 + 1.25), 1.0))
        mid = nb.math("LESS_THAN", nb.math("ABSOLUTE", nb.math("SUBTRACT", z, 7.0 + 1.25)), 0.018)
        c = nb.mix(srgb_lin(24, 120, 128), srgb_lin(236, 128, 40), mid)
        nb.output(nb.principled(c, rough=0.45, spec=0.5))
    return build


def fence_builder():
    def build(m):
        nb = NB(m)
        t = nb.tex(tex("fence.png"), nb.uv("tile"), out=None, alpha=True)
        nb.output(nb.principled(t.outputs["Color"], rough=0.45, metal=0.6, spec=0.5, alpha=t.outputs["Alpha"]))
    return build


def library():
    L = {}
    L["brick_deli"] = brick_builder(tint=(0.80, 0.70, 0.62), grime=0.5, streak=0.25, sat=0.5)
    L["brick_dark"] = brick_builder(tint=(0.54, 0.42, 0.36), grime=0.5, hue=0.49, sat=0.6, streak=0.3)
    L["brick_tan"] = brick_builder(tint=(0.85, 0.72, 0.55), grime=0.45, hue=0.52, sat=0.45, streak=0.3)
    L["brick_brown"] = brick_builder(tint=(0.64, 0.50, 0.42), grime=0.5, hue=0.5, sat=0.55, streak=0.28)
    L["stone"] = stone_builder()
    L["stone_dark"] = stone_builder(base=(0.36, 0.33, 0.29))
    L["frame_green"] = paint_builder(srgb_lin(38, 54, 44), wear=0.35)
    L["frame_white"] = paint_builder(srgb_lin(196, 188, 168), under=srgb_lin(90, 70, 52), wear=0.45, grime=0.5)
    L["frame_brown"] = paint_builder(srgb_lin(60, 40, 30), wear=0.3)
    L["store_metal"] = paint_builder(srgb_lin(64, 58, 52), under=srgb_lin(110, 104, 94), wear=0.2, rough=0.45)
    L["bulkhead"] = paint_builder(srgb_lin(40, 62, 48), under=srgb_lin(120, 100, 80), wear=0.4, grime=0.6)
    L["cornice_metal"] = paint_builder(srgb_lin(70, 64, 54), under=srgb_lin(110, 60, 30), wear=0.35, grime=0.2, scale=2.0)
    L["awning_frame"] = paint_builder(srgb_lin(54, 60, 54), under=srgb_lin(110, 64, 36), wear=0.4, rough=0.5)
    L["iron"] = paint_builder(srgb_lin(56, 48, 42), under=srgb_lin(104, 58, 32), wear=0.25, rough=0.55, grime=0.0)
    L["galv"] = paint_builder(srgb_lin(150, 152, 150), under=srgb_lin(110, 96, 80), wear=0.3, rough=0.4, grime=0.3)
    L["glass"] = glass_builder(curtain=srgb_lin(150, 120, 90))
    L["glass_plain"] = glass_builder()
    L["canvas"] = canvas_builder()
    L["sill_dark"] = flat_builder(srgb_lin(30, 26, 22), rough=0.9)
    L["roof_tar"] = flat_builder(srgb_lin(42, 40, 38), rough=0.95)
    L["blinds"] = flat_builder(srgb_lin(196, 182, 150), rough=0.8)
    L["curtain_red"] = flat_builder(srgb_lin(120, 44, 36), rough=0.9)
    L["curtain_cream"] = flat_builder(srgb_lin(205, 190, 160), rough=0.9)
    L["lit_window"] = emit_builder(srgb_lin(255, 196, 120), 2.5)
    L["tube"] = emit_builder(srgb_lin(255, 244, 220), 18.0)
    L["int_wall"] = interior_builder(color=srgb_lin(176, 160, 128))
    L["int_floor"] = interior_builder(color=srgb_lin(120, 104, 86))
    L["int_ceiling"] = interior_builder(color=srgb_lin(190, 184, 170))
    L["int_shelf"] = interior_builder(color=srgb_lin(120, 120, 118))
    L["int_dark"] = interior_builder(color=srgb_lin(44, 40, 36))
    L["el_steel"] = steel_builder(paint=srgb_lin(92, 82, 70), rust_amount=0.5, rust_runs=0.5)
    L["sky_fill"] = flat_builder((0.5, 0.5, 0.5))
    L["proxy"] = flat_builder(srgb_lin(70, 50, 40), rough=0.6)
    # deli specifics
    L["brick_deli_tag"] = tagged_brick_builder(tint=(0.80, 0.70, 0.62), grime=0.55, streak=0.25, sat=0.5)
    L["bulkhead_tag"] = tagged_paint_builder(srgb_lin(40, 62, 48), under=srgb_lin(120, 100, 80), wear=0.4, grime=0.6)
    L["door_green"] = paint_builder(srgb_lin(34, 58, 46), under=srgb_lin(60, 40, 30), wear=0.35, grime=0.5)
    L["canvas_under"] = flat_builder(srgb_lin(30, 48, 36), rough=0.95)
    L["counter"] = paint_builder(srgb_lin(120, 40, 34), under=srgb_lin(80, 60, 40), wear=0.2, grime=0.2)
    L["counter_top"] = flat_builder(srgb_lin(160, 160, 156), rough=0.4, spec=0.5)
    L["tile_floor"] = tile_floor_builder()
    L["int_shelves"] = interior_builder(path=tex("int_shelves.png"))
    L["int_fridge"] = emissive_image_builder(tex("int_fridge.png"), strength=2.2)
    L["int_menu"] = emissive_image_builder(tex("int_menu.png"), strength=1.2)
    L["ac_unit"] = ac_builder()
    L["grating"] = grating_builder()
    L["glass_lit"] = lit_glass_builder()
    L["glass_store"] = mirror_glass_builder()
    L["glow_card"] = emissive_image_builder(tex("street_glow.png"), strength=3.0)
    for name in ("hero", "bec", "missing", "icecold", "fight", "coffee", "deliver", "help", "atm", "fish", "dj",
                 "laundry", "noloiter"):
        L["poster_" + name] = image_builder(tex("poster_%s.png" % name), rough=0.6, spec=0.3, grime=0.15)
    L["posters"] = image_builder(tex("street_posters.jpg"), rough=0.6, spec=0.3, grime=0.0)
    L["sign_laundro"] = image_builder(tex("sign_laundro.png"), rough=0.7, spec=0.3, grime=0.2)
    L["sign_99"] = image_builder(tex("sign_99.png"), rough=0.7, spec=0.3, grime=0.2)
    # ground
    L["asphalt"] = concrete_builder(tex("street_asphalt.jpg"), 1.0)
    L["sidewalk"] = concrete_builder(tex("street_walk.jpg"), 1.0)
    # el
    L["el_concrete"] = stone_builder(base=(0.42, 0.39, 0.35), grime=0.6)
    L["el_tie"] = flat_builder(srgb_lin(46, 34, 26), rough=0.95)
    L["el_rail"] = paint_builder(srgb_lin(70, 48, 32), under=srgb_lin(150, 150, 150), wear=0.15, rough=0.4, grime=0.0)
    # props
    L["lamp_paint"] = paint_builder(srgb_lin(80, 84, 78), under=srgb_lin(116, 76, 46), wear=0.3, grime=0.35)
    L["lamp_lens"] = emit_builder(srgb_lin(255, 214, 160), 12.0)
    L["sign_noparking"] = flat_builder(srgb_lin(220, 214, 200), rough=0.5)
    L["sign_street"] = flat_builder(srgb_lin(30, 90, 60), rough=0.5)
    L["newsbox_blue"] = paint_builder(srgb_lin(30, 70, 140), under=srgb_lin(120, 120, 120), wear=0.35, grime=0.4)
    L["newsbox_front"] = flat_builder(srgb_lin(200, 196, 184), rough=0.3, spec=0.6)
    L["hydrant_paint"] = paint_builder(srgb_lin(170, 40, 30), under=srgb_lin(200, 170, 40), wear=0.35, grime=0.4)
    L["bag_black"] = flat_builder(srgb_lin(18, 18, 20), rough=0.35, spec=0.6)
    L["bag_white"] = flat_builder(srgb_lin(190, 188, 180), rough=0.4, spec=0.5)
    L["wire_basket"] = paint_builder(srgb_lin(40, 70, 50), under=srgb_lin(90, 60, 40), wear=0.3)
    L["trash_fill"] = flat_builder(srgb_lin(150, 140, 120), rough=0.8)
    L["car_paint"] = car_paint_builder(srgb_lin(110, 104, 98))
    L["car_glass"] = glass_builder(tint=srgb_lin(30, 32, 34), rough=0.15)
    L["car_grille"] = flat_builder(srgb_lin(28, 28, 28), rough=0.5)
    L["car_headlight"] = flat_builder(srgb_lin(200, 196, 180), rough=0.2, spec=0.8)
    L["car_taillight"] = flat_builder(srgb_lin(120, 20, 16), rough=0.3, spec=0.6)
    L["chrome"] = flat_builder(srgb_lin(170, 168, 160), rough=0.3, spec=0.8)
    L["tire"] = flat_builder(srgb_lin(24, 22, 22), rough=0.8)
    L["manhole_iron"] = steel_builder(paint=srgb_lin(40, 36, 32), rust_amount=0.6, scale=2.0)
    L["paper"] = flat_builder(srgb_lin(220, 214, 196), rough=0.9)
    L["can_red"] = flat_builder(srgb_lin(170, 30, 30), rough=0.3, spec=0.7)
    L["can_silver"] = flat_builder(srgb_lin(170, 170, 170), rough=0.3, spec=0.7)
    L["cup_white"] = flat_builder(srgb_lin(230, 226, 214), rough=0.6)
    L["steam"] = flat_builder((0.8, 0.8, 0.8))
    L["sky"] = flat_builder((0.5, 0.5, 0.5))
    # background
    L["bays"] = interior_builder(path=tex("bg_bays.jpg"))
    L["fence_mesh"] = fence_builder()
    L["shutter"] = paint_builder(srgb_lin(124, 122, 114), under=srgb_lin(90, 60, 40), wear=0.25, rough=0.5, grime=0.5)
    L["sign_band"] = paint_builder(srgb_lin(150, 40, 32), under=srgb_lin(60, 50, 40), wear=0.3, grime=0.2)
    # train
    L["train_steel"] = stainless_builder()
    L["train_flute"] = stainless_builder(flutes=True)
    L["train_end"] = stainless_builder(darker=0.15)
    L["train_door"] = stainless_builder(darker=0.25)
    L["train_stripe"] = stripe_builder()
    # lit car interior: one gradient over the window band (8.25-9.2 m), brightest under the ceiling lights
    L["train_window"] = lit_glass_builder(color=srgb_lin(255, 200, 130), strength=1.35, period=1.0, z0=8.2, base=0.75)
    L["train_sign"] = emit_builder(srgb_lin(255, 160, 40), 1.5)
    L["train_dark"] = flat_builder(srgb_lin(34, 30, 28), rough=0.8)
    L["train_roof"] = paint_builder(srgb_lin(96, 92, 86), under=srgb_lin(80, 50, 30), wear=0.3, rough=0.7, grime=0.0)
    L["train_wheel"] = flat_builder(srgb_lin(40, 36, 34), rough=0.5, spec=0.5)
    L["bake_white"] = flat_builder((0.8, 0.8, 0.8), rough=1.0, spec=0.0)
    return L
