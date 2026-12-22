// Builds the cast from the exported GLBs (public/assets/cats), falling back to the debug skeleton
// for anything that is missing so the scene always runs.
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import layout from '../layout.json'
import { CatRig, buildDebugCat } from './rig.ts'
import { CatActor, type Style } from './actor.ts'
import { acting } from '../../tuning.ts'

export interface Cast {
  mango: CatActor
  cash: CatActor
  sleeper: CatActor
  spectators: CatActor[]
  all: CatActor[]
  /** Which models came from GLBs (the rest are debug skeletons). */
  loaded: string[]
}

type V3 = [number, number, number]
const DEG = Math.PI / 180

const DEBUG_COLORS: Record<string, string> = {
  mango: '#d8873a',
  cash: '#1d1b1f',
  sleeper: '#8a8274',
  brownTabby: '#7a5a3a',
  black: '#151515',
  calico: '#e8e0d2',
  grey: '#7d8794',
}

async function tryLoad(loader: GLTFLoader, url: string): Promise<THREE.Group | null> {
  try {
    const g = await loader.loadAsync(url)
    return g.scene
  } catch {
    return null
  }
}

async function tryTexture(url: string): Promise<THREE.Texture | null> {
  try {
    const t = await new THREE.TextureLoader().loadAsync(url)
    t.colorSpace = THREE.SRGBColorSpace
    t.flipY = false // glTF UV convention
    return t
  } catch {
    return null
  }
}

function prepModel(root: THREE.Object3D, envMap: THREE.Texture | null): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    m.castShadow = m.name !== 'whiskers' && !m.name.startsWith('eye')
    m.receiveShadow = false
    m.frustumCulled = false // skinned + root motion: bounds are unreliable
    const mats = Array.isArray(m.material) ? m.material : [m.material]
    for (const mat of mats) {
      const std = mat as THREE.MeshStandardMaterial
      if (std.isMeshStandardMaterial && envMap && (m.name.startsWith('eye') || std.metalness > 0.5)) {
        std.envMap = envMap
        std.envMapIntensity = m.name.startsWith('eye') ? 0.9 : 1.4
      }
    }
  })
}

function applyCoat(root: THREE.Object3D, tex: THREE.Texture): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh || !(m.name === 'body' || m.name.startsWith('body') || m.name.startsWith('lid'))) return
    const mat = (m.material as THREE.MeshStandardMaterial).clone()
    mat.map = tex
    mat.needsUpdate = true
    m.material = mat
  })
}

export interface CastOptions {
  /** Base URL of the cat assets, e.g. new URL('/assets/cats/', location.origin).href */
  base: string
  envMap: THREE.Texture | null
  /** Force debug skeletons (animation lab). */
  debug?: boolean
}

export async function createCast(scene: THREE.Scene, opts: CastOptions): Promise<Cast> {
  const loader = new GLTFLoader()
  const loaded: string[] = []
  const [mangoG, cashG, baseG] = opts.debug
    ? [null, null, null]
    : await Promise.all([
        tryLoad(loader, opts.base + 'mango.glb'),
        tryLoad(loader, opts.base + 'cash.glb'),
        tryLoad(loader, opts.base + 'cat_base.glb'),
      ])

  const make = async (name: string, style: Style, coat: string, pos: V3, yawDeg: number, seed: number, phase: number): Promise<CatActor> => {
    let model: THREE.Object3D
    if (name === 'mango' && mangoG) {
      model = mangoG
      loaded.push('mango')
    } else if (name === 'cash' && cashG) {
      model = cashG
      loaded.push('cash')
    } else if (baseG && name !== 'mango' && name !== 'cash') {
      model = cloneSkinned(baseG)
      const tex = await tryTexture(`${opts.base}coat_${coat}.jpg`)
      if (tex) applyCoat(model, tex)
      loaded.push(name)
    } else {
      model = buildDebugCat(DEBUG_COLORS[coat] ?? '#999')
    }
    prepModel(model, opts.envMap)
    const holder = new THREE.Group()
    holder.name = `cat:${name}`
    holder.position.set(...pos)
    holder.rotation.y = yawDeg * DEG
    holder.add(model)
    scene.add(holder)
    const rig = new CatRig(model)
    const actor = new CatActor(name, style, rig, holder, seed, phase)
    actor.plant()
    return actor
  }

  const F = layout.fighters
  const mango = await make('mango', 'mango', 'mango', F.mango.pos as V3, F.mango.yawDeg, 11, 0)
  const cash = await make('cash', 'cash', 'cash', F.cash.pos as V3, F.cash.yawDeg, 23, acting.rivalOffsetMs)
  mango.rival = cash
  cash.rival = mango
  const sl = layout.sleeper
  const sleeper = await make('sleeper', 'sleeper', 'sleeper', sl.pos as V3, sl.yawDeg, 31, 800)
  sleeper.stance = 'curl'
  sleeper.holder.visible = false

  const spectators: CatActor[] = []
  let i = 0
  for (const sp of layout.spectators) {
    const a = await make(`spectator:${sp.id}`, 'spectator', sp.coat, sp.pos as V3, sp.yawDeg, 41 + i * 7, 250 + i * 530)
    a.stance = 'sit'
    a.plant()
    spectators.push(a)
    i++
  }
  if (mango.rig.has('neck')) mango.attachChain(opts.envMap)
  return { mango, cash, sleeper, spectators, all: [mango, cash, sleeper, ...spectators], loaded }
}
