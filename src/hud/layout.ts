// HUD layout table in art units (1u = HUD width / 941, the concept PNG width). Bottom-box geometry is in B:
// units above the bottom edge of the bottom box (.cbh-b, which sits on the bottom safe-area inset). The HUD
// builds from it and tests/hud-layout.test.ts checks it: the prompts, the callout lane above them, the replay
// badge and the result screen's tap targets. No DOM here.
import { CX } from './dom.ts'

/** Text set with textB(): baseline B, font size F. */
export interface TextB {
  readonly B: number
  readonly F: number
}
export interface Rect {
  readonly left: number
  readonly bottom: number
  readonly width: number
  readonly height: number
}
/** How far an invisible hit area reaches past a plate on each side (units). */
export interface Slop {
  readonly left: number
  readonly right: number
  readonly top: number
  readonly bottom: number
}
/** A vertical extent [bottom, top] in B. */
export type Span = readonly [number, number]

/** The line box of a textB() text: the baseline sits 0.9 F below its top (line-height 1, Barlow). */
export const lineSpan = (t: TextB): Span => [t.B - 0.1 * t.F, t.B + 0.9 * t.F]
export const rectSpan = (r: Rect): Span => [r.bottom, r.bottom + r.height]
/** A rect grown by a slop. */
export const withSlop = (r: Rect, s: Slop): Rect => ({
  left: r.left - s.left,
  bottom: r.bottom - s.bottom,
  width: r.width + s.left + s.right,
  height: r.height + s.top + s.bottom,
})
/** A span scaled about a centre (a pop-in keyframe). */
export const scaleSpan = ([b, t]: Span, centre: number, k: number): Span => [centre + (b - centre) * k, centre + (t - centre) * k]
export const spansOverlap = (a: Span, b: Span): boolean => a[0] < b[1] && b[0] < a[1]

// ------------------------------------------------------------------------------------------- fight prompts
/** Growl ring (concept 03): centre B 177, outer diameter 233. */
export const GROWL_RING = { cx: CX, cB: 177, d: 233 } as const
export const GROWL_LABEL: TextB = { B: 320, F: 72 }
/**
 * The swipe lesson for new players: one line above the growl label, set while Cash chews and left exactly as
 * it is through the tell (the HUD never changes at the tell). Arrow and text are centred as a row.
 */
export const GROWL_HINT = { row: { bottom: 404, height: 46 }, text: { F: 38 }, arrow: { width: 112, height: 21 } } as const
/**
 * RELEASE TO BAP (concept 12, measured on the PNG): the bar with chevron ends (outline B 280-334, 788 wide), its
 * inner track (inset 9 all round) carrying the gold zone, the marker (75 tall: 10.5 over the bar each way), the
 * label under it and the thumb disc under that. It replaces the growl prompt while the bar runs.
 */
export const BAP_BAR = { left: CX - 394, bottom: 280, width: 788, height: 54, tip: 26, inset: 9, marker: { width: 7, over: 10.5 } } as const
export const BAP_LABEL: TextB = { B: 201, F: 72 }
export const BAP_THUMB = { cx: CX, cB: 107, d: 116 } as const
/** Legacy tell-time swipe prompt (the lab still shows it; the game teaches the swipe with GROWL_HINT). */
export const SWIPE_LABEL: TextB = { B: 352, F: 96 }
/** The big cyan arrow (concept 04): the swipe prompt's arrow. */
export const ARROW: Rect = { left: CX - 245, bottom: 254, width: 520, height: 96 }
export const COUNTER_LABEL: TextB = { B: 185, F: 107 }
export const TAPS = { xs: [CX - 100, CX + 100], bottom: 36, size: 120 } as const
/** Finisher ring: main ring diameter, centre height, track thickness; the window arc runs `win` outside it. */
export const FIN_RING = { cx: CX, cB: 215, d: 300, t: 24, win: 20 } as const
export const FIN_LABEL: TextB = { B: 405, F: 60 }

/** What each prompt draws, bottom to top (B). */
export const PROMPT_SPANS: Readonly<Record<'growl' | 'bap' | 'swipe' | 'counter' | 'finisher', readonly Span[]>> = {
  growl: [
    [GROWL_RING.cB - GROWL_RING.d / 2, GROWL_RING.cB + GROWL_RING.d / 2],
    lineSpan(GROWL_LABEL),
    [GROWL_HINT.row.bottom, GROWL_HINT.row.bottom + GROWL_HINT.row.height],
  ],
  bap: [
    [BAP_THUMB.cB - BAP_THUMB.d / 2, BAP_THUMB.cB + BAP_THUMB.d / 2],
    lineSpan(BAP_LABEL),
    [BAP_BAR.bottom - BAP_BAR.marker.over, BAP_BAR.bottom + BAP_BAR.height + BAP_BAR.marker.over],
  ],
  swipe: [rectSpan(ARROW), lineSpan(SWIPE_LABEL)],
  counter: [[TAPS.bottom, TAPS.bottom + TAPS.size], lineSpan(COUNTER_LABEL)],
  finisher: [[FIN_RING.cB - FIN_RING.d / 2 - FIN_RING.win, FIN_RING.cB + FIN_RING.d / 2 + FIN_RING.win], lineSpan(FIN_LABEL)],
}

