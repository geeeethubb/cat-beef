#!/usr/bin/env node
// Review pack: everything an independent reviewer needs to judge the ACTUAL build against the concept art.
//
//   node tools/review-pack.mjs --label cycle1 [--url http://localhost:5173/] [--seed 7] [--plan attract]
//                              [--no-video] [--no-audio] [--no-quarter] [--no-perf] [--no-cold]
//   node tools/review-pack.mjs --v2 --label v2cycle1 [--url ...] [--seed 7] [--no-video] [--no-perf] [--no-cold]
//
// --v2: the beginner duel (V2 controls). Stills come from several V2 capture plans (lesson, v2win, v2early, v2guard,
// v2double, v2big, v2loss, v2tie) with every HUD animation posed at its sim time: the lesson's steps, the quick
// slap, Cash's warning, the perfect duck, the double slap, an early duck, a swat that lands with its hint, the
// guard's shield and its clack, the double swat's two pulses and "One more!", the big slap, the win / loss / draw
// cards and the dodge-twice crown; round.mp4 is plan v2win; perf.json the same real-time runs on plan v2win.
//
// Writes captures/review/<label>/ (gitignored):
//   events.json            round event log (deterministic: seeded bot plan, fixed 60 Hz sim steps)
//   beats/NN_<beat>.png    phone-size stills of every major action, with the real HUD (settled: 450 ms wall-clock per still)
//   beats_sheet.png        all beats tiled
//   compare/<art>.png      concept frame | game frame, same size, side by side
//   compare_sheet.png      all comparisons tiled
//   round.mp4              the whole round at 30 fps, 1x, real HUD, with its soundtrack (rendered offline
//                          from the director's logged audio calls; --no-audio for a silent file)
//   round.wav              that soundtrack (48 kHz stereo, master limiter on)
//   counters_quarter.mp4   the dodge -> counters -> finisher exchange at 0.25x (60 fps)
//   perf.json              real-time runs: frame-time percentiles, draw calls, triangles, render scale for a warm
//                          window 2.5-8.5 s after the tap, plus firstRound / firstRound4x: a cold first round in
//                          a fresh browser from the title tap, at 1x and 4x CPU throttling, with its long frames
//   README.md              index with times and what each file shows
import { chromium } from '@playwright/test'
import { mkdirSync, writeFileSync, rmSync, existsSync, readdirSync, copyFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const argv = process.argv.slice(2)
const opt = (k, d) => {
  const i = argv.indexOf(`--${k}`)
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d
}
const flag = (k) => argv.includes(`--${k}`)
const label = opt('label', 'review')
const base = opt('url', 'http://localhost:5173/')
const seed = opt('seed', '7')
const plan = opt('plan', 'attract')
const W = Number(opt('w', 390))
const H = Number(opt('h', 844))
const DPR = Number(opt('dpr', 1.5))
const out = resolve('captures/review', label)
rmSync(out, { recursive: true, force: true })
mkdirSync(join(out, 'beats'), { recursive: true })
mkdirSync(join(out, 'compare'), { recursive: true })

/** Tile every PNG of a folder (sorted) into one sheet (ffmpeg on Windows has no glob input). */
function tile(dir, file, cols, rows, scale) {
  const tmp = join(out, '_tile')
  rmSync(tmp, { recursive: true, force: true })
  mkdirSync(tmp)
  const files = readdirSync(dir).filter((f) => f.endsWith('.png')).sort()
  files.forEach((f, i) => copyFileSync(join(dir, f), join(tmp, `t_${String(i).padStart(3, '0')}.png`)))
  const ok = files.length > 0 && ff(['-i', join(tmp, 't_%03d.png'), '-vf', `${scale},tile=${cols}x${rows}:padding=4`, '-frames:v', '1', file])
  rmSync(tmp, { recursive: true, force: true })
  return ok
}

const ff = (args) => {
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' })
  if (r.status !== 0) console.error('ffmpeg failed:', args.join(' '))
  return r.status === 0
}

/**
 * R2-13: every exported soundtrack, the WAV and the MP4's AAC, stays under TP_CEIL_DB true peak. The engine's master
 * limiter is sample-peak only, and the cycle 1 gameplay clip measured -1.1 dBTP (ebur128). alimiter runs at 4x
 * (192 kHz), where its sample peaks track the true peak, with lookahead compensated (latency=1: no shift against the
 * picture) and no auto-gain (level=0: only the peaks change). The ceiling sits a margin under the target: the
 * resample back to 48 kHz and the AAC encode overshoot it a little.
 */
const TP_CEIL_DB = -1.5
const tpFilter = (marginDb) => `aresample=192000,alimiter=limit=${(10 ** ((TP_CEIL_DB - marginDb) / 20)).toFixed(4)}:attack=1:release=80:level=0:latency=1,aresample=48000`
/** Limit a WAV in place (16-bit PCM, 48 kHz, its channels kept). */
function limitWav(wav) {
  const tmp = wav.replace(/\.wav$/, '.tp.wav')
  const ok = ff(['-i', wav, '-af', tpFilter(0.3), '-c:a', 'pcm_s16le', tmp])
  if (ok) {
    copyFileSync(tmp, wav)
    rmSync(tmp, { force: true })
  }
  return ok
}

const browser = await chromium.launch({
  channel: 'msedge',
  headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--use-angle=d3d11', '--autoplay-policy=no-user-gesture-required'],
})
const errors = []
async function open(url, dpr = DPR) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: dpr, hasTouch: true, isMobile: true })
  const page = await ctx.newPage()
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`[${url}] ${m.text()}`)
  })
  page.on('pageerror', (e) => errors.push(`[${url}] pageerror ${e.message}`))
  await page.goto(url, { waitUntil: 'load', timeout: 90000 })
  await page.waitForFunction('window.__catbeef && window.__catbeef.ready', null, { timeout: 90000 })
  return { ctx, page }
}
const raf = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null)))))
const capUrl = `${base}?capture=1&plan=${plan}&seed=${seed}`
if (flag('v2')) {
  await v2Pack()
  process.exit(0)
}

