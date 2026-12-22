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

/** Apply the facet blend to every body mesh under `root` whose geometry asks for it. Returns how many changed. */
export function applyFacetShadingTo(root: THREE.Object3D): number {
  let n = 0
  root.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh || !m.name.startsWith('body') || Array.isArray(m.material)) return
    const amount = facetAmount(m.geometry)
    if (amount !== null && applyFacetShading(m.material, amount)) n++
  })
  return n
}
