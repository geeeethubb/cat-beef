# Cats track: procedural faceted tomcats

Everything here is generated from code: SDF anatomy driven by `assets-src/cat_contract.json`, then decimation into
facets, a chart UV atlas, Cycles bakes and coats painted with numpy. There are no sculpt files, no downloaded or CC0
textures, and no concept-art pixels. The concept art (`art/*.png`) was used only as a visual reference for side-by-side
review.

## Hero profile (every cat)

Playtest feedback: the cats "look like cardboard boxes". The classic profile carved the anatomy from faceted primitives
and grouped a 6.8k-triangle mesh into designed planes of up to 73 cm² that each shaded as one flat normal. The first
hero pass (24k triangles in tiny planarized planes) and the second (12k irregular facets, median 0.13 cm², facet blend
0.8) read as smooth painted vinyl on stocky bodies. The current hero profile (`--profile hero`, the default for every
cat, `cat_base.glb` included) is lean and leggy with medium, crisp facets:

- **Lean anatomy** (`anatomy._build_hero_body`; mesh only, no bone moved). A narrow rib cage over a deep keel that sits
  at the elbows, a tucked waist, a slim croup, flat flanks; a slim shoulder and upper arm, a long forearm that tapers to
  the wrist, round paws with four toes; a flat-sided haunch, a lean gaskin, a fine hock and a long metatarsus. Measured
  on the SDF at 2.5 mm (Mango, metres; v1 is the 12k pass):

  | Measure | v1 | Now |
  |---|---|---|
  | Withers top / width | 0.326 / 0.200 | 0.314 / 0.175 |
  | Chest bottom at z 0.10 / brisket bottom | 0.111 / 0.106 | 0.129 / 0.114 |
  | Mid-back top / bottom / width | 0.296 / 0.134 / 0.120 | 0.286 / 0.146 / 0.110 |
  | Waist bottom (the tuck) | 0.139 | 0.169 |
  | Croup width | 0.190 | 0.170 |
  | Forearm / gaskin / metatarsus width | 0.060 / 0.048 / 0.030 | 0.043 / 0.040 / 0.025 |
  | Tail thickness in profile | 0.050–0.078 | 0.073–0.153 |
  | Nose to rump (SDF) | 0.59 | 0.60 |

