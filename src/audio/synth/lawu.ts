// LAWULAWU — Cash's yowl-chew, the signature sound of the game, plus Mango's rounder taunt.
//
// One call = one syllable. With the sample bank decoded (../samples.ts) the syllable is a real yowl
// (synth/sampled.ts: the la is a yowl's rising onset, the wu its falling end, pitched per cat); this
// file adds the gum smack and is the synthesized fallback while the bank loads or if it cannot.
// The synthesized voice: "la" opens from a lateral onset (F1 low, F2 mid, quiet) into a wide /a/
// with a rising pitch; "wu" starts lip-rounded (F1/F2 low, lowpassed) and opens a little into /u/
// while the pitch falls, like the tail of a meow. As the jaw closes, a wet gum smack lands: a light
// tongue "tk" after "la", a fuller lip "pop" after "wu". Intensity raises level, pitch, brightness,
// AM growl, subharmonic croak and drive, so a chew that escalates sounds angrier syllable by syllable.
// `cut` is the tell: the syllable holds its vowel and is chopped (5 ms) with no smack — silence.
import { clamp, dbToGain, rand, st, type Pts } from '../dsp.ts'
import { SMACK_VARIANTS, smackBuffer, type SmackKind } from './procedural.ts'
import { sampledSyllable } from './sampled.ts'
import type { CommonParams, Synth, SynthCtx } from './types.ts'
import { semisToHz, voice, type VoiceSpec } from './voice.ts'

export type Syllable = 'la' | 'wu'

export interface LawuParams extends CommonParams {
  syllable?: Syllable
  /** 0..1, escalates through the chew. */
  intensity?: number
  /** Semitones relative to the voice's base pitch. */
  pitch?: number
  /** Voiced length (ms). Default ~165–205 ms depending on syllable and intensity. */
  durMs?: number
  /** Trailing gum smack at the end of the syllable (default true for Cash, false for Mango). */
  smack?: boolean
  /** Cut by the tell: hold the vowel, chop it at `durMs`, no smack. */
  cut?: boolean
  pan?: number
}

export interface SmackParams extends CommonParams {
  intensity?: number
  kind?: SmackKind
  pan?: number
}

type K = Array<[number, number]>

interface Contours {
  f0: K
  F1: K
  F2: K
  F3: K
  amp: K
  tilt: K
  lip: K | null
  breath: K
  rough: K
  fgain: readonly [number, number, number]
  /** Per-syllable formant Q override. */
  q?: readonly [number, number, number]
}

/** Keyframe builder: closing frames are dropped when the syllable is cut by the tell. */
function frames(close: boolean, open: K, closing: K): K {
  return close ? open.concat(closing) : open
}

// "la": a lateral onset with a palatal glide ("lya", F2 falling from ~2 kHz — the "nyaa" of a meow),
// opening into a wide /a/ while the pitch arcs up, then F1/F2 sink as the jaw closes on the gum.
function cashLa(L: number, i: number, close: boolean, fv1: number, fv2: number): Contours {
  const A1 = 1000 * (1 + 0.12 * i) * fv1
  const A2 = 1520 * (1 + 0.07 * i) * fv2
  const A3 = 3080 * (1 + 0.04 * i)
  const i2 = i * i
  return {
    f0: frames(close, [[0, -3.2], [0.2 * L, -0.4], [0.55 * L, 1.4], [0.82 * L, 0.8]], [[L, -0.8]]),
    F1: frames(close, [[0, 420], [0.22 * L, A1], [0.65 * L, A1 * 0.96]], [[L, 600]]),
    F2: frames(close, [[0, 2050], [0.3 * L, A2], [0.7 * L, A2 * 0.94]], [[L, 1250]]),
    F3: frames(close, [[0, 3300], [0.25 * L, A3]], [[L, 3000]]),
    amp: frames(close, [[0, 0], [0.012, 0.3], [0.22 * L, 0.85], [0.5 * L, 1], [0.8 * L, 0.88]], [[L - 0.016, 0.7], [L, 0]]),
    tilt: frames(close, [[0, 1900], [0.22 * L, 4800 + 2800 * i], [0.75 * L, 4400 + 2400 * i]], [[L, 2200]]),
    lip: null,
    breath: frames(close, [[0, 0.35], [0.2 * L, 0.12 + 0.14 * i]], [[L, 0.25]]),
    rough: frames(close, [[0, 0.18 + 0.55 * i2], [0.3 * L, 0.06 + 0.32 * i2]], [[L, 0.12 + 0.45 * i2]]),
    fgain: [1, -dbToGain(-3), dbToGain(-11 + 5 * i)],
  }
}

