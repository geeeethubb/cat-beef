// (b2) The other edge of every window, through real CDP touch on a paused page clock (timing.spec.ts covers
// the upper edges): the tell's opening instant, the counter's opening instant, the finisher window's close,
// a growl that reaches the charge exactly at the chew's end, and holds that begin before the chew.
// Each boundary is checked on both sides, 1 ms apart. Boundaries come from combat.mjs via src/tuning.ts.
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
  roundState,
  waitEvent,
  type Chew,
  type FakeClock,
  type Touch,
  type Ev,
  untilRematchOpen,
} from './helpers.ts'
import { playExchange } from './inputs.ts'

/** A 4-step flick (12/24/36/48 px) whose 32 px crossing lands exactly on `crossAt`; lifts at `upAt`. */
async function flick(clock: FakeClock, touch: Touch, x: number, y: number, crossAt: number, upAt: number): Promise<void> {
  await clock.to(crossAt - 48)
  await touch.down(x, y)
  await clock.to(crossAt - 32)
  await touch.move(x - 12, y)
  await clock.to(crossAt - 16)
  await touch.move(x - 24, y)
  await clock.to(crossAt)
  await touch.move(x - 36, y)
  await clock.to(upAt)
  await touch.up()
}

function afterExchange(page: Page, clock: FakeClock, end: Ev<'exchangeEnd'>): Promise<Chew> {
  return nextChew(page, clock, end.t, end.t + Math.min(R.recoverHitMs, R.recoverCounterMs) - 1)
}

async function rematchByTap(page: Page, clock: FakeClock, touch: Touch, end: Ev<'roundEnd'>): Promise<Ev<'roundStart'>> {
  await untilRematchOpen(page, clock, end, R.resultLockMs)
  const p = gamePoint(page, 0.5, 0.33)
  await touch.tap(p.x, p.y)
  await expect.poll(async () => only(await gameEvents(page, { since: end.t }), 'roundStart').length, { message: 'the tap rematches', timeout: 10_000 }).toBe(1)
  return only(await gameEvents(page, { since: end.t }), 'roundStart')[0]!
}

