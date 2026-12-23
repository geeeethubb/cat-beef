// Cat Beef HUD: a lightweight HTML/CSS overlay styled after concept stills 02-07.
// update() runs every frame and only writes to the DOM when a value changes. Animation is transform/opacity
// only (CSS transitions, CSS keyframes and the Web Animations API); nothing here reads layout.
import './hud.css'
import type { FlashKind, FlashOpts, Hud, HudBap, HudHandlers, HudOptions, HudPad, HudPrompt, HudScreen, HudView } from './types.ts'
import type { GameEvent } from '../sim/types.ts'
import { createV2 } from './v2.ts'
import { V2_ICONS } from './v2art.ts'
import { CX, arc, arcPath, button, clamp01, div, place, svg, textB, textT, txt, u } from './dom.ts'
import type { Arc } from './dom.ts'
import { ICONS, SPARKLE_SVG, WAVE, WAVE_BADGE, arrowSvg, pawSvg } from './art.ts'
import type { WaveBar } from './art.ts'
import {
  ALARM,
  ARROW,
  BAP_BAR,
  BAP_CALL,
  BAP_LABEL,
  BAP_THUMB,
  CALL_CENTRE,
  CAUSE_CALL,
  CAUSE_POP,
  CHEAP_CALL,
  CHEAP_POP,
  CHEWED,
  CHEWED_RULE,
  COUNTER_LABEL,
  DODGE_CALL,
  DRAW_PLATE,
  FIN_LABEL,
  FIN_RING,
  GROWL_HINT,
  GROWL_LABEL,
  GROWL_RING,
  LANE_POP,
  LATE_CALL,
  REMATCH_BTN,
  REPLAY_BADGE,
  REPLAY_BTN,
  RESULT_HINT,
  RESULT_HIT,
  RING_POP,
  SETTLED,
  SLAP_CALL,
  STOLEN,
  SWIPE_LABEL,
  TAPS,
  WHIFF_CALL,
} from './layout.ts'
import type { Rect, Slop } from './layout.ts'

export type {
  FlashKind,
  FlashOpts,
  Hud,
  HudBap,
  HudFinisher,
  HudHandlers,
  HudOptions,
  HudOutcome,
  HudPad,
  HudPrompt,
  HudResult,
  HudScreen,
  HudSettings,
  HudV2,
  HudView,
} from './types.ts'

/** A neutral view (title screen, full nerve, 20 s on the clock). */
export function defaultHudView(): HudView {
  return {
    screen: 'title',
    mango: 4,
    cash: 4,
    maxNerve: 4,
    timeLeftMs: 20000,
    prompt: 'none',
    growlProgress: 0,
    charged: false,
    swipeHint: 1,
    mirrored: false,
    counterTaps: 0,
    bap: null,
    guard: false,
    finisher: null,
    result: null,
    settings: { muted: false, reducedMotion: false, leftHanded: false },
    replay: false,
  }
}

// ---------------------------------------------------------------------------------------------
// Geometry in art units (u). Top bar: art y measured on concept 03/05 (941 px wide).
// Bottom elements: B = distance above the bottom edge of the art (1672 - art y).

type Pt = readonly [number, number]
interface Box {
  x: number
  y: number
  w: number
  h: number
}
interface SideGeo {
  box: Box
  plate: readonly Pt[]
  track: Box
  /** Name: anchor x (left edge for Mango, right edge for Cash), cap top, font size. */
  name: { x: number; capTop: number; font: number }
}

const MANGO_GEO: SideGeo = {
  box: { x: 6, y: 27, w: 404, h: 78 },
  plate: [[33, 33], [155, 33], [169, 61], [403, 61], [383, 98], [13, 98]],
  track: { x: 28, y: 69, w: 355, h: 21 },
  name: { x: 47, capTop: 42.5, font: 32 },
}
const CASH_GEO: SideGeo = {
  box: { x: 531, y: 27, w: 406, h: 78 },
  plate: [[558, 61], [814, 61], [828, 33], [931, 33], [911, 98], [538, 98]],
  track: { x: 554, y: 69, w: 355, h: 21 },
  name: { x: 904, capTop: 42.5, font: 32 },
}
const TIMER_GEO = {
  box: { x: 402, y: 36, w: 137, h: 61 },
  plate: [[425, 42], [531, 42], [516, 91], [410, 91]] as readonly Pt[],
  cy: 66.5,
  font: 43,
}
/** Track skew so both ends lean like the plates (8u over 21u). */
const TRACK_SKEW_DEG = -20.9

/**
 * Nerve bar animation (ms, fractions of max nerve per ms). The fill drops at the hit; the white trail
 * (ghost) shows what was lost for ghostHoldMs, then drains at ghostRate.
 */
const BAR = { ghostHoldMs: 200, ghostRate: 0.002, flashGapMs: 260 }

const nf = (x: number): number => (Number.isFinite(x) ? x : 0)

let instances = 0

interface Bar {
  group: HTMLDivElement
  track: HTMLDivElement
  fill: HTMLDivElement
  ghost: HTMLDivElement
  flash: HTMLDivElement
  target: number
  shown: number
  ghostV: number
  dropT: number
  flashT: number
  wFill: number
  wGhost: number
  low: boolean
}

interface Tap {
  el: HTMLDivElement
  lit: HTMLDivElement
  burst: HTMLDivElement
}

interface Toggle {
  el: HTMLButtonElement
  icon: SVGSVGElement
  cap: HTMLSpanElement
  on: boolean | null
}

