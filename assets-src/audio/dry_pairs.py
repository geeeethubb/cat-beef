"""Cash's phrases dry and as the game has them, loudness-matched, for the audition lab and the measurements.

    python -E -P assets-src/audio/dry_pairs.py

V3 pass 3: "Compare dry, uncut feline vocal to current voice at matching loudness." For each of the seven takes
(phrases.py TAKES), the dry clip is the source recording itself around the take (0.25 s before its cut, 0.45 s
after: the yowl's own onset and its whole decay into the room tone), with nothing done to it; the game clip is the
take as phrases.mp3 holds it (cut, cleaned by catdsp.clean, faded, levelled, MP3 80 kbps), decoded. Both are
matched in EBU R128 integrated loudness (ffmpeg ebur128: the louder turned down to the quieter, none turned up) and
written under opaque names, with a key for the lab's reveal, into captures/audition/dry/ (git-ignored):

- pairs.json: per take, its two clip files in a shuffled order (nothing in it says which is which),
- key.json: which file is dry, the loudness of each and the gain applied, and the measurements,
- metrics.txt: the same measurements, readable.

Measured per take, after the match (both at 44.1 kHz mono):
- spectrum: game minus dry, voiced frames only (within 30 dB of the loudest), in octave bands,
- room tone: the quietest tenth of each clip's 20 ms frames against its loudest 400 ms (the game clip, cut at the
  yowl's own onset and fall, has none: its quietest tenth is the voice's own quietest moments),
- the cut: where the game take starts and ends in the dry recording (cross-correlation), how much of the dry clip's
  energy lies outside it, how loud the dry voice still is at the game's end and how long until it falls to the room
  tone (within 3 dB of its quietest tenth).

Sources: captures/audio-src (fetch.py; git-ignored). Lab: lab/audition.html, "Dry take or game voice".
"""
import json
import os
import random
import re
import subprocess
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build as B  # noqa: E402
from phrases import TAKES  # noqa: E402

SR = B.SR
ROOT = B.ROOT
OUT = os.path.join(ROOT, 'captures', 'audition', 'dry')
MP3 = os.path.join(ROOT, 'public', 'assets', 'audio', 'phrases.mp3')
MANIFEST = os.path.join(ROOT, 'src', 'audio', 'samples', 'phrases.ts')
PRE, POST = 0.25, 0.45
BANDS = [125, 250, 500, 1000, 2000, 4000, 8000, 16000]


def decode(path: str) -> np.ndarray:
    out = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-vn', '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-'], capture_output=True, check=True).stdout
    return np.frombuffer(out, dtype='<f4').astype(np.float64)


def write_wav(path: str, y: np.ndarray) -> None:
    pcm = (np.clip(y, -1, 1) * 32767).astype('<i2').tobytes()
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(SR), '-ac', '1', '-i', '-', path], input=pcm, check=True)


def r128(path: str) -> tuple[float, float]:
    """Integrated loudness (LUFS) and true peak (dBTP) by ffmpeg's ebur128."""
    err = subprocess.run(['ffmpeg', '-v', 'info', '-nostats', '-i', path, '-af', 'ebur128=peak=true', '-f', 'null', '-'], capture_output=True, text=True).stderr
    summary = err[err.rfind('Summary:'):]
    i = float(re.search(r'I:\s+(-?[\d.]+) LUFS', summary).group(1))
    tp = float(re.search(r'Peak:\s+(-?[\d.inf]+) dBFS', summary).group(1))
    return i, tp


