// Cue registry: every game sound, its synth, bus, level, cooldown, voice limit and pitch variation.
// This is the audio tuning table (docs/CUES.md is the human-readable cue sheet built from it).
import type { Bus } from './mix.ts'
import { charged, boxCrash, collarTick, dizzy, duckSwish, finisherSlap, finisherWhiff, finisherWindup, jawClick, padBap, padDuck, paperCrunch, pawSlap, pulseThump, rematchWhoosh, ringOpen, slap, struck, swipeWhoosh, uiTap, type PanParams, type SlapParams } from './synth/sfx.ts'
import { audio as audioTuning } from '../tuning.ts'
import { CAT_VOICE, cashReact, catGrumble, catHiss, catPurr, catSpit, catStartle, growl, mangoHurt, sleeperSnore, spectatorOoh, type CatParams, type GrowlParams, type ReactParams } from './synth/creatures.ts'
import type { Who } from './synth/sampled.ts'
import { lawu, lawuMango, type LawuParams, type SmackParams } from './synth/lawu.ts'
import { loseSting, winSting } from './synth/music.ts'
import { cashPhrase, clack, mangoTaunt, type ClackParams, type PhraseParams, type TauntParams } from './synth/phrase.ts'
import type { CommonParams, Synth } from './synth/types.ts'
import { ambience, carAlarm, trainPass, type AmbienceParams, type TrainParams } from './synth/world.ts'

export interface CueParamMap {
  lawu: LawuParams
  lawuMango: LawuParams
  smack: SmackParams
  ambience: AmbienceParams
  trainPass: TrainParams
  growl: GrowlParams
  charged: PanParams
  swipeWhoosh: PanParams
  /** `pad`: a V2 DUCK press, played as `padDuck` (layers.ts PRESS_AS). */
  duckSwish: PanParams & { pad?: boolean }
  slap: SlapParams
  collarTick: PanParams
  cashReact: ReactParams
  mangoHurt: PanParams
  struck: PanParams
  finisherWindup: CommonParams
  finisherSlap: PanParams
  finisherWhiff: CommonParams
  boxCrash: PanParams
  carAlarm: PanParams
  winSting: CommonParams
  loseSting: CommonParams
  sleeperSnore: PanParams
  spectatorOoh: CommonParams
  uiTap: CommonParams
  rematchWhoosh: CommonParams
  ringOpen: CommonParams
  // real cat sounds layered on contacts and on the combat cues (layers.ts)
  catHiss: CatParams
  catSpit: CatParams
  catGrumble: CatParams
  catPurr: CatParams
  catStartle: CatParams
  // Hold to growl, release to bap (GAME.md rule 1): new cue names on existing synths (mapping below).
  growlHold: CommonParams
  bapSwing: PanParams
  bapHit: SlapParams
  bapBlocked: PanParams
  cheapShot: SlapParams
  guardUp: PanParams
  // V2: Cash's whole-phrase chew, Mango's grumbled taunt, and the beginner mode's blocked bap (paw on paw)
  cashPhrase: PhraseParams
  mangoTaunt: TauntParams
  clack: ClackParams
  // V2: Cash's two shoulder pumps before a double swat, and Mango dizzy (the wobble)
  pulseThump: SlapParams
  dizzy: PanParams
  // the loss gag's deli bag: Mango lands in it, then each bite
  paperCrunch: PanParams & { soft?: boolean }
  // V3: the pads' own sounds, one on every press at the press (director-v2.ts), under the ruling's sound
  padDuck: PanParams
  padBap: PanParams
}

export type CueName = keyof CueParamMap

