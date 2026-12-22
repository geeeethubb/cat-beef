// What the growl ring shows. While Cash chews it is the sim's growl (RoundState.growlMs / rules.charge). The
// tell stops the growl in the sim, but the HUD must not show the tell: with the sound off, Cash's face is the
// only tell. So through the tell the ring keeps following the player's own hold from where it was (a press
// during the tell fills it too), and it never reaches CHARGED unless the sim banked the charge. Presentation
// only: the sim, its events and the replays are untouched. No DOM, no sim imports (structural types).

/** An input as the driver feeds it to the round (press, release, swipe, cancel). */
export interface HoldInput {
  readonly kind: string
  readonly t: number
  readonly g: number
}

/** A round event as the driver drains it (growlStart, growlStop, roundStart are read). */
export interface GrowlEvent {
  readonly type: string
  readonly t: number
  readonly reason?: string
}

/** The round state the ring reads. */
export interface GrowlState {
  readonly phase: string
  readonly charged: boolean
  readonly holding: boolean
  readonly growlMs: number
}

/** The most an unbanked hold shows: a full ring means CHARGED, and only the sim can bank a charge. */
export const UNBANKED_MAX = 0.97

export class GrowlShown {
  /** The gesture holding now (NaN: none), its press time, and the sim growl start of that hold. */
  private g = Number.NaN
  private pressT = Number.NaN
  private growlT = Number.NaN

  reset(): void {
    this.g = Number.NaN
    this.pressT = Number.NaN
    this.growlT = Number.NaN
  }

  /** Every input fed to the round, in feed order. Mirrors the round's one-hold rule. */
  input(i: HoldInput): void {
    if (i.kind === 'press') {
      if (i.g === this.g) return
      this.g = i.g
      this.pressT = i.t
      this.growlT = Number.NaN
    } else if ((i.kind === 'release' || i.kind === 'cancel') && i.g === this.g) this.reset()
  }

  /** Every event drained from the round, in order. */
  event(e: GrowlEvent): void {
    if (e.type === 'growlStart') this.growlT = e.t
    else if (e.type === 'growlStop' && e.reason !== 'tell') this.growlT = Number.NaN
    else if (e.type === 'roundStart') this.reset()
  }

  /** Ring progress 0..1 at time `now`. */
  progress(s: GrowlState, now: number, chargeMs: number): number {
    if (s.charged) return 1
    if (s.phase === 'chew') return Math.min(1, Math.max(0, s.growlMs / chargeMs))
    if (s.phase !== 'tell' || !s.holding) return 0
    const from = Number.isNaN(this.growlT) ? this.pressT : this.growlT
    if (Number.isNaN(from)) return 0
    return Math.min(UNBANKED_MAX, Math.max(0, (now - from) / chargeMs))
  }
}
