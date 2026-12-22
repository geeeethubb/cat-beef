// Temporary blocking geometry that follows layout.json, used to check framing before real assets load.
import * as THREE from 'three'
import layout from './layout.json'

export function addPlaceholderSet(scene: THREE.Scene): THREE.Group {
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

  for (const [name, color] of [['mango', '#d8873a'], ['cash', '#222']] as const) {
    const f = layout.fighters[name]
    const cat = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.32, 4, 8), mat(color))
    cat.rotation.z = Math.PI / 2
    const holder = new THREE.Group()
    holder.add(cat)
    cat.rotation.set(0, 0, 0)
    cat.rotation.x = Math.PI / 2
    holder.position.set(f.pos[0]!, f.pos[1]! + 0.2, f.pos[2]!)
    holder.rotation.y = THREE.MathUtils.degToRad(f.yawDeg)
    cat.castShadow = true
    g.add(holder)
  }
  scene.add(g)
  return g
}
