// Ending props, authored here as original geometry (no textures from anywhere else, no text, no logos):
//  * a plain brown paper deli bag (the loss gag): flat-bottomed, side gussets, a zigzag-cut mouth, flat shaded
//    like the street props. Its walls deform on the CPU (about 300 vertices) so the bag can swallow, puff and chew.
//  * a scorecard with a fish drawn on it (the victory gag): a thin card whose face is a canvas drawing made here.
// Both are hidden until their gag; nothing here allocates per frame.
import * as THREE from 'three'

const KRAFT = new THREE.Color('#9a7752')
const KRAFT_DARK = new THREE.Color('#5c3c20')

/** Bag dimensions (m): width (x), depth (z), height (y). */
export const BAG = { w: 0.4, d: 0.33, h: 0.4 } as const

export interface DeliBag {
  root: THREE.Group
  /**
   * Pose the bag: `chew` 0 (mouth open) .. 1 (crumpled shut), `squash` (+ = squashed down and bulging, - = stretched
   * up), `lean` (rad, sideways wobble about the bottom edge).
   */
  pose(chew: number, squash: number, lean: number): void
  dispose(): void
}

/** Rows up the wall, columns round the rim (multiple of 4 sides). */
const ROWS = 9
const PER_SIDE = 8

export function createDeliBag(): DeliBag {
  const root = new THREE.Group()
  root.name = 'deli_bag'
  const cols = PER_SIDE * 4
  // rest positions round the rectangle (front, right, back, left), counter-clockwise seen from above
  const ring: Array<[number, number, number]> = [] // x, z, gusset weight (narrow sides fold in at the middle)
  const W = BAG.w / 2
  const D = BAG.d / 2
  for (let s = 0; s < 4; s++)
    for (let i = 0; i < PER_SIDE; i++) {
      const u = i / PER_SIDE
      let x = 0
      let z = 0
      let g = 0
      if (s === 0) [x, z] = [-W + 2 * W * u, D]
      else if (s === 1) [x, z, g] = [W, D - 2 * D * u, Math.sin(Math.PI * u)]
      else if (s === 2) [x, z] = [W - 2 * W * u, -D]
      else [x, z, g] = [-W, -D + 2 * D * u, Math.sin(Math.PI * u)]
      ring.push([x, z, g])
    }
  // zigzag mouth: every other rim vertex a little lower
  const rimDrop = (c: number): number => (c % 2 === 0 ? 0 : 0.022)
  const nWall = (ROWS + 1) * cols
  const nBottom = cols + 1
  const pos = new Float32Array((nWall + nBottom) * 3)
  const rest = new Float32Array(pos.length)
  const idx: number[] = []
  for (let r = 0; r <= ROWS; r++)
    for (let c = 0; c < cols; c++) {
      const [x, z] = ring[c]!
      const v = r / ROWS
      const o = (r * cols + c) * 3
      rest[o] = x
      rest[o + 1] = v * BAG.h - (r === ROWS ? rimDrop(c) : 0)
      rest[o + 2] = z
    }
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < cols; c++) {
      const a = r * cols + c
      const b = r * cols + ((c + 1) % cols)
      const a2 = a + cols
      const b2 = b + cols
      idx.push(a, b, b2, a, b2, a2)
    }
  // bottom: a fan from the centre (faces down)
  const bc = nWall + cols
  for (let c = 0; c < cols; c++) {
    const [x, z] = ring[c]!
    const o = (nWall + c) * 3
    rest[o] = x
    rest[o + 1] = 0.001
    rest[o + 2] = z
    idx.push(bc, nWall + ((c + 1) % cols), nWall + c)
  }
  rest[bc * 3 + 1] = 0.001
  pos.set(rest)
  // flat-shaded facets need unshared corners: expand to a non-indexed geometry, keeping a map to the shared verts
  const map = Uint16Array.from(idx)
  const flat = new Float32Array(map.length * 3)
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(flat, 3))
  // per-face paper tone: slight variation, darker creases near the bottom and on the gussets
  const col = new Float32Array(map.length * 3)
  const tmp = new THREE.Color()
  for (let f = 0; f < map.length / 3; f++) {
    const a = map[f * 3]!
    const r = a < nWall ? Math.floor(a / cols) : 0
    const c = a < nWall ? a % cols : 0
    const g = a < nWall ? ring[c]![2] : 0
    const n = Math.sin(f * 12.9898) * 43758.5453
    const jitter = (n - Math.floor(n)) * 0.08 - 0.04
    tmp.copy(KRAFT).multiplyScalar(0.9 + jitter + 0.04 * (r / ROWS) - 0.12 * g)
    for (let k = 0; k < 3; k++) tmp.toArray(col, (f * 3 + k) * 3)
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
  const outer = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.FrontSide }))
  const inner = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: KRAFT_DARK, side: THREE.BackSide }))
  outer.castShadow = false
  outer.receiveShadow = false
  outer.frustumCulled = false
  inner.frustumCulled = false
  // soft contact shadow on the sidewalk
  const blob = new THREE.Mesh(
    new THREE.CircleGeometry(1, 20),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.38, depthWrite: false }),
  )
  blob.rotation.x = -Math.PI / 2
  blob.scale.set(BAG.w * 0.78, BAG.d * 0.9, 1)
  blob.position.y = 0.002
  root.add(blob, outer, inner)
  root.visible = false

  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute
  function pose(chew: number, squash: number, lean: number): void {
    const k = Math.max(0, Math.min(1, chew))
    for (let r = 0; r <= ROWS; r++) {
      const v = r / ROWS
      // squash: shorter and fatter in the middle; the mouth pinches shut toward the top (front and back walls meet)
      const hY = 1 - 0.12 * squash
      const bulge = 1 + (0.1 * squash + 0.06 * k) * Math.sin(Math.PI * v)
      const pinch = k * Math.pow(v, 2.2)
      for (let c = 0; c < cols; c++) {
        const o = (r * cols + c) * 3
        const g = ring[c]![2]
        let x = rest[o]! * bulge
        let z = rest[o + 2]! * bulge * (1 - 0.92 * pinch)
        // the gussets fold in as the mouth closes (a paper bag collapses on its side folds)
        x -= Math.sign(rest[o]!) * g * (0.05 * pinch + 0.012 * v)
        let y = rest[o + 1]! * hY
        // crumple: the rim scrunches down a little where it pinches, unevenly (fixed per vertex)
        y -= pinch * 0.035 * (0.6 + 0.4 * Math.sin(c * 2.3 + r))
        // wobble: a sideways shear about the bottom (the bottom stays on the sidewalk)
        x += y * Math.sin(lean)
        pos[o] = x
        pos[o + 1] = y
        pos[o + 2] = z
      }
    }
    for (let c = 0; c <= cols; c++) {
      const o = (nWall + c) * 3
      pos[o] = rest[o]! * (1 + 0.04 * squash)
      pos[o + 1] = rest[o + 1]!
      pos[o + 2] = rest[o + 2]! * (1 + 0.04 * squash)
    }
    for (let i = 0; i < map.length; i++) {
      const s = map[i]! * 3
      flat[i * 3] = pos[s]!
      flat[i * 3 + 1] = pos[s + 1]!
      flat[i * 3 + 2] = pos[s + 2]!
    }
    posAttr.needsUpdate = true
    geo.computeVertexNormals()
  }
  pose(0, 0, 0)
  return {
    root,
    pose,
    dispose() {
      geo.dispose()
      ;(outer.material as THREE.Material).dispose()
      ;(inner.material as THREE.Material).dispose()
      blob.geometry.dispose()
      ;(blob.material as THREE.Material).dispose()
    },
  }
}

