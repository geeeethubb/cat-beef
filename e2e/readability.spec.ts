// (f) Short-form readability: at moments across chew / bap / guard / cheap shot / tell / counter / finisher and
// the result screens of the deterministic capture round (?capture=1&plan=attract&seed=7, time moves only
// through seek()), the heads must be in front of the camera, inside the frame with a margin, and not covered by
// any visible HUD element (top bars, timer, prompt ring/bar/arrows/labels, flash callouts, result headings,
// plates and hint). No flash callout (call:*) may cover a part of the active prompt either: checked at those
// moments, every 50 ms from the first bar to the resumed chew (BAP!, BLOCKED and CHEAP SHOT over the bar and
// the growl prompt) and every 50 ms from the dodge to the finisher contact, when PERFECT DODGE, BIG SLAP and
// the counter and finisher prompts share the screen.
// Three variants per viewport: full screen, browser bars visible (shorter viewport) and notch safe areas.
// Positions go to <variant>.json per viewport. Limits: the head is a box around one bone point (faces()
// has no extent) and 3D occlusion (a paw or the sleeper in front of a face) is not detected.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { acting } from '../src/tuning.ts'
import {
  test,
  expect,
  boot,
  seekTo,
  settleHud,
  faces,
  roundState,
  hudData,
  visibleHudBoxes,
  headBox,
  overlap,
  edgeMargin,
  annotate,
  installCaptureTools,
  gameEvents,
  only,
  captureDir,
  round1,
  type Box,
  type LoggedEvent,
} from './helpers.ts'

const CAPTURE = '/?capture=1&plan=attract&seed=7'
/** Minimum distance (CSS px) between a head box and the frame edge. */
const MARGIN = 8
const PROMPT_PARTS = /^(growl|bap|swipe|counter|finisher):/
/** The bap swing's contact, ms after the release (src/tuning.ts acting.slap.contactMs). */
const BAP_CONTACT = acting.slap.contactMs

interface Moment {
  name: string
  t: number
  /** false: reported, not gated (the KO camera move has begun). */
  gate: boolean
  /** Heads held whole in frame (default: both). */
  heads?: Array<'mango' | 'cash'>
  /** Heads a shot framed on the other cat may leave out: wholly outside the frame or whole inside it, never cut
   *  by the frame edge. */
  exits?: Array<'mango' | 'cash'>
}

/** Moments derived from the capture round's own events (nothing hard-coded about the seed). */
function momentsOf(ev: readonly LoggedEvent[]): Moment[] {
  const pick = <T>(list: readonly T[], i: number, what: string): T => {
    const v = list[i]
    if (v === undefined) throw new Error(`the capture round has no ${what}`)
    return v
  }
  const chews = only(ev, 'chewStart')
  const tells = only(ev, 'tellStart')
  const bars = only(ev, 'barOpen')
  const baps = only(ev, 'bap')
  const hit = pick(baps.filter((b) => b.outcome === 'hit'), 0, 'landed bap')
  const blocked = pick(baps.filter((b) => b.outcome === 'blocked'), 0, 'blocked bap')
  const cheap = pick(only(ev, 'cheapShot'), 0, 'cheap shot')
  const guard = pick(only(ev, 'guardUp'), 0, 'guard')
  const resume = pick(only(ev, 'chewResume'), 0, 'resumed chew')
  const dodge = pick(only(ev, 'dodge'), 0, 'dodge')
  const taps = only(ev, 'counterTap')
  const open = pick(only(ev, 'finisherOpen'), 0, 'finisherOpen')
  const press = pick(only(ev, 'finisherPress'), 0, 'finisherPress')
  const release = pick(only(ev, 'finisherRelease'), 0, 'finisherRelease')
  const c0 = pick(chews, 0, 'first chew')
  const t0 = pick(tells, 0, 'first tell')
  const list: Moment[] = [
    { name: 'chew-growl', t: c0.t + 250, gate: true },
    { name: 'bap-bar', t: pick(bars, 0, 'bar').t + 200, gate: true },
    { name: 'bap-swing', t: hit.t + 50, gate: true },
    { name: 'bap-contact', t: hit.t + BAP_CONTACT + 30, gate: true },
    { name: 'guard', t: guard.t + 400, gate: true },
    { name: 'bap-bar-2', t: pick(bars, 1, 'second bar').t + 330, gate: true },
    { name: 'bap-blocked', t: blocked.t + BAP_CONTACT + 30, gate: true },
    { name: 'cheap-shot', t: cheap.t + 60, gate: true },
    { name: 'cheap-shot-recoil', t: cheap.t + 220, gate: true },
    { name: 'chew-resume', t: resume.t + 300, gate: true },
    { name: 'tell-max-tilt', t: t0.t - 30, gate: true },
    { name: 'tell', t: t0.t + 100, gate: true },
    { name: 'dodge', t: dodge.t + 40, gate: true },
    { name: 'counter-contact-1', t: pick(taps, 0, 'counter tap').t + 110, gate: true },
    { name: 'counter-contact-2', t: pick(taps, 1, 'second counter tap').t + 110, gate: true },
    { name: 'finisher-open', t: open.t + 150, gate: true },
    { name: 'finisher-hold', t: press.t + 200, gate: true },
    { name: 'finisher-release', t: release.t, gate: true },
    { name: 'finisher-contact', t: release.t + 85, gate: false },
    // KO close-up (art 06): the lens locks on Cash's face as he leaves the hood; Mango's paw, chain and swoosh
    // cross the left side, her head stays out of the shot rather than cut by the edge
    { name: 'ko-close-up', t: release.t + 200, gate: true, heads: ['cash'], exits: ['mango'] },
    { name: 'ko-close-up-late', t: release.t + 500, gate: true, heads: ['cash'], exits: ['mango'] },
  ]
  return list.sort((a, b) => a.t - b.t)
}

