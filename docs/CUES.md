# Cat Beef cue sheet

The cats are real cats. Every creature voice (Cash's LAWULAWU, Mango's growl and hurt, the reactions, hisses, spits, grumbles, purrs, startles and the spectators) plays from a bank of public-domain cat recordings: one MP3 sprite, decoded once (see [The voice bank](#the-voice-bank-recorded-cats); sources and licences in `assets-src/audio/SOURCES.md`). Everything else is original WebAudio synthesis in `src/audio/`. Transients such as smacks, slaps, chain ticks and the box crash are generated as seeded PCM in JavaScript, once per context; the rest is a live node graph. Until the bank is decoded, and if it ever fails to load, each creature cue plays its synthesized voice instead, so nothing goes silent. The registry in `src/audio/cues.ts` is the single tuning table for gain, cooldown, voice limit, pitch variation and the contact ducks; the held growl's shape and the layers' levels are `audio.growl` and `audio.layerDb` in `src/tuning.ts`. This sheet describes them.

**The rule:** the tell is **silence**. Cash's phrase is planned to end 10–190 ms before the tell (V2: a whole take, faded only when none of the seven fits). On `tellStart` anything left of it is chopped (20 ms fade; the V1 la-wu 8 ms), the growl, charge ting, ring shimmer and spectators are choked, and the street bed ducks 10–12 dB for about 0.5 s. Nothing is triggered on the tell. The first sound after it is the player's own duck.

Levels come from offline renders. The setup is Edge, OfflineAudioContext at 48 kHz, cue trim and bus included, limiter off, default parameters. "Phone" is the loudest 400 ms RMS of a mono, 350 Hz high-passed signal. It approximates a phone speaker and is the number that was calibrated. The reference is Cash's chew at about −18.5 dB phone.

Single-cue peaks are all ≤ −2.2 dBFS, except three contacts alone with the limiter off: the BIG SLAP −1.2, the bap hit −1.7 (n 2; n 1 −2.5) and Cash's guard with his grumble −2.1. The master compressor holds them in the round (see [the bap in the round](#the-bap-in-the-round)). The twenty measurement rounds there (limiter on) peak at −5.4 to −4.8 dBFS (−5.3 to −4.4 at 265908a). Reproduce with `node src/audio/tools/render-wavs.mjs --url http://localhost:5173/lab/audio.html` (add `--synth` for the synthesized fallback voices). The lab page has a **real cats** switch for the same A/B by ear.

The 400 ms "Phone" figure under-reads short contacts, so contacts are also checked as heard in a round: the loudest 50 ms RMS of the 350 Hz high-passed mono mix (limiter on) inside each window. The numbers below come from offline renders of the whole round from 0 ms (`__catbeef.renderAudio(0, 13000)` in `?capture=1&plan=attract&seed=7`, and `plan=loss` to 16000 ms). They compare the synthesized voices at 591497f with the recorded voices now. Targets: the player's own slaps sit with Cash's reactions, under the chew, and the finisher slap lands at −17 to −19 dB. These two tables predate the dense paw and the contact ducks; the hits now stand over the chew (see [the bap in the round](#the-bap-in-the-round)).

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

| 16 holds of 1.9 s, 50 ms phone band | Gapped bank (41e7a7f) | Synth voices | Seamless loops (265908a) |
|---|---|---|---|
| Bite (loudest 50 ms of the first 100 ms) | −25.9 | −26.2 | −25.2 |
| Body 0.3–1.0 s / 1.0–1.9 s | −31.0 / −32.1 | −26.4 / −27.8 | −24.1 / −23.5 |
| Body minus bite (worst hold) | −5.8 / −5.3 (−22.1) | −0.2 / −1.6 (−2.4) | +1.0 / +1.6 (+0.3) |
| Swell: 0.8–1.2 s over 0.2–0.4 s | −8.1 | +1.8 | +0.9 |
| Deepest 50 ms under the hold's median (worst hold) | −21.7 (−40.3) | −8.5 (−9.1) | −4.5 (−11.0) |
| Holds with a dropout (over 50 ms, more than 15 dB under the hold's median) | 8 (150–450 ms) | 0 | 0 |
| Body, full band | −24.9 / −25.6 | −20.5 / −18.7 | −17.8 / −16.9 |

A second set of 32 holds: body minus bite +1.4 / +1.7 dB (worst +0.6), swell +1.3, no dropouts.

**Low end and peaks.** The takes were levelled on the phone band alone, so the loops cut from deep growls (1, 3 and 4) carried far more low end than the onset takes: a hold turned heavier at the handoff on headphones and laptops, and the growl alone peaked near −3 dBFS, over the master compressor's −8 dBFS threshold, so it compressed the whole mix by itself. Now every take's 70–350 Hz is shelved (`catdsp.level_low`: a zero-phase shelf from 250 to 400 Hz) to sit 6.5 dB under its phone band over the same part, the loops trimmed again after their evening. The second onset is a growl with its own low end (44.85–46.3 s; the old one, 14.7 s, had next to nothing under 250 Hz and, lifted, carried its breath's thump). Each take's peaks, as the game's filters play them (`catdsp.GROWL_CHAIN`: the 6 kHz low-pass, the 70 Hz high-pass, the +9 dB lift at 1.5 kHz, as WebAudio biquads), are trimmed to 14.2 dB over the phone band for a loop and 15.6 dB for an onset (`catdsp.trim_peaks`: 3 ms look-ahead, 40 ms release; loop 1 lost 3.2 dB at its loudest throat pulses, loops 0 and 4 1.9 and 1.3, onset 1 2.1, the rest under 1). The lab's 48 holds (as the verifier rendered them; limiter on, the peak limiter off):

| 48 holds of 1.9 s | Before (265908a) | Now |
|---|---|---|
| 70–350 Hz from 0.15 to 0.45 s (across the handoff): median (range) | +5.9 (−3.8 to +14.6) dB | +0.7 (−5.8 to +5.9) dB |
| Full-band body (1.0–1.9 s) over the holds | −21.2 to −14.7 (6.5 dB) | −21.7 to −21.3 (0.4 dB) |
| The growl alone, limiter off: louder channel / mono peak | −2.7 / −4.3 dBFS | −9.1 / −10.7 dBFS |
| Phone band: bite / body 0.3–1.0 s / body 1.0–1.9 s | −25.6 / −23.9 / −23.7 | −26.4 / −23.9 / −23.2 |
| Body minus bite (worst hold) | +1.7 / +1.9 (−0.9) | +2.3 / +3.1 (+1.2) |
| Swell, 0.8–1.2 s over 0.2–0.4 s: median (range) | +1.1 (−1.3 to +3.8) | +2.0 (+0.5 to +3.9) |
| Dropouts (over 50 ms, 15 dB under) | 0 | 0 |
| 50 ms dips over 6 dB at 0.17–0.20 s (two onset takes' own) | 29 | 29 |

The decoded clips: onset to loop at 70–350 Hz −0.3 to +0.3 dB (it was +3.0 to +22.5), full band −0.5 to +0.7; every growl clip's loudest 100 ms full band is at most −15.3 dB (the bank test's −13 dB ceiling is back for every clip). `tests/audio-loops.test.ts` holds every take's peak through the game's chain (recorded by the build in `levels.json` from the decoded sprite), times the hold's gains on the louder channel, at least 0.5 dB under −8 dBFS. The two onset takes that dip 8–11 dB at 0.17–0.20 s (50 ms, phone band) did so before as well: it is their own shape after the bite. Sheet: `captures/audio3/sheets/growl-holds-before-after.png` (not in the repository). Not checked by ear.

The gapped loops were cut across the pauses between a long growl's breaths: three of the five held a near-silence of 175–435 ms (33–46 dB under), and a hold whose loop started near one went quiet. The loops now come from stretches voiced all the way through, levelled on the phone band to the onset takes' body, and the onset hands over with an equal-power crossfade. The build stops if any 50 ms of a loop falls 15 dB under its median, before or after the codec. `tests/audio-loops.test.ts` checks every loop in the decoded sprite (`assets-src/audio/levels.json`, tied to the sprite by its SHA-256). It also models 24 holds on the real engine and checks them: the body's median at most 1 dB under the bite, any 100 ms at most 3 dB under, any 50 ms at most 5 dB under, and no fade after the first half second. These are measurements only. Nobody has listened to it yet.

## V2 sound

None of this has been checked by ear. Every figure below comes from offline renders, loudness meters, envelopes, pitch tracks and spectrograms. They are evidence about level, timing and shape, not a listening test.

### Cash's chew voice: one whole recorded yowl per breath

V1 complaint: the cats sounded like "robots choking in water". The suspects in the V1 chain (`lawu`) were:

- every yowl pitched to 330 Hz with its contour flattened;
- each yowl cut into a la and a wu, each with a synthetic glide on top;
- roughened "hot" takes near the tell;
- a synthesized wet gum smack on every beat.

V2 (`cashPhrase`, the default in both modes) plays one of seven whole yowls of one tom (`bsb-0903`, CC0, see `assets-src/audio/SOURCES.md`). Each is cut at its own onset and offset, faded 6/30 ms and levelled to −21 dB phone, with no change of pitch or speed and no roughening (`assets-src/audio/phrases.py` → `public/assets/audio/phrases.mp3`, 92 KiB, 9.39 s). Each take carries its jaw annotation every 10 ms (`src/audio/samples/phrases.ts`):

- the opening, from level and vowel brightness;
- the lip rounding (the "oww");
- the peaks, the closures and its native pitch.

`python -E -P assets-src/audio/phrases.py --preview` writes each take as a WAV to `captures/audio/phrases/`, and `assets-src/audio/phrases_sheet.py` draws their sheet: spectrogram, level and jaw curve per take (not committed).

| Take | Length | Native f0 | Jaw peaks (ms) | Closures (ms) |
|---|---|---|---|---|
| cash.phrase.0 | 1.44 s | 412 Hz | 110, 290 | 400, 1430 |
| cash.phrase.1 | 1.02 s | 412 Hz | 130, 270 | 420, 1010 |
| cash.phrase.2 | 0.73 s | 367 Hz | 140, 370 | 540, 720 |
| cash.phrase.3 | 0.62 s | 352 Hz | 140 | 550, 620 |
| cash.phrase.4 | 2.36 s | 310 Hz | 80, 200 | 680, 2350 |
| cash.phrase.5 | 1.74 s | 338 Hz | 80, 260 | 1620, 1730 |
| cash.phrase.6 | 0.88 s | 364 Hz | 290 | 430, 880 |

**The plan** (`phrasePlan` in `src/audio/pattern.ts`, `PHRASE_TIMING`) is deterministic for a seed and is shared by the jaw and the sound:

- One phrase per breath, never restarted on a jaw tick.
- It starts 40 ms into the chew, or 70 ms after Mango's grumble, at the earliest.
- It is a **whole take** whenever one fits: one that ends on its own at most 190 ms before the tell (`silenceMs`), or else the longest one that does when it starts up to 300 ms late (`maxDelayMs`). A whole take ends at least 10 ms before the tell (`endMs`).
- Only when none of the seven fits is a longer take faded (a 90 ms raised cosine ending 10 ms before the tell), and then it may lose at most 15 % of its length (`maxCut`). With less room than that, Cash says nothing and the jaw keeps chewing.
- The silence before the tell is at most 190 ms, the same worst case as before this change, so it does not open any earlier (an early duck would read as a flinch).
- The next chew avoids the last chew's takes when another one fits whole. A whole take played again is preferred to a faded one.
- Mango grumbles first at the time the director draws for him, or earlier when a whole phrase of Cash's needs the room after him (never earlier than 80 ms into the chew, `tauntEarliestMs`, where the first exchange already puts him). If not even that leaves room for one, he keeps quiet.
- `?chew=C` plays two different whole takes a breath (140–260 ms) apart. The breath is chosen inside that range so that the second take ends on its own before the tell. When no pair fits, C plays as B.
- A chew longer than one take can fill (over 2.85 s of room: none in the classic mode, which chews at most 1.9 s; the loss gloat's 2.6 s is one long yowl) gets as few breaths as fill it, each another whole take, the last one whole too if any fits there. This is for a slower mode.
- `?chew=A` brings back the V1 chain for comparison.

Over every room a classic-mode chew can leave Cash (chews of 0.6–1.9 s, Mango's taunt at none, 80, 180, 310 or 440 ms, each take avoided in turn: 5,240 plans, `tests/audio-phrase.test.ts`), a phrase is faded only for resumes of 600–670 ms. These leave less room than the shortest take (622 ms) and lose at most 11.6 %. Before this change the planner preferred a faded longer take to a whole shorter one. The V2 review counted 40 faded phrases out of 117 in 37 rounds, with up to 26 % removed.

Over 40 capture rounds (`attract`, `clean`, `loss`, `tie`, `spam`, `flinch`, `whiff`, `bapko`; seeds 7, 3, 11, 23, 42; `captures/v2sound/fix/rounds2/`), 132 of Cash's 135 phrases are whole (97.8 %). The 3 faded ones are resumes of about 600 ms and lose 11.3–11.6 %. Mango grumbles 85 times. A take repeats the one before it 3 times. Fed the same chews, the planner before this change faded 44 of 125 phrases (35 %; median cut 6.3 %, worst 29 %).

What it costs:

- **The silence before the tell is longer on average.** From the phrase's end to the tell it is now 10–190 ms, median 116 ms (before: 10–188 ms, median 59 ms). The worst case is the same, but the gap is near it more often. A gap the player reads as the tell's silence could start a flinch. No player has tried it; `silenceMs` is the knob.

  `silenceMs` trades that gap against fades and late starts. The planner was fed the same 125 captured chews (`rounds2/`, the gloats left out) at four settings:

  | `silenceMs` | Faded (worst cut) | Gap before the tell: median / worst | Late starts (worst) |
  |---|---|---|---|
  | 60 | 11 of 125 (11.6 %) | 60 / 60 ms | 79 (277 ms) |
  | 100 | 5 (11.6 %) | 100 / 100 ms | 73 (281 ms) |
  | 140 | 3 (11.6 %) | 116 / 140 ms | 50 (279 ms) |
  | 190 (shipped, the V2 review's "about 200 ms") | 3 (11.6 %) | 116 / 190 ms | 32 (229 ms) |

- **Cash sometimes answers later.** 32 phrases start late, by up to 229 ms (median 0; the planner allows 300), so that they end near the tell. After a grumble of Mango's, that is on top of the 70 ms answer gap.
- **An early bap hears less of a late phrase.** In 15 of the 125 chews a bap cuts the chew short. The yowl heard before the bap is 21–545 ms, median 340 ms (before: 21–770 ms, median 340 ms), and none goes unheard. The first chew of `attract` seed 7 is the worst case: the bot baps at 2210 ms, and Cash's whole take 1 starts at 2047 ms, so 163 ms of it sounds (before: 340 ms of a faded take 0 from 1870 ms).

The director (`chewStart`, `chewResume`, the loss gloat in `adoptBeats`) schedules `cashPhrase` 90 ms ahead. It hands the same plan to the renderer as `ChewPlan.voice` (`JawTrack`s). `tell()` still chokes a phrase with a 20 ms fade.

**In the instant replay** (0.75× slow motion, `flow.replaySpeed`) each phrase plays at that rate: 25 % slower and 5 semitones lower. The jaw reads the take on sim time, so it stays on the syllables. At native speed the sound would run ahead of the mouth, by a third of a second at the end of a 1.6 s take. The replay starts with a silent fast-forward to 2.6 s before the end. If that lands inside a phrase, the director joins the take at the point it has reached (`phraseJoin`, `fromMs`, a 30 ms fade-in), provided at least 200 ms of it is left. Before this change that phrase was lost, and the mouth yowled in silence. In play, a phrase plays at native speed from its onset unless it has to be joined (below). Two capture rounds check the replay (`e2e/audio.spec.ts`):

| Round | Where the replay starts | Cash's phrases in the replay |
|---|---|---|
| `whiff`, seed 7 | 3406 ms, 86 ms into take 5 (planned at 3320) | Take 5 joined on the first frame (3418.5 ms) from 98.5 ms in, at 0.75 |
| `loss`, seed 7 | 9638 ms, between phrases | Take 3 at 11142 ms and the gloat (take 4) at 13392 ms, each from its onset at 0.75 |

Nobody has listened to the slowed yowl.

**A phrase is never left silent under a yowling jaw** (`PhraseQueue` in `src/audio/chew.ts`, driven by the director's `update`). A phrase is played 90 ms ahead of its time. If its play is dropped, it is owed a voice. A play is dropped when the game is muted, when the context is suspended or not yet running, when a frame comes so late that the engine refuses the play (the chew's 60 ms late allowance), or when the recording is not decoded yet. A phrase that falls due during a silent catch-up is owed a voice too. Every 100 ms an owed phrase is offered again and joined where its take has got to, until under 200 ms of it is left. So an unmute, a long frame or a late decode joins the yowl the jaw is in. Before, one frame over about 150 ms at a phrase's onset lost the whole 0.6–2.4 s yowl, and unmuting mid-chew left the rest of that phrase silent. A play more than 40 ms late joins mid-take rather than starting late, so the sound stays on the jaw. A chew cut by a bap is never rejoined. Capture mode's recording port never drops a play, so capture calls and offline renders are unchanged. The unit tests cover a 330 ms frame, a mute and unmute through the real engine, a silent catch-up and a cut chew.

**A pause under a phrase** (`relock` in `src/audio/engine.ts`, `CueDef.relock`). The pause suspends the audio context and the resume starts it again, but each takes effect some tens of ms after the sim stops or starts. So a phrase sounding across a pause came back behind its jaw: in headless Edge, 57–76 ms behind after a 500 ms pause (5 runs; the V2 review found about 40 ms). When the live clock comes back 15 ms or more off its old offset, the engine now plays the rest of the take again from where the jaw is (`fromMs`). The old voice fades out over 15 ms, and the director's handle passes to the new one, so a bap or the tell still stops it. In 10 more runs the context took 71–360 ms to start again; each time the rest was replayed 0–13 ms after it did, and it ends on the phrase's planned end in sim time (`captures/v2sound/fix/relock.mjs`). A muted engine starts nothing, a phrase with under 200 ms left is left alone, and so is an error under 15 ms. The unit tests drive a fake live context through the suspend and the resume. Nobody has listened to the 15 ms crossfade inside a yowl.

**The jaw** (`src/render/cat/actor.ts` `chewVoice`, `acting.chew` in `src/tuning.ts`):

- It opens on the take's own curve.
- The `snarl` and `mouth_wu` morphs follow the opening and the rounding.
- It shuts over 60 ms after the phrase.
- Under it Cash chews his gum the whole chew, 2.4 chomps a second (`gumHz`). The jaw drops 13° in a quarter of a chomp and grinds shut sideways (10 mm, alternate sides) over a third of it, then holds the bite. The cheek bulges on the grinding side, and the head tilts 7° toward it and nods 3° into each bite. Where the yowl opens wider than a chomp, the yowl shows, so the jaw still peaks on the take's annotations.
- Each peak flicks an ear 140 ms later, alternating sides.

The V2 review sampled the jaw every 5 ms. With the lips sealed between yowls and a 3° gum drop, the jaw passed 12° once a chew (V1: 8 to 10 times) and moved at 48–69°/s (V1: 302–348). With the chomp, loss seed 7 measures 3 to 5 openings past 12° a chew and 52–120°/s (`captures/v2sound/fix/jaw-loss-B-after2/`, with face strips at 100 ms and 25 ms steps). The V1 la-wu flapped at about 5 Hz; the chomp is a slower, sideways chew. Nobody has watched it in motion on a phone.

**Mango's taunt** (`mangoTaunt`) is the first 320 ms of one of his recorded grumbles, 3 semitones down (±0.3), with an 8 ms fade in and a 90 ms fade out. Cash answers 70 ms after it ends. It moves earlier (to 80 ms into the chew at most) when Cash's whole phrase needs the room after it, and it is dropped only when even that does not leave room, so the silent tell is kept. His head roll and Cash's answer tilt move with it.

**The street under the voices** (`VOICE_DUCK`): while Cash's phrase, Mango's taunt, a grumble or Mango's hurt sounds, the ambience and the train ease down 3 dB (120 ms in, 300 ms out, held to the voice's end).

### Cash's chew against V1

Seed 7, `attract`, the same round as V1's review pack (`round.wav` at 522a909), 0–13.77 s. Before the V2 review fixes the V1 chain kept as `?chew=A` measured the same as V1's own render, so A is a fair stand-in for V1's voice. Since the BIG SLAP moved to the punch bus, both V2 renders peak on it at −1.7 dBFS, 3.4 dB over V1.

| Round | Integrated (LUFS) | LRA (LU) | Peak (dBFS) |
|---|---|---|---|
| V1 round.wav (522a909) | −16.1 | 5.5 | −5.1 |
| V2 before the review fixes (b308787) | −16.2 | 5.4 | −4.8 |
| V2, this branch | −16.0 | 5.6 | −1.7 |
| The V1 chain in V2 (`?chew=A`), this branch | −15.6 | 6.0 | −1.7 |

Cash's voice alone, rendered with no street from the round's own calls:

| Chew | Voice | Phone, loudest 400 ms | Onsets (a 6 dB rise in 6 ms) | Pitch: median, 5–95 % range, voiced share |
|---|---|---|---|---|
| 1 (1400–2210 ms, to the bap) | V1 chain | −21.7 dB | 9 | 321 Hz, 3.7 st, 80 % |
| 1 | V2 before the review fixes | −19.4 dB | 1 | 448 Hz, 6.4 st, 37 % (a faded take 0 from 1870 ms) |
| 1 | V2 | −24.6 dB | 0 | too little voiced to track (13 %): the whole take 1 starts at 2047 ms, and the bap cuts it 163 ms in |
| 2 (4585–5629 ms, to the tell) | V1 chain | −18.7 dB | 9 | 339 Hz, 3.4 st, 85 % |
| 2 | V2 | −18.7 dB | 1 | 364 Hz, 2.7 st, 84 % |

The V1 chain's onsets come in pairs 25–40 ms apart: a syllable, then its smack. V2 has at most one onset per chew, the yowl's own start, at the yowl's own pitch. Chew 2 measures the same as before the fixes (the same whole take). Measured again with `captures/v2sound/fix/v1cmp2.py` on `captures/v2sound/fix/abc-attract/`.

### A/B/C, matched in loudness

`node tools/abc-audition.mjs --base <dev server> --plan loss --seed 7 --to 17000` renders the round three ways (A: V1 chain, B: one whole yowl per breath, C: two yowls a breath apart). Each version is rendered twice: Cash's voice alone (no street) and the whole mix. Each clip is measured with ffmpeg's EBU R128 filter and turned down to the quietest of its kind. None is ever made louder. The clips go to `captures/v2sound/abc/` and `loudness.md` to its `work/` folder (git-ignored). The table is the render after the V2 review fixes: C now plays 6 phrases (two whole takes in 1 of the 4 chews, B in the rest) where it played 8 with faded tails.

| Version | Kind | Integrated before (LUFS) | Gain (dB) | After (LUFS) | LRA (LU) | Peak after (dBFS) | Cash voice plays |
|---|---|---|---|---|---|---|---|
| A | voice | −18.0 | −0.3 | −18.3 | 1.8 | −6.4 | 48 |
| B | voice | −18.3 | 0.0 | −18.3 | 6.0 | −6.0 | 5 |
| C | voice | −17.9 | −0.4 | −18.3 | 6.0 | −6.7 | 6 |
| A | mix | −16.3 | −1.1 | −17.4 | 1.6 | −6.4 | 48 |
| B | mix | −17.4 | 0.0 | −17.4 | 3.2 | −5.3 | 5 |
| C | mix | −17.3 | −0.1 | −17.4 | 3.0 | −5.4 | 6 |

To listen, open `/lab/audition.html` on the dev server. It is dev only: the production build has `index.html` and its bundle only. The page plays the six clips under letters shuffled per kind on every load, the whole round or one chew. Make one pick per kind, then press reveal. It uses no microphone and sends nothing. The clips have random names (`clip-<hex>.wav`), and `abc.json` lists them in a random order with only their kind. The answer and the gains are in `key.json`, which the page fetches only when reveal is pressed, so the page and its network log give nothing away before then. The raw renders and logs go to `abc/work/`. B ships because it removes every suspect above; whether it sounds better has not been heard yet.

### One encounter, cue by cue

Seed 7, `loss`, B. The onsets come from the offline render's debug log (sim ms; `captures/v2sound/fix/rounds2/loss-s7.json`). The tell's silence holds 460 ms in each exchange. Every phrase is a whole take, ending 190, 170, 13 and 14 ms before its tell. The first starts 177 ms later than the answer gap after Mango's grumble allows, so that it ends near the tell. In the last chew Mango grumbles 10 ms earlier than the director drew, so that Cash's take 3 fits whole after him. (Before these fixes all four chew phrases were faded tails: takes 0, 5, 4 and 3, the gloat's take 4 was whole, and Mango kept his drawn time.)

| Sim ms | Game event | Cue onset (take; end) |
|---|---|---|
| 1400 | chewStart (1854 ms) | |
| 1480 | | mangoTaunt (mango.grumble.3, rate 0.843; ends 1800) |
| 2047 | | cashPhrase (cash.phrase.1, whole, 177 ms late; ends 3064) |
| 3254 | tellStart | `tell()`: the street ducks, voices are choked |
| 3714 | struck, exchangeEnd | struck (ends 4020) |
| 3759 | | catSpit, Cash (spit.0; +45 ms) |
| 3809 | | collarTick (+95 ms) |
| 3834 | | mangoHurt (mango.hurt.3; +120 ms) |
| 3874 | | spectatorOoh (crowd.6) |
| 4474 | chewStart (1646 ms) | |
| 4514 | | cashPhrase (cash.phrase.0; ends 5950) |
| 6120 | tellStart | `tell()` |
| 6580 | struck | struck, catSpit 6625, collarTick 6675, mangoHurt 6700, spectatorOoh 6776 |
| 7340 | chewStart (1790 ms) | |
| 7380 | | cashPhrase (cash.phrase.5; ends 9117) |
| 8417 | | trainPass |
| 9130 | tellStart | `tell()` |
| 9590 | struck | struck, catSpit 9635, collarTick 9685, mangoHurt 9710, spectatorOoh 9767 |
| 10350 | chewStart (1428 ms) | |
| 10752 | | mangoTaunt (mango.grumble.1; ends 11072) |
| 11142 | | cashPhrase (cash.phrase.3; ends 11764) |
| 11778 | tellStart | `tell()` |
| 12238 | struck, roundEnd (loss) | struck, catSpit 12283, collarTick 12333, mangoHurt 12358, spectatorOoh 12399 |
| 13138 | | loseSting |
| 13392 | (the loss gloat) | cashPhrase (cash.phrase.4; ends 15748) |

### Contacts and voices

- **The BIG SLAP leads the hits by about 3 dB.** The finisher's split is in `audio.finisher` (`src/tuning.ts`):
  - three paws 18 ms apart;
  - the paws, the crack and the thwack driven through a tanh (span 4, body 0.8) after a 300 Hz high-pass;
  - the boom, punch and room 60 ms later and lower.

  The master limiter (−8 dBFS, 10:1) held every hit near the same level. With the finisher on the sfx bus it led the loudest other hit of its round by only 0.9–2.3 dB in the V2 review's measure (loudest 50 ms in 300 Hz–4 kHz, from the hit's onset to 60 ms after it, in the whole mix). Making it 1 dB louder, or the counter slaps 1 dB quieter, moved that by 0.1 dB. It now plays on the **punch bus** (`mix.ts`), which takes the master gain and joins after the limiter, into the soft clip, with its trim at −2 dB. Measured on 25 rounds (`attract`, `clean`, `whiff`, `flinch`, `bapko`; seeds 7, 3, 11, 23, 42):

  | Cue | n | Loudest 50 ms, 300 Hz–4 kHz, in the mix | Loudest 200 ms |
  |---|---|---|---|
  | BIG SLAP | 20 | −10.7 to −10.1 dB (V2 review: −12.3 to −11.7) | −13.7 to −12.8 dB |
  | Counter slaps | 55 | −14.7 to −13.1 dB | −19.6 to −15.5 dB |
  | Bap hit | 10 | −13.7 to −13.0 dB | −18.3 to −17.0 dB |
  | Cheap shot | 15 | −21.7 to −20.2 dB | −20.6 to −17.8 dB |

  In every round with a finisher it leads the loudest other hit by 2.6–3.7 dB (2.1–3.5 dB over 200 ms). Before, those figures were 0.9–2.3 dB and 0.4 dB. Its quietest play beats the loudest other hit in any round by 2.3 dB (was 0.7). At −1 dB it led by 3.5–4.7 dB, which looked like more than the step needs. Nobody has heard it.
- **Cash's spit lands 45 ms after his strike** (the `struck` layer, as Mango's on his bap). At 0 ms the spit's own attack came 16 ms after the slap's and 4 dB over it, which made one fused hit. The order is now: the slap, the spit (+45 ms), the collar tick (+95 ms), Mango's hurt (+120 ms). The collar tick always follows the impact.
- **One mouth** (`CueDef.mouth`, `CASH_MOUTH` in `cues.ts`). As Cash's phrase starts, his own grumble, hiss or reaction still sounding fades out over 60 ms and is silent at the onset. After the cheap shot his grumble (3793–4480 ms) ran 151–255 ms into the next phrase in 4 of 5 `attract` seeds. In the phrase's first 250 ms the grumble's loudest 50 ms (phone band) fell from −21.1 to −24.2 dB to under −44.6 dB, below the street bed alone (−32).
- **One mouth for Mango** (`CueDef.yieldsTo`): his taunt never sounds over the player's growl. It does not start while the growl is held, and a growl pressed before or during it silences it (60 ms fade; entirely if it had not begun). In `attract` the bot growls at 1440 ms, so the 1480 ms taunt stays silent. Its head roll stays, and Cash still waits for it. The debug log records voices as they start: a voice silenced later (by the tell, a stop or one mouth) is not logged again.
- **The reply duck spares the growl.** `REPLY_DUCK` dips Mango's grumble and the crowd while Cash grumbles back, never the player's growl. A growl re-pressed during the grumble came in 6 dB down (`tests/audio-duck.test.ts`).

### clack: the beginner mode's blocked bap

`play('clack', t, { pan? })`: a hollow paw-on-paw knock, short and woody, fully synthesized.

- three damped modes: 720 Hz (τ 40 ms), 1620 Hz (18 ms) and 2950 Hz (9 ms);
- a 1 ms noise tap band-passed at 2.4 kHz;
- a 170 Hz pad thump (τ 14 ms);
- panned 0.12, 0.16 s long, on the sfx bus at −3 dB, cooldown 60 ms, 2 voices, ±0.6 st;
- alone: peak −7.9 dBFS, phone −27.6 dB over 400 ms, −18.9 dB over 50 ms.

It has no voice and needs no recording, so it plays even when both sprites failed. The integrator wires it to the beginner mode's blocked bap at the paws' contact.

### No synthesized creature; the debug log; failure modes

Every cat cue names the recording it needs (`CueDef.needs`: `'bank'` for `cats.mp3`, `'phrases'` for `phrases.mp3`). Until that sprite is decoded, or if it failed, the cue plays nothing. The jaw, the tell and the rest of the round are unchanged, and the street and every contact still sound. The synthesized voices remain only behind `setSynthFallback(true)` (the lab's **real cats** switch). Both sprites are preloaded by `prewarm()` and `unlock()`. An offline render waits for them, up to 10 s.

`?audiodebug=1` logs every voice the engine starts or skips to the console and to `window.__catbeefAudioDebug.log`. Each entry has the cue, the sim time and start, the source (recorded, synth, silent), both sprites' decode state, the take, the pitch ratio, the voices sounding on the voice bus, the smack count, and why a voice was skipped.

`e2e/audio.spec.ts` (phone-390) checks the decoded audio itself, `loss` seed 7:

| Case | Result |
|---|---|
| Cold load | Both sprites decoded: `cats.mp3` 678,400 bytes, `phrases.mp3` 94,563 bytes and 9.39 s, decoded in 14 ms, sync pulse 1.000. One recorded phrase this chew, rate 1, no smack. The voice bus is −25.5 dB in the phone band against a −33.3 dB street. |
| Reload | Both sprites asked for again (HTTP 200, about 6 ms) and decoded. The chew renders the same to 0.01 dB. |
| Offline after decode | Nothing refetched. The first chew renders as it did online (0.0000 dB). The second chew still sounds (−18.1 dBFS RMS). |
| `phrases.mp3` aborted | Cash's phrases are logged silent (skipped: phrases). No synthesized creature. Mango's taunt still plays. The street matches to 0.05 dB. The frame at the phrase's peak is identical: 0 of 585 × 1266 pixels differ. |
| Both MP3s aborted | Nothing over the street in the chew (−132 dB). The street is unchanged. The frame is identical. |
| Live in real time against offline | The same cues, sources, takes, rates and smacks. Starts within 40 ms (measured 0–23 ms). |

Muted, the live engine starts no one-shots, while the director still calls them and the offline render plays them. After a mute the bank's "never the same take twice" memory can therefore pick a different take than the render (catSpit spit.0 against spit.1). Cash's planned phrases never differ. A phrase that fell due while muted is joined where its take has got to once the game is unmuted (`PhraseQueue`; only in live play, since capture mode's recording port never drops a play).

## V3 sound

What V3 changed in the sound, each measured offline in the game's own renders (capture mode, seeded plans) unless it
says live; how any of it sounds is untested, since nobody could listen.

### Every press sounds

Every V2 press asks for one short tactile sound at the press, under what the press then does (the slap, the clack,
the duck's swoosh over his head): **padDuck** (a fur whoosh) for DUCK, **padBap** (a paw swish) for BAP. The duck's
is asked for as `duckSwish` with `{ pad: true }` (`layers.ts` `PRESS_AS`), so the impact effects, which key on the cue
name, still dust the duck. Neither is choked by the tell or ducks the mix, both sound late rather than vanish (the
lenient late allowance), and repeats are capped at one per 40 ms; a flurry gets lighter (−1.2 dB per press in the
last 400 ms, never under −6 dB) and each press varies ±1 dB in level and ±8 % in band (`audio.pad` in
`src/tuning.ts`). Presses with no press sound, seeds 7 and 3: v2spam 11 of 88 and 3 of 81 (bapSwing's 100 ms
cooldown), every big slap's press: now none. Press to onset in the render: 5.7–6.7 ms (the master compressor's
look-ahead). Live, headless desktop Edge, real touches: press to the voice's start p50 29.8 ms, p95 39.7 ms (not a
phone). A DUCK in the reply has no event since 8ff159c, so it has no sound either (the sim's half).

### Dry mouth sounds

`smack` (the deli bag's six bites) and the jaw after Cash's "mek!" play a dry jaw click (`playJawClick`: two sine
modes, 1.9 and 3.1 kHz, 6 and 3 ms decays, and an 8 ms tap of band-passed noise), no longer the wet gum smack:
energy after the first 12 ms −8.8 / −7.5 dB → −17.6 / −17.8 dB of the total, 3–10 kHz active 28–34 → 13–14 ms. The V1
chain (`?chew=A`) keeps its own smack. The V2 chew's gum chomp is visual only.

### When the swat comes sooner

A quick slap's `shield` event gives the chew's end (`ms`). When the sim brings the swat sooner than the chew was
planned (P1's V3 tempo: 250–450 ms after the slap), `Director.voiceUntil` fades the phrase already playing to end
10 ms before the tell (its 25 ms cut), drops the phrases not played yet that would not end by then and closes the
jaw with the fade; Cash's yelp sounds only if it ends 10 ms before the tell (the short "mek!" from just after the
contact if the long one does not fit, else none). On a scratch merge with that tempo (8 plans × 3 seeds, 72 tells):
phrases still sounding at the tell 14 → 0. On the old tempo nothing changes (identical calls, 24 renders).

### The voice files: loading and fallback

Live (headless Edge, phone viewport, real touches): `cats.mp3` and `phrases.mp3` load with 200, the bank is ready
about 0.42–0.45 s after its fetch starts, every cat cue plays the recording. Blocked or undecodable: every cat cue
plays nothing (skipped `bank` / `phrases`), the pads, contacts and street still sound. A failed load is fetched
again on a later press (`audio.voiceRetry`: at most every 3 s, 4 times), so one dropped connection at load no
longer mutes the cats for the session.

### Dry take or game voice

`assets-src/audio/dry_pairs.py` puts each phrase's source recording (uncut, unprocessed) beside the game's take,
matched in EBU R128 loudness, into `captures/audition/dry/` for `lab/audition.html`. Game minus dry, by octave: the
same shape from 250 Hz to 8 kHz (within 0.5 dB, except one take's 250 Hz band), 16 kHz 4–6 dB down, 125 Hz 1–2.5 dB
down. Six takes end where the dry voice is already 36–45 dB down; one (`cash.phrase.1`) drops a quiet murmur after
its end (−26 to −32 dB for 0.4 s). By these measurements the processing does not hurt, so the voice is unchanged.

## Cues

Timing column legend:

- **CD** is the cooldown in ms. A replay of the same cue closer than this is dropped.
- **V** is max voices. The oldest voice is stolen with a 15 ms fade.
- The cat cues (`catHiss`, `catSpit`, `catGrumble`, `catPurr`, `catStartle`) count both per cat (`perCat` in `cues.ts`): one cat's voice never drops or cuts off the other's.
- **±st** is the random pitch variation per play. It is seeded by cue and time, so replays sound identical.

| Cue | Trigger (GameEvent) | Recipe | Duration | Gain dB / peak dBFS / phone dB | CD · V · ±st | Visual equivalent | Notes |
|---|---|---|---|---|---|---|---|
| **lawu** | V1 chain, now only with `?chew=A`: `chewStart`, one call per beat from `chewPattern()` | **Recorded:** Cash's yowls (7 takes from one big tom, pitched to about 330 Hz). Each yowl is cut into its opening (the la) and its closing (the wu) and held on its pitch. The la plays from its onset and the wu is end-aligned, so the yowl's own closing lands on the beat's jaw snap. A la and the wu after it come from the same yowl. Each syllable gets a glide on top (`ARTIC` in `synth/sampled.ts`): la −1.7→+1.7 st opening brighter; wu +1.0→−3.8 st, closing darker and quieter. From intensity 0.62 the takes switch to rough ones (the throat pulsing of a real growl through the yowl). Intensity also raises pitch (1.6 st per unit), level and brightness. Wet gum smack at the end of each beat ("tk" after la, "pop" after wu). **Fallback:** the formant voice (saw at f0 ≈ 468 Hz, three formants, nasal notch, lip lowpass, breath noise; la "lya" with an arching pitch, wu rounded with a 6 st fall). | 112–340 ms per syllable; chew 1.2–1.9 s | 0 / −7.2 (chew) / −18.5 (chew); one la at 0.6: −8.1 / −24.4 | 60 · 3 · 0.15 | Cash's jaw: open on onset, snap shut on smack | **Signature.** Measured over the voiced part of every beat of three lab chews, the la rises 1.8–2.3 st and the wu falls 2.1–2.7 st on every beat (the synth: +2.6, −2.9 to −3.9). The last beat has `cut: true`: it holds an opening vowel and is chopped exactly at the tell. Choked by `tell()`. |
| **smack** | The deli bag's bites (ending.ts); inside `lawu` (V1, `?chew=A`) the chain plays its own | V3: a dry jaw click (`playJawClick`): sine modes at 1.9 and 3.1 kHz (6 and 3 ms decays) and an 8 ms tap of band-passed noise, on the sfx bus. No wet mouth sound. | 50 ms | 0 / −12.2 to −13.7 (intensity 0.3) / not metered | 40 · 3 · 1 | The jaw shuts on the bite | Was the gum smack (click, pop, crackles, lips-parting burst). Chopped 8 ms by `tell()`. |
| **lawuMango** | V1 chain, only with `?chew=A`: `chewStart`, Mango's idle taunt, `mangoTaunt()` (wu-la-wu) | **Recorded:** a studio cat's meows (8 takes), pitched to about 520 Hz and articulated as Cash's (same glides), with no rough takes and no smack, panned left. **Fallback:** the formant voice, lower (335 Hz), rounder, less drive. | 3 syllables ≈ 0.75 s | +1 / −8.6 / −21.3 | 80 · 2 · 0.2 | Mango's head roll (24° / 320 ms) | Must end before the tell (the director checks). Choked by `tell()`. |
| **cashPhrase** | `chewStart` / `chewResume` (director, V2 default): one call per phrase from `phrasePlan()`; the loss gloat | **Recorded:** one whole yowl of seven (`phrases.mp3`) at its native speed and pitch (310–412 Hz), 4 ms in, uncut whenever a take fits the chew; only when none fits does a planned cut lose at most 15 %, fading out over 90 ms (raised cosine) and ending 10 ms before the tell. A dropped play is joined mid-take (`PhraseQueue`); after a pause the rest is played again from where the jaw is (`relock`). No smack. Ducks the street 3 dB (`VOICE_DUCK`); his own grumble, hiss or reaction ends at its onset (`mouth`). Silent until `phrases.mp3` is decoded. | 0.62–2.36 s | +7 / about −4.4 (take 0) / −18.5 (take 0) | 120 · 1 · 0 | Cash's jaw on the take's annotation (`ChewPlan.voice`), ear flicks 140 ms after each peak | **V2 signature** ([V2 sound](#v2-sound)). Choked by `tell()` (20 ms) if anything is left. |
| **mangoTaunt** | `chewStart` (director, V2): Mango's grumble before Cash speaks (ex 0 at +80 ms, later exchanges 55 % at +180–440 ms) | **Recorded:** the first 320 ms of one of Mango's grumbles, 3 st down (±0.3), 8 ms in, 90 ms out, panned −0.25. Ducks the street 3 dB. Moved earlier (to +80 ms at most) when Cash's whole phrase needs the room after it, dropped if even that fails; yields to the player's growl (`yieldsTo`). | 0.32 s | +10 / −5.8 / −24.3 (50 ms −19.3) | 300 · 1 · 0.3 | Mango's taunt head roll; Cash's answer tilt | Lower and shorter than V1's wu-la-wu, so Cash's phrase has the room. Choked by `tell()`. |
| **clack** | The beginner mode's blocked bap: `clack` at the paws' contact (press + 90 ms), Mango's `catGrumble` 60 ms later (director-v2.ts); the blocked puff spawns from it (fx/schedule.ts) | Synthesized: three damped modes 720 / 1620 / 2950 Hz (τ 40 / 18 / 9 ms), a 1 ms noise tap at 2.4 kHz, a 170 Hz pad thump (τ 14 ms). A hollow, woody paw-on-paw knock. Needs no recording. | 0.16 s | −3 / −7.9 / −27.6 (50 ms −18.9) | 60 · 2 · 0.6 | Paw meets paw | See [clack](#clack-the-beginner-modes-blocked-bap). |
| **pulseThump** | The double swat's shoulder pumps (`pulse` n 1, 2: 700 and 350 ms before the chew ends) | Synthesized: a soft padded "hup", a 340→200 Hz sine body (τ 30 ms) over a 110 Hz one (τ 40 ms) and a pink fur breath at 1000→700 Hz; n = 2 is 2 st higher. Pan 0.25. | 0.14 s | +2 / not metered / in v2double seed 3, loudest 50 ms in 300 Hz–4 kHz −22.6 (n 1) and −17.9 (n 2) against −16.1 / −14.6 for the rest of the mix (Cash's phrase) | 120 · 2 · 0.3 | Cash's shoulder pumps | Integrator's stand-in so the two pumps count out loud; choked by `tell()`. Not checked by ear. |
| **dizzy** | The early duck's wobble (`earlyDuck` + 260 ms; untilT is +600 ms in V3). The `wobble` event (a DUCK while off balance) is no longer emitted since 8ff159c: DUCK always responds | Synthesized: a slide-whistle "wheeoo", a triangle 820→560 Hz wobbling ±6 % at 8 Hz, low-passed at 2.4 kHz. Pan −0.3. | 0.42 s | −12 / not metered | 500 · 1 · 0.5 | Mango's dizzy wobble | Choked by `tell()`, so an early duck just before the warning stays silent in it (v2early seed 7: both plays dropped, by the tell and the cooldown). Not checked by ear; no measured round sounded it. |
| **paperCrunch** | The loss gag's deli bag (ending.ts `loss()`): Mango's landing (+10 ms after the landing's `struck`) and each bite (`soft`, with the smack) | Synthesized: 22 crackles of band-passed white noise (2–6 kHz, 4–9 ms, scattered over 150 ms, seeded) over a 1.2→0.8 kHz pink rustle; `soft`: 12 crackles over 110 ms at −14 dB. Pan −0.4. | 0.25 s | +2 / not metered / v2loss seed 7, loudest 50 ms in 2–8 kHz: landing −18.3 against −26.1 for the rest of the mix; bites (at −11 dB then) −21 to −23 against −34 to −40, now 5 dB lower | 80 · 2 · 0.8 | The bag takes him, the rim folds shut on each bite | Integrator's addition; classic's loss gag gets it too (the ending is shared). Not checked by ear. |
| **ambience** | `roundStart` (`startAmbience()`); runs between rounds | Held bed. Brown traffic roar, pink mid texture with slow swell, wandering car band, 120/240/360 Hz deli hum (left), air. Distant honk or siren every 7–16 s. | Held loop | +5 / −12.9 / −31.9 | 0 · 1 · 0 | The street | World bus: the only bus the tell ducks. |
| **trainPass** | Once per round (director, mid-round) | Girder rumble (brown and pink), steel roar and rail hiss bands for phones. 4 cars × 2 trucks × 2 axles of PCM wheel clacks, motor whine with doppler drop, flange squeal. Pan from far right to near right and back. | 6.4 s | −1 / −3.7 / −29.0 | 8000 · 1 · 0.3 | Elevated train on the right | World bus, so a tell during the pass still ducks it. |
| **growl** | `growlStart` → `play`; `growlStop` → `stop(handle)`; also `growlHold` (alias) | Held. **Recorded:** Mango's growl. An onset take (4 hard-starting growls, the first 100 ms lifted for phones) rises 0.94→1.04 in rate over 400 ms as the charge builds. From 0.26 to 0.36 s an equal-power crossfade hands it to a seamless loop (5 stretches of long growls voiced all the way through, 1.23–1.54 s, levelled to the onset's body on the phone band), which starts anywhere in its first half. Every take's 70–350 Hz sits 6.5 dB under its phone band, and its peaks through the game's filters are trimmed under the master limiter (see [the held growl](#the-held-growl)). The press bites: 0→`GROWL_ONSET.body` × 1.5 in 12 ms, settling by 70 ms, with 90 ms of a real hiss's breath band-passed at 2.8 kHz as the "grr". The body is back at full level by 0.4 s and swells 1.4 dB by 1 s (`audio.growl` in `src/tuning.ts`, read as `GROWL_HOLD` in `synth/sampled.ts`). A landed bap, the BIG SLAP and the swing dip it for a moment (`DUCK`). Cash's grumble back no longer does (V2: the player's own voice is input feedback). Lowpass opening 2.2→6 kHz, a 1.5 kHz presence lift (+9 dB) for phones. The release drops the rate to 0.82 in 90 ms. **Fallback:** two detuned saws 70→96 Hz, AM flutter, drive, breath hiss, /ə/-/o/ formants, the same `GROWL_ONSET` bite and rasp. | Held (max 8 s) | −2 / −9.2 (was −3.9) / −23.1 (bite, the loudest 50 ms of the first 100 ms: −24.3 to −26.8 over 16 holds; synth −25.5 to −26.8) | 120 · 1 · 0.3 | Mango's growl pose, ring filling | See the press rows and [the held growl](#the-held-growl) above. Choked by `tell()` if still held. |
| **charged** | `charged` (400 ms of growl) | Gold "ting": 6 inharmonic bell partials from 2093 Hz with detuned twins (τ 45–130 ms), hiss, rising glint, chain jingle. | 0.35 s audible (0.7 s tail) | −5 / −7.0 / −27.9 | 300 · 1 · 0 | Gold ring locks on | Decision cue. Short, so it never covers the chew climax. Choked by `tell()`. |
| **padDuck** | Every V2 DUCK press (`dodge`, `earlyDuck`), asked for as `duckSwish` with `{ pad: true }` | V3: a fur whoosh: pink noise band-passed 2.3→0.75 kHz over 90 ms, a white band 4.8→2.6 kHz, five fur flicks (3–6 kHz) in the first 50 ms and a 190→120 Hz thup at +20 ms. Pan −0.3. ±1 dB, ±8 % band per press. | 0.17 s | 0 / −13.5 to −14.9 at a −4 dB trim (lab, limiter off; 4 dB more now) / not metered | 40 · 3 · 0.8 | Mango drops | Not choked by the tell, no duck; a flurry −1.2 dB per press in 400 ms, floor −6 dB. A forgiven pulse duck −4 dB. |
| **padBap** | Every V2 BAP press (`playBap`, `whiff`, `quickSlap`, `clack`, `doubleSlap`, `bigSlap`) | V3: a paw swish: white noise band-passed 1.7→4.4 kHz in 55 ms over a pink 0.9→1.6 kHz body and a 1.35 kHz tick, swept −0.2→+0.25. ±1 dB, ±8 % band per press. | 0.14 s | −1 / −13.3 to −15.3 at a −4 dB trim (lab, limiter off; 3 dB more now) / not metered | 40 · 3 · 0.8 | Mango's paw goes | As padDuck. Under the slap, the clack or the whiff the press then makes. |
| **duckSwish** | `dodge` (immediate input feedback) | High-passed white noise band 3.4→1.3 kHz plus a falling 1100→520 Hz "zip" chirp. Pan left. | 0.16 s | −2 / −8.2 / −29.8 | 120 · 2 · 1 | Mango ducks | The first sound after the silent tell. |
| **swipeWhoosh** | Cash's strike whiffs (dodge success; director plays it 40–60 ms after the duck); also `bapSwing` (alias, from the left) | Pink band 380→1500→520 Hz plus brown body. `pan` is the side the swing starts from (default 0.45: right to left). Layer: Cash's spit (`catSpit`, −3 dB) as the paw passes. | 0.3 s | +4 / −6.5 / −26.1 (bare: −6.9 / −29.1) | 120 · 2 · 1 | Cash's paw passing over Mango | Recovery of Cash's anticipation. |
| **slap** | `counterTap` {n} (at the press: the first tap plays immediately) | `pawSlap`: 4 PCM variants of a dense paw (`PAW` in `synth/procedural.ts`): a short crack, four pads 6–7 ms apart each a 1.5 kHz body and a 2.6 kHz skin burst held 4 ms, fur, a 300→170 Hz knock, driven hard (tanh ×4.5) so its peak sits at most 9 dB over its loudest 50 ms in the phone band (the old slap's crest was 11–14 dB, and the limiter capped it). n = 2 is +1.5 st and harder. Ducks the rest of the mix 5 dB for 50 ms (`DUCK.hit`). | 0.12 s | +1 / −3.5 (n2 −2.7) / −17.6 (n2 −17.2; 50 ms −8.8, n2 −8.3; was −3.0 / −25.0, 50 ms −16.0) | 50 · 3 · 0.8 | Paw on Cash's cheek, hit flash | Contact. Short so double taps read as two, but with a body a phone speaker carries. |
| **collarTick** | 80–150 ms after `counterTap`, `struck` and finisher success | 6 PCM variants: 2–3 ticks of a heavy gold link (partials 2.28/3.53/5.26/7.35 kHz). Pan left. | 0.1–0.2 s | −9 / −12.3 / −33 | 60 · 2 · 1.5 | Mango's gold chain settling | Recovery detail. |
| **cashReact** | 80–150 ms after `counterTap` (`mrrp` / `mek` / `mrr`, never the same twice in a row); `mrrow` after finisher success and KO | **Recorded:** `mrrp` a real chirp pitched down to Cash (4 takes), `mek` a squeak (3), `mrr` the first 0.4 s of a trill (4), `mrrow` the squall of a real night fight, a yowl breaking into the scream (4). **Fallback:** short formant vocalizations from the cat voice. | 0.17–0.4 s (mrrow 0.6 s) | +4 / −11.5 (mrrow −4.5) / −27.6 (mek −26.1, mrr −27.2, mrrow −18.6) | 150 · 1 · 0.5 | Cash's head snap, ear flick | Reaction, always delayed. The finisher's `mrrow` at contact +130 ms is Cash's yelp at the KO launch (the launch's own call 15 ms earlier falls inside the cooldown). |
| **struck** | `struck` (Mango loses nerve); also `cheapShot` (alias, with Cash's hiss instead) | 3 PCM variants: dull impact, saturated 165→58 Hz thump, body rings, fur rustle. Layer: Cash's spit (`catSpit`) on the hit. | 0.3 s | 0 / −2.6 / −25.6 (bare: −3.2 / −33.7) | 150 · 2 · 0.8 | Cash's paw lands on Mango | Contact. Followed by mangoHurt and collarTick. |
| **mangoHurt** | 100–150 ms after `struck` | **Recorded:** "mrrRAW": one of Mango's meows (6 takes) squeezed to 0.42 s with its pitch kept, its onset roughened with a real growl's pulsing and grit. **Fallback:** a rough low onset leaping into a wobbling formant yowl. | 0.42 s | +3 / −9.1 / −21.1 | 300 · 1 · 0.5 | Mango's recoil | Reaction. |
| **ringOpen** | `finisherOpen` +30 ms (director) | Soft gold shimmer (1319/1976/2637 Hz) with 11 Hz tremolo, 70 ms swell. | 0.45 s | −6 / −13.1 / −26.1 | 300 · 1 · 0 | The finisher ring appears | Under Cash's flinch. |
| **finisherWindup** | `finisherPress` → `play`; `finisherRelease` / `finisherExpire` → `stop` | Held. Rise to 300 ms, then a "ready" ping (2637 Hz) and an octave shimmer for the 300–650 ms sweet spot. After 650 ms it sours and wobbles. 30 ms release. | Held (max 2.5 s) | −1 / −11.3 / −22.0 | 200 · 1 · 0 | Ring fills and glows in the sweet spot | Anticipation. The ping is the audio cue for "release now". |
| **finisherSlap** | `finisherRelease` with success | The dense paw (as `slap`), a 1.4→0.85 kHz noise thwack 30 ms after it, saturated 115→42 Hz boom, 300 Hz punch, room tail, chain jingle, 3.5 kHz "ting". Layer: Mango's spit (`catSpit`, −2 dB) 30 ms after the paw. Ducks the rest 6 dB for 60 ms (`DUCK.finisher`). V2: three paws 18 ms apart, a driven crack and thwack, the boom 60 ms later (see [Contacts and voices](#contacts-and-voices)). Plays on the **punch bus**. | 1.0 s | −2 / −2.4 (−2.8 through the soft clip) / −15.2 | 300 · 1 · 0.3 | Big hit, hit-pause, camera kick | The biggest contact: 1 s long with the boom under it. On the sfx bus the master limiter held it with the other hits: in whole rounds it led the loudest other hit by 0.9–2.3 dB (loudest 50 ms, 300 Hz–4 kHz), and 1 dB more gain moved that by 0.1 dB. On the punch bus, which joins after the limiter, it measures −10.7 to −10.1 dB there and leads by 2.6–3.7 dB; a whole round then peaks on it at −1.7 dBFS, under the soft clip's −1.2 dBFS ceiling. The level split is `FINISHER_THWACK` in `synth/sfx.ts`. Earlier, the boom and punch were trimmed (0.6→0.45, 0.5→0.3) for the thwack, because a phone does not reproduce sub-bass and in the mix the boom drove the limiter down over the slap. Then the thwack was raised (peak 0.7→1.6, 45 ms shoulder 0.32→1, gone by 0.1 s instead of 0.13 s), and the crack (0.6→0.45) and the boom (0.45→0.32, −3 dB) were cut further. That made the slap 2 dB louder in the round with the peaks unchanged. The headphone weight of the boom has not been checked by ear. |
| **finisherWhiff** | `finisherRelease` failure, or `finisherExpire` with `pressed` | Big comic whoosh left to right plus a sliding-down triangle "fwooo" with vibrato. | 0.78 s | +1 / −8.1 / −23.2 | 300 · 1 · 0.5 | Mango overswings | The charge is spent. |
| **boxCrash** | `roundEnd` win: Cash lands in the boxes | 2 PCM variants: impact, cardboard crumple grains, thuds at 0.17/0.36/0.53/0.84 s, can bounces from 0.27 s, rattle to 1.85 s. Pan right. | 2.0 s | 0 / −2.7 / −26.6 | 1000 · 1 · 0.5 | Cash tumbling into the box pile | KO. |
| **winSting** | `roundEnd` win, after the crash | Brass voice "da-da-da-DAAA" (D5 F5 G5 into a Bb chord), kick, cymbal splash. Layer: Mango's smug purr (`catPurr`) at +1.1 s, as the chord fades. | 1.8 s (purr to 2.85 s) | 0 / −2.6 / −19.6 | 1000 · 1 · 0 | Result card | Music bus. Under the brass the purr was masked. Its first 0.2 s are still under the chord's tail; then it holds 6–10 dB over the street bed for 1.05–1.15 s (100 ms frames of the phone band; it was 3 dB over for 0.10–0.35 s). See [the victory purr](#the-victory-purr). Not checked by ear. |
| **loseSting** | `roundEnd` loss | Four descending wah notes (E4 Eb4 D4 Db4), the last drooping, then a deflating "pffft". | 2.5 s | −2 / −5.0 / −18.1 | 1000 · 1 · 0 | Result card | Music bus. |
| **carAlarm** | `roundEnd` tie | Two-tone wee-woo, rising sweeps, three honks, chirps. Horn-speaker band, drive, 85 ms facade echo. Layers: both cats startle (`catStartle`), Mango at +70 ms and Cash at +140 ms. | 3.1 s | −9 / −4.2 / −16.2 (bare: −10.1 / −17.3) | 3000 · 1 · 0 | The sedan's lights flash | Steady and bright, so it is very loud on phones. Trimmed hard. |
| **sleeperSnore** | Sleeper reveal after a win (`roundEnd.sleeper`); stopped by `stopAll` on rematch | Held. **Recorded:** a real purr (an 8-month-old tom) as a 3.5 s seamless loop, faded in over 0.8 s. **Fallback:** a 3.4 s breath LFO into an inhale purr-snore (brown noise plus 48 Hz buzz with 23 Hz flutter) and an exhale "pfff". | Held loop (max 60 s) | 0 / −6.7 / −29.3 | 500 · 1 · 0 | The sleeper on the hood | |
| **spectatorOoh** | Director: 40 ms after the first spectator's "ooh" mouth (spectators start 0–140 ms apart), after a perfect dodge's whiff (60% per spectator), `struck`, the second counter slap, a finisher success and the KO landing | **Recorded:** each spectator a different take: chirps, trills and mews (10 takes from at least three cats, a Siamese among them), starting 0–140 ms apart, pitched to the spectator, panned. **Fallback:** four quiet panned formant voices going "ooooh". | 0.6–0.7 s | +2 / −10.8 / −25.9 | 800 · 1 · 0.5 | Spectators lean in | Choked by `tell()`. |
| **uiTap** | HUD buttons (mute, settings) | Tiny 1650 Hz sine plus 2480 Hz triangle tick. | 0.09 s | −10 / −14.7 / −37 | 30 · 2 · 0.5 | Button press | UI bus (−2 dB). |
| **rematchWhoosh** | `rematch` (after `stopAll`) | Rising reverse swell in two crossing layers, ending in a pop. | 0.58 s | 0 / −8.6 / −27.8 | 400 · 1 · 0.3 | Wipe to the new round | UI bus. |
| **catHiss** | Layer of `cheapShot` (Cash) | **Recorded:** a real hiss (3 takes), trimmed to hit at once (12 ms attack), at each cat's pitch (Cash −1.5 st, Mango +0.8 st), panned to the cat. **Fallback:** filtered noise. | 0.8–0.9 s | 0 / −9.9 / −24.9 | 250 · 1 · 0.6 | Cash's cheap shot | `{ who }` picks the cat (default Cash). |
| **catSpit** | Layer of `struck` and `swipeWhoosh` (−3 dB) for Cash; of `finisherSlap` (−2 dB) and `bapHit` for Mango | **Recorded:** a 0.2 s spit from the middle of a real hiss under a 2 ms attack and a fast decay, plus a lip "puh" (4 takes). **Fallback:** a noise burst. | 0.2 s | 0 / −4.3 / −26.2 (Mango −26.6) | 120 · 2 · 0.8 | The hit | |
| **catGrumble** | Layer of `bapBlocked` (Mango, +60 ms) and `guardUp` (Cash) | **Recorded:** Mango: a short frustrated growl (0.55 s, 4 takes). Cash: a low growl-moan at −2 st (0.6 s, 4 takes). Both through the phone presence lift. **Fallback:** the reaction voice. | 0.55–0.7 s | 0 / −9.1 / −24.3 (Cash −8.2 / −26.9) | 400 · 1 · 0.4 (per cat) | Blocked bap; Cash's guard | Choked by `tell()`. On `guardUp`, Cash's grumble waits for Mango's hurt to end and dips Mango's voice and the crowd while it speaks (see [Cash's grumbles](#cashs-grumbles)). In a round, Cash's guard comes back up 370 ms after a blocked bap (the cheap shot at +220, the guard 150 ms later), while Mango's grumble from the block is still sounding. With one cooldown for both cats, Cash's grumble was always dropped. Now each cat counts its own. In seed 7 (attract), the old and new renders differed only from 3.405 to 4.095 s, which is Cash's grumble, peaking at −25.8 dB phone (50 ms). There it sat 5–9 dB under the rest of the mix (Mango's hurt, Cash's hiss), until it waited for the hurt. |
| **catPurr** | Layer of `winSting` (Mango, +1.1 s) | **Recorded:** a 1.75 s purr (3 takes from three stretches of one purr; 80 ms in, 0.4 s out), its breath evened out, its rumble shelved 6 dB down and levelled to −26.5 dB in the phone band, through the presence lift. **Fallback:** the snore synth, released at 1.1 s. | 1.75 s | 0 / −4.8 / −25.8 (was −3.2 / −27.8) | 1000 · 1 · 0.3 | Mango's victory pose | |
| **catStartle** | Layer of `carAlarm` (Mango +70 ms, Cash +140 ms) | **Recorded:** a real chirp (4 takes per cat; Cash's 5 st lower than Mango's). **Fallback:** the reaction voice. | 0.3–0.45 s | 0 / −8.9 / −23.4 (Cash −9.1 / −22.6) | 60 · 2 · 0.6 | Both cats jump | |
| **growlHold** | `barOpen` → `play` (the RELEASE TO BAP bar); stopped at the gold zone's end (director, 60 ms early) | The finisher windup's voice: a rise, then the 2637 Hz "ready" ping at 300 ms, inside the gold zone (280–460 ms). Silence after the zone means too late. | Held (max 1.2 s) | −5 / −16.3 / −26.1 | 200 · 1 · 0 | The bar and its gold zone | Choked by `tell()`. See [the bap in the round](#the-bap-in-the-round). |
| **bapSwing** | `bap` (the release) | `duckSwish`: high-passed noise 3.4→1.3 kHz and a falling zip. Ducks the rest 6 dB for 70 ms (`DUCK.swing`): the growl it releases was its masker. | 0.16 s | −1 / −6.6 / −28.5 (50 ms −20.5) | 100 · 2 · 1 | Mango's paw swings | Input feedback. |
| **bapHit** | Contact of a landed bap (`bap` +110 ms), `{ n: 2 }` | `pawSlap`, the harder variant. Layer: Mango's spit, 45 ms after the paw (on the contact, or at 30 ms, its peak stacked on the paw's). Ducks the rest 5 dB for 50 ms, 12 dB for a voice begun at most 90 ms before (Mango re-presses the growl 50 ms before his paw lands) (`DUCK.hit`). | 0.12 s | +2 / −1.7 / −16.0 (n 2, as the director plays it; 50 ms −7.3; n 1: −2.5 / −16.3, 50 ms −7.8; was −1.3 / −23.2, 50 ms −14.4, n 1) | 50 · 2 · 0.6 | Paw on Cash's cheek, hit flash | The chew is cut at the bap, so the crack lands in its silence. |
| **bapBlocked** | Contact of a blocked bap (`bap` +110 ms) | `struck`: a dull thud on his raised paw. Layer: Mango's frustrated grumble at +60 ms, +4 dB. | 0.3 s (grumble 0.55 s) | 0 / −3.2 / −20.2 with the grumble (50 ms −17.0) | 100 · 1 · 1.5 | Mango's paw bounces off the guard | Was −5 dB with the grumble at 0: the thud sat under the swing's tail and the bed, the grumble under the cheap shot. |
| **cheapShot** | `cheapShot` (220 ms after a whiffed or blocked bap, or a flinch) | `slap` on Mango's cheek. Layer: Cash's hiss. `collarTick` +95 ms, `mangoHurt` +120 ms follow. | 0.12 s (hiss 0.9 s) | 0 / −4.0 / −23.6 with the hiss (50 ms −18.0) | 100 · 1 · 0.8 | Cash's swat lands | Cash's nasty answer. |
| **guardUp** | Cash's guard paw comes up: 260 ms after a landed bap, 150 ms after a cheap shot | `duckSwish`, soft. Layer: Cash's grumble, +6 dB, as soon as Mango's hurt has ended (at most 500 ms late), dipping Mango's growl and grumble and the crowd 6 dB while it speaks (`REPLY_DUCK`). | 0.16 s (grumble 0.6 s) | −6 / −2.1 / −20.8 with the grumble (50 ms −19.5; with it at +2 dB: −7.3 / −27.0, 50 ms −24.8) | 200 · 1 · 0.8 | Cash's paw up | A short warning: the next bap will be blocked. Was −9 dB with the grumble at 0. |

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

**Then not reached: the bap hit was not clearly above the la-wu.** Its crack measured −18.2 dB, level with a median la-wu beat and 3–4 dB under the loudest ones. Raising `bapHit` by 3 dB moved it only 0.4 dB, because the master compressor (−8 dBFS, 10:1) held its peak.

**Now it cuts through: a dense paw and contact ducks.**

- **A dense paw** (`pawSlap`; `PAW` in `synth/procedural.ts`). A short crack, then four pads 6–7 ms apart, each a 1.5 kHz body and a 2.6 kHz skin burst held 4 ms, with fur and a 300→170 Hz knock, driven hard (tanh ×4.5). Its peak sits at most 9 dB over its loudest 50 ms in the phone band. The old slap's crest was 11–14 dB, so the compressor took the slap down before a phone heard its body. The counter slaps, the bap hit and the BIG SLAP all hit with it (`tests/audio-hit.test.ts`).
- **Contact ducks** (`DUCK` in `cues.ts`). The engine schedules them at the contact's sim time, so a replay ducks the same way. A landed bap and a counter slap dip everything else 5 dB, the BIG SLAP and the swing 6 dB: 4–6 ms in, held 50–70 ms, 150–200 ms out. A voice that began at most 90 ms before the contact is held 12 dB down. Mango re-presses the growl 50 ms before his paw lands, and that bite was the hit's masker. A cue's own layers never dip (`tests/audio-duck.test.ts`).
- **Mango's spit 45 ms after the paw.** On the contact its peak stacked on the paw's and the limiter took 1 dB off the hit. At 30 ms it still met the paw's last pads: the hit alone peaked at +0.9 dBFS with the limiter off. At 45 ms it peaks at −1.7, and the hit measures the same in the round.
- **The BIG SLAP keeps its −2.5 dB.** At +2.5 it gained only 0.4–0.9 dB in the round and peaked at +2.3 dBFS alone. (Superseded in V2: a driven, high-passed body at 0 dB leads every counter slap and bap hit; see [V2 sound](#v2-sound).)

Measured over twenty whole rounds: seed 7 and seeds 3, 11, 23 and 42, each as `attract`, `whiff`, `bapko` and `clean`, with the street bed, limiter on. Each round was rendered again with one cue muted, and again without it. Muted, the cue is silent but its ducks still act: that is the rest of the mix as heard while the cue sounds. Without, the cue never played, which is how the review at 265908a measured; before this change the two are the same. A cue's own sound is the mix minus that rest. The lead is own minus rest in the 50 ms phone-band window where own is loudest, within 120 ms of the contact (the swing 220 ms, the blocked bap 320 ms). The la-wu beat is each beat's loudest 50 ms of the la-wu alone.

| 20 rounds, 50 ms phone band, at the cue's loudest | Before (265908a) | Now |
|---|---|---|
| Bap hit (10 landed): own | −19.2 to −17.8 | −12.0 to −11.6 |
| Bap hit: lead heard / without it | +5.3 to +14.5 | +18.2 to +25.9 / +14.5 to +22.3 |
| Bap hit minus the round's loudest la-wu beat | −5.0 to −1.7 | +2.6 to +4.8 |
| Counter slaps (45): own | −22.1 to −18.8 | −13.2 to −11.6 |
| Counter slaps: lead heard / without | −4.1 to +9.4 | +13.5 to +25.8 / +4.6 to +18.9 |
| BIG SLAP (15): own | −19.0 to −17.5 | −14.1 to −13.5 |
| BIG SLAP: lead heard / without | +4.8 to +15.6 | +15.5 to +25.4 / +10.1 to +19.9 |
| Whiffed swing (5): lead heard / without | +5.2 to +5.7 | +10.3 to +10.7 / +4.8 to +5.2 |
| Swing that lands or is blocked (15): lead heard / without | −3.9 to +5.4 | +2.9 to +11.4 / −1.1 to +5.8 |
| Blocked bap, thud and grumble (5) | +2.8 | +2.9 |
| Cheap shot (10) | +5.3 to +11.9 | +5.2 to +12.1 |
| Round peak (limiter on) | −5.3 to −4.4 dBFS | −5.4 to −4.8 dBFS |

The counter slaps' lowest leads without it (+4.6 to +7.4 dB, 9 of 45) are all the second tap, against Cash's reaction to the first, which began 20–50 ms before it: in the real mix the slap's duck holds that reaction 12 dB down. The whiffed swing leads by 10 dB as heard because its duck holds down the growl it releases. Measured without it, the swing is still 5 dB over the growl, as before.

The held growl under the chew (the mix minus the mix without `growl`, over each hold's voiced la-wu frames): the la-wu now leads it by 1.3–2.3 dB in the phone band, against 3.0–4.2 dB with the gapped bank. In 350–700 Hz the two are level (−1.7 to +1.0 dB). Above 700 Hz the la-wu leads by 13.5–25 dB. Through the compressor, the growl lowers the la-wu's bands by a median of 0.14–0.28 dB (gapped bank: 0.05–0.33).

All of this comes from measurements and spectrograms. None of it has been checked by ear.

### Cash's grumbles

Cash grumbles when his guard comes up (`guardUp`): 260 ms after a landed bap, 150 ms after his cheap shot. The grumble started with the guard at +2 dB. After a landed bap it sat under Mango's growl, which he re-presses for the next bap, and under the crowd's ooh. After the cheap shot it sat under Mango's hurt (`mangoHurt`, 120 ms after the cheap shot, 0.42 s). At its own peak it was level with the rest of the mix after a landed bap (−0.5 to +1.1 dB) and −4.4 to +3.7 dB against it after the cheap shot. Now:

- it is +6 dB (`audio.layerDb.guardGrumble`);
- it waits for Mango's hurt: the layer's `after` starts it as soon as the hurt's voice has ended, at most 500 ms late (no hurt, no wait);
- while it speaks, Mango's grumble and the crowd dip 6 dB (`REPLY_DUCK`: 60 ms in, held 520 ms, 200 ms out). Nothing else dips (`tests/audio-duck.test.ts`). Until V2 the growl dipped too, which also took 6 dB off a growl re-pressed for the next bap; it no longer does;
- when Cash's next phrase starts, the grumble ends at its onset (60 ms fade, `CueDef.mouth`).

The five `attract` rounds (seeds 7, 3, 11, 23, 42), measured as in [the bap in the round](#the-bap-in-the-round), at the grumble's loudest 50 ms within 1.3 s of the guard:

| 5 rounds, 50 ms phone band | Before (265908a) | Now |
|---|---|---|
| After a landed bap (2470 ms): own | −23.1 to −22.5 | −18.4 to −18.2 |
| ... lead heard / without it | −0.5 to +1.1 | +7.1 to +8.7 / +3.4 to +5.0 |
| After the cheap shot (3410 ms): own | −24.2 to −23.9 | −20.6 |
| ... lead heard / without it | −4.4 to +3.7 | +10.8 to +12.9 / +8.0 to +13.0 |
| ... within 0.7 s of the guard (the review's window): heard / without | as above | +4.7 to +11.3 / +3.6 to +6.3 |
| Mango's hurt (10): lead without it | +2.3 to +8.0 | +4.7 to +8.0 |
| Cash's hiss on the cheap shot (10): lead without it, phone band / 4–8 kHz / 8–16 kHz | −8.3 to −4.3 / +4.5 to +12.5 / +10.5 to +13.9 | −7.8 to −1.7 / +4.5 to +13.0 / +10.8 to +13.9 |

After the cheap shot the grumble starts as the hurt ends, 390–395 ms after the guard, and peaks at +705 ms in all five rounds, so a 0.7 s window holds only its start. Mango's hurt now leads by more because the grumble no longer covers it. Rendered without the hurt, the grumble starts on the guard and covers the hurt's window, so the "without" figure undercounts the hurt. Cash's hiss sits under Mango's hurt in the phone band, as it did before. It reads in its own band, 4–16 kHz, and is unchanged there. Not checked by ear.

### The victory purr

Mango's purr rides on the win sting (`winSting`'s layer). It came in 1.0 s after the sting: two 1.6 s swells of a purr (0.25 s in, 0.5 s out), levelled on the full band. Under the tail of the brass chord it led the street bed by 3 dB for only 0.10–0.35 s. Now:

- **Three takes** from the steadiest stretches of the purr (bsb-0436 at 2.4, 5.15 and 7.75 s), whose 100 ms frames in the phone band stay within 1.8–2.3 dB of their median. A round picks one by its seed and never repeats the last.
- **Each take 1.75 s**, its breath evened out (`catdsp.level_slow`), its rumble shelved 6 dB down below 200 Hz, back to level by 350 Hz (a phone speaker plays little of it). Each is levelled to −26.5 dB in the phone band, with 80 ms in and 0.4 s out.
- **At +1.1 s**, as the chord fades.

`tests/audio-loops.test.ts` checks every take in the decoded sprite: at least 1.1 s whose 100 ms frames stay within 5 dB of the take's median. Measured as the mix minus the round rendered without the purr layer, in 100 ms phone-band frames every 50 ms from 1.0 to 2.7 s after the sting:

| 100 ms frames, phone band | Before (265908a) | Now |
|---|---|---|
| `attract` (5 seeds): time 3 dB or more over the rest | 0.15–0.35 s | 1.05–1.15 s |
| `clean` (5) | 0.15–0.20 s | 1.05–1.15 s |
| `whiff` (5) | 0.15–0.35 s | 1.05–1.15 s |
| `bapko` (5): the elevated train passes under it | 0.10–0.30 s | 0.65–1.00 s (longest run 0.30–1.00 s) |

In `attract`, `clean` and `whiff` that time is one unbroken run, and the frames there lead by 6–10 dB. In all five `bapko` rounds the train's 6.4 s pass covers the purr. The train is world bus and keeps its schedule, so the purr breaks up there. Not checked by ear.

### Natural yowl contours (re-measured with a validated tracker; not adopted)

Cash's takes are held on their pitch, and the game draws each la's rise and each wu's fall over them (`ARTIC`). Could natural contours replace the drawn glides: a la cut from a rising stretch that keeps the yowl's opening leap, a wu from a falling one, both from the same yowl and with the voice's own roughness?

**The tracker.** `catdsp.track_pitch`: YIN's cumulative mean normalised difference, every dip under 0.5 a candidate period (parabolic interpolation), then the least-cost path through the candidates (each frame its dip's depth, 0.3 more for any dip but YIN's own pick, 0.08 per semitone of step), voiced where the dip is under 0.3 and the frame within 35 dB of the loudest, steps over 9 st between neighbouring frames unwrapped by whole octaves, a 5-frame median. On a synthetic set (sines at 260–1200 Hz; harmonic voices with 1/k partials, a strong second harmonic and a missing fundamental; glides of +24 st and −12 st over 0.5 s; a 7 Hz vibrato; clean, 20 dB and 10 dB SNR) the median error is 0.0–5.9 cents, the 95th percentile at most 12.4 c, with no octave errors. Over all 4935 voiced frames, throat jitter of up to 45 c included: median 1.9 c, 95th percentile 19.9 c, 0.28 % over 50 c (all under the fastest jitter). Noise and silence: no frame voiced. `catdsp.check_track_pitch()` re-runs the set without the jitter: 2415 voiced frames, median 0.5 c, 95th percentile 6.2 c, none over 50 c, white noise never voiced. Roughness is the RMS (cents) of the contour around a parabola in 200 ms windows, the median over the windows. It reads low on fast jitter, 0.7–0.8 of the true size for jitter under 20 Hz and 0.5–0.65 under 40 Hz, so the figures below are lower bounds, compared like with like.

**The survey.** 17 sources (bsb-0903, bsb-0817, the Commons "Tomcat calling" and "Tomcats conflict", the seven BigSoundBank meows, bsb-1885, five Commons meows): 74 voiced runs of 0.35 s or more, each with its contour drawn on a sheet. 14 rise at least 2 st to a peak within 0.35 s and fall at least 3 st after it. In Cash's register (230–470 Hz) they are one bsb-0903 yowl (0.1 s: +5.8 st in 90 ms, then −7.3 st over 1.3 s, HNR 18 dB) and runs from the distant or noisy recordings: bsb-0817 (HNR 11–15 dB, −31 to −45 dBFS) and the two tomcat recordings (HNR 9–10 dB, −43 to −49 dBFS).

The seven yowls the takes come from (bsb-0903), measured as recorded and as the bank plays them:

| bsb-0903, Cash's seven yowls | Roughness, median (range) | Net glide, median (range) |
|---|---|---|
| As recorded: first 0.3 s voiced | 25 c (5–85) | −6.6 st (−15.4 to +0.6) |
| As recorded: last 0.3 s voiced | 17 c (10–26) | −1.2 st (−2.8 to +0.1) |
| The la takes, first 0.3 s (rough takes the same) | 20 c (6–48) | ±0.1 st, held; the game draws −1.7 → +1.7 st |
| The wu takes, last 0.3 s | 5.4 c (2.5–12.3) | ±0.2 st, held; the game draws +1.0 → −3.8 st |

These numbers decided it:

- **A la that keeps the opening leap would fall.** Only one of the seven yowls rises as it opens (+5.8 st in 90 ms). The other six open at their highest and fall 1–15 st over their first 0.3 s, the opposite of a la's opening.
- **A wu cut from a falling end would hardly close.** The tails fall 1.2 st (at most 2.8) over their last 0.3 s, a quarter of the 4.8 st the game draws over a 110–250 ms beat.
- **The wu's low roughness is this cat's own.** Held on their pitch with 80, 150, 250 or 400 ms of smoothing, the wu takes measure 5.0–6.4 c: the hold does not take the roughness out. The tails' 17 c is the quiet end after the voice, which the wu leaves out (it ends 40 ms after the yowl falls 12 dB under full voice). In the part a beat plays, this voice measures 5–6 c, not 15–35 c.
- **The other material is too noisy for the front of the mix.** Every other source with both shapes is 9–15 dB HNR against 18–28 dB for bsb-0903's close yowls, and 20–30 dB quieter: its noise floor would sit about 10 dB under the chew.

So the held takes and the drawn glides stay. Takes from more than one source, and rough takes cut from different material rather than processed copies, remain open: no recording here has yowls of that shape and quality.

## The voice bank (recorded cats)

`public/assets/audio/cats.mp3` is one MP3 sprite: mono, 44.1 kHz, 80 kbps, 67.8 s, 678,400 bytes. It holds 107 clips in 21 groups. `src/audio/samples/bank.ts` is its generated manifest: each clip's start, length, level and pitch, and the groups. Both are built by `assets-src/audio/build.py` from the 24 recordings listed in `assets-src/audio/SOURCES.md` (all CC0 or public domain).

- **Loading** (`src/audio/samples.ts`).
  - `prewarm()` starts the fetch on the title screen, at the end of the boot task, with `priority: 'low'`. `unlock()` starts it too if it has not started.
  - It is decoded once, on a 1-sample OfflineAudioContext at 48 kHz.
  - The resulting AudioBuffer belongs to no context, so the live context and every offline render (the lab, `renderScript`, capture mode's `renderAudio`) play the same buffer. Offline renders wait up to 10 s for it.
  - `info().audio.samples` reports the state, bytes and timings.
- **Codec delay.** The sprite opens with a sync pulse at 0.05 s (1.6 ms of 2.4 kHz). The decoder's delay is measured by cross-correlation with sub-sample refinement, and every clip offset is corrected by it. Measured in Edge: −0.0002 ms, score 0.9997. A score under 0.5 assumes no delay.
- **Fallback.** Every creature synth asks the bank first. While it is loading, switched off or failed, the synthesized voice plays. The test suite checks that every cue still sounds with no bank.
- **Variety.** A cue never repeats the take it played last on that context. Picks come from the cue's seeded RNG, so a replay chooses the same takes.
- **Memory.** About 13.0 MB decoded (67.8 s of 32-bit mono at 48 kHz).

Load timing, measured on the production build in headless Edge (390x844), with the sprite at 657,241 bytes (it is 3 % larger now):

| Condition | First frame | Bank fetch starts | Fetch | Decode | Voices ready |
|---|---|---|---|---|---|
| Desktop CPU, local | 108 ms | 1.59 s | 65 ms | 72 ms | 1.73 s |
| 4x CPU throttle, local (3 runs) | 128 ms | 3.1–4.5 s | 0.55–0.93 s | 72–118 ms | 3.7–5.4 s |
| 1.6 Mbps, 150 ms latency (1x / 4x CPU) | 478 / 563 ms | 61.4 / 62.8 s | 3.4 / 3.5 s | 68 / 110 ms | 64.9 / 66.4 s |

At 4x CPU, the long tasks of the boot match run for run with the bank fetch blocked (two A/B pairs), and the title tap is handled in 257–282 ms against 251–258 ms blocked. Nothing here blocks the first frame or the title tap.

On a slow network the set and the cats take about a minute to arrive, and the voices follow 3.5 s later. A round started inside those seconds chews with the synthesized voices until the bank is ready.

## Layers and the combat names

`src/audio/layers.ts` maps a called name to what it plays.

- **Layers** are recorded cat sounds that ride on a cue (`LAYERS`). They start with it, plus `dt`. They play only if the cue itself played: a cue dropped by its cooldown drops its layers too, and muted one-shots play nothing. Each layer goes through its own registry entry (cooldown, voice limit, bus). A layer may wait its turn (`after`: it starts as the listed cues' voices sounding at its time end, at most `maxMs` late) and carry a duck that dips only its targets while it sounds (`duck`). Their levels are `audio.layerDb` in `src/tuning.ts`.
- **Aliases** cover names the combat track may call that have no registry entry (`ALIASES`). An alias is used only while the name is missing from `CUES`. If a real entry is added later, it takes over and keeps its layers.
- **Unknown names** play nothing and warn once. They never throw.

| Name | Plays | Layers |
|---|---|---|
| `struck` | `struck` | Cash's spit at 0 ms |
| `swipeWhoosh` | `swipeWhoosh` | Cash's spit at 0 ms, −3 dB |
| `finisherSlap` | `finisherSlap` | Mango's spit at +30 ms, −2 dB |
| `winSting` | `winSting` | Mango's purr at +1100 ms |
| `carAlarm` | `carAlarm` | Mango startles at +70 ms, Cash at +140 ms |
| `growlHold` | its own entry (the windup's rise and ping); alias without one: `growl` (held) | none |
| `bapSwing` | its own entry (`duckSwish`); alias: `swipeWhoosh` from the left | none |
| `bapHit` | its own entry (`pawSlap`); alias: `slap` `{ n: 1 }` | Mango's spit at +45 ms |
| `bapBlocked` | its own entry (`struck`, a thud); alias: `slap` at −6 dB | Mango's frustrated growl at +60 ms, +4 dB |
| `cheapShot` | its own entry (`slap`); alias: `struck` | Cash's hiss at 0 ms |
| `guardUp` | its own entry (`duckSwish`, soft); alias: nothing but its layer | Cash's grumble, +6 dB: at 0 ms, or as Mango's hurt ends (at most +500 ms); Mango's growl and grumble and the crowd dip 6 dB while it speaks |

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
ui    ─┼─ master (0.9) ─ DynamicsCompressor (−8 dB, knee 4, 10:1, 2 ms / 150 ms) ─ trim −3.57 dB ─┬─ soft clip (ceiling 0.87) ─ mute ─ out
music ─┤                                                                                         │
world ─ duck ─┘                                                                                  │
punch ─ master (0.9) ────────────────────────────────────────────────────────────────────────────┘
```

Bus trims: voice 0, sfx 0, world 0, ui −2, music −1, punch 0 dB. The punch bus carries only the BIG SLAP (`finisherSlap`). It bypasses the limiter so that the one hit that has to be the biggest is not flattened to the level of the counter slaps. The soft clip still catches its peaks (see "Contacts and voices").

The compressor's automatic makeup gain was measured with a 997 Hz sine in an Edge OfflineAudioContext: +3.57 dB. The trim cancels it, so signals below −8 dBFS pass at exactly unity (verified at −40 to −8 dBFS). The steady-state ceiling is about −5.8 dBFS, and the soft clip catches transient overshoot.

## Event mapping

| GameEvent | Audio call |
|---|---|
| `roundStart` | `startAmbience()` (idempotent) |
| `chewStart` | V2: `phrasePlan(e.t, e.durationMs, seed, takes, { tauntAt, avoid })` → `play('mangoTaunt', m.t, { durMs })` if planned, then `play('cashPhrase', p.t, { take, durMs, fadeMs })` per phrase (90 ms ahead); the same plan drives the jaw (`ChewPlan.voice`). `chewResume` likewise, without Mango. `?chew=A`: the V1 beats (`chewPattern` → `lawu`, `lawuMango`). A phrase whose play was dropped is offered again every 100 ms and joined mid-take (`PhraseQueue`, `fromMs`) |
| `growlStart` / `growlStop` | `h = play('growl', t)` / `stop(h, t)` |
| `charged` | `play('charged', t)` |
| `tellStart` | `tell(t, 480–560, 10–12)`. Stop the phrase (or lawu) handles, play nothing. |
| `preSwipe` | Nothing (deliberate: the lesson is "listen for the silence") |
| `dodge` | `play('duckSwish', t)`; Cash's whiffed strike → `play('swipeWhoosh', t + 40…60)` |
| `struck` | `play('struck', t)` (Cash's spit layer +45), `collarTick` +80…120, `mangoHurt` +100…150 |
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
- V2: Cash's phrases (`phrases.mp3`) load with the bank, from `prewarm()` and `unlock()`. A cat cue whose sprite is not decoded plays nothing (`CueDef.needs`); the synthesized voices play only with `setSynthFallback(true)` (the lab).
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
  - Cash's yowl is the loudest, most recognizable sound, and Mango's grumble before it is heard.
  - (`?chew=A`, V1:) la and wu are distinguishable, and the smacks are audible.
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
- [ ] **Replay:** the same seed sounds identical: the same syllables, recorded takes, smack variants and pitch offsets. In V2 the instant replay plays Cash's phrases slowed to its 0.75. Check by ear that the mouth stays on the slowed yowl, and that a replay starting mid-yowl joins it without a click.
- [ ] **V2 blind A/B/C** (`/lab/audition.html` after `node tools/abc-audition.mjs`, headphones then a phone speaker): pick the most natural Cash for the voice alone and for the whole round before revealing. Does B (one whole yowl per breath) beat A (V1) for "a cat that wants to fight"? Does C (two yowls) read better in long chews? Does the jaw read as the yowl at quarter speed (`?chew=B`, the anim lab)?
- [ ] **Real cats against the synth** (lab, the **real cats** switch, headphones then a phone speaker):
  - Cash's chew reads as one cat yowling la-wu-la-wu: the la rising, the wu falling and closing on the smack. Each beat sounds like a yowl, not a clip cut short.
  - The hot syllables near the tell sound rougher, not distorted.
  - Mango's growl answers the press at once, and the loop under a long hold does not audibly repeat.
  - The hurt, the squall at the KO, the chirps, the hiss on the cheap shot and the spits read as the cats in the scene.
  - The victory purr is heard after the fanfare.
- [ ] **Slow network:** with the sprites still loading, the first chew is silent (the jaw still moves) and the recorded voices come in on later cues without a glitch; no synthesized creature. With `cats.mp3` or `phrases.mp3` blocked, the street and every contact still sound (`e2e/audio.spec.ts`).
- [ ] **Safari and Firefox:** the MP3 decodes (`info().audio.samples.state` is `ready`) and the measured codec delay stays under a millisecond. Not tested yet: only Edge was measured.
