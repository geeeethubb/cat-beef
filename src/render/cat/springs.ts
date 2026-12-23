// Secondary motion: damped springs (time-based, substepped so 30/60/120 Hz look alike) and a
// verlet ring for Mango's closed-loop gold chain.
import * as THREE from 'three'

/** Damped spring toward a moving target. freq in Hz, zeta = damping ratio (1 = critical). */
export class Spring {
  x: number
  v = 0
  freq: number
  zeta: number
  constructor(freq: number, zeta: number, x0 = 0) {
    this.freq = freq
    this.zeta = zeta
    this.x = x0
  }
  step(target: number, dtMs: number): number {
    const w = 2 * Math.PI * this.freq
    let left = Math.min(dtMs, 100) / 1000
    while (left > 0) {
      const h = Math.min(left, 1 / 240)
      const a = w * w * (target - this.x) - 2 * this.zeta * w * this.v
      this.v += a * h
      this.x += this.v * h
      left -= h
    }
    return this.x
  }
  kick(dv: number): void {
    this.v += dv
  }
  reset(x: number): void {
    this.x = x
    this.v = 0
  }
}

/** Two-axis angular spring (degrees) for ears, whiskers and tail joints. */
export class Spring2 {
  readonly a: Spring
  readonly b: Spring
  constructor(freq: number, zeta: number) {
    this.a = new Spring(freq, zeta)
    this.b = new Spring(freq, zeta)
  }
  step(ta: number, tb: number, dtMs: number): void {
    this.a.step(ta, dtMs)
    this.b.step(tb, dtMs)
  }
  /** At rest (0, 0), not moving. */
  reset(): void {
    this.a.reset(0)
    this.b.reset(0)
  }
}

export interface ChainOptions {
  points: number
  /** Rest loop positions in the anchor object's local space (from chain_guide or generated). */
  rest: THREE.Vector3[]
  /** Per-point pull toward its rest position (0..1 per iteration); top of the loop stiff, front loose. */
  stiffness: number[]
  gravity: number
  damping: number
  iterations: number
}

export interface ChainCollider {
  center: THREE.Object3D
  offset: THREE.Vector3
  radius: number
}

/** Closed verlet ring that hangs around a neck and swings with momentum. */
export class ChainRing {
  readonly p: THREE.Vector3[]
  readonly prev: THREE.Vector3[]
  readonly restLen: number[]
  private readonly anchorWorld: THREE.Vector3[]
  readonly anchor: THREE.Object3D
  readonly opts: ChainOptions
  readonly colliders: ChainCollider[]
  constructor(anchor: THREE.Object3D, opts: ChainOptions, collider: ChainCollider | ChainCollider[] | null) {
    this.anchor = anchor
    this.opts = opts
    this.colliders = collider ? (Array.isArray(collider) ? collider : [collider]) : []
    anchor.updateWorldMatrix(true, false)
    this.p = opts.rest.map((r) => r.clone().applyMatrix4(anchor.matrixWorld))
    this.prev = this.p.map((v) => v.clone())
    this.anchorWorld = this.p.map((v) => v.clone())
    const n = this.p.length
    this.restLen = this.p.map((v, i) => v.distanceTo(this.p[(i + 1) % n]!))
  }

  /** Snap to rest (after teleports / replay seeks). */
  reset(): void {
    this.anchor.updateWorldMatrix(true, false)
    this.opts.rest.forEach((r, i) => {
      this.p[i]!.copy(r).applyMatrix4(this.anchor.matrixWorld)
      this.prev[i]!.copy(this.p[i]!)
    })
  }

  step(dtMs: number): void {
    const dt = Math.min(dtMs, 50) / 1000
    if (dt <= 0) return
    const sub = Math.max(1, Math.ceil(dt / (1 / 120)))
    const h = dt / sub
    this.anchor.updateWorldMatrix(true, false)
    const n = this.p.length
    for (let i = 0; i < n; i++) this.anchorWorld[i]!.copy(this.opts.rest[i]!).applyMatrix4(this.anchor.matrixWorld)
    const center = new THREE.Vector3()
    for (let s = 0; s < sub; s++) {
      for (let i = 0; i < n; i++) {
        const p = this.p[i]!
        const q = this.prev[i]!
        const vx = (p.x - q.x) * this.opts.damping
        const vy = (p.y - q.y) * this.opts.damping
        const vz = (p.z - q.z) * this.opts.damping
        q.copy(p)
        p.x += vx
        p.y += vy - this.opts.gravity * h * h
        p.z += vz
      }
      for (let it = 0; it < this.opts.iterations; it++) {
        for (let i = 0; i < n; i++) {
          const k = this.opts.stiffness[i] ?? 0.1
          this.p[i]!.lerp(this.anchorWorld[i]!, k)
        }
        for (let i = 0; i < n; i++) {
          const a = this.p[i]!
          const b = this.p[(i + 1) % n]!
          const d = a.distanceTo(b) || 1e-6
          const diff = (d - this.restLen[i]!) / d
          const cx = (b.x - a.x) * 0.5 * diff
          const cy = (b.y - a.y) * 0.5 * diff
          const cz = (b.z - a.z) * 0.5 * diff
          a.x += cx
          a.y += cy
          a.z += cz
          b.x -= cx
          b.y -= cy
          b.z -= cz
        }
        for (const c of this.colliders) {
          c.center.updateWorldMatrix(true, false)
          center.copy(c.offset).applyMatrix4(c.center.matrixWorld)
          const r = c.radius
          for (const p of this.p) {
            const d = p.distanceTo(center)
            if (d < r && d > 1e-6) p.sub(center).multiplyScalar(r / d).add(center)
          }
        }
      }
    }
  }
}
