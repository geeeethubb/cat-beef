// Cat vocalisations other than the la-wu: Mango's growl, reactions, the hurt yowl, spectators, the
// sleeper's purr, and the cat sounds that ride on the fight's contacts (hiss, spit, grumble, purr,
// startle). Each plays a real recording from the sample bank (synth/sampled.ts) once it is decoded;
// the formant voice core and the small graphs below are the fallback until then.
import { automate, memo, rand, rectifierCurve, st, tanhCurve, type Pts } from '../dsp.ts'
import { playJawClick } from './sfx.ts'
import { sampledCat, sampledCrowd, sampledGrowl, sampledHurt, sampledPurrLoop, sampledReact, type CatParams, type Who } from './sampled.ts'
import type { PanParams } from './sfx.ts'
import type { CommonParams, Synth, SynthCtx } from './types.ts'
import { voice, type VoiceSpec } from './voice.ts'

export type { CatParams } from './sampled.ts'

function toOut(s: SynthCtx, node: AudioNode, pan = 0): void {
  if (pan) {
    const p = s.g.pan(pan)
    node.connect(p.node)
    p.node.connect(s.out)
  } else node.connect(s.out)
}

export interface GrowlParams extends PanParams {}

/** Growl onset (linear gains): the envelope's bite at 12 ms, where it settles at 70 ms, and the rasp burst. */
export const GROWL_ONSET = { body: 0.66, settle: 0.5, rasp: 0.8 } as const
/** Mango's growl sits left of centre (equal-power pan). */
export const GROWL_PAN = -0.25

/**
 * Mango's held growl: two slightly detuned saws at 70→96 Hz (the charge builds over 400 ms), irregular
 * AM flutter at 23 and 31 Hz, tanh drive for audible upper harmonics on phone speakers, breath hiss,
 * and an /ə/-/o/ formant set. Release drops the pitch as it fades.
 */
export const growl: Synth<GrowlParams> = (s, p) => {
  const rec = sampledGrowl(s, p.pan ?? GROWL_PAN, GROWL_ONSET)
  if (rec) return rec
  const { g, t, ctx } = s
  const k = st(s.semis)
  const fPts: Pts = [[0, 70 * k], [0.4, 96 * k]]
  const a = g.osc('sawtooth', 70 * k, t, Infinity)
  const b = g.osc('sawtooth', 70 * k, t, Infinity)
  automate(a.frequency, t, fPts, 'exp')
  automate(b.frequency, t, fPts.map(([x, v]) => [x, v * 1.007] as const), 'exp')
  const wander = g.osc('sine', 0.7, t, Infinity)
  const wd = g.gain(45)
  wander.connect(wd)
  wd.connect(a.detune)
  wd.connect(b.detune)
  const src = g.gain(0.5)
  a.connect(src)
  b.connect(src)
  const am = g.gain(0.55)
  for (const [hz, depth] of [[23, 0.3], [31.3, 0.15]] as const) {
    const l = g.osc('sine', hz, t, Infinity)
    const d = g.gain(depth)
    l.connect(d)
    d.connect(am.gain)
  }
  src.connect(am)
  const pre = g.gain(3 / 4)
  const sh = g.shaper(tanhCurve(ctx, 4))
  const post = g.gain(1 / Math.tanh(3))
  am.connect(pre)
  pre.connect(sh)
  sh.connect(post)
  const n = g.noise('pink', t, Infinity, s.rng)
  const nbp = g.filter('bandpass', 900, 0.8)
  const ng = g.gain(0.22)
  n.connect(nbp)
  nbp.connect(ng)
  const fin = g.gain(1)
  post.connect(fin)
  ng.connect(fin)
  const sum = g.gain(1)
  const forms: Array<[Pts, number, number]> = [
    [[[0, 450], [0.4, 580]], 3, 1],
    [[[0, 1250], [0.4, 1300]], 4, -0.6],
    [[[0, 2500], [0.4, 2600]], 5, 0.25],
  ]
  for (const [fp, q, gain] of forms) {
    const bp = g.filter('bandpass', fp[0]![1], q)
    automate(bp.frequency, t, fp, 'exp')
    const gk = g.gain(gain)
    fin.connect(bp)
    bp.connect(gk)
    gk.connect(sum)
  }
  const body = g.filter('lowpass', 400, 0)
  const bodyG = g.gain(0.5)
  fin.connect(body)
  body.connect(bodyG)
  bodyG.connect(sum)
  const env = g.gain(0)
  // The press bites at once: up to GROWL_ONSET.body in 12 ms so a phone speaker plays it on the press (the old
  // 80 ms ramp left the first 50 ms some 20 dB under the la-wu), a short settle, then the build to the charge.
  automate(env.gain, t, [[0, 0], [0.012, GROWL_ONSET.body], [0.07, GROWL_ONSET.settle], [0.4, 1], [0.6, 0.92]])
  sum.connect(env)
  const outG = g.gain(1)
  env.connect(outG)
  // Onset rasp: a 90 ms burst of breath noise around 1.5 kHz (the band a phone speaker carries), the "grr" of
  // the first instant. Short and under the la-wu, so the chew stays readable through it.
  const rn = g.noise('white', t, t + 0.1, s.rng)
  const rbp = g.filter('bandpass', 1500, 1.2)
  const rg = g.gain(0)
  automate(rg.gain, t, [[0, 0], [0.004, GROWL_ONSET.rasp], [0.035, GROWL_ONSET.rasp * 0.45], [0.09, 0]])
  rn.connect(rbp)
  rbp.connect(rg)
  rg.connect(outG)
  toOut(s, outG, p.pan ?? GROWL_PAN)
  return {
    end: Infinity,
    release: (at) => {
      outG.gain.setValueAtTime(1, at)
      outG.gain.linearRampToValueAtTime(0, at + 0.08)
      a.detune.setTargetAtTime(-300, at, 0.03)
      b.detune.setTargetAtTime(-300, at, 0.03)
      return at + 0.09
    },
  }
}

