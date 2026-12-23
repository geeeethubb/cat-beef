// Loads the street set GLBs exported by the Blender pipeline and applies per-object conventions
// declared as Blender custom properties (exported as glTF node extras -> object.userData):
//   cb_unlit: true                 -> MeshBasicMaterial with the same map (lighting baked into the albedo)
//   cb_lightmap: "file.jpg"        -> lightMap on TEXCOORD_1 (uv1), file relative to the GLB
//   cb_lightmapIntensity: number   -> lightMapIntensity (default 1)
//   cb_shadowCatcher: true         -> ShadowMaterial (receives the real-time character shadows only)
//   cb_shadowOpacity: number       -> ShadowMaterial opacity (default 0.45)
//   cb_castShadow / cb_receiveShadow: booleans
//   cb_alphaTest: number           -> alphaTest cutout (fences, posters)
//   cb_emissive: "#rrggbb", cb_emissiveIntensity: number -> glow (windows, lamps)
//   cb_doubleSide: true            -> DoubleSide
//   cb_name: string                -> registered in SetHandles.named for runtime control
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { LoadReporter } from '../loading.ts'

export interface SetHandles {
  root: THREE.Group
  /** Objects tagged with cb_name, e.g. 'hood_surface', 'train_root', 'headlight_L'. */
  named: Map<string, THREE.Object3D>
  loaded: string[]
  missing: string[]
}

export const SET_FILES = ['street.glb', 'sedan.glb', 'train.glb', 'boxes.glb', 'props.glb'] as const

const texLoader = new THREE.TextureLoader()

function prop<T>(o: THREE.Object3D, key: string): T | undefined {
  // Blender exports object custom props on the node; GLTFLoader puts them in userData.
  // Check the mesh and its parent (exporter may wrap meshes in a node).
  const v = (o.userData as Record<string, unknown>)[key] ?? (o.parent?.userData as Record<string, unknown> | undefined)?.[key]
  return v as T | undefined
}

/** Every vertex on one plane with parallel normals (a single sheet). */
function isFlatSheet(g: THREE.BufferGeometry): boolean {
  const n = g.attributes.normal
  const p = g.attributes.position
  if (!n || !p || p.count < 3) return false
  const n0 = new THREE.Vector3().fromBufferAttribute(n, 0)
  const p0 = new THREE.Vector3().fromBufferAttribute(p, 0)
  const v = new THREE.Vector3()
  for (let i = 1; i < p.count; i++) {
    if (Math.abs(n0.dot(v.fromBufferAttribute(n, i))) < 0.9999) return false
    if (Math.abs(n0.dot(v.fromBufferAttribute(p, i).sub(p0))) > 1e-4) return false
  }
  return true
}

