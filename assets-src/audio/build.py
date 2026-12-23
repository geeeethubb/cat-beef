"""Build the Cat Beef voice bank: real cat recordings -> one MP3 sprite + its manifest.

    python -E -P assets-src/audio/build.py            # from the repo root
    python -E -P assets-src/audio/build.py --preview  # also write every clip as WAV to captures/audio/bank/

Inputs are the licensed recordings listed in sources.json, fetched by fetch.py into captures/audio-src/
(git-ignored). Outputs:

    public/assets/audio/cats.mp3   the sprite: a sync pulse, then every clip with silence between
    src/audio/samples/bank.ts      the manifest the game reads (clip offsets, lengths, pitch, loops)

Every clip is cut from a real recording, lightly cleaned (high-pass, soft spectral gate), pitched to its
cat's register (varispeed, so a bigger cat also gets lower formants), time-fitted where a cue needs it
(WSOLA keeps the pitch) and loudness-normalised (loudest 100 ms at -16 dBFS RMS, peaks under -1 dBFS).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import subprocess
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import catdsp as D  # noqa: E402

ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
SRC_DIR = os.path.join(ROOT, 'captures', 'audio-src')
PREVIEW_DIR = os.path.join(ROOT, 'captures', 'audio', 'bank')
OUT_MP3 = os.path.join(ROOT, 'public', 'assets', 'audio', 'cats.mp3')
OUT_TS = os.path.join(ROOT, 'src', 'audio', 'samples', 'bank.ts')
OUT_LEVELS = os.path.join(HERE, 'levels.json')
SR = D.SR
MARKER_AT = 0.05
HEAD = 0.12
GAP = 0.07
LOOP_GUARD = 0.05
TARGET_DB = -16.0

SOURCES = {s['id']: s for s in json.load(open(os.path.join(HERE, 'sources.json'), encoding='utf-8'))}
_cache: dict[str, np.ndarray] = {}


def src(sid: str) -> np.ndarray:
    """A source decoded to 44.1 kHz mono float (ffmpeg), cached."""
    if sid not in _cache:
        s = SOURCES[sid]
        path = os.path.join(SRC_DIR, s['folder'], s['file'])
        out = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-vn', '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-'],
                             capture_output=True, check=True).stdout
        _cache[sid] = np.frombuffer(out, dtype='<f4').astype(np.float32)
    return _cache[sid]


def seg(sid: str, a: float, b: float) -> np.ndarray:
    x = src(sid)
    return x[max(0, int(a * SR)):min(len(x), int(b * SR))].copy()


def median_f0(x: np.ndarray, fmin=90.0, fmax=1400.0) -> float:
    t, f0, ap = D.yin(x, SR, fmin=fmin, fmax=fmax)
    v = f0[(~np.isnan(f0)) & (ap < 0.25)]
    return float(np.median(v)) if len(v) >= 3 else float('nan')


def onset_index(x: np.ndarray, rel_db: float = -28.0) -> int:
    """First sample where the 5 ms RMS comes within `rel_db` of the clip's loudest 5 ms."""
    t, r = D.frame_rms(x, SR, win=0.005, hop=0.001)
    db = 20 * np.log10(r + 1e-9)
    k = int(np.argmax(db >= db.max() + rel_db))
    return max(0, int(t[k] * SR) - int(0.0025 * SR))


def settled_index(x: np.ndarray, start: int, fmin: float, fmax: float, max_skip: float = 0.15, span: float = 0.15,
                  fall: float = -0.8) -> int:
    """The first sample at or after `start` from which the voice's pitch holds (over the next `span` s it
    falls no more than `fall` st, as a line), at most `max_skip` s later: a yowl that leaps up into its loud
    start and slides off the leap would make a la that falls; the la opens where the pitch has settled."""
    t, c = D.pitch_contour(x, SR, fmin, fmax)
    if c is None or len(t) < 12:
        return start
    w = max(6, int(round(span / (t[1] - t[0]))))
    t0 = start / SR
    for i in range(len(t) - w):
        if t[i] < t0:
            continue
        if t[i] > t0 + max_skip:
            break
        if np.polyfit(t[i:i + w], c[i:i + w], 1)[0] * span > fall:
            return max(start, int((t[i] - 0.0125) * SR))
    return min(len(x) - 1, int((t0 + max_skip) * SR))


def offset_index(x: np.ndarray, rel_db: float = -30.0) -> int:
    t, r = D.frame_rms(x, SR, win=0.005, hop=0.001)
    db = 20 * np.log10(r + 1e-9)
    above = np.where(db >= db.max() + rel_db)[0]
    return min(len(x), int(t[above[-1]] * SR) + int(0.004 * SR)) if len(above) else len(x)


def to_pitch(x: np.ndarray, target: float | None, measured: float | None = None, limit: float = 7.0) -> tuple[np.ndarray, float]:
    """Varispeed to put the median f0 on `target` Hz. Returns the clip and the shift (semitones)."""
    if not target:
        return x, 0.0
    f = measured if measured else median_f0(x)
    if not np.isfinite(f):
        return x, 0.0
    semis = float(np.clip(12 * np.log2(target / f), -limit, limit))
    return D.pitch_shift(x, semis), semis


def soft_clip(x: np.ndarray, drive: float) -> np.ndarray:
    pk = np.abs(x).max() + 1e-9
    y = np.tanh(drive * x / pk) / np.tanh(drive)
    return (y * pk).astype(np.float32)


