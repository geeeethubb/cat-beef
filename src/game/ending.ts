// The ending (V2): hood contact for HOOD STOLEN and the three result gags (CatBeef-V2/PLAY.md, ART.md "Hood contact
// • P0"). The director calls in at its round-end beats; everything here is anchored to those beats' timestamps and
// recomputed from the time each frame, so a replay, a catch-up or a seek lands on the same picture.
//
//  * HOOD STOLEN (V3, art 03): a cut to a tiny grey tabby kitten curled asleep on the hood (cat_base at kitten size and
//    proportions, built at runtime) with both rivals seated fully on the hood either side of it, square to the lens.
//    Every resting body is fitted once, at the cut's own timestamp, by the contact solve: its lowest skinned vertex
//    over the hood is put `ending.clearanceM` above the hood heightfield baked from the real hood_surface mesh, in the
//    car body's frame (the suspension moves the hood and the cats' ground together, once). Planted soles are put on
//    the metal one by one, and one soft contact shadow lies under each resting contact. Gag: a closed-mouth double
//    take and the glare down at the kitten, then both rivals slowly turn to look at each other; it sleeps through it.
//  * Victory: an insert of the judge (the calico at the deli door, turned to the lens) deadpan raising a score paddle,
//    a 10 with a fish on it, then back on the smug winner.
//  * Loss: Mango slides off the hood and the lens finds him falling into a paper deli bag on the sidewalk; his ears pop
//    out, the bag chews him the way Cash chews his gum, then the cut back to Cash, chewing on the hood, smug.
import * as THREE from 'three'
import type { Cast } from '../render/cat/cast.ts'
import type { CatActor } from '../render/cat/actor.ts'
import type { ClipName } from '../render/cat/actions.ts'
import type { Pose } from '../render/cat/pose.ts'
import type { CameraRig } from '../render/camera.ts'
import { envelope, ramp, curve } from '../render/cat/curves.ts'
import { bakeHoodField, buildTopIndex, hoodHeight, type HoodField, type ShellPart, type TopIndex } from '../render/ending/hood.ts'
import { GROUP_NAMES, bodySampler, groupGaps, shellGaps, type BodySampler, type ContactGroup } from '../render/ending/contact.ts'
import { BAG, createDeliBag, createPropKit, createScorecard, type DeliBag, type Scorecard } from '../render/ending/props.ts'
import { blobShadow } from '../render/cat/culling.ts'
import { acting, ending as E } from '../tuning.ts'
import layout from '../render/layout.json'

export interface EndingHost {
  readonly cast: Cast
  readonly cam: CameraRig
  readonly set: { named: Map<string, THREE.Object3D> } | null
  reducedMotion(): boolean
  replay(): boolean
  /** The title reel is playing (its payoff holds are shorter than the victory insert). */
  attract(): boolean
  show(t: number): number
  at(t: number, fn: () => void): void
  act(a: CatActor, clip: ClipName, t: number, data?: Record<string, unknown>): void
  cue(name: string, t: number, params?: Record<string, unknown>): unknown
}

type Planted = 'paw_L' | 'paw_R' | 'hock_L' | 'hock_R'
/** The car shell the checks measure against (every mesh the suspension carries, the hood's shadow decal aside). */
export const SHELL_PARTS = ['hood_surface', 'sedan_glass', 'sedan_body', 'sedan_fender', 'sedan_front', 'headlight_L', 'headlight_R'] as const
type Who = 'mango' | 'cash' | 'sleeper'
/** One HOOD STOLEN timeline (E.sleeperGag, or E.sleeperGagQuick after a skip): ms after the cut, and degrees. */
type SleeperGag = { readonly [K in keyof typeof E.sleeperGag]: number }
/** One cat against the whole shell (Ending.info(true)): mm, rounded to 0.1. */
export interface ShellReport {
  lowMm: number | null
  group: ContactGroup | null
  part: string | null
  under2mm: number
}
/** Where a HOOD STOLEN contact shadow sits (pose-specific anchors: a seated rival's forepaws and haunch, the curl's belly). */
type Anchor = 'pawL' | 'pawR' | 'haunch' | 'belly'
interface ContactBlob {
  mesh: THREE.Mesh
  who: Who
  at: Anchor
}
const BLOB_SPOTS: ReadonlyArray<readonly [Who, Anchor]> = [
  ['mango', 'pawL'],
  ['mango', 'pawR'],
  ['mango', 'haunch'],
  ['cash', 'pawL'],
  ['cash', 'pawR'],
  ['cash', 'haunch'],
  ['sleeper', 'belly'],
]
const _up = new THREE.Vector3(0, 1, 0)
const _n = new THREE.Vector3()
const _fwd = new THREE.Vector3()
const _qa = new THREE.Quaternion()
const _at = new THREE.Vector3()
const PLANT_GROUP: Record<Planted, ContactGroup> = { paw_L: 'pawL', paw_R: 'pawR', hock_L: 'footL', hock_R: 'footR' }
const DEG = Math.PI / 180
/** The victory sit's pivot (model frame): the body pitches back about the front paws, which stay where they stand. */
const SIT_PIVOT = new THREE.Vector3(0, 0.03, 0.13)
const _sitQ = new THREE.Quaternion()
const _sitOff = new THREE.Vector3()
const _sitV = new THREE.Vector3()
const _cardQ = new THREE.Quaternion()
const _rx = new THREE.Vector3(1, 0, 0)

/**
 * Seated on the hood (art 08's sit, without the fist): haunches down about the planted forepaws, chest up, hind legs
 * folded flat under the haunch (FK: the contact solve rests them), tail round the front paws.
 */
export function hoodSit(p: Pose, deg: number): void {
  _sitQ.setFromAxisAngle(_rx, -deg * DEG)
  _sitOff.copy(SIT_PIVOT).sub(SIT_PIVOT.clone().applyQuaternion(_sitQ))
  p.root.pitch += -deg
  p.root.y += _sitOff.y
  p.root.z += _sitOff.z + 0.05
  p.rot('spine', -6).rot('chest', -12).rot('neck', 6).rot('head', 4)
  // the shoulders settle between the forelegs so the planted forepaws reach the hood, through the double take's chest
  // lift too (they hung 18-24 mm above it from the raised chest; tuning.ending.sitShoulderDropM)
  p.off('chest', 0, -E.sitShoulderDropM, 0)
  p.scl('chest', 1.02)
  p.plant.footL = 0
  p.plant.footR = 0
  for (const s of ['L', 'R'] as const) {
    const o = s === 'L' ? 1 : -1
    p.rot(`thigh_${s}`, -23, 0, 6 * o).rot(`shin_${s}`, 62).rot(`hock_${s}`, -70)
  }
  p.rot('tail_1', 34, -14, 0)
  for (let i = 2; i <= 6; i++) p.rot(`tail_${i}`, 4, -17, 0)
}

