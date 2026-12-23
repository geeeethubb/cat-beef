// Facet shading for the hero cats. Their bodies (mango.glb and cash.glb built with the hero profile of
// assets-src/cats/build.py) ship smooth vertex normals plus the primitive extra `cbFacet` (0..1), which GLTFLoader
// copies to geometry.userData. The fur material then mixes the true normal of the deformed triangle (the
// screen-space derivatives of the view position, as three.js flat shading computes it) into the smooth normal:
// the rounded volumes shade in soft gradients and each facet keeps a crisp edge, like the concept's low-poly
// sculpt (art/02, 03, 08, 12). The facet term comes from the skinned and morphed triangle, so a face that skinning
// stretches is lit as it now lies, never from its rest pose.
//
// Bodies without the extra (any classic-profile build: one shared normal per designed plane) keep the stock
// material and its program.
//
// V2 cycle 2 (the cats still read as "cardboard boxes": flat planes on faces and torsos): the GLB's body normals are
// one normal per designed plane, so every plane shaded as a flat card. softenBodyNormals blends each vertex's plane
// normal toward the smooth normal of the welded surface, by zone (SOFTEN): the cheeks, chest, sternum, flanks, belly
// and haunches shade in soft gradients like the concepts' painted fur, while the chipped and notched ears and the
// angular brow keep their crisp planes (CatBeef-V2/ART.md). Positions, weights, morphs and UVs are untouched, so the
// silhouette, the contacts and the rig contract are exactly the export's.
import * as THREE from 'three'

/** The facet blend a body geometry asks for (geometry.userData.cbFacet), or null for the stock shading. */
export function facetAmount(geometry: THREE.BufferGeometry): number | null {
  const v: unknown = geometry.userData?.cbFacet
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return null
  return Math.min(1, v)
}

const CHUNK = '#include <normal_fragment_begin>'

/** The GLSL that goes in right after three's normal_fragment_begin chunk (exported for tests). A material that is
 * already flat-shaded has nothing to mix. */
export const FACET_GLSL = `${CHUNK}
#ifndef FLAT_SHADED
	{
		vec3 cbFacetN = normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) );
		normal = normalize( mix( normal, cbFacetN, cbFacet ) );
		nonPerturbedNormal = normal;
	}
#endif`

/**
 * Patch the fragment shader of a three.js shader object (what onBeforeCompile receives): after the stock normal,
 * `normal = normalize(mix(normal, facetNormal, cbFacet))`. Returns false when the chunk is missing (the shader
 * is left alone).
 */
export function patchFacetShader(shader: { fragmentShader: string; uniforms: Record<string, THREE.IUniform> }, amount: THREE.IUniform<number>): boolean {
  if (!shader.fragmentShader.includes(CHUNK)) return false
  shader.uniforms.cbFacet = amount
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform float cbFacet;').replace(CHUNK, FACET_GLSL)
  return true
}

// the uniform of every patched material: patching again only changes the amount (one program, one uniform)
const patched = new WeakMap<THREE.Material, THREE.IUniform<number>>()

/**
 * Give a body material the facet blend. The material must belong to bodies only (the GLB's `fur` material does);
 * all patched materials share one program (customProgramCacheKey), which the stage's precompile builds with the
 * rest, so nothing compiles after the title. Returns false (and changes nothing) for a non-standard material.
 * Calling it again on the same material only changes the amount. Material.clone() copies neither onBeforeCompile
 * nor customProgramCacheKey, so a clone is stock until it is patched itself.
 */
export function applyFacetShading(material: THREE.Material, amount: number): boolean {
  const mat = material as THREE.MeshStandardMaterial
  if (!mat.isMeshStandardMaterial || !(amount > 0)) return false
  const known = patched.get(material)
  if (known) {
    known.value = Math.min(1, amount)
    mat.userData.cbFacet = known
    return true
  }
  const uniform: THREE.IUniform<number> = { value: Math.min(1, amount) }
  patched.set(material, uniform)
  mat.userData.cbFacet = uniform
  mat.onBeforeCompile = (shader) => {
    patchFacetShader(shader, uniform)
  }
  mat.customProgramCacheKey = () => 'cbFacet'
  mat.needsUpdate = true
  return true
}

