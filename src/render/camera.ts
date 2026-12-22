// Camera director: named shots from layout.json, timed blends, hit kicks (< 1 % of frame height),
// a tell push-in, a live aim that follows a subject (the KO flight) and a very light handheld drift.
// Driven by presentation time so replays repeat exactly. Reduced motion: no kicks, no drift, no follow,
// cuts instead of long moves.
import * as THREE from 'three'
import { shot, type Shot, type ShotName } from './stage.ts'
import { Spring } from './cat/springs.ts'
import { ease, noise1, type Ease } from './cat/curves.ts'
import { feel } from '../tuning.ts'
import { applyFollow, type ActiveFollow, type Follow } from './follow.ts'

export type { Follow } from './follow.ts'

/** Design aspect of the combat framing (portrait 9:19.5). Narrower screens widen the FOV to keep both faces. */
const DESIGN_ASPECT = 9 / 19.5
/** FOV narrowing at full push (setPush(1)). */
const PUSH_DEPTH = 0.06

interface Blend {
  from: Shot
  to: Shot
  start: number
  ms: number
  ease: Ease
  /** Separate curve for the look-at (e.g. swing the aim onto the cats early in a long crane move). */
  aimEase?: Ease
}

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera
  reducedMotion = false
  private cur: Shot
  private blend: Blend | null = null
  /** Hard cuts scheduled at a future presentation time, earliest first (each may start a follow). */
  private pending: { t: number; shot: Shot; follow: Follow | null }[] = []
  private follow: ActiveFollow | null = null
  private readonly kx = new Spring(7.5, 0.42)
  private readonly ky = new Spring(7.5, 0.42)
  private readonly push = new Spring(3.2, 0.9)
  private pushTarget = 0
  private lastT = 0
  /** Extra world offset added to the camera (e.g. car alarm shake). */
  readonly shake = new THREE.Vector3()

  constructor(camera: THREE.PerspectiveCamera, start: ShotName = 'combat') {
    this.camera = camera
    this.cur = shot(start)
  }

  get shotNow(): Shot {
    return this.cur
  }

  /** Hard cut now. Cancels any blend, follow and scheduled cut. */
  cut(name: ShotName | Shot, t: number): void {
    this.cur = typeof name === 'string' ? shot(name) : name
    this.blend = null
    this.follow = null
    this.pending.length = 0
    this.lastT = t
  }

  /**
   * Hard cut when presentation time reaches `t` (cut on the action without a sim-time timer). The cut can start a
   * live follow at the same instant (ignored in reduced motion).
   */
  cutAt(name: ShotName | Shot, t: number, follow: Follow | null = null): void {
    this.pending.push({ t, shot: typeof name === 'string' ? shot(name) : name, follow })
    this.pending.sort((a, b) => a.t - b.t)
  }

  /**
   * Move from the current framing to `name` over `ms`. Ends any follow (its aim is baked into the start). `aimEase`
   * gives the look-at its own curve (default: the same as the position).
   */
  move(name: ShotName | Shot, t: number, ms: number, e: Ease = 'inOut', aimEase?: Ease): void {
    const to = typeof name === 'string' ? shot(name) : name
    this.pending.length = 0
    if (this.reducedMotion || ms <= 0) {
      this.cut(to, t)
      return
    }
    const from = cloneShot(this.sample(t))
    if (this.follow) {
      // continue from where the follow had the lens, not from the shot it was leaning off
      this.applyFollow(from, t)
      this.follow = null
    }
    this.blend = { from, to, start: t, ms, ease: e, aimEase }
  }

  /** Lean `s` (a sampled shot, modified in place) toward the active follow's point at show time `t`. */
  private applyFollow(s: Shot, t: number): void {
    if (this.follow) applyFollow(s, this.follow, t)
  }

  /** Impact kick. `strength` 1 = feel.cameraKick of frame height. Direction in screen space (x right, y up). */
  kick(dirX: number, dirY: number, strength = 1): void {
    if (this.reducedMotion) return
    const k = Math.min(1, strength) * feel.cameraKick * 60 // spring velocity scale → peak ≈ feel.cameraKick
    this.kx.kick(dirX * k)
    this.ky.kick(dirY * k)
    // stacked kicks never exceed ~0.75 % of frame height
    const cap = feel.cameraKick * 60
    const sp = Math.hypot(this.kx.v, this.ky.v)
    if (sp > cap) {
      this.kx.v *= cap / sp
      this.ky.v *= cap / sp
    }
  }

  /** Push-in amount 0..1 (narrows the FOV by up to PUSH_DEPTH on top of the current shot). */
  setPush(k: number): void {
    this.pushTarget = this.reducedMotion ? 0 : k
  }

  private sample(t: number): Shot {
    const b = this.blend
    if (!b) return this.cur
    const x = (t - b.start) / b.ms
    const u = ease(b.ease, x)
    const ua = b.aimEase ? ease(b.aimEase, x) : u
    const s: Shot = {
      pos: b.from.pos.clone().lerp(b.to.pos, u),
      target: b.from.target.clone().lerp(b.to.target, ua),
      fovDeg: b.from.fovDeg + (b.to.fovDeg - b.from.fovDeg) * u,
    }
    if (u >= 1) {
      this.cur = b.to
      this.blend = null
    }
    return s
  }

  update(t: number, aspect: number): void {
    const dt = Math.max(0, Math.min(100, t - this.lastT))
    this.lastT = t
    for (let next = this.pending[0]; next && next.t <= t; next = this.pending[0]) {
      this.pending.shift()
      this.cur = next.shot
      this.blend = null
      this.follow = next.follow && !this.reducedMotion ? { ...next.follow, start: next.t, origin: null } : null
    }
    const s0 = this.sample(t)
    if (!this.blend) this.cur = s0
    const s = cloneShot(s0)
    this.applyFollow(s, t)
    const cam = this.camera
    cam.position.copy(s.pos).add(this.shake)
    const target = s.target.clone()
    // handheld drift (tiny, slow)
    if (!this.reducedMotion) {
      cam.position.x += 0.0035 * noise1(t / 1900, 11)
      cam.position.y += 0.0025 * noise1(t / 2300, 12)
      target.x += 0.002 * noise1(t / 2700, 13)
    }
    this.kx.step(0, dt)
    this.ky.step(0, dt)
    this.push.step(this.pushTarget, dt)
    // fit: keep the design horizontal coverage on narrower screens
    let fov = s.fovDeg * (1 - PUSH_DEPTH * this.push.x)
    if (aspect < DESIGN_ASPECT) {
      const h = Math.tan((fov * Math.PI) / 360) * DESIGN_ASPECT
      fov = ((2 * Math.atan(h / aspect)) * 180) / Math.PI
    }
    cam.fov = fov
    cam.aspect = aspect
    cam.lookAt(target)
    // kick: offset in screen space proportional to the frame height at the target distance
    const dist = cam.position.distanceTo(target)
    const frameH = 2 * dist * Math.tan((fov * Math.PI) / 360)
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion)
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion)
    const off = right.multiplyScalar(this.kx.x * frameH).add(up.multiplyScalar(this.ky.x * frameH))
    cam.position.add(off)
    cam.updateProjectionMatrix()
  }

  /** Current kick as a fraction of frame height (for tests and the performance HUD). */
  kickFraction(): number {
    return Math.hypot(this.kx.x, this.ky.x)
  }
}

function cloneShot(s: Shot): Shot {
  return { pos: s.pos.clone(), target: s.target.clone(), fovDeg: s.fovDeg }
}