export type ReactVariant = 'mrrp' | 'mek' | 'mrr' | 'mrrow'
export const REACT_VARIANTS: readonly ReactVariant[] = ['mrrp', 'mek', 'mrr']

export interface ReactParams extends PanParams {
  /** Default: a random small reaction that never repeats the previous one. `mrrow` is the big one. */
  variant?: ReactVariant
}

const CASH_NASAL = { f: 2150, q: 2.2, db: -8 }

function reactSpec(v: ReactVariant, k: number): VoiceSpec {
  switch (v) {
    case 'mrrp':
      return {
        dur: 0.16,
        f0: [[0, 430 * k], [0.06, 470 * k], [0.16, 690 * k]],
        formants: [
          [[0, 380], [0.07, 500], [0.13, 900], [0.16, 760]],
          [[0, 1100], [0.08, 1300], [0.16, 1700]],
          [[0, 2900], [0.16, 3200]],
        ],
        fgain: [1, -0.6, 0.25],
        amp: [[0, 0], [0.01, 0.5], [0.06, 0.7], [0.12, 1], [0.145, 0.7], [0.16, 0]],
        rough: [[0, 0.9], [0.08, 0.7], [0.11, 0.1], [0.16, 0]],
        roughHz: 27,
        tilt: [[0, 1500], [0.12, 4500], [0.16, 3000]],
        breath: [[0, 0.15], [0.16, 0.1]],
        jitterCents: 12,
        level: 0.5,
        direct: 0.1,
        nasal: CASH_NASAL,
      }
    case 'mek':
      return {
        dur: 0.1,
        f0: [[0, 620 * k], [0.03, 820 * k], [0.1, 640 * k]],
        formants: [
          [[0, 450], [0.03, 850], [0.1, 600]],
          [[0, 1700], [0.03, 2100], [0.1, 1900]],
          [[0, 3300], [0.1, 3300]],
        ],
        fgain: [1, -0.7, 0.35],
        amp: [[0, 0], [0.008, 1], [0.07, 0.6], [0.1, 0]],
        tilt: [[0, 5000], [0.1, 3000]],
        breath: [[0, 0.2], [0.1, 0.2]],
        jitterCents: 10,
        level: 0.42,
        direct: 0.1,
        nasal: CASH_NASAL,
      }
    case 'mrr':
      return {
        dur: 0.24,
        f0: [[0, 360 * k], [0.12, 340 * k], [0.24, 300 * k]],
        formants: [
          [[0, 420], [0.1, 560], [0.24, 450]],
          [[0, 1050], [0.24, 1150]],
          [[0, 2700], [0.24, 2700]],
        ],
        fgain: [1, -0.5, 0.15],
        amp: [[0, 0], [0.03, 0.8], [0.18, 0.7], [0.24, 0]],
        rough: [[0, 0.85], [0.24, 0.85]],
        roughHz: 30,
        lip: [[0, 2500], [0.24, 2200]],
        sub: 0.2,
        drive: 1.5,
        jitterCents: 12,
        level: 0.5,
        direct: 0.12,
      }
    case 'mrrow':
      return {
        dur: 0.42,
        f0: [[0, 420 * k], [0.07, 460 * k], [0.16, 760 * k], [0.28, 700 * k], [0.42, 420 * k]],
        formants: [
          [[0, 380], [0.08, 520], [0.17, 1150], [0.3, 900], [0.42, 450]],
          [[0, 1100], [0.17, 1700], [0.3, 1300], [0.42, 900]],
          [[0, 2900], [0.17, 3400], [0.42, 2800]],
        ],
        fgain: [1, -0.65, 0.3],
        amp: [[0, 0], [0.02, 0.5], [0.08, 0.6], [0.18, 1], [0.32, 0.8], [0.42, 0]],
        rough: [[0, 0.8], [0.09, 0.5], [0.16, 0.25], [0.32, 0.35], [0.42, 0.5]],
        roughHz: 29,
        sub: 0.3,
        drive: 2,
        vibHz: 6.5,
        vibCents: 30,
        jitterCents: 15,
        tilt: [[0, 1800], [0.18, 6000], [0.42, 2500]],
        breath: [[0, 0.2], [0.2, 0.15], [0.42, 0.3]],
        level: 0.6,
        direct: 0.1,
        nasal: CASH_NASAL,
      }
  }
}

