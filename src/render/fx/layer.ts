// Impact effects layer (cycle 2 art review, art-9): every contact gets in-world comic punctuation.
//   counter slaps   → a yellow comic impact star (art 05) and a white cheek flash, plus a warm motion arc;
//                     the second counter bursts bigger than the first
//   strike on Mango → the same burst in Cash's cyan (who got hit reads at a glance), flash and motion lines
//   BIG SLAP        → a gold smear ribbon along Mango's paw path through the swing and the hit, a gold flash and
//                     18 gold sparks off the struck cheek (art 06)
//   Cash's swipe    → white motion lines along his paw path, also over the ducked Mango (art 04)
//   the duck        → dust and loose fur puffed off the hood; the box landing → cardboard dust out of the pile
//
// Timing: the director sends every contact as an audio cue at its exact sim time; port() decorates the audio port
// so each such cue also queues its effect (schedule.ts). update() spawns an effect when the shown sim time reaches
// it, at the contact point read from the cast at that moment (both fighters are frozen by the hit pause there, so
// the point does not depend on which frame it is read in). From then on an effect is a pure function of its age in
// show time (flipbook drawings, analytic ballistic sparks, seeded per effect), so it slows with the KO slow-mo and
// a capture seek, the anim lab and the instant replay render it the same way every time. Trails are drawn from
// the striking paws' recorded paths (history.ts), sampled at fixed show times.
//
// Faces stay readable: a star is placed where its disc clears all four eyes (it may sit on the struck cheek), and
// every trail point, spark and puff fades out over either cat's eyes and mouth, measured on screen each frame.
//
// Budget: two draws while anything plays (sprites, ribbons), none idle; fixed pools; nothing allocated per frame.
import * as THREE from 'three'
import { fx as T } from '../../tuning.ts'
import { FxQueue, FxRng, fxPort, fxSeed, type FxAudioPort, type FxEvent, type FxKind } from './schedule.ts'
import { PathHistory } from './history.ts'
import { HEAD_PROXY } from '../cat/headProxy.ts'
import { RIBBON_LINE, RIBBON_SMEAR, RibbonBatch, SpriteBatch, type SpriteWrite } from './batches.ts'
import { ATLAS_GRID, CELL, cellUv } from './atlas.ts'

/** What the layer reads from a cat: bone and socket positions (CatRig.worldPos) and its placement. */
export interface FxActor {
  readonly rig: { worldPos(name: string, out?: THREE.Vector3): THREE.Vector3 }
  readonly holder: THREE.Object3D
  /** World points of the head proxy (CatActor.headCloud: head, jaw, ears), for the stats' head boxes (probes). */
  headCloud?(): Float32Array | null
  readonly headCloudN?: number
  /** Each eye's aim against the direction to the lens (deg; CatActor.eyeLensDeg). */
  readonly eyeLensDeg?: { L: number; R: number }
}

/** A fighter's head proxy on screen (CSS px): its box, the box without the ears, and whether all of it is inside the frame. */
export interface FxHeadStat {
  x0: number
  x1: number
  y0: number
  y1: number
  w: number
  /** Width of the skull and jaw only (the ears' points left out). */
  wSkull: number
  inFrame: boolean
  /** Both forepaw sockets (CSS px). */
  paws: { L: { x: number; y: number }; R: { x: number; y: number } }
  /** The head bone's world position (m). */
  world: { x: number; y: number; z: number }
  /** Each eye's aim against the direction to the lens (deg). */
  eyeLens: { L: number; R: number } | null
  /** World positions (m) of the forepaw and cheek sockets, for contact checks. */
  sockets: Record<'pawL' | 'pawR' | 'cheekL' | 'cheekR', [number, number, number]>
}
/** A fighter's whole posed body on screen (CSS px) and whether all of it is inside the frame. */
export interface FxBodyStat {
  x0: number
  x1: number
  y0: number
  y1: number
  inFrame: boolean
  /** The same box without the tail (vertices led by a tail bone), the part the duel lens keeps whole. */
  core: { x0: number; x1: number; y0: number; y1: number; inFrame: boolean }
  /** Each foreleg's segments as posed (world m): upper arm, forearm, wrist to pad (no rubber arms: they never grow). */
  arm: { L: [number, number, number]; R: [number, number, number] }
}
export interface FxCast {
  readonly mango: FxActor
  readonly cash: FxActor
}
/**
 * V2: Cash's warning as the director reports it (show ms). The trail draws where his paw will go, from the cocked paw
 * along the swipe's own arc to Mango's near cheek, from `from` until `until` (the swipe leaves, Mango ducks or the
 * round ends; Infinity while the lesson's warning waits).
 */
export interface FxWarn {
  readonly from: number
  readonly until: number
  readonly swipe: 1 | 2
}

/** The director's sim → show time map (KO slow-mo), and (V2) the warning on screen. */
export interface FxClock {
  show(simT: number): number
  warn?(): FxWarn | null
}

export interface FxOptions {
  /** Atlas texture (createFxAtlasTexture); null draws untextured quads (node tests). */
  texture?: THREE.Texture | null
  /** Reduced motion, read every frame (the HUD toggle can flip it mid-round). */
  reducedMotion?: () => boolean
  /** Renderer, for stats (program count, canvas size). */
  renderer?: THREE.WebGLRenderer | null
}

/**
 * A star's disc on screen (CSS px), how far the nearest eye's centre sits outside its drawn edge (negative: inside) and
 * the opacity it is drawn at.
 */
export interface FxStarStat {
  kind: FxKind
  n: number
  age: number
  x: number
  y: number
  r: number
  clear: number
  alpha: number
}

type Look = 'star' | 'flash' | 'burst' | 'sparks' | 'duckDust' | 'boxDust' | 'puff'
type TrailStyle = 'smear' | 'cash' | 'mango'

/** Per-particle randoms: up to 20 particles x 8 values. */
const PARTICLE_VALUES = 8
const MAX_PARTICLES = 20
/** Dust particle kinds (rnd slot 5). */
const PUFF = 0
const FUR = 1
const GROUND = 2
/** The blocked puff's particles (rnd slot 5): a grey puff, Mango's orange fur, Cash's white. */
const FUR_ORANGE = 1
const FUR_WHITE = 2
/** Star placement search: turns off the preferred line (degrees) and shrink steps. */
const TURNS = [0, 20, -20, 40, -40, 60, -60, 85, -85, 115, -115, 150, -150, 180] as const
const SHRINK = [1, 0.88, 0.76] as const
/** The drawn star fills this share of its sprite (atlas art). */
const STAR_FILL = 0.87

interface Effect {
  live: boolean
  look: Look
  kind: FxKind
  /** Sim time of the cue, show time it was born, counter number. */
  t: number
  birth: number
  n: number
  /** Share of the frame width (stars, flashes). */
  frac: number
  /** 0: Mango's hit (yellow), 1: Cash's hit (cyan). */
  cyan: number
  /** Stars: the placement's shrink factor. */
  sf: number
  tilt: number
  count: number
  life: number
  readonly anchor: THREE.Vector3
  /** Stars: the burst's offset from the contact on screen (frame widths). Sparks: the spray axis (world). */
  readonly dir: THREE.Vector3
  /** Stars: the outward drift direction on screen. Dust: the flat screen-right axis (world). */
  readonly ax: THREE.Vector3
  /** Dust: the flat axis toward the lens (world). */
  readonly az: THREE.Vector3
  readonly rnd: Float32Array
}

interface Trail {
  live: boolean
  style: TrailStyle
  /** Whose paw: 0 Mango's right (socket_paw_R), 1 Cash's left (socket_paw_L). */
  who: 0 | 1
  /** Show-time window of the path drawn. */
  from: number
  until: number
  fadeMs: number
  lenMs: number
  lifeMs: number
  lo: number
  hi: number
  /** Longest stretch drawn on screen (frame widths; Infinity: the smear). */
  maxFrac: number
  /** The finisher swing, released and waiting for its contact or whiff (closes by itself at until). */
  open: boolean
  /** Offset direction sign, fixed when the trail is first drawn (lines stay on one side of the path). */
  sign: number
}

const lin = (hex: string): THREE.Color => new THREE.Color(hex)
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
const DEG = Math.PI / 180
const MAX_STAR_SCALE = Math.max(...T.star.scale)

