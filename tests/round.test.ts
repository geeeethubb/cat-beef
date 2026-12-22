// Round controller rules (docs/DESIGN.md §3): every boundary at its edge and 1 ms beyond.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { bap as bapTuning, rules, round as tuning } from '../src/tuning.ts'
import { Round, chewDurations } from '../src/sim/round.ts'
import type { RoundOptions } from '../src/sim/round.ts'
import { Harness, auditEvents, eventsOf, firstOf, simulate } from '../src/sim/simulate.ts'
import { ATTRACT, Bot, CLEAN_KO, FLINCH, LOSS, SPAM, TIE } from '../src/sim/bot.ts'
import type { GameEvent } from '../src/sim/types.ts'

const SEED = 7
const INTRO = 1000
const GRACE = tuning.graceMs
const TELL_CLOSE = rules.dodge + GRACE
const COUNTER_CLOSE = rules.counter + GRACE
const FINISHER_CLOSE = rules.open + GRACE

const harness = (opts: Partial<RoundOptions> = {}): Harness => new Harness({ seed: SEED, introMs: INTRO, ...opts })

const clean = (h: Harness): void => assert.deepEqual(auditEvents(h.events), [])

/** Growl 450 ms from chew start + 50 (banks at + 450); returns the tell start. */
function growlThenTell(h: Harness): number {
  const chew = h.until('chewStart').t
  const g = h.press(chew + 50)
  h.release(chew + 500, g)
  assert.equal(h.all('charged').length, 1)
  return h.until('tellStart').t
}

/** Charged dodge at tell + 100, taps at +50 and +100: returns the finisher open time (the second tap). */
function openFinisher(h: Harness): number {
  const d = growlThenTell(h) + 100
  h.swipe(d)
  h.tap(d + 50)
  h.tap(d + 100)
  assert.deepEqual(h.last('finisherOpen'), { type: 'finisherOpen', t: d + 100 })
  assert.equal(h.state.phase, 'finisher')
  return d + 100
}

/**
 * Neutral dodges, with one swipe time chosen so that a boundary of the next exchange lands exactly
 * on the timeout: its chew start, its chew end, or its tell close (that exchange then never swipes).
 */
function alignTimeout(align: 'chewStart' | 'chewEnd' | 'tellClose'): { h: Harness; tOut: number; ex: number } {
  for (let seed = 1; seed <= 400; seed++) {
    const h = new Harness({ seed, introMs: INTRO })
    let tOut = Number.NaN
    let target = -1
    while (h.state.phase !== 'over') {
      for (const e of h.step()) {
        if (e.type === 'chewStart' && e.ex === 0) tOut = e.t + tuning.durationMs
        if (e.type !== 'tellStart' || e.ex === target) continue
        const toChew = COUNTER_CLOSE + tuning.recoverCounterMs
        const chew = chewDurations(seed, e.ex + 2)[e.ex + 1] ?? 0
        const lead = align === 'chewStart' ? toChew : align === 'chewEnd' ? toChew + chew : toChew + chew + TELL_CLOSE
        const s = tOut - e.t - lead
        if (target < 0 && s >= 0 && s <= rules.dodge) {
          target = e.ex + 1
          h.swipe(e.t + s)
        } else h.swipe(e.t + 150)
      }
    }
    if (target >= 0) return { h, tOut, ex: target }
  }
  throw new Error(`no seed aligns the timeout with a ${align}`)
}

/** The phase in effect when the timeout fired, from the events logged before timeUp. */
function phaseAtTimeout(events: readonly GameEvent[]): string {
  let phase = 'idle'
  for (const e of events) {
    if (e.type === 'timeUp') return phase
    if (e.type === 'roundStart') phase = 'intro'
    if (e.type === 'chewStart') phase = 'chew'
    if (e.type === 'tellStart') phase = 'tell'
    if (e.type === 'dodge') phase = 'counter'
    if (e.type === 'finisherOpen') phase = 'finisher'
    if (e.type === 'exchangeEnd') phase = 'recover'
  }
  return 'none'
}

