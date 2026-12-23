#!/usr/bin/env node
// Real-time scripted players for Cat Beef, through the same real touch path as the stepper (CDP touch events into the
// game's own handlers; no fake clock). SCRIPTED, NOT PEOPLE. The reacting profiles (careful, beginner) read the
// warning and the reply from window.__catbeef.state() as a stand-in for seeing the drawn-back paw: privileged timing.
//
//   node tools/stepplay/bots.mjs --url http://127.0.0.1:4811/ --profile all --matches 3 --out captures/stepplay/bots
//        [--video] [--seed 101] [--viewport 390x844] [--dpr 2] [--lesson] [--report]
//
// Each match runs from the title's "Tap to fight" (the first) or the result card's "Rematch" to the result screen.
// The device has finished the lesson (localStorage catbeef.lessonDone) unless --lesson. Writes <out>/<profile>.json,
// <out>/<profile>.md and <out>/summary.md; --video records each profile's page to <out>/<profile>/match.mp4;
// --report rebuilds the markdown from the JSON already in --out.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { CONFIG, EventTap, gameUrl, launchBrowser, locatePad, pageScript, parseArgs, parseViewport, sleep, touch } from './stepper.mjs'

// ------------------------------------------------------------------------------------------------ config
export const BOTS = {
  seed: 101,
  matches: 3,
  out: 'captures/stepplay/bots',
  /** Real-time poll of the bot loop (ms between state reads). */
  pollMs: 3,
  /** A match that has not reached the result screen after this long (wall ms) is abandoned. */
  matchTimeoutMs: 75_000,
  /** Wait for the start / rematch text (wall ms). */
  startTimeoutMs: 20_000,
  /** After the result shows: wait until the Rematch text is on screen, then this long before tapping it. */
  rematchDelayMs: 400,
}

// ------------------------------------------------------------------------------------------------ rng
function rngFrom(seedText) {
  let h = 1779033703 ^ seedText.length
  for (let i = 0; i < seedText.length; i++) h = Math.imul(h ^ seedText.charCodeAt(i), 3432918353)
  let a = h >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const uni = (r, lo, hi) => lo + (hi - lo) * r()
function gauss(r, mean, sd, lo = -Infinity, hi = Infinity) {
  const u = Math.max(1e-9, r())
  const v = r()
  return Math.min(hi, Math.max(lo, mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)))
}

