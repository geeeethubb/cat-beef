// HUD lab: renders the HUD in the game frame with presets, and optionally the matching concept still behind it
// (lab only, never in the game) for side-by-side style matching.
//
//   lab/hud.html#growl                      preset from the hash (names below; spaces may be written as -)
//   lab/hud.html#preset=finisher&bd=1&fit=split&rm=1
//   window.__lab.set('growl', { backdrop: true })      returns a promise that resolves once the HUD has settled
//   window.__lab.info()                      visible HUD boxes in the 28-62 % faces band, font status
//   window.__lab.measure()                   visible boxes in art units (1u = frame width / 941)
import { createHud, defaultHudView } from '../src/hud/hud.ts'
import type { FlashKind, FlashOpts, Hud, HudOptions, HudOutcome, HudV2, HudView } from '../src/hud/types.ts'
import type { GameEvent } from '../src/sim/types.ts'

type Fit = 'split' | 'cover' | 'overlay'

interface Preset {
  /** Concept still shown by the backdrop toggle. */
  art: string
  /** Views applied in order (earlier ones set up state, e.g. fight before pause). The last stays live. */
  steps: Array<(v: HudView) => void>
  flash?: Array<[FlashKind, FlashOpts?]>
  /** V2 (beginner) round events fed to hud.event() after the steps: callouts, hint lines, the lesson's cues. */
  events?: GameEvent[]
  options?: HudOptions
  /** Wait before set() resolves (entrance animations). */
  settleMs?: number
}

const ART = {
  tell: '01-the-tell.png',
  title: '02-turf-war.png',
  growl: '03-hold-to-growl.png',
  dodge: '04-perfect-dodge.png',
  counter: '05-double-counter.png',
  settled: '06-beef-settled.png',
  stolen: '07-hood-stolen.png',
  rush: '10-gold-rush.png',
} as const

const fight = (v: HudView, timeLeftMs: number): void => {
  v.screen = 'fight'
  v.timeLeftMs = timeLeftMs
}
const result = (v: HudView, timeLeftMs: number, outcome: HudOutcome, sleeper = false): void => {
  v.screen = 'result'
  v.timeLeftMs = timeLeftMs
  v.prompt = 'none'
  v.result = { outcome, sleeper, canReplay: true, canRematch: true }
}

/** The V2 (beginner) duel's HUD state: pads on, nothing lit. */
const v2 = (v: HudView, x: Partial<HudV2> = {}): void => {
  v.controls = 'beginner'
  v.maxNerve = 6
  v.v2 = { pads: true, lit: null, nudge: null, lesson: null, waitMs: 0, reply: false, clockOut: false, help: false, keys: false, crown: false, challenge: null, portrait: false, warnPose: false, ...x }
}
const v2Nerve = { mango: 6, cash: 6 }

