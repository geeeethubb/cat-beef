"""Vertex-lit detail geometry: thin / small parts (sashes, railings, fire escape, el ties, bracing, posts) leave
the baked atlases and become one draw call, "street_detail": COLOR_0 = baked light x tint, times a tileable
grunge texture on world-space planar UVs.  Pure Python (no bpy) so the split can be checked offline."""
from .mesh import MB, face_area_minedge, proj_uv, split_by
from .util import srgb_lin

# Small / thin faces of these materials leave the atlases and become one vertex-lit draw call ("street_detail"):
# COLOR_0 = baked light x tint, multiplied by the tileable grunge texture.
DETAIL_TINT = {
    "frame_white": srgb_lin(196, 188, 168), "frame_green": srgb_lin(40, 58, 46), "frame_brown": srgb_lin(64, 44, 32),
    "store_metal": srgb_lin(70, 64, 56), "iron": srgb_lin(62, 52, 46), "galv": srgb_lin(150, 152, 148),
    "stone": srgb_lin(178, 166, 146), "stone_dark": srgb_lin(98, 90, 80), "cornice_metal": srgb_lin(86, 78, 66),
    "awning_frame": srgb_lin(58, 64, 58), "lamp_paint": srgb_lin(88, 92, 86), "grating": srgb_lin(60, 52, 44),
    "el_tie": srgb_lin(52, 40, 30), "el_rail": srgb_lin(82, 60, 42), "el_steel": srgb_lin(92, 80, 68),
    "door_green": srgb_lin(36, 60, 48), "bulkhead": srgb_lin(40, 62, 48), "chrome": srgb_lin(170, 168, 160),
    "tire": srgb_lin(26, 24, 24), "counter": srgb_lin(120, 40, 34), "counter_top": srgb_lin(160, 160, 156),
    "int_shelf": srgb_lin(120, 120, 118), "int_dark": srgb_lin(44, 40, 36), "ac_unit": srgb_lin(176, 168, 148),
    "wire_basket": srgb_lin(44, 72, 52), "hydrant_paint": srgb_lin(170, 42, 32), "sign_noparking": srgb_lin(220, 214, 200),
    "car_grille": srgb_lin(40, 40, 40), "car_paint": srgb_lin(110, 104, 98), "newsbox_blue": srgb_lin(32, 70, 138),
    "shutter": srgb_lin(124, 122, 114), "sign_band": srgb_lin(150, 40, 32), "el_concrete": srgb_lin(108, 100, 90),
    "paper": srgb_lin(220, 214, 196), "can_red": srgb_lin(170, 30, 30), "can_silver": srgb_lin(170, 170, 170),
    "cup_white": srgb_lin(230, 226, 214), "bag_black": srgb_lin(20, 20, 22), "bag_white": srgb_lin(190, 188, 180),
    "trash_fill": srgb_lin(150, 140, 120), "tube": (1.0, 1.0, 1.0),
}

# always vertex-lit (thin by nature or tiny props); SIZED materials go only when the face is small or thin
ALWAYS = {"iron", "grating", "awning_frame", "galv", "paper", "cup_white", "can_red", "can_silver", "bag_black",
          "bag_white", "hydrant_paint", "lamp_paint", "wire_basket", "chrome", "tire", "trash_fill", "el_tie"}
SIZED = set(DETAIL_TINT) - ALWAYS - {"tube"}
MIN_EDGE = 0.07
MIN_AREA = 0.03


def is_detail(pts, mat):
    if mat in ALWAYS:
        return True
    if mat in SIZED:
        a, me = face_area_minedge(pts)
        return me < MIN_EDGE or a < MIN_AREA
    return False


def split(mb, name=None):
    """-> (atlas part, detail part).  Detail faces get world-planar 'tile' UVs (1 m per grunge tile)."""
    A, D = split_by(mb, lambda fi, pts, m: is_detail(pts, m), mb.name, name or (mb.name + "_detail"))
    for i, f in enumerate(D.F):
        D.UV[i] = {"tile": proj_uv([D.V[j] for j in f], 1.0)}
    return A, D


def drop_attr(mb, value=1):
    """Copy of mb without faces whose extra attribute == value (far LOD)."""
    keep, _ = split_by(mb, lambda fi, pts, m: mb.A[fi] == value, mb.name, mb.name + "_x")
    return keep


def grunge_mean(path):
    """Mean linear value of the (sRGB) grunge texture, so tint x light keeps the intended albedo."""
    try:
        from PIL import Image
        import numpy as np
        a = np.asarray(Image.open(path).convert("RGB"), np.float32) / 255.0
    except Exception:
        import OpenImageIO as oiio
        import numpy as np
        a = oiio.ImageInput.open(path).read_image("float")[..., :3]
    lin = np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
    return float(lin.mean())
