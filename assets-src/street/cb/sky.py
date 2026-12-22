"""Sky dome + vista (unlit, vertex colours x street_vista.jpg) and the matching Cycles world for the bakes.

Dome colours are authored as *display* colours and pre-inverted through three.js ACES so the runtime shows them as
painted. The mesh is tagged cb_sky / cb_fog=false: the loader draws it first, without depth writes and without fog.
The vista (towers with a water tower on the street's vanishing point, a low cross-street block and a ground strip that
closes the street end) lives in the same mesh, so it is a matte painting: one draw call, its own haze colours, never
in front of anything."""
import math

from .mesh import MB
from .util import LAYOUT, aces_inv, lin_to_srgb, norm, srgb_lin

SUN_TO = tuple(-c for c in LAYOUT["lights"]["envSunDir"])     # direction from the scene toward the sun


def _sun_vec():
    l = math.sqrt(sum(c * c for c in SUN_TO))
    return tuple(c / l for c in SUN_TO)


# display colours (sRGB 0..255)
HORIZON_SUN = (252, 216, 172)
HORIZON = (238, 204, 178)
MID = (198, 172, 162)
ZENITH = (128, 136, 164)
BELOW = (176, 150, 132)

# street_vista.jpg: a white patch for the dome (vertex colours carry its gradient) + painted vista swatches.
# Swatch rects in UV (u0, v0, u1, v1), v up; make_textures.py vista() paints exactly these.
VISTA_W, VISTA_H = 1024, 512


def _r(x0, y0, x1, y1):
    """Pixel rect (y down) -> UV rect (v up)."""
    return (x0 / VISTA_W, 1.0 - y1 / VISTA_H, x1 / VISTA_W, 1.0 - y0 / VISTA_H)


VISTA_RECTS = {
    "white": _r(8, 8, 56, 56),
    "front": _r(64, 0, 320, 512),      # shadowed street-facing facades, 28 m x 64 m
    "side": _r(320, 0, 448, 512),      # sunlit +X sides, 14 m x 64 m
    "dark": _r(448, 0, 576, 512),      # shadowed -X sides, 14 m x 64 m
    "block": _r(576, 0, 1024, 192),    # low cross-street block front, 60 m x 26 m
    "water": _r(576, 192, 704, 320),   # water tower staves (wraps once around)
    "roof": _r(704, 192, 768, 256),
    "ground": _r(768, 192, 832, 256),
}
VISTA_SPAN = {"front": (28.0, 64.0), "side": (14.0, 64.0), "dark": (14.0, 64.0), "block": (74.0, 26.0)}


def _mix(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))


def sky_display(d):
    """Display colour (sRGB 0..255 floats) for a unit direction d (glTF space)."""
    el = math.degrees(math.asin(max(-1.0, min(1.0, d[1]))))
    s = _sun_vec()
    cs = max(0.0, d[0] * s[0] + d[1] * s[1] + d[2] * s[2])
    if el < 0:
        base = _mix(HORIZON, BELOW, min(1.0, -el / 8.0))
    elif el < 14:
        base = _mix(HORIZON, MID, el / 14.0)
    else:
        base = _mix(MID, ZENITH, min(1.0, (el - 14) / 50.0))
    glow = cs ** 6 * 0.75 + cs ** 40 * 0.25
    hz = math.exp(-max(el, 0.0) / 10.0)
    base = _mix(base, HORIZON_SUN, min(1.0, glow * (0.6 + 0.4 * hz)))
    return base


def _white_uv(n):
    u0, v0, u1, v1 = VISTA_RECTS["white"]
    return [((u0 + u1) / 2, (v0 + v1) / 2)] * n


