// Hold to growl, release to bap (GAME.md rule 1, docs/DESIGN.md §3.1b): the bar, its gold zone at each edge and
// 1 ms beyond, Cash's guard, his cheap shot, and the bap's place in the exchange.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { bap, bapRules, exchange } from '../combat.mjs'
import { bap as bapTuning, rules, round as tuning } from '../src/tuning.ts'
import { chewDurations } from '../src/sim/round.ts'
import { Harness, auditEvents } from '../src/sim/simulate.ts'

const SEED = 7
const INTRO = 1000
const GRACE = tuning.graceMs
const TELL_CLOSE = rules.dodge + GRACE
/** Press this long after the chew starts; the bar then opens at + rules.charge. */
const PRESS = 50

const harness = (seed = SEED): Harness => new Harness({ seed, introMs: INTRO })
const clean = (h: Harness): void => assert.deepEqual(auditEvents(h.events), [])

/** Press PRESS ms into the first chew; returns the press gesture and the bar opening time. */
function windUp(h: Harness): { g: number; chew: number; bar: number } {
  const chew = h.until('chewStart').t
  const g = h.press(chew + PRESS)
  return { g, chew, bar: chew + PRESS + rules.charge }
}

/** A landed bap in the middle of the first chew's gold zone; returns its time and the guard. */
function landBap(h: Harness): { t: number; chew: number; guardMs: number } {
  const { g, chew, bar } = windUp(h)
  const t = bar + (bapTuning.zoneStartMs + bapTuning.zoneEndMs) / 2
  h.release(t, g)
  const up = h.last('guardUp')
  assert.ok(up && up.t === t)
  return { t, chew, guardMs: up.ms }
}

describe('bap resolver (combat.mjs)', () => {
  test('rules: a 700 ms bar, the gold zone 280-460 ms after it opens, a landed bap keeps the charge', () => {
    assert.deepEqual({ ...bapRules }, { bar: 700, zone: 280, end: 460, spend: false })
    assert.ok(Object.isFrozen(bapRules))
    assert.equal(bapTuning.zoneStartMs, bapRules.zone)
    assert.equal(bapTuning.zoneEndMs, bapRules.end)
    assert.equal(bapTuning.barMs, bapRules.bar)
  })

  test('zone edges and 1 ms beyond: 279 nothing, 280 and 460 land, 461 whiffs', () => {
    assert.deepEqual(bap({ release: 279 }), { taken: 0, dealt: 0, charged: true, landed: false })
    assert.deepEqual(bap({ release: 280 }), { taken: 0, dealt: 1, charged: true, landed: true })
    assert.deepEqual(bap({ release: 460 }), { taken: 0, dealt: 1, charged: true, landed: true })
    assert.deepEqual(bap({ release: 461 }), { taken: 1, dealt: 0, charged: true, landed: false })
  })

  test('held to the bar end (no release, NaN, 700 or later) whiffs; before the zone it is only a growl', () => {
    for (const release of [undefined, Number.NaN, Number.POSITIVE_INFINITY, 700, 701, 699]) {
      assert.deepEqual(bap(release === undefined ? {} : { release }), { taken: 1, dealt: 0, charged: true, landed: false }, String(release))
    }
    assert.deepEqual(bap({ release: 0 }), { taken: 0, dealt: 0, charged: true, landed: false })
    assert.deepEqual(bap({ release: -5 }), { taken: 0, dealt: 0, charged: true, landed: false })
  })

  test('the raised guard blocks any bap that goes (in the zone, late, held out); an early release stays harmless', () => {
    for (const release of [280, 370, 460, 461, undefined]) {
      const input = release === undefined ? { guard: true } : { guard: true, release }
      assert.deepEqual(bap(input), { taken: 1, dealt: 0, charged: true, landed: false }, String(release))
    }
    assert.deepEqual(bap({ guard: true, release: 279 }), { taken: 0, dealt: 0, charged: true, landed: false })
  })

  test('the charge: kept by default; spend: true spends it on a landed bap only', () => {
    assert.equal(bap({ release: 300, spend: true }).charged, false)
    assert.equal(bap({ release: 500, spend: true }).charged, true)
    assert.equal(bap({ release: 300, charged: false }).charged, false)
    // exchange() is untouched by the bap
    assert.deepEqual(exchange({ growl: 400, left: 32, dodge: 420, taps: [0, 600], press: 0, release: 300 }), { taken: 0, dealt: 4, charged: false })
  })
})

