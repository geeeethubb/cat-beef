// Beginner duel (V2): the resolver against the control lab, the round's rules at their boundaries, the lesson, Cash's
// choices, and determinism across frame rates and replays (GAME.md "Beginner rules (V2 default)").
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { beginner as RULES, beginnerMove } from '../combat.mjs'
import { beginner as T } from '../src/tuning.ts'
import { BeginnerRound, beginnerAttacks, beginnerChews } from '../src/sim/beginner.ts'
import { BeginnerHarness, auditBeginner } from '../src/sim/beginner-sim.ts'
import { replay, simulate } from '../src/sim/simulate.ts'
import { HONEST_V2, SharpV2, V2Human, randomTaps } from '../src/sim/players-v2.ts'
import type { GameEvent } from '../src/sim/types.ts'

type LabMove = (t: number, action: string, jabbed?: boolean, dodged?: boolean, open?: number) => string
const labMove = createRequire(import.meta.url)('../CatBeef-V2/lab/rules.js') as LabMove
/** The lab's names for the outcomes the game renames: a bap in the warning is a whiff, a duck in the reply keeps Mango down. */
const fromLab = (s: string): string => (s === 'duck now' ? 'whiff' : s === 'bap now' ? 'down' : s)

/** Seed 193's first chew is planned at exactly the lab's 1400 ms (round index 0, V3 chews 1000-1600 ms; seed 91 before). */
const LAB_SEED = 193

describe('beginnerMove (combat.mjs) reproduces the control lab', () => {
  // CatBeef-V2/lab/rules.test.mjs, case for case
  const table: [Parameters<LabMove>, string][] = [
    [[0, 'bap'], 'quick slap'],
    [[200, 'bap', true], 'blocked'],
    [[1399, 'duck'], 'early'],
    [[1400, 'duck'], 'perfect duck'],
    [[2249, 'duck'], 'perfect duck'],
    [[2250, 'duck'], 'hit'],
    [[1500, 'bap'], 'duck now'],
    [[2450, 'bap', false, true, 1500], 'double slap'],
    [[2451, 'bap', false, true, 1500], 'reset'],
  ]
  for (const [[t, action, jabbed = false, dodged = false, open = 0], lab] of table) {
    test(`${t} ${action}${jabbed ? ' jabbed' : ''}${dodged ? ` dodged@${open}` : ''} = ${lab}`, () => {
      assert.equal(labMove(t, action, jabbed, dodged, open), lab, 'the lab itself')
      assert.equal(beginnerMove(t, action as 'bap' | 'duck', { chew: 1400, jabbed, dodged, open }), fromLab(lab))
    })
  }
  test('every millisecond of one exchange matches the lab (chew 1400, both verbs, jabbed or not, before and after a duck)', () => {
    for (let t = 0; t <= 3200; t++)
      for (const action of ['bap', 'duck'] as const)
        for (const jabbed of [false, true])
          for (const dodged of [false, true]) {
            const lab = fromLab(labMove(t, action, jabbed, dodged, 1500))
            assert.equal(beginnerMove(t, action, { chew: 1400, jabbed, dodged, open: 1500 }), lab, `${t} ${action} ${jabbed} ${dodged}`)
          }
  })
  test('off balance: duck remains available, a bap falls short; the shield blocks; the big slap replaces the double', () => {
    assert.equal(beginnerMove(1500, 'duck', { chew: 1400, off: true }), 'perfect duck')
    assert.equal(beginnerMove(300, 'bap', { chew: 1400, off: true }), 'whiff')
    assert.equal(beginnerMove(300, 'bap', { chew: 1400, guard: true }), 'blocked')
    assert.equal(beginnerMove(300, 'bap', { chew: 1400, exposed: false }), 'whiff')
    assert.equal(beginnerMove(1800, 'bap', { dodged: true, open: 1500, big: true }), 'big slap')
  })
})

/** The first real chew of a harness (round index 0, no lesson). */
function firstChew(seed = LAB_SEED): { h: BeginnerHarness; c: number } {
  const h = new BeginnerHarness({ seed })
  const c = h.until('chewStart').t
  return { h, c }
}

