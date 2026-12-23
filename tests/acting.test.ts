// Acting curves that must hold whatever the tuning: the KO launch flies ONE arc from the hood into the boxes
// (art 06) and hands off to the crash without a jump, a strike only smears the foreleg for a few frames at
// contact (GAME.md: plausible forelegs, the reach comes from the shoulders), hand-offs never hold a frame, the
// head proxies keep the fighters' heads apart, struck faces turn to the lens and the KO'd cat stays on the pile.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { BODY_COM, CLIPS, smear } from '../src/render/cat/actions.ts'
import { handOffStart, handOffWeight } from '../src/render/cat/curves.ts'
import { HEAD_PROXY, clearDistance, cloudGap, freeDistance, type Gap } from '../src/render/cat/headProxy.ts'
import { Pose } from '../src/render/cat/pose.ts'
import type { CatActor } from '../src/render/cat/actor.ts'
import { acting } from '../src/tuning.ts'

/** Just what the body clips read of an actor: its holder (world placement) and which side faces the lens. */
function mockActor(lensSide = 1): CatActor {
  const holder = new THREE.Object3D()
  holder.position.set(0.33, 0.93, 0.05)
  holder.rotation.set(0, (-70 * Math.PI) / 180, 0)
  holder.updateMatrixWorld(true)
  return { holder, lensSide } as unknown as CatActor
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
    // he comes down onto the pile from above (acting2-6: the head never sinks out of sight in the box)
    const top = to.clone().add(new THREE.Vector3(0, L.landLiftM, 0))
    assert.ok(fly(a, L.ms, d).com.distanceTo(top) < 1e-3, 'ends on top of the pile')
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
    const apex = Math.max(...path.map((v) => v.y))
    assert.ok(apex > from.y + 0.2, `a real arc above the hood (apex ${apex.toFixed(3)})`)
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

  test('he curls into the crash: back un-arched and chin tucked by touchdown, the pose the crash holds', () => {
    const a = mockActor()
    const d = { from, to, peak: L.peakM }
    const rx = (p: Pose, j: string) => p.j.get(j)?.rx ?? 0
    const joints = ['spine', 'chest', 'neck', 'head']
    const end = fly(a, L.ms, d).p
    const crash = new Pose()
    CLIPS.inBoxes.fn(crash, 0, a, { at: to.clone() })
    for (const j of joints) assert.ok(Math.abs(rx(end, j) - rx(crash, j)) < 1e-6, `${j} continuous on the hand-off`)
    assert.ok(rx(end, 'neck') > 15 && rx(end, 'head') > 20, 'chin tucked to the chest at touchdown')
    // the curl only starts late in the flight (the shocked face stays on Mango through the flip) and eases in
    const before = fly(a, L.tuckFrom * L.ms - 1, d).p
    assert.ok(Math.abs(rx(before, 'neck')) < 1e-6 && Math.abs(rx(before, 'spine') + 16) < 1e-6, 'no curl before tuckFrom')
    let prev = fly(a, 0, d).p
    for (let t = 1000 / 240; t <= L.ms + 1e-9; t += 1000 / 240) {
      const p = fly(a, t, d).p
      for (const j of ['neck', 'head']) {
        if (t > 150) assert.ok(Math.abs(rx(p, j) - rx(prev, j)) < 2.5, `${j} turns smoothly at ${t.toFixed(1)} ms`)
      }
      prev = p
    }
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

describe('KO crash in the open box (acting2-6)', () => {
  const L = acting.launch
  const DEG = Math.PI / 180
  /** box_1 as laid out on the street (yaw 18 deg) and the crash point on top of it. */
  const scene = () => {
    const box = new THREE.Object3D()
    box.position.set(1.611, 0, 0.725)
    box.rotation.set(0, 18 * DEG, 0)
    box.updateMatrixWorld(true)
    const at = new THREE.Vector3(1.6, 0.5, 0.7)
    const rest = box.localToWorld(new THREE.Vector3(...L.boxRest))
    const d = { at, box, boxP: box.getWorldPosition(new THREE.Vector3()), boxQ: box.getWorldQuaternion(new THREE.Quaternion()), rest }
    return { box, at, rest, d }
  }
  const crash = (a: CatActor, t: number, d: Record<string, unknown>) => {
    const p = new Pose()
    CLIPS.inBoxes.fn(p, t, a, d)
    return { p, com: comOf(a, p) }
  }

  test('starts where the flight ended, settles on the rest point on his back with the head end tipped up', () => {
    const a = mockActor()
    const { at, rest, d } = scene()
    const first = crash(a, 0, d)
    assert.ok(first.com.distanceTo(at.clone().add(new THREE.Vector3(0, L.landLiftM, 0))) < 1e-3, 'no jump at the hand-off')
    assert.equal(first.p.root.pitch, L.flipDeg, 'same orientation as the landing')
    const settled = crash(a, L.settleMs + 600, d)
    assert.ok(settled.com.distanceTo(rest) < 1e-3, `rests on the box's rest point (${settled.com.distanceTo(rest).toFixed(4)} m off)`)
    assert.ok(Math.abs(settled.p.root.pitch - (L.flipDeg + L.boxTiltDeg)) < 1e-6, 'tipped up on the rim')
    // the body centre never drops below the rest height on the way in (sunk out of sight was the bug)
    for (let t = 0; t <= L.settleMs + 600; t += 1000 / 120) {
      const c = crash(a, t, d).com
      assert.ok(c.y >= Math.min(rest.y, at.y + L.landLiftM) - 1e-6, `above the rest height at ${t.toFixed(1)} ms (${c.y.toFixed(3)})`)
    }
  })

  test('rides the box when it skids and turns', () => {
    const a = mockActor()
    const { box, rest, d } = scene()
    const local = box.worldToLocal(rest.clone())
    box.position.add(new THREE.Vector3(0.094, 0.02, 0.037))
    box.rotation.y -= 10 * DEG
    box.updateMatrixWorld(true)
    const moved = crash(a, L.settleMs + 600, d)
    const want = box.localToWorld(local.clone())
    assert.ok(moved.com.distanceTo(want) < 1e-3, `stays on the box (${moved.com.distanceTo(want).toFixed(4)} m off)`)
    assert.ok(Math.abs(moved.p.root.yaw + 10) < 1e-6, `turns with it (yaw ${moved.p.root.yaw.toFixed(3)})`)
  })

  test('the near foreleg flops out over the side and the head lolls round to the lens', () => {
    for (const lensSide of [1, -1]) {
      const a = mockActor(lensSide)
      const { p } = crash(a, L.settleMs + 600, scene().d)
      const near = lensSide === 1 ? 'L' : 'R'
      const far = lensSide === 1 ? 'R' : 'L'
      assert.ok(p.j.get(`upperarm_${near}`)!.rx > p.j.get(`upperarm_${far}`)!.rx + 100, 'near foreleg swung out of the face')
      assert.ok(Math.sign(p.j.get('head')!.ry) === lensSide && Math.sign(p.j.get('neck')!.ry) === lensSide, 'head turned to the lens side')
    }
  })
})

describe('hand-off blends (acting2-2: an input-driven clip never holds a frame)', () => {
  test('the offset weight runs from 1 to 0, never rises, and lands flat', () => {
    for (const snap of [false, true]) {
      assert.equal(handOffWeight(0, snap), 1)
      assert.equal(handOffWeight(1, snap), 0)
      assert.equal(handOffWeight(2, snap), 0)
      let prev = 1
      for (let u = 0; u <= 1 + 1e-9; u += 0.01) {
        const w = handOffWeight(u, snap)
        assert.ok(w <= prev + 1e-12, `monotone at u=${u.toFixed(2)}`)
        prev = w
      }
      const e = 1e-3
      assert.ok((handOffWeight(1 - e, snap) - handOffWeight(1, snap)) / e < 0.01, 'zero slope at the end (no jerk)')
    }
  })

  test('decay starts from the frame shown last, clamped to one long frame', () => {
    assert.equal(handOffStart(1000, 1000 - 1000 / 60), 1000 - 1000 / 60)
    assert.equal(handOffStart(1000, 400), 950, 'a long gap counts as one 50 ms frame')
    assert.equal(handOffStart(1000, 1200), 1000, 'never starts in the future')
    assert.equal(handOffStart(1000, 900, 20), 980)
  })

  test('the first frame after a snap clip starts shows the new motion at 30, 60 and 120 Hz', () => {
    // clip blends: struck/strike/growl hand-offs use acting.blendMs, hitReact 24 ms, launch 30 ms
    for (const blendMs of [acting.blendMs, 40, 24]) {
      for (const hz of [30, 60, 120]) {
        const frame = 1000 / hz
        const now = 5000
        const u = (now - handOffStart(now, now - frame)) / blendMs
        const shown = 1 - handOffWeight(u, true)
        const smooth = 1 - handOffWeight(u, false)
        // the first frame moves at least as far as a linear blend would (the old start-at-now hold showed 0)
        assert.ok(shown >= Math.min(1, frame / blendMs) - 1e-9, `${hz} Hz, ${blendMs} ms: ${(100 * shown).toFixed(1)} % shown`)
        assert.ok(shown > smooth || shown === 1, 'snap hand-offs lead the smooth ones')
      }
    }
  })
})

/** Seeded points in a ball (metres). */
function blob(n: number, cx: number, cy: number, cz: number, r: number, seed: number): Float32Array {
  let x = seed >>> 0
  const rnd = () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0
    return x / 2 ** 32
  }
  const out = new Float32Array(3 * n)
  for (let i = 0; i < n; i++) {
    let px = 0, py = 0, pz = 0
    do {
      px = 2 * rnd() - 1
      py = 2 * rnd() - 1
      pz = 2 * rnd() - 1
    } while (px * px + py * py + pz * pz > 1)
    out[3 * i] = cx + r * px
    out[3 * i + 1] = cy + r * py
    out[3 * i + 2] = cz + r * pz
  }
  return out
}

/** Brute-force smallest pair distance with cloud A moved by s along u. */
function minGap(a: Float32Array, b: Float32Array, u: readonly number[], s: number): number {
  let best = Infinity
  for (let i = 0; i < a.length; i += 3)
    for (let j = 0; j < b.length; j += 3)
      best = Math.min(best, Math.hypot(a[i]! + s * u[0]! - b[j]!, a[i + 1]! + s * u[1]! - b[j + 1]!, a[i + 2]! + s * u[2]! - b[j + 2]!))
  return best
}

describe('head proxies (acting2-1: heads never pass through each other)', () => {
  test('each fighter carries 150 bone-local points of head, jaw and ears', () => {
    for (const cat of ['mango', 'cash'] as const) {
      const P = HEAD_PROXY[cat]
      assert.deepEqual([P.head.length, P.jaw.length, P.ear_L.length, P.ear_R.length], [360, 42, 24, 24], cat)
      for (const pts of Object.values(P)) for (const c of pts) assert.ok(Number.isFinite(c) && Math.abs(c) < 150, `${cat}: ${c} mm`)
    }
  })

  test('cloudGap is the closest pair and points from B to A', () => {
    const a = blob(60, 0, 0, 0, 0.06, 1)
    const b = blob(70, 0.15, 0.02, 0, 0.06, 2)
    const g: Gap = { d: 0, nx: 0, ny: 0, nz: 0 }
    cloudGap(a, 60, b, 70, 0.2, g)
    assert.ok(Math.abs(g.d - minGap(a, b, [0, 0, 0], 0)) < 1e-6, `gap ${g.d}`)
    assert.ok(Math.abs(Math.hypot(g.nx, g.ny, g.nz) - 1) < 1e-6 && g.nx < 0, 'unit, from B toward A')
    // nothing within the cutoff: the cutoff and the centre-to-centre direction
    cloudGap(a, 60, b, 70, 0.001, g)
    assert.equal(g.d, 0.001)
    assert.ok(g.nx < -0.9, 'centres direction')
  })

  test('clearDistance is the smallest move along u that leaves every pair at least the gap apart', () => {
    const want = acting.reach.headGapM
    for (let seed = 1; seed <= 6; seed++) {
      const a = blob(50, 0.02 * Math.sin(seed), 0, 0.02 * Math.cos(seed), 0.06, 10 + seed)
      const b = blob(50, 0.09, 0.01, 0, 0.06, 20 + seed)
      const u = [-0.94, 0.1, -0.33]
      const l = Math.hypot(...u)
      const uu = u.map((c) => c / l)
      const s = clearDistance(a, 50, b, 50, uu[0]!, uu[1]!, uu[2]!, want, 0.4)
      assert.ok(minGap(a, b, uu, 0) < want && s > 0 && s < 0.4, `seed ${seed}: overlapping clouds need a move (${s})`)
      assert.ok(minGap(a, b, uu, s) >= want - 1e-6, `seed ${seed}: clear after ${s.toFixed(4)} m`)
      for (let k = 0; k < 200; k++) {
        const s2 = (s * k) / 200
        assert.ok(minGap(a, b, uu, s2) < want + 1e-6, `seed ${seed}: not clear any earlier (${s2.toFixed(4)})`)
      }
    }
    const far = blob(30, 1, 0, 0, 0.05, 3)
    const near = blob(30, 0, 0, 0, 0.05, 4)
    assert.equal(clearDistance(far, 30, near, 30, 1, 0, 0, want, 0.3), 0, 'already clear: no move')
    assert.equal(clearDistance(near, 30, near, 30, 0, 1, 0, want, 0.01), 0.01, 'capped at max')
  })

  test('freeDistance is the longest sweep along u that keeps the gap the whole way', () => {
    const want = acting.reach.headGapM
    const a = blob(50, 0, 0, 0, 0.06, 5)
    const b = blob(50, 0.3, 0.02, 0.01, 0.06, 6)
    const s = freeDistance(a, 50, b, 50, 1, 0, 0, want, 0.4)
    assert.ok(s > 0.05 && s < 0.3, `stops short of the rival (${s})`)
    for (let k = 0; k <= 200; k++) assert.ok(minGap(a, b, [1, 0, 0], (s * k) / 200) >= want - 1e-6, 'clear the whole way')
    assert.ok(minGap(a, b, [1, 0, 0], s + 1e-4) < want, 'and no further')
    assert.equal(freeDistance(a, 50, b, 50, 1, 0, 0, want, 0.05), 0.05, 'a short move is free')
    assert.equal(freeDistance(a, 50, a, 50, 1, 0, 0, want, 0.05), 0, 'already too close: no move')
  })
})

describe('struck faces (acting2-3, art 05)', () => {
  test('a slap on the left cheek snaps the head left: for Cash that turns the face to the lens', () => {
    const a = mockActor(1)
    for (const [side, sign] of [['L', 1], ['R', -1]] as const) {
      const p = new Pose()
      CLIPS.hitReact.fn(p, 40, a, { side, n: 1 })
      const h = p.j.get('head')!
      assert.ok(Math.sign(h.ry) === sign && Math.sign(h.rz) === sign, `${side}: turns and rolls toward the struck side`)
      assert.ok(h.rx < -10, 'snaps back off the paw')
    }
  })

  test('the head snaps in 40 ms and the second slap picks up from the first', () => {
    const a = mockActor(1)
    const yaw = (t: number, n: number) => {
      const p = new Pose()
      CLIPS.hitReact.fn(p, t, a, { side: 'L', n })
      return p.j.get('head')?.ry ?? 0
    }
    let peak = 0
    for (let t = 0; t <= 760; t += 5) peak = Math.max(peak, yaw(t, 1))
    assert.ok(yaw(52, 1) >= 0.999 * peak, 'full hit pose by 52 ms')
    assert.ok(yaw(20, 1) >= 0.55 * yaw(52, 1), 'already moving on the first frames')
    assert.ok(yaw(0, 2) > 0.65 * yaw(52, 1), 'the second slap does not drop the turn the first one put in')
  })

  test('the dread glance holds through the swing and lets go after the release', () => {
    for (const lensSide of [1, -1]) {
      const a = mockActor(lensSide)
      const at = (t: number, d: Record<string, unknown>) => {
        const p = new Pose()
        CLIPS.dread.fn(p, t, a, d)
        return p
      }
      const held = at(400, {})
      assert.ok(Math.sign(held.j.get('head')!.ry) === lensSide, 'head turned to the lens')
      assert.ok(held.headAim < 0.35 * 0.5 && held.eyeLimit >= 40, 'side-eye: the head to us, the eyes on the paw')
      const swing = at(560, { release: 500 })
      assert.ok(Math.abs(swing.j.get('head')!.ry) > 0.99 * Math.abs(held.j.get('head')!.ry), 'still glancing as the swing lands')
      const after = at(800, { release: 500 })
      assert.equal(after.j.size, 0, 'done after the release')
      assert.equal(after.headAim, 0.35)
    }
  })
})

describe('knock-off (acting2-7: no pops)', () => {
  test('queued before it starts it does nothing, then the paws come off the hood over a few frames', () => {
    const a = mockActor(-1)
    const early = new Pose()
    CLIPS.knockedOff.fn(early, -200, a, {})
    assert.equal(early.j.size, 0, 'no joints before the start')
    assert.deepEqual(early.plant, { pawL: 1, pawR: 1, footL: 1, footR: 1 }, 'still planted before the start')
    let prev = 1
    let maxDrop = 0
    for (let t = 0; t <= 300; t += 1000 / 240) {
      const p = new Pose()
      CLIPS.knockedOff.fn(p, t, a, {})
      maxDrop = Math.max(maxDrop, prev - p.plant.pawR)
      prev = p.plant.pawR
    }
    assert.equal(prev, 0, 'off the hood once the slide is under way')
    assert.ok(maxDrop < 0.1, `the plant lets go over several 240 Hz frames (largest step ${maxDrop.toFixed(3)})`)
  })
})

/** A fighter whose rig answers fixed world points (the bap and guard clips aim at bones and sockets). */
function rigActor(points: Record<string, THREE.Vector3>, extra: Record<string, unknown> = {}): CatActor {
  const holder = new THREE.Object3D()
  holder.updateMatrixWorld(true)
  const rig = { worldPos: (name: string, out: THREE.Vector3) => out.copy(points[name] ?? new THREE.Vector3()) }
  return { holder, lensSide: 1, rig, ...extra } as unknown as CatActor
}

describe('release to bap (concept 12)', () => {
  const C = acting.slap.contactMs
  const B = acting.bap
  // Cash a hand's reach to Mango's right: his raised paw low in front, his near cheek above it
  const guardPaw = new THREE.Vector3(0.3, 0.22, 0)
  const cheek = new THREE.Vector3(0.32, 0.34, 0.03)
  const head = new THREE.Vector3(0.36, 0.34, 0)
  const cash = rigActor({ socket_paw_L: guardPaw }, { cheek: (_s: string, out: THREE.Vector3) => out.copy(cheek), headPos: (out: THREE.Vector3) => out.copy(head) })
  // the mock socket answers one point whatever the pose: the cocked paw, beside his shoulder, where a swing starts
  const mango = () => rigActor({ scapula_R: new THREE.Vector3(0, 0.3, 0), socket_paw_R: new THREE.Vector3(0.06, 0.3, 0.08) }, { rival: cash })
  const pose = (clip: 'bap' | 'guard', a: CatActor, t: number, d: Record<string, unknown>): Pose => {
    const p = new Pose()
    CLIPS[clip].fn(p, t, a, d)
    return p
  }

  test('queued before they start, the bap and the guard do nothing', () => {
    for (const [clip, a] of [
      ['bap', mango()],
      ['guard', cash],
    ] as const) {
      const p = pose(clip, a, -120, {})
      assert.equal(p.j.size, 0, `${clip}: no joints`)
      assert.deepEqual(p.target, { L: null, R: null }, `${clip}: no paw target`)
      assert.deepEqual(p.plant, { pawL: 1, pawR: 1, footL: 1, footR: 1 }, `${clip}: still planted`)
    }
  })

  test('the cocked paw comes up off the hood over cockMs and goes back down after a let-go', () => {
    const a = mango()
    const d: Record<string, unknown> = {}
    const up = pose('bap', a, B.cockMs, d)
    assert.equal(up.target.R?.w, 1)
    assert.equal(up.plant.pawR, 0)
    d.drop = 300
    const half = pose('bap', a, 300 + B.dropMs / 2, d)
    assert.ok(half.target.R!.w > 0 && half.target.R!.w < 1, 'lowering')
    assert.equal(pose('bap', a, 300 + B.dropMs + 1, d).target.R, null, 'down and done')
  })

  test('at contact the paw is on his cheek (hit), on his raised paw (blocked) or short and low (whiff)', () => {
    const at = (mode: string, tb: number, d: Record<string, unknown> = { swing: 0, mode }) => pose('bap', mango(), tb, d)
    const hit = at('hit', C).target.R!.pos
    assert.ok(hit.distanceTo(cheek) < 0.013, `hit ${hit.distanceTo(cheek).toFixed(3)} m from the cheek`)
    const blk = at('blocked', C).target.R!.pos
    assert.ok(Math.abs(blk.distanceTo(guardPaw) - 0.022) < 1e-6, `blocked on the guard paw (${blk.distanceTo(guardPaw).toFixed(3)} m)`)
    assert.ok(blk.distanceTo(cheek) > 0.08, 'nowhere near the face')
    const wh = at('whiff', C).target.R!.pos
    assert.ok(wh.distanceTo(cheek) > 0.04 && wh.y < cheek.y - 0.03, 'short of the face and under it')
    // a block bounces the paw back off the guard; a whiff carries on through and down
    const d: Record<string, unknown> = { swing: 0, mode: 'blocked' }
    const a = mango()
    pose('bap', a, C, d)
    assert.ok(pose('bap', a, C + B.bounceMs, d).target.R!.pos.distanceTo(guardPaw) > 0.04, 'rebounds')
    const dw: Record<string, unknown> = { swing: 0, mode: 'whiff' }
    const aw = mango()
    pose('bap', aw, C, dw)
    assert.ok(pose('bap', aw, C + 120, dw).target.R!.pos.y < wh.y - 0.02, 'falls through')
  })

  test('the swing reaches contact slap.contactMs after the release and lets go of the paw by its end', () => {
    for (const mode of ['hit', 'blocked', 'whiff']) {
      const d: Record<string, unknown> = { swing: 50, mode }
      const a = mango()
      for (let t = 50; t <= 50 + C; t += 1000 / 240) pose('bap', a, t, d)
      const end = mode === 'hit' ? acting.slap.resumeMs : C + B.bounceMs + 520
      const last = pose('bap', a, 50 + end, d)
      assert.ok(!last.target.R || last.target.R.w < 1e-9, `${mode}: the paw is back on the hood at the end`)
      assert.equal(pose('bap', a, 50 + end + 1, d).target.R, null, `${mode}: done`)
    }
  })

  test('the guard paw rises over raiseMs, gives under a block and comes down after d.until', () => {
    const d: Record<string, unknown> = {}
    const up = pose('guard', cash, acting.guard.raiseMs, d)
    assert.equal(up.target.L?.w, 1)
    assert.equal(up.plant.pawL, 0)
    assert.ok(up.jawOpen > 10, 'he hisses over it')
    const held = pose('guard', cash, 400, d).target.L!.pos.clone()
    const hitD: Record<string, unknown> = { ...d, block: 380 }
    const knocked = pose('guard', cash, 400, hitD).target.L!.pos
    assert.ok(knocked.y < held.y - 0.005, 'the block knocks it down a little')
    const down: Record<string, unknown> = { ...d, until: 900 }
    const half = pose('guard', cash, 900 + acting.guard.lowerMs / 2, down).target.L!
    assert.ok(half.w > 0 && half.w < 1, 'lowering')
    assert.equal(pose('guard', cash, 900 + acting.guard.lowerMs + 1, down).target.L, null, 'down: the chew can start')
  })

  test('the cheap shot keeps the struck head snap whole and scales only the body recoil (d.body)', () => {
    const a = mockActor(-1)
    const at = (d: Record<string, unknown>) => {
      const p = new Pose()
      CLIPS.struck.fn(p, 180, a, d)
      return p
    }
    const full = at({})
    const cheap = at({ body: 0.15 })
    assert.deepEqual(cheap.j.get('head'), full.j.get('head'))
    const z = (p: Pose) => p.o.get('chest')?.z ?? 0
    assert.ok(Math.abs(z(cheap) - 0.15 * z(full)) < 1e-9 && z(full) < -0.03, `chest recoil ${z(cheap)} vs ${z(full)}`)
  })
})
