// (a) Boot: clean console, phone emulation really applied, title screen, a real touch tap starts the fight,
// the clock reads 0:20 and then actually counts down once the first chew starts.
import { test, expect, boot, startFight, firstChew, hudScreen, gameMode, renderInfo, gameEvents, only, viewport } from './helpers.ts'

test.describe('boot', () => {
  test('title screen, touch tap starts a fight with a 0:20 clock that counts down, no console errors', async ({ page, clock, touch, diag, browser }, testInfo) => {
    await boot(page, clock)
    // The project's phone emulation is in effect inside the page (not only in the config).
    const env = await page.evaluate(() => ({
      maxTouchPoints: navigator.maxTouchPoints,
      coarse: matchMedia('(pointer: coarse)').matches,
      hoverNone: matchMedia('(hover: none)').matches,
      dpr: devicePixelRatio,
      touchEvents: 'ontouchstart' in window,
      portrait: matchMedia('(orientation: portrait)').matches,
      ua: navigator.userAgent,
    }))
    expect(env.maxTouchPoints, 'touch screen emulated').toBeGreaterThan(0)
    expect([env.coarse, env.hoverNone, env.touchEvents, env.portrait], 'coarse pointer, no hover, touch events, portrait').toEqual([true, true, true, true])
    expect(env.dpr, 'device scale factor').toBe(testInfo.project.use.deviceScaleFactor)
    testInfo.annotations.push({ type: 'engine', description: `${browser.browserType().name()} ${browser.version()} (channel ${String(testInfo.project.use.channel)}); UA ${env.ua}` })

    expect(await gameMode(page)).toBe('title')
    expect(await hudScreen(page)).toBe('title')
    await expect(page.locator('.cbh-title')).toBeVisible()
    await expect(page.locator('.cbh-title .cbh-hit')).toBeVisible()
    await expect(page.locator('.cbh-title__tap')).toContainText(/tap to fight/i)

    // The frame fills the phone viewport (portrait, no letterbox).
    const frame = await page.locator('#frame').boundingBox()
    const vp = viewport(page)
    expect(frame).not.toBeNull()
    expect(Math.round(frame!.width)).toBe(vp.width)
    expect(Math.round(frame!.height)).toBe(vp.height)

    const rs = await startFight(page, touch)
    expect(rs.introMs, 'first round uses the long intro').toBeGreaterThan(1000)
    expect(await gameMode(page)).toBe('fight')
    await page.clock.runFor(16) // one frame: the HUD switches screens on the next frame
    expect(await hudScreen(page)).toBe('fight')
    await expect(page.locator('.cbh-timer__t')).toHaveText('0:20')
    const fightStarts = only(await gameEvents(page), 'roundStart')
    expect(fightStarts).toHaveLength(1)

    // The 20 s clock starts at the first chew and visibly ticks: 0:20 until 1 s has gone, then 0:19.
    const chew = await firstChew(page, clock, rs)
    await clock.to(chew.t + 990)
    await expect(page.locator('.cbh-timer__t'), 'still 0:20 just before a second has passed').toHaveText('0:20')
    await clock.to(chew.t + 1016)
    await expect(page.locator('.cbh-timer__t'), 'the timer counts down').toHaveText('0:19')

    const info = await renderInfo(page)
    testInfo.annotations.push({
      type: 'boot',
      description: `viewport ${vp.width}x${vp.height}@${env.dpr}, pixelRatio ${info.pixelRatio}, drawing buffer ${info.width}x${info.height}, cats loaded [${info.loaded.join(', ')}], set [${info.set.join(', ')}]`,
    })
    expect(info.pixelRatio, 'pixel ratio capped at 1.5').toBeLessThanOrEqual(1.5)
    expect(diag.errors, diag.errors.join('\n')).toEqual([])
  })
})
