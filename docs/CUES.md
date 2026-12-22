# Cat Beef cue sheet

All game audio is original WebAudio synthesis in `src/audio/`. It uses no samples, downloads or recordings. Transients such as smacks, slaps, chain ticks and the box crash are generated as seeded PCM in JavaScript, once per context. Everything else is a live node graph. The registry in `src/audio/cues.ts` is the single tuning table for gain, cooldown, voice limit and pitch variation. This sheet describes it.

**The rule:** the tell is **silence**. On `tellStart` the la-wu is chopped (8 ms fade), the growl, charge ting, ring shimmer and spectators are choked, and the street bed ducks 10–12 dB for about 0.5 s. Nothing is triggered on the tell. The first sound after it is the player's own duck.

Levels come from offline renders. The setup is Edge, OfflineAudioContext at 48 kHz, cue trim and bus included, limiter off, default parameters. "Phone" is the loudest 400 ms RMS of a mono, 350 Hz high-passed signal. It approximates a phone speaker and is the number that was calibrated. The reference is Cash's chew at about −18.5 dB phone.

Single-cue peaks are all ≤ −2.1 dBFS. The full exchange through the limiter peaks at −5.2 dBFS. Reproduce with `node src/audio/tools/render-wavs.mjs`.

The 400 ms "Phone" figure under-reads short contacts, so contacts are also checked as heard in a round: the loudest 50 ms RMS of the 350 Hz high-passed mono mix (limiter on) inside each window, from an offline render of `plan=attract&seed=7`. The render starts at 5400 ms, so the compressor has heard the exchange before the finisher; the presses come from renders starting at 1300 and 4300 ms. Targets: the player's own slaps sit with Cash's reactions, under the chew, and the finisher slap lands at −17 to −19 dB.

| In the round mix, 50 ms phone band | f9b5ddb | Now |
|---|---|---|
| Growl press 1 / 2, first 50 ms (1440 / 4514 ms) | −18.8 / −18.4 | −18.5 / −17.7 |
| Chew (5520–6120 ms, the 600 ms before the second tell) | −17.1 | −17.1 |
| Counter slap n1 / n2 (120 ms from contact, 6480 / 6640 ms) | −20.1 / −17.2 | −20.1 / −17.2 |
| cashReact after each slap (contact +110…+300 ms) | −16.2 / −19.7 | −16.2 / −19.7 |
| Finisher slap (120 ms from contact, 7325 ms) | −20.8 | −18.8 (−18.5 in a render from 6900 ms) |
| Round peak (limiter on, 5400–8400 ms) | −5.19 dBFS | −5.19 dBFS |

The press rows measure the whole mix, la-wu included. The growl's onset adds about −27 dB there, about 9 dB under the la-wu around it. Per octave, the 90 ms burst sits 14 dB under the la-wu at 0.7–1.4 kHz and level with it at 1.4–2.8 kHz. It sits 1–3 dB over the la-wu at 2.8–5.6 kHz and 10–12 dB over it above 5.6 kHz, which is where the press is heard. Alone, the growl's first 50 ms went from −43.8 to −26.4 dB phone. Not yet checked by ear on a phone.

## Cues

Timing column legend:

- **CD** is the cooldown in ms. A replay of the same cue closer than this is dropped.
- **V** is max voices. The oldest voice is stolen with a 15 ms fade.
- **±st** is the random pitch variation per play. It is seeded by cue and time, so replays sound identical.

