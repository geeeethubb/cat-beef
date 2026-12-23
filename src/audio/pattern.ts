// The la-wu chew rhythm. Pure and deterministic (no DOM, no WebAudio), so the director can drive the
// jaw animation and the audio from the same beats, and a replay of the same seed chews identically.
import { clamp, hash32, mulberry32 } from './dsp.ts'

export interface ChewBeat {
  /** Syllable onset (sim ms): the jaw starts opening. */
  t: number
  /** Voiced length (ms). The jaw snaps shut (gum smack) at `smackT` unless the beat is cut. */
  durMs: number
  syllable: 'la' | 'wu'
  /** 0..1, escalating through the chew. */
  intensity: number
  /** Semitones, rising with the escalation. */
  pitch: number
  /** Jaw-close / smack time (sim ms); NaN for the beat chopped by the tell. */
  smackT: number
  /** True for the last beat: it runs into the tell and is chopped at `t + durMs` (= tell start). */
  cut: boolean
}

export interface ChewOptions {
  /** Shortest beat, onset to onset (ms). */
  minBeatMs?: number
  /** Longest beat (ms). */
  maxBeatMs?: number
  /** Intensity of the first syllable; the last ones reach ~1. */
  startIntensity?: number
}

/**
 * Beats for one chew phase `[startMs, startMs + durationMs)`. Syllables alternate la/wu on irregular
 * 150–260 ms beats, escalate in intensity and pitch, and the final syllable is chopped exactly at the
 * tell so the silence starts on the tell timestamp.
 */
export function chewPattern(startMs: number, durationMs: number, seed = 1, o: ChewOptions = {}): ChewBeat[] {
  const rng = mulberry32(hash32('chew', seed))
  const minB = o.minBeatMs ?? 150
  const maxB = o.maxBeatMs ?? 260
  const i0 = o.startIntensity ?? 0.28
  const end = startMs + durationMs
  const beats: ChewBeat[] = []
  let t = startMs
  for (let k = 0; t < end - 1; k++) {
    const syllable = k % 2 === 0 ? 'la' : 'wu'
    // A mild lilt: "la" leans long, "wu" leans short ("LAA-wu, LAA-wu"), still irregular.
    const r = rng()
    const beat = minB + (maxB - minB) * (syllable === 'la' ? 0.25 + 0.75 * r : 0.65 * r)
    const prog = (t - startMs) / Math.max(1, durationMs)
    const intensity = clamp(i0 + (1 - i0) * Math.pow(prog, 0.8) + (rng() - 0.5) * 0.08, 0, 1)
    const pitch = 2 * prog + (rng() - 0.5) * 0.6
    const remain = end - t
    if (remain <= beat + 40) {
      const prev = beats[beats.length - 1]
      if (remain < 80 && prev) {
        // Too short to start a new syllable: let the previous one run into the tell instead.
        prev.durMs = end - prev.t
        prev.cut = true
        prev.smackT = NaN
        prev.intensity = Math.max(prev.intensity, 0.9)
      } else {
        beats.push({ t, durMs: remain, syllable, intensity: Math.max(intensity, 0.9), pitch, smackT: NaN, cut: true })
      }
      break
    }
    const gap = 16 + rng() * 22
    beats.push({ t, durMs: beat - gap, syllable, intensity, pitch, smackT: t + beat - gap, cut: false })
    t += beat
  }
  return beats
}

export interface TauntBeat {
  t: number
  durMs: number
  syllable: 'la' | 'wu'
  intensity: number
  pitch: number
}

/** Mango's idle head-roll taunt: three uneven beats ("wo-wa-wooo"), for `lawuMango`. */
export function mangoTaunt(startMs: number, seed = 1): TauntBeat[] {
  const rng = mulberry32(hash32('taunt', seed))
  const b1 = 150 + rng() * 50
  const b2 = 160 + rng() * 70
  return [
    { t: startMs, durMs: 140 + rng() * 30, syllable: 'wu', intensity: 0.45, pitch: 0 },
    { t: startMs + b1, durMs: 150 + rng() * 30, syllable: 'la', intensity: 0.55, pitch: 1 },
    { t: startMs + b1 + b2, durMs: 230 + rng() * 60, syllable: 'wu', intensity: 0.5, pitch: -0.5 },
  ]
}