// "wu": lips rounded at the onset (F1/F2 low, lowpassed), opening slightly to a rounded /u~o/ and
// closing again while the pitch falls — the "-ow" tail of a meow.
function cashWu(L: number, i: number, close: boolean, fv1: number, fv2: number): Contours {
  const U1 = 560 * (1 + 0.12 * i) * fv1
  const U2 = 1150 * (1 + 0.05 * i) * fv2
  const i2 = i * i
  return {
    f0: frames(close, [[0, 0.8], [0.2 * L, 1.6], [0.55 * L, -1.2]], [[L, -5.0]]),
    F1: frames(close, [[0, 360], [0.35 * L, U1], [0.7 * L, U1 * 0.86]], [[L, 400]]),
    F2: frames(close, [[0, 820], [0.35 * L, U2], [0.7 * L, U2 * 0.9]], [[L, 860]]),
    F3: frames(close, [[0, 2650], [0.4 * L, 2950]], [[L, 2750]]),
    amp: frames(close, [[0, 0], [0.014, 0.25], [0.32 * L, 0.95], [0.72 * L, 0.8]], [[L - 0.02, 0.55], [L, 0]]),
    tilt: frames(close, [[0, 1400], [0.35 * L, 3600 + 2200 * i]], [[L, 1600]]),
    lip: frames(close, [[0, 1300], [0.35 * L, 3200 + 2200 * i], [0.7 * L, 2600 + 1600 * i]], [[L, 1400]]),
    breath: frames(close, [[0, 0.3], [0.3 * L, 0.08 + 0.1 * i]], [[L, 0.3]]),
    rough: frames(close, [[0, 0.12 + 0.4 * i2], [0.3 * L, 0.06 + 0.3 * i2]], [[L, 0.15 + 0.5 * i2]]),
    // F1 sits on the fundamental for /u/; a wide, strong F2 on the 2nd harmonic keeps it audible on phones.
    fgain: [0.6, -dbToGain(-2), dbToGain(-12 + 5 * i)],
    q: [4, 4.5, 7],
  }
}

function mangoLa(L: number, i: number, close: boolean, fv1: number, fv2: number): Contours {
  return {
    f0: frames(close, [[0, -1.5], [0.25 * L, 0.5], [0.6 * L, 0.6]], [[L, -2]]),
    F1: frames(close, [[0, 400], [0.25 * L, 760 * (1 + 0.1 * i) * fv1]], [[L, 520]]),
    F2: frames(close, [[0, 880], [0.28 * L, 1180 * fv2]], [[L, 1000]]),
    F3: frames(close, [[0, 2600], [0.3 * L, 2750]], [[L, 2600]]),
    amp: frames(close, [[0, 0], [0.016, 0.3], [0.25 * L, 1], [0.7 * L, 0.85]], [[L - 0.025, 0.6], [L, 0]]),
    tilt: frames(close, [[0, 1400], [0.25 * L, 3200 + 1500 * i]], [[L, 1600]]),
    lip: frames(close, [[0, 1600], [0.3 * L, 3200]], [[L, 1500]]),
    breath: frames(close, [[0, 0.3], [0.25 * L, 0.12]], [[L, 0.25]]),
    rough: frames(close, [[0, 0.25 + 0.3 * i], [0.3 * L, 0.08]], [[L, 0.18]]),
    fgain: [1, -0.5, 0.18],
  }
}

