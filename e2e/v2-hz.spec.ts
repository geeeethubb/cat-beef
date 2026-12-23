// V2 (beginner controls) frame-rate independence through real CDP touch on the pads: the page's requestAnimationFrame
// runs on a 30, 60 or 120 Hz grid of the fake timeline (helpers.ts installRafCadence) and one fixed touch script plays
// the first-minute lesson and a real round of V3's round-one opening (swat, double, swat, double, guard): a quick slap
// and Cash's retaliation, ducked, a DUCK in the reply that changes nothing and the double slap; the double's first swipe
// lands (its hint), its second is ducked and the reply left unanswered; an early duck and the swat that lands; the
// double ducked twice, unanswered; the guard's shield and a clack, then the re-chew's warning ducked and the big slap
// that ends it. Each press is stamped at a fixed time after the event it answers, so the event logs relative to
// roundStart must be identical at every rate. Runs in the hz-390 project (the sim does not depend on the viewport).
import type { Browser, Page, TestInfo } from '@playwright/test'
import { beginner as B } from '../src/tuning.ts'
import { test, expect, boot, startFight, gameEvents, only, trace, prepare, newPhoneContext, FakeClock, Touch, waitEvent, type Ev, type LoggedEvent } from './helpers.ts'

const SEED = 7
const HZ = [30, 60, 120] as const

type Rel = Array<Record<string, unknown>>
/** A round's events relative to its roundStart (t and the off-balance end untilT, the only other sim time), without the app mode. */
function rel(list: readonly LoggedEvent[], t0: number): Rel {
  return list.map((e) => {
    const r: Record<string, unknown> = { ...e, t: e.t - t0 }
    if (typeof r.untilT === 'number') r.untilT -= t0
    delete r.mode
    return r
  })
}

async function padAt(page: Page, kind: 'bap' | 'duck'): Promise<{ x: number; y: number }> {
  const r = await page.evaluate((sel) => {
    const b = document.querySelector(sel)!.getBoundingClientRect()
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 }
  }, `.cbh-pad--${kind}`)
  return { x: Math.round(r.x), y: Math.round(r.y) }
}

/** The fixed script: every press `ms` after the event it answers, on the pad by touch. */
async function script(page: Page, clock: FakeClock, touch: Touch, hz: number): Promise<{ rs: Ev<'roundStart'>; ev: LoggedEvent[] }> {
  const chunk = 1000 / hz
  let since = 0
  const next = async <K extends LoggedEvent['type']>(type: K, where?: (e: Ev<K>) => boolean): Promise<Ev<K>> => {
    const e = await waitEvent(page, clock, type, { since, step: 8, maxMs: 9000, where })
    since = e.t
    return e
  }
  const press = async (kind: 'bap' | 'duck', t: number): Promise<void> => {
    await clock.to(Math.round(t), chunk)
    const p = await padAt(page, kind)
    await touch.tap(p.x, p.y)
  }
  const rs = await startFight(page, touch)
  since = rs.t
  expect(rs.lesson, 'a fresh device starts with the lesson').toBe(true)
  // the lesson: the title tap was the playful bap; then duck, then the reply's bap
  const duckStep = await next('lessonStep', (e) => e.step === 'duck')
  await press('duck', duckStep.t + 450)
  const replyStep = await next('lessonStep', (e) => e.step === 'reply')
  await press('bap', replyStep.t + 350)
  await next('lessonStep', (e) => e.step === 'done')
  // ex 0, a swat: quick slap; Cash retaliates at once (no chew left to wait out), ducked; a DUCK in the reply changes
  // nothing (no lockout, no second dodge); the BAP after it is the double slap
  let chew = await next('chewStart')
  expect(chew.attack).toBe('swat')
  await press('bap', chew.t + 300)
  const slap = await next('quickSlap')
  const retaliation = await next('shield', (e) => e.cause === 'slap')
  let tell = await next('tellStart')
  expect(tell.t, "the retaliation: the warning comes when the slap's shield drops").toBe(slap.t + retaliation.ms)
  await press('duck', tell.t + 300)
  let dodge = await next('dodge')
  await press('duck', dodge.t + 150)
  await press('bap', dodge.t + 300)
  await next('doubleSlap')
  // ex 1, the double: no press on the first swipe, it lands (the hint); the second is ducked, its reply unanswered
  chew = await next('chewStart')
  expect(chew.attack).toBe('double')
  await next('struck')
  tell = await next('tellStart', (e) => e.nth === 2)
  await press('duck', tell.t + 300)
  await next('dodge', (e) => e.nth === 2)
  await next('replyMiss')
  // ex 2, a swat: the duck comes 150 ms too early, the swat lands
  chew = await next('chewStart')
  expect(chew.attack).toBe('swat')
  await press('duck', chew.t + chew.durationMs - 150)
  await next('struck')
  // ex 3, the double: both swipes ducked, the wide reply left unanswered (two ducks in a row: the big slap is ready)
  chew = await next('chewStart')
  expect(chew.attack).toBe('double')
  tell = await next('tellStart')
  await press('duck', tell.t + 300)
  await next('dodge')
  tell = await next('tellStart', (e) => e.nth === 2)
  await press('duck', tell.t + 300)
  await next('dodge', (e) => e.nth === 2)
  await next('replyMiss')
  // ex 4, the guard: a bap into the shield (clack), then the re-chew's warning: duck, and the big slap ends it
  chew = await next('chewStart')
  expect(chew.attack).toBe('guard')
  const shield = await next('shield', (e) => e.cause === 'guard')
  await press('bap', shield.t + 300)
  tell = await next('tellStart')
  await press('duck', tell.t + 300)
  dodge = await next('dodge')
  await press('bap', dodge.t + 200)
  const end = await next('roundEnd')
  await clock.to(end.t + 200, chunk)
  return { rs, ev: await gameEvents(page, { since: rs.t }) }
}

