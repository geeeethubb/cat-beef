"""DSP helpers for the Cat Beef voice bank (numpy only; no scipy).

Everything here runs offline in the asset build (build.py): reading the licensed recordings, light
clean-up, pitch tracking, time stretching (WSOLA), band-limited pitch shifting, loudness measurement and
the sprite with its sync marker. The game never runs this code; it plays the encoded sprite.
"""
from __future__ import annotations

import struct
import wave

import numpy as np

SR = 44100


# ── I/O ───────────────────────────────────────────────────────────────────────

def read_wav(path: str) -> tuple[np.ndarray, int]:
    """Mono float32 in [-1, 1] and the sample rate (16/24/32-bit PCM)."""
    with wave.open(path, 'rb') as w:
        sr, n, ch, sw = w.getframerate(), w.getnframes(), w.getnchannels(), w.getsampwidth()
        raw = w.readframes(n)
    if sw == 2:
        x = np.frombuffer(raw, dtype='<i2').astype(np.float32) / 32768.0
    elif sw == 3:
        b = np.frombuffer(raw, dtype=np.uint8).reshape(-1, 3)
        v = (b[:, 0].astype(np.int32) | (b[:, 1].astype(np.int32) << 8) | (b[:, 2].astype(np.int32) << 16))
        v = np.where(v >= 1 << 23, v - (1 << 24), v)
        x = v.astype(np.float32) / float(1 << 23)
    elif sw == 4:
        x = np.frombuffer(raw, dtype='<i4').astype(np.float32) / 2147483648.0
    else:
        raise ValueError(f'unsupported sample width {sw}')
    return x.reshape(-1, ch).mean(axis=1).astype(np.float32), sr


