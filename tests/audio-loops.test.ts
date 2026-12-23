// The held voices never drop out, and a held growl holds up after its bite.
//
// assets-src/audio/build.py decodes the sprite it wrote, as a player's decoder will, and records in
// assets-src/audio/levels.json the phone-band level (2nd-order 350 Hz high-pass; 20 ms frames every 5 ms) of
// every loop clip, measured round its wrap, and of the growl's onset takes, with the sprite's SHA-256. These
// tests check that the file belongs to this very sprite and covers every loop in the manifest, and that no
// loop has a stretch over 50 ms more than 15 dB under its median. Where ffmpeg is installed they decode the
// sprite themselves and measure again.
//
// Then the real engine plays long growl holds on a fake offline context that evaluates every gain automation
// and follows the connections. A hold's level at each moment is each sounding take's recorded level (the
// frame at its read position, the loop wrapping) times the gains on its path. Filters and the press's hiss
// rasp are left out: the model weighs the takes and the envelope. Wherever the loop starts, the hold must stay
// within a few dB of the bite and swell rather than sag.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createAudio } from '../src/audio/engine.ts'
import { findMarker, groupClips, setSampleBankForTest } from '../src/audio/samples.ts'
import { BANK } from '../src/audio/samples/bank.ts'
import { CUES } from '../src/audio/cues.ts'
import { dbToGain } from '../src/audio/dsp.ts'
import { BUS_DB, LIMITER } from '../src/audio/mix.ts'
import { GROWL_ONSET, GROWL_PAN } from '../src/audio/synth/creatures.ts'
import { BITE, GROWL_GAIN, GROWL_HOLD, PRESENCE } from '../src/audio/synth/sampled.ts'
import { audio as audioTuning } from '../src/tuning.ts'

interface ClipLevels {
  dur: number
  loop: boolean
  /** a growl take's peak (dBFS) through the game's chain (`chain`); a loop round its wrap */
  chainPeakDb?: number
  db: number[]
}
interface Levels {
  sprite: { file: string; bytes: number; sha256: string }
  sampleRate: number
  /** frame length and hop, in samples at sampleRate */
  frames: { win: number; hop: number }
  /** the growl's filters as build.py applies them to measure its peaks: [type, Hz, Q, dB] */
  chain: Array<[string, number, number, number]>
  clips: Record<string, ClipLevels>
}

const SPRITE_URL = new URL('../public/assets/audio/cats.mp3', import.meta.url)
const LEVELS = JSON.parse(readFileSync(new URL('../assets-src/audio/levels.json', import.meta.url), 'utf8')) as Levels
const HOP = LEVELS.frames.hop / LEVELS.sampleRate
const WIN = LEVELS.frames.win / LEVELS.sampleRate

const dB = (p: number): number => 10 * Math.log10(p + 1e-20)
const median = (v: readonly number[]): number => {
  const s = [...v].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2
}

/**
 * Stretches of at least `minS` (frames × hop) in which every frame sits more than `under` dB under the median
 * frame. With `cyclic`, a stretch may run across the end into the start (a loop as it plays).
 */
export function dropouts(db: readonly number[], hopS: number, cyclic: boolean, under = 15, minS = 0.05): Array<{ at: number; len: number; depth: number }> {
  const n = db.length
  if (!n) return []
  const ref = median(db)
  const low = db.map((v) => v < ref - under)
  if (low.every(Boolean)) return [{ at: 0, len: n * hopS, depth: ref - Math.min(...db) }]
  const first = cyclic ? low.indexOf(false) : 0
  const out: Array<{ at: number; len: number; depth: number }> = []
  for (let i = 0; i < n; ) {
    const k = (first + i) % n
    if (!low[k]) {
      i++
      continue
    }
    let j = i
    let deepest = Infinity
    while (j < n && low[(first + j) % n]) deepest = Math.min(deepest, db[(first + j++) % n]!)
    if ((j - i) * hopS >= minS - 1e-9) out.push({ at: k * hopS, len: (j - i) * hopS, depth: ref - deepest })
    i = j
  }
  return out
}

const loopClips = BANK.clips.filter((c) => c.loop === true)
const growlLoops = groupClips('mango.growl.loop').map((i) => BANK.clips[i]!)

