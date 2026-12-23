// Builds the cast from the exported GLBs (public/assets/cats). A GLB that fails to load still leaves a running
// scene (that cat becomes the debug skeleton), but never silently: every failed GLB or coat, every debug-skeleton
// stand-in and every contract gap in a loaded model (a missing bone, body mesh or morph target) is a console error.
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import layout from '../layout.json'
import { BONES, MORPHS, CatRig, buildDebugCat } from './rig.ts'
import { CatActor, type Style } from './actor.ts'
import { depthMaterial, mergeSkinnedParts, shareSkeletons, splitSharedMaterials } from './batching.ts'
import { CastCulling, blobShadow } from './culling.ts'
import { applyFacetShadingTo } from './facets.ts'
import { applyCoatLookTo, coatKindOf } from './coatLook.ts'
import { applyCatchlightTo, applyLidShadingTo, prepareLidEdges } from './eyes.ts'
import type { LoadReporter } from '../loading.ts'
import { acting } from '../../tuning.ts'

export interface Cast {
  mango: CatActor
  cash: CatActor
  sleeper: CatActor
  spectators: CatActor[]
  all: CatActor[]
  /** Which models came from GLBs (the rest are debug skeletons). */
  loaded: string[]
  /** Cats shown as debug skeletons because their GLB failed (empty in a healthy build; each one is logged). */
  fallback: string[]
  /** View culling: the director asks it before posing a cat (absent: pose and draw every cat). */
  culling?: CastCulling
}

type V3 = [number, number, number]
const DEG = Math.PI / 180
/** Whisker emissive as a share of their colour: the floor they keep when seen from the unlit side (0.45 lit a
 * foreshortened whisker crossing the cheek in shade into a pale streak under Mango's eye in the growl close-up). */
export const WHISKER_GLOW = 0.3

const DEBUG_COLORS: Record<string, string> = {
  mango: '#d8873a',
  cash: '#1d1b1f',
  sleeper: '#8a8274',
  brownTabby: '#7a5a3a',
  black: '#151515',
  calico: '#e8e0d2',
  grey: '#7d8794',
}

async function tryLoad(loader: GLTFLoader, url: string, report?: LoadReporter): Promise<THREE.Group | null> {
  try {
    report?.progress(url, 0, 0)
    const g = await loader.loadAsync(url, report && ((e) => report.progress(url, e.loaded, e.total)))
    return g.scene
  } catch (e) {
    console.error(`[cast] ${url} failed to load (${String(e)}): its cats fall back to the debug skeleton`)
    return null
  } finally {
    report?.done(url)
  }
}

async function tryTexture(url: string, report?: LoadReporter): Promise<THREE.Texture | null> {
  try {
    report?.progress(url, 0, 0)
    const t = await new THREE.TextureLoader().loadAsync(url)
    t.colorSpace = THREE.SRGBColorSpace
    t.flipY = false // glTF UV convention
    return t
  } catch (e) {
    const why = typeof Event !== 'undefined' && e instanceof Event ? `${e.type} event` : String(e)
    console.error(`[cast] coat ${url} failed to load (${why}): the cat keeps the coat embedded in its GLB`)
    return null
  } finally {
    report?.done(url)
  }
}

/**
 * Safety net for exported skins: the glTF exporter binds vertices that had no deform weight to a
 * top-level `neutral_bone`, which never moves with the rig, so those vertices stay behind and stretch into
 * slabs as soon as the cat moves. Re-bind each such weight to the strongest other bone on the vertex, or to
 * the bone nearest in bind pose. Returns how many vertices were fixed.
 */
