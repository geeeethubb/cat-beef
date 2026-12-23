// Hood height query (ART.md "Hood contact • P0" step 2): one heightfield baked at load from the sedan GLB's real
// hood_surface triangles, in the car body's local frame (the parent the suspension moves). Every contact in the
// ending (paw soles, the sleeper's belly and folded paws, the rivals' haunches) is measured against it in that frame,
// so the car's bounce is applied once, to the hood and to whatever rests on it.
//
// Pure: no DOM, no three.js scene objects (node --test covers it). The baker rasterizes each triangle onto a regular
// grid in the car's ground plane (x, z) and keeps the highest surface over each node (the top skin). Nodes no
// triangle covers are NaN: outside the hood's footprint there is no hood to rest on.

export interface HoodField {
  /** Grid origin (car-local metres) and node spacing. */
  x0: number
  z0: number
  step: number
  nx: number
  nz: number
  /** Top-surface height per node, row-major (iz * nx + ix); NaN where the hood does not exist. */
  h: Float32Array
}

/** Column-major 4x4 (three.js Matrix4.elements), mesh space to car-local space. */
export type Mat4 = ArrayLike<number>

function xf(m: Mat4 | null, x: number, y: number, z: number, out: number[]): void {
  if (!m) {
    out[0] = x
    out[1] = y
    out[2] = z
    return
  }
  const w = m[3]! * x + m[7]! * y + m[11]! * z + m[15]!
  out[0] = (m[0]! * x + m[4]! * y + m[8]! * z + m[12]!) / w
  out[1] = (m[1]! * x + m[5]! * y + m[9]! * z + m[13]!) / w
  out[2] = (m[2]! * x + m[6]! * y + m[10]! * z + m[14]!) / w
}

/**
 * Bake the top surface of a triangle mesh into a heightfield. `pos` holds xyz triples in mesh space, `index` the
 * triangle corners (null: consecutive triples), `toLocal` maps mesh space into the frame the field lives in (the car
 * body's). Triangles seen edge-on from above (|normal.y| tiny) are skipped: they have no top to stand on.
 */
export function bakeHoodField(pos: ArrayLike<number>, index: ArrayLike<number> | null, toLocal: Mat4 | null, step = 0.01): HoodField {
  const nv = Math.floor(pos.length / 3)
  const P = new Float64Array(nv * 3)
  const t: number[] = [0, 0, 0]
  let xmin = Infinity
  let xmax = -Infinity
  let zmin = Infinity
  let zmax = -Infinity
  for (let i = 0; i < nv; i++) {
    xf(toLocal, pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!, t)
    P[i * 3] = t[0]!
    P[i * 3 + 1] = t[1]!
    P[i * 3 + 2] = t[2]!
    xmin = Math.min(xmin, t[0]!)
    xmax = Math.max(xmax, t[0]!)
    zmin = Math.min(zmin, t[2]!)
    zmax = Math.max(zmax, t[2]!)
  }
  if (!(xmax >= xmin)) return { x0: 0, z0: 0, step, nx: 0, nz: 0, h: new Float32Array(0) }
  const x0 = Math.floor(xmin / step) * step
  const z0 = Math.floor(zmin / step) * step
  const nx = Math.floor((xmax - x0) / step) + 2
  const nz = Math.floor((zmax - z0) / step) + 2
  const h = new Float32Array(nx * nz).fill(Number.NaN)
  const nt = index ? Math.floor(index.length / 3) : Math.floor(nv / 3)
  const eps = 1e-9
  for (let k = 0; k < nt; k++) {
    const a = index ? index[k * 3]! : k * 3
    const b = index ? index[k * 3 + 1]! : k * 3 + 1
    const c = index ? index[k * 3 + 2]! : k * 3 + 2
    const ax = P[a * 3]!, ay = P[a * 3 + 1]!, az = P[a * 3 + 2]!
    const bx = P[b * 3]!, by = P[b * 3 + 1]!, bz = P[b * 3 + 2]!
    const cx = P[c * 3]!, cy = P[c * 3 + 1]!, cz = P[c * 3 + 2]!
    // signed area in the ground plane: an edge-on triangle has none
    const det = (bx - ax) * (cz - az) - (cx - ax) * (bz - az)
    if (Math.abs(det) < 1e-10) continue
    const i0 = Math.max(0, Math.ceil((Math.min(ax, bx, cx) - x0) / step - 1e-9))
    const i1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx, cx) - x0) / step + 1e-9))
    const j0 = Math.max(0, Math.ceil((Math.min(az, bz, cz) - z0) / step - 1e-9))
    const j1 = Math.min(nz - 1, Math.floor((Math.max(az, bz, cz) - z0) / step + 1e-9))
    for (let j = j0; j <= j1; j++) {
      const z = z0 + j * step
      for (let i = i0; i <= i1; i++) {
        const x = x0 + i * step
        const u = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / det
        const v = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / det
        if (u < -eps || v < -eps || u + v > 1 + eps) continue
        const y = ay + u * (by - ay) + v * (cy - ay)
        const o = j * nx + i
        const cur = h[o]!
        if (!(cur >= y)) h[o] = y
      }
    }
  }
  return { x0, z0, step, nx, nz, h }
}