describe('the RELEASE TO BAP bar', () => {
  test('opens at the charge mark with the gold zone and the end as absolute times', () => {
    const h = harness()
    const { bar } = windUp(h)
    h.advanceTo(bar)
    assert.deepEqual(h.last('charged'), { type: 'charged', t: bar })
    assert.deepEqual(h.last('barOpen'), { type: 'barOpen', t: bar, zoneStartMs: 280, zoneEndMs: 460, barMs: 700 })
    assert.equal(h.state.barOpenT, bar)
    clean(h)
  })

  test('release at zone start - 1: only the growl; the charge stays and the chew goes on to its tell', () => {
    const h = harness()
    const { g, chew, bar } = windUp(h)
    h.release(bar + bapTuning.zoneStartMs - 1, g)
    assert.deepEqual(h.last('growlStop'), { type: 'growlStop', t: bar + 279, reason: 'release' })
    assert.equal(h.all('bap').length, 0)
    assert.equal(h.state.charged, true)
    assert.ok(Number.isNaN(h.state.barOpenT))
    assert.equal(h.until('tellStart').t, chew + chewDurations(SEED, 1)[0]!)
    clean(h)
  })

  for (const at of [bapTuning.zoneStartMs, bapTuning.zoneEndMs]) {
    test(`release at ${at} ms (a zone edge): the bap lands, Cash 3, his guard comes up`, () => {
      const h = harness()
      const { g, bar } = windUp(h)
      h.release(bar + at, g)
      const b = h.last('bap')
      assert.ok(b)
      assert.equal(b.t, bar + at)
      assert.equal(b.outcome, 'hit')
      assert.equal(b.release, at)
      assert.deepEqual(b.result, { taken: 0, dealt: 1, charged: true, landed: true })
      assert.deepEqual(b.nerve, { mango: 4, cash: 3 })
      assert.deepEqual(h.last('growlStop'), { type: 'growlStop', t: bar + at, reason: 'bap' })
      const up = h.last('guardUp')
      assert.ok(up && up.t === bar + at && up.ms >= bapTuning.guardMinMs && up.ms <= bapTuning.guardMaxMs)
      assert.equal(h.state.phase, 'guard')
      assert.equal(h.state.charged, true)
      clean(h)
    })
  }

  test('release at zone end + 1: a whiff, and the cheap shot 220 ms later (Mango 3); then a fresh chew', () => {
    const h = harness()
    const { g, bar } = windUp(h)
    const t = bar + bapTuning.zoneEndMs + 1
    h.release(t, g)
    const b = h.last('bap')
    assert.ok(b && b.outcome === 'whiff' && b.release === 461)
    assert.deepEqual(b.nerve, { mango: 4, cash: 4 })
    assert.equal(h.state.phase, 'punish')
    assert.deepEqual(h.until('cheapShot'), { type: 'cheapShot', t: t + bapTuning.cheapShotMs, cause: 'whiff', nerve: { mango: 3, cash: 4 } })
    const next = h.until('chewStart')
    assert.equal(next.t, t + bapTuning.cheapShotMs + bapTuning.recoverCheapMs)
    assert.equal(next.ex, 1)
    assert.equal(h.all('tellStart').length, 0)
    // the charge banked at the bar's opening stays
    assert.equal(h.state.charged, true)
    clean(h)
  })

  test('held until the bar runs out: the bap fires at its end and whiffs; the spent hold never growls again', () => {
    const h = harness()
    const { g, bar } = windUp(h)
    h.advanceTo(bar + bapTuning.barMs)
    const b = h.last('bap')
    assert.ok(b && b.t === bar + 700 && b.outcome === 'whiff' && Number.isNaN(b.release))
    h.until('cheapShot')
    h.until('chewStart')
    h.advanceTo(h.state.now + 600)
    assert.equal(h.all('growlStart').length, 1)
    assert.equal(h.state.holding, true)
    h.release(h.state.now, g)
    assert.equal(h.all('growlStop').length, 1)
    clean(h)
  })

  test('the tell closes an open bar without a bap; the held thumb still dodges', () => {
    const h = harness()
    const chew = h.until('chewStart').t
    const tell = chew + h.state.chewMs
    const g = h.press(tell - rules.charge - 100)
    h.advanceTo(tell)
    assert.deepEqual(h.last('growlStop'), { type: 'growlStop', t: tell, reason: 'tell' })
    assert.equal(h.all('barOpen').length, 1)
    assert.equal(h.all('bap').length, 0)
    h.swipe(tell + 150, 48, g)
    assert.deepEqual(h.last('dodge'), { type: 'dodge', t: tell + 150, dodgeMs: 150 })
    h.release(tell + 200, g)
    assert.equal(h.all('bap').length, 0)
    clean(h)
  })

  test('a cancel with the bar open: no bap, no cheap shot, the charge stays', () => {
    const h = harness()
    const { g, bar } = windUp(h)
    h.cancel(bar + 350, g)
    assert.deepEqual(h.last('growlStop'), { type: 'growlStop', t: bar + 350, reason: 'cancel' })
    assert.equal(h.all('bap').length, 0)
    assert.equal(h.state.charged, true)
    assert.equal(h.state.phase, 'chew')
    clean(h)
  })
})

