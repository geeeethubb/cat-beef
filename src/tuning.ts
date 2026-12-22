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

/** Game flow in the browser driver (src/game/app.ts): result gating, instant replay. */
export const flow = {
  /**
   * After a win with the sleeper planned, a tap rematches only once HOOD STOLEN has been on screen
   * this long (show ms). Without a sleeper the rematch opens with the result card.
   */
  sleeperSeenMs: 650,
  /** Safety valve: a planned reveal that never arrives opens the rematch this long after the card (show ms). */
  sleeperGiveUpMs: 4500,
  /** Instant replay: playback speed, how far before the round end it starts and how long it runs on (sim ms). */
  replaySpeed: 0.75,
  replayLeadMs: 2600,
  replayTailMs: 3200,
  /**
   * Silent catch-ups (a title demo that skips in, the replay start, a replay skip) run the sim at 60 Hz
   * but pose the scene (the director update, nearly all of the cost) only every strideMs, then every
   * step for the last tailMs, so springs, contacts and the lens settle where a live run leaves them.
   * A replay skip covers the KO tumble: its stride stays within the director's 100 ms physics step.
   */
  catchUp: { strideMs: 250, skipStrideMs: 100, tailMs: 400 },
} as const

/** Title attract reel (src/sim/flow.ts): which demos loop and how long each payoff holds. */
export const attract = {
  /**
   * After the payoff, hold this long (show ms) before the next demo: win = the victory pose, loss =
   * CHEWED OUT with Cash back to chewing, tie = the car alarm, sleeper = HOOD STOLEN.
   */
  holdMs: { win: 1500, loss: 1700, tie: 2300, sleeper: 2100 },
  /** The draw and the loss skip ahead silently to the first chew after this (sim ms from the round start). */
  tieSkipMs: 14600,
  lossSkipMs: 5400,
  /** A skipping demo becomes visible this long before that chew starts (ms). */
  leadInMs: 200,
  /** Safety valve: a loop that never shows its payoff moves on this long after the round end (sim ms). */
  maxTailMs: 9000,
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
  /** Exclusive clip hand-offs: the last shown pose decays into the new one over this long (anim ms, inertialized). */
  blendMs: 90,
  /**
   * Cash's imaginary-gum chew on the la-wu beats (src/audio/pattern.ts drives both the jaw and the sound).
   * Degrees and metres. The attitude (chin up, face turned toward the lens, eyes on Mango) builds over
   * attitudeInMs and snaps back to the rival in tellSnapMs when he falls silent; the jaw shuts in tellShutMs.
   */
  chew: {
    laDeg: 29,
    wuDeg: 19,
    maxDeg: 34,
    /**
     * Open-close per syllable: the jaw opens in openMs, the bite closes it fully by bitePart of the voiced length
     * and it stays shut, clamped shutDeg past rest (the lips seal: no mouth interior shows), until the next onset.
     */
    openMs: 40,
    bitePart: 0.85,
    shutDeg: 4,
    grindM: 0.006,
    grindYawDeg: 9,
    attitudeInMs: 260,
    tellSnapMs: 85,
    tellShutMs: 35,
    faceTurnDeg: 30,
    chinUpDeg: 13,
    /** Eye look-at limit while the head is turned away from the rival (side-eye). */
    sideEyeDeg: 44,
  },
  /**
   * Whiskers (art 01: a flat fan off each side of the muzzle). Per degree of jaw opening they twitch forward
   * (jawFan) and up (jawLift); a full snarl pulls them back flat along the cheek (snarlBack, deg). Each set
   * counters `level` of the roll its side of the head has in the world (at most levelMaxDeg), so a head tilted to
   * open the face to the lens keeps them fanned sideways instead of standing the near set up. bias: extra lift.
   */
  whiskers: { jawFan: 0.55, jawLift: 0.12, snarlBack: 32, bias: 0, level: 0.85, levelMaxDeg: 50 },
  /** Fight stance (art 02/04): arched back, raised hackles, bottle-brush tail, ears back. */
  faceOff: { archM: 0.016, hackles: 1.035, tailPuff: 1.32, earsBack: 0.55, earsFlat: 0.35 },
  /**
   * Forelegs (GAME.md: plausible reach, the shoulders move): a smear may lengthen the arm only around the
   * contact frame, peaking at smearMax for ~smearMs; outside it the arm stays within restMax of its length.
   * A lunge (at most lungeMaxM) never brings the heads closer than headGapM (head proxy points, about a
   * centimetre more than the mesh gap): the actor takes that much of the lunge back and the arm reaches on.
   */
  reach: { smearMax: 1.1, smearMs: 50, restMax: 1.03, lungeMaxM: 0.24, headGapM: 0.033 },
  /**
   * KO launch (art 06): the centre of mass follows one parabola from the hood over the fender into the box pile
   * (peakM of rise above the chord, ms of show time). It leaves at startSpeed × its mean speed along the arc and
   * speeds up into the crash (the hit's hang reads in the slow-mo, and he stays in the koFront frame longer).
   * The body turns about its middle: snapped back to leanDeg by the hit (belly and shocked face to the lens),
   * then a backflip from flipFrom (share of the flight) to flipDeg, so he lands upside down; settleMs to slump
   * onto his back (centre restM above the street) once the boxes scatter. In the big open box (box_1) he slides on
   * to boxRest (box-local metres) instead and rides the box as it skids: on his back in it, the head end tipped up
   * boxTiltDeg so the head lolls over the far rim, turned boxTurnDeg toward the lens (the dazed face stays in view).
   */
  launch: {
    ms: 720,
    peakM: 0.7,
    startSpeed: 0.5,
    leanDeg: -34,
    flipFrom: 0.3,
    /** From this share of the flight he curls into the crash (back un-arched, chin to chest: the head end stays up). */
    tuckFrom: 0.7,
    flipDeg: -540,
    rollDeg: 18,
    settleMs: 260,
    restM: 0.25,
    boxRest: [0.02, 0.34, -0.02],
    /** The arc ends this far above d.to (m): he comes down onto the box's rim, the head never dips out of sight. */
    landLiftM: 0.15,
    boxTiltDeg: 48,
    boxTurnDeg: 50,
  },
  /** Car suspension kick per unit impact (m/s): a few px of hood bounce in the combat lens. */
  bounceKick: 0.5,
  /**
   * Mango's gold chain (verlet loop): per-iteration pull toward the rest shape at the front (lowest) links and
   * extra at the top of the neck (× height^2.5), and the per-substep velocity damping (120 Hz substeps).
   */
  chain: { frontPull: 0.004, topPull: 0.5, damping: 0.978 },
} as const

