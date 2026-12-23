// Action clips: time-based choreography written as functions of elapsed ms (freeze-adjusted).
// Model frame: +X = cat's left, +Y up, +Z forward. rx + = front tips down / limb swings back,
// rx − = limb swings forward-up; ry + = turn left; rz + = left side up.
// Timings follow .claude/skills/cat-performance: slap = shoulder back 65 ms, paw to cheek by 110 ms,
// hold 45 ms, retract by 320 ms, resume by 650 ms; head turns before shoulders; Cash blinks at 420/560 ms.
import * as THREE from 'three'
import type { Pose, Side } from './pose.ts'
import type { CatActor } from './actor.ts'
import { curve, envelope, ramp, ease, noise1 } from './curves.ts'
import { acting, actingV2, rules } from '../../tuning.ts'

type Fn = (p: Pose, t: number, a: CatActor, d: Record<string, unknown>) => void
export interface ClipDef {
  dur: number
  group: string
  exclusive: boolean
  fn: Fn
  /**
   * Hand-off blend (anim ms) when this clip starts: the pose on screen decays into the clip's (actor.blend).
   * Default: acting.blendMs when it displaces a running clip of its group, none otherwise.
   */
  blendMs?: number
  /**
   * Input-driven or explosive start (AGENTS.md: input gets immediate feedback): its hand-off offset decays
   * fast-out (curves.handOffWeight), so the first frame already moves most of the way into the new clip.
   */
  snap?: boolean
}

const S = acting.slap
const R = acting.reach
const v = () => new THREE.Vector3()
const other = (s: Side): Side => (s === 'L' ? 'R' : 'L')
const DEG = Math.PI / 180

/**
 * Arm length allowance for a strike (GAME.md: plausible forelegs, the reach comes from the shoulders): a smear
 * up to reach.smearMax only around the contact frame (about reach.smearMs, 3-4 frames at 60 fps), near the rest
 * length (reach.restMax) before and after it. The lunge (resolveReach) closes the rest of the distance.
 */
export function smear(t: number, contactMs: number): number {
  const a = 0.4 * R.smearMs
  const k = envelope(t - (contactMs - a), a, 0.2 * R.smearMs, 0.4 * R.smearMs)
  return R.restMax + (R.smearMax - R.restMax) * k
}

/**
 * Place the body so its centre of mass sits at `comWorld` with root rotation (pitch, yaw, roll) in degrees:
 * the tumble turns about the middle of the cat, not about the feet (which swung the head through the hood).
 */
export const BODY_COM = new THREE.Vector3(0, 0.235, -0.03)
const COM = BODY_COM
const _cq = new THREE.Quaternion()
const _ce = new THREE.Euler()
function placeCom(p: Pose, a: CatActor, comWorld: THREE.Vector3, pitch: number, yaw: number, roll: number): void {
  _ce.set(pitch * DEG, yaw * DEG, roll * DEG, 'YXZ')
  _cq.setFromEuler(_ce)
  const local = a.holder.worldToLocal(comWorld.clone()).sub(COM.clone().applyQuaternion(_cq))
  p.root.x += local.x
  p.root.y += local.y
  p.root.z += local.z
  p.root.pitch += pitch
  p.root.yaw += yaw
  p.root.roll += roll
}

/** World position of the body centre for the actor's current placement (at rest). */
export function comWorld(a: CatActor, out = new THREE.Vector3()): THREE.Vector3 {
  a.holder.updateWorldMatrix(true, false)
  return a.holder.localToWorld(out.copy(COM))
}

/** Point in the actor's world frame from a local offset (m) relative to a bone. */
function localPoint(a: CatActor, bone: string, x: number, y: number, z: number): THREE.Vector3 {
  const base = a.rig.worldPos(bone, v())
  const q = a.holder.getWorldQuaternion(new THREE.Quaternion())
  return base.add(new THREE.Vector3(x, y, z).applyQuaternion(q))
}

/** Quadratic bezier between p0 → p2 bulging through c. */
function bez(p0: THREE.Vector3, c: THREE.Vector3, p2: THREE.Vector3, u: number, out = v()): THREE.Vector3 {
  const k = 1 - u
  return out.set(
    k * k * p0.x + 2 * k * u * c.x + u * u * p2.x,
    k * k * p0.y + 2 * k * u * c.y + u * u * p2.y,
    k * k * p0.z + 2 * k * u * c.z + u * u * p2.z,
  )
}

function arm(p: Pose, s: Side, up: number, fore: number, paw: number, w = 1, yaw = 0): void {
  p.rot(`upperarm_${s}`, up, yaw, 0, w).rot(`forearm_${s}`, fore, 0, 0, w).rot(`paw_${s}`, paw, 0, 0, w)
}

/** Shoulder (upperarm joint) to paw-socket length at a slightly bent contact (m). Contract: 0.09 + 0.082 + 0.042. */
const ARM_REACH = 0.172
/** A strike plans its lunge for a nearly straight arm at rest length: the body, not the foreleg, closes the gap. */
const STRIKE_REACH_M = 0.19
const MAX_LUNGE = R.lungeMaxM

/**
 * Explosive lunge that closes exactly the reach a planted cat lacks (GAME.md: plausible forelegs, reach
 * from the shoulders). Clips only REQUEST it; resolveReach() applies it after every clip has run, from the
 * rest shoulder carried by this frame's rear-up, so it is stable frame to frame and knows the stance.
 */
function reachLunge(p: Pose, _a: CatActor, side: Side, goal: THREE.Vector3, k: number, extra = 0, stretch = true, fit = 1, plantFeet = false): void {
  if (k > 0) p.reach.push({ side, goal: goal.clone(), k, extra, stretch, fit, rest: 0, plantFeet })
}

/** Sit geometry (art 08): the body pitches up about the planted front paws so the haunches drop. */
const SIT_DEG = 26
const SIT_PIVOT = new THREE.Vector3(0, 0.03, 0.13)
const _sitQ = new THREE.Quaternion()
const _sitY = new THREE.Quaternion()
const _ry = new THREE.Vector3(0, 1, 0)
function sit(p: Pose, deg: number, yawDeg: number): void {
  // root Euler is YXZ: R = Ry * Rx; keep the front paws where they stand while the body turns and sits
  _sitY.setFromAxisAngle(_ry, yawDeg * (Math.PI / 180))
  _sitQ.setFromAxisAngle(_rx, -deg * (Math.PI / 180))
  _sitY.multiply(_sitQ)
  const off = SIT_PIVOT.clone().sub(SIT_PIVOT.clone().applyQuaternion(_sitY))
  p.root.pitch += -deg
  p.root.yaw += yawDeg
  p.root.x += off.x
  p.root.y += off.y
  p.root.z += off.z
}

/** Rear-up geometry: the body pitches up about the hind feet (model frame). */
const REAR_DEG = 30
const REAR_PIVOT = new THREE.Vector3(0, 0.02, -0.18)
const _rq = new THREE.Quaternion()
const _rx = new THREE.Vector3(1, 0, 0)

/** Model-frame transform of the rear-up: x' = R·x + offset. */
function rearXf(rear: number): { q: THREE.Quaternion; off: THREE.Vector3 } {
  _rq.setFromAxisAngle(_rx, -REAR_DEG * rear * (Math.PI / 180))
  const off = REAR_PIVOT.clone().sub(REAR_PIVOT.clone().applyQuaternion(_rq))
  return { q: _rq, off }
}

/**
 * Art 05: rear up on the hind legs to box. Root pitch about the hind feet, chest/neck/head pitch back down
 * so the glare stays level, front paws leave the hood (free paws go up into a guard), tail counterweights.
 */
export function applyRear(p: Pose): void {
  const r = Math.min(1, p.rear)
  if (r <= 0) return
  const { off } = rearXf(r)
  const phi = REAR_DEG * r
  p.root.pitch += -phi
  p.root.y += off.y
  p.root.z += off.z
  p.rot('chest', 0.4 * phi).rot('neck', 0.25 * phi).rot('head', 0.3 * phi)
  p.rot('pelvis', -0.15 * phi)
  for (const s of ['L', 'R'] as const) {
    const key = s === 'L' ? 'pawL' : 'pawR'
    p.plant[key] = Math.min(p.plant[key], 1 - r)
    const t = p.target[s]
    const free = 1 - Math.min(1, t ? t.w : 0)
    // boxer's guard: elbow tucked, paw up by the chin (art 05's left paw)
    if (free > 0) arm(p, s, -58 * r, 96 * r, 34 * r, free, (s === 'L' ? 8 : -8) * r)
  }
  p.rot('tail_1', -14 * r).rot('tail_2', -8 * r)
}

/**
 * Weight onto the planted forepaw (V3: shift the weight to the planted leg before reaching): as a forepaw comes off the
 * hood, for a strike, a guard or a slap, the chest moves over the other one, drops a little and rolls onto it, the
 * pelvis follows. Its own ramp is the paw's lift (its target weight, or its plant letting go), so the shift leads the
 * reach through every windup. Symmetric lifts (the rear-up, both paws up) cancel out.
 */
export function shiftWeight(p: Pose): void {
  const lift = (s: Side): number => Math.max(1 - Math.min(1, s === 'L' ? p.plant.pawL : p.plant.pawR), Math.min(1, p.target[s]?.w ?? 0))
  // + : the right paw is up, so the weight goes onto the left (+X, the model's left)
  const k = (lift('R') - lift('L')) * (1 - Math.min(1, p.rear))
  if (Math.abs(k) < 1e-3) return
  const W = R
  p.off('chest', W.weightM * k, -W.weightDropM * Math.abs(k), 0).rot('chest', 0, 0, -W.weightRollDeg * k)
  p.off('pelvis', W.pelvisM * k, 0, 0)
}

/** Resolve this frame's lunge requests (see reachLunge). */
/** The root's share of a lunge of length l (m): the chest and the shoulder blade take small capped shares. */
function rootShare(l: number): number {
  return Math.max(0, l - Math.min(0.022, l * 0.16) - Math.min(0.014, l * 0.1))
}

export function resolveReach(p: Pose, a: CatActor): void {
  if (p.reach.length === 0) return
  const { q, off } = rearXf(Math.min(1, p.rear))
  const lowRise = 1 - 0.7 * Math.min(1, p.rear)
  for (const r of p.reach) {
    const { side, goal, k, extra, stretch } = r
    const sh = a.rig.restModelPos(`upperarm_${side}`, v()).applyQuaternion(q).add(off)
    const g = a.rig.root.worldToLocal(goal.clone())
    const dir = g.sub(sh)
    const need = Math.min(MAX_LUNGE, Math.max(0, dir.length() - (stretch ? STRIKE_REACH_M : ARM_REACH)) + extra)
    dir.normalize()
    const L = need * k
    const flat = new THREE.Vector3(dir.x, 0, dir.z).normalize()
    // the WHOLE BODY travels: skinned spines cannot stretch more than a couple of centimetres without the
    // coat tearing into a tube, so the chest and shoulder blade take a small capped share and the root the rest
    const chestL = Math.min(0.022, L * 0.16)
    const scapL = Math.min(0.014, L * 0.1)
    const rootL = rootShare(L)
    r.rest = Math.max(0, rootShare(need) - rootL)
    p.root.x += flat.x * rootL
    p.root.z += flat.z * rootL
    p.lunge.x += flat.x * rootL
    p.lunge.z += flat.z * rootL
    p.lunge.m = Math.hypot(p.lunge.x, p.lunge.z)
    p.root.y += 0.008 * k
    p.off('chest', dir.x * chestL, dir.y * chestL + 0.012 * k * lowRise, dir.z * chestL)
    p.off(`scapula_${side}`, dir.x * scapL, dir.y * scapL, dir.z * scapL)
    // the hind legs push off and partly slide with the body (a planted swat keeps them where they stand: the legs
    // extend behind); the other forepaw unweights and comes along
    const slide = Math.min(1, rootL / 0.06)
    if (!r.plantFeet) {
      p.plant.footL = Math.min(p.plant.footL, 1 - 0.55 * slide)
      p.plant.footR = Math.min(p.plant.footR, 1 - 0.55 * slide)
    }
    const offPaw = other(side) === 'L' ? 'pawL' : 'pawR'
    p.plant[offPaw] = Math.min(p.plant[offPaw], 1 - 0.7 * slide)
    // rise into it: shoulders come up toward the rival's head height (less when already reared); the chest
    // turns the striking shoulder forward (ry + brings the RIGHT shoulder forward) and the head stays back and
    // away, so the skulls never meet while the arm passes in front of the face
    const fwd = side === 'R' ? 1 : -1
    const kr = k * lowRise
    p.rot('pelvis', -6 * kr).rot('chest', -7 * kr, 10 * fwd * k, 0)
    p.rot('neck', -20 * kr, 6 * fwd * k, 0).rot('head', 4 * k, 4 * fwd * k, -8 * fwd * k)
  }
}

/** Which side of the rival faces this actor's striking paw. */
function facingCheek(paw: Side): Side {
  // Mango's near paw is his RIGHT; it lands on Cash's LEFT cheek (both on the camera side), and vice versa.
  return other(paw)
}

