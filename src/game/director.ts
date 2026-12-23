// Director: turns the round's event log into acting, camera, sound, HUD flashes and set reactions.
// Everything is anchored to event timestamps (never frame time) so the same log always plays the same
// show: live, at quarter speed, at 30/60/120 Hz and in the instant replay.
//
// Contact-first choreography (cat-performance + comic-audio):
//   counter tap at t → paw lands at t + 110 → hit-pause on both fighters only → dry slap, collar tick
//   + reaction 80–150 ms later. Cash's strike is launched so its contact lands exactly when the dodge
//   window closes; a dodge before then turns the same swing into a whiff that hangs in empty space.
import * as THREE from 'three'
import type { GameEvent } from '../sim/types.ts'
import type { Cast } from '../render/cat/cast.ts'
import { CatActor } from '../render/cat/actor.ts'
import { comWorld, type ClipName } from '../render/cat/actions.ts'
import { restPoints, type CameraRig } from '../render/camera.ts'
import type { FlashKind, FlashOpts } from '../hud/types.ts'
import { PHRASE_TIMING, chewPattern, mangoTaunt, phrasePlan, type ChewBeat } from '../audio/pattern.ts'
import { PHRASE_LENGTHS, PhraseQueue, chewMode, jawTrack } from '../audio/chew.ts'
import { Rng } from '../sim/rng.ts'
import { Spring } from '../render/cat/springs.ts'
import { rules, round as R, feel, acting, actingV2, bap as BAP, flow, ending as ENDING } from '../tuning.ts'
import layout from '../render/layout.json'
import { Ending } from './ending.ts'
import { V2Director, type V2Port } from './director-v2.ts'
import type { FxWarn } from '../render/fx/layer.ts'

export interface AudioPort {
  play(cue: string, atSimMs: number, params?: Record<string, unknown>): unknown
  stop?(handle: unknown, atSimMs?: number): void
  duckAmbience?(atSimMs: number, depthDb: number, ms: number): void
  /** Chop the la-wu and duck the world bus on the tell timestamp. */
  tell?(atSimMs: number, holdMs?: number, depthDb?: number): void
  stopAll?(atSimMs?: number): void
}
export interface HudPort {
  flash(kind: FlashKind, opts?: FlashOpts): void
}
export interface SetHandles {
  named: Map<string, THREE.Object3D>
}

export interface DirectorOptions {
  audio?: AudioPort | null
  hud?: HudPort | null
  set?: SetHandles | null
  reducedMotion?: boolean
  /** Replay: reverse angles, no HUD flashes. */
  replay?: boolean
}

/** Presentation beats after the round ends (ms of show time). */
export const SHOW = {
  koSlowMo: 0.32,
  koSlowMoMs: 260,
  sleeperDelayMs: 2300,
  victoryDelayMs: 420,
  counterCamMs: 170,
  counterCamHoldMs: 420,
  counterCamBackMs: 560,
  /** Finisher hold: the drift from the counter framing to the finisher framing. */
  finisherCamMs: 520,
  /** Attract demo: how long the establishing shot holds before the push in to the title lens. */
  titleHoldMs: 560,
  /** Chew close-up (concept 01): the lens eases in on both faces as a chew starts. */
  chewCamMs: 620,
  /** Tell: a fast push in to the low tell lens on Cash's windup (silence + push = the cue). */
  tellCamMs: 240,
  /** Dodge or struck: snap back to the combat lens so the duck and the recoil stay whole in frame. */
  recoilCamMs: 220,
  /** KO close-up: the aim leans this far onto Cash (0..1); the lens slides sideways with him (share of his
   *  travel per axis, never down into the car). The box-pile lens takes over this long after the launch. */
  koFrontAim: 1,
  koFrontDolly: [0.6, 0, 0.2] as V3,
  /** KO close-up framing. At the contact Mango's head is a hand's width from Cash's on screen, so the close-up
   *  either holds her whole or starts with her wholly out of frame (only her paw, chain and the gold swoosh): the
   *  aim point sits this far right of and below Cash's body, and the cut waits this long after the launch (show
   *  time; inside the slow-mo 10 ms is two frames), while the finisher lens still holds Cash. Before, the cut
   *  landed with 15 to 17 px of her head past the left edge at 360, 390 and 430 wide; now her head is at least
   *  7 px out and Cash's at least 22 px in. */
  koFrontOffset: [0.09, -0.04, 0] as V3,
  koFrontCutMs: 10,
  koBoxesCutMs: 420,
  /** KO box-pile lens: aim and dolly onto Cash for the crash; how long the aim takes to settle after the cut. */
  koBoxesAim: 1,
  koBoxesDolly: [0.4, 0.5, 0] as V3,
  koBoxesAimMs: 0,
  /** Reduced motion: the last still (the box pile) cuts in this long after the launch (show time). */
  koStillCMs: 520,
  /** Loss: the knock-off framing (both cats, Mango's slide); the deli bag and the cut back to Cash are the ending's. */
  lossKnockMs: 300,
  /** Tie: the ease back at the car alarm (both startled cats whole, headroom for the jump). */
  tieCamMs: 320,
  /** The El train is rescheduled to run through the sleeper or car-alarm shot (both look up the street at the El)
   *  this long after it starts, if it has not run yet this round. */
  trainResultMs: 600,
  /** Bap (concept 12): Cash's guard paw comes up this long after the bap that landed (his struck take first: the
   *  contact is at +110), and this long after the cheap shot that answered a block (the swat lands and holds). */
  guardRaiseMs: 260,
  guardReraiseMs: 150,
  /** The zone's sound (growlHold) is told to stop this long before the gold zone ends, at the zone's end. */
  zoneStopLeadMs: 60,
  /** Mango's body recoil on the cheap shot, a share of the struck take's (the head snap stays whole): it lands in the
   *  close chew lens, where Mango's head rests about 21 px inside the left edge and the full recoil carries it out
   *  past it (e2e readability 'cheap-shot-recoil'; 0.15 keeps every head 9.7 px or more inside at 360 x 800). */
  cheapRecoil: 0.15,
} as const

const STRIKE_REACH = 110
const SLAP_CONTACT = acting.slap.contactMs
const FINISHER_CONTACT = 85
type V3 = [number, number, number]
const v3 = (a: number[]) => new THREE.Vector3(a[0], a[1], a[2])

interface Timed {
  t: number
  fn: () => void
  seq: number
}

interface BoxBody {
  obj: THREE.Object3D
  home: THREE.Vector3
  homeQ: THREE.Quaternion
  vel: THREE.Vector3
  spin: THREE.Vector3
  active: boolean
  rest: boolean
}

/** V2: the breath between Cash's reaction yelp and the phrase re-planned after it (Director.reactRoom), ms. */
const REACT_GAP_MS = 40
/** A phrase stopped early fades out this long (synth/phrase.ts: its 25 ms cut), ms. */
const PHRASE_CUT_MS = 25

export class Director {
  readonly cast: Cast
  readonly cam: CameraRig
  audio: AudioPort | null
  hud: HudPort | null
  set: SetHandles | null
  reducedMotion: boolean
  replay: boolean
  /**
   * Attract demo behind the title (art 02): each loop opens on the establishing shot (the deli, its awning
   * and the spectators), then rests on the title lens (both cats whole above the title, which sits over the
   * grille, the street and the El behind) instead of the combat lens. No counter pull-back: the title lens
   * already frames the punch.
   */
  attract = false

  // show clock: equals sim time until a KO slow-mo stretches it
  private slowFrom = Infinity
  private beatSlowFrom = Infinity
  private beatSlowMs = 0
  private beatSlowRate = 1
  private queue: Timed[] = []
  private seq = 0
  private seed = 1
  private rng = new Rng(1)
  private beats: ChewBeat[] = []
  private beatIx = 0
  private beatHandles: unknown[] = []
  /**
   * V2: Cash's planned phrases for the chew (whole recorded yowls), scheduled just ahead like the beats were; one
   * whose play was dropped or fell in a silent catch-up is joined mid-take (audio/chew.ts PhraseQueue).
   */
  private voice = new PhraseQueue()
  /** The takes Cash used in his last chew this round (the next chew uses others, if they fit). */
  private lastTakes: number[] = []
  /** V2: Mango's taunt this chew (sim ms), for one voice at a time (V2Port.voiceBusy). */
  private tauntSpan: { t: number; end: number } | null = null
  private growlHandle: unknown = null
  private windupHandle: unknown = null
  /** The gold zone's sound under the RELEASE TO BAP bar (held: stopped at the zone's end or the growl's). */
  private zoneHandle: unknown = null
  /** Landing time of the cheap shot whose swat has started (NaN: none). */
  private cheapFor = Number.NaN
  /** The guardUp (its sim time) whose raise is pending or showing (NaN once it drops). */
  private guardFor = Number.NaN
  /** Chews resumed after a guard this round (their la-wu beats get their own seeds). */
  private resumeK = 0
  private tellT = NaN
  private strikeStartT = NaN
  private dodged = false
  private chewStartT = NaN
  private chewEndT = NaN
  private lastTension = 0
  private lastContact = -Infinity
  private koPending = false
  /** The camera is pulled back for a counter exchange (art 05) and must ease back in afterwards. */
  private counterCam = false
  private chargeGlowT = -Infinity
  private readonly bounce = new Spring(5.2, 0.32)
  private lastShow = 0
  private boxes: BoxBody[] = []
  private train: { obj: THREE.Object3D; start: number; z0: number } | null = null
  private trainAt = Infinity
  private alarmUntil = -Infinity
  private alarmStart = 0
  /** Nerve as the HUD should show it: drops on the visible contact, not at exchange resolution. */
  readonly nerveShown: { mango: number; cash: number } = { mango: R.nerve, cash: R.nerve }
  /** Outcome flags read by the driver for the HUD. */
  resultShown = false
  sleeperPlanned = false
  sleeperRevealed = false
  outcome: 'win' | 'loss' | 'tie' | null = null
  /** Show time the result appeared (HUD sync). */
  resultAt = NaN
  /** The ending's hood contact and result gags (src/game/ending.ts). */
  readonly ending: Ending
  /** This round runs the V2 beginner duel (roundStart.controls): its events are acted by `v2a` (director-v2.ts). */
  private v2 = false
  /** A V2 round that opens with the first-minute lesson: its first step plays during the intro, so no crane. */
  private v2Lesson = false
  private readonly v2a: V2Director