export function createHud(root: HTMLElement, handlers: HudHandlers, options: HudOptions = {}): Hud {
  const id = `cbh${++instances}`
  const now = options.now ?? ((): number => performance.now())
  const barNow = options.barNow ?? now
  const sleeperDelayMs = options.sleeperDelayMs ?? 1800

  root.classList.add('cbh-host')
  const hud = div('cbh')
  const ds = hud.dataset
  ds.screen = ''
  ds.prompt = 'none'
  ds.bar = '0'
  ds.rm = '0'
  ds.mirror = '0'
  ds.charged = '0'
  ds.outcome = ''
  ds.phase = 'main'
  ds.btns = '0'
  ds.replay = '0'
  ds.busy = '0'
  ds.pause = '0'

  const anims = new Map<Element, Animation>()
  /** When each callout started (HUD clock) and for how long, so it can give way to a prompt. */
  const callAt = new Map<Element, { t: number; dur: number; hold: boolean }>()
  let rm = false

  // ---------------------------------------------------------------- layers
  const scrim = div('cbh-scrim')
  const vignette = div('cbh-vignette')
  const top = div('cbh-top')
  const bot = div('cbh-b cbh-fightb')
  top.setAttribute('aria-hidden', 'true')
  bot.setAttribute('aria-hidden', 'true')

  // ---------------------------------------------------------------- top bar
  const barWrap = div('cbh-bar')
  top.append(barWrap)

  function plate(box: Box, pts: readonly Pt[], extra = ''): SVGSVGElement {
    const d = `M${pts.map((p) => `${p[0]} ${p[1]}`).join(' L')} Z`
    return svg(
      `${box.x} ${box.y} ${box.w} ${box.h}`,
      'cbh-plate',
      `<path class="cbh-plate__shadow" d="${d}"/><path class="cbh-plate__fill" d="${d}"/>${extra}`,
    )
  }

  function side(key: 'mango' | 'cash', name: string, g: SideGeo): Bar {
    const group = div(`cbh-side cbh-side--${key}`)
    place(group, { left: g.box.x, top: g.box.y, width: g.box.w, height: g.box.h })
    const track = div('cbh-track')
    place(track, { left: g.track.x - g.box.x, top: g.track.y - g.box.y, width: g.track.w, height: g.track.h })
    track.style.transform = `skewX(${TRACK_SKEW_DEG}deg)`
    const ghost = div('cbh-track__ghost')
    const fill = div('cbh-track__fill')
    const flashEl = div('cbh-track__flash')
    // the beginner duel's six pips: five wider gaps (hud.css shows them instead of the classic quarters)
    const pips = [1, 2, 3, 4, 5].map((k) => {
      const p = div('cbh-track__pip')
      p.style.left = `${((k * 100) / 6).toFixed(3)}%`
      return p
    })
    track.append(
      ghost,
      fill,
      div('cbh-track__div cbh-track__div--1'),
      div('cbh-track__div cbh-track__div--2'),
      div('cbh-track__div cbh-track__div--3'),
      ...pips,
      div('cbh-track__shine'),
      flashEl,
    )
    const label = txt('cbh-name', name)
    const F = g.name.font
    const top0 = g.name.capTop - 0.2 * F - g.box.y
    if (key === 'mango') place(label, { left: g.name.x - g.box.x, top: top0, height: F, font: F })
    else place(label, { right: g.box.x + g.box.w - g.name.x, top: top0, height: F, font: F })
    group.append(plate(g.box, g.plate), track, label)
    barWrap.append(group)
    return {
      group,
      track,
      fill,
      ghost,
      flash: flashEl,
      target: Number.NaN,
      shown: 1,
      ghostV: 1,
      dropT: -1e9,
      flashT: -1e9,
      wFill: -1,
      wGhost: -1,
      low: false,
    }
  }

  const bars = { mango: side('mango', 'Mango', MANGO_GEO), cash: side('cash', 'Cash', CASH_GEO) }

  const timer = div('cbh-timer')
  const tb = TIMER_GEO.box
  place(timer, { left: tb.x, top: tb.y, width: tb.w, height: tb.h })
  const timerPlate = plate(tb, TIMER_GEO.plate)
  const timerFlash = plate(tb, TIMER_GEO.plate)
  timerFlash.setAttribute('class', 'cbh-plate cbh-timer__flash')
  const timerText = div('cbh-timer__t', '0:20')
  place(timerText, { left: 0, width: tb.w, top: TIMER_GEO.cy - 0.55 * TIMER_GEO.font - tb.y, height: TIMER_GEO.font, font: TIMER_GEO.font })
  timer.append(timerPlate, timerFlash, timerText)
  barWrap.append(timer)

  // Banked charge badge under Mango's plate.
  const badge = div('cbh-badge')
  place(badge, { left: 20, top: 110, width: 220, height: 48 })
  const badgeRing = div('cbh-badge__ring')
  place(badgeRing, { left: 0, top: 1, size: 46 })
  badgeRing.append(waveIcon('cbh-badge__wave', WAVE_BADGE))
  const badgeTxt = div('cbh-badge__t', 'Charged')
  place(badgeTxt, { left: 56, top: 24 - 0.55 * 26, height: 26, font: 26 })
  badge.append(badgeRing, badgeTxt)
  barWrap.append(badge)

  // TIME UP banner below the timer (kept out of the faces band).
  const timeCall = div('cbh-call cbh-call--time')
  const timeTxt = textT('cbh-call__t', 'Time up', 134, 100)
  timeCall.append(timeTxt)
  timeCall.style.transformOrigin = `50% ${u(169)}`
  top.append(timeCall)

  // ---------------------------------------------------------------- growl prompt
  // Bars are centred on the box; three groups pulse out of phase while growling.
  function waveIcon(cls: string, bars: readonly WaveBar[]): HTMLDivElement {
    const w = div(`cbh-wave ${cls}`)
    const groups = [div('cbh-wave__g cbh-wave__g--a'), div('cbh-wave__g cbh-wave__g--b'), div('cbh-wave__g cbh-wave__g--c')]
    bars.forEach(([dx, h, bw], i) => {
      const b = div('cbh-wave__bar')
      const hh = Math.max(bw, h)
      b.style.left = `calc(50% + ${u(dx - bw / 2)})`
      b.style.top = `calc(50% - ${u(hh / 2)})`
      b.style.width = u(bw)
      b.style.height = u(hh)
      groups[i % 3]?.append(b)
    })
    w.append(...groups)
    return w
  }

  const growl = div('cbh-prompt cbh-growl')
  const growlIn = div('cbh-in')
  const growlLabel = textB('cbh-growl__label', 'Hold to growl', GROWL_LABEL.B, GROWL_LABEL.F)
  const growlCharged = textB('cbh-growl__charged cbh-goldtxt', 'Charged', GROWL_LABEL.B, GROWL_LABEL.F)
  const ring = div('cbh-ring')
  place(ring, { left: GROWL_RING.cx - GROWL_RING.d / 2, bottom: GROWL_RING.cB - GROWL_RING.d / 2, size: GROWL_RING.d })
  const growlArc: Arc = arc('cbh-ring__arc')
  const ringWave = waveIcon('cbh-ring__wave', WAVE)
  place(ringWave, { left: GROWL_RING.d / 2 - 4.5 - 90, top: GROWL_RING.d / 2 - 56, width: 180, height: 112 })
  const ringBurst = div('cbh-ring__burst')
  ring.append(div('cbh-ring__disc'), div('cbh-ring__track'), growlArc.el, ringWave, ringBurst)
  // The swipe lesson rides with the growl prompt: set while Cash chews and left as it is through the tell, so
  // nothing in the HUD changes when he stops chewing (with the sound off his face is the only tell).
  const growlHint = div('cbh-hint cbh-hint--swipe')
  place(growlHint, { left: 0, width: 941, bottom: GROWL_HINT.row.bottom, height: GROWL_HINT.row.height })
  const hintArrow = div('cbh-arrow cbh-hint__arrow')
  place(hintArrow, { width: GROWL_HINT.arrow.width, height: GROWL_HINT.arrow.height })
  hintArrow.append(svg('0 0 520 96', 'cbh-arrow__svg', arrowSvg(`${id}a3`)))
  const hintTxt = txt('cbh-hint__t', 'Swipe when he stops chewing')
  hintTxt.style.fontSize = u(GROWL_HINT.text.F)
  growlHint.append(hintArrow, hintTxt)
  // Cash's guard (after a landed bap): the same row says to wait, a paw where the arrow was. It shows whenever his
  // paw is up (a state, not a lesson: it never fades), and never during a chew or the tell.
  const guardHint = div('cbh-hint cbh-hint--guard')
  place(guardHint, { left: 0, width: 941, bottom: GROWL_HINT.row.bottom, height: GROWL_HINT.row.height })
  const guardPaw = div('cbh-hint__paw')
  place(guardPaw, { width: GROWL_HINT.row.height, height: GROWL_HINT.row.height })
  guardPaw.append(svg('0 0 100 100', 'cbh-hint__pawsvg', pawSvg(`${id}p2`)))
  const guardTxt = txt('cbh-hint__t cbh-hint__t--guard', 'Paw up: wait for the chew')
  guardTxt.style.fontSize = u(GROWL_HINT.text.F)
  guardHint.append(guardPaw, guardTxt)
  guardHint.style.opacity = '0'
  growlIn.append(growlLabel, growlCharged, ring, growlHint, guardHint)
  growl.append(growlIn)

  // ---------------------------------------------------------------- release to bap (concept 12)
  // The bar the hold opens at the charge: a marker runs across it while the thumb holds and the gold zone is where
  // a release baps. It replaces the growl prompt (the ring shrinks to the thumb disc under it) and stays a moment
  // after the release to show what it came to.
  const BB = BAP_BAR
  const hex = (x0: number, y0: number, x1: number, y1: number, tip: number): string => {
    const ym = (y0 + y1) / 2
    return `M${x0 + tip} ${y0} L${x1 - tip} ${y0} L${x1} ${ym} L${x1 - tip} ${y1} L${x0 + tip} ${y1} L${x0} ${ym} Z`
  }
  const bapP = div('cbh-prompt cbh-bap')
  const bapIn = div('cbh-in')
  const bapBar = div('cbh-bapbar')
  place(bapBar, { left: BB.left, bottom: BB.bottom, width: BB.width, height: BB.height })
  // the inner chevrons keep the outline's angle
  const trackTip = BB.tip * (1 - (2 * BB.inset) / BB.height)
  bapBar.append(
    svg(
      `0 0 ${BB.width} ${BB.height}`,
      'cbh-bapbar__svg',
      `<path class="cbh-bapbar__shade" d="${hex(-3, -3, BB.width + 3, BB.height + 3, BB.tip + 1.5)}"/>` +
        `<path class="cbh-bapbar__edge" d="${hex(1.5, 1.5, BB.width - 1.5, BB.height - 1.5, BB.tip - 0.8)}"/>` +
        `<path class="cbh-bapbar__track" d="${hex(BB.inset, BB.inset, BB.width - BB.inset, BB.height - BB.inset, trackTip)}"/>`,
    ),
  )
  const bapZone = div('cbh-bapbar__zone')
  const bapGlow = div('cbh-bapbar__glow')
  bapZone.append(bapGlow)
  const bapMarker = div('cbh-bapbar__marker')
  place(bapMarker, { left: 0, bottom: -BB.marker.over, width: BB.marker.width, height: BB.height + 2 * BB.marker.over })
  const bapBurst = div('cbh-bapbar__burst')
  bapBar.append(bapZone, bapMarker, bapBurst)
  const bapLabel = textB('cbh-bap__label', 'Release to bap', BAP_LABEL.B, BAP_LABEL.F)
  const bapThumb = div('cbh-bap__thumb')
  place(bapThumb, { left: BAP_THUMB.cx - BAP_THUMB.d / 2, bottom: BAP_THUMB.cB - BAP_THUMB.d / 2, size: BAP_THUMB.d })
  bapIn.append(bapThumb, bapLabel, bapBar)
  bapP.append(bapIn)

  // ---------------------------------------------------------------- swipe prompt (lab only: the game teaches the swipe with the hint above)
  function arrow(cls: string, aid: string, r: Rect = ARROW): HTMLDivElement {
    const a = div(`cbh-arrow ${cls}`)
    place(a, r)
    a.append(svg('0 0 520 96', 'cbh-arrow__svg', arrowSvg(aid)))
    return a
  }
  const swipe = div('cbh-prompt cbh-swipe')
  const swipeIn = div('cbh-in')
  const swipeLabel = textB('cbh-swipe__label', 'Swipe', SWIPE_LABEL.B, SWIPE_LABEL.F)
  swipeIn.append(swipeLabel, arrow('cbh-swipe__arrow', `${id}a1`))
  swipe.append(swipeIn)

  // ---------------------------------------------------------------- counter prompt
  const counter = div('cbh-prompt cbh-counter')
  const counterIn = div('cbh-in')
  const counterLabel = textB('cbh-counter__label', '2× counter', COUNTER_LABEL.B, COUNTER_LABEL.F)
  counterLabel.style.transformOrigin = `50% 60%`
  const taps: Tap[] = TAPS.xs.map((cx) => {
    const el = div('cbh-tap')
    place(el, { left: cx - TAPS.size / 2, bottom: TAPS.bottom, size: TAPS.size })
    const lit = div('cbh-tap__lit')
    const burst = div('cbh-tap__burst')
    el.append(div('cbh-tap__core'), lit, burst)
    return { el, lit, burst }
  })
  counterIn.append(counterLabel, ...taps.map((t) => t.el))
  counter.append(counterIn)

  // ---------------------------------------------------------------- finisher prompt
  const fin = div('cbh-prompt cbh-fin')
  const finIn = div('cbh-in')
  const finLabel = div('cbh-txt cbh-fin__label')
  place(finLabel, { left: CX - 470, width: 940, bottom: FIN_LABEL.B - 0.1 * FIN_LABEL.F, height: FIN_LABEL.F, font: FIN_LABEL.F })
  const finHold = document.createElement('span')
  finHold.className = 'cbh-fin__w cbh-fin__w--hold'
  finHold.textContent = 'Hold'
  const finDot = document.createElement('span')
  finDot.className = 'cbh-fin__w cbh-fin__dot'
  finDot.textContent = '·'
  const finRelease = document.createElement('span')
  finRelease.className = 'cbh-fin__w cbh-fin__w--release'
  finRelease.textContent = 'Release'
  finLabel.append(finHold, finDot, finRelease)
  const finRing = div('cbh-fin__ring')
  place(finRing, { left: FIN_RING.cx - FIN_RING.d / 2, bottom: FIN_RING.cB - FIN_RING.d / 2, size: FIN_RING.d })
  const finWindowBox = div('cbh-fin__winbox')
  const finWindow: Arc = arc('cbh-fin__window')
  finWindowBox.append(finWindow.el)
  const finHeld: Arc = arc('cbh-fin__held')
  const R = FIN_RING.d / 2
  const zr = R - FIN_RING.t / 2
  const finZone = svg(
    `${-R} ${-R} ${FIN_RING.d} ${FIN_RING.d}`,
    'cbh-fin__zone',
    // the glow is two wide translucent strokes under the arc, not a blur filter: the first display of a
    // filtered layer cost a long GPU raster when the window opened
    `<path class="cbh-fin__glow" d=""/><path class="cbh-fin__halo" d=""/><path class="cbh-fin__arc" d=""/><path class="cbh-fin__ticks" d=""/>`,
  )
  const [zoneGlow, zoneHalo, zoneArc, zoneTicks] = Array.from(finZone.querySelectorAll('path'))
  const finNeedle = div('cbh-fin__needle')
  finNeedle.append(div('cbh-fin__tick'))
  const finPaw = div('cbh-fin__paw')
  finPaw.append(svg('0 0 100 100', 'cbh-fin__pawsvg', pawSvg(`${id}p`)))
  const finBurst = div('cbh-fin__burst')
  finRing.append(div('cbh-fin__disc'), finWindowBox, div('cbh-fin__track'), finHeld.el, finZone, finPaw, finNeedle, finBurst)
  finIn.append(finLabel, finRing)
  fin.append(finIn)

  // ---------------------------------------------------------------- fight callouts
  // PERFECT DODGE and TOO LATE live in the callout lane above every prompt (layout.ts LANE): the counter taps
  // and the finisher ring open under them. BIG SLAP and WHIFF burst out of the ring and give way to the next
  // prompt (update()).
  const calls = div('cbh-calls')
  const pops = new Map<Element, number>()
  function callBox(cls: string, centreB: number, pop: number): HTMLDivElement {
    const c = div(`cbh-call ${cls}`)
    c.style.transformOrigin = `50% calc(100% - ${u(centreB)})`
    pops.set(c, pop)
    return c
  }
  const dodgeCall = callBox('cbh-call--dodge', CALL_CENTRE.dodge, LANE_POP)
  const dodgeTxt = textB('cbh-call__t', 'Perfect dodge', DODGE_CALL.text.B, DODGE_CALL.text.F)
  const dodgeArrow = arrow('cbh-call__arrow', `${id}a2`, DODGE_CALL.arrow)
  dodgeCall.append(dodgeTxt, dodgeArrow)
  const lateCall = callBox('cbh-call--late', CALL_CENTRE.late, LANE_POP)
  const lateTxt = textB('cbh-call__t', 'Too late', LATE_CALL.B, LATE_CALL.F)
  lateCall.append(lateTxt)
  const slapCall = callBox('cbh-call--slap', CALL_CENTRE.slap, RING_POP)
  const slapTxt = goldText('cbh-call__gold', 'Big slap', SLAP_CALL.B, SLAP_CALL.F, CX, 1400)
  slapCall.append(slapTxt)
  const whiffCall = callBox('cbh-call--whiff', CALL_CENTRE.whiff, RING_POP)
  const whiffTxt = textB('cbh-call__t', 'Whiff', WHIFF_CALL.B, WHIFF_CALL.F)
  whiffCall.append(whiffTxt)
  // The bap's calls share the lane: BAP! alone, or what earned the cheap shot over CHEAP SHOT (it pops under it as
  // his paw lands, so the two read as one line of cause and effect).
  const bapCall = callBox('cbh-call--bap', CALL_CENTRE.bap, LANE_POP)
  const bapTxt = goldText('cbh-call__gold', 'Bap!', BAP_CALL.B, BAP_CALL.F, CX, 900)
  bapCall.append(bapTxt)
  const causeCall = callBox('cbh-call--cause', CALL_CENTRE.cause, CAUSE_POP)
  const causeTxt = textB('cbh-call__t', 'Blocked', CAUSE_CALL.B, CAUSE_CALL.F)
  causeCall.append(causeTxt)
  const cheapCall = callBox('cbh-call--cheap', CALL_CENTRE.cheap, CHEAP_POP)
  const cheapTxt = textB('cbh-call__t', 'Cheap shot', CHEAP_CALL.B, CHEAP_CALL.F)
  cheapCall.append(cheapTxt)
  /** Callouts drawn where the prompts are: they yield the moment a new prompt opens. */
  const ringCalls = [slapCall, whiffCall]
  /** Every fight callout (cleared when the fight screen gives way). */
  const fightCalls = [dodgeCall, lateCall, slapCall, whiffCall, bapCall, causeCall, cheapCall]
  calls.append(dodgeCall, lateCall, slapCall, whiffCall, bapCall, causeCall, cheapCall)

  // ---------------------------------------------------------------- instant replay badge
  const rpBadge = div('cbh-rp')
  const rpPlate = div('cbh-dplate cbh-rp__plate')
  place(rpPlate, REPLAY_BADGE.plate)
  const rpDot = div('cbh-rp__dot')
  rpPlate.append(div('cbh-dplate__edge'), div('cbh-dplate__face'), rpDot, txt('cbh-dplate__t cbh-rp__t', 'Replay'))
  rpBadge.append(rpPlate, textB('cbh-rp__skip', 'Tap to skip', REPLAY_BADGE.hint.B, REPLAY_BADGE.hint.F))

  bot.append(growl, bapP, swipe, counter, fin, calls, rpBadge)

  // ---------------------------------------------------------------- gold text helper
  function goldText(cls: string, text: string, B: number, F: number, cx = CX, w = 940): HTMLDivElement {
    const g = div(`cbh-gold ${cls}`)
    place(g, { left: cx - w / 2, width: w, bottom: B - 0.1 * F, height: F, font: F })
    g.append(txt('cbh-gold__shadow', text), txt('cbh-gold__fill', text))
    return g
  }

  // ---------------------------------------------------------------- result screen
  const res = div('cbh-screen cbh-res')
  const resArt = div('cbh-b cbh-res__art')
  resArt.setAttribute('aria-hidden', 'true')

  // BEEF SETTLED sits where concept 06 has it (baseline B 92) and lifts by SETTLED.lift when the buttons arrive.
  // Font 186 keeps 16+ px of street on both sides at 360 px wide (200 left 8 px).
  const settled = div('cbh-head cbh-head--settled')
  const settledLift = div('cbh-lift')
  settledLift.style.setProperty('--lift', u(-SETTLED.lift))
  const settledTilt = div('cbh-tilt')
  const settledTxt = goldText('cbh-settled__t', 'Beef settled', SETTLED.text.B, SETTLED.text.F, CX, 1400)
  const uline = div('cbh-uline')
  place(uline, SETTLED.uline)
  const ulineGlow = div('cbh-uline__glow')
  place(ulineGlow, { left: 250, width: 440, bottom: 54, height: 44 })
  const spark1 = div('cbh-spark cbh-spark--1')
  place(spark1, { left: CX - SETTLED.spark1.size / 2, bottom: SETTLED.spark1.bottom, size: SETTLED.spark1.size })
  spark1.append(svg('-50 -50 100 100', 'cbh-spark__svg', SPARKLE_SVG))
  const spark2 = div('cbh-spark cbh-spark--2')
  place(spark2, SETTLED.spark2)
  spark2.append(svg('-50 -50 100 100', 'cbh-spark__svg', SPARKLE_SVG))
  settledTilt.append(ulineGlow, uline, settledTxt, spark1, spark2)
  settledLift.append(settledTilt)
  settled.append(settledLift)

  const stolen = div('cbh-head cbh-head--stolen')
  stolen.append(textB('cbh-stolen__t', 'Hood stolen', STOLEN.B, STOLEN.F))

  const chewed = div('cbh-head cbh-head--chewed')
  const chewedRule = div('cbh-rule cbh-rule--cash')
  place(chewedRule, CHEWED_RULE)
  chewed.append(textB('cbh-chewed__t', 'Chewed out', CHEWED.B, CHEWED.F), chewedRule)

  const alarm = div('cbh-head cbh-head--alarm')
  const alarmGlow = textB('cbh-alarm__glow', 'Car alarm', ALARM.B, ALARM.F)
  const drawPlate = darkPlate('cbh-draw', 'Draw')
  place(drawPlate, DRAW_PLATE)
  alarm.append(alarmGlow, textB('cbh-alarm__t', 'Car alarm', ALARM.B, ALARM.F), drawPlate)

  // The bottom line; a tap on it rematches like the rest of the street (only the REPLAY plate replays).
  const resHint = textB('cbh-res__hint', 'Tap anywhere to rematch', RESULT_HINT.B, RESULT_HINT.F)
  resArt.append(settled, stolen, chewed, alarm, resHint)

  function darkPlate(cls: string, label: string): HTMLDivElement {
    const p = div(`cbh-dplate ${cls}`)
    p.append(div('cbh-dplate__edge'), div('cbh-dplate__face'), txt('cbh-dplate__t', label))
    return p
  }

  /** Invisible hit area around a plate (a child of the button, so a tap on it presses the button). */
  function slop(btn: HTMLElement, sl: Slop): void {
    const el = div('cbh-slop')
    place(el, { left: -sl.left, right: -sl.right, top: -sl.top, bottom: -sl.bottom })
    btn.append(el)
  }
  const btnBox = div('cbh-b cbh-res__btns')
  const rematchBtn = button('cbh-rematch', 'Rematch', () => handlers.onRematch())
  place(rematchBtn, REMATCH_BTN.rect)
  slop(rematchBtn, REMATCH_BTN.slop)
  const rematchBody = div('cbh-btn__body cbh-yplate')
  rematchBody.append(div('cbh-yplate__edge'), div('cbh-yplate__face'))
  // Three rivets like the concept plate (top-left one missing).
  for (const [x, y] of [[367.5, 10], [11.5, 61.5], [353.5, 62.5]] as const) {
    const r = div('cbh-rivet')
    place(r, { left: x, top: y, size: 15 })
    rematchBody.append(r)
  }
  const rematchTxt = txt('cbh-yplate__t', 'Rematch')
  place(rematchTxt, { left: 0, width: 398, top: 43 - 0.55 * 62, height: 62, font: 62 })
  rematchBody.append(rematchTxt)
  rematchBtn.append(rematchBody)

  const replayBtn = button('cbh-replay', 'Replay', () => handlers.onReplay())
  place(replayBtn, REPLAY_BTN.rect)
  slop(replayBtn, REPLAY_BTN.slop)
  const replayBody = div('cbh-btn__body')
  const replayPlate = darkPlate('cbh-replay__plate', 'Replay')
  replayBody.append(replayPlate)
  replayBtn.append(replayBody)
  // The bottom line rematches as it says (layout.ts RESULT_HIT). A pointer convenience only: the REMATCH plate
  // is the control assistive tech sees.
  const hintHit = button('cbh-res__hit', 'Rematch', () => handlers.onRematch())
  place(hintHit, RESULT_HIT)
  hintHit.tabIndex = -1
  hintHit.setAttribute('aria-hidden', 'true')
  btnBox.append(rematchBtn, replayBtn, hintHit)
  res.append(resArt, btnBox)

  // ---------------------------------------------------------------- title screen
  const title = div('cbh-screen cbh-title')
  // The press passes through to the game's pointerdown (app.ts), which starts the fight at the touch's own time;
  // click is only the keyboard's path (Enter or Space on the focused button).
  const startHit = button('cbh-hit', 'Tap to fight', () => handlers.onStart(), true)
  const titleArt = div('cbh-b cbh-title__art')
  titleArt.setAttribute('aria-hidden', 'true')
  const tMango = textB('cbh-title__name cbh-title__name--mango', 'Mango', 262, 103, 378 - 300, 600)
  const tCash = textB('cbh-title__name cbh-title__name--cash', 'Cash', 262, 103, 616 + 300, 600)
  const vs = div('cbh-vs')
  place(vs, { left: 397, bottom: 246, width: 184, height: 99 })
  const vsTxt = txt('cbh-vs__t', 'vs')
  place(vsTxt, { left: 0, width: 184, top: 49.5 - 0.55 * 94, height: 94, font: 94 })
  vs.append(div('cbh-vs__face'), vsTxt)
  const ruleL = div('cbh-rule cbh-rule--gold')
  place(ruleL, { left: 72, width: 231, bottom: 218, height: 5.5 })
  const ruleR = div('cbh-rule cbh-rule--gold')
  place(ruleR, { left: 641, width: 221, bottom: 218, height: 5.5 })
  const tDeli = textB('cbh-title__deli', 'Marlin Deli', 187, 48.6)
  const tTap = textB('cbh-title__tap', 'Tap to fight', 121, 45.7)
  const thinL = div('cbh-thin')
  place(thinL, { left: 253, width: 72, bottom: 135.5, height: 2.6 })
  const thinR = div('cbh-thin')
  place(thinR, { left: 622, width: 68, bottom: 135.5, height: 2.6 })
  const tapRow = div('cbh-taprow')
  tapRow.append(tTap, thinL, thinR)
  titleArt.append(tMango, vs, tCash, ruleL, ruleR, tDeli, tapRow)
  title.append(startHit, titleArt)

  // ---------------------------------------------------------------- pause screen
  const pause = div('cbh-screen cbh-pause')
  const pauseDim = div('cbh-pause__dim')
  const resumeHit = button('cbh-hit', 'Paused. Tap to resume', () => handlers.onResume())
  const pauseArt = div('cbh-b cbh-pause__art')
  pauseArt.setAttribute('aria-hidden', 'true')
  const pThinL = div('cbh-thin')
  place(pThinL, { left: 228, width: 80, bottom: 244.5, height: 2.6 })
  const pThinR = div('cbh-thin')
  place(pThinR, { left: 634, width: 80, bottom: 244.5, height: 2.6 })
  const pauseTap = textB('cbh-pause__tap', 'Tap to resume', 230, 46)
  pauseArt.append(textB('cbh-pause__t', 'Paused', 330, 150), pauseTap, pThinL, pThinR)
  pause.append(pauseDim, resumeHit, pauseArt)
  /** The pause screen asks for a reload (the graphics context is gone). */
  let reloadAsked = false
  function askReload(on: boolean): void {
    if (on === reloadAsked) return
    reloadAsked = on
    pauseTap.firstElementChild!.textContent = on ? 'Tap to reload' : 'Tap to resume'
    resumeHit.setAttribute('aria-label', on ? 'Graphics stopped. Tap to reload' : 'Paused. Tap to resume')
    if (on && screen === 'paused') announce('Graphics stopped. Tap to reload.')
  }

  // ---------------------------------------------------------------- busy ring (a catch-up holds the last frame)
  const busyRing = div('cbh-busy')
  busyRing.setAttribute('aria-hidden', 'true')
  function busy(on: boolean): void {
    const b = on ? '1' : '0'
    if (ds.busy !== b) ds.busy = b
  }

  // ---------------------------------------------------------------- settings toggles
  const toggles = div('cbh-toggles')
  function toggle(cls: string, label: string, onClick: () => void): Toggle {
    const el = button(`cbh-toggle ${cls}`, label, onClick)
    el.setAttribute('aria-pressed', 'false')
    const disc = document.createElement('span')
    disc.className = 'cbh-toggle__disc'
    const icon = svg('0 0 24 24', 'cbh-toggle__icon', '')
    disc.append(icon)
    const cap = document.createElement('span')
    cap.className = 'cbh-toggle__cap'
    el.append(disc, cap)
    toggles.append(el)
    return { el, icon, cap, on: null }
  }
  const tgMute = toggle('cbh-toggle--sound', 'Mute', () => handlers.onToggleMute())
  const tgMotion = toggle('cbh-toggle--motion', 'Reduce motion', () => handlers.onToggleReducedMotion())
  const tgHand = toggle('cbh-toggle--hand', 'Left-handed', () => handlers.onToggleLeftHanded())
  const tgClassic = toggle('cbh-toggle--classic', 'Classic controls', () => handlers.onToggleClassic?.())
  const tgHelp = toggle('cbh-toggle--help', 'Help', () => handlers.onHelp?.(true))
  tgHelp.el.removeAttribute('aria-pressed')
  tgHelp.icon.innerHTML = V2_ICONS.help
  tgHelp.cap.textContent = 'Help'

  function setToggle(t: Toggle, on: boolean, icon: string, cap: string): void {
    if (t.on === on) return
    t.on = on
    t.el.setAttribute('aria-pressed', on ? 'true' : 'false')
    t.icon.innerHTML = icon
    t.cap.textContent = cap
  }

  // ---------------------------------------------------------------- live region
  const sr = div('cbh-sr')
  sr.setAttribute('role', 'status')
  let srLast = ''
  function announce(msg: string): void {
    // Toggle a trailing zero-width space so a repeated message is still announced.
    const next = msg === srLast.replace(/\u200b$/, '') && !srLast.endsWith('\u200b') ? `${msg}\u200b` : msg
    srLast = next
    sr.textContent = next
  }

  // ---------------------------------------------------------------- V2 (beginner) layer (src/hud/v2.ts)
  const v2 = createV2({
    id,
    handlers,
    play: (el, frames, timing) => play(el, frames, timing),
    stop: (el) => stop(el),
    announce: (msg) => announce(msg),
    now: () => nf(now()),
    rm: () => rm,
  })
  bars.mango.group.append(v2.crown)
  // V3: the fighters' portraits at the bar's two ends (v2.css shows them in the beginner duel only)
  barWrap.append(...v2.faces)
  const [v2Layer, v2Help] = v2.layers as [HTMLElement, HTMLElement]
  ds.controls = 'classic'

  hud.append(scrim, vignette, top, bot, res, title, pause, v2Layer, v2.pauseBtn, toggles, v2Help, busyRing, sr)
  root.append(hud)

  // ---------------------------------------------------------------- animation helpers
  function play(el: Element, frames: Keyframe[], timing: KeyframeAnimationOptions): void {
    anims.get(el)?.cancel()
    if (typeof el.animate !== 'function') return
    const a = el.animate(frames, timing)
    anims.set(el, a)
    a.addEventListener('finish', () => {
      if (anims.get(el) === a && timing.fill !== 'forwards') anims.delete(el)
    })
  }
  function stop(el: Element): void {
    const a = anims.get(el)
    if (a) {
      a.cancel()
      anims.delete(el)
    }
  }
  const fade = (dur: number, from = 0, to = 1): [Keyframe[], KeyframeAnimationOptions] => [
    [{ opacity: from }, { opacity: to }],
    { duration: dur, easing: 'ease-out' },
  ]

  function setSpanText(box: HTMLElement, text: string): void {
    for (const s of Array.from(box.querySelectorAll('span'))) if (s.textContent !== text) s.textContent = text
  }

  /** Pop-in, hold, fade-out callout. `hold` freezes it at the peak. */
  function callout(el: HTMLElement, opts: FlashOpts, dur: number): void {
    const pop = pops.get(el) ?? RING_POP
    callAt.set(el, { t: nf(now()), dur, hold: !!opts.hold })
    if (opts.hold) {
      play(
        el,
        rm
          ? [{ opacity: 0 }, { opacity: 1 }]
          : [
              { opacity: 0, transform: `scale(${pop})`, easing: 'cubic-bezier(.2,.8,.3,1)' },
              { opacity: 1, transform: 'scale(.97)', offset: 0.65 },
              { opacity: 1, transform: 'scale(1)' },
            ],
        { duration: rm ? 160 : 220, fill: 'forwards' },
      )
      return
    }
    play(
      el,
      rm
        ? [{ opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 1, offset: 0.74 }, { opacity: 0 }]
        : [
            { opacity: 0, transform: `scale(${pop})`, easing: 'cubic-bezier(.2,.8,.3,1)' },
            { opacity: 1, transform: 'scale(.97)', offset: 0.12 },
            { opacity: 1, transform: 'scale(1)', offset: 0.2 },
            { opacity: 1, transform: 'scale(1)', offset: 0.76, easing: 'ease-in' },
            { opacity: 0, transform: 'scale(1.03)' },
          ],
      { duration: dur },
    )
  }

  /**
   * A ring callout still up when the next prompt opens gives way to it: a quick fade from its opacity now,
   * worked out on the HUD clock from the callout's keyframes (no style read, the same in captures).
   */
  function yieldCall(el: HTMLElement, t: number): void {
    const c = callAt.get(el)
    if (!c) return
    callAt.delete(el)
    const k = c.hold ? 0.5 : (t - c.t) / c.dur
    if (!(k >= 0 && k < 1) || !anims.has(el)) return
    const up = 0.12
    const down = rm ? 0.74 : 0.76
    const o = k < up ? k / up : k < down ? 1 : 1 - (k - down) / (1 - down)
    if (!(o > 0.02)) {
      stop(el)
      return
    }
    play(el, [{ opacity: o }, { opacity: 0 }], { duration: 90, easing: 'ease-out' })
  }

  function burst(el: HTMLElement, scaleTo: number, dur: number): void {
    play(
      el,
      rm
        ? [{ opacity: 0.85 }, { opacity: 0 }]
        : [
            { opacity: 0.95, transform: 'scale(1)' },
            { opacity: 0, transform: `scale(${scaleTo})` },
          ],
      { duration: dur, easing: 'cubic-bezier(.15,.7,.3,1)' },
    )
  }

  function punch(el: HTMLElement, s = 1.12, dur = 200): void {
    if (rm) play(el, [{ opacity: 0.55 }, { opacity: 1 }], { duration: dur, easing: 'ease-out' })
    else play(el, [{ transform: `scale(${s})` }, { transform: 'scale(1)' }], { duration: dur, easing: 'cubic-bezier(.2,.9,.3,1.2)' })
  }

  function hitBar(b: Bar, t: number): void {
    b.flashT = t
    play(b.flash, [{ opacity: 0.95 }, { opacity: 0 }], { duration: 260, easing: 'ease-out' })
    if (!rm) {
      play(
        b.group,
        [
          { transform: 'translate(0, 0)' },
          { transform: 'translate(-1.3%, 2.4%)' },
          { transform: 'translate(1.1%, -1.6%)' },
          { transform: 'translate(-0.6%, 0.8%)' },
          { transform: 'translate(0, 0)' },
        ],
        { duration: 240, easing: 'linear' },
      )
    }
  }

  // ---------------------------------------------------------------- per-frame state
  let screen: HudScreen | '' = ''
  let lastPlay: HudScreen = 'title'
  let prompt: HudPrompt = 'none'
  let lastBarT = barNow()
  let timerSecs = Number.NaN
  let timerLow = false
  let growlP = -1
  let growlState = ''
  let swipeOp = -1
  let tapsLit = -1
  let zoneKey = ''
  let finP = -1
  let heldKey = ''
  let bapZoneKey = ''
  let bapX = Number.NaN
  let bapState = ''
  let guardOn: boolean | null = null
  /** Title prewarm (warm()): asked for (ms), and when the painting stops (performance.now: a GPU matter, not the show's clock). */
  let warmAsk = 0
  let warmUntil = NaN
  let warmFrames = 0
  let resultOn = false
  let resultT0 = 0
  let phase: 'main' | 'sleeper' = 'main'
  let outcome = ''
  let canRematch: boolean | null = null
  let canReplay: boolean | null = null

  function stepBar(b: Bar, value: number, max: number, t: number, dt: number): void {
    const v = max > 0 ? clamp01(nf(value) / max) : 0
    // The first value snaps (NaN target); refills (rematch) snap too.
    if (!(v <= b.target + 1e-6)) {
      b.shown = v
      b.ghostV = v
    } else if (v < b.target - 1e-6) {
      b.dropT = t
      if (t - b.flashT > BAR.flashGapMs) hitBar(b, t)
    }
    b.target = v
    // the fill drops at the hit (a drained fill read as Cash still standing after the KO)
    b.shown = v
    if (b.ghostV < b.shown) b.ghostV = b.shown
    if (b.ghostV > b.shown && t - b.dropT >= BAR.ghostHoldMs) b.ghostV = Math.max(b.shown, b.ghostV - dt * BAR.ghostRate)
    const f = Math.round(b.shown * 10000) / 10000
    const g = Math.round(b.ghostV * 10000) / 10000
    if (f !== b.wFill) {
      b.wFill = f
      b.fill.style.transform = `scaleX(${f})`
    }
    if (g !== b.wGhost) {
      b.wGhost = g
      b.ghost.style.transform = `scaleX(${g})`
    }
    const low = v > 0 && v <= 0.25 + 1e-6
    if (low !== b.low) {
      b.low = low
      b.track.classList.toggle('is-low', low)
    }
  }

  function enterHead(el: HTMLElement, kind: 'slam' | 'rise' | 'drop'): void {
    if (rm) {
      play(el, ...fade(320))
      return
    }
    if (kind === 'slam')
      play(
        el,
        [
          // from 1.3: a bigger start ran BEEF SETTLED off both sides of a 360 px screen while it was already showing
          { opacity: 0, transform: 'scale(1.3)', easing: 'cubic-bezier(.3,.6,.4,1)' },
          { opacity: 1, transform: 'scale(.94)', offset: 0.55, easing: 'ease-out' },
          { opacity: 1, transform: 'scale(1)' },
        ],
        { duration: 340 },
      )
    else if (kind === 'drop')
      play(
        el,
        [
          { opacity: 0, transform: 'translateY(-6%)', easing: 'cubic-bezier(.3,.7,.4,1)' },
          { opacity: 1, transform: 'translateY(0.6%)', offset: 0.7 },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        { duration: 380 },
      )
    else
      play(
        el,
        [
          { opacity: 0, transform: 'translateY(3%)' },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        { duration: 360, easing: 'cubic-bezier(.2,.8,.3,1)' },
      )
  }

  function onScreen(next: HudScreen): void {
    const prev = screen
    screen = next
    ds.screen = next
    if (next !== 'paused') lastPlay = next
    if (prev === 'fight' && next !== 'paused') {
      // Clear fight callouts so they never overlap result text.
      for (const c of fightCalls) stop(c)
    }
    if (next === 'title') {
      if (rm) play(titleArt, ...fade(360))
      else {
        play(tMango, [{ opacity: 0, transform: 'translateX(-12%)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.2,.8,.3,1)' })
        play(tCash, [{ opacity: 0, transform: 'translateX(12%)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.2,.8,.3,1)' })
        play(vs, [{ opacity: 0, transform: 'scale(1.8)' }, { opacity: 1, transform: 'scale(.94)', offset: 0.7 }, { opacity: 1, transform: 'none' }], { duration: 360, delay: 160, easing: 'ease-out', fill: 'backwards' })
      }
      announce('Mango versus Cash. Marlin Deli. Tap to fight.')
    } else if (next === 'fight') {
      if (prev !== 'paused') {
        if (rm) play(barWrap, ...fade(260))
        else play(barWrap, [{ opacity: 0, transform: 'translateY(-60%)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.8,.3,1)' })
        announce('Fight')
      }
    } else if (next === 'paused') {
      announce('Paused. Tap to resume.')
    }
  }

  function barVisible(): boolean {
    if (screen === 'fight') return true
    if (screen === 'result') return phase !== 'sleeper'
    if (screen === 'paused') return lastPlay === 'fight' || (lastPlay === 'result' && phase !== 'sleeper')
    return false
  }

  function updateResult(v: HudView, t: number): void {
    const r = v.result
    if (v.screen === 'result' && r) {
      if (!resultOn || r.outcome !== outcome) {
        resultOn = true
        resultT0 = t
        phase = 'main'
        outcome = r.outcome
        ds.outcome = r.outcome
        ds.phase = 'main'
        if (r.outcome === 'win') {
          enterHead(settled, 'slam')
          if (!rm) {
            play(uline, [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: 420, delay: 180, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' })
            play(spark1, [{ opacity: 0, transform: 'scale(.2) rotate(-40deg)' }, { opacity: 1, transform: 'scale(1.25) rotate(0deg)', offset: 0.5 }, { opacity: 0.95, transform: 'scale(1) rotate(10deg)' }], { duration: 520, delay: 380, fill: 'backwards' })
          }
          announce('Beef settled. You win.')
        } else if (r.outcome === 'loss') {
          enterHead(chewed, 'drop')
          announce('Chewed out. Cash wins.')
        } else {
          enterHead(alarm, 'drop')
          announce('Car alarm. Draw.')
        }
      }
      const revealed = r.sleeperRevealed ?? t - resultT0 >= sleeperDelayMs
      if (phase === 'main' && r.outcome === 'win' && r.sleeper && revealed) {
        phase = 'sleeper'
        ds.phase = 'sleeper'
        enterHead(stolen, 'rise')
        announce('Hood stolen.')
      }
      // While a sleeper reveal is pending the KO keeps the screen to itself.
      const gate = r.outcome !== 'win' || !r.sleeper || phase === 'sleeper'
      const rem = r.canRematch && gate
      const rep = r.canReplay && gate
      if (rem !== canRematch || rep !== canReplay) {
        canRematch = rem
        canReplay = rep
        rematchBtn.classList.toggle('is-on', rem)
        resHint.classList.toggle('is-on', rem)
        hintHit.classList.toggle('is-on', rem)
        replayBtn.classList.toggle('is-on', rep)
        ds.btns = rem || rep ? '1' : '0'
      }
    } else if (v.screen !== 'paused' && resultOn) {
      resultOn = false
      outcome = ''
      phase = 'main'
      ds.phase = 'main'
      ds.outcome = ''
      ds.btns = '0'
      canRematch = null
      canReplay = null
      rematchBtn.classList.remove('is-on')
      replayBtn.classList.remove('is-on')
      resHint.classList.remove('is-on')
      hintHit.classList.remove('is-on')
    }
  }

  function updateFinisher(v: HudView): void {
    const f = v.finisher
    if (!f) return
    const win = Math.max(1, nf(f.windowMs))
    const z0 = Math.max(0, Math.min(win, nf(f.zoneStartMs)))
    const z1 = Math.max(z0, Math.min(win, nf(f.zoneEndMs)))
    const key = `${win}|${z0}|${z1}`
    if (key !== zoneKey) {
      zoneKey = key
      const a0 = (z0 / win) * 360
      const a1 = (z1 / win) * 360
      const d = arcPath(zr, a0, a1)
      zoneArc?.setAttribute('d', d)
      zoneHalo?.setAttribute('d', d)
      zoneGlow?.setAttribute('d', d)
      const tick = (a: number): string => {
        const rad = (a * Math.PI) / 180
        const r0 = R - FIN_RING.t - 3
        const r1 = R + 3
        const s = Math.sin(rad)
        const c = -Math.cos(rad)
        return `M ${(r0 * s).toFixed(2)} ${(r0 * c).toFixed(2)} L ${(r1 * s).toFixed(2)} ${(r1 * c).toFixed(2)}`
      }
      zoneTicks?.setAttribute('d', `${tick(a0)} ${tick(a1)}`)
    }
    const p = Math.round(clamp01(1 - nf(f.openElapsedMs) / win) * 500) / 500
    if (p !== finP) {
      finP = p
      finWindow.set(p)
    }
    const held = f.heldMs
    let hk: string
    if (held === null || !Number.isFinite(held)) {
      hk = 'idle'
      finHeld.set(0)
    } else {
      const hp = clamp01(held / win)
      finHeld.set(hp)
      const deg = Math.round(hp * 3600) / 10
      finNeedle.style.transform = `rotate(${deg}deg)`
      hk = held < z0 ? 'early' : held <= z1 ? 'zone' : 'over'
    }
    if (hk !== heldKey) {
      heldKey = hk
      fin.dataset.hold = hk
    }
  }

  function updateBap(b: HudBap): void {
    const bar = Math.max(1, nf(b.barMs))
    const z0 = Math.max(0, Math.min(bar, nf(b.zoneStartMs)))
    const z1 = Math.max(z0, Math.min(bar, nf(b.zoneEndMs)))
    const key = `${bar}|${z0}|${z1}`
    if (key !== bapZoneKey) {
      bapZoneKey = key
      place(bapZone, { left: (z0 / bar) * BB.width, width: ((z1 - z0) / bar) * BB.width, bottom: BB.inset, height: BB.height - 2 * BB.inset })
    }
    const el = Math.max(0, Math.min(bar, nf(b.elapsedMs)))
    const x = Math.round((el / bar) * BB.width * 2) / 2
    if (x !== bapX) {
      bapX = x
      bapMarker.style.transform = `translateX(${u(x - BB.marker.width / 2)})`
    }
    // the zone lights while the marker is in it (the colour flips at once: feedback, no paint-bound transition)
    const st = b.result !== 'live' ? b.result : el < z0 ? 'before' : el <= z1 ? 'in' : 'after'
    if (st !== bapState) {
      bapState = st
      bapP.dataset.state = st
    }
  }

  function update(v: HudView): void {
    const t = nf(now())

    const nextRm = !!v.settings.reducedMotion
    if (nextRm !== rm) {
      rm = nextRm
      ds.rm = rm ? '1' : '0'
    }
    const mirror = v.mirrored ? '1' : '0'
    if (ds.mirror !== mirror) ds.mirror = mirror
    setToggle(tgMute, v.settings.muted, v.settings.muted ? ICONS.muted : ICONS.sound, v.settings.muted ? 'Muted' : 'Sound')
    setToggle(tgMotion, v.settings.reducedMotion, v.settings.reducedMotion ? ICONS.calm : ICONS.motion, v.settings.reducedMotion ? 'Reduced' : 'Motion')
    setToggle(tgHand, v.settings.leftHanded, ICONS.swipe, v.settings.leftHanded ? 'Lefty' : 'Righty')
    setToggle(tgClassic, !!v.settings.classic, V2_ICONS.classic, 'Classic')
    const ctl = v.controls === 'beginner' ? 'beginner' : 'classic'
    if (ds.controls !== ctl) ds.controls = ctl
    v2.crown.classList.toggle('is-on', ctl === 'beginner' && !!v.v2?.crown)

    if (v.screen !== screen) onScreen(v.screen)
    askReload(!!v.reload)
    warmStep()
    updateResult(v, t)
    // Instant replay: a clean frame with the REPLAY badge (tap to skip) instead of the prompts and the bars.
    const replay = v.screen === 'fight' && !!v.replay
    const rp = replay ? '1' : '0'
    if (ds.replay !== rp) {
      ds.replay = rp
      if (replay) announce('Replay. Tap to skip.')
    }
    const bv = barVisible() && !replay ? '1' : '0'
    if (ds.bar !== bv) ds.bar = bv
    // Pause stays on the fight HUD in both rule sets, so Classic can reach the settings toggles without a reload.
    const clockOut = v.controls === 'beginner' && !!v.v2?.clockOut
    const pauseOn = v.screen === 'fight' && !replay && !clockOut ? '1' : '0'
    if (ds.pause !== pauseOn) ds.pause = pauseOn

    // Nerve bars (on their own clock, see HudOptions.barNow) and the round clock.
    const bt = nf(barNow())
    const bdt = Math.min(100, Math.max(0, bt - lastBarT))
    lastBarT = bt
    const max = nf(v.maxNerve) || 4
    stepBar(bars.mango, v.mango, max, bt, bdt)
    stepBar(bars.cash, v.cash, max, bt, bdt)
    const secs = Number.isFinite(v.timeLeftMs) ? Math.max(0, Math.ceil(v.timeLeftMs / 1000)) : 0
    if (secs !== timerSecs) {
      timerSecs = secs
      timerText.textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`
    }
    const low = v.screen === 'fight' && secs > 0 && secs <= 5
    if (low !== timerLow) {
      timerLow = low
      timer.classList.toggle('is-low', low)
    }
    const ch = v.charged && !replay && (v.screen === 'fight' || v.screen === 'paused') ? '1' : '0'
    if (ds.charged !== ch) ds.charged = ch

    // Prompts (fight only; none in the replay).
    const pr: HudPrompt = v.screen === 'fight' && !replay ? v.prompt : 'none'
    if (pr !== prompt) {
      prompt = pr
      ds.prompt = pr
      const inner = pr === 'growl' ? growlIn : pr === 'bap' ? bapIn : pr === 'swipe' ? swipeIn : pr === 'counter' ? counterIn : pr === 'finisher' ? finIn : null
      if (inner && !rm) play(inner, [{ transform: 'translateY(3.5%)' }, { transform: 'none' }], { duration: 200, easing: 'cubic-bezier(.2,.8,.3,1)' })
      // the new prompt has the floor: BIG SLAP / WHIFF (drawn where the prompts are) step aside
      if (inner) for (const c of ringCalls) yieldCall(c, t)
    }
    // kept current under the bap bar too: the bar takes over at the very instant the charge banks, and the growl
    // prompt it gives back to must already read CHARGED (its label would cross-fade from HOLD TO GROWL in view)
    if (pr === 'growl' || pr === 'bap' || growlP < 0) {
      const p = v.charged ? 1 : clamp01(v.growlProgress)
      if (p !== growlP) {
        growlP = p
        growlArc.set(p)
      }
      const gs = v.charged ? 'charged' : p > 0 ? 'growling' : 'idle'
      if (gs !== growlState) {
        growlState = gs
        growl.dataset.state = gs
      }
    }
    const guard = !!v.guard && pr === 'growl'
    if (pr === 'swipe' || pr === 'growl' || swipeOp < 0 || guard !== guardOn) {
      const op = Math.round(clamp01(v.swipeHint) * 50) / 50
      if (op !== swipeOp || guard !== guardOn) {
        swipeOp = op
        guardOn = guard
        swipeIn.style.opacity = String(op)
        // his paw up: the row says to wait instead of teaching the swipe
        growlHint.style.opacity = guard ? '0' : String(op)
        guardHint.style.opacity = guard ? '1' : '0'
      }
    }
    if (pr === 'bap' && v.bap) updateBap(v.bap)
    const n = v.counterTaps
    if (n !== tapsLit) {
      tapsLit = n
      taps.forEach((tp, i) => tp.el.classList.toggle('is-lit', i < n))
    }
    if (pr === 'finisher') updateFinisher(v)
    v2.update(v, t)
  }

  /**
   * The beginner duel takes its callouts from the round's events (event()); of the director's classic flashes only
   * the nerve bars' hit flashes apply to it (its "Time up!" is a V2 callout in the lane: the classic TIME UP sits
   * where the V2 result card's verdict goes).
   */
  const V2_FLASHES: ReadonlySet<FlashKind> = new Set<FlashKind>(['mangoHit', 'cashHit'])
  function flash(kind: FlashKind, opts: FlashOpts = {}): void {
    // The attract demo fights behind the title: its callouts would land on MANGO VS CASH.
    if (screen === 'title') return
    if (ds.controls === 'beginner' && !V2_FLASHES.has(kind)) return
    const t = nf(now())
    switch (kind) {
      case 'charged':
        burst(ringBurst, 1.5, 560)
        punch(growlCharged, 1.18, 260)
        if (!rm) play(badgeRing, [{ transform: 'scale(1.6)' }, { transform: 'scale(1)' }], { duration: 300, easing: 'cubic-bezier(.2,.9,.3,1.3)' })
        announce('Charged')
        break
      case 'perfectDodge':
        if (typeof opts.text === 'string') setSpanText(dodgeTxt, opts.text)
        callout(dodgeCall, opts, 900)
        if (!rm) {
          play(
            dodgeArrow.firstElementChild ?? dodgeArrow,
            opts.hold
              ? [{ transform: 'translateX(26%)' }, { transform: 'translateX(0)' }]
              : [{ transform: 'translateX(26%)', easing: 'cubic-bezier(.1,.8,.3,1)' }, { transform: 'translateX(0)', offset: 0.2 }, { transform: 'translateX(-4%)' }],
            { duration: opts.hold ? 220 : 900, fill: opts.hold ? 'forwards' : 'none' },
          )
        }
        announce('Perfect dodge')
        break
      case 'counter1':
      case 'counter2': {
        const tp = taps[kind === 'counter1' ? 0 : 1]
        if (tp) {
          burst(tp.burst, 1.7, 420)
          if (!rm) play(tp.lit, [{ transform: 'scale(.6)' }, { transform: 'scale(1.1)', offset: 0.55 }, { transform: 'scale(1)' }], { duration: 220, easing: 'ease-out' })
        }
        punch(counterLabel, kind === 'counter2' ? 1.16 : 1.1)
        break
      }
      case 'struck':
        play(vignette, [{ opacity: 0 }, { opacity: 1, offset: 0.14 }, { opacity: 0 }], { duration: 460, easing: 'ease-out' })
        if (opts.late || typeof opts.text === 'string') {
          setSpanText(lateTxt, typeof opts.text === 'string' ? opts.text : 'Too late')
          callout(lateCall, opts, 820)
        }
        if (t - bars.mango.flashT > BAR.flashGapMs) hitBar(bars.mango, t)
        break
      case 'mangoHit':
      case 'cashHit': {
        const b = kind === 'mangoHit' ? bars.mango : bars.cash
        if (t - b.flashT > BAR.flashGapMs) hitBar(b, t)
        break
      }
      case 'finisherSuccess':
        if (typeof opts.text === 'string') setSpanText(slapTxt, opts.text)
        callout(slapCall, opts, 1100)
        burst(finBurst, 1.45, 520)
        announce('Big slap')
        break
      case 'finisherMiss':
        if (typeof opts.text === 'string') setSpanText(whiffTxt, opts.text)
        callout(whiffCall, opts, 900)
        if (!rm) play(finRing, [{ transform: 'translateX(0)' }, { transform: 'translateX(-4%)' }, { transform: 'translateX(3%)' }, { transform: 'translateX(-1.5%)' }, { transform: 'translateX(0)' }], { duration: 260 })
        break
      // one message at a time in the lane: a new bap call takes over from the last one at once
      case 'bap':
        yieldCall(causeCall, t)
        yieldCall(cheapCall, t)
        if (typeof opts.text === 'string') setSpanText(bapTxt, opts.text)
        callout(bapCall, opts, 900)
        burst(bapBurst, 1.12, 420)
        announce('Bap')
        break
      case 'blocked':
      case 'bapWhiff':
      case 'tooEarly': {
        const text = typeof opts.text === 'string' ? opts.text : kind === 'blocked' ? 'Blocked' : kind === 'bapWhiff' ? 'Whiff' : 'Too early'
        yieldCall(bapCall, t)
        yieldCall(cheapCall, t)
        setSpanText(causeTxt, text)
        causeCall.dataset.kind = kind
        callout(causeCall, opts, 1000)
        announce(text)
        break
      }
      case 'cheapShot':
        yieldCall(bapCall, t)
        if (typeof opts.text === 'string') setSpanText(cheapTxt, opts.text)
        callout(cheapCall, opts, 900)
        play(vignette, [{ opacity: 0 }, { opacity: 1, offset: 0.14 }, { opacity: 0 }], { duration: 460, easing: 'ease-out' })
        if (t - bars.mango.flashT > BAR.flashGapMs) hitBar(bars.mango, t)
        announce('Cheap shot')
        break
      case 'timeUp':
        if (typeof opts.text === 'string') setSpanText(timeTxt, opts.text)
        callout(timeCall, opts, 1300)
        play(timerFlash, [{ opacity: 0.9 }, { opacity: 0 }], { duration: 420, easing: 'ease-out' })
        announce('Time up')
        break
    }
  }

  /**
   * The fight widgets painted once at 1 % opacity under the title (hud.css data-warm): their first paint
   * builds GPU pipelines (gradients, blurred box shadows, round-capped strokes, gold text), which stalled the
   * GPU thread 100-110 ms on the frame the finisher ring opened and 40 ms at the counter and the first hold,
   * at 4x CPU. The zone paths get a stand-in arc for it; the geometry does not matter, the draw types do.
   */
  function warm(ms = 600): void {
    if (!Number.isFinite(warmUntil)) warmAsk = Math.max(1, ms)
  }
  const warmZone = [zoneGlow, zoneHalo, zoneArc, zoneTicks]
  function warmStep(): void {
    const t = performance.now()
    if (warmAsk > 0 && screen === 'title') {
      warmUntil = t + warmAsk
      warmAsk = 0
      warmFrames = 0
      ds.warm = '1'
      if (!zoneKey) for (const p of warmZone) p?.setAttribute('d', arcPath(zr, 140, 220))
    }
    if (!Number.isFinite(warmUntil)) return
    // at least a dozen painted frames as well as the time: a page still loading can spend 600 ms in two
    warmFrames++
    if (screen === 'title' && (t < warmUntil || warmFrames <= 12)) return
    warmUntil = NaN
    delete ds.warm
    if (!zoneKey) for (const p of warmZone) p?.setAttribute('d', '')
  }

  function destroy(): void {
    for (const a of anims.values()) a.cancel()
    anims.clear()
    hud.remove()
    root.classList.remove('cbh-host')
  }

  /** V2 round events (classic events pass through untouched). */
  function event(e: GameEvent, attract = false): void {
    if (ds.controls === 'beginner') v2.event(e, attract)
  }

  return {
    update,
    flash,
    warm,
    busy,
    event,
    pad: (kind: HudPad) => v2.pad(kind),
    portrait: (who) => v2.portrait(who),
    destroy,
  }
}
