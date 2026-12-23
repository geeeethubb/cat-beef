# Cats track: procedural faceted tomcats

Everything here is generated from code: SDF anatomy driven by `assets-src/cat_contract.json`, then decimation into
facets, a chart UV atlas, Cycles bakes and coats painted with numpy. There are no sculpt files, no downloaded or CC0
textures, and no concept-art pixels. The concept art (`art/*.png`) was used only as a visual reference for side-by-side
review.

## Hero profile (every cat)

Playtest feedback: the cats "look like cardboard boxes". The classic profile carved the anatomy from faceted primitives
and grouped a 6.8k-triangle mesh into designed planes of up to 73 cm² that each shaded as one flat normal; the first
two hero passes read as smooth vinyl (24k triangles in tiny planes, then 12k irregular facets). cats2 (d8d7bda) shipped
lean, leggy bodies cut into 7k decimation triangles, every triangle its own facet (torso median 1.6 cm², head
0.10 cm², whole-body median dihedral 10.2°, runtime facet blend 0.9), with tails and ruffs made of thin lock plates.
Its review read hard flat shards and random small triangles: Mango's tail a pine cone, Cash's a burnt bottle of black
spikes, a torn-paper bib, blades on the cheeks, Cash's head a round dome, a flat back wall in the growl, pleats across
the chest in the finisher wind-up. cats3 keeps the cats2 skeleton, proportions and rig and changes the surface:

- **Designed planes** (`--hero_mesh designed`, the default; `planes.design_planes`). The rounded SDF is decimated to
  11,000 body triangles on Mango and Cash (`--hero_tris`, plus the hackle fins' 224 and 296) and 8,500 on `cat_base`
  (`--base_tris`), then variational shape approximation groups the triangles into anatomy-sized planes per zone
  (`planes.DESIGN_ZONES`: seed angle, seed and merge area caps, flatten limit), merges near-coplanar neighbours,
  absorbs slivers under 22% of the zone's cap, and flattens every plane onto its least-squares fit (largest vertex
  move 4.0 mm, mean 1.31 mm on Mango). Each plane gets one custom split normal (`planes.set_plane_normals`): its
  borders stay crisp unless two planes meet within 8° (`--soft_deg`), and inside the brisket zones
  (`planes.SOFT_ZONES`, 40° in the armpit-to-keel ellipsoid each side) the corners shade soft. 3,143 of 33,000 face
  corners are soft on Mango. The runtime facet blend (`cbFacet`, `--facet`) is 0.2: the plane normals already carry
  the facets, and a stronger blend brings back the individual triangles inside each plane.

  | Zone | Mango planes | Median cm² (p10–p90) | Median dihedral | Cash | `cat_base` | cats2 Mango facets | Concept (by eye) |
  |---|---|---|---|---|---|---|---|
  | Torso | 298 | 8.04 (3.81–14.25) | 22.8° | 298, 8.21 cm², 22.4° | 302, 7.75, 23.5° | 1.61 cm², 14.9° | 8–10 (shoulder, chest 13–20) |
  | Limbs | 158 | 4.28 (1.89–6.60) | 30.1° | 161, 4.20, 28.8° | 164, 3.77, 29.3° | 1.47–1.48, 16–17° | 4–5 (forearm about 4) |
  | Tail | 157 | 5.66 (2.25–10.40) | 23.6° | 189, 4.28, 29.6° | 157, 5.36, 23.3° | 1.19, 19.1° | big soft tufts |
  | Head | 58 | 2.87 (1.30–4.45) | 17.2° | 64, 2.68, 16.1° | 65, 2.43, 18.2° | 0.10, 6.1° (head and face) | 2.5–3 |
  | Face | 298 | 0.83 (0.37–1.34) | 19.2° | 299, 0.79, 19.7° | 292, 0.81, 18.6° | | 0.5–1 |
  | Paws | 386 | 0.86 (0.47–1.48) | 22.3° | 387, 0.85, 22.3° | 372, 0.94, 23.3° | 0.46, 20.4° | about 1 |
  | Whole body | 1,355 | | 23.7° (p10 9.0°, p90 44.5°) | 1,398, 24.6° (9.2°, 47.4°) | 1,352, 23.6° (8.8°, 45.2°) | 7,224 facets, 10.2° (p90 41.7°) | |

  The concept column is judged by eye on crops of art 02, 08 and 12, scaled by the head width; it is not a
  measurement. 0 non-manifold and 0 open edges on all three bodies.
- **Soft fur masses** (`anatomy.TuftTube`, `_hero_tail`, `_hero_cheek_ruffs`, `_chest_ruff`). The lock plates are gone.
  The tails are one continuous tube (`HERO_TAIL_RADII`, 3.0 cm at the root to 4.95 cm, a soft 4.5 cm end) whose radius
  carries tufts in staggered rings, each rising slowly to a soft point combed toward the tip and falling back in a
  shallow step: Mango's plume 5 broad tufts a ring every 3.7 cm, Cash's bottle brush 7 narrower ones every 3.1 cm
  (`tail_tufts`). The cheek ruffs are a mass behind each jowl with two chunky round-cone points swept back, out and
  down. The chest ruff is a flat ellipsoid laid along the breastbone (`RUFF`, tilted 36° top-forward) with three short
  points: the cats2 ruff jutted forward under the throat and left a shelf that the wind-up folded into a crease. Front
  profile of the chest on the SDF, largest step over 5 mm of height at x = 0 / 15 / 30 / 40 mm: cats2 25 / 34 / 34 /
  44 mm, cats3 6 / 7 / 14 / 9 mm (Cash 6 / 7 / 13 / 8); the deepest dent (z'' at x = 0) 5,500 m⁻¹ before, 250 now.
  The `hackles` morph still puffs the tail tube and raises the fins.
- **Cash's wedge** (art 08, 12): a faceted `Gem` cranium flattened on top, a flat-topped muzzle block, a nose bridge
  (`TaperPrism`) and heavy brow `Gem`s over the eyes, crisper rounding (`--round_head_cash 0.22`); the two-bite notch
  stays in the LEFT ear. Mango (art 03): heavier brows over almond eyes, a broad cheek.
- **Mouth** (art 03). The lip slot widens from the cavity's half width (`slot_w` 24.5 mm) to 42 mm (`slot_wf`)
  through the sides of the muzzle in front of the commissure, so the open jaw shows the lips and gums from the side
  instead of a flat end wall; `anatomy.lip_outline` traces the lips' outer edge for the painter, and the
  `mouth_corner_L` landmark (used by the morphs and the painter, not the contract) moved from (0.0245, 0.2985, 0.279)
  to (0.0370, 0.2993, 0.2756). Paint (`paint.HERO_DEFAULT`): a 2–4 mm dark-maroon inner lip (`lip_in #5a2a28`), gum
  pink for about a centimetre, the palate and floor dark red (`gape #7a2a30`) going to `throat #3c1216`, the cheek
  walls behind the commissure `fold_dark #4a1a1e`: dark red, no bands. Fangs, tongue and the jaw bone are unchanged.
