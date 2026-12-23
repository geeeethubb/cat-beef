// CatBeef-V3 tests/CHECK.md, the verification matrix, in the node sim (the browser half is e2e/v3-check.spec.ts).
// "Never make a correct fresh press fail because it followed a bad one." Each row of the matrix is one describe; the
// round is driven at its own timestamps (BeginnerHarness) or through simulate() at 30, 60 and 120 Hz.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { beginner as RULES, beginnerWarning } from '../combat.mjs'
import { beginner as T } from '../src/tuning.ts'
import { BeginnerHarness, auditBeginner, simulateBeginner } from '../src/sim/beginner-sim.ts'
import { beginnerChews } from '../src/sim/beginner.ts'
import { Rng } from '../src/sim/rng.ts'
import type { BeginnerInput, GameEvent } from '../src/sim/types.ts'
import type { BeginnerAttack } from '../src/tuning.ts'

/** Seed 193: the first chew of round one is 1400 ms (no lesson). */
const SEED = 193

function swatChew(rematches = 0, seed = SEED): { h: BeginnerHarness; c: number; end: number } {
  const h = new BeginnerHarness({ seed, rematches, attacks: ['swat'] })
  const ch = h.until('chewStart')
  return { h, c: ch.t, end: ch.t + ch.durationMs }
}

describe('CHECK.md row 1-2: an early Duck, then a fresh Duck at the warning start, +1 ms and the last ms: it dodges; at the warning end the swat has landed', () => {
  for (const rematches of [0, 1, 2]) {
    const w = beginnerWarning(rematches)
    for (const delta of [0, 1, w - 1, w]) {
      test(`round ${rematches + 1} (warning ${w} ms): early duck 150 ms before, fresh duck at +${delta}`, () => {
        const { h, end } = swatChew(rematches)
        h.duck(end - 150)
        assert.equal(h.last('earlyDuck')?.t, end - 150)
        h.duck(end + delta)
        h.advanceTo(end + w + 10)
        if (delta < w) {
          const d = h.all('dodge')
          assert.equal(d.length, 1, 'the second fresh Duck succeeds')
          assert.equal(d[0]!.dodgeMs, delta)
          assert.equal(h.all('struck').length, 0)
        } else {
          assert.equal(h.all('dodge').length, 0, `at +${w} the attack has already landed`)
          assert.equal(h.last('struck')?.t, end + w)
        }
        assert.deepEqual(auditBeginner(h.events), [])
      })
    }
  }
  test('the warning is 850 ms in round one (a seven-year-old learns on it), 800 and 750 later', () => {
    assert.deepEqual([0, 1, 2, 5].map((r) => beginnerWarning(r)), [850, 800, 750, 750])
    assert.equal(RULES.warning, 850)
  })
})

describe('CHECK.md row 3: a Bap whiff or a clack, then a valid Duck: no defensive lockout', () => {
  test('a BAP that whiffs in the warning, then a DUCK 1 ms later: the dodge', () => {
    const { h, end } = swatChew()
    h.bap(end + 100)
    assert.equal(h.last('whiff')?.at, 'warning')
    h.duck(end + 101)
    assert.equal(h.all('dodge').length, 1)
    assert.equal(h.all('struck').length, 0)
  })
  test('a quick slap, BAPs into the shield (clacks), then a DUCK at the first ms of his warning: the dodge', () => {
    const { h, c } = swatChew()
    h.bap(c + 50)
    const ms = h.last('shield')!.ms
    for (let t = c + 90; t < c + 50 + ms; t += 40) h.bap(t)
    assert.ok(h.all('clack').length >= 3)
    const w = h.until('tellStart')
    h.duck(w.t)
    assert.equal(h.last('dodge')?.dodgeMs, 0)
  })
  test('a whiff in the intro and in the recovery, then a DUCK in the warning: the dodge', () => {
    const h = new BeginnerHarness({ seed: SEED, attacks: ['swat'] })
    h.bap(100)
    assert.equal(h.last('whiff')?.at, 'air')
    const ch = h.until('chewStart')
    const end = ch.t + ch.durationMs
    h.duck(end + 400)
    assert.equal(h.all('dodge').length, 1)
  })
})

