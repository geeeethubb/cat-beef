// Deterministic scripted player for attract mode, captures and tests. It emits semantic Inputs
// (no pointers) scheduled from event timestamps, never from frame times, so a run is identical at
// any frame rate whose step is shorter than its earliest reaction (growlAt, default 40 ms) and than
// the gap between a flinch and the next action aimed at the tell.
//
// Scheduling: on chewStart it plans the whole exchange (growl, flinch, swipe, taps) from the chew
// start and the announced chew length; on finisherOpen it plans the finisher. When Cash reads a
// flinch (chewExtend) the tell moves, and the swipe and taps still pending re-aim at the new tell
// (a tap hold that already went down keeps its release). One thumb: a press while another is held
// lifts the held one first; a swipe while holding belongs to the held gesture.
import { rules } from '../tuning.ts'
import type { GameEvent, Input, RoundState } from './types.ts'

export interface FinisherPlan {
  /** Press time, ms after finisherOpen. */
  readonly pressAt: number
  /** Hold length (ms); release = pressAt + holdMs. */
  readonly holdMs: number
}

/** One exchange's actions. */
export interface ExchangePlan {
  /** Growl hold start, ms after chewStart (default 40). */
  readonly growlAt?: number
  /** Growl hold length (ms). Omit for no growl. */
  readonly growlMs?: number
  /**
   * A flinch, ms after chewStart: a swipe during the chew (the held gesture's, if one is held). Cash
   * reads it and keeps chewing (the tell moves); the swipe and taps below re-aim at the new tell.
   */
  readonly flinchAt?: number
  /**
   * Swipe time, ms after tellStart. null or omitted = never dodge; negative = a pre-swipe before the
   * tell announced at chewStart (a flinch: the tell moves and the taps re-aim, the swipe is spent).
   */
  readonly swipeAt?: number | null
  /** Swipe distance in CSS px (default 48). */
  readonly swipePx?: number
  /** Tap press times, ms after the planned dodge (tellStart + swipeAt; tellStart when there is no swipe). */
  readonly taps?: readonly number[]
  /** Finisher press, relative to finisherOpen. */
  readonly finisher?: FinisherPlan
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
 * Attract loop. Exchange 0: growl 520 ms (banks), then swipe 60 ms after the dodge window, so Mango
 * eats the slap and flinches late (struck at the close, then a preSwipe). Exchange 1 carries the
 * charge: dodge at 180, taps at +70 and +230, finisher press +240 held 470 ms: KO win.
 */
export const ATTRACT: Plan = [
  { growlMs: 520, swipeAt: rules.dodge + 60 },
  { growlMs: 500, swipeAt: 180, taps: [70, 230], finisher: { pressAt: 240, holdMs: 470 } },
]

/** A clean first exchange: growl, dodge, double counter, perfect finisher: 4 damage, KO. */
export const CLEAN_KO: Plan = [{ growlMs: 450, swipeAt: 150, taps: [80, 210], finisher: { pressAt: 200, holdMs: 420 } }]

/** Never dodges: struck every exchange, KO loss. */
export const LOSS: Plan = [{ swipeAt: null }]

/**
 * Struck once, lands one counter tap once, then dodges without countering until the clock runs out:
 * 3-3 at timeout for any seed (the timeout lands in a neutral exchange whatever the chew lengths).
 */
export const TIE: Plan = [{ swipeAt: null }, { swipeAt: 150, taps: [90] }, { swipeAt: 160 }]

/**
 * Jumps the gun and mashes: a pre-swipe 90 ms before every announced tell and taps all around it.
 * Cash reads each flinch and keeps chewing; the taps still pending follow the tell he moves, the
 * swipe is spent. Never dodges and never banks a charge, so it loses by KO: restraint is what wins.
 */
export const SPAM: Plan = [{ swipeAt: -90, taps: [-300, -230, -160, -100, -20, 50, 120, 190, 260, 330, 400] }]

/**
 * The attract demo of Cash reading a flinch: a growl, then Mango flinches early (1 s into the
 * chew). Cash smirks and keeps chewing a fresh loop; Mango holds still, dodges the real tell, lands
 * both counter slaps and the finisher: KO in one exchange.
 */
export const FLINCH: Plan = [{ growlMs: 480, flinchAt: 1000, swipeAt: 170, taps: [80, 240], finisher: { pressAt: 220, holdMs: 450 } }]

type Op = 'up' | 'swipe' | 'down'
const ORDER: Readonly<Record<Op, number>> = { up: 0, swipe: 1, down: 2 }

interface Action {
  readonly t: number
  readonly op: Op
  readonly seq: number
  /** Hold token linking a down to its up. */
  readonly hold: number
  readonly left: number
  /** Aimed at the tell of this exchange (re-aimed when Cash moves it), or -1. */
  readonly aim: number
}

export class Bot {
  readonly plan: Plan
  private readonly tapMs: number
  private nextG: number
  private seq = 0
  private holds = 0
  private ex = 0
  /** The tell the pending actions of exchange `ex` are aimed at. */
  private tellT = Number.NaN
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
        break
      case 'chewStart':
        this.ex = e.ex
        this.tellT = e.t + e.durationMs
        this.planExchange(e.t, this.tellT, this.entry(e.ex))
        break
      case 'chewExtend':
        if (e.ex === this.ex) this.reaim(e.t + e.loopMs)
        break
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

  private planExchange(chewT: number, tellT: number, p: ExchangePlan | undefined): void {
    if (!p) return
    if (p.growlMs !== undefined && p.growlMs > 0) this.holdFor(chewT + (p.growlAt ?? 40), p.growlMs)
    if (typeof p.flinchAt === 'number') this.push(chewT + p.flinchAt, 'swipe', 0, p.swipePx ?? 48)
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

  /**
   * Cash read a flinch and moved the tell: every pending action aimed at it moves by the same amount.
   * A tap whose press already went down keeps its release, so a tap never turns into a long hold.
   */
  private reaim(tellT: number): void {
    const dt = tellT - this.tellT
    this.tellT = tellT
    if (!(dt > 0)) return
    const aim = this.ex
    const pendingDown = new Set(this.queue.filter((a) => a.op === 'down').map((a) => a.hold))
    this.queue = this.queue.map((a) => (a.aim === aim && (a.op !== 'up' || pendingDown.has(a.hold)) ? { ...a, t: a.t + dt } : a))
    this.sortQueue()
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
