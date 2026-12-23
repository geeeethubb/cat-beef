// Coat look (src/render/cat/coatLook.ts): contrast and rim land on the physical shader, a body material keeps
// its facet patch, and Cash's rim is stronger than Mango's so black fur keeps form at phone size.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { applyFacetShading } from '../src/render/cat/facets.ts'
import { COAT_LOOK, applyCoatLook, applyCoatLookTo, coatKindOf, coatLookKind, patchCoatShader } from '../src/render/cat/coatLook.ts'

function compile(mat: THREE.Material): { fragmentShader: string; uniforms: Record<string, THREE.IUniform> } {
  const lib = THREE.ShaderLib.physical
  const shader = { fragmentShader: lib.fragmentShader, vertexShader: lib.vertexShader, uniforms: THREE.UniformsUtils.clone(lib.uniforms) }
  mat.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, undefined as unknown as THREE.WebGLRenderer)
  return shader
}

describe('coat look', () => {
  test('Cash rims harder than Mango, and coat names map to kinds', () => {
    assert.ok(COAT_LOOK.cash.rimAmt > COAT_LOOK.mango.rimAmt)
    assert.equal(coatKindOf('mango', 'mango'), 'mango')
    assert.equal(coatKindOf('cash', 'cash'), 'cash')
    assert.equal(coatKindOf('sleeper', 'sleeper'), 'tabby')
    assert.equal(coatKindOf('spectator', 'black'), 'dark')
  })

  test('the patch lifts contrast after the map and adds a rim before the opaque write', () => {
    const src = THREE.ShaderLib.standard.fragmentShader
    const shader = { fragmentShader: src, uniforms: {} as Record<string, THREE.IUniform> }
    assert.equal(patchCoatShader(shader, COAT_LOOK.cash), true)
    const out = shader.fragmentShader
    assert.match(out, /uniform float cbCoatContrast;/)
    assert.ok(out.indexOf('diffuseColor.rgb = ( diffuseColor.rgb - 0.5 ) * cbCoatContrast') > out.indexOf('#include <map_fragment>'))
    assert.ok(out.indexOf('cbCoatRimAmt') > 0)
    assert.ok(out.indexOf('#include <opaque_fragment>') > out.indexOf('cbCoatRimAmt'))
    assert.equal(shader.uniforms.cbCoatRimAmt!.value, COAT_LOOK.cash.rimAmt)
  })

  test('a faceted body keeps the facet blend and gains the coat look', () => {
    const mat = new THREE.MeshStandardMaterial({ name: 'fur' })
    applyFacetShading(mat, 0.2)
    applyCoatLook(mat, 'cash')
    assert.equal(coatLookKind(mat), 'cash')
    const s = compile(mat)
    assert.match(s.fragmentShader, /cbFacetN/)
    assert.match(s.fragmentShader, /cbCoatRimAmt/)
    assert.equal(mat.customProgramCacheKey(), 'cbFacet+cbCoat:cash')
  })

  test('only body meshes take the coat look', () => {
    const root = new THREE.Group()
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshStandardMaterial())
    body.name = 'body'
    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshStandardMaterial())
    lid.name = 'lid_L'
    root.add(body, lid)
    assert.equal(applyCoatLookTo(root, 'mango'), 1)
    assert.equal(coatLookKind(body.material), 'mango')
    assert.equal(coatLookKind(lid.material), null)
  })
})