async function session(browser: Browser, info: TestInfo, hz: number): Promise<{ log: Rel; ev: LoggedEvent[]; t0: number; errors: string[] }> {
  const context = await newPhoneContext(browser, info)
  try {
    const page = await context.newPage()
    const diag = await prepare(page)
    const clock = new FakeClock(page)
    const touch = await Touch.attach(page)
    await boot(page, clock, `/?controls=beginner&seed=${SEED}`, { hz })
    const { rs, ev } = await script(page, clock, touch, hz)
    return { log: rel(ev, rs.t), ev, t0: rs.t, errors: diag.pageErrors.slice() }
  } finally {
    await context.close()
  }
}

test.describe('V2 frame-rate independence (real touch on the pads, rAF at 30/60/120 Hz)', () => {
  test('the lesson and a full round from one fixed touch script give the same event log at 30, 60 and 120 Hz', async ({ browser }, testInfo) => {
    test.setTimeout(420_000)
    const logs: Record<number, Rel> = {}
    for (const hz of HZ) {
      const s = await session(browser, testInfo, hz)
      expect(s.errors, `${hz} Hz: no page errors`).toEqual([])
      logs[hz] = s.log
      const msg = `${hz} Hz: ${trace(s.ev, s.t0)}`
      expect(only(s.ev, 'lessonStep').map((e) => e.step), msg).toEqual(['bap', 'duck', 'reply', 'done'])
      expect(only(s.ev, 'playBap').map((e) => [e.t - s.t0, e.first]), `${msg} (the title tap is the playful bap)`).toEqual([[0, true]])
      expect(only(s.ev, 'quickSlap').length, `${msg} (the quick slap)`).toBe(1)
      expect(only(s.ev, 'clack').length, `${msg} (the clack)`).toBe(1)
      expect(only(s.ev, 'hint').map((e) => e.id), `${msg} (hints)`).toEqual(['duck-back', 'too-early', 'shield'])
      expect(only(s.ev, 'earlyDuck').length, `${msg} (the early duck)`).toBe(1)
      expect(only(s.ev, 'struck').length, `${msg} (two swats land)`).toBe(2)
      expect(only(s.ev, 'dodge').map((e) => [e.dodgeMs, e.reply]), `${msg} (ducks: one per press in a warning, none from the DUCK in the reply)`).toEqual([
        [450, true],
        [300, true],
        [300, true],
        [300, false],
        [300, true],
        [300, true],
      ])
      expect(only(s.ev, 'replyMiss').map((e) => e.by), `${msg} (two replies left to time out)`).toEqual(['time', 'time'])
      expect(only(s.ev, 'doubleSlap').length, `${msg} (lesson slap + ex 0's counter)`).toBe(2)
      expect(only(s.ev, 'bigSlap').length, `${msg} (the big slap that ends it)`).toBe(1)
      const end = only(s.ev, 'roundEnd')[0]
      expect([end?.outcome, end?.reason], msg).toEqual(['win', 'ko'])
      await testInfo.attach(`v2-events-${hz}hz.json`, { body: JSON.stringify(s.log, null, 1), contentType: 'application/json' })
    }
    expect(logs[30], 'the 30 Hz log equals the 60 Hz log').toEqual(logs[60])
    expect(logs[120], 'the 120 Hz log equals the 60 Hz log').toEqual(logs[60])
    testInfo.annotations.push({ type: 'v2 hz', description: `${logs[60]!.length} events, identical at ${HZ.join('/')} Hz; recover beats ${B.recoverCounterMs}/${B.recoverStruckMs} ms` })
  })
})