describe("Cash's guard", () => {
  test('after a landed bap: guardMs with the paw up, then he chews on for the rest of the chew (never under resumeMinMs)', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const h = harness(seed)
      const { t, chew, guardMs } = landBap(h)
      const planned = chew + chewDurations(seed, 1)[0]!
      const down = h.until('guardDown')
      assert.equal(down.t, t + guardMs)
      const resume = h.last('chewResume')
      assert.ok(resume && resume.t === down.t && resume.ex === 0)
      assert.equal(resume.durationMs, Math.max(planned - t, bapTuning.resumeMinMs))
      assert.deepEqual(h.until('tellStart'), { type: 'tellStart', t: resume.t + resume.durationMs, ex: 0 })
      clean(h)
    }
  })

  test('the exchange after the guard: dodge, double counter and the kept charge finish it; Cash 3 - 2 - 2: KO', () => {
    const h = harness()
    landBap(h)
    const tell = h.until('tellStart').t
    h.swipe(tell + 120)
    h.tap(tell + 200)
    h.tap(tell + 330)
    assert.deepEqual(h.state.nerve, { mango: 4, cash: 1 })
    const open = h.last('finisherOpen')
    assert.ok(open)
    const p = h.press(open.t + 100)
    h.release(open.t + 550, p)
    const end = h.last('roundEnd')
    assert.ok(end && end.outcome === 'win' && end.reason === 'ko')
    assert.deepEqual(end.nerve, { mango: 4, cash: 0 })
    clean(h)
  })

  test('a bap into the raised paw is blocked: the cheap shot, and the paw comes up again', () => {
    const h = harness()
    const { t } = landBap(h)
    const g = h.press(t + 50)
    const bar = t + 50 + rules.charge
    h.release(bar + 370, g)
    const b = h.last('bap')
    assert.ok(b && b.outcome === 'blocked' && b.input.guard === true)
    assert.deepEqual(b.nerve, { mango: 4, cash: 3 })
    const shot = h.until('cheapShot')
    assert.deepEqual(shot, { type: 'cheapShot', t: bar + 370 + bapTuning.cheapShotMs, cause: 'blocked', nerve: { mango: 3, cash: 3 } })
    const again = h.last('guardUp')
    assert.ok(again && again.t === shot.t)
    assert.equal(h.until('guardDown').t, shot.t + again.ms)
    assert.ok(h.last('chewResume'))
    clean(h)
  })

  test('his paw stays up while Mango winds up; it drops at an early release, with no cheap shot', () => {
    const h = harness()
    const { t, guardMs } = landBap(h)
    const g = h.press(t + guardMs - 100)
    h.advanceTo(t + guardMs + 200)
    assert.equal(h.state.phase, 'guard')
    assert.equal(h.all('guardDown').length, 0)
    const bar = t + guardMs - 100 + rules.charge
    h.release(bar + bapTuning.zoneStartMs - 1, g)
    assert.equal(h.state.phase, 'guard')
    h.advanceTo(bar + bapTuning.zoneStartMs - 1)
    assert.deepEqual(h.last('guardDown'), { type: 'guardDown', t: bar + 279 })
    assert.equal(h.all('cheapShot').length, 0)
    assert.equal(h.state.phase, 'chew')
    clean(h)
  })

  test('held to the bar end under the guard: blocked', () => {
    const h = harness()
    const { t } = landBap(h)
    h.press(t + 10)
    h.advanceTo(t + 10 + rules.charge + bapTuning.barMs)
    const b = h.last('bap')
    assert.ok(b && b.outcome === 'blocked' && Number.isNaN(b.release))
    clean(h)
  })

  test('a swipe under the guard is no flinch', () => {
    const h = harness()
    const { t } = landBap(h)
    h.swipe(t + 400)
    assert.equal(h.all('preSwipe').length, 1)
    assert.equal(h.all('flinch').length, 0)
    assert.equal(h.state.phase, 'guard')
    clean(h)
  })

  test('the clock running out under the guard ends the round at once', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const h = harness(seed)
      let tOut = Number.NaN
      // neutral dodges until a bap's guard is sure to span the buzzer, then that bap
      while (h.state.phase !== 'over') {
        for (const e of h.step()) {
          if (e.type === 'chewStart') {
            if (e.ex === 0) tOut = e.t + tuning.durationMs
            const lands = e.t + PRESS + rules.charge + 370
            if (tOut - lands > 50 && tOut - lands < bapTuning.guardMinMs - 50) {
              const g = h.press(e.t + PRESS)
              h.release(lands, g)
            }
          }
          if (e.type === 'tellStart') h.swipe(e.t + 150)
        }
      }
      const up = h.all('timeUp')[0]
      const guard = h.all('guardUp')[0]
      if (!up || !guard || !(guard.t < up.t && guard.t + guard.ms > up.t)) continue
      const end = h.last('roundEnd')
      assert.ok(end && end.t === up.t && end.reason === 'timeout')
      assert.equal(h.all('guardDown').length, 0)
      clean(h)
      return
    }
    assert.fail('no seed ran out of time under a guard')
  })
})

