// Temporary blocking geometry that follows layout.json, used to check framing before real assets load.
import * as THREE from 'three'
import layout from './layout.json'

export function addPlaceholderSet(scene: THREE.Scene, opts: { cats?: boolean } = {}): THREE.Group {
  const g = new THREE.Group()
  g.name = 'placeholder'
  const mat = (c: string) => new THREE.MeshLambertMaterial({ color: c })
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 120), mat('#3a3531'))
  ground.rotation.x = -Math.PI / 2
  ground.position.z = -30
  ground.receiveShadow = true
  g.add(ground)

  const c = layout.car
  const body = new THREE.Mesh(new THREE.BoxGeometry(c.width, c.hood.frontY, c.length), mat('#4a3c33'))
  body.position.set(c.center[0]!, c.hood.frontY / 2, c.center[2]!)
  body.receiveShadow = true
  g.add(body)

  const d = layout.deli
  const facade = new THREE.Mesh(new THREE.BoxGeometry(0.3, d.floors * d.floorHeight, d.zFrom - d.zTo), mat('#7c4532'))
  facade.position.set(d.facadeX - 0.15, (d.floors * d.floorHeight) / 2, (d.zFrom + d.zTo) / 2)
  g.add(facade)
  const aw = d.awning
  const awning = new THREE.Mesh(new THREE.BoxGeometry(aw.depth, 0.5, aw.zFrom - aw.zTo), mat('#36533c'))
  awning.position.set(d.facadeX + aw.depth / 2, aw.y, (aw.zFrom + aw.zTo) / 2)
  g.add(awning)

  if (opts.cats !== false) g.add(addPlaceholderCats(scene))
  scene.add(g)
  return g
}

/** Two stand-in cat volumes at the fighter marks (framing checks only). */
export function addPlaceholderCats(scene: THREE.Scene): THREE.Group {
  const g = new THREE.Group()
  g.name = 'placeholder-cats'
  for (const [name, color] of [['mango', '#d8873a'], ['cash', '#222']] as const) {
    const f = layout.fighters[name]
    const holder = new THREE.Group()
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.32, 4, 8), new THREE.MeshLambertMaterial({ color }))
    body.rotation.x = Math.PI / 2
    body.position.y = 0.2
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), new THREE.MeshLambertMaterial({ color }))
    head.position.set(0, 0.33, 0.24)
    holder.add(body, head)
    holder.position.set(f.pos[0]!, f.pos[1]!, f.pos[2]!)
    holder.rotation.y = THREE.MathUtils.degToRad(f.yawDeg)
    holder.traverse((o) => ((o as THREE.Mesh).castShadow = true))
    g.add(holder)
  }
  scene.add(g)
  return g
}
