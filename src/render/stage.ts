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
  /**
   * Size the drawing buffer to the canvas's CSS size times the capped pixel ratio times renderScale. Pass the
   * CSS size when it is already known (the game caches it from resize events); without it the canvas is measured.
   */
  resize(cssW?: number, cssH?: number): void
  render(): void
  /** GPU time (ms) of a recent render() from EXT_disjoint_timer_query_webgl2; NaN without the extension. */
  readonly gpuMs: number
  info(): { drawCalls: number; triangles: number; geometries: number; textures: number; programs: number; pixelRatio: number; width: number; height: number }
  dispose(): void
  /**
   * Compile every material's program in the scene (hidden objects too, without blocking where the driver
   * compiles in parallel) and upload every texture, so nothing compiles or uploads the first time it comes into
   * view mid-round. `draw`: then render once (shadow-pass programs), for use while the loading poster covers it.
   */
  precompile(draw?: boolean): Promise<void>
}

/**
 * GPU frame timer: one TIME_ELAPSED query around each render(), read back a few frames later (results are never
 * ready in the frame that issued them); a disjoint result (clock change, context switch) is dropped.
 */
function gpuTimer(gl: WebGL2RenderingContext): { begin(): void; end(): void; reset(): void; readonly ms: number } {
  type Ext = { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number }
  let ext: Ext | null = null
  const pending: WebGLQuery[] = []
  const free: WebGLQuery[] = []
  let active: WebGLQuery | null = null
  let ms = Number.NaN
  /** Renders since the last result: an old reading is no reading (the timer may be blocked or starved). */
  let age = 0
  const reset = (): void => {
    ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as Ext | null
    pending.length = 0
    free.length = 0
    active = null
    ms = Number.NaN
    age = 0
  }
  reset()
  return {
    begin() {
      if (!ext || active || pending.length >= 4 || gl.isContextLost()) return
      // someone else's timer is running (one query per target at a time): skip rather than raise GL errors
      if (gl.getQuery(ext.TIME_ELAPSED_EXT, gl.CURRENT_QUERY)) return
      const q = free.pop() ?? gl.createQuery()
      if (!q) return
      gl.beginQuery(ext.TIME_ELAPSED_EXT, q)
      active = q
    },
    end() {
      age++
      if (!ext || !active) return
      gl.endQuery(ext.TIME_ELAPSED_EXT)
      pending.push(active)
      active = null
      while (pending.length) {
        const q = pending[0]!
        if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break
        const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT) as boolean
        const ns = gl.getQueryParameter(q, gl.QUERY_RESULT) as number
        pending.shift()
        free.push(q)
        if (!disjoint) {
          ms = ns / 1e6
          age = 0
        }
      }
    },
    reset,
    get ms() {
      return age > 30 ? Number.NaN : ms
    },
  }
}

/**
 * Load-time texture caps (render.textureCaps): a texture the camera only ever sees small is resampled once to the
 * cap before its first upload. Its full-size mip chain was never sampled at phone resolution, so the picture is the
 * same and the GPU keeps a quarter of the memory. Where createImageBitmap cannot resize, the texture stays as is.
 */
async function capTexture(t: THREE.Texture): Promise<void> {
  const caps: Readonly<Record<string, number>> = budget.textureCaps
  const cap = caps[t.name]
  const img = t.image as { width?: number; height?: number } | null
  if (!cap || !img || !(Number(img.width) > cap || Number(img.height) > cap) || typeof createImageBitmap !== 'function') return
  if (!(img instanceof ImageBitmap) && !(typeof HTMLImageElement !== 'undefined' && img instanceof HTMLImageElement)) return
  const k = cap / Math.max(img.width, img.height)
  try {
    const small = await createImageBitmap(img, {
      resizeWidth: Math.max(1, Math.round(img.width * k)),
      resizeHeight: Math.max(1, Math.round(img.height * k)),
      resizeQuality: 'high',
      premultiplyAlpha: 'none',
      colorSpaceConversion: 'none',
    })
    if (small.width >= img.width) return small.close()
    t.image = small
    t.needsUpdate = true
  } catch {
    // keep the full-size image
  }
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

  const timer = gpuTimer(renderer.getContext() as WebGL2RenderingContext)
  const stage: Stage = {
    renderer,
    scene,
    camera,
    lights: { hemi, key, rim, fill },
    renderScale: 1,
    resize(cssW?: number, cssH?: number) {
      const w = Math.max(1, cssW ?? canvas.clientWidth)
      const h = Math.max(1, cssH ?? canvas.clientHeight)
      const dpr = Math.min(window.devicePixelRatio || 1, budget.maxPixelRatio)
      renderer.setPixelRatio(dpr * stage.renderScale)
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    },
    render() {
      timer.begin()
      renderer.render(scene, camera)
      timer.end()
    },
    get gpuMs() {
      return timer.ms
    },
    info() {
      const i = renderer.info
      const size = renderer.getDrawingBufferSize(new THREE.Vector2())
      return {
        drawCalls: i.render.calls,
        triangles: i.render.triangles,
        geometries: i.memory.geometries,
        textures: i.memory.textures,
        programs: i.programs?.length ?? 0,
        pixelRatio: renderer.getPixelRatio(),
        width: size.x,
        height: size.y,
      }
    },
    dispose() {
      renderer.dispose()
    },
    async precompile(draw = false) {
      const seen = new Set<THREE.Texture>()
      scene.traverse((o) => {
        const mats = (o as THREE.Mesh).material
        for (const m of Array.isArray(mats) ? mats : mats ? [mats] : []) {
          for (const v of Object.values(m)) {
            const t = v as THREE.Texture | null
            if (t?.isTexture && !t.isRenderTargetTexture) seen.add(t)
          }
        }
      })
      // resample the capped textures while the programs compile, before anything uploads them
      await Promise.all([renderer.compileAsync(scene, camera), ...[...seen].map(capTexture)])
      for (const t of seen) renderer.initTexture(t)
      if (draw) renderer.render(scene, camera)
    },
  }
  // three restores its own state on webglcontextrestored (registered first); the timer's queries died with the context
  canvas.addEventListener('webglcontextrestored', () => timer.reset())
  stage.resize()
  return stage
}
