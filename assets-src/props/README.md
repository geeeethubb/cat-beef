# Hero props: sedan, cardboard pile, sidewalk props

Headless Blender pipeline for three set files loaded by `src/render/set/loadSet.ts`:

| File | Contents | Draws | Triangles | Size | Textures (embedded) |
|---|---|---|---|---|---|
| `public/assets/set/sedan.glb` | hero sedan (fight floor) | 9 | 28,060 | 1.25 MB | hood, front, fender, body: 1024 JPG; glass: 512 PNG |
| `public/assets/set/boxes.glb` | 5 cardboard boxes, tin can, newspaper, contact shadow | 7 | 4,566 | 0.41 MB | boxes 1024 JPG; boxes_shadow 512 PNG |
| `public/assets/set/props.glb` | milk crate, trash can, 2 trash bags, gutter litter, contact shadows | 4 | 6,414 | 0.53 MB | props_crate 512 PNG (alpha cut-out); props 512 JPG; props_shadow 512 PNG |

Figures from the 2026-12-22 refinement-pass full builds; each script prints them again at the end
of its run. All three validate with 0 errors and 0 warnings (glTF validator 2.0.0-dev.3.10;
sedan.glb has one info: the shadow catcher's unused TEXCOORD_0).

Everything is original authored geometry built in numpy (glTF coordinates, metres), lit by
Cycles bakes of the layout.json golden-hour sun, and painted in numpy. No concept art, photos of
real cars or brand material is used anywhere. Working files, bake caches and texture masters stay
in `assets-src/props/_build/` (gitignored); no .blend files are written.

## Rebuild

Run from the repo root. Blender 5.2 LTS portable:

```sh
B=../.cat-beef-tools/blender/blender-5.2.6-windows-x64/blender.exe
"$B" -b --factory-startup --python-exit-code 1 -P assets-src/props/sedan.py --
"$B" -b --factory-startup --python-exit-code 1 -P assets-src/props/boxes.py --
"$B" -b --factory-startup --python-exit-code 1 -P assets-src/props/props.py --
node ../.cat-beef-tools/probe/validate_glb.mjs public/assets/set/sedan.glb   # etc.
```

Options after `--` (all three scripts): `fast` (48 spp bakes with their own cache entries, for
look iteration), `nocache` (ignore cached bakes). `sedan.py` also takes `tris` (triangle report,
no bake), `only=hood,front` (repaint only those atlases and reuse the other textures in
`_build/tex`) and `decal` (also export `sedan_ground_shadow`, see below). Full builds use 256 spp.
A full sedan build takes about 8 min on the dev laptop (Cycles CPU, 256 spp; `fast` about 11 min
the first time because every atlas re-bakes, 2-3 min with cached bakes); boxes about 2.5 min and
props about 1.5 min. Bakes are cached by a signature of geometry, lights, cameras and bake albedos, so a
paint-only change re-runs in seconds to a minute.

Preview in the real renderer (do not edit lab/set.html): `npx vite --port 5173 --strictPort`, then
`http://localhost:5173/lab/set.html?shot=combat|koFront|sleeper|intro|koBoxes`.
`assets-src/props/_build/cam.sh out.png "px,py,pz" "tx,ty,tz" fov [cats]` captures any other
camera through `tools/capture.mjs` (it overrides `layout.cameras.combat` in the page).

## Files

- `lib/cbp.py`: Blender helpers. Parts to objects, shelf atlas packing, environment proxies of
  the street (layout.json), golden-hour sun + gradient sky, G-buffer and lighting bakes,
  contact-shadow bakes, export with `export_extras=True`, GLB report, text masks.
- `lib/paint.py`: numpy painting toolkit (noise, Worley, blur, triplanar, sRGB, ACES inverse).
- `lib/geo.py`: shared mesh builders (bevelled boxes, lathes, sweeps).
- `look.py`: shared look constants for all three files (sun/sky strength, exposure).
- `sedan_geo.py`, `sedan_paint.py`, `sedan.py`: the car.
- `boxes_geo.py`, `boxes_paint.py`, `boxes.py`: the cardboard pile (art/06).
- `props_geo.py`, `props.py`: crate, trash can, bags, litter.
- `preview_geo.py`: quick Workbench previews of raw geometry (`_build/preview_*.png`).

## How the look is made

1. Geometry is authored as parts with metre-scale UVs, packed per atlas by texel density.
2. Cycles bakes per atlas: position, normal, part/kind id, coverage, diffuse irradiance
   (direct + indirect, sun + sky + bounce from the street proxies), AO, and glossy reflections
   from the game cameras that look at that surface (`ATLASES[...]['glossy']`).
3. Painters compute display colour `E * (albedo * diffuse + specular * glossy)` with
   `E = WHITE_DISPLAY / REF_IRRADIANCE = 1.05 / 0.60`, then `finish()` applies a highlight shoulder
   and the exact inverse of three.js ACES Filmic, so the unlit texture shows what was painted.
4. Fine relief the mesh cannot carry (grit, freckles, chips, dents' folds, cardboard creases,
   bag crinkles) is a height field that re-lights the sun share of the diffuse bake
   (`sedan_paint.relit_diffuse`): at the 21 deg sun a 3 deg facet tilt changes the value ~15 %.
5. The hood (`sedan_paint.paint_hood`) is near-black warm paint whose surviving clear coat
   forms hard, ragged-edged islands (about 80 % of the panel); the dull patches between them are
   a little chalky. An art-directed sheen (`SHEEN_AT` (0, 0.50), `hood_sheen`) is a sharp lobe
   (exponent 40-200 by roughness) aimed to reflect into the combat camera between the fighters
   and the lip, like art/04 and art/07, carried only by the clear-coat islands. The lip's crest
   and the buckle's fold catch a thin, broken golden line. Rust sits on the lip, the hems, the
   impact notch and sparse blotches/flakes; scratches are a few dark grooves. It is baked for
   the combat camera. Measured display luminance (sRGB 0-255) of the combat view's hood:
   p5/p50/p95 about 33/57/155.
6. The hood atlas is warped for texel density (`sedan_geo.hood_uv`): 1.55x across |x| < 0.42 and
   1.3x for z > 0.25 (what the combat and sleeper cameras see up close), 0.45x / 0.35x on the
   sides and under the windshield: about 820 px/m across and 690 px/m along the fight area.
7. Glossy bakes are only meaningful where the bake camera sees the surface. Texels it sees from
   behind get an angle-averaged Fresnel and a reflection capped to the local irradiance
   (`Ctx.fresnel`, `Ctx.__init__`); without this the car's right side read as cream paint.

Lighting consistency with street.glb: the street proxies in `cbp.env_parts` mirror layout.json.
The el deck proxy is 82 % transparent to light, because the street set's el is an open girder
deck and its sidewalk stays sunlit; a solid deck shadowed the left third of the hood and the
whole left sidewalk. Contact-shadow decals combine the full-light ratio (contact and sky
occlusion) with a sun-only visibility bake, scaled so a full sun shadow lands at ~0.55 of the lit
ground, which is where street.glb's own baked shadows sit (`cbp.shadow_alpha`).

## Runtime conventions

All meshes are `cb_unlit: true` (MeshBasicMaterial with the baked map), `cb_castShadow: false`,
`cb_receiveShadow: false`, unless noted. No bones, skins, morph targets or animations in any file.
glTF +X is the car's left (driver's) side: the car faces +Z.

