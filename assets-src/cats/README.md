# Cats track: procedural faceted tomcats

Everything here is generated from code: SDF anatomy driven by `assets-src/cat_contract.json`, then decimation, designed
planes, a chart UV atlas, Cycles bakes and coats painted with numpy. There are no sculpt files, no downloaded or CC0
textures, and no concept-art pixels. The concept art (`art/*.png`) was used only as a visual reference for side-by-side
review.

## Hero profile (mango.glb, cash.glb)

Playtest feedback: the cats "look like cardboard boxes". Two things made the slabs: the anatomy was carved from
faceted primitives (`Gem`, six-sided `TaperPrism` limbs, flank `Chisel`s), and the 6.8k-triangle mesh was then grouped
into designed planes of up to 73 cm² that each shaded as one flat normal, so neighbouring planes jumped in value. The
heroes are now built with `--profile hero` (the default for `mango` and `cash`; `cat_base.glb` and the five spectator
coats keep the classic profile below and are not rebuilt by `--only mango,cash`):

- **Rounded volumes.** `sdf.ROUND` (read when a primitive is constructed) mixes each faceted primitive with its smooth
  counterpart: a `Gem` with its ellipsoid, a `TaperPrism` with a round cone of the same cross-section area, and a
  `Chisel` cut moves out. Body 0.85 (`--round`), head 0.45 (`--round_head`), the brow bars 0.3 of the head value so
  the brow stays a ridge. `--tail_fluff 0.8`: the tail keeps its girth to a soft round tip (art 02, 08).
- **Density.** 24,000 body triangles (`--hero_tris`, head bias `--hero_detail 0.035`): about 14k on the head and face,
  10k on the body, legs and tail.
- **Small facets.** `planes.HERO_ZONES` / `HERO_MERGE` / `HERO_CAPS`: about 4,800 regions (median 0.13 cm², largest
  22 cm²; head 2,900, body 1,900), flattened by at most 3 mm.
- **Smooth normals plus the facet.** The body ships smooth-by-angle normals (`planes.set_smooth_normals`, edges over
  62° stay sharp: about 310) and smooth morph normals (`export.add_smooth_morph_normals`, per vertex fan). The runtime
  mixes the true facet normal of the deformed triangle back in (`src/render/cat/facets.ts`, the primitive extra
  `cbFacet`, 0.55 by `--facet`): the volumes shade in soft gradients and every facet keeps a crisp edge. The facet term
  comes from the skinned triangle, so the brisket faces that skinning stretches (see Known gaps) are lit mostly as they
  lie. It shares one shader program per material type (`customProgramCacheKey`), which the stage's precompile covers.
- **2048² painterly coats** (`--hero_res`, painted at 1× by `--hero_ss 1`): `paint.HERO_COATS` drops the painted plane
  light and the plane-mean AO (the shading does that now), keeps a gentle continuous per-facet value and temperature
  jitter, and adds fine hair strokes along the fur flow (`hair`) and a paper grain (`grain`). Mango's colours are a
  calmer ginger (`#d49a5c` base, `#a8622e` stripes, `#f0ddbb` cream).
- **Own UVs.** `mango.glb` no longer shares `cat_base.glb`'s UV layout, so `coat_mango.jpg` maps only onto
  `mango.glb` (the runtime never put it anywhere else). `--profile classic` restores the old build.
- **Head proxies.** `python assets-src/cats/head_proxy.py --write` regenerates `HEAD_PROXY` in
  `src/render/cat/headProxy.ts` from the shipped GLBs (`--check` compares).

| File | Bytes | Body triangles | Draw calls | Coat |
|---|---|---|---|---|
| `mango.glb` | 1,783,244 | 23,966 (all parts 26,474) | 7 (unchanged) | 2048², `coat_mango.jpg` 536,229 |
| `cash.glb` | 1,697,580 | 23,964 (all parts 26,472) | 7 (unchanged) | 2048², `coat_cash.jpg` 455,869 |

Rebuild (about 4 min a cat on a Ryzen AI 9 365; two runs gave byte-identical geometry, weights and morphs):

```sh
"$BL" -b --factory-startup --python-exit-code 1 -P assets-src/cats/build.py -- --only mango,cash --dump_maps
python assets-src/cats/head_proxy.py --write
```