  constructor(cast: Cast, cam: CameraRig, opts: DirectorOptions = {}) {
    this.cast = cast
    this.cam = cam
    this.audio = opts.audio ?? null
    this.hud = opts.hud ?? null
    this.set = opts.set ?? null
    this.reducedMotion = opts.reducedMotion ?? false
    this.replay = opts.replay ?? false
    this.collectBoxes()
    this.ending = new Ending({
      cast,
      cam,
      set: this.set,
      reducedMotion: () => this.reducedMotion,
      replay: () => this.replay,
      attract: () => this.attract,
      show: (t) => this.show(t),
      at: (t, fn) => this.at(t, fn),
      act: (a, clip, t, data) => this.act(a, clip, t, data),
      cue: (name, t, params) => this.cue(name, t, params),
    })
    this.v2a = new V2Director(this.v2Port())
  }

  /** The shot the camera rests on between beats (V2: the still duel framing, both cats whole). */
  private get home(): 'combat' | 'title' | 'duel' {
    return this.attract ? 'title' : this.v2 ? 'duel' : 'combat'
  }

  /** Real fights get the close framing (chew close-up, tell push, recoil pull-back); the attract demo keeps the
   *  title lens and the instant replay keeps its own angles. V2 keeps the lens still through the decision. */
  private get closeCam(): boolean {
    return !this.replay && !this.attract && !this.v2
  }

  /**
   * V2's duel lens framed from the fighters themselves (concept 02, layout.json cameras.duel.fit): both cats' rest
   * bodies where they stand, with headroom for Cash's cocked paw and Mango's rear-up, fill the frame's safe rectangle
   * (daylight under the top bar, clear of the callout and the pads, inside both edges) at every aspect. Classic rounds
   * keep their authored lenses. Recomputed each round, so stockier or longer meshes refit by themselves.
   */
  private fitDuel(): void {
    const f = layout.cameras.duel.fit
    if (!this.v2) {
      for (const n of ['duel', 'boop', 'bigSlap'] as const) this.cam.setFit(n, null)
      return
    }
    // A 9:16 reel is width-limited by the rumps (pelvis at ±0.50 m). Frame the heads, chests and front paws so
    // both faces fill the phone; tails and hindquarters may run off the edge, as Cash's tail does in concept 02.
    const hero = (b: string) => !/^(tail|pelvis|spine|thigh_|shin_|hock_|foot_)/.test(b)
    const pts = restPoints(this.cast.cash.holder, restPoints(this.cast.mango.holder, [], hero), hero)
    if (pts.length === 0) return
    // headroom over the highest point (Cash's cocked paw, Mango's rear-up)
    let top = pts[0]!
    for (const p of pts) if (p.y > top.y) top = p
    pts.push(top.clone().setY(top.y + f.headroomM))
    this.cam.setFit('duel', pts, f)
    // the punch-ins on Cash's face (the lesson's boop, the big slap's) frame his head where it now stands
    const head = restPoints(this.cast.cash.holder, [], (b) => /^(head|jaw|ear_|lid_|eye_|whisker_)/.test(b), 2)
    this.cam.setFit('boop', head, layout.cameras.boop.fit)
    this.cam.setFit('bigSlap', head, layout.cameras.bigSlap.fit)
  }

  /**
   * A V2 press as the app took it, after the round judged it (V3 pass 1: every press shows on Mango). Returns the clip
   * it asked for, or null when the round's events act it. Wiring (src/game/app.ts v2Press, after feed()): one call.
   */
  press(kind: 'duck' | 'bap', t: number): string | null {
    return this.v2 ? this.v2a.press(kind, t) : null
  }

  /** What the V2 presentation uses of this director (director-v2.ts). */
  private v2Port(): V2Port {
    const d = this
    return {
      get cast() {
        return d.cast
      },
      get cam() {
        return d.cam
      },
      get reducedMotion() {
        return d.reducedMotion
      },
      get replay() {
        return d.replay
      },
      get attract() {
        return d.attract
      },
      get koPending() {
        return d.koPending
      },
      get ended() {
        return d.outcome !== null
      },
      get lastContact() {
        return d.lastContact
      },
      set lastContact(t: number) {
        d.lastContact = t
      },
      act: (a, clip, t, data) => d.act(a, clip, t, data),
      at: (t, fn) => d.at(t, fn),
      cue: (name, t, params) => d.cue(name, t, params),
      stopCue: (h, t) => {
        if (h) d.audio?.stop?.(h, t)
      },
      show: (t) => d.show(t),
      contact: (t, attacker, victim, clip, data, dir, kick) => d.contact(t, attacker, victim, clip, data, dir, kick),
      silence: (t) => d.tellSilence(t),
      voiceBusy: (from, to) => {
        // Cash's planned phrases, as far as they sound: a cut chew (chew.end) dropped the later ones and stopped any
        // still going
        const chew = d.cast.cash.chew
        const voice = chew?.voice ?? []
        if (voice.some((tr) => tr.t < chew!.end && tr.t < to && Math.min(tr.end, chew!.end + 60) > from)) return true
        const m = d.tauntSpan
        return m !== null && m.t < to && m.end > from
      },
      reactRoom: (r, ms) => d.reactRoom(r, ms),
      voiceUntil: (end) => d.voiceUntil(end),
      spectatorsOoh: (k, skip) => d.spectatorsOoh(k, skip),
      spectatorLateDuck: (t) => d.spectatorLateDuck(t),
      chainKick: (k) => d.chainKick(k),
      bounceKick: (k) => d.bounceKick(k),
      glint: (t) => {
        d.chargeGlowT = t
      },
      rand: () => d.rng.next(),
      beatSlow: (t, ms, rate) => d.beatSlow(t, ms, rate),
    }
  }

  /** V2: Cash's warning on screen (show ms) for the fx trail (fx/layer.ts FxClock.warn). */
  warn(): FxWarn | null {
    const w = this.v2 ? this.v2a.warn : null
    if (!w) return null
    return { from: this.show(w.from), until: w.until === Infinity ? Infinity : this.show(w.until), swipe: w.swipe }
  }

  /** V2's warning silence at t: the jaw stops on it, then the tell's own silence (tellQuiet, shared with classic). */
  private tellSilence(t: number): void {
    const cash = this.cast.cash
    cash.chew = cash.chew ? { ...cash.chew, end: Math.min(cash.chew.end, t) } : null
    if (this.chewEndT > t) this.chewEndT = t
    this.tellQuiet(t)
  }

  /**
   * The tell is SILENCE (classic tellStart and the V2 warning): Cash's phrases and la-wu beats not yet scheduled are
   * dropped and the scheduled ones stop from t (cancelBeats: the phrase plan already ends each whole take 10-190 ms
   * before the tell), then tell() chokes what is still sounding and ducks the street.
   */
  private tellQuiet(t: number): void {
    this.cancelBeats(t)
    if (this.audio?.tell) this.audio.tell(t, 520, -10)
    else this.audio?.duckAmbience?.(t, -10, 520)
  }

  /** Cash's body centre in flight (between pelvis and head): steadier than the tumbling head, and it keeps the
   *  face inside a frame built around it. */
  private cashBody(out = new THREE.Vector3()): THREE.Vector3 {
    const rig = this.cast.cash.rig
    return rig.worldPos('pelvis', out).lerp(rig.worldPos('head', this.tmpV), 0.55)
  }
  private readonly tmpV = new THREE.Vector3()
  private readonly followV = new THREE.Vector3()
  /** Scratch for spectatorLateDuck's screen tests. */
  private readonly lateV = new THREE.Vector3()

  // ── clock ──────────────────────────────────────────────────────────────
  /** Map a sim timestamp to show time. */
  show(t: number): number {
    if (this.beatSlowFrom !== Infinity && t > this.beatSlowFrom && (this.slowFrom === Infinity || t <= this.slowFrom)) {
      const len = this.beatSlowMs / this.beatSlowRate
      if (t <= this.beatSlowFrom + len) return this.beatSlowFrom + (t - this.beatSlowFrom) * this.beatSlowRate
      return this.beatSlowFrom + this.beatSlowMs + (t - this.beatSlowFrom - len)
    }
    if (t <= this.slowFrom) return t
    const slowSimLen = SHOW.koSlowMoMs / SHOW.koSlowMo
    if (t <= this.slowFrom + slowSimLen) return this.slowFrom + (t - this.slowFrom) * SHOW.koSlowMo
    return this.slowFrom + SHOW.koSlowMoMs + (t - this.slowFrom - slowSimLen)
  }