describe('the beginner round at the lab boundaries (seed 193: first chew 1400 ms)', () => {
  test('the seed plans 1400 ms', () => assert.equal(beginnerChews(LAB_SEED, 0, 1)[0], 1400))
  test('BAP at 0: quick slap, Cash -1, his shield up until he swats right back (V3: retaliateMs after the slap, the full warning)', () => {
    const { h, c } = firstChew()
    h.bap(c)
    assert.equal(h.last('quickSlap')?.nerve.cash, RULES.nerve - RULES.quick)
    const s = h.last('shield')!
    assert.equal(s.cause, 'slap')
    assert.ok(s.ms >= T.retaliateMs[0] && s.ms <= T.retaliateMs[1], `the shield for ${s.ms} ms`)
    const w = h.until('tellStart')
    assert.deepEqual([w.t, w.windowMs], [c + s.ms, RULES.warning], 'the paw goes back as the shield drops, for the whole warning')
  })
  test('BAP at 200 after it: clack, no damage, attack stagger for 350 ms, one shield hint', () => {
    const { h, c } = firstChew()
    h.bap(c).bap(c + 200)
    const k = h.last('clack')!
    assert.equal(k.t, c + 200)
    assert.equal(k.untilT, c + 200 + RULES.stagger)
    assert.equal(h.last('quickSlap')?.nerve.cash, 5)
    assert.equal(h.all('hint').filter((e) => e.id === 'shield').length, 1)
    h.bap(c + 700)
    assert.equal(h.all('hint').filter((e) => e.id === 'shield').length, 1, 'once per exchange')
  })
  test('DUCK at 1399: early (pancake), a bap falls short for beginner.early (600 ms); at 1400 and 2249: perfect; at 2250: the swat landed', () => {
    {
      const { h, c } = firstChew()
      h.duck(c + 1399)
      assert.equal(h.last('earlyDuck')?.untilT, c + 1399 + RULES.early)
      assert.equal(h.all('dodge').length, 0)
      // he saw the flinch: his shield for the last 1 ms of the chew
      const s = h.last('shield')!
      assert.deepEqual([s.t, s.cause, s.ms], [c + 1399, 'flinch', 1])
    }
    for (const at of [1400, 2249]) {
      const { h, c } = firstChew()
      h.duck(c + at)
      const d = h.last('dodge')!
      assert.deepEqual([d.t, d.dodgeMs, d.swipe, d.reply], [c + at, at - 1400, 1, true])
      assert.equal(h.last('reply')?.ms, RULES.reply)
    }
    {
      const { h, c } = firstChew()
      h.duck(c + 2250)
      assert.equal(h.last('struck')?.t, c + 2250)
      assert.equal(h.last('struck')?.nerve.mango, RULES.nerve - RULES.swat)
      assert.equal(h.last('hint')?.id, 'duck-back')
      assert.equal(h.all('dodge').length, 0)
    }
  })
  test('BAP at 1500 (the lab\'s "duck now"): whiff, the paw holds 130 ms, DUCK can interrupt attack recovery', () => {
    const { h, c } = firstChew()
    h.bap(c + 1500)
    const w = h.last('whiff')!
    assert.deepEqual([w.at, w.holdMs, w.untilT], ['warning', T.whiffHoldMs, c + 1500 + RULES.whiffLock])
    h.duck(c + 1700)
    assert.equal(h.last('dodge')?.t, c + 1700)
    assert.equal(h.all('struck').length, 0)
  })
  test('a duck at 1500 then BAP at 2450: double slap (Cash -2); at 2451 the reply had run out', () => {
    {
      const { h, c } = firstChew()
      h.duck(c + 1500).bap(c + 2450)
      const s = h.last('doubleSlap')!
      assert.deepEqual([s.t, s.nerve.cash, s.hitGapMs], [c + 2450, RULES.nerve - RULES.double, T.doubleHitGapMs])
    }
    {
      const { h, c } = firstChew()
      h.duck(c + 1500).bap(c + 2451)
      assert.equal(h.last('replyMiss')?.t, c + 2450)
      assert.equal(h.all('doubleSlap').length, 0)
      assert.equal(h.last('whiff')?.at, 'air')
    }
  })
  test('R3-02: a frame landing on the reply close leaves it open for a BAP stamped at that ms (browser order)', () => {
    {
      const { h, c } = firstChew()
      // the browser: a frame advances to exactly the close, then the press stamped at that ms is delivered
      h.duck(c + 1500).frame(c + 2450)
      assert.equal(h.all('replyMiss').length, 0, 'the frame at the close does not close the reply')
      h.bap(c + 2450)
      assert.equal(h.last('doubleSlap')?.t, c + 2450, 'judged inside the reply, as in the lab')
    }
    {
      // no press: the next frame after the close closes it at the close's own time
      const { h, c } = firstChew()
      h.duck(c + 1500).frame(c + 2450).frame(c + 2450 + 1000 / 60)
      assert.equal(h.last('replyMiss')?.t, c + 2450)
    }
    {
      // the same presses at 30, 60 and 120 Hz and on integer steps that put a frame exactly on the close: one outcome
      const { c } = firstChew()
      const close = c + 1500 + RULES.reply
      assert.equal(close % 10, 0, 'the 10 and 25 ms steps land a frame on the close')
      for (const stepMs of [1000 / 30, 1000 / 60, 1000 / 120, 10, 25]) {
        const r = simulate({ controls: 'beginner', seed: LAB_SEED, stepMs, endT: c + 4000, inputs: [{ kind: 'duck', t: c + 1500, g: 1 }, { kind: 'bap', t: close, g: 2 }] } as never) as { events: GameEvent[] }
        assert.equal(r.events.filter((e) => e.type === 'doubleSlap').length, 1, `step ${stepMs}`)
      }
    }
  })
  test('repeat DUCK preserves the counter without a free second dodge', () => {
    const { h, c } = firstChew()
    h.duck(c + 1500).duck(c + 1900).bap(c + 2000)
    assert.equal(h.all('dodge').length, 1)
    assert.equal(h.all('replyMiss').length, 0)
    assert.equal(h.all('doubleSlap').length, 1)
  })
  test('the audit passes on every scripted case', () => {
    const { h, c } = firstChew()
    h.bap(c).bap(c + 200).duck(c + 1500).bap(c + 1800)
    h.advanceTo(c + 6000)
    assert.deepEqual(auditBeginner(h.events), [])
  })
})

