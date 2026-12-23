// Bind-pose subject points for a fitted camera (camera.ts fitShot). Kept apart from the rig so node tests
// can measure a culled fighter without loading layout.json.
import * as THREE from 'three'

/**
 * World points of the skinned bodies under `obj` in their bind (rest) pose (every `every`th vertex): the subject a
 * fitted framing frames. A vertex counts when `keep` accepts the bone that leads its skin weights; by default the
 * tails are left out (they may run out at the frame's edge, as Cash's does in concept 02), so the fit follows the
 * body itself whatever the mesh's proportions.
 *
 * Draw visibility is ignored: view culling hides a fighter's rig root while the ending camera is on the other
 * cat, and the rematch fit still has to see both bodies.
 */
export function restPoints(obj: THREE.Object3D, out: THREE.Vector3[] = [], keep: (bone: string) => boolean = (b) => !b.startsWith('tail'), every = 5): THREE.Vector3[] {
  obj.updateWorldMatrix(true, true)
  obj.traverse((o) => {
    const m = o as THREE.SkinnedMesh
    if (!m.isSkinnedMesh || !m.geometry) return
    const pos = m.geometry.attributes.position
    const si = m.geometry.attributes.skinIndex
    const sw = m.geometry.attributes.skinWeight
    const bones = m.skeleton?.bones ?? []
    if (!pos) return
    const skipBone = bones.map((b) => !keep(b.name))
    for (let i = 0; i < pos.count; i += every) {
      if (si && sw) {
        let best = 0, bw = -1
        for (let k = 0; k < 4; k++) {
          const w = sw.getComponent(i, k)
          if (w > bw) { bw = w; best = si.getComponent(i, k) }
        }
        if (skipBone[best]) continue
      }
      out.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld))
    }
  })
  return out
}
