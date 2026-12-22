# Cats track: procedural faceted tomcats

Everything here is generated from code: SDF anatomy driven by `assets-src/cat_contract.json`, then decimation into
facets, a chart UV atlas, Cycles bakes and coats painted with numpy. There are no sculpt files, no downloaded or CC0
textures, and no concept-art pixels. The concept art (`art/*.png`) was used only as a visual reference for side-by-side
review.

## Hero profile (every cat)

Playtest feedback: the cats "look like cardboard boxes". Two things made the slabs: the anatomy was carved from
faceted primitives (`Gem`, six-sided `TaperPrism` limbs, flank `Chisel`s), and the 6.8k-triangle mesh was then grouped
into designed planes of up to 73 cm² that each shaded as one flat normal, so neighbouring planes jumped in value. A
first hero pass (24k triangles in tiny planarized planes, facet blend 0.55) went too far the other way and read as
smooth vinyl. Every cat is now built with `--profile hero` (the default), `cat_base.glb` included:

- **Rounded volumes.** `sdf.ROUND` (read when a primitive is constructed) mixes each faceted primitive with its smooth
  counterpart: a `Gem` with its ellipsoid, a `TaperPrism` with a round cone of the same cross-section area, and a
  `Chisel` cut moves out. Body 0.85 (`--round`), head 0.45 (`--round_head`), Cash's head 0.32 (`--round_head_cash`,
  crisper cheek planes). `--tail_fluff 0.8`: the tail keeps its girth to the tip.
- **Irregular facets.** The smoothed level set is collapse-decimated without the X mirror to 12,000 body triangles for
  Mango and Cash (`--hero_tris 12000`) and 9,000 for `cat_base.glb` (`--base_tris 9000`), with
  `build.hero_detail_weights` (`--hero_detail 0.15`): the face, ears and the whole mouth slot densest (0.92), the toes
  0.55, the body the coarsest. Every triangle is its own facet; there is no planarize step. Mango: median edge 5.8 mm
  (p90 19.6 mm), median facet 0.13 cm² (p90 1.37 cm², largest 5.9 cm²), dihedral angle between neighbours median 6.5°
  (p90 22.6°); Cash's medians within 2% of those (largest facet 6.7 cm²); `cat_base` median edge 7.2 mm. The
  asymmetric collapse leaves 0 non-manifold and 0 open edges on all three bodies (the symmetric collapse left 3-4
  midline fins; the one on Mango's brisket showed as a dark triangle).
- **Smooth normals plus the facet.** The body ships smooth-by-angle normals (`planes.set_smooth_normals`, edges over
  62° stay sharp: 338 on Mango) and smooth morph normals. The runtime mixes the true facet normal of the deformed
  triangle back in (`src/render/cat/facets.ts`, the primitive extra `cbFacet`, 0.8 by `--facet`; the lab's `&facet=`
  overrides it), so the volumes shade in soft gradients and every facet keeps a crisp edge. The patch is skipped under
  `flatShading`, shares one program per material type (`customProgramCacheKey 'cbFacet'`), and a cloned material is
  patched on its own (a `WeakMap` of the uniforms per material), so the spectators' cloned coats get it too.
  `prepModel` in `cast.ts` and the lab call `applyFacetShadingTo(root)`.
- **Hero head** (`anatomy.head_node(..., hero=True)`): a round forehead and a face mass that brings the face forward to
  the eyeballs (the eyes sit in almond sockets under the brow instead of bulging from rings with an eye-bag crease),
  one soft brow shelf per eye instead of the four-sided brow bars (no sausage rolls, no frown furrow, no forehead
  chisel), a broad low nose bridge that starts below the brow line (no knob between the brows) and a nose leather set
  back on it. Cash (`wedge`): narrower jowls whose side planes turn back toward the ears, lower and heavier lower
  jowls, a narrower cheekbone block.
- **Fur volume** (thin triangular `_tuft` plates blended into the surface): two broad cheek ruffs per side behind the
  jaw hinge (the jaw never pulls on them), a pointed brush at the tail tip with a tuft either side, and on Mango and
  Cash only (`hackles`) a crest of nine fight tufts along the spine from the withers to mid-back. Their ears also get
  painted hair tufts (`ear_tuft`).
- **Mouth.** `parts.mouth(hidden_rest=True)`: the closed mouth shows no tooth row (the incisors sit inside the lip
  walls, the fangs shorter and further back). Each fang's tip vertex is partly skinned to the other jaw (upper tips
  20% to `jaw`, lower tips 14% to `head`), so the fangs grow with the gape: about 1 cm upper and 6 mm lower at 35°.
  The coat paints the gape walls gum pink (`mouth_corner`) and keeps little AO on them, the teeth, gums and tongue
  (`mouth_ao 0.75`), so the open mouth reads pink and lit (art 03) instead of a black box. The slot's end walls, which
  the open jaw stretches into panels at the corners of the gape, get pink along both lips and a maroon fold between
  (`mouth_deep`), and no palate ridges (the lip colour used to cover them, and then the ridges striped them).
