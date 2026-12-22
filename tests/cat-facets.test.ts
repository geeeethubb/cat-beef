// Facet shading of the hero cats (src/render/cat/facets.ts): only bodies whose GLB asks for it (primitive extra
// cbFacet) get the blend, the patch lands right after three's normal chunk of the real physical shader (before the
// normal maps), it stands down for flat-shaded materials, every patched material shares one program (so the
// stage's precompile covers it), a clone is patched on its own, and the shipped GLBs that carry smooth body normals
// also carry the request.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import * as THREE from 'three'
import { FACET_GLSL, applyFacetShading, applyFacetShadingTo, facetAmount, facetShaded, patchFacetShader } from '../src/render/cat/facets.ts'

function body(name: string, extra?: unknown, mat: THREE.Material = new THREE.MeshStandardMaterial({ name: 'fur' })): THREE.Mesh {
  const g = new THREE.BoxGeometry(0.1, 0.1, 0.1)
  if (extra !== undefined) g.userData.cbFacet = extra
  const m = new THREE.Mesh(g, mat)
  m.name = name
  return m
}

/** What three's WebGLPrograms hands onBeforeCompile for a MeshStandardMaterial (the physical shader). */
function compile(mat: THREE.Material): { fragmentShader: string; uniforms: Record<string, THREE.IUniform> } {
  const lib = THREE.ShaderLib.physical
  const shader = { fragmentShader: lib.fragmentShader, vertexShader: lib.vertexShader, uniforms: THREE.UniformsUtils.clone(lib.uniforms) }
  mat.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, undefined as unknown as THREE.WebGLRenderer)
  return shader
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
    // flat-shaded materials already shade from the facet: the blend is compiled out for them
    assert.ok(out.indexOf('#ifndef FLAT_SHADED') > begin && out.indexOf('#ifndef FLAT_SHADED') < mix, 'guarded by FLAT_SHADED')
    assert.equal(out.replace(FACET_GLSL, '#include <normal_fragment_begin>').replace('#include <common>\nuniform float cbFacet;', '#include <common>'), src)
    // a shader without the chunk is left alone
    const other = { fragmentShader: 'void main() {}', uniforms: {} as Record<string, THREE.IUniform> }
    assert.equal(patchFacetShader(other, u), false)
    assert.equal(other.fragmentShader, 'void main() {}')
  })

  test('on the real physical shader the mix lands after the normal chunk and before the normal maps', () => {
    const m = new THREE.MeshStandardMaterial()
    assert.ok(applyFacetShading(m, 0.45))
    const s = compile(m)
    const at = s.fragmentShader.indexOf('cbFacetN')
    assert.ok(at > s.fragmentShader.indexOf('#include <normal_fragment_begin>'), 'after the normal chunk')
    assert.ok(s.fragmentShader.indexOf('#include <normal_fragment_maps>') > at, 'before the normal maps')
    assert.equal(s.uniforms.cbFacet!.value, 0.45)
    // patching again only changes the value of the uniform the compiled program already holds
    assert.ok(applyFacetShading(m, 0.7))
    assert.equal(s.uniforms.cbFacet!.value, 0.7)
    assert.equal(facetShaded(m), 0.7)
    assert.equal(m.userData.cbFacet, s.uniforms.cbFacet)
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
    assert.equal(applyFacetShading(new THREE.MeshBasicMaterial(), 0.5), false)
    assert.equal(applyFacetShading(new THREE.MeshStandardMaterial(), 0), false)
    // onBeforeCompile wires the material's own uniform into the program
    const shader = { fragmentShader: THREE.ShaderLib.standard.fragmentShader, uniforms: {} as Record<string, THREE.IUniform>, vertexShader: '' }
    m.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, undefined as unknown as THREE.WebGLRenderer)
    assert.equal(shader.uniforms.cbFacet, m.userData.cbFacet)
  })

  test('a clone is stock (Material.copy drops onBeforeCompile) until it is patched on its own', () => {
    const a = new THREE.MeshStandardMaterial()
    applyFacetShading(a, 0.5)
    const c = a.clone()
    assert.equal(facetShaded(c), null)
    assert.notEqual(c.customProgramCacheKey(), 'cbFacet')
    assert.ok(applyFacetShading(c, 0.5))
    assert.equal(facetShaded(c), 0.5)
    assert.equal(c.customProgramCacheKey(), a.customProgramCacheKey())
    // the two materials keep their own uniforms
    applyFacetShading(c, 0.9)
    assert.equal(facetShaded(a), 0.5)
  })

  test('every shipped cat GLB whose body has smooth normals asks for facets on it', () => {
    for (const name of ['mango', 'cash', 'cat_base']) {
      const url = new URL(`../public/assets/cats/${name}.glb`, import.meta.url)
      if (!existsSync(url)) continue
      const buf = readFileSync(url)
      const jlen = buf.readUInt32LE(12)
      const j = JSON.parse(buf.subarray(20, 20 + jlen).toString('utf8')) as {
        meshes: Array<{ name?: string; primitives: Array<{ attributes: Record<string, number>; extras?: { cbFacet?: number } }> }>
        asset?: { extras?: { cb_profile?: string } }
      }
      const bodyMesh = j.meshes.find((m) => m.name === 'body_geo' || m.name === 'body')
      assert.ok(bodyMesh, `${name}: body mesh`)
      const prim = bodyMesh.primitives[0]!
      assert.ok(prim.attributes.NORMAL !== undefined, `${name}: body ships normals`)
      if (j.asset?.extras?.cb_profile !== 'hero') continue // classic profile: one shared normal per designed plane
      const f = prim.extras?.cbFacet
      assert.ok(typeof f === 'number' && f > 0 && f <= 1, `${name}: body cbFacet ${String(f)}`)
    }
  })
})