// ------------------------------------------------------------------------------------------------ profiles
// step(s, r) gets a state snapshot { now, phase, phaseStart, ex } (sim ms) and returns the press due now, if any:
// { pad: 'duck' | 'bap' | 'arena', hold, tag, fx?, fy? } (fx, fy: a spot inside the pad's box, 0..1).
// the spam and random profiles press from the round's intro on, like a player who mashes as soon as the fight shows
const FIGHT = new Set(['intro', 'chew', 'shield', 'warning', 'gap', 'reply', 'recover'])
class Planner {
  constructor() {
    this.plans = []
  }
  add(p) {
    this.plans.push(p)
  }
  due(now) {
    let best = -1
    for (let i = 0; i < this.plans.length; i++) if (this.plans[i].at <= now && (best < 0 || this.plans[i].at < this.plans[best].at)) best = i
    return best < 0 ? null : this.plans.splice(best, 1)[0]
  }
}
export const PROFILES = {
  careful: {
    label: 'DUCK 230 +/- 50 ms after the warning starts, BAP 200 +/- 60 ms into the reply (privileged timing)',
    privileged: true,
    make: () => {
      const pl = new Planner()
      let warn = NaN
      let reply = NaN
      return (s, r) => {
        if (s.phase === 'warning' && s.phaseStart !== warn) {
          warn = s.phaseStart
          pl.add({ at: s.phaseStart + gauss(r, 230, 50, 120, 700), pad: 'duck', hold: gauss(r, 60, 15, 30, 120), tag: 'reaction', ref: s.phaseStart })
        }
        if (s.phase === 'reply' && s.phaseStart !== reply) {
          reply = s.phaseStart
          pl.add({ at: s.phaseStart + gauss(r, 200, 60, 80, 800), pad: 'bap', hold: gauss(r, 60, 15, 30, 120), tag: 'reply', ref: s.phaseStart })
        }
        return pl.due(s.now)
      }
    },
  },
  beginner: {
    label: '380 +/- 120 ms reactions, 20% early ducks, 15% missed warnings, an idle BAP in 35% of chews (privileged timing)',
    privileged: true,
    make: () => {
      const pl = new Planner()
      let warn = NaN
      let reply = NaN
      let ex = NaN
      return (s, r) => {
        if (s.phase === 'chew' && s.ex !== ex) {
          ex = s.ex
          if (r() < 0.2) pl.add({ at: s.phaseStart + uni(r, 250, 900), pad: 'duck', hold: gauss(r, 70, 20, 30, 150), tag: 'early' })
          if (r() < 0.35) pl.add({ at: s.phaseStart + uni(r, 150, 1100), pad: 'bap', hold: gauss(r, 70, 20, 30, 150), tag: 'idle bap' })
        }
        if (s.phase === 'warning' && s.phaseStart !== warn) {
          warn = s.phaseStart
          if (r() >= 0.15) pl.add({ at: s.phaseStart + gauss(r, 380, 120, 150, 1000), pad: 'duck', hold: gauss(r, 70, 20, 30, 150), tag: 'reaction', ref: s.phaseStart })
        }
        if (s.phase === 'reply' && s.phaseStart !== reply) {
          reply = s.phaseStart
          pl.add({ at: s.phaseStart + gauss(r, 380, 120, 120, 1300), pad: 'bap', hold: gauss(r, 70, 20, 30, 150), tag: 'reply', ref: s.phaseStart })
        }
        return pl.due(s.now)
      }
    },
  },
  masher: {
    label: 'alternate DUCK and BAP every 90-140 ms from the fight start',
    make: () => {
      let next = -Infinity
      let k = 0
      return (s, r) => {
        if (!FIGHT.has(s.phase) || s.now < next) return null
        next = s.now + uni(r, 90, 140)
        k ^= 1
        return { pad: k ? 'duck' : 'bap', hold: 40, tag: 'mash' }
      }
    },
  },
  duckspam: {
    label: 'DUCK every 120 ms from the fight start',
    make: () => {
      let next = -Infinity
      return (s) => {
        if (!FIGHT.has(s.phase) || s.now < next) return null
        next = s.now + 120
        return { pad: 'duck', hold: 40, tag: 'spam' }
      }
    },
  },
  bapspam: {
    label: 'BAP every 120 ms from the fight start',
    make: () => {
      let next = -Infinity
      return (s) => {
        if (!FIGHT.has(s.phase) || s.now < next) return null
        next = s.now + 120
        return { pad: 'bap', hold: 40, tag: 'spam' }
      }
    },
  },
  idle: {
    label: 'never presses',
    make: () => () => null,
  },
  kid: {
    label: '1-3 random taps a second anywhere on a pad (70% the bigger pad), sometimes the arena',
    make: () => {
      let next = -Infinity
      return (s, r, big) => {
        if (!FIGHT.has(s.phase) || s.now < next) return null
        next = s.now + uni(r, 333, 1000)
        const x = r()
        const pad = x < 0.1 ? 'arena' : x < 0.73 ? big : big === 'duck' ? 'bap' : 'duck'
        return { pad, hold: uni(r, 60, 180), tag: 'kid', fx: uni(r, 0.15, 0.85), fy: uni(r, 0.2, 0.8) }
      }
    },
  },
}

// ------------------------------------------------------------------------------------------------ page probe
/**
 * Init script: press-to-visible-answer latency of the pads, measured in the page on the real clock. A press counts as
 * answered only by an animation of its own: the HUD restarts the pad's squash (or, with reduced motion, the face's dip)
 * for every press it accepts, so the probe notes the pad's animations before the game's handler runs (capture phase)
 * and waits for a new one. A squash still running from an earlier press does not answer a later one.
 */
