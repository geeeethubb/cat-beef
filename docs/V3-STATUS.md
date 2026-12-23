# V3 status

V3 follows the kit in `CatBeef-V3/` (START-HERE.md and PROMPTS.md: make every press legible, rebuild the silhouettes, make the rematch feel earned). Zuyu decided two things on 23 December 2026:

- **The repeat-Duck rule** from 8ff159c. DUCK always responds, and every fresh DUCK in a warning can dodge. There is no hidden cooldown.
- **Mashing:** "its fine for spamming to win cuz cats spam during a real fight anyways. U can make the other cat fight faster and more aggressively too". So there are no lockouts, and Cash got faster instead.

## Stage A checkpoint

**Base:** a54d186 (8ff159c and the V3 kit), plus 20 commits salvaged from the stopped V2 review cycle 3.

**How it was built:** six builders worked in parallel, followed by one merge. The checkpoint holds 37 builder commits, 3 merge fixes, the play harness (10 commits) and this page.

### What changed

**Rules and tempo** (combat.mjs, src/tuning.ts, GAME.md "V3 tempo, decided for Zuyu")

- No lockouts. The press-extended off balance (R3-01) and the pounce (R3C2-01) are gone.
- Cash fights faster:
  - Chews last 1.0-1.6 s, 0.9-1.5 s and 0.8-1.4 s in rounds one to three, and re-chews are shorter.
  - Guard shield 900 ms (was 1100). Early-duck recovery 600 ms (was 1000).
  - Doubles come from round one's second exchange.
  - A three-swipe flurry arrives from round two, with 340 ms between warnings.
  - The guard is rarer: one in six.
  - He swats back 250-450 ms after a quick slap.
  - Every swipe keeps its own paw-back warning: 850, 800 and 750 ms in rounds one to three.
- Balance over 400 seeds per round (bots, not people), before -> after:

  | Player | Wins (rounds 1 / 2 / 3) | Median KO (rounds 1 / 2 / 3) |
  |---|---|---|
  | Modelled beginner | 91.0 / 85.3 / 83.0% -> 86.3 / 73.3 / 65.8% | |
  | Honest play | 100% before and after | 5.4 / 8.2 / 8.4 s -> 5.0 / 6.7 / 7.4 s |
  | Mashing both pads | 100% before and after | 4.3 / 6.5 / 6.6 s -> 7.5 / 9.7 / 9.3 s |
  | Mashing DUCK alone | always draws | |
  | Idle | always loses | |

  Honest play now knocks Cash out 2.5 / 3.0 / 1.9 s sooner than mashing both pads. A test pins that margin at 1.5 s or more.
- The CHECK.md matrix is automated in two places:
  - tests/check.test.ts: the simulation, 36 tests.
  - e2e/v3-check.spec.ts: the real pads and keys at 360, 390 and 430 px, with the timing rows at 30, 60 and 120 Hz.
- A dev-only press ring buffer, `window.__catbeef.pressLog()` (src/sim/presslog.ts), records separately:
  - when the button received the press;
  - the ruling;
  - the animation request;
  - the first rendered pose.

  Production builds compile it out.

**Pads and HUD** (src/hud)

- Each pad's whole plate is one rectangular hit area.
- The pressed look is set inside pointerdown and paints on the next frame: 15-22 ms after pointerdown in headless Edge. It stays at least 140 ms after a quick lift.
- Marks appear only on success: a check on DUCK after a dodge, a star on BAP when a counter lands. Both pads have new icons.
- One message shows at a time, in plain words: "Paw pulled back? DUCK!", "Bap!", "PERFECT DODGE!". In bot matches, frames with two messages at once went from 19 of 2436 to 0 of 2588.
- The top bar follows 02-Duck: portraits, names and the clock between the bars.
- One result banner follows 03-Hood: MANGO WINS / HOOD STOLEN / REMATCH, or CASH WINS / CHEWED OUT.

**Cats** (assets-src/cats, public/assets/cats)

- Stockier toms after 01-Cast:
  - The head sits 29.5 mm lower and 9 mm further back.
  - Mango's head is 187 mm wide (was 170), his ribcage 187 mm (was 156), and his chest floor 78 mm (was 102).
  - Heavier paws: the forepaws are 69-70 mm wide (were about 57).
- Mango's closed chain rides the shoulder line, with a loop 22% longer.
- Iris rims and softer shading. Flat planes stay on the ears, brow and cheek tufts.
- Triangle counts are unchanged (14,180 / 14,348 / 11,008). The cat files grew 1.1%.

**Acting and camera** (src/render, src/game/director.ts, src/game/director-v2.ts)

- The duel lens is fitted to both fighters (layout.json `cameras.duel.fit`).
  - Both bodies are whole on the hood at 360, 390 and 430 px, with daylight above Mango's ears.
  - The lens stays fixed from the chew through the reply.
