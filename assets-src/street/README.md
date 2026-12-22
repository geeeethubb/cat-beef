# Street set (Marlin Deli block): Blender pipeline

Scripts in this folder generate `public/assets/set/street.glb` and `public/assets/set/train.glb`. Everything is
authored as code: original geometry, original lettering, posters and graffiti, and a Cycles golden-hour bake.
Working files (raw bakes, generated textures, previews, `.blend`) live in `_build/` (gitignored) and are never committed.

## Rebuild

```bash
# 1. textures (system Python 3 + Pillow + numpy); writes _build/tex/*
python assets-src/street/tex/make_textures.py            # all jobs, or name jobs: ... street_asphalt poster_atlas

# 2. geometry + bake + export (Blender 5.2 portable)
BL="../.cat-beef-tools/blender/blender-5.2.6-windows-x64/blender.exe"      # from the repo root
"$BL" -b --factory-startup --python-exit-code 1 -P assets-src/street/build.py -- [--quick] [--save-blend]
#   --quick        1/4-size atlases, 16/32 samples, AABB packing (~35 s): composition and colour checks
#   (default)      1024 px atlases baked at 2048 and box-filtered, 96 samples, 256 vertex samples (~22 min)
#   --outdir DIR   write street.glb / train.glb there instead of public/assets/set (iteration builds:
#                  --outdir assets-src/street/_build/glb, viewed with preview.html?build=1)
#   --expo F       scales every baked radiance (default 1.0)   --samples N  --vsamples N
#   --sky F        bake sky fill multiplier (default 1.35)
#   --amb r,g,b    flat ambient floor x albedo, linear (default 0.20,0.21,0.24)
#   --floor r,g,b  warm black level added as floor * exp(-lum / toe) (default 0.040,0.031,0.023)
#   --toe K        toe width (default 0.03): radiance above ~0.1 is untouched
#   --save-blend   writes _build/street_baked.blend for inspection

# 3. look at it in the real renderer (npm run dev)
#   http://localhost:5173/lab/set.html?shot=combat&cats=0          (intro, overShoulder, koFront, sleeper)
#   http://localhost:5173/assets-src/street/preview.html?shot=koFront&cats=0&build=1   iteration build, see below
```

`_build/tools/` (gitignored) holds the review helpers used for the refinement pass: `cap.sh <outdir> <prefix> [query]`
captures the five layout shots plus the crane / koE / combatB candidates, `measure.py` prints the black-crush metric
(share of pixels under 6 % luma in the top 55 % of the frame, median luma) and `darkmask.py` paints those pixels.

`_build/report.json` lists triangles per object, achieved texel density per atlas, bake timings and radiance stats.

## Files

| Path | Role |
|---|---|
| `build.py` | entry point: geometry, Cycles bakes, export of both GLBs |
| `cb/spec.py` | deli dimensions derived from `src/render/layout.json` |
| `cb/mesh.py`, `cb/kit.py` | pure-Python mesh builder (glTF space, +Y up) and an architectural kit: walls with openings, sash windows, reveals, mouldings, brackets |
| `cb/deli.py` | Marlin Deli: brick facade, storefront, bulkheads, door, awning, interior, upper floors, cornice, fire escape, AC units; `brick_layout()` packs the deli_brick atlas by hand |
| `cb/ground.py` | street (tensor grid), sidewalks in 1.5 m flags, curbs |
| `cb/el.py` | elevated-railway bay: twin-channel latticed columns (X-lacing on the +Z / -Z faces, riveted tie plates), chamfered pedestals, flared knee plates, cap girder, I-girders with stiffeners, X-bracing, ties, rails, far-side handrail |
| `cb/props.py` | street lamp (position `spec.LAMP_POS`), newspaper box, hydrant, knotted trash bags and basket, a generic parked sedan (no badges), manhole, litter, one broad steam plume |
| `cb/bg.py` | lots behind the deli, far rows, right-hand row, towers with water towers, chain-link fence |
| `cb/sky.py` | sky dome (inward-wound, warm horizon), the vista matte (cross-street block, a tower with a water tower on the vanishing point, two flanking towers) in the same mesh, and the matching Cycles world |
| `cb/train.py` | four fluted stainless cars with an original teal and orange livery |
| `cb/detail.py` | moves thin parts (sashes, railings, fire escape, el ties, lacing and bracing, lamp, posts) to one vertex-lit mesh |
| `cb/mats.py`, `cb/blend.py` | Cycles bake materials, bpy glue (unwrap, pack, bake, export) |
| `tex/make_textures.py`, `tex/common.py`, `tex/letters.py` | awning art, graffiti, posters, signs, bay atlas, ground textures |
| `preview.html`, `preview.ts` | proposal preview: art-matching cameras, a fog opt-out for the sky, and `__lab.info().visible`, the meshes inside the camera frustum, for draw-call accounting (does not touch lab/ or src/). vite.config.ts keeps assets-src out of the file watcher, so the dev server caches `preview.ts`. After editing it, bump the `rev` query in preview.html or restart the server |

