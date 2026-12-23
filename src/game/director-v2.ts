// V2 (beginner duel) presentation: acts every BeginnerRound event (docs/DESIGN.md §6) on the Director's cast, camera
// and cue ports, so the duel reads with the sound off. The Director routes a V2 round's events here first
// (Director.handle): this module owns the warning (tellStart), the duck (dodge), struck and every V2-only event, and
// adds to roundStart, chewStart, exchangeOver and roundEnd after the Director's own handling. The chew and its la-wu
// (chewStart, chewResume) and the ending (roundEnd onward) stay in the Director. Classic rounds never reach it.
//
// Timing (sim ms, from the event; anim ms freeze-adjusted):
//   warning   tellStart t: paw up and BACK in 150, loads to the swat; the trail draws on in 170; the swipe leaves at
//             t + windowMs - 110 and lands at t + windowMs (struck), unless Mango ducks first
//   duck      dodge t: Mango flat in 50, the swipe leaves at t and sails over the spot where his head was by t + 110;
//             Cash stuck in the air for the reply (950 / 1250 ms; held in the lesson), teetering, Mango flat under the
//             paw until the counter pops him up (or the reply runs out)
//   BAP       quick slap t: shoulder draws up 40, the swat comes down onto the cheek at t + 90 (the front rising into
//             it), 35 ms pose pause on both, Cash's ears at +80/+125 and the collar tick at +90 after the contact;
//             clack: contact t + 90 on the shield (the blocked puff), bounce 130, stagger; whiff: reach 95, hold
//             holdMs (130) in the air, drop
//   counters  double slap: part way up on the hind legs, contacts t + 110 and t + 260; big slap: up on the hind legs,
//             windup 130, haymaker 85, contact t + 215 with the heavy pause, then (no KO) a punch-in on Cash's face
//             from 180 ms after the contact for 620 ms
// Camera: one still duel framing for the whole decision (both faces, the paws, the front feet); the only move inside a
// round is the big slap's punch-in, after the score.
import type { GameEvent } from '../sim/types.ts'
import { pressHook } from '../sim/presslog.ts'
import type { Cast } from '../render/cat/cast.ts'
import type { CatActor } from '../render/cat/actor.ts'
import type { ClipName } from '../render/cat/actions.ts'
import type { CameraRig } from '../render/camera.ts'
import { actingV2 as AV, acting, beginner as BG, beginnerRules as BR, feel } from '../tuning.ts'

/** What the V2 presentation uses of the Director (closures over its private members, see Director.v2Port). */
export interface V2Port {
  readonly cast: Cast
  readonly cam: CameraRig
  readonly reducedMotion: boolean
  readonly replay: boolean
  readonly attract: boolean
  /** A KO is under way (the ending owns the cats from its contact). */
  readonly koPending: boolean
  /** The round is over (roundEnd seen). */
  readonly ended: boolean
  /** Latest contact (sim ms): the ending launches Cash from it. */
  lastContact: number
  act(a: CatActor, clip: ClipName, t: number, data?: Record<string, unknown>): void
  at(t: number, fn: () => void): void
  cue(name: string, t: number, params?: Record<string, unknown>): unknown
  stopCue(handle: unknown, t: number): void
  show(t: number): number
  /** Hit pause on both, the victim's reaction clip, a jolt (and the camera kick when kick). */
  contact(t: number, attacker: CatActor, victim: CatActor, clip: 'hitReact' | 'struck', data: Record<string, unknown>, dir: number, kick: boolean): void
  /** The warning's silence at t: the jaw stops, the la-wu after t is chopped and the street ducks (as the classic tell). */
  silence(t: number): void
  /** A cat voice (Cash's planned phrase or Mango's taunt) sounds somewhere in [from, to) (sim ms): one mouth at a time. */
  voiceBusy(from: number, to: number): boolean
  /**
   * Cash's reaction yelp at r (ms long) runs into his own next phrase: re-plan the rest of his chew to start after it,
   * every phrase still ending before the tell. True when the yelp may sound (Director.reactRoom).
   */
  reactRoom(r: number, ms: number): boolean
  /**
   * The chew ends at `end`, earlier than planned (V3: a quick slap brings Cash's swat right back): his voice ends before
   * it (Director.voiceUntil). Optional for test ports.
   */
  voiceUntil?(end: number): void
  /** The spectators' ooh at a big hit; `skip` sits through it (the late ducker). */
  spectatorsOoh(chance: number, skip?: CatActor | null): void
  /** V3: one spectator the lens sees ducks late after a big hit (null: none in the shot). */
  spectatorLateDuck(t: number): CatActor | null
  chainKick(k: number): void
  bounceKick(k: number): void
  /** The gold glint along Mango's chain (from sim time t). */
  glint(t: number): void
  rand(): number
  /** Brief comic slow-mo (big slap). Optional for test ports. */
  beatSlow?(t: number, ms: number, rate: number): void
}

