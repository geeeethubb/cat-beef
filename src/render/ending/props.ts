// Ending props, authored here as original geometry (no textures from anywhere else, no brand names or logos; the only
// lettering is the judge's 10):
//  * a brown paper deli bag (the loss gag): flat-bottomed, side gussets, a zigzag-torn mouth, flat facets like the street
//    props, two fold creases across it and a soft crumple, grease spots, grime at the foot and the deli's red fish
//    stamp on the front. Its walls deform on the CPU (about 300 vertices) so the bag can swallow, puff and chew.
//  * a judge's score paddle with a fish on it (the victory gag): a thin card on a stick, its face a canvas drawing made
//    here (a hand-lettered 10 over the deli's sign-painted red fish, the deli's green border).
// Both draw with one material cloned from the set's own baked, vertex-coloured unlit material, so they reuse a shader
// program the boot precompile already built (a program of their own compiled on the first loss: a 235 ms frame), with
// the light baked into their vertex colours like the set's. They share one small canvas texture: the fish card on top,
// a plain white strip below it that the bag's and the card back's vertex colours tint. Hidden until their gag; nothing
// here allocates per frame.
import * as THREE from 'three'

const KRAFT = new THREE.Color('#9a7752')
const KRAFT_DARK = new THREE.Color('#4f341c')
const CARD_BACK = new THREE.Color('#6f5d42')
const STICK = new THREE.Color('#8a6a43')
/** The baked key light the facets are shaded from (bag frame: up, toward the street, a little from the left). */
const KEY = new THREE.Vector3(-0.35, 0.8, 0.5).normalize()

/** Canvas size (px, square) and the rows the fish card fills; the rows below it are plain white. */
const TEX = 256
const FISH_ROWS = 188
/** UV of a plain white spot in the strip (the texture is not flipped: canvas row 0 is v = 0), left of the stamp. */
const WHITE_UV: [number, number] = [0.15, (FISH_ROWS + (TEX - FISH_ROWS) / 2) / TEX]
/** The bag's stamp in the strip (canvas px): x0, y0, x1, y1, a white margin all round it. */
const STAMP = [108, 192, 243, 252] as const
/** Where the stamp sits on the bag's front wall (m, rest: x across from the centre, y up), on the wall's grid lines. */
const STAMP_ON_BAG = { x0: -0.15, x1: 0.15, y0: (2 / 9) * 0.4, y1: (5 / 9) * 0.4 } as const

export interface PropKit {
  readonly material: THREE.Material
  /** Components of the colour attribute the borrowed program was built for (3: RGB, 4: RGBA). */
  readonly colorSize: 3 | 4
  /** The borrowed program was built for geometry with normals (part of the program key, unused by the unlit shader). */
  readonly normals: boolean
  /** The shared texture (null without a DOM: node tests). */
  readonly texture: THREE.Texture | null
  /** A soft contact shadow quad (1 x 1 m, lying flat) sharing an existing material, or null. */
  shadow(): THREE.Mesh | null
}

/**
 * The material for the props: a clone of the first visible set mesh drawn with an unlit, vertex-coloured, mapped,
 * single-sided material and no other maps (same program key, so no compile), its map swapped for the props' canvas.
 * Without such a mesh (the placeholder set) a plain material of the same kind.
 */