/** The jaw's click after Cash's "mek!" (playJawClick intensity). */
const JAW_CLICK_MEK = 0.3

/** Cash's short reaction to a slap ("mrrp!", "mek!", "mrr..."); `mrrow` for the finisher. */
export const cashReact: Synth<ReactParams> = (s, p) => {
  let v = p.variant
  if (!v) {
    // Never the same small reaction twice in a row (per context, so offline renders stay deterministic).
    const last = memo(s.ctx, 'react:last', () => ({ v: '' as string }))
    const pool = REACT_VARIANTS.filter((x) => x !== last.v)
    v = pool[Math.floor(s.rng() * pool.length)] ?? 'mrrp'
    last.v = v
  }
  const pan = p.pan ?? 0.25
  const rec = sampledReact(s, v, pan)
  if (rec) {
    // "mek!" and the jaw snaps shut as the squeak ends: a dry click, not a wet gum smack (V3: no wet mouth sounds)
    const end = v === 'mek' ? Math.max(rec.end, playJawClick(s, rec.end - 0.02, JAW_CLICK_MEK, pan)) : rec.end
    return { end }
  }
  const spec = reactSpec(v, st(s.semis))
  let end = voice(s.g, s.out, s.t, { ...spec, pan }, s.rng)
  if (v === 'mek') end = Math.max(end, playJawClick(s, s.t + 0.085, JAW_CLICK_MEK, pan))
  return { end }
}

/** Mango is struck: "mrrOW" — a rough low onset leaping into a pained, wobbling yowl. */
export const mangoHurt: Synth<PanParams> = (s, p) => {
  const rec = sampledHurt(s, p.pan ?? -0.25)
  if (rec) return rec
  const k = st(s.semis)
  const spec: VoiceSpec = {
    dur: 0.46,
    f0: [[0, 300 * k], [0.07, 330 * k], [0.12, 560 * k], [0.22, 640 * k], [0.34, 520 * k], [0.46, 340 * k]],
    formants: [
      [[0, 360], [0.08, 450], [0.14, 950], [0.26, 880], [0.36, 600], [0.46, 420]],
      [[0, 950], [0.14, 1450], [0.26, 1250], [0.46, 850]],
      [[0, 2600], [0.14, 3000], [0.46, 2500]],
    ],
    fgain: [1, -0.6, 0.22],
    q: [4.5, 6.5, 8],
    amp: [[0, 0], [0.02, 0.45], [0.09, 0.55], [0.15, 1], [0.3, 0.85], [0.46, 0]],
    rough: [[0, 0.85], [0.1, 0.7], [0.14, 0.2], [0.3, 0.25], [0.46, 0.4]],
    roughHz: 29,
    sub: 0.25,
    drive: 1.8,
    vibHz: 7.5,
    vibCents: 35,
    jitterCents: 14,
    tilt: [[0, 1500], [0.15, 5000], [0.46, 2000]],
    lip: [[0, 2000], [0.15, 5000], [0.36, 3000], [0.46, 1400]],
    breath: [[0, 0.25], [0.15, 0.18], [0.46, 0.3]],
    level: 0.62,
    direct: 0.1,
    nasal: { f: 1900, q: 2, db: -6 },
    pan: p.pan ?? -0.25,
  }
  return { end: voice(s.g, s.out, s.t, spec, s.rng) }
}

