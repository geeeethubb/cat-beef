// Shared DSP helpers for the Cat Beef synths. Every function takes a BaseAudioContext, so a cue renders
// the same way into the live AudioContext and into an OfflineAudioContext (tests, WAV export).
// Noise, curves and transients are computed here from seeded generators; the recorded cat voices come
// from the sample bank (samples.ts) and play through Graph.region / Graph.loopRegion.

export type Rng = () => number
/** Keyframes `[time (s, relative to the voice start), value]`. */
export type Pts = ReadonlyArray<readonly [number, number]>

/** Small, fast seeded PRNG (mulberry32). Returns floats in [0, 1). */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** FNV-1a hash over the string form of the parts (stable seeds from names and times). */
export function hash32(...parts: ReadonlyArray<string | number>): number {
  let h = 0x811c9dc5
  for (const part of parts) {
    const s = String(part)
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i)
      h = Math.imul(h, 0x01000193)
    }
    h ^= 0x2c
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

export const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x)
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
export const dbToGain = (db: number): number => Math.pow(10, db / 20)
export const gainToDb = (g: number): number => 20 * Math.log10(Math.max(1e-12, Math.abs(g)))
/** Frequency ratio of a pitch offset in semitones. */
export const st = (semis: number): number => Math.pow(2, semis / 12)
export const rand = (rng: Rng, lo: number, hi: number): number => lo + (hi - lo) * rng()

export function pick<T>(rng: Rng, items: readonly T[]): T {
  const v = items[Math.floor(rng() * items.length)]
  if (v === undefined) throw new Error('pick: empty list')
  return v
}

/** Apply keyframes from `t0`. `exp` ramps are clamped to a small positive floor. */
export function automate(p: AudioParam, t0: number, pts: Pts, mode: 'lin' | 'exp' = 'lin'): void {
  const first = pts[0]
  if (!first) return
  const floor = 1e-4
  p.setValueAtTime(mode === 'exp' ? Math.max(floor, first[1]) : first[1], t0 + first[0])
  for (let i = 1; i < pts.length; i++) {
    const q = pts[i]!
    if (mode === 'exp') p.exponentialRampToValueAtTime(Math.max(floor, q[1]), t0 + q[0])
    else p.linearRampToValueAtTime(q[1], t0 + q[0])
  }
}

/** Scale keyframe values. */
export const scalePts = (pts: Pts, k: number): Array<[number, number]> => pts.map(([t, v]) => [t, v * k])
/** Map keyframe values. */
export const mapPts = (pts: Pts, f: (v: number, t: number) => number): Array<[number, number]> =>
  pts.map(([t, v]) => [t, f(v, t)])

/** Linear interpolation inside keyframes (held at the ends). */
export function sampleAt(pts: Pts, t: number): number {
  const first = pts[0]
  if (!first) return 0
  if (t <= first[0]) return first[1]
  for (let i = 1; i < pts.length; i++) {
    const b = pts[i]!
    if (t <= b[0]) {
      const a = pts[i - 1]!
      return b[0] === a[0] ? b[1] : lerp(a[1], b[1], (t - a[0]) / (b[0] - a[0]))
    }
  }
  return pts[pts.length - 1]![1]
}

/** Keyframes truncated at `end`, with the value at `end` appended. */
export function cutPts(pts: Pts, end: number): Array<[number, number]> {
  const out: Array<[number, number]> = []
  for (const [t, v] of pts) if (t < end) out.push([t, v])
  out.push([end, sampleAt(pts, end)])
  return out
}

const caches = new WeakMap<BaseAudioContext, Map<string, unknown>>()

/** Per-context cache for buffers, curves and periodic waves. */
export function memo<T>(ctx: BaseAudioContext, key: string, make: () => T): T {
  let m = caches.get(ctx)
  if (!m) {
    m = new Map()
    caches.set(ctx, m)
  }
  if (m.has(key)) return m.get(key) as T
  const v = make()
  m.set(key, v)
  return v
}

/** Whether `memo` already holds `key` for this context. */
export function memoHas(ctx: BaseAudioContext, key: string): boolean {
  return caches.get(ctx)?.has(key) ?? false
}

/**
 * Give `to` every entry `from` has cached and `to` lacks; returns how many. Only for context-free
 * values such as AudioBuffers (any context can play them), never nodes or PeriodicWaves.
 */