def frames(y: np.ndarray, win: float = 0.02, hop: float = 0.005) -> np.ndarray:
    w, h = int(SR * win), int(SR * hop)
    n = max(1, 1 + (len(y) - w) // h)
    return np.array([np.sqrt(np.mean(y[k * h:k * h + w] ** 2) + 1e-12) for k in range(n)])


def db(x: float) -> float:
    return float(20 * np.log10(x + 1e-12))


def loudest(y: np.ndarray, win: float = 0.4) -> float:
    w = int(SR * win)
    if len(y) <= w:
        return db(np.sqrt(np.mean(y ** 2)))
    c = np.concatenate([[0], np.cumsum(y ** 2)])
    return db(np.sqrt(np.max(c[w:] - c[:-w]) / w))


def bands(y: np.ndarray) -> np.ndarray:
    """Power per octave band (dB) over the voiced frames (within 30 dB of the loudest)."""
    n, hop = 2048, 512
    win = np.hanning(n)
    fr = [y[k:k + n] * win for k in range(0, len(y) - n, hop)]
    if not fr:
        return np.full(len(BANDS), -120.0)
    P = np.abs(np.fft.rfft(np.array(fr), axis=1)) ** 2
    e = P.sum(axis=1)
    P = P[e > e.max() * 10 ** (-30 / 10)]
    f = np.fft.rfftfreq(n, 1 / SR)
    out = []
    for c in BANDS:
        m = (f >= c / np.sqrt(2)) & (f < c * np.sqrt(2))
        out.append(10 * np.log10(P[:, m].sum(axis=1).mean() + 1e-20))
    return np.array(out)


def takes_manifest() -> list[tuple[float, float]]:
    txt = open(MANIFEST, encoding='utf-8').read()
    return [(float(a), float(b)) for a, b in re.findall(r"id: 'cash\.phrase\.\d+', start: ([\d.]+), dur: ([\d.]+)", txt)]


def main() -> None:
    os.makedirs(OUT, exist_ok=True)
    sprite = decode(MP3)
    regions = takes_manifest()
    rng = random.Random()
    pairs, key, lines = [], [], []
    for i, (cid, sid, a, b, note) in enumerate(TAKES):
        dry = B.seg(sid, max(0.0, a - PRE), b + POST).astype(np.float64)
        s0, d0 = regions[i]
        game = sprite[int(s0 * SR):int((s0 + d0) * SR)].copy()
        # where the game take sits in the dry clip (cross-correlation of the envelopes, 1 ms steps)
        h = SR // 1000
        ed = np.convolve(np.abs(dry), np.ones(h) / h, 'same')[::h]
        eg = np.convolve(np.abs(game), np.ones(h) / h, 'same')[::h]
        xc = np.correlate(ed - ed.mean(), eg - eg.mean(), 'valid')
        off_ms = int(np.argmax(xc))
        g_on, g_off = off_ms / 1000, off_ms / 1000 + len(game) / SR
        # loudness match: write both, measure, turn the louder down
        names = {k: f'{rng.getrandbits(32):08x}.wav' for k in ('dry', 'game')}
        raw = {'dry': dry, 'game': game}
        lufs, tp, gain = {}, {}, {}
        for k in ('dry', 'game'):
            write_wav(os.path.join(OUT, names[k]), raw[k])
            lufs[k], tp[k] = r128(os.path.join(OUT, names[k]))
        target = min(lufs.values())
        for k in ('dry', 'game'):
            gain[k] = target - lufs[k]
            y = raw[k] * 10 ** (gain[k] / 20)
            raw[k] = y
            write_wav(os.path.join(OUT, names[k]), y)
            lufs[k], tp[k] = r128(os.path.join(OUT, names[k]))
        yd, yg = raw['dry'], raw['game']
        spec = (bands(yg) - bands(yd)).round(1).tolist()
        fd, fg = frames(yd), frames(yg)
        room_d = db(np.quantile(fd, 0.1)) - loudest(yd)
        room_g = db(np.quantile(fg, 0.1)) - loudest(yg)
        # energy of the dry clip outside the game's span, and how long the dry voice goes on after the game's end
        a_i, b_i = int(g_on * SR), int(g_off * SR)
        tot = np.sum(yd ** 2)
        before = db(np.sqrt(np.sum(yd[:a_i] ** 2) / tot)) if a_i > 0 else -120.0
        after = db(np.sqrt(np.sum(yd[b_i:] ** 2) / tot)) if b_i < len(yd) else -120.0
        # the dry voice after the game's end: how long until it first falls to the room tone (within 3 dB of the
        # quietest tenth of its frames), and how loud it is there (dB against its loudest 20 ms)
        room_lvl = np.quantile(fd, 0.1)
        tail = fd[min(len(fd) - 1, int(g_off * 200)):]
        quiet = np.nonzero(tail <= room_lvl * 10 ** (3 / 20))[0]
        tail_ms = int(quiet[0] * 5) if len(quiet) else int(len(tail) * 5)
        at_end = round(db(tail[0]) - db(fd.max()), 1)
        rec = {
            'take': i, 'id': cid, 'note': note, 'files': names, 'lufs': {k: round(v, 1) for k, v in lufs.items()},
            'truePeakDb': {k: round(v, 1) for k, v in tp.items()}, 'gainDb': {k: round(v, 1) for k, v in gain.items()},
            'gameInDryMs': [off_ms, int(g_off * 1000)], 'dryMs': int(len(yd) / SR * 1000), 'gameMs': int(len(yg) / SR * 1000),
            'bandsHz': BANDS, 'gameMinusDryDb': spec, 'roomToneDb': {'dry': round(room_d, 1), 'game': round(room_g, 1)},
            'dryEnergyOutsideDb': {'before': round(before, 1), 'after': round(after, 1)}, 'dryToRoomToneAfterGameEndMs': tail_ms, 'dryAtGameEndDb': at_end,
        }
        key.append(rec)
        order = ['dry', 'game']
        rng.shuffle(order)
        pairs.append({'take': i, 'note': note, 'clips': [names[k] for k in order]})
        lines.append(f"{cid} ({note}): {rec['lufs']} LUFS after match, true peak {rec['truePeakDb']} dBTP")
        lines.append(f"  game take at {off_ms}-{int(g_off * 1000)} ms of the {rec['dryMs']} ms dry clip; dry energy outside it: before {before:.1f} dB, after {after:.1f} dB of the total; at the game's end the dry voice is {at_end} dB under its loudest and reaches the room tone {tail_ms} ms later")
        lines.append(f"  room tone (quietest tenth vs loudest 400 ms): dry {room_d:.1f} dB, game {room_g:.1f} dB")
        lines.append('  game minus dry by octave (dB): ' + ', '.join(f'{c}: {v:+.1f}' for c, v in zip(BANDS, spec)))
    made = __import__('datetime').datetime.now().isoformat(timespec='seconds')
    json.dump({'made': made, 'pairs': pairs}, open(os.path.join(OUT, 'pairs.json'), 'w'), indent=1)
    json.dump({'made': made, 'takes': key}, open(os.path.join(OUT, 'key.json'), 'w'), indent=1)
    open(os.path.join(OUT, 'metrics.txt'), 'w').write('\n'.join(lines) + '\n')
    print('\n'.join(lines))


if __name__ == '__main__':
    main()
