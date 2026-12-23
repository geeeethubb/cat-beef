// The V3 HUD (CatBeef-V3 pass 1's HUD half, after 02-Duck and 03-Hood) at this phone size, by real CDP touch on the
// paused page clock: every press shows its pad pressed from its pointerdown and for at least the hold after a quick
// lift (a held finger keeps it, a mash keeps every press), the plate's corners press, the pad marks only on success
// (DUCK's check on a perfect duck, BAP's star on a landed counter), reduced motion keeps the pressed look and the
// marks, one message at a time (a callout hides the hint line and its picture, Cash's next warning drops a stale
// hint), the learner's cue words, and the result as one banner low over the grille with the cats' faces above it.
// Paths name their controls (?controls=beginner), so boot() leaves them alone.
import type { Page } from '@playwright/test'
import { beginner as B } from '../src/tuning.ts'
import { test, expect, boot, startFight, gameEvents, only, waitEvent, waitUntil, viewport, type Box, type Ev, type FakeClock, type Touch } from './helpers.ts'

const V2 = '/?controls=beginner&seed=7'
const DONE = { 'catbeef.lessonDone': '1' }
/** src/hud/v2.ts PRESS_HOLD_MS (that module loads CSS, so the spec keeps its own copy). */
const HOLD_MS = 140

type HeadStat = { x0: number; x1: number; y0: number; y1: number; paws: Record<'L' | 'R', { x: number; y: number }> }
type HudWindow = {
  __catbeef: {
    presses(): Array<{ kind: string; t: number }>
    fx(): { heads: { mango: HeadStat | null; cash: HeadStat | null } | null }
  }
}

async function seedStorage(page: Page, kv: Record<string, string>): Promise<void> {
  await page.addInitScript((kv: Record<string, string>) => {
    if (sessionStorage.getItem('e2e.seeded')) return
    sessionStorage.setItem('e2e.seeded', '1')
    for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v)
  }, kv)
}
async function fight(page: Page, clock: FakeClock, touch: Touch, store: Record<string, string> = DONE, query = ''): Promise<Ev<'roundStart'>> {
  await seedStorage(page, store)
  await boot(page, clock, `${V2}${query}`)
  return startFight(page, touch)
}
/** The layout box of `sel`, or null when it is not laid out, hidden or transparent. */
function box(page: Page, sel: string): Promise<Box | null> {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel)
    if (!el) return null
    const r = el.getBoundingClientRect()
    let o = 1
    for (let e: Element | null = el; e; e = e.parentElement) {
      const cs = getComputedStyle(e)
      if (cs.display === 'none' || cs.visibility === 'hidden') return null
      o *= Number(cs.opacity)
    }
    if (r.width < 1 || r.height < 1 || o < 0.05) return null
    return { name: sel, x: r.left, y: r.top, w: r.width, h: r.height }
  }, sel)
}
const mid = (b: Box): { x: number; y: number } => ({ x: Math.round(b.x + b.w / 2), y: Math.round(b.y + b.h / 2) })
const down = (page: Page, kind: 'duck' | 'bap'): Promise<string | undefined> => page.evaluate((k) => (document.querySelector(`.cbh-pad--${k}`) as HTMLElement).dataset.down, kind)
const anims = (page: Page, sel: string): Promise<number> => page.evaluate((s) => document.querySelector(s)!.getAnimations().length, sel)
const layer = (page: Page, k: string): Promise<string | undefined> => page.evaluate((k) => (document.querySelector('.cbh-v2') as HTMLElement).dataset[k], k)
const pressCount = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as HudWindow).__catbeef.presses().length)
const callText = (page: Page): Promise<string> => page.evaluate(() => document.querySelector('.cbh-v2call__t')!.textContent ?? '')
async function pads(page: Page): Promise<{ duck: Box; bap: Box }> {
  await expect.poll(async () => (await box(page, '.cbh-pad--duck')) !== null && (await box(page, '.cbh-pad--bap')) !== null, { message: 'both pads on screen', timeout: 5000 }).toBe(true)
  return { duck: (await box(page, '.cbh-pad--duck'))!, bap: (await box(page, '.cbh-pad--bap'))! }
}
async function intoFirstChew(page: Page, clock: FakeClock, rs: Ev<'roundStart'>, into = 200): Promise<Ev<'chewStart'>> {
  await clock.to(rs.t + rs.introMs - 1)
  const chew = await waitEvent(page, clock, 'chewStart', { since: rs.t, step: 4, maxMs: 2000 })
  await clock.to(chew.t + into)
  return chew
}
/**
 * Duck each first warning from `since` on (a quarter of a second in, or earlier in a short one) until one opens the
 * reply; a warning that comes while Mango still wobbles from `offUntil` is let through (it would not count).
 */
