// The impact effects' one shared sprite atlas, drawn procedurally with canvas 2D at load: original comic art in the
// concept palette (art 05's impact yellow and warm white, art 06's gold), no image files. 512 x 512, a 4 x 4 grid of
// 128 px cells with transparent margins (no mipmaps, so a small sprite never bleeds its neighbour).
import * as THREE from 'three'
import { fx as T } from '../../tuning.ts'

/** Atlas cells (row-major from the top-left). */
export const CELL = {
  /** Impact star, 4 drawings: pop with a big white core, full burst, opened ring, broken shards. Mango's hit. */
  star: 0,
  /** The same burst in Cash's cyan: the hit on Mango. */
  starCyan: 4,
  /** Soft white disc: the cheek flash. */
  flash: 8,
  /** Hot round glow: sparks (stretched along their flight). */
  spark: 9,
  dustA: 10,
  dustB: 11,
  /** A few curved wisps: fur knocked loose. */
  fur: 12,
  /** Four-point glint among the sparks. */
  twinkle: 13,
  /** Soft rayed glow: the BIG SLAP flash. */
  burst: 14,
} as const

export const ATLAS_GRID = 4
const CELL_PX = 128

/** UV rect (u0, v0, du, dv) of a cell, for a texture uploaded with flipY (canvas top = v 1). */
export function cellUv(cell: number, out: { u: number; v: number; d: number }): void {
  const col = cell % ATLAS_GRID
  const row = Math.floor(cell / ATLAS_GRID)
  out.u = col / ATLAS_GRID
  out.v = 1 - (row + 1) / ATLAS_GRID
  out.d = 1 / ATLAS_GRID
}

/** Fixed-seed stream for the drawings (the atlas is the same on every load). */
function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

interface StarInk {
  fill: string
  hi: string
  core: string
  rim: string
}

/** Spike radii (alternating long/short, jittered) and angles of one burst outline. */
function burstShape(spikes: number, seed: number): { a: number[]; long: number[] } {
  const r = rng(seed)
  const a: number[] = []
  const long: number[] = []
  const phase = r() * Math.PI
  for (let i = 0; i < spikes; i++) {
    a.push(phase + ((i + (r() - 0.5) * 0.35) / spikes) * Math.PI * 2)
    long.push(i % 2 === 0 ? 0.92 + 0.08 * r() : 0.7 + 0.12 * r())
  }
  return { a, long }
}

function starPath(g: CanvasRenderingContext2D, cx: number, cy: number, R: number, inner: number, shape: { a: number[]; long: number[] }, len = 1): void {
  const n = shape.a.length
  g.beginPath()
  for (let i = 0; i < n; i++) {
    const a0 = shape.a[i]!
    const a1 = i + 1 < n ? shape.a[i + 1]! : shape.a[0]! + Math.PI * 2
    const ro = R * (1 - (1 - shape.long[i]!) * len)
    const mid = (a0 + a1) / 2
    if (i === 0) g.moveTo(cx + Math.cos(a0) * ro, cy + Math.sin(a0) * ro)
    else g.lineTo(cx + Math.cos(a0) * ro, cy + Math.sin(a0) * ro)
    g.lineTo(cx + Math.cos(mid) * R * inner, cy + Math.sin(mid) * R * inner)
  }
  g.closePath()
}

/** One drawing of the impact star in cell (cx, cy), radius R. */
function drawStar(g: CanvasRenderingContext2D, cx: number, cy: number, R: number, frame: number, ink: StarInk, seed: number): void {
  const shape = burstShape(10, seed)
  g.save()
  g.lineJoin = 'miter'
  if (frame === 3) {
    // broken shards: each spike flies off on its own, thinner, no centre left
    for (let i = 0; i < shape.a.length; i++) {
      const a = shape.a[i]!
      const ro = R * (shape.long[i]! * 0.98 + 0.02)
      const ri = R * 0.6
      const w = 0.13
      g.beginPath()
      g.moveTo(cx + Math.cos(a) * ro, cy + Math.sin(a) * ro)
      g.lineTo(cx + Math.cos(a + w) * ri, cy + Math.sin(a + w) * ri)
      g.lineTo(cx + Math.cos(a - w) * ri, cy + Math.sin(a - w) * ri)
      g.closePath()
      g.fillStyle = ink.fill
      g.fill()
      g.lineWidth = R * 0.035
      g.strokeStyle = ink.rim
      g.stroke()
    }
    g.restore()
    return
  }
  const inner = frame === 0 ? 0.52 : frame === 1 ? 0.38 : 0.32
  starPath(g, cx, cy, R * 0.98, inner, shape, frame === 0 ? 0.55 : 1)
  const grad = g.createRadialGradient(cx, cy, R * 0.05, cx, cy, R)
  grad.addColorStop(0, ink.hi)
  grad.addColorStop(0.45, ink.fill)
  grad.addColorStop(1, ink.fill)
  g.fillStyle = grad
  g.fill()
  g.lineWidth = R * (frame === 2 ? 0.045 : 0.06)
  g.strokeStyle = ink.rim
  g.stroke()
  if (frame <= 1) {
    // the white-hot core: big on the pop, a smaller hot centre on the full burst
    const cr = R * (frame === 0 ? 0.52 : 0.32)
    const core = g.createRadialGradient(cx, cy, 0, cx, cy, cr)
    core.addColorStop(0, ink.core)
    core.addColorStop(0.72, ink.core)
    core.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = core
    starPath(g, cx, cy, cr * 1.25, 0.62, burstShape(8, seed + 7))
    g.fill()
  } else {
    // opened out: the centre is gone (the burst becomes a ring of spikes)
    g.globalCompositeOperation = 'destination-out'
    const hole = g.createRadialGradient(cx, cy, 0, cx, cy, R * 0.42)
    hole.addColorStop(0, 'rgba(0,0,0,1)')
    hole.addColorStop(0.7, 'rgba(0,0,0,1)')
    hole.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = hole
    g.beginPath()
    g.arc(cx, cy, R * 0.42, 0, Math.PI * 2)
    g.fill()
  }
  g.restore()
}

