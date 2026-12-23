#!/usr/bin/env node
// Stepped-time play of Cat Beef through the real touch controls, for player agents that judge from pictures only.
//
//   node tools/stepplay/stepper.mjs --url http://127.0.0.1:4811/ --ctl 7811 --out captures/stepplay/run1 [--seed N]
//        [--viewport 390x844] [--dpr 2] [--skip-lesson]
//
// Headless Edge with a phone-like context (touch, mobile, portrait). Playwright's fake clock is installed before the
// page loads; time flows until window.__catbeef.ready, then stands still. From then on game time only moves through
// the HTTP API on 127.0.0.1:<ctl> (see README.md): /step, /press, /tap, /tapText, /look, /finish. Presses are real
// CDP touches, so the browser fires trusted touch pointer events into the game's own handlers. Nothing before
// /finish returns game state: a player decides from the view images alone.
import http from 'node:http'
import { appendFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

// ------------------------------------------------------------------------------------------------ config
// Every selector and default lives here. Controls are found the way a person finds them: the pads by their visible
// boxes (class, then accessible name, then visible text, then a fixed spot), buttons by their visible text.
export const CONFIG = {
  url: 'http://127.0.0.1:4811/',
  ctl: 7811,
  host: '127.0.0.1',
  out: 'captures/stepplay/session',
  viewport: '390x844',
  dpr: 2,
  /** Fight seed: appended as ?seed=N (the game's own fight seed parameter); null keeps the game's default. */
  seed: null,
  browser: {
    channel: 'msedge',
    args: ['--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--use-angle=d3d11', '--mute-audio'],
  },
  readyTimeoutMs: 120_000,
  /** After the pause: advance (recorded) until the poster is gone and the start text shows, at most maxMs. */
  settle: { maxMs: 8000, chunkMs: 100 },
  /** Wall-clock epoch of the fake clock (Date.now() in the page at install). */
  epoch: Date.UTC(2026, 0, 1, 12, 0, 0),
  /** Recording: one frame per 1/fps s of game time, CSS px x scale, JPEG quality (0-100). */
  record: { fps: 30, scale: 1, quality: 78 },
  /** /look: one frame at device resolution (scale 2 at dpr 2 = 780 x 1688). */
  look: { scale: 2, quality: 82 },
  /** /step defaults. quality is ffmpeg's JPEG qscale (2 best .. 31 worst). */
  step: { ms: 400, minMs: 1, maxMs: 6000, strip: 4, maxStrip: 8, crop: 'duel', quality: 6, maxW: 900, maxH: 320, label: true },
  /** View crops, fractions of the viewport (x, y, w, h). duel: the hood with both cats whole and the pads' glow.
   * labelY: where a cell's time label sits (fraction of the cell height): full keeps it below the nerve bars and clock. */
  crops: {
    duel: { x: 0, y: 0.27, w: 1, h: 0.72, labelY: 0 },
    full: { x: 0, y: 0, w: 1, h: 1, labelY: 0.075 },
  },
  press: { holdMs: 60, maxHoldMs: 3000, inputTimeoutMs: 4000 },
  tap: { holdMs: 40, clickWaitMs: 400 },
  pads: {
    duck: { selectors: ['.cbh-pad--duck', 'button[aria-label^="Duck" i]'], text: 'Duck', spot: [0.27, 0.9] },
    bap: { selectors: ['.cbh-pad--bap', 'button[aria-label^="Bap" i]'], text: 'Bap', spot: [0.73, 0.9] },
  },
  /** The arena tap: the first of these spots (viewport fractions) that is not on a HUD control. */
  arena: { spots: [[0.5, 0.45], [0.5, 0.35], [0.62, 0.52], [0.38, 0.52], [0.5, 0.62]], hudControl: '[data-hud-ui], button' },
  /** The texts a person taps: the title and the result card. */
  texts: { start: 'Tap to fight', rematch: 'Rematch' },
  /** Label font for the view strip (ffmpeg drawtext): the first that exists; none found = no labels. */
  fonts: [`${(process.env.WINDIR ?? 'C:/Windows').replace(/\\/g, '/')}/Fonts/arial.ttf`, '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '/System/Library/Fonts/Supplemental/Arial.ttf'],
  ffmpeg: 'ffmpeg',
  video: { crf: 23 },
}

// ------------------------------------------------------------------------------------------------ small helpers
export function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) continue
    const k = a.slice(2)
    const v = argv[i + 1]
    if (v === undefined || v.startsWith('--')) out[k] = 'true'
    else {
      out[k] = v
      i++
    }
  }
  return out
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const pad4 = (n) => String(n).padStart(4, '0')
const pad6 = (n) => String(n).padStart(6, '0')
export function parseViewport(s) {
  const m = /^(\d+)x(\d+)$/.exec(String(s))
  if (!m) throw new Error(`--viewport must look like 390x844, got ${s}`)
  return { width: Number(m[1]), height: Number(m[2]) }
}
/** Forward-slash absolute path (what a player passes to its Read tool). */
const abs = (p) => resolve(p).replace(/\\/g, '/')

