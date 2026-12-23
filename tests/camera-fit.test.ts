// Rematch framing reads bind-pose points from both fighters. View culling hides a rig root while the
// ending camera is on the other cat; those hidden meshes must still contribute to the fit.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { restPoints } from '../src/render/restpoints.ts'

function body(x: number): THREE.Group {
  const holder = new THREE.Group()
  holder.position.set(x, 1, 0)
  const root = new THREE.Group()
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.1, 0.2, 0, -0.1, 0.4, 0], 3))
  const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshBasicMaterial())
  root.add(mesh)
  holder.add(root)
  return holder
}

test('restPoints still measures a fighter whose rig root was hidden by view culling', () => {
  const mango = body(-0.3)
  const cash = body(0.3)
  cash.children[0]!.visible = false
  const pts = restPoints(cash, restPoints(mango, [], () => true, 1), () => true, 1)
  assert.equal(pts.length, 6, 'both bodies contribute, including the culled one')
  const xs = pts.map((p) => p.x)
  assert.ok(Math.min(...xs) < -0.2, 'Mango stays on the left')
  assert.ok(Math.max(...xs) > 0.2, 'Cash stays on the right even while culled')
})
