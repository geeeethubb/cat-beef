# Cat Beef V2: running status

This page tracks the V2 overnight upgrade described in `CatBeef-V2/`. It is updated at every checkpoint so an interrupted session knows the exact next test.

## Play V2 now

V2 is playable on `claude/cat-beef`. All four tracks run as one game: the beginner duel, the new cats, the recorded voices and the ending gags. The newest code, e3c9a82, adds the fixes from review cycles 1 and 2 (see below).

    npm install
    npm run dev

Open the printed address, normally http://localhost:5173/.

To play on a phone on the same Wi-Fi, run `npm run dev:phone` instead and open the "Network" address it prints on the phone. Sound starts on the first tap.

- **First visit:** a short lesson teaches the two pads.
  1. Tap BAP once. The camera cuts to Cash's offended face.
  2. When Cash's paw pulls BACK, tap DUCK.
  3. When he is stuck overbalanced, tap BAP.

  After the lesson, the DUCK pad glows softly in each warning until you have made two perfect ducks. Later visits skip the lesson. Help > Practice runs it again.
- **Rounds:** round one teaches with plain swats. From the first rematch Cash also opens with his guard (paw up front: wait, then duck) and his double swat (two stamps on the hood, then two swipes).
- **After a first win:** tap from 1 s after the knockout to jump to HOOD STOLEN; tap again to rematch.
- **Keys:** Space or Enter is BAP, and A or the left arrow is DUCK.
- **V1 rules inside V2:** add `?controls=classic` to the address, or use the Classic toggle on the title screen. V1 itself is still at commit 522a909 (see below).
- **Voices:** `?chew=A` plays the V1 la-wu voice, and `?chew=C` plays a two-take variant. The blind A/B/C listening page is `/lab/audition.html` (dev server only).
- **Never tested:** a real phone, a human listener and a first-time player. Every number on this page comes from headless Edge on a desktop.

## Baseline (V1, kept for comparison)

- **V1 commit: 522a909.** This is the last build before V2 work started. It has the classic rules: hold to growl, release to bap, swipe to dodge, a double-tap counter and a hold-release finisher.
- **Main before V2 code: 58c9878.** This is 522a909 plus two things:
  - the perf2 port (context-loss pause, the 120 Hz stride and the late-input hold);
  - the V2 kit (`CatBeef-V2/`) and its three skills.
- **Checks on 58c9878:**
  - `node --test`: 502 of 502 pass, including the kit's 9 lab tests.
  - The typecheck is clean.
  - e2e: 138 of 138 pass for phone-390, prod-390 and hz-390. This run was on the identical perf2 tree, 55af24f.
- **V1 review pack:** captured from a frozen V1 server with `node tools/review-pack.mjs --label v1`. It has 22 beats, 9 concept comparisons and 0 errors. The files are in `captures/review/v1/`, which is not in Git.
- **Control lab:** `node --test CatBeef-V2/lab/rules.test.mjs` passes 9 of 9. The two-button page `CatBeef-V2/lab/controls.html` was played by a script:
  - a quick slap, then BLOCKED on a second bap;
  - a duck at 1614 ms gives PERFECT DUCK, then a bap at 1912 ms gives a double slap;
  - an early duck at 714 ms gives EARLY, then Cash lands his swipe at 2603 ms.

### How to play V1 again

    git worktree add ../cat-beef-v1 522a909
    cd ../cat-beef-v1 && npm install && npm run dev

Once V2 lands, the classic rules will also stay inside V2 behind `?controls=classic` and a settings toggle.

## Integrated so far

- **cb8909d: cats3 and the V2 art stage.**
  - **What changed:**
    - Soft fur masses replace the shards on the tails, bib, cheeks and chest.
    - Large designed planes replace random triangles.
    - Cash's muzzle is one wedge. His jaw pivot moved 10 mm toward the ear base, and his white runs continuously from chin to chest.
    - Every cat has toe grooves, heel points, a tail rooted in the pelvis and a shoulder-blade ridge.
    - A failed model load is now logged instead of falling back silently.
  - **Verifier verdict: merge with notes.** Its honest summary: "cleaner, but still not the cats in the pictures". At game size the cats still read as long faceted bodies. It also found two mouth regressions:
    - a dark bar on Mango's half-open mouth;
    - a box-shaped gape on Cash in the loss close-up.

    A follow-up pass (cats4) is working on those, plus fuller body volumes and readable eyes.
  - **Checks:**
    - `node --test`: 503 of 503 pass.
    - The typecheck is clean.
    - e2e on phone-390 (boot, flows, readability, captures, bap): 29 of 29 pass.
