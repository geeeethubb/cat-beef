// HUD contracts. The driver builds a HudView every frame; the HUD only touches the DOM when a value changes.

export type HudScreen = 'title' | 'fight' | 'result' | 'paused'

export type HudPrompt = 'none' | 'growl' | 'swipe' | 'counter' | 'finisher'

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
  finisher: HudFinisher | null
  result: HudResult | null
  settings: HudSettings
  /** The instant replay is playing: the REPLAY badge (tap to skip) shows instead of the prompts. */
  replay?: boolean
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

/** Optional flash parameters. Unknown keys are ignored. */
export interface FlashOpts {
  /** Freeze the flash at its peak instead of fading out (captures, freeze frames). Cleared by the next flash of the same kind or a screen change. */
  hold?: boolean
  /** 'struck' only: Mango swiped after the window. Shows TOO LATE. */
  late?: boolean
  /** Replace the callout text (perfectDodge, struck, finisherSuccess, finisherMiss, timeUp). */
  text?: string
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
  destroy(): void
}
