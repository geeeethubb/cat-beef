// Shared harness for the Cat Beef phone playtests.
//
// * Real touch through CDP (Input.dispatchTouchEvent): touchStart / touchMove / touchEnd / touchCancel with
//   explicit points, multi-touch for a second finger. Every dispatch waits until the page has actually
//   received the matching PointerEvent (Chromium delivers touchmove-derived pointermoves on the next frame,
//   after the CDP call has already returned), so the page clock never moves between dispatch and handling.
// * Playwright's page clock, installed before goto and paused: performance.now(), rAF, timers and
//   Event.timeStamp are fake, so an input dispatched while the clock stands at T carries timestamp T.
//   `FakeClock.to(t)` advances with runFor until window.__catbeef.now() is exactly t.
// * An input recorder (capture-phase listeners on window) and event-log helpers over __catbeef.events().
// * Test-only page instrumentation: a rAF cadence override (30/60/120 Hz on the fake timeline), a frame
//   meter (real clock) and a tagger that lets captures pose HUD animations at sim time.
//
// Nothing here mutates game state: tests drive real DOM input and only read the window.__catbeef hooks.
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test as base, expect, type Browser, type BrowserContext, type CDPSession, type Page, type TestInfo } from '@playwright/test'
import type { GameEvent, Phase, RoundState } from '../src/sim/types.ts'

// ------------------------------------------------------------------------------------------------ types

export type AppMode = 'title' | 'fight' | 'replay'
export type HudScreen = 'title' | 'fight' | 'result' | 'paused'
export type LoggedEvent = GameEvent & { mode: AppMode }
export type Ev<K extends GameEvent['type']> = Extract<LoggedEvent, { type: K }>

export interface ScreenPoint {
  x: number
  y: number
  inFront: boolean
}
export interface Faces {
  frame: { w: number; h: number }
  mango: ScreenPoint
  cash: ScreenPoint
}
export interface RenderInfo {
  drawCalls: number
  triangles: number
  geometries: number
  textures: number
  pixelRatio: number
  width: number
  height: number
  renderScale: number
  loaded: string[]
  set: string[]
  mode: AppMode
  phase: Phase
  audio: { state: string; muted: boolean; voices: number }
  /** Shader programs three.js holds (all of them compile before the title, and again after a lost context). */
  programs: number
  /** WebGL context: a lost one pauses the game until it is restored and recompiled. */
  gl: 'ok' | 'lost' | 'restoring' | 'gone'
  /** Frame pacing (src/game/pacing.ts): refresh estimate, the ~60 fps stride, late-input hold, loop counters. */
  pacing: { refreshMs: number; stride: number; budgetMs: number; gpuMs: number; holdMs: number; deliverySamples: number; catchUp: string | null; rafs: number; drawn: number }
}
export interface CatBeefHooks {
  ready: boolean
  info(): RenderInfo
  seek(ms: number, hz?: number): void
  state(): RoundState
  events(): LoggedEvent[]
  now(): number
  mode(): AppMode
  paused(): boolean
  hudScreen(): HudScreen
  faces(): Faces
}
/** One DOM input event as the page saw it (capture phase on window, before any game handler). */
export interface InputRecord {
  type: string
  ts: number
  pointerId: number | null
  primary: boolean | null
  pointerType: string | null
  x: number | null
  y: number | null
  code: string | null
  repeat: boolean | null
  target: string
}
export interface FrameMeter {
  on: boolean
  last: number
  /** rAF timestamp deltas (ms), one per frame while on. */
  intervals: number[]
  /** rAF timestamp of the frame that closed each interval. */
  at: number[]
  /** Duration of the game's rAF callback (CPU, ms), one per frame while on. */
  work: number[]
  /** Long task durations (ms) while on. */
  longTasks: number[]
}
export interface E2EProbe {
  log: InputRecord[]
  /** Fake-clock frame times fired by the rAF cadence override. */
  frames: number[]
  hz: number | null
  meter: FrameMeter | null
}
/** The page globals the tests read. Cast at use, so a later game-side Window declaration can never clash. */
export interface GameWindow {
  __catbeef?: CatBeefHooks
  __e2e?: E2EProbe
  render_game_to_text?: () => string
}

// ------------------------------------------------------------------------------------------------ constants

/** Wall-clock epoch of the fake clock (Date.now() inside the page). */
export const CLOCK_EPOCH = Date.UTC(2026, 0, 1, 12, 0, 0)
/**
 * The Vite HMR socket, on whichever local port the dev server runs (5173 by default; a parallel checkout
 * runs its own). Tests mock it so file saves by other agents can never hot-reload a page mid-test.
 */
const HMR_SOCKET = /^wss?:\/\/(localhost|127\.0\.0\.1|\[::1\]):\d+\//
/** Label for every performance number this suite produces. */
export const PERF_LABEL = 'headless Edge on Radeon 880M desktop, NOT a phone'
/** Repository root (this file lives in e2e/). */
export const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url))

