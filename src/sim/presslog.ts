// A dev-only ring buffer of V2 presses (CatBeef-V3 PROMPTS.md pass 1: "button received input, Mango moves, defense
// succeeds" as separate evidence). Pure, no DOM: the browser driver (src/game/app.ts) fills it only in dev builds
// (import.meta.env.DEV), so production bundles never carry it. No personal data: times, the phase, the verb and what
// the rules made of the press, nothing about the device or the person.
//
// Per press, every time on the page's monotonic clock (performance.now / Event.timeStamp, ms):
//   stamp     the input event's own timestamp (when the browser saw the touch or key)
//   handled   the handler ran (the press reached the game)
//   ruledAt   the round had judged it (the events it emitted were drained)
//   animAt    the director started the clip for it (the one hook in src/game/director-v2.ts: pressHook.clip)
//   poseAt    the next drawn frame after that returned from rendering (the first rendered pose), poseRaf its rAF time
// plus the sim time t, the phase the press landed in, the verb and the ruling. Missing steps stay NaN (a press the
// round ignored has no clip; a press before the first frame has no pose yet).
import type { GameEvent } from './types.ts'

export type PressVerb = 'bap' | 'duck'

/** What the rules made of a press: the first event it caused, or 'none' (a DUCK in the reply changes nothing). */
export type PressRuling =
  | 'perfect duck'
  | 'early'
  | 'pulse duck'
  | 'quick slap'
  | 'blocked'
  | 'whiff'
  | 'double slap'
  | 'big slap'
  | 'playful bap'
  | 'lesson duck'
  | 'lesson slap'
  | 'none'

export interface PressRecord {
  /** Press number since load (1, 2, ...). */
  readonly n: number
  readonly verb: PressVerb
  /** Sim ms the round judged it at. */
  readonly t: number
  /** The round's phase when the press arrived. */
  readonly phase: string
  readonly stamp: number
  readonly handled: number
  ruling: PressRuling | null
  ruledAt: number
  animAt: number
  poseAt: number
  poseRaf: number
}

/** The event that says what a press was (null: not a press's ruling). */
export function rulingOf(e: GameEvent): PressRuling | null {
  switch (e.type) {
    case 'dodge':
      return e.lesson ? 'lesson duck' : 'perfect duck'
    case 'earlyDuck':
      return e.pulse ? 'pulse duck' : 'early'
    case 'quickSlap':
      return 'quick slap'
    case 'clack':
      return 'blocked'
    case 'whiff':
      return 'whiff'
    case 'doubleSlap':
      return e.lesson ? 'lesson slap' : 'double slap'
    case 'bigSlap':
      return 'big slap'
    case 'playBap':
      return 'playful bap'
    default:
      return null
  }
}

/**
 * The director's one hook (src/game/director-v2.ts calls pressHook.clip(e) as it acts an event): null unless a dev
 * build installed the press log, so production pays one null check per event.
 */
export const pressHook: { clip: ((e: GameEvent) => void) | null } = { clip: null }

export class PressLog {
  private readonly cap: number
  private readonly list: PressRecord[] = []
  private n = 0
  /** The press waiting for its ruling (fed, its events not yet drained). */
  private open: PressRecord | null = null
  /** Presses whose clip started and that wait for a drawn frame. */
  private posing: PressRecord[] = []
  /** Ruled presses whose clip has not started yet, by the event that ruled them. */
  private waiting = new Map<GameEvent, PressRecord>()

  constructor(cap = 64) {
    this.cap = Math.max(1, Math.floor(cap))
  }

  /** A press reached the game (before it is fed to the round). */
  press(verb: PressVerb, t: number, phase: string, stamp: number, handled: number): PressRecord {
    this.settle(handled)
    const r: PressRecord = { n: ++this.n, verb, t, phase, stamp, handled, ruling: null, ruledAt: Number.NaN, animAt: Number.NaN, poseAt: Number.NaN, poseRaf: Number.NaN }
    this.list.push(r)
    if (this.list.length > this.cap) this.list.shift()
    this.open = r
    return r
  }

  /** An event drained from the round (in order): the open press's ruling is the first one that is a ruling. */
  event(e: GameEvent, at: number): void {
    const r = this.open
    if (!r || r.ruling !== null) return
    const k = rulingOf(e)
    if (k === null) return
    r.ruling = k
    r.ruledAt = at
    this.waiting.set(e, r)
  }

  /** The drain after a press is over: a press that caused no ruling event is 'none'. */
  settle(at: number): void {
    const r = this.open
    if (!r) return
    if (r.ruling === null) {
      r.ruling = 'none'
      r.ruledAt = at
    }
    this.open = null
  }

  /** The director acts event e now (pressHook.clip): its press's clip starts. */
  clip(e: GameEvent, at: number): void {
    const r = this.waiting.get(e)
    if (!r) return
    this.waiting.delete(e)
    if (Number.isNaN(r.animAt)) r.animAt = at
    this.posing.push(r)
  }

  /** A frame was drawn (render returned at `at`, its rAF time `raf`): the presses whose clip started get their pose. */
  drawn(at: number, raf: number): void {
    for (const r of this.posing) {
      if (Number.isNaN(r.poseAt)) {
        r.poseAt = at
        r.poseRaf = raf
      }
    }
    this.posing = []
    // a ruling whose event the director never acted (no clip) is dropped from the waiting set after a frame
    this.waiting.clear()
  }

  /** Oldest first, copies. */
  entries(): PressRecord[] {
    return this.list.map((r) => ({ ...r }))
  }

  clear(): void {
    this.list.length = 0
    this.open = null
    this.posing = []
    this.waiting.clear()
  }
}

/** p50 and p95 (nearest rank) of finite values; NaN when there are none. */
export function percentiles(xs: readonly number[]): { n: number; p50: number; p95: number } {
  const v = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b)
  if (!v.length) return { n: 0, p50: Number.NaN, p95: Number.NaN }
  const at = (p: number): number => v[Math.min(v.length - 1, Math.max(0, Math.ceil(p * v.length) - 1))]!
  return { n: v.length, p50: at(0.5), p95: at(0.95) }
}
