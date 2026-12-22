// (b) Timing boundaries through the real DOM input path (CDP touch and keyboard) on a paused page clock.
// Every input is dispatched while performance.now()/Event.timeStamp stand exactly on the target, and the
// boundaries come from the shared module (combat.mjs rules via src/tuning.ts), never from literals.
import { rules, round as R } from '../src/tuning.ts'
import type { Page } from '@playwright/test'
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
  flickLeft,
  gamePoint,
  roundState,
  prepare,
  newPhoneContext,
  FakeClock,
  Touch,
  percentile,
  type Chew,
  type LoggedEvent,
} from './helpers.ts'

type Via = 'keyboard' | 'touch'

/** Press (Space or a finger at the game point) at `at`. */
async function press(page: Page, clock: FakeClock, touch: Touch, via: Via, at: number): Promise<void> {
  await clock.to(at)
  if (via === 'keyboard') await page.keyboard.down('Space')
  else {
    const p = gamePoint(page)
    await touch.down(p.x, p.y)
  }
}
async function release(page: Page, clock: FakeClock, touch: Touch, via: Via, at: number): Promise<void> {
  await clock.to(at)
  if (via === 'keyboard') await page.keyboard.up('Space')
  else await touch.up()
}
/** Dodge swipe whose recognition lands exactly on `at` (keyboard: ArrowLeft; touch: a 48 px flick crossing 32 px at `at`). */
async function swipe(page: Page, clock: FakeClock, touch: Touch, via: Via, at: number): Promise<void> {
  if (via === 'keyboard') {
    await clock.to(at)
    await page.keyboard.press('ArrowLeft')
  } else await flickLeft(clock, touch, { ...gamePoint(page, 0.7), crossAt: at })
}

async function fightToChew(page: Page, clock: FakeClock, touch: Touch): Promise<Chew> {
  const rs = await startFight(page, touch)
  return firstChew(page, clock, rs)
}

