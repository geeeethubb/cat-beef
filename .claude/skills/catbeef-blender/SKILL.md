---
name: catbeef-blender
description: Build or change Cat Beef 3D assets (the faceted cats, the Marlin Deli street, the sedan, boxes and props) with the project's headless Blender pipeline, keep them inside the runtime contract (layout.json, rig contract, cb_* properties, budgets) and verify them in the real renderer before review.
---
Use this before touching anything under `assets-src/` or `public/assets/`. For general Blender technique use the
`blender-*` skills; this one is the project's contract. A build that exports is not a reviewed asset: always look at
it in the real renderer (see the `catbeef-review` skill) and compare with `art/*.png`.

## Toolchain
- Blender 5.2 portable, outside the repo: `../.cat-beef-tools/blender/blender-5.2.6-windows-x64/blender.exe`
  (relative to the repo root; never commit it, never write a machine-specific absolute path into a tracked file).
- Headless form: `"$BL" -b --factory-startup --python-exit-code 1 -P <script.py> -- <args>`.
- Texture generation that does not need Blender runs on system Python 3 with Pillow and numpy.
- Every build writes its working files, logs, previews, raw bakes and optional `.blend` to `assets-src/<track>/_build/`
  (git-ignored). `.blend*`, `__pycache__/` and `captures/` are ignored too. Scripts should set
  `sys.dont_write_bytecode = True`.

## Tracks and rebuild commands (each README has the full option list)
| Track | Script | Writes | Rebuild time |
|---|---|---|---|
| cats | `assets-src/cats/build.py -- --only base,mango,cash [--dump_maps]` | `public/assets/cats/{mango,cash,cat_base}.glb`, coats, `coats.json` | about 13 min for all three, deterministic; `--dump_maps` caches the bakes so `python assets-src/cats/repaint.py mango cash [--glb]` repaints coats in about 1.5 min each |
| street | `python assets-src/street/tex/make_textures.py`, then `assets-src/street/build.py -- [--quick]` | `public/assets/set/{street,train}.glb` | full bake about 14 min, `--quick` about 30 s |
| props | `assets-src/props/{sedan,boxes,props}.py` | `public/assets/set/{sedan,boxes,props}.glb` | see the script headers |

## The contract the runtime depends on
- **World placement** comes from `src/render/layout.json` (metres, glTF +Y up; Blender (x, y, z) = glTF (x, -z, y)).
  The combat camera looks -Z; the sedan's front faces +Z; Mango stands at x -0.33 and Cash at x +0.33 on the hood
  (y about 0.985). The hood surface must follow `layout.car.hood` within about 1 cm under the fighter marks.
- **Cat rig**: `assets-src/cat_contract.json` is the single source for bone names, hierarchy and rest positions
  (46 bones, identity rest, the cat faces +Z, its LEFT is +X). `src/render/cat/rig.ts` drives exactly these names.
  The shape keys (`morphTargets.names`: the first eight since they shipped, then `hackles` and `smug_L`, append-only)
  are driven by name (`CatRig.morph`, which ignores a name a GLB lacks). Renaming or re-resting a bone breaks every
  clip: change the contract and the runtime together, never one side. The `jaw` bone sits at the hinge near the ear
  base (V2: [0, 0.313, 0.226]); the mouth slot, the teeth and the lip paint hang off `anatomy.SLOT_HINGE` (the old
  hinge line), so moving the bone changes how the mandible swings, not where the lips are; `rig.jaw_weight` fades the
  jaw weight back to the bone. `tests/cat-assets.test.ts` checks every shipped GLB's bones against the contract rest
  positions, and `src/render/cat/cast.ts` logs a console error for any failed GLB, debug-skeleton stand-in or
  contract gap (check the console after a rebuild: `[cast] <file>: GLB loaded, ...` for each of the three).
- **Form before coat**: `lab/cat.html?view=turntable&cat=<cat>&mat=clay` (flat grey, one key light) and `&mat=sil`
  (black on white) show the shipped GLBs' forms; `&src=/<folder>/` loads another build for a side-by-side.