test.describe('window edges (real touch, paused page clock)', () => {
  test.beforeEach(async ({ page, clock }) => {
    await boot(page, clock)
  })

  test("tell opening: a swipe at tell + 0 ms dodges; at tell - 1 ms it is a flinch Cash reads: his cheap shot, no tell", async ({ page, clock, touch }) => {
    const chew0 = await firstChew(page, clock, await startFight(page, touch))
    const f = gamePoint(page, 0.7)
    await flick(clock, touch, f.x, f.y, chew0.tellStart, chew0.tellStart + 32)
    const end = await waitEvent(page, clock, 'exchangeEnd', { since: chew0.t, maxMs: 4000 })
    let ev = await gameEvents(page, { since: chew0.t })
    expect(only(ev, 'dodge').map((e) => [e.t, e.dodgeMs]), `tell+0: ${trace(ev, chew0.tellStart)}`).toEqual([[chew0.tellStart, 0]])
    expect(only(ev, 'preSwipe'), 'tell+0 is inside the window, not a pre-swipe').toEqual([])
    expect(only(ev, 'struck')).toEqual([])

    const chew1 = await afterExchange(page, clock, end)
    await flick(clock, touch, f.x, f.y, chew1.tellStart - 1, chew1.tellStart + 32)
    const shot = await waitEvent(page, clock, 'cheapShot', { since: chew1.t, maxMs: 4000 })
    ev = await gameEvents(page, { since: chew1.t })
    const msg = `tell-1: ${trace(ev, chew1.tellStart)}`
    expect(only(ev, 'preSwipe').map((e) => e.t), msg).toEqual([chew1.tellStart - 1])
    // Cash reads the flinch: the chew ends there and his cheap shot lands cheapShotMs later (Mango -1, no dodge)
    expect(only(ev, 'flinch').map((e) => [e.t, e.ex]), msg).toEqual([[chew1.tellStart - 1, chew1.ex]])
    expect([shot.t, shot.cause, shot.nerve], msg).toEqual([chew1.tellStart - 1 + B.cheapShotMs, 'flinch', { mango: 3, cash: 4 }])
    expect(only(ev, 'tellStart').filter((e) => e.t <= shot.t), msg).toEqual([])
    expect(only(ev, 'dodge'), msg).toEqual([])
    expect(only(ev, 'struck'), msg).toEqual([])
  })

  test('counter opening: a new press at dodge + 0 ms is the first counter tap', async ({ page, clock, touch }) => {
    const chew = await firstChew(page, clock, await startFight(page, touch))
    const f = gamePoint(page, 0.7)
    const p = gamePoint(page)
    const dodgeT = chew.tellStart + 150
    // The flick finger lifts at the dodge instant and a new finger lands in the same millisecond.
    await flick(clock, touch, f.x, f.y, dodgeT, dodgeT)
    await touch.down(p.x, p.y)
    await clock.to(dodgeT + 30)
    await touch.up()
    const end = await waitEvent(page, clock, 'exchangeEnd', { since: chew.t, maxMs: 4000 })
    const ev = await gameEvents(page, { since: chew.t })
    const msg = trace(ev, dodgeT)
    expect(only(ev, 'dodge').map((e) => e.t), msg).toEqual([dodgeT])
    expect(only(ev, 'counterTap').map((e) => [e.t, e.n]), msg).toEqual([[dodgeT, 1]])
    expect([end.t, end.input.taps, end.result.dealt], msg).toEqual([dodgeT + rules.counter + R.graceMs, [0], 1])
  })

  test('finisher window close: released at open + 1200 ms lands; released at open + 1201 ms misses', async ({ page, clock, touch }) => {
    const hold = rules.min
    // Round 1: press at open + 900, release exactly at the close of the 1200 ms window.
    const rs1 = await startFight(page, touch)
    const chew1 = await firstChew(page, clock, rs1)
    const pressAt1 = rules.open - hold
    const r1 = await playExchange(page, clock, touch, chew1, { growl: { ms: rules.charge + 50 }, swipeAt: 150, taps: [80, 210], finisher: { at: pressAt1, hold } })
    let ev = await gameEvents(page, { since: chew1.t })
    expect(only(ev, 'finisherRelease').map((e) => [e.t - r1.openT, e.heldMs, e.success]), trace(ev, r1.openT)).toEqual([[rules.open, hold, true]])
    expect(r1.end.result.dealt).toBe(4)
    const ko = only(ev, 'roundEnd')[0]
    expect([ko?.outcome, ko?.reason]).toEqual(['win', 'ko'])

    // Round 2 (rematch): the same hold, released 1 ms after the close (inside the grace, judged at its true time).
    const rs2 = await rematchByTap(page, clock, touch, ko!)
    const chew2 = await firstChew(page, clock, rs2)
    const r2 = await playExchange(page, clock, touch, chew2, { growl: { ms: rules.charge + 50 }, swipeAt: 150, taps: [80, 210], finisher: { at: pressAt1 + 1, hold } })
    ev = await gameEvents(page, { since: chew2.t })
    const msg = trace(ev, r2.openT)
    expect(only(ev, 'finisherRelease').map((e) => [e.t - r2.openT, e.heldMs, e.success]), msg).toEqual([[rules.open + 1, hold, false]])
    expect([r2.end.result.dealt, r2.end.result.charged], `${msg}: two counter hits only, the pressed miss spends the charge`).toEqual([2, false])
    expect(only(ev, 'roundEnd'), 'no KO on the miss').toEqual([])
  })

  test('growl at the chew end: 399 ms of overlap does not bank, 400 ms banks exactly as the tell starts', async ({ page, clock, touch }) => {
    const p = gamePoint(page)
    const chew0 = await firstChew(page, clock, await startFight(page, touch))
    // Exchange 0 (uncharged): down 399 ms before the chew ends and held into the tell.
    await clock.to(chew0.tellStart - (rules.charge - 1))
    await touch.down(p.x, p.y)
    await clock.to(chew0.tellStart + 50)
    await touch.up()
    let end = await waitEvent(page, clock, 'exchangeEnd', { since: chew0.t, maxMs: 4000 })
    let ev = await gameEvents(page, { since: chew0.t })
    expect(only(ev, 'growlStop').map((e) => [e.t, e.reason]), trace(ev, chew0.t)).toEqual([[chew0.tellStart, 'tell']])
    expect(only(ev, 'charged'), '399 ms of overlap with the chew').toEqual([])
    expect([end.input.growl, end.result.charged]).toEqual([rules.charge - 1, false])

    // Exchange 1: down 400 ms before the chew ends: the charge banks on the tell's own millisecond.
    const chew1 = await afterExchange(page, clock, end)
    await clock.to(chew1.tellStart - rules.charge)
    await touch.down(p.x, p.y)
    await clock.to(chew1.tellStart + 50)
    await touch.up()
    end = await waitEvent(page, clock, 'exchangeEnd', { since: chew1.t, maxMs: 4000 })
    ev = await gameEvents(page, { since: chew1.t })
    const msg = trace(ev, chew1.t)
    expect(only(ev, 'charged').map((e) => e.t), msg).toEqual([chew1.tellStart])
    expect(only(ev, 'growlStop').map((e) => [e.t, e.reason]), msg).toEqual([[chew1.tellStart, 'tell']])
    expect(end.result.charged, 'the banked charge survives the strike').toBe(true)
  })

  test('long hold: a press in the intro growls from the chew start; held on, the bar runs out (whiff, cheap shot) and the spent hold never growls again', async ({ page, clock, touch }) => {
    const p = gamePoint(page)
    const rs = await startFight(page, touch)
    await clock.to(rs.t + 300) // in the intro
    await touch.down(p.x, p.y)
    const chew0 = await firstChew(page, clock, rs)
    const out = chew0.t + rules.charge + B.barMs
    // the cheap shot, his recovery, then a fresh chew
    const chew1 = await nextChew(page, clock, chew0.t + 1, out + B.cheapShotMs + B.recoverCheapMs - 1)
    await clock.to(chew1.t + 100)
    await touch.up() // the spent hold's lift: nothing
    await clock.to(chew1.t + 150)
    await touch.down(p.x, p.y) // a fresh press growls
    await clock.to(chew1.t + 250)
    await touch.up()
    const ev = await gameEvents(page, { since: rs.t })
    const msg = trace(ev, rs.t)
    expect(chew1.t, msg).toBe(out + B.cheapShotMs + B.recoverCheapMs)
    expect(chew1.ex, msg).toBe(chew0.ex + 1)
    expect(only(ev, 'growlStart').map((e) => e.t), msg).toEqual([chew0.t, chew1.t + 150])
    expect(only(ev, 'charged').map((e) => e.t), msg).toEqual([chew0.t + rules.charge])
    expect(only(ev, 'bap').map((e) => [e.t, e.outcome]), 'held to the bar’s end: the bap goes by itself and whiffs').toEqual([[out, 'whiff']])
    expect(only(ev, 'growlStop').map((e) => [e.t, e.reason]), msg).toEqual([
      [out, 'bap'],
      [chew1.t + 250, 'release'],
    ])
    expect(only(ev, 'cheapShot').map((e) => [e.t, e.cause]), msg).toEqual([[out + B.cheapShotMs, 'whiff']])
    expect(only(ev, 'struck'), 'no tell strike: the cheap shot ended that exchange').toEqual([])
    expect((await roundState(page)).holding).toBe(false)
  })
})
