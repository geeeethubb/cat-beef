// WebGL context loss (WEBGL_lose_context): the game pauses exactly like a visibility pause (sim clock stopped,
// pause screen), nothing reaches the round while the context is gone, a tap cannot resume a game it cannot draw,
// the restored context is recompiled behind the pause screen, and only the player's tap resumes; a context never
// given back turns the pause screen into a reload prompt whose tap reloads. Also: the frame loop sleeps while
// paused (one frame for the pause screen, then no rAF callbacks and no draws).
import type { Page } from '@playwright/test'
import { render } from '../src/tuning.ts'
import { test, expect, boot, startFight, firstChew, gameEvents, only, isPaused, hudScreen, simNow, renderInfo, viewport, waitUntil, type Touch } from './helpers.ts'

/** The game's WEBGL_lose_context extension: lose() and restore() (the events arrive as their own tasks). */
async function loseContext(page: Page, how: 'lose' | 'restore'): Promise<void> {
  await page.evaluate((h) => {
    const w = window as unknown as { __loseGl?: WEBGL_lose_context }
    if (!w.__loseGl) {
      const gl = (document.getElementById('view') as HTMLCanvasElement).getContext('webgl2')
      const ext = gl?.getExtension('WEBGL_lose_context')
      if (!ext) throw new Error('WEBGL_lose_context unavailable')
      w.__loseGl = ext
    }
    if (h === 'lose') w.__loseGl.loseContext()
    else w.__loseGl.restoreContext()
  }, how)
}

async function tapCentre(page: Page, touch: Touch): Promise<void> {
  const { width, height } = viewport(page)
  await touch.tap(Math.round(width / 2), Math.round(height * 0.45))
}

