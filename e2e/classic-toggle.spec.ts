// Switching to Classic must leave the top controls on screen and clickable, and switching back must
// not need a reload: Classic used to hide the pause button, so a phone player could not reach the toggle.
import { test, expect, boot, startFight, isPaused } from './helpers.ts'

async function seen(page: Parameters<typeof boot>[0], sel: string, what: string) {
  await expect
    .poll(
      async () =>
        page.evaluate((sel) => {
          const el = document.querySelector(sel)
          if (!el) return false
          const r = el.getBoundingClientRect()
          let o = 1
          for (let e: Element | null = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity)
          return r.width >= 1 && r.height >= 1 && getComputedStyle(el).visibility === 'visible' && o >= 0.05
        }, sel),
      { message: what, timeout: 8000, intervals: [20, 50, 100] },
    )
    .toBe(true)
  const box = await page.locator(sel).boundingBox()
  expect(box, `${what} box`).not.toBeNull()
  return box!
}

test.describe('Classic / Beginner toggle stays reachable', () => {
  test('Default → Classic → Default without a reload, top buttons stay visible', async ({ page, clock, touch }) => {
    test.setTimeout(90_000)
    await boot(page, clock, '/?controls=beginner&seed=7')
    expect(await page.evaluate(() => (window as unknown as { __catbeef: { controls(): string } }).__catbeef.controls())).toBe('beginner')
    const classic = await seen(page, '.cbh-toggle--classic', 'Classic toggle on the Beginner title')
    await touch.tap(classic.x + classic.width / 2, classic.y + classic.height / 2)
    await clock.by(48)
    await expect.poll(() => page.evaluate(() => (window as unknown as { __catbeef: { controls(): string } }).__catbeef.controls()), { timeout: 5000 }).toBe('classic')
    expect(await page.evaluate(() => (window as unknown as { __catbeef: { ready: boolean } }).__catbeef.ready), 'the page did not reload').toBe(true)
    await expect(page.locator('.cbh')).toHaveAttribute('data-controls', 'classic')
    for (const sel of ['.cbh-toggle--classic', '.cbh-toggle--sound', '.cbh-toggle--motion', '.cbh-toggle--hand']) {
      await seen(page, sel, `${sel} stays visible in Classic`)
    }
    await startFight(page, touch)
    await clock.by(400)
    const pause = await seen(page, '.cbh-v2pause', 'Classic fight still shows the pause button')
    await touch.tap(pause.x + pause.width / 2, pause.y + pause.height / 2)
    await expect.poll(() => isPaused(page), { timeout: 5000 }).toBe(true)
    await page.clock.runFor(48)
    const pausedClassic = await seen(page, '.cbh-toggle--classic', 'Classic toggle on the pause screen')
    await touch.tap(pausedClassic.x + pausedClassic.width / 2, pausedClassic.y + pausedClassic.height / 2)
    await clock.by(48)
    await expect.poll(() => page.evaluate(() => (window as unknown as { __catbeef: { controls(): string } }).__catbeef.controls()), { timeout: 5000 }).toBe('beginner')
    expect(await page.evaluate(() => (window as unknown as { __catbeef: { hudScreen(): string } }).__catbeef.hudScreen())).toBe('title')
    await seen(page, '.cbh-toggle--classic', 'Beginner title still shows the mode toggle')
    await seen(page, '.cbh-toggle--help', 'Help returns with Beginner')
  })
})
