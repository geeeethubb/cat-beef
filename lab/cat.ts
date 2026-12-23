// Cat asset lab: previews public/assets/cats/*.glb with the shared stage (lights, ACES, shadows)
// and the runtime's CatRig, so what is checked here is what the game binds.
//   ?view=combat|hero|turntable|face|expressions|coats|poses|stress|concept|checks   &cat=mango|cash|base
//   &set=0 (combat without the street set)  &pr=<pixel ratio override>  &capture=1 (hide buttons)
//   &recv=1 (cats receive shadows: the planned runtime change; default matches the game, off)
//   &bounce=1 (cat_base coats get emissive = coat texture x coats.json bounce, the warm bounce the
//   hero GLBs ship with; the proposed applyCoat change; default matches the game, off)
//   &fill=warm (the art director's warmer hemisphere fill)  &mat=normal|albedo (debug shading)
//   &src=<dir> (load the GLBs from another served folder, e.g. a scratch build)
// window.__lab = { ready, view(name), info() }
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { createStage, applyShot, shot } from '../src/render/stage.ts'
import { createWarmEnv } from '../src/render/envmap.ts'
import { CatRig, BONES, MORPHS, type Joint } from '../src/render/cat/rig.ts'
import { WHISKER_GLOW, limitLimbWeights, rebindNeutralWeights } from '../src/render/cat/cast.ts'
import { applyFacetShadingTo, facetAmount, softenBodyNormals } from '../src/render/cat/facets.ts'
import { applyCoatLookTo, coatKindOf } from '../src/render/cat/coatLook.ts'
import { applyCatchlightTo, applyLidShadingTo, prepareLidEdges } from '../src/render/cat/eyes.ts'
import layout from '../src/render/layout.json'

type V3 = [number, number, number]
type Kind = 'mango' | 'cash' | 'base'
interface CoatInfo {
  texture: string
  size: number
  iris: string
  glb: string
}
interface Pose {
  j?: Record<string, Joint>
  m?: Record<string, number>
}
interface Cat {
  kind: Kind
  coat: string
  holder: THREE.Group
  model: THREE.Object3D
  rig: CatRig
}
interface Cell {
  cat: Cat
  rect: [number, number, number, number] // x, y, w, h as fractions of the canvas, y from top
  cam: THREE.PerspectiveCamera
  label: string
}
interface View {
  cells: Cell[] | null // null = single full-frame camera (combat)
  cats: Cat[]
}

const DEG = Math.PI / 180
const q = new URLSearchParams(location.search)
if (q.get('capture') === '1') document.body.classList.add('capture')
const canvas = document.getElementById('view') as HTMLCanvasElement
const labelsEl = document.getElementById('labels') as HTMLDivElement
const barEl = document.getElementById('bar') as HTMLDivElement
const stage = createStage(canvas, { shadows: true })
const prOverride = Number(q.get('pr') ?? 0)
if (prOverride > 0) stage.renderScale = prOverride / Math.min(window.devicePixelRatio || 1, 1.5)
stage.resize()
const env = createWarmEnv(stage.renderer)
// &fill=warm previews the art director's proposed warmer hemisphere fill (stage owner's call)
if (q.get('fill') === 'warm') {
  stage.lights.hemi.color.set('#b39a84')
  stage.lights.hemi.groundColor.set('#5a4030')
}
// &src=<dir> loads the GLBs from another folder served by Vite (e.g. a build's scratch output)
const BASE = new URL(q.get('src') ?? '/assets/cats/', location.origin).href
const errors: string[] = []
const HOOD: V3 = [0, 0.985, 0.32]

