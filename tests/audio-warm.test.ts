// The post-unlock warm-up (src/audio/synth/procedural.ts warmTasks): the long buffers (chain jingle,
// box crash) are built a slice per call so the fight intro never freezes on them, and the sliced build
// must give exactly the bytes a cue's cold build gives.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { memoAdopt } from '../src/audio/dsp.ts'
import { createAudio } from '../src/audio/engine.ts'
import {
  PAW,
  SMACK_VARIANTS,
  boxCrashBuffer,
  clackBuffer,
  collarBuffer,
  crackBuffer,
  jingleBuffer,
  pawBuffer,
  slapBuffer,
  smackBuffer,
  struckBuffer,
  warmTasks,
} from '../src/audio/synth/procedural.ts'

/** Just enough of a BaseAudioContext for the procedural buffers: a sample rate and mono buffers. */
function fakeCtx(sampleRate: number): BaseAudioContext {
  return {
    sampleRate,
    createBuffer(channels: number, length: number, rate: number) {
      const data = new Float32Array(length)
      return {
        length,
        sampleRate: rate,
        numberOfChannels: channels,
        duration: length / rate,
        getChannelData: () => data,
        copyToChannel: (src: Float32Array) => data.set(src),
      }
    },
  } as unknown as BaseAudioContext
}

/** Every cached transient, by name, through the public getters. */
function allBuffers(ctx: BaseAudioContext): Map<string, AudioBuffer> {
  const m = new Map<string, AudioBuffer>()
  for (let v = 0; v < SMACK_VARIANTS; v++) {
    m.set(`smack:tk:${v}`, smackBuffer(ctx, 'tk', v))
    m.set(`smack:pop:${v}`, smackBuffer(ctx, 'pop', v))
  }
  for (let v = 0; v < 4; v++) m.set(`slap:${v}`, slapBuffer(ctx, v))
  for (let v = 0; v < PAW.variants; v++) m.set(`paw:${v}`, pawBuffer(ctx, v))
  for (let v = 0; v < 3; v++) m.set(`struck:${v}`, struckBuffer(ctx, v))
  for (let v = 0; v < 6; v++) m.set(`collar:${v}`, collarBuffer(ctx, v))
  for (let v = 0; v < 3; v++) m.set(`jingle:${v}`, jingleBuffer(ctx, v))
  for (let v = 0; v < 4; v++) m.set(`clack:${v}`, clackBuffer(ctx, v))
  m.set('crack', crackBuffer(ctx))
  for (let v = 0; v < 2; v++) m.set(`box:${v}`, boxCrashBuffer(ctx, v))
  return m
}

/** Run a warm-up to the end; returns calls per task. */
function runWarm(ctx: BaseAudioContext): number[] {
  const calls: number[] = []
  for (const task of warmTasks(ctx)) {
    let n = 1
    while (!task()) {
      n++
      assert.ok(n < 10000, 'a warm task never finishes')
    }
    calls.push(n)
  }
  return calls
}

