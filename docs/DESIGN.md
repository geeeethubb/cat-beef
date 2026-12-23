# Cat Beef / Marlin Deli — design and build contract

This file turns GAME.md, AGENTS.md, the skills and the concept art into decisions the code can follow.
GAME.md and `combat.mjs` stay authoritative for combat. Where this file interprets them, the interpretation is marked **Decision**.

## 1. Target inspection (AGENTS.md step 1)

**The one thing a player must notice in two seconds:** Cash's mouth. He chews invisible gum with a loud, wet "la-wu-la-wu", and the instant it stops, a paw is coming.

| | Decision |
|---|---|
| Combat camera | Low side angle from art 04. The camera sits just above the hood, in front of the grille, looking slightly up. Mango is always on the left facing right, Cash always on the right facing left. Faces sit in the middle band of the screen, the hood and grille fill the lower third where the thumb prompts live. |
| Intro and replays | Reverse and wide shots from art 02 (high establishing), 03/05 (over Cash's shoulder), 06 (low front KO), 07 (front of the car, sleeper). Never during active combat. |
| Silhouettes | Mango: orange tabby, heavy shoulders, curled-up tail, a thick closed-loop gold Cuban chain. Cash: black tuxedo, white bib, muzzle and boots, notched left ear, tall bushy tail when arched. Both read as adult tomcats: broad cheeks, heavy brows, angular jaws. Forelegs at plausible length; reach comes from shoulders and chest. |
| Palette | Low amber key, peach haze, cool grey concrete, warm dark asphalt, faded green awning, red-brown brick, rusty brown sedan, gold accents. HUD: Mango yellow `#ffc21a`, Cash cyan `#1ee6ff`, black slanted plates, white heavy italic type. |
| Set | Dented rusty sedan facing the camera, parked at the left curb. Marlin Deli on the left with a worn green awning, fire escape, posters in the windows. The elevated train runs along the right side of the street and passes once. Chain-link fence and a cardboard box pile on the right. Spectator cats on the sidewalk and street. Steam from a manhole. |
| Style | Stylized, faceted adult cats with painted textures, like an earlier-generation AAA console character: one continuous skinned mesh per cat, painted coat textures with baked AO, rim-lit. No visible primitive assemblies. |

## 2. World conventions

* Units are metres. +Y is up. The combat camera looks toward −Z.
* The street runs along Z. The sedan's front faces +Z (the camera). Mango stands at −X on the hood, Cash at +X.
* `src/render/layout.json` is the single source of truth for world positions. It is read by the TypeScript runtime **and** by the Blender scripts in `assets-src/`. Change positions there, not in code.

## 3. Rules as implemented

All timestamps are milliseconds on one monotonic timeline that **excludes pause**. The driver converts `PointerEvent.timeStamp`/`performance.now()` to this timeline. Outcomes never depend on frame count or frame rate: the controller processes each input at its own timestamp and closes windows by deadline.

### Round
* Tap to start. The round opens with a short `intro` (first round `introMs`, rematch `rematchIntroMs`). The 20 000 ms round clock starts at the first chew.
* Nerve: Mango 4, Cash 4.
* Exchange loop: `chew → tell → (dodge → counter → finisher?) → resolve → recover → chew …`. Inside the chew the bap branches off it: a landed bap raises Cash's `guard`, then the same chew resumes (`chewResume`); a whiff, a block or a flinch is `punish` (his swat on its way), the `cheapShot`, then `recover` and a fresh chew (after a block his guard goes back up instead).
* Every exchange is resolved by calling `exchange()` from `combat.mjs` with phase-relative times, and every bap by `bap()` next to it. The controller never re-implements a rule that either decides.

### 1. Chew and growl
* Chew lasts `U[chewMinMs, chewMaxMs]` = 1200–1900 ms, drawn from the seeded RNG (integer ms).
* A press that is held while the phase is `chew` is a growl. **Decision:** growl time is the overlap of the current continuous hold with this exchange's chew phase, so a hold that starts during `recover`/`intro` counts from chew start. A release or cancel discards partial growl.
* When growl reaches `rules.charge` (400 ms) the charge banks immediately (`charged` event) and the gold ring completes. A charged player can skip further growls; growling again while charged is cosmetic.
* **Decision (late release):** a banked charge is never taken back, so a release stamped just before the 400 ms mark but delivered after it keeps the charge; only window closes wait `graceMs`.
* A swipe is allowed while held.

### 1b. Release to bap (GAME.md rule 1, concept 12)
* At the charge mark (`barOpen`, the same instant as `charged`) the hold opens the RELEASE TO BAP bar: `bapRules.bar` 700 ms with the gold zone at 280–460 ms (`combat.mjs`, read through `src/tuning.ts` `bap`). `release = t − barOpen`.
* A release before the zone only ends the growl (`growlStop` 'release'); the charge stays. A release in the zone (both edges inclusive) is a bap that lands: Cash −1. After it, or held to the bar's end (`release` NaN, the round fires it itself at `barOpen + 700`), it whiffs. While Cash's guard is up any bap is `blocked`. A whiff or a block puts Cash's cheap shot `cheapShotMs` (220 ms) away: Mango −1 when it lands. The tell stops a growl and closes an open bar without a bap (the hold still dodges with a swipe).
* **Decision (KEEP, not SPEND):** a bap keeps the charge (`bapRules.spend = false`). Measured with `src/sim/tools/balance.ts` (the models in `src/sim/players.ts`, 400 seeds per model, before the 600 ms resume floor): under SPEND the honest bapper wins 97.3% in 6.25 s on average while never-attack (no growl, no bap) wins 100% in 5.89 s, so the attack would be a trap; under KEEP the honest bapper wins 99.3% in 5.20 s and the bap is a free first hit that does not cost the finisher. Under either rule a growler who never baps is faster still (see the table below): the bap is insurance against a sloppy exchange, not tempo.
* **Decision (guard):** a landed bap raises Cash's near paw for `U[guardMinMs, guardMaxMs]` = 900–1400 ms (its own seeded stream, `GUARD_SALT`). It drops when that runs out and the rest of the interrupted chew resumes, at least `resumeMinMs` (600 ms), so a bap never shortens the wait for the tell to nothing. The paw stays up while a growl started under it is still held. After a blocked cheap shot it goes straight back up (another 900–1400 ms). The telegraph: the raised paw itself (high and forward with a hiss, unlike the tell's silent coil back) and the growl prompt's hint row, which reads PAW UP: WAIT FOR THE CHEW while the guard is up.
* **Decision (flinch replaces `chewExtend`):** see §2. The old free retry is gone: a read flinch costs a nerve.
* The HUD bar follows the hold, not the sim (`src/hud/growl.ts` BapShown): it keeps sweeping through the tell (nothing in the HUD changes at the tell), stops where the release was and shows what it came to for `BAP_LINGER_MS` (260 ms): gold for a landed bap, steel for a block, red past the zone, dimmed for an early let-go.
* Measured, 1000 seeds per model (`src/sim/tools/balance.ts`; before = 591497f at 400 seeds, where the bap did not exist):

