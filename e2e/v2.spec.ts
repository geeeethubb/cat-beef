// V2 play surface (beginner controls) at this phone size, by real CDP touch: the DUCK and BAP pads (layout, one press
// per pointerdown, a second finger, a double tap, cancel, blur and a hidden page releasing without a press, clicks and
// key repeats never pressing), the keys, the mirrored layout, mute, reduced motion, the pause button, ten rematches,
// the lesson on a fresh visit (not on a repeat visit; Help > Practice runs it again) and the Classic controls switch.
// Paths name their controls (?controls=beginner), so boot() leaves them alone; the classic specs run ?controls=classic.
import type { Page } from '@playwright/test'
import { beginner as B, flow as F } from '../src/tuning.ts'
import {
  test,
  expect,
  boot,
  startFight,
  gameEvents,
  only,
  trace,
  waitEvent,
  waitUntil,
  isPaused,
  hudScreen,
  faces,
  headBox,
  overlap,
  viewport,
  untilRematchOpen,
  renderInfo,
  gamePoint,
  type Box,
  type Ev,
  type FakeClock,
  type Touch,
} from './helpers.ts'

const SEED = 7
const V2 = `/?controls=beginner&seed=${SEED}`
/** A device that already finished the lesson: fights open with the real round. */
const DONE = { 'catbeef.lessonDone': '1' }

type Kind = 'bap' | 'duck'
interface Press {
  kind: Kind
  t: number
  g: number
}
interface V2View {
  screen: string
  v2: { pads: boolean; lit: Kind | null; lesson: string | null; waitMs: number; reply: boolean; help: boolean } | null
}
interface V2Hooks {
  ready?: boolean
  presses(): Press[]
  hudView(): V2View
  controls(): 'classic' | 'beginner'
  now(): number
}
type V2Window = { __catbeef: V2Hooks }

/** Storage this context starts with, written once before the first document (reloads keep what the game wrote). */
async function seedStorage(page: Page, kv: Record<string, string>): Promise<void> {
  await page.addInitScript((kv: Record<string, string>) => {
    if (sessionStorage.getItem('e2e.seeded')) return
    sessionStorage.setItem('e2e.seeded', '1')
    for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v)
  }, kv)
}

const presses = (page: Page): Promise<Press[]> => page.evaluate(() => (window as unknown as V2Window).__catbeef.presses())
const kinds = async (page: Page): Promise<Kind[]> => (await presses(page)).map((p) => p.kind)
const hudView = (page: Page): Promise<V2View> => page.evaluate(() => (window as unknown as V2Window).__catbeef.hudView())
const stored = (page: Page, k: string): Promise<string | null> => page.evaluate((k) => localStorage.getItem(k), k)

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
/** Wait (real time: HUD fades run on the compositor clock) until `sel` is on screen; its box. */
async function seen(page: Page, sel: string, what: string, timeout = 5000): Promise<Box> {
  await expect.poll(async () => (await box(page, sel)) !== null, { message: what, timeout, intervals: [20, 50, 100] }).toBe(true)
  return (await box(page, sel))!
}

/** Both pads once they are on screen (the HUD shows them from the round's first frame, a 120 ms fade). */
async function pads(page: Page): Promise<{ duck: Box; bap: Box }> {
  await expect.poll(async () => (await box(page, '.cbh-pad--duck')) !== null && (await box(page, '.cbh-pad--bap')) !== null, { message: 'both pads on screen', timeout: 5000 }).toBe(true)
  return { duck: (await box(page, '.cbh-pad--duck'))!, bap: (await box(page, '.cbh-pad--bap'))! }
}
async function padsHidden(page: Page, what: string): Promise<void> {
  await expect.poll(async () => [await box(page, '.cbh-pad--duck'), await box(page, '.cbh-pad--bap')], { message: `no pads ${what}`, timeout: 5000 }).toEqual([null, null])
}

/** Boot V2 with `store` and tap the title: the round's roundStart. */
async function fight(page: Page, clock: FakeClock, touch: Touch, store: Record<string, string> = DONE, query = ''): Promise<Ev<'roundStart'>> {
  await seedStorage(page, store)
  await boot(page, clock, `${V2}${query}`)
  return startFight(page, touch)
}
/** Advance into the round's first chew, `into` ms after it opens. */
async function intoFirstChew(page: Page, clock: FakeClock, rs: Ev<'roundStart'>, into = 200): Promise<Ev<'chewStart'>> {
  await clock.to(rs.t + rs.introMs - 1)
  const chew = await waitEvent(page, clock, 'chewStart', { since: rs.t, step: 4, maxMs: 2000 })
  await clock.to(chew.t + into)
  return chew
}