export interface CueDef<P> {
  readonly synth: Synth<P>
  readonly bus: Bus
  /** Cue trim (dB). */
  readonly gainDb: number
  /** Plays closer than this to the previous play of the same cue are dropped (ms). */
  readonly cooldownMs: number
  /** Overlapping voices allowed; the oldest is stolen (15 ms fade) beyond this. */
  readonly maxVoices: number
  /**
   * A cat's voice: the cooldown and the voice limit count per cat, `params.who` or this cat when a call names
   * none (the synth's own default). Mango's grumble on a blocked bap and Cash's behind his guard both sound.
   */
  readonly perCat?: Who
  /** Random pitch variation per play (± semitones). */
  readonly pitchVar: number
  /** Held sounds loop until `stop(handle)`. */
  readonly held: boolean
  /** Safety: held voices are released after this long (ms). */
  readonly maxHoldMs?: number
  /** Faded out by `tell()` so nothing rings over the silent tell. */
  readonly chokeOnTell?: boolean
  /** How late (ms) a play may arrive and still sound, at once. Default: `lateAllowanceMs()`. */
  readonly lateMs?: number
  /** Nominal length (ms) for offline renders; for held cues, the hold length rendered. */
  readonly renderMs: number
  /** A contact's room in the mix: everything else dips for a moment as it lands (`ContactDuck`). */
  readonly duck?: ContactDuck
  /**
   * A cat's voice and the recording it needs: the voice bank ('bank', cats.mp3) or Cash's phrases ('phrases',
   * phrases.mp3). Until that sprite is decoded, or if it failed, the cue plays nothing (no synthesized creature
   * takes over: SOUND.md) unless the synth fallback is switched on (the lab's A/B: engine.ts setSynthFallback).
   */
  readonly needs?: 'bank' | 'phrases'
  /**
   * One mouth: as this cue starts, the same cat's voices with these keys (`voiceKey`) still sounding fade out over
   * `MOUTH_FADE_MS`, silent at its onset. Cash's grumble after the cheap shot ran into his next phrase (3 of 5 seeds).
   */
  readonly mouth?: readonly string[]
  /**
   * One mouth, the other way: this cue yields to the same cat's voices with these keys. It does not start while one
   * sounds, and one starting silences it (`MOUTH_FADE_MS`, or entirely before its onset). Mango's taunt and the
   * player's growl: the growl is input feedback and wins.
   */
  readonly yieldsTo?: readonly string[]
  /**
   * The jaw follows this voice's take on sim time (Cash's phrase): when the live clock comes back from standing still
   * under it (a pause, an interruption) off by 15 ms or more, the engine replays the rest of it from where the jaw is.
   */
  readonly relock?: boolean
  /**
   * A flurry gets lighter, never silent (the pads' own sounds): each play is `stepDb` quieter for every play of the
   * same `key` (cues sharing it count together) that started within the last `windowMs`, down to `floorDb`.
   */
  readonly crowd?: Crowd
}

/** A flurry's count (`CueDef.crowd`). */
export interface Crowd {
  readonly key: string
  readonly windowMs: number
  readonly stepDb: number
  readonly floorDb: number
}

/** The pads' shared flurry count (tuning.ts `audio.pad`). */
export const PAD_CROWD: Crowd = { key: 'pad', windowMs: audioTuning.pad.crowdMs, stepDb: audioTuning.pad.crowdStepDb, floorDb: audioTuning.pad.crowdFloorDb }

/**
 * A play's flurry trim (dB, <= 0) at `when` (s): `stepDb` per play of its crowd key that started within the last
 * `windowMs` (`recent`, s), down to `floorDb`. Returns the starts to keep for the next play, this one included.
 */
export function crowdTrim(recent: readonly number[], when: number, c: Crowd): { db: number; starts: number[] } {
  const w = c.windowMs / 1000
  const starts = recent.filter((x) => x <= when + 1e-6 && when - x < w - 1e-6)
  const db = starts.length ? Math.max(c.floorDb, -c.stepDb * starts.length) : 0
  starts.push(when)
  return { db, starts }
}