// ── pass 1: event log ─────────────────────────────────────────────────────
let events
{
  const { ctx, page } = await open(capUrl, 1)
  events = await page.evaluate(() => {
    window.__catbeef.seek(16000)
    return window.__catbeef.events().map((e) => ({ ...e }))
  })
  await ctx.close()
}
writeFileSync(join(out, 'events.json'), JSON.stringify(events, null, 1))
const first = (type, pred = () => true) => events.find((e) => e.type === type && pred(e))
const end = first('roundEnd')
const endT = end ? end.t : 12000
/** An event's time plus `dt`, or NaN when the plan has no such event (that beat is skipped). */
const at = (e, dt) => (e ? e.t + dt : Number.NaN)

// ── beats ────────────────────────────────────────────────────────────────
const beatDefs = [
  ['intro', () => 700],
  ['chew', () => (first('chewStart')?.t ?? 1400) + 420],
  ['growl', () => (first('growl')?.t ?? 1500) + 300],
  ['charged', () => (first('charged')?.t ?? 1900) + 90],
  ['tell', () => (first('tellStart')?.t ?? 3200) + 200],
  ['struck', () => (first('struck')?.t ?? 3700) + 20],
  // the proactive attack (GAME.md rules 1-2), only when the plan plays it: the RELEASE TO BAP bar with its marker in
  // the gold zone (concept 12), a landed bap's contact, a blocked bap, Cash's cheap shot and his raised guard
  ['bapBar', () => at(first('barOpen'), 330)],
  ['bapHit', () => at(first('bap', (e) => e.outcome === 'hit'), 110)],
  ['bapBlocked', () => at(first('bap', (e) => e.outcome === 'blocked'), 110)],
  ['cheapShot', () => at(first('cheapShot'), 60)],
  ['guardUp', () => at(first('guardUp'), 160)],
  ['dodge', () => (first('dodge')?.t ?? 6300) + 70],
  ['counter1', () => (first('counterTap', (e) => e.n === 1)?.t ?? 6370) + 125],
  ['counter2', () => (first('counterTap', (e) => e.n === 2)?.t ?? 6530) + 125],
  ['finisherWindup', () => (first('finisherRelease')?.t ?? 7240) - 120],
  ['finisherHit', () => (first('finisherRelease')?.t ?? 7240) + 100],
  ['koHit', () => endT + 210],
  ['launch', () => endT + 420],
  ['boxes', () => endT + 1700],
  ['victory', () => endT + 2600],
  ['sleeper', () => endT + 4400],
  ['result', () => endT + 6000],
]
  .map(([name, f]) => [name, Math.round(f())])
  .filter(([, t]) => Number.isFinite(t))