// ------------------------------------------------------------------------------------------------ page script
/**
 * Init script, every page of the context, main frame only. opts.stepped: the fake clock drives this page.
 * Installs window.__stepplay: an input recorder (capture phase, so it reads e.timeStamp first), the pad and text
 * finders, and (stepped) the Event.timeStamp guard and the animation poser that holds HUD animations at game time.
 */
export function pageScript(opts) {
  if (window.top !== window) return
  if (window.__stepplay) return
  const sp = { inputs: [], tsPatch: 'none', posed: 0, padLook: [] }
  window.__stepplay = sp
  const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase()

  if (opts.stepped) {
    // Event.timeStamp: a trusted event's stamp comes from the real clock; the game stamps presses with it (app.ts
    // tOf). Playwright's clock already redefines it as the fake performance.now() at first read; if this build of
    // Playwright does not, do it here (same semantics), so a press made while the clock stands at T is stamped T.
    const d = Object.getOwnPropertyDescriptor(Event.prototype, 'timeStamp')
    const native = !!d && typeof d.get === 'function' && /\[native code\]/.test(Function.prototype.toString.call(d.get))
    if (native) {
      const key = Symbol('stepplayTimeStamp')
      Object.defineProperty(Event.prototype, 'timeStamp', {
        configurable: true,
        get() {
          if (this[key] === undefined) this[key] = performance.now()
          return this[key]
        },
      })
      sp.tsPatch = 'stepplay'
    } else sp.tsPatch = 'clock'

    // HUD animations (WAAPI and CSS) run on the document timeline, which is real time, not the fake clock. Tag each
    // with the fake time it started (Element.animate at creation, CSS animations and transitions at the mutation that
    // made them) and pose all of them at game time before every capture, paused, so a banner shows the moment the
    // game reached, however long the player thought in between.
    const tags = new WeakMap()
    sp.tags = tags
    const animate = Element.prototype.animate
    Element.prototype.animate = function (k, o) {
      const a = animate.call(this, k, o)
      tags.set(a, performance.now())
      return a
    }
    sp.tagging = false
    const tagNew = () => {
      const now = performance.now()
      for (const a of document.getAnimations()) if (!tags.has(a)) tags.set(a, now)
    }
    new MutationObserver(() => {
      if (sp.tagging) tagNew()
    }).observe(document, { subtree: true, attributes: true, childList: true, characterData: true })
    sp.pose = () => {
      const now = performance.now()
      let n = 0
      for (const a of document.getAnimations()) {
        let t0 = tags.get(a)
        if (t0 === undefined) {
          t0 = now
          tags.set(a, t0)
        }
        const st = a.playState
        if (st === 'idle' || st === 'finished') continue
        const ct = a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming() : null
        const end = ct ? ct.endTime : Infinity
        const el = Math.max(0, (now - t0) * (a.playbackRate || 1))
        try {
          if (Number.isFinite(end) && el >= end) a.finish()
          else {
            if (st !== 'paused') a.pause()
            a.currentTime = el
          }
          n++
        } catch {
          // an animation that cannot be posed (zero rate): leave it
        }
      }
      sp.posed++
      return n
    }
  }

  const label = (el) => {
    if (!(el instanceof Element)) return el === window ? 'window' : String(el && el.nodeName)
    const c = el.closest('button,[role=button],[aria-label]')
    if (c) return c.getAttribute('aria-label') || norm(c.textContent).slice(0, 40) || c.className
    if (el.tagName === 'CANVAS') return 'canvas'
    return el.id ? `#${el.id}` : `${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}`
  }
  sp.label = label
  for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'click']) {
    window.addEventListener(
      type,
      (e) => {
        sp.inputs.push({ type, ts: e.timeStamp, now: performance.now(), x: e.clientX, y: e.clientY, pointerType: e.pointerType ?? null, trusted: e.isTrusted, target: label(e.target) })
        if (sp.inputs.length > 4000) sp.inputs.splice(0, 1000)
      },
      { capture: true, passive: true },
    )
  }

  // what a person can see: a real box on screen, not clipped away (screen-reader text), not faded out
  sp.visible = (el) => {
    const r = el.getBoundingClientRect()
    if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) return false
    let o = 1
    for (let e = el; e; e = e.parentElement) {
      const cs = getComputedStyle(e)
      if (cs.display === 'none') return false
      if (cs.clipPath && cs.clipPath !== 'none' && /inset\(50%|circle\(0/.test(cs.clipPath)) return false
      if (cs.clip && cs.clip !== 'auto' && /rect\(0(px)?,? 0(px)?,? 0(px)?,? 0(px)?\)/.test(cs.clip)) return false
      o *= Number(cs.opacity)
    }
    return getComputedStyle(el).visibility === 'visible' && o > 0.05
  }
  const centre = (el, how) => {
    const r = el.getBoundingClientRect()
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), w: Math.round(r.width), h: Math.round(r.height), how, visible: sp.visible(el), label: label(el) }
  }
  /** Visible elements whose own text contains `text` (case-insensitive), exact matches and small boxes first. */
  sp.findText = (text) => {
    const want = norm(text)
    const out = []
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const s = norm(n.textContent)
      if (!s || !s.includes(want)) continue
      const el = n.parentElement
      if (!el || !sp.visible(el)) continue
      out.push({ ...centre(el, 'text'), exact: s === want, text: n.textContent.trim() })
    }
    out.sort((a, b) => Number(b.exact) - Number(a.exact) || a.w * a.h - b.w * b.h)
    return out
  }
  /** A pad's box: the first selector with a laid-out box, else its visible text. */
  sp.findPad = (selectors, text) => {
    for (const s of selectors) {
      for (const el of document.querySelectorAll(s)) {
        const r = el.getBoundingClientRect()
        if (r.width > 1 && r.height > 1) return centre(el, `selector ${s}`)
      }
    }
    const t = sp.findText(text)
    return t.length ? { ...t[0], how: `text "${text}"` } : null
  }
  sp.hit = (x, y) => {
    const el = document.elementFromPoint(x, y)
    return { on: label(el), hudControl: !!(el && el.closest && el.closest(opts.hudControl)) }
  }
  /** Every visible text on screen (the referee's summary only). */
  sp.visibleTexts = () => {
    const seen = new Set()
    const out = []
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const s = String(n.textContent).replace(/\s+/g, ' ').trim()
      if (!s || seen.has(s) || !n.parentElement || !sp.visible(n.parentElement)) continue
      seen.add(s)
      out.push(s)
    }
    return out
  }
}

