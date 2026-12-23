# Claude Code • three passes, one duel

## 1. Make every press legible

Inspect src/game/app.ts, src/sim/pads.ts, src/sim/beginner.ts, combat.mjs, the V2 HUD and the active animation director. Preserve the repeat-Duck commit. Separate three events with independent evidence: button received input, Mango moves, defense succeeds. In a dev-only ring buffer record monotonic press time, phase, verb, ruling, animation request and first rendered pose. Do not log personal data.

Make the entire visible pad clickable including the bevel; keep the slant decorative over a rectangular hit area. Provide a pressed state on the next paint, visible even if the button is released before that paint. Start a small ear tuck and shoulder compression on each new Duck. When already down, give a tiny renewed compression without snapping upright. A second Duck in reply must preserve Bap and must never award a second dodge. In reduced motion retain all essential pose changes. Ensure visual clips do not mask a valid second dodge. Treat a hold as one press and cancel on blur. Keep accessible buttons and keyboard parity.

Simplify the language. Guard forward means wait, paw drawn back means DUCK, missed paw means BAP. Use one cue at a time. Drop the old Too early message when a new valid warning starts. Replace ambiguous Wobbly notices. Test short, rapid taps and two thumbs. Never make a correct fresh press fail because it followed a bad one. Run the test matrix before altering timing.

## 2. Rebuild the silhouettes

Use 01 for form and expression. The illustrated fur is aspirational. Keep the original gritty angular city and use controlled planes on ears, cheek tufts and brow. No literal bubblegum. Keep the chain closed. Work in the actual Blender source and exported rig, not a 2D cutout. Inspect neutral clay renders at front, side and three-quarter, then shaded at 300 px wide.

Mango: bring the head down between the shoulder blades, build a shallow neck taper and broad chest, round the cheek pads into the face, define small chin and eyelids. The collar rides the shoulder line. Cash: break the white muzzle from the chest with a visible chin shadow, add iris rim and lid contrast, arch the cheek into the ear base. Shift weight to the planted leg before reaching. Solve contact by sliding the scapula and shifting the pelvis. No rubber arms. Preserve planted paws through the jaw roll.

Compare neutral, chew, guard, windup, duck, strike, recoil and settle. For 02, get both fighters inside the camera at once and show the empty gap above Mango's ears. Keep both eyes and front paws clear of UI. Use a fixed lens during decisions. For 03, seat both cats on top of the hood, use pose-specific paw and belly anchors, one grounded shadow per contact and a single result banner. Recheck under suspension and replay. Preserve imaginary chewing, the silent tell and a believable flinch. Keep the low-poly attitude without faceted cheeks or tubular legs.

## 3. Make the rematch feel earned

Cash's missed paw hangs for a beat. Mango glances up before the Bap. On a big hit, one spectator ducks late. On victory both cats glare at the tiny sleeper, then at each other. Make these beats interruptible. Offer one optional skill goal like “Two clean dodges”. Never require a streak or delay exit.

Verify the live voice asset and fallback. Compare dry, uncut feline vocal to current voice at matching loudness. Do not add wet mouth samples. Report honestly whether listening was possible.

Play ten real rounds through normal inputs. Capture the same baseline and revised poses. Run all repo tests and the production build. Include a short before/after clip, evidence for each remaining issue and the exact revision and branch. Use the existing save workflow for reviewed code only. Do not upload raw captures, credentials or the reference kit to the game bundle.
