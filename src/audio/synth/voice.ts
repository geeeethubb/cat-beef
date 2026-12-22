// Formant voice core for every cat voice in the game (Cash's la-wu, Mango, reactions, spectators).
//
//   saw f0 (+ f0/2 square for period doubling) ─ AM "growl" ─ tanh drive ─ spectral tilt ─┬─ F1 bandpass (+)
//   breath noise ───────────────────────────────────────────────────────────────────────────┼─ F2 bandpass (−)
//                                                                                           ├─ F3 bandpass (+)
//                                                                                           └─ direct path
//   Σ ─ nasal anti-resonance ─ lip-rounding lowpass ─ amplitude envelope ─ pan ─ out
//
// Pitch carries a ~6 Hz vibrato and a random-walk jitter. Parallel formants alternate polarity (as in
// Klatt's parallel branch) so neighbouring skirts reinforce instead of cancelling.
import { asymCurve, automate, mapPts, type Graph, type Pts, type Rng } from '../dsp.ts'

export interface VoiceSpec {
  /** Length (s); the amplitude keyframes must reach 0 by then. */
  dur: number
  /** Fundamental (Hz keyframes). */
  f0: Pts
  /** F1..F3 centre frequencies (Hz keyframes). */
  formants: readonly [Pts, Pts, Pts]
  /** F1..F3 output gains: constants or keyframes (sign = polarity). */
  fgain: readonly [Pts | number, Pts | number, Pts | number]
  /** Bandpass Q of F1..F3. */
  q?: readonly [number, number, number]
  /** Amplitude envelope (0..1 keyframes), scaled by `level`. */
  amp: Pts
  level: number
  /** Source brightness: lowpass cutoff (Hz keyframes). */
  tilt?: Pts
  /** Lip rounding: final lowpass cutoff (Hz keyframes). */
  lip?: Pts
  /** Aspiration noise level (0..1 keyframes). */
  breath?: Pts
  breathHz?: number
  /** AM roughness depth (0..1 keyframes). */
  rough?: Pts
  roughHz?: number
  roughWave?: OscillatorType
  /** Subharmonic (f0/2) mix 0..1: period doubling, the "croak" of a strained yowl. */
  sub?: number
  /** Saturation drive (> 1 adds harmonics; keep it under ~2, a hard-driven saw loses its even harmonics). */
  drive?: number
  vibHz?: number
  vibCents?: number
  /** Random pitch walk depth (cents). */
  jitterCents?: number
  /** Unformanted source level, for body. */
  direct?: number
  /** Nasal anti-resonance (peaking cut). */
  nasal?: { f: number; q: number; db: number }
  pan?: number
  wave?: OscillatorType
}

/** Schedule one voiced utterance at `t`. Returns its end time (context seconds). */
export function voice(g: Graph, out: AudioNode, t: number, s: VoiceSpec, rng: Rng): number {
  const end = t + s.dur
  const stopAt = end + 0.03
  const f0first = s.f0[0]?.[1] ?? 440

  const src = g.osc(s.wave ?? 'sawtooth', f0first, t, stopAt)
  automate(src.frequency, t, s.f0, 'exp')
  const srcMix = g.gain(1)
  src.connect(srcMix)

  let sub: OscillatorNode | null = null
  const subLevel = s.sub ?? 0
  if (subLevel > 0.001) {
    sub = g.osc('square', f0first / 2, t, stopAt)
    automate(sub.frequency, t, mapPts(s.f0, (v) => v / 2), 'exp')
    const sg = g.gain(subLevel * 0.45)
    sub.connect(sg)
    sg.connect(srcMix)
  }

  const jc = s.jitterCents ?? 0
  if (jc > 0) {
    for (let tt = t; tt < end; tt += 0.011 + rng() * 0.013) {
      const c = (rng() * 2 - 1) * jc
      src.detune.setTargetAtTime(c, tt, 0.005)
      sub?.detune.setTargetAtTime(c, tt, 0.005)
    }
  }

  const vc = s.vibCents ?? 0
  if (vc > 0) {
    const lfo = g.osc('sine', s.vibHz ?? 6, t, stopAt)
    const depth = g.gain(vc)
    lfo.connect(depth)
    depth.connect(src.detune)
    if (sub) depth.connect(sub.detune)
  }

  let node: AudioNode = srcMix
  if (s.rough) {
    const am = g.gain(1)
    automate(am.gain, t, mapPts(s.rough, (d) => 1 - d / 2))
    const hz = s.roughHz ?? 36
    // Two incommensurate LFOs make the flutter irregular: a rough throat, not a tremolo.
    for (const [ratio, share] of [[1, 0.65], [1.43, 0.35]] as const) {
      const lfo = g.osc(s.roughWave ?? 'sine', hz * ratio, t, stopAt)
      const depth = g.gain(0)
      automate(depth.gain, t, mapPts(s.rough, (d) => (d / 2) * share))
      lfo.connect(depth)
      depth.connect(am.gain)
    }
    node.connect(am)
    node = am
  }

  const drive = s.drive ?? 1
  if (drive > 1.05) {
    const pre = g.gain(drive / 4)
    const sh = g.shaper(asymCurve(g.ctx, 4), '2x')
    const post = g.gain(1 / Math.tanh(drive))
    node.connect(pre)
    pre.connect(sh)
    sh.connect(post)
    node = post
  }

  const tilt = g.filter('lowpass', s.tilt?.[0]?.[1] ?? 7000, 0)
  if (s.tilt) automate(tilt.frequency, t, s.tilt, 'exp')
  node.connect(tilt)
  const fin = g.gain(1)
  tilt.connect(fin)

  if (s.breath) {
    const n = g.noise('white', t, stopAt, rng)
    const bp = g.filter('bandpass', s.breathHz ?? 2600, 0.6)
    const bg = g.gain(0)
    automate(bg.gain, t, mapPts(s.breath, (v) => v * 0.6))
    n.connect(bp)
    bp.connect(bg)
    bg.connect(fin)
  }

  const sum = g.gain(1)
  const qs = s.q ?? [5, 7, 9]
  for (let k = 0; k < 3; k++) {
    const fp = s.formants[k]!
    const bp = g.filter('bandpass', fp[0]?.[1] ?? 1000, qs[k]!)
    automate(bp.frequency, t, fp, 'exp')
    const gk = g.gain(1)
    const fg = s.fgain[k]!
    if (typeof fg === 'number') gk.gain.value = fg
    else automate(gk.gain, t, fg)
    fin.connect(bp)
    bp.connect(gk)
    gk.connect(sum)
  }
  if (s.direct) {
    const dg = g.gain(s.direct)
    fin.connect(dg)
    dg.connect(sum)
  }

  let post: AudioNode = sum
  if (s.nasal) {
    const nf = g.filter('peaking', s.nasal.f, s.nasal.q, s.nasal.db)
    post.connect(nf)
    post = nf
  }
  if (s.lip) {
    const lp = g.filter('lowpass', s.lip[0]?.[1] ?? 4000, 0)
    automate(lp.frequency, t, s.lip, 'exp')
    post.connect(lp)
    post = lp
  }

  const env = g.gain(0)
  automate(env.gain, t, mapPts(s.amp, (v) => v * s.level))
  post.connect(env)
  if (s.pan) {
    const p = g.pan(s.pan)
    env.connect(p.node)
    p.node.connect(out)
  } else env.connect(out)
  return end
}

/** Convert semitone keyframes to Hz around `base`. */
export const semisToHz = (pts: Pts, base: number): Array<[number, number]> =>
  pts.map(([t, v]) => [t, base * Math.pow(2, v / 12)])
