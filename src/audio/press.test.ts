// V3: every V2 press sounds at once (docs/CUES.md "Every press sounds"). Each press's own event in the V2 director
// asks for exactly one pad sound at the press, the duck's under the name the impact effects key on; the pad sounds
// survive the tell, never dip the mix, sound late rather than vanish, and a flurry gets lighter but never silent.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { CUES, PAD_CROWD, crowdTrim, lateAllowanceMs, LATE_MS } from './cues.ts'
import { resolveCue } from './layers.ts'
import { audio as audioTuning } from '../tuning.ts'
import { V2Director, type V2Port } from '../game/director-v2.ts'
import type { GameEvent } from '../sim/types.ts'

describe('the pads own sounds', () => {
  test('a V2 DUCK press (duckSwish with pad) plays padDuck alone; without pad the name plays as before', () => {
    const r = resolveCue('duckSwish', { pad: true, gainDb: -4 })
    assert.equal(r?.cue, 'padDuck')
    assert.deepEqual(r?.params, { gainDb: -4 })
    assert.equal(r?.layers.length, 0)
    assert.equal(resolveCue('duckSwish')?.cue, 'duckSwish', 'classic and the ending keep the zip')
    assert.equal(resolveCue('duckSwish', { pan: -0.4 })?.cue, 'duckSwish')
  })

  test('both pad sounds: through the tell, no duck on the mix, lenient when late, a shared flurry count', () => {
    for (const c of ['padDuck', 'padBap'] as const) {
      const d = CUES[c]
      assert.ok(!d.chokeOnTell, `${c}: the duck in the warning is the first sound after the tell`)
      assert.equal(d.duck, undefined, `${c}: a flurry must not pump the street`)
      assert.equal(lateAllowanceMs(d), LATE_MS.lenient, `${c}: a press is heard late rather than lost`)
      assert.equal(d.cooldownMs, audioTuning.pad.minGapMs)
      assert.ok(d.cooldownMs <= 50, `${c}: the cap is faster than any thumb (20 presses a second)`)
      assert.equal(d.crowd?.key, 'pad')
      assert.equal(d.held, false)
    }
  })

  test('a flurry gets lighter, never silent: the trim per press at a few rates', () => {
    const run = (gapMs: number, n: number): number[] => {
      let starts: number[] = []
      const out: number[] = []
      for (let i = 0; i < n; i++) {
        const r = crowdTrim(starts, (i * gapMs) / 1000, PAD_CROWD)
        starts = r.starts
        out.push(r.db)
      }
      return out
    }
    assert.deepEqual(run(500, 5), [0, 0, 0, 0, 0], 'ordinary play: every press at full level')
    const fast = run(100, 12)
    assert.equal(fast[0], 0)
    assert.ok(fast.every((d, i) => i === 0 || d < 0), 'a 10 Hz flurry is lighter')
    assert.ok(Math.min(...fast) >= audioTuning.pad.crowdFloorDb, 'down to the floor at most')
    assert.ok(fast.slice(4).every((d) => Math.abs(d - fast[4]!) < 1e-9), 'steady at a steady rate (no pumping)')
    assert.deepEqual(run(60, 20).slice(-3), [audioTuning.pad.crowdFloorDb, audioTuning.pad.crowdFloorDb, audioTuning.pad.crowdFloorDb])
  })
})

/** A V2 director over stub actors that records the cue calls (the timed queue is recorded, never run). */
function harness(): { d: V2Director; calls: Array<{ name: string; t: number; params?: Record<string, unknown> }> } {
  const calls: Array<{ name: string; t: number; params?: Record<string, unknown> }> = []
  const actor = (): unknown =>
    new Proxy(
      {},
      {
        get: (_o, k) => {
          if (k === 'instance') return () => null
          if (k === 'localTime') return () => 0
          if (k === 'holder') return { position: { clone: () => ({ lerp: () => ({ setY: () => ({}) }) }) } }
          return () => undefined
        },
      },
    )
  const port: V2Port = {
    cast: { mango: actor(), cash: actor(), spectators: [] } as unknown as V2Port['cast'],
    cam: { move() {}, cut() {}, kick() {} } as unknown as V2Port['cam'],
    reducedMotion: false,
    replay: false,
    attract: false,
    koPending: false,
    ended: false,
    lastContact: 0,
    act() {},
    at() {},
    cue: (name, t, params) => {
      calls.push(params ? { name, t, params } : { name, t })
      return null
    },
    stopCue() {},
    show: (t) => t,
    contact() {},
    silence() {},
    voiceBusy: () => false,
    reactRoom: () => true,
    spectatorsOoh() {},
    spectatorLateDuck: () => null,
    chainKick() {},
    bounceKick() {},
    glint() {},
    rand: () => 0.5,
  }
  return { d: new V2Director(port), calls }
}