## How the set is lit and stored

- Sun: `layout.lights.envSunDir` is the direction the light travels. Colour is `envSunColor`, 2.2 degrees soft, about 21 degrees above the horizon, ahead and to the right of the combat camera. The world is a warm-neutral gradient with a glow on the sun side, a dim warm ground below the horizon, and 4 bounces.
- Unique atlases, `cb_unlit`. These are deli_awning, deli_lo, deli_brick, deli_wall, deli_trim, deli_int, bg_near, el and the train body at 1024 px, and props at 512 px. Each is baked COMBINED at twice its size, box-filtered down and saved as JPG.
  - deli_brick holds the ground-floor brick and its graffiti on a hand-packed layout (`deli.brick_layout()`, no smart project). Zone A, left of the storefront beside the fight, fills the atlas height at 266 px/m. The residential bay gets 139 px/m, and the band over the storefront, seen only under the valance, about 111 px/m. The strips hidden behind the base course, sidewalk and belt course get 16 px/m. Inside deli_lo the brick got about 68 px/m.
  - For the other atlases the texel budget is camera-aware: each face's demand is focal/depth over the five layout cameras, clamped to 0.35 to 3 times the 90th percentile. Long islands are cut into near-square chunks, then everything is packed with CONCAVE packing at a 5 px gutter. The el bakes one bay and its UVs are copied to all 12 bays. Bays past z = -28 (about 30 m from the fight) drop the column lacing, bays past z = -40 also their stiffeners and handrail posts.
- Vertex-lit, `cb_unlit`. These are the street, sidewalks, posters (one 1024 atlas, about 450 px/m, crisp in overShoulder), far buildings, fence and thin detail. The Cycles DIFFUSE direct+indirect bake goes into a float colour attribute (COLOR_0, values above 1 are kept) and multiplies a tiling texture on TEXCOORD_0. That texture is asphalt, flags, the poster atlas, the bay atlas, the fence or a neutral grunge.
  - Light is baked at probes, not at the mesh vertices: one 3 mm triangle per face corner, pulled 30 % toward the face centre and 4 mm off it (`blend.bake_light_corners`). Vertices of thin parts sit inside the parts they meet and used to bake to exactly zero. Corners that still see no light take their face's lit corners, then their neighbours' (`fill_dark_corners`); `report.json` lists the share per material (`zero_by_mat`).
  - `MB.beam` and `MB.cyl` used to build inside-out solids (every face pointed inward), so bars, posts, pipes, tyres and cans baked black. They are wound outward now.
  - The fence is baked as an opaque white sheet (probes in the chain-link holes saw nothing) and gets its material back for export.
- Black level: the sky fill is 1.35 x the old world and cooler at the zenith; every baked value gets an ambient floor (`--amb` x albedo, albedo baked per atlas) and a warm toe (`--floor`, `--toe`), so the deepest shade lands near (36, 29, 23) on screen, the concept art's darkest el steel, instead of crushing to black. Radiance above ~0.1 is not changed, so the sun and shadow pattern (el column stripes, fire-escape shadow) keeps its contrast.
- Art-direction cheats:
  - The el deck's shadow is left out of the deli and left-sidewalk bakes, so the awning and storefront read sunlit as in the art.
  - The right-hand row and the towers cast no baked shadows, so they keep full height without shading the street, the hood or the deli.
  - The train never casts baked shadows, because it moves.
  - A bake-time proxy stands in for the sedan (sedan.glb ships no ground shadow). It shades the street but is not exported. The boxes and crate ship their own shadow decals and fly away at the KO, so they get no baked shadow.
- Material images are cached by folder and file name (`blend.NB.img`). Until this pass the key was the bare file name, and every CC0 set ships `color.jpg` and `ao.jpg`. So all materials got the first set loaded, which depended on build order. In the reviewed builds that was brick_red, so the el steel, stone trim, awning weave and parked-car paint all sampled the brick. Moving the ground-floor brick out of deli_lo changed the order and put the concrete on every brick wall. Each material now gets its own set, as the provenance table says.
- Display convention: texture = Cycles radiance x expo. three.js ACES at exposure 1 does the final tone mapping. `cb.util.aces` and `aces_inv` reproduce three's ACESFilmic so colours can be checked against the art numerically.

## Proposal preview (`preview.html`)

The layout cameras look down the street (combat, sleeper) or toward the el (intro, koFront). The concept art instead looks at the deli corner at about 45 degrees, with a clear golden sky. The preview shows what the set gives under that framing, without touching `lab/` or `src/`:

