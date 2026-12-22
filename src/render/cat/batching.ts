// Draw-call and program-switch savings for the cat models, applied at load (src/render/cat/cast.ts). Each one
// leaves the picture unchanged: same vertices, weights, materials and bones, only fewer meshes, skeleton
// uploads and shader-program lookups per frame.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/** The mesh properties three.js builds a different shader program for (skinning, morph layout, vertex colours). */
export function shaderConfig(m: THREE.Mesh): string {
  const g = m.geometry
  const morph = g.morphAttributes.position ?? g.morphAttributes.normal ?? g.morphAttributes.color
  const flags = [(m as THREE.SkinnedMesh).isSkinnedMesh === true, (m as THREE.InstancedMesh).isInstancedMesh === true]
  return [...flags, morph?.length ?? 0, !!g.morphAttributes.position, !!g.morphAttributes.normal, !!g.morphAttributes.color, g.attributes.color?.itemSize ?? 0, !!g.attributes.tangent].join('|')
}

const depthMaterials = new Map<string, THREE.MeshDepthMaterial>()
export function depthMaterial(m: THREE.Mesh): THREE.MeshDepthMaterial {
  const key = shaderConfig(m)
  let d = depthMaterials.get(key)
  if (!d) {
    d = new THREE.MeshDepthMaterial() // what WebGLShadowMap uses by default
    d.name = `cat_depth:${key}`
    depthMaterials.set(key, d)
  }
  return d
}

/**
 * A material drawn by meshes of different shader configs (Cash's fur: the morphing body and the plain lids and
 * mouth) makes three.js look its program up again on every switch, every frame. Give each extra config its own
 * copy (same parameters and textures, so the same picture).
 */
export function splitSharedMaterials(root: THREE.Object3D): number {
  const owner = new Map<THREE.Material, string>()
  const copies = new Map<string, THREE.Material>()
  root.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh || Array.isArray(m.material)) return
    const cfg = shaderConfig(m)
    const first = owner.get(m.material)
    if (first === undefined) owner.set(m.material, cfg)
    else if (first !== cfg) {
      const key = `${m.material.uuid}|${cfg}`
      let c = copies.get(key)
      if (!c) {
        c = m.material.clone()
        copies.set(key, c)
      }
      m.material = c
    }
  })
  return copies.size
}

/** Everything prepModel and applyCoat decide from a part's name, so merged parts are treated as before. */
export const partClass = (name: string, coat: boolean): string => [name.startsWith('eye'), name === 'whiskers', coat && name.startsWith('lid')].join(',')

/**
 * Draw calls: parts skinned to the same skeleton with the same material and no morph targets (the two eyes, the
 * two lids and, on a model that keeps its own texture, the lids with the mouth) become one mesh. Vertices,
 * weights, material and skeleton are unchanged, so the picture is the same; the rig only drives bones and the
 * body's morphs. `coat`: the lids will get a coat texture later, so they stay apart from the mouth.
 * Run it before cloning and before building the rig. Returns the number of draw calls saved.
 */
export function mergeSkinnedParts(root: THREE.Object3D, coat: boolean): number {
  const groups = new Map<string, THREE.SkinnedMesh[]>()
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh
    if (!m.isSkinnedMesh || !m.parent || !m.visible || Array.isArray(m.material) || m.name.startsWith('body')) return
    const g = m.geometry
    if (Object.keys(g.morphAttributes).length > 0 || g.groups.length > 0 || !g.index) return
    const key = [
      m.material.uuid,
      m.skeleton.uuid,
      m.parent.uuid,
      m.bindMode,
      m.renderOrder,
      m.layers.mask,
      [...m.position.toArray(), ...m.quaternion.toArray(), ...m.scale.toArray()].join(','),
      m.bindMatrix.elements.join(','),
      partClass(m.name, coat),
    ].join('|')
    const list = groups.get(key)
    if (list) list.push(m)
    else groups.set(key, [m])
  })
  let saved = 0
  for (const parts of groups.values()) {
    const first = parts[0]!
    if (parts.length < 2) continue
    const geo = mergeGeometries(
      parts.map((p) => p.geometry),
      false,
    )
    if (!geo) continue
    const merged = new THREE.SkinnedMesh(geo, first.material)
    merged.name = parts.map((p) => p.name).join('+')
    merged.position.copy(first.position)
    merged.quaternion.copy(first.quaternion)
    merged.scale.copy(first.scale)
    merged.renderOrder = first.renderOrder
    merged.layers.mask = first.layers.mask
    merged.userData = { ...first.userData }
    merged.bindMode = first.bindMode
    merged.bind(first.skeleton, first.bindMatrix)
    first.parent!.add(merged)
    for (const p of parts) p.removeFromParent()
    saved += parts.length - 1
  }
  return saved
}

/**
 * SkeletonUtils.clone gives every part its own Skeleton, and each one is uploaded as its own bone texture every
 * frame. Parts bound to the same bones with the same inverses share one again.
 */
export function shareSkeletons(root: THREE.Object3D): void {
  const seen: THREE.Skeleton[] = []
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh
    if (!m.isSkinnedMesh) return
    const s = m.skeleton
    const same = seen.find((k) => k.bones.length === s.bones.length && k.bones.every((b, i) => b === s.bones[i]) && k.boneInverses.every((inv, i) => inv.equals(s.boneInverses[i]!)))
    if (same) m.bind(same, m.bindMatrix)
    else seen.push(s)
  })
}

