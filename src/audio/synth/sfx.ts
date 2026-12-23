// Combat and UI effects. Anticipation (windup), decision (duck swish), contact (slap, struck, finisher)
// and recovery (collar ticks, reactions) each get a distinct timbre so they read with eyes closed.
import { automate, perc, st, tanhCurve, type Pts } from '../dsp.ts'
import { PAW, boxCrashBuffer, collarBuffer, crackBuffer, jingleBuffer, pawBuffer, slapBuffer, struckBuffer } from './procedural.ts'
import type { CommonParams, Synth, SynthCtx } from './types.ts'
import { audio as tuning } from '../../tuning.ts'

export interface PanParams extends CommonParams {
  /** Stereo position −1..1 (default per cue: Mango left, Cash right). */
  pan?: number
}

export interface SlapParams extends PanParams {
  /** Counter tap number: the second slap is a touch higher and harder. */
  n?: 1 | 2
}

function toOut(s: SynthCtx, node: AudioNode, pan = 0): void {
  if (pan) {
    const p = s.g.pan(pan)
    node.connect(p.node)
    p.node.connect(s.out)
  } else node.connect(s.out)
}

/** Panner whose position follows keyframes (static on the old-WebKit fallback). Returns its input. */
function panSweep(s: SynthCtx, pts: Pts): AudioNode {
  const p = s.g.pan(pts[0]?.[1] ?? 0)
  if (p.pan) automate(p.pan, s.t, pts)
  p.node.connect(s.out)
  return p.node
}

function oneShot(s: SynthCtx, buf: AudioBuffer, at: number, rate: number, gain: number, dest: AudioNode): number {
  const src = s.g.buffer(buf, at, rate)
  const g = s.g.gain(gain)
  src.connect(g)
  g.connect(dest)
  return at + buf.duration / rate
}

/** Filtered noise band with frequency and gain keyframes. */
function band(
  s: SynthCtx,
  dest: AudioNode,
  kind: 'white' | 'pink' | 'brown',
  type: BiquadFilterType,
  q: number,
  freq: Pts,
  amp: Pts,
  t0 = s.t,
): void {
  const end = t0 + (amp[amp.length - 1]?.[0] ?? 0.5) + 0.05
  const n = s.g.noise(kind, t0, end, s.rng)
  const f = s.g.filter(type, freq[0]?.[1] ?? 1000, q)
  automate(f.frequency, t0, freq, 'exp')
  const g = s.g.gain(0)
  automate(g.gain, t0, amp)
  n.connect(f)
  f.connect(g)
  g.connect(dest)
}

/** Cash's paw whiffing past Mango's head (right to left). */
export const swipeWhoosh: Synth<PanParams> = (s, p) => {
  const k = st(s.semis)
  const d = 0.3
  // `pan` is the side the paw swings from (default Cash's, on the right); it sweeps to the other side
  const from = p.pan ?? 0.45
  const out = panSweep(s, [[0, from], [d, -from]])
  band(s, out, 'pink', 'bandpass', 1.4, [[0, 380 * k], [0.14, 1500 * k], [d, 520 * k]], [[0, 0], [0.13, 0.9], [0.2, 0.35], [d, 0]])
  band(s, out, 'brown', 'lowpass', 0.7, [[0, 420], [d, 380]], [[0, 0], [0.12, 0.6], [0.22, 0.2], [d, 0]])
  return { end: s.t + d + 0.06 }
}

/** Mango ducks: a quick airy "zip" with a small falling chirp. */
export const duckSwish: Synth<PanParams> = (s, p) => {
  const k = st(s.semis)
  const d = 0.16
  const out = s.g.gain(1)
  toOut(s, out, p.pan ?? -0.3)
  const hp = s.g.filter('highpass', 1200)
  hp.connect(out)
  band(s, hp, 'white', 'bandpass', 1.1, [[0, 3400 * k], [0.12, 1300 * k]], [[0, 0], [0.018, 1], [0.05, 0.5], [d, 0]])
  const zip = s.g.osc('sine', 1100 * k, s.t, s.t + d)
  automate(zip.frequency, s.t, [[0, 1100 * k], [0.07, 520 * k]], 'exp')
  const zg = s.g.gain(0)
  perc(zg.gain, s.t, 0.12, 0.004, 0.025)
  zip.connect(zg)
  zg.connect(out)
  return { end: s.t + d + 0.06 }
}

