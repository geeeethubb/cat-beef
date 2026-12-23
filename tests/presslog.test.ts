// The dev-only press ring buffer (src/sim/presslog.ts): what a press was ruled, when the director started its clip
// and when the next frame drew it. The browser fills it in dev builds only (src/game/app.ts, import.meta.env.DEV).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PressLog, percentiles, pressHook, rulingOf } from '../src/sim/presslog.ts'
import { BeginnerHarness } from '../src/sim/beginner-sim.ts'
import type { GameEvent } from '../src/sim/types.ts'

test('every press verdict the round can emit has a ruling, and nothing else does', () => {
  const h = new BeginnerHarness({ seed: 193, attacks: ['swat'], lesson: true })
  h.bap(300)
  const duckStep = h.until('lessonStep', (e) => e.step === 'duck')
  h.duck(duckStep.t + 300)
  h.bap(duckStep.t + 600)
  const c = h.until('chewStart')
  h.bap(c.t + 50).bap(c.t + 100)
  const w = h.until('tellStart')
  h.bap(w.t + 10).duck(w.t + 20)
  h.bap(h.last('reply')!.t + 30)
  const kinds = h.events.flatMap((e) => (rulingOf(e) ? [rulingOf(e)] : []))
  assert.deepEqual(kinds, ['playful bap', 'lesson duck', 'lesson slap', 'quick slap', 'blocked', 'whiff', 'perfect duck', 'double slap'])
  for (const e of h.events) if (['tellStart', 'chewStart', 'reply', 'shield', 'struck', 'hint'].includes(e.type)) assert.equal(rulingOf(e), null, e.type)
})

test('a press: handled, ruled by its first verdict event, its clip started, the next drawn frame its first pose', () => {
  const log = new PressLog(8)
  const ev: GameEvent = { type: 'dodge', t: 1000, dodgeMs: 120, swipe: 1, reply: true }
  log.press('duck', 1000, 'warning', 50, 52)
  log.event({ type: 'swat', t: 1000, ex: 0, swipe: 1, ducked: true }, 53) // not a verdict
  log.event(ev, 53.5)
  log.clip(ev, 53.6)
  log.settle(54)
  log.drawn(60, 58)
  const [r] = log.entries()
  assert.deepEqual([r!.n, r!.verb, r!.phase, r!.ruling, r!.stamp, r!.handled, r!.ruledAt, r!.animAt, r!.poseAt, r!.poseRaf], [1, 'duck', 'warning', 'perfect duck', 50, 52, 53.5, 53.6, 60, 58])
})

test('a press the round changes nothing for (a DUCK in the reply) is ruled none and has no clip or pose', () => {
  const log = new PressLog()
  log.press('duck', 1500, 'reply', 10, 11)
  log.settle(12)
  log.drawn(20, 19)
  const [r] = log.entries()
  assert.equal(r!.ruling, 'none')
  assert.equal(r!.ruledAt, 12)
  assert.ok(Number.isNaN(r!.animAt) && Number.isNaN(r!.poseAt))
})

test('rapid presses in one frame each keep their own times; the next frame poses all of them; the ring keeps the last cap', () => {
  const log = new PressLog(3)
  for (let k = 0; k < 5; k++) {
    const e: GameEvent = { type: 'whiff', t: k, ex: 0, at: 'warning', untilT: k + 300, holdMs: 130 }
    log.press('bap', k, 'warning', k, k + 0.5)
    log.event(e, k + 0.6)
    log.clip(e, k + 0.7)
    log.settle(k + 0.8)
  }
  log.drawn(16, 15)
  const list = log.entries()
  assert.deepEqual(list.map((r) => r.n), [3, 4, 5])
  assert.ok(list.every((r) => r.poseAt === 16))
})

test('percentiles: nearest rank, NaN-safe', () => {
  assert.deepEqual(percentiles([5, 1, 3, Number.NaN, 2, 4]), { n: 5, p50: 3, p95: 5 })
  assert.equal(percentiles([]).n, 0)
})

test('the director hook is empty unless a dev build installs the log', () => {
  assert.equal(pressHook.clip, null)
})