describe('round flow', () => {
  test('idle until start; intro, then the round clock starts at the first chew', () => {
    const r = new Round({ seed: SEED, introMs: INTRO })
    r.input({ kind: 'press', t: 5, g: 1 })
    r.advanceTo(50)
    assert.equal(r.state.phase, 'idle')
    assert.deepEqual(r.drain(), [])
    r.start(100)
    assert.deepEqual(r.drain(), [{ type: 'roundStart', t: 100, seed: SEED, introMs: INTRO }])
    r.advanceTo(100 + INTRO - 1)
    assert.equal(r.state.phase, 'intro')
    assert.ok(Number.isNaN(r.state.clockStart))
    assert.equal(r.state.timeLeftMs, tuning.durationMs)
    r.advanceTo(100 + INTRO)
    const [chew] = chewDurations(SEED, 1)
    assert.deepEqual(r.drain(), [{ type: 'chewStart', t: 100 + INTRO, ex: 0, durationMs: chew }])
    assert.equal(r.state.phase, 'chew')
    assert.equal(r.state.clockStart, 100 + INTRO)
    assert.equal(r.state.chewMs, chew)
    r.advanceTo(100 + INTRO + 250)
    assert.equal(r.state.timeLeftMs, tuning.durationMs - 250)
  })

  test('defaults come from tuning: intro, nerve, rush locked', () => {
    const r = new Round({ seed: 1 })
    assert.equal(r.introMs, tuning.introMs)
    assert.equal(r.rush, false)
    assert.deepEqual(r.state.nerve, { mango: tuning.nerve, cash: tuning.nerve })
  })

  test('no input at all: struck every exchange at tellStart + 460, KO loss', () => {
    const h = harness()
    const end = h.until('roundEnd')
    const tells = h.all('tellStart')
    const struck = h.all('struck')
    assert.equal(struck.length, tuning.nerve)
    struck.forEach((s, k) => {
      assert.equal(s.t, (tells[k]?.t ?? Number.NaN) + TELL_CLOSE)
      assert.equal(s.late, false)
      assert.equal(s.nerve.mango, tuning.nerve - 1 - k)
    })
    // Recover after a hit, then the next chew.
    const ends = h.all('exchangeEnd')
    const chews = h.all('chewStart')
    assert.equal(chews[1]?.t, (ends[0]?.t ?? Number.NaN) + tuning.recoverHitMs)
    assert.equal(end.outcome, 'loss')
    assert.equal(end.reason, 'ko')
    assert.equal(end.t, struck[struck.length - 1]?.t)
    assert.deepEqual(end.nerve, { mango: 0, cash: tuning.nerve })
    assert.equal(end.sleeper, false)
    clean(h)
  })
})

describe('growl and charge', () => {
  test('growl 399 ms does not bank; 400 ms banks exactly at the 400 ms mark', () => {
    for (const ms of [399, 400]) {
      const h = harness()
      const chew = h.until('chewStart').t
      const g = h.press(chew + 100)
      assert.deepEqual(h.last('growlStart'), { type: 'growlStart', t: chew + 100 })
      h.release(chew + 100 + ms, g)
      assert.deepEqual(h.all('charged').map((e) => e.t), ms >= rules.charge ? [chew + 500] : [])
      assert.deepEqual(h.all('growlStop'), [{ type: 'growlStop', t: chew + 100 + ms, reason: 'release' }])
      assert.equal(h.state.charged, ms >= rules.charge)
      const end = h.until('exchangeEnd')
      assert.equal(end.input.growl, ms)
      assert.equal(end.result.charged, ms >= rules.charge)
      clean(h)
    }
  })

  test('the gold ring state: growlMs runs while held and resets on release', () => {
    const h = harness()
    const chew = h.until('chewStart').t
    const g = h.press(chew + 100)
    h.advanceTo(chew + 350)
    assert.equal(h.state.growlMs, 250)
    assert.equal(h.state.holding, true)
    h.release(chew + 360, g)
    assert.equal(h.state.growlMs, 0)
    assert.equal(h.state.holding, false)
  })

  test('a hold that starts in the intro growls from chew start', () => {
    const h = harness()
    const g = h.press(300)
    const chew = h.until('chewStart').t
    assert.equal(chew, INTRO)
    assert.deepEqual(h.last('growlStart'), { type: 'growlStart', t: chew })
    h.release(chew + 400, g)
    assert.deepEqual(h.all('charged'), [{ type: 'charged', t: chew + 400 }])
  })

  test('a hold that starts in recover growls from the next chew start', () => {
    const h = harness()
    const end = h.until('exchangeEnd')
    const g = h.press(end.t + 100)
    const chew = h.until('chewStart').t
    assert.deepEqual(h.last('growlStart'), { type: 'growlStart', t: chew })
    h.release(chew + 399, g)
    assert.equal(h.all('charged').length, 0)
  })

  test('a growl that reaches 400 ms exactly as the tell starts banks; 399 ms does not', () => {
    for (const ms of [399, 400]) {
      const h = harness()
      const chew = h.until('chewStart').t
      const tell = chew + h.state.chewMs
      h.press(tell - ms)
      h.until('tellStart')
      assert.deepEqual(h.last('growlStop'), { type: 'growlStop', t: tell, reason: 'tell' })
      assert.equal(h.all('charged').length, ms >= rules.charge ? 1 : 0)
      const end = h.until('exchangeEnd')
      assert.equal(end.input.growl, ms)
      assert.equal(end.result.charged, ms >= rules.charge)
    }
  })

  test('growls do not add up: two 300 ms holds bank nothing', () => {
    const h = harness()
    const chew = h.until('chewStart').t
    const a = h.press(chew + 100)
    h.release(chew + 400, a)
    const b = h.press(chew + 450)
    h.release(chew + 750, b)
    const end = h.until('exchangeEnd')
    assert.equal(h.all('charged').length, 0)
    assert.equal(end.input.growl, 300)
    assert.equal(end.result.charged, false)
  })

  test('struck while charged keeps the charge; growling again while charged is cosmetic', () => {
    const h = harness()
    growlThenTell(h)
    const first = h.until('exchangeEnd')
    assert.deepEqual(first.result, { taken: 1, dealt: 0, charged: true })
    assert.equal(h.state.charged, true)
    const chew = h.until('chewStart').t
    const g = h.press(chew + 20)
    h.release(chew + 700, g)
    assert.equal(h.all('charged').length, 1, 'no second charged event')
    const second = h.until('exchangeEnd')
    assert.equal(second.ex, 1)
    assert.equal(second.input.charged, true)
    assert.equal(second.result.charged, true)
  })
})

