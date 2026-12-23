// V2 voices. Cash's chew phrase: one whole recorded yowl at its native speed and pitch (phrasebank.ts), nothing
// laid on it: no syllable cuts, no glides, no gum smack. Mango's taunt: a short low grumble from the bank. And the
// clack: the beginner mode's blocked bap, paw meeting paw, a hollow woody knock (synthesized, no recording).
//
// The creature voices play nothing without their recording (the engine gates them: cues.ts `needs`): the jaw still
// follows the phrase's annotations, so the visual cue stays, and no synthesized creature takes over.
import { clamp, dbToGain, st } from '../dsp.ts'
import { phraseBank, phraseTake, takeRegion } from '../phrasebank.ts'
import { sampleBank } from '../samples.ts'
import { pickClip, playClip, presence } from './sampled.ts'
import type { CommonParams, Synth } from './types.ts'

export interface PhraseParams extends CommonParams {
  /** Take index in PHRASES.takes. */
  take?: number
  /** Play this long (ms) and fade out over `fadeMs` before it ends; default: the whole take. */
  durMs?: number
  fadeMs?: number
  /**
   * Playback rate: 1 in play. The instant replay passes its slow motion (tuning flow.replaySpeed): the take plays
   * that much slower and lower, so the jaw, which reads the take on sim time, stays on it.
   */
  rate?: number
  /** Join the take this far (ms of the take) past its onset: a phrase already sounding when a silent catch-up lands. */
  fromMs?: number
  pan?: number
}

/** Cash sits right of centre, as his la-wu did. */
export const PHRASE_PAN = 0.22

/**
 * Cash's chew: one whole yowl from its onset, at rate 1 (the replay: its slow motion). A planned fade is a
 * raised-cosine (click-free); a take joined mid-way fades in over 30 ms.
 */
export const cashPhrase: Synth<PhraseParams> = (s, p) => {
  const b = phraseBank()
  if (!b) return { end: s.t }
  const i = clamp(Math.round(p.take ?? 0), 0, 1e6)
  const take = phraseTake(i)
  const r = takeRegion(b, i)
  const rate = clamp(p.rate ?? 1, 0.25, 2)
  // take seconds: where it stops, where it starts, how much plays
  const stop = Math.min(r.dur, Math.max(0.03, (p.durMs ?? r.dur * 1000) / 1000))
  const from = clamp((p.fromMs ?? 0) / 1000, 0, stop - 0.03)
  const len = stop - from
  const wall = len / rate
  s.note?.({ take: take.id, rate, src: 'recorded' })
  const src = s.g.region(b.buffer, s.t, r.offset + from, len, rate)
  const gn = s.g.gain(0)
  gn.gain.setValueAtTime(0, s.t)
  gn.gain.linearRampToValueAtTime(1, s.t + (from > 0 ? Math.min(0.03, wall / 3) : 0.004))
  const end = s.t + wall
  // planned lengths are whole ms (pattern.ts): a stop within 1 ms of the take's end is the whole take, ending on its own
  if (stop < r.dur - 1e-3) {
    const f = Math.min(wall / 2, Math.max(0.02, (p.fadeMs ?? 60) / 1000) / rate)
    gn.gain.setValueCurveAtTime(FADE, end - f, f)
  } else {
    gn.gain.setValueAtTime(1, end - 0.008)
    gn.gain.linearRampToValueAtTime(0, end)
  }
  src.connect(gn)
  const pn = s.g.pan(p.pan ?? PHRASE_PAN)
  gn.connect(pn.node)
  pn.node.connect(s.out)
  // cut early (a bap, a flinch, the bell): a 25 ms fade, never a click
  return { end, cut: 0.025 }
}

const FADE = ((): Float32Array<ArrayBuffer> => {
  const n = 33
  const c = new Float32Array(n)
  for (let k = 0; k < n; k++) c[k] = 0.5 + 0.5 * Math.cos((Math.PI * k) / (n - 1))
  return c
})()

export interface TauntParams extends CommonParams {
  durMs?: number
  pan?: number
}

/** Mango's taunt: the first `durMs` of one of his short frustrated growls, 3 st lower, faded out (leaves Cash room). */
export const mangoTaunt: Synth<TauntParams> = (s, p) => {
  const b = sampleBank()
  if (!b) return { end: s.t }
  const len = clamp((p.durMs ?? 320) / 1000, 0.12, 0.5)
  const clip = pickClip(s.ctx, 'taunt.mango', 'mango.grumble', s.rng)
  const pres = presence(s)
  const pn = s.g.pan(p.pan ?? -0.25)
  pres.output.connect(pn.node)
  pn.node.connect(s.out)
  const rate = st(TAUNT_SEMIS + s.semis)
  const v = playClip(s, b, { clip, at: s.t, len: len * rate, rate, gain: dbToGain(-1), dest: pres.input, fadeIn: 0.008, fadeOut: 0.09 })
  return { end: v.end, cut: 0.03 }
}

/** Mango's taunt pitch (st): lower than his blocked-bap grumble, under Cash's yowl. */
export const TAUNT_SEMIS = -3

export interface ClackParams extends CommonParams {
  pan?: number
}

/**
 * The clack (beginner mode's blocked bap): paw meets paw, a hollow woody knock. Three damped modes of a hollow
 * block (a 720 Hz cavity, 1.62 and 2.95 kHz shell modes, 40 / 18 / 9 ms), a 1 ms tap of band-limited noise on the
 * contact and a soft 170 Hz pad thump. No skin burst and no fur, so it never reads as a slap on a cheek; it is
 * short (gone by 0.12 s), pitched and dry.
 */
export const clack: Synth<ClackParams> = (s, p) => {
  const { g, t } = s
  const k = st(s.semis)
  const bus = g.gain(1)
  const pn = g.pan(p.pan ?? 0.12)
  bus.connect(pn.node)
  pn.node.connect(s.out)
  for (const [hz, tau, peak] of CLACK_MODES) {
    const o = g.osc('sine', hz * k, t, t + 0.16)
    const gg = g.gain(0)
    gg.gain.setValueAtTime(0, t)
    gg.gain.linearRampToValueAtTime(peak, t + 0.0012)
    gg.gain.setTargetAtTime(0, t + 0.0012, tau)
    o.connect(gg)
    gg.connect(bus)
  }
  const n = g.noise('white', t, t + 0.012, s.rng)
  const bp = g.filter('bandpass', 2400 * k, 1.1)
  const ng = g.gain(0)
  ng.gain.setValueAtTime(0, t)
  ng.gain.linearRampToValueAtTime(0.5, t + 0.0005)
  ng.gain.setTargetAtTime(0, t + 0.0005, 0.0012)
  n.connect(bp)
  bp.connect(ng)
  ng.connect(bus)
  const th = g.osc('sine', 170 * k, t, t + 0.08)
  const tg = g.gain(0)
  tg.gain.setValueAtTime(0, t)
  tg.gain.linearRampToValueAtTime(0.22, t + 0.002)
  tg.gain.setTargetAtTime(0, t + 0.002, 0.014)
  th.connect(tg)
  tg.connect(bus)
  return { end: t + 0.16 }
}

/** The clack's modes: [Hz, decay time constant s, peak]. */
export const CLACK_MODES: ReadonlyArray<readonly [number, number, number]> = [
  [720, 0.04, 0.55],
  [1620, 0.018, 0.32],
  [2950, 0.009, 0.18],
]