export function memoAdopt(from: BaseAudioContext, to: BaseAudioContext): number {
  const src = caches.get(from)
  if (!src) return 0
  let m = caches.get(to)
  if (!m) {
    m = new Map()
    caches.set(to, m)
  }
  let n = 0
  for (const [k, v] of src) {
    if (m.has(k)) continue
    m.set(k, v)
    n++
  }
  return n
}

export type NoiseKind = 'white' | 'pink' | 'brown'

/** 4 s of seeded noise per context and colour (mono). Loop it with a random start offset. */
export function noiseBuffer(ctx: BaseAudioContext, kind: NoiseKind): AudioBuffer {
  return memo(ctx, `noise:${kind}`, () => {
    const sr = ctx.sampleRate
    const n = Math.floor(sr * 4)
    const buf = ctx.createBuffer(1, n, sr)
    const d = buf.getChannelData(0)
    const rng = mulberry32(hash32('noise', kind))
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, br = 0
    let peak = 0
    for (let i = 0; i < n; i++) {
      const w = rng() * 2 - 1
      let v = w
      if (kind === 'pink') {
        // Paul Kellet's refined pink filter.
        b0 = 0.99886 * b0 + w * 0.0555179
        b1 = 0.99332 * b1 + w * 0.0750759
        b2 = 0.969 * b2 + w * 0.153852
        b3 = 0.8665 * b3 + w * 0.3104856
        b4 = 0.55 * b4 + w * 0.5329522
        b5 = -0.7616 * b5 - w * 0.016898
        v = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362
        b6 = w * 0.115926
      } else if (kind === 'brown') {
        br = (br + 0.02 * w) / 1.02
        v = br
      }
      d[i] = v
      const a = Math.abs(v)
      if (a > peak) peak = a
    }
    // Normalize, then crossfade the ends so the loop point is seamless.
    const k = peak > 0 ? 0.98 / peak : 1
    for (let i = 0; i < n; i++) d[i] = d[i]! * k
    const xf = Math.floor(sr * 0.05)
    for (let i = 0; i < xf; i++) {
      const a = i / xf
      d[i] = d[i]! * a + d[n - xf + i]! * (1 - a)
    }
    return buf
  })
}

/** tanh saturation curve spanning ±`span` input units (pre-scale the signal by 1/span). */
export function tanhCurve(ctx: BaseAudioContext, span = 4): Float32Array<ArrayBuffer> {
  return memo(ctx, `tanh:${span}`, () => {
    const n = 2049
    const c = new Float32Array(n)
    for (let i = 0; i < n; i++) c[i] = Math.tanh(((i / (n - 1)) * 2 - 1) * span)
    return c
  })
}

/**
 * Slightly asymmetric tanh (bias `b`) spanning ±`span` input units. Unlike a symmetric clip, it keeps
 * the even harmonics of a sawtooth, so a driven voice gets grittier instead of hollow.
 */
export function asymCurve(ctx: BaseAudioContext, span = 4, b = 0.15): Float32Array<ArrayBuffer> {
  return memo(ctx, `asym:${span}:${b}`, () => {
    const n = 2049
    const c = new Float32Array(n)
    const off = Math.tanh(b)
    const norm = 1 - off
    for (let i = 0; i < n; i++) c[i] = (Math.tanh(((i / (n - 1)) * 2 - 1) * span + b) - off) / norm
    return c
  })
}

/** Half-wave rectifier with a soft power law, for turning an LFO into a pulse envelope. */
export function rectifierCurve(ctx: BaseAudioContext, power: number): Float32Array<ArrayBuffer> {
  return memo(ctx, `rect:${power}`, () => {
    const n = 1025
    const c = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1
      c[i] = x > 0 ? Math.pow(x, power) : 0
    }
    return c
  })
}

export interface Pan {
  readonly node: AudioNode
  /** Automatable pan, or null on the equal-power PannerNode fallback (old Safari). */
  readonly pan: AudioParam | null
}

/**
 * Node factory for one voice. Tracks every scheduled source so the engine can cut the voice early.
 * Uses factory methods (not constructors) for older WebKit.
 */
