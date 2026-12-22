// Frame pacing for the browser driver (src/game/app.ts): the display's refresh estimate and the ~60 fps cap
// on faster screens, the dynamic-resolution governor, and the late-input hold at window closes. Pure and
// clock-free (callers pass every time in, in ms), so node --test drives them with synthetic frame and input
// series (tests/pacing.test.ts).

/** Nearest-rank p-th percentile (0-100) of `xs`; NaN when empty. */
export function percentile(xs: readonly number[], p: number): number {
  if (xs.length === 0) return Number.NaN
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))]!
}

/** Fixed-size window of the latest samples. */
class Window {
  readonly xs: number[] = []
  private k = 0
  private readonly size: number
  constructor(size: number) {
    this.size = Math.max(1, Math.floor(size))
  }
  push(x: number): void {
    if (this.xs.length < this.size) this.xs.push(x)
    else {
      this.xs[this.k] = x
      this.k = (this.k + 1) % this.size
    }
  }
}

const FRAME_60 = 1000 / 60

/**
 * The display's refresh period, from back-to-back requestAnimationFrame intervals: a low percentile, so long
 * frames do not read as a slow display. `stride` rAF callbacks make one drawn frame: 1 up to about 90 Hz, 2 on
 * 120 and 144 Hz screens, 4 at 240 Hz, so a fast phone draws about 60 frames a second, evenly spaced.
 */
export class RefreshMeter {
  /** Refresh period (ms); NaN until `minSamples` back-to-back intervals were seen. */
  periodMs = Number.NaN
  private readonly iv: Window
  private readonly minSamples: number
  private readonly capMs: number
  private last = Number.NaN
  private fresh = 0
  /** capMs: shortest drawn-frame period wanted (about 60 fps). */
  constructor(opts: { samples?: number; minSamples?: number; capMs?: number } = {}) {
    this.iv = new Window(opts.samples ?? 120)
    this.minSamples = opts.minSamples ?? 30
    this.capMs = opts.capMs ?? FRAME_60
  }

  /** A rAF callback at `t`. `gap`: the previous callback did not request this one (the loop had stopped). */
  tick(t: number, gap = false): void {
    if (!gap && Number.isFinite(this.last)) {
      const d = t - this.last
      // under 3 ms is a duplicate callback, over 60 ms a hitch: neither is a refresh period
      if (d >= 3 && d <= 60) {
        this.iv.push(d)
        if (++this.fresh >= 10 || Number.isNaN(this.periodMs)) {
          this.fresh = 0
          if (this.iv.xs.length >= this.minSamples) this.periodMs = percentile(this.iv.xs, 20)
        }
      }
    }
    this.last = t
  }

  /** rAF callbacks per drawn frame. */
  get stride(): number {
    const p = this.periodMs
    return p > 0 ? Math.max(1, Math.floor(this.capMs / p + 0.25)) : 1
  }

  /** Frame budget (ms) at the cadence frames are drawn: the display's own on a 60 Hz (or slower) screen. */
  get budgetMs(): number {
    const p = this.periodMs
    return p > 0 ? p * this.stride : this.capMs
  }

  /** Draw on the rAF at `t`? `lastDrawn`: rAF time of the last drawn frame; `force`: something must show now. */
  shouldDraw(t: number, lastDrawn: number, force: boolean): boolean {
    const k = this.stride
    if (force || k <= 1 || !Number.isFinite(lastDrawn)) return true
    return t - lastDrawn >= (k - 0.5) * this.periodMs
  }
}

export interface GovernorTuning {
  minScale: number
  step: number
  /** The frame-interval EMA is slow above budget x slow, and holds the budget at or below budget x fast. */
  slow: number
  fast: number
  /** Slow this long (judged frames' intervals summed) before a step down is considered. */
  slowForMs: number
  /** Headroom this long before a step back up; doubles when a step up does not hold (no resize ping-pong). */
  upWaitMs: number
  upWaitMaxMs: number
  /**
   * GPU-bound: the main thread sat idle (frame interval minus this frame's work) for at least this share of the
   * budget, and with a GPU timer its EMA reaches this share of the budget too (a starved GPU reads long when the
   * CPU submits slowly, so the idle gap must agree).
   */
  gpuShare: number
  /**
   * A step down is a probe, judged after probeMs and probeFrames judged frames: kept once the interval EMA has
   * improved by probeGain (or is no longer slow). Frames snap to whole refreshes, so one tenth may not show yet:
   * while the GPU time keeps falling (or there is no timer) it steps on, up to probeSteps tenths; if that bought
   * nothing it is all undone and step-downs back off for backoffMs, doubling.
   */
  probeMs: number
  probeSteps: number
  probeFrames: number
  probeGain: number
  backoffMs: number
  backoffMaxMs: number
  /** Frames this soon after a scale change are not judged (the resize itself costs a frame). */
  settleMs: number
}