// ── assets ────────────────────────────────────────────────────────────────
const loader = new GLTFLoader()
async function loadGlb(name: string): Promise<{ scene: THREE.Group; bytes: number } | null> {
  try {
    const res = await fetch(BASE + name)
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`)
    const buf = await res.arrayBuffer()
    const g = await loader.parseAsync(buf, BASE)
    return { scene: g.scene, bytes: buf.byteLength }
  } catch (e) {
    errors.push(String(e))
    return null
  }
}
const texLoader = new THREE.TextureLoader()
const texCache = new Map<string, THREE.Texture>()
async function coatTexture(file: string): Promise<THREE.Texture | null> {
  if (texCache.has(file)) return texCache.get(file)!
  try {
    const t = await texLoader.loadAsync(BASE + file)
    t.colorSpace = THREE.SRGBColorSpace
    t.flipY = false
    t.anisotropy = 4
    texCache.set(file, t)
    return t
  } catch (e) {
    errors.push(`texture ${file}: ${String(e)}`)
    return null
  }
}

const [manifest, mangoG, cashG, baseG] = await Promise.all([
  fetch(BASE + 'coats.json')
    .then((r) => r.json() as Promise<{ coats: Record<string, CoatInfo>; bounce?: V3 }>)
    .catch((e) => {
      errors.push('coats.json: ' + String(e))
      return { coats: {} as Record<string, CoatInfo>, bounce: undefined as V3 | undefined }
    }),
  loadGlb('mango.glb'),
  loadGlb('cash.glb'),
  loadGlb('cat_base.glb'),
])
const templates: Record<Kind, { scene: THREE.Group; bytes: number } | null> = { mango: mangoG, cash: cashG, base: baseG }
const COATS = manifest.coats
const BOUNCE: V3 | null = q.get('bounce') === '1' ? (manifest.bounce ?? [0.085, 0.063, 0.042]) : null

function partOf(o: THREE.Object3D): string {
  return String(o.userData.cb_part ?? o.userData.name ?? o.name)
}

const RECEIVE = q.get('recv') === '1'
/** &soft=0: the export's plane normals, without the runtime's zone softening (src/render/cat/facets.ts SOFTEN). */
const SOFT = q.get('soft') !== '0'
/** Debug shading: &mat=normal (shading normals) | albedo (unlit coat) for the body, lids and mouth; &mat=clay (flat
 * grey clay on every part, no coat, the runtime's facet blend kept, one key light) | sil (flat black, white ground:
 * the silhouette) for judging the forms before the coats. */
const DEBUG_MAT = q.get('mat') ?? ''
const FORM_MAT = DEBUG_MAT === 'clay' || DEBUG_MAT === 'sil'
const CLAY = new THREE.MeshStandardMaterial({ color: '#9c9890', roughness: 0.92, metalness: 0, name: 'clay' })
const CLAY_EYE = new THREE.MeshStandardMaterial({ color: '#7d7a74', roughness: 0.5, metalness: 0, name: 'clay_eye' })
const SIL = new THREE.MeshBasicMaterial({ color: '#000000', name: 'sil' })
if (FORM_MAT) {
  // one key light: no sky/ground fill, rim or bounce fill (the clay shows the planes the key catches)
  stage.lights.hemi.intensity = DEBUG_MAT === 'clay' ? 0.32 : 0
  stage.lights.hemi.color.set('#ffffff')
  stage.lights.hemi.groundColor.set('#ffffff')
  stage.lights.rim.intensity = 0
  stage.lights.fill.intensity = 0
  stage.lights.key.color.set('#ffffff')
  stage.lights.key.intensity = 3.0
  stage.scene.background = new THREE.Color(DEBUG_MAT === 'sil' ? '#ffffff' : '#3a3a3c')
  stage.scene.fog = null
}
/** Vertices the runtime weight patches changed per template mesh (0 = the export already carries them). */
const weightPatches: Record<string, { neutral: number; limb: number }> = {}

/** The runtime cast's mesh prep (src/render/cat/cast.ts prepModel), plus the guide hidden. */
function prep(root: THREE.Object3D, kind: Kind): void {
  root.traverse((o) => {
    if (o.userData.cb_guide) o.visible = false
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    if ((m as THREE.SkinnedMesh).isSkinnedMesh) {
      const sm = m as THREE.SkinnedMesh
      const neutral = rebindNeutralWeights(sm)
      const limb = m.name.startsWith('body') ? limitLimbWeights(sm) : 0
      const key = `${kind}:${m.name}`
      const prev = weightPatches[key] ?? { neutral: 0, limb: 0 }
      weightPatches[key] = { neutral: prev.neutral + neutral, limb: prev.limb + limb }
    }
    m.castShadow = m.name !== 'whiskers' && !m.name.startsWith('eye')
    m.receiveShadow = RECEIVE
    if (FORM_MAT) {
      // whiskers are sub-pixel at phone size and only clutter the form: hidden in clay and silhouette
      if (m.name === 'whiskers') m.visible = false
      const src = m.material as THREE.MeshStandardMaterial
      const base = DEBUG_MAT === 'sil' ? SIL : m.name.startsWith('eye') ? CLAY_EYE : CLAY
      const mat = base.clone()
      mat.side = src.side
      m.material = mat
      m.castShadow = DEBUG_MAT === 'clay' && m.name !== 'whiskers' && !m.name.startsWith('eye')
    } else if (DEBUG_MAT && /^(body|lid|mouth)/.test(m.name)) {
      const src = m.material as THREE.MeshStandardMaterial
      m.material = DEBUG_MAT === 'normal' ? new THREE.MeshNormalMaterial() : new THREE.MeshBasicMaterial({ map: src.map, side: src.side })
    }
    m.frustumCulled = false
    const mats = Array.isArray(m.material) ? m.material : [m.material]
    for (const mat of mats) {
      const std = mat as THREE.MeshStandardMaterial
      if (std.isMeshStandardMaterial && (m.name.startsWith('eye') || std.metalness > 0.5)) {
        std.envMap = env
        std.envMapIntensity = m.name.startsWith('eye') ? 0.9 : 1.4
      }
      // the runtime's whisker floor (cast.ts prepModel)
      if (std.isMeshStandardMaterial && m.name === 'whiskers') std.emissive.copy(std.color).multiplyScalar(WHISKER_GLOW)
    }
  })
  // the runtime's facet blend on hero bodies (cast.ts prepModel); &facet=<0..1> overrides the GLB's amount
  if (!DEBUG_MAT || DEBUG_MAT === 'clay') {
    const f = q.get('facet')
    if (f !== null) root.traverse((o) => {
      const m = o as THREE.Mesh
      if (m.isMesh && m.name.startsWith('body')) m.geometry.userData.cbFacet = Number(f)
    })
    applyFacetShadingTo(root, { soften: SOFT })
  } else if (DEBUG_MAT === 'normal' && SOFT)
    root.traverse((o) => {
      const m = o as THREE.SkinnedMesh
      if (m.isSkinnedMesh && m.name.startsWith('body') && facetAmount(m.geometry) !== null) softenBodyNormals(m)
    })
  // the runtime's eye catchlight and lid shading (cast.ts prepModel); &lids=0 shows the lids unpatched
  if (!FORM_MAT) applyCatchlightTo(root)
  if (!FORM_MAT && !DEBUG_MAT && q.get('lids') !== '0') {
    prepareLidEdges(root)
    applyLidShadingTo(root)
  }
  if (!FORM_MAT && !DEBUG_MAT) applyCoatLookTo(root, coatKindOf(kind, kind === 'base' ? 'grey' : kind))
}

async function makeCat(kind: Kind, coat?: string): Promise<Cat | null> {
  const tpl = templates[kind]
  if (!tpl) return null
  const model = cloneSkinned(tpl.scene)
  const holder = new THREE.Group()
  holder.add(model)
  prep(model, kind)
  const want = coat ?? (kind === 'base' ? 'sleeper' : kind)
  const info = COATS[want]
  if (kind === 'base' && BOUNCE) {
    // preview of the proposed applyCoat change: the coat itself as a faint warm emissive
    model.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh || !/^(body|lid)/.test(m.name) || !(m.material as THREE.MeshStandardMaterial).isMeshStandardMaterial) return
      const c = (m.material as THREE.MeshStandardMaterial).clone()
      c.emissiveMap = c.map
      c.emissive.setRGB(...BOUNCE)
      m.material = c
    })
  }
  if (kind === 'base' && want !== 'sleeper' && info) {
    const tex = await coatTexture(info.texture)
    const tint = new THREE.Color(info.iris)
    model.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      const mat = m.material as THREE.MeshStandardMaterial
      // same meshes as the runtime's applyCoat: body and lids (the mouth keeps the embedded atlas)
      if ((m.name.startsWith('body') || m.name.startsWith('lid')) && tex) {
        const c = mat.clone()
        c.map = tex
        if (BOUNCE && c.isMeshStandardMaterial) c.emissiveMap = tex
        m.material = c
      } else if (mat.name === 'eye') {
        const c = mat.clone()
        c.color.copy(tint)
        c.emissive.copy(tint).multiplyScalar(0.28)
        m.material = c
      }
    })
  }
  stage.scene.add(holder)
  return { kind, coat: want, holder, model, rig: new CatRig(model) }
}

function pose(cat: Cat, p: Pose): void {
  cat.rig.resetPose()
  for (const m of MORPHS) cat.rig.morph(m, 0)
  for (const [b, j] of Object.entries(p.j ?? {})) cat.rig.rotate(b, j)
  for (const [m, w] of Object.entries(p.m ?? {})) cat.rig.morph(m, w)
  cat.holder.updateMatrixWorld(true)
}

function place(cat: Cat, pos: V3, yawDeg: number): void {
  cat.holder.position.set(...pos)
  cat.holder.rotation.set(0, yawDeg * DEG, 0)
  cat.holder.updateMatrixWorld(true)
}

/** Camera looking at `target` from yaw/pitch (degrees, yaw 0 = from the cat's front when the cat yaw is 0). */
function frameCam(target: THREE.Vector3, yawDeg: number, pitchDeg: number, fitHeight: number, fovDeg = 24): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(fovDeg, 1, 0.02, 60)
  const dist = fitHeight / 2 / Math.tan((fovDeg * DEG) / 2)
  const dir = new THREE.Vector3(Math.sin(yawDeg * DEG) * Math.cos(pitchDeg * DEG), Math.sin(pitchDeg * DEG), Math.cos(yawDeg * DEG) * Math.cos(pitchDeg * DEG))
  cam.position.copy(target).addScaledVector(dir, dist)
  cam.lookAt(target)
  return cam
}

/** Camera that fits the POSED body (its skinned vertices) from yaw/pitch; aspect = cell w/h, pad = margin. */
function fitCam(cat: Cat, yawDeg: number, pitchDeg: number, aspect: number, fovDeg = 24, pad = 1.08): THREE.PerspectiveCamera {
  cat.holder.updateMatrixWorld(true)
  const pts: THREE.Vector3[] = []
  cat.model.traverse((o) => {
    const sm = o as THREE.SkinnedMesh
    if (!sm.isSkinnedMesh || !sm.name.startsWith('body')) return
    sm.skeleton.update()
    const n = sm.geometry.getAttribute('position').count
    for (let i = 0; i < n; i += 2) pts.push(sm.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(sm.matrixWorld))
  })
  const dir = new THREE.Vector3(Math.sin(yawDeg * DEG) * Math.cos(pitchDeg * DEG), Math.sin(pitchDeg * DEG), Math.cos(yawDeg * DEG) * Math.cos(pitchDeg * DEG))
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize()
  const up = new THREE.Vector3().crossVectors(dir, right)
  const box = new THREE.Box3().setFromPoints(pts)
  const c = box.getCenter(new THREE.Vector3())
  // centre the projected extent, then back off until every vertex is inside the frustum
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  const d = new THREE.Vector3()
  for (const p of pts) {
    d.subVectors(p, c)
    const x = d.dot(right), y = d.dot(up)
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y)
  }
  c.addScaledVector(right, (x0 + x1) / 2).addScaledVector(up, (y0 + y1) / 2)
  const tv = Math.tan((fovDeg * DEG) / 2)
  const th = tv * aspect
  let dist = 0
  for (const p of pts) {
    d.subVectors(p, c)
    const z = d.dot(dir)
    dist = Math.max(dist, z + (Math.abs(d.dot(right)) * pad) / th, z + (Math.abs(d.dot(up)) * pad) / tv)
  }
  const cam = new THREE.PerspectiveCamera(fovDeg, aspect, 0.02, 60)
  cam.position.copy(c).addScaledVector(dir, dist)
  cam.lookAt(c)
  return cam
}

function headTarget(cat: Cat, fwd = 0.03, up = -0.005): THREE.Vector3 {
  const p = cat.rig.restModelPos('head').add(new THREE.Vector3(0, up, fwd))
  return cat.model.localToWorld(p)
}

// ── poses ─────────────────────────────────────────────────────────────────
const STANDOFF_MANGO: Pose = {
  j: { neck: { rx: 6 }, head: { rx: 8, rz: -6 }, ear_L: { rx: -14, rz: 8 }, ear_R: { rx: -14, rz: -8 }, lid_L: { rx: 16, rz: 10 }, lid_R: { rx: 16, rz: -10 }, tail_1: { rx: -30 }, tail_2: { rx: -18 }, tail_3: { rx: -10 } },
  m: { brow_angry: 0.85, snarl: 0.35, cheek_puff_L: 0.2, cheek_puff_R: 0.2 },
}
const STANDOFF_CASH: Pose = {
  j: { neck: { rx: 4 }, head: { rx: 4, rz: 14 }, jaw: { rx: 6 }, ear_L: { rx: -6 }, ear_R: { rx: -20, rz: -12 }, lid_L: { rx: 22, rz: 12 }, lid_R: { rx: 22, rz: -12 }, tail_1: { rx: -40 }, tail_2: { rx: -20 }, tail_4: { rx: 20 }, tail_5: { rx: 30 } },
  m: { brow_angry: 0.8, smug: 0.7, snarl: 0.25 },
}
const EXPRESSIONS: Array<[string, Pose]> = [
  ['neutral', {}],
  ['mouth 35° + snarl', { j: { jaw: { rx: 35 } }, m: { snarl: 1 } }],
  ['blink (lids 58°)', { j: { lid_L: { rx: 58 }, lid_R: { rx: 58 } } }],
  ['angry lids + brow', { j: { lid_L: { rx: 22, rz: 16 }, lid_R: { rx: 22, rz: -16 } }, m: { brow_angry: 1, nose_wrinkle: 0.6 } }],
  ['cheek puff', { m: { cheek_puff_L: 1, cheek_puff_R: 1, mouth_wu: 0.6 } }],
  ['smug', { j: { lid_L: { rx: 26 }, lid_R: { rx: 30 }, head: { rx: -6, rz: 8 } }, m: { smug: 1, brow_up: 0.3 } }],
]
const POSES: Array<[string, Pose, 'head' | 'body']> = [
  ['jaw 35°', { j: { jaw: { rx: 35 } } }, 'head'],
  ['head roll 24°', { j: { head: { rz: 24 } } }, 'head'],
  ['ears back', { j: { ear_L: { rx: -48, rz: -20 }, ear_R: { rx: -48, rz: 20 } } }, 'head'],
  ['lids closed + tilt', { j: { lid_L: { rx: 58, rz: 14 }, lid_R: { rx: 58, rz: -14 } } }, 'head'],
  ['paw lifted', { j: { scapula_L: { rx: -10 }, upperarm_L: { rx: -50 }, forearm_L: { rx: 85 }, paw_L: { rx: 40 } } }, 'body'],
  ['all morphs 0.6', { m: Object.fromEntries(MORPHS.map((m) => [m, 0.6])) }, 'head'],
  ['hackles (fight fur up)', { m: { hackles: 1 } }, 'body'],
  ['smug_L (left corner)', { j: { lid_L: { rx: 30 }, lid_R: { rx: 26 }, head: { rx: -6, rz: -8 } }, m: { smug_L: 1, brow_up: 0.3 } }, 'head'],
]
const STRESS: Array<[string, Pose, 'head' | 'body']> = [
  ['head yaw 50° + pitch', { j: { neck: { ry: 25, rx: -10 }, head: { ry: 25, rx: -15 } } }, 'body'],
  ['crouch', { j: { pelvis: { rx: 8 }, thigh_L: { rx: -35 }, thigh_R: { rx: -35 }, shin_L: { rx: 60 }, shin_R: { rx: 60 }, hock_L: { rx: -45 }, hock_R: { rx: -45 }, upperarm_L: { rx: -25 }, upperarm_R: { rx: -25 }, forearm_L: { rx: 30 }, forearm_R: { rx: 30 } } }, 'body'],
  ['swipe (shoulder fwd)', { j: { scapula_L: { rx: -25, rz: 10 }, upperarm_L: { rx: -95, rz: 15 }, forearm_L: { rx: 20 }, paw_L: { rx: -20 }, spine: { rz: -8 }, chest: { rz: -10 } } }, 'body'],
  ['spine twist + tail curl', { j: { spine: { ry: 18 }, chest: { ry: 14 }, tail_1: { rx: -50 }, tail_2: { rx: -25 }, tail_3: { ry: 30 }, tail_4: { ry: 40 }, tail_5: { ry: 40 }, tail_6: { ry: 40 } } }, 'body'],
  ['jaw 35° + head roll', { j: { jaw: { rx: 35 }, head: { rz: -24, rx: 10 } }, m: { snarl: 1, cheek_puff_L: 0.5 } }, 'head'],
  ['hind leg kick', { j: { thigh_R: { rx: 40 }, shin_R: { rx: -30 }, hock_R: { rx: 50 }, foot_R: { rx: 30 } } }, 'body'],
]

// Concept-art poses (art 01/02/04/05/06/08) as deformation stress tests; the runtime can lift these.
// No IK here: paws may leave the ground, the point is how the skin holds.
const CONCEPT: Array<[string, Pose, number]> = [
  ['01 wide stance', { j: { chest: { rx: 6 }, neck: { rx: 18 }, head: { rx: -14, rz: 10 }, scapula_L: { rz: 6 }, scapula_R: { rz: -6 }, upperarm_L: { rz: 16, rx: -6 }, upperarm_R: { rz: -16, rx: -6 }, forearm_L: { rz: -12 }, forearm_R: { rz: 12 }, paw_L: { rz: -4 }, paw_R: { rz: 4 }, thigh_L: { rz: 10 }, thigh_R: { rz: -10 }, shin_L: { rz: -6 }, shin_R: { rz: 6 }, ear_R: { rx: -30, rz: -20 }, tail_1: { rx: -20 }, tail_5: { rx: 40 } }, m: { brow_angry: 1, snarl: 0.6, smug: 0.4 } }, -30],
  ['02 arched back', { j: { pelvis: { rx: 10 }, spine: { rx: 16 }, chest: { rx: 6 }, neck: { rx: -16 }, head: { rx: -12, ry: 8 }, jaw: { rx: 24 }, upperarm_L: { rx: -46, rz: 8 }, upperarm_R: { rx: -46, rz: -8 }, forearm_L: { rx: 12 }, forearm_R: { rx: 12 }, paw_L: { rx: 8 }, paw_R: { rx: 8 }, thigh_L: { rz: 6 }, thigh_R: { rz: -6 }, shin_L: { rx: -8 }, shin_R: { rx: -8 }, ear_L: { rx: -40, rz: -10 }, ear_R: { rx: -40, rz: 10 }, tail_1: { rx: -8 }, tail_2: { rx: -6 }, tail_3: { rx: 12 }, tail_4: { rx: 30 }, tail_5: { rx: 40 }, tail_6: { rx: 35 } }, m: { snarl: 1, brow_angry: 1, nose_wrinkle: 0.8, hackles: 1 } }, 70],
  ['04 flattened duck', { j: { pelvis: { rx: 6 }, chest: { rx: 8 }, neck: { rx: 10 }, head: { rx: -16 }, upperarm_L: { rx: 40, rz: 14 }, upperarm_R: { rx: 40, rz: -14 }, forearm_L: { rx: -78 }, forearm_R: { rx: -78 }, paw_L: { rx: 38 }, paw_R: { rx: 38 }, thigh_L: { rx: -48 }, thigh_R: { rx: -48 }, shin_L: { rx: 82 }, shin_R: { rx: 82 }, hock_L: { rx: -50 }, hock_R: { rx: -50 }, ear_L: { rx: -55, rz: -25 }, ear_R: { rx: -55, rz: 25 }, tail_1: { rx: 60 }, tail_2: { rx: 30 } }, m: { brow_up: 0.8, cheek_puff_L: 0.3, cheek_puff_R: 0.3 } }, -40],
  ['05 rear-up punch', { j: { pelvis: { rx: -48 }, spine: { rx: -6 }, chest: { rx: -2 }, neck: { rx: 26 }, head: { rx: 30, ry: -12 }, jaw: { rx: 26 }, scapula_L: { rx: -16 }, upperarm_L: { rx: -38 }, forearm_L: { rx: -34 }, paw_L: { rx: 24 }, upperarm_R: { rx: -10, rz: -8 }, forearm_R: { rx: 64 }, paw_R: { rx: 40 }, thigh_L: { rx: 34 }, thigh_R: { rx: 42 }, shin_L: { rx: 8 }, shin_R: { rx: 0 }, hock_L: { rx: -12 }, hock_R: { rx: -12 }, tail_1: { rx: 64 }, tail_2: { rx: 12 } }, m: { snarl: 1, brow_angry: 0.8 } }, -70],
  ['06 spread-eagle tumble', { j: { pelvis: { rz: 150 }, spine: { rz: 10 }, neck: { rx: -10 }, head: { rx: -25, rz: -20 }, jaw: { rx: 30 }, scapula_L: { rz: 20 }, scapula_R: { rz: -20 }, upperarm_L: { rz: 60, rx: -30 }, upperarm_R: { rz: -60, rx: -30 }, forearm_L: { rx: -20 }, forearm_R: { rx: -20 }, thigh_L: { rz: 50, rx: -20 }, thigh_R: { rz: -50, rx: -20 }, shin_L: { rx: 30 }, shin_R: { rx: 30 }, ear_L: { rx: -40 }, ear_R: { rx: -40 }, tail_1: { rx: 50 }, tail_2: { ry: 30 }, tail_3: { ry: 30 } }, m: { brow_up: 1, mouth_wu: 0.4 } }, -35],
  ['08 sit · raised paw', { j: { pelvis: { rx: -40 }, spine: { rx: -6 }, chest: { rx: 4 }, neck: { rx: 18 }, head: { rx: 18, rz: -8 }, upperarm_L: { rx: 32 }, forearm_L: { rx: 6 }, paw_L: { rx: 4 }, upperarm_R: { rx: -28, rz: -4 }, forearm_R: { rx: -54 }, paw_R: { rx: 70 }, thigh_L: { rx: -44, rz: 8 }, thigh_R: { rx: -44, rz: -8 }, shin_L: { rx: 120 }, shin_R: { rx: 120 }, hock_L: { rx: -66 }, hock_R: { rx: -66 }, tail_1: { rx: 85 }, tail_2: { rx: 30, ry: 25 }, tail_3: { ry: 25 }, tail_4: { ry: 20 } }, m: { smug: 0.8, brow_up: 0.3 } }, -35],
]

// Close-up deformation checks: [label, pose, cat yaw, camera pitch, fit height, target (model frame)]
const CHECKS: Array<[string, Pose, number, number, number, [number, number, number]]> = [
  ['jaw 35° · profile', { j: { jaw: { rx: 35 } } }, -90, 2, 0.21, [0, 0.31, 0.27]],
  ['jaw 35° + snarl · low', { j: { jaw: { rx: 35 } }, m: { snarl: 1 } }, -25, -14, 0.15, [0, 0.3, 0.28]],
  ['lids 58° · profile', { j: { lid_L: { rx: 58 }, lid_R: { rx: 58 } } }, -75, 4, 0.16, [0.02, 0.345, 0.27]],
  ['lids 58° + brow_angry', { j: { lid_L: { rx: 58, rz: 14 }, lid_R: { rx: 58, rz: -14 } }, m: { brow_angry: 1 } }, -30, 6, 0.14, [0, 0.35, 0.27]],
  ['ears back · rear', { j: { ear_L: { rx: -48, rz: -20 }, ear_R: { rx: -48, rz: 20 } } }, 150, 18, 0.22, [0, 0.36, 0.2]],
  ['paw lifted · shoulder', { j: { scapula_L: { rx: -10 }, upperarm_L: { rx: -50 }, forearm_L: { rx: 85 }, paw_L: { rx: 40 } } }, 60, 6, 0.36, [0.05, 0.17, 0.11]],
]

// ── views ─────────────────────────────────────────────────────────────────
let current: View = { cells: null, cats: [] }
let currentName = ''

function clearView(): void {
  for (const c of current.cats) stage.scene.remove(c.holder)
  current = { cells: null, cats: [] }
  labelsEl.innerHTML = ''
}

function grid(cols: number, rows: number, i: number): [number, number, number, number] {
  const w = 1 / cols
  const h = 1 / rows
  return [(i % cols) * w, Math.floor(i / cols) * h, w, h]
}

function label(rect: [number, number, number, number], text: string): void {
  const d = document.createElement('div')
  d.style.left = `${rect[0] * 100}%`
  d.style.top = `${rect[1] * 100}%`
  d.textContent = text
  labelsEl.appendChild(d)
}

let setHandles: unknown = null
let setGroup: THREE.Object3D | null = null
async function ensureSet(): Promise<void> {
  if (setGroup || q.get('set') === '0') return
  try {
    const mod = await import('../src/render/set/loadSet.ts')
    const g = new THREE.Group()
    g.name = 'set'
    stage.scene.add(g)
    const h = await mod.loadSet(g as unknown as THREE.Scene, new URL('/assets/set/', location.origin).href, [...mod.SET_FILES])
    setHandles = h
    if (h.loaded.length > 0) setGroup = g
    else stage.scene.remove(g)
  } catch (e) {
    errors.push('set: ' + String(e))
  }
  if (!setGroup) {
    // stand-in hood so contact shadows read
    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.06, 1.5), new THREE.MeshStandardMaterial({ color: '#3b2622', roughness: 0.45, metalness: 0.3 }))
    hood.position.set(0, 0.955, 0.47)
    hood.receiveShadow = true
    stage.scene.add(hood)
    setGroup = hood
  }
}

async function buildView(name: string): Promise<View> {
  const kind = (q.get('cat') as Kind) ?? 'mango'
  const cats: Cat[] = []
  const cells: Cell[] = []
  const add = async (k: Kind, coat?: string): Promise<Cat | null> => {
    const c = await makeCat(k, coat)
    if (c) cats.push(c)
    return c
  }
  if (setGroup) setGroup.visible = name === 'combat' || name === 'hero'
  if (name === 'combat') {
    await ensureSet()
    if (setGroup) setGroup.visible = true
    const F = layout.fighters
    const m = await add('mango')
    const c = await add('cash')
    const rest = q.get('pose') === 'rest'
    if (m) {
      place(m, F.mango.pos as V3, F.mango.yawDeg)
      pose(m, rest ? {} : STANDOFF_MANGO)
    }
    if (c) {
      place(c, F.cash.pos as V3, F.cash.yawDeg)
      pose(c, rest ? {} : STANDOFF_CASH)
    }
    applyShot(stage.camera, shot('combat'))
    return { cells: null, cats }
  }
  if (name === 'turntable') {
    const views: Array<[string, number, number]> = [
      ['front', 0, 4],
      ['three-quarter', -40, 8],
      ['profile', -90, 2],
      ['back', 180, 10],
    ]
    for (const [i, [lab, yaw, pitch]] of views.entries()) {
      const c = await add(kind)
      if (!c) break
      place(c, HOOD, yaw)
      pose(c, {})
      const endOn = yaw === 0 || yaw === 180
      const target = c.holder.localToWorld(new THREE.Vector3(0, 0.215, endOn ? 0.06 : 0.0))
      cells.push({ cat: c, rect: grid(1, 4, i), cam: frameCam(target, 0, pitch, endOn ? 0.5 : 0.48, 22), label: `${c.coat} · ${lab}` })
    }
  } else if (name === 'face') {
    const one = q.get('cat') !== null
    const list: Array<[Kind, number, number]> = one
      ? [[kind, 0, 4], [kind, -38, 6]]
      : [['mango', -25, 5], ['cash', -25, 5]]
    for (const [i, [k, yaw, pitch]] of list.entries()) {
      const c = await add(k)
      if (!c) continue
      place(c, HOOD, yaw)
      pose(c, {})
      cells.push({ cat: c, rect: grid(1, 2, i), cam: frameCam(headTarget(c, 0.035, 0.012), 0, pitch, 0.2, 20), label: `${c.coat} · face ${yaw}°` })
    }
  } else if (name === 'expressions') {
    for (const [i, [lab, p]] of EXPRESSIONS.entries()) {
      const c = await add(kind)
      if (!c) break
      place(c, HOOD, -18)
      pose(c, p)
      cells.push({ cat: c, rect: grid(2, 3, i), cam: frameCam(headTarget(c, 0.035, 0.004), 0, 4, 0.19, 20), label: lab })
    }
  } else if (name === 'coats') {
    const list: Array<[Kind, string]> = [
      ['mango', 'mango'],
      ['cash', 'cash'],
      ['base', 'sleeper'],
      ['base', 'brownTabby'],
      ['base', 'black'],
      ['base', 'calico'],
      ['base', 'grey'],
      ['cash', 'cash'],
    ]
    for (const [i, [k, coat]] of list.entries()) {
      const c = await add(k, coat)
      if (!c) continue
      const back = i === 7 // last cell: Cash from behind-left (notched left ear, socks)
      place(c, HOOD, back ? 145 : -35)
      pose(c, {})
      const t = c.holder.localToWorld(new THREE.Vector3(0, 0.215, back ? -0.02 : 0.05))
      cells.push({ cat: c, rect: grid(2, 4, i), cam: frameCam(t, 0, 12, 0.56, 24), label: back ? 'cash · rear 3/4' : coat })
    }
  } else if (name === 'hero') {
    // concept-art style low 3/4 shots (art 01 / 03): snarling, head tilted, wide stance, with the set
    await ensureSet()
    if (setGroup) setGroup.visible = true
    const shots: Array<[Kind, Pose, number]> = [
      ['mango', { j: { neck: { rx: 10 }, head: { rx: -6, ry: 8, rz: -10 }, jaw: { rx: 28 }, ear_L: { rx: -30, rz: 14 }, ear_R: { rx: -30, rz: -14 }, lid_L: { rx: 14, rz: 12 }, lid_R: { rx: 14, rz: -12 }, upperarm_L: { rz: 10 }, upperarm_R: { rz: -10 }, tail_1: { rx: -45 }, tail_2: { rx: -10 }, tail_4: { rx: 25 }, tail_5: { rx: 35 } }, m: { snarl: 1, brow_angry: 1, nose_wrinkle: 0.7 } }, 25],
      ['cash', { j: { neck: { rx: 14 }, head: { rx: 4, rz: 22 }, jaw: { rx: 12 }, ear_L: { rx: -10 }, ear_R: { rx: -40, rz: -30 }, lid_L: { rx: 20, rz: 14 }, lid_R: { rx: 24, rz: -14 }, upperarm_L: { rz: 12 }, upperarm_R: { rz: -12 }, tail_1: { rx: -50 }, tail_3: { rx: 20 }, tail_5: { rx: 40 } }, m: { snarl: 0.8, smug: 0.5, brow_angry: 1, cheek_puff_R: 0.3 } }, -20],
    ]
    for (const [i, [k, p, yaw]] of shots.entries()) {
      const c = await add(k)
      if (!c) continue
      place(c, i === 0 ? (layout.fighters.mango.pos as V3) : (layout.fighters.cash.pos as V3), yaw)
      pose(c, p)
      const t = c.holder.localToWorld(new THREE.Vector3(0, 0.25, 0.12))
      cells.push({ cat: c, rect: grid(1, 2, i), cam: frameCam(t, yaw * 0.4, 6, 0.42, 32), label: `${k} · hero` })
    }
  } else if (name === 'checks') {
    for (const [i, [lab, p, yaw, pitch, fit, tg]] of CHECKS.entries()) {
      const c = await add(kind)
      if (!c) break
      place(c, HOOD, yaw)
      pose(c, p)
      const t = c.holder.localToWorld(new THREE.Vector3(...tg))
      cells.push({ cat: c, rect: grid(2, 3, i), cam: frameCam(t, 0, pitch, fit, 20), label: lab })
    }
  } else if (name === 'concept') {
    const size = stage.renderer.getSize(new THREE.Vector2())
    for (const [i, [lab, p, yaw]] of CONCEPT.entries()) {
      const c = await add(kind)
      if (!c) break
      place(c, HOOD, yaw)
      pose(c, p)
      const rect = grid(2, 3, i)
      cells.push({ cat: c, rect, cam: fitCam(c, 0, 8, (rect[2] * size.x) / (rect[3] * size.y), 24, 1.06), label: lab })
    }
  } else if (name === 'poses' || name === 'stress') {
    const list = name === 'poses' ? POSES : STRESS
    for (const [i, [lab, p, framing]] of list.entries()) {
      const c = await add(kind)
      if (!c) break
      place(c, HOOD, framing === 'head' ? -20 : lab.startsWith('paw') ? 38 : -38)
      pose(c, p)
      const t = framing === 'head' ? headTarget(c, 0.03, 0.0) : c.holder.localToWorld(new THREE.Vector3(0, 0.2, 0.02))
      const cam = framing === 'head' ? frameCam(t, 0, 4, 0.2, 20) : frameCam(t, 0, 10, 0.74, 24)
      cells.push({ cat: c, rect: grid(2, Math.max(3, Math.ceil(list.length / 2)), i), cam, label: lab })
    }
  }
  return { cells, cats }
}

async function view(name: string): Promise<unknown> {
  clearView()
  currentName = name
  current = await buildView(name)
  if (current.cells) for (const c of current.cells) label(c.rect, c.label)
  for (const b of barEl.querySelectorAll('button')) b.classList.toggle('on', b.textContent === name)
  renderFrame()
  return info()
}

// ── render ────────────────────────────────────────────────────────────────
const r = stage.renderer
r.info.autoReset = false
function renderFrame(): void {
  r.info.reset()
  const cells = current.cells
  if (!cells) {
    for (const c of current.cats) c.holder.visible = true
    r.setScissorTest(false)
    stage.render()
    return
  }
  const size = r.getSize(new THREE.Vector2())
  r.setScissorTest(true)
  r.setClearColor(new THREE.Color(DEBUG_MAT === 'sil' ? '#ffffff' : DEBUG_MAT === 'clay' ? '#3a3a3c' : layout.lights.fogColor))
  for (const cell of cells) {
    for (const c of current.cats) c.holder.visible = c === cell.cat
    const [fx, fy, fw, fh] = cell.rect
    const x = Math.round(fx * size.x)
    const w = Math.round(fw * size.x)
    const h = Math.round(fh * size.y)
    const y = Math.round(size.y - (fy + fh) * size.y)
    r.setViewport(x, y, w, h)
    r.setScissor(x, y, w, h)
    cell.cam.aspect = w / h
    cell.cam.updateProjectionMatrix()
    r.render(stage.scene, cell.cam)
  }
  r.setScissorTest(false)
  r.setViewport(0, 0, size.x, size.y)
}

function loop(): void {
  renderFrame()
  requestAnimationFrame(loop)
}

function catStats(kind: Kind): unknown {
  const t = templates[kind]
  if (!t) return null
  const meshes: Record<string, { name: string; tris: number; verts: number; morphs: number; morphNormals: number; normals: boolean; limbWeightsLimited: boolean; material: string; doubleSided: boolean }> = {}
  let tris = 0
  t.scene.traverse((o) => {
    const m = o as THREE.Mesh
    if (!(m as THREE.Mesh).isMesh && !(o as THREE.LineSegments).isLineSegments) return
    const g = m.geometry
    const n = g.index ? g.index.count / 3 : 0
    if ((m as THREE.Mesh).isMesh) tris += n
    meshes[partOf(o)] = {
      name: o.name,
      tris: (m as THREE.Mesh).isMesh ? n : 0,
      verts: g.getAttribute('position').count,
      morphs: g.morphAttributes.position?.length ?? 0,
      morphNormals: g.morphAttributes.normal?.length ?? 0,
      normals: !!g.getAttribute('normal'),
      limbWeightsLimited: !!g.userData.limbWeightsLimited,
      material: (m.material as THREE.Material).name,
      doubleSided: (m.material as THREE.Material).side === THREE.DoubleSide,
    }
  })
  const rig = new CatRig(t.scene)
  // chain guide in the model frame (what the runtime converts into the neck frame)
  let guide: unknown = null
  const g = t.scene.getObjectByName('chain_guide') as THREE.LineSegments | undefined
  if (g?.geometry) {
    t.scene.updateMatrixWorld(true)
    const inv = t.scene.matrixWorld.clone().invert()
    const pos = g.geometry.getAttribute('position')
    const box = new THREE.Box3()
    const v = new THREE.Vector3()
    for (let i = 0; i < pos.count; i++) box.expandByPoint(v.fromBufferAttribute(pos, i).applyMatrix4(g.matrixWorld).applyMatrix4(inv))
    const r3 = (x: number): number => Math.round(x * 1000) / 1000
    guide = { points: pos.count, parent: g.parent?.name, min: box.min.toArray().map(r3), max: box.max.toArray().map(r3) }
  }
  return { bytes: t.bytes, tris, meshes, bones: rig.rest.size, missingBones: rig.missing, morphs: [...rig.morphs.keys()], guide }
}

function info(): unknown {
  const s = stage.info()
  return {
    view: currentName,
    drawCalls: r.info.render.calls,
    triangles: r.info.render.triangles,
    pixelRatio: s.pixelRatio,
    size: [s.width, s.height],
    textures: r.info.memory.textures,
    geometries: r.info.memory.geometries,
    contractBones: BONES.length,
    cats: { mango: catStats('mango'), cash: catStats('cash'), base: catStats('base') },
    coats: COATS,
    receiveShadow: RECEIVE,
    weightPatches,
    set: setHandles ? { loaded: (setHandles as { loaded?: unknown }).loaded } : null,
    errors,
  }
}

// ── boot ──────────────────────────────────────────────────────────────────
const VIEWS = ['combat', 'hero', 'turntable', 'face', 'expressions', 'coats', 'poses', 'stress', 'concept', 'checks']
for (const v of VIEWS) {
  const b = document.createElement('button')
  b.textContent = v
  b.addEventListener('click', () => void view(v))
  barEl.appendChild(b)
}
window.addEventListener('resize', () => {
  stage.resize()
  renderFrame()
})
await view(q.get('view') ?? 'combat')
requestAnimationFrame(loop)
;(window as unknown as { __lab: unknown }).__lab = { ready: true, view, info }
