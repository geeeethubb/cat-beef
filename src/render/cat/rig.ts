// Binds the shared feline rig (assets-src/cat_contract.json) and applies poses expressed in the
// cat's REST MODEL FRAME: +X = the cat's left, +Y = up, +Z = forward. Angles in degrees:
//   rx (pitch about +X): + tips the bone's front DOWN (nose down, jaw open, paw curls under)
//   ry (yaw about +Y):   + turns toward the cat's LEFT
//   rz (roll about +Z):  + lifts the cat's LEFT side (head tilts toward its right shoulder)
// A rotation for bone b is applied as  local = P⁻¹ · Δ · P · L,  where L is the rest local rotation
// and P the parent's rest model-space rotation, so authoring never depends on Blender bone rolls.
import * as THREE from 'three'
import contract from '../../../assets-src/cat_contract.json'

export const BONES = contract.bones.map((b) => b.name)
export const MORPHS = contract.morphTargets.names

export interface Joint {
  rx?: number
  ry?: number
  rz?: number
}

interface Rest {
  bone: THREE.Object3D
  restQuat: THREE.Quaternion
  restPos: THREE.Vector3
  restScale: THREE.Vector3
  parentRest: THREE.Quaternion
  parentRestInv: THREE.Quaternion
  /** Rest position in model space. */
  modelPos: THREE.Vector3
}

const DEG = Math.PI / 180
const _e = new THREE.Euler()
const _q = new THREE.Quaternion()
const _q2 = new THREE.Quaternion()
const _v = new THREE.Vector3()
const _m = new THREE.Matrix4()

export class CatRig {
  readonly root: THREE.Object3D
  readonly rest = new Map<string, Rest>()
  readonly morphs = new Map<string, Array<{ mesh: THREE.Mesh; index: number }>>()
  readonly meshes: THREE.Mesh[] = []
  readonly missing: string[] = []

  constructor(root: THREE.Object3D) {
    this.root = root
    root.updateMatrixWorld(true)
    const rootInvQ = new THREE.Quaternion()
    root.getWorldQuaternion(rootInvQ).invert()
    const rootInvM = _m.copy(root.matrixWorld).invert()
    const modelQuat = (o: THREE.Object3D): THREE.Quaternion => {
      const q = new THREE.Quaternion()
      o.getWorldQuaternion(q)
      return rootInvQ.clone().multiply(q)
    }
    for (const name of BONES) {
      const bone = root.getObjectByName(name)
      if (!bone) {
        this.missing.push(name)
        continue
      }
      const parentRest = bone.parent ? modelQuat(bone.parent) : new THREE.Quaternion()
      const wp = new THREE.Vector3()
      bone.getWorldPosition(wp)
      this.rest.set(name, {
        bone,
        restQuat: bone.quaternion.clone(),
        restPos: bone.position.clone(),
        restScale: bone.scale.clone(),
        parentRest,
        parentRestInv: parentRest.clone().invert(),
        modelPos: wp.applyMatrix4(rootInvM),
      })
    }
    root.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      this.meshes.push(mesh)
      const dict = mesh.morphTargetDictionary
      if (!dict) return
      for (const [k, index] of Object.entries(dict)) {
        const list = this.morphs.get(k) ?? []
        list.push({ mesh, index })
        this.morphs.set(k, list)
      }
    })
  }

  has(name: string): boolean {
    return this.rest.has(name)
  }

  bone(name: string): THREE.Object3D | undefined {
    return this.rest.get(name)?.bone
  }

  /** Rest joint position in model space (metres). */
  restModelPos(name: string, out = new THREE.Vector3()): THREE.Vector3 {
    const r = this.rest.get(name)
    return r ? out.copy(r.modelPos) : out.set(0, 0, 0)
  }

  /** Reset every contract bone to its rest transform. */
  resetPose(): void {
    for (const r of this.rest.values()) {
      r.bone.quaternion.copy(r.restQuat)
      r.bone.position.copy(r.restPos)
      r.bone.scale.copy(r.restScale)
    }
  }

  /** Apply a model-frame rotation (degrees) on top of the rest rotation. */
  rotate(name: string, j: Joint): void {
    const r = this.rest.get(name)
    if (!r) return
    _e.set((j.rx ?? 0) * DEG, (j.ry ?? 0) * DEG, (j.rz ?? 0) * DEG, 'YXZ')
    _q.setFromEuler(_e)
    r.bone.quaternion.copy(r.parentRestInv).multiply(_q).multiply(r.parentRest).multiply(r.restQuat)
  }

  /** Apply a model-frame rotation given as a quaternion. */
  rotateQ(name: string, q: THREE.Quaternion): void {
    const r = this.rest.get(name)
    if (!r) return
    r.bone.quaternion.copy(r.parentRestInv).multiply(q).multiply(r.parentRest).multiply(r.restQuat)
  }

  /** Offset a bone's position by a model-frame vector (metres). */
  offset(name: string, x: number, y: number, z: number): void {
    const r = this.rest.get(name)
    if (!r) return
    _v.set(x, y, z).applyQuaternion(r.parentRestInv)
    r.bone.position.copy(r.restPos).add(_v)
  }

  scale(name: string, s: number, sy = s, sz = s): void {
    const r = this.rest.get(name)
    if (!r) return
    r.bone.scale.set(r.restScale.x * s, r.restScale.y * sy, r.restScale.z * sz)
  }

  morph(name: string, w: number): void {
    const list = this.morphs.get(name)
    if (!list) return
    for (const { mesh, index } of list) {
      const inf = mesh.morphTargetInfluences
      if (inf) inf[index] = w
    }
  }

  /** World position of a bone or socket. */
  worldPos(name: string, out = new THREE.Vector3()): THREE.Vector3 {
    const r = this.rest.get(name)
    if (!r) return out.set(0, 0, 0)
    return r.bone.getWorldPosition(out)
  }

  /**
   * Convert a world-space direction into the rest-model frame of `name`'s parent chain, i.e. the frame
   * in which rotate() angles for `name` are expressed, relative to the parent's CURRENT orientation.
   */
  dirInJointFrame(name: string, worldDir: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
    const r = this.rest.get(name)
    if (!r || !r.bone.parent) return out.copy(worldDir)
    r.bone.parent.getWorldQuaternion(_q2)
    out.copy(worldDir).applyQuaternion(_q2.invert())
    return out.applyQuaternion(r.parentRest)
  }
}