/**
 * A contact's duck (engine.ts). From the cue's start every voice of another play still sounding, on any bus (the
 * street, the growl held or releasing, the crowd, the ring's shimmer, a reaction), dips `db` (95 % of the way in
 * `attackMs`), holds for `holdMs`, and is back within 0.4 dB of full `releaseMs` after that. A voice that began at
 * most `freshMs` before the contact dips `freshDb` instead: its onset is still at its loudest (Mango re-pressing
 * the growl 50 ms before his paw lands: the bite covered the hit). A voice that starts inside the hold starts
 * dipped; one that starts after it is untouched. The cue's own play (its layers: Mango's spit on the bap) never
 * dips. Scheduled at the cue's own time, so live play and an offline render duck alike. With `targets`, only the
 * voices of those cues dip (a voice's reply: layers.ts `duck`).
 */
export interface ContactDuck {
  readonly db: number
  readonly freshDb: number
  readonly freshMs: number
  readonly attackMs: number
  readonly holdMs: number
  readonly releaseMs: number
  readonly targets?: readonly CueName[]
  /** Hold until the voice's own natural end instead of `holdMs` (a voice's duck under a whole phrase). */
  readonly untilEnd?: boolean
}

/**
 * Late plays. The director fires contact cues from its timed queue on the next frame, so a hitch
 * (a GC pause, a slow phone frame) makes them late. The chew's syllables and everything the tell
 * chokes keep the strict window: a stale syllable must not land after its beat or inside the tell's
 * silence. Everything else (slaps, hits, reactions, whooshes, stings, UI) sounds late rather than
 * vanish: a hit you saw must never be silent.
 */
export const LATE_MS = { strict: 60, lenient: 400 } as const

/**
 * The contacts' ducks (`ContactDuck`; measured in whole rounds, docs/CUES.md "The bap in the round"): the bap's hit
 * and the counter slaps, the BIG SLAP (deeper, longer: the crowd from the slaps before it was still roaring), and
 * the bap's swing (the growl's release tail was the swish's masker when it whiffs).
 */
export const DUCK = {
  hit: { db: 5, freshDb: 12, freshMs: 90, attackMs: 4, holdMs: 50, releaseMs: 160 },
  finisher: { db: 6, freshDb: 12, freshMs: 90, attackMs: 4, holdMs: 60, releaseMs: 200 },
  swing: { db: 6, freshDb: 12, freshMs: 90, attackMs: 6, holdMs: 70, releaseMs: 150 },
} as const satisfies Record<string, ContactDuck>

/**
 * A reply's duck (layers.ts `duck`): while Cash grumbles back, Mango's grumble and the crowd ease down, so the
 * grumble is heard on a phone (docs/CUES.md, "Cash's grumbles": without the crowd it led the round by 2.4 dB in one
 * seed). Never the player's growl: it is input feedback, and a growl re-pressed for the next bap came in 6 dB down
 * (V2, docs/CUES.md "V2 sound"). Not Mango's hurt (the grumble waits for it: layers.ts `after`) nor the windup's ping.
 */
export const REPLY_DUCK = { db: 6, freshDb: 6, freshMs: 0, attackMs: 60, holdMs: 520, releaseMs: 200, targets: ['catGrumble', 'spectatorOoh'] } as const satisfies ContactDuck

/**
 * The street under the cats' voices (SOUND.md step 4: "duck the street subtly"): while Cash's phrase, Mango's taunt,
 * a grumble or Mango's hurt sounds, the ambience bed and the train ease down 3 dB (120 ms in, 300 ms out).
 */
export const VOICE_DUCK = { db: 3, freshDb: 3, freshMs: 0, attackMs: 120, holdMs: 400, releaseMs: 300, targets: ['ambience', 'trainPass'], untilEnd: true } as const satisfies ContactDuck

/**
 * The double's stamps (pulseThump): each one dips the voices it falls under, Cash's phrase and the crowd's ooh from the
 * quick slap before it, for its 80 ms, so the ear counts two stamps before the swipes. Seed 7 v2double, 300 Hz-4 kHz
 * in 10 ms: the old soft "hup" rose 1-2 dB out of the ooh on the first pulse; the stamp rises 5 dB.
 */