describe('tell and dodge', () => {
  test('dodge 420 ms succeeds; 421 ms (inside the grace) is a late strike at 421', () => {
    const a = harness()
    const tellA = a.until('tellStart').t
    a.swipe(tellA + rules.dodge)
    assert.deepEqual(a.last('dodge'), { type: 'dodge', t: tellA + 420, dodgeMs: 420 })
    assert.equal(a.state.phase, 'counter')
    assert.equal(a.state.phaseStart, tellA + 420)

    const b = harness()
    const tellB = b.until('tellStart').t
    b.swipe(tellB + rules.dodge + 1)
    assert.equal(b.all('dodge').length, 0)
    assert.deepEqual(b.last('struck'), { type: 'struck', t: tellB + 421, late: true, nerve: { mango: 3, cash: 4 } })
    const end = b.last('exchangeEnd')
    assert.equal(end?.t, tellB + 421)
    assert.equal(end?.input.dodge, 421)
    assert.deepEqual(end?.result, { taken: 1, dealt: 0, charged: false })
  })

  test('the grace is a closed window: 460 ms is still a late strike, 461 ms finds it closed', () => {
    const a = harness()
    const tellA = a.until('tellStart').t
    a.swipe(tellA + TELL_CLOSE)
    assert.deepEqual(a.last('struck'), { type: 'struck', t: tellA + TELL_CLOSE, late: true, nerve: { mango: 3, cash: 4 } })
    assert.equal(a.all('preSwipe').length, 0)

    const b = harness()
    const tellB = b.until('tellStart').t
    b.swipe(tellB + TELL_CLOSE + 1)
    assert.deepEqual(b.last('struck'), { type: 'struck', t: tellB + TELL_CLOSE, late: false, nerve: { mango: 3, cash: 4 } })
    assert.deepEqual(b.last('preSwipe'), { type: 'preSwipe', t: tellB + TELL_CLOSE + 1 })
    assert.equal(b.last('exchangeEnd')?.input.left, undefined)
  })

  test('swipe distance 31 px fails, 32 px dodges (exchange() decides)', () => {
    for (const left of [31, 32]) {
      const h = harness()
      const tell = h.until('tellStart').t
      h.swipe(tell + 100, left)
      if (left >= rules.swipe) {
        assert.deepEqual(h.last('dodge'), { type: 'dodge', t: tell + 100, dodgeMs: 100 })
      } else {
        assert.deepEqual(h.last('struck'), { type: 'struck', t: tell + 100, late: false, nerve: { mango: 3, cash: 4 } })
        assert.equal(h.last('exchangeEnd')?.input.left, 31)
      }
    }
  })

  test('a short swipe on time is a strike but not late', () => {
    const h = harness()
    const tell = h.until('tellStart').t
    h.swipe(tell + rules.dodge, rules.swipe - 1)
    assert.deepEqual(h.last('struck'), { type: 'struck', t: tell + 420, late: false, nerve: { mango: 3, cash: 4 } })
  })

  test('a swipe exactly at tellStart dodges at 0 ms', () => {
    const h = harness()
    const tell = h.until('tellStart').t
    h.swipe(tell)
    assert.deepEqual(h.last('dodge'), { type: 'dodge', t: tell, dodgeMs: 0 })
  })

  test("a pre-swipe at -1 ms is a flinch: no tell, Cash's cheap shot lands cheapShotMs later, a fresh chew follows the recovery", () => {
    const a = harness()
    const chew = a.until('chewStart').t
    const tell = chew + a.state.chewMs
    a.swipe(tell - 1)
    assert.deepEqual(a.last('preSwipe'), { type: 'preSwipe', t: tell - 1 })
    assert.deepEqual(a.last('flinch'), { type: 'flinch', t: tell - 1, ex: 0 })
    assert.equal(a.state.phase, 'punish')
    assert.deepEqual(a.state.nerve, { mango: 4, cash: 4 })
    const shot = tell - 1 + bapTuning.cheapShotMs
    assert.deepEqual(a.until('cheapShot'), { type: 'cheapShot', t: shot, cause: 'flinch', nerve: { mango: 3, cash: 4 } })
    assert.deepEqual(a.until('chewStart'), { type: 'chewStart', t: shot + bapTuning.recoverCheapMs, ex: 1, durationMs: chewDurations(SEED, 2)[1] })
    // that chew never had a tell, and nothing resolved through exchange()
    assert.equal(a.all('tellStart').length, 0)
    assert.equal(a.all('exchangeEnd').length, 0)
    clean(a)

    // a new gesture still dodges the next tell
    const b = harness()
    b.until('chewStart')
    b.swipe(tell - 1)
    const next = b.until('tellStart').t
    b.swipe(next + 200)
    assert.deepEqual(b.last('dodge'), { type: 'dodge', t: next + 200, dodgeMs: 200 })
    clean(b)
  })

  test('one swipe per gesture: the flinching gesture swipes once; its next flick is ignored', () => {
    const h = harness()
    const chew = h.until('chewStart').t
    const tell = chew + h.state.chewMs
    const g = h.press(tell - 300)
    h.swipe(tell - 50, 48, g)
    h.swipe(tell - 10, 48, g)
    h.release(tell + 100, g)
    assert.equal(h.all('preSwipe').length, 1)
    assert.equal(h.all('flinch').length, 1)
    assert.deepEqual(h.last('growlStop'), { type: 'growlStop', t: tell - 50, reason: 'cancel' })
    assert.equal(h.until('cheapShot').t, tell - 50 + bapTuning.cheapShotMs)
    clean(h)
  })
})