describe('early duck and mashing', () => {
  // V3 (decided for Zuyu: spamming may win): the pounce on a flinch (R3C2-01) made a jumpy thumb's next swipe come
  // sooner, which sped up mashing; it is off (beginner.pounce false). These two tests replace the pounce's: an early
  // duck never moves his attack, and without a fresh duck the swat still lands with the too-early hint.
  test('V3: an early duck in a swat\'s chew never moves his warning; without a fresh duck the swat lands (too early), with one it is a dodge', () => {
    {
      const { h, c } = firstChew()
      h.duck(c + 1250) // 150 ms before the planned warning: a bap would fall short until c + 1850
      const w = h.until('tellStart')
      assert.deepEqual([w.t, w.windowMs], [c + 1400, RULES.warning], 'the planned warning, its full length')
      assert.equal(h.until('struck').t, w.t + RULES.warning, 'an early duck alone is no shield')
      assert.equal(h.last('hint')?.id, 'too-early')
      assert.deepEqual(auditBeginner(h.events), [])
    }
    {
      const { h, c } = firstChew()
      h.duck(c + 1250).duck(c + 1401)
      assert.equal(h.last('dodge')?.dodgeMs, 1, 'the fresh duck right after is perfect')
      assert.equal(h.all('struck').length, 0)
    }
  })
  test('V3: a flinch in a guard\'s first chew or behind its shield keeps the shield and the re-chew (no pounce)', () => {
    {
      const h = new BeginnerHarness({ seed: 7, attacks: ['guard'] })
      const c = h.until('chewStart')
      h.duck(c.t + 500)
      const g = h.until('shield', (e) => e.cause === 'guard')
      assert.equal(g.t, c.t + c.durationMs, 'the guard comes at the planned chew end')
      assert.ok(h.until('chewResume'))
      const w = h.until('tellStart')
      assert.equal(h.until('struck').t, w.t + RULES.warning)
    }
    {
      const h = new BeginnerHarness({ seed: 7, attacks: ['guard'] })
      const s = h.until('shield', (e) => e.cause === 'guard')
      h.duck(s.t + 200)
      const r = h.until('chewResume')
      assert.equal(r.t, s.t + RULES.shield, 'the shield runs its length')
      assert.deepEqual(auditBeginner(h.events), [])
    }
  })
  test('a double\'s chew is never cut: an early duck before its pulses keeps the warning\'s tail for a proper duck', () => {
    const h = new BeginnerHarness({ seed: 7, attacks: ['double'] })
    const c = h.until('chewStart')
    const end = c.t + c.durationMs
    h.duck(end - T.pulseLeadMs[0] - 300) // before the first pulse
    const w = h.until('tellStart')
    assert.equal(w.t, end)
    assert.equal(h.all('pulse').length, 2)
    h.duck(Math.max(w.t, end - T.pulseLeadMs[0] - 300 + RULES.early) + 10)
    assert.equal(h.last('dodge')?.swipe, 1)
  })
  test('a fresh duck after a flinch works throughout the warning, with a hard close', () => {
    for (const delta of [0, 1, 550, RULES.warning - 1, RULES.warning]) {
      const { h, c } = firstChew()
      h.duck(c + 1300).duck(c + 1400 + delta)
      assert.equal(h.all('dodge').length, Number(delta < RULES.warning))
      assert.equal(h.all('wobble').length, 0)
      assert.equal(h.all('struck').length, Number(delta === RULES.warning))
    }
  })
  test('an early duck in the chew raises his shield: no quick slap after it', () => {
    const { h, c } = firstChew()
    h.duck(c + 100).bap(c + 100 + T.pounceMs[0] - 10)
    assert.equal(h.all('quickSlap').length, 0)
    assert.equal(h.all('clack').length, 1)
  })
  test('many ducks cannot award more than one dodge per swipe or deal damage (mashed through the chew, the warning and the reply)', () => {
    const { h, c } = firstChew()
    for (let t = c + 200; t < c + 2400; t += 150) h.duck(t)
    assert.equal(h.all('dodge').length, 1)
    assert.equal(h.all('doubleSlap').length, 0)
    assert.equal(h.all('bigSlap').length, 0)
  })
  test('a fresh dodge works after repeated baps (V3: he swats right back after the quick slap; the mashed baps clack, then whiff in his warning)', () => {
    const { h, c } = firstChew()
    // the quick slap at c brings his warning retaliateMs later: mash BAP into the shield and through the warning's start
    h.bap(c)
    const ms = h.last('shield')!.ms
    for (let t = c + 120; t < c + ms + 300; t += 120) h.bap(t)
    h.duck(c + ms + 320)
    assert.equal(h.all('quickSlap').length, 1)
    assert.ok(h.all('clack').length >= 1)
    assert.ok(h.all('whiff').some((e) => e.at === 'warning'), 'baps in the warning whiff')
    assert.equal(h.all('dodge').length, 1, 'a correct fresh press after bad ones still dodges')
    assert.equal(h.all('struck').length, 0)
  })
})