function latencyProbe() {
  if (window.top !== window || window.__botLat) return
  const lat = { pending: [], samples: [], misses: [] }
  window.__botLat = lat
  const parts = (pad) => ({ body: pad.querySelector('.cbh-pad__body'), face: pad.querySelector('.cbh-pad__face') })
  const animsOf = (q) => [...(q.body ? q.body.getAnimations() : []), ...(q.face ? q.face.getAnimations() : [])]
  window.addEventListener(
    'pointerdown',
    (e) => {
      const pad = e.target instanceof Element ? e.target.closest('.cbh-pad') : null
      if (!pad) return
      const q = parts(pad)
      lat.pending.push({ kind: pad.classList.contains('cbh-pad--duck') ? 'duck' : 'bap', ts: e.timeStamp, el: pad, q, before: new Set(animsOf(q)), frames: 0 })
    },
    { capture: true, passive: true },
  )
  const loop = (t) => {
    const now = performance.now()
    for (let i = lat.pending.length - 1; i >= 0; i--) {
      const p = lat.pending[i]
      p.frames++
      const { body, face } = p.q
      const cb = body ? getComputedStyle(body) : null
      const visible = !!cb && cb.visibility === 'visible' && Number(getComputedStyle(p.el).opacity) > 0.5
      // this press's own answer: an animation on the body or face that was not there before the press
      const own = animsOf(p.q).some((a) => !p.before.has(a))
      // the pressed look: the squash (a transform on the body) or, with reduced motion, the face's dip
      const pressed = own && !!cb && (cb.transform !== 'none' || (face && Number(getComputedStyle(face).opacity) < 0.99))
      if (visible && pressed) {
        lat.samples.push({ kind: p.kind, rafMs: t - p.ts, cbMs: now - p.ts, frames: p.frames })
        lat.pending.splice(i, 1)
      } else if (p.frames > 30) {
        // visibility first: a pad that is not drawn (the vanishing pad) is reported as that. Measured on the base build:
        // in that state the body's computed visibility is hidden and its getAnimations() lists no new squash either
        // (own and visible both false), so own-first would call it a refused press. Both flags are kept.
        lat.misses.push({ kind: p.kind, ts: p.ts, own, visible, why: !visible ? 'pad body not visible' : !own ? 'no answer of its own (no new squash) in 30 frames' : 'no pressed look in 30 frames' })
        lat.pending.splice(i, 1)
      }
    }
    requestAnimationFrame(loop)
  }
  requestAnimationFrame(loop)
}

// ------------------------------------------------------------------------------------------------ helpers
const median = (a) => pct(a, 50)
function pct(a, p) {
  if (!a.length) return null
  const s = [...a].sort((x, y) => x - y)
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))]
}
const r1 = (v) => (v === null || v === undefined || Number.isNaN(v) ? null : Math.round(v * 10) / 10)
const snap = () => {
  const cb = window.__catbeef
  if (!cb) return null
  const st = cb.state()
  return { now: cb.now(), mode: cb.mode(), phase: st.phase, phaseStart: st.phaseStart, ex: st.ex, clockStart: st.clockStart, nerve: st.nerve, outcome: st.outcome }
}

/** One finger: a press waits for the previous lift. */
class Finger {
  constructor(cdp) {
    this.cdp = cdp
    this.up = Promise.resolve()
    this.sent = 0
  }
  async press(x, y, holdMs) {
    await this.up
    await touch(this.cdp, 'touchStart', x, y)
    this.sent++
    this.up = sleep(Math.max(0, holdMs)).then(() => touch(this.cdp, 'touchEnd', x, y))
  }
}

async function tapText(page, finger, text, timeoutMs) {
  const end = Date.now() + timeoutMs
  for (;;) {
    const f = await page.evaluate((t) => window.__stepplay.findText(t).filter((x) => x.exact), text)
    if (f.length) {
      await finger.press(f[0].x, f[0].y, 50)
      await finger.up
      return f[0]
    }
    if (Date.now() > end) return null
    await sleep(25)
  }
}

