"""Planar facet clustering: turns a decimated mesh into the art's 'sculpted planes' look.

QEM decimation leaves many small, slightly-bent triangles, which read as noise under flat
shading. Here near-coplanar neighbouring triangles are grown into clusters (smaller, tighter
clusters on the face, bigger ones on the body), then vertices are relaxed toward their clusters'
best-fit planes. The triangle count and topology are unchanged (so skinning, morphs and the UV
atlas are unaffected) but each cluster now shades as one flat facet. Clusters are mirror
symmetric (the decimation is X-symmetric) and vertices around the eye windows and the mouth
slot are locked so the separate eyeball/lid/teeth meshes keep fitting.
"""
import math
from collections import deque

import numpy as np


def face_data(V, T):
    a, b, c = V[T[:, 0]], V[T[:, 1]], V[T[:, 2]]
    cr = np.cross(b - a, c - a)
    area = 0.5 * np.linalg.norm(cr, axis=1)
    n = cr / (2.0 * area[:, None] + 1e-20)
    return n, area, (a + b + c) / 3.0


def face_neighbors(T):
    m = len(T)
    e = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]])
    f = np.tile(np.arange(m), 3)
    e.sort(axis=1)
    key = e[:, 0].astype(np.int64) * (int(T.max()) + 1) + e[:, 1]
    o = np.argsort(key, kind="stable")
    ks, fs = key[o], f[o]
    same = ks[1:] == ks[:-1]
    nb = [[] for _ in range(m)]
    for a, b in zip(fs[:-1][same].tolist(), fs[1:][same].tolist()):
        nb[a].append(b)
        nb[b].append(a)
    return nb


def mirror_faces(cen, tol=2e-5):
    """Index of each face's X-mirror twin (by centroid), -1 when not found."""
    q = np.round(cen / tol).astype(np.int64)
    table = {}
    for i, k in enumerate(map(tuple, q.tolist())):
        table[k] = i
    out = np.full(len(cen), -1, np.int64)
    qm = q.copy()
    qm[:, 0] = -qm[:, 0]
    miss = []
    for i, k in enumerate(map(tuple, qm.tolist())):
        j = table.get(k)
        if j is None:
            miss.append(i)
        else:
            out[i] = j
    if miss:  # rounding at bin edges: brute-force nearest
        mc = cen[miss] * np.array([-1.0, 1.0, 1.0])
        for i, p in zip(miss, mc):
            d = np.linalg.norm(cen - p, axis=1)
            j = int(np.argmin(d))
            if d[j] < 4 * tol:
                out[i] = j
    return out


def cluster(V, T, max_angle_deg, max_area, symmetric=True):
    """Greedy BFS region growing. max_angle_deg / max_area: per-face arrays (thresholds of the seed)."""
    n, area, cen = face_data(V, T)
    nb = face_neighbors(T)
    m = len(T)
    cos_lim = np.cos(np.radians(max_angle_deg))
    label = np.full(m, -1, np.int64)
    if symmetric:
        mir = mirror_faces(cen)
        half = (cen[:, 0] >= 0.0) | (mir < 0)
    else:
        mir = np.full(m, -1, np.int64)
        half = np.ones(m, bool)
    nl, al = n.tolist(), area.tolist()
    order = np.argsort(-area)
    k = 0
    for s in order.tolist():
        if label[s] >= 0 or not half[s]:
            continue
        label[s] = k
        ax, ay, az = (nl[s][0] * al[s], nl[s][1] * al[s], nl[s][2] * al[s])
        acc_a = al[s]
        lim, amax = float(cos_lim[s]), float(max_area[s])
        q = deque(nb[s])
        while q:
            f = q.popleft()
            if label[f] >= 0 or not half[f]:
                continue
            ln = (ax * ax + ay * ay + az * az) ** 0.5
            nf = nl[f]
            if (nf[0] * ax + nf[1] * ay + nf[2] * az) / ln < lim or acc_a + al[f] > amax:
                continue
            label[f] = k
            ax += nf[0] * al[f]
            ay += nf[1] * al[f]
            az += nf[2] * al[f]
            acc_a += al[f]
            q.extend(nb[f])
        k += 1
    if symmetric:
        other = ~half
        tw = mir[other]
        ok = tw >= 0
        idx = np.nonzero(other)[0]
        label[idx[ok]] = label[tw[ok]] + k
        # anything left (no twin) becomes its own cluster
        rest = np.nonzero(label < 0)[0]
        label[rest] = 2 * k + np.arange(len(rest))
    # compact ids
    _, label = np.unique(label, return_inverse=True)
    return label.ravel()