/** The window's blur (the focus moved elsewhere), as the page sees it. */
const blur = (page: Page): Promise<void> => page.evaluate(() => void window.dispatchEvent(new Event('blur')))
/** Emulated page hide: headless Edge never reports a hidden tab, so visibilityState is overridden (as pause.spec.ts). */
async function setHidden(page: Page, hidden: boolean): Promise<void> {
  await page.evaluate((h) => {
    if (h) {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    } else {
      delete (document as unknown as Record<string, unknown>).visibilityState
      delete (document as unknown as Record<string, unknown>).hidden
    }
    document.dispatchEvent(new Event('visibilitychange'))
  }, hidden)
}
/** P resumes (keyboard), whatever the fingers are doing. */
async function resumeByKey(page: Page, clock: FakeClock): Promise<void> {
  await page.clock.runFor(48)
  await page.keyboard.press('KeyP')
  expect(await isPaused(page), 'P resumes').toBe(false)
  await clock.by(32)
}
/** Tap the pause screen's resume button with finger `id`; the round runs again. */
async function resumeByTap(page: Page, clock: FakeClock, touch: Touch, id: number): Promise<void> {
  await page.clock.runFor(48) // the pause screen's frame
  const { width, height } = viewport(page)
  await touch.tap(Math.round(width / 2), Math.round(height * 0.42), id)
  await expect.poll(() => isPaused(page), { message: 'the resume tap resumes', timeout: 5000 }).toBe(false)
  await clock.by(32)
}

