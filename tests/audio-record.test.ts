// Soundtrack capture (src/audio/record.ts): the recorder logs the director's audio calls in order with
// sim times, and the replay feeds them, in that order, to an engine with recorder handles mapped.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { recordingPort, replayCalls, type AudioCall } from '../src/audio/record.ts'
import type { AudioEngine } from '../src/audio/engine.ts'

/** Engine double: records the calls it receives; play() returns numbered handles. */
function fakeEngine(): { e: AudioEngine; calls: string[] } {
  const calls: string[] = []
  let n = 0
  const e = {
    play: (cue: string, at: number) => {
      calls.push(`play ${cue}@${at}`)
      return { id: ++n, cue }
    },
    stop: (h: { id: number } | null, at?: number) => calls.push(`stop ${h ? h.id : 'null'}@${at}`),
    duckAmbience: (at: number, db: number, ms: number) => calls.push(`duck@${at} ${db} ${ms}`),
    tell: (at: number, hold?: number, db?: number) => calls.push(`tell@${at} ${hold} ${db}`),
    stopAll: (at?: number) => calls.push(`stopAll@${at}`),
  } as unknown as AudioEngine
  return { e, calls }
}

describe('soundtrack recorder', () => {
  test('logs every call in order with sim times; untimed calls are stamped by now()', () => {
    const log: AudioCall[] = []
    let t = 500
    const port = recordingPort(null, log, () => t)
    const a = port.play('lawu', 1000, { syllable: 'la', intensity: 0.8 })
    const b = port.play('growl', 1040)
    port.tell(1200, 520, -10)
    port.stop(b, 1300)
    t = 1400
    port.stop(a)
    port.stopAll()
    port.duckAmbience(1500, -6, 200)
    assert.deepEqual(log, [
      { m: 'play', id: 1, cue: 'lawu', at: 1000, params: { syllable: 'la', intensity: 0.8 } },
      { m: 'play', id: 2, cue: 'growl', at: 1040 },
      { m: 'tell', at: 1200, holdMs: 520, depthDb: -10 },
      { m: 'stop', id: 2, at: 1300 },
      { m: 'stop', id: 1, at: 1400 },
      { m: 'stopAll', at: 1400 },
      { m: 'duckAmbience', at: 1500, depthDb: -6, ms: 200 },
    ])
  })

  test('params are copied: a caller mutating its object later does not change the log', () => {
    const log: AudioCall[] = []
    const port = recordingPort(null, log, () => 0)
    const params: Record<string, unknown> = { n: 1 }
    port.play('slap', 10, params)
    params.n = 2
    assert.deepEqual(log[0], { m: 'play', id: 1, cue: 'slap', at: 10, params: { n: 1 } })
  })

  test('stop with a foreign or null handle is not logged', () => {
    const log: AudioCall[] = []
    const port = recordingPort(null, log, () => 0)
    port.stop(null, 5)
    port.stop({ id: 3 }, 5)
    assert.deepEqual(log, [])
  })

  test('forwards to the inner port and maps its handles', () => {
    const inner = fakeEngine()
    const log: AudioCall[] = []
    const port = recordingPort(inner.e, log, () => 0)
    const h = port.play('growl', 100)
    port.stop(h, 300)
    assert.deepEqual(inner.calls, ['play growl@100', 'stop 1@300'])
  })

  test('replay keeps call order, shifts by fromMs and maps recorder ids to engine handles', () => {
    const log: AudioCall[] = [
      { m: 'play', id: 1, cue: 'lawu', at: 1000 },
      { m: 'play', id: 2, cue: 'growl', at: 1040 },
      { m: 'tell', at: 1200, holdMs: 520, depthDb: -10 },
      { m: 'stop', id: 2, at: 1300 },
      { m: 'play', id: 3, cue: 'lawu', at: 1600 },
      { m: 'stop', id: 1, at: 1650 },
      { m: 'stopAll', at: 1700 },
    ]
    const { e, calls } = fakeEngine()
    assert.equal(replayCalls(e, log, 1000), 3)
    assert.deepEqual(calls, ['play lawu@0', 'play growl@40', 'tell@200 520 -10', 'stop 2@300', 'play lawu@600', 'stop 1@650', 'stopAll@700'])
  })
})