describe("Cash's choices", () => {
  test('V3: round 1 opens swat, double, swat, double, guard; round 2 guard, double, flurry (R1-07); round 3 the guard and the flurry in a seeded order; bags of six with one guard', () => {
    assert.deepEqual(beginnerAttacks(7, 0, 5), ['swat', 'double', 'swat', 'double', 'guard'])
    assert.deepEqual(beginnerAttacks(7, 1, 3), ['guard', 'double', 'flurry'])
    assert.deepEqual(beginnerAttacks(7, 2, 12), beginnerAttacks(7, 2, 12))
    const orders = new Set<string>()
    for (let seed = 1; seed <= 20; seed++) {
      assert.ok(!beginnerAttacks(seed, 0, 17).includes('flurry'), 'no flurry in round one')
      const r2 = beginnerAttacks(seed, 1, 15).slice(3)
      assert.equal(r2.filter((a) => a === 'guard').length, 2, 'round 2: one guard in each bag of six')
      assert.equal(r2.filter((a) => a === 'flurry').length, 2, 'round 2: one flurry in each bag of six')
      const r3 = beginnerAttacks(seed, 2, 14)
      assert.deepEqual([...r3.slice(0, 2)].sort(), ['flurry', 'guard'], `seed ${seed}: the guard and the flurry first`)
      orders.add(r3.slice(0, 2).join(','))
      assert.equal(r3.slice(2).filter((a) => a === 'guard').length, 2, 'round 3: one guard in each bag of six')
      assert.equal(r3.slice(2).filter((a) => a === 'double' || a === 'flurry').length, 6, 'round 3: three multi-swipe attacks in each bag of six')
    }
    assert.equal(orders.size, 2, 'from round 3 their order is seeded')
  })
  test('R1-07 (V3): from the first rematch a sharp player (200 ms reactions, a quick slap in every chew) meets the guard and a multi-swipe attack before the KO', () => {
    for (const rematches of [1, 2, 3]) {
      for (let seed = 1; seed <= 40; seed++) {
        const { events } = simulate({ controls: 'beginner', seed, stepMs: 1000 / 60, endT: 60000, rematches, bot: new SharpV2() })
        const end = events.find((e) => e.type === 'roundEnd')
        assert.equal(end?.type === 'roundEnd' && end.outcome, 'win')
        const seen = new Set(events.filter((e) => e.type === 'exchangeOver').map((e) => e.type === 'exchangeOver' && e.attack))
        const multi = events.filter((e) => e.type === 'tellStart' && e.double).length
        assert.ok(seen.has('guard') && (seen.has('double') || seen.has('flurry')) && multi >= 2, `round ${rematches + 1} seed ${seed}: ${[...seen]} (${multi} multi-swipe swipes)`)
      }
    }
    // round one teaches one move at a time: a plain swat first, then the double; never a guard or a flurry before the KO
    for (let seed = 1; seed <= 40; seed++) {
      const r1 = simulate({ controls: 'beginner', seed, stepMs: 1000 / 60, endT: 60000, rematches: 0, bot: new SharpV2() })
      const kinds = r1.events.flatMap((e) => (e.type === 'exchangeOver' ? [e.attack] : []))
      assert.deepEqual(kinds, ['swat', 'double'], `seed ${seed}`)
    }
  })
  test('R3C2-02: a DUCK on the double\'s pulse beat is forgiven: up again in 250 ms, the "wait" hint, his shield up, both warnings still duckable', () => {
    for (const n of [1, 2] as const) {
      const h = new BeginnerHarness({ seed: 7, attacks: ['double'] })
      const c = h.until('chewStart')
      const end = c.t + c.durationMs
      const p = h.until('pulse', (e) => e.n === n)
      h.duck(p.t + 300)
      const e = h.last('earlyDuck')!
      assert.deepEqual([e.pulse, e.untilT], [true, p.t + 300 + T.pulseDuckMs], `pulse ${n}`)
      assert.equal(h.last('hint')?.id, 'wait')
      assert.equal(h.last('shield')?.cause, 'flinch', 'no free quick slap after the duck')
      const w1 = h.until('tellStart')
      assert.equal(w1.t, end, 'no pounce: the double keeps its beat')
      h.duck(w1.t + 300)
      assert.equal(h.last('dodge')?.swipe, 1, `pulse ${n}: the first swipe ducked`)
      const w2 = h.until('tellStart')
      h.duck(w2.t + 300)
      assert.deepEqual([h.last('dodge')?.swipe, h.last('dodge')?.reply], [2, true])
      assert.equal(h.all('struck').length, 0)
      assert.equal(h.all('hint').filter((x) => x.id === 'wait').length, 1, 'one wait hint per exchange')
      assert.deepEqual(auditBeginner(h.events), [])
    }
  })
  test('R3C2-02: a second DUCK in the gap between the swipes is forgiven the same way (no hint: "One more!" says it)', () => {
    const h = new BeginnerHarness({ seed: 7, attacks: ['double'] })
    const w1 = h.until('tellStart')
    h.duck(w1.t + 300)
    h.duck(w1.t + 300 + T.pulseDuckMs + 50) // in the 450 ms gap
    assert.deepEqual([h.last('earlyDuck')?.pulse, h.all('hint').length], [true, 0])
    const w2 = h.until('tellStart')
    h.duck(w2.t + 300)
    assert.deepEqual([h.last('dodge')?.swipe, h.all('struck').length], [2, 0])
  })
  test('a second duck after the pulse can dodge the actual attack', () => {
    const h = new BeginnerHarness({ seed: 7, attacks: ['double'] })
    const p = h.until('pulse', (e) => e.n === 2)
    h.duck(p.t + 300)
    const w = h.until('tellStart')
    h.duck(w.t + 1)
    assert.equal(h.last('dodge')?.swipe, 1)
  })
  test('guard: the shield for beginner.shield (900 ms in V3, 1100 before), a BAP into it clacks, then he chews again and swats', () => {
    const h = new BeginnerHarness({ seed: 7, attacks: ['guard'] })
    const c = h.until('chewStart')
    const s = h.until('shield', (e) => e.cause === 'guard')
    assert.equal(s.t, c.t + c.durationMs)
    assert.equal(s.ms, RULES.shield)
    h.bap(s.t + 300)
    assert.equal(h.last('clack')?.t, s.t + 300)
    const r = h.until('chewResume')
    assert.equal(r.t, s.t + RULES.shield)
    assert.ok(r.durationMs >= T.rechewMs[0] && r.durationMs <= T.rechewMs[1])
    const w = h.until('tellStart')
    assert.equal(w.t, r.t + r.durationMs)
    assert.equal(h.events.filter((e) => e.type === 'shieldDown').length, 1)
  })
  test('double: two pulses in the chew, two full warnings; the first duck opens no reply, a bap there whiffs; the second opens 1250 ms', () => {
    const h = new BeginnerHarness({ seed: 7, attacks: ['double'] })
    const c = h.until('chewStart')
    const p1 = h.until('pulse')
    const p2 = h.until('pulse')
    const end = c.t + c.durationMs
    assert.deepEqual([p1.n, p1.t, p2.n, p2.t], [1, end - T.pulseLeadMs[0], 2, end - T.pulseLeadMs[1]])
    const w1 = h.until('tellStart')
    assert.deepEqual([w1.t, w1.swipe, w1.double, w1.windowMs], [end, 1, true, RULES.warning])
    h.duck(w1.t + 300)
    assert.equal(h.last('dodge')?.reply, false)
    assert.equal(h.all('reply').length, 0)
    h.bap(w1.t + 500)
    assert.equal(h.last('whiff')?.at, 'gap')
    const w2 = h.until('tellStart')
    assert.deepEqual([w2.t, w2.swipe], [w1.t + 300 + T.doubleGapMs, 2])
    h.duck(w2.t + 350)
    assert.equal(h.last('reply')?.ms, RULES.replyDouble)
  })
  test('struck by the second swipe of a double: twice', () => {
    const h = new BeginnerHarness({ seed: 7, attacks: ['double'] })
    const w1 = h.until('tellStart')
    h.duck(w1.t + 300)
    h.until('tellStart')
    const s = h.until('struck')
    assert.equal(s.swipe, 2)
    assert.equal(h.last('hint')?.id, 'twice')
  })
  test('the big slap: the counter after two perfect ducks since the last one (Cash -3), then the count starts again', () => {
    const h = new BeginnerHarness({ seed: 7, attacks: ['swat'] })
    const counters: string[] = []
    for (let k = 0; k < 4; k++) {
      const w = h.until('tellStart')
      h.duck(w.t + 300)
      const r = h.last('reply')!
      h.bap(r.t + 200)
      counters.push(h.events.filter((e) => e.type === 'doubleSlap' || e.type === 'bigSlap').at(-1)!.type)
      if (h.state.phase === 'over') break
    }
    assert.deepEqual(counters, ['doubleSlap', 'bigSlap', 'doubleSlap'])
    assert.equal(h.last('bigSlap')?.nerve.cash, RULES.nerve - RULES.double - RULES.big)
  })
  test('the big slap needs perfect ducks in a row: a landed swat between them resets the count', () => {
    const h = new BeginnerHarness({ seed: 7, attacks: ['swat'] })
    let w = h.until('tellStart')
    h.duck(w.t + 300)
    h.bap(h.last('reply')!.t + 200)
    assert.equal(h.last('doubleSlap')?.ex, 0)
    w = h.until('tellStart', (e) => e.ex === 1)
    h.advanceTo(w.t + RULES.warning)
    assert.equal(h.last('struck')?.t, w.t + RULES.warning, 'no duck: the swat lands')
    assert.equal(h.state.dodges, 0)
    w = h.until('tellStart', (e) => e.ex === 2)
    h.duck(w.t + 300)
    assert.equal(h.last('reply')?.big, false, 'one duck since the swat: a double slap again')
    h.bap(h.last('reply')!.t + 200)
    assert.equal(h.last('doubleSlap')?.ex, 2)
    assert.equal(h.all('bigSlap').length, 0)
    assert.deepEqual(auditBeginner(h.events), [])
  })
})