def dome(radius=150.0, seg=40, rings=12):
    mb = MB("sky")
    els = [-8.0, -2.0, 0.0, 3.0, 7.0, 12.0, 18.0, 26.0, 36.0, 50.0, 66.0, 80.0, 90.0]
    for j in range(len(els) - 1):
        for i in range(seg):
            q = []
            for (a, e) in ((i, els[j]), (i + 1, els[j]), (i + 1, els[j + 1]), (i, els[j + 1])):
                az = 2 * math.pi * a / seg
                er = math.radians(e)
                q.append((radius * math.cos(er) * math.cos(az), radius * math.sin(er), radius * math.cos(er) * math.sin(az)))
            # this order (azimuth then elevation) already faces the centre; reversing it wound the dome outward
            mb.face(q, "sky", uv={"tile": _white_uv(4)}, share=True)
    return mb


def _swatch_uv(name, pts, axis_u, u0m, v0m=0.0):
    """Planar UVs for a vista face: metres along axis_u (from u0m) and up (from v0m) into swatch `name`."""
    a0, b0, a1, b1 = VISTA_RECTS[name]
    su, sv = VISTA_SPAN[name]
    out = []
    for q in pts:
        mu = (q[0] * axis_u[0] + q[2] * axis_u[2]) - u0m
        mv = q[1] - v0m
        out.append((a0 + (a1 - a0) * min(max(mu / su, 0.0), 1.0), b0 + (b1 - b0) * min(max(mv / sv, 0.0), 1.0)))
    return out


def _fill_uv(name, n):
    a0, b0, a1, b1 = VISTA_RECTS[name]
    return [((a0 + a1) / 2, (b0 + b1) / 2)] * n


def _tower(mb, x0, x1, z0, z1, h, water=None, setback=None):
    """Box tower: +Z front (shadowed, faces the street), +X side sunlit, -X side shadowed, flat roof.
    z0 > z1 (front at z0). water = (x, z, r) for a water tower on the roof."""
    from .kit import oface
    fw = x1 - x0
    # front
    pts = [(x0, 0.0, z0), (x1, 0.0, z0), (x1, h, z0), (x0, h, z0)]
    oface(mb, pts, (0, 0, 1), "sky", uv={"tile": _swatch_uv("front", pts, (1, 0, 0), x0 - (28.0 - fw) / 2)})
    for xs, nx, sw in ((x1, 1, "side"), (x0, -1, "dark")):
        pts = [(xs, 0.0, z0), (xs, 0.0, z1), (xs, h, z1), (xs, h, z0)]
        oface(mb, pts, (nx, 0, 0), "sky", uv={"tile": _swatch_uv(sw, pts, (0, 0, -1), -z0)})
    pts = [(x0, h, z0), (x1, h, z0), (x1, h, z1), (x0, h, z1)]
    oface(mb, pts, (0, 1, 0), "sky", uv={"tile": _fill_uv("roof", 4)})
    if setback:
        # narrower crown on top (bulkhead / penthouse): front, both sides, roof
        sx0, sx1, sh = setback
        za, zb = z0 - 2.0, z1 + 2.0
        pts = [(sx0, h, za), (sx1, h, za), (sx1, h + sh, za), (sx0, h + sh, za)]
        oface(mb, pts, (0, 0, 1), "sky", uv={"tile": _swatch_uv("front", pts, (1, 0, 0), sx0 - 2.0, v0m=h - 40.0)})
        for xs, nx, sw in ((sx1, 1, "side"), (sx0, -1, "dark")):
            pts = [(xs, h, za), (xs, h, zb), (xs, h + sh, zb), (xs, h + sh, za)]
            oface(mb, pts, (nx, 0, 0), "sky", uv={"tile": _swatch_uv(sw, pts, (0, 0, -1), -za, v0m=h - 40.0)})
        pts = [(sx0, h + sh, za), (sx1, h + sh, za), (sx1, h + sh, zb), (sx0, h + sh, zb)]
        oface(mb, pts, (0, 1, 0), "sky", uv={"tile": _fill_uv("roof", 4)})
    if water:
        wx, wz, r = water
        y0 = h + (setback[2] if setback else 0.0)
        n = 10
        legs = 3.0
        tank = 4.2
        ring0 = [(wx + r * math.cos(2 * math.pi * i / n), y0 + legs, wz + r * math.sin(2 * math.pi * i / n)) for i in range(n)]
        ring1 = [(p[0], p[1] + tank, p[2]) for p in ring0]
        a0, b0, a1, b1 = VISTA_RECTS["water"]
        for i in range(n):
            j = (i + 1) % n
            th = 2 * math.pi * (i + 0.5) / n
            uv = [(a0 + (a1 - a0) * i / n, b0), (a0 + (a1 - a0) * (i + 1) / n, b0), (a0 + (a1 - a0) * (i + 1) / n, b0 + (b1 - b0) * 0.8),
                  (a0 + (a1 - a0) * i / n, b0 + (b1 - b0) * 0.8)]
            oface(mb, [ring0[i], ring0[j], ring1[j], ring1[i]], (math.cos(th), 0, math.sin(th)), "sky", uv={"tile": uv})
        apex = (wx, y0 + legs + tank + 1.8, wz)
        for i in range(n):
            j = (i + 1) % n
            th = 2 * math.pi * (i + 0.5) / n
            uv = [(a0 + (a1 - a0) * i / n, b0 + (b1 - b0) * 0.82), (a0 + (a1 - a0) * (i + 1) / n, b0 + (b1 - b0) * 0.82),
                  ((a0 + a1) / 2, b1 - 0.002)]
            oface(mb, [ring1[i], ring1[j], apex], (math.cos(th), 0.6, math.sin(th)), "sky", uv={"tile": uv})
        for k in range(4):
            a = 2 * math.pi * (k + 0.5) / 4
            lx, lz = wx + r * 0.75 * math.cos(a), wz + r * 0.75 * math.sin(a)
            for (dx, dz, nrm) in ((0.18, 0, (0, 0, 1)), (0, 0.18, (1, 0, 0))):
                pts = [(lx - dx, y0, lz - dz), (lx + dx, y0, lz + dz), (lx + dx, y0 + legs, lz + dz), (lx - dx, y0 + legs, lz - dz)]
                oface(mb, pts, nrm, "sky", uv={"tile": _fill_uv("roof", 4)})