export function rebindNeutralWeights(mesh: THREE.SkinnedMesh): number {
  const bones = mesh.skeleton.bones
  const neutral = bones.findIndex((b) => b.name === 'neutral_bone')
  if (neutral < 0) return 0
  const sk = mesh.geometry.attributes.skinIndex as THREE.BufferAttribute
  const sw = mesh.geometry.attributes.skinWeight as THREE.BufferAttribute
  const pos = mesh.geometry.attributes.position as THREE.BufferAttribute
  // bind-pose bone positions in the mesh's bind space
  const bindPos = bones.map((_, i) => {
    const inv = mesh.skeleton.boneInverses[i]!
    return new THREE.Vector3().setFromMatrixPosition(inv.clone().invert())
  })
  const candidates = bones.map((b, i) => (i !== neutral && !b.name.startsWith('socket_') ? i : -1)).filter((i) => i >= 0)
  const p = new THREE.Vector3()
  let fixed = 0
  for (let v = 0; v < sk.count; v++) {
    let nw = 0
    let best = -1
    let bestW = 0
    for (let k = 0; k < 4; k++) {
      const j = sk.getComponent(v, k)
      const w = sw.getComponent(v, k)
      if (j === neutral) nw += w
      else if (w > bestW) {
        bestW = w
        best = j
      }
    }
    if (nw <= 0) continue
    if (best < 0) {
      p.fromBufferAttribute(pos, v).applyMatrix4(mesh.bindMatrix)
      let d = Infinity
      for (const i of candidates) {
        const di = bindPos[i]!.distanceToSquared(p)
        if (di < d) {
          d = di
          best = i
        }
      }
    }
    for (let k = 0; k < 4; k++) {
      if (sk.getComponent(v, k) === neutral) {
        sk.setComponent(v, k, best)
      }
    }
    fixed++
  }
  sk.needsUpdate = true
  return fixed
}

/**
 * Bone-heat weights leak limb influence into the chest and belly, so a reaching arm drags the bib into
 * pleats. Fade each limb bone's weight out beyond its limb radius (bind pose, distance to the bone
 * segment) and hand it to the parent body bone. Weights inside the radius (the real limb) are untouched.
 * Returns how many vertices changed.
 */
export function limitLimbWeights(mesh: THREE.SkinnedMesh): number {
  // clones share geometry: process each geometry once
  if (mesh.geometry.userData.limbWeightsLimited) return 0
  mesh.geometry.userData.limbWeightsLimited = true
  const bones = mesh.skeleton.bones
  const idx = new Map(bones.map((b, i) => [b.name, i]))
  const jointPos = bones.map((_, i) => new THREE.Vector3().setFromMatrixPosition(mesh.skeleton.boneInverses[i]!.clone().invert()))
  // [bone, segment end bone, parent that inherits, r0 (full weight), r1 (no weight)] in metres
  const rules: Array<[string, string, string, number, number]> = []
  for (const s of ['L', 'R']) {
    rules.push([`scapula_${s}`, `upperarm_${s}`, 'chest', 0.03, 0.055])
    rules.push([`upperarm_${s}`, `forearm_${s}`, 'chest', 0.034, 0.058])
    rules.push([`thigh_${s}`, `shin_${s}`, 'pelvis', 0.042, 0.068])
  }
  const live = rules
    .map(([b, e, par, r0, r1]) => ({ b: idx.get(b), e: idx.get(e), par: idx.get(par), r0, r1 }))
    .filter((r): r is { b: number; e: number; par: number; r0: number; r1: number } => r.b !== undefined && r.e !== undefined && r.par !== undefined)
  if (live.length === 0) return 0
  const sk = mesh.geometry.attributes.skinIndex as THREE.BufferAttribute
  const sw = mesh.geometry.attributes.skinWeight as THREE.BufferAttribute
  const pos = mesh.geometry.attributes.position as THREE.BufferAttribute
  const p = new THREE.Vector3()
  const ab = new THREE.Vector3()
  const q = new THREE.Vector3()
  let changed = 0
  for (let v = 0; v < sk.count; v++) {
    p.fromBufferAttribute(pos, v).applyMatrix4(mesh.bindMatrix)
    let moved = false
    for (let k = 0; k < 4; k++) {
      const j = sk.getComponent(v, k)
      const w = sw.getComponent(v, k)
      if (w <= 0) continue
      const r = live.find((x) => x.b === j)
      if (!r) continue
      const a = jointPos[r.b]!
      ab.subVectors(jointPos[r.e]!, a)
      const t = Math.min(1, Math.max(0, q.subVectors(p, a).dot(ab) / Math.max(1e-9, ab.lengthSq())))
      const d = p.distanceTo(q.copy(a).addScaledVector(ab, t))
      const keep = Math.min(1, Math.max(0, (r.r1 - d) / (r.r1 - r.r0)))
      if (keep >= 1) continue
      // move the shed weight onto the parent: reuse a slot already holding it, else this slot splits
      const shed = w * (1 - keep)
      let slot = -1
      for (let k2 = 0; k2 < 4; k2++) if (sk.getComponent(v, k2) === r.par && sw.getComponent(v, k2) > 0) slot = k2
      if (keep <= 0) {
        if (slot >= 0) {
          sw.setComponent(v, slot, sw.getComponent(v, slot) + shed)
          sw.setComponent(v, k, 0)
        } else sk.setComponent(v, k, r.par)
      } else {
        sw.setComponent(v, k, w * keep)
        if (slot < 0) {
          for (let k2 = 0; k2 < 4; k2++) if (sw.getComponent(v, k2) <= 0) slot = k2
        }
        if (slot >= 0) {
          if (sk.getComponent(v, slot) !== r.par) {
            sk.setComponent(v, slot, r.par)
            sw.setComponent(v, slot, 0)
          }
          sw.setComponent(v, slot, sw.getComponent(v, slot) + shed)
        } else sw.setComponent(v, k, w) // no free slot: leave this influence as it was
      }
      moved = true
    }
    if (moved) changed++
  }
  sk.needsUpdate = true
  sw.needsUpdate = true
  return changed
}