// ------------------------------------------------------------------------------------------------ one profile
async function runProfile(browser, name, o) {
  const prof = PROFILES[name]
  const dir = join(o.out, name)
  mkdirSync(dir, { recursive: true })
  const vp = o.vp
  const ctxOpts = o.video ? { recordVideo: { dir: join(dir, 'video-raw'), size: vp } } : {}
  const context = await browser.newContext({ viewport: vp, deviceScaleFactor: o.dpr, hasTouch: true, isMobile: true, screen: vp, ...ctxOpts })
  await context.addInitScript(pageScript, { stepped: false, hudControl: CONFIG.arena.hudControl })
  await context.addInitScript(latencyProbe)
  if (!o.lesson) await context.addInitScript(() => localStorage.setItem('catbeef.lessonDone', '1'))
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 200)))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 200))
  })
  const cdp = await context.newCDPSession(page)
  const finger = new Finger(cdp)
  await page.goto(gameUrl(o.url, o.seed), { waitUntil: 'load' })
  await page.waitForFunction(() => window.__catbeef?.ready === true, null, { timeout: 120_000 })
  const rng = rngFrom(`${name}:${o.seed}`)
  const matches = []
  for (let m = 0; m < o.matches; m++) {
    const startText = m === 0 ? CONFIG.texts.start : CONFIG.texts.rematch
    if (m > 0) await sleep(BOTS.rematchDelayMs)
    await page.evaluate(() => {
      window.__botLat.samples.length = 0
      window.__botLat.misses.length = 0
      window.__botLat.pending.length = 0
    })
    // the referee's copy of the game's logs for this match (the game keeps only its last 400 events, 200 presses)
    const tap = new EventTap()
    const simFrom = await page.evaluate(() => window.__catbeef.now())
    tap.t = simFrom
    const sentFrom = finger.sent
    const sent = []
    const tapped = await tapText(page, finger, startText, BOTS.startTimeoutMs)
    const wall0 = Date.now()
    const rec = { match: m + 1, start: startText, outcome: 'abandoned', reason: null, koMs: null, nerve: null, presses: 0, touches: 0, reactions: [], latency: null, misses: [] }
    if (!tapped) {
      rec.reason = `no visible "${startText}"`
      matches.push(rec)
      break
    }
    const step = prof.make()
    // the bigger pad (kid): by its box
    const duckBox = await locatePad(page, 'duck', vp)
    const bapBox = await locatePad(page, 'bap', vp)
    const big = duckBox.w * duckBox.h >= bapBox.w * bapBox.h ? 'duck' : 'bap'
    let clockStart = NaN
    let s = null
    // wait for the new round to be live (its phase leaves 'over')
    for (;;) {
      s = await page.evaluate(snap)
      if (s && s.mode === 'fight' && s.phase !== 'over') break
      if (Date.now() - wall0 > 5000) break
      await sleep(BOTS.pollMs)
    }
    let pulled = Date.now()
    for (;;) {
      s = await page.evaluate(snap)
      if (!s || s.phase === 'over') break
      if (Date.now() - pulled > 250) {
        await tap.pull(page)
        pulled = Date.now()
      }
      if (Number.isFinite(s.clockStart)) clockStart = s.clockStart
      if (Date.now() - wall0 > BOTS.matchTimeoutMs) {
        rec.reason = 'match timeout'
        break
      }
      const p = step(s, rng, big)
      if (p) {
        const box = p.pad === 'duck' ? duckBox : p.pad === 'bap' ? bapBox : null
        let x
        let y
        if (box && p.fx !== undefined) {
          x = Math.round(box.x - box.w / 2 + box.w * p.fx)
          y = Math.round(box.y - box.h / 2 + box.h * p.fy)
        } else {
          const at = box ?? (await locatePad(page, 'arena', vp))
          x = at.x
          y = at.y
        }
        sent.push([p.pad, Math.round(s.now), Math.round(p.hold ?? 50)])
        await finger.press(x, y, p.hold ?? 50)
      }
      await sleep(BOTS.pollMs)
    }
    await finger.up
    // the referee's read of the round just played
    await sleep(100)
    await tap.pull(page)
    const lat = await page.evaluate(() => ({ samples: window.__botLat.samples.slice(), misses: window.__botLat.misses.slice() }))
    const evs = tap.events.filter((e) => e.mode === 'fight')
    const start = evs.find((e) => e.type === 'roundStart')
    const end = evs.find((e) => e.type === 'roundEnd')
    if (end) {
      rec.outcome = end.outcome
      rec.reason = end.reason
      rec.nerve = end.nerve
      if (end.reason === 'ko' && Number.isFinite(clockStart)) rec.koMs = Math.round(end.t - clockStart)
    }
    const t0 = start ? start.t : -Infinity
    const t1 = end ? end.t + 1 : Infinity
    const mine = tap.pressList().filter((p) => p.t >= t0 && p.t <= t1)
    rec.presses = mine.length
    // the press logs, ms from the round start: what the bot sent ([pad, decided at, hold]) and what the game took
    const zero = Number.isFinite(t0) ? t0 : 0
    rec.sentLog = sent.map(([pad, t, h]) => [pad, Math.round(t - zero), h])
    rec.pressLog = mine.map((p) => [p.kind, Math.round(p.t - zero)])
    rec.touches = finger.sent - sentFrom - 1 // minus the start tap
    // achieved reaction to each warning: its first DUCK within 1 s
    for (const e of evs.filter((x) => x.type === 'tellStart' && !x.held)) {
      const d = mine.find((p) => p.kind === 'duck' && p.t >= e.t && p.t < e.t + 1000)
      rec.reactions.push(d ? Math.round(d.t - e.t) : null)
    }
    rec.counts = {}
    for (const e of evs) if (['quickSlap', 'doubleSlap', 'bigSlap', 'struck', 'dodge', 'clack', 'whiff', 'earlyDuck'].includes(e.type)) rec.counts[e.type] = (rec.counts[e.type] ?? 0) + 1
    const cb = lat.samples.map((x) => x.cbMs)
    const raf = lat.samples.map((x) => x.rafMs)
    rec.latency = { n: cb.length, medianMs: r1(median(cb)), p95Ms: r1(pct(cb, 95)), rafMedianMs: r1(median(raf)), rafP95Ms: r1(pct(raf, 95)), frames: lat.samples.map((x) => x.frames) }
    rec.latencySamples = cb.map((v) => r1(v))
    rec.misses = lat.misses
    rec.events = evs.length
    rec.wallMs = Date.now() - wall0
    matches.push(rec)
    console.log(`${name} #${m + 1}: ${rec.outcome} (${rec.reason}) nerve ${JSON.stringify(rec.nerve)} presses ${rec.presses} latency p50 ${rec.latency.medianMs} p95 ${rec.latency.p95Ms} ms (n ${rec.latency.n}, misses ${rec.misses.length})`)
    // wait for the result screen (the Rematch text) before the next match
    const wait0 = Date.now()
    while (Date.now() - wait0 < 20_000) {
      const ok = await page.evaluate((t) => window.__stepplay.findText(t).some((f) => f.exact), CONFIG.texts.rematch)
      if (ok) break
      await sleep(50)
    }
    rec.resultShownWallMs = Date.now() - wall0
  }
  const videoRaw = o.video ? page.video() : null
  await context.close()
  let video = null
  if (videoRaw) {
    const raw = await videoRaw.path()
    const mp4 = join(dir, 'match.mp4')
    const v = spawnSync(CONFIG.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', raw, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '24', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-movflags', '+faststart', mp4], { encoding: 'utf8' })
    video = v.status === 0 ? mp4 : null
    if (video) rmSync(join(dir, 'video-raw'), { recursive: true, force: true })
  }
  return { profile: name, label: prof.label, privileged: !!prof.privileged, seed: o.seed, matches, errors: errors.slice(0, 20), video }
}

