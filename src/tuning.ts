// Every tunable value lives here. Combat windows come from the shared resolver (combat.mjs)
// and are re-exported, never duplicated. Presentation values are illustrative and safe to tune.
import { rules } from '../combat.mjs'

export { rules }

/** Round controller timing (sim). */
export const round = {
  durationMs: 20000,
  nerve: 4,
  chewMinMs: 1200,
  chewMaxMs: 1900,
  /** Extra time a closing window waits for late-delivered input (ms). */
  graceMs: 40,
  introMs: 1400,
  rematchIntroMs: 520,
  /** Beat after Mango is struck before the next chew (ms). */
  recoverHitMs: 760,
  /** Beat after a counter exchange before the next chew (ms). */
  recoverCounterMs: 700,
  /** Beat after a finisher (hit or miss) before the next chew (ms). */
  recoverFinisherMs: 900,
  /** Presses this soon after the round ends are ignored (ms). */
  resultLockMs: 700,
  sleeperChance: 0.34,
  /** Rush (Gold Rush) is a fish-market unlock: off for the deli encounter. */
  rushUnlocked: false,
} as const

/** Input recognition (docs/DESIGN.md §3). */
export const input = {
  /**
   * A swipe must cover rules.swipe px within this window ("within 420 ms", GAME.md), measured from
   * where the pointer was this long ago. Slow thumb drift during a held growl never swipes.
   */
  swipeWindowMs: rules.dodge,
} as const

/** Game feel presets (game-feel skill): identical outcomes, different weight. */
export const feel = {
  presets: {
    dry: { hitPauseMs: 0, recoilMs: 90 },
    light: { hitPauseMs: 35, recoilMs: 120 },
    heavy: { hitPauseMs: 55, recoilMs: 190 },
  },
  preset: 'light' as 'dry' | 'light' | 'heavy',
  /** Camera kick as a fraction of frame height. Must stay below 0.01. Zero in reduced motion. */
  cameraKick: 0.006,
} as const

/** Acting values from the cat-performance skill (ms, degrees, metres). */
export const acting = {
  rivalOffsetMs: 370,
  breathMs: 1650,
  headRollDeg: 24,
  headRollMs: 320,
  jawChewDeg: 8,
  jawShiftM: 0.004,
  slap: { anticipationMs: 65, contactMs: 110, holdMs: 45, retractMs: 320, resumeMs: 650 },
  blinksMs: [420, 560],
} as const

/** Rendering budget. */
export const render = {
  maxPixelRatio: 1.5,
  minRenderScale: 0.6,
  shadowMapSize: 1024,
  targetFrameMs: 16.7,
} as const

/** Audio levels. */
export const audio = {
  master: 0.9,
  music: 0.0,
} as const
