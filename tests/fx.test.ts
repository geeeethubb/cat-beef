// Impact effects (src/render/fx): the director's contact cues queue effects at their own sim times, the decorated
// audio port changes nothing the audio engine sees, and what is drawn is a pure function of the cue times and the
// shown time, whatever the update rate (live frames, 60 Hz capture seeks, 240 Hz quarter-speed captures), across a
// replay (the round re-runs in the past and the same cues come again) and in reduced motion. Faces stay readable:
// a star never covers an eye, and the layer costs two draws while it plays and none idle.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { FxQueue, fxPort, CUE_FX, type FxAudioPort, type FxKind } from '../src/render/fx/schedule.ts'
import { PathHistory } from '../src/render/fx/history.ts'
import { ImpactFx, type FxActor, type FxCast, type FxClock } from '../src/render/fx/layer.ts'
import { fx as T } from '../src/tuning.ts'

// ── a fake stage: two cats in profile facing each other (Mango left, Cash right), a portrait lens ──────────────
type V3 = readonly [number, number, number]

/** Mango's contacts in the script below: his right paw swings onto Cash's cheek over the 60 ms before each. */
const SWINGS = [1000, 1160, 1845]
const REST: V3 = [-0.19, 1.0, 0.43]
const HIT: V3 = [0.07, 1.33, 0.42]
/** Mango's right paw at show time `now`: planted, up onto the cheek in 60 ms, held through the hit pause, back. */
function pawPath(now: number): V3 {
  let e = 0
  for (const c of SWINGS) {
    const up = Math.min(1, Math.max(0, (now - (c - 60)) / 60))
    const down = Math.min(1, Math.max(0, (now - (c + 40)) / 100))
    e = Math.max(e, up * up * (3 - 2 * up) * (1 - down * down * (3 - 2 * down)))
  }
  const arc = 0.15 * Math.sin(Math.PI * e)
  return [REST[0] + (HIT[0] - REST[0]) * e, REST[1] + (HIT[1] - REST[1]) * e + arc, REST[2] + (HIT[2] - REST[2]) * e]
}

interface Scene {
  fx: ImpactFx
  camera: THREE.PerspectiveCamera
  setNow(t: number): void
}

function actor(bones: (name: string) => V3, pos: V3): FxActor {
  const holder = new THREE.Object3D()
  holder.position.set(pos[0], pos[1], pos[2])
  holder.updateMatrixWorld(true)
  return {
    holder,
    rig: {
      worldPos(name: string, out = new THREE.Vector3()): THREE.Vector3 {
        const b = bones(name)
        return out.set(b[0], b[1], b[2])
      },
    },
  }
}

function makeScene(opts: { reduced?: () => boolean } = {}): Scene {
  let now = 0
  const mango: Record<string, V3> = {
    eye_L: [-0.07, 1.36, 0.37],
    eye_R: [-0.07, 1.36, 0.43],
    socket_mouth: [-0.04, 1.31, 0.41],
    socket_cheek_R: [-0.08, 1.32, 0.46],
    head: [-0.13, 1.33, 0.4],
    pelvis: [-0.45, 1.2, 0.3],
    socket_paw_L: [-0.15, 1.0, 0.33],
    socket_paw_R: [-0.19, 1.0, 0.43],
  }
  const cash: Record<string, V3> = {
    eye_L: [0.07, 1.36, 0.43],
    eye_R: [0.07, 1.36, 0.37],
    socket_mouth: [0.04, 1.31, 0.41],
    socket_cheek_L: [0.08, 1.32, 0.46],
    head: [0.13, 1.33, 0.4],
    pelvis: [0.45, 1.2, 0.3],
    socket_paw_L: [0.19, 1.0, 0.43],
    socket_paw_R: [0.15, 1.0, 0.33],
  }
  const cast: FxCast = {
    mango: actor((n) => (n === 'socket_paw_R' ? pawPath(now) : (mango[n] ?? [0, 0, 0])), [-0.33, 0.985, 0.32]),
    cash: actor((n) => cash[n] ?? [0, 0, 0], [0.33, 0.985, 0.32]),
  }
  const camera = new THREE.PerspectiveCamera(53, 390 / 844, 0.05, 100)
  camera.position.set(0.02, 1.3, 1.45)
  camera.lookAt(0, 1.25, 0.4)
  camera.updateMatrixWorld(true)
  // stats() reads the canvas size and the program list; nothing here renders
  const renderer = { domElement: { clientWidth: 390, clientHeight: 844 }, info: { programs: [] } } as unknown as THREE.WebGLRenderer
  const fx = new ImpactFx(new THREE.Scene(), camera, cast, { texture: null, reducedMotion: opts.reduced, renderer })
  return { fx, camera, setNow: (t) => (now = t) }
}

