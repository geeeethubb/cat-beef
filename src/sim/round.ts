// Round controller: the pure, deterministic rules core of one duel (docs/DESIGN.md §3).
//
// Every outcome (dodge success, counter hits, finisher success, charge carry, the finisher offer)
// is decided by exchange() from combat.mjs. This file only sequences phases, measures
// phase-relative times, closes windows by deadline (never by frame) and ends the round on zero
// nerve, so no finisher window opens once the counter alone has emptied Cash's nerve:
//
// * Each input is processed at its own timestamp. input() first runs every deadline before it.
// * advanceTo(t) runs every deadline up to and including t, in time order, however far t is.
// * Equal timestamps: the timeout, then a growl reaching the charge, then a phase start, then
//   inputs, then window closes. Windows are closed intervals: an input stamped exactly at a
//   close time (deadline + graceMs) is still inside, so its outcome is the true-time evaluation.
// * An input stamped before the current phase start (delivered late across a transition) is
//   handled in the current phase: a swipe stamped before tellStart is a pre-swipe, presses,
//   releases and cancels are clamped to the phase start. A late press still holds (and in a
//   chew growls from the chew start), but it is never a counter tap or the finisher press: those
//   must not precede the dodge or the window opening. Nothing already emitted is rewritten.
// * Malformed input is ignored: non-finite timestamps (input, start, advanceTo) and swipes whose
//   distance is not a finite number (exchange() would read a NaN distance as a full dodge).
// * Cash reads the flinch (DESIGN §3.2): a pre-swipe stamped inside the chew resolves nothing and
//   costs no nerve, but the tell only comes once Mango has held still for a fresh irregular chew
//   loop (chewMinMs-chewMaxMs, its own seeded stream) since that flinch. A blind masher never gets a
//   tell; an honest early flick only delays it. Nothing already emitted is rewritten: a pre-swipe
//   delivered after the tell started stays an ignored pre-swipe.
import { exchange } from '../../combat.mjs'
import { round as tuning, rules } from '../tuning.ts'
import { Rng } from './rng.ts'
import type { ExchangeInput, ExchangeResult, GameEvent, Input, Nerve, Outcome, Phase, RoundState } from './types.ts'

const CHEW_SALT = 0x63686577 // "chew"
const SLEEPER_SALT = 0x736c6570 // "slep"
const FLINCH_SALT = 0x666c6e63 // "flnc"

export interface RoundOptions {
  seed: number
  /** Intro length (ms). Default round.introMs; a rematch passes round.rematchIntroMs. */
  introMs?: number
  /** Reveal the sleeper on a win regardless of the RNG (the driver sets it for the first win of a session). */
  forceSleeper?: boolean
  /** Gold Rush unlocked: one tap in the finisher window replaces the held finisher. Default round.rushUnlocked. */
  rush?: boolean
}

/**
 * The planned chew lengths a seed produces, in order: chew k of a round with this seed is always
 * planned to last chewDurations(seed, k + 1)[k] ms, whatever the inputs (the stream is consumed once
 * per chew). Only a flinch (a pre-swipe in the chew) lengthens a chew, from its own stream.
 */
export function chewDurations(seed: number, count: number): number[] {
  const rng = new Rng(seed).fork(CHEW_SALT)
  const out: number[] = []
  for (let k = 0; k < count; k++) out.push(rng.int(tuning.chewMinMs, tuning.chewMaxMs))
  return out
}

const clamp0 = (n: number): number => (n > 0 ? n : 0)

/** Whether a growl of this length banks a charge, as exchange() decides. */
const banks = (growl: number): boolean => exchange({ growl }).charged

interface Deadline {
  readonly t: number
  readonly kind: 'timeout' | 'charge' | 'phase'
  /** Window close: inputs stamped at exactly `t` are processed before it. */
  readonly close: boolean
}

export class Round {
  readonly seed: number
  readonly introMs: number
  readonly forceSleeper: boolean
  readonly rush: boolean