/**
 * Hood top height at car-local (x, z): bilinear over the four surrounding nodes. Near the footprint's edge only the
 * nodes on the hood count (weights renormalized); NaN when none of them is on the hood (no hood there).
 */
export function hoodHeight(f: HoodField, x: number, z: number): number {
  const gx = (x - f.x0) / f.step
  const gz = (z - f.z0) / f.step
  const i = Math.floor(gx)
  const j = Math.floor(gz)
  if (i < 0 || j < 0 || i >= f.nx - 1 || j >= f.nz - 1) {
    // on the last row/column exactly: the node itself
    const ii = Math.round(gx)
    const jj = Math.round(gz)
    if (ii < 0 || jj < 0 || ii >= f.nx || jj >= f.nz || Math.abs(gx - ii) > 1e-6 || Math.abs(gz - jj) > 1e-6) return Number.NaN
    return f.h[jj * f.nx + ii]!
  }
  const fx = gx - i
  const fz = gz - j
  let s = 0
  let w = 0
  const add = (ii: number, jj: number, ww: number): void => {
    const v = f.h[jj * f.nx + ii]!
    if (ww <= 0 || Number.isNaN(v)) return
    s += v * ww
    w += ww
  }
  add(i, j, (1 - fx) * (1 - fz))
  add(i + 1, j, fx * (1 - fz))
  add(i, j + 1, (1 - fx) * fz)
  add(i + 1, j + 1, fx * fz)
  // a point on the hood keeps at least a quarter of the weight on hood nodes; less is past its edge
  return w >= 0.25 - 1e-9 ? s / w : Number.NaN
}

/** Signed gap (m) of a car-local point above the hood top; NaN where the hood does not exist. */
export function hoodGap(f: HoodField, x: number, y: number, z: number): number {
  const h = hoodHeight(f, x, z)
  return Number.isNaN(h) ? Number.NaN : y - h
}

/** The field's footprint (nodes on the hood) as a car-local box, for framing and placement checks. */
export function hoodExtent(f: HoodField): { xMin: number; xMax: number; zMin: number; zMax: number; yMin: number; yMax: number } {
  let xMin = Infinity, xMax = -Infinity, zMin = Infinity, zMax = -Infinity, yMin = Infinity, yMax = -Infinity
  for (let j = 0; j < f.nz; j++)
    for (let i = 0; i < f.nx; i++) {
      const v = f.h[j * f.nx + i]!
      if (Number.isNaN(v)) continue
      const x = f.x0 + i * f.step
      const z = f.z0 + j * f.step
      xMin = Math.min(xMin, x)
      xMax = Math.max(xMax, x)
      zMin = Math.min(zMin, z)
      zMax = Math.max(zMax, z)
      yMin = Math.min(yMin, v)
      yMax = Math.max(yMax, v)
    }
  return { xMin, xMax, zMin, zMax, yMin, yMax }
}

// ── the whole shell, for checks ──────────────────────────────────────────
// The heightfield above answers for the hood alone: a tail over the windshield or a haunch over a fender is outside
// its footprint and never measured. The checks (the probe, the e2e) also measure against every mesh of the car shell
// with an exact query: the highest triangle of any part over car-local (x, z), triangles bucketed on a coarse grid.

