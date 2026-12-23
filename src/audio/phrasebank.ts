// Cash's chew phrases: whole recorded yowls in a second small sprite, public/assets/audio/phrases.mp3, described by
// the generated manifest samples/phrases.ts (jaw annotations included). Loaded like the voice bank (samples.ts):
// once per page, in the background from the title screen or the first tap, decoded on a 1-sample offline context
// so the live context and every offline render play the same AudioBuffer. Until it is ready, or if it fails, the
// chew is silent (the jaw still follows the annotations): no synthesized voice stands in for it.
import { audio as tuning } from '../tuning.ts'
import { findMarker, type BankState } from './samples.ts'
import { PHRASES, type PhraseTake } from './samples/phrases.ts'

export interface PhraseBank {
  readonly buffer: AudioBuffer
  /** Measured codec delay (s), added to every take's start. */
  readonly delay: number
}

export interface PhrasesInfo {
  state: BankState
  fetchMs: number
  decodeMs: number
  bytes: number
  delayMs: number
  markerScore: number
  sampleRate: number
  /** Decoded length (s), 0 before. */
  seconds: number
  error?: string
}

let base: string | null = null
let enabled = true
let bank: PhraseBank | null = null
let pending: Promise<PhraseBank | null> | null = null
const info: PhrasesInfo = { state: 'idle', fetchMs: 0, decodeMs: 0, bytes: 0, delayMs: 0, markerScore: 0, sampleRate: 0, seconds: 0 }

/** Where phrases.mp3 lives (a directory URL). Default: assets/audio/ next to the page. */
export function setPhrasesBase(url: string): void {
  base = url.endsWith('/') ? url : `${url}/`
}

/** Switch the recorded phrases off (the chew is silent) or back on. */
export function setPhrasesEnabled(on: boolean): void {
  enabled = on
  if (info.state === 'off' && on) info.state = bank ? 'ready' : pending ? 'loading' : 'idle'
  else if (!on) info.state = 'off'
}

/** The decoded phrases, or null while loading, after a failure, or when switched off. */
export function phraseBank(): PhraseBank | null {
  return enabled ? bank : null
}

export function phrasesInfo(): PhrasesInfo {
  return { ...info }
}

/** Tests: install a phrase bank (or none) without fetching. */
export function setPhraseBankForTest(b: PhraseBank | null): void {
  bank = b
  pending = b ? Promise.resolve(b) : null
  info.state = b ? 'ready' : 'idle'
}

export const PHRASE_TAKES: readonly PhraseTake[] = PHRASES.takes

export function phraseTake(index: number): PhraseTake {
  const t = PHRASES.takes[index]
  if (!t) throw new Error(`no phrase take ${index}`)
  return t
}

/** A take's place in the decoded buffer (s): the manifest start plus the measured codec delay. */
export function takeRegion(b: PhraseBank, index: number): { offset: number; dur: number } {
  const t = phraseTake(index)
  return { offset: Math.max(0, t.start + b.delay), dur: t.dur }
}

type Ctors = { OfflineAudioContext?: typeof OfflineAudioContext; webkitOfflineAudioContext?: typeof OfflineAudioContext }

function decode(ctx: BaseAudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise((resolve, reject) => {
    const p = ctx.decodeAudioData(data, resolve, (e) => reject(e ?? new Error('decode failed')))
    if (p && typeof (p as Promise<AudioBuffer>).then === 'function') (p as Promise<AudioBuffer>).then(resolve, reject)
  })
}

/**
 * Fetch and decode the phrases once (every call shares the load in flight or done); null if this browser cannot or it
 * failed. After a failure the next call fetches again.
 */
export function loadPhrases(ctx?: BaseAudioContext | null): Promise<PhraseBank | null> {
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
  const url = new URL(PHRASES.file, dir).href
  const now = (): number => g.performance?.now() ?? Date.now()
  const t0 = now()
  info.state = enabled ? 'loading' : 'off'
  pending = (async () => {
    try {
      const res = await g.fetch!(url, { priority: 'low' } as RequestInit)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = await res.arrayBuffer()
      const t1 = now()
      info.fetchMs = t1 - t0
      info.bytes = data.byteLength
      const buffer = await decode(decoder, data)
      info.decodeMs = now() - t1
      const head = Math.min(0.3, (PHRASES.takes[0]?.start ?? 0.3) - 0.002)
      const m = findMarker(buffer.getChannelData(0), buffer.sampleRate, PHRASES.marker, head)
      const delay = m.score >= 0.5 ? m.at - PHRASES.marker.at : 0
      info.delayMs = delay * 1000
      info.markerScore = m.score
      info.sampleRate = buffer.sampleRate
      info.seconds = buffer.duration
      bank = { buffer, delay }
      delete info.error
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