  private readonly chewRng: Rng
  private readonly sleeperRng: Rng
  /** Fresh chew loops after flinches: its own stream, so planned chew lengths never depend on inputs. */
  private readonly flinchRng: Rng
  private queue: GameEvent[] = []

  private phase: Phase = 'idle'
  private phaseStart = Number.NaN
  private now = Number.NEGATIVE_INFINITY
  private ex = 0
  private nerve: Nerve = { mango: tuning.nerve, cash: tuning.nerve }
  private charged = false
  private hold: { g: number; t: number } | null = null
  /** Start of the active growl (overlap of the current hold with this chew), NaN when not growling. */
  private growlStart = Number.NaN
  private chargeChecked = false
  private chewMs = 0
  private chewEnd = Number.NaN
  private clockStart = Number.NaN
  private timeUp = false
  private recoverMs = 0
  private endT = Number.NaN
  private outcome: Outcome | null = null
  private sleeper = false
  private rematchSent = false
  private lastSwipeG = Number.NaN

  // The current exchange.
  private carried = false
  private exStart: Nerve = { mango: tuning.nerve, cash: tuning.nerve }
  /** Longest continuous growl in this chew (a cancelled partial growl is discarded). */
  private growlBest = 0
  private tellStart = Number.NaN
  private swipe: { left: number; dodge: number; g: number } | null = null
  private dodgeT = Number.NaN
  /** New presses in the counter window, ms after the dodge. */
  private taps: number[] = []
  private hits = 0
  private tap2G = Number.NaN
  private openT = Number.NaN
  private pressT = Number.NaN
  private pressG = Number.NaN

  constructor({ seed, introMs = tuning.introMs, forceSleeper = false, rush = tuning.rushUnlocked }: RoundOptions) {
    this.seed = seed
    this.introMs = Number.isFinite(introMs) && introMs > 0 ? introMs : 0
    this.forceSleeper = forceSleeper
    this.rush = rush
    const root = new Rng(seed)
    this.chewRng = root.fork(CHEW_SALT)
    this.sleeperRng = root.fork(SLEEPER_SALT)
    this.flinchRng = root.fork(FLINCH_SALT)
  }

  /** Tap to start: opens the intro at t. Ignored unless idle. */
  start(t: number): void {
    if (this.phase !== 'idle' || !Number.isFinite(t)) return
    if (t > this.now) this.now = t
    this.enter('intro', t)
    this.emit({ type: 'roundStart', t, seed: this.seed, introMs: this.introMs })
  }

  /** Feed one input. Ignored before start(), and when its time (or a swipe's distance) is not finite. */
  input(i: Input): void {
    if (this.phase === 'idle' || !Number.isFinite(i.t)) return
    if (i.kind === 'swipe' && !Number.isFinite(i.left)) return
    if (i.t >= this.now) this.advance(i.t, false)
    // Stamped before the current phase started: delivered late across a transition.
    const late = i.t < this.phaseStart
    const te = late ? this.phaseStart : i.t
    switch (i.kind) {
      case 'press':
        this.onPress(i.g, te, late)
        break
      case 'release':
        this.onRelease(i.g, te)
        break
      case 'cancel':
        this.onCancel(i.g, te)
        break
      case 'swipe':
        this.onSwipe(i.g, i.t, i.left, te)
        break
    }
  }

  /** Run every deadline and transition up to and including t. Ignored unless t is a finite number. */
  advanceTo(t: number): void {
    if (!Number.isFinite(t)) return
    if (this.phase === 'idle') {
      if (t > this.now) this.now = t
      return
    }
    this.advance(t, true)
  }

  /** Time of the next scheduled transition (window close, phase change, charge or timeout), NaN if none. */
  peekDeadline(): number {
    const d = this.nextDeadline()
    return d ? d.t : Number.NaN
  }