/** captures/playtest/<project>/<sub...> (git-ignored), created on demand. */
export function captureDir(info: TestInfo, ...sub: string[]): string {
  const dir = join(REPO_ROOT, 'captures', 'playtest', info.project.name, ...sub)
  mkdirSync(dir, { recursive: true })
  return dir
}

// ------------------------------------------------------------------------------------------------ page instrumentation

/** Init script: capture-phase input recorder. Reading e.timeStamp here fixes it for the game handlers too. */
function installProbe(): void {
  const w = window as unknown as GameWindow
  if (w.__e2e) return
  const probe: E2EProbe = { log: [], frames: [], hz: null, meter: null }
  w.__e2e = probe
  const describe = (t: EventTarget | null): string => {
    if (t === window) return 'window'
    if (t === document) return 'document'
    if (!(t instanceof Element)) return ''
    if (t.id) return `#${t.id}`
    const cls = (t.getAttribute('class') ?? '').trim().split(/\s+/).slice(0, 2).join('.')
    return cls ? `.${cls}` : t.tagName.toLowerCase()
  }
  const types = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture', 'keydown', 'keyup', 'click', 'blur', 'focus']
  for (const type of types) {
    window.addEventListener(
      type,
      (e: Event) => {
        if ((type === 'blur' || type === 'focus') && e.target !== window) return
        const p = e instanceof PointerEvent ? e : null
        const m = e instanceof MouseEvent ? e : null
        const k = e instanceof KeyboardEvent ? e : null
        probe.log.push({
          type,
          ts: e.timeStamp,
          pointerId: p ? p.pointerId : null,
          primary: p ? p.isPrimary : null,
          pointerType: p ? p.pointerType : null,
          x: m ? m.clientX : null,
          y: m ? m.clientY : null,
          code: k ? k.code : null,
          repeat: k ? k.repeat : null,
          target: describe(e.target),
        })
      },
      { capture: true, passive: true },
    )
  }
}

/**
 * Init script (after page.clock.install): requestAnimationFrame fires on a `hz` grid of the fake timeline
 * (frame k at round(k * 1000 / hz) ms) instead of Playwright's fixed 16 ms grid. Uses the fake setTimeout,
 * so frames only run inside page.clock.runFor. The accessor swallows the clock's own assignment whichever
 * init script runs first.
 */
function installRafCadence(hz: number): void {
  const w = window as unknown as GameWindow
  const period = 1000 / hz
  const queue = new Map<number, FrameRequestCallback>()
  let nextId = 1
  let pending = false
  const fire = (): void => {
    pending = false
    const t = performance.now()
    const cbs = [...queue.values()]
    queue.clear()
    w.__e2e?.frames.push(t)
    for (const cb of cbs) {
      try {
        cb(t)
      } catch (err) {
        reportError(err)
      }
    }
  }
  const raf = (cb: FrameRequestCallback): number => {
    const id = nextId++
    queue.set(id, cb)
    if (!pending) {
      pending = true
      const now = performance.now()
      let k = Math.floor(now / period) + 1
      if (Math.round(k * period) <= now) k += 1
      setTimeout(fire, Math.round(k * period) - now)
    }
    return id
  }
  const caf = (id: number): void => {
    queue.delete(id)
  }
  Object.defineProperty(window, 'requestAnimationFrame', { configurable: true, get: () => raf, set: () => undefined })
  Object.defineProperty(window, 'cancelAnimationFrame', { configurable: true, get: () => caf, set: () => undefined })
  if (w.__e2e) w.__e2e.hz = hz
}

/** Init script (real clock only): wraps rAF to measure frame intervals and rAF callback work, plus long tasks. */
function installFrameMeter(): void {
  const w = window as unknown as GameWindow
  const meter: FrameMeter = { on: false, last: Number.NaN, intervals: [], at: [], work: [], longTasks: [] }
  if (w.__e2e) w.__e2e.meter = meter
  const native = window.requestAnimationFrame.bind(window)
  window.requestAnimationFrame = (cb: FrameRequestCallback): number =>
    native((t: number) => {
      if (meter.on && t > meter.last && Number.isFinite(meter.last)) {
        meter.intervals.push(t - meter.last)
        meter.at.push(t)
      }
      if (t > meter.last || !Number.isFinite(meter.last)) meter.last = t
      const s = performance.now()
      cb(t)
      if (meter.on) meter.work.push(performance.now() - s)
    })
  try {
    new PerformanceObserver((list) => {
      if (meter.on) for (const e of list.getEntries()) meter.longTasks.push(e.duration)
    }).observe({ type: 'longtask', buffered: false })
  } catch {
    // longtask entries unsupported: leave the list empty
  }
}

/** Init script: tag every Element.animate() with the sim time it started, so captures can pose HUD animations. */
function installAnimationTagger(): void {
  const proto = Element.prototype
  const original = proto.animate
  proto.animate = function (this: Element, keyframes: Keyframe[] | PropertyIndexedKeyframes | null, options?: number | KeyframeAnimationOptions): Animation {
    const a = original.call(this, keyframes, options)
    const cb = (window as unknown as GameWindow).__catbeef
    ;(a as Animation & { e2eSimT?: number }).e2eSimT = cb ? cb.now() : Number.NaN
    return a
  }
}