| model | before win | before mean round | after win | after mean round |
|---|---:|---:|---:|---:|
| skilled | 100% | 2.75 s | 100% | 4.03 s |
| honest | 100% | 3.60 s | 99.3% | 5.27 s |
| growler (never baps, growls for the charge) | 100% | 3.58 s | 100% | 3.87 s |
| never-attack (no growl) | 100% | 5.76 s | 99.9% | 5.94 s |
| always-bap (baps into the guard too; before, the release did nothing) | 100% | 3.60 s | 22.2% | 6.44 s |
| masher 260 | 0% (every round a tie) | 20.00 s | 0% (every round lost) | 3.99 s |
| masher 600+taps | 0% (every round a tie) | 20.00 s | 0% (every round lost) | 4.33 s |
| masher 1500+taps | 100% | 9.21 s | 0% (every round lost) | 4.93 s |
| chaos | 1.0% (2.5% ties) | 16.11 s | 0.6% | 8.53 s |

* After the change every round of every model ends by a KO before the 20 s clock. Mean rounds are longer than before: skilled +1.3 s, honest +1.7 s, growler +0.3 s, never-attack +0.2 s. A landed bap holds the chew behind the guard (0.9–1.4 s, then at least 600 ms of chew).

* ±20% sensitivity (1000 seeds per model, one value changed in a copy of `combat.mjs`): a gold zone 144 ms or 216 ms wide (centre kept at 370 ms) leaves honest at 99.3% and moves always-bap to 37.9% or 12.9%; a dodge window of 336 ms or 504 ms gives honest 89.1% or 99.6%, never-attack 83.8% or 100% and always-bap 7.9% or 28.3%. No ±20% change to one window brings honest into 55–75%.
* **Known gap (honest win rate):** the honest model wins 99.3% (target 55–75%). The exchange windows (420 ms dodge with a 40 ms grace, 600 ms counter, 300–650 ms finisher) are unchanged and lenient for that model; only the bap was tuned here. A growler is still faster than an honest bapper (3.87 s vs 5.27 s), because the bap's guard wait costs more time than its one point saves. Never-attack is slower than honest (5.94 s vs 5.27 s) but wins slightly more often (99.9% vs 99.3%), so "never-attack wins less often or more slowly" holds on time only, and a player who never baps but growls beats honest on both. Raising the stakes needs a decision on the exchange windows or Cash's chew range, not on the bap.

