// Head proxies for the fighters' head-clearance pass (CatActor.fitLunge): points sampled from each cat's
// body mesh where the head, jaw and ear bones dominate the skin (farthest-point sampling of the shipped GLBs at
// the fight stance: 120 head, 14 jaw, 8 per ear), in millimetres in that bone's local frame. The smallest
// distance between two cats' point sets tracks the mesh-to-mesh gap of their heads to within about a centimetre
// at this density (the clearance target allows for it). Pure data and math: no rig or JSON imports, so node tests
// load it.

/** Bone → flat xyz list (mm, bone-local). */
export type HeadProxy = Readonly<Record<'head' | 'jaw' | 'ear_L' | 'ear_R', readonly number[]>>

export const HEAD_PROXY: Readonly<Record<'mango' | 'cash', HeadProxy>> = {
  mango: {
    head: [
      -10, 84, -3, 7, -60, 61, 65, 8, 2, -70, -2, 8, -17, 30, 81, 48, 41, 61, -45, -24, 62, 58, -25, 57, -44,
      47, 32, 15, -17, 91, 5, 62, 43, 18, -26, 27, 42, 55, 19, 18, 11, 62, -22, -25, 28, -56, 38, -5, -50, 17,
      57, 61, 7, 39, -19, -12, 85, -71, -30, 30, 24, -30, 62, -12, -29, 58, -21, 68, 28, -20, 44, 55, -58, 20,
      24, 48, 9, 66, 0, 8, 96, 54, 40, -3, -65, -4, 44, 6, 36, 61, 75, -10, 21, 17, 72, 21, -25, 8, 60, 54, 31,
      22, -48, 43, 58, 15, 27, 83, 28, 52, 41, 31, -10, 73, -4, 9, 73, -39, 24, 75, 0, -30, 80, 47, 25, 45, 6,
      -27, 47, -30, -33, 74, 69, -22, 38, 27, 36, 65, -45, -4, 64, 14, 0, 78, -66, -24, 49, -62, 14, 0, 39, 24,
      75, -72, -10, 26, -49, 45, 11, 58, -3, 54, -1, 70, -11, 0, 78, 11, 30, -26, 85, 34, 19, 58, 0, -8, 87, 46,
      43, 33, 0, -25, 28, -47, 30, 45, 42, -29, 63, 32, 8, 72, -34, 23, 58, 8, 84, -3, -28, 52, 41, 0, 68, 28,
      -28, -6, 70, -23, -27, 45, -2, 27, 76, 60, 14, 24, -56, 30, 11, 46, -13, 62, -60, 10, 38, -20, 14, 75, -9,
      54, 47, 23, -27, 45, -16, -29, 83, -39, 8, 75, 37, 40, 48, -57, -12, 57, -10, 37, 64, -34, 37, 68, 59, 21,
      10, 11, 48, 52, -57, 3, 55, 10, 16, 74, 16, 65, 34, -37, 40, 48, -68, -37, 42, -64, 7, 23, -42, 55, 19,
      67, -35, 45, -10, 2, 88, 54, 37, 47, 50, 41, 12, 67, -6, 40, -33, -20, 80, 15, -29, 83, -46, 30, 64, -5,
      21, 88, 52, 11, 53, 47, 27, 59, 25, 20, 74, 35, 58, 31, -13, 64, 38, -35, 58, 31, -50, 36, 28, 9, -29, 70,
      68, -1, 27, 16, 32, 71, 39, -1, 67, -38, -14, 67, -56, 37, 51, 70, 0, 11, -6, -27, 47, 60, 22, -3, -48, 9,
      66, -6, -60, 60,
    ],
    jaw: [
      53, -27, 27, -53, -29, 26, 0, -10, 62, 0, -1, 10, -24, -6, 36, 24, -6, 36, -20, -31, 45, 20, -30, 46, -25,
      -10, 61, 25, -10, 61, 0, -6, 36, -24, -2, 10, 24, -2, 10, -46, -6, 44,
    ],
    ear_L: [
      32, -15, -2, -28, 20, 3, 24, 41, 3, -3, -2, 22, -4, -2, -13, 20, 10, -2, -1, 25, -1, 20, -9, -23,
    ],
    ear_R: [
      -32, -15, -3, 28, 21, 3, -24, 40, 3, 3, -2, 22, 3, -3, -15, -20, 10, -2, 1, 25, -1, -21, -10, -25,
    ],
  },
  cash: {
    head: [
      81, -16, 17, -81, -12, 20, 1, 85, 2, 1, 8, 96, -1, -62, 58, 50, 45, 51, -50, 44, 55, -54, 38, -4, 46, -24,
      65, -46, -16, 66, 55, 36, -6, 0, 51, 50, 8, -25, 28, 22, 13, 60, -11, -31, 84, -21, 17, 63, 65, 5, 46,
      -23, 69, 25, -61, 17, 32, -71, -34, 48, 23, 69, 25, 72, -36, 45, -19, -28, 48, 21, -29, 87, 67, 11, 14,
      46, 46, 20, -70, -5, 52, -49, 16, 60, 3, 36, 74, -44, 47, 28, 47, 23, 69, 20, -29, 57, -20, 70, -6, -17,
      -4, 80, 21, 69, -6, 24, 41, 57, 17, -4, 81, -27, 50, 45, 0, 67, 32, 39, -1, 68, -66, 16, 8, -31, -33, 73,
      -30, 37, 65, 55, 28, 28, -15, 26, 83, 27, 29, 76, -37, 6, 75, 64, -13, 59, 7, 14, 77, 80, -19, 38, 0, -29,
      62, 34, 50, 39, 50, 20, 46, 0, -15, 87, -22, -25, 28, 16, 60, 42, -47, 29, 44, -29, -18, 85, -79, -16, 40,
      -56, 29, 19, -39, 24, 75, 34, -16, 75, -71, 3, 25, 62, 20, -3, 24, -26, 37, -8, 38, 60, 31, -34, 73, 39,
      39, 66, 54, 3, 60, 7, -31, 79, -55, -4, 59, -51, -31, 62, -35, 9, 59, 27, 8, 75, -5, -26, 38, 38, 60, 25,
      56, 39, 10, 2, 26, 87, -61, 11, 46, 66, 8, 30, -8, 10, 73, -12, 74, 16, 12, 74, 16, 39, 11, 58, 75, -2,
      13, -11, 63, 42, -50, 48, 13, -64, -25, 58, 54, 31, 57, -38, 41, 47, -20, -29, 63, 8, 38, 60, 47, 34, 41,
      -48, 30, 61, -38, 60, 25, 14, -16, 90, -29, -6, 72, -34, 23, 58, -14, -15, 90, -3, 72, -3, 33, 23, 62,
      -18, 32, 70, -20, 43, 56, 51, -10, 64, 62, 23, 11, -8, 0, 91, 79, -33, 35, 59, 17, 37, -23, 18, 76, 45,
      46, 34, -50, 36, 30, -8, 13, 86, 19, -30, 72, -61, 23, -1, 6, -3, 88, 41, 10, 75, 15, 26, 83, 21, 50, 49,
      -40, -3, 67, 0, 72, 20,
    ],
    jaw: [
      60, -27, 26, -59, -28, 27, 0, -11, 64, 0, -2, 10, 22, -36, 40, -22, -35, 41, 45, -10, 47, -45, -9, 47,
      -15, -7, 40, 24, -4, 24, -24, -2, 10, 22, -8, 50, -26, -10, 60, 7, -6, 36,
    ],
    ear_L: [
      -23, 2, 26, 33, -14, -7, 22, 41, -2, -3, 1, -12, 1, 21, 11, -27, 20, 4, 22, 12, -9, 5, -6, 12,
    ],
    ear_R: [
      23, 2, 26, -20, 41, -5, -32, -14, -5, 5, 0, -14, -1, 21, 11, 27, 20, 5, -5, -6, 12, -26, 11, -3,
    ],
  },
}