- **Weights.** `rig.brisket_weights`: the scapula, upper-arm and forearm weights fade out toward the midline of the
  chest front (full at 3 cm from the midline, none within 8 mm), so the two raised forelegs of the finisher wind-up
  pull less on the middle of the chest.
- **Coats** (`paint.HERO_COATS`, and `paint.HERO_DEFAULT` for the sleeper and spectator coats): a soft painted key
  light along the smooth normals (`plane_light`, +7% / −3.5%) but no plane-mean AO (the shading draws the facets now),
  a ±3% per-facet value step and a small temperature jitter, dry brush, hair strokes along the fur flow (`hair`) and a
  paper grain, little AO round the eyes (`eye_ao`, no eye bags) and under the jaw (`throat_ao`, no grey-brown throat
  patch). Mango is a deeper, less pale ginger (`#b77a48` base,
  `#9e6336` back, `#7f4621` stripes, `#dcbf98` cream); Cash a cool charcoal (`#27282b`, back `#1d1e21`) with a cool
  sheen (`#5b5e66`) instead of the warm brown-black. Hero coats are 2048² (`--hero_res`, painted at 1×), the
  `cat_base` coats 1024² (`--base_res`, painted at 2× and filtered down by `--base_ss 2`).
- **Own UVs.** `mango.glb` and `cash.glb` each have their own mesh and UVs; the sleeper and spectator coats share
  `cat_base.glb`'s. `--base_profile classic` (or `--profile classic` for everything) restores the designed-plane meshes,
  and `--hero_mesh planes` the earlier planarized hero mesh.
- **Head proxies.** `python assets-src/cats/head_proxy.py --write` regenerates `HEAD_PROXY` in
  `src/render/cat/headProxy.ts` from the shipped GLBs (`--check` compares); `tests/acting.test.ts` reads them.
- **Shape iteration.** `hero_preview.py` renders the hero SDF, decimated and flat-shaded (every facet at full
  strength), in about a minute without UVs, bakes or paint (`--head` for the head block only).

| File | Bytes | Body triangles | All triangles | Draw calls | Coat |
|---|---|---|---|---|---|
| `mango.glb` | 1,237,792 | 12,000 | 14,508 | 7 (unchanged) | 2048², `coat_mango.jpg` 525,238 |
| `cash.glb` | 1,128,456 | 12,000 | 14,508 | 7 (unchanged) | 2048², `coat_cash.jpg` 415,594 |
| `cat_base.glb` | 803,516 | 9,000 | 11,508 | 7 (unchanged) | 1024² sleeper and spectator coats |

Before this profile: 1,783,244 / 1,697,580 bytes and 23,966 / 23,964 body triangles for the first hero pass, and
`cat_base.glb` 820,316 bytes with 6,754 classic body triangles and 512² coats.

## Outputs (`public/assets/cats/`)