describe('between exchanges', () => {
  /** Exchange 0 played clean (quick slap, duck, counter): the recovery runs from the counter to the next chew. */
  function played(): { h: BeginnerHarness; from: number } {
    const h = new BeginnerHarness({ seed: 7, attacks: ['swat'] })
    const c = h.until('chewStart')
    h.bap(c.t + 300)
    const w = h.until('tellStart')
    h.duck(w.t + 300)
    h.bap(h.last('reply')!.t + 200)
    return { h, from: h.last('exchangeOver')!.t }
  }
  /** The same, and where the recovery ends: its beat is seeded on its own stream, so a quiet twin finds it. */
  function recovering(): { h: BeginnerHarness; from: number; to: number } {
    const { h, from } = played()
    const to = played().h.until('chewStart', (e) => e.ex === 1).t
    return { h, from, to }
  }
  test('R3C2-01: his recovery beat is seeded inside its range, one draw per exchange, and presses never shift it', () => {
    const { from, to } = recovering()
    assert.ok(to - from >= T.recoverCounterMs[0] && to - from <= T.recoverCounterMs[1], `${to - from}`)
    const { h: pressed, from: f2 } = played()
    pressed.bap(f2 + 1).duck(f2 + 200)
    assert.equal(pressed.until('chewStart', (e) => e.ex === 1).t, to, 'presses in the recovery do not move it')
    const beats = new Set<number>()
    for (let seed = 1; seed <= 40; seed++) {
      const h = new BeginnerHarness({ seed, attacks: ['swat'] })
      const w = h.until('tellStart')
      h.duck(w.t + 300)
      h.bap(h.last('reply')!.t + 200)
      const end = h.last('exchangeOver')!.t
      beats.add(h.until('chewStart', (e) => e.ex === 1).t - end)
    }
    assert.ok(beats.size >= 20, `${beats.size} different beats on 40 seeds`)
  })
  test('no press while Cash recovers: the next chew opens exposed and a BAP is the quick slap', () => {
    const { h, to } = recovering()
    const c = h.until('chewStart', (e) => e.ex === 1)
    assert.equal(c.t, to)
    assert.equal(h.events.filter((e) => e.type === 'shield' && e.t === c.t).length, 0)
    h.bap(c.t + 300)
    assert.equal(h.last('quickSlap')?.ex, 1)
  })
  for (const [kind, at] of [['bap', 1], ['duck', 1], ['bap', T.recoverCounterMs[0] - 1]] as const) {
    test(`a ${kind.toUpperCase()} ${at} ms into his recovery: his next chew opens behind his shield (cause flinch), a BAP clacks`, () => {
      const { h, from, to } = recovering()
      if (kind === 'bap') h.bap(from + at)
      else h.duck(from + at)
      const c = h.until('chewStart', (e) => e.ex === 1)
      const s = h.events.find((e) => e.type === 'shield' && e.ex === 1)
      assert.ok(s && s.type === 'shield')
      assert.deepEqual([s.t, s.cause, s.ms], [to, 'flinch', c.durationMs])
      assert.equal(h.state.shield, true)
      h.bap(c.t + 1100) // after any off balance from the press in the recovery
      assert.equal(h.all('quickSlap').filter((e) => e.ex === 1).length, 0)
      assert.equal(h.last('clack')?.ex, 1)
      // he drops it as the warning starts, and only that chew was guarded
      const w = h.until('tellStart', (e) => e.ex === 1)
      assert.equal(h.last('shieldDown')?.t, w.t)
      assert.deepEqual(auditBeginner(h.events), [])
    })
  }
})