- **8633dda: V2 sound.**
  - **What changed:**
    - Cash's chew is one whole recorded yowl per breath (CC0, bsb-0903), with his jaw on that take's annotations and a gum chomp between yowls.
    - Mango taunts with a short low grumble.
    - The blocked bap has a new clack sound.
    - The BIG SLAP leads every other hit by about 3 dB.
    - One cat voice sounds at a time.
    - A phrase dropped by a late frame or a pause joins where the jaw is.
    - `?chew=A` brings back the V1 voice and `?chew=C` a two-take variant.
    - A blind A/B/C page is at `/lab/audition.html` (dev server only).
  - **Review:** partial pass, then all seven required fixes were made. Of 135 phrases, 132 now play whole. Nobody has listened to any of it yet; every number is an automated measure.
  - **Checks:**
    - `node --test`: 836 of 836 pass.
    - The typecheck is clean.
    - e2e on phone-390 (boot, flows, readability, captures, bap, audio): 36 of 36 pass.
- **23dd959: cats4.**
  - **What changed:**
    - Plusher fighters: 5 to 9% more silhouette area and a deeper chest.
    - Cash's eyes are now bright yellow almonds with 2.5 to 3 times the iris area.
    - Mango's half-open mouth has a pink slit instead of a black bar.
    - Cash's loss gape is narrower and lit.
    - Softer hackle tufts, so far seen only in the lab.
  - **Verifier verdict: merge with notes.** Its summary: "at game framing these are cats, not boxes", but the surfaces are still hard flat facets, the torsos still read long, and the slit pupils are hidden by Cash's lids and gaze. It named three next gains:
    - a crouched default stance;
    - lids at 0.40 or less;
    - softer planes with fur breakup on the edges.
  - **Checks:**
    - `node --test`: 836 of 836 pass.
    - The typecheck is clean.
    - e2e on phone-390 (boot, flows, readability, captures): 12 of 12 pass.
- **b589f18: the V2 core, wired into the other tracks.** This is the playable V2.
  - **What it brings:**
    - The beginner duel: DUCK and BAP pads, six nerve pips, 25 s, the lesson, hints, the help card, result cards, the "Can you dodge twice?" crown, and the attract reel.
    - V2 acting for every move: Cash's crouched warning with a trail, his shield paw, the double swat, Mango's quick, double and big slaps, the pancake duck and the wobble.
  - **Wiring:**
    - The blocked bap plays the new clack with Mango's grumble, plus the dust puff.
    - Cash's warning goes silent through the sound track's own path: every phrase ends before the warning.
    - The double's shoulder pumps and the wobble have soft synthesized sounds.
    - The deli bag crunches.
    - A first V2 win of a session reaches HOOD STOLEN.
  - **Checks:**
    - `node --test`: 924 of 924 pass.
    - The typecheck is clean.
    - e2e (headless Edge): 176 of 176 pass for phone-390 (every spec), hz-390 and prod-390.
    - The V2 and ending specs pass 36 of 36 on phone-360 and phone-430.
  - **Known weaknesses:**
    - The still duel shot shows the faces at about half the size of V1's close-ups.
    - The double's pulses still look like the shield.
    - Mango's face turns away at his counters.
    - A sharp player can win in 6 s.
    - The mix has never been heard.

  Review cycle 1 ran on it. Its scores and fixes are in the next section.
- **b0229d3: the V2 ending**, after the two cross-track fixes. This is the ending's 13 commits plus two fixes:
  - the replay audio test waits for the loss gag's cut back to Cash;
  - the seated rivals' forepaws are planted.

  Checks:
  - `node --test`: 842 of 842 pass.
  - e2e on phone-390: 44 of 44 pass.
  - The ending and audio specs pass on 360 and 430 (12 passed).
  - hz-390 and prod-390: 57 of 57 pass.