describe('counter', () => {
  test('a tap at 600 ms lands, 601 ms does not; the counter closes at dodge + 600 + grace', () => {
    for (const at of [600, 601]) {
      const h = harness()
      const d = h.until('tellStart').t + 100
      h.swipe(d)
      h.tap(d + at, 20)
      const end = h.until('exchangeEnd')
      assert.deepEqual(h.all('counterTap'), at <= rules.counter ? [{ type: 'counterTap', t: d + at, n: 1 }] : [])
      assert.equal(end.t, d + COUNTER_CLOSE)
      assert.deepEqual(end.input.taps, [at])
      assert.deepEqual(end.result, { taken: 0, dealt: at <= rules.counter ? 1 : 0, charged: false })
    }
  })

  test('taps [0, 600] land two; [0, 601] land one', () => {
    for (const second of [600, 601]) {
      const h = harness()
      const d = h.until('tellStart').t + 100
      h.swipe(d)
      h.tap(d, 20)
      h.tap(d + second, 20)
      h.advanceTo(d + COUNTER_CLOSE)
      const end = h.all('exchangeEnd')[0]
      assert.equal(end?.ex, 0)
      assert.equal(end?.result.dealt, second <= rules.counter ? 2 : 1)
      assert.equal(end?.t, second <= rules.counter ? d + second : d + COUNTER_CLOSE, 'the counter ends at the second tap')
    }
  })

  test('the first counter tap is reported at its press time and drops displayed nerve at once', () => {
    const h = harness()
    const d = h.until('tellStart').t + 100
    h.swipe(d)
    h.press(d + 137)
    assert.deepEqual(h.last('counterTap'), { type: 'counterTap', t: d + 137, n: 1 })
    assert.equal(h.state.taps, 1)
    assert.equal(h.state.nerve.cash, 3)
    const end = h.until('exchangeEnd')
    assert.equal(end.nerve.cash, 3)
  })

  test('the swipe gesture release is never a tap', () => {
    const h = harness()
    const tell = h.until('tellStart').t
    const g = h.press(tell + 50)
    h.swipe(tell + 100, 48, g)
    h.release(tell + 160, g)
    const end = h.until('exchangeEnd')
    assert.equal(h.all('counterTap').length, 0)
    assert.deepEqual(end.input.taps, [])
    assert.equal(end.result.dealt, 0)
  })

  test('a growl hold that swipes in the tell is not a tap when it lifts', () => {
    const h = harness()
    const chew = h.until('chewStart').t
    const g = h.press(chew + 50)
    const tell = h.until('tellStart').t
    h.swipe(tell + 80, 48, g)
    h.release(tell + 120, g)
    h.tap(tell + 300)
    const end = h.until('exchangeEnd')
    assert.deepEqual(end.input.taps, [220])
    assert.equal(end.result.dealt, 1)
  })

  test('a press carrying the swipe gesture id is never a tap (malformed source)', () => {
    const h = harness()
    const d = h.until('tellStart').t + 100
    const g = h.swipe(d)
    h.press(d + 50, g)
    h.release(d + 80, g)
    h.tap(d + 120)
    const end = h.until('exchangeEnd')
    assert.deepEqual(end.input.taps, [120])
    assert.equal(end.result.dealt, 1)
  })

  test('third tap ignored: the counter ends at the second tap', () => {
    const h = harness()
    const d = h.until('tellStart').t + 100
    h.swipe(d)
    h.tap(d + 50, 20)
    h.tap(d + 100, 20)
    h.tap(d + 150, 20)
    assert.deepEqual(
      h.all('counterTap').map((e) => [e.t, e.n]),
      [
        [d + 50, 1],
        [d + 100, 2],
      ],
    )
    const end = h.last('exchangeEnd')
    assert.equal(end?.t, d + 100)
    assert.deepEqual(end?.input.taps, [50, 100])
    assert.equal(end?.result.dealt, 2)
    assert.equal(h.all('finisherOpen').length, 0, 'no finisher without a charge')
  })
})

