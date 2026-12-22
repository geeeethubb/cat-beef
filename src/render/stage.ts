// Shared renderer, scene, camera and character light rig. Used by the game and every lab page.
import * as THREE from 'three'
import layout from './layout.json'
import { render as budget } from '../tuning.ts'
import { installToneCurve } from './tonecurve.ts'

export type ShotName = keyof typeof layout.cameras

export interface Shot {
  pos: THREE.Vector3
  target: THREE.Vector3
  fovDeg: number
}

export function shot(name: ShotName): Shot {
  const s = layout.cameras[name]
  return {
    pos: new THREE.Vector3(...(s.pos as [number, number, number])),
    target: new THREE.Vector3(...(s.target as [number, number, number])),
    fovDeg: s.fovDeg,
  }
}

export function applyShot(camera: THREE.PerspectiveCamera, s: Shot): void {
  camera.position.copy(s.pos)
  camera.fov = s.fovDeg
  camera.lookAt(s.target)
  camera.updateProjectionMatrix()
}

export interface LightRig {
  hemi: THREE.HemisphereLight
  /** Real-time character key; the only shadow caster. */
  key: THREE.DirectionalLight
  rim: THREE.DirectionalLight
  /** Warm street bounce from the camera side: opens the cats' shadow sides (no shadows). */
  fill: THREE.DirectionalLight
}

/**
 * Look: ACES with a warm toe so the darkest pixels settle on a deep amber-brown (concept p5 luma ~0.06) instead of
 * crushing to black, plus a weak warm fill from the camera side for the cats' far shoulders and Cash's black coat.
 * The low amber key, the cool sky fill and the baked set stay as they are.
 */
export const LOOK = {
  exposure: 1.0,
  /** Linear RGB floor added under the ACES curve, fading out by (1 - c)^4 so mid-tones and highlights keep. */
  toeLift: [0.0052, 0.0044, 0.0034] as [number, number, number],
  fillColor: '#ffb27a',
  fillIntensity: 0.5,
  /** Points FROM the light toward the scene (front-right, a little above). */
  fillDir: [-0.6, -0.3, -0.75] as [number, number, number],
}

export interface Stage {
  readonly renderer: THREE.WebGLRenderer
  readonly scene: THREE.Scene
  readonly camera: THREE.PerspectiveCamera
  readonly lights: LightRig
  /** Fraction of the capped device pixel ratio actually rendered (dynamic resolution). */
  renderScale: number
  resize(): void
  render(): void
  info(): { drawCalls: number; triangles: number; geometries: number; textures: number; pixelRatio: number; width: number; height: number }
  dispose(): void
  /**
   * Compile every material's program in the scene (hidden objects too, without blocking where the driver
   * compiles in parallel) and upload every texture, so nothing compiles or uploads the first time it comes into
   * view mid-round. `draw`: then render once (shadow-pass programs), for use while the loading poster covers it.
   */
  precompile(draw?: boolean): Promise<void>
}

const v3 = (a: number[]): THREE.Vector3 => new THREE.Vector3(a[0], a[1], a[2])

export function createStage(canvas: HTMLCanvasElement, opts: { shadows?: boolean; antialias?: boolean } = {}): Stage {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: opts.antialias ?? true,
    powerPreference: 'high-performance',
    stencil: false,
  })
  renderer.outputColorSpace = THREE.SRGBColorSpace
  // toe-lifted ACES (tonecurve.ts); plain ACES if this three build cannot take the custom curve
  renderer.toneMapping = installToneCurve(LOOK.toeLift) ? THREE.CustomToneMapping : THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = LOOK.exposure
  renderer.shadowMap.enabled = opts.shadows ?? true
  renderer.shadowMap.type = THREE.PCFShadowMap
  // shader error checks read the compile and link logs, which waits for each program to finish compiling
  renderer.debug.checkShaderErrors = import.meta.env.DEV

  const L = layout.lights
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(L.fogColor)
  scene.fog = new THREE.Fog(L.fogColor, L.fogNear, L.fogFar)

  const camera = new THREE.PerspectiveCamera(56, 9 / 19.5, 0.05, 260)
  applyShot(camera, shot('combat'))

  const hemi = new THREE.HemisphereLight(L.skyColor, L.groundColor, 1.1)
  scene.add(hemi)

  const hood = v3(layout.fighters.mango.pos).add(v3(layout.fighters.cash.pos)).multiplyScalar(0.5)

  const key = new THREE.DirectionalLight(L.keyColor, 2.4)
  key.position.copy(hood).addScaledVector(v3(L.keyDir).normalize(), -6)
  key.target.position.copy(hood)
  key.castShadow = true
  key.shadow.mapSize.set(budget.shadowMapSize, budget.shadowMapSize)
  const sc = key.shadow.camera
  sc.left = -1.6
  sc.right = 1.6
  sc.top = 1.6
  sc.bottom = -1.6
  sc.near = 0.5
  sc.far = 12
  key.shadow.bias = -0.0004
  key.shadow.normalBias = 0.02
  scene.add(key, key.target)

  const rim = new THREE.DirectionalLight(L.rimColor, 1.5)
  rim.position.copy(hood).addScaledVector(v3(L.rimDir).normalize(), -6)
  rim.target.position.copy(hood)
  scene.add(rim, rim.target)

  const fill = new THREE.DirectionalLight(LOOK.fillColor, LOOK.fillIntensity)
  fill.position.copy(hood).addScaledVector(v3(LOOK.fillDir).normalize(), -6)
  fill.target.position.copy(hood)
  scene.add(fill, fill.target)

  const stage: Stage = {
    renderer,
    scene,
    camera,
    lights: { hemi, key, rim, fill },
    renderScale: 1,
    resize() {
      const w = Math.max(1, canvas.clientWidth)
      const h = Math.max(1, canvas.clientHeight)
      const dpr = Math.min(window.devicePixelRatio || 1, budget.maxPixelRatio)
      renderer.setPixelRatio(dpr * stage.renderScale)
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    },
    render() {
      renderer.render(scene, camera)
    },
    info() {
      const i = renderer.info
      const size = renderer.getDrawingBufferSize(new THREE.Vector2())
      return {
        drawCalls: i.render.calls,
        triangles: i.render.triangles,
        geometries: i.memory.geometries,
        textures: i.memory.textures,
        pixelRatio: renderer.getPixelRatio(),
        width: size.x,
        height: size.y,
      }
    },
    dispose() {
      renderer.dispose()
    },
    async precompile(draw = false) {
      await renderer.compileAsync(scene, camera)
      const seen = new Set<THREE.Texture>()
      scene.traverse((o) => {
        const mats = (o as THREE.Mesh).material
        for (const m of Array.isArray(mats) ? mats : mats ? [mats] : []) {
          for (const v of Object.values(m)) {
            const t = v as THREE.Texture | null
            if (t?.isTexture && !t.isRenderTargetTexture && !seen.has(t)) {
              seen.add(t)
              renderer.initTexture(t)
            }
          }
        }
      })
      if (draw) renderer.render(scene, camera)
    },
  }
  stage.resize()
  return stage
}