/** A press's own small variation: ± `tuning.pad.varyDb` of level and ± `varyBand` of its band (seeded per play). */
function pressVary(s: SynthCtx): { level: number; band: number } {
  const P = tuning.pad
  return { level: Math.pow(10, ((s.rng() * 2 - 1) * P.varyDb) / 20), band: 1 + (s.rng() * 2 - 1) * P.varyBand }
}

/**
 * V3: the DUCK pad's own sound, on every press at the press (`padDuck`), under whatever the duck then does (the paw
 * sailing over him, the dizzy whistle): Mango's coat brushing down as he flattens. A pink "ffff" whose band falls
 * 2.3 → 0.75 kHz in 90 ms (the body going down) with an airy top, five dry fur flicks in its first 50 ms and a soft
 * "thup" as his chest meets the hood. 8 ms in, so it starts at once without a click; 0.12 s.
 */
export const padDuck: Synth<PanParams> = (s, p) => {
  const k = st(s.semis)
  const v = pressVary(s)
  const f = k * v.band
  const d = 0.12
  const out = s.g.gain(v.level)
  toOut(s, out, p.pan ?? -0.3)
  band(s, out, 'pink', 'bandpass', 0.8, [[0, 2300 * f], [0.09, 750 * f]], [[0, 0], [0.008, 1], [0.04, 0.45], [d, 0]])
  band(s, out, 'white', 'bandpass', 1.2, [[0, 4800 * f], [0.06, 2600 * f]], [[0, 0], [0.006, 0.3], [0.03, 0.1], [0.07, 0]])
  for (let i = 0; i < 5; i++) {
    const at = s.t + 0.004 + 0.045 * s.rng()
    const a = 0.2 + 0.2 * s.rng()
    band(s, out, 'white', 'bandpass', 1.5, [[0, (3000 + 3000 * s.rng()) * f]], [[0, 0], [0.0008, a], [0.003, a * 0.2], [0.006, 0]], at)
  }
  const th = s.g.osc('sine', 190 * k, s.t + 0.02, s.t + d)
  automate(th.frequency, s.t + 0.02, [[0, 190 * k], [0.05, 120 * k]], 'exp')
  const tg = s.g.gain(0)
  perc(tg.gain, s.t + 0.02, 0.16, 0.004, 0.03)
  th.connect(tg)
  tg.connect(out)
  return { end: s.t + d + 0.05 }
}

/**
 * V3: the BAP pad's own sound, on every press at the press (`padBap`), under the hit, the clack or the whiff that
 * follows: the paw whipping out toward Cash. A bright swish whose band rises 1.7 → 4.4 kHz in 55 ms, a pink body
 * under it, and a tiny dry tick as the pad leaves (the press itself, felt), panned from Mango toward Cash; 0.09 s.
 */
export const padBap: Synth<PanParams> = (s, p) => {
  const k = st(s.semis)
  const v = pressVary(s)
  const f = k * v.band
  const d = 0.09
  const from = p.pan ?? -0.2
  const out = s.g.gain(v.level)
  out.connect(panSweep(s, [[0, from], [d, from + 0.45]]))
  band(s, out, 'white', 'bandpass', 1.3, [[0, 1700 * f], [0.055, 4400 * f]], [[0, 0], [0.005, 1], [0.03, 0.5], [d, 0]])
  band(s, out, 'pink', 'bandpass', 1.0, [[0, 900 * f], [0.05, 1600 * f]], [[0, 0], [0.006, 0.5], [0.025, 0.2], [0.06, 0]])
  const tk = s.g.osc('sine', 1350 * k, s.t, s.t + 0.03)
  const tg = s.g.gain(0)
  perc(tg.gain, s.t, 0.1, 0.0006, 0.005)
  tk.connect(tg)
  tg.connect(out)
  return { end: s.t + d + 0.05 }
}

