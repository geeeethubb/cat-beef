// Batch runner, replay, scripted harness and event audit for the beginner round (V2), the same shapes as the classic
// ones in simulate.ts (which dispatches here for `controls: 'beginner'`). Inputs are fed at their own timestamps on
// a frame grid that never decides an outcome (docs/DESIGN.md §6).
import { beginner as RULES, beginnerWarning } from '../../combat.mjs'
import type { BeginnerAttack } from '../tuning.ts'
import { BeginnerRound } from './beginner.ts'
import type { BeginnerOptions } from './beginner.ts'
import type { BeginnerInput, BeginnerState, GameEvent } from './types.ts'

/** Anything that plays a beginner round (a V2 bot or player model). */
export interface BeginnerPlayer {
  /** Receives the events drained since its last step; returns presses stamped at or before t. */
  step(state: BeginnerState, events: readonly GameEvent[], t: number): BeginnerInput[]
}

export interface BeginnerSimulateOptions {
  controls: 'beginner'
  seed: number
  inputs?: readonly BeginnerInput[]
  /** Frame step (ms), or a sequence of steps cycled frame by frame (jitter). */
  stepMs: number | readonly number[]
  /** Last frame time; the final frame lands exactly on it. */
  endT: number
  startT?: number
  introMs?: number
  forceSleeper?: boolean
  lesson?: boolean
  rematches?: number
  attacks?: readonly BeginnerAttack[]
  bot?: BeginnerPlayer
}

export interface BeginnerFrame {
  readonly t: number
  readonly inputs: readonly BeginnerInput[]
}

export interface BeginnerSimulateResult {
  events: GameEvent[]
  state: BeginnerState
  inputs: BeginnerInput[]
  /** The delivery log: replay of it reproduces the run exactly. */
  frames: BeginnerFrame[]
}

const byTime = <X extends { t: number }>(items: readonly X[]): X[] => [...items].sort((a, b) => a.t - b.t)
const NONE: readonly BeginnerInput[] = Object.freeze([])

function roundOf(o: Omit<BeginnerOptions, 'seed'> & { seed: number }): BeginnerRound {
  return new BeginnerRound({ seed: o.seed, introMs: o.introMs, forceSleeper: o.forceSleeper, lesson: o.lesson, rematches: o.rematches, attacks: o.attacks })
}

/** Runs one beginner round: start at startT, then per frame every input due (each at its own time), advanceTo(frame). */
export function simulateBeginner(o: BeginnerSimulateOptions): BeginnerSimulateResult {
  const round = roundOf(o)
  const startT = o.startT ?? 0
  const steps = typeof o.stepMs === 'number' ? [o.stepMs] : [...o.stepMs]
  if (steps.length === 0 || steps.some((s) => !(s > 0) || !Number.isFinite(s))) throw new RangeError('simulate: stepMs must be positive and finite')
  const script = byTime(o.inputs ?? [])
  const fed: BeginnerInput[] = []
  const frames: BeginnerFrame[] = []
  const events: GameEvent[] = []
  round.start(startT)
  let fresh = round.drain()
  events.push(...fresh)
  let t = startT
  let next = 0
  while (t < o.endT) {
    t = Math.min(o.endT, t + (steps[frames.length % steps.length] ?? 1))
    const due: BeginnerInput[] = []
    for (let i = script[next]; i && i.t <= t; i = script[++next]) due.push(i)
    if (o.bot) due.push(...o.bot.step(round.state, fresh, t))
    const batch = byTime(due)
    for (const i of batch) round.input(i)
    fed.push(...batch)
    frames.push({ t, inputs: batch.length > 0 ? batch : NONE })
    round.advanceTo(t)
    fresh = round.drain()
    events.push(...fresh)
  }
  return { events, state: round.state, inputs: fed, frames }
}

export interface BeginnerReplayOptions extends Omit<BeginnerSimulateOptions, 'inputs' | 'stepMs' | 'endT' | 'bot'> {
  frames: readonly BeginnerFrame[]
}

/** Re-runs a delivery log (the instant replay path). */
export function replayBeginner(o: BeginnerReplayOptions): BeginnerSimulateResult {
  const round = roundOf(o)
  round.start(o.startT ?? 0)
  const events = round.drain()
  const fed: BeginnerInput[] = []
  for (const f of o.frames) {
    for (const i of f.inputs) round.input(i)
    fed.push(...f.inputs)
    round.advanceTo(f.t)
    events.push(...round.drain())
  }
  return { events, state: round.state, inputs: fed, frames: [...o.frames] }
}

