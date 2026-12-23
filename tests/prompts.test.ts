// The V2 pad prompts (src/sim/prompts.ts): the lesson's lit pad and the soft DUCK nudge after a lesson (R1-02,
// C2R1-08), fed the real round's events as the browser driver feeds them.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { beginner as T } from '../src/tuning.ts'
import { PadPrompts } from '../src/sim/prompts.ts'
import { BeginnerHarness } from '../src/sim/beginner-sim.ts'
import type { GameEvent } from '../src/sim/types.ts'

/** Feed every event a harness emitted since `from` to the prompts; returns the new length. */
function feed(p: PadPrompts, h: BeginnerHarness, from: number): number {
  for (const e of h.events.slice(from)) p.event(e as GameEvent)
  return h.events.length
}

describe('the lesson lights the pad its step waits for (C2R1-08)', () => {
  test('BAP lights until the free bap lands, then nothing until the warning step lights DUCK, then BAP for the reply', () => {
    const p = new PadPrompts()
    const h = new BeginnerHarness({ seed: 7, lesson: true })
    let k = feed(p, h, 0)
    assert.equal(p.lit(h.state.lesson), 'bap')
    h.bap(500)
    k = feed(p, h, k)
    assert.equal(h.state.lesson, 'bap', 'still the bap step (its beat runs on)')
    assert.equal(p.lit(h.state.lesson), null, 'the press is taken: the pad stops inviting a second tap')
    const d = h.until('lessonStep', (e) => e.step === 'duck')
    k = feed(p, h, k)
    assert.equal(d.t, 500 + T.lesson.bapBeatMs)
    assert.equal(p.lit(h.state.lesson), 'duck')
    h.duck(d.t + 400)
    k = feed(p, h, k)
    assert.equal(p.lit(h.state.lesson), 'bap')
  })
  test('without a bap the step moves on after the idle beat with the pad lit throughout', () => {
    const p = new PadPrompts()
    const h = new BeginnerHarness({ seed: 7, lesson: true })
    feed(p, h, 0)
    h.advanceTo(T.introMs + T.lesson.idleMs - 1)
    feed(p, h, 0)
    assert.equal(p.lit(h.state.lesson), 'bap')
  })
  test('a second playful bap in the last 400 ms of the bap beat is ignored: the warning step opens on a still Mango', () => {
    const h = new BeginnerHarness({ seed: 7, lesson: true })
    h.bap(500)
    h.bap(500 + T.lesson.bapBeatMs - T.lesson.quietMs - 1) // still a playful bap
    h.bap(500 + T.lesson.bapBeatMs - T.lesson.quietMs) // too close to the warning step: nothing
    h.bap(500 + T.lesson.bapBeatMs - 50)
    assert.deepEqual(h.all('playBap').map((e) => [e.t, e.first]), [[500, true], [500 + T.lesson.bapBeatMs - T.lesson.quietMs - 1, false]])
    assert.equal(h.until('lessonStep', (e) => e.step === 'duck').t, 500 + T.lesson.bapBeatMs, 'the step keeps its time')
  })
})

describe('the DUCK nudge after a lesson (R1-02: beginner.duckPromptDucks real perfect ducks)', () => {
  /** A lesson round played through (bap, duck, bap), then real warnings ducked or not. */
  function lessonThen(p: PadPrompts, seed = 7): { h: BeginnerHarness; k: number } {
    const h = new BeginnerHarness({ seed, lesson: true, attacks: ['swat'] })
    h.bap(500)
    const d = h.until('lessonStep', (e) => e.step === 'duck')
    h.duck(d.t + 300)
    h.bap(d.t + 600)
    h.until('lessonStep', (e) => e.step === 'done')
    return { h, k: feed(p, h, 0) }
  }
  test('it glows in each real warning until two perfect ducks, and the lesson\'s own duck does not count', () => {
    const p = new PadPrompts()
    let { h, k } = lessonThen(p)
    assert.equal(p.left, T.duckPromptDucks)
    const glows: (string | null)[] = []
    for (let n = 0; n < 3; n++) {
      const w = h.until('tellStart')
      k = feed(p, h, k)
      glows.push(p.nudge(h.state.phase, h.state.lesson))
      h.duck(w.t + 300)
      k = feed(p, h, k)
      h.bap(h.last('reply')!.t + 200)
      k = feed(p, h, k)
    }
    assert.deepEqual(glows, ['duck', 'duck', null])
    assert.equal(p.left, 0)
  })
  test('a struck warning does not count; outside warnings it never glows; a rematch keeps the count; a round without a lesson does not arm it', () => {
    const p = new PadPrompts()
    let { h, k } = lessonThen(p)
    const w = h.until('tellStart')
    k = feed(p, h, k)
    assert.equal(p.nudge('chew', null), null)
    assert.equal(p.nudge('warning', 'duck'), null, 'the lesson lights the pad itself')
    h.until('struck')
    k = feed(p, h, k)
    assert.equal(p.left, T.duckPromptDucks, `struck at ${w.t + 850}: no duck counted`)
    // a rematch (no lesson): the count carries on
    const r = new BeginnerHarness({ seed: 8, rematches: 1, attacks: ['swat'] })
    let k2 = feed(p, r, 0)
    const w2 = r.until('tellStart')
    k2 = feed(p, r, k2)
    assert.equal(p.nudge(r.state.phase, r.state.lesson), 'duck')
    r.duck(w2.t + 300)
    feed(p, r, k2)
    assert.equal(p.left, T.duckPromptDucks - 1)
    // a fresh device that skipped the lesson never had it armed
    const q = new PadPrompts()
    const plain = new BeginnerHarness({ seed: 9, attacks: ['swat'] })
    plain.until('tellStart')
    feed(q, plain, 0)
    assert.equal(q.nudge(plain.state.phase, plain.state.lesson), null)
  })
})

test('C3-03: the glow resumes from a stored count after a reload, clamped; a lesson re-arms it', () => {
  const ev = (e: object) => e as never
  const p = new PadPrompts(2, 1)
  assert.equal(p.left, 1, 'one real perfect duck to go from the last visit')
  assert.equal(p.nudge('warning', null), 'duck', 'the glow is on in the first warning after the reload')
  p.event(ev({ type: 'roundStart', t: 0, seed: 1, introMs: 0, controls: 'beginner', lesson: false }))
  assert.equal(p.left, 1, 'a plain round keeps the count')
  p.event(ev({ type: 'dodge', t: 10, dodgeMs: 300 }))
  assert.equal(p.left, 0)
  assert.equal(p.nudge('warning', null), null, 'two real perfect ducks: no glow')
  p.event(ev({ type: 'roundStart', t: 20, seed: 1, introMs: 0, controls: 'beginner', lesson: true }))
  assert.equal(p.left, 2, 'Help > Practice (a lesson) re-arms it')
  for (const bad of [-3, 9, Number.NaN, 1.7]) assert.ok(new PadPrompts(2, bad).left >= 0 && new PadPrompts(2, bad).left <= 2 && Number.isInteger(new PadPrompts(2, bad).left), `stored ${bad}`)
})
