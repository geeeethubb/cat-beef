// The la-wu chew rhythm. Pure and deterministic (no DOM, no WebAudio), so the director can drive the
// jaw animation and the audio from the same beats, and a replay of the same seed chews identically.
import { clamp, hash32, mulberry32 } from './dsp.ts'

export interface ChewBeat {
  /** Syllable onset (sim ms): the jaw starts opening. */
  t: number
  /** Voiced length (ms). The jaw snaps shut (gum smack) at `smackT` unless the beat is cut. */
  durMs: number
  syllable: 'la' | 'wu'
  /** 0..1, escalating through the chew. */
  intensity: number
  /** Semitones, rising with the escalation. */
  pitch: number
  /** Jaw-close / smack time (sim ms); NaN for the beat chopped by the tell. */
  smackT: number
  /** True for the last beat: it runs into the tell and is chopped at `t + durMs` (= tell start). */
  cut: boolean
}

export interface ChewOptions {
  /** Shortest beat, onset to onset (ms). */
  minBeatMs?: number
  /** Longest beat (ms). */
  maxBeatMs?: number
  /** Intensity of the first syllable; the last ones reach ~1. */
  startIntensity?: number
}

/**
 * Beats for one chew phase `[startMs, startMs + durationMs)`. Syllables alternate la/wu on irregular
 * 150–260 ms beats, escalate in intensity and pitch, and the final syllable is chopped exactly at the
 * tell so the silence starts on the tell timestamp.
 */
export function chewPattern(startMs: number, durationMs: number, seed = 1, o: ChewOptions = {}): ChewBeat[] {
  const rng = mulberry32(hash32('chew', seed))
  const minB = o.minBeatMs ?? 150
  const maxB = o.maxBeatMs ?? 260
  const i0 = o.startIntensity ?? 0.28
  const end = startMs + durationMs
  const beats: ChewBeat[] = []
  let t = startMs
  for (let k = 0; t < end - 1; k++) {
    const syllable = k % 2 === 0 ? 'la' : 'wu'
    // A mild lilt: "la" leans long, "wu" leans short ("LAA-wu, LAA-wu"), still irregular.
    const r = rng()
    const beat = minB + (maxB - minB) * (syllable === 'la' ? 0.25 + 0.75 * r : 0.65 * r)
    const prog = (t - startMs) / Math.max(1, durationMs)
    const intensity = clamp(i0 + (1 - i0) * Math.pow(prog, 0.8) + (rng() - 0.5) * 0.08, 0, 1)
    const pitch = 2 * prog + (rng() - 0.5) * 0.6
    const remain = end - t
    if (remain <= beat + 40) {
      const prev = beats[beats.length - 1]
      if (remain < 80 && prev) {
        // Too short to start a new syllable: let the previous one run into the tell instead.
        prev.durMs = end - prev.t
        prev.cut = true
        prev.smackT = NaN
        prev.intensity = Math.max(prev.intensity, 0.9)
      } else {
        beats.push({ t, durMs: remain, syllable, intensity: Math.max(intensity, 0.9), pitch, smackT: NaN, cut: true })
      }
      break
    }
    const gap = 16 + rng() * 22
    beats.push({ t, durMs: beat - gap, syllable, intensity, pitch, smackT: t + beat - gap, cut: false })
    t += beat
  }
  return beats
}

export interface TauntBeat {
  t: number
  durMs: number
  syllable: 'la' | 'wu'
  intensity: number
  pitch: number
}

/** Mango's idle head-roll taunt: three uneven beats ("wo-wa-wooo"), for `lawuMango`. */
export function mangoTaunt(startMs: number, seed = 1): TauntBeat[] {
  const rng = mulberry32(hash32('taunt', seed))
  const b1 = 150 + rng() * 50
  const b2 = 160 + rng() * 70
  return [
    { t: startMs, durMs: 140 + rng() * 30, syllable: 'wu', intensity: 0.45, pitch: 0 },
    { t: startMs + b1, durMs: 150 + rng() * 30, syllable: 'la', intensity: 0.55, pitch: 1 },
    { t: startMs + b1 + b2, durMs: 230 + rng() * 60, syllable: 'wu', intensity: 0.5, pitch: -0.5 },
  ]
}
