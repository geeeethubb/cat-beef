// Draw-call savings on the cat models (src/render/cat/batching.ts): merged parts must deform exactly like the
// parts they replace, keep the name-based treatment (shadow, env map, coat) and never touch morphing meshes.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { mergeSkinnedParts, shareSkeletons, splitSharedMaterials } from '../src/render/cat/batching.ts'

/** A two-bone stand-in for a cat GLB: one shared skeleton, the contract's part names and materials. */
function model(): { root: THREE.Group; bones: THREE.Bone[] } {
  const root = new THREE.Group()
  const hips = new THREE.Bone()
  hips.name = 'pelvis'
  const head = new THREE.Bone()
  head.name = 'head'
  head.position.set(0, 0.2, 0.1)
  hips.add(head)
  root.add(hips)
  root.updateMatrixWorld(true)
  const skeleton = new THREE.Skeleton([hips, head])
  const fur = new THREE.MeshStandardMaterial({ name: 'fur', roughness: 0.86 })
  const parts = new THREE.MeshStandardMaterial({ name: 'fur_parts', roughness: 0.86 })
  const eye = new THREE.MeshStandardMaterial({ name: 'eye', roughness: 0.22 })
  const add = (name: string, mat: THREE.Material, x: number, morph = false): void => {
    const g = new THREE.BoxGeometry(0.02, 0.03, 0.02, 2, 2, 2).translate(x, 0.21, 0.12)
    g.clearGroups()
    const n = g.attributes.position!.count
    const si = new Uint8Array(n * 4)
    const sw = new Float32Array(n * 4)
    for (let i = 0; i < n; i++) {
      si.set([1, 0, 0, 0], i * 4)
      const w = 0.55 + 0.4 * ((i % 5) / 4)
      sw.set([w, 1 - w, 0, 0], i * 4)
    }
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4))
    g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4))
    if (morph) g.morphAttributes.position = [g.attributes.position!.clone()]
    const m = new THREE.SkinnedMesh(g, mat)
    m.name = name
    root.add(m)
    m.bind(skeleton)
  }
  add('body', fur, 0, true)
  add('eye_L_1', eye, 0.03)
  add('eye_R_1', eye, -0.03)
  add('lid_L_1', parts, 0.03)
  add('lid_R_1', parts, -0.03)
  add('mouth', parts, 0)
  add('whiskers', new THREE.MeshStandardMaterial({ name: 'whisker' }), 0)
  return { root, bones: [hips, head] }
}

function pose(bones: THREE.Bone[], root: THREE.Object3D): void {
  bones[0]!.position.set(0.04, -0.01, 0.02)
  bones[0]!.rotation.set(0.1, -0.2, 0.05)
  bones[1]!.rotation.set(0.5, 0.35, -0.2)
  root.updateMatrixWorld(true)
}

/** World positions of every vertex, skinned, per mesh name. */
function skinned(root: THREE.Object3D): Map<string, number[]> {
  const out = new Map<string, number[]>()
  const v = new THREE.Vector3()
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh
    if (!m.isSkinnedMesh) return
    const arr: number[] = []
    for (let i = 0; i < m.geometry.attributes.position!.count; i++) {
      m.getVertexPosition(i, v)
      v.applyMatrix4(m.matrixWorld)
      arr.push(v.x, v.y, v.z)
    }
    out.set(m.name, arr)
  })
  return out
}

const names = (root: THREE.Object3D): string[] => {
  const n: string[] = []
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) n.push(o.name)
  })
  return n.sort()
}

const maxDiff = (a: number[], b: number[]): number => {
  assert.equal(a.length, b.length)
  return a.reduce((m, x, i) => Math.max(m, Math.abs(x - b[i]!)), 0)
}

describe('cat part merging', () => {
  test('a model that keeps its texture: eyes merge, lids merge with the mouth, body and whiskers stay', () => {
    const { root, bones } = model()
    pose(bones, root)
    const before = skinned(root)
    assert.equal(mergeSkinnedParts(root, false), 3)
    assert.deepEqual(names(root), ['body', 'eye_L_1+eye_R_1', 'lid_L_1+lid_R_1+mouth', 'whiskers'])
    root.updateMatrixWorld(true)
    const after = skinned(root)
    assert.ok(maxDiff(after.get('eye_L_1+eye_R_1')!, [...before.get('eye_L_1')!, ...before.get('eye_R_1')!]) < 1e-6)
    assert.ok(maxDiff(after.get('lid_L_1+lid_R_1+mouth')!, [...before.get('lid_L_1')!, ...before.get('lid_R_1')!, ...before.get('mouth')!]) < 1e-6)
    assert.ok(maxDiff(after.get('body')!, before.get('body')!) === 0)
  })

  test('a model that gets a coat: the lids stay apart from the mouth (only the lids are re-textured)', () => {
    const { root } = model()
    assert.equal(mergeSkinnedParts(root, true), 2)
    assert.deepEqual(names(root), ['body', 'eye_L_1+eye_R_1', 'lid_L_1+lid_R_1', 'mouth', 'whiskers'])
    const lids = root.getObjectByName('lid_L_1+lid_R_1') as THREE.SkinnedMesh
    const mouth = root.getObjectByName('mouth') as THREE.SkinnedMesh
    assert.equal(lids.material, mouth.material, 'materials untouched')
    assert.equal(lids.skeleton, mouth.skeleton, 'same skeleton')
  })

  test('clones share one skeleton again and deform the same', () => {
    const { root } = model()
    mergeSkinnedParts(root, true)
    const c = cloneSkinned(root)
    const skeletons = (r: THREE.Object3D): Set<THREE.Skeleton> => {
      const s = new Set<THREE.Skeleton>()
      r.traverse((o) => {
        if ((o as THREE.SkinnedMesh).isSkinnedMesh) s.add((o as THREE.SkinnedMesh).skeleton)
      })
      return s
    }
    assert.equal(skeletons(c).size, 5, 'SkeletonUtils.clone: one per part')
    const bones = [c.getObjectByName('pelvis') as THREE.Bone, c.getObjectByName('head') as THREE.Bone]
    pose(bones, c)
    const before = skinned(c)
    shareSkeletons(c)
    assert.equal(skeletons(c).size, 1)
    c.updateMatrixWorld(true)
    const after = skinned(c)
    for (const [k, v] of before) assert.ok(maxDiff(after.get(k)!, v) < 1e-9, k)
  })

  test('a material shared by a morphing body and plain parts is split per shader config', () => {
    const { root } = model()
    const body = root.getObjectByName('body') as THREE.Mesh
    const lid = root.getObjectByName('lid_L_1') as THREE.Mesh
    lid.material = body.material
    assert.equal(splitSharedMaterials(root), 1)
    assert.notEqual(lid.material, body.material)
    assert.equal((lid.material as THREE.MeshStandardMaterial).roughness, (body.material as THREE.MeshStandardMaterial).roughness)
    assert.equal(splitSharedMaterials(root), 0, 'idempotent')
  })
})