export function createPropKit(scene: THREE.Object3D | null, shadow: (() => THREE.Mesh) | null = null): PropKit {
  let base: THREE.MeshBasicMaterial | null = null
  let colorSize: 3 | 4 = 3
  let normals = true
  scene?.traverseVisible((o) => {
    const m = o as THREE.Mesh
    if (base || !m.isMesh || (m as THREE.SkinnedMesh).isSkinnedMesh || (m as THREE.InstancedMesh).isInstancedMesh || Array.isArray(m.material)) return
    const mat = m.material as THREE.MeshBasicMaterial
    const col = m.geometry.getAttribute('color')
    if (!mat.isMeshBasicMaterial || mat.vertexColors !== true || !mat.map || mat.map.channel !== 0 || !col) return
    if (mat.side !== THREE.FrontSide || mat.transparent || mat.alphaTest > 0 || mat.alphaMap || mat.aoMap || mat.lightMap || mat.envMap || mat.specularMap) return
    if (m.geometry.morphAttributes.position || mat.wireframe) return
    base = mat
    colorSize = col.itemSize === 4 ? 4 : 3
    normals = !!m.geometry.getAttribute('normal')
  })
  // The drawing is read back once here into a plain data texture: uploading a (GPU) 2D canvas made the first frame
  // that drew it wait about 100 ms on the canvas's own rasterization.
  let texture: THREE.Texture | null = null
  const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null
  const ctx = canvas ? ((canvas.width = TEX), (canvas.height = TEX), canvas.getContext('2d', { willReadFrequently: true })) : null
  if (ctx) {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, TEX, TEX)
    drawFishCard(ctx, TEX, FISH_ROWS)
    drawBagStamp(ctx, STAMP[0], STAMP[1], STAMP[2] - STAMP[0], STAMP[3] - STAMP[1])
    const img = ctx.getImageData(0, 0, TEX, TEX)
    const tex = new THREE.DataTexture(new Uint8Array(img.data.buffer), TEX, TEX, THREE.RGBAFormat)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.magFilter = THREE.LinearFilter
    tex.minFilter = THREE.LinearMipmapLinearFilter
    tex.generateMipmaps = true
    // anisotropy stays 1 like every set texture: the first texture asking for more made three query the GPU's limit,
    // a synchronous round trip that cost the frame 54 ms (the card faces the lens anyway)
    tex.needsUpdate = true
    texture = tex
  }
  let material: THREE.MeshBasicMaterial
  if (base) {
    material = (base as THREE.MeshBasicMaterial).clone()
    material.color.set(0xffffff)
    material.map = texture
    material.name = 'ending_props'
  } else material = new THREE.MeshBasicMaterial({ vertexColors: true, map: texture, name: 'ending_props' })
  return { material, colorSize, normals, texture, shadow: () => (shadow ? shadow() : null) }
}

/**
 * Bag dimensions (m): width (x), depth (z), height (y). A big takeout bag, deeper than it is wide: Mango sits
 * in it facing the lens, and risen to peek over the rim he measures 40 cm from forepaws to rump below the rim (at 33 cm
 * deep his rump came out through the back wall).
 */
export const BAG = { w: 0.4, d: 0.47, h: 0.4 } as const

export interface DeliBag {
  root: THREE.Group
  /**
   * Pose the bag: `chew` 0 (mouth open) .. 1 (crumpled shut), `squash` (+ = squashed down and bulging, - = stretched
   * up), `lean` (rad, sideways wobble about the bottom edge), `grind` (-1..1: the mouth's top slides that way, +x, and
   * that side's cheek bulges, like a jaw grinding gum).
   */
  pose(chew: number, squash: number, lean: number, grind?: number): void
  dispose(): void
}

/** Rows up the wall, columns round the rim (multiple of 4 sides). */
const ROWS = 9
const PER_SIDE = 8