  /** Brief comic slow-mo (big slap). KO slow-mo still owns the clock once it starts. */
  beatSlow(t: number, ms: number, rate: number): void {
    this.beatSlowFrom = t
    this.beatSlowMs = ms
    this.beatSlowRate = rate
  }

  /** Inverse of show(): the sim time at which show time `st` is reached. */
  simOf(st: number): number {
    if (this.beatSlowFrom !== Infinity && st > this.beatSlowFrom && (this.slowFrom === Infinity || st <= this.slowFrom)) {
      if (st <= this.beatSlowFrom + this.beatSlowMs) return this.beatSlowFrom + (st - this.beatSlowFrom) / this.beatSlowRate
      return this.beatSlowFrom + this.beatSlowMs / this.beatSlowRate + (st - this.beatSlowFrom - this.beatSlowMs)
    }
    if (st <= this.slowFrom) return st
    if (st <= this.slowFrom + SHOW.koSlowMoMs) return this.slowFrom + (st - this.slowFrom) / SHOW.koSlowMo
    return this.slowFrom + SHOW.koSlowMoMs / SHOW.koSlowMo + (st - this.slowFrom - SHOW.koSlowMoMs)
  }

  /** Bring Mango back down onto all fours from sim time `t`. */
  private endRear(t: number): void {
    const mango = this.cast.mango
    const r = mango.instance('rear')
    if (r) r.data.until = mango.localTime(r, this.show(t))
  }

  /** Cash stops dreading the finisher (released or expired) from sim time `t`. */
  private endDread(t: number): void {
    const cash = this.cast.cash
    const d = cash.instance('dread')
    if (d && d.data.release === undefined) d.data.release = cash.localTime(d, this.show(t))
  }

  /** Keep Mango up on his hind legs (art 05) until sim time `untilT`; starts the rear if he is down. */
  private rearUntil(t: number, untilT: number): void {
    const mango = this.cast.mango
    const r = mango.instance('rear')
    const live = r && mango.localTime(r, this.show(t)) < ((r.data.until as number | undefined) ?? 460) + 300
    if (r && live) r.data.until = Math.max((r.data.until as number | undefined) ?? 0, mango.localTime(r, this.show(untilT)))
    else this.act(mango, 'rear', t, { until: Math.max(120, this.show(untilT) - this.show(t)) })
  }

  /** Start a clip at sim time t (converted to show time). */
  private act(a: CatActor, clip: ClipName, t: number, data: Record<string, unknown> = {}): void {
    a.play(clip, this.show(t), data)
  }

  private at(t: number, fn: () => void): void {
    this.queue.push({ t, fn, seq: this.seq++ })
    this.queue.sort((a, b) => a.t - b.t || a.seq - b.seq)
  }

  private cue(name: string, t: number, params?: Record<string, unknown>): unknown {
    return this.audio ? this.audio.play(name, t, params) : null
  }

  private flash(kind: FlashKind, opts?: FlashOpts): void {
    if (!this.replay) this.hud?.flash(kind, opts)
  }

  private get pause(): { hitPauseMs: number; recoilMs: number } {
    return feel.presets[feel.preset]
  }

  // ── events ─────────────────────────────────────────────────────────────
  handle(e: GameEvent): void {
    const { mango, cash } = this.cast
    if (e.type === 'roundStart') {
      this.v2 = e.controls === 'beginner'
      this.v2Lesson = this.v2 && Boolean(e.lesson)
      // V2's fighting crouch (actingV2.crouch): beginner rounds only, classic keeps V1's stance
      mango.crouchK = this.v2 ? 1 : 0
      cash.crouchK = this.v2 ? 1 : 0
    }
    // V2 rounds: the beginner duel's own acting first (director-v2.ts); what it leaves (the chew, the ending) runs below
    if (this.v2 && this.v2a.handle(e)) return
    this.handleShared(e, mango, cash)
    if (this.v2) this.v2a.after(e)
  }

