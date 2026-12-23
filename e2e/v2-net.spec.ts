// A regression net for the V2 HUD and input fixes of review cycles 1 to 3 (C3-03), at this phone size: the title tap
// acting on the press, the callouts that give way (no reel callouts over the title, none left on Cash's next cue), the
// shield hint's fade, the DUCK glow (each warning until two real perfect ducks, across rematches and reloads, reset
// by Help > Practice), the per-hint picture cards, the lesson's BAP pad going dark after its free bap, YOU WIN
// shrinking to a badge under HOOD STOLEN, and Cash's cocked warning paw inside the frame for the whole warning.
// Paths name their controls (?controls=beginner or a V2 capture plan), so boot() leaves them alone.
import type { Page } from '@playwright/test'
import { beginner as B } from '../src/tuning.ts'
import { beginner as RULES } from '../combat.mjs'
import { test, expect, boot, startFight, gameEvents, only, waitEvent, waitUntil, viewport, type Box, type Ev, type FakeClock } from './helpers.ts'

const V2 = '/?controls=beginner&seed=7'
const DONE = { 'catbeef.lessonDone': '1' }
const DUCKS_KEY = 'catbeef.duckPromptLeft'

interface NetView {
  screen: string
  v2: { pads: boolean; lit: 'bap' | 'duck' | null; nudge: 'bap' | 'duck' | null; lesson: string | null } | null
}
type NetWindow = {
  __catbeef: {
    hudView(): NetView
    now(): number
    seek(ms: number): void
    events(): Array<{ type: string; t: number; [k: string]: unknown }>
    faces(): { frame: { w: number; h: number }; cashPaws: Record<'L' | 'R', { x: number; y: number; inFront: boolean }> }
  }
}

/** Storage this context starts with, written once before the first document (reloads keep what the game wrote). */
async function seedStorage(page: Page, kv: Record<string, string>): Promise<void> {
  await page.addInitScript((kv: Record<string, string>) => {
    if (sessionStorage.getItem('e2e.seeded')) return
    sessionStorage.setItem('e2e.seeded', '1')
    for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v)
  }, kv)
}
const hudView = (page: Page): Promise<NetView> => page.evaluate(() => (window as unknown as NetWindow).__catbeef.hudView())
const stored = (page: Page, k: string): Promise<string | null> => page.evaluate((k) => localStorage.getItem(k), k)
const v2data = (page: Page, k: string): Promise<string | undefined> => page.evaluate((k) => (document.querySelector('.cbh-v2') as HTMLElement).dataset[k], k)

/** Viewport box of the first element matching `sel` while it is on screen (visible, opacity over 5 %), else null. */
function box(page: Page, sel: string): Promise<Box | null> {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel)
    if (!el) return null
    const r = el.getBoundingClientRect()
    let o = 1
    for (let e: Element | null = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity)
    if (r.width < 1 || r.height < 1 || getComputedStyle(el).visibility !== 'visible' || o < 0.05) return null
    return { name: sel, x: r.left, y: r.top, w: r.width, h: r.height }
  }, sel)
}
const mid = (b: Box): { x: number; y: number } => ({ x: Math.round(b.x + b.w / 2), y: Math.round(b.y + b.h / 2) })

/** The DUCK nudge through the warning that starts at `tell` (until its swat or duck), sampled every frame. */
async function nudgeThroughWarning(page: Page, clock: FakeClock, tell: Ev<'tellStart'>): Promise<Set<string>> {
  const seen = new Set<string>()
  // waitEvent may already have stepped a frame past the tell (V3's quicker retaliation can put the warning between
  // two of its 16 ms steps): sample from wherever the clock is, never wind it back
  if ((await clock.now()) < tell.t + 16) await clock.to(tell.t + 16)
  for (let k = 0; k < 60; k++) {
    const after = (await gameEvents(page, { since: tell.t })).find((e) => (e.type === 'dodge' || e.type === 'struck' || e.type === 'earlyDuck') && e.t >= tell.t)
    if (after) break
    seen.add(`${(await hudView(page)).v2?.nudge ?? null}|${await v2data(page, 'nudge')}`)
    await clock.by(16)
  }
  return seen
}

