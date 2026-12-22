// Warm golden-hour reflection environment for metal (Mango's chain), eyes and glass.
// Generated procedurally (no HDR download): an equirect canvas gradient with a low sun and a cool
// sky, prefiltered with PMREM once at load. Matches layout.lights (sun low behind-right, peach haze).
import * as THREE from 'three'
import layout from './layout.json'

export function createWarmEnv(renderer: THREE.WebGLRenderer): THREE.Texture {
  const w = 256
  const h = 128
  const cv = document.createElement('canvas')
  cv.width = w
  cv.height = h
  const g = cv.getContext('2d')!
  // vertical gradient: dusky upper sky → peach haze at the horizon → warm dark asphalt below
  const grad = g.createLinearGradient(0, 0, 0, h)
  grad.addColorStop(0, '#6f7f9c')
  grad.addColorStop(0.32, '#c8a089')
  grad.addColorStop(0.47, '#ffc890')
  grad.addColorStop(0.53, '#8a5a3c')
  grad.addColorStop(0.75, '#3a2a20')
  grad.addColorStop(1, '#1a130e')
  g.fillStyle = grad
  g.fillRect(0, 0, w, h)
  // the sun: opposite of its travel direction (it sits behind-right, low)
  const d = new THREE.Vector3(...(layout.lights.envSunDir as [number, number, number])).normalize().negate()
  const u = 0.5 + Math.atan2(d.x, -d.z) / (2 * Math.PI)
  const v = 0.5 - Math.asin(d.y) / Math.PI
  const sx = u * w
  const sy = v * h
  const sun = g.createRadialGradient(sx, sy, 0, sx, sy, 46)
  sun.addColorStop(0, 'rgba(255,240,200,1)')
  sun.addColorStop(0.12, 'rgba(255,200,120,0.95)')
  sun.addColorStop(0.5, 'rgba(255,160,80,0.35)')
  sun.addColorStop(1, 'rgba(255,140,60,0)')
  g.fillStyle = sun
  g.fillRect(0, 0, w, h)
  // a few bright window/sky streaks so the gold links sparkle as they swing
  g.fillStyle = 'rgba(255,230,190,0.55)'
  for (let i = 0; i < 9; i++) g.fillRect((i * 37 + 11) % w, h * 0.38 + (i % 3) * 3, 6, 2)
  const tex = new THREE.CanvasTexture(cv)
  tex.mapping = THREE.EquirectangularReflectionMapping
  tex.colorSpace = THREE.SRGBColorSpace
  const pm = new THREE.PMREMGenerator(renderer)
  const env = pm.fromEquirectangular(tex).texture
  tex.dispose()
  pm.dispose()
  return env
}
