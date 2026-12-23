// CatBeef-V3/tests/CHECK.md in the browser, at this phone size (phone-360/390/430), through the real pads by CDP touch
// and the real keys, on the paused page clock (helpers.ts FakeClock; the frame-rate rows set requestAnimationFrame to
// a 30, 60 or 120 Hz grid of the fake timeline). Every row of the matrix that the node sim also checks
// (tests/check.test.ts) is checked here once more through the HUD, the pad trackers and the frame loop:
//   an early DUCK, then a fresh DUCK at the warning start, +1 and +849 ms (separate runs, 30/60/120 Hz): a dodge;
//   +850 ms: the swat has landed;
//   a clack or a whiff, then a valid DUCK: no lockout; DUCK, DUCK, BAP in the reply: one dodge, one counter, and a
//   reply left alone closes at its original time; a double's two warnings take independent presses, extra taps
//   between them block nothing; an early DUCK without a retry: no invulnerability;
//   a held pad, a second finger on it, a held key: one press each, nothing repeats, a fresh down after the release works;
//   drag away, cancel, resize, pause, left-handed: no stuck pointer, no ghost press;
//   the pads are buttons named for their keys (Duck (A key), Bap (Space)), and those keys press the same verbs;
//   mashing only DUCK never hurts Cash;
//   reduced and full motion at 30/60/120 Hz: the same event log from the same touch script;
//   short rapid taps and two thumbs: one press per finger down, each one ruled.
// And the press log's latencies (window.__catbeef.pressLog, dev builds only) on the real clock: press to ruling, to the
// animation request and to the first rendered pose, for single taps and for spamming. Headless Edge on a desktop GPU,
// NOT a phone and NOT touch-to-photon (CHECK.md: that needs a camera on a real device).
// Seed 7, round one: swat, double, swat, double, guard (src/tuning.ts beginner.opening).
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Browser, Page, TestInfo } from '@playwright/test'
import { beginner as RULES } from '../combat.mjs'
import { beginner as B } from '../src/tuning.ts'
import {
  test,
  expect,
  boot,
  startFight,
  gameEvents,
  only,
  trace,
  prepare,
  newPhoneContext,
  isPaused,
  viewport,
  percentile,
  waitEvent,
  FakeClock,
  Touch,
  REPO_ROOT,
  PERF_LABEL,
  type Ev,
  type LoggedEvent,
} from './helpers.ts'

const SEED = 7
const V2 = `/?controls=beginner&seed=${SEED}`
const DONE = { 'catbeef.lessonDone': '1' }
const HZ = [30, 60, 120] as const
type Kind = 'bap' | 'duck'

interface PressRec {
  n: number
  verb: Kind
  t: number
  phase: string
  stamp: number
  handled: number
  ruling: string | null
  ruledAt: number
  animAt: number
  poseAt: number
  poseRaf: number
}
type CheckWindow = { __catbeef: { presses(): Array<{ kind: Kind; t: number; g: number }>; pressLog(): PressRec[]; now(): number } }

/** Storage this context starts with, written once before the first document (reloads keep what the game wrote). */
async function seedStorage(page: Page, kv: Record<string, string>): Promise<void> {
  await page.addInitScript((kv: Record<string, string>) => {
    if (sessionStorage.getItem('e2e.seeded')) return
    sessionStorage.setItem('e2e.seeded', '1')
    for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v)
  }, kv)
}
const presses = (page: Page): Promise<Array<{ kind: Kind; t: number }>> => page.evaluate(() => (window as unknown as CheckWindow).__catbeef.presses())
const pressLog = (page: Page): Promise<PressRec[]> => page.evaluate(() => (window as unknown as CheckWindow).__catbeef.pressLog())

async function padAt(page: Page, kind: Kind): Promise<{ x: number; y: number }> {
  const r = await page.evaluate((sel) => {
    const b = document.querySelector(sel)!.getBoundingClientRect()
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 }
  }, `.cbh-pad--${kind}`)
  return { x: Math.round(r.x), y: Math.round(r.y) }
}

