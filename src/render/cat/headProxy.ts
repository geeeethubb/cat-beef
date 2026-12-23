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
      -16, 56, -15, 65, -52, 38, -73, -42, 38, 8, 24, 85, 55, 27, 17, -49, 25, 42, 0, -27, 44, 10, 60, 39, 48, -5,
      62, -57, 5, -9, -31, -22, 85, 17, -30, 87, 28, 56, -5, 74, -14, 13, 43, 38, 57, -29, 60, 31, -31, 24, 77, -59,
      -13, 58, -51, 41, -1, -74, -13, 13, -11, 44, 61, 73, -17, 44, -4, -3, 94, 23, 13, 60, 28, -29, 57, 52, 16,
      -11, -1, 64, 11, -28, -29, 56, 38, 53, 23, -23, -26, 29, 23, -26, 29, 57, 13, 43, -56, 17, 17, -4, -31, 71,
      26, -8, 74, -38, -1, 68, 19, 39, 63, -46, 43, 23, -34, 40, 55, -18, 11, 61, 47, 17, 70, 51, 41, -1, -67, -2,
      39, -49, 19, 64, 63, 4, 5, -23, 61, 5, 52, -26, 59, 27, 49, 46, 29, 25, 77, -12, -27, 90, 69, -3, 30, -15, 9,
      82, -13, 32, 79, 76, -32, 32, -9, 56, 46, 18, 62, 21, 35, -26, 75, 13, 3, 83, 46, 40, 34, -49, 26, -12, -46,
      -30, 60, -32, 51, -9, 65, -34, 49, -32, 22, 59, -11, 62, 26, 10, -29, 59, 5, 63, -6, -20, -9, 81, -37, 46, 38,
      6, 48, 57, 10, -13, 88, 32, 8, 74, -58, 10, 47, -20, -31, 73, -65, -34, 49, 48, 22, 53, -72, -16, 45, 19, -27,
      44, 59, 9, 27, -35, -17, 68, -27, 8, 73, -12, -29, 58, -64, 4, 19, -26, 37, 71, 9, 33, 72, 16, 63, 4, 35, 23,
      62, 38, -16, 64, 56, 25, -1, 3, 12, 92, 3, -27, 84, -19, -27, 44, -42, 11, 74, 61, -10, 56, -54, 3, 58, -54,
      31, 15, -43, 32, 63, -63, 4, 5, 26, 58, 33, -31, 8, 59, -25, 48, 48, 48, 47, 11, 37, 10, 61, -53, 28, 29, 20,
      13, 73, 21, -31, 74, 26, -20, 87, 63, 1, 47, 50, 10, 59, -10, -14, 88, 40, -29, 62, -43, 36, 44, -15, 62, -5,
      -47, -9, 62, -33, -30, 71, -38, 52, 23, 30, 37, 70, 35, 49, 37, -74, -27, 39, -48, 47, 11,
    ],
    jaw: [
      -58, -33, 30, 55, -14, 46, -5, -23, 68, 12, -11, 21, 33, -43, 32, -24, -12, 34, 23, -16, 54, -7, -43, 42, -33,
      -43, 32, -48, -15, 48, 0, -15, 44, -27, -17, 60, 10, -36, 62, -8, -12, 24,
    ],
    ear_L: [
      33, -19, 1, 24, 47, -3, -20, 6, 1, 17, 12, -2, -1, 18, 18, 4, -8, -10, 7, 32, 2, -3, -2, 18,
    ],
    ear_R: [
      -33, -19, 2, -23, 46, -4, 14, 7, 23, -6, 9, -9, -4, 24, 13, -8, -9, 5, -29, 6, -2, 15, 3, 0,
    ],
  },
  cash: {
    head: [
      -18, 53, -17, 20, -29, 85, -69, -20, 30, 63, 4, 10, -28, 42, 68, 42, 39, 65, -4, -26, 33, 22, 62, 18, -52, 36,
      21, -29, -20, 79, 55, -10, 55, 6, 17, 91, -51, 9, 58, -20, 59, 26, 53, 40, -3, 7, 50, 52, 24, 8, 61, 18, 54,
      -16, 49, 38, 31, -18, 11, 61, 24, -29, 50, -60, 16, -4, -54, -30, 56, -3, -30, 66, 69, -20, 31, -3, -10, 92,
      -61, 6, 23, 50, 17, 52, -35, 44, 43, -1, 61, 2, -3, 37, 76, -24, -29, 50, -23, 22, 83, -53, 40, -4, 27, 27,
      82, 33, -15, 66, 31, 46, 43, 44, 10, 73, 19, -26, 28, 19, -6, 84, -36, 6, 75, -15, 50, 52, -51, 24, 41, -24,
      59, 3, 58, 26, 13, -45, 30, 61, 3, 59, 33, -11, -30, 85, 46, -31, 60, -60, -3, 41, 61, 3, 30, 41, 51, 18, 33,
      54, -3, -23, -26, 29, -49, -10, 61, -42, 51, 18, 23, 39, 63, -37, -26, 63, -16, 6, 87, 34, 23, 59, 60, 16, -3,
      23, -30, 68, -62, -6, 10, 21, 10, 79, 7, -28, 47, -30, 22, 67, -22, -30, 68, -2, 6, 99, 4, -30, 80, 42, 33,
      49, -33, 8, 60, 42, 25, 73, 32, -1, 72, 55, 16, 34, -47, 17, 70, -17, -11, 86, -59, 25, 12, 17, 37, 78, -9,
      24, 88, 20, 61, 0, 66, -13, 19, -62, -29, 40, -29, -7, 71, 29, 60, 31, -31, 53, -7, 45, -7, 64, 64, -15, 46,
      51, 42, 14, 62, -29, 40, -7, 57, 43, 19, 53, 44, -7, -28, 50, 29, -20, 79, 5, 40, 65, 11, -17, 89, -23, 9, 74,
      -16, 36, 78, 25, 20, 70, 59, -1, 45, 37, 10, 61, -35, 52, 29, 10, -29, 61, 5, 55, -15, -37, 30, 74, 8, -1, 94,
      -64, -15, 46, -51, 46, 8, 8, 28, 84, -25, 42, 56, -16, 39, 64, 56, 26, 26, 0, 60, 21, -39, 19, 57, -39, 41,
      61, -47, 42, 30, 33, -30, 58, -56, 25, 26, 39, 49, 30, -42, 33, 50, 55, -22, 55,
    ],
    jaw: [
      58, -33, 28, -58, -33, 28, 0, -20, 67, -14, -11, 21, 24, -12, 34, -33, -17, 52, -8, -41, 44, 27, -41, 41, 48,
      -15, 46, -36, -42, 37, 21, -17, 56, 5, -15, 44, -14, -15, 50, 19, -10, 17,
    ],
    ear_L: [
      34, -24, 1, 25, 46, 0, -19, 8, 8, 16, 6, -12, 8, 24, 10, 3, -6, 10, 23, 26, -8, 19, -15, -11,
    ],
    ear_R: [
      -33, -24, 1, -23, 47, -6, 14, 8, 20, -11, 8, -9, -8, 29, 9, -3, -6, 10, -19, -15, -11, 7, -3, -8,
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