| File | Bytes | Contents |
|---|---|---|
| `mango.glb` | 1,237,792 | Orange mackerel tabby. Its own mesh and UVs, embedded 2048² coat, yellow-green iris (`#c8d43a`), `chain_guide` loop, fight hackles |
| `cash.glb` | 1,128,456 | Black tuxedo with a two-bite notch in the LEFT ear, heavier jowls and a wedge face. Its own mesh and UVs, embedded 2048² coat, yellow iris (`#f2c21a`), fight hackles |
| `cat_base.glb` | 803,516 | Shared mesh and rig for the sleeper and spectators (no hackles). Embedded 1024² sleeper coat |
| `coat_mango.jpg`, `coat_cash.jpg` | 525,238 / 415,594 | 2048² colour atlases (the same images are embedded in the hero GLBs) |
| `coat_sleeper/brownTabby/black/calico/grey.jpg` | 224,442 / 221,761 / 109,399 / 230,304 / 168,533 | 1024² atlases on `cat_base.glb`'s UV layout |
| `coats.json` | 1,596 | Manifest: `texture`, `size`, `iris` hex and `glb` per coat, plus `bounce` (see Materials) |

All cat files total 5.07 MB. Mango and Cash hold 14,508 triangles each: body 12,000, eyes 2 × 440, lids
2 × 456, mouth 524, whiskers 192. The base mesh holds 11,508 (body 9,000). That is 7 draw calls per cat plus a
hidden LINES guide on Mango, and 4 shadow-pass draws (body, lids, mouth).

## Rebuild

Run from the repo root, with the portable Blender outside the repo:

```sh
BL=../.cat-beef-tools/blender/blender-5.2.6-windows-x64/blender.exe
# full build (about 13-14 min for all three on a Ryzen AI 9 365: 2-3 min a hero, 7-8 min for base with its five
# coats). Writes the GLBs, coats, coats.json and _build/report.json. CATBEEF_CATS_OUT=<dir> writes to a scratch folder
"$BL" -b --factory-startup --python-exit-code 1 -P assets-src/cats/build.py -- --only base,mango,cash --dump_maps
#   hero options: --profile hero|classic (every cat), --base_profile hero|classic (cat_base only),
#            --hero_tris 12000, --hero_res 2048, --hero_ss 1 (mango, cash), --base_tris 9000, --base_res 1024,
#            --base_ss 2 (cat_base), --hero_detail 0.15, --hero_mesh facets|planes, --round 0.85, --round_head 0.45,
#            --round_head_cash 0.32, --tail_fluff 0.8, --facet 0.8 (cbFacet);
#   classic: --tris 6800 (decimation target), --res 1024 (atlas size), --ss 2 (bake and paint supersampling),
#            --detail_factor 0.08 (head/face density bias); both: --voxel 1.5 (mm), --ao_spp 128,
#            --dump_maps (also cache the bakes in _build/cache/ for repaint.py)
# after any geometry change: regenerate the head proxies (tests/acting.test.ts reads them)
python assets-src/cats/head_proxy.py --write
# paint iteration without Blender (numpy + Pillow, 40-120 s a coat with --fast): repaints from the cached bakes and
# writes coat JPGs plus copies of the GLBs with the new coat embedded to _build/repaint/ (cat lab: &src=<that folder>)
python assets-src/cats/repaint.py mango --glb --fast
# hero shape iteration (no UVs, bakes or paint): flat-shaded facets in _build/preview/, about a minute
"$BL" -b --factory-startup --python-exit-code 1 -P assets-src/cats/hero_preview.py -- base --head
# classic shape + plane iteration: Workbench sheets of the designed planes, and SDF -> high / decimated sheets
"$BL" -b --factory-startup --python-exit-code 1 -P assets-src/cats/plane_preview.py -- base 1.5 6800
"$BL" -b --factory-startup --python-exit-code 1 -P assets-src/cats/shape_preview.py -- base 1.5 6800
```

The build is deterministic: two consecutive runs give byte-identical geometry, weights and morphs (and the same coats
for the same painter). Working files, logs, previews and experiment scripts live in `assets-src/cats/_build/`, which
is gitignored. The scripts set `sys.dont_write_bytecode` so that no `__pycache__` appears in the source tree.

## Lab and review

`npm run dev`, then open `http://localhost:5173/lab/cat.html?view=<name>`. It uses the shared stage
(`src/render/stage.ts`), ACES tone mapping, the warm env map and the runtime `CatRig`, and it prepares the meshes
exactly like the runtime: `rebindNeutralWeights` and `limitLimbWeights` imported from `src/render/cat/cast.ts`, the same
`castShadow` / `receiveShadow` / env-map rules, the facet blend and the same coat swap (`.map` on `body*` and `lid*`).