// ── whole phrases (V2: the default chew voice) ───────────────────────────────

/** A recorded phrase as the planner needs it: its natural length (ms). */
export interface PhraseLength {
  readonly durMs: number
}

/** One of Cash's phrases in a chew: take `take` from sim ms `t`, for `durMs` (its whole length unless faded). */
export interface ChewPhrase {
  t: number
  take: number
  /** How long it plays (ms): the take's own length, or less when it is faded out before the tell. */
  durMs: number
  /** Fade at its end (ms): 0 when the take ends on its own; otherwise a click-free fade that ends at `t + durMs`. */
  fadeMs: number
}

/** Mango's short low grumble before Cash's phrase (his taunt), or none. */
export interface MangoGrumble {
  t: number
  durMs: number
}

export interface ChewVoicePlan {
  phrases: ChewPhrase[]
  mango: MangoGrumble | null
}

export interface PhrasePlanOptions {
  /** B: one whole phrase (default). C: two different phrases a breath apart. */
  mode?: 'B' | 'C'
  /** Mango grumbles first, from this sim ms (null: he does not). */
  tauntAt?: number | null
  /** Takes not to use (the ones Cash used in his last chew), if others fit. */
  avoid?: number | readonly number[]
}

/** The planner's timing (ms). */
export const PHRASE_TIMING = {
  /** Cash's first sound after the chew starts, at the earliest. */
  leadMs: 40,
  /** A phrase ends at least this long before the tell: a whole take on its own, a faded one at the end of its fade. */
  endMs: 10,
  /**
   * The most silence a phrase leaves before the tell. The silence is the tell's cue, so it must not open early (an
   * early duck is a flinch): a take that would leave more starts late (up to maxDelayMs) to end nearer the tell.
   * 190 ms, the worst case of the earlier planner, so preferring whole takes did not open the silence any earlier.
   */
  silenceMs: 190,
  /** Mango's grumble length and the space he leaves before Cash answers. */
  mangoMs: 320,
  answerMs: 70,
  /** Mango grumbles at his own time, or earlier (down to this far into the chew) if Cash's whole phrase needs the room. */
  tauntEarliestMs: 80,
  /** A whole take that would leave more than silenceMs starts at most this much late. */
  maxDelayMs: 300,
  /**
   * Only when no whole take fits (none of the seven, at any start up to maxDelayMs late): a longer take faded out
   * (click-free) to end endMs before the tell, losing at most this share of its length. Shorter room: no phrase
   * (the jaw keeps chewing the gum in silence).
   */
  maxCut: 0.15,
  /** Short re-chews (under ~720 ms) may fade a take further so Cash still yowls before the tell. */
  maxCutShort: 0.55,
  shortChewMs: 720,
  /** That fade (ms). */
  fadeMs: 90,
  /** The breath between two phrases (C, and a chew longer than one take can fill). */
  breathMs: [140, 260],
  /** A phrase that went by without a voice (a silent catch-up, a dropped play) is joined mid-take only if this much of it is left. */
  joinMinMs: 200,
} as const

/**
 * A phrase scheduled while nothing could sound (the director's silent catch-up: the instant replay's fast-forward,
 * the attract's run-up), or one whose play was dropped (muted, the context not running, a late frame, the recording
 * not decoded yet), seen again at sim time `now`: how far into its take (ms) to join it, so the yowl the jaw is in
 * the middle of is heard from there. 0: it has not begun (play it at its own time); null: too little of it is left
 * (PHRASE_TIMING.joinMinMs), or it is over.
 */
export function phraseJoin(p: ChewPhrase, now: number): number | null {
  const from = now - p.t
  if (from <= 0) return 0
  return p.durMs - from >= PHRASE_TIMING.joinMinMs ? from : null
}

type Take = { readonly i: number; readonly d: number }

/** How much more room than its own length one whole take can fill: up to silenceMs left over, starting up to maxDelayMs late. */
const REACH = PHRASE_TIMING.silenceMs - PHRASE_TIMING.endMs + PHRASE_TIMING.maxDelayMs