const defs = {
  // ── Cash: the tell ─────────────────────────────────────────────────────
  tellWindup: {
    dur: 2000,
    group: 'arm',
    exclusive: true,
    fn(p, t) {
      const s: Side = 'L' // Cash strikes with his near (left) paw
      const lift = ramp(t, 0, 90, 'snap')
      const wind = ramp(t, 40, 280, 'out')
      // sudden silence: everything freezes and tightens; the head drops into a glare from under the brows
      // (the chew's chin-up and lens turn snap back to Mango at the same moment: layerChew)
      p.lids(0.22 * lift).morph('brow_angry', 0.35 * lift).ears(0.55 * lift, 0.3 * lift, 0)
      p.rot('head', 11 * lift, 0, 0).rot('neck', -3 * lift)
      p.whisker.fan += -10 * lift
      // shoulder lifts and the paw leaves the hood
      // (shoulder blade offsets tent the coat into a fin; lift mostly by rolling the chest instead)
      p.off(`scapula_${s}`, 0.003 * wind, 0.014 * lift, -0.008 * wind)
      p.rot('chest', 0, 0, 6 * lift)
      p.plant.pawL = 1 - lift
      arm(p, s, -62 * wind, 74 * wind, 42 * wind, 1, 14 * wind)
      // weight transfers to the right legs, torso coils
      p.off('chest', -0.012 * wind, 0.01 * wind, -0.022 * wind).rot('chest', -4 * wind, 7 * wind, 7 * wind)
      p.rot('spine', 0, 4 * wind, 3 * wind)
      // tiny tremble of held power
      p.rot(`upperarm_${s}`, 1.1 * Math.sin(t * 0.11) * wind)
      // one tail lash
      const lash = envelope(t, 70, 40, 220)
      p.rot('tail_4', 0, 0, 18 * lash).rot('tail_5', 0, 0, 24 * lash).rot('tail_6', 0, 0, 28 * lash)
    },
  },
  strike: {
    dur: 1400,
    group: 'arm',
    exclusive: true,
    // (a smooth hand-off: the windup's cocked elbow bends the other way from the stance, and a fast-out hand-off
    // would carry the FK arm through straight, flipping the IK elbow, while the swinging arm is still bent)
    fn(p, t, a, d) {
      // Cash's near (left) paw arcs to Mango's near cheek, contact at t = 110 ms.
      // d.whiffAt (local ms): Mango ducked; the swing blends over him and the paw hangs in empty space.
      // d.hangMs / d.backMs: the director cuts the hang short when a counter lands (knocked out of it).
      // d.cheap: the cheap shot after a whiffed or blocked bap or a flinch (from wherever the paw is: on the hood, or up in the guard).
      const s: Side = 'L'
      const rival = a.rival
      if (!rival) return
      const whiffAt = d.whiffAt as number | undefined
      const wf = whiffAt === undefined ? 0 : ramp(t, whiffAt, whiffAt + 55, 'out')
      const reach = 110
      const hang = wf > 0 ? ((d.hangMs as number | undefined) ?? 520) : S.holdMs + 60
      if (!d.p0) d.p0 = a.rig.worldPos(`socket_paw_${s}`, v())
      const p0 = d.p0 as THREE.Vector3
      // live cheek until contact, then latched so the head can snap away from the paw; the pad lands just outside
      // the cheek's fur (as the slap does) so the paw presses on the face instead of sinking into it
      let hit: THREE.Vector3
      let ref: THREE.Vector3
      const latched = t >= reach && Boolean(d.hit)
      if (latched) {
        hit = d.hit as THREE.Vector3
        ref = hit.clone()
      } else {
        const cheek = rival.cheek(facingCheek(s), v())
        hit = cheek.clone().add(cheek.clone().sub(rival.headPos(v())).normalize().multiplyScalar(0.012))
        ref = cheek
        if (t >= reach) d.hit = hit.clone()
      }
      // whiff goal: over the ducked head and a little past it (V2, d.over: overM higher, so the paw hangs in the air
      // above the pancake with a gap instead of patting the flattened head; classic keeps its height)
      const lift = d.over ? 0.085 + actingV2.stuck.overM : 0.085
      const whiffGoal = hit.clone().add(new THREE.Vector3(0, lift, 0)).add(hit.clone().sub(p0).setY(0).multiplyScalar(0.25))
      const goal = hit.clone().lerp(whiffGoal, wf)
      const ctrl = p0.clone().lerp(goal, 0.5).add(new THREE.Vector3(0, 0.07, 0))
      const u = ramp(t, 0, reach, 'in')
      const back = ramp(t, reach + hang, reach + hang + ((d.backMs as number | undefined) ?? 300), 'inOut')
      const pos = t < reach ? bez(p0, ctrl, goal, u) : goal
      // V2 (d.stuck): he overbalances onto the empty swing and stays stuck there for the reply (the lesson's held
      // reply: hangMs Infinity). The weight goes forward onto the planted paw, the hips come up, and he teeters on
      // three legs with the tail windmilling, the paw wobbling up in the air: never a statue.
      const stuck = d.stuck && wf > 0 ? ramp(t, reach - 30, reach + 90, 'out') * (1 - back) * wf : 0
      if (stuck > 0) {
        const K = actingV2.stuck
        const teeter = Math.sin(((t - reach) / K.teeterMs) * Math.PI * 2) * stuck
        p.off('chest', 0, -0.014 * stuck, K.leanM * stuck).off('pelvis', 0, 0.012 * stuck, 0.014 * stuck)
        p.rot('chest', 7 * stuck, 0, K.teeterDeg * teeter).rot('spine', 4 * stuck, 0, 0.5 * K.teeterDeg * teeter)
        p.root.roll += 0.5 * K.teeterDeg * teeter
        pos.y += 0.007 * teeter
        p.rot('tail_3', 0, 0, 16 * teeter).rot('tail_4', 0, 0, 22 * teeter).rot('tail_5', 0, 0, 28 * teeter)
        p.plant.pawR = 1
      }
      const track = { actor: rival, socket: `socket_cheek_${facingCheek(s)}`, ref, k: t < reach ? u * (1 - wf) : 0 }
      // a smear only around the contact frame; a whiff hangs on a plain, straight arm
      p.target.L = { pos, w: 1 - back, track: t >= reach && !latched ? { ...track, latch: d } : track, stretch: smear(t, reach) }
      p.plant.pawL = back
      // lunge: the shoulders and chest drive the reach (forelegs stay plausible)
      const lunge = Math.min(ramp(t, 0, reach, 'out'), 1 - back)
      // (a whiff hangs where it swung: only a landing strike is fitted to the arm)
      reachLunge(p, a, s, goal, lunge * (1 - 0.35 * wf), 0, true, 1 - wf)
      // the head stays back while the shoulder drives in (chin up off the neck, nose kept level), so the arm,
      // not the skull, crosses the gap (the actor's head clearance pass takes back whatever lunge is left over);
      // neck and head turn back against the chest's twist, so the snarl stays open to the lens
      // (a whiff has no head in the way: the chin stays down on the glare)
      const held = lunge * (1 - wf)
      const lens = a.lensSide * lunge
      p.rot('neck', -14 * held, 6 * lens, 0).rot('head', 9 * held, 6 * lens, 0)
      p.lids(0.2 * lunge * (1 - wf)).morph('snarl', 0.7 * lunge * (1 - wf))
      if (d.cheap) {
        // the cheap shot (no tell, no dodge): a smirk once it has landed
        const smirk = ramp(t, reach, reach + 120, 'out') * (1 - back)
        p.morph('smug', 0.8 * smirk).morph('brow_up', 0.35 * smirk).morph('snarl', -0.4 * smirk)
      }
      if (wf > 0) {
        // "uh oh": paw hangs in empty space, eyes widen, ears go sideways; overbalance a touch
        const oh = ramp(t, reach, reach + 120, 'out') * (1 - back) * wf
        p.lids(-0.45 * oh).morph('brow_up', 0.9 * oh).morph('brow_angry', -0.6 * oh)
        p.jawOpen += 7 * oh
        p.ears(-0.2 * oh, 0.5 * oh, 8 * oh)
        p.off('chest', 0, -0.006 * oh, 0.012 * oh).rot('head', 0, 0, -5 * oh)
        // and a quick glance at the lens (the audience saw that too), held while the counter knocks him out of it
        const look = ramp(t, reach - 30, reach + 50, 'out') * wf
        p.rot('neck', 6 * oh, 4 * a.lensSide * look, 0).rot('head', 6 * oh, 12 * a.lensSide * look, 0)
        p.look = 1 - 0.4 * oh
      }
    },
  },

  guard: {
    dur: 60000,
    group: 'arm',
    exclusive: true,
    blendMs: 110,
    fn(p, t, a, d) {
      // Concept 12: after a bap lands, Cash's near (left) paw comes up off the hood and stays up in front of his
      // chest, pad toward Mango, while he glares over it with his mouth open. A bap into it is blocked. It must not
      // read as the tell: the windup coils the paw up and BACK in silence with a squint; this paw is high and
      // forward and he hisses. d.until (local ms): he lowers it to chew again. d.block (local ms): a bap hit it, so
      // the paw gives and springs back. The cheap shot swings from it (the strike displaces this clip).
      if (t < 0) return
      const s: Side = 'L'
      const G = acting.guard
      const until = d.until as number | undefined
      if (until !== undefined && t > until + G.lowerMs) return
      const rise = ramp(t, 0, G.raiseMs, 'out')
      const up = rise * (until === undefined ? 1 : 1 - ramp(t, until, until + G.lowerMs, 'inOut'))
      if (!d.p0) d.p0 = a.rig.worldPos(`socket_paw_${s}`, v())
      const p0 = d.p0 as THREE.Vector3
      const bob = Math.sin(t * 0.011)
      const blk = d.block as number | undefined
      const jolt = blk === undefined ? 0 : envelope(t - blk, 12, 30, 170)
      // in front of the chest, a hand's width up, toward Mango; knocked back and down a little by a block
      const guardPt = localPoint(a, `scapula_${s}`, 0.012, -0.02 + 0.004 * bob - 0.014 * jolt, 0.15 - 0.03 * jolt)
      const pos = p0.clone().lerp(guardPt, rise)
      p.target[s] = { pos, w: up }
      p.plant.pawL = 1 - up
      p.rot(`paw_${s}`, 30 * up)
      // the shoulder comes up with it and the body leans back off the bap; the other paws take the weight
      p.off(`scapula_${s}`, 0, 0.01 * up, 0.004 * up)
      p.rot('chest', 0, 4 * up, 5 * up).off('chest', 0, 0.004 * up, -0.014 * up - 0.006 * jolt)
      // the face: chin up, glaring down the paw at Mango, mouth open in a hiss, ears half back
      p.rot('neck', -6 * up).rot('head', -5 * up + 6 * jolt, 0, -3 * jolt)
      p.lids(0.18 * up).morph('brow_angry', 0.6 * up).morph('snarl', 0.65 * up).ears(0.55 * up, 0.35 * up)
      p.jawOpen += 15 * up
      p.whisker.fan += -8 * up
      const lash = envelope(t, 60, 40, 240)
      p.rot('tail_4', 0, 0, -16 * lash).rot('tail_5', 0, 0, -22 * lash)
    },
  },

  // ── V2 (beginner duel): Cash ───────────────────────────────────────────
  warn: {
    dur: 60000,
    group: 'arm',
    exclusive: true,
    snap: true,
    blendMs: 56,
    fn(p, t, a, d) {
      // The warning (PLAY.md 2-6 s, art 01): the instant he stops chewing his near paw goes up and BACK over his
      // shoulder, away from Mango (the white boot up behind his head is the phone-size silhouette), the jaw freezes
      // and the head and shoulders load toward the swat for the whole warning. Never a statue: the held power
      // trembles and grows, he breathes (stance layer), the tail tip twitches; d.held (the lesson's warning, which
      // waits for DUCK) adds a slow sway and an ear flick now and then. The swipe (strike) displaces this clip and
      // leaves from the cocked paw. Different from the shield in silhouette, not colour: that paw is straight out at
      // Mango, pad first.
      if (t < 0) return
      const s: Side = 'L'
      const W = actingV2.warn
      const snap = ramp(t, 0, 90, 'out')
      const draw = ramp(t, 0, W.drawMs, 'out')
      const L = ramp(t, W.drawMs * 0.6, W.loadMs, 'in')
      const held = Boolean(d.held)
      if (!d.p0) d.p0 = a.rig.worldPos(`socket_paw_${s}`, v())
      const p0 = d.p0 as THREE.Vector3
      const trem = (Math.sin(t * 0.083) * (0.5 + 1.1 * L) + 0.6 * Math.sin(t * 0.211 + 1.1) * L) * draw
      const sway = held ? Math.sin(t * 0.0042) * ramp(t, 900, 1500, 'inOut') : 0
      // the cocked paw: beside his head and back (model -Z), a little out toward the lens so it never hides
      const cock = localPoint(a, `scapula_${s}`, W.pawOut, W.pawUp + 0.012 * L + 0.0016 * trem, -W.pawBack - W.loadBackM * L + 0.006 * sway)
      const pos = p0.clone().lerp(cock, draw)
      // up and over on the way back (never through his own face)
      pos.y += 0.03 * Math.sin(Math.PI * draw)
      p.target[s] = { pos, w: 1 }
      p.plant.pawL = 1 - draw
      // elbow forward and up, the forearm folded back so the paw curls over (the IK keeps this bend plane)
      arm(p, s, -100 * draw, 104 * draw, 46 * draw + 1.2 * trem, 1, 16 * draw)
      // art 01's load: the front sinks into a crouch (rump up), the shoulder hunches up, the chest coils away from
      // Mango onto the far legs; it keeps loading
      p.off(`scapula_${s}`, 0.004 * draw, 0.02 * draw + 0.008 * L, -0.004 * draw)
      p.off('chest', 0.006 * draw, -W.crouchM * draw - 0.5 * W.crouchM * L, -W.coilM * draw - 0.6 * W.coilM * L).rot('chest', -3 * draw, 5 * draw, 8 * draw + 3 * L)
      p.rot('spine', 0, 5 * draw, 3 * draw).off('pelvis', 0, 0.006 * draw, -0.006 * L)
      // the head drops low into a glare from under the brows and turns a touch with the shoulder (loading), jaw frozen
      p.rot('neck', 5 * draw + 3 * L - 3 * snap, -5 * draw, 0).rot('head', 12 * snap + 5 * L + 1.5 * sway, 4 * draw, -3 * draw)
      p.lids(0.26 * snap + 0.08 * L).morph('brow_angry', 0.45 * snap + 0.35 * L).morph('snarl', 0.25 * L)
      p.ears(0.6 * snap + 0.2 * L, 0.3 * snap + 0.2 * L)
      p.lidTilt += 6 * snap
      p.whisker.fan += -12 * snap - 6 * L
      // the held warning: an ear flick every 1.4 s (alive, not a statue)
      if (held) for (let k = 1100; k < t; k += 1400) p.ears(0.3 * envelope(t - k, 40, 30, 180, 'snap'), 0, 16 * envelope(t - k, 40, 30, 180, 'snap'), 1, 'R')
      // one tail lash, then the tip twitches
      const lash = envelope(t, 70, 40, 220)
      const tip = Math.sin(t * 0.017) * 0.6 + Math.sin(t * 0.041) * 0.4
      p.rot('tail_4', 0, 0, 18 * lash + 4 * tip).rot('tail_5', 0, 0, 24 * lash + 8 * tip).rot('tail_6', 0, 0, 28 * lash + 12 * tip)
    },
  },
  shieldV2: {
    dur: 60000,
    group: 'arm',
    exclusive: true,
    blendMs: 100,
    fn(p, t, a, d) {
      // Cash's forward shield (V2): the near paw straight out at Mango's face, pad first ("talk to the paw"), a
      // different silhouette from the warning's pulled-back paw. d.chewing: he keeps chewing behind it (after a
      // quick slap, or a flinch he saw), smug; otherwise (his guard choice) he hisses over it. d.until (local ms): he
      // lowers it. d.block (local ms): a BAP clacked into it, so it gives and springs back.
      if (t < 0) return
      const s: Side = 'L'
      const SH = actingV2.shield
      const until = d.until as number | undefined
      if (until !== undefined && t > until + SH.lowerMs) return
      const rise = ramp(t, 0, SH.raiseMs, 'out')
      const up = rise * (until === undefined ? 1 : 1 - ramp(t, until, until + SH.lowerMs, 'inOut'))
      if (!d.p0) d.p0 = a.rig.worldPos(`socket_paw_${s}`, v())
      const p0 = d.p0 as THREE.Vector3
      const blk = d.block as number | undefined
      const jolt = blk === undefined ? 0 : envelope(t - blk, 10, 30, 190)
      const bob = Math.sin(t * 0.009)
      // straight out from the shoulder into the gap between the faces, above his white muzzle (the white boot reads
      // against Mango's coat and the street, not his own chest), knocked back and up by a clack
      const pt = localPoint(a, `scapula_${s}`, SH.outM, SH.reachUp + 0.003 * bob + 0.01 * jolt, SH.reachFwd - SH.blockM * jolt)
      p.target[s] = { pos: p0.clone().lerp(pt, rise), w: up, stretch: acting.reach.restMax }
      p.plant.pawL = 1 - up
      // pad first: the wrist bends back so the pad faces Mango ("talk to the paw")
      p.rot(`paw_${s}`, SH.wristDeg * up - 22 * jolt)
      p.off(`scapula_${s}`, 0, 0.01 * up, 0.012 * up)
      // the shoulder leans into the paw while the head pulls back behind it, chin up; a clack rocks him
      p.rot('chest', 0, 3 * up, 4 * up).off('chest', 0, 0.006 * up, 0.008 * up - 0.01 * jolt)
      p.off('head', 0, 0.004 * up, -SH.headBackM * up)
      const chewing = Boolean(d.chewing)
      if (chewing) {
        // smug behind the paw: chin up, lids low, a brow up
        p.rot('neck', -9 * up).rot('head', -6 * up + 5 * jolt, 0, 4 * up)
        p.lids(0.2 * up).morph('smug', 0.6 * up).morph('brow_up', 0.35 * up)
      } else {
        p.rot('neck', -9 * up).rot('head', -6 * up + 6 * jolt, 0, -3 * jolt)
        p.lids(0.18 * up).morph('brow_angry', 0.6 * up).morph('snarl', 0.65 * up).ears(0.55 * up, 0.35 * up)
        p.jawOpen += 15 * up
        p.whisker.fan += -8 * up
      }
      const lash = envelope(t, 60, 40, 240)
      p.rot('tail_4', 0, 0, -16 * lash).rot('tail_5', 0, 0, -22 * lash)
    },
  },
  pulse: {
    dur: 420,
    group: 'pulse',
    exclusive: true,
    fn(p, t, _a, d) {
      // A double swat's announcement (inside the chew): the near shoulder pumps up and the elbow pops out, the chest
      // rolls with it and the head bobs; the second pump is bigger. Readable with the sound off.
      const P = actingV2.pulse
      const k = curve(t, [[0, 0], [P.ms * 0.3, 1, 'snap'], [P.ms * 0.55, 0.85, 'out'], [P.ms, 0, 'inOut']]) * (d.n === 2 ? 1.25 : 1)
      // the whole front pumps (it reads behind a raised shield too): shoulders up and the chest heaves, the head
      // nods into it
      p.off('scapula_L', 0.004 * k, P.liftM * k, -0.006 * k).off('scapula_R', -0.002 * k, 0.6 * P.liftM * k, -0.004 * k)
      p.off('chest', 0, P.heaveM * k, -0.006 * k)
      p.root.y += 0.5 * P.heaveM * k
      p.rot('chest', -4 * k, 3 * k, 7 * k).rot('upperarm_L', 0, 0, 8 * k)
      p.rot('neck', 6 * k).rot('head', -9 * k, 0, 3 * k)
      p.ears(0.2 * k, 0.1 * k, 8 * k).morph('brow_angry', 0.3 * k)
      p.rot('tail_5', 0, 0, 20 * k).rot('tail_6', 0, 0, 26 * k)
    },
  },
  pulseCock: {
    dur: 60000,
    group: 'arm',
    exclusive: true,
    blendMs: 110,
    fn(p, t, a, d) {
      // The double swat's announcement, in a shape of its own (cycle 2, C2R1-01 / C2R2-04: cycle 1 cocked this paw up
      // and BACK like the warning, and players who learned "paw back: duck" ducked at the pumps and took both swats).
      // The paw pulled back now belongs to the warning alone, and the forward paw to the shield. On each shoulder
      // pump (d.pumps: local ms of each; the pulse clip times the shoulders) the near paw lifts LOW in front of his
      // chest and STAMPS the hood, claws out: one stamp for each swat to come, the second harder. Between the stamps
      // and after them the paw is planted on the metal, the ears stay flat and the head ducks into each stamp. The
      // warning (an arm clip) takes over from the planted paw.
      if (t < 0) return
      const s: Side = 'L'
      const P = actingV2.pulse
      const rival = a.rival
      if (!d.p0) d.p0 = a.rig.worldPos(`socket_paw_${s}`, v())
      const p0 = d.p0 as THREE.Vector3
      if (!d.fwd) {
        const f = rival ? rival.rig.worldPos('head', v()).sub(a.rig.worldPos('head', v())) : new THREE.Vector3(-1, 0, 0)
        d.fwd = f.setY(0).normalize()
      }
      const fwd = d.fwd as THREE.Vector3
      let lift = 0
      let slam = 0
      const pumps = (d.pumps as number[] | undefined) ?? [0]
      pumps.forEach((at, i) => {
        const big = i === 1 ? P.secondK : 1
        const u = t - at
        // up and a little forward over the first third of the pump, then down hard onto the hood
        lift = Math.max(lift, curve(u, [[0, 0], [P.ms * 0.34, 1, 'out'], [P.ms * 0.5, 0, 'in'], [P.ms, 0, 'inOut']]) * big)
        slam = Math.max(slam, envelope(u - P.ms * 0.5, 10, 40, 160, 'snap') * big)
      })
      const on = ramp(t, 0, 90, 'out')
      const pos = p0.clone().addScaledVector(fwd, P.stampFwdM * lift)
      pos.y += P.stampUpM * lift
      p.target[s] = { pos, w: 1 }
      p.plant.pawL = 1 - Math.min(1, lift)
      // a short foreleg lift (elbow back and out, the wrist hanging, claws out), the pad slapped flat on the stamp
      arm(p, s, -30 * lift, 40 * lift, 30 * lift - 14 * slam, 1, 0)
      p.rot(`paw_${s}`, 20 * lift - 10 * slam)
      // the shoulder hitches up into the lift and drops onto the stamp, the chest jolts down with it, the head ducks in
      p.off(`scapula_${s}`, 0, 0.016 * lift - 0.008 * slam, 0.004 * lift)
      p.off('chest', 0, -0.01 * slam, 0.004 * slam).rot('chest', 3 * slam, 0, -3 * lift)
      p.rot('head', 6 * slam, 0, 0).rot('neck', 4 * slam)
      // ears flat and a hard glare for the whole announcement
      p.ears(0.75 * on, 0.55 * on).morph('brow_angry', 0.45 * on).lids(0.12 * on)
      p.whisker.fan += -10 * on
    },
  },
  boop: {
    dur: actingV2.lesson.boopMs,
    group: 'react',
    exclusive: true,
    snap: true,
    fn(p, t, a) {
      // The lesson's playful bap lands, and it is the first laugh (cycle 2, C2R1-06: the jiggle alone was too small at
      // phone size): his head whips round toward the lens, the cheek wobbles, eyes squeezed and ears flat; a beat of
      // stunned stillness; then he turns his head back slowly, chin up, and stares Mango down from under flat lids and
      // an angry brow, the paw still up at his mouth (the lens is on his face: director-v2 playBap). No damage.
      const dir = a.lensSide
      const D = actingV2.lesson.boopMs
      const w = Math.exp(-t / 220) * Math.sin(t * 0.045) * ramp(t, 0, 20, 'snap')
      const sq = envelope(t, 10, 40, 160)
      // the whip: out in 60 ms, held stunned, then the slow turn back (300-760 ms)
      const whip = ramp(t, 0, 60, 'snap') * (1 - ramp(t, 300, 760, 'inOut'))
      const stare = ramp(t, 420, 820, 'inOut') * (1 - ramp(t, D - 200, D, 'inOut'))
      p.rot('head', -3 * sq - 8 * whip - 10 * stare, (6 * w + 26 * whip) * dir, (9 * w + 14 * whip) * dir).rot('neck', -4 * whip - 8 * stare, (2 * w + 12 * whip) * dir, 3 * w * dir)
      p.morph('cheek_puff_L', 0.9 * sq + 0.4 * Math.abs(w)).morph('cheek_puff_R', 0.3 * Math.abs(w))
      // eyes squeezed shut on the hit, wide in the stunned beat, then the flat-lidded glare
      p.lids(envelope(t, 25, 90, 120, 'snap') - 0.25 * ramp(t, 160, 260) * (1 - ramp(t, 380, 480)) + 0.2 * stare)
      p.ears(1.0 * whip + 0.7 * stare, 0.6 * whip + 0.8 * stare, 0)
      const huh = ramp(t, 160, 300, 'out') * (1 - ramp(t, 420, 560))
      p.morph('brow_up', 0.8 * huh).morph('brow_angry', -0.3 * huh + 0.9 * stare).morph('snarl', 0.25 * stare)
      p.whisker.fan += 10 * sq - 10 * stare
      p.whisker.lift += 8 * w
      // the glare holds his eyes on Mango
      p.look = Math.max(p.look, stare)
      p.headAim = Math.max(p.headAim, 0.6 * stare)
    },
  },
  lick: {
    dur: 60000,
    group: 'arm',
    exclusive: true,
    blendMs: 120,
    fn(p, t, a, d) {
      // The lesson opens on Cash licking one paw, eyes half shut, on Mango's warm spot: the near paw up at his mouth,
      // the head tipped down into it, the tongue strokes are the jaw and a head nod (period lesson.lickMs). d.until
      // (local ms): he puts the paw down (the warning takes it over).
      if (t < 0) return
      const s: Side = 'L'
      const until = d.until as number | undefined
      if (until !== undefined && t > until + 200) return
      const up = ramp(t, 0, 260, 'inOut') * (until === undefined ? 1 : 1 - ramp(t, until, until + 200, 'inOut'))
      if (!d.p0) d.p0 = a.rig.worldPos(`socket_paw_${s}`, v())
      const p0 = d.p0 as THREE.Vector3
      const ph = (t / actingV2.lesson.lickMs) * Math.PI * 2
      const stroke = Math.max(0, Math.sin(ph))
      // the paw in front of his chin, pad toward his mouth
      const mouth = localPoint(a, 'head', 0.012, -0.055 + 0.006 * stroke, 0.07)
      p.target[s] = { pos: p0.clone().lerp(mouth, up), w: up }
      p.plant.pawL = 1 - up
      arm(p, s, -70 * up, 70 * up, -40 * up, 1, -10 * up)
      p.rot('neck', 10 * up).rot('head', 14 * up + 6 * stroke * up, 0, -6 * up)
      p.jawOpen += (7 + 7 * stroke) * up
      p.morph('mouth_wu', 0.35 * stroke * up).morph('smug', 0.5 * up)
      p.lids(0.55 * up)
      p.look = 1 - 0.85 * up
      p.headAim *= 1 - up
      p.ears(-0.1 * up, 0.15 * up)
    },
  },

  // ── Mango: dodge and counters ─────────────────────────────────────────
  duck: {
    dur: 1200,
    group: 'body',
    exclusive: true,
    snap: true,
    fn(p, t, _a, d) {
      const until = (d.until as number | undefined) ?? 380
      const rel = (d.releaseMs as number | undefined) ?? 150
      const down = ramp(t, 0, 70, 'snap') * (1 - ramp(t, until, until + rel, 'out'))
      p.off('chest', 0, -0.075 * down, 0.018 * down).off('pelvis', 0, -0.03 * down, -0.01 * down)
      p.rot('chest', 8 * down).rot('neck', 22 * down).rot('head', -6 * down, 0, -4 * down)
      p.ears(1 * down, 0.55 * down).lids(0.45 * down).morph('snarl', 0.35 * down)
      p.rot('tail_1', 18 * down).rot('tail_2', 12 * down)
    },
  },
  pancake: {
    dur: 60000,
    group: 'body',
    exclusive: true,
    snap: true,
    blendMs: 18,
    fn(p, t, _a, d) {
      // V2 duck (art 04): Mango pancakes flat on the hood in squashMs (chest and belly down, elbows out, chin on the
      // metal), ears flat, eyes squeezed, tail flat; the chain swings (director). d.until (local ms, default the
      // tuning hold): he rises in riseMs. d.early: the same pancake before the warning (the wobble follows).
      const P = actingV2.pancake
      if (t < 0) return
      const until = (d.until as number | undefined) ?? P.holdMs
      if (t > until + P.riseMs + 20) return
      const down = ramp(t, 0, P.squashMs, 'out') * (1 - ramp(t, until, until + P.riseMs, 'out'))
      // a squash overshoot on landing, and a little bounce as he settles
      let land = envelope(t - P.squashMs * 0.6, 20, 10, 90)
      // V3: every fresh DUCK while he is already down (d.renew, local ms) shows its own answer: a renewed press into
      // the metal (the shoulders and chest squash a little further, the ears tuck tighter), never a pop up first
      const R2 = P.renew
      let renew = 0
      for (const r of (d.renew as number[] | undefined) ?? []) renew = Math.max(renew, envelope(t - r, R2.inMs, R2.holdMs, R2.outMs))
      land = Math.max(land, renew)
      // pass 3: in the reply he glances up at the paw hanging over him (eyes first, the head lifts after), so the
      // BAP reads as his answer to it; any press cuts it (the counter's popUp, a new duck)
      const glance = d.glanceAt === undefined ? 0 : ramp(t, d.glanceAt as number, (d.glanceAt as number) + P.glanceMs, 'out') * down
      p.eyeLift += P.glanceEyeDeg * glance
      p.rot('head', -P.glanceHeadDeg * glance).rot('neck', -0.4 * P.glanceHeadDeg * glance)
      p.off('chest', 0, -P.dropM * down - 0.008 * land - R2.dropM * renew, 0.012 * down).off('pelvis', 0, -P.pelvisDropM * down, -0.012 * down)
      p.off('scapula_L', 0, -R2.shoulderM * renew, 0).off('scapula_R', 0, -R2.shoulderM * renew, 0)
      p.ears(0.25 * renew, 0.1 * renew)
      p.rot('pelvis', -4 * down).rot('chest', 10 * down).rot('neck', 40 * down).rot('head', -18 * down, 0, -3 * down)
      p.scl('head', 1 - 0.03 * land)
      // elbows splayed out to the sides (planted paws hold: the forelegs fold flat): the flat read comes from the
      // splay and the low head, not from sinking the chest through the metal (cycle 2, C2R2-06)
      p.rot('upperarm_L', 0, 0, P.splayDeg * down).rot('upperarm_R', 0, 0, -P.splayDeg * down)
      p.ears(1.1 * down, 0.9 * down).lids(0.6 * down).morph('brow_up', 0.25 * down).morph('snarl', 0.25 * down)
      p.whisker.fan += -10 * down
      p.whisker.lift += -6 * down
      p.rot('tail_1', 26 * down).rot('tail_2', 16 * down).rot('tail_3', 8 * down)
      p.headAim *= 1 - 0.6 * down
    },
  },
  wobble: {
    dur: 60000,
    group: 'wobble',
    exclusive: true,
    fn(p, t, a, d) {
      // Off balance (an early duck's recovery, a press while off balance): he sways and blinks it off; d.until (local
      // ms) is when he is steady again (the director moves it out when he mashes), d.k grows the sway. The lens sees
      // him from the side, so the sway is fore and aft over his feet and the head loops (toward the lens and back,
      // nodding), not a roll it would hardly see.
      if (t < 0) return
      const until = (d.until as number | undefined) ?? 600
      if (t > until + 220) return
      const k = Math.min(1.6, (d.k as number | undefined) ?? 1)
      const on = ramp(t, 0, 90, 'out') * (1 - ramp(t, until, until + 220, 'inOut'))
      const sw = Math.sin(t * 0.016) * on * k
      const cw = Math.cos(t * 0.016) * on * k
      const bob = Math.sin(t * 0.032 + 0.6) * on * k
      // cycle 2 (C2R1-10: at phone size the wobble hardly showed): a big drunken sway, the body rolling W.rollDeg and
      // the chest and head rolling with it (10-15 degrees at the head), the lids squinting
      const W = actingV2.wobble
      p.root.z += 0.016 * sw
      p.root.pitch += 2.5 * bob
      p.root.roll += W.rollDeg * sw
      p.off('chest', 0, -0.006 * Math.abs(bob), 0.008 * sw).rot('chest', 0, 0, W.chestDeg * sw)
      // (the loop favours the lens: his face stays in view)
      const loop = a.lensSide * (0.35 * on * k + 0.65 * cw)
      p.rot('neck', 4 * bob, 4 * loop, -4 * sw).rot('head', 6 * sw, 10 * loop, -W.headDeg * sw)
      p.lids(W.lids * on + 0.3 * Math.max(0, bob)).morph('brow_up', 0.45 * on).ears(0.2 * on, 0.6 * on, 6 * sw)
      p.jawOpen += 4 * on
      p.whisker.fan += 6 * sw
    },
  },
  paw: {
    dur: 1800,
    group: 'armR',
    exclusive: true,
    snap: true,
    fn(p, t, a, d) {
      // Mango's V2 BAP (fires on press: the paw moves on the input's frame). d.mode: 'slap' the quick slap on Cash's
      // near cheek (the director holds both for the light preset's pose pause at contact); 'clack' the pad meets his
      // shield paw (hollow clack) and bounces back, the body staggers; 'whiff' at nothing (the warning, a double's gap,
      // the air): the paw reaches, holds d.holdMs out in empty air and drops; 'short' off balance: a feeble half swat
      // that falls short and low; 'play' the lesson's playful bap on his cheek. Weight transfer from the chest: the
      // reach comes from the body's lunge and the chest's turn, the foreleg stays its own length.
      if (t < 0) return
      const s: Side = 'R'
      const rival = a.rival
      if (!rival) return
      const Bp = actingV2.bap
      const mode = (d.mode as string | undefined) ?? 'slap'
      const C = mode === 'play' ? actingV2.lesson.contactMs : mode === 'whiff' || mode === 'short' ? Bp.reachMs : Bp.contactMs
      const A = Math.min(Bp.anticipationMs, C - 30)
      const holdW = (d.holdMs as number | undefined) ?? 130
      if (!d.c0) d.c0 = a.rig.worldPos(`socket_paw_${s}`, v())
      const c0 = d.c0 as THREE.Vector3
      let goal: THREE.Vector3
      let ref: THREE.Vector3 | null = null
      if (t >= C && d.hit) goal = d.hit as THREE.Vector3
      else {
        if (mode === 'clack') {
          // his shield paw: the pad meets it on Mango's side of it
          const gp = rival.rig.worldPos('socket_paw_L', v())
          goal = gp.clone().add(c0.clone().sub(gp).setY(0).normalize().multiplyScalar(0.02))
        } else {
          const cheek = rival.cheek(facingCheek(s), v())
          const onCheek = cheek.clone().add(cheek.clone().sub(rival.headPos(v())).normalize().multiplyScalar(0.012))
          if (mode === 'whiff') goal = onCheek.lerp(c0, 0.3).add(new THREE.Vector3(0, 0.01, 0))
          else if (mode === 'short') goal = onCheek.lerp(c0, 0.55).add(new THREE.Vector3(0, -0.05, 0))
          else {
            goal = onCheek
            ref = cheek
          }
        }
        if (t >= C) d.hit = goal.clone()
      }
      const antic = ramp(t, 0, A, 'out')
      const strikeU = ramp(t, A, C, mode === 'short' ? 'out' : 'in')
      // a short draw back and UP (shoulder first), then the arc comes down and across onto the cheek: a swat from
      // above, pad first, not a jab along the forearm
      const hits0 = mode === 'slap' || mode === 'play' || mode === 'clack'
      const swat0 = mode === 'slap' || mode === 'play'
      const draw = c0.clone().add(c0.clone().sub(goal).multiplyScalar(swat0 ? 0.04 : 0.14)).add(new THREE.Vector3(0, hits0 ? Bp.drawUpM : 0.014, 0))
      const ctrl = draw.clone().lerp(goal, 0.55).add(new THREE.Vector3(0, hits0 ? Bp.arcUpM : 0.045, 0))
      let pos: THREE.Vector3
      let back: number
      let end: number
      if (t < A) pos = c0.clone().lerp(draw, antic)
      else if (t < C) pos = bez(draw, ctrl, goal, strikeU)
      else if (mode === 'clack') {
        // bounced off the paw: back toward Mango and up, then down to the hood
        const rebound = goal.clone().add(c0.clone().sub(goal).multiplyScalar(0.55)).add(new THREE.Vector3(0, 0.03, 0))
        pos = goal.clone().lerp(rebound, ramp(t, C, C + Bp.bounceMs, 'out'))
      } else if (mode === 'whiff') {
        // the extended paw holds out in empty air (a tiny drift), then sags
        pos = goal.clone().add(new THREE.Vector3(0, -0.012 * ramp(t, C, C + holdW, 'in'), 0))
      } else if (mode === 'short') pos = goal.clone().add(new THREE.Vector3(0, -0.025 * ramp(t, C, C + 140, 'out'), 0))
      else pos = goal
      if (mode === 'slap' || mode === 'play') {
        back = ramp(t, C + Bp.holdMs, Math.max(Bp.retractMs, C + Bp.holdMs + 150), 'inOut')
        end = Math.max(Bp.resumeMs, C + Bp.holdMs + 390)
      } else if (mode === 'clack') {
        back = ramp(t, C + Bp.bounceMs, C + Bp.bounceMs + 260, 'inOut')
        end = C + Bp.bounceMs + 300
      } else if (mode === 'whiff') {
        back = ramp(t, C + holdW, C + holdW + 260, 'inOut')
        end = C + holdW + 300
      } else {
        back = ramp(t, C + 120, C + 360, 'inOut')
        end = C + 400
      }
      if (t > end) return
      const swat = mode === 'slap' || mode === 'play'
      const settle = swat ? 1 - ramp(t, end - 280, end, 'inOut') : 1 - back
      const socket = `socket_cheek_${facingCheek(s)}`
      const track = ref ? (t >= C ? { actor: rival, socket, ref, k: 0, latch: d } : { actor: rival, socket, ref, k: t < A ? 0 : strikeU }) : undefined
      const hits = mode === 'slap' || mode === 'play' || mode === 'clack'
      p.target[s] = { pos, w: 1 - back, track, stretch: hits ? smear(t, C) : R.restMax }
      p.plant.pawR = back
      // the wrist: cocked back in the draw, it snaps down pad-first through the strike and flicks once on the way off
      const flick = swat ? envelope(t - (C + Bp.holdMs), 25, 20, 90, 'snap') : 0
      p.rot(`paw_${s}`, (swat ? Bp.wristCockDeg * antic * (1 - strikeU) : 0) - 35 * strikeU * (1 - back) - Bp.flickDeg * flick)
      // the body drives it: the shoulder draws back first, then the chest turns the shoulder into the swat
      const into = Math.max(strikeU * (1 - back), 0) * settle
      const wind = antic * (1 - strikeU)
      p.off(`scapula_${s}`, 0, 0.008 * wind + (swat ? 0.01 * wind : 0), -0.014 * wind)
      p.rot('chest', 0, -9 * wind + 8 * into, 0)
      // a cat's swat (cycle 2, C2R2-05): the elbow comes up and bends in the draw so the paw rises from the shoulder,
      // then the forearm unfolds down onto the cheek; the body leans in less (slapLungeK of the reach the planted cat
      // lacks, so the hind feet barely slide), the rest is the rise on the hind legs and the arm
      if (swat) arm(p, s, -48 * wind, 58 * wind, 0, 1, 0)
      const lunge = mode === 'play' ? 0.75 * Bp.slapLungeK : mode === 'short' ? 0.45 : mode === 'whiff' ? 0.85 : mode === 'slap' ? Bp.slapLungeK : 1
      // the quick slap and the playful bap are planted swats (cycle 3): the hind feet stay put, the front reaches
      reachLunge(p, a, s, goal, into * lunge, mode === 'slap' ? 0.012 : 0, true, hits ? 1 : 0, mode === 'slap' || mode === 'play')
      // the front of the body rises into the swat (the shoulder above his cheek, the hind legs drive): weight, not a
      // longer foreleg
      if (hits) p.rear = Math.max(p.rear, Bp.riseK * (mode === 'play' ? 0.7 : 1) * Math.max(antic * (swat ? 0.2 : 0.5), into))
      p.rot('spine', 0, 6 * into, 0)
      // neck and head turn back against the chest's twist and the chin comes down onto his target, so his face stays
      // open to the lens through the reach and the contact (the cat you play: eyes and the grin on screen, not the
      // back of his head with the nose to the sky); it holds through the pose pause and eases off with the retract
      const face = Math.max(into, swat ? antic * 0.5 * (1 - back) : 0) * actingV2.bap.faceLensK
      const lens = a.lensSide * face
      p.rot('neck', 10 * face, 12 * lens, 0).rot('head', 8 * face, 18 * lens, 0)
      if (mode === 'play') p.morph('smug', 0.6 * into).lids(0.25 * into).ears(-0.2 * into, 0, 6 * into)
      else p.morph('snarl', 0.8 * into).lids(0.15 * into).ears(0.5 * into, 0.2 * into)
      if (mode === 'clack') {
        // "ow": the pad stings, eyes wide, the head knocked back; the stagger back off the shield
        const oh = ramp(t, C + 10, C + 90, 'out') * (1 - ramp(t, C + 420, C + 520))
        const knock = envelope(t - C, 12, 40, 240)
        p.lids(-0.45 * oh).morph('brow_up', 0.9 * oh).morph('brow_angry', -0.5 * oh).ears(-0.15 * oh, 0.6 * oh)
        p.rot('head', -9 * knock, 0, 4 * knock).off('chest', 0, 0.004 * knock, -0.022 * knock)
        p.root.z += -0.018 * knock
        p.jawOpen += 10 * oh
      } else if (mode === 'whiff' || mode === 'short') {
        // overreached into nothing: a lean onto the paw, then embarrassed
        const over = envelope(t - C, 40, holdW, 260)
        const oops = ramp(t, C + 40, C + 180) * (1 - ramp(t, C + holdW + 300, C + holdW + 420))
        p.off('chest', 0, -0.012 * over, 0.012 * over)
        p.lids(0.3 * oops).morph('brow_up', 0.7 * oops).ears(0.35 * oops, 0.55 * oops)
        p.jawOpen += 6 * oops
      }
    },
  },
  noseIn: {
    dur: 2600,
    group: 'flourish',
    exclusive: true,
    fn(p, t, a) {
      // Lesson: Mango noses into view, curious: neck long and low toward Cash, ears forward, two sniffs, then he
      // settles back into the face-off
      const k = curve(t, [[0, 0], [380, 1, 'out'], [1700, 1], [2600, 0, 'inOut']])
      const sniff = Math.max(0, Math.sin(t * 0.06)) ** 3 * ramp(t, 300, 500) * (1 - ramp(t, 1500, 1800))
      p.off('chest', 0, -0.012 * k, 0.022 * k).rot('neck', 8 * k, 0, 0).rot('head', -10 * k + 2 * sniff, 0, 4 * a.lensSide * k)
      p.ears(-0.3 * k, 0, -6 * k).lids(-0.15 * k).morph('brow_up', 0.4 * k).morph('brow_angry', -0.4 * k)
      p.whisker.fan += 14 * k + 6 * sniff
      p.morph('nose_wrinkle', 0.5 * sniff)
    },
  },
  rear: {
    dur: 60000,
    group: 'rear',
    exclusive: true,
    snap: true,
    fn(p, t, _a, d) {
      // Art 05: up on the hind legs for the counters; d.until (local ms) brings him back down; d.k (V2) part way up;
      // d.stepM (V2's big slap): he steps in toward the rival as he rears, so the rear-up's lean back (about 13 cm at
      // the head) leaves his head in the duel frame through the windup
      const until = (d.until as number | undefined) ?? 460
      const up = ramp(t, 0, 85, 'out') * (1 - ramp(t, until, until + 300, 'inOut')) * ((d.k as number | undefined) ?? 1)
      p.rear = Math.max(p.rear, up)
      // V2 (d.k set): the rear-up pitches the tail root down toward the hood, so the tail lifts with it and never
      // dips through the metal (cycle 2: 25-58 mm under it after a KO); classic rounds keep V1's tail
      if (d.k !== undefined) p.rot('tail_1', actingV2.pancake.rearTailDeg * up).rot('tail_2', 0.5 * actingV2.pancake.rearTailDeg * up)
      const step = (d.stepM as number | undefined) ?? 0
      if (step) p.root.z += step * ramp(t, 0, 110, 'out') * (1 - ramp(t, until, until + 300, 'inOut'))
      // landing: a small settle into the hood as the front paws come down
      const land = envelope(t - until - 230, 30, 20, 160)
      p.off('chest', 0, -0.012 * land, 0)
    },
  },
  slap: {
    dur: S.resumeMs + 60,
    group: 'armR',
    exclusive: false,
    snap: true,
    fn(p, t, a, d) {
      // shoulder back 65 ms → paw arcs to the cheek by 110 ms → hold 45 ms → retract by 320 → resume by 650.
      // Both counters use the near paw on the near cheek (art 05): a second slap that starts while this one
      // still holds sets d.yieldAt (local ms); from then the newer slap owns the paw (it re-cocks from the
      // cheek, a visible retract, and lands again) and this one's body drive fades out under it.
      const s = (d.side as Side | undefined) ?? 'R'
      const rival = a.rival
      if (!rival) return
      const big = Boolean(d.big)
      const yieldAt = d.yieldAt as number | undefined
      const keep = yieldAt === undefined ? 1 : 1 - ramp(t, yieldAt, yieldAt + 80, 'out')
      if (!d.p0) d.p0 = a.rig.worldPos(`socket_paw_${s}`, v())
      const p0 = d.p0 as THREE.Vector3
      let goal: THREE.Vector3
      let ref: THREE.Vector3 | null = null
      const latched = t >= S.contactMs && Boolean(d.hit)
      if (latched) goal = d.hit as THREE.Vector3
      else {
        const cheek = rival.cheek(facingCheek(s), v())
        // contact slightly outside the cheek surface
        goal = cheek.clone().add(cheek.clone().sub(rival.headPos(v())).normalize().multiplyScalar(0.012))
        ref = cheek
        if (t >= S.contactMs) d.hit = goal.clone()
      }
      const antic = ramp(t, 0, S.anticipationMs, 'out')
      const strikeU = ramp(t, S.anticipationMs, S.contactMs, 'in')
      const back = ramp(t, S.contactMs + S.holdMs, S.retractMs, 'inOut')
      const settle = 1 - ramp(t, S.retractMs, S.resumeMs, 'inOut')
      // 1) draw the shoulder back
      p.off(`scapula_${s}`, 0, 0.008 * antic * keep, -0.014 * antic * (1 - strikeU) * keep)
      p.rot('chest', 0, (s === 'R' ? -9 : 9) * antic * (1 - strikeU) * keep, 0)
      // once retracted (or yielded) the paw is free: newer clips (the next slap, the finisher windup) own its
      // target and plant weight (clips run newest first, so an older slap would otherwise overwrite them)
      const owns = back < 1 && (yieldAt === undefined || t < yieldAt)
      if (owns) p.plant[s === 'L' ? 'pawL' : 'pawR'] = back
      // 2) arc to the cheek, 3) hold, 4) retract
      const cocked = localPoint(a, `scapula_${s}`, s === 'L' ? 0.03 : -0.03, 0.03, -0.01)
      const ctrl = cocked.clone().lerp(goal, 0.55).add(new THREE.Vector3(0, 0.05, 0))
      let pos: THREE.Vector3
      if (t < S.anticipationMs) pos = p0.clone().lerp(cocked, antic)
      else if (t < S.contactMs) pos = bez(cocked, ctrl, goal, strikeU)
      else pos = goal
      // late contact pass: follow the cheek's last-frame motion on the approach, fix the latch on impact
      const socket = `socket_cheek_${facingCheek(s)}`
      const track = ref
        ? t >= S.contactMs
          ? { actor: rival, socket, ref, k: 0, latch: d }
          : { actor: rival, socket, ref, k: t < S.anticipationMs ? 0 : strikeU }
        : undefined
      if (owns) p.target[s] = { pos, w: 1 - back, track, stretch: smear(t, S.contactMs) }
      if (owns) p.rot(`paw_${s}`, -35 * strikeU * (1 - back))
      // weight transfer into the slap: the body lunge closes the reach (the foreleg stays its own length)
      const into = Math.max(strikeU * (1 - back), 0) * settle * keep
      reachLunge(p, a, s, goal, into, big ? 0.02 : 0)
      p.rot('spine', 0, (s === 'R' ? 6 : -6) * into, 0)
      p.morph('snarl', 0.85 * into).lids(0.15 * into).ears(0.55 * into, 0.2 * into)
      // V2 (d.face): neck and head turn back to the lens and the chin comes down onto him, as the BAP does (the double
      // slap from the rear-up kept his nose to the sky); classic sends no flag
      if (d.face) {
        const face = into * actingV2.bap.faceLensK
        p.rot('neck', 10 * face, 10 * a.lensSide * face, 0).rot('head', 8 * face, 14 * a.lensSide * face, 0)
      }
      // pop up out of the duck on the first slap
      if (d.n === 1) p.off('chest', 0, 0.03 * antic * settle * keep, 0)
    },
  },
  bap: {
    dur: 60000,
    group: 'armR',
    exclusive: true,
    snap: true,
    fn(p, t, a, d) {
      // Concept 12. When the RELEASE TO BAP bar opens (local 0) Mango's near (right) paw cocks up off the hood and
      // stays up, trembling, while the thumb holds. d.swing (local ms, the bap): a short draw, then the arc at Cash,
      // contact slap.contactMs after the release. d.mode: 'hit' lands on his near cheek, 'blocked' meets his raised
      // paw and bounces back, 'whiff' falls short through the air in front of his chin. d.drop (local ms): a let-go
      // before the gold zone, or the tell, puts the paw back down.
      if (t < 0) return
      const s: Side = 'R'
      const rival = a.rival
      if (!rival) return
      const B = acting.bap
      const swing = d.swing as number | undefined
      const drop = d.drop as number | undefined
      if (!d.p0) d.p0 = a.rig.worldPos(`socket_paw_${s}`, v())
      const p0 = d.p0 as THREE.Vector3
      if (swing === undefined) {
        if (drop !== undefined && t > drop + B.dropMs) return
        const lift = ramp(t, 0, B.cockMs, 'out')
        const w = lift * (drop === undefined ? 1 : 1 - ramp(t, drop, drop + B.dropMs, 'inOut'))
        // up beside the shoulder and a little forward, the pad turned toward Cash; held power trembles in it
        const cocked = localPoint(a, `scapula_${s}`, -0.025, 0.0 + 0.0025 * Math.sin(t * 0.13), 0.08)
        p.target[s] = { pos: p0.clone().lerp(cocked, lift), w }
        p.plant.pawR = 1 - w
        p.rot(`paw_${s}`, -40 * w)
        p.off(`scapula_${s}`, 0, 0.008 * w, -0.012 * w)
        p.rot('chest', 0, -7 * w, 0)
        return
      }
      const tb = t - swing
      const mode = (d.mode as string | undefined) ?? 'hit'
      const C = S.contactMs
      const A = Math.min(B.anticipationMs, C - 30)
      const end = mode === 'hit' ? S.resumeMs : C + B.bounceMs + 520
      if (tb > end) return
      // the swing starts where the paw is at the release (cocked, or still coming up), latched
      if (!d.c0) d.c0 = a.rig.worldPos(`socket_paw_${s}`, v())
      const c0 = d.c0 as THREE.Vector3
      let goal: THREE.Vector3
      let ref: THREE.Vector3 | null = null
      if (tb >= C && d.hit) goal = d.hit as THREE.Vector3
      else {
        if (mode === 'blocked') {
          // his raised paw (the guard clip): the pad meets it just on Mango's side of it
          const gp = rival.rig.worldPos('socket_paw_L', v())
          goal = gp.clone().add(c0.clone().sub(gp).setY(0).normalize().multiplyScalar(0.022))
        } else {
          const cheek = rival.cheek(facingCheek(s), v())
          const onCheek = cheek.clone().add(cheek.clone().sub(rival.headPos(v())).normalize().multiplyScalar(0.012))
          if (mode === 'whiff') goal = onCheek.lerp(c0, 0.4).add(new THREE.Vector3(0, -0.04, 0))
          else {
            goal = onCheek
            ref = cheek
          }
        }
        if (tb >= C) d.hit = goal.clone()
      }
      const antic = ramp(tb, 0, A, 'out')
      const strikeU = ramp(tb, A, C, 'in')
      const draw = c0.clone().add(c0.clone().sub(goal).multiplyScalar(0.12)).add(new THREE.Vector3(0, 0.01, 0))
      const ctrl = draw.clone().lerp(goal, 0.55).add(new THREE.Vector3(0, 0.04, 0))
      let back: number
      let pos: THREE.Vector3
      if (tb < A) pos = c0.clone().lerp(draw, antic)
      else if (tb < C) pos = bez(draw, ctrl, goal, strikeU)
      else if (mode === 'blocked') {
        // bounced off the paw: back toward Mango and up, then down to the hood
        const rebound = goal.clone().add(c0.clone().sub(goal).multiplyScalar(0.5)).add(new THREE.Vector3(0, 0.025, 0))
        pos = goal.clone().lerp(rebound, ramp(tb, C, C + B.bounceMs, 'out'))
      } else if (mode === 'whiff') {
        // nothing there: the paw carries on through and down
        const through = goal.clone().add(goal.clone().sub(c0).multiplyScalar(0.35)).add(new THREE.Vector3(0, -0.03, 0))
        pos = goal.clone().lerp(through, ramp(tb, C, C + 120, 'out'))
      } else pos = goal
      if (mode === 'hit') back = ramp(tb, C + S.holdMs, S.retractMs, 'inOut')
      else if (mode === 'blocked') back = ramp(tb, C + B.bounceMs, C + B.bounceMs + 260, 'inOut')
      else back = ramp(tb, C + 150, C + 420, 'inOut')
      const settle = mode === 'hit' ? 1 - ramp(tb, S.retractMs, S.resumeMs, 'inOut') : 1 - back
      const socket = `socket_cheek_${facingCheek(s)}`
      const track = ref
        ? tb >= C
          ? { actor: rival, socket, ref, k: 0, latch: d }
          : { actor: rival, socket, ref, k: tb < A ? 0 : strikeU }
        : undefined
      p.target[s] = { pos, w: 1 - back, track, stretch: mode === 'whiff' ? R.restMax : smear(tb, C) }
      p.plant.pawR = back
      p.rot(`paw_${s}`, -35 * strikeU * (1 - back))
      // the body drives it (the shoulders close the reach; a whiff is not fitted to the arm)
      const into = Math.max(strikeU * (1 - back), 0) * settle
      reachLunge(p, a, s, goal, into * (mode === 'whiff' ? 0.8 : 1), mode === 'hit' ? 0.015 : 0, true, mode === 'whiff' ? 0 : 1)
      p.rot('spine', 0, 6 * into, 0)
      p.morph('snarl', 0.85 * into).lids(0.15 * into).ears(0.55 * into, 0.2 * into)
      if (mode === 'blocked') {
        // "uh oh": eyes wide, brows up, the head knocked back as the paw rebounds
        const oh = ramp(tb, C + 20, C + 120, 'out') * (1 - ramp(tb, C + 520, C + 600))
        const knock = envelope(tb - C, 15, 40, 220)
        p.lids(-0.45 * oh).morph('brow_up', 0.85 * oh).morph('brow_angry', -0.5 * oh).ears(-0.1 * oh, 0.5 * oh)
        p.rot('head', -7 * knock, 0, 0).off('chest', 0, 0, -0.01 * knock)
      } else if (mode === 'whiff') {
        // overbalanced after the empty swing, embarrassed
        const over = envelope(tb - C, 40, 120, 300)
        const oops = ramp(tb, C + 60, C + 220) * (1 - ramp(tb, C + 480, C + 600))
        p.off('chest', 0, -0.01 * over, 0.012 * over)
        p.lids(0.3 * oops).morph('brow_up', 0.65 * oops).ears(0.35 * oops, 0.55 * oops)
        p.jawOpen += 6 * oops
      }
    },
  },
  hitReact: {
    dur: 760,
    group: 'react',
    exclusive: true,
    snap: true,
    // a second slap re-snaps the head from wherever the first left it (a long blend would swallow the hit)
    blendMs: 24,
    fn(p, t, _a, d) {
      // Art 05: the paw drives the struck cheek BACK, so the head snaps back (snap in 40 ms) and swings toward the
      // struck side, which for Cash's near cheek turns the pained face TO the lens; the struck side rolls up and the
      // cheek squashes, neck and shoulders follow, the body is shoved off the paw. d.n = 2 (the second counter)
      // hits harder: a bigger snap, a body shove and a longer squash, so both slaps read.
      const side = (d.side as Side | undefined) ?? 'L'
      const second = (d.n as number | undefined) === 2
      const big = (d.big ? 1.6 : 1) * (second ? 1.35 : 1)
      const toward = side === 'L' ? 1 : -1 // hit on the left cheek: the face turns left (ry +)
      const away = -toward
      // the second slap lands while the first still holds the head round (counters are ~160 ms apart): it snaps on
      // from there instead of dropping the turn for the hit pause
      const head0 = second ? 0.7 : 0
      const head = curve(t, [[0, head0], [52, 1, 'out'], [190, 0.75, 'out'], [650, 0, 'inOut']])
      const neck = curve(t, [[0, 0], [20, 0], [95, 1, 'out'], [650, 0, 'inOut']])
      const chest = curve(t, [[0, 0], [50, 0], [160, 1, 'out'], [650, 0, 'inOut']])
      p.rot('head', -16 * head * big, 12 * toward * head * big, 18 * toward * head * big)
      p.rot('neck', -6 * neck * big, 5 * toward * neck * big, 5 * toward * neck * big)
      p.rot('chest', 0, 2 * toward * chest * big, 3 * toward * chest).off('chest', 0.006 * away * chest * big, 0, -0.012 * chest * big)
      // the whole body is shoved off the paw (the planted feet hold, the body sways over them)
      const shove = envelope(t, 50, 60, 360)
      p.root.x += 0.012 * away * shove * big
      p.root.z += -0.01 * shove * big
      // squash on contact: the cheek flattens into the paw
      const sq = envelope(t, 8, second ? 45 : 30, 90)
      p.scl('head', 1 - 0.07 * sq * big)
      // face: eyes squeeze shut on the hit, then pop open ("you did NOT") before the blinks
      const squeeze = curve(t, [[0, 0], [22, 1, 'snap'], [115, 1], [190, 0, 'out']])
      const pop = curve(t, [[0, 0], [130, 0], [200, 1, 'out'], [520, 0.2, 'inOut'], [700, 0]])
      p.lids(squeeze - 0.55 * pop)
      p.jawOpen += 20 * squeeze * big + 10 * pop
      p.jawSide += -0.004 * away * squeeze
      p.morph('snarl', 0.78 * squeeze).morph(side === 'L' ? 'cheek_puff_R' : 'cheek_puff_L', 0.95 * squeeze)
      p.morph('brow_angry', -0.55 * squeeze + 0.7 * pop).morph('brow_up', 0.72 * squeeze)
      for (const b of acting.blinksMs) p.lids(envelope(t - b, 30, 20, 40, 'snap', 'out'))
      p.ears(0.9 * neck, 0.8 * neck)
      p.whisker.fan += -14 * squeeze
      p.whisker.lift += 6 * squeeze
    },
  },
  struck: {
    dur: 820,
    group: 'react',
    exclusive: true,
    snap: true,
    fn(p, t, _a, d) {
      // Mango takes Cash's paw on his right (near) cheek: head snaps to his left, body recoils. d.body scales the
      // recoil (the cheap shot lands in the close chew lens, where the full recoil takes his head out of the frame)
      // d.v2 (cycle 2, ART.md's order for a hit): the contact holds (the director's pose pause), the shoulder recoils
      // first, then the head follows through, bigger and later; the default is V1's head-first snap
      const v2 = Boolean(d.v2)
      const head = v2
        ? curve(t, [[0, 0], [35, 0.15, 'out'], [130, 1, 'snap'], [300, 0.7, 'out'], [760, 0, 'inOut']])
        : curve(t, [[0, 0], [52, 1, 'out'], [220, 0.7, 'out'], [700, 0, 'inOut']])
      const take = v2 ? curve(t, [[0, 0], [35, 0], [95, 1, 'snap'], [260, 0.8, 'out'], [720, 0, 'inOut']]) : curve(t, [[0, 0], [50, 0], [180, 1, 'out'], [700, 0, 'inOut']])
      const body = take * (typeof d.body === 'number' ? d.body : 1)
      p.rot('head', -10 * head, 26 * head, -12 * head).rot('neck', -4 * body, 10 * body, -4 * body)
      p.off('chest', 0, 0.01 * body, -0.035 * body).off('pelvis', 0, 0, -0.012 * body)
      // the struck shoulder is knocked back and up before the head goes
      if (v2) p.off('scapula_R', 0, 0.012 * take, -0.02 * take).rot('chest', 0, -6 * take, 4 * take)
      const sq = envelope(t, 10, 30, 90)
      p.scl('head', 1 - 0.06 * sq)
      const squeeze = curve(t, [[0, 0], [25, 1, 'snap'], [180, 1], [320, 0.2, 'out']])
      p.lids(squeeze).morph('snarl', 0.78 * squeeze).morph('brow_up', 0.45 * squeeze)
      p.jawOpen += 20 * squeeze
      // angry glare afterwards
      const glare = ramp(t, 300, 520, 'out')
      p.lids(0.15 * glare).morph('brow_angry', 0.72 * glare)
      p.lidTilt += 10 * glare
      p.ears(1 * take, 0.6 * take)
    },
  },

  // ── Mango: growl and finisher ─────────────────────────────────────────
  growl: {
    dur: 60000,
    group: 'face',
    exclusive: true,
    snap: true,
    fn(p, t, a, d) {
      // art 03: low over the front paws, the jaw dropped wide on the fangs, head turned three-quarters to the
      // lens with the eyes still on Cash, ears pinned, whiskers forward
      const rel = d.release as number | undefined
      const on = ramp(t, 0, 140, 'out') * (rel === undefined ? 1 : 1 - ramp(t, rel, rel + 130, 'inOut'))
      if (rel !== undefined && t > rel + 140) return
      const charged = Boolean(d.charged)
      const tremble = Math.sin(t * 0.107) * (0.8 + 0.6 * (charged ? 1 : 0))
      const turn = 20 * a.lensSide * on
      p.off('chest', 0, -0.026 * on, 0.012 * on).rot('chest', 6 * on)
      p.rot('neck', 14 * on, 0.4 * turn, 0).rot('head', -16 * on, tremble * on + 0.6 * turn, tremble * 0.5 * on + 0.3 * turn)
      p.jawOpen += (41 + 2 * Math.sin(t * 0.09)) * on
      p.morph('snarl', 1 * on).morph('nose_wrinkle', 0.9 * on).morph('brow_angry', 0.45 * on)
      p.ears(0.85 * on, 0.45 * on).lids(-0.2 * on)
      p.lidTilt += 6 * on
      p.eyeLimit = Math.max(p.eyeLimit, 40)
      p.whisker.fan += 10 * on
      p.whisker.lift += 4 * on
      // tail lashes while growling
      const lash = Math.sin(t * 0.0126) * on
      p.rot('tail_3', 0, 0, 10 * lash).rot('tail_4', 0, 0, 16 * lash).rot('tail_5', 0, 0, 22 * lash)
    },
  },
  charged: {
    dur: 420,
    group: 'flourish',
    exclusive: true,
    fn(p, t) {
      const k = curve(t, [[0, 0], [60, 1, 'snap'], [420, 0, 'inOut']])
      p.rot('head', -9 * k).scl('chest', 1 + 0.04 * k).ears(-0.4 * k, 0, 6 * k)
    },
  },
  finisherWindup: {
    dur: 60000,
    group: 'arm',
    exclusive: true,
    snap: true,
    // the press can land mid-slap: inertialize out of it
    blendMs: 90,
    fn(p, t, a, d) {
      const s: Side = 'R'
      const k = ramp(t, 0, 170, 'out')
      // from wherever the paw is when the thumb goes down (on the hood, or still on Cash's cheek mid-slap: the
      // slap yields its target this frame), latched on the first frame, so the hand-off never pops
      const p0 = (d.p0 as THREE.Vector3 | undefined) ?? (d.p0 = a.rig.worldPos(`socket_paw_${s}`, v()))
      // The hold never settles. The coil keeps winding to the end of the release window (GAME.md: hold
      // rules.min..rules.max), a "now" pop marks the window opening (with the windup sound's ready ping),
      // and past the window he over-cooks it: squint, strain, the cocked paw starts to sag.
      const build = ramp(t, 170, rules.max, 'in')
      const ready = envelope(t - rules.min, 35, 60, 220)
      const strain = ramp(t, rules.max, rules.max + 380, 'out')
      // held power buzzes rather than sways (two rates), and grows with the hold
      const amp = (0.35 + 1.5 * build + 1.8 * strain) * k
      const buzz = (Math.sin(t * 0.13) + 0.6 * Math.sin(t * 0.37 + 1.3)) * amp
      // he is already reared up (director): coil by TWISTING the right shoulder back (chest to camera,
      // chain on show) rather than leaning back, so he stays over his hind feet and in frame
      p.off('pelvis', 0, -0.02 * k - 0.008 * build, 0).off('chest', 0, 0.012 * k, -0.015 * k - 0.008 * build)
      p.rot('spine', -3 * k, -8 * k - 5 * build, 0).rot('chest', -3 * k, -14 * k - 8 * build, -6 * k + 0.5 * buzz)
      p.plant.pawR = 1 - k
      arm(p, s, -112 * k - 12 * build + 16 * strain + 0.8 * buzz, 98 * k + 8 * build, 52 * k, 1, 22 * k)
      p.off(`scapula_${s}`, 0, 0.012 * k + 0.004 * build, -0.012 * k)
      // The cocked paw goes up beside the head and BACK, away from Cash (art 05's raised fist), so it breaks
      // the silhouette in the combat lens instead of folding into the shoulder; it keeps drawing back while
      // the thumb holds and sags once he over-cooks it. finisherSwing/finisherWhiff start from where it is.
      const cock = localPoint(a, `scapula_${s}`, -0.03, 0.11 + 0.015 * build - 0.035 * strain, -0.1 - 0.03 * build + 0.02 * strain)
      cock.y += 0.003 * buzz
      // drawn back from p0 on a slight rise (full target weight from frame one: no drop to the FK arm)
      const pos = p0.clone().lerp(cock, k)
      pos.y += 0.03 * Math.sin(Math.PI * k)
      p.target[s] = { pos, w: 1 }
      p.rot('head', -8 * k + 0.3 * buzz - 5 * ready, -6 * k, 0.4 * buzz)
      p.jawOpen += 18 * k + 8 * build - 10 * strain
      p.morph('snarl', k).morph('nose_wrinkle', 0.7 * k + 0.3 * build).morph('brow_angry', 0.4 * build + 0.4 * ready)
      p.lids(-0.15 * k - 0.35 * ready + 0.55 * strain).ears(0.6 * k - 0.9 * ready, 0.2 * k)
      p.scl('chest', 1 + 0.035 * ready)
      // tail held stiff and quivering, one flick at the pop
      p.rot('tail_4', 0, 0, 0.8 * buzz + 14 * ready).rot('tail_5', 0, 0, 1.2 * buzz + 20 * ready)
    },
  },
  finisherSwing: {
    dur: 1100,
    group: 'arm',
    exclusive: true,
    snap: true,
    fn(p, t, a, d) {
      const s: Side = 'R'
      const rival = a.rival
      if (!rival) return
      const reach = 85
      // from wherever the windup left the paw (latched on the first frame), so the release never pops
      const cocked = (d.p0 as THREE.Vector3 | undefined) ?? (d.p0 = a.rig.worldPos(`socket_paw_${s}`, v()))
      // live cheek on the way in, latched at contact: the follow-through sweeps on through where the face WAS
      // (down toward the hood, art 06) instead of chasing Cash into the air on a rubber arm
      let cheek: THREE.Vector3
      if (t >= reach && d.hit) cheek = d.hit as THREE.Vector3
      else {
        cheek = rival.cheek(facingCheek(s), v())
        if (t >= reach) {
          d.hit = cheek.clone()
          const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(a.holder.getWorldQuaternion(new THREE.Quaternion()))
          d.through = cheek.clone().addScaledVector(fwd, 0.07).add(new THREE.Vector3(0, -0.15, 0))
        }
      }
      const through = (d.through as THREE.Vector3 | undefined) ?? cheek
      let pos: THREE.Vector3
      if (t < reach) {
        // a haymaker: the cocked paw rides with the shoulder as the body drives in, then sweeps round it over the
        // top onto the cheek at arm's length (a straight-line arc passed next to the shoulder, folding the foreleg
        // shut and whipping the elbow 13 cm in a frame). Directions from the shoulder (as last posed).
        const sh = a.rig.worldPos(`upperarm_${s}`, v())
        if (!d.dir0) {
          d.dir0 = cocked.clone().sub(sh).normalize()
          d.r0 = cocked.distanceTo(sh)
        }
        const dir0 = d.dir0 as THREE.Vector3
        const r1 = cheek.distanceTo(sh)
        const dir1 = cheek.clone().sub(sh).normalize()
        const over = dir0.clone().add(dir1).add(new THREE.Vector3(0, 0.9, 0)).normalize()
        const u = ease('in', t / reach)
        const dir = bez(dir0, over, dir1, u).normalize()
        pos = sh.addScaledVector(dir, (d.r0 as number) + (r1 - (d.r0 as number)) * u)
      } else pos = cheek.clone().lerp(through, ramp(t, reach + 30, reach + 230, 'out'))
      const back = ramp(t, 520, 900, 'inOut')
      p.target[s] = { pos, w: 1 - back, stretch: smear(t, reach) }
      p.plant.pawR = back
      const lunge = curve(t, [[0, 0], [reach, 1, 'out'], [420, 0.85], [900, 0, 'inOut']])
      reachLunge(p, a, s, cheek, lunge, 0.03)
      p.rot('spine', 4 * lunge, 12 * lunge, 0).rot('chest', 6 * lunge, 6 * lunge, 6 * lunge)
      p.rot('head', 4 * lunge, -10 * lunge, 0).morph('snarl', lunge).lids(0.3 * lunge).ears(0.9 * lunge, 0.4 * lunge)
      p.lidTilt += 12 * lunge
    },
  },
  finisherWhiff: {
    dur: 1100,
    group: 'arm',
    exclusive: true,
    snap: true,
    fn(p, t, a, d) {
      const s: Side = 'R'
      const spin = curve(t, [[0, 0], [110, 1, 'out'], [520, 0.8], [1000, 0, 'inOut']])
      const swing = localPoint(a, `scapula_${s}`, -0.05 * (1 - spin), -0.08 + 0.04 * spin, 0.18 * spin)
      // leave the cocked pose smoothly (latched paw position on the first frame)
      const p0 = (d.p0 as THREE.Vector3 | undefined) ?? (d.p0 = a.rig.worldPos(`socket_paw_${s}`, v()))
      const pos = p0.clone().lerp(swing, ramp(t, 0, 90, 'out'))
      p.target[s] = { pos, w: 1 - ramp(t, 600, 950) }
      p.plant.pawR = ramp(t, 600, 950)
      p.rot('spine', 0, -22 * spin, 4 * spin).rot('chest', 0, -16 * spin, 8 * spin)
      p.root.yaw += -12 * spin
      p.root.x += -0.02 * spin
      // embarrassment
      const oops = ramp(t, 180, 380) * (1 - ramp(t, 800, 1100))
      p.lids(0.35 * oops).morph('brow_up', 0.7 * oops).ears(0.4 * oops, 0.6 * oops)
      p.jawOpen += 6 * oops
    },
  },

  // ── KO and results ────────────────────────────────────────────────────
  launch: {
    dur: 760,
    group: 'body',
    exclusive: true,
    snap: true,
    blendMs: 30,
    fn(p, t, a, d) {
      // Art 06: ONE ballistic arc from the hood into the box pile. The body centre (not the feet) flies a
      // parabola at constant horizontal speed, so nothing swings through the hood. The cat turns about its
      // middle: the hit snaps him back (belly and the shocked face to the lens, eyes on Mango, all four legs
      // flung out), then he goes head over heels and lands upside down. d.from/d.to: body-centre world points.
      const L = acting.launch
      const dur = (d.dur as number | undefined) ?? L.ms
      const u = Math.min(1, Math.max(0, t / dur))
      const from = d.from as THREE.Vector3
      const to = d.to as THREE.Vector3
      const peak = (d.peak as number | undefined) ?? L.peakM
      // progress along the parabola: leaves at startSpeed of the mean speed, accelerates into the crash
      const a0 = L.startSpeed
      const s = u * (a0 + (1 - a0) * u)
      const com = from.clone().lerp(to, s)
      com.y += 4 * peak * s * (1 - s) + L.landLiftM * s * s
      const snap = ramp(t, 0, 120, 'out')
      // the backflip: no torque in the air, so it spins up once and keeps turning (eased in, never a pop)
      const x = ramp(u, L.flipFrom, 1, 'lin')
      const pitch = L.leanDeg * snap + (L.flipDeg - L.leanDeg) * x ** 1.35
      const roll = L.rollDeg * Math.sin(Math.PI * u)
      placeCom(p, a, com, pitch, 0, roll)
      Object.assign(p.plant, { pawL: 0, pawR: 0, footL: 0, footR: 0 })
      // spread-eagle (art 06): forelegs up and out with the pads to the lens, hind legs kicked forward
      const k = ramp(t, 0, 90, 'out')
      const flail = Math.sin(t * 0.05)
      for (const s of ['L', 'R'] as const) {
        const o = s === 'L' ? 1 : -1
        p.rot(`upperarm_${s}`, (-118 + 9 * flail * o) * k, 0, 32 * o * k).rot(`forearm_${s}`, -12 * k).rot(`paw_${s}`, -38 * k)
        p.rot(`thigh_${s}`, (-64 - 7 * flail * o) * k, 0, 24 * o * k).rot(`shin_${s}`, -22 * k).rot(`hock_${s}`, -12 * k)
      }
      // belly out; the head counter-rotates against the lean so the face stays on Mango until the flip. Into the
      // crash he curls: the back un-arches and the chin tucks to the chest (upside down that keeps the head end up,
      // over the box rim, not first in), the pose inBoxes holds
      const face = 1 - ramp(u, L.flipFrom, L.flipFrom + 0.22, 'inOut')
      const tuck = ramp(u, L.tuckFrom, 1, 'inOut')
      p.rot('spine', -16 * k + 10 * tuck).rot('chest', -6 * k + 6 * tuck)
      p.rot('neck', 14 * face * snap + 22 * tuck).rot('head', 18 * face * snap + 26 * tuck, 0, 0)
      p.headAim = 0.25 * face
      p.look = 0.3 + 0.7 * face
      // the shocked face: jaw dropped wide, eyes popped, brows up, ears blown flat, whiskers splayed
      const shock = ramp(t, 0, 60, 'snap')
      p.jawOpen += 34 * shock
      p.morph('snarl', 0.3 * shock).morph('brow_up', shock).morph('brow_angry', -shock)
      p.lids(-0.6 * shock).ears(0.65 * shock, 0.8 * shock)
      p.whisker.fan += 18 * shock
      p.whisker.lift += 10 * shock
      p.tailPuff = 1 + 0.4 * shock
      // tail tucked under in fright (also keeps the tumbling body compact, clear of the fender)
      for (let i = 1; i <= 6; i++) p.rot(`tail_${i}`, (16 + 8 * Math.sin(t * 0.03 - i * 0.7)) * k, 0, 0)
    },
  },
  inBoxes: {
    dur: 60000,
    group: 'body',
    exclusive: true,
    blendMs: 40,
    fn(p, t, a, d) {
      // Crashed upside down into the box pile. d.at: body-centre world point where the flight ended (same
      // orientation the launch landed in). In the big open box (d.box, d.boxP/d.boxQ its world pose at the crash,
      // d.rest the resting body centre) his momentum slides him to the far side: on his back in the box, the head
      // end tipped up so the head lolls over the rim (never sunk out of sight), riding the box as it skids. With
      // no box the boxes scatter and he slumps onto his back on the street, head propped up off the ground.
      // Either way: a small bounce, legs in the air twitching, eyes rolling (dazed).
      const L = acting.launch
      const at = d.at as THREE.Vector3
      const box = d.box as THREE.Object3D | undefined
      const fall = ramp(t, 0, L.settleMs, 'in')
      const bump = envelope(t - L.settleMs, 50, 0, 160)
      const com = at.clone()
      com.y += L.landLiftM
      let tiltTo = 26
      let yaw = 0
      if (box && d.rest && d.boxP && d.boxQ) {
        const rest = d.rest as THREE.Vector3
        com.lerp(rest, ramp(t, 0, L.settleMs, 'inOut'))
        com.y += 0.025 * bump
        // ride the box: its motion since the crash carries him (it hops and skids under the impact)
        box.updateWorldMatrix(true, false)
        const dq = box.getWorldQuaternion(new THREE.Quaternion()).multiply((d.boxQ as THREE.Quaternion).clone().invert())
        const bp = box.getWorldPosition(v())
        com.sub(d.boxP as THREE.Vector3).applyQuaternion(dq).add(bp)
        yaw = new THREE.Euler().setFromQuaternion(dq, 'YXZ').y / DEG
        tiltTo = L.boxTiltDeg
      } else com.y = at.y + L.landLiftM + (L.restM - at.y - L.landLiftM) * fall + 0.025 * bump
      // the hips sink and the head end props up (on the rim, or on the boxes' debris)
      const tilt = tiltTo * ramp(t, 0, L.settleMs + 220, 'out')
      placeCom(p, a, com, L.flipDeg + tilt, yaw, 0)
      Object.assign(p.plant, { pawL: 0, pawR: 0, footL: 0, footR: 0 })
      const tw = (k: number) => 14 * Math.max(0, noise1(t / 180 + k, 7)) * (t > 300 ? 1 : 0)
      const k = ramp(t, 0, 200, 'out')
      for (const s of ['L', 'R'] as const) {
        const o = s === 'L' ? 1 : -1
        // in the box, the near foreleg flops out over the side instead of hanging in front of the face
        const flop = box && o === a.lensSide ? k : 0
        p.rot(`upperarm_${s}`, (-118 + 10 * k + 128 * flop) + tw(o), 0, (26 + 24 * flop) * o).rot(`forearm_${s}`, -12 + 40 * k).rot(`paw_${s}`, -38 + 50 * k)
        p.rot(`thigh_${s}`, (-64 - 30 * k) + tw(o + 3), 0, 24 * o).rot(`shin_${s}`, -22 + 60 * k).rot(`hock_${s}`, -12)
      }
      // chin tucked to the chest (upside down that lifts the head off the street; the launch lands him curled like
      // this), the head lolling round to the lens
      const turn = (box ? L.boxTurnDeg : 0) * a.lensSide * k
      p.rot('spine', -6).rot('chest', 0).rot('neck', 22, 0.45 * turn, 0).rot('head', 26, 0.55 * turn, 12 * Math.sin(t / 700))
      p.headAim = 0
      // dazed: lids half down, jaw hanging, eyes rolling round
      p.lids(0.5 * k).morph('brow_up', 0.6).morph('brow_angry', -0.3)
      p.jawOpen += 34 - 20 * k
      p.ears(0.4, 0.7)
      // (eye joint angles only apply while the look-at runs, so keep a trace of it)
      p.look = 0.02
      const r = 0.009 * t
      const roll = 14 * k
      p.rot('eye_L', roll * Math.sin(r), roll * Math.cos(r)).rot('eye_R', roll * Math.sin(r + 2.4), roll * Math.cos(r + 2.4))
      p.whisker.lift -= 6
      p.tailPuff = 1.25
      // on his back the tail curls up off the street (toward the belly), the tip twitching
      for (let i = 1; i <= 6; i++) p.rot(`tail_${i}`, 16 + 6 * k + (i > 4 ? 10 * Math.sin(t / 260 + i) * k : 0), 0, 0)
    },
  },
  victory: {
    dur: 60000,
    group: 'body',
    exclusive: true,
    fn(p, t) {
      // art 08: a beat, then the haunches drop onto the hood (front paws stay put), chest up, a quarter turn
      // to the lens; a second beat later one paw comes up in a fist. Chin up, lids half down: smug.
      const k = ramp(t, 250, 760, 'inOut')
      const f = ramp(t, 1050, 1330, 'out')
      const settle = Math.sin(Math.min(1, Math.max(0, (t - 760) / 260)) * Math.PI) * (1 - f)
      // the beat before the sit: he draws himself up (chest back, chin up), which also keeps the muzzle clear of
      // the victory lens's edge while he still faces where Cash was
      const proud = ramp(t, 0, 200, 'out') * (1 - k)
      p.off('chest', 0, 0.004 * proud, -0.024 * proud).rot('neck', -6 * proud).rot('head', -3 * proud)
      sit(p, SIT_DEG * k, 0)
      // slide forward over the front paws so the forelegs stand straight under the shoulders
      p.root.z += 0.05 * k
      p.off('pelvis', 0, -0.006 * settle, 0)
      // the quarter turn to the lens is a twist up the spine, so the planted front paws stay under the shoulders
      p.rot('spine', -6 * k, -8 * k, 0).rot('chest', -12 * k, -10 * k, 0)
      // the shoulders settle between the straight forelegs, so the planted paws stay on the hood (V1 left the near paw
      // 13 mm in the air: the leg could not reach down from the raised chest)
      p.off('chest', 0, -0.014 * k, 0)
      // the body pitches up ~44 deg: neck stays long (the chain shows on the chest), chin high, and the
      // head aim (director sets gaze to the lens) brings the eyes down onto the viewer
      p.rot('neck', 6 * k, -6 * k, 0).rot('head', 4 * k + 4 * f, -6 * k, -7 * k)
      p.headAim = 0.35 + 0.35 * k
      p.scl('chest', 1 + 0.02 * k)
      // hind legs fold flat under the haunch (FK; the planted hock would sit on the hip)
      p.plant.footL = 1 - k
      p.plant.footR = 1 - k
      for (const s of ['L', 'R'] as const) {
        const o = s === 'L' ? 1 : -1
        p.rot(`thigh_${s}`, -23 * k, 0, 6 * o * k).rot(`shin_${s}`, 62 * k).rot(`hock_${s}`, -70 * k)
      }
      // the fist: elbow stays low in front of the chest, the forearm folds up so the curled paw sits by the
      // chin (limb angles add along the chain: rest -13/+13 deg, body +44 deg forward once sat)
      p.plant.pawR = 1 - f
      arm(p, 'R', -30 * f, -84 * f, 34 * f, 1, 4 * f)
      // a slow, smug blink once the fist is up (the cat's "I know")
      const blink = Math.sin(Math.min(1, Math.max(0, (t - 1650) / 520)) * Math.PI)
      p.lids((0.3 + 0.7 * blink) * k).morph('smug', 0.82 * k).morph('brow_angry', -0.2 * k).morph('brow_up', 0.22 * f)
      // tail lies on the hood and wraps round the front paws (toward the lens)
      p.rot('tail_1', 34 * k, -14 * k, 0)
      for (let i = 2; i <= 6; i++) p.rot(`tail_${i}`, 4 * k, -17 * k, 0)
    },
  },
  smug: {
    dur: 60000,
    group: 'face',
    exclusive: true,
    fn(p, t) {
      const k = ramp(t, 0, 400)
      p.lids(0.55 * k).morph('smug', 1 * k).morph('brow_up', 0.32 * k)
      p.rot('head', -6 * k, 0, -10 * k)
    },
  },
  outraged: {
    dur: 60000,
    group: 'face',
    exclusive: true,
    fn(p, t, _a, d) {
      // art 07, HOOD STOLEN: a double take at the sleeper on HIS hood, then a flat, wide-eyed glare.
      // d.delay (ms) offsets the rival's take (cat-performance: 370 ms).
      const tt = t - ((d.delay as number | undefined) ?? 0)
      // 1) a first glance, nothing registers
      const glance = envelope(tt, 90, 140, 120)
      // 2) the take: head jerks back, eyes pop, brows up, ears snap up, jaw drops
      const take = curve(tt, [[0, 0], [330, 0], [390, 1, 'snap'], [760, 0.85, 'out'], [1250, 0.35, 'inOut']])
      // 3) the glare that stays: low head, ears turned back, eyes still wide, a flat mouth, whiskers forward
      const glare = ramp(tt, 900, 1400, 'inOut')
      p.rot('head', 4 * glance - 12 * take + 7 * glare, 0, 0).rot('neck', -6 * take + 3 * glare)
      p.off('chest', 0, 0.012 * take - 0.006 * glare, -0.01 * take)
      p.lids(-0.15 * glance - 0.75 * take - 0.25 * glare)
      p.morph('brow_up', 0.9 * take + 0.15 * glare).morph('brow_angry', -0.6 * take + 0.75 * glare)
      p.ears(-0.35 * take + 0.55 * glare, 0.1 * take + 0.35 * glare, 10 * take)
      p.jawOpen += 15 * take + 1 * glare
      p.morph('mouth_wu', 0.5 * take).morph('nose_wrinkle', 0.4 * glare).morph('snarl', 0.2 * glare)
      p.lidTilt += 12 * glare
      p.whisker.fan += 16 * take + 8 * glare
      p.whisker.lift += 6 * take
      p.eyeLimit = Math.max(p.eyeLimit, 40)
      // tail tip lashes once the glare sets in
      const lash = Math.sin(tt * 0.011) * glare
      p.rot('tail_5', 0, 0, 14 * lash).rot('tail_6', 0, 0, 20 * lash)
    },
  },
  knockedOff: {
    dur: 60000,
    group: 'body',
    exclusive: true,
    fn(p, t) {
      // Mango slides off the hood backwards with claws scrabbling. The director queues it while he still reels
      // from the hit: nothing before it starts, then the claws come off the hood over a few frames (an instant
      // unplant threw the forepaws 21 cm in one frame)
      if (t < 0) return
      const slide = ramp(t, 60, 620, 'in')
      const drop = ramp(t, 520, 900, 'in')
      p.root.z += -0.32 * slide
      p.root.y += -0.65 * drop
      p.root.roll += 22 * slide
      p.root.pitch += -40 * drop
      const free = ramp(t, 0, 140, 'inOut')
      Object.assign(p.plant, { pawL: 1 - free, pawR: 1 - free, footL: 1 - free, footR: 1 - free })
      const scrab = Math.sin(t * 0.06)
      for (const s of ['L', 'R'] as const) {
        const ph = s === 'L' ? 1 : -1
        p.rot(`upperarm_${s}`, (-70 + 25 * scrab * ph) * free).rot(`forearm_${s}`, 30 * free)
      }
      const shock = ramp(t, 0, 60, 'out')
      p.lids(-0.5 * shock).morph('brow_up', shock).jawOpen += 22 * shock
      p.ears(shock, 0.8 * shock)
    },
  },
  startle: {
    dur: 3200,
    group: 'body',
    exclusive: true,
    fn(p, t) {
      // car alarm: straight-up leap, fur puffed, tail bottle-brush, frozen wide-eyed stare
      const up = curve(t, [[0, 0], [150, 1, 'out'], [470, 0, 'in'], [560, -0.12, 'out'], [700, 0, 'inOut']])
      const puff = curve(t, [[0, 0], [90, 1, 'snap'], [2200, 1], [3200, 0, 'inOut']])
      p.root.y += 0.26 * Math.max(0, up)
      p.off('pelvis', 0, 0.03 * Math.min(0, up), 0)
      p.puff = 1 + 0.12 * puff
      p.tailPuff = 1 + 0.6 * puff
      p.rot('spine', -16 * puff).rot('chest', -6 * puff)
      for (const s of ['L', 'R'] as const) p.rot(`upperarm_${s}`, 0, 0, (s === 'L' ? 14 : -14) * puff)
      for (let i = 1; i <= 6; i++) p.rot(`tail_${i}`, -12 * puff, 0, 0)
      p.lids(-0.6 * puff).morph('brow_up', puff).morph('brow_angry', -puff).ears(1 * puff, 0.9 * puff)
      p.jawOpen += 24 * envelope(t, 60, 500, 400)
      p.look = 1 - puff
    },
  },
  dread: {
    dur: 60000,
    group: 'mood',
    exclusive: true,
    fn(p, t, a, d) {
      // Cash watches the finisher wind up: shrinks back, ears pinned, eyes going wide, one nervous gulp.
      // Steered like the growl: the director sets d.release (local ms) when Mango lets go.
      const rel = d.release as number | undefined
      if (rel !== undefined && t > rel + 260) return
      const on = ramp(t, 0, 160, 'out') * (rel === undefined ? 1 : 1 - ramp(t, rel, rel + 90, 'out'))
      // the glance to the lens outlasts the rest of the dread: he is still looking at us when the swing lands
      const glance = ramp(t, 0, 160, 'out') * (rel === undefined ? 1 : 1 - ramp(t, rel + 60, rel + 260, 'inOut'))
      const grow = ramp(t, 0, rules.max, 'in') * on
      const quiver = Math.sin(t * 0.21) * (0.4 + 1.0 * grow) * on
      p.off('chest', 0, -0.016 * on - 0.01 * grow, -0.018 * on - 0.012 * grow)
      // a nervous glance toward the lens (the face reads while Mango winds up on the far side of it)
      p.rot('neck', 8 * on + 4 * grow, 4 * a.lensSide * glance, 0).rot('head', 6 * on, 8 * a.lensSide * glance, quiver)
      // side-eye: the head turns to us while the eyes stay on the paw
      p.headAim *= 1 - 0.7 * glance
      p.eyeLimit = Math.max(p.eyeLimit, 44 * glance)
      p.ears(0.7 * on + 0.3 * grow, 0.5 * on).lids(-0.35 * on - 0.2 * grow)
      p.morph('brow_up', 0.6 * on + 0.3 * grow).morph('brow_angry', -0.4 * on)
      const gulp = envelope(t - 260, 60, 40, 160)
      p.jawOpen += -3 * on + 5 * gulp * on
      p.rot('tail_3', 0, 0, 3 * quiver).rot('tail_4', 0, 0, 5 * quiver)
    },
  },
  flinch: {
    dur: 320,
    group: 'flourish',
    exclusive: true,
    fn(p, t) {
      const k = curve(t, [[0, 0], [55, 1, 'snap'], [300, 0, 'inOut']])
      p.off('chest', 0, -0.03 * k, -0.01 * k).rot('neck', 10 * k).ears(0.5 * k, 0.2 * k).lids(0.35 * k)
    },
  },
  browRaise: {
    dur: 900,
    group: 'flourish',
    exclusive: true,
    fn(p, t) {
      const k = envelope(t, 90, 450, 300)
      p.morph('brow_up', 0.9 * k).morph('smug', 0.7 * k).morph('brow_angry', -0.5 * k)
      p.rot('head', -4 * k, 0, -6 * k).ears(-0.2 * k, 0, 14 * k, 1, 'L')
    },
  },
  taunt: {
    dur: 1150,
    group: 'flourish',
    exclusive: true,
    fn(p, t, a) {
      // Mango: head rolls 24° over 320 ms, neck leads; jaw opens 8° in three uneven beats with side shifts.
      // The roll lifts the lens side of the face (toward his left shoulder), so the lens sees the face, not the crown.
      const dir = a.lensSide
      const neckK = curve(t, [[0, 0], [200, 1, 'out'], [700, 1], [1150, 0, 'inOut']])
      const headK = curve(t, [[0, 0], [80, 0], [320, 1, 'out'], [700, 1], [1150, 0, 'inOut']])
      p.rot('neck', 0, 0, 9 * dir * neckK).rot('head', -3 * headK, 4 * dir * headK, acting.headRollDeg * dir * headK)
      const beats = [0, 105, 265]
      beats.forEach((b, i) => {
        const e = envelope(t - b, 45, 25, 70)
        p.jawOpen += acting.jawChewDeg * e
        p.jawSide += (i % 2 ? -1 : 1) * 0.003 * e
        if (i === 1) p.morph('mouth_wu', 0.8 * e)
      })
      p.lids(0.1 * headK).morph('smug', 0.4 * headK)
    },
  },
  answerTilt: {
    dur: 1500,
    group: 'flourish',
    exclusive: true,
    fn(p, t, a) {
      // Cash answers with a slower contrary tilt (toward his right shoulder: his lens side comes up)
      const dir = a.lensSide
      const k = curve(t, [[0, 0], [520, 1, 'out'], [1000, 1], [1500, 0, 'inOut']])
      p.rot('neck', 0, 0, 6 * dir * k).rot('head', 2 * k, 3 * dir * k, 18 * dir * k).lids(0.15 * k)
    },
  },
  earTwitch: {
    dur: 300,
    group: 'ear',
    exclusive: false,
    fn(p, t, _a, d) {
      const k = envelope(t, 40, 30, 200, 'snap')
      p.ears(0.35 * k, 0.15 * k, 18 * k, 1, (d.side as Side | undefined) ?? 'L')
    },
  },
  trainEar: {
    dur: 5200,
    group: 'ear',
    exclusive: false,
    fn(p, t, _a, d) {
      const k = envelope(t, 260, 4300, 500)
      const flick = Math.max(0, Math.sin(t * 0.009)) ** 8
      p.ears(0.1 * k + 0.25 * flick * k, 0, 34 * k, 1, (d.side as Side | undefined) ?? 'R')
    },
  },

  // ── spectators ────────────────────────────────────────────────────────
  ooh: {
    dur: 1300,
    group: 'face',
    exclusive: true,
    fn(p, t) {
      // a spectator's "ooh" at a big hit (the double's second slap, the big slap, the KO crash): a startle the whole
      // body reads at phone size, not a face alone. A flinch back and up off the seat on the hit (chest and head
      // snap back, fur and tail puff, eyes and ears wide), the mouth round on the ooh, then a slow lean back in
      const jump = curve(t, [[0, 0], [70, 1, 'out'], [260, 0.8, 'inOut'], [1100, 0, 'inOut']])
      const k = envelope(t, 120, 420, 600)
      p.off('chest', 0, 0.01 * k + 0.012 * jump, -0.02 * k - 0.03 * jump).rot('chest', -10 * jump).rot('neck', -6 * jump)
      p.rot('head', -8 * k - 10 * jump).lids(-0.4 * k - 0.3 * jump).ears(0.4 * k - 0.3 * jump, 0.4 * k)
      p.jawOpen += 10 * k
      p.morph('mouth_wu', k).morph('brow_up', Math.min(1, 0.8 * k + 0.5 * jump))
      p.puff = Math.max(p.puff, 1 + 0.06 * jump)
      p.tailPuff = Math.max(p.tailPuff, 1 + 0.5 * jump)
      p.whisker.fan += 14 * jump
    },
  },
  lateDuck: {
    dur: 1700,
    group: 'face',
    exclusive: true,
    snap: true,
    fn(p, t) {
      // V3 (PROMPTS pass 3, "on a big hit, one spectator ducks late"): the one regular who missed it. The others have
      // already oohed; this one sat blank through the hit, then (the director starts this a beat late) dives flat as if
      // the slap were still coming for it: chest to the ground between the planted forepaws, head down and in, ears
      // pinned, eyes screwed shut, tail clamped round; it holds there trembling, then the head comes up first, wide-eyed,
      // to check it is over, and it sits back up as if nothing happened
      const down = curve(t, [
        [0, 0],
        [70, 1.08, 'snap'],
        [140, 1, 'inOut'],
        [780, 1],
        [1350, 0, 'inOut'],
      ])
      const peek = envelope(t - 780, 220, 300, 380)
      const shake = Math.sin(t * 0.09) * Math.max(0, Math.min(1, (780 - t) / 300)) * down
      p.off('chest', 0, -0.14 * down + 0.03 * peek, 0.035 * down).off('pelvis', 0, -0.03 * down, 0)
      p.rot('spine', 16 * down).rot('chest', 12 * down)
      p.rot('neck', 38 * down - 22 * peek, 0, 2 * shake).rot('head', 26 * down - 24 * peek)
      p.ears(1.1 * down - 0.6 * peek, 0.9 * down - 0.4 * peek, -20 * down + 25 * peek)
      p.lids(0.95 * down * (1 - peek) - 0.45 * peek)
      p.lidCap = 1
      p.morph('brow_up', 0.9 * peek).morph('brow_angry', -0.4 * peek)
      p.whisker.fan += -16 * down + 12 * peek
      p.puff = Math.max(p.puff, 1 + 0.07 * down)
      p.tailPuff = Math.max(p.tailPuff, 1 + 0.4 * down)
      for (let i = 1; i <= 4; i++) p.rot(`tail_${i}`, 10 * down, 0, 0)
      // the eyes come back on the street only with the peek
      p.look = Math.min(p.look, peek)
    },
  },
  chewAlong: {
    dur: 1600,
    group: 'face',
    exclusive: true,
    fn(p, t) {
      // a spectator unconsciously mimics Cash's chew
      const k = envelope(t, 200, 1100, 300)
      const beat = Math.max(0, Math.sin(t * 0.03))
      p.jawOpen += 7 * beat * k
      p.jawSide += 0.003 * Math.sin(t * 0.015) * k
      p.rot('head', 2 * beat * k, 0, 8 * k * Math.sin(t * 0.004))
    },
  },
  flee: {
    dur: 1500,
    group: 'body',
    exclusive: true,
    fn(p, t, a, d) {
      // bolt away from the car alarm with a gallop
      const dir = (d.dir as THREE.Vector3 | undefined) ?? new THREE.Vector3(-1, 0, -1).normalize()
      const start = 120
      const run = Math.max(0, t - start) / 1000
      const world = (d.origin as THREE.Vector3).clone().addScaledVector(dir, run * 3.8)
      world.y += Math.abs(Math.sin(t * 0.03)) * 0.05
      const local = a.holder.worldToLocal(world.clone())
      p.root.x += local.x
      p.root.y += local.y + 0.2 * envelope(t, 90, 20, 120)
      p.root.z += local.z
      Object.assign(p.plant, { pawL: 0, pawR: 0, footL: 0, footR: 0 })
      const g = Math.sin(t * 0.03)
      for (const s of ['L', 'R'] as const) {
        p.rot(`upperarm_${s}`, -40 * g).rot(`forearm_${s}`, 20 + 20 * g)
        p.rot(`thigh_${s}`, 40 * g).rot(`shin_${s}`, -20 - 20 * g)
      }
      p.puff = 1.1
      p.tailPuff = 1.5
      p.lids(-0.5).ears(1, 0.8)
      if (t > 1450) a.holder.visible = false
    },
  },
} satisfies Record<string, ClipDef>

export type ClipName = keyof typeof defs
export const CLIPS: Record<ClipName, ClipDef> = defs