describe('loop continuity (the decoded sprite)', () => {
  test('dropouts() finds a 55 ms hole, also across a loop wrap, and lets a 45 ms one pass', () => {
    const flat = (n: number): number[] => Array.from({ length: n }, () => -20)
    const hole = flat(200)
    for (let i = 50; i < 61; i++) hole[i] = -40
    assert.deepEqual(dropouts(hole, 0.005, false).map((d) => [d.at, Math.round(d.len * 1000)]), [[0.25, 55]])
    const short = flat(200)
    for (let i = 50; i < 59; i++) short[i] = -40
    assert.equal(dropouts(short, 0.005, false).length, 0)
    // 6 frames at the end and 5 at the start: one hole of 55 ms as the loop plays, none as a one-shot
    const wrap = flat(200)
    for (const i of [0, 1, 2, 3, 4, 194, 195, 196, 197, 198, 199]) wrap[i] = -40
    assert.deepEqual(dropouts(wrap, 0.005, true).map((d) => Math.round(d.len * 1000)), [55])
    assert.equal(dropouts(wrap, 0.005, false).length, 0)
    // 14 dB under is not a dropout
    const shallow = flat(200)
    for (let i = 50; i < 100; i++) shallow[i] = -34
    assert.equal(dropouts(shallow, 0.005, true).length, 0)
  })

  test('levels.json was measured on this very sprite', () => {
    const data = readFileSync(SPRITE_URL)
    assert.equal(LEVELS.sprite.file, BANK.file)
    assert.equal(data.byteLength, LEVELS.sprite.bytes, 'cats.mp3 changed: rebuild with assets-src/audio/build.py')
    assert.equal(createHash('sha256').update(data).digest('hex'), LEVELS.sprite.sha256, 'cats.mp3 changed: rebuild with assets-src/audio/build.py')
  })

  test('every loop clip in the manifest is measured, at its own length', () => {
    assert.ok(loopClips.length >= 4, `${loopClips.length} loops`)
    assert.ok(growlLoops.length >= 3, `${growlLoops.length} growl loops`)
    for (const c of loopClips) {
      const l = LEVELS.clips[c.id]
      assert.ok(l, `${c.id} has no decoded levels`)
      assert.equal(l.loop, true, c.id)
      assert.ok(Math.abs(l.dur - c.dur) < 1e-4, `${c.id}: ${l.dur} s measured, ${c.dur} s in the manifest`)
      assert.ok(Math.abs(l.db.length - c.dur / HOP) <= 1, `${c.id}: ${l.db.length} frames`)
    }
    for (const i of groupClips('mango.growl.on')) assert.ok(LEVELS.clips[BANK.clips[i]!.id], BANK.clips[i]!.id)
  })

  test('no loop drops out: no stretch over 50 ms more than 15 dB under its median, round its wrap', () => {
    for (const c of loopClips) {
      const holes = dropouts(LEVELS.clips[c.id]!.db, HOP, true)
      assert.deepEqual(holes, [], `${c.id}: ${holes.map((h) => `${h.at.toFixed(3)} s + ${Math.round(h.len * 1000)} ms (${h.depth.toFixed(0)} dB under)`).join(', ')}`)
    }
  })

  test("every one of Mango's growl loops is voiced and even all the way round, so it sounds the same wherever it starts", () => {
    for (const c of growlLoops) {
      const db = LEVELS.clips[c.id]!.db
      const ref = median(db)
      const under = ref - Math.min(...db)
      assert.ok(under < 12, `${c.id}: a 20 ms frame ${under.toFixed(1)} dB under the median`)
      // its level over any 100 ms (20 frames, round the wrap) stays within 3 dB of its median
      const p = db.map((v) => Math.pow(10, v / 10))
      for (let i = 0; i < p.length; i++) {
        let acc = 0
        for (let j = 0; j < 20; j++) acc += p[(i + j) % p.length]!
        const d = dB(acc / 20) - ref
        assert.ok(Math.abs(d) <= 3, `${c.id}: 100 ms at ${(i * HOP).toFixed(3)} s sits ${d.toFixed(1)} dB off its median`)
      }
    }
  })

  test('a held growl alone stays under the master limiter: every take, at its loudest moment in a hold', () => {
    // build.py measures each take's peak through the growl's filters (sampled.ts: the low-pass at its open 6 kHz,
    // then presence(): the 70 Hz high-pass and the lift), which must be the game's own
    assert.deepEqual(LEVELS.chain, [['lowpass', 6000, 0.5, 0], ['highpass', 70, 0.7, 0], ['peaking', PRESENCE.hz, PRESENCE.q, PRESENCE.db]])
    // then the hold's gains on the louder channel: the growl's level and cue, its bus, the master and its pan
    const panL = Math.cos(((GROWL_PAN + 1) / 2) * (Math.PI / 2))
    const path = 20 * Math.log10(GROWL_GAIN * dbToGain(CUES.growl.gainDb + BUS_DB.voice) * audioTuning.master * panL)
    // a loop plays under the swell; an onset at most at full voice (its bite is under 1, and it has handed over
    // to the loop before the hold builds to 1 at GROWL_HOLD.full)
    assert.ok(Math.min(1, GROWL_ONSET.body * BITE) <= 1 && GROWL_HOLD.handoff[1] <= GROWL_HOLD.full)
    const at = { loop: 20 * Math.log10(GROWL_HOLD.swell), on: 0 }
    for (const [kind, group] of [['loop', 'mango.growl.loop'], ['on', 'mango.growl.on']] as const) {
      for (const i of groupClips(group)) {
        const id = BANK.clips[i]!.id
        const peak = LEVELS.clips[id]!.chainPeakDb
        assert.ok(peak !== undefined, `${id}: no chain peak in levels.json`)
        const out = peak + path + at[kind]
        // 0.5 dB to spare for a hold's pitch (rate 1.04 and the cue's pitch spread)
        assert.ok(out <= LIMITER.thresholdDb - 0.5, `${id}: peaks at ${out.toFixed(2)} dBFS in a hold, over the limiter's ${LIMITER.thresholdDb} dBFS threshold`)
      }
    }
  })

  test("Mango's gloat purr holds its level for over a second, in every take (the win, docs/CUES.md)", () => {
    const takes = groupClips('purr').map((i) => BANK.clips[i]!)
    assert.ok(takes.length >= 3, `${takes.length} purrs`)
    for (const c of takes) {
      const db = LEVELS.clips[c.id]?.db
      assert.ok(db, `${c.id} has no decoded levels`)
      // 100 ms windows (20 frames) after the fade-in and before the fade-out, within 5 dB of their median (the old
      // takes' breath turns sat 10-20 dB under: on a phone the purr was heard for 0.1-0.35 s of the win)
      const p = db.map((v) => Math.pow(10, v / 10))
      const w: number[] = []
      for (let i = Math.round(0.1 / HOP); (i + 20) * HOP <= c.dur - 0.4; i++) w.push(dB(p.slice(i, i + 20).reduce((a, b) => a + b, 0) / 20))
      assert.ok(w.length * HOP >= 1.1, `${c.id}: ${(w.length * HOP).toFixed(2)} s steady`)
      const ref = median(w)
      for (const [i, v] of w.entries()) assert.ok(Math.abs(v - ref) <= 5, `${c.id}: 100 ms at ${(0.1 + i * HOP).toFixed(2)} s sits ${(v - ref).toFixed(1)} dB off its median`)
    }
  })

  test('decoding the sprite here gives the same levels (skipped without ffmpeg)', (t) => {
    const sr = LEVELS.sampleRate
    const ff = spawnSync('ffmpeg', ['-v', 'error', '-i', fileURLToPath(SPRITE_URL), '-f', 'f32le', '-ac', '1', '-ar', String(sr), '-'], { maxBuffer: 1 << 28 })
    if (ff.error || ff.status !== 0 || !ff.stdout?.length) {
      t.skip('ffmpeg is not installed')
      return
    }
    // copied out: a Float32Array view needs a 4-byte aligned offset, which a pooled Buffer may not have
    const x = new Float32Array(Math.floor(ff.stdout.byteLength / 4))
    new Uint8Array(x.buffer).set(ff.stdout.subarray(0, x.length * 4))
    const m = findMarker(x, sr)
    assert.ok(m.score > 0.9, `sync pulse score ${m.score}`)
    const delay = m.at - BANK.marker.at
    for (const c of [...loopClips, ...groupClips('mango.growl.on').map((i) => BANK.clips[i]!)]) {
      const i0 = Math.round((c.start + delay) * sr)
      const y = x.subarray(i0, i0 + Math.round(c.dur * sr))
      const db = phoneFrames(y, sr, c.loop === true)
      const want = LEVELS.clips[c.id]!.db
      assert.ok(Math.abs(db.length - want.length) <= 1, c.id)
      if (c.loop) assert.deepEqual(dropouts(db, HOP, true), [], c.id)
      // the build filters by FFT, this by a biquad: the frames agree to within a dB or two, the medians closely
      assert.ok(Math.abs(median(db) - median(want)) < 0.6, `${c.id}: median ${median(db).toFixed(2)} here, ${median(want).toFixed(2)} in levels.json`)
    }
  })
})

