// The RELEASE TO BAP bar as the HUD shows it (src/hud/growl.ts BapShown), fed a real round in the driver's order:
// it opens at the charge, the marker runs with the hold, the bap names what it came to and lingers a moment, and
// the tell changes nothing on it (with the sound off Cash's face is the only tell).
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { bap as B, rules } from '../src/tuning.ts'
import { Harness } from '../src/sim/simulate.ts'
import type { Input } from '../src/sim/types.ts'
import { BAP_LINGER_MS, BapShown, type BapView } from '../src/hud/growl.ts'

const FRAME = 1000 / 60

class Rig {
  readonly h = new Harness({ seed: 7, introMs: 1000 })
  readonly bar = new BapShown()
  private seen = 0
  constructor() {
    this.pull()
  }
  private pull(): void {
    for (; this.seen < this.h.events.length; this.seen++) this.bar.event(this.h.events[this.seen]!)
  }
  input(i: Input): void {
    this.h.input(i)
    this.bar.input(i)
    this.pull()
  }
  at(t: number): BapView | null {
    this.h.advanceTo(t)
    this.pull()
    return this.bar.view(t)
  }
}

function timeline(): { chew: number; tell: number } {
  const h = new Harness({ seed: 7, introMs: 1000 })
  const chew = h.until('chewStart').t
  return { chew, tell: h.until('tellStart').t }
}

const MID = (B.zoneStartMs + B.zoneEndMs) / 2

describe('release to bap bar (HUD)', () => {
  const { chew, tell } = timeline()

  test('opens at the charge mark and runs with the hold, frame by frame', () => {
    const r = new Rig()
    const t0 = chew + 60
    r.at(t0)
    r.input({ kind: 'press', t: t0, g: 1 })
    assert.equal(r.at(t0 + rules.charge - 1), null, 'no bar before the charge')
    const open = t0 + rules.charge
    for (let t = open; t < open + B.zoneStartMs; t += FRAME) {
      const v = r.at(t)
      assert.ok(v, `frame ${t}: the bar is up`)
      assert.equal(v.result, 'live')
      assert.ok(Math.abs(v.elapsedMs - (t - open)) < 1e-9, `frame ${t}: the marker is the hold`)
      assert.deepEqual([v.barMs, v.zoneStartMs, v.zoneEndMs], [B.barMs, B.zoneStartMs, B.zoneEndMs])
    }
  })

  for (const [rel, want] of [
    [B.zoneStartMs - 1, 'early'],
    [B.zoneStartMs, 'hit'],
    [B.zoneEndMs, 'hit'],
    [B.zoneEndMs + 1, 'whiff'],
  ] as const) {
    test(`a release ${rel} ms into the bar stops the marker there as '${want}' and lingers ${BAP_LINGER_MS} ms`, () => {
      const r = new Rig()
      const t0 = chew + 60
      r.at(t0)
      r.input({ kind: 'press', t: t0, g: 1 })
      const t1 = t0 + rules.charge + rel
      r.at(t1)
      r.input({ kind: 'release', t: t1, g: 1 })
      const v = r.at(t1)
      assert.ok(v)
      assert.deepEqual([v.result, v.elapsedMs], [want, rel])
      const later = r.at(t1 + BAP_LINGER_MS)
      assert.deepEqual([later?.result, later?.elapsedMs], [want, rel], 'still showing what it came to')
      assert.equal(r.at(t1 + BAP_LINGER_MS + 1), null, 'then it goes')
    })
  }

  test('held to the end: the round baps by itself (a whiff) and the bar shows it at its end', () => {
    const r = new Rig()
    const t0 = chew + 60
    r.at(t0)
    r.input({ kind: 'press', t: t0, g: 1 })
    const end = t0 + rules.charge + B.barMs
    assert.equal(r.at(end - 1)?.result, 'live')
    const v = r.at(end)
    assert.deepEqual([v?.result, v?.elapsedMs], ['whiff', B.barMs])
  })

  test('the tell changes nothing: a bar open when Cash stops chewing sweeps on through the tell frame', () => {
    const r = new Rig()
    const t0 = tell - 600
    r.at(t0)
    r.input({ kind: 'press', t: t0, g: 1 })
    const open = t0 + rules.charge
    const f: Array<{ t: number; v: BapView | null }> = []
    for (let t = open; t <= tell + 3 * FRAME; t += FRAME) f.push({ t, v: r.at(t) })
    assert.deepEqual(
      r.h.events.filter((e) => e.type === 'growlStop').map((e) => [e.t, (e as { reason: string }).reason]),
      [[tell, 'tell']],
      'the round did stop the growl at the tell',
    )
    for (const x of f) {
      assert.equal(x.v?.result, 'live', `frame ${x.t} (tell ${tell}): still live`)
      assert.ok(Math.abs(x.v!.elapsedMs - (x.t - open)) < 1e-9, `frame ${x.t}: the marker keeps running`)
    }
    // a let-go in the tell is not a bap: it stops as 'early'
    const up = tell + 60
    r.at(up)
    r.input({ kind: 'release', t: up, g: 1 })
    assert.equal(r.h.events.some((e) => e.type === 'bap'), false)
    assert.deepEqual([r.at(up)?.result, r.at(up)?.elapsedMs], ['early', up - open])
  })

  test('a dodge takes the bar away at once', () => {
    const r = new Rig()
    const t0 = tell - 600
    r.at(t0)
    r.input({ kind: 'press', t: t0, g: 1 })
    r.at(tell + 150)
    r.input({ kind: 'swipe', t: tell + 150, g: 1, left: 48 })
    assert.equal(r.h.events.some((e) => e.type === 'dodge'), true)
    assert.equal(r.at(tell + 150), null)
  })

  test('a bap into the raised guard shows as blocked', () => {
    const r = new Rig()
    const t0 = chew + 60
    r.at(t0)
    r.input({ kind: 'press', t: t0, g: 1 })
    const hit = t0 + rules.charge + MID
    r.at(hit)
    r.input({ kind: 'release', t: hit, g: 1 })
    assert.equal(r.at(hit)?.result, 'hit')
    const t2 = hit + 20
    r.at(t2)
    r.input({ kind: 'press', t: t2, g: 2 })
    assert.equal(r.h.state.phase, 'guard')
    assert.equal(r.at(t2 + rules.charge)?.result, 'live', 'a new bar replaces the lingering one')
    const t3 = t2 + rules.charge + MID
    r.at(t3)
    r.input({ kind: 'release', t: t3, g: 2 })
    assert.deepEqual([r.at(t3)?.result, r.at(t3)?.elapsedMs], ['blocked', MID])
  })
})
