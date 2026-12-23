# Chewing is the visual joke

The reported sound is “robots choking in water.” The goal is a recognizable street cat arguing with another cat. The mouth can look like gum chewing without literally sounding wet.

## Isolate before replacing

Read docs/CUES.md, src/audio/cues.ts, src/audio/synth/sampled.ts and assets-src/audio/SOURCES.md. The documented chain splits recorded yowls into pitched syllables, glides each half, and adds a synthesized wet smack. A synth voice can also play before decode. These are suspects, not a listening diagnosis.

1. Log voice source, decode state, take ID, pitch ratio, concurrent voices and smack count behind a dev flag. Test cold load, warm cache, airplane mode after load and failed MP3. Check actual decoded audio, not only HTTP status.
2. Render the same encounter three ways. A is current. B uses one uncut recorded cat vocal at native speed with wet layers muted. C uses two different natural phrases with a short breath gap. Match perceived loudness. Save both isolated voice and full mix offline. Never compare by making C louder.
3. Default to B until a listening test selects better. Use the cat's natural vowel movement. Animate the jaw from annotated peaks and mouth closures. One phrase per breath, never restart on each jaw tick. Let head tilt, delayed ear flick and sideways lip motion carry the chewing gag. Avoid watery transients, robotic pitch locking, gargles, overlapping duplicates and hard loops.
4. Use a lower, shorter grumble for Mango. Leave space for Cash. Keep the silent tell by choosing a phrase that ends before the strike, then a click-free short fade if needed. Duck the street subtly. A collar tick belongs after impact. Keep slap transients distinct from vocalizations.
5. Preload recorded takes and unlock on first input. If unavailable, keep the visual cue and quiet ambience. Avoid a synthetic creature taking over. Preserve mute, pause and replay parity.
6. Audition actual exports with a phone speaker and headphones if available. Ask “What animal is this?” without giving the answer. Report listening that didn't happen. Provide a one-click A/B/C audition page locally with a blind order and reveal button. No microphone needed.
