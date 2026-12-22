// The KO lens aims at Cash in flight: the live aim must land where asked, dolly only along the allowed axes, and
// give the same framing however often it is sampled (fixed anchor), so replays and frame rates agree.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { applyFollow, type ActiveFollow } from '../src/render/follow.ts'

const shotAt = () => ({ pos: new THREE.Vector3(0, 1, 2), target: new THREE.Vector3(0, 1, 0) })
const close = (a: THREE.Vector3, b: THREE.Vector3, eps = 1e-9) => assert.ok(a.distanceTo(b) < eps, `${a.toArray()} vs ${b.toArray()}`)

test('full aim looks straight at the point plus offset; half aim leans halfway', () => {
  const p = new THREE.Vector3(1, 1.5, 0.5)
  const s = shotAt()
  applyFollow(s, { point: () => p, aim: 1, offset: new THREE.Vector3(0, -0.04, 0), start: 0, origin: null }, 10)
  close(s.target, new THREE.Vector3(1, 1.46, 0.5))
  close(s.pos, new THREE.Vector3(0, 1, 2))
  const h = shotAt()
  applyFollow(h, { point: () => p, aim: 0.5, start: 0, origin: null }, 10)
  close(h.target, new THREE.Vector3(0.5, 1.25, 0.25))
})

test('per-axis dolly copies the sideways travel but never drops the lens', () => {
  let p = new THREE.Vector3(0.3, 1.3, 0.3)
  const f: ActiveFollow = { point: () => p, aim: 1, dolly: new THREE.Vector3(0.6, 0, 0.2), anchor: p.clone(), start: 0, origin: null }
  p = new THREE.Vector3(1.3, 0.7, 0.8)
  const s = shotAt()
  applyFollow(s, f, 100)
  close(s.pos, new THREE.Vector3(0.6, 1, 2.1))
})

test('a fixed anchor gives the same framing whenever the follow is first sampled', () => {
  const path = (t: number) => new THREE.Vector3(t / 100, 1.3 - t / 400, 0.3)
  const anchor = path(0)
  const run = (times: number[]) => {
    let now = 0
    const f: ActiveFollow = { point: () => path(now), aim: 1, dolly: 0.5, anchor, ms: 90, start: 0, origin: null }
    let s = shotAt()
    for (const t of times) {
      now = t
      s = shotAt()
      applyFollow(s, f, t)
    }
    return s
  }
  const a = run([16, 33, 50, 66, 83, 100, 116, 133])
  const b = run([133])
  close(a.pos, b.pos)
  close(a.target, b.target)
})

test('the blend-in starts from the shot and reaches the point after ms', () => {
  const p = new THREE.Vector3(2, 1, 0)
  const at = (t: number) => {
    const s = shotAt()
    applyFollow(s, { point: () => p, aim: 1, ms: 200, start: 1000, origin: null }, t)
    return s.target
  }
  close(at(1000), new THREE.Vector3(0, 1, 0))
  close(at(1200), p)
  const mid = at(1100)
  assert.ok(mid.x > 0.5 && mid.x < 1.5)
})
