// HUD contracts. The driver builds a HudView every frame; the HUD only touches the DOM when a value changes.
import type { GameEvent, LessonStep } from '../sim/types.ts'

export type HudScreen = 'title' | 'fight' | 'result' | 'paused'

/** bap: the RELEASE TO BAP bar (concept 12) while a growl holds past the charge, and briefly after the release. */
export type HudPrompt = 'none' | 'growl' | 'bap' | 'swipe' | 'counter' | 'finisher'

export type HudOutcome = 'win' | 'loss' | 'tie'

export interface HudFinisher {
  /** Finisher window length (ms), e.g. rules.open = 1200. The ring's full circle is this much hold time. */
  windowMs: number
  /** Start of the successful hold zone (ms of hold), e.g. rules.min = 300. */
  zoneStartMs: number
  /** End of the successful hold zone (ms of hold), e.g. rules.max = 650. */
  zoneEndMs: number
  /** Time since the window opened (ms). Drives the outer ring that shows the remaining window. */
  openElapsedMs: number
  /** Current hold length (ms) while the finisher press is held, otherwise null. */
  heldMs: number | null
}

/** What the RELEASE TO BAP bar shows (src/hud/growl.ts BapShown builds it). */
export interface HudBap {
  /** Bar length (ms): the marker crosses it in this long. */
  barMs: number
  /** The gold zone, in ms after the bar opened. */
  zoneStartMs: number
  zoneEndMs: number
  /** Marker position, ms after the bar opened. It stops where the thumb let go (or where the bap went). */
  elapsedMs: number
  /**
   * live: the thumb is holding. Then, briefly, what the release came to: hit (the bap landed), blocked (on his
   * raised paw), whiff (late, or held to the end), early (let go before the zone, or after the tell: no bap).
   */
  result: 'live' | 'hit' | 'blocked' | 'whiff' | 'early'
}

export interface HudResult {
  outcome: HudOutcome
  /** The sleeper steals the hood after a win. HOOD STOLEN follows BEEF SETTLED. */
  sleeper: boolean
  /**
   * The scene has revealed the sleeper: HOOD STOLEN replaces BEEF SETTLED on this frame. When omitted,
   * HOOD STOLEN follows `sleeperDelayMs` after the result appears.
   */
  sleeperRevealed?: boolean
  canReplay: boolean
  /** False while a tap cannot rematch yet: the REMATCH plate and the tap hint stay hidden. */
  canRematch: boolean
}

export interface HudSettings {
  muted: boolean
  reducedMotion: boolean
  leftHanded: boolean
  /** The classic (V1) controls are chosen for the next load (the Classic toggle). */
  classic?: boolean
}

/** The two V2 verbs (a pad each). */
export type HudPad = 'bap' | 'duck'

/** The V2 (beginner) layer of the view (src/hud/v2.ts). */
export interface HudV2 {
  /** The pads take presses: the fight is on screen, the round is live and no replay plays. */
  pads: boolean
  /** The lesson lights this pad (null: none). */
  lit: HudPad | null
  /** After the lesson: Cash's warning is on and the player has not yet ducked enough of them (tuning beginner
   *  duckPromptDucks), so the DUCK pad glows softly (null: none). */
  nudge: HudPad | null
  /** The lesson step on screen (null outside the lesson). */
  lesson: LessonStep | null
  /** How long the lesson has waited for this step's press (ms; 0 when nothing waits). */
  waitMs: number
  /** Cash is stuck with the paw up (the reply window): the BAP pad glows. */
  reply: boolean
  /** The round clock has run out: the pause button steps aside for TIME UP. */
  clockOut: boolean
  /** The Help card is open. */
  help: boolean
  /** A pointer that hovers (desktop): the pads show their keys and the Help card the keyboard map. */
  keys: boolean
  /** The dodge-twice crown is earned (localStorage). */
  crown: boolean
  /** The dodge-twice challenge: offered on the result card, running, or just finished (null: none). */
  challenge: 'offer' | 'live' | 'won' | 'lost' | null
  /** Result card: a portrait of Mango and Cash's warning pose were grabbed this round. */
  portrait: boolean
  warnPose: boolean
  /**
   * V3: the player still learns (after the lesson, until two real perfect ducks: the DUCK glow's own count), so Cash's
   * cues get their plain word in the callout lane: WAIT for the guard, DUCK! for the warning, BAP! in the reply.
   */
  coach?: boolean
}

