"""Repaint cat coats from cached bakes, without Blender (paint iteration in seconds, not minutes).

    blender -b ... -P assets-src/cats/build.py -- --only base,mango,cash --dump_maps   # once: caches the bakes
    python assets-src/cats/repaint.py mango [sleeper ...] [--out DIR] [--glb] [--fast]

Runs catlib.coatpaint.paint_atlas (the build's own painter) on assets-src/cats/_build/cache/ and
writes coat_<name>.jpg to --out (default assets-src/cats/_build/repaint/). --glb also copies the
runtime cat folder there with the new coats embedded in mango.glb / cash.glb / cat_base.glb (sleeper), so the cat lab can
show it with &src=/assets-src/cats/_build/repaint/. --fast paints at 1x instead of 2x. Pillow
encodes the JPEGs, so they are not byte-identical to a build's (Blender's encoder); a real build is
still what ships. Needs Python 3 with numpy and Pillow.
"""
import json
import os
import shutil
import struct
import sys
import time

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402

from catlib import coatpaint, contract, paint  # noqa: E402

GEO = {"mango": "base", "cash": "cash", "sleeper": "base", "brownTabby": "base", "black": "base", "calico": "base",
       "grey": "base"}
SIZE = {"mango": 1024, "cash": 1024}
# hero-profile builds (build.py --profile hero) cache mango under its own geometry; the coat sizes come from the
# shipped coats.json (1536 for the heroes and 512 for the cat_base coats by default), these only when it is missing
HERO_GEO = {"mango": "mango", "cash": "cash"}
HERO_SIZE = 1536
BASE_HERO_SIZE = 512
GLB = {"mango": "mango.glb", "cash": "cash.glb", "sleeper": "cat_base.glb"}


def glb_profile(name):
    """'hero' or 'classic' from a shipped GLB's asset extras (cb_profile), None for builds that predate it."""
    path = os.path.join(contract.PUBLIC_DIR, name)
    if not os.path.exists(path):
        return None
    with open(path, "rb") as fh:
        head = fh.read(20)
        jlen = struct.unpack_from("<I", head, 12)[0]
        doc = json.loads(fh.read(jlen))
    return doc.get("asset", {}).get("extras", {}).get("cb_profile")


def hero_cache(coat):
    """True when this coat is painted on a hero-profile mesh (the shipped GLB says so, or, for builds before the
    cb_profile extra, the cached hero atlas is 2048)."""
    glb = GLB.get(coat, "cat_base.glb")
    prof = glb_profile(glb)
    if prof is not None:
        return prof == "hero"
    geo = HERO_GEO.get(coat)
    if geo is None:
        return False
    path = os.path.join(coatpaint.CACHE_DIR, "%s_mask.npy" % geo)
    return os.path.exists(path) and np.load(path, mmap_mode="r").shape[0] >= HERO_SIZE


def coat_size(coat, hero):
    """The shipped size of the coat (coats.json, written by the build: --hero_res / --base_res), else the defaults."""
    path = os.path.join(contract.PUBLIC_DIR, "coats.json")
    if os.path.exists(path):
        with open(path, encoding="utf-8") as fh:
            size = json.load(fh).get("coats", {}).get(coat, {}).get("size")
        if size:
            return int(size)
    if hero:
        return HERO_SIZE if coat in HERO_GEO else BASE_HERO_SIZE
    return SIZE.get(coat, 512)


