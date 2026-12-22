// Cash reads the flinch (docs/DESIGN.md §3.2): a pre-swipe inside the chew resolves nothing, but the
// tell only comes once Mango has held still for a fresh irregular chew loop since that flinch.
// Blind flick-mashing through the real recognizer never gets a tell, so it never wins.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { rules, round as tuning } from '../src/tuning.ts'
import { GestureRecognizer } from '../src/sim/gestures.ts'
import { Bot, CLEAN_KO } from '../src/sim/bot.ts'
import { Harness, auditEvents, eventsOf, firstOf, replay, simulate, sortByTime } from '../src/sim/simulate.ts'
import type { Player } from '../src/sim/simulate.ts'
import type { GameEvent, Input, RoundState } from '../src/sim/types.ts'

const harness = (seed = 7): Harness => new Harness({ seed, introMs: 1000 })

/**
 * A thumb that never watches Cash: every `period` ms (±25 ms, seeded) it flicks left (down, 48 px
 * over 60 ms, up), through the real GestureRecognizer. `taps` adds blind presses after each flick.
 */
class Masher implements Player {
  private readonly rec = new GestureRecognizer()
  private readonly period: number
  private readonly taps: readonly number[]
  private s: number
  private next = Number.NaN
  private pending: Input[] = []

  constructor(period: number, seed: number, taps: readonly number[] = []) {
    this.period = period
    this.taps = taps
    this.s = (seed * 2654435761) >>> 0
  }

  private rnd(): number {
    this.s = (this.s * 1664525 + 1013904223) >>> 0
    return this.s / 4294967296
  }

  step(_state: RoundState, events: readonly GameEvent[], t: number): Input[] {
    for (const e of events) if (e.type === 'roundStart' && Number.isNaN(this.next)) this.next = e.t + 50
    while (!Number.isNaN(this.next) && this.next <= t + 1000) {
      const t0 = this.next
      const r = this.rec
      this.pending.push(...r.pointerDown(1, t0, 260, 600), ...r.pointerMove(1, t0 + 30, 236, 600), ...r.pointerMove(1, t0 + 60, 212, 600), ...r.pointerUp(1, t0 + 70, 212, 600))
      for (const dt of this.taps) this.pending.push(...r.pointerDown(1, t0 + 70 + dt, 200, 600), ...r.pointerUp(1, t0 + 110 + dt, 200, 600))
      this.next += this.period + Math.round((this.rnd() - 0.5) * 50)
    }
    this.pending = sortByTime(this.pending)
    const due = this.pending.filter((i) => i.t <= t)
    this.pending = this.pending.filter((i) => i.t > t)
    return due
  }
}

