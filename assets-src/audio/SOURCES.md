# Cat voice sources

Every cat voice in the game is cut from the 24 real recordings below. All of them are public domain: 22 are CC0 1.0 dedications and 2 were released into the public domain by their author. Nothing is CC BY, NC, ND or SA. The game's other sounds (slaps, smacks, the chain, the street, the train, the stings) are still synthesized in `src/audio/` and use no recordings.

How the recordings become the game's voice bank:

1. `python -E -P assets-src/audio/fetch.py` downloads each file in `sources.json` into its own folder under `captures/audio-src/`. That folder is git-ignored, and nothing in it is ever run. The script checks each file against the size and SHA-256 recorded in `sources.json`. With `--check` it only verifies what is already there.
2. `python -E -P assets-src/audio/phrases.py` (V2) writes Cash's chew phrases: `public/assets/audio/phrases.mp3` (seven whole yowls of bsb-0903 at native speed, mono, 44.1 kHz, 80 kbps, about 92 KiB), its manifest `src/audio/samples/phrases.ts` and `assets-src/audio/phrases.json`, the jaw annotation of each take (mouth opening and lip rounding every 10 ms, the widest openings and the closures). Add `--preview` for WAVs in `captures/audio/phrases/`; `phrases_sheet.py` draws their spectrograms, levels and jaw curves on one sheet.
3. `python -E -P assets-src/audio/build.py` cuts, cleans, pitches and levels the clips (numpy and ffmpeg, recipe in `build.py`, DSP in `catdsp.py`). It writes one MP3 sprite, `public/assets/audio/cats.mp3` (mono, 44.1 kHz, 80 kbps, about 642 KiB, 106 clips), and its manifest, `src/audio/samples/bank.ts`. Then it decodes the sprite it wrote and records the phone-band level of the held voices, as decoded, in `assets-src/audio/levels.json` with the sprite's SHA-256 (`tests/audio-loops.test.ts` reads it). Add `--preview` to also write every clip as WAV to `captures/audio/bank/`.

All 24 were retrieved on 2026-12-22, and each licence was read on the sound's own page (BigSoundBank) or in its file page's wikitext (Wikimedia Commons) the same day. Copies of those pages are kept next to each download.

The 24 downloads of 2026-12-22 sent the User-Agent `cat-beef-tools/1.0`. Since then `fetch.py` sends the generic `sound-fetch/1.0`, which names no project, and the sound's public page as Referer, nothing else. BigSoundBank's download button leads to an anti-bot page, which was not worked around. The files are the public OGG previews each sound page links (`/UPLOAD/ogg/NNNN.ogg`).

## Edits applied to every clip

These steps are common to every clip:

- Decoded to mono at 44.1 kHz.
- Cleaned by `catdsp.clean`: a high-pass at 35–300 Hz depending on the voice, a low-pass, and a soft spectral gate. The gate leaves the voice's breath and hiss alone. Its noise profile is the clip's own quietest frames, or room tone from the same recording for bsb-0903, bsb-0658 and bsb-0817.
- Faded in and out by a few milliseconds.
- Levelled so the loudest 100 ms sits at −16 dBFS RMS (purrs −18, spits −14), with peaks under −1 dBFS. The la and wu syllables are levelled on the part a chew beat plays: a la's first 0.3 s, a wu's last 0.3 s.
- Encoded together into the sprite.

**Pitch:** pitch changes are varispeed, so pitch and formants move together, and a lower cat also sounds bigger.

**Time:** time changes use WSOLA, which keeps the pitch.

**Loops:** loop bodies are crossfaded into seamless loops. A loop is cut only from audio that is voiced the whole way: the build stops if any stretch over 50 ms of a loop, measured round its wrap in 20 ms frames of the phone band (a 350 Hz high-pass), falls more than 15 dB under the loop's median. It checks again on the decoded sprite.

**Sprite guards:** in the sprite each loop sits between copies of its own tail and head, so the codec's edges fall outside it.

## BigSoundBank (LaSonothèque) — Joseph SARDIN, CC0 1.0

Licence: [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). Each sound page states "License: CC0 (public domain): Free and royalty-free" and "Author: Joseph SARDIN". The site terms are at <https://bigsoundbank.com/licenses.html>. The file is `https://bigsoundbank.com/UPLOAD/ogg/NNNN.ogg` with the sound's number.

