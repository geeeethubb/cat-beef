// Acting curves that must hold whatever the tuning: the KO launch flies ONE arc from the hood into the boxes
// (art 06) and hands off to the crash without a jump, and a strike only smears the foreleg for a few frames
// at contact (GAME.md: plausible forelegs, the reach comes from the shoulders).
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { BODY_COM, CLIPS, smear } from '../src/render/cat/actions.ts'
import { Pose } from '../src/render/cat/pose.ts'
import type { CatActor } from '../src/render/cat/actor.ts'
import { acting } from '../src/tuning.ts'

/** Just what the body clips read of an actor: its holder (world placement). */
function mockActor(): CatActor {
  const holder = new THREE.Object3D()
  holder.position.set(0.33, 0.93, 0.05)
  holder.rotation.set(0, (-70 * Math.PI) / 180, 0)
  holder.updateMatrixWorld(true)
  return { holder } as unknown as CatActor
}

/** World body centre a pose puts the cat at (root offset + root rotation, YXZ like the rig). */
function comOf(a: CatActor, p: Pose): THREE.Vector3 {
  const r = p.root
  const q = new THREE.Quaternion().setFromEuler(
    new THREE.Euler((r.pitch * Math.PI) / 180, (r.yaw * Math.PI) / 180, (r.roll * Math.PI) / 180, 'YXZ'),
  )
  return a.holder.localToWorld(BODY_COM.clone().applyQuaternion(q).add(new THREE.Vector3(r.x, r.y, r.z)))
}

describe('KO launch (art 06)', () => {
  const L = acting.launch
  const from = new THREE.Vector3(0.36, 1.17, 0.08)
  const to = new THREE.Vector3(1.47, 0.55, 0.32)
  const fly = (a: CatActor, t: number, d: Record<string, unknown>) => {
    const p = new Pose()
    CLIPS.launch.fn(p, t, a, d)
    return { p, com: comOf(a, p) }
  }

  test('one ballistic arc: leaves from the hood, a single apex, lands on the pile', () => {
    const a = mockActor()
    const d: Record<string, unknown> = { from, to, peak: L.peakM }
    const path: THREE.Vector3[] = []
    for (let t = 0; t <= L.ms + 1e-9; t += 1000 / 240) path.push(fly(a, t, d).com)
    assert.ok(path[0]!.distanceTo(from) < 1e-3, 'starts at the push-off point')
    assert.ok(fly(a, L.ms, d).com.distanceTo(to) < 1e-3, 'ends at the pile')
    let apexes = 0
    let maxStep = 0
    const flat = (v: THREE.Vector3) => Math.hypot(v.x - from.x, v.z - from.z)
    for (let i = 1; i < path.length; i++) {
      const dy0 = i > 1 ? path[i - 1]!.y - path[i - 2]!.y : 1
      const dy1 = path[i]!.y - path[i - 1]!.y
      if (dy0 > 0 && dy1 <= 0) apexes++
      assert.ok(flat(path[i]!) >= flat(path[i - 1]!) - 1e-9, 'always travelling toward the boxes')
      maxStep = Math.max(maxStep, path[i]!.distanceTo(path[i - 1]!))
    }
    assert.equal(apexes, 1, 'exactly one apex (no double arc)')
    const top = Math.max(...path.map((v) => v.y))
    assert.ok(top > from.y + 0.2, `a real arc above the hood (apex ${top.toFixed(3)})`)
    // the fastest frame (the dive into the pile) is still a sweep, not a teleport: < 4 cm per 4.2 ms step
    assert.ok(maxStep < 0.04, `max step ${maxStep.toFixed(4)} m`)
  })

  test('the tumble ends upside down and the crash starts exactly where the flight ended', () => {
    const a = mockActor()
    const end = fly(a, L.ms, { from, to, peak: L.peakM })
    assert.equal(end.p.root.pitch, L.flipDeg)
    const crash = new Pose()
    CLIPS.inBoxes.fn(crash, 0, a, { at: to.clone() })
    assert.ok(comOf(a, crash).distanceTo(end.com) < 1e-3, 'no jump at the launch → crash hand-off')
    assert.equal(crash.root.pitch, end.p.root.pitch, 'same orientation on the hand-off')
  })
})

describe('strike smear (anim-7)', () => {
  const R = acting.reach
  test('the foreleg may smear only for a few frames around contact', () => {
    const contact = 110
    let frames = 0
    let peak = 0
    for (let t = 0; t <= 650; t += 1000 / 60) {
      const k = smear(t, contact)
      assert.ok(k >= R.restMax - 1e-9 && k <= R.smearMax + 1e-9, `within [restMax, smearMax] at ${t}`)
      if (k > R.restMax + 0.01) frames++
      peak = Math.max(peak, k)
    }
    assert.ok(frames >= 1 && frames <= 4, `smeared on ${frames} frames at 60 fps`)
    assert.ok(peak > R.restMax, 'it does smear at contact')
    assert.equal(smear(0, contact), R.restMax, 'rest length on the wind-up')
    assert.equal(smear(400, contact), R.restMax, 'rest length on the retract')
  })
})
