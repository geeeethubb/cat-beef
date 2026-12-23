// The recorded cat voices: every creature cue played from the sample bank (../samples.ts), real cats
// cut, pitched and levelled by assets-src/audio/build.py. Each function returns null when the bank is
// not decoded (still loading, failed, switched off), and its cue then falls back to the synthesized
// voice, so the call sites (lawu.ts, creatures.ts and the new cat cues) never go silent.
//
// LAWULAWU from real yowls: every one of Cash's yowls was cut into its opening ("mrrAA", the la) and
// its closing ("-oww", the wu), held on its pitch, and the game glides a la up and a wu down (ARTIC). A
// la plays from the onset and closes on the beat's jaw snap; a wu is end-aligned, so the yowl's own
// closing lands exactly where the gum smack falls. A la and the wu after it come from the same yowl,
// so each la-wu pair is one real yowl squeezed onto the chew.
// Intensity raises level, pitch and brightness, and from HOT on swaps to the rough takes (the throat
// pulsing through the yowl). The beat chopped by the tell holds its vowel up to the chop.
import { audio as tuning } from '../../tuning.ts'
import { clamp, dbToGain, memo, st, type Rng } from '../dsp.ts'
import { clip as clipInfo, clipRegion, groupClips, sampleBank, type SampleBank } from '../samples.ts'
import type { SynthCtx, SynthOut } from './types.ts'

export type Who = 'mango' | 'cash'

export interface ClipPlay {
  /** Bank clip index. */
  clip: number
  /** Start (ctx s). */
  at: number
  /** Where in the clip to start (s of clip content). Default 0. */
  from?: number
  /** Clip content to play (s). Default: to the end of the clip. */
  len?: number
  /** Playback rate: constant, or a linear glide [start, end]. */
  rate?: number | readonly [number, number]
  /** Linear gain. */
  gain?: number
  fadeIn?: number
  fadeOut?: number
  pan?: number
  /** Lowpass cutoff (Hz), constant or a glide [start, end] (exponential); none when omitted. */
  lp?: number | readonly [number, number]
  /** The onset: gain starts at `bite` (× gain) and eases to 1 by 60 ms (a yowl opens slower than a chew). */
  bite?: number
  /** The voice closing: gain falls to `tail` (× gain) over the last `tailFrac` of the play. */
  tail?: number
  tailFrac?: number
  /** Destination (default the voice output). */
  dest?: AudioNode
}

export interface ClipVoice {
  /** When it falls silent (ctx s). */
  end: number
  src: AudioBufferSourceNode
  gain: GainNode
}

/** Wall time `len` seconds of content take at a linear rate glide r0 → r1. */
export function wallTime(len: number, r0: number, r1 = r0): number {
  return (2 * len) / Math.max(1e-6, r0 + r1)
}

/**
 * Where a syllable's content starts inside its clip and when it sounds, so the clip's own end (the
 * yowl closing) lands at `t + d` (`endAlign`) or the clip plays from its onset (`!endAlign`), with
 * the content clamped to the clip. Pure, for tests.
 */
export function syllableWindow(clipDur: number, d: number, rate: number, endAlign: boolean): { from: number; len: number; delay: number; wall: number } {
  const want = d * rate
  if (want <= clipDur) return { from: endAlign ? clipDur - want : 0, len: want, delay: 0, wall: d }
  // the clip is shorter than the beat at this rate: all of it, ending on the beat's end
  const wall = clipDur / rate
  return { from: 0, len: clipDur, delay: d - wall, wall }
}

