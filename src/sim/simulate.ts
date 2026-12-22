// Deterministic batch runner for tests, replays and captures. It feeds time-sorted inputs to a
// Round and advances it on a frame grid; outcomes must never depend on that grid
// (docs/DESIGN.md §3). Also: a deadline-stepping Harness for scripted tests and an event audit.
import { exchange } from '../../combat.mjs'
import { round as tuning } from '../tuning.ts'
import { Round } from './round.ts'
import type { RoundOptions } from './round.ts'
import type { GameEvent, Input, RoundState } from './types.ts'

/** Anything that plays: the Bot, or a custom scripted player in a test. */
export interface Player {
  /** Receives the events drained since its last step; returns inputs stamped at or before t. */
  step(state: RoundState, events: readonly GameEvent[], t: number): Input[]
}

export type EventType = GameEvent['type']
export type EventOf<K extends EventType> = Extract<GameEvent, { type: K }>

export interface SimulateOptions {
  seed: number
  /** Scripted inputs in any order (stably sorted by t). */
  inputs?: readonly Input[]
  /** Frame step (ms), or a sequence of steps cycled frame by frame (jitter). */
  stepMs: number | readonly number[]
  /** Last frame time; the final frame lands exactly on it. */
  endT: number
  /** Round start time (default 0). */
  startT?: number
  introMs?: number
  forceSleeper?: boolean
  rush?: boolean
  /** Scripted player (e.g. a Bot), stepped once per frame with the previous frame's events. */
  bot?: Player
}

/** One driver frame: the inputs delivered since the previous frame, in delivery order, then advanceTo(t). */
export interface Frame {
  readonly t: number
  readonly inputs: readonly Input[]
}

export interface SimulateResult {
  events: GameEvent[]
  state: RoundState
  /** Every input fed to the round (scripted and bot), in feed order. */
  inputs: Input[]
  /**
   * The delivery log. replay() of it reproduces this run exactly, including inputs a player
   * delivered late (stamped before a transition the round had already run). Re-feeding `inputs` on
   * time through simulate() gives the same run whenever nothing was delivered late.
   */
  frames: Frame[]
}

/** Stable sort by timestamp (equal times keep their order). */
export function sortByTime<T extends { t: number }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.t - b.t)
}

const NO_INPUTS: readonly Input[] = Object.freeze([])

/**
 * Runs one round: start at startT, then per frame feed every input stamped at or before the frame
 * time (each processed at its own timestamp) and advanceTo(frame time).
 */
export function simulate(o: SimulateOptions): SimulateResult {
  const round = new Round({ seed: o.seed, introMs: o.introMs, forceSleeper: o.forceSleeper, rush: o.rush })
  const startT = o.startT ?? 0
  const steps = typeof o.stepMs === 'number' ? [o.stepMs] : [...o.stepMs]
  if (steps.length === 0 || steps.some((s) => !(s > 0) || !Number.isFinite(s))) {
    throw new RangeError('simulate: stepMs must be positive and finite')
  }
  const script = sortByTime(o.inputs ?? [])
  const fed: Input[] = []
  const frames: Frame[] = []
  const events: GameEvent[] = []
  round.start(startT)
  let fresh = round.drain()
  events.push(...fresh)
  let t = startT
  let next = 0
  while (t < o.endT) {
    t = Math.min(o.endT, t + (steps[frames.length % steps.length] ?? 1))
    const due: Input[] = []
    for (let i = script[next]; i && i.t <= t; i = script[++next]) due.push(i)
    if (o.bot) due.push(...o.bot.step(round.state, fresh, t))
    const batch = sortByTime(due)
    for (const i of batch) round.input(i)
    fed.push(...batch)
    frames.push({ t, inputs: batch.length > 0 ? batch : NO_INPUTS })
    round.advanceTo(t)
    fresh = round.drain()
    events.push(...fresh)
  }
  return { events, state: round.state, inputs: fed, frames }
}

export interface ReplayOptions {
  seed: number
  startT?: number
  introMs?: number
  forceSleeper?: boolean
  rush?: boolean
  frames: readonly Frame[]
}

/**
 * Re-runs a delivery log: start(startT), then per frame its inputs in order and advanceTo(frame.t).
 * This is the instant-replay path for a live driver that records what it fed each frame.
 */
export function replay(o: ReplayOptions): SimulateResult {
  const round = new Round({ seed: o.seed, introMs: o.introMs, forceSleeper: o.forceSleeper, rush: o.rush })
  round.start(o.startT ?? 0)
  const events = round.drain()
  const fed: Input[] = []
  for (const f of o.frames) {
    for (const i of f.inputs) round.input(i)
    fed.push(...f.inputs)
    round.advanceTo(f.t)
    events.push(...round.drain())
  }
  return { events, state: round.state, inputs: fed, frames: [...o.frames] }
}

export function eventsOf<K extends EventType>(events: readonly GameEvent[], type: K): EventOf<K>[] {
  return events.filter((e): e is EventOf<K> => e.type === type)
}

export function firstOf<K extends EventType>(events: readonly GameEvent[], type: K): EventOf<K> | undefined {
  return eventsOf(events, type)[0]
}

/**
 * Drives a Round for scripted tests: inputs go in at their own timestamps and time moves from
 * deadline to deadline, so `now` lands exactly on every transition.
 */
export class Harness {
  readonly round: Round
  readonly events: GameEvent[] = []
  private lastG = 0

  constructor(opts: RoundOptions, startT = 0) {
    this.round = new Round(opts)
    this.round.start(startT)
    this.pull()
  }

  get state(): RoundState {
    return this.round.state
  }

  /** A fresh gesture id. */
  g(): number {
    return ++this.lastG
  }

  input(...inputs: Input[]): this {
    for (const i of inputs) this.round.input(i)
    this.pull()
    return this
  }

