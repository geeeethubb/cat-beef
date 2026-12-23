// Beginner round (V2 default): the pure, deterministic rules core of the two-verb duel (GAME.md "Beginner rules
// (V2 default)", CatBeef-V2/PLAY.md, docs/DESIGN.md §6). BAP and DUCK fire on press. What every press comes to is
// decided by beginnerMove() from combat.mjs (the rule numbers live there, the beats in src/tuning.ts `beginner`); this
// file only sequences phases, keeps the clock and closes windows by deadline, never by frame:
//
// * The driver surface is Round's: start(t), input(i), advanceTo(t), peekDeadline(), drain(), state. Each input is
//   processed at its own timestamp (input() first runs every deadline before it); advanceTo(t) runs every deadline up
//   to and including t, in time order, except a window closing at exactly t (the reply's close), which waits for
//   the next frame or press after t; settle(t) runs that one too (scripted tests). peekClose() names the next deadline a late-delivered press could still
//   change (the chew's end, the warning's end, the reply's close), for the browser's late-input hold.
// * Equal timestamps: the timeout, then a phase deadline (the chew ends, the swat lands: a DUCK stamped exactly at the
//   warning's end is too late, the lab's 2250), then inputs, then the reply's close (a BAP stamped exactly at the
//   close still counts, the lab's 2450). An input stamped before the current phase started (delivered late across a
//   transition) is handled in the current phase at its start; nothing already emitted is rewritten.
// * Off balance affects attacks only. Every fresh duck is eligible during a warning (8ff159c, Zuyu's rule: DUCK
//   always responds; a successful duck clears attack recovery). A repeated duck in reply neither scores twice nor
//   cancels the counter. No press ever lengthens a recovery (V3, decided for Zuyu: spamming may win). The big slap
//   needs perfect ducks in a row: a landed swat resets the count.
// * Multi-swipe attacks: a double swipes twice, a flurry three times, each swipe with its own full warning; only the
//   last duck opens the reply. Events say swipe 1 (the first) or 2 (a follow-up) and nth/of (which swipe of how many).
// * Cash's schedule (swat, guard, double) and every chew length are seeded per seed and round index (rematches),
//   each from its own stream, so inputs never shift them.
import { beginner as RULES, beginnerMove, beginnerWarning } from '../../combat.mjs'
import type { BeginnerMoveContext, BeginnerOutcome } from '../../combat.mjs'
import { beginner as T } from '../tuning.ts'
import type { BeginnerAttack } from '../tuning.ts'
import { Rng } from './rng.ts'
import type { AnyInput, BeginnerPhase, BeginnerState, GameEvent, HintId, LessonStep, Nerve, Outcome, WhiffAt } from './types.ts'

const CHEW_SALT = 0x63686577 // "chew"
const SLEEPER_SALT = 0x736c6570 // "slep"
const PLAN_SALT = 0x706c616e // "plan"
const OPENING_SALT = 0x6f70656e // "open"
const RECHEW_SALT = 0x72636877 // "rchw"
const POUNCE_SALT = 0x706f6e63 // "ponc"
const RECOVER_SALT = 0x72637672 // "rcvr"
const RETALIATE_SALT = 0x7274616c // "rtal"

export interface BeginnerOptions {
  seed: number
  /** Intro length (ms). Default beginner.introMs; a rematch passes beginner.rematchIntroMs. */
  introMs?: number
  /** Reveal the sleeper on a win regardless of the RNG (the driver sets it for the first-encounter round). */
  forceSleeper?: boolean
  /** Run the first-minute lesson before the real round (fresh visit, Help > Practice). */
  lesson?: boolean
  /** Round index: rematches played this session (0 = the first round). Picks Cash's schedule and chew range. */
  rematches?: number
  /** Tests and capture plans: Cash's attack per exchange (the last entry repeats) instead of the seeded schedule. */
  attacks?: readonly BeginnerAttack[]
}

const pick = <X>(list: readonly X[], k: number): X => list[Math.min(Math.max(0, k), list.length - 1)]!
const roundIx = (r: number | undefined): number => (Number.isFinite(r) ? Math.max(0, Math.floor(r!)) : 0)

/** The chew range (ms) of a round index. */
export function chewRange(rematches: number): readonly [number, number] {
  return pick(T.chewMs, roundIx(rematches))
}

/** The planned lengths of the fresh chews a seed produces in a round index, in order (re-chews draw elsewhere). */
export function beginnerChews(seed: number, rematches: number, count: number): number[] {
  const rng = new Rng(seed).fork(CHEW_SALT)
  const [lo, hi] = chewRange(rematches)
  const out: number[] = []
  for (let k = 0; k < count; k++) out.push(rng.int(lo, hi))
  return out
}