describe('Cash reads the flinch', () => {
  test('a flinch moves the tell to one fresh chew loop after it, never sooner; nerve and charge untouched', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const h = harness(seed)
      const chew = h.until('chewStart')
      const g = h.press(chew.t + 40)
      h.release(chew.t + 500, g)
      assert.equal(h.state.charged, true)
      const at = chew.t + 600
      h.swipe(at)
      const ext = h.last('chewExtend')
      assert.ok(ext, `seed ${seed}`)
      assert.deepEqual([ext.t, ext.ex], [at, 0])
      assert.ok(ext.loopMs >= tuning.chewMinMs && ext.loopMs <= tuning.chewMaxMs)
      assert.ok(at + ext.loopMs > chew.t + chew.durationMs, 'the tell only ever comes later')
      assert.equal(h.state.charged, true, 'a flinch never spends the charge')
      assert.deepEqual(h.state.nerve, { mango: tuning.nerve, cash: tuning.nerve })
      assert.equal(h.until('tellStart').t, at + ext.loopMs)
      assert.deepEqual(auditEvents(h.events), [])
    }
  })

  test('only a flinch inside the chew is read: in the tell grace, the counter or the recovery it is a plain pre-swipe', () => {
    const h = harness()
    const tell = h.until('tellStart').t
    h.swipe(tell + rules.dodge + 30) // inside the grace: a late strike, not a flinch
    assert.equal(h.all('chewExtend').length, 0)
    h.swipe(tell + rules.dodge + tuning.graceMs + 200) // recovery
    assert.equal(h.all('preSwipe').length, 1)
    assert.equal(h.all('chewExtend').length, 0)
    assert.deepEqual(auditEvents(h.events), [])
  })

  test('a pre-swipe delivered late across the tell start stays an ignored pre-swipe (nothing emitted is rewritten)', () => {
    const h = harness()
    const chew = h.until('chewStart').t
    const tell = chew + h.state.chewMs
    h.advanceTo(tell + 100)
    assert.equal(h.state.phase, 'tell')
    h.swipe(tell - 20)
    assert.deepEqual(h.last('preSwipe'), { type: 'preSwipe', t: tell })
    assert.equal(h.all('chewExtend').length, 0)
    assert.equal(h.until('struck').t, tell + rules.dodge + tuning.graceMs)
  })

  test('every flinch re-reads: flinching each second keeps Cash chewing; holding still a fresh loop gets the tell', () => {
    const h = harness(3)
    const chew = h.until('chewStart').t
    let last = chew + 300
    for (let k = 0; k < 6; k++, last += 1000) h.swipe(last)
    last -= 1000
    assert.equal(h.state.phase, 'chew')
    const exts = h.all('chewExtend')
    assert.ok(exts.length >= 6 - 1, 'each flinch that pushes the tell later is read')
    const tell = h.until('tellStart').t
    assert.ok(tell - last >= tuning.chewMinMs && tell - last <= tuning.chewMaxMs, `still for ${tell - last} ms`)
    assert.deepEqual(auditEvents(h.events), [])
  })

  test('an honest early flick only delays the tell: the reaction to the real tell still dodges and the clean exchange still KOs', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const h = harness(seed)
      const chew = h.until('chewStart')
      const g = h.press(chew.t + 40)
      h.release(chew.t + 490, g)
      h.swipe(chew.t + chew.durationMs - 120) // jumped the gun
      const tell = h.until('tellStart').t
      assert.ok(tell > chew.t + chew.durationMs)
      const d = tell + 250
      h.swipe(d)
      assert.deepEqual(h.last('dodge'), { type: 'dodge', t: d, dodgeMs: 250 })
      h.tap(d + 90)
      h.tap(d + 230)
      const open = h.last('finisherOpen')?.t ?? Number.NaN
      const f = h.press(open + 200)
      h.release(open + 650, f)
      const end = firstOf(h.events, 'roundEnd')
      assert.equal(end?.outcome, 'win', `seed ${seed}`)
      assert.deepEqual(end?.nerve, { mango: 4, cash: 0 })
    }
  })

  test('blind flick-mashing (200 seeds at 180, 260, 350, 450 and 600 ms) never gets a tell and never wins: 4-4 at the buzzer', () => {
    for (const period of [180, 260, 350, 450, 600]) {
      const tally = { win: 0, loss: 0, tie: 0 }
      for (let seed = 1; seed <= 200; seed++) {
        const { events } = simulate({ seed, stepMs: 16, endT: 24000, bot: new Masher(period, seed) })
        const end = firstOf(events, 'roundEnd')
        assert.ok(end, `${period} ms seed ${seed}: the round ends`)
        tally[end.outcome] += 1
        assert.equal(eventsOf(events, 'tellStart').length, 0, `${period} ms seed ${seed}: no tell`)
        assert.equal(end.reason, 'timeout')
        assert.deepEqual(end.nerve, { mango: tuning.nerve, cash: tuning.nerve })
      }
      assert.deepEqual(tally, { win: 0, loss: 0, tie: 200 }, `${period} ms`)
    }
  })

  test('mashing with taps after each flick (600 ms) still never wins', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const { events } = simulate({ seed, stepMs: 16, endT: 24000, bot: new Masher(600, seed, [70, 230]) })
      assert.notEqual(firstOf(events, 'roundEnd')?.outcome, 'win', `seed ${seed}`)
    }
  })

  test('a mashed round replays exactly from its delivery log', () => {
    for (const seed of [2, 9]) {
      const live = simulate({ seed, stepMs: 1000 / 60, endT: 24000, bot: new Masher(260, seed) })
      assert.ok(eventsOf(live.events, 'chewExtend').length > 10)
      assert.deepEqual(replay({ seed, frames: live.frames }).events, live.events)
      assert.deepEqual(auditEvents(live.events), [])
    }
  })

  test('the clean scripted plan still wins its first exchange', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const { events } = simulate({ seed, stepMs: 1000 / 60, endT: 12000, bot: new Bot(CLEAN_KO) })
      assert.equal(eventsOf(events, 'chewExtend').length, 0)
      assert.equal(eventsOf(events, 'exchangeEnd').length, 1)
      assert.equal(firstOf(events, 'roundEnd')?.outcome, 'win')
    }
  })
})