- **Faceted look is intended** (the concept cats are faceted). The hero profile (every cat) groups the body into
  designed planes (`catlib/planes.design_planes`: big on the torso and limbs, small on the face), flattens them and
  ships one custom normal per plane (soft only between near-coplanar planes and inside `planes.SOFT_ZONES`: the
  armpits, the breastbone and throat, the cheeks, the wrists and the hind ankles; the ears and brow stay crisp); the body
  primitive's extra `cbFacet` (0.2) makes `src/render/cat/facets.ts` blend a little of the deformed triangle's own
  normal back in (one shared shader program). Check the UV atlas for overlaps (`build.uv_overlap`, in the report):
  an overlapping island paints another body part's coat onto it. A small anatomy change can tip a cat's concave
  pack over its limit (`uv.pack_shape` "CONVEX" in REPORT_JSON, `uv_overlap` jumping into the thousands, fewer
  px/cm): V2's shoulder-blade ridge did that to Cash (1,238 texels), so it is off for him (`_hero_foreleg(blade=...)`).
- **Set objects** are tagged with glTF extras that `src/render/set/loadSet.ts` reads:
  `cb_name` (lookup key), `cb_unlit` (baked, MeshBasicMaterial), `cb_fog` (default true), `cb_sky` (sky dome: no depth
  write, drawn first, both faces), `cb_alphaTest`, `cb_doubleSide`, `cb_castShadow`, `cb_receiveShadow`,
  `cb_shadowCatcher` + `cb_shadowOpacity`, `cb_lightmap` + `cb_lightmapIntensity`, `cb_emissive` + `cb_emissiveIntensity`.
- **Names the game looks up** (renaming one silently disables its behaviour): `car_body` (suspension bounce; its
  rest offset is kept in `userData.cbRestY`), `hood_surface`, `headlight_L` / `headlight_R` (car-alarm flash),
  `train_root` (slides along Z), `box_1`..`box_8` (KO crash physics) and, on Mango, `chain_guide` (the gold chain's
  rest loop; its length is the chain's length, so a chest change that shortens it lets the chain ride up into the fur:
  check the finisher wind-up close-up). The builds also tag `hood_shadow`, `lamp_glow` and `manhole_steam`; nothing
  reads them yet.

## Budgets (measure, then report the numbers)
- Set: at most about 45 draw calls and 90k triangles per camera shot with both cats. Cats: each fighter at most
  30,000 triangles and 8 draw calls (7 now, about 14k triangles), `cat_base.glb` at most 12,000 triangles, every cat
  file at most 8 MB, cat textures at most about 40 MB of GPU memory with mipmaps (`tests/cat-assets.test.ts`).
- Files: under 10 MB each (the checkpoint guard refuses larger). Textures 1024 px or less, except the two hero coats
  (1536², embedded in `mango.glb` / `cash.glb`) and the sleeper's `coat_sleeper.jpg` (1024²). Baked lighting
  preferred over real-time shadows.
- Measure in the real renderer: `lab/set.html?shot=<combat|intro|overShoulder|koFront|sleeper>` and
  `lab/cat.html?view=<combat|hero|turntable|face|expressions|coats|poses|stress|checks>`; both expose
  `window.__lab.info()` with draw calls and triangles.

## Rights and provenance (the repository is public)
- Original geometry, lettering, posters and graffiti only. No real brands, logos or car badges (invent an emblem).
- Downloaded inputs must be CC0 or equivalent with the licence checked on the asset page; record source, author, URL,
  licence and any edit in a PROVENANCE file next to them (see `assets-src/textures/PROVENANCE.md`).
- Fonts used to bake lettering must allow it (OFL is fine) and be named in the track README.
- Never commit `.blend` masters, raw bakes or renders; keep large editable masters in separate storage.

## Verify before handing an asset to review
1. The glTF validator reports 0 errors (the tracks run it; keep it that way).
2. Load it in the lab pages above at 390x844 and in the game (`/?capture=1&plan=attract&seed=7`, see `catbeef-review`).
3. Compare each shot with the matching concept image side by side; look at contact with the hood, scale against the
   cats, silhouette, palette and whether faces stay readable.
4. Run `node --test` (the runtime tests must still pass) and report sizes, triangles and draw calls.
