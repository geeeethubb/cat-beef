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
      -4, 53, -20, 18, -29, 88, -74, -31, 31, 65, 0, 10, -32, 38, 63, 38, 38, 60, -10, -25, 29, -56, 25, 0, 59, -29,
      55, -33, -17, 77, 0, 62, 32, 48, 47, 11, 0, 17, 89, -58, 6, 51, 36, -1, 70, -37, 52, 26, 22, -28, 49, 58, 12,
      43, 4, 45, 61, -8, -29, 62, -64, 2, 20, -21, 9, 61, 23, 60, 2, -30, 55, -5, 54, 23, -6, -58, -23, 57, 30, 61,
      30, 74, -31, 31, -7, -13, 88, -52, 28, 35, 24, 22, 77, -43, 12, 73, 49, 35, 35, -8, 63, 2, -17, 29, 80, -16,
      54, 47, 32, -31, 70, 48, 19, 69, 70, -10, 35, 16, -8, 84, 23, 50, 48, -19, -32, 84, -24, -28, 48, 19, -26, 28,
      55, 20, 22, -45, -7, 64, 57, -4, 55, 18, 11, 61, -49, 43, 13, -70, -10, 35, -16, 3, 80, -39, 40, 45, -17, 62,
      22, -47, 41, -6, -37, 21, 58, -35, -29, 62, -60, 6, 2, -1, -30, 80, 0, 31, 74, 34, 21, 58, -57, 11, 34, 43,
      -14, 63, 21, 40, 62, 15, -30, 68, 37, 46, 38, 0, 1, 94, 1, 55, 48, -33, 25, 76, 6, 64, 10, 29, -17, 84, -13,
      38, 66, 0, -28, 48, 47, 24, 50, 16, 9, 82, -32, -2, 71, -55, 27, 19, 63, 3, 31, -63, -10, 51, -73, -17, 22,
      73, -17, 22, -50, 18, 46, 17, 62, 22, 65, -17, 50, -20, -30, 69, 51, 41, -1, -26, 55, 36, -20, -19, 90, 6,
      -26, 34, -50, 17, 61, 58, 12, 7, -24, -26, 31, 15, 33, 76, 40, 51, 22, 51, 10, 58, -21, 15, 73, 36, 27, 74,
      56, 27, 10, -46, 40, 34, -34, 8, 64, 45, -27, 61, -43, 28, 69, 31, 8, 59, -32, -31, 76, -16, 55, -16, 6, 58,
      -13, 47, -1, 64, 69, -3, 22, -14, 60, 34, 14, 60, 34, 64, -3, 43, 8, -20, 89, 33, -15, 70, -57, 14, 18, 25,
      -7, 75, 28, 8, 76, -24, 46, 52, 28, -31, 81, 50, 39, 21, 59, 8, 20, 30, 36, 69,
    ],
    jaw: [
      -59, -28, 22, 59, -28, 22, 0, -15, 62, 6, -3, 11, -17, -34, 35, 34, -12, 43, -43, -9, 43, -24, -3, 14, 13,
      -33, 38, -5, -6, 34, -25, -9, 62, 31, -35, 26, -38, -28, 32, 22, -5, 27,
    ],
    ear_L: [
      32, -20, 1, 22, 46, -5, -14, 8, 21, 11, 9, -9, 8, 28, 11, -14, 2, -5, 9, -9, 6, 25, -6, -12,
    ],
    ear_R: [
      -32, -20, 1, -22, 46, -5, 14, 8, 21, -11, 9, -9, -8, 28, 11, 14, 2, -5, -9, -9, 6, -26, 26, -2,
    ],
  },
  cash: {
    head: [
      23, 53, -14, -63, -48, 37, 63, -48, 37, 0, 17, 89, -56, 27, -1, 51, 18, 44, 0, -25, 29, -7, 60, 42, -50, 11,
      57, 27, -33, 80, -27, -31, 84, 59, 15, -4, -24, 59, -5, 36, 53, 27, -67, -6, 23, -44, 45, 32, 18, 39, 64, 69,
      -13, 20, 33, 7, 76, -24, 37, 70, 57, -15, 55, -51, -25, 60, 0, -30, 63, -26, 1, 75, 7, 64, 10, 5, -11, 87,
      -54, 19, 29, -24, -28, 48, 24, -28, 48, 51, 43, 8, 43, 28, 69, 0, 57, -15, -70, -31, 23, 18, 55, 43, -43, 37,
      55, 36, -15, 67, 36, 40, 49, -66, -16, 45, -50, 46, 11, -25, 49, 47, 56, 17, 23, -4, 46, 59, 20, 16, 61, -17,
      62, 23, -28, 16, 59, -61, 7, 6, -42, 23, 73, 49, 37, 29, 49, 6, 62, 18, 24, 81, 0, 31, 74, -7, -30, 84, 63,
      -4, 2, -22, -26, 28, 22, -26, 28, -35, -18, 72, 49, -32, 59, -20, 19, 79, -18, -12, 86, 60, 3, 34, 13, 5, 83,
      -54, -7, 57, 63, -31, 43, 11, -29, 88, 70, -31, 23, -20, -30, 67, -33, 58, 28, 23, -16, 86, -7, 0, 93, -42, 4,
      70, 37, 18, 58, 5, 62, 31, -58, 5, 44, 20, -30, 63, -8, -27, 47, 16, 64, -6, -55, 27, 15, -63, -31, 43, -9,
      64, 9, -50, 27, 40, 22, 61, 30, 64, -9, 41, 30, 22, 71, 9, -27, 47, 61, 6, 16, 24, -7, 76, 32, 38, 63, -42,
      21, 59, 34, -31, 65, -34, -31, 65, -52, 40, -3, 9, -31, 75, 21, 63, 12, -60, 5, 23, 58, -2, 53, 45, 46, 20,
      -13, 32, 76, -59, 15, -4, 45, 14, 72, 56, 27, -1, -72, -21, 31, 14, 50, 54, 72, -21, 31, 57, 19, 10, -31, 40,
      55, -30, 22, 71, 20, 13, 73, -42, 37, 42, -52, 31, 27, 6, 5, 94, -42, 50, 19, 41, 43, 39, 31, 7, 62, -13, 13,
      87, -29, -15, 82, 49, 20, 61, 41, 0, 68, -63, -4, 2, -44, -8, 64, 25, 46, 52,
    ],
    jaw: [
      -52, -35, 23, 58, -16, 32, -4, -10, 62, 7, -3, 11, 18, -37, 36, -37, -8, 46, 29, -9, 54, -16, -34, 40, -24,
      -3, 14, 24, -4, 28, -4, -7, 38, 10, -28, 58, 52, -35, 23, -58, -16, 32,
    ],
    ear_L: [
      32, -20, 1, 22, 46, -5, -14, 8, 21, 11, 9, -9, 8, 28, 11, -11, 1, -6, 15, -14, -12, 26, 26, -2,
    ],
    ear_R: [
      -32, -20, 1, -22, 46, -5, 14, 8, 21, -11, 9, -9, -8, 28, 11, 11, 1, -6, -15, -14, -12, -26, 26, -2,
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
