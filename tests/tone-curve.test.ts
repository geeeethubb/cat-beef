// The look's tone curve patches three's CustomToneMapping stub. A three build that renames or moves the stub must
// fail here, not ship a game with no tone mapping; the curve must lift only the deepest shadows.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { CUSTOM_TONE_STUB, installToneCurve, toeLift } from '../src/render/tonecurve.ts'

const LIFT = [0.0052, 0.0044, 0.0034] as const

test('the installed three has the stub, after the ACES function it calls', () => {
  const chunk = THREE.ShaderChunk.tonemapping_pars_fragment
  const stub = chunk.indexOf(CUSTOM_TONE_STUB)
  assert.ok(stub >= 0, 'CustomToneMapping stub not found in tonemapping_pars_fragment')
  const aces = chunk.indexOf('vec3 ACESFilmicToneMapping( vec3 color )')
  assert.ok(aces >= 0 && aces < stub, 'ACESFilmicToneMapping must be declared before CustomToneMapping')
})

test('install patches the stub once and keeps the other curves', () => {
  const before = THREE.ShaderChunk.tonemapping_pars_fragment
  assert.equal(installToneCurve(LIFT), true)
  const after = THREE.ShaderChunk.tonemapping_pars_fragment
  assert.ok(!after.includes(CUSTOM_TONE_STUB))
  assert.ok(after.includes('const vec3 cbToeLift = vec3( 0.00520, 0.00440, 0.00340 );'))
  assert.ok(after.includes('vec3 c = ACESFilmicToneMapping( color );'))
  assert.equal(after.split('vec3 CustomToneMapping(').length - 1, 1, 'exactly one CustomToneMapping')
  assert.equal(after.replace(/vec3 CustomToneMapping\( vec3 color \) \{[\s\S]*?\n\}/, CUSTOM_TONE_STUB), before)
  assert.equal(installToneCurve([0.1, 0.1, 0.1]), true)
  assert.equal(THREE.ShaderChunk.tonemapping_pars_fragment, after, 'a second install changes nothing')
})

test('without the stub the install reports false and leaves the chunk alone (caller falls back to ACES)', () => {
  const real = THREE.ShaderChunk.tonemapping_pars_fragment
  const other = 'vec3 CustomToneMapping( vec3 color ) { return color * 1.0; }'
  THREE.ShaderChunk.tonemapping_pars_fragment = other
  try {
    assert.equal(installToneCurve(LIFT), false)
    assert.equal(THREE.ShaderChunk.tonemapping_pars_fragment, other)
  } finally {
    THREE.ShaderChunk.tonemapping_pars_fragment = real
  }
})

test('the toe lifts black to the floor, is gone by the mid-tones and never reverses', () => {
  assert.equal(toeLift(0, LIFT[0]), LIFT[0])
  assert.equal(toeLift(1, LIFT[0]), 1)
  assert.ok(toeLift(0.18, LIFT[0]) - 0.18 < 0.0025, 'mid-grey keeps its ACES value')
  assert.ok(toeLift(0.5, LIFT[0]) - 0.5 < 0.0004)
  let prev = -1
  for (let i = 0; i <= 1000; i++) {
    const y = toeLift(i / 1000, LIFT[0])
    assert.ok(y > prev, `monotonic at ${i / 1000}`)
    prev = y
  }
})