beatDefs.sort((a, b) => a[1] - b[1])
{
  const { ctx, page } = await open(capUrl)
  let i = 0
  for (const [name, t] of beatDefs) {
    await page.evaluate((ms) => window.__catbeef.seek(ms), t)
    await raf(page)
    // HUD cross-fades are CSS/WAAPI on wall-clock time: let them finish so a still shows the settled HUD for t
    await page.waitForTimeout(450)
    await page.screenshot({ path: join(out, 'beats', `${String(i).padStart(2, '0')}_${name}.png`) })
    i++
  }
  await ctx.close()
}
tile(join(out, 'beats'), join(out, 'beats_sheet.png'), 9, Math.ceil(beatDefs.length / 9), `scale=${W}:-2`)

// ── concept vs game ──────────────────────────────────────────────────────
const pairs = [
  ['01-the-tell', 'tell'],
  ['03-hold-to-growl', 'growl'],
  ['04-perfect-dodge', 'dodge'],
  ['05-double-counter', 'counter2'],
  ['06-beef-settled', 'koHit'],
  ['07-hood-stolen', 'sleeper'],
  ['02-turf-war', 'intro'],
  ['12-release-to-bap', 'bapBar'],
  ['08-pick-your-cat', 'victory'],
]
const beatFile = (name) => {
  const i = beatDefs.findIndex((b) => b[0] === name)
  return join(out, 'beats', `${String(i).padStart(2, '0')}_${name}.png`)
}
for (const [art, beat] of pairs) {
  const f = beatFile(beat)
  if (!existsSync(f)) continue
  ff(['-i', resolve('art', `${art}.png`), '-i', f, '-filter_complex', `[0]scale=-2:${H * 1.5}[a];[1]scale=-2:${H * 1.5}[b];[a][b]hstack`, join(out, 'compare', `${art}.png`)])
}
tile(join(out, 'compare'), join(out, 'compare_sheet.png'), 3, Math.ceil(pairs.length / 3), 'scale=-2:900')

