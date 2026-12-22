// Result stings. Short, original phrases on a small synth-brass voice.
import { automate, perc, type Graph, type Pts } from '../dsp.ts'
import type { CommonParams, Synth } from './types.ts'

const hz = (midi: number, semis: number): number => 440 * Math.pow(2, (midi - 69 + semis) / 12)

/** Synth-brass note: two detuned saws and a sub square through an opening lowpass. */
function brass(g: Graph, dest: AudioNode, t: number, f: number, d: number, vel: number, vibCents = 0): void {
  const end = t + d + 0.15
  const a = g.osc('sawtooth', f, t, end)
  const b = g.osc('sawtooth', f, t, end)
  a.detune.value = -7
  b.detune.value = 7
  const sq = g.osc('square', f / 2, t, end)
  const sqg = g.gain(0.2)
  sq.connect(sqg)
  const mix = g.gain(0.33)
  a.connect(mix)
  b.connect(mix)
  sqg.connect(mix)
  if (vibCents > 0) {
    const lfo = g.osc('sine', 5.5, t, end)
    const vd = g.gain(0)
    automate(vd.gain, t, [[0, 0], [0.2, 0], [0.5, vibCents]])
    lfo.connect(vd)
    vd.connect(a.detune)
    vd.connect(b.detune)
  }
  const lp = g.filter('lowpass', 600, 2)
  automate(lp.frequency, t, [[0, 600], [0.03, 3800 * (0.7 + 0.3 * vel)], [0.25, 2200], [d, 1800], [d + 0.1, 500]], 'exp')
  const env = g.gain(0)
  automate(env.gain, t, [[0, 0], [0.012, vel], [0.08, vel * 0.75], [d, vel * 0.7], [d + 0.09, 0]])
  mix.connect(lp)
  lp.connect(env)
  env.connect(dest)
}

/** Win: a quick "da-da-da-DAAA" pickup into a held Bb major chord, with a kick and a cymbal splash. */
export const winSting: Synth<CommonParams> = (s) => {
  const { g, t } = s
  const k = s.semis
  const bus = g.gain(0.55)
  bus.connect(s.out)
  brass(g, bus, t, hz(74, k), 0.09, 0.8)
  brass(g, bus, t + 0.11, hz(77, k), 0.09, 0.85)
  brass(g, bus, t + 0.22, hz(79, k), 0.08, 0.9)
  const tf = t + 0.34
  for (const [m, v] of [[82, 1], [77, 0.6], [74, 0.55], [70, 0.55], [58, 0.5]] as const) brass(g, bus, tf, hz(m, k), 0.95, v, 18)
  const kick = g.osc('sine', 150, tf, tf + 0.3)
  automate(kick.frequency, tf, [[0, 150], [0.08, 50]], 'exp')
  const kg = g.gain(0)
  perc(kg.gain, tf, 0.6, 0.002, 0.06)
  kick.connect(kg)
  kg.connect(bus)
  const n = g.noise('white', tf, tf + 1.4, s.rng)
  const hp = g.filter('highpass', 6000)
  const ng = g.gain(0)
  perc(ng.gain, tf, 0.12, 0.002, 0.45)
  n.connect(hp)
  hp.connect(ng)
  ng.connect(bus)
  return { end: tf + 1.45 }
}

/** Muted-brass "wah" note for the lose sting. */
function wah(g: Graph, dest: AudioNode, t: number, f: number, d: number, slow: boolean, vibCents: number, droop: number): void {
  const end = t + d + 0.1
  const fPts: Pts = droop ? [[0, f], [d - 0.35, f], [d, f * Math.pow(2, -droop / 12)]] : [[0, f], [d, f]]
  const a = g.osc('sawtooth', f, t, end)
  const b = g.osc('sawtooth', f, t, end)
  automate(a.frequency, t, fPts, 'exp')
  automate(b.frequency, t, fPts, 'exp')
  b.detune.value = -6
  if (vibCents > 0) {
    const lfo = g.osc('sine', 5.5, t, end)
    const vd = g.gain(0)
    automate(vd.gain, t, [[0, 0], [0.3, vibCents]])
    lfo.connect(vd)
    vd.connect(a.detune)
    vd.connect(b.detune)
  }
  const mix = g.gain(0.5)
  a.connect(mix)
  b.connect(mix)
  const bp = g.filter('bandpass', 500, 2.5)
  automate(bp.frequency, t, slow ? [[0, 450], [0.3, 1400], [d, 500]] : [[0, 500], [0.1, 1400], [0.28, 700]], 'exp')
  const make = g.gain(3)
  const env = g.gain(0)
  automate(env.gain, t, [[0, 0], [0.02, 1], [d - 0.06, 0.8], [d, 0]])
  mix.connect(bp)
  bp.connect(make)
  make.connect(env)
  env.connect(dest)
}

/** Lose: four descending "wah" notes, the last one wobbling and drooping, then a deflating "pffft". */
export const loseSting: Synth<CommonParams> = (s) => {
  const { g, t } = s
  const k = s.semis
  const bus = g.gain(0.6)
  bus.connect(s.out)
  wah(g, bus, t, hz(64, k), 0.3, false, 0, 0)
  wah(g, bus, t + 0.34, hz(63, k), 0.3, false, 0, 0)
  wah(g, bus, t + 0.68, hz(62, k), 0.3, false, 0, 0)
  wah(g, bus, t + 1.02, hz(61, k), 1, true, 40, 2)
  const td = t + 2
  const n = g.noise('pink', td, td + 0.6, s.rng)
  const bp = g.filter('bandpass', 700, 2)
  automate(bp.frequency, td, [[0, 700], [0.5, 300]], 'exp')
  const ng = g.gain(0)
  automate(ng.gain, td, [[0, 0], [0.05, 0.3], [0.5, 0]])
  n.connect(bp)
  bp.connect(ng)
  ng.connect(bus)
  return { end: td + 0.6 }
}