| View | What it shows |
|---|---|
| `combat` | Mango and Cash at the `layout.json` fighter marks with the combat camera. The set loads if present |
| `hero` | Low three-quarter close-ups at the fighter marks with the set visible (Mango snarl and gape, Cash smug tilt) |
| `turntable` | Front, three-quarter, profile and back |
| `face` | Head close-ups |
| `expressions` | Neutral; mouth 35° + snarl; blink (lids 58°); angry lids + brow; cheek puff; smug |
| `coats` | All seven coats, plus Cash from the rear three-quarter |
| `concept` | The concept-art poses as rig stress tests: 01 wide stance, 02 arched back, 04 flattened duck, 05 rear-up punch, 06 spread-eagle tumble, 08 sit with a raised paw (framed on the posed vertices) |
| `poses`, `stress` | Jaw 35°, head roll 24°, ears back, lids closed + tilt, paw lifted, all morphs |
| `checks` | Deformation close-ups: jaw profile, jaw + snarl, lids profile, lids + brow_angry, ears back, paw lifted |

Parameters (defaults match the game):

| Parameter | Effect |
|---|---|
| `&cat=mango\|cash\|base` | Which cat |
| `&set=0` | No street set |
| `&capture=1` | Hide the UI |
| `&pr=<n>` | Pixel ratio override |
| `&recv=1` | Cats receive shadows (the planned runtime change) |
| `&fill=warm` | Hemisphere sky `#b39a84`, ground `#5a4030` (the art director's proposed warmer fill; the stage owner's call) |
| `&bounce=1` | `cat_base` coats get emissive = coat texture × `coats.json` `bounce` (the proposed `applyCoat` change) |
| `&mat=normal\|albedo` | Debug shading of body, lids and mouth: shading normals, or the unlit coat |
| `&src=<dir>` | Load the GLBs and coats from another served folder (for example a scratch build or `_build/repaint/`) |
| `&facet=<0..1>` | Override the bodies' runtime facet blend (`cbFacet`, shipped 0.8) |

The page exposes `window.__lab = { ready, view(name), info() }`. `info()` reports draw calls, triangles, textures,
`receiveShadow`, the vertices the runtime weight patches changed per mesh (`weightPatches`, 0 everywhere), and for each
cat its bytes, meshes (triangles, vertices, morphs, morph normals, normals, `limbWeightsLimited`, material,
double-sidedness), bones, missing bones, morphs and chain-guide bounds. Capture with:

```sh
node tools/capture.mjs --url "http://localhost:5173/lab/cat.html?view=hero&capture=1" --out captures/cats/hero.png --w 390 --h 844 --dpr 2
```

## Pipeline

1. **Anatomy** (`catlib/anatomy.py`, `catlib/sdf.py`). Carved SDF primitives placed from the contract joints and
   evaluated on a 1.5 mm grid. Besides smooth-union ellipsoids and round cones there are faceted ones: `Gem` (faceted
   ellipsoid), `TaperPrism` (n-sided tapered limb or tail segment), `Chisel` (a cutting plane) and `Polytope`; the hero
   profile rounds them (see above).
   - Body: rib barrel, brisket, abdomen pouch, croup, flank chisel; six-sided upper and lower legs; a six-sided tail
     tapering from 26 mm to 8 mm radius; paws 1.25× with a wrist bulge and four toe lumps; a throat fill under the jaw.
     Hero: the tufted tail tip, and the hackle crest on the fighters.
   - Head (classic): a faceted `Gem` cranium, a V brow, cheek, muzzle and chin planes, rounded-box whisker pads, a
     rounded inverted-triangle nose, almond eye windows with a lower-lid shelf that rises at the outer corner, thick ear
     rims with a deep hollow, and a mouth slot through the jaw hinge. Cash: head volume 1.10, wider jowls, a two-bite
     notch in the left ear. The hero head replaces the brow bars, the forehead chisel and the bridge (see above) and
     adds the cheek ruffs.