/** 20 ms phone-band frames every 5 ms (a 2nd-order 350 Hz Butterworth high-pass); a loop is filtered as it repeats. */
function phoneFrames(y: Float32Array, sr: number, cyclic: boolean): number[] {
  const n = y.length
  const w0 = (2 * Math.PI * 350) / sr
  const c = Math.cos(w0)
  const al = Math.sin(w0) / Math.SQRT2
  const a0 = 1 + al
  const b0 = (1 + c) / 2 / a0
  const b1 = -(1 + c) / a0
  const a1 = (-2 * c) / a0
  const a2 = (1 - al) / a0
  // a loop runs through the filter twice and is measured on the second pass (the filter settled on its own tail)
  const passes = cyclic ? 2 : 1
  const out = new Float64Array(n)
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  for (let p = 0; p < passes; p++) {
    for (let i = 0; i < n; i++) {
      const v = y[i]!
      const o = b0 * v + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2
      x2 = x1
      x1 = v
      y2 = y1
      y1 = o
      out[i] = o
    }
  }
  const win = Math.round(sr * WIN)
  const hop = Math.round(sr * HOP) // the build's own sample counts: sr is levels.json's sampleRate
  const frames: number[] = []
  const last = cyclic ? n : n - win + 1
  for (let s = 0; s < last; s += hop) {
    let acc = 0
    for (let i = 0; i < win; i++) {
      const v = out[(s + i) % n]!
      acc += v * v
    }
    frames.push(10 * Math.log10(acc / win + 1e-20))
  }
  return frames
}