describe('audio warm-up', () => {
  for (const sr of [48000, 44100]) {
    test(`a sliced warm build equals the cold build, byte for byte (${sr} Hz)`, () => {
      const warmCtx = fakeCtx(sr)
      runWarm(warmCtx)
      const warmed = allBuffers(warmCtx)
      const cold = allBuffers(fakeCtx(sr))
      assert.equal(warmed.size, cold.size)
      for (const [k, b] of warmed) {
        const a = b.getChannelData(0)
        const c = cold.get(k)!.getChannelData(0)
        assert.equal(a.length, c.length, k)
        assert.ok(a.some((x) => x !== 0), `${k} is not silent`)
        assert.deepEqual(new Uint32Array(a.buffer), new Uint32Array(c.buffer), k)
      }
    })
  }

  test('the warm-up covers every cached transient and slices the long ones', () => {
    const ctx = fakeCtx(48000)
    const tasks = warmTasks(ctx)
    assert.equal(tasks.length, allBuffers(fakeCtx(48000)).size, 'one task per cached buffer')
    const calls = runWarm(ctx)
    // the two box crashes and the three jingles are the long builds; each takes many short calls
    const sliced = calls.filter((n) => n > 1)
    assert.equal(sliced.length, 5, `sliced tasks: ${calls.join(',')}`)
    for (const n of calls.slice(-2)) assert.ok(n > 50, `a box crash in ${n} calls`)
  })

  test('a warm task whose buffer a cue already built stops at once', () => {
    const ctx = fakeCtx(48000)
    const before = boxCrashBuffer(ctx, 1) // a KO before the warm-up reached it
    const tasks = warmTasks(ctx)
    assert.equal(tasks[tasks.length - 1]!(), true)
    assert.equal(boxCrashBuffer(ctx, 1), before, 'the cached buffer is kept')
  })

  test('buffers prewarmed on the title context are adopted by the live one, not rebuilt', () => {
    const title = fakeCtx(48000)
    runWarm(title)
    const prebuilt = allBuffers(title)
    const live = fakeCtx(48000)
    const kept = boxCrashBuffer(live, 0) // a cue already built one: adoption keeps it
    assert.equal(memoAdopt(title, live), prebuilt.size - 1)
    for (const [k, b] of allBuffers(live)) {
      if (k === 'box:0') assert.equal(b, kept, k)
      else assert.equal(b, prebuilt.get(k), k)
    }
    assert.equal(memoAdopt(fakeCtx(48000), live), 0, 'nothing to adopt from a fresh context')
  })

  test('no single warm call is a long task', () => {
    const ctx = fakeCtx(48000)
    let worst = 0
    for (const task of warmTasks(ctx)) {
      for (;;) {
        const t0 = performance.now()
        const done = task()
        worst = Math.max(worst, performance.now() - t0)
        if (done) break
      }
    }
    // before slicing one box crash call took 75-107 ms in Edge on the dev desktop; a slice is ~1 ms
    assert.ok(worst < 40, `worst warm call ${worst.toFixed(1)} ms`)
  })

  for (const liveRate of [44100, 48000]) {
    test(`a ${liveRate} Hz live context adopts the 48 kHz title prewarm and builds nothing in the fight`, async () => {
      const g = globalThis as Record<string, unknown>
      const built: number[] = [] // lengths of the buffers the live context creates
      const param = () => ({ value: 0, setValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} })
      const node = () => ({ gain: param(), connect() {}, disconnect() {} })
      class Offline {
        readonly sampleRate: number
        constructor(_channels: number, _length: number, rate: number) {
          this.sampleRate = rate
        }
        createBuffer = (fakeCtx(48000) as unknown as { createBuffer: (...a: number[]) => unknown }).createBuffer
      }
      class Live {
        readonly sampleRate = liveRate
        state = 'suspended'
        currentTime = 0
        destination = {}
        onstatechange: unknown = null
        createGain = node
        createDynamicsCompressor = () => ({ ...node(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() })
        createWaveShaper = () => ({ ...node(), curve: null, oversample: 'none' })
        createBufferSource = () => ({ ...node(), buffer: null, start() {} })
        createBuffer(channels: number, length: number, rate: number) {
          built.push(length)
          return fakeCtx(rate).createBuffer(channels, length, rate)
        }
        resume = () => Promise.resolve()
      }
      g.OfflineAudioContext = Offline
      g.AudioContext = Live
      const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
      try {
        const audio = createAudio({ storageKey: null })
        audio.prewarm()
        for (let n = 0; audio.info().warmLeft > 0; n++) {
          assert.ok(n < 2000, 'the title prewarm never finishes')
          await wait(5)
        }
        audio.unlock() // the title tap
        assert.equal(audio.info().sampleRate, liveRate)
        assert.equal(audio.info().prewarmed, warmTasks(fakeCtx(48000)).length, 'every prewarmed buffer is adopted')
        await wait(40)
        assert.equal(audio.info().warmLeft, 0)
        assert.deepEqual(built, [1], 'the live context builds only the one-sample unlock buffer')
      } finally {
        delete g.OfflineAudioContext
        delete g.AudioContext
      }
    })
  }
})
