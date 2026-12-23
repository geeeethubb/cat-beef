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

/**
 * A framing computed from its subjects' bounds (layout.json cameras.<name>.fit, V3 after concept 02): the shot keeps
 * its authored view direction and FOV and the camera slides along and across it until the subjects' box sits inside
 * the safe rectangle of the frame (fractions of the frame height from the top, of the width from each side): below
 * the top bar with daylight over the ears, above the callout and the pads, inside both edges.
 */
export interface FitSpec {
  /** Top of the safe rectangle (fraction of the frame height from the top). */
  top: number
  /** Bottom of the safe rectangle (fraction of the frame height from the top). */
  bottom: number
  /** Side margin (fraction of the frame width, each side). */
  side: number
}

/** Vertical FOV (degrees) the rig renders a shot of `fovDeg` at for `aspect` (the narrow-screen widening of update()). */
export function effectiveFov(fovDeg: number, aspect: number): number {
  if (aspect >= DESIGN_ASPECT) return fovDeg
  const h = Math.tan((fovDeg * Math.PI) / 360) * DESIGN_ASPECT
  return ((2 * Math.atan(h / aspect)) * 180) / Math.PI
}

const _fd = new THREE.Vector3()
const _fr = new THREE.Vector3()
const _fu = new THREE.Vector3()
const _fp = new THREE.Vector3()
const _fx = new THREE.Vector3()

/**
 * `base` refitted so the subject points (world) fill the safe rectangle of `fit` at `aspect`: the smallest distance
 * along the authored view direction at which they fit, then centred in the rectangle (a lateral and vertical slide of
 * the camera, never a turn, so the lens reads the same). Closed under the rig's narrow-screen FOV widening.
 */
export function fitShot(base: Shot, pts: readonly THREE.Vector3[], aspect: number, fit: FitSpec): Shot {
  if (pts.length === 0) return base
  const box = new THREE.Box3().setFromPoints(pts as THREE.Vector3[])
  const dir = _fd.subVectors(base.target, base.pos).normalize()
  const right = _fr.crossVectors(dir, _fu.set(0, 1, 0)).normalize()
  const up = _fu.crossVectors(right, dir).normalize()
  const ty = Math.tan((effectiveFov(base.fovDeg, aspect) * Math.PI) / 360)
  const tx = ty * aspect
  const centre = box.getCenter(new THREE.Vector3())
  // safe rectangle in NDC (y up)
  const uMax = 1 - 2 * fit.side
  const vTop = 1 - 2 * fit.top
  const vBot = 1 - 2 * fit.bottom
  const vMid = (vTop + vBot) / 2
  // the camera for distance D and slide (a, b): centre - D·dir + a·right + b·up
  const extent = (D: number, a: number, b: number) => {
    _fp.copy(centre).addScaledVector(dir, -D).addScaledVector(right, a).addScaledVector(up, b)
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity
    for (const c of pts) {
      _fx.subVectors(c, _fp)
      const z = Math.max(1e-3, _fx.dot(dir))
      const u = _fx.dot(right) / (z * tx)
      const v = _fx.dot(up) / (z * ty)
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v)
    }
    return { u0, u1, v0, v1 }
  }
  // centre the projected box in the rectangle at distance D (a few fixed-point steps: the slide barely changes the spans)
  const centred = (D: number) => {
    let a = 0, b = 0
    for (let k = 0; k < 5; k++) {
      const e = extent(D, a, b)
      a += ((e.u0 + e.u1) / 2) * D * tx
      b += ((e.v0 + e.v1) / 2 - vMid) * D * ty
    }
    return { a, b, e: extent(D, a, b) }
  }
  const fits = (D: number) => {
    const { e } = centred(D)
    return e.u1 - e.u0 <= 2 * uMax && e.v1 - e.v0 <= vTop - vBot
  }
  let lo = 0.3, hi = 12
  for (let k = 0; k < 40; k++) {
    const m = (lo + hi) / 2
    if (fits(m)) hi = m
    else lo = m
  }
  const { a, b } = centred(hi)
  const pos = centre.clone().addScaledVector(dir, -hi).addScaledVector(right, a).addScaledVector(up, b)
  return { pos, target: pos.clone().addScaledVector(dir, base.pos.distanceTo(base.target)), fovDeg: base.fovDeg }
}

