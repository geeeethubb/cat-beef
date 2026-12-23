// Procedurally computed transients: gum smacks, slaps, chain ticks, wheel clacks, box crashes.
// These need sample-exact micro-structure (single-sample crackles, ringing partials), so they are
// computed in JS from seeded generators into small AudioBuffers, cached per context. No recordings.
// The long ones (chain jingle, box crash) are generators that yield between partials, so the warm-up
// (on the title screen, then after the first tap) builds them a slice at a time instead of freezing
// the fight intro for ~0.1 s (desktop; several times that on a phone). A cue that needs one first
// builds it whole, identically.
import { hash32, memo, memoHas, mulberry32, type Rng } from '../dsp.ts'

/** A buffer built in slices: each `next()` is one partial or grain, well under a millisecond. */
type Build = Generator<void, AudioBuffer, void>

/** Run sliced work to the end in one go (a cue needs the buffer now). */
function drain<T>(g: Generator<void, T, void>): T {
  for (;;) {
    const r = g.next()
    if (r.done) return r.value
  }
}

/** One warm-up call: true once its buffer is cached, false while it has slices left. */
export type WarmTask = () => boolean

/** A warm task that advances `make()` one slice per call and caches the finished buffer under `key`. */
function sliced(ctx: BaseAudioContext, key: string, make: () => Build): WarmTask {
  let b: Build | null = null
  return () => {
    if (memoHas(ctx, key)) return true
    b ??= make()
    const r = b.next()
    if (!r.done) return false
    memo(ctx, key, () => r.value)
    return true
  }
}

interface Filt {
  type: 'bp' | 'lp' | 'hp'
  f: number
  q: number
}

