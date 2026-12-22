// Frame pacing (src/game/pacing.ts): the display refresh estimate and the ~60 fps cap, the dynamic-resolution
// governor (steps down only for a slow GPU, never for a busy main thread) and the late-input hold at window closes.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { bap, flow, render, round as tuning, rules } from '../src/tuning.ts'
import { HOLD_EPS, InputHold, RefreshMeter, ResolutionGovernor, holdTarget, percentile, runCatchUpSlice, windowClose, type CatchUpCursor } from '../src/game/pacing.ts'
import { Harness } from '../src/sim/simulate.ts'
import { Rng } from '../src/sim/rng.ts'
import { Round } from '../src/sim/round.ts'
import { ATTRACT, BAP_KO, Bot, CLEAN_KO, FLINCH, LOSS, SPAM, TIE, WHIFF } from '../src/sim/bot.ts'
import type { GameEvent } from '../src/sim/types.ts'

/** Feed `n` back-to-back rAF callbacks `periodMs` apart; returns the times the meter would draw at. */
function run(meter: RefreshMeter, periodMs: number, n: number, t0 = 0, force: (t: number) => boolean = () => false, gpuMs = Number.NaN): number[] {
  const drawn: number[] = []
  let last = Number.NaN
  for (let k = 0; k < n; k++) {
    const t = t0 + k * periodMs
    meter.tick(t, false, gpuMs)
    if (meter.shouldDraw(t, last, force(t))) {
      drawn.push(t)
      last = t
    }
  }
  return drawn
}
const meterOf = (): RefreshMeter => new RefreshMeter(render.refresh, render.targetFrameMs)

