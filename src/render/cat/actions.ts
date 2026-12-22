// Action clips: time-based choreography written as functions of elapsed ms (freeze-adjusted).
// Model frame: +X = cat's left, +Y up, +Z forward. rx + = front tips down / limb swings back,
// rx − = limb swings forward-up; ry + = turn left; rz + = left side up.
// Timings follow .claude/skills/cat-performance: slap = shoulder back 65 ms, paw to cheek by 110 ms,
// hold 45 ms, retract by 320 ms, resume by 650 ms; head turns before shoulders; Cash blinks at 420/560 ms.
import * as THREE from 'three'
import type { Pose, Side } from './pose.ts'
import type { CatActor } from './actor.ts'
import { curve, envelope, ramp, ease, noise1 } from './curves.ts'
import { acting, rules } from '../../tuning.ts'

type Fn = (p: Pose, t: number, a: CatActor, d: Record<string, unknown>) => void
export interface ClipDef {
  dur: number
  group: string
  exclusive: boolean
  fn: Fn
}

const S = acting.slap
const v = () => new THREE.Vector3()
const other = (s: Side): Side => (s === 'L' ? 'R' : 'L')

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
/** Strike arms may smear up to this length ratio (art 04/05 show long, stretched reaches)... */
const STRETCH = 1.3
/** ...so a lunge only closes what a stretched, slightly bent arm still lacks. */
const STRETCHED_REACH = 0.25
const MAX_LUNGE = 0.16

/**
 * Explosive lunge that closes exactly the reach a planted cat lacks (GAME.md: plausible forelegs, reach
 * from the shoulders). Clips only REQUEST it; resolveReach() applies it after every clip has run, from the
 * rest shoulder carried by this frame's rear-up, so it is stable frame to frame and knows the stance.
 */
