// (b5) Hold to growl, release to bap (GAME.md rule 1) through the real DOM input path (CDP touch and the Space
// key) on a paused page clock. The gold zone's edges come from the shared module (src/tuning.ts bap, which reads
// combat.mjs bapRules), never from literals: a release zoneStartMs - 1 ms after the bar opens only growls,
// zoneStartMs and zoneEndMs bap, zoneEndMs + 1 whiffs into Cash's cheap shot, and so does a hold to the bar's end.
// A bap into his raised guard is blocked; his paw drops and the chew resumes. The flinch rule's grace edge too.
import type { Page } from '@playwright/test'
import { bap as B, rules, round as R } from '../src/tuning.ts'
import { test, expect, boot, startFight, firstChew, gameEvents, only, trace, flickLeft, gamePoint, waitEvent, type Chew, type FakeClock, type Touch } from './helpers.ts'

type Via = 'keyboard' | 'touch'

async function press(page: Page, clock: FakeClock, touch: Touch, via: Via, at: number): Promise<void> {
  await clock.to(at)
  if (via === 'keyboard') await page.keyboard.down('Space')
  else {
    const p = gamePoint(page)
    await touch.down(p.x, p.y)
  }
}
async function release(page: Page, clock: FakeClock, touch: Touch, via: Via, at: number): Promise<void> {
  await clock.to(at)
  if (via === 'keyboard') await page.keyboard.up('Space')
  else await touch.up()
}

async function fightToChew(page: Page, clock: FakeClock, touch: Touch): Promise<Chew> {
  return firstChew(page, clock, await startFight(page, touch))
}

/** Press 60 ms into the first chew (every chew is longer than the whole bar: chewMinMs > 60 + charge + barMs). */
const PRESS_AT = 60

