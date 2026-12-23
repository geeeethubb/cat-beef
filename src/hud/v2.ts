// V2 (beginner) HUD layer: the DUCK and BAP pads, the hint line, the callouts the V2 events earn, the lesson's cues,
// the in-fight pause button, the Help card and the result card (Mango's portrait with WIN / LOSS / DRAW, Cash's
// warning pose after a loss, Exit and the dodge-twice offer). createHud (src/hud/hud.ts) builds it once; it shows only
// while the view says controls 'beginner' (.cbh[data-controls='beginner'], src/hud/v2.css), so the classic HUD is
// untouched. Like the rest of the HUD it writes to the DOM only when a value changes and animates only transform and
// opacity.
//
// Layout (art units, 1u = width / 941; B = above the bottom safe inset): the pads stand B 26 up, 40 % of the width
// each and at least 76 CSS px tall; the hint line sits on top of them; the callout lane over that, still well under
// both faces (the heads sit above B 900 at 360 x 800, 390 x 844 and 430 x 932). Nothing sits over the cats' heads.
import './v2.css'
import type { GameEvent, HintId, LessonStep } from '../sim/types.ts'
import type { HudHandlers, HudPad, HudView } from './types.ts'
import { button, div, svg, txt } from './dom.ts'
import { pawSvg } from './art.ts'
import { BAP_MARK_SVG, CROWN_SVG, DUCK_MARK_SVG, LAUREL_SVG, THUMB_SVG, V2_ICONS, bapSvg, cashFaceSvg, mangoFaceSvg, cashStuckSvg, cashTwiceSvg, cashWarnSvg, duckSvg, mangoDizzySvg, pulseWaitSvg } from './v2art.ts'

/** What the HUD needs from createHud. */
export interface V2Ctx {
  id: string
  handlers: HudHandlers
  play(el: Element, frames: Keyframe[], timing: KeyframeAnimationOptions): void
  stop(el: Element): void
  announce(msg: string): void
  /** HUD clock (ms). */
  now(): number
  /** Reduced motion is on. */
  rm(): boolean
}

export interface V2Part {
  /** Elements to append to the HUD root, in paint order. */
  readonly layers: HTMLElement[]
  /** The crown on Mango's nerve plate (createHud places it in the top bar). */
  readonly crown: HTMLElement
  /** The top bar's portraits (V3, 02-Duck; createHud places them in the bar, shown in the beginner duel only). */
  readonly faces: readonly HTMLElement[]
  /** In-fight pause; createHud places it on the HUD root so Classic can show it too. */
  readonly pauseBtn: HTMLElement
  update(v: HudView, t: number): void
  /** A round event; `attract`: the title reel's (no callouts over the title, C3-01). */
  event(e: GameEvent, attract?: boolean): void
  pad(kind: HudPad): void
  portrait(who: 'mango' | 'cash'): HTMLCanvasElement
}

/**
 * The one short line for each lost point (and the first bounce off the shield), in the duel's three plain words
 * (V3): paw drawn back means DUCK, guard forward means wait, a missed paw means BAP. Shown above the pads, alone: it
 * replaces the callout it follows and goes at Cash's next cue.
 */
export const HINT_TEXT: Readonly<Record<HintId, string>> = {
  'duck-back': 'Paw pulled back? DUCK!',
  twice: 'Two swipes? DUCK twice!',
  'too-early': 'Wait for the paw, then DUCK!',
  'not-now': 'Paw pulled back? DUCK, not bap',
  shield: 'Paw up front: wait, then duck',
  wait: 'Bumps first: wait for the swipe',
}

/** The live cues while the player learns (after the lesson, until two real perfect ducks: HudV2.coach). */
export const CUE_TEXT = { wait: 'Wait', duck: 'Duck!', bap: 'Bap!' } as const
/** The reply's BAP! cue follows the perfect dodge's callout this long after the reply opens. */
export const REPLY_CUE_MS = 300
/** How long each cue word holds (ms): the guard's shield (1100 ms), the warning (850 ms), the rest of the reply. */
const B2CUE = { guardMs: 1100, tellMs: 850, replyMs: 650 } as const

/** The result banner's gag title (the red stripe under who won). */
type HudResultKey = 'win' | 'loss' | 'tie' | 'stolen'
export const RESULT_SUB: Readonly<Record<HudResultKey, string>> = { win: 'Beef settled', stolen: 'Hood stolen', loss: 'Chewed out', tie: 'Car alarm' }
/** The result's one coaching line (none after a win). */
export const RESULT_COACH: Readonly<Partial<Record<string, string>>> = { win: '', loss: 'Paw pulled back? DUCK!', tie: 'Duck, then BAP when he\'s stuck!' }

/** The lesson's line for each step (the lit pad says the rest). */
export const LESSON_TEXT: Readonly<Record<LessonStep, string>> = {
  bap: 'Bap him!',
  duck: 'Paw pulled BACK? Duck!',
  reply: "He's stuck! Bap!",
  done: 'Now for real!',
}

type CallKind = 'gold' | 'big' | 'cyan' | 'steel' | 'red' | 'white'
/** Cash's cues that open a new beat to watch (his shoulder pulse, the guard's shield, the warning). */
type CashCue = 'pulse' | 'guard' | 'tell'

