# Texture provenance: Marlin Deli street set

Retrieved 2026-12-21 from the Poly Haven API (`api.polyhaven.com`) and the ambientCG API v2 (`ambientcg.com/api/v2/full_json`), with User-Agent `cat-beef-tools/1.0`. Only the 1K (1024 x 1024) JPG maps were kept. Every file is under 2,000,000 bytes. Poly Haven downloads were checked against the MD5 and byte size the API lists for each file.

## File naming

| File | Map | Colour space |
|---|---|---|
| `color.jpg` | base colour / albedo | sRGB |
| `normal.jpg` | tangent-space normal, OpenGL (+Y) convention | linear |
| `rough.jpg` | roughness | linear |
| `ao.jpg` | ambient occlusion (only when the source has one) | linear |
| `opacity.jpg` | alpha mask (chain-link fence only, see Deviations) | linear |

Source maps used: on Poly Haven, `Diffuse` (or colour variant `col1` for `book_pattern`), `nor_gl`, `Rough` and `AO`. On ambientCG, the `<id>_1K-JPG_Color`, `_NormalGL`, `_Roughness`, `_AmbientOcclusion` and `_Opacity` members of the `<id>_1K-JPG.zip` archive. These were not taken: displacement, metalness, DirectX normals, the ambientCG preview PNG, and the .blend, .mtlx, .usdc and .tres files. The zip archives stayed outside the repo.

## License verification