export class ImpactFx {
  readonly group = new THREE.Group()
  readonly sprites: SpriteBatch
  readonly ribbons: RibbonBatch
  readonly queue = new FxQueue()
  private readonly scene: THREE.Object3D
  private readonly camera: THREE.PerspectiveCamera
  private readonly cast: FxCast
  private readonly opts: FxOptions
  private readonly effects: Effect[] = []
  private readonly trails: Trail[] = []
  /** Mango's striking (right) paw and Cash's striking (left) paw, by show time. */
  private readonly paths: [PathHistory, PathHistory]
  private lastSim = Number.NaN
  private lastShow = Number.NaN
  private clock: FxClock | null = null
  /** V2: the warning this frame (drawn as the swipe trail), or null. */
  private warnNow: FxWarn | null = null
  /** The warning stroke's ends at its last live frame (it fades in place). */
  private readonly warnP0 = new THREE.Vector3()
  private readonly warnGoal = new THREE.Vector3()
  private warnLatched = false
  private warnFrom = Number.NaN
  private showNow = 0
  private reduced = false
  private spawned = 0
  // camera this frame: basis, frame width per metre of depth, half the frame height (frame widths)
  private readonly camPos = new THREE.Vector3()
  private readonly camRight = new THREE.Vector3()
  private readonly camUp = new THREE.Vector3()
  private readonly camFwd = new THREE.Vector3()
  private fw1 = 1
  private halfH = 1
  /**
   * Both faces on screen this frame, in frame widths from the centre (y up): per cat (Mango, Cash) eye L, eye R and
   * mouth (x, y), then metres → frame widths at the face (0: behind the lens).
   */
  private readonly faces = new Float32Array(14)
  private facesAt = Number.NaN
  /** toScreen() result. */
  private readonly sc = { x: 0, y: 0 }
  // scratch (no allocation per frame)
  private readonly sw: SpriteWrite = { x: 0, y: 0, z: 0, hw: 0, hh: 0, angle: 0, cell: 0, r: 1, g: 1, b: 1, a: 1, over: 1 }
  private readonly v1 = new THREE.Vector3()
  private readonly v2 = new THREE.Vector3()
  private readonly v3 = new THREE.Vector3()
  private readonly v4 = new THREE.Vector3()
  private readonly c1 = new THREE.Color()
  private readonly bounds = new THREE.Box3()
  private readonly pts: Float32Array
  private readonly sides: Float32Array
  private readonly uvTable: Array<readonly [number, number, number]>
  private readonly col: Record<keyof typeof T.colors, THREE.Color>
  private readonly drainFn = (e: FxEvent): void => this.spawn(e)
  /** Reseeded per effect from its cue (fxSeed): the same contact always draws the same particles. */
  private readonly rng = new FxRng(0)
  private readonly placed = { x: 0, y: 0, z: 0, hw: 0, drawing: 0, sx: 0, sy: 0, r: 0 }
  /** Sprites drawn this frame by kind (probes). */
  private readonly drawn = { stars: 0, flashes: 0, sparks: 0, dust: 0 }

  constructor(scene: THREE.Object3D, camera: THREE.PerspectiveCamera, cast: FxCast, opts: FxOptions = {}) {
    this.scene = scene
    this.camera = camera
    this.cast = cast
    this.opts = opts
    const C = T.capacity
    const cells = ATLAS_GRID * ATLAS_GRID
    const r = { u: 0, v: 0, d: 0 }
    this.uvTable = []
    for (let c = 0; c < cells; c++) {
      cellUv(c, r)
      this.uvTable.push([r.u, r.v, r.d] as const)
    }
    this.col = Object.fromEntries(Object.entries(T.colors).map(([k, v]) => [k, lin(v)])) as Record<keyof typeof T.colors, THREE.Color>
    this.sprites = new SpriteBatch(C.sprites, opts.texture ?? null, (c) => this.uvTable[c] ?? this.uvTable[0]!)
    this.ribbons = new RibbonBatch(C.ribbons, C.ribbonPoints, this.col.goldHot)
    this.pts = new Float32Array(C.ribbonPoints * 4)
    this.sides = new Float32Array(C.ribbonPoints * 3)
    this.paths = [new PathHistory(C.history), new PathHistory(C.history)]
    for (let i = 0; i < C.effects; i++)
      this.effects.push({
        live: false,
        look: 'star',
        kind: 'counter',
        t: 0,
        birth: 0,
        n: 0,
        frac: 0,
        cyan: 0,
        sf: 1,
        tilt: 0,
        count: 0,
        life: 0,
        anchor: new THREE.Vector3(),
        dir: new THREE.Vector3(),
        ax: new THREE.Vector3(),
        az: new THREE.Vector3(),
        rnd: new Float32Array(MAX_PARTICLES * PARTICLE_VALUES),
      })
    for (let i = 0; i < 6; i++) this.trails.push({ live: false, style: 'cash', who: 1, from: 0, until: 0, fadeMs: 0, lenMs: 0, lifeMs: 0, lo: 0, hi: 1, maxFrac: Infinity, open: false, sign: 0 })
    this.group.name = 'fx'
    this.group.add(this.ribbons.mesh, this.sprites.mesh)
    scene.add(this.group)
  }

  /** Decorate the director's audio port (see schedule.ts fxPort): calls pass through unchanged, contacts queue effects. */
  port(inner: FxAudioPort | null): FxAudioPort {
    return fxPort(inner, { cue: (kind, t, n) => this.queue.push(kind, t, n) })
  }

  /**
   * Advance to the shown sim time (call after every director update, with the director as the clock): record the
   * striking paws, spawn effects that are due, and rebuild both batches for this frame.
   */
  update(simNow: number, clock: FxClock): void {
    this.clock = clock
    const showNow = clock.show(simNow)
    if (!Number.isNaN(this.lastSim)) {
      if (simNow < this.lastSim - 1) {
        // a replay restarts the round in the past: what was on screen belongs to the other timeline, and so does
        // anything still queued for that timeline's future (the new timeline's cues all lie before it)
        this.queue.dropAfter(this.lastSim)
        this.clearLive()
      }
      // a silent catch-up jumped ahead: the paths have a hole
      else if (showNow - this.lastShow > 400) for (const p of this.paths) p.clear()
    }
    this.lastSim = simNow
    this.lastShow = showNow
    this.showNow = showNow
    this.reduced = this.opts.reducedMotion?.() ?? false
    this.warnNow = clock.warn?.() ?? null
    this.facesAt = Number.NaN
    this.cameraBasis()
    this.record(showNow)
    this.queue.drain(simNow, this.drainFn)
    this.draw()
  }

  /** Drop everything on screen and every recorded path (queued effects stay: they belong to the new timeline). */
  clearLive(): void {
    for (const e of this.effects) e.live = false
    for (const t of this.trails) t.live = false
    for (const p of this.paths) p.clear()
  }

  /** Probe: live counts, draws this frame, and (with a renderer) the program count and the stars' screen discs. */
  stats(): {
    effects: number
    trails: number
    sprites: number
    ribbons: number
    draws: number
    queued: number
    spawned: number
    programs: number | null
    drawn: { stars: number; flashes: number; sparks: number; dust: number }
    stars: FxStarStat[]
    eyes: { mango: Array<{ x: number; y: number }>; cash: Array<{ x: number; y: number }> } | null
    heads: { mango: FxHeadStat | null; cash: FxHeadStat | null } | null
    /** Each fighter's whole posed body on screen (CSS px: skinned vertices, every 3rd) and the camera now (V3 framing probe). */
    bodies: { mango: FxBodyStat; cash: FxBodyStat } | null
    camera: { pos: [number, number, number]; fov: number }
  } {
    const el = this.opts.renderer?.domElement
    const w = el?.clientWidth ?? 0
    const h = el?.clientHeight ?? 0
    this.cameraBasis()
    this.ensureFaces()
    // frame widths (y up, from the centre) → CSS px
    const px = (x: number, y: number): { x: number; y: number } => ({ x: Math.round((0.5 + x) * w * 10) / 10, y: Math.round((h / 2 - y * w) * 10) / 10 })
    const f = this.faces
    const stars: FxStarStat[] = []
    if (w > 0)
      for (const e of this.effects) {
        if (!e.live || e.look !== 'star') continue
        const s = this.starPlacement(e)
        if (!s) continue
        const r = s.r * STAR_FILL
        let clear = Infinity
        for (let c = 0; c < 2; c++) {
          const b = c * 7
          if (!(f[b + 6]! > 0)) continue
          clear = Math.min(clear, Math.hypot(s.sx - f[b]!, s.sy - f[b + 1]!) - r, Math.hypot(s.sx - f[b + 2]!, s.sy - f[b + 3]!) - r)
        }
        const c = px(s.sx, s.sy)
        const alpha = (T.star.opacity[s.drawing] ?? 1) * this.starFade(s.sx, s.sy, s.r)
        stars.push({ kind: e.kind, n: e.n, age: Math.round(this.showNow - e.birth), x: c.x, y: c.y, r: Math.round(r * w * 10) / 10, clear: Math.round(clear * w * 10) / 10, alpha: Math.round(alpha * 100) / 100 })
      }
    const eyes = w > 0 ? { mango: [px(f[0]!, f[1]!), px(f[2]!, f[3]!)], cash: [px(f[7]!, f[8]!), px(f[9]!, f[10]!)] } : null
    return {
      effects: this.effects.filter((e) => e.live).length,
      trails: this.trails.filter((t) => t.live).length,
      sprites: this.sprites.count,
      ribbons: this.ribbons.count,
      draws: (this.sprites.mesh.visible ? 1 : 0) + (this.ribbons.mesh.visible ? 1 : 0),
      queued: this.queue.size,
      spawned: this.spawned,
      programs: this.opts.renderer ? this.opts.renderer.info.programs?.length ?? null : null,
      drawn: { ...this.drawn },
      stars,
      eyes,
      heads: w > 0 ? { mango: this.headStat('mango', w, h), cash: this.headStat('cash', w, h) } : null,
      bodies: w > 0 ? { mango: this.bodyStat('mango', w, h), cash: this.bodyStat('cash', w, h) } : null,
      camera: { pos: [this.camPos.x, this.camPos.y, this.camPos.z].map((v) => Math.round(v * 1000) / 1000) as [number, number, number], fov: Math.round(this.camera.fov * 100) / 100 },
    }
  }

