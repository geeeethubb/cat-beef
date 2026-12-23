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
  /** Silence kept before the tell: a phrase ends at least this long before it. */
  tailMs: 40,
  /** Mango's grumble length and the space he leaves before Cash answers. */
  mangoMs: 320,
  answerMs: 70,
  /**
   * A phrase that ends on its own may leave at most this much silence before the tell; otherwise a longer take is
   * faded to end on the tell. The silence is the tell's cue, so it must not open early (an early duck is a flinch).
   */
  snugMs: 150,
  /** A longer take is faded out before the tell (click-free), losing at most this share of its length. */
  maxCut: 0.45,
  /** That fade (ms); it ends 10 ms before the tell. */
  fadeMs: 90,
  /** A take that leaves more silence than snugMs starts at most this much late, to end nearer the tell. */
  maxDelayMs: 300,
  /** The breath between two phrases (C). */
  breathMs: [140, 260],
  /** Shortest room a phrase is started in (shorter: the jaw chews in silence). */
  minRoomMs: 260,
  /** A phrase that went by in a silent catch-up is joined mid-take only if this much of it is left. */
  joinMinMs: 200,
} as const

/**
 * A phrase scheduled while nothing could sound (the director's silent catch-up: the instant replay's fast-forward,
 * the attract's run-up), seen again at sim time `now` with sound: how far into its take (ms) to join it, so the
 * yowl the jaw is in the middle of is heard from there. 0: it has not begun (play it at its own time); null: too
 * little of it is left (PHRASE_TIMING.joinMinMs), or it is over.
 */
export function phraseJoin(p: ChewPhrase, now: number): number | null {
  const from = now - p.t
  if (from <= 0) return 0
  return p.durMs - from >= PHRASE_TIMING.joinMinMs ? from : null
}

/**
 * Cash's voice for one chew `[startMs, startMs + durationMs)`, the tell at its end: whole recorded phrases at native
 * speed, one per breath, the first from the start of the chew (after Mango's grumble when he taunts), so a bap that
 * cuts the chew early still cuts Cash off mid-yowl. Pure and deterministic (seeded), so the jaw (which follows each
 * phrase's annotations) and the sound share it and a replay chews alike. A phrase ends on its own at most
 * PHRASE_TIMING.snugMs before the tell, or is a longer take faded out (click-free) to end 10 ms before it: either
 * way the tell is silence. B: one phrase. C: two different takes a breath apart (B when two do not fit).
 */
