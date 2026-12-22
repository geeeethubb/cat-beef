// Director helpers and the "one exchange" demo, written against the public engine API exactly as the
// game director would call it from GameEvents (src/sim/types.ts). Runs live (lab) and offline (WAVs).
import type { AudioEngine, VoiceHandle } from './engine.ts'
import { chewPattern, mangoTaunt, type ChewBeat, type TauntBeat } from './pattern.ts'

/** Schedule Cash's la-wu syllables for a chew (call on `chewStart`). Returns the handles. */
export function scheduleChew(e: AudioEngine, beats: readonly ChewBeat[]): VoiceHandle[] {
  const hs: VoiceHandle[] = []
  for (const b of beats) {
    const h = e.play('lawu', b.t, { syllable: b.syllable, intensity: b.intensity, pitch: b.pitch, durMs: b.durMs, cut: b.cut })
    if (h) hs.push(h)
  }
  return hs
}

/** Schedule Mango's three-beat taunt (idle head roll). */
export function scheduleTaunt(e: AudioEngine, beats: readonly TauntBeat[]): void {
  for (const b of beats) e.play('lawuMango', b.t, { syllable: b.syllable, intensity: b.intensity, pitch: b.pitch, durMs: b.durMs })
}

export interface DemoMark {
  t: number
  label: string
}

export interface DemoTimeline {
  endMs: number
  tellMs: number
  marks: DemoMark[]
}

/**
 * One exchange, start to KO: escalating irregular chew (Mango growls and banks a charge) → the tell
 * (silence, ambience ducks) → duck swish + Cash's whiff → slap, slap (collar ticks, reactions) →
 * finisher windup and slap → box crash → win sting. `t0` is the sim time of the first event.
 */
export function scheduleExchangeDemo(e: AudioEngine, t0: number, seed = 7, withSting = true): DemoTimeline {
  const marks: DemoMark[] = []
  const mark = (t: number, label: string): number => {
    marks.push({ t, label })
    return t
  }
  e.startAmbience()

  const chewStart = mark(t0 + 400, 'chewStart')
  const chewMs = 1700
  scheduleChew(e, chewPattern(chewStart, chewMs, seed))

  const growlStart = mark(t0 + 1000, 'growlStart')
  const growl = e.play('growl', growlStart)
  e.play('charged', mark(growlStart + 400, 'charged'))
  e.stop(growl, mark(growlStart + 560, 'growlStop'))

  const tell = mark(chewStart + chewMs, 'tellStart')
  e.tell(tell, 560, 12)

  const dodge = mark(tell + 250, 'dodge')
  e.play('duckSwish', dodge)
  e.play('swipeWhoosh', dodge + 40)

  const tap1 = mark(dodge + 190, 'counterTap 1')
  e.play('slap', tap1, { n: 1 })
  e.play('collarTick', tap1 + 110)
  e.play('cashReact', tap1 + 125, { variant: 'mrrp' })

  const tap2 = mark(tap1 + 210, 'counterTap 2 / finisherOpen')
  e.play('slap', tap2, { n: 2 })
  e.play('collarTick', tap2 + 95)
  e.play('ringOpen', tap2 + 30)

  const press = mark(tap2 + 300, 'finisherPress')
  const windup = e.play('finisherWindup', press)
  const release = mark(press + 460, 'finisherRelease (success)')
  e.stop(windup, release)
  e.play('finisherSlap', release)
  e.play('cashReact', release + 130, { variant: 'mrrow' })
  e.play('spectatorOoh', release + 300)

  const crash = mark(release + 650, 'boxCrash (KO)')
  e.play('boxCrash', crash)
  let end = crash + 2000
  if (withSting) {
    const sting = mark(crash + 900, 'winSting')
    e.play('winSting', sting)
    end = sting + 1900
  }
  return { endMs: end, tellMs: tell, marks }
}

/** A chew followed by the tell, on its own (the signature moment). */
export function scheduleChewDemo(e: AudioEngine, t0: number, chewMs = 1700, seed = 7, street = false): DemoTimeline {
  if (street) e.startAmbience()
  const start = t0 + 150
  const beats = chewPattern(start, chewMs, seed)
  scheduleChew(e, beats)
  const tell = start + chewMs
  e.tell(tell, 600, 12)
  return { endMs: tell + 900, tellMs: tell, marks: beats.map((b) => ({ t: b.t, label: `${b.syllable} ${b.intensity.toFixed(2)}${b.cut ? ' (cut)' : ''}` })) }
}

/** Mango's taunt on its own. */
export function scheduleTauntDemo(e: AudioEngine, t0: number, seed = 3): DemoTimeline {
  const beats = mangoTaunt(t0 + 100, seed)
  scheduleTaunt(e, beats)
  const last = beats[beats.length - 1]
  return { endMs: (last ? last.t + last.durMs : t0) + 400, tellMs: NaN, marks: beats.map((b) => ({ t: b.t, label: b.syllable })) }
}
