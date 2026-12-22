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
