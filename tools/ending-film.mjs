#!/usr/bin/env node
// Ending film (the V2 ending track's evidence): renders a stretch of a deterministic round frame by frame and encodes
// it with ffmpeg. `--view game` films the real game page in capture mode (HUD included, its animations posed at sim
// time like the review captures); `--view side` films the animation lab from a debug side view (the car shell hidden,
// only the hood sheet left, so every contact with it shows), following the cats along the car's length.
//
//   node tools/ending-film.mjs --base http://localhost:5382 --out captures/v2end/film --plan clean --seed 7 --sleeper 1
//   options: --view game|side  --from -1000 (ms from roundEnd)  --secs 15  --fps 30  --w 390 --h 844 --dpr 1.5
//            --side-x 2.4 (+: from Cash's side)  --side-y 1.12  --look-y 0.98  --look-z 0.3  --fov 30
//            --name <file stem>  (side: 844 x 390 unless --w/--h)
// Writes <out>/<name>.mp4 and keeps the frames in <out>/<name>/. Captures stay in captures/ (git-ignored).
import { chromium } from '@playwright/test'
import { mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] !== undefined && !/^--[a-z]/.test(all[i + 1]) ? all[i + 1] : 'true'])
    return acc
  }, []),
)
const base = args.base ?? 'http://localhost:5382'
const out = resolve(args.out ?? 'captures/v2end/film')
const plan = args.plan ?? 'clean'
const seed = Number(args.seed ?? 7)
const sleeper = args.sleeper ?? '0'
const view = args.view ?? 'game'
const from = Number(args.from ?? -1000)
const secs = Number(args.secs ?? 15)
const fps = Number(args.fps ?? 30)
// the side view is a landscape frame: the hood runs across it
const w = Number(args.w ?? (view === 'side' ? 844 : 390))
const h = Number(args.h ?? (view === 'side' ? 390 : 844))
const dpr = Number(args.dpr ?? 1.5)
const sideX = Number(args['side-x'] ?? 2.4)
const side = { x: sideX, y: Number(args['side-y'] ?? 1.12), lookY: Number(args['look-y'] ?? 0.98), lookZ: Number(args['look-z'] ?? 0.3), fov: Number(args.fov ?? 30) }
const name = args.name ?? `${plan}_s${seed}${sleeper === '1' ? '_sleeper' : ''}_${view}`
const frames = join(out, name)
rmSync(frames, { recursive: true, force: true })
mkdirSync(frames, { recursive: true })

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--use-angle=d3d11'] })
const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr, hasTouch: true, isMobile: true })
const page = await context.newPage()
const errors = []
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
page.on('pageerror', (e) => errors.push(String(e)))
// HUD animations: tag each with the sim time it started, so a frame can pose them at sim time (e2e/helpers.ts settleHud)
await page.addInitScript(() => {
  const proto = Element.prototype
  const original = proto.animate
  proto.animate = function (keyframes, options) {
    const a = original.call(this, keyframes, options)
    a.e2eSimT = window.__catbeef ? window.__catbeef.now() : Number.NaN
    return a
  }
})

const game = view === 'game'
const url = game ? `${base}/?capture=1&plan=${plan}&seed=${seed}&sleeper=${sleeper}` : `${base}/lab/anim.html?plan=${plan}&seed=${seed}&sleeper=${sleeper}&overlay=0&t=0&hold=60000`
await page.goto(url, { waitUntil: 'load' })
await page.waitForFunction(() => (window.__catbeef && window.__catbeef.ready) || (window.__lab && window.__lab.ready), null, { timeout: 60000 })

// the round end (60 Hz steps from the start, like live play)
const endT = await page.evaluate((game) => {
  const step = (t) => (game ? window.__catbeef.seek(t) : window.__lab.runTo(t))
  const ended = () => (game ? window.__catbeef.events() : window.__lab.events()).find((e) => e.type === 'roundEnd')
  for (let i = 1; i < 60 * 60; i++) {
    const t = (i * 1000) / 60
    step(t)
    const e = ended()
    if (e) return e.t
  }
  return null
}, game)
if (endT == null) {
  console.error('no roundEnd within 60 s')
  await browser.close()
  process.exit(1)
}
if (endT + from < 0) throw new Error('--from reaches before the round start')
// the game only steps forward: reload and step to the first frame
await page.goto(url, { waitUntil: 'load' })
await page.waitForFunction(() => (window.__catbeef && window.__catbeef.ready) || (window.__lab && window.__lab.ready), null, { timeout: 60000 })
if (!game) {
  // the shell letterboxes a portrait frame on a landscape screen: let the lab's canvas fill the viewport
  await page.addStyleTag({ content: '#frame { width: 100vw !important; }' })
  await page.evaluate(() => window.dispatchEvent(new Event('resize')))
  // debug side view: the shell hidden, a long lens just above the hood line, the hood's whole length across the frame
  await page.evaluate((side) => {
    const lab = window.__lab
    const cam = lab.camera
    const hidden = ['sedan_body', 'sedan_fender', 'sedan_front', 'sedan_glass', 'hood_shadow', 'sedan_wheels']
    lab.post(() => {
      for (const n of hidden) {
        const o = lab.scene.getObjectByName(n)
        if (o) o.visible = false
      }
      cam.position.set(side.x, side.y, side.lookZ)
      cam.fov = side.fov
      cam.lookAt(0, side.lookY, side.lookZ)
      cam.updateProjectionMatrix()
    })
  }, side)
}
const n = Math.round(secs * fps)
const t0 = endT + from
const t0Start = Date.now()
for (let i = 0; i < n; i++) {
  const t = t0 + (i * 1000) / fps
  await page.evaluate(
    ({ t, game }) => {
      if (game) {
        const cb = window.__catbeef
        const hz = 1000 / 60
        for (let s = cb.now() + hz; s < t - 1e-6; s += hz) cb.seek(s)
        cb.seek(t)
        const now = cb.now()
        for (const a of document.getAnimations()) {
          if (typeof a.e2eSimT === 'number' && Number.isFinite(a.e2eSimT)) {
            a.pause()
            a.currentTime = Math.max(0, now - a.e2eSimT)
          } else if (typeof CSSTransition !== 'undefined' && a instanceof CSSTransition) a.finish()
        }
      } else window.__lab.runTo(t)
    },
    { t, game },
  )
  await page.screenshot({ path: join(frames, `frame_${String(i).padStart(4, '0')}.png`) })
}
const mp4 = join(out, `${name}.mp4`)
const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', join(frames, 'frame_%04d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', mp4], { stdio: 'inherit' })
console.log(JSON.stringify({ url, view, endT, from: t0, frames: n, fps, mp4: r.status === 0 ? mp4 : null, ms: Date.now() - t0Start, errors }))
await browser.close()