## Review cycle 1 (on b589f18) and its fixes (cc798c7)

Three independent reviewers checked b589f18 in headless Edge at 360, 390 and 430 px wide. Nobody played it on a phone and nobody listened to it.

- **Art sign-off (AGENTS.md): 61 out of 100.** The release target is 85. There was no release blocker: touch worked, no face was clipped while the player had to decide, and every rematch restarted.

  | Area | Score |
  |---|---|
  | Art direction | 11/20 |
  | Acting | 12/20 |
  | Responsiveness | 11/15 |
  | Humour | 9/15 |
  | Replay | 6/10 |
  | Audio | 6/10 |
  | Performance | 3/5 |
  | Short-form readability | 3/5 |

- **First minute:** comprehension 7/10, control clarity 8/10, humour 9/15, readability 3/5. V2 is far easier to understand than V1. The first tap gives a free bap, the two pads are large, and the lesson waits for each verb.
- **Robustness:** 7/10, responsiveness 12/15, restart and replay 9/10. The full e2e matrix passed 374 of 374 at 360, 390 and 430, at 30/60/120 Hz and on the production build. Classic fight logs match V1 exactly.

### Fixed in cc798c7

Eleven commits, each re-measured the way the reviewer measured it:

- The title's tap starts the fight on the press. Before, it waited for the finger to lift.
- After the lesson, the DUCK pad glows softly in each warning until two real perfect ducks. Before, only BAP ever lit up in real rounds.
- A missed duck shows its reason without words: a small picture of Cash's pulled-back paw beside the hint, and a pop on the DUCK pad.
- The "Paw up front" shield hint fades when the shield drops. It used to stay on screen under PERFECT DUCK.
- Blind rhythms no longer win. A fixed duck-then-bap beat used to knock Cash out 6-0, and a duck every 800 ms kept Mango untouched.
  - The early duck's wobble now lasts 1000 ms, longer than the 850 ms warning.
  - Over 312 blind rhythms, the mean win in round one fell from 11.8% to 1.5%. These are bot models on 20 seeds, not people.
  - The trade: a duck less than 150 ms before the warning now takes that swat. The modelled beginner's round-one win rate falls from 80.3% to 73.5%, inside the 55-80% target.
- The duel lens is about 19% closer on the faces: field of view 50 to 45 degrees, 10 cm closer, aimed toward Cash.
- Cash's lids open to 0.40 at most outside blinks, and both cats' eyes turn less. His eye now reads as a yellow almond instead of a sliver.
- The double swat's two shoulder pulses cock the paw back over the shoulder. They used to raise it forward and look like the shield.
- Mango's dizzy whistle is now heard after an early duck.
- One cat voice at a time: Cash's reaction yelp plays only when no other voice would overlap it.
- A fighting crouch, after the unported `stance` branch: chest sunk between the forelegs, back arched, head low and forward, elbows bent. It applies in beginner rounds only, and classic rounds keep V1's stance.

Checks on cc798c7:
- `node --test`: 929 of 929 pass.
- The typecheck is clean.
- e2e: 176 of 176 pass for phone-390 (every spec), hz-390 and prod-390.
- The V2 and ending specs pass 36 of 36 on phone-360 and phone-430.
- A fresh clone of the public branch installs with `npm ci`, builds with `npm run build`, and boots with `npm run dev` into the title and the lesson with no page errors. This was checked on 36055d5.

### Still open after cycle 1

- The faces are still smaller than in V1's close-ups: Cash's head is about one sixth of the frame width.
- The cats still read as faceted, with flat planes on the faces and torsos, painted stripes and small pupils. Against the concepts this is still the biggest gap.
- Cash's cocked paw is cut by the right edge at 360 and 390 in some warnings.
- Mango's pancake sinks into the hood. The hood hides it in game frames.
- A brief hitch of about 270 ms follows the first tap of a session. V1 had the same.
- A first win cannot be skipped for about 5 s.
- A BAP exactly at the reply's close misses in the browser.
- Sharp players still win in about 5 s and never meet the guard or the double.
- The quick slap reads as a jab, and Cash does not react to the big slap's windup.
- HOOD STOLEN's double take is too small to read, and the title reel cuts Cash's gloat.
- The pulses now share the warning's shape. Cycle 2 first measures whether this makes beginners duck too early.