/** Play part of a bank clip with a gain envelope, optional glide, lowpass and pan. */
export function playClip(s: SynthCtx, b: SampleBank, p: ClipPlay): ClipVoice {
  const { offset, dur } = clipRegion(b, p.clip)
  const from = clamp(p.from ?? 0, 0, dur)
  const len = clamp(p.len ?? dur - from, 0, dur - from)
  const [r0, r1] = typeof p.rate === 'number' ? [p.rate, p.rate] : p.rate ? [p.rate[0], p.rate[1]] : [1, 1]
  const wall = wallTime(len, r0, r1)
  s.note?.({ take: clipInfo(p.clip).id, rate: (r0 + r1) / 2, src: 'recorded' })
  const src = s.g.region(b.buffer, p.at, offset + from, len, r0)
  if (r1 !== r0) {
    src.playbackRate.setValueAtTime(r0, p.at)
    src.playbackRate.linearRampToValueAtTime(r1, p.at + wall)
  }
  const gn = s.g.gain(0)
  const level = p.gain ?? 1
  const fi = Math.min(p.fadeIn ?? 0.002, wall / 2)
  const fo = Math.min(p.fadeOut ?? 0.006, wall / 2)
  gn.gain.setValueAtTime(0, p.at)
  if (p.bite !== undefined && wall > 0.09) {
    gn.gain.linearRampToValueAtTime(level * p.bite, p.at + fi)
    gn.gain.linearRampToValueAtTime(level, p.at + 0.06)
  } else gn.gain.linearRampToValueAtTime(level, p.at + fi)
  if (p.tail !== undefined) {
    const tf = clamp(p.tailFrac ?? 0.4, 0, 1)
    gn.gain.setValueAtTime(level, p.at + Math.max(fi, wall * (1 - tf)))
    gn.gain.linearRampToValueAtTime(level * p.tail, p.at + wall - fo)
  } else gn.gain.setValueAtTime(level, p.at + wall - fo)
  gn.gain.linearRampToValueAtTime(0, p.at + wall)
  let node: AudioNode = src
  if (p.lp !== undefined) {
    const [f0, f1] = typeof p.lp === 'number' ? [p.lp, p.lp] : [p.lp[0], p.lp[1]]
    const f = s.g.filter('lowpass', f0, 0.5)
    if (f1 !== f0) {
      f.frequency.setValueAtTime(f0, p.at)
      f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), p.at + wall)
    }
    src.connect(f)
    node = f
  }
  node.connect(gn)
  const dest = p.dest ?? s.out
  if (p.pan) {
    const pn = s.g.pan(p.pan)
    gn.connect(pn.node)
    pn.node.connect(dest)
  } else gn.connect(dest)
  return { end: p.at + wall, src, gain: gn }
}

/**
 * Phone presence for the low voices (growls, grumbles): a high-pass under the fundamental and a broad
 * lift of the 1-2.5 kHz rasp, the band a phone speaker carries. Returns its input and output.
 */
export function presence(s: SynthCtx): { input: AudioNode; output: AudioNode } {
  const hp = s.g.filter('highpass', 70, 0.7)
  const pk = s.g.filter('peaking', PRESENCE.hz, PRESENCE.q, PRESENCE.db)
  hp.connect(pk)
  return { input: hp, output: pk }
}

/** The presence lift: centre (Hz), Q and gain (dB). */
export const PRESENCE = { hz: 1500, q: 0.8, db: 9 } as const

/** A clip of `group`, never the one this context played last for `key` (deterministic per context). */
export function pickClip(ctx: BaseAudioContext, key: string, group: string, rng: Rng): number {
  const all = groupClips(group)
  if (!all.length) throw new Error(`empty bank group ${group}`)
  const last = memo(ctx, `bank:last:${key}`, () => ({ i: -1 }))
  const pool = all.length > 1 ? all.filter((i) => i !== last.i) : all
  const i = pool[Math.floor(rng() * pool.length)] ?? all[0]!
  last.i = i
  return i
}

/** Same position in another group (the la-wu pairs: la k and wu k are one yowl). */
function sibling(from: string, index: number, to: string): number | null {
  const a = groupClips(from)
  const k = a.indexOf(index)
  const b = groupClips(to)
  return k >= 0 && k < b.length ? b[k]! : null
}

