// The renderer's tone curve: ACES with a warm toe, installed as three's CustomToneMapping. Kept free of layout
// imports so node --test can check it against the installed three build.
import * as THREE from 'three'

/** three's placeholder body for THREE.CustomToneMapping, replaced by installToneCurve. */
export const CUSTOM_TONE_STUB = 'vec3 CustomToneMapping( vec3 color ) { return color; }'

/** Name of the lift constant in the patched chunk (also the marker that makes the install idempotent). */
const MARK = 'cbToeLift'

/**
 * Patch the shared tone-mapping chunk so CustomToneMapping returns c + lift * (1 - c)^4, where c is the ACES output:
 * the darkest pixels settle on `lift` (linear RGB) instead of black and the lift is gone before the mid-tones.
 * Installs once per page (later calls keep the first lift). Returns false when this three build has no stub to
 * replace: the caller should then use plain ACES, since CustomToneMapping would be no tone mapping at all.
 */
export function installToneCurve(lift: readonly [number, number, number]): boolean {
  const chunk = THREE.ShaderChunk.tonemapping_pars_fragment
  if (chunk.includes(MARK)) return true
  if (!chunk.includes(CUSTOM_TONE_STUB)) return false
  const [r, g, b] = lift.map((x) => x.toFixed(5))
  THREE.ShaderChunk.tonemapping_pars_fragment = chunk.replace(
    CUSTOM_TONE_STUB,
    `vec3 CustomToneMapping( vec3 color ) {
	vec3 c = ACESFilmicToneMapping( color );
	vec3 k = 1.0 - c;
	k *= k;
	k *= k;
	const vec3 ${MARK} = vec3( ${r}, ${g}, ${b} );
	return c + ${MARK} * k;
}`,
  )
  return true
}

/** The toe for one channel of the ACES output, as the shader computes it (tests and tooling). */
export function toeLift(c: number, lift: number): number {
  return c + lift * (1 - c) ** 4
}
