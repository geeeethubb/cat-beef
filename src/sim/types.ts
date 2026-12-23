// Contracts between the pure simulation, the browser driver, the director, HUD and audio.
// All times are ms on the pause-excluded sim timeline.
import type { BapInput, BapResult, ExchangeInput, ExchangeResult } from '../../combat.mjs'
import type { BeginnerAttack } from '../tuning.ts'

export type { BapInput, BapResult, BeginnerAttack, ExchangeInput, ExchangeResult }

/** Semantic input produced by the gesture recognizer. `g` identifies the gesture (one press = one gesture). */
export type Input =
  | { kind: 'press'; t: number; g: number }
  | { kind: 'release'; t: number; g: number }
  /** `left` is the distance in the dodge direction (already mirrored for left-handed mode), CSS px. */
  | { kind: 'swipe'; t: number; g: number; left: number }
  /** The gesture was cancelled (pointercancel, lost capture, pause). */
  | { kind: 'cancel'; t: number; g: number }

/**
 * Beginner (V2) verbs, each fired on press (pointerdown on its pad, key down; key repeats never reach the round).
 * `g` is the press id. Only the BeginnerRound reads them.
 */
export type BeginnerInput = { kind: 'bap'; t: number; g: number } | { kind: 'duck'; t: number; g: number }

/** Any input a driver may record and replay (classic or beginner). */
export type AnyInput = Input | BeginnerInput

/**
 * guard: Cash's paw is up after a landed bap (no chew; a bap released now lands on it). punish: his cheap shot is
 * on its way (after a whiff, a blocked bap or a flinch).
 */
export type Phase = 'idle' | 'intro' | 'chew' | 'guard' | 'tell' | 'counter' | 'finisher' | 'punish' | 'recover' | 'over'

export type Outcome = 'win' | 'loss' | 'tie'

export interface Nerve {
  mango: number
  cash: number
}

/** What a bap came to: on Cash's cheek, on his raised paw, or at nothing (out of the zone or held too long). */
export type BapOutcome = 'hit' | 'blocked' | 'whiff'

/** What earned Cash's cheap shot. */
export type CheapCause = 'whiff' | 'blocked' | 'flinch'

/** Which controls a round runs: the V2 two-verb beginner duel (default) or the V1 hold/swipe rules. */
export type Controls = 'beginner' | 'classic'

/** First-minute lesson steps (beginner rounds with lesson: true); 'done' hands over to the real round. */
export type LessonStep = 'bap' | 'duck' | 'reply' | 'done'

/** The one short line the HUD shows for a point Mango lost (or a bap into the shield). Ids here, prose in the HUD. */
export type HintId = 'duck-back' | 'too-early' | 'not-now' | 'twice' | 'shield' | 'wait'

/** Where a whiffed bap went: into Cash's warning, between a double's swipes, at nobody, or short (off balance). */
export type WhiffAt = 'warning' | 'gap' | 'air' | 'short'

/**
 * Game events. The V1 (classic) Round emits the first block; the V2 BeginnerRound reuses the types whose meaning is
 * identical (roundStart, chewStart, chewResume, tellStart, dodge, struck, timeUp, roundEnd, rematch, with additive
 * optional fields the classic Round never sets) and adds its own block below (docs/DESIGN.md §6, GAME.md
 * "Beginner rules (V2 default)").
 */
