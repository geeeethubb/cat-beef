"""Coat painting over the baked atlas maps (no bpy, so `repaint.py` can run it on cached bakes).

build.py bakes per-texel position, normal, face centroid, plane centroid, aux and AO into the
atlas, then calls paint_atlas() for each coat. repaint.py runs the same function on the bakes that
`build.py -- --dump_maps` cached in _build/cache/, so a paint change can be checked in seconds.
"""
import os
import pickle

import numpy as np

from . import paint
from .contract import BUILD_DIR, bl_to_gl

CACHE_DIR = os.path.join(BUILD_DIR, "cache")
MAP_KEYS = ("position", "normal", "fc", "cc", "aux", "ao")


def paint_atlas(maps, J, L, coat, stride=1, chunk=900_000, hero=False):
    """Paint the coat at every covered texel of the bake maps (every `stride`-th texel per axis),
    in chunks so a supersampled (2x) atlas stays within memory. hero: the hero-profile coat (paint.HERO_COATS)."""
    if stride > 1:
        maps = {k: v[::stride, ::stride] for k, v in maps.items()}
    mask = maps["mask"]
    res = mask.shape[0]
    flat = {k: maps[k][mask] for k in MAP_KEYS}
    flat["ao_plane"] = plane_mean(flat["cc"], flat["ao"][:, 0])
    n = int(mask.sum())
    lin = np.zeros((n, 3))
    for a in range(0, n, chunk):
        b = min(n, a + chunk)
        lin[a:b] = paint_texels({k: v[a:b] for k, v in flat.items()}, J, L, coat, hero=hero)
    out = np.zeros((res, res, 3))
    out[mask] = lin
    out[~mask] = lin.mean(0)
    return out


def plane_mean(cc, v):
    """Mean of v over each designed plane (texels sharing a plane centroid, 0.1 mm keys); texels with
    no plane (parts) keep their own value."""
    k = np.round(cc[:, :3].astype(np.float64) * 1e4).astype(np.int64) + (1 << 15)
    key = (k[:, 0] << 32) | (k[:, 1] << 16) | k[:, 2]
    _, inv = np.unique(key, return_inverse=True)
    inv = inv.ravel()
    out = (np.bincount(inv, weights=v) / np.maximum(np.bincount(inv), 1))[inv]
    none = np.abs(cc[:, :3]).sum(1) < 1e-9
    out[none] = v[none]
    return out


def paint_texels(m, J, L, coat, hero=False):
    P = bl_to_gl(m["position"][:, :3].astype(np.float64))
    N = bl_to_gl(m["normal"][:, :3].astype(np.float64))
    N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-9
    C = m["fc"][:, :3].astype(np.float64)
    zero = np.linalg.norm(C, axis=1) < 1e-9
    C = bl_to_gl(C)
    C[zero] = P[zero]
    CC = m["cc"][:, :3].astype(np.float64)
    zc = np.linalg.norm(CC, axis=1) < 1e-9
    CC = bl_to_gl(CC)
    CC[zc] = C[zc]
    aux = m["aux"][:, :3].astype(np.float64)
    ao = m["ao"][:, 0].astype(np.float64)
    # lid texels are painted with the fur just outside the eye (pushed out radially to the brow)
    lid = np.round(aux[:, 0] * 10).astype(int) == 1
    if np.any(lid):
        E = np.where((P[lid, 0] > 0)[:, None], L["eye_c_L"][None, :], L["eye_c_R"][None, :])
        for A in (P, C, CC):
            A[lid] = E + (A[lid] - E) * 1.3
    R = paint.Regions(P, N, C, J, L)
    R.CC = CC
    return paint.paint(R, coat, aux, ao, ao_plane=m.get("ao_plane"), hero=hero)


def downsample(lin, f):
    h, w, c = lin.shape
    return lin.reshape(h // f, f, w // f, f, c).mean((1, 3))


# ----------------------------------------------------------------------------- bake cache

def dump_maps(geo, maps, L):
    """Cache one geometry's bakes (covered texels only) and landmarks for repaint.py."""
    os.makedirs(CACHE_DIR, exist_ok=True)
    mask = maps["mask"]
    np.save(os.path.join(CACHE_DIR, "%s_mask.npy" % geo), mask)
    for k in MAP_KEYS:
        np.save(os.path.join(CACHE_DIR, "%s_%s.npy" % (geo, k)), np.ascontiguousarray(maps[k][mask], np.float32))
    with open(os.path.join(CACHE_DIR, "%s_L.pkl" % geo), "wb") as fh:
        pickle.dump(L, fh)


def load_maps(geo):
    """Inverse of dump_maps: full-size (res, res, 4) arrays with zeros outside the mask."""
    mask = np.load(os.path.join(CACHE_DIR, "%s_mask.npy" % geo))
    maps = {"mask": mask}
    for k in MAP_KEYS:
        v = np.load(os.path.join(CACHE_DIR, "%s_%s.npy" % (geo, k)))
        full = np.zeros(mask.shape + (v.shape[1],), np.float32)
        full[mask] = v
        maps[k] = full
    with open(os.path.join(CACHE_DIR, "%s_L.pkl" % geo), "rb") as fh:
        L = pickle.load(fh)
    return maps, L
