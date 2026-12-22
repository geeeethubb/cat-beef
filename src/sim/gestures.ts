// Pointer and keyboard -> semantic Input (docs/DESIGN.md §3 "Input rules"). Pure: the browser
// driver forwards raw events with sim timestamps; this class never touches the DOM.
//
// * One active gesture at a time: a pointer or a held Space/Enter. Every other press is ignored
//   until it ends (extra fingers, Space/Enter while a pointer is down, a pointer while a key is held).
// * Every press starts a new gesture id `g` (monotonic). A swipe key (ArrowLeft/KeyA, mirrored
//   ArrowRight/KeyD) is the swipe of the active gesture, whichever source holds it ("allow a swipe
//   while held", GAME.md), so a mouse hold plus ArrowLeft dodges. With nothing active it gets its
//   own new `g` with no press or release.
// * One swipe per gesture, emitted the moment the displacement in the dodge direction (left, or
//   right when mirrored) reaches `swipePx` within `swipeWindowMs` ("swipe left at least 32 CSS
//   pixels within 420 ms", GAME.md). The displacement is measured from where the pointer was
//   `swipeWindowMs` earlier (the down point if it went down more recently; a pointer that sends no
//   moves has not moved). So a thumb that slowly drifts while holding to growl never swipes and
//   cannot spend the gesture's one swipe on a pre-swipe ("ignore pre-swipes"), while a flick at
//   the tell still dodges. `left` is that distance. A pointer whose down point is not finite never
//   swipes.
import { rules, input as inputTuning } from '../tuning.ts'
import type { Input } from './types.ts'

export interface GestureOptions {
  /** Swipe threshold in CSS px (default rules.swipe = 32). */
  swipePx?: number
  /** The threshold must be covered within this many ms (default tuning input.swipeWindowMs = 420). */
  swipeWindowMs?: number
  /** Left-handed mode: the dodge swipe goes right. */
  mirror?: boolean
}

const PRESS_KEYS: ReadonlySet<string> = new Set(['Space', 'Enter'])
const SWIPE_KEYS: ReadonlySet<string> = new Set(['ArrowLeft', 'KeyA'])
const MIRRORED_SWIPE_KEYS: ReadonlySet<string> = new Set(['ArrowRight', 'KeyD'])

type Active =
  | { source: 'pointer'; id: number; g: number; x0: number; swiped: boolean; trail: { t: number; x: number }[] }
  | { source: 'key'; code: string; g: number; swiped: boolean }

export class GestureRecognizer {
  private readonly swipePx: number
  private readonly windowMs: number
  private mirror: boolean
  private lastG = 0
  private active: Active | null = null

  constructor({ swipePx = rules.swipe, swipeWindowMs = inputTuning.swipeWindowMs, mirror = false }: GestureOptions = {}) {
    this.swipePx = swipePx
    this.windowMs = swipeWindowMs
    this.mirror = mirror
  }

  /** Left-handed (mirrored) mode is on. */
  get mirrored(): boolean {
    return this.mirror
  }

  /** Gesture id of the active press, or null. */
  get activeGesture(): number | null {
    return this.active ? this.active.g : null
  }

  /** Switch handedness. Applies from the next move/key; the active gesture keeps its down point. Emits nothing. */
  setMirror(mirror: boolean): Input[] {
    this.mirror = mirror
    return []
  }

  pointerDown(id: number, t: number, x: number, _y: number): Input[] {
    if (this.active) return []
    const g = ++this.lastG
    this.active = { source: 'pointer', id, g, x0: x, swiped: false, trail: [{ t, x }] }
    return [{ kind: 'press', t, g }]
  }

  pointerMove(id: number, t: number, x: number, _y: number): Input[] {
    const a = this.active
    if (!a || a.source !== 'pointer' || a.id !== id) return []
    return this.track(a, t, x)
  }

  /** The up position is checked for a swipe too, so a fast flick with coalesced moves still counts. */
  pointerUp(id: number, t: number, x: number, _y: number): Input[] {
    const a = this.active
    if (!a || a.source !== 'pointer' || a.id !== id) return []
    const out = this.track(a, t, x)
    this.active = null
    out.push({ kind: 'release', t, g: a.g })
    return out
  }

  /** pointercancel or lost pointer capture of the active pointer. */
  pointerCancel(id: number, t: number): Input[] {
    const a = this.active
    if (!a || a.source !== 'pointer' || a.id !== id) return []
    this.active = null
    return [{ kind: 'cancel', t, g: a.g }]
  }

  /** `code` is KeyboardEvent.code. Repeats are ignored. */
  keyDown(code: string, t: number, repeat = false): Input[] {
    if (repeat) return []
    const a = this.active
    if (PRESS_KEYS.has(code)) {
      if (a) return []
      const g = ++this.lastG
      this.active = { source: 'key', code, g, swiped: false }
      return [{ kind: 'press', t, g }]
    }
    if ((this.mirror ? MIRRORED_SWIPE_KEYS : SWIPE_KEYS).has(code)) {
      if (!a) return [{ kind: 'swipe', t, g: ++this.lastG, left: this.swipePx }]
      if (a.swiped) return []
      a.swiped = true
      return [{ kind: 'swipe', t, g: a.g, left: this.swipePx }]
    }
    return []
  }

  keyUp(code: string, t: number): Input[] {
    const a = this.active
    if (!a || a.source !== 'key' || a.code !== code) return []
    this.active = null
    return [{ kind: 'release', t, g: a.g }]
  }

  /** Pause, blur, visibility loss: cancel whatever gesture is active. */
  cancelAll(t: number): Input[] {
    const a = this.active
    if (!a) return []
    this.active = null
    return [{ kind: 'cancel', t, g: a.g }]
  }

  private track(a: Active & { source: 'pointer' }, t: number, x: number): Input[] {
    if (a.swiped || !Number.isFinite(x) || !Number.isFinite(a.x0)) return []
    // Reference: the last known position at or before t - window (positions hold between moves).
    const tr = a.trail
    const from = t - this.windowMs
    while (tr.length > 1 && tr[1]!.t <= from) tr.shift()
    const ref = tr[0]!.x
    tr.push({ t, x })
    const d = this.mirror ? x - ref : ref - x
    // NaN or ±Infinity is no measured distance: never a swipe.
    if (!Number.isFinite(d) || d < this.swipePx) return []
    a.swiped = true
    return [{ kind: 'swipe', t, g: a.g, left: d }]
  }
}