Known gaps of the hero profile: the facets are smaller and fainter than the concept's (art 08 and 12 show bigger planes
on the body with soft light inside each); the brows still read a little puffy; three or four midline non-manifold
fins from the symmetric collapse remain (one on Mango's brisket front shows as a dark triangle of about 1 cm in a
frontal close-up); no fur volume yet (cheek ruffs, chest ruff, ear tufts, hackles); `cat_base.glb` and the spectators
still have the classic look.

## Outputs (`public/assets/cats/`)

| File | Bytes | Contents |
|---|---|---|
| `mango.glb` | 1,783,244 | Hero profile. Orange mackerel tabby. Its own mesh and UVs, embedded 2048² coat, yellow-green iris (`#c8d43a`), `chain_guide` loop |
| `cash.glb` | 1,697,580 | Hero profile. Black tuxedo with a two-bite notch in the LEFT ear and heavier jowls. Its own mesh and UVs, embedded 2048² coat, yellow iris (`#f2c21a`) |
| `cat_base.glb` | 820,316 | Classic profile. Shared mesh and rig for the sleeper and spectators. Embedded 512² sleeper coat |
| `coat_mango.jpg`, `coat_cash.jpg` | 536,229 / 455,869 | 2048² colour atlases (the same images are embedded in the hero GLBs) |
| `coat_sleeper/brownTabby/black/calico/grey.jpg` | 75,888 / 75,246 / 39,801 / 78,973 / 56,767 | 512² atlases on `cat_base.glb`'s UV layout |
| `coats.json` | 1,591 | Manifest: `texture`, `size`, `iris` hex and `glb` per coat, plus `bounce` (see Materials) |

All cat files total 5.62 MB. Mango holds 26,474 triangles and Cash 26,472: body 23,966 (Cash 23,964), eyes 2 × 440,
lids 2 × 456, mouth 524, whiskers 192. The base mesh holds 9,262 (body 6,754). That is 7 draw calls per cat plus a
hidden LINES guide on Mango, and 4 shadow-pass draws (body, lids, mouth). The classic build of the heroes was 943,860
/ 913,720 bytes with 1024² coats and 6,754 body triangles.

## Rebuild

Run from the repo root, with the portable Blender outside the repo:

```sh
BL=../.cat-beef-tools/blender/blender-5.2.6-windows-x64/blender.exe
# full build (about 4 min a hero and 6-10 min for base on a Ryzen AI 9 365).
# Writes the GLBs, coats, coats.json and _build/report.json. CATBEEF_CATS_OUT=<dir> writes to a scratch folder instead
"$BL" -b --factory-startup --python-exit-code 1 -P assets-src/cats/build.py -- --only base,mango,cash
#   options: --profile hero|classic (mango and cash; base is always classic), --hero_tris 24000, --hero_res 2048,
#            --hero_ss 1, --hero_detail 0.035, --round 0.85, --round_head 0.45, --tail_fluff 0.8, --facet 0.55,
#            classic: --tris 6800 (decimation target), --res 1024 (atlas size), --ss 2 (bake and paint
#            supersampling), --detail_factor 0.08 (head/face density bias); both: --voxel 1.5 (mm), --ao_spp 128,
#            --dump_maps (also cache the bakes in _build/cache/ for repaint.py)
# after any hero geometry change: regenerate the head proxies (tests/acting.test.ts reads them)
python assets-src/cats/head_proxy.py --write
# paint iteration without Blender (numpy + Pillow, 25-40 s a coat with --fast): repaints from the cached bakes and
# writes coat JPGs plus copies of the GLBs with the new coat embedded to _build/repaint/ (cat lab: &src=<that folder>)
python assets-src/cats/repaint.py mango --glb --fast
# shape + plane iteration (no UVs, bakes or paint): Workbench sheets of the designed planes in _build/preview/
"$BL" -b --factory-startup --python-exit-code 1 -P assets-src/cats/plane_preview.py -- base 1.5 6800
# shape-only contact sheets (SDF -> high / decimated)
"$BL" -b --factory-startup --python-exit-code 1 -P assets-src/cats/shape_preview.py -- base 1.5 6800
```

The build is deterministic: two consecutive runs give byte-identical GLBs, JPGs and `coats.json`. Working files, logs,
previews and experiment scripts live in `assets-src/cats/_build/`, which is gitignored. The scripts set
`sys.dont_write_bytecode` so that no `__pycache__` appears in the source tree.

## Lab and review