test.describe('release to bap (fake page clock, real DOM input)', () => {
  test.beforeEach(async ({ page, clock }) => {
    await boot(page, clock)
  })

  test('every chew outlasts a bar opened 60 ms into it (the boundary tests below rely on it)', () => {
    expect(R.chewMinMs, 'chewMinMs > press + charge + bar').toBeGreaterThan(PRESS_AT + rules.charge + B.barMs)
  })

  for (const via of ['keyboard', 'touch'] as const) {
    test.describe(via, () => {
      const cases = [
        { rel: B.zoneStartMs - 1, outcome: null },
        { rel: B.zoneStartMs, outcome: 'hit' },
        { rel: B.zoneEndMs, outcome: 'hit' },
        { rel: B.zoneEndMs + 1, outcome: 'whiff' },
      ] as const
      for (const { rel, outcome } of cases) {
        const what = outcome === null ? 'only growls (the charge banks, no bap)' : outcome === 'hit' ? 'baps: Cash -1, his guard goes up' : 'whiffs: his cheap shot, Mango -1'
        test(`a release ${rel} ms after the bar opens ${what}`, async ({ page, clock, touch }) => {
          const chew = await fightToChew(page, clock, touch)
          const t0 = chew.t + PRESS_AT
          const open = t0 + rules.charge
          const t1 = open + rel
          await press(page, clock, touch, via, t0)
          await release(page, clock, touch, via, t1)
          await clock.to(t1 + B.cheapShotMs + 40)
          const ev = await gameEvents(page, { since: chew.t })
          const msg = trace(ev, chew.t)
          expect(only(ev, 'growlStart').map((e) => e.t), msg).toEqual([t0])
          expect(only(ev, 'charged').map((e) => e.t), msg).toEqual([open])
          expect(only(ev, 'barOpen').map((e) => [e.t, e.zoneStartMs, e.zoneEndMs, e.barMs]), msg).toEqual([[open, B.zoneStartMs, B.zoneEndMs, B.barMs]])
          const baps = only(ev, 'bap')
          if (outcome === null) {
            expect(only(ev, 'growlStop').map((e) => [e.t, e.reason]), msg).toEqual([[t1, 'release']])
            expect(baps, msg).toEqual([])
            expect(only(ev, 'cheapShot'), msg).toEqual([])
            expect(only(ev, 'guardUp'), msg).toEqual([])
            return
          }
          expect(only(ev, 'growlStop').map((e) => [e.t, e.reason]), msg).toEqual([[t1, 'bap']])
          expect(baps.map((e) => [e.t, e.outcome, e.release]), msg).toEqual([[t1, outcome, rel]])
          // KEEP (combat.mjs bapRules.spend = false): the charge stays after any bap
          expect(baps[0]!.result.charged, msg).toBe(true)
          if (outcome === 'hit') {
            expect(baps[0]!.nerve, msg).toEqual({ mango: 4, cash: 3 })
            expect(only(ev, 'guardUp').map((e) => e.t), msg).toEqual([t1])
            expect(only(ev, 'cheapShot'), msg).toEqual([])
          } else {
            expect(baps[0]!.nerve, msg).toEqual({ mango: 4, cash: 4 })
            expect(only(ev, 'cheapShot').map((e) => [e.t, e.cause, e.nerve.mango]), msg).toEqual([[t1 + B.cheapShotMs, 'whiff', 3]])
            expect(only(ev, 'guardUp'), msg).toEqual([])
          }
        })
      }

      test('held to the bar’s end: the bap goes by itself and whiffs into the cheap shot', async ({ page, clock, touch }) => {
        const chew = await fightToChew(page, clock, touch)
        const t0 = chew.t + PRESS_AT
        const end = t0 + rules.charge + B.barMs
        await press(page, clock, touch, via, t0)
        await clock.to(end - 1)
        expect(only(await gameEvents(page, { since: chew.t }), 'bap'), '1 ms before the bar runs out: no bap yet').toEqual([])
        await clock.to(end + B.cheapShotMs + 40)
        await release(page, clock, touch, via, end + B.cheapShotMs + 60)
        const ev = await gameEvents(page, { since: chew.t })
        const msg = trace(ev, chew.t)
        const baps = only(ev, 'bap')
        expect(baps.map((e) => [e.t, e.outcome]), msg).toEqual([[end, 'whiff']])
        expect(Number.isNaN(baps[0]!.release), `${msg} (no release: held out)`).toBe(true)
        expect(only(ev, 'cheapShot').map((e) => [e.t, e.cause]), msg).toEqual([[end + B.cheapShotMs, 'whiff']])
        // the thumb was still down: its late lift is not a second growl or a bap
        expect(only(ev, 'growlStart'), msg).toHaveLength(1)
      })

      test('a bap into his raised paw is blocked (cheap shot); the paw drops and the rest of the chew resumes', async ({ page, clock, touch }) => {
        const chew = await fightToChew(page, clock, touch)
        const t0 = chew.t + PRESS_AT
        const mid = (B.zoneStartMs + B.zoneEndMs) / 2
        const hit = t0 + rules.charge + mid
        await press(page, clock, touch, via, t0)
        await release(page, clock, touch, via, hit)
        // straight back in while the guard is up (guardMinMs > the whole second bap)
        const t2 = hit + 20
        expect(B.guardMinMs, 'the second bap lands inside the shortest guard').toBeGreaterThan(20 + rules.charge + mid)
        await press(page, clock, touch, via, t2)
        await release(page, clock, touch, via, t2 + rules.charge + mid)
        const resume = await waitEvent(page, clock, 'chewResume', { since: hit, step: 16, maxMs: 4000 })
        const ev = await gameEvents(page, { since: chew.t })
        const msg = trace(ev, chew.t)
        expect(only(ev, 'bap').map((e) => [e.outcome, e.nerve]), msg).toEqual([
          ['hit', { mango: 4, cash: 3 }],
          ['blocked', { mango: 4, cash: 3 }],
        ])
        const cheap = only(ev, 'cheapShot')
        expect(cheap.map((e) => [e.t, e.cause, e.nerve.mango]), msg).toEqual([[t2 + rules.charge + mid + B.cheapShotMs, 'blocked', 3]])
        // the guard goes back up after the cheap shot (a re-raise), then drops: the chew resumes in the same exchange
        expect(only(ev, 'guardUp').map((e) => e.t), msg).toEqual([hit, cheap[0]!.t])
        const down = only(ev, 'guardDown')
        expect(down.map((e) => e.t), msg).toEqual([resume.t])
        expect(resume.ex, msg).toBe(chew.ex)
        expect(resume.durationMs, msg).toBeGreaterThanOrEqual(B.resumeMinMs)
        expect(only(ev, 'chewStart').filter((e) => e.t > chew.t), `${msg} (no fresh chew: the same exchange goes on)`).toEqual([])
      })

      for (const at of [B.flinchGraceMs - 1, B.flinchGraceMs]) {
        const read = at >= B.flinchGraceMs
        test(`a swipe ${at} ms into the chew ${read ? 'is a flinch: his cheap shot' : 'is not read (the flinch grace)'}`, async ({ page, clock, touch }) => {
          const chew = await fightToChew(page, clock, touch)
          const t1 = chew.t + at
          if (via === 'keyboard') {
            await clock.to(t1)
            await page.keyboard.press('ArrowLeft')
          } else await flickLeft(clock, touch, { ...gamePoint(page, 0.7), crossAt: t1 })
          await clock.to(t1 + B.cheapShotMs + 40)
          const ev = await gameEvents(page, { since: chew.t })
          const msg = trace(ev, chew.t)
          expect(only(ev, 'preSwipe').map((e) => e.t), msg).toEqual([t1])
          if (read) {
            expect(only(ev, 'flinch').map((e) => e.t), msg).toEqual([t1])
            expect(only(ev, 'cheapShot').map((e) => [e.t, e.cause, e.nerve.mango]), msg).toEqual([[t1 + B.cheapShotMs, 'flinch', 3]])
          } else {
            expect(only(ev, 'flinch'), msg).toEqual([])
            expect(only(ev, 'cheapShot'), msg).toEqual([])
          }
        })
      }
    })
  }
})