// ------------------------------------------------------------------------------------------------ browser
export async function launchBrowser(cfg = CONFIG) {
  return chromium.launch({ channel: cfg.browser.channel, headless: true, args: cfg.browser.args })
}
export async function newPhoneContext(browser, { viewport, dpr }) {
  return browser.newContext({ viewport, deviceScaleFactor: dpr, hasTouch: true, isMobile: true, screen: viewport })
}
export function gameUrl(url, seed) {
  if (seed === null || seed === undefined || seed === '') return url
  const u = new URL(url)
  u.searchParams.set('seed', String(seed))
  return u.href
}
/** Wait (real time) until the page has received an input of `type` after index `from`. */
export async function waitInput(page, from, type, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const rec = await page.evaluate(({ from, type }) => window.__stepplay.inputs.slice(from).find((r) => r.type === type) ?? null, { from, type })
    if (rec) return rec
    if (Date.now() > deadline) return null
    await sleep(3)
  }
}
/** One CDP touch point (finger 0). */
export async function touch(cdp, type, x, y) {
  const touchPoints = type === 'touchCancel' ? [] : [{ id: 0, x, y, radiusX: 3, radiusY: 3, force: 1 }]
  await cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
}
/** Where a pad is, located like a person would: its visible box, else its label, else its usual spot. */
export async function locatePad(page, kind, vp, cfg = CONFIG) {
  if (kind === 'arena') {
    for (const [fx, fy] of cfg.arena.spots) {
      const x = Math.round(vp.width * fx)
      const y = Math.round(vp.height * fy)
      const h = await page.evaluate(({ x, y }) => window.__stepplay.hit(x, y), { x, y })
      if (!h.hudControl) return { x, y, how: `arena spot ${fx},${fy}`, visible: true, label: h.on }
    }
    throw new Error('no arena spot is free of HUD controls')
  }
  const p = cfg.pads[kind]
  if (!p) throw new Error(`unknown pad "${kind}" (duck, bap or arena)`)
  const found = await page.evaluate(({ s, t }) => window.__stepplay.findPad(s, t), { s: p.selectors, t: p.text })
  if (found) return found
  return { x: Math.round(vp.width * p.spot[0]), y: Math.round(vp.height * p.spot[1]), how: 'usual spot', visible: false, label: null }
}

/**
 * The referee's copy of the game's own logs, pulled as play goes on (the game keeps only its last 400 events and 200
 * presses). Kept in memory; never handed to a player.
 */