describe('the first-minute lesson', () => {
  test('BAP is a free playful bap, the warning waits for DUCK, the reply waits for one BAP; no damage; the clock starts after', () => {
    const h = new BeginnerHarness({ seed: 7, lesson: true })
    assert.deepEqual(h.events.map((e) => e.type), ['roundStart', 'lessonStep'])
    assert.equal(h.state.lesson, 'bap')
    h.bap(500)
    assert.deepEqual(h.last('playBap'), { type: 'playBap', t: 500, first: true })
    const duck = h.until('lessonStep')
    assert.deepEqual([duck.step, duck.pad, duck.t], ['duck', 'duck', 500 + T.lesson.bapBeatMs])
    assert.equal(h.last('tellStart')?.held, true)
    h.bap(duck.t + 200)
    h.advanceTo(duck.t + 60000)
    assert.equal(h.state.phase, 'lessonDuck', 'the warning holds as long as it takes')
    assert.equal(h.state.timeLeftMs, RULES.roundMs)
    h.duck(duck.t + 60000)
    assert.equal(h.last('dodge')?.lesson, true)
    const reply = h.last('lessonStep')!
    assert.deepEqual([reply.step, reply.pad], ['reply', 'bap'])
    h.advanceTo(reply.t + 30000)
    assert.equal(h.state.phase, 'lessonReply')
    h.bap(reply.t + 30000)
    assert.equal(h.last('doubleSlap')?.lesson, true)
    assert.deepEqual(h.state.nerve, { mango: RULES.nerve, cash: RULES.nerve })
    const done = h.until('lessonStep')
    assert.deepEqual([done.step, done.pad, done.t], ['done', null, reply.t + 30000 + T.lesson.replyBeatMs])
    const c = h.last('chewStart')!
    assert.deepEqual([c.t, c.ex], [done.t, 0])
    assert.equal(h.state.clockStart, c.t)
  })
  test('without a tap the bap step moves on after the intro and 2.5 s', () => {
    const h = new BeginnerHarness({ seed: 7, lesson: true })
    const d = h.until('lessonStep')
    assert.deepEqual([d.step, d.t], ['duck', T.introMs + T.lesson.idleMs])
  })
})

