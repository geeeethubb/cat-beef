// Analytic two-bone IK in world space (after the FK pose), after Daniel Holden's formulation.
// Keeps the current bend plane (elbows back, knees forward come from the rest/FK pose).
import * as THREE from 'three'

const A = new THREE.Vector3()
const B = new THREE.Vector3()
const C = new THREE.Vector3()
const ac = new THREE.Vector3()
const ab = new THREE.Vector3()
const ba = new THREE.Vector3()
const bc = new THREE.Vector3()
const at = new THREE.Vector3()
const axis0 = new THREE.Vector3()
const axis1 = new THREE.Vector3()
const qa = new THREE.Quaternion()
const qb = new THREE.Quaternion()
const qp = new THREE.Quaternion()
const r0 = new THREE.Quaternion()
const r1 = new THREE.Quaternion()
const r2 = new THREE.Quaternion()
const tmpA = new THREE.Quaternion()
const tmpB = new THREE.Quaternion()
const ax = new THREE.Vector3()

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))
const angle = (u: THREE.Vector3, v: THREE.Vector3) => {
  const d = u.length() * v.length()
  return d < 1e-9 ? 0 : Math.acos(clamp(u.dot(v) / d, -1, 1))
}

/**
 * Rotate joints `a` (root of the chain) and `b` (middle) so that `c` (end) reaches `target` (world).
 * `fallbackAxis` (world) is used when the chain is straight. `weight` blends with the FK result.
 * Returns the remaining distance from c to target after solving (0 when reachable).
 */
export function solveTwoBone(
  a: THREE.Object3D,
  b: THREE.Object3D,
  c: THREE.Object3D,
  target: THREE.Vector3,
  fallbackAxis: THREE.Vector3,
  weight = 1,
): number {
  if (weight <= 0) return 0
  a.updateWorldMatrix(true, true)
  a.getWorldPosition(A)
  b.getWorldPosition(B)
  c.getWorldPosition(C)
  const lab = A.distanceTo(B)
  const lcb = B.distanceTo(C)
  const lat = clamp(A.distanceTo(target), 1e-4, lab + lcb - 1e-4)

  ac.subVectors(C, A)
  ab.subVectors(B, A)
  ba.subVectors(A, B)
  bc.subVectors(C, B)
  at.subVectors(target, A)

  const acab0 = angle(ac, ab)
  const babc0 = angle(ba, bc)
  const acat0 = angle(ac, at)
  const acab1 = Math.acos(clamp((lcb * lcb - lab * lab - lat * lat) / (-2 * lab * lat), -1, 1))
  const babc1 = Math.acos(clamp((lat * lat - lab * lab - lcb * lcb) / (-2 * lab * lcb), -1, 1))

  axis0.crossVectors(ac, ab)
  if (axis0.lengthSq() < 1e-10) axis0.copy(fallbackAxis)
  axis0.normalize()
  axis1.crossVectors(ac, at)
  const hasAxis1 = axis1.lengthSq() > 1e-12
  if (hasAxis1) axis1.normalize()

  a.getWorldQuaternion(qa)
  b.getWorldQuaternion(qb)
  r0.setFromAxisAngle(axis0, acab1 - acab0)
  r2.setFromAxisAngle(hasAxis1 ? axis1 : axis0, hasAxis1 ? acat0 : 0)

  // a: new world = r2 · r0 · qa  → local = parentWorld⁻¹ · new world
  tmpA.copy(r2).multiply(r0).multiply(qa)
  if (a.parent) a.parent.getWorldQuaternion(qp).invert()
  else qp.identity()
  tmpA.premultiply(qp)
  // b: extra bend about axis0 expressed in b's own frame
  ax.copy(axis0).applyQuaternion(qb.clone().invert())
  r1.setFromAxisAngle(ax, babc1 - babc0)
  tmpB.copy(b.quaternion).multiply(r1)

  if (weight >= 1) {
    a.quaternion.copy(tmpA)
    b.quaternion.copy(tmpB)
  } else {
    a.quaternion.slerp(tmpA, weight)
    b.quaternion.slerp(tmpB, weight)
  }
  a.updateWorldMatrix(false, true)
  c.getWorldPosition(C)
  return C.distanceTo(target)
}

/** Set an object's WORLD rotation (e.g. keep a planted paw flat), blended by weight. */
export function setWorldQuaternion(o: THREE.Object3D, world: THREE.Quaternion, weight = 1): void {
  if (o.parent) o.parent.getWorldQuaternion(qp).invert()
  else qp.identity()
  tmpA.copy(qp).multiply(world)
  if (weight >= 1) o.quaternion.copy(tmpA)
  else o.quaternion.slerp(tmpA, weight)
  o.updateWorldMatrix(false, true)
}
