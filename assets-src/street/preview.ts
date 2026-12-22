// Street-set proposal preview (owned by the street track; lab/set.html stays the reference).
// Same renderer, loader and placeholder cats as lab/set.html, plus two things the shipped runtime does not do yet:
//   &view=art04|art02|art07         camera presets that frame the set like the concept art
//   &cam=px,py,pz,tx,ty,tz,fov      any camera
//   &skyfog=0                       objects tagged cb_fog=false (the sky dome) skip the scene fog
//   &fog=near,far[,#rrggbb]         try other fog distances / colour
//   &shot=<layout camera>  &cats=0
//   &build=1                        street.glb + train.glb from assets-src/street/_build/glb/ (iteration builds:
//                                   build.py -- --outdir assets-src/street/_build/glb); the other tracks from /assets/set/
// http://localhost:5173/assets-src/street/preview.html?view=art04&skyfog=0
import * as THREE from 'three'
import { createStage, applyShot, shot, type ShotName } from '../../src/render/stage.ts'
import { loadSet, SET_FILES } from '../../src/render/set/loadSet.ts'
import { addPlaceholderCats } from '../../src/render/placeholder.ts'

const VIEWS: Record<string, [number, number, number, number, number, number, number]> = {
  // combat as in art 04: deli awning big upper-left, el + train upper-right, hood low
  art04: [0.9, 1.25, 2.9, -0.1, 2.0, -4.0, 80],
  // intro as in art 02: high, looking across the hood at the deli front
  art02: [3.6, 4.1, 4.2, -2.4, 1.7, -3.6, 58],
  // sleeper reveal as in art 07: low over the hood toward the storefront
  art07: [0.9, 1.22, 2.9, -1.6, 1.7, -4.0, 62],
  // art director's candidates (critique 4): wider combat, low KO front, crane over the el for the train pass
  combatB: [0.05, 1.14, 1.95, -0.02, 1.3, 0.3, 62],
  koE: [-0.2, 0.98, 2.45, -0.9, 1.9, -5.0, 64],
  crane: [-2.0, 13.0, 12.0, 4.8, 8.6, -22.0, 40],
}

const q = new URLSearchParams(location.search)
const canvas = document.getElementById('view') as HTMLCanvasElement
const stage = createStage(canvas)
const OWN = new Set(['street.glb', 'train.glb'])
const files = (q.get('files')?.split(',') ?? [...SET_FILES]).map((f) =>
  q.get('build') === '1' && OWN.has(f) ? '../../assets-src/street/_build/glb/' + f : f,
)
if (q.get('cats') !== '0') addPlaceholderCats(stage.scene)

function applyView(): void {
  const custom = q.get('cam')?.split(',').map(Number)
  const preset = VIEWS[q.get('view') ?? '']
  const v = custom && custom.length === 7 && custom.every(Number.isFinite) ? custom : preset
  if (v) {
    applyShot(stage.camera, {
      pos: new THREE.Vector3(v[0], v[1], v[2]),
      target: new THREE.Vector3(v[3], v[4], v[5]),
      fovDeg: v[6]!,
    })
  } else {
    applyShot(stage.camera, shot((q.get('shot') as ShotName) ?? 'combat'))
  }
}
applyView()
stage.resize()
window.addEventListener('resize', () => stage.resize())

const fogQ = q.get('fog')?.split(',')
if (fogQ && stage.scene.fog instanceof THREE.Fog) {
  const f = stage.scene.fog
  f.near = Number(fogQ[0] ?? f.near)
  f.far = Number(fogQ[1] ?? f.far)
  if (fogQ[2]) {
    f.color.set(fogQ[2])
    stage.scene.background = new THREE.Color(fogQ[2])
  }
}

const handles = await loadSet(stage.scene, new URL('/assets/set/', location.origin).href, files)

if (q.get('skyfog') === '0') {
  handles.root.traverse((o) => {
    const fogOff = o.userData.cb_fog === false || o.parent?.userData.cb_fog === false
    const mesh = o as THREE.Mesh
    if (!fogOff || !mesh.isMesh) return
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      ;(m as THREE.MeshBasicMaterial).fog = false
      m.needsUpdate = true
    }
  })
}

function frame(): void {
  stage.render()
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)

// meshes inside the camera frustum (what three.js will draw), as "<file>/<mesh>", for draw-call accounting
function visibleMeshes(): string[] {
  const cam = stage.camera
  cam.updateMatrixWorld()
  const fr = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
  )
  const out: string[] = []
  handles.root.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh || !m.visible) return
    if (m.frustumCulled === false || fr.intersectsObject(m)) {
      let f: THREE.Object3D | null = o
      while (f && f.parent && f.parent !== handles.root) f = f.parent
      out.push(`${f?.name ?? ''}/${o.name}`)
    }
  })
  return out
}

const w = window as unknown as { __lab?: unknown }
w.__lab = {
  ready: true,
  info: () => ({
    ...stage.info(),
    loaded: handles.loaded,
    missing: handles.missing,
    named: [...handles.named.keys()],
    visible: visibleMeshes(),
  }),
  handles,
}