/** RBJ biquad applied in place. */
function biquad(x: Float32Array, sr: number, filt: Filt): void {
  const w0 = (2 * Math.PI * Math.min(filt.f, sr * 0.45)) / sr
  const cw = Math.cos(w0)
  const alpha = Math.sin(w0) / (2 * filt.q)
  let b0: number, b1: number, b2: number
  if (filt.type === 'bp') {
    b0 = alpha
    b1 = 0
    b2 = -alpha
  } else if (filt.type === 'lp') {
    b0 = (1 - cw) / 2
    b1 = 1 - cw
    b2 = (1 - cw) / 2
  } else {
    b0 = (1 + cw) / 2
    b1 = -(1 + cw)
    b2 = (1 + cw) / 2
  }
  const a0 = 1 + alpha
  const a1 = -2 * cw
  const a2 = 1 - alpha
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  for (let i = 0; i < x.length; i++) {
    const xi = x[i]!
    const y = (b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0
    x2 = x1
    x1 = xi
    y2 = y1
    y1 = y
    x[i] = y
  }
}

function peakOf(x: Float32Array): number {
  let p = 0
  for (let i = 0; i < x.length; i++) {
    const a = Math.abs(x[i]!)
    if (a > p) p = a
  }
  return p
}

/** A mono sample buffer under construction. */
class Pcm {
  readonly sr: number
  readonly x: Float32Array<ArrayBuffer>

  constructor(sr: number, seconds: number) {
    this.sr = sr
    this.x = new Float32Array(Math.max(1, Math.ceil(sr * seconds)))
  }

  /** Exponentially decaying sinusoid; frequency glides f0 → f1 with time constant `glide`. */
  ring(t0: number, f0: number, f1: number, glide: number, tau: number, amp: number, attack = 0.0003): this {
    const { sr, x } = this
    const n0 = Math.floor(t0 * sr)
    const n = Math.min(x.length - n0, Math.ceil(tau * 7 * sr))
    // exp(-t / glide) and exp(-t / tau) as running products: the hot loop of every long buffer, about
    // 2.5x faster than two Math.exp per sample (of every cached buffer, three samples moved, by < 4e-12)
    const dGlide = Math.exp(-1 / (glide * sr))
    const dEnv = Math.exp(-1 / (tau * sr))
    const w = (2 * Math.PI) / sr
    let ph = 0
    let g = 1
    let e = 1
    for (let i = 0; i < n; i++) {
      const t = i / sr
      ph += w * (f1 + (f0 - f1) * g)
      x[n0 + i] = x[n0 + i]! + amp * (t < attack ? t / attack : 1) * e * Math.sin(ph)
      g *= dGlide
      e *= dEnv
    }
    return this
  }

  /**
   * Noise burst (linear attack, `hold` seconds at full level, exponential decay), filtered then scaled so its peak
   * is `amp`.
   */
  burst(t0: number, attack: number, tau: number, amp: number, rng: Rng, filt?: Filt, hold = 0): this {
    const { sr, x } = this
    const n0 = Math.floor(t0 * sr)
    const n = Math.min(x.length - n0, Math.ceil((attack + hold + tau * 6) * sr))
    if (n <= 0) return this
    const tmp = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const t = i / sr
      const env = t < attack ? t / attack : t < attack + hold ? 1 : Math.exp(-(t - attack - hold) / tau)
      tmp[i] = (rng() * 2 - 1) * env
    }
    if (filt) biquad(tmp, sr, filt)
    const p = peakOf(tmp)
    const k = p > 0 ? amp / p : 0
    for (let i = 0; i < n; i++) x[n0 + i] = x[n0 + i]! + tmp[i]! * k
    return this
  }

  /** Sparse signed impulses through a narrow resonance: wet crackle. */
  crackle(t0: number, span: number, count: number, f: number, amp: number, rng: Rng): this {
    const { sr, x } = this
    const tmp = new Float32Array(x.length)
    for (let k = 0; k < count; k++) {
      const t = t0 + Math.pow(rng(), 1.6) * span
      const i = Math.floor(t * sr)
      if (i < tmp.length) tmp[i] = tmp[i]! + (rng() < 0.5 ? -1 : 1) * (0.35 + 0.65 * rng()) * Math.exp(-(t - t0) / (span * 0.6))
    }
    biquad(tmp, sr, { type: 'bp', f, q: 4 })
    const p = peakOf(tmp)
    const k = p > 0 ? amp / p : 0
    for (let i = 0; i < x.length; i++) x[i] = x[i]! + tmp[i]! * k
    return this
  }

  mix(src: Float32Array, t0: number, gain: number): this {
    const n0 = Math.floor(t0 * this.sr)
    const n = Math.min(src.length, this.x.length - n0)
    for (let i = 0; i < n; i++) this.x[n0 + i] = this.x[n0 + i]! + src[i]! * gain
    return this
  }

  /** RBJ low-pass (Q 0.707) in place. */
  lowpass(f: number): this {
    biquad(this.x, this.sr, { type: 'lp', f, q: Math.SQRT1_2 })
    return this
  }

  saturate(k: number): this {
    const norm = 1 / Math.tanh(k)
    for (let i = 0; i < this.x.length; i++) this.x[i] = Math.tanh(this.x[i]! * k) * norm
    return this
  }

  normalize(peak: number): this {
    const p = peakOf(this.x)
    if (p > 0) {
      const k = peak / p
      for (let i = 0; i < this.x.length; i++) this.x[i] = this.x[i]! * k
    }
    return this
  }

  /** Short fade at the end so a truncated tail never clicks. */
  fadeOut(seconds: number): this {
    const n = Math.min(this.x.length, Math.floor(seconds * this.sr))
    for (let i = 0; i < n; i++) {
      const j = this.x.length - 1 - i
      this.x[j] = i === 0 ? 0 : this.x[j]! * (i / n)
    }
    return this
  }

  toBuffer(ctx: BaseAudioContext): AudioBuffer {
    const b = ctx.createBuffer(1, this.x.length, this.sr)
    b.copyToChannel(this.x, 0)
    return b
  }
}

const jit = (rng: Rng, amount: number): number => 1 + (rng() * 2 - 1) * amount

export type SmackKind = 'tk' | 'pop'
export const SMACK_VARIANTS = 6

