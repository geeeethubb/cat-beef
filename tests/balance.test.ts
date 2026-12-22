// Balance guards (src/sim/tools/balance.ts prints the full table): the bap must reward a player who watches Cash and
// punish one who does not. The player models (src/sim/players.ts) are assumptions about people, not people: these
// bounds keep the rules from drifting, they are no substitute for playtests.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { round as tuning } from '../src/tuning.ts'
import { ALWAYS_BAP, Chaos, HONEST, Human, Masher, NEVER_ATTACK, SKILLED } from '../src/sim/players.ts'
import { auditEvents, simulate } from '../src/sim/simulate.ts'
import type { Player } from '../src/sim/simulate.ts'

const SEEDS = 200

interface Tally {
  win: number
  meanS: number
  maxS: number
}

function play(make: (seed: number) => Player): Tally {
  let win = 0
  let total = 0
  let max = 0
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { events } = simulate({ seed, stepMs: 1000 / 60, endT: 30000, bot: make(seed) })
    const bad = auditEvents(events)
    assert.deepEqual(bad, [], `seed ${seed}`)
    const start = events.find((e) => e.type === 'chewStart')
    const end = events.find((e) => e.type === 'roundEnd')
    assert.ok(start && end && end.type === 'roundEnd', `seed ${seed}: the round ends`)
    if (end.outcome === 'win') win++
    const ms = end.t - start.t
    total += ms
    max = Math.max(max, ms)
  }
  return { win: win / SEEDS, meanS: total / SEEDS / 1000, maxS: max / 1000 }
}

describe(`balance (${SEEDS} seeds per model)`, () => {
  const skilled = play((s) => new Human(SKILLED, s))
  const honest = play((s) => new Human(HONEST, s))
  const never = play((s) => new Human(NEVER_ATTACK, s))
  const always = play((s) => new Human(ALWAYS_BAP, s))

  test('a skilled player wins more than 85% of rounds', () => {
    assert.ok(skilled.win > 0.85, String(skilled.win))
  })

  test('baps into his raised paw lose: a player who always winds up wins under 30%, and less than the honest one', () => {
    assert.ok(always.win < 0.3, String(always.win))
    assert.ok(always.win < honest.win)
  })

  test('the bap pays: a player who never attacks wins less often or more slowly than the honest one', () => {
    assert.ok(never.win < honest.win || never.meanS > honest.meanS, JSON.stringify({ never, honest }))
  })

  test('blind mashing loses: flicks every 260, 600 and 1500 ms (with taps), and random chaos, win under 10%', () => {
    for (const [name, make] of [
      ['masher 260', (s: number) => new Masher(260, s)],
      ['masher 600 + taps', (s: number) => new Masher(600, s, [70, 230])],
      ['masher 1500 + taps', (s: number) => new Masher(1500, s, [70, 230])],
      ['chaos', (s: number) => new Chaos(s)],
    ] as const) {
      const r = play(make)
      assert.ok(r.win < 0.1, `${name}: ${r.win}`)
    }
  })

  test('every round fits the 20 s duel (a KO or the buzzer, plus at most one exchange past it)', () => {
    for (const r of [skilled, honest, never, always]) assert.ok(r.maxS <= tuning.durationMs / 1000 + 3, String(r.maxS))
  })
})
