// Frame pacing for the browser driver (src/game/app.ts): the display's refresh estimate and the drawn-frame cadence
// on faster screens, the dynamic-resolution governor, the late-input hold at window closes and the sliced catch-up.
// Pure and clock-free (callers pass every time in, in ms), so node --test drives them with synthetic frame and input
// series (tests/pacing.test.ts). Every number that sets their behaviour is in src/tuning.ts render.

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

export interface RefreshTuning {
  /** Back-to-back rAF intervals kept; how many before a first estimate; new ones between estimates. */
  samples: number
  minSamples: number
  every: number
  /** Intervals outside [minMs, maxMs] are duplicate callbacks or hitches, not refresh periods. */
  minMs: number
  maxMs: number
  /** The estimate is this low percentile of the window, so long frames do not read as a slow display. */
  percentile: number
  /** rAF callbacks per drawn frame: max(1, floor(capMs / period + strideTol)). */
  strideTol: number
  /** An estimate at most this share above the shortest one seen (or a trusted cadence) is the display's. */
  longerTol: number
  /**
   * A longer estimate is the display's (trusted) only when every GPU timer reading over the same intervals was
   * under this share of it: the GPU did not make those frames long.
   */
  idleShare: number
}

/**
 * The display's refresh period, from back-to-back requestAnimationFrame intervals, and the drawn-frame cadence.
 *
 * A GPU that cannot finish a frame in one refresh makes every interval two refreshes long, and the intervals alone
 * cannot tell that from a 30 Hz display: read as the display's, the budget would follow the GPU and dynamic
 * resolution would never step down. So the period never lengthens past the shortest one seen this session (its
 * floor; the poster's rAF loop measures it before any frame is drawn) unless that cadence is trusted: the GPU
 * timer read under idleShare of it on every one of those intervals, or a probe proved the GPU is not what sets it
 * (trust()). A shorter period is always taken, and one back at the floor ends the trust.
 *
 * `stride` rAF callbacks make one drawn frame: the fewest that keep about 60 fps (the cap), evenly spaced. 60 and
 * 90 Hz draw every refresh, 120 Hz every second (60 fps), 144 and 165 Hz every second (72, 82 fps), 240 Hz every
 * fourth: an even cadence below 60 fps would show game events later than a 60 Hz phone does.
 */
export class RefreshMeter {
  /** Refresh period (ms); NaN until `minSamples` back-to-back intervals were seen. */
  periodMs = Number.NaN
  /** The shortest period estimated this session (NaN until the first). */
  floorMs = Number.NaN
  /** A longer cadence proved not to be the GPU's (trust()), accepted as the display's from then on. */
  trustedMs = Number.NaN
  /** The latest estimate, accepted or not. */
  estimateMs = Number.NaN
  private readonly iv: Window
  /** The GPU reading at each kept interval (NaN: none). */
  private readonly gw: Window
  private readonly c: RefreshTuning
  private readonly capMs: number
  private last = Number.NaN
  private fresh = 0
  /** capMs: shortest drawn-frame period wanted (about 60 fps), and the presumed period of a GPU-bound start. */
  constructor(c: RefreshTuning, capMs: number) {
    this.c = c
    this.capMs = capMs
    this.iv = new Window(c.samples)
    this.gw = new Window(c.samples)
  }

  /**
   * A rAF callback at `t`. `gap`: the previous callback did not request this one (the loop had stopped). `gpuMs`:
   * GPU time of a recent drawn frame (NaN without a timer, or with nothing drawn).
   */
  tick(t: number, gap = false, gpuMs = Number.NaN): void {
    const c = this.c
    if (!gap && Number.isFinite(this.last)) {
      const d = t - this.last
      if (d >= c.minMs && d <= c.maxMs) {
        this.iv.push(d)
        this.gw.push(gpuMs)
        if (++this.fresh >= c.every || Number.isNaN(this.periodMs)) {
          this.fresh = 0
          if (this.iv.xs.length >= c.minSamples) this.estimate(percentile(this.iv.xs, c.percentile))
        }
      }
    }
    this.last = t
  }