// ------------------------------------------------------------------------------------------------ diagnostics

/**
 * The optional art (public/assets/cats, public/assets/set): other agents export it while the suite runs and a
 * fresh checkout may not have it yet. The game falls back to its placeholder cats and set when a file is
 * missing (src/render/cat/cast.ts, src/render/set/loadSet.ts), so the suite must pass with or without it.
 */
const OPTIONAL_ART = /\/assets\/(cats|set)\/[^?#]+\.(glb|jpg|png|webp|ktx2|json)(?:[?#]|$)/

export class Diagnostics {
  /** Console errors (minus the favicon 404 and failed loads of the optional art) and uncaught page errors, in order. */
  readonly errors: string[] = []
  readonly pageErrors: string[] = []
  readonly warnings: string[] = []
  /** Optional art that failed to load (the "Failed to load resource" console errors for OPTIONAL_ART URLs). */
  readonly missingArt: string[] = []
  /** Errors of page loads that never started the app and were retried by boot() (see there). */
  readonly bootRetries: string[] = []

  /** Remove (and keep in bootRetries) every error logged since `mark`. */
  discardSince(mark: { errors: number; pageErrors: number }): string[] {
    const gone = this.errors.splice(mark.errors)
    this.pageErrors.splice(mark.pageErrors)
    this.bootRetries.push(...gone)
    return gone
  }

  mark(): { errors: number; pageErrors: number } {
    return { errors: this.errors.length, pageErrors: this.pageErrors.length }
  }

  constructor(page: Page) {
    page.on('console', (m) => {
      const url = m.location().url
      if (m.type() === 'error') {
        if (/\/favicon\.ico(\?|$)/.test(url) && /404/.test(m.text())) return
        if (/^Failed to load resource/.test(m.text()) && OPTIONAL_ART.test(url)) {
          this.missingArt.push(url)
          return
        }
        this.errors.push(`${m.text()}${url ? ` @ ${url}` : ''}`)
      } else if (m.type() === 'warning') this.warnings.push(m.text())
    })
    page.on('pageerror', (e) => {
      this.pageErrors.push(e.message)
      this.errors.push(`[pageerror] ${e.message}`)
    })
  }

  report(): string {
    const lines = [
      ...this.errors.map((e) => `error: ${e}`),
      ...this.bootRetries.map((e) => `boot retry (app never started): ${e}`),
      ...this.missingArt.map((u) => `missing art (placeholder used): ${u}`),
      ...this.warnings.slice(0, 40).map((w) => `warning: ${w}`),
    ]
    return lines.join('\n')
  }
}

const DIAGNOSTICS = new WeakMap<Page, Diagnostics>()

/** Per-page setup that must precede the first goto: HMR socket mock, input recorder, diagnostics. */
export async function prepare(page: Page): Promise<Diagnostics> {
  const diag = new Diagnostics(page)
  DIAGNOSTICS.set(page, diag)
  await page.routeWebSocket(HMR_SOCKET, () => {
    // Never connect to Vite: the page keeps running the modules it loaded, no hot updates or reloads.
  })
  await page.addInitScript(installProbe)
  return diag
}

// ------------------------------------------------------------------------------------------------ clock

export class FakeClock {
  readonly page: Page
  installed = false
  constructor(page: Page) {
    this.page = page
  }

  /** Install Playwright's fake clock (before goto) and pause it: time only moves through runFor. */
  async install(opts: { hz?: number } = {}): Promise<void> {
    await this.page.clock.install({ time: CLOCK_EPOCH })
    await this.page.clock.pauseAt(CLOCK_EPOCH + 1000)
    if (opts.hz) await this.page.addInitScript(installRafCadence, opts.hz)
    this.installed = true
  }

  /** Sim time (window.__catbeef.now()). */
  now(): Promise<number> {
    return simNow(this.page)
  }

  /**
   * Advance the fake clock until sim time is exactly `target` (integer ms). Without `chunkMs` this is one
   * runFor (every fake frame in between still runs). With `chunkMs` (e.g. 1000 / 120) it advances in
   * chunks whose boundaries are rounded to whole ms, the way a 30/60/120 Hz device delivers frames.
   */
  async to(target: number, chunkMs?: number): Promise<void> {
    if (!Number.isInteger(target)) throw new Error(`clock target must be an integer ms, got ${target}`)
    let now = await this.now()
    if (now > target) throw new Error(`fake clock is already at ${now} ms, cannot go back to ${target} ms`)
    const start = now
    for (let k = 1; now < target; k++) {
      const next = chunkMs ? Math.min(target, Math.round(start + k * chunkMs)) : target
      if (next <= now) continue
      await this.page.clock.runFor(next - now)
      now = next
    }
    const landed = await this.now()
    if (landed !== target) throw new Error(`fake clock landed at ${landed} ms, wanted ${target} ms`)
  }

  /**
   * Advance sim time by `ms`. While the game is paused sim time stands still, so this advances the fake wall
   * clock by `ms` instead and returns the unchanged sim time.
   */
  async by(ms: number, chunkMs?: number): Promise<number> {
    if (await isPaused(this.page)) {
      await this.page.clock.runFor(ms)
      return this.now()
    }
    const target = (await this.now()) + ms
    await this.to(target, chunkMs)
    return target
  }
}

// ------------------------------------------------------------------------------------------------ input recorder

export function inputLog(page: Page, from = 0): Promise<InputRecord[]> {
  return page.evaluate((f) => (window as unknown as GameWindow).__e2e?.log.slice(f) ?? [], from)
}

export function inputLogLength(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as GameWindow).__e2e?.log.length ?? 0)
}

