// Public surface of the impact effects (see layer.ts). Wiring, in the app and the anim lab:
//   const fx = createImpactFx(stage, cast, { reducedMotion })   before stage.precompile(), so its two programs and
//                                                               the atlas are ready before the first fight
//   director.audio = fx.port(director.audio)                   contact cues queue their effects
//   fx.update(simNow, director)                                after every director.update()
import type * as THREE from 'three'
import { ImpactFx, type FxCast, type FxOptions } from './layer.ts'
import { createFxAtlasTexture } from './atlas.ts'

export { ImpactFx } from './layer.ts'
export type { FxActor, FxCast, FxClock, FxOptions } from './layer.ts'
export { FxQueue, fxPort, CUE_FX, type FxAudioPort, type FxKind, type FxEvent } from './schedule.ts'

interface StageLike {
  readonly renderer: THREE.WebGLRenderer
  readonly scene: THREE.Scene
  readonly camera: THREE.PerspectiveCamera
}

/** The layer on a stage, with the procedural atlas uploaded now (the stage's precompile compiles its programs). */
export function createImpactFx(stage: StageLike, cast: FxCast, opts: Pick<FxOptions, 'reducedMotion'> = {}): ImpactFx {
  const texture = createFxAtlasTexture()
  const fx = new ImpactFx(stage.scene, stage.camera, cast, { ...opts, texture, renderer: stage.renderer })
  if (texture) stage.renderer.initTexture(texture)
  return fx
}