/**
 * What a loaded cat model lacks against the rig contract (assets-src/cat_contract.json): bones, a skinned body
 * mesh, the body's morph targets. Empty for every shipped GLB (tests/cat-assets.test.ts checks the files).
 */
export function contractGaps(root: THREE.Object3D): string[] {
  const gaps: string[] = []
  for (const name of BONES) if (!root.getObjectByName(name)) gaps.push(`bone ${name}`)
  let body: THREE.Mesh | null = null
  root.traverse((o) => {
    const m = o as THREE.Mesh
    if (!body && m.isMesh && m.name.startsWith('body')) body = m
  })
  const b = body as THREE.Mesh | null
  if (!b) gaps.push('mesh body')
  else {
    if (!(b as THREE.SkinnedMesh).isSkinnedMesh) gaps.push('body is not skinned')
    const dict = b.morphTargetDictionary ?? {}
    for (const n of MORPHS) if (!(n in dict)) gaps.push(`morph ${n}`)
  }
  return gaps
}

/** Log the triangle count, bones and morphs of a loaded GLB, and every contract gap as an error. */
function reportModel(file: string, root: THREE.Object3D): void {
  const gaps = contractGaps(root)
  let tris = 0
  root.traverse((o) => {
    const m = o as THREE.Mesh
    if (m.isMesh) tris += (m.geometry.index ? m.geometry.index.count : m.geometry.getAttribute('position').count) / 3
  })
  if (gaps.length) console.error(`[cast] ${file} breaks the rig contract: missing ${gaps.join(', ')}`)
  else console.info(`[cast] ${file}: GLB loaded, ${tris} triangles, ${BONES.length} contract bones, ${MORPHS.length} morphs`)
}