def flatten(V, T, label, lock=None, cap=None, iters=5, relax=0.65):
    """Relax vertices toward their clusters' planes. lock: per-vertex 0..1 (1 = free).
    cap: per-vertex max displacement (metres)."""
    V0 = V.copy()
    V = V.copy()
    K = int(label.max()) + 1
    free = np.ones(len(V)) if lock is None else lock
    for _ in range(iters):
        n, area, cen = face_data(V, T)
        Nc = np.zeros((K, 3))
        np.add.at(Nc, label, n * area[:, None])
        Nc /= np.linalg.norm(Nc, axis=1, keepdims=True) + 1e-20
        Ac = np.bincount(label, area, K)
        Cc = np.zeros((K, 3))
        np.add.at(Cc, label, cen * area[:, None])
        Cc /= Ac[:, None] + 1e-20
        d = (Nc * Cc).sum(1)
        corr = np.zeros_like(V)
        cnt = np.zeros(len(V))
        nf = Nc[label]
        df = d[label]
        for c in range(3):
            vi = T[:, c]
            dist = (V[vi] * nf).sum(1) - df
            np.add.at(corr, vi, -dist[:, None] * nf)
            np.add.at(cnt, vi, 1.0)
        V += relax * corr / np.maximum(cnt, 1)[:, None] * free[:, None]
        if cap is not None:
            disp = V - V0
            ln = np.linalg.norm(disp, axis=1)
            s = np.minimum(1.0, cap / (ln + 1e-20))
            V = V0 + disp * s[:, None]
    return V


def cluster_stats(V, T, label):
    n, area, cen = face_data(V, T)
    K = int(label.max()) + 1
    Ac = np.bincount(label, area, K)
    Nc = np.zeros((K, 3))
    np.add.at(Nc, label, n * area[:, None])
    Nc /= np.linalg.norm(Nc, axis=1, keepdims=True) + 1e-20
    dev = np.degrees(np.arccos(np.clip((n * Nc[label]).sum(1), -1, 1)))
    return {"clusters": K, "faces": len(T), "faces_per_cluster": round(len(T) / K, 2),
            "median_cluster_cm2": round(float(np.median(Ac)) * 1e4, 2),
            "mean_normal_dev_deg": round(float(np.average(dev, weights=area)), 2)}


def cluster_centroids(V, T, label):
    n, area, cen = face_data(V, T)
    K = int(label.max()) + 1
    Ac = np.bincount(label, area, K)
    Cc = np.zeros((K, 3))
    np.add.at(Cc, label, cen * area[:, None])
    Cc /= Ac[:, None] + 1e-20
    return Cc[label]


# ----------------------------------------------------------------------------- variational planes

def _half_domain(cen, symmetric):
    m = len(cen)
    if not symmetric:
        return np.full(m, -1, np.int64), np.ones(m, bool), np.zeros(m, bool)
    mir = mirror_faces(cen)
    selftwin = mir == np.arange(m)
    half = (cen[:, 0] > 1e-7) | selftwin | (mir < 0) | (np.abs(cen[:, 0]) <= 1e-7)
    # a pair whose twin is also in the half (both at |x| ~ 0): keep only one of them
    both = half & (mir >= 0) & ~selftwin
    drop = both & half[np.maximum(mir, 0)] & (np.arange(m) > mir)
    half &= ~drop
    return mir, half, selftwin