test.describe('WebGL context loss', () => {
  test.beforeEach(async ({ page, clock }) => {
    await boot(page, clock)
  })

  test('a lost context pauses on the sim clock; restore recompiles behind the pause screen; only a tap resumes', async ({ page, clock, touch }, testInfo) => {
    const chew = await firstChew(page, clock, await startFight(page, touch))
    const lostAt = chew.t + 120
    await clock.to(lostAt)
    const programsBefore = (await renderInfo(page)).programs
    expect(programsBefore, 'every program compiled before the title').toBeGreaterThan(5)

    await loseContext(page, 'lose')
    await expect.poll(() => isPaused(page), { message: 'a lost context pauses the game', timeout: 10_000 }).toBe(true)
    await page.clock.runFor(16)
    expect(await hudScreen(page)).toBe('paused')
    await expect(page.locator('.cbh-pause')).toBeVisible()
    expect((await renderInfo(page)).gl).toBe('lost')
    const frozenAt = await simNow(page)
    expect(frozenAt, 'paused where the context went').toBe(lostAt)
    await page.clock.runFor(3000)
    expect(await simNow(page), 'the sim clock stands still while the context is gone').toBe(frozenAt)
    expect(await gameEvents(page, { since: lostAt + 1 }), 'nothing reaches the round').toEqual([])

    // a resume tap cannot resume a game that cannot draw
    await tapCentre(page, touch)
    await page.clock.runFor(200)
    expect(await isPaused(page), 'still paused while the context is lost').toBe(true)

    await loseContext(page, 'restore')
    await waitUntil(page, clock, async () => (await renderInfo(page)).gl, (g) => g === 'ok', { step: 16, maxMs: 20_000, what: 'the restored context recompiled' })
    await page.clock.runFor(32)
    const restored = await renderInfo(page)
    testInfo.annotations.push({ type: 'programs', description: `before loss ${programsBefore}, after restore ${restored.programs}` })
    expect(restored.programs, 'every program recompiled behind the pause screen').toBeGreaterThanOrEqual(programsBefore)
    expect(restored.drawCalls, 'the restored frame is drawn behind the pause screen').toBeGreaterThan(0)
    expect(await isPaused(page), 'a restored context does not resume by itself').toBe(true)
    expect(await simNow(page)).toBe(frozenAt)

    await tapCentre(page, touch)
    await expect.poll(() => isPaused(page), { message: 'the resume tap resumes', timeout: 10_000 }).toBe(false)
    expect(await simNow(page), 'sim time resumes exactly where it paused').toBe(frozenAt)
    await clock.to(chew.tellStart + 20)
    const ev = await gameEvents(page, { since: chew.t })
    expect(only(ev, 'tellStart').map((e) => e.t), 'the chew keeps its schedule on the sim clock').toEqual([chew.tellStart])
    expect((await renderInfo(page)).programs, 'nothing compiles mid-round after the restore').toBe(restored.programs)
  })

  test('a context the browser never gives back: the pause screen asks for a reload, and its tap reloads', async ({ page, clock, touch }) => {
    const chew = await firstChew(page, clock, await startFight(page, touch))
    await clock.to(chew.t + 120)
    await loseContext(page, 'lose')
    await expect.poll(() => isPaused(page), { message: 'a lost context pauses the game', timeout: 10_000 }).toBe(true)
    const hit = page.locator('.cbh-pause .cbh-hit')
    await page.clock.runFor(render.contextGoneMs - 300)
    expect((await renderInfo(page)).gl, 'a few seconds: still waiting for the restore').toBe('lost')
    await expect(hit).toHaveAttribute('aria-label', 'Paused. Tap to resume')
    await page.clock.runFor(600)
    expect((await renderInfo(page)).gl).toBe('gone')
    await expect(hit).toHaveAttribute('aria-label', 'Graphics stopped. Tap to reload')
    await expect(page.locator('.cbh-pause__tap')).toHaveText('Tap to reload')
    await expect(page.locator('.cbh-pause')).toBeVisible()
    // the tap's click reloads the page: send it straight through CDP (the touch helper reads the page's input log
    // after each event, and the reload tears that page down)
    const cdp = await page.context().newCDPSession(page)
    const { width, height } = viewport(page)
    const at = { x: Math.round(width / 2), y: Math.round(height * 0.45), id: 0, radiusX: 3, radiusY: 3, force: 1 }
    const reloaded = page.waitForEvent('load')
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await reloaded
  })

  test('the frame loop sleeps while paused: one frame for the pause screen, then no callbacks and no draws', async ({ page, clock, touch }) => {
    const chew = await firstChew(page, clock, await startFight(page, touch))
    await clock.to(chew.t + 100)
    await page.keyboard.press('KeyP')
    expect(await isPaused(page)).toBe(true)
    await page.clock.runFor(48)
    expect(await hudScreen(page)).toBe('paused')
    const a = (await renderInfo(page)).pacing
    await page.clock.runFor(3000)
    const b = (await renderInfo(page)).pacing
    expect([b.rafs - a.rafs, b.drawn - a.drawn], 'no rAF callbacks and no draws in 3 s paused').toEqual([0, 0])
    // a control on the pause screen (here the mute key) wakes one frame that redraws the HUD, then it sleeps again
    const muted = (await renderInfo(page)).audio.muted
    await page.keyboard.press('KeyM')
    await page.clock.runFor(48)
    const e = (await renderInfo(page)).pacing
    expect((await renderInfo(page)).audio.muted).toBe(!muted)
    expect(e.rafs - b.rafs, 'the key woke the pause screen').toBeGreaterThanOrEqual(1)
    await page.clock.runFor(1000)
    expect((await renderInfo(page)).pacing.rafs, 'and it sleeps again').toBe(e.rafs)
    expect(await isPaused(page)).toBe(true)
    await page.keyboard.press('KeyP')
    expect(await isPaused(page)).toBe(false)
    const c = (await renderInfo(page)).pacing
    await page.clock.runFor(500)
    const d = (await renderInfo(page)).pacing
    expect(d.drawn - c.drawn, 'drawing again after resume').toBeGreaterThan(20)
  })
})
