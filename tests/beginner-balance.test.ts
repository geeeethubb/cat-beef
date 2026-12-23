// Beginner duel (V2) balance guards under the V3 tempo. The full table comes from
// `node src/sim/tools/balance-v2.ts --seeds 400 --rounds 0,1,2` (GAME.md "Beginner rules (V2 default)"); these bounds,
// on the same 400 seeds, keep the rules from drifting. The models (src/sim/players-v2.ts) are assumptions about people,
// not people: no substitute for playtests.
//
// V3, decided for Zuyu (today): "its fine for spamming to win cuz cats spam during a real fight anyways. U can make the
// other cat fight faster and more aggressively too". So these tests no longer require mashing, random taps or blind
// rhythms to lose (the assertions that did, "spam-duck / spam-both / random lose at least 90%", "slow random taps lose
// at least 92%", "the worst of 312 rhythms wins at most 2 of 20", "blind rhythms win at most 4% on average", "blind
// rhythms rarely tie unhit", encoded the anti-mash rules Zuyu rejected). They require instead: honest and imitating play
// wins at least 95%, the modelled beginner wins 60-90% in every round, doing nothing always loses, mashing DUCK alone
// never damages Cash, and intentional play beats spamming clearly (pinned margins below).
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { blindSummary, measure as run, measureBlind } from '../src/sim/tools/balance-v2.ts'
import { blindGrid } from '../src/sim/players-v2.ts'
import type { BlindRow, V2Row } from '../src/sim/tools/balance-v2.ts'

const SEEDS = 400
const cache = new Map<string, V2Row>()
const measure = (m: string, round: number, seeds = SEEDS): V2Row => {
  const k = `${m}/${round}/${seeds}`
  if (!cache.has(k)) cache.set(k, run(m, round, seeds))
  return cache.get(k)!
}

describe(`beginner balance under the V3 tempo (${SEEDS} seeds per model, rounds 1-3)`, () => {
  for (const round of [0, 1, 2]) {
    const row = (m: string) => measure(m, round)
    const r = `round ${round + 1}`
    test(`${r}: every log passes the audit`, () => {
      for (const m of ['honest', 'imitation', 'beginner', 'random', 'spam-both', 'spam-duck', 'sharp']) assert.equal(row(m).bad, 0, m)
    })
    test(`${r}: doing nothing always loses, and never ducking loses (no input, BAP only, one BAP per chew)`, () => {
      assert.equal(row('no-input').loss, 100)
      for (const m of ['spam-bap', 'bap-per-chew']) assert.ok(row(m).loss >= 99, `${m} loses ${row(m).loss}%`)
    })
    test(`${r}: honest and imitating play win at least 95% (measured 100% in every round)`, () => {
      for (const m of ['honest', 'imitation', 'sharp']) assert.ok(row(m).win >= 95, `${m} wins ${row(m).win}%`)
    })
    test(`${r}: the modelled beginner wins 60-90% (measured 86.3%, 73.3% and 65.8% in rounds 1-3)`, () => {
      const w = row('beginner').win
      assert.ok(w >= 60 && w <= 90, `${w}%`)
    })
    test(`${r}: mashing DUCK alone may evade every swat but never damages Cash: never a win, a 6-6 draw at the buzzer`, () => {
      const x = row('spam-duck')
      assert.equal(x.win, 0)
      assert.equal(x.quick + x.double + x.big, 0, 'no damage to Cash')
      assert.ok(x.tie >= 99, `ties ${x.tie}%`)
      assert.ok(row('honest').win - x.win >= 95, 'intentional play wins where mashing DUCK draws')
    })
    test(`${r}: intentional play beats mashing both pads clearly: the honest model's median KO is at least 1.5 s faster (measured 5.0 vs 7.5, 6.7 vs 9.7, 7.4 vs 9.3 s)`, () => {
      const h = row('honest')
      const s = row('spam-both')
      assert.ok(s.koWinS - h.koWinS >= 1.5, `honest ${h.koWinS} s, spam-both ${s.koWinS} s`)
      assert.ok(h.quick > 1.5 && s.quick === 0, 'the quick slap is the reader\'s: Cash covers up from a thumb that flails')
    })
    test(`${r}: random taps win far less often than intentional play (honest at least 40 points ahead; measured 54.0%, 37.0% and 36.3% for random, 12.3%, 6.8% and 6.3% for slow random)`, () => {
      assert.ok(row('honest').win - row('random').win >= 40, `random wins ${row('random').win}%`)
      assert.ok(row('random-slow').win <= 15, `slow random wins ${row('random-slow').win}%`)
    })
  }
  test('round 3 is harder for the beginner model than round 1', () => assert.ok(measure('beginner', 2).win < measure('beginner', 0).win))
  test('V3 tempo: Cash swipes more per round than the V2 tempo did (measured honest 3.10, 3.36, 4.21 swipes; 2.12, 3.15, 3.12 before)', () => {
    const want = [3.0, 3.3, 4.0]
    for (const round of [0, 1, 2]) assert.ok(measure('honest', round).swats >= want[round]!, `round ${round + 1}: ${measure('honest', round).swats}`)
  })
})

// Blind rhythms (R3-01, R3C2-01) under the V3 rules: a DUCK every 600-2400 ms from two offsets, a BAP 0, 300, 600 or
// 900 ms after each, jitter 0, 40 or 80 ms, on 20 seeds (312 rhythms). Before V3 these had to lose; now a thumb on a
// beat may win (it is spamming), but watching Cash stays the faster way to win: the honest model's median KO beats the
// fastest rhythm's, and the sharp model's beats it by more than a second. A rhythm that never BAPs never wins.
describe('blind rhythms (V3): watching Cash is faster than any blind rhythm', () => {
  const pers: number[] = []
  for (let p = 600; p <= 2400; p += 150) pers.push(p)
  for (const round of [0, 1, 2]) {
    const rows: BlindRow[] = blindGrid(pers).map((r) => measureBlind(r, round, 20))
    const s = blindSummary(rows)
    const f = s.fastest
    test(`round ${round + 1}: the honest model KOs faster than the fastest of ${s.configs} rhythms (measured ${f ? `duck/${f.rhythm.per} bap+${f.rhythm.q} ${f.koWinS} s` : 'none'}; honest 5.0, 6.7 and 7.4 s; sharp 3.9, 5.9 and 6.4 s)`, () => {
      assert.ok(f, 'some rhythm wins half its rounds')
      const h = measure('honest', round)
      const sh = measure('sharp', round)
      assert.ok(h.koWinS < f!.koWinS, `honest ${h.koWinS} s, the fastest rhythm ${f!.koWinS} s`)
      assert.ok(f!.koWinS - sh.koWinS >= 1, `sharp ${sh.koWinS} s, the fastest rhythm ${f!.koWinS} s`)
    })
    test(`round ${round + 1}: a rhythm that never BAPs never wins`, () => {
      for (const r of rows.filter((x) => x.rhythm.q === 0)) assert.equal(r.win, 0, `duck/${r.rhythm.per} from ${r.rhythm.off} sd${r.rhythm.sd}`)
    })
  }
})
