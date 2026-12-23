// (h) The ending (the V2 ending track: CatBeef-V2 PLAY.md and ART.md "Hood contact"): each result plays its gag through
// the real title tap and the real rematch inputs, with no console error. The loss lands Mango in the deli bag and the bag
// chews; a win cuts to the scorecard insert; a first win steals the hood with both rivals seated on it beside the
// sleeper, every resting body within the clearance targets. A rematch works from the middle of each gag and after it,
// ten rematches in a row leave nothing of a gag behind, and the instant replay and a 30 Hz seek settle the same fits.
// Reads __catbeef.ending() (src/game/ending.ts Ending.info()).
import type { Page } from '@playwright/test'
import type { EndingInfo } from '../src/game/ending.ts'
import { round as R, ending as E } from '../src/tuning.ts'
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
  gameMode,
  gamePoint,
  faces,
  type FakeClock,
  type Touch,
  type Ev,
} from './helpers.ts'

/** The page hooks this spec reads (window.__catbeef; cast inside each evaluate, which runs in the page). */
interface EndingHooks {
  ending(gaps?: boolean): EndingInfo
  director(): { showNow: number; sleeperRevealed: boolean; resultShown: boolean }
  seek(ms: number, hz?: number): void
  now(): number
}
type HookWindow = { __catbeef: EndingHooks }

/** Clearance targets (ART.md step 4): nothing below -5 mm where the hood exists, the lowest point no higher than +10 mm. */
const UNDER_M = -0.005
const FLOAT_M = 0.01

function ending(page: Page, gaps = false): Promise<EndingInfo> {
  return page.evaluate((g) => (window as unknown as HookWindow).__catbeef.ending(g), gaps)
}
function showNow(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as HookWindow).__catbeef.director().showNow)
}
/** Advance until `ms` of show time have passed since the gag's trigger (show times; the KO slow motion stretches sim time). */
async function untilGag(page: Page, clock: FakeClock, at: number, ms: number, what: string): Promise<void> {
  await waitUntil(page, clock, () => showNow(page), (n) => n - at >= ms, { step: 16, maxMs: 15_000, what })
}

async function toResult(page: Page, clock: FakeClock, rs: Ev<'roundStart'>): Promise<Ev<'roundEnd'>> {
  const end = await waitEvent(page, clock, 'roundEnd', { since: rs.t, step: 50, maxMs: 40_000 })
  await waitUntil(page, clock, () => hudScreen(page), (s) => s === 'result', { step: 16, maxMs: 8000, what: 'the result screen' })
  return end
}

/** Tap the game area above the result plates (never a HUD button). */
async function tapGame(page: Page, touch: Touch): Promise<void> {
  const p = gamePoint(page, 0.5, 0.33)
  const onHud = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[data-hud-ui]'), p)
  expect(onHud, 'the game-area tap point is not on a HUD control').toBe(false)
  await touch.tap(p.x, p.y)
}

async function nextStart(page: Page, since: number, what: string): Promise<Ev<'roundStart'>> {
  await expect.poll(async () => only(await gameEvents(page, { since }), 'roundStart').length, { message: what, timeout: 10_000 }).toBe(1)
  return only(await gameEvents(page, { since }), 'roundStart')[0]!
}