/** Wait (real time) until the page received a DOM event of `type` after log index `from`. */
export async function waitForInput(page: Page, from: number, type: string, pointerType: string | null = null, timeoutMs = 10_000): Promise<InputRecord> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const found = await page.evaluate(
      ({ from, type, pointerType }) =>
        ((window as unknown as GameWindow).__e2e?.log ?? []).slice(from).find((r) => r.type === type && (pointerType === null || r.pointerType === pointerType)) ?? null,
      { from, type, pointerType },
    )
    if (found) return found
    if (Date.now() > deadline) throw new Error(`the page never received ${type}${pointerType ? ` (${pointerType})` : ''} within ${timeoutMs} ms`)
    await page.waitForTimeout(4)
  }
}

/** Sim time at which an input record was stamped (valid while no pause/resume happened since). */
export function simTimeOf(page: Page, rec: InputRecord): Promise<number> {
  return page.evaluate((ts) => ts - (performance.now() - (window as unknown as GameWindow).__catbeef!.now()), rec.ts)
}

// ------------------------------------------------------------------------------------------------ touch

interface TouchPoint {
  x: number
  y: number
}

/** One touchscreen driven through CDP. Ids are finger ids; the browser assigns the pointerIds. */
export class Touch {
  private readonly fingers = new Map<number, TouchPoint>()
  private readonly page: Page
  private readonly cdp: CDPSession

  private constructor(page: Page, cdp: CDPSession) {
    this.page = page
    this.cdp = cdp
  }

  static async attach(page: Page): Promise<Touch> {
    return new Touch(page, await page.context().newCDPSession(page))
  }

  get active(): number {
    return this.fingers.size
  }

  /** Finger `id` touches down at (x, y) CSS px. Resolves once the page has the pointerdown. */
  down(x: number, y: number, id = 0): Promise<InputRecord> {
    if (this.fingers.has(id)) throw new Error(`finger ${id} is already down`)
    this.fingers.set(id, { x, y })
    return this.send('touchStart', 'pointerdown')
  }

  /** Finger `id` moves to (x, y). Resolves once the page has the pointermove (one frame later). */
  move(x: number, y: number, id = 0): Promise<InputRecord> {
    const f = this.fingers.get(id)
    if (!f) throw new Error(`finger ${id} is not down`)
    if (f.x === x && f.y === y) throw new Error('a touchMove must change the position')
    this.fingers.set(id, { x, y })
    return this.send('touchMove', 'pointermove')
  }

  /**
   * Finger `id` lifts where it is. CDP releases exactly the points listed in a touchEnd (verified on this
   * Edge build: a touchMove that omits a finger does not lift it), so the lifted finger is listed alone.
   */
  up(id = 0): Promise<InputRecord> {
    const f = this.fingers.get(id)
    if (!f) throw new Error(`finger ${id} is not down`)
    this.fingers.delete(id)
    return this.send('touchEnd', 'pointerup', [{ id, ...f }])
  }

  /** The OS cancels the whole touch sequence (e.g. a system gesture took over). */
  cancel(): Promise<InputRecord> {
    this.fingers.clear()
    return this.send('touchCancel', 'pointercancel', [])
  }

  async tap(x: number, y: number, id = 0): Promise<InputRecord> {
    await this.down(x, y, id)
    return this.up(id)
  }

  private async send(
    type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel',
    expectType: string,
    points?: Array<{ id: number; x: number; y: number }>,
  ): Promise<InputRecord> {
    const from = await inputLogLength(this.page)
    const list = points ?? [...this.fingers].map(([id, p]) => ({ id, x: p.x, y: p.y }))
    const touchPoints = list.map((p) => ({ ...p, radiusX: 3, radiusY: 3, force: 1 }))
    await this.cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
    return waitForInput(this.page, from, expectType, 'touch')
  }
}

/**
 * A one-finger flick to the left whose `threshold` px crossing lands exactly on `crossAt` (sim ms):
 * down 3 frames earlier, moves of 12 px every 16 ms (12, 24, 36, 48 px), release at `upAt`.
 */
