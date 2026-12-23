"""Cash's chew phrases: whole recorded yowls at their native speed and pitch, with the jaw annotated.

    python -E -P assets-src/audio/phrases.py [--preview]

V1 cut each yowl into a la and a wu, put every take on one pitch, flattened its contour, glided it again in
the game and laid a synthesized wet smack on every beat (docs/CUES.md). Zuyu heard "robots choking in
water". Here each yowl stays one breath: it is cut at its onset and its fall, cleaned like the bank
(catdsp.clean), faded a few milliseconds and levelled. Nothing else: no pitch change, no time change, no
roughening.

Writes:
- public/assets/audio/phrases.mp3: the sprite (mono, 44.1 kHz, 80 kbps; the bank's sync pulse at 0.05 s),
- src/audio/samples/phrases.ts: its manifest with the jaw annotations (generated; do not edit),
- assets-src/audio/phrases.json: the same annotations, readable, one record per take.

The jaw annotation, per take, every 10 ms: how open the mouth is (0..1), from the voice's level and how
much of it sits in the open-vowel band (F1 of an "AA" at 0.7-2.5 kHz against the 150-700 Hz of a rounded
"oo"); the peaks (where the mouth opens widest) and the closures (where it shuts) are read from that curve.
Sources: captures/audio-src (fetch.py; git-ignored). Provenance: SOURCES.md and sources.json.
"""
import argparse
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build as B  # noqa: E402
import catdsp as D  # noqa: E402

HERE = B.HERE
ROOT = B.ROOT
SR = D.SR
OUT_MP3 = os.path.join(ROOT, 'public', 'assets', 'audio', 'phrases.mp3')
OUT_TS = os.path.join(ROOT, 'src', 'audio', 'samples', 'phrases.ts')
OUT_JSON = os.path.join(HERE, 'phrases.json')
PREVIEW_DIR = os.path.join(ROOT, 'captures', 'audio', 'phrases')
STEP = 0.01
# levelled so each phrase's loudest 400 ms in the phone band (the game's calibrated figure) sits here
PHONE_DB = -21.0

# (id, source, onset s, offset s, note). bsb-0903 is the bank's own source for Cash (build.py CASH_YOWLS):
# a big tom groaning at an enemy cat, indoors, close (ME66). The cut points are the bank's, with room for the
# whole onset and the fall.
TAKES = [
    ('cash.phrase.0', 'bsb-0903', 0.085, 1.495, 'long yowl, opens on a leap and falls'),
    ('cash.phrase.1', 'bsb-0903', 2.42, 3.36, 'mid yowl'),
    ('cash.phrase.2', 'bsb-0903', 6.69, 7.41, 'short yowl'),
    ('cash.phrase.3', 'bsb-0903', 8.54, 9.165, 'short yowl'),
    ('cash.phrase.4', 'bsb-0903', 10.40, 12.775, 'the longest groan, two swells'),
    ('cash.phrase.5', 'bsb-0903', 13.625, 15.28, 'long yowl'),
    ('cash.phrase.6', 'bsb-0903', 16.745, 17.61, 'mid yowl'),
]