/** Rematch with a game-area tap once it is open; the new round starts clean: no gag left on screen or in the solve. */
async function rematch(page: Page, clock: FakeClock, touch: Touch, end: Ev<'roundEnd'>, what: string): Promise<Ev<'roundStart'>> {
  await untilRematchOpen(page, clock, end, R.resultLockMs)
  await tapGame(page, touch)
  const rs = await nextStart(page, end.t, what)
  expect(rs.introMs, what).toBe(R.rematchIntroMs)
  expect(await gameMode(page)).toBe('fight')
  await page.clock.runFor(16)
  expect(await hudScreen(page), `${what}: the result screen clears at once`).toBe('fight')
  const e = await ending(page)
  // the lens whooshes back from the gag's shot (420 ms) before the faces are checked
  await page.clock.runFor(500)
  expect(
    { lossAt: e.lossAt, victoryAt: e.victoryAt, sleeperAt: e.sleeperAt, bag: e.bagVisible, card: e.cardVisible, fits: e.fits.length },
    `${what}: nothing of the last gag is left`,
  ).toEqual({ lossAt: Number.NaN, victoryAt: Number.NaN, sleeperAt: Number.NaN, bag: false, card: false, fits: 0 })
  // both fighters back on their marks, faces on screen
  const f = await faces(page)
  for (const n of ['mango', 'cash'] as const) {
    const p = f[n]
    expect(p.inFront && p.x > 0 && p.x < f.frame.w && p.y > 0 && p.y < f.frame.h, `${what}: ${n}'s face is on screen`).toBe(true)
  }
  return rs
}

/** Every visible cat's lowest point over the hood, mm (null: not over the hood). */
function lowest(info: EndingInfo): Record<string, number | null> {
  const out: Record<string, number | null> = {}
  for (const [k, g] of Object.entries(info.gaps)) {
    const v = Object.values(g ?? {}).filter((x): x is number => typeof x === 'number')
    out[k] = v.length ? Math.round(Math.min(...v) * 10000) / 10 : null
  }
  return out
}

/** Every visible cat against the whole car shell (windshield, fenders, front, headlights and hood), for messages. */
function shellLine(info: EndingInfo): string {
  return Object.entries(info.shell)
    .map(([k, r]) => `${k} ${r?.lowMm} mm (${r?.group} over ${r?.part}, ${r?.under2mm} vertices > 2 mm in)`)
    .join('; ')
}

/** Nothing of any cat inside any car mesh: lowest point at or above the -5 mm target, no vertex more than 2 mm in. */
function expectClearOfShell(info: EndingInfo, what: string): void {
  for (const who of ['mango', 'cash', 'sleeper'] as const) {
    const r = info.shell[who]
    expect(r, `${what}: ${who} is over the car`).toBeTruthy()
    expect(r!.lowMm!, `${what}: ${who}'s lowest point against every car mesh (mm): ${shellLine(info)}`).toBeGreaterThanOrEqual(UNDER_M * 1000)
    expect(r!.under2mm, `${what}: ${who}'s vertices more than 2 mm inside the car: ${shellLine(info)}`).toBe(0)
  }
}