- **Fur volume.** The tail (`_hero_tail`) is a thick tube (radius 3.0 cm at the root to 4.95 cm past the middle,
  3.45 cm at the end, `HERO_TAIL_RADII`) under 11 staggered rings of fur locks combed toward the tip (`_lock`: thin
  triangular plates whose lifted tips break the outline into soft spikes, 5 a ring on Mango, 6 lifted further on
  Cash's bottle brush) and an end plume. A chest ruff (`_chest_ruff`: a bib and nine locks combed down) under Mango's
  chain; the chain guide is traced on the neck without the ruff tips, so the chain sinks into it. Cheek ruffs
  (`_hero_cheek_ruffs`): one mass behind each jowl under three locks swept out, back and down. The dark notches behind
  Mango's eye (v1 and the first cats2 build) were the locks' lower rims: upright plates whose rims faced down and out,
  which the low combat lens sees and the key light (from behind and above in the head's frame) never reaches; neither
  the coat, the facet term nor shadows made them (a flat coat, smooth normals and no shadow casting all kept them).
  The locks' flat faces now tilt up (normal y 0.30) and the tabbies paint the down-facing rims cream (`ruff_under`):
  at 4300 ms the cheek behind the eye holds 42 pixels darker than luminance 45 (686 before, 214 with the tilt alone).
  Ears 5.3 cm tall (4.75 cm before) with a deeper hollow; the painted ear tufts stay.
- **Hackles morph** (the ninth morph target, `hackles`, after the first eight). The fighters carry fur fins
  (`parts.hackle_fins`: Mango 28 fins of 1.2–2.7 cm in a midline row and two staggered side rows, Cash 37 of
  2.0–4.0 cm) whose rest positions sit 3 mm inside the back, so at 0 the back is smooth and nothing shows; the morph
  stands them up and back out of the skin. On every cat the morph also puffs the tail (its locks move furthest, so the
  outline gets spikier) and lifts the back's fur 3.5 mm. `cat_base.glb` gets the puff and the lift, no fins. The fins
  are built as a separate object through the atlas and the bakes (their AO is a ramp from the skin to the tip), joined
  into the body before rigging, and each fin copies the weights of the skin under its base. Drive it with
  `rig.morph('hackles', w)`; a runtime that never drives it is unaffected, and `CatRig.morph` ignores a name a GLB
  does not have.
- **Medium facets.** The smoothed level set is collapse-decimated without the X mirror to 7,000 body triangles for
  Mango and Cash (`--hero_tris 7000`, plus the fin triangles: 224 and 296) and 6,000 for `cat_base.glb`
  (`--base_tris 6000`), with `build.hero_detail_weights` (`--hero_detail 0.40`, `HERO_DETAIL` body 0.02, paws 0.20,
  head 0.30, face 0.45, ears 0.50, mouth slot 0.92, eye windows 0.80; `--hero_w "k=v,..."` overrides). Every triangle
  is its own facet. Mango by region (median facet / p90 / largest, cm²; median dihedral between neighbours): torso
  1.61 / 3.65 / 7.98, 14.9°; forelegs 1.47 / 2.86 / 6.61, 15.6°; hind legs 1.48 / 2.91 / 6.51, 17.1°; tail
  1.19 / 2.71 / 6.57, 19.1°; paws 0.46, 20.4°; head 0.10 / 0.46 / 4.21, 6.1° (v1: torso 1.33 cm² at 8.5°, legs
  0.65–0.82 cm², paws 0.15 cm², head 0.07 cm² at 4.6°). Whole body: median dihedral 10.2° (p90 41.7°; v1 6.5° and
  22.6°), largest facet 7.98 cm² (Cash 9.34). 0 non-manifold and 0 open edges on all three bodies. The runtime facet
  blend is 0.9 (`--facet`). The hero SDF is sampled in `build.HERO_GRID` (to z −0.405 and y 0.60): the classic box
  cut the bigger tail plume off flat into 30–37 cm² caps.
- **Smooth normals plus the facet.** The body ships smooth-by-angle normals (`planes.set_smooth_normals`, edges over
  62° stay sharp: 641 on Mango) and smooth morph normals. The runtime mixes the true facet normal of the deformed
  triangle back in (`src/render/cat/facets.ts`, the primitive extra `cbFacet`; the lab's `&facet=` overrides it). The
  patch is skipped under `flatShading`, shares one program per material type (`customProgramCacheKey 'cbFacet'`), and
  a cloned material is patched on its own, so the spectators' cloned coats get it too. `prepModel` in `cast.ts` and
  the lab call `applyFacetShadingTo(root)`.
- **Hero head** (`anatomy.head_node(..., hero=True)`): a round forehead and a face mass that brings the face forward to
  the eyeballs (almond sockets under the brow, no eye-bag crease), one soft brow shelf per eye, a broad low nose bridge
  and the nose leather set back on it. Cash (`wedge`, `--round_head_cash 0.22`, crisper than Mango's 0.45): narrower
  jowls whose side planes turn back toward the ears, lower and heavier lower jowls, the two-bite notch in the LEFT ear.
- **Mouth.** `parts.mouth(hidden_rest=True)`: no tooth row at rest, the fangs grow with the gape (each tip vertex
  partly skinned to the other jaw: upper tips 27% to `jaw`, lower tips 19% to `head`, a little thicker than before).
  The gape walls are gum pink (`gape #a2464c`, `mouth_corner`). The slot's end walls, which the open jaw stretches at
  the corners of the gape, are painted as the commissure (`commissure`, default on): the fur round them along both
  lips, a deep shadowed crease down their middle (`fold_dark`) and the dark lip margin at the lips, instead of one
  flat maroon plate.
- **Whiskers** (`parts.whiskers`): a fan from 6° above level to 16° below, swept out to the side (the top one 6° back):
  pointing forward and up, the near whiskers were foreshortened in the 3/4 growl close-up into a short pale stroke
  under the eye. `WHISKER_GLOW` in `cast.ts` is 0.3.
- **Weights.** `rig.brisket_weights`: the scapula, upper-arm and forearm weights fade out toward the midline of the
  chest front (full at 4 cm from the midline, none within 10 mm), and the weights over the chest front
  (`rig.brisket_region`) get three more smoothing passes, so the two raised forelegs of the finisher wind-up hand the
  chest over across several rows of facets instead of pleating it.
- **Coats** (`paint.HERO_COATS`, and `paint.HERO_DEFAULT` for the sleeper and spectator coats): a soft painted key along
  the smooth normals (+7% / −3.5%), a ±3–4.5% per-facet value step and a temperature jitter, dry brush and hair strokes
  along the fur flow, a paper grain, little AO round the eyes and under the jaw. Stripe and white edges break into
  brush strokes along the fur flow (`stripe_break 0.28`, `white_break 0.18`); the tail rings now reach the whole
  bushy tail (`tail_r 0.115`). On the tabbies the down-facing rims of the cheek-ruff locks are cream
  (`ruff_under 0.75`). Mango: base `#966f44`, back `#825c35`, stripes `#684323`, cream `#d6ba93`; in the game
  (fur pixels of Mango's visibility mask, median) V 0.46–0.55, S 0.62–0.73, H 22.6–26.0° against art 02/03/05/08/12
  V 0.39–0.53, S 0.67–0.70, H 23–26° (v1: V 0.55–0.60, S 0.63–0.76, H 21–25°). Cash: a cool charcoal (`#24272d`, back
  `#1b1d22`, sheen `#5b5e66`): in the game V 0.13–0.15, S 0.36–0.38 against the art's V 0.14–0.15, S 0.35–0.37 (v1
  S 0.38–0.42). Hero coats are 1536² (`--hero_res`, painted at 1×), the `cat_base` coats 512² (`--base_res`, painted
  at 2× and filtered down by `--base_ss 2`): the cat textures take an estimated 33.0 MB of GPU memory with mipmaps
  (w × h × 4 × 4/3 over the 13 cat textures in the scene) against 75.7 MB for the 2048² / 1024² coats.
- **Own UVs.** `mango.glb` and `cash.glb` each have their own mesh and UVs; the sleeper and spectator coats share
  `cat_base.glb`'s. `--base_profile classic` (or `--profile classic` for everything) restores the designed-plane meshes,
  and `--hero_mesh planes` the earlier planarized hero mesh.
- **Head proxies.** `python assets-src/cats/head_proxy.py --write` regenerates `HEAD_PROXY` in
  `src/render/cat/headProxy.ts` from the shipped GLBs (`--check` compares); `tests/acting.test.ts` reads them.
- **Shape iteration.** `hero_preview.py` renders the hero SDF, decimated and flat-shaded (every facet at full
  strength), in about a minute without UVs, bakes or paint (`--head` for the head block only). It also prints the
  cheek band's down-and-out facet area and, from three game frames (camera and key in the head's rest frame), the
  area the camera sees while the key misses it.

| File | Bytes | Body triangles | All triangles | Draw calls | Coat |
|---|---|---|---|---|---|
| `mango.glb` | 1,045,132 | 7,224 (7,000 + 224 fin) | 9,732 | 7 (unchanged) | 1536², `coat_mango.jpg` 437,634 |
| `cash.glb` | 967,096 | 7,296 (7,000 + 296 fin) | 9,804 | 7 (unchanged) | 1536², `coat_cash.jpg` 334,937 |
| `cat_base.glb` | 591,856 | 6,000 | 8,508 | 7 (unchanged) | 512² sleeper and spectator coats |

Before this profile (the 12k pass): 1,237,792 / 1,128,456 / 803,516 bytes, 12,000 / 12,000 / 9,000 body triangles,
2048² hero coats and 1024² `cat_base` coats.

## Outputs (`public/assets/cats/`)

| File | Bytes | Contents |
|---|---|---|
| `mango.glb` | 1,045,132 | Orange mackerel tabby. Its own mesh and UVs, embedded 1536² coat, yellow-green iris (`#c8d43a`), `chain_guide` loop, hackle fins |
| `cash.glb` | 967,096 | Black tuxedo with a two-bite notch in the LEFT ear, heavier jowls and a wedge face. Its own mesh and UVs, embedded 1536² coat, yellow iris (`#f2c21a`), hackle fins |
| `cat_base.glb` | 591,856 | Shared mesh and rig for the sleeper and spectators (the hackles morph without fins). Embedded 512² sleeper coat |
| `coat_mango.jpg`, `coat_cash.jpg` | 437,634 / 334,937 | 1536² colour atlases (the same images are embedded in the hero GLBs) |
| `coat_sleeper/brownTabby/black/calico/grey.jpg` | 74,835 / 74,850 / 37,082 / 74,274 / 52,784 | 512² atlases on `cat_base.glb`'s UV layout |
| `coats.json` | 1,591 | Manifest: `texture`, `size`, `iris` hex and `glb` per coat, plus `bounce` (see Materials) |

All cat files total 3.69 MB (5.07 MB before). Mango holds 9,732 triangles: body 7,224, eyes 2 × 440, lids 2 × 456, mouth 524,
whiskers 192; Cash 9,804; the base mesh 8,508 (body 6,000). That is 7 draw calls per cat plus a hidden LINES guide on
Mango, and 4 shadow-pass draws (body, lids, mouth).

## Rebuild

Run from the repo root, with the portable Blender outside the repo:

```sh
BL=../.cat-beef-tools/blender/blender-5.2.6-windows-x64/blender.exe
# full build (7.5–8 min for all three on a Ryzen AI 9 365: about 2.5 min a hero, 3 min for base with its five
# coats). Writes the GLBs, coats, coats.json and _build/report.json. CATBEEF_CATS_OUT=<dir> writes to a scratch folder
"$BL" -b --factory-startup --python-exit-code 1 -P assets-src/cats/build.py -- --only base,mango,cash --dump_maps
#   hero options: --profile hero|classic (every cat), --base_profile hero|classic (cat_base only),
#            --hero_tris 7000, --hero_res 1536, --hero_ss 1 (mango, cash), --base_tris 6000, --base_res 512,
#            --base_ss 2 (cat_base), --hero_detail 0.40, --hero_w "body=0.02,face=0.45" (HERO_DETAIL overrides),
#            --hero_mesh facets|planes, --round 0.85, --round_head 0.45, --round_head_cash 0.22, --tail_fluff 0.8,
#            --facet 0.9 (cbFacet);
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
| `concept` | The concept-art poses as rig stress tests: 01 wide stance, 02 arched back (with hackles 1), 04 flattened duck, 05 rear-up punch, 06 spread-eagle tumble, 08 sit with a raised paw (framed on the posed vertices) |
| `poses`, `stress` | Jaw 35°, head roll 24°, ears back, lids closed + tilt, paw lifted, all morphs, hackles 1 (fins up, tail puffed) |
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
| `&facet=<0..1>` | Override the bodies' runtime facet blend (`cbFacet`, shipped 0.9) |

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
     Hero: the lean body, the bushy tail of locks, the chest and cheek ruffs (see above); the fighters' hackle fins
     are a separate mesh (`parts.hackle_fins`) placed on the SDF's top line.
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
   chroma subsampling bled their colours into the neighbouring fur charts as red or white slivers. Mango: 117
   charts (37 on the head), coverage 0.42, 8.4 px/cm on the body and 11.3 px/cm on the head per 1024 px of atlas
   (1.5× that in the 1536² coat); Cash 132 charts, 0.41, 8.0 and 10.8 px/cm; `cat_base` 116 charts, coverage 0.45
   (half that density in its 512² coats). The hackle fins are packed as their own islands. 0 faces flipped after
   packing on Mango and `cat_base`, 2 on Cash.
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
     mouth interior (hero: pink gape walls, the commissure crease on the end walls);
   - lids painted with the fur around the eye (sampled 1.3× out from the eye centre); only the last 1.5 mm is dark
     (about 2.4 mm on Mango);
   - warm-tinted AO (classic: 0.72 on the body and 0.45 on white or cream fur and the throat, partly the mean AO of
     the texel's plane; hero: per texel, reduced round the eyes, under the jaw and in the mouth);
   - the iris is a greyscale 256² texture (slit pupil, limbal ring, streaks) tinted by the eye material.

   The optional per-coat keys are listed above `COATS` and `HERO_COATS`.
8. **Rig** (`catlib/rig.py`). The contract armature `rig` (46 bones, identity rest). Weights are geometric, with region
   labels from the SDF nodes, and the runtime's limb falloff (`LIMB_RULES`, the same numbers as `limitLimbWeights` in
   `cast.ts`) is baked in before the top-4 normalisation, then `brisket_weights` and the chest-front smoothing (hero),
   then the fin weights. There are 9 shape keys (`rig.MORPH_NAMES`, contract order).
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
    `WHISKER_GLOW` (0.3): swept back along the cheek in the growl, a whisker otherwise shows its unlit side and
    reads as a dark streak from the eye (0.45 lit the near whiskers into a pale stroke under the eye).
- **Morph targets.** On `body` only, in this order: `cheek_puff_L`, `cheek_puff_R`, `snarl`, `mouth_wu`, `smug`,
  `brow_angry`, `brow_up`, `nose_wrinkle`, `hackles` (added after the first eight, whose order is unchanged; see
  Hackles morph). Every cat body carries all nine, so the cats share one morph count in the program cache.
- **Chain guide.** A LINES loop of 24 points, parented to bone `neck`. At rest it spans y 0.199–0.326 and z
  0.123–0.217, ±0.057 in x (the slimmer neck; 0.217–0.332, 0.119–0.203 and ±0.065 before). It is meant to be hidden
  and sampled.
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
11. The `catbeef-blender` skill still says the cat bodies ship without NORMAL and does not mention the head proxies
    or the hackles morph; all three are out of date (see Normals, Head proxies and Hackles morph).
12. **Hackles.** Drive `rig.morph('hackles', w)` with the fight stance (0 at rest, 1 in the arched face-off of art 02)
    instead of, or on top of, the bone-scale hackles in `tuning.ts` (`faceOff.hackles` scales the spine, `tailPuff`
    tail_1); the morph already puffs the tail, so a 1.32 tail scale on top of it doubles the puff.

## Contract deviations

None to the bone names, hierarchy or rest positions, the mesh names or the first eight morph names; the morph list
gains `hackles` after them (backwards compatible: a GLB without it still binds, `CatRig.morph` ignores a missing name,
and the actor reads the list from the contract). Measured at rest on the shipped bodies against the `proportions`
guidance (nose to rump: the nose tip to the rearmost midline point 0.12–0.22 m up; withers: the highest midline
skin point over the upper-arm joints; head width: across the head in front of the neck, cheek ruffs included):

| Measure | Contract | Mango / base | Cash | v1 Mango / Cash |
|---|---|---|---|---|
| Ear tip height | 0.42 | 0.431 | 0.431 | 0.426 / 0.426 |
| Nose to rump | 0.575 | 0.562 | 0.554 | 0.570 / 0.564 |
| Withers skin line (midline) | 0.285 shoulder height | 0.320 | 0.320 | 0.324 / 0.334 |
| Head width including jowls and ruffs | 0.13 | 0.177 | 0.181 | 0.167 / 0.171 |

The withers sit higher than the shoulder joint because the neck and scruff blend over the shoulders. The heads are
wider on purpose: the art calls for jowly cheeks with full ruffs. Nose to rump is shorter than before because the
croup is slimmer; the legs, the reach and the joint positions are unchanged, so every pose, IK target and the combat
reach (`ARM_REACH` in `actions.ts`, 0.172 m) still hold.

## Known gaps vs the concept art

- **Facet scale.** The planes are medium now (torso median 1.6 cm², legs 1.5 cm², largest 8–9 cm²), but they are
  still decimation triangles, not the concept's hand-cut polygons: art 08 and 12 show fewer, bigger planes on the
  body (several cm across) with fur brushwork inside each. More body triangles would round the volumes back into
  vinyl; fewer would start to read as slabs.
- **Coat pattern.** The stripes wrap the body and run as rings on the legs and the tail, the forehead M and cheek bars
  are painted, and the stripe edges break into strokes, but the flank bands are still bolder and more regular than
  art 02's, and the brushwork is finer than the planes, so at the combat lens the fur reads as painted rather than
  sculpted.
- **Gape in profile.** The end walls of the mouth slot still stretch into a panel at the corners of the open jaw; they
  are painted as the commissure now (fur at the lips, a dark crease between), not a maroon plate, but a real
  commissure fold (lip skin from the upper fang back to the corner, folding inward as the jaw opens) needs mouth
  geometry and weights that do not exist yet. The long thin wall triangles also shade in vertical bands.
- **Brisket in the finisher wind-up.** With both forelegs raised (about 6.95–7.25 s of the attract round) the chest
  bulges smoothly instead of pleating, but a soft horizontal crease remains under the chest ruff.
- **Tails.** The bushy tails read big and spiky, as in art 02 and 08; Cash's dark bottle brush can read as a mass of
  black shards against the dark set in the KO close-up.
- **Hackles.** The fins are in the GLBs and the morph raises them, but nothing drives `hackles` yet: the fight stance
  still uses the bone-scale hackles in `tuning.ts` (spine 1.035, tail puff 1.32).
- The rest stance is upright and level; the low, wide, menacing stances come from runtime poses (see the `concept`
  view).
- Under the stage's current cool fill, planes facing down or away from the key still read grey-brown on the heroes
  and dark on the spectators; notes 2 and 3 above fix most of it.
- Not measured on a phone: the frame times in the track report are from a desktop iGPU.
- The gold chain itself, poses, acting and VFX belong to the runtime.