/** The KO slow-mo map from the director: 0.32x for 260 show ms from `from`. */
function slowMo(from: number): FxClock {
  const k = 0.32
  const len = 260 / k
  return { show: (t) => (t <= from ? t : t <= from + len ? from + (t - from) * k : from + 260 + (t - from - len)) }
}
const linear: FxClock = { show: (t) => t }

/** The seed-7 attract contacts, as the director sends them (issue time, cue, sim time, params, stop of the windup). */
interface Call {
  issue: number
  cue: string
  t: number
  params?: Record<string, unknown>
  stopWindupAt?: number
}
const SCRIPT: Call[] = [
  { issue: 714, cue: 'struck', t: 714 },
  { issue: 900, cue: 'duckSwish', t: 900 },
  { issue: 940, cue: 'swipeWhoosh', t: 1000 },
  { issue: 1000, cue: 'slap', t: 1000, params: { n: 1 } },
  { issue: 1160, cue: 'slap', t: 1160, params: { n: 2 } },
  { issue: 1290, cue: 'finisherWindup', t: 1290 },
  { issue: 1760, cue: '', t: 1760, stopWindupAt: 1760 },
  { issue: 1845, cue: 'finisherSlap', t: 1845 },
  { issue: 2400, cue: 'boxCrash', t: 2400 },
]

interface Snapshot {
  /** One entry per sprite (position, size, atlas cell, colour, blend), sorted: the pool order is not part of the look. */
  sprites: string[]
  ribbons: number[]
  draws: number
}

function snapshot(fx: ImpactFx): Snapshot {
  const g = fx.sprites.mesh.geometry as THREE.InstancedBufferGeometry
  const n = fx.sprites.mesh.visible ? g.instanceCount : 0
  const attrs = ['iPos', 'iSize', 'iUv', 'iColor', 'iOver'].map((name) => g.getAttribute(name) as THREE.InstancedBufferAttribute)
  const sprites: string[] = []
  for (let i = 0; i < n; i++) {
    const v: number[] = []
    for (const a of attrs) for (let c = 0; c < a.itemSize; c++) v.push(Math.round((a.array[i * a.itemSize + c] as number) * 1e5) / 1e5)
    sprites.push(v.join(','))
  }
  sprites.sort()
  const rg = fx.ribbons.mesh.geometry
  const ribbons: number[] = []
  if (fx.ribbons.mesh.visible) {
    const verts = (rg.drawRange.count / ((fx.ribbons.points - 1) * 6)) * fx.ribbons.points * 2
    for (const name of ['position', 'aSide', 'aColor']) {
      const a = rg.getAttribute(name) as THREE.BufferAttribute
      for (let i = 0; i < verts * a.itemSize; i++) ribbons.push(Math.round((a.array[i] as number) * 1e4) / 1e4)
    }
  }
  return { sprites, ribbons, draws: (fx.sprites.mesh.visible ? 1 : 0) + (fx.ribbons.mesh.visible ? 1 : 0) }
}

/**
 * Run the script through the layer on an update grid (`times`, ascending), sending each call at the first update at
 * or after its issue time (as the director's timed queue does), and snapshot at the `at` times.
 */