type Ev = GameEvent['type']
type EvOf<K extends Ev> = Extract<GameEvent, { type: K }>

/** Scripted tests: presses go in at their own timestamps and time moves from deadline to deadline. */
export class BeginnerHarness {
  readonly round: BeginnerRound
  readonly events: GameEvent[] = []
  private lastG = 0

  constructor(opts: BeginnerOptions, startT = 0) {
    this.round = new BeginnerRound(opts)
    this.round.start(startT)
    this.pull()
  }

  get state(): BeginnerState {
    return this.round.state
  }

  bap(t: number): this {
    this.round.input({ kind: 'bap', t, g: ++this.lastG })
    this.pull()
    return this
  }

  duck(t: number): this {
    this.round.input({ kind: 'duck', t, g: ++this.lastG })
    this.pull()
    return this
  }

  /** Everything up to and including t has happened, a window closing at exactly t included (BeginnerRound.settle). */
  advanceTo(t: number): this {
    this.round.settle(t)
    this.pull()
    return this
  }

  /** A browser frame at t (BeginnerRound.advanceTo): a window closing at exactly t stays open for a press at t. */
  frame(t: number): this {
    this.round.advanceTo(t)
    this.pull()
    return this
  }

  /** Step deadlines until an event of `type` (matching `where`) is emitted after this call; returns it. */
  until<K extends Ev>(type: K, where?: (e: EvOf<K>) => boolean): EvOf<K> {
    let from = this.events.length
    for (;;) {
      for (let k = from; k < this.events.length; k++) {
        const e = this.events[k]
        if (e && e.type === type && (!where || where(e as EvOf<K>))) return e as EvOf<K>
      }
      from = this.events.length
      const d = this.round.peekDeadline()
      if (Number.isNaN(d)) throw new Error(`BeginnerHarness.until: no '${type}' before the round ran out of deadlines`)
      this.advanceTo(d)
    }
  }

  all<K extends Ev>(type: K): EvOf<K>[] {
    return this.events.filter((e): e is EvOf<K> => e.type === type)
  }

  last<K extends Ev>(type: K): EvOf<K> | undefined {
    const l = this.all(type)
    return l[l.length - 1]
  }

  private pull(): void {
    this.events.push(...this.round.drain())
  }
}

/**
 * Consistency checks over a beginner event log; returns violations (empty = consistent). Times never decrease; one
 * roundStart first, at most one roundEnd and nothing after it but a rematch; nerve only moves by the rule numbers
 * (quick slap, double and big slap on Cash, a landed swat on Mango) and never in the lesson; at most one quick slap
 * per exchange; every warning is followed by its swipe (at a duck inside it, or at its end with struck and a hint);
 * the reply opens only at a duck that earns it and a counter falls inside it; the big slap only after
 * beginner.bigAfter perfect ducks in a row (a landed swat resets them); pulses only in a double's or a flurry's chew; every
 * warning as long as its round's (beginnerWarning); every exchange ends once.
 */