export function createDeliBag(kit: PropKit): DeliBag {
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
  // zigzag mouth, torn into teeth: every other rim vertex well lower
  const rimDrop = (c: number): number => (c % 2 === 0 ? 0 : 0.04)
  const nWall = (ROWS + 1) * cols
  const nBottom = cols + 1
  const pos = new Float32Array((nWall + nBottom) * 3)
  const rest = new Float32Array(pos.length)
  const outerIdx: number[] = []
  for (let r = 0; r <= ROWS; r++)
    for (let c = 0; c < cols; c++) {
      const [x, z] = ring[c]!
      const v = r / ROWS
      const o = (r * cols + c) * 3
      rest[o] = x
      rest[o + 1] = v * BAG.h - (r === ROWS ? rimDrop(c) : 0)
      rest[o + 2] = z
    }
  // paper, not a box: two fold creases across the walls (it was folded flat) and a soft crumple per vertex, inward only
  // (Mango keeps his 15 mm inside the walls less these few millimetres)
  for (let r = 1; r < ROWS; r++)
    for (let c = 0; c < cols; c++) {
      const o = (r * cols + c) * 3
      const n = Math.sin((r * 31 + c * 17) * 12.9898) * 43758.5453
      const k = (r === 3 || r === 6 ? 0.004 : 0) + (n - Math.floor(n)) * 0.0025
      rest[o] = rest[o]! * (1 - k / W)
      rest[o + 2] = rest[o + 2]! * (1 - k / D)
    }
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < cols; c++) {
      const a = r * cols + c
      const b = r * cols + ((c + 1) % cols)
      const a2 = a + cols
      const b2 = b + cols
      outerIdx.push(a, b, b2, a, b2, a2)
    }
  // bottom: a fan from the centre (faces down)
  const bc = nWall + cols
  for (let c = 0; c < cols; c++) {
    const [x, z] = ring[c]!
    const o = (nWall + c) * 3
    rest[o] = x
    rest[o + 1] = 0.001
    rest[o + 2] = z
    outerIdx.push(bc, nWall + ((c + 1) % cols), nWall + c)
  }
  rest[bc * 3 + 1] = 0.001
  pos.set(rest)
  // the inside: the same faces wound the other way (single-sided like the set; each side draws only its own skin)
  const innerIdx: number[] = []
  for (let f = 0; f < outerIdx.length; f += 3) innerIdx.push(outerIdx[f]!, outerIdx[f + 2]!, outerIdx[f + 1]!)
  const nOuter = outerIdx.length / 3
  // flat facets need unshared corners: a non-indexed geometry, keeping a map to the shared verts
  const map = Uint16Array.from([...outerIdx, ...innerIdx])
  const flat = new Float32Array(map.length * 3)
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(flat, 3))
  const uv = new Float32Array(map.length * 2)
  for (let i = 0; i < map.length; i++) uv.set(WHITE_UV, i * 2)
  // the stamp: the front wall's outer facets inside the stamp's rectangle (on grid lines, so no facet straddles it)
  const S = STAMP_ON_BAG
  for (let f = 0; f < outerIdx.length / 3; f++) {
    const vs = [0, 1, 2].map((q) => map[f * 3 + q]!)
    if (!vs.every((a) => a < nWall && Math.abs(rest[a * 3 + 2]! - D) < 0.01)) continue
    if (!vs.every((a) => rest[a * 3]! >= S.x0 - 1e-6 && rest[a * 3]! <= S.x1 + 1e-6)) continue
    const ys = vs.map((a) => Math.floor(a / cols) * (BAG.h / ROWS))
    if (!ys.every((y) => y >= S.y0 - 1e-6 && y <= S.y1 + 1e-6)) continue
    vs.forEach((a, q) => {
      const ux = (rest[a * 3]! - S.x0) / (S.x1 - S.x0)
      const vy = (S.y1 - ys[q]!) / (S.y1 - S.y0)
      uv[(f * 3 + q) * 2] = (STAMP[0] + ux * (STAMP[2] - STAMP[0])) / TEX
      uv[(f * 3 + q) * 2 + 1] = (STAMP[1] + vy * (STAMP[3] - STAMP[1])) / TEX
    })
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  const cs = kit.colorSize
  const col = new Float32Array(map.length * cs)
  if (cs === 4) for (let i = 3; i < col.length; i += 4) col[i] = 1
  geo.setAttribute('color', new THREE.BufferAttribute(col, cs))
  if (kit.normals) {
    // the unlit shader never reads them; they only keep the program key the set's
    const nrm = new Float32Array(map.length * 3)
    for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1
    geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3))
  }
  // per-face paper tone (fixed): slight variation, darker creases near the bottom and on the gussets; the light is
  // baked per pose from the facet's normal
  const tone = new Float32Array(map.length / 3)
  for (let f = 0; f < tone.length; f++) {
    const a = map[f * 3]!
    const r = a < nWall ? Math.floor(a / cols) : 0
    const c = a < nWall ? a % cols : 0
    const g = a < nWall ? ring[c]![2] : 0
    const n = Math.sin((f % nOuter) * 12.9898) * 43758.5453
    const jitter = (n - Math.floor(n)) * 0.08 - 0.04
    tone[f] = f < nOuter ? 0.9 + jitter + 0.04 * (r / ROWS) - 0.12 * g : 0.55 + 0.45 * (r / ROWS) + jitter
    if (f >= nOuter) continue
    // grime at the foot (it stood in the gutter), two grease spots soaked through (front, right side)
    if (r === 0) tone[f] = tone[f]! * 0.8
    let cx = 0, cy = 0, cz = 0
    for (let q = 0; q < 3; q++) {
      const v = map[f * 3 + q]!
      cx += rest[v * 3]! / 3
      cy += (v < nWall ? Math.floor(v / cols) * (BAG.h / ROWS) : 0) / 3
      cz += rest[v * 3 + 2]! / 3
    }
    for (const [sx, sy, sz, rad] of [[0.11, 0.3, D, 0.05], [W, 0.12, 0.06, 0.04]] as const) {
      const d = Math.hypot(cx - sx, cy - sy, cz - sz) / rad
      if (d < 1) tone[f] = tone[f]! * (1 - 0.3 * (1 - d * d))
    }
  }
  const mesh = new THREE.Mesh(geo, kit.material)
  mesh.name = 'deli_bag_paper'
  mesh.castShadow = false
  mesh.receiveShadow = false
  // the walls move on the CPU: no stale bounding sphere culls the bag
  mesh.frustumCulled = false
  root.add(mesh)
  // soft contact shadow on the sidewalk (the spectators' blob)
  const blob = kit.shadow()
  if (blob) {
    blob.scale.set(BAG.w * 1.5, 1, BAG.d * 1.6)
    blob.position.y = 0.003
    root.add(blob)
  }
  root.visible = false

  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute
  const colAttr = geo.getAttribute('color') as THREE.BufferAttribute
  const e1 = new THREE.Vector3()
  const e2 = new THREE.Vector3()
  const nrm = new THREE.Vector3()
  const tmp = new THREE.Color()
  function pose(chew: number, squash: number, lean: number, grind = 0): void {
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
        const z = rest[o + 2]! * bulge * (1 - 0.92 * pinch)
        // the gussets fold in as the mouth closes (a paper bag collapses on its side folds)
        x -= Math.sign(rest[o]!) * g * (0.05 * pinch + 0.012 * v)
        let y = rest[o + 1]! * hY
        // crumple: the rim scrunches down a little where it pinches, unevenly (fixed per vertex)
        y -= pinch * 0.035 * (0.6 + 0.4 * Math.sin(c * 2.3 + r))
        // wobble: a sideways shear about the bottom (the bottom stays on the sidewalk)
        x += y * Math.sin(lean)
        // the grind: the shut mouth slides toward the bite side, and that side's wall puffs out like a full cheek
        x += grind * 0.035 * pinch
        if (grind * rest[o]! > 0) x += Math.sign(rest[o]!) * Math.abs(grind) * 0.045 * Math.sin(Math.PI * Math.min(1, v * 1.15))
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
    // baked light per facet: outside lit by the key, inside in the bag's own shade (lighter toward the mouth)
    for (let f = 0; f < tone.length; f++) {
      const o = f * 9
      e1.set(flat[o + 3]! - flat[o]!, flat[o + 4]! - flat[o + 1]!, flat[o + 5]! - flat[o + 2]!)
      e2.set(flat[o + 6]! - flat[o]!, flat[o + 7]! - flat[o + 1]!, flat[o + 8]! - flat[o + 2]!)
      nrm.crossVectors(e1, e2)
      const len = nrm.length()
      const lit = len > 1e-12 ? Math.max(0, nrm.dot(KEY) / len) : 0
      if (f < nOuter) tmp.copy(KRAFT).multiplyScalar(tone[f]! * (0.62 + 0.5 * lit))
      else tmp.copy(KRAFT_DARK).multiplyScalar(tone[f]! * (0.85 + 0.3 * lit))
      for (let q = 0; q < 3; q++) {
        const c = (f * 3 + q) * cs
        col[c] = tmp.r
        col[c + 1] = tmp.g
        col[c + 2] = tmp.b
      }
    }
    posAttr.needsUpdate = true
    colAttr.needsUpdate = true
  }
  pose(0, 0, 0)
  return {
    root,
    pose,
    dispose() {
      geo.dispose()
    },
  }
}

