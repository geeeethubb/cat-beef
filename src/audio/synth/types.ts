// Contract between the engine and every synth function.
import type { VoiceNote } from '../debug.ts'
import type { Graph, Rng } from '../dsp.ts'

export interface SynthCtx {
  /** Node factory for this voice (tracks sources so the voice can be cut early). */
  readonly g: Graph
  readonly ctx: BaseAudioContext
  /** Voice output: the engine's per-voice gain, already routed to the right bus. */
  readonly out: AudioNode
  /** Start time in context seconds. */
  readonly t: number
  /** Seeded generator for this play (deterministic per cue and sim time). */
  readonly rng: Rng
  /** Random pitch variation chosen for this play (semitones). */
  readonly semis: number
  /** Debug log (?audiodebug=1): the take a voice plays, its rate, a gum smack. Absent when the log is off. */
  readonly note?: (n: VoiceNote) => void
}

export interface SynthOut {
  /** Natural end in context seconds; Infinity for held sounds. */
  end: number
  /** Held sounds: begin the release at `at` and return the time the voice is silent. */
  release?: (at: number) => number
  /** Long beds: schedule upcoming events up to `until` (context seconds). Called every frame. */
  tick?: (until: number) => void
  /** Fade time (s) the engine uses when it cuts this voice early. Default 12 ms. */
  cut?: number
}

/** Common optional params every cue accepts. */
export interface CommonParams {
  /** Extra gain for this play (dB). */
  gainDb?: number
  /** Override the variation seed (default: hash of cue and sim time, so replays sound identical). */
  seed?: number
  /** Extra pitch for this play (semitones), added on top of the cue's random variation. */
  pitch?: number
}

export type Synth<P> = (s: SynthCtx, p: Readonly<P>) => SynthOut
