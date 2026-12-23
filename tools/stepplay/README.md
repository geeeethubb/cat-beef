# tools/stepplay: play Cat Beef through the real touch controls

Two ways to play complete matches of the beginner duel (V2 rules) in a real browser, through the game's own touch
handlers, without changing the game:

* `stepper.mjs`: **stepped play for Claude agents.** Game time stands still between commands. An agent advances
  time a step at a time, looks at a picture of what happened, and presses a pad. It decides from pictures only.
* `bots.mjs`: **scripted players in real time,** for many more matches than agents can afford.
* `validate.mjs`: checks the stepper's clock and touch path against the game's own logs.

Plain Node ESM using `playwright` from node_modules (headless Microsoft Edge) and `ffmpeg` on PATH. No game,
package or test files change, so the folder cherry-picks onto any build that keeps `window.__catbeef`.

## Honesty labels (copy them into any report)

* **Stepped matches:** played by Claude agents in paused game time, judged from screenshots, through real touch
  events (CDP `Input.dispatchTouchEvent`, trusted touch pointer events), at desktop rendering (headless Edge with a
  phone-sized touch viewport, 390x844 at 2x by default). Not a phone, not a person, no sound, and no real-time
  pressure: an agent can think for as long as it likes between two frames.
* **Bots:** scripted players, not people, real time, through the same real touch events. `careful` and `beginner`
  read the warning and the reply from `window.__catbeef.state()` as a stand-in for seeing the paw: privileged
  timing. Real-time numbers come from a shared desktop (other agents load the same CPU and GPU), so they are noisy.
  Repeat them and report the spread.

## Serve a build

Use your own Vite config (cache dir) and your own ports. From the checkout root (`--bypass-lock` where other
agents share the checkout, as here):

```
npx vite build --config vite.<you>.config.ts --outDir captures/<you>/dist --emptyOutDir
npx vite preview --config vite.<you>.config.ts --outDir captures/<you>/dist --port <port> --strictPort --bypass-lock --host 127.0.0.1
```

## Stepped play (agents)

```
node tools/stepplay/stepper.mjs --url http://127.0.0.1:<port>/ --ctl <ctl port> --out captures/<you>/match1 [--seed N]
     [--viewport 390x844] [--dpr 2] [--skip-lesson] [--step-ms 400] [--strip 4] [--crop duel]
```

It launches headless Edge with a touch, mobile, portrait context; installs Playwright's fake clock before the page
loads; lets time flow until `window.__catbeef.ready`; pauses it; then waits (in game time, recorded) until the boot
poster is gone and the title's start text shows. It prints one JSON line (`"ready": true`) and serves a small HTTP
API on `127.0.0.1:<ctl>` only. Every answer is JSON; paths are absolute with forward slashes, for the Read tool.
A fresh browser profile is a fresh device, so the first fight runs the lesson (`--skip-lesson` marks it done).
`--seed N` sets the game's own fight seed parameter (`?seed=N`), so a session's Cash repeats for the same presses.

| Command | What it does |
|---|---|
| `/step?ms=400&strip=4&crop=duel` | Advance game time by `ms` (1-6000) in 1/30 s slices, recording a frame at each 1/30 s. Writes `view/<n>.jpg`: `strip` frames (1-8) spaced evenly across the step, the last at its end (or up to one 1/30 s frame before it, when the step does not end on a frame), each labelled with its ms into the step. Answers `{ step, gameMs, fromMs, view, frames, size }`. |
| `/press?pad=duck\|bap\|arena&hold=60` | One real touch: touchStart at the centre of the pad's box (arena: a spot on the scene off every HUD control), `hold` ms of game time (recorded), touchEnd. Answers the game ms of the press, `x`, `y` and the hold. Where the finger landed is the referee's (see below). |
| `/tap?x=195&y=420&hold=40` | One real touch at CSS px. |
| `/tapText?text=Rematch` | Tap the centre of a whole visible text, case and spacing aside (`Tap to fight` on the title, `Rematch` on the result card). It finds the text's box in the page, so it is a convenience for a button the picture shows; `/tap` with coordinates read off a look is the picture-only way. |
| `/look?crop=full` | One frame at device resolution (780x1688), time does not move: read the HUD, a banner, the pads after a press. |
| `/finish` | Write `match.mp4` (all frames at 30 fps = real speed) and `summary.json`, close the browser, exit. |

Crops: `duel` is the hood with both cats whole, the hint line and the pads (viewport y 27-99%), 4 frames of about
203x318 px side by side (828x318); `full` is the whole screen, 4 frames of 148x320 (596x320). A view is about 30-45
KB. The top bars (nerve, clock) are only in `full` and `/look`.

