// Recent positions of one bone (a striking paw) by show time, for trails. A fixed ring buffer filled once per
// director update; read back at any time by Catmull-Rom interpolation, so a trail is drawn from the same path at the
// same times whatever the update rate was (30, 60, 120 Hz live, 60 Hz capture seeks, 240 Hz quarter-speed captures).

export interface XYZ {
  x: number
  y: number
  z: number
}

export class PathHistory {
  readonly capacity: number
  private readonly ts: Float64Array
  private readonly ps: Float32Array
  /** Index of the next write. */
  private head = 0
  private n = 0

  constructor(capacity: number) {
    this.capacity = Math.max(4, capacity | 0)
    this.ts = new Float64Array(this.capacity)
    this.ps = new Float32Array(this.capacity * 3)
  }

  get size(): number {
    return this.n
  }

  /** Show time of the oldest and newest samples (NaN when empty). */
  get first(): number {
    return this.n ? this.ts[this.slot(0)]! : Number.NaN
  }
  get last(): number {
    return this.n ? this.ts[this.slot(this.n - 1)]! : Number.NaN
  }

  clear(): void {
    this.head = 0
    this.n = 0
  }

  /** Record a sample; a time at or before the newest sample is ignored (a repeated or paused frame). */
  push(t: number, x: number, y: number, z: number): void {
    if (this.n && t <= this.last) return
    const i = this.head
    this.ts[i] = t
    this.ps[i * 3] = x
    this.ps[i * 3 + 1] = y
    this.ps[i * 3 + 2] = z
    this.head = (this.head + 1) % this.capacity
    if (this.n < this.capacity) this.n++
  }

  /** Ring slot of the k-th oldest sample. */
  private slot(k: number): number {
    return (this.head - this.n + k + this.capacity * 2) % this.capacity
  }

  /** Oldest-first index of the segment [k, k+1] holding t (clamped to the recorded range). */
  private segment(t: number): number {
    let lo = 0
    let hi = this.n - 1
    if (t <= this.ts[this.slot(0)]!) return 0
    if (t >= this.ts[this.slot(hi)]!) return Math.max(0, hi - 1)
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (this.ts[this.slot(mid)]! <= t) lo = mid
      else hi = mid
    }
    return lo
  }

  private px(k: number, c: number): number {
    const kk = k < 0 ? 0 : k >= this.n ? this.n - 1 : k
    return this.ps[this.slot(kk) * 3 + c]!
  }

  /**
   * Position at show time t, Catmull-Rom through the recorded samples (clamped to the recorded range), written to
   * `out`. Returns false when there is nothing recorded.
   */
  sample(t: number, out: XYZ): boolean {
    if (this.n === 0) return false
    if (this.n === 1) {
      out.x = this.px(0, 0)
      out.y = this.px(0, 1)
      out.z = this.px(0, 2)
      return true
    }
    const k = this.segment(t)
    const t0 = this.ts[this.slot(k)]!
    const t1 = this.ts[this.slot(k + 1)]!
    const u = t1 > t0 ? Math.min(1, Math.max(0, (t - t0) / (t1 - t0))) : 0
    const u2 = u * u
    const u3 = u2 * u
    // uniform Catmull-Rom basis
    const b0 = -0.5 * u3 + u2 - 0.5 * u
    const b1 = 1.5 * u3 - 2.5 * u2 + 1
    const b2 = -1.5 * u3 + 2 * u2 + 0.5 * u
    const b3 = 0.5 * u3 - 0.5 * u2
    out.x = b0 * this.px(k - 1, 0) + b1 * this.px(k, 0) + b2 * this.px(k + 1, 0) + b3 * this.px(k + 2, 0)
    out.y = b0 * this.px(k - 1, 1) + b1 * this.px(k, 1) + b2 * this.px(k + 1, 1) + b3 * this.px(k + 2, 1)
    out.z = b0 * this.px(k - 1, 2) + b1 * this.px(k, 2) + b2 * this.px(k + 1, 2) + b3 * this.px(k + 2, 2)
    return true
  }

  /** Speed (m/s, show time) of the recorded segment holding t: chord length over its duration. */
  speedAt(t: number): number {
    if (this.n < 2) return 0
    const k = this.segment(t)
    const a = this.slot(k)
    const b = this.slot(k + 1)
    const dt = this.ts[b]! - this.ts[a]!
    if (dt <= 0) return 0
    const dx = this.ps[b * 3]! - this.ps[a * 3]!
    const dy = this.ps[b * 3 + 1]! - this.ps[a * 3 + 1]!
    const dz = this.ps[b * 3 + 2]! - this.ps[a * 3 + 2]!
    return (Math.sqrt(dx * dx + dy * dy + dz * dz) / dt) * 1000
  }
}
