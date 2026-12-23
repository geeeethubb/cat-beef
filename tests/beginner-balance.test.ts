// Beginner duel (V2) balance guards. The full table comes from `node src/sim/tools/balance-v2.ts` (400 seeds per model,
// GAME.md "Beginner rules (V2 default)"); these bounds, on 120 seeds, keep the rules from drifting. The models
// (src/sim/players-v2.ts) are assumptions about people, not people: no substitute for playtests.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { blindSummary, measure as run, measureBlind } from '../src/sim/tools/balance-v2.ts'
import { blindGrid } from '../src/sim/players-v2.ts'
import type { V2Row } from '../src/sim/tools/balance-v2.ts'

const SEEDS = 120
const cache = new Map<string, V2Row>()
const measure = (m: string, round: number, seeds: number): V2Row => {
  const k = `${m}/${round}/${seeds}`
  if (!cache.has(k)) cache.set(k, run(m, round, seeds))
  return cache.get(k)!
}

describe(`beginner balance (${SEEDS} seeds per model, rounds 1 and 3)`, () => {
  for (const round of [0, 2]) {
    const row = (m: string) => measure(m, round, SEEDS)
    test(`round ${round + 1}: every log passes the audit`, () => {
      for (const m of ['honest', 'beginner', 'random', 'spam-both']) assert.equal(row(m).bad, 0, m)
    })
    test(`round ${round + 1}: no input always loses`, () => assert.equal(row('no-input').loss, 100))
    for (const m of ['spam-bap', 'spam-duck', 'spam-both', 'random', 'bap-per-chew']) {
      test(`round ${round + 1}: ${m} loses at least 90% and wins at most 2%`, () => {
        const r = row(m)
        assert.ok(r.loss >= 90, `${m} loses ${r.loss}%`)
        assert.ok(r.win <= 2, `${m} wins ${r.win}%`)
      })
    }
    test(`round ${round + 1}: slow random taps lose at least 92% and win at most 5% (400 seeds: 98.5% and 98.8% lost)`, () => {
      const r = row('random-slow')
      assert.ok(r.loss >= 92, `loses ${r.loss}%`)
      assert.ok(r.win <= 5, `wins ${r.win}%`)
    })
  }
  test('round 1: the honest model wins at least 90%', () => assert.ok(measure('honest', 0, SEEDS).win >= 90))
  test('round 1: the beginner model wins 56-84% (measured 66.3% on 400 seeds; 73.5% before R3C2-01, 80.3% before R3-01; target 55-80%)', () => {
    const w = measure('beginner', 0, SEEDS).win
    assert.ok(w >= 56 && w <= 84, `${w}%`)
  })
  test('round 3 is harder for the beginner model than round 1 (400 seeds)', () => assert.ok(measure('beginner', 2, 400).win < measure('beginner', 0, 400).win))
})

// R3-01: rhythms that never look at Cash. Under the rules before it (early duck 600 ms, extend 1000 ms) this grid's
// mean win was 11.8% in round 1 (81 of 312 rhythms winning more than 10%, a duck every 1050 ms with a BAP 600 ms
// later 20 of 20) and Mango went unhit in a tie in 4.2%. The gate plays periods 600-2400 ms, two offsets, four BAP
// lags and two jitters (208 rhythms) on 12 seeds in rounds 1 and 3.
// R3C2-01: the worst rhythm, not only the mean. Before the pounce and the seeded recovery, a DUCK every 1650 ms with a
// BAP 300 ms later won 15 of 20 in round 1 (Cash's next chew was timed off Mango's own counter). The full grid of the
// balance tool (312 rhythms: periods 600-2400 ms, two offsets, four BAP lags, three jitters) on 20 seeds.
describe('blind rhythms (R3C2-01): no rhythm wins more than 10% of 20 seeds', () => {
  const pers: number[] = []
  for (let p = 600; p <= 2400; p += 150) pers.push(p)
  for (const round of [0, 1, 2]) {
    const s = blindSummary(blindGrid(pers).map((r) => measureBlind(r, round, 20)))
    const w = s.worst
    test(`round ${round + 1}: the worst of ${s.configs} rhythms wins at most 2 of 20 (measured ${w.win}: duck/${w.rhythm.per} from ${w.rhythm.off} bap+${w.rhythm.q} sd${w.rhythm.sd}) and none ties unhit more than 2`, () => {
      assert.ok(w.win <= 2, `duck/${w.rhythm.per} from ${w.rhythm.off} bap+${w.rhythm.q} won ${w.win} of 20`)
      assert.ok(s.over10Tie0 === 0, `${s.over10Tie0} rhythms tie unhit in more than 10%`)
    })
  }
})

describe('blind rhythms (R3-01): watching Cash is the way to win', () => {
  const pers: number[] = []
  for (let p = 600; p <= 2400; p += 150) pers.push(p)
  for (const round of [0, 2]) {
    const s = blindSummary(blindGrid(pers, [100, 700], [0, 300, 600, 900], [0, 40]).map((r) => measureBlind(r, round, 12)))
    test(`round ${round + 1}: blind rhythms win at most 4% on average and few beat 10% (measured ${s.meanWin.toFixed(1)}%, ${s.over10Win} of ${s.configs})`, () => {
      assert.ok(s.meanWin <= 4, `mean win ${s.meanWin.toFixed(1)}%`)
      assert.ok(s.over10Win <= s.configs * 0.08, `${s.over10Win} of ${s.configs} rhythms win more than 10%`)
    })
    test(`round ${round + 1}: blind rhythms rarely tie with Mango unhit (measured ${s.meanTie0.toFixed(1)}%)`, () => assert.ok(s.meanTie0 <= 2, `${s.meanTie0.toFixed(1)}%`))
  }
})