describe('finisher', () => {
  test('hold 299 fails, 300 succeeds, 650 succeeds, 651 fails', () => {
    for (const held of [299, 300, 650, 651]) {
      const ok = held >= rules.min && held <= rules.max
      const h = harness()
      const open = openFinisher(h)
      const g = h.press(open + 100)
      assert.deepEqual(h.last('finisherPress'), { type: 'finisherPress', t: open + 100 })
      assert.equal(h.state.finisherPressT, open + 100)
      h.release(open + 100 + held, g)
      assert.deepEqual(h.last('finisherRelease'), { type: 'finisherRelease', t: open + 100 + held, heldMs: held, success: ok })
      const end = h.last('exchangeEnd')
      assert.equal(end?.input.press, 100)
      assert.equal(end?.input.release, 100 + held)
      assert.deepEqual(end?.result, { taken: 0, dealt: ok ? 4 : 2, charged: false })
      clean(h)
    }
  })

  test('press at 1200 ms spends the charge; 1201 ms (in the grace) does not', () => {
    for (const at of [1200, 1201]) {
      const spent = at <= rules.open
      const h = harness()
      const open = openFinisher(h)
      h.press(open + at)
      assert.deepEqual(h.until('finisherExpire'), { type: 'finisherExpire', t: open + FINISHER_CLOSE, pressed: spent })
      const end = h.last('exchangeEnd')
      assert.equal(end?.input.press, at)
      assert.deepEqual(end?.result, { taken: 0, dealt: 2, charged: !spent })
      assert.equal(h.state.charged, !spent)
    }
  })

  test('release at 1200 ms succeeds; 1201 ms (in the grace) fails and spends the charge', () => {
    for (const at of [1200, 1201]) {
      const ok = at <= rules.open
      const h = harness()
      const open = openFinisher(h)
      const g = h.press(open + at - 300)
      h.release(open + at, g)
      assert.deepEqual(h.last('finisherRelease'), { type: 'finisherRelease', t: open + at, heldMs: 300, success: ok })
      assert.deepEqual(h.last('exchangeEnd')?.result, { taken: 0, dealt: ok ? 4 : 2, charged: false })
    }
  })

  test('no press keeps the charge for the next exchange', () => {
    const h = harness()
    const open = openFinisher(h)
    assert.deepEqual(h.until('finisherExpire'), { type: 'finisherExpire', t: open + FINISHER_CLOSE, pressed: false })
    const end = h.last('exchangeEnd')
    assert.deepEqual(end?.result, { taken: 0, dealt: 2, charged: true })
    assert.equal(h.state.charged, true)
    const chew = h.until('chewStart')
    assert.equal(chew.t, open + FINISHER_CLOSE + tuning.recoverFinisherMs)
    assert.equal(h.until('exchangeEnd').input.charged, true)
  })

  test('a miss (too short) spends the charge', () => {
    const h = harness()
    const open = openFinisher(h)
    const g = h.press(open + 100)
    h.release(open + 200, g)
    assert.equal(h.last('finisherRelease')?.success, false)
    assert.deepEqual(h.last('exchangeEnd')?.result, { taken: 0, dealt: 2, charged: false })
    assert.equal(h.state.charged, false)
  })

  test('the finisher needs a new press: holding the second tap does nothing', () => {
    const h = harness()
    const d = growlThenTell(h) + 100
    h.swipe(d)
    h.tap(d + 50)
    const second = h.press(d + 100)
    assert.equal(h.all('finisherOpen').length, 1)
    h.release(d + 100 + 400, second)
    const end = h.until('exchangeEnd')
    assert.equal(h.all('finisherPress').length, 0)
    assert.equal(h.all('finisherRelease').length, 0)
    assert.deepEqual(h.last('finisherExpire'), { type: 'finisherExpire', t: d + 100 + FINISHER_CLOSE, pressed: false })
    assert.deepEqual(end.result, { taken: 0, dealt: 2, charged: true })
  })

  test('a clean first exchange wins by KO', () => {
    const h = harness()
    const open = openFinisher(h)
    const g = h.press(open + 200)
    h.release(open + 600, g)
    const end = h.last('roundEnd')
    assert.ok(end)
    assert.equal(end.t, open + 600)
    assert.equal(end.outcome, 'win')
    assert.equal(end.reason, 'ko')
    assert.deepEqual(end.nerve, { mango: 4, cash: 0 })
    assert.equal(h.all('exchangeEnd').length, 1)
    assert.equal(h.state.phase, 'over')
    assert.equal(h.state.outcome, 'win')
    clean(h)
  })

  test('Gold Rush (when unlocked): one tap in the window replaces the held finisher', () => {
    for (const at of [300, 1201]) {
      const h = harness({ rush: true })
      const open = openFinisher(h)
      h.tap(open + at, 30)
      const ok = at <= rules.open
      assert.deepEqual(h.last('finisherRelease'), { type: 'finisherRelease', t: open + at, heldMs: 0, success: ok })
      const end = h.all('exchangeEnd')[0]
      assert.equal(end?.input.rush, true)
      assert.equal(end?.input.special, at)
      assert.equal(end?.input.press, undefined)
      assert.deepEqual(end?.result, { taken: 0, dealt: ok ? 4 : 2, charged: !ok })
    }
  })
})

