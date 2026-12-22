// Chew beat plan shared by the actor (jaw), the director (audio cues) and replays.
// Presentation only: beats never affect outcomes. Deterministic from (seed, exchange).
import { Rng } from '../sim/rng.ts'

export interface Beat {
  /** Sim time the jaw starts opening (ms). */
  t: number
  syllable: 'la' | 'wu'
  /** 0..1, rises through the chew and across exchanges. */
  intensity: number
  /** Semitone offset for the voice. */
  pitch: number
}

/** Gap between the last beat's jaw closing and the visible tell (ms). Small: the silence IS the tell. */
export const TAIL_MS = 110

/**
 * Irregular "la-wu-la-wu" chew: beats 150–260 ms apart, the occasional comic hesitation,
 * accelerating and intensifying toward the tell. The final beat closes before `start + durationMs`.
 */
export function chewBeats(seed: number, ex: number, start: number, durationMs: number): Beat[] {
  const rng = new Rng((seed ^ Math.imul(ex + 1, 0x9e3779b1)) >>> 0)
  const end = start + durationMs - TAIL_MS
  const beats: Beat[] = []
  let t = start + rng.range(0, 40)
  let i = 0
  while (t < end - 120) {
    const prog = (t - start) / Math.max(1, durationMs)
    const syl: Beat['syllable'] = i % 2 === 0 ? 'la' : 'wu'
    beats.push({
      t: Math.round(t),
      syllable: syl,
      intensity: Math.min(1, 0.35 + 0.45 * prog + 0.08 * Math.min(4, ex) + rng.range(-0.06, 0.06)),
      pitch: (syl === 'la' ? 0.6 : -0.8) + 1.4 * prog + rng.range(-0.5, 0.5),
    })
    // la → wu is quick, wu → la is the longer gum smack; speeds up toward the tell
    const base = syl === 'la' ? rng.range(150, 200) : rng.range(190, 260)
    let gap = base * (1 - 0.22 * prog)
    // one comic hesitation now and then (never right before the tell)
    if (i > 2 && prog < 0.65 && rng.next() < 0.14) gap += rng.range(160, 260)
    t += gap
    i++
  }
  return beats
}