export function phrasePlan(startMs: number, durationMs: number, seed: number, takes: readonly PhraseLength[], o: PhrasePlanOptions = {}): ChewVoicePlan {
  const T = PHRASE_TIMING
  const rng = mulberry32(hash32('phrase', seed))
  const tell = startMs + durationMs
  const last = tell - T.tailMs
  const all = takes.map((k, i) => ({ i, d: k.durMs }))
  if (!all.length) return { phrases: [], mango: null }
  const shortest = Math.min(...all.map((k) => k.d))
  let mango: MangoGrumble | null = null
  let from = startMs + T.leadMs
  if (o.tauntAt != null && Number.isFinite(o.tauntAt)) {
    const m = { t: Math.max(startMs, o.tauntAt), durMs: T.mangoMs }
    // Mango only grumbles if Cash still has room for a phrase after him
    if (last - (m.t + m.durMs + T.answerMs) >= shortest * (1 - T.maxCut)) {
      mango = m
      from = m.t + m.durMs + T.answerMs
    }
  }
  const fill = (t0: number, avoid: readonly number[]): ChewPhrase | null => {
    const room = last - t0
    if (room < T.minRoomMs) return null
    const pool = all.filter((k) => !avoid.includes(k.i))
    const use = pool.length ? pool : all
    const pick = (c: { i: number; d: number }[]): { i: number; d: number } => {
      const sum = c.reduce((a, k) => a + k.d, 0)
      let r = rng() * sum
      for (const k of c) if ((r -= k.d) <= 0) return k
      return c[c.length - 1]!
    }
    const cutTo = (k: { i: number; d: number }): ChewPhrase => {
      const len = Math.max(T.fadeMs, tell - 10 - t0)
      // a take that already ends 10 ms before the tell plays whole
      return len >= k.d ? { t: t0, take: k.i, durMs: k.d, fadeMs: 0 } : { t: t0, take: k.i, durMs: len, fadeMs: T.fadeMs }
    }
    // ends on its own just before the tell
    const snug = use.filter((k) => k.d <= room && room - k.d <= T.snugMs)
    if (snug.length) {
      const k = pick(snug)
      return { t: t0, take: k.i, durMs: k.d, fadeMs: 0 }
    }
    // a longer take, its tail faded out before the tell
    const longer = use.filter((k) => k.d > room && k.d - room <= T.maxCut * k.d)
    if (longer.length) return cutTo(longer.reduce((a, b) => (b.d - room < a.d - room ? b : a)))
    // every take is short of the room: the longest, starting a little late to end nearer the tell
    const shorter = use.filter((k) => k.d <= room)
    if (shorter.length) {
      const k = shorter.reduce((a, b) => (b.d > a.d ? b : a))
      return { t: t0 + Math.min(T.maxDelayMs, room - k.d - T.snugMs), take: k.i, durMs: k.d, fadeMs: 0 }
    }
    // the room is short of every take: the shortest, faded
    return cutTo(use.reduce((a, b) => (b.d < a.d ? b : a)))
  }
  const avoid = (typeof o.avoid === 'number' ? [o.avoid] : (o.avoid ?? [])).filter((i) => i >= 0)
  // a chew longer than one take can fill (the longest is 2.36 s, starting up to 300 ms late; a classic chew is at most
  // 1.9 s, the loss gloat 2.6 s), B or C: as few breaths as fill it, each a whole take, the last one ending snug or
  // faded before the tell (rather than open its silence early)
  const reach = T.snugMs + T.maxDelayMs
  const longest = Math.max(...all.map((k) => k.d))
  if (last - from > longest + reach) {
    const phrases: ChewPhrase[] = []
    let t = from
    // the takes the next breath may use: never the one just before it (nor, first, the last chew's)
    let not: readonly number[] = avoid
    const longestBut = (i: number): number => Math.max(...all.filter((k) => k.i !== i).map((k) => k.d))
    while (last - t > Math.max(...all.filter((k) => !not.includes(k.i)).map((k) => k.d), shortest) + reach && phrases.length < 4) {
      // the room left after this take and a breath, at the longest and the shortest breath
      const lo = (k: { d: number }): number => last - (t + k.d + T.breathMs[1])
      const hi = (k: { d: number }): number => last - (t + k.d + T.breathMs[0])
      const cand = all.filter((k) => !not.includes(k.i) && lo(k) >= T.minRoomMs)
      if (!cand.length) break
      // prefer a take after which one more (another take) fills the rest
      const fits = cand.filter((k) => hi(k) <= longestBut(k.i) + reach)
      const a = fits.length ? fits[Math.floor(rng() * fits.length)]! : cand.reduce((x, y) => (y.d > x.d ? y : x))
      phrases.push({ t, take: a.i, durMs: a.d, fadeMs: 0 })
      not = [a.i]
      t += a.d + T.breathMs[0] + rng() * (T.breathMs[1] - T.breathMs[0])
    }
    const end = fill(t, not)
    if (end) phrases.push(end)
    if (phrases.length) return { phrases, mango }
  }
  if (o.mode === 'C') {
    // two breaths: a first phrase that ends on its own, then a second (another take) that fills the rest
    const firsts = all.filter((k) => !avoid.includes(k.i) && last - (from + k.d + T.breathMs[1]) >= Math.max(T.minRoomMs, shortest * (1 - T.maxCut)))
    if (firsts.length) {
      const a = firsts[Math.floor(rng() * firsts.length)]!
      const breath = T.breathMs[0] + rng() * (T.breathMs[1] - T.breathMs[0])
      const second = fill(from + a.d + breath, [a.i, ...avoid])
      if (second) return { phrases: [{ t: from, take: a.i, durMs: a.d, fadeMs: 0 }, second], mango }
    }
  }
  const one = fill(from, avoid)
  return { phrases: one ? [one] : [], mango }
}
