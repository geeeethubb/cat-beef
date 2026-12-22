// Contracts between the pure simulation, the browser driver, the director, HUD and audio.
// All times are ms on the pause-excluded sim timeline.
import type { BapInput, BapResult, ExchangeInput, ExchangeResult } from '../../combat.mjs'

export type { BapInput, BapResult, ExchangeInput, ExchangeResult }

/** Semantic input produced by the gesture recognizer. `g` identifies the gesture (one press = one gesture). */
export type Input =
  | { kind: 'press'; t: number; g: number }
  | { kind: 'release'; t: number; g: number }
  /** `left` is the distance in the dodge direction (already mirrored for left-handed mode), CSS px. */
  | { kind: 'swipe'; t: number; g: number; left: number }
  /** The gesture was cancelled (pointercancel, lost capture, pause). */
  | { kind: 'cancel'; t: number; g: number }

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

export type GameEvent =
  | { type: 'roundStart'; t: number; seed: number; introMs: number }
  | { type: 'chewStart'; t: number; ex: number; durationMs: number }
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
  | { type: 'tellStart'; t: number; ex: number }
  /** A swipe outside the tell window (ignored by the rules unless it is a flinch). */
  | { type: 'preSwipe'; t: number }
  /**
   * Cash read a flinch: a swipe inside the chew before the tell (after the chew's first flinchGraceMs). His cheap
   * shot follows. Emitted right after that preSwipe, at the same `t`.
   */
  | { type: 'flinch'; t: number; ex: number }
  /** Cash's cheap shot lands: Mango loses one nerve. No tell, no dodge. */
  | { type: 'cheapShot'; t: number; cause: CheapCause; nerve: Nerve }
  | { type: 'dodge'; t: number; dodgeMs: number }
  /** Mango loses one nerve. `late` is true when he swiped after the window. */
  | { type: 'struck'; t: number; late: boolean; nerve: Nerve }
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