/** Cash's attack schedule for a seed and round index: the taught opening, then shuffled bags. */
export class AttackPlan {
  private readonly rng: Rng
  private readonly list: BeginnerAttack[]
  private readonly bag: readonly BeginnerAttack[]

  constructor(seed: number, rematches: number, fixed?: readonly BeginnerAttack[]) {
    const r = roundIx(rematches)
    this.rng = new Rng(seed).fork(PLAN_SALT + r)
    this.bag = fixed && fixed.length ? [] : pick(T.bag, r)
    this.list = fixed && fixed.length ? [...fixed] : [...pick(T.opening, r)]
    if (!(fixed && fixed.length) && pick(T.openingShuffled, r)) shuffle(this.list, new Rng(seed).fork(OPENING_SALT + r))
  }

  at(ex: number): BeginnerAttack {
    if (!this.bag.length) return pick(this.list, ex)
    while (this.list.length <= ex) this.list.push(...shuffle([...this.bag], this.rng))
    return this.list[ex]!
  }
}

/** Fisher-Yates in place on a seeded stream. */
function shuffle<X>(b: X[], rng: Rng): X[] {
  for (let i = b.length - 1; i > 0; i--) {
    const j = rng.int(0, i)
    const x = b[i]!
    b[i] = b[j]!
    b[j] = x
  }
  return b
}

/** The first `count` attacks of a seed and round index. */
export function beginnerAttacks(seed: number, rematches: number, count: number): BeginnerAttack[] {
  const plan = new AttackPlan(seed, rematches)
  return Array.from({ length: count }, (_, k) => plan.at(k))
}

const clamp0 = (n: number): number => (n > 0 ? n : 0)

/** Swipes in an attack: a double two, a flurry three, anything else one. */
export const swipesOf = (a: BeginnerAttack | null): 1 | 2 | 3 => (a === 'flurry' ? 3 : a === 'double' ? 2 : 1)

interface Deadline {
  readonly t: number
  readonly kind: 'timeout' | 'phase' | 'pulse'
  /** Window close: inputs stamped at exactly `t` are processed before it. */
  readonly close: boolean
}

type OffCause = 'early' | 'whiff' | 'clack' | 'pulse'

export class BeginnerRound {
  readonly controls = 'beginner' as const
  readonly seed: number
  readonly introMs: number
  readonly forceSleeper: boolean
  readonly lesson: boolean
  readonly rematches: number
  /** The warning's length in this round (beginnerWarning(rematches)). */
  readonly warnMs: number

  private readonly chewRng: Rng
  private readonly rechewRng: Rng
  private readonly pounceRng: Rng
  private readonly recoverRng: Rng
  private readonly retaliateRng: Rng
  private readonly sleeperRng: Rng
  private readonly plan: AttackPlan
  private queue: GameEvent[] = []

  private phase: BeginnerPhase = 'idle'
  private phaseStart = Number.NaN
  private now = Number.NEGATIVE_INFINITY
  private ex = -1
  private attack: BeginnerAttack | null = null
  private nerve: Nerve = { mango: RULES.nerve, cash: RULES.nerve }
  private clockStart = Number.NaN
  private timeUp = false
  private endT = Number.NaN
  private outcome: Outcome | null = null
  private sleeper = false
  private rematchSent = false
  private lastG = Number.NaN

  // lesson
  private step: LessonStep | null = null
  private lessonBapT = Number.NaN
  private lessonSlapT = Number.NaN

  // the current exchange
  private chewMs = 0
  private chewEnd = Number.NaN
  private rechewed = false
  /** He pounced on a flinch behind his guard: the shield drops straight into the warning (no re-chew). */
  private pounced = false
  private pulses = 0
  private shieldUp = false
  private shieldEnd = Number.NaN
  private jabbed = false
  /** Which swipe of the current attack the warning or gap belongs to (1-3; 0 outside them). */
  private swipe: 0 | 1 | 2 | 3 = 0
  private warnStart = Number.NaN
  private warnEnd = Number.NaN
  private gapEnd = Number.NaN
  private replyStart = Number.NaN
  private replyMs = 0
  private replyBig = false
  private recoverEnd = Number.NaN
  private warnNote: HintId | null = null
  private clackHinted = false
  private waitHinted = false
  private dealt = 0
  private taken = 0

  // Mango
  private offUntil = Number.NEGATIVE_INFINITY
  private offCause: OffCause | null = null
  /** Perfect ducks in a row: a landed swat resets it, the big slap uses it up. */
  private dodges = 0
  /** Mango pressed while Cash recovered: Cash opens his next chew behind his shield. */
  private wary = false