async function duckToReply(page: Page, clock: FakeClock, touch: Touch, duck: Box, since: number, offUntil = Number.NEGATIVE_INFINITY): Promise<Ev<'dodge'>> {
  for (let k = 0; k < 4; k++) {
    const tell = await waitEvent(page, clock, 'tellStart', { since, step: 8, maxMs: 9000 })
    const at = tell.t + Math.min(250, Math.max(60, (tell.windowMs ?? 400) * 0.5))
    since = tell.t + 1
    if (at < offUntil) continue
    await clock.to(at)
    await touch.down(mid(duck).x, mid(duck).y, 9)
    await touch.up(9)
    const dodge = only(await gameEvents(page, { since: tell.t }), 'dodge')[0]
    expect(dodge, `the duck ${Math.round(at - tell.t)} ms into warning ${k + 1} dodges`).toBeTruthy()
    if (dodge!.reply) return dodge!
  }
  throw new Error('no dodge opened the reply in four warnings')
}

test.describe('V3 pads (paused page clock)', () => {
  test('every press: pressed at its pointerdown, held after a quick lift, kept while the finger stays; the corners press; a mash shows every press', async ({ page, clock, touch }) => {
    const rs = await fight(page, clock, touch)
    await intoFirstChew(page, clock, rs)
    const p = await pads(page)
    expect(Math.min(p.duck.h, p.bap.h), 'the pads stay at least 72 CSS px tall').toBeGreaterThanOrEqual(72)
    // a tap that lifts at once: pressed in the pointerdown itself (before any frame, so the next paint shows it)
    await touch.down(mid(p.bap).x, mid(p.bap).y, 0)
    expect(await down(page, 'bap'), 'pressed on the pointerdown, before any frame').toBe('1')
    await touch.up(0)
    await clock.by(16)
    expect(await down(page, 'bap'), 'still pressed on the next frame after a quick lift').toBe('1')
    await clock.by(HOLD_MS - 40)
    expect(await down(page, 'bap'), `still pressed ${HOLD_MS - 24} ms after the press`).toBe('1')
    await clock.by(60)
    expect(await down(page, 'bap'), 'released after the hold').toBe('0')
    // a held finger keeps it until the lift, then it lets go
    await touch.down(mid(p.duck).x, mid(p.duck).y, 1)
    await clock.by(400)
    expect(await down(page, 'duck'), 'pressed while the finger stays down').toBe('1')
    await touch.up(1)
    await clock.by(16)
    expect(await down(page, 'duck'), 'released with the lift once the hold is over').toBe('0')
    // the plate's corners press (its rounded look is drawn inside a rectangular target): 3 px in from each corner
    await clock.by(100)
    const c0 = await pressCount(page)
    const corners: Array<[number, number]> = [
      [p.duck.x + 3, p.duck.y + 3],
      [p.duck.x + p.duck.w - 3, p.duck.y + p.duck.h - 3],
      [p.bap.x + p.bap.w - 3, p.bap.y + 3],
      [p.bap.x + 3, p.bap.y + p.bap.h - 3],
    ]
    for (const [x, y] of corners) {
      await touch.down(Math.round(x), Math.round(y), 2)
      await touch.up(2)
      await clock.by(60)
    }
    expect((await pressCount(page)) - c0, 'all four corner taps are presses').toBe(4)
    // a mash: six taps 50 ms apart, each a press, the pad pressed the whole time
    const m0 = await pressCount(page)
    for (let k = 0; k < 6; k++) {
      await touch.down(mid(p.bap).x + (k % 2 ? 12 : -12), mid(p.bap).y, 3)
      await touch.up(3)
      expect(await down(page, 'bap'), `mash tap ${k + 1} shows at once`).toBe('1')
      await clock.by(50)
      expect(await down(page, 'bap'), `mash tap ${k + 1} still shows 50 ms later`).toBe('1')
    }
    expect((await pressCount(page)) - m0, 'every mash tap is a press').toBe(6)
  })

  test('marks only on success: none for an early duck, the check on a perfect duck, the star on the landed counter', async ({ page, clock, touch }) => {
    const rs = await fight(page, clock, touch)
    const chew = await intoFirstChew(page, clock, rs, 300)
    const p = await pads(page)
    await touch.down(mid(p.duck).x, mid(p.duck).y, 0)
    await touch.up(0)
    await clock.by(16)
    const early = only(await gameEvents(page, { since: chew.t }), 'earlyDuck')
    expect(early.length, 'a duck in the chew is early').toBe(1)
    expect(await anims(page, '.cbh-pad__mark--duck'), 'no check for an early duck').toBe(0)
    expect(await anims(page, '.cbh-pad__mark--bap'), 'and no star').toBe(0)
    const dodge = await duckToReply(page, clock, touch, p.duck, early[0]!.t + 1, early[0]!.untilT)
    await clock.by(16)
    expect(await anims(page, '.cbh-pad__mark--duck'), 'the check on a perfect duck').toBeGreaterThan(0)
    expect(await anims(page, '.cbh-pad__mark--bap'), 'no star before the counter').toBe(0)
    await clock.by(150)
    await touch.down(mid(p.bap).x, mid(p.bap).y, 1)
    await touch.up(1)
    const counter = (await gameEvents(page, { since: dodge.t })).filter((e) => e.type === 'doubleSlap' || e.type === 'bigSlap')
    expect(counter.length, 'the counter landed').toBe(1)
    await clock.by(16)
    expect(await anims(page, '.cbh-pad__mark--bap'), 'the star on a landed counter').toBeGreaterThan(0)
  })

  test('reduced motion: the pressed look and the check stay, without the squash', async ({ page, clock, touch }) => {
    const rs = await fight(page, clock, touch, { ...DONE, 'catbeef.reducedMotion': '1' })
    const chew = await intoFirstChew(page, clock, rs, 200)
    await expect(page.locator('.cbh')).toHaveAttribute('data-rm', '1')
    const p = await pads(page)
    await touch.down(mid(p.bap).x, mid(p.bap).y, 0)
    expect(await down(page, 'bap'), 'pressed with reduced motion').toBe('1')
    await touch.up(0)
    expect(await anims(page, '.cbh-pad--bap .cbh-pad__body'), 'no squash').toBe(0)
    await clock.by(16)
    expect(await down(page, 'bap'), 'still pressed on the next frame').toBe('1')
    await duckToReply(page, clock, touch, p.duck, chew.t)
    await clock.by(16)
    expect(await anims(page, '.cbh-pad__mark--duck'), 'the check shows with reduced motion').toBeGreaterThan(0)
  })
})