// ── la-wu ───────────────────────────────────────────────────────────────────

export interface SyllableSpec {
  syllable?: 'la' | 'wu'
  intensity?: number
  pitch?: number
  durMs?: number
  cut?: boolean
  pan?: number
}

interface Voice {
  la: string
  wu: string
  /** Rough takes from this intensity up (null: none). */
  hot: number | null
  pan: number
  /** Semitones per unit of intensity (around 0.5) and per semitone of the pattern's pitch. */
  perIntensity: number
  perPitch: number
  /** Level (dB) at intensity 0 and 1, and the wu's extra (its closing takes some of its body). */
  db: readonly [number, number]
  wuDb: number
  /** Lowpass (Hz) at intensity 0 and 1 (log interpolated). */
  lp: readonly [number, number]
}

/** Cash: the big tom, low and rough (yowls pitched to ~330 Hz). Mango: younger, higher (~520 Hz). */
export const LAWU_VOICES: Readonly<Record<Who, Voice>> = {
  cash: { la: 'cash.la', wu: 'cash.wu', hot: 0.62, pan: 0.22, perIntensity: 1.6, perPitch: 0.5, db: [-1.6, 4.9], wuDb: 1.5, lp: [3200, 12000] },
  mango: { la: 'mango.la', wu: 'mango.wu', hot: null, pan: -0.22, perIntensity: 1.0, perPitch: 0.5, db: [-1.3, 2.7], wuDb: 1, lp: [4000, 12000] },
}

/**
 * Articulation of a syllable over the recorded voice: pitch glide (semitones, start → end), lowpass
 * glide (× the voice's brightness) and the closing (gain falls to `tail` over the last `tailFrac`).
 * The bank's la and wu clips are held on their pitch (build.py flattens each yowl's slow contour and
 * opens each la after the yowl's leap), so this glide decides that a la rises and a wu falls. Measured
 * over the voiced part of every beat of three lab chews: la +1.8 to +2.3 st and wu −2.1 to −2.7 st,
 * every beat the right way (the synthesized voice: +2.6 and −2.9 to −3.9 st).
 */
export const ARTIC = {
  la: { semis: [-1.7, 1.7], lp: [0.55, 1], tail: 1, tailFrac: 0 },
  wu: { semis: [1.0, -3.8], lp: [1, 0.4], tail: 0.55, tailFrac: 0.45 },
  hold: { semis: [-0.4, 0.5], lp: [0.7, 1], tail: 1, tailFrac: 0 },
} as const

/** How much harder a syllable that opens on its onset starts (× its level, easing to 1 by 60 ms). */
export const LA_BITE = 1.5

export interface SyllableOut extends SynthOut {
  /** When the syllable's voice closes (ctx s): where the gum smack belongs. */
  close: number
}

