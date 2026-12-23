// The voice bank: real cat recordings (assets-src/audio/SOURCES.md) cut into one MP3 sprite,
// public/assets/audio/cats.mp3, described by the generated manifest samples/bank.ts.
//
// Loading never blocks: the fetch and decodeAudioData run in the background from the title screen
// (engine.prewarm()) or the first tap (engine.unlock()), whichever comes first, and once per page. The
// decoded AudioBuffer is context-free, so the live context and every offline render (capture
// soundtracks, the lab) play the same one. Until it is ready, or if it fails, every creature cue
// falls back to its synthesized voice (synth/), so nothing is ever silent for want of a file.
//
// Codecs delay their output by a few hundred to a couple of thousand samples, and not all browsers
// trim it. The sprite starts with a sync pulse at a known time; findMarker() measures where it came
// out and that offset is added to every clip.
import { audio as tuning } from '../tuning.ts'
import { BANK, type BankClip } from './samples/bank.ts'

export type BankState = 'idle' | 'loading' | 'ready' | 'failed' | 'off'

export interface SampleBank {
  readonly buffer: AudioBuffer
  /** Measured codec delay (s), added to every clip start. */
  readonly delay: number
}

export interface SamplesInfo {
  state: BankState
  /** performance.now() when the fetch began, NaN before. */
  startedMs: number
  /** Fetch time (ms): request to the last byte. */
  fetchMs: number
  /** decodeAudioData time (ms). */
  decodeMs: number
  /** Request to playable (ms). */
  totalMs: number
  bytes: number
  /** Codec delay the marker measured (ms), and how well the pulse matched (0..1; < 0.5 means not found). */
  delayMs: number
  markerScore: number
  sampleRate: number
  error?: string
}

let base: string | null = null
let enabled = true
let bank: SampleBank | null = null
let pending: Promise<SampleBank | null> | null = null
const info: SamplesInfo = { state: 'idle', startedMs: NaN, fetchMs: 0, decodeMs: 0, totalMs: 0, bytes: 0, delayMs: 0, markerScore: 0, sampleRate: 0 }

/** Where cats.mp3 lives (a directory URL). Default: assets/audio/ next to the page. Call before loading. */
export function setSamplesBase(url: string): void {
  base = url.endsWith('/') ? url : `${url}/`
}

/** Switch the recorded voices off (synth voices only) or back on, e.g. for an A/B in the lab. */
export function setSamplesEnabled(on: boolean): void {
  enabled = on
  if (info.state === 'off' && on) info.state = bank ? 'ready' : pending ? 'loading' : 'idle'
  else if (!on) info.state = 'off'
}

/** The decoded bank, or null while loading, after a failure, or when switched off. */
export function sampleBank(): SampleBank | null {
  return enabled ? bank : null
}

export function samplesInfo(): SamplesInfo {
  return { ...info }
}

/** Tests: install a bank (or none) without fetching. */
export function setSampleBankForTest(b: SampleBank | null): void {
  bank = b
  pending = b ? Promise.resolve(b) : null
  info.state = b ? 'ready' : 'idle'
}

type Ctors = {
  OfflineAudioContext?: typeof OfflineAudioContext
  webkitOfflineAudioContext?: typeof OfflineAudioContext
}

function decode(ctx: BaseAudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise((resolve, reject) => {
    // The callback form is the one old WebKit has; newer engines also return a promise.
    const p = ctx.decodeAudioData(data, resolve, (e) => reject(e ?? new Error('decode failed')))
    if (p && typeof (p as Promise<AudioBuffer>).then === 'function') (p as Promise<AudioBuffer>).then(resolve, reject)
  })
}

/**
 * Fetch and decode the bank once; resolves to it, or null if this browser cannot (no fetch, no
 * decoder, a network error). `ctx` decodes when no offline context can be made (old WebKit after
 * unlock). Safe to call any number of times: every call shares the load in flight or done. After a failure the next
 * call fetches again (engine.ts unlock: tuning audio.voiceRetry).
 */
