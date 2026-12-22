// CatActor: layered procedural performance on the shared feline rig.
// Layers (in order): stance → breathing → tension tilt → chew / taunt → clips (actions) → face defaults →
// secondary springs → FK apply → eye look-at → IK (planted paws, strike targets) → chain physics.
// All timing is in sim ms; hit-pause freezes only this actor's animation time.
import * as THREE from 'three'
import { CatRig, MORPHS } from './rig.ts'
import { Pose, type Side } from './pose.ts'
import { Spring, Spring2 } from './springs.ts'
import { solveTwoBone, setWorldQuaternion } from './ik.ts'
import { noise1 } from './curves.ts'
import { createGoldChain, defaultChainLoop, type GoldChain } from './chain.ts'
import { CLIPS, applyRear, resolveReach, type ClipName } from './actions.ts'
import { acting } from '../../tuning.ts'

export type Style = 'mango' | 'cash' | 'spectator' | 'sleeper'
export type Stance = 'fight' | 'sit' | 'curl' | 'peek' | 'free'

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

export interface ChewPlan {
  start: number
  /** Tell start: the jaw stops dead here. */
  end: number
  beats: JawBeat[]
  ex: number
}

const LID_CLOSED_DEG = 58
const DEG = Math.PI / 180
const _v = new THREE.Vector3()
const _v2 = new THREE.Vector3()
const _v3 = new THREE.Vector3()
const _v4 = new THREE.Vector3()
const _s1 = new THREE.Vector3()
const _s2 = new THREE.Vector3()
const _s3 = new THREE.Vector3()
const _s4 = new THREE.Vector3()
const _q = new THREE.Quaternion()

export class CatActor {
  readonly pose = new Pose()
  readonly clips: ClipInstance[] = []
  stance: Stance = 'fight'
  rival: CatActor | null = null
  /** Overrides the rival as the head/eye target (e.g. both rivals glaring at the sleeper). */
  focus: CatActor | null = null
  /** World point that overrides focus and rival for the head and eyes (e.g. a victory look down the lens). */
  gaze: THREE.Vector3 | null = null
  /** World points for the paws in the 'peek' stance (on the hood's rear edge). */
  peekPaws: { L: THREE.Vector3; R: THREE.Vector3 } | null = null
  /** World point the eyes track when there is no rival (spectators). */
  lookAt: THREE.Vector3 | null = null
  chew: ChewPlan | null = null
  /** Tension 0..1 drives progressive head tilts; set by the director. */
  tension = 0
  /** Hit-pause intervals [start, end) in sim ms. */
  readonly freezes: Array<[number, number]> = []
  /** World offset of the surface the cat stands on (car suspension bounce). Moves planted contacts too. */
  readonly ground = new THREE.Vector3()
  /** distance (m) between each paw socket and its strike target after IK (diagnostics) */
  readonly ikResidual: Record<'L' | 'R', number> = { L: 0, R: 0 }
  private dtSim = 0
  /** Base world position of the holder (the director adds `ground`). */
  readonly home = new THREE.Vector3()
  private lastNow = 0
  private animNow = 0
  private readonly planted = new Map<string, { pos: THREE.Vector3; quat: THREE.Quaternion }>()
  private readonly tail: Spring2[] = []
  private readonly earS = { L: new Spring2(5.5, 0.32), R: new Spring2(5.5, 0.32) }
  private readonly whisk = { L: new Spring2(9, 0.25), R: new Spring2(9, 0.25) }
  private readonly headJolt = new Spring2(7, 0.45)
  private readonly bodyJolt = new Spring(4.5, 0.38)
  private prevPelvis = new THREE.Vector3()
  private prevHead = new THREE.Vector3()
  private pelvisVel = new THREE.Vector3()
  private headVel = new THREE.Vector3()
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

  constructor(name: string, style: Style, rig: CatRig, holder: THREE.Object3D, seed: number, phase = 0) {
    this.name = name
    this.style = style
    this.rig = rig
    this.holder = holder
    this.seed = seed
    this.phase = phase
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
    const def = CLIPS[name]
    if (def.exclusive) this.stopGroup(def.group)
    this.clips.push({ name, start: this.animTime(simStart), data })
  }
  stop(name: ClipName): void {
    for (let i = this.clips.length - 1; i >= 0; i--) if (this.clips[i]!.name === name) this.clips.splice(i, 1)
  }
  stopGroup(group: string): void {
    for (let i = this.clips.length - 1; i >= 0; i--) if (CLIPS[this.clips[i]!.name].group === group) this.clips.splice(i, 1)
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
    this.clips.length = 0
    this.freezes.length = 0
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
    }