  /**
   * Events emitted since the last drain, in emission order. That is time order, except that an
   * input delivered late (stamped before `now`) emits at its own, earlier timestamp.
   */
  drain(): GameEvent[] {
    const out = this.queue
    this.queue = []
    return out
  }

  get state(): RoundState {
    const now = this.now
    const clockEnd = this.phase === 'over' ? this.endT : now
    return {
      phase: this.phase,
      phaseStart: this.phaseStart,
      now: Number.isFinite(now) ? now : Number.NaN,
      ex: this.ex,
      nerve: { ...this.nerve },
      charged: this.charged,
      growlMs: this.growling ? clamp0(Math.min(now, this.chewEnd) - this.growlStart) : 0,
      holding: this.hold !== null,
      chewMs: this.chewMs,
      clockStart: this.clockStart,
      timeLeftMs: Number.isNaN(this.clockStart) ? tuning.durationMs : clamp0(this.clockStart + tuning.durationMs - clockEnd),
      taps: this.hits,
      finisherOpenT: this.openT,
      finisherPressT: this.pressT,
      outcome: this.outcome,
      sleeper: this.sleeper,
      seed: this.seed,
    }
  }

  // ---------------------------------------------------------------- clock

  private get growling(): boolean {
    return !Number.isNaN(this.growlStart)
  }

  private advance(target: number, inclusiveClose: boolean): void {
    for (let guard = 0; ; guard++) {
      if (guard > 100000) throw new Error('Round.advance: no progress')
      const d = this.nextDeadline()
      if (!d || d.t > target || (d.t === target && d.close && !inclusiveClose)) break
      if (d.t > this.now) this.now = d.t
      this.fire(d)
    }
    if (target > this.now) this.now = target
  }

  /** The earliest pending deadline; ties go to the timeout, then the charge, then the phase. */
  private nextDeadline(): Deadline | null {
    const p = this.phase
    if (p === 'idle' || p === 'over') return null
    let best: Deadline | null = null
    if (!this.timeUp && !Number.isNaN(this.clockStart)) {
      best = { t: this.clockStart + tuning.durationMs, kind: 'timeout', close: false }
    }
    if (p === 'chew' && this.growling && !this.charged && !this.chargeChecked) {
      const t = this.growlStart + rules.charge
      if (!best || t < best.t) best = { t, kind: 'charge', close: false }
    }
    const ph = this.phaseDeadline()
    if (ph && (!best || ph.t < best.t)) best = ph
    return best
  }

  private phaseDeadline(): Deadline | null {
    const grace = tuning.graceMs
    switch (this.phase) {
      case 'intro':
        return { t: this.phaseStart + this.introMs, kind: 'phase', close: false }
      case 'chew':
        return { t: this.chewEnd, kind: 'phase', close: false }
      case 'tell':
        return { t: this.tellStart + rules.dodge + grace, kind: 'phase', close: true }
      case 'counter':
        return { t: this.dodgeT + rules.counter + grace, kind: 'phase', close: true }
      case 'finisher':
        return { t: this.openT + rules.open + grace, kind: 'phase', close: true }
      case 'recover':
        return { t: this.phaseStart + this.recoverMs, kind: 'phase', close: false }
      default:
        return null
    }
  }

  private fire(d: Deadline): void {
    if (d.kind === 'timeout') return this.onTimeout(d.t)
    if (d.kind === 'charge') return this.onCharge(d.t)
    switch (this.phase) {
      case 'intro':
      case 'recover':
        return this.startChew(d.t)
      case 'chew':
        return this.startTell(d.t)
      case 'tell':
        return this.strike(d.t, false)
      case 'counter':
        return this.endCounter(d.t)
      case 'finisher':
        return this.expireFinisher(d.t)
      default:
        return
    }
  }

  // ---------------------------------------------------------------- phases

  private enter(phase: Phase, t: number): void {
    this.phase = phase
    this.phaseStart = t
  }

  private emit(e: GameEvent): void {
    this.queue.push(e)
  }