/** One sampled la or wu; null without a bank. The caller adds the gum smack at `close`. */
export function sampledSyllable(who: Who, s: SynthCtx, p: Readonly<SyllableSpec>, natural: number): SyllableOut | null {
  const b = sampleBank()
  if (!b) return null
  const v = LAWU_VOICES[who]
  const i = clamp(p.intensity ?? 0.6, 0, 1)
  const syl = p.syllable ?? 'la'
  const d = clamp((p.durMs ?? natural * 1000) / 1000, 0.06, 0.45)
  const cut = p.cut ?? false
  const hot = v.hot !== null && i >= v.hot
  const grp = (base: string): string => (hot && groupClips(`${base}.hot`).length ? `${base}.hot` : base)
  const rate = st(v.perPitch * (p.pitch ?? 0) + s.semis + v.perIntensity * (i - 0.5))
  // a wu is the end of the yowl the la before it opened (same index), else any
  const pair = memo(s.ctx, `bank:pair:${who}`, () => ({ la: -1 }))
  let clip: number
  let endAlign: boolean
  if (syl === 'la') {
    clip = pickClip(s.ctx, `${who}.la`, grp(v.la), s.rng)
    pair.la = clip
    endAlign = false
  } else {
    const sib = pair.la >= 0 ? sibling(groupOf(pair.la, v.la), pair.la, grp(v.wu)) : null
    clip = sib ?? pickClip(s.ctx, `${who}.wu`, grp(v.wu), s.rng)
    pair.la = -1
    endAlign = !cut
  }
  const dur = clipDur(b, clip)
  if (cut && syl === 'wu' && d * rate > dur - 0.08) {
    // a long chopped wu would reach the yowl's own closing before the tell: hold an opening vowel instead
    clip = pickClip(s.ctx, `${who}.la`, grp(v.la), s.rng)
  }
  // the articulation on top of the real voice: a la opens and rises ("l-AA"), a wu rounds, falls and
  // closes ("-ooww"), a chopped beat holds its vowel up to the chop
  const g = cut ? ARTIC.hold : syl === 'la' ? ARTIC.la : ARTIC.wu
  const r0 = rate * st(g.semis[0])
  const r1 = rate * st(g.semis[1])
  const w = syllableWindow(clipDur(b, clip), d, (r0 + r1) / 2, endAlign)
  const level = dbToGain(v.db[0] + (v.db[1] - v.db[0]) * i + (syl === 'wu' && !cut ? v.wuDb : 0))
  const lp = v.lp[0] * Math.pow(v.lp[1] / v.lp[0], i)
  const at = s.t + w.delay
  const out = playClip(s, b, {
    clip,
    at,
    from: w.from,
    len: w.len,
    rate: [r0, r1],
    gain: level,
    // a wu starts mid-vowel (fade in); a la starts on its onset. Cut: the tell's 8 ms chop.
    fadeIn: endAlign ? 0.018 : 0.004,
    fadeOut: cut ? 0.008 : endAlign ? 0.006 : Math.min(0.03, w.wall / 3),
    pan: p.pan ?? v.pan,
    lp: [lp * g.lp[0], lp * g.lp[1]],
    ...(g.tail < 1 ? { tail: g.tail, tailFrac: g.tailFrac } : {}),
    ...(!endAlign && w.delay === 0 ? { bite: LA_BITE } : {}),
  })
  return { end: out.end, close: at + w.wall, cut: 0.008 }
}

function clipDur(b: SampleBank, index: number): number {
  return clipRegion(b, index).dur
}

/** Which of `base` / `base.hot` holds clip `index`. */
function groupOf(index: number, base: string): string {
  return groupClips(`${base}.hot`).includes(index) ? `${base}.hot` : base
}

// ── growl, reactions, hurt, crowd, purr ──────────────────────────────────────

/** The growl's level (it sits about 7 dB under the chew, as the synthesized growl did), and its rasp's (tuning.ts). */
export const GROWL_GAIN = dbToGain(tuning.growl.gainDb)
const RASP_GAIN = dbToGain(tuning.growl.raspDb)
/** A recorded growl swells more slowly than the synth: its first instant gets a bigger bite (× GROWL_ONSET). */
export const BITE = tuning.growl.bite

/**
 * The held growl's shape over the recorded takes. build.py levels the onset takes (on their body after the
 * bite) and the loops on the same phone-band RMS, so the loop that takes over carries the onset's level on.
 * The press bites (GROWL_ONSET × BITE at 12 ms) and settles; the hold builds to full voice (gain 1) by `full`
 * s and swells on to `swell` by `swellAt` s, where it stays until the release: a growl that swells, never one
 * that sags under its own bite. The onset take hands over to the loop over `handoff` (s, equal power).
 */
export const GROWL_HOLD = { full: tuning.growl.full, swell: dbToGain(tuning.growl.swellDb), swellAt: tuning.growl.swellAt, handoff: tuning.growl.handoff } as const