  constructor({ seed, introMs = T.introMs, forceSleeper = false, lesson = false, rematches = 0, attacks }: BeginnerOptions) {
    this.seed = seed
    this.introMs = Number.isFinite(introMs) && introMs > 0 ? introMs : 0
    this.forceSleeper = forceSleeper
    this.lesson = lesson
    this.rematches = roundIx(rematches)
    this.warnMs = beginnerWarning(this.rematches)
    const root = new Rng(seed)
    this.chewRng = root.fork(CHEW_SALT)
    this.rechewRng = root.fork(RECHEW_SALT)
    this.pounceRng = root.fork(POUNCE_SALT)
    this.recoverRng = root.fork(RECOVER_SALT)
    this.retaliateRng = root.fork(RETALIATE_SALT)
    this.sleeperRng = root.fork(SLEEPER_SALT)
    this.plan = new AttackPlan(seed, this.rematches, attacks)
  }

  /** Tap to start: the intro opens at t (with the lesson, its first step opens with it). Ignored unless idle. */
  start(t: number): void {
    if (this.phase !== 'idle' || !Number.isFinite(t)) return
    if (t > this.now) this.now = t
    this.emit({ type: 'roundStart', t, seed: this.seed, introMs: this.introMs, controls: 'beginner', lesson: this.lesson, rematches: this.rematches })
    if (this.lesson) this.lessonStep(t, 'bap', 'bap', 'lessonBap')
    else this.enter('intro', t)
  }

  /** Feed one input. Only 'bap' and 'duck' count; ignored before start() and when its time is not finite. */
  input(i: AnyInput): void {
    if (this.phase === 'idle' || !Number.isFinite(i.t)) return
    if (i.kind !== 'bap' && i.kind !== 'duck') return
    // one press is one press: a duplicate delivery of the same press id changes nothing
    if (i.g === this.lastG) return
    this.lastG = i.g
    if (i.t >= this.now) this.advance(i.t, false)
    const te = i.t < this.phaseStart ? this.phaseStart : i.t
    // he saw that: a press while Cash recovers (between exchanges) makes him chew his next chew behind his shield
    if (this.phase === 'recover') this.wary = true
    if (i.kind === 'bap') this.onBap(te)
    else this.onDuck(te)
  }

  /**
   * A frame at t: run every deadline and transition up to and including t, except a window that closes at exactly t
   * (the reply's close): that one waits for the next frame or press after t, so a press stamped at that same ms and
   * delivered after this frame is still judged inside it (R3-02: a BAP at exactly the close counts in the browser
   * as in the lab). Ignored unless t is a finite number.
   */
  advanceTo(t: number): void {
    this.advanceThrough(t, false)
  }

  /**
   * Run every deadline up to and including t, a window closing at exactly t included: scripted tests stepping from
   * deadline to deadline (BeginnerHarness). Frame-driven drivers use advanceTo.
   */
  settle(t: number): void {
    this.advanceThrough(t, true)
  }

  private advanceThrough(t: number, inclusiveClose: boolean): void {
    if (!Number.isFinite(t)) return
    if (this.phase === 'idle') {
      if (t > this.now) this.now = t
      return
    }
    this.advance(t, inclusiveClose)
  }

  /** Time of the next scheduled transition, NaN if none (the lesson's held steps wait for input). */
  peekDeadline(): number {
    const d = this.nextDeadline()
    return d ? d.t : Number.NaN
  }

  /**
   * The next deadline when it is one a press stamped before it but delivered after it would resolve differently
   * (the chew's end: a quick slap or a whiff; the warning's end: a perfect duck or the swat; the reply's close: the
   * counter or nothing), NaN otherwise. The browser's late-input hold waits just short of it (src/game/pacing.ts).
   */
  peekClose(): number {
    const d = this.nextDeadline()
    if (!d || d.kind !== 'phase') return Number.NaN
    const p = this.phase
    return p === 'chew' || p === 'warning' || p === 'reply' ? d.t : Number.NaN
  }

  /** Events emitted since the last drain, in emission order (time order). */
  drain(): GameEvent[] {
    const out = this.queue
    this.queue = []
    return out
  }

