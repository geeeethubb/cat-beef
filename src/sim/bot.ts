// Deterministic scripted player for attract mode, captures and tests. It emits semantic Inputs
// (no pointers) scheduled from event timestamps, never from frame times, so a run is identical at
// any frame rate whose step is shorter than its earliest reaction (growlAt, default 40 ms).
//
// Scheduling: on chewStart it plans the whole exchange (growl or bap hold, flinch, swipe, taps) from
// the chew start and the announced chew length; on the first guardUp of an exchange the hold it makes
// into Cash's guard; on finisherOpen the finisher. A bap or a flinch moves or cancels the tell: the
// swipe and taps still pending for it are dropped (a tap hold that already went down keeps its
// release), and re-aimed at the new tell when the chew resumes after the guard.
// One thumb: a press while another is held lifts the held one first; a swipe while holding belongs
// to the held gesture.
import { bap as bapTuning, rules } from '../tuning.ts'
import type { GameEvent, Input, RoundState } from './types.ts'

export interface FinisherPlan {
  /** Press time, ms after finisherOpen. */
  readonly pressAt: number
  /** Hold length (ms); release = pressAt + holdMs. */
  readonly holdMs: number
}

/** A hold made into Cash's guard: press `at` ms after guardUp, held `ms`. */
export interface GuardPlan {
  readonly at: number
  readonly ms: number
}

/**
 * The hold that lets go in the middle of the gold zone: the charge mark, then the bar to the zone's middle (770 ms
 * at the current rules). Shorter than rules.charge + zoneStartMs is a growl that keeps the charge.
 */
export const BAP_HOLD = rules.charge + (bapTuning.zoneStartMs + bapTuning.zoneEndMs) / 2

/** One exchange's actions. */
export interface ExchangePlan {
  /** Growl hold start, ms after chewStart (default 40). */
  readonly growlAt?: number
  /**
   * Hold length (ms). Omit for no hold. Below rules.charge + bap.zoneStartMs it is a growl (the charge banks at
   * rules.charge and stays); inside the gold zone it baps (BAP_HOLD); held past the bar it whiffs.
   */
  readonly growlMs?: number
  /** A flinch, ms after chewStart: a swipe during the chew (the held gesture's, if one is held). Cash's cheap shot follows. */
  readonly flinchAt?: number
  /**
   * Swipe time, ms after tellStart. null or omitted = never dodge; negative = a pre-swipe before the
   * tell announced at chewStart (a flinch when it lands inside the chew: no tell follows).
   */
  readonly swipeAt?: number | null
  /** Swipe distance in CSS px (default 48). */
  readonly swipePx?: number
  /** Tap press times, ms after the planned dodge (tellStart + swipeAt; tellStart when there is no swipe). */
  readonly taps?: readonly number[]
  /** Finisher press, relative to finisherOpen. */
  readonly finisher?: FinisherPlan
  /** After this exchange's bap lands: one hold into Cash's raised guard (released in the zone: blocked). */
  readonly guardHold?: GuardPlan
}

/** Per-exchange actions: exchange k uses plan[k]; the last entry repeats for later exchanges. */
export type Plan = readonly ExchangePlan[]

export interface BotOptions {
  /** Tap hold length (ms, default 45). */
  tapMs?: number
  /** First gesture id (default 1). */
  firstG?: number
}

/**
 * Attract loop: both sides of the bap, then the exchange, in one chew. A bap in the gold zone lands (Cash 3) and
 * his paw comes up; Mango winds up another one straight into it: BLOCKED, and Cash's cheap shot (Mango 3) with
 * the paw up again. When he chews on, the tell: dodge at 180, taps at +70 and +230, the kept charge's finisher
 * press +240 held 470 ms: KO win.
 */
export const ATTRACT: Plan = [
  { growlMs: BAP_HOLD, guardHold: { at: 60, ms: BAP_HOLD }, swipeAt: 180, taps: [70, 230], finisher: { pressAt: 240, holdMs: 470 } },
]