// ── the hold, on the real engine ────────────────────────────────────────────

type Ev = { kind: 'set' | 'lin' | 'exp' | 'target' | 'curve'; t: number; v: number; tau?: number; curve?: number[]; d?: number }

/** An AudioParam that keeps its automation and evaluates it (the Web Audio timeline rules the synths use). */
class Param {
  value: number
  readonly defaultValue: number
  readonly events: Ev[] = []
  constructor(v: number) {
    this.value = v
    this.defaultValue = v
  }
  private push(e: Ev): this {
    let i = this.events.length
    while (i > 0 && this.events[i - 1]!.t > e.t) i--
    this.events.splice(i, 0, e)
    return this
  }
  setValueAtTime(v: number, t: number): this {
    return this.push({ kind: 'set', t, v })
  }
  linearRampToValueAtTime(v: number, t: number): this {
    return this.push({ kind: 'lin', t, v })
  }
  exponentialRampToValueAtTime(v: number, t: number): this {
    return this.push({ kind: 'exp', t, v })
  }
  setTargetAtTime(v: number, t: number, tau: number): this {
    return this.push({ kind: 'target', t, v, tau })
  }
  setValueCurveAtTime(c: ArrayLike<number>, t: number, d: number): this {
    const curve = Array.from(c)
    return this.push({ kind: 'curve', t, v: curve[curve.length - 1]!, curve, d })
  }
  cancelScheduledValues(t: number): this {
    for (let i = this.events.length - 1; i >= 0; i--) if (this.events[i]!.t >= t) this.events.splice(i, 1)
    return this
  }
  cancelAndHoldAtTime(t: number): this {
    const v = this.at(t)
    this.cancelScheduledValues(t)
    return this.setValueAtTime(v, t)
  }
  /** The value at time t. */
  at(t: number): number {
    let hold: (x: number) => number = () => this.value
    let prevT = 0
    for (const e of this.events) {
      if (e.t > t) {
        const v0 = hold(prevT)
        const f = (t - prevT) / Math.max(1e-9, e.t - prevT)
        if (e.kind === 'lin') return v0 + (e.v - v0) * f
        if (e.kind === 'exp') return v0 > 0 && e.v > 0 ? v0 * Math.pow(e.v / v0, f) : v0
        break
      }
      const before = hold(e.t)
      if (e.kind === 'target') {
        const { v, tau = 0.01 } = e
        hold = (x) => v + (before - v) * Math.exp(-(x - e.t) / tau)
      } else if (e.kind === 'curve') {
        const c = e.curve!
        const d = e.d!
        hold = (x) => {
          const u = (x - e.t) / d
          if (u >= 1) return c[c.length - 1]!
          const k = Math.max(0, u) * (c.length - 1)
          const i = Math.floor(k)
          return c[i]! + (c[Math.min(i + 1, c.length - 1)]! - c[i]!) * (k - i)
        }
      } else {
        const v = e.v
        hold = () => v
      }
      prevT = e.t
    }
    return hold(t)
  }
}