export function loadSamples(ctx?: BaseAudioContext | null): Promise<SampleBank | null> {
  if (pending) return pending
  const g = globalThis as unknown as Ctors & { fetch?: typeof fetch; document?: Document; performance?: Performance }
  if (typeof g.fetch !== 'function') return Promise.resolve(null)
  let dec: BaseAudioContext | null = null
  const Off = g.OfflineAudioContext ?? g.webkitOfflineAudioContext
  if (Off) {
    try {
      dec = new Off(1, 1, tuning.prewarmRate)
    } catch {
      dec = null
    }
  }
  dec ??= ctx ?? null
  if (!dec) return Promise.resolve(null)
  const decoder = dec
  const dir = base ?? new URL('assets/audio/', g.document?.baseURI ?? 'http://localhost/').href
  const url = new URL(BANK.file, dir).href
  const now = (): number => g.performance?.now() ?? Date.now()
  const t0 = now()
  info.state = enabled ? 'loading' : 'off'
  info.startedMs = t0
  pending = (async () => {
    try {
      // low priority: the title's models and textures come first
      const res = await g.fetch!(url, { priority: 'low' } as RequestInit)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = await res.arrayBuffer()
      const t1 = now()
      info.fetchMs = t1 - t0
      info.bytes = data.byteLength
      const buffer = await decode(decoder, data)
      const t2 = now()
      info.decodeMs = t2 - t1
      const m = findMarker(buffer.getChannelData(0), buffer.sampleRate)
      const delay = m.score >= 0.5 ? m.at - BANK.marker.at : 0
      info.delayMs = delay * 1000
      info.markerScore = m.score
      info.sampleRate = buffer.sampleRate
      bank = { buffer, delay }
      delete info.error
      info.totalMs = now() - t0
      if (info.state !== 'off') info.state = 'ready'
      return bank
    } catch (e) {
      info.error = e instanceof Error ? e.message : String(e)
      if (info.state !== 'off') info.state = 'failed'
      // a later call loads again (engine.ts unlock retries on a later press: tuning audio.voiceRetry)
      pending = null
      return null
    }
  })()
  return pending
}

/** End of the search for the pulse (s): just before the first clip of the sprite. */
const HEAD_S = Math.min(0.3, (BANK.clips[0]?.start ?? 0.3) - 0.002)

/** The sync pulse as written at `sampleRate`: a Hann-windowed sine burst, peak 0.5. */
export function markerWave(sampleRate: number, m: { hz: number; ms: number } = BANK.marker): Float32Array {
  const n = Math.max(2, Math.round((m.ms / 1000) * sampleRate))
  const w = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const hann = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1))
    w[i] = 0.5 * Math.sin((2 * Math.PI * m.hz * i) / sampleRate) * hann
  }
  return w
}

/**
 * Where the sync pulse starts in decoded audio (s), to a fraction of a sample, and how well it matched
 * (normalised correlation, 1 = identical). Searches the first `searchS` seconds: by default the silent head
 * before the first clip, which holds the pulse for any codec delay under ~65 ms (MP3 leaves at most ~50 ms).
 */
export function findMarker(x: Float32Array, sampleRate: number, m: { hz: number; ms: number } = BANK.marker, searchS = HEAD_S): { at: number; score: number } {
  const w = markerWave(sampleRate, m)
  const n = w.length
  const last = Math.min(x.length, Math.round(searchS * sampleRate)) - n
  let ww = 0
  for (let i = 0; i < n; i++) ww += w[i]! * w[i]!
  let best = -Infinity
  let bestK = -1
  const c = new Float32Array(Math.max(0, last + 1))
  for (let k = 0; k <= last; k++) {
    let acc = 0
    for (let i = 0; i < n; i++) acc += x[k + i]! * w[i]!
    c[k] = acc
    if (acc > best) {
      best = acc
      bestK = k
    }
  }
  if (bestK < 0) return { at: 0, score: 0 }
  let xx = 0
  for (let i = 0; i < n; i++) xx += x[bestK + i]! * x[bestK + i]!
  const score = best / Math.sqrt(ww * Math.max(1e-12, xx))
  let frac = 0
  if (bestK > 0 && bestK < last) {
    const a = c[bestK - 1]!
    const b = c[bestK]!
    const d = c[bestK + 1]!
    const den = a - 2 * b + d
    if (den < 0) frac = (0.5 * (a - d)) / den
  }
  return { at: (bestK + frac) / sampleRate, score }
}

// ── the manifest ──────────────────────────────────────────────────────────────

const byId = new Map<string, number>(BANK.clips.map((c, i) => [c.id, i]))

export function clip(index: number): BankClip {
  const c = BANK.clips[index]
  if (!c) throw new Error(`no bank clip ${index}`)
  return c
}

export function clipIndex(id: string): number {
  const i = byId.get(id)
  if (i === undefined) throw new Error(`no bank clip ${id}`)
  return i
}

/** Clip indices of a group ('cash.la', 'hiss', ...); empty for an unknown group. */
export function groupClips(name: string): readonly number[] {
  return BANK.groups[name] ?? []
}

/** A clip's place in the decoded buffer (s): the manifest start plus the measured codec delay. */
export function clipRegion(b: SampleBank, index: number): { offset: number; dur: number } {
  const c = clip(index)
  return { offset: Math.max(0, c.start + b.delay), dur: c.dur }
}
