"""Derived dimensions shared by geometry (Blender) and texture authoring (Pillow). glTF/layout space, metres.

Footprints come from layout.json. Vertical facade detail (floor split) is a set decision: layout says 4 storeys and
3.1 m floors (12.4 m); the art reads as a taller shop floor with the awning between storefront and 2nd-floor sills,
so the ground floor is 4.4 m and upper floors 2.95 m (roof 13.25 m, cornice top ~14.1 m).
"""
import math

from .util import LAYOUT

D = LAYOUT["deli"]
FX = D["facadeX"]                  # facade plane (faces +X)
Z0, Z1 = D["zFrom"], D["zTo"]      # 4.0 .. -11.0
_sf = (D["storefront"]["zFrom"], D["storefront"]["zTo"])
SF_Z0, SF_Z1 = max(_sf), min(_sf)  # 1.5 .. -7.5 (layout lists them low..high)
SF_H = D["storefront"]["height"]   # 3.0
GF = 4.4
UF = 2.95
FLOORS = D["floors"]
ROOF = GF + UF * (FLOORS - 1)
CORNICE_H = 0.85

AW = D["awning"]
AW_Z0, AW_Z1 = max(AW["zFrom"], AW["zTo"]), min(AW["zFrom"], AW["zTo"])   # 1.2 .. -7.2
AW_Y = AW["y"]                          # valance bottom 3.05
AW_DEPTH = AW["depth"]                  # 1.35 projection
AW_VAL = 0.34                           # valance height
AW_TOP = 4.95                           # wall attachment
AW_SLOPE_LEN = math.hypot(AW_DEPTH, AW_TOP - (AW_Y + AW_VAL))
AW_PROFILE = AW_VAL + AW_SLOPE_LEN      # uv v spans valance bottom (0) -> wall (1)
AW_LEN = AW_Z0 - AW_Z1
AW_TEXT = AW["text"]

# upper-floor windows (centre z) and size
WIN_Z = [3.05, 1.3, -0.45, -2.2, -3.95, -5.7, -7.95, -9.7]
WIN_W = 0.95
WIN_H = 1.62
SILL_OFF = 0.78                         # sill height above floor line
FIRE_Z0, FIRE_Z1 = -6.95, -10.7         # fire escape span (covers the last two window columns)

DOOR_Z = -1.2                           # deli entrance (layout 'door' spectator sits at z=-1.2)
DOOR_W = 1.25
RES_DOOR_Z = -9.15                      # residential entrance in the far bay

# Street lamp. layout.json is not owned by the street track; the art director moved the lamp out from between the
# fighters' faces in the combat shot (critique 3: z -6.8 lands at 0.47 of the frame width, between Mango's and Cash's
# heads; z -3.6 puts the pole at about 0.25, behind Mango's shoulder against the storefront). Until layout.json
# carries a new streetLamp.pos the build uses the proposal; as soon as layout changes it, layout wins.
_LAMP_OLD = (-1.45, 0.15, -6.8)
LAMP_PROPOSED = (-1.45, 0.15, -3.6)
_lp = tuple(LAYOUT["streetLamp"]["pos"])
LAMP_POS = LAMP_PROPOSED if max(abs(a - b) for a, b in zip(_lp, _LAMP_OLD)) < 1e-6 else _lp