export class Graph {
  readonly ctx: BaseAudioContext
  private readonly sources: AudioScheduledSourceNode[] = []

  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx
  }

  gain(value = 1): GainNode {
    const g = this.ctx.createGain()
    g.gain.value = value
    return g
  }

  filter(type: BiquadFilterType, freq: number, q = 0.7071, gainDb = 0): BiquadFilterNode {
    const f = this.ctx.createBiquadFilter()
    f.type = type
    f.frequency.value = freq
    f.Q.value = q
    f.gain.value = gainDb
    return f
  }

  osc(type: OscillatorType, freq: number, t0: number, t1: number): OscillatorNode {
    const o = this.ctx.createOscillator()
    o.type = type
    o.frequency.value = freq
    this.run(o, t0, t1)
    return o
  }

  wave(wave: PeriodicWave, freq: number, t0: number, t1: number): OscillatorNode {
    const o = this.ctx.createOscillator()
    o.setPeriodicWave(wave)
    o.frequency.value = freq
    this.run(o, t0, t1)
    return o
  }

  /** Looping seeded noise starting at a random point of the shared buffer. */
  noise(kind: NoiseKind, t0: number, t1: number, rng: Rng, rate = 1): AudioBufferSourceNode {
    const s = this.ctx.createBufferSource()
    const buf = noiseBuffer(this.ctx, kind)
    s.buffer = buf
    s.loop = true
    s.playbackRate.value = rate
    s.start(t0, rng() * (buf.duration - 0.1))
    if (Number.isFinite(t1)) s.stop(t1)
    this.sources.push(s)
    return s
  }

  /** One-shot buffer (procedural transient). Stops itself at the end of the buffer. */
  buffer(buf: AudioBuffer, t0: number, rate = 1): AudioBufferSourceNode {
    const s = this.ctx.createBufferSource()
    s.buffer = buf
    s.playbackRate.value = rate
    s.start(t0)
    this.sources.push(s)
    return s
  }

  /**
   * Part of a buffer (a clip of the sample sprite): `len` seconds of buffer content from `offset`,
   * started at `t0`. `len` counts content, not time: at rate 2 it plays in half as long.
   */
  region(buf: AudioBuffer, t0: number, offset: number, len: number, rate = 1): AudioBufferSourceNode {
    const s = this.ctx.createBufferSource()
    s.buffer = buf
    s.playbackRate.value = rate
    s.start(t0, Math.max(0, offset), Math.max(0, len))
    this.sources.push(s)
    return s
  }

  /** A seamless loop over [loopStart, loopStart + loopLen) of a buffer, from `t0` until stopped. */
  loopRegion(buf: AudioBuffer, t0: number, loopStart: number, loopLen: number, rate = 1, startAt = loopStart): AudioBufferSourceNode {
    const s = this.ctx.createBufferSource()
    s.buffer = buf
    s.loop = true
    s.loopStart = loopStart
    s.loopEnd = loopStart + loopLen
    s.playbackRate.value = rate
    s.start(t0, Math.max(0, startAt))
    this.sources.push(s)
    return s
  }

  shaper(curve: Float32Array<ArrayBuffer>, oversample: OverSampleType = '2x'): WaveShaperNode {
    const w = this.ctx.createWaveShaper()
    w.curve = curve
    w.oversample = oversample
    return w
  }

  pan(value: number): Pan {
    const ctx = this.ctx
    if (typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner()
      p.pan.value = clamp(value, -1, 1)
      return { node: p, pan: p.pan }
    }
    const p = ctx.createPanner()
    p.panningModel = 'equalpower'
    const x = clamp(value, -1, 1)
    if (p.positionX) {
      p.positionX.value = x
      p.positionZ.value = 1 - Math.abs(x)
    } else p.setPosition(x, 0, 1 - Math.abs(x))
    return { node: p, pan: null }
  }

  /** Cut every source of this voice at `at` (safe to call more than once). */
  stop(at: number): void {
    for (const s of this.sources) {
      try {
        s.stop(at)
      } catch {
        // Old WebKit throws on a second stop(); the first one already ends the source.
      }
    }
  }

  private run(s: AudioScheduledSourceNode, t0: number, t1: number): void {
    s.start(t0)
    if (Number.isFinite(t1)) s.stop(t1)
    this.sources.push(s)
  }
}

/** Connect nodes in series; returns the last node. */
export function chain(...nodes: AudioNode[]): AudioNode {
  for (let i = 0; i + 1 < nodes.length; i++) nodes[i]!.connect(nodes[i + 1]!)
  const last = nodes[nodes.length - 1]
  if (!last) throw new Error('chain: no nodes')
  return last
}

/** Percussive envelope on a gain param: linear attack, exponential decay (time constant `tau`). */
export function perc(p: AudioParam, t: number, peak: number, attack: number, tau: number): void {
  p.setValueAtTime(0, t)
  p.linearRampToValueAtTime(peak, t + attack)
  p.setTargetAtTime(0, t + attack, tau)
}