### 2. Tell and dodge
* The tell starts at chew end. That instant is the visible tell start: the renderer stops the jaw, cuts the la-wu audio and starts the shoulder lift on that timestamp.
* A swipe is recognized when the active pointer has moved ≥ `rules.swipe` (32 CSS px) in the dodge direction (left, or right in left-handed mode) within `input.swipeWindowMs` (420 ms, GAME.md "within 420 ms"), measured from where it was 420 ms earlier, or from the down point if it went down more recently. A pointer that sends no moves has not moved. One swipe per gesture. A thumb that slowly drifts while holding to growl never swipes, so drift cannot spend the gesture's one swipe on a pre-swipe and then swallow the real flick at the tell. Before this rule, 0.9 px of drift per frame produced a pre-swipe about 570 ms into the hold.
* `dodge = swipe.t − tellStart`. Swipes before the tell are pre-swipes: they never dodge and never touch the charge (the renderer shows Mango's flinch and Cash's brow raise). One inside the chew is read as a flinch (below).
* **Decision (Cash reads the flinch):** a pre-swipe stamped inside the chew, `flinchGraceMs` (120 ms) or more after it started, is a flinch: Cash stops chewing and cheap-shots Mango `cheapShotMs` later (−1), the exchange ends and a fresh chew follows `recoverCheapMs` (700 ms) after the hit. A swipe in the chew's first 120 ms (a flick left over from the last exchange) is not read; neither is a pre-swipe delivered late across the tell start, or one in the tell grace, the counter or the recovery. This replaces the earlier `chewExtend` rule, a free retry that let a blind rhythm of flicks every 1.3–1.9 s with two taps win 176–200 of 200 seeds; a masher now loses every round (1000 seeds each: flicks every 260 ms, 600 ms with taps and 1500 ms with taps, 0 wins). The director cuts the jaw and the la-wu at the flinch.
* Success is decided by `exchange()` with the swipe distance and dodge time.
* **Decision (grace):** the tell window stays open for `graceMs` after 420 ms so that a swipe timestamped ≤ 420 ms but delivered a few milliseconds late still counts. A swipe inside the grace is evaluated with its true timestamp (so it fails). With no swipe, the exchange resolves as a hit at `tellStart + 420 + graceMs`.

### 3. Counter
* The counter window opens at the dodge timestamp. A tap is a **new press** (pointer down or key down) with `0 ≤ t − dodge ≤ 600`. The press and release of the gesture that produced the swipe are never taps.
* The first tap is reported at its press time so the slap starts immediately. At most two distinct timestamps count (as `exchange()` does).
* The counter ends at the second tap, or at `dodge + 600 + graceMs`.