def growl_mod(n: int, depth: float, seed: int) -> np.ndarray:
    """The pulse envelope of a real growl (0658), as an amplitude modulator of `n` samples: what makes a yowl
    'growly' is the throat pulsing at 25-40 Hz through it."""
    g = seg('bsb-0658', 16.75, 18.45)
    g = D.clean(g, SR, hp_hz=60)
    env = np.abs(g)
    k = int(0.004 * SR)
    env = np.convolve(env, np.ones(k) / k, mode='same')
    env /= env.mean() + 1e-9
    rng = np.random.default_rng(seed)
    start = int(rng.integers(0, max(1, len(env) - n)))
    e = np.resize(env[start:], n) if len(env) - start < n else env[start:start + n]
    m = 1 - depth + depth * np.clip(e, 0, 2.2) / 1.1
    return m.astype(np.float32)


def roughen(x: np.ndarray, depth: float, drive: float, grit_db: float, seed: int) -> np.ndarray:
    y = x * growl_mod(len(x), depth, seed)
    y = soft_clip(y, drive)
    if grit_db > -60:
        g = seg('bsb-0658', 35.5, 37.5)
        g = D.clean(g, SR, hp_hz=250, lp_hz=3500)
        g = np.resize(g, len(x))
        env = D.frame_rms(x, SR, 0.02, 0.005)
        e = np.interp(np.arange(len(x)) / SR, env[0], env[1])
        e /= e.max() + 1e-9
        gr = g / (np.sqrt(np.mean(g ** 2)) + 1e-9) * np.sqrt(np.mean(y ** 2)) * 10 ** (grit_db / 20)
        y = y + gr * e
    return y.astype(np.float32)


def crossfade_loop(x: np.ndarray, xf: float) -> np.ndarray:
    """A seamless loop body of len(x) - xf seconds: the head is blended with what follows the end (equal power)."""
    X = int(xf * SR)
    L = len(x) - X
    b = x[:L].copy()
    th = np.linspace(0, np.pi / 2, X)
    b[:X] = x[:X] * np.sin(th) + x[L:L + X] * np.cos(th)
    return b


def _band_spectrum(x: np.ndarray, lo: float = 200.0, hi: float = 6000.0) -> np.ndarray:
    """Mean log magnitude spectrum (dB, 1024-point Hann frames, `lo`-`hi` Hz) of a stretch."""
    n = 1024
    S = np.abs(D.stft(x.astype(np.float32), n, 256))
    f = np.fft.rfftfreq(n, 1 / SR)
    return 20 * np.log10(S[:, (f >= lo) & (f <= hi)].mean(axis=0) + 1e-9)


def matched_loop(x: np.ndarray, xf: float, shrink: float = 0.08, min_len: float = 1.2) -> np.ndarray:
    """crossfade_loop over the first len(x) - k samples, k up to `shrink` s (the loop kept at least `min_len` s),
    choosing the cut whose crossfade joins the most alike: the head and what follows the end compared by their
    band spectra and level."""
    X = int(xf * SR)
    head = _band_spectrum(x[:X])
    best, best_k = np.inf, 0
    room = max(0, min(int(shrink * SR), len(x) - X - int(min_len * SR)))
    for k in range(0, room + 1, int(0.002 * SR)):
        L = len(x) - k - X
        tail = _band_spectrum(x[L:L + X])
        d = float(np.mean(np.abs(tail - head)))
        if d < best:
            best, best_k = d, k
    return crossfade_loop(x[:len(x) - best_k], xf)


def assert_continuous(cid: str, y: np.ndarray, cyclic: bool) -> None:
    """A held voice never drops out: no stretch over 50 ms of 20 ms phone-band frames more than 15 dB under
    the clip's median (a loop is checked round its wrap). The build stops on a clip that does."""
    holes = D.level_holes(D.phone_frames(y, SR, cyclic=cyclic), cyclic=cyclic)
    if holes:
        raise SystemExit(f'{cid} drops out: ' + ', '.join(f'{a:.3f} s + {L * 1000:.0f} ms ({d:.0f} dB under)' for a, L, d in holes))


def spit_from(h: np.ndarray, seed: int, length=0.2) -> np.ndarray:
    """A spit: the loud middle of a real hiss under a hard attack (2 ms) and a fast decay, with a lip 'puh'."""
    rng = np.random.default_rng(seed)
    a = int(len(h) * 0.35)
    y = h[a:a + int(length * SR)].copy()
    t = np.arange(len(y)) / SR
    env = np.minimum(1, t / 0.002) * np.exp(-np.maximum(0, t - 0.018) / 0.05)
    y = y * env
    n = int(0.008 * SR)
    puh = rng.standard_normal(n) * np.exp(-np.arange(n) / (0.0018 * SR))
    S = np.fft.rfft(puh)
    f = np.fft.rfftfreq(n, 1 / SR)
    S *= np.exp(-((f - 1400) / 900) ** 2)
    puh = np.fft.irfft(S, n)
    puh *= 0.9 * np.abs(y).max() / (np.abs(puh).max() + 1e-9)
    y[:n] += puh
    return y.astype(np.float32)


# ── the recipe ────────────────────────────────────────────────────────────────