/** Result of cloudGap: the gap (m) and the unit direction from B's closest point to A's. */
export interface Gap {
  d: number
  nx: number
  ny: number
  nz: number
}

// scratch (grown on demand, never shrunk: no garbage per frame): the bounds of a cloud, the B points a query can
// reach, and clearDistance's blocked intervals
const BOX = new Float64Array(6)
let NEAR = new Int32Array(256)
let LO = new Float64Array(256)
let HI = new Float64Array(256)

/** Bounds of a cloud into BOX: [x0, y0, z0, x1, y1, z1]. */
function bounds(c: ArrayLike<number>, n: number): Float64Array {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity
  for (let i = 0; i < 3 * n; i += 3) {
    const x = c[i]!, y = c[i + 1]!, z = c[i + 2]!
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
    if (z < z0) z0 = z
    if (z > z1) z1 = z
  }
  BOX[0] = x0
  BOX[1] = y0
  BOX[2] = z0
  BOX[3] = x1
  BOX[4] = y1
  BOX[5] = z1
  return BOX
}

/**
 * Indices (into NEAR) of B's points inside A's bounds swept by s*u for s in [0, max] and grown by `grow`: the only
 * points of B any point of A can come within `grow` of on the way. Returns the count.
 */
function nearPoints(a: ArrayLike<number>, na: number, b: ArrayLike<number>, nb: number, ux: number, uy: number, uz: number, max: number, grow: number): number {
  const A = bounds(a, na)
  const x0 = A[0]! + Math.min(0, ux * max) - grow, x1 = A[3]! + Math.max(0, ux * max) + grow
  const y0 = A[1]! + Math.min(0, uy * max) - grow, y1 = A[4]! + Math.max(0, uy * max) + grow
  const z0 = A[2]! + Math.min(0, uz * max) - grow, z1 = A[5]! + Math.max(0, uz * max) + grow
  if (NEAR.length < nb) NEAR = new Int32Array(Math.max(nb, 2 * NEAR.length))
  let m = 0
  for (let j = 0; j < nb; j++) {
    const x = b[3 * j]!, y = b[3 * j + 1]!, z = b[3 * j + 2]!
    if (x < x0 || x > x1 || y < y0 || y > y1 || z < z0 || z > z1) continue
    NEAR[m++] = j
  }
  return m
}