// ------------------------------------------------------------------------------------------------ report
/** Touches sent and presses the game logged (EventTap pulls the game's 200-press log every 250 ms, so none are lost). */
const pressCell = (touches, logged) => `${touches} (${logged})`
function tableRow(m) {
  const n = m.nerve ? `${m.nerve.mango} / ${m.nerve.cash}` : 'n/a'
  const reac = m.reactions.filter((x) => x !== null)
  const c = m.counts ?? {}
  const hits = `${c.quickSlap ?? 0} / ${c.doubleSlap ?? 0} / ${c.bigSlap ?? 0}`
  return `| ${m.match} | ${m.start} | ${m.outcome} | ${m.reason ?? ''} | ${m.koMs === null ? '' : (m.koMs / 1000).toFixed(1) + ' s'} | ${pressCell(m.touches, m.presses)} | ${n} | ${c.dodge ?? 0} / ${c.struck ?? 0} | ${hits} | ${reac.length ? median(reac) : ''} | ${m.latency?.medianMs ?? ''} / ${m.latency?.p95Ms ?? ''} (n ${m.latency?.n ?? 0}) | ${m.misses.length} |`
}
function profileMd(r) {
  const head = `### ${r.profile}${r.privileged ? ' (scripted, privileged warning timing)' : ' (scripted)'}\n\n${r.label}. Seed ${r.seed}, real time, headless Edge on a shared desktop (not a phone).\n\n| Match | Start | Outcome | End | KO time | Touches (game-logged presses) | Nerve Mango / Cash | Dodges / struck | Quick / double / big slaps | Median DUCK reaction (ms) | Press-to-pad latency p50 / p95 (ms) | Presses with no pad answer |\n|---|---|---|---|---|---|---|---|---|---|---|---|`
  return `${head}\n${r.matches.map(tableRow).join('\n')}\n`
}
function totals(r) {
  const ms = r.matches
  const lat = ms.flatMap((m) => m.latencySamples ?? [])
  return {
    profile: r.profile,
    matches: ms.length,
    wins: ms.filter((m) => m.outcome === 'win').length,
    losses: ms.filter((m) => m.outcome === 'loss').length,
    ties: ms.filter((m) => m.outcome === 'tie').length,
    timeouts: ms.filter((m) => m.reason === 'timeout').length,
    kos: ms.filter((m) => m.reason === 'ko').length,
    abandoned: ms.filter((m) => m.outcome === 'abandoned').length,
    medianKoS: median(ms.filter((m) => m.koMs !== null).map((m) => m.koMs / 1000)),
    touches: ms.reduce((a, m) => a + m.touches, 0),
    endNerve: ms.map((m) => (m.nerve ? `${m.nerve.mango}-${m.nerve.cash}` : 'n/a')).join(', '),
    latencyN: lat.length,
    latencyMedianMs: r1(median(lat)),
    latencyP95Ms: r1(pct(lat, 95)),
    padNotShown: ms.reduce((a, m) => a + m.misses.length, 0),
  }
}
function writeReport(out, results, o) {
  const tot = results.map(totals)
  const md = [
    '# Cat Beef scripted players (bots.mjs)',
    '',
    `Scripted players, not people. Real time through CDP touch events, headless Edge${o.browser ? ` ${o.browser}` : ''} on a shared desktop (other agents load the same CPU and GPU), viewport ${o.vp.width}x${o.vp.height} @${o.dpr}x, seed ${o.seed}${o.lesson ? '' : ', lesson already done'}. careful and beginner read the warning from game state (privileged timing). Latency: pointerdown to the first animation frame whose pad is visible and shows a pressed look of its own (a squash the press started; one still running from an earlier press does not count), measured in the page (rAF callback time minus event timeStamp); not event-to-next-paint, not touch-to-photon. Presses with no pad answer: pad presses with no visible squash of their own within 30 frames (the press was refused, or the pad was not drawn).`,
    '',
    '| Profile | Matches | Wins | Losses | Ties | Timeouts | KOs | Median KO (s) | Nerve at the end (Mango-Cash) | Touches | Latency p50 / p95 ms (n) | Presses with no pad answer |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|',
    ...tot.map((t) => `| ${t.profile} | ${t.matches} | ${t.wins} | ${t.losses} | ${t.ties} | ${t.timeouts} | ${t.kos} | ${t.medianKoS === null ? '' : t.medianKoS.toFixed(1)} | ${t.endNerve} | ${t.touches} | ${t.latencyMedianMs ?? ''} / ${t.latencyP95Ms ?? ''} (${t.latencyN}) | ${t.padNotShown} |`),
    '',
    ...results.map(profileMd),
  ].join('\n')
  writeFileSync(join(out, 'summary.md'), md)
  writeFileSync(join(out, 'summary.json'), JSON.stringify({ options: { ...o, out: undefined }, totals: tot, at: new Date().toISOString() }, null, 1))
  return { md, tot }
}