/** Paddle size (m): the card, and the stick it stands on (the paw holds the stick's foot). */
export const CARD = { w: 0.19, h: 0.14, stick: 0.1 } as const

/**
 * The paddle's face, drawn on a w x h canvas region like the deli's hand-painted window cards: a warm off-white card in
 * the awning's green border, a big brush-lettered 10 (the score), and under it the fish (what the score is for).
 */
export function drawFishCard(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#efe5cc'
  ctx.fillRect(0, 0, w, h)
  // painted border, a little uneven, in the awning's faded green; grime toward the corners
  ctx.strokeStyle = '#3d6b47'
  ctx.lineWidth = 12
  ctx.lineJoin = 'round'
  ctx.strokeRect(8, 7, w - 15, h - 15)
  const grime = ctx.createRadialGradient(w / 2, h / 2, h * 0.3, w / 2, h / 2, w * 0.7)
  grime.addColorStop(0, 'rgba(90, 70, 40, 0)')
  grime.addColorStop(1, 'rgba(90, 70, 40, 0.28)')
  ctx.fillStyle = grime
  ctx.fillRect(0, 0, w, h)
  // the score, brush-lettered in ink
  ctx.save()
  ctx.translate(w * 0.5, h * 0.47)
  ctx.rotate(-0.05)
  ctx.font = `italic 900 ${Math.round(h * 0.58)}px "Arial Black", Impact, "Helvetica Neue", sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = '#1d1a17'
  ctx.fillText('10', 0, 0)
  ctx.restore()
  // the fish under it, smaller
  ctx.save()
  ctx.translate(w * 0.5, h * 0.74)
  ctx.scale(0.42, 0.36)
  ctx.translate(-w * 0.46, -h * 0.52)
  drawFish(ctx, w, h)
  ctx.restore()
}

/**
 * The deli's fish as a sign painter does it (the red fish of the bag's stamp, not a cartoon): a tapered body, a forked
 * tail and a dorsal fin in one deli red, a darker back and a pale belly laid on with the brush, a gill stroke, a few
 * scale ticks and a pale eye. Centred at (0.46 w, 0.52 h) of a w x h region.
 */
function drawFish(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const cx = w * 0.46
  const cy = h * 0.52
  const L = w * 0.3 // half the body's length
  const H = h * 0.26 // half its depth
  const red = '#a3302a'
  const dark = '#5f1a15'
  const pale = '#f1dcc0'
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.fillStyle = red
  // forked tail, from the tail root
  ctx.beginPath()
  ctx.moveTo(cx + L * 0.78, cy)
  ctx.quadraticCurveTo(cx + L * 1.08, cy - H * 0.45, cx + L * 1.42, cy - H * 1.05)
  ctx.quadraticCurveTo(cx + L * 1.25, cy, cx + L * 1.42, cy + H * 1.05)
  ctx.quadraticCurveTo(cx + L * 1.08, cy + H * 0.45, cx + L * 0.78, cy)
  ctx.fill()
  // dorsal fin
  ctx.beginPath()
  ctx.moveTo(cx - L * 0.3, cy - H * 0.86)
  ctx.quadraticCurveTo(cx + L * 0.02, cy - H * 1.6, cx + L * 0.46, cy - H * 0.72)
  ctx.closePath()
  ctx.fill()
  // body: a blunt head (left) tapering into the tail root
  ctx.beginPath()
  ctx.moveTo(cx - L, cy + H * 0.06)
  ctx.bezierCurveTo(cx - L * 0.9, cy - H * 1.1, cx + L * 0.4, cy - H * 1.05, cx + L * 0.9, cy - H * 0.14)
  ctx.lineTo(cx + L * 0.9, cy + H * 0.14)
  ctx.bezierCurveTo(cx + L * 0.4, cy + H * 1.0, cx - L * 0.85, cy + H * 0.95, cx - L, cy + H * 0.06)
  ctx.fill()
  // the brush: a darker back, a pale belly
  ctx.globalAlpha = 0.55
  ctx.strokeStyle = dark
  ctx.lineWidth = H * 0.34
  ctx.beginPath()
  ctx.moveTo(cx - L * 0.62, cy - H * 0.5)
  ctx.quadraticCurveTo(cx, cy - H * 0.84, cx + L * 0.72, cy - H * 0.18)
  ctx.stroke()
  ctx.globalAlpha = 0.65
  ctx.strokeStyle = pale
  ctx.lineWidth = H * 0.24
  ctx.beginPath()
  ctx.moveTo(cx - L * 0.6, cy + H * 0.48)
  ctx.quadraticCurveTo(cx, cy + H * 0.74, cx + L * 0.56, cy + H * 0.3)
  ctx.stroke()
  ctx.globalAlpha = 1
  // the gill, and scale ticks across the flank
  ctx.strokeStyle = dark
  ctx.lineWidth = Math.max(4, H * 0.12)
  ctx.beginPath()
  ctx.arc(cx - L * 0.42, cy, H * 0.62, -1.0, 1.0)
  ctx.stroke()
  ctx.lineWidth = Math.max(3, H * 0.08)
  for (const [sx, sy] of [[-0.08, -0.22], [0.18, -0.26], [0.44, -0.1], [0.06, 0.16], [0.32, 0.14]] as const) {
    ctx.beginPath()
    ctx.arc(cx + L * sx, cy + H * sy, H * 0.22, -0.9, 0.9)
    ctx.stroke()
  }
  // the eye
  ctx.fillStyle = pale
  ctx.beginPath()
  ctx.arc(cx - L * 0.7, cy - H * 0.2, H * 0.21, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#1d1a17'
  ctx.beginPath()
  ctx.arc(cx - L * 0.74, cy - H * 0.2, H * 0.11, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

/** The deli's stamp on the bag, in red ink on white (the vertex colour tints the white to kraft): a fish in a ring. */
function drawBagStamp(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  ctx.save()
  ctx.translate(x + w / 2, y + h / 2)
  ctx.rotate(-0.06)
  ctx.strokeStyle = 'rgba(150, 30, 24, 0.85)'
  ctx.fillStyle = 'rgba(150, 30, 24, 0.85)'
  ctx.lineWidth = 3
  // the ring, a little uneven like a rubber stamp
  ctx.beginPath()
  ctx.ellipse(0, 0, w * 0.44, h * 0.4, 0, 0, Math.PI * 2)
  ctx.stroke()
  // the fish: a body, a tail, an eye left white
  ctx.beginPath()
  ctx.ellipse(-w * 0.05, 0, w * 0.2, h * 0.2, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.moveTo(w * 0.12, 0)
  ctx.lineTo(w * 0.27, -h * 0.2)
  ctx.lineTo(w * 0.24, 0)
  ctx.lineTo(w * 0.27, h * 0.2)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  ctx.arc(-w * 0.16, -h * 0.04, h * 0.05, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

export interface Scorecard {
  root: THREE.Group
  dispose(): void
}

/**
 * The paddle: the card's face shows the drawn region of the kit's canvas, its thin back and edges a flat card-stock
 * brown, on a wooden stick. The group origin is the stick's foot (it sits in the paw).
 */
export function createScorecard(kit: PropKit): Scorecard {
  const root = new THREE.Group()
  root.name = 'scorecard'
  const y0 = CARD.stick
  // the face, a hair in front of the back block
  const face = new THREE.PlaneGeometry(CARD.w, CARD.h).translate(0, y0 + CARD.h / 2, 0.0001)
  const fuv = face.getAttribute('uv') as THREE.BufferAttribute
  // canvas rows run down from v = 0: the card's top edge shows row 0
  for (let i = 0; i < fuv.count; i++) fuv.setY(i, (1 - fuv.getY(i)) * (FISH_ROWS / TEX))
  const back = new THREE.BoxGeometry(CARD.w + 0.006, CARD.h + 0.006, 0.004).translate(0, y0 + CARD.h / 2, -0.0025)
  const stick = new THREE.BoxGeometry(0.012, CARD.stick + 0.03, 0.008).translate(0, (CARD.stick + 0.03) / 2, -0.009)
  for (const g of [back, stick]) {
    const buv = g.getAttribute('uv') as THREE.BufferAttribute
    for (let i = 0; i < buv.count; i++) buv.setXY(i, WHITE_UV[0], WHITE_UV[1])
  }
  const parts = [face.toNonIndexed(), back.toNonIndexed(), stick.toNonIndexed()]
  face.dispose()
  back.dispose()
  stick.dispose()
  const n = parts.reduce((k, g) => k + g.getAttribute('position').count, 0)
  const cs = kit.colorSize
  const P = new Float32Array(n * 3)
  const N = new Float32Array(n * 3)
  const U = new Float32Array(n * 2)
  const C = new Float32Array(n * cs)
  let at = 0
  parts.forEach((g, gi) => {
    const p = g.getAttribute('position') as THREE.BufferAttribute
    const u = g.getAttribute('uv') as THREE.BufferAttribute
    const nm = g.getAttribute('normal') as THREE.BufferAttribute
    for (let i = 0; i < p.count; i++, at++) {
      P.set([p.getX(i), p.getY(i), p.getZ(i)], at * 3)
      N.set([nm.getX(i), nm.getY(i), nm.getZ(i)], at * 3)
      U.set([u.getX(i), u.getY(i)], at * 2)
      // the face shows the drawing as is; the back block is card stock, its edges a shade darker; the stick is wood
      const k = gi === 0 ? 1 : Math.abs(nm.getZ(i)) > 0.5 ? 1 : 0.75
      const base = gi === 2 ? STICK : CARD_BACK
      const c = gi === 0 ? [1, 1, 1] : [base.r * k, base.g * k, base.b * k]
      C.set(cs === 4 ? [...c, 1] : c, at * cs)
    }
    g.dispose()
  })
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3))
  geo.setAttribute('uv', new THREE.BufferAttribute(U, 2))
  geo.setAttribute('color', new THREE.BufferAttribute(C, cs))
  if (kit.normals) geo.setAttribute('normal', new THREE.BufferAttribute(N, 3))
  geo.computeBoundingSphere()
  const mesh = new THREE.Mesh(geo, kit.material)
  mesh.name = 'scorecard_card'
  root.add(mesh)
  root.visible = false
  return {
    root,
    dispose() {
      geo.dispose()
    },
  }
}