  get state(): BeginnerState {
    const now = this.now
    const clockEnd = this.phase === 'over' ? this.endT : now
    return {
      controls: 'beginner',
      phase: this.phase,
      phaseStart: this.phaseStart,
      now: Number.isFinite(now) ? now : Number.NaN,
      ex: this.ex,
      attack: this.attack,
      swipe: this.swipe === 0 ? 0 : this.swipe === 1 ? 1 : 2,
      nth: this.swipe,
      nerve: { ...this.nerve },
      clockStart: this.clockStart,
      timeLeftMs: Number.isNaN(this.clockStart) ? RULES.roundMs : clamp0(this.clockStart + RULES.roundMs - clockEnd),
      lesson: this.step,
      offBalanceUntil: this.offUntil,
      shield: this.shieldUp,
      jabbed: this.jabbed,
      dodges: this.dodges,
      bigReady: this.dodges >= RULES.bigAfter,
      warningEndT: this.phase === 'warning' ? this.warnEnd : Number.NaN,
      replyEndT: this.phase === 'reply' ? this.replyStart + this.replyMs : Number.NaN,
      rematches: this.rematches,
      outcome: this.outcome,
      sleeper: this.sleeper,
      seed: this.seed,
    }
  }

  // ---------------------------------------------------------------- clock

  private advance(target: number, inclusiveClose: boolean): void {
    for (let guard = 0; ; guard++) {
      if (guard > 100000) throw new Error('BeginnerRound.advance: no progress')
      const d = this.nextDeadline()
      if (!d || d.t > target || (d.t === target && d.close && !inclusiveClose)) break
      if (d.t > this.now) this.now = d.t
      this.fire(d)
    }
    if (target > this.now) this.now = target
  }

  /** The earliest pending deadline; ties go to the timeout, then the pulse, then the phase. */
  private nextDeadline(): Deadline | null {
    const p = this.phase
    if (p === 'idle' || p === 'over') return null
    let best: Deadline | null = null
    const take = (d: Deadline | null): void => {
      if (d && (!best || d.t < best.t)) best = d
    }
    if (!this.timeUp && !Number.isNaN(this.clockStart)) take({ t: this.clockStart + RULES.roundMs, kind: 'timeout', close: false })
    if (p === 'chew' && this.multi() && !this.rechewed && this.pulses < 2) {
      take({ t: Math.max(this.phaseStart, this.chewEnd - T.pulseLeadMs[this.pulses]!), kind: 'pulse', close: false })
    }
    take(this.phaseDeadline())
    return best
  }

  private phaseDeadline(): Deadline | null {
    const at = (t: number, close = false): Deadline => ({ t, kind: 'phase', close })
    switch (this.phase) {
      case 'intro':
        return at(this.phaseStart + this.introMs)
      case 'lessonBap':
        return at(Number.isNaN(this.lessonBapT) ? this.phaseStart + this.introMs + T.lesson.idleMs : this.lessonBapT + T.lesson.bapBeatMs)
      case 'lessonReply':
        return Number.isNaN(this.lessonSlapT) ? null : at(this.lessonSlapT + T.lesson.replyBeatMs)
      case 'chew':
        return at(this.chewEnd)
      case 'shield':
        return at(this.shieldEnd)
      case 'warning':
        return at(this.warnEnd)
      case 'gap':
        return at(this.gapEnd)
      case 'reply':
        return at(this.replyStart + this.replyMs, true)
      case 'recover':
        return at(this.recoverEnd)
      default:
        return null
    }
  }

  private fire(d: Deadline): void {
    if (d.kind === 'timeout') return this.onTimeout(d.t)
    if (d.kind === 'pulse') {
      this.pulses += 1
      this.emit({ type: 'pulse', t: d.t, ex: this.ex, n: this.pulses === 1 ? 1 : 2 })
      return
    }
    switch (this.phase) {
      case 'intro':
        return this.startChew(d.t)
      case 'lessonBap':
        this.lessonStep(d.t, 'duck', 'duck', 'lessonDuck')
        this.emit({ type: 'tellStart', t: d.t, ex: -1, windowMs: Number.NaN, swipe: 1, double: false, held: true })
        return
      case 'lessonReply':
        this.step = null
        this.emit({ type: 'lessonStep', t: d.t, step: 'done', pad: null })
        return this.startChew(d.t)
      case 'chew':
        return this.attack === 'guard' && !this.rechewed ? this.raiseGuard(d.t) : this.startWarning(d.t, 1)
      case 'shield':
        return this.pounced ? this.startWarning(d.t, 1) : this.rechew(d.t)
      case 'warning':
        return this.swatLands(d.t)
      case 'gap':
        return this.startWarning(d.t, this.swipe === 2 ? 3 : 2)
      case 'reply':
        this.emit({ type: 'replyMiss', t: d.t, ex: this.ex, by: 'time' })
        return this.endExchange(d.t, T.recoverMissMs)
      case 'recover':
        return this.startChew(d.t)
      default:
        return
    }
  }