// ── recordings ───────────────────────────────────────────────────────────
async function record(file, from, to, fps, simHzPerFrame, withAudio = false, url = capUrl) {
  const dir = join(out, `_frames_${file}`)
  mkdirSync(dir, { recursive: true })
  const { ctx, page } = await open(url, 1)
  const step = 1000 / simHzPerFrame
  let i = 0
  for (let t = from; t <= to; t += step) {
    await page.evaluate((ms) => window.__catbeef.seek(ms), t)
    await raf(page)
    await page.screenshot({ path: join(dir, `f_${String(i).padStart(5, '0')}.png`) })
    i++
  }
  // Soundtrack: the director's audio calls were logged during the seeks; the page renders them
  // offline through the real engine (src/audio/record.ts). Only meaningful at 1x.
  let wav = null
  if (withAudio) {
    const b64 = await page.evaluate(
      ([a, b]) => (typeof window.__catbeef.renderAudio === 'function' ? window.__catbeef.renderAudio(a, b) : null),
      [from, from + i * step],
    )
    if (b64) {
      wav = join(out, file.replace(/\.mp4$/, '.wav'))
      writeFileSync(wav, Buffer.from(b64, 'base64'))
      limitWav(wav)
    } else console.error('no soundtrack: this build has no __catbeef.renderAudio')
  }
  await ctx.close()
  const audioIn = wav ? ['-i', wav] : []
  // the mux limits again, harder (the AAC encode's overshoot): its output measured, not assumed (R2-13)
  const audioOut = wav ? ['-af', tpFilter(0.8), '-c:a', 'aac', '-b:a', '160k', '-shortest'] : []
  ff(['-framerate', String(fps), '-i', join(dir, 'f_%05d.png'), ...audioIn, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', ...audioOut, join(out, file)])
  rmSync(dir, { recursive: true, force: true })
  return i
}
const rec = {}
if (!flag('no-video')) rec.round = await record('round.mp4', 0, endT + 7000, 30, 30, !flag('no-audio'))
if (!flag('no-quarter')) {
  const a = (first('dodge')?.t ?? 6300) - 150
  const b = (first('finisherRelease')?.t ?? a + 1100) + 450
  rec.quarter = await record('counters_quarter.mp4', a, b, 60, 240)
}

// ── performance (real time, headless Edge on this machine's GPU) ─────────
let perf = null
if (!flag('no-perf')) {
  const { ctx, page } = await open(`${base}?plan=${plan}&seed=${seed}&autostart=1`, Math.min(DPR, 2))
  perf = await page.evaluate(async () => {
    const cb = window.__catbeef
    // start the duel the way a player would: one tap on the title
    const frame = document.querySelector('#frame') || document.body
    const r = frame.getBoundingClientRect()
    const ev = (type) => new PointerEvent(type, { pointerId: 1, pointerType: 'touch', clientX: r.width / 2, clientY: r.height * 0.6, bubbles: true, isPrimary: true })
    const target = document.elementFromPoint(r.width / 2, r.height * 0.6) || frame
    target.dispatchEvent(ev('pointerdown'))
    target.dispatchEvent(ev('pointerup'))
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.width / 2, clientY: r.height * 0.6 }))
    await new Promise((res) => setTimeout(res, 2500))
    const ft = []
    let last = performance.now()
    await new Promise((res) => {
      const t0 = last
      const loop = (now) => {
        ft.push(now - last)
        last = now
        if (now - t0 < 6000) requestAnimationFrame(loop)
        else res(null)
      }
      requestAnimationFrame(loop)
    })
    ft.sort((a, b) => a - b)
    const pct = (p) => +ft[Math.min(ft.length - 1, Math.floor(p * ft.length))].toFixed(2)
    return { frames: ft.length, p50: pct(0.5), p95: pct(0.95), p99: pct(0.99), max: +ft[ft.length - 1].toFixed(2), over20ms: ft.filter((x) => x > 20).length, info: cb.info ? cb.info() : null, mode: cb.mode ? cb.mode() : null }
  })
  await ctx.close()
  // The run above reuses the browser that already rendered every beat (warm caches, the intro and first growl
  // skipped). A player's first round is cold: a fresh browser, a real tap on the title and every HUD element's
  // first display. Measure that too, at full speed and under 4x CPU throttling as a stand-in for a phone.
  if (!flag('no-cold')) {
    perf.firstRound = await coldRound(1)
    perf.firstRound4x = await coldRound(4)
  }
  writeFileSync(join(out, 'perf.json'), JSON.stringify(perf, null, 1))
}
await browser.close()

/** One cold first round in a fresh browser: frame times from the title tap to 10 s after it. */
async function coldRound(rate, runPlan = plan) {
  const b = await chromium.launch({
    channel: 'msedge',
    headless: true,
    args: ['--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--use-angle=d3d11', '--autoplay-policy=no-user-gesture-required'],
  })
  try {
    const ctx = await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: Math.min(DPR, 2), hasTouch: true, isMobile: true })
    const page = await ctx.newPage()
    await page.goto(`${base}?plan=${runPlan}&seed=${seed}`, { waitUntil: 'load', timeout: 120000 })
    await page.waitForFunction('window.__catbeef && window.__catbeef.ready && window.__catbeef.info().loaded', null, { timeout: 120000 })
    await page.waitForTimeout(1000) // a second on the title, as a player would
    if (rate > 1) await (await ctx.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate })
    await page.evaluate(() => {
      const w = window
      w.__ft = []
      let last = performance.now()
      const loop = (now) => {
        w.__ft.push([now, now - last])
        last = now
        requestAnimationFrame(loop)
      }
      requestAnimationFrame(loop)
    })
    const tapAt = await page.evaluate(() => performance.now())
    await page.touchscreen.tap(W / 2, H * 0.6)
    await page.waitForTimeout(10000 * Math.max(1, rate / 2)) // throttled runs fall behind wall clock
    const r = await page.evaluate((t0) => {
      const ft = window.__ft.filter(([now]) => now > t0 && now - t0 <= 10000)
      const d = ft.map(([, dt]) => dt).sort((x, y) => x - y)
      const pct = (p) => +d[Math.min(d.length - 1, Math.floor(p * d.length))].toFixed(1)
      const long = ft.filter(([, dt]) => dt > 50).map(([now, dt]) => [Math.round(now - t0), +dt.toFixed(1)])
      return { frames: d.length, p50: pct(0.5), p95: pct(0.95), p99: pct(0.99), max: +d[d.length - 1].toFixed(1), over50ms: long.length, msInLongFrames: Math.round(long.reduce((s, [, dt]) => s + dt, 0)), longFrames: long.slice(0, 20), mode: window.__catbeef.mode ? window.__catbeef.mode() : null }
    }, tapAt)
    return { cpuThrottle: rate, windowMs: '0-10000 after the title tap, fresh browser', ...r }
  } finally {
    await b.close()
  }
}