test.describe('V2 regression net (paused page clock)', () => {
  test('the title tap acts on the press: the round (and a fresh device\'s free bap) starts on the pointerdown, before the finger lifts', async ({ page, clock, touch }) => {
    await seedStorage(page, {})
    await boot(page, clock, V2)
    const { width, height } = viewport(page)
    const t0 = await clock.now()
    await touch.down(Math.round(width / 2), Math.round(height * 0.55))
    const rs = only(await gameEvents(page), 'roundStart').at(-1)
    expect(rs, 'the press itself started the round').toBeTruthy()
    expect(rs!.t, 'at the press, not at the lift').toBe(t0)
    expect(rs!.lesson, 'a fresh device opens with the lesson').toBe(true)
    await clock.by(32)
    expect(only(await gameEvents(page, { since: rs!.t }), 'playBap').map((e) => [e.t - rs!.t, e.first]), 'the press is the free playful bap, with the finger still down').toEqual([[0, true]])
    // C2R1-08: its bap step has taken its free bap, so the BAP pad goes dark (a pad still lit read as "tap again")
    expect((await hudView(page)).v2?.lit, 'BAP dark after the free bap').toBe(null)
    expect(await v2data(page, 'lit')).toBe('')
    await touch.up()
    await clock.by(600)
    expect((await hudView(page)).v2?.lit, 'still dark through the rest of the bap step').toBe(null)
    await waitUntil(page, clock, async () => (await hudView(page)).v2?.lit ?? null, (l) => l === 'duck', { step: 16, maxMs: 6000, what: 'the duck step lights DUCK' })
    expect(only(await gameEvents(page, { since: rs!.t }), 'playBap').length, 'one press, one bap').toBe(1)
  })

  test('R3C2-12: a tap on the DUCK pad\'s place before the pads land (the frame after the title tap, rAF at 30 Hz) is DUCK, not BAP', async ({ page, clock, touch }) => {
    await seedStorage(page, DONE)
    await boot(page, clock, V2, { hz: 30 })
    const at = (sel: string): Promise<{ x: number; y: number }> =>
      page.evaluate((sel) => {
        const b = document.querySelector(sel)!.getBoundingClientRect()
        return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) }
      }, sel)
    // under load the page can report ready before the title's first 30 Hz frame has laid the HUD out (a pad with no box
    // measures at 0, 0): frames on the title are fine, the test is about the frame after the title tap
    for (let k = 0; k < 30; k++) {
      const w = await page.evaluate(() => document.querySelector('.cbh-pad--duck')!.getBoundingClientRect().width)
      if (w > 0) break
      await page.clock.runFor(34)
    }
    const duck = await at('.cbh-pad--duck')
    const bap = await at('.cbh-pad--bap')
    expect(duck.x > 0 && bap.x > duck.x, `both pads have their places on the title (DUCK ${duck.x}, BAP ${bap.x})`).toBe(true)
    const { width, height } = viewport(page)
    await touch.tap(Math.round(width / 2), Math.round(height * 0.55))
    // no frame has run since the title tap: the pads have not landed (not hit-testable yet)
    expect(await v2data(page, 'pads'), 'the pads are not up yet').toBe('0')
    await touch.tap(duck.x, duck.y, 1)
    await touch.tap(bap.x, bap.y, 2)
    await touch.tap(Math.round(width / 2), Math.round(height * 0.4), 3)
    await clock.by(40)
    const kinds = await page.evaluate(() => (window as unknown as { __catbeef: { presses(): Array<{ kind: string }> } }).__catbeef.presses().map((p) => p.kind))
    expect(kinds, 'DUCK where the DUCK pad stands, BAP on the BAP pad and in the arena').toEqual(['duck', 'bap', 'bap'])
  })

  test('no callouts over the title; a callout still up gives way to Cash\'s shoulder pulse (plan v2double)', async ({ page, clock, touch }) => {
    await seedStorage(page, DONE)
    await boot(page, clock, V2)
    // the reel plays under the title: its events earn no callout (C3-01), so the lane never shows there
    for (let k = 0; k < 120; k++) {
      await clock.by(50)
      expect(await box(page, '.cbh-v2call__t'), `no callout on the title (${k * 50} ms)`).toBeNull()
    }
    expect(only(await gameEvents(page, { mode: 'title' }), 'chewStart').length, 'the reel played meanwhile').toBeGreaterThan(0)
    await boot(page, clock, `${V2}&plan=v2double`)
    const rs = await startFight(page, touch)
    const slap = await waitEvent(page, clock, 'quickSlap', { since: rs.t, step: 16, maxMs: 6000 })
    await clock.to(slap.t + 50)
    await expect(page.locator('.cbh-v2call__t')).toHaveText('Quick slap!')
    expect(await box(page, '.cbh-v2call__t'), 'the quick slap callout shows').not.toBeNull()
    const pulse = await waitEvent(page, clock, 'pulse', { since: slap.t, step: 16, maxMs: 3000 })
    // the lane fades in 90 ms of wall clock from the pulse (a WAAPI fade): wait for it in real time
    await expect.poll(async () => box(page, '.cbh-v2call__t'), { message: 'the stale callout is gone on the pulse', timeout: 2000, intervals: [20, 50, 100] }).toBeNull()
    expect(pulse.n).toBe(1)
  })

  test('the shield hint fades when the shield drops (plan v2guard: a BAP into the guard)', async ({ page, clock, touch }) => {
    await seedStorage(page, DONE)
    await boot(page, clock, `${V2}&plan=v2guard`)
    const rs = await startFight(page, touch)
    const hint = await waitEvent(page, clock, 'hint', { since: rs.t, where: (e) => e.id === 'shield', step: 16, maxMs: 8000 })
    await clock.to(hint.t + 50)
    await expect(page.locator('.cbh-v2hint__t')).toHaveText('Paw up front: wait, then duck')
    expect(await v2data(page, 'hint')).toBe('1')
    const down = only(await gameEvents(page, { since: hint.t }), 'shieldDown')[0] ?? (await waitEvent(page, clock, 'shieldDown', { since: hint.t, step: 16, maxMs: 4000 }))
    expect(down.t - hint.t, 'the hint is still within its 2.6 s when the shield drops').toBeLessThan(2600)
    await clock.to(down.t + 32)
    expect(await v2data(page, 'hint'), 'the stale shield advice goes with the shield').toBe('0')
  })

  test('the DUCK glow: through each warning after a lesson until two real perfect ducks, across a reload; Help > Practice resets it', async ({ page, clock, touch }) => {
    test.setTimeout(180_000)
    await seedStorage(page, {})
    // a fresh device: the lesson, then plan lesson's clean exchanges (both swipes ducked)
    await boot(page, clock, `${V2}&plan=lesson`)
    const rs = await startFight(page, touch)
    expect(rs.lesson).toBe(true)
    const done = await waitEvent(page, clock, 'lessonStep', { since: rs.t, where: (e) => e.step === 'done', step: 32, maxMs: 20_000 })
    expect(await stored(page, DUCKS_KEY), 'the lesson arms the glow (stored)').toBe(String(B.duckPromptDucks))
    const tell1 = await waitEvent(page, clock, 'tellStart', { since: done.t, step: 16, maxMs: 8000 })
    expect([...(await nudgeThroughWarning(page, clock, tell1))], 'glow through the first real warning').toEqual(['duck|duck'])
    const dodge1 = await waitEvent(page, clock, 'dodge', { since: tell1.t, step: 16, maxMs: 2000 })
    expect(dodge1.lesson).toBeFalsy()
    await clock.by(32)
    expect(await stored(page, DUCKS_KEY), 'one real perfect duck to go (stored)').toBe(String(B.duckPromptDucks - 1))
    // a reload (a repeat visit: no lesson) keeps the count: the glow is still on in its first warning
    await boot(page, clock, `${V2}&plan=v2big`)
    const rs2 = await startFight(page, touch)
    expect(rs2.lesson, 'a repeat visit skips the lesson').toBe(false)
    const tell2 = await waitEvent(page, clock, 'tellStart', { since: rs2.t, step: 16, maxMs: 8000 })
    expect([...(await nudgeThroughWarning(page, clock, tell2))], 'glow through the first warning after the reload').toEqual(['duck|duck'])
    const dodge2 = await waitEvent(page, clock, 'dodge', { since: tell2.t, step: 16, maxMs: 2000 })
    await clock.to(dodge2.t + 32)
    expect(await stored(page, DUCKS_KEY), 'two real perfect ducks: the glow is done').toBe('0')
    const tell3 = await waitEvent(page, clock, 'tellStart', { since: dodge2.t + 1, step: 16, maxMs: 8000 })
    expect([...(await nudgeThroughWarning(page, clock, tell3))], 'no glow once two real perfect ducks are made').toEqual(['null|'])
    // Help > Practice: the lesson again, and with it the glow
    await page.keyboard.press('KeyH')
    await clock.by(32) // the card opens on the next frame (the page clock is paused)
    await expect(page.locator('.cbh-help')).toHaveAttribute('data-open', '1')
    // the card pops in on the wall clock (0.2 s)
    await expect.poll(async () => (await box(page, '.cbh-help__practice')) !== null, { message: 'the Practice button', timeout: 5000, intervals: [20, 50, 100] }).toBe(true)
    const practice = (await box(page, '.cbh-help__practice'))!
    await touch.tap(mid(practice).x, mid(practice).y)
    await clock.by(32)
    await expect.poll(async () => only(await gameEvents(page, { since: tell3.t }), 'roundStart').map((e) => e.lesson), { message: 'Practice starts the lesson' }).toEqual([true])
    expect(await stored(page, DUCKS_KEY), 'Practice re-arms the glow').toBe(String(B.duckPromptDucks))
  })

  test('YOU WIN shrinks to a badge under HOOD STOLEN (plan v2big, the session\'s first win reveals the sleeper)', async ({ page, clock, touch }) => {
    test.setTimeout(120_000)
    await seedStorage(page, DONE)
    await boot(page, clock, `${V2}&plan=v2big`)
    const rs = await startFight(page, touch)
    const end = await waitEvent(page, clock, 'roundEnd', { since: rs.t, step: 50, maxMs: 30_000 })
    expect(end.outcome).toBe('win')
    await waitUntil(page, clock, () => page.evaluate(() => (document.querySelector('.cbh-v2') as HTMLElement).dataset.res), (r) => r === 'win', { step: 32, maxMs: 8000, what: 'the win card' })
    const verdict = (): Promise<{ w: number; h: number; phase: string | undefined }> =>
      page.evaluate(() => {
        const r = document.querySelector('.cbh-v2res__verdict')!.getBoundingClientRect()
        return { w: r.width, h: r.height, phase: (document.querySelector('.cbh') as HTMLElement).dataset.phase }
      })
    // the card's own pop-in runs on the wall clock: let it settle before measuring the full-size headline
    await page.waitForTimeout(400)
    const full = await verdict()
    expect(full.phase, 'HOOD STOLEN not up yet').toBe('main')
    await waitUntil(page, clock, async () => (await verdict()).phase, (p) => p === 'sleeper', { step: 50, maxMs: 15_000, what: 'HOOD STOLEN' })
    // the shrink is a 0.32 s CSS transition (wall clock)
    await expect.poll(async () => (await verdict()).h / full.h, { message: 'YOU WIN at half size under HOOD STOLEN', timeout: 3000 }).toBeLessThan(0.55)
    const small = await verdict()
    expect(small.w / full.w, 'both ways').toBeLessThan(0.55)
    expect(small.h / full.h, 'still readable: a badge, not gone').toBeGreaterThan(0.45)
  })
})