/** One page on the paused clock: `next` waits for events in order, `at` moves to a sim time, `tap`/`down` touch a pad. */
class Script {
  since = 0
  readonly page: Page
  readonly clock: FakeClock
  readonly touch: Touch
  readonly chunk: number | undefined
  constructor(page: Page, clock: FakeClock, touch: Touch, chunk?: number) {
    this.page = page
    this.clock = clock
    this.touch = touch
    this.chunk = chunk
  }
  async next<K extends LoggedEvent['type']>(type: K, where?: (e: Ev<K>) => boolean): Promise<Ev<K>> {
    const e = await waitEvent(this.page, this.clock, type, { since: this.since, step: 8, maxMs: 9000, where })
    this.since = e.t
    return e
  }
  async at(t: number): Promise<void> {
    const target = Math.round(t)
    const now = await this.clock.now()
    if (now > target) throw new Error(`script error: the clock is at ${now}, past ${target}`)
    if (now < target) await this.clock.to(target, this.chunk)
  }
  async tap(kind: Kind, t: number, id = 0): Promise<void> {
    await this.at(t)
    const p = await padAt(this.page, kind)
    await this.touch.tap(p.x, p.y, id)
  }
  async down(kind: Kind, t: number, id = 0): Promise<void> {
    await this.at(t)
    const p = await padAt(this.page, kind)
    await this.touch.down(p.x, p.y, id)
  }
  events(since = this.since): Promise<LoggedEvent[]> {
    return gameEvents(this.page, { since })
  }
}

/** Boot (a fresh run on this page), tap the title, and move to just before the first chew. */
async function fresh(s: Script, hz?: number): Promise<Ev<'roundStart'>> {
  await boot(s.page, s.clock, V2, hz ? { hz } : {})
  const rs = await startFight(s.page, s.touch)
  expect(rs.lesson, 'a device that did the lesson opens with the real round').toBe(false)
  s.since = rs.t
  await s.at(rs.t + rs.introMs - 1)
  return rs
}

/** A context of its own (its own page clock, so its own rAF cadence). */
async function session(browser: Browser, info: TestInfo, hz: number, store: Record<string, string>): Promise<{ s: Script; errors: () => string[]; close: () => Promise<void> }> {
  const context = await newPhoneContext(browser, info)
  const page = await context.newPage()
  const diag = await prepare(page)
  await seedStorage(page, store)
  const s = new Script(page, new FakeClock(page), await Touch.attach(page), 1000 / hz)
  return { s, errors: () => diag.pageErrors.slice(), close: () => context.close() }
}

/** A round's events relative to its roundStart, without the app mode. */
function rel(list: readonly LoggedEvent[], t0: number): Array<Record<string, unknown>> {
  return list.map((e) => {
    const r: Record<string, unknown> = { ...e, t: e.t - t0 }
    if (typeof r.untilT === 'number') r.untilT -= t0
    delete r.mode
    return r
  })
}

