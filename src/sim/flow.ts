// Pure game-flow rules for the browser driver (src/game/app.ts): which demo the title reel plays
// next, when a title loop has shown its payoff, and when a tap may rematch. No DOM, no clock of its
// own: the driver passes sim and show times, so these rules run under node --test.
import { attract, flow, round as tuning } from '../tuning.ts'
import { ATTRACT, Bot, CLEAN_KO, FLINCH, LOSS, TIE } from './bot.ts'
import type { Plan } from './bot.ts'
import { simulate } from './simulate.ts'
import type { Outcome } from './types.ts'

/** One title demo: a scripted plan, its expected outcome and how much of its start the reel skips. */
export interface Demo {
  readonly name: 'win' | 'flinch' | 'tie' | 'sleeper' | 'loss'
  readonly plan: Plan
  readonly outcome: Outcome
  readonly forceSleeper: boolean
  /** Skip roughly this much of the round (sim ms from its start); 0 plays it whole. */
  readonly skipMs: number
}

/**
 * The title reel, in order, then round again. The first loop a stranger sees is the full story (growl,
 * a late duck that eats the slap, a dodge, both counters, the finisher, KO). Then Cash reading a
 * flinch, a draw on the car alarm, a clean KO with the hood stolen, and a loss. Long rounds (the draw
 * runs to the 20 s buzzer, the loss takes four strikes) skip ahead silently and show their last
 * exchanges and the payoff.
 */
export const ATTRACT_REEL: readonly Demo[] = [
  { name: 'win', plan: ATTRACT, outcome: 'win', forceSleeper: false, skipMs: 0 },
  { name: 'flinch', plan: FLINCH, outcome: 'win', forceSleeper: false, skipMs: 0 },
  { name: 'tie', plan: TIE, outcome: 'tie', forceSleeper: false, skipMs: attract.tieSkipMs },
  { name: 'sleeper', plan: CLEAN_KO, outcome: 'win', forceSleeper: true, skipMs: 0 },
  { name: 'loss', plan: LOSS, outcome: 'loss', forceSleeper: false, skipMs: attract.lossSkipMs },
]

/** Demo k of the reel (k counts loops from 0; the reel wraps). */
export function reelDemo(k: number): Demo {
  const n = ATTRACT_REEL.length
  return ATTRACT_REEL[((Math.floor(k) % n) + n) % n]!
}

/**
 * Where a skipping demo starts, in ms after its round start: just before the first chew that starts
 * at or after demo.skipMs, so the visible part opens with Cash chewing (start in motion). Found by
 * running the pure sim (Round + Bot at 60 Hz, no rendering). 0 for demos that play whole.
 */
export function demoStartMs(demo: Demo, seed: number, introMs = tuning.introMs): number {
  if (!(demo.skipMs > 0)) return 0
  const run = simulate({ seed, stepMs: 1000 / 60, endT: demo.skipMs + tuning.chewMaxMs + 3000, introMs, forceSleeper: demo.forceSleeper, bot: new Bot(demo.plan) })
  const chew = run.events.find((e) => e.type === 'chewStart' && e.t >= demo.skipMs)
  return chew ? Math.max(0, chew.t - attract.leadInMs) : demo.skipMs
}

/** What the driver knows about the current round's end and its presentation. */
export interface FlowView {
  /** Sim time now and the round end (NaN until it ends). */
  readonly now: number
  readonly endT: number
  /** Show time now (the director's clock; slower than sim time during the KO slow motion). */
  readonly showNow: number
  readonly outcome: Outcome | null
  /** The director put the result up, at show time resultAt. */
  readonly resultShown: boolean
  readonly resultAt: number
  /** A win with the sleeper planned, and the show time HOOD STOLEN appeared (NaN until then). */
  readonly sleeperPlanned: boolean
  readonly sleeperSeenAt: number
}

/**
 * Whether a tap rematches now. Never before the result card (an excited tap must not skip BEEF
 * SETTLED, CHEWED OUT or the car alarm), and never inside round.resultLockMs of the end; immediately
 * once the card is up; with the sleeper planned, only once HOOD STOLEN has been on screen for
 * flow.sleeperSeenMs (or, if the reveal never comes, flow.sleeperGiveUpMs after the card).
 */
export function rematchOpen(v: FlowView): boolean {
  if (v.outcome === null || !v.resultShown || !(v.now >= v.endT + tuning.resultLockMs)) return false
  if (!v.sleeperPlanned) return true
  if (Number.isFinite(v.sleeperSeenAt)) return v.showNow - v.sleeperSeenAt >= flow.sleeperSeenMs
  return v.showNow - v.resultAt >= flow.sleeperGiveUpMs
}

/**
 * Whether a title loop has shown its payoff long enough to move on: the victory pose, CHEWED OUT or
 * the car alarm for attract.holdMs[outcome] after the result, HOOD STOLEN for attract.holdMs.sleeper.
 * A loop that never reaches its payoff moves on attract.maxTailMs after the round end.
 */
export function attractOver(v: FlowView): boolean {
  if (Number.isNaN(v.endT) || v.outcome === null) return false
  if (v.now >= v.endT + attract.maxTailMs) return true
  if (v.sleeperPlanned) return Number.isFinite(v.sleeperSeenAt) && v.showNow - v.sleeperSeenAt >= attract.holdMs.sleeper
  return v.resultShown && v.showNow - v.resultAt >= attract.holdMs[v.outcome]
}
