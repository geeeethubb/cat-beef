// Scripted player: each plan produces its intended outcome for any seed, with well-formed inputs.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { rules, round as tuning } from '../src/tuning.ts'
import { ATTRACT, Bot, CLEAN_KO, FLINCH, LOSS, SPAM, TIE } from '../src/sim/bot.ts'
import type { Plan } from '../src/sim/bot.ts'
import { auditEvents, eventsOf, firstOf, simulate } from '../src/sim/simulate.ts'
import type { Input } from '../src/sim/types.ts'

const SEEDS = Array.from({ length: 25 }, (_, k) => k + 1)

const run = (plan: Plan, seed: number, stepMs: number | number[] = 1000 / 60) =>
  simulate({ seed, stepMs, endT: 40000, bot: new Bot(plan) })

/** One thumb: presses never overlap, every release and cancel matches the held press, ids are fresh. */
function assertWellFormed(inputs: readonly Input[]): void {
  let held: number | null = null
  const used = new Set<number>()
  let prevT = Number.NEGATIVE_INFINITY
  for (const i of inputs) {
    assert.ok(i.t >= prevT, 'inputs in time order')
    prevT = i.t
    if (i.kind === 'press') {
      assert.equal(held, null, `press g${i.g} while g${held} is held`)
      assert.ok(!used.has(i.g), `gesture id g${i.g} reused`)
      used.add(i.g)
      held = i.g
    } else if (i.kind === 'release' || i.kind === 'cancel') {
      assert.equal(i.g, held, `${i.kind} g${i.g} without its press`)
      held = null
    } else {
      assert.ok(i.left >= rules.swipe)
      if (i.g !== held) {
        assert.ok(!used.has(i.g), `swipe gesture g${i.g} reused`)
        used.add(i.g)
      }
    }
  }
}

