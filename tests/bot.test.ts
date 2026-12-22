// Scripted player: each plan produces its intended outcome for any seed, with well-formed inputs.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { bap as bapTuning, rules, round as tuning } from '../src/tuning.ts'
import { ATTRACT, BAP_HOLD, Bot, CLEAN_KO, FLINCH, LOSS, SPAM, TIE } from '../src/sim/bot.ts'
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
  test('ATTRACT: a landed bap, a bap into the guard (blocked, cheap shot), then dodge, double counter and finisher: KO win', () => {
    for (const seed of SEEDS) {
      const { events, inputs } = run(ATTRACT, seed)
      assert.deepEqual(auditEvents(events), [])
      assertWellFormed(inputs)
      const chew = firstOf(events, 'chewStart')
      assert.ok(chew)
      const [hit, block, ...rest] = eventsOf(events, 'bap')
      assert.equal(rest.length, 0)
      assert.equal(hit?.t, chew.t + 40 + BAP_HOLD)
      assert.equal(hit?.outcome, 'hit')
      assert.deepEqual(hit?.nerve, { mango: 4, cash: 3 })
      const up = eventsOf(events, 'guardUp')
      assert.equal(up.length, 2)
      assert.equal(block?.t, (up[0]?.t ?? Number.NaN) + 60 + BAP_HOLD)
      assert.equal(block?.outcome, 'blocked')
      const shot = firstOf(events, 'cheapShot')
      assert.deepEqual(shot, { type: 'cheapShot', t: (block?.t ?? Number.NaN) + bapTuning.cheapShotMs, cause: 'blocked', nerve: { mango: 3, cash: 3 } })
      assert.equal(up[1]?.t, shot?.t)
      // both sides of the bap inside the first eight seconds of the demo (the round starts at 0)
      assert.ok((shot?.t ?? Infinity) < 8000)
      const tell = eventsOf(events, 'tellStart')
      assert.equal(tell.length, 1)
      const d = (tell[0]?.t ?? Number.NaN) + 180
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
      assert.equal(eventsOf(events, 'charged').length, 1)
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

  test('SPAM: every flick is a flinch and earns the cheap shot: no tell, no dodge, no charge, KO loss', () => {
    for (const seed of SEEDS) {
      const { events, inputs } = run(SPAM, seed)
      assert.deepEqual(auditEvents(events), [])
      assertWellFormed(inputs)
      assert.equal(eventsOf(events, 'dodge').length, 0)
      assert.equal(eventsOf(events, 'tellStart').length, 0)
      assert.equal(eventsOf(events, 'charged').length, 0)
      assert.ok(inputs.filter((i) => i.kind === 'press').length > 12)
      const chews = eventsOf(events, 'chewStart')
      const flinches = eventsOf(events, 'flinch')
      assert.equal(flinches.length, tuning.nerve)
      assert.deepEqual(
        flinches.map((f) => f.t),
        chews.map((c) => c.t + c.durationMs - 90),
      )
      assert.equal(eventsOf(events, 'cheapShot').length, tuning.nerve)
      const end = firstOf(events, 'roundEnd')
      assert.equal(end?.outcome, 'loss')
      assert.equal(end?.reason, 'ko')
      assert.deepEqual(end?.nerve, { mango: 0, cash: 4 })
    }
  })

  test('FLINCH: a growl, an early flinch and its cheap shot, then a dodge of the next tell, double counter and finisher: KO win', () => {
    const flinchAt = FLINCH[0]?.flinchAt ?? Number.NaN
    assert.ok(flinchAt > 0)
    for (const seed of SEEDS) {
      const { events, inputs } = run(FLINCH, seed)
      assert.deepEqual(auditEvents(events), [])
      assertWellFormed(inputs)
      const [chew0, chew1] = eventsOf(events, 'chewStart')
      assert.ok(chew0 && chew1)
      const flinch = chew0.t + flinchAt
      assert.ok(flinchAt < chew0.durationMs, 'the flinch lands inside the chew')
      assert.deepEqual(eventsOf(events, 'flinch'), [{ type: 'flinch', t: flinch, ex: 0 }])
      assert.deepEqual(firstOf(events, 'cheapShot'), { type: 'cheapShot', t: flinch + bapTuning.cheapShotMs, cause: 'flinch', nerve: { mango: 3, cash: 4 } })
      assert.equal(chew1.t, flinch + bapTuning.cheapShotMs + bapTuning.recoverCheapMs)
      const tell = chew1.t + chew1.durationMs
      assert.deepEqual(eventsOf(events, 'tellStart'), [{ type: 'tellStart', t: tell, ex: 1 }])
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
      assert.equal(eventsOf(events, 'bap').length, 0)
      assert.equal(firstOf(events, 'finisherRelease')?.success, true)
      const ends = eventsOf(events, 'exchangeEnd')
      assert.equal(ends.length, 1)
      assert.deepEqual(ends[0]?.result, { taken: 0, dealt: 4, charged: false })
      const end = firstOf(events, 'roundEnd')
      assert.equal(end?.outcome, 'win')
      assert.equal(end?.reason, 'ko')
      assert.deepEqual(end?.nerve, { mango: 3, cash: 0 })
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
    // the hold starts late enough that the tell (not the bar's end) stops its growl
    const plan: Plan = [{ growlAt: 900, growlMs: 5000, swipeAt: 100, taps: [50] }]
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

  test('a flinch drops the swipe and taps still pending for that tell; a tap already down keeps its release', () => {
    // Base = announced tell - 50: tap A goes down 20 ms before the flinch (held through it), tap B is
    // planned 50 ms after the announced tell and never happens.
    const plan: Plan = [{ swipeAt: -50, taps: [-20, 100] }]
    for (const seed of [1, 2, 3]) {
      const { events, inputs } = run(plan, seed)
      assertWellFormed(inputs)
      const chew = firstOf(events, 'chewStart')
      const flinch = firstOf(events, 'flinch')
      assert.ok(chew && flinch)
      const announced = chew.t + chew.durationMs
      assert.equal(flinch.t, announced - 50)
      const next = eventsOf(events, 'chewStart')[1]
      assert.ok(next)
      const early = (i: Input): boolean => i.t < next.t
      assert.deepEqual(inputs.filter((i) => i.kind === 'press' && early(i)).map((i) => i.t), [announced - 70])
      assert.deepEqual(inputs.filter((i) => i.kind === 'release' && early(i)).map((i) => i.t), [announced - 25])
      assert.equal(firstOf(events, 'tellStart'), undefined)
    }
  })

  test('an empty plan does nothing', () => {
    const { inputs } = run([], 3)
    assert.deepEqual(inputs, [])
  })
})