function mangoWu(L: number, i: number, close: boolean, fv1: number, fv2: number): Contours {
  return {
    f0: frames(close, [[0, 0.3], [0.25 * L, 0.8], [0.6 * L, -1.5]], [[L, -5]]),
    F1: frames(close, [[0, 340], [0.35 * L, 450 * fv1]], [[L, 360]]),
    F2: frames(close, [[0, 680], [0.35 * L, 840 * fv2]], [[L, 720]]),
    F3: frames(close, [[0, 2400], [0.4 * L, 2600]], [[L, 2500]]),
    amp: frames(close, [[0, 0], [0.018, 0.22], [0.35 * L, 0.95], [0.75 * L, 0.7]], [[L - 0.03, 0.45], [L, 0]]),
    tilt: frames(close, [[0, 1000], [0.35 * L, 2400 + 1200 * i]], [[L, 1100]]),
    lip: frames(close, [[0, 900], [0.35 * L, 1900]], [[L, 1000]]),
    breath: frames(close, [[0, 0.3], [0.3 * L, 0.1]], [[L, 0.28]]),
    rough: frames(close, [[0, 0.2 + 0.3 * i], [0.3 * L, 0.06]], [[L, 0.2]]),
    fgain: [1, -0.35, 0.08],
  }
}

/** Play one gum smack at `at`. Returns its end time. */
export function playSmack(s: SynthCtx, at: number, kind: SmackKind, gain: number, pan: number): number {
  const buf = smackBuffer(s.ctx, kind, Math.floor(s.rng() * SMACK_VARIANTS))
  const rate = st(s.semis * 0.5) * rand(s.rng, 0.94, 1.08)
  s.note?.({ smack: true })
  const src = s.g.buffer(buf, at, rate)
  const gn = s.g.gain(gain)
  src.connect(gn)
  if (pan) {
    const p = s.g.pan(pan)
    gn.connect(p.node)
    p.node.connect(s.out)
  } else gn.connect(s.out)
  return at + buf.duration / rate
}

interface Who {
  /** Whose recorded voice (synth/sampled.ts LAWU_VOICES). */
  name: 'cash' | 'mango'
  base: number
  pitchPerIntensity: number
  natural: (syl: Syllable, i: number) => number
  shape: (syl: Syllable, L: number, i: number, close: boolean, fv1: number, fv2: number) => Contours
  q: readonly [number, number, number]
  /** Output level; open "la" is boosted because its F1 sits on a weaker harmonic than the rounded "wu". */
  level: (syl: Syllable, i: number) => number
  vibHz: number
  vibCents: (i: number) => number
  jitter: (i: number) => number
  sub: (i: number) => number
  drive: (i: number) => number
  roughHz: (i: number) => number
  nasal: { f: number; q: number; db: number }
  pan: number
  smack: boolean
}

const CASH: Who = {
  name: 'cash',
  base: 468,
  pitchPerIntensity: 2.6,
  natural: (syl, i) => (syl === 'la' ? 0.175 : 0.165) + 0.03 * i,
  shape: (syl, L, i, close, a, b) => (syl === 'la' ? cashLa(L, i, close, a, b) : cashWu(L, i, close, a, b)),
  q: [5, 7, 9],
  level: (syl, i) => (0.4 + 0.32 * i) * (syl === 'la' ? 1.6 : 1),
  vibHz: 6.1,
  vibCents: (i) => 16 + 24 * i,
  jitter: (i) => 8 + 16 * i,
  sub: (i) => 0.2 * Math.pow(i, 1.8),
  drive: (i) => 1 + 0.8 * i * i,
  roughHz: (i) => 34 + 10 * i,
  nasal: { f: 2150, q: 2.2, db: -8 },
  pan: 0.22,
  smack: true,
}