  private startChew(t: number): void {
    if (Number.isNaN(this.clockStart)) this.clockStart = t
    else this.ex += 1
    this.carried = this.charged
    this.exStart = { ...this.nerve }
    this.growlBest = 0
    this.tellStart = Number.NaN
    this.swipe = null
    this.dodgeT = Number.NaN
    this.taps = []
    this.hits = 0
    this.tap2G = Number.NaN
    this.openT = Number.NaN
    this.pressT = Number.NaN
    this.pressG = Number.NaN
    this.chewMs = this.chewRng.int(tuning.chewMinMs, tuning.chewMaxMs)
    this.chewEnd = t + this.chewMs
    this.enter('chew', t)
    this.emit({ type: 'chewStart', t, ex: this.ex, durationMs: this.chewMs })
    // A hold that started during intro/recover growls from chew start.
    if (this.hold) this.startGrowl(t)
  }

  private startTell(t: number): void {
    if (this.growling) this.stopGrowl(t, 'tell')
    this.tellStart = t
    this.enter('tell', t)
    this.emit({ type: 'tellStart', t, ex: this.ex })
  }

  private startGrowl(t: number): void {
    this.growlStart = t
    this.chargeChecked = false
    this.emit({ type: 'growlStart', t })
  }

  private stopGrowl(t: number, reason: 'release' | 'cancel' | 'tell'): void {
    const growl = t - this.growlStart
    this.growlStart = Number.NaN
    // A cancel discards the partial growl. A charge that already banked stays banked.
    if (reason !== 'cancel') {
      this.growlBest = Math.max(this.growlBest, growl)
      if (!this.charged && banks(growl)) this.bank(t, growl)
    }
    this.emit({ type: 'growlStop', t, reason })
  }

  /**
   * This deadline is the growl's 400 ms mark itself. Re-deriving the hold as t − growlStart is not
   * safe: on the fractional driver clock growlStart + 400 can round down (just below a power of
   * two), giving 399.99999999999994. So exchange() is asked about the mark, not the difference.
   */
  private onCharge(t: number): void {
    this.chargeChecked = true
    if (!this.charged && banks(rules.charge)) this.bank(t, rules.charge)
  }

  private bank(t: number, growl: number): void {
    this.charged = true
    this.growlBest = Math.max(this.growlBest, growl)
    this.emit({ type: 'charged', t })
  }

  /** Mango is hit: no swipe by the close, or a swipe exchange() rejects (late or short). */
  private strike(t: number, late: boolean): void {
    const input = this.baseInput()
    const result = exchange(input)
    this.apply(result)
    this.emit({ type: 'struck', t, late, nerve: { ...this.nerve } })
    this.endExchange(t, input, result, tuning.recoverHitMs)
  }

  /**
   * Whether the finisher window opens: exchange() offers it (a perfect finisher at the window
   * opening would deal more) and Cash still has nerve for it to take. When the two counter taps
   * already empty Cash's nerve, the round ends on zero at the second tap (DESIGN §3.4, §3.5).
   */
  private finisherOffered(base: ExchangeInput): boolean {
    const cashAfter = (r: ExchangeResult): number => clamp0(this.exStart.cash - r.dealt)
    return cashAfter(exchange({ ...base, rush: true, special: 0 })) < cashAfter(exchange(base))
  }

  /** At the second counted tap, or at dodge + counter + grace. */
  private endCounter(t: number): void {
    const base = this.baseInput()
    if (this.finisherOffered(base)) {
      this.openT = t
      this.enter('finisher', t)
      this.emit({ type: 'finisherOpen', t })
      return
    }
    const result = exchange(base)
    this.apply(result)
    this.endExchange(t, base, result, tuning.recoverCounterMs)
  }

  private resolveFinisher(t: number, base: ExchangeInput, input: ExchangeInput, heldMs: number): void {
    const result = exchange(input)
    const success = result.dealt > exchange(base).dealt
    this.apply(result)
    this.emit({ type: 'finisherRelease', t, heldMs, success })
    this.endExchange(t, input, result, tuning.recoverFinisherMs)
  }

