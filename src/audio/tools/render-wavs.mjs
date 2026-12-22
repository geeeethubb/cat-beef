#!/usr/bin/env node
// Audio self-test (Node script, not bundled): renders every cue through the real engine in an
// OfflineAudioContext inside headless Microsoft Edge (lab/audio.html → window.__lab), writes WAVs and
// ffmpeg spectrograms to captures/audio/, and prints peak dBFS / loudness per cue.
//
//   node src/audio/tools/render-wavs.mjs                       # everything
//   node src/audio/tools/render-wavs.mjs --only lawu-chew,slap # a subset
//   options: --url http://localhost:5173/lab/audio.html --out captures/audio --no-spec --zoom 8000 --synth
//
// Fails (exit 1) when any render peaks above −1 dBFS or the page logs errors.
import { chromium } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true'])
    return acc
  }, []),
)
const url = args.url ?? 'http://localhost:5173/lab/audio.html'
const outDir = resolve(args.out ?? 'captures/audio')
const only = args.only ? new Set(String(args.only).split(',')) : null
const spec = args['no-spec'] !== 'true'
const zoomHz = Number(args.zoom ?? 8000)
const ZOOM = new Set(['lawu-chew', 'lawu-chew-street', 'lawu-chew-short', 'lawu-chew-long', 'lawu', 'lawu-la-soft', 'lawu-la-hot', 'lawu-wu-soft', 'lawu-wu-hot', 'lawuMango', 'cashReact', 'cashReact-mek', 'cashReact-mrr', 'cashReact-mrrow', 'mangoHurt', 'growl', 'spectatorOoh', 'exchange-demo', 'catHiss', 'catSpit', 'catSpit-mango', 'catGrumble', 'catGrumble-cash', 'catPurr', 'catStartle', 'catStartle-cash'])
mkdirSync(outDir, { recursive: true })

const browser = await chromium.launch({ channel: args.browser ?? 'msedge', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
const page = await browser.newPage()
const errors = []
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${m.type()}] ${m.text()}`)
})
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`))
await page.goto(url, { waitUntil: 'load', timeout: 60000 })
await page.waitForFunction(() => window.__lab && window.__lab.ready && Array.isArray(window.__lab.jobs), null, { timeout: 60000 })
// the recorded voices (renders wait for them anyway); --synth renders the synthesized fallback voices instead
const bank = await page.evaluate((synth) => {
  if (synth) window.__lab.samples.enable(false)
  return window.__lab.samples.load()
}, args.synth === 'true')
console.log(`voice bank: ${bank.state}${bank.state === 'ready' ? ` (${Math.round(bank.totalMs)} ms, ${bank.bytes} bytes, codec delay ${bank.delayMs.toFixed(2)} ms)` : ''}${args.synth === 'true' ? ', switched off (--synth)' : ''}`)
const jobs = (await page.evaluate(() => window.__lab.jobs)).filter((f) => !only || only.has(f))
if (!only || only.has('exchange-demo')) jobs.push('exchange-demo')

const ffmpeg = (a) => spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...a], { stdio: 'inherit' }).status === 0
const rows = []
for (const file of jobs) {
  const t0 = Date.now()
  const r = await page.evaluate(
    (f) => (f === 'exchange-demo' ? window.__lab.renderCue('exchange-demo') : window.__lab.renderJob(f)),
    file,
  )
  const wav = join(outDir, `${file}.wav`)
  writeFileSync(wav, Buffer.from(r.wav, 'base64'))
  if (spec) {
    ffmpeg(['-i', wav, '-lavfi', 'showspectrumpic=s=900x320:legend=1', join(outDir, `${file}.png`)])
    if (ZOOM.has(file)) ffmpeg(['-i', wav, '-lavfi', `showspectrumpic=s=900x320:legend=1:stop=${zoomHz}`, join(outDir, `${file}-zoom.png`)])
  }
  rows.push({ file, peakDb: +r.peakDb.toFixed(2), loudDb: +r.loudDb.toFixed(1), phoneDb: +r.phoneDb.toFixed(1), durationMs: Math.round(r.durationMs), activeMs: Math.round(r.activeMs), renderMs: Date.now() - t0, ...(r.marks ? { marks: r.marks } : {}) })
  process.stdout.write(`${file.padEnd(22)} peak ${r.peakDb.toFixed(2).padStart(7)} dBFS  loud ${r.loudDb.toFixed(1).padStart(6)} dB  phone ${r.phoneDb.toFixed(1).padStart(6)} dB  active ${String(Math.round(r.activeMs)).padStart(5)} ms\n`)
}
await browser.close()
writeFileSync(join(outDir, 'summary.json'), JSON.stringify({ url, rows, errors }, null, 2))
const hot = rows.filter((r) => r.peakDb > -1)
if (errors.length) console.log(`page errors:\n${errors.join('\n')}`)
if (hot.length) console.log(`PEAK > -1 dBFS: ${hot.map((r) => `${r.file} (${r.peakDb})`).join(', ')}`)
console.log(`${rows.length} renders → ${outDir}`)
process.exit(hot.length || errors.length ? 1 : 0)