/** Build a stand-in skeleton (Object3D joints + simple limb meshes) from the contract, for animation work before the GLB exists. */
export function buildDebugCat(color = '#d8873a'): THREE.Group {
  const root = new THREE.Group()
  root.name = 'debug-cat'
  const byName = new Map<string, THREE.Object3D>()
  const world = new Map<string, THREE.Vector3>()
  for (const b of contract.bones) world.set(b.name, new THREE.Vector3(...(b.pos as [number, number, number])))
  const mat = new THREE.MeshLambertMaterial({ color })
  const dark = new THREE.MeshLambertMaterial({ color: '#222' })
  for (const b of contract.bones) {
    const o = new THREE.Bone()
    o.name = b.name
    const p = world.get(b.name)!
    const parent = b.parent ? byName.get(b.parent) : undefined
    const pp = b.parent ? world.get(b.parent)! : new THREE.Vector3()
    o.position.copy(p).sub(pp)
    ;(parent ?? root).add(o)
    byName.set(b.name, o)
  }
  // Limb segments from each joint to its children.
  for (const b of contract.bones) {
    if (!b.parent || b.name.startsWith('socket')) continue
    const parent = byName.get(b.parent)!
    const a = world.get(b.parent)!
    const c = world.get(b.name)!
    const len = a.distanceTo(c)
    if (len < 0.005) continue
    const thick = b.parent.startsWith('tail') ? 0.016 : b.parent === 'head' ? 0.012 : 0.022
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(thick * 0.8, thick, len, 6), b.parent === 'head' ? dark : mat)
    seg.position.copy(c).sub(a).multiplyScalar(0.5)
    seg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), c.clone().sub(a).normalize())
    seg.castShadow = true
    parent.add(seg)
  }
  const head = byName.get('head')!
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 8), mat)
  skull.scale.set(1.05, 0.85, 1)
  skull.position.set(0, 0.012, 0.035)
  head.add(skull)
  const jaw = byName.get('jaw')!
  const jm = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.016, 0.06), dark)
  jm.position.set(0, -0.012, 0.035)
  jaw.add(jm)
  for (const s of ['L', 'R'] as const) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.05, 4), mat)
    ear.position.set(0, 0.022, 0)
    byName.get(`ear_${s}`)!.add(ear)
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 6), new THREE.MeshBasicMaterial({ color: '#e6c62e' }))
    byName.get(`eye_${s}`)!.add(eye)
  }
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.22, 4, 10), mat)
  body.rotation.x = Math.PI / 2
  body.position.set(0, 0.0, 0.08)
  byName.get('spine')!.add(body)
  root.traverse((o) => ((o as THREE.Mesh).castShadow = true))
  return root
}