`npm run dev`, then open `http://localhost:5173/lab/cat.html?view=<name>`. It uses the shared stage
(`src/render/stage.ts`), ACES tone mapping, the warm env map and the runtime `CatRig`, and it prepares the meshes
exactly like the runtime: `rebindNeutralWeights` and `limitLimbWeights` imported from `src/render/cat/cast.ts`, the same
`castShadow` / `receiveShadow` / env-map rules, and the same coat swap (`.map` on `body*` and `lid*`).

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
| `&src=<dir>` | Load the GLBs and coats from another served folder (for example a scratch build) |
| `&facet=<0..1>` | Override the hero bodies' runtime facet blend (`cbFacet`, shipped 0.55) |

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
   ellipsoid), `TaperPrism` (n-sided tapered limb or tail segment), `Chisel` (a cutting plane) and `Polytope`.
   - Body: rib barrel, brisket, abdomen pouch, croup, flank chisel; six-sided upper and lower legs; a six-sided tail
     tapering from 26 mm to 8 mm radius; paws 1.25× with a wrist bulge and four toe lumps; a throat fill under the jaw.
   - Head: a faceted `Gem` cranium, a V brow, cheek, muzzle and chin planes, rounded-box whisker pads, a rounded
     inverted-triangle nose, almond eye windows with a lower-lid shelf that rises at the outer corner, thick ear rims
     with a deep hollow, and a mouth slot through the jaw hinge. Cash: head volume 1.10, wider jowls, a two-bite notch
     in the left ear.
2. **Surface** (`catlib/mesher.py`). The OpenVDB level set becomes quads, is smoothed and triangulated, then decimated
   (COLLAPSE with X symmetry plus an inverted detail vertex group so the head, face and ears keep their density).
   `remove_mirror_fins()` deletes the reversed duplicate triangle pairs that symmetric COLLAPSE leaves on the mirror
   plane. The body has 0 open edges.
3. **Designed planes** (`catlib/planes.py`, `catlib/facets.py`). Mirror-symmetric greedy seeds, then variational
   shape approximation (VSA) so each region is a compact plane, a merge of near-coplanar neighbours, and a
   least-squares flatten that moves the vertices onto their planes (so plane borders become straight intersection
   lines). Every face corner then gets its region's plane normal as a custom split normal, so each plane shades as one
   flat facet. Mango and the base mesh: 1,404 planes (head 666, body 766), mean in-plane normal deviation 3.2°, the
   largest planes 62–73 cm². Cash: 1,344 planes.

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
   - Mouth interior: dark throat, gums, ridged palate, grooved pink tongue, 4 fangs, incisor rows.
   - Whiskers: 4 tapered crossed ribbons per side, no UVs.
   - Mango's chain guide loop.
5. **UV atlas** (`catlib/atlas.py`, `build.unwrap_atlas`). Charts are grown over the plane regions (60 charts on the
   base mesh, 25 on the head), seams are marked on the chart borders and each chart is unwrapped angle-based, then
   the density is normalised per chart (head 1.8×) and everything is packed with free rotation. The mouth's small
   islands (red gums, white teeth, pink tongue) are packed a second time inflated, then shrunk back, so each keeps a
   moat of about 6 px: otherwise mipmaps and JPEG chroma subsampling bled their colours into the neighbouring fur
   charts as red or white slivers. Coverage 0.57 (Cash 0.55); 10.1 px/cm on the body and 13.6 px/cm on the head at
   1024² (Cash 9.6 and 13.4).
6. **Bakes** (`catlib/bake.py`). Cycles EMIT bakes of position, normal, face centroid, plane centroid and part ids,
   then AO (128 spp, 5.5 cm), all at 2× the atlas size.
