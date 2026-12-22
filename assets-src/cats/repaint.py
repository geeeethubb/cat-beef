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
# hero-profile builds (build.py --profile hero) cache mango under its own geometry and paint the heroes at 2048
HERO_GEO = {"mango": "mango", "cash": "cash"}
HERO_SIZE = 2048


def hero_cache(coat):
    """True when the cached bakes for this coat come from a hero-profile build (2048 hero atlas)."""
    geo = HERO_GEO.get(coat)
    if geo is None:
        return False
    path = os.path.join(coatpaint.CACHE_DIR, "%s_mask.npy" % geo)
    return os.path.exists(path) and np.load(path, mmap_mode="r").shape[0] >= HERO_SIZE
GLB = {"mango": "mango.glb", "cash": "cash.glb", "sleeper": "cat_base.glb"}


def paint_coat(coat, maps, L, J, ss, hero=False):
    size = HERO_SIZE if hero else SIZE.get(coat, 512)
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
    J = contract.joints()
    cache = {}
    jpgs = {}
    for coat in coats:
        hero = hero_cache(coat)
        geo = HERO_GEO[coat] if hero else GEO[coat]
        if geo not in cache:
            t0 = time.perf_counter()
            cache[geo] = coatpaint.load_maps(geo)
            print("[repaint] loaded %s bakes %.1fs" % (geo, time.perf_counter() - t0))
        maps, L = cache[geo]
        t0 = time.perf_counter()
        rgb8 = paint_coat(coat, maps, L, J, ss, hero=hero)
        path = os.path.join(out, "coat_%s.jpg" % coat)
        save_jpg(rgb8, path, 86 if hero else (90 if SIZE.get(coat, 512) >= 1024 else 88))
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