describe('cancel', () => {
  test('cancel discards a partial growl', () => {
    const h = harness()
    const chew = h.until('chewStart').t
    const g = h.press(chew + 100)
    h.cancel(chew + 450, g)
    assert.deepEqual(h.last('growlStop'), { type: 'growlStop', t: chew + 450, reason: 'cancel' })
    assert.equal(h.state.holding, false)
    assert.equal(h.state.growlMs, 0)
    h.release(chew + 600, g)
    h.advanceTo(chew + 700)
    assert.equal(h.all('charged').length, 0)
    const end = h.until('exchangeEnd')
    assert.equal(end.input.growl, 0)
    assert.equal(end.result.charged, false)
  })

  test('cancel after the charge banked keeps the charge', () => {
    const h = harness()
    const chew = h.until('chewStart').t
    const g = h.press(chew + 100)
    h.cancel(chew + 600, g)
    assert.deepEqual(h.all('charged'), [{ type: 'charged', t: chew + 500 }])
    const end = h.until('exchangeEnd')
    assert.equal(end.input.growl, 400)
    assert.equal(end.result.charged, true)
  })

  test('cancel discards a finisher press; a new press can still finish', () => {
    const h = harness()
    const open = openFinisher(h)
    const g = h.press(open + 100)
    h.cancel(open + 300, g)
    assert.ok(Number.isNaN(h.state.finisherPressT))
    assert.equal(h.all('finisherRelease').length, 0)
    const g2 = h.press(open + 400)
    h.release(open + 800, g2)
    assert.deepEqual(h.last('finisherRelease'), { type: 'finisherRelease', t: open + 800, heldMs: 400, success: true })
    const end = h.last('exchangeEnd')
    assert.equal(end?.input.press, 400)
    assert.equal(end?.input.release, 800)
  })

  test('a cancelled finisher press with no new press keeps the charge', () => {
    const h = harness()
    const open = openFinisher(h)
    const g = h.press(open + 100)
    h.cancel(open + 900, g)
    assert.deepEqual(h.until('finisherExpire'), { type: 'finisherExpire', t: open + FINISHER_CLOSE, pressed: false })
    assert.deepEqual(h.last('exchangeEnd')?.result, { taken: 0, dealt: 2, charged: true })
  })
})

