"""Shared golden-hour look for all hero-prop bakes (sedan, boxes, props).

The street set bakes with the same layout.json sun; these constants keep our three GLBs
consistent with each other. Display values are what three.js should show after its
ACESFilmic tone mapping (textures are pre-compensated with paint.display_to_texture).
"""
SUN_STRENGTH = 6.5      # Blender sun irradiance (W/m^2) along layout.lights.envSunDir
SKY_STRENGTH = 0.85     # world background strength (gradient sky: layout fog -> sky colour)
SUN_ANGLE = 2.5         # degrees, softens baked shadow edges
# Display brightness of a white Lambert surface lit by REF_IRRADIANCE (baked diffuse units).
# REF_IRRADIANCE is the baked diffuse value of an open, sunlit horizontal surface.
REF_IRRADIANCE = 0.60   # measured: sunlit hood top p90 luminance of the DIFFUSE bake (sedan.py log)
WHITE_DISPLAY = 1.05
ACES_COMP = 1.0         # 1 = exact inverse of three.js ACES (what you paint is what you see)


def exposure():
    return WHITE_DISPLAY / REF_IRRADIANCE