| Source | Title (page) | Edits | Used for (cues) |
|---|---|---|---|
| bsb-0903 | [Meow](https://bigsoundbank.com/meow-s0903.html) | **V2 (`phrases.mp3`):** the same seven yowls whole, one breath each, at their native speed and pitch (310–412 Hz): cut at the onset and the fall, cleaned as below, faded in 6 ms and out 30 ms, levelled to −21 dB phone (loudest 400 ms). No pitch change, time change or roughening. **V1 (`cats.mp3`, the A version):** cut into an opening (la) and a closing (wu). Each is pitched to 330 Hz (−3.9 to +1.2 st) and held on its pitch: the slow contour is removed by time-varying varispeed, keeping the wobble. Each la opens where the pitch settles after the yowl's leap. Rough "hot" takes add the throat pulsing of bsb-0658, a soft clip and some of its grit. | Cash's chew (`cashPhrase`, the default); the V1 LAWULAWU chain (`lawu`, `?chew=A`) |
| bsb-0817 | [Two Cats Fighting](https://bigsoundbank.com/two-cats-fighting-s0817.html) | Four 0.6 s stretches of the night fight's yowl breaking into the scream. | Cash's squall: `cashReact` `mrrow` (the finisher reaction and the KO launch) |
| bsb-0658 | [Cat complaining](https://bigsoundbank.com/cat-complaining-s0658.html) | Four growls with a hard start (10.95, 44.85, 41.7 and 48.7 s), each cut 20 ms before it reaches full voice. A soft first 100 ms is lifted to the growl's body as a phone speaker hears it (at most +12 dB, gone by 200 ms). Each is levelled so its body (0.20–0.36 s) sits at −21 dB RMS in the phone band, its 70–350 Hz shelved to 6.5 dB under that. Five stretches where the long growls never stop (0.30–1.80, 5.50–7.30, 10.97–12.50, 20.48–21.97 and 35.25–36.90 s) become seamless loops of 1.23–1.54 s. Each loop is cut where its tail's spectrum best matches its head, crossfaded over 0.2 s, evened out over 150 ms windows (80%, at most ±9 dB) and levelled to the same −21 dB in the phone band, its 70–350 Hz shelved as the onsets'. The peaks of every growl take, as the game's filters play them, are trimmed to 14.2 dB (a loop) or 15.6 dB (an onset) over the phone band (`catdsp.trim_peaks`: 3 ms in, 40 ms out). Four short frustrated growls (0.55 s). Its pulse envelope and grit also roughen Cash's hot yowls and Mango's hurt. | Mango's held growl (`growl`, `growlHold`); `catGrumble` for Mango (`bapBlocked`); texture in `lawu` and `mangoHurt` |
| bsb-0436 | [Cat Purr](https://bigsoundbank.com/cat-purr-s0436.html) | A 3.55 s seamless loop (5.30–9.15 s, crossfaded over 0.3 s), and three 1.75 s purrs (2.4, 5.15 and 7.75 s; 80 ms in, 0.4 s out), each with its rumble shelved 6 dB down, its breath evened out over 100 ms windows (92%, at most ±12 dB) and levelled to −26.5 dB RMS in the phone band. | The sleeper's purr (`sleeperSnore`); the victory purr (`catPurr`, layered on `winSting`) |
| bsb-1881 | [Cat roar #1](https://bigsoundbank.com/cat-roar-1-s1881.html) | A hiss, by ear and by spectrum ("roar" on the site). Its swell is trimmed so it hits at once (12 ms attack, 0.12 s release). A 0.2 s spit is cut from its middle with a 2 ms attack and a fast decay, plus a lip "puh". | `catHiss` (`cheapShot`); `catSpit` (`struck`, `swipeWhoosh`, `finisherSlap`, `bapHit`); the growl press's rasp |
| bsb-1882 | [Cat roar #2](https://bigsoundbank.com/cat-roar-2-s1882.html) | As bsb-1881. | As bsb-1881 |
| bsb-1883 | [Cat roar #3](https://bigsoundbank.com/cat-roar-3-s1883.html) | As bsb-1881. | As bsb-1881 |
| bsb-1886 | [Growling cat #2](https://bigsoundbank.com/growling-cat-2-s1886.html) | A 0.6 s growl-moan, −2 st, 25 ms in, 0.2 s out. | `catGrumble` for Cash (`guardUp`) |
| bsb-1887 | [Growling cat #3](https://bigsoundbank.com/growling-cat-3-s1887.html) | Three 0.6 s growl-moans, as bsb-1886. | `catGrumble` for Cash (`guardUp`) |
| bsb-1889 | [Meow cat #1](https://bigsoundbank.com/meow-cat-1-s1889.html) | One short call (0.37 s). | A spectator (`spectatorOoh`) |
| bsb-1890 | [Meow Cat #2](https://bigsoundbank.com/meow-cat-2-s1890.html) | A meow pitched to 520 Hz (−4.7 st), held on its pitch and cut into la and wu. A trill at −5 st. | Mango's taunt (`lawuMango`); Cash's `mrr` (`cashReact`) |
| bsb-1891 | [Meow cat #3](https://bigsoundbank.com/meow-cat-3-s1891.html) | A meow at 520 Hz (−5.4 st), la and wu as bsb-1890. The whole meow is also squeezed to 0.42 s and roughened at the onset ("mrrRAW"). | `lawuMango`; Mango's hurt (`mangoHurt`) |
| bsb-1893 | [Meow cat #5](https://bigsoundbank.com/meow-cat-5-s1893.html) | As bsb-1891 (−5.1 st), plus a trill at −5 st. | `lawuMango`; `mangoHurt`; Cash's `mrr` |
| bsb-1894 | [Meow cat #6](https://bigsoundbank.com/meow-cat-6-s1894.html) | Four chirps at −5 st (Cash) and −2 st (Mango), and a short squeak at −4 st. | Cash's `mrrp` and `mek` (`cashReact`); `catStartle` (`carAlarm`) |
| bsb-1895 | [Meow cat #7](https://bigsoundbank.com/meow-cat-7-s1895.html) | One call, squeezed to 0.62 s. | A spectator (`spectatorOoh`) |
| bsb-1896 | [Meow cat #8](https://bigsoundbank.com/meow-cat-8-s1896.html) | A trill at −5 st. | Cash's `mrr` (`cashReact`) |
| bsb-1898 | [Meow Cat #10](https://bigsoundbank.com/meow-cat-10-s1898.html) | As bsb-1891 (−5.7 st), from its voiced start (0.69 s). | `lawuMango`; `mangoHurt` |
| bsb-1900 | [Meow cat #12](https://bigsoundbank.com/meow-cat-12-s1900.html) | As bsb-1891 (−6.7 st), from its voiced start (0.58 s). | `lawuMango`; `mangoHurt` |
| bsb-1901 | [Meow Cat #13](https://bigsoundbank.com/meow-cat-13-s1901.html) | Two meows as bsb-1891 (−4.9 and −5.5 st), a squeak at −3 st and a trill at −5 st. | `lawuMango`; `mangoHurt`; Cash's `mek` and `mrr` |
| bsb-1902 | [Meow cat #14](https://bigsoundbank.com/meow-cat-14-s1902.html) | A meow as bsb-1890 (−6.5 st), a squeak at −6 st, and four short calls (0.17–0.3 s). | `lawuMango`; Cash's `mek`; spectators (`spectatorOoh`) |

## Wikimedia Commons

| Source | File page | Author | Licence (as read on the page) | Edits | Used for (cues) |
|---|---|---|---|---|---|
| commons-zabuhailo-hiss | [Cat hissing - Zabuhailo.wav](https://commons.wikimedia.org/wiki/File:Cat_hissing_-_Zabuhailo.wav) | Zabuhailo (first published on [Freesound #146960](https://freesound.org/people/Zabuhailo/sounds/146960/)) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (`{{Cc-zero}}`) | A 0.2 s spit cut from 1.25–2.1 s, as bsb-1881's | `catSpit` |
| commons-siamese-meow | [Meow of a Siamese cat - freemaster2.wav](https://commons.wikimedia.org/wiki/File:Meow_of_a_Siamese_cat_-_freemaster2.wav) | freemaster2 (first published on [Freesound #66518](https://freesound.org/people/freemaster2/sounds/66518/)) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (`{{Cc-zero}}`) | One meow, squeezed to 0.62 s | A spectator (`spectatorOoh`) |
| commons-pleading-meow | [Meow of a pleading cat.oga](https://commons.wikimedia.org/wiki/File:Meow_of_a_pleading_cat.oga) | Heismark | Public domain, released by the author (`{{PD-self}}`) | One meow (0.25–1.65 s), squeezed to 0.62 s | A spectator (`spectatorOoh`) |
| commons-notrip | [NoTrip.ogg](https://commons.wikimedia.org/wiki/File:NoTrip.ogg) | Heismark | Public domain, released by the author (`{{PD-self}}`) | Two meows (0.4–1.45 s and 2.55–3.55 s), each squeezed to 0.62 s | Two spectators (`spectatorOoh`) |

The Commons files were downloaded from `upload.wikimedia.org`. Each one's URL, size and SHA-256 are in `sources.json`.