test.describe('timing boundaries (fake page clock, real DOM input)', () => {
  test.beforeEach(async ({ page, clock }) => {
    await boot(page, clock)
  })

  for (const via of ['keyboard', 'touch'] as const) {
    test.describe(via, () => {
      for (const hold of [rules.charge - 1, rules.charge]) {
        const banks = hold >= rules.charge
        test(`growl released after ${hold} ms ${banks ? 'banks' : 'does not bank'} a charge`, async ({ page, clock, touch }) => {
          const chew = await fightToChew(page, clock, touch)
          const t0 = chew.t + 60
          await press(page, clock, touch, via, t0)
          await release(page, clock, touch, via, t0 + hold)
          await clock.to(chew.tellStart - 1)
          const ev = await gameEvents(page, { since: chew.t })
          const msg = trace(ev, chew.t)
          expect(only(ev, 'growlStart').map((e) => e.t), msg).toEqual([t0])
          expect(only(ev, 'growlStop').map((e) => [e.t, e.reason]), msg).toEqual([[t0 + hold, 'release']])
          expect(only(ev, 'charged').map((e) => e.t), msg).toEqual(banks ? [t0 + rules.charge] : [])
          expect((await roundState(page)).charged).toBe(banks)
        })
      }

      for (const d of [rules.dodge, rules.dodge + 1]) {
        const dodges = d <= rules.dodge
        test(`swipe at tell + ${d} ms ${dodges ? 'dodges' : 'is struck as late'}`, async ({ page, clock, touch }) => {
          const chew = await fightToChew(page, clock, touch)
          const at = chew.tellStart + d
          await swipe(page, clock, touch, via, at)
          await clock.to(chew.tellStart + rules.dodge + R.graceMs + 60)
          const ev = await gameEvents(page, { since: chew.tellStart })
          const msg = trace(ev, chew.tellStart)
          expect(only(ev, 'tellStart').map((e) => e.t), msg).toEqual([chew.tellStart])
          if (dodges) {
            expect(only(ev, 'dodge').map((e) => [e.t, e.dodgeMs]), msg).toEqual([[at, d]])
            expect(only(ev, 'struck'), msg).toEqual([])
          } else {
            expect(only(ev, 'dodge'), msg).toEqual([])
            expect(only(ev, 'struck').map((e) => [e.t, e.late]), msg).toEqual([[at, true]])
          }
        })
      }

      for (const c of [rules.counter, rules.counter + 1]) {
        const counts = c <= rules.counter
        test(`first tap at dodge + ${c} ms ${counts ? 'is a counter tap' : 'is not counted'}`, async ({ page, clock, touch }) => {
          const chew = await fightToChew(page, clock, touch)
          const dodgeT = chew.tellStart + 150
          await swipe(page, clock, touch, via, dodgeT)
          const at = dodgeT + c
          await press(page, clock, touch, via, at)
          await release(page, clock, touch, via, at + 30)
          const close = dodgeT + rules.counter + R.graceMs
          await clock.to(close + 30)
          const ev = await gameEvents(page, { since: chew.tellStart })
          const msg = trace(ev, dodgeT)
          expect(only(ev, 'dodge').map((e) => e.t), msg).toEqual([dodgeT])
          expect(only(ev, 'counterTap').map((e) => [e.t, e.n]), msg).toEqual(counts ? [[at, 1]] : [])
          const end = only(ev, 'exchangeEnd')
          expect(end.map((e) => [e.t, e.result.dealt]), msg).toEqual([[close, counts ? 1 : 0]])
          // The press was seen at its true phase-relative time either way (the flick's own release never is).
          expect(end[0]!.input.taps, msg).toEqual([c])
        })
      }

      for (const h of [rules.min - 1, rules.min, rules.max, rules.max + 1]) {
        const lands = h >= rules.min && h <= rules.max
        test(`finisher held ${h} ms ${lands ? 'lands' : 'misses'}`, async ({ page, clock, touch }) => {
          const chew = await fightToChew(page, clock, touch)
          // Bank a charge, dodge, two counter taps: the finisher window opens at the second tap.
          await press(page, clock, touch, via, chew.t + 60)
          await release(page, clock, touch, via, chew.t + 60 + rules.charge + 50)
          const dodgeT = chew.tellStart + 150
          await swipe(page, clock, touch, via, dodgeT)
          await press(page, clock, touch, via, dodgeT + 80)
          await release(page, clock, touch, via, dodgeT + 120)
          const open = dodgeT + 210
          await press(page, clock, touch, via, open)
          await release(page, clock, touch, via, open + 40)
          const pressT = open + 100
          await press(page, clock, touch, via, pressT)
          await release(page, clock, touch, via, pressT + h)
          await clock.to(pressT + h + 60)
          const ev = await gameEvents(page, { since: chew.t })
          const msg = trace(ev, open)
          expect(only(ev, 'charged'), msg).toHaveLength(1)
          expect(only(ev, 'counterTap').map((e) => e.n), msg).toEqual([1, 2])
          expect(only(ev, 'finisherOpen').map((e) => e.t), msg).toEqual([open])
          expect(only(ev, 'finisherPress').map((e) => e.t), msg).toEqual([pressT])
          expect(only(ev, 'finisherRelease').map((e) => [e.t, e.heldMs, e.success]), msg).toEqual([[pressT + h, h, lands]])
          expect(only(ev, 'exchangeEnd').map((e) => e.result.dealt), msg).toEqual([lands ? 4 : 2])
          if (lands) expect(only(ev, 'roundEnd').map((e) => [e.outcome, e.reason]), msg).toEqual([['win', 'ko']])
          else expect((await roundState(page)).charged, 'a pressed miss spends the charge').toBe(false)
        })
      }
    })
  }

  test('late delivery: a swipe stamped inside the window but handled inside the grace still dodges (synthetic timestamps)', async ({ page, clock, touch }, testInfo) => {
    testInfo.annotations.push({
      type: 'method',
      description:
        'Real input on a paused clock is always stamped at its handling time, so late delivery is emulated: a keydown whose timeStamp is set to the earlier instant is dispatched on window.',
    })
    // Exchange 0: stamped tell+420, handled at tell+455 (inside the 40 ms grace) -> dodge at tell+420.
    const chew = await fightToChew(page, clock, touch)
    const lateSwipe = async (stampAt: number, deliverAt: number): Promise<void> => {
      await clock.to(deliverAt)
      await page.evaluate((stampSim) => {
        const w = window as unknown as { __catbeef: { now(): number } }
        const ts = performance.now() - (w.__catbeef.now() - stampSim)
        const e = new KeyboardEvent('keydown', { code: 'ArrowLeft', key: 'ArrowLeft', bubbles: true, cancelable: true })
        Object.defineProperty(e, 'timeStamp', { value: ts })
        window.dispatchEvent(e)
        const up = new KeyboardEvent('keyup', { code: 'ArrowLeft', key: 'ArrowLeft', bubbles: true })
        Object.defineProperty(up, 'timeStamp', { value: ts })
        window.dispatchEvent(up)
      }, stampAt)
    }
    await lateSwipe(chew.tellStart + rules.dodge, chew.tellStart + rules.dodge + R.graceMs - 5)
    await clock.to(chew.tellStart + 1300)
    let ev = await gameEvents(page, { since: chew.tellStart })
    expect(only(ev, 'dodge').map((e) => [e.t, e.dodgeMs]), trace(ev, chew.tellStart)).toEqual([[chew.tellStart + rules.dodge, rules.dodge]])

    // Exchange 1: stamped tell+421, handled at tell+441 -> struck as late at tell+421.
    const end0 = only(ev, 'exchangeEnd')[0]!
    const c1 = await nextChewAfter(page, clock, end0.t)
    await lateSwipe(c1.tellStart + rules.dodge + 1, c1.tellStart + rules.dodge + 21)
    await clock.to(c1.tellStart + rules.dodge + R.graceMs + 40)
    ev = await gameEvents(page, { since: c1.tellStart })
    expect(only(ev, 'struck').map((e) => [e.t, e.late]), trace(ev, c1.tellStart)).toEqual([[c1.tellStart + rules.dodge + 1, true]])

    // Exchange 2: stamped tell+420 but handled after the grace closed -> the hit already landed at tell+460.
    const end1 = only(await gameEvents(page, { since: c1.tellStart }), 'exchangeEnd')[0]!
    const c2 = await nextChewAfter(page, clock, end1.t)
    await lateSwipe(c2.tellStart + rules.dodge, c2.tellStart + rules.dodge + R.graceMs + 20)
    await clock.to(c2.tellStart + rules.dodge + R.graceMs + 60)
    ev = await gameEvents(page, { since: c2.tellStart })
    expect(only(ev, 'struck').map((e) => [e.t, e.late]), trace(ev, c2.tellStart)).toEqual([[c2.tellStart + rules.dodge + R.graceMs, false]])
    expect(only(ev, 'dodge')).toEqual([])
  })
})