def vista():
    """Matte-painted far skyline on the street's vanishing point (z -100 .. -150), inside the sky dome mesh."""
    from .kit import oface
    mb = MB("vista")
    # ground strip closing the street end (beyond street.zFar the dome's below-horizon colour would show)
    zf = LAYOUT["street"]["zFar"]
    pts = [(-70.0, 0.0, zf + 1.0), (70.0, 0.0, zf + 1.0), (70.0, 0.0, -149.0), (-70.0, 0.0, -149.0)]
    oface(mb, pts, (0, 1, 0), "sky", uv={"tile": _fill_uv("ground", 4)})
    # low cross-street block closing the street (T-junction), with a broken roofline
    for (x0, x1, h) in ((-34.0, -14.0, 17.0), (-14.0, 4.0, 14.5), (4.0, 22.0, 16.0), (22.0, 40.0, 13.0)):
        z = -102.0
        pts = [(x0, 0.0, z), (x1, 0.0, z), (x1, h, z), (x0, h, z)]
        oface(mb, pts, (0, 0, 1), "sky", uv={"tile": _swatch_uv("block", pts, (1, 0, 0), -34.0)})
        pts = [(x0, h, z), (x1, h, z), (x1, h, z - 12.0), (x0, h, z - 12.0)]
        oface(mb, pts, (0, 1, 0), "sky", uv={"tile": _fill_uv("roof", 4)})
    # towers: main one on the vanishing point (water tower on its roof), one rising over the left row, one right
    _tower(mb, -3.0, 9.0, -136.0, -148.0, 52.0, water=(0.4, -141.0, 2.1), setback=(1.5, 8.0, 4.5))
    _tower(mb, -26.0, -12.0, -122.0, -134.0, 41.0, water=(-16.5, -127.0, 1.8))
    _tower(mb, 15.0, 29.0, -118.0, -130.0, 46.0)
    return mb


