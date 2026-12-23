// The ending's hood contact (ART.md "Hood contact • P0"): the heightfield baked from hood triangles and the contact
// solve that rests a skinned body on it (src/render/ending/hood.ts, src/render/ending/contact.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { bakeHoodField, buildTopIndex, hoodGap, hoodHeight, hoodExtent, topAt } from '../src/render/ending/hood.ts'
import { GROUP_NAMES, groupGaps, minGap, restLift, samplerFor, shellGaps } from '../src/render/ending/contact.ts'

/** A grid sheet y = f(x, z) over [x0, x1] x [z0, z1], n x n quads, as positions + index. */
function sheet(f: (x: number, z: number) => number, x0: number, x1: number, z0: number, z1: number, n = 20): { pos: Float32Array; index: Uint32Array } {
  const pos = new Float32Array((n + 1) * (n + 1) * 3)
  const index: number[] = []
  for (let j = 0; j <= n; j++)
    for (let i = 0; i <= n; i++) {
      const x = x0 + ((x1 - x0) * i) / n
      const z = z0 + ((z1 - z0) * j) / n
      pos.set([x, f(x, z), z], (j * (n + 1) + i) * 3)
    }
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i
      index.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2)
    }
  return { pos, index: Uint32Array.from(index) }
}

// a hood-like sheet: sloping front to rear plus a crown across
const hoodY = (x: number, z: number): number => 0.93 + 0.07 * ((1.22 - z) / 1.52) + 0.03 * (1 - (x / 0.8) ** 2)

test('the heightfield follows the baked sheet inside the footprint and is NaN outside it', () => {
  const { pos, index } = sheet(hoodY, -0.8, 0.8, -0.3, 1.22, 40)
  const f = bakeHoodField(pos, index, null, 0.01)
  for (const [x, z] of [[0, 0], [-0.33, 0.32], [0.5, -0.2], [0.79, 1.2], [-0.6, 0.9]] as const) {
    const h = hoodHeight(f, x, z)
    // linear facets over a parabola: within a millimetre at this tessellation
    assert.ok(Math.abs(h - hoodY(x, z)) < 0.001, `height at ${x},${z}: ${h} vs ${hoodY(x, z)}`)
  }
  assert.ok(Number.isNaN(hoodHeight(f, 0.95, 0)), 'past the side edge')
  assert.ok(Number.isNaN(hoodHeight(f, 0, -0.5)), 'behind the rear edge')
  assert.ok(Number.isNaN(hoodHeight(f, 0, 3)), 'far outside the grid')
  assert.ok(Number.isNaN(hoodGap(f, 1.2, 1, 0)))
  const e = hoodExtent(f)
  assert.ok(Math.abs(e.xMin + 0.8) < 0.011 && Math.abs(e.xMax - 0.8) < 0.011)
  assert.ok(Math.abs(e.zMin + 0.3) < 0.011 && Math.abs(e.zMax - 1.22) < 0.011)
})

test('the bake keeps the top skin and applies the mesh-to-car transform', () => {
  const low = sheet(() => 0.5, -0.5, 0.5, -0.5, 0.5, 4)
  const high = sheet(() => 0.6, -0.2, 0.2, -0.2, 0.2, 4)
  const pos = new Float32Array([...low.pos, ...high.pos])
  const off = low.pos.length / 3
  const index = Uint32Array.from([...low.index, ...Array.from(high.index, (i) => i + off)])
  // mesh space -> car space: up 0.3, back 0.86 (the sedan's hood node sits like this under car_body)
  const m = new THREE.Matrix4().makeTranslation(0, -0.305, 0.86)
  const f = bakeHoodField(pos, index, m.elements, 0.01)
  assert.ok(Math.abs(hoodHeight(f, 0, 0.86) - (0.6 - 0.305)) < 1e-6, 'the raised sheet wins where both exist')
  assert.ok(Math.abs(hoodHeight(f, 0.4, 0.86) - (0.5 - 0.305)) < 1e-6, 'the lower sheet alone further out')
  assert.ok(Number.isNaN(hoodHeight(f, 0, 0)), 'the transform moved the footprint')
})