/** Callout text and look per event (null: no callout). `lead`: the one cue it announces, which never clears it. */
function callFor(e: GameEvent, gap: boolean): { text: string; kind: CallKind; ms: number; lead?: CashCue } | null {
  switch (e.type) {
    case 'playBap':
      return e.first ? { text: 'Bap!', kind: 'gold', ms: 700 } : null
    case 'quickSlap':
      return { text: 'Quick slap!', kind: 'gold', ms: 900 }
    case 'clack':
      return { text: 'Blocked!', kind: 'steel', ms: 800 }
    case 'whiff':
      // V3: what happened, in plain words (no "Wobbly"). In the warning and between the double's swipes the cue that
      // matters is still DUCK, so the miss says nothing there (the paw's short swing shows it).
      return e.at === 'warning' || e.at === 'gap' ? null : { text: 'Missed!', kind: 'white', ms: 650 }
    case 'earlyDuck':
      // a duck on the double's shoulder pump is forgiven (R3C2-02): not a mistake, so no "Too early" (C3-05); between
      // the swipes "One more!" already says it
      if (e.pulse) return gap ? null : { text: 'Wait for it!', kind: 'cyan', ms: 800, lead: 'pulse' }
      return { text: 'Too early!', kind: 'white', ms: 700 }
    case 'wobble':
      // a duck while still down (not emitted since 8ff159c: DUCK always responds): the pad's press says it
      return null
    case 'dodge':
      return e.reply === false ? { text: 'One more!', kind: 'cyan', ms: 700, lead: 'tell' } : { text: 'PERFECT DODGE!', kind: 'cyan', ms: 900 }
    case 'struck':
      return { text: 'Ouch!', kind: 'red', ms: 800 }
    case 'doubleSlap':
      return { text: 'Double slap!', kind: 'big', ms: 1000 }
    case 'bigSlap':
      return { text: 'POW!', kind: 'big', ms: 1200 }
    case 'replyMiss':
      return { text: e.by === 'time' ? 'Too slow!' : 'Stay up!', kind: 'white', ms: 800 }
    case 'timeUp':
      return { text: 'Time up!', kind: 'white', ms: 1300 }
    default:
      return null
  }
}

interface PadEls {
  el: HTMLButtonElement
  body: HTMLDivElement
  face: HTMLDivElement
  glow: HTMLDivElement
  icon: HTMLDivElement
  /** The brightness pop over the face (its opacity animates). */
  flash: HTMLDivElement
  /** The corner mark: DUCK's check on a perfect duck, BAP's star on a landed slap. */
  mark: HTMLDivElement
  /** The pointer that pressed this pad and is still down (null: none, or the press came from a key or the arena). */
  holder: number | null
  /** performance.now() of the last press: the pressed look stays at least PRESS_HOLD_MS from it. */
  downAt: number
  /** The pending release of the pressed look. */
  upTimer: ReturnType<typeof setTimeout> | null
}

/**
 * The pressed look holds at least this long after each press (V3, 02-Duck "Flash the pad on every press"): a tap
 * that lifts before the next paint still shows its press. A held finger keeps it until the lift.
 */
export const PRESS_HOLD_MS = 140
/** How long a pad's corner mark stays up after the press it rewards. */
export const MARK_MS = 900

/** The lost-point hints whose answer is the DUCK pad (it pops once, R1-06). */
const DUCK_HINTS: ReadonlySet<HintId> = new Set<HintId>(['duck-back', 'twice', 'too-early'])

/**
 * The reason without words (R1-06, cycle 2's C2R1-02): one picture per hint, so a too-early hit never shows the same
 * picture as a missed duck. duck-back: Cash's paw pulled back; twice: two swoosh arcs; too-early: Mango dizzy with
 * an hourglass; wait: two shoulder bumps, then the swoosh. not-now and shield keep their words only.
 */
export const HINT_PICS: Readonly<Partial<Record<HintId, (id: string) => string>>> = {
  'duck-back': cashWarnSvg,
  twice: cashTwiceSvg,
  'too-early': mangoDizzySvg,
  wait: pulseWaitSvg,
}