### sedan.glb

```
sedan                (cb_name sedan_root)      world origin
  car_body           (cb_name car_body)        empty at (0, wheel radius, axle midpoint): pivot for body roll/bounce
    hood_surface     (cb_name hood_surface)    the fight floor, crumple included; 1024 atlas
    hood_shadow      (cb_name hood_shadow)     cb_shadowCatcher, cb_shadowOpacity 0.5, cb_receiveShadow:
                                               follows hood + crumple 6 mm above it, takes the cats' real-time shadows
    sedan_front      (cb_name sedan_front)     grille, bumper, lens surrounds, indicators, front plate, header
    sedan_fender                               front fenders, front arch lips, cowl
    sedan_body                                 doors, roof, quarters, trunk, mirrors, handles, rub strips,
                                               wipers, black mast antenna, interior, rear
    sedan_glass                                windshield (sticker), windows; alpha blended
    headlight_L      (cb_name headlight_L)     +X side. MeshLambert with the baked lens as base colour
    headlight_R      (cb_name headlight_R)     map and as emissiveMap, cb_emissive #ffffff,
                                               cb_emissiveIntensity 0.6 at rest; raise emissiveIntensity
                                               (2.5-4) for the car-alarm flash. The lens reads at
                                               emissiveIntensity 0 too (lit base colour).
  sedan_wheels       (cb_name sedan_wheels)    tyres + steel wheels (not under car_body, so the
                                               body can bounce on its wheels)
```

