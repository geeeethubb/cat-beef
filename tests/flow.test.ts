// Game-flow rules (src/sim/flow.ts): the title reel's demos, where skipping demos start, the rematch
// gate after a round and when a title loop moves on.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { attract, flow, round as tuning } from '../src/tuning.ts'
import { Bot } from '../src/sim/bot.ts'
import { ATTRACT_REEL, attractOver, demoStartMs, reelDemo, rematchOpen } from '../src/sim/flow.ts'
import type { Demo, FlowView } from '../src/sim/flow.ts'
import { firstOf, simulate } from '../src/sim/simulate.ts'

const SEEDS = Array.from({ length: 40 }, (_, k) => k + 1)

const play = (demo: Demo, seed: number) =>
  simulate({ seed, stepMs: 1000 / 60, endT: 40000, forceSleeper: demo.forceSleeper, bot: new Bot(demo.plan) })

describe('title reel', () => {
  test('opens on the full win story, then rotates a flinch, a draw, the hood stolen and a loss', () => {
    assert.deepEqual(ATTRACT_REEL.map((d) => d.name), ['win', 'flinch', 'tie', 'sleeper', 'loss'])
    assert.equal(ATTRACT_REEL[0]?.skipMs, 0, 'the first loop a stranger sees plays whole')
    assert.deepEqual(new Set(ATTRACT_REEL.map((d) => d.outcome)), new Set(['win', 'tie', 'loss']))
  })

  test('the reel wraps both ways', () => {
    const n = ATTRACT_REEL.length
    for (let k = 0; k < n; k++) {
      assert.equal(reelDemo(k), ATTRACT_REEL[k])
      assert.equal(reelDemo(k + n), ATTRACT_REEL[k])
      assert.equal(reelDemo(k - n), ATTRACT_REEL[k])
    }
  })

  for (const demo of ATTRACT_REEL) {
    test(`${demo.name}: ${demo.outcome} on every seed${demo.forceSleeper ? ', hood stolen' : ''}`, () => {
      for (const seed of SEEDS) {
        const end = firstOf(play(demo, seed).events, 'roundEnd')
        assert.ok(end, `seed ${seed}: the round ends`)
        assert.equal(end.outcome, demo.outcome, `seed ${seed}`)
        if (demo.forceSleeper) assert.equal(end.sleeper, true, `seed ${seed}: the sleeper is planned`)
      }
    })
  }
})

describe('skipping demos', () => {
  test('demos that play whole start at the round start', () => {
    for (const demo of ATTRACT_REEL.filter((d) => d.skipMs === 0)) {
      for (const seed of SEEDS.slice(0, 5)) assert.equal(demoStartMs(demo, seed), 0)
    }
  })

  for (const demo of ATTRACT_REEL.filter((d) => d.skipMs > 0)) {
    test(`${demo.name} becomes visible just before a chew, with its last exchanges and payoff still ahead`, () => {
      for (const seed of SEEDS) {
        const start = demoStartMs(demo, seed)
        const run = play(demo, seed)
        const chew = run.events.find((e) => e.type === 'chewStart' && e.t >= demo.skipMs)
        assert.ok(chew, `seed ${seed}: a chew starts after the skip`)
        assert.equal(start, chew.t - attract.leadInMs, `seed ${seed}: in motion, ${attract.leadInMs} ms before the chew`)
        const end = firstOf(run.events, 'roundEnd')
        assert.ok(end && end.t > start + tuning.chewMinMs, `seed ${seed}: at least one full chew before the end`)
        assert.ok(end.t - start <= 9000, `seed ${seed}: visible part ${end.t - start} ms before the payoff`)
      }
    })
  }

  test('the start depends only on the demo and the seed', () => {
    const tie = ATTRACT_REEL.find((d) => d.name === 'tie')!
    assert.equal(demoStartMs(tie, 7), demoStartMs(tie, 7))
  })
})

const view = (o: Partial<FlowView>): FlowView => ({
  now: 10000,
  endT: 8000,
  showNow: 9500,
  outcome: 'win',
  resultShown: true,
  resultAt: 9000,
  sleeperPlanned: false,
  sleeperSeenAt: Number.NaN,
  ...o,
})

describe('rematch gate', () => {
  test('never before the result card, whatever the time', () => {
    assert.equal(rematchOpen(view({ resultShown: false, now: 60000 })), false)
    assert.equal(rematchOpen(view({ outcome: null })), false)
  })

  test('never inside the result lock, even with the card up', () => {
    assert.equal(rematchOpen(view({ now: 8000 + tuning.resultLockMs - 1 })), false)
    assert.equal(rematchOpen(view({ now: 8000 + tuning.resultLockMs })), true)
  })

  test('immediately once the card is up when there is no sleeper', () => {
    for (const outcome of ['win', 'loss', 'tie'] as const) {
      assert.equal(rematchOpen(view({ outcome, showNow: 9000, resultAt: 9000 })), true, outcome)
    }
  })

  test('with the sleeper planned: only once HOOD STOLEN has been seen briefly', () => {
    const s = { sleeperPlanned: true }
    assert.equal(rematchOpen(view({ ...s, showNow: 11000 })), false, 'card up, reveal still to come')
    assert.equal(rematchOpen(view({ ...s, sleeperSeenAt: 11000, showNow: 11000 + flow.sleeperSeenMs - 1 })), false)
    assert.equal(rematchOpen(view({ ...s, sleeperSeenAt: 11000, showNow: 11000 + flow.sleeperSeenMs })), true)
  })

  test('a planned reveal that never arrives still opens the rematch', () => {
    const s = { sleeperPlanned: true, resultAt: 9000 }
    assert.equal(rematchOpen(view({ ...s, showNow: 9000 + flow.sleeperGiveUpMs - 1 })), false)
    assert.equal(rematchOpen(view({ ...s, showNow: 9000 + flow.sleeperGiveUpMs })), true)
  })
})

describe('title loop end', () => {
  test('not before the round ends', () => {
    assert.equal(attractOver(view({ endT: Number.NaN, outcome: null, resultShown: false })), false)
  })

  test('holds each payoff for its own time after the result', () => {
    for (const outcome of ['win', 'loss', 'tie'] as const) {
      const hold = attract.holdMs[outcome]
      assert.equal(attractOver(view({ outcome, resultAt: 9000, showNow: 9000 + hold - 1 })), false, outcome)
      assert.equal(attractOver(view({ outcome, resultAt: 9000, showNow: 9000 + hold })), true, outcome)
    }
    assert.equal(attractOver(view({ resultShown: false, showNow: 60000 })), false, 'no result yet')
  })

  test('a sleeper loop waits for HOOD STOLEN, then holds it', () => {
    const s = { sleeperPlanned: true, resultAt: 9000 }
    assert.equal(attractOver(view({ ...s, showNow: 9000 + attract.holdMs.win })), false, 'the win hold is not enough')
    assert.equal(attractOver(view({ ...s, sleeperSeenAt: 11300, showNow: 11300 + attract.holdMs.sleeper - 1 })), false)
    assert.equal(attractOver(view({ ...s, sleeperSeenAt: 11300, showNow: 11300 + attract.holdMs.sleeper })), true)
  })

  test('a loop that never shows its payoff still moves on', () => {
    const v = { resultShown: false, sleeperPlanned: true, endT: 8000 }
    assert.equal(attractOver(view({ ...v, now: 8000 + attract.maxTailMs - 1 })), false)
    assert.equal(attractOver(view({ ...v, now: 8000 + attract.maxTailMs })), true)
  })
})
