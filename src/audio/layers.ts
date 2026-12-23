// What a cue name plays besides (or instead of) its own registry entry.
//
// LAYERS: real cat voices that ride on a cue, by the name the game called: Cash spits as his strike
// lands or whiffs, Mango spits on the finisher, both cats startle at the car alarm, Mango purrs over
// the win. They start with the cue (plus `dt`), only when the cue itself played (a cue dropped by its
// cooldown drops its layers too), each through its own registry entry (cooldown, voice limit, bus).
//
// ALIASES: names the game may call that have no registry entry, played as another cue (the combat
// track's proactive attack: growlHold, bapSwing, bapHit, bapBlocked, cheapShot, guardUp). An alias is
// only used while the name has no entry in CUES, so a cue added there later takes over and keeps its
// layers. `cue: null` plays the layers alone. A name with neither plays nothing (never throws).
import { audio as tuning } from '../tuning.ts'
import { CUES, REPLY_DUCK, type ContactDuck, type CueName } from './cues.ts'

export interface Layer {
  readonly cue: CueName
  /** Delay after the called cue's time (ms, ≥ 0). */
  readonly dt: number
  readonly params?: Readonly<Record<string, unknown>>
  /**
   * Waits its turn: starts `gapMs` after the last of these cues' voices sounding at its time ends, at most `maxMs`
   * after the called cue (the engine knows every scheduled voice's end, so live play and a render wait alike).
   */
  readonly after?: { readonly cues: readonly CueName[]; readonly gapMs: number; readonly maxMs: number }
  /** While it sounds, other plays' voices (its `targets`) dip (cues.ts ContactDuck, from the layer's own start). */
  readonly duck?: ContactDuck
}

export interface Alias {
  /** The registry cue that plays for this name, or null for its layers alone. */
  readonly cue: CueName | null
  /** Params merged under the caller's. */
  readonly params?: Readonly<Record<string, unknown>>
}

export const LAYERS: Readonly<Record<string, readonly Layer[]>> = {
  // Cash's strike: a spit after the paw lands on Mango (45 ms, as Mango's on his bap: at 0 the spit's own attack came
  // 16 ms after the slap's and 4 dB over it, one fused hit; V2, docs/CUES.md), or as it swishes past his ducked head
  struck: [{ cue: 'catSpit', dt: 45, params: { who: 'cash' } }],
  swipeWhoosh: [{ cue: 'catSpit', dt: 0, params: { who: 'cash', gainDb: tuning.layerDb.swipeSpit } }],
  // Mango's finisher: his own spit inside the big slap, 30 ms after the paw (on it, the limiter took the spit's
  // peak off the slap)
  finisherSlap: [{ cue: 'catSpit', dt: 30, params: { who: 'mango', gainDb: tuning.layerDb.finisherSpit } }],
  // the win: Mango's smug purr as the fanfare's chord fades (under the brass it was masked; the chord's tail
  // holds the phone band to 1.3 s), heard over the result card
  winSting: [{ cue: 'catPurr', dt: 1100, params: { who: 'mango' } }],
  // the tie: the alarm makes both cats jump
  carAlarm: [
    { cue: 'catStartle', dt: 70, params: { who: 'mango' } },
    { cue: 'catStartle', dt: 140, params: { who: 'cash' } },
  ],
  // the proactive attack (combat track): a spit on a landed bap, a frustrated growl when it is blocked,
  // Cash's hiss on his cheap shot, his grumble when his guard comes up. The two grumbles are lifted over
  // the cheap shot that follows them (docs/CUES.md, "The bap in the round").
  // (Mango's spit lands 45 ms after the paw. At 0 ms its peak stacked on the paw's and the master limiter
  // took 1 dB off the hit; at 30 ms it still met the paw's last pads, so the hit alone peaked at +0.9 dBFS
  // with the limiter off. At 45 ms that is -1.7 dBFS, and the hit's loudest 50 ms in a round is unchanged.)
  bapHit: [{ cue: 'catSpit', dt: 45, params: { who: 'mango' } }],
  bapBlocked: [{ cue: 'catGrumble', dt: 60, params: { who: 'mango', gainDb: tuning.layerDb.blockedGrumble } }],
  cheapShot: [{ cue: 'catHiss', dt: 0, params: { who: 'cash' } }],
  // Cash's grumble as his guard comes up: after a landed bap Mango's growl is still held under it, and after the
  // cheap shot Mango's hurt; so the grumble waits for the hurt to end and Mango's voice and the crowd ease down
  // while it speaks (REPLY_DUCK). It was 0.5 dB under the rest at its peak after the bap, 3-4 dB under after the
  // cheap shot (docs/CUES.md, "Cash's grumbles").
  guardUp: [{ cue: 'catGrumble', dt: 0, params: { who: 'cash', gainDb: tuning.layerDb.guardGrumble }, after: { cues: ['mangoHurt'], gapMs: 0, maxMs: 500 }, duck: REPLY_DUCK }],
}

export const ALIASES: Readonly<Record<string, Alias>> = {
  // hold to growl: Mango's growl (held, stopped with its handle)
  growlHold: { cue: 'growl' },
  // Mango's bap swings from the left
  bapSwing: { cue: 'swipeWhoosh', params: { pan: -0.45 } },
  bapHit: { cue: 'slap', params: { n: 1 } },
  bapBlocked: { cue: 'slap', params: { gainDb: -6 } },
  cheapShot: { cue: 'struck' },
  guardUp: { cue: null },
}

export interface Resolved {
  /** The registry cue that plays (null: layers only). */
  readonly cue: CueName | null
  /** Params for it: the alias's under the caller's. */
  readonly params: Record<string, unknown> | undefined
  readonly layers: readonly Layer[]
}

const isCue = (name: string): name is CueName => Object.prototype.hasOwnProperty.call(CUES, name)

/**
 * V3: a press keeps the cue name the impact effects key on and sounds its pad's own sound. `duckSwish` with
 * `{ pad: true }` (director-v2.ts: every DUCK press; src/render/fx/schedule.ts CUE_FX spawns the duck's dust from
 * that name) plays `padDuck` alone, with no layers. Without `pad` the name plays as before (classic, the ending).
 */
export const PRESS_AS: Readonly<Record<string, CueName>> = { duckSwish: 'padDuck' }

/** What `name` plays; null if nothing (an unknown name). */
export function resolveCue(name: string, params?: Readonly<Record<string, unknown>>): Resolved | null {
  const as = params?.pad === true && Object.prototype.hasOwnProperty.call(PRESS_AS, name) ? PRESS_AS[name] : undefined
  if (as) {
    const { pad: _pad, ...rest } = params!
    return { cue: as, params: rest, layers: [] }
  }
  const layers = Object.prototype.hasOwnProperty.call(LAYERS, name) ? LAYERS[name]! : []
  if (isCue(name)) return { cue: name, params: params ? { ...params } : undefined, layers }
  const a = Object.prototype.hasOwnProperty.call(ALIASES, name) ? ALIASES[name] : undefined
  if (!a) return layers.length ? { cue: null, params: undefined, layers } : null
  return { cue: a.cue, params: a.params || params ? { ...a.params, ...params } : undefined, layers }
}