  /** The finisher window closed without a release. No press keeps the charge (exchange() decides). */
  private expireFinisher(t: number): void {
    const base = this.baseInput()
    const input: ExchangeInput = Number.isNaN(this.pressT) ? base : { ...base, press: this.pressT - this.openT }
    const result = exchange(input)
    this.apply(result)
    this.emit({ type: 'finisherExpire', t, pressed: !result.charged })
    this.endExchange(t, input, result, tuning.recoverFinisherMs)
  }

  private apply(result: ExchangeResult): void {
    this.nerve = {
      mango: clamp0(this.exStart.mango - result.taken),
      cash: clamp0(this.exStart.cash - result.dealt),
    }
    this.charged = result.charged
  }

  private endExchange(t: number, input: ExchangeInput, result: ExchangeResult, recoverMs: number): void {
    this.emit({ type: 'exchangeEnd', t, ex: this.ex, input, result: { ...result }, nerve: { ...this.nerve } })
    if (this.nerve.mango <= 0 || this.nerve.cash <= 0) this.endRound(t, 'ko')
    else if (this.timeUp) this.endRound(t, 'timeout')
    else {
      this.recoverMs = recoverMs
      this.enter('recover', t)
    }
  }

  /** Clock out: ends now in chew/recover/intro; in tell/counter/finisher the exchange finishes first. */
  private onTimeout(t: number): void {
    this.timeUp = true
    this.emit({ type: 'timeUp', t })
    if (this.phase === 'chew' || this.phase === 'recover' || this.phase === 'intro') this.endRound(t, 'timeout')
  }

  private endRound(t: number, reason: 'ko' | 'timeout'): void {
    if (this.growling) {
      this.growlStart = Number.NaN
      this.emit({ type: 'growlStop', t, reason: 'cancel' })
    }
    const { mango, cash } = this.nerve
    const outcome: Outcome = mango > cash ? 'win' : mango < cash ? 'loss' : 'tie'
    this.outcome = outcome
    // The sleeper has its own stream, so drawing it never shifts chew timings.
    this.sleeper = outcome === 'win' && (this.forceSleeper || this.sleeperRng.chance(tuning.sleeperChance))
    this.endT = t
    this.enter('over', t)
    this.emit({ type: 'roundEnd', t, outcome, reason, sleeper: this.sleeper, nerve: { ...this.nerve } })
  }

  /** The exchange record so far, with phase-relative times, as passed to exchange(). */
  private baseInput(): ExchangeInput {
    const input: ExchangeInput = { charged: this.carried, growl: this.growlBest }
    if (this.swipe) {
      input.left = this.swipe.left
      input.dodge = this.swipe.dodge
    }
    if (!Number.isNaN(this.dodgeT)) input.taps = [...this.taps]
    if (this.rush) input.rush = true
    return input
  }

  // ---------------------------------------------------------------- inputs

  /** `late`: stamped before the current phase started (t is then clamped to the phase start). */
  private onPress(g: number, t: number, late: boolean): void {
    if (this.hold) {
      if (this.hold.g === g) return
      // A new press while another is held means its release was lost: end that hold first.
      this.onRelease(this.hold.g, t)
    }
    this.hold = { g, t }
    switch (this.phase) {
      case 'chew':
        // Growl is the overlap of the hold with the chew, so a late press growls from chew start.
        this.startGrowl(t)
        break
      case 'counter':
        // A tap needs 0 <= t - dodge (DESIGN §3.3): a press stamped before the dodge only holds.
        if (!late) this.counterPress(g, t)
        break
      case 'finisher':
        // The finisher press is a new press after the window opens, never one stamped before it.
        if (!late) this.finisherPress(g, t)
        break
      case 'over':
        if (!this.rematchSent && t >= this.endT + tuning.resultLockMs) {
          this.rematchSent = true
          this.emit({ type: 'rematch', t })
        }
        break
      default:
        break
    }
  }