/** The swipe's reach (ms from leaving to the cheek): the strike clip's contact. */
const REACH = 110
/** The double slap's first contact after the press: the slap clip's (acting.slap.contactMs). */
const SLAP_CONTACT = acting.slap.contactMs
/**
 * Cash's reaction yelp (cashReact) is about this long (ms). It sounds only if no cat voice overlaps it. A phrase that
 * starts inside it would fade it to a blip, one already sounding would double his mouth, and Mango's taunt would put
 * two voices on top of each other. In those cases the phrase is his reaction (V2 review R2-06, measured in the mix).
 */
const REACT_MS = 330

/** Cash's "mek!" at its longest with the jaw's click (ms): his yelp when the longer one would run into the tell. */
const MEK_MS = 300
/** Cash's voice ends at least this long before the tell (audio/pattern.ts PHRASE_TIMING.endMs). */
const TELL_END_MS = 10

/** A forgiven pulse duck's press sound (dB against a duck's): the same fur whoosh, lighter. */
const PULSE_DUCK_SWISH_DB = -4

export class V2Director {
  private readonly d: V2Port
  /** Nerve as the HUD should show it: drops on the visible contact. */
  readonly nerve = { mango: BR.nerve, cash: BR.nerve }
  /** The warning on screen (sim ms) for the fx trail: from its start until the swipe leaves or Mango ducks. */
  warn: { from: number; until: number; swipe: 1 | 2 } | null = null
  private tellT = Number.NaN
  private strikeT = Number.NaN
  private dodged = false
  /** The lens is off the duel framing (the big slap's punch-in): it comes back before the next chew. */
  private away = false
  /** Sim ms of the last big slap's contact (its KO launch waits out the big slap's own hit-stop). */
  bigAt = Number.NaN
  /** Sim ms of the last DUCK the events acted (press() leaves those to them). */
  private lastDuck = Number.NaN
  /** When the chew in hand ends, as a quick slap's shield gives it (sim ms; NaN: not known): Cash's voice ends before it. */
  private chewEndAt = Number.NaN
  /** Perfect ducks in a row this round (resets on a landed swat). */
  private perfectStreak = 0

  constructor(port: V2Port) {
    this.d = port
  }