const PRESETS: Record<string, Preset> = {
  title: { art: ART.title, steps: [(v) => (v.screen = 'title')], settleMs: 900 },
  // V2 (beginner controls): the pads, the lesson's cues, the callouts and the result card
  'v2 fight': {
    art: ART.tell,
    steps: [(v) => (fight(v, 22000), v2(v))],
    events: [{ type: 'quickSlap', t: 0, ex: 0, nerve: { mango: 6, cash: 5 } }],
  },
  'v2 duck': {
    art: ART.tell,
    steps: [(v) => (fight(v, 25000), v2(v, { lit: 'duck', lesson: 'duck' }))],
    events: [{ type: 'lessonStep', t: 0, step: 'duck', pad: 'duck' }],
  },
  'v2 demo': {
    art: ART.tell,
    steps: [(v) => (fight(v, 25000), v2(v, { lit: 'duck', lesson: 'duck', waitMs: 4200 }))],
    events: [{ type: 'lessonStep', t: 0, step: 'duck', pad: 'duck' }],
  },
  'v2 reply': {
    art: ART.dodge,
    steps: [(v) => (fight(v, 21000), v2(v, { reply: true }))],
    events: [{ type: 'dodge', t: 0, dodgeMs: 310, swipe: 1, reply: true }],
  },
  'v2 struck': {
    art: ART.tell,
    steps: [(v) => (fight(v, 17000), (v.mango = 4), v2(v))],
    events: [
      { type: 'struck', t: 0, late: false, nerve: { mango: 4, cash: 5 }, swipe: 1 },
      { type: 'hint', t: 0, ex: 1, id: 'duck-back' },
    ],
  },
  'v2 big slap': {
    art: ART.counter,
    steps: [(v) => (fight(v, 14000), (v.cash = 1), v2(v))],
    events: [{ type: 'bigSlap', t: 0, ex: 3, nerve: { ...v2Nerve, cash: 1 } }],
  },
  'v2 help': {
    art: ART.title,
    steps: [(v) => (v.screen = 'paused', v2(v, { pads: false, help: true }))],
    settleMs: 600,
  },
  'v2 win': {
    art: ART.stolen,
    steps: [(v) => (result(v, 9000, 'win', true), v2(v, { pads: false, challenge: 'offer' }))],
    settleMs: 1200,
  },
  'v2 loss': {
    art: ART.settled,
    steps: [(v) => (result(v, 6000, 'loss'), (v.mango = 0), v2(v, { pads: false }))],
    settleMs: 1200,
  },
  growl: {
    art: ART.growl,
    steps: [
      (v) => {
        fight(v, 18000)
        v.prompt = 'growl'
        v.growlProgress = 0.6
      },
    ],
  },
  charged: {
    art: ART.growl,
    steps: [
      (v) => {
        fight(v, 17200)
        v.prompt = 'growl'
        v.growlProgress = 1
        v.charged = true
      },
    ],
    flash: [['charged']],
  },
  swipe: {
    art: ART.dodge,
    steps: [
      (v) => {
        fight(v, 14000)
        v.prompt = 'swipe'
        v.swipeHint = 1
        v.charged = true
      },
    ],
  },
  'perfect dodge': {
    art: ART.dodge,
    steps: [(v) => fight(v, 14000)],
    flash: [['perfectDodge', { hold: true }]],
  },
  'counter 1': {
    art: ART.counter,
    steps: [
      (v) => {
        fight(v, 10000)
        v.prompt = 'counter'
        v.counterTaps = 1
        v.cash = 3
      },
    ],
    flash: [['counter1']],
  },
  'counter 2': {
    art: ART.counter,
    steps: [
      (v) => {
        fight(v, 10000)
        v.prompt = 'counter'
        v.counterTaps = 2
        v.cash = 2.4
      },
    ],
    flash: [['counter2']],
  },
  finisher: {
    art: ART.rush,
    steps: [
      (v) => {
        fight(v, 8000)
        v.prompt = 'finisher'
        v.charged = true
        v.counterTaps = 2
        v.cash = 2
        v.finisher = { windowMs: 1200, zoneStartMs: 300, zoneEndMs: 650, openElapsedMs: 560, heldMs: 450 }
      },
    ],
  },
  'beef settled': {
    art: ART.settled,
    steps: [
      (v) => {
        fight(v, 6000)
        v.cash = 0
      },
      (v) => {
        result(v, 6000, 'win')
        v.cash = 0
        v.result = { outcome: 'win', sleeper: false, canReplay: false, canRematch: false }
      },
    ],
    settleMs: 900,
  },
  'beef settled + buttons': {
    art: ART.settled,
    steps: [
      (v) => {
        result(v, 6000, 'win')
        v.cash = 0
      },
    ],
    settleMs: 1000,
  },
  'hood stolen': {
    art: ART.stolen,
    steps: [
      (v) => {
        result(v, 6000, 'win', true)
        v.cash = 0
      },
    ],
    options: { sleeperDelayMs: 0 },
    settleMs: 900,
  },
  'chewed out': {
    art: ART.tell,
    steps: [
      (v) => {
        result(v, 0, 'loss')
        v.mango = 0
        v.cash = 2
      },
    ],
    settleMs: 900,
  },
  'car alarm': {
    art: ART.title,
    steps: [
      (v) => {
        result(v, 0, 'tie')
        v.mango = 2
        v.cash = 2
      },
    ],
    settleMs: 900,
  },
  paused: {
    art: ART.growl,
    steps: [
      (v) => {
        fight(v, 12000)
        v.prompt = 'growl'
        v.growlProgress = 0.3
        v.cash = 3
      },
      (v) => (v.screen = 'paused'),
    ],
  },
}

