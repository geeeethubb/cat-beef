// Player models for the beginner duel (V2) balance measurements (src/sim/tools/balance-v2.ts,
// tests/beginner-balance.test.ts). A model only reacts to what a player can see: Cash starting to chew, his shield,
// his shoulder pulses, the paw pulling back (the warning), the paw stuck in the air (the reply), its own slaps. Never
// the planned chew length or the attack Cash has picked. Reactions and errors are seeded, so a (model, seed) pair
// always plays the same round, and every press is stamped at a perceived moment plus a sampled delay (never a frame
// time). These are assumptions about people, not people: never present them as players or kids.
import { Rng } from './rng.ts'
import type { BeginnerPlayer } from './beginner-sim.ts'
import type { BeginnerInput, BeginnerState, GameEvent } from './types.ts'

export interface V2Model {
  readonly name: string
  /** Reaction to the warning (lognormal: median ms, log sd) and the chance a warning goes unseen. */
  readonly react: readonly [number, number]
  readonly lapse: number
  /** Chance of hitting BAP in the warning instead (a panic whiff), then ducking after a second reaction. */
  readonly panic: number
  /** Chance per chew of going for the quick slap, and the reaction to Cash starting to chew (lognormal). */
  readonly quick: number
  readonly chewReact: readonly [number, number]
  /** After a quick slap, chance of one to three extra excited baps (into his shield). */
  readonly extra: number
  /** Chance per chew of jumping the gun: a DUCK 500-1700 ms into the chew. */
  readonly early: number
  /** Chance of bapping his raised shield during the guard (impatience). */
  readonly shieldBap: number
  /** Chance of reading the double's two shoulder pulses; unread, chance of bapping after the first duck. */
  readonly pulseRead: number
  readonly confuse: number
  /** Chance of answering the reply, and the reaction to the paw stuck in the air (lognormal). */
  readonly reply: number
  readonly replyReact: readonly [number, number]
}

/**
 * A first-session player who watches Cash: a choice reaction of about a third of a second to the paw pulling back,
 * occasional misses, impatience and jumpiness, mostly reads the double's pulses.
 */
export const HONEST_V2: V2Model = {
  name: 'honest',
  react: [340, 0.25],
  lapse: 0.03,
  panic: 0.04,
  quick: 0.9,
  chewReact: [380, 0.3],
  extra: 0.15,
  early: 0.07,
  shieldBap: 0.2,
  pulseRead: 0.75,
  confuse: 0.6,
  reply: 0.97,
  replyReact: [320, 0.25],
}

/**
 * A weaker beginner: slower and noisier reactions (half a second), misses more warnings, mashes after a slap, jumps
 * the gun, bats at the shield, rarely reads the pulses and sometimes forgets the reply.
 */
export const BEGINNER_V2: V2Model = {
  name: 'beginner',
  react: [520, 0.35],
  lapse: 0.12,
  panic: 0.12,
  quick: 0.7,
  chewReact: [560, 0.4],
  extra: 0.45,
  early: 0.2,
  shieldBap: 0.5,
  pulseRead: 0.3,
  confuse: 0.85,
  reply: 0.8,
  replyReact: [480, 0.35],
}

/**
 * A first-session player who copies the lesson's three steps literally (CatBeef-V2 first-minute skill: learning by
 * imitation): BAP when Cash starts chewing (the lesson's first, free bap), DUCK when the paw goes back, BAP when the
 * paw is stuck in the air. Honest-speed reactions, no jumping the gun, no extra baps; it never reads the shoulder
 * stamps, so after the first duck of a double (or a flurry) it baps as the lesson taught (a whiff in the gap).
 */
export const IMITATION_V2: V2Model = {
  name: 'imitation',
  react: [380, 0.25],
  lapse: 0.04,
  panic: 0,
  quick: 1,
  chewReact: [420, 0.3],
  extra: 0,
  early: 0,
  shieldBap: 0.5,
  pulseRead: 0,
  confuse: 1,
  reply: 1,
  replyReact: [380, 0.25],
}

function gauss(rng: Rng): number {
  const u = 1 - rng.next()
  const v = rng.next()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}
/** Lognormal sample from a median and a log sd, at least 60 ms (a press is never quicker than the eye). */
function logn(rng: Rng, [med, sigma]: readonly [number, number]): number {
  return Math.max(60, med * Math.exp(sigma * gauss(rng)))
}

interface Act {
  readonly t: number
  readonly kind: 'bap' | 'duck'
  readonly seq: number
}

/** Presses scheduled ahead in time order; step() releases those due. */
class PressQueue {
  private q: Act[] = []
  private seq = 0
  private g = 1
  over = false

  push(t: number, kind: 'bap' | 'duck'): void {
    this.q.push({ t, kind, seq: this.seq++ })
    this.q.sort((a, b) => a.t - b.t || a.seq - b.seq)
  }

  clear(): void {
    this.q = []
  }

