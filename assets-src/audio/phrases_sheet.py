"""The sheet of the shipped phrase takes (docs/CUES.md "V2 sound"): per take, its spectrogram to 8 kHz, its level and
its jaw curve (opening, rounding, peaks, closures), PIL only.

    python -E -P assets-src/audio/phrases.py --preview
    python -E -P assets-src/audio/phrases_sheet.py assets-src/audio/phrases.json captures/audio/phrases captures/audio/phrases/sheet.png
"""
import json
import sys
import wave

import numpy as np
from PIL import Image, ImageDraw, ImageFont

sys.stdout.reconfigure(encoding='utf-8')
ann = json.load(open(sys.argv[1], encoding='utf-8'))
wdir, out = sys.argv[2], sys.argv[3]
W, H, PAD = 900, 210, 6
rows = []
font = ImageFont.load_default()
for t in ann:
    with wave.open(f"{wdir}/{t['id']}.wav", 'rb') as w:
        sr = w.getframerate()
        n = w.getnframes()
        raw = w.readframes(n)
        sw = w.getsampwidth()
    x = np.frombuffer(raw, dtype='<i2' if sw == 2 else '<f4').astype(np.float64)
    if sw == 2:
        x /= 32768
    nfft, hop = 1024, 220
    frames = max(1, (len(x) - nfft) // hop)
    win = np.hanning(nfft)
    S = np.array([np.abs(np.fft.rfft(x[k * hop:k * hop + nfft] * win)) for k in range(frames)]).T
    f = np.fft.rfftfreq(nfft, 1 / sr)
    S = S[f <= 8000]
    db = 20 * np.log10(S + 1e-9)
    db = np.clip((db - (db.max() - 70)) / 70, 0, 1)
    img = Image.fromarray((255 * db[::-1]).astype(np.uint8)).resize((W, H - 60))
    rgb = Image.merge('RGB', (img.point(lambda v: min(255, v * 1.4)), img.point(lambda v: v), img.point(lambda v: v * 0.5)))
    row = Image.new('RGB', (W, H), (12, 10, 8))
    row.paste(rgb, (0, 14))
    d = ImageDraw.Draw(row)
    dur = len(x) / sr
    # level (20 ms RMS, dB) in green, jaw curve in cyan, peaks and closures as ticks
    hopr = int(0.01 * sr)
    lv = [20 * np.log10(np.sqrt(np.mean(x[i:i + 2 * hopr] ** 2)) + 1e-9) for i in range(0, len(x) - 2 * hopr, hopr)]
    lvmax = max(lv)
    base = H - 4
    pts = [(int(k * 0.01 / dur * W), int(base - 40 * max(0, (v - lvmax + 40) / 40))) for k, v in enumerate(lv)]
    d.line(pts, fill=(120, 255, 120), width=1)
    jp = [(int(k * 0.01 / dur * W), int(H - 50 - 80 * v)) for k, v in enumerate(t['jaw'])]
    d.line(jp, fill=(40, 230, 255), width=2)
    for p in t['peaks']:
        xx = int(p / 1000 / dur * W)
        d.line([(xx, 14), (xx, 30)], fill=(255, 210, 40), width=3)
    for c in t['closures']:
        xx = int(c / 1000 / dur * W)
        d.line([(xx, 14), (xx, 30)], fill=(255, 70, 70), width=3)
    d.text((4, 1), f"{t['id']}  {t['src']} {t['at'][0]}-{t['at'][1]} s  {dur:.2f} s  f0 {t['f0']} Hz  (spectrogram 0-8 kHz; cyan jaw 0..1; green level 40 dB; yellow peaks, red closures)", fill=(240, 230, 210), font=font)
    rows.append(row)
sheet = Image.new('RGB', (W, H * len(rows) + PAD * (len(rows) - 1)), (0, 0, 0))
for i, r in enumerate(rows):
    sheet.paste(r, (0, i * (H + PAD)))
sheet.save(out)
print(out, sheet.size)