/**
 * V3: a dry jaw click at `at` (context s) into this voice: teeth meeting. A short woody knock (two damped modes, 1.9 and
 * 3.1 kHz, tau 6 / 3 ms) on a 1 ms dry tap: no saliva, no lip pop, nothing wet (V3 PROMPTS: "Do not add wet mouth
 * samples"; SOUND.md: the chewing can look like gum without sounding wet). `intensity` 0-1 scales it. Returns its end.
 */
export function playJawClick(s: SynthCtx, at: number, intensity: number, pan: number): number {
  const k = st(s.semis)
  const out = s.g.gain(Math.max(0.05, Math.min(1, intensity)))
  toOut(s, out, pan)
  for (const [hz, tau, amp] of [[1900, 0.006, 0.5], [3100, 0.003, 0.3]] as const) {
    const o = s.g.osc('sine', hz * k, at, at + 0.04)
    const g = s.g.gain(0)
    perc(g.gain, at, amp, 0.0008, tau)
    o.connect(g)
    g.connect(out)
  }
  band(s, out, 'white', 'bandpass', 1.4, [[0, 2600 * k]], [[0, 0], [0.0008, 0.6], [0.004, 0.1], [0.008, 0]], at)
  return at + 0.05
}

/**
 * The `smack` cue (the deli bag's bites in the loss gag, ending.ts): the dry jaw click, no longer the wet gum smack.
 * The V1 la-wu chain (`?chew=A`) keeps its own smack inside its synth, for the comparison.
 */
export const jawClick: Synth<PanParams & { intensity?: number }> = (s, p) => ({ end: playJawClick(s, s.t, p.intensity ?? 0.6, p.pan ?? 0.3) })

/** Counter slap on Cash's cheek: one dry tap. */
export const slap: Synth<SlapParams> = (s, p) => {
  const two = p.n === 2
  const dest = s.g.gain(1)
  toOut(s, dest, p.pan ?? 0.2)
  const end = oneShot(s, slapBuffer(s.ctx, Math.floor(s.rng() * 4)), s.t, st(s.semis + (two ? 1.5 : 0)), two ? 1 : 0.92, dest)
  return { end }
}

/**
 * Mango's paw landing: the bap's hit and the counter slaps (`pawBuffer`: the tap's crack with a dense body, so the
 * limiter leaves it its level). The second tap is a touch higher and harder. Nearer the middle than Cash's side
 * (0.1, not the tap's 0.2): the limiter reads the louder channel, so a hard-panned hit buys less level.
 */
export const pawSlap: Synth<SlapParams> = (s, p) => {
  const two = p.n === 2
  const dest = s.g.gain(1)
  toOut(s, dest, p.pan ?? 0.1)
  const end = oneShot(s, pawBuffer(s.ctx, Math.floor(s.rng() * PAW.variants)), s.t, st(s.semis + (two ? 1.5 : 0)), two ? 1 : 0.92, dest)
  return { end }
}

/** Mango's gold chain settling, 80–150 ms after a slap. */
export const collarTick: Synth<PanParams> = (s, p) => {
  const dest = s.g.gain(1)
  toOut(s, dest, p.pan ?? -0.3)
  return { end: oneShot(s, collarBuffer(s.ctx, Math.floor(s.rng() * 6)), s.t, st(s.semis), 1, dest) }
}

/** Cash's paw landing on Mango. */
export const struck: Synth<PanParams> = (s, p) => {
  const dest = s.g.gain(1)
  toOut(s, dest, p.pan ?? -0.2)
  const end = oneShot(s, struckBuffer(s.ctx, Math.floor(s.rng() * 3)), s.t, st(s.semis), 1, dest)
  // A short fur rustle as Mango's head snaps back.
  band(s, dest, 'pink', 'bandpass', 0.9, [[0, 2600], [0.12, 1400]], [[0, 0], [0.012, 0.12], [0.12, 0]], s.t + 0.01)
  return { end }
}