export class EventTap {
  constructor() {
    this.events = []
    this.seen = new Set()
    this.presses = new Map()
    this.t = -Infinity
  }
  async pull(page) {
    const r = await page.evaluate((t) => {
      const cb = window.__catbeef
      if (!cb || !cb.events) return null
      return { ev: cb.events().filter((e) => e.t >= t), pr: cb.presses ? cb.presses() : [] }
    }, this.t)
    if (!r) return
    for (const e of r.ev) {
      const k = JSON.stringify(e)
      if (this.seen.has(k)) continue
      this.seen.add(k)
      this.events.push(e)
      if (e.t > this.t) this.t = e.t
    }
    for (const p of r.pr) if (!this.presses.has(p.g)) this.presses.set(p.g, p)
  }
  pressList() {
    return [...this.presses.values()].sort((a, b) => a.g - b.g)
  }
}

// ------------------------------------------------------------------------------------------------ session
export class Session {
  constructor(o = {}) {
    this.cfg = CONFIG
    this.seed = o.seed ?? CONFIG.seed
    this.url = gameUrl(o.url ?? CONFIG.url, this.seed)
    this.out = abs(o.out ?? CONFIG.out)
    this.vp = parseViewport(o.viewport ?? CONFIG.viewport)
    this.dpr = Number(o.dpr ?? CONFIG.dpr)
    this.skipLesson = !!o.skipLesson
    this.nowMs = 0 // game ms since the session began (the moment the clock was paused)
    this.frameK = 0
    this.steps = 0
    this.presses = 0
    this.taps = 0
    this.looks = 0
    this.cmds = 0
    this.errors = []
    this.lastShot = null
    this.textTimeline = []
    this.lastTexts = ''
    this.logs = new EventTap()
    /** What the page said about each touch (the control under the finger, how the pad was found, its computed
     * visibility, the pointerdown record): read from the DOM, so it is the referee's, written only by /finish. */
    this.referee = []
    this.wall0 = Date.now()
  }

  log(rec) {
    appendFileSync(join(this.out, 'log.jsonl'), `${JSON.stringify({ i: ++this.cmds, wall: Date.now() - this.wall0, ...rec })}\n`)
  }

  async start() {
    for (const d of ['frames', 'view', 'look']) {
      const p = join(this.out, d)
      if (existsSync(p)) rmSync(p, { recursive: true, force: true })
      mkdirSync(p, { recursive: true })
    }
    writeFileSync(join(this.out, 'log.jsonl'), '')
    this.browser = await launchBrowser(this.cfg)
    this.context = await newPhoneContext(this.browser, { viewport: this.vp, dpr: this.dpr })
    await this.context.clock.install({ time: this.cfg.epoch })
    await this.context.addInitScript(pageScript, { stepped: true, hudControl: this.cfg.arena.hudControl })
    if (this.skipLesson) await this.context.addInitScript(() => localStorage.setItem('catbeef.lessonDone', '1'))
    this.page = await this.context.newPage()
    this.page.on('console', (m) => {
      if (m.type() === 'error') this.errors.push(m.text().slice(0, 300))
    })
    this.page.on('pageerror', (e) => this.errors.push(`[pageerror] ${String(e.message).slice(0, 300)}`))
    this.cdp = await this.context.newCDPSession(this.page)
    const t0 = Date.now()
    await this.page.goto(this.url, { waitUntil: 'load', timeout: this.cfg.readyTimeoutMs })
    // time flows (fake clock, real rate) until the game says it is ready
    for (;;) {
      const ready = await this.page.evaluate(() => window.__catbeef?.ready === true).catch(() => false)
      if (ready) break
      if (Date.now() - t0 > this.cfg.readyTimeoutMs) throw new Error(`window.__catbeef never became ready: ${this.errors.join(' | ')}`)
      await sleep(50)
    }
    // pause a little ahead of the flowing fake clock (it keeps running while this call travels: retry further ahead)
    for (let attempt = 1; ; attempt++) {
      const fakeNow = await this.page.evaluate(() => Date.now())
      try {
        await this.page.clock.pauseAt(fakeNow + 150 * attempt)
        break
      } catch (e) {
        if (attempt >= 6 || !/past/i.test(String(e?.message))) throw e
      }
    }
    const info = await this.page.evaluate(() => {
      window.__stepplay.tagging = true
      return { tsPatch: window.__stepplay.tsPatch, perf0: performance.now(), dateNow: Date.now() }
    })
    this.perf0 = info.perf0
    this.tsPatch = info.tsPatch
    this.bootWallMs = Date.now() - t0
    // frame 0, then let the paused game reach its title as a person would wait for it: the boot poster gone and the
    // start text on screen (game time, recorded; at most settleMaxMs)
    await this.recordFrame()
    const settleTo = this.cfg.settle.maxMs
    while (this.nowMs < settleTo) {
      await this.advance(this.cfg.settle.chunkMs)
      const ok = await this.page.evaluate((t) => !document.getElementById('poster') && window.__stepplay.findText(t).some((f) => f.exact), this.cfg.texts.start)
      if (ok) break
    }
    this.settledMs = this.nowMs
    const meta = { url: this.url, browser: `msedge ${this.browser.version()}`, viewport: this.vp, dpr: this.dpr, seed: this.seed ?? null, tsPatch: this.tsPatch, bootWallMs: this.bootWallMs, settledMs: this.settledMs, record: this.cfg.record, startedAt: new Date().toISOString() }
    writeFileSync(join(this.out, 'session.json'), JSON.stringify(meta, null, 2))
    this.log({ cmd: 'start', gameMs: 0, meta })
    return meta
  }

