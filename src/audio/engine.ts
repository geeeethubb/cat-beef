// Cat Beef audio engine: one AudioContext, sim-time scheduling, voices with cooldowns and limits,
// a duckable world bus, contact ducks (a hit dips everything else for a moment) and a master limiter. The cats' voices are real recordings (samples.ts: one
// sprite fetched and decoded in the background from the title screen); everything else, and every
// voice until the recordings are decoded, is synthesized (synth/). Cue names resolve through
// layers.ts: companion cat sounds on contacts, aliases for names without a registry entry.
//
// Clock: the sim timeline excludes pause. `syncClock(simNow)` is called every frame and keeps
// `ctxTime = simMs / 1000 + offset` (smoothed, re-snapped after a jump). Suspend the context while the
// game is paused so both clocks freeze together; resume inside the tap that resumes the game.
import { audio as tuning } from '../tuning.ts'
import { CUES, LATE_MS, MOUTH_FADE_MS, crowdTrim, lateAllowanceMs, voiceKey, type ContactDuck, type Crowd, type CueDef, type CueName, type CueParamMap } from './cues.ts'
import { Graph, dbToGain, hash32, memoAdopt, mulberry32 } from './dsp.ts'
import { resolveCue, type Layer } from './layers.ts'
import { createMix, type Mix } from './mix.ts'
import { audioDebug, recordVoice, type VoiceLog, type VoiceNote, type VoiceSource } from './debug.ts'
import { loadPhrases, phraseBank, phrasesInfo, type PhrasesInfo } from './phrasebank.ts'
import { loadSamples, sampleBank, samplesInfo, type SamplesInfo } from './samples.ts'
import { warmTasks, type WarmTask } from './synth/procedural.ts'
import type { CommonParams, SynthOut } from './synth/types.ts'

export interface VoiceHandle {
  readonly id: number
  readonly cue: CueName
}

export type EngineState = 'locked' | 'running' | 'suspended' | 'interrupted' | 'closed' | 'unsupported' | 'offline'

export interface AudioEngineOptions {
  /** Render into an existing context (e.g. an OfflineAudioContext). No unlock needed; sim ms 0 = ctx 0 s. */
  context?: BaseAudioContext
  /** localStorage key for the mute flag; null disables persistence. Default 'catbeef.muted'. */
  storageKey?: string | null
  /** Master limiter + soft clip (default true). */
  limiter?: boolean
  /** Master gain (default tuning.audio.master). */
  master?: number
}

export interface AudioInfo {
  state: EngineState
  muted: boolean
  voices: number
  offsetMs: number
  sampleRate: number
  baseLatencyMs: number
  outputLatencyMs: number
  /** Procedural buffers the warm-up (title prewarm, then post-unlock) has still to build; 0 once done. */
  warmLeft: number
  /** Buffers the live context took over from the title prewarm at unlock. */
  prewarmed: number
  /** The recorded voices: loading state and timings (samples.ts). */
  samples: SamplesInfo
  /** Cash's recorded chew phrases (phrasebank.ts). */
  phrases: PhrasesInfo
}

let synthFallback = false

/**
 * Let the synthesized creature voices stand in while a recording is missing (the lab's real-cats A/B). Off by
 * default: a cat's cue whose recording is not decoded plays nothing (SOUND.md: no synthetic creature takes over).
 */
export function setSynthFallback(on: boolean): void {
  synthFallback = on
}

/** Whether a cue's recording (cues.ts `needs`) is decoded and on. */
export function recordingReady(needs: 'bank' | 'phrases' | undefined): boolean {
  if (!needs) return true
  return needs === 'bank' ? sampleBank() !== null : phraseBank() !== null
}