/** Accepts preset names with spaces, dashes or underscores, any case. */
function resolveName(name: string): string | null {
  const key = name.trim().toLowerCase().replace(/[-_]+/g, ' ')
  if (key in PRESETS) return key
  const alias: Record<string, string> = {
    'growl 0.6': 'growl',
    'swipe prompt': 'swipe',
    'perfect dodge flash': 'perfect dodge',
    dodge: 'perfect dodge',
    counter1: 'counter 1',
    counter2: 'counter 2',
    'finisher held 450': 'finisher',
    'finisher (held 450)': 'finisher',
    settled: 'beef settled',
    stolen: 'hood stolen',
    loss: 'chewed out',
    tie: 'car alarm',
    pause: 'paused',
  }
  return alias[key] ?? null
}

// ------------------------------------------------------------------ frame, backdrop, mock scene
const frame = document.getElementById('frame') as HTMLDivElement
const hudRoot = document.getElementById('hud') as HTMLDivElement
const canvas = document.getElementById('view') as HTMLCanvasElement
const backdrop = document.getElementById('lab-backdrop') as HTMLDivElement
const panel = document.getElementById('lab-panel') as HTMLElement

/** A warm dusk gradient standing in for the street (the real scene is not part of this lab). */
function paintScene(): void {
  const w = Math.max(1, canvas.clientWidth)
  const h = Math.max(1, canvas.clientHeight)
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  canvas.width = Math.round(w * dpr)
  canvas.height = Math.round(h * dpr)
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  const g = ctx.createLinearGradient(0, 0, 0, h)
  g.addColorStop(0, '#d8b39b')
  g.addColorStop(0.22, '#a5704f')
  g.addColorStop(0.5, '#5b3c2b')
  g.addColorStop(0.62, '#33241a')
  g.addColorStop(1, '#130e0b')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, w, h)
  const r = ctx.createRadialGradient(w * 0.5, h * 0.7, 0, w * 0.5, h * 0.7, w * 0.9)
  r.addColorStop(0, 'rgba(255, 170, 90, 0.16)')
  r.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = r
  ctx.fillRect(0, 0, w, h)
}

let bdArt = ''
let bdFit: Fit = 'split'
let bdOn = false
function renderBackdrop(): void {
  backdrop.hidden = !bdOn
  backdrop.classList.toggle('is-overlay', bdFit === 'overlay')
  if (!bdOn) return
  const src = `../art/${bdArt}`
  const key = `${src}|${bdFit}`
  if (backdrop.dataset.key === key) return
  backdrop.dataset.key = key
  backdrop.replaceChildren()
  if (bdFit === 'cover') {
    const img = new Image()
    img.className = 'bd-cover'
    img.src = src
    img.alt = ''
    backdrop.append(img)
  } else {
    // Split: the art at frame width, top half anchored to the top and bottom half to the bottom, so the
    // top bar and the thumb-zone prompts line up with the HUD (which is sized from the width) at any aspect.
    for (const half of ['top', 'bot'] as const) {
      const box = document.createElement('div')
      box.className = `bd-half bd-half--${half}`
      const img = new Image()
      img.src = src
      img.alt = ''
      box.append(img)
      backdrop.append(box)
    }
    const seam = document.createElement('div')
    seam.className = 'bd-seam'
    backdrop.append(seam)
  }
}