/**
 * Smallest distance between point clouds A and B (flat xyz arrays of `na` and `nb` points, metres), with the unit
 * direction from B's closest point to A's (moving A along it opens the gap fastest). Only pairs that can be nearer
 * than `cutoff` are measured; if none is, d = cutoff and the direction is the one between the clouds' centres.
 */
export function cloudGap(a: ArrayLike<number>, na: number, b: ArrayLike<number>, nb: number, cutoff: number, out: Gap): Gap {
  const m = nearPoints(a, na, b, nb, 0, 0, 0, 0, cutoff)
  const B = bounds(b, nb)
  const x0 = B[0]! - cutoff, y0 = B[1]! - cutoff, z0 = B[2]! - cutoff, x1 = B[3]! + cutoff, y1 = B[4]! + cutoff, z1 = B[5]! + cutoff
  let best = cutoff * cutoff
  let ia = -1, ib = -1
  for (let i = 0; i < na && m > 0; i++) {
    const x = a[3 * i]!, y = a[3 * i + 1]!, z = a[3 * i + 2]!
    if (x < x0 || x > x1 || y < y0 || y > y1 || z < z0 || z > z1) continue
    for (let k = 0; k < m; k++) {
      const j = NEAR[k]!
      const dx = x - b[3 * j]!, dy = y - b[3 * j + 1]!, dz = z - b[3 * j + 2]!
      const q = dx * dx + dy * dy + dz * dz
      if (q < best) {
        best = q
        ia = i
        ib = j
      }
    }
  }
  let nx = 0, ny = 0, nz = 0
  if (ia >= 0) {
    out.d = Math.sqrt(best)
    nx = a[3 * ia]! - b[3 * ib]!
    ny = a[3 * ia + 1]! - b[3 * ib + 1]!
    nz = a[3 * ia + 2]! - b[3 * ib + 2]!
  } else {
    out.d = cutoff
    for (let i = 0; i < 3 * na; i += 3) {
      nx += a[i]! / Math.max(1, na)
      ny += a[i + 1]! / Math.max(1, na)
      nz += a[i + 2]! / Math.max(1, na)
    }
    for (let j = 0; j < 3 * nb; j += 3) {
      nx -= b[j]! / Math.max(1, nb)
      ny -= b[j + 1]! / Math.max(1, nb)
      nz -= b[j + 2]! / Math.max(1, nb)
    }
  }
  const l = Math.hypot(nx, ny, nz) || 1
  out.nx = nx / l
  out.ny = ny / l
  out.nz = nz / l
  return out
}

/**
 * Separation (m) of the clouds' bounding boxes: 0 when they overlap, else a lower bound on every pair distance,
 * so the clouds are surely `want` apart when this is at least `want`. O(na + nb).
 */
export function boxGap(a: ArrayLike<number>, na: number, b: ArrayLike<number>, nb: number): number {
  const A = bounds(a, na)
  const ax0 = A[0]!, ay0 = A[1]!, az0 = A[2]!, ax1 = A[3]!, ay1 = A[4]!, az1 = A[5]!
  const B = bounds(b, nb)
  const dx = Math.max(0, B[0]! - ax1, ax0 - B[3]!)
  const dy = Math.max(0, B[1]! - ay1, ay0 - B[4]!)
  const dz = Math.max(0, B[2]! - az1, az0 - B[5]!)
  return Math.hypot(dx, dy, dz)
}

