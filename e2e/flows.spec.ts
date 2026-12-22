// (e) Whole-round flows driven by the deterministic Bot (?plan=), through the real title tap and the
// real rematch inputs: KO win with the first-win sleeper, KO loss, timeout tie with the car alarm, then
// ten game-area rematches plus one HUD Rematch, and the rematch gate (no rematch before the result shows).
import type { Page } from '@playwright/test'
import { round as R } from '../src/tuning.ts'
import {
  test,
  expect,
  boot,
  startFight,
  waitEvent,
  waitUntil,
  untilRematchOpen,
  gameEvents,
  only,
  trace,
  hudScreen,
  hudData,
  renderInfo,
  roundState,
  gameMode,
  isPaused,
  gamePoint,
  type FakeClock,
  type Touch,
  type Ev,
  type LoggedEvent,
} from './helpers.ts'

interface Shown {
  end: Ev<'roundEnd'>
  /** roundEnd → hudScreen 'result' (sim ms, 16 ms resolution). */
  resultAfterMs: number
}

async function toResult(page: Page, clock: FakeClock, rs: Ev<'roundStart'>, maxMs = 30_000): Promise<Shown> {
  const end = await waitEvent(page, clock, 'roundEnd', { since: rs.t, step: 50, maxMs })
  await waitUntil(page, clock, () => hudScreen(page), (s) => s === 'result', { step: 16, maxMs: 8000, what: 'the result screen' })
  return { end, resultAfterMs: (await clock.now()) - end.t }
}

/** Tap the game area above the result plates (never a HUD button). */
async function tapGame(page: Page, touch: Touch): Promise<void> {
  const p = gamePoint(page, 0.5, 0.33)
  const onHud = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[data-hud-ui]'), p)
  expect(onHud, 'the game-area tap point is not on a HUD control').toBe(false)
  await touch.tap(p.x, p.y)
}

/** Touch-tap the HUD Rematch plate once it is on and has finished sliding in (CSS runs on real time). */
async function tapRematchPlate(page: Page, clock: FakeClock, touch: Touch): Promise<void> {
  await waitUntil(page, clock, () => page.locator('.cbh-rematch.is-on').count(), (n) => n === 1, { step: 50, maxMs: 6000, what: 'the Rematch plate' })
  await page.waitForTimeout(450)
  const box = await page.locator('.cbh-rematch').boundingBox()
  if (!box) throw new Error('no Rematch plate box')
  const x = Math.round(box.x + box.width / 2)
  const y = Math.round(box.y + box.height / 2)
  const hit = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('.cbh-rematch'), { x, y })
  expect(hit, 'the plate centre hits the Rematch button').toBe(true)
  await touch.tap(x, y)
}

/** The roundStart that follows `since`, waiting (real time) for the click/microtask that starts it. */
async function nextStart(page: Page, since: number, what: string): Promise<Ev<'roundStart'>> {
  await expect.poll(async () => only(await gameEvents(page, { since }), 'roundStart').length, { message: what, timeout: 10_000 }).toBe(1)
  return only(await gameEvents(page, { since }), 'roundStart')[0]!
}

/**
 * A restart from a result screen: exactly one new round, short rematch intro, fight HUD on the next frame,
 * a full clock, and the first chew (the first thing the player can act on) less than a second after the press.
 */
async function expectFreshRound(page: Page, clock: FakeClock, end: Ev<'roundEnd'>, pressT: number, what: string): Promise<Ev<'roundStart'>> {
  const rs = await nextStart(page, end.t, what)
  expect(rs.t, `${what}: the round starts at the press`).toBe(pressT)
  expect(rs.introMs, what).toBe(R.rematchIntroMs)
  expect(await gameMode(page)).toBe('fight')
  await page.clock.runFor(16)
  expect(await hudScreen(page), `${what}: the result screen clears at once`).toBe('fight')
  await expect(page.locator('.cbh-timer__t'), `${what}: the clock is full again`).toHaveText('0:20')
  const chew = await waitEvent(page, clock, 'chewStart', { since: rs.t, step: 16, maxMs: 2000 })
  expect(chew.t - pressT, `${what}: playable (first chew) under one second after the press`).toBeLessThan(1000)
  expect([(await roundState(page)).nerve, await isPaused(page)], what).toEqual([{ mango: R.nerve, cash: R.nerve }, false])
  return rs
}