export type GameEvent =
  /** V2 adds controls 'beginner', lesson (the first-minute lesson runs before the clock) and rematches (round index). */
  | { type: 'roundStart'; t: number; seed: number; introMs: number; controls?: 'beginner'; lesson?: boolean; rematches?: number }
  /** V2 adds attack: what Cash does when this chew ends (presentation only: players must not read it). */
  | { type: 'chewStart'; t: number; ex: number; durationMs: number; attack?: BeginnerAttack }
  /**
   * Cash drops his guard and chews on: the rest of the chew a landed bap interrupted (the same exchange). The tell
   * comes at t + durationMs.
   */
  | { type: 'chewResume'; t: number; ex: number; durationMs: number }
  /** A hold became an active growl (holding while Cash chews or guards). */
  | { type: 'growlStart'; t: number }
  /** reason bap: the growl ended in a bap (the release, or held until the bar ran out). */
  | { type: 'growlStop'; t: number; reason: 'release' | 'cancel' | 'tell' | 'bap' }
  | { type: 'charged'; t: number }
  /**
   * The growl reached the charge mark: the RELEASE TO BAP bar opens and its marker starts across it (times in ms
   * after t). Let go before zoneStartMs to keep only the charge, inside [zoneStartMs, zoneEndMs] to bap; at barMs
   * the bap fires on its own and whiffs.
   */
  | { type: 'barOpen'; t: number; zoneStartMs: number; zoneEndMs: number; barMs: number }
  /**
   * The bap goes, decided by bap() from combat.mjs: at the release, or at the bar's end (`release` NaN). A hit takes
   * Cash's nerve now and raises his guard; a whiff or a block earns the cheap shot that follows.
   */
  | { type: 'bap'; t: number; outcome: BapOutcome; release: number; input: BapInput; result: BapResult; nerve: Nerve }
  /**
   * Cash's paw comes up after a landed bap, and again after his cheap shot for a bap into it. He drops it when he
   * chews again (guardDown, then chewResume, or chewStart for a fresh chew).
   */
  | { type: 'guardUp'; t: number; ms: number }
  | { type: 'guardDown'; t: number }
  /**
   * V2: the warning (paw pulled BACK, jaw frozen, silent). windowMs: DUCK anywhere in [t, t + windowMs) is a perfect
   * duck, at t + windowMs the swat lands (850 ms in round one, beginnerWarning(rematches) later). swipe 1 (the
   * first) or 2 (a follow-up: a double's second, a flurry's second and third); nth/of: which swipe of how many (a
   * flurry swipes three times). double: a multi-swipe attack (a double or a flurry). held: the lesson's warning, which
   * waits for DUCK (windowMs NaN, no swat comes). ex -1 in the lesson.
   */
  | { type: 'tellStart'; t: number; ex: number; windowMs?: number; swipe?: 1 | 2; double?: boolean; held?: boolean; nth?: 1 | 2 | 3; of?: 1 | 2 | 3 }
  /** A swipe outside the tell window (ignored by the rules unless it is a flinch). */
  | { type: 'preSwipe'; t: number }
  /**
   * Cash read a flinch: a swipe inside the chew before the tell (after the chew's first flinchGraceMs). His cheap
   * shot follows. Emitted right after that preSwipe, at the same `t`.
   */
  | { type: 'flinch'; t: number; ex: number }
  /** Cash's cheap shot lands: Mango loses one nerve. No tell, no dodge. */
  | { type: 'cheapShot'; t: number; cause: CheapCause; nerve: Nerve }
  /**
   * V2: a perfect duck (Mango pancakes, Cash commits at once and the paw sails overhead: a swat event at the same t).
   * swipe 1 or 2 (a follow-up), nth/of as tellStart; reply: this duck opens the reply (a single swat, the last swipe of
   * a double or a flurry, the lesson); lesson.
   */
  | { type: 'dodge'; t: number; dodgeMs: number; swipe?: 1 | 2; reply?: boolean; lesson?: boolean; nth?: 1 | 2 | 3; of?: 1 | 2 | 3 }
  /** Mango loses one nerve. `late` is true when he swiped after the window. */
  /** V2: the swat landed at the warning's end (late always false); swipe 1 or 2, nth/of. A hint follows at the same t. */
  | { type: 'struck'; t: number; late: boolean; nerve: Nerve; swipe?: 1 | 2; nth?: 1 | 2 | 3; of?: 1 | 2 | 3 }
  /** A counter slap (n = 1 or 2). Reported at the press so the slap starts immediately. */
  | { type: 'counterTap'; t: number; n: 1 | 2 }
  | { type: 'finisherOpen'; t: number }
  | { type: 'finisherPress'; t: number }
  | { type: 'finisherRelease'; t: number; heldMs: number; success: boolean }
  /** The finisher window closed without a valid release. `pressed` tells whether the charge was spent. */
  | { type: 'finisherExpire'; t: number; pressed: boolean }
  | {
      type: 'exchangeEnd'
      t: number
      ex: number
      input: ExchangeInput
      result: ExchangeResult
      nerve: Nerve
    }
  | { type: 'timeUp'; t: number }
  | {
      type: 'roundEnd'
      t: number
      outcome: Outcome
      reason: 'ko' | 'timeout'
      sleeper: boolean
      nerve: Nerve
    }
  /** The player asked for a rematch (press after the result lock). */
  | { type: 'rematch'; t: number }
  // ── V2 (BeginnerRound) only ───────────────────────────────────────────────────────────────────────────────
  /** A lesson step starts: which pad pulses or lights (null: none). 'done' at the real round's first chew. */
  | { type: 'lessonStep'; t: number; step: LessonStep; pad: 'bap' | 'duck' | null }
  /** The lesson's playful bap (no damage): Cash's cheek wobbles and the spectators turn. first: the one that counts. */
  | { type: 'playBap'; t: number; first: boolean }
  /** A BAP while Cash chews, exposed: Cash loses nerve (once per exchange). His shield follows at the same t. */
  | { type: 'quickSlap'; t: number; ex: number; nerve: Nerve }
  /**
   * Cash's forward shield (paw forward, pad facing Mango), up for ms: cause 'slap' after a quick slap (the rest of the
   * chew); 'flinch' when he saw Mango flinch: after an early duck during his chew (the rest of it), or at chewStart
   * (same t, the whole chew) when Mango pressed while Cash recovered; 'guard' his guard choice after a chew
   * (ms = beginner.shield; it may already be up). A BAP into it is a clack.
   */
  | { type: 'shield'; t: number; ex: number; cause: 'slap' | 'flinch' | 'guard'; ms: number }
  /** The shield drops (as the warning starts, or as he re-chews after the guard). */
  | { type: 'shieldDown'; t: number; ex: number }
  /** A BAP into the shield: paw meets paw (hollow clack), no damage; Mango bounces back, off balance until untilT. */
  | { type: 'clack'; t: number; ex: number; untilT: number }
  /** A BAP that hit nothing: the paw swats short and holds holdMs; Mango is off balance until untilT. */
  | { type: 'whiff'; t: number; ex: number; at: WhiffAt; untilT: number; holdMs: number }
  /** A DUCK before the warning: Mango pancakes and rises; a bap falls short until untilT (DUCK always responds). */
  | { type: 'earlyDuck'; t: number; ex: number; untilT: number; pulse?: boolean }
  /** Not emitted since 8ff159c (DUCK always responds); kept so older logs and presentation code still type-check. */
  | { type: 'wobble'; t: number; ex: number; untilT: number }
  /** A double's or a flurry's announcement: Cash's shoulder pulses (n 1 then 2, inside the chew, before the first warning). */
  | { type: 'pulse'; t: number; ex: number; n: 1 | 2 }
  /** Cash's swipe goes: over a ducked Mango (at the duck, with dodge) or into him (at the warning's end, with struck). */
  | { type: 'swat'; t: number; ex: number; swipe: 1 | 2; ducked: boolean; lesson?: boolean; nth?: 1 | 2 | 3; of?: 1 | 2 | 3 }
  /**
   * Cash is stuck with the paw in the air: one BAP in [t, t + ms] is the counter (the big slap when big). Opens at
   * the perfect duck that earns it (same t as dodge). held: the lesson's reply waits for its BAP (ms NaN).
   */
  | { type: 'reply'; t: number; ex: number; ms: number; big: boolean; held?: boolean }
  /** The counter: two rapid swats (second hit hitGapMs after the first), Cash loses nerve at t. lesson: no damage. */
  | { type: 'doubleSlap'; t: number; ex: number; hitGapMs: number; nerve: Nerve; lesson?: boolean }
  /** The signature big slap: the counter after beginner.bigAfter perfect ducks in a row (a landed swat resets them). */
  | { type: 'bigSlap'; t: number; ex: number; nerve: Nerve }
  /** The reply closed without a counter: it ran out (by 'time', at its end) or Mango pressed DUCK and stayed down. */
  | { type: 'replyMiss'; t: number; ex: number; by: 'time' | 'duck' }
  /** One short specific line: after each struck (same t) and the first clack of an exchange. */
  | { type: 'hint'; t: number; ex: number; id: HintId }
  /** The exchange is over: what Cash did, nerve lost on each side in it. The next chew follows its recovery. */
  | { type: 'exchangeOver'; t: number; ex: number; attack: BeginnerAttack; dealt: number; taken: number; nerve: Nerve }