// ------------------------------------------------------------------ HUD instance and loop
const log: string[] = []
const handlers = {
  onRematch: (): void => void log.push('rematch'),
  onReplay: (): void => void log.push('replay'),
  onStart: (): void => void log.push('start'),
  onResume: (): void => void log.push('resume'),
  onToggleMute: (): void => {
    view.settings.muted = !view.settings.muted
    log.push('mute')
  },
  onToggleReducedMotion: (): void => {
    view.settings.reducedMotion = !view.settings.reducedMotion
    log.push('reducedMotion')
  },
  onToggleLeftHanded: (): void => {
    view.settings.leftHanded = !view.settings.leftHanded
    view.mirrored = view.settings.leftHanded
    log.push('leftHanded')
  },
}

let hud: Hud = createHud(hudRoot, handlers)
let view: HudView = defaultHudView()
let current = 'title'
let rmOn = false
let mirrorOn = false

function frameLoop(): void {
  hud.update(view)
  requestAnimationFrame(frameLoop)
}

const fontsReady: Promise<unknown> = Promise.race([
  Promise.all([
    document.fonts.load('900 italic 40px "CB Barlow Condensed"'),
    document.fonts.load('800 italic 40px "CB Barlow Condensed"'),
  ]),
  new Promise((r) => setTimeout(r, 4000)),
])

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

interface SetOpts {
  backdrop?: boolean
  fit?: Fit
  reducedMotion?: boolean
  mirrored?: boolean
}

async function set(name: string, opts: SetOpts = {}): Promise<string> {
  const key = resolveName(name)
  if (!key) throw new Error(`Unknown preset "${name}". Presets: ${Object.keys(PRESETS).join(', ')}`)
  const p = PRESETS[key]
  if (!p) throw new Error(`Unknown preset "${name}"`)
  if (opts.reducedMotion !== undefined) rmOn = opts.reducedMotion
  if (opts.mirrored !== undefined) mirrorOn = opts.mirrored
  if (opts.fit) bdFit = opts.fit
  if (opts.backdrop !== undefined) bdOn = opts.backdrop
  bdArt = p.art
  current = key
  renderBackdrop()

  // A fresh HUD per preset: entrance animations replay and destroy() gets exercised.
  hud.destroy()
  hud = createHud(hudRoot, handlers, p.options)
  let v = defaultHudView()
  v.settings.reducedMotion = rmOn
  v.settings.leftHanded = mirrorOn
  v.mirrored = mirrorOn
  for (const step of p.steps) {
    v = structuredClone(v)
    step(v)
    view = v
    hud.update(view)
  }
  for (const [kind, fo] of p.flash ?? []) hud.flash(kind, fo)
  for (const e of p.events ?? []) hud.event(e)
  syncPanel()
  await fontsReady
  await wait(p.settleMs ?? 750)
  return key
}

// ------------------------------------------------------------------ checks
interface BoxInfo {
  name: string
  /** Fractions of the frame height. */
  top: number
  bottom: number
}

function isShown(el: Element): boolean {
  for (let e: Element | null = el; e && e !== hudRoot; e = e.parentElement) {
    const cs = getComputedStyle(e)
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.04) return false
  }
  return true
}

const BOX_SELECTOR = [
  '.cbh-txt:not(.cbh-gold__shadow):not(.cbh-alarm__glow) > span',
  '.cbh-timer__t',
  '.cbh-ring',
  '.cbh-fin__ring',
  '.cbh-tap',
  '.cbh-arrow',
  '.cbh-rematch',
  '.cbh-replay',
  '.cbh-side',
  '.cbh-timer',
  '.cbh-vs',
  '.cbh-badge',
  '.cbh-toggle',
  '.cbh-rule',
  '.cbh-thin',
  '.cbh-uline',
  '.cbh-draw',
].join(', ')

