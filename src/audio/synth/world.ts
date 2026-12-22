// The street: ambience bed, the elevated train, the car alarm. Ambience and train play on the world
// bus, which is the bus the tell ducks — the city holds its breath when Cash stops chewing.
import { automate, Graph, rand, sampleAt, st, tanhCurve, type Pts, type Rng } from '../dsp.ts'
import { clackBuffer } from './procedural.ts'
import type { PanParams } from './sfx.ts'
import type { CommonParams, Synth, SynthCtx } from './types.ts'

export interface AmbienceParams extends CommonParams {
  /** Fade-in (ms). */
  fadeMs?: number
}

function panned(g: Graph, dest: AudioNode, pan: number): AudioNode {
  const p = g.pan(pan)
  p.node.connect(dest)
  return p.node
}

/** A distant honk or a far siren, scheduled by the ambience bed. */
function distantEvent(ctx: BaseAudioContext, dest: AudioNode, t: number, rng: Rng): void {
  const g = new Graph(ctx)
  if (rng() < 0.65) {
    const n = rng() < 0.4 ? 2 : 1
    const out = panned(g, dest, rand(rng, -0.8, 0.8))
    const lp = g.filter('lowpass', 900, 0)
    const lvl = g.gain(0.02 * rand(rng, 0.6, 1.2))
    lp.connect(lvl)
    lvl.connect(out)
    const f = 380 + rng() * 40
    for (let k = 0; k < n; k++) {
      const t0 = t + k * 0.22
      const d = 0.14 + rng() * 0.14
      const env = g.gain(0)
      automate(env.gain, t0, [[0, 0], [0.02, 1], [d, 1], [d + 0.04, 0]])
      for (const ratio of [1, 1.26]) {
        const o = g.osc('sawtooth', f * ratio, t0, t0 + d + 0.06)
        o.connect(env)
      }
      env.connect(lp)
    }
  } else {
    const out = panned(g, dest, rand(rng, -0.7, 0.7))
    const o = g.osc('triangle', 750, t, t + 3.6)
    const lfo = g.osc('sine', 0.45, t, t + 3.6)
    const ld = g.gain(180)
    lfo.connect(ld)
    ld.connect(o.frequency)
    const lp = g.filter('lowpass', 1500, 0)
    const env = g.gain(0)
    automate(env.gain, t, [[0, 0], [1.5, 0.012], [3.5, 0]])
    o.connect(lp)
    lp.connect(env)
    env.connect(out)
  }
}

/**
 * Street bed: distant traffic roar (brown noise, wide), a mid traffic texture with a slow swell, a
 * passing-car band that wanders, the deli's 120 Hz neon/fridge hum on the left, a breath of air, and
 * occasional distant honks or a far siren. Held: runs until stopped.
 */
