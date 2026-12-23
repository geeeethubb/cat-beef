// Head proxies for the fighters' head-clearance pass (CatActor.fitLunge): points sampled from each cat's
// body mesh where the head, jaw and ear bones dominate the skin (farthest-point sampling of the shipped GLBs at
// the bind pose: 120 head, 14 jaw, 8 per ear), in millimetres in that bone's local frame. Regenerate the literal
// with `python assets-src/cats/head_proxy.py --write` whenever the hero GLBs change (--check compares). The smallest
// distance between two cats' point sets tracks the mesh-to-mesh gap of their heads to within about a centimetre
// at this density (the clearance target allows for it). Pure data and math: no rig or JSON imports, so node tests
// load it.

/** Bone → flat xyz list (mm, bone-local). */
export type HeadProxy = Readonly<Record<'head' | 'jaw' | 'ear_L' | 'ear_R', readonly number[]>>

export const HEAD_PROXY: Readonly<Record<'mango' | 'cash', HeadProxy>> = {
  mango: {
    head: [
      -83, 29, -1, 82, -47, 38, -9, 13, 99, 32, 61, -6, -73, -42, 50, 54, 21, 59, -28, 61, 40, -1, -28, 36, 86, 7,
      6, 33, -32, 88, -56, 12, 63, -29, -37, 84, -28, 60, -12, 13, 49, 66, 42, 54, 35, -32, 40, 80, 69, -15, 60, 27,
      9, 84, -78, 2, 32, 1, 70, 13, -55, 51, 12, 65, 31, 21, 5, -33, 70, -21, 11, 68, -54, -19, 68, -3, -19, 97,
      -56, 33, 39, 14, 66, 40, 39, 40, 76, 84, -15, 24, -22, -31, 55, 0, 64, -16, 12, 31, 93, 68, 9, 40, 22, -30,
      50, 40, -13, 72, -17, 52, 62, -28, -9, 83, -75, -11, 53, -42, 42, 57, 55, 51, 12, -8, 37, 78, 84, 30, 2, -44,
      8, 81, -84, 7, 5, 27, 21, 66, 49, 14, 80, -20, 69, 20, -22, -29, 30, 10, 3, 103, 11, -35, 90, 31, 50, 55, -7,
      66, 46, -49, 28, 75, -26, 21, 86, -85, -17, 29, 59, -33, 65, -47, 51, 30, -65, 31, 21, 56, 33, 39, -84, -43,
      33, 39, -33, 69, -9, -35, 87, 64, 4, 58, 22, -29, 30, -33, 25, 65, 21, 68, 22, 24, -17, 96, -40, -31, 70, -21,
      -21, 98, 30, 26, 86, 45, 39, 55, -38, 8, 65, 41, 11, 64, 22, -33, 74, -16, -33, 72, 17, 65, -14, 74, 15, 25,
      -12, 70, 1, -51, 27, 55, -61, -5, 63, -9, -3, 96, -68, -31, 61, -11, 31, 93, 28, -9, 83, 8, 37, 78, 51, 29,
      72, 32, 66, 33, 45, 59, 20, -37, -24, 85, 76, -4, 44, -41, -13, 72, 18, 58, 54, -19, 7, 88, 86, -7, 9, 75,
      -40, 50, -74, 15, 25, 74, 38, 11, -69, 2, 48, 24, 41, 81, -62, 20, 34, -73, 38, 11, 79, 2, 31, 15, -6, 92, -2,
      51, 65, 43, 1, 77, -29, 53, 52, -3, 68, 32, 79, -18, 50, 53, -9, 68, -11, -29, 46, -34, 68, 29, 55, 9, 68, 17,
      18, 93, -41, 49, 45, 8, 69, -5, 28, 8, 69, 37, 26, 75, 12, -22, 99, -43, 41, 72,
    ],
    jaw: [
      59, -28, 46, -59, -27, 46, 0, -10, 18, 0, -31, 75, -22, -15, 50, 22, -15, 50, 31, -49, 44, -32, -49, 43, -8,
      -49, 50, 22, -12, 24, -22, -12, 24, 0, -17, 53, -42, -16, 56, -23, -33, 61,
    ],
    ear_L: [
      25, -20, -17, 25, 43, 2, -22, 9, 10, 15, 9, 0, 0, 21, 17, -8, -1, -9, 2, -3, 14, 34, -9, -1,
    ],
    ear_R: [
      -36, -22, -7, -21, 45, -3, 23, 8, 10, -9, 6, -10, -3, 24, 14, -10, -22, -19, -2, -3, 14, -27, 19, -4,
    ],
  },
  cash: {
    head: [
      10, 59, -26, -19, -32, 95, 81, -21, 36, -76, 20, 19, 30, 45, 76, -43, 34, 80, 14, -28, 31, 67, 41, 14, -27,
      66, 28, -70, -29, 55, 30, -8, 81, 25, 68, 20, 0, 11, 109, 56, 18, 57, -22, -31, 52, -28, 62, -12, -11, 51, 63,
      -62, 9, 54, 55, -33, 67, -56, 51, 14, -29, 2, 83, 81, 8, 18, 5, -33, 72, 41, 48, 46, -82, -10, 29, -47, 38,
      49, 22, 17, 67, 8, -17, 98, -17, 31, 94, -45, -29, 72, 1, 68, 4, 3, 65, 39, 72, -46, 40, 21, 20, 93, 26, -34,
      88, 55, -6, 68, 3, 42, 83, 67, 23, 32, -26, 22, 67, 46, 27, 80, -51, 12, 77, 47, 53, 22, 11, 54, 59, 22, -31,
      55, -17, -29, 30, 28, 63, -12, 68, 4, 45, -60, -11, 65, -30, 52, 50, 69, -19, 57, -24, -33, 74, -61, 36, 27,
      -44, 54, 31, -9, -6, 101, 39, 9, 73, 47, 43, 65, 3, -30, 48, 26, 61, 39, -25, 43, 80, 35, -34, 71, -24, 67, 7,
      -46, 24, 63, -63, 18, 38, 17, -1, 96, -10, 67, 21, 1, 29, 96, -33, -21, 85, 8, 67, 21, -2, -31, 89, -37, 8,
      67, -29, 24, 84, -47, 43, 65, 52, 34, 46, 42, 25, 63, 28, 48, 59, -45, -11, 74, -19, 11, 93, 18, 36, 90, -77,
      32, 8, -17, 64, 40, 78, 32, 7, -81, 5, 19, 31, 25, 78, -75, -4, 41, 28, 7, 84, -21, -13, 94, -11, -32, 66, 9,
      69, -10, -25, 45, 65, 21, -33, 74, -12, 41, 74, 52, 46, 34, 75, 21, 20, 76, 3, 30, -72, -15, 53, 11, -31, 95,
      38, 58, 32, 54, 15, 71, -72, 8, 32, 65, -2, 58, 61, 35, 28, -57, 27, 47, 6, -1, 105, -22, 11, 74, 32, -22, 85,
      -3, -29, 30, -68, 40, 14, -55, 2, 68, -61, -25, 65, 18, 43, 70, 21, -13, 94, -12, -34, 79, -8, -22, 97, 47,
      -15, 72, 32, 36, 85, 22, -29, 43, -12, 60, 52, 11, 16, 100, -10, 17, 100, -81, -21, 36,
    ],
    jaw: [
      62, -37, 36, -63, -29, 40, 1, -23, 73, -1, -11, 18, -27, -42, 51, 37, -16, 59, 11, -51, 48, -42, -16, 58, -11,
      -16, 45, 17, -15, 39, -21, -19, 68, 17, -33, 61, -45, -49, 40, 22, -10, 18,
    ],
    ear_L: [
      26, 48, -4, 33, -16, 0, -21, 7, 4, 14, 13, 3, 7, -10, -17, -5, 15, 19, 14, -9, 8, 8, 34, 1,
    ],
    ear_R: [
      -32, -21, 2, -25, 48, -4, 21, 8, 17, -9, 11, -10, -4, 24, 14, 15, 2, -10, -1, -2, 13, -28, 23, -3,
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