function describe(el: Element): string {
  let host: Element = el instanceof HTMLSpanElement ? (el.parentElement ?? el) : el
  if (host.classList.contains('cbh-gold__fill')) host = host.parentElement ?? host
  const skip = new Set(['cbh-txt', 'cbh-btn', 'cbh-gold'])
  const cls = Array.from(host.classList).find((c) => !skip.has(c)) ?? host.tagName.toLowerCase()
  const text = el instanceof HTMLSpanElement ? ` "${el.textContent ?? ''}"` : ''
  return `${cls}${text}`
}

function boxes(): Array<BoxInfo & { el: Element; rect: DOMRect }> {
  const f = frame.getBoundingClientRect()
  const out: Array<BoxInfo & { el: Element; rect: DOMRect }> = []
  for (const el of Array.from(hudRoot.querySelectorAll(BOX_SELECTOR))) {
    if (!isShown(el)) continue
    const r = el.getBoundingClientRect()
    if (r.width < 1 || r.height < 1) continue
    out.push({ name: describe(el), top: (r.top - f.top) / f.height, bottom: (r.bottom - f.top) / f.height, el, rect: r })
  }
  return out
}

function info(): unknown {
  const f = frame.getBoundingClientRect()
  const all = boxes()
  const BAND_TOP = 0.28
  const BAND_BOTTOM = 0.62
  const intrusions = all
    .filter((b) => b.bottom > BAND_TOP && b.top < BAND_BOTTOM)
    .map((b) => `${b.name} ${(b.top * 100).toFixed(1)}-${(b.bottom * 100).toFixed(1)}%`)
  return {
    preset: current,
    backdrop: bdOn ? `${bdArt} (${bdFit})` : 'off',
    frame: `${Math.round(f.width)}x${Math.round(f.height)}`,
    font900: document.fonts.check('900 italic 40px "CB Barlow Condensed"'),
    font800: document.fonts.check('800 italic 40px "CB Barlow Condensed"'),
    facesBand: '28-62%',
    intrusions,
    visible: all.length,
    log: log.slice(-8),
  }
}

/** Visible boxes in art units: x from the left, B (bottom) and T (top) from the frame edges. */
function measure(): Array<Record<string, number | string>> {
  const f = frame.getBoundingClientRect()
  const k = f.width / 941
  return boxes().map((b) => ({
    name: b.name,
    x0: Math.round((b.rect.left - f.left) / k),
    x1: Math.round((b.rect.right - f.left) / k),
    T: Math.round((b.rect.top - f.top) / k),
    B: Math.round((f.bottom - b.rect.bottom) / k),
    h: Math.round(b.rect.height / k),
  }))
}

// ------------------------------------------------------------------ panel (wide screens only)
const FLASHES: FlashKind[] = ['charged', 'perfectDodge', 'counter1', 'counter2', 'struck', 'mangoHit', 'cashHit', 'finisherSuccess', 'finisherMiss', 'timeUp']
let syncPanel = (): void => {}

