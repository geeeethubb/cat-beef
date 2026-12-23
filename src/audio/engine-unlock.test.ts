// The live context is made at load, suspended (a browser starts a context made outside a gesture suspended), so the
// first press only resumes it; one-shots the press asks for before it runs are played on its first running frame.
// Headless Edge starts every context running, so this path is pinned here with a fake context.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createAudio } from './engine.ts'
import type { CueName } from './cues.ts'
import { audio as audioTuning } from '../tuning.ts'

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

  /**
   * A phone: a touch's pointerdown does not resume the context, its touchend does. The press starts the fight on the
   * pointerdown (the free bap's swing at once, the hit 110 ms later), so after a long press both are older than their
   * 400 ms late allowance when the context starts. Kept within audio.unlockKeepMs, they sound, the oldest at once.
   */
  type Ask = readonly [cue: CueName, at: number, params?: Record<string, unknown>]
  const CLASSIC: readonly Ask[] = [['bapSwing', 1000], ['bapHit', 1110, { n: 2 }]]
  async function longPress(holdMs: number, asks: readonly Ask[] = CLASSIC): Promise<{ sources: number; voices: number }> {
    const g = globalThis as Record<string, unknown>
    const w = fakeWorld()
    const fetch0 = g.fetch
    g.AudioContext = w.FakeCtx
    g.fetch = () => Promise.reject(new Error('offline unit test'))
    try {
      const audio = createAudio({ storageKey: null })
      audio.prewarm()
      const ctx = w.made[0]!
      let touchend: () => void = () => undefined
      ctx.resume = () => {
        ctx.resumes++
        return new Promise<void>((res) => {
          touchend = () => {
            ctx.state = 'running'
            ctx.currentTime = 5
            ctx.onstatechange?.()
            res()
          }
        })
      }
      // pointerdown at sim 1000: the unlock asks, the fight starts, the bap's swing and its hit are asked for
      audio.unlock()
      for (const [cue, at, params] of asks) assert.equal(audio.play(cue, at, params as never), null)
      // frames while the finger is down: still suspended, nothing sounds
      for (let t = 1016; t < 1000 + holdMs; t += 16) audio.syncClock(t)
      const s0 = w.starts.length
      touchend()
      await Promise.resolve()
      const t1 = 1000 + holdMs
      audio.syncClock(t1)
      // the sources started on this frame and the voices sounding: the swing's and the hit's
      return { sources: w.starts.length - s0, voices: audio.info().voices }
    } finally {
      delete g.AudioContext
      g.fetch = fetch0
    }
  }

  test('a 700 ms press on a phone: the swing and the hit still sound when the context starts at touchend', async () => {
    const r = await longPress(700)
    assert.ok(r.sources > 0, 'sources started on the first running frame')
    assert.equal(r.voices, 2, 'two voices: the swing and the hit (they were 700 and 590 ms old, past their 400 ms allowance)')
  })

  test("V3: a V2 BAP held 700 ms: the pad's own swish and the slap still sound when the context starts at touchend", async () => {
    const r = await longPress(700, [['padBap', 1000], ['slap', 1115, { n: 1 }]])
    assert.ok(r.sources > 0, 'sources started on the first running frame')
    assert.equal(r.voices, 2, 'two voices: the swish and the slap')
  })

  test('a press held past audio.unlockKeepMs: its stale one-shots are dropped, not played late', async () => {
    const r = await longPress(audioTuning.unlockKeepMs + 300)
    assert.equal(r.voices, 0, 'nothing from the press sounds 1.3 s after it')
  })
})