/** Wet gum smack. `tk` = tongue click after "la", `pop` = fuller lip pop after "wu". */
export function smackBuffer(ctx: BaseAudioContext, kind: SmackKind, variant: number): AudioBuffer {
  const v = variant % SMACK_VARIANTS
  return memo(ctx, `smack:${kind}:${v}`, () => {
    const rng = mulberry32(hash32('smack', kind, v))
    const p = new Pcm(ctx.sampleRate, 0.075)
    const pop = kind === 'pop'
    // The click of tongue and teeth meeting the gum.
    p.burst(0, 0.0002, pop ? 0.00045 : 0.0006, pop ? 0.5 : 0.8, rng, { type: 'hp', f: 2300 + rng() * 900, q: 0.7 })
    // Resonant mouth pop: a damped tone gliding down as the cavity opens.
    if (pop) p.ring(0.0006, 1350 * jit(rng, 0.1), 700 * jit(rng, 0.1), 0.006, 0.011, 0.85)
    else p.ring(0.0004, 2150 * jit(rng, 0.1), 1500 * jit(rng, 0.08), 0.003, 0.0048, 0.5)
    // Jaw knock: the low body of the bite.
    p.ring(0, pop ? 240 * jit(rng, 0.1) : 380 * jit(rng, 0.1), pop ? 200 : 330, 0.01, pop ? 0.016 : 0.008, pop ? 0.32 : 0.18)
    // Wetness: sparse saliva crackles through a narrow resonance.
    p.crackle(0.002, pop ? 0.042 : 0.03, (pop ? 6 : 3) + Math.floor(rng() * 3), 3600 + rng() * 1600, pop ? 0.34 : 0.24, rng)
    // Lips parting off the gum.
    if (pop) p.burst(0.007 + rng() * 0.003, 0.001, 0.0025, 0.16, rng, { type: 'bp', f: 5200, q: 1.4 })
    return p.normalize(0.9).fadeOut(0.004).toBuffer(ctx)
  })
}

/** "One dry tap": very short skin transient plus a tiny thump. */
export function slapBuffer(ctx: BaseAudioContext, variant: number): AudioBuffer {
  const v = variant % 4
  return memo(ctx, `slap:${v}`, () => {
    const rng = mulberry32(hash32('slap', v))
    // long enough for the smack's tail to decay on its own instead of being cut at the buffer end
    const p = new Pcm(ctx.sampleRate, 0.12)
    p.burst(0, 0.0003, 0.0011, 0.7, rng, { type: 'bp', f: 2700 * jit(rng, 0.08), q: 0.8 })
    // The smack of pad on cheek: a short noisy body in the 1-3 kHz band a phone speaker carries
    // (the click alone peaked high but measured -28.5 dB phone band over 50 ms, under Cash's mrrp).
    p.burst(0.0002, 0.0006, 0.018, 1, rng, { type: 'bp', f: 1700 * jit(rng, 0.08), q: 0.9 })
    p.ring(0.0002, 1150 * jit(rng, 0.06), 1080, 0.01, 0.008, 0.42)
    p.ring(0.0002, 1850 * jit(rng, 0.06), 1800, 0.01, 0.005, 0.25)
    // Cheek knock.
    p.ring(0.0002, 720 * jit(rng, 0.06), 600, 0.012, 0.01, 0.35)
    p.ring(0, 200 * jit(rng, 0.05), 95, 0.015, 0.02, 0.4)
    // A little drive rounds the first millisecond off so the body, not the click, sets the level.
    return p.normalize(1).saturate(1.7).normalize(0.95).fadeOut(0.004).toBuffer(ctx)
  })
}

/** Cash's paw landing on Mango: heavier, duller, with a saturated body thump. */
/**
 * Mango's bap on Cash's cheek and his counter slaps: the tap's crack, then the paw's pads landing a few milliseconds
 * apart (a flam, 0-19 ms) and driven hard, so the hit is dense rather than one spike. The old tap peaked 14 dB over
 * its loudest 50 ms in the phone band, so the master limiter took 4-5 dB off it and it sat 2-5 dB under the la-wu's
 * loudest beat (docs/CUES.md, "The bap in the round"): the same peak now carries far more of the hit. Crack
 * (2-5 kHz), pads and skin (0.8-3 kHz), fur (5 kHz), and a cheek knock (300-170 Hz) for weight.
 */
