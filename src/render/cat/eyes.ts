// A painted catchlight for the cats' eyes (V2 ART.md: Cash needs "a visible iris highlight against dark fur" at
// phone size). The eyeball's iris texture is greyscale tinted by the material colour, so a white texel in it would
// only turn yellow; instead the eye material adds a small emissive spot at a fixed place on the iris (UV space:
// azimuthal-equidistant about the eye's forward pole, +u toward the cat's left, +v up, the visible almond within
// about 0.06 of the centre vertically). Fixed in the eye, like a painted highlight, so it reads at any angle and
// in shade; the upper lid covers it when the eye closes.
//
// V2 cycle 2 (C2R2-01: "the eyes are dots at phone size: Cash's eye is about 6-7 CSS px, so the slit pupil does not
// read"): the same program also paints a wider pupil over the iris texture's slit, a lens pointed top and bottom that
// darkens both the iris colour and its glow, and the catchlight is larger and brighter. The acting's lids leave the
// band from about 11 to 35 degrees below the iris centre open in the duel, so the lens runs tall enough to cross it.
import * as THREE from 'three'

/** Catchlight centre offset from the iris centre (UV), inner and outer radius (UV), added emissive (linear).
 * cats4 (c4-2): sized to survive at 390x844 (the core 5 degrees of the eyeball across, about 3 px at the combat
 * lens; it was 3 degrees and vanished) and moved from 11 degrees above the iris centre to 15 below it, inside the
 * band the acting's face-off lids leave open (Cash at lids 0.40: from 11 to 35 degrees below the centre). */
export const CATCHLIGHT = { du: 0.042, dv: -0.042, r0: 0.02, r1: 0.034, strength: 2.6 } as const

/** The painted pupil (UV about the iris centre): half width at the centre, half height to the points, and how much
 * of the iris colour it removes (the glow goes entirely). 1 UV is about 99 mm of arc on the 15.8 mm eyeball, so the
 * centre is 6.4 mm across against the 15.6 mm almond (the iris texture's own slit is 4 mm). v2fixd: at 390 x 844
 * the texture's slit, seen across the gaze turn, was 1-2 device px and vanished. */
export const PUPIL = { w: 0.032, h: 0.088, depth: 0.96 } as const

/** V3 iris rim (CatBeef-V3 PROMPTS.md, Cash: "add iris rim and lid contrast"; art 01: amber irises that deepen
 * toward their edge inside a dark lid line). From r0 to r1 (UV from the iris centre) the iris colour and its glow
 * are multiplied toward `tint`: the bright centre with the pupil stays, the almond's corners and lower edge go deep
 * amber, so the eye reads as a lit disc framed by the lids instead of a flat yellow chip on the black fur. The
 * visible almond reaches about 0.09 UV above and below the centre and 0.2 to the sides (the iris texture's own edge
 * is at 0.2, 72 degrees). */
export const IRIS_RIM = { r0: 0.07, r1: 0.15, tint: [0.92, 0.62, 0.3] } as const

const CHUNK = '#include <emissivemap_fragment>'
const f = (x: number): string => x.toFixed(4)

/** The GLSL that goes in right after three's emissivemap_fragment chunk (exported for tests). */
export const CATCH_GLSL = `${CHUNK}
#ifdef USE_MAP
	{
		vec2 cbE = vMapUv - vec2( 0.5 );
		vec3 cbRim = mix( vec3( 1.0 ), vec3( ${IRIS_RIM.tint.map(f).join(', ')} ), smoothstep( ${f(IRIS_RIM.r0)}, ${f(IRIS_RIM.r1)}, length( cbE ) ) );
		diffuseColor.rgb *= cbRim;
		totalEmissiveRadiance *= cbRim;
		float cbHalf = ${f(PUPIL.w)} * sqrt( clamp( 1.0 - pow2( cbE.y / ${f(PUPIL.h)} ), 0.0, 1.0 ) );
		float cbAa = fwidth( cbE.x ) + 0.0005;
		float cbPupil = 1.0 - smoothstep( cbHalf - cbAa, cbHalf + cbAa, abs( cbE.x ) );
		diffuseColor.rgb *= 1.0 - ${f(PUPIL.depth)} * cbPupil;
		totalEmissiveRadiance *= 1.0 - cbPupil;
		float cbCatch = 1.0 - smoothstep( ${f(CATCHLIGHT.r0)}, ${f(CATCHLIGHT.r1)}, length( vMapUv - vec2( ${f(0.5 + CATCHLIGHT.du)}, ${f(0.5 + CATCHLIGHT.dv)} ) ) );
		totalEmissiveRadiance += vec3( cbCatch * ${f(CATCHLIGHT.strength)} );
	}
#endif`

