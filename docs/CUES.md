# Cat Beef cue sheet

The cats are real cats. Every creature voice (Cash's LAWULAWU, Mango's growl and hurt, the reactions, hisses, spits, grumbles, purrs, startles and the spectators) plays from a bank of public-domain cat recordings: one MP3 sprite, decoded once (see [The voice bank](#the-voice-bank-recorded-cats); sources and licences in `assets-src/audio/SOURCES.md`). Everything else is original WebAudio synthesis in `src/audio/`. Transients such as smacks, slaps, chain ticks and the box crash are generated as seeded PCM in JavaScript, once per context; the rest is a live node graph. Until the bank is decoded, and if it ever fails to load, each creature cue plays its synthesized voice instead, so nothing goes silent. The registry in `src/audio/cues.ts` is the single tuning table for gain, cooldown, voice limit and pitch variation. This sheet describes it.

**The rule:** the tell is **silence**. On `tellStart` the la-wu is chopped (8 ms fade), the growl, charge ting, ring shimmer and spectators are choked, and the street bed ducks 10–12 dB for about 0.5 s. Nothing is triggered on the tell. The first sound after it is the player's own duck.

Levels come from offline renders. The setup is Edge, OfflineAudioContext at 48 kHz, cue trim and bus included, limiter off, default parameters. "Phone" is the loudest 400 ms RMS of a mono, 350 Hz high-passed signal. It approximates a phone speaker and is the number that was calibrated. The reference is Cash's chew at about −18.5 dB phone.

Single-cue peaks are all ≤ −2.2 dBFS, except the bap hit (−1.3 dBFS alone, limiter off), which the master compressor holds in the round (see [the bap in the round](#the-bap-in-the-round)). The full exchange through the limiter peaks at −4.7 dBFS. Whole seed-7 rounds with the bap peak at −5.0 to −5.1 dBFS. Reproduce with `node src/audio/tools/render-wavs.mjs --url http://localhost:5173/lab/audio.html` (add `--synth` for the synthesized fallback voices). The lab page has a **real cats** switch for the same A/B by ear.

The 400 ms "Phone" figure under-reads short contacts, so contacts are also checked as heard in a round: the loudest 50 ms RMS of the 350 Hz high-passed mono mix (limiter on) inside each window. The numbers below come from offline renders of the whole round from 0 ms (`__catbeef.renderAudio(0, 13000)` in `?capture=1&plan=attract&seed=7`, and `plan=loss` to 16000 ms). They compare the synthesized voices at 591497f with the recorded voices now. Targets: the player's own slaps sit with Cash's reactions, under the chew, and the finisher slap lands at −17 to −19 dB.

| Seed 7, attract (a win), 50 ms phone band | Synth voices (591497f) | Recorded voices |
|---|---|---|
| Growl press 1 / 2, first 50 ms (1440 / 4514 ms) | −18.3 / −17.9 | −22.2 / −20.5 |
| Chew 1 (1400–3254 ms), loudest 400 ms | −18.8 | −17.7 |
| Chew 2, the 600 ms before the second tell (5520–6120 ms) | −16.3 | −14.6 |
| Chew 2 (4474–6120 ms), loudest 400 ms | −19.0 | −18.3 |
| Struck with Mango's hurt (3714 ms +300) | −19.0 | −16.4 |
| Mango's hurt (3834–4300 ms) | −17.4 | −16.4 |
| Counter slap n1 / n2 (120 ms from contact, 6480 / 6640 ms) | −19.2 / −17.8 | −19.3 / −17.2 |
| cashReact after each slap (6590–6780 / 6750–6940 ms) | −17.4 / −17.8 | −17.2 / −18.9 |
| Finisher slap (120 ms from contact, 7325 ms) | −18.6 | −18.9 |
| Cash's squall at the KO (7455–8100 ms) | −16.8 | −15.4 |
| Box crash (8650–9050 ms) | −19.6 | −20.1 |
| Win sting and purr (9070–10900 ms), loudest 400 ms | −19.7 | −19.8 |
| Round peak | −4.95 dBFS | −4.76 dBFS |

| Seed 7, loss, 50 ms phone band | Synth voices (591497f) | Recorded voices |
|---|---|---|
| Chew 1, loudest 400 ms | −18.6 | −17.7 |
| Cash's strike landing (+0–100 ms), each of the four | −26.4 to −28.1 | −19.7 to −20.2 |
| Mango's hurt (+100–600 ms), each of the four | −17.4 to −17.8 | −15.7 to −16.4 |
| Lose sting, loudest 400 ms | −17.1 | −17.5 |
| Gloat chew, loudest 400 ms | −17.1 | −17.5 |
| Round peak | −5.37 dBFS | −5.48 dBFS |

Cash's strike now lands with his spit, so a phone hears the hit itself, about 7 dB louder than the synthesized thump alone. Mango's recorded hurt peaks 1–1.7 dB above the old one in the 50 ms window; over 400 ms it measures the same (−21.1 against −20.9 dB phone).

The press rows measure the whole mix. Each press lands 40 ms into a la, and they read lower now because the recorded la is quieter at that moment. The growl itself is not quieter. Rendered as the round plays them, once with and once without the growl (limiter off, so the difference is the growl exactly), the growl's first 50 ms sit 1.2–1.7 dB under the la in the phone band, where the synthesized growl sat 8 dB under the synthesized la. Above 5.6 kHz the growl sits 12–13 dB over the la (synth: 5–6 dB). Alone, the growl's first 50 ms measure −25.3 to −28.4 dB phone over 12 seeds, against −26.4 for the synth. Not yet checked by ear on a phone.

### The held growl

Measured on 16 holds of 1.9 s, 2.5 s apart, each with its own seeded takes and loop start (the lab's `growlHolds`, Edge OfflineAudioContext at 48 kHz, limiter on). Levels are 50 ms windows of the phone band, each hold's median, then the median over the holds.

| 16 holds of 1.9 s, 50 ms phone band | Gapped bank (41e7a7f) | Synth voices | Now |
|---|---|---|---|
| Bite (loudest 50 ms of the first 100 ms) | −25.9 | −26.2 | −25.2 |
| Body 0.3–1.0 s / 1.0–1.9 s | −31.0 / −32.1 | −26.4 / −27.8 | −24.1 / −23.5 |
| Body minus bite (worst hold) | −5.8 / −5.3 (−22.1) | −0.2 / −1.6 (−2.4) | +1.0 / +1.6 (+0.3) |
| Swell: 0.8–1.2 s over 0.2–0.4 s | −8.1 | +1.8 | +0.9 |
| Deepest 50 ms under the hold's median (worst hold) | −21.7 (−40.3) | −8.5 (−9.1) | −4.5 (−11.0) |
| Holds with a dropout (over 50 ms, more than 15 dB under the hold's median) | 8 (150–450 ms) | 0 | 0 |
| Body, full band | −24.9 / −25.6 | −20.5 / −18.7 | −17.8 / −16.9 |

A second set of 32 holds: body minus bite +1.4 / +1.7 dB (worst +0.6), swell +1.3, no dropouts.

The gapped loops were cut across the pauses between a long growl's breaths: three of the five held a near-silence of 175–435 ms (33–46 dB under), and a hold whose loop started near one went quiet. The loops now come from stretches voiced all the way through, levelled on the phone band to the onset takes' body, and the onset hands over with an equal-power crossfade. The build stops if any 50 ms of a loop falls 15 dB under its median, before or after the codec. `tests/audio-loops.test.ts` checks every loop in the decoded sprite (`assets-src/audio/levels.json`, tied to the sprite by its SHA-256). It also models 24 holds on the real engine and checks them: the body's median at most 1 dB under the bite, any 100 ms at most 3 dB under, any 50 ms at most 5 dB under, and no fade after the first half second. These are measurements only. Nobody has listened to it yet.

## Cues

Timing column legend:

- **CD** is the cooldown in ms. A replay of the same cue closer than this is dropped.
- **V** is max voices. The oldest voice is stolen with a 15 ms fade.
- The cat cues (`catHiss`, `catSpit`, `catGrumble`, `catPurr`, `catStartle`) count both per cat (`perCat` in `cues.ts`): one cat's voice never drops or cuts off the other's.
- **±st** is the random pitch variation per play. It is seeded by cue and time, so replays sound identical.

| Cue | Trigger (GameEvent) | Recipe | Duration | Gain dB / peak dBFS / phone dB | CD · V · ±st | Visual equivalent | Notes |
|---|---|---|---|---|---|---|---|
| **lawu** | `chewStart`: one call per beat from `chewPattern()` | **Recorded:** Cash's yowls (7 takes from one big tom, pitched to about 330 Hz). Each yowl is cut into its opening (the la) and its closing (the wu) and held on its pitch. The la plays from its onset and the wu is end-aligned, so the yowl's own closing lands on the beat's jaw snap. A la and the wu after it come from the same yowl. Each syllable gets a glide on top (`ARTIC` in `synth/sampled.ts`): la −1.7→+1.7 st opening brighter; wu +1.0→−3.8 st, closing darker and quieter. From intensity 0.62 the takes switch to rough ones (the throat pulsing of a real growl through the yowl). Intensity also raises pitch (1.6 st per unit), level and brightness. Wet gum smack at the end of each beat ("tk" after la, "pop" after wu). **Fallback:** the formant voice (saw at f0 ≈ 468 Hz, three formants, nasal notch, lip lowpass, breath noise; la "lya" with an arching pitch, wu rounded with a 6 st fall). | 112–340 ms per syllable; chew 1.2–1.9 s | 0 / −7.2 (chew) / −18.5 (chew); one la at 0.6: −8.1 / −24.4 | 60 · 3 · 0.15 | Cash's jaw: open on onset, snap shut on smack | **Signature.** Measured over the voiced part of every beat of three lab chews, the la rises 1.8–2.3 st and the wu falls 2.1–2.7 st on every beat (the synth: +2.6, −2.9 to −3.9). The last beat has `cut: true`: it holds an opening vowel and is chopped exactly at the tell. Choked by `tell()`. |
| **smack** | Automatic inside `lawu`; standalone for the jaw-close beat | Click, gliding resonant pop, jaw knock, saliva crackles, lips-parting burst. 6 PCM variants (tk/pop). | 60–120 ms | 0 / −9.0 / −33 | 40 · 3 · 1 | Jaw snap | Never on the cut beat. |
| **lawuMango** | `chewStart`: Mango's idle taunt, `mangoTaunt()` (wu-la-wu) | **Recorded:** a studio cat's meows (8 takes), pitched to about 520 Hz and articulated as Cash's (same glides), with no rough takes and no smack, panned left. **Fallback:** the formant voice, lower (335 Hz), rounder, less drive. | 3 syllables ≈ 0.75 s | +1 / −8.6 / −21.3 | 80 · 2 · 0.2 | Mango's head roll (24° / 320 ms) | Must end before the tell (the director checks). Choked by `tell()`. |
| **ambience** | `roundStart` (`startAmbience()`); runs between rounds | Held bed. Brown traffic roar, pink mid texture with slow swell, wandering car band, 120/240/360 Hz deli hum (left), air. Distant honk or siren every 7–16 s. | Held loop | +5 / −12.9 / −31.9 | 0 · 1 · 0 | The street | World bus: the only bus the tell ducks. |
| **trainPass** | Once per round (director, mid-round) | Girder rumble (brown and pink), steel roar and rail hiss bands for phones. 4 cars × 2 trucks × 2 axles of PCM wheel clacks, motor whine with doppler drop, flange squeal. Pan from far right to near right and back. | 6.4 s | −1 / −3.7 / −29.0 | 8000 · 1 · 0.3 | Elevated train on the right | World bus, so a tell during the pass still ducks it. |
| **growl** | `growlStart` → `play`; `growlStop` → `stop(handle)`; also `growlHold` (alias) | Held. **Recorded:** Mango's growl. An onset take (4 hard-starting growls, the first 100 ms lifted for phones) rises 0.94→1.04 in rate over 400 ms as the charge builds. From 0.26 to 0.36 s an equal-power crossfade hands it to a seamless loop (5 stretches of long growls voiced all the way through, 1.23–1.54 s, levelled to the onset's body on the phone band), which starts anywhere in its first half. The press bites: 0→`GROWL_ONSET.body` × 1.5 in 12 ms, settling by 70 ms, with 90 ms of a real hiss's breath band-passed at 2.8 kHz as the "grr". The body is back at full level by 0.4 s and swells 1.4 dB by 1 s (`GROWL_HOLD` in `synth/sampled.ts`). Lowpass opening 2.2→6 kHz, a 1.5 kHz presence lift (+9 dB) for phones. The release drops the rate to 0.82 in 90 ms. **Fallback:** two detuned saws 70→96 Hz, AM flutter, drive, breath hiss, /ə/-/o/ formants, the same `GROWL_ONSET` bite and rasp. | Held (max 8 s) | −2 / −3.9 / −23.1 (bite, the loudest 50 ms of the first 100 ms: −24.3 to −26.8 over 16 holds; synth −25.5 to −26.8) | 120 · 1 · 0.3 | Mango's growl pose, ring filling | See the press rows and [the held growl](#the-held-growl) above. Choked by `tell()` if still held. |
| **charged** | `charged` (400 ms of growl) | Gold "ting": 6 inharmonic bell partials from 2093 Hz with detuned twins (τ 45–130 ms), hiss, rising glint, chain jingle. | 0.35 s audible (0.7 s tail) | −5 / −7.0 / −27.9 | 300 · 1 · 0 | Gold ring locks on | Decision cue. Short, so it never covers the chew climax. Choked by `tell()`. |
| **duckSwish** | `dodge` (immediate input feedback) | High-passed white noise band 3.4→1.3 kHz plus a falling 1100→520 Hz "zip" chirp. Pan left. | 0.16 s | −2 / −8.2 / −29.8 | 120 · 2 · 1 | Mango ducks | The first sound after the silent tell. |
| **swipeWhoosh** | Cash's strike whiffs (dodge success; director plays it 40–60 ms after the duck); also `bapSwing` (alias, from the left) | Pink band 380→1500→520 Hz plus brown body. `pan` is the side the swing starts from (default 0.45: right to left). Layer: Cash's spit (`catSpit`, −3 dB) as the paw passes. | 0.3 s | +4 / −6.5 / −26.1 (bare: −6.9 / −29.1) | 120 · 2 · 1 | Cash's paw passing over Mango | Recovery of Cash's anticipation. |
| **slap** | `counterTap` {n} (at the press: the first tap plays immediately) | 4 PCM variants: 1 ms band-passed click, an 18 ms noisy pad smack around 1.7 kHz, skin rings at 1150/1850 Hz, a 720→600 Hz cheek knock, 200→95 Hz thump, gentle tanh drive so the body rather than the click sets the level. n = 2 is +1.5 st and harder. | 0.12 s | +1 / −3.0 (n2 −2.4) / −25.0 (50 ms: −16.0, n2 −15.6; was −28.5) | 50 · 3 · 0.8 | Paw on Cash's cheek, hit flash | Contact. Short so double taps read as two, but with a body a phone speaker carries. |
| **collarTick** | 80–150 ms after `counterTap`, `struck` and finisher success | 6 PCM variants: 2–3 ticks of a heavy gold link (partials 2.28/3.53/5.26/7.35 kHz). Pan left. | 0.1–0.2 s | −9 / −12.3 / −33 | 60 · 2 · 1.5 | Mango's gold chain settling | Recovery detail. |
| **cashReact** | 80–150 ms after `counterTap` (`mrrp` / `mek` / `mrr`, never the same twice in a row); `mrrow` after finisher success and KO | **Recorded:** `mrrp` a real chirp pitched down to Cash (4 takes), `mek` a squeak (3), `mrr` the first 0.4 s of a trill (4), `mrrow` the squall of a real night fight, a yowl breaking into the scream (4). **Fallback:** short formant vocalizations from the cat voice. | 0.17–0.4 s (mrrow 0.6 s) | +4 / −11.5 (mrrow −4.5) / −27.6 (mek −26.1, mrr −27.2, mrrow −18.6) | 150 · 1 · 0.5 | Cash's head snap, ear flick | Reaction, always delayed. The finisher's `mrrow` at contact +130 ms is Cash's yelp at the KO launch (the launch's own call 15 ms earlier falls inside the cooldown). |
| **struck** | `struck` (Mango loses nerve); also `cheapShot` (alias, with Cash's hiss instead) | 3 PCM variants: dull impact, saturated 165→58 Hz thump, body rings, fur rustle. Layer: Cash's spit (`catSpit`) on the hit. | 0.3 s | 0 / −2.6 / −25.6 (bare: −3.2 / −33.7) | 150 · 2 · 0.8 | Cash's paw lands on Mango | Contact. Followed by mangoHurt and collarTick. |
| **mangoHurt** | 100–150 ms after `struck` | **Recorded:** "mrrRAW": one of Mango's meows (6 takes) squeezed to 0.42 s with its pitch kept, its onset roughened with a real growl's pulsing and grit. **Fallback:** a rough low onset leaping into a wobbling formant yowl. | 0.42 s | +3 / −9.1 / −21.1 | 300 · 1 · 0.5 | Mango's recoil | Reaction. |
| **ringOpen** | `finisherOpen` +30 ms (director) | Soft gold shimmer (1319/1976/2637 Hz) with 11 Hz tremolo, 70 ms swell. | 0.45 s | −6 / −13.1 / −26.1 | 300 · 1 · 0 | The finisher ring appears | Under Cash's flinch. |
| **finisherWindup** | `finisherPress` → `play`; `finisherRelease` / `finisherExpire` → `stop` | Held. Rise to 300 ms, then a "ready" ping (2637 Hz) and an octave shimmer for the 300–650 ms sweet spot. After 650 ms it sours and wobbles. 30 ms release. | Held (max 2.5 s) | −1 / −11.3 / −22.0 | 200 · 1 · 0 | Ring fills and glows in the sweet spot | Anticipation. The ping is the audio cue for "release now". |
| **finisherSlap** | `finisherRelease` with success | Crack, slap, a 1.4→0.85 kHz noise thwack that swells 4 ms after the crack, saturated 115→42 Hz boom, 300 Hz punch, room tail, chain jingle, 3.5 kHz "ting". Layer: Mango's spit (`catSpit`, −2 dB). | 1.0 s | −2.5 / −2.3 / −23.1 (bare: −2.1 / −24.5) | 300 · 1 · 0.3 | Big hit, hit-pause, camera kick | Loudest contact. The level split is `FINISHER_THWACK` in `synth/sfx.ts`. Earlier, the boom and punch were trimmed (0.6→0.45, 0.5→0.3) for the thwack, because a phone does not reproduce sub-bass and in the mix the boom drove the limiter down over the slap. Then the thwack was raised (peak 0.7→1.6, 45 ms shoulder 0.32→1, gone by 0.1 s instead of 0.13 s), and the crack (0.6→0.45) and the boom (0.45→0.32, −3 dB) were cut further. That made the slap 2 dB louder in the round with the peaks unchanged. The headphone weight of the boom has not been checked by ear. |
| **finisherWhiff** | `finisherRelease` failure, or `finisherExpire` with `pressed` | Big comic whoosh left to right plus a sliding-down triangle "fwooo" with vibrato. | 0.78 s | +1 / −8.1 / −23.2 | 300 · 1 · 0.5 | Mango overswings | The charge is spent. |
| **boxCrash** | `roundEnd` win: Cash lands in the boxes | 2 PCM variants: impact, cardboard crumple grains, thuds at 0.17/0.36/0.53/0.84 s, can bounces from 0.27 s, rattle to 1.85 s. Pan right. | 2.0 s | 0 / −2.7 / −26.6 | 1000 · 1 · 0.5 | Cash tumbling into the box pile | KO. |
| **winSting** | `roundEnd` win, after the crash | Brass voice "da-da-da-DAAA" (D5 F5 G5 into a Bb chord), kick, cymbal splash. Layer: Mango's smug purr (`catPurr`) at +1 s, as the chord fades. | 1.8 s (purr to 2.6 s) | 0 / −2.5 / −19.5 | 1000 · 1 · 0 | Result card | Music bus. Under the brass the purr was masked. At +1 s its first 0.3 s are still under the chord's tail; then for about 0.8 s it rises 0.6–6 dB over the street bed (100 ms frames of the phone band, loudest as it starts). Modest: not yet checked by ear. |
| **loseSting** | `roundEnd` loss | Four descending wah notes (E4 Eb4 D4 Db4), the last drooping, then a deflating "pffft". | 2.5 s | −2 / −5.0 / −18.1 | 1000 · 1 · 0 | Result card | Music bus. |
| **carAlarm** | `roundEnd` tie | Two-tone wee-woo, rising sweeps, three honks, chirps. Horn-speaker band, drive, 85 ms facade echo. Layers: both cats startle (`catStartle`), Mango at +70 ms and Cash at +140 ms. | 3.1 s | −9 / −4.2 / −16.2 (bare: −10.1 / −17.3) | 3000 · 1 · 0 | The sedan's lights flash | Steady and bright, so it is very loud on phones. Trimmed hard. |
| **sleeperSnore** | Sleeper reveal after a win (`roundEnd.sleeper`); stopped by `stopAll` on rematch | Held. **Recorded:** a real purr (an 8-month-old tom) as a 3.5 s seamless loop, faded in over 0.8 s. **Fallback:** a 3.4 s breath LFO into an inhale purr-snore (brown noise plus 48 Hz buzz with 23 Hz flutter) and an exhale "pfff". | Held loop (max 60 s) | 0 / −6.7 / −29.3 | 500 · 1 · 0 | The sleeper on the hood | |
| **spectatorOoh** | Director: 40 ms after the first spectator's "ooh" mouth (spectators start 0–140 ms apart), after a perfect dodge's whiff (60% per spectator), `struck`, the second counter slap, a finisher success and the KO landing | **Recorded:** each spectator a different take: chirps, trills and mews (10 takes from at least three cats, a Siamese among them), starting 0–140 ms apart, pitched to the spectator, panned. **Fallback:** four quiet panned formant voices going "ooooh". | 0.6–0.7 s | +2 / −10.8 / −25.9 | 800 · 1 · 0.5 | Spectators lean in | Choked by `tell()`. |
| **uiTap** | HUD buttons (mute, settings) | Tiny 1650 Hz sine plus 2480 Hz triangle tick. | 0.09 s | −10 / −14.7 / −37 | 30 · 2 · 0.5 | Button press | UI bus (−2 dB). |
| **rematchWhoosh** | `rematch` (after `stopAll`) | Rising reverse swell in two crossing layers, ending in a pop. | 0.58 s | 0 / −8.6 / −27.8 | 400 · 1 · 0.3 | Wipe to the new round | UI bus. |
| **catHiss** | Layer of `cheapShot` (Cash) | **Recorded:** a real hiss (3 takes), trimmed to hit at once (12 ms attack), at each cat's pitch (Cash −1.5 st, Mango +0.8 st), panned to the cat. **Fallback:** filtered noise. | 0.8–0.9 s | 0 / −9.9 / −24.9 | 250 · 1 · 0.6 | Cash's cheap shot | `{ who }` picks the cat (default Cash). |
| **catSpit** | Layer of `struck` and `swipeWhoosh` (−3 dB) for Cash; of `finisherSlap` (−2 dB) and `bapHit` for Mango | **Recorded:** a 0.2 s spit from the middle of a real hiss under a 2 ms attack and a fast decay, plus a lip "puh" (4 takes). **Fallback:** a noise burst. | 0.2 s | 0 / −4.3 / −26.2 (Mango −26.6) | 120 · 2 · 0.8 | The hit | |
| **catGrumble** | Layer of `bapBlocked` (Mango, +60 ms) and `guardUp` (Cash) | **Recorded:** Mango: a short frustrated growl (0.55 s, 4 takes). Cash: a low growl-moan at −2 st (0.6 s, 4 takes). Both through the phone presence lift. **Fallback:** the reaction voice. | 0.55–0.7 s | 0 / −9.1 / −24.3 (Cash −8.2 / −26.9) | 400 · 1 · 0.4 (per cat) | Blocked bap; Cash's guard | Choked by `tell()`. In a round, Cash's guard comes back up 370 ms after a blocked bap (the cheap shot at +220, the guard 150 ms later), while Mango's grumble from the block is still sounding. With one cooldown for both cats, Cash's grumble was always dropped. Now each cat counts its own. In seed 7 (attract), the old and new renders differ only from 3.405 to 4.095 s, which is Cash's grumble, peaking at −25.8 dB phone (50 ms). There it sits 5–9 dB under the rest of the mix (Mango's hurt, Cash's hiss). |
| **catPurr** | Layer of `winSting` (Mango, +1 s) | **Recorded:** a 1.6 s purr swell (2 takes; 0.25 s in, 0.5 s out) through the presence lift. **Fallback:** the snore synth, released at 1.1 s. | 1.6 s | 0 / −3.2 / −27.8 | 1000 · 1 · 0.3 | Mango's victory pose | |
| **catStartle** | Layer of `carAlarm` (Mango +70 ms, Cash +140 ms) | **Recorded:** a real chirp (4 takes per cat; Cash's 5 st lower than Mango's). **Fallback:** the reaction voice. | 0.3–0.45 s | 0 / −8.9 / −23.4 (Cash −9.1 / −22.6) | 60 · 2 · 0.6 | Both cats jump | |
| **growlHold** | `barOpen` → `play` (the RELEASE TO BAP bar); stopped at the gold zone's end (director, 60 ms early) | The finisher windup's voice: a rise, then the 2637 Hz "ready" ping at 300 ms, inside the gold zone (280–460 ms). Silence after the zone means too late. | Held (max 1.2 s) | −5 / −16.3 / −26.1 | 200 · 1 · 0 | The bar and its gold zone | Choked by `tell()`. See [the bap in the round](#the-bap-in-the-round). |
| **bapSwing** | `bap` (the release) | `duckSwish`: high-passed noise 3.4→1.3 kHz and a falling zip. | 0.16 s | −1 / −6.6 / −28.5 (50 ms −20.5) | 100 · 2 · 1 | Mango's paw swings | Input feedback. |
| **bapHit** | Contact of a landed bap (`bap` +110 ms), `{ n: 2 }` | `slap`, the harder variant. Layer: Mango's spit. | 0.12 s | +2 / −1.3 / −23.2 (50 ms −14.4, n 1) | 50 · 2 · 0.6 | Paw on Cash's cheek, hit flash | The chew is cut at the bap, so the crack lands in its silence. |
| **bapBlocked** | Contact of a blocked bap (`bap` +110 ms) | `struck`: a dull thud on his raised paw. Layer: Mango's frustrated grumble at +60 ms, +4 dB. | 0.3 s (grumble 0.55 s) | 0 / −3.2 / −20.2 with the grumble (50 ms −17.0) | 100 · 1 · 1.5 | Mango's paw bounces off the guard | Was −5 dB with the grumble at 0: the thud sat under the swing's tail and the bed, the grumble under the cheap shot. |
| **cheapShot** | `cheapShot` (220 ms after a whiffed or blocked bap, or a flinch) | `slap` on Mango's cheek. Layer: Cash's hiss. `collarTick` +95 ms, `mangoHurt` +120 ms follow. | 0.12 s (hiss 0.9 s) | 0 / −4.0 / −23.6 with the hiss (50 ms −18.0) | 100 · 1 · 0.8 | Cash's swat lands | Cash's nasty answer. |
| **guardUp** | Cash's guard paw comes up: 260 ms after a landed bap, 150 ms after a cheap shot | `duckSwish`, soft. Layer: Cash's grumble at 0 ms, +2 dB. | 0.16 s (grumble 0.6 s) | −6 / −7.3 / −27.0 with the grumble (50 ms −24.8) | 200 · 1 · 0.8 | Cash's paw up | A short warning: the next bap will be blocked. Was −9 dB with the grumble at 0. |

### The bap in the round

The six combat cues measured as a round plays them. Seed 7 was rendered whole three times (`plan=attract`: a landed bap, then a blocked one and the cheap shot; `plan=whiff`: a late bap, whiffed, and the cheap shot; `plan=bapko`: a bap KO). Each round was rendered again without each cue (`__catbeef.renderAudio(0, 14000, { without: [cue] })`). A cue's own sound is the mix minus the mix without it, layers included. The rest is the mix without it. Levels are the loudest 50 ms in the phone band (limiter on). The last column is the octave band where the cue stands furthest over the rest, as the median over the cue's frames within 6 dB of its peak. The la-wu reference over these rounds: each beat's loudest 50 ms has a median of −17.1 to −17.9, an upper quartile of −16.1 to −16.3 and a loudest of −14.1 to −15.3.

| Cue (part) | Cue alone | Rest of the mix there | Best octave: cue over the rest |
|---|---|---|---|
| growlHold, 280–460 ms (the ping) | −25.3 to −27.2 | −17.1 to −21.0 | 2.3–3.0 kHz: the ping −31.1 to −31.3 against −33.5 to −49.0 (+2.2 to +17.9; the lower ones are against the player's own swing that ends the zone) |
| bapSwing (0–160 ms) | −21.2 to −22.8 | −18.2 to −25.0 | 5.6–11.2 kHz +19.9 to +21.7 (whiff: 2.8–5.6 kHz +27.3) |
| bapHit, the crack (0–120 ms) | −18.2 / −18.3 | −21.6 / −26.5 | 5.6–11.2 kHz +19.7 / +20.9; 700 Hz–5.6 kHz +12 to +18 |
| bapBlocked, the thud (0–100 ms) | −31.3 → −27.1 | −29.3 | 5.6–11.2 kHz +0.4 → +4.3; 350–700 Hz +2.5 |
| bapBlocked, Mango's grumble (60–610 ms) | −22.3 → −19.3 | −16.5 | 350–700 Hz −0.2 → +2.9 (before Mango's hurt, 60–230 ms: −0.3 → +3.7) |
| cheapShot, the slap (0–120 ms) | −20.5 / −20.6 | −22.5 / −26.7 | 2.8–5.6 kHz +23.9 / +24.1 |
| cheapShot, the hiss (120–900 ms) | −25.1 / −23.4 | −16.4 / −16.1 (Mango's hurt) | 5.6–11.2 kHz +11.7 / +16.3 |
| guardUp after a landed bap (0–150 / 150–600 ms) | −28.2 → −25.4 / −24.0 → −22.5 | −17.5 / −21.4 | swish 5.6–11.2 kHz +12.4 → +15.2; Cash's grumble 350–700 Hz +2.1 → +3.9 |
| guardUp after the cheap shot (0–150 / 150–600 ms) | −26.1 → −24.3 / −25.8 → −24.2 | −16.3 / −17.0 | swish 2.8–5.6 kHz +2.5 → +5.3; Cash's grumble 350–700 Hz −4.9 → −3.3 (under Mango's hurt) |

"→" marks a gain changed here. The changes, each as far as these numbers go:

- **bapBlocked −5 → 0 dB.** The thud sat 2.8 dB under the swing's tail and the bed, so a phone heard nothing on the block. It now clears them and stays 9 dB under the bap hit's crack.
- **Mango's grumble on the block, +4 dB.** It was level with the cheap shot's slap and hiss even in its own band.
- **guardUp −9 → −6 dB, and Cash's grumble on it +2 dB.**
- **Unchanged:** growlHold, bapSwing and cheapShot. Raising growlHold would cover the la-wu: at the ping, the windup's 0.35–2 kHz content already sits only 3.9–5.8 dB under the la-wu alone.

**Not reached: the bap hit is not clearly above the la-wu.** Its crack measures −18.2 dB, level with a median la-wu beat and 3–4 dB under the loudest ones. Raising `bapHit` by 3 dB moved the crack only 0.4 dB, because the master compressor (−8 dBFS, 10:1) holds its peak: alone, with the limiter off, it measures −14.4. Making it read louder needs a denser crack (more body, less click) or a different master, not more gain. When it lands, the chew has already been cut, so nothing masks it: from 700 Hz up it stands 12–21 dB over everything else.

The held growl under the chew (the mix minus the mix without `growl`, over each hold's voiced la-wu frames): the la-wu now leads it by 1.3–2.3 dB in the phone band, against 3.0–4.2 dB with the gapped bank. In 350–700 Hz the two are level (−1.7 to +1.0 dB). Above 700 Hz the la-wu leads by 13.5–25 dB. Through the compressor, the growl lowers the la-wu's bands by a median of 0.14–0.28 dB (gapped bank: 0.05–0.33).

All of this comes from measurements and spectrograms. None of it has been checked by ear.

### Natural yowl contours (checked, not adopted)

Cash's takes are held on their pitch, and the game draws each la's rise and each wu's fall over them (`ARTIC`). Measured over the part a beat plays (0.3 s), their roughness is 23 c for the la (6–49) and 6 c for the wu (3–14). Roughness is the cents spread of the pitch contour around a parabola, in 200 ms windows. The synthesized voice measures 25–35 c on its wu. To replace the drawn glides with real contours, every voiced yowl of 0.45 s or more in bsb-0903, bsb-0817 and the two CC0 tomcat recordings on Commons ("Tomcat calling", "Tomcats conflict") was measured. That is 39 runs, and these numbers decided it:

- A la and its wu come from one yowl, and every group needs at least five takes. Only four of the 39 runs rise at least 2 st over their first 250 ms and fall at least 2 st over their last 250 ms. Two are in bsb-0817 (HNR 10 and 12 dB). The other two are short, noisy calls in "Tomcats conflict" (0.5–0.7 s, HNR under 7 dB).
- bsb-0817 is a distant recording of a night fight: −30 to −47 dBFS RMS and a harmonics-to-noise ratio of 8–16 dB, against 18–28 dB for most of bsb-0903's close yowls. Its rises and falls take a second or more, not the length of a syllable.
- Natural roughness varies from 2 to 68 c, around 11 c on falling tails. 25–35 c is the synth's jitter, not what these cats do.
- "Cat roar" 1–3 are hisses, and "Growling cat" 2 and 3 are low moans with no la or wu shape.

So the held takes stay. Two things remain open: the la still starts after bsb-0903's opening leap, and the hot takes are still processed copies.

## The voice bank (recorded cats)

`public/assets/audio/cats.mp3` is one MP3 sprite: mono, 44.1 kHz, 80 kbps, 65.7 s, 657,241 bytes. It holds 106 clips in 21 groups. `src/audio/samples/bank.ts` is its generated manifest: each clip's start, length, level and pitch, and the groups. Both are built by `assets-src/audio/build.py` from the 24 recordings listed in `assets-src/audio/SOURCES.md` (all CC0 or public domain).

- **Loading** (`src/audio/samples.ts`).
  - `prewarm()` starts the fetch on the title screen, at the end of the boot task, with `priority: 'low'`. `unlock()` starts it too if it has not started.
  - It is decoded once, on a 1-sample OfflineAudioContext at 48 kHz.
  - The resulting AudioBuffer belongs to no context, so the live context and every offline render (the lab, `renderScript`, capture mode's `renderAudio`) play the same buffer. Offline renders wait up to 10 s for it.
  - `info().audio.samples` reports the state, bytes and timings.
- **Codec delay.** The sprite opens with a sync pulse at 0.05 s (1.6 ms of 2.4 kHz). The decoder's delay is measured by cross-correlation with sub-sample refinement, and every clip offset is corrected by it. Measured in Edge: −0.0002 ms, score 0.9997. A score under 0.5 assumes no delay.
- **Fallback.** Every creature synth asks the bank first. While it is loading, switched off or failed, the synthesized voice plays. The test suite checks that every cue still sounds with no bank.
- **Variety.** A cue never repeats the take it played last on that context. Picks come from the cue's seeded RNG, so a replay chooses the same takes.
- **Memory.** About 12.6 MB decoded (65.7 s of 32-bit mono at 48 kHz).

Load timing, measured on the production build in headless Edge (390x844):

| Condition | First frame | Bank fetch starts | Fetch | Decode | Voices ready |
|---|---|---|---|---|---|
| Desktop CPU, local | 108 ms | 1.59 s | 65 ms | 72 ms | 1.73 s |
| 4x CPU throttle, local (3 runs) | 128 ms | 3.1–4.5 s | 0.55–0.93 s | 72–118 ms | 3.7–5.4 s |
| 1.6 Mbps, 150 ms latency (1x / 4x CPU) | 478 / 563 ms | 61.4 / 62.8 s | 3.4 / 3.5 s | 68 / 110 ms | 64.9 / 66.4 s |

At 4x CPU, the long tasks of the boot match run for run with the bank fetch blocked (two A/B pairs), and the title tap is handled in 257–282 ms against 251–258 ms blocked. Nothing here blocks the first frame or the title tap.

On a slow network the set and the cats take about a minute to arrive, and the voices follow 3.5 s later. A round started inside those seconds chews with the synthesized voices until the bank is ready.

## Layers and the combat names

`src/audio/layers.ts` maps a called name to what it plays.

- **Layers** are recorded cat sounds that ride on a cue (`LAYERS`). They start with it, plus `dt`. They play only if the cue itself played: a cue dropped by its cooldown drops its layers too, and muted one-shots play nothing. Each layer goes through its own registry entry (cooldown, voice limit, bus).
- **Aliases** cover names the combat track may call that have no registry entry (`ALIASES`). An alias is used only while the name is missing from `CUES`. If a real entry is added later, it takes over and keeps its layers.
- **Unknown names** play nothing and warn once. They never throw.

| Name | Plays | Layers |
|---|---|---|
| `struck` | `struck` | Cash's spit at 0 ms |
| `swipeWhoosh` | `swipeWhoosh` | Cash's spit at 0 ms, −3 dB |
| `finisherSlap` | `finisherSlap` | Mango's spit at 0 ms, −2 dB |
| `winSting` | `winSting` | Mango's purr at +1000 ms |
| `carAlarm` | `carAlarm` | Mango startles at +70 ms, Cash at +140 ms |
| `growlHold` | its own entry (the windup's rise and ping); alias without one: `growl` (held) | none |
| `bapSwing` | its own entry (`duckSwish`); alias: `swipeWhoosh` from the left | none |
| `bapHit` | its own entry (`slap`); alias: `slap` `{ n: 1 }` | Mango's spit at 0 ms |
| `bapBlocked` | its own entry (`struck`, a thud); alias: `slap` at −6 dB | Mango's frustrated growl at +60 ms, +4 dB |
| `cheapShot` | its own entry (`slap`); alias: `struck` | Cash's hiss at 0 ms |
| `guardUp` | its own entry (`duckSwish`, soft); alias: nothing but its layer | Cash's grumble at 0 ms, +2 dB |

## The chew, step by step (LAWULAWU)

1. `chewPattern(start, durationMs, seed)` returns la/wu beats with these properties:
   - Onsets are irregular, 150–260 ms apart, with a lilt: la leans long, wu leans short.
   - Voiced length is the beat minus a 16–38 ms gap. The smack sits in the gap.
   - Intensity runs from 0.28 (or `startIntensity`) to about 1, and pitch from 0 to +2 st.
   - The final beat runs into the tell and is chopped exactly at `start + durationMs`.

   The function is pure and deterministic, so the jaw animation and the audio share the same beats, and replays chew identically.
2. Each beat calls `play('lawu', b.t, { syllable, intensity, pitch, durMs, cut })`. With the bank ready, a la plays a recorded yowl's opening from its onset, and its gum smack lands where the syllable closes. A wu plays the same yowl's closing, end-aligned so the yowl closes on the beat's smack. The glides above make the la rise and the wu fall. The cut beat holds a vowel up to the chop.
3. At `tellStart` the engine's `tell(t)` does three things:
   - It chops any sounding syllable with an 8 ms fade.
   - It chokes every voice flagged `chokeOnTell`.
   - It ducks the world bus.

   The result is a sudden hole in the sound exactly when Cash's jaw freezes.

## Mix

```
voice ─┐
sfx   ─┤
ui    ─┼─ master (0.9) ─ DynamicsCompressor (−8 dB, knee 4, 10:1, 2 ms / 150 ms) ─ trim −3.57 dB ─ soft clip (ceiling 0.87) ─ mute ─ out
music ─┤
world ─ duck ─┘
```

Bus trims: voice 0, sfx 0, world 0, ui −2, music −1 dB.

The compressor's automatic makeup gain was measured with a 997 Hz sine in an Edge OfflineAudioContext: +3.57 dB. The trim cancels it, so signals below −8 dBFS pass at exactly unity (verified at −40 to −8 dBFS). The steady-state ceiling is about −5.8 dBFS, and the soft clip catches transient overshoot.

## Event mapping

| GameEvent | Audio call |
|---|---|
| `roundStart` | `startAmbience()` (idempotent) |
| `chewStart` | Beats from `chewPattern(e.t, e.durationMs, seed)` → `play('lawu', …)` per beat (or `scheduleChew`); optional Mango taunt via `mangoTaunt` → `lawuMango` |
| `growlStart` / `growlStop` | `h = play('growl', t)` / `stop(h, t)` |
| `charged` | `play('charged', t)` |
| `tellStart` | `tell(t, 480–560, 10–12)`. Stop the lawu handles, play nothing. |
| `preSwipe` | Nothing (deliberate: the lesson is "listen for the silence") |
| `dodge` | `play('duckSwish', t)`; Cash's whiffed strike → `play('swipeWhoosh', t + 40…60)` |
| `struck` | `play('struck', t)`, `collarTick` +80…120, `mangoHurt` +100…150 |
| `counterTap` | `play('slap', t, { n })`, `collarTick` +80…150, `cashReact` +80…150 |
| `finisherOpen` | `play('ringOpen', t + 30)` |
| `finisherPress` | `h = play('finisherWindup', t)` |
| `finisherRelease` | `stop(h, t)`, then `finisherSlap` plus `cashReact {variant: 'mrrow'}` +130, or `finisherWhiff` |
| `finisherExpire` | `stop(h, t)`; if `pressed`, `finisherWhiff` |
| `roundEnd` | Win: `boxCrash` at landing, `winSting` about 0.9 s later. Sleeper: `sleeperSnore` (held). Loss: `loseSting`. Tie: `carAlarm`. |
| `rematch` | `stopAll(t)`, then `rematchWhoosh` |
| Crowd (director) | `spectatorOoh` with the spectators' "ooh" (see the cue row) |
| Proactive attack (combat track) | `growlHold` (held, from `barOpen`), `bapSwing`, `bapHit`, `bapBlocked`, `cheapShot`, `guardUp`: their own registry entries (cue rows above) with the layers above |

Integration rules:

- Call `unlock()` inside the first tap or key press. Every later tap is safe to call it again; that is what re-arms iOS after an interruption.
- The procedural buffers (smacks, jingle, slaps, hits, chain, crack, clacks, box crash) are built ahead of use, in order of first use, a slice at a time. `prewarm()` runs on the title screen on an offline context at 48 kHz (no AudioContext is created and nothing sounds); the first unlock adopts those buffers at any live rate and builds anything left after the tap, on about half the main thread during the round intro and a quarter after (`tuning.audio.warm`). The long ones (jingle, box crash) are generators that yield between partials, and the ring partial uses running-product decays (about 2.5x faster; three samples in all the buffers move by under 4e-12). So no call runs long: the worst is 3.5-5.7 ms, where a box crash took 74-107 ms in one piece (Edge, dev desktop). A cue that needs a buffer first builds it whole, with identical bytes. `info().warmLeft` and `info().prewarmed` report progress. Measured: the title prewarm finishes 0.6 s after the title is up at 60 fps with no long task (6.8 s at 4x CPU), and the fight intro has no long task where it had two of 94-143 ms.
- A 48 kHz prewarm buffer plays on a 44.1 kHz context (some phones and audio routes run at 44.1 kHz) because a buffer source resamples it, as it already does for every pitch offset. The synths time buffers by `duration`, never by sample count, and the shaper curves do not depend on the rate. Measured (Edge, 4x CPU, live context forced to 44.1 kHz): before, the context adopted none of the 35 prewarmed buffers and rebuilt them on the fight's main thread, with 513–535 ms of warm-up timer work in the first 3 s after the tap (worst callback 51–56 ms). Now all 35 are adopted, nothing is built and that work is 0.4–0.6 ms. `tests/audio-warm.test.ts` checks 44.1 and 48 kHz.
- The recorded voices need no call: `prewarm()` on the title fetches and decodes the bank and `unlock()` makes sure it is coming. A headless capture or the lab gets the same voices from the same buffer. `setSamplesEnabled(false)` switches them off (the lab's **real cats** switch).
- Call `syncClock(simNow)` every frame.
- On pause call `suspend()`. Resume with `unlock()` inside the resuming tap. Both clocks freeze together, so scheduled cues keep their sim times.
- A late play sounds immediately within its cue's allowance (`lateAllowanceMs` in `cues.ts`). The chew's syllables and smacks and every cue the tell chokes keep 60 ms, so a stale syllable never lands after its beat or in the tell's silence. Everything else (slaps, hits, reactions, whooshes, stings, UI, the crowd's ooh) allows 400 ms: the director fires contacts from its timed queue on the next frame, and after a hitch a hit you saw must still be heard. Anything later is dropped.
- Mute persists in `localStorage['catbeef.muted']` and ramps the master with a 15 ms time constant (silent in about 50 ms). Muted one-shots are skipped. Held cues keep running silently, so unmuting mid-growl is correct.

## Test checklist

- [ ] **Muted:**
  - The game plays fully with mute on. The tell reads from the jaw freeze and shoulder lift alone.
  - The mute state survives a reload.
  - Unmuting mid-round brings back the ambience with no burst.
- [ ] **Phone speaker (iPhone and Android, about 40% volume):**
  - The la-wu is the loudest, most recognizable sound.
  - la and wu are distinguishable.
  - The smacks are audible.
  - The tell silence is obvious with the street running.
  - Slaps cut through.
  - The car alarm is not painful.
  - The iOS silent switch: WebAudio respects it on older iOS. Note the behavior.
- [ ] **Headphones:**
  - Panning is correct: Mango left, Cash right, the train on the right, the whoosh moving right to left.
  - There is no harsh sibilance on the hot "la".
  - The sub boom on the finisher is felt but not boomy.
  - There are no clicks at syllable ends or at the tell chop.
- [ ] **Background and resume:**
  - Switch apps mid-chew and come back. The game is paused and audio is suspended. After the resume tap, the remaining syllables and the tell still line up with the jaw, and nothing plays in a burst.
  - Lock the phone during the finisher hold. The windup must not drone after resume; the gesture is cancelled and the voice stopped.
- [ ] **Timing:**
  - At quarter speed (lab or replay) the jaw snap matches each smack, and the last syllable is chopped on the tell frame.
  - The first counter slap sounds on the press, not the release.
- [ ] **Bluetooth:** note the output latency (`info().outputLatencyMs`). The sim never waits for audio, so a 150–250 ms Bluetooth lag only delays sound, never outcomes.
- [ ] **Replay:** the same seed sounds identical: the same syllables, recorded takes, smack variants and pitch offsets.
- [ ] **Real cats against the synth** (lab, the **real cats** switch, headphones then a phone speaker):
  - Cash's chew reads as one cat yowling la-wu-la-wu: the la rising, the wu falling and closing on the smack. Each beat sounds like a yowl, not a clip cut short.
  - The hot syllables near the tell sound rougher, not distorted.
  - Mango's growl answers the press at once, and the loop under a long hold does not audibly repeat.
  - The hurt, the squall at the KO, the chirps, the hiss on the cheap shot and the spits read as the cats in the scene.
  - The victory purr is heard after the fanfare.
- [ ] **Slow network:** with the bank still loading, the first round chews with the synthesized voices and switches to the recorded ones on later beats without a glitch. With `cats.mp3` blocked, the whole game still sounds.
- [ ] **Safari and Firefox:** the MP3 decodes (`info().audio.samples.state` is `ready`) and the measured codec delay stays under a millisecond. Not tested yet: only Edge was measured.
