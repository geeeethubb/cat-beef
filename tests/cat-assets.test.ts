// The shipped cat GLBs against the rig contract (assets-src/cat_contract.json) and the cat budgets: every body
// carries the contract's morph targets in the contract's order (the first eight unchanged since they shipped,
// then "hackles" and "smug_L", append-only), the fighters stay within 30,000 triangles and 8 triangle primitives, cat_base
// (the sleeper and the spectators) within 12,000 triangles, every file within 8 MB, and every coat in coats.json
// exists at the size it declares.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, statSync } from 'node:fs'

interface Gltf {
  meshes: Array<{ name?: string; extras?: { targetNames?: string[] }; primitives: Array<{ mode?: number; indices?: number; attributes: Record<string, number>; targets?: unknown[] }> }>
  accessors: Array<{ count: number }>
  images?: Array<{ uri?: string; bufferView?: number; mimeType?: string }>
}

const contract = JSON.parse(readFileSync(new URL('../assets-src/cat_contract.json', import.meta.url), 'utf8')) as {
  morphTargets: { names: string[] }
}
const FIRST_EIGHT = ['cheek_puff_L', 'cheek_puff_R', 'snarl', 'mouth_wu', 'smug', 'brow_angry', 'brow_up', 'nose_wrinkle']
const CATS = { mango: 30000, cash: 30000, cat_base: 12000 } as const

function gltf(name: string): Gltf | null {
  const url = new URL(`../public/assets/cats/${name}.glb`, import.meta.url)
  if (!existsSync(url)) return null
  const buf = readFileSync(url)
  assert.equal(buf.readUInt32LE(0), 0x46546c67, `${name}: glTF binary magic`)
  const jlen = buf.readUInt32LE(12)
  return JSON.parse(buf.subarray(20, 20 + jlen).toString('utf8')) as Gltf
}

function triangles(j: Gltf): { tris: number; prims: number } {
  let tris = 0
  let prims = 0
  for (const m of j.meshes) {
    for (const p of m.primitives) {
      if ((p.mode ?? 4) !== 4) continue
      prims++
      const n = p.indices !== undefined ? j.accessors[p.indices]!.count : j.accessors[p.attributes.POSITION!]!.count
      tris += n / 3
    }
  }
  return { tris, prims }
}

describe('cat assets', () => {
  test('the contract keeps the first eight morph targets in order and appends hackles, then smug_L', () => {
    const names = contract.morphTargets.names
    assert.deepEqual(names.slice(0, 8), FIRST_EIGHT)
    assert.equal(names[8], 'hackles', 'hackles right after the first eight')
    assert.equal(names[9], 'smug_L', 'smug_L appended after hackles')
    assert.equal(new Set(names).size, names.length, 'no duplicate morph names')
  })

  test('every shipped cat body carries the contract morph targets in contract order', () => {
    for (const name of Object.keys(CATS)) {
      const j = gltf(name)
      if (!j) continue
      const bodyMesh = j.meshes.find((m) => m.name === 'body_geo' || m.name === 'body')
      assert.ok(bodyMesh, `${name}: body mesh`)
      assert.deepEqual(bodyMesh.extras?.targetNames, contract.morphTargets.names, `${name}: body targetNames`)
      for (const p of bodyMesh.primitives) assert.equal(p.targets?.length, contract.morphTargets.names.length, `${name}: targets per primitive`)
    }
  })

  test('cat GLBs stay inside the triangle, primitive and file-size budgets', () => {
    for (const [name, maxTris] of Object.entries(CATS)) {
      const url = new URL(`../public/assets/cats/${name}.glb`, import.meta.url)
      const j = gltf(name)
      if (!j) continue
      const { tris, prims } = triangles(j)
      assert.ok(tris <= maxTris, `${name}: ${tris} triangles > ${maxTris}`)
      assert.ok(prims <= 8, `${name}: ${prims} triangle primitives > 8`)
      assert.ok(statSync(url).size <= 8 * 1024 * 1024, `${name}: file over 8 MB`)
    }
  })

  test('every coat in coats.json exists and is a JPEG of the declared size', () => {
    const url = new URL('../public/assets/cats/coats.json', import.meta.url)
    if (!existsSync(url)) return
    const coats = (JSON.parse(readFileSync(url, 'utf8')) as { coats: Record<string, { texture: string; size: number; glb: string }> }).coats
    for (const [k, c] of Object.entries(coats)) {
      const tex = new URL(`../public/assets/cats/${c.texture}`, import.meta.url)
      assert.ok(existsSync(tex), `${k}: ${c.texture}`)
      assert.ok(existsSync(new URL(`../public/assets/cats/${c.glb}`, import.meta.url)), `${k}: ${c.glb}`)
      const b = readFileSync(tex)
      assert.equal(b.readUInt16BE(0), 0xffd8, `${k}: JPEG`)
      // walk the JPEG segments to the frame header (SOF0..SOF2) for the pixel size
      let o = 2
      let size: [number, number] | null = null
      while (o + 9 < b.length) {
        if (b[o] !== 0xff) break
        const marker = b[o + 1]!
        const len = b.readUInt16BE(o + 2)
        if (marker >= 0xc0 && marker <= 0xc2) {
          size = [b.readUInt16BE(o + 7), b.readUInt16BE(o + 5)]
          break
        }
        o += 2 + len
      }
      assert.ok(size, `${k}: JPEG frame header`)
      assert.deepEqual(size, [c.size, c.size], `${k}: ${c.texture} is ${size?.join('x')}, coats.json says ${c.size}`)
    }
  })
})