function reachLunge(p: Pose, _a: CatActor, side: Side, goal: THREE.Vector3, k: number, extra = 0, stretch = true): void {
  if (k > 0) p.reach.push({ side, goal: goal.clone(), k, extra, stretch })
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

/** Resolve this frame's lunge requests (see reachLunge). */
export function resolveReach(p: Pose, a: CatActor): void {
  if (p.reach.length === 0) return
  const { q, off } = rearXf(Math.min(1, p.rear))
  const lowRise = 1 - 0.7 * Math.min(1, p.rear)
  for (const r of p.reach) {
    const { side, goal, k, extra, stretch } = r
    const sh = a.rig.restModelPos(`upperarm_${side}`, v()).applyQuaternion(q).add(off)
    const g = a.rig.root.worldToLocal(goal.clone())
    const dir = g.sub(sh)
    const need = Math.min(MAX_LUNGE, Math.max(0, dir.length() - (stretch ? STRETCHED_REACH : ARM_REACH)) + extra)
    dir.normalize()
    const L = need * k
    const flat = new THREE.Vector3(dir.x, 0, dir.z).normalize()
    // the WHOLE BODY travels: skinned spines cannot stretch more than a couple of centimetres without the
    // coat tearing into a tube, so the chest and shoulder blade take a small capped share and the root the rest
    const chestL = Math.min(0.022, L * 0.16)
    const scapL = Math.min(0.014, L * 0.1)
    const rootL = Math.max(0, L - chestL - scapL)
    p.root.x += flat.x * rootL
    p.root.z += flat.z * rootL
    p.root.y += 0.008 * k
    p.off('chest', dir.x * chestL, dir.y * chestL + 0.012 * k * lowRise, dir.z * chestL)
    p.off(`scapula_${side}`, dir.x * scapL, dir.y * scapL, dir.z * scapL)
    // the hind legs push off and partly slide with the body; the other forepaw unweights and comes along
    const slide = Math.min(1, rootL / 0.06)
    p.plant.footL = Math.min(p.plant.footL, 1 - 0.55 * slide)
    p.plant.footR = Math.min(p.plant.footR, 1 - 0.55 * slide)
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
      // sudden silence: everything freezes and tightens
      p.lids(0.22 * lift).morph('brow_angry', 0.35 * lift).ears(0.55 * lift, 0.3 * lift, 0)
      p.rot('head', 5 * lift, 0, 0).rot('neck', -5 * lift)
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
    fn(p, t, a, d) {
      // Cash's near (left) paw arcs to Mango's near cheek, contact at t = 110 ms.
      // d.whiffAt (local ms): Mango ducked; the swing blends over him and the paw hangs in empty space.
      // d.hangMs / d.backMs: the director cuts the hang short when a counter lands (knocked out of it).
      const s: Side = 'L'
      const rival = a.rival
      if (!rival) return
      const whiffAt = d.whiffAt as number | undefined
      const wf = whiffAt === undefined ? 0 : ramp(t, whiffAt, whiffAt + 55, 'out')
      const reach = 110
      const hang = wf > 0 ? ((d.hangMs as number | undefined) ?? 520) : S.holdMs + 60
      if (!d.p0) d.p0 = a.rig.worldPos(`socket_paw_${s}`, v())
      const p0 = d.p0 as THREE.Vector3
      // live cheek until contact, then latched so the head can snap away from the paw
      let hit: THREE.Vector3
      const latched = t >= reach && Boolean(d.hit)
      if (latched) hit = d.hit as THREE.Vector3
      else {
        hit = rival.cheek(facingCheek(s), v())
        if (t >= reach) d.hit = hit.clone()
      }
      const ref = hit.clone()
      // whiff goal: over the ducked head and a little past it
      const whiffGoal = hit.clone().add(new THREE.Vector3(0, 0.085, 0)).add(hit.clone().sub(p0).setY(0).multiplyScalar(0.25))
      const goal = hit.clone().lerp(whiffGoal, wf)
      const ctrl = p0.clone().lerp(goal, 0.5).add(new THREE.Vector3(0, 0.07, 0))
      const u = ramp(t, 0, reach, 'in')
      const back = ramp(t, reach + hang, reach + hang + ((d.backMs as number | undefined) ?? 300), 'inOut')
      const pos = t < reach ? bez(p0, ctrl, goal, u) : goal
      const track = { actor: rival, socket: `socket_cheek_${facingCheek(s)}`, ref, k: t < reach ? u * (1 - wf) : 0 }
      p.target.L = { pos, w: 1 - back, track: t >= reach && !latched ? { ...track, latch: d } : track, stretch: STRETCH + 0.06 }
      p.plant.pawL = back
      // lunge: the shoulders and chest drive the reach (forelegs stay plausible)
      const lunge = Math.min(ramp(t, 0, reach, 'out'), 1 - back)
      reachLunge(p, a, s, goal, lunge * (1 - 0.35 * wf))
      p.lids(0.2 * lunge * (1 - wf)).morph('snarl', 0.7 * lunge * (1 - wf))
      if (wf > 0) {
        // "uh oh": paw hangs in empty space, eyes widen, ears go sideways; overbalance a touch
        const oh = ramp(t, reach, reach + 120, 'out') * (1 - back) * wf
        p.lids(-0.45 * oh).morph('brow_up', 0.9 * oh).morph('brow_angry', -0.6 * oh)
        p.jawOpen += 7 * oh
        p.ears(-0.2 * oh, 0.5 * oh, 8 * oh)
        p.off('chest', 0, -0.006 * oh, 0.012 * oh).rot('head', 0, 0, -5 * oh)
        p.look = 1 - 0.4 * oh
      }
    },
  },

  // ── Mango: dodge and counters ─────────────────────────────────────────
  duck: {
    dur: 1200,
    group: 'body',
    exclusive: true,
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
  rear: {
    dur: 60000,
    group: 'rear',
    exclusive: true,
    fn(p, t, _a, d) {
      // Art 05: up on the hind legs for the counters; d.until (local ms) brings him back down
      const until = (d.until as number | undefined) ?? 460
      const up = ramp(t, 0, 85, 'out') * (1 - ramp(t, until, until + 300, 'inOut'))
      p.rear = Math.max(p.rear, up)
      // landing: a small settle into the hood as the front paws come down
      const land = envelope(t - until - 230, 30, 20, 160)
      p.off('chest', 0, -0.012 * land, 0)
    },
  },
  slap: {
    dur: S.resumeMs + 60,
    group: 'armR',
    exclusive: false,
    fn(p, t, a, d) {
      // shoulder back 65 ms → paw arcs to the cheek by 110 ms → hold 45 ms → retract by 320 → resume by 650
      const s = (d.side as Side | undefined) ?? 'R'
      const rival = a.rival
      if (!rival) return
      const big = Boolean(d.big)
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
      p.off(`scapula_${s}`, 0, 0.008 * antic, -0.014 * antic * (1 - strikeU))
      p.rot('chest', 0, (s === 'R' ? -9 : 9) * antic * (1 - strikeU), 0)
      // once retracted the paw is free: newer clips (the finisher windup) own its target and plant weight
      // (clips run newest first, so a settling slap would otherwise overwrite them)
      const owns = back < 1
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
      if (owns) p.target[s] = { pos, w: 1 - back, track, stretch: STRETCH }
      p.rot(`paw_${s}`, -35 * strikeU * (1 - back))
      // weight transfer into the slap: the lunge closes exactly the missing reach
      const into = Math.max(strikeU * (1 - back), 0) * settle
      reachLunge(p, a, s, goal, into, big ? 0.02 : 0)
      p.rot('spine', 0, (s === 'R' ? 6 : -6) * into, 0)
      p.morph('snarl', 0.85 * into).lids(0.15 * into).ears(0.55 * into, 0.2 * into)
      // pop up out of the duck on the first slap
      if (d.n === 1) p.off('chest', 0, 0.03 * antic * settle, 0)
    },
  },
  hitReact: {
    dur: 760,
    group: 'react',
    exclusive: true,
    fn(p, t, _a, d) {
      // cheek that was hit; head turns AWAY first, shoulders follow
      const side = (d.side as Side | undefined) ?? 'L'
      const big = d.big ? 1.6 : 1
      const away = side === 'L' ? -1 : 1 // hit on the left cheek → turn right (ry −)
      const head = curve(t, [[0, 0], [45, 1, 'snap'], [200, 0.75, 'out'], [650, 0, 'inOut']])
      const neck = curve(t, [[0, 0], [20, 0], [95, 1, 'out'], [650, 0, 'inOut']])
      const chest = curve(t, [[0, 0], [60, 0], [170, 1, 'out'], [650, 0, 'inOut']])
      p.rot('head', -8 * head * big, 24 * away * head * big, -12 * away * head * big)
      p.rot('neck', -3 * neck, 10 * away * neck * big, -4 * away * neck)
      p.rot('chest', 0, 6 * away * chest * big, -3 * away * chest).off('chest', 0, 0, -0.018 * chest * big)
      // squash on contact
      const sq = envelope(t, 10, 30, 80)
      p.scl('head', 1 - 0.05 * sq * big)
      // face: squeeze shut, grimace, then the two blinks
      const squeeze = curve(t, [[0, 0], [25, 1, 'snap'], [150, 1], [260, 0.3, 'out'], [650, 0.1]])
      p.lids(squeeze).jawOpen += 12 * squeeze * big
      p.morph('snarl', 0.45 * squeeze).morph(side === 'L' ? 'cheek_puff_R' : 'cheek_puff_L', 0.7 * squeeze)
      p.morph('brow_angry', -0.5 * squeeze).morph('brow_up', 0.4 * squeeze)
      for (const b of acting.blinksMs) p.lids(envelope(t - b, 30, 20, 40, 'snap', 'out'))
      p.ears(0.8 * neck, 0.7 * neck)
    },
  },
  struck: {
    dur: 820,
    group: 'react',
    exclusive: true,
    fn(p, t) {
      // Mango takes Cash's paw on his right (near) cheek: head snaps to his left, body recoils
      const head = curve(t, [[0, 0], [40, 1, 'snap'], [220, 0.7, 'out'], [700, 0, 'inOut']])
      const body = curve(t, [[0, 0], [50, 0], [180, 1, 'out'], [700, 0, 'inOut']])
      p.rot('head', -10 * head, 26 * head, -12 * head).rot('neck', -4 * body, 10 * body, -4 * body)
      p.off('chest', 0, 0.01 * body, -0.035 * body).off('pelvis', 0, 0, -0.012 * body)
      const sq = envelope(t, 10, 30, 90)
      p.scl('head', 1 - 0.06 * sq)
      const squeeze = curve(t, [[0, 0], [25, 1, 'snap'], [180, 1], [320, 0.2, 'out']])
      p.lids(squeeze).morph('snarl', 0.6 * squeeze)
      p.jawOpen += 16 * squeeze
      // angry glare afterwards
      const glare = ramp(t, 300, 520, 'out')
      p.lids(0.15 * glare).morph('brow_angry', 0.5 * glare)
      p.lidTilt += 10 * glare
      p.ears(1 * body, 0.6 * body)
    },
  },

  // ── Mango: growl and finisher ─────────────────────────────────────────
  growl: {
    dur: 60000,
    group: 'face',
    exclusive: true,
    fn(p, t, _a, d) {
      const rel = d.release as number | undefined
      const on = ramp(t, 0, 140, 'out') * (rel === undefined ? 1 : 1 - ramp(t, rel, rel + 130, 'inOut'))
      if (rel !== undefined && t > rel + 140) return
      const charged = Boolean(d.charged)
      const tremble = Math.sin(t * 0.107) * (0.8 + 0.6 * (charged ? 1 : 0))
      p.off('chest', 0, -0.026 * on, 0.012 * on).rot('chest', 6 * on)
      p.rot('neck', 14 * on).rot('head', -16 * on, tremble * on, tremble * 0.5 * on)
      p.jawOpen += (30 + 1.5 * Math.sin(t * 0.09)) * on
      p.morph('snarl', 1 * on).morph('nose_wrinkle', 0.9 * on).morph('brow_angry', 0.45 * on)
      p.ears(0.85 * on, 0.25 * on).lids(-0.2 * on)
      p.lidTilt += 6 * on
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
    fn(p, t, a) {
      const s: Side = 'R'
      const k = ramp(t, 0, 170, 'out')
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
      p.target[s] = { pos: cock, w: k }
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
    fn(p, t, a, d) {
      const s: Side = 'R'
      const rival = a.rival
      if (!rival) return
      const reach = 85
      // from wherever the windup left the paw (latched on the first frame), so the release never pops
      const cocked = (d.p0 as THREE.Vector3 | undefined) ?? (d.p0 = a.rig.worldPos(`socket_paw_${s}`, v()))
      const cheek = rival.cheek(facingCheek(s), v())
      const through = localPoint(a, `paw_${s}`, 0.0, 0.0, 0.16)
      through.y = Math.min(through.y, cheek.y - 0.12)
      const ctrl = cocked.clone().lerp(cheek, 0.5).add(new THREE.Vector3(0, 0.08, 0))
      let pos: THREE.Vector3
      if (t < reach) pos = bez(cocked, ctrl, cheek, ease('in', t / reach))
      else pos = cheek.clone().lerp(through, ramp(t, reach + 60, reach + 260, 'out'))
      const back = ramp(t, 520, 900, 'inOut')
      p.target[s] = { pos, w: 1 - back, stretch: STRETCH + 0.1 }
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
    fn(p, t, a, d) {
      // ballistic arc from the hood into the box pile, tumbling, limbs spread (art 06)
      const dur = (d.dur as number | undefined) ?? 720
      const u = Math.min(1, t / dur)
      const from = d.from as THREE.Vector3
      const to = d.to as THREE.Vector3
      const peak = (d.peak as number | undefined) ?? 0.55
      const world = from.clone().lerp(to, u)
      world.y += 4 * peak * u * (1 - u)
      const local = a.holder.worldToLocal(world.clone())
      p.root.x += local.x
      p.root.y += local.y
      p.root.z += local.z
      p.root.roll += -560 * ease('out', u)
      p.root.pitch += 40 * Math.sin(u * Math.PI)
      Object.assign(p.plant, { pawL: 0, pawR: 0, footL: 0, footR: 0 })
      for (const s of ['L', 'R'] as const) {
        const o = s === 'L' ? 1 : -1
        p.rot(`upperarm_${s}`, -110, 0, 26 * o).rot(`forearm_${s}`, -20).rot(`paw_${s}`, -30)
        p.rot(`thigh_${s}`, -60, 0, 20 * o).rot(`shin_${s}`, -20)
      }
      p.rot('spine', -18).rot('head', -14, 0, 0)
      p.lids(-0.5).morph('brow_up', 1).morph('brow_angry', -1).ears(1, 0.6)
      p.jawOpen += 26
      for (let i = 1; i <= 6; i++) p.rot(`tail_${i}`, 12, 0, 0)
      p.look = 0.3
    },
  },
  inBoxes: {
    dur: 60000,
    group: 'body',
    exclusive: true,
    fn(p, t, a, d) {
      // upside down in the boxes, legs sticking out and twitching (dazed)
      const at = d.at as THREE.Vector3
      const local = a.holder.worldToLocal(at.clone())
      p.root.x += local.x
      p.root.y += local.y
      p.root.z += local.z
      p.root.roll += 168
      p.root.pitch += 14
      Object.assign(p.plant, { pawL: 0, pawR: 0, footL: 0, footR: 0 })
      const tw = (k: number) => 14 * Math.max(0, noise1(t / 180 + k, 7)) * (t > 300 ? 1 : 0)
      for (const s of ['L', 'R'] as const) {
        const o = s === 'L' ? 1 : -1
        p.rot(`upperarm_${s}`, -150 + tw(o), 0, 20 * o).rot(`forearm_${s}`, 30)
        p.rot(`thigh_${s}`, -120 + tw(o + 3), 0, 18 * o).rot(`shin_${s}`, 40)
      }
      p.rot('head', 20, 0, 18 * Math.sin(t / 700))
      p.lids(0.55).jawOpen += 14
      p.morph('brow_up', 0.6)
      p.look = 0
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
      sit(p, SIT_DEG * k, 0)
      // slide forward over the front paws so the forelegs stand straight under the shoulders
      p.root.z += 0.05 * k
      p.off('pelvis', 0, -0.006 * settle, 0)
      // the quarter turn to the lens is a twist up the spine, so the planted front paws stay under the shoulders
      p.rot('spine', -6 * k, -8 * k, 0).rot('chest', -12 * k, -10 * k, 0)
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
      p.lids((0.3 + 0.7 * blink) * k).morph('smug', 0.65 * k).morph('brow_angry', -0.2 * k).morph('brow_up', 0.15 * f)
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
      p.lids(0.5 * k).morph('smug', 0.9 * k).morph('brow_up', 0.25 * k)
      p.rot('head', -6 * k, 0, -10 * k)
    },
  },
  knockedOff: {
    dur: 60000,
    group: 'body',
    exclusive: true,
    fn(p, t) {
      // Mango slides off the hood backwards with claws scrabbling
      const slide = ramp(t, 60, 620, 'in')
      const drop = ramp(t, 520, 900, 'in')
      p.root.z += -0.32 * slide
      p.root.y += -0.65 * drop
      p.root.roll += 22 * slide
      p.root.pitch += -40 * drop
      Object.assign(p.plant, { pawL: 0, pawR: 0, footL: 0, footR: 0 })
      const scrab = Math.sin(t * 0.06)
      for (const s of ['L', 'R'] as const) {
        const ph = s === 'L' ? 1 : -1
        p.rot(`upperarm_${s}`, -70 + 25 * scrab * ph).rot(`forearm_${s}`, 30)
      }
      p.lids(-0.5).morph('brow_up', 1).jawOpen += 22
      p.ears(1, 0.8)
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
    fn(p, t, _a, d) {
      // Cash watches the finisher wind up: shrinks back, ears pinned, eyes going wide, one nervous gulp.
      // Steered like the growl: the director sets d.release (local ms) when Mango lets go.
      const rel = d.release as number | undefined
      if (rel !== undefined && t > rel + 100) return
      const on = ramp(t, 0, 160, 'out') * (rel === undefined ? 1 : 1 - ramp(t, rel, rel + 90, 'out'))
      const grow = ramp(t, 0, rules.max, 'in') * on
      const quiver = Math.sin(t * 0.21) * (0.4 + 1.0 * grow) * on
      p.off('chest', 0, -0.016 * on - 0.01 * grow, -0.018 * on - 0.012 * grow)
      p.rot('neck', 8 * on + 4 * grow).rot('head', 6 * on, -4 * on, quiver)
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
    fn(p, t) {
      // Mango: head rolls 24° over 320 ms, neck leads; jaw opens 8° in three uneven beats with side shifts
      const neckK = curve(t, [[0, 0], [200, 1, 'out'], [700, 1], [1150, 0, 'inOut']])
      const headK = curve(t, [[0, 0], [80, 0], [320, 1, 'out'], [700, 1], [1150, 0, 'inOut']])
      p.rot('neck', 0, 0, 9 * neckK).rot('head', -3 * headK, 4 * headK, acting.headRollDeg * headK)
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
    fn(p, t) {
      // Cash answers with a slower contrary tilt
      const k = curve(t, [[0, 0], [520, 1, 'out'], [1000, 1], [1500, 0, 'inOut']])
      p.rot('neck', 0, 0, -6 * k).rot('head', 2 * k, -3 * k, -18 * k).lids(0.15 * k)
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
    dur: 1000,
    group: 'face',
    exclusive: true,
    fn(p, t) {
      const k = envelope(t, 120, 320, 520)
      p.off('chest', 0, 0.01 * k, -0.02 * k).rot('head', -8 * k).lids(-0.4 * k).ears(0.4 * k, 0.4 * k)
      p.jawOpen += 10 * k
      p.morph('mouth_wu', k).morph('brow_up', 0.8 * k)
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