Nothing before `/finish` hands out game state: no phase, timer, nerve or position, only pictures, the game ms
(time since the session began) and the press's own x, y and hold. What the page says about a touch (the control
under the finger, how the pad was found, its computed visibility, the pointerdown record) is read from the DOM and
can run ahead of the picture (the pads stop taking touches the instant a round ends, while they are still drawn),
so it stays out of the answers and of `log.jsonl` and goes to `summary.json` `referee`. `summary.json` is for the referee: the game's
`__catbeef.presses()` and `events()`, the round ends, the visible texts after each step (in memory until `/finish`),
the game ms played, the step, press, tap and look counts, the trusted pointerdowns, and console errors.
`log.jsonl` logs every command with its game ms, its wall-clock cost and its answer.

A player's loop, from a shell tool:

```
curl -s "http://127.0.0.1:<ctl>/step?ms=400"          # then Read the "view" path it returns
curl -s "http://127.0.0.1:<ctl>/press?pad=duck&hold=60"
curl -s "http://127.0.0.1:<ctl>/look"                 # full screen at device resolution, time stands still
curl -s "http://127.0.0.1:<ctl>/tapText?text=Rematch"
curl -s "http://127.0.0.1:<ctl>/finish"
```

### How time works

* **The clock.** `page.clock.install` before the first navigation, `pauseAt` once the game is ready. Each step
  runs `page.clock.runFor` up to the next 1/30 s boundary, so the game's requestAnimationFrame (Playwright's 16 ms
  grid), timers and `performance.now()` all move in game time, and a frame is captured at every boundary.
  Frames / 30 = game seconds played, and `match.mp4` plays at real speed.
* **Press stamps.** The game stamps a press with `clock(e.timeStamp)` (src/game/app.ts `tOf`), and a trusted
  event's stamp comes from the real clock. Playwright 1.66's clock already redefines `Event.prototype.timeStamp`
  as the fake `performance.now()` at first read; the stepper's init script checks the getter and installs the
  same redefinition only if it is still native (`session.json` `tsPatch`: `clock` or `stepplay`). An input
  recorder reads the stamp first, in the capture phase, so the game's handlers see the same value.
* **HUD animations.** The HUD's WAAPI and CSS animations run on the document timeline, which is real time. The
  stepper tags each one with the game time it started (`Element.animate` at creation, CSS animations and
  transitions at the DOM mutation that made them) and poses all of them, paused, at game time before every
  capture, finishing those whose end has passed (so their finish events still fire). A banner therefore shows the
  moment the game reached, however long the agent thought in between.
* **Touches.** After touchStart the stepper waits (real time) until the page has the pointerdown before it moves
  game time, so the press lands exactly at the paused instant. A tap on a button also waits for its click.

### What validate.mjs measured (production build, headless Edge, 390x844 at 2x)

`node tools/stepplay/validate.mjs --url http://127.0.0.1:<port>/ --out captures/<you>/validate` (13 checks):
the pointerdown of a CDP touch is trusted, pointerType touch, and its timeStamp equals the paused fake
`performance.now()`; a DUCK pressed at a known game time is logged by `__catbeef.presses()` at that time (error
0 ms, the budget was one 60 Hz frame) in the lesson and in the first real warning, and the round judged both as
dodges at that time; the title tap is logged as the playful BAP at its game time; 214 frames for 7.11 s and 213
for 7.09 s in two runs (frames / 30 = 7.13 s and 7.10 s, one frame per started 1/30 s); `match.mp4` has every
frame at 30/1 fps. The stepper also ran at 360x800 and 430x932 (views 812x320 and 828x320, pads found by class).

### The cost of one stepped match (measured, one agent)

