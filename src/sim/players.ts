// Human-like player models for balance measurements (src/sim/tools/balance.ts, tests/balance.test.ts). A model only
// reacts to what a player can see or hear: Cash starting to chew, falling silent (the tell), raising his guard,
// the HUD's ring and bar, its own slaps. Never the planned chew length. Reaction and timing noise are seeded, so
// a (model, seed) pair always plays the same round. These are assumptions about people, not people: the balance
// they measure is a starting point for real playtests, never a substitute (fun-loop: never simulate feedback).
import { bap as bapTuning, rules } from '../tuning.ts'
import { GestureRecognizer } from './gestures.ts'
import { Rng } from './rng.ts'
import type { Player } from './simulate.ts'
import type { GameEvent, Input, RoundState } from './types.ts'

/**
 * never: never holds in a chew (dodge and counter only). growl: holds just past the charge, never baps. once: one
 * bap at the start of each exchange's chew, waits out the guard, then growls again if the charge is gone.
 * always: winds up a bap at every chance, guard or not.
 */
export type BapPolicy = 'never' | 'growl' | 'once' | 'always'

export interface HumanModel {
  readonly name: string
  /** Tell reaction (lognormal median ms, log sd); the flick then needs flickMs to cross the 32 px. */
  readonly react: readonly [number, number]
  readonly flickMs: number
  /** Extra tell reaction while the thumb holds a bap (eyes on the bar, not on Cash). */
  readonly busyMs: number
  /** Chance a tell goes unseen. */
  readonly lapse: number
  /** Counter taps: first tap after the dodge, the gap to the second (normal mean, sd). */
  readonly tap1: readonly [number, number]
  readonly tapGap: readonly [number, number]
  /** Finisher: press after the ring opens, hold length (normal). */
  readonly finPress: readonly [number, number]
  readonly finHold: readonly [number, number]
  /** Reaction to Cash starting to chew (or dropping his guard) before a growl or bap press (lognormal). */
  readonly chewReact: readonly [number, number]
  /** A plain growl: hold length (normal), let go once the ring has filled. */
  readonly growlHold: readonly [number, number]
  /** Bap release error around the middle of the gold zone (sd ms). */
  readonly bapSd: number
  readonly policy: BapPolicy
  /** Chance to wind up a bap while Cash's guard is still up (impatience). */
  readonly impatience: number
  /** Chance per chew of jumping the gun: a flick some time into the chew. */
  readonly flinch: number
}

/** Fast, tight, never flinches, waits out the guard. */
export const SKILLED: HumanModel = {
  name: 'skilled',
  react: [220, 0.15],
  flickMs: 45,
  busyMs: 20,
  lapse: 0.005,
  tap1: [90, 20],
  tapGap: [140, 25],
  finPress: [220, 40],
  finHold: [470, 40],
  chewReact: [230, 0.2],
  growlHold: [520, 40],
  bapSd: 30,
  policy: 'once',
  impatience: 0,
  flinch: 0,
}

/** A first-session player who watches Cash: slower, noisier, sometimes impatient or jumpy. */
export const HONEST: HumanModel = {
  name: 'honest',
  react: [270, 0.22],
  flickMs: 55,
  busyMs: 60,
  lapse: 0.02,
  tap1: [120, 45],
  tapGap: [190, 60],
  finPress: [300, 80],
  finHold: [480, 95],
  chewReact: [300, 0.3],
  growlHold: [600, 80],
  bapSd: 60,
  policy: 'once',
  impatience: 0.2,
  flinch: 0.05,
}

/** The honest player who winds up a bap at every chance and never waits for the guard to drop. */
export const ALWAYS_BAP: HumanModel = { ...HONEST, name: 'always-bap', policy: 'always', impatience: 1 }

/** The honest player who only dodges and counters (no growl, no bap). */
export const NEVER_ATTACK: HumanModel = { ...HONEST, name: 'never-attack', policy: 'never' }

/** The honest player of the old game: growls for the charge, never baps. */
export const GROWLER: HumanModel = { ...HONEST, name: 'growler', policy: 'growl' }

