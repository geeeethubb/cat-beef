// (b4) Frame-rate independence of every boundary through real CDP touch: the page's requestAnimationFrame
// runs on a 30, 60 or 120 Hz grid of the fake timeline (helpers.ts installRafCadence) and the same touch
// script plays the growl (399/400), dodge (420/421), counter (600/601) and finisher (299/300, 650/651)
// boundaries, and the bap's gold zone (a release 279/280 and 460/461 ms after the bar opens, a hold to the
// bar's end, a bap into the raised guard). Outcomes must match the rules at every rate and the event logs
// must be identical across rates. Runs in its own project (one viewport: the sim does not depend on the viewport) to bound runtime;
// timing.spec.ts keeps the ArrowLeft dodge check at 30/60/120 Hz on every viewport.
import type { Browser, Page, TestInfo } from '@playwright/test'
import { bap as B, rules, round as R } from '../src/tuning.ts'
import {
  test,
  expect,
  boot,
  startFight,
  firstChew,
  nextChew,
  gameEvents,
  only,
  trace,
  gamePoint,
  prepare,
  newPhoneContext,
  percentile,
  FakeClock,
  Touch,
  untilRematchOpen,
  waitEvent,
  type Chew,
  type Ev,
  type LoggedEvent,
} from './helpers.ts'
import { playExchange, type ExScript } from './inputs.ts'

const SEED = 4242
const HZ = [30, 60, 120] as const

interface Session {
  page: Page
  clock: FakeClock
  touch: Touch
}

type Rel = Array<Record<string, unknown>>
/** A round's events relative to its roundStart, without the app mode. */
function rel(list: readonly LoggedEvent[], t0: number): Rel {
  return list.map((e) => {
    const r: Record<string, unknown> = { ...e, t: e.t - t0 }
    delete r.mode
    return r
  })
}

async function rematch(s: Session, end: Ev<'roundEnd'>): Promise<Ev<'roundStart'>> {
  // Rematch opens once the result is up (the Rematch plate), never before roundEnd + resultLockMs.
  await untilRematchOpen(s.page, s.clock, end, R.resultLockMs)
  const p = gamePoint(s.page, 0.5, 0.33)
  await s.touch.tap(p.x, p.y)
  await expect.poll(async () => only(await gameEvents(s.page, { since: end.t }), 'roundStart').length, { message: 'rematch tap', timeout: 10_000 }).toBe(1)
  return only(await gameEvents(s.page, { since: end.t }), 'roundStart')[0]!
}

/** Play exchanges from `rs` on; returns the round's events relative to roundStart. */
async function playRound(s: Session, rs: Ev<'roundStart'>, script: ExScript[]): Promise<{ ev: LoggedEvent[]; end: Ev<'roundEnd'> | undefined }> {
  let chew = await firstChew(s.page, s.clock, rs)
  for (let k = 0; k < script.length; k++) {
    const played = await playExchange(s.page, s.clock, s.touch, chew, script[k]!)
    const over = only(await gameEvents(s.page, { since: rs.t }), 'roundEnd')[0]
    if (over || k === script.length - 1) break
    chew = await nextChew(s.page, s.clock, played.end.t, played.end.t + Math.min(R.recoverHitMs, R.recoverCounterMs) - 1)
  }
  const ev = await gameEvents(s.page, { since: rs.t })
  return { ev, end: only(ev, 'roundEnd')[0] }
}

async function session(browser: Browser, info: TestInfo, hz: number, run: (s: Session) => Promise<void>): Promise<{ frames: number[]; errors: string[] }> {
  const context = await newPhoneContext(browser, info)
  try {
    const page = await context.newPage()
    const diag = await prepare(page)
    const clock = new FakeClock(page)
    const touch = await Touch.attach(page)
    await boot(page, clock, `/?seed=${SEED}`, { hz })
    await run({ page, clock, touch })
    const frames = await page.evaluate(() => (window as unknown as { __e2e: { frames: number[] } }).__e2e.frames.slice())
    return { frames, errors: diag.pageErrors.slice() }
  } finally {
    await context.close()
  }
}