export async function flickLeft(clock: FakeClock, touch: Touch, o: { x: number; y: number; crossAt: number; upAt?: number }): Promise<void> {
  const { x, y, crossAt } = o
  await clock.to(crossAt - 48)
  await touch.down(x, y)
  await clock.to(crossAt - 32)
  await touch.move(x - 12, y)
  await clock.to(crossAt - 16)
  await touch.move(x - 24, y)
  await clock.to(crossAt)
  await touch.move(x - 36, y)
  await clock.to(crossAt + 16)
  await touch.move(x - 48, y)
  await clock.to(o.upAt ?? crossAt + 32)
  await touch.up()
}

// ------------------------------------------------------------------------------------------------ game hooks

export function simNow(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as GameWindow).__catbeef!.now())
}
export function roundState(page: Page): Promise<RoundState> {
  return page.evaluate(() => (window as unknown as GameWindow).__catbeef!.state())
}
export function gameMode(page: Page): Promise<AppMode> {
  return page.evaluate(() => (window as unknown as GameWindow).__catbeef!.mode())
}
export function hudScreen(page: Page): Promise<HudScreen> {
  return page.evaluate(() => (window as unknown as GameWindow).__catbeef!.hudScreen())
}
export function isPaused(page: Page): Promise<boolean> {
  return page.evaluate(() => (window as unknown as GameWindow).__catbeef!.paused())
}
export function renderInfo(page: Page): Promise<RenderInfo> {
  return page.evaluate(() => (window as unknown as GameWindow).__catbeef!.info())
}
export function faces(page: Page): Promise<Faces> {
  return page.evaluate(() => (window as unknown as GameWindow).__catbeef!.faces())
}
/** The HUD root's data-* state (screen, prompt, outcome, phase, btns, charged ...). */
export function hudData(page: Page): Promise<Record<string, string>> {
  return page.evaluate(() => {
    const el = document.querySelector<HTMLElement>('.cbh')
    return el ? { ...el.dataset } as Record<string, string> : {}
  })
}

/** Logged game events, optionally of one mode and from `since` (inclusive). */
export function gameEvents(page: Page, opts: { mode?: AppMode | null; since?: number } = {}): Promise<LoggedEvent[]> {
  return page.evaluate(
    ({ mode, since }) => (window as unknown as GameWindow).__catbeef!.events().filter((e) => (mode === null || e.mode === mode) && e.t >= since),
    { mode: opts.mode === undefined ? 'fight' : opts.mode, since: opts.since ?? Number.NEGATIVE_INFINITY },
  )
}

export function only<K extends GameEvent['type']>(list: readonly LoggedEvent[], type: K): Ev<K>[] {
  return list.filter((e): e is Ev<K> => e.type === type)
}

/** Compact "type@t" trace for assertion messages and attachments. */
export function trace(list: readonly LoggedEvent[], t0 = 0): string {
  return list.map((e) => `${e.type}@${Math.round((e.t - t0) * 10) / 10}`).join(' ')
}

export interface WaitOpts<K extends GameEvent['type']> {
  /** Earliest event time (inclusive). */
  since?: number
  mode?: AppMode | null
  /** Clock step between polls (sim ms with a fake clock, real ms without). */
  step?: number
  /** Give up after this much time. */
  maxMs?: number
  where?: (e: Ev<K>) => boolean
}

/** Advance (fake clock) or wait (real clock) until an event of `type` is logged. */
export async function waitEvent<K extends GameEvent['type']>(page: Page, clock: FakeClock | null, type: K, opts: WaitOpts<K> = {}): Promise<Ev<K>> {
  const { since = Number.NEGATIVE_INFINITY, step = 16, maxMs = 30_000, where } = opts
  const mode = opts.mode === undefined ? 'fight' : opts.mode
  const start = clock ? await clock.now() : Date.now()
  for (;;) {
    const found = only(await gameEvents(page, { mode, since }), type).find((e) => !where || where(e))
    if (found) return found
    const now = clock ? await clock.now() : Date.now()
    if (now - start > maxMs) throw new Error(`no ${type} event within ${maxMs} ms (since ${since})`)
    if (clock) await page.clock.runFor(step)
    else await page.waitForTimeout(step)
  }
}

/** Advance (fake clock) until `check` holds for a page-side value. */
export async function waitUntil<T>(page: Page, clock: FakeClock, read: () => Promise<T>, check: (v: T) => boolean, opts: { step?: number; maxMs?: number; what?: string } = {}): Promise<T> {
  const { step = 16, maxMs = 30_000 } = opts
  const start = await clock.now()
  for (;;) {
    const v = await read()
    if (check(v)) return v
    if ((await clock.now()) - start > maxMs) throw new Error(`timed out waiting for ${opts.what ?? 'condition'}; last value ${JSON.stringify(v)}`)
    await page.clock.runFor(step)
  }
}

/**
 * Advance the fake clock until a tap may rematch (src/sim/flow.ts rematchOpen): the result card is up and,
 * on a win with the sleeper planned, HOOD STOLEN has been on screen briefly. The HUD turns the Rematch plate
 * on at that moment. Returns the sim time it opened at (never earlier than roundEnd + resultLockMs).
 */