test.describe('V2 pads and HUD (beginner controls, real touch, paused page clock)', () => {
  test('layout: DUCK bottom-left and BAP bottom-right, each about 40 % wide and 72+ px tall, clear of every control, both faces above them', async ({ page, clock, touch }) => {
    await seedStorage(page, DONE)
    await boot(page, clock, V2)
    const { width: W, height: H } = viewport(page)
    expect(await hudScreen(page)).toBe('title')
    await padsHidden(page, 'on the title')
    // the toggles fade in on the wall clock (0.12 s): wait for each
    for (const sel of ['.cbh-toggle--help', '.cbh-toggle--classic', '.cbh-toggle--sound']) await seen(page, sel, `${sel} on the title`)
    const rs = await startFight(page, touch)
    const chew = await intoFirstChew(page, clock, rs)
    const p = await pads(page)
    const summary = (b: Box): string => `${Math.round(b.x)},${Math.round(b.y)} ${Math.round(b.w)}x${Math.round(b.h)}`
    const msg = `${W}x${H}: duck ${summary(p.duck)}, bap ${summary(p.bap)}`
    for (const [name, b] of Object.entries(p)) {
      expect(b.w / W, `${msg}: ${name} width share`).toBeGreaterThanOrEqual(0.36)
      expect(b.w / W, `${msg}: ${name} width share`).toBeLessThanOrEqual(0.44)
      expect(b.h, `${msg}: ${name} height`).toBeGreaterThanOrEqual(72)
      expect(b.y + b.h, `${msg}: ${name} sits above the bottom edge`).toBeLessThanOrEqual(H - 6)
      expect(Math.min(b.x, W - (b.x + b.w)), `${msg}: ${name} inside the frame`).toBeGreaterThanOrEqual(4)
    }
    expect(p.duck.x + p.duck.w, `${msg}: DUCK on the left, BAP on the right`).toBeLessThan(p.bap.x)
    expect(overlap(p.duck, p.bap), msg).toBe(false)
    // every control on screen during the fight: the pause button under the clock and the top bars
    const pause = await box(page, '.cbh-v2pause')
    expect(pause, 'the pause button shows in the fight').not.toBeNull()
    expect(pause!.w, 'pause button hit area').toBeGreaterThanOrEqual(44)
    for (const sel of ['.cbh-v2pause', '.cbh-side--mango', '.cbh-side--cash', '.cbh-timer']) {
      const c = await box(page, sel)
      if (!c) continue
      for (const [name, b] of Object.entries(p)) expect(overlap(b, c), `${msg}: ${name} pad vs ${sel} ${summary(c)}`).toBe(false)
    }
    // faces above the thumbs: both heads clear of and above both pads
    const f = await faces(page)
    const padTop = Math.min(p.duck.y, p.bap.y)
    for (const who of ['mango', 'cash'] as const) {
      const hb = headBox(who, f[who], f.frame.w)
      expect(hb.y + hb.h, `${msg}: ${who}'s head above the pads (head box bottom vs pad top ${Math.round(padTop)})`).toBeLessThan(padTop)
    }
    // the first exchange's lost point: its hint line sits between the heads and the pads
    const struck = await waitEvent(page, clock, 'struck', { since: chew.t, step: 16, maxMs: 4000 })
    const hint = only(await gameEvents(page, { since: struck.t }), 'hint')[0]
    expect(hint?.id, 'a swat that lands names its hint').toBe('duck-back')
    await clock.by(200)
    // the line fades in on the wall clock (0.12 s), so it is waited for (a check straight after the step caught it
    // below the visible opacity once at 430)
    const line = await seen(page, '.cbh-v2hint__t', 'the hint line shows')
    // V3 (P2): the hint in plain words, as the learner's cue
    await expect(page.locator('.cbh-v2hint__t')).toHaveText('Paw pulled back? DUCK!')
    expect(line.y + line.h, `${msg}: the hint line above the pads`).toBeLessThanOrEqual(padTop + 1)
    const f2 = await faces(page)
    for (const who of ['mango', 'cash'] as const) expect(overlap(line, headBox(who, f2[who], f2.frame.w)), `the hint line clear of ${who}'s head`).toBe(false)
    await expect(page.locator('.cbh-sr')).toContainText('Paw pulled back? DUCK!')
    // the pause screen hides the pads and shows the toggles
    await touch.tap(mid(pause!).x, mid(pause!).y, 3)
    await expect.poll(() => isPaused(page), { message: 'the pause button pauses' }).toBe(true)
    await page.clock.runFor(48)
    await padsHidden(page, 'on the pause screen')
    for (const sel of ['.cbh-toggle--sound', '.cbh-toggle--motion', '.cbh-toggle--hand', '.cbh-toggle--classic', '.cbh-toggle--help']) await seen(page, sel, `${sel} on the pause screen`)
  })

  test('touch: a pointerdown presses once and at once; a second finger on the same pad is ignored, on the other pad it presses; a double tap is two presses', async ({ page, clock, touch }) => {
    const rs = await fight(page, clock, touch)
    await intoFirstChew(page, clock, rs)
    const p = await pads(page)
    const t0 = await clock.now()
    await touch.down(mid(p.bap).x, mid(p.bap).y, 0)
    // no frame ran since the pointerdown: the press, its pad squash and its game event are already there
    const first = await presses(page)
    expect(first.map((x) => [x.kind, x.t]), 'the BAP press, stamped at its pointerdown').toEqual([['bap', t0]])
    expect(only(await gameEvents(page, { since: t0 }), 'quickSlap').map((e) => e.t), 'a BAP in the chew is the quick slap, on the press').toEqual([t0])
    expect(await page.evaluate(() => document.querySelector('.cbh-pad--bap .cbh-pad__body')!.getAnimations().length), 'the BAP pad squashes on its press').toBeGreaterThan(0)
    await clock.by(40)
    await touch.down(mid(p.bap).x + 20, mid(p.bap).y, 1)
    expect(await kinds(page), 'a second finger on the held BAP pad is not a press').toEqual(['bap'])
    await clock.by(40)
    await touch.down(mid(p.duck).x, mid(p.duck).y, 2)
    expect(await kinds(page), 'a second finger on the other pad is its own press').toEqual(['bap', 'duck'])
    for (const id of [0, 1, 2]) {
      await clock.by(20)
      await touch.up(id)
    }
    await clock.by(32)
    expect(await kinds(page), 'releases (and the clicks after them) never press').toEqual(['bap', 'duck'])
    await touch.tap(mid(p.bap).x, mid(p.bap).y)
    await clock.by(90)
    await touch.tap(mid(p.bap).x, mid(p.bap).y)
    await clock.by(32)
    expect(await kinds(page), 'a double tap is two presses').toEqual(['bap', 'duck', 'bap', 'bap'])
    // the arena: a tap on the street outside the HUD's controls is BAP
    const a = gamePoint(page, 0.5, 0.42)
    await touch.tap(a.x, a.y)
    await clock.by(32)
    expect(await kinds(page), 'an arena tap is BAP').toEqual(['bap', 'duck', 'bap', 'bap', 'bap'])
    const ev = await gameEvents(page, { since: rs.t })
    test.info().annotations.push({ type: 'v2 touch trace', description: trace(ev, rs.t) })
  })

  test('touch: a cancel, a blur and a hidden page free the pads without a press; synthetic clicks never press', async ({ page, clock, touch }) => {
    const rs = await fight(page, clock, touch)
    await intoFirstChew(page, clock, rs)
    let p = await pads(page)
    await touch.down(mid(p.bap).x, mid(p.bap).y, 0)
    await clock.by(30)
    await touch.cancel()
    await clock.by(30)
    expect(await kinds(page), 'a cancel does not press').toEqual(['bap'])
    await touch.down(mid(p.bap).x, mid(p.bap).y, 0)
    expect(await kinds(page), 'after a cancel the pad presses again').toEqual(['bap', 'bap'])
    // a blur while a finger holds BAP: the game pauses, the pad lets go; after the resume a new finger presses
    await clock.by(30)
    await blur(page)
    expect(await isPaused(page), 'a blur pauses').toBe(true)
    expect(await kinds(page), 'a blur does not press').toEqual(['bap', 'bap'])
    // resume with P while finger 0 still holds BAP (a second finger's tap never clicks while the first is down)
    await resumeByKey(page, clock)
    p = await pads(page)
    await touch.down(mid(p.bap).x, mid(p.bap).y, 2)
    expect(await kinds(page), 'the blur freed the BAP pad: a new finger presses').toEqual(['bap', 'bap', 'bap'])
    await clock.by(20)
    await touch.up(0)
    await touch.up(2)
    // a hidden page while a finger holds DUCK
    await clock.by(30)
    await touch.down(mid(p.duck).x, mid(p.duck).y, 0)
    await clock.by(30)
    await setHidden(page, true)
    expect(await isPaused(page), 'a hidden page pauses').toBe(true)
    await setHidden(page, false)
    expect(await kinds(page), 'hiding does not press').toEqual(['bap', 'bap', 'bap', 'duck'])
    await resumeByKey(page, clock)
    p = await pads(page)
    await touch.down(mid(p.duck).x, mid(p.duck).y, 2)
    expect(await kinds(page), 'the hidden page freed the DUCK pad').toEqual(['bap', 'bap', 'bap', 'duck', 'duck'])
    await touch.up(0)
    await touch.up(2)
    // synthetic clicks: on the pads, on the street
    await clock.by(30)
    await page.evaluate(() => {
      for (const sel of ['.cbh-pad--bap', '.cbh-pad--duck']) (document.querySelector(sel) as HTMLElement).click()
      document.getElementById('frame')!.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 200, clientY: 300 }))
    })
    await clock.by(32)
    expect(await kinds(page), 'synthetic clicks never press').toEqual(['bap', 'bap', 'bap', 'duck', 'duck'])
  })

  test('keys: Enter quick slap, ArrowLeft perfect duck, Space double slap; a held key is one press (repeats and a blur never press)', async ({ page, clock, touch }) => {
    const rs = await fight(page, clock, touch)
    const chew = await intoFirstChew(page, clock, rs, 300)
    expect(chew.attack, `seed ${SEED} opens with a single swat`).toBe('swat')
    await page.keyboard.press('Enter')
    const tell = await waitEvent(page, clock, 'tellStart', { since: chew.t, step: 8, maxMs: 3000 })
    await clock.to(tell.t + 400)
    await page.keyboard.press('ArrowLeft')
    const dodge = only(await gameEvents(page, { since: tell.t }), 'dodge')[0]
    expect([dodge?.dodgeMs, dodge?.reply], 'ArrowLeft 400 ms into the warning is a perfect duck that opens the reply').toEqual([400, true])
    await clock.by(300)
    await page.keyboard.press('Space')
    let ev = await gameEvents(page, { since: rs.t })
    const msg = trace(ev, rs.t)
    expect(only(ev, 'quickSlap').length, `${msg}: Enter in the chew`).toBe(1)
    expect(only(ev, 'doubleSlap').map((e) => e.t - dodge!.t), `${msg}: Space in the reply`).toEqual([300])
    expect(await kinds(page)).toEqual(['bap', 'duck', 'bap'])
    // the next chew: a held Space is one press however often the keyboard repeats it
    const next = await waitEvent(page, clock, 'chewStart', { since: dodge!.t, step: 16, maxMs: 4000 })
    await clock.to(next.t + 150)
    await page.keyboard.down('Space')
    await clock.by(40)
    await page.keyboard.down('Space') // repeat: true
    await clock.by(40)
    await page.keyboard.down('Space')
    expect(await kinds(page), 'key repeats are not presses').toEqual(['bap', 'duck', 'bap', 'bap'])
    await blur(page)
    await resumeByTap(page, clock, touch, 1)
    await page.keyboard.down('Space') // still held through the pause: a repeat
    expect(await kinds(page), 'a repeat after a blur is not a press either').toEqual(['bap', 'duck', 'bap', 'bap'])
    await page.keyboard.up('Space')
    await clock.by(20)
    await page.keyboard.down('Space')
    await page.keyboard.up('Space')
    await clock.by(20)
    await page.keyboard.press('KeyA')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('KeyD')
    ev = await gameEvents(page, { since: rs.t })
    expect(await kinds(page), `${trace(ev, rs.t)}: a fresh Space presses, A ducks, ArrowRight and D do nothing unmirrored`).toEqual(['bap', 'duck', 'bap', 'bap', 'bap', 'duck'])
  })

  test('mirrored (left-handed): BAP bottom-left, DUCK bottom-right, and D / ArrowRight duck too', async ({ page, clock, touch }) => {
    const rs = await fight(page, clock, touch, { ...DONE, 'catbeef.leftHanded': '1' })
    await intoFirstChew(page, clock, rs)
    const p = await pads(page)
    const { width: W } = viewport(page)
    expect(p.bap.x + p.bap.w, 'mirrored: BAP on the left').toBeLessThan(p.duck.x)
    expect(p.bap.x, 'BAP keeps its margin').toBeLessThan(W * 0.1)
    const pause = await box(page, '.cbh-v2pause')
    for (const b of [p.bap, p.duck]) expect(overlap(b, pause!), 'mirrored pads vs the pause button').toBe(false)
    await touch.tap(mid(p.bap).x, mid(p.bap).y)
    await clock.by(30)
    await touch.tap(mid(p.duck).x, mid(p.duck).y)
    await clock.by(30)
    for (const k of ['KeyD', 'ArrowRight', 'ArrowLeft', 'KeyA']) {
      await page.keyboard.press(k)
      await clock.by(20)
    }
    expect(await kinds(page), 'left pad BAP, right pad DUCK, then D, ArrowRight, ArrowLeft and A all duck').toEqual(['bap', 'duck', 'duck', 'duck', 'duck', 'duck'])
  })

  test('mute and the pause button: M mutes; the pause button pauses without a press, the pause screen unmutes, a tap resumes without a press', async ({ page, clock, touch }) => {
    const rs = await fight(page, clock, touch)
    await intoFirstChew(page, clock, rs)
    await page.keyboard.press('KeyM')
    expect((await renderInfo(page)).audio.muted, 'M mutes').toBe(true)
    const pause = (await box(page, '.cbh-v2pause'))!
    await touch.tap(mid(pause).x, mid(pause).y)
    expect(await isPaused(page), 'the pause button pauses').toBe(true)
    await page.clock.runFor(48)
    expect(await hudScreen(page)).toBe('paused')
    const sound = await seen(page, '.cbh-toggle--sound', 'the mute toggle on the pause screen')
    await touch.tap(mid(sound).x, mid(sound).y)
    await page.clock.runFor(32)
    expect((await renderInfo(page)).audio.muted, 'the toggle unmutes').toBe(false)
    expect(await isPaused(page), 'the toggle does not resume').toBe(true)
    await resumeByTap(page, clock, touch, 0)
    expect(await kinds(page), 'neither the pause button nor the resume tap pressed').toEqual([])
    const p = await pads(page)
    await touch.tap(mid(p.bap).x, mid(p.bap).y)
    expect(await kinds(page), 'after the resume the pads press').toEqual(['bap'])
  })

  test('reduced motion: a press flashes its pad (no squash), the lit pad does not pulse', async ({ page, clock, touch }) => {
    const rs = await fight(page, clock, touch, { 'catbeef.reducedMotion': '1' })
    expect(rs.lesson, 'a fresh device runs the lesson').toBe(true)
    await clock.by(100)
    await expect(page.locator('.cbh')).toHaveAttribute('data-rm', '1')
    const p = await pads(page)
    await touch.tap(mid(p.bap).x, mid(p.bap).y)
    const anims = await page.evaluate(() => ({
      body: document.querySelector('.cbh-pad--bap .cbh-pad__body')!.getAnimations().length,
      face: document.querySelector('.cbh-pad--bap .cbh-pad__face')!.getAnimations().length,
    }))
    expect(anims.body, 'reduced motion: the body never squashes').toBe(0)
    expect(anims.face, 'reduced motion: the face flashes').toBeGreaterThanOrEqual(1)
    // the lesson's duck step lights DUCK: lit, but still
    await waitEvent(page, clock, 'lessonStep', { since: rs.t, where: (e) => e.step === 'duck', step: 16, maxMs: 4000 })
    await clock.by(50)
    await expect(page.locator('.cbh-v2')).toHaveAttribute('data-lit', 'duck')
    const glow = await page.evaluate(() => getComputedStyle(document.querySelector('.cbh-pad--duck .cbh-pad__glow')!).animationName)
    expect(glow, 'no glow pulse with reduced motion').toBe('none')
  })

  test('ten rematches in a row from the Rematch plate (plan v2loss: three swats, KO loss each round)', async ({ page, clock, touch }) => {
    test.setTimeout(420_000)
    const rs0 = await fight(page, clock, touch, DONE, '&plan=v2loss')
    let rs = rs0
    const ends: string[] = []
    for (let k = 0; k <= 10; k++) {
      const end = await waitEvent(page, clock, 'roundEnd', { since: rs.t, step: 100, maxMs: 40_000 })
      ends.push(`${end.outcome}/${end.reason}`)
      expect(end.outcome, `round ${k}`).toBe('loss')
      if (k === 10) break
      await untilRematchOpen(page, clock, end, B.resultLockMs)
      await padsHidden(page, `on result ${k}`)
      await expect(page.locator('.cbh-v2')).toHaveAttribute('data-res', 'loss')
      const plate = await seen(page, '.cbh-rematch', `the Rematch plate on result ${k}`)
      await touch.tap(mid(plate).x, mid(plate).y)
      await expect.poll(async () => only(await gameEvents(page, { since: end.t }), 'roundStart').length, { message: `rematch ${k + 1}`, timeout: 5000 }).toBe(1)
      rs = only(await gameEvents(page, { since: end.t }), 'roundStart')[0]!
      expect(rs.rematches, `rematch ${k + 1} plays round index ${k + 1}`).toBe(k + 1)
      await clock.by(50)
      await pads(page)
    }
    test.info().annotations.push({ type: 'v2 rematches', description: ends.join(' ') })
    // Exit goes back to the title (its reel), far from where the pads were
    const last = only(await gameEvents(page, { since: rs.t }), 'roundEnd')[0]!
    await untilRematchOpen(page, clock, last, B.resultLockMs)
    const exit = await seen(page, '.cbh-v2exit', 'Exit on the result card')
    const { height: H } = viewport(page)
    expect(exit.y + exit.h, 'Exit sits in the top half, away from the thumbs').toBeLessThan(H * 0.5)
    await touch.tap(mid(exit).x, mid(exit).y)
    await expect.poll(() => page.evaluate(() => (window as unknown as { __catbeef: { mode(): string } }).__catbeef.mode()), { message: 'Exit goes to the title' }).toBe('title')
  })
})