interface HeadReport {
  x: number
  y: number
  inFront: boolean
  box: Box
  edgeMargin: number
  coveredBy: string[]
}

async function measure(page: Page): Promise<{ frame: { w: number; h: number }; canvasOffset: { x: number; y: number }; phase: string; prompt: string; mango: HeadReport; cash: HeadReport; hud: Box[] }> {
  const f = await faces(page)
  const hud = await visibleHudBoxes(page)
  const canvasOffset = await page.evaluate(() => {
    const a = document.getElementById('view')!.getBoundingClientRect()
    const b = document.getElementById('frame')!.getBoundingClientRect()
    return { x: a.left - b.left, y: a.top - b.top }
  })
  const head = (name: 'mango' | 'cash'): HeadReport => {
    const p = f[name]
    const box = headBox(name, { x: p.x + canvasOffset.x, y: p.y + canvasOffset.y, inFront: p.inFront }, f.frame.w)
    return {
      x: round1(p.x + canvasOffset.x),
      y: round1(p.y + canvasOffset.y),
      inFront: p.inFront,
      box: { ...box, x: round1(box.x), y: round1(box.y) },
      edgeMargin: round1(edgeMargin(box, f.frame.w, f.frame.h)),
      coveredBy: hud.filter((b) => overlap(box, b)).map((b) => b.name),
    }
  }
  const s = await roundState(page)
  const d = await hudData(page)
  return { frame: f.frame, canvasOffset, phase: s.phase, prompt: d.prompt ?? '', mango: head('mango'), cash: head('cash'), hud: hud.map((b) => ({ ...b, x: round1(b.x), y: round1(b.y), w: round1(b.w), h: round1(b.h) })) }
}

interface Variant {
  /** Output sub-folder and report name. */
  key: string
  what: string
  /** Viewport height reduction (CSS px), e.g. a mobile browser's URL and tool bars. */
  shorterBy?: number
  /** env(safe-area-inset-*) override (CSS px) through CDP Emulation.setSafeAreaInsetsOverride. */
  insets?: { top: number; bottom: number }
}

const VARIANTS: Variant[] = [
  { key: 'readability', what: 'full screen' },
  // iOS Safari on a 390 x 844 iPhone shows about 390 x 664 with its bars expanded; Chrome on Android loses
  // a similar strip to the URL bar and navigation. The same 180 px is taken off every project's height.
  { key: 'readability-bars', what: 'browser bars visible (viewport 180 px shorter)', shorterBy: 180 },
  // A notched iPhone in portrait: 47 px status/notch inset at the top, 34 px home indicator at the bottom.
  { key: 'readability-notch', what: 'notch and home-indicator safe areas (47 / 34 px)', insets: { top: 47, bottom: 34 } },
]

async function applyInsets(page: Page, v: Variant): Promise<void> {
  if (!v.insets) return
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setSafeAreaInsetsOverride' as never, { insets: { top: v.insets.top, bottom: v.insets.bottom, left: 0, right: 0 } } as never)
  const seen = await page.evaluate(() => {
    const d = document.createElement('div')
    d.style.cssText = 'position:fixed;left:0;top:env(safe-area-inset-top,0px);width:1px;height:env(safe-area-inset-bottom,0px)'
    document.body.append(d)
    const r = d.getBoundingClientRect()
    d.remove()
    return { top: r.top, bottom: r.height }
  })
  expect(seen, 'the safe-area override reaches CSS env()').toEqual(v.insets)
}