async function main() {
  const a = parseArgs(process.argv.slice(2))
  const names = !a.profile || a.profile === 'all' ? Object.keys(PROFILES) : a.profile.split(',')
  for (const n of names) if (!PROFILES[n]) throw new Error(`unknown profile ${n} (${Object.keys(PROFILES).join(', ')}, all)`)
  const o = {
    url: a.url ?? CONFIG.url,
    out: resolve(a.out ?? BOTS.out),
    matches: Number(a.matches ?? BOTS.matches),
    seed: Number(a.seed ?? BOTS.seed),
    video: a.video === 'true',
    lesson: a.lesson === 'true',
    vp: parseViewport(a.viewport ?? CONFIG.viewport),
    dpr: Number(a.dpr ?? CONFIG.dpr),
  }
  mkdirSync(o.out, { recursive: true })
  if (a.report === 'true') {
    // rebuild summary.md from the <profile>.json files already in --out
    const results = names.filter((n) => existsSync(join(o.out, `${n}.json`))).map((n) => JSON.parse(readFileSync(join(o.out, `${n}.json`), 'utf8')))
    for (const r of results) writeFileSync(join(o.out, `${r.profile}.md`), profileMd(r))
    const { md, tot } = writeReport(o.out, results, { ...o, seed: results[0]?.seed ?? o.seed })
    console.log(md.split('\n').slice(0, 6 + tot.length).join('\n'))
    return
  }
  const browser = await launchBrowser(CONFIG)
  o.browser = browser.version()
  const results = []
  try {
    for (const n of names) {
      const r = await runProfile(browser, n, o)
      results.push(r)
      writeFileSync(join(o.out, `${n}.json`), JSON.stringify(r, null, 1))
      writeFileSync(join(o.out, `${n}.md`), profileMd(r))
    }
  } finally {
    await browser.close().catch(() => undefined)
  }
  const { md, tot } = writeReport(o.out, results, o)
  console.log(md.split('\n').slice(0, 6 + tot.length).join('\n'))
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