interface Node {
  readonly kind: string
  readonly inputs: Node[]
  readonly params: Map<string, Param>
  buffer?: unknown
  loop?: boolean
  loopStart?: number
  loopEnd?: number
  started?: { when: number; offset: number; duration: number | undefined }
  stopAt?: number
}

/** A fake OfflineAudioContext whose nodes keep their connections and their params' automation. */
function graphContext(seconds = 120, sampleRate = 48000): { ctx: BaseAudioContext; destination: Node } {
  const make = (kind: string): Node => {
    const n: Node = { kind, inputs: [], params: new Map(), loop: false, loopStart: 0, loopEnd: 0 }
    const self = new Proxy(n as unknown as Record<string | symbol, unknown>, {
      get(target, key) {
        if (key in target) return target[key]
        if (key === 'connect') return (dest: unknown) => (dest && typeof dest === 'object' && 'inputs' in dest ? ((dest as Node).inputs.push(self as unknown as Node), dest) : dest)
        if (key === 'disconnect' || key === 'setPeriodicWave' || key === 'getByteFrequencyData' || key === 'getFloatTimeDomainData') return () => undefined
        if (key === 'start') return (when = 0, offset = 0, duration?: number) => void (n.started = { when, offset, duration })
        if (key === 'stop') return (when = 0) => void (n.stopAt = when)
        if (typeof key !== 'string') return undefined
        let p = n.params.get(key)
        if (!p) {
          p = new Param(key === 'playbackRate' || key === 'gain' ? 1 : 0)
          n.params.set(key, p)
        }
        return p
      },
      set(target, key, value) {
        target[key] = value
        return true
      },
    })
    return self as unknown as Node
  }
  const destination = make('dest')
  const ctx = {
    sampleRate,
    currentTime: 0,
    length: seconds * sampleRate,
    state: 'running',
    destination,
    startRendering: () => Promise.resolve(null),
    createBuffer(channels: number, length: number, rate: number) {
      const data = Array.from({ length: channels }, () => new Float32Array(length))
      return { length, sampleRate: rate, numberOfChannels: channels, duration: length / rate, getChannelData: (c: number) => data[c]!, copyToChannel: (src: Float32Array, c: number) => data[c]!.set(src) }
    },
    createBufferSource: () => make('source'),
    createGain: () => make('gain'),
    createBiquadFilter: () => make('filter'),
    createOscillator: () => make('osc'),
    createStereoPanner: () => make('pan'),
    createPanner: () => make('panner'),
    createDynamicsCompressor: () => make('comp'),
    createWaveShaper: () => make('shaper'),
    createDelay: () => make('delay'),
    createAnalyser: () => make('analyser'),
    createPeriodicWave: () => ({}),
  }
  return { ctx: ctx as unknown as BaseAudioContext, destination }
}

const SPRITE = { duration: BANK.seconds, sampleRate: 48000, length: Math.round(BANK.seconds * 48000), numberOfChannels: 1, getChannelData: () => new Float32Array(1) } as unknown as AudioBuffer

/** The bank clip whose content a sprite read position falls in (none: undefined). */
function clipAt(pos: number): (typeof BANK.clips)[number] | undefined {
  return BANK.clips.find((c) => pos >= c.start - 1e-9 && pos < c.start + c.dur + 1e-9)
}

const reads = new WeakMap<Node, Float64Array>()

/** Content a source has played by time t (s of content): its automated rate integrated in 1 ms steps. */
function readAt(n: Node, t: number): number {
  const st = n.started!
  let r = reads.get(n)
  if (!r) {
    const rate = n.params.get('playbackRate') ?? new Param(1)
    r = new Float64Array(3001)
    for (let i = 1; i < r.length; i++) r[i] = r[i - 1]! + rate.at(st.when + (i - 0.5) / 1000) / 1000
    reads.set(n, r)
  }
  const k = Math.max(0, (t - st.when) * 1000)
  const i = Math.min(r.length - 2, Math.floor(k))
  return r[i]! + (r[i + 1]! - r[i]!) * (k - i)
}