export const ambience: Synth<AmbienceParams> = (s, p) => {
  const { g, t, ctx, rng } = s
  const fade = (p.fadeMs ?? 1500) / 1000
  const outG = g.gain(0)
  outG.gain.setValueAtTime(0, t)
  outG.gain.linearRampToValueAtTime(1, t + fade)
  outG.connect(s.out)

  for (const pan of [-0.6, 0.6]) {
    const n = g.noise('brown', t, Infinity, rng)
    const hp = g.filter('highpass', 50)
    const lp = g.filter('lowpass', 450, 0.5)
    const lvl = g.gain(0.16)
    n.connect(hp)
    hp.connect(lp)
    lp.connect(lvl)
    lvl.connect(panned(g, outG, pan))
  }

  const n2 = g.noise('pink', t, Infinity, rng)
  const bp2 = g.filter('bandpass', 900, 0.7)
  const g2 = g.gain(0.05)
  const l2 = g.osc('sine', 0.09, t, Infinity)
  const d2 = g.gain(0.03)
  l2.connect(d2)
  d2.connect(g2.gain)
  n2.connect(bp2)
  bp2.connect(g2)
  g2.connect(panned(g, outG, 0.3))

  const n3 = g.noise('pink', t, Infinity, rng)
  const bp3 = g.filter('bandpass', 520, 1.1)
  const lf = g.osc('sine', 0.061, t, Infinity)
  const lfd = g.gain(220)
  lf.connect(lfd)
  lfd.connect(bp3.frequency)
  const g3 = g.gain(0.045)
  const l3 = g.osc('sine', 0.043, t, Infinity)
  const d3 = g.gain(0.04)
  l3.connect(d3)
  d3.connect(g3.gain)
  n3.connect(bp3)
  bp3.connect(g3)
  g3.connect(panned(g, outG, -0.25))

  const humBus = g.filter('lowpass', 800, 0)
  humBus.connect(panned(g, outG, -0.6))
  for (const [f, a] of [[120, 0.012], [240, 0.006], [360, 0.003]] as const) {
    const o = g.osc('sine', f, t, Infinity)
    const og = g.gain(a)
    o.connect(og)
    og.connect(humBus)
  }

  const n5 = g.noise('white', t, Infinity, rng)
  const hp5 = g.filter('highpass', 5000)
  const g5 = g.gain(0.004)
  n5.connect(hp5)
  hp5.connect(g5)
  g5.connect(outG)

  let next = t + 2 + rng() * 4
  return {
    end: Infinity,
    tick: (until) => {
      while (next < until) {
        distantEvent(ctx, outG, next, rng)
        next += 7 + rng() * 9
      }
    },
    release: (at) => {
      outG.gain.cancelScheduledValues(at)
      outG.gain.setTargetAtTime(0, at, 0.25)
      return at + 1.2
    },
  }
}

export interface TrainParams extends PanParams {}

/**
 * The elevated train passing on the right (~6.4 s): girder rumble, four cars of "da-dum ... da-dum"
 * wheel clacks (two axles per truck, two trucks per car at 13 m/s), a motor whine with a small doppler
 * drop at the pass, a faint flange squeal, panning from far right to near right and back.
 */
export const trainPass: Synth<TrainParams> = (s) => {
  const { g, t, rng, ctx } = s
  const T = 6.4
  const tc = 3
  const k = st(s.semis)
  const envPts: Pts = [[0, 0], [1, 0.18], [2.2, 0.65], [3, 1], [3.8, 0.7], [5.2, 0.2], [T, 0]]
  const p = g.pan(0.25)
  if (p.pan) automate(p.pan, t, [[0, 0.25], [tc, 0.85], [T, 0.45]])
  p.node.connect(s.out)
  const env = g.gain(0)
  automate(env.gain, t, envPts)
  env.connect(p.node)

  const layer = (kind: 'brown' | 'pink', type: BiquadFilterType, f: number, q: number, lvl: number): void => {
    const n = g.noise(kind, t, t + T + 0.05, rng)
    const fl = g.filter(type, f, q)
    const lg = g.gain(lvl)
    n.connect(fl)
    fl.connect(lg)
    lg.connect(env)
  }
  layer('brown', 'lowpass', 220, 0, 0.5)
  layer('pink', 'bandpass', 380, 1.5, 0.35)
  layer('pink', 'bandpass', 650, 3, 0.18)
  // Steel roar and rail hiss: the part of the pass a phone speaker can actually reproduce.
  layer('pink', 'bandpass', 1200, 1.4, 0.13)
  layer('pink', 'bandpass', 2400, 2, 0.055)

  const clackBus = g.filter('lowpass', 900, 0)
  automate(clackBus.frequency, t, [[0, 900], [tc, 5000], [T, 1200]], 'exp')
  clackBus.connect(p.node)
  const start = tc - 2.3
  for (let car = 0; car < 4; car++) {
    for (const truck of [0, 0.77]) {
      for (const axle of [0, 0.19]) {
        const tt = start + car * 1.15 + truck + axle + (rng() - 0.5) * 0.016
        const amp = sampleAt(envPts, tt) * (axle === 0 ? 1 : 0.8) * 0.9
        const src = g.buffer(clackBuffer(ctx, Math.floor(rng() * 4)), t + tt, k * rand(rng, 0.92, 1.08))
        const cg = g.gain(amp)
        src.connect(cg)
        cg.connect(clackBus)
      }
    }
  }

  const dop: Pts = [[0, 1.035], [tc - 0.4, 1.03], [tc + 0.4, 0.97], [T, 0.965]]
  for (const [type, f, lvl, cut] of [['sawtooth', 260, 0.05, 900], ['sine', 520, 0.03, 4000]] as const) {
    const o = g.osc(type, f * k, t, t + T)
    automate(o.frequency, t, dop.map(([x, r]) => [x, f * k * r] as const), 'exp')
    const lp = g.filter('lowpass', cut, 0)
    const og = g.gain(lvl)
    o.connect(lp)
    lp.connect(og)
    og.connect(env)
  }

  const sq = g.gain(0)
  for (let tt = 2.2; tt < 4.2; tt += 0.15 + rng() * 0.25) sq.gain.setTargetAtTime(rng() < 0.5 ? 0 : 0.02 + rng() * 0.02, t + tt, 0.05)
  sq.gain.setTargetAtTime(0, t + 4.2, 0.1)
  for (const f of [3150, 4720]) {
    const o = g.osc('sine', f * k, t, t + T)
    o.connect(sq)
  }
  sq.connect(p.node)
  return { end: t + T + 0.1 }
}