export const PULSE_DUCK = { db: 6, freshDb: 6, freshMs: 0, attackMs: 4, holdMs: 80, releaseMs: 160, targets: ['cashPhrase', 'spectatorOoh', 'catGrumble'] } as const satisfies ContactDuck

/** How late (ms) a play of this cue may arrive and still sound. */
export function lateAllowanceMs(def: Pick<CueDef<never>, 'lateMs' | 'chokeOnTell'>): number {
  return def.lateMs ?? (def.chokeOnTell ? LATE_MS.strict : LATE_MS.lenient)
}

/**
 * What a play's cooldown and voice limit are counted against: the cue, and for a cat's voice (`perCat`) the cat
 * it is, so the two cats never drop or cut off each other's voice.
 */
export function voiceKey(cue: CueName, def: Pick<CueDef<never>, 'perCat'>, params: unknown): string {
  if (!def.perCat) return cue
  const who = (params as { who?: Who } | null | undefined)?.who ?? def.perCat
  return `${cue}:${who}`
}

/** How long (ms) a voice yields to the same cat's next phrase (`CueDef.mouth`). */
export const MOUTH_FADE_MS = 60

/** Cash's own voices that end where his phrase begins (`CueDef.mouth`). */
export const CASH_MOUTH = ['catGrumble:cash', 'catHiss:cash', 'catSpit:cash', 'cashReact'] as const

/** Cash's phrase trim (dB): the takes are levelled to -21 dB phone (loudest 400 ms) in phrases.py. */
export const PHRASE_GAIN_DB = 7

type Registry = { readonly [C in CueName]: CueDef<CueParamMap[C]> }