  private handleShared(e: GameEvent, mango: CatActor, cash: CatActor): void {
    switch (e.type) {
      case 'roundStart':
        this.reset(e.t, e.seed, e.introMs)
        break
      case 'chewStart': {
        this.chewStartT = e.t
        this.chewEndT = e.t + e.durationMs
        this.dodged = false
        this.strikeStartT = NaN
        this.tellT = NaN
        // concept 01: ease in on both faces for the chew (Cash favoured, Mango still whole on the left)
        if (this.closeCam && !this.outcome) this.cam.move('chew', this.show(e.t), SHOW.chewCamMs, 'inOut')
        // Mango's taunt (head roll 24° / 320 ms); Cash answers slower. V2 (B, C): Mango grumbles low and short first
        // and Cash answers with one whole yowl that ends before the tell; V1 (A): Mango's la-wu, Cash's la-wu beats.
        const v1 = chewMode() === 'A'
        const tauntT = e.t + (e.ex === 0 ? (v1 ? 260 : 80) : 180 + this.rng.range(0, 260))
        const taunt = e.ex === 0 || this.rng.next() < 0.55
        if (v1) {
          this.beats = chewPattern(e.t, e.durationMs, this.seed * 31 + e.ex, { startIntensity: Math.min(0.6, 0.28 + 0.08 * e.ex) })
          this.beatIx = 0
          cash.chew = { start: e.t, end: e.t + e.durationMs, beats: this.beats, ex: e.ex }
          if (taunt && tauntT + 760 < this.chewEndT) {
            this.act(mango, 'taunt', tauntT)
            for (const b of mangoTaunt(tauntT, this.seed + e.ex)) this.cue('lawuMango', b.t, { syllable: b.syllable, intensity: b.intensity, pitch: b.pitch, durMs: b.durMs })
            this.act(cash, 'answerTilt', tauntT + acting.rivalOffsetMs)
          }
        } else {
          const m = this.planVoice(e.t, e.durationMs, this.seed * 31 + e.ex, e.ex, taunt ? tauntT : null)
          this.tauntSpan = m ? { t: m.t, end: m.t + m.durMs } : null
          if (m) {
            this.act(mango, 'taunt', m.t)
            this.cue('mangoTaunt', m.t, { durMs: m.durMs })
            this.act(cash, 'answerTilt', m.t + acting.rivalOffsetMs)
          }
        }
        // one spectator unconsciously chews along
        if (e.ex >= 1 && this.cast.spectators.length) {
          const s = this.cast.spectators[Math.floor(this.rng.next() * this.cast.spectators.length)]!
          this.act(s, 'chewAlong', e.t + 200)
        }
        break
      }
      case 'growlStart':
        this.act(mango, 'growl', e.t, { charged: false })
        this.growlHandle = this.cue('growl', e.t)
        break
      case 'growlStop': {
        const g = mango.instance('growl')
        if (g) {
          g.data.release = mango.localTime(g, this.show(e.t))
          // the clip is spent once its release blend finishes
          this.at(e.t + 160, () => {
            if (mango.instance('growl') === g) mango.stop('growl')
          })
        }
        if (this.growlHandle) this.audio?.stop?.(this.growlHandle, e.t)
        this.growlHandle = null
        this.stopZone(e.t)
        // let go before the gold zone, cancelled, or the tell closed the bar: the cocked paw goes back down (a
        // growl that ends in the bap swings it instead: the bap event follows at the same time)
        if (e.reason !== 'bap') {
          const b = mango.instance('bap')
          if (b && b.data.swing === undefined && b.data.drop === undefined) {
            b.data.drop = Math.max(0, mango.localTime(b, this.show(e.t)))
            this.at(e.t + acting.bap.dropMs + 40, () => {
              if (mango.instance('bap') === b) mango.stop('bap')
            })
          }
        }
        break
      }
      case 'barOpen': {
        // RELEASE TO BAP: the near paw cocks up off the hood and waits for the release. Under the bar the windup's
        // rise and ping (300 ms in: inside the gold zone) and silence from the zone's end: too late.
        this.act(mango, 'bap', e.t)
        this.stopZone(e.t)
        const h = this.cue('growlHold', e.t)
        this.zoneHandle = h
        const end = e.t + e.zoneEndMs
        if (h)
          this.at(end - SHOW.zoneStopLeadMs, () => {
            if (this.zoneHandle === h) this.stopZone(end)
          })
        break
      }
      case 'bap':
        this.bap(e.t, e.outcome, e.nerve.cash)
        break
      case 'guardUp': {
        // the paw comes up once the struck take has peaked, or once the swat that answered a block has held
        const at = e.t + (this.cheapFor === e.t ? SHOW.guardReraiseMs : SHOW.guardRaiseMs)
        const id = e.t
        this.guardFor = id
        this.at(at, () => {
          if (this.guardFor !== id || this.outcome) return
          this.act(cash, 'guard', at)
          this.cue('guardUp', at)
        })
        break
      }
      case 'guardDown': {
        this.guardFor = Number.NaN
        const g = cash.instance('guard')
        if (g && g.data.until === undefined) g.data.until = Math.max(0, cash.localTime(g, this.show(e.t)))
        break
      }
      case 'chewResume': {
        // he drops the paw and chews on (the rest of the chew the bap cut), a notch more worked up
        this.chewStartT = e.t
        this.chewEndT = e.t + e.durationMs
        this.resumeK++
        if (chewMode() === 'A') {
          this.beats = chewPattern(e.t, e.durationMs, this.seed * 31 + e.ex + 977 * this.resumeK, { startIntensity: Math.min(0.75, 0.45 + 0.08 * e.ex) })
          this.beatIx = 0
          cash.chew = { start: e.t, end: e.t + e.durationMs, beats: this.beats, ex: e.ex }
        } else this.planVoice(e.t, e.durationMs, this.seed * 31 + e.ex + 977 * this.resumeK, e.ex, null)
        this.dodged = false
        this.strikeStartT = Number.NaN
        this.tellT = Number.NaN
        break
      }
      case 'flinch':
        // Cash read the early swipe (the preSwipe flinch already played): he stops chewing and cheap-shots him
        this.cutChew(e.t)
        this.flash('tooEarly')
        this.planCheap(e.t)
        break
      case 'cheapShot': {
        const t = e.t
        this.startCheap(t)
        this.contact(t, cash, mango, 'struck', { body: SHOW.cheapRecoil }, -1, false)
        this.nerveShown.mango = Math.min(this.nerveShown.mango, e.nerve.mango)
        this.cue('cheapShot', t)
        this.cue('collarTick', t + 95)
        this.cue('mangoHurt', t + 120)
        this.flash('cheapShot', { cause: e.cause })
        this.bounceKick(0.3)
        this.at(t + 110, () => this.spectatorsOoh(0.8))
        break
      }
      case 'charged': {
        this.act(mango, 'charged', e.t)
        const g = mango.instance('growl')
        if (g) g.data.charged = true
        this.cue('charged', e.t)
        this.chargeGlowT = e.t
        this.flash('charged')
        this.chainKick(0.6)
        break
      }
      case 'tellStart': {
        this.tellT = e.t
        cash.chew = cash.chew ? { ...cash.chew, end: e.t } : null
        // the tell is SILENCE: chop the la-wu on the tell timestamp and duck the street
        this.tellQuiet(e.t)
        this.act(cash, 'tellWindup', e.t)
        // the push in: a fast move to the low tell lens in fights, the gentle FOV push in the demo and replay
        if (this.closeCam) this.cam.move('tell', this.show(e.t), SHOW.tellCamMs, 'out')
        else this.cam.setPush(1)
        // the strike is timed so its contact lands when the window (plus grace) closes
        const strikeT = e.t + rules.dodge + R.graceMs - STRIKE_REACH
        this.at(strikeT, () => {
          if (Number.isNaN(this.strikeStartT) && !this.dodged) this.startStrike(strikeT, false)
        })
        for (const s of this.cast.spectators) this.act(s, 'flinch', e.t + 60 + this.rng.range(0, 90))
        break
      }
      case 'preSwipe':
        this.act(mango, 'flinch', e.t)
        this.act(cash, 'browRaise', e.t + 140)
        break
      case 'dodge': {
        this.dodged = true
        this.act(mango, 'duck', e.t, { until: 380 })
        this.cue('duckSwish', e.t)
        this.cam.setPush(0)
        if (this.closeCam) this.cam.move('combat', this.show(e.t), SHOW.recoilCamMs, 'out')
        if (Number.isNaN(this.strikeStartT)) this.startStrike(Math.max(e.t, this.tellT + 120), true)
        else {
          const s = cash.instance('strike')
          if (s) s.data.whiffAt = cash.localTime(s, e.t)
        }
        this.flash('perfectDodge')
        this.at(this.strikeStartT + STRIKE_REACH + 120, () => this.spectatorsOoh(0.6))
        break
      }
      case 'struck': {
        const t = e.t
        this.cam.setPush(0)
        if (this.closeCam) this.cam.move('combat', this.show(t), SHOW.recoilCamMs, 'out')
        if (Number.isNaN(this.strikeStartT)) this.startStrike(t - STRIKE_REACH, false)
        this.contact(t, cash, mango, 'struck', { late: e.late }, -1)
        this.nerveShown.mango = e.nerve.mango
        this.cue('struck', t)
        this.cue('collarTick', t + 95)
        this.cue('mangoHurt', t + 120)
        this.flash('struck', { late: e.late })
        if (e.late) this.act(mango, 'duck', t + 170, { until: 260 })
        this.act(cash, 'browRaise', t + 420)
        this.bounceKick(0.35)
        this.at(t + 110, () => this.spectatorsOoh(1))
        break
      }
      case 'counterTap': {
        // both counters with the near paw on Cash's near cheek (art 05), so each slap lands in the lens: the
        // second re-cocks from the first's hold (a visible retract) and lands again
        const side = 'R'
        // pop out of the duck into the slap
        const duck = mango.instance('duck')
        if (duck) {
          duck.data.until = Math.min((duck.data.until as number | undefined) ?? 380, mango.localTime(duck, this.show(e.t)))
          duck.data.releaseMs = 80
        }
        const prev = mango.instance('slap')
        if (prev && prev.data.yieldAt === undefined) prev.data.yieldAt = mango.localTime(prev, this.show(e.t))
        this.act(mango, 'slap', e.t, { side, n: e.n })
        // up on the hind legs for the exchange (art 05), down again after the last slap's hold
        this.rearUntil(e.t, e.t + SLAP_CONTACT + 300)
        // the punch needs room: pull back to the art 05 framing (deli left, El right, both cats whole)
        if (e.n === 1 && !this.replay && !this.attract) {
          this.cam.move('counter', this.show(e.t), SHOW.counterCamMs, 'out')
          this.counterCam = true
        }
        const c = e.t + SLAP_CONTACT
        this.lastContact = c
        this.at(c, () => {
          // the slap knocks Cash out of a whiffed swing: the hanging paw snaps back instead of floating on
          const st = cash.instance('strike')
          if (st && st.data.whiffAt !== undefined) {
            const local = cash.localTime(st, this.show(c))
            const hang = (st.data.hangMs as number | undefined) ?? 520
            if (local < STRIKE_REACH + hang) {
              st.data.hangMs = Math.max(0, local - STRIKE_REACH)
              st.data.backMs = 170
            }
          }
          this.contact(c, mango, cash, 'hitReact', { side: 'L', n: e.n }, 1)
          this.nerveShown.cash = Math.max(0, this.nerveShown.cash - 1)
          this.cue('slap', c, { n: e.n })
          this.cue('collarTick', c + 90)
          this.cue('cashReact', c + 110)
          this.flash(e.n === 1 ? 'counter1' : 'counter2')
          this.bounceKick(0.18)
          this.chainKick(0.8)
          if (e.n === 2) this.at(c + 90, () => this.spectatorsOoh(1))
        })
        break
      }
      case 'finisherOpen':
        this.act(cash, 'flinch', e.t + 60)
        this.cam.setPush(0.6)
        this.cue('ringOpen', e.t + 30)
        break
      case 'finisherPress': {
        // the windup takes the paw from a slap still retracting (it blends out of it, actions.finisherWindup)
        const sl = mango.instance('slap')
        if (sl && sl.data.yieldAt === undefined) sl.data.yieldAt = mango.localTime(sl, this.show(e.t))
        this.act(mango, 'finisherWindup', e.t)
        this.rearUntil(e.t, e.t + 60000)
        this.windupHandle = this.cue('finisherWindup', e.t)
        // the twist swings the chain; Cash sees it coming; from the counter framing the lens drifts over to
        // Mango while the thumb holds, so the cocked paw (up and back) stays in frame with Cash's face
        this.chainKick(0.6)
        this.act(cash, 'dread', e.t + 90)
        if (this.counterCam) this.cam.move('finisher', this.show(e.t), SHOW.finisherCamMs, 'inOut')
        // the release window opens: the chain jumps with the "now" pop (the windup sound pings here too)
        const ready = e.t + rules.min
        this.at(ready, () => {
          if (mango.has('finisherWindup')) this.chainKick(0.5)
        })
        break
      }
      case 'finisherRelease': {
        if (this.windupHandle) this.audio?.stop?.(this.windupHandle, e.t)
        this.windupHandle = null
        this.endDread(e.t)
        this.cam.setPush(0)
        this.endRear(e.t + (e.success ? FINISHER_CONTACT + 260 : 120))
        if (e.success) {
          this.act(mango, 'finisherSwing', e.t)
          const c = e.t + FINISHER_CONTACT
          this.lastContact = c
          this.at(c, () => {
            const heavy = feel.presets.heavy
            mango.freeze(this.show(c), heavy.hitPauseMs)
            cash.freeze(this.show(c), heavy.hitPauseMs)
            if (!this.koPending) this.act(cash, 'hitReact', c, { side: 'L', big: true })
            this.nerveShown.cash = Math.max(0, this.nerveShown.cash - 2)
            cash.jolt(-90, -160, 1.2)
            this.cue('finisherSlap', c)
            this.cue('cashReact', c + 130, { variant: 'mrrow' })
            this.cue('collarTick', c + 100)
            this.cam.kick(1, 0.3, 1)
            this.flash('finisherSuccess')
            this.bounceKick(0.7)
            this.chainKick(1.2)
            this.at(c + 80, () => this.spectatorsOoh(1))
          })
        } else {
          this.act(mango, 'finisherWhiff', e.t)
          this.cue('finisherWhiff', e.t + 40)
          this.flash('finisherMiss')
          this.act(cash, 'browRaise', e.t + 380)
        }
        break
      }
      case 'finisherExpire':
        this.endRear(e.t + 80)
        this.endDread(e.t)
        if (this.windupHandle) this.audio?.stop?.(this.windupHandle, e.t)
        this.windupHandle = null
        this.cam.setPush(0)
        if (e.pressed) {
          this.act(mango, 'finisherWhiff', e.t)
          this.cue('finisherWhiff', e.t + 40)
          this.flash('finisherMiss')
        }
        this.act(cash, 'browRaise', e.t + 200)
        break
      case 'exchangeEnd': {
        const n = { ...e.nerve }
        const settle = Math.max(e.t, this.lastContact)
        this.at(settle, () => {
          this.nerveShown.mango = n.mango
          this.nerveShown.cash = n.cash
        })
        // ease back in to read the faces for the next chew, unless this exchange ended the round
        this.at(settle + SHOW.counterCamHoldMs, () => {
          if (!this.counterCam || this.koPending || this.outcome) return
          this.counterCam = false
          this.cam.move(this.home, this.show(settle + SHOW.counterCamHoldMs), SHOW.counterCamBackMs, 'inOut')
        })
        break
      }
      case 'timeUp':
        this.cancelBeats(e.t)
        this.flash('timeUp')
        break
      case 'roundEnd':
        this.roundEnd(e.t, e.outcome, e.reason, e.sleeper)
        break
      case 'rematch':
        this.cue('rematchWhoosh', e.t)
        break
    }
  }