/**
 * Tie: the sedan's alarm (~3.1 s). Two-tone "wee-woo", rising sweeps, three honks, chirps — through a
 * horn-speaker band, a little drive and a slap echo off the deli facade.
 */
export const carAlarm: Synth<PanParams> = (s: SynthCtx, p) => {
  const { g, t, ctx } = s
  const k = st(s.semis)
  const T = 3.1
  const inG = g.gain(1)
  const bp = g.filter('bandpass', 1500, 0.6)
  const pre = g.gain(2 / 4)
  const sh = g.shaper(tanhCurve(ctx, 4))
  const post = g.gain(1 / Math.tanh(2))
  const lp = g.filter('lowpass', 5000, 0)
  inG.connect(bp)
  bp.connect(pre)
  pre.connect(sh)
  sh.connect(post)
  post.connect(lp)
  const dly = ctx.createDelay(0.5)
  dly.delayTime.value = 0.085
  const fb = g.gain(0.25)
  const wet = g.gain(0.3)
  lp.connect(dly)
  dly.connect(fb)
  fb.connect(dly)
  dly.connect(wet)
  const env = g.gain(0)
  automate(env.gain, t, [[0, 0], [0.01, 1], [T - 0.1, 1], [T, 0]])
  lp.connect(env)
  wet.connect(env)
  const out = g.pan(p.pan ?? -0.05)
  env.connect(out.node)
  out.node.connect(s.out)

  const o = g.osc('square', 1050 * k, t, t + T)
  const og = g.gain(0)
  o.connect(og)
  og.connect(inG)
  const f = o.frequency
  const on = (at: number, v: number): void => {
    og.gain.setTargetAtTime(v, t + at, 0.003)
  }
  for (let i = 0; i < 8; i++) f.setValueAtTime((i % 2 ? 780 : 1050) * k, t + i * 0.12)
  on(0, 0.5)
  f.setValueAtTime(650 * k, t + 1)
  f.exponentialRampToValueAtTime(1450 * k, t + 1.2)
  f.exponentialRampToValueAtTime(650 * k, t + 1.4)
  f.exponentialRampToValueAtTime(1450 * k, t + 1.6)
  f.exponentialRampToValueAtTime(650 * k, t + 1.8)
  on(1.82, 0)
  const honk = g.gain(0)
  for (const r of [415, 523]) {
    const h = g.osc('sawtooth', r * k, t + 1.8, t + 2.5)
    h.connect(honk)
  }
  const hg = g.gain(0.35)
  honk.connect(hg)
  hg.connect(inG)
  for (const at of [1.86, 2.06, 2.26]) {
    honk.gain.setTargetAtTime(1, t + at, 0.004)
    honk.gain.setTargetAtTime(0, t + at + 0.14, 0.006)
  }
  for (let i = 0; i < 4; i++) {
    const at = 2.5 + i * 0.13
    f.setValueAtTime(700 * k, t + at)
    f.exponentialRampToValueAtTime(1500 * k, t + at + 0.07)
    on(at, 0.5)
    on(at + 0.08, 0)
  }
  return { end: t + T + 0.6 }
}