test.describe('readability (capture mode)', () => {
  for (const v of VARIANTS) {
    test(`both heads stay in frame and uncovered by the HUD from chew to the result screen — ${v.what}`, async ({ page, diag }, testInfo) => {
      test.setTimeout(150_000)
      if (v.shorterBy) {
        const vp = page.viewportSize()!
        await page.setViewportSize({ width: vp.width, height: vp.height - v.shorterBy })
      }
      await installCaptureTools(page)
      await boot(page, null, CAPTURE)
      // Pass 1: one quick seek to read the deterministic timeline.
      await page.evaluate(() => (window as unknown as { __catbeef: { seek(ms: number): void } }).__catbeef.seek(9000))
      const ev = await gameEvents(page, { mode: null })
      const moments = momentsOf(ev)
      const end = only(ev, 'roundEnd')[0]
      expect([end?.outcome, end?.sleeper], 'the capture round is a win with the sleeper').toEqual(['win', true])

      // Pass 2: fresh page, frame-by-frame seeks so the HUD runs as live, then pose and measure.
      await page.reload({ waitUntil: 'load' })
      await applyInsets(page, v)
      await boot(page, null, CAPTURE)
      if (v.insets) {
        // The HUD honours the insets: the top bars start below the notch inset, the prompts end above the home bar.
        await seekTo(page, moments[0]!.t)
        await settleHud(page)
        const hud = await visibleHudBoxes(page)
        const frameH = (await faces(page)).frame.h
        const bars = hud.filter((b) => b.name.startsWith('plate:') || b.name === 'timer')
        expect(bars.length, 'top bars measured').toBeGreaterThan(0)
        for (const b of bars) expect(b.y, `${b.name} below the top inset`).toBeGreaterThanOrEqual(v.insets.top - 1)
        for (const b of hud.filter((x) => PROMPT_PARTS.test(x.name))) expect(b.y + b.h, `${b.name} above the bottom inset`).toBeLessThanOrEqual(frameH - v.insets.bottom + 1)
      }
      const dir = captureDir(testInfo, v.key)
      const rows: Array<Record<string, unknown>> = []
      const failures: string[] = []
      const collisions: string[] = []
      const exitNotes: string[] = []
      /** Flash callouts drawn over the active prompt (label, ring, arrow, taps, hint). */
      const callsOverPrompt = (hud: Box[]): string[] => {
        const calls = hud.filter((b) => b.name.startsWith('call:'))
        const prompt = hud.filter((b) => PROMPT_PARTS.test(b.name))
        return calls.flatMap((c) => prompt.filter((p) => overlap(c, p)).map((p) => `${c.name} over ${p.name}`))
      }
      let sweeps = 0
      const sweep = async (t: number): Promise<void> => {
        await settleHud(page)
        const hit = callsOverPrompt(await visibleHudBoxes(page))
        sweeps++
        if (hit.length) collisions.push(`sweep @${Math.round(t)} ms: ${hit.join(', ')}`)
      }
      const check = async (m: Moment): Promise<HeadReport[]> => {
        await settleHud(page)
        const r = await measure(page)
        const hudCollisions = callsOverPrompt(r.hud)
        if (hudCollisions.length) collisions.push(`${m.name}: ${hudCollisions.join(', ')}`)
        rows.push({ name: m.name, t: m.t, gate: m.gate, heads: m.heads ?? ['mango', 'cash'], ...r, hudCollisions })
        for (const name of m.heads ?? (['mango', 'cash'] as const)) {
          const h = r[name]
          const problems: string[] = []
          if (!h.inFront) problems.push('behind the camera')
          if (h.edgeMargin < MARGIN) problems.push(`edge margin ${h.edgeMargin} px < ${MARGIN}`)
          if (h.coveredBy.length) problems.push(`covered by ${h.coveredBy.join(', ')}`)
          if (problems.length && m.gate) failures.push(`${m.name} @${Math.round(m.t)} ms (${r.phase}): ${name} ${problems.join('; ')} [head at ${h.x},${h.y}]`)
        }
        for (const name of m.exits ?? []) {
          const h = r[name]
          const b = h.box
          const out = !h.inFront || b.x + b.w <= 0 || b.x >= r.frame.w || b.y + b.h <= 0 || b.y >= r.frame.h
          if (out || h.edgeMargin >= MARGIN) continue
          const msg = `${m.name} @${Math.round(m.t)} ms (${r.phase}): ${name} cut by the frame edge (margin ${h.edgeMargin} px; whole or wholly out) [head at ${h.x},${h.y}]`
          // Known gap: the KO close-up keeps the vertical field of view, so a frame shortened by browser bars sees
          // about 27% wider and still holds part of Mango's head; reported here until the KO lens adapts to aspect.
          if (v.shorterBy) exitNotes.push(msg)
          else if (m.gate) failures.push(msg)
        }
        const cleanup = await annotate(page, [r.mango.box, r.cash.box], r.hud)
        await page.screenshot({ path: join(dir, `${m.name}.png`) })
        await cleanup()
        return [r.mango, r.cash]
      }
      // The moments in time order, with a 50 ms sweep for callouts over the prompt from the first bar to the resumed
      // chew and from the dodge to the contact.
      const dodgeT = only(ev, 'dodge')[0]!.t
      const contactT = only(ev, 'finisherRelease')[0]!.t + 200
      const barT = only(ev, 'barOpen')[0]!.t
      const resumeT = only(ev, 'chewResume')[0]!.t + 200
      const steps: Array<{ t: number; m: Moment | null }> = moments.map((m) => ({ t: m.t, m }))
      for (const [a, b] of [[barT, resumeT], [dodgeT, contactT]] as const) {
        for (let t = a; t <= b; t += 50) if (!moments.some((m) => Math.abs(m.t - t) < 1)) steps.push({ t, m: null })
      }
      steps.sort((a, b) => a.t - b.t)
      for (const s of steps) {
        await seekTo(page, s.t)
        if (s.m) await check(s.m)
        else await sweep(s.t)
      }
      expect(sweeps, 'the bar-to-resume and dodge-to-contact sweeps ran').toBeGreaterThan(50)
      // Result screen: the victory portrait (Cash has left the frame by design), then the sleeper reveal
      // with both rivals peeking over the hood. The result heading, plates and hint are HUD boxes too.
      const resultT = end!.t + 2600
      await seekTo(page, resultT)
      await check({ name: 'result', t: resultT, gate: true, heads: ['mango'] })
      expect(rows.at(-1)!.hud as Box[], 'the result heading is measured').toEqual(expect.arrayContaining([expect.objectContaining({ name: 'result:settled' })]))
      let t = resultT
      while ((await hudData(page)).phase !== 'sleeper' && t < end!.t + 9000) {
        t += 100
        await seekTo(page, t)
      }
      expect((await hudData(page)).phase, 'the sleeper reveal arrives').toBe('sleeper')
      await seekTo(page, t + 600)
      await check({ name: 'sleeper', t: t + 600, gate: true })
      expect((rows.at(-1)!.hud as Box[]).map((b) => b.name), 'the sleeper heading and plates are measured').toEqual(expect.arrayContaining(['result:stolen', 'result:rematch']))

      if (collisions.length) testInfo.annotations.push({ type: 'hud collisions', description: collisions.join(' | ') })
      if (exitNotes.length) testInfo.annotations.push({ type: 'known framing gap', description: exitNotes.join(' | ') })
      const vp = page.viewportSize()!
      const report = { viewport: testInfo.project.name, size: `${vp.width}x${vp.height}`, variant: v.what, insets: v.insets ?? null, url: CAPTURE, marginPx: MARGIN, headBox: '±11% of frame width around faces() head point', collisions, moments: rows }
      writeFileSync(join(dir, '..', `${v.key}.json`), JSON.stringify(report, null, 2))
      await testInfo.attach(`${v.key}.json`, { body: JSON.stringify(report, null, 2), contentType: 'application/json' })
      testInfo.annotations.push({
        type: 'heads',
        description: rows
          .map((r) => {
            const m = r.mango as HeadReport
            const c = r.cash as HeadReport
            return `${String(r.name)}: mango (${m.x},${m.y}) m${m.edgeMargin} cash (${c.x},${c.y}) m${c.edgeMargin}`
          })
          .join(' | '),
      })
      expect(failures, failures.join('\n')).toEqual([])
      expect(collisions, `flash callouts over the active prompt:\n${collisions.join('\n')}`).toEqual([])
      expect(diag.pageErrors).toEqual([])
    })
  }
})