/** Whether a whole take of `d` ms fits `room` (ms from its earliest start to the latest a phrase may end). */
const wholeFits = (d: number, room: number): boolean => d <= room && room - d <= REACH
/** Whether a take of `d` ms, faded to end on `room`, loses at most `maxCut` of itself. */
const cutFits = (d: number, room: number, maxCut: number = PHRASE_TIMING.maxCut): boolean => d > room && d - room <= maxCut * d

/**
 * Cash's voice for one chew `[startMs, startMs + durationMs)`, the tell at its end: whole recorded phrases at native
 * speed, one per breath, the first from the start of the chew (after Mango's grumble when he taunts), so a bap that
 * cuts the chew early still cuts Cash off mid-yowl. Pure and deterministic (seeded), so the jaw (which follows each
 * phrase's annotations) and the sound share it and a replay chews alike.
 *
 * A phrase is a whole take whenever one fits: one that ends on its own at most PHRASE_TIMING.silenceMs before the
 * tell, or else the longest that does when started up to maxDelayMs late, the last chew's takes avoided if another
 * fits (a whole take repeated beats a faded one). Only when none of the seven fits is a longer take faded
 * (click-free) to end 10 ms before the tell, losing at most maxCut of it; with less room than that Cash stays quiet.
 * Either way the tell is silence. B: one phrase. C: two different takes a breath apart (B when two do not fit).
 */