- **Brisket** (the finisher wind-up, about 6.28–6.75 s of the attract round): besides the cats2 `rig.brisket_weights`,
  the chest-front weights get 8 smoothing passes, the plane corners there shade soft (above), and the chest ruff
  no longer makes a shelf; the vertical pleat fan and the horizontal crease of cats2 are gone in the 33 ms brisket
  sequence (a dark triangle stays under the chest between the raised forelegs from 6.42 s).
- **Chain guide** (`parts.chain_guide`, offset 10 mm, was 6.8): the loop is the chain's length. Over the flatter
  ruff the 6.8 mm loop came out 418.7 mm round (cats2 433.6), and the shorter chain rode up the throat in the
  wind-up and sank into the chest for a third of its length (6.55–6.58 s). At 10 mm it is 437.4 mm, lowest point
  y 0.2005, z 0.2152 (cats2 0.1985, 0.2167): whole again at 6.55 s, and at 6.58 s short of about two links where
  it passes the throat (cats2 shows the same at 6.62 s).
- **`smug_L` morph** (the tenth morph target, appended after `hackles`): the `smug` smirk on the left mouth corner
  (+X, the corner nearer the camera when Cash faces Mango), the right corner down a hair. A runtime that never drives
  it is unaffected.
- **Coats** (`paint.HERO_COATS`, `paint.HERO_DEFAULT`). Mango: base `#a6743e`, back `#8c5c32`, stripes `#6c3e1c`,
  cream `#d6ba93`, a lighter head between bolder markings (`head_base #b4804a`, `head_lift 0.55`, `head_stripe
  0.85`), a narrower cream bib (`bib_w 0.75`) and inner legs (`inner_legs 0.45`), crisper stripe edges (`edge`
  0.40–0.60, `stripe_break 0.18`). Cash: the white's edge softened over a wider smoothstep (`white_edge` 0.26–0.74)
  with fewer brush breaks (`white_break 0.06`), no centroid snap (`snap 0`: on the big planes it cut black notches
  into the bib). In the game (the fur pixels inside Mango's visibility mask, medians of five frames at 600, 1800,
  4300, 6495 and 9500 ms): V 0.48–0.55, S 0.65–0.77, H 21.9–24.9° against the art's V 0.39–0.53, S 0.67–0.70,
  H 23.2–26.4° (cats2 V 0.46–0.55, S 0.62–0.73, H 22.6–26.0°): more orange than cats2 and more saturated than the art
  in four of the five frames (a 0.05 cut in the albedo's saturation moved the rendered S by only 0.015, so it was
  left). At thumbnail size (the frame shrunk 4×, ΔE76 between the cat and a ring round it) Mango stands off his
  surroundings by 20.1 / 11.6 / 16.9 at 600 / 9500 / 4300 ms (cats2 17.0 / 8.9 / 14.4), by chroma, not value (dL
  within ±0.7). His head markings (the fur pixels in a box round his head at 4300 and 9500 ms; at 1800 the open mouth
  falls inside it) span a value contrast (V p90 − p10) / (p90 + p10) of 0.28 / 0.39 against cats2's 0.25 / 0.40: the
  edges are crisper by eye, the markings no stronger in value.
  Cash: V 0.13–0.15, S 0.36–0.39 (art V 0.14–0.15, S 0.35–0.37). The sleeper coat is painted at 1024²
  (`--sleeper_res`; `cat_base.glb` embeds a 512² copy for the parts that keep the embedded map). The cat textures
  take 37 MB of GPU memory in the game scene (13 image sources, w × h × 4 × 4/3; cats2 33 MB).
- **UV pack.** The concave packer can nest an island inside another's self-crossing outline (2,727 texels of the
  cats3 Cash's shoulder chart landed on the white bib and painted black wedges into it). `build.uv_overlap`
  rasterises the atlas and counts texels shared with a body triangle: up to 200 (a hock or toe chart folding over
  itself, the same colour on both sides) the concave pack stays, above it the islands are packed by convex hulls
  (about a tenth less texel density). Shipped: 35 / 6 / 29 shared texels on Mango / Cash / `cat_base`, all between
  neighbouring triangles at a heel, a hip or a mouth corner.
- **Head proxies.** `python assets-src/cats/head_proxy.py --write` regenerates `HEAD_PROXY` in
  `src/render/cat/headProxy.ts` from the shipped GLBs (`--check` compares); `tests/acting.test.ts` reads them.
- **Shape iteration.** `hero_preview.py` renders the hero SDF, decimated and flat-shaded, in about a minute without
  UVs, bakes or paint (`--head` for the head block only).

| File | Bytes | Body triangles | All triangles | Triangle primitives | Coat |
|---|---|---|---|---|---|
| `mango.glb` | 1,502,180 | 11,224 (11,000 + 224 fin) | 13,732 | 7 (unchanged) | 1536², `coat_mango.jpg` 445,395 |
| `cash.glb` | 1,376,676 | 11,296 (11,000 + 296 fin) | 13,804 | 7 (unchanged) | 1536², `coat_cash.jpg` 302,446 |
| `cat_base.glb` | 942,888 | 8,500 | 11,008 | 7 (unchanged) | 1024² sleeper, 512² spectators |

cats2: 1,045,132 / 967,096 / 591,856 bytes, 7,224 / 7,296 / 6,000 body triangles. Budgets (tests/cat-assets.test.ts):
30,000 triangles and 8 triangle primitives a fighter, 12,000 for `cat_base`, 8 MB a file.

## V2: round the cats (CatBeef-V2/ART.md, "Cash and Mango")

Built on cats3 (d3033f2). Judged from flat clay turntables first (`lab/cat.html?view=turntable&cat=<cat>&mat=clay`:
grey, no coat, one key light; `&mat=sil`: black on white at phone size; `&src=/<folder>/` for an older build), then
in the game.

- **No silent fallback.** `src/render/cat/cast.ts` still lets the scene run when a GLB fails (that cat becomes the
  debug skeleton of `rig.buildDebugCat`), but every failed GLB or coat, every debug-skeleton stand-in and every
  contract gap in a loaded model (a missing bone, body mesh or morph target, `contractGaps`) is now a console error,
  and each GLB it loads prints `[cast] <file>: GLB loaded, <n> triangles, 46 contract bones, 10 morphs`. A slow load
  has no fallback at all: `createCast` waits for the three GLBs under the loading poster. `tests/cat-assets.test.ts`
  checks that every shipped GLB has every contract bone at its contract rest position on a skinned body.
- **Cash's muzzle** (art 08, 12): one short wedge from the cheeks to a small triangular nose instead of a flat-fronted
  block carrying two pad blocks over a squared chin: a round cone from between the cheeks narrowing to the nose
  leather plus a soft flat-topped mass under the bridge, round whisker pads (`Ellipsoid`, blended 10.5 mm into the
  wedge and the cheeks), the nose leather at 0.90 scale, a chin that tapers under the jaw and a slim lower-lip roll
  tucked behind the pads that still hides the lower incisors at rest, and slimmer jaw bars. Measured on a dense
  surface sample: the half width of the head along the mouth line at z 0.285 / 0.295 / 0.302 m went from 35.0 / 33.7 /
  30.8 mm (cats3) to 31.8 / 29.4 / 24.3 mm, and the chin sits 13.9 mm behind the front of the pads (12.0).