describe('refresh meter and the drawn-frame cadence', () => {
  test('percentile is nearest-rank', () => {
    assert.equal(percentile([5, 1, 4, 2, 3], 20), 1)
    assert.equal(percentile([5, 1, 4, 2, 3], 50), 3)
    assert.equal(percentile([5, 1, 4, 2, 3], 100), 5)
    assert.ok(Number.isNaN(percentile([], 50)))
  })

  // the fewest drawn frames that keep about 60 fps, evenly spaced
  for (const [hz, stride] of [[30, 1], [56, 1], [60, 1], [90, 1], [110, 1], [120, 2], [144, 2], [165, 2], [180, 3], [240, 4]] as const) {
    test(`${hz} Hz: period measured, ${stride === 1 ? 'every refresh draws' : `every ${stride}${stride === 2 ? 'nd' : stride === 3 ? 'rd' : 'th'} refresh draws`}`, () => {
      const m = meterOf()
      const p = 1000 / hz
      run(m, p, 200)
      assert.ok(Math.abs(m.periodMs - p) < 1e-6, `period ${m.periodMs}`)
      assert.equal(m.stride, stride)
      assert.ok(Math.abs(m.budgetMs - p * stride) < 1e-6)
      const drawn = run(m, p, 600, 200 * p)
      const gaps = drawn.slice(1).map((t, i) => t - drawn[i]!)
      assert.ok(gaps.every((g) => Math.abs(g - p * stride) < 1e-6), `evenly spaced: ${[...new Set(gaps.map((g) => g.toFixed(2)))]}`)
      const fps = 1000 / (p * stride)
      if (hz >= 60) {
        assert.ok(fps >= 58.4, `never under about 60 fps: ${fps}`)
        assert.ok(1000 / (p * (stride + 1)) < 58.4, `and no more frames than that: every ${stride + 1}th would be ${1000 / (p * (stride + 1))}`)
      }
    })
  }

  test('a 120 Hz period measured a little long (8.5 ms) still draws every second refresh', () => {
    const m = meterOf()
    run(m, 8.5, 200)
    assert.equal(m.stride, 2)
  })

  test('long frames do not read as a slower display (a 60 Hz phone missing every other vsync)', () => {
    const m = meterOf()
    let t = 0
    for (let k = 0; k < 300; k++) {
      t += k % 2 ? 1000 / 30 : 1000 / 60
      m.tick(t)
    }
    assert.ok(Math.abs(m.periodMs - 1000 / 60) < 1e-6)
    assert.equal(m.stride, 1)
  })

  test('no cap until 30 intervals were seen; gaps (a stopped loop) are not intervals', () => {
    const m = meterOf()
    run(m, 1000 / 120, 20)
    assert.ok(Number.isNaN(m.periodMs))
    assert.equal(m.stride, 1)
    // 40 more callbacks, each after a gap (the loop was asleep): still nothing measured
    for (let k = 0; k < 40; k++) m.tick(10000 + k * 500, true)
    assert.ok(Number.isNaN(m.periodMs))
  })

  test('120 Hz: input forces the very next refresh to draw, then the cadence resumes from it', () => {
    const m = meterOf()
    const p = 1000 / 120
    run(m, p, 120)
    const inputAt = 120 * p + 3 * p // the 4th callback after warm-up
    const drawn = run(m, p, 24, 120 * p, (t) => Math.abs(t - inputAt) < 1e-6)
    assert.ok(drawn.some((t) => Math.abs(t - inputAt) < 1e-6), 'the refresh after the input draws')
    const after = drawn.filter((t) => t > inputAt + 1e-6)
    assert.ok(Math.abs(after[0]! - (inputAt + 2 * p)) < 1e-6, 'next draw two refreshes later')
  })

  test('a GPU that misses every other refresh is not a 30 Hz display: the period stays at the floor', () => {
    const p60 = 1000 / 60
    for (const gpu of [25, Number.NaN]) {
      const m = meterOf()
      run(m, p60, 60) // the poster: nothing drawn yet
      assert.ok(Math.abs(m.floorMs - p60) < 1e-6)
      run(m, 2 * p60, 400, 60 * p60, () => false, gpu) // every frame takes two refreshes, the GPU busy (or no timer)
      assert.ok(Math.abs(m.periodMs - p60) < 1e-6, `gpu ${gpu}: period ${m.periodMs}`)
      assert.ok(Math.abs(m.budgetMs - p60) < 1e-6, 'so the governor judges frames against 16.7 ms')
      assert.ok(Math.abs(m.estimateMs - 2 * p60) < 1e-6, 'though it measured 33.3')
    }
  })

  test('a longer cadence with the GPU mostly idle is the display (a phone dropping to 30 Hz), and back', () => {
    const p60 = 1000 / 60
    const m = meterOf()
    run(m, p60, 60)
    run(m, 2 * p60, 200, 60 * p60, () => false, 6)
    assert.ok(Math.abs(m.periodMs - 2 * p60) < 1e-6, `period ${m.periodMs}`)
    assert.ok(Math.abs(m.floorMs - p60) < 1e-6, 'the floor stays')
    run(m, p60, 200, 60 * p60 + 400 * p60, () => false, 6)
    assert.ok(Math.abs(m.periodMs - p60) < 1e-6)
  })

  test('a first estimate the GPU may have made long presumes the cap; a light GPU or no timer takes it (a 30 Hz screen)', () => {
    const p30 = 1000 / 30
    const busy = meterOf()
    run(busy, p30, 100, 0, () => false, 25)
    assert.equal(busy.periodMs, render.targetFrameMs)
    for (const gpu of [6, Number.NaN]) {
      const m = meterOf()
      run(m, p30, 100, 0, () => false, gpu)
      assert.ok(Math.abs(m.periodMs - p30) < 1e-6, `gpu ${gpu}: ${m.periodMs}`)
      assert.equal(m.stride, 1)
    }
  })

  test('trust(): a cadence a probe proved is not the GPU\'s becomes the display\'s; a faster one is still taken', () => {
    const p60 = 1000 / 60
    const m = meterOf()
    run(m, p60, 60)
    run(m, 2 * p60, 200, 60 * p60, () => false, 25)
    assert.ok(Math.abs(m.periodMs - p60) < 1e-6)
    m.trust()
    assert.ok(Math.abs(m.periodMs - 2 * p60) < 1e-6)
    run(m, 2 * p60, 200, 60 * p60 + 400 * p60, () => false, 25)
    assert.ok(Math.abs(m.periodMs - 2 * p60) < 1e-6, 'it stays trusted')
    run(m, 3 * p60, 200, 2000 * p60, () => false, 40)
    assert.ok(Math.abs(m.periodMs - 2 * p60) < 1e-6, 'but no longer cadence the GPU makes')
    run(m, p60, 200, 4000 * p60, () => false, 8)
    assert.ok(Math.abs(m.periodMs - p60) < 1e-6)
  })

  test('a faster display seen later lowers the floor (an adaptive screen going from 60 to 120 Hz)', () => {
    const m = meterOf()
    run(m, 1000 / 60, 60)
    run(m, 1000 / 120, 200, 1000)
    assert.ok(Math.abs(m.floorMs - 1000 / 120) < 1e-6)
    assert.equal(m.stride, 2)
  })
})