def write_wav(path: str, x: np.ndarray, sr: int = SR) -> None:
    """16-bit mono PCM with TPDF dither."""
    rng = np.random.default_rng(1)
    d = (rng.random(len(x)) - rng.random(len(x))) / 32768.0
    v = np.clip(np.round((np.asarray(x, dtype=np.float64) + d) * 32767.0), -32768, 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(v.tobytes())


# ── resampling ────────────────────────────────────────────────────────────────

def resample_fft(x: np.ndarray, n_out: int) -> np.ndarray:
    """Band-limited resampling of a whole clip to `n_out` samples (zero-padded FFT, edges padded)."""
    n = len(x)
    if n_out == n:
        return x.astype(np.float32).copy()
    pad = 2048
    xp = np.concatenate([np.zeros(pad, np.float32), x.astype(np.float32), np.zeros(pad, np.float32)])
    N = len(xp)
    M = int(round(N * n_out / n))
    X = np.fft.rfft(xp)
    Y = np.zeros(M // 2 + 1, dtype=np.complex128)
    k = min(len(X), len(Y))
    Y[:k] = X[:k]
    # gentle roll-off over the top 6 % of the kept band (no brick-wall ringing)
    ro = max(8, k // 16)
    Y[k - ro:k] *= 0.5 * (1 + np.cos(np.linspace(0, np.pi, ro)))
    y = np.fft.irfft(Y, M) * (M / N)
    p2 = int(round(pad * n_out / n))
    return y[p2:p2 + n_out].astype(np.float32)


def to_rate(x: np.ndarray, sr_in: int, sr_out: int = SR) -> np.ndarray:
    if sr_in == sr_out:
        return x.astype(np.float32)
    return resample_fft(x, int(round(len(x) * sr_out / sr_in)))


def pitch_shift(x: np.ndarray, semis: float) -> np.ndarray:
    """Varispeed pitch shift (pitch and formants move together, length changes by 1/ratio)."""
    r = 2 ** (semis / 12)
    return resample_fft(x, max(1, int(round(len(x) / r))))


def vary_speed(x: np.ndarray, sr: int, t: np.ndarray, semis: np.ndarray) -> np.ndarray:
    """Time-varying varispeed: at input time t[k] the clip plays `semis[k]` semitones higher (pitch and
    formants together, as pitch_shift). Read through a 4x band-limited oversampling."""
    r = 2 ** (np.interp(np.arange(len(x)) / sr, t, semis) / 12)
    # output time of every input sample, then the input position of every output sample
    tout = np.concatenate([[0.0], np.cumsum(1.0 / r[:-1])])
    pos = np.interp(np.arange(int(tout[-1])), tout, np.arange(len(x), dtype=np.float64))
    up = resample_fft(x, len(x) * 4)
    return np.interp(pos * 4, np.arange(len(up)), up).astype(np.float32)


def pitch_contour(x: np.ndarray, sr: int, fmin: float, fmax: float, hop: float = 0.004) -> tuple[np.ndarray, np.ndarray | None]:
    """The voice's pitch (semitones from its median) at every YIN frame: outliers median-filtered, then
    unwrapped (a jump of more than 6 st between neighbouring voiced frames is the tracker changing octave,
    not the cat), unvoiced frames bridged. None when too little of it is voiced."""
    t, f0, ap = yin(x, sr, fmin=fmin, fmax=fmax, win=0.025, hop=hop)
    ok = (~np.isnan(f0)) & (ap < 0.3)
    if ok.sum() < 8:
        return t, None
    s = 12 * np.log2(f0[ok])
    k = 2
    sp = np.pad(s, k, mode='edge')
    s = np.median(np.stack([sp[i:i + len(s)] for i in range(2 * k + 1)]), axis=0)
    s[1:] -= np.cumsum(12 * np.round(np.diff(s) / 12))
    return t, np.interp(t, t[ok], s) - float(np.median(s))


def flatten_pitch(x: np.ndarray, sr: int, fmin: float = 150.0, fmax: float = 1200.0, smooth: float = 0.08,
                  limit: float = 6.0) -> np.ndarray:
    """Pull a voice's slow pitch movement onto its median pitch (time-varying varispeed), keeping the fast
    wobble (vibrato, jitter, the throat's roughness): the contour smoothed over `smooth` s is removed. The
    game then draws the syllable's own contour over it (src/audio/synth/sampled.ts ARTIC)."""
    t, c = pitch_contour(x, sr, fmin, fmax)
    if c is None:
        return x.astype(np.float32).copy()
    k = max(1, int(round(smooth / (t[1] - t[0] if len(t) > 1 else 0.004))))
    cp = np.pad(c, k, mode='edge')
    trend = np.convolve(cp, np.ones(2 * k + 1) / (2 * k + 1), mode='same')[k:k + len(c)]
    return vary_speed(x, sr, t, np.clip(-trend, -limit, limit))


# ── STFT helpers ──────────────────────────────────────────────────────────────

def stft(x: np.ndarray, n: int = 1024, hop: int = 256) -> np.ndarray:
    w = np.hanning(n).astype(np.float32)
    xp = np.concatenate([np.zeros(n, np.float32), x, np.zeros(n, np.float32)])
    frames = 1 + (len(xp) - n) // hop
    idx = np.arange(n)[None, :] + hop * np.arange(frames)[:, None]
    return np.fft.rfft(xp[idx] * w, axis=1)


def istft(S: np.ndarray, length: int, n: int = 1024, hop: int = 256) -> np.ndarray:
    w = np.hanning(n).astype(np.float32)
    frames = S.shape[0]
    out = np.zeros(n + hop * (frames - 1), np.float64)
    norm = np.zeros_like(out)
    y = np.fft.irfft(S, n, axis=1)
    for i in range(frames):
        out[i * hop:i * hop + n] += y[i] * w
        norm[i * hop:i * hop + n] += w * w
    out /= np.maximum(norm, 1e-6)
    return out[n:n + length].astype(np.float32)


def clean(x: np.ndarray, sr: int, hp_hz: float = 90.0, lp_hz: float = 14000.0, gate_db: float = 10.0,
          floor_db: float = -14.0, noise_from: np.ndarray | None = None) -> np.ndarray:
    """Light clean-up: high-pass, low-pass and a soft spectral gate.

    The noise profile is the 20th-percentile magnitude per bin over the clip (or over `noise_from`, a
    stretch of room tone). Bins under the profile + `gate_db` are attenuated towards `floor_db` with a
    smooth mask, so breath and hiss in the voice survive (no musical noise from a hard gate).
    """
    n, hop = 1024, 256
    S = stft(x, n, hop)
    f = np.fft.rfftfreq(n, 1 / sr)
    band = np.ones_like(f)
    band[f < hp_hz] = (f[f < hp_hz] / hp_hz) ** 4
    band[f > lp_hz] = np.exp(-((f[f > lp_hz] - lp_hz) / 2000.0) ** 2)
    mag = np.abs(S)
    ref = np.abs(stft(noise_from, n, hop)) if noise_from is not None and len(noise_from) > n * 4 else mag
    prof = np.percentile(ref, 20, axis=0)
    thr = prof * 10 ** (gate_db / 20)
    floor = 10 ** (floor_db / 20)
    m = np.clip((mag - prof) / np.maximum(thr - prof, 1e-9), 0, 1)
    # smooth the mask over time and frequency (3x3) to avoid warbling
    mp = np.pad(m, 1, mode='edge')
    m = sum(mp[1 + dy:mp.shape[0] - 1 + dy, 1 + dx:mp.shape[1] - 1 + dx] for dy in (-1, 0, 1) for dx in (-1, 0, 1)) / 9
    gain = floor + (1 - floor) * m
    return istft(S * gain * band[None, :], len(x), n, hop)


# ── analysis ──────────────────────────────────────────────────────────────────

def frame_rms(x: np.ndarray, sr: int, win: float = 0.02, hop: float = 0.005) -> tuple[np.ndarray, np.ndarray]:
    w, h = int(sr * win), int(sr * hop)
    frames = max(1, 1 + (len(x) - w) // h)
    idx = np.arange(w)[None, :] + h * np.arange(frames)[:, None]
    xx = np.pad(x, (0, max(0, idx.max() + 1 - len(x))))
    r = np.sqrt(np.mean(xx[idx] ** 2, axis=1) + 1e-12)
    t = (np.arange(frames) * h + w / 2) / sr
    return t, r


def yin(x: np.ndarray, sr: int, fmin: float = 90.0, fmax: float = 1400.0, win: float = 0.04, hop: float = 0.005,
        thresh: float = 0.15) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """YIN pitch track. Returns times, f0 (Hz, NaN when unvoiced) and the aperiodicity (0 = periodic)."""
    w, h = int(sr * win), int(sr * hop)
    tmin, tmax = int(sr / fmax), min(w - 2, int(sr / fmin))
    frames = max(1, 1 + (len(x) - 2 * w) // h)
    ts, f0, ap = np.zeros(frames), np.full(frames, np.nan), np.ones(frames)
    nfft = 1
    while nfft < 2 * w:
        nfft *= 2
    for i in range(frames):
        a = x[i * h:i * h + 2 * w].astype(np.float64)
        if len(a) < 2 * w:
            break
        seg = a[:w]
        # difference function via autocorrelation (FFT)
        A = np.fft.rfft(a, nfft)
        Bf = np.fft.rfft(seg[::-1], nfft)
        corr = np.fft.irfft(A * Bf, nfft)[w - 1:w - 1 + w]
        e0 = np.sum(seg ** 2)
        cs = np.concatenate([[0], np.cumsum(a ** 2)])
        etau = cs[np.arange(w) + w] - cs[np.arange(w)]
        d = e0 + etau - 2 * corr
        d[0] = 0
        cm = np.cumsum(d[1:])
        dn = np.ones(w)
        dn[1:] = d[1:] * np.arange(1, w) / np.maximum(cm, 1e-12)
        ts[i] = (i * h + w / 2) / sr
        seg_d = dn[tmin:tmax]
        below = np.where(seg_d < thresh)[0]
        if len(below):
            k = below[0]
            while k + 1 < len(seg_d) and seg_d[k + 1] < seg_d[k]:
                k += 1
        else:
            k = int(np.argmin(seg_d))
        tau = k + tmin
        ap[i] = dn[tau]
        if ap[i] < 0.35 and 1 <= tau < w - 1:
            # parabolic interpolation
            y0, y1, y2 = dn[tau - 1], dn[tau], dn[tau + 1]
            den = y0 - 2 * y1 + y2
            frac = 0.5 * (y0 - y2) / den if abs(den) > 1e-12 else 0
            f0[i] = sr / (tau + frac)
    return ts, f0, ap


def loudest_rms_db(x: np.ndarray, sr: int, win: float = 0.1) -> float:
    w = max(1, int(sr * win))
    if len(x) <= w:
        return 20 * np.log10(np.sqrt(np.mean(x ** 2)) + 1e-12)
    c = np.concatenate([[0], np.cumsum(x.astype(np.float64) ** 2)])
    ms = (c[w:] - c[:-w]) / w
    return float(10 * np.log10(ms.max() + 1e-12))


def phone_weight(x: np.ndarray, sr: int, hz: float = 350.0) -> np.ndarray:
    """The game's phone figure: 2nd-order high-pass (FFT magnitude response of an RBJ HP at Q 0.707).
    The filter is circular, so a loop body is filtered as it plays, round and round."""
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / sr)
    r = (f / hz) ** 2
    H = r / np.sqrt((1 - r) ** 2 + 2 * r)  # |H| of a Butterworth 2nd-order HP
    return np.fft.irfft(X * H, len(x)).astype(np.float32)


def phone_rms_db(x: np.ndarray, sr: int) -> float:
    """RMS level (dBFS) of the phone band (phone_weight) over the whole of `x`."""
    y = phone_weight(np.asarray(x, dtype=np.float32), sr).astype(np.float64)
    return float(10 * np.log10(np.mean(y * y) + 1e-20))


def band_rms_db(x: np.ndarray, sr: int, lo: float, hi: float) -> float:
    """RMS level (dBFS) of `x` between `lo` and `hi` Hz (FFT mask): the low end a headphone carries."""
    X = np.fft.rfft(np.asarray(x, dtype=np.float64))
    f = np.fft.rfftfreq(len(x), 1 / sr)
    X[(f < lo) | (f > hi)] = 0
    y = np.fft.irfft(X, len(x))
    return float(10 * np.log10(np.mean(y * y) + 1e-20))


def low_shelf(x: np.ndarray, sr: int, gain_db: float, corner: float = 250.0, top: float = 400.0) -> np.ndarray:
    """A zero-phase low shelf (FFT): `gain_db` below `corner` Hz, easing (raised cosine) to 0 dB at `top` Hz.
    Circular like phone_weight, so a loop body is shelved as it plays, round and round."""
    X = np.fft.rfft(np.asarray(x, dtype=np.float64))
    f = np.fft.rfftfreq(len(x), 1 / sr)
    w = np.clip((f - corner) / (top - corner), 0.0, 1.0)
    g_db = gain_db * 0.5 * (1 + np.cos(np.pi * w))
    return np.fft.irfft(X * 10 ** (g_db / 20), len(x)).astype(np.float32)


def level_low(x: np.ndarray, sr: int, part: tuple[int, int], under_db: float, lo: float = 70.0, hi: float = 350.0,
              cut_db: float = 20.0, lift_db: float = 6.0, corner: float = 250.0, top: float = 400.0) -> tuple[np.ndarray, float]:
    """Shelve `x`'s low end (low_shelf from `corner` to `top` Hz) so its `lo`-`hi` Hz RMS over `part` (samples [a, b))
    sits `under_db` under its phone-band RMS there (within 0.2 dB; the shelf at most `cut_db` down or `lift_db` up).
    Returns the audio and the shelf (dB)."""
    a, b = part
    g = 0.0
    y = np.asarray(x, dtype=np.float32)
    for _ in range(8):
        seg_ = y[a:b]
        err = (phone_rms_db(seg_, sr) - under_db) - band_rms_db(seg_, sr, lo, hi)
        if abs(err) < 0.2:
            break
        g = float(np.clip(g + err, -cut_db, lift_db))
        y = low_shelf(x, sr, g, corner, top)
    return y, g


# The game's chain for a held growl (src/audio/synth/sampled.ts: its low-pass, open after 0.4 s, then presence():
# a 70 Hz high-pass and the 1.5 kHz lift), as WebAudio's biquads: (type, Hz, Q, dB). A low or high pass takes its Q
# in dB, a peaking filter a plain Q. tests/audio-loops.test.ts checks these against the game's own numbers.
GROWL_CHAIN = (('lowpass', 6000.0, 0.5, 0.0), ('highpass', 70.0, 0.7, 0.0), ('peaking', 1500.0, 0.8, 9.0))


def biquad(kind: str, hz: float, q: float, gain_db: float, sr: int) -> tuple[np.ndarray, np.ndarray]:
    """WebAudio's BiquadFilterNode coefficients (b, a; a[0] = 1) for a lowpass, highpass or peaking filter."""
    w0 = 2 * np.pi * hz / sr
    cw, sw = np.cos(w0), np.sin(w0)
    if kind in ('lowpass', 'highpass'):
        al = sw / (2 * 10 ** (q / 20))
        b = [(1 - cw) / 2, 1 - cw, (1 - cw) / 2] if kind == 'lowpass' else [(1 + cw) / 2, -(1 + cw), (1 + cw) / 2]
        a = [1 + al, -2 * cw, 1 - al]
    elif kind == 'peaking':
        A = 10 ** (gain_db / 40)
        al = sw / (2 * q)
        b = [1 + al * A, -2 * cw, 1 - al * A]
        a = [1 + al / A, -2 * cw, 1 - al / A]
    else:
        raise ValueError(kind)
    return np.array(b) / a[0], np.array(a) / a[0]


def through_chain(x: np.ndarray, sr: int, cyclic: bool, chain=GROWL_CHAIN) -> np.ndarray:
    """`x` through `chain` (each biquad's complex response, by FFT): a loop circularly, as it plays round and round;
    a one-shot padded with silence first, so its end does not ring into its start."""
    x = np.asarray(x, dtype=np.float64)
    n = len(x)
    pad = 0 if cyclic else int(0.1 * sr)
    X = np.fft.rfft(np.concatenate([x, np.zeros(pad)]))
    z = np.exp(-2j * np.pi * np.fft.rfftfreq(n + pad, 1.0))
    h = np.ones_like(z)
    for kind, hz, q, g in chain:
        b, a = biquad(kind, hz, q, g, sr)
        h *= (b[0] + b[1] * z + b[2] * z * z) / (a[0] + a[1] * z + a[2] * z * z)
    return np.fft.irfft(X * h, n + pad)[:n]


def trim_peaks(x: np.ndarray, sr: int, part: tuple[int, int | None], crest_db: float, cyclic: bool,
               attack: float = 0.003, release: float = 0.04, block: float = 0.0005) -> tuple[np.ndarray, float]:
    """Pull every peak of `x` as the game plays it (through_chain) down to `crest_db` over its phone-band RMS over
    `part` (samples [a, b)), so the take stays under the master limiter however it is levelled after. A smooth gain:
    down over `attack` s before each peak (look-ahead), back over `release` s; round the wrap of a loop. Only the
    peaks move: in a growl a few of its throat's pulses. Returns the audio and the deepest cut (dB)."""
    y = np.asarray(x, dtype=np.float64).copy()
    n = len(y)
    a, b = part
    B = max(1, int(round(block * sr)))
    nb = -(-n // B)
    la_b = max(1, int(np.ceil(attack * sr / B)))
    A = la_b * B
    r = np.exp(-B / (release * sr))
    deepest = 0.0
    for _ in range(6):
        ceil = phone_rms_db(y[a:b], sr) + crest_db
        z = through_chain(y, sr, cyclic)
        need = np.minimum(0.0, ceil - 20 * np.log10(np.abs(z) + 1e-12))
        if need.min() > -0.02:
            break
        nb_need = np.concatenate([need, np.zeros(nb * B - n)]).reshape(nb, B).min(axis=1)
        la = nb_need.copy()
        for d in range(1, la_b + 1):
            la = np.minimum(la, np.roll(nb_need, -d) if cyclic else np.concatenate([nb_need[d:], np.zeros(d)]))
        # back to 0 dB with the release, block by block (twice round a loop, so its wrap is settled)
        g = np.empty(nb)
        prev = 0.0
        for _lap in range(2 if cyclic else 1):
            for i in range(nb):
                prev = min(la[i], prev * r)
                g[i] = prev
        gs = np.repeat(g, B)[:n]
        # the attack eased: each sample averages the gain over the look-ahead before it, still under every peak's need
        c = np.concatenate([gs[-A:] if cyclic else np.zeros(A), gs])
        cs = np.concatenate([[0.0], np.cumsum(c)])
        sm = (cs[A + 1:] - cs[:-A - 1]) / (A + 1)
        y *= 10 ** (sm / 20)
        deepest = min(deepest, float(sm.min()))
    return y.astype(np.float32), deepest


def level_slow(x: np.ndarray, sr: int, win: float = 0.15, strength: float = 0.8, limit_db: float = 9.0) -> np.ndarray:
    """Even out a loop body's slow swells (a growl's breath effort) and keep its fast pulsing: the phone band's
    level in a `win` Hann window is pulled `strength` of the way to the body's mean, at most `limit_db` either
    way. The window wraps round the loop, so the body stays seamless."""
    x = np.asarray(x, dtype=np.float64)
    n = len(x)
    y = phone_weight(x.astype(np.float32), sr).astype(np.float64)
    k = max(3, int(round(win * sr)))
    w = np.zeros(n)
    w[:k] = np.hanning(k)
    w = np.roll(w, -(k // 2)) / w.sum()
    p = np.maximum(np.fft.irfft(np.fft.rfft(y * y) * np.fft.rfft(w), n), 1e-12)
    g = (np.mean(y * y) / p) ** (0.5 * strength)
    lim = 10 ** (limit_db / 20)
    return (x * np.clip(g, 1 / lim, lim)).astype(np.float32)


# Continuity of a held voice: frames of the phone band, and the stretches where they drop out.
FRAME_WIN = 0.02
FRAME_HOP = 0.005


def phone_frames(x: np.ndarray, sr: int, cyclic: bool = False, win: float = FRAME_WIN, hop: float = FRAME_HOP) -> np.ndarray:
    """The phone band's RMS level (dB) in `win` frames every `hop`. `cyclic` measures a loop as it plays:
    a frame starts at every hop of one pass, and the last ones run on into the loop's own head."""
    y = phone_weight(np.asarray(x, dtype=np.float32), sr).astype(np.float64)
    w, h, n = int(round(sr * win)), int(round(sr * hop)), len(y)
    if cyclic:
        yy = np.concatenate([y, y[:w]])
        starts = np.arange(0, n, h)
    else:
        yy = y
        starts = np.arange(0, max(1, n - w + 1), h)
    c = np.concatenate([[0.0], np.cumsum(yy * yy)])
    return 10 * np.log10((c[starts + w] - c[starts]) / w + 1e-20)


def level_holes(db: np.ndarray, hop: float = FRAME_HOP, under: float = 15.0, min_s: float = 0.05,
                cyclic: bool = False) -> list[tuple[float, float, float]]:
    """Stretches of at least `min_s` (frames x hop) where every frame sits more than `under` dB under the
    median frame: [(start s, length s, depth dB)]. With `cyclic`, a stretch may run across the wrap."""
    db = np.asarray(db, dtype=np.float64)
    if not len(db):
        return []
    ref = float(np.median(db))
    low = db < ref - under
    if not low.any():
        return []
    if low.all():
        return [(0.0, len(db) * hop, float(ref - db.min()))]
    k = int(np.argmin(low)) if cyclic else 0  # a cyclic search starts on a voiced frame
    order = np.roll(np.arange(len(db)), -k)
    out, i = [], 0
    while i < len(order):
        if low[order[i]]:
            j = i
            while j < len(order) and low[order[j]]:
                j += 1
            if (j - i) * hop >= min_s - 1e-9:
                out.append((float(order[i] * hop), float((j - i) * hop), float(ref - db[order[i:j]].min())))
            i = j
        else:
            i += 1
    return out


# ── editing ───────────────────────────────────────────────────────────────────

def fade(x: np.ndarray, sr: int, fin: float = 0.004, fout: float = 0.012) -> np.ndarray:
    y = x.astype(np.float32).copy()
    a, b = int(sr * fin), int(sr * fout)
    if a:
        y[:a] *= np.sin(np.linspace(0, np.pi / 2, a)) ** 2
    if b:
        y[-b:] *= np.cos(np.linspace(0, np.pi / 2, b)) ** 2
    return y


def wsola(x: np.ndarray, sr: int, ratio: float, win: float = 0.03, tol: float = 0.012) -> np.ndarray:
    """Waveform-similarity overlap-add time stretch: output length ~ len(x) * ratio, pitch kept."""
    if abs(ratio - 1) < 1e-3:
        return x.astype(np.float32).copy()
    n = int(sr * win)
    n -= n % 2
    hs = n // 2
    ha = hs / ratio
    dt = int(sr * tol)
    w = np.hanning(n).astype(np.float64)
    out_len = int(len(x) * ratio) + n
    y = np.zeros(out_len + n)
    norm = np.zeros_like(y)
    xp = np.concatenate([np.zeros(n + dt), x.astype(np.float64), np.zeros(n + dt + n)])
    off = n + dt
    prev = 0  # input position (in xp) of the previous frame
    k = 0
    while True:
        pos_out = k * hs
        if pos_out >= out_len:
            break
        nominal = int(round(off + k * ha))
        if k == 0:
            best = nominal
        else:
            # natural continuation of the previous frame
            ref = xp[prev + hs:prev + hs + n]
            lo, hi = max(0, nominal - dt), nominal + dt
            seg = xp[lo:hi + n]
            if len(seg) < n + 1 or np.dot(ref, ref) < 1e-12:
                best = nominal
            else:
                c = np.correlate(seg, ref, mode='valid')
                best = lo + int(np.argmax(c))
        frame = xp[best:best + n]
        if len(frame) < n:
            break
        y[pos_out:pos_out + n] += frame * w
        norm[pos_out:pos_out + n] += w
        prev = best
        k += 1
    y = y / np.maximum(norm, 1e-3)
    return y[:int(len(x) * ratio)].astype(np.float32)


def normalize_loud(x: np.ndarray, sr: int, target_db: float, peak_db: float = -1.0, win: float = 0.1) -> np.ndarray:
    """Scale so the loudest `win` RMS sits at `target_db`, capped so the peak stays under `peak_db`."""
    cur = loudest_rms_db(x, sr, win)
    g = 10 ** ((target_db - cur) / 20)
    pk = np.abs(x).max() * g
    lim = 10 ** (peak_db / 20)
    if pk > lim:
        g *= lim / pk
    return (x * g).astype(np.float32)


# ── sprite ────────────────────────────────────────────────────────────────────

def marker(sr: int = SR) -> np.ndarray:
    """The sync pulse at the head of every sprite: 1.6 ms of a Hann-windowed 2.4 kHz tone. The game finds it
    by cross-correlation after decoding, which cancels any encoder or decoder delay (MP3 priming)."""
    n = int(sr * 0.0016)
    t = np.arange(n) / sr
    return (0.5 * np.hanning(n) * np.sin(2 * np.pi * 2400 * t)).astype(np.float32)