test.describe('CHECK.md through the pads (paused page clock)', () => {
  test('an early DUCK, then a fresh DUCK at the warning start, +1 and +849 ms dodges; at +850 the swat has landed (separate runs, rAF at 30/60/120 Hz)', async ({ browser }, info) => {
    test.setTimeout(420_000)
    const offsets = [0, 1, RULES.warning - 1, RULES.warning]
    const seen: string[] = []
    for (const hz of HZ) {
      const { s, errors, close } = await session(browser, info, hz, DONE)
      try {
        for (const off of offsets) {
          await fresh(s, hz)
          const chew = await s.next('chewStart')
          expect(chew.attack, 'round one opens with a swat').toBe('swat')
          const tellAt = chew.t + chew.durationMs
          await s.tap('duck', tellAt - 150)
          const early = only(await s.events(chew.t), 'earlyDuck')
          expect(early.map((e) => e.t - tellAt), `${hz} Hz +${off}: the first DUCK is early`).toEqual([-150])
          await s.tap('duck', tellAt + off)
          await s.at(tellAt + RULES.warning + 40)
          const ev = await s.events(chew.t)
          const msg = `${hz} Hz, retry at +${off}: ${trace(ev, tellAt)}`
          expect(only(ev, 'tellStart').map((e) => [e.t - tellAt, e.windowMs]), `${msg} (the warning: on time, 850 ms)`).toEqual([[0, RULES.warning]])
          if (off < RULES.warning) {
            expect(only(ev, 'dodge').map((e) => e.dodgeMs), `${msg} (the fresh DUCK dodges)`).toEqual([off])
            expect(only(ev, 'struck'), `${msg} (nothing lands)`).toEqual([])
          } else {
            expect(only(ev, 'dodge'), `${msg} (too late to dodge)`).toEqual([])
            expect(only(ev, 'struck').map((e) => e.t - tellAt), `${msg} (the swat landed at the warning's end)`).toEqual([RULES.warning])
          }
          seen.push(`${hz}Hz+${off}:${off < RULES.warning ? 'dodge' : 'struck'}`)
        }
        expect(errors(), `${hz} Hz: no page errors`).toEqual([])
      } finally {
        await close()
      }
    }
    info.annotations.push({ type: 'early then fresh duck', description: seen.join(' ') })
  })

  test('no lockout: a clack, then DUCK at +1 dodges; DUCK, DUCK, BAP in the reply is one dodge and one counter; a reply left alone closes on time; a whiff, extra taps in the gap, the double\'s second swipe ducked at +1; an early DUCK without a retry is hit', async ({ page, clock, touch }) => {
    test.setTimeout(180_000)
    await seedStorage(page, DONE)
    const s = new Script(page, clock, touch)
    await fresh(s)
    // ex 0, a swat: the quick slap, a BAP into the retaliation's shield (clack), DUCK at the warning's +1 ms
    let chew = await s.next('chewStart')
    expect(chew.attack).toBe('swat')
    await s.tap('bap', chew.t + 300)
    await s.next('quickSlap')
    const shield = await s.next('shield', (e) => e.cause === 'slap')
    expect(shield.ms, 'the retaliation comes within 250 to 450 ms').toBeGreaterThanOrEqual(B.retaliateMs[0])
    await s.tap('bap', shield.t + 100)
    await s.next('clack')
    // the warning starts when the slap's shield drops (waiting for its event would step past +1 ms)
    const tellAt = shield.t + shield.ms
    await s.tap('duck', tellAt + 1)
    let tell = await s.next('tellStart')
    expect(tell.t, 'the retaliation: the warning when the shield drops').toBe(tellAt)
    let dodge = await s.next('dodge')
    expect(dodge.dodgeMs, 'a clack never locks the DUCK out').toBe(1)
    // its reply: DUCK, DUCK and no BAP: nothing happens, and the reply closes at its own time
    await s.tap('duck', dodge.t + 100)
    await s.tap('duck', dodge.t + 400)
    const miss = await s.next('replyMiss')
    expect([miss.by, miss.t - dodge.t], 'the reply times out at its original 950 ms').toEqual(['time', RULES.reply])
    let ev = await s.events(chew.t)
    expect(only(ev, 'dodge').length, `two DUCKs in the reply add no dodge: ${trace(ev, chew.t)}`).toBe(1)
    // ex 1, the double: BAP (a whiff), DUCK 1 ms later dodges; taps in the gap; the second swipe's DUCK at +1 dodges
    chew = await s.next('chewStart')
    expect(chew.attack).toBe('double')
    tell = await s.next('tellStart')
    await s.tap('bap', tell.t + 100)
    await s.next('whiff')
    await s.tap('duck', tell.t + 101)
    dodge = await s.next('dodge')
    expect([dodge.dodgeMs, dodge.reply], 'a whiff never locks the DUCK out; the first swipe opens no reply').toEqual([101, false])
    await s.tap('bap', dodge.t + 100)
    await s.tap('duck', dodge.t + 200)
    const tell2At = dodge.t + B.doubleGapMs
    await s.tap('duck', tell2At + 1)
    tell = await s.next('tellStart', (e) => e.nth === 2)
    expect(tell.t, 'the second warning comes on time after the extra taps').toBe(tell2At)
    dodge = await s.next('dodge', (e) => e.nth === 2)
    expect([dodge.dodgeMs, dodge.reply], 'extra taps between the swipes block nothing').toEqual([1, true])
    // the wide reply: DUCK, DUCK, BAP: one counter (three ducks in a row: the big slap)
    await s.tap('duck', dodge.t + 100)
    await s.tap('duck', dodge.t + 150)
    await s.tap('bap', dodge.t + 200)
    const big = await s.next('bigSlap')
    expect(big.t - dodge.t, 'the BAP after two DUCKs in the reply is the counter').toBe(200)
    ev = await s.events(chew.t)
    expect([only(ev, 'dodge').length, only(ev, 'bigSlap').length + only(ev, 'doubleSlap').length], `one dodge per warning, one counter: ${trace(ev, chew.t)}`).toEqual([2, 1])
    // ex 2, a swat: an early DUCK and no retry: the swat lands (no invulnerability)
    chew = await s.next('chewStart')
    expect(chew.attack).toBe('swat')
    await s.tap('duck', chew.t + chew.durationMs - 150)
    const hit = await s.next('struck')
    expect(hit.t - (chew.t + chew.durationMs), 'the swat lands at the warning\'s end').toBe(RULES.warning)
    // ex 3, the double: no press, the first swipe lands as well; the second is ducked and the counter wins the round
    chew = await s.next('chewStart')
    expect(chew.attack).toBe('double')
    await s.next('struck')
    tell = await s.next('tellStart', (e) => e.nth === 2)
    await s.tap('duck', tell.t + 300)
    dodge = await s.next('dodge', (e) => e.nth === 2)
    await s.tap('bap', dodge.t + 200)
    const end = await s.next('roundEnd')
    expect([end.outcome, end.reason]).toEqual(['win', 'ko'])
  })

  test('a held pad is one press; a second finger on it presses nothing; a held key repeats nothing; a fresh down after the release works', async ({ page, clock, touch }) => {
    test.setTimeout(180_000)
    await seedStorage(page, DONE)
    const s = new Script(page, clock, touch)
    await fresh(s)
    // ex 0, a swat: DUCK held from +100, a second finger on the held pad; both stay down into ex 1's first warning
    let chew = await s.next('chewStart')
    let tell = await s.next('tellStart')
    await s.down('duck', tell.t + 100, 0)
    const dodge0 = await s.next('dodge')
    await s.down('duck', dodge0.t + 50, 1)
    expect((await presses(page)).length, 'the second finger on the held pad presses nothing').toBe(1)
    chew = await s.next('chewStart')
    expect(chew.attack).toBe('double')
    tell = await s.next('tellStart')
    const struck = await s.next('struck')
    expect(struck.t - tell.t, 'the held pad does not duck the next swipe: it lands').toBe(RULES.warning)
    await touch.up(1)
    await touch.up(0)
    expect((await presses(page)).length, 'lifting presses nothing').toBe(1)
    tell = await s.next('tellStart', (e) => e.nth === 2)
    await s.tap('duck', tell.t + 100)
    expect((await s.next('dodge', (e) => e.nth === 2)).dodgeMs, 'a fresh down after the release dodges').toBe(100)
    // ex 2, a swat: ArrowLeft held (its repeats ignored) into ex 3's first warning, released, pressed again
    chew = await s.next('chewStart')
    expect(chew.attack).toBe('swat')
    tell = await s.next('tellStart')
    await s.at(tell.t + 100)
    await page.keyboard.down('ArrowLeft')
    const dodge2 = await s.next('dodge')
    expect(dodge2.dodgeMs).toBe(100)
    for (let k = 1; k <= 3; k++) {
      await s.at(dodge2.t + 100 * k)
      await page.keyboard.down('ArrowLeft') // a key repeat (repeat: true)
    }
    chew = await s.next('chewStart')
    expect(chew.attack).toBe('double')
    tell = await s.next('tellStart')
    const struck3 = await s.next('struck')
    expect(struck3.t - tell.t, 'the held key does not duck the next swipe').toBe(RULES.warning)
    await page.keyboard.up('ArrowLeft')
    tell = await s.next('tellStart', (e) => e.nth === 2)
    await s.at(tell.t + 120)
    await page.keyboard.press('ArrowLeft')
    expect((await s.next('dodge', (e) => e.nth === 2)).dodgeMs, 'a fresh key press after the release dodges').toBe(120)
    expect((await presses(page)).map((p) => p.kind), 'one press per finger down or key down: four DUCKs').toEqual(['duck', 'duck', 'duck', 'duck'])
  })

  test('left-handed: drag away, cancel, resize and pause leave no stuck pointer and no ghost press; the pads work after each', async ({ page, clock, touch }) => {
    test.setTimeout(180_000)
    await seedStorage(page, { ...DONE, 'catbeef.leftHanded': '1' })
    const s = new Script(page, clock, touch)
    await fresh(s)
    const duck = await padAt(page, 'duck')
    const bap = await padAt(page, 'bap')
    expect(bap.x, 'left-handed: BAP on the left').toBeLessThan(duck.x)
    const { width, height } = viewport(page)
    const chew = await s.next('chewStart')
    // drag away: down on DUCK (an early duck), across the screen and over BAP, lifted there: one press
    await s.down('duck', chew.t + 150)
    await touch.move(Math.round(width / 2), Math.round(height / 2))
    await s.at(chew.t + 180)
    await touch.move(bap.x, bap.y)
    await s.at(chew.t + 210)
    await touch.up()
    expect((await presses(page)).map((p) => p.kind), 'drag away: the down pressed once, the drag and the lift nothing').toEqual(['duck'])
    // cancel: down on BAP (the quick slap), the OS cancels: nothing more
    await s.down('bap', chew.t + 300)
    await touch.cancel()
    expect((await presses(page)).map((p) => p.kind), 'a cancel presses nothing').toEqual(['duck', 'bap'])
    // resize: DUCK held through a viewport change, lifted after it: nothing more; the pad (moved) still works
    const tell = await s.next('tellStart')
    await s.down('duck', tell.t + 100)
    const dodge = await s.next('dodge')
    await page.setViewportSize({ width: width + 40, height: height - 60 })
    await s.at(dodge.t + 50)
    await touch.up()
    await page.setViewportSize({ width, height })
    await s.at(dodge.t + 100)
    expect((await presses(page)).length, 'a resize under a held pad presses nothing').toBe(3)
    await s.tap('bap', dodge.t + 150)
    await s.next('doubleSlap')
    // pause: DUCK held, P pauses, the finger lifts while paused, P resumes: nothing; then a DUCK dodges
    const chew1 = await s.next('chewStart')
    await s.down('duck', chew1.t + 100)
    await page.keyboard.press('KeyP')
    expect(await isPaused(page), 'P pauses').toBe(true)
    await page.clock.runFor(100)
    await touch.up()
    await page.clock.runFor(100)
    await page.keyboard.press('KeyP')
    expect(await isPaused(page), 'P resumes').toBe(false)
    await clock.by(32)
    expect((await presses(page)).map((p) => p.kind), 'the lift in the pause and the resume press nothing').toEqual(['duck', 'bap', 'duck', 'bap', 'duck'])
    const tell1 = await s.next('tellStart')
    await s.tap('duck', tell1.t + 200)
    const d1 = await s.next('dodge')
    expect(d1.dodgeMs, 'after drag away, cancel, resize and pause the DUCK pad dodges').toBe(200)
  })

  test('the pads are buttons named for their keys, and the keys press what the pads press', async ({ page, clock, touch }) => {
    await seedStorage(page, DONE)
    const s = new Script(page, clock, touch)
    await fresh(s)
    const chew = await s.next('chewStart')
    await expect(page.getByRole('button', { name: 'Duck (A key)' }), 'the DUCK pad: a button named for its key').toBeVisible()
    await expect(page.getByRole('button', { name: 'Bap (Space)' }), 'the BAP pad: a button named for its key').toBeVisible()
    await s.tap('duck', chew.t + 100)
    await s.at(chew.t + 130)
    await page.keyboard.press('KeyA')
    await s.at(chew.t + 160)
    await page.keyboard.press('Space')
    await s.at(chew.t + 190)
    await s.tap('bap', chew.t + 220)
    expect((await presses(page)).map((p) => p.kind), 'the DUCK pad and A duck, Space and the BAP pad bap').toEqual(['duck', 'duck', 'bap', 'bap'])
  })

  test('mashing only DUCK may dodge but never hurts Cash', async ({ page, clock, touch }) => {
    test.setTimeout(180_000)
    await seedStorage(page, DONE)
    const s = new Script(page, clock, touch)
    const rs = await fresh(s)
    let taps = 0
    for (let t = rs.t + rs.introMs; t < rs.t + rs.introMs + 12_000; t += 120) {
      await s.tap('duck', t)
      taps++
    }
    const ev = await s.events(rs.t)
    const msg = trace(ev, rs.t)
    expect((await presses(page)).length, 'every tap is a press').toBe(taps)
    expect(only(ev, 'dodge').length, `${msg} (the mash dodges some swats)`).toBeGreaterThan(0)
    expect([...only(ev, 'quickSlap'), ...only(ev, 'doubleSlap'), ...only(ev, 'bigSlap')], `${msg} (DUCK never hurts Cash)`).toEqual([])
  })

  test('reduced and full motion at 30/60/120 Hz: one touch script, the same event log', async ({ browser }, info) => {
    test.setTimeout(480_000)
    const logs: Record<string, Array<Record<string, unknown>>> = {}
    for (const rm of [false, true]) {
      for (const hz of HZ) {
        const { s, errors, close } = await session(browser, info, hz, rm ? { ...DONE, 'catbeef.reducedMotion': '1' } : DONE)
        try {
          const rs = await fresh(s, hz)
          await expect(s.page.locator('.cbh')).toHaveAttribute('data-rm', rm ? '1' : '0')
          // ex 0: quick slap, the retaliation ducked, the double slap; ex 1: both swipes ducked (a tap in the gap), the big slap
          const chew = await s.next('chewStart')
          await s.tap('bap', chew.t + 300)
          let tell = await s.next('tellStart')
          await s.tap('duck', tell.t + 300)
          let dodge = await s.next('dodge')
          await s.tap('bap', dodge.t + 250)
          await s.next('chewStart')
          tell = await s.next('tellStart')
          await s.tap('duck', tell.t + 300)
          dodge = await s.next('dodge')
          await s.tap('bap', dodge.t + 150)
          tell = await s.next('tellStart', (e) => e.nth === 2)
          await s.tap('duck', tell.t + 300)
          dodge = await s.next('dodge', (e) => e.nth === 2)
          await s.tap('bap', dodge.t + 300)
          const end = await s.next('roundEnd')
          await s.at(end.t + 100)
          const ev = await s.events(rs.t)
          expect([end.outcome, end.reason], `${rm ? 'reduced' : 'full'} motion ${hz} Hz: ${trace(ev, rs.t)}`).toEqual(['win', 'ko'])
          expect(errors()).toEqual([])
          logs[`${rm ? 'reduced' : 'full'} ${hz}`] = rel(ev, rs.t)
        } finally {
          await close()
        }
      }
    }
    const ref = logs['full 60']!
    for (const [k, log] of Object.entries(logs)) expect(log, `${k} Hz equals full motion at 60 Hz`).toEqual(ref)
    info.annotations.push({ type: 'motion x hz', description: `${ref.length} events, identical for ${Object.keys(logs).join(', ')}` })
  })

  test('short rapid taps and two thumbs: one press per finger down, every one ruled', async ({ page, clock, touch }) => {
    test.setTimeout(180_000)
    await seedStorage(page, DONE)
    const s = new Script(page, clock, touch)
    await fresh(s)
    const chew = await s.next('chewStart')
    const downs: Kind[] = []
    // two thumbs, overlapping: DUCK down, BAP down, DUCK up, BAP up, every 60 ms
    let t = chew.t + 100
    for (let k = 0; k < 6; k++, t += 60) {
      await s.down('duck', t, 0)
      downs.push('duck')
      await s.down('bap', t + 15, 1)
      downs.push('bap')
      await s.at(t + 30)
      await touch.up(0)
      await s.at(t + 45)
      await touch.up(1)
    }
    // short rapid taps: ten DUCK taps 25 ms apart, each held 8 ms
    for (let k = 0; k < 10; k++, t += 25) {
      await s.down('duck', t)
      downs.push('duck')
      await s.at(t + 8)
      await touch.up()
    }
    await s.at(t + 50)
    expect((await presses(page)).map((p) => p.kind), 'one press per finger down, in order').toEqual(downs)
    const log = await pressLog(page)
    expect(log.length, 'the press log (dev build) holds every press').toBe(downs.length)
    expect(log.filter((r) => r.ruling === null), 'every press was ruled').toEqual([])
  })
})