def jaw_curve(y: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Mouth opening and lip rounding, 0..1 every STEP s. Opening: the level (0 at 30 dB under the take's loudest
    frame) times 0.35 + 0.65 x the open-vowel share (a voiced "oo" still holds the mouth a third open), smoothed over
    30 ms and scaled to peak at 1. Rounding: the level times the closed-vowel share (the "-oww")."""
    n = int(0.03 * SR)
    h = int(STEP * SR)
    frames = int(np.ceil(len(y) / h))
    win = np.hanning(n)
    f = np.fft.rfftfreq(n, 1 / SR)
    lo = (f >= 150) & (f < 700)
    hi = (f >= 700) & (f < 2500)
    lev = np.zeros(frames)
    share = np.zeros(frames)
    for k in range(frames):
        a = k * h - n // 2
        seg = np.zeros(n)
        s0, s1 = max(0, a), min(len(y), a + n)
        if s1 > s0:
            seg[s0 - a:s1 - a] = y[s0:s1]
        X = np.abs(np.fft.rfft(seg * win)) ** 2
        lev[k] = 10 * np.log10(np.mean((seg * win) ** 2) + 1e-12)
        share[k] = X[hi].sum() / (X[lo].sum() + X[hi].sum() + 1e-12)
    rel = lev - lev.max()
    lvl = np.clip((rel + 30) / 30, 0, 1) ** 1.2
    voiced = rel > -25
    if voiced.any():
        s_lo, s_hi = np.percentile(share[voiced], 10), np.percentile(share[voiced], 95)
    else:
        s_lo, s_hi = 0.0, 1.0
    vow = np.clip((share - s_lo) / max(1e-6, s_hi - s_lo), 0, 1)
    j = lvl * (0.35 + 0.65 * vow)
    j = np.convolve(j, np.ones(3) / 3, mode='same')
    r = np.convolve(lvl * (1 - vow), np.ones(5) / 5, mode='same')
    j[0] = j[-1] = r[0] = r[-1] = 0.0
    return np.clip(j / max(1e-6, j.max()), 0, 1), np.clip(r / max(1e-6, r.max()), 0, 1)


def peaks_and_closures(j: np.ndarray) -> tuple[list[int], list[int]]:
    """Peaks: local maxima over 0.45 that rise at least 0.12 over the trough before them, 120 ms apart.
    Closures: where the curve falls under 0.2 after a peak (a voiced "oo" holds about 0.3), and the end."""
    peaks: list[int] = []
    trough = 1.0
    for k in range(1, len(j) - 1):
        trough = min(trough, j[k])
        if j[k] >= 0.45 and j[k] >= j[k - 1] and j[k] > j[k + 1] and j[k] - trough >= 0.12:
            if peaks and (k - peaks[-1]) * STEP < 0.12:
                if j[k] > j[peaks[-1]]:
                    peaks[-1] = k
                continue
            peaks.append(k)
            trough = j[k]
    closures: list[int] = []
    opened = False
    for k in range(1, len(j)):
        if j[k] >= 0.4:
            opened = True
        if opened and j[k] < 0.2 <= j[k - 1]:
            closures.append(k)
            opened = False
    if not closures or closures[-1] < len(j) - 3:
        closures.append(len(j) - 1)
    return [int(p * STEP * 1000) for p in peaks], [int(c * STEP * 1000) for c in closures]


def build_takes() -> list[dict]:
    noise = B.seg('bsb-0903', 18.3, 18.65)
    takes = []
    for cid, sid, a, b, note in TAKES:
        y = D.clean(B.seg(sid, a - 0.06, b + 0.08), SR, hp_hz=110, gate_db=8, noise_from=noise)
        on = max(0, B.onset_index(y, -30.0) - int(0.012 * SR))
        off = min(len(y), B.offset_index(y, -32.0) + int(0.03 * SR))
        y = D.fade(y[on:off], SR, 0.006, 0.03)
        g = 10 ** ((PHONE_DB - phone_loudest(y)) / 20)
        g = min(g, 10 ** (-1 / 20) / (np.abs(y).max() + 1e-9))
        y = (y * g).astype(np.float32)
        j, rnd = jaw_curve(y)
        pk, cl = peaks_and_closures(j)
        f0 = B.median_f0(y, 150.0, 1200.0)
        takes.append({'id': cid, 'group': 'cash.phrase', 'y': y, 'src': sid, 'at': [round(a - 0.06 + on / SR, 3), round(a - 0.06 + off / SR, 3)],
                      'note': note, 'f0': round(f0) if np.isfinite(f0) else None, 'jaw': [round(float(v), 2) for v in j], 'round': [round(float(v), 2) for v in rnd], 'peaks': pk, 'closures': cl})
    return takes


def phone_loudest(y: np.ndarray, win: float = 0.4) -> float:
    return D.loudest_rms_db(D.phone_weight(y, SR), SR, win)


def write_ts(entries: list[dict], takes: list[dict], total: float, kbps: int) -> None:
    lines = [
        '// GENERATED by assets-src/audio/phrases.py from real recordings (see assets-src/audio/SOURCES.md). Do not edit.',
        "// Cash's chew phrases: whole yowls at their native speed and pitch, one per breath, and how his jaw moves on",
        '// each (10 ms frames: 0 shut, 1 the widest the take opens; peaks and closures in ms from the take\'s start).',
        '// Times in the sprite are seconds as encoded; the decoder\'s delay is measured from the sync pulse (src/audio/samples.ts).',
        'export interface PhraseTake {',
        '  readonly id: string',
        '  /** Start (s) in the sprite as encoded, and length (s). */',
        '  readonly start: number',
        '  readonly dur: number',
        '  readonly loudDb: number',
        '  /** Median pitch (Hz), as recorded. */',
        '  readonly f0: number',
        '  /** Source recording and where in it (s). */',
        '  readonly src: string',
        '  readonly at: readonly [number, number]',
        '  /** Mouth opening every 10 ms (0..1). */',
        '  readonly jaw: readonly number[]',
        '  /** Lip rounding every 10 ms (0..1): the closing "-oww". */',
        '  readonly round: readonly number[]',
        '  /** Widest openings and closures (ms from the take\'s start). */',
        '  readonly peaks: readonly number[]',
        '  readonly closures: readonly number[]',
        '}',
        '',
        'export const PHRASES = {',
        f"  file: '{os.path.basename(OUT_MP3)}',",
        f'  sampleRate: {SR},',
        f'  kbps: {kbps},',
        f'  seconds: {total:.3f},',
        f'  stepMs: {int(STEP * 1000)},',
        f'  marker: {{ at: {B.MARKER_AT}, hz: 2400, ms: 1.6 }},',
        '  takes: [',
    ]
    for e, t in zip(entries, takes):
        jaw = ', '.join(f'{v:g}' for v in t['jaw'])
        lines.append(f"    {{ id: '{e['id']}', start: {e['start']:.5f}, dur: {e['dur']:.5f}, loudDb: {e['loudDb']:.1f}, f0: {t['f0'] or 0}, src: '{t['src']}', at: [{t['at'][0]}, {t['at'][1]}],")
        lines.append(f"      peaks: [{', '.join(str(p) for p in t['peaks'])}], closures: [{', '.join(str(c) for c in t['closures'])}],")
        rnd = ', '.join(f'{v:g}' for v in t['round'])
        lines.append(f'      jaw: [{jaw}],')
        lines.append(f'      round: [{rnd}] }},')
    lines.append('  ] as readonly PhraseTake[],')
    lines.append('} as const')
    os.makedirs(os.path.dirname(OUT_TS), exist_ok=True)
    with open(OUT_TS, 'w', encoding='utf-8', newline='\n') as f:
        f.write('\n'.join(lines) + '\n')


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('--preview', action='store_true')
    ap.add_argument('--kbps', type=int, default=80)
    a = ap.parse_args()
    takes = build_takes()
    sprite, entries = B.assemble(takes)
    B.encode(sprite, OUT_MP3, a.kbps)
    total = len(sprite) / SR
    write_ts(entries, takes, total, a.kbps)
    with open(OUT_JSON, 'w', encoding='utf-8', newline='\n') as f:
        json.dump([{k: v for k, v in t.items() if k not in ('y', 'group')} | {'dur': round(len(t['y']) / SR, 3), 'stepMs': int(STEP * 1000)} for t in takes], f, indent=1)
        f.write('\n')
    # the decoded sprite: the sync pulse and each take's phone level as the game will play it
    out = B.subprocess.run(['ffmpeg', '-v', 'error', '-i', OUT_MP3, '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-'], capture_output=True, check=True).stdout
    dec = np.frombuffer(out, dtype='<f4')
    at, score = B.find_marker(dec)
    print(f'{len(entries)} takes, {total:.2f} s, {os.path.getsize(OUT_MP3) / 1024:.0f} KiB -> {os.path.relpath(OUT_MP3, ROOT)}; marker {at * 1000:.2f} ms ({score:.3f})')
    for e, t in zip(entries, takes):
        d = at - B.MARKER_AT
        s0 = int((e['start'] + d) * SR)
        seg = dec[s0:s0 + int(e['dur'] * SR)].astype(np.float32)
        print(f"  {e['id']:15} {e['dur']:.2f} s  f0 {t['f0']} Hz  phone(400ms) {phone_loudest(seg):.1f} dB  peaks {t['peaks']}  closures {t['closures']}")
    if a.preview:
        os.makedirs(PREVIEW_DIR, exist_ok=True)
        for t in takes:
            D.write_wav(os.path.join(PREVIEW_DIR, t['id'] + '.wav'), t['y'])


if __name__ == '__main__':
    main()