describe('the flinch', () => {
  test('a swipe in the chew before flinchGraceMs is noise; at flinchGraceMs it is read', () => {
    const a = harness()
    const chew = a.until('chewStart').t
    a.swipe(chew + bapTuning.flinchGraceMs - 1)
    assert.equal(a.all('flinch').length, 0)
    assert.equal(a.state.phase, 'chew')
    const b = harness()
    b.until('chewStart')
    b.swipe(chew + bapTuning.flinchGraceMs)
    assert.deepEqual(b.last('flinch'), { type: 'flinch', t: chew + 120, ex: 0 })
    clean(a)
    clean(b)
  })

  test('a late swipe the grace absorbs is a late strike, not a flinch; one after the close is noise', () => {
    const h = harness()
    const tell = h.until('tellStart').t
    h.swipe(tell + TELL_CLOSE)
    assert.equal(h.all('flinch').length, 0)
    assert.equal(h.last('struck')?.late, true)
    clean(h)
  })

  test('a flinch while growling: the growl stops, the charge it banked stays', () => {
    const h = harness()
    const { g, bar } = windUp(h)
    h.swipe(bar + 100, 48, g)
    assert.deepEqual(h.last('growlStop'), { type: 'growlStop', t: bar + 100, reason: 'cancel' })
    assert.equal(h.state.charged, true)
    assert.equal(h.all('bap').length, 0)
    h.release(bar + 300, g)
    assert.equal(h.all('bap').length, 0)
    clean(h)
  })
})

describe('the bap in the round', () => {
  test('a bap can KO: Cash on 1 nerve goes to 0 at the bap, no guard', () => {
    const h = harness()
    // exchange 0: growl, dodge, two counters, no finisher press: Cash 2
    const chew = h.until('chewStart').t
    const g0 = h.press(chew + PRESS)
    h.release(chew + PRESS + rules.charge + 100, g0)
    const tell = h.until('tellStart').t
    h.swipe(tell + 100)
    h.tap(tell + 150)
    h.tap(tell + 300)
    h.until('exchangeEnd')
    assert.deepEqual(h.state.nerve, { mango: 4, cash: 2 })
    // exchange 1: a landed bap (Cash 1), the guard, then the resumed chew: another bap
    for (let n = 0; n < 2; n++) {
      const start = n === 0 ? h.until('chewStart').t : h.until('chewResume').t
      const g = h.press(start + PRESS)
      h.release(start + PRESS + rules.charge + 370, g)
    }
    const end = h.last('roundEnd')
    assert.ok(end && end.outcome === 'win' && end.reason === 'ko')
    assert.deepEqual(end.nerve, { mango: 4, cash: 0 })
    assert.equal(h.all('guardUp').length, 1)
    clean(h)
  })

  test('cheap shots can KO Mango', () => {
    const h = harness()
    for (let n = 0; n < 4; n++) {
      const chew = h.until('chewStart').t
      h.swipe(chew + 500)
    }
    const end = h.until('roundEnd')
    assert.ok(end && end.outcome === 'loss' && end.reason === 'ko')
    assert.equal(h.all('cheapShot').length, 4)
    clean(h)
  })
})