/** Card size (m). */
export const CARD = { w: 0.15, h: 0.11 } as const

/** The fish, drawn on a 256 x 188 canvas: an off-white card, a thick ink outline, a happy fish. */
export function drawFishCard(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#f4efe2'
  ctx.fillRect(0, 0, w, h)
  // worn card edge
  ctx.strokeStyle = '#c9bda3'
  ctx.lineWidth = 6
  ctx.strokeRect(3, 3, w - 6, h - 6)
  const cx = w * 0.46
  const cy = h * 0.52
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.lineWidth = 9
  ctx.strokeStyle = '#1d1a17'
  // tail
  ctx.fillStyle = '#ff9f1c'
  ctx.beginPath()
  ctx.moveTo(cx + w * 0.22, cy)
  ctx.lineTo(cx + w * 0.4, cy - h * 0.24)
  ctx.lineTo(cx + w * 0.37, cy)
  ctx.lineTo(cx + w * 0.4, cy + h * 0.24)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  // body
  ctx.fillStyle = '#ffc21a'
  ctx.beginPath()
  ctx.ellipse(cx, cy, w * 0.27, h * 0.27, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  // fin and gill
  ctx.lineWidth = 6
  ctx.beginPath()
  ctx.moveTo(cx - w * 0.02, cy - h * 0.26)
  ctx.quadraticCurveTo(cx + w * 0.06, cy - h * 0.42, cx + w * 0.13, cy - h * 0.23)
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(cx - w * 0.1, cy, h * 0.15, -0.9, 0.9)
  ctx.stroke()
  // eye
  ctx.fillStyle = '#1d1a17'
  ctx.beginPath()
  ctx.arc(cx - w * 0.17, cy - h * 0.06, h * 0.045, 0, Math.PI * 2)
  ctx.fill()
  // smile
  ctx.lineWidth = 5
  ctx.beginPath()
  ctx.arc(cx - w * 0.2, cy + h * 0.05, h * 0.06, 0.2, 1.4)
  ctx.stroke()
}

export interface Scorecard {
  root: THREE.Group
  dispose(): void
}

export function createScorecard(): Scorecard {
  const root = new THREE.Group()
  root.name = 'scorecard'
  const cw = 256
  const ch = Math.round((256 * CARD.h) / CARD.w)
  const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null
  let tex: THREE.Texture | null = null
  if (canvas) {
    canvas.width = cw
    canvas.height = ch
    const ctx = canvas.getContext('2d')
    if (ctx) drawFishCard(ctx, cw, ch)
    tex = new THREE.CanvasTexture(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 2
  }
  const face = new THREE.Mesh(new THREE.PlaneGeometry(CARD.w, CARD.h), new THREE.MeshBasicMaterial({ map: tex, color: tex ? 0xffffff : 0xf4efe2 }))
  // card stock: a thin dark back so the edge reads against the shopfront
  const back = new THREE.Mesh(new THREE.BoxGeometry(CARD.w + 0.006, CARD.h + 0.006, 0.004), new THREE.MeshLambertMaterial({ color: '#7d6a4c' }))
  back.position.z = -0.0025
  face.position.z = 0.0001
  // the card's bottom edge sits in the paw: the group origin is there
  face.position.y = CARD.h / 2
  back.position.y = CARD.h / 2
  root.add(back, face)
  root.visible = false
  return {
    root,
    dispose() {
      face.geometry.dispose()
      back.geometry.dispose()
      ;(face.material as THREE.Material).dispose()
      ;(back.material as THREE.Material).dispose()
      tex?.dispose()
    },
  }
}