export function pawBuffer(ctx: BaseAudioContext, variant: number): AudioBuffer {
  const v = variant % PAW.variants
  return memo(ctx, `paw:${v}`, () => {
    const rng = mulberry32(hash32('paw', v))
    const p = new Pcm(ctx.sampleRate, PAW.seconds)
    p.burst(0, 0.0003, 0.003, PAW.crack, rng, { type: 'bp', f: 3300 * jit(rng, 0.08), q: 0.9 })
    for (const [at, amp] of PAW.pads) {
      const t = 0.0002 + at * jit(rng, 0.15)
      p.burst(t, 0.0008, PAW.tau, amp, rng, { type: 'bp', f: 1500 * jit(rng, 0.08), q: 0.6 }, PAW.hold)
      p.burst(t, 0.0006, PAW.tau * 0.7, amp * PAW.skin, rng, { type: 'bp', f: 2600 * jit(rng, 0.08), q: 0.8 }, PAW.hold * 0.7)
    }
    p.burst(0.0005, 0.0005, 0.007, PAW.fur, rng, { type: 'bp', f: 5500 * jit(rng, 0.1), q: 1 }, 0.002)
    p.ring(0, 300 * jit(rng, 0.05), 170, 0.012, 0.022, PAW.knock)
    p.ring(0.0002, 720 * jit(rng, 0.06), 600, 0.012, 0.012, 0.3)
    p.normalize(1).saturate(PAW.drive)
    // The drive squares the pads off, and its harmonics ran flat to 24 kHz for the whole 50 ms: crest 4-5 dB, 420-480
    // sample steps over 0.2 full scale per hit in a round (up to 0.79, the cycle 2 "clicks"), and an AAC encode's
    // noise substitution re-rolled that hiss up to 6 dB over its peak (review pack round.mp4 +0.9 dBTP from a WAV at
    // -5). The spray rolls off from `PAW.sprayHz` (4th order); a clean 1 ms snap on top keeps the hit's edge.
    p.lowpass(PAW.sprayHz).lowpass(PAW.sprayHz)
    p.burst(0, 0.0002, 0.0012, PAW.snap, rng, { type: 'hp', f: 3500, q: 0.7 })
    return p.normalize(0.95).fadeOut(0.006).toBuffer(ctx)
  })
}

/**
 * The bap's buffer (`pawBuffer`): the pads' times (s) and peaks, each pad's hold and decay (s), the drive, and the
 * other layers' peaks against a pad's.
 */
export const PAW = {
  variants: 4,
  seconds: 0.11,
  pads: [[0, 1], [0.006, 0.9], [0.012, 0.8], [0.019, 0.65]],
  hold: 0.004,
  tau: 0.02,
  drive: 4.5,
  crack: 0.7,
  skin: 0.6,
  fur: 0.3,
  knock: 0.35,
  /** The driven body's roll-off (Hz, two RBJ low-passes): the drive's spray above the phone band goes. */
  sprayHz: 5200,
  /** A clean 1 ms snap laid on after the roll-off (peak against the driven body's): the crack's edge, un-squared. */
  snap: 0.35,
} as const

export function struckBuffer(ctx: BaseAudioContext, variant: number): AudioBuffer {
  const v = variant % 3
  return memo(ctx, `struck:${v}`, () => {
    const rng = mulberry32(hash32('struck', v))
    const sr = ctx.sampleRate
    const p = new Pcm(sr, 0.32)
    p.burst(0, 0.0004, 0.002, 0.9, rng, { type: 'bp', f: 1900 * jit(rng, 0.08), q: 0.7 })
    p.burst(0.001, 0.002, 0.012, 0.72, rng, { type: 'lp', f: 900, q: 0.7 })
    const thump = new Pcm(sr, 0.32).ring(0, 165 * jit(rng, 0.05), 58, 0.035, 0.06, 1).saturate(2.4)
    p.mix(thump.x, 0, 0.85)
    p.ring(0.0005, 330 * jit(rng, 0.05), 300, 0.02, 0.022, 0.42)
    p.ring(0.0005, 520 * jit(rng, 0.05), 500, 0.02, 0.014, 0.22)
    return p.normalize(0.95).fadeOut(0.01).toBuffer(ctx)
  })
}

/** One metallic tick of a heavy gold link (yields after each partial). */
function* tick(p: Pcm, t: number, amp: number, rng: Rng, bright: number, decay: number): Generator<void, void, void> {
  p.burst(t, 0.0001, 0.00012, 0.4 * amp, rng, { type: 'hp', f: 3000, q: 0.7 })
  const fs = [2280, 3530, 5260, 7350]
  const taus = [0.038, 0.026, 0.016, 0.009]
  const as = [0.55, 0.4, 0.28, 0.14]
  for (let k = 0; k < fs.length; k++) {
    const f = fs[k]! * bright * jit(rng, 0.04)
    p.ring(t, f, f, 1, taus[k]! * decay, as[k]! * amp, 0.0001)
    yield
  }
}