def vsa(V, T, label0, iters=12, lam=0.08, weight=None, symmetric=True, sym_cos=0.97):
    """Variational shape approximation (Cohen-Steiner et al. 2004, L2,1 metric) seeded by `label0`.

    Lloyd iterations of (fit planes) -> (flood faces from each region's best face, cheapest first).
    The cost adds a compactness term lam * area * |c - X_r|^2 / A_r so regions stay convex-ish blobs
    instead of snaking along creases, which keeps the plane borders short and straight after flattening.
    weight: optional per-face multiplier on the normal term (bigger = tighter planes there).
    Symmetric: runs on one half; a region that holds a face lying on the mirror plane and whose
    normal is nearly symmetric (|n_x| < sqrt(1 - sym_cos^2)) becomes ONE region spanning both sides with
    an exactly symmetric plane (forehead, nose bridge, chest keel, spine), others are mirrored.
    Returns labels (0..K-1) for every face.
    """
    import heapq
    n, area, cen = face_data(V, T)
    nb = face_neighbors(T)
    m = len(T)
    w = np.ones(m) if weight is None else np.asarray(weight, np.float64)
    mir, half, selftwin = _half_domain(cen, symmetric)
    H = np.nonzero(half)[0]
    _, inv = np.unique(label0[H], return_inverse=True)
    lab = np.full(m, -1, np.int64)
    lab[H] = inv.ravel()
    K = int(lab[H].max()) + 1
    nl = n.tolist()
    al = area.tolist()
    cl = cen.tolist()
    wl = w.tolist()
    inH = half.tolist()
    sym = np.zeros(K, bool)
    for it in range(iters + 1):
        # ---- fit
        Nr = np.zeros((K, 3))
        np.add.at(Nr, lab[H], n[H] * area[H, None])
        Ar = np.bincount(lab[H], area[H], K)
        Xr = np.zeros((K, 3))
        np.add.at(Xr, lab[H], cen[H] * area[H, None])
        Xr /= Ar[:, None] + 1e-20
        if symmetric:
            st = np.zeros(K, bool)
            st[lab[H[selftwin[H]]]] = True
            Nn = Nr / (np.linalg.norm(Nr, axis=1, keepdims=True) + 1e-20)
            sym = st & (np.abs(Nn[:, 0]) < math.sqrt(max(0.0, 1 - sym_cos * sym_cos)))
            Nr[sym, 0] = 0.0
            Xr[sym, 0] = 0.0
        Nr /= np.linalg.norm(Nr, axis=1, keepdims=True) + 1e-20
        if it == iters:
            break
        # ---- seeds: lowest-error face of each region
        d = n[H] - Nr[lab[H]]
        e = area[H] * (d * d).sum(1) * w[H]
        q = cen[H] - Xr[lab[H]]
        e = e + lam * area[H] * (q * q).sum(1) / (Ar[lab[H]] + 1e-20)
        order = np.lexsort((e, lab[H]))
        first = np.ones(len(order), bool)
        first[1:] = lab[H][order[1:]] != lab[H][order[:-1]]
        seeds = H[order[first]]
        Nl = Nr.tolist()
        Xl = Xr.tolist()
        Al = Ar.tolist()

        def cost(f, r):
            a, b = nl[f], Nl[r]
            dx, dy, dz = a[0] - b[0], a[1] - b[1], a[2] - b[2]
            c, x = cl[f], Xl[r]
            px, py, pz = c[0] - x[0], c[1] - x[1], c[2] - x[2]
            return al[f] * (wl[f] * (dx * dx + dy * dy + dz * dz) + lam * (px * px + py * py + pz * pz) / (Al[r] + 1e-20))

        new = [-1] * m
        heap = []
        for s in seeds.tolist():
            r = int(lab[s])
            new[s] = r
            for g in nb[s]:
                if inH[g] and new[g] < 0:
                    heapq.heappush(heap, (cost(g, r), g, r))
        while heap:
            _, g, r = heapq.heappop(heap)
            if new[g] >= 0:
                continue
            new[g] = r
            for h in nb[g]:
                if inH[h] and new[h] < 0:
                    heapq.heappush(heap, (cost(h, r), h, r))
        new = np.array(new, np.int64)
        # unreachable half faces (islands without a seed): keep their old label
        miss = half & (new < 0)
        new[miss] = lab[miss]
        lab = new
    out = np.full(m, -1, np.int64)
    out[H] = lab[H]
    if symmetric:
        other = np.nonzero(~half & (mir >= 0))[0]
        tw = lab[mir[other]]
        ok = tw >= 0
        out[other[ok]] = np.where(sym[tw[ok]], tw[ok], tw[ok] + K)
    rest = np.nonzero(out < 0)[0]
    out[rest] = 2 * K + np.arange(len(rest))
    _, out = np.unique(out, return_inverse=True)
    return out.ravel()