export async function untilRematchOpen(page: Page, clock: FakeClock, end: { t: number }, lockMs: number): Promise<number> {
  const now = await clock.now()
  if (now < end.t + lockMs) await clock.to(end.t + lockMs)
  await waitUntil(page, clock, () => page.locator('.cbh-rematch.is-on').count(), (n) => n === 1, { step: 16, maxMs: 9000, what: 'the Rematch plate (rematch open)' })
  return clock.now()
}

// ------------------------------------------------------------------------------------------------ flows

/**
 * These specs test the classic (V1) rules: a path that does not choose its controls opens with ?controls=classic (the
 * game's default is the V2 beginner duel; classic capture plan names pick classic on their own).
 */
export function classicPath(path: string): string {
  if (/[?&]controls=/.test(path)) return path
  const hash = path.indexOf('#')
  const [base, tail] = hash < 0 ? [path, ''] : [path.slice(0, hash), path.slice(hash)]
  return `${base}${base.includes('?') ? '&' : '?'}controls=classic${tail}`
}

/**
 * goto + wait for window.__catbeef.ready. With a fake clock the clock is installed first and stepped.
 *
 * Other agents edit src/ while the suite runs, and Vite serves whatever is on disk: a page that loads a
 * half-saved module never starts (main.ts logs the error, `ready` never comes). Such a load is retried
 * (twice, 2 s apart); its errors move from diag.errors to diag.bootRetries and the retry is annotated on
 * the test, so it is visible but does not count as a game error. A start-up error that persists still fails.
 */
export async function boot(page: Page, clock: FakeClock | null, path = '/', opts: { hz?: number } = {}): Promise<void> {
  if (clock && !clock.installed) await clock.install(opts)
  const diag = DIAGNOSTICS.get(page)
  const url = classicPath(path)
  for (let attempt = 1; ; attempt++) {
    const mark = diag?.mark() ?? { errors: 0, pageErrors: 0 }
    await page.goto(url, { waitUntil: 'load' })
    const deadline = Date.now() + 60_000
    let failedAt = Number.NaN
    let ready = false
    for (;;) {
      try {
        ready = await page.evaluate(() => (window as unknown as GameWindow).__catbeef?.ready === true)
      } catch {
        ready = false // the document was still loading
      }
      if (ready) break
      const failed = !!diag && diag.errors.length > mark.errors
      if (failed && Number.isNaN(failedAt)) failedAt = Date.now()
      if (Date.now() > deadline || (failed && Date.now() - failedAt > 1500)) break
      if (clock) await page.clock.runFor(16)
      else await page.waitForTimeout(50)
    }
    if (ready) break
    const errors = diag ? diag.errors.slice(mark.errors) : []
    if (!errors.length || attempt >= 3) throw new Error(`window.__catbeef never became ready${errors.length ? `: ${errors.join(' | ')}` : ''}`)
    diag!.discardSince(mark)
    try {
      base.info().annotations.push({ type: 'boot retry', description: `attempt ${attempt} never started (src mid-edit?): ${errors.join(' | ').slice(0, 400)}` })
    } catch {
      // not inside a test
    }
    await page.waitForTimeout(2000)
  }
  if (clock) await page.clock.runFor(16) // one frame so the HUD has drawn the title screen
}

export function viewport(page: Page): { width: number; height: number } {
  const v = page.viewportSize()
  if (!v) throw new Error('no viewport')
  return v
}

/** Touch-tap the title screen (its full-screen HUD button). Returns the fight's roundStart. */
export async function startFight(page: Page, touch: Touch): Promise<Ev<'roundStart'>> {
  const { width, height } = viewport(page)
  const before = only(await gameEvents(page), 'roundStart').length
  await touch.tap(Math.round(width / 2), Math.round(height * 0.55))
  await expect.poll(() => gameMode(page), { message: 'a tap on the title starts a fight', timeout: 10_000 }).toBe('fight')
  const starts = only(await gameEvents(page), 'roundStart')
  expect(starts.length, 'one tap starts exactly one round').toBe(before + 1)
  return starts[starts.length - 1]!
}

export interface Chew {
  t: number
  ex: number
  durationMs: number
  /** Visible tell start = chew end. */
  tellStart: number
}

/** Advance to the next chewStart at or after `since`. `jumpTo` skips dead time first (all frames still run). */
export async function nextChew(page: Page, clock: FakeClock, since: number, jumpTo?: number): Promise<Chew> {
  if (jumpTo !== undefined && jumpTo > (await clock.now())) await clock.to(jumpTo)
  const c = await waitEvent(page, clock, 'chewStart', { since, step: 16, maxMs: 6000 })
  return { t: c.t, ex: c.ex, durationMs: c.durationMs, tellStart: c.t + c.durationMs }
}

/** roundStart → first chew. */
export function firstChew(page: Page, clock: FakeClock, rs: Ev<'roundStart'>): Promise<Chew> {
  return nextChew(page, clock, rs.t, rs.t + rs.introMs - 1)
}

