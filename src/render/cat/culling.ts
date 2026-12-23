// View culling for the cast and the spectators' contact shadows (src/render/cat/cast.ts installs both).
import * as THREE from 'three'
import type { CatActor } from './actor.ts'
import { CLIPS, type ClipName } from './actions.ts'
import { render as budget } from '../../tuning.ts'

// ── blob shadows ────────────────────────────────────────────────────────────
// Spectators sit outside the key light's shadow box (or at its edge), so their shadow-map draws bought little.
// Each gets a soft contact blob instead: one shared radial-gradient texture, one shared material, a flat quad.
type BlobKind = 'sitter' | 'fighter' | 'sleeper'
const blobKits: Partial<Record<BlobKind, { geo: THREE.BufferGeometry; mat: THREE.MeshBasicMaterial }>> = {}
function blobSpec(kind: BlobKind) {
  if (kind === 'fighter') return budget.fighterBlob
  if (kind === 'sleeper') return budget.sleeperBlob
  return budget.blobShadow
}
export function blobShadow(kind: BlobKind = 'sitter'): THREE.Mesh {
  let kit = blobKits[kind]
  if (!kit) {
    const n = 64
    const data = new Uint8Array(n * n * 4)
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const r = Math.min(1, Math.hypot(((x + 0.5) / n) * 2 - 1, ((y + 0.5) / n) * 2 - 1))
        data.fill(Math.round((1 - r * r) ** 2 * 255), (y * n + x) * 4, (y * n + x) * 4 + 4)
      }
    }
    const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat)
    tex.magFilter = THREE.LinearFilter
    tex.minFilter = THREE.LinearFilter
    tex.needsUpdate = true
    const B = blobSpec(kind)
    const mat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      alphaMap: tex,
      transparent: true,
      opacity: B.opacity,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -4,
    })
    mat.name = 'blob_shadow'
    kit = { geo: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mat }
    blobKits[kind] = kit
  }
  const blob = new THREE.Mesh(kit.geo, kit.mat)
  blob.name = 'blob_shadow'
  blob.userData.cbBlob = kind
  return blob
}

// ── view culling ────────────────────────────────────────────────────────────
// A cat out of the lens cost as much as one in it: pose, IK, a bone-texture upload and its shadow draws. Each cat
// gets a fixed sphere around its hips (rest reach x render.cullSphere, sized from measured poses with room for a
// lunge while culled), tested against the camera of every render. A culled cat hides its model root (never the holder:
// the director uses holder.visible as an acting flag) and the director skips its pose and IK. Its clips run on
// show time anyway; it is re-posed every render.cullRefreshMs so springs, blinks and the cull test stay current,
// and the render it comes back in it is caught up (posed, IK) before anything is drawn.

/** Clips that carry a cat further than the padding (sim-driven root motion): never culled while they run. */
const ROOT_MOTION = new Set<ClipName>(['launch', 'inBoxes', 'knockedOff', 'flee', 'startle'])
/** 60 Hz steps of chain settling after a catch-up (100 ms): the loop hangs before the cat is drawn again. */
const CHAIN_SETTLE_STEPS = 6

interface CullState {
  actor: CatActor
  hips: THREE.Object3D | null
  radius: number
  culled: boolean
  /** show time the director last asked about, and the last one the cat was posed at */
  now: number
  posedAt: number
  blob: THREE.Mesh | null
  /** hips at rest in the model frame, and the lowest hip height seen (the seat the blob lies on) */
  restHips: THREE.Vector3
  seatY: number
}

const _c = new THREE.Vector3()
const _sphere = new THREE.Sphere()

export class CastCulling {
  /** Off: every cat is posed and drawn every frame, as before culling existed (A/B checks). */
  enabled = true
  private active = false
  private readonly states: CullState[] = []
  private readonly byActor = new Map<CatActor, CullState>()
  private readonly frustum = new THREE.Frustum()
  private readonly pv = new THREE.Matrix4()

  add(actor: CatActor, blob: THREE.Mesh | null = null): void {
    const rig = actor.rig
    const hips = rig.bone('pelvis') ?? null
    const restHips = rig.restModelPos('pelvis')
    let reach = 0
    for (const name of rig.rest.keys()) reach = Math.max(reach, rig.restModelPos(name, _c).distanceTo(restHips))
    const k = actor.style === 'spectator' || actor.style === 'sleeper' ? budget.cullSphere.sitter : budget.cullSphere.fighter
    const s: CullState = { actor, hips, radius: reach * k, culled: false, now: 0, posedAt: -Infinity, blob, restHips, seatY: Infinity }
    if (blob) rig.root.add(blob)
    this.states.push(s)
    this.byActor.set(actor, s)
  }