  /** Handle a V2 event the Director must not (true), or leave it to the Director (false: then after() runs). */
  handle(e: GameEvent): boolean {
    // P1's one telemetry call (dev-only press log, src/sim/presslog.ts): the clip a press earned starts in this call
    pressHook.clip?.(e)
    const d = this.d
    const { mango, cash } = d.cast
    switch (e.type) {
      case 'tellStart':
        this.warning(e.t, e.windowMs ?? BR.warning, e.swipe ?? 1, Boolean(e.held))
        return true
      case 'dodge':
        this.duck(e.t, Boolean(e.reply))
        return true
      case 'swat':
        // the swipe itself is acted with the dodge (over the pancake) and with struck (into him)
        return true
      case 'reply': {
        // stuck up there for the reply (the lesson's waits for its BAP); the second perfect duck in a row readies the
        // big slap: the gold glints along Mango's chain
        const s = cash.instance('strike')
        if (s && s.data.whiffAt !== undefined) {
          s.data.hangMs = e.held ? Infinity : e.ms + 60
          s.data.stuck = true
        }
        // Mango stays flat under the stuck paw (art 04) until the counter pops him up (popUp) or the reply runs out,
        // so he never stands up into the paw hanging over him
        const pk = mango.instance('pancake')
        if (pk && pk.data.early !== true) {
          const local = Math.max(0, mango.localTime(pk, d.show(e.t)))
          pk.data.until = e.held ? Infinity : local + e.ms + 80
          // pass 3: he glances up at the paw hanging over him before his answer
          pk.data.glanceAt = local + AV.pancake.glanceDelayMs
        }
        if (e.big) {
          d.glint(e.t)
          d.cue('charged', e.t + 60)
        }
        return true
      }
      case 'struck':
        this.struck(e.t, e.nerve.mango)
        return true
      case 'quickSlap':
        this.quickSlap(e.t, e.nerve.cash)
        return true
      case 'shield':
        // a quick slap's shield gives the chew's end (V3: he swats right back, sooner than planned): his voice ends before it
        if (e.cause === 'slap') {
          this.chewEndAt = e.t + e.ms
          d.voiceUntil?.(this.chewEndAt)
        }
        this.shield(e.t, e.cause)
        return true
      case 'shieldDown': {
        const sh = cash.instance('shieldV2')
        if (sh && sh.data.until === undefined) sh.data.until = Math.max(0, cash.localTime(sh, d.show(e.t)))
        return true
      }
      case 'clack':
        this.clack(e.t, e.untilT)
        return true
      case 'whiff': {
        // a BAP at nothing: the paw reaches, holds out in the air (holdMs) and drops; off balance to untilT
        d.act(mango, 'paw', e.t, { mode: e.at === 'short' ? 'short' : 'whiff', holdMs: e.holdMs })
        d.cue('padBap', e.t)
        this.offBalance(e.t + AV.bap.reachMs + e.holdMs, e.untilT, 0.55)
        if (e.at === 'warning') d.act(cash, 'earTwitch', e.t + 120, { side: 'L' })
        return true
      }
      case 'earlyDuck': {
        // the same pancake, up again at once, then the wobble to untilT (a renewed press when he is still down)
        this.duckDown(e.t, 150, true)
        if (e.pulse) {
          // a duck on the double's pulse is forgiven (beginner.ts pulseDuck: up again in pulseDuckMs, no wobble): only a
          // quick, lighter swish. No dizzy whistle and no look from Cash, so it never sounds like a mistake.
          d.cue('duckSwish', e.t, { pad: true, gainDb: PULSE_DUCK_SWISH_DB })
          d.chainKick(1)
          return true
        }
        d.cue('duckSwish', e.t, { pad: true })
        d.chainKick(1)
        this.offBalance(e.t + 260, e.untilT, 1)
        d.cue('dizzy', e.t + 260)
        // he saw that
        if (!this.warn) d.act(cash, 'browRaise', e.t + 140)
        return true
      }
      case 'wobble':
        // DUCK while off balance: not accepted, the wobble grows and lasts (and he sounds dizzy)
        this.offBalance(e.t, e.untilT, 1.3)
        d.cue('dizzy', e.t)
        return true
      case 'pulse': {
        // the double swat's shoulder pumps: one soft "hup" each, so the two count out loud; on each the near paw
        // stamps the hood, low and planted (its own shape: the paw pulled back is the warning's, the paw out the shield's)
        d.act(cash, 'pulse', e.t, { n: e.n })
        d.cue('pulseThump', e.t, { n: e.n })
        this.lowerShield(e.t)
        const ck = cash.instance('pulseCock')
        if (ck && e.n === 2) (ck.data.pumps as number[]).push(Math.max(0, cash.localTime(ck, d.show(e.t))))
        else if (!ck) d.act(cash, 'pulseCock', e.t, { pumps: [0] })
        return true
      }
      case 'doubleSlap':
        this.doubleSlap(e.t, e.hitGapMs, e.nerve.cash, Boolean(e.lesson))
        return true
      case 'bigSlap':
        this.bigSlap(e.t, e.nerve.cash)
        return true
      case 'replyMiss': {
        // the reply ran out (or Mango stayed down): Cash pulls the paw back, relieved, and smirks
        this.unstick(e.t, 320)
        d.act(cash, 'browRaise', e.t + 120)
        if (e.by === 'duck') d.act(mango, 'pancake', e.t, { until: 260 })
        return true
      }
      case 'hint':
        // prose and the warning's picture are the HUD's (src/hud)
        return true
      case 'lessonStep':
        this.lessonStep(e.t, e.step)
        return true
      case 'playBap':
        this.playBap(e.t)
        return true
      case 'exchangeOver': {
        const n = { ...e.nerve }
        this.d.at(Math.max(e.t, d.lastContact), () => Object.assign(this.nerve, n))
        return true
      }
      default:
        return false
    }
  }

  /** After the Director's own handling of the events this module leaves to it. */
  after(e: GameEvent): void {
    const d = this.d
    switch (e.type) {
      case 'roundStart':
        this.nerve.mango = BR.nerve
        this.nerve.cash = BR.nerve
        this.warn = null
        this.tellT = Number.NaN
        this.strikeT = Number.NaN
        this.dodged = false
        this.away = false
        this.bigAt = Number.NaN
        this.chewEndAt = Number.NaN
        this.perfectStreak = 0
        break
      case 'chewStart':
      case 'chewResume':
        this.warn = null
        this.dodged = false
        this.strikeT = Number.NaN
        this.tellT = Number.NaN
        if (this.away) this.home(e.t, 260)
        if (e.type === 'chewStart' && e.attack === 'double') {
          // a slap's shield goes down shieldLeadMs before the first pulse (beginner.ts: chewEnd - pulseLeadMs[0])
          const p1 = Math.max(e.t, e.t + e.durationMs - BG.pulseLeadMs[0])
          const at = Math.max(e.t, p1 - AV.pulse.shieldLeadMs - AV.shield.lowerMs)
          d.at(at, () => this.lowerShield(at))
        }
        break
      case 'roundEnd': {
        this.warn = null
        const n = { ...e.nerve }
        d.at(Math.max(e.t, d.lastContact), () => Object.assign(this.nerve, n))
        break
      }
    }
  }