test.describe('V3 cues (paused page clock)', () => {
  // v2loss: three lost points, their hints and callouts; v2guard: the shield's hint is still up when the warning comes
  for (const [plan, drops] of [['v2loss', false], ['v2guard', true]] as const) test(`one message at a time (plan ${plan}): a callout never shows over the hint line or its picture; a warning drops a hint still up${drops ? ' (at least once here)' : ''}`, async ({ page, clock, touch }) => {
    test.setTimeout(120_000)
    const rs = await fight(page, clock, touch, DONE, `&plan=${plan}`)
    let tells = 0
    let both = 0
    let hinted = 0
    let called = 0
    let dropped = 0
    let wasHint = false
    const bad: string[] = []
    // to the round's end, at most 24 s of play
    for (let n = 0; n < 1500; n++) {
      const s = await page.evaluate((since) => {
        const v = document.querySelector('.cbh-v2') as HTMLElement
        const seen = (sel: string): boolean => {
          const el = document.querySelector(sel)
          if (!el) return false
          const cs = getComputedStyle(el)
          return cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.02
        }
        const ev = (window as unknown as { __catbeef: { events(): Array<{ type: string; t: number; mode: string }> } }).__catbeef.events().filter((e) => e.mode === 'fight' && e.t >= since)
        return {
          calling: v.dataset.calling,
          hint: v.dataset.hint,
          pic: v.dataset.pic,
          hintSeen: seen('.cbh-v2hint'),
          picSeen: seen('.cbh-v2pic'),
          tells: ev.filter((e) => e.type === 'tellStart').length,
          over: ev.some((e) => e.type === 'roundEnd'),
        }
      }, rs.t)
      if (s.calling === '1') called++
      if (s.hint === '1') hinted++
      if (s.calling === '1' && (s.hintSeen || s.picSeen)) {
        both++
        bad.push(`step ${n}: a callout over ${s.hintSeen ? 'the hint line' : 'the picture'}`)
      }
      if (s.tells > tells) {
        tells = s.tells
        // the line and its picture go together (data-hint 0; the card keeps its drawing while it fades)
        if (s.hint !== '0') bad.push(`warning ${tells}: the hint line (picture '${s.pic}') stayed`)
        else if (wasHint) dropped++
      }
      wasHint = s.hint === '1'
      if (s.over) break
      await clock.by(16)
    }
    test.info().annotations.push({ type: `v3 one message ${plan}`, description: `${tells} warnings, ${called} callout steps, ${hinted} hint steps, ${dropped} hints dropped by a warning` })
    expect(bad, bad.join('\n')).toEqual([])
    expect(both).toBe(0)
    expect(called > 0 && hinted > 0, 'both kinds of message showed in the round').toBe(true)
    if (drops) expect(dropped, 'a hint still up when a warning came, and the warning dropped it').toBeGreaterThan(0)
  })

  // waitEvent finds an event on the frame after it (the 16 ms frame grid under 8 ms steps): never step back to it
  test('a learner sees the cue words: Duck! as the paw pulls back, Bap! a beat into the reply; neither once two perfect ducks are made', async ({ page, clock, touch }) => {
    test.setTimeout(120_000)
    const rs = await fight(page, clock, touch, { ...DONE, 'catbeef.duckPromptLeft': '2' })
    const chew = await intoFirstChew(page, clock, rs, 50)
    const p = await pads(page)
    let since = chew.t
    let left = 2
    const seen: string[] = []
    for (let k = 0; k < 6 && left > 0; k++) {
      const tell = await waitEvent(page, clock, 'tellStart', { since, step: 8, maxMs: 9000 })
      since = tell.t + 1
      await clock.to(Math.max(await clock.now(), tell.t + 16))
      const cue = await callText(page)
      seen.push(`tell ${k + 1}${tell.swipe === 2 ? ' (swipe 2)' : ''}: ${cue}`)
      // the double's second swipe has its own "One more!" (it already says duck)
      if (tell.swipe !== 2) {
        expect(cue, `warning ${k + 1}: the cue word`).toBe('Duck!')
        expect(await layer(page, 'calling'), 'the cue is the one message').toBe('1')
        expect(await layer(page, 'hint')).toBe('0')
      }
      await clock.to(tell.t + Math.min(250, Math.max(60, (tell.windowMs ?? 400) * 0.5)))
      await touch.down(mid(p.duck).x, mid(p.duck).y, 0)
      await touch.up(0)
      const dodge = only(await gameEvents(page, { since: tell.t }), 'dodge')[0]
      expect(dodge, `warning ${k + 1} ducked`).toBeTruthy()
      left -= 1
      if (!dodge!.reply) continue
      expect(await callText(page), 'the perfect dodge is called').toBe('Perfect dodge!')
      const reply = await waitEvent(page, clock, 'reply', { since: tell.t, step: 8, maxMs: 1000 })
      await clock.to(reply.t + 340)
      const word = await callText(page)
      seen.push(`reply ${k + 1}: ${word}`)
      if (left > 0) expect(word, 'a beat into the reply: the word for the open paw').toBe('Bap!')
      else expect(word, 'the last counted duck: no more cue words').not.toBe('Bap!')
      await touch.down(mid(p.bap).x, mid(p.bap).y, 1)
      await touch.up(1)
    }
    expect(left, 'two perfect ducks made').toBe(0)
    const tell = await waitEvent(page, clock, 'tellStart', { since, step: 8, maxMs: 9000, where: (e) => e.swipe !== 2 })
    await clock.to(Math.max(await clock.now(), tell.t + 16))
    const after = await callText(page)
    seen.push(`after: ${after}`)
    test.info().annotations.push({ type: 'v3 cue words', description: seen.join('; ') })
    expect(after, 'no Duck! once two real perfect ducks are made').not.toBe('Duck!')
  })
})

