// The bap's hit, the counter slaps and the BIG SLAP use the dense paw (procedural.ts pawBuffer): the master limiter
// reads the peak, a phone carries the loudest 50 ms above 350 Hz, so a hit only keeps its level through the limiter
// if its peak is not far over that. The old tap's spike was 12-14 dB over (the limiter took 4-5 dB off it and it
// sat under the la-wu's loudest beat, docs/CUES.md "The bap in the round").
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { PAW, pawBuffer, slapBuffer } from '../src/audio/synth/procedural.ts'

function fakeCtx(sampleRate: number): BaseAudioContext {
  return {
    sampleRate,
    createBuffer(channels: number, length: number, rate: number) {
      const data = new Float32Array(length)
      return { length, sampleRate: rate, numberOfChannels: channels, duration: length / rate, getChannelData: () => data, copyToChannel: (src: Float32Array) => data.set(src) }
    },
  } as unknown as BaseAudioContext
}

/** The cue sheet's phone band: 2nd-order RBJ high-pass at 350 Hz. */
function phone(x: Float32Array, sr: number): Float32Array {
  const w0 = (2 * Math.PI * 350) / sr
  const c = Math.cos(w0)
  const al = Math.sin(w0) / (2 * Math.SQRT1_2)
  const a0 = 1 + al
  const b0 = (1 + c) / 2 / a0, b1 = -(1 + c) / a0, b2 = (1 + c) / 2 / a0, a1 = (-2 * c) / a0, a2 = (1 - al) / a0
  const y = new Float32Array(x.length + Math.round(sr * 0.06))
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  for (let i = 0; i < y.length; i++) {
    const v = i < x.length ? x[i]! : 0
    const o = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
    x2 = x1
    x1 = v
    y2 = y1
    y1 = o
    y[i] = o
  }
  return y
}

/** Full-band peak over the loudest 50 ms RMS in the phone band (dB). */
function crest(b: AudioBuffer): number {
  const x = b.getChannelData(0)
  const sr = b.sampleRate
  let pk = 0
  for (const v of x) pk = Math.max(pk, Math.abs(v))
  const p = phone(x, sr)
  const w = Math.round(sr * 0.05)
  let best = 0
  for (let i0 = 0; i0 + w <= p.length; i0 += Math.round(sr * 0.005)) {
    let e = 0
    for (let i = i0; i < i0 + w; i++) e += p[i]! * p[i]!
    best = Math.max(best, e / w)
  }
  return 20 * Math.log10(pk) - 10 * Math.log10(best)
}

describe('the paw (bap hit, counter slaps, BIG SLAP)', () => {
  for (const sr of [48000, 44100])
    test(`every paw variant is dense: peak within 9 dB of its loudest phone-band 50 ms (${sr} Hz)`, () => {
      const ctx = fakeCtx(sr)
      for (let v = 0; v < PAW.variants; v++) {
        const c = crest(pawBuffer(ctx, v))
        assert.ok(c <= 9, `paw ${v}: ${c.toFixed(1)} dB`)
      }
      // the tap it replaced on the contacts (still the cheap shot's) was a spike
      for (let v = 0; v < 4; v++) assert.ok(crest(slapBuffer(ctx, v)) >= 11, `slap ${v}`)
    })

  test('the paw keeps the crack, the pads and the knock inside a 110 ms buffer', () => {
    const b = pawBuffer(fakeCtx(48000), 0)
    assert.ok(Math.abs(b.duration - PAW.seconds) < 1e-3)
    const last = PAW.pads[PAW.pads.length - 1]![0]
    assert.ok(last >= 0.01 && last <= 0.03, 'the pads land within 10-30 ms')
    const x = b.getChannelData(0)
    assert.equal(x[x.length - 1], 0, 'faded at the end')
  })
})