export interface FrameSample {
  /** rAF time of this drawn frame. */
  t: number
  /** Since the previous drawn frame. */
  intervalMs: number
  /** Main-thread time of this frame's callback. */
  workMs: number
  /** GPU time of a recent frame; NaN without a timer. */
  gpuMs: number
  /** Frame budget at the display's cadence (RefreshMeter.budgetMs). */
  budgetMs: number
}

const tenth = (x: number): number => Math.round(x * 10) / 10

/**
 * Dynamic resolution: render scale steps down a tenth only when frames are slow AND the GPU is what makes them
 * slow, and every step down must prove itself; CPU-bound frames (a busy main thread, a throttled phone) keep
 * full resolution. Frames around loads, cuts, catch-ups and taps are not judged (quiet()).
 */
export class ResolutionGovernor {
  scale = 1
  /** Why the scale last changed, and when (probes, tests). */
  lastChange = { t: Number.NaN, why: '' }
  private readonly c: GovernorTuning
  private quietUntil = Number.NEGATIVE_INFINITY
  private emaI = Number.NaN
  private emaW = Number.NaN
  private emaG = Number.NaN
  private gpuAt = Number.NEGATIVE_INFINITY
  private slowFor = 0
  private fastFor = 0
  private upWait: number
  private lastUpAt = Number.NEGATIVE_INFINITY
  private backoff: number
  private backoffUntil = Number.NEGATIVE_INFINITY
  private probe: { at: number; before: number; beforeGpu: number; origin: number; steps: number; frames: number } | null = null
  constructor(c: GovernorTuning) {
    this.c = c
    this.upWait = c.upWaitMs
    this.backoff = c.backoffMs
  }

  /** Do not judge frames before `until`. */
  quiet(until: number): void {
    if (until > this.quietUntil) this.quietUntil = until
  }

  /** One drawn frame; returns the scale to render the next frame at. */
  frame(f: FrameSample): number {
    const c = this.c
    if (!(f.intervalMs > 0) || f.intervalMs > 250 || f.t < this.quietUntil) return this.scale
    const ema = (prev: number, x: number): number => (Number.isNaN(prev) ? x : prev + (x - prev) * 0.05)
    this.emaI = ema(this.emaI, f.intervalMs)
    this.emaW = ema(this.emaW, f.workMs)
    if (Number.isFinite(f.gpuMs)) {
      this.emaG = ema(this.emaG, f.gpuMs)
      this.gpuAt = f.t
    }
    const budget = f.budgetMs
    // a timer that stopped reporting (blocked, lost context) is no timer
    const hasGpu = f.t - this.gpuAt < 2000
    const p = this.probe
    if (p) {
      p.frames++
      if (f.t - p.at < c.probeMs || p.frames < c.probeFrames) return this.scale
      this.probe = null
      if (this.emaI <= p.before * (1 - c.probeGain) || this.emaI <= budget * c.slow) {
        this.backoff = c.backoffMs
        return this.scale
      }
      const gpuFalls = !hasGpu || !Number.isFinite(p.beforeGpu) || this.emaG <= p.beforeGpu * (1 - c.probeGain)
      if (gpuFalls && p.steps < c.probeSteps && this.scale > c.minScale) {
        // not a whole refresh yet: one more tenth
        const next = { ...p, at: f.t, steps: p.steps + 1, frames: 0 }
        return this.change(f.t, Math.max(c.minScale, tenth(this.scale - c.step)), 'probe, one more tenth', () => {
          this.probe = next
        })
      }
      // the smaller frames bought nothing: the GPU was not the bottleneck
      return this.change(f.t, p.origin, 'probe undone', () => {
        this.backoffUntil = f.t + this.backoff
        this.backoff = Math.min(c.backoffMaxMs, this.backoff * 2)
      })
    }
    if (this.emaI > budget * c.slow) {
      this.slowFor += f.intervalMs
      this.fastFor = 0
    } else if (this.emaI <= budget * c.fast) {
      this.fastFor += f.intervalMs
      this.slowFor = 0
    } else {
      // in between (an odd missed frame): neither slow nor proof of headroom
      this.slowFor = 0
      this.fastFor = Math.max(0, this.fastFor - f.intervalMs)
    }
    if (this.slowFor > c.slowForMs && this.scale > c.minScale) {
      this.slowFor = 0
      if (f.t < this.backoffUntil) return this.scale
      const idle = this.emaI - this.emaW >= budget * c.gpuShare
      const gpuBound = idle && (!hasGpu || this.emaG >= budget * c.gpuShare)
      if (!gpuBound) return this.scale
      if (f.t - this.lastUpAt < 8000) this.upWait = Math.min(c.upWaitMaxMs, this.upWait * 2)
      const probe = { at: f.t, before: this.emaI, beforeGpu: hasGpu ? this.emaG : Number.NaN, origin: this.scale, steps: 1, frames: 0 }
      return this.change(f.t, Math.max(c.minScale, tenth(this.scale - c.step)), hasGpu ? 'gpu-bound' : 'idle main thread', () => {
        this.probe = probe
      })
    }
    if (this.fastFor > this.upWait && this.scale < 1) {
      this.fastFor = 0
      const up = Math.min(1, tenth(this.scale + c.step))
      // with a timer, only step up if the bigger frame still fits the GPU budget
      if (hasGpu && this.emaG * (up / this.scale) ** 2 > budget * c.gpuShare) return this.scale
      this.lastUpAt = f.t
      return this.change(f.t, up, 'headroom', () => undefined)
    }
    return this.scale
  }