  /** The lens back on the duel framing from t (a cut in reduced motion). */
  private home(t: number, ms: number): void {
    this.away = false
    if (this.d.replay || this.d.attract || this.d.ended) return
    this.d.cam.move('duel', this.d.show(t), ms, 'inOut')
  }

  // ── Cash's warning and swipe ──────────────────────────────────────────
  private warning(t: number, windowMs: number, swipe: 1 | 2, held: boolean): void {
    const d = this.d
    const { cash } = d.cast
    this.tellT = t
    this.dodged = false
    this.strikeT = Number.NaN
    // the warning is always on the still duel lens (a punch-in still out comes home at once)
    if (this.away && !d.replay && !d.attract && !d.ended) {
      this.away = false
      d.cam.cut('duel', d.show(t))
    }
    d.silence(t)
    d.act(cash, 'warn', t, { held, swipe })
    this.warn = { from: t, until: held ? Infinity : t + windowMs - REACH, swipe }
    if (!held) {
      // the swipe leaves so that it lands exactly as the warning ends (the struck event)
      const st = t + windowMs - REACH
      d.at(st, () => {
        if (this.tellT === t && !this.dodged && Number.isNaN(this.strikeT)) this.startStrike(st, false)
      })
    }
    for (const s of d.cast.spectators) d.act(s, 'flinch', t + 60 + d.rand() * 90)
  }

  private startStrike(t: number, whiff: boolean, data: Record<string, unknown> = {}): void {
    this.strikeT = t
    if (this.warn) this.warn.until = Math.min(this.warn.until, t)
    this.d.act(this.d.cast.cash, 'strike', t, whiff ? { whiffAt: 0, hangMs: AV.stuck.missHangMs, backMs: 220, over: true, ...data } : data)
    if (whiff) this.d.cue('swipeWhoosh', t + 60)
  }

  /** A perfect duck at t: Mango pancakes, Cash commits at once and the paw sails over (stuck when reply). */
  private duck(t: number, reply: boolean): void {
    const d = this.d
    const { mango, cash } = d.cast
    this.dodged = true
    if (this.warn) this.warn.until = Math.min(this.warn.until, t)
    // flat until the reply's counter pops him out (a double's first swipe: up again for the second warning); a fresh
    // duck while he is still down renews the press instead of restarting the clip from standing
    this.duckDown(t, reply ? AV.pancake.holdMs : 200, false)
    this.perfectStreak += 1
    d.cue('duckSwish', t, { pad: true, pitch: Math.min(5, (this.perfectStreak - 1) * 1.4) })
    d.chainKick(1.5)
    const S = AV.spectacle
    // hold the spectacle once Mango is flat and the paw is overhead, never at the start of the drop
    const holdAt = t + AV.pancake.squashMs
    d.at(holdAt, () => {
      mango.freeze?.(d.show(holdAt), S.perfectDuckMs)
      cash.freeze?.(d.show(holdAt), S.perfectDuckMs)
    })
    if (!d.reducedMotion && !d.replay && !d.attract && typeof d.cam.setPush === 'function') {
      d.cam.setPush(S.duckPush)
      d.at(t + S.duckPushMs, () => {
        if (!this.away) d.cam.setPush(0)
      })
    }
    const stuck = reply ? { stuck: true, hangMs: 1000 } : {}
    if (Number.isNaN(this.strikeT)) this.startStrike(t, true, stuck)
    else {
      // the swipe already left: the same swing turns into the whiff over him
      const s = cash.instance('strike')
      if (s) {
        s.data.whiffAt = cash.localTime(s, d.show(t))
        s.data.over = true
        if (reply) Object.assign(s.data, stuck)
        else Object.assign(s.data, { hangMs: AV.stuck.missHangMs, backMs: 220 })
      }
      d.cue('swipeWhoosh', t + 40)
    }
    d.at(this.strikeT + REACH + 120, () => d.spectatorsOoh(0.6))
  }

