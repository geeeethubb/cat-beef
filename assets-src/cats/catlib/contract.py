"""Loads assets-src/cat_contract.json and src/render/layout.json; coordinate helpers.

Contract / glTF model space: metres, +X = cat's left, +Y up, +Z forward.
Blender space: the cat faces -Y, Z up.  Blender (x, y, z) = glTF (x, -z, y).
"""
import json
import os

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
CATS_SRC = os.path.dirname(HERE)                       # assets-src/cats
REPO = os.path.dirname(os.path.dirname(CATS_SRC))      # repo root
CONTRACT_PATH = os.path.join(REPO, "assets-src", "cat_contract.json")
LAYOUT_PATH = os.path.join(REPO, "src", "render", "layout.json")
# CATBEEF_CATS_BUILD / CATBEEF_CATS_OUT redirect a build (working files / GLBs and coats) for experiments
BUILD_DIR = os.environ.get("CATBEEF_CATS_BUILD") or os.path.join(CATS_SRC, "_build")
PUBLIC_DIR = os.environ.get("CATBEEF_CATS_OUT") or os.path.join(REPO, "public", "assets", "cats")


def load_contract():
    with open(CONTRACT_PATH, "r", encoding="utf-8") as fh:
        return json.load(fh)


def load_layout():
    with open(LAYOUT_PATH, "r", encoding="utf-8") as fh:
        return json.load(fh)


def joints(contract=None):
    c = contract or load_contract()
    return {b["name"]: np.array(b["pos"], np.float64) for b in c["bones"]}


def authoring_joints():
    """The joints on the V2 authoring frame that the anatomy, the parts, the painter and the rig work in: the
    contract's shipped (V3) rest positions taken back through the head set (headset.py, build.py)."""
    from . import headset
    return joints(headset.authoring_contract(load_contract()))


def gl_to_bl(p):
    p = np.asarray(p, np.float64)
    if p.ndim == 1:
        return np.array([p[0], -p[2], p[1]])
    return np.stack([p[:, 0], -p[:, 2], p[:, 1]], 1)


def bl_to_gl(p):
    p = np.asarray(p, np.float64)
    if p.ndim == 1:
        return np.array([p[0], p[2], -p[1]])
    return np.stack([p[:, 0], p[:, 2], -p[:, 1]], 1)


def mirror(p):
    p = np.array(p, np.float64)
    p[0] = -p[0]
    return p