    // stance after clips: rear-up first, then the lunges that depend on it
    applyRear(p)
    resolveReach(p, this)
    this.layerSecondary(p, dt)
    this.layerHeadAim(p)
    this.holder.position.copy(this.home).add(this.ground)
    this.apply(p)
    this.dtSim = dtSim
  }

  /**
   * Late pass, after EVERY actor has run update() this frame: contact correction, IK (strike targets and
   * planted paws/feet) and the chain. Split out so a paw reads its rival's cheek as posed this frame.
   */
  solveContacts(): void {
    const p = this.pose
    const rig = this.rig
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
    const leftAxis = _v.set(1, 0, 0).applyQuaternion(this.holder.getWorldQuaternion(_q))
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
        const goal = eff.getWorldPosition(_v3).lerp(tgt.pos, Math.min(1, tgt.w))
        if (tgt.stretch && tgt.stretch > 1) this.stretchArm(up, fo, pw, eff, goal, tgt.stretch)
        this.ikResidual[s] = solveTwoBone(up, fo, eff, goal, leftAxis, 1)
      } else if (pl && plantW > 0) {
        solveTwoBone(up, fo, pw, _v2.copy(pl.pos).add(this.ground), leftAxis, plantW)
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
      solveTwoBone(th, sh, ho, _v2.copy(pl.pos).add(this.ground), _v4.copy(leftAxis).negate(), w)
      setWorldQuaternion(ho, pl.quat, w)
    }
    if (this.chain) this.chain.update(this.dtSim)
  }

  private layerStance(p: Pose, now: number): void {
    const t = now + this.phase
    switch (this.stance) {
      case 'fight': {
        if (this.style === 'mango') {
          // cocky: chest up, chin up a touch, tail curled high (art 03/08)
          p.off('chest', 0, 0.006, 0.004).rot('chest', -4, 0, 0).rot('neck', -6).rot('head', 6)
          tailCurve(p, [-24, -18, -10, 12, 26, 34], 0)
          p.ears(0.1, 0, 4)
          p.lids(0.32)
          p.lidTilt += 14
          p.morph('brow_angry', 0.55)
        } else {
          // menacing: shoulders high, head low, wide stance (art 01)
          p.off('chest', 0, 0.01, 0).off('pelvis', 0, 0.006, 0).rot('chest', 2).rot('neck', 10).rot('head', -2)
          p.rot('scapula_L', 0, 0, -3).rot('scapula_R', 0, 0, 3)
          tailCurve(p, [-34, -22, -8, 6, 14, 24], 0)
          p.ears(0.25, 0.15, 10)
          p.lids(0.4)
          p.lidTilt += 18
          p.morph('brow_angry', 0.8)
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
        // art 07: asleep on its side in a loose donut on the warm hood, belly to camera, face tucked
        // toward the paws, eyes shut (rolling onto the side turns spine flexion into the curl)
        p.root.y += 0.06
        p.root.roll += 80
        p.rot('pelvis', -20).rot('spine', 22).rot('chest', 25).rot('neck', 42).rot('head', 31)
        for (let i = 1; i <= 6; i++) p.rot(`tail_${i}`, 31)
        for (const s of ['L', 'R'] as const) {
          p.rot(`upperarm_${s}`, -30).rot(`forearm_${s}`, 40).rot(`paw_${s}`, 30)
          p.rot(`thigh_${s}`, -40).rot(`shin_${s}`, 50).rot(`hock_${s}`, -20)
        }
        Object.assign(p.plant, { pawL: 0, pawR: 0, footL: 0, footR: 0 })
        p.lids(1)
        p.look = 0
        p.headAim = 0
        p.ears(0.1, 0.3, 0)
        break
      }
      case 'peek': {
        // art 07: behind the hood's rear edge, only the head over it, both front paws up on the hood,
        // chin low and outraged (the director sets peekPaws and focus)
        p.rot('chest', -10).rot('neck', 12).rot('head', 6)
        const e = this.peekPaws
        if (e) {
          p.target.L = { pos: e.L, w: 1 }
          p.target.R = { pos: e.R, w: 1 }
        }
        Object.assign(p.plant, { pawL: 0, pawR: 0 })
        tailCurve(p, [20, 10, 6, 0, 0, 0], 0)
        p.lids(0.5)
        p.lidTilt += 10
        p.morph('brow_angry', 0.55)
        p.ears(0.5, 0.25, 0)
        p.headAim = 0.6
        break
      }
      case 'free':
        Object.assign(p.plant, { pawL: 0, pawR: 0, footL: 0, footR: 0 })
        break
    }
  }

  private layerBreath(p: Pose, now: number): void {
    const t = now + this.phase
    const period = this.stance === 'curl' ? acting.breathMs * 1.9 : acting.breathMs
    const b = Math.sin((t / period) * Math.PI * 2)
    p.off('chest', 0, 0.0025 * b, 0).rot('chest', -0.9 * b).rot('neck', 0.5 * b).rot('head', -0.35 * b)
    p.scl('spine', 1 + 0.012 * b)
  }

  private layerTension(p: Pose, now: number): void {
    if (this.stance !== 'fight') return
    // Progressive contrary head tilts: Mango tilts one way, Cash answers slower the other way.
    const dir = this.style === 'mango' ? 1 : -1
    const speed = this.style === 'mango' ? 1 : 0.72
    const sway = Math.sin(((now + this.phase) / 2600) * Math.PI * 2 * speed)
    const amp = 4 + 16 * this.tension
    p.rot('head', 0, 2 * sway * this.tension, dir * (amp * (0.55 + 0.45 * Math.abs(sway))))
    p.rot('neck', 0, 0, dir * amp * 0.35)
  }

  private layerChew(p: Pose, now: number, c: ChewPlan): void {
    // Aggressive imaginary-gum chew on the audio's la-wu beats: the jaw opens on each syllable onset,
    // grinds sideways, snaps shut on the gum smack, and stops dead at the tell (c.end).
    if (now < c.start || now >= c.end || c.beats.length === 0) return
    const prog = (now - c.start) / Math.max(1, c.end - c.start)
    const k = 1 + 0.35 * prog + 0.12 * Math.min(4, c.ex)
    let i = 0
    while (i + 1 < c.beats.length && c.beats[i + 1]!.t <= now) i++
    const b = c.beats[i]!
    if (now < b.t) return
    const la = b.syllable === 'la'
    const side = i % 2 === 0 ? 1 : -1
    const close = b.t + b.durMs
    // jaw: fast open (≈45 ms), held with a little flutter while voiced, then a hard 30 ms snap shut
    let open: number
    if (now < close) {
      const att = Math.min(1, (now - b.t) / 45)
      const flutter = 1 + 0.08 * Math.sin((now - b.t) * 0.09)
      open = (1 - (1 - att) ** 3) * flutter * (la ? 1 : 0.72)
    } else open = b.cut ? 0 : Math.max(0, 1 - (now - close) / 30) * (la ? 1 : 0.72)
    const chewDeg = acting.jawChewDeg * (la ? 1.75 : 1.15) * k
    p.jawOpen += open * chewDeg
    p.jawSide += side * acting.jawShiftM * (0.6 + 0.4 * open) * k
    p.rot('jaw', 0, side * 7 * open * k, side * 2 * open)
    // la = wide snarl, wu = rounded lips; the gum bulges the cheek on the closed beat
    p.morph(la ? 'snarl' : 'mouth_wu', la ? 0.4 * open * k : 0.95 * open)
    const puffSide = side > 0 ? 'cheek_puff_L' : 'cheek_puff_R'
    p.morph(puffSide, 0.45 + 0.55 * (1 - open))
    p.morph(side > 0 ? 'cheek_puff_R' : 'cheek_puff_L', 0.15 * open)
    // head bobs with each chew and rolls into the grind; ears flick back on the smack
    p.rot('head', 2.6 * open * k - 0.8, side * 2.2 * open, side * 2.8 * open * k)
    p.rot('neck', 1.2 * open, 0, 0)
    const smack = now >= close && !b.cut ? Math.max(0, 1 - (now - close) / 90) : 0
    p.ears(0.25 * open * k + 0.2 * smack, 0, -4 * open)
    p.lids(0.08 * open + 0.12 * smack)
  }

  private layerBlink(p: Pose, now: number): void {
    if (now >= this.nextBlink) {
      this.blinkUntil = now + 130
      const r = (Math.sin((now + this.seed * 7.13) * 12.9898) * 43758.5453) % 1
      this.nextBlink = now + 2200 + Math.abs(r) * 3400
    }
    if (now < this.blinkUntil) {
      const u = 1 - Math.abs((this.blinkUntil - now - 65) / 65)
      p.lids(Math.max(0, u), 1)
    }
  }

  private layerSecondary(p: Pose, dt: number): void {
    // velocities (world) of pelvis and head from the previous frame
    if (dt > 0) {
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
    // ears and whiskers lag the head
    for (const side of ['L', 'R'] as const) {
      const e = this.earS[side]
      e.step(clampV(hv.y) * 6 + clampV(hv.z) * 5, clampV(hv.x) * 7, dt)
      p.rot(`ear_${side}`, e.a.x, 0, e.b.x)
      const w = this.whisk[side]
      w.step(clampV(hv.y) * 10 + p.jawOpen * 0.6, clampV(hv.x) * 8, dt)
      p.rot(`whisker_${side}`, w.a.x, w.b.x, 0)
    }
    this.headJolt.step(0, 0, dt)
    p.rot('head', this.headJolt.a.x, this.headJolt.b.x, 0)
    this.bodyJolt.step(0, dt)
    p.off('chest', 0, 0, this.bodyJolt.x * 0.02)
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
    const lidL = Math.min(1, Math.max(0, p.lid.L))
    const lidR = Math.min(1, Math.max(0, p.lid.R))
    p.rot('lid_L', lidL * LID_CLOSED_DEG, 0, p.lidTilt)
    p.rot('lid_R', lidR * LID_CLOSED_DEG, 0, -p.lidTilt)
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
    for (const [name, k] of p.s) rig.scale(name, k)
    if (p.puff !== 1) for (const b of ['spine', 'chest', 'pelvis', 'neck']) rig.scale(b, p.puff)
    if (p.tailPuff !== 1) for (let i = 1; i <= 6; i++) rig.scale(`tail_${i}`, p.tailPuff, 1, p.tailPuff)
    for (const m of MORPHS) rig.morph(m, Math.min(1, Math.max(0, p.m.get(m) ?? 0)))
    this.holder.updateWorldMatrix(true, true)

    // eyes locked on the rival (or look target)
    const target = this.gaze ?? (this.focus ? this.focus.headPos(_v) : this.rival ? this.rival.headPos(_v) : this.lookAt)
    if (target && p.look > 0) {
      for (const s of ['L', 'R'] as const) {
        const eye = rig.bone(`eye_${s}`)
        if (!eye) continue
        eye.getWorldPosition(_v2)
        const dir = _v2.subVectors(target, _v2)
        const d = rig.dirInJointFrame(`eye_${s}`, dir, new THREE.Vector3())
        const yaw = Math.atan2(d.x, d.z) / DEG
        const pitch = Math.atan2(-d.y, Math.hypot(d.x, d.z)) / DEG
        const lim = 34
        const ej = p.j.get(`eye_${s}`) ?? { rx: 0, ry: 0, rz: 0 }
        rig.rotate(`eye_${s}`, {
          rx: ej.rx + Math.max(-lim, Math.min(lim, pitch)) * p.look,
          ry: ej.ry + Math.max(-lim, Math.min(lim, yaw)) * p.look,
        })
      }
    }
  }

  /**
   * Smear-style reach: lengthen the upper arm and forearm segments (joint positions scale along their own
   * bone axes; resetPose restores them every frame) by just enough to land on `goal`, up to `maxRatio`.
   */
  private stretchArm(
    up: THREE.Object3D,
    fo: THREE.Object3D,
    pw: THREE.Object3D,
    eff: THREE.Object3D,
    goal: THREE.Vector3,
    maxRatio: number,
  ): void {
    up.updateWorldMatrix(true, true)
    let total = 1
    // the effective lower segment is forearm→pad (a bent wrist shortens it), so measure and re-measure
    for (let i = 0; i < 3; i++) {
      const A = up.getWorldPosition(_s1)
      const B = fo.getWorldPosition(_s2)
      const P = pw.getWorldPosition(_s3)
      const C = eff.getWorldPosition(_s4)
      const lab = A.distanceTo(B)
      const lbp = B.distanceTo(P)
      const reach = lab + B.distanceTo(C)
      const short = A.distanceTo(goal) - reach * 0.99
      if (short <= 1e-4) break
      const k = Math.min(1 + short / (lab + lbp), maxRatio / total)
      if (k <= 1.0001) break
      total *= k
      fo.position.multiplyScalar(k)
      pw.position.multiplyScalar(k)
      up.updateWorldMatrix(false, true)
    }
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

  /** Planted ground position of a paw (for drawing contact shadows, foot dust). */
  plantedPos(b: string): THREE.Vector3 | undefined {
    return this.planted.get(b)?.pos
  }
}

/** Tail shape in degrees per joint (rx: + bends the tail DOWN toward the ground, so negative lifts it). */
function tailCurve(p: Pose, rx: number[], yawSpread: number): void {
  rx.forEach((a, i) => p.rot(`tail_${i + 1}`, a, (yawSpread * i) / 6, 0))
}