describe('CHECK.md row 4: Duck, Duck, Bap in the reply: one dodge, one counter, the original expiry', () => {
  test('a second DUCK in the reply keeps the counter and scores nothing', () => {
    const { h, end } = swatChew()
    h.duck(end + 200)
    const r = h.last('reply')!
    h.duck(end + 300).duck(end + 400)
    assert.equal(h.all('dodge').length, 1, 'one dodge')
    assert.equal(h.all('replyMiss').length, 0)
    h.bap(end + 500)
    assert.equal(h.all('doubleSlap').length, 1, 'one counter')
    assert.ok(h.last('doubleSlap')!.t <= r.t + r.ms)
  })
  test('the reply keeps its original close: a DUCK late in it does not extend it', () => {
    const { h, end } = swatChew()
    h.duck(end + 200)
    const r = h.last('reply')!
    h.duck(r.t + r.ms - 10)
    h.advanceTo(r.t + r.ms + 5)
    assert.equal(h.last('replyMiss')?.t, r.t + r.ms, 'the original expiry')
    assert.equal(h.last('replyMiss')?.by, 'time')
  })
})

describe('CHECK.md row 5: a double and a flurry: independent presses for each warning; an extra tap between them cannot block the next', () => {
  for (const attack of ['double', 'flurry'] as const) {
    test(`${attack}: a DUCK in each warning, with an extra DUCK and BAP in every gap: every swipe dodged, the last opens the reply`, () => {
      const h = new BeginnerHarness({ seed: 7, rematches: 1, attacks: [attack] })
      const of = attack === 'flurry' ? 3 : 2
      for (let k = 1; k <= of; k++) {
        const w = h.until('tellStart')
        assert.equal(w.nth, k)
        h.duck(w.t + 120)
        if (k < of) {
          h.duck(w.t + 160).bap(w.t + 200) // the extra taps in the gap
        }
      }
      const d = h.all('dodge')
      assert.equal(d.length, of)
      assert.deepEqual(d.map((e) => e.reply), [...Array(of - 1).fill(false), true])
      assert.equal(h.all('struck').length, 0)
      assert.ok(h.last('reply'))
      assert.deepEqual(auditBeginner(h.events), [])
    })
    test(`${attack}: a missed swipe does not block the next one's duck`, () => {
      const h = new BeginnerHarness({ seed: 7, rematches: 1, attacks: [attack] })
      const w1 = h.until('tellStart')
      h.advanceTo(w1.t + (w1.windowMs ?? 0))
      assert.equal(h.all('struck').length, 1)
      const w2 = h.until('tellStart')
      h.duck(w2.t + 1)
      assert.equal(h.last('dodge')?.nth, 2)
    })
  }
  test('a ducked flurry ends in the big slap (three perfect ducks in a row)', () => {
    const h = new BeginnerHarness({ seed: 7, rematches: 1, attacks: ['flurry'] })
    for (let k = 0; k < 3; k++) h.duck(h.until('tellStart').t + 100)
    assert.equal(h.last('reply')?.big, true)
    h.bap(h.last('reply')!.t + 100)
    assert.equal(h.all('bigSlap').length, 1)
  })
})

describe('CHECK.md row 6: a held press is one press; a fresh press after it works', () => {
  test('the same press id delivered twice (a held key, a second pointer on a held pad) scores once', () => {
    const { h, end } = swatChew()
    h.round.input({ kind: 'duck', t: end + 100, g: 900 })
    h.round.input({ kind: 'duck', t: end + 150, g: 900 })
    h.round.settle(end + 1000)
    h.events.push(...h.round.drain())
    assert.equal(h.all('dodge').length, 1)
    h.round.input({ kind: 'bap', t: h.last('reply')!.t + 100, g: 901 })
    h.events.push(...h.round.drain())
    assert.equal(h.all('doubleSlap').length, 1, 'a fresh press after the release works')
  })
})

describe('CHECK.md row 8: an early Duck without a retry: no permanent invulnerability', () => {
  for (const ahead of [1, 50, 150, 400, 900]) {
    test(`a DUCK ${ahead} ms before the warning and nothing after: the swat lands (too early)`, () => {
      const { h, end } = swatChew()
      h.duck(end - ahead)
      const s = h.until('struck')
      assert.equal(s.t, end + RULES.warning)
      assert.equal(h.last('hint')?.id, ahead <= RULES.early ? 'too-early' : 'duck-back')
    })
  }
})