describe('round end', () => {
  test('the 25 s clock runs from the first real chew; equal nerve at the buzzer is a tie', () => {
    const run = simulate({ controls: 'beginner', seed: 7, stepMs: 1000 / 60, endT: 40000, bot: new V2Human({ ...HONEST_V2, quick: 0, reply: 0, lapse: 0, panic: 0, early: 0, confuse: 0, shieldBap: 0 }, 7) })
    const c = run.events.find((e) => e.type === 'chewStart')!
    const up = run.events.find((e) => e.type === 'timeUp')!
    const end = run.events.find((e) => e.type === 'roundEnd')!
    assert.equal(up.t, c.t + RULES.roundMs)
    assert.ok(end.type === 'roundEnd' && end.reason === 'timeout' && end.outcome === 'tie' && end.nerve.mango === RULES.nerve)
    assert.deepEqual(auditBeginner(run.events), [])
  })
  test('a forced sleeper shows on a win; presses after the result lock ask for a rematch once', () => {
    const h = new BeginnerHarness({ seed: 7, forceSleeper: true, attacks: ['swat'] })
    for (let k = 0; k < 3 && h.state.phase !== 'over'; k++) {
      const c = h.until('chewStart')
      h.bap(c.t + 300)
      const w = h.until('tellStart')
      h.duck(w.t + 300)
      h.bap(w.t + 500)
    }
    const end = h.last('roundEnd')!
    assert.deepEqual([end.outcome, end.reason, end.sleeper], ['win', 'ko', true])
    h.bap(end.t + 100)
    assert.equal(h.all('rematch').length, 0)
    h.duck(end.t + T.resultLockMs).bap(end.t + T.resultLockMs + 50)
    assert.equal(h.all('rematch').length, 1)
  })
})