/** Equal-power fade curves (cos out, sin in) for a handoff between two uncorrelated takes. */
const HANDOFF_STEPS = 17
const fadeCurve = (rise: boolean): Float32Array<ArrayBuffer> => {
  const c = new Float32Array(HANDOFF_STEPS)
  for (let i = 0; i < HANDOFF_STEPS; i++) {
    const th = (i / (HANDOFF_STEPS - 1)) * (Math.PI / 2)
    c[i] = rise ? Math.sin(th) : Math.cos(th)
  }
  return c
}
const FADE_OUT = fadeCurve(false)
const FADE_IN = fadeCurve(true)

/** Mango's held growl (onset growls fading into a seamless loop of a real growl). */
export function sampledGrowl(s: SynthCtx, pan: number, onset: { body: number; settle: number; rasp: number }): SynthOut | null {
  const b = sampleBank()
  if (!b) return null
  const { g, t } = s
  const k = st(s.semis)
  const on = pickClip(s.ctx, 'growl.on', 'mango.growl.on', s.rng)
  const loop = pickClip(s.ctx, 'growl.loop', 'mango.growl.loop', s.rng)
  const env = g.gain(0)
  // the press bites at once (GROWL_ONSET, as the synth growl), settles, then builds to the charge and swells
  env.gain.setValueAtTime(0, t)
  env.gain.linearRampToValueAtTime(Math.min(1, onset.body * BITE), t + 0.012)
  env.gain.linearRampToValueAtTime(onset.settle * BITE, t + 0.07)
  env.gain.linearRampToValueAtTime(1, t + GROWL_HOLD.full)
  env.gain.linearRampToValueAtTime(GROWL_HOLD.swell, t + GROWL_HOLD.swellAt)
  const lp = g.filter('lowpass', 2200, 0.5)
  lp.frequency.setValueAtTime(2200, t)
  lp.frequency.exponentialRampToValueAtTime(6000, t + 0.4)
  // a growl lives under 500 Hz, where a phone speaker plays nothing: lift its rasp band
  const pres = presence(s)
  lp.connect(pres.input)
  pres.output.connect(env)
  const outG = g.gain(GROWL_GAIN)
  env.connect(outG)
  if (pan) {
    const p = g.pan(pan)
    outG.connect(p.node)
    p.node.connect(s.out)
  } else outG.connect(s.out)
  // the onset growl, rising in pitch with the charge
  const [h0, h1] = GROWL_HOLD.handoff
  const onR = clipRegion(b, on)
  s.note?.({ take: clipInfo(on).id, rate: 0.94 * k, src: 'recorded' })
  s.note?.({ take: clipInfo(loop).id, rate: k, src: 'recorded' })
  const a = g.region(b.buffer, t, onR.offset, onR.dur, 0.94 * k)
  a.playbackRate.setValueAtTime(0.94 * k, t)
  a.playbackRate.linearRampToValueAtTime(1.04 * k, t + 0.4)
  const ag = g.gain(1)
  ag.gain.setValueCurveAtTime(FADE_OUT, t + h0, h1 - h0)
  a.connect(ag)
  ag.connect(lp)
  // the loop body takes over under it, from anywhere in its first half (every loop is voiced all the way
  // round: build.py checks each one, and tests/audio-loops.test.ts the decoded sprite)
  const lr = clipRegion(b, loop)
  const startAt = lr.offset + s.rng() * lr.dur * 0.5
  const l = g.loopRegion(b.buffer, t + h0, lr.offset, lr.dur, 1.0 * k, startAt)
  l.playbackRate.setValueAtTime(1.0 * k, t + h0)
  l.playbackRate.linearRampToValueAtTime(1.04 * k, t + 0.4)
  const lg = g.gain(0)
  lg.gain.setValueCurveAtTime(FADE_IN, t + h0, h1 - h0)
  l.connect(lg)
  lg.connect(lp)
  // the "grr" of the first instant: 90 ms of a real hiss's breath around 2.8 kHz, where these hisses
  // carry their breath and a phone speaker is bright (the synth growl's rasp, GROWL_ONSET.rasp), so the
  // press is heard on the press: in the round's two presses it sits 12-13 dB over the la above 5.6 kHz
  const hiss = clipRegion(b, pickClip(s.ctx, 'growl.rasp', 'hiss', s.rng))
  const rs = g.region(b.buffer, t, hiss.offset + 0.08, 0.1, k)
  const rbp = g.filter('bandpass', 2800, 0.7)
  const rg = g.gain(0)
  rg.gain.setValueAtTime(0, t)
  rg.gain.linearRampToValueAtTime(onset.rasp * RASP_GAIN, t + 0.004)
  rg.gain.linearRampToValueAtTime(onset.rasp * RASP_GAIN * 0.45, t + 0.035)
  rg.gain.linearRampToValueAtTime(0, t + 0.09)
  rs.connect(rbp)
  rbp.connect(rg)
  rg.connect(outG)
  return {
    end: Infinity,
    release: (at) => {
      outG.gain.setValueAtTime(GROWL_GAIN, at)
      outG.gain.linearRampToValueAtTime(0, at + 0.09)
      for (const src of [a, l]) {
        src.playbackRate.cancelScheduledValues(at)
        src.playbackRate.setTargetAtTime(0.82 * k, at, 0.03)
      }
      return at + 0.1
    },
  }
}