2. **Surface** (`catlib/mesher.py`). The OpenVDB level set becomes quads, is smoothed and triangulated, then decimated
   by COLLAPSE with an inverted detail vertex group so the head, face and ears keep their density. Hero: without X
   symmetry and with `build.hero_detail_weights`; `mesher.facet_stats` and `mesher.non_manifold_edges` go to the
   report. Classic: with X symmetry, then `remove_mirror_fins()` deletes the reversed duplicate triangle pairs that the
   symmetric collapse leaves on the mirror plane. The bodies have 0 open edges.
3. **Designed planes** (classic and `--hero_mesh planes` only; `catlib/planes.py`, `catlib/facets.py`).
   Mirror-symmetric greedy seeds, then variational shape approximation (VSA) so each region is a compact plane, a
   merge of near-coplanar neighbours, and a least-squares flatten that moves the vertices onto their planes (so plane
   borders become straight intersection lines). Every face corner then gets its region's plane normal as a custom
   split normal, so each plane shades as one flat facet. The classic base mesh had 1,404 planes (head 666, body 766),
   mean in-plane normal deviation 3.2°, the largest planes 62–73 cm²; Cash 1,344.

   | Zone | Seed angle | Seed area cap | Merge below | Max vertex move |
   |---|---|---|---|---|
   | Body | 28° | 80 cm² | 11°, 110 cm² | 8 mm |
   | Head | 16° | 6 cm² | 8°, 8 cm² | 1.6 mm |
   | Face | 10° | 2 cm² | 6°, 2.5 cm² | 1.6 mm |
   | Paws | 18° | 4 cm² | 9°, 5 cm² | 2.2 mm |

   The region labels stay on the face attribute `region` (Blender only) for the exporter post-process.
4. **Parts** (`catlib/parts.py`).
   - Eyeballs: UV spheres with azimuthal UVs.
   - Lid shells: spherical caps of radius eye + 0.5 mm, 10 rings, pre-tilted 17° so the outer corner sits higher, with
     the edge 4° above the eye centre (narrowed eyes at rest). Each lid is one azimuthal UV island.
   - Mouth interior: dark throat, gums, ridged palate, grooved pink tongue, 4 fangs, incisor rows (hero: hidden at rest,
     fang tips partly skinned to the other jaw).
   - Whiskers: 4 tapered crossed ribbons per side, no UVs.
   - Mango's chain guide loop.
5. **UV atlas** (`catlib/atlas.py`, `build.unwrap_atlas`). Charts are grown over the surface, seams are marked on the
   chart borders and each chart is unwrapped angle-based, then the density is normalised per chart (head 1.8×) and
   everything is packed with free rotation. The mouth's small islands (red gums, white teeth, pink tongue) are packed a
   second time inflated, then shrunk back, so each keeps a moat of about 6 px per 1024: otherwise mipmaps and JPEG
   chroma subsampling bled their colours into the neighbouring fur charts as red or white slivers. Mango: 98
   charts (34 on the head), coverage 0.48, 9.6 px/cm on the body and 12.9 px/cm on the head
   per 1024 px of atlas (twice that in the 2048² coat); Cash 0.47; `cat_base` 90 charts, coverage
   0.50. 0 faces flipped after packing.
6. **Bakes** (`catlib/bake.py`). Cycles EMIT bakes of position, normal, face centroid, plane centroid and part ids,
   then AO (128 spp, 5.5 cm), at the atlas size for the heroes and 2× for `cat_base` (and the classic profile). Cycles
   applies its bake margin object by object, so a part baked after the body spilled its margin over body texels within
   reach of its island (on Cash a lid-rim triangle on the white blaze). The bakes now run with margin 0 and
   `bake.extend_margin` fills one shared gutter of 12 px per 1024 afterwards, copying each gutter texel from a single
   covered neighbour so position, normal, ids and AO stay consistent.