const G = { minScale: render.minRenderScale, ...render.governor }

/** Drive the governor with drawn frames; `frame(k, t)` gives each frame's numbers. Returns the scale per frame. */
function drive(gov: ResolutionGovernor, n: number, frame: (k: number, t: number, scale: number) => { interval: number; work: number; gpu: number; budget?: number }): number[] {
  const scales: number[] = []
  let t = 0
  for (let k = 0; k < n; k++) {
    const f = frame(k, t, gov.scale)
    t += f.interval
    scales.push(gov.frame({ t, intervalMs: f.interval, workMs: f.work, gpuMs: f.gpu, budgetMs: f.budget ?? 1000 / 60 }))
  }
  return scales
}

describe('dynamic resolution governor', () => {
  test('CPU-bound (a throttled phone: 36 ms frames, 30 ms of main-thread work, GPU 3 ms) keeps full resolution', () => {
    for (const gpu of [3, Number.NaN]) {
      const gov = new ResolutionGovernor(G)
      const scales = drive(gov, 1500, () => ({ interval: 36, work: 30, gpu }))
      assert.deepEqual([...new Set(scales)], [1], `gpu ${gpu}`)
    }
  })

  test('a starved GPU that reads long (CPU submits slowly) is not GPU-bound while the main thread is busy', () => {
    const gov = new ResolutionGovernor(G)
    assert.deepEqual([...new Set(drive(gov, 1500, () => ({ interval: 36, work: 30, gpu: 20 })))], [1])
  })

  test('GPU-bound (idle main thread, GPU over budget): steps down while that helps, back up when there is headroom', () => {
    const gov = new ResolutionGovernor(G)
    // GPU time scales with pixels; frames are max(work, gpu) rounded up to 60 Hz vsyncs
    const vsync = 1000 / 60
    const frame = (gpuFull: number) => (_k: number, _t: number, s: number) => {
      const gpu = gpuFull * s * s
      return { interval: Math.ceil(Math.max(4, gpu) / vsync - 1e-9) * vsync, work: 4, gpu }
    }
    const down = drive(gov, 1200, frame(24))
    const lowest = Math.min(...down)
    assert.ok(lowest < 1 && lowest >= render.minRenderScale, `stepped down to ${lowest}`)
    assert.ok(24 * lowest * lowest <= vsync, 'down to where a frame fits one vsync')
    assert.equal(down.at(-1), lowest, 'and stays there while the GPU needs it')
    // the GPU load goes away (a lighter shot): back up to full resolution, a tenth at a time
    const up = drive(gov, 2000, frame(6))
    assert.equal(up.at(-1), 1)
  })

  test('a step down that buys nothing is undone, and step-downs back off (doubling)', () => {
    const gov = new ResolutionGovernor(G)
    // looks GPU-bound to the heuristic (no timer, idle main thread) but the interval never improves
    const scales = drive(gov, 4000, () => ({ interval: 36, work: 4, gpu: Number.NaN }))
    const changes = scales.map((s, i) => [i, s] as const).filter(([i, s]) => i > 0 && s !== scales[i - 1])
    const seq = changes.map(([, s]) => s)
    const cycle = [0.9, 0.8, 0.7, 1]
    assert.ok(seq.length >= 8, `probed more than once: ${seq}`)
    assert.deepEqual(seq, seq.map((_, n) => cycle[n % 4]), 'each probe tries three tenths, then undoes them all')
    const starts = changes.filter(([, s], n) => s === 0.9 && n % 4 === 0).map(([i]) => i * 36)
    const gaps = starts.slice(1).map((t, i) => t - starts[i]!)
    assert.ok(gaps.length >= 2 && gaps[1]! > gaps[0]! * 1.5, `backoff doubles: ${gaps}`)
    assert.ok(scales.filter((s) => s < 1).length / scales.length < 0.15, 'full resolution most of the time')
  })

  test('frames inside a quiet period are not judged', () => {
    const gov = new ResolutionGovernor(G)
    gov.quiet(60000)
    assert.deepEqual([...new Set(drive(gov, 1500, () => ({ interval: 40, work: 2, gpu: 38 })))], [1])
  })

  test('the budget is the display cadence: a 56 Hz screen (17.9 ms) holding its refresh is headroom, not slow', () => {
    const gov = new ResolutionGovernor(G)
    gov.scale = 0.8
    const scales = drive(gov, 2000, () => ({ interval: 17.9, work: 6, gpu: 2, budget: 17.9 }))
    assert.equal(scales.at(-1), 1)
    // the old fixed 16.7 ms target read 17.9 ms frames as slow: no step down here either
    const g2 = new ResolutionGovernor(G)
    assert.deepEqual([...new Set(drive(g2, 2000, (k) => ({ interval: 17.9 + (k % 10 === 0 ? 18 : 0), work: 9, gpu: 2, budget: 17.9 })))], [1])
  })
})