- No rubber arms. The forelegs keep their length: the longest posed segment went from 1.126x rest to 1.0003x. The shoulder blade slides and the weight shifts onto the planted paw.
- A fresh DUCK renews Mango's squash while he is down, without popping up first. He glances up at the paw hanging over him.

**Ending** (src/game/ending.ts, src/render/ending)

- HOOD STOLEN follows 03-Hood:
  - A tiny curled grey kitten, built at runtime from cat_base, sleeps between the two seated rivals.
  - They glare down at it with closed mouths, then at each other.
  - Each contact casts one shadow.
- A skipped reveal still plays a short glare. The rematch waits about 1.3 s for it; exit is never gated.
- On a big hit, one spectator ducks late.
- The loss and the draw are staged above the single banner.

**Sound** (src/audio)

- Every press sounds at once: a fur whoosh for DUCK and a paw swish for BAP.
  - Never doubled, and capped at one sound per 40 ms.
  - Each press varies by ±1 dB in level and ±8% in band.
  - Presses without a sound in plan v2spam: 11 of 88 before, none now.
- The voice files load as served. A failed load is fetched again on a later press. Blocked or corrupt files skip the cat cues cleanly.
- The wet gum smack became a dry jaw click, and Cash's "mek!" is drier.
- Cash's phrases end before the tell when he swats back.
- The audition lab compares the dry take with the game's voice at matched loudness.
- Nobody could listen, so how any of it sounds is untested.

**Play harness** (tools/stepplay, see its README)

- stepper.mjs: Claude agents play complete matches in paused game time, through real touch events, judging each step from screenshots. Every frame is recorded at 30 fps.
- bots.mjs: scripted players in real time, through the same touch path.
- validate.mjs: 13 checks of the clock and touch path against the game's own logs.

### Checks on this checkpoint

- **Unit tests:** node --test passes 1030 of 1030.
- **Type check:** npx tsc --noEmit is clean.
- **Build:** JS 1,287.66 kB (369.53 kB gzip).
- **e2e:** headless Edge on a desktop iGPU, one worker, on a machine shared with other agents.
  - phone-390 (all specs), hz-390 and prod-390: 197 passed, 6 failed.
    - Three failures were stale V2 checks of the old HUD. The merge rewrote them to check the V3 HUD, and they pass.
    - Still failing: the three variants of e2e/readability.spec.ts at 390, with the classic capture plans. At the finisher release, Cash's head is 6 px from the right edge (the gate is 8 px). In the browser-bars layout, 180 px shorter, the PERFECT DODGE callout covers Mango's head.
  - phone-360 and phone-430 (v2, v2-net, v3-check, v3-hud, ending): they pass after the merge fixes.
- **Scan:** the diff, text and binaries, is clean of secrets, personal data and rights issues.

### Known issues (Stage B works on these)

- **The cats are small in the duel.** Heads are about 56 px wide at 390 (77-97 px before). In 02-Duck the heads take about 18% of the frame width; ours take about 13%. A dead band of hood and grille sits under the cats.
- **HOOD STOLEN:**
  - Both seated rumps hover 8-10 mm over the hood (2 mm before).
  - The grey kitten has little contrast against the grey hood.
  - In the seated glare, Mango's chain reads as a gold blob behind his cheek.
  - The kitten has a small red spot on its far cheek.
- **A new hitch in the first round:** one frame of 217-433 ms, 2.6-2.8 s after the title tap (desktop maximum before: 18-33 ms).
- **Duck dust:** it reads as solid grey balls.
- **Proportions still short of 01-Cast:** long legs, a level back, a high tail set, a forward muzzle and a heavy lower lip. The faces are small and dark at game framing.
- **Tails:** cut at the screen edges in the duel.
- **Screen readers:** they cannot press the pads, because their click is swallowed.
- **Sound under the faster tempo:**
  - Cash's yelp after a quick slap never plays.
  - 6 of 9 re-chews are silent.
  - A DUCK in the reply has no simulation event, so it has no sound.
- **The skill margin is thin.** A fixed rhythm (a DUCK every 600 ms, a BAP 600 ms after) wins half its rounds only 0.3-0.4 s slower than honest play. Mashing is allowed, but skill pays off only a little.
- **Untested:** a real phone, human players and listening.

The evidence lives in local captures, which are not in this repository:
- baseline-vs-now pairs for twelve beats;
- 01/02/03 concept comparisons;
- 15-second real-touch clips with sound, before and after;
- performance runs interleaved with the base;
- contact probes;
- the before match played through the stepper, and the bot baselines.

## Next: Stage B

1. Five Claude players each play two complete matches through the real pads with tools/stepplay.
2. Three independent reviewers score the build on the AGENTS.md rubric.
3. Fix rounds, then a re-review.