const readme = [
  `# Review pack: ${label}`,
  '',
  `Build: ${capUrl} (deterministic: seeded bot plan "${plan}", seed ${seed}, fixed 60 Hz sim steps). Viewport ${W}x${H} @${DPR}.`,
  '',
  '## Beats (beats/, beats_sheet.png)',
  ...beatDefs.map(([n, t], i) => `- ${String(i).padStart(2, '0')}_${n}.png at t=${t} ms`),
  '',
  '## Concept vs game (compare/, compare_sheet.png): left = concept art, right = actual game',
  ...pairs.map(([a, b]) => `- ${a}.png vs beat "${b}"`),
  '',
  '## Recordings',
  rec.round
    ? `- round.mp4: whole round, 30 fps 1x, ${rec.round} frames, ${existsSync(join(out, 'round.wav')) ? 'with its soundtrack (round.wav: rendered offline from the logged audio calls)' : 'silent'}`
    : '- round.mp4: skipped',
  rec.quarter ? `- counters_quarter.mp4: dodge to finisher at 0.25x, ${rec.quarter} frames` : '- counters_quarter.mp4: skipped',
  '',
  '## Performance (perf.json): headless Edge, desktop GPU (NOT a phone)',
  perf ? '```json\n' + JSON.stringify(perf, null, 1) + '\n```' : 'skipped',
  '',
  '## Console errors',
  ...(errors.length ? errors.map((e) => `- ${e}`) : ['- none']),
  '',
  '## Events',
  ...events.map((e) => `- ${Math.round(e.t)} ${e.type}${e.n ? ' n=' + e.n : ''}${e.outcome ? ' ' + e.outcome : ''}`),
]
writeFileSync(join(out, 'README.md'), readme.join('\n'))
console.log(JSON.stringify({ out, beats: beatDefs.length, recordings: rec, perf, errors: errors.length }, null, 1))