/** Frame cadence actually seen by the page: enough frames, intervals within 1 ms of 1000/hz. */
function checkCadence(hz: number, frames: number[], what: string): string {
  const iv = frames.slice(1).map((t, i) => t - frames[i]!)
  const steady = iv.slice(5)
  expect(steady.length, `${what}: the rAF cadence override drove the game loop`).toBeGreaterThan(hz * 3)
  expect(Math.min(...steady), what).toBeGreaterThanOrEqual(Math.floor(1000 / hz))
  expect(Math.max(...steady), what).toBeLessThanOrEqual(Math.ceil(1000 / hz))
  return `${hz} Hz: ${frames.length} frames, interval p50 ${percentile(steady, 50)} ms [${Math.min(...steady)}-${Math.max(...steady)}]`
}

/** On-the-line inputs: everything lands. One round, KO in the first exchange. */
const INCLUSIVE: ExScript[] = [{ growl: { ms: rules.charge }, swipeAt: rules.dodge, taps: [100, rules.counter], finisher: { at: 100, hold: rules.min } }]
/** 650 ms finisher hold lands (KO). */
const MAX_IN: ExScript[] = [{ growl: { ms: rules.charge + 50 }, swipeAt: 150, taps: [80, 210], finisher: { at: 100, hold: rules.max } }]
/** 299 ms finisher hold misses. */
const MIN_OUT: ExScript[] = [{ growl: { ms: rules.charge + 50 }, swipeAt: 150, taps: [80, 210], finisher: { at: 100, hold: rules.min - 1 } }]
/** 1 ms past each line: 399 ms growl, swipe at 421 (late), first tap at 601, then a 651 ms finisher hold. */
const EXCLUSIVE: ExScript[] = [
  { growl: { ms: rules.charge - 1 }, swipeAt: rules.dodge + 1 },
  { growl: { ms: rules.charge + 50 }, swipeAt: 150, taps: [rules.counter + 1] },
  { swipeAt: 150, taps: [80, 210], finisher: { at: 100, hold: rules.max + 1 } },
]