const patched = new WeakSet<THREE.Material>()

/** Give an eye material the catchlight. All patched materials share one program (customProgramCacheKey), built by
 * the stage's precompile with the rest. Returns false for a non-standard material or one without the iris map. */
export function applyCatchlight(material: THREE.Material): boolean {
  const mat = material as THREE.MeshStandardMaterial
  if (!mat.isMeshStandardMaterial || !mat.map) return false
  if (patched.has(material)) return true
  patched.add(material)
  mat.onBeforeCompile = (shader) => {
    if (shader.fragmentShader.includes(CHUNK)) shader.fragmentShader = shader.fragmentShader.replace(CHUNK, CATCH_GLSL)
  }
  mat.customProgramCacheKey = () => 'cbEyeCatch'
  mat.needsUpdate = true
  return true
}

// ---------------------------------------------------------------------------------------------------------------
// Closed and squeezed lids (cycle 3, F2-1: "Cash's squeezed eyes read as dark empty sockets" in the free bap's
// close-up; the blink and the sleeper's shut eyes too). The lid shells are smooth caps a hair over the eyeball, deep
// in the eye window: shut, they faced down and forward, away from the key, so a black lid read as a hole and Mango's
// as an outlined almond. Each lid vertex now carries its distance from the lid's free edge (cbLidEdge, metres, bind
// pose; set at load by prepareLidEdges, before the parts merge), and one shared program paints, in the lid only:
//   - a crisp dark lash line along the free edge (the closed eye's one line);
//   - the fur above it lifted to the value of the lit brow (dark coats more, light coats less);
//   - a soft band of light across the lid's bulge, so a shut lid reads as a lid, not a recess.
// Other parts merged with the lids (the hero mouth) carry the sentinel LID_NONE and are untouched.

/** cbLidEdge of a vertex that is not on a lid (the mouth merged with the hero lids). */
export const LID_NONE = 1

/** Lid shading. lash: metres from the free edge (full lash colour inside lash[0], none past lash[1]); lashColor
 * linear RGB; lift: albedo multiplier for a lid whose fur luma is at or under liftLuma[0] .. at or over liftLuma[1];
 * bulge: the band of light (in from b0 to b1, out by b2, metres from the edge) and its strength. */
export const LID = {
  lash: [0.0006, 0.0014],
  lashColor: [0.008, 0.006, 0.005],
  lift: [2.6, 1.15],
  liftLuma: [0.012, 0.2],
  bulge: [0.0016, 0.0036, 0.009, 0.55],
} as const

const MAP_CHUNK = '#include <map_fragment>'
const EMISSIVE_CHUNK = '#include <emissivemap_fragment>'
const LID_FRAG = `${MAP_CHUNK}
	float cbLidOn = 1.0 - step( 0.5, vCbLidEdge );
	float cbLash = cbLidOn * ( 1.0 - smoothstep( ${f(LID.lash[0] * 1000)}, ${f(LID.lash[1] * 1000)}, vCbLidEdge * 1000.0 ) );
	{
		float cbLuma = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
		float cbLift = mix( ${f(LID.lift[0])}, ${f(LID.lift[1])}, smoothstep( ${f(LID.liftLuma[0])}, ${f(LID.liftLuma[1])}, cbLuma ) );
		float cbMm = vCbLidEdge * 1000.0;
		float cbBulge = smoothstep( ${f(LID.bulge[0] * 1000)}, ${f(LID.bulge[1] * 1000)}, cbMm ) * ( 1.0 - smoothstep( ${f(LID.bulge[1] * 1000)}, ${f(LID.bulge[2] * 1000)}, cbMm ) );
		diffuseColor.rgb *= mix( 1.0, cbLift * ( 1.0 + ${f(LID.bulge[3])} * cbBulge ), cbLidOn );
		diffuseColor.rgb = mix( diffuseColor.rgb, vec3( ${LID.lashColor.map(f).join(', ')} ), cbLash );
	}`
const LID_EMISSIVE = `${EMISSIVE_CHUNK}
	totalEmissiveRadiance *= 1.0 - cbLash;`

/** The lid fragment GLSL (exported for tests). */
export const LID_GLSL = { map: LID_FRAG, emissive: LID_EMISSIVE }

/**
 * Each vertex's distance (metres, in the geometry's own space) from the mesh's open boundary: the lid's free edge.
 * Positions are welded first (an exporter may split a vertex along UV seams). A closed mesh gets LID_NONE everywhere.
 */