// ── V2 (beginner controls) pack ──────────────────────────────────────────
async function v2Pack() {
  const pick = (ev, type, pred = () => true) => ev.find((e) => e.type === type && pred(e))
  const after = (e, dt) => (e ? e.t + dt : Number.NaN)
  /** The result card is up and its buttons are on: `res`, sought live (it waits on the director's acting). */
  const RESULT = 'result'
  const CROWN = 'crown'
  // [beat, plan, time from the plan's events | RESULT | CROWN]
  const beats = [
    ['lesson_bap', 'lesson', (ev) => after(pick(ev, 'playBap', (e) => e.first), 180)],
    ['lesson_duck', 'lesson', (ev) => after(pick(ev, 'lessonStep', (e) => e.step === 'duck'), 520)],
    ['lesson_reply', 'lesson', (ev) => after(pick(ev, 'lessonStep', (e) => e.step === 'reply'), 320)],
    ['lesson_slap', 'lesson', (ev) => after(pick(ev, 'doubleSlap', (e) => e.lesson), 160)],
    ['lesson_done', 'lesson', (ev) => after(pick(ev, 'lessonStep', (e) => e.step === 'done'), 420)],
    ['chew', 'v2win', (ev) => after(pick(ev, 'chewStart'), 240)],
    ['quick_slap', 'v2win', (ev) => after(pick(ev, 'quickSlap'), 140)],
    ['warning', 'v2win', (ev) => after(pick(ev, 'tellStart'), 220)],
    ['perfect_duck', 'v2win', (ev) => after(pick(ev, 'dodge'), 90)],
    ['double_slap', 'v2win', (ev) => after(pick(ev, 'doubleSlap'), 150)],
    ['early_duck', 'v2early', (ev) => after(pick(ev, 'earlyDuck'), 110)],
    ['struck_hint', 'v2early', (ev) => after(pick(ev, 'struck'), 420)],
    ['shield', 'v2guard', (ev) => after(pick(ev, 'shield', (e) => e.cause === 'guard'), 260)],
    ['clack', 'v2guard', (ev) => after(pick(ev, 'clack'), 110)],
    ['pulse_1', 'v2double', (ev) => after(pick(ev, 'pulse', (e) => e.n === 1), 70)],
    ['pulse_2', 'v2double', (ev) => after(pick(ev, 'pulse', (e) => e.n === 2), 70)],
    ['one_more', 'v2double', (ev) => after(pick(ev, 'dodge', (e) => e.reply === false), 120)],
    ['big_slap', 'v2big', (ev) => after(pick(ev, 'bigSlap'), 140)],
    ['result_win', 'v2big', RESULT],
    ['crown', 'v2big', CROWN],
    ['result_loss', 'v2loss', RESULT],
    ['result_draw', 'v2tie', RESULT],
  ]
  const tagger = () => {
    const o = Element.prototype.animate
    Element.prototype.animate = function (k, t) {
      const a = o.call(this, k, t)
      a.simT = window.__catbeef ? window.__catbeef.now() : Number.NaN
      return a
    }
  }
  const settle = (page) =>
    page.evaluate(() => {
      const now = window.__catbeef.now()
      for (const a of document.getAnimations()) {
        if (Number.isFinite(a.simT)) {
          a.pause()
          a.currentTime = Math.max(0, now - a.simT)
        } else if (typeof CSSTransition !== 'undefined' && a instanceof CSSTransition) a.finish()
      }
    })
  const url = (p) => `${base}?capture=1&plan=${p}&seed=${seed}`
  const shots = []
  const logs = {}
  const plans = [...new Set(beats.map((b) => b[1]))]
  for (const p of plans) {
    // pass 1: the plan's whole log; pass 2: seek through its beats in time order on a fresh page
    {
      const { ctx, page } = await open(url(p), 1)
      logs[p] = await page.evaluate(() => {
        window.__catbeef.seek(30000)
        return window.__catbeef.events().map((e) => ({ ...e }))
      })
      await ctx.close()
    }
    const ev = logs[p]
    const mine = beats.filter((b) => b[1] === p).map(([name, , f]) => [name, typeof f === 'function' ? Math.round(f(ev)) : f])
    const timed = mine.filter(([, t]) => typeof t === 'number' && Number.isFinite(t)).sort((a, b) => a[1] - b[1])
    const special = mine.filter(([, t]) => typeof t === 'string')
    const { ctx, page } = await open(url(p))
    await page.addInitScript(tagger)
    await page.reload({ waitUntil: 'load' })
    await page.waitForFunction('window.__catbeef && window.__catbeef.ready', null, { timeout: 90000 })
    const snap = async (name, t) => {
      await settle(page)
      await page.waitForTimeout(80)
      const f = join(out, 'beats', `${p}__${name}.png`)
      await page.screenshot({ path: f })
      shots.push({ name, plan: p, t: Math.round(t), file: f })
    }
    for (const [name, t] of timed) {
      await page.evaluate((ms) => window.__catbeef.seek(ms), t)
      await snap(name, t)
    }
    for (const [name, kind] of special) {
      // the card: seek on until the result screen's buttons are on, then a beat more for its entrance
      const t = await page.evaluate(() => {
        const cb = window.__catbeef
        const end = cb.events().filter((e) => e.type === 'roundEnd').at(-1)
        let t = Math.max(cb.now(), end ? end.t : 0)
        for (; t < 40000; t += 100) {
          cb.seek(t)
          const v = cb.hudView()
          if (v.screen === 'result' && v.result && v.result.canRematch) break
        }
        cb.seek(t + 420)
        return t + 420
      })
      if (kind === RESULT) {
        await snap(name, t)
        continue
      }
      // the crown: take the win card's "Dodge twice?", play its double swat (the plan ducks both), shoot the pop
      const res = await page.evaluate(() => {
        const cb = window.__catbeef
        if (!cb.challenge()) return null
        const rs = cb.events().filter((e) => e.type === 'roundStart').at(-1)
        for (let t = rs.t; t < rs.t + 12000; t += 50) {
          cb.seek(t)
          const d = cb.events().find((e) => e.type === 'dodge' && e.t > rs.t && e.swipe === 2)
          if (d) {
            cb.seek(d.t + 170)
            return { t: d.t + 170, state: cb.challengeState() }
          }
        }
        return null
      })
      if (res) await snap(`${name}_${res.state}`, res.t)
      else errors.push(`[${p}] the dodge-twice challenge did not run`)
    }
    await ctx.close()
  }
  writeFileSync(join(out, 'events.json'), JSON.stringify(logs, null, 1))
  // beats in the order of the list above
  const order = beats.map((b) => b[0])
  shots.sort((a, b) => order.indexOf(a.name.replace(/_(won|lost|live|offer)$/, '')) - order.indexOf(b.name.replace(/_(won|lost|live|offer)$/, '')))
  const sheetDir = join(out, '_sheet')
  rmSync(sheetDir, { recursive: true, force: true })
  mkdirSync(sheetDir)
  shots.forEach((s, i) => copyFileSync(s.file, join(sheetDir, `${String(i).padStart(2, '0')}.png`)))
  tile(sheetDir, join(out, 'beats_sheet.png'), 8, Math.ceil(shots.length / 8), `scale=${W}:-2`)
  rmSync(sheetDir, { recursive: true, force: true })
  // concept vs game, where a V2 beat answers a concept frame
  const pairs = [
    ['01-the-tell', 'v2win__warning'],
    ['04-perfect-dodge', 'v2win__perfect_duck'],
    ['05-double-counter', 'v2win__double_slap'],
    ['07-hood-stolen', 'v2big__result_win'],
  ]
  for (const [art, beat] of pairs) {
    const f = join(out, 'beats', `${beat}.png`)
    if (!existsSync(f)) continue
    ff(['-i', resolve('art', `${art}.png`), '-i', f, '-filter_complex', `[0]scale=-2:${H * 1.5}[a];[1]scale=-2:${H * 1.5}[b];[a][b]hstack`, join(out, 'compare', `${art}.png`)])
  }
  tile(join(out, 'compare'), join(out, 'compare_sheet.png'), 2, Math.ceil(pairs.length / 2), 'scale=-2:900')
  const rec = {}
  const win = logs.v2win ?? []
  const winEnd = pick(win, 'roundEnd')
  if (!flag('no-video') && winEnd) rec.round = await record('round.mp4', 0, winEnd.t + 6000, 30, 30, !flag('no-audio'), url('v2win'))
  let perf = null
  if (!flag('no-perf')) {
    perf = {}
    if (!flag('no-cold')) {
      perf.firstRound = await coldRound(1, 'v2win')
      perf.firstRound4x = await coldRound(4, 'v2win')
    }
    writeFileSync(join(out, 'perf.json'), JSON.stringify(perf, null, 1))
  }
  await browser.close()
  const readme = [
    `# V2 review pack: ${label}`,
    '',
    `Build: ${base} with ?capture=1&plan=<plan>&seed=${seed} (deterministic bot plans, fixed 60 Hz sim steps, HUD animations posed at sim time). Viewport ${W}x${H} @${DPR}.`,
    '',
    '## Beats (beats/<plan>__<beat>.png, beats_sheet.png in this order)',
    ...shots.map((s, i) => `- ${String(i).padStart(2, '0')} ${s.name}: plan ${s.plan}, t=${s.t} ms`),
    '',
    '## Concept vs game (compare/): left = concept art, right = actual game',
    ...pairs.map(([a, b]) => `- ${a}.png vs ${b}`),
    '',
    '## Recordings',
    rec.round ? `- round.mp4: plan v2win, 30 fps 1x, ${rec.round} frames, ${existsSync(join(out, 'round.wav')) ? 'with its soundtrack (round.wav)' : 'silent'}` : '- round.mp4: skipped',
    '',
    '## Performance (perf.json): headless Edge, desktop GPU (NOT a phone)',
    perf ? '```json\n' + JSON.stringify(perf, null, 1) + '\n```' : 'skipped',
    '',
    '## Console errors',
    ...(errors.length ? errors.map((e) => `- ${e}`) : ['- none']),
  ]
  writeFileSync(join(out, 'README.md'), readme.join('\n'))
  console.log(JSON.stringify({ out, beats: shots.length, recordings: rec, perf, errors: errors.length }, null, 1))
}