export function phrasePlan(startMs: number, durationMs: number, seed: number, takes: readonly PhraseLength[], o: PhrasePlanOptions = {}): ChewVoicePlan {
  const T = PHRASE_TIMING
  const rng = mulberry32(hash32('phrase', seed))
  const tell = startMs + durationMs
  /** The latest a phrase may end. */
  const last = tell - T.endMs
  const all: Take[] = takes.map((k, i) => ({ i, d: k.durMs }))
  if (!all.length) return { phrases: [], mango: null }
  const avoid = (typeof o.avoid === 'number' ? [o.avoid] : (o.avoid ?? [])).filter((i) => i >= 0)
  /** The takes not in `not`, then every take (a take repeated beats none, or a faded one). */
  const pools = (not: readonly number[]): Take[][] => {
    const pool = all.filter((k) => !not.includes(k.i))
    return pool.length && pool.length < all.length ? [pool, all] : [all]
  }
  /** Whether one phrase from `t0` fits, of a take other than `but`: whole (`whole`), or at worst faded within maxCut. */
  const fits = (t0: number, whole: boolean, but = -1): boolean => all.some((k) => k.i !== but && (wholeFits(k.d, last - t0) || (!whole && cutFits(k.d, last - t0))))
  const pick = (c: readonly Take[]): Take => {
    const sum = c.reduce((a, k) => a + k.d, 0)
    let r = rng() * sum
    for (const k of c) if ((r -= k.d) <= 0) return k
    return c[c.length - 1]!
  }
  /** One phrase from `t0` to the tell (see above), or null when none fits within maxCut. */
  const fill = (t0: number, not: readonly number[]): ChewPhrase | null => {
    const room = last - t0
    for (const use of pools(not)) {
      // ends on its own just before the tell (weighted toward the longer takes)
      const snug = use.filter((k) => k.d <= room && room - k.d <= T.silenceMs - T.endMs)
      if (snug.length) {
        const k = pick(snug)
        return { t: t0, take: k.i, durMs: k.d, fadeMs: 0 }
      }
      // the longest that ends on its own if it starts a little late (as little as it must)
      const late = use.filter((k) => wholeFits(k.d, room))
      if (late.length) {
        const k = late.reduce((a, b) => (b.d > a.d ? b : a))
        return { t: t0 + (room - k.d) - (T.silenceMs - T.endMs), take: k.i, durMs: k.d, fadeMs: 0 }
      }
    }
    // no whole take fits: the one that loses the smallest share of itself, faded out, if that share is at most maxCut
    const cap = durationMs <= T.shortChewMs ? T.maxCutShort : T.maxCut
    for (const use of pools(not)) {
      const cut = use.filter((k) => cutFits(k.d, room, cap))
      if (cut.length) {
        const k = cut.reduce((a, b) => ((b.d - room) / b.d < (a.d - room) / a.d ? b : a))
        return { t: t0, take: k.i, durMs: room, fadeMs: Math.min(T.fadeMs, room / 2) }
      }
    }
    // a re-chew shorter than every take still yowls: fade the shortest take to the room that is left
    if (durationMs <= T.shortChewMs && room >= 180) {
      const k = all.reduce((a, b) => (b.d < a.d ? b : a))
      return { t: t0, take: k.i, durMs: room, fadeMs: Math.min(T.fadeMs, room / 2) }
    }
    return null
  }
  let mango: MangoGrumble | null = null
  let from = startMs + T.leadMs
  if (o.tauntAt != null && Number.isFinite(o.tauntAt)) {
    // Mango grumbles at his time, or as much earlier as a whole phrase of Cash's after him needs (down to
    // tauntEarliestMs into the chew); if none fits even then, he keeps quiet and Cash has the chew to himself
    const at = Math.max(startMs, o.tauntAt)
    const earliest = Math.min(at, startMs + T.tauntEarliestMs)
    for (let t = at; t >= earliest - 1e-9; t -= 10) {
      if (fits(t + T.mangoMs + T.answerMs, true)) {
        mango = { t, durMs: T.mangoMs }
        from = t + T.mangoMs + T.answerMs
        break
      }
    }
  }
  const longest = Math.max(...all.map((k) => k.d))
  const breath = (): number => T.breathMs[0] + rng() * (T.breathMs[1] - T.breathMs[0])
  // a chew longer than one take can fill (the longest is 2.36 s, starting up to 300 ms late; a classic chew is at most
  // 1.9 s, the loss gloat 2.6 s), B or C: as few breaths as fill it, each a whole take, the last one whole if any
  // fits there (faded within maxCut if not), rather than open its silence early
  if (last - from > longest + REACH) {
    const phrases: ChewPhrase[] = []
    let t = from
    // the takes the next breath may use: never the one just before it (nor, first, the last chew's)
    let not: readonly number[] = avoid
    while (phrases.length < 3 && last - t > longest + REACH) {
      const b = breath()
      const rest = (k: Take): number => t + k.d + b
      const cand = all.filter((k) => !not.includes(k.i) && rest(k) < last)
      // a take after which one more fills the rest whole; else within maxCut; else the longest (another breath)
      const whole = cand.filter((k) => fits(rest(k), true, k.i))
      const any = cand.filter((k) => fits(rest(k), false, k.i))
      const more = cand.filter((k) => last - rest(k) > longest + REACH)
      const c = whole.length ? whole : any.length ? any : more
      if (!c.length) break
      const a = c === more ? c.reduce((x, y) => (y.d > x.d ? y : x)) : c[Math.floor(rng() * c.length)]!
      phrases.push({ t, take: a.i, durMs: a.d, fadeMs: 0 })
      not = [a.i]
      t = rest(a)
    }
    const end = fill(t, not)
    if (end) phrases.push(end)
    if (phrases.length) return { phrases, mango }
  }
  if (o.mode === 'C') {
    // two breaths: a first phrase that ends on its own, a short breath, then a second (another take) that ends on its
    // own at most silenceMs before the tell; the breath is chosen inside breathMs to make it so
    const pairs: { a: Take; k: Take; lo: number; hi: number }[] = []
    for (const a of all.filter((x) => !avoid.includes(x.i)))
      for (const k of all.filter((x) => x.i !== a.i && !avoid.includes(x.i))) {
        // the breath b for which the second ends in [tell - silenceMs, last]
        const lo = Math.max(T.breathMs[0], last - (T.silenceMs - T.endMs) - (from + a.d + k.d))
        const hi = Math.min(T.breathMs[1], last - (from + a.d + k.d))
        if (lo <= hi) pairs.push({ a, k, lo, hi })
      }
    if (pairs.length) {
      const q = pairs[Math.floor(rng() * pairs.length)]!
      const b = q.lo + rng() * (q.hi - q.lo)
      return { phrases: [{ t: from, take: q.a.i, durMs: q.a.d, fadeMs: 0 }, { t: from + q.a.d + b, take: q.k.i, durMs: q.k.d, fadeMs: 0 }], mango }
    }
  }
  const one = fill(from, avoid)
  return { phrases: one ? [one] : [], mango }
}
