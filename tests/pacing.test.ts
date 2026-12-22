// Frame pacing (src/game/pacing.ts): the display refresh estimate and the ~60 fps cap, the dynamic-resolution
// governor (steps down only for a slow GPU, never for a busy main thread) and the late-input hold at window closes.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { flow, render, round as tuning, rules } from '../src/tuning.ts'
import { HOLD_EPS, InputHold, RefreshMeter, ResolutionGovernor, holdTarget, percentile, runCatchUpSlice, type CatchUpCursor } from '../src/game/pacing.ts'
import { Harness } from '../src/sim/simulate.ts'
import { Rng } from '../src/sim/rng.ts'

/** Feed `n` back-to-back rAF callbacks `periodMs` apart; returns the times the meter would draw at. */
function run(meter: RefreshMeter, periodMs: number, n: number, t0 = 0, force: (t: number) => boolean = () => false): number[] {
  const drawn: number[] = []
  let last = Number.NaN
  for (let k = 0; k < n; k++) {
    const t = t0 + k * periodMs
    meter.tick(t)
    if (meter.shouldDraw(t, last, force(t))) {
      drawn.push(t)
      last = t
    }
  }
  return drawn
}

describe('refresh meter and the 60 fps cap', () => {
  test('percentile is nearest-rank', () => {
    assert.equal(percentile([5, 1, 4, 2, 3], 20), 1)
    assert.equal(percentile([5, 1, 4, 2, 3], 50), 3)
    assert.equal(percentile([5, 1, 4, 2, 3], 100), 5)
    assert.ok(Number.isNaN(percentile([], 50)))
  })

  for (const [hz, stride] of [[30, 1], [56, 1], [60, 1], [90, 1], [120, 2], [144, 2], [240, 4]] as const) {
    test(`${hz} Hz: period measured, every ${stride === 1 ? '' : `${stride}nd/th `}refresh draws`, () => {
      const m = new RefreshMeter({ capMs: render.targetFrameMs })
      const p = 1000 / hz
      run(m, p, 200)
      assert.ok(Math.abs(m.periodMs - p) < 1e-6, `period ${m.periodMs}`)
      assert.equal(m.stride, stride)
      assert.ok(Math.abs(m.budgetMs - p * stride) < 1e-6)
      const drawn = run(m, p, 600, 200 * p)
      const gaps = drawn.slice(1).map((t, i) => t - drawn[i]!)
      assert.ok(gaps.every((g) => Math.abs(g - p * stride) < 1e-6), `evenly spaced: ${[...new Set(gaps.map((g) => g.toFixed(2)))]}`)
      // 90 Hz keeps every refresh (45 fps or an uneven 2-1 cadence would be worse); 120 Hz and up draw ~60-72 fps
      if (hz >= 120) assert.ok(1000 / (p * stride) <= 73, 'at most about 60-72 fps')
    })
  }

  test('long frames do not read as a slower display (a 60 Hz phone missing every other vsync)', () => {
    const m = new RefreshMeter()
    let t = 0
    for (let k = 0; k < 300; k++) {
      t += k % 2 ? 1000 / 30 : 1000 / 60
      m.tick(t)
    }
    assert.ok(Math.abs(m.periodMs - 1000 / 60) < 1e-6)
    assert.equal(m.stride, 1)
  })

  test('no cap until 30 intervals were seen; gaps (a stopped loop) are not intervals', () => {
    const m = new RefreshMeter()
    run(m, 1000 / 120, 20)
    assert.ok(Number.isNaN(m.periodMs))
    assert.equal(m.stride, 1)
    // 40 more callbacks, each after a gap (the loop was asleep): still nothing measured
    for (let k = 0; k < 40; k++) m.tick(10000 + k * 500, true)
    assert.ok(Number.isNaN(m.periodMs))
  })

  test('120 Hz: input forces the very next refresh to draw, then the cadence resumes from it', () => {
    const m = new RefreshMeter()
    const p = 1000 / 120
    run(m, p, 120)
    const inputAt = 120 * p + 3 * p // the 4th callback after warm-up
    const drawn = run(m, p, 24, 120 * p, (t) => Math.abs(t - inputAt) < 1e-6)
    assert.ok(drawn.some((t) => Math.abs(t - inputAt) < 1e-6), 'the refresh after the input draws')
    const after = drawn.filter((t) => t > inputAt + 1e-6)
    assert.ok(Math.abs(after[0]! - (inputAt + 2 * p)) < 1e-6, 'next draw two refreshes later')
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

const HOLD = { graceMs: tuning.graceMs, ...render.inputHold }

describe('late-input hold at window closes', () => {
  test('no hold until enough samples; none while delivery stays within the grace', () => {
    const h = new InputHold(HOLD.samples)
    for (let k = 0; k < HOLD.minSamples - 1; k++) h.note(1000 + k, 1000 + k + 200)
    assert.equal(h.holdMs(HOLD), 0, 'too few samples')
    const fast = new InputHold(HOLD.samples)
    const rng = new Rng(3)
    for (let k = 0; k < 200; k++) fast.note(k * 10, k * 10 + rng.range(0, tuning.graceMs - HOLD.safetyMs))
    assert.equal(fast.holdMs(HOLD), 0)
  })

  test('the hold covers the chosen percentile of recent delays past the grace, capped', () => {
    const h = new InputHold(HOLD.samples)
    for (let k = 0; k < 64; k++) h.note(0, k < 60 ? 50 : 99) // p95 of 64 samples: the 61st smallest = 99
    assert.equal(h.holdMs(HOLD), 99 - tuning.graceMs + HOLD.safetyMs)
    const slow = new InputHold(HOLD.samples)
    for (let k = 0; k < 64; k++) slow.note(0, 400)
    assert.equal(slow.holdMs(HOLD), HOLD.maxMs)
    // the window forgets: 64 prompt deliveries later the hold is gone again
    for (let k = 0; k < 64; k++) slow.note(0, 5)
    assert.equal(slow.holdMs(HOLD), 0)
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