describe('the V2 director: one pad sound per press, at the press', () => {
  const nerve = { mango: 6, cash: 5 }
  // every press's own event (the sim emits one per press it answers), and what each should sound
  const presses: Array<[GameEvent, 'padBap' | 'padDuck']> = [
    [{ type: 'playBap', t: 100, first: true } as GameEvent, 'padBap'],
    [{ type: 'whiff', t: 200, ex: 0, at: 'air', untilT: 500, holdMs: 130 } as GameEvent, 'padBap'],
    [{ type: 'whiff', t: 300, ex: 0, at: 'warning', untilT: 600, holdMs: 130 } as GameEvent, 'padBap'],
    [{ type: 'quickSlap', t: 400, ex: 0, nerve } as GameEvent, 'padBap'],
    [{ type: 'clack', t: 500, ex: 0, untilT: 850 } as GameEvent, 'padBap'],
    [{ type: 'doubleSlap', t: 600, ex: 0, hitGapMs: 150, nerve } as GameEvent, 'padBap'],
    [{ type: 'bigSlap', t: 700, ex: 0, nerve } as GameEvent, 'padBap'],
    [{ type: 'dodge', t: 800, dodgeMs: 300, swipe: 1, reply: true } as GameEvent, 'padDuck'],
    [{ type: 'dodge', t: 900, dodgeMs: 300, swipe: 1, reply: false } as GameEvent, 'padDuck'],
    [{ type: 'earlyDuck', t: 1000, ex: 0, untilT: 2000 } as GameEvent, 'padDuck'],
    [{ type: 'earlyDuck', t: 1100, ex: 0, untilT: 1350, pulse: true } as GameEvent, 'padDuck'],
  ]
  const padOf = (c: { name: string; params?: Record<string, unknown> }): string | null =>
    c.name === 'padBap' ? 'padBap' : c.name === 'duckSwish' && c.params?.pad === true ? 'padDuck' : null

  for (const [e, want] of presses) {
    test(`${e.type}${'at' in e ? ` (${String(e.at)})` : ''}${'pulse' in e ? ' (pulse)' : ''}: one ${want} at ${e.t}`, () => {
      const { d, calls } = harness()
      d.handle({ type: 'roundStart', t: 0, seed: 7, introMs: 0, controls: 'beginner', lesson: false, rematches: 0 } as GameEvent)
      if (e.type === 'dodge') d.handle({ type: 'tellStart', t: e.t - 300, ex: 0, windowMs: 850, swipe: 1, double: false } as GameEvent)
      calls.length = 0
      d.handle(e)
      const pads = calls.filter((c) => padOf(c) !== null)
      assert.equal(pads.length, 1, `exactly one pad sound: ${JSON.stringify(calls)}`)
      assert.equal(padOf(pads[0]!), want)
      assert.equal(pads[0]!.t, e.t, 'at the press')
      assert.ok(!calls.some((c) => c.name === 'bapSwing' || (c.name === 'duckSwish' && !c.params?.pad)), 'never doubled by the old swing or zip')
    })
  }

  test('the events a press brings along (shield, swat, reply, hint) add no pad sound', () => {
    const { d, calls } = harness()
    for (const e of [
      { type: 'shield', t: 50, ex: 0, cause: 'slap', ms: 500 },
      { type: 'swat', t: 60, ex: 0, swipe: 1, ducked: true },
      { type: 'reply', t: 70, ex: 0, ms: 950, big: false },
      { type: 'hint', t: 80, ex: 0, id: 'shield' },
      { type: 'tellStart', t: 90, ex: 0, windowMs: 850, swipe: 1, double: false },
    ] as GameEvent[])
      d.handle(e)
    assert.equal(calls.filter((c) => padOf(c) !== null).length, 0)
  })
})