const MANGO: Who = {
  name: 'mango',
  base: 335,
  pitchPerIntensity: 1.5,
  natural: (syl, i) => (syl === 'la' ? 0.19 : 0.2) + 0.03 * i,
  shape: (syl, L, i, close, a, b) => (syl === 'la' ? mangoLa(L, i, close, a, b) : mangoWu(L, i, close, a, b)),
  q: [4, 6, 8],
  level: (syl, i) => (0.42 + 0.26 * i) * (syl === 'la' ? 1.4 : 1),
  vibHz: 5.2,
  vibCents: () => 22,
  jitter: () => 9,
  sub: (i) => 0.2 * i * i,
  drive: (i) => 1 + 0.5 * i * i,
  roughHz: () => 31,
  nasal: { f: 1900, q: 2, db: -6 },
  pan: -0.22,
  smack: false,
}

function syllable(who: Who, s: SynthCtx, p: Readonly<LawuParams>): ReturnType<Synth<LawuParams>> {
  const i = clamp(p.intensity ?? 0.6, 0, 1)
  const syl: Syllable = p.syllable ?? 'la'
  const natural = who.natural(syl, i)
  const d = clamp((p.durMs ?? natural * 1000) / 1000, 0.06, 0.45)
  const cut = p.cut ?? false
  const smackOf = (at: number, end: number, pan: number): number => {
    if (cut || !(p.smack ?? who.smack)) return end
    const kind: SmackKind = syl === 'la' ? 'tk' : 'pop'
    const gain = (0.22 + 0.4 * i) * (kind === 'pop' ? 1 : 0.72)
    return Math.max(end, playSmack(s, at - 0.002, kind, gain, pan))
  }
  const rec = sampledSyllable(who.name, s, p, natural)
  if (rec) return { end: smackOf(rec.close, rec.end, p.pan ?? who.pan), cut: 0.008 }
  // Cut syllables keep their natural opening and hold the vowel until the chop.
  const L = cut ? Math.min(d, natural) : d
  const fv1 = 1 + (s.rng() * 2 - 1) * 0.04
  const fv2 = 1 + (s.rng() * 2 - 1) * 0.04
  const c = who.shape(syl, L, i, !cut, fv1, fv2)
  const base = who.base * st((p.pitch ?? 0) + s.semis + who.pitchPerIntensity * i)
  let amp: Pts = c.amp
  if (cut) {
    const hold = c.amp[c.amp.length - 1]?.[1] ?? 0.8
    amp = c.amp.concat([[Math.max(L, d - 0.008), hold], [d, 0]])
  }
  const pan = p.pan ?? who.pan
  const spec: VoiceSpec = {
    dur: d,
    f0: semisToHz(c.f0, base),
    formants: [c.F1, c.F2, c.F3],
    fgain: c.fgain,
    q: c.q ?? who.q,
    amp,
    level: who.level(syl, i),
    tilt: c.tilt,
    ...(c.lip ? { lip: c.lip } : {}),
    breath: c.breath,
    breathHz: 2800,
    rough: c.rough,
    roughHz: who.roughHz(i) + (s.rng() * 2 - 1) * 3,
    sub: who.sub(i),
    drive: who.drive(i),
    vibHz: who.vibHz + (s.rng() * 2 - 1) * 0.4,
    vibCents: who.vibCents(i),
    jitterCents: who.jitter(i),
    direct: 0.1,
    nasal: who.nasal,
    pan,
  }
  return { end: smackOf(s.t + d, voice(s.g, s.out, s.t, spec, s.rng), pan), cut: 0.008 }
}

/** Cash's la-wu syllable (one call per syllable; see pattern.ts for the chew rhythm). */
export const lawu: Synth<LawuParams> = (s, p) => syllable(CASH, s, p)

/** Mango's lower, rounder taunt syllable for idle head-roll beats. */
export const lawuMango: Synth<LawuParams> = (s, p) => syllable(MANGO, s, p)

/** A standalone gum smack (jaw closing on the gum). */
export const smack: Synth<SmackParams> = (s, p) => {
  const i = clamp(p.intensity ?? 0.6, 0, 1)
  const kind = p.kind ?? 'pop'
  const end = playSmack(s, s.t, kind, (0.22 + 0.4 * i) * (kind === 'pop' ? 1 : 0.72), p.pan ?? CASH.pan)
  return { end }
}