function radial(g: CanvasRenderingContext2D, cx: number, cy: number, R: number, stops: Array<[number, number]>): void {
  const grad = g.createRadialGradient(cx, cy, 0, cx, cy, R)
  for (const [o, a] of stops) grad.addColorStop(o, `rgba(255,255,255,${a})`)
  g.fillStyle = grad
  g.beginPath()
  g.arc(cx, cy, R, 0, Math.PI * 2)
  g.fill()
}

function drawDust(g: CanvasRenderingContext2D, cx: number, cy: number, R: number, seed: number): void {
  // a cartoon puff: round lobes with a crisp, slightly soft rim, lit from above (the tint multiplies this)
  const r = rng(seed)
  const lobes: Array<[number, number, number]> = [[cx, cy + R * 0.12, R * 0.46]]
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + (r() - 0.5) * 0.6
    const d = R * (0.34 + 0.1 * r())
    lobes.push([cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.78, R * (0.3 + 0.12 * r())])
  }
  const rim = Math.max(1.5, R * 0.05)
  // the silhouette: every lobe as a disc with a soft edge
  for (const [x, y, rr] of lobes) {
    const grad = g.createRadialGradient(x, y, Math.max(0, rr - rim), x, y, rr)
    grad.addColorStop(0, 'rgba(255,255,255,0.62)')
    grad.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = grad
    g.beginPath()
    g.arc(x, y, rr, 0, Math.PI * 2)
    g.fill()
  }
  // shade: darker underside, a bright crown on each lobe
  g.save()
  g.globalCompositeOperation = 'source-atop'
  const shade = g.createLinearGradient(cx, cy - R * 0.8, cx, cy + R * 0.8)
  shade.addColorStop(0, 'rgba(255,255,255,0)')
  shade.addColorStop(0.55, 'rgba(150,140,130,0.18)')
  shade.addColorStop(1, 'rgba(110,100,92,0.5)')
  g.fillStyle = shade
  g.fillRect(cx - R, cy - R, R * 2, R * 2)
  for (const [x, y, rr] of lobes) {
    const hi = g.createRadialGradient(x - rr * 0.25, y - rr * 0.35, 0, x - rr * 0.25, y - rr * 0.35, rr * 0.7)
    hi.addColorStop(0, 'rgba(255,255,255,0.35)')
    hi.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = hi
    g.fillRect(x - rr, y - rr, rr * 2, rr * 2)
  }
  g.restore()
}

function drawFur(g: CanvasRenderingContext2D, cx: number, cy: number, R: number, seed: number): void {
  // a loose tuft: three tapered hairs from one root, curling the same way
  const r = rng(seed)
  g.save()
  g.fillStyle = 'rgba(255,255,255,0.95)'
  for (let i = 0; i < 3; i++) {
    const spread = (i - 1) * 0.32 + (r() - 0.5) * 0.12
    const len = R * (0.78 + 0.18 * r())
    const curl = 0.55 + 0.25 * r()
    const x0 = cx - R * 0.08 + (i - 1) * R * 0.05
    const y0 = cy + R * 0.42
    const a0 = -Math.PI / 2 + spread
    const tip: [number, number] = [x0 + Math.cos(a0 + curl) * len, y0 + Math.sin(a0 + curl) * len]
    const mid: [number, number] = [x0 + Math.cos(a0 - curl * 0.35) * len * 0.55, y0 + Math.sin(a0 - curl * 0.35) * len * 0.55]
    const w = R * (0.075 - i * 0.012)
    // the hair as a sliver: out along one edge, back along the other, meeting at the tip
    const nx = Math.cos(a0 + Math.PI / 2) * w
    const ny = Math.sin(a0 + Math.PI / 2) * w
    g.beginPath()
    g.moveTo(x0 - nx, y0 - ny)
    g.quadraticCurveTo(mid[0] - nx * 0.7, mid[1] - ny * 0.7, tip[0], tip[1])
    g.quadraticCurveTo(mid[0] + nx * 0.7, mid[1] + ny * 0.7, x0 + nx, y0 + ny)
    g.closePath()
    g.fill()
  }
  g.restore()
}

