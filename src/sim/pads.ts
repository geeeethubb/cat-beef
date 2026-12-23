// V2 (beginner) press rules for the two pads, the arena and the keys. Pure, no DOM: the browser driver
// (src/game/app.ts) and the HUD's pads (src/hud/v2.ts) ask it whether a DOM event is a press, so the finger rules
// run under node --test (tests/pads.test.ts).
//
// * A press fires on pointerdown (or a fresh keydown), never on release and never on click.
// * Each zone (the DUCK pad, the BAP pad, the arena outside every HUD control) holds at most one pointer: a pointer
//   that goes down on a zone it holds already is no press, until that pointer ends (up, cancel, lost capture). A
//   second finger on the other zone is a press of its own.
// * Blur, visibility loss and pause free every zone and every key without a press.
// * A key held down is one press: its auto-repeats (e.repeat, or a second keydown before the keyup) are not.

/** The two verbs. */
export type PadKind = 'bap' | 'duck'
/** Where a pointer went down: a pad, or the arena (a tap there is BAP). */
export type PadZone = PadKind | 'arena'

/** What a zone fires: the arena is BAP. */
export const verbOf = (z: PadZone): PadKind => (z === 'duck' ? 'duck' : 'bap')

export class PadTracker {
  private readonly held = new Map<PadZone, number>()

  /**
   * A pointer went down on `zone`. True when it is a press (the zone was free); the zone then holds this pointer
   * until end(). `button` is PointerEvent.button: only the primary button presses (0; touch and pen report 0 too,
   * -1 is a move without buttons).
   */
  down(zone: PadZone, pointerId: number, button = 0): boolean {
    if (button !== 0) return false
    if (this.held.has(zone)) return false
    for (const id of this.held.values()) if (id === pointerId) return false
    this.held.set(zone, pointerId)
    return true
  }

  /** The pointer ended (pointerup, pointercancel, lostpointercapture): its zone is free again. Never a press. */
  end(pointerId: number): PadZone | null {
    for (const [z, id] of this.held) {
      if (id === pointerId) {
        this.held.delete(z)
        return z
      }
    }
    return null
  }

  /** Blur, visibility loss, pause: every zone is free, nothing fires. Returns the zones that were held. */
  releaseAll(): PadZone[] {
    const zones = [...this.held.keys()]
    this.held.clear()
    return zones
  }

  /** The zone holds a pointer right now. */
  holding(zone: PadZone): boolean {
    return this.held.has(zone)
  }

  /** The pointer a zone holds (undefined when free). */
  pointerOf(zone: PadZone): number | undefined {
    return this.held.get(zone)
  }
}

/**
 * The V2 keyboard: Space or Enter BAP, A or ArrowLeft DUCK; with the pads mirrored (left-handed) D or ArrowRight
 * DUCK as well. Null for every other key.
 */
export function keyVerb(code: string, mirrored = false): PadKind | null {
  if (code === 'Space' || code === 'Enter' || code === 'NumpadEnter') return 'bap'
  if (code === 'KeyA' || code === 'ArrowLeft') return 'duck'
  if (mirrored && (code === 'KeyD' || code === 'ArrowRight')) return 'duck'
  return null
}

/** Keys held down: a keydown is a press only when that key was up (auto-repeat is never a press). */
export class KeyTracker {
  private readonly down = new Set<string>()

  /** A keydown. True when it is a fresh press; `repeat` is KeyboardEvent.repeat. */
  press(code: string, repeat = false): boolean {
    if (repeat || this.down.has(code)) {
      this.down.add(code)
      return false
    }
    this.down.add(code)
    return true
  }

  /** A keyup: the key may press again. */
  release(code: string): void {
    this.down.delete(code)
  }

  /** Blur, visibility loss, pause: every key counts as up (its keyup may never come). */
  releaseAll(): void {
    this.down.clear()
  }
}
