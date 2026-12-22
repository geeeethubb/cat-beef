// (c) Gesture rules through real CDP touch on a paused page clock: one thumb, one gesture at a time.
import { rules, round as R } from '../src/tuning.ts'
import {
  test,
  expect,
  boot,
  startFight,
  firstChew,
  nextChew,
  gameEvents,
  only,
  trace,
  roundState,
  inputLog,
  inputLogLength,
  viewport,
  gamePoint,
} from './helpers.ts'

test.describe('gestures (real touch via CDP)', () => {
  test.beforeEach(async ({ page, clock }) => {
    await boot(page, clock)
  })

  test('hold to growl, then swipe while still holding: one gesture, banks the charge and dodges', async ({ page, clock, touch }) => {
    const chew = await firstChew(page, clock, await startFight(page, touch))
    const p = gamePoint(page, 0.7)
    // Pressed 600 ms before the tell: the bar is open (and short of its gold zone) when Cash stops chewing. A hold
    // from early in the chew would run the bar out first and whiff (bap.spec.ts).
    const t1 = chew.tellStart - 600
    expect(t1 - chew.t, 'the press lands inside the chew').toBeGreaterThan(0)
    await clock.to(t1)
    await touch.down(p.x, p.y)
    // Keep holding through the tell, then slide left with the same finger.
    const cross = chew.tellStart + 182
    for (const [dt, dx] of [[-32, 12], [-16, 24], [0, 36], [16, 48]] as const) {
      await clock.to(cross + dt)
      await touch.move(p.x - dx, p.y)
    }
    expect((await roundState(page)).phase).toBe('counter')
    await clock.to(cross + 100)
    await touch.up()
    await clock.to(cross + rules.counter + R.graceMs + 30)
    const ev = await gameEvents(page, { since: chew.t })
    const msg = trace(ev, chew.t)
    expect(only(ev, 'growlStart').map((e) => e.t), msg).toEqual([t1])
    expect(only(ev, 'charged').map((e) => e.t), msg).toEqual([t1 + rules.charge])
    expect(only(ev, 'growlStop').map((e) => [e.t, e.reason]), msg).toEqual([[chew.tellStart, 'tell']])
    expect(only(ev, 'barOpen').map((e) => e.t), 'the bar opened at the charge').toEqual([t1 + rules.charge])
    expect(only(ev, 'bap'), 'the tell closed the bar: no bap').toEqual([])
    expect(only(ev, 'dodge').map((e) => [e.t, e.dodgeMs]), msg).toEqual([[cross, cross - chew.tellStart]])
    expect(only(ev, 'preSwipe'), msg).toEqual([])
    expect(only(ev, 'counterTap'), 'lifting the swipe finger is not a counter tap').toEqual([])
    const end = only(ev, 'exchangeEnd')[0]!
    expect(end.input.growl, msg).toBeGreaterThanOrEqual(rules.charge)
    expect(end.result, msg).toEqual({ taken: 0, dealt: 0, charged: true })
  })

  test('the swipe gesture’s own release is not a counter tap; a new press is', async ({ page, clock, touch }) => {
    const chew = await firstChew(page, clock, await startFight(page, touch))
    const p = gamePoint(page, 0.7)
    const cross = chew.tellStart + 150
    for (const [dt, dx] of [[-48, 0], [-32, 12], [-16, 24], [0, 36]] as const) {
      await clock.to(cross + dt)
      if (dx === 0) await touch.down(p.x, p.y)
      else await touch.move(p.x - dx, p.y)
    }
    await clock.to(cross + 120) // lift the swipe finger inside the counter window
    await touch.up()
    await clock.to(cross + 300)
    expect(only(await gameEvents(page, { since: cross }), 'counterTap'), 'release of the swipe finger').toEqual([])
    await touch.tap(p.x - 60, p.y) // a new press: the first counter tap
    await clock.to(cross + rules.counter + R.graceMs + 30)
    const ev = await gameEvents(page, { since: chew.tellStart })
    const msg = trace(ev, cross)
    expect(only(ev, 'dodge').map((e) => e.t), msg).toEqual([cross])
    expect(only(ev, 'counterTap').map((e) => [e.t, e.n]), msg).toEqual([[cross + 300, 1]])
    expect(only(ev, 'exchangeEnd').map((e) => [e.input.taps, e.result.dealt]), msg).toEqual([[[300], 1]])
  })

  test('a second finger during a hold is ignored (no press, no swipe, no release)', async ({ page, clock, touch }) => {
    const chew = await firstChew(page, clock, await startFight(page, touch))
    const { width, height } = viewport(page)
    const a = { x: Math.round(width * 0.72), y: Math.round(height * 0.55) }
    const b = { x: Math.round(width * 0.4), y: Math.round(height * 0.4) }
    const t1 = chew.t + 50
    await clock.to(t1)
    await touch.down(a.x, a.y, 0)
    const logFrom = await inputLogLength(page)
    await clock.to(t1 + 100)
    await touch.down(b.x, b.y, 1) // second finger lands
    for (const [dt, dx] of [[150, 20], [166, 40], [182, 60]] as const) {
      await clock.to(t1 + dt)
      await touch.move(b.x - dx, b.y, 1) // ...and swipes left 60 px
    }
    await clock.to(t1 + 250)
    await touch.up(1)
    await clock.to(t1 + 500)
    await touch.up(0)
    // In the tell: hold finger 0, flick left with finger 1 -> must not dodge.
    const tell = chew.tellStart
    await clock.to(tell + 100)
    await touch.down(a.x, a.y, 0)
    await clock.to(tell + 120)
    await touch.down(b.x, b.y, 1)
    for (const [dt, dx] of [[136, 16], [152, 32], [168, 48]] as const) {
      await clock.to(tell + dt)
      await touch.move(b.x - dx, b.y, 1)
    }
    await clock.to(tell + 200)
    await touch.up(1)
    await clock.to(tell + 240)
    await touch.up(0)
    await clock.to(tell + rules.dodge + R.graceMs + 40)

    const ev = await gameEvents(page, { since: chew.t })
    const msg = trace(ev, chew.t)
    expect(only(ev, 'growlStart').map((e) => e.t), msg).toEqual([t1])
    expect(only(ev, 'charged').map((e) => e.t), 'the first finger keeps growling while the second lands and lifts').toEqual([t1 + rules.charge])
    expect(only(ev, 'growlStop').map((e) => [e.t, e.reason]), msg).toEqual([[t1 + 500, 'release']])
    expect(only(ev, 'preSwipe'), msg).toEqual([])
    expect(only(ev, 'dodge'), 'a second-finger swipe never dodges').toEqual([])
    expect(only(ev, 'struck').map((e) => [e.t, e.late]), msg).toEqual([[tell + rules.dodge + R.graceMs, false]])
    const downs = (await inputLog(page, logFrom)).filter((r) => r.type === 'pointerdown')
    expect(downs.map((r) => r.primary), 'the second finger arrives as a non-primary pointer').toContain(false)
  })

  test('drags that leave the frame and end outside still resolve (pointer capture)', async ({ page, clock, touch }) => {
    const chew = await firstChew(page, clock, await startFight(page, touch))
    const { width, height } = viewport(page)
    const logFrom = await inputLogLength(page)
    // Growl hold that slides off the bottom edge and lifts below the screen.
    const t1 = chew.t + 50
    const x = Math.round(width / 2)
    await clock.to(t1)
    await touch.down(x, height - 60)
    let k = 0
    for (const y of [height - 30, height + 10, height + 50, height + 90]) {
      await clock.to(t1 + 16 * ++k)
      await touch.move(x, y)
    }
    await clock.to(t1 + rules.charge + 80)
    await touch.up()
    // Dodge that crosses the swipe threshold only once the finger is left of the frame.
    const tell = chew.tellStart
    await clock.to(tell + 100)
    await touch.down(20, Math.round(height / 2))
    const xs = [10, 0, -14, -40]
    for (let i = 0; i < xs.length; i++) {
      await clock.to(tell + 116 + 16 * i)
      await touch.move(xs[i]!, Math.round(height / 2))
    }
    await clock.to(tell + 200)
    await touch.up()
    await clock.to(tell + 300)

    const ev = await gameEvents(page, { since: chew.t })
    const msg = trace(ev, chew.t)
    expect(only(ev, 'charged').map((e) => e.t), msg).toEqual([t1 + rules.charge])
    expect(only(ev, 'growlStop').map((e) => [e.t, e.reason]), 'released outside: a release, not a cancel').toEqual([[t1 + rules.charge + 80, 'release']])
    expect(only(ev, 'dodge').map((e) => e.t), 'threshold crossed at x = -14 (outside the frame)').toEqual([tell + 116 + 32])
    expect((await roundState(page)).holding, 'no gesture left hanging').toBe(false)
    const log = await inputLog(page, logFrom)
    const outside = log.filter((r) => r.type === 'pointermove' && r.x !== null && r.y !== null && (r.x < 0 || r.y > height))
    expect(outside.length, 'moves outside the frame still reach it').toBeGreaterThanOrEqual(4)
    expect(new Set(outside.map((r) => r.target)), 'captured to #frame').toEqual(new Set(['#frame']))
    const ups = log.filter((r) => r.type === 'pointerup')
    expect(ups.map((r) => (r.y !== null && r.y > height) || (r.x !== null && r.x < 0)), 'both releases happened outside').toEqual([true, true])
    expect(log.filter((r) => r.type === 'pointercancel'), 'leaving the frame never cancels').toEqual([])
  })

  test('touchCancel during a growl discards the partial growl (no charge)', async ({ page, clock, touch }) => {
    const chew = await firstChew(page, clock, await startFight(page, touch))
    const p = gamePoint(page)
    const t1 = chew.t + 50
    await clock.to(t1)
    await touch.down(p.x, p.y)
    await clock.to(t1 + 300)
    await touch.cancel()
    await clock.to(chew.tellStart + rules.dodge + R.graceMs + 40)
    const ev = await gameEvents(page, { since: chew.t })
    const msg = trace(ev, chew.t)
    expect(only(ev, 'growlStop').map((e) => [e.t, e.reason]), msg).toEqual([[t1 + 300, 'cancel']])
    expect(only(ev, 'charged'), msg).toEqual([])
    const end = only(ev, 'exchangeEnd')[0]!
    expect(end.input.growl, 'the cancelled 300 ms growl is discarded').toBe(0)
    expect(end.result.charged).toBe(false)
  })

  test('thumb on the prompts: growl on the ring, flick along the arrow, taps on the discs, finisher on its ring (one KO exchange)', async ({ page, clock, touch }) => {
    // The other tests touch mid-screen. A player presses where the prompt is drawn (bottom third, under
    // the thumb), so every touch here lands on the centre of the visible prompt element.
    const chew = await firstChew(page, clock, await startFight(page, touch))
    const where = async (sel: string, index = 0): Promise<{ x: number; y: number; w: number; h: number }> => {
      await page.clock.runFor(16) // the HUD shows the prompt of the phase on the next frame
      const boxes = await page.locator(sel).evaluateAll((els) =>
        els.map((e) => {
          const r = e.getBoundingClientRect()
          const s = getComputedStyle(e.closest('.cbh-prompt') ?? e)
          return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height, shown: s.visibility === 'visible' }
        }),
      )
      const b = boxes[index]
      expect(b && b.w > 8 && b.h > 8 && b.shown, `${sel} #${index} is on screen: ${JSON.stringify(boxes)}`).toBe(true)
      const at = { x: Math.round(b!.x), y: Math.round(b!.y) }
      const hit = await page.evaluate(({ x, y }) => {
        const el = document.elementFromPoint(x, y)
        return { id: el?.id ?? el?.tagName ?? '', hud: !!el?.closest('[data-hud-ui]') }
      }, at)
      expect(hit, `${sel} centre (${at.x},${at.y}) reaches the game layer`).toEqual({ id: 'view', hud: false })
      return { ...at, w: b!.w, h: b!.h }
    }
    await clock.to(chew.t + 40)
    const ring = await where('.cbh-ring')
    const t1 = chew.t + 60
    await clock.to(t1)
    await touch.down(ring.x, ring.y)
    await clock.to(t1 + rules.charge + 50)
    await touch.up()

    // the swipe lesson rides on the growl prompt, which stays up unchanged through the tell (no HUD tell)
    await clock.to(chew.tellStart + 20)
    const arrow = await where('.cbh-hint .cbh-arrow__svg')
    const sx = Math.round(arrow.x + arrow.w / 4) // tail half of the arrow, flicking toward its head
    const cross = chew.tellStart + 150
    await clock.to(cross - 48)
    await touch.down(sx, arrow.y)
    for (const [dt, dx] of [[-32, 12], [-16, 24], [0, 36], [16, 48]] as const) {
      await clock.to(cross + dt)
      await touch.move(sx - dx, arrow.y)
    }
    await clock.to(cross + 32)
    await touch.up()

    const disc1 = await where('.cbh-tap', 0)
    const disc2 = await where('.cbh-tap', 1)
    for (const [at, disc] of [[80, disc1], [210, disc2]] as const) {
      await clock.to(cross + at)
      await touch.down(disc.x, disc.y)
      await clock.to(cross + at + 30)
      await touch.up()
    }
    const open = cross + 210
    const finRing = await where('.cbh-fin__ring')
    await clock.to(open + 100)
    await touch.down(finRing.x, finRing.y)
    await clock.to(open + 100 + 420)
    await touch.up()
    await clock.by(30)

    const ev = await gameEvents(page, { since: chew.t })
    const msg = `${trace(ev, chew.t)} | ring (${ring.x},${ring.y}) arrow (${sx},${arrow.y}) discs (${disc1.x},${disc1.y}) (${disc2.x},${disc2.y}) finisher (${finRing.x},${finRing.y})`
    expect(only(ev, 'charged').map((e) => e.t), msg).toEqual([t1 + rules.charge])
    expect(only(ev, 'dodge').map((e) => e.t), msg).toEqual([cross])
    expect(only(ev, 'counterTap').map((e) => [e.t, e.n]), msg).toEqual([
      [cross + 80, 1],
      [cross + 210, 2],
    ])
    expect(only(ev, 'finisherRelease').map((e) => [e.heldMs, e.success]), msg).toEqual([[420, true]])
    expect(only(ev, 'roundEnd').map((e) => [e.outcome, e.reason]), msg).toEqual([['win', 'ko']])
  })

  test('swipe threshold in CSS px: 31 px does not dodge, 32 px does', async ({ page, clock, touch }) => {
    const chew0 = await firstChew(page, clock, await startFight(page, touch))
    const p = gamePoint(page, 0.7)
    const flick = async (tell: number, dist: number): Promise<void> => {
      await clock.to(tell + 150)
      await touch.down(p.x, p.y)
      let i = 0
      for (const dx of [10, 20, dist]) {
        await clock.to(tell + 150 + 16 * ++i)
        await touch.move(p.x - dx, p.y)
      }
      await clock.to(tell + 150 + 16 * ++i)
      await touch.up()
    }
    await flick(chew0.tellStart, rules.swipe - 1)
    await clock.to(chew0.tellStart + rules.dodge + R.graceMs + 20)
    let ev = await gameEvents(page, { since: chew0.tellStart })
    expect(only(ev, 'dodge'), `31 px: ${trace(ev, chew0.tellStart)}`).toEqual([])
    expect(only(ev, 'struck').map((e) => [e.t, e.late])).toEqual([[chew0.tellStart + rules.dodge + R.graceMs, false]])

    const end0 = only(ev, 'exchangeEnd')[0]!
    const chew1 = await nextChew(page, clock, end0.t, end0.t + R.recoverHitMs - 1)
    await flick(chew1.tellStart, rules.swipe)
    await clock.to(chew1.tellStart + rules.dodge + R.graceMs + 20)
    ev = await gameEvents(page, { since: chew1.tellStart })
    expect(only(ev, 'dodge').map((e) => [e.t, e.dodgeMs]), `32 px: ${trace(ev, chew1.tellStart)}`).toEqual([[chew1.tellStart + 198, 198]])
    expect(only(ev, 'struck')).toEqual([])
  })
})