describe('determinism', () => {
  const recorded = simulate({ controls: 'beginner', seed: 11, lesson: true, stepMs: 1000 / 60, endT: 40000, bot: new V2Human(HONEST_V2, 11) })
  const strip = (events: readonly GameEvent[]): string => JSON.stringify(events)
  test('the honest model plays a clean round', () => {
    assert.ok(recorded.inputs.length > 6)
    assert.deepEqual(auditBeginner(recorded.events), [])
  })
  test('the same recorded presses at 30, 60 and 120 Hz and on a jittery grid give identical event logs', () => {
    const logs = [1000 / 30, 1000 / 60, 1000 / 120, [7, 23, 16.7, 41, 3]].map((stepMs) =>
      strip(simulate({ controls: 'beginner', seed: 11, lesson: true, stepMs, endT: 40000, inputs: recorded.inputs }).events),
    )
    for (const l of logs) assert.equal(l, strip(recorded.events))
  })
  test('random taps fed at 30 and 120 Hz agree with 60 Hz', () => {
    const base = simulate({ controls: 'beginner', seed: 5, stepMs: 1000 / 60, endT: 30000, bot: randomTaps(5) })
    for (const stepMs of [1000 / 30, 1000 / 120]) assert.equal(strip(simulate({ controls: 'beginner', seed: 5, stepMs, endT: 30000, inputs: base.inputs }).events), strip(base.events))
  })
  test('replay of the delivery log reproduces the round', () => {
    const r = replay({ controls: 'beginner', seed: 11, lesson: true, frames: recorded.frames })
    assert.equal(strip(r.events), strip(recorded.events))
  })
  test('presses never shift Cash: the same chews and attacks with or without input', () => {
    const played = simulate({ controls: 'beginner', seed: 11, stepMs: 1000 / 60, endT: 40000, rematches: 2, bot: new V2Human(HONEST_V2, 11) })
    const quiet = simulate({ controls: 'beginner', seed: 11, stepMs: 1000 / 60, endT: 40000, rematches: 2, bot: { step: () => [] } })
    const plan = (ev: readonly GameEvent[]) => ev.filter((e) => e.type === 'chewStart').map((e) => e.type === 'chewStart' && [e.durationMs, e.attack])
    const a = plan(played.events)
    const b = plan(quiet.events)
    assert.ok(a.length >= 2 && b.length >= 2)
    assert.deepEqual(a.slice(0, b.length), b.slice(0, a.length))
  })
  test('the lesson waits: with no input it never starts the clock', () => {
    const quiet = simulate({ controls: 'beginner', seed: 11, lesson: true, stepMs: 1000 / 60, endT: 60000 })
    assert.equal(quiet.state.phase, 'lessonDuck')
    assert.equal(quiet.events.filter((e) => e.type === 'chewStart').length, 0)
  })
  test('the classic Round ignores beginner presses and the beginner round ignores classic input', () => {
    const r = new BeginnerRound({ seed: 3 })
    r.start(0)
    r.input({ kind: 'press', t: 10, g: 1 })
    r.input({ kind: 'swipe', t: 20, g: 2, left: 50 })
    assert.deepEqual(r.drain().map((e) => e.type), ['roundStart'])
  })
})