| Cue | Trigger (GameEvent) | Synthesis recipe | Duration | Gain dB / peak dBFS / phone dB | CD · V · ±st | Visual equivalent | Notes |
|---|---|---|---|---|---|---|---|
| **lawu** | `chewStart`: one call per beat from `chewPattern()` | Formant voice. Saw at f0 ≈ 468 Hz (+2.6 st × intensity) plus f0/2 square at high intensity. 6.1 Hz vibrato, jitter random walk, 2-LFO AM roughness, asymmetric drive. Three parallel formants, nasal notch at 2.15 kHz, lip lowpass, breath noise. **la**: "l" onset, F1 420→1000 Hz, F2 2050→1520 Hz ("lya"), arching pitch. **wu**: lip-rounded "w" onset, F1 360→560 Hz, F2 820→1150 Hz, pitch falls about 6 st. Wet gum smack at the end of each beat ("tk" after la, "pop" after wu). | 112–340 ms per syllable; chew 1.2–1.9 s | 0 / −8.2 (chew) / −18.5 (chew) | 60 · 3 · 0.15 | Cash's jaw: open on onset, snap shut on smack | **Signature.** Intensity raises level, pitch, roughness, brightness and subharmonic. The last beat has `cut: true` and is chopped exactly at the tell. Choked by `tell()`. |
| **smack** | Automatic inside `lawu`; standalone for the jaw-close beat | Click, gliding resonant pop, jaw knock, saliva crackles, lips-parting burst. 6 PCM variants (tk/pop). | 60–120 ms | 0 / −9.0 / −33 | 40 · 3 · 1 | Jaw snap | Never on the cut beat. |
| **lawuMango** | `chewStart`: Mango's idle taunt, `mangoTaunt()` (wu-la-wu) | Same voice, lower (335 Hz), rounder contours, less drive, no smack, panned left. | 3 syllables ≈ 0.75 s | +1 / −7.9 / −22.4 | 80 · 2 · 0.2 | Mango's head roll (24° / 320 ms) | Must end before the tell (the director checks). Choked by `tell()`. |
| **ambience** | `roundStart` (`startAmbience()`); runs between rounds | Held bed. Brown traffic roar, pink mid texture with slow swell, wandering car band, 120/240/360 Hz deli hum (left), air. Distant honk or siren every 7–16 s. | Held loop | +5 / −12.9 / −31.9 | 0 · 1 · 0 | The street | World bus: the only bus the tell ducks. |
| **trainPass** | Once per round (director, mid-round) | Girder rumble (brown and pink), steel roar and rail hiss bands for phones. 4 cars × 2 trucks × 2 axles of PCM wheel clacks, motor whine with doppler drop, flange squeal. Pan from far right to near right and back. | 6.4 s | −1 / −3.7 / −29.0 | 8000 · 1 · 0.3 | Elevated train on the right | World bus, so a tell during the pass still ducks it. |
| **growl** | `growlStart` → `play`; `growlStop` → `stop(handle)` | Held. Two detuned saws 70→96 Hz over 400 ms, AM flutter at 23/31 Hz, tanh drive for phone-audible harmonics, breath hiss, /ə/-/o/ formants. Release drops 300 cents. | Held (max 8 s) | −2 / −7.8 / −25.7 (first 50 ms: −26.4; was −43.8) | 120 · 1 · 0.3 | Mango's growl pose, ring filling | Sits about 7 dB under the chew. The press onset (`GROWL_ONSET` in `synth/creatures.ts`) answers the press on a phone speaker: the body bites to 0.66 in 12 ms and settles to 0.5 by 70 ms before the build, over a 90 ms white-noise rasp band-passed at 1.5 kHz (4 ms attack). The old 80 ms ramp left the first 50 ms about 20 dB under the la-wu. Choked by `tell()` if still held. |
| **charged** | `charged` (400 ms of growl) | Gold "ting": 6 inharmonic bell partials from 2093 Hz with detuned twins (τ 45–130 ms), hiss, rising glint, chain jingle. | 0.35 s audible (0.7 s tail) | −5 / −7.0 / −27.9 | 300 · 1 · 0 | Gold ring locks on | Decision cue. Short, so it never covers the chew climax. Choked by `tell()`. |
| **duckSwish** | `dodge` (immediate input feedback) | High-passed white noise band 3.4→1.3 kHz plus a falling 1100→520 Hz "zip" chirp. Pan left. | 0.16 s | −2 / −8.2 / −29.8 | 120 · 2 · 1 | Mango ducks | The first sound after the silent tell. |
| **swipeWhoosh** | Cash's strike whiffs (dodge success; director plays it 40–60 ms after the duck) | Pink band 380→1500→520 Hz plus brown body. Pans right to left. | 0.3 s | +4 / −6.9 / −29.1 | 120 · 2 · 1 | Cash's paw passing over Mango | Recovery of Cash's anticipation. |
| **slap** | `counterTap` {n} (at the press: the first tap plays immediately) | 4 PCM variants: 1 ms band-passed click, an 18 ms noisy pad smack around 1.7 kHz, skin rings at 1150/1850 Hz, a 720→600 Hz cheek knock, 200→95 Hz thump, gentle tanh drive so the body rather than the click sets the level. n = 2 is +1.5 st and harder. | 0.12 s | +1 / −3.0 (n2 −2.4) / −25.0 (50 ms: −16.0, n2 −15.6; was −28.5) | 50 · 3 · 0.8 | Paw on Cash's cheek, hit flash | Contact. Short so double taps read as two, but with a body a phone speaker carries. |
| **collarTick** | 80–150 ms after `counterTap`, `struck` and finisher success | 6 PCM variants: 2–3 ticks of a heavy gold link (partials 2.28/3.53/5.26/7.35 kHz). Pan left. | 0.1–0.2 s | −9 / −12.3 / −33 | 60 · 2 · 1.5 | Mango's gold chain settling | Recovery detail. |
| **cashReact** | 80–150 ms after `counterTap` (`mrrp` / `mek` / `mrr`, never the same twice in a row); `mrrow` after finisher success and KO | Short formant vocalizations from the cat voice. | 0.17–0.29 s (mrrow 0.47 s) | +4 / −11.8 (mrrow −8.0) / −27.7 (mrrow −18.5) | 150 · 1 · 0.5 | Cash's head snap, ear flick | Reaction, always delayed. |
| **struck** | `struck` (Mango loses nerve) | 3 PCM variants: dull impact, saturated 165→58 Hz thump, body rings, fur rustle. | 0.3 s | 0 / −3.2 / −33.7 | 150 · 2 · 0.8 | Cash's paw lands on Mango | Contact. Followed by mangoHurt and collarTick. |
| **mangoHurt** | 100–150 ms after `struck` | "mrrOW": rough low onset leaping into a wobbling yowl. | 0.46 s | +3 / −9.5 / −20.9 | 300 · 1 · 0.5 | Mango's recoil | Reaction. |
| **ringOpen** | `finisherOpen` +30 ms (director) | Soft gold shimmer (1319/1976/2637 Hz) with 11 Hz tremolo, 70 ms swell. | 0.45 s | −6 / −13.1 / −26.1 | 300 · 1 · 0 | The finisher ring appears | Under Cash's flinch. |
| **finisherWindup** | `finisherPress` → `play`; `finisherRelease` / `finisherExpire` → `stop` | Held. Rise to 300 ms, then a "ready" ping (2637 Hz) and an octave shimmer for the 300–650 ms sweet spot. After 650 ms it sours and wobbles. 30 ms release. | Held (max 2.5 s) | −1 / −11.3 / −22.0 | 200 · 1 · 0 | Ring fills and glows in the sweet spot | Anticipation. The ping is the audio cue for "release now". |
| **finisherSlap** | `finisherRelease` with success | Crack, slap, a 1.4→0.85 kHz noise thwack that swells 4 ms after the crack, saturated 115→42 Hz boom, 300 Hz punch, room tail, chain jingle, 3.5 kHz "ting". | 1.0 s | −2.5 / −2.1 / −24.5 (50 ms: −16.7; was −18.8) | 300 · 1 · 0.3 | Big hit, hit-pause, camera kick | Loudest contact. The level split is `FINISHER_THWACK` in `synth/sfx.ts`. Earlier, the boom and punch were trimmed (0.6→0.45, 0.5→0.3) for the thwack, because a phone does not reproduce sub-bass and in the mix the boom drove the limiter down over the slap. Then the thwack was raised (peak 0.7→1.6, 45 ms shoulder 0.32→1, gone by 0.1 s instead of 0.13 s), and the crack (0.6→0.45) and the boom (0.45→0.32, −3 dB) were cut further. That made the slap 2 dB louder in the round with the peaks unchanged. The headphone weight of the boom has not been checked by ear. |
| **finisherWhiff** | `finisherRelease` failure, or `finisherExpire` with `pressed` | Big comic whoosh left to right plus a sliding-down triangle "fwooo" with vibrato. | 0.78 s | +1 / −8.1 / −23.2 | 300 · 1 · 0.5 | Mango overswings | The charge is spent. |
| **boxCrash** | `roundEnd` win: Cash lands in the boxes | 2 PCM variants: impact, cardboard crumple grains, thuds at 0.17/0.36/0.53/0.84 s, can bounces from 0.27 s, rattle to 1.85 s. Pan right. | 2.0 s | 0 / −2.7 / −26.6 | 1000 · 1 · 0.5 | Cash tumbling into the box pile | KO. |
| **winSting** | `roundEnd` win, after the crash | Brass voice "da-da-da-DAAA" (D5 F5 G5 into a Bb chord), kick, cymbal splash. | 1.8 s | 0 / −2.6 / −19.6 | 1000 · 1 · 0 | Result card | Music bus. |
| **loseSting** | `roundEnd` loss | Four descending wah notes (E4 Eb4 D4 Db4), the last drooping, then a deflating "pffft". | 2.5 s | −2 / −5.0 / −18.1 | 1000 · 1 · 0 | Result card | Music bus. |
| **carAlarm** | `roundEnd` tie | Two-tone wee-woo, rising sweeps, three honks, chirps. Horn-speaker band, drive, 85 ms facade echo. | 3.1 s | −9 / −10.1 / −17.3 | 3000 · 1 · 0 | The sedan's lights flash | Steady and bright, so it is very loud on phones. Trimmed hard. |
| **sleeperSnore** | Sleeper reveal after a win (`roundEnd.sleeper`); stopped by `stopAll` on rematch | Held. A 3.4 s breath LFO, half-wave rectified into an inhale purr-snore (brown noise plus 48 Hz buzz with 23 Hz flutter) and an exhale "pfff" with a faint whistle. | Held loop (max 60 s) | 0 / −9.1 / −29.1 | 500 · 1 · 0 | The sleeper on the hood | |
| **spectatorOoh** | Director: 40 ms after the first spectator's "ooh" mouth (spectators start 0–140 ms apart), after a perfect dodge's whiff (60% per spectator), `struck`, the second counter slap, a finisher success and the KO landing | Four quiet panned cat voices going "ooooh". | 0.9 s | +2 / −14.8 / −25.8 | 800 · 1 · 0.5 | Spectators lean in | Choked by `tell()`. |
| **uiTap** | HUD buttons (mute, settings) | Tiny 1650 Hz sine plus 2480 Hz triangle tick. | 0.09 s | −10 / −14.7 / −37 | 30 · 2 · 0.5 | Button press | UI bus (−2 dB). |
| **rematchWhoosh** | `rematch` (after `stopAll`) | Rising reverse swell in two crossing layers, ending in a pop. | 0.58 s | 0 / −8.6 / −27.8 | 400 · 1 · 0.3 | Wipe to the new round | UI bus. |