describe('end of round', () => {
  test('timeout per phase (seed sweep): chew and recover end at once; tell and counter finish first; equal nerve ties', () => {
    const seen = new Set<string>()
    for (let seed = 1; seed <= 300 && seen.size < 4; seed++) {
      const h = new Harness({ seed, introMs: INTRO })
      const swipeAt = 100 + ((seed * 37) % 300)
      while (h.state.phase !== 'over') for (const e of h.step()) if (e.type === 'tellStart') h.swipe(e.t + swipeAt)
      const tOut = (firstOf(h.events, 'chewStart')?.t ?? Number.NaN) + tuning.durationMs
      const timeUp = h.last('timeUp')
      const end = h.last('roundEnd')
      assert.ok(timeUp && end)
      assert.equal(timeUp.t, tOut)
      const phase = phaseAtTimeout(h.events)
      seen.add(phase)
      const after = h.events.slice(h.events.indexOf(timeUp) + 1)
      if (phase === 'chew' || phase === 'recover') {
        assert.equal(end.t, tOut, `seed ${seed}: ends at once in ${phase}`)
        assert.equal(eventsOf(after, 'exchangeEnd').length, 0)
        if (phase === 'chew') {
          const lastChew = h.last('chewStart')
          assert.equal(eventsOf(h.events, 'exchangeEnd').filter((e) => e.ex === lastChew?.ex).length, 0)
        }
      } else {
        const fin = eventsOf(after, 'exchangeEnd')
        assert.equal(fin.length, 1, `seed ${seed}: the ${phase} exchange finishes`)
        assert.ok((fin[0]?.t ?? 0) >= tOut)
        assert.equal(end.t, fin[0]?.t)
      }
      assert.equal(end.reason, 'timeout')
      assert.equal(end.outcome, 'tie')
      assert.deepEqual(end.nerve, { mango: 4, cash: 4 })
      assert.equal(end.sleeper, false)
      assert.equal(h.state.timeLeftMs, 0)
      clean(h)
    }
    assert.deepEqual([...seen].sort(), ['chew', 'counter', 'recover', 'tell'])
  })

  test('timeout during the counter completes the exchange; a tap after the buzzer still lands', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const h = new Harness({ seed, introMs: INTRO })
      let tOut = Number.NaN
      let dodge = Number.NaN
      while (h.state.phase !== 'over') {
        for (const e of h.step()) {
          if (e.type === 'chewStart' && e.ex === 0) tOut = e.t + tuning.durationMs
          if (e.type !== 'tellStart') continue
          const d = e.t + 150
          h.swipe(d)
          if (tOut > d && tOut + 10 <= d + rules.counter) {
            dodge = d
            h.tap(tOut + 10, 30)
          }
        }
      }
      if (Number.isNaN(dodge)) continue
      const timeUp = h.last('timeUp')
      const tap = h.last('counterTap')
      const end = h.last('roundEnd')
      assert.ok(timeUp && tap && end)
      assert.equal(timeUp.t, tOut)
      assert.equal(tap.t, tOut + 10)
      assert.ok(h.events.indexOf(timeUp) < h.events.indexOf(tap))
      assert.equal(h.last('exchangeEnd')?.t, dodge + COUNTER_CLOSE)
      assert.equal(end.t, dodge + COUNTER_CLOSE)
      assert.equal(end.reason, 'timeout')
      assert.equal(end.outcome, 'win')
      assert.deepEqual(end.nerve, { mango: 4, cash: 3 })
      clean(h)
      return
    }
    assert.fail('no seed put the timeout inside a counter window')
  })

  test('timeout during chew ends immediately and drops an active growl (the buzzer beats a charge due at the same ms)', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const h = new Harness({ seed, introMs: INTRO })
      let tOut = Number.NaN
      let held = false
      while (h.state.phase !== 'over') {
        for (const e of h.step()) {
          if (e.type === 'chewStart' && e.ex === 0) tOut = e.t + tuning.durationMs
          if (e.type === 'chewStart' && tOut - rules.charge > e.t && tOut < e.t + e.durationMs) {
            h.press(tOut - rules.charge)
            held = true
          }
          if (e.type === 'tellStart') h.swipe(e.t + 150)
        }
      }
      if (!held) continue
      const end = h.last('roundEnd')
      assert.ok(end)
      assert.equal(end.t, tOut)
      assert.equal(h.all('charged').length, 0)
      assert.deepEqual(h.last('growlStop'), { type: 'growlStop', t: tOut, reason: 'cancel' })
      assert.equal(h.last('chewStart')?.ex, h.state.ex)
      assert.equal(h.all('exchangeEnd').length, h.state.ex, 'the interrupted exchange never resolves')
      clean(h)
      return
    }
    assert.fail('no seed put the timeout inside a chew')
  })

  test('timeout exactly at a chew start: the chew never starts, the round ends at once', () => {
    const { h, tOut, ex } = alignTimeout('chewStart')
    assert.equal(h.all('chewStart').filter((e) => e.ex === ex).length, 0)
    assert.equal(h.last('exchangeEnd')?.t, tOut - tuning.recoverCounterMs)
    assert.deepEqual(
      h.events.slice(-2).map((e) => [e.type, e.t]),
      [
        ['timeUp', tOut],
        ['roundEnd', tOut],
      ],
    )
    assert.equal(h.last('roundEnd')?.reason, 'timeout')
  })

  test('timeout exactly at a chew end: the tell never starts, the round ends at once', () => {
    const { h, tOut, ex } = alignTimeout('chewEnd')
    const chew = h.all('chewStart').find((e) => e.ex === ex)
    assert.ok(chew)
    assert.equal(chew.t + chew.durationMs, tOut)
    assert.equal(h.all('tellStart').filter((e) => e.ex === ex).length, 0)
    assert.deepEqual(
      h.events.slice(-2).map((e) => [e.type, e.t]),
      [
        ['timeUp', tOut],
        ['roundEnd', tOut],
      ],
    )
  })

  test('timeout exactly at the tell close: the strike still lands, then the round ends', () => {
    const { h, tOut, ex } = alignTimeout('tellClose')
    assert.equal(h.all('tellStart').find((e) => e.ex === ex)?.t, tOut - TELL_CLOSE)
    assert.deepEqual(
      h.events.slice(-4).map((e) => [e.type, e.t]),
      [
        ['timeUp', tOut],
        ['struck', tOut],
        ['exchangeEnd', tOut],
        ['roundEnd', tOut],
      ],
    )
    const end = h.last('roundEnd')
    assert.equal(end?.reason, 'timeout')
    assert.equal(end?.outcome, 'loss')
    assert.deepEqual(end?.nerve, { mango: 3, cash: 4 })
  })

  test('rematch: presses before endT + resultLockMs are ignored, the first one after emits once', () => {
    const h = harness()
    const end = h.until('roundEnd')
    const lock = end.t + tuning.resultLockMs
    const a = h.press(end.t)
    h.release(end.t + 50, a)
    const b = h.press(lock - 1)
    h.release(lock + 40, b)
    assert.equal(h.all('rematch').length, 0, 'a press held across the lock does not count')
    h.tap(lock + 100)
    h.tap(lock + 200)
    assert.deepEqual(h.all('rematch'), [{ type: 'rematch', t: lock + 100 }])

    const exact = harness()
    const end2 = exact.until('roundEnd')
    exact.press(end2.t + tuning.resultLockMs)
    assert.deepEqual(exact.all('rematch'), [{ type: 'rematch', t: end2.t + tuning.resultLockMs }])
  })
})