/**
 * The finisher hold. Rises for 300 ms, then a "ready" ping and an octave shimmer mark the 300–650 ms
 * sweet spot; past 650 ms it sours and wobbles. Held: stops on release (30 ms fade).
 */
export const finisherWindup: Synth<CommonParams> = (s) => {
  const { g, t } = s
  const k = st(s.semis)
  const fPts: Pts = [[0, 210 * k], [0.3, 420 * k], [0.65, 500 * k], [1.2, 540 * k]]
  const a = g.osc('sawtooth', 210 * k, t, Infinity)
  const b = g.osc('sawtooth', 210 * k, t, Infinity)
  automate(a.frequency, t, fPts, 'exp')
  automate(b.frequency, t, fPts, 'exp')
  b.detune.setValueAtTime(12, t)
  b.detune.setValueAtTime(12, t + 0.65)
  b.detune.linearRampToValueAtTime(45, t + 0.9)
  const lfo = g.osc('sine', 9, t, Infinity)
  const wob = g.gain(0)
  automate(wob.gain, t, [[0, 4], [0.3, 8], [0.65, 10], [0.85, 70]])
  lfo.connect(wob)
  wob.connect(a.detune)
  wob.connect(b.detune)
  const mix = g.gain(0.5)
  a.connect(mix)
  b.connect(mix)
  const bp = g.filter('bandpass', 460 * k, 3)
  automate(bp.frequency, t, [[0, 460 * k], [0.3, 920 * k], [0.65, 1100 * k], [1.2, 1200 * k]], 'exp')
  const env = g.gain(0)
  automate(env.gain, t, [[0, 0], [0.04, 0.35], [0.3, 0.6], [0.65, 0.75]])
  mix.connect(bp)
  bp.connect(env)
  const sh = g.osc('sine', 840 * k, t, Infinity)
  automate(sh.frequency, t, [[0, 840 * k], [0.3, 1680 * k], [0.65, 2000 * k], [1.2, 2160 * k]], 'exp')
  const shg = g.gain(0)
  automate(shg.gain, t, [[0, 0], [0.29, 0], [0.33, 0.16], [0.65, 0.14], [0.8, 0.04]])
  sh.connect(shg)
  const ping = g.osc('sine', 2637 * k, t + 0.3, t + 0.9)
  const pg = g.gain(0)
  perc(pg.gain, t + 0.3, 0.18, 0.002, 0.07)
  ping.connect(pg)
  const outG = g.gain(1)
  env.connect(outG)
  shg.connect(outG)
  pg.connect(outG)
  toOut(s, outG, -0.15)
  return {
    end: Infinity,
    release: (at) => {
      outG.gain.setValueAtTime(1, at)
      outG.gain.linearRampToValueAtTime(0, at + 0.03)
      return at + 0.035
    },
  }
}

/**
 * The finisher slap's level split (src/tuning.ts audio.finisher). The thwack is the phone-band body after the paw;
 * the crack and the saturated boom are trims. In the attract round's mix (limiter on) the slap's loudest 50 ms in
 * the 350 Hz high-passed band was -20.8 dB with the thwack at 0.7 / 0.32 / 0.13 s, crack 0.6 and boom 0.45: the boom
 * and crack set the limiter's gain reduction over the slap without reaching a phone; then -18.8 dB with peak 1.6,
 * boom 0.32, crack 0.45 and the thwack on the crack (4 ms). The counter slaps' dense paw (`pawBuffer`) took them to
 * about -12 dB, over the BIG SLAP: the finisher hits with the same paw (pitched down), its thwack starts 30 ms in,
 * after the paw's peak instead of on it, and the boom and crack are lower (they bought limiter gain reduction, not
 * phone level). +2.5 dB on the cue gained only 0.4-0.9 dB in the round, through the limiter (docs/CUES.md).
 */
export const FINISHER_THWACK = tuning.finisher