## The chew, step by step (LAWULAWU)

1. `chewPattern(start, durationMs, seed)` returns la/wu beats with these properties:
   - Onsets are irregular, 150–260 ms apart, with a lilt: la leans long, wu leans short.
   - Voiced length is the beat minus a 16–38 ms gap. The smack sits in the gap.
   - Intensity runs from 0.28 (or `startIntensity`) to about 1, and pitch from 0 to +2 st.
   - The final beat runs into the tell and is chopped exactly at `start + durationMs`.

   The function is pure and deterministic, so the jaw animation and the audio share the same beats, and replays chew identically.
2. Each beat calls `play('lawu', b.t, { syllable, intensity, pitch, durMs, cut })`.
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

Integration rules:

- Call `unlock()` inside the first tap or key press. Every later tap is safe to call it again; that is what re-arms iOS after an interruption.
- The procedural buffers (smacks, jingle, slaps, hits, chain, crack, clacks, box crash) are built ahead of use, in order of first use, a slice at a time. `prewarm()` runs on the title screen on an offline context at 48 kHz (no AudioContext is created and nothing sounds); the first unlock adopts those buffers at any live rate and builds anything left after the tap, on about half the main thread during the round intro and a quarter after (`tuning.audio.warm`). The long ones (jingle, box crash) are generators that yield between partials, and the ring partial uses running-product decays (about 2.5x faster; three samples in all the buffers move by under 4e-12). So no call runs long: the worst is 3.5-5.7 ms, where a box crash took 74-107 ms in one piece (Edge, dev desktop). A cue that needs a buffer first builds it whole, with identical bytes. `info().warmLeft` and `info().prewarmed` report progress. Measured: the title prewarm finishes 0.6 s after the title is up at 60 fps with no long task (6.8 s at 4x CPU), and the fight intro has no long task where it had two of 94-143 ms.
- A 48 kHz prewarm buffer plays on a 44.1 kHz context (some phones and audio routes run at 44.1 kHz) because a buffer source resamples it, as it already does for every pitch offset. The synths time buffers by `duration`, never by sample count, and the shaper curves do not depend on the rate. Measured (Edge, 4x CPU, live context forced to 44.1 kHz): before, the context adopted none of the 35 prewarmed buffers and rebuilt them on the fight's main thread, with 513–535 ms of warm-up timer work in the first 3 s after the tap (worst callback 51–56 ms). Now all 35 are adopted, nothing is built and that work is 0.4–0.6 ms. `tests/audio-warm.test.ts` checks 44.1 and 48 kHz.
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
- [ ] **Replay:** the same seed sounds identical: the same syllables, smack variants and pitch offsets.
