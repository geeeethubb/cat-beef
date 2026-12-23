// Impact effect scheduling. The director already schedules every contact as an audio cue at its exact sim time
// (Director.cue → AudioPort.play); this module decorates that port so each contact cue also queues its effect at
// the same sim time, and keeps the queue in time order. Nothing here reads a clock or the frame loop: the layer
// drains the queue as the shown sim time reaches each effect, so live play, capture seeks, the anim lab and the
// instant replay (the director re-runs the round and sends the same cues again) all spawn the same effects.

/** What a contact cue spawns. */
export type FxKind =
  /** Mango's counter slap lands on Cash's cheek (cue 'slap'; n = 1 | 2, 0 for the timeout swat). */
  | 'counter'
  /** Cash's strike lands on Mango's cheek (cue 'struck'). */
  | 'struck'
  /** The finisher windup starts (cue 'finisherWindup'). */
  | 'windup'
  /** The finisher windup voice stopped: the release, the swing leaves now (stop() of the windup voice). */
  | 'release'
  /** BIG SLAP contact (cue 'finisherSlap'). */
  | 'finisher'
  /** The finisher missed (cue 'finisherWhiff'). */
  | 'whiff'
  /** Mango ducks under Cash's swipe (cue 'duckSwish'). */
  | 'duck'
  /** Cash's swipe whiffs over the ducked Mango (cue 'swipeWhoosh'). */
  | 'swipe'
  /** Cash lands in the box pile (cue 'boxCrash'). */
  | 'boxes'
  /** V2: Mango's BAP clacks into Cash's raised shield paw (cue 'bapBlocked' with params.clack). */
  | 'blocked'

/** Cue name → effect. Every other cue (chew, growl, reactions, stings, world) spawns nothing. */
export const CUE_FX: Readonly<Record<string, FxKind>> = {
  slap: 'counter',
  struck: 'struck',
  finisherWindup: 'windup',
  finisherSlap: 'finisher',
  finisherWhiff: 'whiff',
  duckSwish: 'duck',
  swipeWhoosh: 'swipe',
  boxCrash: 'boxes',
}

/**
 * Cues that spawn an effect only when the director flags them (cue name → [param, effect]): the V2 clack sends
 * 'bapBlocked' with clack: true and gets the blocked puff; the classic blocked bap sends no flag and keeps its look.
 */
export const CUE_FX_FLAGGED: Readonly<Record<string, readonly [string, FxKind]>> = {
  bapBlocked: ['clack', 'blocked'],
}

export interface FxEvent {
  readonly kind: FxKind
  /** Sim time of the contact (ms). */
  readonly t: number
  /** Counter number (1, 2) or 0. */
  readonly n: number
  /** Arrival order: same-time effects keep the order the director sent them. */
  readonly seq: number
}

/** Effects waiting for the shown sim time to reach them, earliest first (ties in arrival order). */
export class FxQueue {
  private readonly items: FxEvent[] = []
  private seq = 0

  get size(): number {
    return this.items.length
  }

  push(kind: FxKind, t: number, n = 0): void {
    if (!Number.isFinite(t)) return
    const e: FxEvent = { kind, t, n, seq: this.seq++ }
    // insertion from the back: cues mostly arrive in time order (a few are scheduled a little ahead)
    let i = this.items.length
    while (i > 0 && this.items[i - 1]!.t > t) i--
    this.items.splice(i, 0, e)
  }

  /** Hand every effect due at or before simNow to `fn`, earliest first, and remove it. Returns how many. */
  drain(simNow: number, fn: (e: FxEvent) => void): number {
    let k = 0
    while (k < this.items.length && this.items[k]!.t <= simNow) k++
    if (k === 0) return 0
    const due = this.items.splice(0, k)
    for (const e of due) fn(e)
    return k
  }

  /** Forget every effect queued for after sim time t (a timeline that will not happen). Returns how many. */
  dropAfter(t: number): number {
    let k = this.items.length
    while (k > 0 && this.items[k - 1]!.t > t) k--
    const n = this.items.length - k
    this.items.length = k
    return n
  }

  /** Time of the next effect (Infinity when empty). */
  peek(): number {
    return this.items[0]?.t ?? Infinity
  }

  clear(): void {
    this.items.length = 0
  }
}

