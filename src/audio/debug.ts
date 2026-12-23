// Audio debug log (dev flag ?audiodebug=1, or setAudioDebug(true) in tests and the lab): for every voice the engine
// starts or skips, its cue, sim time, the voice source (recorded, synth, silent), the decode state of both sprites,
// the take, its pitch ratio, how many voices were sounding on the voice bus and how many gum smacks it played.
// Kept in memory (window.__catbeefAudioDebug.log) and printed with console.debug. Off: nothing is recorded.
import type { BankState } from './samples.ts'

export type VoiceSource = 'recorded' | 'synth' | 'silent' | 'none'

export interface VoiceNote {
  /** Take id (bank clip or phrase take) the voice plays; the last one noted wins, all are kept in `takes`. */
  take?: string
  /** Playback rate (pitch ratio) of that take. */
  rate?: number
  /** A gum smack (synthesized mouth sound) was scheduled. */
  smack?: boolean
  /** The synth reports which voice it used. */
  src?: VoiceSource
}

export interface VoiceLog {
  /** 'live' (the AudioContext) or 'offline' (an OfflineAudioContext render). */
  ctx: 'live' | 'offline'
  cue: string
  /** Sim ms the play asked for, and when it starts (sim ms; later if it was late). */
  at: number
  start: number
  /** Sim ms it ends (Infinity for a held voice still held). */
  end: number
  src: VoiceSource
  bank: BankState
  phrases: BankState
  take: string | null
  takes: string[]
  rate: number | null
  /** Voices sounding on the voice bus when it starts (itself not counted). */
  voices: number
  smacks: number
  /** Why nothing played: 'bank' (the take's sprite is not decoded), 'cooldown', 'late', 'muted'. */
  skipped?: string
}

let on: boolean | null = null
const log: VoiceLog[] = []

/** Whether the debug log records (the URL flag ?audiodebug=1 is read once). */
export function audioDebug(): boolean {
  if (on === null) {
    try {
      const q = (globalThis as { location?: { search?: string } }).location?.search ?? ''
      on = new URLSearchParams(q).get('audiodebug') === '1'
    } catch {
      on = false
    }
    if (on) expose()
  }
  return on
}

export function setAudioDebug(enabled: boolean): void {
  on = enabled
  if (enabled) expose()
}

export function audioDebugLog(): VoiceLog[] {
  return log.slice()
}

export function clearAudioDebug(): void {
  log.length = 0
}

export function recordVoice(v: VoiceLog): void {
  if (!audioDebug()) return
  log.push(v)
  if (log.length > 4000) log.splice(0, log.length - 4000)
  const c = globalThis.console as Console | undefined
  c?.debug?.(
    `[audio] ${v.ctx} ${v.cue} @${v.at.toFixed(0)}${v.skipped ? ` skipped (${v.skipped})` : ''} src=${v.src} bank=${v.bank} phrases=${v.phrases} take=${v.take ?? '-'} rate=${v.rate === null ? '-' : v.rate.toFixed(3)} voices=${v.voices} smacks=${v.smacks}`,
  )
}

function expose(): void {
  const w = globalThis as { __catbeefAudioDebug?: unknown }
  w.__catbeefAudioDebug = { log, clear: clearAudioDebug }
}