export interface AudioEngine {
  /**
   * Call inside a user gesture: resumes the AudioContext (creating it, webkit fallback, if prewarm did not). One-shots
   * asked for until it runs are played on its first running frame: within their late allowance as usual, and those
   * asked for at most `tuning.unlockKeepMs` before it moved up to it (a phone resumes at touchend). Safe to repeat.
   */
  unlock(): void
  /**
   * Call once on the title screen: builds the procedural buffers in short slices before any tap, on an
   * offline context at `tuning.audio.prewarmRate`. Unlock adopts them whatever the live rate (they are
   * resampled as they play), so the fight builds nothing. It also makes the live AudioContext, which a browser
   * starts suspended outside a gesture (nothing sounds), so the first press only resumes it. Also starts the
   * background fetch and decode of the recorded voices (once per page).
   */
  prewarm(): void
  readonly muted: boolean
  /** Persisted in localStorage 'catbeef.muted'; ramps the master mute gain. */
  setMuted(muted: boolean): void
  readonly state: EngineState
  readonly context: BaseAudioContext | null
  /** Suspend the context (pause). */
  suspend(): void
  /** Resume the context (outside a gesture this may be refused on iOS; prefer unlock()). */
  resume(): void
  /** Call every frame with the current sim time (ms). */
  syncClock(simNowMs: number): void
  /** Context time (s) for a sim time (ms). */
  ctxTime(simMs: number): number
  /**
   * Schedule a cue at a sim time. A time in the past plays now if within the cue's late allowance
   * (`lateAllowanceMs`: 60 ms for the chew and tell-choked cues, 400 ms otherwise); older is dropped.
   * Returns null when nothing plays (locked, muted one-shot, cooldown, too late, a name nothing is
   * defined for). Held cues sound until `stop`. Layers (layers.ts) start with the cue; an alias plays
   * its target cue.
   */
  play<C extends CueName>(cue: C, atSimMs: number, params?: CueParamMap[C]): VoiceHandle | null
  /** Stop (held: release) a voice at a sim time (default now). Null-safe. */
  stop(handle: VoiceHandle | null | undefined, atSimMs?: number): void
  /** Stop every voice of one cue. */
  stopCue(cue: CueName, atSimMs?: number): void
  /** Stop every voice except the ambience bed, reset cooldowns and the duck (rematch, replay). */
  stopAll(atSimMs?: number): void
  /** Duck the world bus (ambience, train) by `depthDb` from `atSimMs` for `ms`, then recover. */
  duckAmbience(atSimMs: number, depthDb: number, ms: number): void
  /**
   * The tell in one call: chop the la-wu (8 ms), fade any tail flagged chokeOnTell, duck the world bus.
   * Equivalent to stopCue('lawu') + duckAmbience().
   */
  tell(atSimMs: number, holdMs?: number, depthDb?: number): void
  startAmbience(): void
  stopAmbience(): void
  isPlaying(handle: VoiceHandle | null | undefined): boolean
  /** Analyser on the master output (created on demand), for meters and the lab. */
  tap(): AnalyserNode | null
  info(): AudioInfo
}

interface Voice {
  readonly id: number
  readonly cue: CueName
  /** What its cooldown and voice limit count against (cues.ts `voiceKey`). */
  readonly key: string
  readonly start: number
  end: number
  readonly out: GainNode
  /** Its play: the called cue and its layers share one, and a contact's duck never dips its own play. */
  readonly play: number
  /** After `out`: the contact ducks' gain (cues.ts `duck`), automated by `applyDucks` only. */
  readonly duck: GainNode
  readonly g: Graph
  readonly res: SynthOut
  readonly level: number
  readonly held: boolean
  readonly maxHoldEnd: number
  stopped: boolean
  /** A voice the jaw follows on sim time (CueDef.relock): its play, so `relock` can replay the rest from where the jaw is. */
  readonly call: { readonly atSim: number; readonly params: Readonly<Record<string, unknown>> } | null
}

/** A contact's duck (cues.ts `ContactDuck`) in context seconds and linear gains. */
interface DuckEvent {
  readonly play: number
  readonly at: number
  /** End of the hold: the release starts here. */
  end: number
  /** A duck held to its voice's end (`ContactDuck.untilEnd`): that voice, and the release (ms) its end allows for. */
  readonly owner: number | null
  readonly releaseMs: number
  readonly gain: number
  /** For a voice that began at `freshFrom`..`at` (its onset is still sounding): deeper. */
  readonly freshGain: number
  readonly freshFrom: number
  /** setTargetAtTime time constants (s): 95 % of the way in `attackMs` / `releaseMs`. */
  readonly attack: number
  readonly release: number
  /** Only these cues' voices dip (a reply's duck); null: every other play's. */
  readonly targets: ReadonlySet<string> | null
}

/** Whether duck `d` dips voice `v`: never its own play's, and only its targets' if it has them. */
const dips = (d: DuckEvent, v: { readonly play: number; readonly cue: string }): boolean => d.play !== v.play && (d.targets === null || d.targets.has(v.cue))

/** Clock offset error that forces a re-snap. */
const SNAP_S = 0.075

/**
 * A voice the jaw follows (CueDef.relock) is replayed from where the jaw is when the live clock comes back from
 * standing still this far off its old offset (ms), with at least `leftS` of it still to sound.
 */
const RELOCK = { minMs: 15, maxMs: 5000, leftS: 0.2 } as const

type WindowAudio = {
  AudioContext?: typeof AudioContext
  webkitAudioContext?: typeof AudioContext
  OfflineAudioContext?: typeof OfflineAudioContext
  webkitOfflineAudioContext?: typeof OfflineAudioContext
}

