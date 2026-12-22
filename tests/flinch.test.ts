// Cash reads the flinch (docs/DESIGN.md §3.2): a swipe inside the chew, before the tell, ends the exchange with
// his cheap shot (Mango −1, no tell). Noise is not read: a swipe in the chew's first flinchGraceMs, in the tell's
// grace (a late strike), the counter or the recovery. Blind flick-mashing through the real recognizer loses.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { bap as bapTuning, rules, round as tuning } from '../src/tuning.ts'
import { Bot, CLEAN_KO } from '../src/sim/bot.ts'
import { Masher } from '../src/sim/players.ts'
import { Harness, auditEvents, eventsOf, firstOf, replay, simulate } from '../src/sim/simulate.ts'

const harness = (seed = 7): Harness => new Harness({ seed, introMs: 1000 })

describe('Cash reads the flinch', () => {
  test('a flinch ends the chew with his cheap shot (Mango −1); the charge stays; a fresh chew follows', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const h = harness(seed)
      const chew = h.until('chewStart')
      const g = h.press(chew.t + 40)
      h.release(chew.t + 500, g)
      assert.equal(h.state.charged, true)
      const at = chew.t + 600
      h.swipe(at)
      assert.deepEqual(h.last('flinch'), { type: 'flinch', t: at, ex: 0 }, `seed ${seed}`)
      assert.deepEqual(h.state.nerve, { mango: tuning.nerve, cash: tuning.nerve }, 'nothing lands before the cheap shot')
      const shot = h.until('cheapShot')
      assert.deepEqual(shot, { type: 'cheapShot', t: at + bapTuning.cheapShotMs, cause: 'flinch', nerve: { mango: 3, cash: 4 } })
      assert.equal(h.state.charged, true, 'a flinch never spends the charge')
      const next = h.until('chewStart')
      assert.deepEqual([next.t, next.ex], [shot.t + bapTuning.recoverCheapMs, 1])
      assert.equal(h.all('tellStart').length, 0)
      assert.deepEqual(auditEvents(h.events), [])
    }
  })

  test('only a flinch inside the chew is read: in the tell grace, the counter or the recovery it is a plain pre-swipe', () => {
    const h = harness()
    const tell = h.until('tellStart').t
    h.swipe(tell + rules.dodge + 30) // inside the grace: a late strike, not a flinch
    assert.equal(h.all('flinch').length, 0)
    h.swipe(tell + rules.dodge + tuning.graceMs + 200) // recovery
    assert.equal(h.all('preSwipe').length, 1)
    assert.equal(h.all('flinch').length, 0)
    assert.equal(h.all('cheapShot').length, 0)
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
    assert.equal(h.all('flinch').length, 0)
    assert.equal(h.until('struck').t, tell + rules.dodge + tuning.graceMs)
  })

  test('a flick that crosses its 32 px in the first flinchGraceMs of a chew is noise from the recovery', () => {
    const h = harness()
    const chew = h.until('chewStart').t
    h.swipe(chew + bapTuning.flinchGraceMs - 1)
    assert.equal(h.all('flinch').length, 0)
    assert.equal(h.state.phase, 'chew')
    assert.equal(h.until('tellStart').ex, 0)
  })

  test('an honest early flick costs one nerve: the next tell still dodges and the clean exchange still KOs', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const h = harness(seed)
      const chew = h.until('chewStart')
      const g = h.press(chew.t + 40)
      h.release(chew.t + 490, g)
      h.swipe(chew.t + chew.durationMs - 120) // jumped the gun
      h.until('cheapShot')
      const tell = h.until('tellStart')
      assert.equal(tell.ex, 1)
      const d = tell.t + 250
      h.swipe(d)
      assert.deepEqual(h.last('dodge'), { type: 'dodge', t: d, dodgeMs: 250 })
      h.tap(d + 90)
      h.tap(d + 230)
      const open = h.last('finisherOpen')?.t ?? Number.NaN
      const f = h.press(open + 200)
      h.release(open + 650, f)
      const end = firstOf(h.events, 'roundEnd')
      assert.equal(end?.outcome, 'win', `seed ${seed}`)
      assert.deepEqual(end?.nerve, { mango: 3, cash: 0 })
    }
  })

  test('blind flick-mashing (200 seeds at 180, 260, 350, 450, 600 and 1500 ms) never gets a tell and loses by KO', () => {
    for (const period of [180, 260, 350, 450, 600, 1500]) {
      for (let seed = 1; seed <= 200; seed++) {
        const { events } = simulate({ seed, stepMs: 16, endT: 24000, bot: new Masher(period, seed) })
        const end = firstOf(events, 'roundEnd')
        assert.ok(end, `${period} ms seed ${seed}: the round ends`)
        assert.equal(end.outcome, 'loss', `${period} ms seed ${seed}`)
        assert.equal(end.reason, 'ko')
        assert.equal(eventsOf(events, 'cheapShot').length, tuning.nerve)
      }
    }
  })

  test('mashing with taps after each flick (600 and 1500 ms) still never wins', () => {
    for (const period of [600, 1500]) {
      for (let seed = 1; seed <= 60; seed++) {
        const { events } = simulate({ seed, stepMs: 16, endT: 24000, bot: new Masher(period, seed, [70, 230]) })
        assert.equal(firstOf(events, 'roundEnd')?.outcome, 'loss', `${period} ms seed ${seed}`)
      }
    }
  })

  test('a mashed round replays exactly from its delivery log', () => {
    for (const seed of [2, 9]) {
      const live = simulate({ seed, stepMs: 1000 / 60, endT: 24000, bot: new Masher(260, seed) })
      assert.equal(eventsOf(live.events, 'flinch').length, tuning.nerve)
      assert.deepEqual(replay({ seed, frames: live.frames }).events, live.events)
      assert.deepEqual(auditEvents(live.events), [])
    }
  })

  test('the clean scripted plan never flinches and wins its first exchange', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const { events } = simulate({ seed, stepMs: 1000 / 60, endT: 12000, bot: new Bot(CLEAN_KO) })
      assert.equal(eventsOf(events, 'flinch').length, 0)
      assert.equal(eventsOf(events, 'exchangeEnd').length, 1)
      assert.equal(firstOf(events, 'roundEnd')?.outcome, 'win')
    }
  })
})