type CaptureWindow = {
  __catbeef: {
    ready?: boolean
    seek(ms: number): void
    events(): Array<{ type: string; t: number; mode?: string; [k: string]: unknown }>
    faces(): { frame: { w: number; h: number }; cashPaws: Record<'L' | 'R', { x: number; y: number; inFront: boolean }> }
  }
}

test.describe('V3 flurry (capture plan v3flurry, seeded)', () => {
  test('three warnings 340 ms apart, each its own tell with the paw in front, three fresh ducks; the third opens the wide reply and the big slap', async ({ page }, info) => {
    test.setTimeout(180_000)
    const url = `/?capture=1&plan=v3flurry&seed=${SEED}`
    const load = async (): Promise<void> => {
      await page.goto(url, { waitUntil: 'load' })
      await expect.poll(() => page.evaluate(() => (window as unknown as Partial<CaptureWindow>).__catbeef?.ready === true), { timeout: 60_000 }).toBe(true)
    }
    await load()
    await page.evaluate(() => (window as unknown as CaptureWindow).__catbeef.seek(14_000))
    const ev = await page.evaluate(() => (window as unknown as CaptureWindow).__catbeef.events().filter((e) => e.mode === 'fight'))
    const tells = ev.filter((e) => e.type === 'tellStart').slice(0, 3)
    const dodges = ev.filter((e) => e.type === 'dodge').slice(0, 3)
    expect(tells.map((e) => [e.nth, e.of, e.windowMs]), 'three warnings of 850 ms, numbered').toEqual([
      [1, 3, RULES.warning],
      [2, 3, RULES.warning],
      [3, 3, RULES.warning],
    ])
    expect(dodges.map((e) => e.reply), 'one fresh duck each; only the third opens the reply').toEqual([false, false, true])
    expect([tells[1]!.t - dodges[0]!.t, tells[2]!.t - dodges[1]!.t], 'the flurry gap').toEqual([B.flurryGapMs, B.flurryGapMs])
    expect(ev.find((e) => e.type === 'reply')?.ms, 'the wide reply').toBe(RULES.replyDouble)
    expect(ev.some((e) => e.type === 'bigSlap'), 'the big slap').toBe(true)
    expect(ev.filter((e) => e.type === 'struck'), 'nothing lands').toEqual([])
    // Cash's paw through each warning: in front of the lens (the tell is drawn); its margin to the frame edge reported
    await load()
    const margins: string[] = []
    for (const [k, tell] of tells.entries()) {
      let min = Number.POSITIVE_INFINITY
      for (let t = tell.t; t <= dodges[k]!.t; t += 1000 / 60) {
        const f = await page.evaluate((t) => {
          const cb = (window as unknown as CaptureWindow).__catbeef
          cb.seek(t)
          return cb.faces()
        }, t)
        const p = f.cashPaws.L
        expect(p.inFront, `warning ${k + 1}, ${Math.round(t - tell.t)} ms in: the paw is in front of the lens`).toBe(true)
        min = Math.min(min, p.x, f.frame.w - p.x, p.y, f.frame.h - p.y)
      }
      margins.push(`warning ${k + 1}: ${min.toFixed(1)} px`)
    }
    info.annotations.push({ type: 'flurry paw margin', description: margins.join('; ') })
    console.log(`flurry paw margin ${viewport(page).width}: ${margins.join('; ')}`)
  })
})