/** Successful finisher: crack, slap, saturated low boom, sub punch, room tail and a chain sparkle. */
export const finisherSlap: Synth<PanParams> = (s, p) => {
  const { g, t, ctx } = s
  const F = tuning.finisher
  const k = st(s.semis)
  const bus = g.gain(1)
  // always through a panner, also in the middle (toOut skips it at 0: the mono voice then plays in both
  // channels at full level, 3 dB over a centred one)
  const pn = g.pan(p.pan ?? F.pan)
  bus.connect(pn.node)
  pn.node.connect(s.out)
  // the phone-band body (the paws, the crack, the thwack), clean or through a tanh
  let body: AudioNode = bus
  if (F.drive > 0) {
    const pre = g.gain(1)
    const sh = g.shaper(tanhCurve(ctx, F.drive))
    const post = g.gain(F.body / Math.tanh(F.drive))
    pre.connect(sh)
    sh.connect(post)
    // the drive's flat-topped spray above the phone band rolls off, as in the paw (procedural.ts PAW.sprayHz: an
    // AAC encode re-rolled it over its peak)
    const lp1 = g.filter('lowpass', PAW.sprayHz)
    const lp2 = g.filter('lowpass', PAW.sprayHz)
    post.connect(lp1)
    lp1.connect(lp2)
    lp2.connect(bus)
    body = pre
  }
  // the paws' low knock (under 300 Hz) bought the limiter's gain reduction, not phone level: the boom carries the
  // weight instead, after the paws
  if (F.bodyHpHz > 0) {
    const hp = g.filter('highpass', F.bodyHpHz, 0.7)
    hp.connect(body)
    body = hp
  }
  oneShot(s, crackBuffer(ctx), t, k, F.crack, body)
  const [first, ...more] = F.paws
  if (first) oneShot(s, pawBuffer(ctx, Math.floor(s.rng() * PAW.variants)), t + first[0], first[1] * k, first[2], body)
  // The thwack a phone speaker can carry (the boom below is felt on headphones, not heard on a
  // phone). It swells just after the crack so the two peaks do not stack.
  const W = F.thwack
  band(s, body, 'white', 'bandpass', W.q, [[0, W.from * k], [W.glide, W.to * k]], [[0, 0], [0.003, W.peak], [W.holdAt, W.hold], [W.end, 0]], t + W.at)
  const tl = t + F.lowAt
  const boom = g.osc('sine', 115 * k, tl, tl + 0.95)
  automate(boom.frequency, tl, [[0, 115 * k], [0.35, 42 * k]], 'exp')
  const bg = g.gain(0)
  perc(bg.gain, tl, 1, 0.004, 0.16)
  const pre = g.gain(3 / 4)
  const sh = g.shaper(tanhCurve(ctx, 4))
  const post = g.gain(1 / Math.tanh(3))
  const lp = g.filter('lowpass', 1200, 0)
  const bl = g.gain(F.boom)
  boom.connect(bg)
  bg.connect(pre)
  pre.connect(sh)
  sh.connect(post)
  post.connect(lp)
  lp.connect(bl)
  bl.connect(bus)
  const punch = g.osc('sine', 300 * k, tl, tl + 0.25)
  automate(punch.frequency, tl, [[0, 300 * k], [0.04, 70 * k]], 'exp')
  const pg = g.gain(0)
  perc(pg.gain, tl, F.punch, 0.001, 0.025)
  punch.connect(pg)
  pg.connect(bus)
  const room = g.noise('pink', tl, tl + 0.95, s.rng)
  const rlp = g.filter('lowpass', 1800, 0)
  const rg = g.gain(0)
  perc(rg.gain, tl, F.room, 0.003, 0.12)
  room.connect(rlp)
  rlp.connect(rg)
  rg.connect(bus)
  const jd = g.gain(1)
  toOut(s, jd, -0.3)
  oneShot(s, jingleBuffer(ctx, Math.floor(s.rng() * 3)), t + 0.05, 1, 0.3, jd)
  const ting = g.osc('sine', 3520 * k, t + 0.03, t + 1.2)
  const tg = g.gain(0)
  perc(tg.gain, t + 0.03, 0.1, 0.002, 0.2)
  ting.connect(tg)
  tg.connect(bus)
  // the second paw (and any more) after the jingle's draw, so the first paw, the noises and the jingle keep theirs
  for (const [dt, rate, gain] of more) oneShot(s, pawBuffer(ctx, Math.floor(s.rng() * PAW.variants)), t + dt, rate * k, gain, body)
  return { end: t + 1.22 }
}