# Cash's yowls (bsb-0903: a big tom groaning at an enemy cat; indoor, ME66): onset, offset (s)
CASH_YOWLS = [(0.085, 1.495), (2.42, 3.36), (6.69, 7.41), (8.54, 9.165), (10.40, 12.775), (13.625, 15.28), (16.745, 17.61)]
CASH_F0 = 330.0  # Hz: lower than the recording (~350-415 Hz), and well under Mango
# Mango's meows (bsb-1889..1902, one studio cat, KM184): onset, offset (s)
# (each from the meow's voiced start: 1898, 1900, 1901 at 4 s and 1890 open with a quiet breath or a
# fragment and a gap, which would put a hole in a la and a delay before Mango's hurt)
MANGO_MEOWS = [('bsb-1891', 0.185, 1.43), ('bsb-1893', 0.87, 2.06), ('bsb-1898', 0.69, 1.35), ('bsb-1900', 0.58, 1.525),
               ('bsb-1901', 0.875, 2.01), ('bsb-1901', 4.20, 5.425), ('bsb-1902', 0.51, 1.48), ('bsb-1890', 0.93, 1.965)]
MANGO_F0 = 520.0
SYL_LEN = 0.46  # long enough for a syllable chopped by the tell (durMs clamps at 450 ms)
MANGO_SYL_LEN = 0.40
# the part of a syllable clip a chew beat plays (110-250 ms at rates up to ~1.3): its level is set there
HEAD_PLAYED = ('head', 0.3)
TAIL_PLAYED = ('tail', 0.3)
# Mango's held growl (bsb-0658). The loops: the steady middle of five long growls (s), each inside the growl's
# plateau (no 20 ms frame more than 10 dB under its median in the phone band before the crossfade).
GROWL_LOOPS = [(0.30, 1.80), (5.50, 7.30), (10.97, 12.50), (20.48, 21.97), (35.25, 36.90)]
# ...and the onsets: growls that start hard in the band a phone plays (s, each with its start inside). The second
# was 14.7-16.0 s, a growl with next to nothing under 250 Hz (70-350 Hz 14 dB under its phone band, where the
# others sit 5-7 dB under): lifted to the others' weight it carried its breath's low thump (holds 8.6 dB lighter
# after the handoff than at 0.15 s, over 48 holds; 6.5 dB with this one).
GROWL_ONSETS = [(10.95, 12.7), (44.85, 46.3), (41.7, 43.1), (48.7, 50.1)]
GROWL_LOOP_XF = 0.2
# Phone-band RMS (dBFS) of every growl take: a loop over all of it, an onset over its body after the lifted
# bite and before its fade (GROWL_ON_BODY, s: where the loop takes over in the game, 0.26-0.36 s).
GROWL_PHONE_DB = -21.0
GROWL_ON_BODY = (0.2, 0.36)
# ...and their low end (70-350 Hz, the weight headphones and laptops carry), shelved (catdsp.level_low) to sit this
# far under the phone band over the same part. Levelled on the phone band alone, the deep loops (1, 3, 4) carried
# 8 dB more low end than the phone band and the onsets 5-15 dB less: a hold turned heavier 0.3 s in, at the handoff
# (+5.9 dB median, +14.6 dB worst over 48 holds), and some presses were heavier than others.
GROWL_LOW_UNDER = 6.5
# ...and their peaks as the game plays them (catdsp.GROWL_CHAIN: the 1.5 kHz lift raises a growl's throat pulses),
# trimmed (catdsp.trim_peaks) to this far over the phone band (dB): a loop at most 14.2 dB, -6.8 dBFS at its
# level, which the hold's swell, gain, pan and the master bring to -8.9 dBFS, under the master limiter's -8 dBFS
# (it had peaked at -2.7 dBFS, compressing the whole mix by itself). An onset plays without the swell: 15.6 dB.
GROWL_CREST = {'loop': 14.2, 'on': 15.6}
# The sleeper's purr loop (bsb-0436, s): a stretch whose breath turns are short (the old one held a 55 ms turn).
PURR_LOOP = (5.30, 9.15)
# The gloat's purrs (bsb-0436, start s; GLOAT_LEN s each) and their phone-band level after the fade-in.
GLOAT_PURRS = (2.4, 5.15, 7.75)
GLOAT_LEN = 1.75
GLOAT_PHONE_DB = -26.5