def region_planes(V, T, label):
    """Area-weighted plane (unit normal, centroid) of every region, plus per-face copies."""
    n, area, cen = face_data(V, T)
    K = int(label.max()) + 1
    Nc = np.zeros((K, 3))
    np.add.at(Nc, label, n * area[:, None])
    Nc /= np.linalg.norm(Nc, axis=1, keepdims=True) + 1e-20
    Ac = np.bincount(label, area, K)
    Cc = np.zeros((K, 3))
    np.add.at(Cc, label, cen * area[:, None])
    Cc /= Ac[:, None] + 1e-20
    return Nc, Cc, Ac


def symmetrize_planes(Nc, Cc, label, cen):
    """Regions whose faces sit on both sides of x=0 (one symmetric region) get an exactly symmetric plane."""
    K = len(Nc)
    pos = np.bincount(label, cen[:, 0] > 1e-6, K) > 0
    neg = np.bincount(label, cen[:, 0] < -1e-6, K) > 0
    both = pos & neg
    Nc = Nc.copy()
    Cc = Cc.copy()
    Nc[both, 0] = 0.0
    Cc[both, 0] = 0.0
    Nc /= np.linalg.norm(Nc, axis=1, keepdims=True) + 1e-20
    return Nc, Cc


def merge_regions(V, T, label, max_deg, max_area, symmetric=True):
    """Greedily merge neighbouring regions whose planes differ by < max_deg (per-face limits, the tighter
    one applies) while the merged area stays below max_area. Low-contrast borders cannot be straightened
    (their planes meet far away), so they are removed. Runs on the +x half and mirrors the result;
    symmetric regions (spanning x=0) only merge with other symmetric regions."""
    n, area, cen = face_data(V, T)
    m = len(T)
    mir, half, selftwin = _half_domain(cen, symmetric)
    K = int(label.max()) + 1
    both = (np.bincount(label, cen[:, 0] > 1e-6, K) > 0) & (np.bincount(label, cen[:, 0] < -1e-6, K) > 0)
    hl = np.where(half, label, -1)
    Nr = np.zeros((K, 3))
    np.add.at(Nr, label[half], n[half] * area[half, None])
    Ar = np.bincount(label[half], area[half], K)
    lim_d = np.full(K, 180.0)
    np.minimum.at(lim_d, label, max_deg)
    lim_a = np.full(K, 1e9)
    np.minimum.at(lim_a, label, max_area)
    lim_a = np.where(both, lim_a * 0.5, lim_a)   # half of a symmetric region lives on this side
    e = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]])
    f = np.tile(np.arange(m), 3)
    e.sort(axis=1)
    key = e[:, 0] * (int(T.max()) + 1) + e[:, 1]
    o = np.argsort(key, kind="stable")
    ks, fs = key[o], f[o]
    same = ks[1:] == ks[:-1]
    fa, fb = fs[:-1][same], fs[1:][same]
    ok = half[fa] & half[fb]
    ra, rb = label[fa[ok]], label[fb[ok]]
    diff = ra != rb
    pairs = sorted(set(zip(np.minimum(ra[diff], rb[diff]).tolist(), np.maximum(ra[diff], rb[diff]).tolist())))
    parent = list(range(K))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    def ang(a, b):
        na = Nacc[a] / (np.linalg.norm(Nacc[a]) + 1e-20)
        nb_ = Nacc[b] / (np.linalg.norm(Nacc[b]) + 1e-20)
        return math.degrees(math.acos(max(-1.0, min(1.0, float(na @ nb_)))))

    Nacc = Nr.copy()
    Aacc = Ar.copy()
    symr = both.copy()
    cand = sorted((ang(a, b), a, b) for a, b in pairs)
    done = 0
    for _, a, b in cand:
        ra_, rb_ = find(a), find(b)
        if ra_ == rb_ or symr[ra_] != symr[rb_]:
            continue
        if ang(ra_, rb_) > min(lim_d[ra_], lim_d[rb_]) or Aacc[ra_] + Aacc[rb_] > min(lim_a[ra_], lim_a[rb_]):
            continue
        parent[rb_] = ra_
        Nacc[ra_] += Nacc[rb_]
        Aacc[ra_] += Aacc[rb_]
        lim_d[ra_] = min(lim_d[ra_], lim_d[rb_])
        lim_a[ra_] = min(lim_a[ra_], lim_a[rb_])
        done += 1
    root = np.array([find(i) for i in range(K)])
    out = np.full(m, -1, np.int64)
    out[half] = root[label[half]]
    if symmetric:
        idx = np.nonzero(~half & (mir >= 0))[0]
        src = out[mir[idx]]
        out[idx] = np.where(symr[src], src, src + K)
    rest = np.nonzero(out < 0)[0]
    out[rest] = 2 * K + np.arange(len(rest))
    _, out = np.unique(out, return_inverse=True)
    return out.ravel(), done