function buildPanel(): void {
  const h = document.createElement('h1')
  h.textContent = 'CAT BEEF · HUD LAB'
  const sel = document.createElement('select')
  for (const k of Object.keys(PRESETS)) {
    const o = document.createElement('option')
    o.value = k
    o.textContent = k
    sel.append(o)
  }
  sel.addEventListener('change', () => void apply(sel.value))
  const check = (label: string, get: () => boolean, onChange: (on: boolean) => void): HTMLLabelElement => {
    const l = document.createElement('label')
    const c = document.createElement('input')
    c.type = 'checkbox'
    c.checked = get()
    c.addEventListener('change', () => onChange(c.checked))
    l.append(c, label)
    return l
  }
  const bd = check('Concept backdrop', () => bdOn, (on) => {
    bdOn = on
    renderBackdrop()
    writeHash()
  })
  const fitSel = document.createElement('select')
  for (const f of ['split', 'cover', 'overlay'] as const) {
    const o = document.createElement('option')
    o.value = f
    o.textContent = `fit: ${f}`
    fitSel.append(o)
  }
  fitSel.addEventListener('change', () => {
    bdFit = fitSel.value as Fit
    renderBackdrop()
    writeHash()
  })
  const rmBox = check('Reduced motion', () => rmOn, (on) => {
    rmOn = on
    void apply(current)
  })
  const mirBox = check('Left-handed (mirrored)', () => mirrorOn, (on) => {
    mirrorOn = on
    void apply(current)
  })
  const row = document.createElement('div')
  row.className = 'row'
  for (const k of FLASHES) {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = k
    b.addEventListener('click', () => hud.flash(k, k === 'struck' ? { late: true } : {}))
    row.append(b)
  }
  const replay = document.createElement('button')
  replay.type = 'button'
  replay.textContent = '↻ replay preset'
  replay.addEventListener('click', () => void apply(current))
  row.append(replay)
  const note = document.createElement('p')
  note.className = 'note'
  note.textContent = 'Keys: [ ] presets, B backdrop, F fit. Split fit lines the art up with the HUD by width.'
  panel.append(h, sel, bd, fitSel, rmBox, mirBox, row, note)
  syncPanel = (): void => {
    sel.value = current
    fitSel.value = bdFit
    const boxesIn = panel.querySelectorAll('input')
    const [b0, b1, b2] = Array.from(boxesIn)
    if (b0) b0.checked = bdOn
    if (b1) b1.checked = rmOn
    if (b2) b2.checked = mirrorOn
  }
}

function writeHash(): void {
  const q = new URLSearchParams()
  q.set('preset', current.replace(/ /g, '-'))
  if (bdOn) q.set('bd', '1')
  if (bdFit !== 'split') q.set('fit', bdFit)
  if (rmOn) q.set('rm', '1')
  if (mirrorOn) q.set('lh', '1')
  history.replaceState(null, '', `#${q.toString()}`)
}

async function apply(name: string): Promise<void> {
  await set(name)
  writeHash()
}

function readHash(): { name: string; opts: SetOpts } {
  const raw = decodeURIComponent(location.hash.replace(/^#/, ''))
  if (!raw) return { name: 'title', opts: {} }
  if (!raw.includes('=')) return { name: raw, opts: {} }
  const q = new URLSearchParams(raw)
  const fit = q.get('fit')
  return {
    name: q.get('preset') ?? 'title',
    opts: {
      backdrop: q.get('bd') === '1',
      fit: fit === 'cover' || fit === 'overlay' ? fit : 'split',
      reducedMotion: q.get('rm') === '1',
      mirrored: q.get('lh') === '1',
    },
  }
}

window.addEventListener('keydown', (e) => {
  const names = Object.keys(PRESETS)
  const i = names.indexOf(current)
  if (e.key === ']' || e.key === '[') {
    const next = names[(i + (e.key === ']' ? 1 : names.length - 1)) % names.length]
    if (next) void apply(next)
  } else if (e.key === 'b' || e.key === 'B') {
    bdOn = !bdOn
    renderBackdrop()
    syncPanel()
    writeHash()
  } else if (e.key === 'f' || e.key === 'F') {
    bdFit = bdFit === 'split' ? 'cover' : bdFit === 'cover' ? 'overlay' : 'split'
    renderBackdrop()
    syncPanel()
    writeHash()
  }
})
window.addEventListener('resize', paintScene)

const api = {
  ready: false,
  presets: Object.keys(PRESETS),
  set,
  info,
  measure,
  /** The live view object; mutate it to try values (the loop calls update every frame). */
  view: (): HudView => view,
  flash: (kind: FlashKind, opts?: FlashOpts): void => hud.flash(kind, opts),
}
;(window as unknown as { __lab: typeof api }).__lab = api

buildPanel()
paintScene()
requestAnimationFrame(frameLoop)
const initial = readHash()
const startName = resolveName(initial.name) ?? 'title'
void set(startName, initial.opts).then(() => {
  api.ready = true
})