def build_clips() -> list[dict]:
    clips: list[dict] = []

    def add(cid: str, y: np.ndarray, group: str, **meta):
        y = D.fade(y, SR, meta.pop('fin', 0.003), meta.pop('fout', 0.012))
        level_on = meta.pop('level_on', None)
        phone_on = meta.pop('phone_on', None)
        if meta.pop('norm', True):
            target = meta.pop('target', TARGET_DB)
            if phone_on is not None:
                # levelled on the band a phone plays (RMS over [a, b) s; b None: to the end), peaks under -1 dBFS
                a, b = phone_on
                part = y[int(a * SR):(int(b * SR) if b is not None else len(y))]
                g = 10 ** ((target - D.phone_rms_db(part, SR)) / 20)
                y = (y * min(g, 10 ** (-1 / 20) / (np.abs(y).max() + 1e-9))).astype(np.float32)
            elif level_on is None:
                y = D.normalize_loud(y, SR, target)
            else:
                # levelled on the part the game plays (a la's head, a wu's tail), peaks still under -1 dBFS
                end, sec = level_on
                part = y[:int(sec * SR)] if end == 'head' else y[-int(sec * SR):]
                g = 10 ** ((target - D.loudest_rms_db(part, SR)) / 20)
                y = (y * min(g, 10 ** (-1 / 20) / (np.abs(y).max() + 1e-9))).astype(np.float32)
        if meta.get('loop'):
            assert_continuous(cid, y, cyclic=True)
        clips.append({'id': cid, 'group': group, 'y': y.astype(np.float32), **meta})

    # Cash: la = the onset of each yowl (the mouth opening: "mrrAA"), wu = its end (closing: "-ooww").
    noise_0903 = seg('bsb-0903', 18.3, 18.65)
    for k, (a, b) in enumerate(CASH_YOWLS):
        y = D.clean(seg('bsb-0903', a - 0.06, b + 0.08), SR, hp_hz=110, gate_db=8, noise_from=noise_0903)
        f = median_f0(y)
        y, semis = to_pitch(y, CASH_F0, f)
        # a yowl's own slow contour (a quick rise into the loud start, then a long fall) would make every
        # la and wu cut from it fall: hold it on its pitch, keeping the wobble, and let the game draw the la's
        # rise and the wu's fall over it (ARTIC in src/audio/synth/sampled.ts)
        y = D.flatten_pitch(y, SR, 180.0, 900.0)
        on, off = onset_index(y), offset_index(y)
        # the la bites: it starts 12 ms before the yowl is within 10 dB of full voice (a chew syllable is
        # 110-250 ms long, so the slow "mrr" swell of a yowl's first 100 ms would leave it half-voiced)
        on = max(on, onset_index(y, -10.0) - int(0.012 * SR))
        on = settled_index(y, on, 180.0, 900.0)
        # the wu ends where the yowl is still voiced (within 12 dB of full voice) plus 40 ms of its fall: a
        # chew syllable is the last 110-250 ms of it, and a long decay there would leave the wu a breath
        off = min(off, offset_index(y, -12.0) + int(0.04 * SR))
        n = int(SYL_LEN * SR)
        la = y[on:on + n]
        wu = y[max(on, off - n):off + int(0.01 * SR)]
        meta = {'f0': CASH_F0, 'shift': round(semis, 2), 'src': 'bsb-0903'}
        add(f'cash.la.{k}', la, 'cash.la', level_on=HEAD_PLAYED, **meta)
        add(f'cash.wu.{k}', wu, 'cash.wu', fin=0.006, level_on=TAIL_PLAYED, **meta)
        # hot: the same throat pulsing like a growl through the yowl, driven harder ("rougher")
        add(f'cash.la.hot.{k}', roughen(la, 0.55, 2.2, -15, 100 + k), 'cash.la.hot', level_on=HEAD_PLAYED, **meta)
        add(f'cash.wu.hot.{k}', roughen(wu, 0.55, 2.2, -15, 200 + k), 'cash.wu.hot', fin=0.006, level_on=TAIL_PLAYED, **meta)

    # Mango: the studio cat's meows, pitched down to a young tom.
    for k, (sid, a, b) in enumerate(MANGO_MEOWS):
        y = D.clean(seg(sid, a - 0.05, b + 0.08), SR, hp_hz=140, gate_db=8)
        f = median_f0(y)
        y, semis = to_pitch(y, MANGO_F0, f)
        # the syllables from the meow held on its pitch (as Cash's); the hurt keeps the meow's own contour
        yf = D.flatten_pitch(y, SR, 250.0, 1400.0)
        on, off = onset_index(yf), offset_index(yf)
        on_la = settled_index(yf, max(on, onset_index(yf, -10.0) - int(0.012 * SR)), 250.0, 1400.0)
        off = min(off, offset_index(yf, -12.0) + int(0.04 * SR))
        n = int(MANGO_SYL_LEN * SR)
        meta = {'f0': MANGO_F0, 'shift': round(semis, 2), 'src': sid}
        add(f'mango.la.{k}', yf[on_la:on_la + n], 'mango.la', level_on=HEAD_PLAYED, **meta)
        add(f'mango.wu.{k}', yf[max(on, off - n):off + int(0.01 * SR)], 'mango.wu', fin=0.006, level_on=TAIL_PLAYED, **meta)
        # hurt: the whole meow squeezed to 0.42 s (WSOLA keeps the pitch) and roughened at the onset: "mrrRAW"
        if k < 6:
            on, off = onset_index(y), min(offset_index(y), offset_index(y, -12.0) + int(0.04 * SR))
            whole = y[on:off + int(0.01 * SR)]
            sq = D.wsola(whole, SR, 0.42 / (len(whole) / SR))
            r = roughen(sq, 0.6, 2.4, -14, 300 + k)
            w = np.clip(1 - np.arange(len(sq)) / (0.16 * SR), 0, 1)
            hurt = r * w + soft_clip(sq, 1.8) * (1 - w)
            add(f'mango.hurt.{k}', hurt, 'mango.hurt', fout=0.03, **meta)

    # Mango's growl (0658, a studio growl; the "hold to growl"): onsets that bite, and long seamless loops.
    # The onsets are the growls that start hard in the band a phone plays (above 350 Hz they reach full
    # voice within 0.25 s); the loops are the steady middles of long growls. Both are levelled on the band a
    # phone plays (GROWL_PHONE_DB: an onset on its body after the bite, a loop over all of it), so the loop
    # that takes over from an onset carries its level on; the game's envelope then swells the hold.
    noise_0658 = seg('bsb-0658', 26.6, 27.6)
    rms = lambda a: float(np.sqrt(np.mean(a ** 2)) + 1e-9)  # noqa: E731
    for k, (a, b) in enumerate(GROWL_ONSETS):
        y = D.clean(seg('bsb-0658', a, b), SR, hp_hz=70, gate_db=8, noise_from=noise_0658)
        on = onset_index(y, -24)
        # the press bites: start 20 ms before the growl's 20 ms level is within 8 dB of full voice
        t20, r20 = D.frame_rms(y[on:on + int(0.6 * SR)], SR, 0.02, 0.002)
        d20 = 20 * np.log10(r20 + 1e-9)
        o2 = on + max(0, int(t20[int(np.argmax(d20 >= d20.max() - 8.0))] * SR) - int(0.02 * SR))
        # its low end shelved to the phone band's level over the body (GROWL_LOW_UNDER), as every loop's
        y, low = D.level_low(y, SR, (o2 + int(GROWL_ON_BODY[0] * SR), o2 + int(GROWL_ON_BODY[1] * SR)), GROWL_LOW_UNDER, lift_db=9.0)
        print(f'  mango.growl.on.{k}: low end {low:+.1f} dB')
        g = y[o2:o2 + int(0.42 * SR)].copy()
        # ...and on a phone: lift a soft first 100 ms (as heard above 350 Hz) up to the growl's body, so
        # every take answers the press as the synthesized growl did (at most +12 dB, gone by 200 ms). Only the
        # band above 350 Hz is lifted: the bite's low end lifted with it set the onsets' full-band peak.
        pw = D.phone_weight(y, SR)[o2:o2 + len(g)]
        lift = float(np.clip(rms(pw[int(0.1 * SR):]) / rms(pw[:int(0.06 * SR)]), 1.0, 4.0))
        t = np.arange(len(g)) / SR
        g = (g - pw + pw * np.interp(t, [0.0, 0.1, 0.2], [lift, lift, 1.0])).astype(np.float32)
        g, cut = D.trim_peaks(g, SR, (int(GROWL_ON_BODY[0] * SR), int(GROWL_ON_BODY[1] * SR)), GROWL_CREST['on'], False)
        print(f'  mango.growl.on.{k}: peaks {cut:+.1f} dB')
        # its body up to where the loop takes over (0.26-0.36 s in the game) sets its level
        add(f'mango.growl.on.{k}', g, 'mango.growl.on', fout=0.06, phone_on=GROWL_ON_BODY, target=GROWL_PHONE_DB)
        # short frustrated growls (bap blocked): the same hard starts, a quick swell and cut-off
        if k < 4:
            gr = y[o2:o2 + int(0.55 * SR)].copy()
            t = np.arange(len(gr)) / SR
            gr = gr * np.clip(t / 0.03, 0, 1) * np.clip((0.55 - t) / 0.18, 0, 1)
            add(f'mango.grumble.{k}', gr, 'mango.grumble')
    # The loops: only continuously voiced audio. Each stretch lies inside one growl's plateau, clear of its
    # attack and of its decay into the room (the old cuts ran on past a growl's end, into the spectral gate's
    # near-silence: holes of 79-235 ms inside three of the five loops). add() checks every loop round its wrap.
    for k, (a, b) in enumerate(GROWL_LOOPS):
        # cleaned with some context on each side, so the gate's frames at the cut are the voice's own
        y = D.clean(seg('bsb-0658', a - 0.3, b + 0.3), SR, hp_hz=70, gate_db=8, noise_from=noise_0658)
        body = y[int(0.3 * SR):len(y) - int(0.3 * SR)]
        # a held growl holds: its slow breath swells (7-13 dB over 200 ms in these takes) evened out round the
        # loop, its throat pulsing kept, so no stretch of a hold sags wherever the loop starts
        # Its low end is shelved to the phone band's level (GROWL_LOW_UNDER; circular, so the seam stays whole)
        # before the evening and trimmed after it (the evening lifts the deep moments, low end and all).
        loop, low = D.level_low(matched_loop(body, GROWL_LOOP_XF), SR, (0, None), GROWL_LOW_UNDER)
        trims = []
        for _ in range(3):
            loop = D.level_slow(loop, SR)
            loop, trim = D.level_low(loop, SR, (0, None), GROWL_LOW_UNDER, cut_db=6.0, lift_db=6.0)
            trims.append(trim)
        loop, cut = D.trim_peaks(loop, SR, (0, None), GROWL_CREST['loop'], True)
        print(f'  mango.growl.loop.{k}: low end {low:+.1f} dB, then ' + ', '.join(f'{t:+.1f}' for t in trims) + f'; peaks {cut:+.1f} dB')
        add(f'mango.growl.loop.{k}', loop, 'mango.growl.loop', fin=0, fout=0, loop=True, phone_on=(0.0, None), target=GROWL_PHONE_DB,
            src='bsb-0658')

    # Cash's grumbles (guard up, the small "mrr" reaction): the big tom's low growl-moan (1887, 1886), lower.
    for k, (sid, a, b) in enumerate([('bsb-1887', 0.25, 0.85), ('bsb-1887', 1.6, 2.2), ('bsb-1887', 3.0, 3.6), ('bsb-1886', 0.2, 0.8)]):
        y = D.clean(seg(sid, a, b), SR, hp_hz=60, gate_db=8)
        y = D.pitch_shift(y, -2)
        t = np.arange(len(y)) / SR
        L = len(y) / SR
        y = y * np.clip(t / 0.025, 0, 1) * np.clip((L - t) / 0.2, 0, 1)
        add(f'cash.grumble.{k}', y, 'cash.grumble')

    # Hisses (1881-1883: the studio cat; "cat roar" on the site, a hiss by ear and by spectrum) and spits.
    hisses = [('bsb-1881', 0.0, 1.0), ('bsb-1882', 0.0, 0.88), ('bsb-1883', 0.0, 0.86)]
    for k, (sid, a, b) in enumerate(hisses):
        h = D.clean(seg(sid, a, b), SR, hp_hz=300, gate_db=6)
        on = onset_index(h, -30)
        h = h[on:]
        # a hiss is felt from its first instant: start inside the swell, not on its 60 ms ramp
        st = int(0.05 * SR)
        hh = h[st:]
        t = np.arange(len(hh)) / SR
        L = len(hh) / SR
        hh = hh * np.clip(t / 0.012, 0, 1) * np.clip((L - t) / 0.12, 0, 1)
        add(f'hiss.{k}', hh, 'hiss')
        add(f'spit.{k}', spit_from(h, 400 + k), 'spit', target=-14.0)
    zh = D.clean(seg('commons-zabuhailo-hiss', 1.25, 2.1), SR, hp_hz=300, gate_db=6)
    add('spit.3', spit_from(zh, 404), 'spit', target=-14.0)

    # Cash's small reactions: real chirps (1894, 1895) pitched down to Cash; 'mek' squeaks; 'mrr' trills.
    chirps = [('bsb-1894', 0.02, 0.28), ('bsb-1894', 0.33, 0.55), ('bsb-1894', 1.15, 1.38), ('bsb-1894', 1.45, 1.76)]
    for k, (sid, a, b) in enumerate(chirps):
        y = D.clean(seg(sid, a, b), SR, hp_hz=140, gate_db=8)
        add(f'cash.mrrp.{k}', D.pitch_shift(y, -5), 'cash.mrrp', fout=0.02)
        add(f'mango.mrrp.{k}', D.pitch_shift(y, -2), 'mango.mrrp', fout=0.02)
    for k, (sid, a, b, sh) in enumerate([('bsb-1902', 0.25, 0.44, -6), ('bsb-1894', 1.15, 1.3, -4), ('bsb-1901', 6.97, 7.13, -3)]):
        y = D.clean(seg(sid, a, b), SR, hp_hz=140, gate_db=8)
        add(f'cash.mek.{k}', D.pitch_shift(y, sh), 'cash.mek', fout=0.015)
    for k, (sid, a, b) in enumerate([('bsb-1890', 0.02, 0.6), ('bsb-1893', 0.12, 0.75), ('bsb-1896', 0.05, 0.6), ('bsb-1901', 6.55, 7.15)]):
        y = D.clean(seg(sid, a, b), SR, hp_hz=120, gate_db=8)
        add(f'cash.mrr.{k}', D.pitch_shift(y, -5), 'cash.mrr', fout=0.05)

    # Cash's big reaction (the finisher, the KO launch): the squall of the night fight (0817), a real
    # yowl breaking into the fight scream.
    noise_0817 = seg('bsb-0817', 6.0, 8.5)
    for k, (a, b) in enumerate([(0.62, 1.22), (1.22, 1.8), (1.86, 2.44), (2.78, 3.38)]):
        y = D.clean(seg('bsb-0817', a, b), SR, hp_hz=150, gate_db=6, noise_from=noise_0817)
        add(f'cash.squall.{k}', y, 'cash.squall', fin=0.004, fout=0.06)

    # The crowd: chirps, trills and mews of several cats (the studio cat's short calls, a Siamese, two
    # pleading house cats), each spectator a different voice.
    crowd = [('bsb-1902', 5.2, 5.5), ('bsb-1902', 6.8, 7.03), ('bsb-1902', 9.92, 10.18), ('bsb-1902', 8.12, 8.32),
             ('bsb-1889', 0.0, 0.42), ('bsb-1895', 0.0, 0.86), ('commons-siamese-meow', 0.0, 1.05),
             ('commons-pleading-meow', 0.25, 1.65), ('commons-notrip', 0.4, 1.45), ('commons-notrip', 2.55, 3.55)]
    for k, (sid, a, b) in enumerate(crowd):
        y = D.clean(seg(sid, a, b), SR, hp_hz=150, gate_db=8)
        on, off = onset_index(y, -30), offset_index(y, -34)
        y = y[on:off]
        if len(y) / SR > 0.7:
            y = D.wsola(y, SR, 0.62 / (len(y) / SR))
        add(f'crowd.{k}', y, 'crowd', fout=0.04)

    # Purrs (0436: an 8-month-old tom, studio, dry): a seamless loop for the sleeper, a swell for the gloat.
    p = D.clean(seg('bsb-0436', 0.2, 10.0), SR, hp_hz=35, lp_hz=9000, gate_db=6)
    pa, pb = PURR_LOOP[0] - 0.2, PURR_LOOP[1] - 0.2
    add('purr.loop.0', crossfade_loop(p[int(pa * SR):int(pb * SR)], 0.3), 'purr.loop', fin=0, fout=0, loop=True, target=-18.0)
    # The gloat (Mango's purr over the win): three stretches of the purr, each its breath evened out (its turns
    # sat 10-20 dB under the purr, so on a phone the old swells were heard for 0.1-0.35 s of the 1.7 s), its
    # rumble shelved 6 dB down and levelled on the band a phone plays, past the fanfare's tail.
    for k, a in enumerate(GLOAT_PURRS):
        y = p[int((a - 0.2) * SR):int((a - 0.2 + GLOAT_LEN) * SR)].astype(np.float32)
        y = D.level_slow(D.low_shelf(y, SR, -6.0, 200, 350), SR, win=0.1, strength=0.92, limit_db=12.0)
        t = np.arange(len(y)) / SR
        y = y * np.clip(t / 0.08, 0, 1) * np.clip((GLOAT_LEN - t) / 0.4, 0, 1)
        add(f'purr.{k}', y, 'purr', phone_on=(0.08, GLOAT_LEN - 0.4), target=GLOAT_PHONE_DB)
    return clips


