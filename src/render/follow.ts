// Live aim for the camera rig (kept free of layout imports so node --test can check it).
import * as THREE from 'three'
import { ease } from './cat/curves.ts'

export interface FollowShot {
  pos: THREE.Vector3
  target: THREE.Vector3
}

/**
 * Live aim: the look-at leans from the shot's target toward a moving world point (a cat's body in flight), and the
 * camera can dolly a share of the point's travel, so a portrait lens keeps a fast subject large.
 * Stateless per frame apart from the anchor (a function of show time and the posed rig), so replays agree.
 */
export interface Follow {
  /** The live world point, read every frame after the cats are posed. */
  point: () => THREE.Vector3
  /** How far the aim leans toward the point (0 = the shot's own target, 1 = straight at the point). */
  aim: number
  /** Share of the point's travel from `anchor` that the camera position copies (dolly), or per world axis
   *  (e.g. slide sideways with the subject but never drop into the car). */
  dolly?: number | THREE.Vector3
  /** Where the dolly measures the travel from (a fixed world point keeps the move deterministic). Default: the
   *  point when the follow is first sampled. */
  anchor?: THREE.Vector3
  /** Blend-in time in ms of show time (eased in and out). */
  ms?: number
  /** World offset added to the aim point (frame the face a little off-centre). */
  offset?: THREE.Vector3
}

export interface ActiveFollow extends Follow {
  start: number
  origin: THREE.Vector3 | null
}

/** Lean `s` (modified in place) toward the follow's point at show time `t`. */
export function applyFollow(s: FollowShot, f: ActiveFollow, t: number): void {
  const raw = f.point().clone()
  if (!f.origin) f.origin = (f.anchor ?? raw).clone()
  const k = f.ms && f.ms > 0 ? ease('inOut', (t - f.start) / f.ms) : 1
  if (f.dolly) {
    const d = raw.clone().sub(f.origin)
    if (typeof f.dolly === 'number') d.multiplyScalar(f.dolly)
    else d.multiply(f.dolly)
    s.pos.addScaledVector(d, k)
  }
  if (f.offset) raw.add(f.offset)
  s.target.lerp(raw, f.aim * k)
}