/** The fighters' faces (the head box below its ear quarter) and forepaws, in page px. */
async function cats(page: Page): Promise<Array<{ who: string; face: Box; paws: Array<{ x: number; y: number }> }>> {
  return page.evaluate(() => {
    const cv = [...document.querySelectorAll('canvas')].sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0]
    const o = cv ? cv.getBoundingClientRect() : { left: 0, top: 0 }
    const heads = (window as unknown as HudWindow).__catbeef.fx().heads
    const out: Array<{ who: string; face: Box; paws: Array<{ x: number; y: number }> }> = []
    for (const who of ['mango', 'cash'] as const) {
      const h = heads?.[who]
      if (!h) continue
      const y0 = h.y0 + 0.25 * (h.y1 - h.y0)
      out.push({
        who,
        face: { name: who, x: o.left + h.x0, y: o.top + y0, w: h.x1 - h.x0, h: h.y1 - y0 },
        paws: [h.paws.L, h.paws.R].map((q) => ({ x: o.left + q.x, y: o.top + q.y })),
      })
    }
    return out
  })
}

test.describe('V3 result banner (paused page clock)', () => {
  for (const [plan, outcome, title, sub, coach] of [
    ['v2loss', 'loss', 'Cash wins', 'Chewed out', 'Paw pulled back? DUCK!'],
    ['v2big', 'win', 'Mango wins', 'Hood stolen', ''],
    ['v2tie', 'tie', 'Draw', 'Car alarm', "Duck, then BAP when he's stuck!"],
  ] as const) {
    test(`${plan}: one banner (${title} / ${sub}) low over the grille, REMATCH and Replay under it, the old card gone, the cats' faces above it`, async ({ page, clock, touch }) => {
      test.setTimeout(150_000)
      const rs = await fight(page, clock, touch, DONE, `&plan=${plan}`)
      const end = await waitEvent(page, clock, 'roundEnd', { since: rs.t, step: 50, maxMs: 60_000 })
      expect(end.outcome).toBe(outcome)
      await waitUntil(page, clock, () => layer(page, 'res'), (r) => r === outcome, { step: 32, maxMs: 9000, what: 'the banner' })
      // one message at a time: the banner takes over from the last callout at once (v2big's "Big slap!" runs 1.2 s and
      // the result comes about 0.9 s after the KO), no cross-fade under the title
      expect(await page.evaluate(() => getComputedStyle(document.querySelector('.cbh-v2call')!).opacity), 'no callout under the banner').toBe('0')
      if (outcome === 'win') {
        // the session's first win: BEEF SETTLED, then HOOD STOLEN on the same stripe once the sleeper shows
        await expect(page.locator('.cbh-v3ban__sub')).toHaveText('Beef settled')
        await waitUntil(page, clock, () => layer(page, 'sub'), (s) => s === 'stolen', { step: 32, maxMs: 20_000, what: 'HOOD STOLEN' })
      }
      await clock.to(Math.max(await clock.now(), end.t + B.resultLockMs))
      await waitUntil(page, clock, () => page.locator('.cbh-rematch.is-on').count(), (n) => n === 1, { step: 32, maxMs: 20_000, what: 'the REMATCH plate' })
      await expect(page.locator('.cbh-v3ban__title')).toHaveText(title)
      await expect(page.locator('.cbh-v3ban__sub')).toHaveText(sub)
      await expect(page.locator('.cbh-v3ban__coach')).toHaveText(coach)
      for (const sel of ['.cbh-v2res__portrait', '.cbh-v2res__verdict', '.cbh-v2res__why', '.cbh-res__art', '.cbh-res__hint']) expect(await box(page, sel), `${sel} is gone`).toBeNull()
      // the pop-ins run on the wall clock: let them settle before measuring
      await expect.poll(async () => (await box(page, '.cbh-v3ban__stripe')) !== null && (await box(page, '.cbh-rematch')) !== null && (await box(page, '.cbh-replay')) !== null, { message: 'the banner, REMATCH and Replay on screen', timeout: 3000 }).toBe(true)
      await page.waitForTimeout(500)
      const head = await page.evaluate(() => {
        const r = [...document.querySelectorAll('.cbh-v3ban__title > span')].map((s) => s.getBoundingClientRect()).filter((b) => b.width > 0)
        const x = Math.min(...r.map((b) => b.left))
        const y = Math.min(...r.map((b) => b.top))
        return { name: 'title', x, y, w: Math.max(...r.map((b) => b.right)) - x, h: Math.max(...r.map((b) => b.bottom)) - y }
      })
      const stripe = (await box(page, '.cbh-v3ban__stripe'))!
      const rem = (await box(page, '.cbh-rematch'))!
      const rep = (await box(page, '.cbh-replay'))!
      const { width: W, height: H } = viewport(page)
      const rows = [head, stripe, rem, rep].map((b) => `${b.name} ${Math.round(b.y)}-${Math.round(b.y + b.h)}`).join(', ')
      expect(head.y + head.h <= stripe.y + 2 && stripe.y + stripe.h <= rem.y + 2 && rem.y + rem.h <= rep.y + 2, `top to bottom: who won, the gag title, REMATCH, Replay (${rows})`).toBe(true)
      expect(head.y, 'the banner sits low: its title in the lower 40 % of the frame').toBeGreaterThan(H * 0.6)
      expect(rep.y + rep.h, 'Replay inside the frame').toBeLessThanOrEqual(H)
      expect(head.x >= 0 && head.x + head.w <= W, `the title fits the width (${Math.round(head.x)}..${Math.round(head.x + head.w)} of ${W})`).toBe(true)
      // the tap targets with their invisible slop (layout.ts): thumb-sized, and REMATCH's meets Replay's without overlap
      const remHit = (await page.evaluate(() => {
        const r = document.querySelector('.cbh-rematch > .cbh-slop')!.getBoundingClientRect()
        const q = document.querySelector('.cbh-replay > .cbh-slop')!.getBoundingClientRect()
        return { rem: { top: r.top, bottom: r.bottom, h: r.height }, rep: { top: q.top, bottom: q.bottom, h: q.height } }
      }))
      expect(remHit.rem.h, 'REMATCH with its slop is at least 44 CSS px tall').toBeGreaterThanOrEqual(44)
      expect(remHit.rep.h, 'Replay with its slop is at least 44 CSS px tall').toBeGreaterThanOrEqual(44)
      expect(remHit.rem.bottom, 'REMATCH\'s target ends where Replay\'s starts').toBeLessThanOrEqual(remHit.rep.top + 1)
      expect(remHit.rep.bottom, 'Replay\'s target inside the frame').toBeLessThanOrEqual(H)
      for (const c of await cats(page)) {
        if (c.face.x + c.face.w < 0 || c.face.x > W || c.face.y > H) continue
        expect(c.face.y + c.face.h, `${c.who}'s face above the banner (${rows})`).toBeLessThan(head.y)
      }
      test.info().annotations.push({ type: `v3 banner ${plan}`, description: rows })
      // REMATCH still plays again
      await touch.tap(mid(rem).x, mid(rem).y)
      await expect.poll(async () => only(await gameEvents(page, { since: end.t }), 'roundStart').length, { message: 'REMATCH plays again' }).toBe(1)
    })
  }
})