7. **Paint** (`catlib/paint.py`, driven by `catlib/coatpaint.py`). Every texel is painted from its 3D position (at 2×
   and box-filtered down for `cat_base` and the classic profile), so masks have clean edges:
   - countershading (darker back, cream belly, bib, muzzle and paws);
   - coat patterns: mackerel tabby bands (half the old diagonal sweep), ringed tail, barred legs; tuxedo blaze up the
     nose, a 4.4 cm belly strip with black inner legs, white boots; split-face calico patches; solid coats with a
     sheen;
   - tabby heads: the sleeper and spectator tabbies keep a thin forehead "M" of four strokes without a centre line
     and banded cheek bars. Mango (`face="bold"`) has the concept's markings (art/03, 05, 08), measured in the
     forehead plane and in the cheek's side projection so they keep their width across the planes: five forehead
     bands 5.6–6.8 mm wide fanning up from the brow over the crown, two cheek bars a side (5.6 and 6.2 mm), a crisp
     cream muzzle and chin that run up beside the nose to the inner eye corners, and a dark lid line all round the
     eye (about 2.2 mm above, 1.4 mm below);
   - Mango's body stripes come from the texel position alone (no face-centroid snap) and cross-fade over 12 mm
     between torso, legs and tail (`seamless=True`), so they run on across UV seams and bone borders;
   - pink paw pads (four toe beans and a palm pad);
   - dry-brush streaks along a fur-flow field, mottling, warm/cool drift; hero coats add hair strokes, a paper grain
     and painted ear tufts;
   - painted key light: surfaces facing a soft top-front key lifted, surfaces facing away dropped (classic: per plane,
     +9% / −4%, Mango +6% / −3%; hero: along the smooth normal, +7% / −3.5%), and a value and temperature jitter
     (classic: per plane in a few steps; hero: ±3% per facet);
   - nose leather, lip line, eye rims on the upper margin and the corners only (all round on Mango), inner ears,
     mouth interior (hero: pink gape walls, a maroon fold on the end walls);
   - lids painted with the fur around the eye (sampled 1.3× out from the eye centre); only the last 1.5 mm is dark
     (about 2.4 mm on Mango);
   - warm-tinted AO (classic: 0.72 on the body and 0.45 on white or cream fur and the throat, partly the mean AO of
     the texel's plane; hero: per texel, reduced round the eyes, under the jaw and in the mouth);
   - the iris is a greyscale 256² texture (slit pupil, limbal ring, streaks) tinted by the eye material.

   The optional per-coat keys are listed above `COATS` and `HERO_COATS`.
8. **Rig** (`catlib/rig.py`). The contract armature `rig` (46 bones, identity rest). Weights are geometric, with region
   labels from the SDF nodes, and the runtime's limb falloff (`LIMB_RULES`, the same numbers as `limitLimbWeights` in
   `cast.ts`) is baked in before the top-4 normalisation, then `brisket_weights` (hero). There are 8 shape keys.
9. **Export** (`catlib/export.py`). Blender glTF export with normals (`export_morph_normal=False`), followed by a JSON
   post-process that:
   - reorders bone nodes so three.js keeps their exact names;
   - writes the morph normals: per plane on classic bodies (the area-weighted normal of each moved plane, as a sparse
     NORMAL target), per vertex fan on hero bodies;
   - sets material factors, emissive and sidedness, and the primitive extras (`cbFacet` on hero bodies);
   - adds asset extras (`cb_profile` hero or classic).

## Runtime conventions

- **Armature `rig`.** The 46 contract bones have exact names and the contract hierarchy and rest positions. All bones
  are identity-rest. Rotations follow `src/render/cat/rig.ts` in the model frame (+X = the cat's left, +Y up,
  +Z forward):
  - `jaw` rx+ opens. 35° is a full gape and the jaw does not cut the upper lip.
  - `lid_L` / `lid_R` rx 58° closes the lid fully. Rest is already narrowed. rz on the lids is the angry tilt.
  - `ear_*` rx− lays the ear back.
  - `tail_*` rx+ bends the (upright) tail toward the head; the S-curve of the concept art is a pose, see
    `CONCEPT` in `lab/cat.ts`.
  - `socket_chain` is on the neck.
- **Meshes.** `body`, `eye_L`, `eye_R`, `lid_L`, `lid_R`, `mouth`, `whiskers`, plus `chain_guide` on Mango. In
  three.js the eye and lid meshes load as `eye_L_1`, `eye_R_1`, `lid_L_1` and `lid_R_1`, because GLTFLoader names
  the bones of the same name first. Use `userData.name` or `userData.cb_part` for the exact name. Bones keep exact
  names.