test.describe('V2 instant replay (plan v2loss, paused page clock)', () => {
  test('the Replay plate replays the V2 round to the same KO with its callouts and no pads; a tap skips it, not a press; Rematch then plays', async ({ page, clock, touch }) => {
    test.setTimeout(180_000)
    const rs = await fight(page, clock, touch, DONE, '&plan=v2loss')
    const end = await waitEvent(page, clock, 'roundEnd', { since: rs.t, step: 50, maxMs: 30_000 })
    const live = (await gameEvents(page, { since: rs.t })).filter((e) => e.t <= end.t)
    await untilRematchOpen(page, clock, end, B.resultLockMs)
    const plate = await seen(page, '.cbh-replay', 'the Replay plate')
    await touch.tap(mid(plate).x, mid(plate).y)
    await expect.poll(() => page.evaluate(() => (window as unknown as { __catbeef: { mode(): string } }).__catbeef.mode()), { message: 'Replay starts the instant replay' }).toBe('replay')
    // let the silent catch-up land (with the page clock paused it lands in one task), then watch
    await expect.poll(async () => (await renderInfo(page)).pacing.catchUp, { message: "the replay's catch-up lands" }).toBe(null)
    // C3-02: the live round's KO "Ouch!" is a wall-clock fade that may still run (this test reaches the Replay plate in
    // well under its 800 ms): it must not come back over the replay (it used to, and it was the only callout this loop
    // ever saw, so the check passed or failed with the machine's speed)
    await clock.by(16)
    expect(await box(page, '.cbh-v2call__t'), "the live round's last callout is gone when the replay cuts in").toBeNull()
    // no pads, and the replay plays its own callouts: plan v2loss shows none until the replayed KO's "Ouch!", which
    // lands flow.replayLeadMs into the replay at flow.replaySpeed (about 3.5 s of clock), so watch the whole replay
    let sawCallout = ''
    const frames = Math.ceil((F.replayLeadMs + F.replayTailMs) / F.replaySpeed / 50)
    for (let k = 0; k < frames && !sawCallout; k++) {
      await clock.by(50)
      if ((await page.evaluate(() => (window as unknown as { __catbeef: { mode(): string } }).__catbeef.mode())) !== 'replay') break
      expect(await box(page, '.cbh-pad--bap'), 'no pads during the replay').toBeNull()
      if ((await box(page, '.cbh-v2call__t')) !== null) sawCallout = (await page.locator('.cbh-v2call__t').textContent()) ?? '?'
    }
    expect(sawCallout, "the replay shows its callouts (the replayed KO's)").toBe('Ouch!')
    expect((await gameEvents(page, { mode: 'replay' })).some((e) => e.type === 'struck'), 'seen after the replayed KO').toBe(true)
    const pressesBefore = (await presses(page)).length
    const a = gamePoint(page, 0.5, 0.42)
    if ((await page.evaluate(() => (window as unknown as { __catbeef: { mode(): string } }).__catbeef.mode())) === 'replay') await touch.tap(a.x, a.y)
    await waitUntil(page, clock, () => page.evaluate(() => (window as unknown as { __catbeef: { mode(): string } }).__catbeef.mode()), (m) => m === 'fight', { step: 50, maxMs: 15_000, what: 'the replay ends (or the tap skips it)' })
    expect((await presses(page)).length, 'a tap during the replay is not a press').toBe(pressesBefore)
    const replayEv = await gameEvents(page, { mode: 'replay' })
    expect(only(replayEv, 'roundEnd').map((e) => [e.t, e.outcome, e.reason]), 'the replay re-simulates the same KO').toEqual([[end.t, end.outcome, end.reason]])
    const strip = (l: readonly Record<string, unknown>[]) => l.map((e) => ({ ...e, mode: undefined }))
    const span = replayEv.filter((e) => e.t <= end.t)
    expect(strip(span), 'replayed events equal the live ones').toEqual(strip(live.filter((e) => e.t >= span[0]!.t)))
    await waitUntil(page, clock, () => hudScreen(page), (v) => v === 'result', { step: 16, maxMs: 4000, what: 'back on the result card' })
    const again = await seen(page, '.cbh-rematch', 'the Rematch plate after the replay')
    await touch.tap(mid(again).x, mid(again).y)
    await expect.poll(async () => only(await gameEvents(page, { since: end.t, mode: 'fight' }), 'roundStart').length, { message: 'Rematch after the replay' }).toBe(1)
  })
})

