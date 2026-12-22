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
* Exchange loop: `chew → tell → (dodge → counter → finisher?) → resolve → recover → chew …`
* Every exchange is resolved by calling `exchange()` from `combat.mjs` with phase-relative times. The controller never re-implements a rule that `exchange()` decides.

### 1. Chew and growl
* Chew lasts `U[chewMinMs, chewMaxMs]` = 1200–1900 ms, drawn from the seeded RNG (integer ms).
* A press that is held while the phase is `chew` is a growl. **Decision:** growl time is the overlap of the current continuous hold with this exchange's chew phase, so a hold that starts during `recover`/`intro` counts from chew start. A release or cancel discards partial growl.
* When growl reaches `rules.charge` (400 ms) the charge banks immediately (`charged` event) and the gold ring completes. A charged player can skip further growls; growling again while charged is cosmetic.
* **Decision (late release):** a banked charge is never taken back, so a release stamped just before the 400 ms mark but delivered after it keeps the charge; only window closes wait `graceMs`.
* A swipe is allowed while held.

### 2. Tell and dodge
* The tell starts at chew end. That instant is the visible tell start: the renderer stops the jaw, cuts the la-wu audio and starts the shoulder lift on that timestamp.
* A swipe is recognized when the active pointer has moved ≥ `rules.swipe` (32 CSS px) in the dodge direction (left, or right in left-handed mode) within `input.swipeWindowMs` (420 ms, GAME.md "within 420 ms"), measured from where it was 420 ms earlier, or from the down point if it went down more recently. A pointer that sends no moves has not moved. One swipe per gesture. A thumb that slowly drifts while holding to growl never swipes, so drift cannot spend the gesture's one swipe on a pre-swipe and then swallow the real flick at the tell. Before this rule, 0.9 px of drift per frame produced a pre-swipe about 570 ms into the hold.
* `dodge = swipe.t − tellStart`. Swipes before the tell are pre-swipes and are ignored mechanically: no exchange, no nerve, no charge change (the renderer shows Mango's flinch and Cash's brow raise).
* **Decision (Cash reads the flinch):** a pre-swipe stamped inside the chew is a flinch. Cash keeps chewing (`chewExtend`): the tell moves to the flinch plus a fresh irregular chew loop (`U[chewMinMs, chewMaxMs]`, its own seeded stream, so planned chew lengths never depend on input), or stays where it was when that is later. The tell only comes once Mango has held still for a fresh loop. An honest early flick only delays the tell; a blind masher never gets one, so the round runs out 4-4 and the car alarm goes (measured through the gesture recognizer, 200 seeds each: 0 wins and 200 ties for flicks every 180, 260, 350, 450 and 600 ms, and for a flick plus two taps every 600–1100 ms; before the rule the same flick mashers won 154–200 of 200). A pre-swipe delivered late across the tell start, or in the tell grace, the counter or the recovery, moves nothing. The director keeps the jaw and the la-wu going to the new tell and keeps the tension curve continuous.
* **Known gap (Cash reads the flinch):** a read flinch is a free retry and the fresh loop is never shorter than 1.2 s, so a blind rhythm that flicks every 1.3–1.9 s with two taps after each flick wins 176–200 of 200 seeds (the same rhythm won 62–94 of 200 before the rule), and a player who is ahead can mash to freeze Cash until the buzzer. Measured alternatives (an extra loop from the planned tell; reading only the last 600 ms; one read per chew plus no dodge within 700 ms of the previous swipe) still leave a blind rhythm at 90–94 %. Closing it needs a cost for a read flinch, which is a design decision.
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
* **Decision (title reel):** the attract demo rotates `ATTRACT_REEL` (`src/sim/flow.ts`): the full win story, Cash reading a flinch, a draw on the car alarm, a clean KO with the hood stolen and a loss, each on the next seed. The draw and the loss skip silently to just before the first chew after `attract.tieSkipMs` / `attract.lossSkipMs`, so they open in motion on their last exchanges. Each payoff holds `attract.holdMs[outcome]` (HOOD STOLEN `holdMs.sleeper`) and the next demo starts; a loop that never shows its payoff moves on `attract.maxTailMs` after the end.

### Input rules
* Only one pointer is tracked; extra fingers are ignored until it lifts. Pointer capture is set on down.
* `pointercancel`, lost capture, pause and blur cancel the active gesture: the hold and any finisher press in progress are discarded.
* Keyboard: Space/Enter = press/release (key repeat ignored), ArrowLeft or A = swipe (ArrowRight or D in left-handed mode), P/Escape = pause, M = mute.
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
