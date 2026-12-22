// (d) Pause on focus/visibility loss. The round freezes, the active growl is cancelled, game input never
// resumes, the HUD's resume button does, and the round continues on the same pause-excluded clock.
import type { Page } from '@playwright/test'
import { rules, round as R } from '../src/tuning.ts'
import {
  test,
  expect,
  boot,
  startFight,
  firstChew,
  nextChew,
  waitEvent,
  flickLeft,
  gameEvents,
  only,
  trace,
  roundState,
  isPaused,
  hudScreen,
  simNow,
  gamePoint,
  viewport,
  type Chew,
  type FakeClock,
  type Touch,
} from './helpers.ts'

/** Real window blur: turn off Playwright's focus emulation and bring another tab to the front. */
async function blurByOtherTab(page: Page): Promise<() => Promise<void>> {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false })
  const other = await page.context().newPage()
  await other.bringToFront()
  return async () => {
    await page.bringToFront()
    await other.close()
    await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
    await cdp.detach()
  }
}

/** Emulated page hide: headless Edge never reports a hidden tab, so visibilityState is overridden. */
async function setHidden(page: Page, hidden: boolean): Promise<void> {
  await page.evaluate((h) => {
    if (h) {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    } else {
      delete (document as unknown as Record<string, unknown>).visibilityState
      delete (document as unknown as Record<string, unknown>).hidden
    }
    document.dispatchEvent(new Event('visibilitychange'))
  }, hidden)
}

/** Everything a player could do to the game layer while paused, none of which may resume it. */
async function pokeWhilePaused(page: Page, clock: FakeClock): Promise<void> {
  await page.keyboard.down('Space')
  await clock.by(120)
  await page.keyboard.up('Space')
  await page.keyboard.press('ArrowLeft')
  const p = gamePoint(page)
  await page.evaluate(({ x, y }) => {
    // A pointer press delivered to the game layer itself (the canvas), not to the HUD's resume button.
    const c = document.getElementById('view')!
    for (const type of ['pointerdown', 'pointerup']) {
      c.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 77, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y }))
    }
  }, p)
  await clock.by(200)
}

async function tapResume(page: Page, touch: Touch): Promise<void> {
  await expect(page.locator('.cbh-pause .cbh-hit')).toBeVisible()
  const { width, height } = viewport(page)
  await touch.tap(Math.round(width / 2), Math.round(height * 0.45))
  await expect.poll(() => isPaused(page), { message: 'the HUD resume tap resumes', timeout: 10_000 }).toBe(false)
}

async function frozenCheck(page: Page, clock: FakeClock, ms: number): Promise<{ before: unknown; after: unknown; nowDrift: number }> {
  const pick = async () => {
    const s = await roundState(page)
    return { phase: s.phase, phaseStart: s.phaseStart, now: s.now, ex: s.ex, timeLeftMs: s.timeLeftMs, growlMs: s.growlMs, holding: s.holding, nerve: s.nerve, charged: s.charged }
  }
  const before = await pick()
  const n0 = await simNow(page)
  await clock.by(ms)
  const after = await pick()
  return { before, after, nowDrift: (await simNow(page)) - n0 }
}

async function expectContinues(page: Page, clock: FakeClock, chew: Chew, pausedAtSim: number): Promise<void> {
  expect(await simNow(page), 'sim time resumes exactly where it paused').toBe(pausedAtSim)
  await clock.by(300)
  const s = await roundState(page)
  expect(s.now).toBeGreaterThan(pausedAtSim + 250)
  expect(s.timeLeftMs).toBeLessThan(20_000 - (pausedAtSim - chew.t) - 250)
  // The chew keeps its schedule on the pause-excluded clock: the tell lands at the planned sim time.
  await clock.to(chew.tellStart + 20)
  const tells = only(await gameEvents(page, { since: chew.t }), 'tellStart')
  expect(tells.map((e) => e.t)).toEqual([chew.tellStart])
}

