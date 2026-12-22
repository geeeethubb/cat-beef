// Driver defects found by this suite, kept as minimal repros. Each test first runs and checks its setup
// normally, then calls test.fail() and asserts the INTENDED behaviour: while the defect exists the test is
// an expected failure; once src/ is fixed it becomes an "unexpected pass", the signal to drop the marker.
// test.fail() comes after the setup on purpose, so a broken setup (the app not booting, a missing hook)
// fails the test instead of reading as "bug still present". Repro steps are in each test.
// (A render repro for Mango's head leaving the frame in the finisher wind-up was retired when src fixed it.)
import { rules, round as R } from '../src/tuning.ts'
import {
  test,
  expect,
  boot,
  startFight,
  firstChew,
  nextChew,
  waitEvent,
  gamePoint,
  isPaused,
  simNow,
  roundState,
  gameEvents,
  only,
  trace,
  inputLog,
  inputLogLength,
} from './helpers.ts'
import { synthPointer } from './inputs.ts'

test.describe('known driver issues (expected to fail until fixed in src/game/app.ts)', () => {
  test('BUG: a thumb held across a pause resumes the game when it lifts', async ({ page, clock, touch }, testInfo) => {
    // 1. thumb down on the game (growl)  2. the game pauses (blur)  3. the thumb lifts
    await boot(page, clock)
    const chew = await firstChew(page, clock, await startFight(page, touch))
    const p = gamePoint(page)
    await clock.to(chew.t + 60)
    await touch.down(p.x, p.y)
    await clock.to(chew.t + 200)
    expect((await roundState(page)).holding, 'setup: the thumb is holding a growl').toBe(true)
    await page.evaluate(() => window.dispatchEvent(new Event('blur')))
    expect(await isPaused(page), 'setup: blur pauses').toBe(true)
    await page.clock.runFor(16) // the pause screen (full-screen .cbh-hit resume button) is now under the thumb
    await expect(page.locator('.cbh-pause .cbh-hit'), 'setup: the resume button is up').toBeVisible()
    const from = await inputLogLength(page)
    await touch.up()
    const clicks = (await inputLog(page, from)).filter((r) => r.type === 'click').map((r) => r.target)
    testInfo.annotations.push({ type: 'observed', description: `click targets after lifting the thumb: [${clicks.join(', ')}]` })
    test.fail(true, 'src/game/app.ts: the release of the pre-pause touch becomes a click on the full-screen resume button')
    expect(await isPaused(page), 'lifting the thumb that was down before the pause must not resume').toBe(true)
  })

  test('BUG: window.__catbeef.now() keeps advancing while paused', async ({ page, clock, touch }, testInfo) => {
    await boot(page, clock)
    const chew = await firstChew(page, clock, await startFight(page, touch))
    await clock.to(chew.t + 100)
    await page.keyboard.press('KeyP')
    expect(await isPaused(page), 'setup: P pauses').toBe(true)
    const before = await simNow(page)
    const frozen = (await roundState(page)).now
    await page.clock.runFor(5000)
    const after = await simNow(page)
    expect((await roundState(page)).now, 'setup: the round itself is frozen across the pause').toBe(frozen)
    testInfo.annotations.push({ type: 'observed', description: `now() ${before} -> ${after} across a 5000 ms pause; round state now ${(await roundState(page)).now}` })
    test.fail(true, 'src/game/app.ts: clock() only subtracts pausedTotal after resume, so now() (and the HUD view built from it) include the ongoing pause')
    expect(after, 'the hook documents itself as pause-excluded sim time').toBe(before)
  })

  test('BUG: an input delivered after the grace is accepted when no frame ran since the window closed (outcome depends on frame timing)', async ({ page, clock, touch }, testInfo) => {
    // feed() hands inputs to Round.input() without first advancing the round to the delivery time, so the
    // round still thinks it is at the last frame. A swipe stamped at tell + 420 but delivered at
    // tell + 461 (1 ms after the close at tell + 420 + graceMs) dodges if the last frame ran before
    // tell + 460, and is struck if one ran after it. On a 30 Hz grid this is the common case: frames are
    // 33 ms apart, so a delivery up to 33 ms after the close can land before the closing frame.
    // DESIGN §3: "With no swipe, the exchange resolves as a hit at tellStart + 420 + graceMs".
    // Suggested fix: in feed(), round.advanceTo(handling time) before round.input().
    const HZ = 30
    await boot(page, clock, '/', { hz: HZ })
    const f = gamePoint(page, 0.7)
    const offset = await page.evaluate(() => performance.now() - (window as unknown as { __catbeef: { now(): number } }).__catbeef.now())
    const period = 1000 / HZ
    /** Sim times of the 30 Hz frames around `close` (frames run at round(k * period) ms of page time). */
    const framesAround = (close: number): { prev: number; next: number } => {
      let k = Math.floor((close + offset) / period)
      while (Math.round(k * period) - offset <= close) k++
      return { prev: Math.round((k - 1) * period) - offset, next: Math.round(k * period) - offset }
    }
    // Find an exchange whose close falls strictly between two frames with room for a 1 ms later delivery
    // (about 94 % of exchanges); otherwise let it resolve and use the next one.
    let chew = await firstChew(page, clock, await startFight(page, touch))
    let close = chew.tellStart + rules.dodge + R.graceMs
    for (let tries = 0; ; tries++) {
      const fr = framesAround(close)
      if (fr.prev < close && fr.next > close + 1) {
        testInfo.annotations.push({ type: 'frames', description: `exchange ${tries}: close at tell+${close - chew.tellStart}; frames at tell+${fr.prev - chew.tellStart} and tell+${fr.next - chew.tellStart}; delivered at tell+${close + 1 - chew.tellStart}` })
        break
      }
      expect(tries, 'setup: found a frame gap at a close within 4 exchanges').toBeLessThan(3)
      const end = await waitEvent(page, clock, 'exchangeEnd', { since: chew.t, maxMs: 4000 })
      chew = await nextChew(page, clock, end.t, end.t + R.recoverHitMs - 1)
      close = chew.tellStart + rules.dodge + R.graceMs
    }
    const deliverAt = close + 1
    await clock.to(chew.tellStart + 300)
    const down = await touch.down(f.x, f.y)
    await clock.to(deliverAt)
    expect((await roundState(page)).phase, 'setup: no frame since the close, the round still shows the tell').toBe('tell')
    await synthPointer(page, 'pointermove', { pointerId: down.pointerId!, x: f.x - 40, y: f.y, stampSim: chew.tellStart + rules.dodge })
    await clock.by(40)
    await touch.up()
    const ev = await gameEvents(page, { since: chew.t })
    testInfo.annotations.push({ type: 'observed', description: trace(ev, chew.tellStart) })
    test.fail(true, 'src/game/app.ts feed(): inputs are not preceded by round.advanceTo(handling time)')
    expect(only(ev, 'dodge'), 'delivered after the grace: no dodge').toEqual([])
    expect(only(ev, 'struck').map((e) => [e.t, e.late]), 'the hit lands at the close').toEqual([[close, false]])
  })
})