export interface RoundState {
  readonly phase: Phase
  readonly phaseStart: number
  /** Latest time the controller has advanced to. */
  readonly now: number
  /** Exchange index, starting at 0. Every fresh chew opens one; a chew resumed after the guard stays in its exchange. */
  readonly ex: number
  readonly nerve: Readonly<Nerve>
  /** Charge banked (carried) right now. */
  readonly charged: boolean
  /** Growl accumulated by the current hold in this chew or guard (ms). */
  readonly growlMs: number
  /** A press is currently held. */
  readonly holding: boolean
  /** When the RELEASE TO BAP bar opened for the current hold, NaN while it is closed. */
  readonly barOpenT: number
  /** Planned chew length of the current exchange (ms), valid in `chew`. */
  readonly chewMs: number
  /** Sim time the round clock started (first chew), or NaN before. */
  readonly clockStart: number
  /** Remaining round time (ms), clamped at 0. */
  readonly timeLeftMs: number
  /** Counter taps landed in the current exchange. */
  readonly taps: number
  /** Finisher window open time in this exchange, or NaN. */
  readonly finisherOpenT: number
  /** Finisher press time in this exchange, or NaN. */
  readonly finisherPressT: number
  readonly outcome: Outcome | null
  readonly sleeper: boolean
  readonly seed: number
}