describe('bot plans', () => {
  test('ATTRACT: growl, a late duck that eats the slap, then a dodge, double counter and finisher: KO win', () => {
    for (const seed of SEEDS) {
      const { events, inputs } = run(ATTRACT, seed)
      assert.deepEqual(auditEvents(events), [])
      assertWellFormed(inputs)
      const ends = eventsOf(events, 'exchangeEnd')
      assert.equal(ends.length, 2)
      const [first, second] = ends
      // Exchange 0: banked a charge, swiped 60 ms after the window: struck at the close, flinch after.
      const tell0 = eventsOf(events, 'tellStart')[0]?.t ?? Number.NaN
      assert.equal(eventsOf(events, 'charged').length, 1)
      assert.deepEqual(eventsOf(events, 'struck')[0], {
        type: 'struck',
        t: tell0 + rules.dodge + tuning.graceMs,
        late: false,
        nerve: { mango: 3, cash: 4 },
      })
      assert.deepEqual(eventsOf(events, 'preSwipe')[0], { type: 'preSwipe', t: tell0 + rules.dodge + 60 })
      assert.deepEqual(first?.result, { taken: 1, dealt: 0, charged: true })
      // Exchange 1: the plan's exact timings.
      const tell1 = eventsOf(events, 'tellStart')[1]?.t ?? Number.NaN
      const d = tell1 + 180
      assert.deepEqual(firstOf(events, 'dodge'), { type: 'dodge', t: d, dodgeMs: 180 })
      assert.deepEqual(
        eventsOf(events, 'counterTap').map((e) => [e.t - d, e.n]),
        [
          [70, 1],
          [230, 2],
        ],
      )
      const open = firstOf(events, 'finisherOpen')?.t ?? Number.NaN
      assert.equal(open, d + 230)
      assert.deepEqual(firstOf(events, 'finisherRelease'), { type: 'finisherRelease', t: open + 710, heldMs: 470, success: true })
      assert.deepEqual(second?.result, { taken: 0, dealt: 4, charged: false })
      const end = firstOf(events, 'roundEnd')
      assert.equal(end?.outcome, 'win')
      assert.equal(end?.reason, 'ko')
      assert.deepEqual(end?.nerve, { mango: 3, cash: 0 })
    }
  })

  test('CLEAN_KO: the first exchange wins by KO', () => {
    for (const seed of SEEDS) {
      const { events, inputs } = run(CLEAN_KO, seed)
      assert.deepEqual(auditEvents(events), [])
      assertWellFormed(inputs)
      const ends = eventsOf(events, 'exchangeEnd')
      assert.equal(ends.length, 1)
      assert.deepEqual(ends[0]?.result, { taken: 0, dealt: 4, charged: false })
      const end = firstOf(events, 'roundEnd')
      assert.equal(end?.outcome, 'win')
      assert.equal(end?.reason, 'ko')
      assert.deepEqual(end?.nerve, { mango: 4, cash: 0 })
    }
  })

  test('LOSS: never dodges, KO loss', () => {
    for (const seed of SEEDS) {
      const { events, inputs } = run(LOSS, seed)
      assert.deepEqual(inputs, [])
      assert.equal(eventsOf(events, 'struck').length, tuning.nerve)
      const end = firstOf(events, 'roundEnd')
      assert.equal(end?.outcome, 'loss')
      assert.equal(end?.reason, 'ko')
    }
  })

  test('TIE: reaches the timeout with equal nerve for any seed', () => {
    for (const seed of SEEDS) {
      const { events, inputs } = run(TIE, seed)
      assert.deepEqual(auditEvents(events), [])
      assertWellFormed(inputs)
      const end = firstOf(events, 'roundEnd')
      assert.equal(end?.outcome, 'tie')
      assert.equal(end?.reason, 'timeout')
      assert.deepEqual(end?.nerve, { mango: 3, cash: 3 })
      assert.equal(eventsOf(events, 'timeUp').length, 1)
    }
  })

  test('SPAM: pre-swipes and mashing never dodge and never charge, KO loss', () => {
    for (const seed of SEEDS) {
      const { events, inputs } = run(SPAM, seed)
      assert.deepEqual(auditEvents(events), [])
      assertWellFormed(inputs)
      assert.equal(eventsOf(events, 'dodge').length, 0)
      assert.equal(eventsOf(events, 'charged').length, 0)
      assert.ok(eventsOf(events, 'preSwipe').length >= tuning.nerve)
      assert.ok(inputs.filter((i) => i.kind === 'press').length > 20)
      // Cash reads every flinch: each chew is extended once and its tell comes one fresh loop later.
      const chews = eventsOf(events, 'chewStart')
      const exts = eventsOf(events, 'chewExtend')
      assert.equal(exts.length, chews.length)
      assert.deepEqual(
        eventsOf(events, 'tellStart').map((e) => e.t),
        exts.map((c) => c.t + c.loopMs),
      )
      const end = firstOf(events, 'roundEnd')
      assert.equal(end?.outcome, 'loss')
      assert.equal(end?.reason, 'ko')
    }
  })

  test('FLINCH: an early flinch, Cash keeps chewing, then a dodge of the real tell, double counter and finisher: KO win', () => {
    const flinchAt = FLINCH[0]?.flinchAt ?? Number.NaN
    assert.ok(flinchAt > 0)
    for (const seed of SEEDS) {
      const { events, inputs } = run(FLINCH, seed)
      assert.deepEqual(auditEvents(events), [])
      assertWellFormed(inputs)
      const chew = firstOf(events, 'chewStart')
      assert.ok(chew)
      const flinch = chew.t + flinchAt
      assert.ok(flinchAt < chew.durationMs, 'the flinch lands inside the chew')
      assert.deepEqual(eventsOf(events, 'preSwipe'), [{ type: 'preSwipe', t: flinch }])
      const ext = eventsOf(events, 'chewExtend')
      assert.equal(ext.length, 1)
      const tell = flinch + (ext[0]?.loopMs ?? Number.NaN)
      assert.ok(tell > chew.t + chew.durationMs, 'the tell came later than announced')
      assert.deepEqual(eventsOf(events, 'tellStart'), [{ type: 'tellStart', t: tell, ex: 0 }])
      const d = tell + 170
      assert.deepEqual(firstOf(events, 'dodge'), { type: 'dodge', t: d, dodgeMs: 170 })
      assert.deepEqual(
        eventsOf(events, 'counterTap').map((e) => [e.t - d, e.n]),
        [
          [80, 1],
          [240, 2],
        ],
      )
      assert.equal(eventsOf(events, 'charged').length, 1)
      assert.equal(firstOf(events, 'finisherRelease')?.success, true)
      const ends = eventsOf(events, 'exchangeEnd')
      assert.equal(ends.length, 1)
      assert.deepEqual(ends[0]?.result, { taken: 0, dealt: 4, charged: false })
      const end = firstOf(events, 'roundEnd')
      assert.equal(end?.outcome, 'win')
      assert.equal(end?.reason, 'ko')
      assert.deepEqual(end?.nerve, { mango: 4, cash: 0 })
    }
  })
})

