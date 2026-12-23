// Offline rendering through the real engine (cooldowns, voice limits, mix) into an AudioBuffer,
// plus analysis and WAV encoding. Used by lab/audio.ts and the render self-test.
import { CUES, type CueName, type CueParamMap } from './cues.ts'
import { createAudio, type AudioEngine } from './engine.ts'
import { loadPhrases } from './phrasebank.ts'
import { loadSamples } from './samples.ts'

export interface RenderOptions {
  sampleRate?: number
  /** Master limiter + soft clip. Cue renders default to off (raw cue peaks); scripts default to on. */
  limiter?: boolean
  /** Held cues: how long to hold before stop (ms). */
  holdMs?: number
  /** Silence kept after the cue (ms). */
  tailMs?: number
  /** Wait for the recorded voices first (default true; they play only if they loaded). */
  samples?: boolean
}

export interface Analysis {
  /** Sample peak over both channels (dBFS). */
  peakDb: number
  /** RMS of the loudest 400 ms window (dBFS), a rough loudness figure. */
  loudDb: number
  /**
   * Same, on a mono sum through a 2nd-order 350 Hz high-pass: roughly what a phone speaker reproduces.
   * The figure used to balance cues against each other.
   */
  phoneDb: number
  /** Time until the signal last exceeds −60 dBFS (ms). */
  activeMs: number
  durationMs: number
}

export interface Rendered extends Analysis {
  buffer: AudioBuffer
}

const db = (x: number): number => 20 * Math.log10(Math.max(1e-9, x))

/** Loudest sliding-window mean square of `x` (window `win` samples). */
function loudest(x: Float32Array, win: number): number {
  let acc = 0
  let best = 0
  for (let i = 0; i < x.length; i++) {
    acc += x[i]! * x[i]!
    if (i >= win) acc -= x[i - win]! * x[i - win]!
    if (i >= win - 1 && acc > best) best = acc
  }
  if (x.length < win) best = acc
  return Math.max(0, best) / Math.min(win, Math.max(1, x.length))
}

export function analyze(buf: AudioBuffer): Analysis {
  const sr = buf.sampleRate
  const n = buf.length
  const chans: Float32Array[] = []
  for (let c = 0; c < buf.numberOfChannels; c++) chans.push(buf.getChannelData(c))
  let peak = 0
  let lastLoud = 0
  const thresh = Math.pow(10, -60 / 20)
  const mono = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    let s = 0
    for (const ch of chans) {
      const v = ch[i]!
      const a = Math.abs(v)
      if (a > peak) peak = a
      if (a > thresh) lastLoud = i
      s += v
    }
    mono[i] = s / chans.length
  }
  const win = Math.max(1, Math.floor(sr * 0.4))
  // Stereo loudness: mean of per-channel loudest windows.
  let loud = 0
  for (const ch of chans) loud += loudest(ch, win) / chans.length
  // Phone weighting: RBJ high-pass, 350 Hz, Q 0.707.
  const w0 = (2 * Math.PI * 350) / sr
  const cw = Math.cos(w0)
  const alpha = Math.sin(w0) / (2 * Math.SQRT1_2)
  const a0 = 1 + alpha
  const b0 = (1 + cw) / 2 / a0
  const b1 = -(1 + cw) / a0
  const a1 = (-2 * cw) / a0
  const a2 = (1 - alpha) / a0
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  for (let i = 0; i < n; i++) {
    const x = mono[i]!
    const y = b0 * x + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2
    x2 = x1
    x1 = x
    y2 = y1
    y1 = y
    mono[i] = y
  }
  return {
    peakDb: db(peak),
    loudDb: db(Math.sqrt(loud)),
    phoneDb: db(Math.sqrt(loudest(mono, win))),
    activeMs: (lastLoud / sr) * 1000,
    durationMs: (n / sr) * 1000,
  }
}

/** How long a render waits for the recorded voices before it renders the synthesized ones (ms). */
const BANK_WAIT_MS = 10000

/**
 * Render a scripted sequence: `script` receives an offline engine (sim ms 0 = start of the file). The
 * recorded voices are loaded first (the same decoded bank the live game plays), unless `samples` is false.
 */
export async function renderScript(durationMs: number, script: (e: AudioEngine) => void, o: RenderOptions = {}): Promise<Rendered> {
  if (o.samples !== false) await Promise.race([Promise.all([loadSamples(), loadPhrases()]), new Promise((r) => setTimeout(r, BANK_WAIT_MS))])
  const sr = o.sampleRate ?? 48000
  const ctx = new OfflineAudioContext(2, Math.max(1, Math.ceil((sr * durationMs) / 1000)), sr)
  const e = createAudio({ context: ctx, storageKey: null, limiter: o.limiter ?? true })
  script(e)
  const buffer = await ctx.startRendering()
  return { buffer, ...analyze(buffer) }
}

/** Render one cue (held cues are held for `holdMs`, default the cue's renderMs). */
export function renderCue<C extends CueName>(cue: C, params?: CueParamMap[C], o: RenderOptions = {}): Promise<Rendered> {
  const def = CUES[cue]
  const lead = 50
  const hold = o.holdMs ?? def.renderMs
  const tail = o.tailMs ?? (def.held ? 1300 : 300)
  return renderScript(
    lead + hold + tail,
    (e) => {
      const h = e.play(cue, lead, params)
      if (def.held) e.stop(h, lead + hold)
    },
    { ...o, limiter: o.limiter ?? false },
  )
}

/** 16-bit PCM WAV. */
export function encodeWav(buf: AudioBuffer): Uint8Array<ArrayBuffer> {
  const ch = buf.numberOfChannels
  const n = buf.length
  const bytes = 44 + n * ch * 2
  const out = new Uint8Array(bytes)
  const v = new DataView(out.buffer)
  const str = (off: number, s: string): void => {
    for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i))
  }
  str(0, 'RIFF')
  v.setUint32(4, bytes - 8, true)
  str(8, 'WAVE')
  str(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, ch, true)
  v.setUint32(24, buf.sampleRate, true)
  v.setUint32(28, buf.sampleRate * ch * 2, true)
  v.setUint16(32, ch * 2, true)
  v.setUint16(34, 16, true)
  str(36, 'data')
  v.setUint32(40, n * ch * 2, true)
  const data: Float32Array[] = []
  for (let c = 0; c < ch; c++) data.push(buf.getChannelData(c))
  let off = 44
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < ch; c++) {
      const s = Math.max(-1, Math.min(1, data[c]![i]!))
      v.setInt16(off, Math.round(s < 0 ? s * 0x8000 : s * 0x7fff), true)
      off += 2
    }
  }
  return out
}

export function bytesToBase64(bytes: Uint8Array): string {
  let s = ''
  const step = 0x8000
  for (let i = 0; i < bytes.length; i += step) s += String.fromCharCode(...bytes.subarray(i, i + step))
  return btoa(s)
}