test.describe('round flows (Bot plans)', () => {
  test('plan=clean: KO win, then the first-win sleeper steals the hood on the result screen', async ({ page, clock, touch, diag }, testInfo) => {
    await boot(page, clock, '/?plan=clean&seed=11')
    const rs = await startFight(page, touch)
    const { end, resultAfterMs } = await toResult(page, clock, rs)
    expect([end.outcome, end.reason, end.sleeper], trace(await gameEvents(page, { since: rs.t }), rs.t)).toEqual(['win', 'ko', true])
    expect(end.nerve.cash).toBe(0)
    let d = await hudData(page)
    expect([d.screen, d.outcome, d.phase]).toEqual(['result', 'win', 'main'])
    await expect(page.locator('.cbh-head--settled')).toBeVisible()
    expect(await page.locator('.cbh-rematch.is-on').count(), 'no Rematch plate while the sleeper reveal is pending').toBe(0)
    d = await waitUntil(page, clock, () => hudData(page), (v) => v.phase === 'sleeper', { step: 16, maxMs: 8000, what: 'the sleeper reveal' })
    const sleeperAfterMs = (await clock.now()) - end.t
    await expect(page.locator('.cbh-head--stolen')).toBeVisible()
    await expect(page.locator('.cbh-head--settled')).toBeHidden()
    await waitUntil(page, clock, () => page.locator('.cbh-rematch.is-on').count(), (n) => n === 1, { step: 16, maxMs: 3000, what: 'the Rematch plate' })
    const plateAfterMs = (await clock.now()) - end.t
    expect(await hudScreen(page)).toBe('result')
    expect(d.outcome, 'the win stands when the hood is stolen').toBe('win')
    testInfo.annotations.push({
      type: 'timing',
      description: `roundEnd -> result screen +${resultAfterMs} ms, sleeper reveal +${sleeperAfterMs} ms, Rematch plate +${plateAfterMs} ms (result lock ${R.resultLockMs} ms)`,
    })
    expect(diag.errors, diag.errors.join('\n')).toEqual([])
  })

  test('plan=loss: Mango is chewed out (KO loss)', async ({ page, clock, touch, diag }) => {
    await boot(page, clock, '/?plan=loss&seed=12')
    const rs = await startFight(page, touch)
    const { end } = await toResult(page, clock, rs)
    const ev = await gameEvents(page, { since: rs.t })
    expect([end.outcome, end.reason, end.sleeper], trace(ev, rs.t)).toEqual(['loss', 'ko', false])
    expect(end.nerve.mango).toBe(0)
    expect(only(ev, 'struck')).toHaveLength(R.nerve)
    expect(only(ev, 'dodge')).toEqual([])
    const d = await hudData(page)
    expect([d.screen, d.outcome]).toEqual(['result', 'loss'])
    await expect(page.locator('.cbh-head--chewed')).toBeVisible()
    await expect(page.locator('.cbh-head--settled')).toBeHidden()

    // Restart from a loss, first with the keyboard (Space), then with a game-area tap from the next loss.
    await page.keyboard.press('Space')
    const rs2 = await expectFreshRound(page, clock, end, await clock.now(), 'Space after a loss')
    const shown2 = await toResult(page, clock, rs2)
    expect(shown2.end.outcome, 'the rematch is played out again (Bot plan loss)').toBe('loss')
    const pressT = await clock.now()
    await tapGame(page, touch)
    await expectFreshRound(page, clock, shown2.end, pressT, 'tap after a loss')
    expect(diag.errors, diag.errors.join('\n')).toEqual([])
  })

  test('plan=tie: the clock runs out level, the car alarm goes off, result tie', async ({ page, clock, touch, diag }) => {
    await boot(page, clock, '/?plan=tie&seed=13')
    const rs = await startFight(page, touch)
    const { end } = await toResult(page, clock, rs, 40_000)
    const ev = await gameEvents(page, { since: rs.t })
    expect([end.outcome, end.reason, end.sleeper], trace(ev, rs.t)).toEqual(['tie', 'timeout', false])
    expect(end.nerve.mango).toBe(end.nerve.cash)
    const up = only(ev, 'timeUp')
    expect(up).toHaveLength(1)
    const firstChew = only(ev, 'chewStart')[0]!
    expect(up[0]!.t - firstChew.t, 'the 20 s clock starts at the first chew and runs out exactly 20 s later').toBe(R.durationMs)
    const d = await hudData(page)
    expect([d.screen, d.outcome]).toEqual(['result', 'tie'])
    await expect(page.locator('.cbh-head--alarm')).toBeVisible()
    await expect(page.locator('.cbh-head--alarm .cbh-alarm__t')).toHaveText(/car alarm/i)
    await expect(page.locator('.cbh-timer__t')).toHaveText('0:00')

    // Restart from a tie with a game-area tap. The HUD reports 'result' as soon as the alarm goes off
    // (roundEnd + 220 ms), inside the result lock: a tap 1 ms before the lock is ignored, the tap at the
    // lock rematches.
    expect(await clock.now(), 'setup: the alarm result is up before the lock opens').toBeLessThan(end.t + R.resultLockMs)
    await clock.to(end.t + R.resultLockMs - 1)
    await tapGame(page, touch)
    await clock.by(1)
    expect(only(await gameEvents(page, { since: end.t }), 'roundStart'), 'a tap 1 ms before the lock does not rematch').toEqual([])
    const pressT = await clock.now()
    await tapGame(page, touch)
    await expectFreshRound(page, clock, end, pressT, 'tap after a tie')
    expect(diag.errors, diag.errors.join('\n')).toEqual([])
  })

  test('instant replay: the Replay plate replays the round to the same KO, game taps are ignored meanwhile, then Rematch restarts', async ({ page, clock, touch, diag }) => {
    await boot(page, clock, '/?plan=clean&seed=11')
    const rs = await startFight(page, touch)
    const { end } = await toResult(page, clock, rs)
    const live = (await gameEvents(page, { since: rs.t })).filter((e) => e.t <= end.t)
    // The first win reveals the sleeper; the plates come up after it.
    await waitUntil(page, clock, () => page.locator('.cbh-replay.is-on').count(), (n) => n === 1, { step: 50, maxMs: 8000, what: 'the Replay plate' })
    await page.waitForTimeout(450) // CSS slide-in runs on the real clock
    const box = await page.locator('.cbh-replay').boundingBox()
    if (!box) throw new Error('no Replay plate box')
    const at = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) }
    expect(await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('.cbh-replay'), at), 'the plate centre hits Replay').toBe(true)
    const replayFrom = await clock.now()
    await touch.tap(at.x, at.y)
    await expect.poll(() => gameMode(page), { message: 'Replay starts the instant replay', timeout: 10_000 }).toBe('replay')

    // While it plays, a game-area tap neither rematches nor disturbs it.
    await clock.by(500)
    await tapGame(page, touch)
    await waitUntil(page, clock, () => gameMode(page), (m) => m === 'fight', { step: 50, maxMs: 15_000, what: 'the replay to finish' })
    const replayEv = await gameEvents(page, { mode: 'replay' })
    const rEnd = only(replayEv, 'roundEnd')
    expect(rEnd.map((e) => [e.t, e.outcome, e.reason]), 'the replay re-simulates the same KO at the same round time').toEqual([[end.t, end.outcome, end.reason]])
    // Every live event in the replayed span happens again, identically (replay starts ~2.6 s before the end).
    const span = replayEv.filter((e) => e.t <= end.t)
    const strip = (l: readonly LoggedEvent[]) => l.map((e) => ({ ...e, mode: undefined }))
    expect(strip(span), 'replayed events equal the live ones').toEqual(strip(live.filter((e) => e.t >= span[0]!.t)))
    expect(only(await gameEvents(page, { since: replayFrom }), 'rematch'), 'no rematch from taps during the replay').toEqual([])
    expect(only(await gameEvents(page, { since: replayFrom, mode: 'fight' }), 'roundStart'), 'no new round during the replay').toEqual([])

    await waitUntil(page, clock, () => hudScreen(page), (v) => v === 'result', { step: 16, maxMs: 3000, what: 'back on the result screen' })
    await tapRematchPlate(page, clock, touch)
    const rs2 = await nextStart(page, end.t, 'Rematch after a replay')
    expect(rs2.introMs).toBe(R.rematchIntroMs)
    expect(await gameMode(page)).toBe('fight')
    await page.clock.runFor(16)
    expect(await hudScreen(page)).toBe('fight')
    const shown2 = await toResult(page, clock, rs2)
    expect([shown2.end.outcome, shown2.end.reason], 'the round after a replay plays normally').toEqual(['win', 'ko'])
    expect(diag.errors, diag.errors.join('\n')).toEqual([])
  })

  test('rematch: ten game-area taps and one HUD Rematch each give a fresh round and a result; the gate holds until the result shows', async ({ page, clock, touch, diag }, testInfo) => {
    test.setTimeout(300_000)
    await boot(page, clock, '/?plan=clean&seed=5')
    let rs = await startFight(page, touch)
    let shown = await toResult(page, clock, rs)
    // The first win always reveals the sleeper: let it play so its model is on the GPU before sampling.
    await waitUntil(page, clock, () => hudData(page), (v) => v.phase === 'sleeper', { step: 50, maxMs: 8000, what: 'the sleeper reveal' })

    const rows: Array<{ label: string; outcome: string; sleeper: boolean; resultAfterMs: number; geometries: number; textures: number; drawCalls: number; voices: number; errors: number }> = []
    const sample = async (label: string): Promise<void> => {
      const info = await renderInfo(page)
      rows.push({
        label,
        outcome: shown.end.outcome,
        sleeper: shown.end.sleeper,
        resultAfterMs: shown.resultAfterMs,
        geometries: info.geometries,
        textures: info.textures,
        drawCalls: info.drawCalls,
        voices: info.audio.voices,
        errors: diag.errors.length,
      })
    }
    await sample('round 1 (fight)')
    const errorsAtStart = diag.errors.length
    let starts = 1
    let gameRematches = 0

    /** One rematch from the round that just ended; then (by default) play the new round to its result screen. */
    const rematch = async (via: 'tap' | 'button', label: string, play = true): Promise<void> => {
      const end = shown.end
      const openT = await untilRematchOpen(page, clock, end, R.resultLockMs)
      if (via === 'tap') await tapGame(page, touch)
      else await tapRematchPlate(page, clock, touch)
      rs = await nextStart(page, end.t, `rematch via ${via}`)
      starts++
      if (via === 'tap') {
        gameRematches++
        expect(rs.t, 'a game-area tap restarts at the press').toBe(openT)
      }
      // The driver restarts directly from the result screen: a tap after the round never feeds the Round.
      expect(only(await gameEvents(page, { since: end.t }), 'rematch'), 'no round rematch event').toEqual([])
      expect(rs.introMs).toBe(R.rematchIntroMs)
      expect(await gameMode(page)).toBe('fight')
      await page.clock.runFor(16)
      expect(await hudScreen(page), 'the result screen clears at once').toBe('fight')
      await expect(page.locator('.cbh-timer__t'), 'the clock is full again').toHaveText('0:20')
      if (!play) return
      shown = await toResult(page, clock, rs)
      expect([shown.end.outcome, shown.end.reason], `${label}: ${trace(await gameEvents(page, { since: rs.t }), rs.t)}`).toEqual(['win', 'ko'])
      const s = await roundState(page)
      expect([s.phase, s.holding, await isPaused(page)], 'no stuck hold or pause after the round').toEqual(['over', false, false])
      await sample(label)
      expect(diag.errors.length, `console errors after ${label}: ${diag.errors.join('\n')}`).toBe(errorsAtStart)
    }

    // Ten game-area taps and one HUD Rematch plate (the sixth), each after the result screen is up.
    for (let i = 1; i <= 11; i++) {
      const via = i === 6 ? 'button' : 'tap'
      await rematch(via, `rematch ${i} (${via})`)
    }

    // Gate check on one more round: excited presses during the KO show (+100, +400 and +resultLockMs after
    // roundEnd, and 1 ms before the Rematch plate comes on) do nothing; the press once it is on rematches.
    await rematch('tap', 'rematch 12 (tap, gate round)', false)
    const lockFrom = rs
    const lockEnd = await waitEvent(page, clock, 'roundEnd', { since: lockFrom.t, step: 16, maxMs: 15_000 })
    for (const dt of [100, 400, R.resultLockMs]) {
      await clock.to(lockEnd.t + dt)
      await tapGame(page, touch)
    }
    const screenAtLock = await hudScreen(page)
    const phaseAtLock = (await hudData(page)).phase
    await clock.by(1)
    expect(only(await gameEvents(page, { since: lockEnd.t }), 'roundStart'), 'presses during the KO show do not rematch').toEqual([])
    const openT = await untilRematchOpen(page, clock, lockEnd, R.resultLockMs)
    await tapGame(page, touch)
    rs = await nextStart(page, lockEnd.t, 'the first press once the Rematch plate is on rematches')
    starts++
    gameRematches++
    expect(rs.t, 'the rematch starts at the press').toBe(openT)
    expect(only(await gameEvents(page, { since: lockEnd.t }), 'rematch'), 'no round rematch event').toEqual([])
    testInfo.annotations.push({
      type: 'gate',
      description: `presses at roundEnd +100/+400/+${R.resultLockMs} ms ignored (HUD "${screenAtLock}", phase ${phaseAtLock ?? '-'}); the Rematch plate came on at +${openT - lockEnd.t} ms and the press there rematched (result screen +${rows[0]!.resultAfterMs} ms in round 1)`,
    })
    shown = await toResult(page, clock, rs)
    expect([shown.end.outcome, shown.end.reason]).toEqual(['win', 'ko'])
    await sample('rematch 13 (press once the gate opens)')

    await testInfo.attach('rematch-rounds.json', { body: JSON.stringify(rows, null, 2), contentType: 'application/json' })
    testInfo.annotations.push({
      type: 'resources',
      description: rows.map((r) => `${r.label}: ${r.outcome}${r.sleeper ? '+sleeper' : ''} result +${r.resultAfterMs} ms, geo ${r.geometries} tex ${r.textures} draws ${r.drawCalls} voices ${r.voices}`).join(' | '),
    })
    expect(starts, 'the first fight plus thirteen rematches').toBe(14)
    expect(gameRematches, 'twelve game-area rematches (including the gate press), one via the HUD plate').toBe(12)
    const later = rows.slice(1)
    expect(Math.max(...later.map((r) => r.geometries)), 'no geometry growth across rematches').toBeLessThanOrEqual(rows[0]!.geometries + 2)
    expect(Math.max(...later.map((r) => r.textures)), 'no texture growth across rematches').toBeLessThanOrEqual(rows[0]!.textures + 2)
    expect(diag.errors, diag.errors.join('\n')).toEqual([])
  })
})
