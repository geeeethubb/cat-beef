// Type declarations for combat.mjs (the pure exchange resolver). The JS file stays authoritative.
export interface Rules {
  /** Hold time that banks a growl charge (ms). */
  readonly charge: number
  /** Dodge window after the visible tell starts (ms). */
  readonly dodge: number
  /** Minimum swipe distance (CSS px). */
  readonly swipe: number
  /** Counter window after a dodge (ms). */
  readonly counter: number
  /** Finisher window after a charged double counter (ms). */
  readonly open: number
  /** Shortest finisher hold (ms). */
  readonly min: number
  /** Longest finisher hold (ms). */
  readonly max: number
}

export const rules: Rules

export interface ExchangeInput {
  /** Charge carried from earlier exchanges. */
  charged?: boolean
  /** Growl hold time during this chew (ms). */
  growl?: number
  /** Swipe distance in the dodge direction (CSS px). */
  left?: number
  /** Swipe time relative to the visible tell start (ms). */
  dodge?: number
  /** Tap times relative to the dodge (ms). */
  taps?: number[]
  /** Finisher press time relative to the finisher window opening (ms). */
  press?: number
  /** Finisher release time relative to the finisher window opening (ms). */
  release?: number
  /** Gold Rush unlocked (replaces the held finisher). */
  rush?: boolean
  /** Gold Rush tap time relative to the finisher window opening (ms). */
  special?: number
}

export interface ExchangeResult {
  /** Nerve Mango loses. */
  taken: number
  /** Nerve Cash loses. */
  dealt: number
  /** Charge carried into the next exchange. */
  charged: boolean
}

export function exchange(input?: ExchangeInput): ExchangeResult

export interface BapRules {
  /** The bar's length after it opens at the hold's charge mark (ms): held this long, the bap fires and whiffs. */
  readonly bar: number
  /** Gold zone start (ms after the bar opens). A release before it keeps only the charge (no bap). */
  readonly zone: number
  /** Gold zone end (ms after the bar opens). */
  readonly end: number
  /** A landed bap spends the banked charge. */
  readonly spend: boolean
}

export const bapRules: BapRules

export interface BapInput {
  /** Charge banked when the bap goes (default true: the bar opens at the hold's charge mark). */
  charged?: boolean
  /** Release time relative to the bar opening (ms). Missing, not finite or past the bar: held until it ran out. */
  release?: number
  /** Cash's guard is up: a bap in the zone lands on it. */
  guard?: boolean
  /** Override bapRules.spend (balance experiments). */
  spend?: boolean
}

export interface BapResult {
  /** Nerve Mango loses (the cheap shot). */
  taken: number
  /** Nerve Cash loses. */
  dealt: number
  /** Charge carried on. */
  charged: boolean
  /** The bap landed on Cash. */
  landed: boolean
}

export function bap(input?: BapInput): BapResult

/** Beginner duel rule numbers (V2 default; GAME.md "Beginner rules (V2 default)"). Times in ms. */
export interface BeginnerRules {
  /** Nerve each cat starts with. */
  readonly nerve: number
  /** Round clock (ms), from the first real chew (after the lesson). */
  readonly roundMs: number
  /** The warning: DUCK anywhere in [chew, chew + warning) is a perfect duck; at its end the swat lands. Round one's. */
  readonly warning: number
  /** The warning's length by round index (rematches), the last entry repeating: round one keeps `warning`. */
  readonly warnings: readonly number[]
  /** Reply window after a perfect duck on a single swat: one BAP in [duck, duck + reply] is the double slap. */
  readonly reply: number
  /** Reply window after the second perfect duck of a double swat. */
  readonly replyDouble: number
  /** Nerve Cash loses to a quick slap (once per exchange), the double slap and the big slap. */
  readonly quick: number
  readonly double: number
  readonly big: number
  /** Perfect ducks in a row (a landed swat resets the count, the big slap uses it) that make the counter the big slap. */
  readonly bigAfter: number
  /** Nerve Mango loses to a swat that lands (two of his six: Cash's swat is the heavy hit). */
  readonly swat: number
  /** Cash's guard choice: the forward shield's length. */
  readonly shield: number
  /** Off balance after an early duck: a bap falls short (DUCK always responds). */
  readonly early: number
  /** Off balance after a whiff. */
  readonly whiffLock: number
  /** Off balance after a bap bounces off the shield (the stagger). */
  readonly stagger: number
}

export const beginner: BeginnerRules

/** The warning (ms) of a round index (0 = the first round): beginner.warnings, the last entry repeating. */
export function beginnerWarning(rematches?: number): number

export type BeginnerAction = 'bap' | 'duck'

export type BeginnerOutcome =
  | 'quick slap'
  | 'blocked'
  | 'whiff'
  | 'early'
  | 'perfect duck'
  | 'hit'
  | 'double slap'
  | 'big slap'
  | 'down'
  | 'reset'

export interface BeginnerMoveContext {
  /** Planned chew length: the warning starts here (ms after the chew started). */
  chew?: number
  /** Warning length (default beginner.warning). */
  warning?: number
  /** A quick slap already landed this exchange (his shield is up for the rest of the chew). */
  jabbed?: boolean
  /** Cash's forward shield is up (his guard choice). */
  guard?: boolean
  /** Cash can be quick-slapped (false between the swipes of a double and while he recovers). */
  exposed?: boolean
  /** Mango is off balance. */
  off?: boolean
  /** A perfect duck at `open` opened the reply. */
  dodged?: boolean
  open?: number
  /** Reply length (default beginner.reply). */
  reply?: number
  /** The counter is the big slap. */
  big?: boolean
}

export function beginnerMove(t: number, action: BeginnerAction, context?: BeginnerMoveContext): BeginnerOutcome