function run(s: Scene, times: number[], at: Set<number>, clock: FxClock = linear, script = SCRIPT): Map<number, Snapshot> {
  const port = s.fx.port(null)
  let windup: unknown = null
  let k = 0
  const out = new Map<number, Snapshot>()
  for (const t of times) {
    s.setNow(clock.show(t))
    while (k < script.length && script[k]!.issue <= t) {
      const c = script[k++]!
      if (c.stopWindupAt !== undefined) port.stop?.(windup, c.stopWindupAt)
      else {
        const h = port.play(c.cue, c.t, c.params)
        if (c.cue === 'finisherWindup') windup = h
      }
    }
    s.fx.update(t, clock)
    if (at.has(t)) out.set(t, snapshot(s.fx))
  }
  return out
}

const grid = (from: number, to: number, step: number): number[] => {
  const ts: number[] = []
  for (let k = 0; from + k * step <= to + 1e-9; k++) ts.push(from + k * step)
  return ts
}

// ── the queue ─────────────────────────────────────────────────────────────────────────────────────────────────────
describe('FxQueue', () => {
  test('drains in sim-time order, ties in arrival order, and only what is due', () => {
    const q = new FxQueue()
    q.push('counter', 500, 1)
    q.push('swipe', 300)
    q.push('duck', 300)
    q.push('struck', 100)
    q.push('boxes', Number.NaN)
    assert.equal(q.size, 4)
    const seen: Array<[FxKind, number]> = []
    assert.equal(
      q.drain(300, (e) => seen.push([e.kind, e.t])),
      3,
    )
    assert.deepEqual(seen, [
      ['struck', 100],
      ['swipe', 300],
      ['duck', 300],
    ])
    assert.equal(q.peek(), 500)
    assert.equal(
      q.drain(499.9, () => assert.fail('nothing is due')),
      0,
    )
    q.drain(500, (e) => assert.equal(e.n, 1))
    assert.equal(q.size, 0)
    assert.equal(q.peek(), Infinity)
  })

  test('dropAfter forgets a future that will not happen', () => {
    const q = new FxQueue()
    q.push('counter', 100)
    q.push('counter', 200)
    q.push('boxes', 900)
    assert.equal(q.dropAfter(200), 1)
    assert.deepEqual(
      (() => {
        const ts: number[] = []
        q.drain(Infinity, (e) => ts.push(e.t))
        return ts
      })(),
      [100, 200],
    )
  })
})