7. **Paint** (`catlib/paint.py`, driven by `catlib/coatpaint.py`). Every texel is painted from its 3D position at 2×
   and box-filtered down, so masks have clean edges:
   - countershading (darker back, cream belly, bib, muzzle and paws);
   - coat patterns: mackerel tabby bands (half the old diagonal sweep), ringed tail, barred legs; tuxedo blaze up the
     nose, a 4.4 cm belly strip with black inner legs, white boots; split-face calico patches; solid coats with a
     warm sheen;
   - tabby heads: the sleeper and spectator tabbies keep a thin forehead "M" of four strokes without a centre line
     and banded cheek bars. Mango (`face="bold"`) has the concept's markings (art/03, 05, 08), measured in the
     forehead plane and in the cheek's side projection so they keep their width across the planes: five forehead
     bands 5.6–6.8 mm wide fanning up from the brow over the crown, two cheek bars a side (5.6 and 6.2 mm), a crisp
     cream muzzle and chin that run up beside the nose to the inner eye corners, and a dark lid line all round the
     eye (about 2.2 mm above, 1.4 mm below);
   - Mango's body stripes come from the texel position alone (no face-centroid snap) and cross-fade over 12 mm
     between torso, legs and tail (`seamless=True`), so they run on across UV seams and bone borders;
   - pink paw pads (four toe beans and a palm pad);
   - dry-brush streaks along a fur-flow field (75 per metre, amplitude 0.14; none on Mango), mottling, warm/cool
     drift;
   - painted plane light: planes facing a soft top-front key are lifted 9%, planes facing away dropped 4% (Mango 6%
     and 3%); Cash's sheen (0.5) only on up- and key-facing planes;
   - per-plane value and temperature jitter (Mango: three value steps of ±3% and no per-triangle jitter, so the light
     coat's planes stay calm instead of reading as crumpled paper);
   - nose leather, lip line, eye rims on the upper margin and the corners only (all round on Mango), inner ears,
     mouth interior;
   - lids painted with the fur around the eye (sampled 1.3× out from the eye centre); only the last 1.5 mm is dark
     (about 2.4 mm on Mango);
   - warm-tinted AO, 0.72 on the body and 0.45 on white or cream fur and the throat; Mango 0.6, 60% of it the mean AO
     of the texel's plane, so each plane shades as one value;
   - the iris is a greyscale 256² texture (slit pupil, limbal ring, streaks) tinted by the eye material.

   The optional per-coat keys are listed above `COATS`. Coats that do not set them paint exactly as before: Cash,
   the sleeper, brown tabby, black, calico and grey matched the previous painter bit for bit on 150k texels each.
8. **Rig** (`catlib/rig.py`). The contract armature `rig` (46 bones, identity rest). Weights are geometric, with region
   labels from the SDF nodes, and the runtime's limb falloff (`LIMB_RULES`, the same numbers as `limitLimbWeights` in
   `cast.ts`) is baked in before the top-4 normalisation. There are 8 shape keys.
9. **Export** (`catlib/export.py`). Blender glTF export with normals (`export_morph_normal=False`), followed by a JSON
   post-process that:
   - reorders bone nodes so three.js keeps their exact names;
   - writes per-plane morph normals: for every shape key, the area-weighted normal of each moved plane, as a sparse
     NORMAL target (vertices are grouped into planes by welded position plus normal);
   - sets material factors, emissive and sidedness, and the primitive extras;
   - adds asset extras.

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
- **Normals.** Every mesh except the LINES guide ships NORMAL. Classic bodies (`cat_base.glb`): the normals are per
  plane (each plane shades flat with a crisp border), and the 8 morph targets carry matching sparse NORMAL deltas.
  Hero bodies (`mango.glb`, `cash.glb`): smooth normals split at sharp edges, smooth morph normal deltas, and the
  primitive extra `cbFacet` that turns on the runtime facet blend. Eyes are smooth. Do not call
  `computeVertexNormals()` on the body.
- **Extras.**
  - Each mesh node has `cb_part`.
  - Eyes have `cb_smooth: true`; whiskers `cb_doubleSide: true`; the chain guide `cb_guide: true`.
  - The body primitive has `limbWeightsLimited: true`, which GLTFLoader copies to `geometry.userData`, so the runtime
    `limitLimbWeights` leaves the baked weights alone (0 vertices changed).
  - The rig node and `asset.extras` carry `cb_cat`, `cb_coat` and `generator`.
- **Materials.**
  - `fur` (body, single-sided): coat atlas, roughness 0.86. On `mango.glb` and `cash.glb` also emissive = coat
    texture × `bounce` (0.085, 0.063, 0.042), a warm bounce that lifts the shadow sides in proportion to the fur colour.
  - `fur_parts` (lids and mouth, double-sided): the same atlas and factors.
  - `eye` (single-sided): iris texture × tint, emissive = iris texture × 0.28 tint, roughness 0.22.
  - `whisker`: untextured, double-sided.
- **Morph targets.** On `body` only, in this order: `cheek_puff_L`, `cheek_puff_R`, `snarl`, `mouth_wu`, `smug`,
  `brow_angry`, `brow_up`, `nose_wrinkle`.
