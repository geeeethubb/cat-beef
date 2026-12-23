// The live context is made at load, suspended (a browser starts a context made outside a gesture suspended), so the
// first press only resumes it; one-shots the press asks for before it runs are played on its first running frame.
// Headless Edge starts every context running, so this path is pinned here with a fake context.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createAudio } from './engine.ts'

type Rec = Record<string | symbol, unknown>

function fakeWorld() {
  const made: FakeCtx[] = []
  const starts: number[] = []
  const param = (): Rec => {
    const p: Rec = { value: 0 }
    for (const k of ['setValueAtTime', 'setTargetAtTime', 'cancelScheduledValues', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'setValueCurveAtTime', 'cancelAndHoldAtTime']) p[k] = () => p
    return p
  }
  const node = (): Rec =>
    new Proxy(
      {
        connect(this: Rec) {
          return this
        },
        disconnect() {},
        start() {
          starts.push(1)
        },
        stop() {},
        addEventListener() {},
        buffer: null,
        curve: null,
        onended: null,
      } as Rec,
      {
        get(t, k) {
          if (k in t || typeof k === 'symbol') return t[k]
          const p = param()
          t[k] = p
          return p
        },
      },
    )
  const buffer = (ch: number, len: number, rate: number) => {
    const data = Array.from({ length: ch }, () => new Float32Array(len))
    return { numberOfChannels: ch, length: len, sampleRate: rate, duration: len / rate, getChannelData: (i: number) => data[i]!, copyToChannel() {}, copyFromChannel() {} }
  }
  class FakeCtx {
    state: 'suspended' | 'running' = 'suspended'
    currentTime = 0
    sampleRate = 48000
    baseLatency = 0
    outputLatency = 0
    destination = node()
    listener = node()
    onstatechange: (() => void) | null = null
    resumes = 0
    constructor() {
      made.push(this)
    }
    resume() {
      this.resumes++
      return Promise.resolve().then(() => {
        this.state = 'running'
        this.onstatechange?.()
      })
    }
    suspend() {
      return Promise.resolve()
    }
    createBuffer(ch: number, len: number, rate: number) {
      return buffer(ch, len, rate)
    }
    decodeAudioData() {
      return Promise.reject(new Error('no audio in the unit test'))
    }
  }
  const proto = FakeCtx.prototype as unknown as Rec
  for (const k of ['createGain', 'createBufferSource', 'createOscillator', 'createBiquadFilter', 'createStereoPanner', 'createDynamicsCompressor', 'createWaveShaper', 'createConvolver', 'createDelay', 'createAnalyser', 'createConstantSource', 'createChannelMerger', 'createChannelSplitter', 'createPanner', 'createIIRFilter'])
    proto[k] = () => node()
  return { FakeCtx, made, starts }
}

describe('the live context at load, the first press resumes it', () => {
  test('prewarm makes one suspended context; unlock resumes it without making another; the press one-shots play once it runs', async () => {
    const g = globalThis as Record<string, unknown>
    const w = fakeWorld()
    const fetch0 = g.fetch
    g.AudioContext = w.FakeCtx
    g.fetch = () => Promise.reject(new Error('offline unit test'))
    try {
      const audio = createAudio({ storageKey: null })
      audio.prewarm()
      assert.equal(w.made.length, 1, 'the context is made at load')
      assert.equal(audio.state, 'suspended', 'and starts suspended (nothing sounds before a gesture)')
      // the title reel asks for a cue before any press: nothing is kept for later (no burst at the first tap)
      assert.equal(audio.play('bapSwing', 0), null)
      // the press: the fight starts on it and its one-shot is asked for before the context runs
      audio.unlock()
      assert.equal(w.made.length, 1, 'the press makes no context')
      assert.equal(w.made[0]!.resumes, 1, 'it resumes the one made at load')
      const before = w.starts.length
      assert.equal(audio.play('bapSwing', 100), null, 'not running yet')
      await Promise.resolve()
      await Promise.resolve()
      assert.equal(audio.state, 'running')
      // the next frame: the kept one-shot starts (its late allowance from sim 100 still holds at 140)
      audio.syncClock(140)
      assert.ok(w.starts.length > before, 'the swing the press asked for sounds once the context runs')
      const after = w.starts.length
      audio.syncClock(156)
      assert.equal(w.starts.length, after, 'and only once')
    } finally {
      delete g.AudioContext
      g.fetch = fetch0
    }
  })
})
