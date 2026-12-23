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
      18, 55, -15, -74, -44, 37, 69, -40, 44, -8, 23, 86, -55, 28, 8, -3, -26, 27, 49, 26, 42, 22, -32, 84, -14, 60,
      36, -34, -27, 75, -50, 18, 57, 71, -4, 13, -24, 56, -7, 28, 60, 31, 30, 7, 73, -72, -4, 22, 51, 41, -1, 11,
      44, 61, -63, -14, 55, 46, -21, 61, -2, -29, 61, 0, -6, 95, -23, 40, 63, -42, 46, 31, -20, 10, 61, 7, 63, 12,
      69, -11, 47, 38, 38, 65, 20, -28, 45, 57, 17, 2, -10, -30, 86, 47, 44, 23, 16, 30, 82, -20, -8, 80, -56, 14,
      27, -20, -28, 45, -36, 25, 75, 54, 3, 59, -40, -2, 67, 60, 8, 35, -64, 5, 3, -40, 36, 49, 30, -14, 77, -19,
      63, 12, 6, 60, 41, 28, -30, 64, 32, 45, 45, -3, 63, -5, 10, 12, 90, 74, -30, 28, -7, 50, 55, 29, 21, 59, -48,
      -26, 61, 48, 21, 67, -63, 2, 44, -28, 50, 44, 16, -26, 27, 32, 54, -5, -20, -30, 63, -51, 29, 36, 15, -8, 85,
      32, 25, 76, -7, 33, 71, -20, 11, 78, -51, 42, -3, 55, 29, 19, 5, -32, 78, -47, 45, 14, -20, -26, 27, -30, 23,
      59, 62, -30, 54, 59, 10, 19, 3, -27, 46, 18, 12, 64, -33, 58, 27, -54, 3, 59, -73, -16, 43, -45, 12, 72, 24,
      37, 71, -44, 31, 63, -62, -29, 54, 59, -12, 58, -23, -20, 89, 17, 52, 49, -11, 8, 90, 11, 62, 28, -24, 33, 77,
      73, -11, 33, 40, 11, 59, 45, -6, 64, -38, 10, 58, 12, -29, 60, -50, -11, 61, -76, -30, 34, 72, -27, 41, -36,
      -16, 66, -2, 63, 23, -23, -33, 83, 20, 16, 78, 33, -28, 77, -63, 5, 17, -10, -16, 89, 37, 53, 24, 24, -19, 88,
      -32, 7, 73, 45, 8, 71, 6, 33, 72, 40, 46, 35, 40, 36, 50, 49, 20, 54, 17, -31, 72, -58, 17, 2, 20, 2, 79, -11,
      -31, 72, -50, 19, 44, 8, -18, 89, -8, 57, -15, 24, 42, 59, 62, 5, 3, -24, 20, 71,
    ],
    jaw: [
      -60, -33, 29, 60, -34, 30, -1, -22, 67, 1, -10, 16, -35, -15, 51, 34, -16, 51, 15, -43, 43, -17, -41, 43, -7,
      -14, 42, 36, -46, 28, 16, -13, 35, -41, -36, 38, -20, -11, 23, 18, -18, 63,
    ],
    ear_L: [
      32, -18, 0, 23, 47, -5, -13, 8, 21, 9, 10, -8, 6, 27, 11, -12, 3, -2, 8, -8, 6, 26, 25, -3,
    ],
    ear_R: [
      -33, -18, 1, -23, 46, -5, 17, 8, 17, -9, 10, -8, -4, 24, 13, -14, -14, -12, 10, -1, -7, -26, 25, -3,
    ],
  },
  cash: {
    head: [
      7, 56, -15, -19, -28, 87, 73, -18, 31, -64, 6, 9, 27, 41, 69, -42, 40, 64, 6, -26, 27, 55, 33, 5, -59, -20,
      54, 29, -10, 72, -44, 51, 15, -2, 59, 35, 0, 12, 98, 55, 15, 44, -19, 10, 62, 35, 52, 29, -55, 14, 44, -20,
      -28, 50, -5, 41, 65, 50, -30, 59, -24, 57, -8, 6, -30, 69, 64, 6, 11, 46, 13, 71, -46, 13, 71, 20, 15, 61,
      -22, 26, 84, -30, 49, 41, -31, -13, 69, -1, 61, 9, 6, -15, 90, -73, -18, 33, 30, 55, -5, 20, -28, 48, -57, 26,
      20, 19, 18, 84, 41, 34, 48, 56, -7, 57, 19, 50, 49, -54, 39, -3, -19, 1, 83, -20, -26, 28, -25, 62, 23, 24,
      -29, 82, 1, 29, 85, 65, -36, 37, 20, 60, 12, -65, 0, 30, 65, 0, 30, -65, -36, 37, 49, 39, 26, -51, -3, 59, 31,
      -31, 64, -42, -28, 62, -35, 21, 58, -44, 36, 41, -23, 41, 59, 2, -28, 49, -22, -30, 69, 18, 1, 84, 32, 24, 73,
      0, 52, 51, 44, 51, 15, 35, 8, 59, -33, 3, 74, 57, 26, 20, 11, 37, 67, -36, 30, 75, -2, -28, 83, 67, -15, 45,
      17, 58, 35, -13, -13, 89, -49, 40, 26, 42, -17, 63, 27, 7, 73, 42, 22, 57, 41, 40, 64, 16, 33, 81, -7, 59,
      -11, -15, 51, 51, -61, -1, 44, -58, 14, 27, -17, 58, 35, -59, 25, -3, -36, 51, 27, -14, 61, 2, -49, 20, 56,
      -54, 28, 34, 58, 13, 26, -5, -2, 96, -24, 20, 71, 62, -1, 44, 20, -26, 34, 8, 60, 24, -8, -30, 65, -17, 37,
      77, 54, 28, 34, -8, -26, 39, -12, 18, 88, 34, 44, 43, -70, -12, 21, 17, -29, 61, 39, 0, 69, 11, -28, 86, -54,
      36, 10, -33, 7, 61, 51, 11, 56, -30, -24, 77, 10, 5, 94, 19, 61, -8, -68, -16, 44, 59, -20, 54, 21, -18, 87,
      11, 46, 57, 10, 61, 4, 26, 61, 27, -34, 41, 49, -20, 13, 80, 30, 23, 59, -2, 38, 76,
    ],
    jaw: [
      -62, -27, 27, 61, -29, 28, -1, -21, 66, -1, -10, 16, 27, -42, 41, -26, -39, 43, 40, -15, 51, -44, -15, 50,
      -16, -14, 39, 14, -14, 44, 1, -41, 46, 20, -11, 22, -20, -17, 58, 16, -31, 53,
    ],
    ear_L: [
      27, -23, -12, 25, 48, -5, -19, 9, 14, 10, 11, -9, 11, 31, 10, 29, -2, 0, -9, -1, -8, 2, 5, 9,
    ],
    ear_R: [
      -27, -23, -12, -25, 46, 0, 18, 7, 14, -11, 13, -10, -4, 24, 13, 8, -2, -8, -14, -9, 2, -29, 7, 0,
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
