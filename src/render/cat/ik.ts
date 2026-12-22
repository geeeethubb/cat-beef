// Analytic two-bone IK in world space (after the FK pose), after Daniel Holden's formulation.
// Keeps the current bend plane (elbows back, knees forward come from the rest/FK pose).
import * as THREE from 'three'

const A = new THREE.Vector3()
const B = new THREE.Vector3()
const C = new THREE.Vector3()
const ac = new THREE.Vector3()
const ba = new THREE.Vector3()
const bc = new THREE.Vector3()
const at = new THREE.Vector3()
const axis0 = new THREE.Vector3()
const qa = new THREE.Quaternion()
const qb = new THREE.Quaternion()
const qp = new THREE.Quaternion()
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
 * Rotate joints `a` (root of the chain) and `b` (middle) so that `c` (end effector, any descendant of b,
 * e.g. a paw socket rigidly attached through the paw) reaches `target` (world). The bend keeps the
 * current bend plane (elbows back, knees forward come from the FK pose); `fallbackAxis` (world) is used
 * when the chain is straight. `weight` blends with the FK result. Returns the remaining distance.
 *
 * Two exact steps: bend b about the plane normal until |a→c| equals the clamped target distance (law of
 * cosines), then swing a by the shortest arc that points a→c at the target.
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
  const qa0 = a.quaternion.clone()
  const qb0 = b.quaternion.clone()
  a.getWorldPosition(A)
  b.getWorldPosition(B)
  c.getWorldPosition(C)
  const lab = A.distanceTo(B)
  const lcb = B.distanceTo(C)
  const lat = clamp(A.distanceTo(target), Math.abs(lab - lcb) + 1e-4, lab + lcb - 1e-4)

  // 1) bend at b: interior angle at b from the law of cosines
  ba.subVectors(A, B)
  bc.subVectors(C, B)
  const babc0 = angle(ba, bc)
  const babc1 = Math.acos(clamp((lab * lab + lcb * lcb - lat * lat) / (2 * lab * lcb), -1, 1))
  axis0.crossVectors(ba, bc)
  if (axis0.lengthSq() < 1e-12) axis0.copy(fallbackAxis)
  axis0.normalize()
  // rotating bc about axis0 = ba × bc by +θ moves c AWAY from a (opens the angle)
  b.getWorldQuaternion(qb)
  ax.copy(axis0).applyQuaternion(qb.clone().invert())
  r1.setFromAxisAngle(ax, babc1 - babc0)
  b.quaternion.multiply(r1)
  b.updateWorldMatrix(false, true)

  // 2) swing a so that a→c points at the target
  c.getWorldPosition(C)
  ac.subVectors(C, A).normalize()
  at.subVectors(target, A).normalize()
  r2.setFromUnitVectors(ac, at)
  a.getWorldQuaternion(qa)
  tmpA.copy(r2).multiply(qa)
  if (a.parent) a.parent.getWorldQuaternion(qp).invert()
  else qp.identity()
  a.quaternion.copy(qp.multiply(tmpA))

  if (weight < 1) {
    tmpA.copy(a.quaternion)
    tmpB.copy(b.quaternion)
    a.quaternion.copy(qa0).slerp(tmpA, weight)
    b.quaternion.copy(qb0).slerp(tmpB, weight)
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