/**
 * A browser's frame pipeline on a `vsync` ms display with one frame in flight (GPU backpressure): a frame's main
 * thread takes `work` ms and its GPU `fixed + gpu x scale^2` ms; the next frame starts on the first vsync after the
 * main thread is free and the frame before has left the GPU. First `bootMs` of the poster's rAF loop (nothing
 * drawn). RefreshMeter and ResolutionGovernor wired as src/game/app.ts wires them. Returns the scale at the end,
 * the drawn fps over the last 10 s and the scale changes.
 */
function pipeline(o: { vsync?: number; gpu: number; fixed?: number; work?: number; secs?: number; timer?: boolean; bootMs?: number; spike?: (k: number) => number; load?: (t: number) => number }): { scale: number; fps: number; period: number; changes: string[]; minScale: number } {
  const vsync = o.vsync ?? 1000 / 60
  const work = o.work ?? 4
  const timer = o.timer ?? true
  const meter = new RefreshMeter(render.refresh, render.targetFrameMs)
  const gov = new ResolutionGovernor(G)
  let t = 0
  for (; t < (o.bootMs ?? 1000); t += vsync) meter.tick(t)
  gov.quiet(t + render.quietMs.boot)
  const end = t + (o.secs ?? 60) * 1000
  let gpuFree = t
  let prevGpuDone = t
  let lastDrawn = Number.NaN
  let lastGpu = Number.NaN
  let frames = 0
  let minScale = 1
  let k = 0
  const changes: string[] = []
  while (t < end) {
    k++
    meter.tick(t, false, lastGpu)
    const gpuMs = (o.fixed ?? 0) + o.gpu * (o.load?.(t) ?? 1) * gov.scale * gov.scale
    const mainDone = t + work
    const gpuDone = Math.max(mainDone, gpuFree) + gpuMs
    gpuFree = gpuDone
    if (t >= end - 10000) frames++
    const before = gov.scale
    const read = timer ? gpuMs + (o.spike?.(k) ?? 0) : Number.NaN
    gov.frame({ t, intervalMs: t - lastDrawn, workMs: work, gpuMs: read, budgetMs: meter.budgetMs })
    if (gov.cadenceNotGpu) {
      gov.cadenceNotGpu = false
      meter.trust()
    }
    if (gov.scale !== before) changes.push(`${(t / 1000).toFixed(1)}s ${gov.scale} ${gov.lastChange.why}`)
    minScale = Math.min(minScale, gov.scale)
    lastDrawn = t
    lastGpu = read
    const ready = Math.max(mainDone, prevGpuDone)
    prevGpuDone = gpuDone
    t = Math.ceil((ready + 1e-9) / vsync) * vsync
  }
  return { scale: gov.scale, fps: frames / 10, period: meter.periodMs, changes, minScale }
}

