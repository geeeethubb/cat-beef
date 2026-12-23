// After every rematch both cats must be in the duel/combat frame at once: a loss culls the off-screen
// fighter, and the next round's fit used to see only the cat the ending camera was looking at.
import {
  test,
  expect,
  boot,
  startFight,
  waitEvent,
  waitUntil,
  untilRematchOpen,
  faces,
  hudScreen,
  type FakeClock,
  type Touch,
  type Ev,
} from './helpers.ts'
import { round as R, beginner as B } from '../src/tuning.ts'

async function bothHeadsInFrame(page: Parameters<typeof faces>[0], what: string): Promise<void> {
  const f = await faces(page)
  for (const who of ['mango', 'cash'] as const) {
    const p = f[who]
    expect(p.inFront, `${what}: ${who} is in front of the lens`).toBe(true)
    expect(p.x, `${what}: ${who} head x=${p.x.toFixed(1)} inside the frame ${f.frame.w}`).toBeGreaterThan(8)
    expect(p.x, `${what}: ${who} head x=${p.x.toFixed(1)} inside the frame ${f.frame.w}`).toBeLessThan(f.frame.w - 8)
    expect(p.y, `${what}: ${who} head y=${p.y.toFixed(1)} inside the frame ${f.frame.h}`).toBeGreaterThan(8)
    expect(p.y, `${what}: ${who} head y=${p.y.toFixed(1)} inside the frame ${f.frame.h}`).toBeLessThan(f.frame.h - 8)
  }
  expect(f.mango.x, `${what}: Mango stays left of Cash`).toBeLessThan(f.cash.x)
}

async function rematchNow(page: Parameters<typeof faces>[0], clock: FakeClock, touch: Touch, end: Ev<'roundEnd'>, lockMs: number): Promise<void> {
  await untilRematchOpen(page, clock, end, lockMs)
  await waitUntil(page, clock, () => page.locator('.cbh-rematch.is-on').count(), (n) => n === 1, { step: 16, maxMs: 4000, what: 'Rematch plate' })
  const plate = await page.locator('.cbh-rematch').boundingBox()
  expect(plate, 'Rematch plate box').not.toBeNull()
  await touch.tap(plate!.x + plate!.width / 2, plate!.y + plate!.height / 2)
  await waitUntil(page, clock, () => hudScreen(page), (s) => s === 'fight', { step: 16, maxMs: 4000, what: 'fight HUD after rematch' })
}

const cases: Array<{ name: string; path: string; lock: number }> = [
  { name: 'V2 KO loss', path: '/?controls=beginner&plan=v2loss&seed=7', lock: B.resultLockMs },
  { name: 'V2 KO win', path: '/?controls=beginner&plan=v2win&seed=7', lock: B.resultLockMs },
  { name: 'V2 tie', path: '/?controls=beginner&plan=v2tie&seed=7', lock: B.resultLockMs },
  { name: 'V2 HOOD STOLEN', path: '/?controls=beginner&plan=v2big&seed=7&sleeper=1', lock: B.resultLockMs },
  { name: 'Classic KO loss', path: '/?controls=classic&plan=loss&seed=7', lock: R.resultLockMs },
  { name: 'Classic KO win', path: '/?controls=classic&plan=clean&seed=7', lock: R.resultLockMs },
  { name: 'Classic tie', path: '/?controls=classic&plan=tie&seed=7', lock: R.resultLockMs },
]

test.describe('rematch framing: both cats in the fight lens', () => {
  for (const c of cases) {
    test(`${c.name}: rematch frames Mango and Cash immediately`, async ({ page, clock, touch }) => {
      test.setTimeout(240_000)
      await page.addInitScript(() => localStorage.setItem('catbeef.lessonDone', '1'))
      await boot(page, clock, c.path, { hz: 30 })
      const rs = await startFight(page, touch)
      await clock.to(rs.t + rs.introMs + 200)
      await bothHeadsInFrame(page, `${c.name} opening`)
      const end = await waitEvent(page, clock, 'roundEnd', { since: rs.t, step: 200, maxMs: 90_000 })
      await rematchNow(page, clock, touch, end, c.lock)
      await clock.by(32)
      await bothHeadsInFrame(page, `${c.name} rematch`)
    })
  }

  test('V2 KO loss rematch on a desktop viewport still frames both cats', async ({ page, clock, touch }) => {
    test.setTimeout(240_000)
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.addInitScript(() => localStorage.setItem('catbeef.lessonDone', '1'))
    await boot(page, clock, '/?controls=beginner&plan=v2loss&seed=7', { hz: 30 })
    const rs = await startFight(page, touch)
    await clock.to(rs.t + rs.introMs + 200)
    await bothHeadsInFrame(page, 'desktop V2 loss opening')
    const end = await waitEvent(page, clock, 'roundEnd', { since: rs.t, step: 200, maxMs: 90_000 })
    await rematchNow(page, clock, touch, end, B.resultLockMs)
    await clock.by(32)
    await bothHeadsInFrame(page, 'desktop V2 loss rematch')
  })
})