/** The blend a material was patched with (applyFacetShading), or null for a stock material (tests, the cat lab). */
export function facetShaded(material: THREE.Material): number | null {
  return patched.get(material)?.value ?? null
}

/**
 * How far each zone's body normals blend from the designed plane's own normal (0) toward the welded surface's smooth
 * normal (1). A vertex takes the skin-weighted mix of its bones' zones, then the face masks: round the cheek sockets
 * (cheek), over each eye (brow) and on the ears (ear). `crease`: a face whose normal is further than this from a
 * vertex's own plane normal never bends it (the lips either side of the mouth slot, the two faces of an ear rim, the
 * hackle fins folded inside the back). Judged at 390 x 844 against art 01, 02, 03 and 08 (v2fixd).
 */
export const SOFTEN = {
  // V3 (CatBeef-V3 PROMPTS.md: "use controlled planes on ears, cheek tufts and brow ... without faceted cheeks or
  // tubular legs"; art 01): the body, the cheeks and the legs shade soft (torso 0.82, limb 0.7, paw 0.45, tail 0.62,
  // head 0.5, cheek 0.88 before); the ears, the brow and now the cheek tufts keep their planes. The head masks are
  // 1.1x the V2 ones: the V3 head set (assets-src/cats/catlib/headset.py) scales the head 1.10 about the skull.
  torso: 0.95, // chest, spine, pelvis, neck: sternum, flanks, belly, haunches, the scruff
  limb: 0.9, // scapula, upper arm, forearm, thigh, shin
  paw: 0.66, // paws, toes, hocks, feet: the toe grooves and heel points keep some edge
  tail: 0.72, // the plume's tufts keep their steps
  head: 0.72, // cranium, jaw, muzzle
  cheek: 0.96, // the jowls, full within cheekR[0] of socket_cheek_*, gone by cheekR[1]
  cheekR: [0.033, 0.068] as const,
  brow: 0.08, // the angular brow over each eye stays planed
  browOffset: [0, 0.0187, -0.0044] as const, // brow centre from eye_* (bind pose, m)
  browR: [0.0297, 0.0121, 0.0231] as const, // brow ellipsoid radii (m)
  tuft: 0.3, // the cheek tufts (the ruffs behind each jowl, under the ear) keep their combed planes
  tuftOffset: [-0.0038, -0.0214, -0.0467] as const, // ruff centre from socket_cheek_L (bind pose, m; x mirrors on R)
  tuftR: [0.032, 0.034, 0.028] as const, // tuft ellipsoid radii (m)
  ear: 0, // chipped and notched ears stay crisp
  crease: 68, // degrees
}

type Zone = 'torso' | 'limb' | 'paw' | 'tail' | 'head' | 'ear'
function zoneOf(bone: string): Zone {
  if (bone.startsWith('ear_')) return 'ear'
  if (bone.startsWith('tail')) return 'tail'
  if (/^(paw|toes|hock|foot)_/.test(bone)) return 'paw'
  if (/^(scapula|upperarm|forearm|thigh|shin)_/.test(bone)) return 'limb'
  if (/^(head|jaw|whisker|eye|lid|socket_cheek|socket_mouth)/.test(bone)) return 'head'
  return 'torso'
}

const sstep = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}

