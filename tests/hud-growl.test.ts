// The growl ring never shows the tell (src/hud/growl.ts): in the chew it is the sim's growl; through the tell
// it keeps following the player's hold from where it was, and it is full only when the sim banked a charge.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { rules } from '../src/tuning.ts'
import { Harness } from '../src/sim/simulate.ts'
import type { Input } from '../src/sim/types.ts'
import { GrowlShown, UNBANKED_MAX } from '../src/hud/growl.ts'

const FRAME = 1000 / 60

/** A round plus the ring, fed the same inputs and events in the driver's order (input, then drained events). */
class Rig {
  readonly h = new Harness({ seed: 7, introMs: 1000 })
  readonly ring = new GrowlShown()
  private seen = 0
  constructor() {
    this.pull()
  }
  private pull(): void {
    for (; this.seen < this.h.events.length; this.seen++) this.ring.event(this.h.events[this.seen]!)
  }
  input(i: Input): void {
    this.h.input(i)
    this.ring.input(i)
    this.pull()
  }
  at(t: number): number {
    this.h.advanceTo(t)
    this.pull()
    return this.ring.progress(this.h.state, t, rules.charge)
  }
  /** Ring progress every frame over [from, to]. */
  frames(from: number, to: number): Array<{ t: number; p: number; phase: string }> {
    const out: Array<{ t: number; p: number; phase: string }> = []
    for (let t = from; t <= to; t += FRAME) out.push({ t, p: this.at(t), phase: this.h.state.phase })
    return out
  }
}

/** First tell of seed 7 and its chew start (a dry run, so presses can be placed before it). */
function timeline(): { chew: number; tell: number } {
  const h = new Harness({ seed: 7, introMs: 1000 })
  const chew = h.until('chewStart').t
  return { chew, tell: h.until('tellStart').t }
}

describe('growl ring through the tell', () => {
  const { chew, tell } = timeline()

  test('a hold that is still growling at the tell keeps filling from where it was; never full without the charge', () => {
    const r = new Rig()
    r.at(tell - 200)
    r.input({ kind: 'press', t: tell - 200, g: 1 })
    const f = r.frames(tell - 200, tell + rules.dodge)
    // the sim did stop that growl at the tell, unbanked
    assert.deepEqual(r.h.events.filter((e) => e.type === 'growlStop').map((e) => [e.t, (e as { reason: string }).reason]), [[tell, 'tell']])
    assert.equal(r.h.events.some((e) => e.type === 'charged'), false)
    for (const x of f) {
      if (x.phase === 'chew') assert.ok(Math.abs(x.p - (x.t - (tell - 200)) / rules.charge) < 1e-9, `chew frame ${x.t}: the sim's growl`)
      assert.ok(x.p < 1, `frame ${x.t}: an unbanked hold is never a full ring`)
    }
    for (let k = 1; k < f.length; k++) assert.ok(f[k]!.p >= f[k - 1]!.p - 1e-9, `no drop at ${f[k]!.t} (the tell is at ${tell})`)
    const step = Math.max(...f.slice(1).map((x, k) => x.p - f[k]!.p))
    assert.ok(step <= FRAME / rules.charge + 1e-9, `no jump either: largest frame step ${step}`)
    assert.equal(f.at(-1)!.p, UNBANKED_MAX)
  })

  test('a press during the tell fills the ring like a press during the chew', () => {
    const r = new Rig()
    r.at(tell + 60)
    r.input({ kind: 'press', t: tell + 60, g: 1 })
    assert.equal(r.h.state.phase, 'tell')
    const f = r.frames(tell + 60 + FRAME, tell + rules.dodge)
    assert.ok(f[0]!.p > 0, 'the first frame after the press already shows it')
    for (const x of f) assert.ok(Math.abs(x.p - Math.min(UNBANKED_MAX, (x.t - tell - 60) / rules.charge)) < 1e-9)
  })

  test('a charge banked in the chew is a full ring through the tell', () => {
    const r = new Rig()
    r.at(chew + 50)
    r.input({ kind: 'press', t: chew + 50, g: 1 })
    r.at(chew + 50 + rules.charge + 10)
    r.input({ kind: 'release', t: chew + 50 + rules.charge + 10, g: 1 })
    assert.equal(r.h.events.filter((e) => e.type === 'charged').length, 1)
    for (const x of r.frames(tell - 100, tell + rules.dodge)) assert.equal(x.p, 1)
  })

  test('the ring empties on release, in the chew and in the tell alike', () => {
    const r = new Rig()
    r.at(chew + 100)
    r.input({ kind: 'press', t: chew + 100, g: 1 })
    r.at(chew + 300)
    r.input({ kind: 'release', t: chew + 300, g: 1 })
    assert.equal(r.at(chew + 320), 0)
    r.at(tell + 40)
    r.input({ kind: 'press', t: tell + 40, g: 2 })
    assert.ok(r.at(tell + 140) > 0)
    r.input({ kind: 'release', t: tell + 140, g: 2 })
    assert.equal(r.at(tell + 160), 0)
  })

  test('no hold: an empty ring before, at and after the tell', () => {
    const r = new Rig()
    for (const x of r.frames(tell - 200, tell + rules.dodge)) assert.equal(x.p, 0)
  })

  test('a hold carried into the chew counts from the chew start, like the sim', () => {
    const r = new Rig()
    r.at(chew - 300)
    r.input({ kind: 'press', t: chew - 300, g: 1 })
    for (const x of r.frames(chew, chew + rules.charge - FRAME)) assert.ok(Math.abs(x.p - (x.t - chew) / rules.charge) < 1e-9)
  })
})
