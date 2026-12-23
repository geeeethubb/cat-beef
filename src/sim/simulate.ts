// Deterministic batch runner for tests, replays and captures. It feeds time-sorted inputs to a
// Round and advances it on a frame grid; outcomes must never depend on that grid
// (docs/DESIGN.md §3). Also: a deadline-stepping Harness for scripted tests and an event audit.
import { bap, exchange } from '../../combat.mjs'
import { bap as bapTuning, round as tuning } from '../tuning.ts'
import { Round } from './round.ts'
import type { RoundOptions } from './round.ts'
import { replayBeginner, simulateBeginner } from './beginner-sim.ts'
import type { BeginnerReplayOptions, BeginnerSimulateOptions, BeginnerSimulateResult } from './beginner-sim.ts'
import type { GameEvent, Input, RoundState } from './types.ts'

/** Anything that plays: the Bot, or a custom scripted player in a test. */
export interface Player {
  /** Receives the events drained since its last step; returns inputs stamped at or before t. */
  step(state: RoundState, events: readonly GameEvent[], t: number): Input[]
}

export type EventType = GameEvent['type']
export type EventOf<K extends EventType> = Extract<GameEvent, { type: K }>

export interface SimulateOptions {
  /** Which round runs: the classic Round (default) or, with 'beginner', the BeginnerRound (src/sim/beginner-sim.ts). */
  controls?: 'classic'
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
export function simulate(o: SimulateOptions): SimulateResult
export function simulate(o: BeginnerSimulateOptions): BeginnerSimulateResult
export function simulate(o: SimulateOptions | BeginnerSimulateOptions): SimulateResult | BeginnerSimulateResult {
  if (o.controls === 'beginner') return simulateBeginner(o)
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
  controls?: 'classic'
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
export function replay(o: ReplayOptions): SimulateResult
export function replay(o: BeginnerReplayOptions): BeginnerSimulateResult
export function replay(o: ReplayOptions | BeginnerReplayOptions): SimulateResult | BeginnerSimulateResult {
  if (o.controls === 'beginner') return replayBeginner(o)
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
 * Event times never decrease; every exchangeEnd result equals exchange(input) and every bap result
 * bap(input); the nerve follows from them and from each cheap shot; growls pair up; one roundStart
 * first and at most one roundEnd. Every tell starts exactly when its chew was planned to end
 * (chewStart + durationMs) unless a bap or a flinch ended that chew first. A guard follows each
 * landed bap (and each block's cheap shot) and drops guardUp.ms later, or when a growl under it ends, as
 * the chew resumes; a cheap shot lands cheapShotMs after the whiff, block or flinch that earned it.
 */
export function auditEvents(events: readonly GameEvent[]): string[] {
  const bad: string[] = []
  let prevT = Number.NEGATIVE_INFINITY
  let nerve: { mango: number; cash: number } | null = null
  let growling = false
  let ended = false
  /** Planned tell of the chew in progress, NaN outside a chew. */
  let tellAt = Number.NaN
  /** A cheap shot due at this time (NaN: none), and its cause. */
  let cheapAt = Number.NaN
  let cheapCause = ''
  /** A guard that must drop at this time (NaN: none). */
  let guardUntil = Number.NaN
  let bar = Number.NaN
  /** When the last growl ended: a growl under the guard keeps it up until then. */
  let growlEndT = Number.NaN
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
        if (!Number.isNaN(guardUntil)) bad.push(`${at}: chew starts while the guard is up`)
        if (!Number.isNaN(cheapAt)) bad.push(`${at}: chew starts before the cheap shot due at ${cheapAt}`)
        tellAt = e.t + e.durationMs
        break
      case 'chewResume': {
        const prev = events[k - 1]
        if (!prev || prev.type !== 'guardDown' || prev.t !== e.t) bad.push(`${at}: the chew resumes without the guard dropping`)
        if (!Number.isNaN(cheapAt)) bad.push(`${at}: chew resumes before the cheap shot due at ${cheapAt}`)
        if (!(e.durationMs > 0)) bad.push(`${at}: resumes ${e.durationMs} ms of chew`)
        tellAt = e.t + e.durationMs
        break
      }
      case 'tellStart':
        if (e.t !== tellAt) bad.push(`${at}: tell starts at ${e.t}, its chew was planned to end at ${tellAt}`)
        tellAt = Number.NaN
        break
      case 'barOpen':
        if (!growling) bad.push(`${at}: the bar opens without a growl`)
        if (e.zoneStartMs !== bapTuning.zoneStartMs || e.zoneEndMs !== bapTuning.zoneEndMs || e.barMs !== bapTuning.barMs) bad.push(`${at}: bar timing differs from tuning`)
        bar = e.t
        break
      case 'bap': {
        const expect = bap(e.input)
        if (expect.taken !== e.result.taken || expect.dealt !== e.result.dealt || expect.charged !== e.result.charged || expect.landed !== e.result.landed) {
          bad.push(`${at}: result ${JSON.stringify(e.result)} != bap(input) ${JSON.stringify(expect)}`)
        }
        if (Number.isNaN(bar)) bad.push(`${at}: a bap without an open bar`)
        else if (Number.isFinite(e.release) ? e.release !== e.t - bar : e.t - bar !== bapTuning.barMs) bad.push(`${at}: release ${e.release} does not match the bar opened at ${bar}`)
        if ((e.outcome === 'hit') !== e.result.landed || (e.outcome === 'blocked') !== (!e.result.landed && Boolean(e.input.guard))) bad.push(`${at}: outcome ${e.outcome} does not match the result`)
        bar = Number.NaN
        if (nerve) {
          const cash = Math.max(0, nerve.cash - e.result.dealt)
          if (cash !== e.nerve.cash || nerve.mango !== e.nerve.mango) bad.push(`${at}: nerve ${JSON.stringify(e.nerve)} does not follow`)
          nerve = { ...e.nerve }
        }
        tellAt = Number.NaN
        if (!e.result.landed) {
          cheapAt = e.t + bapTuning.cheapShotMs
          cheapCause = e.outcome
        }
        break
      }
      case 'guardUp': {
        const prev = events[k - 1]
        const earned = prev && prev.t === e.t && ((prev.type === 'bap' && prev.outcome === 'hit') || (prev.type === 'cheapShot' && prev.cause === 'blocked'))
        if (!earned) bad.push(`${at}: guard without a landed bap or a block's cheap shot`)
        if (!(e.ms >= bapTuning.guardMinMs && e.ms <= bapTuning.guardMaxMs)) bad.push(`${at}: guard ${e.ms} ms out of range`)
        guardUntil = e.t + e.ms
        break
      }
      case 'guardDown': {
        // on time, or later when a growl under it ended later (his paw stays up while Mango's is cocked)
        if (e.t !== guardUntil && !(e.t > guardUntil && e.t === growlEndT)) bad.push(`${at}: guard drops at ${e.t}, planned ${guardUntil}`)
        const next = events[k + 1]
        if (!next || (next.type !== 'chewStart' && next.type !== 'chewResume') || next.t !== e.t) bad.push(`${at}: the guard drops without a chew`)
        guardUntil = Number.NaN
        break
      }
      case 'flinch': {
        const prev = events[k - 1]
        if (!prev || prev.type !== 'preSwipe' || prev.t !== e.t) bad.push(`${at}: flinch without its preSwipe`)
        if (Number.isNaN(tellAt)) bad.push(`${at}: flinch outside a chew`)
        tellAt = Number.NaN
        cheapAt = e.t + bapTuning.cheapShotMs
        cheapCause = 'flinch'
        break
      }
      case 'cheapShot':
        if (e.t !== cheapAt) bad.push(`${at}: cheap shot at ${e.t}, due at ${cheapAt}`)
        if (e.cause !== cheapCause) bad.push(`${at}: cause ${e.cause}, earned by ${cheapCause}`)
        cheapAt = Number.NaN
        if (nerve) {
          if (Math.max(0, nerve.mango - 1) !== e.nerve.mango || nerve.cash !== e.nerve.cash) bad.push(`${at}: nerve ${JSON.stringify(e.nerve)} does not follow`)
          nerve = { ...e.nerve }
        }
        break
      case 'growlStart':
        if (growling) bad.push(`${at}: growlStart while growling`)
        growling = true
        bar = Number.NaN
        break
      case 'growlStop':
        if (!growling) bad.push(`${at}: growlStop without growlStart`)
        growling = false
        growlEndT = e.t
        if (e.reason !== 'bap') bar = Number.NaN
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
        if (!Number.isNaN(cheapAt)) bad.push(`${at}: round ended before the cheap shot due at ${cheapAt}`)
        if (nerve && (nerve.mango !== e.nerve.mango || nerve.cash !== e.nerve.cash)) bad.push(`${at}: final nerve ${JSON.stringify(e.nerve)} does not follow ${JSON.stringify(nerve)}`)
        ended = true
        break
      default:
        break
    }
  })
  return bad
}