/** A sprite source's level (power) at time t: its clip's recorded frame at its read position, 0 if silent. */
function sourcePower(n: Node, t: number): number {
  const st = n.started
  if (!st || n.buffer !== SPRITE || t < st.when || (n.stopAt !== undefined && t >= n.stopAt)) return 0
  const read = readAt(n, t)
  let pos: number
  if (n.loop) {
    const a = n.loopStart!
    const len = n.loopEnd! - a
    pos = a + ((st.offset - a + read) % len)
  } else {
    if (st.duration !== undefined && read >= st.duration) return 0
    pos = st.offset + read
  }
  const c = clipAt(pos)
  const lv = c && LEVELS.clips[c.id]
  if (!c || !lv) return 0
  const nf = lv.db.length
  let i = Math.round((pos - c.start - WIN / 2) / HOP)
  i = lv.loop ? ((i % nf) + nf) % nf : Math.max(0, Math.min(nf - 1, i))
  return Math.pow(10, lv.db[i]! / 10)
}

/** The model's power at a node at time t: gains squared along every path from the sprite's sources. */
function power(n: Node, t: number, seen = new Set<Node>()): number {
  if (seen.has(n)) return 0
  seen.add(n)
  let p = n.kind === 'source' ? sourcePower(n, t) : 0
  for (const i of n.inputs) p += power(i, t, seen)
  seen.delete(n)
  if (n.kind === 'gain') {
    const g = n.params.get('gain')
    const v = g ? g.at(t) : 1
    p *= v * v
  }
  return p
}


describe('a held growl (the engine, the bank as decoded)', () => {
  test('stays within a few dB of its bite and swells, wherever its loop starts', () => {
    setSampleBankForTest({ buffer: SPRITE, delay: 0 })
    try {
      const { ctx, destination } = graphContext()
      const e = createAudio({ context: ctx, storageKey: null, limiter: false })
      const holds: number[] = []
      for (let k = 0; k < 24; k++) {
        const t = 100 + k * 2500 + k * 7.3
        const h = e.play('growl', t)
        assert.ok(h, `hold ${k}`)
        e.stop(h, t + 1900)
        holds.push(t / 1000)
      }
      const report: string[] = []
      const swells: number[] = []
      for (const [k, t0] of holds.entries()) {
        // 10 ms steps; a 50 ms level is the mean power of five, a 100 ms one of ten
        const lv = Array.from({ length: 190 }, (_, i) => power(destination, t0 + i * 0.01 + 0.005))
        const win = (n: number): number[] => lv.map((_, i) => dB(lv.slice(i, i + n).reduce((a, b) => a + b, 0) / Math.min(n, lv.length - i)))
        const w50 = win(5)
        const w100 = win(10)
        const bite = Math.max(...w50.slice(0, 6))
        // the body: from 0.4 s (the take handed to the loop) to the release
        const body = w50.slice(40, 186)
        const body100 = w100.slice(40, 181)
        const early = median(w50.slice(30, 60))
        const late = median(w50.slice(90, 186))
        swells.push(late - early)
        report.push(`hold ${k}: bite ${bite.toFixed(1)} dB, body ${median(body).toFixed(1)} [50 ms ${Math.min(...body).toFixed(1)}..${Math.max(...body).toFixed(1)}, 100 ms from ${Math.min(...body100).toFixed(1)}], swell ${(late - early).toFixed(1)}`)
        // the hold carries the bite on: typically at or over it, any 100 ms within 3 dB under it, any 50 ms within
        // 5 (the growl's own pulse), never blaring (measured: median 0.6 under at worst, 2.3 and 4.0)
        assert.ok(median(body) >= bite - 1, `sits under its bite: ${report[k]}`)
        assert.ok(Math.min(...body100) >= bite - 3, `sags: ${report[k]}`)
        assert.ok(Math.min(...body) >= bite - 5, `dips: ${report[k]}`)
        assert.ok(Math.max(...body) <= bite + 6, `runs away: ${report[k]}`)
        // it does not fade after its first half second (each take's own swells and dips are a dB or so)
        assert.ok(late >= early - 1, `fades: ${report[k]}`)
        // no stretch of it drops out, wherever the loop started
        assert.deepEqual(dropouts(w50.slice(5, 186), 0.01, false), [], report[k])
      }
      // and over the holds the envelope's swell shows (+1.4 dB from 0.4 s to 1 s)
      const swell = swells.reduce((a, b) => a + b, 0) / swells.length
      assert.ok(swell >= 0.5, `the holds swell ${swell.toFixed(2)} dB on average`)
    } finally {
      setSampleBankForTest(null)
    }
  })
})