function prepModel(root: THREE.Object3D, envMap: THREE.Texture | null, coat: string, style: Style): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    if ((m as THREE.SkinnedMesh).isSkinnedMesh) {
      const n = rebindNeutralWeights(m as THREE.SkinnedMesh)
      if (n > 0) console.info(`[cast] ${m.name}: re-bound ${n} vertices from neutral_bone`)
      if (m.name.startsWith('body')) {
        const l = limitLimbWeights(m as THREE.SkinnedMesh)
        if (l > 0) console.info(`[cast] ${m.name}: limb weights limited on ${l} vertices`)
      }
    }
    m.castShadow = m.name !== 'whiskers' && !m.name.startsWith('eye')
    m.receiveShadow = false
    m.frustumCulled = false // skinned + root motion: bounds are unreliable
    // one depth material per shader config: the shadow pass otherwise shares one between morphing bodies,
    // plain parts and static props and rebuilds its program on every switch
    m.customDepthMaterial = depthMaterial(m)
    const mats = Array.isArray(m.material) ? m.material : [m.material]
    for (const mat of mats) {
      const std = mat as THREE.MeshStandardMaterial
      if (std.isMeshStandardMaterial && envMap && (m.name.startsWith('eye') || std.metalness > 0.5)) {
        std.envMap = envMap
        std.envMapIntensity = m.name.startsWith('eye') ? 0.9 : 1.4
      }
      // whiskers are thin double-sided ribbons: swept back along the cheek (the growl) they show their unlit side
      // and read as a dark beaded streak from the eye; an emissive floor keeps them pale from any side
      if (std.isMeshStandardMaterial && m.name === 'whiskers') std.emissive.copy(std.color).multiplyScalar(WHISKER_GLOW)
    }
  })
  // hero bodies (primitive extra cbFacet): smooth normals blended with the facet normal (src/render/cat/facets.ts)
  applyFacetShadingTo(root)
  // a painted catchlight on every iris (src/render/cat/eyes.ts)
  applyCatchlightTo(root)
  // shut lids read as lids: a lash line on the free edge and lit fur above it (src/render/cat/eyes.ts)
  applyLidShadingTo(root)
  // coat contrast and rim (src/render/cat/coatLook.ts): after the lid patch so body programs stay chained
  applyCoatLookTo(root, coatKindOf(style, coat))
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
  /** Loading poster: download progress of every GLB and coat texture. */
  report?: LoadReporter
}

export async function createCast(scene: THREE.Scene, opts: CastOptions): Promise<Cast> {
  const loader = new GLTFLoader()
  const loaded: string[] = []
  const fallback: string[] = []
  // every coat texture downloads alongside the GLBs (they used to wait for the GLBs, then for each other)
  const coats = new Map<string, Promise<THREE.Texture | null>>()
  const coatTex = (coat: string): Promise<THREE.Texture | null> => {
    let p = coats.get(coat)
    if (!p) coats.set(coat, (p = tryTexture(`${opts.base}coat_${coat}.jpg`, opts.report)))
    return p
  }
  if (!opts.debug) for (const coat of ['sleeper', ...layout.spectators.map((s) => s.coat)]) void coatTex(coat)
  const [mangoG, cashG, baseG] = opts.debug
    ? [null, null, null]
    : await Promise.all([
        tryLoad(loader, opts.base + 'mango.glb', opts.report),
        tryLoad(loader, opts.base + 'cash.glb', opts.report),
        tryLoad(loader, opts.base + 'cat_base.glb', opts.report),
      ])
  if (mangoG) reportModel('mango.glb', mangoG)
  if (cashG) reportModel('cash.glb', cashG)
  if (baseG) reportModel('cat_base.glb', baseG)
  // each lid vertex's distance from the lid's free edge (eyes.ts), before the merge joins the lids with the mouth
  for (const g of [mangoG, cashG, baseG]) if (g) prepareLidEdges(g)
  // fewer draw calls per cat; the base model before it is cloned, so every clone inherits the merge
  if (mangoG) mergeSkinnedParts(mangoG, false)
  if (cashG) mergeSkinnedParts(cashG, false)
  if (baseG) mergeSkinnedParts(baseG, true)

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
      shareSkeletons(model)
      const tex = await coatTex(coat)
      if (tex) applyCoat(model, tex)
      loaded.push(name)
    } else {
      model = buildDebugCat(DEBUG_COLORS[coat] ?? '#999')
      if (!opts.debug) {
        fallback.push(name)
        console.error(`[cast] ${name}: no GLB model, showing the debug skeleton (see the load error above)`)
      }
    }
    splitSharedMaterials(model)
    prepModel(model, opts.envMap, coat, style)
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
  const all = [mango, cash, sleeper, ...spectators]
  const culling = new CastCulling()
  for (const a of all) {
    const spectator = spectators.includes(a)
    // spectators: a contact blob instead of shadow-map draws. Fighters and the sleeper keep the key shadow
    // and also get a darker hood contact blob so the paws sit on the dented metal.
    if (spectator)
      a.rig.root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) o.castShadow = false
      })
    const blob = spectator ? blobShadow('sitter') : blobShadow(a.style === 'sleeper' ? 'sleeper' : 'fighter')
    culling.add(a, blob)
  }
  culling.install(scene)
  return { mango, cash, sleeper, spectators, all, loaded, fallback, culling }
}