function applyConventions(obj: THREE.Object3D, baseUrl: string, named: Map<string, THREE.Object3D>): void {
  obj.traverse((o) => {
    const name = prop<string>(o, 'cb_name')
    if (name && !named.has(name)) named.set(name, o)
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    const out: THREE.Material[] = []
    // cb_fog: false keeps distant painted pieces (the sky dome) out of the distance fog
    const fogOn = prop<boolean>(o, 'cb_fog') ?? true
    const isSky = Boolean(prop<boolean>(o, 'cb_sky'))
    for (const m0 of mats) {
      const m = m0 as THREE.MeshStandardMaterial
      let mat: THREE.Material = m
      if (prop<boolean>(o, 'cb_shadowCatcher')) {
        mat = new THREE.ShadowMaterial({ opacity: Math.max(prop<number>(o, 'cb_shadowOpacity') ?? 0.45, 0.62) })
        mesh.receiveShadow = true
      } else if (prop<boolean>(o, 'cb_unlit')) {
        mat = new THREE.MeshBasicMaterial({
          map: m.map ?? null,
          color: m.map ? 0xffffff : m.color,
          vertexColors: Boolean(mesh.geometry.getAttribute('color')),
          transparent: m.transparent,
          alphaTest: prop<number>(o, 'cb_alphaTest') ?? m.alphaTest,
          // a sky dome is seen from inside: draw both faces whatever its winding (an outward-wound dome
          // was culled and the flat clear colour showed instead)
          side: isSky || prop<boolean>(o, 'cb_doubleSide') ? THREE.DoubleSide : m.side,
          fog: fogOn,
          depthWrite: !isSky,
        })
      } else {
        const lam = new THREE.MeshLambertMaterial({
          map: m.map ?? null,
          color: m.map ? 0xffffff : m.color,
          vertexColors: Boolean(mesh.geometry.getAttribute('color')),
          transparent: m.transparent,
          alphaTest: prop<number>(o, 'cb_alphaTest') ?? m.alphaTest,
          side: prop<boolean>(o, 'cb_doubleSide') ? THREE.DoubleSide : m.side,
        })
        const lm = prop<string>(o, 'cb_lightmap')
        if (lm) {
          const t = texLoader.load(baseUrl + lm)
          t.channel = 1
          t.colorSpace = THREE.SRGBColorSpace
          t.flipY = false
          lam.lightMap = t
          lam.lightMapIntensity = (prop<number>(o, 'cb_lightmapIntensity') ?? 1) * 1.16
        }
        const em = prop<string>(o, 'cb_emissive')
        if (em) {
          lam.emissive = new THREE.Color(em)
          // neon, windows and lamps: a hotter glow so the deli storefront reads in a 9:16 reel
          lam.emissiveIntensity = (prop<number>(o, 'cb_emissiveIntensity') ?? 1) * 1.55
          if (m.emissiveMap) lam.emissiveMap = m.emissiveMap
        }
        lam.fog = fogOn
        mat = lam
      }
      if (mat !== m) {
        mat.name = m.name
        m.dispose()
      }
      out.push(mat)
    }
    mesh.material = Array.isArray(mesh.material) ? out : out[0]!
    // one flat transparent double-sided sheet (the fence): three.js draws it twice a frame, back faces then front,
    // rebuilding the program both times; no face of a single plane can lie behind another, so one pass is the same
    const sheet = out.length === 1 ? out[0]! : null
    if (sheet?.transparent && sheet.side === THREE.DoubleSide && isFlatSheet(mesh.geometry)) sheet.forceSinglePass = true
    if (isSky) {
      // drawn first behind everything; never culled (the camera sits inside it)
      mesh.renderOrder = -10
      mesh.frustumCulled = false
    }
    const cast = prop<boolean>(o, 'cb_castShadow')
    const recv = prop<boolean>(o, 'cb_receiveShadow')
    if (cast !== undefined) mesh.castShadow = cast
    if (recv !== undefined) mesh.receiveShadow = recv
    mesh.matrixAutoUpdate = Boolean(prop<string>(o, 'cb_name')) || mesh.matrixAutoUpdate
  })
}

export async function loadSet(
  scene: THREE.Scene,
  base = new URL('assets/set/', document.baseURI).href,
  files: readonly string[] = SET_FILES,
  report?: LoadReporter,
): Promise<SetHandles> {
  const loader = new GLTFLoader()
  const root = new THREE.Group()
  root.name = 'set'
  const named = new Map<string, THREE.Object3D>()
  const loaded: string[] = []
  const missing: string[] = []
  for (const f of files) report?.progress(base + f, 0, 0)
  await Promise.all(
    files.map(async (f) => {
      try {
        const gltf = await loader.loadAsync(base + f, report && ((e) => report.progress(base + f, e.loaded, e.total)))
        gltf.scene.name = f
        applyConventions(gltf.scene, base, named)
        root.add(gltf.scene)
        loaded.push(f)
      } catch {
        missing.push(f)
      } finally {
        report?.done(base + f)
      }
    }),
  )
  scene.add(root)
  return { root, named, loaded, missing }
}