export function createV2(ctx: V2Ctx): V2Part {
  const { id, handlers, play, announce } = ctx

  // ------------------------------------------------------------------ bottom box: pads, hint line, callouts
  const box = div('cbh-v2b')

  /** The pointer whose pointerdown on a pad is being handled now (the driver answers it with pad() at once). */
  let pressing: { kind: HudPad; pointer: number } | null = null
  /**
   * A pad (V3, after 02-Duck): the button is the whole visible plate, a plain rectangle, so its bevel presses too; the
   * slanted sheen across the face is decoration only. Every child is decorative and never hit-tested (the glow and
   * the corner mark reach past the plate, and a touch there is the street's). Icon over label, both centred well
   * inside the bevel.
   */
  function makePad(kind: HudPad, label: string, key: string): PadEls {
    const el = document.createElement('button')
    el.type = 'button'
    el.tabIndex = -1
    el.className = `cbh-pad cbh-pad--${kind}`
    el.dataset.hudUi = ''
    el.dataset.down = '0'
    el.setAttribute('aria-label', kind === 'duck' ? 'Duck (A key)' : 'Bap (Space)')
    const body = div('cbh-pad__body')
    const glow = div('cbh-pad__glow')
    const edge = div('cbh-pad__edge')
    const face = div('cbh-pad__face')
    const sheen = div('cbh-pad__sheen')
    const flash = div('cbh-pad__flash')
    const icon = div('cbh-pad__icon')
    icon.append(svg('0 0 140 100', 'cbh-pad__svg', kind === 'duck' ? duckSvg(`${id}dk`) : bapSvg(`${id}pb`)))
    const t = txt('cbh-pad__t', label)
    const k = div('cbh-pad__key', key)
    const mark = div(`cbh-pad__mark cbh-pad__mark--${kind}`)
    mark.append(svg('0 0 100 100', 'cbh-pad__marksvg', kind === 'duck' ? DUCK_MARK_SVG : BAP_MARK_SVG))
    mark.setAttribute('aria-hidden', 'true')
    body.append(glow, edge, face, sheen, flash, icon, t, k, mark)
    el.append(body)
    // A press is the pointerdown (the driver decides, src/sim/pads.ts). preventDefault keeps the compatibility mouse
    // events (and the focus they would give the button) away; the click that follows a tap is never a press.
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      try {
        el.setPointerCapture(e.pointerId)
      } catch {
        // a pointer that is already gone
      }
      pressing = { kind, pointer: e.pointerId }
      try {
        handlers.onPad?.(kind, e)
      } finally {
        pressing = null
      }
    })
    el.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
    })
    el.addEventListener('contextmenu', (e) => e.preventDefault())
    box.append(el)
    return { el, body, face, glow, icon, flash, mark, holder: null, downAt: -Infinity, upTimer: null }
  }
  const pads: Record<HudPad, PadEls> = {
    duck: makePad('duck', 'Duck', 'A'),
    bap: makePad('bap', 'Bap', 'Space'),
  }
  /** The pressed look ends PRESS_HOLD_MS after the press, or at the lift if the finger stays down longer. */
  function release(p: PadEls): void {
    p.holder = null
    if (p.upTimer !== null) clearTimeout(p.upTimer)
    const left = p.downAt + PRESS_HOLD_MS - performance.now()
    if (!(left > 0)) {
      p.upTimer = null
      p.el.dataset.down = '0'
      return
    }
    p.upTimer = setTimeout(() => {
      p.upTimer = null
      if (p.holder === null) p.el.dataset.down = '0'
    }, left)
  }
  // a lift anywhere (the pad captured its pointer, but a cancel or a lost capture can land elsewhere)
  const lift = (e: PointerEvent): void => {
    for (const p of Object.values(pads)) if (p.holder === e.pointerId) release(p)
  }
  for (const type of ['pointerup', 'pointercancel'] as const) window.addEventListener(type, lift, { capture: true, passive: true })
  for (const p of Object.values(pads)) p.el.addEventListener('lostpointercapture', lift)
  // blur or a hidden page: every pad lets go (the driver frees the zones too)
  const letGo = (): void => {
    for (const p of Object.values(pads)) if (p.holder !== null) release(p)
  }
  window.addEventListener('blur', letGo)
  document.addEventListener('visibilitychange', letGo)

  // The lesson's ghost paw (hits the BAP pad once when Cash is stuck) and ghost thumb (demonstrates the tap on the
  // lit pad after ~4 s without a press).
  const ghostPaw = div('cbh-ghost cbh-ghost--paw')
  ghostPaw.append(svg('0 0 100 100', 'cbh-ghost__svg', pawSvg(`${id}pg`)))
  const ghostThumb = div('cbh-ghost cbh-ghost--thumb')
  const thumbIn = div('cbh-ghost__in')
  thumbIn.append(svg('0 0 100 140', 'cbh-ghost__svg', THUMB_SVG))
  ghostThumb.append(thumbIn)

  // The hint line: one short line above the pads (a lost point's hint, or the lesson's instruction).
  const hint = div('cbh-v2hint')
  const hintPlate = div('cbh-v2hint__plate')
  const hintTxt = txt('cbh-v2hint__t', '')
  hint.append(hintPlate, hintTxt)
  hint.setAttribute('aria-hidden', 'true')
  const hintWords = document.createTextNode('')
  ;(hintTxt.firstElementChild as HTMLElement).append(hintWords)
  // The reason's picture (C2R1-02): a card of its own on Mango's side, above the hint line and left of the callout,
  // at least 56 CSS px tall at 360 px wide, one drawing per hint id.
  const picCard = div('cbh-v2pic')
  picCard.setAttribute('aria-hidden', 'true')
  const pics = new Map<HintId, SVGSVGElement>()
  for (const [k, draw] of Object.entries(HINT_PICS) as [HintId, (i: string) => string][]) {
    const el = svg('0 0 160 140', `cbh-v2pic__svg cbh-v2pic__svg--${k}`, draw(`${id}hp${pics.size}`))
    el.style.display = 'none'
    pics.set(k, el)
    picCard.append(el)
  }
  let picId: HintId | null = null

  // The callout lane: one message at a time. It starts with a stand-in line (never shown: the lane is transparent
  // until a callout plays) so the title's prewarm paints the gold callout text, now that the reel shows none (C3-01).
  const call = div('cbh-v2call')
  const callIn = div('cbh-v2call__in')
  const callTxt = txt('cbh-v2call__t', 'Quick slap!')
  callIn.append(callTxt)
  call.append(callIn)
  call.dataset.kind = 'gold'
  call.setAttribute('aria-hidden', 'true')
  box.append(hint, picCard, call, ghostPaw, ghostThumb)

  // ------------------------------------------------------------------ in-fight pause (top, under the clock)
  const pauseBtn = button('cbh-v2pause', 'Pause', () => handlers.onPause?.())
  const pauseDisc = div('cbh-v2pause__disc')
  pauseDisc.append(svg('0 0 24 24', 'cbh-v2pause__icon', V2_ICONS.pause))
  pauseBtn.append(pauseDisc)

  // ------------------------------------------------------------------ top bar portraits (V3, 02-Duck)
  const faces = (['mango', 'cash'] as const).map((who) => {
    const f = div(`cbh-v3face cbh-v3face--${who}`)
    f.append(svg('0 0 100 100', 'cbh-v3face__svg', who === 'mango' ? mangoFaceSvg(`${id}fm`) : cashFaceSvg(`${id}fc`)))
    f.setAttribute('aria-hidden', 'true')
    return f
  })

  // ------------------------------------------------------------------ crown (top bar, by Mango's name)
  const crown = div('cbh-crown')
  crown.append(svg('0 0 100 70', 'cbh-crown__svg', CROWN_SVG))
  crown.setAttribute('aria-hidden', 'true')

  // ------------------------------------------------------------------ Help card
  const help = div('cbh-help')
  help.setAttribute('role', 'dialog')
  help.setAttribute('aria-label', 'How to play')
  const helpDim = button('cbh-help__dim', 'Close help', () => handlers.onHelp?.(false))
  helpDim.tabIndex = -1
  const card = div('cbh-help__card')
  const heading = txt('cbh-help__h', 'How to beef')
  const row = (cls: string, ...kids: HTMLElement[]): HTMLDivElement => {
    const r = div(`cbh-help__row ${cls}`)
    r.append(...kids)
    return r
  }
  const chip = (cls: string, inner: SVGSVGElement, label: string): HTMLDivElement => {
    const c = div(`cbh-chip ${cls}`)
    const i = div('cbh-chip__icon')
    i.append(inner)
    c.append(i, txt('cbh-chip__t', label))
    return c
  }
  const arrowEl = (): HTMLDivElement => div('cbh-help__arrow', '\u2192')
  const pic = (inner: SVGSVGElement, cls: string): HTMLDivElement => {
    const p = div(`cbh-help__pic ${cls}`)
    p.append(inner)
    return p
  }
  const verbs = row(
    'cbh-help__row--verbs',
    chip('cbh-chip--duck', svg('0 0 140 100', 'cbh-chip__svg', duckSvg(`${id}hd`)), 'Duck'),
    chip('cbh-chip--bap', svg('0 0 100 100', 'cbh-chip__svg', pawSvg(`${id}hp`)), 'Bap'),
  )
  const warnRow = row(
    'cbh-help__row--warn',
    pic(svg('0 0 160 140', 'cbh-help__svg', cashWarnSvg(`${id}hw`)), 'cbh-help__pic--warn'),
    arrowEl(),
    chip('cbh-chip--duck cbh-chip--small', svg('0 0 140 100', 'cbh-chip__svg', duckSvg(`${id}hd2`)), 'Paw back: duck'),
  )
  const stuckRow = row(
    'cbh-help__row--stuck',
    pic(svg('0 0 160 140', 'cbh-help__svg', cashStuckSvg(`${id}hs`)), 'cbh-help__pic--stuck'),
    arrowEl(),
    chip('cbh-chip--bap cbh-chip--small', svg('0 0 100 100', 'cbh-chip__svg', pawSvg(`${id}hp2`)), 'Stuck: bap'),
  )
  const keysRow = div('cbh-help__keys')
  keysRow.append(txt('cbh-help__k', 'A / \u2190  Duck'), txt('cbh-help__k', 'Space  Bap'), txt('cbh-help__k', 'P  Pause \u00b7 M  Mute'))
  const practice = button('cbh-help__practice', 'Practice', () => handlers.onPractice?.())
  const practiceBody = div('cbh-btn__body cbh-yplate')
  practiceBody.append(div('cbh-yplate__edge'), div('cbh-yplate__face'), txt('cbh-yplate__t cbh-help__bt', 'Practice'))
  practice.append(practiceBody)
  const close = button('cbh-help__close', 'Got it', () => handlers.onHelp?.(false))
  const closeBody = div('cbh-btn__body')
  const closePlate = div('cbh-dplate cbh-help__closeplate')
  closePlate.append(div('cbh-dplate__edge'), div('cbh-dplate__face'), txt('cbh-dplate__t', 'Got it'))
  closeBody.append(closePlate)
  close.append(closeBody)
  const btns = div('cbh-help__btns')
  btns.append(practice, close)
  card.append(heading, verbs, warnRow, stuckRow, keysRow, btns)
  help.append(helpDim, card)

  // ------------------------------------------------------------------ result card (top) and its extra buttons
  const res = div('cbh-v2res')
  const resCard = div('cbh-v2res__card')
  const portraitBox = div('cbh-v2res__portrait')
  const mangoCanvas = document.createElement('canvas')
  mangoCanvas.className = 'cbh-v2res__canvas'
  mangoCanvas.width = 220
  mangoCanvas.height = 220
  mangoCanvas.setAttribute('aria-hidden', 'true')
  const portraitFallback = div('cbh-v2res__fallback')
  portraitFallback.append(svg('0 0 100 100', 'cbh-v2res__fbsvg', pawSvg(`${id}rf`)))
  const nameTag = txt('cbh-v2res__name', 'Mango')
  const resCrown = div('cbh-v2res__crown')
  resCrown.append(svg('0 0 100 70', 'cbh-crown__svg', CROWN_SVG))
  portraitBox.append(portraitFallback, mangoCanvas, nameTag, resCrown)
  const verdict = txt('cbh-v2res__verdict', 'You win!')
  const why = div('cbh-v2res__why')
  const warnCanvas = document.createElement('canvas')
  warnCanvas.className = 'cbh-v2res__warn'
  warnCanvas.width = 220
  warnCanvas.height = 220
  warnCanvas.setAttribute('aria-hidden', 'true')
  const warnBox = div('cbh-v2res__warnbox')
  const warnFallback = div('cbh-v2res__warnfb')
  warnFallback.append(svg('0 0 160 140', 'cbh-help__svg', cashWarnSvg(`${id}rw`)))
  warnBox.append(warnFallback, warnCanvas)
  const whyDuck = div('cbh-v2res__whyduck')
  whyDuck.append(svg('0 0 140 100', 'cbh-chip__svg', duckSvg(`${id}rd`)))
  why.append(warnBox, div('cbh-help__arrow cbh-v2res__arrow', '\u2192'), whyDuck, txt('cbh-v2res__whyt', 'Paw back: duck!'))
  const challenge = button('cbh-v2res__challenge', 'Can you dodge twice?', () => handlers.onChallenge?.())
  const challengeBody = div('cbh-btn__body')
  const challengePlate = div('cbh-dplate cbh-v2res__chplate')
  const chCrown = div('cbh-v2res__chcrown')
  chCrown.append(svg('0 0 100 70', 'cbh-crown__svg', CROWN_SVG))
  challengePlate.append(div('cbh-dplate__edge'), div('cbh-dplate__face'), chCrown, txt('cbh-dplate__t', 'Dodge twice?'))
  challengeBody.append(challengePlate)
  challenge.append(challengeBody)
  const chResult = txt('cbh-v2res__chres', '')
  resCard.append(portraitBox, verdict, why, challenge, chResult)
  res.append(resCard)
  res.setAttribute('aria-hidden', 'true')

  const exit = button('cbh-v2exit', 'Exit to title', () => handlers.onExit?.())
  const exitBody = div('cbh-btn__body')
  const exitPlate = div('cbh-dplate cbh-v2exit__plate')
  const exitIcon = svg('0 0 24 24', 'cbh-v2exit__icon', V2_ICONS.exit)
  exitPlate.append(div('cbh-dplate__edge'), div('cbh-dplate__face'), exitIcon, txt('cbh-dplate__t', 'Exit'))
  exitBody.append(exitPlate)
  exit.append(exitBody)
  const exitSlop = div('cbh-slop cbh-v2exit__slop')
  exit.append(exitSlop)

  // ------------------------------------------------------------------ the result banner (V3, after 03-Hood)
  // One banner low over the grille: who won ("MANGO WINS", "CASH WINS", "DRAW"), the round's gag title on a red
  // stripe under it (HOOD STOLEN, BEEF SETTLED, CHEWED OUT, CAR ALARM), at most one short coaching line. The REMATCH
  // plate and a small Replay link (hud.ts's own buttons, moved here by v2.css) sit under it; the cats above stay clear.
  const ban = div('cbh-v3ban')
  ban.setAttribute('aria-hidden', 'true')
  const banTitle = div('cbh-v3ban__title')
  const banWho = document.createElement('span')
  banWho.className = 'cbh-v3ban__who'
  const banWins = document.createElement('span')
  banWins.className = 'cbh-v3ban__wins'
  banTitle.append(banWho, banWins)
  const laurelL = div('cbh-v3ban__laurel cbh-v3ban__laurel--l')
  laurelL.append(svg('0 0 60 120', 'cbh-v3ban__lsvg', LAUREL_SVG))
  const laurelR = div('cbh-v3ban__laurel cbh-v3ban__laurel--r')
  laurelR.append(svg('0 0 60 120', 'cbh-v3ban__lsvg', LAUREL_SVG))
  const banStripe = div('cbh-v3ban__stripe')
  const banSub = txt('cbh-v3ban__sub', '')
  banStripe.append(banSub)
  const banCoach = txt('cbh-v3ban__coach', '')
  ban.append(laurelL, laurelR, banTitle, banStripe, banCoach)

  const vignette = div('cbh-v2vig')
  const layer = div('cbh-v2')
  layer.append(vignette, box, res, exit, ban)

  // ------------------------------------------------------------------ state
  const ds = layer.dataset
  ds.pads = '0'
  ds.lit = ''
  ds.nudge = ''
  ds.demo = '0'
  ds.reply = '0'
  ds.pause = '0'
  ds.help = '0'
  ds.keys = '0'
  ds.res = ''
  ds.ch = ''
  ds.crown = '0'
  ds.portrait = '0'
  ds.warn = '0'
  ds.hint = '0'
  ds.calling = '0'
  ds.pic = ''
  help.dataset.open = '0'
  let lessonStep: LessonStep | null = null
  /** The hint line's text and until when it shows (HUD clock; Infinity: until replaced). */
  let hintUntil = -Infinity
  let hintText = ''
  /** Which lost-point hint the line shows (null: another line or none): the shield's advice goes when he drops it. */
  let hintId: HintId | null = null
  let lessonLine = ''

  /** Layout width (art units, at 46u) of each hint line seen so far. */
  const hintWidth = new Map<string, number>()
  /** Shrink a hint line that would not fit the frame (901u: its plate's padding included) at 46u. */
  function fitHint(s: HTMLElement, text: string): void {
    let w = hintWidth.get(text)
    if (w === undefined) {
      hintTxt.style.fontSize = ''
      const unit = hint.offsetWidth / 941
      if (!(unit > 0) || !text) return
      w = (s.offsetWidth * 1.04 + 0.14 * 46 * unit) / unit
      hintWidth.set(text, w)
    }
    hintTxt.style.fontSize = w > 901 ? `calc(var(--u) * ${Math.floor((46 * 901) / w)})` : ''
  }

  /**
   * The hint line. `fresh`: a new line (a lost point's hint, a lesson step, the challenge's line) that replaces the
   * callout on screen, so the two never show together (V3: one message at a time). In the replay the line stays
   * hidden and the callout keeps its place.
   */
  function setHint(text: string, until: number, id: HintId | null = null, fresh = false): void {
    if (fresh && text && !replaying) dropCall()
    hintUntil = until
    hintId = text ? id : null
    if (text !== hintText) {
      hintText = text
      // an emptied line keeps its words while it fades out (data-hint 0); the next line replaces them
      if (!text) return
      const s = hintTxt.firstElementChild as HTMLElement
      hintWords.data = text
      fitHint(s, text)
      if (!ctx.rm()) play(hint, [{ opacity: 0, transform: 'translateY(18%)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: 'cubic-bezier(.2,.8,.3,1)' })
    }
    showPic(text && id !== null && pics.has(id) ? id : null)
  }

  /** The reason's picture card follows the hint line: one drawing at a time, popped in. */
  function showPic(next: HintId | null): void {
    if (next === picId) return
    if (picId) pics.get(picId)!.style.display = 'none'
    picId = next
    ds.pic = next ?? ''
    if (!next) return
    pics.get(next)!.style.display = ''
    if (!ctx.rm()) play(picCard, [{ transform: 'scale(.4) rotate(-8deg)', opacity: 0 }, { transform: 'scale(1.12) rotate(2deg)', opacity: 1, offset: 0.6 }, { transform: 'none', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.2,.8,.3,1)' })
  }

  /** Layout width (art units, at the kind's base size) of each callout text seen so far: one measure per text. */
  const callWidth = new Map<string, number>()
  /** Shrink a callout that would not fit the frame (881u of 941u) at its kind's size; most fit as they are. */
  function fitCall(s: HTMLElement, text: string, kind: CallKind): void {
    const base = kind === 'big' ? 104 : 80
    const key = `${kind}|${text}`
    let w = callWidth.get(key)
    if (w === undefined) {
      callTxt.style.fontSize = ''
      const unit = call.offsetWidth / 941
      if (!(unit > 0)) return // not laid out (hidden): measure next time
      // the span leans (skewX -8 deg: about 0.14 em more) and runs 8 % wide (scaleX 1.08), neither in offsetWidth
      w = (s.offsetWidth * 1.08 + (0.14 + 2 * 0.78) * base * unit) / unit
      callWidth.set(key, w)
    }
    callTxt.style.fontSize = w > 881 ? `calc(var(--u) * ${Math.floor((base * 881) / w)})` : ''
  }

  /** The callout on screen: when it started (HUD clock), for how long, and the cue it announces (it stays for that). */
  let callT = -Infinity
  let callMs = 1
  let callLead: CashCue | null = null
  /** The instant replay is on (the last view): its hint line is hidden, so a hint never replaces its callouts. */
  let replaying = false
  /** The player still learns (the last view's HudV2.coach): Cash's cues get their plain word in the lane. */
  let coaching = false
  /** The reply opened at (HUD clock; NaN: no reply), and whether its BAP! cue has shown. */
  let replyT = Number.NaN
  let replyMs = 0
  let replyCued = false

  /** The callout goes at once (a fresh hint replaces it). */
  function dropCall(): void {
    if (!Number.isFinite(callT)) return
    ctx.stop(callIn)
    callIn.style.opacity = '0'
    callT = -Infinity
    callLead = null
  }
  /** A lost point's hint (and its picture) goes: a callout or Cash's next cue replaces it; a lesson line stays. */
  function dropHint(): void {
    if (hintId !== null) setHint(lessonStep ? lessonLine : '', Infinity)
  }
  /** Between the double's two swipes (after the first duck, before the second warning). */
  let gap = false

  /**
   * Cash opens a new beat (a shoulder pulse, the guard's shield, the warning): the last callout reports something
   * already over and must not sit on the beat where the player has to watch him (C3-01: a fading "Quick slap!" stayed
   * up through the double's first pulse). It fades in 90 ms from where it is, worked out on the HUD clock from its
   * keyframes. A callout that announces this very cue ("One more!" before the second swipe, "Wait for it!" through
   * the second pulse) stays.
   */
  function yieldCall(t: number, cue: CashCue): void {
    if (callLead === cue || !Number.isFinite(callT)) return
    const k = (t - callT) / callMs
    callT = -Infinity
    callLead = null
    if (!(k >= 0 && k < 1)) return
    const down = ctx.rm() ? 0.7 : 0.78
    const o = k < down ? 1 : 1 - (k - down) / (1 - down)
    if (!(o > 0.02)) {
      ctx.stop(callIn)
      callIn.style.opacity = '0'
      return
    }
    play(callIn, [{ opacity: o }, { opacity: 0 }], { duration: 90, easing: 'ease-out', fill: 'forwards' })
  }

  function callout(text: string, kind: CallKind, ms: number, lead: CashCue | null = null): void {
    // one message at a time: a lost point's hint gives way (a lesson line or the challenge's line waits under it),
    // from this very paint (update() keeps it so while the callout runs)
    if (!replaying) dropHint()
    ds.calling = '1'
    ds.hint = '0'
    const s = callTxt.firstElementChild as HTMLElement
    s.textContent = text
    call.dataset.kind = kind
    fitCall(s, text, kind)
    callT = ctx.now()
    callMs = ms
    callLead = lead
    const rm = ctx.rm()
    play(
      callIn,
      rm
        ? [{ opacity: 1 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }]
        : [
            { opacity: 1, transform: `scale(${kind === 'big' ? 1.35 : 1.22})`, easing: 'cubic-bezier(.2,.8,.3,1)' },
            { opacity: 1, transform: 'scale(.97)', offset: 0.16 },
            { opacity: 1, transform: 'scale(1)', offset: 0.26 },
            { opacity: 1, transform: 'scale(1)', offset: 0.78, easing: 'ease-in' },
            { opacity: 0, transform: 'scale(1.03)' },
          ],
      { duration: ms, fill: 'forwards' },
    )
  }

  function clearFight(): void {
    ctx.stop(callIn)
    callIn.style.opacity = '0'
    callT = -Infinity
    callLead = null
    gap = false
    setHint('', -Infinity)
    lessonLine = ''
  }

  function event(e: GameEvent, attract = false): void {
    const t = ctx.now()
    switch (e.type) {
      case 'roundStart':
        // a fight, a reel demo or the instant replay (app.ts sends the replay's own): nothing carries over, so the live
        // round's last "Ouch!" never comes back when the replay cuts in
        lessonStep = null
        clearFight()
        return
      case 'pulse':
        yieldCall(t, 'pulse')
        dropHint()
        break
      case 'shield':
        if (e.cause === 'guard') {
          yieldCall(t, 'guard')
          dropHint()
          // guard forward means wait (V3): the plain cue while the player learns
          if (coaching && !lessonStep && !attract && callLead !== 'guard') callout(CUE_TEXT.wait, 'steel', Number.isFinite(e.ms) && e.ms > 0 ? e.ms : B2CUE.guardMs, 'guard')
        }
        break
      case 'exchangeOver':
        gap = false
        replyT = Number.NaN
        break
      case 'reply':
        // the missed paw hangs: a beat after "Perfect dodge!", a learner gets its word (update(): BAP!)
        replyT = e.held ? Number.NaN : t
        replyMs = Number.isFinite(e.ms) && e.ms > REPLY_CUE_MS ? e.ms : REPLY_CUE_MS + B2CUE.replyMs
        replyCued = false
        break
      case 'doubleSlap':
      case 'bigSlap':
      case 'replyMiss':
        replyT = Number.NaN
        break
      case 'lessonStep':
        lessonStep = e.step
        lessonLine = LESSON_TEXT[e.step]
        setHint(lessonLine, e.step === 'done' ? t + 1300 : Infinity, null, true)
        announce(lessonLine)
        if (e.step === 'reply') ghostHit()
        if (e.step === 'done') lessonStep = null
        return
      case 'hint': {
        const text = HINT_TEXT[e.id]
        setHint(text, t + 2600, e.id, true)
        announce(text)
        if (DUCK_HINTS.has(e.id)) flashDuck()
        return
      }
      case 'shieldDown':
      case 'tellStart':
        // "Paw up front: wait, then duck" is stale once the shield drops or the paw pulls back: the line fades
        // (the lost-point hints keep their time)
        if (hintId === 'shield') setHint(lessonStep ? lessonLine : '', Infinity)
        if (e.type === 'tellStart') {
          gap = false
          yieldCall(t, 'tell')
          // V3: a new warning drops every stale hint ("Wait for the paw" from the last swat included) and, while the
          // player learns, says its one word: paw drawn back means DUCK ("One more!" already says it on swipe 2)
          dropHint()
          if (coaching && !lessonStep && !attract && callLead !== 'tell') callout(CUE_TEXT.duck, 'cyan', e.windowMs !== undefined && e.windowMs > 0 ? e.windowMs : B2CUE.tellMs, 'tell')
        }
        break
      case 'playBap':
        // the lesson's free bap landed (the title tap is one): its "Bap him!" line has done its job and would read as
        // "bap again" for the rest of the beat; the callout answers it
        if (e.first && lessonStep === 'bap') {
          lessonLine = ''
          setHint('', -Infinity)
        }
        break
      case 'struck':
        gap = false
        play(vignette, [{ opacity: 0 }, { opacity: 1, offset: 0.14 }, { opacity: 0 }], { duration: 460, easing: 'ease-out' })
        break
      case 'roundEnd':
        // the finishing slap keeps its callout; the hint line and the lesson's line go
        setHint('', -Infinity)
        lessonLine = ''
        return
    }
    // the pads' marks: a check on DUCK for every perfect duck, the star on BAP for every slap that lands
    if (!attract) {
      if (e.type === 'dodge') mark('duck')
      else if (e.type === 'quickSlap' || e.type === 'doubleSlap' || e.type === 'bigSlap' || (e.type === 'playBap' && e.first)) mark('bap')
    }
    const c = callFor(e, gap)
    if (e.type === 'dodge' && e.reply === false) gap = true
    // the title reel plays its fight under the title text: no callouts there, nor announcements of them (C3-01)
    if (c && !attract) {
      callout(c.text, c.kind, c.ms, c.lead ?? null)
      announce(c.text)
    }
  }

  /** The ghost paw drops onto the BAP pad once (Cash is stuck: this is the button). */
  function ghostHit(): void {
    if (ctx.rm()) {
      play(ghostPaw, [{ opacity: 0 }, { opacity: 1, offset: 0.3 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }], { duration: 1000 })
      return
    }
    play(
      ghostPaw,
      [
        { opacity: 0, transform: 'translate(0, -150%) scale(1.4) rotate(-12deg)', easing: 'cubic-bezier(.5,0,.8,.4)' },
        { opacity: 1, transform: 'translate(0, 0) scale(1) rotate(0deg)', offset: 0.32, easing: 'cubic-bezier(.2,.8,.3,1)' },
        { opacity: 1, transform: 'translate(0, -10%) scale(1.06)', offset: 0.5 },
        { opacity: 1, transform: 'translate(0, 0) scale(1)', offset: 0.66 },
        { opacity: 0, transform: 'translate(0, 0) scale(.9)' },
      ],
      { duration: 1100 },
    )
    play(pads.bap.body, [{ transform: 'none' }, { transform: 'scale(1.06, .86)', offset: 0.33 }, { transform: 'scale(.98, 1.03)', offset: 0.5 }, { transform: 'none' }], { duration: 1100 })
  }

  /** A missed duck (R1-06): the DUCK pad's pancake pops once, so the answer is under the thumb, not only in words. */
  function flashDuck(): void {
    const ic = pads.duck.icon
    if (ctx.rm()) {
      play(ic, [{ opacity: 0.3 }, { opacity: 1 }], { duration: 480, easing: 'ease-out' })
      return
    }
    play(ic, [{ transform: 'none', filter: 'none' }, { transform: 'scale(1.45) rotate(-8deg)', filter: 'brightness(1.9)', offset: 0.25 }, { transform: 'scale(1.3) rotate(-4deg)', filter: 'brightness(1.6)', offset: 0.55 }, { transform: 'none', filter: 'none' }], { duration: 900, easing: 'ease-out' })
    play(pads.duck.glow, [{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 0.8, offset: 0.6 }, { opacity: 0 }], { duration: 900, easing: 'ease-out' })
  }

  /**
   * An accepted press (pointer, arena tap or key; every one of a mash): the pressed look is on from the next paint
   * (data-down: a lit face, a brighter bevel) and holds at least PRESS_HOLD_MS, or while the finger stays down; the
   * pad squashes and pops back (its first keyframe is the squash) and its face flashes bright. Reduced motion keeps
   * the pressed look and the flash, without the squash.
   */
  function pad(kind: HudPad): void {
    const p = pads[kind]
    p.downAt = performance.now()
    p.el.dataset.down = '1'
    if (p.upTimer !== null) clearTimeout(p.upTimer)
    p.upTimer = null
    if (pressing && pressing.kind === kind) p.holder = pressing.pointer
    else release(p)
    if (ctx.rm()) {
      play(p.face, [{ opacity: 0.55 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' })
      play(p.flash, [{ opacity: 0.6 }, { opacity: 0 }], { duration: 200, easing: 'ease-out' })
      return
    }
    play(p.body, [{ transform: 'scale(1.05, .86)' }, { transform: 'scale(.96, 1.05)', offset: 0.4 }, { transform: 'scale(1.01)', offset: 0.7 }, { transform: 'none' }], { duration: 230, easing: 'ease-out' })
    play(p.flash, [{ opacity: 0.75 }, { opacity: 0 }], { duration: 220, easing: 'ease-out' })
    play(p.glow, [{ opacity: 1 }, { opacity: 0 }], { duration: 280, easing: 'ease-out' })
  }

  /** The pad's corner mark pops in: DUCK's check on a perfect duck, BAP's star on a landed slap (never otherwise). */
  function mark(kind: HudPad): void {
    const m = pads[kind].mark
    if (ctx.rm()) {
      play(m, [{ opacity: 1 }, { opacity: 1, offset: 0.75 }, { opacity: 0 }], { duration: MARK_MS })
      return
    }
    play(
      m,
      [
        { opacity: 0, transform: 'scale(.3) rotate(-30deg)', easing: 'cubic-bezier(.2,.8,.3,1)' },
        { opacity: 1, transform: 'scale(1.25) rotate(6deg)', offset: 0.16 },
        { opacity: 1, transform: 'scale(1) rotate(0deg)', offset: 0.28 },
        { opacity: 1, transform: 'scale(1)', offset: 0.78, easing: 'ease-in' },
        { opacity: 0, transform: 'scale(.9)' },
      ],
      { duration: MARK_MS },
    )
  }

  // ------------------------------------------------------------------ per-frame view
  let resOutcome = ''
  /** The banner's gag title on screen ('' until the result shows). */
  let banSubText = ''
  let lastDemo = false
  let fightCh = ''
  function update(v: HudView, t: number): void {
    const x = v.v2
    const on = v.controls === 'beginner' && !!x
    const set = (k: string, val: string): void => {
      if (ds[k] !== val) ds[k] = val
    }
    set('pads', on && x!.pads ? '1' : '0')
    set('keys', on && x!.keys ? '1' : '0')
    set('pause', '0')
    set('crown', on && x!.crown ? '1' : '0')
    const lit = on && x!.pads ? (x!.lit ?? (x!.reply ? 'bap' : '')) : ''
    set('lit', lit)
    set('nudge', on && x!.pads && !lit && x!.nudge ? x!.nudge : '')
    set('reply', on && x!.reply ? '1' : '0')
    const demo = on && x!.pads && !!x!.lit && x!.waitMs >= 4000
    set('demo', demo ? '1' : '0')
    if (demo !== lastDemo) {
      lastDemo = demo
      // DUCK sits bottom-left and BAP bottom-right, swapped when mirrored (left-handed)
      const side = (x!.lit === 'duck') !== !!v.mirrored ? 'left' : 'right'
      if (demo) announce(x!.lit === 'duck' ? `Tap DUCK, the ${side} pad` : `Tap BAP, the ${side} pad`)
    }
    replaying = !!v.replay
    coaching = on && !!x!.coach
    // the reply's cue (V3: a missed paw means BAP), once, a beat after the perfect dodge, while the player learns
    if (Number.isFinite(replyT) && !replyCued && on && x!.reply && t >= replyT + REPLY_CUE_MS) {
      replyCued = true
      if (coaching && !lessonStep && v.screen === 'fight' && !v.replay) callout(CUE_TEXT.bap, 'gold', Math.max(250, replyT + replyMs - t), null)
    }
    // the hint line: a lost point's hint for a moment, the lesson's line while its step lasts; never under a callout
    // (one message at a time: the newer one shows)
    if (hintText && t > hintUntil) setHint(lessonStep ? lessonLine : '', Infinity)
    const calling = Number.isFinite(callT) && t < callT + callMs
    // data-calling: the hint line and its picture cut out at once under a callout (no cross-fade: never two at once)
    set('calling', calling ? '1' : '0')
    set('hint', on && hintText && (v.screen === 'fight' || v.screen === 'title') && !v.replay && !calling ? '1' : '0')
    // Help card
    const helpOpen = on && x!.help
    if (help.dataset.open !== (helpOpen ? '1' : '0')) {
      help.dataset.open = helpOpen ? '1' : '0'
      set('help', helpOpen ? '1' : '0')
      if (helpOpen) {
        announce('How to play. Duck when Cash pulls his paw back. Bap when he is stuck. Practice, or got it.')
        if (!ctx.rm()) play(card, [{ opacity: 0, transform: 'scale(.92)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: 'cubic-bezier(.2,.8,.3,1)' })
      }
    }
    // result: one banner (V3, 03-Hood)
    const r = v.screen === 'result' && on ? v.result : null
    const ro = r ? r.outcome : ''
    if (ro !== resOutcome) {
      resOutcome = ro
      set('res', ro)
      if (r) {
        const s = verdict.firstElementChild as HTMLElement
        s.textContent = ro === 'win' ? 'You win!' : ro === 'loss' ? 'You lose' : 'Draw'
        banWho.textContent = ro === 'win' ? 'Mango' : ro === 'loss' ? 'Cash' : 'Draw'
        banWins.textContent = ro === 'tie' ? '' : ' wins'
        const coachLine = RESULT_COACH[ro] ?? ''
        ;(banCoach.firstElementChild as HTMLElement).textContent = coachLine
        set('coach', coachLine ? '1' : '0')
        banSubText = ''
        if (!ctx.rm()) {
          play(banTitle, [{ opacity: 0, transform: 'scale(1.7)' }, { opacity: 1, transform: 'scale(.94)', offset: 0.6 }, { opacity: 1, transform: 'none' }], { duration: 340, easing: 'cubic-bezier(.2,.8,.3,1)' })
          play(banStripe, [{ opacity: 0, transform: 'scaleX(0)' }, { opacity: 1, transform: 'scaleX(1.04)', offset: 0.7 }, { opacity: 1, transform: 'none' }], { duration: 300, delay: 140, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' })
        } else play(ban, [{ opacity: 0 }, { opacity: 1 }], { duration: 200 })
        announce(ro === 'win' ? 'Mango wins.' : ro === 'loss' ? 'Cash wins. Duck when his paw pulls back.' : 'Draw.')
      }
    }
    if (r) {
      // the gag title: HOOD STOLEN once the sleeper shows (it replaces BEEF SETTLED on the same stripe)
      const sub = RESULT_SUB[ro === 'win' && r.sleeper && r.sleeperRevealed ? 'stolen' : (ro as HudResultKey)]
      if (sub !== banSubText) {
        const first = banSubText === ''
        banSubText = sub
        ;(banSub.firstElementChild as HTMLElement).textContent = sub
        set('sub', sub === RESULT_SUB.stolen ? 'stolen' : ro)
        if (!first) {
          if (!ctx.rm()) play(banSub, [{ opacity: 0, transform: 'scale(1.8) rotate(-4deg)' }, { opacity: 1, transform: 'scale(.95)', offset: 0.6 }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.8,.3,1)' })
          announce(sub)
        }
      }
    }
    set('portrait', on && x!.portrait ? '1' : '0')
    set('warn', on && x!.warnPose ? '1' : '0')
    const ch = on && r ? (x!.challenge ?? '') : ''
    if (ds.ch !== ch) {
      ds.ch = ch
      const s = chResult.firstElementChild as HTMLElement
      s.textContent = ch === 'won' ? 'Crown earned!' : ch === 'lost' ? 'So close! Try again?' : ''
    }
    // the challenge in the fight: its line as it opens, the crown as the second swipe sails over
    const fch = on && v.screen === 'fight' && !v.replay ? (x!.challenge ?? '') : ''
    if (fch !== fightCh) {
      if (fch === 'live') {
        setHint('Dodge twice: duck BOTH swipes!', t + 3200, null, true)
        announce('Can you dodge twice? Two pulses: duck twice.')
      } else if (fch === 'won' && fightCh === 'live') {
        callout('Crown!', 'big', 1400)
        announce('Crown earned!')
        if (!ctx.rm()) play(crown, [{ transform: 'scale(0) rotate(-40deg)' }, { transform: 'scale(1.6) rotate(10deg)', offset: 0.55 }, { transform: 'scale(1) rotate(0deg)' }], { duration: 700, easing: 'cubic-bezier(.2,.8,.3,1)' })
      } else if (fch === 'lost' && fightCh === 'live') {
        setHint('So close! Two swipes: DUCK twice', t + 2600, null, true)
        announce('So close. Duck both swipes.')
      }
      fightCh = fch
    }
    set('btns', on && r && r.canRematch ? '1' : '0')
  }

  return {
    layers: [layer, help],
    crown,
    faces,
    pauseBtn,
    update,
    event,
    pad,
    portrait: (who) => (who === 'mango' ? mangoCanvas : warnCanvas),
  }
}