/** A clean first exchange: growl (let go before the gold zone), dodge, double counter, perfect finisher: 4 damage, KO. */
export const CLEAN_KO: Plan = [{ growlMs: 450, swipeAt: 150, taps: [80, 210], finisher: { pressAt: 200, holdMs: 420 } }]

/** Never dodges: struck every exchange, KO loss. */
export const LOSS: Plan = [{ swipeAt: null }]

/**
 * Struck once, lands one counter tap once, then dodges without countering until the clock runs out:
 * 3-3 at timeout for any seed (the timeout lands in a neutral exchange whatever the chew lengths).
 */
export const TIE: Plan = [{ swipeAt: null }, { swipeAt: 150, taps: [90] }, { swipeAt: 160 }]

/**
 * Jumps the gun and mashes: a pre-swipe 90 ms before every announced tell and taps all around it. Cash reads
 * each flinch and cheap-shots him (the taps still pending for that tell are dropped), so no tell ever comes:
 * never a dodge, never a charge, a KO loss on four cheap shots. Restraint is what wins.
 */
export const SPAM: Plan = [{ swipeAt: -90, taps: [-300, -230, -160, -100, -20, 50, 120, 190, 260, 330, 400] }]

/**
 * The attract demo of Cash reading a flinch: a growl, then Mango flinches early (1 s into the chew) and Cash's
 * cheap shot catches him (Mango 3). Next chew Mango holds still, dodges the real tell, lands both counter slaps
 * and the finisher: KO.
 */
export const FLINCH: Plan = [{ growlMs: 480, flinchAt: 1000 }, { swipeAt: 170, taps: [80, 240], finisher: { pressAt: 220, holdMs: 450 } }]

/**
 * A late bap: Mango holds past the gold zone (released 60 ms after it) and WHIFFS; Cash's cheap shot catches him
 * (Mango 3), the charge stays. Next chew: dodge, both counter slaps and the finisher: KO.
 */
export const WHIFF: Plan = [
  { growlMs: rules.charge + bapTuning.zoneEndMs + 60 },
  { swipeAt: 170, taps: [80, 240], finisher: { pressAt: 220, holdMs: 450 } },
]

/** Two counter exchanges without a charge (Cash 2, then 1), then a bap in the gold zone empties his nerve: a bap KO. */
export const BAP_KO: Plan = [{ swipeAt: 150, taps: [80, 210] }, { swipeAt: 150, taps: [90] }, { growlMs: BAP_HOLD }]

type Op = 'up' | 'swipe' | 'down'
const ORDER: Readonly<Record<Op, number>> = { up: 0, swipe: 1, down: 2 }

interface Action {
  readonly t: number
  readonly op: Op
  readonly seq: number
  /** Hold token linking a down to its up. */
  readonly hold: number
  readonly left: number
  /** Aimed at the tell of this exchange (dropped when a bap or a flinch cancels it), or -1. */
  readonly aim: number
}

export class Bot {
  readonly plan: Plan
  private readonly tapMs: number
  private nextG: number
  private seq = 0
  private holds = 0
  private ex = 0
  /** The exchange whose guard hold was already planned (one per exchange), or -1. */
  private guardEx = -1
  private queue: Action[] = []
  private held: { g: number; hold: number } | null = null

  constructor(plan: Plan, { tapMs = 45, firstG = 1 }: BotOptions = {}) {
    this.plan = plan
    this.tapMs = tapMs
    this.nextG = firstG
  }

  /** Feed the events drained since the last step; returns the inputs due at or before t, in time order. */
  step(state: RoundState, events: readonly GameEvent[], t: number): Input[] {
    for (const e of events) this.observe(e)
    if (state.phase === 'over') this.dropPresses()
    const out: Input[] = []
    for (let a = this.queue[0]; a && a.t <= t; a = this.queue[0]) {
      this.queue.shift()
      this.perform(a, out)
    }
    return out
  }