  /** What the GPU timer said over the kept intervals: under idleShare x `p` on every one, or not, or too few readings. */
  private gpu(p: number): 'idle' | 'busy' | 'unknown' {
    let n = 0
    let max = 0
    for (const g of this.gw.xs) {
      if (!Number.isFinite(g)) continue
      n++
      if (g > max) max = g
    }
    if (n < this.c.minSamples) return 'unknown'
    return max < this.c.idleShare * p ? 'idle' : 'busy'
  }

  private estimate(p: number): void {
    const c = this.c
    this.estimateMs = p
    if (Number.isNaN(this.floorMs)) {
      // a first estimate the GPU may have made long: presume the cap until a shorter cadence shows
      const p0 = p > this.capMs * (1 + c.longerTol) && this.gpu(p) === 'busy' ? this.capMs : p
      this.floorMs = p0
      this.periodMs = p0
      return
    }
    if (p <= this.floorMs * (1 + c.longerTol)) {
      // back at the display's fastest: a cadence trusted before must prove itself again
      this.trustedMs = Number.NaN
      this.periodMs = p
      if (p < this.floorMs) this.floorMs = p
    } else if (p <= this.trustedMs * (1 + c.longerTol)) this.periodMs = p
    else if (this.gpu(p) === 'idle') this.trust()
    else this.periodMs = Number.isNaN(this.trustedMs) ? this.floorMs : this.trustedMs
  }

  /**
   * The latest estimate is the display's (or the CPU's) cadence, not the GPU's: a probe at lower resolution fit
   * the GPU and frames were no faster, or the GPU timer stayed idle through it.
   */
  trust(): void {
    const e = this.estimateMs
    if (!(e > this.floorMs * (1 + this.c.longerTol))) return
    this.trustedMs = Number.isNaN(this.trustedMs) ? e : Math.max(this.trustedMs, e)
    this.periodMs = e
  }