  press(t: number, g = this.g()): number {
    this.input({ kind: 'press', t, g })
    return g
  }

  release(t: number, g: number): this {
    return this.input({ kind: 'release', t, g })
  }

  cancel(t: number, g: number): this {
    return this.input({ kind: 'cancel', t, g })
  }

  /** A swipe with its own gesture (like a key swipe) unless `g` is given. */
  swipe(t: number, left = 48, g = this.g()): number {
    this.input({ kind: 'swipe', t, g, left })
    return g
  }

  /** Press at t and release at t + holdMs (time moves to t + holdMs). */
  tap(t: number, holdMs = 40): number {
    const g = this.press(t)
    this.release(t + holdMs, g)
    return g
  }

  advanceTo(t: number): this {
    this.round.advanceTo(t)
    this.pull()
    return this
  }

  /** Advance to the next deadline; returns the events it produced (empty when nothing is pending). */
  step(): GameEvent[] {
    const d = this.round.peekDeadline()
    if (Number.isNaN(d)) return []
    const from = this.events.length
    this.advanceTo(d)
    return this.events.slice(from)
  }

  /**
   * Step deadlines until an event of `type` (optionally matching `where`) is emitted after this
   * call; returns it. Events already emitted (e.g. by an input) are not considered: use last()/all().
   */
  until<K extends EventType>(type: K, where?: (e: EventOf<K>) => boolean): EventOf<K> {
    let from = this.events.length
    for (;;) {
      for (let k = from; k < this.events.length; k++) {
        const e = this.events[k]
        if (e && e.type === type && (!where || where(e as EventOf<K>))) return e as EventOf<K>
      }
      from = this.events.length
      if (Number.isNaN(this.round.peekDeadline())) throw new Error(`Harness.until: no '${type}' event before the round ran out of deadlines`)
      this.step()
    }
  }

  all<K extends EventType>(type: K): EventOf<K>[] {
    return eventsOf(this.events, type)
  }

  last<K extends EventType>(type: K): EventOf<K> | undefined {
    const list = eventsOf(this.events, type)
    return list[list.length - 1]
  }

  private pull(): void {
    this.events.push(...this.round.drain())
  }
}

/**
 * Consistency checks over an event log; returns human-readable violations (empty = consistent).
 * Event times never decrease; every exchangeEnd result equals exchange(input) and its nerve follows
 * from the previous one; growls pair up; one roundStart first and at most one roundEnd. Every tell
 * starts exactly when its chew was planned to end: chewStart + durationMs, or the last chewExtend,
 * which only follows a pre-swipe in that chew and sets the tell one fresh chew loop after it.
 */
export function auditEvents(events: readonly GameEvent[]): string[] {
  const bad: string[] = []
  let prevT = Number.NEGATIVE_INFINITY
  let nerve: { mango: number; cash: number } | null = null
  let growling = false
  let ended = false
  /** Planned tell of the chew in progress, NaN outside a chew. */
  let tellAt = Number.NaN
  events.forEach((e, k) => {
    const at = `#${k} ${e.type}@${e.t}`
    if (e.t < prevT) bad.push(`${at}: time goes back from ${prevT}`)
    prevT = Math.max(prevT, e.t)
    if (k === 0 && e.type !== 'roundStart') bad.push(`${at}: first event is not roundStart`)
    if (ended && e.type !== 'rematch') bad.push(`${at}: event after roundEnd`)
    switch (e.type) {
      case 'roundStart':
        if (k !== 0) bad.push(`${at}: roundStart not first`)
        break
      case 'chewStart':
        if (!nerve) nerve = { mango: tuning.nerve, cash: tuning.nerve }
        tellAt = e.t + e.durationMs
        break
      case 'chewExtend': {
        const prev = events[k - 1]
        const tell = e.t + e.loopMs
        if (Number.isNaN(tellAt)) bad.push(`${at}: chewExtend outside a chew`)
        else if (!(tell > tellAt)) bad.push(`${at}: chewExtend does not move the tell later (${tellAt} -> ${tell})`)
        if (!prev || prev.type !== 'preSwipe' || prev.t !== e.t) bad.push(`${at}: chewExtend without its preSwipe`)
        if (!(e.loopMs >= tuning.chewMinMs && e.loopMs <= tuning.chewMaxMs)) bad.push(`${at}: fresh chew loop ${e.loopMs} ms out of range`)
        tellAt = tell
        break
      }
      case 'tellStart':
        if (e.t !== tellAt) bad.push(`${at}: tell starts at ${e.t}, its chew was planned to end at ${tellAt}`)
        tellAt = Number.NaN
        break
      case 'growlStart':
        if (growling) bad.push(`${at}: growlStart while growling`)
        growling = true
        break
      case 'growlStop':
        if (!growling) bad.push(`${at}: growlStop without growlStart`)
        growling = false
        break
      case 'exchangeEnd': {
        const expect = exchange(e.input)
        if (expect.taken !== e.result.taken || expect.dealt !== e.result.dealt || expect.charged !== e.result.charged) {
          bad.push(`${at}: result ${JSON.stringify(e.result)} != exchange(input) ${JSON.stringify(expect)}`)
        }
        if (nerve) {
          const mango = Math.max(0, nerve.mango - e.result.taken)
          const cash = Math.max(0, nerve.cash - e.result.dealt)
          if (mango !== e.nerve.mango || cash !== e.nerve.cash) bad.push(`${at}: nerve ${JSON.stringify(e.nerve)} does not follow`)
          nerve = { ...e.nerve }
        }
        break
      }
      case 'roundEnd':
        if (growling) bad.push(`${at}: round ended while growling`)
        ended = true
        break
      default:
        break
    }
  })
  return bad
}