describe('dynamic resolution in a frame pipeline (the meter and the governor together)', () => {
  // perfb-3: with every frame two refreshes long, the meter read 33.3 ms as the display and nothing stepped down
  for (const timer of [true, false]) {
    for (const gpu of [20, 26, 34, 40, 50]) {
      test(`GPU-bound, ${gpu} ms of GPU per full frame, ${timer ? 'GPU timer' : 'no timer'}: steps down and frames speed up`, () => {
        const full = pipeline({ gpu, timer, secs: 2 }) // scale 1 throughout (boot quiet)
        const r = pipeline({ gpu, timer })
        assert.ok(r.minScale < 1, `stepped down: ${r.changes}`)
        assert.ok(r.fps > full.fps + 5, `faster: ${full.fps} -> ${r.fps} fps (${r.changes})`)
        assert.ok(Math.abs(r.period - 1000 / 60) < 0.5, `the meter kept the display's period: ${r.period}`)
        if (timer) {
          // with the timer it goes about as far as the GPU needs: within a tenth of where a frame fits a refresh
          const need = Math.max(render.minRenderScale, Math.floor(Math.sqrt((1000 / 60) / gpu) * 10) / 10)
          assert.ok(r.scale <= need + 0.1 + 1e-9, `at ${r.scale}, the GPU fits at ${need} (${r.changes})`)
          assert.ok(r.fps >= 45, `${r.fps} fps`)
        }
      })
    }
  }

  test('GPU readings that spike now and then (one reading in eight, 15 ms high, each held four frames) do not undo steps that work', () => {
    for (const gpu of [24, 34, 40]) {
      const r = pipeline({ gpu, spike: (k) => (Math.floor(k / 4) % 8 === 0 ? 15 : 0) })
      assert.ok(r.scale < 1 && r.fps >= 50, `GPU ${gpu}: ${r.scale}, ${r.fps} fps (${r.changes})`)
      assert.ok(r.changes.every((c) => !c.includes('undone')), r.changes.join(', '))
    }
  })

  test('GPU light (14 ms, frames already at 60 fps): full resolution', () => {
    for (const timer of [true, false]) assert.equal(pipeline({ gpu: 14, timer }).minScale, 1)
  })

  test('CPU-bound (30 ms of main-thread work, GPU 3 ms): full resolution, with or without a timer', () => {
    for (const timer of [true, false]) {
      const r = pipeline({ gpu: 3, work: 30, timer })
      assert.equal(r.minScale, 1, `${timer}: ${r.changes}`)
    }
  })

  test('a GPU whose time does not fall with resolution (vertex or fixed cost): tried, undone, backing off (doubling)', () => {
    const r = pipeline({ gpu: 2, fixed: 30, timer: true, secs: 120 })
    assert.equal(r.scale, 1, r.changes.join(', '))
    const probes = r.changes.filter((c) => c.includes('gpu-bound')).map((c) => Number.parseFloat(c))
    const gaps = probes.slice(1).map((t, i) => t - probes[i]!)
    assert.ok(gaps.length >= 2 && gaps[1]! > gaps[0]! * 1.5, `backoff doubles: ${r.changes}`)
  })

  test('the next shot\'s GPU load rising more than a tenth takes off does not stop the steps', () => {
    // 24 ms of GPU per full frame, then a heavier shot (34 ms) just after the first tenth came off
    const first = pipeline({ gpu: 24, secs: 30 }).changes[0]!
    const at = Number.parseFloat(first) * 1000 + 300
    const r = pipeline({ gpu: 24, load: (t) => (t < at ? 1 : 34 / 24), secs: 40 })
    assert.ok(r.changes.every((c) => !c.includes('undone')), r.changes.join(', '))
    assert.ok(r.scale <= 0.7 && r.fps >= 50, `${r.scale}, ${r.fps} fps (${r.changes})`)
  })

  test('a 30 Hz display with a light GPU keeps full resolution (its 33 ms frames are on budget)', () => {
    for (const timer of [true, false]) {
      const r = pipeline({ vsync: 1000 / 30, gpu: 8, timer })
      assert.equal(r.minScale, 1, r.changes.join(', '))
      assert.ok(Math.abs(r.period - 1000 / 30) < 0.5)
    }
  })

  test('a 30 Hz display measured only once frames were drawn (no poster samples), GPU 25 ms: one probe proves it, then full resolution', () => {
    const r = pipeline({ vsync: 1000 / 30, gpu: 25, timer: true, bootMs: 0, secs: 120 })
    assert.equal(r.scale, 1, r.changes.join(', '))
    assert.ok(Math.abs(r.period - 1000 / 30) < 0.5, `the meter trusts 33 ms once the smaller frames did not speed up: ${r.period}`)
    assert.equal(r.changes.filter((c) => c.includes('gpu-bound')).length, 1, `one probe: ${r.changes}`)
  })
})