  async pose() {
    await this.page.evaluate(() => window.__stepplay.pose())
  }

  /** One screenshot of the viewport (posed), JPEG, at `scale` output px per CSS px. */
  async capture(scale, quality) {
    await this.pose()
    const r = await this.cdp.send('Page.captureScreenshot', {
      format: 'jpeg',
      quality,
      clip: { x: 0, y: 0, width: this.vp.width, height: this.vp.height, scale },
      captureBeyondViewport: false,
      optimizeForSpeed: true,
    })
    return Buffer.from(r.data, 'base64')
  }

  /** The recording frame due now (frame k at round(k * 1000 / fps) game ms). */
  async recordFrame() {
    const buf = await this.capture(this.cfg.record.scale, this.cfg.record.quality)
    const k = this.frameK++
    const file = join(this.out, 'frames', `${pad6(k)}.jpg`)
    writeFileSync(file, buf)
    this.lastShot = { k, t: this.nowMs, file }
    return this.lastShot
  }

  frameTime(k) {
    return Math.round((k * 1000) / this.cfg.record.fps)
  }

  /** Advance game time by ms in frame-sized slices, recording every frame that falls due. */
  async advance(ms) {
    const target = this.nowMs + Math.max(0, Math.round(ms))
    const shots = []
    while (this.nowMs < target) {
      const due = this.frameTime(this.frameK)
      if (due <= this.nowMs) {
        shots.push(await this.recordFrame())
        continue
      }
      const to = Math.min(target, due)
      await this.page.clock.runFor(to - this.nowMs)
      this.nowMs = to
      if (to === due) shots.push(await this.recordFrame())
    }
    return shots
  }

  /** Compose a view strip from recorded frames with ffmpeg: crop, scale to a cell, label, side by side. */
  composeView(shots, cropName, quality, file, t0) {
    const crop = this.cfg.crops[cropName]
    if (!crop) throw new Error(`unknown crop "${cropName}" (${Object.keys(this.cfg.crops).join(', ')})`)
    const s = this.cfg.record.scale
    const fw = Math.round(this.vp.width * s)
    const fh = Math.round(this.vp.height * s)
    const cw = Math.floor((fw * crop.w) / 2) * 2
    const ch = Math.floor((fh * crop.h) / 2) * 2
    const cx = Math.round(fw * crop.x)
    const cy = Math.round(fh * crop.y)
    const n = shots.length
    const gap = n > 1 ? 4 : 0
    // the largest cell that keeps the strip inside maxW x maxH
    const k = Math.min(this.cfg.step.maxH / ch, (this.cfg.step.maxW - gap * (n - 1)) / (n * cw), 1.5)
    const ow = Math.max(2, Math.floor((cw * k) / 2) * 2)
    const oh = Math.max(2, Math.floor((ch * k) / 2) * 2)
    const args = ['-hide_banner', '-loglevel', 'error', '-y']
    for (const sh of shots) args.push('-i', sh.file)
    this.font ??= this.cfg.fonts.find((f) => existsSync(f)) ?? ''
    const font = this.font.replace(/:/g, '\\:')
    const parts = shots.map((sh, i) => {
      const ly = 4 + Math.round(oh * (crop.labelY ?? 0))
      const lab = this.cfg.step.label && font ? `,drawtext=fontfile='${font}':text='${((sh.t - t0) >= 0 ? '+' : '') + (sh.t - t0)} ms':x=4:y=${ly}:fontsize=${Math.max(11, Math.round(oh / 18))}:fontcolor=white:box=1:boxcolor=black@0.55:boxborderw=3` : ''
      const padR = i < n - 1 ? `,pad=${ow + gap}:${oh}:0:0:black` : ''
      return `[${i}:v]crop=${cw}:${ch}:${cx}:${cy},scale=${ow}:${oh}:flags=area${lab}${padR}[c${i}]`
    })
    const graph = n > 1 ? `${parts.join(';')};${shots.map((_, i) => `[c${i}]`).join('')}hstack=inputs=${n}[out]` : parts[0].replace('[c0]', '[out]')
    args.push('-filter_complex', graph, '-map', '[out]', '-frames:v', '1', '-q:v', String(quality), file)
    const r = spawnSync(this.cfg.ffmpeg, args, { encoding: 'utf8' })
    if (r.status !== 0) throw new Error(`ffmpeg view failed: ${(r.stderr || r.error?.message || '').slice(0, 400)}`)
    return { width: ow * n + gap * (n - 1), height: oh }
  }