test.describe('pause and resume', () => {
  test.beforeEach(async ({ page, clock }) => {
    await boot(page, clock)
  })

  test('a real window blur mid-growl pauses; game input does not resume; the HUD resume tap does', async ({ page, clock, touch }, testInfo) => {
    // The growl is held on Space here: a thumb held across the pause resumes the game when it lifts
    // (known driver bug, reproduced in known-issues.spec.ts).
    const chew = await firstChew(page, clock, await startFight(page, touch))
    const t1 = chew.t + 60
    await clock.to(t1)
    await page.keyboard.down('Space') // growling
    const pauseAt = t1 + 200
    await clock.to(pauseAt)
    const restore = await blurByOtherTab(page)
    try {
      await expect.poll(() => isPaused(page), { message: 'blur pauses the game', timeout: 10_000 }).toBe(true)
    } finally {
      await restore()
    }
    await page.clock.runFor(16)
    expect(await hudScreen(page)).toBe('paused')
    await expect(page.locator('.cbh-pause')).toBeVisible()
    let ev = await gameEvents(page, { since: chew.t })
    expect(only(ev, 'growlStop').map((e) => [e.t, e.reason]), trace(ev, chew.t)).toEqual([[pauseAt, 'cancel']])

    const frozen = await frozenCheck(page, clock, 10_000)
    expect(frozen.after, 'the round is frozen across 10 s of page time').toEqual(frozen.before)
    expect(await isPaused(page)).toBe(true)
    testInfo.annotations.push({ type: 'pause', description: `__catbeef.now() moved ${frozen.nowDrift} ms during a 10 000 ms pause (round state frozen)` })

    await page.keyboard.up('Space') // the growl key is released while paused
    await pokeWhilePaused(page, clock)
    expect(await isPaused(page), 'Space, ArrowLeft and a press on the game layer do not resume').toBe(true)
    expect(await gameEvents(page, { since: pauseAt + 1 }), 'nothing reaches the round while paused').toEqual([])

    await tapResume(page, touch)
    await expectContinues(page, clock, chew, pauseAt)
    ev = await gameEvents(page, { since: chew.t })
    expect(only(ev, 'growlStart').map((e) => e.t), 'the resume tap is not passed to the game').toEqual([t1])
    expect(only(ev, 'charged'), 'the cancelled growl never banks').toEqual([])
    expect((await roundState(page)).holding).toBe(false)
  })

  test('visibilitychange to hidden (emulated) pauses mid-growl and resumes on the same clock', async ({ page, clock, touch }) => {
    const chew = await firstChew(page, clock, await startFight(page, touch))
    const t1 = chew.t + 60
    await clock.to(t1)
    await page.keyboard.down('Space')
    const pauseAt = t1 + rules.charge - 100
    await clock.to(pauseAt)
    await setHidden(page, true)
    expect(await isPaused(page)).toBe(true)
    await page.clock.runFor(16)
    expect(await hudScreen(page)).toBe('paused')
    const frozen = await frozenCheck(page, clock, 30_000)
    expect(frozen.after).toEqual(frozen.before)
    await setHidden(page, false)
    await page.clock.runFor(16)
    expect(await isPaused(page), 'becoming visible again does not resume by itself').toBe(true)
    await page.keyboard.up('Space')
    await pokeWhilePaused(page, clock)
    expect(await isPaused(page)).toBe(true)
    await tapResume(page, touch)
    await expectContinues(page, clock, chew, pauseAt)
    const ev = await gameEvents(page, { since: chew.t })
    expect(only(ev, 'growlStop').map((e) => [e.t, e.reason]), trace(ev, chew.t)).toEqual([[pauseAt, 'cancel']])
    expect(only(ev, 'charged')).toEqual([])
  })

  test('a pause inside the tell keeps the window on the sim clock: after resuming, a swipe at tell + 420 dodges and tell + 421 is late', async ({ page, clock, touch }) => {
    const f = gamePoint(page, 0.7)
    const pauseInTell = async (chew: Chew, at: number): Promise<void> => {
      await clock.to(chew.tellStart + at)
      await page.keyboard.press('KeyP')
      expect(await isPaused(page), 'P pauses mid-tell').toBe(true)
      await page.clock.runFor(3000) // three seconds of page time pass while paused
      expect((await roundState(page)).phase, 'still in the tell').toBe('tell')
      await tapResume(page, touch)
      expect(await simNow(page), 'resumes on the same sim instant').toBe(chew.tellStart + at)
    }
    const c0 = await firstChew(page, clock, await startFight(page, touch))
    await pauseInTell(c0, 200)
    await flickLeft(clock, touch, { ...f, crossAt: c0.tellStart + rules.dodge })
    const end0 = await waitEvent(page, clock, 'exchangeEnd', { since: c0.t, maxMs: 4000 })
    let ev = await gameEvents(page, { since: c0.t })
    expect(only(ev, 'dodge').map((e) => [e.t, e.dodgeMs]), trace(ev, c0.tellStart)).toEqual([[c0.tellStart + rules.dodge, rules.dodge]])

    const c1 = await nextChew(page, clock, end0.t, end0.t + Math.min(R.recoverHitMs, R.recoverCounterMs) - 1)
    await pauseInTell(c1, 300)
    await flickLeft(clock, touch, { ...f, crossAt: c1.tellStart + rules.dodge + 1 })
    await waitEvent(page, clock, 'exchangeEnd', { since: c1.t, maxMs: 4000 })
    ev = await gameEvents(page, { since: c1.t })
    expect(only(ev, 'struck').map((e) => [e.t, e.late]), trace(ev, c1.tellStart)).toEqual([[c1.tellStart + rules.dodge + 1, true]])
    expect(only(ev, 'dodge')).toEqual([])
  })

  test('keyboard equivalent: P pauses and P resumes, Escape pauses', async ({ page, clock, touch }) => {
    const chew = await firstChew(page, clock, await startFight(page, touch))
    await clock.to(chew.t + 100)
    await page.keyboard.press('KeyP')
    expect(await isPaused(page)).toBe(true)
    await clock.by(2000)
    await page.keyboard.press('KeyP')
    expect(await isPaused(page)).toBe(false)
    expect(await simNow(page)).toBe(chew.t + 100)
    await page.keyboard.press('Escape')
    expect(await isPaused(page)).toBe(true)
    await page.clock.runFor(16)
    expect(await hudScreen(page)).toBe('paused')
    await tapResume(page, touch)
    expect(await simNow(page)).toBe(chew.t + 100)
  })
})
