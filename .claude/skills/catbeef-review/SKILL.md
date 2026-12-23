---
name: catbeef-review
description: Capture Cat Beef frames, beat sheets, concept-vs-game comparisons and recordings with headless Edge, probe poses and cameras in the anim lab, and run an honest scored review cycle.
---
Use this before judging any visual, acting or camera change. A build pass is not a visual review.

## Run the shared dev server once
`npx vite --port 5173 --strictPort` (leave it running). Captures use headless Edge on the GPU (`--browser msedge`, the default).

## Review pack (whole round, deterministic)
`node tools/review-pack.mjs --label <name> [--seed 7] [--no-video] [--no-quarter] [--no-perf]`
writes `captures/review/<name>/` (git-ignored):
- `beats/NN_<beat>.png` and `beats_sheet.png`: stills at event-derived times (intro, chew, growl, charged, tell, struck, dodge, counter1, counter2, finisher windup/hit, koHit, launch, boxes, victory, sleeper, result, plus the bap beats when the plan plays them: bapBar, bapHit, bapBlocked, cheapShot, guardUp; 22 in seed 7 attract). Each still waits 450 ms of wall-clock time after the seek, because HUD cross-fades run on CSS/WAAPI time, not the sim clock; a still taken right after a seek shows two callouts mid-fade.
- `compare/<art>.png` and `compare_sheet.png`: concept art (left) against the matching game beat (right) for art 01, 02, 03, 04, 05, 06, 07, 08 and 12.
- `round.mp4` (1x, 30 fps), `counters_quarter.mp4` (0.25x), `perf.json` (real-time frame times, draw calls, triangles).
Always open the PNGs with Read and look. Compare against `art/*.png`, not against memory.

## Single frames and sequences
`node tools/capture.mjs --url "http://localhost:5173/lab/anim.html?plan=attract&seed=7&glb=1&overlay=0" --w 390 --h 844 --dpr 1 --frames N --frame-eval "window.__lab.runTo(7960 + \${i}*70)" --outdir <dir>`
- Use a portrait viewport (390x844). On a landscape viewport the game draws a centred portrait column with dark bars.
- `--eval "<js>"` returns a value in the JSON summary (probe bone positions, clip lists, bounds).
- Tile with ffmpeg: `ffmpeg -i frame_%04d.png -vf "scale=200:-1,tile=8x1" -frames:v 1 sheet.png`. Windows ffmpeg has no glob input.
- The lab's sim clock is not the app's: the lab runs the round from its own t=0, the app adds the intro. Find times from events, never hard-code them across the two.

## Probing poses and cameras in the lab
`window.__lab` exposes `runTo(ms)`, `cast` (mango, cash, sleeper, spectators), `scene`, `camera`, `THREE`, `info()` and `post(fn)`. `post(fn)` runs after the director update and before render, so it can override the camera for a test shot:
```js
L.runTo(9300); L.post(() => { L.camera.position.set(0.48, 1.3, 1.28); L.camera.lookAt(new L.THREE.Vector3(-0.2, 1.19, 0.34)) })
```
Render several candidate shots in one capture with a `C = [...]` table indexed by `${i}`, then compare the tiles. To see where hidden geometry really is (for example the gold chain inside the fur), set `material.depthTest = false` and `renderOrder = 99` on that mesh for one frame only.
List live clips: `L.cast.mango.clips.map(c => c.name)`.

## Review cycle (AGENTS.md sign-off)
1. Build the pack and read every sheet yourself first.
2. Give independent reviewers separate lenses: art direction against the concept art, animation and game feel (use the quarter-speed video), gameplay and entertainment, performance and engineering (`perf.json`, phone budget). Give each reviewer the files, not your conclusions.
3. Score art direction /20, acting /20, responsiveness /15, humor /15, replay /10, audio /10, performance /5, short-form readability /5. Cite a file for every score. Mark anything not measured as untested. Do not reward a feature for existing.
4. Fix the highest-impact weaknesses first, capture again and compare against the previous pack.
Release blockers regardless of score: broken touch, clipped faces, unreliable restart.