  async step({ ms, strip, crop, quality } = {}) {
    const c = this.cfg.step
    const dur = clamp(Math.round(Number(ms ?? c.ms) || c.ms), c.minMs, c.maxMs)
    const nStrip = clamp(Math.round(Number(strip ?? c.strip) || c.strip), 1, c.maxStrip)
    const t0 = this.nowMs
    const shots = await this.advance(dur)
    // strip frames spaced evenly across the step, the last one at its end
    const pool = shots.length ? shots : [this.lastShot]
    const pick = []
    for (let i = 1; i <= nStrip; i++) {
      const want = t0 + (dur * i) / nStrip
      let best = pool[0]
      for (const sh of pool) if (Math.abs(sh.t - want) < Math.abs(best.t - want)) best = sh
      if (!pick.includes(best)) pick.push(best)
    }
    const n = ++this.steps
    const file = join(this.out, 'view', `${pad4(n)}.jpg`)
    const size = this.composeView(pick, crop ?? c.crop, Number(quality ?? c.quality), file, t0)
    const res = { step: n, gameMs: this.nowMs, fromMs: t0, view: abs(file), frames: pick.map((p) => p.t - t0), size }
    this.log({ cmd: 'step', gameMs: this.nowMs, params: { ms: dur, strip: nStrip, crop: crop ?? c.crop }, res })
    await this.noteTexts()
    await this.logs.pull(this.page)
    return res
  }

  /** One real touch: down at (x, y), hold for holdMs of game time while recording, up. */
  async touchAt(x, y, holdMs, what, { click = false } = {}) {
    const from = await this.page.evaluate(() => window.__stepplay.inputs.length)
    const before = await this.page.evaluate(({ x, y }) => window.__stepplay.hit(x, y), { x, y })
    const t = this.nowMs
    await touch(this.cdp, 'touchStart', x, y)
    const down = await waitInput(this.page, from, 'pointerdown', this.cfg.press.inputTimeoutMs)
    await this.advance(holdMs)
    const from2 = await this.page.evaluate(() => window.__stepplay.inputs.length)
    await touch(this.cdp, 'touchEnd', x, y)
    const up = await waitInput(this.page, from2, 'pointerup', this.cfg.press.inputTimeoutMs)
    // a button acts on the click that follows the lift: let it land while time still stands at the lift
    if (click && up) await waitInput(this.page, from2, 'click', this.cfg.tap.clickWaitMs)
    await this.logs.pull(this.page)
    return { gameMs: t, x, y, landed: before.on, delivered: !!down, released: !!up, heldMs: Math.round(holdMs), gameMsNow: this.nowMs, what, _down: down }
  }

  /** The referee's text timeline: the visible texts after each step, kept in memory until /finish writes them. */
  async noteTexts() {
    const texts = await this.page.evaluate(() => window.__stepplay.visibleTexts())
    const key = texts.join('|')
    if (key === this.lastTexts) return
    this.lastTexts = key
    this.textTimeline.push({ step: this.steps, gameMs: this.nowMs, texts })
  }

  async press({ pad, hold } = {}) {
    const kind = String(pad ?? '').toLowerCase()
    const where = await locatePad(this.page, kind, this.vp, this.cfg)
    const holdMs = clamp(Math.round(Number(hold ?? this.cfg.press.holdMs) || 0), 0, this.cfg.press.maxHoldMs)
    const r = await this.touchAt(where.x, where.y, holdMs, kind)
    const n = ++this.presses
    // the player's answer holds only what the player chose and when; what the page said goes to the referee
    const res = { press: n, pad: kind, gameMs: r.gameMs, x: r.x, y: r.y, delivered: r.delivered, released: r.released, heldMs: r.heldMs, gameMsNow: r.gameMsNow }
    this.referee.push({ cmd: 'press', press: n, gameMs: r.gameMs, landed: r.landed, found: where.how, padVisible: where.visible, pointerdown: r._down })
    this.log({ cmd: 'press', gameMs: r.gameMs, params: { pad: kind, hold: holdMs }, res })
    return res
  }