export const CUES: Registry = {
  lawu: { synth: lawu, bus: 'voice', gainDb: 0, cooldownMs: 60, maxVoices: 3, pitchVar: 0.15, held: false, chokeOnTell: true, renderMs: 260, needs: 'bank' },
  lawuMango: { synth: lawuMango, bus: 'voice', gainDb: 1, cooldownMs: 80, maxVoices: 2, pitchVar: 0.2, held: false, chokeOnTell: true, renderMs: 300, needs: 'bank' },
  // V3: a dry jaw click, no longer the wet gum smack ("Do not add wet mouth samples"): the deli bag's bites (ending.ts).
  // The V1 la-wu chain (?chew=A) plays its own smack inside its synth.
  smack: { synth: jawClick, bus: 'sfx', gainDb: 0, cooldownMs: 40, maxVoices: 3, pitchVar: 1, held: false, chokeOnTell: true, renderMs: 80 },
  ambience: { synth: ambience, bus: 'world', gainDb: 5, cooldownMs: 0, maxVoices: 1, pitchVar: 0, held: true, renderMs: 8000 },
  trainPass: { synth: trainPass, bus: 'world', gainDb: -1, cooldownMs: 8000, maxVoices: 1, pitchVar: 0.3, held: false, renderMs: 6500 },
  growl: { synth: growl, bus: 'voice', gainDb: -2, cooldownMs: 120, maxVoices: 1, pitchVar: 0.3, held: true, maxHoldMs: 8000, chokeOnTell: true, renderMs: 1400, needs: 'bank' },
  charged: { synth: charged, bus: 'sfx', gainDb: -5, cooldownMs: 300, maxVoices: 1, pitchVar: 0, held: false, chokeOnTell: true, renderMs: 600 },
  swipeWhoosh: { synth: swipeWhoosh, bus: 'sfx', gainDb: 4, cooldownMs: 120, maxVoices: 2, pitchVar: 1, held: false, renderMs: 360 },
  duckSwish: { synth: duckSwish, bus: 'sfx', gainDb: -2, cooldownMs: 120, maxVoices: 2, pitchVar: 1, held: false, renderMs: 220 },
  // the paws +0.8 dB with the spray gone (procedural.ts PAW.sprayHz): the limiter keeps them where they were in the band
  slap: { synth: pawSlap, bus: 'sfx', gainDb: 2.6, cooldownMs: 50, maxVoices: 3, pitchVar: 0.8, held: false, renderMs: 120, duck: DUCK.hit },
  collarTick: { synth: collarTick, bus: 'sfx', gainDb: -9, cooldownMs: 60, maxVoices: 2, pitchVar: 1.5, held: false, renderMs: 160 },
  cashReact: { synth: cashReact, bus: 'voice', gainDb: 4, cooldownMs: 150, maxVoices: 1, pitchVar: 0.5, held: false, renderMs: 420, needs: 'bank' },
  mangoHurt: { synth: mangoHurt, bus: 'voice', gainDb: 3, cooldownMs: 300, maxVoices: 1, pitchVar: 0.5, held: false, renderMs: 460, needs: 'bank', duck: VOICE_DUCK },
  struck: { synth: struck, bus: 'sfx', gainDb: 0, cooldownMs: 150, maxVoices: 2, pitchVar: 0.8, held: false, renderMs: 320 },
  finisherWindup: { synth: finisherWindup, bus: 'sfx', gainDb: -1, cooldownMs: 200, maxVoices: 1, pitchVar: 0, held: true, maxHoldMs: 2500, renderMs: 900 },
  // the BIG SLAP on the punch bus (mix.ts): past the limiter, so it stays the biggest hit. -5 dB since its drive's spray
  // rolls off (sfx.ts): 2.7-3.2 dB over the loudest counter slap's 50 ms in 300 Hz-4 kHz in the lesson, v2big and
  // v2double rounds, peaks -1.6 to -2.5 dBFS, and an AAC export of those rounds stays at -1.7 dBTP or under (at -2 dB
  // v2big's reached -0.1 dBTP after the encode)
  finisherSlap: { synth: finisherSlap, bus: 'punch', gainDb: -5, cooldownMs: 300, maxVoices: 1, pitchVar: 0.3, held: false, renderMs: 1000, duck: DUCK.finisher },
  finisherWhiff: { synth: finisherWhiff, bus: 'sfx', gainDb: 1, cooldownMs: 300, maxVoices: 1, pitchVar: 0.5, held: false, renderMs: 780 },
  boxCrash: { synth: boxCrash, bus: 'sfx', gainDb: 0, cooldownMs: 1000, maxVoices: 1, pitchVar: 0.5, held: false, renderMs: 2000 },
  carAlarm: { synth: carAlarm, bus: 'sfx', gainDb: -9, cooldownMs: 3000, maxVoices: 1, pitchVar: 0, held: false, renderMs: 3700 },
  winSting: { synth: winSting, bus: 'music', gainDb: 0, cooldownMs: 1000, maxVoices: 1, pitchVar: 0, held: false, renderMs: 1800 },
  loseSting: { synth: loseSting, bus: 'music', gainDb: -2, cooldownMs: 1000, maxVoices: 1, pitchVar: 0, held: false, renderMs: 2600 },
  sleeperSnore: { synth: sleeperSnore, bus: 'voice', gainDb: 0, cooldownMs: 500, maxVoices: 1, pitchVar: 0, held: true, maxHoldMs: 60000, renderMs: 7000, needs: 'bank' },
  // fired from the director's queue 80 ms after a counter or the finisher, long before the next tell (which still chokes it)
  spectatorOoh: { synth: spectatorOoh, bus: 'sfx', gainDb: 2, cooldownMs: 800, maxVoices: 1, pitchVar: 0.5, held: false, chokeOnTell: true, lateMs: LATE_MS.lenient, renderMs: 1100, needs: 'bank' },
  uiTap: { synth: uiTap, bus: 'ui', gainDb: -10, cooldownMs: 30, maxVoices: 2, pitchVar: 0.5, held: false, renderMs: 100 },
  rematchWhoosh: { synth: rematchWhoosh, bus: 'ui', gainDb: 0, cooldownMs: 400, maxVoices: 1, pitchVar: 0.3, held: false, renderMs: 580 },
  ringOpen: { synth: ringOpen, bus: 'sfx', gainDb: -6, cooldownMs: 300, maxVoices: 1, pitchVar: 0, held: false, chokeOnTell: true, renderMs: 520 },
  // Real cat sounds (sample bank; synth/creatures.ts has the fallbacks). layers.ts puts them on the contacts:
  // Cash spits as his strike lands or whiffs and hisses on his cheap shot, Mango spits on his bap and the
  // finisher and grumbles when the bap is blocked, Cash grumbles behind his guard, both startle at the
  // car alarm, Mango purrs over the win.
  // Each counts its cooldown and voices per cat (`perCat`).
  catHiss: { synth: catHiss, bus: 'voice', gainDb: 0, cooldownMs: 250, maxVoices: 1, perCat: CAT_VOICE.catHiss, pitchVar: 0.6, held: false, renderMs: 900, needs: 'bank' },
  catSpit: { synth: catSpit, bus: 'voice', gainDb: 0, cooldownMs: 120, maxVoices: 2, perCat: CAT_VOICE.catSpit, pitchVar: 0.8, held: false, renderMs: 260, needs: 'bank' },
  catGrumble: { synth: catGrumble, bus: 'voice', gainDb: 0, cooldownMs: 400, maxVoices: 1, perCat: CAT_VOICE.catGrumble, pitchVar: 0.4, held: false, chokeOnTell: true, lateMs: LATE_MS.lenient, renderMs: 700, needs: 'bank', duck: VOICE_DUCK },
  catPurr: { synth: catPurr, bus: 'voice', gainDb: 0, cooldownMs: 1000, maxVoices: 1, perCat: CAT_VOICE.catPurr, pitchVar: 0.3, held: false, renderMs: 1700, needs: 'bank' },
  catStartle: { synth: catStartle, bus: 'voice', gainDb: 0, cooldownMs: 60, maxVoices: 2, perCat: CAT_VOICE.catStartle, pitchVar: 0.6, held: false, renderMs: 450, needs: 'bank' },
  // The bap. growlHold is the windup's rise, ping and shimmer under the open RELEASE TO BAP bar: the ping lands
  // 300 ms after the bar opens, inside the gold zone (280-460 ms), and the director stops it at the zone's end, so
  // silence means too late. The tell chokes it with the growl. Levels measured in seed 7's rounds (docs/CUES.md,
  // "The bap in the round"); not yet heard: louder, the windup's 0.35-2 kHz would crowd the la-wu.
  growlHold: { synth: finisherWindup, bus: 'sfx', gainDb: -5, cooldownMs: 200, maxVoices: 1, pitchVar: 0, held: true, maxHoldMs: 1200, chokeOnTell: true, renderMs: 700 },
  // the release: Mango's quick swing (the duck's zip, panned toward Cash)
  bapSwing: { synth: duckSwish, bus: 'sfx', gainDb: -1, cooldownMs: 100, maxVoices: 2, pitchVar: 1, held: false, renderMs: 220, duck: DUCK.swing },
  // on Cash's cheek: the counter slap's harder variant (the director passes n: 2)
  bapHit: { synth: pawSlap, bus: 'sfx', gainDb: 2.8, cooldownMs: 50, maxVoices: 2, pitchVar: 0.6, held: false, renderMs: 120, duck: DUCK.hit },
  // on his raised paw: a dull, quieter thud on his side, nothing like the slap's crack (at -5 dB a phone heard
  // nothing of it under the swing's tail; now 9 dB under the bap hit)
  bapBlocked: { synth: struck, bus: 'sfx', gainDb: 0, cooldownMs: 100, maxVoices: 1, pitchVar: 1.5, held: false, renderMs: 320 },
  // Cash's cheap shot on Mango's cheek: a cheeky slap on Mango's side (mangoHurt follows, as after a strike)
  cheapShot: { synth: slap, bus: 'sfx', gainDb: 0, cooldownMs: 100, maxVoices: 1, pitchVar: 0.8, held: false, renderMs: 120 },
  // his paw coming up: a soft swish on his side (at -9 dB it vanished under the cheap shot it follows)
  guardUp: { synth: duckSwish, bus: 'sfx', gainDb: -6, cooldownMs: 200, maxVoices: 1, pitchVar: 0.8, held: false, renderMs: 220 },
  // V2. Cash's chew: one whole recorded yowl per breath at its native speed and pitch (synth/phrase.ts), planned by
  // pattern.ts phrasePlan to end before the tell. Its level sits where the V1 chew's did (docs/CUES.md).
  cashPhrase: { synth: cashPhrase, bus: 'voice', gainDb: PHRASE_GAIN_DB, cooldownMs: 120, maxVoices: 1, pitchVar: 0, held: false, chokeOnTell: true, renderMs: 1800, needs: 'phrases', duck: VOICE_DUCK, mouth: CASH_MOUTH, relock: true },
  // Mango's taunt: a short low grumble that leaves Cash room (no meow la-wu any more)
  // +10 dB: the grumble takes are levelled for the layers (+4 / +6 there); at 0 the taunt was -34.3 dB phone alone,
  // under the street. In the loss round (seed 7) its loudest 300 ms is -21.5 / -20.6 dB phone, 3 dB under Cash's
  // phrase (-18.1 / -17.9) and 14 dB over the street alone (-35.5).
  mangoTaunt: { synth: mangoTaunt, bus: 'voice', gainDb: 10, cooldownMs: 300, maxVoices: 1, pitchVar: 0.3, held: false, chokeOnTell: true, renderMs: 420, needs: 'bank', duck: VOICE_DUCK, yieldsTo: ['growl'] },
  // beginner mode: the blocked bap, paw meeting paw (a hollow woody knock), not a slap
  clack: { synth: clack, bus: 'sfx', gainDb: -3, cooldownMs: 60, maxVoices: 2, pitchVar: 0.6, held: false, renderMs: 200 },
  // beginner mode: the double swat's two paw stamps on the hood (pulseThump: each over the street bed by 15-17 dB in
  // 300 Hz-4 kHz, seed 7, and dipping the phrase and the crowd under it; gone before the tell) and Mango dizzy. The
  // dizzy whistle is Mango's own mistake (an early duck, a press while wobbling), which nearly always falls in Cash's
  // warning: choked by the tell it was never heard (V2 review R2-07: -90 dBFS), so it plays through it, soft
  pulseThump: { synth: pulseThump, bus: 'sfx', gainDb: 5, cooldownMs: 120, maxVoices: 2, pitchVar: 0.3, held: false, chokeOnTell: true, renderMs: 240, duck: PULSE_DUCK },
  dizzy: { synth: dizzy, bus: 'sfx', gainDb: -11, cooldownMs: 500, maxVoices: 1, pitchVar: 0.5, held: false, renderMs: 500 },
  paperCrunch: { synth: paperCrunch, bus: 'sfx', gainDb: 2, cooldownMs: 80, maxVoices: 2, pitchVar: 0.8, held: false, renderMs: 300 },
  // V3: every V2 press sounds at once, under what the press then does (the dodge's paw over him, the clack, the hit):
  // a fur whoosh for DUCK, a paw swish for BAP. Never choked by the tell (the duck is the first sound after it), no
  // duck on the mix (a flurry must not pump the street), lenient when late (a press is always heard), a flurry lighter
  // but never silent (`crowd`), and the cooldown only stops a repeat faster than any thumb (tuning.ts audio.pad)
  padDuck: { synth: padDuck, bus: 'sfx', gainDb: 0, cooldownMs: audioTuning.pad.minGapMs, maxVoices: 3, pitchVar: 0.8, held: false, renderMs: 180, crowd: PAD_CROWD },
  padBap: { synth: padBap, bus: 'sfx', gainDb: -1, cooldownMs: audioTuning.pad.minGapMs, maxVoices: 3, pitchVar: 0.8, held: false, renderMs: 150, crowd: PAD_CROWD },
}

export const CUE_NAMES = Object.keys(CUES) as CueName[]

export const isHeld = (cue: CueName): boolean => CUES[cue].held