export function lidEdgeDistance(g: THREE.BufferGeometry): Float32Array {
  const pos = g.attributes.position as THREE.BufferAttribute
  const n = pos.count
  const out = new Float32Array(n).fill(LID_NONE)
  const index = g.index
  if (!index) return out
  const key = new Map<string, number>()
  const weld = new Int32Array(n)
  for (let v = 0; v < n; v++) {
    const k = `${Math.round(pos.getX(v) * 1e5)},${Math.round(pos.getY(v) * 1e5)},${Math.round(pos.getZ(v) * 1e5)}`
    let id = key.get(k)
    if (id === undefined) key.set(k, (id = key.size))
    weld[v] = id
  }
  const edges = new Map<string, { a: number; b: number; n: number }>()
  for (let t = 0; t + 2 < index.count; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = index.getX(t + e)
      const b = index.getX(t + ((e + 1) % 3))
      const wa = weld[a]!
      const wb = weld[b]!
      const k = wa < wb ? `${wa}:${wb}` : `${wb}:${wa}`
      const rec = edges.get(k)
      if (rec) rec.n++
      else edges.set(k, { a, b, n: 1 })
    }
  }
  const segs: Array<[THREE.Vector3, THREE.Vector3]> = []
  for (const { a, b, n: c } of edges.values()) if (c === 1) segs.push([new THREE.Vector3().fromBufferAttribute(pos, a), new THREE.Vector3().fromBufferAttribute(pos, b)])
  if (!segs.length) return out
  const p = new THREE.Vector3()
  const line = new THREE.Line3()
  const q = new THREE.Vector3()
  for (let v = 0; v < n; v++) {
    p.fromBufferAttribute(pos, v)
    let best = Infinity
    for (const [a, b] of segs) {
      line.set(a, b).closestPointToPoint(p, true, q)
      best = Math.min(best, q.distanceTo(p))
    }
    out[v] = best
  }
  return out
}

/**
 * Give every lid mesh under `root` its cbLidEdge attribute, and the parts the hero models merge with the lids (the
 * mouth: same material) the sentinel, so the merge (batching.mergeSkinnedParts) still finds the same attributes on
 * both. Run it on a loaded GLB before mergeSkinnedParts and before cloning. Returns the number of lid meshes.
 */
export function prepareLidEdges(root: THREE.Object3D): number {
  let lids = 0
  root.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh || m.name.startsWith('body') || m.name.startsWith('eye') || m.name === 'whiskers') return
    const g = m.geometry
    if (g.attributes.cbLidEdge) {
      if (m.name.startsWith('lid')) lids++
      return
    }
    const d = m.name.startsWith('lid') ? lidEdgeDistance(g) : new Float32Array(g.attributes.position!.count).fill(LID_NONE)
    g.setAttribute('cbLidEdge', new THREE.BufferAttribute(d, 1))
    if (m.name.startsWith('lid')) lids++
  })
  return lids
}

const lidPatched = new WeakSet<THREE.Material>()

/** Patch one lid material (onBeforeCompile; one shared program). False for a non-standard material. */
export function applyLidShading(material: THREE.Material): boolean {
  const mat = material as THREE.MeshStandardMaterial
  if (!mat.isMeshStandardMaterial) return false
  if (lidPatched.has(material)) return true
  lidPatched.add(material)
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float cbLidEdge;\nvarying float vCbLidEdge;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvCbLidEdge = cbLidEdge;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vCbLidEdge;')
      .replace(MAP_CHUNK, LID_FRAG)
      .replace(EMISSIVE_CHUNK, LID_EMISSIVE)
  }
  mat.customProgramCacheKey = () => 'cbLid'
  mat.needsUpdate = true
  return true
}

/**
 * Patch the material of every mesh under `root` whose geometry carries cbLidEdge and whose name contains a lid (the
 * hero models' merged lids and mouth, cat_base's merged lids, the lab's separate lids). A lid material that a part
 * without the attribute also draws with is cloned for the lids first. Returns how many meshes were patched.
 */
export function applyLidShadingTo(root: THREE.Object3D): number {
  const users = new Map<THREE.Material, THREE.Mesh[]>()
  root.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh || Array.isArray(m.material)) return
    const list = users.get(m.material)
    if (list) list.push(m)
    else users.set(m.material, [m])
  })
  let n = 0
  root.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh || Array.isArray(m.material) || !m.name.includes('lid') || !m.geometry.attributes.cbLidEdge) return
    const shared = (users.get(m.material) ?? []).some((u) => !u.geometry.attributes.cbLidEdge)
    if (shared) m.material = m.material.clone()
    if (applyLidShading(m.material)) n++
  })
  return n
}

/** Patch the eye material of every eye mesh under `root` (meshes named eye*). Returns how many changed. */
export function applyCatchlightTo(root: THREE.Object3D): number {
  let n = 0
  root.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh || !m.name.startsWith('eye') || Array.isArray(m.material)) return
    if (applyCatchlight(m.material)) n++
  })
  return n
}