// ------------------------------------------------------------------------------------------------ latency

interface Lat {
  n: number
  p50: number
  p95: number
}
function lat(values: number[]): Lat {
  const v = values.filter((x) => Number.isFinite(x))
  return { n: v.length, p50: Math.round(percentile(v, 50) * 10) / 10, p95: Math.round(percentile(v, 95) * 10) / 10 }
}
function summarize(recs: PressRec[]): Record<string, unknown> {
  const rulings: Record<string, number> = {}
  for (const r of recs) rulings[r.ruling ?? 'unruled'] = (rulings[r.ruling ?? 'unruled'] ?? 0) + 1
  return {
    presses: recs.length,
    unruled: recs.filter((r) => r.ruling === null).length,
    rulings,
    inputToHandler: lat(recs.map((r) => r.handled - r.stamp)),
    pressToRuling: lat(recs.map((r) => r.ruledAt - r.stamp)),
    pressToAnimRequest: lat(recs.map((r) => r.animAt - r.stamp)),
    pressToFirstPose: lat(recs.map((r) => r.poseAt - r.stamp)),
    animRequestToFirstPose: lat(recs.map((r) => r.poseAt - r.animAt)),
    ruledWithoutClip: recs.filter((r) => r.ruling !== 'none' && r.ruling !== null && !Number.isFinite(r.animAt)).length,
  }
}