test.describe('V2 dodge-twice challenge (plan v2big, paused page clock)', () => {
  test('a win offers "Dodge twice?"; its round opens with the double swat; both ducks earn the crown, which stays; skipping costs nothing', async ({ page, clock, touch }) => {
    test.setTimeout(180_000)
    const rs = await fight(page, clock, touch, DONE, '&plan=v2big')
    const end = await waitEvent(page, clock, 'roundEnd', { since: rs.t, step: 50, maxMs: 30_000 })
    expect(end.outcome, 'plan v2big wins').toBe('win')
    await untilRematchOpen(page, clock, end, B.resultLockMs)
    await expect(page.locator('.cbh-v2')).toHaveAttribute('data-ch', 'offer')
    const offer = await seen(page, '.cbh-v2res__challenge', 'the challenge button on the win card')
    for (const sel of ['.cbh-rematch', '.cbh-replay', '.cbh-v2exit']) {
      const b = await box(page, sel)
      if (b) expect(overlap(offer, b), `the challenge button clear of ${sel}`).toBe(false)
    }
    await touch.tap(mid(offer).x, mid(offer).y)
    await expect.poll(async () => only(await gameEvents(page, { since: end.t }), 'roundStart').length, { message: 'the challenge starts a round' }).toBe(1)
    const cs = only(await gameEvents(page, { since: end.t }), 'roundStart')[0]!
    const chew = await waitEvent(page, clock, 'chewStart', { since: cs.t, step: 16, maxMs: 4000 })
    expect(chew.attack, 'the challenge opens with the double swat').toBe('double')
    expect(await page.evaluate(() => (window as unknown as { __catbeef: { challengeState(): string | null } }).__catbeef.challengeState())).toBe('live')
    await expect(page.locator('.cbh-v2hint__t')).toHaveText('Dodge twice: duck BOTH swipes!')
    const d2 = await waitEvent(page, clock, 'dodge', { since: chew.t, where: (e) => e.swipe === 2, step: 16, maxMs: 6000 })
    expect(only(await gameEvents(page, { since: chew.t }), 'dodge').map((e) => e.swipe), 'both swipes ducked').toEqual([1, 2])
    await clock.to(d2.t + 50)
    expect(await stored(page, 'catbeef.crown'), 'the crown is stored').toBe('1')
    await expect(page.locator('.cbh-crown')).toHaveClass(/is-on/)
    await expect(page.locator('.cbh-v2call__t')).toHaveText('Crown!')
    // the round goes on to its own result: "Crown earned!", no more offers
    const end2 = await waitEvent(page, clock, 'roundEnd', { since: cs.t, step: 50, maxMs: 30_000 })
    await untilRematchOpen(page, clock, end2, B.resultLockMs)
    if (end2.outcome !== 'loss') await expect(page.locator('.cbh-v2res__chres')).toHaveText('Crown earned!')
    // skipping costs nothing: Rematch plays a normal round (the seeded opening), the crown stays
    const plate = await seen(page, '.cbh-rematch', 'the Rematch plate')
    await touch.tap(mid(plate).x, mid(plate).y)
    await expect.poll(async () => only(await gameEvents(page, { since: end2.t }), 'roundStart').length).toBe(1)
    const rs3 = only(await gameEvents(page, { since: end2.t }), 'roundStart')[0]!
    const chew3 = await waitEvent(page, clock, 'chewStart', { since: rs3.t, step: 16, maxMs: 4000 })
    expect(chew3.attack, 'a plain rematch opens with the round index\'s own schedule').not.toBe(undefined)
    await expect(page.locator('.cbh-crown')).toHaveClass(/is-on/)
  })
})