  /** Culled cats currently hidden (diagnostics). */
  hidden(): string[] {
    return this.states.filter((s) => s.culled).map((s) => s.actor.name)
  }

  /** Show a cat the last shot culled, so a reset can pose and measure it before the next camera sees it. */
  reveal(a: CatActor): void {
    const s = this.byActor.get(a)
    if (s) s.culled = false
    a.rig.root.visible = true
    if (a.chain) a.chain.mesh.visible = true
  }

  /**
   * Director, before update() and before solveContacts(): true when the cat was out of view at the last render
   * and its work can wait. Clips that end meanwhile are retired exactly as update() would have.
   */
  skip(a: CatActor, now: number): boolean {
    const s = this.byActor.get(a)
    if (!s || !this.enabled) return false
    this.active = true
    s.now = now
    if (s.culled && now >= s.posedAt && now - s.posedAt < budget.cullRefreshMs) {
      const t = a.animTime(now)
      for (let i = a.clips.length - 1; i >= 0; i--) {
        const c = a.clips[i]!
        if (t - c.start > CLIPS[c.name].dur) a.clips.splice(i, 1)
      }
      return true
    }
    s.posedAt = now
    return false
  }

  /** Chain this in front of every render of `scene` (the test needs the camera that is about to draw). */
  install(scene: THREE.Scene): void {
    const prev = scene.onBeforeRender
    scene.onBeforeRender = (renderer, sc, camera, geometry, material, group) => {
      prev.call(scene, renderer, sc, camera, geometry, material, group)
      this.beforeRender(camera)
    }
  }

  beforeRender(camera: THREE.Camera): void {
    if (!this.active) return
    this.pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this.frustum.setFromProjectionMatrix(this.pv)
    for (const s of this.states) {
      const a = s.actor
      if (!a.holder.visible) continue // not drawn anyway; the director brings it back
      const hips = s.hips ? _c.setFromMatrixPosition(s.hips.matrixWorld) : a.holder.getWorldPosition(_c)
      const inView =
        !this.enabled || a.stance === 'free' || a.clips.some((c) => ROOT_MOTION.has(c.name)) || this.frustum.intersectsSphere(_sphere.set(hips, s.radius))
      if (inView && s.culled) this.catchUp(s)
      else if (!inView && !s.culled) {
        s.culled = true
        a.rig.root.visible = false
        if (a.chain) a.chain.mesh.visible = false
      }
      if (s.blob && !s.culled) this.placeBlob(s)
    }
  }

  private catchUp(s: CullState): void {
    const a = s.actor
    s.culled = false
    a.rig.root.visible = true
    if (a.chain) a.chain.mesh.visible = true
    // pose it the way the director would have: 100 ms steps over the last few hundred ms (springs and blinks
    // carry on as if it had never left, and the velocity trackers see a normal frame), then this frame, then IK
    const now = s.now
    if (now > s.posedAt) {
      for (let t = Math.max(s.posedAt + 100, now - 400); t < now; t += 100) a.update(t)
      a.update(now)
      s.posedAt = now
    }
    a.solveContacts()
    a.holder.updateMatrixWorld(true)
    if (a.chain) {
      // The chain's verlet ring only moved in clamped 50 ms steps on the 250 ms refreshes while the cat was hidden,
      // so it trails the neck (a teleport such as the victory placement leaves it tangled behind the chest).
      // Re-seat it on the posed neck and let it settle into its hang for 100 ms before the first frame back.
      a.chain.reset()
      for (let k = 0; k < CHAIN_SETTLE_STEPS; k++) a.chain.update(1000 / 60)
      a.chain.mesh.updateMatrixWorld()
    }
  }

  private placeBlob(s: CullState): void {
    const b = s.blob!
    const a = s.actor
    // a fleeing spectator leaves the seat it was grounded on; the blob stays behind and hides
    b.visible = a.stance !== 'free'
    if (!b.visible) return
    const kind = (b.userData.cbBlob as BlobKind | undefined) ?? 'sitter'
    const B = blobSpec(kind)
    const hips = s.hips ? a.rig.root.worldToLocal(_c.setFromMatrixPosition(s.hips.matrixWorld)) : _c.copy(s.restHips)
    s.seatY = Math.min(s.seatY, hips.y)
    // under the hips, a little ahead (front paws); shrinks as the cat leaves the seat (startle hop)
    const k = 1 - 0.45 * Math.min(1, (hips.y - s.seatY) / 0.3)
    b.position.set(hips.x, B.lift, hips.z + B.forward)
    b.scale.set(B.width * k, 1, B.length * k)
    b.updateMatrixWorld()
  }
}