test.describe('press latency (real clock, dev press log)', () => {
  test('press to ruling, to the animation request and to the first rendered pose: p50/p95 for single taps and for spamming', async ({ page, touch }, info) => {
    test.skip(info.project.name !== 'phone-390', 'measured once, at 390 x 844')
    test.setTimeout(240_000)
    await seedStorage(page, DONE)
    const ended = async (): Promise<boolean> => only(await gameEvents(page), 'roundEnd').length > 0
    /** Taps from a fresh load until `count` presses or the round ends; the press log and the taps per second. */
    async function run(count: number, gapMs: number): Promise<{ recs: PressRec[]; rate: number }> {
      await boot(page, null, V2)
      await startFight(page, touch)
      await page.waitForTimeout(1200) // the intro
      const duck = await padAt(page, 'duck')
      const bap = await padAt(page, 'bap')
      for (let k = 0; k < count && !(await ended()); k++) {
        const p = k % 3 === 2 ? bap : duck
        await touch.tap(p.x, p.y)
        if (gapMs) await page.waitForTimeout(gapMs)
      }
      await page.waitForTimeout(300) // the last presses' poses
      const recs = await pressLog(page)
      const span = recs.length > 1 ? (recs.at(-1)!.stamp - recs[0]!.stamp) / 1000 : Number.NaN
      return { recs, rate: (recs.length - 1) / span }
    }
    const single: PressRec[] = []
    for (let k = 0; k < 6 && single.length < 60; k++) single.push(...(await run(60 - single.length, 400)).recs)
    const spam: PressRec[] = []
    const rates: number[] = []
    for (let k = 0; k < 4 && spam.length < 240; k++) {
      const r = await run(240 - spam.length, 0)
      spam.push(...r.recs)
      rates.push(Math.round(r.rate * 10) / 10)
    }
    const report = { label: PERF_LABEL, viewport: viewport(page), single: summarize(single), spam: summarize(spam), spamTapsPerSecond: rates }
    const dir = join(REPO_ROOT, 'captures', 'v3p1')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, `latency-${info.project.name}.json`), JSON.stringify({ report, single, spam }, null, 1))
    console.log(`press latency ${info.project.name}: ${JSON.stringify(report)}`)
    info.annotations.push({ type: 'press latency', description: JSON.stringify(report) })
    for (const r of [...single, ...spam]) expect(r.ruling, `press ${r.n} (${r.verb} in ${r.phase}) was ruled`).not.toBe(null)
    expect(single.length).toBeGreaterThanOrEqual(30)
    expect(spam.length).toBeGreaterThanOrEqual(100)
  })
})