def flatten_ls(V, T, label, lock=None, cap=None, iters=4, mu=0.02, sym_planes=True):
    """Move each vertex to the least-squares meeting point of its regions' planes (a plane interior
    vertex lands on its plane, a border vertex on the planes' intersection line, a corner on their point),
    regularised by mu*|p - p0|^2 and clamped to `cap`; planes are refitted between passes."""
    V0 = V.copy()
    V = V.copy()
    free = np.ones(len(V)) if lock is None else np.asarray(lock, np.float64)
    nv = len(V)
    for _ in range(iters):
        n, area, cen = face_data(V, T)
        K = int(label.max()) + 1
        Nc = np.zeros((K, 3))
        np.add.at(Nc, label, n * area[:, None])
        Ac = np.bincount(label, area, K)
        Cc = np.zeros((K, 3))
        np.add.at(Cc, label, cen * area[:, None])
        Cc /= Ac[:, None] + 1e-20
        if sym_planes:
            Nc, Cc = symmetrize_planes(Nc / (np.linalg.norm(Nc, axis=1, keepdims=True) + 1e-20), Cc, label, cen)
        Nc /= np.linalg.norm(Nc, axis=1, keepdims=True) + 1e-20
        dc = (Nc * Cc).sum(1)
        # unique (vertex, region) incidences
        vr = np.unique(np.stack([T.ravel(), np.repeat(label, 3)], 1), axis=0)
        vi, ri = vr[:, 0], vr[:, 1]
        nn = Nc[ri]
        A = np.zeros((nv, 3, 3))
        b = np.zeros((nv, 3))
        np.add.at(A, vi, nn[:, :, None] * nn[:, None, :])
        np.add.at(b, vi, nn * dc[ri][:, None])
        eye = np.eye(3)[None, :, :]
        A = A + mu * eye
        b = b + mu * V
        Pn = np.linalg.solve(A, b[:, :, None])[:, :, 0]
        V = V + (Pn - V) * free[:, None]
        if cap is not None:
            disp = V - V0
            ln = np.linalg.norm(disp, axis=1)
            s = np.minimum(1.0, cap / (ln + 1e-20))
            V = V0 + disp * s[:, None]
    # undo moves that flipped or crushed triangles (relax those vertices back halfway, a few times)
    n0, a0, _ = face_data(V0, T)
    for _ in range(6):
        n1, a1, _ = face_data(V, T)
        bad = ((n0 * n1).sum(1) < 0.2) | (a1 < 0.08 * a0)
        if not bad.any():
            break
        bv = np.unique(T[bad].ravel())
        V[bv] = 0.5 * (V[bv] + V0[bv])
    return V