  /**
   * Mango down for a DUCK at t: a new pancake, or, when one is still mostly down, the same one renewed (V3 pass 1: a
   * fresh press while he is flat shows its own squash and ear tuck and never snaps him upright first). `until` is the
   * hold from t (local ms of a new clip); early marks a duck before the warning (the reply never holds it).
   */
  private duckDown(t: number, until: number, early: boolean): void {
    const d = this.d
    const { mango } = d.cast
    const pk = mango.instance('pancake')
    const P = AV.pancake
    if (pk) {
      const local = mango.localTime(pk, d.show(t))
      const held = (pk.data.until as number | undefined) ?? P.holdMs
      if (local >= 0 && local < held + 0.4 * P.riseMs) {
        pk.data.until = Math.max(held, local + until)
        ;((pk.data.renew as number[] | undefined) ?? (pk.data.renew = [])).push(local)
        if (!early) pk.data.early = false
        this.lastDuck = t
        return
      }
    }
    d.act(mango, 'pancake', t, { until, early })
    this.lastDuck = t
  }

  /**
   * A press as the app took it (V3 pass 1), after the round judged it. A DUCK the round answers with no event (a
   * second duck in the reply: Mango is already down, the counter stays open) still shows on him: the renewed press.
   * Returns the clip it asked for ('pancake'), or null when the round's own events already acted the press.
   */
  press(kind: 'duck' | 'bap', t: number): string | null {
    if (kind !== 'duck' || this.lastDuck === t || this.d.replay) return null
    const pk = this.d.cast.mango.instance('pancake')
    if (!pk) return null
    this.duckDown(t, 120, false)
    this.d.cue('duckSwish', t, { pad: true })
    return 'pancake'
  }

  /** Cash comes out of the stuck swing from t over backMs (a counter knocks him out, or the reply ran out). */
  private unstick(t: number, backMs: number): void {
    const { cash } = this.d.cast
    const st = cash.instance('strike')
    if (!st || st.data.whiffAt === undefined) return
    const local = cash.localTime(st, this.d.show(t))
    const hang = (st.data.hangMs as number | undefined) ?? 520
    if (local < REACH + hang) {
      st.data.hangMs = Math.max(0, local - REACH)
      st.data.backMs = backMs
    }
  }

  private struck(t: number, mangoNerve: number): void {
    const d = this.d
    const { mango, cash } = d.cast
    if (Number.isNaN(this.strikeT)) this.startStrike(t - REACH, false)
    if (this.warn) this.warn.until = Math.min(this.warn.until, t - REACH)
    // the struck reaction in ART.md's order (contact, pose pause, shoulder, then head), its recoil scaled to keep his
    // face inside the closer duel lens
    this.perfectStreak = 0
    d.contact(t, cash, mango, 'struck', { v2: true, body: AV.struckBodyK }, -1, true)
    d.at(t, () => (this.nerve.mango = Math.min(this.nerve.mango, mangoNerve)))
    d.cue('struck', t)
    d.cue('collarTick', t + 95)
    d.cue('mangoHurt', t + 120)
    d.chainKick(0.8)
    d.act(cash, 'browRaise', t + 420)
    d.bounceKick(0.35)
    d.at(t + 110, () => d.spectatorsOoh(1))
  }

  // ── Mango's BAP ───────────────────────────────────────────────────────
  private quickSlap(t: number, cashNerve: number): void {
    const d = this.d
    const { mango, cash } = d.cast
    const c = t + AV.bap.contactMs
    d.act(mango, 'paw', t, { mode: 'slap' })
    d.cue('padBap', t)
    d.lastContact = c
    d.at(c, () => {
      if (d.koPending) return
      // cheek contact: the pose pause on both (light preset), his head snaps, then the shoulder, then the ears
      d.contact(c, mango, cash, 'hitReact', { side: 'L' }, 1, false)
      this.nerve.cash = Math.min(this.nerve.cash, cashNerve)
      d.cue('slap', c, { n: 1 })
      d.cue('collarTick', c + 90)
      this.react(c + 110)
      d.act(cash, 'earTwitch', c + 80, { side: 'L' })
      d.act(cash, 'earTwitch', c + 125, { side: 'R' })
      d.bounceKick(0.2)
      d.chainKick(0.7)
      d.at(c + 90, () => d.spectatorsOoh(0.6))
    })
  }

