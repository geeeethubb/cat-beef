// What the growl ring and the RELEASE TO BAP bar show. While Cash chews (or guards) the ring is the sim's growl
// (RoundState.growlMs / rules.charge) and the bar is the sim's (barOpen, then the bap). The tell stops the growl
// and closes the bar in the sim, but the HUD must not show the tell: with the sound off, Cash's face is the only
// tell. So through the tell the ring keeps following the player's own hold from where it was (a press during the
// tell fills it too), never reaching CHARGED unless the sim banked the charge, and an open bar keeps sweeping
// until the thumb lets go or it reaches its end (no bap: the tell took it). Presentation only: the sim, its events
// and the replays are untouched. No DOM, no sim imports (structural types).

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
    if (s.phase === 'chew' || s.phase === 'guard') return Math.min(1, Math.max(0, s.growlMs / chargeMs))
    if (s.phase !== 'tell' || !s.holding) return 0
    const from = Number.isNaN(this.growlT) ? this.pressT : this.growlT
    if (Number.isNaN(from)) return 0
    return Math.min(UNBANKED_MAX, Math.max(0, (now - from) / chargeMs))
  }
}

/** A round event the bar reads (barOpen, bap, growlStop, dodge, struck, roundStart, roundEnd). */
export interface BapEvent {
  readonly type: string
  readonly t: number
  readonly reason?: string
  readonly outcome?: string
  readonly zoneStartMs?: number
  readonly zoneEndMs?: number
  readonly barMs?: number
}

export type BapResult = 'live' | 'hit' | 'blocked' | 'whiff' | 'early'

/** What the bar shows (the HUD's HudBap). */
export interface BapView {
  readonly barMs: number
  readonly zoneStartMs: number
  readonly zoneEndMs: number
  readonly elapsedMs: number
  readonly result: BapResult
}

/** How long the stopped bar stays up to show what the release came to (ms). */
export const BAP_LINGER_MS = 260

/**
 * The RELEASE TO BAP bar as the HUD shows it. It opens on barOpen and its marker runs while the thumb holds. The
 * bap (its event) stops it with what it came to; a let-go before the gold zone, or after the tell, stops it as
 * 'early' (no bap); a cancel too. The tell itself changes nothing: an open bar sweeps on to its end. A dodge, a hit
 * or the round's end take it away at once.
 */
export class BapShown {
  private g = Number.NaN
  private barT = Number.NaN
  private zoneStart = 0
  private zoneEnd = 0
  private barMs = 1
  private stopT = Number.NaN
  private result: BapResult = 'live'

  reset(): void {
    this.g = Number.NaN
    this.clear()
  }

  private clear(): void {
    this.barT = Number.NaN
    this.stopT = Number.NaN
    this.result = 'live'
  }

  private get live(): boolean {
    return !Number.isNaN(this.barT) && Number.isNaN(this.stopT)
  }

  private stop(t: number, result: BapResult): void {
    this.stopT = Math.max(this.barT, Math.min(t, this.barT + this.barMs))
    this.result = result
  }

  /** Every input fed to the round, in feed order (before the events it causes). */
  input(i: HoldInput): void {
    if (i.kind === 'press') this.g = i.g
    else if ((i.kind === 'release' || i.kind === 'cancel') && i.g === this.g) {
      this.g = Number.NaN
      // no bap unless the round says so (its bap event follows at once and names the outcome)
      if (this.live) this.stop(i.t, 'early')
    }
  }

  /** Every event drained from the round, in order. */
  event(e: BapEvent): void {
    switch (e.type) {
      case 'barOpen':
        this.barT = e.t
        this.zoneStart = e.zoneStartMs ?? 0
        this.zoneEnd = e.zoneEndMs ?? 0
        this.barMs = Math.max(1, e.barMs ?? 1)
        this.stopT = Number.NaN
        this.result = 'live'
        break
      case 'bap':
        if (!Number.isNaN(this.barT) && (e.outcome === 'hit' || e.outcome === 'blocked' || e.outcome === 'whiff')) this.stop(e.t, e.outcome)
        break
      case 'growlStop':
        // 'tell': the bar sweeps on (the HUD never shows the tell); 'bap': the bap event follows
        if ((e.reason === 'release' || e.reason === 'cancel') && this.live) this.stop(e.t, 'early')
        break
      case 'dodge':
      case 'struck':
      case 'roundStart':
      case 'roundEnd':
        this.clear()
        break
    }
  }

  /** The bar at time `now`, or null when none shows. */
  view(now: number): BapView | null {
    if (Number.isNaN(this.barT) || !Number.isFinite(now)) return null
    let stopT = this.stopT
    let result = this.result
    // held to the end through the tell: nothing fires (the round's own run-out names a bap)
    if (Number.isNaN(stopT) && now - this.barT >= this.barMs) {
      stopT = this.barT + this.barMs
      result = 'early'
    }
    if (!Number.isNaN(stopT) && now - stopT > BAP_LINGER_MS) return null
    const elapsed = Number.isNaN(stopT) ? Math.max(0, now - this.barT) : stopT - this.barT
    return { barMs: this.barMs, zoneStartMs: this.zoneStart, zoneEndMs: this.zoneEnd, elapsedMs: Math.min(this.barMs, elapsed), result }
  }
}
