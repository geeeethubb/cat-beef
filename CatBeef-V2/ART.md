# Round the cats, keep the neighborhood angular

## Cash and Mango

Inspect src/render/cat/cast.ts and the Blender generators under assets-src. Check for debug skeleton fallbacks first. In a flat clay render compare front, three-quarter, side, and a phone-size black silhouette. Keep chipped ears, angular brows, cheek tufts, chunky chain and gritty coats.

- Cash's white muzzle reads like two separate blocks above a squared jaw. Shape a continuous short wedge from cheek to small triangular nose. Round the whisker pads, taper under the chin, tuck lower lip inside them. Rotate the mandible near the ear base. Add eyelids and a visible iris highlight against dark fur.
- Replace the straight neck-to-chest seam and jagged white bib with a curved chest and painted coat boundary. Use selective bevels and smooth normals on cheeks, sternum and ankle transitions. Keep intentional planes at ears and brow. Check deformation shading in the exported model.
- Mango needs a shoulder blade sliding under skin, a soft belly tuck, distinct rear hocks and a tail rooted in the pelvis. Round paws with toe grooves. Avoid a human fist and constant upright boxing stance. Drive reach from chest rotation, not lengthening limbs.
- In V1's tight exchange Mango's face can point away and both torsos leave the frame. Frame eyes, striking paw, defense and front feet through the entire decision. Keep the camera still during input. Use reverse shots only after scoring.
- For a miss, hold the extended paw in air for 130 ms. For a hit, make cheek contact, pause poses 35 ms, recoil shoulder then ears, delayed collar tick. Keep the simulation responsive. Give reduced-motion mode the same essential tells without camera shake.

## Hood contact • P0

Inspect revealSleeper in src/game/director.ts. Both rivals are deliberately set below the rear edge by 0.265 scene units. Paw targets use a separate edge height. That can read as sinking. Verify actual mesh intersections separately. Do not raise all cats by a single constant.

1. Capture standing, victory, transition, curled sleeper and peek at 0, 100, 250, 500 and 1200 ms from the cut. Inspect from the game camera, a debug side view and an unoccluded view. Include car spring motion.
2. Establish a single hood-local height query from the actual surface or a validated collision proxy. Transform paw soles, curled belly and chest contact markers through the same parent. Apply suspension once. Measure marker-to-surface signed gap where the hood actually exists. Ignore intentionally hidden bodies outside its footprint.
3. Put both rivals visibly outside opposite side edges with front paws resting on the lip. Frame the hood edge in front of their chests. Support their rear paws on a real lower surface. If infeasible, cut to both seated fully on the hood on either side of the sleeper. Never interpolate through the metal.
4. Fit the sleeper to its curled pose using belly and folded-paw support. Re-evaluate after animation and after replay seeking. Check at maximum suspension travel. Include before and after stills and minimum signed clearance in the handoff.