- **Normals.** Every mesh except the LINES guide ships NORMAL. All three bodies are hero bodies: smooth normals split
  at sharp edges, smooth morph normal deltas, and the primitive extra `cbFacet` that turns on the runtime facet blend.
  A classic build (`--profile classic`) ships per-plane normals and matching sparse morph NORMAL deltas instead and no
  `cbFacet`. Eyes are smooth. Do not call `computeVertexNormals()` on the body.
- **Extras.**
  - Each mesh node has `cb_part`.
  - Eyes have `cb_smooth: true`; whiskers `cb_doubleSide: true`; the chain guide `cb_guide: true`.
  - The body primitive has `limbWeightsLimited: true`, which GLTFLoader copies to `geometry.userData`, so the runtime
    `limitLimbWeights` leaves the baked weights alone (0 vertices changed), and on hero bodies `cbFacet`.
  - The rig node and `asset.extras` carry `cb_cat`, `cb_coat` and `generator`; `asset.extras.cb_profile` is `hero` or
    `classic` (`repaint.py` reads it).
- **Materials.**
  - `fur` (body, single-sided): coat atlas, roughness 0.86. On `mango.glb` and `cash.glb` also emissive = coat
    texture × `bounce` (0.085, 0.063, 0.042), a warm bounce that lifts the shadow sides in proportion to the fur colour.
  - `fur_parts` (lids and mouth, double-sided): the same atlas and factors.
  - `eye` (single-sided): iris texture × tint, emissive = iris texture × 0.28 tint, roughness 0.22.
  - `whisker`: untextured, double-sided. `prepModel` in `cast.ts` (and the cat lab) adds emissive = colour ×
    `WHISKER_GLOW` (0.45): swept back along the cheek in the growl, a whisker otherwise shows its unlit side and
    reads as a dark streak from the eye.
- **Morph targets.** On `body` only, in this order: `cheek_puff_L`, `cheek_puff_R`, `snarl`, `mouth_wu`, `smug`,
  `brow_angry`, `brow_up`, `nose_wrinkle`.
- **Chain guide.** A LINES loop of 24 points, parented to bone `neck`. At rest it spans y 0.217–0.332 and z
  0.119–0.203, ±0.067 in x. It is meant to be hidden and sampled.
- **Coats.** The sleeper, brown tabby, black, calico and grey coats map onto `cat_base.glb` only (`coats.json` `glb`).
  `coat_mango.jpg` maps only onto `mango.glb` and `coat_cash.jpg` only onto `cash.glb`: each has its own mesh and UVs,
  so no other coat may go on them. Load coats with `flipY = false` and sRGB colour space.

## Notes for the integrator

1. **Receive shadows.** The bodies have real normals, so `prepModel` can set `receiveShadow = true` on `body*`,
   `lid*` and `mouth`. Checked with `&recv=1`: the head shades the chest, no acne at the current bias.
2. **Warm bounce on spectators.** `applyCoat` swaps only `.map`, so `cat_base.glb` ships without the bounce (an
   emissive map would keep the sleeper coat). To match the heroes, set `emissiveMap = tex` and `emissive` from
   `coats.json` `bounce` on the cloned `body*` / `lid*` materials. `&bounce=1` shows the result.
3. **Warmer fill.** The art director's hemisphere test (sky `#b39a84`, ground `#5a4030`) changes the whole set, so it is
   the stage owner's decision. `&fill=warm` previews it on the cats.
4. **Eye tint.** `applyCoat` does not re-tint the eyes, so every spectator keeps the sleeper's iris. Set the cloned
   `eye` material's `color` from `coats.json` `iris` and its `emissive` to iris × 0.28; `lab/cat.ts makeCat` does
   this.
5. `applyCoat` clones the material only for `body*` and `lid*`. `mouth` keeps the embedded sleeper map, which is
   harmless because the mouth colours do not depend on the coat.