// ------------------------------------------------------------------------------------------- callouts
/**
 * Callout lane: PERFECT DODGE and TOO LATE sit here, above every prompt and below the faces (the lowest head
 * box measured during the counter, 390 x 664 with the browser bars showing, starts at B 616), so they never
 * cover the counter taps, the finisher ring or HOLD · RELEASE that open under them.
 */
export const LANE: Span = [462, 608]
/** Pop-in start scale of the lane callouts: they stay inside the lane while they pop. */
export const LANE_POP = 1.22
/** The dodge arrow: the concept 04 arrow at 44/96 scale, centred where the big one is (CX + 15). */
const DODGE_ARROW_H = 44
export const DODGE_CALL = {
  text: { B: 520, F: 80 } as TextB,
  arrow: { left: CX + 15 - (ARROW.width * DODGE_ARROW_H) / ARROW.height / 2, bottom: 462, width: (ARROW.width * DODGE_ARROW_H) / ARROW.height, height: DODGE_ARROW_H } as Rect,
} as const
export const LATE_CALL: TextB = { B: 520, F: 80 }
/** BIG SLAP and WHIFF burst out of the finisher ring; they give way to the next prompt (see the HUD). */
export const SLAP_CALL: TextB = { B: 172, F: 132 }
export const WHIFF_CALL: TextB = { B: 172, F: 132 }
export const RING_POP = 1.42
/**
 * The bap's calls, in the lane: BAP! in gold; BLOCKED, WHIFF or TOO EARLY (what earned the cheap shot) over CHEAP
 * SHOT, which pops under it when his paw lands. Smaller pops than the dodge's keep the two lines apart and inside.
 */
export const BAP_CALL: TextB = { B: 505, F: 96 }
export const CAUSE_CALL: TextB = { B: 534, F: 74 }
export const CHEAP_CALL: TextB = { B: 470, F: 50 }
export const CAUSE_POP = 1.12
export const CHEAP_POP = 1.1
const mid = (t: TextB): number => (lineSpan(t)[0] + lineSpan(t)[1]) / 2
/** Pop-in centres (B): scale origins of each callout. */
export const CALL_CENTRE = {
  dodge: (DODGE_CALL.arrow.bottom + lineSpan(DODGE_CALL.text)[1]) / 2,
  late: mid(LATE_CALL),
  slap: 215,
  whiff: 215,
  bap: mid(BAP_CALL),
  cause: mid(CAUSE_CALL),
  cheap: mid(CHEAP_CALL),
} as const

// ------------------------------------------------------------------------------------------- replay badge
/** Instant replay: a REPLAY plate and a TAP TO SKIP line low in the frame, where the prompts sit (hidden then). */
export const REPLAY_BADGE = { plate: { left: CX - 150, bottom: 128, width: 300, height: 68 } as Rect, hint: { B: 84, F: 30 } as TextB } as const

// ------------------------------------------------------------------------------------------- result screen
/** "Tap anywhere to rematch": the bottom line. A tap on it rematches like the rest of the street. */
export const RESULT_HINT: TextB = { B: 22, F: 28 }
/**
 * Plates and their invisible hit slop: each target at least 44 CSS px each way at 360 px wide
 * (1u = 0.383 px there, so 115u). The two slops meet at B 166; REPLAY's stops above the hint. REPLAY has no
 * side slop: 230u is 88 px wide already, and the browser snaps a touch to a target up to about 16 px away.
 */
export const REPLAY_BTN = { rect: { left: CX - 115, bottom: 96, width: 230, height: 54 } as Rect, slop: { left: 0, right: 0, top: 16, bottom: 46 } as Slop } as const
export const REMATCH_BTN = { rect: { left: CX - 199, bottom: 182, width: 398, height: 86 } as Rect, slop: { left: 14, right: 14, top: 24, bottom: 16 } as Slop } as const
/**
 * The hint line's own rematch target: the full width from the bottom up to where REPLAY's slop ends. The
 * browser's touch adjustment moves a finger to the nearest clickable element, and with only the street (no
 * click target) under the hint it moved taps on the hint into REPLAY's slop 1-7 px above.
 */
export const RESULT_HIT: Rect = { left: 0, bottom: 0, width: 941, height: REPLAY_BTN.rect.bottom - REPLAY_BTN.slop.bottom }
/** BEEF SETTLED: concept 06 position (baseline B 92) until the plates arrive, then lifted clear of REMATCH. */
export const SETTLED = { text: { B: 92, F: 186 } as TextB, lift: 265, spark1: { bottom: 42, size: 68 }, spark2: { left: 836, bottom: 214, size: 56 }, uline: { left: 60, width: 821, bottom: 72, height: 7 } } as const
/** HOOD STOLEN, CHEWED OUT and CAR ALARM baselines (above the REMATCH slop). */
export const HEADING_B = 312
export const STOLEN: TextB = { B: HEADING_B, F: 136 }
export const CHEWED: TextB = { B: HEADING_B, F: 148 }
export const ALARM: TextB = { B: HEADING_B, F: 148 }
export const CHEWED_RULE = { left: CX - 230, width: 460, bottom: HEADING_B - 22, height: 6 } as const
export const DRAW_PLATE: Rect = { left: CX - 85, bottom: HEADING_B + 132, width: 170, height: 52 }
