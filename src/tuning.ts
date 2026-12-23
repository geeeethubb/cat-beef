// Every tunable value lives here. Combat windows come from the shared resolver (combat.mjs)
// and are re-exported, never duplicated. Presentation values are illustrative and safe to tune.
import { bapRules, beginner as beginnerRules, rules } from '../combat.mjs'

export { bapRules, beginnerRules, rules }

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

/**
 * The bap (GAME.md rule 1, hold to growl, release to bap): the gold zone and the bar come from combat.mjs bapRules
 * (ms after the bar opens, at the hold's charge mark) and are re-exported here, never duplicated. The guard and the
 * cheap shot are round timing (sim ms).
 */
export const bap = {
  zoneStartMs: bapRules.zone,
  zoneEndMs: bapRules.end,
  barMs: bapRules.bar,
  /**
   * Cash's guard after a landed bap, and again after his cheap shot for a bap into it: his paw up, no chew, for an
   * irregular length from its own seeded stream. He keeps it up while Mango's paw is cocked (a growl in progress).
   */
  guardMinMs: 900,
  guardMaxMs: 1400,
  /** When the guard drops he chews on: the rest of the interrupted chew, never less than this (a tell needs a chew). */
  resumeMinMs: 600,
  /** Cash's cheap shot lands this long after what earned it (a whiff, a blocked bap or a flinch). */
  cheapShotMs: 220,
  /** Beat after a cheap shot before Cash chews again. */
  recoverCheapMs: 700,
  /**
   * A swipe this soon after a chew starts is not read as a flinch: a flick begun in the recovery that crosses its
   * 32 px just after Cash starts chewing again is not a dodge attempt at this chew.
   */
  flinchGraceMs: 120,
} as const

/**
 * What Cash does after a chew (GAME.md "Beginner rules (V2 default)"): the single swat, the guard (shield, re-chew,
 * swat), the double (two swipes) and, from round two, the flurry (three swipes), each swipe with its own warning.
 */
export type BeginnerAttack = 'swat' | 'guard' | 'double' | 'flurry'

/**
 * Beginner duel (V2 default, src/sim/beginner.ts; GAME.md "Beginner rules (V2 default)"). The windows, damage,
 * nerve and off-balance lengths are rule numbers in combat.mjs `beginner` (re-exported here as beginnerRules,
 * never duplicated); these are the sequencing beats and acting values around them (sim ms).
 */