/**
 * Smallest distance s in [0, max] to move cloud A along unit direction u so that every point of A ends at least
 * `want` from every point of B (exact over the point pairs: each pair rules out one open interval of s, and s is
 * pushed past every interval that holds it until none does). Returns max when even that is not enough. Pure
 * apart from reusing module scratch buffers.
 */
export function clearDistance(
  a: ArrayLike<number>,
  na: number,
  b: ArrayLike<number>,
  nb: number,
  ux: number,
  uy: number,
  uz: number,
  want: number,
  max: number,
): number {
  if (max <= 0) return 0
  const m = nearPoints(a, na, b, nb, ux, uy, uz, max, want)
  if (m === 0) return 0
  const B = bounds(b, nb)
  const w2 = want * want
  let n = 0
  for (let i = 0; i < na; i++) {
    const x = a[3 * i]!, y = a[3 * i + 1]!, z = a[3 * i + 2]!
    // this point's swept segment, grown by want, against B's bounds
    if (Math.max(x, x + ux * max) < B[0]! - want || Math.min(x, x + ux * max) > B[3]! + want) continue
    if (Math.max(y, y + uy * max) < B[1]! - want || Math.min(y, y + uy * max) > B[4]! + want) continue
    if (Math.max(z, z + uz * max) < B[2]! - want || Math.min(z, z + uz * max) > B[5]! + want) continue
    for (let k = 0; k < m; k++) {
      const j = NEAR[k]!
      const px = x - b[3 * j]!, py = y - b[3 * j + 1]!, pz = z - b[3 * j + 2]!
      // |p + s u| < want  <=>  s^2 + 2 (p.u) s + |p|^2 - want^2 < 0
      const pu = px * ux + py * uy + pz * uz
      const disc = pu * pu - (px * px + py * py + pz * pz) + w2
      if (disc <= 0) continue
      const r = Math.sqrt(disc)
      const s1 = -pu + r
      if (s1 <= 0) continue
      const s0 = -pu - r
      if (s0 >= max) continue
      if (n === LO.length) {
        const lo = new Float64Array(2 * n)
        const hi = new Float64Array(2 * n)
        lo.set(LO)
        hi.set(HI)
        LO = lo
        HI = hi
      }
      LO[n] = s0
      HI[n] = s1
      n++
    }
  }
  // every point in [s, HI[k]) of an interval that holds s is blocked, so jumping to its end never skips a clear s
  let s = 0
  for (let moved = true; moved; ) {
    moved = false
    for (let k = 0; k < n; k++) {
      if (LO[k]! < s && HI[k]! > s) {
        s = HI[k]!
        moved = true
        if (s >= max) return max
      }
    }
  }
  return s
}

/**
 * Largest distance s in [0, max] that cloud A can move along unit direction u while every point of A stays at
 * least `want` from every point of B the whole way (0 when they are already closer). Pure apart from reusing
 * module scratch buffers.
 */
export function freeDistance(
  a: ArrayLike<number>,
  na: number,
  b: ArrayLike<number>,
  nb: number,
  ux: number,
  uy: number,
  uz: number,
  want: number,
  max: number,
): number {
  if (max <= 0) return 0
  const m = nearPoints(a, na, b, nb, ux, uy, uz, max, want)
  if (m === 0) return max
  const B = bounds(b, nb)
  const w2 = want * want
  let s = max
  for (let i = 0; i < na; i++) {
    const x = a[3 * i]!, y = a[3 * i + 1]!, z = a[3 * i + 2]!
    if (Math.max(x, x + ux * s) < B[0]! - want || Math.min(x, x + ux * s) > B[3]! + want) continue
    if (Math.max(y, y + uy * s) < B[1]! - want || Math.min(y, y + uy * s) > B[4]! + want) continue
    if (Math.max(z, z + uz * s) < B[2]! - want || Math.min(z, z + uz * s) > B[5]! + want) continue
    for (let k = 0; k < m; k++) {
      const j = NEAR[k]!
      const px = x - b[3 * j]!, py = y - b[3 * j + 1]!, pz = z - b[3 * j + 2]!
      const pu = px * ux + py * uy + pz * uz
      const disc = pu * pu - (px * px + py * py + pz * pz) + w2
      if (disc <= 0) continue
      const r = Math.sqrt(disc)
      if (-pu + r <= 0) continue
      const s0 = -pu - r
      if (s0 <= 0) return 0
      if (s0 < s) s = s0
    }
  }
  return s
}
