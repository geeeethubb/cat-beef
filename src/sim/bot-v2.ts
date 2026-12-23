// Scripted players for beginner (V2) capture plans, the V2 title reel and tests. Presses are scheduled from event
// timestamps (never frame times), so a plan plays the same round at any frame rate whose step is shorter than its
// earliest reaction. Unlike the balance models (players-v2.ts) a script may aim at the planned warning
// (chewStart + durationMs): it is a demo, not a player.
import type { BeginnerAttack } from '../tuning.ts'
import type { BeginnerPlayer } from './beginner-sim.ts'
import { SpamBap } from './players-v2.ts'
import type { BeginnerInput, BeginnerState, GameEvent } from './types.ts'

/** One exchange's presses (ms after the event named in each field). */
export interface V2ExchangePlan {
  /** BAP after chewStart (the quick slap). */
  readonly quickAt?: number
  /** More BAPs after chewStart (into his shield: clacks). */
  readonly extraAt?: readonly number[]
  /** An early DUCK relative to the planned warning (negative: before it). */
  readonly earlyAt?: number
  /** BAP after the guard's shield rises (a clack). */
  readonly shieldAt?: number
  /** DUCK after each warning starts (index 0: the first swipe, 1: the second; the last entry repeats); null or missing: no duck. */
  readonly duckAt?: readonly (number | null)[]
  /** BAP after the warning starts (a whiff), first swipe only. */
  readonly whiffAt?: number
  /** BAP after the first duck of a double (a whiff in the gap). */
  readonly gapBapAt?: number
  /** BAP after the reply opens; null or missing: let it run out. */
  readonly replyAt?: number | null
}

export interface V2Plan {
  /** Round options the plan needs (the driver passes them to the BeginnerRound). */
  readonly lesson?: boolean
  readonly rematches?: number
  readonly attacks?: readonly BeginnerAttack[]
  readonly sleeper?: boolean
  /** Lesson presses after each step starts. */
  readonly lessonAt?: { readonly bap: number; readonly duck: number; readonly reply: number }
  /** Per exchange; the last entry repeats. */
  readonly exchanges: readonly V2ExchangePlan[]
}

const CLEAN: V2ExchangePlan = { quickAt: 360, duckAt: [310, 300], replyAt: 230 }

/** Capture plans and title demos by name (?plan=<name>; classic names keep the classic rules). */
export const V2_PLANS: Readonly<Record<string, V2Plan>> = {
  /** The first-minute lesson, then a clean round: the big slap KOs Cash in the second exchange. */
  lesson: { lesson: true, lessonAt: { bap: 650, duck: 700, reply: 520 }, exchanges: [CLEAN] },
  /**
   * A win with one mistake: a clean exchange, a jumpy early duck with no second duck (the swat lands: too early), then
   * the guard, a clack, the KO slap. Since 8ff159c a fresh duck after an early one dodges, so the mistake is not ducking
   * again. Its attacks are fixed (V3's round one opens swat, double).
   */
  v2win: { attacks: ['swat', 'swat', 'guard'], exchanges: [CLEAN, { earlyAt: -150 }, { quickAt: 380, shieldAt: 420, duckAt: [320], replyAt: 240 }] },
  /** Never ducks: three swats, KO loss. */
  v2loss: { exchanges: [{ quickAt: 420 }] },
  /** Ducks every swipe and never slaps: 6-6 at the buzzer. */
  v2tie: { exchanges: [{ duckAt: [320, 320] }] },
  /** Cash's guard: quick slap, the shield, a BAP into it (clack, the shield hint), the re-chew, the duck and the counter. */
  v2guard: { attacks: ['guard'], exchanges: [{ quickAt: 360, shieldAt: 380, duckAt: [320], replyAt: 240 }] },
  /** Cash's double: the pulses, the first duck (no reply), a BAP in the gap (whiff), the second duck, the wide reply. */
  v2double: { attacks: ['double'], exchanges: [{ quickAt: 360, duckAt: [300, 330], gapBapAt: 160, replyAt: 300 }] },
  /** The big slap: two clean exchanges, the second counter is the big slap (KO). */
  v2big: { attacks: ['swat'], sleeper: true, exchanges: [CLEAN] },
  /**
   * Too early: a duck just before the warning and no second duck, struck with the too-early hint; then clean exchanges.
   * (Before 8ff159c a second duck inside the wobble was refused; now any fresh duck in the warning dodges.)
   */
  v2early: { attacks: ['swat'], exchanges: [{ earlyAt: -120 }, CLEAN] },
  /** An early duck, then a fresh duck as the paw goes back: the dodge (CHECK.md: the second fresh Duck succeeds), then clean. */
  v2retry: { attacks: ['swat'], exchanges: [{ earlyAt: -120, duckAt: [60] }, CLEAN] },
  /** The double's forgiven pulse duck (R3C2-02): a DUCK on the shoulder pump ("Wait for it!", the 'wait' hint), then both swipes ducked and the big slap. */
  v2pulse: { attacks: ['double'], exchanges: [{ earlyAt: -400, duckAt: [300, 330], replyAt: 300 }] },
  /** V3's flurry (round two on; fixed here): three warnings 340 ms apart, each its own tell and a fresh duck; only the third opens the wide reply: the big slap, twice. */
  v3flurry: { attacks: ['flurry'], exchanges: [{ duckAt: [300, 300, 300], replyAt: 300 }] },
}

