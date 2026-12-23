// Which voice Cash chews with, and his phrases as the director and the jaw need them.
//
//   B (default): one whole recorded yowl per chew at its native speed, ending before the tell (SOUND.md step 3).
//   C: two different whole yowls a breath apart.
//   A: the V1 chain (la/wu syllables cut from the yowls, pitched, glided, a wet smack on each beat), kept for the
//      A/B/C audition and regression renders only.
//
// ?chew=A|B|C overrides it (dev and capture renders); setChewMode() in tests and the lab.
import { PHRASES, type PhraseTake } from './samples/phrases.ts'
import { phraseJoin, type ChewPhrase, type PhraseLength } from './pattern.ts'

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

/** What the phrase queue needs of the director's audio port (src/game/director.ts AudioPort). */
export interface PhrasePort {
  play(cue: string, atSimMs: number, params?: Record<string, unknown>): unknown
}

/** The phrase queue's timing (ms of sim time). */
export const PHRASE_QUEUE = {
  /** A phrase is played this far ahead of its time (so a cut chew never leaves a stray yowl). */
  aheadMs: 90,
  /** Later than this, a phrase joins mid-take (from where the jaw is) instead of starting late. */
  lateMs: 40,
  /** A phrase owed a voice is offered again this often. */
  retryMs: 100,
} as const

/**
 * Cash's planned phrases on their way to the audio port, driven by the director's update(). Each is played
 * PHRASE_QUEUE.aheadMs before its time. A phrase that should be sounding but has no voice is owed one: its play was
 * dropped (muted, the context suspended or not yet running, a frame so late the engine refused it, the recording not
 * decoded yet), or it fell due during a silent catch-up (the instant replay's fast-forward). Every retryMs it is
 * offered again, joined where its take has got to (pattern.ts phraseJoin), until it sounds or too little of it is
 * left. So a long frame, an unmute or a late decode never leaves the jaw yowling in silence (V2 review: one frame
 * over 150 ms at a phrase's onset used to drop the whole 0.6-2.4 s yowl). A play more than lateMs late joins mid-take
 * rather than starting late, so the sound stays on the jaw. Capture mode's recording port never drops a play, so its
 * calls (and the offline render) are as before.
 */
export class PhraseQueue {
  private list: readonly ChewPhrase[] = []
  private ix = 0
  private owed: ChewPhrase | null = null
  private retryAt = -Infinity

  /** The phrases planned for a chew (replacing any left of the last). */
  set(phrases: readonly ChewPhrase[]): void {
    this.list = phrases
    this.ix = 0
    this.owed = null
    this.retryAt = -Infinity
  }

  /** The chew is cut at sim `t`: phrases not yet played are dropped, and none is owed a voice any more. */
  cancel(t: number): void {
    this.list = this.list.filter((p, i) => i < this.ix && p.t <= t)
    this.ix = this.list.length
    this.owed = null
  }

  /**
   * The chew now ends earlier (V3 tempo: Cash swats right back after a quick slap): the phrases not played yet that
   * would not end by sim `last` are dropped (and one owed a voice that would not). Returns the dropped ones.
   */
  until(last: number): ChewPhrase[] {
    const dropped = this.list.filter((p, i) => i >= this.ix && p.t + p.durMs > last)
    this.list = this.list.filter((p) => !dropped.includes(p))
    if (this.owed && this.owed.t + this.owed.durMs > last) this.owed = null
    return dropped
  }

  /** The next phrase not played yet, if it starts in [from, to) (sim ms). */
  upcoming(from: number, to: number): ChewPhrase | null {
    const p = this.list[this.ix]
    return p && !this.owed && p.t >= from && p.t < to ? p : null
  }

  /** Replace the phrases not played yet with `phrases` (a re-plan of the rest of the chew); the played ones stay. */
  replaceRest(phrases: readonly ChewPhrase[]): void {
    this.list = [...this.list.slice(0, this.ix), ...phrases]
    this.owed = null
  }

  /** The phrase owed a voice, if any (tests). */
  get pending(): ChewPhrase | null {
    return this.owed
  }

  /**
   * Play what is due at sim `now` through `port` (null: nothing can sound, and the phrase due is owed). `extra` goes
   * on every play (the instant replay's rate). Returns the handles of the voices started.
   */
  update(now: number, port: PhrasePort | null, extra: Readonly<Record<string, unknown>> = {}): unknown[] {
    const started: unknown[] = []
    const offer = (p: ChewPhrase): void => {
      const from = phraseJoin(p, now)
      if (from === null) {
        this.owed = null
        return
      }
      const join = from > PHRASE_QUEUE.lateMs
      const h = port!.play('cashPhrase', join ? now : p.t, { take: p.take, durMs: p.durMs, fadeMs: p.fadeMs, ...extra, ...(join ? { fromMs: from } : {}) })
      if (h) {
        started.push(h)
        this.owed = null
      } else {
        this.owed = p
        this.retryAt = now + PHRASE_QUEUE.retryMs
      }
    }
    if (this.owed && port && now >= this.retryAt) offer(this.owed)
    while (this.ix < this.list.length && this.list[this.ix]!.t <= now + PHRASE_QUEUE.aheadMs) {
      const p = this.list[this.ix++]!
      // a phrase falling due supersedes one still owed (it has ended or been cut by now)
      this.owed = null
      if (port) offer(p)
      else {
        this.owed = p
        this.retryAt = -Infinity
      }
    }
    return started
  }
}