/** Missed finisher: a big comic whoosh left to right and a sliding-down "fwooo". */
export const finisherWhiff: Synth<CommonParams> = (s) => {
  const { g, t } = s
  const k = st(s.semis)
  const out = panSweep(s, [[0, -0.5], [0.5, 0.6]])
  band(s, out, 'pink', 'bandpass', 1.2, [[0, 260 * k], [0.2, 2200 * k], [0.5, 340 * k]], [[0, 0], [0.18, 1], [0.32, 0.4], [0.5, 0]])
  band(s, out, 'brown', 'lowpass', 0.7, [[0, 320], [0.45, 300]], [[0, 0], [0.15, 0.8], [0.45, 0]])
  const tone = g.osc('triangle', 900 * k, t + 0.2, t + 0.75)
  automate(tone.frequency, t + 0.2, [[0, 900 * k], [0.5, 260 * k]], 'exp')
  const vib = g.osc('sine', 7, t + 0.2, t + 0.75)
  const vd = g.gain(30)
  vib.connect(vd)
  vd.connect(tone.detune)
  const tg = g.gain(0)
  automate(tg.gain, t, [[0, 0], [0.22, 0], [0.27, 0.22], [0.6, 0.16], [0.72, 0]])
  tone.connect(tg)
  tg.connect(out)
  return { end: t + 0.78 }
}

/** Cash tumbling into the box pile (boxes are to the right of the hood). */
export const boxCrash: Synth<PanParams> = (s, p) => {
  const dest = s.g.gain(1)
  toOut(s, dest, p.pan ?? 0.45)
  return { end: oneShot(s, boxCrashBuffer(s.ctx, Math.floor(s.rng() * 2)), s.t, st(s.semis), 1, dest) }
}

/** Growl charge banked: bright gold "shing" plus the chain jingling. */
export const charged: Synth<PanParams> = (s, p) => {
  const { g, t, ctx } = s
  const k = st(s.semis)
  const bus = g.gain(1)
  toOut(s, bus, p.pan ?? -0.25)
  // A short gold "ting" (inharmonic bell partials, slightly detuned twins) that is gone well before
  // the chew climax, so it never covers the tell.
  const ratios = [1, 1.5, 2.01, 2.52, 3.17, 4.03]
  const amps = [0.22, 0.17, 0.15, 0.1, 0.075, 0.05]
  const taus = [0.13, 0.1, 0.085, 0.07, 0.055, 0.045]
  for (let i = 0; i < ratios.length; i++) {
    for (const twin of [1, 1.003]) {
      const o = g.osc('sine', 2093 * ratios[i]! * twin * k, t, t + 0.85)
      const og = g.gain(0)
      perc(og.gain, t, amps[i]! * (twin === 1 ? 1 : 0.5), 0.003, taus[i]!)
      o.connect(og)
      og.connect(bus)
    }
  }
  const hp = g.filter('highpass', 3000)
  hp.connect(bus)
  band(s, hp, 'white', 'bandpass', 0.9, [[0, 4000], [0.1, 9000]], [[0, 0], [0.01, 0.3], [0.1, 0]])
  const glint = g.osc('sine', 1500 * k, t, t + 0.12)
  automate(glint.frequency, t, [[0, 1500 * k], [0.06, 3200 * k]], 'exp')
  const gg = g.gain(0)
  automate(gg.gain, t, [[0, 0], [0.01, 0.12], [0.09, 0]])
  glint.connect(gg)
  gg.connect(bus)
  oneShot(s, jingleBuffer(ctx, Math.floor(s.rng() * 3)), t + 0.02, 1, 0.3, bus)
  return { end: t + 0.86 }
}

