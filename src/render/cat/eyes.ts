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

const CHUNK = '#include <emissivemap_fragment>'
const f = (x: number): string => x.toFixed(4)

/** The GLSL that goes in right after three's emissivemap_fragment chunk (exported for tests). */
export const CATCH_GLSL = `${CHUNK}
#ifdef USE_MAP
	{
		vec2 cbE = vMapUv - vec2( 0.5 );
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