// ── the decorated audio port ────────────────────────────────────────────────────────────────────────────────────
describe('fxPort', () => {
  /** A recording inner port; the windup voice is `windupVoice` (null: a locked or muted engine). */
  function recorder(windupVoice: unknown, full = true): { port: FxAudioPort; calls: unknown[][] } {
    const calls: unknown[][] = []
    const port: FxAudioPort = {
      play: (cue, at, params) => {
        calls.push(['play', cue, at, params])
        return cue === 'finisherWindup' ? windupVoice : { voice: cue }
      },
      stop: (h, at) => void calls.push(['stop', h, at]),
    }
    if (full) {
      port.duckAmbience = (at, db, ms) => void calls.push(['duck', at, db, ms])
      port.tell = (at, hold, db) => void calls.push(['tell', at, hold, db])
      port.stopAll = (at) => void calls.push(['stopAll', at])
    }
    return { port, calls }
  }

  test('every call reaches the inner port unchanged, contact cues also queue their effect', () => {
    const { port: inner, calls } = recorder({ voice: 'windup' })
    const queued: Array<[FxKind, number, number]> = []
    const p = fxPort(inner, { cue: (k, t, n) => queued.push([k, t, n]) })
    const params = { n: 2 }
    const h = p.play('slap', 640, params)
    assert.deepEqual(h, { voice: 'slap' })
    p.play('chewStart', 10)
    p.play('cashReact', 750, { variant: 'mrrow' })
    p.stop?.(h, 700)
    p.duckAmbience?.(1, -6, 200)
    p.tell?.(2, 300, -3)
    p.stopAll?.(3)
    assert.deepEqual(calls, [
      ['play', 'slap', 640, params],
      ['play', 'chewStart', 10, undefined],
      ['play', 'cashReact', 750, { variant: 'mrrow' }],
      ['stop', h, 700],
      ['duck', 1, -6, 200],
      ['tell', 2, 300, -3],
      ['stopAll', 3],
    ])
    assert.strictEqual(calls[0]![3], params, 'the same params object')
    assert.deepEqual(queued, [['counter', 640, 2]])
  })

  test('each mapped cue queues its effect kind at the cue time', () => {
    const queued: Array<[FxKind, number]> = []
    const p = fxPort(null, { cue: (k, t) => queued.push([k, t]) })
    let t = 0
    for (const cue of Object.keys(CUE_FX)) p.play(cue, (t += 10))
    assert.deepEqual(
      queued,
      Object.values(CUE_FX).map((k, i) => [k, (i + 1) * 10]),
    )
  })

  test("the V2 clack cue gets the blocked puff; classic's blocked bap gets nothing, whatever its params", () => {
    const queued: Array<[FxKind, number]> = []
    const p = fxPort(null, { cue: (k, t) => queued.push([k, t]) })
    p.play('bapBlocked', 100)
    p.play('bapBlocked', 200, { clack: true })
    p.play('clack', 300)
    p.play('catGrumble', 360, { who: 'mango' })
    assert.deepEqual(queued, [['blocked', 300]])
  })

  test('the windup stop marks the release; a token stands in for a missing voice and is never forwarded', () => {
    for (const voice of [null, undefined, { voice: 'windup' }]) {
      const { port: inner, calls } = recorder(voice)
      const queued: Array<[FxKind, number]> = []
      const p = fxPort(inner, { cue: (k, t) => queued.push([k, t]) })
      const h = p.play('finisherWindup', 6770)
      assert.ok(h, 'a handle the director can stop')
      if (voice) assert.strictEqual(h, voice)
      p.stop?.(h, 7240)
      p.stop?.(h, 7300)
      assert.deepEqual(queued, [
        ['windup', 6770],
        ['release', 7240],
      ])
      const stops = calls.filter((c) => c[0] === 'stop')
      if (voice) assert.deepEqual(stops, [
        ['stop', voice, 7240],
        ['stop', voice, 7300],
      ])
      else assert.deepEqual(stops, [], 'the token never reaches the engine')
    }
    // no inner port at all (the anim lab)
    const queued: FxKind[] = []
    const p = fxPort(null, { cue: (k) => queued.push(k) })
    assert.equal(p.play('slap', 1), null)
    p.stop?.(p.play('finisherWindup', 2), 3)
    assert.deepEqual(queued, ['counter', 'windup', 'release'])
  })

  test('optional methods exist only when the inner port has them (the director picks its fallbacks the same way)', () => {
    const bare = fxPort(recorder(null, false).port, { cue: () => {} })
    assert.equal(bare.duckAmbience, undefined)
    assert.equal(bare.tell, undefined)
    assert.equal(bare.stopAll, undefined)
    const full = fxPort(recorder(null, true).port, { cue: () => {} })
    assert.equal(typeof full.duckAmbience, 'function')
    assert.equal(typeof full.tell, 'function')
    assert.equal(typeof full.stopAll, 'function')
  })
})

// ── paths ─────────────────────────────────────────────────────────────────────────────────────────────────────────
describe('PathHistory', () => {
  test('interpolates through its samples whatever the sample rate, and reports the speed', () => {
    const fine = new PathHistory(400)
    const coarse = new PathHistory(400)
    const f = (t: number): number => 0.002 * t
    for (let t = 0; t <= 400; t += 4) fine.push(t, f(t), 1, 0)
    for (let t = 0; t <= 400; t += 16) coarse.push(t, f(t), 1, 0)
    const a = { x: 0, y: 0, z: 0 }
    const b = { x: 0, y: 0, z: 0 }
    for (const t of [40, 99, 250.5, 360]) {
      fine.sample(t, a)
      coarse.sample(t, b)
      assert.ok(Math.abs(a.x - f(t)) < 1e-6 && Math.abs(b.x - f(t)) < 1e-6, `linear motion at ${t}`)
    }
    assert.ok(Math.abs(fine.speedAt(200) - 2) < 1e-3, `2 m/s (${fine.speedAt(200)})`)
    fine.push(400, 9, 9, 9)
    fine.sample(400, a)
    assert.ok(Math.abs(a.x - f(400)) < 1e-6, 'a repeated frame is ignored')
  })
})