  /**
   * Cash's reaction yelp at r, unless a cat voice overlaps it (REACT_MS). When only his own next phrase is in the way,
   * the rest of his chew moves after the yelp if it still fits before the tell (cycle 3: most quick slaps used to land
   * without his voice).
   */
  private react(r: number, params?: Record<string, unknown>): void {
    // the tell is silence: a yelp that would run into the end of the chew (V3: the swat comes right back after a quick
    // slap) is the short "mek!" from just after the contact, faded if it would otherwise miss the tell
    const end = this.chewEndAt - TELL_END_MS
    if (end > r - 80 && r + REACT_MS > end) {
      const m = Math.min(r - 40, Math.max(r - 80, end - MEK_MS))
      if (m >= r - 90 && !this.d.voiceBusy(m - 30, Math.min(end, m + MEK_MS))) this.d.cue('cashReact', m, { ...params, variant: 'mek' })
      return
    }
    if (!this.d.voiceBusy(r - 30, r + REACT_MS) || this.d.reactRoom(r, REACT_MS)) this.d.cue('cashReact', r, params)
  }

  /** Cash's forward shield from t (cause: after a quick slap, a flinch he saw, or his guard choice). */
  private shield(t: number, cause: 'slap' | 'flinch' | 'guard'): void {
    const d = this.d
    const { cash } = d.cast
    const cur = cash.instance('shieldV2')
    const chewing = cause !== 'guard'
    if (cur && cur.data.until === undefined) {
      // already up (a slap's shield running into the guard): he only stops chewing behind it
      cur.data.chewing = chewing
      if (cause === 'guard') d.cue('guardUp', t)
      return
    }
    const at = cause === 'slap' ? t + AV.bap.contactMs + AV.shield.afterSlapMs : cause === 'flinch' && t > 0 ? t + 60 : t
    d.at(at, () => {
      if (d.ended) return
      const again = cash.instance('shieldV2')
      if (again && again.data.until === undefined) return
      d.act(cash, 'shieldV2', at, { chewing })
      d.cue('guardUp', at)
    })
  }

  /** A raised shield (after a slap, still chewing behind it) goes down from t (a double's pulses take the paw). */
  private lowerShield(t: number): void {
    const { cash } = this.d.cast
    const sh = cash.instance('shieldV2')
    if (sh && sh.data.until === undefined && sh.data.chewing) sh.data.until = Math.max(0, cash.localTime(sh, this.d.show(t)))
  }

  /** A BAP into the shield: paw meets paw, a hollow clack, Mango bounces back and staggers (off balance to untilT). */
  private clack(t: number, untilT: number): void {
    const d = this.d
    const { mango, cash } = d.cast
    const c = t + AV.bap.contactMs
    // the shield must be up to be hit (its raise after a slap may still be pending)
    const sh = cash.instance('shieldV2')
    if (!sh || sh.data.until !== undefined) d.act(cash, 'shieldV2', t, { chewing: true })
    d.act(mango, 'paw', t, { mode: 'clack' })
    d.cue('padBap', t)
    d.at(c, () => {
      const g = cash.instance('shieldV2')
      if (g) g.data.block = Math.max(0, cash.localTime(g, d.show(c)))
      mango.jolt(-30, 40, 0.4)
      // the hollow clack: the sound track's paw-on-paw knock (and its blocked puff, fx/schedule.ts), then Mango's
      // frustrated grumble (classic's blocked bap keeps its own thud, 'bapBlocked')
      d.cue('clack', c)
      d.cue('catGrumble', c + 60, { who: 'mango' })
      d.chainKick(0.6)
      d.act(cash, 'browRaise', c + 140)
    })
    this.offBalance(c + AV.bap.bounceMs, untilT, 0.7)
  }

  /** Mango off balance until untilT: the wobble runs from `from` (it grows with every press inside it). */
  private offBalance(from: number, untilT: number, k: number): void {
    const d = this.d
    const { mango } = d.cast
    const w = mango.instance('wobble')
    const live = w && w.data.until !== undefined && mango.localTime(w, d.show(from)) < (w.data.until as number) + 200
    if (w && live) {
      w.data.until = Math.max(w.data.until as number, mango.localTime(w, d.show(untilT)))
      w.data.k = Math.min(1.6, ((w.data.k as number | undefined) ?? 1) + 0.2)
      return
    }
    if (untilT <= from) return
    d.act(mango, 'wobble', from, { until: untilT - from, k })
  }

  // ── counters ──────────────────────────────────────────────────────────
  private popUp(t: number): void {
    const { mango } = this.d.cast
    const p = mango.instance('pancake')
    if (p) {
      const local = mango.localTime(p, this.d.show(t))
      if (local < ((p.data.until as number | undefined) ?? AV.pancake.holdMs)) p.data.until = Math.max(0, local - 60)
    }
    mango.stop('wobble')
    // Cash yanks the stuck paw back as Mango comes up under it (he rises into the space it leaves instead of through
    // the arm); the counter's contact then catches him still recovering
    this.unstick(t, AV.stuck.yankMs)
  }