/** The finisher ring appears: a soft gold shimmer swell (extra cue). */
export const ringOpen: Synth<CommonParams> = (s) => {
  const { g, t } = s
  const k = st(s.semis)
  const env = g.gain(0)
  env.gain.setValueAtTime(0, t)
  env.gain.linearRampToValueAtTime(1, t + 0.07)
  env.gain.setTargetAtTime(0, t + 0.07, 0.09)
  const am = g.gain(0.85)
  const trem = g.osc('sine', 11, t, t + 0.5)
  const td = g.gain(0.15)
  trem.connect(td)
  td.connect(am.gain)
  for (const [f, a] of [[1319, 0.5], [1976, 0.35], [2637, 0.2]] as const) {
    const o = g.osc('sine', f * k, t, t + 0.5)
    const og = g.gain(a)
    o.connect(og)
    og.connect(am)
  }
  am.connect(env)
  toOut(s, env, -0.1)
  return { end: t + 0.52 }
}

/** UI tap: a tiny soft tick. */
export const uiTap: Synth<CommonParams> = (s) => {
  const { g, t } = s
  const k = st(s.semis)
  for (const [type, f, a, tau] of [['sine', 1650, 0.6, 0.014], ['triangle', 2480, 0.3, 0.008]] as const) {
    const o = g.osc(type, f * k, t, t + 0.09)
    const og = g.gain(0)
    perc(og.gain, t, a, 0.001, tau)
    o.connect(og)
    og.connect(s.out)
  }
  return { end: t + 0.1 }
}

/** Rematch transition: a rising reverse swell in two crossing layers, ending in a pop. */
export const rematchWhoosh: Synth<CommonParams> = (s) => {
  const { g, t } = s
  const k = st(s.semis)
  const amp: Pts = [[0, 0.001], [0.38, 0.9], [0.42, 1], [0.47, 0.001]]
  const a = panSweep(s, [[0, -0.5], [0.45, 0.5]])
  const b = panSweep(s, [[0, 0.5], [0.45, -0.5]])
  const n1 = g.noise('white', t, t + 0.55, s.rng)
  const f1 = g.filter('bandpass', 300 * k, 2)
  automate(f1.frequency, t, [[0, 300 * k], [0.42, 3200 * k]], 'exp')
  const g1 = g.gain(0)
  automate(g1.gain, t, amp, 'exp')
  n1.connect(f1)
  f1.connect(g1)
  g1.connect(a)
  const n2 = g.noise('pink', t, t + 0.55, s.rng)
  const f2 = g.filter('bandpass', 220 * k, 1.5)
  automate(f2.frequency, t, [[0, 220 * k], [0.42, 2400 * k]], 'exp')
  const g2 = g.gain(0)
  automate(g2.gain, t, amp, 'exp')
  n2.connect(f2)
  f2.connect(g2)
  g2.connect(b)
  const pop = g.osc('sine', 600 * k, t + 0.42, t + 0.55)
  automate(pop.frequency, t + 0.42, [[0, 600 * k], [0.03, 1200 * k]], 'exp')
  const pg = g.gain(0)
  perc(pg.gain, t + 0.42, 0.3, 0.002, 0.02)
  pop.connect(pg)
  pg.connect(s.out)
  return { end: t + 0.58 }
}

/**
 * V2: Cash's paw stamping the hood before a double swat (the pulse event, n = 1 then 2; the picture since cycle 2 is a
 * planted stamp, not a shoulder pump). A paw on a car hood: the pad's weight (a 170→95 Hz thud, for headphones), the
 * sheet metal answering in three damped panel modes (430, 710, 1180 Hz: the dull "dunk" a phone speaker carries) and
 * the pads' short "tup" on the paint. Its onset is 1.5 ms, where the soft "hup" it replaces took 6-8 ms and sat under
 * Cash's yowl: each stamp is its own event, so the ear counts two. The second is a touch higher. Never a slap: no
 * skin burst, no crack.
 */