- **The mandible hinges near the ear base.** The `jaw` bone moved from [0, 0.305, 0.232] to [0, 0.313, 0.226] (8 mm up,
  6 mm back; name and parent kept, contract updated, HEAD_PROXY regenerated). The mouth slot, the teeth, the tongue
  and the lip paint stay on the old hinge line (`anatomy.SLOT_HINGE`), and `rig.jaw_weight` starts its fade at the
  bone, so the cheek between the bone and the mouth corner turns a little with the jaw instead of the weight
  stopping short. At 35° (bind pose, only the jaw rotated) the front of the lower lip drops 34.6 mm and travels back
  23.5 mm on Cash (cats3 33.4 / 18.6), 34.4 / 27.4 on Mango (32.5 / 21.6), 33.6 / 30.3 on `cat_base` (32.0 / 23.6):
  the jaw swings down and back like a cat's. The partly weighted cheek vertices move a median 10.3 mm on Cash (6.4);
  the largest edge stretch is unchanged (31x, the commissure's end walls), the 99th percentile rose from 8.0x to
  10.1x. Every jaw clip in `actions.ts` keeps its angles, so at the same angle the lower lip drops 4-6% further
  and travels 26-28% further back.
- **Cash's eyes.** The iris emissive is 0.42 of the tint on Cash (`paint.EYE_GLOW`; 0.28 on the others), and every
  cat's eye material gets a small painted catchlight (`src/render/cat/eyes.ts`, upper iris toward the cat's left,
  hidden by the lid when it closes; one shared program). The lids are the existing lid shells and lid poses.
- **Cash's chest and bib.** The white is one continuous shape from under the chin down the throat into the chest
  (`paint.Regions.bib_front`, on for Cash with `bib_front=True`): its half width changes smoothly with height (18 mm
  under the chin, a 25 mm waist on the throat, 46 mm over the breastbone, tapering into the belly strip) on the front
  of the neck and chest, measured from the hero chest's own front profile. The old capsule path (`bib`) sat 2-8 cm
  behind the hero chest and left a dark band under the chin and a straight top edge across the chest: the
  neck-to-chest seam. Smooth normals (`planes.SOFT_ZONES`) now also cover the breastbone (34°), the throat (30°), the
  cheeks (26°), the wrists and the hind ankles (30°); the ears and the brow keep their crisp planes. Soft corners:
  Mango 3,389 of 33,000 (cats3 3,143), Cash 3,454 (3,180), `cat_base` 2,761 of 25,500 (2,568).
- **Mango (and every cat: the anatomy is shared).** A groove between each pair of toes over the top and the front of
  every paw; a heel point (calcaneus) behind each hock with the tendon running up into the gaskin; the tail's root
  grows out of the croup through a broad fairing (4.0 cm narrowing to 3.0 cm) instead of a tube set on it; a softer
  belly tuck (the pouch blended over 30 mm, 4 mm higher). A shoulder-blade ridge on Mango and `cat_base`
  (`_hero_foreleg(blade=True)`): a faceted Gem about 2 cm above and 1 cm behind each scapula joint. Measured on the
  rest-pose mesh, the back rises 6-9 mm at 4-5 cm off the spine between z 8 and 15 cm and 1-2 mm at the spine, so
  the clay profile and three-quarter views show a blade plane with an edge behind it and a shallow groove between the
  blades. The ridge's vertices carry about 0.70 `scapula_*` weight (`LIMB_RULES`), so it rides the scapula when a
  pose moves that bone; the shipped poses barely move it, so in the game close-ups it reads only as a slightly
  fuller shoulder top. Cash keeps the cats3 shoulder: his build with the ridge fell back to a convex UV pack (1,238
  overlapping texels, 8% fewer px/cm).

## cats4: plush fighters, eyes that read, a lit gape (V2 brief)

Built on b55d97d. Judged in the game at 390 × 844 (DPR 1.5, `?capture=1&plan=attract|loss&seed=7`, seeking to fixed
beats) against art 01, 02, 03, 07 and 08, and in the lab (clay, silhouettes, poses). Numbers are measured on those
frames or on the shipped meshes; "by eye" marks a judgement from the images.

