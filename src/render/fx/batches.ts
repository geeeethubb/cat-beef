// The impact effects' two draws: one instanced batch of camera-facing atlas sprites (stars, flashes, sparks, dust)
// and one batch of camera-facing ribbons (the gold smear, motion lines). Fixed capacities, preallocated typed arrays
// rewritten each frame, partial uploads, and each mesh hidden while it has nothing to draw: two draw calls at most
// while effects play, none when idle. Premultiplied blending lets one draw mix additive light (flashes, sparks,
// the smear) with normal-blended art (the comic star, dust). Unlit, no fog, no tone curve: the comic colours stay
// as drawn.
import * as THREE from 'three'

const premultiplied = (m: THREE.ShaderMaterial): THREE.ShaderMaterial => {
  m.blending = THREE.CustomBlending
  m.blendEquation = THREE.AddEquation
  m.blendSrc = THREE.OneFactor
  m.blendDst = THREE.OneMinusSrcAlphaFactor
  m.blendEquationAlpha = THREE.AddEquation
  m.blendSrcAlpha = THREE.OneFactor
  m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor
  m.transparent = true
  m.depthWrite = false
  m.depthTest = true
  m.fog = false
  m.toneMapped = false
  return m
}

const SPRITE_VS = /* glsl */ `
attribute vec3 iPos;
attribute vec4 iSize;
attribute vec4 iUv;
attribute vec4 iColor;
attribute float iOver;
varying vec2 vUv;
varying vec4 vColor;
varying float vOver;
void main() {
  vec4 mv = viewMatrix * vec4(iPos, 1.0);
  vec2 c = position.xy * iSize.xy;
  mv.xy += vec2(c.x * iSize.z - c.y * iSize.w, c.x * iSize.w + c.y * iSize.z);
  gl_Position = projectionMatrix * mv;
  vUv = iUv.xy + (position.xy * 0.5 + 0.5) * iUv.zw;
  vColor = iColor;
  vOver = iOver;
}
`

const SPRITE_FS = /* glsl */ `
uniform sampler2D map;
varying vec2 vUv;
varying vec4 vColor;
varying float vOver;
void main() {
  vec4 t = texture2D(map, vUv);
  float a = t.a * vColor.a;
  if (a < 0.004) discard;
  vec3 c = linearToOutputTexel(vec4(t.rgb * vColor.rgb, 1.0)).rgb;
  gl_FragColor = vec4(c * a, a * vOver);
}
`

export interface SpriteWrite {
  x: number
  y: number
  z: number
  /** Half extents (m) along the sprite's own axes; the x axis turns by `angle` in the screen plane. */
  hw: number
  hh: number
  angle: number
  cell: number
  /** Linear RGB tint (multiplies the atlas colours) and opacity. */
  r: number
  g: number
  b: number
  a: number
  /** 1: normal "over" blend (opaque art), 0: pure additive light. */
  over: number
}

export class SpriteBatch {
  readonly mesh: THREE.Mesh
  readonly capacity: number
  readonly material: THREE.ShaderMaterial
  private readonly geometry: THREE.InstancedBufferGeometry
  private readonly attrs: THREE.InstancedBufferAttribute[]
  private readonly pos: Float32Array
  private readonly size: Float32Array
  private readonly uv: Float32Array
  private readonly color: Float32Array
  private readonly over: Float32Array
  private readonly cellRect: (cell: number) => readonly [number, number, number]
  private n = 0