  // ---------------------------------------------------------------- phases

  private enter(phase: BeginnerPhase, t: number): void {
    this.phase = phase
    this.phaseStart = t
  }

  private emit(e: GameEvent): void {
    this.queue.push(e)
  }

  private lessonStep(t: number, step: LessonStep, pad: 'bap' | 'duck' | null, phase: BeginnerPhase): void {
    this.step = step
    this.enter(phase, t)
    this.emit({ type: 'lessonStep', t, step, pad })
  }

  /** A fresh chew opens an exchange (the round clock starts at the first one). */
  private startChew(t: number): void {
    if (Number.isNaN(this.clockStart)) this.clockStart = t
    this.ex += 1
    this.attack = this.plan.at(this.ex)
    this.jabbed = false
    this.shieldUp = false
    this.rechewed = false
    this.pounced = false
    this.pulses = 0
    this.swipe = 0
    this.warnNote = null
    this.clackHinted = false
    this.waitHinted = false
    this.dealt = 0
    this.taken = 0
    const [lo, hi] = chewRange(this.rematches)
    this.chewMs = this.chewRng.int(lo, hi)
    this.chewEnd = t + this.chewMs
    this.enter('chew', t)
    this.emit({ type: 'chewStart', t, ex: this.ex, durationMs: this.chewMs, attack: this.attack })
    if (this.wary) {
      // Mango swung (or ducked) while he recovered: no quick slap this chew, a bap into it clacks
      this.wary = false
      this.shieldUp = true
      this.emit({ type: 'shield', t, ex: this.ex, cause: 'flinch', ms: this.chewMs })
    }
  }

  /** The guard choice: the forward shield instead of attacking (it may already be up from a quick slap). */
  private raiseGuard(t: number): void {
    this.shieldUp = true
    this.shieldEnd = t + RULES.shield
    this.enter('shield', t)
    this.emit({ type: 'shield', t, ex: this.ex, cause: 'guard', ms: RULES.shield })
  }

  /** After the guard he chews again (same exchange), then attacks. A quick slap's shield stays up through it. */
  private rechew(t: number): void {
    this.rechewed = true
    if (!this.jabbed) {
      this.shieldUp = false
      this.emit({ type: 'shieldDown', t, ex: this.ex })
    }
    this.chewMs = this.rechewRng.int(T.rechewMs[0], T.rechewMs[1])
    this.chewEnd = t + this.chewMs
    this.enter('chew', t)
    this.emit({ type: 'chewResume', t, ex: this.ex, durationMs: this.chewMs })
  }

  /** A double or a flurry: more than one swipe, announced by the two shoulder stamps (pulses). */
  private multi(): boolean {
    return swipesOf(this.attack) > 1
  }

  private startWarning(t: number, nth: 1 | 2 | 3): void {
    if (this.shieldUp) {
      this.shieldUp = false
      this.emit({ type: 'shieldDown', t, ex: this.ex })
    }
    this.swipe = nth
    this.warnStart = t
    this.warnEnd = t + this.warnMs
    // still wobbling from an early duck as the paw pulls back: that is what a hit now would be about (still down from
    // a duck on the double's pulse beat: wait for the swoosh)
    this.warnNote = t < this.offUntil && this.offCause === 'early' ? 'too-early' : t < this.offUntil && this.offCause === 'pulse' ? 'wait' : null
    this.enter('warning', t)
    const of = swipesOf(this.attack)
    this.emit({ type: 'tellStart', t, ex: this.ex, windowMs: this.warnMs, swipe: nth === 1 ? 1 : 2, double: of > 1, nth, of })
  }

  /** No duck by the warning's end: the swat lands. */
  private swatLands(t: number): void {
    const nth = this.swipe === 0 ? 1 : this.swipe
    const swipe = nth === 1 ? 1 : 2
    const of = swipesOf(this.attack)
    this.emit({ type: 'swat', t, ex: this.ex, swipe, ducked: false, nth, of })
    this.nerve = { ...this.nerve, mango: clamp0(this.nerve.mango - RULES.swat) }
    this.taken += RULES.swat
    this.dodges = 0 // the big slap needs perfect ducks in a row
    this.emit({ type: 'struck', t, late: false, nerve: { ...this.nerve }, swipe, nth, of })
    this.emit({ type: 'hint', t, ex: this.ex, id: this.warnNote ?? (swipe === 2 ? 'twice' : 'duck-back') })
    if (this.nerve.mango <= 0) return this.endExchange(t, null)
    if (nth < of) return this.startGap(t)
    this.endExchange(t, T.recoverStruckMs)
  }

