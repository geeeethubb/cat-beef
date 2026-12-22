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
      -72, -43, 32, 52, 42, -3, 28, -29, 84, -44, 51, 16, -36, 8, 76, 74, -22, 20, 32, 39, 65, -7, -25, 29, 8, 66,
      20, -63, -1, 1, -17, 46, 56, 54, 0, 57, 6, 9, 92, -16, -32, 84, -63, -1, 44, -12, 57, -14, -56, 38, 51, -46,
      -31, 60, 51, 31, 33, 61, 5, -3, 24, -28, 48, 63, -33, 50, 21, 55, -12, 24, -1, 67, -56, 23, 22, -16, 30, 82,
      11, 54, 49, 37, 55, 23, -20, 62, 29, -4, -29, 58, 63, 3, 29, -54, 26, -6, -9, 8, 69, 5, -17, 88, 10, 32, 77,
      -37, 34, 69, 43, -21, 62, -50, 15, 56, -74, -22, 20, -37, 47, 38, 54, 41, 55, -33, -17, 75, 48, 20, 68, -24,
      -29, 46, 57, 23, 10, -65, -25, 50, -49, -8, 60, 32, 47, 44, 69, -13, 44, 72, -43, 32, -15, -10, 85, -26, 18,
      59, 26, 19, 59, -10, 66, 10, -65, 2, 23, 19, -26, 28, -31, 56, -4, 48, 17, 48, 1, 41, 61, 8, -31, 73, 7, 64,
      1, -7, 59, 44, -24, -31, 65, 49, 40, 17, 9, 13, 67, 69, -3, 12, 32, 23, 77, 20, 60, 33, -49, 25, 39, -53, 42,
      2, 23, -12, 82, -23, -4, 68, 40, 4, 71, 24, -31, 65, -24, -26, 28, -59, 15, 6, 5, 56, -16, -8, 15, 84, -3, -5,
      96, -35, 41, 54, -48, 39, 29, -57, 11, 35, 6, -26, 38, 58, -18, 57, 17, 43, 59, 54, 26, -6, -28, 22, 77, -21,
      36, 68, 12, 0, 80, 55, 16, 28, 5, 63, 34, -22, 55, 42, -46, 22, 69, 14, -30, 87, 44, 44, 34, -74, -25, 35, 74,
      -25, 35, 59, 7, 43, -34, 58, 27, 4, 24, 88, 34, -18, 74, -26, -21, 87, -6, 65, 24, 39, 11, 58, 11, -28, 54,
      -3, -28, 83, -7, 35, 72, 17, 20, 78, -52, 35, 16, -70, -11, 36, 37, -8, 64, 40, 42, 54, -37, 10, 60, 60, 10,
      17, -19, 62, 0, -31, -31, 77, -23, 9, 74, -47, 27, 53, 49, 28, 56, -36, -5, 64,
    ],
    jaw: [
      58, -34, 11, -61, -18, 28, 6, -14, 62, 0, -2, 10, 44, -8, 43, -20, -35, 36, 20, -35, 36, -26, -10, 54, -24,
      -4, 26, 19, -6, 31, 61, -19, 28, -47, -8, 42, -41, -31, 30, -5, -6, 37,
    ],
    ear_L: [
      31, -19, 0, -26, 10, 8, 23, 41, 1, 7, 8, -7, -3, -1, 18, 7, 25, 10, 13, -12, -12, 27, 2, -1,
    ],
    ear_R: [
      -31, -19, 0, 26, 10, 8, -23, 41, 1, -7, 8, -7, 3, -1, 18, -7, 25, 10, -13, -12, -12, -27, 2, -1,
    ],
  },
  cash: {
    head: [
      79, -44, 24, -58, 41, -2, -21, -29, 87, 42, 52, 18, -79, -44, 24, -18, 41, 60, 40, -1, 66, 0, -26, 27, -62, 4,
      49, -5, 59, -13, 65, 8, -1, 2, 13, 93, 25, 41, 58, 2, 64, 29, 20, -32, 84, 71, -1, 40, -70, 3, 5, -32, 7, 75,
      -36, 55, 27, -55, -32, 61, -54, 41, 55, 59, -31, 60, 50, 25, 40, -23, -28, 51, 23, -28, 51, -56, 24, 25, 25,
      58, -6, 54, 34, -2, -79, -17, 43, 23, 21, 77, 79, -16, 19, -7, 12, 68, 1, -14, 87, 0, -30, 67, 24, 56, 38, 47,
      26, 65, 3, 37, 72, -29, 56, -5, 3, 53, 51, -34, -17, 71, -79, -16, 19, -39, 30, 71, 18, -2, 76, -13, 66, 9,
      61, 12, 22, -17, 28, 82, -24, -26, 28, 24, -26, 28, -17, 57, 40, 49, 44, 52, -46, 21, 47, 35, -23, 70, -70, 2,
      28, 61, -8, 58, 75, -29, 44, 8, 66, 7, -35, 44, 45, -59, 20, -4, 53, 33, 20, -53, -9, 63, -24, 20, 60, -49,
      42, 17, -19, -8, 81, 23, 10, 60, -49, 12, 64, -68, -40, 49, 67, -53, 38, 52, 10, 54, 19, 64, 22, -3, -28, 49,
      10, 28, 86, 44, 44, 34, -48, 37, 34, 26, -16, 85, -20, -30, 70, 33, 34, 72, -38, -33, 64, -20, 63, 25, -4,
      -29, 83, 9, 16, 69, -67, -53, 38, -61, 15, 12, 59, 22, 9, -8, 0, 92, 49, -17, 65, 20, -30, 67, -58, 13, 36,
      72, 1, 20, -66, -14, 57, -38, 41, 60, 33, 22, 58, 43, 12, 74, -82, -32, 32, 58, 12, 40, 4, 6, 80, -19, 2, 70,
      -56, 31, 9, 13, 57, -15, 10, 42, 60, 18, 51, 50, -37, -3, 66, 33, 45, 46, 52, 45, 9, 44, -32, 64, -11, 51, 52,
      -48, 28, 59, -9, 16, 83, 18, 35, 70, 30, 5, 75, -36, 9, 58, 12, -21, 91, 82, -32, 32, -24, 36, 72, 54, 31, 53,
      8, 0, 92, -28, 22, 74, 29, -10, 70, -4, 40, 61, 12, 60, 40, 34, 58, 27,
    ],
    jaw: [
      57, -34, 17, -61, -27, 27, 2, -14, 62, 0, -2, 10, 46, -8, 46, -33, -13, 47, 17, -34, 40, 24, -4, 26, -17, -34,
      40, -24, -3, 23, 26, -9, 61, 2, -7, 39, 43, -28, 35, -43, -26, 36,
    ],
    ear_L: [
      31, -20, 0, -24, 10, 14, 21, 40, -5, 5, 6, -8, 3, 21, 13, 0, -2, 15, 27, 6, -2, -16, 4, -5,
    ],
    ear_R: [
      -31, -20, 0, 24, 10, 14, -21, 40, -5, -5, 6, -8, -3, 21, 13, 0, -2, 15, -25, 18, -3, 16, 4, -5,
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