test.describe('V2 visits (real clock)', () => {
  /** goto and wait for the game (no fake clock: these tests reload the page). */
  async function open(page: Page, path: string): Promise<void> {
    await page.goto(path, { waitUntil: 'load' })
    await expect.poll(() => page.evaluate(() => (window as unknown as Partial<V2Window>).__catbeef?.ready === true), { message: 'the game is ready', timeout: 60_000 }).toBe(true)
  }
  async function tapTitle(page: Page, touch: Touch): Promise<Ev<'roundStart'>> {
    const before = only(await gameEvents(page), 'roundStart').length
    const { width, height } = viewport(page)
    await touch.tap(Math.round(width / 2), Math.round(height * 0.55))
    await expect.poll(async () => only(await gameEvents(page), 'roundStart').length, { message: 'the title tap starts a round', timeout: 10_000 }).toBe(before + 1)
    return only(await gameEvents(page), 'roundStart').at(-1)!
  }
  async function pressPad(page: Page, touch: Touch, kind: Kind): Promise<void> {
    const p = await pads(page)
    await touch.tap(mid(p[kind]).x, mid(p[kind]).y)
  }

  test('fresh visit: the lesson (lit pads, ghost thumb after 4 s idle); repeat visit: the real round; Help > Practice: the lesson again', async ({ page, touch }) => {
    test.setTimeout(120_000)
    await open(page, V2)
    expect(await stored(page, 'catbeef.lessonDone'), 'a fresh device').toBeNull()
    let rs = await tapTitle(page, touch)
    expect(rs.lesson, 'the first fight of a fresh visit is the lesson').toBe(true)
    // the title tap itself is the free playful bap; BAP stays lit for its beat, then the duck step
    expect(only(await gameEvents(page, { since: rs.t }), 'playBap').map((e) => [e.t - rs.t, e.first]), 'the first tap answers: the playful bap').toEqual([[0, true]])
    await expect.poll(async () => (await hudView(page)).v2?.lit, { message: 'the duck step lights DUCK', timeout: 5000 }).toBe('duck')
    await expect(page.locator('.cbh-v2hint__t')).toHaveText('Paw pulled BACK? Duck!')
    // waiting: after ~4 s without a press the pad pulses bigger and the ghost thumb shows the tap
    await expect(page.locator('.cbh-v2')).not.toHaveAttribute('data-demo', '1')
    await expect(page.locator('.cbh-v2')).toHaveAttribute('data-demo', '1', { timeout: 8000 })
    await seen(page, '.cbh-ghost--thumb', 'the ghost thumb shows')
    await pressPad(page, touch, 'duck')
    await expect.poll(async () => only(await gameEvents(page, { since: rs.t }), 'dodge').map((e) => e.lesson)).toEqual([true])
    await expect.poll(async () => (await hudView(page)).v2?.lit, { message: 'the reply step lights BAP' }).toBe('bap')
    await expect(page.locator('.cbh-v2')).not.toHaveAttribute('data-demo', '1')
    await seen(page, '.cbh-ghost--paw', 'the ghost paw hits the lit BAP pad', 1500)
    await pressPad(page, touch, 'bap')
    await expect.poll(async () => only(await gameEvents(page, { since: rs.t }), 'doubleSlap').map((e) => e.lesson)).toEqual([true])
    await expect(page.locator('.cbh-v2hint__t')).toHaveText('Now for real!', { timeout: 4000 })
    await expect.poll(async () => only(await gameEvents(page, { since: rs.t }), 'lessonStep').map((e) => e.step), { timeout: 5000 }).toEqual(['bap', 'duck', 'reply', 'done'])
    expect(await stored(page, 'catbeef.lessonDone'), 'the lesson is remembered').toBe('1')
    // repeat visit: the same device, a new load
    await open(page, V2)
    rs = await tapTitle(page, touch)
    expect(rs.lesson, 'a repeat visit skips the lesson').toBe(false)
    // Help over the fight pauses it; Practice runs the lesson again and forgets the flag until it finishes
    await page.keyboard.press('KeyH')
    await expect(page.locator('.cbh-help')).toHaveAttribute('data-open', '1')
    expect(await isPaused(page), 'Help over a fight pauses it').toBe(true)
    const practice = await seen(page, '.cbh-help__practice', 'the Practice button on the Help card')
    await touch.tap(mid(practice).x, mid(practice).y)
    await expect.poll(async () => only(await gameEvents(page, { since: rs.t + 1 }), 'roundStart').map((e) => e.lesson), { message: 'Practice starts the lesson' }).toEqual([true])
    expect(await isPaused(page)).toBe(false)
    await expect(page.locator('.cbh-help')).not.toHaveAttribute('data-open', '1')
    expect(await stored(page, 'catbeef.lessonDone'), 'Practice resets the lesson flag').toBeNull()
    // Help from the title: the card opens, Got it closes it, nothing starts
    await open(page, V2)
    const help = await seen(page, '.cbh-toggle--help', 'the Help toggle on the title')
    await touch.tap(mid(help).x, mid(help).y)
    await expect(page.locator('.cbh-help')).toHaveAttribute('data-open', '1')
    await expect(page.locator('.cbh-help__card')).toBeVisible()
    const close = await seen(page, '.cbh-help__close', 'Got it on the Help card')
    await touch.tap(mid(close).x, mid(close).y)
    await expect(page.locator('.cbh-help')).not.toHaveAttribute('data-open', '1')
    expect(await hudScreen(page), 'closing Help leaves the title').toBe('title')
    expect(only(await gameEvents(page), 'roundStart').length, 'Help never starts a round').toBe(0)
  })

  test('the Classic controls toggle switches the rules for the next load and back (stored)', async ({ page }) => {
    test.setTimeout(120_000)
    const cdp = await page.context().newCDPSession(page)
    /** Tap through CDP: the toggle reloads the page, which tears down the touch helper's input log. */
    async function tapReload(b: Box): Promise<void> {
      const at = { ...mid(b), id: 0, radiusX: 3, radiusY: 3, force: 1 }
      const reloaded = page.waitForEvent('load')
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await reloaded
      await expect.poll(() => page.evaluate(() => (window as unknown as Partial<V2Window>).__catbeef?.ready === true), { timeout: 60_000 }).toBe(true)
    }
    await open(page, `/?seed=${SEED}`)
    expect(await page.evaluate(() => (window as unknown as V2Window).__catbeef.controls()), 'V2 is the default').toBe('beginner')
    await expect(page.locator('.cbh')).toHaveAttribute('data-controls', 'beginner')
    await expect(page.locator('.cbh-toggle--classic')).toHaveAttribute('aria-pressed', 'false')
    await tapReload(await seen(page, '.cbh-toggle--classic', 'the Classic toggle on the title'))
    expect(await page.evaluate(() => (window as unknown as V2Window).__catbeef.controls()), 'the toggle picks classic').toBe('classic')
    expect(await stored(page, 'catbeef.controls')).toBe('classic')
    await expect(page.locator('.cbh')).toHaveAttribute('data-controls', 'classic')
    await expect(page.locator('.cbh-toggle--classic')).toHaveAttribute('aria-pressed', 'true')
    expect(await box(page, '.cbh-toggle--help'), 'no Help in classic').toBeNull()
    await tapReload(await seen(page, '.cbh-toggle--classic', 'the Classic toggle in classic'))
    expect(await page.evaluate(() => (window as unknown as V2Window).__catbeef.controls()), 'and back to V2').toBe('beginner')
    expect(await stored(page, 'catbeef.controls')).toBe('beginner')
    // the URL still wins for a session: ?controls=classic plays classic whatever is stored
    await open(page, `/?seed=${SEED}&controls=classic`)
    expect(await page.evaluate(() => (window as unknown as V2Window).__catbeef.controls())).toBe('classic')
    await cdp.detach()
  })
})