/**
 * World points of the skinned bodies under `obj` in their bind (rest) pose (every `every`th vertex): the subject a
 * fitted framing frames. A vertex counts when `keep` accepts the bone that leads its skin weights; by default the
 * tails are left out (they may run out at the frame's edge, as Cash's does in concept 02), so the fit follows the
 * body itself whatever the mesh's proportions.
 */
export function restPoints(obj: THREE.Object3D, out: THREE.Vector3[] = [], keep: (bone: string) => boolean = (b) => !b.startsWith('tail'), every = 5): THREE.Vector3[] {
  obj.updateWorldMatrix(true, true)
  obj.traverse((o) => {
    const m = o as THREE.SkinnedMesh
    if (!m.isSkinnedMesh || !m.visible || !m.geometry) return
    for (let p = m.parent; p; p = p.parent) if (!p.visible) return
    const pos = m.geometry.attributes.position
    const si = m.geometry.attributes.skinIndex
    const sw = m.geometry.attributes.skinWeight
    const bones = m.skeleton?.bones ?? []
    if (!pos) return
    const skipBone = bones.map((b) => !keep(b.name))
    for (let i = 0; i < pos.count; i += every) {
      if (si && sw) {
        let best = 0, bw = -1
        for (let k = 0; k < 4; k++) {
          const w = sw.getComponent(i, k)
          if (w > bw) { bw = w; best = si.getComponent(i, k) }
        }
        if (skipBone[best]) continue
      }
      out.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld))
    }
  })
  return out
}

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
  /** Shots framed from their subjects' bounds (setFit), and the aspect they are fitted for. */
  private readonly fits = new Map<string, { pts: THREE.Vector3[]; spec: FitSpec }>()
  private aspect = DESIGN_ASPECT
  /** The fitted shot the lens rests on (refitted when the aspect changes), or null. */
  private curFit: string | null = null

  constructor(camera: THREE.PerspectiveCamera, start: ShotName = 'combat') {
    this.camera = camera
    this.cur = shot(start)
  }

  get shotNow(): Shot {
    return this.cur
  }

  /**
   * Frame the named shot from subject points (world) from now on: its authored direction and FOV, the distance and
   * slide that fit the points inside `spec`'s safe rectangle at the current aspect (fitShot). Null removes the fit.
   */
  setFit(name: ShotName, pts: readonly THREE.Vector3[] | null, spec?: FitSpec): void {
    if (!pts || !spec || pts.length === 0) this.fits.delete(name)
    else this.fits.set(name, { pts: pts.map((p) => p.clone()), spec })
    if (this.curFit === name && !this.blend) this.cur = this.resolve(name)
  }

  /** The shot by name (fitted when it has a fit) or the shot itself. */
  resolve(name: ShotName | Shot): Shot {
    if (typeof name !== 'string') return name
    const f = this.fits.get(name)
    return f ? fitShot(shot(name), f.pts, this.aspect, f.spec) : shot(name)
  }

  /** Hard cut now. Cancels any blend, follow and scheduled cut. */
  cut(name: ShotName | Shot, t: number): void {
    this.curFit = typeof name === 'string' && this.fits.has(name) ? name : null
    this.cur = this.resolve(name)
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
    this.pending.push({ t, shot: this.resolve(name), follow })
    this.pending.sort((a, b) => a.t - b.t)
  }

  /**
   * Move from the current framing to `name` over `ms`. Ends any follow (its aim is baked into the start). `aimEase`
   * gives the look-at its own curve (default: the same as the position).
   */
  move(name: ShotName | Shot, t: number, ms: number, e: Ease = 'inOut', aimEase?: Ease): void {
    const to = this.resolve(name)
    this.pending.length = 0
    if (this.reducedMotion || ms <= 0) {
      this.cut(name, t)
      return
    }
    this.curFit = typeof name === 'string' && this.fits.has(name) ? name : null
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
    if (Math.abs(aspect - this.aspect) > 1e-4) {
      // a resize or rotation: a fitted lens at rest refits to the new frame (its blend target keeps its own)
      this.aspect = aspect
      if (this.curFit && !this.blend) this.cur = this.resolve(this.curFit as ShotName)
    }
    for (let next = this.pending[0]; next && next.t <= t; next = this.pending[0]) {
      this.pending.shift()
      this.curFit = null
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
    const fov = effectiveFov(s.fovDeg * (1 - PUSH_DEPTH * this.push.x), aspect)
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