export function createAudio(opts: AudioEngineOptions = {}): AudioEngine {
  const storageKey = opts.storageKey === undefined ? 'catbeef.muted' : opts.storageKey
  let ctx: BaseAudioContext | null = opts.context ?? null
  const offline = ctx !== null && 'startRendering' in ctx
  let live: AudioContext | null = null
  const mixOpts = { limiter: opts.limiter ?? true, master: opts.master ?? tuning.master }
  let mix: Mix | null = ctx ? createMix(ctx, mixOpts) : null
  let unsupported = false
  let muted = offline ? false : readMuted(storageKey)
  let offset = 0
  let synced = offline
  let lastSim = 0
  /** The clock offset in force when the live context stopped running (a pause, an interruption), until it runs again. */
  let held: number | null = null
  /** A relock is starting a voice again (its own cooldown does not apply). */
  let relocking = false
  /** Handles of relocked voices: the voice that took over (its handle stops and asks the new one). */
  const moved = new Map<number, number>()
  let nextId = 1
  let nextPlay = 1
  const voices: Voice[] = []
  const ducks: DuckEvent[] = []
  const lastStart = new Map<string, number>()
  /** Recent starts (context s) per `CueDef.crowd` key: a flurry of presses gets lighter (cues.ts). */
  const crowdStarts = new Map<string, number[]>()
  /** This play's flurry trim (dB, <= 0), counting it in (`CueDef.crowd`). */
  function crowdDb(c: Crowd, when: number): number {
    const r = crowdTrim(crowdStarts.get(c.key) ?? [], when, c)
    crowdStarts.set(c.key, r.starts)
    return r.db
  }
  let amb: Voice | null = null
  let ambWanted = false
  /**
   * One-shots asked for while the first unlock's resume is still pending (the fight starts on the press, a frame
   * before the context runs): played on the first running frame, each still subject to its late allowance.
   */
  let resuming = false
  /** The live context has adopted the title prewarm and taken the decodes over (the first unlock). */
  let liveWarm = false
  const pending: { cue: string; at: number; params: unknown }[] = []
  let analyser: AnalyserNode | null = null

  const canSchedule = (): boolean => offline || (live !== null && live.state === 'running')
  const now = (): number => ctx?.currentTime ?? 0
  const offlineEnd = (): number => {
    const c = ctx as OfflineAudioContext
    return c.length / c.sampleRate
  }

  /** Sim ms → ctx s, anchoring the clock on first use. */
  function toCtx(simMs: number): number {
    // (anchored on first use; while a stopped context is coming back the old offset stands until syncClock re-snaps)
    if (!synced && ctx && held === null) {
      offset = ctx.currentTime - simMs / 1000
      synced = true
    }
    return simMs / 1000 + offset
  }

  /** A debug log entry (debug.ts) for a voice of `cue` asked for at sim `atSimMs`, starting at ctx `when`. */
  function logEntry(cue: CueName, atSimMs: number, when: number, end: number, src: VoiceSource, n: VoiceNote | null, skipped?: string): VoiceLog {
    const sim = (x: number): number => (Number.isFinite(x) ? (x - offset) * 1000 : x)
    const t = ctx?.currentTime ?? 0
    const sounding = voices.filter((o) => CUES[o.cue].bus === 'voice' && !o.stopped && o.start <= when + 1e-6 && o.end > when && o.end > t).length
    return {
      ctx: offline ? 'offline' : 'live',
      cue,
      at: atSimMs,
      start: sim(when),
      end: sim(end),
      src,
      bank: samplesInfo().state,
      phrases: phrasesInfo().state,
      take: n?.take ?? null,
      takes: [],
      rate: n?.rate ?? null,
      voices: CUES[cue].bus === 'voice' ? sounding : 0,
      smacks: 0,
      ...(skipped ? { skipped } : {}),
    }
  }

  // ── warm-up of the procedural buffers (synth/procedural.ts warmTasks) ────────
  let warmLeft = 0
  let prewarmed = 0
  let pre: { ctx: BaseAudioContext; stop: () => void } | null = null

  /**
   * Build `tasks` a slice at a time, a turn every 16 ms. A turn works for a share of the time since the
   * last turn ended (`tuning.warm`: about half the thread until `introUntil`, a quarter after), so when
   * frames run long (a slow phone) the turns grow with them instead of starving. No call is long (a
   * long buffer takes many). Returns a stop.
   */
  function runWarm(tasks: WarmTask[], introUntil = -Infinity): () => void {
    let stopped = false
    let lastEnd = performance.now()
    warmLeft = tasks.length
    const step = (): void => {
      if (stopped) return
      const t0 = performance.now()
      const share = t0 < introUntil ? tuning.warm.intro : tuning.warm.idle
      const budget = Math.min(share.capMs, Math.max(4, share.k * (t0 - lastEnd)))
      while (tasks.length && performance.now() - t0 < budget) if (tasks[0]!()) tasks.shift()
      warmLeft = tasks.length
      lastEnd = performance.now()
      if (tasks.length) setTimeout(step, 16)
    }
    setTimeout(step, 0)
    return () => {
      stopped = true
    }
  }

  /**
   * The live context's warm-up: adopt everything the title prewarm finished, at any live rate (a source
   * node resamples a 48 kHz buffer on a 44.1 kHz context as it already does for every pitch offset, and
   * the synths time buffers by `duration`), then build the rest in slices, hardest during the round
   * intro (nothing to answer yet). A cue that needs a buffer before then builds it whole (identical bytes).
   */
  function warm(c: AudioContext): void {
    if (pre) {
      pre.stop()
      prewarmed = memoAdopt(pre.ctx, c)
      pre = null
    }
    runWarm(warmTasks(c), performance.now() + tuning.warm.introMs)
  }

  function onState(): void {
    if (synced && held === null) held = offset
    synced = false
    if (live?.state === 'running' && ambWanted && !amb) startAmb()
  }

  function stopVoice(v: Voice, at: number, fade?: number): void {
    if (v.stopped) return
    v.stopped = true
    // Already over by `at`: nothing to stop. (A second stop() on its sources would move their end
    // later on a context that has not rendered that far yet, as in an offline replay.)
    if (at >= v.end) return
    if (at <= v.start + 1e-4) {
      // Never started: silence it entirely.
      v.out.gain.setValueAtTime(0, v.start)
      v.g.stop(v.start)
      v.end = v.start + 0.01
    } else if (v.res.release && fade === undefined) {
      const silent = v.res.release(at)
      v.g.stop(silent + 0.02)
      v.end = Math.min(v.end, silent + 0.02)
    } else {
      const f = fade ?? v.res.cut ?? 0.012
      v.out.gain.setValueAtTime(v.level, at)
      v.out.gain.linearRampToValueAtTime(0, at + f)
      v.g.stop(at + f + 0.005)
      v.end = Math.min(v.end, at + f + 0.005)
    }
    endDucks(v, at)
  }

  /**
   * A voice cut early (`stopVoice`): a duck held to its end (`ContactDuck.untilEnd`: the street under Cash's phrase)
   * releases from its new end, not the end it was planned to have (V2 review: a bap that cut the phrase left the street
   * down until the yowl's planned end).
   */
  function endDucks(v: Voice, at: number): void {
    for (const d of ducks) {
      if (d.owner !== v.id) continue
      const end = Math.max(d.at + 0.05, v.end - d.releaseMs / 2000, at + 0.001)
      if (end >= d.end) continue
      d.end = end
      for (const o of voices) if (dips(d, o) && o.end > at && o.start < d.end + 1) applyDucks(o, Math.max(at, o.start))
    }
  }

  /** The voice a handle's id names now (a relocked voice hands its handle on). */
  function voiceOf(id: number): Voice | undefined {
    let i = id
    for (let k = 0; k < 16 && moved.has(i); k++) i = moved.get(i)!
    return voices.find((x) => x.id === i)
  }

  /**
   * The live context stood still while the sim ran on, or ran on after the sim stopped: a pause's suspend and its
   * resume take effect some tens of ms after the sim stops and starts, so a voice the jaw follows on sim time
   * (CueDef.relock: Cash's phrase) comes back `dMs` off its jaw (V2 review: about 40 ms behind it; headless Edge, a
   * 500 ms pause: 57-76 ms behind in 5 runs). Replay the rest of its take from where the jaw is (`fromMs`; the old voice
   * is stolen with the usual 15 ms fade), and hand its handle on so the director's stop still reaches it. A smaller
   * error is left alone, and a muted engine starts nothing (as for any one-shot).
   */
  function relock(dMs: number, simNow: number): void {
    if (!ctx || muted || Math.abs(dMs) < RELOCK.minMs || Math.abs(dMs) > RELOCK.maxMs) return
    const t = ctx.currentTime
    for (const v of voices.slice()) {
      if (!v.call || v.stopped || v.start >= t || v.end - t < RELOCK.leftS) continue
      const p = v.call.params
      const fromMs = (typeof p.fromMs === 'number' ? p.fromMs : 0) + (simNow - v.call.atSim)
      if (!(fromMs > 0)) continue
      relocking = true
      let nv: Voice | null = null
      try {
        nv = start(v.cue, simNow, { ...p, fromMs } as never, v.play)
      } finally {
        relocking = false
      }
      if (!nv) continue
      moved.set(v.id, nv.id)
      stopVoice(v, t, 0.015)
    }
  }

  function sweep(t: number): void {
    for (let k = voices.length - 1; k >= 0; k--) {
      const v = voices[k]!
      if (v.held && !v.stopped && t >= v.maxHoldEnd - 0.05) stopVoice(v, Math.max(t, v.maxHoldEnd))
      if (v.end + 0.25 < t) {
        try {
          v.out.disconnect()
          v.duck.disconnect()
        } catch {
          // already disconnected
        }
        voices.splice(k, 1)
        if (v === amb) amb = null
      }
    }
    for (let k = ducks.length - 1; k >= 0; k--) if (ducks[k]!.end + 1 < t) ducks.splice(k, 1)
  }

  /**
   * (Re)schedule a voice's duck gain from `from` on: the deepest contact duck of another play in force at each
   * moment, reached with the duck's attack and left with its release (setTargetAtTime: continuous wherever the
   * curve is when a new duck arrives, on every engine). A voice that starts inside a hold starts dipped.
   */
  function applyDucks(v: Voice, from: number): void {
    const t0 = Math.max(from, v.start)
    const list = ducks.filter((d) => dips(d, v) && d.end > t0 && d.at < v.end)
    if (!list.length) return
    const depth = (d: DuckEvent): number => (v.start >= d.freshFrom - 1e-9 && v.start <= d.at + 1e-9 ? d.freshGain : d.gain)
    // the target just before (`before`) or from `t` on
    const target = (t: number, before: boolean): number => {
      let g = 1
      for (const d of list) if (before ? d.at < t && t <= d.end : d.at <= t && t < d.end) g = Math.min(g, depth(d))
      return g
    }
    // the time constant of the ducks starting (attack) or ending (release) at `t`
    const tc = (k: 'attack' | 'release', t: number): number => {
      const m = list.filter((d) => (k === 'attack' ? d.at : d.end) === t)
      return (m.length ? m : list).reduce((a, d) => Math.max(a, d[k]), 0)
    }
    const times = [...new Set([t0, ...list.map((d) => d.at), ...list.map((d) => d.end)])].filter((t) => t >= t0).sort((a, b) => a - b)
    const p = v.duck.gain
    p.cancelScheduledValues(t0)
    for (const t of times) {
      const now = target(t, false)
      if (t === v.start) {
        p.setValueAtTime(now, t)
        continue
      }
      const was = target(t, true)
      if (now < was) p.setTargetAtTime(now, t, tc('attack', t))
      else if (now > was) p.setTargetAtTime(now, t, tc('release', t))
    }
  }

  /** A contact cue's duck: every other play's voice sounding over its hold dips (cues.ts `ContactDuck`). */
  function addDuck(v: Voice, spec: ContactDuck): void {
    const d: DuckEvent = {
      play: v.play,
      owner: spec.untilEnd ? v.id : null,
      releaseMs: spec.releaseMs,
      at: v.start,
      end: spec.untilEnd && Number.isFinite(v.end) ? Math.max(v.start + 0.05, v.end - spec.releaseMs / 2000) : v.start + spec.holdMs / 1000,
      gain: dbToGain(-Math.abs(spec.db)),
      freshGain: dbToGain(-Math.abs(spec.freshDb)),
      freshFrom: v.start - spec.freshMs / 1000,
      attack: spec.attackMs / 3000,
      release: spec.releaseMs / 3000,
      targets: spec.targets ? new Set(spec.targets) : null,
    }
    ducks.push(d)
    for (const o of voices) if (dips(d, o) && o.end > d.at && o.start < d.end) applyDucks(o, d.at)
  }

  /** A layer's start (sim ms): its delay, then (layers.ts `after`) its turn after the voices it waits for. */
  function layerTime(l: Layer, atSimMs: number): number {
    const at = atSimMs + Math.max(0, l.dt)
    if (!l.after || !ctx) return at
    const when = toCtx(at)
    let end = -Infinity
    for (const v of voices) {
      if (l.after.cues.includes(v.cue) && !v.stopped && v.start <= when + 1e-6 && v.end > when && Number.isFinite(v.end)) end = Math.max(end, v.end)
    }
    if (end === -Infinity) return at
    const turn = (end - toCtx(0)) * 1000 + l.after.gapMs
    return Math.max(at, Math.min(atSimMs + l.after.maxMs, turn))
  }

  function start<C extends CueName>(cue: C, atSimMs: number, params: CueParamMap[C] | undefined, play: number): Voice | null {
    const c = ctx
    const m = mix
    if (!c || !m) return null
    const def = CUES[cue] as CueDef<CueParamMap[C]>
    const t = c.currentTime
    let when = toCtx(atSimMs)
    const dbg = audioDebug()
    const skip = (why: string, src: VoiceSource = 'none'): null => {
      if (dbg) recordVoice(logEntry(cue, atSimMs, when, when, src, null, why))
      return null
    }
    // a late play sounds now, within its cue's allowance (strict for the chew, lenient for contacts)
    if (when < t - lateAllowanceMs(def) / 1000) return skip('late')
    if (when < t) when = t
    // a cat's voice without its recording plays nothing (the visual cue stays): no synthesized creature
    const ready = recordingReady(def.needs)
    if (!ready && !synthFallback) return skip(def.needs ?? 'bank', 'silent')
    const key = voiceKey(cue, def, params)
    const last = lastStart.get(key)
    if (!relocking && last !== undefined && def.cooldownMs > 0 && Math.abs(when - last) < def.cooldownMs / 1000) return skip('cooldown')
    const overlapping = voices.filter((v) => v.key === key && !v.stopped && v.start <= when + 1e-4 && v.end > when)
    if (overlapping.length >= def.maxVoices) {
      const oldest = overlapping.reduce((a, b) => (a.start <= b.start ? a : b))
      stopVoice(oldest, Math.max(when, oldest.start + 1e-3), 0.015)
    }
    // one mouth: a voice that yields to the cat's own (Mango's taunt to the growl) does not start over it
    if (def.yieldsTo && voices.some((o) => def.yieldsTo!.includes(o.key) && !o.stopped && o.start <= when + 1e-4 && o.end > when)) return skip('mouth')
    // one mouth: the same cat's grumble, hiss or reaction still sounding fades out, silent at this onset
    if (def.mouth) {
      const f = MOUTH_FADE_MS / 1000
      for (const o of voices) if (def.mouth.includes(o.key) && !o.stopped && o.start < when && o.end > when - f) stopVoice(o, Math.max(t, o.start + 1e-3, when - f), f)
    }
    const p = (params ?? {}) as CueParamMap[C]
    const common = p as CommonParams
    const rng = mulberry32(common.seed ?? hash32(cue, Math.round(atSimMs * 4)))
    const semis = (common.pitch ?? 0) + (def.pitchVar > 0 ? (rng() * 2 - 1) * def.pitchVar : 0)
    const level = dbToGain(def.gainDb + (common.gainDb ?? 0) + (def.crowd ? crowdDb(def.crowd, when) : 0))
    const out = c.createGain()
    out.gain.value = level
    const duck = c.createGain()
    out.connect(duck)
    duck.connect(m.bus[def.bus])
    const g = new Graph(c)
    let res: SynthOut
    const notes: VoiceNote[] = []
    const note = dbg ? (n: VoiceNote): void => void notes.push(n) : undefined
    try {
      res = def.synth({ g, ctx: c, out, t: when, rng, semis, ...(note ? { note } : {}) }, p)
    } catch (e) {
      out.disconnect()
      duck.disconnect()
      console.warn(`[audio] cue ${cue} failed`, e)
      return null
    }
    const v: Voice = {
      id: nextId++,
      cue,
      key,
      start: when,
      end: res.end,
      out,
      play,
      duck,
      g,
      res,
      level,
      held: def.held,
      maxHoldEnd: def.held && def.maxHoldMs ? when + def.maxHoldMs / 1000 : Infinity,
      stopped: false,
      call: def.relock ? { atSim: atSimMs, params: { ...(params as Record<string, unknown> | undefined) } } : null,
    }
    if (dbg) {
      const rec = notes.filter((n) => n.take !== undefined)
      const src: VoiceSource = def.needs ? (ready ? 'recorded' : 'synth') : notes.some((n) => n.src === 'recorded') ? 'recorded' : 'synth'
      const e = logEntry(cue, atSimMs, when, res.end, src, rec[rec.length - 1] ?? null)
      e.takes = rec.map((n) => n.take!)
      e.smacks = notes.filter((n) => n.smack).length
      recordVoice(e)
    }
    // ... and one starting silences the voices that yield to it (from its onset; one not begun yet never sounds)
    for (const o of voices) if (!o.stopped && o.end > when && CUES[o.cue].yieldsTo?.includes(key)) stopVoice(o, Math.max(when, o.start), MOUTH_FADE_MS / 1000)
    voices.push(v)
    lastStart.set(key, when)
    if (def.duck) addDuck(v, def.duck)
    applyDucks(v, when)
    if (offline && res.tick) res.tick(offlineEnd())
    return v
  }

  function startAmb(): void {
    if (amb || !ctx || !canSchedule()) return
    const simNow = synced ? (ctx.currentTime - offset) * 1000 : lastSim
    amb = start('ambience', simNow, {}, 0)
  }

  function resetDuck(at: number): void {
    if (!mix) return
    const p = mix.duck.gain
    p.cancelScheduledValues(at)
    p.setTargetAtTime(1, at, 0.05)
  }

  /**
   * The one-shots the first press asked for before the context ran (`pending`), on its first running frame. A phone
   * resumes it at touchend, not at the touch's pointerdown, so after a press held longer than a cue's late allowance
   * (400 ms) the swing and the hit it started were dropped as stale. When one of them would be, every one asked for
   * within `tuning.unlockKeepMs` moves up by the same amount: the oldest sounds now and the rest keep their spacing
   * (the hit 110 ms after the swing, the collar tick after the hit). A quick resume changes nothing. The strict cues
   * (the chew, what the tell chokes) and the phrases (the director joins them where the jaw is) keep their own window.
   */
  function replayPending(list: readonly { cue: string; at: number; params: unknown }[], simNow: number): void {
    const def = (q: { cue: string }): CueDef<never> | undefined => CUES[q.cue as CueName] as CueDef<never> | undefined
    const kept = list.filter((q) => {
      const d = def(q)
      return !!d && !d.relock && lateAllowanceMs(d) >= LATE_MS.lenient && simNow - q.at <= tuning.unlockKeepMs
    })
    const stale = kept.some((q) => simNow - q.at > lateAllowanceMs(def(q)!))
    const shift = stale ? simNow - Math.min(...kept.map((q) => q.at)) : 0
    for (const q of list) engine.play(q.cue as never, kept.includes(q) ? q.at + shift : q.at, q.params as never)
  }

  const unknown = new Set<string>()

  /** Make the live context (suspended unless inside a gesture) and its mix; unlock() warms it. False: unsupported. */
  function createLive(): boolean {
    const w = globalThis as unknown as WindowAudio
    const Ctor = w.AudioContext ?? w.webkitAudioContext
    if (!Ctor) {
      unsupported = true
      return false
    }
    let c: AudioContext
    try {
      c = new Ctor({ latencyHint: 'interactive' })
    } catch {
      try {
        c = new Ctor()
      } catch {
        unsupported = true
        return false
      }
    }
    live = c
    ctx = c
    mix = createMix(c, mixOpts)
    mix.mute.gain.value = muted ? 0 : 1
    c.onstatechange = onState
    return true
  }

  let voiceTries = 0
  let voiceTryAt = -Infinity
  /**
   * A recorded voice file whose load failed is fetched again on this press, at most every voiceRetry.everyMs and
   * voiceRetry.tries times in all (a phone that drops the network for a moment gets its cats back mid-session).
   */
  function retryVoices(): void {
    const s = samplesInfo().state
    const p = phrasesInfo().state
    if (s !== 'failed' && p !== 'failed') return
    const t = globalThis.performance?.now() ?? Date.now()
    if (voiceTries >= tuning.voiceRetry.tries || t - voiceTryAt < tuning.voiceRetry.everyMs) return
    voiceTries++
    voiceTryAt = t
    if (s === 'failed') void loadSamples(live)
    if (p === 'failed') void loadPhrases(live)
  }

  const engine: AudioEngine = {
    prewarm() {
      if (!offline && !unsupported) {
        void loadSamples()
        void loadPhrases()
      }
      // the live context is made here, at load and outside a gesture, so the browser starts it suspended and the
      // first press only resumes it and adopts this prewarm (cycle 2: constructing it inside the press was part of
      // the first-tap stall). Nothing sounds until unlock() resumes it.
      if (!offline && !unsupported && !live) createLive()
      if (offline || liveWarm || pre || unsupported) return
      const w = globalThis as unknown as WindowAudio
      const Off = w.OfflineAudioContext ?? w.webkitOfflineAudioContext
      if (!Off) return
      let c: OfflineAudioContext
      try {
        c = new Off(1, 1, tuning.prewarmRate)
      } catch {
        return
      }
      pre = { ctx: c, stop: runWarm(warmTasks(c)) }
    },

    unlock() {
      if (offline || unsupported) return
      if (!live && !createLive()) return
      if (!live) return
      if (!liveWarm) {
        // adopt the title prewarm and take the decodes over (cheap: the buffers exist, the context exists)
        liveWarm = true
        warm(live)
        void loadSamples(live)
        void loadPhrases(live)
      } else retryVoices()
      if (live.state !== 'running') {
        resuming = true
        live.resume().catch(() => undefined)
      }
      try {
        // iOS: a one-sample silent buffer started inside the gesture unlocks the output.
        const b = live.createBuffer(1, 1, live.sampleRate)
        const src = live.createBufferSource()
        src.buffer = b
        src.connect(live.destination)
        src.start(0)
      } catch {
        // ignore
      }
      if (ambWanted) startAmb()
    },

    get muted() {
      return muted
    },

    setMuted(b) {
      muted = b
      if (storageKey !== null) {
        try {
          localStorage.setItem(storageKey, b ? '1' : '0')
        } catch {
          // private mode / no storage
        }
      }
      if (mix && ctx) {
        const p = mix.mute.gain
        const t = ctx.currentTime
        p.cancelScheduledValues(t)
        p.setTargetAtTime(b ? 0 : 1, t, 0.015)
      }
    },

    get state(): EngineState {
      if (unsupported) return 'unsupported'
      if (offline) return 'offline'
      if (!live) return 'locked'
      return live.state as EngineState
    },

    get context() {
      return ctx
    },

    suspend() {
      live?.suspend().catch(() => undefined)
    },

    resume() {
      live?.resume().catch(() => undefined)
    },

    syncClock(simNowMs) {
      lastSim = simNowMs
      if (!live || offline) return
      if (live.state !== 'running') {
        if (synced && held === null) held = offset
        synced = false
        return
      }
      const t = live.currentTime
      const target = t - simNowMs / 1000
      if (!synced || Math.abs(target - offset) > SNAP_S) {
        const was = synced ? null : held
        offset = target
        synced = true
        held = null
        if (was !== null) relock((target - was) * 1000, simNowMs)
      } else offset += (target - offset) * 0.1
      sweep(t)
      amb?.res.tick?.(t + 3)
      if (resuming) {
        resuming = false
        replayPending(pending.splice(0), simNowMs)
      }
    },

    ctxTime(simMs) {
      return toCtx(simMs)
    },

    play(cue, atSimMs, params) {
      if (!canSchedule()) {
        // the press that resumes the context has started the fight: keep its one-shots (a held cue needs a handle now)
        if (resuming && live && CUES[cue as keyof typeof CUES] && !CUES[cue as keyof typeof CUES].held && pending.length < 16) pending.push({ cue, at: atSimMs, params })
        return null
      }
      const r = resolveCue(cue, params as Record<string, unknown> | undefined)
      if (!r) {
        if (!unknown.has(cue)) console.warn(`[audio] no cue ${cue}`)
        unknown.add(cue)
        return null
      }
      const pid = nextPlay++
      let v: Voice | null = null
      if (r.cue) {
        if (muted && !CUES[r.cue].held) return null
        v = start(r.cue, atSimMs, r.params as never, pid)
        if (!v) return null
      }
      let first: Voice | null = null
      for (const l of r.layers) {
        if (muted && !CUES[l.cue].held) continue
        const lv = start(l.cue, layerTime(l, atSimMs), l.params as never, pid)
        if (lv && l.duck) addDuck(lv, l.duck)
        first ??= lv
      }
      const h = v ?? first
      return h ? { id: h.id, cue: h.cue } : null
    },

    stop(handle, atSimMs) {
      if (!handle || !ctx) return
      const v = voiceOf(handle.id)
      if (!v) return
      const t = ctx.currentTime
      stopVoice(v, atSimMs === undefined ? t : Math.max(t, toCtx(atSimMs)))
    },

    stopCue(cue, atSimMs) {
      if (!ctx) return
      const t = ctx.currentTime
      const at = atSimMs === undefined ? t : Math.max(t, toCtx(atSimMs))
      for (const v of voices) if (v.cue === cue) stopVoice(v, at)
    },

    stopAll(atSimMs) {
      if (!ctx) return
      const t = ctx.currentTime
      const at = atSimMs === undefined ? t : Math.max(t, toCtx(atSimMs))
      for (const v of voices) if (v !== amb) stopVoice(v, at, 0.03)
      lastStart.clear()
      crowdStarts.clear()
      ducks.length = 0
      if (amb) {
        amb.duck.gain.cancelScheduledValues(at)
        amb.duck.gain.setTargetAtTime(1, at, 0.05)
      }
      resetDuck(at)
    },

    duckAmbience(atSimMs, depthDb, ms) {
      if (!ctx || !mix) return
      const at = Math.max(ctx.currentTime, toCtx(atSimMs))
      const p = mix.duck.gain
      p.cancelScheduledValues(at)
      p.setTargetAtTime(dbToGain(-Math.abs(depthDb)), at, 0.012)
      p.setTargetAtTime(1, at + Math.max(0, ms) / 1000, 0.14)
    },

    tell(atSimMs, holdMs = 480, depthDb = 12) {
      if (!ctx) return
      const at = Math.max(ctx.currentTime, toCtx(atSimMs))
      for (const v of voices) {
        if (v.cue === 'lawu' || v.cue === 'smack') stopVoice(v, at, 0.008)
        // a phrase is planned to end before the tell; one still sounding (a late frame) fades in 20 ms, click-free
        else if (v.cue === 'cashPhrase') stopVoice(v, at, 0.02)
        else if (CUES[v.cue].chokeOnTell) stopVoice(v, at, 0.06)
      }
      engine.duckAmbience(atSimMs, depthDb, holdMs)
    },

    startAmbience() {
      ambWanted = true
      startAmb()
    },

    stopAmbience() {
      ambWanted = false
      if (amb && ctx) stopVoice(amb, ctx.currentTime)
      amb = null
    },

    isPlaying(handle) {
      if (!handle) return false
      const v = voiceOf(handle.id)
      return !!v && !v.stopped && v.end > now()
    },

    tap() {
      if (!ctx || !mix) return null
      if (!analyser) {
        analyser = ctx.createAnalyser()
        analyser.fftSize = 2048
        analyser.smoothingTimeConstant = 0
        mix.output.connect(analyser)
      }
      return analyser
    },

    info() {
      const lc = live as (AudioContext & { outputLatency?: number }) | null
      return {
        state: engine.state,
        muted,
        voices: voices.length,
        offsetMs: offset * 1000,
        sampleRate: ctx?.sampleRate ?? 0,
        baseLatencyMs: (lc?.baseLatency ?? 0) * 1000,
        outputLatencyMs: (lc?.outputLatency ?? 0) * 1000,
        warmLeft,
        prewarmed,
        samples: samplesInfo(),
        phrases: phrasesInfo(),
      }
    },
  }
  return engine
}

function readMuted(key: string | null): boolean {
  if (key === null) return false
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}