# ── sprite + manifest ─────────────────────────────────────────────────────────

def assemble(clips: list[dict]) -> tuple[np.ndarray, list[dict]]:
    parts = [np.zeros(int(HEAD * SR), np.float32)]
    m = D.marker(SR)
    parts[0][int(MARKER_AT * SR):int(MARKER_AT * SR) + len(m)] = m
    pos = len(parts[0])
    out = []
    for c in clips:
        body = c['y']
        y, lead = body, 0
        if c.get('loop'):
            # A loop body is written between guards: its own tail before it and its own head after it, so the
            # codec's smearing at the edges falls in the guards, and a loop window a few samples off (decoder
            # delay measured to a fraction of a sample, resampling) still joins seamlessly.
            lead = int(LOOP_GUARD * SR)
            y = D.fade(np.concatenate([body[-lead:], body, body[:lead]]), SR, 0.004, 0.004)
        out.append({'id': c['id'], 'group': c['group'], 'start': (pos + lead) / SR, 'dur': len(body) / SR,
                    'peakDb': float(20 * np.log10(np.abs(body).max() + 1e-9)), 'loudDb': D.loudest_rms_db(body, SR),
                    **({'f0': c['f0']} if 'f0' in c else {}), **({'loop': True} if c.get('loop') else {}), 'src': c.get('src')})
        g = np.zeros(int(GAP * SR), np.float32)
        parts += [y, g]
        pos += len(y) + len(g)
    return np.concatenate(parts), out