export const pulseThump: Synth<SlapParams> = (s, p) => {
  const k = st(s.semis + (p.n === 2 ? 2 : 0))
  const d = 0.22
  const out = s.g.gain(1)
  toOut(s, out, p.pan ?? 0.25)
  const thud = s.g.osc('sine', 170 * k, s.t, s.t + d)
  automate(thud.frequency, s.t, [[0, 170 * k], [0.05, 95 * k]], 'exp')
  const tg = s.g.gain(0)
  perc(tg.gain, s.t, 0.25, 0.002, 0.04)
  thud.connect(tg)
  tg.connect(out)
  for (const [hz, tau, amp] of HOOD_MODES) {
    const o = s.g.osc('sine', hz * k, s.t, s.t + d)
    const g = s.g.gain(0)
    perc(g.gain, s.t, amp, 0.0015, tau)
    o.connect(g)
    g.connect(out)
  }
  band(s, out, 'pink', 'bandpass', 0.9, [[0, 1700 * k], [0.02, 1100 * k]], [[0, 0], [0.0015, 0.5], [0.012, 0.1], [0.03, 0]])
  return { end: s.t + d + 0.02 }
}

/** The hood's panel modes under Cash's stamp: [Hz, decay time constant s, peak]. */
export const HOOD_MODES: ReadonlyArray<readonly [number, number, number]> = [
  [430, 0.05, 0.6],
  [710, 0.03, 0.4],
  [1180, 0.018, 0.2],
]

/**
 * V2: Mango dizzy (the wobble event: a DUCK while off balance, and the early duck's wobble): a short slide-whistle
 * "wheeoo" whose pitch wobbles at 8 Hz as it sinks (820→560 Hz), quiet and on Mango's side.
 */
export const dizzy: Synth<PanParams> = (s, p) => {
  const k = st(s.semis)
  const d = 0.42
  const out = s.g.gain(1)
  toOut(s, out, p.pan ?? -0.3)
  const o = s.g.osc('triangle', 820 * k, s.t, s.t + d + 0.02)
  const pts: Array<[number, number]> = []
  for (let i = 0; i <= 42; i++) {
    const u = i / 42
    const base = 820 * Math.pow(560 / 820, u)
    pts.push([u * d, k * base * (1 + 0.06 * Math.sin(2 * Math.PI * 8 * u * d))])
  }
  automate(o.frequency, s.t, pts)
  const lp = s.g.filter('lowpass', 2400, 0.7)
  const g = s.g.gain(0)
  automate(g.gain, s.t, [[0, 0], [0.03, 0.3], [d - 0.12, 0.22], [d, 0]])
  o.connect(lp)
  lp.connect(g)
  g.connect(out)
  return { end: s.t + d + 0.03 }
}

/**
 * The deli bag (the loss gag): a paper crunch, about twenty 4-9 ms crackles of band-passed noise (2-6 kHz, scattered
 * over 150 ms, seeded) over a short 1.2 kHz rustle. `soft` (the bites) is thinner and quieter than the landing.
 */
export const paperCrunch: Synth<PanParams & { soft?: boolean }> = (s, p) => {
  const k = st(s.semis)
  const soft = p.soft === true
  const out = s.g.gain(soft ? 0.2 : 1)
  toOut(s, out, p.pan ?? -0.4)
  const n = soft ? 12 : 22
  const span = soft ? 0.11 : 0.15
  for (let i = 0; i < n; i++) {
    const at = s.t + span * Math.pow(s.rng(), 1.4)
    const f = (2000 + 4000 * s.rng()) * k
    const a = 2.2 + 2.6 * s.rng()
    const len = 0.004 + 0.005 * s.rng()
    band(s, out, 'white', 'bandpass', 1.2, [[0, f]], [[0, 0], [0.0005, a], [len, a * 0.3], [len + 0.005, 0]], at)
  }
  band(s, out, 'pink', 'bandpass', 0.9, [[0, 1200 * k], [span, 800 * k]], [[0, 0], [0.01, 1.4], [span * 0.6, 0.5], [span + 0.04, 0]])
  return { end: s.t + span + 0.1 }
}