const HOLD = { graceMs: tuning.graceMs, ...render.inputHold }
/** The longest delivery any hold covers. */
const COVERED = HOLD.maxMs + HOLD.graceMs - HOLD.safetyMs

describe('late-input hold at window closes', () => {
  test('no hold until enough samples; none while delivery stays within the grace', () => {
    const h = new InputHold(HOLD)
    for (let k = 0; k < HOLD.minSamples - 1; k++) h.note(1000 + k, 1000 + k + 100)
    assert.equal(h.holdMs(), 0, 'too few samples')
    const fast = new InputHold(HOLD)
    const rng = new Rng(3)
    for (let k = 0; k < 200; k++) fast.note(k * 10, k * 10 + rng.range(0, tuning.graceMs - HOLD.safetyMs))
    assert.equal(fast.holdMs(), 0)
  })

  test('the hold covers the chosen percentile of recent delays past the grace, capped', () => {
    const h = new InputHold(HOLD)
    // p95 of 32 samples: the 31st smallest
    for (let k = 0; k < HOLD.samples; k++) h.note(0, k < HOLD.samples - 2 ? 50 : 70)
    assert.equal(h.holdMs(), 70 - tuning.graceMs + HOLD.safetyMs)
    const slow = new InputHold(HOLD)
    for (let k = 0; k < HOLD.samples; k++) slow.note(0, COVERED)
    assert.equal(slow.holdMs(), HOLD.maxMs)
  })

  test('a hitch (deliveries later than any hold covers) does not prop the hold up', () => {
    const h = new InputHold(HOLD)
    for (let k = 0; k < HOLD.samples; k++) h.note(k * 100, k * 100 + 10)
    for (let k = 0; k < 12; k++) h.note(5000, 5000 + COVERED + 1 + k * 30)
    assert.equal(h.holdMs(), 0)
    assert.equal(h.hitches, 12)
    assert.equal(h.samples, HOLD.samples)
  })

  test('a slow stretch is forgotten a few gestures after it ends', () => {
    const h = new InputHold(HOLD)
    for (let k = 0; k < HOLD.samples; k++) h.note(0, 90)
    assert.equal(h.holdMs(), 90 - tuning.graceMs + HOLD.safetyMs)
    // prompt deliveries again: two left past the grace still hold (p95 is the 31st of 32), none do not
    for (let k = 0; k < HOLD.samples - 2; k++) h.note(0, 5)
    assert.ok(h.holdMs() > 0)
    for (let k = 0; k < 2; k++) h.note(0, 5)
    assert.equal(h.holdMs(), 0)
  })

  test('holdTarget: just short of the close during the hold, otherwise the time itself', () => {
    const close = 5000
    assert.equal(holdTarget(4990, close, 30), 4990)
    assert.equal(holdTarget(5000, close, 30), close - HOLD_EPS)
    assert.equal(holdTarget(5029.9, close, 30), close - HOLD_EPS)
    assert.equal(holdTarget(5030, close, 30), 5030)
    assert.equal(holdTarget(5010, close, 0), 5010, 'no hold: unchanged')
    assert.equal(holdTarget(5010, Number.NaN, 30), 5010, 'no window pending')
  })

  test('with a hold, a swipe stamped at the deadline and handled after the close still dodges at its own time', () => {
    const close = (tell: number) => tell + rules.dodge + tuning.graceMs
    for (const [hold, deliveredPastClose, dodges] of [[0, 20, false], [30, 20, true], [30, 31, false]] as const) {
      const h = new Harness({ seed: 5, introMs: 900 })
      const tell = h.until('tellStart').t
      const c = close(tell)
      // the driver: frames (and handlers) advance only as far as holdTarget allows
      for (let t = tell; t <= c + deliveredPastClose; t += 1000 / 60) h.advanceTo(holdTarget(t, c, hold))
      h.advanceTo(holdTarget(c + deliveredPastClose, c, hold))
      h.swipe(tell + rules.dodge)
      h.advanceTo(c + 200)
      const label = `hold ${hold}, delivered close + ${deliveredPastClose}`
      if (dodges) assert.deepEqual(h.last('dodge'), { type: 'dodge', t: tell + rules.dodge, dodgeMs: rules.dodge }, label)
      else {
        assert.deepEqual(h.all('dodge'), [], label)
        assert.equal(h.all('struck')[0]?.t, c, `${label}: the hit lands at the close`)
      }
    }
  })

  test('the hold never moves the timeline: with no input the hit still lands at tell + dodge + grace', () => {
    const h = new Harness({ seed: 5, introMs: 900 })
    const tell = h.until('tellStart').t
    const c = tell + rules.dodge + tuning.graceMs
    for (let t = tell; t <= c + 100; t += 1000 / 60) h.advanceTo(holdTarget(t, c, 60))
    assert.equal(h.all('struck')[0]?.t, c)
  })
})