/** Structural copy of the director's AudioPort (src/game/director.ts), so this module never imports the game. */
export interface FxAudioPort {
  play(cue: string, atSimMs: number, params?: Record<string, unknown>): unknown
  stop?(handle: unknown, atSimMs?: number): void
  duckAmbience?(atSimMs: number, depthDb: number, ms: number): void
  tell?(atSimMs: number, holdMs?: number, depthDb?: number): void
  stopAll?(atSimMs?: number): void
}

/** Receives the effect of every contact cue at the cue's sim time. */
export interface FxSink {
  cue(kind: FxKind, t: number, n: number): void
}

const WINDUP_TOKEN = Symbol('fx.windup')
interface WindupToken {
  readonly [WINDUP_TOKEN]: true
}
const isToken = (h: unknown): h is WindupToken => typeof h === 'object' && h !== null && WINDUP_TOKEN in h

/**
 * Decorate the director's audio port. Every call reaches `inner` unchanged (same arguments, in the same order, and
 * play() returns the inner handle), and each contact cue also queues its effect in `sink` at the cue's sim time.
 * `inner` may be null (the anim lab plays no sound). One addition: the finisher windup's stop() marks the release
 * (the swing leaves then, before its contact cue), so when the inner port returns no voice for the windup (a locked
 * or absent engine) play() returns a token instead, whose stop() reports the release and is never forwarded.
 * duckAmbience / tell / stopAll exist on the decorated port only if `inner` has them, so the director's own
 * fallbacks (tell → duckAmbience) still choose exactly as they would for `inner`.
 */
export function fxPort(inner: FxAudioPort | null, sink: FxSink): FxAudioPort {
  const windups = new WeakSet<object>()
  const port: FxAudioPort = {
    play(cue, atSimMs, params) {
      const h = inner ? inner.play(cue, atSimMs, params) : null
      const flagged = CUE_FX_FLAGGED[cue]
      const kind = CUE_FX[cue] ?? (flagged && params && params[flagged[0]] ? flagged[1] : undefined)
      if (kind) {
        const n = params && typeof params.n === 'number' ? params.n : 0
        sink.cue(kind, atSimMs, n)
      }
      if (kind === 'windup') {
        if (h === null || h === undefined) {
          const token: WindupToken = { [WINDUP_TOKEN]: true }
          windups.add(token)
          return token
        }
        if (typeof h === 'object') windups.add(h)
      }
      return h
    },
    stop(handle, atSimMs) {
      if (typeof handle === 'object' && handle !== null && windups.has(handle)) {
        windups.delete(handle)
        if (atSimMs !== undefined) sink.cue('release', atSimMs, 0)
      }
      if (!isToken(handle)) inner?.stop?.(handle, atSimMs)
    },
  }
  if (inner?.duckAmbience) port.duckAmbience = (at, db, ms) => inner.duckAmbience!(at, db, ms)
  if (inner?.tell) port.tell = (at, hold, db) => inner.tell!(at, hold, db)
  if (inner?.stopAll) port.stopAll = (at) => inner.stopAll!(at)
  return port
}

/** Deterministic per-effect random stream (mulberry32), seeded from the effect's kind and sim time. */
export class FxRng {
  private s: number
  constructor(seed: number) {
    this.s = seed >>> 0
  }
  /** Restart the sequence from another seed (one generator serves every effect, nothing allocated). */
  reseed(seed: number): this {
    this.s = seed >>> 0
    return this
  }
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0
    let t = this.s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  range(a: number, b: number): number {
    return a + (b - a) * this.next()
  }
}

const KIND_SALT: Readonly<Record<FxKind, number>> = {
  counter: 11,
  struck: 23,
  windup: 31,
  release: 37,
  finisher: 41,
  whiff: 53,
  duck: 61,
  swipe: 71,
  boxes: 83,
  blocked: 101,
}

/** Seed of an effect: a pure function of what it is and when (sixteenths of a ms), never of the frame it spawned on. */
export function fxSeed(kind: FxKind, t: number, n: number): number {
  let h = (Math.round(t * 16) ^ Math.imul(KIND_SALT[kind], 0x9e3779b1) ^ Math.imul(n + 1, 0x85ebca6b)) >>> 0
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d)
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b)
  return (h ^ (h >>> 16)) >>> 0
}
