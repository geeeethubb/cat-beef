// A painted catchlight for the cats' eyes (V2 ART.md: Cash needs "a visible iris highlight against dark fur" at
// phone size). The eyeball's iris texture is greyscale tinted by the material colour, so a white texel in it would
// only turn yellow; instead the eye material adds a small emissive spot at a fixed place on the iris (UV space:
// azimuthal-equidistant about the eye's forward pole, +u toward the cat's left, +v up, the visible almond within
// about 0.06 of the centre vertically). Fixed in the eye, like a painted highlight, so it reads at any angle and
// in shade; the upper lid covers it when the eye closes.
import * as THREE from 'three'

/** Catchlight centre offset from the iris centre (UV), inner and outer radius (UV), added emissive (linear).
 * cats4 (c4-2): sized to survive at 390x844 (the core 5 degrees of the eyeball across, about 3 px at the combat
 * lens; it was 3 degrees and vanished) and moved from 11 degrees above the iris centre to 15 below it, inside the
 * band the acting's face-off lids leave open (Cash at lids 0.40: from 11 to 35 degrees below the centre). */
export const CATCHLIGHT = { du: 0.04, dv: -0.042, r0: 0.015, r1: 0.028, strength: 1.8 } as const

const CHUNK = '#include <emissivemap_fragment>'
const f = (x: number): string => x.toFixed(4)

/** The GLSL that goes in right after three's emissivemap_fragment chunk (exported for tests). */
export const CATCH_GLSL = `${CHUNK}
#ifdef USE_MAP
	{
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