/** Mango's chain settling after a slap: two or three ticks. */
export function collarBuffer(ctx: BaseAudioContext, variant: number): AudioBuffer {
  const v = variant % 6
  return memo(ctx, `collar:${v}`, () => {
    const rng = mulberry32(hash32('collar', v))
    const p = new Pcm(ctx.sampleRate, 0.16)
    const n = rng() < 0.6 ? 3 : 2
    const amps = [1, 0.62, 0.36]
    let t = 0
    for (let k = 0; k < n; k++) {
      drain(tick(p, t, amps[k]! * (0.85 + 0.3 * rng()), rng, jit(rng, 0.05), 1))
      t += 0.02 + rng() * 0.018
    }
    return p.normalize(0.9).fadeOut(0.01).toBuffer(ctx)
  })
}

/** A burst of chain jingle (the gold chain shaking when the charge banks). */
export function jingleBuffer(ctx: BaseAudioContext, variant: number): AudioBuffer {
  const v = variant % 3
  return memo(ctx, `jingle:${v}`, () => drain(jingleBuild(ctx, v)))
}

function* jingleBuild(ctx: BaseAudioContext, v: number): Build {
  const rng = mulberry32(hash32('jingle', v))
  const p = new Pcm(ctx.sampleRate, 0.42)
  const n = 9 + Math.floor(rng() * 3)
  for (let k = 0; k < n; k++) {
    const t = Math.pow(k / n, 1.25) * 0.26 + rng() * 0.012
    yield* tick(p, t, (0.55 + 0.45 * rng()) * (1 - 0.5 * (k / n)), rng, 1.12 * jit(rng, 0.1), 0.8)
  }
  return p.normalize(0.9).fadeOut(0.02).toBuffer(ctx)
}

/** Rail-joint clack of one wheel set on the elevated track. */
export function clackBuffer(ctx: BaseAudioContext, variant: number): AudioBuffer {
  const v = variant % 4
  return memo(ctx, `clack:${v}`, () => {
    const rng = mulberry32(hash32('clack', v))
    const p = new Pcm(ctx.sampleRate, 0.16)
    const fs = [180, 410, 760, 1290, 2100]
    const taus = [0.045, 0.03, 0.02, 0.012, 0.007]
    const as = [0.6, 0.5, 0.35, 0.22, 0.12]
    for (let k = 0; k < fs.length; k++) {
      const f = fs[k]! * jit(rng, 0.05)
      p.ring(0, f, f * 0.97, 0.02, taus[k]!, as[k]!, 0.0002)
    }
    p.burst(0, 0.0004, 0.002, 0.6, rng, { type: 'bp', f: 1400, q: 1 })
    return p.normalize(0.9).fadeOut(0.01).toBuffer(ctx)
  })
}

/** Tin can hit (used inside the box crash; yields after each partial). */
function* clank(p: Pcm, t: number, amp: number, rng: Rng, decay = 1): Generator<void, void, void> {
  p.burst(t, 0.0001, 0.0003, 0.35 * amp, rng, { type: 'hp', f: 2500, q: 0.7 })
  const fs = [1180, 1960, 3150, 4380, 5900]
  const taus = [0.08, 0.055, 0.04, 0.028, 0.018]
  const as = [0.6, 0.5, 0.4, 0.3, 0.2]
  const k0 = jit(rng, 0.03)
  for (let k = 0; k < fs.length; k++) {
    const f = fs[k]! * k0 * jit(rng, 0.02)
    p.ring(t, f, f, 1, taus[k]! * decay, as[k]! * amp, 0.0001)
    yield
  }
}

/** Cash tumbling into the cardboard pile: impact, crumple, box thuds, a tin can bouncing away. */
export function boxCrashBuffer(ctx: BaseAudioContext, variant: number): AudioBuffer {
  const v = variant % 2
  return memo(ctx, `box:${v}`, () => drain(boxCrashBuild(ctx, v)))
}