  /** The posed body's screen box (CSS px) from its skinned vertices (every 3rd; stats only). */
  private bodyStat(who: 'mango' | 'cash', w: number, h: number): FxBodyStat {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
    let c0 = Infinity, c1 = -Infinity, d0 = Infinity, d1 = -Infinity
    const v = this.v4
    this.cast[who].holder.traverse((o) => {
      const m = o as THREE.SkinnedMesh
      if (!m.isSkinnedMesh || !m.visible) return
      const n = m.geometry.attributes.position?.count ?? 0
      const si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight
      const bones = m.skeleton?.bones
      for (let i = 0; i < n; i += 3) {
        m.getVertexPosition(i, v)
        v.applyMatrix4(m.matrixWorld)
        if (this.toScreen(v.x, v.y, v.z) <= 0.02) continue
        const x = (0.5 + this.sc.x) * w
        const y = h / 2 - this.sc.y * w
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y)
        // the vertex's leading bone: a tail-led vertex stays out of the core box
        let lead = 0
        if (si && sw && bones) for (let k = 1; k < 4; k++) if (sw.getComponent(i, k) > sw.getComponent(i, lead)) lead = k
        const bone = si && bones ? bones[si.getComponent(i, lead)] : undefined
        if (bone?.name.startsWith('tail')) continue
        c0 = Math.min(c0, x); c1 = Math.max(c1, x); d0 = Math.min(d0, y); d1 = Math.max(d1, y)
      }
    })
    const r = (q: number): number => Math.round(q * 10) / 10
    const core = { x0: r(c0), x1: r(c1), y0: r(d0), y1: r(d1), inFrame: c0 >= 0 && c1 <= w && d0 >= 0 && d1 <= h }
    // the forelegs' segment lengths as posed (world m): shoulder to elbow, elbow to wrist, wrist to the pad contact
    const rig = this.cast[who].rig
    const seg = (a: string, b: string): number => Math.round(rig.worldPos(a, this.v1).distanceTo(rig.worldPos(b, this.v4)) * 1e5) / 1e5
    const arm = (s: 'L' | 'R'): [number, number, number] => [seg(`upperarm_${s}`, `forearm_${s}`), seg(`forearm_${s}`, `paw_${s}`), seg(`paw_${s}`, `socket_paw_${s}`)]
    return { x0: r(x0), x1: r(x1), y0: r(y0), y1: r(y1), inFrame: x0 >= 0 && x1 <= w && y0 >= 0 && y1 <= h, core, arm: { L: arm('L'), R: arm('R') } }
  }

  /** The head proxy's screen box (CSS px) for one fighter, from its current bone matrices (stats only). */
  private headStat(who: 'mango' | 'cash', w: number, h: number): FxHeadStat | null {
    const a = this.cast[who]
    const pts = a.headCloud?.()
    const n = a.headCloudN ?? 0
    if (!pts || n === 0) return null
    const p = HEAD_PROXY[who]
    const skullN = (p.head.length + p.jaw.length) / 3
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, s0 = Infinity, s1 = -Infinity
    let inFrame = true
    for (let i = 0; i < n; i++) {
      const d = this.toScreen(pts[i * 3]!, pts[i * 3 + 1]!, pts[i * 3 + 2]!)
      const x = (0.5 + this.sc.x) * w
      const y = h / 2 - this.sc.y * w
      if (d <= 0.02 || x < 0 || x > w || y < 0 || y > h) inFrame = false
      x0 = Math.min(x0, x)
      x1 = Math.max(x1, x)
      y0 = Math.min(y0, y)
      y1 = Math.max(y1, y)
      if (i < skullN) {
        s0 = Math.min(s0, x)
        s1 = Math.max(s1, x)
      }
    }
    const r = (v: number): number => Math.round(v * 10) / 10
    const paw = (side: 'L' | 'R'): { x: number; y: number } => {
      const q = a.rig.worldPos(`socket_paw_${side}`, this.v4)
      this.toScreen(q.x, q.y, q.z)
      return { x: r((0.5 + this.sc.x) * w), y: r(h / 2 - this.sc.y * w) }
    }
    const sock = (n: string): [number, number, number] => {
      const q = a.rig.worldPos(n, this.v4)
      return [Math.round(q.x * 1e4) / 1e4, Math.round(q.y * 1e4) / 1e4, Math.round(q.z * 1e4) / 1e4]
    }
    const sockets = { pawL: sock('socket_paw_L'), pawR: sock('socket_paw_R'), cheekL: sock('socket_cheek_L'), cheekR: sock('socket_cheek_R') }
    const hw = a.rig.worldPos('head', this.v4)
    const m = (v: number): number => Math.round(v * 1000) / 1000
    const world = { x: m(hw.x), y: m(hw.y), z: m(hw.z) }
    return { x0: r(x0), x1: r(x1), y0: r(y0), y1: r(y1), w: r(x1 - x0), wSkull: r(s1 - s0), inFrame, paws: { L: paw('L'), R: paw('R') }, world, sockets, eyeLens: a.eyeLensDeg ? { L: r(a.eyeLensDeg.L), R: r(a.eyeLensDeg.R) } : null }
  }

  dispose(): void {
    this.group.removeFromParent()
    this.sprites.dispose()
    this.ribbons.dispose()
    this.opts.texture?.dispose()
  }

  // ── recording ────────────────────────────────────────────────────────────
  private record(showNow: number): void {
    const m = this.cast.mango.rig.worldPos('socket_paw_R', this.v1)
    this.paths[0].push(showNow, m.x, m.y, m.z)
    const c = this.cast.cash.rig.worldPos('socket_paw_L', this.v1)
    this.paths[1].push(showNow, c.x, c.y, c.z)
  }

  // ── screen space ─────────────────────────────────────────────────────────
  private cameraBasis(): void {
    const cam = this.camera
    cam.updateMatrixWorld()
    const e = cam.matrixWorld.elements
    this.camRight.set(e[0]!, e[1]!, e[2]!).normalize()
    this.camUp.set(e[4]!, e[5]!, e[6]!).normalize()
    this.camFwd.set(-e[8]!, -e[9]!, -e[10]!).normalize()
    this.camPos.set(e[12]!, e[13]!, e[14]!)
    const aspect = Math.max(1e-3, cam.aspect)
    this.fw1 = (2 * Math.tan((cam.fov * DEG) / 2) * aspect) / Math.max(1e-6, cam.zoom)
    this.halfH = 0.5 / aspect
  }

  /** Screen position of (x, y, z) into this.sc, in frame widths from the frame centre (x right, y up); returns its view depth. */
  private toScreen(x: number, y: number, z: number): number {
    const dx = x - this.camPos.x
    const dy = y - this.camPos.y
    const dz = z - this.camPos.z
    const d = dx * this.camFwd.x + dy * this.camFwd.y + dz * this.camFwd.z
    const k = 1 / (Math.max(0.02, d) * this.fw1)
    this.sc.x = (dx * this.camRight.x + dy * this.camRight.y + dz * this.camRight.z) * k
    this.sc.y = (dx * this.camUp.x + dy * this.camUp.y + dz * this.camUp.z) * k
    return d
  }

  /** The world point at view depth d that shows at screen position (sx, sy) (frame widths). */
  private fromScreen(sx: number, sy: number, d: number, out: THREE.Vector3): THREE.Vector3 {
    const s = d * this.fw1
    return out
      .copy(this.camPos)
      .addScaledVector(this.camFwd, d)
      .addScaledVector(this.camRight, sx * s)
      .addScaledVector(this.camUp, sy * s)
  }

  /** Width of the frame (m) at view depth d. */
  private frameWidthAt(d: number): number {
    return Math.max(0.05, d) * this.fw1
  }

  private depth(p: THREE.Vector3): number {
    return (p.x - this.camPos.x) * this.camFwd.x + (p.y - this.camPos.y) * this.camFwd.y + (p.z - this.camPos.z) * this.camFwd.z
  }

  /** Pull p toward the lens by m metres (along the ray, so it keeps its place on screen); returns the depth ratio. */
  private pull(p: THREE.Vector3, m: number): number {
    const dx = this.camPos.x - p.x
    const dy = this.camPos.y - p.y
    const dz = this.camPos.z - p.z
    const l = Math.hypot(dx, dy, dz)
    if (l <= m + 0.05) return 1
    p.x += (dx / l) * m
    p.y += (dy / l) * m
    p.z += (dz / l) * m
    return (l - m) / l
  }

  /** Both cats' eyes and mouths on screen, once per update. */
  private ensureFaces(): void {
    if (this.facesAt === this.showNow) return
    this.facesAt = this.showNow
    const f = this.faces
    for (let c = 0; c < 2; c++) {
      const rig = (c === 0 ? this.cast.mango : this.cast.cash).rig
      const b = c * 7
      const l = rig.worldPos('eye_L', this.v4)
      const dl = this.toScreen(l.x, l.y, l.z)
      f[b] = this.sc.x
      f[b + 1] = this.sc.y
      const r = rig.worldPos('eye_R', this.v4)
      const dr = this.toScreen(r.x, r.y, r.z)
      f[b + 2] = this.sc.x
      f[b + 3] = this.sc.y
      const m = rig.worldPos('socket_mouth', this.v4)
      this.toScreen(m.x, m.y, m.z)
      f[b + 4] = this.sc.x
      f[b + 5] = this.sc.y
      const d = Math.min(dl, dr)
      f[b + 6] = d > 0.05 ? 1 / (d * this.fw1) : 0
    }
  }

  /**
   * Readability guard at screen point (sx, sy): 0 over either cat's eyes or mouth, 1 clear of them. pad is the
   * mark's own half width there (frame widths). wide: the whole face, eyes to muzzle and cheeks, is kept clear
   * (sparks: decoration frames a face, it never sits on one).
   */
  private guard(sx: number, sy: number, pad: number, wide = false): number {
    const G = T.guard
    const f = this.faces
    let g = 1
    for (let c = 0; c < 2; c++) {
      const b = c * 7
      const k = f[b + 6]!
      if (!(k > 0)) continue
      const e0 = G.eyeM * k + pad
      const e1 = e0 + G.featherM * k
      const m0 = G.mouthM * k + pad
      g = Math.min(
        g,
        smooth(e0, e1, Math.hypot(sx - f[b]!, sy - f[b + 1]!)),
        smooth(e0, e1, Math.hypot(sx - f[b + 2]!, sy - f[b + 3]!)),
        smooth(m0, m0 + G.featherM * k, Math.hypot(sx - f[b + 4]!, sy - f[b + 5]!)),
      )
      if (wide) {
        // the face's middle: halfway from between the eyes to the mouth
        const cx = (f[b]! + f[b + 2]!) / 4 + f[b + 4]! / 2
        const cy = (f[b + 1]! + f[b + 3]!) / 4 + f[b + 5]! / 2
        const r0 = G.faceM * k + pad
        g = Math.min(g, smooth(r0, r0 + G.featherM * k, Math.hypot(sx - cx, sy - cy)))
      }
      if (g <= 0) return 0
    }
    return g
  }

  // ── spawning ─────────────────────────────────────────────────────────────
  private slot(): Effect | null {
    for (const e of this.effects) if (!e.live) return e
    // pool full: recycle the oldest
    let old: Effect | null = null
    for (const e of this.effects) if (!old || e.birth < old.birth) old = e
    return old
  }

  private trailSlot(): Trail | null {
    for (const t of this.trails) if (!t.live) return t
    return null
  }

  private openTrail(style: TrailStyle, who: 0 | 1, from: number, until: number): Trail | null {
    const t = this.trailSlot()
    if (!t) return null
    t.live = true
    t.style = style
    t.who = who
    t.from = from
    t.until = until
    if (style === 'smear') {
      t.fadeMs = T.smear.lifeMs
      t.lenMs = T.smear.lenMs
      t.lifeMs = T.smear.lifeMs
      t.lo = T.smear.speedMs[0]
      t.hi = T.smear.speedMs[1]
      t.maxFrac = Infinity
    } else {
      const L = style === 'cash' ? T.lines.cash : T.lines.mango
      t.fadeMs = L.fadeMs
      t.lenMs = L.lenMs
      t.lifeMs = L.lifeMs
      t.lo = L.speedMs[0]
      t.hi = L.speedMs[1]
      t.maxFrac = L.maxFrac
    }
    t.open = false
    t.sign = 0
    return t
  }

  /** The open trail of a style (a released swing waiting for its contact), if any. */
  private openOf(style: TrailStyle): Trail | null {
    for (const t of this.trails) if (t.live && t.style === style && t.open) return t
    return null
  }

  private spawn(ev: FxEvent): void {
    const clock = this.clock
    if (!clock) return
    const birth = clock.show(ev.t)
    const { mango, cash } = this.cast
    this.spawned++
    switch (ev.kind) {
      case 'counter': {
        const frac = ev.n === 1 ? T.star.size.counter1 : ev.n === 2 ? T.star.size.counter2 : T.star.size.swat
        this.contactBurst(ev, birth, mango, 'socket_paw_R', cash, 1, 'socket_cheek_L', frac, 0)
        this.openTrail('mango', 0, birth - T.lines.mango.lenMs, birth + 8)
        break
      }
      case 'struck':
        this.contactBurst(ev, birth, cash, 'socket_paw_L', mango, 0, 'socket_cheek_R', T.star.size.struck, 1)
        this.openTrail('cash', 1, birth - T.lines.cash.lenMs, birth + 8)
        break
      case 'windup':
        break
      case 'release': {
        // the swing leaves now: the smear follows the paw from here (its speed gate keeps the slow parts clear). The
        // contact or the whiff confirms it; without either (a cancelled hold that expired) it stops on its own
        const open = this.openOf('smear')
        if (open) open.live = false
        const t = this.openTrail('smear', 0, birth, birth + T.smear.openMs)
        if (t) t.open = true
        break
      }
      case 'finisher': {
        // no release seen (an older director, or a port that never stops the windup): draw the swing from the path
        const s = this.openOf('smear') ?? this.openTrail('smear', 0, birth - 110, birth)
        if (s) {
          s.until = birth + T.smear.followMs
          s.open = false
        }
        this.finisherHit(ev, birth)
        break
      }
      case 'whiff': {
        // the finisher missed: no gold, the swing reads as a plain whoosh of warm lines
        const s = this.openOf('smear')
        if (s) s.live = false
        this.openTrail('mango', 0, birth - 60, birth + 120)
        break
      }
      case 'duck': {
        this.duckDust(ev, birth)
        // the swipe over the ducked head (it may have left before the dodge, or leaves on it): speed-gated lines
        this.extendCash(birth - 40, birth + 230)
        break
      }
      case 'swipe':
        this.extendCash(birth - 60, birth + 130)
        break
      case 'boxes':
        this.boxDust(ev, birth)
        break
      case 'blocked':
        this.blockedPuff(ev, birth)
        break
    }
  }

  private extendCash(from: number, until: number): void {
    for (const t of this.trails)
      if (t.live && t.style === 'cash' && t.until >= from - 1) {
        t.from = Math.min(t.from, from)
        t.until = Math.max(t.until, until)
        return
      }
    this.openTrail('cash', 1, from, until)
  }

  /** A slap or strike lands: impact star (placed clear of the eyes), cheek flash. */
  private contactBurst(ev: FxEvent, birth: number, attacker: FxActor, paw: string, victim: FxActor, v: 0 | 1, cheek: string, frac: number, cyan: number): void {
    const rng = this.rng.reseed(fxSeed(ev.kind, ev.t, ev.n))
    const c = victim.rig.worldPos(cheek, this.v2)
    const anchor = this.v3.copy(attacker.rig.worldPos(paw, this.v1)).lerp(c, 0.5)
    this.ensureFaces()
    const star = this.slot()
    if (star) {
      star.live = true
      star.look = 'star'
      star.kind = ev.kind
      star.t = ev.t
      star.birth = birth
      star.n = ev.n
      star.frac = frac
      star.cyan = cyan
      star.tilt = rng.range(-1, 1) * T.star.tiltDeg
      star.anchor.copy(anchor)
      this.placeStar(star, v)
    }
    if (!this.reduced) {
      const fl = this.slot()
      if (fl) {
        fl.live = true
        fl.look = 'flash'
        fl.kind = ev.kind
        fl.t = ev.t
        fl.birth = birth
        fl.n = ev.n
        fl.frac = T.flash.size * (ev.n === 2 ? 1.15 : 1)
        fl.anchor.copy(c)
      }
    }
  }

  /**
   * Where the star goes (once, at the contact): out from the contact toward the attacker's face, tipped up, as near
   * the contact as its disc allows while clearing all four eyes and most of both mouths through every drawing;
   * other directions cost more, and a smaller star is tried before giving up.
   */
  private placeStar(e: Effect, victim: 0 | 1): void {
    const S = T.star
    const f = this.faces
    this.toScreen(e.anchor.x, e.anchor.y, e.anchor.z)
    const cx = this.sc.x
    const cy = this.sc.y
    // toward the attacker's face (the gap between the two): the struck head recoils the other way, out from under it
    const vb = victim * 7
    const ab = (1 - victim) * 7
    let ux = (f[ab]! + f[ab + 2]! - f[vb]! - f[vb + 2]!) / 2
    let uy = (f[ab + 1]! + f[ab + 3]! - f[vb + 1]! - f[vb + 3]!) / 2
    const ul = Math.hypot(ux, uy)
    if (ul > 1e-6) {
      ux /= ul
      uy /= ul
    } else {
      ux = 0
      uy = 0
    }
    const base = Math.atan2(uy + S.upBias, ux)
    const driftMax = S.drift[S.drift.length - 1] ?? 0
    const sizeK = this.reduced ? T.reduced.size : 1
    for (const shrink of SHRINK) {
      const D = e.frac * MAX_STAR_SCALE * shrink * sizeK
      const R = 0.5 * D * S.coverK * STAR_FILL
      let best = Infinity
      let bx = 0
      let by = 0
      let bdx = 0
      let bdy = 0
      for (const turn of TURNS) {
        const penalty = (Math.abs(turn) / 90) * S.turnCost
        if (S.minAway + penalty >= best) continue
        const a = base + turn * DEG
        const dx = Math.cos(a)
        const dy = Math.sin(a)
        for (let o = S.minAway; o <= S.maxAway + 1e-6; o += 0.04) {
          if (o + penalty >= best) break
          const sx = cx + dx * o * D
          const sy = cy + dy * o * D
          if (!this.starClear(sx, sy, R) || !this.starClear(sx + dx * driftMax * D, sy + dy * driftMax * D, R)) continue
          best = o + penalty
          bx = sx - cx
          by = sy - cy
          bdx = dx
          bdy = dy
          break
        }
      }
      if (best < Infinity) {
        e.dir.set(bx, by, 0)
        e.ax.set(bdx, bdy, 0)
        e.sf = shrink
        return
      }
    }
    // nothing clears (faces fill the frame): the smallest star, as far out along the preferred line as allowed
    const shrink = SHRINK[SHRINK.length - 1]!
    const D = e.frac * MAX_STAR_SCALE * shrink * sizeK
    e.dir.set(Math.cos(base) * S.maxAway * D, Math.sin(base) * S.maxAway * D, 0)
    e.ax.set(Math.cos(base), Math.sin(base), 0)
    e.sf = shrink
  }

  /** A star disc of radius R at (sx, sy) clears every eye (by the guard radius) and most of each mouth, inside the frame. */
  private starClear(sx: number, sy: number, R: number): boolean {
    const f = this.faces
    for (let c = 0; c < 2; c++) {
      const b = c * 7
      const k = f[b + 6]!
      if (!(k > 0)) continue
      const r = R + T.guard.eyeM * k
      if (Math.hypot(sx - f[b]!, sy - f[b + 1]!) < r || Math.hypot(sx - f[b + 2]!, sy - f[b + 3]!) < r) return false
      if (Math.hypot(sx - f[b + 4]!, sy - f[b + 5]!) < R * T.star.mouthK) return false
    }
    const m = R * 0.75
    return Math.abs(sx) <= 0.5 - m && Math.abs(sy) <= this.halfH - m
  }

  /** BIG SLAP contact: gold flash and sparks sprayed up and out of the struck cheek. */
  private finisherHit(ev: FxEvent, birth: number): void {
    const { mango, cash } = this.cast
    const S = T.sparks
    const rng = this.rng.reseed(fxSeed(ev.kind, ev.t, ev.n))
    const a = mango.rig.worldPos('socket_paw_R', this.v1)
    const c = cash.rig.worldPos('socket_cheek_L', this.v2)
    const anchor = this.v3.copy(a).lerp(c, 0.5)
    // the swing's way: Mango's head toward Cash's (both frozen in the hit pause, so any frame reads the same)
    const swing = this.v4.copy(cash.rig.worldPos('head', this.v1)).sub(mango.rig.worldPos('head', this.v2))
    if (swing.lengthSq() < 1e-8) swing.copy(cash.holder.position).sub(mango.holder.position)
    if (swing.lengthSq() < 1e-8) swing.set(1, 0, 0)
    swing.normalize()
    if (!this.reduced) {
      const b = this.slot()
      if (b) {
        b.live = true
        b.look = 'burst'
        b.kind = ev.kind
        b.t = ev.t
        b.birth = birth
        b.n = 0
        b.frac = T.smear.flashSize
        b.anchor.copy(anchor)
      }
    }
    const s = this.slot()
    if (!s) return
    s.live = true
    s.look = 'sparks'
    s.kind = ev.kind
    s.t = ev.t
    s.birth = birth
    s.n = 0
    s.anchor.copy(anchor)
    // spray axis: out of the face along the head → cheek line, up, a little along the swing
    const head = cash.rig.worldPos('head', this.v1)
    const out = this.v2.subVectors(cash.rig.worldPos('socket_cheek_L', this.v2), head)
    if (out.lengthSq() < 1e-8) out.copy(swing).negate()
    out.normalize()
    const axis = s.dir
      .copy(out)
      .multiplyScalar(S.outK)
      .addScaledVector(swing, S.swingK)
    axis.y += S.upK
    axis.normalize()
    s.count = Math.min(MAX_PARTICLES, Math.round(S.count * (this.reduced ? T.reduced.sparks : 1)))
    // an orthonormal frame around the axis: the cone opens across it
    const side = this.v1.crossVectors(axis, this.camFwd)
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0)
    side.normalize()
    const across = this.v2.crossVectors(side, axis).normalize()
    let life = 0
    for (let i = 0; i < s.count; i++) {
      const o = i * PARTICLE_VALUES
      const yaw = rng.range(-1, 1) * S.spreadDeg * DEG
      const tip = rng.range(-1, 1) * S.depthK
      const sp = rng.range(S.speedMs[0], S.speedMs[1])
      const cyw = Math.cos(yaw)
      const syw = Math.sin(yaw)
      let vx = axis.x * cyw + side.x * syw + across.x * tip
      let vy = axis.y * cyw + side.y * syw + across.y * tip
      let vz = axis.z * cyw + side.z * syw + across.z * tip
      const vl = Math.hypot(vx, vy, vz) || 1
      vx /= vl
      vy /= vl
      vz /= vl
      const l = rng.range(S.lifeMs[0], S.lifeMs[1]) * (this.reduced ? T.reduced.life : 1)
      s.rnd[o] = vx * sp
      s.rnd[o + 1] = vy * sp
      s.rnd[o + 2] = vz * sp
      s.rnd[o + 3] = l
      s.rnd[o + 4] = rng.range(S.sizeM[0], S.sizeM[1]) * (this.reduced ? T.reduced.size : 1)
      // 0 streak, 1 twinkle, 2 speck
      s.rnd[o + 5] = i % 4 === 3 ? 1 : i % 4 === 1 ? 2 : 0
      s.rnd[o + 6] = rng.range(0, Math.PI)
      life = Math.max(life, l)
    }
    s.life = life
  }

  /** Dust out from the outer sides of Mango's front paws as his chest drops onto the hood, and loose fur. */
  private duckDust(ev: FxEvent, birth: number): void {
    const { mango } = this.cast
    const D = T.dust.duck
    const s = this.slot()
    if (!s) return
    const rng = this.rng.reseed(fxSeed(ev.kind, ev.t, ev.n))
    const l = mango.rig.worldPos('socket_paw_L', this.v1)
    const r = mango.rig.worldPos('socket_paw_R', this.v2)
    this.flatAxes(s)
    s.anchor.copy(l).lerp(r, 0.5)
    s.anchor.y = Math.min(l.y, r.y) - 0.005
    // the paws' half spread across the screen: the puffs start just outside them
    const half = Math.abs(this.v4.subVectors(l, r).dot(s.ax)) / 2
    this.beginDust(s, ev, birth, 'duckDust')
    const k = this.reduced ? T.reduced.dust : 1
    const puffs = Math.max(1, Math.round(D.count * k))
    const fur = Math.round(D.fur * k)
    let life = 0
    for (let i = 0; i < puffs + fur; i++) {
      const isFur = i >= puffs
      const side = i % 2 === 0 ? -1 : 1
      const ox = isFur ? rng.range(-half, half) : side * (half + rng.range(0.005, D.spreadM))
      const oz = isFur ? rng.range(0, 0.03) : rng.range(-0.02, 0.05)
      life = Math.max(life, this.dustParticle(s, i, rng, ox, oz, isFur ? FUR : PUFF, D.lifeMs, isFur ? 0.8 : 1))
    }
    s.count = puffs + fur
    s.life = life
  }

  /** Cardboard dust out of both ends of the open box's rim and from its bottom corners as Cash lands in it. */
  private boxDust(ev: FxEvent, birth: number): void {
    const D = T.dust.boxes
    const s = this.slot()
    if (!s) return
    const rng = this.rng.reseed(fxSeed(ev.kind, ev.t, ev.n))
    this.flatAxes(s)
    // the open box he lands in (the set's box_1, still at home at the landing); without the set, around Cash
    const box = this.scene.getObjectByName('box_1')
    let halfX: number
    let halfZ: number
    if (box) {
      const b = this.bounds.setFromObject(box)
      b.getCenter(s.anchor)
      s.anchor.y = b.min.y + D.rimK * (b.max.y - b.min.y)
      const hx = (b.max.x - b.min.x) / 2
      const hz = (b.max.z - b.min.z) / 2
      // the box's reach along the flat screen axes
      halfX = Math.abs(s.ax.x) * hx + Math.abs(s.ax.z) * hz
      halfZ = Math.abs(s.az.x) * hx + Math.abs(s.az.z) * hz
    } else {
      const p = this.cast.cash.rig.worldPos('pelvis', this.v1)
      s.anchor.set(p.x, p.y + D.rimUpM, p.z)
      halfX = D.fallbackHalfM[0]
      halfZ = D.fallbackHalfM[1]
    }
    this.beginDust(s, ev, birth, 'boxDust')
    const k = this.reduced ? T.reduced.dust : 1
    const rim = Math.max(1, Math.round(D.rim * k))
    const base = Math.max(1, Math.round(D.base * k))
    let life = 0
    for (let i = 0; i < rim + base; i++) {
      const ground = i >= rim
      const side = i % 2 === 0 ? -1 : 1
      let ox = side * halfX * (ground ? rng.range(D.baseM[0], D.baseM[1]) : rng.range(D.rimM[0], D.rimM[1]))
      const oz = halfZ * (ground ? rng.range(D.baseFwd[0], D.baseFwd[1]) : rng.range(0.2, 0.8))
      // a tight lens on the pile: bring a puff in until it starts inside the frame
      const y = ground ? D.groundY : s.anchor.y
      for (let k = 0; k < 8; k++) {
        this.toScreen(s.anchor.x + s.ax.x * ox + s.az.x * oz, y, s.anchor.z + s.ax.z * ox + s.az.z * oz)
        if (Math.abs(this.sc.x) <= 0.5 * D.inFrame) break
        ox *= 0.8
      }
      life = Math.max(life, this.dustParticle(s, i, rng, ox, oz, ground ? GROUND : PUFF, D.lifeMs, 1))
    }
    s.count = rim + base
    s.life = life
  }

  /** Dust axes, flat on the ground: screen right, and toward the lens. */
  private flatAxes(s: Effect): void {
    s.ax.copy(this.camRight).setY(0)
    if (s.ax.lengthSq() < 1e-6) s.ax.set(1, 0, 0)
    s.ax.normalize()
    s.az.copy(this.camFwd).negate().setY(0)
    if (s.az.lengthSq() < 1e-6) s.az.set(0, 0, 1)
    s.az.normalize()
  }

  /**
   * V2 clack (salvaged from the stopped fx track): a dull puff where Mango's paw meets Cash's raised one, out across
   * the screen, and fur loose from both paws. No star, no flash: clearly not a hit.
   */
  private blockedPuff(ev: FxEvent, birth: number): void {
    const { mango, cash } = this.cast
    const B = T.blocked
    const s = this.slot()
    if (!s) return
    const rng = this.rng.reseed(fxSeed(ev.kind, ev.t, ev.n))
    const a = mango.rig.worldPos('socket_paw_R', this.v1)
    const b = cash.rig.worldPos('socket_paw_L', this.v2)
    this.beginDust(s, ev, birth, 'puff')
    s.anchor.copy(a).lerp(b, 0.5)
    // the screen plane at the contact: the puff opens across it whatever the lens does later
    s.ax.copy(this.camRight)
    s.az.copy(this.camUp)
    const k = this.reduced ? T.reduced.dust : 1
    const puffs = Math.max(2, Math.round(B.count * k))
    const fur = Math.max(1, Math.round(B.fur * k))
    let life = 0
    for (let i = 0; i < puffs + fur; i++) {
      const o = i * PARTICLE_VALUES
      const isFur = i >= puffs
      // puffs ring the contact (a seeded turn each), fur drops off to either side
      const ang = isFur ? (i % 2 === 0 ? Math.PI * 0.85 : Math.PI * 0.15) + rng.range(-0.4, 0.4) : ((i + rng.range(-0.3, 0.3)) / puffs) * Math.PI * 2
      s.rnd[o] = Math.cos(ang)
      s.rnd[o + 1] = Math.sin(ang)
      s.rnd[o + 2] = rng.range(0.6, 1.2)
      const l = rng.range(B.lifeMs[0], B.lifeMs[1]) * (this.reduced ? T.reduced.life : 1) * (isFur ? 1.2 : 1)
      s.rnd[o + 3] = l
      s.rnd[o + 4] = rng.range(0.8, 1.2) * (this.reduced ? T.reduced.size : 1)
      s.rnd[o + 5] = isFur ? ((i - puffs) % 2 === 0 ? FUR_ORANGE : FUR_WHITE) : PUFF
      s.rnd[o + 6] = rng.range(0, Math.PI * 2)
      s.rnd[o + 7] = rng.next() < 0.5 ? 0 : 1
      life = Math.max(life, l)
    }
    s.count = puffs + fur
    s.life = life
  }

  /** The clack's puff: grey puffs out across the screen plane, fur loose from both paws drifting down. */
  private drawPuff(e: Effect): void {
    const age = this.showNow - e.birth
    if (age < 0) return
    if (age >= e.life) {
      e.live = false
      return
    }
    const B = T.blocked
    const o = this.sw
    const p = this.v1
    for (let i = 0; i < e.count; i++) {
      const b = i * PARTICLE_VALUES
      const life = e.rnd[b + 3]!
      if (age >= life) continue
      const u = age / life
      const grow = 1 - (1 - u) ** 3
      const kind = e.rnd[b + 5]!
      const fur = kind !== PUFF
      const out = B.spreadM * grow * e.rnd[b + 2]! * (fur ? 1.3 : 1)
      const fall = fur ? 0.03 * u * u : -0.008 * grow
      const dx = e.rnd[b]! * out
      const dy = e.rnd[b + 1]! * out - fall
      p.copy(e.anchor).addScaledVector(e.ax, dx).addScaledVector(e.az, dy)
      const ratio = this.pull(p, B.pullM)
      const sz = (fur ? 0.012 : B.sizeM[0] + (B.sizeM[1] - B.sizeM[0]) * grow) * e.rnd[b + 4]! * 0.5 * ratio
      const d = this.toScreen(p.x, p.y, p.z)
      if (d <= 0.05) continue
      const guard = this.guard(this.sc.x, this.sc.y, (sz * 0.7) / (d * this.fw1))
      if (guard <= 0.01) continue
      o.x = p.x
      o.y = p.y
      o.z = p.z
      o.hw = sz
      o.hh = sz
      o.angle = e.rnd[b + 6]! + (fur ? u * 3 : u * 0.5)
      o.cell = fur ? CELL.fur : e.rnd[b + 7]! > 0.5 ? CELL.dustB : CELL.dustA
      const c = kind === FUR_ORANGE ? this.col.fur : kind === FUR_WHITE ? this.col.furWhite : this.col.blockDust
      o.r = c.r
      o.g = c.g
      o.b = c.b
      const fadeIn = Math.min(1, age / 30)
      o.a = Math.min(1, B.opacity * fadeIn * (1 - u) ** 1.4 * (fur ? 1.25 : 1)) * guard
      o.over = 1
      this.put('dust')
    }
  }

  private beginDust(s: Effect, ev: FxEvent, birth: number, look: Look): void {
    s.live = true
    s.look = look
    s.kind = ev.kind
    s.t = ev.t
    s.birth = birth
    s.n = 0
  }

  /** One dust particle i: offsets on the flat axes, kind, seeded life, size, spin and drawing; returns its life. */
  private dustParticle(s: Effect, i: number, rng: FxRng, ox: number, oz: number, kind: number, lifeMs: readonly [number, number], lifeK: number): number {
    const o = i * PARTICLE_VALUES
    s.rnd[o] = ox
    s.rnd[o + 1] = oz
    s.rnd[o + 2] = rng.range(0.7, 1.3)
    const l = rng.range(lifeMs[0], lifeMs[1]) * (this.reduced ? T.reduced.life : 1) * lifeK
    s.rnd[o + 3] = l
    s.rnd[o + 4] = rng.range(0.8, 1.2) * (this.reduced ? T.reduced.size : 1)
    s.rnd[o + 5] = kind
    s.rnd[o + 6] = rng.range(0, Math.PI * 2)
    s.rnd[o + 7] = rng.next() < 0.5 ? 0 : 1
    return l
  }

  // ── drawing ──────────────────────────────────────────────────────────────
  private draw(): void {
    const sb = this.sprites
    const rb = this.ribbons
    let any = false
    for (const e of this.effects) any ||= e.live
    for (const t of this.trails) any ||= t.live
    const w = this.warnNow
    const warn = w !== null && this.showNow >= w.from && this.showNow <= w.until + T.warn.fadeMs
    sb.begin()
    rb.begin()
    if (warn) {
      this.ensureFaces()
      this.drawWarn(w)
    }
    const n = this.drawn
    n.stars = n.flashes = n.sparks = n.dust = 0
    if (any) {
      this.ensureFaces()
      for (const e of this.effects) {
        if (!e.live) continue
        switch (e.look) {
          case 'star':
            this.drawStar(e)
            break
          case 'flash':
          case 'burst':
            this.drawFlash(e)
            break
          case 'sparks':
            this.drawSparks(e)
            break
          case 'duckDust':
          case 'boxDust':
            this.drawDust(e)
            break
          case 'puff':
            this.drawPuff(e)
            break
        }
      }
      for (const t of this.trails) if (t.live) this.drawTrail(t)
    }
    sb.end()
    rb.end()
  }

  /** Queue the scratch sprite, counted by kind. */
  private put(kind: keyof ImpactFx['drawn']): void {
    const before = this.sprites.count
    this.sprites.add(this.sw)
    if (this.sprites.count > before) this.drawn[kind]++
  }

  /** Where a star is drawn this frame (null before it is born and once its last drawing is over). */
  private starPlacement(e: Effect): { x: number; y: number; z: number; hw: number; drawing: number; sx: number; sy: number; r: number } | null {
    const age = this.showNow - e.birth
    if (age < 0) return null
    const S = T.star
    const ms = this.reduced ? S.frameMs * 0.85 : S.frameMs
    const first = this.reduced ? 1 : 0
    const f = Math.floor(age / ms)
    if (f >= 4 - first) return null
    const drawing = first + f
    const d = this.toScreen(e.anchor.x, e.anchor.y, e.anchor.z)
    if (d <= 0.1) return null
    const sizeK = this.reduced ? T.reduced.size : 1
    // the burst blows outward from the face drawing by drawing
    const D = e.frac * MAX_STAR_SCALE * e.sf * sizeK
    const drift = (S.drift[drawing] ?? 0) * D
    const sx = this.sc.x + e.dir.x + e.ax.x * drift
    const sy = this.sc.y + e.dir.y + e.ax.y * drift
    const dp = Math.max(0.1, d - S.pullM)
    const p = this.fromScreen(sx, sy, dp, this.v1)
    const r = 0.5 * e.frac * (S.scale[drawing] ?? 1) * e.sf * sizeK
    const o = this.placed
    o.x = p.x
    o.y = p.y
    o.z = p.z
    o.hw = r * dp * this.fw1
    o.drawing = drawing
    o.sx = sx
    o.sy = sy
    o.r = r
    return o
  }

  /**
   * A star is placed clear of the eyes; if a face moves into it after all, it gives way: whole while the eye is
   * outside its drawn disc, gone once the eye's centre is a tenth inside the edge (sprite half width r, frame widths).
   */
  private starFade(sx: number, sy: number, r: number): number {
    const f = this.faces
    const vis = r * STAR_FILL
    let g = 1
    for (let c = 0; c < 2; c++) {
      const b = c * 7
      const k = f[b + 6]!
      if (!(k > 0)) continue
      const a = 0.9 * vis
      const z = vis + T.guard.eyeCoreM * k
      g = Math.min(g, smooth(a, z, Math.hypot(sx - f[b]!, sy - f[b + 1]!)), smooth(a, z, Math.hypot(sx - f[b + 2]!, sy - f[b + 3]!)))
    }
    return g
  }

  private drawStar(e: Effect): void {
    const s = this.starPlacement(e)
    if (!s) {
      if (this.showNow - e.birth >= 0) e.live = false
      return
    }
    const g = this.starFade(s.sx, s.sy, s.r)
    const o = this.sw
    o.x = s.x
    o.y = s.y
    o.z = s.z
    o.hw = s.hw
    o.hh = s.hw
    o.angle = (e.tilt + (this.reduced ? 0 : s.drawing * T.star.spinDeg)) * DEG
    o.cell = (e.cyan ? CELL.starCyan : CELL.star) + s.drawing
    o.r = 1
    o.g = 1
    o.b = 1
    o.a = (T.star.opacity[s.drawing] ?? 1) * g
    o.over = 1
    this.put('stars')
  }

  private drawFlash(e: Effect): void {
    const age = this.showNow - e.birth
    const burst = e.look === 'burst'
    const ms = burst ? T.smear.flashMs : T.flash.ms
    if (age < 0) return
    if (age >= ms) {
      e.live = false
      return
    }
    const k = 1 - age / ms
    const p = this.v1.copy(e.anchor)
    this.pull(p, T.flash.pullM)
    const w = e.frac * this.frameWidthAt(this.depth(p)) * (burst ? 0.85 + 0.3 * (1 - k) : 1)
    const o = this.sw
    o.x = p.x
    o.y = p.y
    o.z = p.z
    o.hw = w / 2
    o.hh = w / 2
    o.angle = 0
    o.cell = burst ? CELL.burst : CELL.flash
    const c = burst ? this.col.goldHot : this.col.core
    o.r = c.r
    o.g = c.g
    o.b = c.b
    o.a = (burst ? 1 : T.flash.opacity) * k * k
    o.over = 0
    this.put('flashes')
  }

  private drawSparks(e: Effect): void {
    const age = this.showNow - e.birth
    if (age < 0) return
    if (age >= e.life) {
      e.live = false
      return
    }
    const S = T.sparks
    const ts = age / 1000
    const kd = S.drag
    const damp = (1 - Math.exp(-kd * ts)) / kd
    const vk = Math.exp(-kd * ts)
    const g = S.gravityMs2
    const o = this.sw
    const hot = this.col.sparkHot
    const gold = this.col.spark
    const ember = this.col.ember
    const c = this.c1
    for (let i = 0; i < e.count; i++) {
      const b = i * PARTICLE_VALUES
      const life = e.rnd[b + 3]!
      if (age >= life) continue
      const vx = e.rnd[b]!
      const vy = e.rnd[b + 1]!
      const vz = e.rnd[b + 2]!
      o.x = e.anchor.x + vx * damp
      o.y = e.anchor.y + vy * damp - 0.5 * g * ts * ts
      o.z = e.anchor.z + vz * damp
      const d = this.toScreen(o.x, o.y, o.z)
      if (d <= 0.05) continue
      const size = e.rnd[b + 4]!
      const kind = e.rnd[b + 5]!
      const reach = kind === 1 ? size * 1.6 : size
      const guard = this.guard(this.sc.x, this.sc.y, reach / (d * this.fw1), true)
      if (guard <= 0.01) continue
      // velocity now, on screen: the streak lies along it
      const wx = vx * vk
      const wy = vy * vk - g * ts
      const wz = vz * vk
      const sx = wx * this.camRight.x + wy * this.camRight.y + wz * this.camRight.z
      const sy = wx * this.camUp.x + wy * this.camUp.y + wz * this.camUp.z
      const sp = Math.hypot(sx, sy)
      const u = age / life
      if (kind === 1) {
        o.hw = size * 1.6
        o.hh = size * 1.6
        o.angle = e.rnd[b + 6]! + age * 0.004
        o.cell = CELL.twinkle
      } else if (kind === 2) {
        o.hw = size * 0.7
        o.hh = size * 0.7
        o.angle = 0
        o.cell = CELL.spark
      } else {
        o.hw = size + (sp * S.streakMs) / 2000
        o.hh = size * 0.55
        o.angle = Math.atan2(sy, sx)
        o.cell = CELL.spark
      }
      // hot gold → deep gold → ember
      c.copy(hot).lerp(gold, Math.min(1, u * 2.2))
      if (u > 0.55) c.lerp(ember, (u - 0.55) / 0.45)
      o.r = c.r
      o.g = c.g
      o.b = c.b
      o.a = (1 - u * u) * guard
      o.over = 0
      this.put('sparks')
    }
  }

  private drawDust(e: Effect): void {
    const age = this.showNow - e.birth
    if (age < 0) return
    if (age >= e.life) {
      e.live = false
      return
    }
    const box = e.look === 'boxDust'
    const D = box ? T.dust.boxes : T.dust.duck
    const o = this.sw
    const p = this.v1
    for (let i = 0; i < e.count; i++) {
      const b = i * PARTICLE_VALUES
      const life = e.rnd[b + 3]!
      if (age >= life) continue
      const u = age / life
      const grow = 1 - (1 - u) ** 3
      const kind = e.rnd[b + 5]!
      const fur = kind === FUR
      const ground = kind === GROUND
      const ox = e.rnd[b]!
      const oz = e.rnd[b + 1]!
      const k = e.rnd[b + 2]!
      // out to the side it started on, up (fur floats higher, ground puffs roll along the ground)
      const x = ox + Math.sign(ox) * D.driftM * grow * k * (fur ? 0.3 : 1)
      const rise = D.riseM * grow * k * (fur ? 1.8 : ground ? 0.35 : 1)
      p.set(e.anchor.x + e.ax.x * x + e.az.x * oz, (ground ? T.dust.boxes.groundY : e.anchor.y) + rise + (fur ? 0.012 : 0), e.anchor.z + e.ax.z * x + e.az.z * oz)
      const ratio = this.pull(p, D.pullM)
      const sz = (D.sizeM[0] + (D.sizeM[1] - D.sizeM[0]) * grow) * e.rnd[b + 4]! * (fur ? 0.3 : 0.5) * ratio
      const d = this.toScreen(p.x, p.y, p.z)
      if (d <= 0.05) continue
      const guard = this.guard(this.sc.x, this.sc.y, (sz * 0.7) / (d * this.fw1))
      if (guard <= 0.01) continue
      o.x = p.x
      o.y = p.y
      o.z = p.z
      o.hw = sz
      o.hh = sz
      o.angle = e.rnd[b + 6]! + (fur ? u * 2.2 : u * 0.4)
      o.cell = fur ? CELL.fur : e.rnd[b + 7]! > 0.5 ? CELL.dustB : CELL.dustA
      const c = fur ? this.col.fur : box ? this.col.boxDust : this.col.dust
      o.r = c.r
      o.g = c.g
      o.b = c.b
      // quick in, slow out
      const fadeIn = Math.min(1, age / 40)
      o.a = Math.min(1, D.opacity * fadeIn * (1 - u) ** 1.6 * (fur ? 1.3 : 1)) * guard
      o.over = 1
      this.put('dust')
    }
  }

  /**
   * V2: the swooping trail of Cash's warning, where his paw will go: from just off the cocked paw along the swipe's own
   * arc (the strike clip's: a bezier lifted at its middle) to just short of Mango's near cheek. It draws itself on
   * from the paw in drawMs, a brighter band flows along it toward Mango every flowMs (held still in reduced motion),
   * and it fades out over fadeMs once the swipe leaves or Mango ducks. A chevron points it at his face. Faces stay
   * clear (the guard).
   */
  private drawWarn(w: FxWarn): void {
    const W = T.warn
    const now = this.showNow
    const age = now - w.from
    const fade = now <= w.until ? 1 : Math.max(0, 1 - (now - w.until) / W.fadeMs)
    if (fade <= 0) return
    const { mango, cash } = this.cast
    const p0 = this.v1
    const goal = this.v2
    if (now <= w.until || !this.warnLatched || this.warnFrom !== w.from) {
      // live: from his cocked paw to Mango's near cheek; once it ends (the swipe leaves, or Mango ducks under it)
      // the stroke stays where the paw was going while it fades, instead of following the pancaked head down
      cash.rig.worldPos('socket_paw_L', p0)
      mango.rig.worldPos('socket_cheek_R', goal)
      const out = this.v3.copy(goal).sub(mango.rig.worldPos('socket_mouth', this.v4))
      if (out.lengthSq() > 1e-10) out.normalize().multiplyScalar(0.012)
      goal.add(out)
      this.warnP0.copy(p0)
      this.warnGoal.copy(goal)
      this.warnLatched = now <= w.until
      this.warnFrom = w.from
    } else {
      p0.copy(this.warnP0)
      goal.copy(this.warnGoal)
    }
    const ctrl = this.v3.copy(p0).lerp(goal, 0.5)
    ctrl.y += W.liftM
    const grow = smooth(0, 1, age / W.drawMs)
    const P = this.ribbons.points
    const pts = this.pts
    const u0 = W.startU
    const u1 = u0 + (W.endU - u0) * grow
    // the flowing band's place along the stroke (0..1), still in reduced motion
    const flow = this.reduced ? -1 : ((age % W.flowMs) / W.flowMs) * 1.4 - 0.2
    const b = this.v4
    for (let k = 0; k < P; k++) {
      const s = k / (P - 1)
      const u = u0 + (u1 - u0) * s
      const m = 1 - u
      b.set(m * m * p0.x + 2 * m * u * ctrl.x + u * u * goal.x, m * m * p0.y + 2 * m * u * ctrl.y + u * u * goal.y, m * m * p0.z + 2 * m * u * ctrl.z + u * u * goal.z)
      pts[k * 4] = b.x
      pts[k * 4 + 1] = b.y
      pts[k * 4 + 2] = b.z
      const band = flow < -0.5 ? 0 : Math.exp(-(((s - flow) / 0.14) ** 2))
      pts[k * 4 + 3] = fade * (W.opacity + (1 - W.opacity) * band)
    }
    const cyan = this.col.struck
    const core = this.col.line
    // the stroke: thin off the paw, widest toward Mango, a rounded head
    const r = this.ribbons.claim()
    if (r < 0) return
    for (let k = 0; k < P; k++) {
      const s = k / (P - 1)
      const taper = Math.min(1, 0.25 + 1.1 * s) * Math.min(1, (1 - s) * 6 + 0.15)
      const hw = W.halfWidthM * taper
      this.ribbonPoint(r, k, hw, 0, RIBBON_LINE, cyan, pts[k * 4 + 3]! * this.guardAt(k, 0, hw), s)
    }
    const r2 = this.ribbons.claim()
    if (r2 >= 0)
      for (let k = 0; k < P; k++) {
        const s = k / (P - 1)
        const hw = W.coreHalfWidthM * Math.min(1, 0.3 + s) * Math.min(1, (1 - s) * 6 + 0.1)
        this.ribbonPoint(r2, k, hw, 0, RIBBON_LINE, core, 0.85 * pts[k * 4 + 3]! * this.guardAt(k, 0, hw), s)
      }
    // the chevron at the head, once the stroke has reached it: two short strokes back from the tip, either side
    if (grow < 0.98) return
    const tip = this.v1.set(pts[(P - 1) * 4]!, pts[(P - 1) * 4 + 1]!, pts[(P - 1) * 4 + 2]!)
    const tx = pts[(P - 1) * 4]! - pts[(P - 3) * 4]!
    const ty = pts[(P - 1) * 4 + 1]! - pts[(P - 3) * 4 + 1]!
    const tz = pts[(P - 1) * 4 + 2]! - pts[(P - 3) * 4 + 2]!
    const tl = Math.hypot(tx, ty, tz) || 1
    const dir = this.v2.set(tx / tl, ty / tl, tz / tl)
    // across the stroke, in the screen plane
    const toCam = this.v3.subVectors(this.camPos, tip).normalize()
    const side = toCam.cross(dir).normalize()
    const a = fade * (W.opacity + 0.15)
    for (const sgn of [1, -1]) {
      const rc = this.ribbons.claim()
      if (rc < 0) return
      for (let k = 0; k < P; k++) {
        const s = k / (P - 1)
        const back = W.chevronM * (1 - s)
        pts[k * 4] = tip.x - dir.x * back + side.x * back * 0.8 * sgn
        pts[k * 4 + 1] = tip.y - dir.y * back + side.y * back * 0.8 * sgn
        pts[k * 4 + 2] = tip.z - dir.z * back + side.z * back * 0.8 * sgn
      }
      for (let k = 0; k < P; k++) {
        const s = k / (P - 1)
        const hw = W.halfWidthM * 0.8 * Math.min(1, 0.4 + s)
        this.ribbonPoint(rc, k, hw, 0, RIBBON_LINE, cyan, a * this.guardAt(k, 0, hw), s)
      }
    }
  }

  private drawTrail(t: Trail): void {
    const now = this.showNow
    if (now > t.until + t.fadeMs) {
      t.live = false
      return
    }
    const path = this.paths[t.who]
    if (path.size < 2) return
    const tb = Math.min(now, t.until, path.last)
    let ta = Math.max(t.from, tb - t.lenMs, path.first)
    if (!(tb - ta > 1)) return
    // strokes stay about a forearm long on screen (art 04), however fast the paw crossed a close lens
    if (t.maxFrac < Infinity) ta = this.clipToScreen(path, ta, tb, t.maxFrac)
    if (!(tb - ta > 1)) return
    const fade = now <= t.until ? 1 : 1 - (now - t.until) / t.fadeMs
    const P = this.ribbons.points
    const pts = this.pts
    // sample the path and its gate once per trail: x, y, z, alpha
    let any = false
    const tmp = this.v2
    const life = t.lifeMs * (this.reduced ? T.reduced.life : 1)
    for (let k = 0; k < P; k++) {
      const tk = ta + ((tb - ta) * k) / (P - 1)
      path.sample(tk, tmp)
      const gate = smooth(t.lo, t.hi, path.speedAt(tk))
      const alpha = gate * Math.max(0, 1 - (now - tk) / life) * fade
      pts[k * 4] = tmp.x
      pts[k * 4 + 1] = tmp.y
      pts[k * 4 + 2] = tmp.z
      pts[k * 4 + 3] = alpha
      if (alpha > 0.01) any = true
    }
    if (!any) return
    // the side vector at each point, as the vertex shader builds it (path tangent x toward the lens)
    const sides = this.sides
    for (let k = 0; k < P; k++) {
      const k0 = Math.max(0, k - 1)
      const k1 = Math.min(P - 1, k + 1)
      const tx = pts[k1 * 4]! - pts[k0 * 4]!
      const ty = pts[k1 * 4 + 1]! - pts[k0 * 4 + 1]!
      const tz = pts[k1 * 4 + 2]! - pts[k0 * 4 + 2]!
      const cx = this.camPos.x - pts[k * 4]!
      const cy = this.camPos.y - pts[k * 4 + 1]!
      const cz = this.camPos.z - pts[k * 4 + 2]!
      let sx = ty * cz - tz * cy
      let sy = tz * cx - tx * cz
      let sz = tx * cy - ty * cx
      const l = Math.hypot(sx, sy, sz)
      if (l > 1e-9) {
        sx /= l
        sy /= l
        sz /= l
      } else {
        sx = this.camUp.x
        sy = this.camUp.y
        sz = this.camUp.z
      }
      sides[k * 3] = sx
      sides[k * 3 + 1] = sy
      sides[k * 3 + 2] = sz
    }
    // lines sit beside the path toward the top of the screen: fix the side once, from the middle of the path
    if (t.sign === 0 && t.style !== 'smear') {
      const m = Math.floor(P / 2)
      t.sign = sides[m * 3]! * this.camUp.x + sides[m * 3 + 1]! * this.camUp.y + sides[m * 3 + 2]! * this.camUp.z >= 0 ? 1 : -1
    }
    if (t.style === 'smear') {
      const r = this.ribbons.claim()
      if (r < 0) return
      const gold = this.col.gold
      const hw0 = T.smear.halfWidthM * (this.reduced ? T.reduced.size : 1)
      for (let k = 0; k < P; k++) {
        const u = k / (P - 1)
        const a = pts[k * 4 + 3]!
        // crescent: thin at the tail, full through the swing, a rounded head at the paw
        const taper = Math.sqrt(Math.sin(Math.PI * (0.08 + 0.84 * u)))
        const hw = hw0 * taper * (0.4 + 0.6 * Math.min(1, a * 1.4))
        const g = this.guardAt(k, 0, hw)
        this.ribbonPoint(r, k, hw, 0, RIBBON_SMEAR, gold, Math.min(1, a * 1.25) * g, u)
      }
      return
    }
    const L = t.style === 'cash' ? T.lines.cash : T.lines.mango
    const c = t.style === 'cash' ? this.col.line : this.col.arc
    const lines = Math.max(1, Math.round(L.offsetsM.length * (this.reduced ? T.reduced.lines : 1)))
    for (let j = 0; j < lines; j++) {
      const r = this.ribbons.claim()
      if (r < 0) return
      const off = (L.offsetsM[j] ?? 0) * t.sign
      const hw = L.halfWidthM[j] ?? L.halfWidthM[0]!
      // each line covers a slightly shorter, more recent stretch: a fan of strokes
      const start = j * 0.14
      for (let k = 0; k < P; k++) {
        const u = k / (P - 1)
        const along = Math.max(0, (u - start) / (1 - start))
        const taper = Math.sin(Math.PI * Math.min(1, along)) ** 0.7
        const a = pts[k * 4 + 3]! * (u < start ? 0 : 1)
        const g = a > 0.004 ? this.guardAt(k, off, hw * taper) : 0
        this.ribbonPoint(r, k, hw * taper, off, RIBBON_LINE, c, a * 0.95 * g, u)
      }
    }
  }

  /**
   * The latest start in [ta, tb] from which the path up to tb is at most `max` frame widths long on screen, walking
   * back from tb at the ribbon's own resolution.
   */
  private clipToScreen(path: PathHistory, ta: number, tb: number, max: number): number {
    const P = this.ribbons.points
    const p = this.v2
    path.sample(tb, p)
    this.toScreen(p.x, p.y, p.z)
    let px = this.sc.x
    let py = this.sc.y
    let len = 0
    let prev = tb
    for (let k = 1; k < P; k++) {
      const tk = tb - ((tb - ta) * k) / (P - 1)
      path.sample(tk, p)
      this.toScreen(p.x, p.y, p.z)
      const step = Math.hypot(this.sc.x - px, this.sc.y - py)
      if (len + step > max) return prev + (tk - prev) * ((max - len) / step)
      len += step
      px = this.sc.x
      py = this.sc.y
      prev = tk
    }
    return ta
  }

  /** The readability guard at ribbon point k drawn `off` metres along its side vector, half width hw (m). */
  private guardAt(k: number, off: number, hw: number): number {
    const pts = this.pts
    const s = this.sides
    const d = this.toScreen(pts[k * 4]! + s[k * 3]! * off, pts[k * 4 + 1]! + s[k * 3 + 1]! * off, pts[k * 4 + 2]! + s[k * 3 + 2]! * off)
    if (d <= 0.05) return 0
    return this.guard(this.sc.x, this.sc.y, hw / (d * this.fw1))
  }

  /** Write ribbon point k from the sampled path (tangent from its neighbours). */
  private ribbonPoint(r: number, k: number, hw: number, off: number, style: number, c: THREE.Color, a: number, u: number): void {
    const P = this.ribbons.points
    const pts = this.pts
    const k0 = Math.max(0, k - 1)
    const k1 = Math.min(P - 1, k + 1)
    this.ribbons.point(
      r,
      k,
      pts[k * 4]!,
      pts[k * 4 + 1]!,
      pts[k * 4 + 2]!,
      pts[k1 * 4]! - pts[k0 * 4]!,
      pts[k1 * 4 + 1]! - pts[k0 * 4 + 1]!,
      pts[k1 * 4 + 2]! - pts[k0 * 4 + 2]!,
      hw,
      off,
      style,
      c.r,
      c.g,
      c.b,
      a,
      u,
    )
  }
}