function drawTwinkle(g: CanvasRenderingContext2D, cx: number, cy: number, R: number): void {
  radial(g, cx, cy, R * 0.45, [
    [0, 1],
    [0.3, 0.6],
    [1, 0],
  ])
  g.save()
  g.fillStyle = 'rgba(255,255,255,1)'
  for (const rot of [0, Math.PI / 2]) {
    g.beginPath()
    g.moveTo(cx + Math.cos(rot) * R, cy + Math.sin(rot) * R)
    g.lineTo(cx + Math.cos(rot + Math.PI / 2) * R * 0.09, cy + Math.sin(rot + Math.PI / 2) * R * 0.09)
    g.lineTo(cx - Math.cos(rot) * R, cy - Math.sin(rot) * R)
    g.lineTo(cx - Math.cos(rot + Math.PI / 2) * R * 0.09, cy - Math.sin(rot + Math.PI / 2) * R * 0.09)
    g.closePath()
    g.fill()
  }
  g.restore()
}

function drawBurst(g: CanvasRenderingContext2D, cx: number, cy: number, R: number, seed: number): void {
  const r = rng(seed)
  radial(g, cx, cy, R * 0.75, [
    [0, 1],
    [0.25, 0.85],
    [0.6, 0.3],
    [1, 0],
  ])
  g.save()
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + (r() - 0.5) * 0.25
    const len = R * (0.7 + 0.3 * r())
    const w = 0.05 + 0.04 * r()
    const grad = g.createLinearGradient(cx, cy, cx + Math.cos(a) * len, cy + Math.sin(a) * len)
    grad.addColorStop(0, 'rgba(255,255,255,0.95)')
    grad.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = grad
    g.beginPath()
    g.moveTo(cx + Math.cos(a + w) * R * 0.15, cy + Math.sin(a + w) * R * 0.15)
    g.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len)
    g.lineTo(cx + Math.cos(a - w) * R * 0.15, cy + Math.sin(a - w) * R * 0.15)
    g.closePath()
    g.fill()
  }
  g.restore()
}

/** Draw the atlas into a new canvas (browser only). */
export function drawFxAtlas(): HTMLCanvasElement {
  const size = CELL_PX * ATLAS_GRID
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const g = canvas.getContext('2d')!
  const C = T.colors
  const at = (cell: number): [number, number] => [(cell % ATLAS_GRID) * CELL_PX + CELL_PX / 2, Math.floor(cell / ATLAS_GRID) * CELL_PX + CELL_PX / 2]
  const R = CELL_PX / 2 - 5
  const yellow: StarInk = { fill: C.impact, hi: C.impactHi, core: C.core, rim: C.impactRim }
  const cyan: StarInk = { fill: C.struck, hi: C.struckHi, core: C.core, rim: C.struckRim }
  for (let f = 0; f < 4; f++) {
    const [x, y] = at(CELL.star + f)
    drawStar(g, x, y, R, f, yellow, 1307)
    const [x2, y2] = at(CELL.starCyan + f)
    drawStar(g, x2, y2, R, f, cyan, 2711)
  }
  {
    const [x, y] = at(CELL.flash)
    radial(g, x, y, R, [
      [0, 1],
      [0.3, 0.85],
      [0.62, 0.3],
      [1, 0],
    ])
  }
  {
    const [x, y] = at(CELL.spark)
    radial(g, x, y, R, [
      [0, 1],
      [0.22, 0.9],
      [0.5, 0.32],
      [1, 0],
    ])
  }
  {
    const [x, y] = at(CELL.dustA)
    drawDust(g, x, y, R, 41)
    const [x2, y2] = at(CELL.dustB)
    drawDust(g, x2, y2, R, 97)
  }
  {
    const [x, y] = at(CELL.fur)
    drawFur(g, x, y, R, 5)
  }
  {
    const [x, y] = at(CELL.twinkle)
    drawTwinkle(g, x, y, R)
  }
  {
    const [x, y] = at(CELL.burst)
    drawBurst(g, x, y, R, 77)
  }
  return canvas
}

/** The atlas as a texture (sRGB, no mipmaps), or null where there is no DOM (node tests). */
export function createFxAtlasTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null
  const tex = new THREE.CanvasTexture(drawFxAtlas())
  tex.colorSpace = THREE.SRGBColorSpace
  tex.generateMipmaps = false
  tex.minFilter = THREE.LinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.wrapS = THREE.ClampToEdgeWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  tex.name = 'fx-atlas'
  return tex
}
