// Coat look for the hero cats (and the sleeper / spectators on cat_base): phone-size contrast, a warm rim so
// Cash's black fur keeps form instead of reading as a blob, and a slight lift in the darkest coat so the tuxedo
// sheen holds under the golden key. Applied after facet shading; one shared program per coat kind.
import * as THREE from 'three'
import { facetShaded } from './facets.ts'

export type CoatKind = 'mango' | 'cash' | 'tabby' | 'dark' | 'light'

export interface CoatLook {
  contrast: number
  sat: number
  lift: number
  rimAmt: number
  rimPow: number
  rimColor: readonly [number, number, number]
}

/** Tuned at 390x844 against art 01-Cast and 02-Duck. */
export const COAT_LOOK: Record<CoatKind, CoatLook> = {
  mango: { contrast: 1.28, sat: 1.2, lift: 0.008, rimAmt: 0.18, rimPow: 2.5, rimColor: [1.0, 0.76, 0.4] },
  cash: { contrast: 1.22, sat: 1.1, lift: 0.022, rimAmt: 0.4, rimPow: 2.4, rimColor: [1.0, 0.76, 0.42] },
  tabby: { contrast: 1.34, sat: 1.18, lift: 0.012, rimAmt: 0.18, rimPow: 2.5, rimColor: [1.0, 0.78, 0.46] },
  dark: { contrast: 1.12, sat: 1.02, lift: 0.01, rimAmt: 0.22, rimPow: 2.8, rimColor: [0.95, 0.74, 0.42] },
  light: { contrast: 1.16, sat: 1.1, lift: 0.002, rimAmt: 0.12, rimPow: 2.7, rimColor: [1.0, 0.8, 0.5] },
}

export function coatKindOf(style: string, coat: string): CoatKind {
  if (style === 'mango' || coat === 'mango') return 'mango'
  if (style === 'cash' || coat === 'cash') return 'cash'
  if (coat === 'sleeper') return 'tabby'
  if (coat === 'black') return 'dark'
  if (coat === 'grey' || coat === 'calico') return 'light'
  return 'tabby'
}

const MAP = '#include <map_fragment>'
const OPAQUE = '#include <opaque_fragment>'

const MAP_GLSL = `${MAP}
	{
		float cbL = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
		diffuseColor.rgb = mix( vec3( cbL ), diffuseColor.rgb, cbCoatSat );
		diffuseColor.rgb = ( diffuseColor.rgb - 0.5 ) * cbCoatContrast + 0.5 + cbCoatLift;
		diffuseColor.rgb = clamp( diffuseColor.rgb, 0.0, 1.0 );
	}`

const RIM_GLSL = `
	{
		float cbNdV = max( dot( normal, normalize( vViewPosition ) ), 0.0 );
		float cbRim = pow( 1.0 - cbNdV, cbCoatRimPow );
		outgoingLight += cbCoatRimColor * ( cbRim * cbCoatRimAmt );
	}
${OPAQUE}`

export function patchCoatShader(
  shader: { fragmentShader: string; uniforms: Record<string, THREE.IUniform> },
  look: CoatLook,
): boolean {
  if (!shader.fragmentShader.includes(MAP) || !shader.fragmentShader.includes(OPAQUE)) return false
  shader.uniforms.cbCoatContrast = { value: look.contrast }
  shader.uniforms.cbCoatSat = { value: look.sat }
  shader.uniforms.cbCoatLift = { value: look.lift }
  shader.uniforms.cbCoatRimAmt = { value: look.rimAmt }
  shader.uniforms.cbCoatRimPow = { value: look.rimPow }
  shader.uniforms.cbCoatRimColor = { value: new THREE.Color().setRGB(...look.rimColor) }
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
uniform float cbCoatContrast;
uniform float cbCoatSat;
uniform float cbCoatLift;
uniform float cbCoatRimAmt;
uniform float cbCoatRimPow;
uniform vec3 cbCoatRimColor;`,
    )
    .replace(MAP, MAP_GLSL)
    .replace(OPAQUE, RIM_GLSL)
  return true
}

const patched = new WeakMap<THREE.Material, CoatKind>()

/** Give a fur / lid / mouth material the coat look. Chains with an existing facet patch. */
export function applyCoatLook(material: THREE.Material, kind: CoatKind): boolean {
  const mat = material as THREE.MeshStandardMaterial
  if (!mat.isMeshStandardMaterial) return false
  if (patched.has(material)) return true
  patched.set(material, kind)
  const look = COAT_LOOK[kind]
  const prev = mat.onBeforeCompile
  const prevKey = mat.customProgramCacheKey.bind(mat)
  const hadFacet = facetShaded(material) !== null
  mat.onBeforeCompile = (shader, renderer) => {
    prev?.call(mat, shader, renderer)
    patchCoatShader(shader, look)
  }
  mat.customProgramCacheKey = () => `${hadFacet || prevKey() === 'cbFacet' ? 'cbFacet+' : ''}cbCoat:${kind}`
  mat.needsUpdate = true
  return true
}

export function coatLookKind(material: THREE.Material): CoatKind | null {
  return patched.get(material) ?? null
}

/** Apply the coat look to every fur, lid and mouth material under `root`. */
export function applyCoatLookTo(root: THREE.Object3D, kind: CoatKind): number {
  let n = 0
  const seen = new Set<THREE.Material>()
  root.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    const name = m.name
    if (!name.startsWith('body')) return
    const mats = Array.isArray(m.material) ? m.material : [m.material]
    for (const mat of mats) {
      if (!mat || seen.has(mat)) continue
      seen.add(mat)
      if (applyCoatLook(mat, kind)) n++
    }
  })
  return n
}