  async tap({ x, y, hold } = {}) {
    const px = Math.round(Number(x))
    const py = Math.round(Number(y))
    if (!Number.isFinite(px) || !Number.isFinite(py) || px < 0 || py < 0 || px >= this.vp.width || py >= this.vp.height) throw new Error(`tap needs x in [0, ${this.vp.width}) and y in [0, ${this.vp.height}) CSS px`)
    const holdMs = clamp(Math.round(Number(hold ?? this.cfg.tap.holdMs) || 0), 0, this.cfg.press.maxHoldMs)
    const r = await this.touchAt(px, py, holdMs, 'tap', { click: true })
    const n = ++this.taps
    const res = { tap: n, gameMs: r.gameMs, x: px, y: py, delivered: r.delivered, released: r.released, heldMs: r.heldMs, gameMsNow: r.gameMsNow }
    this.referee.push({ cmd: 'tap', tap: n, gameMs: r.gameMs, landed: r.landed, pointerdown: r._down })
    this.log({ cmd: 'tap', gameMs: r.gameMs, params: { x: px, y: py, hold: holdMs }, res })
    return res
  }

  async tapText({ text, hold } = {}) {
    const want = String(text ?? '').trim()
    if (!want) throw new Error('tapText needs ?text=<visible label>')
    await this.pose()
    // a whole visible text only (case and spacing aside), as a person reads a button: a part of a word would let the
    // answer name texts the player never typed
    const found = await this.page.evaluate((t) => window.__stepplay.findText(t).filter((f) => f.exact), want)
    if (!found.length) {
      const res = { error: `no visible text "${want}" on screen`, gameMs: this.nowMs }
      this.log({ cmd: 'tapText', gameMs: this.nowMs, params: { text: want }, res })
      return res
    }
    const f = found[0]
    const holdMs = clamp(Math.round(Number(hold ?? this.cfg.tap.holdMs) || 0), 0, this.cfg.press.maxHoldMs)
    const r = await this.touchAt(f.x, f.y, holdMs, `text ${want}`, { click: true })
    const n = ++this.taps
    const res = { tap: n, text: want, gameMs: r.gameMs, x: r.x, y: r.y, delivered: r.delivered, released: r.released, heldMs: r.heldMs, gameMsNow: r.gameMsNow }
    this.referee.push({ cmd: 'tapText', tap: n, gameMs: r.gameMs, text: f.text, landed: r.landed, pointerdown: r._down })
    this.log({ cmd: 'tapText', gameMs: r.gameMs, params: { text: want, hold: holdMs }, res })
    return res
  }

  async look({ crop } = {}) {
    const name = crop ?? 'full'
    const c = this.cfg.crops[name]
    if (!c) throw new Error(`unknown crop "${name}"`)
    const n = ++this.looks
    const file = join(this.out, 'look', `${pad4(n)}.jpg`)
    await this.pose()
    const s = this.cfg.look.scale
    const r = await this.cdp.send('Page.captureScreenshot', {
      format: 'jpeg',
      quality: this.cfg.look.quality,
      clip: { x: Math.round(this.vp.width * c.x), y: Math.round(this.vp.height * c.y), width: Math.round(this.vp.width * c.w), height: Math.round(this.vp.height * c.h), scale: s },
      captureBeyondViewport: false,
    })
    writeFileSync(file, Buffer.from(r.data, 'base64'))
    const res = { look: n, gameMs: this.nowMs, view: abs(file), size: { width: Math.round(this.vp.width * c.w * s), height: Math.round(this.vp.height * c.h * s) } }
    this.log({ cmd: 'look', gameMs: this.nowMs, params: { crop: name }, res })
    return res
  }