- **Mouth (c4-1).** *Flews:* in front of the commissure and outside |x| = 20 mm the cut runs down and out (slope 0.9,
  at most 9 mm deep: `anatomy.slot_drop_at`, landmarks `slot_drop`, `slot_fx0`, `slot_slope`), so the upper lip's
  sides hang over the lower lip; the painter, the jaw weights and the shape keys measure the lips from the same cut.
  *The fighters' commissure* sits 6 mm further forward and the cavity behind it is 4 mm narrower (`slot_w` 20.5 mm,
  the ramp 41-53 mm in front of the hinge instead of 35-47, `mouth_corner_*` moved with it; set in
  `_build_hero_body` for the plush fighters, `cat_base` keeps the cats3 mouth). *Paint:* the hero lip margin is
  0.7-1.8 mm of fur (2.8 mm before); the cut's walls under the flews are lit lip skin (`Regions.flews`: gum pink
  darkening toward the inner-lip colour at the outside, little AO) instead of the near-black lip colour; the end
  walls a wide jaw stretches into the gape's side panels are mostly gum pink with a darker fold along the middle;
  the gape is lighter (#9a4349) and darkens toward the throat from 6.4 to 2.6 cm in front of the hinge (7.2 to 3.4); the
  heroes' tongue is broader (13.0 mm half width, 10.8) and reaches 1 mm nearer the incisors. *Measured:* Mango's
  ajar mouth (jaw 3°) at 4.3 / 4.65 / 5.0 s: near-black pixels (V < 0.22) in the mouth box 559 / 619 / 738 →
  392 / 426 / 520, the dark run per column 6.1 / 6.7 / 6.7 → 4.7 / 4.9 / 5.1 px (longest 15 → 11). Cash's CHEWED
  OUT close-up (loss plan, 14.5 s, jaw 27°): gape 154 → 120 px wide (−22%), the lit share of its red (V > 0.45)
  9% → 31%, mean V of the red 0.267 → 0.375. By eye: the black bar is gone from the back of Mango's mouth line, which
  is now a short red slit, but the front of the gap still reads dark at 3°; Cash's gape is narrower and brighter,
  still redder and wider than art 03's pink one.
- **Eyes (c4-2).** Almond window 15.6 × 8.8 mm (15.0 × 8.0); lid shells with a 12° rest edge and a 10° pre-tilt (4°
  and 17°), so a given lid value shows more eye; the closed lid leaves about 1.4 mm² open at the corner tips (0.3
  before). Front-projected visible eye at an 18° lid tilt: lid 0 → 289 mm² (197 before), 0.40 → 158 (89),
  0.485 → 130 (68), 0.70 → 60 (23). Iris texture: the iris reaches 72° from the eye's forward pole (62°) and brightens
  toward its rim with only a thin dark limbal line (it darkened by 62% toward the limbus), around a fully black
  lens-shaped vertical slit; `paint.EYE_GLOW` Mango 0.34, Cash 0.50 (0.28 / 0.42). The catchlight (`eyes.ts`) is
  0.015-0.028 UV in radius (0.009-0.019) at strength 1.8 (1.3), 15° below the iris centre (it was 11° above, under
  the resting lids). Iris pixels at game framing, Mango / Cash: 1.93 s 282 / 128 → 537 / 347, 4.3 s 87 / 49 →
  163 / 147, 5.0 s 123 / 84 → 180 / 273; catchlight pixels next to Cash's iris 0 → 9 at 4.3 s, 0 → 6 at 5.0 s. The
  acting holds Cash's lids at 28-32.5° (0.48-0.56) through the duel and 37-40° (0.64-0.69) at 2.2 and 3.3 s,
  which leaves 104-131 and 60-79 of the 289 mm²; at 23° (0.40) he would show 158 mm².
- **Plush fighters (c4-3).** Mango and Cash only (`build_body(plush=True)`, `PLUSH` / `_pl` in `anatomy.py`; cats3
  values kept for `cat_base`, so the sleeper's curl contact does not move): a deeper, lower ribcage (its floor 11 mm
  lower) and brisket keel (6 mm lower, 4 mm forward), fuller waist and croup, the flank chisel moved out; scapula,
  shoulder, upper arm, triceps, elbow, forearm and wrist 6-14% thicker; a wider, fuller haunch and 8-11% thicker
  thigh, gaskin, calf, hock and metatarsus; an 8% thicker neck with a fuller scruff, throat and under-jowl; a larger
  chest ruff (radii 46 / 56 / 24 mm, 40 / 52 / 20.5) 4 mm further forward; broader cheek ruffs (art 01 and 08; Cash's
  set wider, Mango's fuller) and Cash's jowls 1.2 mm further out and 7% wider; a bigger tail plume (radii 31-57.5 mm, 30-49.5) whose volume
  grows toward the tip, with a longer, later-rounding end and fuller locks. Measured on the lab's black silhouettes
  (640 px wide): area +5-6% front, three-quarter and profile, +9% from the back; profile torso depth at the chest
  117 → 125 px (Mango), 117 → 128 (Cash), at mid-body 104 → 107. By eye: chunkier and less tubular at game framing
  (title, victory), but the torso still reads long against art 02 and 08.
- **Coats (c4-4).** Mango: stripe #5c3317 (#6c3e1c), the head markings at 0.64 of it (0.85) on a lighter head fur
  (`head_lift` 0.62, 0.55), the head fur 30% toward grey (`head_desat`; not the nose, ears, mouth, flews or pads),
  and broken leg and tail rings (`ring_break`: the ring phase wanders and fbm gaps open in them). Sleeper: base
  #8d887f, back #78736b, stripe #504b45 (#3e372f), the bars mixed at 0.58 with soft edges (0.16-0.84) and broken
  rings (`HERO_COATS["sleeper"]`). Measured on Mango's head at 4.3 s (fur mask hue 6-38°, S > 0.35): S 0.713 → 0.655
  (art 03 0.622); V contrast (p90 − p10) / (p90 + p10) 0.448 → 0.439 and luma contrast 0.409 → 0.433 (art 03 0.471 /
  0.507): the stripe contrast did not move into 0.47-0.57. The sleeper's body at 12 s: S 0.483 → 0.434 (art 07
  0.390), mean |dV/dx| 0.0218 → 0.0158 (softer bar edges); by eye still barred, closer to art 07's soft grey tabby.
- **Hackles (c4-5).** Blunt, combed-back mounds instead of blades (`parts.hackle_fins`): per tuft a five-point base ring
  under the skin, a full ring at 40% of the height, a narrower one at 78% and a short rounded top, each further
  back toward the tail (the top sits back by 0.85-1.15 of the height); 20% lower (Cash's crest at most 28.6 mm
  raised, Mango's 19.4); 16 vertices and 28 triangles a tuft, closed and outward-facing (Cash 30 tufts, 840
  triangles; Mango 24, 672). At rest they still fold inside the body. By eye in the lab at hackles 1
  (`view=poses`): a ragged ridge of swept-back fur with soft points instead of the row of tall black shards; small
  at phone size, and nothing drives `hackles` in the game yet (Known gaps).
- **Contact surfaces** (bind pose, a 1.5 mm surface sample of the body, mm; `cat_base` within 1.8 mm everywhere):

  | | Mango | Cash |
  |---|---|---|
  | paw soles (lowest point, 4 paws) | within 0.3 | within 0.3 |
  | cheeks round `socket_cheek_*` (largest \|x\|) | −1.5 / +0.9 | +3.7 / +4.1 |
  | chest floor (lowest point, z 10-19 cm) | −10.5 | −10.5 |
  | brisket front (z) | +3.9 | +5.1 |
  | belly (lowest point, z −10 to 5 cm) | −11.1 | −9.8 |
  | under the chin (z 23-30 cm) | −9.5 | −8.3 |
  | haunch half width | +5.2 | +5.7 |
  | the chain guide (Mango) | out 4.3 per side, lowest point 7.2 lower | |

- **Budgets.** Mango 14,180 triangles (13,732; body 11,672 with the tufts), Cash 14,348 (13,804), `cat_base` 11,008
  (unchanged); 7 triangle primitives each (plus Mango's hidden LINES guide); files 1.56 / 1.43 / 0.93 MB, all cat
  files 5.10 MB (5.00); the cat textures in the game scene 37 MB (no texture changed size). Body vertices 12,692 /
  13,043 / 9,736 (12,159 / 12,332 / 9,734): +4.4% and +5.8% on the fighters (the tufts, the flews' walls, the
  plush surface). The game scene at seed 7: 132,288 triangles (130,304), 44 draw calls (44). GPU-synced render
  time in headless Edge (ANGLE D3D11 on the desktop iGPU, 390 × 844 at DPR 1.5, 150 renders a beat at 0.6, 1.93
  and 4.3 s, four interleaved runs a build): mean of the per-beat medians 1.0 ms against 0.9 ms, with a
  run-to-run spread of 0.3-2.5 ms, so no measurable change; not measured on a phone. No new material or shader:
  the catchlight constants change inside the existing eye program. `HEAD_PROXY` regenerated (the commissure
  moved the jaw-weighted points), the rig contract unchanged (46 bones, same rest, same morph order).

## V2 cycle 2 (v2fixd): softer planes, painted fur, eyes that read

- **Zone-softened normals at load** (`src/render/cat/facets.ts`, `SOFTEN`, `softenBodyNormals`). The exported body
  normals are one normal per designed plane, so each plane shaded as a flat card ("cardboard boxes"). At load every
  hero body (the GLB asks for `cbFacet`) blends each vertex's plane normal toward the smooth normal of the welded
  surface (the area-weighted normals of the faces round that point that lie within 68° of the vertex's own normal,
  so the lips either side of the slot, the two faces of an ear rim and the folded hackle fins never bend each other):
  torso 0.82 (sternum, flanks, belly, haunches, scruff), limbs 0.70, paws 0.45, tail 0.62, head 0.50, the cheeks
  and jowls 0.88 (within 30 mm of `socket_cheek_*`, fading out by 62 mm), the brow over each eye 0.08 and the ears 0
  (they keep their chipped, notched planes). Positions, weights, morphs and UVs are the export's, so silhouettes,
  contacts, `HEAD_PROXY` and the rig contract do not move; the geometry is shared, so clones are softened once.
  `cbFacet` (0.2) still adds the deformed triangle's own normal on top. Measured on the shipped bodies (node, desktop
  CPU, not a phone): 11,004 of Mango's 12,692 body vertices turn by more than 1° (4,347 by more than 10°, mean 8.4°),
  Cash 11,455 of 13,043, `cat_base` 8,651 of 9,736; once per geometry at load, 56 / 15 / 12 ms (Mango's figure
  includes the first call's warm-up). In the clay turntable (one key light, inside the silhouette less 3 px) the
  pixels with a luminance step over 0.04 to a neighbour (the plane edges) fall from 18,972 to 13,555 on Mango (-29%)
  and from 19,493 to 14,614 on Cash (-25%).
- **Painted fur instead of flat bands** (`catlib/paint.py`, hero keys `stripe_flame`, `band_break`, `locks`,
  `white_flame`; Blender build of `--only base,mango,cash --dump_maps`, geometry, UVs, weights and morphs
  byte-identical to the shipped cats4 GLBs, only the coats change). Mango: every band edge (torso bands, leg rings,
  tail rings) is pushed up to 6.5 mm back and forth along the fur flow by streaks that change fast across it
  (`stroke_noise` at 85 / m, 4x along the flow), so the edges become combs of fur tips; the torso bands break into
  dashes where a 11 / m fbm dips (up to 50% weaker); the band edge smoothstep is softer (0.34-0.66, was 0.40-0.60);
  and fur locks (`locks`, clumps about 12 mm across and 4 cm long along the flow, ±12% value, 40% of that on the head)
  read at game framing, where the 2.3 mm hair strokes average out. Cash: fur locks at ±20% on the black and the
  white's edge broken into fur tips (`white_flame`, 0.22 at 85 / m). Sleeper: fur-tip bar edges (6 mm), broken bars
  (55%) and locks (±11%). The spectators' coats are unchanged. All procedural from the bakes (no image sources).
  Files: `mango.glb` 1,564,800 → 1,588,108 bytes, `cash.glb` 1,430,512 → 1,440,052, `cat_base.glb` 933,428 → 934,004,
  `coat_mango.jpg` 447,643 → 470,951, `coat_cash.jpg` 293,413 → 302,955, `coat_sleeper.jpg` 206,195 → 210,032
  (same sizes in pixels, so the same GPU memory); `coats.json` and every other coat byte-identical; `HEAD_PROXY`
  unchanged (`head_proxy.py --check`: the same points to within the file's 1 mm rounding). At game framing the black
  silhouettes in the lab are pixel-identical (0 of 740,610 pixels differ, Mango and Cash, turntable).
- **Pupils and catchlights that read** (`src/render/cat/eyes.ts`, `PUPIL`, `CATCHLIGHT`). The eye program now paints
  a wider pupil over the iris texture's slit: a lens 0.064 UV across at the centre (about 6.4 mm of arc on the
  15.8 mm eyeball, the texture's slit is 4 mm), pointed 0.088 UV above and below, that takes 96% of the iris colour
  and all of its glow; the catchlight is 0.020-0.034 UV in radius (0.015-0.028) at strength 2.6 (1.8). Measured at
  390 x 844 (v2win seed 7, 17000 ms, HOOD STOLEN, Cash facing the lens): 0 dark pupil pixels inside Cash's iris
  before, 6 after, with a white catchlight. In the duel (1640, 3400 ms) Cash's gaze turns more than 25° (0.07 UV)
  from the lens, so no painted pupil reaches the part of the eye the camera sees (a 0.14 UV debug pupil changed 3 of
  86 iris pixels): that half is the acting's eye and head aim, not the paint.

## V3: stocky street toms (CatBeef-V3 art 01, PROMPTS.md "Rebuild the silhouettes")

Built on e9c2f11 for every cat (Mango, Cash and `cat_base`). Judged in the cat lab (clay, front / three-quarter /
profile / back, and the face at 0° and −38°, 390 × 844 DPR 2) beside art 01, and in the game at 390 × 844 DPR 1.5.
All geometry is still procedural (SDF primitives in `catlib/anatomy.py`, no sculpts, scans or downloaded meshes).

- **Head set** (`catlib/headset.py`, new). The V3 head sits lower, a little further back and larger: after export a
  smooth space warp `W(p) = p + w(p)·((s − 1)(p − c) + D)` moves it, with `s` 1.10 about the middle of the skull `c`
  (0, 0.345, 0.245), then `D` 28 mm down and 6 mm back. Inside the head `w` = 1, so the warp is a similarity: the
  face, eyes, lids, teeth, whiskers, ears, the jaw hinge and every shape key keep their shapes and fit. Along the
  chest → head axis `w` falls (a smoothstep from 0.38 to 0.88 of the chest-to-V2-head distance) so the body, legs,
  shoulders and tail do not move and the neck between them shortens into a shallow taper (smallest Jacobian
  determinant 0.446, no fold). The anatomy, painter, parts, weights and morphs stay authored on the V2 joint frame:
  `cat_contract.json` holds the shipped (warped) rest positions and the build unwarps them (`authoring_contract`,
  `contract.authoring_joints()` for `repaint.py` and `hero_preview.py`). `warp_glb` rewrites POSITION and NORMAL of
  every mesh, the morph deltas (sparse accessors in place), the bone nodes, the inverse bind matrices and the chain
  guide, in pure numpy (0.3 s a GLB). Fifteen rest positions moved (see Contract deviations).
- **Body** (`_hero_torso`, `_hero_foreleg`, `_hero_hindleg`, `_hero_neck`; every cat, the plush split no longer
  applies to these parts): a broad deep ribcage (radii 88 × 99 × 118 mm, x y z), a low brisket keel, a fuller belly,
  pouch and croup, the back line carried over the shoulders, flank chisels further out; shaped forelegs, not tubes
  (a shoulder mass, triceps, a forearm bulge, a narrower wrist); heavier haunches and calves; big round paws (the paw
  mass 67 × 78 mm wide × long in front, 61 × 72 behind). Neck: a shorter, thicker taper with a scruff, throat and under-jowl fill;
  the chest ruff is one broad soft mass for every cat (the cats4 ruff kept as `RUFF_CATS4`).
- **Faces.** Jowls built rounder (`sdf.ROUND` at least 0.80 for them); a soft mass arches from the top of each jowl
  to under the outer ear base (Cash: "arch the cheek into the ear base"). Mango: round whisker pads melted into
  the face and a small round chin with the jaw bars of before (a receded chin showed the lower incisors). The ears
  are 8% shorter and 4% narrower before the 1.10 head scale (`EAR_SCALE`). Cash's LEFT ear notch is deeper (10.0 /
  7.2 mm bites, 7.4 / 5.8 before). Lids (`parts.LID_SHAPE`): Mango's scowl, a rest edge of 8° (12) and a pre-tilt
  of 15° (10) that drops the inner corner; Cash's lids carry a cool sheen band above the dark margin
  (`lid_sheen`, "lid contrast"). Cash's chin shadow: the bib's white stops on the throat (`_BIB_TOP` y 0.250-0.260
  in the authoring frame, 0.29-0.30 before), so black fur parts the white chin from the chest; the bib is broader
  over the broad chest (`_BIB_W`). The iris rim is a runtime change (`src/render/cat/eyes.ts` `IRIS_RIM`, cb64180: the iris colour and glow deepen
  to amber from 0.07 to 0.15 UV off the iris centre).
- **Chain guide.** Its loop centre moved to (0, 0.278, 0.140) (0.287, 0.152): the back runs over the withers and
  the sides over the shoulder blades at the base of the short neck. Measured on mango.glb: lowest point y 186.8 mm
  (193.3), 233.4 mm forward (220.4), loop length 576.8 mm (473.5; the chain keeps its link spacing, so it has more
  links round the thicker neck).
- **Soft shading at load** (`src/render/cat/facets.ts` `SOFTEN`, 5aea959; PROMPTS.md: "controlled planes on ears,
  cheek tufts and brow ... without faceted cheeks or tubular legs"). The zone blend toward the welded smooth normal
  rose for the torso (0.82 → 0.95), limbs (0.7 → 0.9), paws (0.45 → 0.66), tail (0.62 → 0.72), head (0.5 → 0.72)
  and cheeks (0.88 → 0.96); the ears stay at 0, the brow at 0.08, and a tuft mask (0.3) keeps the combed planes of
  the cheek ruffs. The cheek, brow and tuft masks are sized for the 1.10 head. By eye in the lab clay views: the
  chest, flanks, forelegs, cheeks and muzzle shade in gradients; the ears, the brow ridge and the silhouette's
  polygon edges still read as planes.
- **Atlas.** A body chart that folds over itself in the angle-based unwrap survives both packs (on the first V3
  Cash build, 2,442 texels: his right hind leg folded into the crotch and painted the white boot under the tail).
  `unwrap_atlas` now re-charts the body with flatter charts (`UV_RECHART_DEG` 68°, then 61°, against 75°) while the
  overlap stays above `UV_OVERLAP_MAX`; the report records `rechart_deg_overlap`. That cleared Mango (543 → 545 → 10
  texels; it ships the 61° pass) but not Cash (2,442 → 3,171 → 3,425): the heavy V3 haunches make a deep saddle
  of the crotch, and a chart grown across it from the right hind leg to the inside of the left folds. For the cats
  in `UV_MIDLINE_SPLIT` (Cash) no body chart crosses the midline behind the belly and below the croup
  (`atlas.MIDLINE_SPLIT`, z < −0.06 and y < 0.20 in the authoring frame).

Measured at rest (mm, e9c2f11 → V3; `captures/` scripts, not shipped):

| Measure | Mango | Cash | cat_base |
|---|---|---|---|
| Ear tip height | 431.6 → 405.9 | 433.0 → 409.5 | 431.9 → 406.2 |
| Head top (no ears) | 393.8 → 370.9 | 391.8 → 369.7 | 393.5 → 370.7 |
| Chin bottom (jaw) | 266.9 → 232.5 | 269.7 → 230.8 | 269.2 → 232.0 |
| Head width (y 0.24-0.40, z > 0.19) | 170.2 → 187.0 | 167.1 → 188.0 | 155.0 → 175.2 |
| Withers (midline, z 0.08-0.15) | 330.2 → 329.8 | 334.7 → 334.8 | 330.9 → 332.5 |
| Chest floor (midline, z 0.10-0.19) | 101.9 → 77.5 | 101.7 → 77.2 | 111.7 → 76.9 |
| Belly (midline, z −0.10-0.05) | 124.4 → 104.6 | 125.8 → 104.4 | 136.9 → 106.3 |
| Ribcage width (z −0.02-0.10) | 155.9 → 186.5 | 163.8 → 201.5 | 157.3 → 189.4 |
| Chest + shoulder width | 186.1 → 209.2 | 190.2 → 210.9 | 181.0 → 210.0 |
| Forepaw width / toe front z | 56.6 → 69.3 / 179.5 → 185.7 | 57.5 → 69.4 / 179.5 → 185.7 | 56.7 → 70.0 / 180.0 → 185.0 |
| Hind paw width / toe front z | 52.3 → 62.4 / −124.6 → −120.9 | 52.3 → 62.4 / −124.6 → −120.8 | 51.5 → 62.8 / −125.2 → −120.9 |
| Soles (lowest paw / foot point) | 0.3-0.6 → 0.0-0.1 | 0.3-0.7 → −0.2-0.1 | 0.1-0.6 → −0.2-0.1 |

**Contacts the integrators re-tune** (the joints below the neck, the paw sockets and the reach did not move):
every head socket and bone is 26-32 mm lower and up to 9 mm further back (table in Contract deviations), so
anything aimed at `socket_cheek_*`, `socket_mouth`, the eyes or the jaw (slap contact, hit sparks, the faces
probe, the head proxy) follows the contract; the toe fronts sit 5-6 mm (fore) and 4-5 mm (hind) further forward of
`socket_paw_*` / the feet and the paws are 11-13 mm wider; the chest is 24-35 mm deeper and 21-38 mm wider, so the
runtime chain colliders in `actor.ts` (neck r 45 mm, chest r 86 mm) sit inside the V3 fur in places; the sleeper
and spectators (`cat_base`) are heavier, so the sleeper's curl and the spectators' sits meet the hood and kerb with
the new belly. `HEAD_PROXY` (`src/render/cat/headProxy.ts`) is regenerated from the V3 GLBs.

**The readability e2e fails with V3** (it passes on the base at 360, 390 and 430): `e2e/readability.spec.ts` gates
a box of ±11% of the frame width around the head bone, and that bone is now 29.5 mm lower and 9 mm further back.
All three variants fail at all three sizes, each on one of two moments. Full screen and notch: at the finisher
release, Cash's head box ends 5.1 / 6.0 / 6.8 px from the right edge at 360 / 390 / 430 (base 11.7 / 13.2 / 14.8;
the gate is 8 px). Browser bars: Mango's duck at the dodge sits 16-20 px lower than on the base, so his head box
runs 5.8 / 9.2 / 1.4 px into the PERFECT DODGE callout, which crosses his chin. Cash's face stays whole in the
frame. The fix belongs to the fight framing (A), the callout placement (P2) or the test's head proxy (P1); raising
`HEAD_SET` here would undo the low head that art 01 asks for.

## Outputs (`public/assets/cats/`)

| File | Bytes | Contents |
|---|---|---|
| `mango.glb` | 1,604,812 | Orange mackerel tabby. Its own mesh and UVs, embedded 1536² coat, yellow-green iris (`#c8d43a`), `chain_guide` loop, hackle fins |
| `cash.glb` | 1,445,244 | Black tuxedo with a two-bite notch in the LEFT ear, a wedge skull, muzzle and brows. Its own mesh and UVs, embedded 1536² coat, yellow iris (`#f2c21a`), hackle fins |
| `cat_base.glb` | 949,472 | Shared mesh and rig for the sleeper and spectators (the hackles morph without fins). Embedded 512² copy of the sleeper coat |
| `coat_mango.jpg`, `coat_cash.jpg` | 483,137 / 305,147 | 1536² colour atlases (the same images are embedded in the hero GLBs) |
| `coat_sleeper.jpg` | 214,949 | 1024² sleeper atlas on `cat_base.glb`'s UV layout |
| `coat_brownTabby/black/calico/grey.jpg` | 70,135 / 35,894 / 69,316 / 49,907 | 512² atlases on `cat_base.glb`'s UV layout |
| `coats.json` | 1,632 | Manifest: `texture`, `size`, `iris` hex and `glb` per coat, plus `bounce` (see Materials) |

All cat files total 5.23 MB (V3; 5.17 MB before V3, cats2 3.69 MB). Mango holds 14,180 triangles: body 11,672, eyes 2 × 440,
lids 2 × 456, mouth 524, whiskers 192; Cash 14,348; the base mesh 11,008 (body 8,500); V3 kept every budget. The bodies have 12,937 / 13,278
/ 10,117 vertices (before V3 12,692 / 13,043 / 9,736; V2 12,159 / 12,332 / 9,734, cats2 5,907 / 6,269 / 4,787): every plane border splits its vertices for the plane normals. That is 7
triangle primitives per cat plus a hidden LINES guide on Mango, and 4 shadow-pass draws (body, lids, mouth).

## Rebuild

Run from the repo root, with the portable Blender outside the repo:

```sh
BL=../.cat-beef-tools/blender/blender-5.2.6-windows-x64/blender.exe
# full build (8 min for all three on a Ryzen AI 9 365: 478 s for the shipped build). Writes the GLBs, coats,
# coats.json and _build/report.json. CATBEEF_CATS_OUT=<dir> writes to a scratch folder
"$BL" -b --factory-startup --python-exit-code 1 -P assets-src/cats/build.py -- --only base,mango,cash --dump_maps
#   hero options: --profile hero|classic (every cat), --base_profile hero|classic (cat_base only),
#            --hero_tris 11000, --hero_res 1536, --hero_ss 1 (mango, cash), --base_tris 8500, --base_res 512,
#            --base_ss 2, --sleeper_res 1024 (cat_base), --hero_detail 0.40, --hero_w "body=0.02,face=0.45"
#            (HERO_DETAIL overrides), --hero_mesh designed|facets|planes, --soft_deg 8, --round 0.85,
#            --round_head 0.45, --round_head_cash 0.22, --tail_fluff 0.8, --facet 0.2 (cbFacet; 0.9 for facets);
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
| `poses`, `stress` | Jaw 35°, head roll 24°, ears back, lids closed + tilt, paw lifted, all morphs, hackles 1 (fins up, tail puffed), `smug_L` (left corner) |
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
| `&facet=<0..1>` | Override the bodies' runtime facet blend (`cbFacet`, shipped 0.2) |
| `&soft=0` | The export's plane normals, without the runtime's zone softening (`SOFTEN` in `src/render/cat/facets.ts`) |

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
     Hero: the lean body, the tufted tail tube, the chest and cheek ruffs (see above); the fighters' hackle fins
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
3. **Designed planes** (classic, `--hero_mesh planes`, and since cats3 the default hero mesh: `planes.design_planes`
   with its own zones, see Hero profile; `catlib/planes.py`, `catlib/facets.py`). The classic recipe:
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
   chroma subsampling bled their colours into the neighbouring fur charts as red or white slivers. The pack is
   concave unless `build.uv_overlap` finds islands nesting (see Hero profile). Mango: 46 charts (19 on the head),
   coverage 0.51, 9.6 px/cm on the body and 12.9 px/cm on the head per 1024 px of atlas (1.5× that in the 1536²
   coat); Cash 51 charts, 0.45, 8.8 and 11.8 px/cm; `cat_base` 47 charts, coverage 0.52, 10.0 and 13.5 px/cm (half
   that in its 512² coats, the same in the 1024² sleeper coat). The hackle fins are packed as their own islands.
   0 faces flipped after packing on all three (cats2: 8.4 / 11.3 px/cm on Mango).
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
   then the fin weights. There are 10 shape keys (`rig.MORPH_NAMES`, contract order).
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
  `brow_angry`, `brow_up`, `nose_wrinkle`, `hackles`, `smug_L` (`hackles` added after the first eight, whose order is
  unchanged, and `smug_L` after it). Every cat body carries all ten, so the cats share one morph count in the program
  cache.
- **Chain guide.** A LINES loop of 24 points, parented to bone `neck`, traced 10 mm out from the fur (437.4 mm
  round). At rest it spans y 0.201–0.329 and z 0.122–0.215, ±0.060 in x (cats2 0.199–0.326, 0.123–0.217, ±0.057). It
  is meant to be hidden and sampled.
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
11. **smug_L.** Drive `rig.morph('smug_L', w)` for Cash's smirk on the near side when he faces Mango (his left corner,
    +X); `smug` lifts the right corner. Nothing drives it yet.
12. **Hackles.** Drive `rig.morph('hackles', w)` with the fight stance (0 at rest, 1 in the arched face-off of art 02)
    instead of, or on top of, the bone-scale hackles in `tuning.ts` (`faceOff.hackles` scales the spine, `tailPuff`
    tail_1); the morph already puffs the tail, so a 1.32 tail scale on top of it doubles the puff.
13. **Lids (cats4).** Note 4's eye emissive is now iris × 0.28 on spectators, 0.34 on Mango and 0.50 on Cash
    (`paint.EYE_GLOW`). The bigger almond only reads if the acting opens it: hold Cash's duel lids at 0.40 (23°)
    or less outside blinks and short squint accents (now 0.48-0.56, 0.64-0.69 at 2.2 and 3.3 s); Mango's 0.30
    (17.4°) already shows about 190 of 289 mm². The slit pupil also needs the gaze near the opening's centre: the
    rival lock (`actor.ts`, `pose.eyeLimit` 34°, 40-44° in some actions) yaws Cash's eyes 30-44° toward Mango at
    1.93-5.0 s and pitches Mango's 17-29° down at 0.6 and 4.3-5.0 s (39° at 3.26 s; eye bone angles probed in the
    anim lab, attract plan, seed 7). The slit shows in the lab's forward-looking close-ups but not at game framing,
    where it sits at the nasal or lower edge of the opening or under the lid (judged from 2.5x crops). A smaller
    face-off clamp is the acting's call and is untested here.
14. **Mouth corner and chain (cats4).** The fighters' commissure moved 6 mm forward (`mouth_corner_*`, the smug and
    smug_L morphs follow it). Mango's thicker neck moved the chain guide 4.3 mm out on each side and its lowest point
    7.2 mm down; the chain follows the guide.

## Contract deviations

V3 moved fifteen rest positions with the head set (`catlib/headset.py`; names, parents, sockets, the 46 bones, the
morph list and every `cb_*` property unchanged; mm, e9c2f11 → V3): `neck` [0, 270, 170] → [0, 263.9, 167.7] (6.5);
`head` [0, 330, 215] → [0, 300.5, 206.0] (30.8); `jaw` [0, 313, 226] → [0, 281.8, 218.1] (32.2); `ear_L/R`
[±42, 385, 218] → [±46.2, 361.0, 209.3] (25.9); `eye_L/R` and `lid_L/R` [±32, 346, 276] → [±35.2, 318.1, 273.1]
(28.2); `whisker_L/R` [±22, 312, 302] → [±24.2, 280.7, 301.7] (31.4); `socket_cheek_L/R` [±58, 318, 262] →
[±63.8, 287.3, 257.7] (31.5); `socket_mouth` [0, 305, 300] → [0, 273.0, 299.5] (32.0); `socket_chain` [0, 235, 190]
→ [0, 232.0, 189.1] (3.1). Every other bone and socket (the spine, the legs, the paws and `socket_paw_*`, the tail)
is where it was. The `proportions` guidance follows the V3 head (`headWidth` 0.143, `earTipHeight` 0.395; 0.13 and
0.42 before). Measured with the definitions of the table below (one script for both builds, not shipped): ear tip 0.406 / 0.409 /
0.406, nose to rump 0.581 / 0.584 / 0.578, withers 0.328 / 0.330 / 0.329, head width 0.187 / 0.188 / 0.175 (Mango /
Cash / base; e9c2f11 0.432 / 0.433 / 0.432, 0.579 / 0.576 / 0.577, 0.328 / 0.335 / 0.331, 0.170 / 0.167 / 0.155).

V2 moved one rest position: the `jaw` bone, from [0, 0.305, 0.232] to [0, 0.313, 0.226] (8 mm up and 6 mm back, toward
the ear base; same name and parent; see V2 above). cats3: none to the bone names, hierarchy, rest positions or sockets, the mesh names or the first nine morph names; the morph
list gains `smug_L` after `hackles` (append-only and backwards compatible: a GLB without it still binds,
`CatRig.morph` ignores a missing name, and the actor reads the list from the contract). Mango's `chain_guide` is
re-traced (10 mm out instead of 6.8). The internal `mouth_corner_L` landmark moved (see Mouth); it is not part of the
contract. Measured at rest on the shipped bodies against the `proportions` guidance, both builds measured the same way
here (ear tip: the highest vertex in front of z 0.15; nose to rump: the nose tip to the rearmost midline point
0.12–0.22 m up; withers: the highest midline skin point within 1 cm of the upper-arm joints; head width: across the
head in front of the neck from y 0.26 to 0.40, cheek ruffs included):

| Measure | Contract | cats3 Mango / Cash / base | cats2 Mango / Cash |
|---|---|---|---|
| Ear tip height | 0.42 | 0.432 / 0.433 / 0.432 | 0.431 / 0.431 |
| Nose to rump | 0.575 | 0.548 / 0.581 / 0.569 | 0.546 / 0.554 |
| Withers skin line (midline) | 0.285 shoulder height | 0.329 / 0.328 / 0.330 | 0.331 / 0.331 |
| Head width including jowls and ruffs | 0.13 | 0.155 / 0.151 / 0.155 | 0.177 / 0.181 |

The withers sit higher than the shoulder joint because the neck and scruff blend over the shoulders. The heads are
wider than the contract on purpose (jowls and cheek ruffs), but narrower than cats2: the chunky ruffs sit closer than
the old lock plates. Cash's nose to rump grew because his fuller tail base now reaches below 0.22 m at the back (the
rearmost point moved from z −0.244 to −0.267) and his wedge nose sits 4.5 mm further forward; `cat_base` likewise.
The legs, the reach and the joint positions are unchanged, so every pose, IK target and the combat reach (`ARM_REACH`
in `actions.ts`, 0.172 m) still hold.

## Known gaps vs the concept art

- **Facet scale.** The plane medians sit inside the by-eye ranges of the table above on every zone (torso 8.0,
  limbs 4.3, head 2.9, face 0.8, paws 0.9 cm², judged against art 02, 08 and 12, not measured on the art), but the
  planes come from a clustering of the decimated surface, not from an artist's plane layout: their borders do not
  always follow the anatomy the way the concept's hand-cut planes do (muscle groups, the scapula, the cheek).
- **Coat pattern.** The stripes wrap the body and run as rings on the legs and the tail, the forehead M and cheek bars
  are painted, and the stripe edges break into strokes, but the flank bands are still bolder and more regular than
  art 02's, and the brushwork is finer than the planes, so at the combat lens the fur reads as painted rather than
  sculpted.
- **Mouth.** The growl (1.8–2.3 s) opens into a deep dark-red mouth with fangs and the tongue and no flat end wall,
  but its inside still reads as a few flat planes rather than art 03's lit, rounded pink interior (cats4: lighter and
  narrower, still redder and wider than the art). When the jaw is only ajar (Mango at 4.3 s) the back of the line is
  a short red slit now, but the front of the gap still reads dark-red at 3°. At rest the front view shows a thin red
  line through the 3 mm lip gap. Lip curl and a real commissure fold still need mouth geometry and weights.
- **Eyes under the acting's lids.** The eyes are bigger and brighter (cats4), but the duel holds Cash's lids at
  0.48-0.69 (28-40°), which hides 55-79% of the open eye; at 0.40 he would show 158 mm² (`actions.ts`, `tuning.ts`
  belong to the acting). The rival lock turns the eyes 30-44° (Cash, yaw) and 17-39° (Mango, pitch) off the opening's
  centre, so the slit pupil is not visible at game framing (note 13). The catchlight reads in 8x crops but is pale
  against the brighter iris: strength 3.0 was tried and looked the same as 1.8, so 1.8 ships.
- **Brisket in the finisher wind-up.** The pleat fan and the crease are gone (33 ms steps over 6.28–6.75 s); a dark
  triangle stays under the chest between the raised forelegs (down-facing planes the key does not reach).
- **Tails.** Soft tufted tubes now (no shards); art 02's tails are fuller and curl into a plume, and Cash's black
  tail reads as one dark mass with little fur detail against the dark set.
- **Cash's head.** Flatter on top with heavy brows, but the muzzle is still shorter than in art 08 and 12.
- **Mango's coat.** cats4 brought the head to S 0.655 at 4.3 s (0.713; art 03 0.622), but the head's stripe value
  contrast stays at 0.44 against the art's 0.47 (V, fur mask; luma 0.43 against 0.51): the planes' shading, not the
  marking colour, sets most of the head's value range at the combat lens.
- **Frame time.** The hero bodies have twice cats2's vertices (the plane normals split them): GPU-synced render time
  in the game scene rose from a median 2.8 ms to 3.75 ms on the desktop iGPU (four interleaved runs; ±0.7 ms run to
  run). Not measured on a phone.
- **Hackles.** The fins are in the GLBs and the morph raises them, but nothing drives `hackles` yet: the fight stance
  still uses the bone-scale hackles in `tuning.ts` (spine 1.035, tail puff 1.32).
- The rest stance is upright and level; the low, wide, menacing stances come from runtime poses (see the `concept`
  view).
- Under the stage's current cool fill, planes facing down or away from the key still read grey-brown on the heroes
  and dark on the spectators; notes 2 and 3 above fix most of it.
- The gold chain itself, poses, acting and VFX belong to the runtime.