/** Point in the middle of the frame (well away from the HUD's bottom prompts and top bars). */
export function gamePoint(page: Page, fx = 0.62, fy = 0.5): { x: number; y: number } {
  const { width, height } = viewport(page)
  return { x: Math.round(width * fx), y: Math.round(height * fy) }
}

/** A fresh context with this project's phone emulation (for runs that need their own page clock). */
export function newPhoneContext(browser: Browser, info: TestInfo): Promise<BrowserContext> {
  const u = info.project.use
  return browser.newContext({
    viewport: u.viewport ?? null,
    deviceScaleFactor: u.deviceScaleFactor,
    hasTouch: u.hasTouch,
    isMobile: u.isMobile,
    baseURL: u.baseURL,
  })
}

// ------------------------------------------------------------------------------------------------ capture mode

/** Capture mode: seek forward in 60 Hz frame steps so per-frame HUD logic (bars, sleeper phase) runs as live. */
export async function seekTo(page: Page, ms: number): Promise<void> {
  await page.evaluate((target) => {
    const cb = (window as unknown as GameWindow).__catbeef!
    const h = 1000 / 60
    for (let t = cb.now() + h; t < target - 1e-6; t += h) cb.seek(t)
    cb.seek(target)
  }, ms)
}

/**
 * Pose HUD animations at sim time: WAAPI animations tagged at creation are paused at (now - start), CSS
 * transitions are finished. HUD flashes otherwise run on the real clock, so a capture taken right after
 * seek() would show every callout at its first real-time millisecond.
 */
export async function settleHud(page: Page): Promise<void> {
  await page.evaluate(() => {
    const now = (window as unknown as GameWindow).__catbeef!.now()
    for (const a of document.getAnimations()) {
      const t0 = (a as Animation & { e2eSimT?: number }).e2eSimT
      if (typeof t0 === 'number' && Number.isFinite(t0)) {
        a.pause()
        a.currentTime = Math.max(0, now - t0)
      } else if (typeof CSSTransition !== 'undefined' && a instanceof CSSTransition) a.finish()
    }
  })
  await page.waitForTimeout(30)
}

export async function installCaptureTools(page: Page): Promise<void> {
  await page.addInitScript(installAnimationTagger)
}

export async function installMeter(page: Page): Promise<void> {
  await page.addInitScript(installFrameMeter)
}

// ------------------------------------------------------------------------------------------------ geometry

export interface Box {
  name: string
  x: number
  y: number
  w: number
  h: number
}

/** Visible HUD boxes in frame CSS px: top bars, badge, prompt labels/rings/arrows/taps and flash callouts. */
export function visibleHudBoxes(page: Page): Promise<Box[]> {
  return page.evaluate(() => {
    const frame = document.getElementById('frame')!.getBoundingClientRect()
    const parts: Array<[string, string]> = [
      ['plate:mango', '.cbh-side--mango'],
      ['plate:cash', '.cbh-side--cash'],
      ['timer', '.cbh-timer'],
      ['badge', '.cbh-badge'],
      ['growl:label', '.cbh-growl__label > span'],
      ['growl:charged', '.cbh-growl__charged > span'],
      ['growl:ring', '.cbh-ring'],
      ['growl:hint', '.cbh-hint__t > span'],
      ['growl:hintArrow', '.cbh-hint .cbh-arrow__svg'],
      ['growl:guardPaw', '.cbh-hint__paw'],
      ['bap:label', '.cbh-bap__label > span'],
      ['bap:bar', '.cbh-bapbar'],
      ['bap:thumb', '.cbh-bap__thumb'],
      ['swipe:label', '.cbh-swipe__label > span'],
      ['swipe:arrow', '.cbh-swipe__arrow .cbh-arrow__svg'],
      ['counter:label', '.cbh-counter__label > span'],
      ['counter:tap', '.cbh-tap'],
      ['finisher:label', '.cbh-fin__label > span'],
      ['finisher:ring', '.cbh-fin__ring'],
      ['call:dodge', '.cbh-call--dodge .cbh-call__t > span'],
      ['call:dodgeArrow', '.cbh-call--dodge .cbh-arrow__svg'],
      ['call:late', '.cbh-call--late .cbh-call__t > span'],
      ['call:slap', '.cbh-call--slap .cbh-gold__fill > span'],
      ['call:whiff', '.cbh-call--whiff .cbh-call__t > span'],
      ['call:timeUp', '.cbh-call--time .cbh-call__t > span'],
      ['call:bap', '.cbh-call--bap .cbh-gold__fill > span'],
      ['call:cause', '.cbh-call--cause .cbh-call__t > span'],
      ['call:cheap', '.cbh-call--cheap .cbh-call__t > span'],
      // Instant replay badge.
      ['replay:badge', '.cbh-rp__plate'],
      ['replay:skip', '.cbh-rp__skip > span'],
      // Result screen: headings, plates, buttons and the tap hint (opacity gates which ones are showing).
      ['result:settled', '.cbh-settled__t .cbh-gold__fill > span'],
      ['result:stolen', '.cbh-stolen__t > span'],
      ['result:chewed', '.cbh-chewed__t > span'],
      ['result:alarm', '.cbh-alarm__t > span'],
      ['result:draw', '.cbh-draw'],
      ['result:rematch', '.cbh-rematch'],
      ['result:replay', '.cbh-replay'],
      ['result:hint', '.cbh-res__hint > span'],
      ['toggles', '.cbh-toggles .cbh-toggle'],
    ]
    const opacity = (el: Element): number => {
      let o = 1
      for (let e: Element | null = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity)
      return o
    }
    const out: Array<{ name: string; x: number; y: number; w: number; h: number }> = []
    for (const [name, sel] of parts) {
      document.querySelectorAll(sel).forEach((el, i) => {
        const r = el.getBoundingClientRect()
        if (r.width < 1 || r.height < 1) return
        if (getComputedStyle(el).visibility !== 'visible' || opacity(el) < 0.05) return
        out.push({ name: i ? `${name}#${i + 1}` : name, x: r.left - frame.left, y: r.top - frame.top, w: r.width, h: r.height })
      })
    }
    return out
  })
}

