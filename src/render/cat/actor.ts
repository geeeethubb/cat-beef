// CatActor: layered procedural performance on the shared feline rig.
// Layers (in order): stance → breathing → tension tilt → chew / taunt → clips (actions) → face defaults →
// secondary springs → FK apply → eye look-at → hand-off blend → IK (planted paws, strike targets) → chain physics.
// All timing is in sim ms; hit-pause freezes only this actor's animation time.
import * as THREE from 'three'
import { CatRig, MORPHS } from './rig.ts'
import { Pose, type Side } from './pose.ts'
import { Spring, Spring2 } from './springs.ts'
import { solveTwoBone, setWorldQuaternion } from './ik.ts'
import { clamp01, ease, envelope, handOffStart, handOffWeight, noise1, ramp } from './curves.ts'
import { createGoldChain, defaultChainLoop, type GoldChain } from './chain.ts'
import { CLIPS, applyRear, resolveReach, shiftWeight, type ClipDef, type ClipName } from './actions.ts'
import { HEAD_PROXY, boxGap, clearDistance, cloudGap, freeDistance, type Gap, type HeadProxy } from './headProxy.ts'
import { acting, actingV2, ending as ENDING } from '../../tuning.ts'

/** A bone's local transform (inertialized hand-offs). */
interface BoneXf {
  q: THREE.Quaternion
  p: THREE.Vector3
  s: THREE.Vector3
}
const newXf = (): BoneXf => ({ q: new THREE.Quaternion(), p: new THREE.Vector3(), s: new THREE.Vector3() })

export type Style = 'mango' | 'cash' | 'spectator' | 'sleeper'
export type Stance = 'fight' | 'sit' | 'curl' | 'free'

export interface ClipInstance {
  name: ClipName
  /** Start in anim time (freeze-adjusted). */
  start: number
  data: Record<string, unknown>
}

/** One la-wu syllable for the jaw (same beats as the audio: src/audio/pattern.ts). */
export interface JawBeat {
  /** Onset (ms): the jaw starts opening. */
  t: number
  /** Voiced length (ms); the jaw snaps shut (gum smack) at t + durMs unless the beat is cut by the tell. */
  durMs: number
  syllable: 'la' | 'wu'
  /** Chopped by the tell: the jaw is still open when the silence hits. */
  cut: boolean
}

/**
 * One recorded phrase for the jaw (V2: src/audio/chew.ts jawTrack): the take's mouth opening and lip rounding every
 * `stepMs` from `t`, until `end` (a planned fade closes the mouth over its last `fadeMs`), and its widest openings
 * (sim ms), which an ear flicks after.
 */
export interface JawTrack {
  readonly t: number
  readonly end: number
  readonly fadeMs: number
  readonly stepMs: number
  readonly open: readonly number[]
  readonly round: readonly number[]
  readonly peaks: readonly number[]
}

export interface ChewPlan {
  start: number
  /** Tell start: the jaw stops dead here. */
  end: number
  beats: JawBeat[]
  ex: number
  /** V2: the jaw follows these phrases (beats then unused); between them the lips work the gum sideways. */
  voice?: readonly JawTrack[]
}

const LID_CLOSED_DEG = 58
/**
 * Clips whose lids are expression, not the resting glare: a squeeze on a hit, a squint, a smug or dazed half-shut look.
 * While one runs the duel's lid cap (actingV2.eyes.lidMax) is off.
 */
/**
 * Clips that stand the fighter up out of V2's fighting crouch (actingV2.crouch) while they run: the strikes, the duck's
 * own flattening, the hit reactions, the rear-up's counters and the ending's poses. The crouch weight eases toward 0
 * while one runs and back to 1 after (actingV2.crouch.easeMs), so a hand-off never pops.
 */
const CROUCH_OFF: ReadonlySet<string> = new Set([
  'strike', 'paw', 'slap', 'bap', 'pancake', 'duck', 'hitReact', 'struck', 'finisherWindup', 'finisherSwing', 'finisherWhiff',
  'launch', 'inBoxes', 'victory', 'smug', 'outraged', 'knockedOff', 'startle', 'dread', 'flee', 'noseIn', 'lick', 'boop',
])
const LID_ACCENTS: ReadonlySet<string> = new Set([
  'boop', 'lick', 'duck', 'pancake', 'wobble', 'hitReact', 'struck', 'growl', 'finisherWindup', 'finisherSwing', 'finisherWhiff',
  'launch', 'inBoxes', 'victory', 'smug', 'outraged', 'knockedOff', 'startle', 'dread', 'flinch', 'ooh', 'flee',
])
const DEG = Math.PI / 180
/** How far the sleeper's belly-down body sinks to rest on the hood (legs folded under it), m. */
const CURL_DROP = 0.15
/** Per-joint pitch that lays the rest tail (a vertical "?") flat behind the hips, and the wrap per joint (deg). */
const CURL_TAIL_FLAT = [-52, -20, -21, -22, -23, -20]
const CURL_TAIL_WRAP = -36
const _v = new THREE.Vector3()
const _v2 = new THREE.Vector3()
const _v3 = new THREE.Vector3()
const _v4 = new THREE.Vector3()
const _v5 = new THREE.Vector3()
const _v6 = new THREE.Vector3()
const _s1 = new THREE.Vector3()
const _s2 = new THREE.Vector3()
const _s3 = new THREE.Vector3()
const _s4 = new THREE.Vector3()
const _q = new THREE.Quaternion()
const _qb = new THREE.Quaternion()
const _m = new THREE.Matrix4()
const _gap: Gap = { d: 0, nx: 0, ny: 0, nz: 0 }
const PROXY_BONES = ['head', 'jaw', 'ear_L', 'ear_R'] as const

export class CatActor {
  readonly pose = new Pose()
  readonly clips: ClipInstance[] = []
  stance: Stance = 'fight'
  rival: CatActor | null = null
  /** Overrides the rival as the head/eye target (e.g. both rivals glaring at the sleeper). */
  focus: CatActor | null = null
  /** World point that overrides focus and rival for the head and eyes (e.g. a victory look down the lens). */
  gaze: THREE.Vector3 | null = null
  /** World point the eyes track when there is no rival (spectators). */
  lookAt: THREE.Vector3 | null = null
  /**
   * Extra pose layer after the clips (the ending's gags, src/game/ending.ts): `now` is this actor's anim time.
   * Deterministic in time; clearClips() removes it.
   */
  layer: ((p: Pose, now: number) => void) | null = null
  chew: ChewPlan | null = null
  /** Tension 0..1 drives progressive head tilts; set by the director. */
  tension = 0
  /** V2's fighting crouch (actingV2.crouch) for this round: 1 in a beginner round, 0 in a classic one (the director). */
  crouchK = 0
  /**
   * The lens's world position (the director points it at the live camera every frame): the eyeline cheat (Pose.lensCheat)
   * aims toward it. Null in the labs and node tests that never set it.
   */
  static lens: THREE.Vector3 | null = null
  /** Diagnostics: how far (deg) each eye's final aim is from the direction to the lens (NaN without a lens). */
  readonly eyeLensDeg = { L: Number.NaN, R: Number.NaN }
  /** The crouch the running clips allow, eased (CROUCH_OFF). */
  private crouchW = 1
  /** Face-off intensity of the fight stance (anim time ramp from `from` to `to`); see setFaceOff. */
  private readonly faceOff = { from: 1, to: 1, t0: 0, ms: 1 }
  /** Hit-pause intervals [start, end) in sim ms. */
  readonly freezes: Array<[number, number]> = []
  /** World offset of the surface the cat stands on (car suspension bounce). Moves planted contacts too. */
  readonly ground = new THREE.Vector3()
  /** distance (m) between each paw socket and its strike target after IK (diagnostics) */
  readonly ikResidual: Record<'L' | 'R', number> = { L: 0, R: 0 }
  /** This frame's lunge fit (diagnostics, m): lunge added to reach, lunge taken back off the rival's head (gap: headGap()). */
  readonly headClear = { onM: 0, pushM: 0 }
  private headX: THREE.Vector3 | null = null
  private readonly proxy: HeadProxy | null
  private cloud: Float32Array | null = null
  private cloudN = 0
  private dtSim = 0
  /** Base world position of the holder (the director adds `ground`). */
  readonly home = new THREE.Vector3()
  private lastNow = 0
  private animNow = 0
  private readonly planted = new Map<string, { pos: THREE.Vector3; quat: THREE.Quaternion }>()
  private readonly tail: Spring2[] = []
  private readonly earS = { L: new Spring2(5.5, 0.32), R: new Spring2(5.5, 0.32) }
  /** a: fan (forward/back), b: lift (deg); stiff enough to follow the chew beats */
  private readonly whisk = { L: new Spring2(13, 0.38), R: new Spring2(13, 0.38) }
  /**
   * Inertialized hand-offs: the final local transforms (and morphs) shown last frame. When an exclusive clip
   * replaces another (or the director asks), the offset from that pose to the new one decays over blendMs, so
   * a clip switch never teleports a bone; IK runs after it, so planted paws and contacts stay exact.
   */
  private readonly last = new Map<THREE.Object3D, BoneXf>()
  private readonly blendOff = new Map<THREE.Object3D, BoneXf>()
  private readonly lastMorph = new Map<string, number>()
  private readonly curMorph = new Map<string, number>()
  private readonly morphOff = new Map<string, number>()
  private hasLast = false
  /** Anim time of the pose held in `last` (the frame shown last): a hand-off decays from there. */
  private lastAt = 0
  private blendReq = 0
  private blendReqSnap = false
  private blendMs = 0
  private blendStart = 0
  private blendSnap = false
  private readonly headJolt = new Spring2(7, 0.45)
  private readonly bodyJolt = new Spring(4.5, 0.38)
  private prevPelvis = new THREE.Vector3()
  private prevHead = new THREE.Vector3()
  private pelvisVel = new THREE.Vector3()
  private headVel = new THREE.Vector3()
  /** Set by plant(): the next posed frame seeds the velocity trackers (no velocity across a cut). */
  private reseed = false
  private nextBlink = 0
  private blinkUntil = 0
  chain: GoldChain | null = null