Hood top (layout.car.hood): `y(x, z) = rearY + (frontY - rearY) * t + crown * (1 - (x / 0.80)^2) - 0.0113`
with `t = (z - rearZ) / (frontZ - rearZ)` (the -11.3 mm offset puts the fighters' marks exactly
at y 0.985; `sedan_geo.hood_smooth`), rolled down tightly at the lip (`ROLL_A` 0.085, `ROLL_B`
0.042), plus:

- the front-end buckle (`sedan_geo.CRUMPLE_PTS`, art/04 and art/07): laid out as a hand-placed
  TIN (Delaunay of 26 points, depths x0.65) over x -0.36..0.47, z 0.78..1.22, then smoothed with
  a 22 mm Gaussian (`CRUMPLE_BLUR`) into a shallow sheet-metal buckle. Something hit the lip
  right of centre (x 0.06): the lip is notched down ~14 mm and a soft valley (`VALLEY_PTS`) runs
  back from the notch to a transverse fold. The fold (`RIDGE_PTS`) is the one crisp crease, a
  1.2 mm tent 24 mm wide on the smoothed sheet, so the low sun draws a single highlight line
  across it. Relief -15 / +5 mm with slopes up to 13 deg; the cycle 2 faceted TIN (x1.3, -34 /
  +13 mm, 17 deg, 2-21 deg creases) read as a black pyramid pit. The outer ring is at depth 0:
  no crater rim. It replaces the round dent of `layout.car.dent` (centre (0.05, 0.6), radius
  0.28), whose rim sat under the fighters' marks; nothing in `src/` reads `car.dent`.
- a gentle oil-can sag of 7.5 mm (sigma 0.095 m) where the sleeper curls (`SAG`, at (0.10, 0.43)).

Measured by ray casts on the exported, decimated hood: 0.9850 under mango, 0.9848 under cash,
0.9776 under the sleeper; notch at the lip 0.9335 at (0.06, 1.22) (0.9148 before the cycle 3
buckle).
The fender tops and the fascia corners follow the hood's roll (`roll_y`, `fender_top_y`) and the
header cap is clamped under them (`_header_cover`), so the front corners turn down with the hood.

`sedan_ground_shadow` is not exported by default: street.glb's bake already contains the car's
cast shadow and contact darkening on the asphalt and sidewalk (checked with
`lab/set.html?files=street.glb`), and the decal doubled it. Build with `-- decal` if the street
is ever re-baked without the car.

### boxes.glb

```
boxes                (cb_name boxes_root)
  box_1..box_5       (cb_name box_1..box_5)    one object per box, pivot at the centre of its
                                               ground contact face, rotation = pile yaw + box yaw
  boxes_litter       (cb_name boxes_litter)    tin can (TOMATOES) + crumpled newspaper
  boxes_shadow       (cb_name boxes_shadow)    contact/cast shadow decal on the street (alpha blend)
```

box_1 is the open MARLIN DELI box facing the koBoxes camera; box_3 sits on box_2; box_5 sits on
the knocked-over box_4. Panels bulge 6-10 mm, box_1 and box_4 have a crushed corner (a flat
creased facet, `BoxSpec.crush`), box_1's flaps are folded once along a crease (two flat
segments) and its cut tape ends stay on the front and back walls. The newspaper's page image is
sampled with v flipped (`boxes_paint.paint_paper`), so the masthead reads "THE DAILY BEEF" from
the street. Lighting is baked into each box, so a box that tumbles keeps its baked
light (fine for a short KO beat). Fade `boxes_shadow` out (material opacity) once boxes move.