/** Head box around a projected head point: ±11 % of the frame width (measured head half-size at 390 px). */
export function headBox(name: string, p: ScreenPoint, frameW: number): Box {
  const r = Math.round(frameW * 0.11)
  return { name, x: p.x - r, y: p.y - r, w: 2 * r, h: 2 * r }
}

export function overlap(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

/** Distance from a box to the nearest frame edge (negative when it sticks out). */
export function edgeMargin(b: Box, w: number, h: number): number {
  return Math.min(b.x, b.y, w - (b.x + b.w), h - (b.y + b.h))
}

/** Draw head boxes and HUD boxes over the page for an annotated review capture; returns a cleanup. */
export async function annotate(page: Page, heads: Box[], hud: Box[]): Promise<() => Promise<void>> {
  await page.evaluate(
    ({ heads, hud }) => {
      const frame = document.getElementById('frame')!.getBoundingClientRect()
      const layer = document.createElement('div')
      layer.id = 'e2e-annotations'
      Object.assign(layer.style, { position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: '2147483647' })
      const add = (b: { name: string; x: number; y: number; w: number; h: number }, color: string): void => {
        const d = document.createElement('div')
        Object.assign(d.style, {
          position: 'absolute',
          left: `${frame.left + b.x}px`,
          top: `${frame.top + b.y}px`,
          width: `${b.w}px`,
          height: `${b.h}px`,
          outline: `2px solid ${color}`,
          font: '10px monospace',
          color,
          textShadow: '0 0 2px #000',
        })
        d.textContent = b.name
        layer.append(d)
      }
      for (const b of hud) add(b, '#ff3cf2')
      for (const b of heads) add(b, b.name === 'mango' ? '#ffc21a' : '#1ee6ff')
      document.body.append(layer)
    },
    { heads, hud },
  )
  return async () => {
    await page.evaluate(() => document.getElementById('e2e-annotations')?.remove())
  }
}

// ------------------------------------------------------------------------------------------------ stats

export function percentile(values: readonly number[], p: number): number {
  if (!values.length) return Number.NaN
  const s = [...values].sort((a, b) => a - b)
  const i = Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))
  return s[i]!
}

export const round1 = (n: number): number => Math.round(n * 10) / 10

// ------------------------------------------------------------------------------------------------ fixtures

export interface Harness {
  diag: Diagnostics
  touch: Touch
  clock: FakeClock
}

/** Annotation type that exempts a test from the uncaught-page-error gate (none uses it today). */
export const ALLOW_PAGE_ERRORS = 'allow-page-errors'

export const test = base.extend<Harness>({
  diag: [
    async ({ page }, use, testInfo) => {
      const diag = await prepare(page)
      await use(diag)
      const text = diag.report()
      if (text) await testInfo.attach('browser-console.txt', { body: text, contentType: 'text/plain' })
      // Missing optional art does not fail a test (placeholders stand in), but it is never silent.
      const missing = [...new Set(diag.missingArt.map((u) => new URL(u).pathname))]
      if (missing.length) testInfo.annotations.push({ type: 'missing art (placeholder used)', description: missing.join(', ') })
      // Every test on the default page: an uncaught exception in the page (a handler or the frame loop
      // throwing mid-round) fails it, even when no assertion happened to look at the broken behaviour.
      // Start-up errors of page loads that boot() retried are kept in bootRetries, not here.
      if (!testInfo.annotations.some((a) => a.type === ALLOW_PAGE_ERRORS)) {
        expect(diag.pageErrors, `uncaught page errors during the test:\n${diag.pageErrors.join('\n')}`).toEqual([])
      }
    },
    { auto: true },
  ],
  touch: async ({ page }, use) => {
    await use(await Touch.attach(page))
  },
  clock: async ({ page }, use) => {
    await use(new FakeClock(page))
  },
})

export { expect }
