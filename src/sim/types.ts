// Contracts between the pure simulation, the browser driver, the director, HUD and audio.
// All times are ms on the pause-excluded sim timeline.
import type { ExchangeInput, ExchangeResult } from '../../combat.mjs'

export type { ExchangeInput, ExchangeResult }

/** Semantic input produced by the gesture recognizer. `g` identifies the gesture (one press = one gesture). */
export type Input =
  | { kind: 'press'; t: number; g: number }
  | { kind: 'release'; t: number; g: number }
  /** `left` is the distance in the dodge direction (already mirrored for left-handed mode), CSS px. */
  | { kind: 'swipe'; t: number; g: number; left: number }
  /** The gesture was cancelled (pointercancel, lost capture, pause). */
  | { kind: 'cancel'; t: number; g: number }

export type Phase = 'idle' | 'intro' | 'chew' | 'tell' | 'counter' | 'finisher' | 'recover' | 'over'

export type Outcome = 'win' | 'loss' | 'tie'

export interface Nerve {
  mango: number
  cash: number
}

export type GameEvent =
  | { type: 'roundStart'; t: number; seed: number; introMs: number }
  | { type: 'chewStart'; t: number; ex: number; durationMs: number }
  /** A hold became an active growl (holding while Cash chews). */
  | { type: 'growlStart'; t: number }
  | { type: 'growlStop'; t: number; reason: 'release' | 'cancel' | 'tell' }
  | { type: 'charged'; t: number }
  | { type: 'tellStart'; t: number; ex: number }
  /** A swipe outside the tell window (ignored mechanically). */
  | { type: 'preSwipe'; t: number }
  /**
   * Cash read a flinch: a pre-swipe stamped inside the chew. Nothing resolves and no nerve changes,
   * but he keeps chewing; the tell moves to `t + loopMs`, a fresh irregular chew loop after the
   * flinch. Emitted right after that preSwipe, at the same `t`.
   */
  | { type: 'chewExtend'; t: number; ex: number; loopMs: number }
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
  /** Exchange index, starting at 0. */
  readonly ex: number
  readonly nerve: Readonly<Nerve>
  /** Charge banked (carried) right now. */
  readonly charged: boolean
  /** Growl accumulated in the current chew by the current hold (ms). */
  readonly growlMs: number
  /** A press is currently held. */
  readonly holding: boolean
  /** Planned chew length of the current exchange (ms), valid in `chew`. A flinch can only lengthen it. */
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