- **Poly Haven:** each asset page (`https://polyhaven.com/a/<id>`) carries JSON-LD with `"license":"https://creativecommons.org/publicdomain/zero/1.0/"` and `"copyrightNotice":"CC0 1.0 Universal - public domain dedication, no attribution required"`, plus a CC0 badge. The site license page (https://polyhaven.com/license) says "Our assets are all licensed as CC0". Checked for all five Poly Haven assets on 2026-12-21.
- **ambientCG:** each asset page (`https://ambientcg.com/view?id=<id>`) says "All assets are released under the Creative Commons CC0 license, making them free to use without attribution - even in commercial circumstances." The license page (https://docs.ambientcg.com/license/) names the "Creative Commons CC0 1.0 Universal License". Checked for all five ambientCG assets on 2026-12-21. The API has no per-asset license field, and the asset pages name no individual author. The site's imprint (https://docs.ambientcg.com/legal/) lists Lennart Demes as operator.

## Sets

| Surface | Folder | Source asset (id / name) | Author | Source URL | License | Files | Edits |
|---|---|---|---|---|---|---|---|
| Weathered red brick building | `brick_red/` | Poly Haven `red_brick` / Red Brick | Rob Tuytel | https://polyhaven.com/a/red_brick | CC0 1.0, verified on asset page | color, normal, rough, ao | none |
| Worn green canvas deli awning | `awning_canvas/` | Poly Haven `book_pattern` / Book Pattern (colour variant `col1`, olive green) | Rob Tuytel | https://polyhaven.com/a/book_pattern | CC0 1.0, verified on asset page | color, normal, rough, ao | none |
| Cracked asphalt street | `asphalt_cracked/` | Poly Haven `asphalt_02` / Asphalt 02 | Rob Tuytel | https://polyhaven.com/a/asphalt_02 | CC0 1.0, verified on asset page | color, normal, rough, ao | none |
| Cool grey concrete sidewalk (slabs with joints) | `sidewalk_concrete/` | ambientCG `PavingStones112` / Paving Stones 112 | ambientCG (no per-asset author credited) | https://ambientcg.com/view?id=PavingStones112 | CC0 1.0, verified on asset page | color, normal, rough, ao | `normal.jpg` re-encoded to fit the 2 MB cap (see Edits) |
| Curb and plain sidewalk concrete | `curb_concrete/` | Poly Haven `gravel_concrete_03` / Gravel Concrete 03 | Charlotte Baglioni | https://polyhaven.com/a/gravel_concrete_03 | CC0 1.0, verified on asset page | color, normal, rough, ao | none |
| Rusty dented sedan (dull brown/grey paint with rust) | `car_paint_rust/` | ambientCG `Metal025` / Metal 025 | ambientCG (no per-asset author credited) | https://ambientcg.com/view?id=Metal025 | CC0 1.0, verified on asset page | color, normal, rough (no AO offered) | none |
| Riveted painted steel elevated-train structure | `el_steel/` | Poly Haven `metal_plate_02` / Metal Plate 02 | Rob Tuytel | https://polyhaven.com/a/metal_plate_02 | CC0 1.0, verified on asset page | color, normal, rough, ao | none |
| Chain-link fence | `chainlink_fence/` | ambientCG `Fence003` / Fence 003 | ambientCG (no per-asset author credited) | https://ambientcg.com/view?id=Fence003 | CC0 1.0, verified on asset page | color, normal, rough, opacity (no AO offered) | none |
| Cardboard boxes | `cardboard/` | ambientCG `Cardboard004` / Cardboard 004 | ambientCG (no per-asset author credited) | https://ambientcg.com/view?id=Cardboard004 | CC0 1.0, verified on asset page | color, normal, rough (no AO offered) | none |
| Green plastic milk crate (optional) | `milk_crate_plastic/` | ambientCG `Plastic017B` / Plastic 017 B | ambientCG (no per-asset author credited) | https://ambientcg.com/view?id=Plastic017B | CC0 1.0, verified on asset page | color, normal, rough (no AO offered) | none |

Physical size of one tile, from source metadata: `red_brick` 1.4 m, `book_pattern` 0.3 m, `asphalt_02` 3.0 m, `gravel_concrete_03` 2.1 m, `metal_plate_02` 2.0 m. The ambientCG assets publish no size. `PavingStones112` shows 5 x 5 slabs per tile, so scale it to the slab size you want.

## Edits

- `sidewalk_concrete/normal.jpg`: ambientCG's `PavingStones112_1K-JPG_NormalGL.jpg` is 2,128,359 bytes, which is over the cap. It was re-encoded once with Pillow 13.0.0: decoded straight to YCbCr with no RGB round trip, then saved as JPEG at quality 99 with 4:4:4 sampling (no chroma subsampling) and an optimized Huffman table. The result is 1,905,738 bytes, with a PSNR of 47.7 dB (RGB average) against the source. Source sha256: `a2095fab61d196a649245de547240c16c027f8afbd9e514a5646baf309516c51`.
- Every other file is byte-identical to the source download.

## Deviations and gaps

- `sidewalk_concrete/` (ambientCG `PavingStones112`) was downloaded but no build uses it: the sidewalk atlas (`assets-src/street/tex/make_textures.py` `street_walk`) is cut from `curb_concrete`. It is therefore not committed; the downloaded copy is kept outside the repo in `../.cat-beef-tools/unused-textures/sidewalk_concrete/`. Its row and checksums stay below as the record of what was fetched.
- `chainlink_fence/opacity.jpg` was added beyond the requested map list (color, normal, rough, ao). The fence is an alpha-masked wire texture and cannot be used without the mask. Delete it if it is not wanted.
- ambientCG offers no AO map for `Metal025`, `Fence003`, `Cardboard004` or `Plastic017B`.
- Metalness maps exist for `Metal025` and `Fence003` but were not downloaded. Use constant metalness instead: about 1.0 for the fence wire, 0 for car paint and painted steel.
- Neither source has a CC0 riveted, painted, weathered steel texture. The only riveted one, ambientCG `MetalPlates001`, is clean silver sci-fi paneling. `el_steel` has plate seams and scraped paint but no rivet rows, so rivets need geometry or a custom normal detail.
- Neither source has a weathered green canvas awning texture. `awning_canvas` is an olive-green coarse plain-weave cotton, which is canvas weave, with light scuffs. Large-scale fading and grime, and the "MARLIN DELI" lettering, still need to be added.

## Alternates considered (not downloaded)

- Brick: ambientCG `Bricks082C` (red running bond with soot streaks, grimier), `Bricks059` (red with bright clean mortar).
- Sidewalk: Poly Haven `concrete_floor_worn_001` (plain worn grey slab).
- Sedan: ambientCG `PaintedMetal014` (grey paint with large chipped rust patches), `Metal021` (blue-grey steel with rust spots).
- El steel: ambientCG `MetalPlates013` (blue-grey plates with orange rust streaks).
- Fence: ambientCG `Fence004` (same mesh with a torn section, which repeats when tiled), `Fence006` (rusty).
- Cardboard: ambientCG `Cardboard002` (clean kraft).

## Files and checksums (sha256)

| File | Bytes | sha256 |
|---|---|---|
| brick_red/color.jpg | 766044 | 6dea3a2b5a3185ff48d299d182c405a9f787129d79677792db6de4afd81c47f6 |
| brick_red/normal.jpg | 1052038 | 99bd2c60dfdb02b011cc3551bd9ab51d9b0be2807e3ba8f7a53c8a4c945b2f87 |
| brick_red/rough.jpg | 178614 | 9bc9ece8264eb53d6f290bd2950ece5e462f83ce9e65b945fb1caf9972973ab9 |
| brick_red/ao.jpg | 749544 | cce94207a108753618c7b44fd8298eef0390764235529c8fbff3d92f2075d48b |
| awning_canvas/color.jpg | 357132 | 30661c007bd43e5fda5c11a8edb49e0949e19b1b55fdbe3baf7139fb3a0f8a70 |
| awning_canvas/normal.jpg | 178809 | db5d5a1e2bc68125857d3c0cc62502036a54168b646722892638b390ce0545d7 |
| awning_canvas/rough.jpg | 554891 | f6e0fa087ba7003ad5c3884e360303e71688d0bbb3d5e01f085bfffa976bee3a |
| awning_canvas/ao.jpg | 380439 | e630abb77cfb2a799a6c944bf47305fd7204b3811b7afaa843b448371ed85d9a |
| asphalt_cracked/color.jpg | 731707 | 1aa5ce99f58a625c71d48cfc3e68b65ca85ccb00f39e045c0a928608a0ea25ed |
| asphalt_cracked/normal.jpg | 1240122 | 42a1c381b53204e83a982db2864479a30bc127bbdeebb1006f8ee51bff099df3 |
| asphalt_cracked/rough.jpg | 544032 | 70ba3edc65525eb4dc366cf010ca7ae0bd34e0251ff0225c2dad627a873d0712 |
| asphalt_cracked/ao.jpg | 533336 | c7397b4187c53203592c68d1d52ce92cc42981c2154b15b9a685f2b5205a260d |
| sidewalk_concrete/color.jpg | 1611909 | e246deec461385baa047874cbe20b810d75e2d68e93684801af23cc9d0ec7bb8 |
| sidewalk_concrete/normal.jpg | 1905738 | 52984b4c39b4a7df0f77ab7923a60a91653776160ccd249188c0bd8c9a651dfe |
| sidewalk_concrete/rough.jpg | 572596 | 74b1647d9dfdb91d02f109df56a27d2f958b32e309339dea573a8e89d2648d0e |
| sidewalk_concrete/ao.jpg | 709501 | 354de583111a8ce8153406238bcb0c1dae7b983fb0a6bf0781a8fa3633a9d70c |
| curb_concrete/color.jpg | 858933 | ba89e69d3eaf9e4568d5ae62171f042d1ca20f8b500e1d7ff293a99fb4e7cb8d |
| curb_concrete/normal.jpg | 790467 | a2340aa024cd6c0cf8779eddabcf859effd52303073848225e654d106279accc |
| curb_concrete/rough.jpg | 355734 | e285f57403a21a39ee5ee00eb91e01dc1de43b2601f5fcec1e5a247f40a6f603 |
| curb_concrete/ao.jpg | 455932 | 20ed164ea60a78db48122d6af10fe6e925e9905fa71c70f9dda71cdcfa1c0b04 |
| car_paint_rust/color.jpg | 1556657 | f60f562d478d26a0918feecd498a444524ed91bfa9cea8af44d6ae1ae4a82740 |
| car_paint_rust/normal.jpg | 1489009 | 9708277c9ac521ab4b7fcc63444e55f47ea626d9760dcc4032d4e42c09b5a516 |
| car_paint_rust/rough.jpg | 759379 | 2abf9250101e52e73b87538e3a5c32bc82b18cdde5a31b1dbdaec0ef60ef5d1a |
| el_steel/color.jpg | 625917 | 6e80877d0e9d5973d96298c6091df7ace906b0a6760afc4f3592e4855f3f1d4c |
| el_steel/normal.jpg | 183264 | 58736fbb8aa4fc6690cf8152b174db65caf22a766375b625fb0087e1bc955bc7 |
| el_steel/rough.jpg | 911772 | 73a6bd6393f6de7be42058584c2d382f2a3e9148ceabc2d02e748e2c860e74d1 |
| el_steel/ao.jpg | 208277 | 031142984b8deb259203d1998e737de37ee571833ae80e5c05e0add3c5b2b86e |
| chainlink_fence/color.jpg | 1159871 | 15c0a68b7cd73b09c644118858f6834bf1c4f552edbd27ec4fc5aa1a4a4249d3 |
| chainlink_fence/normal.jpg | 1209320 | 009c0fc00c6a68ca7cbd93f9c51b254efd975a1344e99968014023502b9bfbec |
| chainlink_fence/rough.jpg | 655973 | 8b68aef8eab3011db7dd6210bc1353cb80665f7719e361fcf03bdd46d42d054d |
| chainlink_fence/opacity.jpg | 479339 | abd67c25d473e8101c2a867dfbd959d6361c4653b7839f2f8eb84cc96cfbd80f |
| cardboard/color.jpg | 1156430 | 21236a873daeff5b25c772d38e785aee5d876bf75d037c5cec6d6c863bb7b462 |
| cardboard/normal.jpg | 1179100 | 4313f2e3bd777b4bc8ae784b92a3dfaa40dc5abe4a0c905a4f5d80af028090a3 |
| cardboard/rough.jpg | 584398 | 515890f1f69ea9c49c55810f808c5b460a9733601c893b5b6705fda216479787 |
| milk_crate_plastic/color.jpg | 592367 | b6b5a801a4bfeb5a2601a0373895a22e5c346af948f57f1dcb8bddfa0bdaea90 |
| milk_crate_plastic/normal.jpg | 1058456 | 0db5867e3aeee1d86ada0e146e0d35d5b1cf919e88606aed94f950a7e7cb6a06 |
| milk_crate_plastic/rough.jpg | 607380 | 1239115048da49f8d7853ea44e7f0c5b35db1da5d7419896a71f8b891f2552de |