def encode(x: np.ndarray, path: str, kbps: int) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame',
                    '-b:a', f'{kbps}k', '-ar', str(SR), '-ac', '1', '-map_metadata', '-1', '-id3v2_version', '0', '-write_xing', '1', path],
                   input=x.astype('<f4').tobytes(), check=True)


def write_manifest(entries: list[dict], file: str, total: float, kbps: int) -> None:
    groups: dict[str, list[int]] = {}
    for i, e in enumerate(entries):
        groups.setdefault(e['group'], []).append(i)
    lines = [
        '// GENERATED by assets-src/audio/build.py from real recordings (see assets-src/audio/SOURCES.md). Do not edit.',
        '// The voice bank: one MP3 sprite and where each clip sits in it. Times are seconds from the start of the sprite',
        '// as encoded; the decoder\'s delay is measured from the sync pulse at `marker.at` (src/audio/samples.ts).',
        'export interface BankClip {',
        '  readonly id: string',
        '  /** Start (s) in the sprite as encoded. */',
        '  readonly start: number',
        '  readonly dur: number',
        '  /** Median pitch after processing (Hz), for pitched groups. */',
        '  readonly f0?: number',
        '  /** Seamless loop body: loop the whole clip. */',
        '  readonly loop?: boolean',
        '  readonly loudDb: number',
        '}',
        '',
        'export const BANK = {',
        f"  file: '{file}',",
        f'  sampleRate: {SR},',
        f'  kbps: {kbps},',
        f'  seconds: {total:.3f},',
        '  /** The sync pulse: a Hann-windowed 2.4 kHz tone, 1.6 ms long, peak 0.5, at `at` seconds. */',
        f'  marker: {{ at: {MARKER_AT}, hz: 2400, ms: 1.6 }},',
        '  clips: [',
    ]
    for e in entries:
        extra = (f", f0: {e['f0']:.0f}" if 'f0' in e else '') + (', loop: true' if e.get('loop') else '')
        lines.append(f"    {{ id: '{e['id']}', start: {e['start']:.5f}, dur: {e['dur']:.5f}, loudDb: {e['loudDb']:.1f}{extra} }},")
    lines.append('  ] as readonly BankClip[],')
    lines.append('  /** Clip indices by group. */')
    lines.append('  groups: {')
    for g, idx in groups.items():
        lines.append(f"    '{g}': [{', '.join(str(i) for i in idx)}],")
    lines.append('  } as Readonly<Record<string, readonly number[]>>,')
    lines.append('} as const')
    os.makedirs(os.path.dirname(OUT_TS), exist_ok=True)
    with open(OUT_TS, 'w', encoding='utf-8', newline='\n') as f:
        f.write('\n'.join(lines) + '\n')