export type ReactKind = 'mrrp' | 'mek' | 'mrr' | 'mrrow'

const REACT_GROUP: Readonly<Record<ReactKind, string>> = { mrrp: 'cash.mrrp', mek: 'cash.mek', mrr: 'cash.mrr', mrrow: 'cash.squall' }
/** Level (dB) per reaction: the squall (finisher, KO) is the big one. */
const REACT_DB: Readonly<Record<ReactKind, number>> = { mrrp: -4, mek: -3.5, mrr: -7, mrrow: 0 }

/** Cash's reaction to a hit: a chirp, a squeak, a trill or (mrrow) the fight squall. */
export function sampledReact(s: SynthCtx, v: ReactKind, pan: number): ClipVoice | null {
  const b = sampleBank()
  if (!b) return null
  const clip = pickClip(s.ctx, `react.${v}`, REACT_GROUP[v], s.rng)
  // a trill is a reaction, not a speech: its first 0.4 s
  const len = v === 'mrr' ? 0.4 : undefined
  return playClip(s, b, { clip, at: s.t, rate: st(s.semis), gain: dbToGain(REACT_DB[v]), pan, fadeOut: v === 'mrr' ? 0.1 : 0.02, ...(len ? { len } : {}) })
}

/** Mango is struck: a pained real yowl, squeezed and roughened at the onset ("mrrRAW"). */
export function sampledHurt(s: SynthCtx, pan: number): SynthOut | null {
  const b = sampleBank()
  if (!b) return null
  const clip = pickClip(s.ctx, 'hurt', 'mango.hurt', s.rng)
  return { end: playClip(s, b, { clip, at: s.t, rate: st(s.semis), gain: dbToGain(0.6), pan, fadeOut: 0.03 }).end }
}

/** The crowd: each spectator a different real cat (chirps, trills, mews), staggered as their mouths open. */
export function sampledCrowd(s: SynthCtx, spectators: ReadonlyArray<{ pan: number; f: number }>): SynthOut | null {
  const b = sampleBank()
  if (!b) return null
  let end = s.t
  for (const [n, who] of spectators.entries()) {
    const clip = pickClip(s.ctx, `crowd.${n}`, 'crowd', s.rng)
    const at = s.t + s.rng() * 0.14
    // a little of each spectator's own register (layout pitch 360-500 Hz around 440)
    const rate = st(s.semis + 6 * Math.log2(who.f / 440) + (s.rng() - 0.5) * 0.8)
    const v = playClip(s, b, { clip, at, rate, gain: dbToGain(-8.2 + (s.rng() - 0.5) * 3), pan: who.pan, fadeOut: 0.04, lp: 7000 })
    end = Math.max(end, v.end)
  }
  return { end }
}

