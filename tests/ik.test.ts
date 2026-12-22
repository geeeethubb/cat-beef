// Two-bone IK must land the end effector (a paw socket rigidly attached past the joint) exactly on any
// reachable target, from arbitrary parent orientations and bend states.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { solveTwoBone } from '../src/render/cat/ik.ts'

function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function chain(r: () => number) {
  const root = new THREE.Object3D()
  root.rotation.set(r() * 3, r() * 3, r() * 3)
  const a = new THREE.Object3D()
  root.add(a)
  a.position.set(0.1, 0.2, 0.3)
  const b = new THREE.Object3D()
  a.add(b)
  b.position.set(0, -0.09, -0.01)
  b.rotation.set(0.2 + r() * 0.8, 0, 0)
  const paw = new THREE.Object3D()
  b.add(paw)
  paw.position.set(0, -0.082, 0.02)
  const sock = new THREE.Object3D()
  paw.add(sock)
  sock.position.set(0, -0.014, 0.04)
  root.updateMatrixWorld(true)
  return { a, b, sock }
}

test('two-bone IK reaches every reachable target (socket end effector)', () => {
  const r = rng(42)
  let worst = 0
  for (let i = 0; i < 400; i++) {
    const { a, b, sock } = chain(r)
    const A = a.getWorldPosition(new THREE.Vector3())
    const B = b.getWorldPosition(new THREE.Vector3())
    const S = sock.getWorldPosition(new THREE.Vector3())
    const lab = A.distanceTo(B)
    const lcb = B.distanceTo(S)
    const dir = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize()
    const dist = Math.abs(lab - lcb) + 0.01 + r() * (lab + lcb - Math.abs(lab - lcb) - 0.02)
    const target = A.clone().addScaledVector(dir, dist)
    worst = Math.max(worst, solveTwoBone(a, b, sock, target, new THREE.Vector3(1, 0, 0), 1))
  }
  assert.ok(worst < 1e-5, `worst residual ${worst}`)
})

test('two-bone IK on an unreachable target points straight at it', () => {
  const { a, b, sock } = chain(rng(7))
  const A = a.getWorldPosition(new THREE.Vector3())
  const target = A.clone().add(new THREE.Vector3(0.5, 0.1, -0.2))
  solveTwoBone(a, b, sock, target, new THREE.Vector3(1, 0, 0), 1)
  const S = sock.getWorldPosition(new THREE.Vector3())
  const cos = S.clone().sub(A).normalize().dot(target.clone().sub(A).normalize())
  assert.ok(cos > 0.9999, `direction cos ${cos}`)
})