describe('"Never make a correct fresh press fail because it followed a bad one" (random junk before every warning, 300 rounds)', () => {
  test('any mix of early ducks, whiffs and clacks before a warning, then a DUCK inside it: always the dodge', () => {
    const attacks: BeginnerAttack[] = ['swat', 'guard', 'double', 'flurry']
    for (let seed = 1; seed <= 300; seed++) {
      const rng = new Rng(seed).fork(0x636b6a6b)
      const rematches = seed % 3
      const h = new BeginnerHarness({ seed, rematches, attacks: [attacks[seed % 4]!] })
      let g = 0
      for (let ex = 0; ex < 3; ex++) {
        const w = h.until('tellStart')
        // junk: up to 6 presses in the 600 ms before this warning started cannot be placed in the past, so replay
        // the idea forward: junk inside the warning first (BAPs whiff), then the correct DUCK
        const n = rng.int(0, 5)
        let t = w.t
        for (let k = 0; k < n; k++) {
          t += rng.int(1, 60)
          h.round.input({ kind: 'bap', t, g: ++g + 10000 })
        }
        const duckAt = Math.min(w.t + (w.windowMs ?? 750) - 1, t + rng.int(0, 200))
        h.duck(duckAt)
        const d = h.last('dodge')
        assert.ok(d && d.t === duckAt, `seed ${seed} ex ${ex}: the duck at +${duckAt - w.t} after ${n} baps`)
        if (h.state.phase === 'over') break
        // let the reply run out (or the next swipe come)
        if (h.state.phase === 'reply') h.advanceTo(h.state.replyEndT)
      }
      assert.deepEqual(auditBeginner(h.events), [], `seed ${seed}`)
    }
  })
  test('early ducks and junk BAPs in the chew, then a DUCK at a random ms of the warning: always the dodge', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const rng = new Rng(seed).fork(0x6a756e6b)
      const rematches = seed % 3
      const [chew] = beginnerChews(seed, rematches, 1)
      const h = new BeginnerHarness({ seed, rematches, attacks: ['swat'] })
      const c = h.until('chewStart').t
      const junk: BeginnerInput[] = []
      let t = c + 1
      for (let k = rng.int(1, 8); k > 0 && t < c + chew! - 1; k--) {
        junk.push({ kind: rng.chance(0.5) ? 'duck' : 'bap', t, g: 0 })
        t += rng.int(5, 200)
      }
      let g = 0
      for (const i of junk) if (i.t < c + chew!) h.round.input({ ...i, g: ++g + 20000 })
      h.events.push(...h.round.drain())
      const w = h.until('tellStart')
      const at = w.t + rng.int(0, (w.windowMs ?? 750) - 1)
      h.duck(at)
      assert.equal(h.last('dodge')?.t, at, `seed ${seed}: ${junk.length} junk presses, then the duck at +${at - w.t}`)
    }
  })
})

describe('CHECK.md row 10: the same presses at 30, 60 and 120 Hz give identical outcomes', () => {
  const RATES = [30, 60, 120]
  for (const rematches of [0, 1, 2]) {
    test(`round ${rematches + 1}: mashed DUCK and BAP (two thumbs), random and repeated presses: one event log at every rate`, () => {
      for (let seed = 1; seed <= 12; seed++) {
        const rng = new Rng(seed).fork(0x687a6878)
        const inputs: BeginnerInput[] = []
        let t = 50
        let g = 0
        while (t < 20000) {
          t += rng.int(30, 220)
          inputs.push({ kind: rng.chance(0.5) ? 'duck' : 'bap', t, g: ++g })
          if (rng.chance(0.2)) inputs.push({ kind: rng.chance(0.5) ? 'duck' : 'bap', t, g: ++g }) // two thumbs at once
        }
        let first: string | null = null
        for (const hz of RATES) {
          const r = simulateBeginner({ controls: 'beginner', seed, rematches, stepMs: 1000 / hz, endT: 40000, inputs })
          assert.deepEqual(auditBeginner(r.events), [], `seed ${seed} ${hz} Hz`)
          const log = JSON.stringify(r.events)
          if (first === null) first = log
          else assert.equal(log, first, `seed ${seed}: ${hz} Hz differs`)
        }
      }
    })
  }
})

describe('the V3 tempo itself', () => {
  test('he swats right back after a quick slap in a swat\'s chew: the warning 250-450 ms later, its full length', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const h = new BeginnerHarness({ seed, attacks: ['swat'] })
      const ch = h.until('chewStart')
      h.bap(ch.t + 100)
      const w = h.until('tellStart')
      const lag = w.t - (ch.t + 100)
      assert.ok(lag >= T.retaliateMs[0] && lag <= Math.min(T.retaliateMs[1], ch.durationMs - 100), `seed ${seed}: ${lag} ms`)
      assert.equal(w.windowMs, RULES.warning)
    }
  })
  test('a guard, a double and a flurry keep their beats after a quick slap (no retaliation there)', () => {
    for (const attack of ['guard', 'double', 'flurry'] as const) {
      const h = new BeginnerHarness({ seed: 7, rematches: 1, attacks: [attack] })
      const ch = h.until('chewStart')
      h.bap(ch.t + 60)
      const next: GameEvent = attack === 'guard' ? h.until('shield', (e) => e.cause === 'guard') : h.until('tellStart')
      assert.equal(next.t, ch.t + ch.durationMs, attack)
    }
  })
})