function nextChewAfter(page: Page, clock: FakeClock, since: number): Promise<Chew> {
  return nextChew(page, clock, since, since + Math.min(R.recoverHitMs, R.recoverCounterMs) - 1)
}

// ------------------------------------------------------------------------------------------------ 30 / 60 / 120 Hz

interface Run {
  hz: number
  seq: Array<Record<string, unknown>>
  outcome: string
  frames: number
  intervalP50: number
  intervalMin: number
  intervalMax: number
}

function normalise(list: readonly LoggedEvent[], t0: number): Array<Record<string, unknown>> {
  return list.map((e) => {
    const rest: Record<string, unknown> = { ...e, t: e.t - t0 }
    delete rest.mode
    return rest
  })
}

test.describe('frame-rate independence (rAF at 30/60/120 Hz on the fake timeline)', () => {
  for (const d of [rules.dodge, rules.dodge + 1]) {
    test(`swipe at tell + ${d} ms gives the same event log at 30, 60 and 120 Hz`, async ({ browser }, testInfo) => {
      test.setTimeout(150_000)
      const runs: Run[] = []
      for (const hz of [30, 60, 120]) {
        const context = await newPhoneContext(browser, testInfo)
        try {
          const page = await context.newPage()
          const diag = await prepare(page)
          const clock = new FakeClock(page)
          const touch = await Touch.attach(page)
          await boot(page, clock, '/?seed=4242', { hz })
          const chunk = 1000 / hz
          const rs = await startFight(page, touch)
          // Frame-sized clock chunks all the way from the tap through the resolution.
          await clock.to(rs.t + rs.introMs + 40, chunk)
          const chewEv = only(await gameEvents(page), 'chewStart')[0]!
          const tell = chewEv.t + chewEv.durationMs
          await clock.to(tell + d, chunk)
          await page.keyboard.press('ArrowLeft')
          await clock.to(tell + rules.counter + 800, chunk)
          const ev = await gameEvents(page, { since: rs.t })
          const frames = await page.evaluate(() => (window as unknown as { __e2e: { frames: number[] } }).__e2e.frames)
          const iv = frames.slice(1).map((t, i) => t - frames[i]!)
          const steady = iv.slice(5)
          runs.push({
            hz,
            seq: normalise(ev, rs.t),
            outcome: only(ev, 'dodge').length ? 'dodge' : only(ev, 'struck').length ? `struck(late=${only(ev, 'struck')[0]!.late})` : 'none',
            frames: frames.length,
            intervalP50: percentile(steady, 50),
            intervalMin: Math.min(...steady),
            intervalMax: Math.max(...steady),
          })
          expect(diag.pageErrors).toEqual([])
          // The page really ran at this cadence: frame intervals are 1000/hz rounded to whole ms. Without
          // the count check an override that never ran would pass (Math.min() of [] is Infinity).
          expect(steady.length, 'frames fired by the rAF cadence override').toBeGreaterThan(hz * 3)
          expect(Math.min(...steady)).toBeGreaterThanOrEqual(Math.floor(chunk))
          expect(Math.max(...steady)).toBeLessThanOrEqual(Math.ceil(chunk))
        } finally {
          await context.close()
        }
      }
      await testInfo.attach('runs.json', { body: JSON.stringify(runs, null, 2), contentType: 'application/json' })
      testInfo.annotations.push({
        type: 'hz',
        description: runs.map((r) => `${r.hz} Hz: ${r.outcome}, ${r.frames} frames, interval p50 ${r.intervalP50} ms [${r.intervalMin}-${r.intervalMax}]`).join('; '),
      })
      const want = d <= rules.dodge ? 'dodge' : 'struck(late=true)'
      for (const r of runs) expect(r.outcome, `${r.hz} Hz`).toBe(want)
      expect(runs[1]!.seq, '60 Hz event log equals 30 Hz').toEqual(runs[0]!.seq)
      expect(runs[2]!.seq, '120 Hz event log equals 30 Hz').toEqual(runs[0]!.seq)
    })
  }
})