export interface ShellPart {
  name: string
  pos: ArrayLike<number>
  index: ArrayLike<number> | null
  /** Mesh space to car-local space (column-major 4x4), null: already car-local. */
  toLocal: Mat4 | null
}

export interface TopIndex {
  /** Part names, by part number. */
  parts: string[]
  /** Bucket size (m). */
  cell: number
  /** 9 car-local coordinates per triangle (a, b, c). */
  tri: Float64Array
  /** Part number per triangle. */
  part: Uint8Array
  /** Triangles per bucket (key: bucketKey). */
  grid: Map<number, number[]>
}

const bucketKey = (i: number, j: number): number => (i + 32768) * 65536 + (j + 32768)

/** Bucket every top-facing triangle of the parts (edge-on triangles have no top to stand on, as in the bake). */
export function buildTopIndex(parts: ShellPart[], cell = 0.05): TopIndex {
  const tris: number[] = []
  const owner: number[] = []
  const t: number[] = [0, 0, 0]
  parts.forEach((p, pi) => {
    const nv = Math.floor(p.pos.length / 3)
    const P = new Float64Array(nv * 3)
    for (let i = 0; i < nv; i++) {
      xf(p.toLocal, p.pos[i * 3]!, p.pos[i * 3 + 1]!, p.pos[i * 3 + 2]!, t)
      P[i * 3] = t[0]!
      P[i * 3 + 1] = t[1]!
      P[i * 3 + 2] = t[2]!
    }
    const nt = p.index ? Math.floor(p.index.length / 3) : Math.floor(nv / 3)
    for (let k = 0; k < nt; k++) {
      for (let c = 0; c < 3; c++) {
        const v = p.index ? p.index[k * 3 + c]! : k * 3 + c
        tris.push(P[v * 3]!, P[v * 3 + 1]!, P[v * 3 + 2]!)
      }
      owner.push(pi)
    }
  })
  const tri = Float64Array.from(tris)
  const part = Uint8Array.from(owner)
  const grid = new Map<number, number[]>()
  for (let k = 0; k < part.length; k++) {
    const o = k * 9
    const ax = tri[o]!, az = tri[o + 2]!, bx = tri[o + 3]!, bz = tri[o + 5]!, cx = tri[o + 6]!, cz = tri[o + 8]!
    if (Math.abs((bx - ax) * (cz - az) - (cx - ax) * (bz - az)) < 1e-12) continue
    const i0 = Math.floor(Math.min(ax, bx, cx) / cell), i1 = Math.floor(Math.max(ax, bx, cx) / cell)
    const j0 = Math.floor(Math.min(az, bz, cz) / cell), j1 = Math.floor(Math.max(az, bz, cz) / cell)
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const key = bucketKey(i, j)
        let b = grid.get(key)
        if (!b) grid.set(key, (b = []))
        b.push(k)
      }
  }
  return { parts: parts.map((p) => p.name), cell, tri, part, grid }
}

/** Highest shell surface over car-local (x, z) and the part it belongs to; null where no part of the shell is. */
export function topAt(ix: TopIndex, x: number, z: number, out: { y: number; part: number } = { y: 0, part: 0 }): { y: number; part: number } | null {
  const b = ix.grid.get(bucketKey(Math.floor(x / ix.cell), Math.floor(z / ix.cell)))
  if (!b) return null
  let best = -Infinity
  let who = -1
  const T = ix.tri
  for (const k of b) {
    const o = k * 9
    const ax = T[o]!, ay = T[o + 1]!, az = T[o + 2]!
    const bx = T[o + 3]!, by = T[o + 4]!, bz = T[o + 5]!
    const cx = T[o + 6]!, cy = T[o + 7]!, cz = T[o + 8]!
    const det = (bx - ax) * (cz - az) - (cx - ax) * (bz - az)
    const u = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / det
    const v = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / det
    if (u < -1e-9 || v < -1e-9 || u + v > 1 + 1e-9) continue
    const y = ay + u * (by - ay) + v * (cy - ay)
    if (y > best) {
      best = y
      who = ix.part[k]!
    }
  }
  if (who < 0) return null
  out.y = best
  out.part = who
  return out
}