One session by Claude (this harness's builder), from pictures only: title, the lesson, a first fight won by KO,
the result, REMATCH, a second fight won by KO, the result, REMATCH into a third fight, 27.7 s of game time.
62 commands: 41 steps (41 views), 16 presses, 3 text taps, 1 look; 831 frames (27.7 s). Per complete match
(title or rematch to the result card) that is about 20 steps, 8 presses and 1-2 taps.

* Images: a duel view is 828x318 px, about 350 image tokens (pixels / 750); a full view 596x320, about 250; a
  look 780x1688, about 1,500 (the reader downsizes it). One match of 20 steps is about 7,000 image tokens.
* All in (tool calls, JSON answers, the agent's short notes): about 15,000 tokens a match when the fight ends in
  a KO in 10-15 s. A fight that runs the full 25 s at 400 ms steps needs about 65 steps and 15-20 presses, about
  35,000-40,000 tokens. Two matches per agent fit in 30,000-80,000 tokens of play.
* Wall time: a step costs 1.3-3x the game time it covers (one screenshot per 1/30 s and one ffmpeg call per
  view; a 400 ms step took 0.7-1.8 s, a 3 s step 4.4 s, more under load), plus the agent's thinking. The session
  above took 9 minutes of wall time for 27.7 s of game time.
* Disk: frames are about 45 KB each (390x844 JPEG), 1,350 KB per game second, about 40-80 MB a match; views
  about 40 KB each. Keep them under captures/ (git-ignored).

Default step 400 ms with 4 frames 100 ms apart: a DUCK pressed after the step in which the 850 ms warning first
shows lands at most 400 ms into it, and one step later at most 800 ms in, still inside; a BAP after the step that
shows the reply (950 ms) the same.

### Briefing a player agent

Give it the control port, the honesty label above and the API table, and tell it to decide from the views and
looks only: no reading `summary.json`, `log.jsonl`, the game's source or its window state before `/finish`, and
no rules beyond what the game itself shows (the lesson teaches the two pads). Ask it to note, per step, what it saw
and why it pressed, so a reviewer can check its reading against `match.mp4` afterwards. One agent per stepper
process and port; each session needs its own `--out` folder.

On the build this was made on (headless Edge 159), a pad sometimes vanishes from the picture after a press in a
rematch fight while its button still takes touches (see the bots' "presses with no pad answer"). It happens without this
harness too (plain real-time Playwright, no init scripts, no fake clock): the pad body's computed `visibility`
reads `hidden` under a visible button, and writing any inline style on the body brings it back at once, so the
engine is holding a stale style; a bare page with the same CSS and animations did not reproduce it. A person
would tap where the pad was; `/press` still finds the button's box, and the referee's `summary.json` says what the
finger landed on.
`session.json` records the browser version.

## Real-time scripted players (bots)

```
node tools/stepplay/bots.mjs --url http://127.0.0.1:<port>/ --profile all --matches 3 --out captures/<you>/bots
     [--video] [--seed 101] [--viewport 390x844] [--dpr 2] [--lesson]
```

All seven profiles at 3 matches each took about 6 minutes of wall time here. `--report` rebuilds the summaries
from the `<profile>.json` files already in `--out`.

| Profile | Presses |
|---|---|
| `careful` | DUCK 230 +/- 50 ms after each warning starts, BAP 200 +/- 60 ms into each reply (privileged timing) |
| `beginner` | 380 +/- 120 ms reactions, 20% early ducks (in the chew), 15% missed warnings, an idle BAP in 35% of chews (privileged timing) |
| `masher` | alternate DUCK and BAP every 90-140 ms from the round's intro |
| `duckspam` | DUCK every 120 ms |
| `bapspam` | BAP every 120 ms |
| `idle` | never presses |
| `kid` | one to three taps a second at random spots on a pad, 70% the bigger one, 10% the arena |

Each match runs from the title's `Tap to fight` (the first) or the result card's `Rematch` to the result screen;
the device has finished the lesson unless `--lesson` (the lesson waits for a DUCK, so `idle` would never leave it).
All profiles use the same fight seed, so they meet the same Cash; rematches raise the round index (round one opens
swat, swat, guard, swat, double; from the first rematch the guard and the double come first). Per profile it
writes `<profile>.json` and `<profile>.md` (outcome, KO or timeout, KO time from the clock start, the game's
presses, both cats' nerve at the end, the achieved DUCK reaction per warning, the event counts, latency) and
`summary.md` / `summary.json` for all profiles. `--video` records each profile's page (Playwright screencast,
real time; it loads the machine, so do not read latency from a video run) to `<profile>/match.mp4`.

**Latency** is press-to-visible-answer, measured in the page on the real clock: from the pointerdown's
`timeStamp` to the first requestAnimationFrame callback in which the pressed pad's body is visible and shows a
pressed look of its own (the squash transform, or the face's dip with reduced motion, from an animation the press
started: the probe notes the pad's animations in the capture phase, before the game's handler, and waits for a new
one, so a squash still running from an earlier press cannot answer a later press of a spamming profile). It is
reported as the callback time minus the stamp (`medianMs`, `p95Ms`) and as the frame timestamp minus the stamp
(`rafMedianMs`, `rafP95Ms`). A pad press with no visible squash of its own within 30 frames counts under "presses
with no pad answer" (`misses`, with the reason: refused, or the pad body not drawn). Each match also keeps its
press logs, ms from the round start: `sentLog` (what the bot sent: pad, decided at, hold) and `pressLog` (what the
game took: kind, time), so a profile can be checked against its label. It is not
event-to-next-paint and not touch-to-photon (that needs a camera filming a phone). Measured here (two runs of
all seven profiles, 3 matches each, production build, a desktop shared with other agents): about 1,030 samples
per run, p50 40-41 ms and p95 about 50 ms, nearly all in the first frame after the press; it is the event's
wait for the next frame on a loaded machine, not a phone figure.