/** Tip a sitting body forward by `deg` about its planted forepaws (the sit's pivot): the haunch rises, the paws stay. */
export function tipAboutForepaws(p: Pose, deg: number): void {
  if (!(deg > 0)) return
  _sitQ.setFromAxisAngle(_rx, deg * DEG)
  _sitOff.copy(SIT_PIVOT).sub(_sitV.copy(SIT_PIVOT).applyQuaternion(_sitQ))
  p.root.pitch += deg
  p.root.y += _sitOff.y
  p.root.z += _sitOff.z
}

/** What the contact solve did to one resting body (diagnostics: the probe and the e2e read it). */
export interface FitReport {
  name: string
  t: number
  /** Lift added to the body (m, + up) and the per-sole nudges. */
  liftM: number
  nudges: Partial<Record<Planted, number>>
  /** Lowest gap per group before the fit (m). */
  before: Partial<Record<ContactGroup, number>>
}

/**
 * A sitting body re-fitted every frame of [from, to) (sim ms): wherever its haunch or hind feet would go under the
 * hood, the body tips forward about its planted forepaws (the sit's own pivot) just enough to clear it. A lift would
 * carry the forepaws off the metal with it (the forelegs stand straight in the sit: their IK cannot reach down).
 */
interface Track {
  a: CatActor
  from: number
  to: number
  /** Groups the tip does not answer for (the planted forepaws and what rides on them). */
  skip: Set<ContactGroup>
  /** The tip applied (deg, + forward); it holds after the window. */
  tiltDeg: number
}

export interface EndingInfo {
  sleeperAt: number
  victoryAt: number
  lossAt: number
  bagVisible: boolean
  cardVisible: boolean
  fits: FitReport[]
  bag: { w: number; d: number; h: number }
  gaps: Partial<Record<Who, Partial<Record<ContactGroup, number>>>>
  /** With gaps: every visible cat against every car mesh (the windshield and fenders too, not only the hood). */
  shell: Partial<Record<Who, ShellReport>>
  /**
   * Framing (probes): normalised screen points (0..1 from the top left) of each visible cat's head, its ears and eyes,
   * and the scorecard's centre while it shows, through the lens now.
   */
  screen: Partial<Record<Who | 'card', Record<string, [number, number]>>>
}
const _box = new THREE.Box3()
const _aimQ = new THREE.Quaternion()

export class Ending {
  private readonly host: EndingHost
  private field: HoodField | null = null
  private shellIx: TopIndex | null = null
  private car: THREE.Object3D | null = null
  private readonly toCar = new THREE.Matrix4()
  private readonly samplers = new Map<CatActor, BodySampler | null>()
  /** Lift per resting actor, added to its ground every frame (the suspension stays the director's). */
  private readonly lift = new Map<CatActor, number>()
  /** lift false: only the planted soles are put on the metal (a standing cat at a cut: its body stays where it is). */
  private pendingFits: Array<{ a: CatActor; t: number; planted: Planted[]; lift?: boolean }> = []
  /** Bodies re-fitted every frame while they sit down on the hood (see Track). */
  private tracks: Track[] = []
  readonly fits: FitReport[] = []
  /** R1-09: how soon after the KO a tap skips to HOOD STOLEN, and the skip's safety stop (sim ms; the app's skip). */
  readonly skip = { afterMs: E.skipToSleeperMs, horizonMs: E.skipHorizonMs } as const
  /**
   * The reveal was skipped to (app.ts tapAfterRound, R1-09): HOOD STOLEN plays the short E.sleeperGagQuick (the glare
   * and the look at each other still play) and a rematch waits for its look to lock (quickGateAt). reset() clears it
   * at every round start, replays included.
   */
  quick = false
  /** Show times of the gags' triggers (NaN: not this round). */
  sleeperAt = Number.NaN
  victoryAt = Number.NaN
  lossAt = Number.NaN
  private readonly bag: DeliBag
  private readonly card: Scorecard
  /** HOOD STOLEN's contact shadows (E.contactShadow), hidden outside the reveal. */
  private readonly blobs: ContactBlob[] = []
  private judge: CatActor | null = null
  /** The judge's own yaw (deg) on the sidewalk, restored after the insert turned it to the lens. */
  private judgeYawDeg = 0
  private judgeTurned = false
  /** HOOD STOLEN's timeline this reveal (tuning.ending.sleeperGag, or sleeperGagQuick after a skip). */
  private gag: SleeperGag = E.sleeperGag
  private readonly v = new THREE.Vector3()
  private readonly v2 = new THREE.Vector3()

  constructor(host: EndingHost) {
    this.host = host
    const id = layout.ending.judge
    const i = layout.spectators.findIndex((s) => s.id === id)
    this.judge = host.cast.spectators[i] ?? host.cast.spectators[0] ?? null
    this.judgeYawDeg = layout.spectators[i]?.yawDeg ?? 0
    // built with the scene (hidden), drawing with a program the set already compiled: nothing builds on the cut
    const kit = createPropKit(this.scene, blobShadow)
    this.bag = createDeliBag(kit)
    this.card = createScorecard(kit)
    this.scene?.add(this.bag.root, this.card.root)
    for (const [who, at] of BLOB_SPOTS) {
      const mesh = kit.shadow()
      if (!mesh) continue
      mesh.name = `contact_shadow_${who}_${at}`
      mesh.visible = false
      // placed from the cats' final pose of the frame: just before it draws, after every cat has posed and solved its
      // contacts (Ending.update runs before they pose), so the cut frame and every seek land on the frame's own paws
      mesh.frustumCulled = false
      const blob: ContactBlob = { mesh, who, at }
      mesh.onBeforeRender = () => this.placeBlob(blob)
      this.scene?.add(mesh)
      this.blobs.push(blob)
    }
  }

  private get scene(): THREE.Object3D | null {
    return this.host.cast.mango.holder.parent
  }

  // ── hood ───────────────────────────────────────────────────────────────
  /** The hood heightfield (baked once from the loaded hood_surface mesh; null without the sedan). */
  hood(): HoodField | null {
    if (this.field) return this.field
    const named = this.host.set?.named
    const mesh = named?.get('hood_surface') as THREE.Mesh | undefined
    const car = named?.get('car_body') ?? mesh?.parent ?? null
    if (!mesh?.isMesh || !car) return null
    car.updateWorldMatrix(true, false)
    mesh.updateWorldMatrix(true, false)
    const toLocal = new THREE.Matrix4().copy(car.matrixWorld).invert().multiply(mesh.matrixWorld)
    const g = mesh.geometry
    this.field = bakeHoodField(g.getAttribute('position').array, g.index ? g.index.array : null, toLocal.elements, E.fieldStepM)
    this.car = car
    return this.field
  }