## Review cycle 2 (on 251fe50) and its fixes (e3c9a82)

Three fresh reviewers checked 251fe50 (the cc798c7 code) without seeing cycle 1's scores, at 360, 390 and 430 px in headless Edge. Again nobody played it on a phone and nobody listened to it. Every "player" below is a script.

- **Art sign-off: 61 out of 100 again** (11, 12, 11, 9, 6, 6, 3, 3 in the table's order). Cycle 1's fixes moved no score. No release blocker.
- **First minute:** comprehension 7/10, control clarity 7/10, humour 8/15, readability 3/5.
- **Robustness:** 7/10, responsiveness 10/15, restart and replay 7/10.
- **The main finding: cycle 1's pulse change made things worse.** Cash's shoulder pulses put his paw where the warning puts it. Two scripted players that react to the picture ("paw back, duck") ducked early on every double: 24 of 24 and 27 of 27. They took 1.5 to 1.7 hits per double. A player timed from the game's own events took none.
- Other findings: the warning paw was still cut at the right edge, the first win still locked input for 5 s, a fixed blind rhythm (DUCK every 1650 ms, BAP 300 ms later) still won 15 of 20 rounds, the first 10 s had no laugh, HOOD STOLEN was too small to read, and the replay-callout e2e test failed at 360 and 430.

### Fixed in e3c9a82

Four fixers worked at the same time and a merger brought their 32 commits together, with one conflict in `src/render/layout.json`, where both sides were kept. Each fix was re-measured the way the reviewer measured it. All figures come from scripts in headless Edge or from the node simulation.

- **Rules and flow:**
  - **The pulses have their own shape.** Cash's near paw stamps the hood twice, low and planted, instead of cocking back. In the reviewer's own picture test, early ducks at the double fell from 24 of 24 to 0 of 20.
  - **A duck on a pulse is forgiven.** At a 300 ms reaction, a duck on the first pulse used to be struck 199 times in 200; now 0. The hint says "Shoulder bumps: wait for the swoosh".
  - **Blind rhythms lose.** Cash pounces 100-150 ms after a flinch, and his recovery beats are seeded ranges. Over 312 blind rhythms on 20 seeds, the best one now wins 0, 2 and 2 rounds in rounds one to three. It used to win 15, 8 and 5.
  - **Sharp players meet every move.** From the first rematch the guard and the double open the round, so a fast player meets both before the KO in 20 of 20 seeds. Round one stays the teaching round.
  - **The modelled beginner** now wins 66%, 62% and 58% of rounds one to three. It won 73.5%, 65% and 65.5% before. The target is 55-80%.
  - **A BAP exactly at the reply's close counts** in the browser as in the simulation.
  - **A first win can be skipped** from 1 s after the KO. The first tap jumps to HOOD STOLEN, the second rematches.
- **The picture:**
  - **The cats shade as soft volumes.** Their normals are softened zone by zone at load; ears and brow keep their crisp planes. Plane-edge pixels on a clay turntable fell 29% on Mango and 25% on Cash. The meshes are unchanged.
  - **Painted fur:** fur-tip stripe edges, broken bands and fur locks on Mango, Cash and the sleeper. The ragged edge of Mango's stripes went up 42%.
  - **Pupils read where the cat looks at the lens:** a wider painted pupil and a brighter catchlight. In the duel, where Cash looks away from the lens, they still do not show.
  - **A lower, closer duel lens** at hood height. The empty hood band shrank from 22% to 17% of the frame.
  - **Cash's warning paw stays whole**, 26 to 34 px inside the right edge at 360, 390 and 430.
- **Acting and comedy:**
  - **The free bap is the first laugh.** A 520 ms close-up on Cash's face: head whipped, eyes squeezed, ears flat, a stunned beat and a slow stare back.
  - **The quick slap swats instead of shoving.** A 60 ms draw, an arc down onto the cheek, a wrist flick and half the lunge; Mango's head travels 47 px instead of 89.
  - **Mango's pancake lies on the hood.** His chest is 1 to 8 mm above the metal; it used to sink 65 to 70 mm into it.
  - **The early duck's wobble shows** at phone size.
  - **The big slap:** Cash dreads it from the press, and there is an 80 ms hit-stop at contact.
- **The ending:**
  - **HOOD STOLEN is restaged** after concept 07: a low wide, a push-in to a two-shot, a side-eye, then both heads turn to face each other. Faces are 43-46 px across in the wide and 60-65 px in the two-shot; they were 32-35 px.
  - **One headline at a time:** YOU WIN shrinks to a small badge once HOOD STOLEN is up.
  - The judge's "10 + fish" card stays whole.
  - The title reel holds the loss through Cash's whole gloat.
  - The deli bag's bites sound like paper.
  - The spectators startle at big hits.
- **Sound and performance:**
  - **The first tap is lighter.** The AudioContext is built at load and only resumed on the tap. The first press's handler takes 19-25 ms instead of 126-136 ms.
  - **The HUD is pre-painted on the title**, so the first frames of the fight don't wait. On a cold first round at 1x the worst frame fell from 267 to 67 ms; at 4x CPU throttle from 267 to 200 ms. These are single runs on a shared desktop GPU.
  - **Exported soundtracks** pass through a true-peak limiter at -1.5 dBTP.

Checks on e3c9a82:
- `node --test`: 946 of 946 pass.
- The typecheck is clean.
- e2e: 212 of 212 pass. That is 176 for phone-390 (every spec), hz-390 and prod-390, plus 36 for the V2 and ending specs on phone-360 and phone-430.
- The replay-callout test, `e2e/v2.spec.ts:428`, passed all four times it ran. It is intermittent: it failed in two earlier fixer runs. Its cause is not yet found.
- The diff has no secrets, absolute paths or account names, in text or inside the six changed GLB and JPEG files. Every commit carries the repo's noreply identity.

### Still open after cycle 2

- **HOOD STOLEN is still far from concept 07.** The rivals sit upright behind the sleeper with their mouths open instead of peeking over the hood edge with their paws on the metal. The sleeper reads as a long striped loaf, face down, not a curled donut.
- **The faces are still small in the duel:** Cash's head is about 60 CSS px across in the warning. Mango's rear half is cut by the left edge.
- **The title is weak against concept 02:** the cats are small, with no arched backs or puffed tails, and a faded "QUICK SLAP!" from the title reel shows over the title. The same faded callout stays up during the double's first pulse, the beat where the player must wait.
- **The free-bap close-up:** Cash's squeezed eyes read as dark sockets, and Mango's paw is a featureless beige wedge.
- **After a big slap in mid-round**, the reaction close-up cuts Mango's face out of frame for about 500 ms.
- **A forgiven pulse duck still sounds like a mistake** (the dizzy whistle and Cash's brow raise).
- **The cats' surfaces:** the open mouth is still a boxy red slot, there is no fur breakup on the silhouettes, the hackles never rise, and the tails are out of frame in the duel.
- **The DUCK pad is cyan, Cash's colour.** This is only a prediction that it could read as his button; it needs a first-time player.
- **Sound:** the review pack's `round.mp4` still peaks at +0.9 dBTP after AAC encoding, and the render has a few near-full-scale one-sample steps that may be audible clicks. Nobody has listened.
- **Performance:** at 4x CPU throttle there is still a 200 ms frame 308 ms after the title tap. The first load is 14.7 MB.
- **Never tested:** a real phone, a human listener, a first-time player.

## How V2 was built

Each track below was built on its own local branch from 58c9878 and reviewed independently before it was integrated. All of them are now on `claude/cat-beef`.

| Track | Branch | Scope |
|---|---|---|
| Core | `v2core` (and `v2act`) | Beginner rules: two pads (DUCK, BAP), 6 nerve, 25 s, the first-minute lesson, Cash's moves (swat, guard, double swat), hints, results, practice, the dodge-twice challenge, the classic switch. Also acting and camera for the new moves. |
| Ending | `v2end` | Hood contact P0 (one hood-local height query, contact markers, signed clearance). The loss, victory and sleeper gags. |
| Sound | `v2sound` | SOUND.md: diagnostics, failure-mode tests, A/B/C renders matched for loudness, a blind audition page, recorded take B as the default, jaw motion from annotations, Mango's grumble, the clack, the audio3b fixes. |
| Cats art | `cats3` | Rounder cats: soft fur masses, Cash's continuous muzzle wedge, eyelids and iris highlight, a curved chest, Mango's shoulder blade, hocks, tail root and paws. |
| Sound survey | (research only) | New CC0 or public-domain cat phrases, with pitch contours measured and licences checked. |

### Reviews so far (02:40)

- **Ending: partial pass. A fix round is running.**
  - Hood contact is fixed. The sleeper used to sink 69 to 85 mm into the hood. Now every skinned vertex is within 1 mm of the metal. The reviewer checked this against every car mesh on four sleeper seeds, at maximum suspension travel, after a replay, and at 30 and 60 Hz.
  - One contact defect is left. On seed 7, the first frame of HOOD STOLEN puts both rivals' tails 60 to 90 mm into the windshield.
  - All three gags work, can be skipped and keep faces in frame. As comedy they are weak:
    - the bag sits empty for 0.7 s before Mango appears;
    - the victory judge is a dark silhouette;
    - the sleeper's payoff lands at 2.4 s, and the title reel cuts it off.
  - Scores: ending art 6/10, humour 5/10, contact 8/10.
- **Sound: partial pass. A fix round is running.**
  - Default B plays one whole recorded yowl per breath: a CC0 take by Joseph SARDIN. Cash's jaw follows that take's annotations.
  - Required fixes:
    - Too many phrases are planned with a cut tail: 34% now, capped at 10 to 15%.
    - A late frame or an unmute should join the phrase, not drop it.
    - The BIG SLAP must lead the other hits by at least 2 to 3 dB.
    - The blind A/B/C page needs opaque file names.
    - The chew must read with sound off. B opens the jaw once per chew, where V1 opened it 8 to 10 times.
  - Scores: audio 7/10, naturalness 7/10, timing 8/10.
- **Core: rules and acting are done. Pads, HUD and results are being built.**
  - `node --test`: 575 of 575 pass.
  - The classic-mode e2e suites pass on phone-390, hz-390 and prod-390.
  - The balance figures below come from bot models over 400 seeds, not people:
    - the honest bot wins 99.8%;
    - the beginner bot wins 73 to 80%;
    - random slow tapping wins 9%;
    - spamming and doing nothing always lose.
- **Cats4: building.**

A trial merge of the four tracks onto main produces only three conflicts, and in each one both sides can be kept: the imports, fields and constructor in `director.ts`, and the camera list in `layout.json`. One behaviour must be wired by hand. The blocked bap in the V2 acting still plays a stand-in sound instead of the sound track's new `clack` cue.

## Known unresolved items carried into V2

- Perf2 regressions accepted with conditions:
  - Catch-up stalls in the title reel (179–270 ms), in Replay at 4× CPU throttle (1269 ms), and in skip (341–481 ms).
  - GPUs without a timer query step down slowly (about 14 s).
  - The busy ring shows late.
- Audio3 regressions, now handled by the sound track:
  - The BIG SLAP is quieter than the counter slaps in the phone band.
  - Cash's grumble overlaps the next la-wu on 3 of 5 seeds.
  - REPLY_DUCK ducks the classic growl by about 6 dB.
- Never tested:
  - A real phone. Every measurement so far is headless Edge on a desktop.
  - Human listening.
  - A first-time player.

## Next test

Review cycle 3 runs on e3c9a82, the same way as cycle 2. Three fresh reviewers re-score the build without seeing the earlier scores and check every cycle 2 finding: the first minute and the fun, the art sign-off, and robustness and rules. First they measure whether the new pulse stamp and the forgiven pulse duck hold up for players who react to the picture.

Four fixers then work at the same time:
- flow, rules and the HUD;
- the cats' look;
- the acting, the camera and the sound;
- the ending and the comedy.

A merger brings their branches together, runs every test, and builds new captures and V1-against-V2 pairs. The main targets are the gaps against the concepts: bigger faces in the duel, the title's arched standoff from concept 02, and HOOD STOLEN's peek and curled sleeper from concept 07.