### props.glb

```
props                (cb_name props_root)
  crate              (cb_name crate)           upside-down milk crate, top at y 0.47 (the 'crate'
                                               spectator spot), pivot at its base centre; cb_alphaTest 0.5
  trashcan           (cb_name trashcan)        dented galvanised can with an askew lid, pivot at base centre
  props_litter       (cb_name props_litter)    2 trash bags, paper cup, wads, crushed soda can (gutter)
  props_shadow       (cb_name props_shadow)    two shadow patches on the sidewalk (alpha blend)
```

The crate's lattice is an alpha cut-out (glTF MASK), so the cats' real-time shadows and the
sidewalk show through it; the inner skin keeps the far wall dark. The crate shadow and its
interior light were baked with the holes, so the cast shadow is dappled.

## Budget (mobile)

Measured with the street.glb and train.glb builds present on 2026-12-22 (street 20 draws,
39,836 tris, 6.39 MB; train 1 draw, 2,264 tris, 0.26 MB), the five set files total
41 draws, 81,140 triangles and 8.83 MB (8,833,136 bytes), against the target of <= 45 draws,
<= 90k triangles, <= 12 MB. In the renderer (`window.__lab.info()`, set only, no cats) the
intro shot draws 35 calls / 78,639 triangles and combat 33 / 74,080.
Textures: hero atlases 1024, secondary 512, JPG for colour, PNG only where alpha is needed.

## Third-party textures (CC0)

Used through `assets-src/textures/` (see its PROVENANCE.md). Files are read unedited; every
derivation happens in code at build time:

- `car_paint_rust` (ambientCG Metal025): rust colour, high-pass grain and rust speckle masks
  (triplanar) on the car.
- `cardboard` (ambientCG Cardboard004): high-pass fibre grain, torn-paper mask, low-saturation tint
  on the boxes.
- `milk_crate_plastic` (ambientCG Plastic017B): high-pass scuff lines on the crate.

## Invented text and marks

All text is original and fictional, rendered from Blender's bundled Inter font (SIL OFL 1.1):
licence plate "CAT 8EEF" / "STREET LEAGUE" / "1989"; windshield sticker "07 PERMIT"; box prints
"MARLIN / DELI" with "SANDWICHES - COFFEE", "THIS SIDE UP", "BAY ST. / PRODUCE" with
"NET WT 40 LB" and "KEEP COOL", "FRAGILE / HANDLE WITH CARE", "NAPKINS / 500 CT"; can label
"TOMATOES"; newspaper "THE DAILY BEEF" / "HOOD WAR ON BAY ST.". The car has no maker badge (a
blank chrome shield on the grille only); the soda can is plain red. Marlin Deli is the game's own
deli.

## Integrator notes

- Give the hood map anisotropy (`renderer.capabilities.getMaxAnisotropy()`, 4-8): the combat
  camera sees it at a grazing angle.
- Baked views: hood (combat camera), front (front/koFront), fender (koFront), body (intro).
  Reflections are correct from those directions and plausible elsewhere.
- The sleeper camera is framed tighter than art/07; the headlights sit just below its frame.
- `layout.car.dent` no longer describes the hood: the crumple's extent is
  `sedan_geo.CRUMPLE_BOX` (x -0.36..0.47, z 0.78..1.22, deepest at (0.06, 1.22)). Suggested
  layout value if anything should read it: `{"center": [0.06, 1.0], "radius": 0.25, "depth": 0.015}`.
- `director.setHeadlights(0)` sets emissiveIntensity 0 at rest; the lens still shows through its
  lit base colour, but restoring the GLB's `cb_emissiveIntensity` (0.6) at rest matches the lab.
- The koBoxes camera is ~1.7 m from box_1; anything closer magnifies the 1024 atlas.
- Spectators: the crate top is the 'crate' spot (y 0.47). The trash can and bags stand between
  the 'curb' spectator and the street lamp (z -5.4 to -6.5), clear of street.glb's own bag pile
  at z -8.3 to -9.0.
