// Seeded deterministic RNG (mulberry32). No Math.random and no globals: the same seed always
// yields the same stream, so a round is a pure function of its seed and its inputs.

/** Normalizes any number to an unsigned 32-bit seed (NaN and infinities become 0). */
export function toSeed(n: number): number {
  return Number.isFinite(n) ? Math.trunc(n) >>> 0 : 0
}

/** 32-bit avalanche mix (murmur3 fmix32), used to derive independent fork seeds. */
function mix32(x: number): number {
  let h = x >>> 0
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return (h ^ (h >>> 16)) >>> 0
}

export class Rng {
  private s: number

  constructor(seed: number) {
    this.s = toSeed(seed)
  }

  /** Internal 32-bit state. `new Rng(r.state)` continues exactly where `r` is. */
  get state(): number {
    return this.s
  }

  /** Uniform float in [0, 1). */
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0
    let t = this.s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  /** Uniform float in [a, b). */
  range(a: number, b: number): number {
    return a + (b - a) * this.next()
  }

  /** Uniform integer in [a, b], both ends inclusive (order of a and b does not matter). */
  int(a: number, b: number): number {
    const lo = Math.ceil(Math.min(a, b))
    const hi = Math.floor(Math.max(a, b))
    if (hi <= lo) return lo
    return lo + Math.floor(this.next() * (hi - lo + 1))
  }

  /** True with probability p (p <= 0 never, p >= 1 always). Always consumes one draw. */
  chance(p: number): boolean {
    return this.next() < p
  }

  /**
   * An independent stream derived from this stream's current state and `salt`.
   * Does not advance this stream, so forking never perturbs the parent's sequence.
   */
  fork(salt: number): Rng {
    return new Rng(mix32(this.s ^ mix32(toSeed(salt) ^ 0x9e3779b9)))
  }
}
