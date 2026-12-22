# Review log

Independent review cycles of the first encounter (Marlin Deli). Each cycle renders a deterministic review pack of the current build (`node tools/review-pack.mjs --label <cycle>`): beat stills, side-by-side comparisons with the concept art, the whole round as video, a quarter-speed cut of the counters, and frame timings. Four reviewers then score the build separately, each through a different lens: art, animation, play and performance. A separate verifier checks every finding and every score against fresh captures, and tries to refute them.

Scores use the AGENTS.md sign-off rubric. A score the verifier corrected is shown with the correction. "Untested" means nobody measured it; no score is guessed. Evidence paths point into `captures/review/<cycle>/`. Those folders are git-ignored (renders stay out of Git), so the files exist only on the build machine.

## Cycle 1: build aa2170a (the first playable round)

| Category | Max | Score | Verifier |
|---|---:|---:|---|
| Art direction | 20 | 8 | upheld |
| Acting | 20 | 7 | upheld |
| Responsiveness | 15 | 10 | raised to 11 |
| Humor | 15 | 7 | lowered to 6 (the KO had been credited, but Cash's face never reads in it) |
| Replay | 10 | 4 | upheld |
| Audio | 10 | 6 | upheld |
| Performance | 5 | 1.5 | upheld |
| Short-form readability | 5 | 2 | upheld |
| **Total** | **100** | **45.5** | target 85 |

**Release blockers.** These block release whatever the score.
- **Clipped faces at the payoffs.**
  - The KO cut pushes Cash's head past the right edge. His launch then swings his head 31.6 cm into the sedan hood for about a quarter second. He reads as white rubble at the box landing.
  - The loss result pushes in until Cash's head leaves the left edge, at every phone size tested (375x667 to 430x932).

**Highest-impact weaknesses** (each confirmed by its verifier unless marked otherwise):
- **The core joke is invisible.**
  - Cash's gum chew is the tell players are meant to watch. From the combat lens it is a 2-4 px sliver: his head pitches down, crown to the lens, for the last ~1.1 s before each tell.
  - The HUD growl ring disappears exactly when the tell starts, so a muted player can watch the ring instead of the mouth.
- **Blind flick-mashing wins.** A bot flicking every 180-450 ms won 200 of 200 seeds without reading the chew.
- **The post-KO flow.**
  - An excited tap during the box crash starts a rematch and skips BEEF SETTLED and the HOOD STOLEN sleeper reveal.
  - The instant replay can't be skipped and isn't labelled.
- **The set doesn't read as the Marlin Deli.**
  - The awning text never reads and the train appears in 0 of 17 beats.
  - Blacks crush to luma 0.000-0.008 at the 5th percentile, against 0.05-0.09 in the concepts.
  - 36-47% of every frame is featureless (4-26% in the concepts).
- **The exchange reads as mutual shoving.**
  - Cash's whiffed paw hung ~860 ms inside Mango's silhouette. This was fixed in aa2170a, mid-review.
  - The second counter slap lands on Cash's hidden far cheek.
  - Forelegs stretch 23-40%, which breaks GAME.md's plausible reach.
- **Phone performance.**
  - Throttled to phone-class CPU speeds, the round runs at 32-47 fps. Off-screen spectators and the shadow pass take most of the frame.
  - The title tap freezes up to 0.6 s while audio is synthesized on the main thread.
  - The page stays black for 12 s on LTE (10.7 MiB, no loading screen).
  - Texture memory is about 131 MB.
  - Replay blocks for up to 5.7 s.
  - Dynamic resolution never recovers at 60 Hz.
- **Audio.** On a phone speaker the player's own slaps are the quietest sounds: 2-11 dB under their reactions. No sound plays at the press.

**Strengths the reviewers credited:**
- **The tell silence.** The chew cuts on the beat, about 19 dB down in 10-20 ms. The verifier called it the best comic beat in the game.
- **The LAWU chew.** It works as a signature sound.
- **The HUD and title lockup.** Both are nearly exact to the concepts.
- **Readable silhouettes.** The coats, the gold chain and the sedan read instantly.
- **The victory portrait.**
- **Instant rematch.** It takes about 520 ms.
- **Responsiveness.** Every input changes the scene on the first rendered frame.
- **Reliability and screen limits.**
  - Restart was reliable over ten rematches.
  - Pause, audio unlock and safe areas worked in every run.
  - The pixel-ratio cap works.

**Untested in cycle 1:**
- Any real phone. Every timing is headless Edge with CPU throttling on a desktop iGPU.
- Touch-to-photon latency.
- 120 Hz and 30 Hz displays.
- Thermal throttling.
- iOS audio interruptions.
- A real phone speaker.

**Fixes started after cycle 1:** four parallel tracks, each checked by its own adversarial verifier before merge.
- **Camera and light:** KO and loss framing, the chew lens, exposure.
- **Acting:** KO arc, chew staging, stances, the double counter, pops, reach.
- **Game flow:** the masher, the post-KO flow and replay skip, attract variety, slap loudness, the health bar.
- **Performance:** spectator culling and shadows, the loading screen, audio synthesis off the main thread, shader precompile.

## Cycle 2: build f9b5ddb (the cycle 1 camera, acting and flow fixes merged)

| Category | Max | Score | Verifier |
|---|---:|---:|---|
| Art direction | 20 | 11 | lowered to 10 |
| Acting | 20 | 9 | lowered to 8 (none of Mango's three hits shows Cash's face reacting) |
| Responsiveness | 15 | 11 | upheld |
| Humor | 15 | 8 | lowered to 7 |
| Replay | 10 | 5 | lowered to 4 (an honest reactor wins 400 of 400 seeds: no difficulty curve) |
| Audio | 10 | 7 | upheld |
| Performance | 5 | 2 | upheld |
| Short-form readability | 5 | 3 | lowered to 2 (the chew reads as yelling with the sound off) |
| **Total** | **100** | **51** | target 85 (verified scores) |

**Release blockers:** none found. The phone suite's face-clipping gate passes at 360, 390 and 430 px wide.

**Fixed since cycle 1** (each confirmed by a verifier):
- **The KO launch.** It is one clean arc, with no pass through the hood and no second launch. Cash's shocked face stays in frame through the hit and the launch.
- **The chew and tell lens.** It is a tight two-shot. Cash's jaw opens 3/4 to the lens and snaps shut at the tell.
- **The loss result.** Cash's gloating face reads.
- **Post-KO flow.** An excited tap no longer skips the payoff, and the replay can be skipped.
- **The title reel.** It rotates win, flinch, tie, sleeper and loss.
- **Exposure.** Crushed blacks are gone.
- **Foreleg reach.** It is plausible, at most 1.09x rest length.
- **Fast mashing.** It no longer wins.

**Highest-impact weaknesses** (confirmed unless marked):
- **No impact language.** The counter slaps and BIG SLAP land as a paw resting on a face. There is no impact star, smear or dust, which concepts 04-06 all show.
- **The most-seen lens shows the car, not the deli.**
  - Beats 01-06 (about 1.0-6.3 s of every round) frame the sedan's own seats through a near-invisible windshield, the El underside, a flat grey tower and a flat mauve sky.
  - Golden hour reads grey: sky red-minus-blue is 21-32 against the concepts' 51-68.
  - Scene midtones are 30-45% brighter than the concepts (partly confirmed).
- **The KO climax.**
  - Mango is out of frame for about 1.6 s.
  - Cash hangs in one upright pose for about 0.65 s, then the flip and crash are crammed into 400 ms.
  - He lands buried in a box.
- **The hits hide Cash's face.**
  - Counter 1, counter 2 and the finisher contact all turn his face 83-116° from the lens.
  - On counter 1 his own paw covers his muzzle.
- **The dodge never reads.** Cash's whiff is cut off by the counter, or comes to rest on Mango's ear. This also happens with a human-timed tap 200 ms after the dodge.
- **The core joke still reads as a yowl.** The chew has the same wide, fanged shape as Mango's growl, and the jaw stays open from 1.47 to 3.27 s (partly confirmed).
- **Mango, the hero, looks crumpled.** His head paint is blotchy next to Cash's clean planes, and the cause is the coat painter's per-facet jitter and mottle, not the mesh. His chain sinks into his neck when he rears.
- **Blind play still wins.** A blind swipe rhythm every 1.45-1.75 s wins 198-200 of 200 seeds, and so does stalling once ahead, because a flinch only makes Cash keep chewing and costs nothing. This needs a design decision from Zuyu (docs/STATUS.md at handoff).
- **HOOD STOLEN** is a hard cut with no discovery beat and no audible punchline.
- **Performance.**
  - First load on LTE was a 15.8 s black screen. The loading poster merged after this build.
  - Frames are CPU-bound at phone-class speeds, and dynamic resolution still falls to its floor.
  - A fresh browser's first round has 6-9 HUD first-display stalls of 52-250 ms.
  - Texture memory is 141-158 MB.
  - Nothing handles a WebGL context loss.
  - The driver fix 9425a92 judges input at the time it is handled. On slow phones the whole delivery delay (76-86 ms median) counts against the 40 ms grace, so late-window swipes can be judged late.

**Strengths the reviewers credited:**
- The tell silence: the la-wu chops to -42 dB within 10 ms.
- LAWULAWU as a signature sound.
- The HUD, nearly 1:1 with the concepts.
- Cash's faceted design.
- The victory sit in front of the deli.
- Responsiveness: the sim moves Mango within one step of each input.
- No shader compiles after the title tap.
- Rematch: 36-116 ms, flat memory over 10 rematches.
- Correct pause.

**Untested in cycle 2:** any real phone, touch-to-photon latency, 120 Hz and 30 Hz displays, thermal throttling, iOS audio interruptions, a real phone speaker, the loss-round acting, reduced-motion acting and the left-handed mirror.

**Fixes started after cycle 2:**
- **Merged:** performance work (culling, blob shadows, merged parts, loading poster, precompile), plus a fix for a chain that culling had tangled.
- **Running:**
  - Follow-up tracks for the acting regressions, camera and HUD/audio.
  - An art pass on Mango's paint, the hood dent and the newspaper.
  - An impact effects layer.
  - A second performance track.
- **Queued for the next round:**
  - The deli backdrop and warm sky.
  - Hits that show Cash's face, and a readable dodge.
  - A chew that reads as gum.
  - The KO staging.
  - The HOOD STOLEN punchline.