### 4. Finisher (and Gold Rush, locked)
* Offered only when the player is charged and landed two counter taps. **Decision:** the 1200 ms finisher window opens at the second tap.
* **Decision (zero nerve):** no window opens when the two taps already take Cash to 0 ("End on zero"): the exchange resolves at the second tap and the round ends by KO.
* The finisher press is the first new press after the window opens (the second tap's own press and release do not count). `press = t − open`, `release = t − open`.
* Success (via `exchange()`): press and release inside 1200 ms and the hold lasts 300–650 ms: two more points. A press that misses spends the charge. No press at all keeps the charge (as `exchange()` does).
* Resolves at the release, or at `open + 1200 + graceMs`.
* Gold Rush (`rush: true`, fish-market unlock, **off** in this encounter): one tap in the same window gives the barrage. The two are never stacked.

### 5. End
* After each resolution: zero nerve ends the round (KO). The round also ends when the clock runs out.
* **Decision:** if the clock runs out during `chew`, `recover` or `intro` the round ends immediately. During `tell`, `counter` or `finisher` the exchange finishes first, so the player is never robbed mid-combo.
* Higher nerve wins, equal nerve is a tie and triggers the car alarm. On a win Cash tumbles into the boxes.
* **Decision (sleeper):** after a win the sleeper is revealed when `forceSleeper` is set by the driver (the first win of a session) or otherwise with probability `sleeperChance` from the seeded RNG. The win stands either way.
* Tap to rematch: a press at least `resultLockMs` after the round ends emits `rematch`. Earlier presses are ignored so mashing a finisher does not skip the KO.
* **Decision (rematch gate, browser driver):** the round's `rematch` event is not what restarts the fight. A tap rematches only when `rematchOpen` (`src/sim/flow.ts`) allows it: never before the result card (BEEF SETTLED, CHEWED OUT or the car-alarm draw) is up and never inside `resultLockMs`; immediately once the card is up; with the sleeper planned, only once HOOD STOLEN has been on screen for `flow.sleeperSeenMs` (650 ms), or `flow.sleeperGiveUpMs` after the card if the reveal never comes. Earlier taps are dropped, not queued, and no longer reach the round once it is over. REMATCH and REPLAY light up at the same moment. Measured (seed 7, sleeper): KO 7240, card 9083, HOOD STOLEN 11383, rematch open 12050; taps at KO + 710, card + 117 and reveal + 117 are ignored.
* **Decision (instant replay):** REPLAY re-simulates the same seed and delivery log from `flow.replayLeadMs` before the end at `flow.replaySpeed`. Any tap, Space or Enter skips it: the rest runs silently to `flow.replayTailMs` after the end and the result comes back (the sleeper reveal re-runs and the rematch gate applies again). Silent catch-ups (this skip, the replay start, a title demo that skips in) run the sim every 60 Hz step but the director, nearly all of the cost, only every `flow.catchUp` stride until its fine tail.
* **Decision (title reel):** the attract demo rotates `ATTRACT_REEL` (`src/sim/flow.ts`): the full win story (a landed bap, a bap blocked by the raised guard and its cheap shot, then the dodge, the counters and the finisher), Mango flinching into Cash's cheap shot, a draw on the car alarm, a clean KO with the hood stolen and a loss, each on the next seed. The draw and the loss skip silently to just before the first chew after `attract.tieSkipMs` / `attract.lossSkipMs`, so they open in motion on their last exchanges. Each payoff holds `attract.holdMs[outcome]` (HOOD STOLEN `holdMs.sleeper`) and the next demo starts; a loop that never shows its payoff moves on `attract.maxTailMs` after the end.

### Input rules
* Only one pointer is tracked; extra fingers are ignored until it lifts. Pointer capture is set on down.
* `pointercancel`, lost capture, pause and blur cancel the active gesture: the hold and any finisher press in progress are discarded.
* Keyboard: Space/Enter = press/release (key repeat ignored): hold to growl, release to bap, tap to counter. ArrowLeft or A = swipe (ArrowRight or D in left-handed mode), P/Escape = pause, M = mute.
* **Decision (mixed input):** one gesture at a time (a pointer or a held Space/Enter) and any other press is ignored until it ends; a swipe key is the swipe of the active gesture whichever source holds it (mouse hold + ArrowLeft dodges), or a gesture of its own when none is active.
* **Decision (malformed input):** a swipe whose distance is not a finite number is ignored, like an input with a non-finite time.
* Pause on `visibilitychange` (hidden) and window `blur`. Resume requires a tap that is not passed to the game.

## 4. Architecture

```
combat.mjs            pure exchange resolver (given, tested by tests/duel.test.mjs)
src/tuning.ts         every tunable value; re-exports combat rules
src/sim/              pure, deterministic, no DOM, no three.js — runs under `node --test`
  types.ts            Input, GameEvent, RoundState contracts
  rng.ts              seeded RNG
  gestures.ts         pointer/keyboard → Input
  round.ts            round controller (state machine)
  bot.ts              deterministic scripted player for attract mode, captures and tests
  beginner.ts         V2 beginner round controller (§6), the same driver surface as round.ts
  beginner-sim.ts     V2 simulate/replay, test harness and event audit
  bot-v2.ts           V2 capture plans and title demos; players-v2.ts: V2 balance models (tools/balance-v2.ts)
src/game/             browser driver: clock, DOM input, settings, director (events → actions), replay
src/render/           three.js: stage, set loader, cat runtime (skeleton, morphs, IK, springs), camera shots, fx
src/hud/              lightweight HTML HUD
src/audio/            WebAudio synthesis, cue sheet
assets-src/           Blender Python pipeline sources (cats, set), CC0 texture sources with provenance
public/assets/        exported GLB/texture assets used at runtime
tests/                node --test suites (combat + sim)
e2e/                  Playwright phone playtests
tools/                capture helpers (screenshots, frame sequences)
```

Data flow per frame: DOM events → `GestureRecognizer` → `Round.input()` (own timestamps) → `Round.advanceTo(now)` → `drain()` events → director schedules actor actions, camera, HUD and audio from event timestamps → renderer poses actors for sim time `now` → render.

Presentation is a pure function of the event log and sim time wherever possible, so an instant replay is a re-simulation of the same seed and recorded inputs.

## 5. Asset rules

* Characters and set are authored by our own Blender Python scripts (`assets-src/`) or CC0 sources recorded in a provenance table. Concept art is reference only, never a texture or a flattened scene.
* Audio is original WebAudio synthesis. No samples without a licence record.
* Large raw recordings, renders and captures stay out of git (`captures/`, scratch folders).

## 6. Beginner duel (V2 default)

GAME.md "Beginner rules (V2 default)" states the rules and CatBeef-V2/PLAY.md the intent. The pieces:

* `combat.mjs` `beginner`: the rule numbers. `beginnerMove(t, action, ctx)` decides what one press is. It is tested against the lab's `resolveMove()` (CatBeef-V2/lab/rules.js) at every millisecond of one exchange.
* `src/tuning.ts` `beginner`: the beats (chew ranges per round index, Cash's opening and bags, pulse leads, the double's gap, recoveries, the lesson's beats, the sleeper chance). `beginnerRules` re-exports the rule numbers.
* `src/sim/beginner.ts` `BeginnerRound`: `start(t)`, `input(i)`, `advanceTo(t)`, `peekDeadline()`, `peekClose()`, `drain()` and `state` (`BeginnerState`). Options: `seed`, `introMs`, `forceSleeper`, `lesson`, `rematches` (round index) and `attacks` (a fixed schedule for tests and plans).
* `src/sim/beginner-sim.ts`: `simulate({ controls: 'beginner', ... })` and `replay()` dispatch here, plus `BeginnerHarness` for tests and `auditBeginner(events)`, which checks every invariant below.
* `src/sim/bot-v2.ts`: capture plans. `src/sim/players-v2.ts` and `src/sim/tools/balance-v2.ts`: the balance models and their measurement.

**Decision (controls switch):** src/game/app.ts picks the rules once per load. A classic capture plan name (clean, loss, tie, spam, flinch, whiff, bapko, attract) means classic. A V2 plan name means V2. Otherwise `?controls=classic|beginner` decides, then `?capture=1` with no plan (classic, as before), then localStorage `catbeef.controls` (`classic`), then V2. The e2e `boot()` helper opens classic unless the path names its controls.

### Input

`{ kind: 'bap' | 'duck'; t; g }` (`BeginnerInput`): t is sim ms, pause excluded. g is the press id, and a second input with the same g is ignored. Classic kinds are ignored, and classic rounds ignore these. A press is judged at its own t: `input()` first runs every deadline before t. An input stamped before the current phase started is handled at the phase's start.

**Decision (the DUCK pad's place, R3C2-12):** a touch that reaches the arena is BAP, except inside the DUCK pad's layout box (hidden or shown, mirrored with it), where it is DUCK. The pads take taps only from the frame after a title tap, a rematch, a resume or a closed Help card; under load that frame is late, and a DUCK tap before it used to be a BAP.

### Event contract

Times are the sim ms of the inputs. Events at the same t come in the order written. Reused types keep their classic meaning and gain optional fields the classic Round never sets. The new types are V2 only. NaN fields serialise as null.

Round start, at `start(t)`: `roundStart { seed, introMs, controls: 'beginner', lesson, rematches }`.

* Without the lesson, the intro lasts introMs (1400 ms, or 520 ms for a rematch), then the first `chewStart`.
* The lesson (ex -1, no damage, no clock):
  * t: `lessonStep { step: 'bap', pad: 'bap' }`. Each BAP: `playBap { first }`.
  * The first BAP + 1100 ms (or t + introMs + 2500 ms without one): `lessonStep { step: 'duck', pad: 'duck' }`, `tellStart { ex: -1, windowMs: NaN, swipe: 1, double: false, held: true }`. The warning holds, and no swat comes. A BAP here is `playBap { first: false }`.
  * The DUCK: `dodge { dodgeMs, swipe: 1, reply: true, lesson: true }`, `swat { ex: -1, swipe: 1, ducked: true, lesson: true }`, `lessonStep { step: 'reply', pad: 'bap' }`, `reply { ex: -1, ms: NaN, big: false, held: true }`.
  * Its BAP: `doubleSlap { ex: -1, hitGapMs: 150, nerve (unchanged), lesson: true }`.
  * That BAP + 1300 ms: `lessonStep { step: 'done', pad: null }`, then `chewStart { ex: 0 }`, which starts the clock.

Each exchange (ex counts from 0):

* `chewStart { ex, durationMs, attack }`: the chew ends at t + durationMs (unless a quick slap brings the swat back sooner, below). `attack` is `'swat' | 'guard' | 'double' | 'flurry'` (V3: the flurry swipes three times, from round two) and is for presentation only. A HUD must not show it before Cash does. If Mango pressed anything during the recovery before it, `shield { cause: 'flinch', ms: durationMs }` follows at the same t: the whole chew is guarded.
* In the chew, at the press:
  * `quickSlap { ex, nerve }` + `shield { cause: 'slap', ms }`, once per exchange. V3: in a swat's chew he swats right back, so ms is 250-450 (seeded per slap, its own stream, never past the planned end) and `shieldDown` + `tellStart` follow at t + ms; the chew's `durationMs` is then not reached. In a guard's, a double's or a flurry's chew ms is the rest of the chew.
  * A BAP into a raised shield: `clack { untilT }` (+350 ms), and `hint { id: 'shield' }` on the first clack of the exchange.
  * An early DUCK: `earlyDuck { untilT }` (+600 ms: until then a BAP falls short), then `shield { cause: 'flinch', ms }` if no shield was up. It never moves his attack (V3: the R3C2-01 pounce is off, `beginner.pounce`) and never blocks a fresh duck: every DUCK in a warning is a `dodge` (8ff159c).
  * A DUCK on a double's or a flurry's pulse beat (after its first `pulse`, before its first `tellStart`) or in a gap between swipes is forgiven (R3C2-02): `earlyDuck { untilT, pulse: true }` (+250 ms). On the pulse beat `shield { cause: 'flinch', ms }` follows if no shield was up, and the first one of the exchange shows `hint { id: 'wait' }`. Presentation: a quick pancake and up, no dizzy wobble.
  * A BAP while off balance: `whiff { at: 'short', untilT, holdMs: 130 }`. No press lengthens an off balance (V3: the R3-01 extension is gone), and `wobble` is never emitted since 8ff159c (the type stays for older logs).
* A double or a flurry only: `pulse { n: 1 }` at chew end - 700 ms, `pulse { n: 2 }` at chew end - 350 ms, each clamped to the chew's start.
* A guard only, at the chew end: `shield { cause: 'guard', ms: 900 }`. 900 ms later: `shieldDown` (only if no quick slap landed), then `chewResume { durationMs }` (400-700 ms). The warning follows at its end.
* The warning: `shieldDown` (if a shield is up), then `tellStart { ex, windowMs, swipe, double, nth, of }`. windowMs is the round's warning: 850 ms in round one, 800 in round two, 750 from round three (`beginnerWarning(rematches)` in combat.mjs). swipe is 1 for the first swipe and 2 for a follow-up (a double's second, a flurry's second and third), so presentation written for the double acts a flurry's swipes as its second; nth (1-3) and of (1-3) say which swipe of how many. double is true for a double and a flurry.
  * A BAP in it: `whiff { at: 'warning', untilT: t + 300, holdMs: 130 }`.
  * A DUCK at d in [tellStart.t, tellStart.t + windowMs): `dodge { dodgeMs: d - tellStart.t, swipe, reply, nth, of }` + `swat { swipe, ducked: true, nth, of }`. Every fresh DUCK in the warning dodges, whatever came before it (8ff159c), and the dodge clears any off balance. With reply false (any swipe but the last of a double or a flurry), a gap runs until d + 400 ms (a double) or d + 340 ms (a flurry). A BAP in the gap is `whiff { at: 'gap' }`, and a DUCK in it is a forgiven pulse duck. The gap ends in the next `tellStart { swipe: 2, nth }`. With reply true: `reply { ms, big }`, where ms is 950, or 1250 after a double or a flurry. big is true after two perfect ducks in a row: a landed swat resets the count and the big slap uses it up (a ducked flurry always ends in the big slap).
  * No duck: at tellStart.t + windowMs, `swat { swipe, ducked: false, nth, of }` + `struck { late: false, nerve, swipe, nth, of }` (Mango -2) + `hint { id }`. The id is 'duck-back', or 'twice' on a follow-up swipe, or the reason: 'too-early' (an early duck and no fresh one), 'wait' (still down from a pulse duck), 'not-now' (a BAP in the warning), 'shield' (bounced off the shield). After any swipe but the last the gap and the next swipe still follow.
* The reply is [reply.t, reply.t + ms], close included. One BAP gives `doubleSlap { hitGapMs: 150, nerve }` (Cash -2) or `bigSlap { nerve }` (Cash -3). A DUCK in it changes nothing (8ff159c: Mango is already down; the reply keeps its counter and its close, and no second dodge is scored). No BAP by the close gives `replyMiss { by: 'time' }` at the close (`by: 'duck'` is no longer emitted).
* The exchange ends: `exchangeOver { ex, attack, dealt, taken, nerve }`. The next `chewStart` follows the recovery, a beat drawn per exchange from its own stream (R3C2-01; V3 tempo): 450-700 ms after a swat lands, 500-850 ms after a double slap, 900-1250 ms after a big slap, 300-550 ms after a missed reply.
* A BAP with no target (the intro, the recovery) is `whiff { at: 'air' }`. A DUCK there is an early duck.

Round end:

* `timeUp` comes at the first chew + 25000 ms. In a chew, the guard's shield, the recovery or the intro, `roundEnd` follows at once. In a warning, a gap or a reply, it follows the exchange's `exchangeOver`.
* A KO gives `exchangeOver`, then `roundEnd` at the same t.
* `roundEnd { outcome, reason: 'ko' | 'timeout', sleeper, nerve }`. sleeper is set on wins only.
* `rematch` comes once, at the first press at least 700 ms after `roundEnd`. The app's own result flow still gates the rematch.

Every event that changes nerve carries `nerve` after the change: quickSlap, struck, doubleSlap, bigSlap, exchangeOver and roundEnd.

### Capture plans and hooks

* `?capture=1&plan=<name>&seed=<n>` with a V2 plan: lesson, v2win, v2loss, v2tie, v2guard, v2double, v2big, v2early (an early duck and no fresh one: struck, too early), v2retry (an early duck, then a fresh duck 60 ms into the warning: the dodge), v2pulse (a forgiven duck on the double's shoulder pump), v3flurry (V3's three-swipe flurry, each warning ducked, the big slap) and v2spam (src/sim/bot-v2.ts). tests/bot-v2.test.ts checks each plan's outcome on 20 seeds at 30, 60 and 120 Hz.
* `window.__catbeef` adds `controls()`, `setControls('classic' | 'beginner')` (stored, applied on reload), `practice()` (a fight that opens with the lesson) and `lessonReset()`. `faces()` also returns `cashPaws` {L, R}: socket_paw_L is the paw Cash cocks back in the warning. `events()`, `seek()`, `state()` and `render_game_to_text()` work for both rules.
* localStorage: `catbeef.controls` ('classic' for V1), `catbeef.lessonDone` ('1' after the lesson's 'done' step in a real fight) and `catbeef.duckPromptLeft` (real perfect ducks still to go before the DUCK pad stops glowing in warnings: a lesson sets it to `beginner.duckPromptDucks`, each real perfect duck counts down, a reload resumes from it).
* HUD callouts (src/hud/v2.ts): the title reel's events earn none (they reach the HUD as the attract's); a callout still up when Cash starts a shoulder pulse, the guard's shield or a warning fades in 90 ms, except the one that announces that cue ("One more!" before the second swipe, "Wait for it!" through the second pulse); the replay's own roundStart resets the fight layer.

**Decision (minimal presentation):** until the V2 HUD and director land, the classic HUD shows nerve out of six, the clock and the shield. The app copies the nerve of V2 events into the director's nerve bars. The director still reads only the reused events (chewStart, tellStart, dodge, struck, roundEnd) with its classic timing. Its strike lands 420 ms + grace after tellStart rather than at windowMs, and the new V2 events are not acted yet.
