// Which voice Cash chews with, and his phrases as the director and the jaw need them.
//
//   B (default): one whole recorded yowl per chew at its native speed, ending before the tell (SOUND.md step 3).
//   C: two different whole yowls a breath apart.
//   A: the V1 chain (la/wu syllables cut from the yowls, pitched, glided, a wet smack on each beat), kept for the
//      A/B/C audition and regression renders only.
//
// ?chew=A|B|C overrides it (dev and capture renders); setChewMode() in tests and the lab.
import { PHRASES, type PhraseTake } from './samples/phrases.ts'
import type { ChewPhrase, PhraseLength } from './pattern.ts'

export type ChewMode = 'A' | 'B' | 'C'

let mode: ChewMode | null = null

export function chewMode(): ChewMode {
  if (mode === null) {
    let q: string | null = null
    try {
      q = new URLSearchParams((globalThis as { location?: { search?: string } }).location?.search ?? '').get('chew')
    } catch {
      q = null
    }
    mode = q === 'A' || q === 'C' ? q : 'B'
  }
  return mode
}

export function setChewMode(m: ChewMode): void {
  mode = m
}

/** Every take's natural length (ms), for pattern.ts phrasePlan. */
export const PHRASE_LENGTHS: readonly PhraseLength[] = PHRASES.takes.map((t) => ({ durMs: Math.round(t.dur * 1000) }))

/**
 * The jaw for one planned phrase (src/render/cat/actor.ts JawTrack): the take's 10 ms opening and lip-rounding
 * frames from its start, its widest openings (sim ms) and where it ends (a planned fade closes the mouth with it).
 */
export interface JawTrack {
  readonly t: number
  readonly end: number
  readonly fadeMs: number
  readonly stepMs: number
  readonly open: readonly number[]
  readonly round: readonly number[]
  readonly peaks: readonly number[]
}

export function jawTrack(p: ChewPhrase): JawTrack {
  const take: PhraseTake | undefined = PHRASES.takes[p.take]
  return {
    t: p.t,
    end: p.t + p.durMs,
    fadeMs: p.fadeMs,
    stepMs: PHRASES.stepMs,
    open: take?.jaw ?? [],
    round: take?.round ?? [],
    peaks: (take?.peaks ?? []).filter((ms) => ms < p.durMs).map((ms) => p.t + ms),
  }
}