  private startStrike(t: number, whiff: boolean): void {
    this.strikeStartT = t
    this.act(this.cast.cash, 'strike', t, whiff ? { whiffAt: 0, hangMs: 560 } : {})
    if (whiff) this.cue('swipeWhoosh', t + 60)
  }

  /**
   * Contact: hit-pause on both fighters only, victim reaction, camera kick (screen dir: −1 left, +1 right). The
   * bap's contacts pass kick = false: the camera is not this file's to move for them.
   */
  private contact(t: number, attacker: CatActor, victim: CatActor, clip: 'hitReact' | 'struck', data: Record<string, unknown>, dir: number, kick = true): void {
    const p = this.pause
    attacker.freeze(this.show(t), p.hitPauseMs)
    victim.freeze(this.show(t), p.hitPauseMs)
    this.act(victim, clip, t, { ...data, recoil: p.recoilMs })
    victim.jolt(-40, dir * 90, 0.6)
    if (kick) this.cam.kick(dir, 0.25, 1)
    this.lastContact = t
  }

  /**
   * The bap at t (GAME.md rule 1): the cocked paw swings at Cash, contact at t + SLAP_CONTACT. 'hit': on his
   * cheek, his big struck take, Cash's nerve drops at the contact (his guard follows: guardUp). 'blocked': on his
   * raised paw, no hit-pause (no hit), Mango's paw bounces off. 'whiff': short, he sways back out of it. A block or
   * a whiff earns the cheap shot (cheapShot) cheapShotMs after t.
   */
  private bap(t: number, outcome: 'hit' | 'blocked' | 'whiff', cashNerve: number): void {
    const { mango, cash } = this.cast
    const c = t + SLAP_CONTACT
    this.cutChew(t)
    let b = mango.instance('bap')
    if (!b || b.data.swing !== undefined || b.data.drop !== undefined) {
      // no cocked paw on screen (a replay or catch-up that started mid-bar): swing from where it is
      this.act(mango, 'bap', t)
      b = mango.instance('bap')
    }
    if (b) {
      b.data.swing = Math.max(0, mango.localTime(b, this.show(t)))
      b.data.mode = outcome
      const inst = b
      const end = outcome === 'hit' ? acting.slap.resumeMs : SLAP_CONTACT + acting.bap.bounceMs + 520
      this.at(t + end + 40, () => {
        if (mango.instance('bap') === inst) mango.stop('bap')
      })
    }
    this.cue('bapSwing', t)
    this.lastContact = c
    if (outcome === 'hit') {
      this.at(c, () => {
        // a bap that empties his nerve is the KO: the launch takes over from the contact
        if (this.koPending) {
          mango.freeze(this.show(c), this.pause.hitPauseMs)
          cash.freeze(this.show(c), this.pause.hitPauseMs)
        } else this.contact(c, mango, cash, 'hitReact', { side: 'L', big: true }, 1, false)
        this.nerveShown.cash = Math.min(this.nerveShown.cash, cashNerve)
        this.cue('bapHit', c, { n: 2 })
        this.cue('collarTick', c + 90)
        this.cue('cashReact', c + 110)
        this.flash('bap')
        this.bounceKick(0.25)
        this.chainKick(0.9)
        this.at(c + 90, () => this.spectatorsOoh(0.8))
      })
      return
    }
    if (outcome === 'blocked') {
      this.at(c, () => {
        const g = cash.instance('guard')
        if (g) g.data.block = Math.max(0, cash.localTime(g, this.show(c)))
        mango.jolt(-25, 30, 0.3)
        this.cue('bapBlocked', c)
        this.flash('blocked')
        this.chainKick(0.5)
      })
    } else {
      // he sways back out of it and the paw falls short
      this.act(cash, 'flinch', t + 30)
      this.at(c, () => this.flash('bapWhiff'))
    }
    this.planCheap(t)
  }

  /** A whiffed or blocked bap, or a flinch, at t: the cheap shot lands at t + cheapShotMs; its swat starts STRIKE_REACH before. */
  private planCheap(t: number): void {
    const land = t + BAP.cheapShotMs
    this.at(land - STRIKE_REACH, () => this.startCheap(land))
  }

  /** Start the swat of the cheap shot landing at `land` (once; the cheapShot event starts it itself after a late frame). */
  private startCheap(land: number): void {
    if (this.cheapFor === land) return
    this.cheapFor = land
    const t = land - STRIKE_REACH
    this.strikeStartT = t
    this.guardFor = Number.NaN
    this.act(this.cast.cash, 'strike', t, { cheap: true })
  }

  /** Cash stops chewing at t (a bap or a flinch cut the chew): the jaw stops and the la-wu beats after t are dropped. */
  private cutChew(t: number): void {
    const cash = this.cast.cash
    this.cancelBeats(t)
    if (cash.chew && cash.chew.end > t) cash.chew = { ...cash.chew, end: t }
    if (this.chewEndT > t) this.chewEndT = t
  }

  /** Stop the gold zone's sound at t (the zone ended, the bap went, or the growl stopped). */
  private stopZone(t: number): void {
    if (this.zoneHandle) this.audio?.stop?.(this.zoneHandle, t)
    this.zoneHandle = null
  }

  /** The spectators' ooh at a big hit; `skip` (the one ducking late, spectatorLateDuck) sits through it blank. */
  private spectatorsOoh(chance: number, skip: CatActor | null = null): void {
    const t0 = this.simOf(this.lastShow)
    let first = Infinity
    for (const s of this.cast.spectators) {
      if (this.rng.next() >= chance) continue
      // drawn for the skipped one too, so the stream after it is the same with or without a late duck
      const t = t0 + this.rng.range(0, 140)
      if (s === skip) continue
      this.act(s, 'ooh', t)
      first = Math.min(first, t)
    }
    // the crowd's voice starts with the first mouth that opens (cue cooldown keeps repeats from stacking)
    if (first < Infinity) this.cue('spectatorOoh', first + 40)
  }