  /** Between the swipes of a double (doubleGapMs) or a flurry (flurryGapMs): the next warning comes at its end. */
  private startGap(t: number): void {
    this.gapEnd = t + (this.attack === 'flurry' ? T.flurryGapMs : T.doubleGapMs)
    this.enter('gap', t)
  }

  private openReply(t: number, ms: number): void {
    this.replyStart = t
    this.replyMs = ms
    this.replyBig = this.dodges >= RULES.bigAfter
    this.enter('reply', t)
    this.emit({ type: 'reply', t, ex: this.ex, ms, big: this.replyBig })
  }

  /**
   * The exchange is over; Cash recovers for a beat drawn from `recover` (the kind's range, seeded: one draw per
   * exchange from its own stream, so presses never shift it) before the next chew. R3C2-01: a fixed beat after Mango's
   * own counter let a blind thumb on a fixed period stay in step with his warnings.
   */
  private endExchange(t: number, recover: readonly [number, number] | null): void {
    const u = this.recoverRng.next()
    const recoverMs = recover ? Math.round(recover[0] + u * (recover[1] - recover[0])) : 0
    this.shieldUp = false
    this.emit({ type: 'exchangeOver', t, ex: this.ex, attack: this.attack ?? 'swat', dealt: this.dealt, taken: this.taken, nerve: { ...this.nerve } })
    if (this.nerve.mango <= 0 || this.nerve.cash <= 0) return this.endRound(t, 'ko')
    if (this.timeUp) return this.endRound(t, 'timeout')
    this.swipe = 0
    this.recoverEnd = t + recoverMs
    this.enter('recover', t)
  }

  /** Clock out: ends now in a chew, the shield or the recovery; a warning, a gap or a reply finishes its exchange first. */
  private onTimeout(t: number): void {
    this.timeUp = true
    this.emit({ type: 'timeUp', t })
    const p = this.phase
    if (p === 'chew' || p === 'shield' || p === 'recover' || p === 'intro') this.endRound(t, 'timeout')
  }

  private endRound(t: number, reason: 'ko' | 'timeout'): void {
    const { mango, cash } = this.nerve
    const outcome: Outcome = mango > cash ? 'win' : mango < cash ? 'loss' : 'tie'
    this.outcome = outcome
    this.sleeper = outcome === 'win' && (this.forceSleeper || this.sleeperRng.chance(T.sleeperChance))
    this.endT = t
    this.shieldUp = false
    this.enter('over', t)
    this.emit({ type: 'roundEnd', t, outcome, reason, sleeper: this.sleeper, nerve: { ...this.nerve } })
  }

  // ---------------------------------------------------------------- presses

  /** beginnerMove() for a press at t in the current phase (times mapped onto its one-exchange clock). */
  private judge(t: number, action: 'bap' | 'duck'): BeginnerOutcome {
    const off = t < this.offUntil
    const ctx: BeginnerMoveContext = { off }
    let rel = 0
    switch (this.phase) {
      case 'chew':
        rel = t - this.phaseStart
        ctx.chew = this.chewMs
        ctx.jabbed = this.jabbed || this.shieldUp
        break
      case 'shield':
        ctx.chew = Number.POSITIVE_INFINITY
        ctx.guard = true
        break
      case 'warning':
        rel = t - this.warnStart
        ctx.chew = 0
        ctx.warning = this.warnMs
        break
      case 'reply':
        rel = t - this.replyStart
        ctx.dodged = true
        ctx.open = 0
        ctx.reply = this.replyMs
        ctx.big = this.replyBig
        break
      default:
        // intro, gap, recover: Cash is not there to be slapped and no swipe is coming yet
        ctx.chew = Number.POSITIVE_INFINITY
        ctx.exposed = false
        break
    }
    return beginnerMove(rel, action, ctx)
  }