6. **Blink with tilt.** Fade the lid tilt out as the lid closes, for example `lidTilt * (1 - 0.8 * lid * lid)`: at full
   close a tilt leaves part of the eyeball uncovered at the outer corner (the corner lies near the closing axis).
7. **Limb falloff.** `LIMB_RULES` in `catlib/rig.py` copies the rules of `limitLimbWeights` in `cast.ts`. If those
   change, change both, or drop the `limbWeightsLimited` flag.
8. **Concept poses.** The `CONCEPT` list in `lab/cat.ts` holds the six concept-art poses in `rig.ts` conventions, ready
   to copy into clips.
9. Spectators and the sleeper all come from `cat_base.glb` and cost 7 draw calls each, plus 4 in the shadow pass
   (whiskers and eyes do not cast). For far spectators, also disable `castShadow` on the lids and mouth, or hide the
   whiskers.
10. **Facet blend.** Keep `applyFacetShadingTo(root)` in `prepModel` (after any material clone or coat swap is fine:
    clones are patched on their own). Without it the cats render smooth.
11. The `catbeef-blender` skill still says the cat bodies ship without NORMAL and does not mention the head proxies;
    both are out of date (see Normals and Head proxies).

## Contract deviations

None to the bone names, hierarchy, rest positions, morph names or mesh names. Measured at rest on the shipped bodies
against the `proportions` guidance (nose to rump: the nose tip to the rearmost midline point 0.12–0.22 m up;
withers: the midline skin line over the upper-arm joints; head width: across the head in front of the neck, cheek
ruffs included):

| Measure | Contract | Mango / base | Cash |
|---|---|---|---|
| Ear tip height | 0.42 | 0.426 | 0.426 |
| Nose to rump | 0.575 | 0.570 | 0.572 |
| Withers skin line (midline) | 0.285 shoulder height | 0.337 | 0.340 |
| Head width including jowls | 0.13 | 0.167 | 0.171 |

The withers sit higher because the thick neck and scruff blend over the shoulders. The heads are wider on purpose: the
art calls for big jowly cheeks and ruffs, and Cash is the heavier cat.

## Known gaps vs the concept art

- **Facet scale.** The concept's planes are fewer and bigger on the body (art 08 and 12: hand-cut planes with soft
  light inside each); the shipped facets are irregular decimation triangles (median about 0.13 cm²), so the body reads
  as a faceted low-poly sculpt rather than designed planes, and at the game lens the facets are texture-scale.
- **Coat value.** Mango is deeper than before but still lighter and more saturated than the art in game: median fur
  value about 0.59 at the fight lens against about 0.46–0.50 on art 02 and 03 (the stage's cool fill and tone mapping
  account for part of it).
- **Cash's wedge.** Narrower jowls and angled cheek planes, but the face is still rounder and wider than art 08's
  wedge.
- **Brisket in the finisher wind-up.** With both forelegs raised (about 6.9–7.2 s of the attract round) a horizontal
  crease with pleated facets still shows between the forelegs; `rig.brisket_weights` made it smaller, not gone. It is
  linear-blend skinning of the chest under two raised forearms; a corrective shape or a pose change would fix it.
- **Gape in profile.** In the growl (about 1.9 s of the attract round, seen from the side) the near end wall of the
  mouth slot, stretched by the open jaw, fills the side of the gape as a flat maroon panel with vertical shading bands.
  Art 03 shows the cheek and lip line there. Paint can only darken it (both faces of the wall share texels); a
  commissure fold in the mouth mesh, lip skin from the upper fang back to the corner, would fix it.
- **Fur volume.** No chest ruff (the chain sits there), the hackles are static geometry (raised in every state, no
  morph) and read as a saw-tooth crest on Cash in profile, the tail brush is small next to art 02's bushy tail, and the
  long-haired grey coat stays short-haired.
- The rest stance is upright and level; the low, wide, menacing stances come from runtime poses (see the `concept`
  view).
- Under the stage's current cool fill, planes facing down or away from the key still read grey-brown on the heroes
  and dark on the spectators; notes 2 and 3 above fix most of it.
- Not measured on a phone: the frame times in the track report are from a desktop iGPU.
- The gold chain itself, poses, acting and VFX belong to the runtime.