/** Lognormal sample from a median and a log sd. */
function logn(rng: Rng, [med, sigma]: readonly [number, number]): number {
  return med * Math.exp(sigma * gauss(rng))
}
function normal(rng: Rng, [mean, sd]: readonly [number, number]): number {
  return mean + sd * gauss(rng)
}
function gauss(rng: Rng): number {
  // Box-Muller from two uniforms (1 - u keeps the log finite)
  const u = 1 - rng.next()
  const v = rng.next()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

type Op = 'down' | 'up' | 'swipe'
interface Act {
  readonly t: number
  readonly op: Op
  readonly hold: number
  readonly seq: number
}

/** The hold length that lets go in the middle of the gold zone: the charge, then the bar to the zone's middle. */
export function bapAimMs(): number {
  return rules.charge + (bapTuning.zoneStartMs + bapTuning.zoneEndMs) / 2
}

/**
 * One human-like player. Decisions are taken on the events a person perceives; each action is scheduled at the
 * perceived moment plus a sampled reaction, so it never depends on the frame grid. One thumb: a press while a hold
 * is down lifts it first, a swipe while holding belongs to the held gesture.
 */
export class Human implements Player {
  readonly model: HumanModel
  private readonly rng: Rng
  private queue: Act[] = []
  private seq = 0
  private holds = 0
  private nextG = 1
  private held: { g: number; hold: number } | null = null
  /** Per exchange (one chew to the next tell): a bap already landed, so the next damage waits for the tell. */
  private landed = false
  private charged = false
  private over = false
  private aim: number

  constructor(model: HumanModel, seed: number, aimMs = bapAimMs()) {
    this.model = model
    this.rng = new Rng(seed).fork(0x68756d61) // "huma"
    this.aim = aimMs
  }

  step(state: RoundState, events: readonly GameEvent[], t: number): Input[] {
    this.charged = state.charged
    for (const e of events) this.observe(e)
    const out: Input[] = []
    if (this.over) {
      this.queue = this.queue.filter((a) => a.op === 'up')
    }
    for (let a = this.queue[0]; a && a.t <= t; a = this.queue[0]) {
      this.queue.shift()
      this.perform(a, out)
    }
    return out
  }

  private observe(e: GameEvent): void {
    const m = this.model
    switch (e.type) {
      case 'roundStart':
        this.queue = []
        this.held = null
        this.landed = false
        this.over = false
        break
      case 'chewStart': {
        const fresh = !this.landed
        if (m.flinch > 0 && this.rng.chance(m.flinch)) this.push(e.t + this.rng.range(350, 1500), 'swipe', 0)
        const press = e.t + logn(this.rng, m.chewReact)
        if (m.policy === 'always' || (m.policy === 'once' && fresh)) this.holdFor(press, this.bapHold())
        else if ((m.policy === 'growl' || m.policy === 'once') && !this.charged) this.holdFor(press, Math.max(410, normal(this.rng, m.growlHold)))
        break
      }
      case 'chewResume':
        // the guard dropped: the rest of the chew (a bap again for 'always', a growl if the bap spent the charge)
        if (m.policy === 'always') this.holdFor(e.t + logn(this.rng, m.chewReact), this.bapHold())
        else if ((m.policy === 'growl' || m.policy === 'once') && !this.charged) this.holdFor(e.t + logn(this.rng, m.chewReact), Math.max(410, normal(this.rng, m.growlHold)))
        break
      case 'guardUp':
        this.landed = true
        if (m.policy === 'always' || this.rng.chance(m.impatience)) this.holdFor(e.t + logn(this.rng, m.chewReact), this.bapHold())
        break
      case 'tellStart': {
        if (this.rng.chance(m.lapse)) break
        const busy = this.held ? m.busyMs : 0
        this.push(e.t + logn(this.rng, m.react) + busy + m.flickMs, 'swipe', 0)
        break
      }
      case 'dodge': {
        const t1 = e.t + Math.max(40, normal(this.rng, m.tap1))
        const t2 = t1 + Math.max(60, normal(this.rng, m.tapGap))
        this.holdFor(t1, 45)
        this.holdFor(t2, 45)
        break
      }
      case 'finisherOpen':
        this.holdFor(e.t + Math.max(60, normal(this.rng, m.finPress)), Math.max(60, normal(this.rng, m.finHold)))
        break
      case 'exchangeEnd':
        // the tell exchange is over: the next chew is a fresh exchange
        this.landed = false
        break
      case 'roundEnd':
        this.over = true
        break
      default:
        break
    }
  }

  private bapHold(): number {
    return Math.max(60, this.aim + this.model.bapSd * gauss(this.rng))
  }

  private holdFor(t: number, ms: number): void {
    const hold = ++this.holds
    this.push(t, 'down', hold)
    this.push(t + Math.max(1, ms), 'up', hold)
  }

  private push(t: number, op: Op, hold: number): void {
    this.queue.push({ t, op, hold, seq: this.seq++ })
    const order: Record<Op, number> = { up: 0, swipe: 1, down: 2 }
    this.queue.sort((a, b) => a.t - b.t || order[a.op] - order[b.op] || a.seq - b.seq)
  }

  private perform(a: Act, out: Input[]): void {
    const held = this.held
    switch (a.op) {
      case 'down': {
        if (this.over) return
        if (held) out.push({ kind: 'release', t: a.t, g: held.g })
        const g = this.nextG++
        this.held = { g, hold: a.hold }
        out.push({ kind: 'press', t: a.t, g })
        break
      }
      case 'up':
        if (held && held.hold === a.hold) {
          out.push({ kind: 'release', t: a.t, g: held.g })
          this.held = null
        }
        break
      case 'swipe':
        if (this.over) return
        out.push({ kind: 'swipe', t: a.t, g: held ? held.g : this.nextG++, left: 48 })
        break
    }
  }
}

/**
 * A thumb that never watches Cash: every `period` ms (±25 ms, seeded) it flicks left through the real recognizer
 * (down, 48 px over 60 ms, up), with optional blind taps after each flick. Holds and lifts are as short as a flick.
 */
export class Masher implements Player {
  private readonly rec = new GestureRecognizer()
  private readonly period: number
  private readonly taps: readonly number[]
  private readonly rng: Rng
  private next = Number.NaN
  private pending: Input[] = []

  constructor(period: number, seed: number, taps: readonly number[] = []) {
    this.period = period
    this.taps = taps
    this.rng = new Rng(seed).fork(0x6d617368) // "mash"
  }

  step(_state: RoundState, events: readonly GameEvent[], t: number): Input[] {
    for (const e of events) if (e.type === 'roundStart' && Number.isNaN(this.next)) this.next = e.t + 50
    while (!Number.isNaN(this.next) && this.next <= t + 1000) {
      const t0 = this.next
      const r = this.rec
      this.pending.push(...r.pointerDown(1, t0, 260, 600), ...r.pointerMove(1, t0 + 30, 236, 600), ...r.pointerMove(1, t0 + 60, 212, 600), ...r.pointerUp(1, t0 + 70, 212, 600))
      for (const dt of this.taps) this.pending.push(...r.pointerDown(1, t0 + 70 + dt, 200, 600), ...r.pointerUp(1, t0 + 110 + dt, 200, 600))
      this.next += this.period + Math.round((this.rng.next() - 0.5) * 50)
    }
    this.pending.sort((a, b) => a.t - b.t)
    const due = this.pending.filter((i) => i.t <= t)
    this.pending = this.pending.filter((i) => i.t > t)
    return due
  }
}

/** Blind chaos: random holds (80-1600 ms), taps and flicks every 150-700 ms, never looking at Cash. */
export class Chaos implements Player {
  private readonly rec = new GestureRecognizer()
  private readonly rng: Rng
  private next = Number.NaN
  private pending: Input[] = []

  constructor(seed: number) {
    this.rng = new Rng(seed).fork(0x63686173) // "chas"
  }

  step(_state: RoundState, events: readonly GameEvent[], t: number): Input[] {
    for (const e of events) if (e.type === 'roundStart' && Number.isNaN(this.next)) this.next = e.t + this.rng.range(50, 400)
    while (!Number.isNaN(this.next) && this.next <= t + 2000) {
      const t0 = this.next
      const r = this.rec
      const k = this.rng.next()
      let end = t0 + 60
      if (k < 0.35) {
        // a flick
        this.pending.push(...r.pointerDown(1, t0, 260, 600), ...r.pointerMove(1, t0 + 30, 236, 600), ...r.pointerMove(1, t0 + 60, 212, 600), ...r.pointerUp(1, t0 + 70, 212, 600))
        end = t0 + 70
      } else if (k < 0.7) {
        // a tap
        this.pending.push(...r.pointerDown(1, t0, 200, 600), ...r.pointerUp(1, t0 + 45, 200, 600))
        end = t0 + 45
      } else {
        // a hold of random length
        const ms = this.rng.range(80, 1600)
        this.pending.push(...r.pointerDown(1, t0, 200, 600), ...r.pointerUp(1, t0 + ms, 200, 600))
        end = t0 + ms
      }
      this.next = end + this.rng.range(150, 700)
    }
    this.pending.sort((a, b) => a.t - b.t)
    const due = this.pending.filter((i) => i.t <= t)
    this.pending = this.pending.filter((i) => i.t > t)
    return due
  }
}