/**
 * V2 phases. intro, then (lesson) lessonBap, lessonDuck, lessonReply; then per exchange chew (exposed), shield (the
 * guard choice) and a re-chew (chew again), warning, gap (between a double's swipes), reply, recover; over.
 */
export type BeginnerPhase =
  | 'idle'
  | 'intro'
  | 'lessonBap'
  | 'lessonDuck'
  | 'lessonReply'
  | 'chew'
  | 'shield'
  | 'warning'
  | 'gap'
  | 'reply'
  | 'recover'
  | 'over'

export interface BeginnerState {
  readonly controls: 'beginner'
  readonly phase: BeginnerPhase
  readonly phaseStart: number
  /** Latest time the round has advanced to. */
  readonly now: number
  /** Exchange index from 0 (-1 before the first real chew). */
  readonly ex: number
  /** What Cash does in this exchange (null before the first chew). */
  readonly attack: BeginnerAttack | null
  /** The swipe the current warning or gap belongs to: 1 the first, 2 a follow-up (0 outside them). */
  readonly swipe: 0 | 1 | 2
  /** Which swipe of the attack (1-3; a flurry has three; 0 outside them). */
  readonly nth: 0 | 1 | 2 | 3
  readonly nerve: Readonly<Nerve>
  readonly clockStart: number
  readonly timeLeftMs: number
  /** The lesson step on screen (null outside the lesson). */
  readonly lesson: LessonStep | null
  /** Mango is off balance (no DUCK accepted, a bap falls short) until this time (-Infinity: steady). */
  readonly offBalanceUntil: number
  /** Cash's forward shield is up. */
  readonly shield: boolean
  /** A quick slap landed this exchange. */
  readonly jabbed: boolean
  /** Perfect ducks in a row (a landed swat resets, the big slap uses them), and whether the next counter is big. */
  readonly dodges: number
  readonly bigReady: boolean
  /** Planned end of the warning (NaN outside one or when held) and of the reply window (NaN outside one). */
  readonly warningEndT: number
  readonly replyEndT: number
  /** Round index (rematches this session). */
  readonly rematches: number
  readonly outcome: Outcome | null
  readonly sleeper: boolean
  readonly seed: number
}