  constructor(capacity: number, map: THREE.Texture | null, cellRect: (cell: number) => readonly [number, number, number]) {
    this.capacity = capacity
    this.cellRect = cellRect
    const g = new THREE.InstancedBufferGeometry()
    g.setIndex([0, 1, 2, 0, 2, 3])
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
    const inst = (k: number): THREE.InstancedBufferAttribute => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * k), k)
      a.setUsage(THREE.DynamicDrawUsage)
      return a
    }
    const iPos = inst(3)
    const iSize = inst(4)
    const iUv = inst(4)
    const iColor = inst(4)
    const iOver = inst(1)
    g.setAttribute('iPos', iPos)
    g.setAttribute('iSize', iSize)
    g.setAttribute('iUv', iUv)
    g.setAttribute('iColor', iColor)
    g.setAttribute('iOver', iOver)
    g.instanceCount = 0
    // bounds are meaningless for shader-placed sprites (the mesh is never frustum culled)
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity)
    this.geometry = g
    this.attrs = [iPos, iSize, iUv, iColor, iOver]
    this.pos = iPos.array as Float32Array
    this.size = iSize.array as Float32Array
    this.uv = iUv.array as Float32Array
    this.color = iColor.array as Float32Array
    this.over = iOver.array as Float32Array
    this.material = premultiplied(
      new THREE.ShaderMaterial({
        name: 'fx-sprites',
        uniforms: { map: { value: map } },
        vertexShader: SPRITE_VS,
        fragmentShader: SPRITE_FS,
      }),
    )
    const mesh = new THREE.Mesh(g, this.material)
    mesh.name = 'fx:sprites'
    mesh.frustumCulled = false
    mesh.matrixAutoUpdate = false
    mesh.renderOrder = 21
    mesh.visible = false
    this.mesh = mesh
  }

  get count(): number {
    return this.n
  }

  begin(): void {
    this.n = 0
  }

  /** Queue one sprite this frame; silently drops it when the pool is full. */
  add(s: SpriteWrite): void {
    if (this.n >= this.capacity || s.a <= 0.004) return
    const i = this.n++
    this.pos[i * 3] = s.x
    this.pos[i * 3 + 1] = s.y
    this.pos[i * 3 + 2] = s.z
    this.size[i * 4] = s.hw
    this.size[i * 4 + 1] = s.hh
    this.size[i * 4 + 2] = Math.cos(s.angle)
    this.size[i * 4 + 3] = Math.sin(s.angle)
    const [u, v, d] = this.cellRect(s.cell)
    this.uv[i * 4] = u
    this.uv[i * 4 + 1] = v
    this.uv[i * 4 + 2] = d
    this.uv[i * 4 + 3] = d
    this.color[i * 4] = s.r
    this.color[i * 4 + 1] = s.g
    this.color[i * 4 + 2] = s.b
    this.color[i * 4 + 3] = s.a
    this.over[i] = s.over
  }

  end(): void {
    const n = this.n
    this.geometry.instanceCount = n
    this.mesh.visible = n > 0
    if (n === 0) return
    for (const a of this.attrs) {
      a.clearUpdateRanges()
      a.addUpdateRange(0, n * a.itemSize)
      a.needsUpdate = true
    }
  }

  dispose(): void {
    this.geometry.dispose()
    this.material.dispose()
  }
}

const RIBBON_VS = /* glsl */ `
attribute vec3 aTan;
attribute vec4 aSide;
attribute vec4 aColor;
attribute vec2 aUv;
varying vec4 vColor;
varying vec2 vUv;
varying float vStyle;
void main() {
  vec4 mv = viewMatrix * vec4(position, 1.0);
  vec3 t = (viewMatrix * vec4(aTan, 0.0)).xyz;
  vec3 s = cross(t, normalize(-mv.xyz));
  float l = length(s);
  s = l > 1e-7 ? s / l : vec3(0.0, 1.0, 0.0);
  mv.xyz += s * (aSide.z + aSide.x * aSide.y);
  gl_Position = projectionMatrix * mv;
  vColor = aColor;
  vUv = aUv;
  vStyle = aSide.w;
}
`

const RIBBON_FS = /* glsl */ `
uniform vec3 uHot;
varying vec4 vColor;
varying vec2 vUv;
varying float vStyle;
float strand(float v, float c, float w) {
  float d = (v - c) / w;
  return exp(-d * d);
}
void main() {
  float v = vUv.y;
  float u = vUv.x;
  vec3 col = vColor.rgb;
  float a;
  float over;
  if (vStyle < 0.5) {
    // motion line: one soft stroke
    a = 1.0 - smoothstep(0.3, 1.0, abs(v));
    over = 0.5;
  } else {
    // gold smear (art 06): a white-hot core and fine strands that fan apart toward the tail
    float fan = 0.55 + 0.45 * (1.0 - u);
    float core = strand(v, 0.0, 0.34);
    float s = 0.65 * strand(v, 0.52 * fan, 0.09) + 0.5 * strand(v, -0.38 * fan, 0.08) + 0.4 * strand(v, 0.84 * fan, 0.06) + 0.3 * strand(v, -0.74 * fan, 0.05);
    a = clamp(0.8 * core + s + 0.18, 0.0, 1.0) * (1.0 - smoothstep(0.82, 1.0, abs(v)));
    col = mix(col, uHot, clamp(core * 1.15, 0.0, 1.0));
    over = 0.0;
  }
  a *= vColor.a;
  if (a < 0.004) discard;
  vec3 c = linearToOutputTexel(vec4(col, 1.0)).rgb;
  gl_FragColor = vec4(c * a, a * over);
}
`

export const RIBBON_LINE = 0
export const RIBBON_SMEAR = 1