describe('window closes (what the hold waits at)', () => {
  const closes = { durationMs: tuning.durationMs, barMs: bap.barMs }
  type Peek = { nextDeadline(): { t: number; close: boolean } | null }
  /** The round's own, private verdict: the next deadline's time when it is a window close. */
  const truth = (r: Round): number => {
    const d = (r as unknown as Peek).nextDeadline()
    return d && d.close ? d.t : Number.NaN
  }
  function check(r: Round, seen: Map<string, number>, label: string): void {
    const want = truth(r)
    const got = windowClose(r.state, r.peekDeadline(), closes)
    if (Number.isNaN(want)) assert.ok(Number.isNaN(got), `${label} at ${r.state.now} (${r.state.phase}): no close pending, got ${got}`)
    else assert.equal(got, want, `${label} at ${r.state.now} (${r.state.phase})`)
    const key = `${r.state.phase}:${Number.isNaN(want) ? 'none' : Number.isFinite(r.state.barOpenT) && want === r.state.barOpenT + bap.barMs ? 'barEnd' : 'phase'}`
    seen.set(key, (seen.get(key) ?? 0) + 1)
  }
  /** Advance to `t` through every deadline on the way, exactly at each, checking at every stop. */
  function stepTo(r: Round, t: number, seen: Map<string, number>, label: string): void {
    for (let guard = 0; guard < 1000; guard++) {
      const d = r.peekDeadline()
      if (!(d <= t)) break
      r.advanceTo(d)
      check(r, seen, label)
    }
    r.advanceTo(t)
    check(r, seen, label)
  }

  test('windowClose() agrees with the round at every frame and every deadline, bots and a random thumb alike', () => {
    const seen = new Map<string, number>()
    const plans = { ATTRACT, CLEAN_KO, LOSS, TIE, SPAM, FLINCH, WHIFF, BAP_KO }
    for (const [name, plan] of Object.entries(plans)) {
      for (let seed = 1; seed <= 6; seed++) {
        const r = new Round({ seed, introMs: 900, forceSleeper: seed % 2 === 0 })
        r.start(0)
        const bot = new Bot(plan)
        let events: GameEvent[] = []
        for (let t = 0; t < 40000 && r.state.phase !== 'over'; t += 1000 / 60) {
          for (const i of bot.step(r.state, events, t)) r.input(i)
          stepTo(r, t, seen, `${name} seed ${seed}`)
          events = r.drain()
        }
      }
    }
    // a random thumb: holds of every length (bars that open, reach their end, or are let go in and out of the
    // zone, into his guard too), swipes and taps at any time
    for (let seed = 1; seed <= 40; seed++) {
      const r = new Round({ seed, introMs: 600 })
      r.start(0)
      const rng = new Rng(seed * 7919)
      let g = 0
      let held = Number.NaN
      for (let t = 0; t < 30000 && r.state.phase !== 'over'; ) {
        t += rng.range(4, 90)
        stepTo(r, t, seen, `random seed ${seed}`)
        const x = rng.next()
        if (Number.isNaN(held) && x < 0.1) r.input({ kind: 'press', t, g: (held = ++g) })
        else if (!Number.isNaN(held) && x < 0.16) {
          r.input({ kind: 'release', t, g: held })
          held = Number.NaN
        } else if (x < 0.19) r.input({ kind: 'swipe', t, g: ++g, left: 48 })
        check(r, seen, `random seed ${seed}`)
      }
    }
    for (const key of ['tell:phase', 'counter:phase', 'finisher:phase', 'chew:barEnd', 'guard:barEnd', 'chew:none']) assert.ok((seen.get(key) ?? 0) > 0, `covered ${key}: ${[...seen]}`)
  })

  test('the bar\'s end is held too: a release stamped just before it and delivered during the hold is judged at its stamp', () => {
    for (const [hold, outcome] of [[0, 'none'], [30, 'release']] as const) {
      const h = new Harness({ seed: 5, introMs: 900 })
      h.until('chewStart')
      const g = h.press(h.state.now + 10)
      const open = h.until('barOpen').t
      const close = open + bap.barMs
      for (let t = open; t <= close + 20; t += 1000 / 60) h.advanceTo(holdTarget(t, windowClose(h.state, h.round.peekDeadline(), closes), hold))
      h.release(close - 5, g)
      h.advanceTo(close + 200)
      const b = h.all('bap')
      assert.equal(b.length, 1)
      if (outcome === 'release') assert.equal(b[0]!.release, bap.barMs - 5, `hold ${hold}: judged at its stamp`)
      else assert.ok(Number.isNaN(b[0]!.release), `hold ${hold}: the bar ran out first`)
    }
  })
})