/** The softness of every vertex of a skinned body (bind pose), 0..1 (exported for tests and the cat lab). */
export function softness(mesh: THREE.SkinnedMesh, cfg: typeof SOFTEN = SOFTEN): Float32Array {
  const g = mesh.geometry
  const pos = g.attributes.position as THREE.BufferAttribute
  const sk = g.attributes.skinIndex as THREE.BufferAttribute
  const sw = g.attributes.skinWeight as THREE.BufferAttribute
  const bones = mesh.skeleton.bones
  const zones = bones.map((b) => zoneOf(b.name))
  const zone = zones.map((z) => cfg[z])
  const bindPos = (name: string): THREE.Vector3 | null => {
    const i = bones.findIndex((b) => b.name === name)
    return i < 0 ? null : new THREE.Vector3().setFromMatrixPosition(mesh.skeleton.boneInverses[i]!.clone().invert())
  }
  const cheeks = ['socket_cheek_L', 'socket_cheek_R'].map(bindPos).filter((v): v is THREE.Vector3 => v !== null)
  const tufts = cheeks.map((c) => new THREE.Vector3(c.x + Math.sign(c.x) * cfg.tuftOffset[0], c.y + cfg.tuftOffset[1], c.z + cfg.tuftOffset[2]))
  const brows = ['eye_L', 'eye_R']
    .map(bindPos)
    .filter((v): v is THREE.Vector3 => v !== null)
    .map((e) => e.add(new THREE.Vector3(...cfg.browOffset)))
  const out = new Float32Array(pos.count)
  const p = new THREE.Vector3()
  for (let v = 0; v < pos.count; v++) {
    let s = 0
    let wsum = 0
    let head = 0
    for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(v, k)
      if (w <= 0) continue
      const j = sk.getComponent(v, k)
      s += w * (zone[j] ?? cfg.torso)
      wsum += w
      if (zones[j] === 'head') head += w
    }
    s = wsum > 0 ? s / wsum : cfg.torso
    head = wsum > 0 ? head / wsum : 0
    p.fromBufferAttribute(pos, v).applyMatrix4(mesh.bindMatrix)
    if (head > 0) {
      let c = 0
      for (const q of cheeks) c = Math.max(c, 1 - sstep(cfg.cheekR[0], cfg.cheekR[1], p.distanceTo(q)))
      s += (cfg.cheek - s) * c * head
      let b = 0
      for (const q of brows) {
        const dx = (p.x - q.x) / cfg.browR[0]
        const dy = (p.y - q.y) / cfg.browR[1]
        const dz = (p.z - q.z) / cfg.browR[2]
        b = Math.max(b, 1 - sstep(0.6, 1, Math.sqrt(dx * dx + dy * dy + dz * dz)))
      }
      s += (cfg.brow - s) * b * head
      let tf = 0
      for (const q of tufts) {
        const dx = (p.x - q.x) / cfg.tuftR[0]
        const dy = (p.y - q.y) / cfg.tuftR[1]
        const dz = (p.z - q.z) / cfg.tuftR[2]
        tf = Math.max(tf, 1 - sstep(0.6, 1, Math.sqrt(dx * dx + dy * dy + dz * dz)))
      }
      s += (cfg.tuft - s) * tf * head
    }
    out[v] = Math.min(1, Math.max(0, s))
  }
  return out
}

/**
 * Blend a hero body's plane normals toward the welded smooth normal by zone (SOFTEN). Vertices that share a position
 * (the export splits them along every plane border) are one surface point; its smooth normal sums the area-weighted
 * normals of the faces round it that lie within `crease` of the vertex's own normal. Changes the geometry's normal
 * attribute once (clones share it) and returns how many vertices moved by more than a degree.
 */
