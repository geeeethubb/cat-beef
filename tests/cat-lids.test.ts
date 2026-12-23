// Shut lids that read as lids (src/render/cat/eyes.ts, cycle 3 F2-1): every lid vertex carries its distance from the
// lid's free edge, the parts merged with the lids still merge, and one shared program paints the lash line and the
// lit fur on the lids only.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { LID, LID_GLSL, LID_NONE, applyLidShadingTo, lidEdgeDistance, prepareLidEdges } from '../src/render/cat/eyes.ts'
import { mergeSkinnedParts } from '../src/render/cat/batching.ts'

/** An open spherical cap (radius r, polar extent theta) like parts.lid: a pole, rings, an open edge ring. */
function cap(r = 0.0163, theta = (78 * Math.PI) / 180, rings = 10, seg = 24): THREE.BufferGeometry {
  const pos: number[] = [0, r, 0]
  for (let i = 1; i <= rings; i++) {
    const th = (theta * i) / rings
    for (let j = 0; j < seg; j++) {
      const ph = (2 * Math.PI * j) / seg
      pos.push(r * Math.sin(th) * Math.cos(ph), r * Math.cos(th), r * Math.sin(th) * Math.sin(ph))
    }
  }
  const idx: number[] = []
  for (let j = 0; j < seg; j++) idx.push(0, 1 + ((j + 1) % seg), 1 + j)
  for (let i = 0; i < rings - 1; i++)
    for (let j = 0; j < seg; j++) {
      const a = 1 + i * seg + j
      const b = 1 + i * seg + ((j + 1) % seg)
      idx.push(a, b, b + seg, a, b + seg, a + seg)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  // the attributes every exported part carries (the merge needs the same set on each part)
  g.computeVertexNormals()
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2))
  return g
}

/** A stand-in hero model: one skeleton, two lid caps and a mouth box on the shared fur_parts material, a body. */
function model(): THREE.Group {
  const root = new THREE.Group()
  const head = new THREE.Bone()
  head.name = 'head'
  root.add(head)
  root.updateMatrixWorld(true)
  const skeleton = new THREE.Skeleton([head])
  const parts = new THREE.MeshStandardMaterial({ name: 'fur_parts', map: new THREE.Texture() })
  const add = (name: string, g: THREE.BufferGeometry, mat: THREE.Material): void => {
    const n = g.attributes.position!.count
    g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(n * 4), 4))
    g.setAttribute('skinWeight', new THREE.BufferAttribute(new Float32Array(n * 4).map((_, i) => (i % 4 === 0 ? 1 : 0)), 4))
    const m = new THREE.SkinnedMesh(g, mat)
    m.name = name
    root.add(m)
    m.bind(skeleton)
  }
  const box = new THREE.BoxGeometry(0.02, 0.01, 0.02)
  box.clearGroups()
  const body = new THREE.BoxGeometry(0.1, 0.1, 0.1)
  body.clearGroups()
  body.morphAttributes.position = [body.attributes.position!.clone()]
  add('body', body, new THREE.MeshStandardMaterial({ name: 'fur' }))
  add('lid_L_1', cap().translate(0.032, 0.346, 0.276), parts)
  add('lid_R_1', cap().translate(-0.032, 0.346, 0.276), parts)
  add('mouth', box, parts)
  return root
}

describe('lid edge distance', () => {
  test('0 on the free edge, the chord to the edge at the pole, LID_NONE on a closed mesh', () => {
    const r = 0.0163
    const theta = (78 * Math.PI) / 180
    const d = lidEdgeDistance(cap(r, theta))
    for (let v = 1 + 9 * 24; v < 1 + 10 * 24; v++) assert.ok(d[v]! < 1e-9, 'edge ring')
    // the pole's straight-line distance to the edge ring (a segment midpoint is a little closer than a vertex)
    const chord = 2 * r * Math.sin(theta / 2)
    assert.ok(Math.abs(d[0]! - chord) < 0.0006, `pole ${d[0]} vs ${chord}`)
    // monotonic from the pole to the edge along one meridian
    for (let i = 1; i < 10; i++) assert.ok(d[1 + (i - 1) * 24]! > d[1 + i * 24]!, `ring ${i}`)
    const closed = new THREE.BoxGeometry(0.01, 0.01, 0.01)
    assert.ok(lidEdgeDistance(closed).every((x) => x === LID_NONE))
  })
})

describe('lid shading', () => {
  test('lids get edge distances, the mouth the sentinel, and the hero merge still joins them', () => {
    const root = model()
    assert.equal(prepareLidEdges(root), 2)
    const mouth = root.getObjectByName('mouth') as THREE.Mesh
    assert.ok((mouth.geometry.attributes.cbLidEdge as THREE.BufferAttribute).array.every((x) => x === LID_NONE))
    assert.equal(mergeSkinnedParts(root, false), 2)
    const merged = root.getObjectByName('lid_L_1+lid_R_1+mouth') as THREE.SkinnedMesh
    assert.ok(merged, 'lids and mouth merged into one draw')
    const a = merged.geometry.attributes.cbLidEdge as THREE.BufferAttribute
    assert.equal(a.count, merged.geometry.attributes.position!.count)
    assert.equal(applyLidShadingTo(root), 1)
    assert.equal((merged.material as THREE.Material).customProgramCacheKey(), 'cbLid')
    // a second pass changes nothing (idempotent on the attribute)
    assert.equal(prepareLidEdges(root), 1)
  })

  test('a lid material that an unprepared part also draws with is cloned for the lids', () => {
    const root = model()
    const lid = root.getObjectByName('lid_L_1') as THREE.Mesh
    lid.geometry.setAttribute('cbLidEdge', new THREE.BufferAttribute(lidEdgeDistance(lid.geometry), 1))
    const mouth = root.getObjectByName('mouth') as THREE.Mesh
    const shared = mouth.material
    applyLidShadingTo(root)
    assert.notEqual(lid.material, shared, 'the lid has its own copy')
    assert.equal(mouth.material, shared, 'the mouth keeps the stock material')
    assert.notEqual((shared as THREE.Material).customProgramCacheKey(), 'cbLid')
  })

  test('the patch adds the attribute, the lash line and the lift, and gates them to lid vertices', () => {
    const root = model()
    prepareLidEdges(root)
    applyLidShadingTo(root)
    const lid = root.getObjectByName('lid_L_1') as THREE.Mesh
    const mat = lid.material as THREE.MeshStandardMaterial
    const shader = {
      vertexShader: '#include <common>\nvoid main() {\n#include <begin_vertex>\n}',
      fragmentShader: '#include <common>\nvoid main() {\n#include <map_fragment>\n#include <emissivemap_fragment>\n}',
      uniforms: {},
    }
    mat.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, undefined as unknown as THREE.WebGLRenderer)
    assert.match(shader.vertexShader, /attribute float cbLidEdge;/)
    assert.match(shader.vertexShader, /vCbLidEdge = cbLidEdge;/)
    assert.ok(shader.fragmentShader.includes(LID_GLSL.map))
    assert.ok(shader.fragmentShader.includes(LID_GLSL.emissive))
    assert.match(shader.fragmentShader, /step\( 0\.5, vCbLidEdge \)/, 'the sentinel switches it off')
    assert.ok(LID.lash[0] < LID.lash[1] && LID.lash[1] < 0.002, 'a lash line about a millimetre wide')
    assert.ok(LID.lift[0] > LID.lift[1] && LID.lift[1] >= 1, 'dark lids lifted more than light ones')
    assert.ok(LID_NONE > 0.5)
  })
})
