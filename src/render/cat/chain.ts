// Mango's gold Cuban chain: a closed loop of interlocking links simulated as a verlet ring around the
// neck, drawn with one InstancedMesh (one draw call). The loop is always closed (GAME.md).
import * as THREE from 'three'
import { ChainRing, type ChainCollider } from './springs.ts'
import { acting } from '../../tuning.ts'

const CHAIN = acting.chain

export interface GoldChain {
  mesh: THREE.InstancedMesh
  ring: ChainRing
  update(dtMs: number): void
  reset(): void
  dispose(): void
}

/** Generate a loop around the neck in the anchor's LOCAL space when the GLB has no chain_guide. */
export function defaultChainLoop(anchor: THREE.Object3D, center: THREE.Vector3, radius: number, sag: number, n: number): THREE.Vector3[] {
  // center/radius given in the anchor's local frame; loop lies roughly in the plane facing the neck axis.
  const pts: THREE.Vector3[] = []
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2
    const x = Math.cos(a) * radius
    const z = Math.sin(a) * radius * 1.15
    // front of the loop (sin a > 0 ⇒ +z in anchor frame is assumed forward) hangs lower
    const y = -Math.max(0, Math.sin(a)) * sag
    pts.push(new THREE.Vector3(center.x + x, center.y + y, center.z + z))
  }
  void anchor
  return pts
}

export function createGoldChain(
  anchor: THREE.Object3D,
  restLocal: THREE.Vector3[],
  envMap: THREE.Texture | null,
  collider: ChainCollider | ChainCollider[] | null,
): GoldChain {
  const n = restLocal.length
  // Held at the top/back of the neck only; the front links are nearly free, so the loop hangs on its own weight
  // (taut against the chest collider) and swings with momentum. A pull of k per iteration holds against
  // gravity at about g·h²/(3k) of sag: 0.015 kept the front within ~1.5 cm of its rest shape, a rigid hoop.
  const lowY = Math.min(...restLocal.map((p) => p.y))
  const highY = Math.max(...restLocal.map((p) => p.y))
  const stiffness = restLocal.map((p) => {
    const h = (p.y - lowY) / Math.max(1e-4, highY - lowY)
    return CHAIN.frontPull + CHAIN.topPull * h ** 2.5
  })
  const ring = new ChainRing(
    anchor,
    { points: n, rest: restLocal, stiffness, gravity: 9.8, damping: CHAIN.damping, iterations: 3 },
    collider,
  )

  // One Cuban link: a flattened, slightly twisted torus.
  const linkLen = ring.restLen.reduce((a, b) => a + b, 0) / n
  const geo = new THREE.TorusGeometry(linkLen * 0.62, linkLen * 0.26, 6, 10)
  geo.scale(1, 0.62, 1.25)
  const mat = new THREE.MeshStandardMaterial({
    color: '#f5c24a',
    metalness: 1,
    roughness: 0.28,
    envMap,
    envMapIntensity: 1.6,
    emissive: '#3a2200',
    emissiveIntensity: 0.35,
  })
  const mesh = new THREE.InstancedMesh(geo, mat, n)
  mesh.name = 'gold_chain'
  mesh.castShadow = true
  mesh.frustumCulled = false
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const tw = new THREE.Quaternion()
  const dir = new THREE.Vector3()
  const mid = new THREE.Vector3()
  const up = new THREE.Vector3()
  const X = new THREE.Vector3(1, 0, 0)
  const sc = new THREE.Vector3(1, 1, 1)

  const draw = () => {
    for (let i = 0; i < n; i++) {
      const a = ring.p[i]!
      const b = ring.p[(i + 1) % n]!
      dir.subVectors(b, a)
      const len = dir.length() || 1e-6
      dir.divideScalar(len)
      mid.addVectors(a, b).multiplyScalar(0.5)
      q.setFromUnitVectors(X, dir)
      // alternate links rotated 90° about the chain so they interlock, plus a Cuban twist
      tw.setFromAxisAngle(X, (i % 2 ? Math.PI / 2 : 0) + 0.45)
      q.multiply(tw)
      up.set(1, 1, 1)
      sc.set(Math.max(0.8, len / linkLen), 1, 1)
      m.compose(mid, q, sc)
      mesh.setMatrixAt(i, m)
    }
    mesh.instanceMatrix.needsUpdate = true
  }
  draw()
  return {
    mesh,
    ring,
    update(dtMs: number) {
      ring.step(dtMs)
      draw()
    },
    reset() {
      ring.reset()
      draw()
    },
    dispose() {
      geo.dispose()
      mat.dispose()
    },
  }
}