/** The sleeper's purr: a real purr looped seamlessly until stopped. */
export function sampledPurrLoop(s: SynthCtx, pan: number): SynthOut | null {
  const b = sampleBank()
  if (!b) return null
  const { g, t } = s
  const clip = pickClip(s.ctx, 'purr.loop', 'purr.loop', s.rng)
  const r = clipRegion(b, clip)
  s.note?.({ take: clipInfo(clip).id, rate: st(s.semis), src: 'recorded' })
  const src = g.loopRegion(b.buffer, t, r.offset, r.dur, st(s.semis), r.offset + s.rng() * r.dur)
  const outG = g.gain(0)
  outG.gain.setValueAtTime(0, t)
  outG.gain.linearRampToValueAtTime(dbToGain(-1), t + 0.8)
  src.connect(outG)
  if (pan) {
    const p = g.pan(pan)
    outG.connect(p.node)
    p.node.connect(s.out)
  } else outG.connect(s.out)
  return {
    end: Infinity,
    release: (at) => {
      outG.gain.cancelScheduledValues(at)
      outG.gain.setTargetAtTime(0, at, 0.15)
      return at + 0.8
    },
  }
}

// ── the new cat cues (catHiss, catSpit, catGrumble, catPurr, catStartle) ─────

export interface CatParams {
  /** Whose voice (default per cue). */
  who?: Who
  pan?: number
}

/** Per voice: the pitch of a cat's own hiss, spit, grumble, purr and startle chirp. */
const WHO_RATE: Readonly<Record<Who, number>> = { cash: st(-1.5), mango: st(0.8) }
const WHO_PAN: Readonly<Record<Who, number>> = { cash: 0.25, mango: -0.25 }

export type CatSound = 'hiss' | 'spit' | 'grumble' | 'purr' | 'startle'

function catGroup(kind: CatSound, who: Who): string {
  switch (kind) {
    case 'hiss':
      return 'hiss'
    case 'spit':
      return 'spit'
    case 'grumble':
      return who === 'cash' ? 'cash.grumble' : 'mango.grumble'
    case 'purr':
      return 'purr'
    case 'startle':
      return who === 'cash' ? 'cash.mrrp' : 'mango.mrrp'
  }
}

/** Level (dB) of each cat sound before the cue trim. */
const CAT_DB: Readonly<Record<CatSound, number>> = { hiss: -2, spit: 0, grumble: -1, purr: 1, startle: 3 }

/** One of the new cat cues from the bank; null without a bank. */
export function sampledCat(kind: CatSound, s: SynthCtx, p: Readonly<CatParams>, dflt: Who): SynthOut | null {
  const b = sampleBank()
  if (!b) return null
  const who = p.who ?? dflt
  const clip = pickClip(s.ctx, `cat.${kind}.${who}`, catGroup(kind, who), s.rng)
  // the grumbles are already in each cat's register; a startle chirps a little higher than a reaction
  const base = kind === 'grumble' ? 1 : kind === 'startle' ? WHO_RATE[who] * st(1) : WHO_RATE[who]
  const pres = kind === 'grumble' || kind === 'purr' ? presence(s) : null
  const pan = p.pan ?? WHO_PAN[who]
  if (pres) {
    if (pan) {
      const pn = s.g.pan(pan)
      pres.output.connect(pn.node)
      pn.node.connect(s.out)
    } else pres.output.connect(s.out)
  }
  const v = playClip(s, b, {
    clip,
    at: s.t,
    rate: base * st(s.semis),
    gain: dbToGain(CAT_DB[kind]),
    ...(pres ? { dest: pres.input } : { pan }),
    fadeOut: kind === 'purr' ? 0.3 : 0.02,
  })
  return { end: v.end }
}
