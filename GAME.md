# One warm hood • First encounter

Cash stops chewing just before he hits. The player should eventually ignore the prompt and watch his mouth. Keep Mango left, Cash right throughout active combat. The reverse shots in the art are for intros and replays. Use the low side angle of 04 for the move sequence. Stage angular adult cat models on a dented sedan, with a low amber key, cool concrete, elevated train, spectators and a worn deli awning. Preserve the gold chain as a closed loop. Shorten exaggerated forelegs to plausible reach by moving the shoulders.

## Beginner rules (V2 default)

The default duel (CatBeef-V2/PLAY.md): two verbs that fire on press, BAP and DUCK. No hold, release meter, double tap or swipe. Both cats have six nerve points. The 25-second clock starts at the first real chew. Rule numbers live in combat.mjs `beginner`, the judgement in `beginnerMove()`, the beats in src/tuning.ts `beginner`. src/sim/beginner.ts sequences the round with the classic Round's driver surface. The classic rules stay available behind ?controls=classic or localStorage catbeef.controls = classic.

1. Cash chews for an irregular stretch: 1.2-1.9 s in the first round, 1.1-2.1 s in the second, 1.0-2.3 s from the third. A BAP while he chews exposed is the quick slap: Cash loses one nerve, once per exchange, and his forward shield (paw forward, pad facing Mango) stays up for the rest of the chew. A BAP into the shield is a clack: paw meets paw, no damage, and Mango is off balance for 350 ms. The first clack of an exchange shows the hint "shield". Cash also chews a whole chew behind his shield after a press during his recovery (rule 6).
2. The warning: Cash pulls his paw BACK and freezes his jaw, silent, for 850 ms. DUCK anywhere inside it is a perfect duck: Mango pancakes and the paw sails overhead. A DUCK stamped exactly at the warning's end is too late. At the end the swat lands and Mango loses two nerve. Every struck shows one hint: "duck-back", or "twice" on a double's second swipe, or the reason Mango could not duck ("too-early", "not-now", "shield"). A BAP in the warning whiffs: the paw holds 130 ms short and Mango is off balance for 300 ms.
3. A perfect duck leaves Cash stuck with his paw in the air for 950 ms, the reply. One BAP in it, up to and including the close, plays two rapid swats automatically: the double slap, Cash loses two. After two perfect ducks in a row, the reply's counter is the signature big slap: Cash loses three. A landed swat resets the count, and the big slap uses it up. A DUCK in the reply keeps Mango down and ends the reply. A reply that runs out ends the exchange with no damage either way.
4. An early DUCK, before the warning, pancakes and rises: Mango is off balance for 1000 ms, longer than the 850 ms warning, and during a chew Cash raises his shield for the rest of that chew because he saw the flinch. An early duck more than 150 ms before the warning leaves the warning's tail for a second, proper duck; one closer to the warning costs that swat. A DUCK while off balance is not accepted and grows the wobble, and a BAP falls short (a whiff). Any press while off balance keeps Mango off balance at least 1300 ms after that press. Mashing, random tapping or a fixed rhythm therefore never keeps Mango invulnerable and rarely lands slaps. A warning that starts while Mango still wobbles from an early duck shows "too-early" when the swat lands.
5. Cash's choices, taught one at a time. Round one opens swat, swat, guard, swat, double. Round two opens swat, guard, double. From round three he opens with a swat. After the opening he draws from a seeded shuffled bag: swat, swat, guard and double, or from round three swat, guard, double and double. The guard: after the chew his shield stays up for 1100 ms, then he chews again for 0.5-0.9 s and swats, so a guard always ends in a warning. The double: two shoulder pulses inside the chew (700 ms and 350 ms before its end), then two warnings of 850 ms each, 450 ms apart after the first swipe. The first duck opens no reply. The second opens a 1250 ms reply. Every attack is readable before input. Chews and choices are seeded per seed and round index, each from its own stream, so presses never shift them.
6. After an exchange Cash recovers before the next chew: 800 ms after a swat lands, 900 ms after a double slap, 1200 ms after a big slap, 600 ms after a missed reply. Any press while he recovers, a second tap after the counter included, makes him wary: his next chew opens with his shield up, so it offers no quick slap. One BAP is the whole counter.
7. The first encounter is a lesson before the clock, with no damage. The BAP pad lights: a tap is a free playful bap, and the lesson moves on 1100 ms after the first one, or 3.9 s after it starts without one (the 1.4 s intro plus 2.5 s). Then Cash's warning holds, and no swat comes until the player ducks. The DUCK opens a held reply that waits for its BAP: two swats play, and 1300 ms later the real round's first chew starts the clock. The lesson runs on a device's first fight (localStorage catbeef.lessonDone) and from Help > Practice (window.__catbeef.practice()). Lesson rounds skip the separate intro. After a lesson, the DUCK pad glows softly through each warning until the player has made two real perfect ducks, rematches included (src/tuning.ts `beginner.duckPromptDucks`). The BAP pad glows in every reply.
8. End at zero nerve (KO) or at time-up: more nerve wins, equal nerve is a tie. A timeout during a warning, a gap or a reply lets the exchange finish first. The sleeper reveal follows a win only. As in the classic rules it is forced until the session's first win, so the first-encounter win always reveals him. Later wins reveal him 34% of the time. A press at least 700 ms after the end asks for a rematch, once the result screen allows it.

Keys: Space or Enter BAP, A or ArrowLeft DUCK, key repeats ignored. Until the HUD's pads land, touch is BAP anywhere except a temporary bottom-left DUCK corner, mirrored for left-handed mode. Judge every press at its own timestamp, never by frame. The same seed and presses give the same round at any frame rate.