/** v2spam: mashing BAP every 90-200 ms (seeded), never looking at Cash. */
export const V2_SPAM = 'v2spam'

export function isV2Plan(name: string | null): boolean {
  return !!name && (name in V2_PLANS || name === V2_SPAM)
}

/** The player for a V2 plan name and seed. */
export function v2Player(name: string, seed: number): BeginnerPlayer {
  if (name === V2_SPAM) return new SpamBap(seed, 90, 200, ['bap'])
  return new V2Bot(V2_PLANS[name] ?? V2_PLANS.v2win!)
}

/** Round options a V2 plan needs. */
export function v2PlanOptions(name: string): { lesson: boolean; rematches: number; attacks?: readonly BeginnerAttack[]; sleeper: boolean } {
  const p = V2_PLANS[name]
  return { lesson: !!p?.lesson, rematches: p?.rematches ?? 0, attacks: p?.attacks, sleeper: !!p?.sleeper }
}

interface Act {
  readonly t: number
  readonly kind: 'bap' | 'duck'
  readonly seq: number
}

export class V2Bot implements BeginnerPlayer {
  readonly plan: V2Plan
  private q: Act[] = []
  private seq = 0
  private g = 1
  private ex = 0
  private over = false

  constructor(plan: V2Plan) {
    this.plan = plan
  }

  step(_s: BeginnerState, events: readonly GameEvent[], t: number): BeginnerInput[] {
    for (const e of events) this.observe(e)
    const out: BeginnerInput[] = []
    if (this.over) this.q = []
    while (this.q.length && this.q[0]!.t <= t) {
      const a = this.q.shift()!
      out.push({ kind: a.kind, t: a.t, g: this.g++ })
    }
    return out
  }

  private entry(): V2ExchangePlan {
    const xs = this.plan.exchanges
    return xs[Math.min(Math.max(this.ex, 0), xs.length - 1)] ?? {}
  }

  private push(t: number, kind: 'bap' | 'duck'): void {
    this.q.push({ t, kind, seq: this.seq++ })
    this.q.sort((a, b) => a.t - b.t || a.seq - b.seq)
  }

  private observe(e: GameEvent): void {
    switch (e.type) {
      case 'roundStart':
        this.q = []
        this.over = false
        this.ex = 0
        break
      case 'lessonStep': {
        const l = this.plan.lessonAt ?? { bap: 600, duck: 600, reply: 500 }
        if (e.pad) this.push(e.t + (e.step === 'bap' ? l.bap : e.step === 'duck' ? l.duck : l.reply), e.pad)
        break
      }
      case 'chewStart': {
        this.ex = e.ex
        const p = this.entry()
        if (p.quickAt !== undefined) this.push(e.t + p.quickAt, 'bap')
        for (const x of p.extraAt ?? []) this.push(e.t + x, 'bap')
        if (p.earlyAt !== undefined) this.push(e.t + e.durationMs + p.earlyAt, 'duck')
        break
      }
      case 'shield':
        if (e.cause === 'guard' && this.entry().shieldAt !== undefined) this.push(e.t + this.entry().shieldAt!, 'bap')
        break
      case 'tellStart': {
        if (e.held) break
        const p = this.entry()
        // by the swipe's number (a flurry's third swipe takes the last entry)
        const ds = p.duckAt ?? []
        const d = ds[Math.min((e.nth ?? e.swipe ?? 1) - 1, ds.length - 1)]
        if (typeof d === 'number') this.push(e.t + d, 'duck')
        if ((e.swipe ?? 1) === 1 && p.whiffAt !== undefined) this.push(e.t + p.whiffAt, 'bap')
        break
      }
      case 'dodge':
        if (!e.lesson && e.reply === false && this.entry().gapBapAt !== undefined) this.push(e.t + this.entry().gapBapAt!, 'bap')
        break
      case 'reply': {
        const r = this.entry().replyAt
        if (!e.held && typeof r === 'number') this.push(e.t + r, 'bap')
        break
      }
      case 'roundEnd':
        this.over = true
        break
      default:
        break
    }
  }
}
