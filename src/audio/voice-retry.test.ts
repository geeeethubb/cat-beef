// The recorded voices after a failed load (V3 pass 3: "Verify the live voice asset and fallback"): a load that failed
// (a dropped connection, a truncated download) no longer sticks for the whole session; the next call fetches again,
// and the engine makes that call on a later press (tuning audio.voiceRetry).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadSamples, samplesInfo } from './samples.ts'
import { loadPhrases, phrasesInfo } from './phrasebank.ts'

const g = globalThis as unknown as Record<string, unknown>

test('a failed voice load is fetched again on the next call, and then decodes', async () => {
  let calls = 0
  g.fetch = async (): Promise<unknown> => {
    calls++
    if (calls <= 2) throw new TypeError('Failed to fetch')
    return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(16) }
  }
  g.OfflineAudioContext = class {
    decodeAudioData(_d: ArrayBuffer, ok: (b: unknown) => void): void {
      ok({ sampleRate: 48000, duration: 10, getChannelData: () => new Float32Array(48000) })
    }
  }
  try {
    assert.equal(await loadSamples(), null)
    assert.equal(await loadPhrases(), null)
    assert.equal(samplesInfo().state, 'failed')
    assert.equal(phrasesInfo().state, 'failed')
    assert.ok(await loadSamples(), 'the bank loads on the second try')
    assert.ok(await loadPhrases(), 'the phrases load on the second try')
    assert.equal(samplesInfo().state, 'ready')
    assert.equal(phrasesInfo().state, 'ready')
    assert.equal(samplesInfo().error, undefined, 'no stale error once ready')
    assert.equal(calls, 4)
    await loadSamples()
    assert.equal(calls, 4, 'a loaded bank is not fetched again')
  } finally {
    delete g.fetch
    delete g.OfflineAudioContext
  }
})
