# Cat Beef: status at handoff

Branch `claude/cat-beef`. Build commit **729540b** (pushed and verified on GitHub). This page records the state of the first Marlin Deli encounter on 22 December, the evidence behind it and what is still missing. The full review history is in [REVIEW.md](REVIEW.md).

## Play it

    npm install
    npm run dev          # http://localhost:5173, a portrait column on a desktop
    npm run dev:phone    # serves on your LAN: open the printed Network address on a phone

The round starts in motion: tap once on the title. Touch and keyboard controls are listed in the [README](../README.md). On a desktop, use the browser's device toolbar (390x844, touch) to get the phone layout.

## What works

- **The full encounter, playable start to finish.** Title reel, then a 20 s duel on the sedan hood: hold to growl while Cash chews, swipe on the tell, two-tap counter, hold-release finisher. Then the KO into the boxes, the victory, the sleeper stealing the hood (HOOD STOLEN), the result and tap to rematch.
  - The loss (CHEWED OUT), time-up and tie endings also play.
  - The instant replay plays and can be skipped.
- **Rules from GAME.md and combat.mjs**, unchanged. The sim is deterministic on a seeded clock and separate from rendering, input and sound.
- **Characters and set.** Original faceted cats built by headless Blender scripts: rigged, with painted textures and facial morphs. The street set has baked lighting. Every imported texture has its source and licence in `assets-src/textures/PROVENANCE.md`.
- **Acting.** Every action has an authored clip: the chew, the tell freeze, the strike, the duck, the counters, the finisher, the KO arc, and spectator reactions. Mango's gold chain is a closed verlet loop that swings.
- **Audio.** Procedural sound scheduled from game events, with LAWULAWU as the signature cue. Audio unlocks on the first tap; mute is available.
- **Phone support.**
  - Safe areas and dynamic viewport height; pointer capture with keyboard equivalents.
  - Pause on visibility loss and reduced motion; a lefty mirror.
  - Pixel ratio capped at 1.5, with dynamic resolution.
  - A loading poster paints within a second.
- **Checks.**
  - `node --test`: 264 of 264 pass.
  - The typecheck is clean.
  - The Playwright phone suite (`npm run e2e`): 208 of 208 pass (at cd1977c; later changes are docs and one CSS rule). It covers timing boundaries, late input, gestures, pause, restart, replay, face clipping and HUD overlap at 360/390/430 px wide, and 30/60/120 Hz.

## Evidence (attached to the handoff message; not in Git)

The full set is regenerated with `node tools/review-pack.mjs --label <name>` (writes `captures/review/<name>/`):
- `round.mp4`: the whole seed-7 round at 1x with sound.
- `counters_quarter.mp4`: dodge to finisher at quarter speed.
- `beats_sheet.png`: 17 stills, one per major action.
- `compare_sheet.png`: concept art against the same beat in the game.

## Quality assessment

Independent cycle 2 review: four reviewers (art, animation, play, performance), each checked by an adversarial verifier against rendered frames, recordings and the concept PNGs. Verified score **51 / 100** on build f9b5ddb (cycle 1: 45.5). The target is 85. The current build adds performance work and a chain fix on top of f9b5ddb but has not been re-scored.

| Category | Score | Evidence in one line |
|---|---:|---|
| Art direction | 10 / 20 | Cats read as designed characters and the victory shot sits in front of the deli. But the most-seen lens shows the car's seats and the El instead of the deli, the golden hour reads grey, and the hits have no impact effects. |
| Acting | 8 / 20 | The chew, the tell freeze and the KO arc read. None of Mango's three hits shows Cash's face reacting, the dodge never reads as a whiff, and the KO hangs then crams. |
| Responsiveness | 11 / 15 | The sim moves Mango within one step of every input; the growl, dodge and finisher press sound on the input. The counter tap is silent until contact, about 160 ms after the press. |
| Humor | 7 / 15 | The tell silence and HOOD STOLEN are the jokes that land. The chew reads as a yowl rather than gum, and HOOD STOLEN has no discovery beat. |
| Replay | 4 / 10 | Rematch takes 36-116 ms. An honest reactor wins 400 of 400 seeds, so there is no difficulty curve, and blind rhythms also win (see the decision below). |
| Audio | 7 / 10 | LAWULAWU and the tell drop-out are strong. On a phone speaker the hits sit under the talk. |
| Performance | 2 / 5 | No shader compiles mid-fight; rematch memory is flat. Under 4x CPU throttling, a stand-in for a phone, the first 12 s run at 28-38 fps (median 36). The first round has HUD first-display stalls, and textures use 141-158 MB. |
| Short-form readability | 2 / 5 | With the sound off, the chew reads as yelling and the hits are small. |

