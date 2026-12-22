// Facet shading of the hero cats (src/render/cat/facets.ts): only bodies whose GLB asks for it (primitive extra
// cbFacet) get the blend, the patch lands right after three's normal chunk, and every patched material shares one
// program, so the stage's precompile covers it.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { applyFacetShading, applyFacetShadingTo, facetAmount, patchFacetShader } from '../src/render/cat/facets.ts'

function body(name: string, extra?: unknown, mat: THREE.Material = new THREE.MeshStandardMaterial({ name: 'fur' })): THREE.Mesh {
  const g = new THREE.BoxGeometry(0.1, 0.1, 0.1)
  if (extra !== undefined) g.userData.cbFacet = extra
  const m = new THREE.Mesh(g, mat)
  m.name = name
  return m
}

describe('facet shading', () => {
  test('reads the blend from the geometry extras and rejects anything else', () => {
    assert.equal(facetAmount(body('body').geometry), null)
    assert.equal(facetAmount(body('body', 0.38).geometry), 0.38)
    assert.equal(facetAmount(body('body', 3).geometry), 1)
    for (const bad of [0, -0.2, Number.NaN, '0.4', null]) assert.equal(facetAmount(body('body', bad).geometry), null)
  })

  test('the patch mixes the derivative normal in after the stock normal and keeps the rest of the shader', () => {
    const src = THREE.ShaderLib.standard.fragmentShader
    const shader = { fragmentShader: src, uniforms: {} as Record<string, THREE.IUniform> }
    const u = { value: 0.4 }
    assert.equal(patchFacetShader(shader, u), true)
    assert.equal(shader.uniforms.cbFacet, u)
    const out = shader.fragmentShader
    assert.match(out, /uniform float cbFacet;/)
    const begin = out.indexOf('#include <normal_fragment_begin>')
    const mix = out.indexOf('normal = normalize( mix( normal, cbFacetN, cbFacet ) );')
    const maps = out.indexOf('#include <normal_fragment_maps>')
    assert.ok(begin >= 0 && mix > begin && maps > mix, 'blend sits between the normal chunks')
    assert.match(out, /cross\( dFdx\( vViewPosition \), dFdy\( vViewPosition \) \)/)
    assert.equal(out.replace(/\n\t\{[\s\S]*?\n\t\}/, '').replace('#include <common>\nuniform float cbFacet;', '#include <common>'), src)
    // a shader without the chunk is left alone
    const other = { fragmentShader: 'void main() {}', uniforms: {} as Record<string, THREE.IUniform> }
    assert.equal(patchFacetShader(other, u), false)
    assert.equal(other.fragmentShader, 'void main() {}')
  })

  test('only hero bodies with a standard material change, and they share one program key', () => {
    const root = new THREE.Group()
    const hero = body('body', 0.38)
    const plain = body('body_1')
    const lid = body('lid_L', 0.38)
    const basic = body('body_2', 0.38, new THREE.MeshBasicMaterial())
    root.add(hero, plain, lid, basic)
    const stockKey = (plain.material as THREE.Material).customProgramCacheKey()
    assert.equal(applyFacetShadingTo(root), 1)
    const m = hero.material as THREE.MeshStandardMaterial
    assert.equal(m.userData.cbFacet.value, 0.38)
    assert.equal(m.customProgramCacheKey(), 'cbFacet')
    assert.equal((plain.material as THREE.Material).customProgramCacheKey(), stockKey)
    assert.equal((lid.material as THREE.Material).customProgramCacheKey(), stockKey)
    const other = new THREE.MeshStandardMaterial()
    applyFacetShading(other, 0.5)
    assert.equal(other.customProgramCacheKey(), m.customProgramCacheKey())
    // onBeforeCompile wires the material's own uniform into the program
    const shader = { fragmentShader: THREE.ShaderLib.standard.fragmentShader, uniforms: {} as Record<string, THREE.IUniform>, vertexShader: '' }
    m.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, undefined as unknown as THREE.WebGLRenderer)
    assert.equal(shader.uniforms.cbFacet, m.userData.cbFacet)
  })
})