test.describe('frame-rate independence of every boundary (real touch, rAF at 30/60/120 Hz)', () => {
  test('growl, dodge, counter and finisher boundaries give the same outcomes and the same event log at 30, 60 and 120 Hz', async ({ browser }, testInfo) => {
    test.setTimeout(600_000)
    const logs: Record<string, Record<number, Rel>> = { inclusive: {}, maxIn: {}, minOut: {}, exclusive: {} }
    const cadence: string[] = []
    for (const hz of HZ) {
      // Session A: inclusive round (KO) -> rematch -> 650 ms hold (KO) -> rematch -> 299 ms hold (miss).
      const a = await session(browser, testInfo, hz, async (s) => {
        let rs = await startFight(s.page, s.touch)
        let r = await playRound(s, rs, INCLUSIVE)
        logs.inclusive![hz] = rel(r.ev, rs.t)
        const inc = r.ev
        const msg = `${hz} Hz inclusive: ${trace(inc, rs.t)}`
        const chew = only(inc, 'chewStart')[0]!
        const dodge = only(inc, 'dodge')[0]
        expect(only(inc, 'charged').map((e) => e.t - chew.t), `${msg} (growl ${rules.charge} banks)`).toEqual([60 + rules.charge])
        expect(dodge?.dodgeMs, `${msg} (swipe at ${rules.dodge} dodges)`).toBe(rules.dodge)
        expect(only(inc, 'counterTap').map((e) => [e.t - dodge!.t, e.n]), `${msg} (tap at ${rules.counter} counts)`).toEqual([
          [100, 1],
          [rules.counter, 2],
        ])
        expect(only(inc, 'finisherRelease').map((e) => [e.heldMs, e.success]), `${msg} (hold ${rules.min} lands)`).toEqual([[rules.min, true]])
        expect([r.end?.outcome, r.end?.reason], msg).toEqual(['win', 'ko'])

        rs = await rematch(s, r.end!)
        r = await playRound(s, rs, MAX_IN)
        logs.maxIn![hz] = rel(r.ev, rs.t)
        expect(only(r.ev, 'finisherRelease').map((e) => [e.heldMs, e.success]), `${hz} Hz: hold ${rules.max} lands: ${trace(r.ev, rs.t)}`).toEqual([[rules.max, true]])
        expect(r.end?.reason).toBe('ko')

        rs = await rematch(s, r.end!)
        r = await playRound(s, rs, MIN_OUT)
        logs.minOut![hz] = rel(r.ev, rs.t)
        expect(only(r.ev, 'finisherRelease').map((e) => [e.heldMs, e.success]), `${hz} Hz: hold ${rules.min - 1} misses: ${trace(r.ev, rs.t)}`).toEqual([[rules.min - 1, false]])
        expect(r.end).toBeUndefined()
      })
      cadence.push(checkCadence(hz, a.frames, `${hz} Hz session A`))
      expect(a.errors, `${hz} Hz session A page errors`).toEqual([])

      // Session B: 1 ms past every line in one round.
      const b = await session(browser, testInfo, hz, async (s) => {
        const rs = await startFight(s.page, s.touch)
        const r = await playRound(s, rs, EXCLUSIVE)
        logs.exclusive![hz] = rel(r.ev, rs.t)
        const ev = r.ev
        const msg = `${hz} Hz exclusive: ${trace(ev, rs.t)}`
        const chews = only(ev, 'chewStart')
        const ends = only(ev, 'exchangeEnd')
        expect(ends, msg).toHaveLength(3)
        // ex0: growl 399 does not bank; swipe at 421 is struck late at its own time.
        const tell0 = chews[0]!.t + chews[0]!.durationMs
        expect(ends[0]!.input.growl, msg).toBe(rules.charge - 1)
        expect(only(ev, 'struck').map((e) => [e.t - tell0, e.late]), msg).toEqual([[rules.dodge + 1, true]])
        // ex1: a first tap at dodge + 601 is not a counter tap.
        expect([ends[1]!.input.taps, ends[1]!.result.dealt], msg).toEqual([[rules.counter + 1], 0])
        // ex2: a 651 ms finisher hold misses (two counter hits only, the charge is spent).
        expect(only(ev, 'finisherRelease').map((e) => [e.heldMs, e.success]), msg).toEqual([[rules.max + 1, false]])
        expect([ends[2]!.result.dealt, ends[2]!.result.charged], msg).toEqual([2, false])
        expect(only(ev, 'charged'), `${msg} (only the 450 ms growl of ex1 banks)`).toHaveLength(1)
        expect(r.end).toBeUndefined()
      })
      cadence.push(checkCadence(hz, b.frames, `${hz} Hz session B`))
      expect(b.errors, `${hz} Hz session B page errors`).toEqual([])
    }
    testInfo.annotations.push({ type: 'hz', description: cadence.join('; ') })
    await testInfo.attach('framerate-logs.json', { body: JSON.stringify(logs, null, 2), contentType: 'application/json' })
    for (const [name, byHz] of Object.entries(logs)) {
      expect(byHz[60], `${name}: 60 Hz event log equals 30 Hz`).toEqual(byHz[30])
      expect(byHz[120], `${name}: 120 Hz event log equals 30 Hz`).toEqual(byHz[30])
    }
  })

  test('the bap zone edges, the hold to the bar\u2019s end and the block give the same outcomes and the same event log at 30, 60 and 120 Hz', async ({ browser }, testInfo) => {
    test.setTimeout(600_000)
    /** One bap round: the first chew's bap (press 60 ms in), its sequel, then a KO from the next tell (charge kept). */
    interface BapRound {
      name: string
      /** Release ms after the bar opens, or 'hold' (held to the bar's end). */
      rel: number | 'hold'
      /** After a landed bap: straight back in with a mid-zone bap into the guard (blocked). */
      intoGuard?: boolean
      outcome: 'hit' | 'whiff' | null
    }
    const MID = (B.zoneStartMs + B.zoneEndMs) / 2
    const ROUNDS: BapRound[] = [
      { name: 'zoneStart-1', rel: B.zoneStartMs - 1, outcome: null },
      { name: 'zoneStart', rel: B.zoneStartMs, intoGuard: true, outcome: 'hit' },
      { name: 'zoneEnd', rel: B.zoneEndMs, outcome: 'hit' },
      { name: 'zoneEnd+1', rel: B.zoneEndMs + 1, outcome: 'whiff' },
      { name: 'hold', rel: 'hold', outcome: 'whiff' },
    ]
    const KO: ExScript = { swipeAt: 150, taps: [80, 210], finisher: { at: 100, hold: 420 } }
    const logs: Record<string, Record<number, Rel>> = Object.fromEntries(ROUNDS.map((r) => [r.name, {}]))
    const cadence: string[] = []
    const play = async (s: Session, rs: Ev<'roundStart'>, r: BapRound): Promise<{ ev: LoggedEvent[]; end: Ev<'roundEnd'> | undefined }> => {
      const p = gamePoint(s.page)
      const chew = await firstChew(s.page, s.clock, rs)
      const t0 = chew.t + 60
      const open = t0 + rules.charge
      await s.clock.to(t0)
      await s.touch.down(p.x, p.y)
      if (r.rel === 'hold') {
        await s.clock.to(open + B.barMs + 20)
        await s.touch.up()
      } else {
        await s.clock.to(open + r.rel)
        await s.touch.up()
      }
      if (r.intoGuard) {
        const t2 = open + (r.rel as number) + 20
        await s.clock.to(t2)
        await s.touch.down(p.x, p.y)
        await s.clock.to(t2 + rules.charge + MID)
        await s.touch.up()
      }
      // the chew the KO is played on: the resumed one after a guard, a fresh one after a cheap shot, or this one
      let next: Chew = chew
      if (r.outcome === 'hit') {
        const c = await waitEvent(s.page, s.clock, 'chewResume', { since: chew.t, step: 16, maxMs: 6000 })
        next = { t: c.t, ex: c.ex, durationMs: c.durationMs, tellStart: c.t + c.durationMs }
      } else if (r.outcome === 'whiff') {
        const c = await waitEvent(s.page, s.clock, 'chewStart', { since: chew.t + 1, step: 16, maxMs: 6000 })
        next = { t: c.t, ex: c.ex, durationMs: c.durationMs, tellStart: c.t + c.durationMs }
      }
      await playExchange(s.page, s.clock, s.touch, next, KO)
      const ev = await gameEvents(s.page, { since: rs.t })
      return { ev, end: only(ev, 'roundEnd')[0] }
    }
    for (const hz of HZ) {
      const a = await session(browser, testInfo, hz, async (s) => {
        let rs = await startFight(s.page, s.touch)
        for (let i = 0; i < ROUNDS.length; i++) {
          const r = ROUNDS[i]!
          if (i > 0) rs = await rematch(s, (await gameEvents(s.page, { since: rs.t })).filter((e): e is Ev<'roundEnd'> => e.type === 'roundEnd')[0]!)
          const out = await play(s, rs, r)
          logs[r.name]![hz] = rel(out.ev, rs.t)
          const msg = `${hz} Hz ${r.name}: ${trace(out.ev, rs.t)}`
          const baps = only(out.ev, 'bap')
          const chew = only(out.ev, 'chewStart')[0]!
          const open = chew.t + 60 + rules.charge
          expect(only(out.ev, 'barOpen').map((e) => e.t)[0], msg).toBe(open)
          if (r.outcome === null) expect(baps, msg).toEqual([])
          else if (r.rel === 'hold') expect(baps.map((e) => [e.t - open, e.outcome]), msg).toEqual([[B.barMs, 'whiff']])
          else {
            const want: Array<[number, string]> = [[r.rel, r.outcome]]
            if (r.intoGuard) want.push([MID, 'blocked'])
            expect(baps.map((e) => [e.release, e.outcome]), msg).toEqual(want)
          }
          const cheap = only(out.ev, 'cheapShot').map((e) => e.cause)
          expect(cheap, msg).toEqual(r.intoGuard ? ['blocked'] : r.outcome === 'whiff' ? ['whiff'] : [])
          expect([out.end?.outcome, out.end?.reason], `${msg} (the KO after it, charge kept)`).toEqual(['win', 'ko'])
        }
      })
      cadence.push(checkCadence(hz, a.frames, `${hz} Hz bap session`))
      expect(a.errors, `${hz} Hz bap session page errors`).toEqual([])
    }
    testInfo.annotations.push({ type: 'hz', description: cadence.join('; ') })
    await testInfo.attach('framerate-bap-logs.json', { body: JSON.stringify(logs, null, 2), contentType: 'application/json' })
    for (const [name, byHz] of Object.entries(logs)) {
      expect(byHz[60], `${name}: 60 Hz event log equals 30 Hz`).toEqual(byHz[30])
      expect(byHz[120], `${name}: 120 Hz event log equals 30 Hz`).toEqual(byHz[30])
    }
  })
})