  private entry(ex: number): ExchangePlan | undefined {
    return this.plan[Math.min(Math.max(ex, 0), this.plan.length - 1)]
  }

  private observe(e: GameEvent): void {
    switch (e.type) {
      case 'roundStart':
        this.queue = []
        this.held = null
        this.ex = 0
        this.guardEx = -1
        break
      case 'chewStart': {
        this.ex = e.ex
        const p = this.entry(e.ex)
        if (p?.growlMs !== undefined && p.growlMs > 0) this.holdFor(e.t + (p.growlAt ?? 40), p.growlMs)
        if (typeof p?.flinchAt === 'number') this.push(e.t + p.flinchAt, 'swipe', 0, p.swipePx ?? 48)
        this.planTell(e.t + e.durationMs, p)
        break
      }
      case 'chewResume':
        this.planTell(e.t + e.durationMs, this.entry(e.ex))
        break
      case 'bap':
      case 'flinch':
        // the tell moves (a landed bap) or never comes (a cheap shot): nothing aimed at it happens
        this.dropAimed(this.ex)
        break
      case 'guardUp': {
        const gh = this.entry(this.ex)?.guardHold
        if (gh && this.guardEx !== this.ex) {
          this.guardEx = this.ex
          this.holdFor(e.t + gh.at, gh.ms)
        }
        break
      }
      case 'finisherOpen': {
        const f = this.entry(this.ex)?.finisher
        if (f) this.holdFor(e.t + f.pressAt, f.holdMs)
        break
      }
      case 'roundEnd':
        this.dropPresses()
        break
      default:
        break
    }
  }

  /** The swipe and taps aimed at the tell expected at tellT. */
  private planTell(tellT: number, p: ExchangePlan | undefined): void {
    if (!p) return
    const aim = this.ex
    const swipeAt = typeof p.swipeAt === 'number' ? p.swipeAt : null
    if (swipeAt !== null) this.push(tellT + swipeAt, 'swipe', 0, p.swipePx ?? 48, aim)
    const base = tellT + (swipeAt ?? 0)
    const taps = [...(p.taps ?? [])].sort((a, b) => a - b)
    taps.forEach((at, k) => {
      const next = taps[k + 1]
      this.holdFor(base + at, next === undefined ? this.tapMs : Math.min(this.tapMs, next - at), aim)
    })
  }

  /** Drop every pending action aimed at exchange `aim`; a tap whose press already went down keeps its release. */
  private dropAimed(aim: number): void {
    const pendingDown = new Set(this.queue.filter((a) => a.op === 'down').map((a) => a.hold))
    this.queue = this.queue.filter((a) => a.aim !== aim || (a.op === 'up' && !pendingDown.has(a.hold)))
  }

  private holdFor(t: number, ms: number, aim = -1): void {
    const hold = ++this.holds
    this.push(t, 'down', hold, 0, aim)
    this.push(t + Math.max(1, ms), 'up', hold, 0, aim)
  }

  private push(t: number, op: Op, hold: number, left: number, aim = -1): void {
    this.queue.push({ t, op, seq: this.seq++, hold, left, aim })
    this.sortQueue()
  }

  private sortQueue(): void {
    this.queue.sort((a, b) => a.t - b.t || ORDER[a.op] - ORDER[b.op] || a.seq - b.seq)
  }

  /** After the round ends only pending releases are still sent (no rematch, no flinches). */
  private dropPresses(): void {
    this.queue = this.queue.filter((a) => a.op === 'up')
  }

  private perform(a: Action, out: Input[]): void {
    const held = this.held
    switch (a.op) {
      case 'down': {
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
        out.push({ kind: 'swipe', t: a.t, g: held ? held.g : this.nextG++, left: a.left })
        break
    }
  }
}