export function auditBeginner(events: readonly GameEvent[]): string[] {
  const bad: string[] = []
  let prevT = Number.NEGATIVE_INFINITY
  let nerve = { mango: RULES.nerve, cash: RULES.nerve }
  let ended = false
  let ex = -1
  let quick = 0
  let attack: string | undefined
  let warnMs: number = RULES.warning
  let warn: { t: number; ms: number; swipe: number; held: boolean } | null = null
  let reply: { t: number; ms: number; big: boolean; held: boolean } | null = null
  let dodges = 0
  let open = false
  let lastDodge: Extract<GameEvent, { type: 'dodge' }> | null = null
  const follows = (k: number, type: Ev, t: number): boolean => {
    const n = events[k + 1]
    return !!n && n.type === type && n.t === t
  }
  events.forEach((e, k) => {
    const at = `#${k} ${e.type}@${e.t}`
    if (e.t < prevT) bad.push(`${at}: time goes back from ${prevT}`)
    prevT = Math.max(prevT, e.t)
    if (k === 0 && e.type !== 'roundStart') bad.push(`${at}: first event is not roundStart`)
    if (ended && e.type !== 'rematch') bad.push(`${at}: event after roundEnd`)
    const damage = (who: 'mango' | 'cash', by: number, now: { mango: number; cash: number }): void => {
      const want = { ...nerve, [who]: Math.max(0, nerve[who] - by) }
      if (want.mango !== now.mango || want.cash !== now.cash) bad.push(`${at}: nerve ${JSON.stringify(now)}, expected ${JSON.stringify(want)}`)
      nerve = { ...now }
    }
    switch (e.type) {
      case 'roundStart':
        if (k !== 0) bad.push(`${at}: roundStart not first`)
        warnMs = beginnerWarning(e.rematches ?? 0)
        break
      case 'chewStart':
        if (open) bad.push(`${at}: a chew opens before exchange ${ex} ended`)
        if (e.ex !== ex + 1) bad.push(`${at}: exchange ${e.ex} after ${ex}`)
        ex = e.ex
        quick = 0
        attack = e.attack
        open = true
        break
      case 'quickSlap':
        if (++quick > 1) bad.push(`${at}: a second quick slap in exchange ${ex}`)
        damage('cash', RULES.quick, e.nerve)
        if (!follows(k, 'shield', e.t)) bad.push(`${at}: no shield after the quick slap`)
        break
      case 'pulse':
        if (attack !== 'double' && attack !== 'flurry') bad.push(`${at}: a pulse in a ${attack} exchange`)
        break
      case 'tellStart':
        if (warn) bad.push(`${at}: a warning while another runs`)
        warn = { t: e.t, ms: e.windowMs ?? Number.NaN, swipe: e.swipe ?? 1, held: !!e.held }
        if (!e.held && e.windowMs !== warnMs) bad.push(`${at}: warning ${e.windowMs} ms (this round's is ${warnMs})`)
        break
      case 'dodge':
        lastDodge = e
        if (!warn) bad.push(`${at}: a duck without a warning`)
        else if (!warn.held && !(e.t >= warn.t && e.t < warn.t + warn.ms)) bad.push(`${at}: duck outside its warning`)
        if (!follows(k, 'swat', e.t)) bad.push(`${at}: the paw does not sail over at the duck`)
        if (!e.lesson) dodges++
        warn = null
        break
      case 'swat':
        if (!e.ducked) {
          if (!warn || warn.held || e.t !== warn.t + warn.ms) bad.push(`${at}: a swat lands off its warning's end`)
          if (!follows(k, 'struck', e.t)) bad.push(`${at}: a swat lands without struck`)
          warn = null
        }
        break
      case 'struck':
        damage('mango', RULES.swat, e.nerve)
        if (!follows(k, 'hint', e.t)) bad.push(`${at}: no hint for the point lost`)
        dodges = 0
        break
      case 'reply': {
        if (!e.held && (!lastDodge || !lastDodge.reply || lastDodge.t !== e.t)) bad.push(`${at}: a reply without its duck`)
        if (!e.held && e.ms !== RULES.reply && e.ms !== RULES.replyDouble) bad.push(`${at}: reply ${e.ms} ms`)
        if (!e.held && e.big !== dodges >= RULES.bigAfter) bad.push(`${at}: big ${e.big} after ${dodges} ducks`)
        reply = { t: e.t, ms: e.ms, big: e.big, held: !!e.held }
        break
      }
      case 'doubleSlap':
      case 'bigSlap': {
        if (!reply || (!reply.held && !(e.t >= reply.t && e.t <= reply.t + reply.ms))) bad.push(`${at}: a counter outside the reply`)
        const big = e.type === 'bigSlap'
        if (reply && big !== reply.big) bad.push(`${at}: the reply promised big ${reply.big}`)
        const lesson = e.type === 'doubleSlap' && e.lesson
        damage('cash', lesson ? 0 : big ? RULES.big : RULES.double, e.nerve)
        if (big) dodges = 0
        reply = null
        break
      }
      case 'replyMiss':
        if (!reply || (e.by === 'time' ? e.t !== reply.t + reply.ms : !(e.t >= reply.t && e.t <= reply.t + reply.ms))) bad.push(`${at}: the reply closes off its end`)
        reply = null
        break
      case 'exchangeOver':
        if (!open || e.ex !== ex) bad.push(`${at}: exchange ${e.ex} ends (open ${open}, ${ex})`)
        if (e.nerve.mango !== nerve.mango || e.nerve.cash !== nerve.cash) bad.push(`${at}: nerve ${JSON.stringify(e.nerve)} does not follow`)
        open = false
        warn = null
        break
      case 'roundEnd':
        if (e.nerve.mango !== nerve.mango || e.nerve.cash !== nerve.cash) bad.push(`${at}: final nerve does not follow`)
        if (e.reason === 'ko' && nerve.mango > 0 && nerve.cash > 0) bad.push(`${at}: a KO with both standing`)
        ended = true
        break
      default:
        break
    }
  })
  return bad
}
