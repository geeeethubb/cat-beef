// (b3) Late delivery on the pointer and key-press paths. A phone delivers input on the next frame (every
// 33 ms at 30 Hz) with the timestamp of the moment the finger moved. The driver must judge input by that
// timestamp (DESIGN §3: windows wait graceMs for late input, which is then evaluated at its true time).
// Real CDP input on a paused page clock is always stamped at its handling time (see e2e/inputs.ts), so
// these tests deliver synthetic events stamped earlier than they are handled. timing.spec.ts covers this
// only for an ArrowLeft key; without these tests a driver that stamps touch input at handling time passes
// every other test in the suite.
import type { Page } from '@playwright/test'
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
  waitEvent,
  type Chew,
  type FakeClock,
  type Touch,
  type Ev,
  type LoggedEvent,
  untilRematchOpen,
} from './helpers.ts'
import { synthKey, synthPointer } from './inputs.ts'

/** One 30 Hz frame (ms, rounded up): how late a phone at 30 Hz delivers an input after it happened. */
const FRAME_30 = Math.ceil(1000 / 30)
/**
 * Delivered this long after a window closes, a frame has certainly run in between (Playwright's fake rAF
 * fires every 16 ms), so the close has been processed. Closer to the close the outcome depends on whether a
 * frame ran in between; known-issues.spec.ts holds the regression test that it is judged late anyway.
 */
const AFTER_CLOSE = 20

function afterExchange(page: Page, clock: FakeClock, end: Ev<'exchangeEnd'>): Promise<Chew> {
  return nextChew(page, clock, end.t, end.t + Math.min(R.recoverHitMs, R.recoverCounterMs) - 1)
}

/** Growl 450 ms, dodge at tell + 150, counter taps at +80 and +210 (real touch). Returns the window open time. */
async function toFinisher(page: Page, clock: FakeClock, touch: Touch, chew: Chew): Promise<number> {
  const p = gamePoint(page)
  const f = gamePoint(page, 0.7)
  await clock.to(chew.t + 60)
  await touch.down(p.x, p.y)
  await clock.to(chew.t + 60 + rules.charge + 50)
  await touch.up()
  const dodgeT = chew.tellStart + 150
  await clock.to(dodgeT - 48)
  await touch.down(f.x, f.y)
  for (const [dt, dx] of [[-32, 12], [-16, 24], [0, 36], [16, 48]] as const) {
    await clock.to(dodgeT + dt)
    await touch.move(f.x - dx, f.y)
  }
  await clock.to(dodgeT + 32)
  await touch.up()
  for (const at of [80, 210]) {
    await clock.to(dodgeT + at)
    await touch.down(p.x, p.y)
    await clock.to(dodgeT + at + 30)
    await touch.up()
  }
  return dodgeT + 210
}