test.describe('V2 regression net (capture plans, seeded)', () => {
  /** A capture page for `plan`, and the plan's events up to `untilMs` from a first pass (seek only moves forward). */
  async function timeline(page: Page, plan: string, untilMs: number): Promise<Array<{ type: string; t: number; [k: string]: unknown }>> {
    await page.goto(`/?capture=1&plan=${plan}&seed=7`, { waitUntil: 'load' })
    await expect.poll(() => page.evaluate(() => (window as unknown as { __catbeef?: { ready?: boolean } }).__catbeef?.ready === true), { timeout: 60_000 }).toBe(true)
    await page.evaluate((u) => (window as unknown as NetWindow).__catbeef.seek(u), untilMs)
    const ev = await page.evaluate(() => (window as unknown as NetWindow).__catbeef.events().filter((e) => e.mode === 'fight'))
    await page.goto(`/?capture=1&plan=${plan}&seed=7`, { waitUntil: 'load' })
    await expect.poll(() => page.evaluate(() => (window as unknown as { __catbeef?: { ready?: boolean } }).__catbeef?.ready === true), { timeout: 60_000 }).toBe(true)
    return ev
  }

  test('one picture card per hint: duck-back (v2loss), too-early (v2early), wait (v2pulse)', async ({ page }) => {
    for (const [plan, id] of [['v2loss', 'duck-back'], ['v2early', 'too-early'], ['v2pulse', 'wait']] as const) {
      const ev = await timeline(page, plan, 16_000)
      const h = ev.find((e) => e.type === 'hint' && e.id === id)
      expect(h, `${plan} shows the ${id} hint`).toBeTruthy()
      await page.evaluate((t) => (window as unknown as NetWindow).__catbeef.seek(t), h!.t + 50)
      const card = await page.evaluate(() => {
        const shown = Array.from(document.querySelectorAll('.cbh-v2pic__svg')).filter((s) => (s as SVGElement).style.display !== 'none')
        return { pic: (document.querySelector('.cbh-v2') as HTMLElement).dataset.pic, shown: shown.map((s) => s.getAttribute('class')) }
      })
      expect(card.pic, `${plan}: the card follows the ${id} hint`).toBe(id)
      expect(card.shown, `${plan}: exactly the ${id} drawing`).toEqual([`cbh-v2pic__svg cbh-v2pic__svg--${id}`])
    }
  })

  test("Cash's cocked warning paw stays at least 24 px inside the frame through every warning (lesson, v2loss, v2double)", async ({ page }) => {
    test.setTimeout(180_000)
    const worst: string[] = []
    for (const plan of ['lesson', 'v2loss', 'v2double']) {
      const ev = await timeline(page, plan, 20_000)
      const tells = ev.filter((e) => e.type === 'tellStart')
      expect(tells.length, `${plan} has warnings`).toBeGreaterThan(0)
      let min = Number.POSITIVE_INFINITY
      let at = ''
      for (const tell of tells) {
        // the warning runs until its swat lands or Mango ducks (the lesson's holds until the duck)
        const end = ev.find((e) => e.t > tell.t && (e.type === 'swat' || e.type === 'dodge' || e.type === 'struck'))?.t ?? tell.t + RULES.warning
        for (let t = tell.t; t <= end; t += 1000 / 60) {
          const f = await page.evaluate((t) => {
            const cb = (window as unknown as NetWindow).__catbeef
            cb.seek(t)
            return cb.faces()
          }, t)
          const p = f.cashPaws.L
          expect(p.inFront, `${plan} ${Math.round(t)} ms: the paw is in front of the lens`).toBe(true)
          const m = Math.min(p.x, f.frame.w - p.x, p.y, f.frame.h - p.y)
          if (m < min) {
            min = m
            at = `${Math.round(t - tell.t)} ms into the warning at ${Math.round(tell.t)} (x ${Math.round(p.x)}, y ${Math.round(p.y)} of ${Math.round(f.frame.w)} x ${Math.round(f.frame.h)})`
          }
        }
      }
      worst.push(`${plan}: ${min.toFixed(1)} px, ${at}`)
      // every plan is measured and reported before the test fails (the merger reads the numbers: never loosen)
      expect.soft(min, `${plan}: Cash's cocked paw margin (worst ${at})`).toBeGreaterThanOrEqual(24)
    }
    test.info().annotations.push({ type: 'cash paw margin', description: worst.join('; ') })
    console.log(`cash paw margin ${viewport(page).width}: ${worst.join('; ')}`)
  })
})
