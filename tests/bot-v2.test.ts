// V2 capture plans (src/sim/bot-v2.ts): each plan shows what its name promises, the same way on every seed and frame
// rate (capture plans, the V2 title reel and the e2e drive the game through them).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { auditBeginner, simulateBeginner } from '../src/sim/beginner-sim.ts'
import { V2_PLANS, V2_SPAM, isV2Plan, v2PlanOptions, v2Player } from '../src/sim/bot-v2.ts'
import type { GameEvent } from '../src/sim/types.ts'

const SEEDS = Array.from({ length: 20 }, (_, i) => 1 + i * 37)
const RATES = [30, 60, 120]

function play(name: string, seed: number, hz: number): GameEvent[] {
  const o = v2PlanOptions(name)
  const r = simulateBeginner({
    controls: 'beginner',
    seed,
    stepMs: 1000 / hz,
    endT: 60000,
    bot: v2Player(name, seed),
    lesson: o.lesson,
    rematches: o.rematches,
    attacks: o.attacks,
    forceSleeper: o.sleeper,
  })
  return r.events
}
const end = (ev: readonly GameEvent[]) => ev.find((e) => e.type === 'roundEnd') as Extract<GameEvent, { type: 'roundEnd' }>
const count = (ev: readonly GameEvent[], type: GameEvent['type']) => ev.filter((e) => e.type === type).length
const hints = (ev: readonly GameEvent[]) => ev.flatMap((e) => (e.type === 'hint' ? [e.id] : []))

const EXPECT: Record<string, { outcome: 'win' | 'loss' | 'tie'; reason: 'ko' | 'timeout'; check?: (ev: GameEvent[]) => void }> = {
  lesson: {
    outcome: 'win',
    reason: 'ko',
    check: (ev) => {
      const steps = ev.flatMap((e) => (e.type === 'lessonStep' ? [e.step] : []))
      assert.deepEqual(steps, ['bap', 'duck', 'reply', 'done'])
      assert.ok(count(ev, 'bigSlap') >= 1)
    },
  },
  v2win: {
    outcome: 'win',
    reason: 'ko',
    check: (ev) => {
      assert.ok(count(ev, 'earlyDuck') >= 1)
      assert.ok(hints(ev).includes('too-early'))
      assert.ok(count(ev, 'clack') >= 1)
      // the swat that landed broke the run of perfect ducks: both counters are double slaps
      assert.equal(count(ev, 'doubleSlap'), 2)
      assert.equal(count(ev, 'bigSlap'), 0)
    },
  },
  v2loss: { outcome: 'loss', reason: 'ko', check: (ev) => assert.equal(count(ev, 'dodge'), 0) },
  v2tie: {
    outcome: 'tie',
    reason: 'timeout',
    check: (ev) => assert.deepEqual(end(ev).nerve, { mango: 6, cash: 6 }),
  },
  v2guard: {
    outcome: 'win',
    reason: 'ko',
    check: (ev) => {
      assert.ok(ev.some((e) => e.type === 'shield' && e.cause === 'guard'))
      assert.ok(count(ev, 'clack') >= 1)
      assert.ok(hints(ev).includes('shield'))
    },
  },
  v2double: {
    outcome: 'win',
    reason: 'ko',
    check: (ev) => {
      assert.ok(count(ev, 'pulse') >= 2)
      assert.ok(ev.some((e) => e.type === 'whiff' && e.at === 'gap'))
      assert.ok(ev.some((e) => e.type === 'reply' && e.ms === 1250))
    },
  },
  v2big: { outcome: 'win', reason: 'ko', check: (ev) => assert.ok(count(ev, 'bigSlap') >= 1) },
  v2early: {
    outcome: 'win',
    reason: 'ko',
    check: (ev) => {
      assert.ok(count(ev, 'wobble') >= 1)
      assert.ok(hints(ev).includes('too-early'))
    },
  },
  v2pulse: {
    outcome: 'win',
    reason: 'ko',
    check: (ev) => {
      // the duck on the shoulder pump is forgiven: no struck, the 'wait' hint once, both swipes ducked
      assert.ok(ev.some((e) => e.type === 'earlyDuck' && e.pulse === true), 'a forgiven pulse duck')
      assert.ok(hints(ev).includes('wait'))
      assert.equal(count(ev, 'struck'), 0)
      assert.ok(count(ev, 'bigSlap') >= 1)
    },
  },
  [V2_SPAM]: { outcome: 'loss', reason: 'ko', check: (ev) => assert.equal(count(ev, 'dodge'), 0) },
}

test('every V2 plan is known by name and has an expectation here', () => {
  for (const name of [...Object.keys(V2_PLANS), V2_SPAM]) {
    assert.ok(isV2Plan(name), name)
    assert.ok(EXPECT[name], `no expectation for ${name}`)
  }
  assert.equal(isV2Plan('clean'), false) // classic plan names keep the classic rules
  assert.equal(isV2Plan(null), false)
})

for (const [name, want] of Object.entries(EXPECT)) {
  test(`plan ${name}: ${want.outcome} by ${want.reason} on every seed at 30/60/120 Hz, audit clean`, () => {
    for (const seed of SEEDS) {
      let first: string | null = null
      for (const hz of RATES) {
        const ev = play(name, seed, hz)
        const e = end(ev)
        assert.ok(e, `${name} seed ${seed} ${hz} Hz: no roundEnd`)
        assert.equal(e.outcome, want.outcome, `${name} seed ${seed} ${hz} Hz`)
        assert.equal(e.reason, want.reason, `${name} seed ${seed} ${hz} Hz`)
        assert.deepEqual(auditBeginner(ev), [], `${name} seed ${seed} ${hz} Hz`)
        want.check?.(ev)
        // the same round at every frame rate (plans aim at event times, not frames)
        const log = JSON.stringify(ev)
        if (first === null) first = log
        else assert.equal(log, first, `${name} seed ${seed}: ${hz} Hz differs from 30 Hz`)
      }
    }
  })
}