test('an edge-on (vertical) face has no top: it adds nothing to the field', () => {
  const pos = new Float32Array([0, 0, 0, 0, 1, 0, 0, 0, 1])
  const f = bakeHoodField(pos, null, null, 0.01)
  let any = false
  for (const v of f.h) if (!Number.isNaN(v)) any = true
  assert.equal(any, false)
})

/** A two-bone skinned strip: four "paw" vertices on paw_L, four "rump" vertices on pelvis. */
function skinnedCat(): { holder: THREE.Group; mesh: THREE.SkinnedMesh; paw: THREE.Bone } {
  const pelvis = new THREE.Bone()
  pelvis.name = 'pelvis'
  pelvis.position.set(0, 0.2, 0)
  const paw = new THREE.Bone()
  paw.name = 'paw_L'
  paw.position.set(0.1, -0.15, 0.1)
  pelvis.add(paw)
  const g = new THREE.BufferGeometry()
  // rest positions in model space: the paw sole at y = 0.02, the rump at y = 0.15
  const P = [
    [0.08, 0.02, 0.08], [0.12, 0.02, 0.08], [0.08, 0.02, 0.12], [0.12, 0.02, 0.12],
    [-0.05, 0.15, -0.05], [0.05, 0.15, -0.05], [-0.05, 0.15, 0.05], [0.05, 0.15, 0.05],
  ]
  g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(P.flat()), 3))
  g.setAttribute('skinIndex', new THREE.BufferAttribute(Uint16Array.from(P.flatMap((_, i) => [i < 4 ? 1 : 0, 0, 0, 0])), 4))
  g.setAttribute('skinWeight', new THREE.BufferAttribute(Float32Array.from(P.flatMap(() => [1, 0, 0, 0])), 4))
  const mesh = new THREE.SkinnedMesh(g, new THREE.MeshBasicMaterial())
  mesh.name = 'body'
  mesh.add(pelvis)
  const holder = new THREE.Group()
  holder.add(mesh)
  holder.updateMatrixWorld(true)
  mesh.bind(new THREE.Skeleton([pelvis, paw]))
  return { holder, mesh, paw }
}

test('the contact solve lifts a sunk body to the clearance and ignores what is off the hood', () => {
  const flat = sheet(() => 0.5, -0.8, 0.8, -0.3, 1.2, 8)
  const field = bakeHoodField(flat.pos, flat.index, null, 0.01)
  const toCar = new THREE.Matrix4() // the car frame is the world frame here
  const { holder, mesh, paw } = skinnedCat()
  const s = samplerFor(mesh)
  assert.equal(s.group[0], GROUP_NAMES.indexOf('pawL'))
  assert.equal(s.group[4], GROUP_NAMES.indexOf('rump'))
  // standing on the sheet, then posed: the paw bone pushed 1 cm through the metal
  holder.position.set(0, 0.5, 0)
  paw.position.y -= 0.03
  holder.updateMatrixWorld(true)
  let g = groupGaps(s, field, toCar)
  assert.ok(Math.abs(minGap(g, ['pawL']) - -0.01) < 1e-6, `paw gap ${minGap(g, ['pawL'])}`)
  assert.ok(Math.abs(minGap(g, ['rump']) - 0.15) < 1e-6)
  const lift = restLift(g, 0.002)
  assert.ok(Math.abs(lift - 0.012) < 1e-6)
  holder.position.y += lift
  // moved without a render: updateWorldMatrix (not updateMatrixWorld) leaves the bind inverse stale; the sampler copes
  holder.updateWorldMatrix(true, true)
  g = groupGaps(s, field, toCar)
  assert.ok(Math.abs(minGap(g) - 0.002) < 1e-6, `after the fit ${minGap(g)}`)
  // a body hidden outside the footprint is not measured against thin air
  holder.position.set(2, 0.2, 0)
  holder.updateWorldMatrix(true, true)
  g = groupGaps(s, field, toCar)
  assert.ok(Number.isNaN(minGap(g)))
  assert.equal(restLift(g, 0.002), 0)
})