Measured with seeded player models on 400 seeds (node src/sim/tools/balance-v2.ts; bots, not people):

* An honest reader wins 99.5% of round one and 98.8% of round three.
* A modelled beginner wins 73.5% of round one and 65.5% of round three.
* No input, mashing BAP, DUCK or both, random taps every 150-900 ms and one BAP per chew all lose every round.
* Slow random tapping every 0.4-1.4 s loses 98.5% of round one and 98.8% of round three, and wins 1.5% and 1.3%.
* Blind rhythms (node src/sim/tools/balance-v2.ts --blind: 312 rhythms, a DUCK every 0.6-2.4 s from two offsets, a BAP 0, 300, 600 or 900 ms after each, jitter 0, 40 or 80 ms, 20 seeds): mean win 1.5% in round one and 1.3% in round three, 11 and 8 rhythms win more than 10%, and Mango goes unhit in a tie 0.5% and 0.4% of the time. The best is a DUCK every 1650 ms with a BAP 300 ms after, metronome-exact (15 of 20 in round one; 11 of 20 with 40 ms of jitter). A metronome DUCK every 1050-1200 ms still ties unhit in up to 40% of its rounds.

Seven rule choices came from these measurements:

* The swat costs two.
* Any press while off balance keeps him off balance at least 1000 ms after the press.
* An early duck raises Cash's shield.
* A DUCK in the reply ends it.
* A press during Cash's recovery makes him chew guarded.
* The big slap needs perfect ducks in a row.
* The early duck's wobble outlasts the warning (1000 ms), and a press inside a wobble extends it to 1300 ms (R3-01).

Without the first six, random taps every 150-900 ms won about 90% of rounds. Without the seventh (a 600 ms early wobble, a 1000 ms extension), a DUCK every 600-850 ms made Mango untouchable, because one accepted duck always fell inside each warning, and a DUCK every 1050-1200 ms with a BAP 600 ms after it won 20 of 20. Blind rhythms then won 11.8% on average in round one, and 81 of the 312 won more than 10%. The trade, chosen for the first encounter: a player who ducks within 150 ms before the warning now takes that swat with the "too-early" hint, where before they could duck again. This moves the modelled beginner from 80.3% to 73.5% in round one, inside the 55-80% target. Watching Cash becomes the only way to win.

## Classic rules (V1)

Tap to start a 20-second duel. Both cats have four nerve points. Use combat.mjs as the pure exchange and bap resolver. Send monotonic elapsed milliseconds relative to each phase, excluding pause. Build the gesture recognizer and round controller in TypeScript.

1. Hold to growl, release to bap. Mango can growl during Cash's irregular 1.2–1.9 second chew loop. Hold for 400 ms to bank a charge. Show a gold ring. The charge opens a 700 ms RELEASE TO BAP bar. Release 280–460 ms into it, inside the gold zone, to bap first: Cash loses one nerve and raises a guard paw for 0.9–1.4 seconds, then the rest of his chew resumes for at least 600 ms. Release before the zone and only the charge stays. Release after it, or hold to the end of the bar, and the swing whiffs. A bap into the raised guard is blocked. A whiff or a block earns Cash's cheap shot 220 ms later and costs one nerve. A bap keeps the charge. Allow a swipe while held. A charged player can skip further growls.
2. Cash falls silent and lifts a shoulder. Swipe left at least 32 CSS pixels within 420 ms to duck. Otherwise lose one nerve. Begin timing when the visible tell starts. Cash reads a flinch: a swipe during his chew, after its first 120 ms, earns the cheap shot. Ignore swipes before that grace and pre-swipes delivered after the tell starts. Mirror swipe direction for left-handed mode if offered.
3. After a dodge, tap twice in 600 ms for two points of damage. One tap gives one. Play the first tap immediately. Do not count the swipe release as a tap.
4. On a charged double counter offer a 1.2 second finisher window. Hold then release after 300–650 ms inside the glowing ring. Success costs Cash two more points. A miss spends the charge. The market unlock Gold Rush instead uses one tap in the same window for a rapid barrage. Never stack both.
5. End on zero or timeout. Higher nerve wins, tie triggers a car alarm. On a win Cash tumbles into boxes. Occasionally reveal the sleeper afterward. Keep the win even when the hood is stolen. Tap to rematch immediately.

Ignore extra fingers. Capture pointer, reset incomplete gestures on cancellation, pause on tab blur. Support keyboard equivalents. Use the clock for outcomes, never the rendered frame count. A clean first exchange can win. Treat HUD times as illustrative.

## Street circuit • Later milestones

08 Choose Mango or unlock Cash after a deli win. Cash's signature is a fake chew that extends a dodge window once. Give each fighter a readable silhouette before adding stats.
09 Save completed stops locally. Show the next opponent and reward. Never require grinding to retry.
10 Patch at the fish market fakes the first shoulder lift but keeps chewing. Win to unlock Gold Rush. Teach the difference with one slow demonstration.
11 The Landlord guards a humming dryer. Two swipes separated by 550 ms, each with its own warning. First dodge opens no counter. Second opens a longer counter window. Use three visible armor segments, one per successful combo. Telegraph the second strike with a coin bouncing off the dryer. Test for readability with sound muted.

## Art and scope

All references are generated concept stills. Model one shared feline rig and two coats first. Build a shallow street set with one train pass. No open city needed. Use original sound recordings or licensed audio. Track source, rights and edits for every imported asset.