/** Rendering budget. */
export const render = {
  maxPixelRatio: 1.5,
  minRenderScale: 0.6,
  shadowMapSize: 1024,
  targetFrameMs: 16.7,
  /**
   * View culling: radius of each cat's hip sphere as a multiple of its rest reach (hips to farthest bone, 0.48 m).
   * Measured farthest vertex over the seed-7 round: fighters 1.32x (finisher swing), sitters 1.06x (whiskers);
   * the fighters' extra covers a lunge while they are culled.
   */
  cullSphere: { fighter: 1.9, sitter: 1.2 },
  /** A culled cat is still posed this often (show ms) so its springs, blinks and cull test stay current. */
  cullRefreshMs: 250,
  /** Spectator contact shadow (metres, model frame: width across the cat, length along it). */
  blobShadow: { opacity: 0.42, width: 0.3, length: 0.46, forward: 0.05, lift: 0.004 },
} as const

/** Audio levels. */
export const audio = {
  master: 0.9,
  music: 0.0,
  /** Rate the title screen pre-builds the procedural buffers at (phones run 48 kHz); another live rate builds its own. */
  prewarmRate: 48000,
  /**
   * Main-thread share of the buffer warm-up: a turn works for `k` x the time since the last turn
   * (`k / (1 + k)` of the thread), at most `capMs`. `intro` runs from the first tap through the round
   * intro, before the first chew; `idle` is the title and the rest of the fight.
   */
  warm: {
    introMs: round.introMs,
    intro: { k: 1, capMs: 50 },
    idle: { k: 0.3, capMs: 20 },
  },
} as const