describe('sliced catch-up', () => {
  /**
   * Run a catch-up from 1000 to `to` in slices of `budget` ms, `gap` ms apart (the app runs them back to back as
   * separate tasks); each pose costs 5 ms and each sim step 0.2 ms.
   */
  function catchUp(budget: number, to: number | ((now: number) => number), stride: number = flow.catchUp.strideMs, gap = 16): { calls: string[]; slices: number; maxSliceMs: number; cur: CatchUpCursor } {
    let now = 0
    const calls: string[] = []
    const cur: CatchUpCursor = { s: 1000, posed: 1000, poses: 1 }
    const target = typeof to === 'number' ? () => to : () => to(now)
    let slices = 0
    let maxSliceMs = 0
    for (;;) {
      slices++
      const t0 = now
      const landed = runCatchUpSlice(cur, target, stride, flow.catchUp.tailMs, budget, () => now, (t) => { calls.push(`sim ${t}`); now += 0.2 }, (t) => { calls.push(`pose ${t}`); now += 5 })
      maxSliceMs = Math.max(maxSliceMs, now - t0)
      if (landed) break
      now += gap
      if (slices > 100000) throw new Error('never landed')
    }
    return { calls, slices, maxSliceMs, cur }
  }

  test('slices make exactly the calls of one uninterrupted run (replays and scenes land identically)', () => {
    for (const stride of [flow.catchUp.strideMs, flow.catchUp.skipStrideMs]) {
      const whole = catchUp(Number.POSITIVE_INFINITY, 18000, stride)
      assert.equal(whole.slices, 1)
      const sliced = catchUp(render.catchUpSliceMs, 18000, stride)
      assert.ok(sliced.slices > 10, `sliced into ${sliced.slices}`)
      assert.deepEqual(sliced.calls, whole.calls)
      assert.deepEqual(sliced.cur, whole.cur)
      assert.ok(sliced.maxSliceMs <= render.catchUpSliceMs + 5.2 + 1e-9, `a slice overruns by at most one step: ${sliced.maxSliceMs}`)
      assert.equal(whole.calls.at(-1), 'pose 18000', 'lands on the target')
      assert.equal(whole.calls.at(-2), 'sim 18000')
    }
  })

  test('the tail poses every step; before it, every stride', () => {
    const { calls } = catchUp(Number.POSITIVE_INFINITY, 6000)
    const poses = calls.filter((c) => c.startsWith('pose')).map((c) => Number(c.slice(5)))
    const tail = poses.filter((t) => t >= 6000 - flow.catchUp.tailMs)
    const early = poses.filter((t) => t < 6000 - flow.catchUp.tailMs)
    assert.ok(early.slice(1).every((t, i) => t - early[i]! >= flow.catchUp.strideMs - 1e-6))
    assert.ok(tail.slice(1).every((t, i) => t - tail[i]! <= 1000 / 60 + 1e-6))
  })

  test('a target that follows the clock is caught (the title demo opens on time, a few frames late)', () => {
    const r = catchUp(render.catchUpSliceMs, (now) => 9000 + now, flow.catchUp.strideMs, 0.2)
    assert.ok(r.cur.s >= 9000 && r.cur.s < 9000 + 2000, `landed at ${r.cur.s}`)
  })
})