**Release blockers:** none found. No clipped faces at 360, 390 or 430 px. Touch works in emulation. Restart is reliable in the suite.

**Not tested:**
- A real phone: every measurement is headless Microsoft Edge on a Windows desktop (AMD Radeon 880M) with phone emulation and CPU throttling.
- Touch-to-photon latency.
- Real 120 Hz and 30 Hz displays.
- Thermal throttling.
- iOS audio interruptions.
- A real phone speaker.

## A decision for you: should flinching cost something?

GAME.md says to ignore pre-swipes. Two consequences of that rule:
- A blind swipe every 1.45-1.75 s, or stalling once ahead, beats Cash in 198-200 of 200 seeds without watching his mouth.
- A player who reacts honestly to the tell wins every round, nearly always by KO in the first exchange.

Any fix changes the rules, so I left it to you. Options:
1. A flinch costs a little nerve.
2. Cash taunts and speeds up after a flinch.
3. A flinch locks the dodge for about 300 ms.
4. The tell timing tightens as the round goes on.

## Remaining limitations

- **Creative gaps against the concepts.**
  - The combat lens backdrop is not the deli.
  - The sky and midtones are grey and bright rather than golden.
  - The hits have no comic impact language.
  - Cash's face is turned away at Mango's hits.
  - The face-off reads as a greeting.
  - The KO is not concept 06's money shot.
  - The sleeper is a stretched loaf, not a tight curl.
  - Mango's head paint is blotchy.
  - The newspaper prop's text is mirrored.
- **Technical.**
  - The first load is 11.2 MiB, about 9.6 s to the first game frame on LTE; the poster shows within a second.
  - The game is CPU-bound on phone-class hardware.
  - Nothing handles a WebGL context loss.
  - On slow phones, input delivery delay counts against the 40 ms grace, so the late edge of the dodge window is stricter than intended (measured, unchanged).

## In progress at handoff

Parallel fix tracks, each in its own worktree with an independent verifier, merged only after review:
- Acting follow-ups: no head-into-head contact, input clips that move on the first frame, Cash's struck face to the lens, whiskers, an open-close chew.
- Camera and light: the KO landing frame, the loss result, the tell rim light, MARLIN DELI legibility, the sleeper shot.
- HUD and audio: callouts clear of prompts, the tell giving nothing away in the HUD, the finisher widget stall, a growl press sound, a REPLAY badge.
- Mango's coat paint, the hood dent and the newspaper.
- Comic impact effects: impact stars, the finisher's gold swoosh and sparks, swipe motion lines, dust.
- A second performance pass: no rendering while paused, a 120 Hz cap, context-loss recovery, GPU-aware resolution, smaller catch-up stalls, texture memory.

## Recommended next priorities

1. Make the four most-seen seconds match concepts 01-05:
   - the deli behind the fighters, golden light, a rim on both silhouettes;
   - Cash's face readable at every hit, with impact stars;
   - a dodge that visibly whiffs over Mango.
2. Stage the KO as concept 06: Mango's follow-through, Cash's face to the lens, a face-up box crash, BEEF SETTLED on the launch.
3. Decide the flinch cost and add a difficulty curve, so the rematch has a reason.
4. Play on a real phone: latency, speaker loudness of the hits, and frame pacing in the action beats.
5. A gum chew that reads with the sound off, and a HOOD STOLEN discovery beat.