  /** rAF callbacks per drawn frame. */
  get stride(): number {
    const p = this.periodMs
    return p > 0 ? Math.max(1, Math.floor(this.capMs / p + this.c.strideTol)) : 1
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
  /** Weight of each judged frame in the interval and work averages. */
  ema: number
  /**
   * The GPU time judged is the median over this many judged frames (the timer's readings spike now and then: an
   * average moved by one could undo a step that worked).
   */
  gpuFrames: number
  /** Intervals longer than this are hitches (a stalled tab, a long task): not judged. */
  judgeMaxMs: number
  /** A GPU timer silent this long (blocked, a lost context) counts as no timer. */
  gpuStaleMs: number
  /** The frame-interval EMA is slow above budget x slow, and holds the budget at or below budget x fast. */
  slow: number
  fast: number
  /** Slow this long (judged frames' intervals summed) before a step down is considered. */
  slowForMs: number
  /** Headroom this long before a step back up; doubles when a step up does not hold (no resize ping-pong). */
  upWaitMs: number
  upWaitMaxMs: number
  /** A step down this soon after a step up means the step up did not hold. */
  upHeldMs: number
  /**
   * GPU-bound: the main thread sat idle (frame interval minus this frame's work) for at least this share of the
   * budget, and with a GPU timer its time reaches this share of the budget too (a starved GPU reads long when the
   * CPU submits slowly, so the idle gap must agree). GPU time at or under it fits the budget.
   */
  gpuShare: number
  /**
   * A step down is a probe, judged after probeMs and probeFrames judged frames: kept once the interval EMA has
   * improved by probeGain (or is no longer slow). Frames snap to whole refreshes, so a tenth may not show yet.
   * With a GPU timer it steps on while the GPU does not fit (its time per tenth is no guide: the shots change the
   * load as much as a tenth does); if the GPU fits and frames are no faster, the cadence is not the GPU's
   * (cadenceNotGpu); if they are faster by less than probeGain but more than probeNone, it is kept (the timer's
   * spikes still cost frames). Without a timer it steps on up to probeSteps tenths. A probe that bought nothing is
   * all undone, and step-downs back off for backoffMs, doubling.
   */
  probeMs: number
  probeSteps: number
  probeFrames: number
  probeGain: number
  probeNone: number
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

interface Probe {
  at: number
  /** Interval EMA before the first tenth, and the scale before it. */
  before: number
  origin: number
  /** The GPU timer was reading when it began. */
  timed: boolean
  steps: number
  frames: number
}

/**
 * Dynamic resolution: render scale steps down a tenth only when frames are slow AND the GPU is what makes them
 * slow, and every step down must prove itself; CPU-bound frames (a busy main thread, a throttled phone) keep
 * full resolution. Frames around loads, cuts, catch-ups and taps are not judged (quiet()).
 */
export class ResolutionGovernor {
  scale = 1
  /** Why the scale last changed, and when (probes, tests). */
  lastChange = { t: Number.NaN, why: '' }
  /**
   * Set when a timed probe proved the frame cadence is not the GPU's (the GPU fit at the lower scale and frames
   * were no faster): the caller tells its RefreshMeter (trust()) and clears it.
   */
  cadenceNotGpu = false
  private readonly c: GovernorTuning
  private quietUntil = Number.NEGATIVE_INFINITY
  private emaI = Number.NaN
  private emaW = Number.NaN
  /** GPU readings of the latest judged frames (each frame passes the timer's latest). */
  private readonly gpuW: Window
  private gpuAt = Number.NEGATIVE_INFINITY
  private slowFor = 0
  private fastFor = 0
  private upWait: number
  private lastUpAt = Number.NEGATIVE_INFINITY
  private backoff: number
  private backoffUntil = Number.NEGATIVE_INFINITY
  private probe: Probe | null = null
  constructor(c: GovernorTuning) {
    this.c = c
    this.upWait = c.upWaitMs
    this.backoff = c.backoffMs
    this.gpuW = new Window(c.gpuFrames)
  }

  /** GPU time judged: the median of the latest readings. */
  private get gpu(): number {
    return percentile(this.gpuW.xs, 50)
  }

  /** Do not judge frames before `until`. */
  quiet(until: number): void {
    if (until > this.quietUntil) this.quietUntil = until
  }

  /** One drawn frame; returns the scale to render the next frame at. */
  frame(f: FrameSample): number {
    const c = this.c
    if (!(f.intervalMs > 0) || f.intervalMs > c.judgeMaxMs || f.t < this.quietUntil) return this.scale
    const ema = (prev: number, x: number): number => (Number.isNaN(prev) ? x : prev + (x - prev) * c.ema)
    this.emaI = ema(this.emaI, f.intervalMs)
    this.emaW = ema(this.emaW, f.workMs)
    if (Number.isFinite(f.gpuMs)) {
      this.gpuW.push(f.gpuMs)
      this.gpuAt = f.t
    }
    const budget = f.budgetMs
    const hasGpu = f.t - this.gpuAt < c.gpuStaleMs
    const p = this.probe
    if (p) {
      p.frames++
      if (f.t - p.at < c.probeMs || p.frames < c.probeFrames) return this.scale
      this.probe = null
      if (this.emaI <= p.before * (1 - c.probeGain) || this.emaI <= budget * c.slow) {
        this.backoff = c.backoffMs
        return this.scale
      }
      const down = Math.max(c.minScale, tenth(this.scale - c.step))
      let why = 'probe undone'
      if (hasGpu && p.timed) {
        // the GPU timer says how far there is to go
        const fits = this.gpu <= budget * c.gpuShare
        if (!fits && this.scale > c.minScale) {
          const next: Probe = { ...p, at: f.t, steps: p.steps + 1, frames: 0 }
          return this.change(f.t, down, 'probe, gpu still over', () => {
            this.probe = next
          })
        }
        if (fits && this.emaI < p.before * (1 - c.probeNone)) {
          // the GPU fits now and frames are a little faster (its spikes still cost frames): keep it
          this.backoff = c.backoffMs
          return this.scale
        }
        if (fits) {
          // the GPU fits and frames are no faster at all: their cadence is not the GPU's
          why = 'probe undone, gpu fits'
          this.cadenceNotGpu = true
        }
      } else if (p.steps < c.probeSteps && this.scale > c.minScale) {
        // not a whole refresh yet: one more tenth
        const next: Probe = { ...p, at: f.t, steps: p.steps + 1, frames: 0 }
        return this.change(f.t, down, 'probe, one more tenth', () => {
          this.probe = next
        })
      }
      // the smaller frames bought nothing: the GPU was not the bottleneck
      return this.change(f.t, p.origin, why, () => {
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
      const gpuBound = idle && (!hasGpu || this.gpu >= budget * c.gpuShare)
      if (!gpuBound) return this.scale
      if (f.t - this.lastUpAt < c.upHeldMs) this.upWait = Math.min(c.upWaitMaxMs, this.upWait * 2)
      const probe: Probe = { at: f.t, before: this.emaI, origin: this.scale, timed: hasGpu, steps: 1, frames: 0 }
      return this.change(f.t, Math.max(c.minScale, tenth(this.scale - c.step)), hasGpu ? 'gpu-bound' : 'idle main thread', () => {
        this.probe = probe
      })
    }
    if (this.fastFor > this.upWait && this.scale < 1) {
      this.fastFor = 0
      const up = Math.min(1, tenth(this.scale + c.step))
      // with a timer, only step up if the bigger frame still fits the GPU budget
      if (hasGpu && this.gpu * (up / this.scale) ** 2 > budget * c.gpuShare) return this.scale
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

export interface HoldTuning {
  /** Deliveries kept; how many before there is any hold. */
  samples: number
  minSamples: number
  /** The hold covers this percentile of the kept delays, minus the grace, plus safetyMs; at most maxMs. */
  percentile: number
  safetyMs: number
  maxMs: number
}

/**
 * Late input at window closes. Input reaches the page some time after it happened (the event's timeStamp);
 * when that delay outgrows the grace (long frames, a slow phone), an input stamped inside a window is handled
 * only after the window closed, and is lost. The hold is how much longer than deadline + grace a closing
 * window waits for such input: a high percentile of the recent delays minus the grace, zero while input
 * arrives within the grace, so the nominal timeline does not move.
 *
 * One sample per delivered event (a batch of coalesced moves is one delivery, as late as its oldest), in a short
 * window, so a slow stretch is forgotten a few gestures after it ends. A delay no hold up to maxMs could cover is a
 * hitch (a long task), not how this device delivers input: it is not kept, so it never props the hold up.
 */
export class InputHold {
  private readonly d: Window
  private readonly c: HoldTuning & { graceMs: number }
  private p = Number.NaN
  /** Deliveries too late for any hold (counted, not kept). */
  hitches = 0
  constructor(c: HoldTuning & { graceMs: number }) {
    this.c = c
    this.d = new Window(c.samples)
  }

  /** One delivery: the input stamped at `stamp` was handled at `handled` (the same clock). */
  note(stamp: number, handled: number): void {
    const c = this.c
    const d = Math.max(0, handled - stamp)
    if (!Number.isFinite(d)) return
    if (d - c.graceMs + c.safetyMs > c.maxMs) {
      this.hitches++
      return
    }
    this.d.push(d)
    this.p = Number.NaN
  }

  get samples(): number {
    return this.d.xs.length
  }

  /** Extra wait (ms) past deadline + grace before a window closes. */
  holdMs(): number {
    const c = this.c
    if (this.d.xs.length < c.minSamples) return 0
    if (Number.isNaN(this.p)) this.p = percentile(this.d.xs, c.percentile)
    return Math.min(c.maxMs, Math.max(0, this.p - c.graceMs + c.safetyMs))
  }
}

/** What windowClose() reads of a round (src/sim/types.ts RoundState). */
export interface CloseView {
  phase: string
  phaseStart: number
  barOpenT: number
  chewMs: number
  clockStart: number
}

/**
 * The time of the round's next transition when it is a window close (src/sim/round.ts: the ends of the tell, the
 * counter and the finisher, and the end of the RELEASE TO BAP bar; an input stamped before one but handled after
 * it is lost), NaN when the next transition (`next`, Round.peekDeadline()) is anything else: a phase start, the bar
 * opening or the timeout. Round ties go to the timeout, then the bar opening, then the phase, then the bar's end.
 * Mirrors the round's private deadline flags from its public state; tests/pacing.test.ts checks it against them.
 */
export function windowClose(s: CloseView, next: number, c: { durationMs: number; barMs: number }): number {
  if (!Number.isFinite(next)) return Number.NaN
  if (Number.isFinite(s.clockStart) && next === s.clockStart + c.durationMs) return Number.NaN
  if (s.phase === 'tell' || s.phase === 'counter' || s.phase === 'finisher') return next
  if (s.phase !== 'chew' && s.phase !== 'guard') return Number.NaN
  if (!Number.isFinite(s.barOpenT) || next !== s.barOpenT + c.barMs) return Number.NaN
  return s.phase === 'chew' && next === s.phaseStart + s.chewMs ? Number.NaN : next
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
