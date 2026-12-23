// Beginner duel (V2) balance guards. The full table comes from `node src/sim/tools/balance-v2.ts` (400 seeds per model,
// GAME.md "Beginner rules (V2 default)"); these bounds, on 120 seeds, keep the rules from drifting. The models
// (src/sim/players-v2.ts) are assumptions about people, not people: no substitute for playtests.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { measure as run } from '../src/sim/tools/balance-v2.ts'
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
    test(`round ${round + 1}: slow random taps lose at least 88% and win at most 12% (400 seeds: 90.3% and 91.3% lost)`, () => {
      const r = row('random-slow')
      assert.ok(r.loss >= 88, `loses ${r.loss}%`)
      assert.ok(r.win <= 12, `wins ${r.win}%`)
    })
  }
  test('round 1: the honest model wins at least 90%', () => assert.ok(measure('honest', 0, SEEDS).win >= 90))
  test('round 1: the beginner model wins 70-88% (measured 80.3% on 400 seeds; target 55-80%)', () => {
    const w = measure('beginner', 0, SEEDS).win
    assert.ok(w >= 70 && w <= 88, `${w}%`)
  })
  test('round 3 is harder for the beginner model than round 1', () => assert.ok(measure('beginner', 2, SEEDS).win < measure('beginner', 0, SEEDS).win))
})