export interface HudView {
  screen: HudScreen
  /** Mango's nerve, 0..maxNerve. Fractions are allowed for a smooth drain. */
  mango: number
  /** Cash's nerve, 0..maxNerve. Fractions are allowed for a smooth drain. */
  cash: number
  maxNerve: number
  /** Remaining round time (ms). Shown as m:ss, rounded up. */
  timeLeftMs: number
  prompt: HudPrompt
  /** Growl progress toward a banked charge, 0..1. */
  growlProgress: number
  /** A charge is banked. */
  charged: boolean
  /** Swipe prompt strength 0..1: fades out as the player learns to watch Cash's mouth. */
  swipeHint: number
  /** Left-handed mode: the dodge arrow points right. */
  mirrored: boolean
  counterTaps: 0 | 1 | 2
  /** The RELEASE TO BAP bar (prompt 'bap'), or null. */
  bap: HudBap | null
  /** Cash's paw is up (after a landed bap): the hint row over the growl label says to wait. */
  guard: boolean
  finisher: HudFinisher | null
  result: HudResult | null
  settings: HudSettings
  /** The instant replay is playing: the REPLAY badge (tap to skip) shows instead of the prompts. */
  replay?: boolean
  /** The graphics context is gone for good: the pause screen asks for a reload (its tap reloads). */
  reload?: boolean
  /** Which rules run: 'beginner' (V2) shows the pads, the pips and the V2 cards; 'classic' (default) the V1 HUD. */
  controls?: 'classic' | 'beginner'
  /** The V2 layer (controls 'beginner'). */
  v2?: HudV2 | null
}

export type FlashKind =
  | 'charged'
  | 'perfectDodge'
  | 'counter1'
  | 'counter2'
  | 'struck'
  | 'mangoHit'
  | 'cashHit'
  | 'finisherSuccess'
  | 'finisherMiss'
  | 'timeUp'
  /** The bap landed (BAP!). */
  | 'bap'
  /** The bap hit Cash's raised paw (BLOCKED). */
  | 'blocked'
  /** The bap fell short: released late or held to the end (WHIFF). */
  | 'bapWhiff'
  /** A swipe while he chewed, before the tell: he read the flinch (TOO EARLY). */
  | 'tooEarly'
  /** His cheap shot landed (CHEAP SHOT under the call that earned it). */
  | 'cheapShot'

/** Optional flash parameters. Unknown keys are ignored. */
export interface FlashOpts {
  /** Freeze the flash at its peak instead of fading out (captures, freeze frames). Cleared by the next flash of the same kind or a screen change. */
  hold?: boolean
  /** 'struck' only: Mango swiped after the window. Shows TOO LATE. */
  late?: boolean
  /** Replace the callout text (perfectDodge, struck, finisherSuccess, finisherMiss, timeUp, bap, blocked, bapWhiff, tooEarly, cheapShot). */
  text?: string
  /** 'cheapShot' only: what earned it. */
  cause?: 'whiff' | 'blocked' | 'flinch'
  [key: string]: unknown
}

export interface HudHandlers {
  onRematch(): void
  onReplay(): void
  onStart(): void
  onResume(): void
  onToggleMute(): void
  onToggleReducedMotion(): void
  onToggleLeftHanded(): void
  /** V2: a pointer went down on a pad. The driver decides whether it is a press (src/sim/pads.ts) and, if so,
   *  answers with Hud.pad(kind). Releases are the driver's too (it listens on the window). */
  onPad?(kind: HudPad, e: PointerEvent): void
  /** V2: the in-fight pause button. */
  onPause?(): void
  /** V2: the Help card opens or closes. */
  onHelp?(open: boolean): void
  /** V2: Help > Practice (the lesson again). */
  onPractice?(): void
  /** The Classic controls toggle (stored; applied by a reload). */
  onToggleClassic?(): void
  /** V2 result card: back to the title. */
  onExit?(): void
  /** V2 result card: the dodge-twice challenge. */
  onChallenge?(): void
}

export interface HudOptions {
  /** How long BEEF SETTLED holds before HOOD STOLEN replaces it when result.sleeper is true (ms). Default 1800. */
  sleeperDelayMs?: number
  /** Presentation clock (ms) for HUD-only animation (sleeper delay, result beats). Default performance.now. */
  now?: () => number
  /**
   * Clock (ms) for the nerve bars' trail. Pass the sim clock: the presentation clock slows during the KO
   * slow motion, which stretched the trail to about 1.5 s after the hit. Default: `now`.
   */
  barNow?: () => number
}

export interface Hud {
  update(view: HudView): void
  flash(kind: FlashKind, opts?: FlashOpts): void
  /**
   * Call once at load: the next time the title is up, the fight widgets (counter discs, finisher ring with its
   * zone, needle and burst, callouts, replay badge) are painted at 1 % opacity for `ms` (default 600) so the
   * GPU builds their draw pipelines on the title and not on the frame each first opens.
   */
  warm(ms?: number): void
  /** Work is under way with the last frame held (a catch-up): a small ring shows if it lasts past about 150 ms. */
  busy(on: boolean): void
  /**
   * V2: a round event (callouts, the hint line, the lesson's cues, the live status). Classic events are ignored.
   * `attract`: an event of the title reel, which plays under the title text and earns no callouts there.
   */
  event(e: GameEvent, attract?: boolean): void
  /** V2: a press was accepted: its pad squashes on this frame (pointer, arena tap or key). */
  pad(kind: HudPad): void
  /** V2 result card: the canvas a portrait is drawn into (Mango's face, Cash's warning pose). */
  portrait(who: 'mango' | 'cash'): HTMLCanvasElement
  destroy(): void
}