  private change(t: number, scale: number, why: string, then: () => void): number {
    this.scale = scale
    this.lastChange = { t, why }
    this.slowFor = 0
    this.fastFor = 0
    this.quiet(t + this.c.settleMs)
    then()
    return scale
  }
}

/**
 * Late input at window closes. Input reaches the page some time after it happened (the event's timeStamp);
 * when that delay outgrows the grace (long frames, a slow phone), an input stamped inside a window is handled
 * only after the window closed, and is lost. The hold is how much longer than deadline + grace a closing
 * window waits for such input: a high percentile of the recent delays minus the grace, zero while input
 * arrives within the grace, so the nominal timeline does not move.
 */
export class InputHold {
  private readonly d: Window
  private p = Number.NaN
  constructor(samples = 64) {
    this.d = new Window(samples)
  }

  /** One input event stamped at `stamp` and handled at `handled` (the same clock). */
  note(stamp: number, handled: number): void {
    const d = handled - stamp
    if (!Number.isFinite(d)) return
    this.d.push(Math.min(250, Math.max(0, d)))
    this.p = Number.NaN
  }

  get samples(): number {
    return this.d.xs.length
  }

  /** Extra wait (ms) past deadline + grace before a window closes. */
  holdMs(c: { graceMs: number; percentile: number; minSamples: number; safetyMs: number; maxMs: number }): number {
    if (this.d.xs.length < c.minSamples) return 0
    if (Number.isNaN(this.p)) this.p = percentile(this.d.xs, c.percentile)
    return Math.min(c.maxMs, Math.max(0, this.p - c.graceMs + c.safetyMs))
  }
}

/** Just short of a close: a round advanced here has not closed the window, and input stamped at it still counts. */
export const HOLD_EPS = 1e-6

/**
 * Where to advance a round whose next transition is a window close at `close` (NaN: none pending), at time `t`:
 * just short of the close while `t` is within `holdMs` past it, so an input stamped inside the window but
 * handled during the hold is still judged at its own time. Otherwise (and always with no hold) `t`.
 */
export function holdTarget(t: number, close: number, holdMs: number): number {
  if (!(holdMs > 0) || !Number.isFinite(close) || t < close || t >= close + holdMs) return t
  return close - HOLD_EPS
}

/** Where a sliced catch-up has got to: the last sim step run, the last posed step, poses so far. */
export interface CatchUpCursor {
  s: number
  posed: number
  poses: number
}

/**
 * One slice of a silent catch-up (src/game/app.ts): `sim(t)` every 60 Hz step from the cursor, `pose(t)` every
 * `strideMs` and at every step within `tailMs` of the target, then `sim(to)` and `pose(to)` to land. Stops once
 * `clock() - start >= budgetMs` (after at least one step) and resumes from the cursor next time: the calls, and so
 * the state it lands in, are exactly those of one uninterrupted run. `to()` may move (a target that follows the
 * clock); it is read before every step. Returns true when it has landed.
 */
export function runCatchUpSlice(
  cur: CatchUpCursor,
  to: () => number,
  strideMs: number,
  tailMs: number,
  budgetMs: number,
  clock: () => number,
  sim: (t: number) => void,
  pose: (t: number) => void,
): boolean {
  const start = clock()
  const h = 1000 / 60
  for (;;) {
    const end = to()
    const s = cur.s + h
    if (!(s < end)) {
      sim(end)
      pose(end)
      cur.s = end
      return true
    }
    sim(s)
    cur.s = s
    if (s >= end - tailMs || s - cur.posed >= strideMs - 1e-6) {
      pose(s)
      cur.posed = s
      cur.poses++
    }
    if (clock() - start >= budgetMs) return false
  }
}
