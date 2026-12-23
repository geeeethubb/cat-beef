// The V2 pad prompts (src/game/app.ts buildView), kept here so they are pure and unit-tested
// (tests/prompts.test.ts): which pad the lesson lights, and the soft DUCK nudge in real warnings after a lesson.
//
// * The lesson lights the pad its step waits for: BAP in the bap step until its free bap lands (C2R1-08: a pad
//   still lit after that press read as "tap again", and a second playful bap was still mid-swing as the warning
//   step began), DUCK in the duck step, BAP in the reply step.
// * R1-02: after a lesson (a device's first fight, Help > Practice) the DUCK pad glows softly through each real
//   warning until beginner.duckPromptDucks real perfect ducks, rematches and reloads included (C3-03: the driver
//   stores the count, localStorage catbeef.duckPromptLeft, and starts the next load from it). Only live events count:
//   the driver never feeds it replays or title demos.
import { beginner as B2 } from '../tuning.ts'
import type { BeginnerPhase, GameEvent, LessonStep } from './types.ts'

export type PromptPad = 'bap' | 'duck'

export class PadPrompts {
  /** Real perfect ducks still to go before the nudge stops. */
  private ducksLeft = 0
  /** The lesson's bap step has taken its free bap. */
  private bapTaken = false
  private readonly ducks: number

  /** `left`: real perfect ducks still to go from an earlier visit (stored by the driver); clamped to 0..ducks. */
  constructor(ducks: number = B2.duckPromptDucks, left = 0) {
    this.ducks = ducks
    this.ducksLeft = Number.isFinite(left) ? Math.max(0, Math.min(ducks, Math.floor(left))) : 0
  }

  /** Feed one live game event. */
  event(e: GameEvent): void {
    if (e.type === 'roundStart') {
      this.bapTaken = false
      if (e.lesson) this.ducksLeft = this.ducks
    } else if (e.type === 'playBap' && e.first) this.bapTaken = true
    else if (e.type === 'dodge' && !e.lesson && this.ducksLeft > 0) this.ducksLeft -= 1
  }

  /** The pad the lesson's step lights (null: none). */
  lit(step: LessonStep | null): PromptPad | null {
    if (step === 'duck') return 'duck'
    if (step === 'reply') return 'bap'
    if (step === 'bap') return this.bapTaken ? null : 'bap'
    return null
  }

  /** The soft nudge: DUCK through a real warning while perfect ducks are still to go. */
  nudge(phase: BeginnerPhase, step: LessonStep | null): PromptPad | null {
    return phase === 'warning' && !step && this.ducksLeft > 0 ? 'duck' : null
  }

  /** Real perfect ducks still to go (tests, the capture API). */
  get left(): number {
    return this.ducksLeft
  }
}