/** The four sidewalk spectators (layout.json): rough stereo positions and voice pitches. */
const SPECTATORS = [
  { pan: -0.55, f: 420 },
  { pan: -0.8, f: 360 },
  { pan: 0.6, f: 500 },
  { pan: -0.3, f: 455 },
] as const

/** Several quiet cat voices going "ooooh". */
export const spectatorOoh: Synth<CommonParams> = (s) => {
  const rec = sampledCrowd(s, SPECTATORS)
  if (rec) return rec
  const k = st(s.semis)
  let end = s.t
  for (const who of SPECTATORS) {
    const t0 = s.t + s.rng() * 0.14
    const d = 0.65 + s.rng() * 0.3
    const b = who.f * k * (1 + (s.rng() - 0.5) * 0.06)
    const spec: VoiceSpec = {
      dur: d,
      f0: [[0, b * 0.92], [0.35 * d, b * 1.06], [d, b * 0.86]],
      formants: [
        [[0, 400], [0.4 * d, 560], [d, 420]],
        [[0, 800], [0.4 * d, 1000], [d, 820]],
        [[0, 2600], [d, 2500]],
      ],
      fgain: [1, -0.4, 0.08],
      q: [4, 6, 8],
      amp: [[0, 0], [0.25 * d, 1], [0.7 * d, 0.7], [d, 0]],
      breath: [[0, 0.4], [d, 0.4]],
      vibHz: 5 + s.rng(),
      vibCents: 25,
      jitterCents: 10,
      lip: [[0, 1800], [0.4 * d, 2400], [d, 1600]],
      level: 0.16,
      direct: 0.1,
      pan: who.pan,
    }
    end = Math.max(end, voice(s.g, s.out, t0, spec, s.rng))
  }
  return { end }
}

/**
 * The sleeper's soft purr-snore, looping until stopped. A 3.4 s breath LFO is half-wave rectified into
 * an inhale envelope (purring snore: brown noise + 48 Hz buzz with 23 Hz flutter) and an exhale
 * envelope (a soft "pfff" with a faint whistle).
 */
export const sleeperSnore: Synth<PanParams> = (s, p) => {
  const rec = sampledPurrLoop(s, p.pan ?? 0)
  if (rec) return rec
  const { g, t, ctx } = s
  const breathe = g.osc('sine', 1 / 3.4, t, Infinity)
  const rectIn = g.shaper(rectifierCurve(ctx, 1.6), 'none')
  breathe.connect(rectIn)
  const inv = g.gain(-1)
  breathe.connect(inv)
  const rectEx = g.shaper(rectifierCurve(ctx, 1.6), 'none')
  inv.connect(rectEx)

  const purr = g.gain(1)
  const n = g.noise('brown', t, Infinity, s.rng)
  const bp = g.filter('bandpass', 320, 1.5)
  const ng = g.gain(0.8)
  n.connect(bp)
  bp.connect(ng)
  ng.connect(purr)
  const buzz = g.osc('sawtooth', 48 * st(s.semis), t, Infinity)
  const blp = g.filter('lowpass', 500, 0)
  const bg = g.gain(0.3)
  buzz.connect(blp)
  blp.connect(bg)
  bg.connect(purr)
  const am = g.gain(0.6)
  const flutter = g.osc('sine', 23, t, Infinity)
  const fd = g.gain(0.4)
  flutter.connect(fd)
  fd.connect(am.gain)
  purr.connect(am)
  const inG = g.gain(0)
  rectIn.connect(inG.gain)
  am.connect(inG)

  const exG = g.gain(0)
  rectEx.connect(exG.gain)
  const n2 = g.noise('pink', t, Infinity, s.rng)
  const bp2 = g.filter('bandpass', 1100, 1.2)
  const n2g = g.gain(0.5)
  n2.connect(bp2)
  bp2.connect(n2g)
  n2g.connect(exG)
  const whistle = g.osc('sine', 1250 * rand(s.rng, 0.97, 1.03), t, Infinity)
  const wg = g.gain(0.03)
  whistle.connect(wg)
  wg.connect(exG)

  const outG = g.gain(0)
  outG.gain.setValueAtTime(0, t)
  outG.gain.linearRampToValueAtTime(1, t + 0.8)
  inG.connect(outG)
  const exLevel = g.gain(0.6)
  exG.connect(exLevel)
  exLevel.connect(outG)
  toOut(s, outG, p.pan ?? 0)
  return {
    end: Infinity,
    release: (at) => {
      outG.gain.cancelScheduledValues(at)
      outG.gain.setTargetAtTime(0, at, 0.15)
      return at + 0.8
    },
  }
}