export function softenBodyNormals(mesh: THREE.SkinnedMesh, cfg: typeof SOFTEN = SOFTEN): number {
  const g = mesh.geometry
  if (g.userData.cbSoftened) return 0
  const pos = g.attributes.position as THREE.BufferAttribute | undefined
  const nor = g.attributes.normal as THREE.BufferAttribute | undefined
  if (!pos || !nor || !g.attributes.skinIndex || !g.attributes.skinWeight || !mesh.skeleton) return 0
  g.userData.cbSoftened = true
  const n = pos.count
  // weld: one id per distinct position (0.01 mm grid; 17 bits an axis covers +-1.3 m, exact in a double)
  const key = new Map<number, number>()
  const weld = new Int32Array(n)
  let groups = 0
  const q = (x: number): number => Math.round(x * 1e5) + 65536
  for (let v = 0; v < n; v++) {
    const k = (q(pos.getX(v)) * 131072 + q(pos.getY(v))) * 131072 + q(pos.getZ(v))
    let id = key.get(k)
    if (id === undefined) key.set(k, (id = groups++))
    weld[v] = id
  }
  const index = g.index
  const tris = index ? index.count / 3 : n / 3
  const at = (i: number): number => (index ? index.getX(i) : i)
  // faces round each welded point (CSR)
  const count = new Int32Array(groups + 1)
  for (let i = 0; i < tris * 3; i++) count[weld[at(i)]! + 1]!++
  for (let i = 0; i < groups; i++) count[i + 1]! += count[i]!
  const fill = count.slice(0, groups)
  const faces = new Int32Array(tris * 3)
  for (let f = 0; f < tris; f++) for (let c = 0; c < 3; c++) faces[fill[weld[at(f * 3 + c)]!]!++] = f
  const fn = new Float32Array(tris * 3) // area-weighted face normals
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  for (let f = 0; f < tris; f++) {
    a.fromBufferAttribute(pos, at(f * 3))
    b.fromBufferAttribute(pos, at(f * 3 + 1)).sub(a)
    c.fromBufferAttribute(pos, at(f * 3 + 2)).sub(a)
    b.cross(c)
    fn[f * 3] = b.x
    fn[f * 3 + 1] = b.y
    fn[f * 3 + 2] = b.z
  }
  const soft = softness(mesh, cfg)
  const cosCrease = Math.cos((cfg.crease * Math.PI) / 180)
  const own = new THREE.Vector3()
  const sm = new THREE.Vector3()
  const f3 = new THREE.Vector3()
  const cos1 = Math.cos(Math.PI / 180)
  let moved = 0
  for (let v = 0; v < n; v++) {
    const s = soft[v]!
    if (s <= 0) continue
    own.fromBufferAttribute(nor, v).normalize()
    sm.set(0, 0, 0)
    const id = weld[v]!
    for (let i = count[id]!; i < count[id + 1]!; i++) {
      const f = faces[i]!
      f3.set(fn[f * 3]!, fn[f * 3 + 1]!, fn[f * 3 + 2]!)
      const len = f3.length()
      if (len <= 0 || f3.dot(own) < cosCrease * len) continue
      sm.add(f3)
    }
    if (sm.lengthSq() <= 0) continue
    sm.normalize()
    f3.copy(own).lerp(sm, s).normalize()
    if (f3.dot(own) < cos1) moved++
    nor.setXYZ(v, f3.x, f3.y, f3.z)
  }
  nor.needsUpdate = true
  return moved
}

/** Options for applyFacetShadingTo: `soften` false keeps the export's plane normals (the cat lab's &soft=0). */
export interface FacetOptions {
  soften?: boolean
}

/** Apply the facet blend to every body mesh under `root` whose geometry asks for it, and soften those bodies' plane
 * normals by zone (softenBodyNormals). Returns how many materials changed. */
export function applyFacetShadingTo(root: THREE.Object3D, opts: FacetOptions = {}): number {
  let n = 0
  root.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh || !m.name.startsWith('body') || Array.isArray(m.material)) return
    const amount = facetAmount(m.geometry)
    if (amount === null) return
    if (opts.soften !== false && (m as THREE.SkinnedMesh).isSkinnedMesh) softenBodyNormals(m as THREE.SkinnedMesh)
    if (applyFacetShading(m.material, amount)) n++
  })
  return n
}
