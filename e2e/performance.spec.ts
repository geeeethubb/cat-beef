// (g) Frame pacing on the REAL clock: an attract-plan fight (?plan=attract) runs for about 8 s per viewport
// while a rAF wrapper records frame intervals and callback work. Numbers are labelled with PERF_LABEL:
// they come from headless Edge on a desktop GPU and say nothing about a phone.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  test,
  expect,
  boot,
  startFight,
  installMeter,
  renderInfo,
  gameEvents,
  only,
  hudScreen,
  gamePoint,
  inputLog,
  inputLogLength,
  percentile,
  round1,
  captureDir,
  PERF_LABEL,
  type GameWindow,
  type RenderInfo,
} from './helpers.ts'

const RUN_MS = 8000

test.describe('performance (real clock)', () => {
  test(`attract round frame pacing for ${RUN_MS / 1000} s — ${PERF_LABEL}`, async ({ page, touch, diag }, testInfo) => {
    test.setTimeout(90_000)
    await installMeter(page)
    await boot(page, null, '/?plan=attract&seed=7')
    await page.waitForTimeout(1500) // title attract loop: shaders compile, assets settle
    const rs = await startFight(page, touch)
    await page.evaluate(() => {
      const m = (window as unknown as GameWindow).__e2e!.meter!
      m.intervals = []
      m.at = []
      m.work = []
      m.longTasks = []
      m.on = true
    })
    const samples: Array<RenderInfo & { tMs: number }> = []
    const t0 = Date.now()
    while (Date.now() - t0 < RUN_MS) {
      await page.waitForTimeout(1000)
      samples.push({ ...(await renderInfo(page)), tMs: Date.now() - t0 })
    }
    const data = await page.evaluate(() => {
      const w = window as unknown as GameWindow
      const m = w.__e2e!.meter!
      m.on = false
      const gl = document.createElement('canvas').getContext('webgl2')
      const ext = gl?.getExtension('WEBGL_debug_renderer_info')
      const gpu = gl && ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : 'unknown'
      return {
        intervals: m.intervals.slice(),
        at: m.at.slice(),
        work: m.work.slice(),
        longTasks: m.longTasks.slice(),
        simOffset: performance.now() - w.__catbeef!.now(),
        gpu,
        dpr: devicePixelRatio,
        cores: navigator.hardwareConcurrency,
      }
    })
    const ev = await gameEvents(page, { since: rs.t })
    const iv = data.intervals
    // Where the five longest frames fell on the sim timeline (latest event at or before each).
    const worst = iv
      .map((d, i) => ({ d, sim: data.at[i]! - data.simOffset }))
      .sort((a, b) => b.d - a.d)
      .slice(0, 5)
      .map(({ d, sim }) => {
        const before = ev.filter((e) => e.t <= sim).pop()
        return { ms: round1(d), simMs: Math.round(sim - rs.t), after: before ? `${before.type}@${Math.round(before.t - rs.t)}` : 'roundStart' }
      })
    const last = samples[samples.length - 1]!
    const result = {
      label: PERF_LABEL,
      viewport: testInfo.project.name,
      url: '/?plan=attract&seed=7',
      runMs: RUN_MS,
      frames: iv.length,
      fps: round1((iv.length / iv.reduce((a, b) => a + b, 0)) * 1000),
      intervalMs: { p50: round1(percentile(iv, 50)), p95: round1(percentile(iv, 95)), p99: round1(percentile(iv, 99)), max: round1(Math.max(...iv)) },
      over20ms: iv.filter((d) => d > 20).length,
      over33ms: iv.filter((d) => d > 33.4).length,
      callbackWorkMs: { p50: round1(percentile(data.work, 50)), p95: round1(percentile(data.work, 95)), max: round1(Math.max(...data.work)) },
      longTasksMs: data.longTasks.map(round1),
      longestFrames: worst,
      render: {
        drawCalls: { min: Math.min(...samples.map((s) => s.drawCalls)), max: Math.max(...samples.map((s) => s.drawCalls)) },
        triangles: { min: Math.min(...samples.map((s) => s.triangles)), max: Math.max(...samples.map((s) => s.triangles)) },
        geometries: last.geometries,
        textures: last.textures,
        pixelRatio: last.pixelRatio,
        drawingBuffer: `${last.width}x${last.height}`,
        renderScale: samples.map((s) => s.renderScale),
        loaded: last.loaded,
        set: last.set,
      },
      phases: samples.map((s) => `${Math.round(s.tMs / 100) / 10}s:${s.phase}`),
      gpu: data.gpu,
      devicePixelRatio: data.dpr,
      cores: data.cores,
    }
    const dir = captureDir(testInfo)
    writeFileSync(join(dir, 'perf.json'), JSON.stringify(result, null, 2))
    await testInfo.attach('perf.json', { body: JSON.stringify(result, null, 2), contentType: 'application/json' })
    testInfo.annotations.push({
      type: PERF_LABEL,
      description:
        `${result.frames} frames, ${result.fps} fps; rAF interval p50 ${result.intervalMs.p50} / p95 ${result.intervalMs.p95} / p99 ${result.intervalMs.p99} / max ${result.intervalMs.max} ms; ` +
        `>20 ms ${result.over20ms}, >33 ms ${result.over33ms}; callback p95 ${result.callbackWorkMs.p95} max ${result.callbackWorkMs.max} ms; long tasks [${result.longTasksMs.join(', ')}]; ` +
        `draws ${result.render.drawCalls.min}-${result.render.drawCalls.max}, tris ${result.render.triangles.min}-${result.render.triangles.max}, pixelRatio ${result.render.pixelRatio}, buffer ${result.render.drawingBuffer}, renderScale ${[...new Set(result.render.renderScale)].join('/')}; ` +
        `longest frames ${worst.map((w) => `${w.ms} ms @${w.simMs} (after ${w.after})`).join(', ')}; GPU ${result.gpu}`,
    })

    // Sanity only (a desktop, not a phone): the loop ran, the round progressed, nothing threw.
    expect(iv.length, 'the frame loop kept running').toBeGreaterThan(RUN_MS / 50)
    expect(result.intervalMs.p50, 'median frame under 50 ms').toBeLessThan(50)
    expect(ev.some((e) => e.type === 'chewStart'), 'the round reached its first chew').toBe(true)
    expect(last.pixelRatio).toBeLessThanOrEqual(1.5)
    expect(diag.pageErrors).toEqual([])
  })

  test(`restart under one second on the real clock: rematch tap to fight screen and first chew — ${PERF_LABEL}`, async ({ page, touch, diag }, testInfo) => {
    // The fake-clock tests prove the rematch intro is 520 ms of sim time; this measures what a player sees on
    // the real clock: tap -> first frame showing the fight HUD, the frame hitches around it, and the first chew.
    test.setTimeout(90_000)
    await installMeter(page)
    await page.addInitScript(() => {
      // Page-side watcher: the rAF time of the first frame on which the fight HUD is up after `armed`.
      const w = window as unknown as GameWindow & { __restart?: { armed: boolean; fightFrame: number } }
      w.__restart = { armed: false, fightFrame: Number.NaN }
      const loop = (t: number): void => {
        const r = w.__restart!
        const cb = w.__catbeef
        if (r.armed && Number.isNaN(r.fightFrame) && cb?.ready && cb.mode() === 'fight' && document.querySelector<HTMLElement>('.cbh')?.dataset.screen === 'fight') r.fightFrame = t
        requestAnimationFrame(loop)
      }
      requestAnimationFrame(loop)
    })
    await boot(page, null, '/?plan=clean&seed=11')
    await page.waitForTimeout(1000)
    await startFight(page, touch)
    await expect.poll(() => hudScreen(page), { message: 'the KO result screen', timeout: 30_000 }).toBe('result')
    await page.waitForTimeout(3500) // sleeper reveal and plates: the player is idle on the result screen
    const end = only(await gameEvents(page), 'roundEnd').pop()!
    await page.evaluate(() => {
      const w = window as unknown as GameWindow & { __restart: { armed: boolean } }
      const m = w.__e2e!.meter!
      m.intervals = []
      m.at = []
      m.work = []
      m.longTasks = []
      m.on = true
      w.__restart.armed = true
    })
    const from = await inputLogLength(page)
    const p = gamePoint(page, 0.5, 0.33)
    await touch.tap(p.x, p.y)
    await expect.poll(() => page.evaluate(() => (window as unknown as { __restart: { fightFrame: number } }).__restart.fightFrame), { message: 'a frame shows the fight HUD', timeout: 10_000 }).not.toBeNaN()
    await page.waitForTimeout(1500)
    const down = (await inputLog(page, from)).find((r) => r.type === 'pointerdown')!
    const data = await page.evaluate(() => {
      const w = window as unknown as GameWindow & { __restart: { fightFrame: number } }
      const m = w.__e2e!.meter!
      m.on = false
      return { fightFrame: w.__restart.fightFrame, intervals: m.intervals.slice(), longTasks: m.longTasks.slice(), simOffset: performance.now() - w.__catbeef!.now() }
    })
    const ev = await gameEvents(page, { since: end.t })
    const rs = only(ev, 'roundStart')[0]
    const chew = only(ev, 'chewStart')[0]
    expect(rs, 'the tap rematched').toBeDefined()
    expect(chew, 'the new round reached its first chew').toBeDefined()
    const toFightFrameMs = round1(data.fightFrame - down.ts)
    const toChewMs = round1(chew!.t + data.simOffset - down.ts)
    const result = {
      label: PERF_LABEL,
      viewport: testInfo.project.name,
      tapToFightFrameMs: toFightFrameMs,
      tapToFirstChewMs: toChewMs,
      rematchIntroMs: rs!.introMs,
      maxFrameMs: round1(Math.max(...data.intervals)),
      over33ms: data.intervals.filter((d) => d > 33.4).length,
      longTasksMs: data.longTasks.map(round1),
    }
    const dir = captureDir(testInfo)
    writeFileSync(join(dir, 'restart.json'), JSON.stringify(result, null, 2))
    testInfo.annotations.push({
      type: PERF_LABEL,
      description: `rematch tap -> fight HUD frame ${toFightFrameMs} ms, -> first chew ${toChewMs} ms (intro ${rs!.introMs} ms); max frame ${result.maxFrameMs} ms, ${result.over33ms} frames > 33 ms, long tasks [${result.longTasksMs.join(', ')}] in the 1.5 s after the tap`,
    })
    expect(toFightFrameMs, 'the fight screen is up within 250 ms of the tap').toBeLessThan(250)
    expect(toChewMs, 'restart under one second: the first chew starts < 1000 ms after the tap').toBeLessThan(1000)
    expect(diag.pageErrors).toEqual([])
  })
})