describe('seeded streams', () => {
  test('same seed, same chew durations, whatever the inputs', () => {
    const a = chewDurations(42, 12)
    assert.deepEqual(a, chewDurations(42, 12))
    assert.notDeepEqual(a, chewDurations(43, 12))
    for (const d of chewDurations(5, 400)) {
      assert.ok(Number.isInteger(d) && d >= tuning.chewMinMs && d <= tuning.chewMaxMs, String(d))
    }
    const spread = chewDurations(5, 400)
    assert.ok(Math.min(...spread) < tuning.chewMinMs + 30 && Math.max(...spread) > tuning.chewMaxMs - 30)
    // ATTRACT's baps and guard, SPAM's flinches and cheap shots never shift the stream (ATTRACT plays one chew)
    for (const bot of [undefined, new Bot(TIE), new Bot(SPAM), new Bot(ATTRACT), new Bot(FLINCH)]) {
      const run = simulate({ seed: 42, stepMs: 16, endT: 40000, bot })
      const seen = eventsOf(run.events, 'chewStart').map((e) => e.durationMs)
      assert.ok(seen.length >= (bot?.plan === ATTRACT ? 1 : 2))
      assert.deepEqual(seen, a.slice(0, seen.length))
    }
  })

  test('sleeper: deterministic per seed, on wins only, about sleeperChance often, forced on demand', () => {
    const N = 120
    let shown = 0
    for (let seed = 1; seed <= N; seed++) {
      const win = simulate({ seed, stepMs: 16, endT: 12000, bot: new Bot(CLEAN_KO) })
      assert.equal(win.state.outcome, 'win')
      const again = simulate({ seed, stepMs: 1000 / 30, endT: 12000, bot: new Bot(CLEAN_KO) })
      assert.equal(again.state.sleeper, win.state.sleeper)
      // Its own stream: a win one exchange later (one more chew drawn) reveals the same.
      const later = simulate({ seed, stepMs: 16, endT: 16000, bot: new Bot(ATTRACT) })
      assert.equal(later.state.outcome, 'win')
      assert.equal(later.state.sleeper, win.state.sleeper)
      assert.equal(firstOf(win.events, 'roundEnd')?.sleeper, win.state.sleeper)
      if (win.state.sleeper) shown++
      const forced = simulate({ seed, stepMs: 16, endT: 12000, bot: new Bot(CLEAN_KO), forceSleeper: true })
      assert.equal(forced.state.sleeper, true)
    }
    // Binomial(120, 0.34): mean 40.8, sd 5.2.
    assert.ok(shown >= 20 && shown <= 62, `sleeper shown ${shown}/${N}`)
    for (let seed = 1; seed <= 10; seed++) {
      for (const plan of [LOSS, TIE, SPAM]) {
        const run = simulate({ seed, stepMs: 16, endT: 30000, bot: new Bot(plan), forceSleeper: true })
        assert.notEqual(run.state.outcome, 'win')
        assert.equal(run.state.sleeper, false)
      }
    }
  })
})
