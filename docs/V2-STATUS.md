# Cat Beef V2: running status

This page tracks the V2 overnight upgrade described in `CatBeef-V2/`. It is updated at every checkpoint so an interrupted session knows the exact next test.

## Play V2 now

V2 is playable on `claude/cat-beef`. All four tracks run as one game: the beginner duel, the new cats, the recorded voices and the ending gags. The newest code, cc798c7, adds the fixes from review cycle 1 (see below).

    npm install
    npm run dev

Open the printed address, normally http://localhost:5173/.

- **First visit:** a short lesson teaches the two pads.
  1. Tap BAP once.
  2. When Cash's paw pulls BACK, tap DUCK.
  3. When he is stuck overbalanced, tap BAP.

  After the lesson, the DUCK pad glows softly in each warning until you have made two perfect ducks. Later visits skip the lesson. Help > Practice runs it again.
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

Review cycle 2 runs on cc798c7. Three fresh reviewers re-score the build without seeing the earlier scores, and check every cycle 1 finding. They also measure first whether the new pulses make beginners duck too early.

Three fixers then work at the same time:
- flow and rules;
- the cats, acting, camera and sound;
- the ending, the title reel and the comedy.

A merger brings their branches together, runs every test, and builds new captures and V1-against-V2 pairs.