  /** Two rapid swats (the near paw twice, the chest turning into each), contacts hitGap apart. */
  private doubleSlap(t: number, hitGap: number, cashNerve: number, lesson: boolean): void {
    const d = this.d
    const { mango, cash } = d.cast
    this.popUp(t)
    // up on the hind legs for the pair (art 05), down again after the second; the chest turns into each swat
    d.act(mango, 'rear', t, { until: hitGap + SLAP_CONTACT + 160, k: AV.double.rearK, stepM: AV.double.stepInM })
    d.act(mango, 'slap', t, { side: 'R', n: 1, face: true })
    d.cue('padBap', t)
    const c1 = t + SLAP_CONTACT
    const c2 = c1 + hitGap
    d.lastContact = c2
    d.at(t + hitGap, () => {
      const prev = mango.instance('slap')
      if (prev && prev.data.yieldAt === undefined) prev.data.yieldAt = mango.localTime(prev, d.show(t + hitGap))
      d.act(mango, 'slap', t + hitGap, { side: 'R', n: 2, face: true })
    })
    d.at(c1, () => {
      this.unstick(c1, 170)
      if (d.koPending && !lesson) return
      d.contact(c1, mango, cash, 'hitReact', { side: 'L', n: 1 }, 1, false)
      mango.freeze?.(d.show(c1), AV.spectacle.counterMs)
      cash.freeze?.(d.show(c1), AV.spectacle.counterMs)
      if (!d.reducedMotion && !d.replay && !d.attract && typeof d.cam.setPush === 'function') {
        d.cam.setPush(AV.spectacle.counterPush)
        d.at(c1 + AV.spectacle.counterPushMs, () => {
          if (!this.away) d.cam.setPush(0)
        })
      }
      if (!lesson) this.nerve.cash = Math.max(cashNerve, this.nerve.cash - 1)
      d.cue('slap', c1, { n: 1, gainDb: 1.4 })
      d.cue('collarTick', c1 + 90)
      this.react(c1 + 110)
      d.bounceKick(0.18)
      d.chainKick(0.8)
    })
    d.at(c2, () => {
      if (d.koPending && !lesson) {
        mango.freeze(d.show(c2), feel.presets[feel.preset].hitPauseMs)
        cash.freeze(d.show(c2), feel.presets[feel.preset].hitPauseMs)
        d.cue('slap', c2, { n: 2 })
        return
      }
      d.contact(c2, mango, cash, 'hitReact', { side: 'L', n: 2 }, 1, false)
      mango.freeze?.(d.show(c2), AV.spectacle.counterMs)
      cash.freeze?.(d.show(c2), AV.spectacle.counterMs)
      if (!lesson) this.nerve.cash = Math.min(this.nerve.cash, cashNerve)
      d.cue('slap', c2, { n: 2, gainDb: 2 })
      this.react(c2 + 110)
      d.act(cash, 'earTwitch', c2 + 90, { side: 'L' })
      d.bounceKick(0.25)
      d.chainKick(0.9)
      d.at(c2 + 90, () => d.spectatorsOoh(1))
    })
  }