  /** The referee's read (only now): presses, events, visible text; then the recording and the browser closes. */
  async finish() {
    await this.pose()
    await this.logs.pull(this.page)
    const page = await this.page.evaluate(() => {
      const cb = window.__catbeef
      return {
        simNow: cb?.now?.() ?? null,
        mode: cb?.mode?.() ?? null,
        visibleText: window.__stepplay.visibleTexts(),
        perfNow: performance.now(),
        inputs: window.__stepplay.inputs.filter((r) => r.type === 'pointerdown'),
        lessonDone: localStorage.getItem('catbeef.lessonDone'),
      }
    })
    const events = this.logs.events
    const result = events.filter((e) => e.type === 'roundEnd').map((e) => ({ t: e.t, outcome: e.outcome, nerve: e.nerve, reason: e.reason ?? null, mode: e.mode }))
    const summary = {
      gameMs: this.nowMs,
      gameSeconds: this.nowMs / 1000,
      frames: this.frameK,
      framesOver30: this.frameK / this.cfg.record.fps,
      steps: this.steps,
      presses: this.presses,
      taps: this.taps,
      looks: this.looks,
      commands: this.cmds,
      wallSeconds: (Date.now() - this.wall0) / 1000,
      tsPatch: this.tsPatch,
      simOffsetMs: page.simNow === null ? null : page.perfNow - this.perf0 - page.simNow,
      roundEnds: result,
      visibleText: page.visibleText,
      mode: page.mode,
      lessonDone: page.lessonDone,
      errors: this.errors,
      gamePresses: this.logs.pressList(),
      pointerdowns: page.inputs,
      referee: this.referee,
      textTimeline: this.textTimeline,
      events,
    }
    writeFileSync(join(this.out, 'summary.json'), JSON.stringify(summary, null, 1))
    await this.browser.close().catch(() => undefined)
    const mp4 = join(this.out, 'match.mp4')
    const v = spawnSync(this.cfg.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-framerate', String(this.cfg.record.fps), '-i', join(this.out, 'frames', '%06d.jpg'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', String(this.cfg.video.crf), '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-movflags', '+faststart', mp4], { encoding: 'utf8' })
    const res = { finished: true, gameMs: this.nowMs, frames: this.frameK, video: v.status === 0 ? abs(mp4) : null, videoError: v.status === 0 ? null : (v.stderr || '').slice(0, 300), summary: abs(join(this.out, 'summary.json')), steps: this.steps, presses: this.presses, taps: this.taps }
    this.log({ cmd: 'finish', gameMs: this.nowMs, res })
    return res
  }
}

// ------------------------------------------------------------------------------------------------ HTTP API
const HELP = `Cat Beef stepper. GET, JSON answers. Game time stands still between commands.
/step?ms=400&strip=4&crop=duel|full  advance game time, save a view strip (Read the returned view path)
/press?pad=duck|bap|arena&hold=60    one real touch on a pad's visible box (or the arena), held hold ms of game time
/tap?x=195&y=420&hold=40             one real touch at CSS px
/tapText?text=Rematch                tap a whole visible text (the title's "Tap to fight", "Rematch")
/look?crop=full|duel                 one full-resolution frame now, time does not move
/finish                              write match.mp4 and summary.json, close the browser`

export async function serve(session, port, host) {
  let chain = Promise.resolve()
  let done = false
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, `http://${host}:${port}`)
    const q = Object.fromEntries(u.searchParams)
    const run = async () => {
      if (done) return { error: 'the session is finished' }
      switch (u.pathname) {
        case '/':
        case '/help':
          session.log({ cmd: u.pathname, gameMs: session.nowMs })
          return { help: HELP }
        case '/step':
          return session.step(q)
        case '/press':
          return session.press(q)
        case '/tap':
          return session.tap(q)
        case '/tapText':
          return session.tapText(q)
        case '/look':
          return session.look(q)
        case '/finish':
          done = true
          return session.finish()
        default:
          session.log({ cmd: u.pathname, gameMs: session.nowMs, params: q, error: 'unknown command' })
          return { error: `unknown command ${u.pathname}`, help: HELP }
      }
    }
    const t0 = Date.now()
    chain = chain.then(async () => {
      let body
      let code = 200
      try {
        body = await run()
      } catch (e) {
        code = 400
        body = { error: String(e && e.message ? e.message : e).slice(0, 500) }
        try {
          session.log({ cmd: u.pathname, gameMs: session.nowMs, params: q, error: body.error })
        } catch {
          // the log is best effort
        }
      }
      body.wallMs = Date.now() - t0
      res.writeHead(code, { 'content-type': 'application/json' })
      res.end(`${JSON.stringify(body)}\n`)
      if (u.pathname === '/finish' && done) {
        server.close()
        setTimeout(() => process.exit(0), 200)
      }
    })
  })
  await new Promise((r) => server.listen(port, host, r))
  return server
}

async function main() {
  const a = parseArgs(process.argv.slice(2))
  if (a.seed !== undefined) CONFIG.seed = a.seed
  if (a.crop) CONFIG.step.crop = a.crop
  if (a.strip) CONFIG.step.strip = Number(a.strip)
  if (a['step-ms']) CONFIG.step.ms = Number(a['step-ms'])
  const session = new Session({ url: a.url, out: a.out, seed: a.seed, viewport: a.viewport, dpr: a.dpr, skipLesson: a['skip-lesson'] === 'true' })
  const port = Number(a.ctl ?? CONFIG.ctl)
  const meta = await session.start()
  await serve(session, port, CONFIG.host)
  console.log(JSON.stringify({ ready: true, ctl: `http://${CONFIG.host}:${port}/`, out: session.out, tsPatch: meta.tsPatch, bootWallMs: meta.bootWallMs }))
  const stop = async () => {
    await session.browser?.close().catch(() => undefined)
    process.exit(1)
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((e) => {
    console.error(e)
    process.exit(1)
  })
}
