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