  private onBap(t: number): void {
    switch (this.phase) {
      case 'over':
        return this.askRematch(t)
      case 'lessonBap': {
        const first = Number.isNaN(this.lessonBapT)
        // a second playful bap just before the warning step would still be mid-swing over Cash's paw-back: ignored
        if (!first && t >= this.lessonBapT + T.lesson.bapBeatMs - T.lesson.quietMs) return
        if (first) this.lessonBapT = t
        this.emit({ type: 'playBap', t, first })
        return
      }
      case 'lessonDuck':
        // the lesson waits for DUCK: a bap only moves the paw
        this.emit({ type: 'playBap', t, first: false })
        return
      case 'lessonReply':
        if (!Number.isNaN(this.lessonSlapT)) return
        this.lessonSlapT = t
        this.emit({ type: 'doubleSlap', t, ex: -1, hitGapMs: T.doubleHitGapMs, nerve: { ...this.nerve }, lesson: true })
        return
      default:
        break
    }
    const r = this.judge(t, 'bap')
    switch (r) {
      case 'quick slap':
        return this.quickSlap(t)
      case 'blocked':
        return this.clack(t)
      case 'double slap':
      case 'big slap':
        return this.counter(t, r === 'big slap')
      case 'whiff': {
        const at: WhiffAt = this.phase === 'warning' ? 'warning' : this.phase === 'gap' ? 'gap' : this.phase === 'chew' ? 'short' : 'air'
        if (at === 'warning') this.warnNote = 'not-now'
        return this.whiff(t, at)
      }
      default:
        return
    }
  }

  private onDuck(t: number): void {
    switch (this.phase) {
      case 'over':
        return this.askRematch(t)
      case 'lessonDuck':
        // the lesson's warning waits for DUCK and takes any (a wobble from earlier does not count here)
        this.emit({ type: 'dodge', t, dodgeMs: t - this.phaseStart, swipe: 1, reply: true, lesson: true })
        this.emit({ type: 'swat', t, ex: -1, swipe: 1, ducked: true, lesson: true })
        this.lessonStep(t, 'reply', 'bap', 'lessonReply')
        this.emit({ type: 'reply', t, ex: -1, ms: Number.NaN, big: false, held: true })
        return
      case 'lessonReply':
        return
      default:
        break
    }
    const r = this.judge(t, 'duck')
    switch (r) {
      case 'perfect duck':
        return this.perfectDuck(t)
      case 'early':
        if (this.onPulseBeat()) return this.pulseDuck(t)
        this.setOff(t + RULES.early, 'early', true)
        this.emit({ type: 'earlyDuck', t, ex: this.ex, untilT: this.offUntil })
        if (this.phase === 'chew' || this.phase === 'shield') this.pounce(t)
        // he saw the flinch: his shield comes up for the rest of this chew (no quick slap now)
        if (this.phase === 'chew' && !this.shieldUp) {
          this.shieldUp = true
          this.emit({ type: 'shield', t, ex: this.ex, cause: 'flinch', ms: clamp0(this.chewEnd - t) })
        }
        return
      default:
        // During reply Mango is already down. Preserve its original expiry and award no extra dodge.
        return
    }
  }

  /**
   * The double's pulse beat: inside its chew from the first shoulder pulse on (the warning comes next), and the gap
   * between its two swipes (a second duck right after the first: the next warning is still to come).
   */
  private onPulseBeat(): boolean {
    return (this.phase === 'chew' && this.multi() && !this.rechewed && this.pulses >= 1) || this.phase === 'gap'
  }

  /**
   * A DUCK on the double's pulse beat (R3C2-02): the pulse cocks the paw like the warning, so the duck is forgiven.
   * Mango pancakes and is up again after beginner.pulseDuckMs: no pounce and no long wobble. In the chew his flinch
   * shield still comes up for the rest of it (a duck is not a free opening) and the first such duck of the exchange
   * shows the "wait" hint; between the swipes, neither. A new duck is always eligible.
   */
  private pulseDuck(t: number): void {
    this.setOff(t + T.pulseDuckMs, 'pulse', true)
    this.emit({ type: 'earlyDuck', t, ex: this.ex, untilT: this.offUntil, pulse: true })
    // between the swipes the "One more!" callout already says it; on the pulse beat he saw it: no quick slap for the
    // rest of it (a duck is not a free opening), and the hint asks for the swoosh
    if (this.phase === 'gap') return
    if (!this.shieldUp) {
      this.shieldUp = true
      this.emit({ type: 'shield', t, ex: this.ex, cause: 'flinch', ms: clamp0(this.chewEnd - t) })
    }
    if (!this.waitHinted) {
      this.waitHinted = true
      this.emit({ type: 'hint', t, ex: this.ex, id: 'wait' })
    }
  }