export const beginner = {
  introMs: 1400,
  rematchIntroMs: 520,
  /**
   * Chew length range (integer ms, seeded per chew) by round index (rematch count); the last entry repeats. V3 tempo
   * (decided for Zuyu, "make the other cat fight faster and more aggressively"): 1.2-1.9 s, 1.1-2.1 s and 1.0-2.3 s
   * before.
   */
  chewMs: [
    [1000, 1600],
    [900, 1500],
    [800, 1400],
  ] as readonly (readonly [number, number])[],
  /**
   * What Cash does after each chew, by round index (the last entry repeats): the taught opening, one exchange per
   * entry, then shuffled bags (seeded per seed and round index), one bag after another. A guard is the shield, a
   * short re-chew and then a single swat (the exchange always ends in an attack); a double is two swipes.
   * Round one teaches one move at a time: a plain swat, then the double (stamps, two swipes). From the first rematch the guard and a
   * multi-swipe attack come first (R1-07), so even a sharp player who KOs Cash in two exchanges has met both; round
   * two opens guard, double, flurry, and from round three the guard and the flurry open in a seeded order
   * (openingShuffled). V3 tempo: doubles and flurries more often, the guard rarer (one in six of the bag; one in four
   * before, and no flurry).
   */
  opening: [
    ['swat', 'double', 'swat', 'double', 'guard'],
    ['guard', 'double', 'flurry'],
    ['guard', 'flurry'],
  ] as readonly (readonly BeginnerAttack[])[],
  /** Per round index (the last entry repeats): the opening's order is shuffled per seed (its own stream). */
  openingShuffled: [false, false, true] as readonly boolean[],
  bag: [
    ['swat', 'double', 'double', 'swat', 'double', 'guard'],
    ['swat', 'double', 'flurry', 'double', 'swat', 'guard'],
    ['swat', 'double', 'flurry', 'swat', 'double', 'guard'],
  ] as readonly (readonly BeginnerAttack[])[],
  /** Double swat and flurry: Cash's two shoulder pulses, this long before the chew ends (both inside the chew). */
  pulseLeadMs: [700, 350] as readonly [number, number],
  /**
   * A DUCK on the double's pulse beat (from its first pulse to the warning) is forgiven (R3C2-02): the pulse looks
   * like the paw going back, so Mango pancakes and is up again this soon (ms), with no shield, no pounce and no
   * wobble, and the "wait" hint asks for the swoosh. The warning that follows is ducked as usual.
   */
  pulseDuckMs: 250,
  /** Double swat: the second warning starts this long after the first swipe went (ducked or landed). 450 before V3. */
  doubleGapMs: 400,
  /** Flurry: each next warning starts this long after the swipe before it went (ducked or landed). */
  flurryGapMs: 340,
  /** Guard: after the shield drops he chews again this long (seeded, its own stream) before the warning. 500-900 before V3. */
  rechewMs: [400, 700] as readonly [number, number],
  /**
   * He pounces on a flinch (R3C2-01): after an early duck in a chew that ends in a swipe, the warning starts at the
   * latest this long after the duck (seeded per flinch, its own stream). Shorter than the early duck's wobble
   * (beginnerRules.early), so the warning finds Mango still down and leaves its tail for a second, proper duck.
   */
  pounceMs: [100, 150] as readonly [number, number],
  /** The pounce on a flinch is on (V3 measures it both ways: GAME.md). */
  pounce: false as boolean,
  /**
   * He swats right back (V3): a quick slap in a swat's chew brings the warning this long after the slap (seeded per
   * slap, its own stream; never later than planned). The warning keeps its full length.
   */
  retaliateMs: [250, 450] as readonly [number, number],
  retaliate: true as boolean,
  /**
   * Beats before the next chew (ms, seeded per exchange on its own stream, R3C2-01): after a swat lands, after a
   * double or big slap, after a reply ran out. Ranges, so a thumb on a fixed period does not stay in step. V3 tempo:
   * 650-950, 650-1150, 950-1450 and 450-750 before.
   */
  recoverStruckMs: [450, 700] as readonly [number, number],
  recoverCounterMs: [500, 850] as readonly [number, number],
  recoverBigMs: [900, 1250] as readonly [number, number],
  recoverMissMs: [300, 550] as readonly [number, number],
  /** Presses this soon after the round ends are ignored (ms). */
  resultLockMs: 700,
  sleeperChance: 0.34,
  /** Acting: the double slap's second hit lands this long after the first; a whiff's paw holds this long. */
  doubleHitGapMs: 150,
  whiffHoldMs: 130,
  /**
   * First-minute lesson (lesson: true). bap: Cash licks his paw on Mango's warm spot; the first BAP's playful beat
   * runs bapBeatMs, or the step moves on after idleMs without one. duck: the warning holds until DUCK. reply: Cash
   * stuck with the paw up until one BAP; its two automatic swats play for replyBeatMs, then the real round starts.
   * A later playful bap in the last quietMs of the bap beat is ignored, so the warning step opens on a still Mango
   * (C2R1-08).
   */
  lesson: { bapBeatMs: 1100, idleMs: 2500, replyBeatMs: 1300, quietMs: 400 },
  /**
   * After the lesson (a device's first fight, or Help > Practice) the DUCK pad glows softly through each warning until
   * this many real perfect ducks, rematches included: the lesson's lit pad, weaned off. Cash's paw stays the tell.
   */
  duckPromptDucks: 2,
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
   * CHEWED OUT with Cash back to chewing, tie = the car alarm, sleeper = HOOD STOLEN. The win holds through the
   * judge's scorecard insert (cut 1350, card up by 1800, back on the winner at 2300); HOOD STOLEN through the push-in,
   * the side-eye, the turn (locked at about 2890) and their slow blink (3150 to 3570); the loss through the deli bag's chews, the cut
   * back to Cash and his whole smug chew (the result is up 900 ms after the knock-off, the cut back 3850 after it and
   * his gloat la-wu runs from 3650 to 6250: 5350 after the result; at 3600 the reel cut it at 4500, R2-08), so no gag
   * is cut off in the title reel.
   */
  holdMs: { win: 2600, loss: 5450, tie: 2300, sleeper: 3750 },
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
  /**
   * Mango's bap (concept 12). When the RELEASE TO BAP bar opens, his near paw cocks up off the hood (cockMs) and
   * stays up while the thumb holds. The release swings it at Cash after a short draw (anticipationMs: the cock was
   * the anticipation), landing on the counter slap's contact time (slap.contactMs) and holding and retracting like
   * it. A block bounces the paw back over bounceMs. A let-go before the gold zone, or the tell, puts it back down
   * over dropMs.
   */
  bap: { cockMs: 110, anticipationMs: 40, bounceMs: 90, dropMs: 160 },
  /** Cash's guard (concept 12): the near paw comes up in front of his chest in raiseMs and goes down in lowerMs. */
  guard: { raiseMs: 120, lowerMs: 180 },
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
    /** Eye look-at limit while the head is turned away from the rival (side-eye; was 44: the pupils hid in the corners). */
    sideEyeDeg: 36,
    /**
     * V2, the jaw on a recorded phrase (actor.ts chewVoice): it closes over voiceShutMs after the phrase ends. Under it
     * Cash chews his gum the whole chew: gumHz chomps a second, the jaw dropping gumOpenDeg over gumOpenPart of a chomp
     * and grinding shut over gumClosePart, sideways (gumSideM, alternate sides), then holding the bite; the head tilts
     * gumTiltDeg toward the grinding side and nods gumBobDeg into the bite. Where the yowl opens wider, it shows. An ear
     * flicks earFlickDelayMs after each widest opening. (Before the V2 review: a 3 degree drop with the lips sealed,
     * which the jaw samples showed opening past 12 degrees once a chew against V1's 8 to 10.)
     */
    voiceShutMs: 60,
    gumHz: 2.4,
    gumOpenDeg: 13,
    gumOpenPart: 0.25,
    gumClosePart: 0.33,
    gumSideM: 0.01,
    gumTiltDeg: 7,
    gumBobDeg: 3,
    earFlickDelayMs: 140,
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
  reach: {
    smearMax: 1.1, smearMs: 50, restMax: 1.03, lungeMaxM: 0.24, headGapM: 0.033,
    /**
     * V3 (no rubber arms): the actor never lengthens a foreleg bone any more; smear() and restMax/smearMax survive only
     * as the contact's envelope on the paw targets (PawTarget.stretch), which no bone reads. What the body leaves the
     * arm short is closed by the shoulder blade, which slides toward the goal up to scapulaM (a cat's has no collarbone),
     * in the IK pass after the lunge; a plant whose shoulder rose away from it pulls the blade down the same way.
     * Before and while a forepaw leaves the hood the weight shifts onto the planted one: the chest moves weightM
     * toward it and drops weightDropM, rolls weightRollDeg over it, the pelvis follows pelvisM.
     */
    scapulaM: 0.034, weightM: 0.016, weightDropM: 0.005, weightRollDeg: 4, pelvisM: 0.008,
  },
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

/**
 * Beginner duel (V2) acting (src/game/director-v2.ts, the V2 clips in src/render/cat/actions.ts). Sim and anim ms,
 * metres, degrees. The rule windows stay in combat.mjs `beginner` and the beats in `beginner` above.
 */
export const actingV2 = {
  /**
   * Cash's warning: the near paw goes up and BACK over his shoulder in drawMs (away from Mango, the white boot behind
   * his head), the jaw freezes, and the head and shoulders keep loading to the swat over loadMs. pawUp / pawBack /
   * pawOut: the cocked paw from his shoulder blade (m, model frame), drawn loadBackM further back over the load; the
   * front sinks crouchM into the crouch (art 01). The paw stays high over the shoulder rather than far behind it, so
   * the cocked white boot stays inside the duel lens at 360 to 430 px (it sat on the right edge before). coilM: how far
   * the chest coils back from Mango as he loads (m; 0.6 coilM more over the load). Cycle 2 (R1-05, R2-03): the paw sits
   * straight over the shoulder blade, just behind it (pawBack 0), close in toward the lens (pawOut), and the chest coils back half
   * as far, so the paw's socket stays 26-34 CSS px inside the right edge at 360, 390 and 430 (it reached 387 of 390).
   */
  warn: { drawMs: 150, loadMs: 850, pawUp: 0.13, pawBack: 0.0, loadBackM: 0.008, pawOut: 0.015, crouchM: 0.022, coilM: 0.011 },
  /**
   * Cash's forward shield: the near paw straight out at Mango's face, pad first (raiseMs up, lowerMs down). After a
   * quick slap it comes up afterSlapMs after the contact (his hit reaction first). reachFwd / reachUp / outM (toward the
   * lens) from the shoulder blade (m), the wrist bent back wristDeg so the pad leads, the head pulled back headBackM
   * behind it. A clack knocks it back blockM and it springs back.
   */
  shield: { raiseMs: 110, lowerMs: 170, afterSlapMs: 190, reachFwd: 0.19, reachUp: 0.07, outM: 0.02, wristDeg: 45, headBackM: 0.022, blockM: 0.022 },
  /**
   * A double swat's shoulder pulse: one pump over ms, the near shoulder up liftM, the chest heaving heaveM. On each
   * pump the near paw (actions.ts pulseCock) lifts stampUpM up and stampFwdM toward Mango and stamps the hood (the
   * second secondK times harder): low and planted, never the warning's paw pulled back nor the shield's paw out
   * (cycle 2: picture readers ducked at a cocked-back pulse paw on 24 of 24 doubles). Any shield is lowered
   * shieldLeadMs before the first pump, so the forward paw means the shield only.
   */
  pulse: { ms: 260, liftM: 0.034, heaveM: 0.022, stampUpM: 0.065, stampFwdM: 0.035, secondK: 1.25, shieldLeadMs: 100 },
  /**
   * Mango's V2 paw (BAP fires on press: the paw moves on the input's frame). anticipationMs of shoulder draw, contact
   * at contactMs, holdMs on the cheek (the pose pause is the light preset), retract by retractMs, settled by resumeMs.
   * Clack: the pad meets the shield and bounces back over bounceMs, the body staggers. Whiff: the paw reaches
   * reachMs, holds (the whiff event's holdMs) and drops. A hitting swat draws up drawUpM and arcs over arcUpM (m) so it
   * comes down onto the cheek, and the front of the body rises into it (riseK of the rear-up). faceLensK: how far his
   * neck and head turn back to the lens (and the chin down onto the target) through the reach (0: none).
   * Cycle 2 (C2R2-05, the quick slap read as a jab): a 60 ms draw with the elbow up and bent and the wrist cocked
   * back wristCockDeg, then the forearm unfolds down onto the cheek at 115 ms; the body lunges only slapLungeK of the
   * reach the planted cat lacks (the rest is the rise and the arm) and the wrist flicks flickDeg on the way off.
   */
  bap: { anticipationMs: 60, contactMs: 115, holdMs: 40, retractMs: 280, resumeMs: 520, bounceMs: 130, reachMs: 95, drawUpM: 0.075, arcUpM: 0.12, riseK: 0.3, faceLensK: 1.2, wristCockDeg: 40, flickDeg: 30, slapLungeK: 0.55 },
  /**
   * Pancake (perfect and early duck): flat in squashMs, held for holdMs, up in riseMs; chest and haunches drop (m),
   * the elbows splay splayDeg. Cycle 2 (C2R2-06): dropM was 0.112 and sank the chest 65-70 mm and the forelegs 8-39 mm
   * into the hood (ending(true).gaps); flat now comes from the splay and the low head. rearTailDeg: the V2 rear-up
   * lifts the tail so it stays over the hood.
   */
  pancake: {
    squashMs: 72, holdMs: 360, riseMs: 190, dropM: 0.05, pelvisDropM: 0.08, splayDeg: 30, rearTailDeg: 22,
    /**
     * V3: a fresh DUCK while already down: the renewed press (in, hold, out ms), the extra chest drop and the shoulder
     * blades' squash (m). Pass 3: the glance up at the hanging paw in the reply (from glanceDelayMs after the reply
     * opens, over glanceMs): eyes up glanceEyeDeg, head up glanceHeadDeg.
     */
    renew: { inMs: 16, holdMs: 40, outMs: 140, dropM: 0.012, shoulderM: 0.01 },
    glanceDelayMs: 90, glanceMs: 140, glanceEyeDeg: 16, glanceHeadDeg: 9,
  },
  /**
   * Cash stuck with the paw in the air after a perfect duck: teeter period and roll (deg), lean onto the swing (m); a
   * ducked swipe hangs overM higher than the classic whiff (8.5 cm over the ducked cheek), a gap over the pancake.
   * A counter yanks it back over yankMs from the press, while Mango pops up from under it.
   * missHangMs: a ducked swipe with no reply (a double's first) holds out over Mango that long before it comes back (pass 3: 150-250 ms).
   */
  stuck: { teeterMs: 340, teeterDeg: 3.5, leanM: 0.03, overM: 0.045, yankMs: 150, missHangMs: 200 },
  /** Mango struck (V2): the body's recoil scale (1 = V1's; less keeps his head in the closer duel lens). */
  struckBodyK: 0.35,
  /** Off balance (the wobble clip): the body rolls rollDeg, the chest chestDeg and the head headDeg more; lids squint. */
  wobble: { rollDeg: 7, chestDeg: 4, headDeg: 9, lids: 0.42 },
  /**
   * The double slap: part way up on the hind legs for the pair (rearK of the full rear-up; the lens keeps his head),
   * stepping stepInM toward Cash as he rears so the lean back keeps his face inside the closer duel lens.
   */
  double: { rearK: 0.7, stepInM: 0.12 },
  /**
   * Big slap (the signature): up on the hind legs (rearK of the full rear-up, so the windup stays in the duel frame)
   * for rearMs and a windup of windupMs (the paw goes up and back), then the haymaker:
   * contact swingMs after it leaves. Cash's head snap is the big hit reaction; without a KO the lens cuts in on his
   * face punchInMs after the contact (once the head snap has peaked: his face is in the shot) and back to the duel
   * punchHoldMs later (never in reduced motion or the replay). stepInM: he steps in toward Cash as he rears (m), so
   * the rear-up's lean back keeps his head inside the tighter duel lens through the windup. hitStopMs: both cats hold
   * on the contact (presentation only), and a KO's launch waits it out (the heavy preset's 55 ms elsewhere).
   */
  big: { windupMs: 130, swingMs: 85, rearMs: 560, rearK: 0.62, punchInMs: 180, punchHoldMs: 620, stepInM: 0.15, hitStopMs: 220 },
  /** Presentation hit-stops and camera pushes for timed play (masher taps keep the light preset). */
  spectacle: {
    perfectDuckMs: 120,
    counterMs: 150,
    duckPush: 0.42,
    counterPush: 0.38,
    duckPushMs: 220,
    counterPushMs: 260,
    slowMo: 0.38,
    slowMoMs: 220,
  },
  /**
   * Lesson: Cash licks his paw (period lickMs); the playful bap reaches his cheek at contactMs. The first laugh: the
   * lens cuts in on his face punchInMs after the contact for punchHoldMs (shorter if the lesson's warning would come
   * within homeLeadMs of the cut back; never in reduced motion or the replay), while he whips his head round, ears
   * flat, then slowly turns back to stare Mango down (boop clip, dur boopMs).
   */
  lesson: { lickMs: 520, contactMs: 110, punchInMs: 40, punchHoldMs: 520, homeLeadMs: 380, boopMs: 1150 },
  /**
   * Eyes in the fight stance (both modes; the cats4 eyes): resting lids cashLids / mangoLids (0 open .. 1 shut). Outside a
   * blink and an expressive clip (actor.ts LID_ACCENTS) the lids never close past lidMax, so the iris and the slit pupil
   * show at phone size (before: Cash's duel lids summed to 0.48-0.69, hiding 55-79% of the eye). The eyes turn at most
   * limitDeg toward the rival, so the pupil stays toward the lens instead of in the far corner.
   * The eyeline cheat (V2 face-off, cycle 3): a painted pupil reads only when the eye points within about 20 degrees of
   * the lens, and glaring straight at the rival left Cash's near eye 50-100 degrees off it in the chew and the warning.
   * The eyes aim cheat* of the way from the rival's head toward the lens and the head turns headCheat* degrees to it (neck
   * and head share it like the chew's attitude), so the near pupil faces the camera while the glare still crosses to the
   * rival.
   */
  eyes: { cashLids: 0.2, mangoLids: 0.24, lidMax: 0.4, limitDeg: 28, cheatCash: 0.3, cheatMango: 0.22, headCheatCash: 12, headCheatMango: 8 },
  /**
   * The GLB's 'hackles' morph (the fur fins along the back stand up) in the V2 face-off, weighted by the face-off: Cash
   * bristles more than Mango (cycle 3; before, the morph was never driven in a duel and only the spine scale showed).
   */
  hackles: { cash: 0.6, mango: 0.35 },
  /**
   * V2's fighting crouch (WIP, after the stance branch): degrees and metres on the rest skeleton, weighted by the face-off
   * and eased out over easeMs while a strike, the duck, a hit reaction or the ending runs (actor.ts CROUCH_OFF).
   * chestDropDeg: the spine pitches down and the chest back up (the chest sinks between the forelegs); archM: the
   * mid-back rises; neckDeg / headDeg: the neck reaches low and forward, the head pitches back up on the glare;
   * elbowDeg: the forelegs bend over the planted paws; tail: per-joint pitch added (the plume up).
   */
  crouch: {
    easeMs: 72,
    mango: { rootBack: 0.004, chestDropDeg: 9, archM: 0.024, neckDeg: 24, headDeg: -18, elbowDeg: 12, tail: [-8, 4, 8, 10, 12, 14] },
    cash: { rootBack: 0.004, chestDropDeg: 12, archM: 0.03, neckDeg: 28, headDeg: -22, elbowDeg: 16, tail: [10, 2, -2, -2, 8, 16] },
  },
  /**
   * KO crash: the open box Cash lands in (box_1) skids and turns under him instead of tumbling. Its random pitch
   * and roll spin is scaled by tumbleK and its turn by turnK (same draws: the rest of the scatter is unchanged).
   * Unscaled, a simulation of the same draws ends it tipped past 45 degrees in about 80% of KOs, and in the v2big
   * capture its walls hid him in 3 of 8 seeds (half in 2 more); scaled, he lies in the upright box in all 8.
   */
  koBox: { tumbleK: 0.15, turnK: 0.4 },
} as const

/** Rendering budget. */
export const render = {
  maxPixelRatio: 1.5,
  minRenderScale: 0.6,
  shadowMapSize: 1024,
  /**
   * Drawn-frame period cap: a faster display draws every n-th refresh, the fewest frames that keep about 60 fps,
   * evenly spaced (src/game/pacing.ts RefreshMeter). Input is handled at once and forces the next refresh to draw
   * at any stride, so the stride sets only how soon a game event (the tell) shows and how much the GPU works: 60
   * and 90 Hz draw every refresh (the only even cadence under 90 is 45 fps, later than a 60 Hz phone shows the
   * tell), 120 Hz every second (60 fps, half the GPU work), 144 and 165 Hz every second (72, 82 fps; every third
   * would be 48 and 55), 180 and 240 Hz every third and fourth (60). Also the frame budget until the display's
   * refresh is measured.
   */
  targetFrameMs: 16.7,
  /**
   * The display's refresh (src/game/pacing.ts RefreshMeter): the percentile of the last `samples` back-to-back rAF
   * intervals in [minMs, maxMs], once minSamples were seen, re-estimated every `every` intervals; stride =
   * max(1, floor(targetFrameMs / period + strideTol)), the tolerance absorbing a measured 120 Hz period of up to
   * 8.56 ms. The period never lengthens by more than longerTol past the shortest estimate this session (measured
   * under the poster before any frame is drawn) while the GPU timer reads idleShare of the longer period or more,
   * or without a timer: a GPU that misses every other refresh is not a 30 Hz display.
   */
  refresh: { samples: 120, minSamples: 30, every: 10, minMs: 3, maxMs: 60, percentile: 20, strideTol: 0.05, longerTol: 0.15, idleShare: 0.5 },
  /**
   * Dynamic resolution (src/game/pacing.ts ResolutionGovernor): a tenth down only when the frame-interval EMA
   * (weight `ema` per judged frame; intervals over judgeMaxMs are hitches, not judged) is over budget x slow for
   * slowForMs AND the GPU is the bottleneck (the main thread idle, interval minus work, for gpuShare x budget, and
   * the GPU time, where there is a timer, over gpuShare x budget too: the median over gpuFrames judged frames, as
   * its readings spike; a timer silent for gpuStaleMs is none). A step down must improve the interval by probeGain
   * within probeMs / probeFrames or it steps on (with a timer, while the GPU is still over gpuShare x budget, and
   * once the GPU fits a gain over probeNone keeps it; without one, up to probeSteps tenths), else it is undone and
   * step-downs back off (backoffMs, doubling). Budget = the display's measured cadence, not a fixed 16.7 ms. Up again after
   * upWaitMs at or under budget x fast (doubling when a step down follows a step up within upHeldMs). On the
   * desktop stand-in for a GPU-bound phone (a 2880 x 6240 canvas drawing every call three times), the timer read a
   * median 23, 19, 15.5 and 11.5 ms at scales 1, 0.9, 0.8 and 0.7, with single readings up to 38 ms, and in two
   * runs of four the next shot's load rose as much as a tenth took off (so a tenth is not judged by its GPU time).
   */
  governor: {
    step: 0.1,
    ema: 0.05,
    gpuFrames: 45,
    judgeMaxMs: 250,
    gpuStaleMs: 2000,
    slow: 1.2,
    fast: 1.06,
    slowForMs: 1200,
    upWaitMs: 4000,
    upWaitMaxMs: 64000,
    upHeldMs: 8000,
    gpuShare: 0.75,
    probeMs: 1500,
    probeFrames: 45,
    probeSteps: 3,
    probeGain: 0.08,
    probeNone: 0.02,
    backoffMs: 20000,
    backoffMaxMs: 160000,
    settleMs: 300,
  },
  /**
   * The governor's instruments, the GPU timer query and the message that times a frame's whole main-thread work, run
   * on one drawn frame in this many and their readings are held in between: its averages span seconds. At a 4x CPU
   * throttle, against the same build without the GPU timer (probe on every frame), timing every frame raised the rAF
   * callback p50 by a median 1.0 ms (9 interleaved pairs, -6.5 to +7.8 ms); sampling both one in four, by 0.4 ms
   * (10 pairs, -0.9 to +6.0 ms).
   */
  sampleEvery: 4,
  /** Frames the governor does not judge (ms): after the first frame, a resume or a restored context, and after a catch-up lands, a tap or a camera cut. */
  quietMs: { boot: 3000, resume: 1500, catchUp: 500, tap: 300, cut: 400 },
  /** A camera move between drawn frames this big is a cut (metres, degrees of fov). */
  cut: { moveM: 0.35, fovDeg: 2 },
  /**
   * Main-thread budget (ms) of one slice of a silent catch-up (replay start, replay skip, a title demo's skip-in).
   * Slices run back to back as separate tasks, so input is handled between them; the last frame stays up meanwhile.
   * Under a long task (50 ms) with a pose's overshoot. At a 4x CPU throttle (tie round, seed 7, n = 2 each),
   * Replay tap to the first replay frame took 940-1176 ms in 8 ms slices, 442-620 in 16, 362-389 in 33, against
   * 421-426 ms in one 378-396 ms task at 93c66a3; the skip 348-369, 172-225, 128-131 against 133-210 ms.
   */
  catchUpSliceMs: 33,
  /**
   * Late input at window closes (src/game/pacing.ts InputHold): a closing window (the tell's, the counter's, the
   * finisher's, the RELEASE TO BAP bar's end) waits past deadline + graceMs for the given percentile of the last
   * `samples` input deliveries (event timeStamp to handler, one per event), minus the grace, plus safetyMs, at
   * most maxMs; nothing until minSamples were seen. A delivery later than the most any hold covers is a hitch and
   * is not kept. Zero while input arrives within the grace, so the nominal timeline is unchanged; human rounds only.
   * maxMs from real CDP touches in a seed-7 fight (desktop Edge, 128 deliveries per throttle): at 1x delivery took
   * a median 38 ms (p95 49), 40 % of deliveries later than the grace, and the hold settled at 11-14 ms (2 % left
   * late); at 4x, a median 63 (p95 154), 84 % late, hold 52-58 ms with this cap (16 % left late; a 40 ms cap left
   * 33 %, 100 ms 6 %); at 6x most deliveries are beyond any hold. The cost is the hit landing on screen that much
   * later (4x: 128-175 ms after the close against 112-121 without the hold, about one 4x frame): 80 ms keeps it
   * within about two frames of a 20-30 fps phone while rescuing most of its late swipes.
   */
  inputHold: { samples: 32, minSamples: 6, percentile: 95, safetyMs: 4, maxMs: 80 },
  /**
   * A lost WebGL context the browser has not given back after this long (ms) is gone: the pause screen asks for a
   * reload instead of a resume that cannot come.
   */
  contextGoneMs: 4000,
  /**
   * Load-time caps (px, longest side) for set textures the camera only ever sees small (src/render/stage.ts): each is
   * resampled once before its first upload. Measured by swapping in the resampled copy and re-rendering 50 frames of
   * the seed-7 attract, tie and loss + hood-stolen rounds at 390x844 and 430x932: no pixel moved more than 11 of 255
   * levels, at most 0.05 % of pixels moved more than 4 (props, props_shadow, street_grunge, steam, street_props: none).
   * Saves 18 MiB of 157. Captures: captures/perfb/tex (not committed).
   */
  textureCaps: { street_el: 256, train_body: 512, street_bg_near: 512, props: 256, props_shadow: 256, street_grunge: 256, steam: 256, street_props: 256 },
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
  /** Fighter contact blob on the sedan hood: darker and wider than a spectator's, under the planted paws. */
  fighterBlob: { opacity: 0.38, width: 0.34, length: 0.5, forward: 0.06, lift: 0.003 },
  /** The sleeper's curl on the hood: a rounder, darker pool so the grey kitten separates from the metal. */
  sleeperBlob: { opacity: 0.5, width: 0.28, length: 0.32, forward: 0.02, lift: 0.003 },
} as const

/** Audio levels. */
export const audio = {
  /** 0.9 until the paw's spray rolled off (procedural.ts PAW.sprayHz): the round had lost 0.4 LU against V1's. */
  master: 0.95,
  music: 0.0,
  /**
   * Mango's held growl over the recorded takes (src/audio/synth/sampled.ts `sampledGrowl`; docs/CUES.md "The held
   * growl"): its level and its press's rasp (dB), the bite (x the onset's body at 12 ms), full voice by `full` s, the
   * swell (dB) reached at `swellAt` s, and the onset take's equal-power handoff to the loop (s).
   */
  growl: { gainDb: 1, raspDb: 7, bite: 1.5, full: 0.4, swellDb: 1.4, swellAt: 1.0, handoff: [0.26, 0.36] },
  /**
   * Levels (dB) of the cat voices that ride on a called cue (src/audio/layers.ts LAYERS; docs/CUES.md "Layers"):
   * Cash's spit on his whiffed swipe, Mango's spit in the BIG SLAP, Mango's grumble when his bap is blocked, Cash's
   * grumble as his guard comes back up.
   */
  layerDb: { swipeSpit: -3, finisherSpit: -2, blockedGrumble: 4, guardGrumble: 6 },
  /**
   * The BIG SLAP's level split (src/audio/synth/sfx.ts finisherSlap; docs/CUES.md "The BIG SLAP"). Linear gains.
   * `paws`: the paws that land, [delay s, rate x the pitch, gain]. `thwack`: white noise band-passed (Q `q`), its
   * centre gliding from `from` to `to` Hz over `glide` s, from `at` s: `peak` at 3 ms, `hold` at `holdAt` s, gone
   * by `end` s. `drive`: the paws, the crack and the thwack through a tanh of this span (0: clean), then `body`
   * (the tanh's own gain taken out: the driven body peaks at `body`), after a `bodyHpHz` high-pass (the paws' knock
   * under 300 Hz bought the master limiter's gain reduction, not phone level). The boom (felt on headphones, nothing
   * on a phone), the sub punch and the room tail start `lowAt` s after the paw. In 20 rounds its loudest 50 ms in
   * the phone band is -10.4 to -10.0 dB, over every counter slap (-12.3 to -11.3) and bap hit (-11.9 to -11.5);
   * alone it peaks at -0.9 dBFS with the limiter off (docs/CUES.md "V2 sound").
   */
  finisher: {
    pan: 0.1,
    crack: 0.25,
    paws: [[0, 0.85, 1], [0.018, 0.92, 0.85], [0.037, 1.0, 0.7]] as ReadonlyArray<readonly [number, number, number]>,
    thwack: { at: 0.03, peak: 1.2, hold: 1.1, holdAt: 0.05, end: 0.11, from: 1400, to: 850, glide: 0.08, q: 0.7 },
    drive: 4,
    body: 0.8,
    bodyHpHz: 300,
    boom: 0.12,
    punch: 0.12,
    room: 0.18,
    lowAt: 0.06,
  },
  /**
   * V3: the pads' own sounds (src/audio/synth/sfx.ts padDuck and padBap; docs/CUES.md "Every press sounds"). Each V2
   * press plays one at the press, under the ruling's sound. Per press it varies ± `varyDb` of level and ± `varyBand`
   * of its band (seeded, so a replay sounds the same). A flurry gets lighter, never silent (cues.ts `crowd`): each
   * press of either pad within `crowdMs` of the last ones is `crowdStepDb` quieter per press in that window, down to
   * `crowdFloorDb`, and the two pads share the count. `minGapMs` is the hard cap: a second press of one pad closer than
   * this (faster than any thumb) is not sounded again.
   */
  pad: { varyDb: 1, varyBand: 0.08, crowdMs: 400, crowdStepDb: 1.2, crowdFloorDb: -6, minGapMs: 40 },
  /**
   * The first press's one-shots, asked for before the context runs (a phone resumes it at touchend): those at most this
   * old (ms) when it starts still sound, moved up to it (engine.ts replayPending). Older ones are dropped.
   */
  unlockKeepMs: 1000,
  /**
   * The recorded voices (cats.mp3, phrases.mp3) when their load fails (a dropped connection, a truncated download):
   * fetched again on a later press (engine.ts unlock), at most every `everyMs` and `tries` times in all. Until then a
   * cat's cue plays nothing (SOUND.md: no synthetic creature takes over); the pads, contacts and street still sound.
   */
  voiceRetry: { everyMs: 3000, tries: 4 },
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

/**
 * Impact effects (src/render/fx): in-world comic punctuation on every contact (art 04, 05, 06). Each one is spawned
 * from the director's audio cue for that contact at the cue's own sim time and animated in show time, so it slows
 * with the KO slow-mo and plays the same live, in capture seeks, in the anim lab and in the instant replay.
 * Screen sizes are a share of the frame width; world sizes in metres; times in show ms; colours sRGB.
 */
export const fx = {
  /** Comic impact star at a slap's contact: a flipbook of 4 drawings, each held frameMs (about 2 frames at 60 fps). */
  star: {
    frameMs: 34,
    /**
     * Sprite width as a share of the frame width (the drawn burst fills about 87% of it). The second counter bursts
     * bigger than the first (art 05's 2x COUNTER); the timeout swat is the biggest.
     */
    size: { counter1: 0.19, counter2: 0.24, struck: 0.185, swat: 0.205 },
    /** Per drawing: the burst pops in, opens out, breaks up. */
    scale: [0.9, 1, 1.07, 1.12],
    opacity: [1, 1, 0.94, 0.78],
    /** Per drawing, how far the burst has blown outward from the face (star widths). */
    drift: [0, 0.05, 0.12, 0.2],
    /**
     * Placement: the star bursts out of the contact toward the attacker's face (the struck head recoils the other
     * way), tipped up the screen by upBias, as close to the contact as it can while its disc (coverK of the drawn
     * burst) stays clear of all four eyes (by guard.eyeM) and most of both mouths (mouthK of its radius), at
     * minAway..maxAway star widths out. Turning off that line costs turnCost per 90 degrees; when nothing clears, the
     * star shrinks (up to 24%) before it gives up.
     */
    upBias: 0.6,
    minAway: 0.12,
    maxAway: 1.1,
    turnCost: 0.5,
    coverK: 0.92,
    mouthK: 0.55,
    /** Drawn this far toward the lens from the contact so the paw and cheek it bursts from never cut it (m). */
    pullM: 0.12,
    /** Random tilt per burst and the turn per drawing (degrees). */
    tiltDeg: 18,
    spinDeg: 7,
  },
  /** White flash on the struck cheek, two frames (none in reduced motion: no flashes over faces). */
  flash: { ms: 42, size: 0.13, opacity: 0.95, pullM: 0.06 },
  /**
   * Faces stay readable: trails, sparks and dust fade out over both cats' eyes and mouths (radius eyeM / mouthM around
   * each, feathered over featherM, all in metres at the face, plus the mark's own half width); sparks also keep off
   * the whole face (faceM around its middle, halfway from between the eyes to the mouth). eyeCoreM is the eye itself:
   * a star whose face moves into it fades out as its edge crosses the eye.
   */
  guard: { eyeM: 0.012, mouthM: 0.012, featherM: 0.012, faceM: 0.045, eyeCoreM: 0.005 },
  /**
   * BIG SLAP (art 06): a gold smear ribbon along Mango's paw path through the swing and the hit, built from the paw's
   * recorded positions. It opens on the release (the windup voice stops) and closes followMs after the contact, or
   * openMs after the release when no contact or whiff follows (the director's contact lands 85 ms after it); each
   * stretch fades lifeMs after the paw passed it and at most lenMs of path shows. Width follows paw speed between
   * speedMs[0] and speedMs[1] (m/s), so the slow windup and the frozen hit pause leave no smear. A gold flash
   * (flashSize of the frame width, flashMs) marks the hit.
   */
  smear: { halfWidthM: 0.026, lifeMs: 200, lenMs: 120, followMs: 90, openMs: 100, speedMs: [2.5, 8], flashSize: 0.15, flashMs: 32 },
  /**
   * Gold sparks off the BIG SLAP contact (instanced sprites, ballistic with drag, seeded per hit): sprayed up and out
   * of the struck cheek (outK along the head-to-cheek line, upK up, swingK along the swing) in a spreadDeg cone, some
   * toward or away from the lens (depthK). Every 4th is a twinkle, every 4th a round speck, the rest streaks.
   */
  sparks: {
    count: 18,
    speedMs: [0.6, 1.8],
    gravityMs2: 2.6,
    drag: 2.4,
    lifeMs: [260, 480],
    sizeM: [0.006, 0.013],
    streakMs: 22,
    spreadDeg: 70,
    outK: 0.8,
    upK: 1,
    swingK: 0.15,
    depthK: 0.45,
  },
  /**
   * V2: the swooping trail of Cash's warning (src/render/fx/layer.ts drawWarn), in Cash's cyan with a white core, along
   * the swipe's own arc (lifted liftM at its middle) from startU to endU of the way from his cocked paw to Mango's near
   * cheek. It draws on in drawMs, a brighter band flows along it every flowMs (still in reduced motion), it fades in
   * fadeMs when the swipe leaves or Mango ducks. A chevron (chevronM long) points it at his face.
   */
  warn: { halfWidthM: 0.0085, coreHalfWidthM: 0.0028, liftM: 0.07, startU: 0.1, endU: 0.86, drawMs: 170, flowMs: 520, fadeMs: 90, opacity: 0.72, chevronM: 0.03 },
  /**
   * V2 clack (from the stopped fx track, its wider puff scaled about 1.3x for the wider duel lens): where Mango's paw
   * meets Cash's shield paw, count grey puffs and fur loose from both paws burst out across the screen (spreadM in
   * lifeMs), sizeM growing, pulled pullM toward the lens; normal blend at opacity.
   */
  blocked: { count: 5, fur: 2, spreadM: 0.085, sizeM: [0.032, 0.088], lifeMs: [220, 340], opacity: 0.84, pullM: 0.08 },
  /**
   * Motion lines along a swiping paw (art 04): thin tapered strokes beside the path, each stretch fading lifeMs after
   * the paw passed it, at most lenMs of path and maxFrac of the frame width on screen, only where the paw moves faster
   * than speedMs. Cash: two white lines on his strike and on the swipe over the ducked Mango. Mango: two warm arcs on
   * each counter slap (art 05's motion arc). Offsets are metres across the path, toward the top of the screen.
   */
  lines: {
    cash: { offsetsM: [0.024, 0.046], halfWidthM: [0.0034, 0.0026], lenMs: 70, lifeMs: 100, fadeMs: 80, speedMs: [3, 7], maxFrac: 0.28 },
    mango: { offsetsM: [0.02, 0.04], halfWidthM: [0.003, 0.0022], lenMs: 40, lifeMs: 80, fadeMs: 70, speedMs: [5, 12], maxFrac: 0.34 },
  },
  /**
   * Dust (normal blend) pulled pullM toward the lens so the hood, paws and box walls never bury it. Duck: puffs out
   * from the outer sides of Mango's front paws on the hood and a few loose tufts of fur. Boxes: puffs out of both ends
   * of the open box's rim (rimK of its height; rimM of its half width out from the middle) and from its bottom corners
   * along the ground (baseM out, baseFwd of its half depth toward the lens, groundY high), each kept inside the frame
   * (inFrame of its half width). Without the set's box the pile is taken to be around Cash (rimUpM above his hips,
   * fallbackHalfM wide and deep).
   */
  dust: {
    duck: { count: 7, fur: 4, sizeM: [0.028, 0.078], riseM: 0.04, driftM: 0.11, spreadM: 0.06, lifeMs: [280, 440], opacity: 0.58, pullM: 0.1 },
    boxes: {
      rim: 6,
      base: 7,
      sizeM: [0.09, 0.24],
      riseM: 0.14,
      driftM: 0.2,
      rimK: 0.8,
      rimM: [0.15, 0.6],
      baseM: [0.35, 0.8],
      baseFwd: [0.45, 0.7],
      groundY: 0.03,
      rimUpM: 0.1,
      fallbackHalfM: [0.38, 0.32],
      inFrame: 0.84,
      lifeMs: [520, 800],
      opacity: 0.8,
      pullM: 0.3,
    },
  },
  colors: {
    /** Impact yellow (art 05), its pale highlight and the warm white core; the orange rim keeps it off a bright sky. */
    impact: '#ffd21c',
    impactHi: '#fff1a6',
    core: '#fffbec',
    impactRim: '#e8660c',
    /** Cash's colour (the HUD's cyan) for the burst on Mango, so a glance tells who got hit. */
    struck: '#38e4ff',
    struckHi: '#d4fbff',
    struckRim: '#0b6f96',
    gold: '#ffbf1f',
    goldHot: '#fff2c2',
    /** Sparks cool from a hot gold through deep gold to an ember. */
    sparkHot: '#ffe48f',
    spark: '#ffb31a',
    ember: '#ff7a12',
    line: '#fff6e6',
    arc: '#fff0b8',
    dust: '#d2bfa2',
    fur: '#f0a352',
    boxDust: '#c9b595',
    /** The V2 clack's dull puff, and the white fur off Cash's shield paw. */
    blockDust: '#a59a8c',
    furWhite: '#f4ece0',
  },
  /** Reduced motion: smaller, shorter, fewer sparks, puffs and lines, no flash over a face. */
  reduced: { size: 0.78, life: 0.7, sparks: 0.4, dust: 0.5, lines: 0.5 },
  /** Fixed pools (no allocation while playing) and the paw path history (samples; the quarter-speed capture steps 240 Hz). */
  capacity: { effects: 16, sprites: 64, ribbons: 10, ribbonPoints: 24, history: 160 },
} as const

/**
 * The ending (src/game/ending.ts): hood contact and the three result gags (CatBeef-V2/PLAY.md, ART.md "Hood contact
 * • P0"). Times are ms from each gag's trigger (show time), distances metres.
 */
export const ending = {
  /** Contact solve: a resting body's lowest skinned vertex over the hood sits this far above the hood top. */
  clearanceM: 0.002,
  /** Heightfield node spacing (m) baked from the hood_surface triangles at load. */
  fieldStepM: 0.01,
  /**
   * The sleeper's curl (art 07): belly down on the hood, forelegs folded flat under the chin, hind legs tucked
   * along the flank. Joint angles in degrees (rx pitch, ry yaw, rz roll); the contact solve sets the height.
   * rootPitch/rootRoll lay the bent body down on the hood (searched on a grid against every skinned vertex): untilted,
   * the contact solve rested the chest and forepaws and held the hips 40 mm and the tail 57-66 mm in the air; tilted,
   * through HOOD STOLEN the hips rest at +2 mm, the belly and folded paws at +0.1..+8.3, the chest over the forelegs
   * at +8..+12 and the tail at +14..+17 (tools/ending-probe.mjs). upperarmR: the roll lifts the right foreleg, which
   * reaches back down. neck/head: the head is lowered toward the forepaws (its lowest point +96 mm over the hood, was
   * +136; the contact is unchanged) with the sleeping face still to the lens; pitched further, the lens saw only the top
   * of the head. Not yet art 07's tight donut: tucking the forearms under the chest lifted the whole body 20-35 mm.
   */
  curl: {
    rootYaw: -24,
    rootPitch: -5,
    rootRoll: -8,
    pelvis: [0, -68, 0],
    spine: [0, 54, 0],
    chest: [-12, 52, 0],
    neck: [22, 50, 0],
    head: [4, 38, -28],
    upperarm: [-70, 0, 0],
    upperarmR: [6, 0, 0],
    forearm: [25, 0, 0],
    paw: [0, 0, 0],
    thigh: [-40, 0, 0],
    shin: [110, 0, 0],
    hock: [-60, 0, 0],
  },
  /**
   * HOOD STOLEN, both rivals seated fully on the hood either side of the sleeper (ART.md step 3's fallback: no real
   * surface beside the car reaches the hood lip, about 1 m up, while a cat on the 0.15 m sidewalk stands about 0.75 m
   * tall even reared up). Sit pitch about the forepaws, deg.
   */
  sitDeg: 26,
  /**
   * How far the seated rivals' shoulders settle (m) so the forelegs reach the hood with slack to spare: the double take
   * (actions.ts outraged) lifts the chest 12 mm. At 0.03, on the cats4 bodies, Mango's right forepaw hung 5.5-6.2 mm
   * over the hood at the cut and up to 11.2-12.1 mm through his take (his left up to 6.2, Cash's left up to 5.3 through
   * his); at 0.045 every seated forepaw stays at +1.0..+2.3 mm through HOOD STOLEN on sleeper seeds 1, 4, 7 and 11
   * (tools/ending-probe.mjs), the elbows a little bent at rest (0.04 still let Mango's right forepaw rise to 3.1 mm).
   */
  sitShoulderDropM: 0.045,
  /**
   * Sleeper gag (art 07, PLAY.md): after the double take and the glare, the lens pushes in from the low wide to the
   * two rivals (pushAtMs, over pushMs: their heads about twice the size); their eyes slide to each other first (a
   * side-eye, eyesAtMs over eyesMs), then their heads turn slowly after them (turnAtMs over turnMs, Cash cashLagMs
   * later) past where the aim alone would stop (extraYawDeg; the chest chestYawDeg), an ear flick as they lock, and
   * one slow shared blink (ms after the cut). They have locked eyes about 2.9 s after the cut; the title reel holds
   * HOOD STOLEN through the blink (attract.holdMs.sleeper).
   */
  sleeperGag: { takeAtMs: 260, cashTakeLagMs: 300, takeScale: 1, pushAtMs: 1050, pushMs: 850, eyesAtMs: 1550, eyesMs: 180, turnAtMs: 1950, turnMs: 850, cashLagMs: 90, extraYawDeg: 0, chestYawDeg: 6, blinkAtMs: 3150, blinkMs: 420, earsAtMs: 2950, stirAtMs: 2300, downDeg: 22 },
  /**
   * The same gag, short, for a skipped reveal (R1-09's tap after the KO): the player is already tapping, so the take
   * comes at once (its curve takeScale times as long), the glare goes down on the kitten, the eyes slide and the heads
   * turn to each other, all inside about 1.2 s. The catch-up lands up to flow.catchUp.skipStrideMs into the gag, so
   * nothing starts before 200 ms; Cash's look locks at turnAtMs + cashLagMs + turnMs = 1200 ms after the cut, and a tap
   * rematches only sleeperQuickHoldMs after that (app.ts rematchOpen): a fast second tap still sees the glare and the
   * look.
   */
  sleeperGagQuick: { takeAtMs: 200, cashTakeLagMs: 90, takeScale: 0.6, pushAtMs: 200, pushMs: 600, eyesAtMs: 640, eyesMs: 110, turnAtMs: 760, turnMs: 380, cashLagMs: 60, extraYawDeg: 0, chestYawDeg: 6, blinkAtMs: 1500, blinkMs: 380, earsAtMs: 1200, stirAtMs: 900, downDeg: 22 },
  sleeperQuickHoldMs: 120,
  /**
   * V3 (art 03): the sleeper is a kitten built at runtime from cat_base (the 'sleeper' grey tabby coat), so it follows
   * any rebuild of the base mesh: the whole body at `scale`, then by bone scale a bigger head (head, ears and eyes with
   * it), shorter legs (`legs` on the upper limb bones, the lower ones with them) and a shorter tail (`tail` on its root).
   */
  kitten: { scale: 0.64, head: 1.38, legs: 0.84, tail: 0.74 },
  /**
   * V3 (art 03): one soft contact shadow under each resting contact on the hood (each rival's two forepaws and its
   * haunch, the kitten's belly), laid on the hood heightfield along the hood's slope: width across the cat, length
   * along it (m), how far it rides above the metal (m) and its centre forward of the anchor along the cat's facing (m).
   */
  contactShadow: { paw: [0.075, 0.105], haunch: [0.22, 0.24], belly: [0.2, 0.17], liftM: 0.0025, pawForwardM: 0.012 },
  /**
   * V3, "on a big hit, one spectator ducks late" (director.ts spectatorLateDuck): the spectator the lens sees dives flat
   * delayMs after a big slap, once the others have oohed; in a KO, koDelayMs after Cash lands in the box pile beside it
   * (the box-pile lens sees the fence regular only from just before the crash, and the boxes the crash throws pass in
   * front of it 200-350 ms after it, so the dive comes first). It must be in the shot: its head within edgeX of the
   * frame's centre (NDC), between topY and bottomY of the frame height (clear of the HUD bands), and not behind a
   * fighter's body on screen (its bones' screen box, padded by bodyPadX/Y in NDC: the box also covers the car between
   * the two of them). Without a KO the dive waits for the lens to come home from the big slap's punch-in
   * (director-v2.ts) and comes delayMs after that.
   */
  lateDuck: { delayMs: 200, koDelayMs: 90, edgeX: 0.85, topY: 0.12, bottomY: 0.8, bodyPadX: 0.06, bodyPadY: 0.05 },
  /**
   * R1-09: on a win with HOOD STOLEN planned, a tap this long (sim ms) after the KO skips straight to the reveal (the
   * KO flight, the victory sit and the judge's insert run on silently); skipHorizonMs: the skip's safety stop if the
   * reveal never comes.
   */
  skipToSleeperMs: 1000,
  skipHorizonMs: 9000,
  /**
   * Victory gag: the judge (a spectator) lifts a score paddle, a 10 with a fish on it (insert shot), then back on the
   * winner. judgeYawDeg: the judge's turn off square to the insert lens on the cut (+ left). The paddle lies face down
   * on the sidewalk under the judge's paw from the cut (lieYawDeg: turned toward the judge's right; lieM: its face
   * over the ground) and swings up in the paw over the lift's first pickMs.
   */
  victoryGag: { cutAtMs: 1350, liftAtMs: 1440, liftMs: 360, pickMs: 220, lieYawDeg: -30, lieM: 0.003, backAtMs: 2300, judgeYawDeg: -12 },
  /**
   * The winner's sit on the hood (ms after the victory starts): tracked from the sit's start until it has settled with
   * the fist up (the haunches and folding hind feet went 17 mm under the metal mid-sit), then fitted once. The body
   * tips forward about the forepaws by atan(rise / reachM) x tipGain (reachM: the haunch's distance behind them).
   */
  victoryFit: { fromMs: 200, settleMs: 1340, reachM: 0.26, tipGain: 1.1 },
  /**
   * Loss gag: Mango slides off into a paper deli bag on the sidewalk, his ears pop out, then the bag angrily chews.
   * Times from the knock-off contact (sim ms). The lens cuts to the bag with Mango still falling into it from dropM
   * above his seat (arms up, tail up, mouth open), so the bag is never shown empty; he lands and pops straight up to
   * glare (the landing's rebound), and the bag chews him like Cash chews his gum (a bite, a sideways grind, a cheek
   * bulging on the bite side). Cash's la-wu
   * stays quiet under the bag (one chewing mouth at a time) and starts again 200 ms before gloatAtMs, the cut back to
   * him chewing on the hood, smug. doneAtMs: the bag gag is over (the last chew has let go).
   */
  lossGag: { cutAtMs: 680, dropM: 0.3, landAtMs: 900, earsAtMs: 960, chewAtMs: 1450, chewBeatMs: 330, chews: 6, doneAtMs: 3700, gloatAtMs: 3850 },
} as const