  due(t: number): BeginnerInput[] {
    const out: BeginnerInput[] = []
    if (this.over) {
      this.q = []
      return out
    }
    while (this.q.length && this.q[0]!.t <= t) {
      const a = this.q.shift()!
      out.push({ kind: a.kind, t: a.t, g: this.g++ })
    }
    return out
  }
}

/** One human-like player model reacting to what it sees. */
export class V2Human implements BeginnerPlayer {
  readonly model: V2Model
  private readonly rng: Rng
  private readonly q = new PressQueue()
  private pulsed = false
  private pulseRead = false

  constructor(model: V2Model, seed: number) {
    this.model = model
    this.rng = new Rng(seed).fork(0x76326875) // "v2hu"
  }

  step(_state: BeginnerState, events: readonly GameEvent[], t: number): BeginnerInput[] {
    for (const e of events) this.observe(e)
    return this.q.due(t)
  }

  private observe(e: GameEvent): void {
    const m = this.model
    const r = this.rng
    switch (e.type) {
      case 'roundStart':
        this.q.clear()
        this.q.over = false
        break
      case 'lessonStep':
        // the lesson waits for the pad that lights: press it after a reaction (a beginner may need a moment longer)
        if (e.pad) this.q.push(e.t + logn(r, e.pad === 'duck' ? m.react : m.chewReact) + (r.chance(m.lapse) ? 900 : 0), e.pad)
        break
      case 'chewStart':
        this.pulsed = false
        this.pulseRead = false
        if (r.chance(m.quick)) {
          const t1 = e.t + logn(r, m.chewReact)
          this.q.push(t1, 'bap')
          if (r.chance(m.extra)) {
            const n = r.int(1, 3)
            for (let k = 1; k <= n; k++) this.q.push(t1 + k * r.range(140, 320), 'bap')
          }
        }
        if (r.chance(m.early)) this.q.push(e.t + r.range(500, 1700), 'duck')
        break
      case 'shield':
        if (e.cause === 'guard' && r.chance(m.shieldBap)) this.q.push(e.t + logn(r, m.chewReact), 'bap')
        break
      case 'pulse':
        if (!this.pulsed) {
          this.pulsed = true
          this.pulseRead = r.chance(m.pulseRead)
        }
        break
      case 'tellStart': {
        if (e.held || r.chance(m.lapse)) break
        const seen = e.t + logn(r, m.react)
        if (r.chance(m.panic)) {
          this.q.push(seen, 'bap')
          this.q.push(seen + logn(r, m.react), 'duck')
        } else this.q.push(seen, 'duck')
        break
      }
      case 'dodge':
        // the first duck of a double opens no reply: an unread double looks like the single swat's
        if (!e.lesson && e.reply === false && !this.pulseRead && r.chance(m.confuse)) this.q.push(e.t + logn(r, m.replyReact), 'bap')
        break
      case 'reply':
        if (!e.held && r.chance(m.reply)) this.q.push(e.t + logn(r, m.replyReact), 'bap')
        break
      case 'roundEnd':
        this.q.over = true
        break
      default:
        break
    }
  }
}

/** Mashes BAP every lo-hi ms from the round start, never looking at Cash. */
export class SpamBap implements BeginnerPlayer {
  private readonly rng: Rng
  private readonly q = new PressQueue()
  private next = Number.NaN
  private readonly lo: number
  private readonly hi: number
  private readonly kinds: readonly ('bap' | 'duck')[]

  constructor(seed: number, lo = 90, hi = 200, kinds: readonly ('bap' | 'duck')[] = ['bap']) {
    this.rng = new Rng(seed).fork(0x73706d62) // "spmb"
    this.lo = lo
    this.hi = hi
    this.kinds = kinds
  }

  step(_s: BeginnerState, events: readonly GameEvent[], t: number): BeginnerInput[] {
    for (const e of events) {
      if (e.type === 'roundStart' && Number.isNaN(this.next)) this.next = e.t + this.rng.range(50, 300)
      if (e.type === 'roundEnd') this.q.over = true
    }
    while (!this.q.over && !Number.isNaN(this.next) && this.next <= t + 1000) {
      const kind = this.kinds.length === 1 ? this.kinds[0]! : this.kinds[this.rng.int(0, this.kinds.length - 1)]!
      this.q.push(this.next, kind)
      this.next += this.rng.range(this.lo, this.hi)
    }
    return this.q.due(t)
  }
}

export const spamBap = (seed: number): BeginnerPlayer => new SpamBap(seed, 90, 200, ['bap'])
export const spamDuck = (seed: number): BeginnerPlayer => new SpamBap(seed, 90, 200, ['duck'])
export const spamBoth = (seed: number): BeginnerPlayer => new SpamBap(seed, 70, 180, ['bap', 'duck'])
/** Random taps on either pad every 150-900 ms. */
export const randomTaps = (seed: number): BeginnerPlayer => new SpamBap(seed, 150, 900, ['bap', 'duck'])
/** Slower random taps on either pad every 400-1400 ms (a calmer thumb, still not watching Cash). */
export const randomSlow = (seed: number): BeginnerPlayer => new SpamBap(seed, 400, 1400, ['bap', 'duck'])