  readonly name: string
  readonly style: Style
  readonly rig: CatRig
  /** Object placed in the world (position, yaw). The rig root is its child. */
  readonly holder: THREE.Object3D
  readonly seed: number
  /** Offset of the idle cycles (cat-performance: rival offset by 370 ms). */
  readonly phase: number
  /**
   * Which side of the cat the combat lens is on (+1 = its left, −1 = its right): Mango (left of frame, facing
   * right) shows the lens his right side, Cash his left. Head turns and tilts that open the face use it.
   */
  readonly lensSide: 1 | -1

  constructor(name: string, style: Style, rig: CatRig, holder: THREE.Object3D, seed: number, phase = 0) {
    this.name = name
    this.style = style
    this.rig = rig
    this.holder = holder
    this.seed = seed
    this.phase = phase
    this.lensSide = style === 'mango' ? -1 : 1
    this.proxy = style === 'mango' || style === 'cash' ? HEAD_PROXY[style] : null
    for (let i = 0; i < 6; i++) this.tail.push(new Spring2(2.2 + i * 0.35, 0.28))
    this.nextBlink = 1500 + (seed % 1000)
  }

  /** Attach Mango's chain. Uses the GLB's chain_guide vertices if present. */
  attachChain(envMap: THREE.Texture | null): void {
    const neck = this.rig.bone('neck')
    if (!neck) return
    let rest: THREE.Vector3[] | null = null
    const guide = this.rig.root.getObjectByName('chain_guide') as THREE.Mesh | undefined
    if (guide?.geometry) {
      guide.updateWorldMatrix(true, false)
      neck.updateWorldMatrix(true, false)
      const pos = guide.geometry.getAttribute('position')
      const toNeck = neck.matrixWorld.clone().invert().multiply(guide.matrixWorld)
      rest = []
      for (let i = 0; i < pos.count; i++) rest.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(toNeck))
      guide.visible = false
    }
    if (!rest || rest.length < 8) {
      // Fallback: ring around the neck base in the neck's local frame.
      this.holder.updateWorldMatrix(true, true)
      const c = this.rig.worldPos('socket_chain', new THREE.Vector3())
      const nk = this.rig.worldPos('neck', new THREE.Vector3())
      const local = neck.worldToLocal(nk.clone().lerp(c, 0.55))
      rest = defaultChainLoop(neck, local, 0.052, 0.028, 22)
    }
    const head = this.rig.bone('head')
    const chest = this.rig.bone('chest')
    const colliders = head ? [{ center: neck, offset: new THREE.Vector3(0, 0, 0.02), radius: 0.045 }] : []
    // the chest keeps the loose front links on the fur when he sits up (art 08) or rears (art 05)
    if (chest) colliders.push({ center: chest, offset: new THREE.Vector3(0, 0.01, 0.036), radius: 0.086 })
    this.chain = createGoldChain(neck, rest, envMap, colliders)
    this.holder.parent?.add(this.chain.mesh)
  }

  // ── time ────────────────────────────────────────────────────────────────
  /** Freeze this actor's pose (hit pause) for [start, start+ms) in sim time. */
  freeze(start: number, ms: number): void {
    if (ms > 0) this.freezes.push([start, start + ms])
  }
  animTime(simT: number): number {
    let frozen = 0
    for (const [a, b] of this.freezes) if (simT > a) frozen += Math.min(simT, b) - a
    return simT - frozen
  }

  // ── clips ───────────────────────────────────────────────────────────────
  play(name: ClipName, simStart: number, data: Record<string, unknown> = {}): void {
    const def: ClipDef = CLIPS[name]
    const displaced = def.exclusive ? this.stopGroup(def.group) : 0
    this.clips.push({ name, start: this.animTime(simStart), data })
    // a clip that replaces a running one starts from the pose on screen (inertialized), never a teleport
    const ms = def.blendMs ?? (displaced > 0 ? acting.blendMs : 0)
    if (ms > 0) this.blend(ms, def.snap)
  }
  stop(name: ClipName): void {
    for (let i = this.clips.length - 1; i >= 0; i--) if (this.clips[i]!.name === name) this.clips.splice(i, 1)
  }
  /** Remove every clip of a group; returns how many were running. */
  stopGroup(group: string): number {
    let n = 0
    for (let i = this.clips.length - 1; i >= 0; i--)
      if (CLIPS[this.clips[i]!.name].group === group) {
        this.clips.splice(i, 1)
        n++
      }
    return n
  }
  /**
   * Hand-off blend: the pose shown last decays into the new one over `ms` (anim time, from the time that pose
   * was shown). `snap` (input-driven, explosive): fast-out, so the very next frame already shows the new motion.
   */
  blend(ms: number, snap = false): void {
    this.blendReq = Math.max(this.blendReq, ms)
    if (snap) this.blendReqSnap = true
  }
  has(name: ClipName): boolean {
    return this.clips.some((c) => c.name === name)
  }
  /** Latest running instance of a clip, to steer it (release a growl, turn a strike into a whiff). */
  instance(name: ClipName): ClipInstance | undefined {
    for (let i = this.clips.length - 1; i >= 0; i--) if (this.clips[i]!.name === name) return this.clips[i]
    return undefined
  }
  /** Local (freeze-adjusted) clip time of a sim timestamp for a running instance. */
  localTime(inst: ClipInstance, simT: number): number {
    return this.animTime(simT) - inst.start
  }
  clearClips(): void {
    this.layer = null
    this.clips.length = 0
    this.freezes.length = 0
    this.blendReq = 0
    this.blendReqSnap = false
    this.blendMs = 0
    Object.assign(this.faceOff, { from: 1, to: 1, t0: 0, ms: 1 })
  }

  /**
   * Ease the fight stance's face-off (arched back, hackles, flat ears, bared teeth) toward `k` (0..1) over `ms`
   * from sim time `simT` (e.g. 0 once he has won and sits smug); `ms` 0 snaps it (a cut: the frame at `simT` is
   * already at `k`). clearClips() restores it to 1.
   */
  setFaceOff(k: number, simT: number, ms: number): void {
    const t = this.animTime(simT)
    const cur = ms > 0 ? this.faceOffAt(t) : k
    Object.assign(this.faceOff, { from: cur, to: k, t0: t, ms: Math.max(1, ms) })
  }
  private faceOffAt(now: number): number {
    const f = this.faceOff
    return f.from + (f.to - f.from) * ramp(now, f.t0, f.t0 + f.ms, 'inOut')
  }

  // ── placement ───────────────────────────────────────────────────────────
  /** Store world ground contacts for the paws at the current rest stance. Call after placing the holder. */
  plant(): void {
    this.home.copy(this.holder.position)
    this.ground.set(0, 0, 0)
    this.rig.resetPose()
    this.holder.updateWorldMatrix(true, true)
    for (const b of ['paw_L', 'paw_R', 'hock_L', 'hock_R']) {
      const bone = this.rig.bone(b)
      if (!bone) continue
      const pos = new THREE.Vector3()
      const quat = new THREE.Quaternion()
      bone.getWorldPosition(pos)
      bone.getWorldQuaternion(quat)
      this.planted.set(b, { pos, quat })
    }
    this.rig.worldPos('pelvis', this.prevPelvis)
    this.rig.worldPos('head', this.prevHead)
    this.chain?.reset()
    // a placement is a cut: nothing to blend from, and nothing to swing from. The tail and ears start at rest, and the
    // first posed frame seeds the velocity trackers: the rest pose read here, then the posed body, read as a
    // velocity, kicked the tail springs on the cut (HOOD STOLEN's rivals: 0.9 m/s at the hips)
    this.reseed = true
    for (const s of this.tail) s.reset()
    for (const s of [this.earS.L, this.earS.R, this.headJolt]) s.reset()
    this.bodyJolt.reset(0)
    this.hasLast = false
    this.blendReq = 0
    this.blendReqSnap = false
    this.blendMs = 0
  }

  /** World position of this cat's cheek socket on a side. */
  cheek(side: Side, out = new THREE.Vector3()): THREE.Vector3 {
    return this.rig.worldPos(`socket_cheek_${side}`, out)
  }
  headPos(out = new THREE.Vector3()): THREE.Vector3 {
    return this.rig.worldPos('socket_mouth', out)
  }

  // ── update ──────────────────────────────────────────────────────────────
  update(simNow: number): void {
    const dtSim = Math.max(0, Math.min(100, simNow - this.lastNow))
    this.lastNow = simNow
    const now = this.animTime(simNow)
    const dt = Math.max(0, Math.min(100, now - this.animNow))
    this.animNow = now
    const p = this.pose
    p.clear()

    this.layerStance(p, now)
    this.layerBreath(p, now)
    this.layerTension(p, now)
    if (this.chew) this.layerChew(p, now, this.chew)
    this.layerBlink(p, now)

    // clips
    for (let i = this.clips.length - 1; i >= 0; i--) {
      const c = this.clips[i]!
      const def = CLIPS[c.name]
      const t = now - c.start
      if (t > def.dur) {
        this.clips.splice(i, 1)
        continue
      }
      def.fn(p, t, this, c.data)
      if (LID_ACCENTS.has(c.name)) p.lidCap = 1
      if (CROUCH_OFF.has(c.name) && t >= 0) p.crouch = 0
    }
    if (this.layer) this.layer(p, now)
    // V2's fighting crouch, as far as the clips allow, before the rear-up and the lunges
    if (this.crouchK > 0 && this.stance === 'fight') this.applyCrouch(p, now, dt)

    // stance after clips: rear-up first, then the lunges that depend on it
    applyRear(p)
    resolveReach(p, this)
    shiftWeight(p)
    this.layerSecondary(p, dt)
    this.layerHeadAim(p)
    this.holder.position.copy(this.home).add(this.ground)
    this.apply(p)
    if (this.reseed) {
      this.reseed = false
      this.settle()
      // the chain as well, on the placement's first posed frame: plant() seated it on the pose from before the
      // placement (the loss cut's knock-off pose), so Mango's drop into the bag trailed it straight up out of the shot
      this.chain?.reset()
    }
    this.blendPose(now)
    this.fitLunge(p)
    this.storeLast(now)
    this.dtSim = dtSim
  }

  /**
   * Inertialized hand-off on the FK pose, before IK: on a requested blend, capture the offset from last frame's
   * FK pose to this frame's and let it decay (anim time, so a hit pause holds it) from the time last frame was
   * shown, so the first frame of a new clip is already part way in (never a repeat of the previous pose):
   * smoothstep for acting hand-offs, fast-out for snap clips. IK then solves planted paws and strike targets on
   * the blended body, so contacts stay exact. Both sides of the offset are pre-IK: a partially weighted plant or
   * target is never applied on top of last frame's IK result, and every actor is blended before any of them
   * reads a rival's cheek in solveContacts. Target and plant weights blend through their own clip ramps.
   * Returns true while an offset is being applied.
   */
  private blendPose(now: number): boolean {
    const rig = this.rig
    if (this.blendReq > 0) {
      if (this.hasLast) {
        for (const r of rig.rest.values()) {
          const b = r.bone
          const l = this.last.get(b)
          if (!l) continue
          let o = this.blendOff.get(b)
          if (!o) {
            o = newXf()
            this.blendOff.set(b, o)
          }
          // last = offset · current (local); "last" already carries any offset still decaying from before
          o.q.copy(b.quaternion).invert().premultiply(l.q)
          o.p.subVectors(l.p, b.position)
          o.s.subVectors(l.s, b.scale)
        }
        for (const [m, v] of this.curMorph) this.morphOff.set(m, (this.lastMorph.get(m) ?? v) - v)
        this.blendStart = handOffStart(now, this.lastAt)
        this.blendMs = this.blendReq
        this.blendSnap = this.blendReqSnap
      }
      this.blendReq = 0
      this.blendReqSnap = false
    }
    if (this.blendMs <= 0) return false
    const u = (now - this.blendStart) / this.blendMs
    if (u >= 1) {
      this.blendMs = 0
      return false
    }
    const w = handOffWeight(u, this.blendSnap)
    for (const [b, o] of this.blendOff) {
      _qb.identity().slerp(o.q, w)
      b.quaternion.premultiply(_qb)
      b.position.addScaledVector(o.p, w)
      b.scale.addScaledVector(o.s, w)
    }
    for (const [m, off] of this.morphOff) {
      const v = Math.min(1, Math.max(0, (this.curMorph.get(m) ?? 0) + off * w))
      this.curMorph.set(m, v)
      rig.morph(m, v)
    }
    this.holder.updateWorldMatrix(true, true)
    return true
  }

  /** Remember this frame's FK pose (blended, before IK), the source of the next hand-off blend. */
  private storeLast(now: number): void {
    this.lastAt = now
    for (const r of this.rig.rest.values()) {
      const b = r.bone
      let l = this.last.get(b)
      if (!l) {
        l = newXf()
        this.last.set(b, l)
      }
      l.q.copy(b.quaternion)
      l.p.copy(b.position)
      l.s.copy(b.scale)
    }
    for (const [m, v] of this.curMorph) this.lastMorph.set(m, v)
    this.hasLast = true
  }

  /** True while a hand-off blend is decaying (diagnostics, tests). */
  get blending(): boolean {
    return this.blendMs > 0 || this.blendReq > 0
  }

  /**
   * World positions of this cat's head proxy points (headProxy.ts) from the current bone matrices, as a flat xyz
   * list of headCloudN points; null for cats without a proxy (sleeper, spectators).
   */
  headCloud(): Float32Array | null {
    const proxy = this.proxy
    if (!proxy) return null
    if (!this.cloud) {
      let n = 0
      for (const b of PROXY_BONES) n += proxy[b].length
      this.cloud = new Float32Array(n)
    }
    const out = this.cloud
    let k = 0
    for (const name of PROXY_BONES) {
      const bone = this.rig.bone(name)
      if (!bone) continue
      const m = bone.matrixWorld.elements
      const pts = proxy[name]
      for (let i = 0; i < pts.length; i += 3) {
        const x = pts[i]! / 1000
        const y = pts[i + 1]! / 1000
        const z = pts[i + 2]! / 1000
        out[k++] = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!
        out[k++] = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!
        out[k++] = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!
      }
    }
    this.cloudN = k / 3
    return out
  }

  /** Point count of the last headCloud(). */
  get headCloudN(): number {
    return this.cloudN
  }

  /** Smallest distance (m) between this cat's head proxy and its rival's as posed now (diagnostics, probes). */
  headGap(cutoff = 0.5): number {
    const rival = this.rival
    const a = this.headCloud()
    const b = rival?.headCloud()
    if (!a || !b || !rival) return Infinity
    return cloudGap(a, this.cloudN, b, rival.headCloudN, cutoff, _gap).d
  }

  /**
   * Fit the lunge to the arm and the heads (GAME.md: plausible reach, the shoulders and the arm do the work). The
   * clips plan a lunge from the rest shoulder; after the FK pose (and any hand-off) the body is moved along the
   * lunge's own line: on, by what the arm would still lack at each fitted request's full lunge (scaled by the
   * request's progress and fit weight, so it grows and fades with the lunge and never steps), but never past
   * acting.reach.lungeMaxM nor into the rival's head; then back by just enough (at most all of it) if this cat's
   * head is within acting.reach.headGapM of the rival's (proxy points). The arm and the contact smear close the
   * rest in the IK pass. The rival's head is as posed this frame for Cash (Mango poses first), a frame old for Mango.
   */
  private fitLunge(p: Pose): void {
    const diag = this.headClear
    diag.pushM = 0
    diag.onM = 0
    const rival = this.rival
    const root = this.rig.rest.get('root')
    if (!rival || !rival.holder.visible || !root || p.lunge.m <= 1e-4) return
    const R = acting.reach
    const want = R.headGapM
    // forward along the lunge: model frame, and in the world (the model frame's matrix is current after apply())
    const fm = _s1.set(p.lunge.x, 0, p.lunge.z).normalize()
    const f = _v4.copy(fm).transformDirection(this.rig.root.matrixWorld)
    const a = this.headCloud()
    const b = rival.headCloud()
    const na = this.cloudN
    const nb = rival.headCloudN
    let s = 0
    // 1) on toward a goal the planned lunge leaves out of the arm's (rest-length) reach
    const left = Math.max(0, R.lungeMaxM - p.lunge.m)
    if (left > 0) {
      let on = 0
      for (const r of p.reach) {
        const up = this.rig.bone(`upperarm_${r.side}`)
        const fo = this.rig.bone(`forearm_${r.side}`)
        const pw = this.rig.bone(`socket_paw_${r.side}`)
        if (r.fit <= 0 || !up || !fo || !pw) continue
        // (world matrices are current: apply() and the hand-off just updated the skeleton)
        const sh = _v.setFromMatrixPosition(up.matrixWorld)
        const el = _v2.setFromMatrixPosition(fo.matrixWorld)
        const pad = _v3.setFromMatrixPosition(pw.matrixWorld)
        // (the foreleg's own length: V3 never lengthens it)
        const arm = (sh.distanceTo(el) + el.distanceTo(pad)) * 0.985
        const d = _v2.subVectors(r.goal, sh)
        const fd = f.dot(d)
        const disc = fd * fd - d.lengthSq() + arm * arm
        // smallest move that brings the goal within reach (or the closest approach along the line), less the
        // lunge this request still has to come
        const short = (disc >= 0 ? fd - Math.sqrt(disc) : fd) - r.rest
        if (short > 0) on = Math.max(on, Math.min(1, r.k) * Math.min(1, r.fit) * short)
      }
      on = Math.min(left, on)
      if (on > 0 && a && b && boxGap(a, na, b, nb) < want + on) on = freeDistance(a, na, b, nb, f.x, f.y, f.z, want, on)
      s = on
      diag.onM = on
    }
    // 2) back off the rival's head
    if (a && b) {
      if (s > 0) for (let i = 0; i < 3 * na; i += 3) {
        a[i] = a[i]! + f.x * s
        a[i + 1] = a[i + 1]! + f.y * s
        a[i + 2] = a[i + 2]! + f.z * s
      }
      // (already clear: nothing to take back, the common case away from contact)
      const near = boxGap(a, na, b, nb) < want && cloudGap(a, na, b, nb, want, _gap).d < want
      const back = near ? clearDistance(a, na, b, nb, -f.x, -f.y, -f.z, want, p.lunge.m + s) : 0
      s -= back
      diag.pushM = back
    }
    if (Math.abs(s) > 1e-5) {
      // the move along the model-frame lunge line, into the root joint's offset frame (as rig.offset)
      const m = _v3.copy(fm).multiplyScalar(s).applyQuaternion(root.parentRestInv)
      root.bone.position.add(m)
      root.bone.updateMatrix()
      // a pure translation of the root: every world matrix under it shifts by the same world vector (cheaper than
      // recomposing the whole skeleton)
      const dx = f.x * s, dy = f.y * s, dz = f.z * s
      root.bone.traverse((o) => {
        const e = o.matrixWorld.elements
        e[12] = e[12]! + dx
        e[13] = e[13]! + dy
        e[14] = e[14]! + dz
      })
    }
  }

  /**
   * Late pass, after EVERY actor has run update() this frame: contact correction, IK (strike targets and
   * planted paws/feet) and the chain. Split out so a paw reads its rival's cheek as posed this frame.
   */
  solveContacts(): void {
    const p = this.pose
    for (const s of ['L', 'R'] as const) {
      const tgt = p.target[s]
      const tr = tgt?.track
      if (!tgt || !tr) continue
      const delta = tr.actor.rig.worldPos(tr.socket, _v3).sub(tr.ref)
      const hit = tr.latch?.hit
      if (tr.latch && hit instanceof THREE.Vector3) {
        if (!tr.latch.hitFixed) {
          hit.add(delta)
          if (tgt.pos !== hit) tgt.pos.add(delta)
          tr.latch.hitFixed = true
        }
      } else if (tr.k > 0) tgt.pos.addScaledVector(delta, tr.k)
    }

    // IK: plant paws, or reach strike targets
    this.solveLimbs(_v.set(1, 0, 0).applyQuaternion(this.holder.getWorldQuaternion(_q)))
    if (this.chain) this.chain.update(this.dtSim)
  }

  /** Forepaw strike targets or plants, then hind-foot plants. */
  private solveLimbs(leftAxis: THREE.Vector3): void {
    const p = this.pose
    const rig = this.rig
    for (const s of ['L', 'R'] as const) {
      const up = rig.bone(`upperarm_${s}`)
      const fo = rig.bone(`forearm_${s}`)
      const pw = rig.bone(`paw_${s}`)
      if (!up || !fo || !pw) continue
      const tgt = p.target[s]
      const plantW = s === 'L' ? p.plant.pawL : p.plant.pawR
      const pl = this.planted.get(`paw_${s}`)
      if (tgt && tgt.w > 0) {
        // the paw SOCKET (pad contact point) is the end effector: it lands exactly on the target
        const eff = rig.bone(`socket_paw_${s}`) ?? pw
        const base = eff.getWorldPosition(_v3)
        const w = Math.min(1, tgt.w)
        // a target fading out hands the paw to its plant (where it lands), not to the hanging FK pose, so the
        // replant at w = 0 never jumps
        const handOff = pl && plantW > 0 && w < 1 ? Math.min(1, plantW) : 0
        if (handOff > 0) base.lerp(this.plantedSocket(pw, eff, pl!, _v4), handOff)
        const goal = base.lerp(tgt.pos, w)
        // the body brought the shoulder as close as it goes; the shoulder blade slides the rest (never the arm bones)
        this.slideScapula(up, fo, eff, goal, w)
        this.ikResidual[s] = solveTwoBone(up, fo, eff, goal, leftAxis, 1)
        if (handOff > 0) setWorldQuaternion(pw, pl!.quat, handOff * (1 - w))
      } else if (pl && plantW > 0) {
        const goal = _v2.copy(pl.pos).add(this.ground)
        // a raised shoulder must not float the paw: the blade slides down toward it (the foreleg keeps its length)
        this.slideScapula(up, fo, pw, goal, plantW)
        solveTwoBone(up, fo, pw, goal, leftAxis, plantW)
        setWorldQuaternion(pw, pl.quat, plantW)
      }
    }
    for (const s of ['L', 'R'] as const) {
      const th = rig.bone(`thigh_${s}`)
      const sh = rig.bone(`shin_${s}`)
      const ho = rig.bone(`hock_${s}`)
      const w = s === 'L' ? p.plant.footL : p.plant.footR
      const pl = this.planted.get(`hock_${s}`)
      if (!th || !sh || !ho || !pl || w <= 0) continue
      const tgt = _v2.copy(pl.pos).add(this.ground)
      if (w < 1) {
        // a partly planted hind foot (a strike's lunge slides it, a knock-off lifts it) goes the straight way between
        // where the clip puts it and its plant, solved fully to that point. Blending the leg's rotations instead swung
        // the foot round the hip on an arc that dipped under both ends: Cash's FK hock 11 mm above its plant came out
        // 17 mm under it at weight 0.45 (his hind foot 15 mm into the hood through the loss's KO strike)
        ho.getWorldPosition(_s1)
        solveTwoBone(th, sh, ho, _s2.lerpVectors(_s1, tgt, w), _v4.copy(leftAxis).negate(), 1)
        setWorldQuaternion(ho, pl.quat, w)
        continue
      }
      solveTwoBone(th, sh, ho, tgt, _v4.copy(leftAxis).negate(), w)
      setWorldQuaternion(ho, pl.quat, w)
    }
  }

  private layerStance(p: Pose, now: number): void {
    const t = now + this.phase
    switch (this.stance) {
      case 'fight': {
        // A standoff, not a greeting (art 02/04): on top of the base stance the face-off arches the back with the
        // hackles up, bottle-brushes the tail, turns the ears back and flat, lifts the lips off the teeth and
        // pushes the whiskers forward, heads held back off each other. Weight `w` (setFaceOff) relaxes it after
        // the bout (victory, back to chewing), so a winner sits smug instead of snarling.
        const F = acting.faceOff
        const w = this.faceOffAt(now)
        if (this.style === 'mango') {
          // cocky: chest up, chin up a touch, tail curled high (art 03/08)
          p.off('chest', 0, 0.006, 0.004 - 0.012 * w).rot('chest', -4, 0, 0).rot('neck', -6 - 2 * w).rot('head', 6 + w)
          tailCurve(p, [-24 - 6 * w, -18 - 6 * w, -10 - 4 * w, 12 - 2 * w, 26 + 2 * w, 34 + 6 * w], 0)
          p.ears(0.1 + (F.earsBack - 0.1) * w, F.earsFlat * w, 4 - 12 * w)
          p.lids(actingV2.eyes.mangoLids - 0.02 * w)
          p.lidCap = actingV2.eyes.lidMax
          p.eyeLimit = actingV2.eyes.limitDeg
          p.lidTilt += 14
          p.morph('brow_angry', 0.72 + 0.08 * w).morph('snarl', 0.52 * w).morph('nose_wrinkle', 0.34 * w)
          p.jawOpen += 3 * w
          p.whisker.fan += 12 * w
          p.whisker.lift += 3 * w
          if (w > 0) arch(p, F.archM * w)
        } else {
          // menacing: shoulders high, head low, wide stance (art 01), a bigger arch (the chest rises only as far
          // as the straight forelegs allow, or the planted forepaws float off the hood)
          p.off('chest', 0, 0.004, -0.008 * w).off('pelvis', 0, 0.006, 0).rot('chest', 2).rot('neck', 10 - 2 * w).rot('head', -2)
          p.rot('scapula_L', 0, 0, -3).rot('scapula_R', 0, 0, 3)
          tailCurve(p, [-34 - 2 * w, -22 - 4 * w, -8 - 2 * w, 6 + 2 * w, 14 + 4 * w, 24 + 4 * w], 0)
          p.ears(0.25 + (F.earsBack - 0.15) * w, 0.15 + (F.earsFlat - 0.15) * w, 10 - 20 * w)
          p.lids(actingV2.eyes.cashLids - 0.02 * w)
          p.lidCap = actingV2.eyes.lidMax
          p.eyeLimit = actingV2.eyes.limitDeg
          p.lidTilt += 18
          p.morph('brow_angry', 0.95).morph('snarl', 0.32 * w)
          p.whisker.fan += 8 * w
          p.whisker.lift += 2 * w
          if (w > 0) arch(p, F.archM * 1.25 * w)
        }
        // V2's eyeline cheat (actingV2.eyes): the eyes and a little of the head toward the lens, so the near pupil reads;
        // only while the eyes are on the rival (the ending's looks, focus and gaze, keep their own aim)
        if (this.crouchK > 0 && !this.focus && !this.gaze) {
          const E = actingV2.eyes
          const mango = this.style === 'mango'
          p.lensCheat = (mango ? E.cheatMango : E.cheatCash) * this.crouchK
          // the head's share eases out with the crouch while a strike, a duck or a hit reaction runs (CROUCH_OFF), so a
          // recoil never swings the turned head further out of the frame
          const turn = (mango ? E.headCheatMango : E.headCheatCash) * this.crouchK * this.crouchW * this.lensSide
          p.rot('neck', 0, 0.4 * turn, 0).rot('head', 0, 0.6 * turn, 0.2 * turn)
        }
        // V2: the hackles stand up along the back in the face-off (the GLB morph)
        if (this.crouchK > 0 && w > 0) p.morph('hackles', (this.style === 'mango' ? actingV2.hackles.mango : actingV2.hackles.cash) * this.crouchK * w)
        if (w > 0) {
          p.tailPuff = Math.max(p.tailPuff, 1 + (F.tailPuff - 1) * w)
          // hackles: the mid-back segment fluffs up; the chest scales back so the shoulders and head keep their size
          const h = 1 + (F.hackles - 1) * w
          p.scl('spine', h).scl('chest', 1 / h)
        }
        // slow weight shifts
        p.off('pelvis', 0.004 * noise1(t / 2300, this.seed), 0, 0).rot('spine', 0, 1.2 * noise1(t / 2900, this.seed + 3), 0)
        break
      }
      case 'sit': {
        p.off('pelvis', 0, -0.08, 0.02).rot('pelvis', -38).rot('spine', -14).rot('chest', -8).rot('neck', -4).rot('head', 16)
        p.plant.footL = 1
        p.plant.footR = 1
        tailCurve(p, [32, 16, 8, 6, 4, 2], 70)
        p.lids(0.25)
        break
      }
      case 'curl': {
        // art 07: asleep in a donut on the warm hood. Belly down on the metal, the body bends round to its left in
        // the ground plane (hips swung one way, shoulders and head the other) so the head comes back to face the
        // lens, chin down on the forepaws, which fold flat under it; the tail wraps round the front of the donut.
        // Eyes shut, a contented little smile, slow breathing (layerBreath). The height is not posed here: the
        // ending's contact solve (src/game/ending.ts) rests the lowest skinned vertex on the hood heightfield.
        const C = ENDING.curl
        p.root.yaw += C.rootYaw
        p.root.pitch += C.rootPitch
        p.root.roll += C.rootRoll
        p.root.y -= CURL_DROP
        p.rot('pelvis', ...C.pelvis).rot('spine', ...C.spine).rot('chest', ...C.chest).rot('neck', ...C.neck).rot('head', ...C.head)
        // the "?" of the rest tail laid flat on the hood, then wrapped round the front of the donut: each joint
        // curls about the world vertical, which in a joint's (pitched) frame mixes yaw and roll
        let pitch = 0
        for (let i = 0; i < 6; i++) {
          const rx = CURL_TAIL_FLAT[i]!
          const psi = (pitch + rx / 2) * DEG
          pitch += rx
          p.rot(`tail_${i + 1}`, rx, CURL_TAIL_WRAP * Math.cos(psi), -CURL_TAIL_WRAP * Math.sin(psi))
        }
        for (const s of ['L', 'R'] as const) {
          p.rot(`upperarm_${s}`, ...C.upperarm).rot(`forearm_${s}`, ...C.forearm).rot(`paw_${s}`, ...C.paw)
          if (s === 'R') p.rot('upperarm_R', ...C.upperarmR)
          p.rot(`thigh_${s}`, ...C.thigh).rot(`shin_${s}`, ...C.shin).rot(`hock_${s}`, ...C.hock)
        }
        Object.assign(p.plant, { pawL: 0, pawR: 0, footL: 0, footR: 0 })
        p.lids(1)
        p.morph('smug', 0.35).morph('brow_up', 0.2)
        p.look = 0
        p.headAim = 0
        p.ears(0.05, 0.2, 0)
        p.whisker.fan -= 8
        p.whisker.lift -= 4
        break
      }
      case 'free':
        Object.assign(p.plant, { pawL: 0, pawR: 0, footL: 0, footR: 0 })
        break
    }
  }

  /**
   * V2's fighting crouch (actingV2.crouch; art 01, 02, 03, 12, after the stance branch's crouch): the chest sinks
   * between the forelegs with the shoulder blades standing up out of the back line, the back arches, the neck reaches
   * low and forward with the head pitched back up on the glare, the elbows bend over the planted paws. Rotations and a
   * small root shift only: the planted paws and the IK keep the feet on the hood.
   */
  private applyCrouch(p: Pose, now: number, dt: number): void {
    if (this.style !== 'mango' && this.style !== 'cash') return
    const C = actingV2.crouch[this.style]
    const target = Math.max(0, Math.min(1, p.crouch))
    this.crouchW += (target - this.crouchW) * (1 - Math.exp(-dt / actingV2.crouch.easeMs))
    const k = this.crouchK * this.faceOffAt(now) * this.crouchW * (1 - Math.min(1, p.rear))
    if (k <= 0.001) return
    p.root.z -= C.rootBack * k
    p.rot('spine', C.chestDropDeg * k).rot('chest', -C.chestDropDeg * k)
    arch(p, C.archM * k)
    p.rot('neck', C.neckDeg * k).rot('head', C.headDeg * k)
    for (const s of ['L', 'R'] as const) p.rot(`upperarm_${s}`, 0.5 * C.elbowDeg * k).rot(`forearm_${s}`, -C.elbowDeg * k).rot(`paw_${s}`, 0.5 * C.elbowDeg * k)
    tailCurve(p, C.tail.map((a) => a * k), 0)
  }

  private layerBreath(p: Pose, now: number): void {
    const t = now + this.phase
    const period = this.stance === 'curl' ? acting.breathMs * 1.9 : acting.breathMs
    const b = Math.sin((t / period) * Math.PI * 2)
    if (this.stance === 'curl') {
      // asleep on the hood: the ribcage swells and settles, nothing lifts off the metal (the standing breath's chest
      // rise and tilt carried the folded forepaws 8 mm up off the hood)
      p.scl('chest', 1 + 0.016 * b).scl('spine', 1 + 0.006 * b).rot('head', -0.3 * b)
      return
    }
    p.off('chest', 0, 0.0025 * b, 0).rot('chest', -0.9 * b).rot('neck', 0.5 * b).rot('head', -0.35 * b)
    p.scl('spine', 1 + 0.012 * b)
  }

  private layerTension(p: Pose, now: number): void {
    if (this.stance !== 'fight') return
    // Progressive contrary head tilts: Mango tilts toward his left shoulder, Cash answers slower toward his
    // right; both tilt the far side down, so the face opens up to the lens instead of showing it the crown.
    const dir = this.lensSide
    const speed = this.style === 'mango' ? 1 : 0.72
    const sway = Math.sin(((now + this.phase) / 2600) * Math.PI * 2 * speed)
    const amp = 4 + 16 * this.tension
    p.rot('head', 0, 2 * sway * this.tension, dir * (amp * (0.55 + 0.45 * Math.abs(sway))))
    p.rot('neck', 0, 0, dir * amp * 0.35)
  }

  /**
   * One chew syllable at time `tq`: jaw opening 0..1, grind 0..1 (the sideways mash into the bite) and the
   * gum smack 0..1 as the bite closes. Open-close, like real chewing: a fast open (acting.chew.openMs), a short
   * hold on the vowel, then the bite closes all the way by bitePart of the voiced length and stays shut through
   * the smack and the gap to the next syllable (a visible shut frame between beats at 30-120 Hz). The syllable
   * the tell cuts is still open when the silence hits (layerChew snaps it shut).
   */
  private chewAt(c: ChewPlan, tq: number): { i: number; open: number; grind: number; smack: number } {
    const C = acting.chew
    let i = 0
    while (i + 1 < c.beats.length && c.beats[i + 1]!.t <= tq) i++
    const b = c.beats[i]!
    if (tq < b.t) return { i, open: 0, grind: 0, smack: 0 }
    const e = tq - b.t
    const voiced = b.durMs
    const atk = 1 - (1 - Math.min(1, e / C.openMs)) ** 3
    if (b.cut) return { i, open: atk * (1 - 0.35 * ramp(e, Math.min(voiced * 0.45, 90), voiced, 'in')), grind: ramp(e, 60, voiced, 'in'), smack: 0 }
    const shutAt = voiced * C.bitePart
    const bite = ramp(e, Math.min(voiced * 0.4, 80), shutAt, 'inOut')
    const smack = envelope(e - shutAt, 12, 20, 70)
    return { i, open: atk * (1 - bite), grind: Math.max(bite, 0) * (1 - ramp(e, voiced, voiced + 110, 'out')), smack }
  }

  private layerChew(p: Pose, now: number, c: ChewPlan): void {
    // Cash chews big and aggressive on the la-wu beats (the same beats drive the sound): chin up and face turned
    // toward the lens while the eyes stay on Mango (side-eye), a wide open-close jaw that grinds sideways into
    // each bite, the gum bulging one cheek, smug lids, teeth on the "la". At the tell (c.end) he falls silent:
    // the jaw snaps shut and the head snaps back to the rival.
    if (now < c.start || (c.beats.length === 0 && !c.voice?.length)) return
    const C = acting.chew
    const att = ramp(now, c.start, c.start + C.attitudeInMs, 'out') * (1 - ramp(now, c.end, c.end + C.tellSnapMs, 'snap'))
    if (att <= 0 && now >= c.end + C.tellShutMs) return
    // attitude: chin up, face toward the lens (neck leads), the near side of the face up
    const turn = C.faceTurnDeg * att * this.lensSide
    p.rot('neck', -0.35 * C.chinUpDeg * att, 0.4 * turn, 0).rot('head', -0.65 * C.chinUpDeg * att, 0.6 * turn, 0.25 * turn)
    p.lids(0.1 * att).morph('smug', 0.5 * att).morph('brow_angry', 0.1 * att)
    p.lidTilt += 4 * att
    if (att > 0.05) p.eyeLimit = Math.max(p.eyeLimit, C.sideEyeDeg)
    if (c.voice?.length) {
      this.chewVoice(p, now, c, c.voice, att)
      return
    }
    // jaw on the beats; after the tell it shuts from wherever it was
    const live = now < c.end
    const j = this.chewAt(c, live ? now : c.end)
    const shut = live ? 1 : 1 - ramp(now, c.end, c.end + C.tellShutMs, 'out')
    const open = j.open * shut
    const grind = j.grind * shut
    const smack = live ? j.smack : 0
    const b = c.beats[j.i]!
    const la = b.syllable === 'la'
    const side = j.i % 2 === 0 ? 1 : -1
    const prog = Math.min(1, (now - c.start) / Math.max(1, c.end - c.start))
    const amp = Math.min(C.maxDeg, (la ? C.laDeg : C.wuDeg) * (1 + 0.12 * prog + 0.05 * Math.min(3, c.ex)))
    // between syllables the bite clamps shut a few degrees past rest (lips sealed on the gum), so every beat
    // reads as open-close; the clamp relaxes with the attitude after the tell
    p.jawOpen += open * amp - C.shutDeg * (1 - open) * att
    // the lower jaw mashes the gum sideways into each bite, alternating sides
    p.jawSide += side * C.grindM * (0.3 + 0.7 * grind) * Math.max(open, 0.4 * grind)
    p.rot('jaw', 0, side * C.grindYawDeg * (0.25 * open + 0.75 * grind), side * 2.5 * open)
    // la = lip up off the fangs, wu = rounded lips; the gum bulges the cheek on the bite
    p.morph(la ? 'snarl' : 'mouth_wu', la ? 0.75 * open : 0.9 * open)
    p.morph(side > 0 ? 'cheek_puff_L' : 'cheek_puff_R', (0.35 + 0.65 * (1 - open)) * Math.max(att, shut))
    p.morph(side > 0 ? 'cheek_puff_R' : 'cheek_puff_L', 0.2 * open)
    // the head tips back as the jaw drops, rolls into the grind and nods on the smack; ears flick back on it
    p.rot('head', -3.5 * open + 2.2 * smack, side * 2 * grind, side * 3 * grind)
    p.rot('neck', -1 * open, 0, 0)
    p.ears(0.2 * open + 0.3 * smack, 0, -4 * open)
    p.lids(0.05 * open + 0.12 * smack)
  }

  /**
   * V2 chew: the jaw follows the recorded phrase (its annotated opening and lip rounding, 10 ms frames), one phrase
   * per breath, never restarting on a beat. Under it Cash chews his gum all chew long (the chewing is the visual joke,
   * SOUND.md): a chomp every 1/gumHz s, the jaw dropping gumOpenDeg and grinding shut sideways, alternate sides, the
   * cheek bulging and the head tilting and bobbing with each bite. Where the yowl opens wider than a chomp the yowl
   * shows; in its quiet tail and between phrases the chomps do (V2 review: with the mouth sealed between yowls the jaw
   * passed 12 degrees once a chew, against 8 to 10 times in V1). An ear flicks a moment after each widest opening.
   * After the tell (c.end) the jaw shuts from wherever it was.
   */
  private chewVoice(p: Pose, now: number, c: ChewPlan, voice: readonly JawTrack[], att: number): void {
    const C = acting.chew
    const live = now < c.end
    const tq = live ? now : c.end
    let open = 0
    let round = 0
    for (const k of voice) {
      if (tq < k.t || tq >= k.end + C.voiceShutMs) continue
      const x = Math.max(0, Math.min(tq, k.end) - k.t) / k.stepMs
      const i0 = Math.floor(x)
      const f = x - i0
      const at = (a: readonly number[]): number => (a[i0] ?? 0) * (1 - f) + (a[i0 + 1] ?? 0) * f
      let w = 1
      if (k.fadeMs > 0) w = Math.max(0, Math.min(1, (k.end - tq) / k.fadeMs))
      if (tq >= k.end) w *= 1 - (tq - k.end) / C.voiceShutMs
      open = Math.max(open, at(k.open) * w)
      round = Math.max(round, at(k.round) * w)
    }
    const shut = live ? 1 : 1 - ramp(now, c.end, c.end + C.tellShutMs, 'out')
    open *= shut
    round *= shut
    // the gum chomp: open fast, grind shut sideways, hold the bite; every other chomp to the other side
    const beat = ((tq - c.start) / 1000) * C.gumHz
    const n = Math.floor(beat)
    const u = beat - n
    const side = n % 2 === 0 ? 1 : -1
    const chomp = u < C.gumOpenPart ? ease('out', u / C.gumOpenPart) : 1 - ease('in', clamp01((u - C.gumOpenPart) / C.gumClosePart))
    const grind = u < C.gumOpenPart ? 0 : Math.sin(Math.PI * clamp01((u - C.gumOpenPart) / C.gumClosePart))
    const bite = u >= C.gumOpenPart + C.gumClosePart ? Math.sin((Math.PI * (u - C.gumOpenPart - C.gumClosePart)) / (1 - C.gumOpenPart - C.gumClosePart)) : 0
    const gum = att * shut
    // the side work (grind, cheek, tilt) gives way while the yowl opens wide
    const free = gum * clamp01(1 - open * 1.6)
    const prog = Math.min(1, (now - c.start) / Math.max(1, c.end - c.start))
    const amp = Math.min(C.maxDeg, C.laDeg * (1 + 0.12 * prog + 0.05 * Math.min(3, c.ex)))
    const jaw = Math.max(open * amp, chomp * C.gumOpenDeg * gum)
    // shut, the lips seal (shutDeg past rest: no mouth interior shows)
    p.jawOpen += jaw - C.shutDeg * Math.max(0, 1 - jaw / 7) * att
    p.jawSide += side * grind * C.gumSideM * free
    p.rot('jaw', 0, side * grind * C.grindYawDeg * 0.6 * free, side * grind * 2 * free)
    // the vowel: an open "AA" lifts the lip off the fangs, the closing "-oww" rounds the lips
    p.morph('snarl', 0.75 * open * (1 - round))
    p.morph('mouth_wu', 0.9 * round * Math.min(1, open * 2.5))
    // the gum bulges the cheek on the side the jaw grinds it to, most as the bite closes
    p.morph(side > 0 ? 'cheek_puff_L' : 'cheek_puff_R', (0.25 + 0.6 * Math.max(grind, bite)) * free + 0.15 * att * shut)
    // the head tips back as the mouth opens, tilts toward the grinding side and nods into each bite
    p.rot('head', -3.5 * open + C.gumBobDeg * bite * free, side * grind * 1.5 * free, side * C.gumTiltDeg * Math.max(grind, 0.6 * bite) * free)
    p.rot('neck', -1 * open, 0, 0)
    p.ears(0.15 * open, 0, -4 * open)
    let k = 0
    for (const tr of voice)
      for (const pk of tr.peaks) {
        const e = now - (pk + C.earFlickDelayMs)
        k++
        if (e > 0 && e < 280) p.ears(0.45, 0.1, -12, envelope(e, 45, 50, 170), k % 2 ? 'R' : 'L')
      }
    p.lids(0.05 * open + 0.06 * bite * free)
  }

  private layerBlink(p: Pose, now: number): void {
    if (now >= this.nextBlink) {
      this.blinkUntil = now + 130
      const r = (Math.sin((now + this.seed * 7.13) * 12.9898) * 43758.5453) % 1
      this.nextBlink = now + 2200 + Math.abs(r) * 3400
    }
    if (now < this.blinkUntil) {
      const u = 1 - Math.abs((this.blinkUntil - now - 65) / 65)
      p.blink = Math.max(0, u)
      p.lids(p.blink, 1)
    }
  }

  /**
   * Re-seed the velocity trackers from the body as it stands now, velocities zero: after a placement, or after a
   * contact fit moved a resting body (the move is a placement, not motion for the springs to follow).
   */
  settle(): void {
    this.holder.position.copy(this.home).add(this.ground)
    this.rig.worldPos('pelvis', this.prevPelvis)
    this.rig.worldPos('head', this.prevHead)
    this.pelvisVel.set(0, 0, 0)
    this.headVel.set(0, 0, 0)
  }

  private layerSecondary(p: Pose, dt: number): void {
    // velocities (world) of pelvis and head from the previous frame; a placement's first frame has none, and two
    // updates at one show time (a fit, then the frame) read none either (a sub-millisecond step read 1e10 m/s)
    if (this.reseed) {
      this.pelvisVel.set(0, 0, 0)
      this.headVel.set(0, 0, 0)
    } else if (dt >= 1) {
      this.rig.worldPos('pelvis', _v)
      this.pelvisVel.subVectors(_v, this.prevPelvis).divideScalar(dt / 1000)
      this.prevPelvis.copy(_v)
      this.rig.worldPos('head', _v2)
      this.headVel.subVectors(_v2, this.prevHead).divideScalar(dt / 1000)
      this.prevHead.copy(_v2)
    }
    // express velocities in the actor's local frame
    this.holder.getWorldQuaternion(_q).invert()
    const pv = _v.copy(this.pelvisVel).applyQuaternion(_q)
    const hv = _v2.copy(this.headVel).applyQuaternion(_q)
    const clampV = (x: number) => Math.max(-3, Math.min(3, x))
    // tail lags pelvis motion; tip swings further (follow-through)
    for (let i = 0; i < this.tail.length; i++) {
      const s = this.tail[i]!
      const g = 4 + i * 2.2
      s.step(clampV(pv.z) * g + clampV(pv.y) * g * 0.6, -clampV(pv.x) * g, dt)
      p.rot(`tail_${i + 1}`, s.a.x, s.b.x * 0.8, s.b.x * 0.3)
    }
    // ears lag the head
    for (const side of ['L', 'R'] as const) {
      const e = this.earS[side]
      e.step(clampV(hv.y) * 6 + clampV(hv.z) * 5, clampV(hv.x) * 7, dt)
      p.rot(`ear_${side}`, e.a.x, 0, e.b.x)
    }
    // whiskers fan out of the pads sideways (art 01: a flat fan off the muzzle): forward when alert and with every
    // jaw opening (the chew twitches them), pulled back flat along the cheek by a snarl, lagging the head a little.
    // They hold their fan near level in the world: a head rolled to open the face to the lens would otherwise
    // stand the near set up like antennae, so each set counters most of the roll its side of the head has (last
    // frame's head; a spring's worth of lag). Model-frame angles: the left set points +X, so forward is −ry and
    // up is +rz; the right set mirrors it.
    const W = acting.whiskers
    const snarl = Math.min(1, Math.max(0, p.m.get('snarl') ?? 0))
    const jaw = Math.max(0, Math.min(40, p.jawOpen))
    const fanT = p.whisker.fan + W.jawFan * jaw - W.snarlBack * snarl - clampV(hv.z) * 6
    const liftT = p.whisker.lift + W.jawLift * jaw + W.bias - clampV(hv.y) * 8
    const roll = this.headRollDeg()
    for (const side of ['L', 'R'] as const) {
      const sgn = side === 'L' ? 1 : -1
      const w = this.whisk[side]
      // elevation this side's outward axis has from the head's roll: + = this set points up
      const level = Math.max(-W.levelMaxDeg, Math.min(W.levelMaxDeg, W.level * sgn * roll))
      // a sideways head move sweeps the leading set back and the trailing set forward
      w.step(fanT - sgn * clampV(hv.x) * 5, liftT - level, dt)
      p.rot(`whisker_${side}`, 0, -sgn * w.a.x, sgn * w.b.x)
    }
    this.headJolt.step(0, 0, dt)
    p.rot('head', this.headJolt.a.x, this.headJolt.b.x, 0)
    this.bodyJolt.step(0, dt)
    p.off('chest', 0, 0, this.bodyJolt.x * 0.02)
  }

  /**
   * World elevation (deg) of the head's left axis (model +X) as the rig holds it now (last frame's pose): how far
   * the head is rolled left side up. 0 before the rig has a head.
   */
  private headRollDeg(): number {
    const head = this.rig.bone('head')
    const child = this.rig.rest.get('whisker_L') ?? this.rig.rest.get('jaw')
    if (!head || !child) return 0
    // the head's model-frame rest rotation is its children's parentRest: the model +X axis in the head's own frame
    // is that rest rotation's inverse applied to +X; its world direction is the head's world matrix applied to it
    // (read as last frame left it, no parent update)
    if (!this.headX) this.headX = new THREE.Vector3(1, 0, 0).applyQuaternion(_qb.copy(child.parentRest).invert())
    const v = _v4.copy(this.headX).transformDirection(head.matrixWorld)
    return Math.asin(Math.max(-1, Math.min(1, v.y))) / DEG
  }

  private layerHeadAim(p: Pose): void {
    const target = this.gaze ?? (this.focus ? this.focus.headPos(_v) : this.rival ? this.rival.headPos(_v) : this.lookAt)
    if (!target || p.headAim <= 0 || p.look <= 0) return
    // direction to the target in the holder (model) frame from the current head position
    this.rig.worldPos('head', _v2)
    const d = _v2.subVectors(target, _v2).applyQuaternion(this.holder.getWorldQuaternion(_q).invert())
    const yaw = Math.max(-55, Math.min(55, Math.atan2(d.x, d.z) / DEG))
    const pitch = Math.max(-28, Math.min(28, Math.atan2(-d.y, Math.hypot(d.x, d.z)) / DEG))
    const w = p.headAim * p.look
    p.rot('neck', pitch * 0.35 * w, yaw * 0.4 * w, 0).rot('head', pitch * 0.55 * w, yaw * 0.6 * w, 0)
  }

  /** Impulses from impacts (director/clips call these). */
  jolt(headPitch: number, headYaw: number, body = 0): void {
    this.headJolt.a.kick(headPitch)
    this.headJolt.b.kick(headYaw)
    this.bodyJolt.kick(body)
  }

  private apply(p: Pose): void {
    const rig = this.rig
    rig.resetPose()
    // root motion
    rig.offset('root', p.root.x, p.root.y, p.root.z)
    rig.rotate('root', { rx: p.root.pitch, ry: p.root.yaw, rz: p.root.roll })
    // dedicated channels folded into joints
    p.rot('jaw', p.jawOpen)
    p.off('jaw', p.jawSide, 0, 0)
    // the duel's open-eyed glare: outside a blink and an expressive clip the lids stop at p.lidCap
    const lidL = Math.min(1, Math.max(0, Math.min(p.lid.L - p.blink, p.lidCap) + p.blink))
    const lidR = Math.min(1, Math.max(0, Math.min(p.lid.R - p.blink, p.lidCap) + p.blink))
    // the angry tilt fades as the lid comes down, so a blink (or a squeeze) closes flat
    p.rot('lid_L', lidL * LID_CLOSED_DEG, 0, p.lidTilt * (1 - 0.8 * lidL * lidL))
    p.rot('lid_R', lidR * LID_CLOSED_DEG, 0, -p.lidTilt * (1 - 0.8 * lidR * lidR))
    for (const s of ['L', 'R'] as const) {
      const e = p.ear[s]
      const out = s === 'L' ? 1 : -1
      p.rot(`ear_${s}`, -e.back * 48, out * e.swivel, -out * e.flat * 34)
    }
    for (const [name, j] of p.j) {
      if (name === 'eye_L' || name === 'eye_R') continue
      rig.rotate(name, j)
    }
    for (const [name, o] of p.o) rig.offset(name, o.x, o.y, o.z)
    // fur puff: the torso (pelvis → neck) grows by `puff`; head, legs and tail scale back so they keep their
    // size (scaling every torso bone compounded down the chain: 1.12 made the forelegs 1.4× and the head 1.57×)
    if (p.puff !== 1) {
      p.scl('pelvis', p.puff)
      // (the shoulder blades are compensated below with the rest of the torso's scale)
      for (const b of ['head', 'thigh_L', 'thigh_R', 'tail_1']) p.scl(b, 1 / p.puff)
    }
    // no rubber arms (V3): the torso's breathing, hackles, windup swell and puff scale the spine and chest, and every
    // joint under them inherits it; the shoulder blades take the inverse, so the forelegs keep their bone lengths
    const torso = (p.s.get('pelvis') ?? 1) * (p.s.get('spine') ?? 1) * (p.s.get('chest') ?? 1)
    if (torso !== 1) for (const b of ['scapula_L', 'scapula_R']) p.s.set(b, 1 / torso)
    for (const [name, k] of p.s) rig.scale(name, k)
    // bottle-brush: thicken the root segment only; the rest of the tail inherits its girth (scaling every
    // segment compounded down the chain into a club at the tip)
    if (p.tailPuff !== 1) {
      const k = p.s.get('tail_1') ?? 1
      rig.scale('tail_1', p.tailPuff * k, k, p.tailPuff * k)
    }
    for (const m of MORPHS) {
      const w = Math.min(1, Math.max(0, p.m.get(m) ?? 0))
      rig.morph(m, w)
      this.curMorph.set(m, w)
    }
    this.holder.updateWorldMatrix(true, true)

    // eyes locked on the rival (or look target); the V2 face-off cheats the eyeline toward the lens (Pose.lensCheat)
    let target = this.gaze ?? (this.focus ? this.focus.headPos(_v) : this.rival ? this.rival.headPos(_v) : this.lookAt)
    const lens = CatActor.lens
    if (target && lens && p.lensCheat > 0) target = _v.copy(target).lerp(lens, Math.min(1, p.lensCheat))
    this.eyeLensDeg.L = Number.NaN
    this.eyeLensDeg.R = Number.NaN
    if (target && p.look > 0) {
      for (const s of ['L', 'R'] as const) {
        const eye = rig.bone(`eye_${s}`)
        if (!eye) continue
        eye.getWorldPosition(_v2)
        const at = _v4.copy(_v2)
        const dir = _v2.subVectors(target, _v2)
        const d = rig.dirInJointFrame(`eye_${s}`, dir, new THREE.Vector3())
        const yaw = Math.atan2(d.x, d.z) / DEG
        const pitch = Math.atan2(-d.y, Math.hypot(d.x, d.z)) / DEG
        const lim = p.eyeLimit
        const ej = p.j.get(`eye_${s}`) ?? { rx: 0, ry: 0, rz: 0 }
        const rx = Math.max(-lim, Math.min(lim, pitch - p.eyeLift)) * p.look
        const ry = Math.max(-lim, Math.min(lim, yaw)) * p.look
        rig.rotate(`eye_${s}`, { rx: ej.rx + rx, ry: ej.ry + ry })
        if (lens) {
          // the aim in the joint frame (yaw about y from +z, pitch down +) against the lens direction there
          const c = rig.dirInJointFrame(`eye_${s}`, _v5.subVectors(lens, at), _v6).normalize()
          const cp = Math.cos(rx * DEG)
          const a = _v5.set(Math.sin(ry * DEG) * cp, -Math.sin(rx * DEG), Math.cos(ry * DEG) * cp)
          this.eyeLensDeg[s] = Math.acos(Math.max(-1, Math.min(1, a.dot(c)))) / DEG
        }
      }
    }
  }

  /**
   * V3 contact without rubber arms: when `goal` (world) lies past the foreleg's reach from where the FK pose put the
   * shoulder, slide the shoulder blade (the upper arm's parent) toward it by what is missing, at most
   * acting.reach.scapulaM, scaled by `w` (the target's or the plant's weight). The bones keep their lengths; the skin
   * over the blade moves with it, as a cat's shoulder rides forward into a reach.
   */
  private slideScapula(up: THREE.Object3D, fo: THREE.Object3D, eff: THREE.Object3D, goal: THREE.Vector3, w: number): void {
    const sc = up.parent
    if (!sc || w <= 0 || !sc.name.startsWith('scapula')) return
    up.updateWorldMatrix(true, true)
    const A = up.getWorldPosition(_s1)
    const reach = A.distanceTo(fo.getWorldPosition(_s2)) + _s2.distanceTo(eff.getWorldPosition(_s3))
    const d = _s4.subVectors(goal, A)
    const short = d.length() - reach * 0.995
    if (short <= 1e-4) return
    const m = Math.min(acting.reach.scapulaM, short) * Math.min(1, w)
    d.normalize().multiplyScalar(m)
    // world move → the blade's parent frame (the chest's), as a change of the blade's local position
    const par = sc.parent
    if (par) {
      par.updateWorldMatrix(true, false)
      const inv = _m.copy(par.matrixWorld).invert()
      const p0 = _s2.copy(sc.position).applyMatrix4(par.matrixWorld)
      p0.add(d).applyMatrix4(inv)
      sc.position.copy(p0)
    } else sc.position.add(d)
    sc.updateMatrix()
    sc.updateWorldMatrix(false, true)
  }

  /** Where the paw socket sits when the paw is fully planted (world), from its offset in the paw's frame. */
  private plantedSocket(pw: THREE.Object3D, eff: THREE.Object3D, pl: { pos: THREE.Vector3; quat: THREE.Quaternion }, out: THREE.Vector3): THREE.Vector3 {
    if (eff === pw) return out.copy(pl.pos).add(this.ground)
    pw.updateWorldMatrix(true, true)
    const local = pw.worldToLocal(eff.getWorldPosition(out))
    pw.getWorldScale(_s1)
    return local.multiply(_s1).applyQuaternion(pl.quat).add(pl.pos).add(this.ground)
  }

  /** Re-store the planted contacts from the CURRENT pose (after relocating, e.g. landing). */
  replant(): void {
    this.holder.updateWorldMatrix(true, true)
    for (const b of ['paw_L', 'paw_R', 'hock_L', 'hock_R']) {
      const bone = this.rig.bone(b)
      if (!bone) continue
      const e = this.planted.get(b) ?? { pos: new THREE.Vector3(), quat: new THREE.Quaternion() }
      bone.getWorldPosition(e.pos).sub(this.ground)
      bone.getWorldQuaternion(e.quat)
      this.planted.set(b, e)
    }
  }

  /** Shift a planted contact vertically (m): the ending's contact solve puts each planted sole on the hood. */
  nudgePlant(b: string, dy: number): void {
    const e = this.planted.get(b)
    if (e) e.pos.y += dy
  }

  /** Planted ground position of a paw (for drawing contact shadows, foot dust). */
  plantedPos(b: string): THREE.Vector3 | undefined {
    return this.planted.get(b)?.pos
  }
}

/** Tail shape in degrees per joint (rx: + bends the tail DOWN toward the ground, so negative lifts it). */
function tailCurve(p: Pose, rx: number[], yawSpread: number): void {
  rx.forEach((a, i) => p.rot(`tail_${i + 1}`, a, (yawSpread * i) / 6, 0))
}

/**
 * Halloween-cat arch (`m` metres of rise at mid-back): the back bows up in the middle by rotation only, the
 * pelvis tipping up, the spine bending down twice as far and the chest tipping back, so the shoulders keep their
 * height and orientation. (Offsets that lifted the chest pulled the planted forepaws off the hood: the rest
 * foreleg is already 98% straight.) Rise ≈ pelvis→spine length (0.14 m) × sin θ.
 */
const ARCH_SEG_M = 0.14
function arch(p: Pose, m: number): void {
  const th = (Math.asin(Math.min(0.5, m / ARCH_SEG_M)) * 180) / Math.PI
  p.rot('pelvis', -th).rot('spine', 2 * th).rot('chest', -th)
}
