// Contact markers for the ending (ART.md "Hood contact • P0" steps 2 and 4, the character-contact skill): every
// vertex of a cat's skinned body, grouped by the bone that carries most of its weight (paw soles, hind feet, belly,
// chest, haunches, tail...), skinned after rig evaluation and transformed into the car body's frame, the same parent
// as the hood heightfield. A group's signed gap is its lowest vertex's height above the hood top, counted only where
// the hood exists (a body hidden outside the footprint is ignored, never measured against thin air).
//
// No DOM: runs under node --test on a hand-built SkinnedMesh.
import * as THREE from 'three'
import { hoodGap, topAt, type HoodField, type TopIndex } from './hood.ts'

/** Contact groups, by the bones that carry them. */
export const CONTACT_GROUPS = {
  pawL: ['paw_L', 'toes_L', 'socket_paw_L'],
  pawR: ['paw_R', 'toes_R', 'socket_paw_R'],
  footL: ['hock_L', 'foot_L'],
  footR: ['hock_R', 'foot_R'],
  shinL: ['shin_L'],
  shinR: ['shin_R'],
  armL: ['forearm_L', 'upperarm_L'],
  armR: ['forearm_R', 'upperarm_R'],
  rump: ['pelvis', 'thigh_L', 'thigh_R'],
  belly: ['spine'],
  chest: ['chest', 'scapula_L', 'scapula_R'],
  neck: ['neck'],
  head: ['head', 'jaw', 'ear_L', 'ear_R', 'lid_L', 'lid_R', 'eye_L', 'eye_R', 'whisker_L', 'whisker_R'],
  tail: ['tail_1', 'tail_2', 'tail_3', 'tail_4', 'tail_5', 'tail_6', 'tail_tip'],
} as const
export type ContactGroup = keyof typeof CONTACT_GROUPS
export const GROUP_NAMES = Object.keys(CONTACT_GROUPS) as ContactGroup[]

export interface BodySampler {
  mesh: THREE.SkinnedMesh
  /** Group index (into GROUP_NAMES) per vertex, 255: none. */
  group: Uint8Array
  count: number
}

/** The body's skinned mesh (largest skinned mesh named body*, else the largest skinned mesh) and its vertex groups. */
export function bodySampler(root: THREE.Object3D): BodySampler | null {
  let best: THREE.SkinnedMesh | null = null
  let bestScore = -1
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh
    if (!m.isSkinnedMesh) return
    const n = m.geometry.getAttribute('position')?.count ?? 0
    const score = n + (m.name.startsWith('body') ? 1e7 : 0)
    if (score > bestScore) {
      best = m
      bestScore = score
    }
  })
  if (!best) return null
  return samplerFor(best)
}

export function samplerFor(mesh: THREE.SkinnedMesh): BodySampler {
  const g = mesh.geometry
  const n = g.getAttribute('position').count
  const si = g.getAttribute('skinIndex')
  const sw = g.getAttribute('skinWeight')
  const bones = mesh.skeleton.bones
  const boneGroup = bones.map((b) => {
    const k = GROUP_NAMES.findIndex((name) => (CONTACT_GROUPS[name] as readonly string[]).includes(b.name))
    return k < 0 ? 255 : k
  })
  const group = new Uint8Array(n).fill(255)
  for (let i = 0; i < n; i++) {
    let wMax = 0
    let gBest = 255
    for (let c = 0; c < 4; c++) {
      const w = sw.getComponent(i, c)
      if (w > wMax) {
        wMax = w
        gBest = boneGroup[si.getComponent(i, c)] ?? 255
      }
    }
    group[i] = gBest
  }
  return { mesh, group, count: n }
}

const _p = new THREE.Vector3()
const _m = new THREE.Matrix4()

/**
 * Lowest signed gap per group (metres, NaN: no vertex of the group over the hood), of the body as posed now.
 * `toCar` maps world space into the car body's frame (the inverse of its matrixWorld). The caller updates the
 * cat's world matrices first (after IK). `stride` samples every n-th vertex (1: all).
 */