  private onRelease(g: number, te: number): void {
    const hold = this.hold
    if (!hold || hold.g !== g) return
    const t = Math.max(te, hold.t)
    this.hold = null
    if (this.growling) this.stopGrowl(t, 'release')
    else if (this.phase === 'finisher' && g === this.pressG) {
      const base = this.baseInput()
      const input: ExchangeInput = { ...base, press: this.pressT - this.openT, release: t - this.openT }
      this.resolveFinisher(t, base, input, t - this.pressT)
    }
  }

  /** Cancel (pointercancel, lost capture, pause, blur): the hold and any finisher press are discarded. */
  private onCancel(g: number, te: number): void {
    const hold = this.hold
    if (!hold || hold.g !== g) return
    const t = Math.max(te, hold.t)
    this.hold = null
    if (this.growling) this.stopGrowl(t, 'cancel')
    else if (this.phase === 'finisher' && g === this.pressG) {
      this.pressT = Number.NaN
      this.pressG = Number.NaN
    }
  }

  private onSwipe(g: number, t: number, left: number, te: number): void {
    // One swipe per gesture, also enforced here for non-recognizer sources.
    if (this.phase === 'over' || g === this.lastSwipeG) return
    this.lastSwipeG = g
    if (this.phase !== 'tell' || t < this.tellStart) {
      this.emit({ type: 'preSwipe', t: te })
      // Stamped inside the chew (not delivered late across its start): Cash reads the flinch.
      if (this.phase === 'chew' && t >= this.phaseStart) this.readFlinch(t)
      return
    }
    // Evaluated with the true timestamp: a swipe inside the grace fails as late.
    const dodge = t - this.tellStart
    this.swipe = { left, dodge, g }
    if (exchange(this.baseInput()).taken === 0) {
      this.dodgeT = t
      this.enter('counter', t)
      this.emit({ type: 'dodge', t, dodgeMs: dodge })
    } else {
      this.strike(t, dodge > rules.dodge)
    }
  }

  /**
   * Cash reads a flinch at `t` (in the chew): he keeps chewing until Mango has held still for a fresh
   * irregular chew loop. The tell moves to t + loop when that is later than it was; it never comes
   * sooner. One draw per flinch from the flinch stream, so replays of the same inputs agree.
   */
  private readFlinch(t: number): void {
    const loopMs = this.flinchRng.int(tuning.chewMinMs, tuning.chewMaxMs)
    if (!(t + loopMs > this.chewEnd)) return
    this.chewEnd = t + loopMs
    this.chewMs = this.chewEnd - this.phaseStart
    this.emit({ type: 'chewExtend', t, ex: this.ex, loopMs })
  }

  /** A new press in the counter window. Never the swipe gesture's own press or release. */
  private counterPress(g: number, t: number): void {
    const swipe = this.swipe
    if (!swipe || g === swipe.g) return
    this.taps.push(t - this.dodgeT)
    const hits = exchange({ left: swipe.left, dodge: swipe.dodge, taps: this.taps }).dealt
    if (hits <= this.hits) return
    this.hits = hits
    // Displayed nerve drops at the slap; exchangeEnd re-derives it from exchange() and agrees.
    this.nerve = { ...this.nerve, cash: clamp0(this.exStart.cash - hits) }
    this.emit({ type: 'counterTap', t, n: hits === 1 ? 1 : 2 })
    if (hits >= 2) {
      this.tap2G = g
      this.endCounter(t)
    }
  }

  /** The first new press after the window opens (the second tap's own press does not count). */
  private finisherPress(g: number, t: number): void {
    if (!Number.isNaN(this.pressT) || g === this.tap2G) return
    this.pressT = t
    this.pressG = g
    this.emit({ type: 'finisherPress', t })
    if (this.rush) {
      const base = this.baseInput()
      this.resolveFinisher(t, base, { ...base, special: t - this.openT }, 0)
    }
  }
}
