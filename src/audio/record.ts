// Soundtrack capture for deterministic recordings. A headless capture cannot play sound, so in capture
// mode the director's AudioPort is wrapped by a recorder: every call is logged with its sim time, and
// the log is replayed afterwards, in call order, into an engine on an OfflineAudioContext. The real
// engine, cue table and mix render it, so the file is what a player hears for that round
// (tools/review-pack.mjs muxes it into round.mp4).
//
// Call order matters: tell() and stopAll() act on the voices that exist when they are called, so the
// replay must never schedule every play first.
import type { AudioEngine } from './engine.ts'
import type { CueName } from './cues.ts'

export type AudioCall =
  | { m: 'play'; id: number; cue: string; at: number; params?: Record<string, unknown> }
  | { m: 'stop'; id: number; at: number }
  | { m: 'duckAmbience'; at: number; depthDb: number; ms: number }
  | { m: 'tell'; at: number; holdMs?: number; depthDb?: number }
  | { m: 'stopAll'; at: number }

/** Same shape as the director's AudioPort (kept structural so this module does not import the game). */
export interface RecordablePort {
  play(cue: string, atSimMs: number, params?: Record<string, unknown>): unknown
  stop?(handle: unknown, atSimMs?: number): void
  duckAmbience?(atSimMs: number, depthDb: number, ms: number): void
  tell?(atSimMs: number, holdMs?: number, depthDb?: number): void
  stopAll?(atSimMs?: number): void
}

interface RecHandle {
  readonly rec: number
}

/**
 * Wrap `inner` (may be null) so every call is also appended to `log`. `now` stamps calls that leave
 * their time out. play() returns a recorder handle whatever `inner` returned (a locked engine returns
 * null), so later stop() calls are still logged against the right voice.
 */
export function recordingPort(inner: RecordablePort | null, log: AudioCall[], now: () => number): Required<RecordablePort> {
  let next = 1
  const innerOf = new Map<number, unknown>()
  return {
    play(cue, atSimMs, params) {
      const id = next++
      log.push({ m: 'play', id, cue, at: atSimMs, ...(params ? { params: { ...params } } : {}) })
      innerOf.set(id, inner ? inner.play(cue, atSimMs, params) : null)
      return { rec: id } satisfies RecHandle
    },
    stop(handle, atSimMs) {
      const id = (handle as RecHandle | null)?.rec
      if (typeof id !== 'number') return
      log.push({ m: 'stop', id, at: atSimMs ?? now() })
      const h = innerOf.get(id)
      if (h) inner?.stop?.(h, atSimMs)
    },
    duckAmbience(atSimMs, depthDb, ms) {
      log.push({ m: 'duckAmbience', at: atSimMs, depthDb, ms })
      inner?.duckAmbience?.(atSimMs, depthDb, ms)
    },
    tell(atSimMs, holdMs, depthDb) {
      log.push({ m: 'tell', at: atSimMs, ...(holdMs === undefined ? {} : { holdMs }), ...(depthDb === undefined ? {} : { depthDb }) })
      inner?.tell?.(atSimMs, holdMs, depthDb)
    },
    stopAll(atSimMs) {
      log.push({ m: 'stopAll', at: atSimMs ?? now() })
      inner?.stopAll?.(atSimMs)
    },
  }
}

/**
 * Replay `log` into `e` (an engine on an OfflineAudioContext, sim ms 0 = context 0 s), shifting every
 * time by -fromMs. Calls stay in their original order. Returns how many plays were replayed.
 */
export function replayCalls(e: AudioEngine, log: readonly AudioCall[], fromMs = 0): number {
  const handles = new Map<number, ReturnType<AudioEngine['play']>>()
  let plays = 0
  for (const c of log) {
    const at = c.at - fromMs
    switch (c.m) {
      case 'play':
        handles.set(c.id, e.play(c.cue as CueName, at, c.params as never))
        plays++
        break
      case 'stop':
        e.stop(handles.get(c.id), at)
        break
      case 'duckAmbience':
        e.duckAmbience(at, c.depthDb, c.ms)
        break
      case 'tell':
        e.tell(at, c.holdMs, c.depthDb)
        break
      case 'stopAll':
        e.stopAll(at)
        break
    }
  }
  return plays
}
