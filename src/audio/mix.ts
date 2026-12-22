// Mix graph shared by the live engine and offline renders.
//
//   voice ─┐
//   sfx   ─┤
//   ui    ─┼─ master ─ limiter (DynamicsCompressor) ─ makeup trim ─ soft clip (ceiling −1.5 dBFS) ─ mute ─ out
//   music ─┤
//   world ─ duck ─┘        (ambience + train: the only bus the tell ducks)
import { dbToGain, memo } from './dsp.ts'

export type Bus = 'voice' | 'sfx' | 'world' | 'ui' | 'music'

/** Bus trims (dB). Cue levels are set per cue in cues.ts. */
export const BUS_DB: Readonly<Record<Bus, number>> = { voice: 0, sfx: 0, world: 0, ui: -2, music: -1 }

/** Limiter settings: transparent below the threshold, catches overlapping hits. */
export const LIMITER = {
  thresholdDb: -8,
  kneeDb: 4,
  ratio: 10,
  attack: 0.002,
  release: 0.15,
  /**
   * DynamicsCompressorNode applies automatic makeup gain (spec: (1/fullRangeGain)^0.6). This trim
   * undoes it so signals below the threshold pass at unity. Measured with a 997 Hz sine in an Edge
   * (Chromium) OfflineAudioContext: +3.57 dB makeup at these settings, steady-state ceiling about
   * -5.8 dBFS. WebKit and Gecko share the algorithm; re-measure if threshold, knee or ratio change.
   */
  makeupTrimDb: -3.57,
  /** Soft-clip knee start and ceiling (linear). */
  clipKnee: 0.6,
  clipCeiling: 0.87,
} as const

export interface Mix {
  readonly bus: Readonly<Record<Bus, GainNode>>
  /** World-bus duck (the tell). */
  readonly duck: GainNode
  readonly master: GainNode
  readonly limiter: DynamicsCompressorNode | null
  readonly mute: GainNode
  /** Last node before the destination (tap point for meters). */
  readonly output: AudioNode
}

export interface MixOptions {
  /** Include the limiter + soft clip (default true). Offline cue renders turn it off to measure raw peaks. */
  limiter?: boolean
  /** Master gain (linear). */
  master?: number
  destination?: AudioNode
}

function softClipCurve(ctx: BaseAudioContext): Float32Array<ArrayBuffer> {
  return memo(ctx, 'softclip', () => {
    const n = 4097
    const c = new Float32Array(n)
    const a = LIMITER.clipKnee
    const top = LIMITER.clipCeiling
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1
      const ax = Math.abs(x)
      const y = ax <= a ? ax : a + (top - a) * Math.tanh((ax - a) / (top - a))
      c[i] = Math.sign(x) * y
    }
    return c
  })
}

export function createMix(ctx: BaseAudioContext, o: MixOptions = {}): Mix {
  const mk = (v: number): GainNode => {
    const g = ctx.createGain()
    g.gain.value = v
    return g
  }
  const master = mk(o.master ?? 0.9)
  const duck = mk(1)
  const bus: Record<Bus, GainNode> = {
    voice: mk(dbToGain(BUS_DB.voice)),
    sfx: mk(dbToGain(BUS_DB.sfx)),
    world: mk(dbToGain(BUS_DB.world)),
    ui: mk(dbToGain(BUS_DB.ui)),
    music: mk(dbToGain(BUS_DB.music)),
  }
  bus.world.connect(duck)
  duck.connect(master)
  bus.voice.connect(master)
  bus.sfx.connect(master)
  bus.ui.connect(master)
  bus.music.connect(master)

  let tail: AudioNode = master
  let limiter: DynamicsCompressorNode | null = null
  if (o.limiter ?? true) {
    limiter = ctx.createDynamicsCompressor()
    limiter.threshold.value = LIMITER.thresholdDb
    limiter.knee.value = LIMITER.kneeDb
    limiter.ratio.value = LIMITER.ratio
    limiter.attack.value = LIMITER.attack
    limiter.release.value = LIMITER.release
    const trim = mk(dbToGain(LIMITER.makeupTrimDb))
    const clip = ctx.createWaveShaper()
    clip.curve = softClipCurve(ctx)
    clip.oversample = 'none'
    master.connect(limiter)
    limiter.connect(trim)
    trim.connect(clip)
    tail = clip
  }
  const mute = mk(1)
  tail.connect(mute)
  mute.connect(o.destination ?? ctx.destination)
  return { bus, duck, master, limiter, mute, output: mute }
}
