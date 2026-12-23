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
      16, 53, -19, -73, -42, 38, 65, -52, 38, 0, 26, 84, -50, 36, 23, 53, 18, 35, -8, -27, 40, 30, -27, 84, 10, 60,
      39, -48, 12, 69, -22, -26, 88, 52, 16, -11, -57, 5, -9, 74, -14, 13, -26, 54, -10, -70, -2, 31, 42, 11, 74,
      44, 50, 14, -23, 46, 53, 64, -15, 53, -46, -30, 60, 34, 40, 55, 24, -29, 50, -18, 62, 21, -18, 11, 61, 2, -8,
      88, 1, -30, 68, 18, 11, 61, 3, 43, 63, 6, 63, 11, -60, -9, 55, -51, 18, 44, -23, 34, 75, -51, 41, -1, 46, -30,
      60, -30, -10, 72, 76, -32, 32, 58, 13, 12, 24, 26, 79, 35, -10, 67, -57, 17, 11, 46, 42, -7, 19, -26, 28, 31,
      53, 34, -22, -30, 64, -42, 36, 62, -36, 50, 33, -15, 9, 82, -74, -13, 13, 49, 20, 56, 69, -3, 30, 30, 56, -3,
      10, -29, 87, 65, -34, 49, 16, 4, 80, 47, 40, 34, -3, 63, -5, -5, 55, 49, 54, 31, 15, -23, -26, 29, -49, 26,
      -12, 54, 3, 59, -34, 21, 58, 39, 31, 69, 6, -28, 50, 18, -30, 67, -44, 50, 14, -42, 36, 45, 19, 50, 50, -72,
      -16, 45, -30, 8, 74, -34, -26, 75, 36, 9, 59, -2, 62, 27, -36, 24, 76, -24, -28, 48, 19, 39, 63, -8, -31, 83,
      15, 62, -5, -59, 9, 27, -65, -34, 49, -22, 61, 4, -7, 33, 71, -43, -13, 63, -59, 6, 50, 24, -10, 78, 18, 62,
      21, 3, 6, 94, 49, -14, 61, -13, -10, 86, -63, 4, 5, -8, -29, 56, 34, -26, 68, 56, 25, 0, 30, 22, 62, 63, 1,
      47, -60, -24, 57, -24, 56, 36, -23, 21, 79, -52, 28, 34, -11, 44, 61, 8, 33, 72, 27, 8, 73, 19, -19, 90, -49,
      21, 59, -41, 49, -6, 59, 9, 27, 15, 19, 85, 44, 1, 66, -11, 63, 11, -31, 8, 59, 73, -17, 44, -12, 60, 37, -33,
      46, 45, -15, 56, -15, 52, 43, 8, 42, 36, 45, -74, -27, 39, -30, -17, 83, -9, 3, 93,
    ],
    jaw: [
      -58, -25, 24, 55, -6, 40, -5, -15, 62, 12, -3, 15, 33, -35, 26, -24, -4, 28, 23, -8, 48, -7, -35, 36, -32,
      -35, 26, -48, -8, 41, 0, -7, 38, -27, -9, 54, 10, -28, 56, -8, -4, 18,
    ],
    ear_L: [
      33, -19, 1, 24, 47, -3, -18, 10, 12, 12, 14, -8, 8, -9, 5, 4, 24, 13, -9, -1, -7, 20, -8, -12,
    ],
    ear_R: [
      -33, -19, 1, -24, 46, -4, 14, 7, 23, -7, 9, -9, -7, 27, 11, 15, 3, 0, -8, -9, 5, -26, 20, -4,
    ],
  },
  cash: {
    head: [
      6, 55, -16, -21, -30, 87, 69, -20, 31, -63, -7, 11, 24, 40, 72, -43, 39, 59, 11, -26, 33, 54, 36, 8, 29, -14,
      81, -51, 46, 8, -5, 59, 35, -55, -22, 56, -6, 11, 95, 52, 17, 47, -36, 6, 75, -20, -28, 50, 32, 55, 28, -54,
      16, 35, -13, 35, 73, 63, 5, 10, 21, 10, 61, 49, -28, 59, -23, 60, 8, 8, -30, 63, 8, 61, 11, -60, 16, -3, 4,
      -16, 90, -38, 49, 31, 43, 10, 74, -69, -21, 32, 18, 19, 85, 29, 56, -2, 4, 48, 56, 37, 38, 50, 59, -7, 51,
      -56, 3, 56, -21, 49, 49, -18, 11, 61, -34, -25, 68, 49, 38, 31, -33, 28, 78, -19, -26, 28, -16, -6, 84, 17,
      -32, 84, 29, -30, 66, 61, 3, 30, -39, 19, 57, 18, 53, 43, -51, 34, 29, 45, -7, 64, 24, -28, 48, -4, -31, 78,
      -19, 15, 82, -8, 61, -3, 43, 28, 69, -63, -3, 29, -58, 26, 13, 2, 29, 85, -20, 59, 26, 60, 17, -3, 11, 5, 94,
      -45, -7, 64, 38, 14, 58, 11, 59, 28, -28, -9, 73, -28, 42, 68, 24, 4, 76, -26, 55, -8, 43, 48, 17, -5, -27,
      43, 28, 22, 72, 66, -12, 18, 56, 25, 26, -48, 16, 69, 22, 62, 18, -64, -15, 46, -12, 43, 60, 9, 36, 74, -42,
      35, 45, 16, -6, 84, -27, 21, 66, -6, -29, 60, -60, 12, 14, -14, 28, 86, 62, -29, 40, -3, -4, 95, 31, -28, 80,
      37, 42, 65, 25, 42, 56, 17, 61, -7, -41, 51, 18, -31, 8, 59, -8, 53, 49, -50, 17, 51, -44, -30, 60, 59, 16,
      17, -43, 29, 68, 34, 46, 40, 55, 15, 34, -31, -21, 85, 35, -15, 68, -22, -31, 74, -63, -29, 40, 49, 20, 60,
      24, -26, 31, -8, 61, 10, -32, 46, 43, 60, -21, 50, 27, 22, 59, 49, 6, 63, -53, 40, -3, 21, -19, 89, -24, 4,
      76, -58, 6, 41, 53, 40, -3, -30, -30, 57, 31, 8, 67, -55, -9, 55, -9, -14, 90, -6, 60, 22,
    ],
    jaw: [
      -59, -26, 21, 57, -24, 23, -2, -13, 62, 12, -3, 15, -24, -5, 30, 32, -8, 46, -7, -35, 39, -49, -7, 41, 34,
      -31, 34, -27, -9, 56, 1, -7, 38, -39, -33, 30, 18, -27, 49, -19, -2, 11,
    ],
    ear_L: [
      34, -24, 1, 28, 48, 0, -19, 8, 8, 16, 10, -9, 4, 24, 13, 3, -6, 10, 19, -15, -11, -4, -5, -10,
    ],
    ear_R: [
      -33, -24, 1, -23, 46, -5, 19, 7, 8, -16, 9, -13, -7, 27, 11, -3, -6, 10, 6, -4, -9, -30, -3, -1,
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