  /**
   * Off in V3 (beginner.pounce false, decided for Zuyu: spamming may win; the pounce only sped a mashing thumb up).
   * He saw the flinch and pounces (R3C2-01): after an early duck in a swat's or a guard's chew, or behind a guard's
   * shield, the warning starts at the latest beginner.pounceMs later (seeded per flinch, its own stream), so the paw
   * comes back while Mango is still off balance but Mango may immediately duck again. A guard's first chew cut this way
   * skips the shield and swipes at once (the exchange stays a guard's). A double's chew is never cut: its pulses keep
   * their timing. The warning itself never changes. A thumb on a blind beat ducks early in nearly every chew, so it
   * meets the paw on the way up; a player who watches waits for the paw.
   */
  private pounce(t: number): void {
    if (!T.pounce || (this.attack !== 'swat' && this.attack !== 'guard')) return
    const end = t + this.pounceRng.int(T.pounceMs[0], T.pounceMs[1])
    if (this.phase === 'shield') {
      // behind his guard: the shield drops straight into the warning
      if (end < this.shieldEnd) this.shieldEnd = end
      this.pounced = true
      return
    }
    if (end >= this.chewEnd) return
    this.chewEnd = end
    // a guard's first chew: no time for the shield, he swipes at once (the exchange stays a guard's)
    if (this.attack === 'guard') this.rechewed = true
  }

  /**
   * He swats right back (V3 tempo, decided for Zuyu): a quick slap in a swat's chew brings his warning
   * beginner.retaliateMs after the slap (seeded per slap, its own stream), never later than planned. The warning
   * itself never changes, so the paw still goes back for its whole length; a guard keeps its shield and a double or a
   * flurry its stamps. A player who reads him gets the next swipe sooner: watching is faster than mashing.
   */
  private retaliate(t: number): void {
    if (!T.retaliate || this.phase !== 'chew' || this.attack !== 'swat') return
    const end = t + this.retaliateRng.int(T.retaliateMs[0], T.retaliateMs[1])
    if (end < this.chewEnd) this.chewEnd = end
  }

  /** Off balance until `until` (an early duck sets it; a whiff or a clack only lengthens it). */
  private setOff(until: number, cause: OffCause, force = false): void {
    if (force || until > this.offUntil) {
      this.offUntil = until
      this.offCause = cause
    }
  }

  private quickSlap(t: number): void {
    this.nerve = { ...this.nerve, cash: clamp0(this.nerve.cash - RULES.quick) }
    this.dealt += RULES.quick
    this.jabbed = true
    this.shieldUp = true
    this.retaliate(t)
    this.emit({ type: 'quickSlap', t, ex: this.ex, nerve: { ...this.nerve } })
    this.emit({ type: 'shield', t, ex: this.ex, cause: 'slap', ms: clamp0(this.chewEnd - t) })
    if (this.nerve.cash <= 0) this.endExchange(t, null)
  }

  private clack(t: number): void {
    this.setOff(t + RULES.stagger, 'clack')
    this.emit({ type: 'clack', t, ex: this.ex, untilT: this.offUntil })
    if (!this.clackHinted) {
      this.clackHinted = true
      this.emit({ type: 'hint', t, ex: this.ex, id: 'shield' })
    }
  }

  private whiff(t: number, at: WhiffAt): void {
    this.setOff(t + RULES.whiffLock, 'whiff')
    this.emit({ type: 'whiff', t, ex: this.ex, at, untilT: this.offUntil, holdMs: T.whiffHoldMs })
  }

  /** DUCK inside the warning: Cash commits at once and the paw sails overhead. */
  private perfectDuck(t: number): void {
    const nth = this.swipe === 0 ? 1 : this.swipe
    const swipe = nth === 1 ? 1 : 2
    const of = swipesOf(this.attack)
    const more = nth < of
    this.offUntil = t // successful defense ends attack recovery too
    this.dodges += 1
    this.emit({ type: 'dodge', t, dodgeMs: t - this.warnStart, swipe, reply: !more, nth, of })
    this.emit({ type: 'swat', t, ex: this.ex, swipe, ducked: true, nth, of })
    if (more) return this.startGap(t)
    this.openReply(t, of > 1 ? RULES.replyDouble : RULES.reply)
  }

  /** One BAP in the reply: two automatic swats, or the big slap. */
  private counter(t: number, big: boolean): void {
    const dmg = big ? RULES.big : RULES.double
    this.nerve = { ...this.nerve, cash: clamp0(this.nerve.cash - dmg) }
    this.dealt += dmg
    if (big) {
      this.dodges = 0
      this.emit({ type: 'bigSlap', t, ex: this.ex, nerve: { ...this.nerve } })
    } else this.emit({ type: 'doubleSlap', t, ex: this.ex, hitGapMs: T.doubleHitGapMs, nerve: { ...this.nerve } })
    this.endExchange(t, big ? T.recoverBigMs : T.recoverCounterMs)
  }

  private askRematch(t: number): void {
    if (!this.rematchSent && t >= this.endT + T.resultLockMs) {
      this.rematchSent = true
      this.emit({ type: 'rematch', t })
    }
  }
}