def paint_coat(coat, maps, L, J, ss, hero=False):
    size = coat_size(coat, hero)
    bake_res = maps["mask"].shape[0]
    stride = max(1, bake_res // (size * ss)) if bake_res >= size * ss else 1
    lin = coatpaint.paint_atlas(maps, J, L, coat, stride=stride, hero=hero)
    if size < lin.shape[0]:
        lin = coatpaint.downsample(lin, lin.shape[0] // size)
    return paint.to_srgb8(lin)


def save_jpg(rgb8, path, quality):
    # bake arrays have row 0 at the bottom (Blender); image files have row 0 at the top
    Image.fromarray(np.ascontiguousarray(rgb8[::-1])).save(path, quality=quality, subsampling=0)


def patch_glb(src, dst, jpg_bytes):
    """Copy a GLB, replacing the image used by the 'fur' material with `jpg_bytes`."""
    with open(src, "rb") as fh:
        data = fh.read()
    magic, ver, _ = struct.unpack_from("<4sII", data, 0)
    assert magic == b"glTF" and ver == 2
    jlen, jtype = struct.unpack_from("<II", data, 12)
    doc = json.loads(data[20:20 + jlen])
    off = 20 + jlen
    blen, btype = struct.unpack_from("<II", data, off)
    binc = data[off + 8:off + 8 + blen]
    fur = next(m for m in doc["materials"] if m["name"] == "fur")
    img_i = doc["textures"][fur["pbrMetallicRoughness"]["baseColorTexture"]["index"]]["source"]
    bv_img = doc["images"][img_i]["bufferView"]
    out = bytearray()
    for i, bv in enumerate(doc["bufferViews"]):
        chunk = jpg_bytes if i == bv_img else binc[bv.get("byteOffset", 0):bv.get("byteOffset", 0) + bv["byteLength"]]
        while len(out) % 4:
            out.append(0)
        bv["byteOffset"] = len(out)
        bv["byteLength"] = len(chunk)
        out += chunk
    while len(out) % 4:
        out.append(0)
    doc["buffers"][0]["byteLength"] = len(out)
    js = json.dumps(doc, separators=(",", ":")).encode()
    js += b" " * ((4 - len(js) % 4) % 4)
    total = 12 + 8 + len(js) + 8 + len(out)
    with open(dst, "wb") as fh:
        fh.write(struct.pack("<4sII", b"glTF", 2, total))
        fh.write(struct.pack("<II", len(js), 0x4E4F534A))
        fh.write(js)
        fh.write(struct.pack("<II", len(out), 0x004E4942))
        fh.write(out)


def main():
    args = sys.argv[1:]
    coats = [a for a in args if not a.startswith("--") and a in GEO]
    out = os.path.join(contract.BUILD_DIR, "repaint")
    if "--out" in args:
        out = args[args.index("--out") + 1]
    ss = 1 if "--fast" in args else 2
    os.makedirs(out, exist_ok=True)
    J = contract.authoring_joints()   # V3: the V2 authoring frame (headset.py)
    cache = {}
    jpgs = {}
    for coat in coats:
        hero = hero_cache(coat)
        geo = HERO_GEO.get(coat, GEO[coat]) if hero else GEO[coat]
        if geo not in cache:
            t0 = time.perf_counter()
            cache[geo] = coatpaint.load_maps(geo)
            print("[repaint] loaded %s bakes %.1fs" % (geo, time.perf_counter() - t0))
        maps, L = cache[geo]
        t0 = time.perf_counter()
        rgb8 = paint_coat(coat, maps, L, J, ss, hero=hero)
        path = os.path.join(out, "coat_%s.jpg" % coat)
        size = coat_size(coat, hero)
        save_jpg(rgb8, path, 86 if size >= 2048 else (90 if size >= 1024 else 88))
        jpgs[coat] = path
        print("[repaint] %-10s %.1fs -> %s" % (coat, time.perf_counter() - t0, path))
    if "--glb" in args:
        pub = contract.PUBLIC_DIR
        for f in os.listdir(pub):
            if f.endswith((".glb", ".json")) or (f.startswith("coat_") and f[5:-4] not in jpgs):
                shutil.copyfile(os.path.join(pub, f), os.path.join(out, f))
        for coat, path in jpgs.items():
            if coat in GLB:
                with open(path, "rb") as fh:
                    patch_glb(os.path.join(pub, GLB[coat]), os.path.join(out, GLB[coat]), fh.read())
                print("[repaint] patched", GLB[coat])


if __name__ == "__main__":
    main()
