"""Regenerate HEAD_PROXY (src/render/cat/headProxy.ts) from the shipped hero GLBs. Python 3 + numpy, no Blender.

    python assets-src/cats/head_proxy.py [--src public/assets/cats] [--write] [--check]

For each of mango.glb and cash.glb: the body vertices whose strongest skin weight is the head, jaw, ear_L or ear_R
bone, in millimetres in that bone's local frame at the bind pose (the contract bones are identity-rest, so that is the
bind position minus the bone's rest position), reduced by farthest-point sampling to 120 head, 14 jaw and 8 points
per ear. (The first proxies were sampled at the fight stance; on the old GLBs this script lands within about 4 mm of
them, the size of the neck-blended vertices' stance offset.) --write replaces the HEAD_PROXY literal in headProxy.ts; --check compares the current literal with the GLBs
(the mean and largest distance from each new point to the nearest old one, per bone) and changes nothing.
"""
import json
import os
import re
import struct
import sys

import numpy as np

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
TS = os.path.join(REPO, "src", "render", "cat", "headProxy.ts")
COUNTS = (("head", 120), ("jaw", 14), ("ear_L", 8), ("ear_R", 8))
_CT = {5126: np.float32, 5125: np.uint32, 5123: np.uint16, 5121: np.uint8}
_NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def read_glb(path):
    with open(path, "rb") as fh:
        data = fh.read()
    jlen = struct.unpack_from("<I", data, 12)[0]
    j = json.loads(data[20:20 + jlen])
    off = 20 + jlen
    blen = struct.unpack_from("<I", data, off)[0]
    return j, data[off + 8:off + 8 + blen]


def accessor(j, b, ai):
    a = j["accessors"][ai]
    dt = np.dtype(_CT[a["componentType"]])
    nc = _NC[a["type"]]
    bv = j["bufferViews"][a["bufferView"]]
    off = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    stride = bv.get("byteStride", 0) or dt.itemsize * nc
    raw = np.frombuffer(b, np.uint8, count=stride * a["count"], offset=off).reshape(a["count"], stride)
    out = raw[:, :dt.itemsize * nc].copy().view(dt).reshape(a["count"], nc).astype(np.float64)
    if a.get("normalized"):
        out /= float(np.iinfo(dt).max)
    return out


def bone_points(path, contract):
    """{bone: (n, 3) bone-local positions in mm} for the four head bones."""
    j, b = read_glb(path)
    rest = {bn["name"]: np.array(bn["pos"], np.float64) for bn in contract["bones"]}
    node = next(n for n in j["nodes"] if "mesh" in n and "skin" in n and j["meshes"][n["mesh"]]["name"] == "body_geo")
    joints = [j["nodes"][i]["name"] for i in j["skins"][node["skin"]]["joints"]]
    prim = j["meshes"][node["mesh"]]["primitives"][0]
    P = accessor(j, b, prim["attributes"]["POSITION"])
    JI = accessor(j, b, prim["attributes"]["JOINTS_0"]).astype(np.int64)
    W = accessor(j, b, prim["attributes"]["WEIGHTS_0"])
    k = W.argmax(1)
    top = JI[np.arange(len(P)), k]
    wtop = W[np.arange(len(P)), k]
    out = {}
    for name, _ in COUNTS:
        bi = joints.index(name)
        sel = (top == bi) & (wtop > 0.0)
        Q = np.unique(np.round((P[sel] - rest[name]) * 1e5) / 1e5, axis=0)   # welded (UV seams duplicate vertices)
        out[name] = Q * 1000.0
    return out


def fps(Q, n):
    """Farthest-point sampling, deterministic: starts at the point farthest from the centroid."""
    if len(Q) <= n:
        return Q
    pick = [int(np.argmax(np.linalg.norm(Q - Q.mean(0), axis=1)))]
    d = np.linalg.norm(Q - Q[pick[0]], axis=1)
    for _ in range(n - 1):
        i = int(np.argmax(d))
        pick.append(i)
        d = np.minimum(d, np.linalg.norm(Q - Q[i], axis=1))
    return Q[pick]


def proxy(path, contract):
    pts = bone_points(path, contract)
    return {name: fps(pts[name], n) for name, n in COUNTS}


def ts_literal(proxies):
    lines = ["export const HEAD_PROXY: Readonly<Record<'mango' | 'cash', HeadProxy>> = {"]
    for cat in ("mango", "cash"):
        lines.append("  %s: {" % cat)
        for name, _ in COUNTS:
            vals = [str(int(round(v))) + "" for v in proxies[cat][name].ravel()]
            vals = ["0" if v == "-0" else v for v in vals]
            key = name if "_" not in name else name
            lines.append("    %s: [" % key)
            row = "     "
            for v in vals:
                piece = " " + v + ","
                if len(row) + len(piece) > 116:
                    lines.append(row)
                    row = "     "
                row += piece
            lines.append(row)
            lines.append("    ],")
        lines.append("  },")
    lines.append("}")
    return "\n".join(lines)


def current(ts_text):
    """Parse the HEAD_PROXY literal back into arrays (mm)."""
    out = {}
    for cat in ("mango", "cash"):
        blk = re.search(r"\n  %s: \{(.*?)\n  \}," % cat, ts_text, re.S).group(1)
        out[cat] = {}
        for name, _ in COUNTS:
            m = re.search(r"\n    %s: \[(.*?)\]," % name, blk, re.S)
            vals = [float(v) for v in re.findall(r"-?\d+", m.group(1))]
            out[cat][name] = np.array(vals).reshape(-1, 3)
    return out


def main():
    args = sys.argv[1:]
    src = os.path.join(REPO, "public", "assets", "cats")
    if "--src" in args:
        src = args[args.index("--src") + 1]
    with open(os.path.join(REPO, "assets-src", "cat_contract.json"), "r", encoding="utf-8") as fh:
        contract = json.load(fh)
    new = {cat: proxy(os.path.join(src, cat + ".glb"), contract) for cat in ("mango", "cash")}
    with open(TS, "r", encoding="utf-8") as fh:
        text = fh.read()
    old = current(text)
    for cat in ("mango", "cash"):
        for name, _ in COUNTS:
            a, b = new[cat][name], old[cat][name]
            d = np.linalg.norm(a[:, None, :] - b[None, :, :], axis=2).min(1)
            print("%-5s %-5s new %3d old %3d  nearest old: mean %.1f mm, max %.1f mm" % (cat, name, len(a), len(b), d.mean(), d.max()))
    if "--write" in args and "--check" not in args:
        lit = ts_literal(new)
        text2 = re.sub(r"export const HEAD_PROXY: .*?\n\}\n", lambda _: lit + "\n", text, count=1, flags=re.S)
        with open(TS, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(text2)
        print("wrote", TS)


if __name__ == "__main__":
    main()