def find_marker(x: np.ndarray) -> tuple[float, float]:
    """Where the sync pulse came out of the decoder (s, to a fraction of a sample) and how well it matched:
    the same search the game makes (src/audio/samples.ts findMarker)."""
    w = D.marker(SR).astype(np.float64)
    seg_ = x[:int((HEAD - 0.002) * SR)].astype(np.float64)
    c = np.correlate(seg_, w, mode='valid')
    k = int(np.argmax(c))
    frac = 0.0
    if 0 < k < len(c) - 1:
        den = c[k - 1] - 2 * c[k] + c[k + 1]
        if den < 0:
            frac = 0.5 * (c[k - 1] - c[k + 1]) / den
    score = float(c[k] / np.sqrt(np.sum(w * w) * max(1e-12, float(np.sum(seg_[k:k + len(w)] ** 2)))))
    return (k + frac) / SR, score


# The clips whose decoded levels the tests read (tests/audio-loops.test.ts): every loop, the growl's onsets and the
# gloat's purrs.
LEVEL_GROUPS = ('mango.growl.on', 'purr')


def write_levels(entries: list[dict], kbps: int) -> None:
    """Decode the sprite as written, as a player's decoder will, and measure the held voices there: every loop
    must still be continuous after the codec (the build stops otherwise), and each one's phone-band frames
    (and the growl onsets') go to levels.json with the sprite's SHA-256, so a test can check them against this
    very file."""
    out = subprocess.run(['ffmpeg', '-v', 'error', '-i', OUT_MP3, '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-'], capture_output=True, check=True).stdout
    x = np.frombuffer(out, dtype='<f4').astype(np.float32)
    at, score = find_marker(x)
    if score < 0.5:
        raise SystemExit(f'sync pulse not found in the decoded sprite (score {score:.2f})')
    delay = at - MARKER_AT
    lines = []
    for e in entries:
        if not (e.get('loop') or e['group'] in LEVEL_GROUPS):
            continue
        i0 = int(round((e['start'] + delay) * SR))
        y = x[i0:i0 + int(round(e['dur'] * SR))]
        loop = bool(e.get('loop'))
        db = D.phone_frames(y, SR, cyclic=loop)
        if loop:
            holes = D.level_holes(db, cyclic=True)
            if holes:
                raise SystemExit(f"{e['id']} drops out after the codec: {holes}")
        # a growl take's peak as the game plays it (catdsp.GROWL_CHAIN; a loop round its wrap)
        peak = ''
        if e['group'].startswith('mango.growl.'):
            peak = f', "chainPeakDb": {20 * np.log10(np.abs(D.through_chain(y, SR, loop)).max() + 1e-12):.2f}'
        lines.append(f'  "{e["id"]}": {{"dur": {e["dur"]:.5f}, "loop": {"true" if loop else "false"}{peak}, "db": [{", ".join(f"{v:.1f}" for v in db)}]}}')
    data = open(OUT_MP3, 'rb').read()
    head = {
        'note': 'GENERATED by assets-src/audio/build.py: the phone-band level of the held voices as decoded from the sprite, '
                'and the growl takes\' peaks through the game\'s chain (tests/audio-loops.test.ts). Do not edit.',
        'sprite': {'file': os.path.basename(OUT_MP3), 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest(), 'kbps': kbps},
        'sampleRate': SR,
        'decoderDelayMs': round(delay * 1000, 4),
        'frames': {'win': int(round(SR * D.FRAME_WIN)), 'hop': int(round(SR * D.FRAME_HOP)), 'unit': 'samples at sampleRate',
                   'band': '2nd-order Butterworth high-pass at 350 Hz', 'loops': 'measured round the wrap'},
        'chain': [list(f) for f in D.GROWL_CHAIN],
    }
    body = ',\n'.join(f' {json.dumps(k)}: {json.dumps(v)}' for k, v in head.items())
    with open(OUT_LEVELS, 'w', encoding='utf-8', newline='\n') as f:
        f.write('{\n' + body + ',\n "clips": {\n' + ',\n'.join(lines) + '\n }\n}\n')


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('--preview', action='store_true')
    ap.add_argument('--kbps', type=int, default=80)
    a = ap.parse_args()
    clips = build_clips()
    sprite, entries = assemble(clips)
    encode(sprite, OUT_MP3, a.kbps)
    total = len(sprite) / SR
    write_manifest(entries, os.path.basename(OUT_MP3), total, a.kbps)
    write_levels(entries, a.kbps)
    if a.preview:
        os.makedirs(PREVIEW_DIR, exist_ok=True)
        for c in clips:
            D.write_wav(os.path.join(PREVIEW_DIR, c['id'] + '.wav'), c['y'])
        D.write_wav(os.path.join(PREVIEW_DIR, '_sprite.wav'), sprite)
        json.dump([{k: v for k, v in e.items()} for e in entries], open(os.path.join(PREVIEW_DIR, '_entries.json'), 'w'), indent=1)
    size = os.path.getsize(OUT_MP3)
    by = {}
    for e in entries:
        by.setdefault(e['group'], [0, 0.0])
        by[e['group']][0] += 1
        by[e['group']][1] += e['dur']
    print(f'{len(entries)} clips, {total:.1f} s, {size / 1024:.0f} KiB at {a.kbps} kbps -> {os.path.relpath(OUT_MP3, ROOT)}')
    for g, (n, s) in by.items():
        print(f'  {g:20} {n:2d} clips {s:5.2f} s')


if __name__ == '__main__':
    main()