test('the car bounce moves the hood frame: a body riding the same spring keeps its gap', () => {
  const flat = sheet(() => 0.5, -0.8, 0.8, -0.3, 1.2, 8)
  const field = bakeHoodField(flat.pos, flat.index, null, 0.01)
  const car = new THREE.Group()
  const { holder, mesh } = skinnedCat()
  const s = samplerFor(mesh)
  holder.position.set(0, 0.5, 0)
  const at = (by: number): number => {
    car.position.y = by
    holder.position.y = 0.5 + by
    car.updateMatrixWorld(true)
    holder.updateWorldMatrix(true, true)
    return minGap(groupGaps(s, field, new THREE.Matrix4().copy(car.matrixWorld).invert()))
  }
  const rest = at(0)
  for (const by of [-0.011, -0.006, 0.004]) assert.ok(Math.abs(at(by) - rest) < 1e-9, `gap at bounce ${by}`)
  // applied twice (the body moves, the hood does not): the gap changes by the travel
  car.position.y = 0
  car.updateMatrixWorld(true)
  holder.position.y = 0.5 - 0.011
  holder.updateWorldMatrix(true, true)
  assert.ok(Math.abs(minGap(groupGaps(s, field, new THREE.Matrix4())) - (rest - 0.011)) < 1e-9)
})

test('the shell check sees past the hood: a rump sunk into the windshield is caught, and the hood field misses it', () => {
  // the hood (flat, 0.5 m up) and behind it a windshield rising from its rear edge (z -0.3) to 0.9 m at z -0.9
  const hood = sheet(() => 0.5, -0.8, 0.8, -0.3, 1.2, 8)
  const glass = sheet((_x, z) => 0.5 + ((-0.3 - z) / 0.6) * 0.4, -0.6, 0.6, -0.9, -0.3, 6)
  const ix = buildTopIndex([
    { name: 'hood_surface', pos: hood.pos, index: hood.index, toLocal: null },
    { name: 'sedan_glass', pos: glass.pos, index: glass.index, toLocal: null },
  ])
  const onHood = topAt(ix, 0.1, 0.4)
  assert.ok(onHood && Math.abs(onHood.y - 0.5) < 1e-6 && ix.parts[onHood.part] === 'hood_surface', `hood ${onHood?.y}`)
  const onGlass = topAt(ix, 0, -0.6)
  assert.ok(onGlass && Math.abs(onGlass.y - 0.7) < 1e-6 && ix.parts[onGlass.part] === 'sedan_glass', `glass ${onGlass?.y}`)
  assert.equal(topAt(ix, 3, 0), null, 'no car there')
  // a body over the glass, clear of it, then lowered into it
  const field = bakeHoodField(hood.pos, hood.index, null, 0.01)
  const { holder, mesh } = skinnedCat()
  holder.position.set(0, 0.8, -0.6)
  holder.updateWorldMatrix(true, true)
  const s = samplerFor(mesh)
  const toCar = new THREE.Matrix4()
  const r = shellGaps(s, ix, toCar)
  assert.ok(r.min > 0.1 && r.under2mm === 0, `clear: lowest ${r.min}`)
  holder.position.set(0, 0.5, -0.6)
  holder.updateWorldMatrix(true, true)
  const sunk = shellGaps(s, ix, toCar)
  assert.ok(sunk.min < -0.02, `sunk ${sunk.min}`)
  assert.equal(sunk.part, 'sedan_glass')
  assert.ok(sunk.under2mm >= 4, `vertices inside ${sunk.under2mm}`)
  assert.ok(Number.isNaN(minGap(groupGaps(s, field, toCar))), 'the hood field alone never measures over the glass')
})