// ── cat sounds on the fight's contacts (cues.ts catHiss … catStartle; layers.ts puts them on cues) ──

/** Fallback hiss: air through bared teeth, a band of noise that swells, holds and dies. */
function hissNoise(s: SynthCtx, pan: number, d: number, attack: number, level: number): number {
  const { g, t } = s
  const n = g.noise('white', t, t + d + 0.02, s.rng)
  const hp = g.filter('highpass', 2400, 0.7)
  const bp = g.filter('peaking', 5200, 1, 6)
  const env = g.gain(0)
  automate(env.gain, t, [[0, 0], [attack, level], [d * 0.55, level * 0.8], [d, 0]])
  n.connect(hp)
  hp.connect(bp)
  bp.connect(env)
  toOut(s, env, pan)
  return t + d
}

/**
 * Whose voice each cat cue is when a call names no cat (`who`). The registry counts these cues' cooldown and
 * voice limit per cat (cues.ts `perCat`), so one cat never silences the other.
 */
export const CAT_VOICE = { catHiss: 'cash', catSpit: 'cash', catGrumble: 'mango', catPurr: 'mango', catStartle: 'mango' } as const satisfies Record<string, Who>

/** A cat hisses (default Cash: his cheap shot). */
export const catHiss: Synth<CatParams> = (s, p) => sampledCat('hiss', s, p, CAT_VOICE.catHiss) ?? { end: hissNoise(s, p.pan ?? 0.25, 0.7, 0.03, 0.22) }

/** A cat spits ("pssht!"), the explosive start of a hiss on a strike (default Cash). */
export const catSpit: Synth<CatParams> = (s, p) => sampledCat('spit', s, p, CAT_VOICE.catSpit) ?? { end: hissNoise(s, p.pan ?? 0.25, 0.16, 0.003, 0.35) }

/** A short frustrated growl (default Mango: his bap blocked; Cash's when his guard comes up). */
export const catGrumble: Synth<CatParams> = (s, p) => {
  const rec = sampledCat('grumble', s, p, CAT_VOICE.catGrumble)
  if (rec) return rec
  const who = p.who ?? CAT_VOICE.catGrumble
  const spec = reactSpec('mrr', st(s.semis + (who === 'cash' ? -4 : 0)))
  return { end: voice(s.g, s.out, s.t, { ...spec, pan: p.pan ?? (who === 'cash' ? 0.25 : -0.25) }, s.rng) }
}

/** A smug purr swelling and fading (default Mango: the victory). */
export const catPurr: Synth<CatParams> = (s, p) => {
  const rec = sampledCat('purr', s, p, CAT_VOICE.catPurr)
  if (rec) return rec
  const r = sleeperSnore(s, { pan: p.pan ?? -0.25 })
  const end = r.release?.(s.t + 1.1) ?? s.t + 1.1
  s.g.stop(end + 0.05)
  return { end }
}

/** A startled chirp ("mrrp?!"; default Mango: the car alarm). */
export const catStartle: Synth<CatParams> = (s, p) => {
  const rec = sampledCat('startle', s, p, CAT_VOICE.catStartle)
  if (rec) return rec
  const who = p.who ?? CAT_VOICE.catStartle
  const spec = reactSpec('mrrp', st(s.semis + (who === 'cash' ? 0 : 3)))
  return { end: voice(s.g, s.out, s.t, { ...spec, pan: p.pan ?? (who === 'cash' ? 0.25 : -0.25) }, s.rng) }
}