  /**
   * The signature big slap: up on the hind legs for a beat, the paw winds up and back, the haymaker with the gold
   * smear, contact with the heavy pause, his head snaps (ears, whiskers), the crowd goes "ooh"; without a KO the lens
   * punches in on his face after the score, then comes home before the next chew.
   */
  private bigSlap(t: number, cashNerve: number): void {
    const d = this.d
    const { mango, cash } = d.cast
    const G = AV.big
    const go = t + G.windupMs
    const c = go + G.swingMs
    this.popUp(t)
    d.lastContact = c
    d.act(mango, 'rear', t, { until: G.rearMs, k: G.rearK, stepM: G.stepInM })
    d.act(mango, 'finisherWindup', t)
    d.chainKick(0.7)
    d.cue('padBap', t)
    const h = d.cue('finisherWindup', t)
    // he sees it coming (cycle 2, R1-08 / C2R1-10: no reaction during the rear-up): the dread from the press, held
    // through the windup and the swing, so his wide eyes and pinned ears are on screen until the paw lands
    d.act(cash, 'dread', t)
    this.bigAt = c
    d.at(go, () => {
      d.stopCue(h, go)
      d.act(mango, 'finisherSwing', go)
    })
    d.at(c, () => {
      const dr = cash.instance('dread')
      if (dr && dr.data.release === undefined) dr.data.release = cash.localTime(dr, d.show(c))
      this.unstick(c, 150)
      // the hit-stop (presentation only): both hold on the contact for hitStopMs before the reaction or the KO launch
      mango.freeze(d.show(c), G.hitStopMs)
      cash.freeze(d.show(c), G.hitStopMs)
      d.beatSlow?.(c, AV.spectacle.slowMoMs, AV.spectacle.slowMo)
      this.nerve.cash = Math.min(this.nerve.cash, cashNerve)
      d.cue('finisherSlap', c, { gainDb: 1.2 })
      d.cue('collarTick', c + 100)
      d.bounceKick(0.7)
      d.chainKick(1.2)
      if (!d.reducedMotion) d.cam.kick(1, 0.3, 1)
      // V3, "on a big hit, one spectator ducks late": a regular the duel lens sees sits through the ooh and dives for
      // cover once the lens is home from the punch-in (a KO's late ducker is the box pile's, at the crash)
      const home = !d.reducedMotion && !d.replay && !d.attract ? c + G.punchInMs + G.punchHoldMs : c + 80
      d.at(c + 80, () => d.spectatorsOoh(1, d.koPending ? null : d.spectatorLateDuck(home)))
      if (d.koPending) return
      d.act(cash, 'hitReact', c, { side: 'L', big: true })
      cash.jolt(-90, -160, 1.2)
      this.react(c + 130, { variant: 'mrrow' })
      d.act(cash, 'earTwitch', c + 110, { side: 'L' })
      d.act(cash, 'earTwitch', c + 160, { side: 'R' })
      // after the score: the punch-in on his face (no moves in reduced motion, the replay keeps its own angles)
      if (!d.reducedMotion && !d.replay && !d.attract) {
        const cut = c + G.punchInMs
        d.at(cut, () => {
          if (d.ended) return
          this.away = true
          d.cam.cut('bigSlap', d.show(cut))
        })
        d.at(cut + G.punchHoldMs, () => {
          if (d.ended || !this.away) return
          this.away = false
          d.cam.cut('duel', d.show(cut + G.punchHoldMs))
        })
      }
    })
  }

  // ── the first-minute lesson ───────────────────────────────────────────
  private lessonStep(t: number, step: 'bap' | 'duck' | 'reply' | 'done'): void {
    const d = this.d
    const { mango, cash } = d.cast
    if (step === 'bap') {
      // Cash licks one paw on Mango's warm spot; Mango noses into view; the deli regulars look elsewhere
      d.act(cash, 'lick', t)
      d.act(mango, 'noseIn', t + 260)
      for (const s of d.cast.spectators) if (s.lookAt) s.lookAt = s.lookAt.clone().setX(s.lookAt.x - 2.5).setY(1.6)
    } else if (step === 'duck') {
      const l = cash.instance('lick')
      if (l && l.data.until === undefined) l.data.until = Math.max(0, cash.localTime(l, d.show(t)))
    } else if (step === 'done') {
      this.lookAtFight()
    }
  }

  /** The spectators turn back to the hood. */
  private lookAtFight(): void {
    const { mango, cash } = this.d.cast
    for (const s of this.d.cast.spectators) s.lookAt = mango.holder.position.clone().lerp(cash.holder.position, 0.5).setY(1.25)
  }

  /** The lesson's playful bap: no damage, his cheek wobbles, the spectators turn. */
  private playBap(t: number): void {
    const d = this.d
    const { mango, cash } = d.cast
    const c = t + AV.lesson.contactMs
    d.act(mango, 'paw', t, { mode: 'play' })
    d.cue('padBap', t)
    d.at(c, () => {
      d.act(cash, 'boop', c)
      d.cue('bapHit', c, { n: 1 })
      d.chainKick(0.4)
      this.lookAtFight()
      d.spectatorsOoh(0.5)
      // the first laugh (cycle 2, C2R1-06): the lens punches in on his offended face for the whip and the stare, and
      // is back on the still duel lens well before the lesson's warning (bapBeatMs after the bap), never during it
      const P = AV.lesson
      const hold = Math.min(P.punchHoldMs, BG.lesson.bapBeatMs - P.contactMs - P.punchInMs - P.homeLeadMs)
      if (!d.reducedMotion && !d.replay && !d.attract && hold > 150 && !this.away) {
        const cut = c + P.punchInMs
        d.at(cut, () => {
          if (d.ended) return
          this.away = true
          d.cam.cut('boop', d.show(cut))
        })
        d.at(cut + hold, () => {
          if (d.ended || !this.away) return
          this.away = false
          d.cam.cut('duel', d.show(cut + hold))
        })
      }
    })
  }
}