test.describe('late delivery (synthetic events stamped before they are handled)', () => {
  test.beforeEach(async ({ page, clock }, testInfo) => {
    testInfo.annotations.push({
      type: 'method',
      description:
        'Pointer: a real CDP touch holds the pointer down (real pointer capture, real gesture); the moving or lifting event is a synthetic PointerEvent with the same pointerId and an earlier timeStamp, dispatched on #frame. Keys: synthetic KeyboardEvents on window.',
    })
    await boot(page, clock)
  })

  test('touch swipe: stamped tell + 420 and delivered a 30 Hz frame later dodges at 420; stamped 421 is late; delivered after the close the hit has landed', async ({ page, clock, touch }) => {
    const f = gamePoint(page, 0.7)
    const lateMove = async (chew: Chew, stampAt: number, deliverAt: number): Promise<Ev<'exchangeEnd'>> => {
      await clock.to(chew.tellStart + 300)
      const down = await touch.down(f.x, f.y)
      expect(down.pointerId, 'a real touch pointer').not.toBeNull()
      await clock.to(deliverAt)
      await synthPointer(page, 'pointermove', { pointerId: down.pointerId!, x: f.x - 40, y: f.y, stampSim: stampAt })
      await clock.by(10)
      await touch.up()
      return waitEvent(page, clock, 'exchangeEnd', { since: chew.t, maxMs: 4000 })
    }
    expect(FRAME_30, 'a 30 Hz frame fits in the grace').toBeLessThanOrEqual(R.graceMs)
    // Exchange 0: stamped exactly at the window edge, handled one 30 Hz frame later (inside the grace).
    const c0 = await firstChew(page, clock, await startFight(page, touch))
    const end0 = await lateMove(c0, c0.tellStart + rules.dodge, c0.tellStart + rules.dodge + FRAME_30)
    let ev = await gameEvents(page, { since: c0.t })
    expect(only(ev, 'dodge').map((e) => [e.t, e.dodgeMs]), trace(ev, c0.tellStart)).toEqual([[c0.tellStart + rules.dodge, rules.dodge]])
    expect(only(ev, 'struck')).toEqual([])

    // Exchange 1: stamped 1 ms past the window, handled inside the grace: judged late at its true time.
    const c1 = await afterExchange(page, clock, end0)
    const end1 = await lateMove(c1, c1.tellStart + rules.dodge + 1, c1.tellStart + rules.dodge + 21)
    ev = await gameEvents(page, { since: c1.t })
    expect(only(ev, 'struck').map((e) => [e.t, e.late]), trace(ev, c1.tellStart)).toEqual([[c1.tellStart + rules.dodge + 1, true]])
    expect(only(ev, 'dodge')).toEqual([])

    // Exchange 2: stamped at the edge but handled after the grace closed: the hit already landed at the close.
    const c2 = await afterExchange(page, clock, end1)
    await lateMove(c2, c2.tellStart + rules.dodge, c2.tellStart + rules.dodge + R.graceMs + AFTER_CLOSE)
    ev = await gameEvents(page, { since: c2.t })
    expect(only(ev, 'struck').map((e) => [e.t, e.late]), trace(ev, c2.tellStart)).toEqual([[c2.tellStart + rules.dodge + R.graceMs, false]])
    expect(only(ev, 'dodge')).toEqual([])
  })

  test('touch finisher: a release stamped 300 ms after the press but delivered a 30 Hz frame later lands; stamped at 299 ms misses', async ({ page, clock, touch }) => {
    const p = gamePoint(page)
    /** A real finisher press whose release is synthetic, stamped `hold` ms after it and delivered a frame later. */
    const round = async (chew: Chew, hold: number): Promise<{ openT: number; pressT: number; ev: LoggedEvent[] }> => {
      const openT = await toFinisher(page, clock, touch, chew)
      const pressT = openT + 100
      await clock.to(pressT)
      const down = await touch.down(p.x, p.y)
      await clock.to(pressT + hold + FRAME_30)
      await synthPointer(page, 'pointerup', { pointerId: down.pointerId!, x: p.x, y: p.y, stampSim: pressT + hold })
      await clock.by(10)
      await touch.up() // the real finger lifts; its gesture already ended, so the game ignores it
      await waitEvent(page, clock, 'exchangeEnd', { since: chew.t, maxMs: 4000 })
      return { openT, pressT, ev: await gameEvents(page, { since: chew.t }) }
    }

    const r1 = await round(await firstChew(page, clock, await startFight(page, touch)), rules.min)
    expect(only(r1.ev, 'finisherOpen').map((e) => e.t)).toEqual([r1.openT])
    expect(only(r1.ev, 'finisherRelease').map((e) => [e.t, e.heldMs, e.success]), trace(r1.ev, r1.openT)).toEqual([[r1.pressT + rules.min, rules.min, true]])
    const ko = only(r1.ev, 'roundEnd')[0]!
    expect([ko.outcome, ko.reason]).toEqual(['win', 'ko'])

    await untilRematchOpen(page, clock, ko, R.resultLockMs)
    const g = gamePoint(page, 0.5, 0.33)
    await touch.tap(g.x, g.y)
    await expect.poll(async () => only(await gameEvents(page, { since: ko.t }), 'roundStart').length, { message: 'rematch', timeout: 10_000 }).toBe(1)
    const rs2 = only(await gameEvents(page, { since: ko.t }), 'roundStart')[0]!
    const r2 = await round(await firstChew(page, clock, rs2), rules.min - 1)
    expect(only(r2.ev, 'finisherRelease').map((e) => [e.t, e.heldMs, e.success]), trace(r2.ev, r2.openT)).toEqual([[r2.pressT + rules.min - 1, rules.min - 1, false]])
    expect(only(r2.ev, 'roundEnd'), 'a missed finisher is no KO').toEqual([])
  })

  for (const [rel, outcome] of [
    [B.zoneEndMs, 'hit'],
    [B.zoneEndMs + 1, 'whiff'],
  ] as const) {
    test(`touch bap: a release stamped ${rel} ms into the bar and delivered a 30 Hz frame later ${outcome === 'hit' ? 'lands' : 'whiffs'}`, async ({ page, clock, touch }) => {
      const p = gamePoint(page)
      const chew = await firstChew(page, clock, await startFight(page, touch))
      const t0 = chew.t + 60
      await clock.to(t0)
      const down = await touch.down(p.x, p.y)
      const stamp = t0 + rules.charge + rel
      await clock.to(stamp + FRAME_30)
      expect(only(await gameEvents(page, { since: chew.t }), 'bap'), 'nothing yet: the release has not arrived').toEqual([])
      await synthPointer(page, 'pointerup', { pointerId: down.pointerId!, x: p.x, y: p.y, stampSim: stamp })
      await clock.by(10)
      await touch.up() // the real finger lifts; its gesture already ended, so the game ignores it
      await clock.to(stamp + B.cheapShotMs + 40)
      const ev = await gameEvents(page, { since: chew.t })
      const msg = trace(ev, chew.t)
      expect(only(ev, 'bap').map((e) => [e.t, e.release, e.outcome]), msg).toEqual([[stamp, rel, outcome]])
      expect(only(ev, 'cheapShot').map((e) => e.t), msg).toEqual(outcome === 'hit' ? [] : [stamp + B.cheapShotMs])
    })
  }

  test('key press: a counter tap stamped at dodge + 600 but delivered late counts; stamped at dodge + 601 does not', async ({ page, clock, touch }) => {
    const tapLate = async (chew: Chew, offset: number, deliverAfter: number): Promise<Ev<'exchangeEnd'>> => {
      const dodgeT = chew.tellStart + 150
      await clock.to(dodgeT)
      await page.keyboard.press('ArrowLeft')
      await clock.to(dodgeT + offset + deliverAfter)
      await synthKey(page, 'keydown', 'Space', dodgeT + offset)
      await synthKey(page, 'keyup', 'Space', dodgeT + offset + Math.min(deliverAfter, 20))
      return waitEvent(page, clock, 'exchangeEnd', { since: chew.t, maxMs: 4000 })
    }
    const c0 = await firstChew(page, clock, await startFight(page, touch))
    const d0 = c0.tellStart + 150
    const end0 = await tapLate(c0, rules.counter, FRAME_30)
    let ev = await gameEvents(page, { since: c0.t })
    expect(only(ev, 'counterTap').map((e) => [e.t - d0, e.n]), trace(ev, d0)).toEqual([[rules.counter, 1]])
    expect([end0.input.taps, end0.result.dealt]).toEqual([[rules.counter], 1])

    const c1 = await afterExchange(page, clock, end0)
    const end1 = await tapLate(c1, rules.counter + 1, 20)
    ev = await gameEvents(page, { since: c1.t })
    expect(only(ev, 'counterTap'), trace(ev, c1.tellStart + 150)).toEqual([])
    expect([end1.input.taps, end1.result.dealt]).toEqual([[rules.counter + 1], 0])
  })
})