- **Chain guide.** A LINES loop of 24 points, parented to bone `neck`. At rest it spans y 0.217–0.332 and z
  0.119–0.203, ±0.067 in x. It is meant to be hidden and sampled.
- **Coats.** Every `coat_*.jpg` except Cash's maps onto `cat_base.glb` and `mango.glb` (same UV layout). Load them
  with `flipY = false` and sRGB colour space. `cash.glb` has its own notched-ear mesh and UVs, so other coats must not
  go on it.

## Notes for the integrator

1. **Receive shadows.** The bodies now have real normals, so `prepModel` can set `receiveShadow = true` on `body*`,
   `lid*` and `mouth`. Checked with `&recv=1`: the head shades the chest, no acne at the current bias.
2. **Warm bounce on spectators.** `applyCoat` swaps only `.map`, so `cat_base.glb` ships without the bounce (an
   emissive map would keep the sleeper coat). To match the heroes, set `emissiveMap = tex` and `emissive` from
   `coats.json` `bounce` on the cloned `body*` / `lid*` materials. `&bounce=1` shows the result: the darkest tenth of
   each coat gets 32–48% lighter (sleeper, brown tabby, calico, grey) while the black coat stays black.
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
10. The `catbeef-blender` skill still says the cat bodies ship without NORMAL; that is no longer true (see Normals).

## Contract deviations

None to the bone names, hierarchy, rest positions, morph names or mesh names. Measured at rest against the
`proportions` guidance:

| Measure | Contract | Mango / base | Cash |
|---|---|---|---|
| Ear tip height | 0.42 | 0.426 | 0.426 |
| Nose to rump | 0.575 | 0.552 | 0.555 |
| Withers skin line (midline) | 0.285 shoulder height | 0.317 | 0.334 |
| Head width including jowls | 0.13 | 0.150 | 0.163 |

The withers sit higher because the thick neck and scruff blend over the shoulders. The heads are wider on purpose: the
art calls for big jowly cheeks, and Cash is the heavier cat.

## Known gaps vs the concept art

- The art's planes are bigger and crisper than the hero profile's (about 4,700 regions, median 0.13 cm², flattened by
  at most 3 mm) and its coat is less saturated. Raising `--facet` does not close that gap (0.55 and 1.0 look nearly
  the same at these facet sizes); bigger head and body planes in `planes.HERO_ZONES` would. The classic profile
  (`cat_base.glb`) has about 1,400 planes per cat, the body's largest 62–73 cm².
- There is no fur volume: the bushy tails of art 02, Cash's raised hackles and the long-haired grey coat would need
  extra geometry or a 9th morph (`hackles`), which is a contract change. The grey coat stays short-haired.
- The rest stance is upright and level; the low, wide, menacing stances come from runtime poses (see the `concept`
  view).
- Under the stage's current cool fill, planes facing down or away from the key still read grey-brown on the heroes
  and dark on the spectators; notes 2 and 3 above fix most of it.
- With the forelegs raised (the counter beats) a dark sliver can show between Mango's forelegs. It is skinning, not
  paint or a hole: the brisket faces between the forearms carry forearm_L, forearm_R and chest weights (0.2–0.33
  forearm each on the midline), stretch 50–150× under linear-blend skinning, and keep their rest plane normals, which
  then face away from the light. Moving that weight to the chest or the upper arms, a midline fade and carving the
  torso clear of the forearm all made it worse; squaring the forelimb weights cut it by a third at the counter beats
  but almost doubled the mismatched-normal area over a whole round; pose-robust static normals removed at most about
  30% of it. Shading such faces from their deformed geometry (flat or derivative normals at runtime) would remove it.
  The hero bodies do that (the runtime facet blend) and show no sliver at the counter beats of the attract round.
- Classic: 11 non-manifold edges remain on the midline (4 faces each, left by the symmetric collapse); 0 open edges
  and no visible artefact. 52 body faces are flipped inside their UV charts (40 on Cash); they repeat a neighbouring
  texel. Hero: 3 non-manifold midline edges on Mango and 4 on Cash, 0 open edges, 10 UV-flipped faces; the fin on
  Mango's brisket front shows as a small dark triangle in frontal close-ups (the lab `hero` view), not at the game's
  lenses.
- The gold chain itself, poses, acting and VFX belong to the runtime.
