#!/usr/bin/env node
// Screenshot and frame-sequence capture for visual review, using the installed Microsoft Edge via Playwright.
//
//   node tools/capture.mjs --url http://localhost:5173/ --out captures/combat.png
//   node tools/capture.mjs --url http://localhost:5173/lab/rig.html --out captures/rig.png --eval "window.__lab.set({pose:'tell'})"
//   node tools/capture.mjs --url http://localhost:5173/?capture=1 --frames 120 --frame-eval "window.__catbeef.seek(${i}*1000/60)" --outdir captures/seq
//
// Options: --w 390 --h 844 --dpr 2 --wait "<js truthy expr>" --eval "<js, may return a promise>" --delay <ms>
//          --frames <n> --frame-eval "<js using ${i}>" --outdir <dir> --video <file.mp4> --fps 60 --browser msedge|chrome
// Prints console errors and a JSON summary. Captures belong in captures/ (gitignored) or a scratch folder.
import { chromium } from '@playwright/test'
import { mkdirSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true'])
    return acc
  }, []),
)
const url = args.url ?? 'http://localhost:5173/'
const w = Number(args.w ?? 390)
const h = Number(args.h ?? 844)
const dpr = Number(args.dpr ?? 2)
const waitExpr = args.wait ?? '(window.__catbeef && window.__catbeef.ready) || (window.__lab && window.__lab.ready)'
const timeout = Number(args.timeout ?? 60000)

const browser = await chromium.launch({
  channel: args.browser ?? 'msedge',
  headless: args.headed ? false : true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--use-angle=d3d11', '--autoplay-policy=no-user-gesture-required'],
})
const context = await browser.newContext({
  viewport: { width: w, height: h },
  deviceScaleFactor: dpr,
  hasTouch: true,
  isMobile: true,
})
const page = await context.newPage()
const errors = []
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${m.type()}] ${m.text()}`)
  if (args.verbose) console.log(`[page ${m.type()}] ${m.text()}`)
})
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`))

const raf = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null)))))

await page.goto(url, { waitUntil: 'load', timeout })
await page.waitForFunction(waitExpr, null, { timeout })
let evalResult
if (args.eval) evalResult = await page.evaluate(`(async () => { return (${args.eval}) })()`)
if (args.delay) await page.waitForTimeout(Number(args.delay))
await raf()

const summary = { url, viewport: `${w}x${h}@${dpr}`, browser: browser.version(), files: [] }
try {
  summary.gl = await page.evaluate(() => {
    const c = document.createElement('canvas').getContext('webgl2')
    const ext = c && c.getExtension('WEBGL_debug_renderer_info')
    return ext ? c.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown'
  })
  summary.info = await page.evaluate(() => (window.__catbeef?.info?.() ?? window.__lab?.info?.() ?? null))
  if (evalResult !== undefined) summary.eval = evalResult
} catch {}

if (args.frames) {
  const n = Number(args.frames)
  const outdir = resolve(args.outdir ?? 'captures/seq')
  mkdirSync(outdir, { recursive: true })
  const tpl = args['frame-eval'] ?? ''
  for (let i = 0; i < n; i++) {
    if (tpl) await page.evaluate(`(async () => { const i = ${i}; return (${tpl.replaceAll('${i}', String(i))}) })()`)
    await raf()
    const f = join(outdir, `frame_${String(i).padStart(4, '0')}.png`)
    await page.screenshot({ path: f })
    if (i === 0 || i === n - 1) summary.files.push(f)
  }
  if (args.video) {
    const fps = Number(args.fps ?? 60)
    const out = resolve(args.video)
    mkdirSync(dirname(out), { recursive: true })
    const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', join(outdir, 'frame_%04d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', out], { stdio: 'inherit' })
    if (r.status === 0 && existsSync(out)) summary.files.push(out)
    else summary.videoError = `ffmpeg exited ${r.status}`
  }
} else {
  const out = resolve(args.out ?? 'captures/shot.png')
  mkdirSync(dirname(out), { recursive: true })
  await page.screenshot({ path: out })
  summary.files.push(out)
}

summary.errors = errors
console.log(JSON.stringify(summary, null, 2))
await browser.close()
