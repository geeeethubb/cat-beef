// A layered pose: every layer ADDS joint angles/offsets and morphs, scales multiply.
// The actor clears it each frame, layers write into it, then it is applied to the rig.
import * as THREE from 'three'

export interface J {
  rx: number
  ry: number
  rz: number
}

export type Side = 'L' | 'R'

/**
 * A paw target that touches another actor. Clips run before the rival has posed this frame, so what they
 * read of the rival is one frame old; the actor's late contact pass (after every cat has posed) shifts the
 * target by the stale→live movement of the touched socket, and fixes a latched contact point in place on
 * the frame it is latched so the hold sits exactly where the cheek was at impact.
 */
export interface ContactTrack {
  actor: { rig: { worldPos(name: string, out?: THREE.Vector3): THREE.Vector3 } }
  socket: string
  /** the socket position the clip used for `pos` this frame */
  ref: THREE.Vector3
  /** 0..1 share of the stale→live correction applied (ramp it in along the approach) */
  k: number
  /** clip data holding the latched contact (`hit`: Vector3), corrected once and marked `hitFixed` */
  latch?: Record<string, unknown>
}

/** A lunge request: resolved after every clip has run, so it knows the final rear-up. */
export interface ReachReq {
  side: Side
  goal: THREE.Vector3
  k: number
  extra: number
  stretch: boolean
  /**
   * Weight 0..1 of the post-FK fit (CatActor.fitLunge): the body goes on toward the goal by what the arm would
   * still lack at this request's full lunge, scaled by k and this weight (a whiff fades it out).
   */
  fit: number
  /** Root travel (m) this request still has to come before k reaches 1 (resolveReach fills it in). */
  rest: number
  /** The hind feet stay planted through this lunge (the hind legs extend behind instead of sliding): a planted swat. */
  plantFeet?: boolean
}

export interface PawTarget {
  /** World-space target for the paw socket. */
  pos: THREE.Vector3
  /** 0..1 blend from planted/FK to this target. */
  w: number
  track?: ContactTrack
  /** Cartoon reach (art 04/05): the arm may lengthen up to this ratio to land on an out-of-reach target. */
  stretch?: number
}

export class Pose {
  readonly j = new Map<string, J>()
  readonly o = new Map<string, THREE.Vector3>()
  readonly s = new Map<string, number>()
  readonly m = new Map<string, number>()
  /** Root motion in the actor's local frame (m, deg). */
  readonly root = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 }
  jawOpen = 0
  jawSide = 0
  /** Upper-lid closure 0 (open) .. 1 (closed). */
  lid = { L: 0, R: 0 }
  /**
   * Most the lids may close outside a blink this frame (the duel's open-eyed glare, actingV2.eyes): the stance sets
   * it, an expressive clip (a squeeze, a squint, a smug half-shut look) lifts it back to 1 (actor.ts LID_ACCENTS).
   */
  lidCap = 1
  /** This frame's blink closure (added to both lids; never capped). */
  blink = 0
  /** How much of V2's fighting crouch the running clips allow (actor.ts CROUCH_OFF), 0..1. */
  crouch = 1
  /** Lid tilt in degrees; + = angry (inner corners down). */
  lidTilt = 0
  /** Ears: back 0..1 (folded back), flat 0..1 (out sideways), swivel deg (+ = outward). */
  ear = { L: { back: 0, flat: 0, swivel: 0 }, R: { back: 0, flat: 0, swivel: 0 } }
  /** Paw planting weights (1 = planted at the stored ground point). */
  plant = { pawL: 1, pawR: 1, footL: 1, footR: 1 }
  target: { L: PawTarget | null; R: PawTarget | null } = { L: null, R: null }
  /** Eyes locked on the rival (0..1) and how much the head aims at the rival (0..1). */
  look = 1
  headAim = 0.35
  /** Rear-up on the hind legs 0..1 (art 05 boxing stance); clips max-combine it. */
  rear = 0
  /** Lunge requests for this frame (see ReachReq). */
  readonly reach: ReachReq[] = []
  /** Root travel the resolved lunges put in this frame (model frame, m): the head-clearance pass may take it back. */
  readonly lunge = { x: 0, z: 0, m: 0 }
  /** Fur puff multiplier (startle). */
  puff = 1
  /** Tail bottle-brush multiplier. */
  tailPuff = 1
  /** Whiskers (deg): fan + = forward (alert), − = pulled back along the cheek; lift + = up. Both sides. */
  whisker = { fan: 0, lift: 0 }
  /** Eye look-at limit (deg) for this frame. */
  eyeLimit = 34
  /** Eyes lifted above their aim (deg; + looks up): Mango's glance up at the paw hanging over him (V3 pass 3). */
  eyeLift = 0
  /**
   * The eyeline cheat (0..1): the eyes aim this share of the way from the rival's head toward the lens (CatActor.lens),
   * so the near pupil faces the camera while the cat still glares at the rival (actingV2.eyes; V2's face-off sets it).
   */
  lensCheat = 0

  clear(): void {
    this.j.clear()
    this.o.clear()
    this.s.clear()
    this.m.clear()
    Object.assign(this.root, { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 })
    this.jawOpen = 0
    this.jawSide = 0
    this.lid.L = 0
    this.lid.R = 0
    this.lidCap = 1
    this.blink = 0
    this.crouch = 1
    this.lidTilt = 0
    for (const s of ['L', 'R'] as const) Object.assign(this.ear[s], { back: 0, flat: 0, swivel: 0 })
    Object.assign(this.plant, { pawL: 1, pawR: 1, footL: 1, footR: 1 })
    this.target.L = null
    this.target.R = null
    this.look = 1
    this.headAim = 0.35
    this.puff = 1
    this.tailPuff = 1
    this.whisker.fan = 0
    this.whisker.lift = 0
    this.eyeLimit = 34
    this.eyeLift = 0
    this.lensCheat = 0
    this.rear = 0
    this.reach.length = 0
    Object.assign(this.lunge, { x: 0, z: 0, m: 0 })
  }

  /** Add joint angles (degrees, model frame) scaled by w. */
  rot(name: string, rx: number, ry = 0, rz = 0, w = 1): this {
    if (w === 0) return this
    const cur = this.j.get(name)
    if (cur) {
      cur.rx += rx * w
      cur.ry += ry * w
      cur.rz += rz * w
    } else this.j.set(name, { rx: rx * w, ry: ry * w, rz: rz * w })
    return this
  }

  /** Add a model-frame offset (metres) scaled by w. */
  off(name: string, x: number, y: number, z: number, w = 1): this {
    if (w === 0) return this
    const cur = this.o.get(name)
    if (cur) cur.add(new THREE.Vector3(x * w, y * w, z * w))
    else this.o.set(name, new THREE.Vector3(x * w, y * w, z * w))
    return this
  }

  scl(name: string, k: number): this {
    this.s.set(name, (this.s.get(name) ?? 1) * k)
    return this
  }

  morph(name: string, v: number, w = 1): this {
    if (w === 0) return this
    this.m.set(name, (this.m.get(name) ?? 0) + v * w)
    return this
  }

  lids(close: number, w = 1, side?: Side): this {
    if (side !== 'R') this.lid.L += close * w
    if (side !== 'L') this.lid.R += close * w
    return this
  }

  ears(back: number, flat = 0, swivel = 0, w = 1, side?: Side): this {
    for (const s of ['L', 'R'] as const) {
      if (side && side !== s) continue
      this.ear[s].back += back * w
      this.ear[s].flat += flat * w
      this.ear[s].swivel += swivel * w
    }
    return this
  }
}