test.describe('the ending (V2): gags, hood contact, rematch', () => {
  test('loss: Mango lands in the deli bag, ears pop out, the bag chews; rematch mid-chew and after the gag start clean', async ({ page, clock, touch, diag }, testInfo) => {
    test.setTimeout(240_000)
    await boot(page, clock, '/?plan=loss&seed=12')
    let rs = await startFight(page, touch)
    const G = E.lossGag
    const rows: string[] = []
    for (let round = 1; round <= 5; round++) {
      const end = await toResult(page, clock, rs)
      expect([end.outcome, end.reason], trace(await gameEvents(page, { since: rs.t }), rs.t)).toEqual(['loss', 'ko'])
      const e = await ending(page)
      expect(Number.isFinite(e.lossAt) && e.bagVisible, `round ${round}: the deli bag is out at the result`).toBe(true)
      await expect(page.locator('.cbh-head--chewed')).toBeVisible()
      // mid-chew: Mango's face is in the bag shot (the ears and eyes over the rim) and the result card is up
      await untilGag(page, clock, e.lossAt, G.chewAtMs + 1.5 * G.chewBeatMs, 'the second chew')
      const f = await faces(page)
      const m = f.mango
      expect(m.inFront && m.x > 0 && m.x < f.frame.w && m.y > 0 && m.y < f.frame.h, `round ${round}: Mango's face is in the bag shot`).toBe(true)
      expect((await ending(page)).bagVisible).toBe(true)
      // odd rounds rematch mid-chew (the gag skipped), even rounds let the gag finish first
      const late = round % 2 === 0
      if (late) await untilGag(page, clock, e.lossAt, G.doneAtMs + 300, 'the end of the bag gag')
      const at = (await showNow(page)) - e.lossAt
      rows.push(`round ${round}: rematch ${Math.round(at)} ms after the knock-off (${late ? 'after the gag' : 'mid-chew'})`)
      if (round < 5) rs = await rematch(page, clock, touch, end, `rematch ${round} (${late ? 'after the gag' : 'mid-chew'})`)
    }
    testInfo.annotations.push({ type: 'loss rematches', description: rows.join('; ') })
    expect(diag.errors, diag.errors.join('\n')).toEqual([])
  })

  test('first win: the scorecard insert, then HOOD STOLEN with both rivals seated on the hood, every body within the clearance targets', async ({ page, clock, touch, diag }, testInfo) => {
    test.setTimeout(180_000)
    await boot(page, clock, '/?plan=clean&seed=11')
    const rs = await startFight(page, touch)
    const end = await toResult(page, clock, rs)
    expect([end.outcome, end.sleeper]).toEqual(['win', true])
    let e = await ending(page)
    expect(Number.isFinite(e.victoryAt), 'the victory gag runs on a live win').toBe(true)
    const V = E.victoryGag
    await untilGag(page, clock, e.victoryAt, V.liftAtMs + V.liftMs + 120, 'the scorecard lift')
    expect((await ending(page)).cardVisible, 'the scorecard is up in the insert').toBe(true)
    // the victory sit settled on the hood (fitted once, after the per-frame tip)
    e = await ending(page)
    const sit = e.fits.find((x) => x.name === 'mango')
    expect(sit, 'the victory sit was fitted').toBeTruthy()
    await waitUntil(page, clock, () => hudData(page), (v) => v.phase === 'sleeper', { step: 16, maxMs: 8000, what: 'the sleeper reveal' })
    await expect(page.locator('.cbh-head--stolen')).toBeVisible()
    e = await ending(page)
    expect([Number.isFinite(e.sleeperAt), e.cardVisible], 'HOOD STOLEN replaces the insert').toEqual([true, false])
    const samples: Array<{ ms: number; low: Record<string, number | null> }> = []
    const G = E.sleeperGag
    for (const ms of [120, 600, G.turnAtMs + G.turnMs / 2, G.turnAtMs + G.turnMs + 200, G.blinkAtMs + G.blinkMs + 300]) {
      await untilGag(page, clock, e.sleeperAt, ms, `HOOD STOLEN +${ms} ms`)
      const info = await ending(page, true)
      const low = lowest(info)
      samples.push({ ms, low })
      for (const who of ['mango', 'cash', 'sleeper'] as const) {
        const v = low[who]
        expect(v, `${who} is over the hood at +${ms} ms`).not.toBeNull()
        expect(v!, `${who}'s lowest point at +${ms} ms (mm)`).toBeGreaterThanOrEqual(UNDER_M * 1000)
        expect(v!, `${who}'s lowest point at +${ms} ms (mm)`).toBeLessThanOrEqual(FLOAT_M * 1000)
      }
      expectClearOfShell(info, `HOOD STOLEN +${ms} ms`)
      // the seated rivals' forepaws are on the metal (planted), not hanging above it
      for (const who of ['mango', 'cash'] as const) {
        const g = info.gaps[who]!
        for (const paw of ['pawL', 'pawR'] as const) expect(g[paw]! * 1000, `${who} ${paw} at +${ms} ms (mm)`).toBeLessThanOrEqual(FLOAT_M * 1000 + 0.5)
      }
    }
    testInfo.annotations.push({ type: 'HOOD STOLEN clearance (lowest point, mm)', description: samples.map((s) => `+${Math.round(s.ms)}: ${JSON.stringify(s.low)}`).join('; ') })
    await rematch(page, clock, touch, end, 'rematch after HOOD STOLEN')
    expect(diag.errors, diag.errors.join('\n')).toEqual([])
  })

  test('ten rematches through the win gags (at the gate, mid-insert, after the gag): each starts clean and plays to a result', async ({ page, clock, touch, diag }, testInfo) => {
    test.setTimeout(420_000)
    await boot(page, clock, '/?plan=clean&seed=5')
    let rs = await startFight(page, touch)
    const V = E.victoryGag
    const rows: string[] = []
    for (let i = 0; i <= 10; i++) {
      const end = await toResult(page, clock, rs)
      expect([end.outcome, end.reason], `round ${i + 1}: ${trace(await gameEvents(page, { since: rs.t }), rs.t)}`).toEqual(['win', 'ko'])
      const e = await ending(page)
      expect(Number.isFinite(e.victoryAt), `round ${i + 1}: the victory gag runs`).toBe(true)
      // vary where the rematch lands: at the gate, in the middle of the insert, or after the whole gag
      const when = end.sleeper ? 'after HOOD STOLEN' : (['at the gate', 'mid-insert', 'after the gag'] as const)[i % 3]!
      if (when === 'mid-insert') {
        await untilGag(page, clock, e.victoryAt, V.liftAtMs + 200, 'the insert')
        expect((await ending(page)).cardVisible, `round ${i + 1}: the card is up`).toBe(true)
      } else if (when === 'after the gag') await untilGag(page, clock, e.victoryAt, V.backAtMs + 600, 'back on the winner')
      else if (when === 'after HOOD STOLEN') await waitUntil(page, clock, () => hudData(page), (v) => v.phase === 'sleeper', { step: 16, maxMs: 8000, what: 'the sleeper reveal' })
      rows.push(`${i + 1}: ${end.sleeper ? 'sleeper' : 'win'} -> rematch ${when} (+${Math.round((await showNow(page)) - e.victoryAt)} ms)`)
      if (i === 10) break
      rs = await rematch(page, clock, touch, end, `rematch ${i + 1} (${when})`)
      expect(diag.errors.length, `console errors after rematch ${i + 1}: ${diag.errors.join('\n')}`).toBe(0)
    }
    testInfo.annotations.push({ type: 'rematches', description: rows.join('; ') })
    expect(diag.errors, diag.errors.join('\n')).toEqual([])
  })

  test('instant replay of HOOD STOLEN settles the same hood fits as the live round', async ({ page, clock, touch, diag }, testInfo) => {
    test.setTimeout(180_000)
    await boot(page, clock, '/?plan=clean&seed=11')
    const rs = await startFight(page, touch)
    const end = await toResult(page, clock, rs)
    await waitUntil(page, clock, () => hudData(page), (v) => v.phase === 'sleeper', { step: 16, maxMs: 8000, what: 'the sleeper reveal' })
    await waitUntil(page, clock, () => page.locator('.cbh-replay.is-on').count(), (n) => n === 1, { step: 50, maxMs: 8000, what: 'the Replay plate' })
    const live = (await ending(page)).fits
    await page.waitForTimeout(450) // the plate slides in on the real clock
    const box = await page.locator('.cbh-replay').boundingBox()
    if (!box) throw new Error('no Replay plate box')
    await touch.tap(Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2))
    await expect.poll(() => gameMode(page), { message: 'Replay starts the instant replay', timeout: 10_000 }).toBe('replay')
    await waitUntil(page, clock, () => gameMode(page), (m) => m === 'fight', { step: 50, maxMs: 20_000, what: 'the replay to finish' })
    // the replay stops 3.2 s after the KO: a reveal scheduled later runs on the next live frames, fitted at its own time
    const replayed = (await waitUntil(page, clock, () => ending(page), (e) => e.fits.length >= live.length, { step: 16, maxMs: 4000, what: 'the replayed fits' })).fits
    const key = (f: EndingInfo['fits'][number]) => `${f.name}@${Math.round(f.t)}`
    expect(replayed.map(key), 'the replay fits the same bodies at the same times').toEqual(live.map(key))
    const diffs = live.map((f, i) => Math.abs(f.liftM - replayed[i]!.liftM) * 1000)
    testInfo.annotations.push({ type: 'replay fit differences (mm)', description: diffs.map((d) => d.toFixed(4)).join(', ') })
    for (const d of diffs) expect(d, 'replayed lift equals the live one (mm)').toBeLessThan(0.1)
    await rematch(page, clock, touch, end, 'rematch after the replay')
    expect(diag.errors, diag.errors.join('\n')).toEqual([])
  })

  test('HOOD STOLEN cut frame on sleeper seeds 1, 4, 7 and 11: no cat inside the windshield, the fenders or any car mesh', async ({ page, diag }, testInfo) => {
    test.setTimeout(240_000)
    const rows: string[] = []
    for (const seed of [1, 4, 7, 11]) {
      await page.goto(`/?capture=1&plan=clean&seed=${seed}&sleeper=1`, { waitUntil: 'load' })
      await page.waitForFunction(() => (window as unknown as { __catbeef?: { ready?: boolean } }).__catbeef?.ready === true, null, { timeout: 60_000 })
      // 60 Hz to the first frame HOOD STOLEN shows (the cut frame itself), then the two frames after it
      const frames = await page.evaluate(() => {
        const cb = (window as unknown as HookWindow).__catbeef
        let t = cb.now()
        while (t < 30_000 && !cb.director().sleeperRevealed) {
          t += 1000 / 60
          cb.seek(t, 60)
        }
        const out: Array<{ k: number; t: number; info: EndingInfo }> = []
        for (let k = 0; k < 3; k++) {
          out.push({ k, t, info: cb.ending(true) })
          t += 1000 / 60
          cb.seek(t, 60)
        }
        return out
      })
      expect(frames[0]!.info.sleeperAt, `seed ${seed}: HOOD STOLEN shows`).not.toBeNaN()
      for (const f of frames) expectClearOfShell(f.info, `seed ${seed}, cut frame + ${f.k}`)
      rows.push(`seed ${seed} cut ${Math.round(frames[0]!.t)} ms: ${shellLine(frames[0]!.info)}`)
    }
    testInfo.annotations.push({ type: 'HOOD STOLEN cut frame against every car mesh', description: rows.join(' | ') })
    expect(diag.errors, diag.errors.join('\n')).toEqual([])
  })

  test('capture seek at 30 Hz lands on the same HOOD STOLEN fits and clearances as 60 Hz', async ({ page, diag }) => {
    test.setTimeout(180_000)
    const run = async (hz: number): Promise<EndingInfo> => {
      await page.goto('/?capture=1&plan=clean&seed=7&sleeper=1', { waitUntil: 'load' })
      await page.waitForFunction(() => (window as unknown as { __catbeef?: { ready?: boolean } }).__catbeef?.ready === true, null, { timeout: 60_000 })
      // step at this rate to the reveal, then on to 2.5 s after the reveal's own (scheduled) time
      return page.evaluate((h) => {
        const cb = (window as unknown as HookWindow).__catbeef
        for (let t = cb.now(); t < 20_000 && !cb.director().sleeperRevealed; ) {
          t += 1000 / h
          cb.seek(t, h)
        }
        const reveal = cb.ending().fits.find((f) => f.name === 'sleeper')
        if (!reveal) throw new Error('no sleeper fit after the reveal')
        cb.seek(Math.round(reveal.t) + 2500, h)
        return cb.ending(true)
      }, hz)
    }
    const a = await run(60)
    const b = await run(30)
    const key = (i: EndingInfo) => i.fits.map((f) => `${f.name}@${Math.round(f.t)}:${(f.liftM * 1000).toFixed(2)}`)
    expect(key(b), 'same fits at 30 Hz as at 60 Hz').toEqual(key(a))
    expect(lowest(b), 'same clearances at 30 Hz').toEqual(lowest(a))
    expect(diag.errors, diag.errors.join('\n')).toEqual([])
  })
})