export class RibbonBatch {
  readonly mesh: THREE.Mesh
  readonly material: THREE.ShaderMaterial
  /** Ribbons and points per ribbon (each point is two vertices, one either side of the path). */
  readonly ribbons: number
  readonly points: number
  private readonly geometry: THREE.BufferGeometry
  private readonly attrs: THREE.BufferAttribute[]
  private readonly pos: Float32Array
  private readonly tan: Float32Array
  private readonly side: Float32Array
  private readonly color: Float32Array
  private readonly uv: Float32Array
  private n = 0

  constructor(ribbons: number, points: number, hot: THREE.Color) {
    this.ribbons = ribbons
    this.points = points
    const verts = ribbons * points * 2
    const g = new THREE.BufferGeometry()
    const attr = (k: number): THREE.BufferAttribute => {
      const a = new THREE.BufferAttribute(new Float32Array(verts * k), k)
      a.setUsage(THREE.DynamicDrawUsage)
      return a
    }
    const position = attr(3)
    const aTan = attr(3)
    const aSide = attr(4)
    const aColor = attr(4)
    const aUv = attr(2)
    g.setAttribute('position', position)
    g.setAttribute('aTan', aTan)
    g.setAttribute('aSide', aSide)
    g.setAttribute('aColor', aColor)
    g.setAttribute('aUv', aUv)
    const index: number[] = []
    for (let r = 0; r < ribbons; r++)
      for (let k = 0; k < points - 1; k++) {
        const a = (r * points + k) * 2
        const c = a + 2
        index.push(a, c, a + 1, a + 1, c, c + 1)
      }
    g.setIndex(index)
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity)
    g.setDrawRange(0, 0)
    this.geometry = g
    this.attrs = [position, aTan, aSide, aColor, aUv]
    this.pos = position.array as Float32Array
    this.tan = aTan.array as Float32Array
    this.side = aSide.array as Float32Array
    this.color = aColor.array as Float32Array
    this.uv = aUv.array as Float32Array
    // the side of each vertex never changes
    for (let v = 0; v < verts; v++) {
      const s = v % 2 === 0 ? -1 : 1
      this.side[v * 4] = s
      this.uv[v * 2 + 1] = s
    }
    this.material = premultiplied(
      new THREE.ShaderMaterial({
        name: 'fx-ribbons',
        uniforms: { uHot: { value: hot } },
        vertexShader: RIBBON_VS,
        fragmentShader: RIBBON_FS,
      }),
    )
    this.material.side = THREE.DoubleSide
    const mesh = new THREE.Mesh(g, this.material)
    mesh.name = 'fx:ribbons'
    mesh.frustumCulled = false
    mesh.matrixAutoUpdate = false
    mesh.renderOrder = 20
    mesh.visible = false
    this.mesh = mesh
  }

  get count(): number {
    return this.n
  }

  begin(): void {
    this.n = 0
  }

  /** Claim the next ribbon slot (-1 when full). Write all of its `points` with point(). */
  claim(): number {
    return this.n < this.ribbons ? this.n++ : -1
  }

  /**
   * Point k of ribbon r: centre (m), path tangent, half width and sideways offset (m, along the screen-facing side
   * vector), style (RIBBON_LINE | RIBBON_SMEAR), linear colour and opacity, u (0 tail .. 1 head).
   */
  point(r: number, k: number, x: number, y: number, z: number, tx: number, ty: number, tz: number, halfWidth: number, offset: number, style: number, cr: number, cg: number, cb: number, ca: number, u: number): void {
    const v0 = (r * this.points + k) * 2
    for (let j = 0; j < 2; j++) {
      const v = v0 + j
      this.pos[v * 3] = x
      this.pos[v * 3 + 1] = y
      this.pos[v * 3 + 2] = z
      this.tan[v * 3] = tx
      this.tan[v * 3 + 1] = ty
      this.tan[v * 3 + 2] = tz
      this.side[v * 4 + 1] = halfWidth
      this.side[v * 4 + 2] = offset
      this.side[v * 4 + 3] = style
      this.color[v * 4] = cr
      this.color[v * 4 + 1] = cg
      this.color[v * 4 + 2] = cb
      this.color[v * 4 + 3] = ca
      this.uv[v * 2] = u
    }
  }

  end(): void {
    const n = this.n
    this.mesh.visible = n > 0
    this.geometry.setDrawRange(0, n * (this.points - 1) * 6)
    if (n === 0) return
    const verts = n * this.points * 2
    for (const a of this.attrs) {
      a.clearUpdateRanges()
      a.addUpdateRange(0, verts * a.itemSize)
      a.needsUpdate = true
    }
  }

  dispose(): void {
    this.geometry.dispose()
    this.material.dispose()
  }
}
