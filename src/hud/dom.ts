// Small DOM helpers for the HUD. Geometry is in art units: the concept PNGs are 941 px wide and
// 1u = 1/941 of the HUD width (CSS var --u, a container query unit), so the HUD matches the art at any width.

export const SVG_NS = 'http://www.w3.org/2000/svg'

/** Horizontal centre of the art. */
export const CX = 470.5

const r2 = (n: number): number => Math.round(n * 100) / 100

/** A CSS length of n art units. */
export const u = (n: number): string => `calc(var(--u) * ${r2(n)})`

export const clamp01 = (x: number): number => (Number.isFinite(x) ? (x < 0 ? 0 : x > 1 ? 1 : x) : 0)

export function div(cls: string, text?: string): HTMLDivElement {
  const d = document.createElement('div')
  d.className = cls
  if (text !== undefined) d.textContent = text
  return d
}

export interface Place {
  left?: number
  right?: number
  top?: number
  bottom?: number
  width?: number
  height?: number
  /** Width and height. */
  size?: number
  /** Font size. */
  font?: number
}

/** Positions an element in art units relative to its positioned parent. */
export function place<T extends HTMLElement | SVGElement>(el: T, p: Place): T {
  const s = el.style
  if (p.left !== undefined) s.left = u(p.left)
  if (p.right !== undefined) s.right = u(p.right)
  if (p.top !== undefined) s.top = u(p.top)
  if (p.bottom !== undefined) s.bottom = u(p.bottom)
  if (p.width !== undefined) s.width = u(p.width)
  if (p.height !== undefined) s.height = u(p.height)
  if (p.size !== undefined) {
    s.width = u(p.size)
    s.height = u(p.size)
  }
  if (p.font !== undefined) s.fontSize = u(p.font)
  return el
}

/** Display text: an outer box (positioned, animated) and an inner span (extra italic slant). */
export function txt(cls: string, text: string): HTMLDivElement {
  const el = div(`cbh-txt ${cls}`)
  const s = document.createElement('span')
  s.textContent = text
  el.append(s)
  return el
}

/**
 * Bottom-anchored text with its baseline `B` units above the bottom edge, font size `F` units, centred on `cx`.
 * With line-height 1 the baseline sits 0.9em below the top of the box and the cap height is 0.7em (Barlow).
 */
export function textB(cls: string, text: string, B: number, F: number, cx = CX, w = 1400): HTMLDivElement {
  return place(txt(cls, text), { left: cx - w / 2, width: w, bottom: B - 0.1 * F, height: F, font: F })
}

/** Top-anchored text whose cap top sits at art y `capTop`. */
export function textT(cls: string, text: string, capTop: number, F: number, cx = CX, w = 1400): HTMLDivElement {
  return place(txt(cls, text), { left: cx - w / 2, width: w, top: capTop - 0.2 * F, height: F, font: F })
}

/**
 * A clickable HUD control that never leaks its press into game input. `through`: a full-screen hit whose pointer
 * press IS game input (the title's "Tap to fight"): its pointerdown bubbles on to the game's own handler, which
 * answers on the press at the event's own timestamp (PLAY.md: trigger on pointerdown), so only keyboard activation
 * (detail 0) calls onClick.
 */
export function button(cls: string, label: string, onClick: () => void, through = false): HTMLButtonElement {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = `cbh-btn ${cls}`
  b.setAttribute('aria-label', label)
  if (through) {
    b.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') e.stopPropagation()
    })
    b.addEventListener('keyup', (e) => {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') e.stopPropagation()
    })
    b.addEventListener('click', (e) => {
      e.stopPropagation()
      if (e.detail > 0) return b.blur() // the press already acted on pointerdown
      onClick()
    })
    return b
  }
  b.dataset.hudUi = ''
  const stop = (e: Event): void => e.stopPropagation()
  const stopKey = (e: KeyboardEvent): void => {
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') e.stopPropagation()
  }
  // A pointer click only counts when that pointer went down on this button. A thumb that was already
  // down when the button appeared under it (the pause screen after a blur, the result plates after a
  // KO) would otherwise press it on lift. Keyboard activation (detail 0) always counts.
  let armed = false
  b.addEventListener('pointerdown', (e) => {
    armed = true
    stop(e)
  })
  b.addEventListener('pointercancel', () => {
    armed = false
  })
  b.addEventListener('pointerup', stop)
  b.addEventListener('keydown', stopKey)
  b.addEventListener('keyup', stopKey)
  b.addEventListener('click', (e) => {
    e.stopPropagation()
    const pointer = e.detail > 0
    if (pointer && !armed) return
    armed = false
    onClick()
    // Pointer clicks must not leave focus on the button, or Space (growl) would press it again.
    if (pointer) b.blur()
  })
  return b
}

export function svg(viewBox: string, cls: string, inner: string): SVGSVGElement {
  const s = document.createElementNS(SVG_NS, 'svg')
  s.setAttribute('viewBox', viewBox)
  s.setAttribute('class', cls)
  s.setAttribute('aria-hidden', 'true')
  s.setAttribute('focusable', 'false')
  s.innerHTML = inner
  return s
}

export interface Arc {
  readonly el: HTMLDivElement
  /** Progress 0..1, clockwise from 12 o'clock. Only rotates two rotors (transform only). */
  set(p: number): void
}

/**
 * A ring arc built from two clipped half rings on rotors, so progress animates with transform only.
 * Style it with --m (glow margin), --t (thickness) and --c (colour) on the class.
 */
export function arc(cls: string): Arc {
  const el = div(`cbh-arc ${cls} is-empty`)
  const halves: HTMLDivElement[] = []
  for (const side of ['r', 'l'] as const) {
    const half = div(`cbh-arc__half cbh-arc__half--${side}`)
    const rot = div('cbh-arc__rot')
    const piece = div(`cbh-arc__piece cbh-arc__piece--${side === 'r' ? 'l' : 'r'}`)
    piece.append(div('cbh-arc__ring'))
    rot.append(piece)
    half.append(rot)
    el.append(half)
    halves.push(rot)
  }
  // A whole ring for p = 1, so a completed arc has no seam where the halves meet.
  el.append(div('cbh-arc__ring cbh-arc__full'))
  const [rotR, rotL] = halves as [HTMLDivElement, HTMLDivElement]
  let last = -1
  return {
    el,
    set(p: number): void {
      const q = Math.round(clamp01(p) * 1000) / 1000
      if (q === last) return
      const wasEmpty = last <= 0
      const wasFull = last >= 1
      last = q
      rotR.style.transform = `rotate(${r2(Math.min(q, 0.5) * 360)}deg)`
      rotL.style.transform = `rotate(${r2(Math.max(q - 0.5, 0) * 360)}deg)`
      if (wasEmpty !== q <= 0) el.classList.toggle('is-empty', q <= 0)
      if (wasFull !== q >= 1) el.classList.toggle('is-full', q >= 1)
    },
  }
}

/** SVG path for a ring arc, angles in degrees clockwise from 12 o'clock. */
export function arcPath(r: number, a0: number, a1: number): string {
  const span = Math.max(0.01, Math.min(359.99, a1 - a0))
  const p = (a: number): string => {
    const rad = (a * Math.PI) / 180
    return `${r2(r * Math.sin(rad))} ${r2(-r * Math.cos(rad))}`
  }
  return `M ${p(a0)} A ${r} ${r} 0 ${span > 180 ? 1 : 0} 1 ${p(a0 + span)}`
}
