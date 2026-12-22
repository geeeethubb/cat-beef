# CAT BEEF  /  Marlin Deli

Two cats fight over the warmest spot on a car. A third cat gets there first.

This branch is the first playable encounter: Mango (orange tabby, gold chain) against Cash (black tuxedo) on a dented sedan outside the Marlin Deli. It's a portrait game for one thumb. Watch Cash's mouth: when the gum chewing stops, a paw is coming.

## Play it

Needs Node 24.

    npm install
    npm run dev          # http://localhost:5173 (on a desktop the game sits in a centred portrait column)
    npm run dev:phone    # serves on your LAN; open the printed Network address on a phone

Open the address Vite prints. The first load takes a few seconds while Vite prepares three.js, then tap the title. On a desktop, the browser's device toolbar (390x844, touch) gives the phone layout.

If `npm run dev` stops with an error:
- `Found another Vite dev process for this project at http://localhost:5173/`: a dev server for this folder is already running (Vite 8 allows one per folder). Open that address, or stop the other server (close its terminal) and run `npm run dev` again.
- `Port 5173 is in use, trying another one...` is not an error: open the address it prints instead.
- `npm.ps1 cannot be loaded because running scripts is disabled`: Windows PowerShell blocks npm's script shim. Run `npm.cmd install` and `npm.cmd run dev`, or use Command Prompt or Git Bash.
- Vite asks for a newer Node.js: install Node 24 (`node -v` should print v24 or later).

| Action | Touch | Keyboard |
| --- | --- | --- |
| Start, rematch | tap | Space or Enter |
| Growl while Cash chews (hold 400 ms to bank a charge) | press and hold | hold Space |
| Dodge when Cash goes silent and lifts a shoulder | swipe left | Left arrow or A |
| Counter after a dodge (two taps within 600 ms) | tap, tap | Space, Space |
| Finisher after a charged double counter | hold, release inside the ring (300–650 ms) | hold and release Space |
| Mute / pause | SOUND button / app switch | M / P or Esc |

The corner buttons show and switch the current setting: SOUND / MUTED, MOTION / REDUCED (reduced motion) and RIGHTY / LEFTY (lefty mirrors the dodge swipe to the right).

Checks:
- `node --test`: rules, sim, gestures, audio scheduling, camera follow, acting curves.
- `npm run typecheck`.
- `npm run e2e`: the phone playtest suite in Playwright (about 20 min, Microsoft Edge required).
  - Projects: three portrait viewports (360, 390 and 430 wide) with touch; frame rates of 30, 60 and 120 Hz; the production build.
  - Covers every timing boundary on both sides, late-delivered input, gestures, pause, restart and replay flows, face clipping and HUD overlap, frame pacing, and play without the art assets.
  - `node e2e/summarize.mjs` prints the results per spec and viewport.
  - `e2e/known-issues.spec.ts` keeps regression tests for the driver defects the suite found (all fixed).
  - Run one suite at a time.

Inspection pages while `npm run dev` runs:
- `/lab/anim.html`: the fight acting, with a deterministic `__lab.runTo(ms)`.
- `/lab/set.html`: the street set.
- `/?capture=1&plan=attract&seed=7`: a seekable capture mode used by `tools/review-pack.mjs` (stills, concept comparisons and a recording with sound).

How it is built: [docs/DESIGN.md](docs/DESIGN.md) (rules, input, timing) and [docs/CUES.md](docs/CUES.md) (sound). The 3D assets are made by headless Blender scripts in `assets-src/`, and every imported texture is listed with its source and licence in `assets-src/textures/PROVENANCE.md`. The cats' voices are public-domain recordings of real cats: see [CREDITS.md](CREDITS.md).

## Concept art

Open **gallery.html**; it works offline. The 11 PNGs in `art/` are generated concept stills. They are the visual target, not game assets.

## Original brief

> Read CLAUDE.md, GAME.md and art 01–07. Run node --test. Build the first playable Marlin Deli duel locally using the provided combat rules. Apply the acting and game-feel skills. Show me a running portrait game with one opponent, an expressive chewing tell, a dodge, counter, finisher and replay. Review it with phone-playtest and report what still differs from the artwork. Keep the roster, map and bosses for later. Follow CLOUD.md for GitHub checkpoints. No live deployment.

## GitHub

Read CLOUD.md first. Use the existing geeeethubb/cat-beef remote. Run node --test for local checks.

## First Reel

0–2s  “Why do cats chew invisible gum before they fight?” Match a permitted real clip to Cash's face.
2–5s  Reveal the hood and the neighborhood spectators.
5–11s  “He stops chewing. You duck.” Drop the sound just before the swipe.
11–17s  Two taps followed by one big slap. Let the box landing play without narration.
17–20s  “Guess who got the warm spot.” Hard cut to the sleeper. Loop to Cash.

Alternate concept hook: “What if street cats had a boxing league?” Invite people to name the next challenger.