  /**
   * V3, "on a big hit, one spectator ducks late" (PROMPTS pass 3): of the spectators the lens sees now (the head inside
   * the frame, clear of the HUD bands, not behind a fighter's body on screen), the one nearest the frame's centre sits
   * through the others' ooh and dives flat `delayMs` later (the spectators' lateDuck clip). Returns it for
   * spectatorsOoh to leave out; null when no spectator is in the shot (nobody ducks unseen).
   */
  private spectatorLateDuck(t: number, delayMs: number = ENDING.lateDuck.delayMs): CatActor | null {
    const L = ENDING.lateDuck
    const cam = this.cam.camera
    cam.updateMatrixWorld()
    // the fighters' screen boxes (NDC) and their distance to the lens
    const boxes = [this.cast.mango, this.cast.cash]
      .filter((a) => a.holder.visible)
      .map((a) => {
        const b = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, d: Infinity }
        for (const n of ['head', 'ear_L', 'ear_R', 'chest', 'pelvis', 'paw_L', 'paw_R', 'hock_L', 'hock_R']) {
          if (!a.rig.has(n)) continue
          const w = a.rig.worldPos(n, this.lateV)
          b.d = Math.min(b.d, w.distanceTo(cam.position))
          w.project(cam)
          b.x0 = Math.min(b.x0, w.x)
          b.x1 = Math.max(b.x1, w.x)
          b.y0 = Math.min(b.y0, w.y)
          b.y1 = Math.max(b.y1, w.y)
        }
        return b
      })
    let best: CatActor | null = null
    let bestR = Infinity
    for (const s of this.cast.spectators) {
      if (!s.holder.visible || s.stance !== 'sit') continue
      const w = s.rig.worldPos('head', this.lateV)
      const d = w.distanceTo(cam.position)
      w.project(cam)
      const sy = (1 - w.y) / 2
      if (!(w.z < 1) || Math.abs(w.x) > L.edgeX || sy < L.topY || sy > L.bottomY) continue
      if (boxes.some((b) => b.d < d && w.x > b.x0 - L.bodyPadX && w.x < b.x1 + L.bodyPadX && w.y > b.y0 - L.bodyPadY && w.y < b.y1 + L.bodyPadY)) continue
      const r = Math.hypot(w.x, w.y)
      if (r < bestR) {
        bestR = r
        best = s
      }
    }
    if (best) this.act(best, 'lateDuck', t + delayMs)
    return best
  }

  private cancelBeats(t: number): void {
    // drop beats and phrases that have not been scheduled yet; stop scheduled ones from t (a phrase fades in 25 ms)
    this.beats = this.beats.filter((b, i) => i < this.beatIx && b.t <= t)
    this.beatIx = this.beats.length
    this.voice.cancel(t)
    if (this.audio?.stop) for (const h of this.beatHandles) this.audio.stop(h, t)
    this.beatHandles = []
  }

  /**
   * V2 chew voice (B, or C with ?chew=C): plan Cash's whole phrases for the chew [t, t + durationMs) (pattern.ts
   * phrasePlan: each ends before the tell), hand the jaw their annotations and queue them for update(). Mango
   * grumbles first from `tauntAt` if Cash still has room after him; returns his grumble (null: none).
   */
  private planVoice(t: number, durationMs: number, seed: number, ex: number, tauntAt: number | null): { t: number; durMs: number } | null {
    const plan = phrasePlan(t, durationMs, seed, PHRASE_LENGTHS, { mode: chewMode() === 'C' ? 'C' : 'B', tauntAt, avoid: this.lastTakes })
    this.beats = []
    this.beatIx = 0
    this.voice.set(plan.phrases)
    if (plan.phrases.length) this.lastTakes = plan.phrases.map((p) => p.take)
    this.cast.cash.chew = { start: t, end: t + durationMs, beats: [], ex, voice: plan.phrases.map(jawTrack) }
    return plan.mango
  }

  /**
   * V2: Cash's reaction yelp at sim r (`ms` long) would run into his own next phrase (one mouth at a time), so a quick
   * slap landed without his voice. The rest of his chew is re-planned from after the yelp (pattern.ts phrasePlan: whole
   * takes that end before the tell, the silence before it no longer than before) and his jaw follows the new plan.
   * False, and nothing changes, when Mango's taunt is in the way or no phrase fits after the yelp.
   */
  reactRoom(r: number, ms: number): boolean {
    const cash = this.cast.cash
    const chew = cash.chew
    if (!chew?.voice || chewMode() === 'A') return false
    const next = this.voice.upcoming(r - 30, r + ms)
    if (!next) return false
    const from = r + ms + REACT_GAP_MS
    const m = this.tauntSpan
    if (m && m.t < from && m.end > r - 30) return false
    const plan = phrasePlan(from, chew.end - from, this.seed * 13 + Math.round(r), PHRASE_LENGTHS, { mode: chewMode() === 'C' ? 'C' : 'B', avoid: this.lastTakes })
    if (!plan.phrases.length) return false
    this.voice.replaceRest(plan.phrases)
    this.lastTakes = plan.phrases.map((p) => p.take)
    cash.chew = { ...chew, voice: [...chew.voice.filter((tr) => tr.t < next.t), ...plan.phrases.map(jawTrack)] }
    return true
  }

  /**
   * V3 tempo: the chew ends at sim `end`, earlier than planned (beginner.retaliateMs: a quick slap brings Cash's swat
   * right back). His voice ends before it as a planned phrase does (PHRASE_TIMING.endMs): the phrase already playing
   * fades out (its 25 ms cut) to end there, the ones not played yet that would not end by then are dropped, and the jaw
   * closes with the fade. Nothing changes when the chew already ends by `end`.
   */
  voiceUntil(end: number): void {
    const cash = this.cast.cash
    const chew = cash.chew
    if (!chew?.voice || chewMode() === 'A' || end >= chew.end - 1) return
    const last = end - PHRASE_TIMING.endMs
    const dropped = this.voice.until(last)
    if (this.audio?.stop) for (const h of this.beatHandles) this.audio.stop(h, last - PHRASE_CUT_MS)
    const voice = chew.voice
      .filter((tr) => !dropped.some((p) => p.t === tr.t))
      .map((tr) => (tr.end <= last ? tr : { ...tr, end: last, fadeMs: PHRASE_CUT_MS, peaks: tr.peaks.filter((ms) => ms < last) }))
    cash.chew = { ...chew, end, voice }
  }

  /**
   * Beats someone else set for Cash's jaw (the gloat after a loss sets chewPattern beats): in V2 they get one whole
   * phrase over their span instead of la-wu syllables, and the jaw follows it.
   */
  private adoptBeats(): void {
    if (chewMode() === 'A' || this.beatIx > 0 || !this.beats.length) return
    const b = this.beats
    const start = b[0]!.t
    const end = b[b.length - 1]!.t + b[b.length - 1]!.durMs
    const cash = this.cast.cash
    const jaw = cash.chew && cash.chew.beats === b ? cash.chew : null
    const plan = phrasePlan(start, end - start, this.seed * 7 + 5, PHRASE_LENGTHS, { avoid: this.lastTakes })
    this.beats = []
    this.voice.set(plan.phrases)
    if (jaw) cash.chew = { ...jaw, beats: [], voice: plan.phrases.map(jawTrack) }
  }

  private chainKick(k: number): void {
    const ring = this.cast.mango.chain?.ring
    if (!ring || this.reducedMotion) return
    // nudge the loose front links: verlet velocity = p - prev
    const n = ring.p.length
    for (let i = 0; i < n; i++) {
      const w = Math.max(0, -Math.sin((i / n) * Math.PI * 2)) * k
      ring.prev[i]!.x -= 0.004 * w
      ring.prev[i]!.y -= 0.002 * w
    }
  }

  private bounceKick(k: number): void {
    // a few px of visible suspension travel in the combat lens (≈7 mm on the KO hit), not a millimetre
    this.bounce.kick(-acting.bounceKick * k)
  }

  // ── round end ──────────────────────────────────────────────────────────
  private roundEnd(t: number, outcome: 'win' | 'loss' | 'tie', reason: 'ko' | 'timeout', sleeper: boolean): void {
    const { mango, cash } = this.cast
    this.outcome = outcome
    this.sleeperPlanned = outcome === 'win' && sleeper
    this.cancelBeats(t)
    // a chew cut by the bell stops like a tell (jaw shuts, head snaps back) instead of popping off
    cash.chew = cash.chew ? { ...cash.chew, end: Math.min(cash.chew.end, t) } : null
    this.cam.setPush(0)
    if (outcome === 'win') {
      let hitT = Math.max(t, this.lastContact)
      if (reason === 'timeout') {
        // the clock ran out with Mango ahead: one last cheeky swat sends Cash off the hood
        this.act(mango, 'slap', t + 320, { side: 'R', n: 1, big: true })
        hitT = t + 320 + SLAP_CONTACT
        this.at(hitT, () => {
          this.cue('slap', hitT)
          this.cue('cashReact', hitT + 110)
        })
      }
      this.koPending = true
      // a V2 big slap holds its own, longer hit-stop on the contact before Cash flies
      const launchT = hitT + (this.v2 && this.v2a.bigAt === hitT ? actingV2.big.hitStopMs : feel.presets.heavy.hitPauseMs)
      this.slowFrom = launchT
      this.at(launchT, () => this.launchCash(launchT, sleeper))
    } else if (outcome === 'loss') {
      const hitT = reason === 'timeout' ? t + 300 + STRIKE_REACH : t
      if (reason === 'timeout') {
        this.act(cash, 'strike', t + 300)
        this.at(hitT, () => {
          this.cue('struck', hitT)
          this.cue('mangoHurt', hitT + 120)
        })
      }
      this.act(mango, 'knockedOff', hitT + 240)
      // frame the knock-off whole (Cash's follow-through, Mango sliding off backwards), then the deli bag gag
      if (!this.replay) this.cam.move('lossKnock', this.show(hitT + 20), SHOW.lossKnockMs, 'out')
      this.ending.loss(hitT)
      this.at(hitT + 900, () => {
        this.cue('loseSting', hitT + 900)
        this.showResult(hitT + 900)
        // Cash goes straight back to chewing, smug
        this.act(cash, 'smug', hitT + 900)
        cash.setFaceOff(0.15, this.show(hitT + 900), 600)
      })
      // the result plays on the deli bag (src/game/ending.ts), whose own chew is the only one heard; Cash's smug la-wu
      // starts 200 ms before the lens cuts back to him (a sound bridge into the shot)
      const chewAt = hitT + ENDING.lossGag.gloatAtMs - 200
      this.at(chewAt, () => {
        const beats = chewPattern(chewAt, 2600, this.seed + 99, { startIntensity: 0.3 }).map((b) => ({ ...b, intensity: b.intensity * 0.7, cut: false }))
        cash.chew = { start: chewAt, end: chewAt + 2600, beats, ex: 0 }
        this.beats = beats
        this.beatIx = 0
      })
    } else {
      // tie: the car alarm goes off under them
      const a = t + 220
      this.trainInto(a + 600)
      this.at(a, () => {
        // ease back with headroom: both cats jump at the alarm and must stay whole under the HUD
        if (!this.replay) this.cam.move('tie', this.show(a), SHOW.tieCamMs, 'out')
        this.alarmStart = a
        this.alarmUntil = a + 3000
        this.cue('carAlarm', a)
        for (const c of this.cast.all) if (c.holder.visible && c !== this.cast.sleeper) this.act(c, 'startle', a + this.rng.range(0, 80))
        for (const s of this.cast.spectators) {
          s.stance = 'free'
          const dir = s.holder.position.clone().setY(0).normalize().multiplyScalar(-1).add(new THREE.Vector3(0, 0, -1)).normalize()
          this.act(s, 'flee', a + 350 + this.rng.range(0, 250), { origin: s.holder.position.clone(), dir })
        }
        this.bounceKick(1)
        this.showResult(a + 600)
      })
    }
  }

  private launchCash(t: number, sleeper: boolean): void {
    const { mango, cash } = this.cast
    const L = acting.launch
    // art 06: Cash's body centre flies one ballistic arc from where he stands, high over the fender, into the
    // open box of the pile (box_1's mouth, just right of the car); the clip turns him about that centre
    const from = comWorld(cash)
    const boxes = v3(layout.boxes.pos)
    const to = boxes.clone().add(new THREE.Vector3(-0.28, 0.33, 0.2))
    const dur = L.ms
    cash.stance = 'free'
    this.act(cash, 'launch', t, { from, to, dur, peak: L.peakM })
    // he kicks off the hood: the car dips under the push-off
    this.bounceKick(0.45)
    this.cue('cashReact', t + 60, { variant: 'mrrow' })
    // art 06: the hit lands in the finisher framing, then hard cuts follow Cash (a portrait frame cannot hold
    // Mango's follow-through and the box pile at once, and the car blocks a pan)
    // (a V2 replay keeps the live flight cameras: the over-the-shoulder lens is inside Cash's V2 poses)
    if (this.replay && !this.v2) this.cam.move('overShoulder', this.show(t) + 40, 380, 'out')
    else if (this.reducedMotion) {
      // reduced motion: no live aim; hard cuts to still frames that each hold one stretch of the flight
      const s0 = this.show(t)
      this.cam.cutAt('koStillA', s0)
      this.cam.cutAt('koStillB', s0 + SHOW.koSlowMoMs)
      this.cam.cutAt('koStillC', s0 + SHOW.koStillCMs)
    } else {
      // the slow-mo close-up: aim locked on Cash's face leaving the hood, Mango's paw and chain swinging through
      // on the left; the lens drifts with him (anchored where he was hit, so every run frames the same)
      const anchor = this.cashBody()
      const point = () => this.cashBody(this.followV)
      const offset = new THREE.Vector3(0, -0.04, 0)
      this.cam.cutAt('koFront', this.show(t) + SHOW.koFrontCutMs, {
        point,
        aim: SHOW.koFrontAim,
        dolly: v3(SHOW.koFrontDolly),
        anchor,
        offset: v3(SHOW.koFrontOffset),
      })
      // cut on the action to a low lens at the box pile: Cash flies down into it (the fence regular watching
      // behind), the aim stays on him through the crash
      const boxAnchor = to.clone().add(new THREE.Vector3(-0.2, 0.25, 0))
      this.cam.cutAt('koBoxes', this.show(t) + SHOW.koBoxesCutMs, {
        point,
        offset,
        aim: SHOW.koBoxesAim,
        dolly: v3(SHOW.koBoxesDolly),
        anchor: boxAnchor,
        ms: SHOW.koBoxesAimMs,
      })
    }
    // the arc runs in show time (slow-mo at the start); convert its end back to sim time
    const land = this.simOf(this.show(t) + dur)
    this.at(land, () => {
      // he ends up in the big open box (box_1), riding it as it skids, propped on its far rim (acting.launch.boxRest)
      const box = this.set?.named.get('box_1') ?? null
      const inBox: Record<string, unknown> = { at: to.clone() }
      if (box) {
        box.updateWorldMatrix(true, false)
        Object.assign(inBox, {
          box,
          boxP: box.getWorldPosition(new THREE.Vector3()),
          boxQ: box.getWorldQuaternion(new THREE.Quaternion()),
          rest: box.localToWorld(v3([...L.boxRest])),
        })
      }
      this.act(cash, 'inBoxes', land, inBox)
      this.cue('boxCrash', land)
      this.cam.kick(0.5, -1, 1)
      this.knockBoxes()
      // V3, "on a big hit, one spectator ducks late": Cash has already landed in the pile beside it when the regular the
      // box-pile lens sees (the fence one) dives for cover, far too late; it sits out the crash's ooh
      this.spectatorsOoh(1, this.spectatorLateDuck(land, ENDING.lateDuck.koDelayMs))
      for (const s of this.cast.spectators) s.lookAt = boxes.clone().setY(0.5)
    })
    this.at(land + SHOW.victoryDelayMs, () => {
      if (!this.replay) this.cam.cut('victory', this.show(land + SHOW.victoryDelayMs))
      this.act(mango, 'victory', land + SHOW.victoryDelayMs)
      // the bout is over: the arched, bared-teeth face-off melts into the smug sit (art 08)
      mango.setFaceOff(0, this.show(land + SHOW.victoryDelayMs), 600)
      // art 08: he sits and looks straight down the lens (the replay keeps him on Cash)
      if (!this.replay) mango.gaze = v3(layout.cameras.victory.pos)
      this.cue('winSting', land + SHOW.victoryDelayMs)
      this.showResult(land + SHOW.victoryDelayMs)
    })
    // the victory gag: a spectator's scorecard with a fish on it
    this.at(land + SHOW.victoryDelayMs, () => this.ending.victory(land + SHOW.victoryDelayMs, sleeper))
    if (sleeper) this.at(land + SHOW.victoryDelayMs + SHOW.sleeperDelayMs, () => this.revealSleeper(land + SHOW.victoryDelayMs + SHOW.sleeperDelayMs))
    // the El train runs through the sleeper shot (that lens looks up the street at the El)
    if (sleeper) this.trainInto(land + SHOW.victoryDelayMs + SHOW.sleeperDelayMs)
  }

  /** Reschedule the train (once per round) to run through a result shot starting at sim time `t`. */
  private trainInto(t: number): void {
    if (this.train && this.train.start === Infinity && !this.replay) this.trainAt = t + SHOW.trainResultMs
  }

  private revealSleeper(t: number): void {
    // art 07, HOOD STOLEN: a sleeper curled on the warm hood, both rivals seated either side of it, outraged; every
    // resting body is fitted to the hood heightfield (src/game/ending.ts)
    this.sleeperRevealed = true
    this.ending.sleeper(t)
    this.act(this.cast.cash, 'earTwitch', t + 900, { side: 'L' })
  }

  private showResult(t: number): void {
    if (this.resultShown) return
    this.resultShown = true
    this.resultAt = this.show(t)
  }

  // ── set pieces ─────────────────────────────────────────────────────────
  private collectBoxes(): void {
    this.boxes = []
    const named = this.set?.named
    if (!named) return
    for (let i = 1; i <= 8; i++) {
      const o = named.get(`box_${i}`)
      if (!o) continue
      this.boxes.push({ obj: o, home: o.position.clone(), homeQ: o.quaternion.clone(), vel: new THREE.Vector3(), spin: new THREE.Vector3(), active: false, rest: true })
    }
    const tr = named.get('train_root')
    if (tr) this.train = { obj: tr, start: Infinity, z0: tr.position.z }
  }

  private knockBoxes(): void {
    const crashBox = this.set?.named.get('box_1') ?? null
    for (const [i, b] of this.boxes.entries()) {
      const r = (k: number) => this.rng.range(-k, k)
      b.active = true
      b.rest = false
      b.vel.set(0.9 + r(0.5), 1.3 + r(0.6) + (i % 2) * 0.4, -0.3 + r(0.7))
      b.spin.set(r(7), r(5), -4 + r(5))
      // V2: the box Cash rides skids and turns instead of tumbling, so its walls never hide him in the box shot
      // (classic keeps its tumble)
      if (this.v2 && b.obj === crashBox) {
        const K = actingV2.koBox
        b.spin.set(b.spin.x * K.tumbleK, b.spin.y * K.turnK, b.spin.z * K.tumbleK)
      }
    }
  }

  private stepBoxes(dt: number): void {
    const h = dt / 1000
    for (const b of this.boxes) {
      if (!b.active) continue
      b.vel.y -= 9.8 * h
      b.obj.position.addScaledVector(b.vel, h)
      if (b.obj.position.y <= 0) {
        b.obj.position.y = 0
        if (Math.abs(b.vel.y) < 0.4) {
          b.vel.set(0, 0, 0)
          b.spin.multiplyScalar(0)
          b.active = false
        } else {
          b.vel.y *= -0.25
          b.vel.x *= 0.5
          b.vel.z *= 0.5
          b.spin.multiplyScalar(0.4)
        }
      }
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(b.spin.x * h, b.spin.y * h, b.spin.z * h))
      b.obj.quaternion.premultiply(q)
    }
  }

  private resetSet(): void {
    for (const b of this.boxes) {
      b.obj.position.copy(b.home)
      b.obj.quaternion.copy(b.homeQ)
      b.active = false
      b.rest = true
    }
    this.alarmUntil = -Infinity
    this.setHeadlights(0)
  }

  private setHeadlights(k: number): void {
    const named = this.set?.named
    if (!named) return
    for (const n of ['headlight_L', 'headlight_R']) {
      const o = named.get(n) as THREE.Mesh | undefined
      const m = o?.material as THREE.MeshStandardMaterial | THREE.MeshBasicMaterial | undefined
      if (!m) continue
      if ('emissiveIntensity' in m) {
        m.emissive.set('#fff2c4')
        m.emissiveIntensity = 3.5 * k
      } else (m as THREE.MeshBasicMaterial).color.setScalar(0.4 + 1.6 * k)
    }
  }

  // ── reset ──────────────────────────────────────────────────────────────
  reset(t: number, seed: number, introMs: number): void {
    const { mango, cash, sleeper } = this.cast
    this.seed = seed
    this.rng = new Rng(seed ^ 0x5bd1e995)
    this.queue = []
    this.beats = []
    this.beatIx = 0
    this.beatHandles = []
    this.voice.set([])
    this.lastTakes = []
    this.tauntSpan = null
    this.slowFrom = Infinity
    this.beatSlowFrom = Infinity
    this.lastContact = -Infinity
    this.koPending = false
    this.counterCam = false
    this.dodged = false
    this.tellT = NaN
    this.strikeStartT = NaN
    this.zoneHandle = null
    this.cheapFor = Number.NaN
    this.guardFor = Number.NaN
    this.resumeK = 0
    this.resultShown = false
    this.sleeperRevealed = false
    this.sleeperPlanned = false
    this.outcome = null
    this.nerveShown.mango = R.nerve
    this.nerveShown.cash = R.nerve
    this.resultAt = NaN
    this.lastShow = t
    this.ending.reset()
    const F = layout.fighters
    const place = (a: CatActor, pos: number[], yaw: number) => {
      a.clearClips()
      a.chew = null
      a.stance = 'fight'
      a.focus = null
      a.gaze = null
      a.holder.visible = true
      a.holder.position.set(pos[0]!, pos[1]!, pos[2]!)
      a.holder.rotation.y = (yaw * Math.PI) / 180
      a.plant()
    }
    place(mango, this.v2 ? F.mango.duelPos : F.mango.pos, this.v2 ? F.mango.duelYawDeg : F.mango.yawDeg)
    place(cash, this.v2 ? F.cash.duelPos : F.cash.pos, this.v2 ? F.cash.duelYawDeg : F.cash.yawDeg)
    // a loss (or a KO) can leave one fighter culled off the ending lens; reveal both before the duel fit
    this.cast.culling?.reveal(mango)
    this.cast.culling?.reveal(cash)
    this.fitDuel()
    sleeper.holder.visible = false
    sleeper.holder.scale.setScalar(1)
    sleeper.clearClips()
    for (const [i, s] of this.cast.spectators.entries()) {
      const sp = layout.spectators[i]!
      s.clearClips()
      s.stance = 'sit'
      s.holder.visible = true
      s.holder.position.set(...(sp.pos as V3))
      s.holder.rotation.y = (sp.yawDeg * Math.PI) / 180
      s.plant()
      s.lookAt = mango.holder.position.clone().lerp(cash.holder.position, 0.5).setY(1.25)
    }
    this.resetSet()
    if (this.train) {
      this.train.obj.position.z = this.train.z0
      this.train.start = Infinity
    }
    this.trainAt = t + introMs + 5200 + this.rng.range(0, 2600)
    // camera: wide establishing → low combat angle (art 02 → 04), or the title lens behind the title.
    // Rematches cut straight to the fight lens so the ending close-up, follow or push cannot linger.
    this.cam.resetLens()
    const camT = this.show(t)
    if (introMs >= 1000 && !this.reducedMotion && !this.v2Lesson) {
      this.cam.cut(this.replay ? 'overShoulder' : 'intro', camT)
      const hold = this.attract && !this.replay ? SHOW.titleHoldMs : 120
      // in fights the aim swings onto the cats early so both faces stay whole through the crane move (V2's still duel
      // lens too: with the aim on the position's curve Cash's head passed 37-48 px from the right edge at 800-950 ms)
      const fight = this.closeCam || (this.v2 && !this.attract && !this.replay)
      this.cam.move(this.home, camT + hold, introMs - hold - 40, 'inOut', fight ? 'out' : undefined)
    } else this.cam.cut(this.home, camT)
    // intro acting: Mango sizes Cash up, Cash answers
    this.act(mango, 'taunt', t + introMs * 0.45)
    this.act(cash, 'answerTilt', t + introMs * 0.45 + acting.rivalOffsetMs)
  }

  // ── per frame ──────────────────────────────────────────────────────────
  /** Advance the show to sim time `simNow`. */
  update(simNow: number, aspect: number): void {
    const now = this.show(simNow)
    const dt = Math.max(0, Math.min(100, now - this.lastShow))
    this.lastShow = now
    // run timed actions whose sim time has come (queue holds sim times)
    while (this.queue.length && this.queue[0]!.t <= simNow) this.queue.shift()!.fn()
    // Cash's phrases (V2): schedule just ahead so a cancelled chew never leaves a stray yowl. The instant replay
    // plays them at its slow motion, slower and lower, so the jaw (which reads the take on sim time) stays on them.
    // A phrase whose play was dropped (muted, a long frame, the context or the recording not ready) or that fell in a
    // silent catch-up (the replay's fast-forward) is joined where its take has got to (PhraseQueue, phraseJoin).
    this.adoptBeats()
    for (const h of this.voice.update(simNow, this.audio, this.replay ? { rate: flow.replaySpeed } : {})) {
      this.beatHandles.push(h)
      if (this.beatHandles.length > 6) this.beatHandles.shift()
    }
    // la-wu beats (V1, ?chew=A): schedule just ahead so a cancelled chew never leaves a stray syllable
    while (this.beatIx < this.beats.length && this.beats[this.beatIx]!.t <= simNow + 90) {
      const b = this.beats[this.beatIx++]!
      const h = this.cue('lawu', b.t, { syllable: b.syllable, intensity: b.intensity, pitch: b.pitch, durMs: b.durMs, cut: b.cut })
      if (h) this.beatHandles.push(h)
      if (this.beatHandles.length > 6) this.beatHandles.shift()
    }
    this.updateTension(simNow)
    // car suspension: hood and the cats standing on it ride the same spring
    this.bounce.step(0, dt)
    const by = this.reducedMotion ? 0 : this.bounce.x
    const car = this.set?.named.get('car_body')
    if (car) {
      // the node may carry its own rest offset (pivot at the axle line): bounce relative to it
      const rest = (car.userData.cbRestY ??= car.position.y) as number
      car.position.y = rest + by
    }
    for (const a of [this.cast.mango, this.cast.cash, this.cast.sleeper]) if (a.stance !== 'free') a.ground.y = by
    // resting bodies ride the same spring plus their contact fit; the gags pose from the time
    this.ending.update(simNow, now)
    // train pass (once per round)
    if (this.train) {
      if (simNow >= this.trainAt && this.train.start === Infinity) {
        this.train.start = simNow
        this.cue('trainPass', simNow)
        for (const s of this.cast.spectators) this.act(s, 'trainEar', simNow + this.rng.range(100, 600), { side: 'R' })
        this.act(this.cast.cash, 'earTwitch', simNow + 900, { side: 'R' })
      }
      if (this.train.start !== Infinity) this.train.obj.position.z = this.train.z0 + ((simNow - this.train.start) / 1000) * layout.train.speed
    }
    // car alarm lights
    if (simNow < this.alarmUntil) {
      const ph = Math.floor((simNow - this.alarmStart) / 180) % 2
      this.setHeadlights(ph ? 1 : 0.1)
      if (!this.reducedMotion) this.cam.shake.set(0.004 * Math.sin(simNow * 0.09), 0.003 * Math.sin(simNow * 0.13), 0)
    } else if (this.alarmUntil !== -Infinity) {
      this.setHeadlights(0)
      this.cam.shake.set(0, 0, 0)
      this.alarmUntil = -Infinity
    }
    this.stepBoxes(dt)
    // gold glint after a charge
    const glow = Math.max(0, 1 - (simNow - this.chargeGlowT) / 700)
    const chainMat = this.cast.mango.chain?.mesh.material as THREE.MeshStandardMaterial | undefined
    if (chainMat) chainMat.emissiveIntensity = 0.35 + 1.4 * glow
    // the eyeline cheat aims at the lens (last frame's camera: one frame behind is invisible)
    CatActor.lens = this.cam.camera.position
    for (const a of this.cast.all) if (a.holder.visible && !this.cast.culling?.skip(a, now)) a.update(now)
    // contacts and IK after every cat has posed, so paws read this frame's cheeks
    for (const a of this.cast.all) if (a.holder.visible && !this.cast.culling?.skip(a, now)) a.solveContacts()
    this.cam.update(now, aspect)
    // V2: the nerve bars drop on the visible contacts (whatever a driver copied into them from the events)
    if (this.v2) Object.assign(this.nerveShown, this.v2a.nerve)
  }

  private updateTension(t: number): void {
    // Both heads tilt further the longer the chew runs and the later the exchange; the tell snaps them back.
    const { mango, cash } = this.cast
    let k = 0
    if (!Number.isNaN(this.chewStartT) && t >= this.chewStartT && t < this.chewEndT) {
      const prog = (t - this.chewStartT) / Math.max(1, this.chewEndT - this.chewStartT)
      k = Math.min(1, 0.12 + 0.75 * prog * prog)
      this.lastTension = k
    } else if (!Number.isNaN(this.chewEndT) && t >= this.chewEndT) {
      k = this.lastTension * Math.max(0, 1 - (t - this.chewEndT) / 140)
    }
    mango.tension = k
    cash.tension = k
  }

  /** Remaining show-time slow motion (for the driver to slow the HUD/audio if wanted). */
  get slowMoActive(): boolean {
    return this.slowFrom !== Infinity && this.lastShow < this.slowFrom + SHOW.koSlowMoMs && this.lastShow >= this.slowFrom
  }
}

export const DIRECTOR_TIMING = { STRIKE_REACH, SLAP_CONTACT, FINISHER_CONTACT }