/** Never touches anything. */
export const noInput = (): BeginnerPlayer => ({ step: () => [] })

/** A blind rhythm (R3-01): DUCK every `per` ms from `off` after the round starts, BAP `q` ms after each (0: none). */
export interface Rhythm {
  readonly per: number
  readonly off: number
  readonly q: number
  /** Timing jitter (Gaussian sd, ms) on every press. */
  readonly sd: number
}

/**
 * Presses on a fixed rhythm that never looks at Cash: a metronome thumb, or a duck-then-bap alternation. The
 * regression gate for the phase locks R3 found (a duck every 600-850 ms made Mango untouchable; a duck every
 * 1200 ms with a BAP 600 ms later won 19 of 20).
 */
export class BlindRhythm implements BeginnerPlayer {
  private readonly rng: Rng
  private readonly q = new PressQueue()
  private next = Number.NaN
  private start = Number.NaN
  private readonly r: Rhythm

  constructor(seed: number, r: Rhythm) {
    this.rng = new Rng(seed).fork(0x626c6e64 + r.per * 31 + r.off * 7 + r.q * 3 + r.sd) // "blnd"
    this.r = r
  }

  private jitter(): number {
    if (!this.r.sd) return 0
    const u = this.rng.range(0, 1)
    const v = this.rng.range(0, 1)
    return this.r.sd * Math.sqrt(-2 * Math.log(1 - u)) * Math.cos(2 * Math.PI * v)
  }

  step(_s: BeginnerState, events: readonly GameEvent[], t: number): BeginnerInput[] {
    for (const e of events) {
      if (e.type === 'roundStart' && Number.isNaN(this.next)) {
        this.start = e.t
        this.next = e.t + this.r.off
      }
      if (e.type === 'roundEnd') this.q.over = true
    }
    while (!this.q.over && !Number.isNaN(this.next) && this.next <= t + 1000) {
      const d = Math.max(this.start + 1, this.next + this.jitter())
      this.q.push(d, 'duck')
      if (this.r.q) this.q.push(d + this.r.q + this.jitter(), 'bap')
      this.next += this.r.per
    }
    return this.q.due(t)
  }
}

/** The blind-rhythm grid the balance tool (--blind) and the gate (tests/beginner-balance.test.ts) play. */
export function blindGrid(pers: readonly number[], offs = [100, 700], qs = [0, 300, 600, 900], sds = [0, 40, 80]): Rhythm[] {
  const out: Rhythm[] = []
  for (const per of pers) for (const off of offs) for (const q of qs) for (const sd of sds) out.push({ per, off, q, sd })
  return out
}

/**
 * Watches the chew only: one BAP after Cash starts chewing (the quick slap), never a DUCK. Attacks first and
 * ignores every attack: a probe for "wins by trading hits".
 */
export class BapPerChew implements BeginnerPlayer {
  private readonly rng: Rng
  private readonly q = new PressQueue()

  constructor(seed: number) {
    this.rng = new Rng(seed).fork(0x62706368) // "bpch"
  }

  step(_s: BeginnerState, events: readonly GameEvent[], t: number): BeginnerInput[] {
    for (const e of events) {
      if (e.type === 'chewStart') this.q.push(e.t + logn(this.rng, [350, 0.25]), 'bap')
      if (e.type === 'roundEnd') this.q.over = true
    }
    return this.q.due(t)
  }
}

/**
 * A sharp player (R1-07, review cycle 2's probe): reacts in 200 ms to every warning and every reply and quick-slaps
 * 200 ms into every chew and re-chew, never early, never mashing. The fastest clean KO a reader can play.
 */
export class SharpV2 implements BeginnerPlayer {
  private readonly q = new PressQueue()

  step(_s: BeginnerState, events: readonly GameEvent[], t: number): BeginnerInput[] {
    for (const e of events) {
      if (e.type === 'roundStart') this.q.over = false
      else if (e.type === 'roundEnd') this.q.over = true
      else if ((e.type === 'tellStart' || e.type === 'reply') && !e.held) this.q.push(e.t + 200, e.type === 'tellStart' ? 'duck' : 'bap')
      else if (e.type === 'chewStart' || e.type === 'chewResume') this.q.push(e.t + 200, 'bap')
    }
    return this.q.due(t)
  }
}

/** The models the balance tool and tests measure, by name. */
export const V2_MODELS: Readonly<Record<string, (seed: number) => BeginnerPlayer>> = {
  honest: (s) => new V2Human(HONEST_V2, s),
  imitation: (s) => new V2Human(IMITATION_V2, s),
  beginner: (s) => new V2Human(BEGINNER_V2, s),
  'spam-bap': spamBap,
  'spam-duck': spamDuck,
  'spam-both': spamBoth,
  random: randomTaps,
  'random-slow': randomSlow,
  'no-input': noInput,
  'bap-per-chew': (s) => new BapPerChew(s),
  sharp: () => new SharpV2(),
}