- `?view=art02` frames the awning lettering and storefront, as in art 02.
- `?view=art04` frames the deli, lamp and el edge from the combat side (80 degree fov).
- `?view=art07` is a low shot over the hood.
- `&skyfog=0` honours `cb_fog=false` on the sky dome.
- `&fog=9,150,%23c9ab96` tries the art director's paler haze (recommended for layout.json, see below).
- `?view=combatB|koE|crane` are the art director's camera candidates (wider combat, low KO front, crane over the el).
- `&build=1` loads street.glb and train.glb from `_build/glb/` (an `--outdir` build) and the other tracks from `/assets/set/`.

## Runtime conventions (custom properties, glTF node extras)

| Object | Props | Notes |
|---|---|---|
| all baked meshes | `cb_unlit: true` | MeshBasicMaterial, map (+ vertex colours where present) |
| `street_fence` | `cb_unlit`, glTF alpha BLEND, `cb_alphaTest: 0.02`, `cb_doubleSide` | chain-link panel, 30 % wire coverage. Blended so its mipmaps fade to a grey haze; the tiny alpha test keeps empty texels out of the depth buffer. Node origin at the panel centre (x 2.95, y 1.2, z -11.5) so three.js sorts it behind the windshield. Alpha-to-coverage and anisotropic filtering in the loader would sharpen it further |
| `street_deli_glass` | `cb_unlit`, glTF alpha BLEND | baked reflection sheen over the storefront |
| `street_glow` | `cb_emissive "#ffffff"`, `cb_emissiveIntensity 1.6`, emissive map | OPEN sign, lit windows (Lambert path, black base) |
| `street_lamp_glow` | `cb_name "lamp_glow"`, `cb_emissive "#ffd29e"`, `cb_emissiveIntensity 2.4` | lamp lens, can be flickered at runtime |
| `street_steam` | `cb_unlit`, `cb_doubleSide`, `cb_name "manhole_steam"`, alpha BLEND | one broad plume: 3 near-parallel 2.0 x 2.9 m cards facing +Z (yaw -20, +4, +18 degrees). Node origin on the manhole (layout.manhole.pos), so scaling / swaying the node pivots at the grate |
| `street_sky` | `cb_unlit`, `cb_sky: true`, `cb_fog: false` | inward-wound vertex-colour dome r = 150 m plus the vista matte (towers at z -118 to -148, the cross-street block at z -102) in the same mesh and draw call; `street_vista.jpg` x vertex colour (white on the vista), painted in display colours and stored ACES-inverted |
| train.glb `train_root` | `cb_name "train_root"` | empty at x = 4.8, rail top y = 7.0. Cars run along -Z from z = 0 (4 cars x 15 m, 0.9 m gaps, 63.6 m in all). Slide `position.z` at `layout.train.speed`. Child `train_body` is `cb_unlit` |

Street lamp: nothing at runtime reads `layout.streetLamp`; the build places the lamp at `cb/spec.py LAMP_POS`, which is (-1.45, 0.15, -3.6) while layout.json still holds the old (-1.45, 0.15, -6.8) (the old spot put the pole between the faces in combat). Once layout.json is updated, layout wins.

No Draco or meshopt compression, and no loose textures: the images are embedded in the GLBs, and loadSet needs no decoders.

## Licences and provenance

- CC0 sources: see `assets-src/textures/PROVENANCE.md`. Every texture is graded, cropped or resampled. None ships as downloaded except where noted.
  - `brick_red` (Poly Haven red_brick): albedo, desaturated (hue/sat) and tinted per building, plus AO and bump in the bakes. Used as a 2 px-per-brick cell base in the bay atlas.
  - `awning_canvas` (Poly Haven book_pattern): weave luminance only, as bump and value modulation.
  - `asphalt_cracked` (Poly Haven asphalt_02): desaturated, warm tint, AO folded in, tileable stains → `street_asphalt.jpg`.
  - `curb_concrete` (Poly Haven gravel_concrete_03): crops for the sidewalk flags and curb strips, with joints, chips, cracks and gum spots added → `street_walk.jpg`. Also the base of the sills and lintels.
  - `el_steel` (Poly Haven metal_plate_02): plate seams under the painted, rusted steel shader.
  - `car_paint_rust` (ambientCG Metal025): parked car paint.
  - `chainlink_fence` (ambientCG Fence003): no longer used; `fence.png` is now drawn procedurally (`fence_tex`).
- Fonts: Inter (SIL Open Font License 1.1), read from Blender's bundled `Inter.woff2`. Block lettering (awning, throw-ups) comes from the original alphabet in `tex/letters.py`.
- All posters, shop signs, tags, throw-ups, stencils, the menu board, the OPEN sign and the train livery are original. They contain no real brands, logos, transit marks or car badges.