def vertex_colors(mb, n_dome):
    """Per-vertex linear colours: the first n_dome vertices are the dome (ACES-inverted display colours), the rest
    (vista) are white, as its swatches are painted already ACES-inverted."""
    out = []
    for i, v in enumerate(mb.V):
        if i >= n_dome:
            out.append((1.0, 1.0, 1.0))
            continue
        d = norm(v)
        disp = sky_display(d)
        lin = srgb_lin(*[min(255.0, c) for c in disp])
        out.append(aces_inv(lin))
    return out


def world_nodes(world, strength=1.0):
    """Cycles world: same gradient (as scene-linear radiance, not display) + warm sun-side glow."""
    import bpy
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Generated"], sep.inputs[0])
    # elevation factor from Blender Z (up)
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    nt.links.new(sep.outputs["Z"], ramp.inputs["Fac"])
    cr = ramp.color_ramp
    cr.interpolation = "B_SPLINE"
    # scene radiance roughly matching the art: warm low sky, cooler and more neutral high sky, so the sky-lit
    # shadows go warm grey instead of saturated orange (critique: (150, 162, 186) up high)
    stops = [(0.0, srgb_lin(236, 192, 156)), (0.12, srgb_lin(222, 198, 180)), (0.45, srgb_lin(184, 182, 188)),
             (1.0, srgb_lin(150, 162, 186))]
    cr.elements[0].position = stops[0][0]
    cr.elements[0].color = stops[0][1] + (1.0,)
    cr.elements[1].position = stops[-1][0]
    cr.elements[1].color = stops[-1][1] + (1.0,)
    for pos, col in stops[1:-1]:
        e = cr.elements.new(pos)
        e.color = col + (1.0,)
    # sun glow: dot(dir, sun)
    s = _sun_vec()
    sb = (s[0], -s[2], s[1])
    dotn = nt.nodes.new("ShaderNodeVectorMath")
    dotn.operation = "DOT_PRODUCT"
    nt.links.new(tc.outputs["Generated"], dotn.inputs[0])
    dotn.inputs[1].default_value = sb
    mx = nt.nodes.new("ShaderNodeMath")
    mx.operation = "MAXIMUM"
    nt.links.new(dotn.outputs["Value"], mx.inputs[0])
    mx.inputs[1].default_value = 0.0
    pw = nt.nodes.new("ShaderNodeMath")
    pw.operation = "POWER"
    nt.links.new(mx.outputs[0], pw.inputs[0])
    pw.inputs[1].default_value = 5.0
    gl = nt.nodes.new("ShaderNodeMix")
    gl.data_type = "RGBA"
    gl.blend_type = "ADD"
    gl.clamp_result = False
    nt.links.new(pw.outputs[0], gl.inputs["Factor"])
    nt.links.new(ramp.outputs["Color"], gl.inputs[6])
    gl.inputs[7].default_value = (1.4, 0.75, 0.35, 1.0)
    # below the horizon: dim warm ground bounce from the city beyond the modelled set
    below = nt.nodes.new("ShaderNodeMath")
    below.operation = "LESS_THAN"
    nt.links.new(sep.outputs["Z"], below.inputs[0])
    below.inputs[1].default_value = 0.0
    gm = nt.nodes.new("ShaderNodeMix")
    gm.data_type = "RGBA"
    nt.links.new(below.outputs[0], gm.inputs["Factor"])
    nt.links.new(gl.outputs[2], gm.inputs[6])
    gm.inputs[7].default_value = srgb_lin(84, 74, 66) + (1.0,)
    nt.links.new(gm.outputs[2], bg.inputs["Color"])
    bg.inputs["Strength"].default_value = strength
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])
    return world
