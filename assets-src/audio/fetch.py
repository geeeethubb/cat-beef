"""Fetch the licensed cat recordings the voice bank is built from (sources.json) into captures/audio-src/.

    python -E -P assets-src/audio/fetch.py           # download what is missing, check what is there
    python -E -P assets-src/audio/fetch.py --check   # no network: check sizes and SHA-256 only

Every source goes into its own folder and is checked against the size and SHA-256 recorded in
sources.json before build.py may read it; a file that does not match is reported, never replaced.
Downloads are data: nothing in captures/audio-src/ is ever run or imported. The requests carry the generic
User-Agent 'sound-fetch/1.0' (no project name) and the sound's public page as Referer, nothing else.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import time
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
SRC_DIR = os.path.join(ROOT, 'captures', 'audio-src')
# A generic client name: requests name no project. (The 24 downloads of 2026-12-22 sent 'cat-beef-tools/1.0';
# SOURCES.md keeps that note.)
UA = 'sound-fetch/1.0'


def sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for block in iter(lambda: f.read(1 << 16), b''):
            h.update(block)
    return h.hexdigest()


def get(url: str, referer: str) -> bytes:
    for attempt in range(5):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA, 'Referer': referer})
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code != 429:
                raise
            time.sleep(15 * (attempt + 1))
    raise RuntimeError(f'{url}: still rate-limited after 5 tries')


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--check', action='store_true', help='no network: only check the files that are there')
    a = ap.parse_args()
    sys.stdout.reconfigure(encoding='utf-8')
    sources = json.load(open(os.path.join(HERE, 'sources.json'), encoding='utf-8'))
    bad = 0
    for s in sources:
        folder = os.path.join(SRC_DIR, s['folder'])
        path = os.path.join(folder, s['file'])
        if not os.path.exists(path):
            if a.check:
                print(f'missing   {s["id"]}')
                bad += 1
                continue
            os.makedirs(folder, exist_ok=True)
            data = get(s['url'], s['page'])
            tmp = path + '.part'
            with open(tmp, 'wb') as f:
                f.write(data)
            if len(data) != s['bytes'] or sha256(tmp) != s['sha256']:
                print(f'MISMATCH  {s["id"]}: got {len(data)} bytes, kept as {os.path.relpath(tmp, ROOT)}')
                bad += 1
                continue
            os.replace(tmp, path)
            print(f'fetched   {s["id"]} ({len(data)} bytes)')
            time.sleep(1.5)
            continue
        if os.path.getsize(path) != s['bytes'] or sha256(path) != s['sha256']:
            print(f'MISMATCH  {s["id"]}: {os.path.relpath(path, ROOT)} is not the recorded file')
            bad += 1
        else:
            print(f'ok        {s["id"]}')
    print(f'{len(sources) - bad} of {len(sources)} sources in place')
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main())