export function groupGaps(s: BodySampler, field: HoodField, toCar: THREE.Matrix4, stride = 1, out?: Float64Array): Float64Array {
  const res = out ?? new Float64Array(GROUP_NAMES.length)
  res.fill(Number.NaN)
  // updateWorldMatrix() never refreshes a skinned mesh's bind inverse (only updateMatrixWorld() does, at render): a
  // cat moved since its last render would be skinned where it was drawn last
  if (s.mesh.bindMode === THREE.AttachedBindMode) s.mesh.bindMatrixInverse.copy(s.mesh.matrixWorld).invert()
  _m.multiplyMatrices(toCar, s.mesh.matrixWorld)
  for (let i = 0; i < s.count; i += stride) {
    const gi = s.group[i]!
    if (gi === 255) continue
    s.mesh.getVertexPosition(i, _p)
    _p.applyMatrix4(_m)
    const gap = hoodGap(field, _p.x, _p.y, _p.z)
    if (Number.isNaN(gap)) continue
    const cur = res[gi]!
    if (!(cur <= gap)) res[gi] = gap
  }
  return res
}

/** Lowest gap over a set of groups (NaN if none is over the hood). */
export function minGap(gaps: Float64Array, groups: readonly ContactGroup[] = GROUP_NAMES): number {
  let m = Number.NaN
  for (const g of groups) {
    const v = gaps[GROUP_NAMES.indexOf(g)]!
    if (!Number.isNaN(v) && !(m <= v)) m = v
  }
  return m
}

/**
 * The contact solve: the vertical lift (m, + up) that puts a resting body's lowest point over the hood at
 * `clearance` above it. Every group counts (a tail or a chin on the metal must not go through it either); bodies
 * with nothing over the hood need no lift (0).
 */
export function restLift(gaps: Float64Array, clearance: number): number {
  const m = minGap(gaps)
  return Number.isNaN(m) ? 0 : clearance - m
}

/** A body against the whole car shell (checks only): the lowest vertex, where it is and how much of it is inside. */
export interface ShellGap {
  /** Lowest signed gap (m) of any vertex over the shell; NaN: nothing over the car. */
  min: number
  /** Its contact group and the shell part under it. */
  group: ContactGroup | null
  part: string | null
  /** Vertices more than 2 mm inside the shell. */
  under2mm: number
  /** Lowest gap per group (m; NaN: none of it over the car). */
  groups: Float64Array
}

const _top = { y: 0, part: 0 }

/**
 * Every vertex of the body (as posed now; the caller updates world matrices) against the highest surface of any car
 * part over it (hood, windshield, fenders, front, headlights), exact per triangle, in the car body's frame.
 */
export function shellGaps(s: BodySampler, ix: TopIndex, toCar: THREE.Matrix4): ShellGap {
  const groups = new Float64Array(GROUP_NAMES.length).fill(Number.NaN)
  if (s.mesh.bindMode === THREE.AttachedBindMode) s.mesh.bindMatrixInverse.copy(s.mesh.matrixWorld).invert()
  _m.multiplyMatrices(toCar, s.mesh.matrixWorld)
  let min = Number.NaN
  let group: ContactGroup | null = null
  let part: string | null = null
  let under2mm = 0
  for (let i = 0; i < s.count; i++) {
    const gi = s.group[i]!
    s.mesh.getVertexPosition(i, _p)
    _p.applyMatrix4(_m)
    const t = topAt(ix, _p.x, _p.z, _top)
    if (!t) continue
    const gap = _p.y - t.y
    if (gap < -0.002) under2mm++
    if (gi !== 255 && !(groups[gi]! <= gap)) groups[gi] = gap
    if (!(min <= gap)) {
      min = gap
      group = gi === 255 ? null : GROUP_NAMES[gi]!
      part = ix.parts[t.part] ?? null
    }
  }
  return { min, group, part, under2mm, groups }
}