describe('bot mechanics', () => {
  test('the bot never triggers a rematch and goes quiet after the round', () => {
    for (const plan of [ATTRACT, CLEAN_KO, SPAM, FLINCH]) {
      const { events, inputs } = run(plan, 4)
      const endT = firstOf(events, 'roundEnd')?.t ?? Number.NaN
      assert.equal(eventsOf(events, 'rematch').length, 0)
      assert.ok(inputs.filter((i) => i.t > endT).every((i) => i.kind === 'release'))
    }
  })

  test('a press while another is held lifts the held one first (one thumb)', () => {
    const plan: Plan = [{ growlMs: 5000, swipeAt: 100, taps: [50] }]
    const { inputs, events } = run(plan, 2)
    assertWellFormed(inputs)
    const tap = firstOf(events, 'counterTap')
    assert.ok(tap)
    const dodge = firstOf(events, 'dodge')
    assert.equal(tap.t, (dodge?.t ?? Number.NaN) + 50)
  })

  test('a fresh Bot per round, or one Bot reused after roundStart, plays the same', () => {
    const bot = new Bot(CLEAN_KO)
    const a = simulate({ seed: 8, stepMs: 16, endT: 10000, bot })
    const b = simulate({ seed: 8, stepMs: 16, endT: 10000, bot })
    assert.deepEqual(b.events, a.events)
  })

  test('a flinch re-aims the taps still pending at the moved tell; a tap already down keeps its release', () => {
    // Base = announced tell - 50: tap A goes down 20 ms before the flinch (held through it), tap B is
    // planned 50 ms after the announced tell.
    const plan: Plan = [{ swipeAt: -50, taps: [-20, 100] }]
    for (const seed of [1, 2, 3]) {
      const { events, inputs } = run(plan, seed)
      assertWellFormed(inputs)
      const chew = firstOf(events, 'chewStart')
      const ext = firstOf(events, 'chewExtend')
      assert.ok(chew && ext)
      const announced = chew.t + chew.durationMs
      const moved = ext.t + ext.loopMs
      assert.equal(ext.t, announced - 50)
      const presses = inputs.filter((i) => i.kind === 'press').map((i) => i.t)
      const releases = inputs.filter((i) => i.kind === 'release').map((i) => i.t)
      assert.deepEqual(presses.slice(0, 2), [announced - 70, moved + 50])
      assert.deepEqual(releases.slice(0, 2), [announced - 25, moved + 95])
      assert.equal(firstOf(events, 'tellStart')?.t, moved)
    }
  })

  test('an empty plan does nothing', () => {
    const { inputs } = run([], 3)
    assert.deepEqual(inputs, [])
  })
})
