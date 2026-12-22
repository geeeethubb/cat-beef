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
      -70, -43, 36, 52, 41, -4, 31, -26, 84, -47, 43, -7, -36, 26, 75, 74, -19, 21, 33, 38, 62, -2, -25, 29, 0, 63,
      21, -28, -33, 79, -60, 8, 30, 6, 14, 90, 56, 2, 56, -36, 47, 39, -7, 56, -17, -4, 44, 62, -53, -14, 59, 52,
      29, 31, 34, 58, 25, -72, -17, 9, 3, -29, 63, 61, 9, -1, 53, -32, 57, 23, 58, -6, -59, 13, -5, 25, 8, 60, -18,
      -2, 80, -24, -28, 49, 70, -43, 36, -53, 34, 19, 24, -27, 36, -47, 23, 50, 5, -19, 88, 62, 4, 30, 11, 57, 44,
      -19, 62, 4, -29, 8, 60, -14, 58, 41, -13, 30, 80, 15, 32, 77, 39, -12, 65, 43, 12, 74, -70, -17, 43, 70, -17,
      43, -28, 40, 60, 20, -4, 78, 48, 22, 53, -33, -14, 70, 37, 44, 42, 24, -30, 61, -41, -32, 61, -59, 6, 51, 56,
      26, 11, 47, 44, 18, -22, -25, 29, -47, 10, 69, -18, -20, 90, -25, 62, 23, 15, 45, 59, -60, -31, 54, -7, -32,
      79, 5, 63, -1, 19, 62, 13, -43, 49, 18, 68, -3, 12, 21, 15, 77, -5, -2, 93, -63, 4, 10, -21, 16, 73, 14, -32,
      80, 33, 27, 75, -33, 53, -6, 58, -15, 57, -11, 14, 89, -52, 26, 34, -57, 20, 10, 9, -27, 43, 14, 61, 28, 57,
      13, 43, -70, -8, 30, -34, 23, 60, 54, 26, -6, 0, 33, 72, 31, 22, 59, 58, 13, 18, -19, -30, 63, 26, 54, 37, 9,
      -1, 88, -31, 2, 74, -42, 36, 57, 7, 56, -17, -54, 33, 4, -4, 53, 51, 45, 28, 66, -44, -4, 65, 12, -26, 27, 33,
      -1, 71, 70, -8, 30, 0, 61, 35, -22, 48, 51, -48, 23, 65, 40, -29, 61, -45, 36, 40, 45, 33, 42, -6, -28, 53,
      39, 11, 60, 19, -14, 87, 63, -1, 45, -24, 35, 72, -27, 56, 35, -29, -17, 83, -65, -5, 44, -15, -26, 40, -12,
      62, 25, -52, 29, -8, 45, -1, 65, 30, -13, 77, 44, 35, 55, 43, 46, 30, 3, 25, 84,
    ],
    jaw: [
      60, -29, 20, -60, -29, 20, 0, -20, 62, -15, -4, 16, 24, -5, 26, -40, -10, 43, -17, -34, 38, 18, -34, 38, 26,
      -10, 58, 48, -13, 39, -15, -8, 46, -35, -37, 25, 36, -37, 25, 9, -7, 44,
    ],
    ear_L: [
      31, -19, 1, 20, 40, -5, -14, 7, 21, 0, -5, -9, 25, 12, -3, 0, 24, 3, -15, 5, 1, 13, -9, 4,
    ],
    ear_R: [
      -31, -19, 1, -20, 40, -5, 14, 7, 21, 0, -5, -9, -25, 12, -3, 0, 24, 3, 15, 5, 1, -13, -9, 4,
    ],
  },
  cash: {
    head: [
      64, -48, 37, -57, 42, 6, -30, -25, 85, 45, 50, 14, 36, 8, 76, -71, -27, 28, -21, 40, 63, -4, -26, 27, -6, 54,
      -22, 66, -4, 7, 0, 62, 27, -55, 14, 44, 16, -32, 84, -6, 11, 91, 28, 43, 54, 61, -8, 48, -64, 7, 7, -53, -31,
      58, 24, -29, 50, -35, 53, 30, -40, 10, 75, 55, 20, 30, -19, -29, 56, 58, 26, -1, 23, 56, -11, 7, 32, 73, -27,
      58, -4, 2, 51, 54, 53, -31, 58, 48, 23, 58, -18, 12, 61, -6, -15, 88, 25, 59, 31, 35, -19, 72, -42, 35, 46,
      71, -27, 29, -64, -48, 38, -62, -10, 49, 0, 64, 3, 14, 0, 82, -54, 29, 25, 45, 40, 37, 18, 12, 61, 19, -26,
      28, 30, 30, 74, -37, -14, 67, -66, -4, 29, -21, 63, 17, -22, -3, 77, -19, 26, 80, 20, 62, 9, -18, 55, 43, 4,
      -28, 54, -45, 28, 66, 66, -4, 29, -10, -31, 77, 48, -2, 62, -24, -27, 36, 56, 10, 46, -35, -33, 64, -53, 3,
      59, 13, 20, 85, 23, -15, 86, -37, 12, 58, -58, 25, 3, 61, 13, 10, 10, 59, 41, 19, -30, 67, 54, 32, 17, -45,
      48, 17, 36, 9, 59, -58, 13, 25, 13, 43, 61, 64, -31, 42, -64, -31, 42, 35, -33, 64, -47, 41, 32, 2, -2, 94,
      -3, 24, 84, 54, 41, -3, -6, 39, 66, 42, 37, 54, -67, -7, 12, 27, -4, 73, -30, 47, 46, -34, 25, 76, -51, -14,
      61, 33, 49, 39, -16, -25, 90, 48, 12, 67, 8, -19, 89, -5, 60, 40, 49, 26, 42, 53, -15, 59, -37, 38, 60, -48,
      22, 52, 33, 23, 62, -17, 9, 81, 4, -31, 76, -19, 61, 30, -28, 22, 65, -22, -30, 70, 42, 23, 73, 24, 19, 77,
      29, -29, 84, 9, 63, 16, -12, 48, 56, 0, -26, 40, -27, 8, 71, 21, 51, 47, 37, 55, 23, -30, -13, 78, 60, 8, 29,
      -61, 14, -5, -50, 16, 64, -19, -12, 86, -51, 28, 38, -16, 63, 5, -60, 2, 42, -11, -2, 85,
    ],
    jaw: [
      -53, -36, 23, 57, -15, 33, -3, -10, 61, -20, -3, 12, 23, -2, 10, -36, -13, 45, 17, -34, 42, 24, -5, 39, -17,
      -34, 42, -6, -6, 35, -57, -15, 33, 51, -36, 25, 16, -16, 56, 35, -21, 41,
    ],
    ear_L: [
      31, -19, 1, 20, 40, -5, -16, 7, 20, 0, -5, -10, 25, 10, -2, 0, 24, 3, 1, 3, 9, 22, -8, -13,
    ],
    ear_R: [
      -31, -19, 1, -20, 40, -5, 16, 7, 20, 0, -5, -10, -25, 12, -3, 0, 24, 3, -1, 3, 9, -22, -8, -13,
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
