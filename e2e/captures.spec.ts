// (h) Review captures of the deterministic capture round (?capture=1&plan=attract&seed=7, seek() only):
// idle, the bap bar, the landed bap, the guard, the blocked bap, the cheap shot, max tilt, tell, counter
// contact, recovery, result and the sleeper reveal, written to
// captures/playtest/<project>/<name>.png (git-ignored) for visual review. Each shot also proves the WebGL
// view rendered something (drawing-buffer luminance spread), so a blank renderer cannot pass.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { acting } from '../src/tuning.ts'
import {
  test,
  expect,
  boot,
  seekTo,
  settleHud,
  faces,
  hudData,
  roundState,
  renderInfo,
  installCaptureTools,
  gameEvents,
  only,
  captureDir,
  round1,
  type GameWindow,
} from './helpers.ts'

const CAPTURE = '/?capture=1&plan=attract&seed=7'

/**
 * Re-render the current instant and sample the WebGL drawing buffer in the same task (before it is
 * composited and cleared): luminance mean and standard deviation over a 24 x 48 grid. A blank, black or
 * single-colour renderer has a near-zero deviation; a screenshot alone would still be written for it.
 */
function canvasStats(page: import('@playwright/test').Page): Promise<{ mean: number; sd: number; n: number }> {
  return page.evaluate(() => {
    const cb = (window as unknown as GameWindow).__catbeef!
    cb.seek(cb.now()) // renders once without advancing time
    const canvas = document.getElementById('view') as HTMLCanvasElement
    const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as WebGLRenderingContext | null
    if (!gl) return { mean: 0, sd: 0, n: 0 }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    const W = gl.drawingBufferWidth
    const H = gl.drawingBufferHeight
    const px = new Uint8Array(4)
    const lum: number[] = []
    for (let j = 0; j < 48; j++) {
      for (let i = 0; i < 24; i++) {
        gl.readPixels(Math.floor(((i + 0.5) / 24) * W), Math.floor(((j + 0.5) / 48) * H), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
        lum.push(0.2126 * px[0]! + 0.7152 * px[1]! + 0.0722 * px[2]!)
      }
    }
    const mean = lum.reduce((a, b) => a + b, 0) / lum.length
    const sd = Math.sqrt(lum.reduce((a, b) => a + (b - mean) ** 2, 0) / lum.length)
    return { mean, sd, n: lum.length }
  })
}

test.describe('review captures (capture mode)', () => {
  test('idle, max tilt, tell, contact, recovery, result and sleeper shots', async ({ page, diag }, testInfo) => {
    test.setTimeout(120_000)
    await installCaptureTools(page)
    await boot(page, null, CAPTURE)
    // Pass 1: read the deterministic timeline with one quick seek.
    await page.evaluate(() => (window as unknown as GameWindow).__catbeef!.seek(9000))
    const ev = await gameEvents(page, { mode: null })
    const chew = only(ev, 'chewStart')[0]
    const tell = only(ev, 'tellStart')[0]
    const tap = only(ev, 'counterTap')[0]
    const end = only(ev, 'roundEnd')[0]
    const bar = only(ev, 'barOpen')[0]
    const hit = only(ev, 'bap').find((e) => e.outcome === 'hit')
    const blocked = only(ev, 'bap').find((e) => e.outcome === 'blocked')
    const guard = only(ev, 'guardUp')[0]
    const cheap = only(ev, 'cheapShot')[0]
    if (!chew || !tell || !tap || !end || !bar || !hit || !blocked || !guard || !cheap) throw new Error(`capture round incomplete: ${ev.map((e) => e.type).join(' ')}`)
    const contact = acting.slap.contactMs
    const shots: Array<{ name: string; t: number }> = [
      { name: 'idle', t: chew.t + 250 },
      { name: 'bap-bar', t: bar.t + 330 },
      { name: 'bap-hit', t: hit.t + contact + 30 },
      { name: 'guard', t: guard.t + 400 },
      { name: 'bap-blocked', t: blocked.t + contact + 30 },
      { name: 'cheap-shot', t: cheap.t + 60 },
      { name: 'max-tilt', t: tell.t - 30 },
      { name: 'tell', t: tell.t + 200 },
      { name: 'contact', t: tap.t + 110 },
      { name: 'recovery', t: tap.t + 110 + 420 },
      { name: 'result', t: end.t + 2600 },
    ].sort((a, b) => a.t - b.t)

    // Pass 2: a fresh page stepped frame by frame, HUD animations posed at sim time.
    await page.reload({ waitUntil: 'load' })
    await boot(page, null, CAPTURE)
    const dir = captureDir(testInfo)
    const index: Array<Record<string, unknown>> = []
    const shoot = async (name: string, t: number): Promise<void> => {
      await seekTo(page, t)
      await settleHud(page)
      const file = join(dir, `${name}.png`)
      await page.screenshot({ path: file })
      const px = await canvasStats(page)
      expect(px.n, `${name}: drawing buffer sampled`).toBeGreaterThan(0)
      expect(px.sd, `${name}: the 3D view is not blank (luminance sd ${round1(px.sd)}, mean ${round1(px.mean)})`).toBeGreaterThan(10)
      expect(px.mean, `${name}: the 3D view is not black`).toBeGreaterThan(8)
      const f = await faces(page)
      const d = await hudData(page)
      const s = await roundState(page)
      index.push({
        name,
        t: round1(t),
        file,
        phase: s.phase,
        hud: { screen: d.screen, prompt: d.prompt, outcome: d.outcome, phase: d.phase },
        canvas: { lumMean: round1(px.mean), lumSd: round1(px.sd) },
        mango: { x: round1(f.mango.x), y: round1(f.mango.y), inFront: f.mango.inFront },
        cash: { x: round1(f.cash.x), y: round1(f.cash.y), inFront: f.cash.inFront },
      })
    }
    for (const s of shots) await shoot(s.name, s.t)

    // Sleeper reveal (when the round has one): step until the HUD switches, then let it land.
    if (end.sleeper) {
      let t = end.t + 2600
      while ((await hudData(page)).phase !== 'sleeper' && t < end.t + 9000) {
        t += 100
        await seekTo(page, t)
      }
      expect((await hudData(page)).phase, 'the sleeper reveal arrives on the result screen').toBe('sleeper')
      index.push({ name: 'sleeper-switch', t })
      await shoot('sleeper', t + 600)
    }
    const info = await renderInfo(page)
    const meta = { viewport: testInfo.project.name, url: CAPTURE, sleeper: end.sleeper, outcome: end.outcome, loaded: info.loaded, set: info.set, shots: index }
    writeFileSync(join(dir, 'captures.json'), JSON.stringify(meta, null, 2))
    await testInfo.attach('captures.json', { body: JSON.stringify(meta, null, 2), contentType: 'application/json' })
    testInfo.annotations.push({ type: 'captures', description: `${index.filter((s) => s.file).length} PNGs in ${dir} (cats: ${info.loaded.join(', ') || 'placeholder'}; set: ${info.set.length ? info.set.join(', ') : 'placeholder'})` })
    expect(index.filter((s) => s.file).length).toBe(shots.length + (end.sleeper ? 1 : 0))
    expect(diag.pageErrors).toEqual([])
  })
})