  /** World height of the hood top at world (x, z) as the car sits now; the layout's analytic hood without the GLB. */
  hoodY(x: number, z: number): number {
    const f = this.hood()
    if (!f || !this.car) {
      const H = layout.car.hood
      const k = Math.min(1, Math.max(0, (z - H.rearZ) / (H.frontZ - H.rearZ)))
      return H.rearY + (H.frontY - H.rearY) * k + H.crown * (1 - Math.min(1, (x / 0.8) ** 2))
    }
    this.car.updateWorldMatrix(true, false)
    const p = this.v.set(x, 0, z).applyMatrix4(this.toCar.copy(this.car.matrixWorld).invert())
    const h = hoodHeight(f, p.x, p.z)
    return Number.isNaN(h) ? Number.NaN : p.set(p.x, h, p.z).applyMatrix4(this.car.matrixWorld).y
  }

  /** The exact top-surface index of the whole car shell (built on first use: probes and checks only). */
  private shell(): TopIndex | null {
    if (this.shellIx) return this.shellIx
    if (!this.hood() || !this.car) return null
    const car = this.car
    car.updateWorldMatrix(true, true)
    const inv = new THREE.Matrix4().copy(car.matrixWorld).invert()
    const parts: ShellPart[] = []
    for (const name of SHELL_PARTS) {
      const m = car.getObjectByName(name) as THREE.Mesh | undefined
      if (!m?.isMesh) continue
      const g = m.geometry
      const toLocal = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld)
      parts.push({ name, pos: g.getAttribute('position').array, index: g.index ? g.index.array : null, toLocal: toLocal.elements })
    }
    this.shellIx = buildTopIndex(parts)
    return this.shellIx
  }

  /** A cat as posed now against every car mesh (null: hidden or no car). */
  shellGap(a: CatActor): ShellReport | null {
    const ix = this.shell()
    const s = this.sampler(a)
    if (!ix || !s || !this.car || !a.holder.visible) return null
    this.car.updateWorldMatrix(true, false)
    a.holder.updateWorldMatrix(true, true)
    const r = shellGaps(s, ix, this.toCar.copy(this.car.matrixWorld).invert())
    return { lowMm: Number.isNaN(r.min) ? null : Math.round(r.min * 10000) / 10, group: r.group, part: r.part, under2mm: r.under2mm }
  }

  private sampler(a: CatActor): BodySampler | null {
    if (!this.samplers.has(a)) this.samplers.set(a, bodySampler(a.rig.root))
    return this.samplers.get(a) ?? null
  }

  /** Lowest gap per contact group of a cat as posed now (m; absent: nothing of it over the hood). */
  gaps(a: CatActor): Partial<Record<ContactGroup, number>> {
    const f = this.hood()
    const s = this.sampler(a)
    const out: Partial<Record<ContactGroup, number>> = {}
    if (!f || !s || !this.car || !a.holder.visible) return out
    this.car.updateWorldMatrix(true, false)
    a.holder.updateWorldMatrix(true, true)
    const g = groupGaps(s, f, this.toCar.copy(this.car.matrixWorld).invert())
    GROUP_NAMES.forEach((n, i) => {
      if (!Number.isNaN(g[i]!)) out[n] = g[i]!
    })
    return out
  }

  /**
   * The contact solve for a body resting on the hood, posed at sim time `t`: put its lowest non-planted vertex at
   * the clearance (lift), then each planted sole on the metal (nudge). Runs once per placement at the placement's own
   * timestamp, so live play, a catch-up and a replay fit the same pose.
   */
  private fit(a: CatActor, t: number, planted: Planted[], lift = true): void {
    const st = this.host.show(t)
    // a lift already riding on the ground this frame (a track's) is in the measurement: the fit adds to it
    const held = this.lift.get(a) ?? 0
    a.update(st)
    a.solveContacts()
    const before = this.gaps(a)
    const plantedGroups = new Set(planted.map((b) => PLANT_GROUP[b]))
    let bodyMin = Number.NaN
    for (const [g, v] of Object.entries(before) as Array<[ContactGroup, number]>) if (!plantedGroups.has(g) && !(bodyMin <= v)) bodyMin = v
    const liftM = !lift || Number.isNaN(bodyMin) ? 0 : E.clearanceM - bodyMin
    const nudges: Partial<Record<Planted, number>> = {}
    for (const b of planted) {
      const g = before[PLANT_GROUP[b]]
      if (g === undefined) continue
      const dy = E.clearanceM - g - liftM
      a.nudgePlant(b, dy)
      nudges[b] = dy
    }
    this.lift.set(a, held + liftM)
    a.ground.y += liftM
    // the lift is a placement, not motion: the tail and ears must not read it as a jump
    if (liftM !== 0) a.settle()
    this.fits.push({ name: a.name, t, liftM: held + liftM, nudges, before })
  }

  /**
   * One frame of a track: pose the body now untipped, find its lowest vertex over the hood outside the forepaws (every
   * other vertex: ~0.5 ms a cat here) and tip it forward about the forepaws by the angle that clears it (rise over its
   * reach behind them); never tipped back.
   */
  private track(tr: Track, now: number): void {
    const { a } = tr
    const f = this.hood()
    const s = this.sampler(a)
    if (!f || !s || !this.car || !a.holder.visible) return
    tr.tiltDeg = 0
    a.update(now)
    a.solveContacts()
    this.car.updateWorldMatrix(true, false)
    a.holder.updateWorldMatrix(true, true)
    const g = groupGaps(s, f, this.toCar.copy(this.car.matrixWorld).invert(), 2)
    let min = Number.NaN
    GROUP_NAMES.forEach((n, i) => {
      const v = g[i]!
      if (!tr.skip.has(n) && !Number.isNaN(v) && !(min <= v)) min = v
    })
    const rise = Number.isNaN(min) ? 0 : Math.max(0, E.clearanceM - min)
    tr.tiltDeg = (Math.atan2(rise, E.victoryFit.reachM) / DEG) * E.victoryFit.tipGain
  }

  // ── round ──────────────────────────────────────────────────────────────
  reset(): void {
    this.lift.clear()
    this.pendingFits = []
    this.tracks = []
    this.fits.length = 0
    this.sleeperAt = Number.NaN
    this.victoryAt = Number.NaN
    this.lossAt = Number.NaN
    this.quick = false
    this.bag.root.visible = false
    this.card.root.visible = false
    this.host.cast.sleeper.holder.scale.setScalar(1)
    this.host.cast.sleeper.layer = null
    this.host.cast.mango.layer = null
    this.host.cast.cash.layer = null
    for (const b of this.blobs) b.mesh.visible = false
    if (this.judge && this.judgeTurned) {
      this.judge.holder.rotation.y = this.judgeYawDeg * DEG
      this.judge.plant()
      this.judgeTurned = false
    }
  }

  /** Per frame, after the director set every grounded cat's suspension offset and before the cats pose. */
  update(simNow: number, now: number): void {
    if (this.tracks.length) {
      // the last step is taken at exactly the window's end, so the tip that holds (and the fit after it) never depends
      // on where the frames fell: live, a catch-up and a replay settle the same
      for (const tr of this.tracks) {
        if (simNow >= tr.to) this.track(tr, this.host.show(tr.to))
        else if (simNow >= tr.from) this.track(tr, now)
      }
      this.tracks = this.tracks.filter((tr) => simNow < tr.to)
    }
    for (const [a, dy] of this.lift) if (a.stance !== 'free') a.ground.y += dy
    if (this.pendingFits.length) {
      const due = this.pendingFits.filter((p) => p.t <= simNow)
      this.pendingFits = this.pendingFits.filter((p) => p.t > simNow)
      for (const p of due) this.fit(p.a, p.t, p.planted, p.lift)
    }
    if (!Number.isNaN(this.sleeperAt)) this.updateSleeperGag(now - this.sleeperAt)
    if (!Number.isNaN(this.victoryAt)) this.updateVictoryGag(now - this.victoryAt)
    if (!Number.isNaN(this.lossAt)) this.updateLossGag(now - this.lossAt)
  }

  // ── HOOD STOLEN ────────────────────────────────────────────────────────
  /**
   * Cut to the kitten asleep on the hood, both rivals seated either side of it (art 03), glaring down at it, then at
   * each other (sim time t).
   */
  sleeper(t: number): void {
    const { mango, cash, sleeper } = this.host.cast
    const st = this.host.show(t)
    this.sleeperAt = st
    this.victoryAt = Number.NaN
    this.card.root.visible = false
    this.gag = this.quick ? E.sleeperGagQuick : E.sleeperGag
    const sl = layout.sleeper
    sleeper.clearClips()
    sleeper.holder.visible = true
    sleeper.stance = 'curl'
    // the kitten: cat_base at the kitten's size, its proportions by bone scale (kittenLayer), before plant() reads its
    // rest soles
    sleeper.holder.scale.setScalar(E.kitten.scale)
    // Keep the grey-tabby coat. A cream multiply and beige emissive washed the stripes into a clay blob.
    sleeper.rig.root.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      const mats = Array.isArray(m.material) ? m.material : [m.material]
      for (const mat of mats) {
        const std = mat as THREE.MeshStandardMaterial
        if (!std?.isMeshStandardMaterial) continue
        std.color.set('#ffffff')
        std.emissive.set('#000000')
        std.emissiveIntensity = 0
      }
    })
    sleeper.layer = (p, n) => this.kittenLayer(p, n - st)
    this.lift.delete(sleeper)
    sleeper.holder.position.set(sl.pos[0]!, this.hoodY(sl.pos[0]!, sl.pos[2]!), sl.pos[2]!)
    sleeper.holder.rotation.y = sl.yawDeg * DEG
    sleeper.plant()
    this.pendingFits.push({ a: sleeper, t, planted: [] })
    const seat = (a: CatActor, s: { pos: number[]; yawDeg: number }): void => {
      a.clearClips()
      a.chew = null
      a.stance = 'fight'
      a.focus = sleeper
      a.gaze = null
      a.holder.visible = true
      this.lift.delete(a)
      this.tracks = this.tracks.filter((tr) => tr.a !== a)
      const x = s.pos[0]!
      const z = s.pos[1]!
      a.holder.position.set(x, this.hoodY(x, z), z)
      a.holder.rotation.y = s.yawDeg * DEG
      a.plant()
      // snapped, not eased: clearClips() put the fight stance's face-off back to full, and a 1 ms ease from it left the
      // cut frame itself arched (the pelvis tipped 6 to 8 degrees, both tails 60 to 90 mm into the windshield)
      a.setFaceOff(0, st, 0)
      // the double take and the glare are posed in rivalLayer, mouth shut (art 03)
      const other = a === mango ? cash : mango
      a.layer = (p, n) => this.rivalLayer(p, n - st, a, other)
      this.pendingFits.push({ a, t, planted: ['paw_L', 'paw_R'] })
    }
    seat(mango, layout.ending.seats.mango)
    seat(cash, layout.ending.seats.cash)
    // art 03: the lens in front of the car above the hood, both rivals whole with the kitten between them and the banner
    // over the grille below; then it eases in on the three of them for the side-eye and the turn
    this.host.cam.cut('sleeper', st)
    const G = this.gag
    this.host.at(t + G.pushAtMs, () => this.host.cam.move('sleeperTwo', this.host.show(t + G.pushAtMs), G.pushMs, 'inOut'))
    this.host.cue('sleeperSnore', t + 200)
  }

  /**
   * Show time from which a tap may rematch after a skipped reveal: the short gag's lock (Cash's head turned to Mango)
   * plus E.sleeperQuickHoldMs. -Infinity when no skipped reveal is up (the flow gate alone decides).
   */
  quickGateAt(): number {
    if (!this.quick || Number.isNaN(this.sleeperAt)) return -Infinity
    const G = E.sleeperGagQuick
    return this.sleeperAt + G.turnAtMs + G.cashLagMs + G.turnMs + E.sleeperQuickHoldMs
  }

  /** The head's turn (0..1) of a rival toward the other, ms after the cut (Cash answers a beat later). */
  private turnK(a: CatActor, ms: number): number {
    const G = this.gag
    const lag = a === this.host.cast.cash ? G.cashLagMs : 0
    return ramp(ms, G.turnAtMs + lag, G.turnAtMs + lag + G.turnMs, 'inOut')
  }

  /** The eyes' shift (0..1) to the other rival: they go first, a side-eye, before the head follows. */
  private eyesK(a: CatActor, ms: number): number {
    const G = this.gag
    const lag = a === this.host.cast.cash ? G.cashLagMs : 0
    return ramp(ms, G.eyesAtMs + lag, G.eyesAtMs + lag + G.eyesMs, 'out')
  }

  /**
   * The kitten's own layer (after the curl stance): its proportions by bone scale (E.kitten), parametric on whatever
   * cat_base is; and, while the rivals glare, one sleepy ear flick and a paw kneading the air, asleep through it all.
   */
  private kittenLayer(p: Pose, ms: number): void {
    const K = E.kitten
    p.scl('head', K.head).scl('tail_1', K.tail)
    for (const s of ['L', 'R'] as const) p.scl(`upperarm_${s}`, K.legs).scl(`thigh_${s}`, K.legs)
    const stir = ms - this.gag.stirAtMs
    const flick = envelope(stir, 50, 40, 160, 'snap')
    p.ears(0.3 * flick, 0.1 * flick, 16 * flick, 1, 'L')
    // one slow knead of the right forepaw on the metal, then still
    const knead = envelope(stir - 320, 260, 120, 420)
    p.rot('paw_R', -18 * knead).rot('forearm_R', 8 * knead)
    p.morph('smug', 0.25 * knead)
  }

  /** Yaw and pitch (deg, model frame, clamped like the actor's head aim) from a's head toward a world point. */
  private aimTo(a: CatActor, target: THREE.Vector3): { yaw: number; pitch: number } {
    a.rig.worldPos('head', this.v)
    const d = this.v.subVectors(target, this.v).applyQuaternion(a.holder.getWorldQuaternion(_aimQ).invert())
    return {
      yaw: Math.max(-55, Math.min(55, Math.atan2(d.x, d.z) / DEG)),
      pitch: Math.max(-28, Math.min(28, Math.atan2(-d.y, Math.hypot(d.x, d.z)) / DEG)),
    }
  }

  private rivalLayer(p: Pose, ms: number, a: CatActor, other: CatActor): void {
    const G = this.gag
    const cash = a === this.host.cast.cash
    hoodSit(p, E.sitDeg)
    // the head is posed here, not by the actor's aim (that would follow the eyes): down on the kitten through the double
    // take and the glare; the eyes slide to the other rival first (a side-eye), then the whole head turns after them,
    // further than the aim alone would (G.extraYawDeg), the chest a little with it
    p.headAim = 0
    p.eyeLimit = Math.max(p.eyeLimit, 40)
    const s = this.aimTo(a, this.host.cast.sleeper.headPos(this.v2))
    const o = this.aimTo(a, other.headPos(this.v2))
    const k = this.turnK(a, ms)
    const side = o.yaw >= 0 ? 1 : -1
    const yaw = s.yaw + (o.yaw + side * G.extraYawDeg - s.yaw) * k
    const pitch = s.pitch + (o.pitch - s.pitch) * k
    p.rot('chest', 0, side * G.chestYawDeg * k, 0)
    p.rot('neck', pitch * 0.35, yaw * 0.4, 0).rot('head', pitch * 0.55, yaw * 0.6, 0)
    // the double take, mouth shut (art 03): a first glance, then the head snaps back with the eyes popping, brows up and
    // ears pricked (Cash a beat later); it settles into the glare that stays: head low, lids down and tilted angry,
    // brows down, ears turned back, whiskers forward, the tail tip lashing
    const tt = (ms - G.takeAtMs - (cash ? G.cashTakeLagMs : 0)) / G.takeScale
    const take = curve(tt, [
      [0, 0],
      [70, 1, 'snap'],
      [360, 0.8, 'out'],
      [760, 0, 'inOut'],
    ])
    const glare = ramp(tt, 260, 760, 'inOut')
    p.rot('neck', -7 * take + 4 * glare).rot('head', -10 * take + 6 * glare)
    // the glare looks down at the kitten (art 03), past the aim's clamp; it eases off as the head turns to the rival
    const down = glare * (1 - k)
    p.rot('neck', 0.45 * G.downDeg * down).rot('head', 0.55 * G.downDeg * down)
    p.ears(-0.3 * take + 0.45 * glare, 0.1 * take + 0.35 * glare, 10 * take)
    p.morph('brow_up', 0.85 * take).morph('brow_angry', 0.9 * glare - 0.6 * take).morph('nose_wrinkle', 0.3 * glare)
    p.lidTilt += 14 * glare
    p.whisker.fan += 14 * take + 8 * glare
    p.whisker.lift += 5 * take
    const lash = Math.sin(ms * 0.011) * glare
    p.rot('tail_5', 0, 0, 14 * lash).rot('tail_6', 0, 0, 20 * lash)
    // eyes wide on the side-eye, then the ear flick as they lock, a slow shared blink, ears easing back (deadpan)
    const wide = this.eyesK(a, ms) * (1 - ramp(ms, G.blinkAtMs - 200, G.blinkAtMs, 'inOut'))
    const bt = ms - G.blinkAtMs
    // the glare narrows the lids past the duel's open-eyed cap; the take and the side-eye open them wide
    p.lidCap = 1
    p.lids(bt >= 0 ? 0.85 * envelope(bt, G.blinkMs * 0.45, 80, G.blinkMs * 0.55, 'inOut', 'inOut') : 0.22 * glare * (1 - wide) - 0.6 * take - 0.25 * wide)
    p.morph('brow_up', 0.5 * wide)
    const lockAt = G.turnAtMs + G.turnMs + (cash ? G.cashLagMs : 0)
    const flick = envelope(ms - lockAt, 50, 60, 140)
    const ears = ramp(ms, G.earsAtMs, G.earsAtMs + 400, 'inOut')
    p.ears(0.25 * ears - 0.35 * flick, 0.2 * ears, 18 * flick)
    // mouths closed for the whole glare (art 03): no stance or clip opens the jaw or bares the teeth here
    p.jawOpen = -acting.chew.shutDeg
    p.jawSide = 0
    for (const m of ['snarl', 'mouth_wu', 'smug']) p.m.delete(m)
  }

  /** Lay one contact shadow on the hood under its anchor as the cat is posed now (E.contactShadow). */
  private placeBlob(b: ContactBlob): void {
    const a = this.host.cast[b.who]
    const C = E.contactShadow
    const r = a.rig
    // its own vector: hoodY works in this.v
    const at = _at
    let size: readonly number[]
    if (b.at === 'pawL' || b.at === 'pawR') {
      const s = b.at === 'pawL' ? 'L' : 'R'
      // between the paw's joint and its pads, a little forward along the cat's facing (the toes)
      at.copy(r.worldPos(`paw_${s}`, this.v2)).lerp(r.worldPos(`socket_paw_${s}`, _n), 0.5)
      size = C.paw
    } else if (b.at === 'haunch') {
      // the seated haunch rests on the folded hind legs: between the pelvis and the two hocks
      at.copy(r.worldPos('pelvis', this.v2)).add(r.worldPos('hock_L', _n)).add(r.worldPos('hock_R', _n)).multiplyScalar(1 / 3)
      size = C.haunch
    } else {
      // the curl's belly: between the hips and the chest
      at.copy(r.worldPos('pelvis', this.v2)).add(r.worldPos('chest', _n)).multiplyScalar(0.5)
      size = C.belly
    }
    const yaw = a.holder.rotation.y
    _fwd.set(Math.sin(yaw), 0, Math.cos(yaw))
    if (b.at === 'pawL' || b.at === 'pawR') at.addScaledVector(_fwd, C.pawForwardM)
    const y = this.hoodY(at.x, at.z)
    const m = b.mesh
    if (Number.isNaN(y)) {
      m.scale.set(1e-6, 1, 1e-6)
      m.updateMatrixWorld()
      return
    }
    // the hood's slope here (its heightfield a centimetre either side), so the shadow lies on the metal
    const d = 0.01
    const gx = (this.hoodY(at.x + d, at.z) - this.hoodY(at.x - d, at.z)) / (2 * d)
    const gz = (this.hoodY(at.x, at.z + d) - this.hoodY(at.x, at.z - d)) / (2 * d)
    _n.set(Number.isNaN(gx) ? 0 : -gx, 1, Number.isNaN(gz) ? 0 : -gz).normalize()
    m.quaternion.setFromUnitVectors(_up, _n).multiply(_qa.setFromAxisAngle(_up, yaw))
    m.position.set(at.x, y, at.z).addScaledVector(_n, C.liftM)
    m.scale.set(size[0]!, 1, size[1]!)
    m.updateMatrixWorld()
  }

  private updateSleeperGag(ms: number): void {
    const { mango, cash, sleeper } = this.host.cast
    for (const b of this.blobs) b.mesh.visible = this.host.cast[b.who].holder.visible
    for (const [a, other] of [
      [mango, cash],
      [cash, mango],
    ] as const) {
      // the eyes: from the sleeper's face to the other rival's, one point sliding between them (the head follows in
      // rivalLayer, slower and later)
      const k = this.eyesK(a, ms)
      if (k <= 0) {
        a.gaze = null
        continue
      }
      const from = sleeper.headPos(this.v)
      const to = other.headPos(this.v2)
      a.gaze = (a.gaze ?? new THREE.Vector3()).copy(from).lerp(to, k)
    }
  }

  // ── victory ────────────────────────────────────────────────────────────
  /** The winner's sit (sim time t): a spectator lifts a scorecard with a fish on it, in an insert. */
  victory(t: number, sleeperNext: boolean): void {
    // the sit's contact (live, replay and title alike): the haunches fold onto the hood through the sit, so the body is
    // tracked every frame and tipped forward about the forepaws wherever it would go under; once settled (fist up), one
    // fit puts the haunch and the planted forepaw on the metal
    const VF = E.victoryFit
    const { mango } = this.host.cast
    this.tracks = this.tracks.filter((tr) => tr.a !== mango)
    // the tail is spring-driven (its pose depends on the frames before): it never decides the tip
    const skip = new Set<ContactGroup>(['pawL', 'pawR', 'armL', 'armR', 'tail'])
    const tr: Track = { a: mango, from: t + VF.fromMs, to: t + VF.settleMs, skip, tiltDeg: 0 }
    this.tracks.push(tr)
    mango.layer = (p) => tipAboutForepaws(p, tr.tiltDeg)
    // the cut's first frame: the forepaws planted from the fight go on the metal (the left sole was 4.6 mm in it)
    this.pendingFits.push({ a: mango, t, planted: ['paw_L', 'paw_R'], lift: false })
    this.pendingFits.push({ a: mango, t: t + VF.settleMs, planted: ['paw_L'] })
    // the title reel holds a plain win through the insert (attract.holdMs.win)
    if (this.host.replay() || !this.judge) return
    const G = E.victoryGag
    const st = this.host.show(t)
    this.victoryAt = st
    if (!this.card.root.parent) this.scene?.add(this.card.root)
    const judge = this.judge
    this.host.at(t + G.cutAtMs, () => {
      if (!Number.isNaN(this.sleeperAt)) return
      this.host.cam.cut('scorecard', this.host.show(t + G.cutAtMs))
      // a calm judge: whatever it was doing (the crash's ooh) is over by the cut; on the cut it sits square to the lens
      // (a cut hides the turn), face front, and looks straight down it
      judge.clearClips()
      judge.stance = 'sit'
      const cam = layout.cameras.scorecard.pos as [number, number, number]
      const jp = judge.holder.position
      judge.holder.rotation.y = Math.atan2(cam[0] - jp.x, cam[2] - jp.z) + G.judgeYawDeg * DEG
      judge.plant()
      this.judgeTurned = true
      judge.lookAt = new THREE.Vector3(...cam)
      // clearClips dropped the judge's hit-pause freezes, so its anim time is show time again
      judge.layer = (p, n) => this.judgeLayer(p, n - st)
    })
    this.host.at(t + G.liftAtMs, () => {
      this.host.cue('duckSwish', t + G.liftAtMs, { pan: -0.3 })
    })
    this.host.at(t + G.liftAtMs + G.liftMs, () => this.host.cue('spectatorOoh', t + G.liftAtMs + G.liftMs + 40))
    if (!sleeperNext)
      this.host.at(t + G.backAtMs, () => {
        if (Number.isNaN(this.sleeperAt)) this.host.cam.cut('victory', this.host.show(t + G.backAtMs))
      })
  }

  /** The judge's lift, ms after the victory: a glance down for the paddle, then up high with it, deadpan. */
  private judgeLayer(p: Pose, ms: number): void {
    const G = E.victoryGag
    const lift = curve(ms, [
      [G.liftAtMs - 160, 0],
      [G.liftAtMs, -0.12, 'inOut'],
      [G.liftAtMs + G.liftMs, 1.08, 'out'],
      [G.liftAtMs + G.liftMs + 220, 1, 'inOut'],
    ])
    const k = Math.max(0, lift)
    const dip = Math.max(0, -lift) / 0.12
    // the forearm comes up off the sidewalk: shoulder forward and up, elbow bent, the paw tipped back to hold the card
    p.plant.pawR = 1 - Math.min(1, k * 1.6 + dip)
    // the paw goes up high beside the head (out to the side), so the card rises above the face, never over it
    p.rot('scapula_R', 0, 0, -10 * k).rot('upperarm_R', -150 * k, 0, -28 * k).rot('forearm_R', -12 * k + 20 * dip).rot('paw_R', 30 * k)
    // deadpan: chin down, heavy lids, no smile, looking straight down the lens over the paddle (a judge, not a fan;
    // the sit holds the spectator's head up, nose to the sky, without the chin tuck)
    p.rot('chest', -6 * k).rot('neck', 10).rot('head', 14 * dip + 20, 0, 6 * k)
    p.lids(0.5)
    p.morph('smug', 0.12 * k)
    p.headAim = 0.4
  }

  private updateVictoryGag(ms: number): void {
    const card = this.card
    const judge = this.judge
    if (!judge) return
    const G = E.victoryGag
    // from the cut the paddle lies face down on the sidewalk under the judge's paw (the glance down is for it), and the
    // lift swings it up off the ground in the paw (shown only from the lift, it had appeared from nowhere in front of
    // the judge's face)
    const show = ms >= G.cutAtMs && Number.isNaN(this.sleeperAt) && judge.holder.visible
    card.root.visible = show
    if (!show) return
    // in the paw: the card's bottom edge on the paw socket, its face turned to the insert lens
    const root = card.root
    judge.rig.worldPos('socket_paw_R', this.v)
    root.position.copy(this.v)
    const cam = layout.cameras.scorecard.pos
    this.v2.set(cam[0]!, this.v.y, cam[2]!)
    root.lookAt(this.v2)
    const up = ramp(ms, G.liftAtMs, G.liftAtMs + G.pickMs, 'inOut')
    if (up < 1) {
      // lying: turned toward the judge's right, tipped forward onto its face, on the sidewalk; the paw takes the stick
      // as the lift starts (the foot leaves the ground over 60 ms) and the card swings up in it
      _cardQ.copy(root.quaternion)
      root.rotateY(G.lieYawDeg * DEG).rotateX(Math.PI / 2)
      root.quaternion.slerp(_cardQ, up)
      const gy = judge.holder.position.y + G.lieM
      root.position.y = gy + (this.v.y - gy) * ramp(ms, G.liftAtMs, G.liftAtMs + 60, 'inOut')
    }
    root.rotateZ(0.08 * Math.sin(ms / 260) * up)
  }

  // ── loss ───────────────────────────────────────────────────────────────
  /**
   * The knock-off lands at sim time `hitT`: Mango slides off the hood (the director's knockedOff clip), the lens cuts
   * to the deli bag on the sidewalk with him dropping into it, his ears pop out, the bag angrily chews, and the lens
   * cuts back to Cash chewing on the hood (his la-wu starts again just before: the director's smug chew).
   */
  loss(hitT: number): void {
    const G = E.lossGag
    const st = this.host.show(hitT)
    this.lossAt = st
    if (!this.bag.root.parent) this.scene?.add(this.bag.root)
    const B = layout.ending.bag
    this.bag.root.position.set(B.pos[0]!, B.pos[1]!, B.pos[2]!)
    this.bag.root.rotation.y = B.yawDeg * DEG
    this.bag.pose(0, 0, 0)
    this.bag.root.visible = true
    const { mango, cash } = this.host.cast
    // the knock-off contact frame: Mango's forepaws still planted from the fight go on the metal (the left sole was
    // 3.9 mm in it), and Cash's on the cut back to him (his right, 0.8-1.2 mm in it)
    this.pendingFits.push({ a: mango, t: hitT, planted: ['paw_L', 'paw_R'], lift: false })
    this.pendingFits.push({ a: cash, t: hitT + G.gloatAtMs, planted: ['paw_L', 'paw_R'], lift: false })
    // the slide goes on past the hood's edge before the drop (the clip alone dropped him through the fender)
    this.host.at(hitT + 240, () => {
      // on Mango's anim time like the knockedOff clip it extends (his hit-pause freezes still stand until the cut)
      const t0 = mango.animTime(this.host.show(hitT + 240))
      mango.layer = (p, n) => {
        const slide = ramp(n - t0, 60, 520, 'in')
        p.root.z += -0.5 * slide
      }
    })
    this.host.at(hitT + G.cutAtMs, () => {
      // Mango is in the bag: sitting low inside it, only the ear tips will clear the rim
      mango.clearClips()
      mango.chew = null
      mango.stance = 'sit'
      mango.focus = null
      mango.gaze = null
      mango.lookAt = new THREE.Vector3(...(layout.cameras.lossBag.pos as [number, number, number]))
      this.lift.delete(mango)
      const bagQ = this.bag.root.quaternion
      // 1 cm forward of the bag's centre. Risen to peek he measures 40 cm from forepaws to rump below the rim: his rump
      // keeps 15 mm inside the back wall at the pop's overshoot and his front 5 cm inside the front wall (as before the
      // bag grew), so the top folding shut on each chew still closes in front of his face (every skinned vertex measured)
      const inBag = this.v.set(0, 0, 0.01).applyQuaternion(bagQ).add(this.bag.root.position)
      mango.holder.position.set(inBag.x, B.pos[1]! - 0.3, inBag.z)
      mango.holder.rotation.y = (B.yawDeg + 8) * DEG
      mango.plant()
      mango.layer = (p, n) => this.bagLayer(p, n - st)
      if (!this.host.replay()) this.host.cam.cut('lossBag', this.host.show(hitT + G.cutAtMs))
      this.host.cue('duckSwish', hitT + G.cutAtMs, { pan: -0.4 })
      this.host.cue('catStartle', hitT + G.cutAtMs + 30, { who: 'mango' })
    })
    this.host.at(hitT + G.landAtMs, () => {
      this.host.cue('struck', hitT + G.landAtMs, { pan: -0.4 })
      // the paper takes him: a crunch on the landing
      this.host.cue('paperCrunch', hitT + G.landAtMs + 10, { pan: -0.4 })
    })
    this.host.at(hitT + G.earsAtMs, () => this.host.cue('collarTick', hitT + G.earsAtMs + 40))
    for (let i = 0; i < G.chews; i++) {
      const ct = hitT + G.chewAtMs + i * G.chewBeatMs
      // R2-14: a paper bag bites in paper. Each bite is a crunch of the rim folding shut (the harder, even bites a full
      // crunch, the others the thin crinkle); a faint gum smack (0.3, was 0.9) sits under each, the echo of Cash's
      // chew, never the wet layer on top
      const hard = i % 2 === 0
      this.host.at(ct, () => {
        this.host.cue('paperCrunch', ct + 50, hard ? { pan: -0.4 } : { pan: -0.4, soft: true })
        this.host.cue('smack', ct + 60, { intensity: 0.3, pan: -0.4 })
      })
      // Mango's muffled protest under every other bite
      if (i % 2 === 1) this.host.at(ct + 120, () => this.host.cue('catGrumble', ct + 120, { who: 'mango' }))
    }
    this.host.at(hitT + G.chewAtMs - 80, () => this.host.cue('catGrumble', hitT + G.chewAtMs - 80, { who: 'mango' }))
    // the button: back on the hood, Cash chewing, smug (the bag goes on off screen)
    this.host.at(hitT + G.gloatAtMs, () => {
      if (!this.host.replay()) this.host.cam.cut('lossGloat', this.host.show(hitT + G.gloatAtMs))
    })
  }

  /** Chew closure (0 open .. 1 shut) of the bag, ms after the knock-off. */
  private chewK(ms: number): number {
    const G = E.lossGag
    const i = Math.floor((ms - G.chewAtMs) / G.chewBeatMs)
    if (ms < G.chewAtMs || i >= G.chews) return 0
    const u = (ms - G.chewAtMs - i * G.chewBeatMs) / G.chewBeatMs
    // snap shut (35%), grind, open slower; every other chew a little harder (angry)
    const shut = u < 0.35 ? ramp(u, 0, 0.35, 'out') : 1 - ramp(u, 0.5, 1, 'inOut')
    return shut * (i % 2 === 0 ? 0.95 : 0.75)
  }

  private bagLayer(p: Pose, ms: number): void {
    const G = E.lossGag
    // the drop: from dropM above his seat at the cut, falling faster and faster into the bag; arms up, legs dangling,
    // mouth open, nothing planted (the stance's planted paws would pin him to the bag's floor)
    const fall = 1 - ramp(ms, G.cutAtMs, G.landAtMs, 'in')
    if (fall > 0) {
      p.root.y += G.dropM * fall
      p.plant.pawL = 0
      p.plant.pawR = 0
      p.plant.footL = 0
      p.plant.footR = 0
      p.rot('upperarm_L', -140, 0, 30).rot('forearm_L', -25)
      p.rot('upperarm_R', -140, 0, -30).rot('forearm_R', -25)
      p.rot('thigh_L', 25, 0, 10).rot('thigh_R', 25, 0, -10).rot('shin_L', -30).rot('shin_R', -30)
      p.jawOpen += 22
      p.ears(-0.3, 0, 0)
      p.lids(0)
    }
    // inside the bag: ears pop up over the rim (overshoot), then duck under each chew
    const pop = curve(ms, [
      [G.earsAtMs, 0],
      [G.earsAtMs + 110, 1.15, 'out'],
      [G.earsAtMs + 260, 1, 'inOut'],
    ])
    const chew = this.chewK(ms)
    p.root.y += 0.16 * pop - 0.07 * chew
    // angry: ears flatten as the chewing starts, brows down
    const mad = ramp(ms, G.chewAtMs - 200, G.chewAtMs + 200, 'inOut')
    p.ears(0.1 + 0.5 * mad, 0.15 + 0.5 * mad, 0)
    p.morph('brow_angry', 0.8 * mad)
    // squeezed by every bite: eyes screwed shut on it, open again in a glare
    if (fall <= 0) p.lids(0.3 + 0.6 * chew)
    // the tail stays in the bag: a tuck still swept it out through the back wall (a cat's tail is longer than the bag is
    // deep), so it folds away to its root once his hips are inside, below the rim (it streams up behind him as he falls)
    if (ms >= G.landAtMs - 70) p.scl('tail_1', 0.02)
    else p.rot('tail_1', -60).rot('tail_2', -10)
  }

  private updateLossGag(ms: number): void {
    const bag = this.bag
    const G = E.lossGag
    const rm = this.host.reducedMotion()
    // the landing: a squash and a rebound wobble
    const land = ms >= G.landAtMs ? Math.exp(-(ms - G.landAtMs) / 220) * Math.cos((ms - G.landAtMs) / 55) : 0
    const chew = this.chewK(ms)
    const squash = (rm ? 0.4 : 1) * (0.6 * land + 0.35 * chew)
    const i = Math.floor((ms - G.chewAtMs) / G.chewBeatMs)
    const side = i % 2 === 0 ? 1 : -1
    const lean = rm ? 0 : chew * 0.06 * side + land * 0.03
    // the grind: the mouth's top slides to the bite side and that side's cheek bulges, alternating like Cash's chew
    bag.pose(chew, squash, lean, (rm ? 0.5 : 1) * chew * side)
  }

  /**
   * Diagnostics for the probe and the e2e: the gags on this round, the fits and, with `withGaps`, every visible cat's
   * lowest signed gap to the hood as posed now (m, per contact group; skins every vertex on the CPU, so probes only).
   */
  info(withGaps = false): EndingInfo {
    const gaps: EndingInfo['gaps'] = {}
    const shell: EndingInfo['shell'] = {}
    if (withGaps) {
      const { mango, cash, sleeper } = this.host.cast
      for (const [k, a] of [['mango', mango], ['cash', cash], ['sleeper', sleeper]] as const) {
        gaps[k] = this.gaps(a)
        const r = this.shellGap(a)
        if (r) shell[k] = r
      }
    }
    const screen: EndingInfo['screen'] = {}
    const cam = this.host.cam.camera
    cam.updateMatrixWorld()
    const at = (p: THREE.Vector3): [number, number] => {
      p.project(cam)
      return [Math.round(((p.x + 1) / 2) * 1000) / 1000, Math.round(((1 - p.y) / 2) * 1000) / 1000]
    }
    const { mango, cash, sleeper } = this.host.cast
    for (const [k, a] of [['mango', mango], ['cash', cash], ['sleeper', sleeper]] as const) {
      if (!a.holder.visible) continue
      a.holder.updateWorldMatrix(true, true)
      const o: Record<string, [number, number]> = {}
      for (const b of ['head', 'ear_L', 'ear_R', 'eye_L', 'eye_R']) o[b] = at(a.rig.worldPos(b, this.v))
      screen[k] = o
    }
    if (this.card.root.visible) screen.card = { centre: at(_box.setFromObject(this.card.root).getCenter(this.v)) }
    return {
      screen,
      sleeperAt: this.sleeperAt,
      victoryAt: this.victoryAt,
      lossAt: this.lossAt,
      bagVisible: this.bag.root.visible,
      cardVisible: this.card.root.visible,
      fits: this.fits.slice(),
      bag: { ...BAG },
      gaps,
      shell,
    }
  }
}