function* boxCrashBuild(ctx: BaseAudioContext, v: number): Build {
  const rng = mulberry32(hash32('boxcrash', v))
  const sr = ctx.sampleRate
  const p = new Pcm(sr, 2)
  // Body hitting cardboard.
  p.burst(0, 0.002, 0.04, 0.7, rng, { type: 'lp', f: 700, q: 0.9 })
  const boom = new Pcm(sr, 0.6).ring(0, 95, 52, 0.06, 0.09, 1).saturate(2)
  p.mix(boom.x, 0, 0.85)
  yield
  p.ring(0.002, 190, 170, 0.05, 0.05, 0.35)
  p.ring(0.002, 420, 400, 0.05, 0.03, 0.25)
  yield
  // Crumple: grains of filtered noise, dense at first.
  for (let t = 0.005; t < 0.95; ) {
    const density = 150 * Math.exp(-t / 0.3) + 12
    t += -Math.log(1 - rng() * 0.999) / density
    const a = (0.15 + 0.45 * rng()) * Math.exp(-t / 0.45)
    p.burst(t, 0.0005, 0.002 + rng() * 0.008, a, rng, { type: 'bp', f: 500 + rng() * 2600, q: 1.5 + rng() * 2.5 })
    yield
  }
  // Boxes landing.
  for (const [tt, a] of [[0.17, 0.7], [0.36, 0.5], [0.53, 0.42], [0.84, 0.3]] as const) {
    p.burst(tt, 0.002, 0.03, a * 0.7, rng, { type: 'lp', f: 450, q: 0.8 })
    p.ring(tt, 140 * jit(rng, 0.1), 75, 0.04, 0.05, a)
    p.ring(tt, 260 * jit(rng, 0.1), 230, 0.04, 0.03, a * 0.4)
    yield
  }
  // A tin can: first hit, bounces with shrinking gaps, then a rolling rattle.
  let tc = 0.27, a = 0.65, gap = 0.2
  for (let k = 0; k < 9; k++) {
    yield* clank(p, tc, a, rng)
    tc += gap
    gap *= 0.74
    a *= 0.72
  }
  for (let t = tc; t < 1.85; t += 0.02 + rng() * 0.03) yield* clank(p, t, 0.09 * (1 - (t - tc) / (1.9 - tc)), rng, 0.4)
  return p.normalize(0.9).fadeOut(0.05).toBuffer(ctx)
}

/** The crack layer of the finisher slap. */
export function crackBuffer(ctx: BaseAudioContext): AudioBuffer {
  return memo(ctx, 'crack', () => {
    const rng = mulberry32(hash32('crack'))
    const p = new Pcm(ctx.sampleRate, 0.05)
    p.burst(0, 0.0002, 0.0009, 1, rng, { type: 'hp', f: 3000, q: 0.7 })
    p.burst(0.0003, 0.0003, 0.003, 0.45, rng, { type: 'bp', f: 1500, q: 0.9 })
    return p.normalize(0.95).fadeOut(0.004).toBuffer(ctx)
  })
}

/**
 * Build every cached transient for this context, off the critical path: call each task until it
 * returns true, a few per turn. Each call is one short slice (a short buffer whole, or one partial of
 * a long one), so a turn can stop on a time budget. Order follows first use in a fight: the chew's
 * smacks, the chain jingle when the growl banks, then the exchange, the finisher crack, the train's
 * clacks and last the KO's box crash.
 */
export function warmTasks(ctx: BaseAudioContext): WarmTask[] {
  const once = (build: () => unknown): WarmTask => () => (build(), true)
  const tasks: WarmTask[] = []
  for (let v = 0; v < SMACK_VARIANTS; v++) {
    tasks.push(once(() => smackBuffer(ctx, 'tk', v)))
    tasks.push(once(() => smackBuffer(ctx, 'pop', v)))
  }
  for (let v = 0; v < 3; v++) tasks.push(sliced(ctx, `jingle:${v}`, () => jingleBuild(ctx, v)))
  for (let v = 0; v < 4; v++) tasks.push(once(() => slapBuffer(ctx, v)))
  for (let v = 0; v < PAW.variants; v++) tasks.push(once(() => pawBuffer(ctx, v)))
  for (let v = 0; v < 3; v++) tasks.push(once(() => struckBuffer(ctx, v)))
  for (let v = 0; v < 6; v++) tasks.push(once(() => collarBuffer(ctx, v)))
  tasks.push(once(() => crackBuffer(ctx)))
  for (let v = 0; v < 4; v++) tasks.push(once(() => clackBuffer(ctx, v)))
  for (let v = 0; v < 2; v++) tasks.push(sliced(ctx, `box:${v}`, () => boxCrashBuild(ctx, v)))
  return tasks
}