// ── the layer ─────────────────────────────────────────────────────────────────────────────────────────────────────
describe('ImpactFx', () => {
  /** Times every grid below lands on (multiples of 32 ms), through each contact and the box landing. */
  const checks = new Set([736, 768, 928, 1024, 1056, 1088, 1184, 1216, 1248, 1824, 1856, 1888, 2016, 2112, 2432, 2560, 2816])
  const simOf = (from: number) => (st: number): number => (st <= from ? st : st <= from + 260 ? from + (st - from) / 0.32 : from + 260 / 0.32 + (st - from - 260))

  test('nothing is drawn idle, at most two draws while effects play, none again after the last ends', () => {
    const s = makeScene()
    const times = grid(0, 4000, 16)
    const snaps = run(s, times, new Set(times))
    assert.equal(snaps.get(0)!.draws, 0)
    assert.equal(snaps.get(704)!.draws, 0, 'before the first contact')
    let max = 0
    for (const v of snaps.values()) max = Math.max(max, v.draws)
    assert.equal(max, 2)
    assert.ok(snaps.get(720)!.draws >= 1, 'the strike on Mango shows')
    assert.equal(snaps.get(4000)!.draws, 0, 'every effect ends')
    const st = s.fx.stats()
    assert.equal(st.effects + st.trails + st.sprites + st.ribbons, 0)
    assert.equal(st.spawned, 9, 'struck, duck, swipe, two counters, windup, release, finisher, boxes')
  })

  test('the same shown time draws the same effects at 30, 60 and 240 Hz', () => {
    const a = run(makeScene(), grid(0, 3000, 32), checks)
    const b = run(makeScene(), grid(0, 3000, 16), checks)
    const c = run(makeScene(), grid(0, 3000, 4), checks)
    for (const t of checks) {
      const sa = a.get(t)!
      assert.ok(sa.sprites.length > 0 || sa.ribbons.length > 0, `something shows at ${t}`)
      assert.deepEqual(b.get(t)!.sprites, sa.sprites, `60 Hz sprites at ${t}`)
      assert.deepEqual(c.get(t)!.sprites, sa.sprites, `240 Hz sprites at ${t}`)
    }
    // trails are read back from the recorded paw path: the same strokes at any rate (the path itself is resampled)
    for (const t of [1024, 1184, 1824, 1856]) {
      assert.ok(a.get(t)!.ribbons.length > 0, `a trail shows at ${t}`)
      assert.equal(c.get(t)!.ribbons.length, a.get(t)!.ribbons.length, `as many strokes at ${t}`)
    }
  })

  test('a seek straight past a contact, or in chunks, draws what every frame would have drawn', () => {
    const slap = SCRIPT.filter((c) => c.cue === 'slap' && c.t === 1000)
    const frames = run(makeScene(), grid(0, 1032, 4), new Set([1032]), linear, slap)
    const jump = run(makeScene(), [0, 1032], new Set([1032]), linear, slap)
    const chunks = run(makeScene(), [0, 990, 1004, 1012, 1020, 1032], new Set([1032]), linear, slap)
    assert.ok(frames.get(1032)!.sprites.length > 0)
    assert.deepEqual(jump.get(1032)!.sprites, frames.get(1032)!.sprites)
    assert.deepEqual(chunks.get(1032)!.sprites, frames.get(1032)!.sprites)
    const s = makeScene()
    run(s, [0, 1032], new Set(), linear, slap)
    assert.ok(s.fx.stats().stars.some((x) => x.kind === 'counter' && x.n === 1 && x.age === 32), 'counter 1 star, 32 ms old')
  })

  test('the instant replay: the round re-runs in the past, the screen clears, the same cues draw the same effects', () => {
    const s = makeScene()
    const first = run(s, grid(0, 3000, 16), checks)
    // the result screen; a cue for that timeline's future is still queued when the replay restarts the round at 608
    s.fx.update(3500, linear)
    s.fx.port(null).play('boxCrash', 3600)
    assert.equal(s.fx.queue.size, 1)
    const again = run(s, grid(608, 3000, 16), checks)
    for (const t of checks) {
      assert.deepEqual(again.get(t)!.sprites, first.get(t)!.sprites, `replay sprites at ${t}`)
      assert.deepEqual(again.get(t)!.ribbons, first.get(t)!.ribbons, `replay ribbons at ${t}`)
    }
    assert.equal(s.fx.queue.size, 0, 'the stale cue was dropped, not drawn in the replay')
    assert.equal(s.fx.stats().spawned, 18)
  })

  test('effects age in show time: the KO slow-mo stretches them in sim time', () => {
    const contact = 1845
    const from = contact + 55
    const clock = slowMo(from)
    const s = makeScene()
    run(s, grid(0, contact + 8, 4), new Set(), clock)
    const sparks = (sim: number): number => {
      s.fx.update(sim, clock)
      return s.fx.stats().drawn.sparks
    }
    const young = simOf(from)(contact + T.sparks.lifeMs[0] - 10)
    assert.ok(young - contact > 2 * (T.sparks.lifeMs[0] - 10), 'the slow-mo stretches their life in sim time')
    assert.ok(sparks(young) > T.sparks.count / 2, 'still flying that late in sim time')
    assert.equal(sparks(simOf(from)(contact + T.sparks.lifeMs[1] + 5)), 0, 'all gone once their show-time life is over')
    // without the slow-mo the same sim time is past every spark's life
    const plain = makeScene()
    run(plain, grid(0, contact + 8, 4), new Set())
    plain.fx.update(young, linear)
    assert.equal(plain.fx.stats().drawn.sparks, 0)
  })

  test('reduced motion: no flash over a face, fewer sparks, smaller stars', () => {
    const at = (reduced: boolean, t: number) => {
      const s = makeScene({ reduced: () => reduced })
      run(s, grid(0, t, 4), new Set())
      return s.fx.stats()
    }
    // counter 2 lands at 1160: full motion flashes the cheek, reduced motion only bursts the star
    assert.equal(at(false, 1164).drawn.flashes, 1)
    assert.equal(at(true, 1164).drawn.flashes, 0)
    // the BIG SLAP at 1845: the gold flash, then 18 sparks once they have flown off the faces; against no flash and 7
    assert.equal(at(false, 1856).drawn.flashes, 1)
    assert.equal(at(true, 1856).drawn.flashes, 0)
    const full = at(false, 1960)
    const calm = at(true, 1960)
    assert.ok(calm.drawn.sparks < full.drawn.sparks * 0.5 && calm.drawn.sparks > 0, `fewer sparks (${calm.drawn.sparks} vs ${full.drawn.sparks})`)
    // the biggest each star gets
    const biggest = (reduced: boolean): number => {
      const s = makeScene({ reduced: () => reduced })
      const port = s.fx.port(null)
      let r = 0
      for (const t of grid(0, 1150, 4)) {
        s.setNow(t)
        if (t === 1000) port.play('slap', 1000, { n: 1 })
        s.fx.update(t, linear)
        for (const st of s.fx.stats().stars) r = Math.max(r, st.r)
      }
      return r
    }
    assert.ok(biggest(true) < biggest(false) * 0.85, `smaller star (${biggest(true)} vs ${biggest(false)} px)`)
  })

  test('a windup stopped with no contact or whiff after it (a cancelled hold that expired) leaves no smear running', () => {
    // the finisher window expires after the press was cancelled: the windup voice stops, no slap and no whiff follow
    const script = SCRIPT.filter((c) => c.cue !== 'finisherSlap' && c.cue !== 'boxCrash')
    const s = makeScene()
    const snaps = run(s, grid(0, 2600, 4), new Set([1856, 2300]), linear, script)
    assert.equal(snaps.get(2300)!.ribbons.length, 0, 'nothing drawn long after')
    assert.equal(s.fx.stats().trails, 0, 'the swing trail closed on its own')
    // the same windup confirmed by its contact draws the smear through the hit
    const hit = run(makeScene(), grid(0, 1900, 4), new Set([1856]))
    assert.ok(hit.get(1856)!.ribbons.length > 0)
  })

  test('motion lines stay short on screen however fast the paw crosses the lens', () => {
    const s = makeScene()
    const times = grid(0, 1220, 4)
    const at = new Set(times.filter((t) => (t >= 980 && t <= 1012) || (t >= 1140 && t <= 1172)))
    const snaps = run(s, times, at)
    const P = s.fx.ribbons.points
    const v = new THREE.Vector3()
    let longest = 0
    for (const [t, snap] of snaps) {
      if (snap.ribbons.length === 0) continue
      // the snapshot holds position (xyz), aSide (sign, half width, offset, style), aColor (rgba) per vertex
      const verts = snap.ribbons.length / 11
      const side = verts * 3
      for (let r = 0; r < verts / (2 * P); r++) {
        const style = snap.ribbons[side + (r * P * 2) * 4 + 3]!
        if (style !== 0) continue
        let len = 0
        let px = 0
        let py = 0
        for (let k = 0; k < P; k++) {
          const i = (r * P + k) * 2 * 3
          v.set(snap.ribbons[i]!, snap.ribbons[i + 1]!, snap.ribbons[i + 2]!).project(s.camera)
          // frame widths: x across the width, y up
          const x = v.x / 2
          const y = v.y / 2 / s.camera.aspect
          if (k > 0) len += Math.hypot(x - px, y - py)
          px = x
          py = y
        }
        assert.ok(len <= T.lines.mango.maxFrac * 1.08, `a counter arc ${len.toFixed(3)} frame widths long at ${t}`)
        longest = Math.max(longest, len)
      }
    }
    // the swing crosses most of the frame in 60 ms: without the cap the 40 ms arc would be far longer
    assert.ok(longest > T.lines.mango.maxFrac * 0.8, `the cap is what holds it (${longest.toFixed(3)})`)
  })

  test('a star never covers an eye: placed clear of all four, the second counter bigger than the first', () => {
    const s = makeScene()
    const port = s.fx.port(null)
    let k = 0
    const seen = new Map<number, number>()
    for (const t of grid(0, 1400, 4)) {
      s.setNow(t)
      while (k < SCRIPT.length && SCRIPT[k]!.issue <= t) {
        const c = SCRIPT[k++]!
        if (c.cue) port.play(c.cue, c.t, c.params)
      }
      s.fx.update(t, linear)
      for (const star of s.fx.stats().stars) {
        assert.ok(star.clear >= 0 || star.alpha <= 0.05, `${star.kind} ${star.n} at age ${star.age}: an eye is inside the star (${star.clear} px)`)
        assert.equal(star.alpha, T.star.opacity[Math.min(3, Math.floor(star.age / T.star.frameMs))], 'drawn whole while the faces hold still')
        if (star.kind === 'counter') seen.set(star.n, Math.max(seen.get(star.n) ?? 0, star.r))
      }
    }
    assert.ok((seen.get(2) ?? 0) > (seen.get(1) ?? Infinity), `counter 2 (${seen.get(2)} px) bigger than counter 1 (${seen.get(1)} px)`)
    // about 12-15% of a 390 px frame at its main drawing
    const d1 = seen.get(1)! * 2
    assert.ok(d1 > 0.1 * 390 && d1 < 0.17 * 390, `counter 1 star ${d1} px across`)
  })
})
