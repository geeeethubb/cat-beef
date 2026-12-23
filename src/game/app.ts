// Browser driver: one pause-excluded sim clock, DOM input → gestures → round, director, HUD, audio,
// settings, attract loop, instant replay and dynamic resolution. Outcomes come from the Round only.
import * as THREE from 'three'
import { createStage } from '../render/stage.ts'
import { loadSet, SET_FILES, type SetHandles } from '../render/set/loadSet.ts'
import { createCast } from '../render/cat/cast.ts'
import { createWarmEnv } from '../render/envmap.ts'
import { CameraRig } from '../render/camera.ts'
import { addPlaceholderSet } from '../render/placeholder.ts'
import { Director, SHOW, type AudioPort } from './director.ts'
import { Round } from '../sim/round.ts'
import { BeginnerRound } from '../sim/beginner.ts'
import { PadPrompts } from '../sim/prompts.ts'
import type { BeginnerPlayer } from '../sim/beginner-sim.ts'
import { isV2Plan, v2PlanOptions, v2Player } from '../sim/bot-v2.ts'
import { GestureRecognizer } from '../sim/gestures.ts'
import { Bot, ATTRACT, BAP_KO, CLEAN_KO, FLINCH, LOSS, TIE, SPAM, WHIFF, type Plan } from '../sim/bot.ts'
import { attractOver, demoStartMs, rematchOpen as rematchGate, reelDemo, type Demo, type FlowView } from '../sim/flow.ts'
import type { AnyInput, BeginnerAttack, Controls, GameEvent, Outcome } from '../sim/types.ts'
import { PressLog, pressHook } from '../sim/presslog.ts'
import { createHud, defaultHudView, type HudPad, type HudPrompt, type HudV2, type HudView } from '../hud/hud.ts'
import { KeyTracker, PadTracker, keyVerb } from '../sim/pads.ts'
import { BapShown, GrowlShown } from '../hud/growl.ts'
import { createAudio, type AudioEngine } from '../audio/index.ts'
import { recordingPort, replayCalls, type AudioCall } from '../audio/record.ts'
import { encodeWav, renderScript } from '../audio/offline.ts'
import { bap as B, beginner as B2, beginnerRules, flow, rules, round as R, render as budget } from '../tuning.ts'
import { poster } from '../boot/poster.ts'
import { createImpactFx } from '../render/fx/index.ts'
import { InputHold, RefreshMeter, ResolutionGovernor, holdTarget, runCatchUpSlice, windowClose, type CatchUpCursor } from './pacing.ts'

type Mode = 'title' | 'fight' | 'replay'

interface Settings {
  reducedMotion: boolean
  leftHanded: boolean
}

const LS = {
  motion: 'catbeef.reducedMotion',
  hand: 'catbeef.leftHanded',
  dodges: 'catbeef.dodges',
  /** 'classic' plays the V1 rules (hold to growl, swipe to dodge); anything else the V2 beginner duel. */
  controls: 'catbeef.controls',
  /** '1' once the first-minute lesson has run on this device: later fresh visits start with the real round. */
  lessonDone: 'catbeef.lessonDone',
  /** '1' once the dodge-twice challenge is won: the small crown on Mango's plate. */
  crown: 'catbeef.crown',
  /** Real perfect ducks still to go before the DUCK pad stops glowing in warnings (src/sim/prompts.ts; C3-03). */
  duckPrompt: 'catbeef.duckPromptLeft',
}
/** The V2 title reel (src/sim/bot-v2.ts plans), in order, then round again. */
const V2_REEL = ['v2win', 'v2double', 'v2loss', 'v2big'] as const

/**
 * Which rules run: a classic capture plan name keeps the classic rules (existing e2e and tools/review-pack.mjs), a V2
 * plan name the beginner duel; otherwise ?controls=classic|beginner, then localStorage catbeef.controls, then the V2
 * beginner duel (the default).
 */
function pickControls(q: URLSearchParams): Controls {
  const plan = q.get('plan')
  if (plan && PLANS[plan]) return 'classic'
  if (isV2Plan(plan)) return 'beginner'
  const c = q.get('controls')
  if (c === 'classic' || c === 'beginner') return c
  if (q.get('capture') === '1') return 'classic' // a capture with no plan plays the classic 'clean' plan
  return localStorage.getItem(LS.controls) === 'classic' ? 'classic' : 'beginner'
}
const PLANS: Record<string, Plan> = { attract: ATTRACT, clean: CLEAN_KO, loss: LOSS, tie: TIE, spam: SPAM, flinch: FLINCH, whiff: WHIFF, bapko: BAP_KO }

function loadSettings(): Settings {
  const rm = localStorage.getItem(LS.motion)
  return {
    reducedMotion: rm === null ? matchMedia('(prefers-reduced-motion: reduce)').matches : rm === '1',
    leftHanded: localStorage.getItem(LS.hand) === '1',
  }
}

export async function startApp(): Promise<void> {
  const q = new URLSearchParams(location.search)
  const capture = q.get('capture') === '1'
  let controls: Controls = pickControls(q)
  let v2 = controls === 'beginner'
  const canvas = document.getElementById('view') as HTMLCanvasElement
  const frameEl = document.getElementById('frame') as HTMLElement
  const hudRoot = document.getElementById('hud') as HTMLElement
  const settings = loadSettings()

  // ── world ───────────────────────────────────────────────────────────────
  // index.html paints the loading poster; let it reach the screen before the WebGL context and the environment
  // map keep the GPU busy
  const boot = poster()
  // The display's refresh is measured from here, under the poster, before any frame is drawn: a GPU that later
  // misses refreshes cannot pass its cadence off as the display's (src/game/pacing.ts RefreshMeter). The frame
  // loop takes over on its first frame.
  const meter = new RefreshMeter(budget.refresh, budget.targetFrameMs)
  let bootRaf = requestAnimationFrame(function sample(t: number): void {
    meter.tick(t)
    bootRaf = requestAnimationFrame(sample)
  })
  await boot.painted()
  const stage = createStage(canvas)
  // the set, the cats and their coats download together under the poster (the set's requests go out before the
  // environment map blocks the main thread); the set's shaders compile while the cats are still arriving, the
  // rest once everything is in, before the first frame is drawn
  const setLoading = loadSet(stage.scene, new URL('assets/set/', location.href).href, [...SET_FILES], boot.report).then(async (s) => {
    await stage.precompile()
    return s
  })
  await new Promise((resolve) => setTimeout(resolve, 0)) // the requests leave once this task ends
  let env = createWarmEnv(stage.renderer)
  const [setLoaded, cast] = await Promise.all([
    setLoading,
    createCast(stage.scene, { base: new URL('assets/cats/', location.href).href, envMap: env, report: boot.report }),
  ])
  let set: SetHandles | null = setLoaded
  if (set.loaded.length === 0) {
    addPlaceholderSet(stage.scene, { cats: false })
    set = null
  }
  boot.loaded()
  // impact effects: in the scene before the precompile, so their programs and atlas are ready before the first hit
  const fx = createImpactFx(stage, cast, { reducedMotion: () => settings.reducedMotion })
  cast.sleeper.holder.visible = true
  await stage.precompile(true)
  cast.sleeper.holder.visible = false
  boot.hideAfterRender(stage.scene, capture || settings.reducedMotion)
  const cam = new CameraRig(stage.camera, 'intro')
  cam.reducedMotion = settings.reducedMotion

  // ── audio + HUD ─────────────────────────────────────────────────────────
  const audio: AudioEngine = createAudio()
  // build the procedural buffers in slices while the title plays, so the first fight builds none
  if (!capture) audio.prewarm()
  let showNow = 0
  /** Sim time of the frame on screen (replay time during a replay): the nerve bars' clock. */
  let simShown = 0
  const hud = createHud(
    hudRoot,
    {
      // keyboard activation of the focused title button only: a pointer press reaches frameEl's pointerdown
      onStart: () => {
        if (mode === 'title' && !paused()) startFromTitle(clock())
      },
      onRematch: () => rematch(clock()),
      onReplay: () => startReplay(),
      onResume: () => (glState === 'gone' ? location.reload() : resume()),
      onToggleMute: () => audio.setMuted(!audio.muted),
      onToggleReducedMotion: () => {
        settings.reducedMotion = !settings.reducedMotion
        localStorage.setItem(LS.motion, settings.reducedMotion ? '1' : '0')
        cam.reducedMotion = settings.reducedMotion
        director.reducedMotion = settings.reducedMotion
      },
      onToggleLeftHanded: () => {
        settings.leftHanded = !settings.leftHanded
        localStorage.setItem(LS.hand, settings.leftHanded ? '1' : '0')
        gestures.setMirror(settings.leftHanded)
      },
      onPad: (kind, e) => padDown(kind, e),
      onPause: () => pause(),
      onHelp: (open) => setHelp(open),
      onPractice: () => practiceNow(),
      onToggleClassic: () => applyControls(v2 ? 'classic' : 'beginner'),
      onExit: () => exitToTitle(),
      onChallenge: () => startChallenge(clock()),
    },
    { sleeperDelayMs: SHOW.sleeperDelayMs, now: () => showNow, barNow: () => simShown },
  )
  // paint the fight widgets once under the title, so their GPU pipelines are built before the first fight
  if (!capture) hud.warm()
  const livePort: AudioPort = {
    play: (cue, at, params) => audio.play(cue as never, at, params as never),
    stop: (h, at) => audio.stop(h as never, at),
    duckAmbience: (at, db, ms) => audio.duckAmbience(at, db, ms),
    tell: (at, hold, db) => audio.tell(at, hold, db),
    stopAll: (at) => audio.stopAll(at),
  }
  // Capture mode logs every director audio call (sim times) so __catbeef.renderAudio() can render the
  // round's exact soundtrack offline (src/audio/record.ts); a headless capture plays nothing itself.
  const audioLog: AudioCall[] = []
  const audioPort: AudioPort = capture ? recordingPort(livePort, audioLog, () => (manual ? manualNow : clock())) : livePort
  const director = new Director(cast, cam, { audio: audioPort, hud, set, reducedMotion: settings.reducedMotion })
  // every contact cue also queues its impact effect at the cue's sim time (calls reach the audio port unchanged)
  director.audio = fx.port(director.audio)

  // ── clock (pause-excluded) ──────────────────────────────────────────────
  const origin = performance.now()
  let pausedTotal = 0
  let pausedAt = NaN
  let manual = capture // capture mode: time only moves through __catbeef.seek()
  let manualNow = 0
  // pause-excluded: the pause in progress counts too, so time stands still on the pause screen
  const clock = (realT = performance.now()): number =>
    manual ? manualNow : realT - origin - pausedTotal - (Number.isNaN(pausedAt) ? 0 : Math.max(0, realT - pausedAt))
  const paused = (): boolean => !Number.isNaN(pausedAt)

  // ── round state ─────────────────────────────────────────────────────────
  let mode: Mode = 'title'
  let round!: Round | BeginnerRound
  let bot: Bot | BeginnerPlayer | null = null
  let fresh: GameEvent[] = []
  /**
   * Delivery log for instant replay: every input with the round time it was fed at (the last advanceTo).
   * Replaying advances to exactly that time before feeding it, so inputs that arrived after a transition
   * they were stamped before resolve exactly as they did live (sim/simulate.ts replay()).
   */
  type Fed = { at: number; input: AnyInput }
  let recorded: Fed[] = []
  let roundAt = 0
  /** V2 round options (the lesson, the round index, a capture plan's fixed attacks). */
  interface V2Opts {
    lesson: boolean
    rematches: number
    attacks?: readonly BeginnerAttack[]
  }
  let lastRound: { seed: number; introMs: number; forceSleeper: boolean; log: Fed[]; startT: number; endT: number; v2?: V2Opts } | null = null
  /** V2: the round index of the current fight (rematches this session), and the title reel's demo on screen. */
  let v2RoundIx = 0
  let v2Demo: string | null = null
  let endT = NaN
  let outcome: Outcome | null = null
  let sleeperResult = false
  let sessionWon = false
  let attractSeed = 1 + Math.floor(Math.random() * 1e6)
  /** Title reel: loops played so far and the demo on screen. */
  let reelK = 0
  let demo: Demo | null = null
  let dodges = Number(localStorage.getItem(LS.dodges) ?? 0)
  const gestures = new GestureRecognizer({ mirror: settings.leftHanded })
  /** What the growl ring shows: the sim's growl in the chew, the player's own hold through the tell (src/hud/growl.ts). */
  const growlShown = new GrowlShown()
  /** What the RELEASE TO BAP bar shows: the sim's bar, swept on through the tell (src/hud/growl.ts). */
  const bapShown = new BapShown()
  /** Every input goes to the round through here, so the ring and the bar see the same holds the round does. */
  function input(i: AnyInput): void {
    if (round instanceof BeginnerRound) return round.input(i)
    if (i.kind === 'bap' || i.kind === 'duck') return
    round.input(i)
    growlShown.input(i)
    bapShown.input(i)
  }
  /** The round's next close a late-delivered input could still change (the late-input hold waits short of it). */
  function nextClose(): number {
    if (round instanceof BeginnerRound) return round.peekClose()
    return windowClose(round.state, round.peekDeadline(), closes)
  }
  /** A round of the active controls (V2 options ignored by the classic Round). */
  function makeRound(seed: number, introMs: number, forceSleeper: boolean, o?: V2Opts): Round | BeginnerRound {
    if (o) return new BeginnerRound({ seed, introMs, forceSleeper, lesson: o.lesson, rematches: o.rematches, attacks: o.attacks })
    return new Round({ seed, introMs, forceSleeper })
  }
  /** The scripted player's presses due at t (a bot only sees its own kind of round). */
  function botInputs(t: number): AnyInput[] {
    return bot ? bot.step(round.state as never, fresh, t) : []
  }
  /** Show time HOOD STOLEN appeared this round (NaN until the director reveals the sleeper). */
  let sleeperSeenAt = NaN
  // replay timeline
  let replayBase = 0
  let replayOffset = 0

  function begin(seed: number, introMs: number, t: number, player: Bot | BeginnerPlayer | null, forceSleeper = false, o?: V2Opts): void {
    ch.round = false
    ch.live = false
    ch.ducked = 0
    ch.result = null
    round = makeRound(seed, introMs, forceSleeper, o)
    bot = player
    recorded = []
    endT = NaN
    outcome = null
    sleeperResult = false
    sleeperSeenAt = NaN
    if (job) {
      // a new round drops any catch-up still running (a tap on the title during a demo's skip-in); the loop slept
      // through it
      job = null
      wake()
    }
    audio.stopAll(t)
    round.start(t)
    roundAt = t
    pump()
  }

  /**
   * Next title demo: the reel rotates plans (win, flinch, draw, hood stolen, loss) on a fresh seed each
   * loop. Long demos start in the past and run silently up to now, so the loop opens on a chew.
   */
  function startAttract(t: number): void {
    mode = 'title'
    director.replay = false
    director.attract = true
    if (v2) {
      // the V2 reel plays its plans whole, each on a fresh seed
      const name = V2_REEL[reelK++ % V2_REEL.length]!
      const o = v2PlanOptions(name)
      const seed = attractSeed++
      v2Demo = name
      begin(seed, B2.introMs, t, v2Player(name, seed), o.sleeper, { lesson: false, rematches: o.rematches, attacks: o.attacks })
      return
    }
    demo = reelDemo(reelK++)
    const seed = attractSeed++
    const skip = demoStartMs(demo, seed)
    begin(seed, R.introMs, t - skip, new Bot(demo.plan), demo.forceSleeper)
    if (skip > 0) fastForward(t)
  }

  /**
   * Play the round silently from its current time up to now (the bot and the director keep up; nothing sounds).
   * Sliced over frames like every catch-up; the target follows the clock (at most 1 s past `to`), so the demo
   * opens on the frame it would have, just a few frames later.
   */
  function fastForward(to: number): void {
    catchUp('title', roundAt, () => Math.min(clock(), to + 1000), flow.catchUp.strideMs, (s) => {
      feed2(botInputs(s))
      fresh = []
      round.advanceTo(s)
      roundAt = Math.max(roundAt, s)
      pump()
    })
  }

  /**
   * Silent catch-up from `from` to `to`: `simAt(t)` moves the sim (inputs, round, events into the
   * director) every 60 Hz step exactly as a live run does; the director update, which poses every actor
   * and is nearly all of the cost, runs every `strideMs` until the last flow.catchUp.tailMs and then
   * every step, so the scene lands where a live run leaves it. Nothing sounds. It runs as a job in slices of
   * render.catchUpSliceMs, back to back as their own tasks (a message per slice, not a frame per slice), so
   * input is handled between slices and no task blocks the main thread for long; meanwhile the last frame stays
   * up and the frame loop sleeps (no frame work between slices), and the slice that lands wakes it. The steps
   * are those of one uninterrupted run, so the scene and the replay land exactly where they did. Capture mode
   * runs it at once. `done` runs after the last pose.
   */
  function catchUp(kind: string, from: number, to: number | (() => number), strideMs: number, simAt: (t: number) => void, done: () => void = () => undefined): void {
    job = { kind, from, s: from, posed: from, poses: 1, to: typeof to === 'number' ? () => to : to, strideMs, simAt, done, ms: 0, slices: 0, wall: performance.now() }
    if (manual) runCatchUp(Number.POSITIVE_INFINITY)
    else nextSlice()
  }
  const slicer = new MessageChannel()
  let sliceQueued = false
  /** Queue the job's next slice as its own task (paused: resume() queues it again). */
  function nextSlice(): void {
    if (sliceQueued || !job) return
    sliceQueued = true
    slicer.port2.postMessage(0)
  }
  slicer.port1.onmessage = () => {
    sliceQueued = false
    if (!job || manual || paused()) return
    if (runCatchUp(budget.catchUpSliceMs) && !job) {
      // landed: the next frame shows what comes next (its interval spans the catch-up, not render cost)
      governor.quiet(performance.now() + budget.quietMs.catchUp)
      wake()
    } else nextSlice()
  }
  interface CatchUpJob extends CatchUpCursor {
    kind: string
    from: number
    to: () => number
    strideMs: number
    simAt: (t: number) => void
    done: () => void
    /** Main-thread ms so far, slices it ran in, wall clock at the start. */
    ms: number
    slices: number
    wall: number
  }
  let job: CatchUpJob | null = null
  /** Run the catch-up for about `budgetMs` of main-thread time (at least one step). True once it has landed. */
  function runCatchUp(budgetMs: number): boolean {
    const j = job
    if (!j) return true
    const t0 = performance.now()
    const silent = director.audio
    director.audio = null
    let landed = false
    try {
      landed = runCatchUpSlice(j, j.to, j.strideMs, flow.catchUp.tailMs, budgetMs, () => performance.now(), j.simAt, (t) => {
        director.update(t, aspect())
        showNow = director.show(t)
        noteSleeper()
      })
    } finally {
      director.audio = silent
    }
    j.ms += performance.now() - t0
    j.slices++
    if (!landed) return false
    if (job === j) job = null
    const r1 = (x: number): number => Math.round(x * 10) / 10
    catchUps.push({ kind: j.kind, simMs: Math.round(j.s - j.from), poses: j.poses, ms: r1(j.ms), wallMs: r1(performance.now() - j.wall), slices: j.slices })
    if (catchUps.length > 20) catchUps.shift()
    j.done()
    return true
  }
  /**
   * Recent catch-ups (probes): what ran, how much sim time, how many director updates, main-thread ms in all,
   * and the wall time from start to landing over how many slices.
   */
  const catchUps: Array<{ kind: string; simMs: number; poses: number; ms: number; wallMs: number; slices: number }> = []

  /**
   * A fight from the title (or Help > Practice: `practice` runs the first-minute lesson first). V2: the lesson runs on
   * the first fight of a device that has not finished it (localStorage catbeef.lessonDone), round index 0.
   */
  function startFight(t: number, opts: { practice?: boolean } = {}): void {
    audio.unlock()
    audio.startAmbience()
    mode = 'fight'
    director.replay = false
    director.attract = false
    const plan = q.get('plan')
    const seed = Number(q.get('seed') ?? (Date.now() & 0xffffff))
    lastRound = null
    if (v2) {
      v2RoundIx = 0
      const po = isV2Plan(plan) ? v2PlanOptions(plan!) : null
      const o: V2Opts = { lesson: opts.practice === true || (po ? po.lesson : localStorage.getItem(LS.lessonDone) !== '1'), rematches: po?.rematches ?? 0, attacks: po?.attacks }
      const sleeper = !sessionWon || (po?.sleeper ?? false)
      begin(seed, B2.introMs, t, isV2Plan(plan) ? v2Player(plan!, seed) : null, sleeper, o)
      lastRound = { seed, introMs: B2.introMs, forceSleeper: sleeper, log: recorded, startT: t, endT: NaN, v2: o }
      return
    }
    begin(seed, R.introMs, t, plan && PLANS[plan] ? new Bot(PLANS[plan]!) : null, !sessionWon)
    lastRound = { seed, introMs: R.introMs, forceSleeper: !sessionWon, log: recorded, startT: t, endT: NaN }
  }

  /**
   * The title's tap (or Space/Enter): a fight. On a fresh visit (the lesson) that same tap is the lesson's free
   * playful bap too (PLAY.md: "First tap starts a free playful bap"), whichever way it reached the game.
   */
  function startFromTitle(t: number): void {
    startFight(t)
    if (round instanceof BeginnerRound && round.lesson) v2Press('bap', t)
  }

  /**
   * "Can you dodge twice?" (PLAY.md, 40-60 s): offered on a win's result card until the crown is earned. The challenge
   * is the next round opening with Cash's double swat: both swipes ducked in that first exchange earns the crown
   * (localStorage catbeef.crown), and the round goes on like any other. Skipping it costs nothing.
   */
  const ch: { round: boolean; live: boolean; ducked: number; result: 'won' | 'lost' | null } = { round: false, live: false, ducked: 0, result: null }
  const CHALLENGE_ATTACKS: readonly BeginnerAttack[] = ['double', 'swat', 'guard', 'swat', 'double']
  let crown = localStorage.getItem(LS.crown) === '1'
  const crownEarned = (): boolean => crown
  function startChallenge(t: number): void {
    if (!v2 || mode !== 'fight' || round.state.phase !== 'over' || !rematchOpen(t)) return
    rematch(t, true)
    ch.round = true
    ch.live = true
  }
  /** The challenge's first exchange: count the ducked swipes; the second swipe decides. */
  function challengeEvent(e: GameEvent): void {
    if (!ch.live) return
    if (e.type === 'swat' && e.ex === 0 && !e.lesson) {
      if (e.ducked) ch.ducked += 1
      if (e.swipe !== 2) return
    } else if (e.type !== 'roundEnd' && !(e.type === 'exchangeOver' && e.ex === 0)) return
    ch.live = false
    ch.result = ch.ducked >= 2 ? 'won' : 'lost'
    if (ch.result === 'won') {
      crown = true
      localStorage.setItem(LS.crown, '1')
    }
  }

  function rematch(t: number, challengeRound = false): void {
    if (mode === 'replay') return
    director.attract = false
    const seed = (round.seed * 1103515245 + 12345) & 0x7fffffff
    const plan = q.get('plan')
    if (v2) {
      v2RoundIx += 1
      const po = isV2Plan(plan) ? v2PlanOptions(plan!) : null
      const o: V2Opts = { lesson: false, rematches: (po?.rematches ?? 0) + v2RoundIx, attacks: challengeRound ? CHALLENGE_ATTACKS : po?.attacks }
      begin(seed, B2.rematchIntroMs, t, isV2Plan(plan) ? v2Player(plan!, seed) : null, !sessionWon, o)
      lastRound = { seed, introMs: B2.rematchIntroMs, forceSleeper: !sessionWon, log: recorded, startT: t, endT: NaN, v2: o }
    } else {
      begin(seed, R.rematchIntroMs, t, plan && PLANS[plan] ? new Bot(PLANS[plan]!) : null, !sessionWon)
      lastRound = { seed, introMs: R.rematchIntroMs, forceSleeper: !sessionWon, log: recorded, startT: t, endT: NaN }
    }
    mode = 'fight'
    // after begin(): its stopAll() would silence a whoosh scheduled before it
    audio.play('rematchWhoosh', t)
  }

  /** What the flow rules (src/sim/flow.ts) need to know about the round's end, at sim time t. */
  function flowView(t: number): FlowView {
    return {
      now: t,
      endT,
      showNow,
      outcome,
      resultShown: director.resultShown,
      resultAt: director.resultAt,
      sleeperPlanned: director.sleeperPlanned,
      sleeperSeenAt,
    }
  }
  /**
   * A tap rematches only in a fight, once the result card (and a planned HOOD STOLEN) has shown; after a skipped reveal,
   * not before its short glare and look at each other have locked (the ending's quickGateAt), so the fast taps that
   * skipped to it still see the payoff.
   */
  const rematchOpen = (t: number): boolean => mode === 'fight' && rematchGate(flowView(t)) && showNow >= director.ending.quickGateAt()

  /**
   * The pads' prompts (src/sim/prompts.ts): the lesson's lit pad (off once its bap step took the free bap) and R1-02's
   * soft DUCK nudge in real warnings until B2.duckPromptDucks real perfect ducks (across rematches). Live fight events
   * only: replays and title demos never touch it.
   */
  const prompts = new PadPrompts(B2.duckPromptDucks, Number(localStorage.getItem(LS.duckPrompt) ?? 0))

  /**
   * A tap on the game area after the round: a rematch request, never game input. R1-09: on a win with HOOD STOLEN
   * planned (a session's first), a tap from tuning.ending.skipToSleeperMs after the KO skips the rest of the KO flight and the
   * judge's insert: the round runs on silently (a catch-up, like the replay skip) up to the moment HOOD STOLEN is
   * revealed and the clock jumps there, so the reveal plays from its cut. The skipped reveal plays the short gag
   * (tuning.ending.sleeperGagQuick: the double take, the glare down at the kitten, the side-eye and the turn to each
   * other inside about 1.2 s) and the rematch opens once their look has locked (rematchOpen). V2 rules and the live
   * clock only (classic rounds keep V1's flow; a capture's seek owns its time).
   */
  function tapAfterRound(t: number): void {
    if (rematchOpen(t)) return rematch(t)
    if (!v2 || manual || job || mode !== 'fight' || outcome !== 'win' || !director.sleeperPlanned || director.sleeperRevealed) return
    const skip = director.ending.skip
    if (!(t >= endT + skip.afterMs)) return
    director.ending.quick = true
    let last = roundAt
    const horizon = roundAt + skip.horizonMs
    catchUp(
      'sleeperSkip',
      roundAt,
      () => (director.sleeperRevealed ? last : horizon),
      flow.catchUp.skipStrideMs,
      (s) => {
        fresh = []
        round.advanceTo(s)
        roundAt = Math.max(roundAt, s)
        pump()
        last = s
      },
      () => {
        // the clock jumps to the reveal: live time goes on from the frame the catch-up landed on
        pausedTotal += clock() - last
        // the reveal's snore was cued while the catch-up ran silent
        if (director.sleeperRevealed) audio.play('sleeperSnore', last + 200)
      },
    )
  }

  function startReplay(): void {
    // mode: a second tap on the plate while the replay's catch-up runs (the card is still up)
    if (!lastRound || Number.isNaN(lastRound.endT) || mode === 'replay') return
    mode = 'replay'
    director.replay = true
    director.attract = false
    const lr = lastRound
    // re-simulate the same seed and inputs; start the show flow.replayLeadMs before the end
    round = makeRound(lr.seed, lr.introMs, lr.forceSleeper, lr.v2)
    bot = null
    sleeperSeenAt = NaN
    const startShow = Math.max(lr.startT, lr.endT - flow.replayLeadMs)
    audio.stopAll(clock())
    round.start(lr.startT)
    replayLog = lr.log
    replayK = 0
    skipQueued = false
    // fast-forward silently up to startShow (sliced: the result frame stays up meanwhile)
    catchUp(
      'replayStart',
      lr.startT,
      startShow,
      flow.catchUp.strideMs,
      (t) => {
        replayFeedTo(t)
        round.advanceTo(t)
        for (const e of round.drain()) {
          if (!v2) {
            growlShown.event(e)
            bapShown.event(e)
          }
          // V2: the replay's own round start resets the HUD's fight layer, so a callout of the live round still
          // running (its "Ouch!" at the KO) never shows again over the replay's first frames
          else if (e.type === 'roundStart') hud.event(e)
          director.handle(e)
        }
      },
      () => {
        replayBase = clock()
        replayOffset = startShow
        // V2: the replay watches from the duel framing (both cats whole through every V2 pose); the classic
        // over-the-shoulder lens sits inside Cash's crouch and stuck swing
        cam.cut(v2 ? 'duel' : 'overShoulder', director.show(startShow))
        // tapped to skip before the replay showed: skip from its first frame
        if (skipQueued) skipReplay()
      },
    )
  }
  /** A skip tap during the replay's own catch-up: run the skip as soon as the replay would have shown. */
  let skipQueued = false
  let replayLog: Fed[] = []
  let replayK = 0
  /** Feed every logged input fed live at or before round time `t`, each at its own round time. */
  function replayFeedTo(t: number): void {
    while (replayK < replayLog.length && replayLog[replayK]!.at <= t) {
      const f = replayLog[replayK++]!
      round.advanceTo(f.at)
      input(f.input)
    }
  }
  const replayTime = (): number => replayOffset + (clock() - replayBase) * flow.replaySpeed

  /** One replay step at replay time rt (live playback and the silent skip share it). */
  function replayStep(rt: number): void {
    replayFeedTo(rt)
    round.advanceTo(rt)
    pump()
    audio.syncClock(rt)
    director.update(rt, aspect())
    showNow = director.show(rt)
    fx.update(rt, director)
    simShown = rt
    noteSleeper()
  }
  /** Back to the result screen of the real round. */
  function endReplay(): void {
    mode = 'fight'
    director.replay = false
    cam.cut('combat', showNow)
  }
  /**
   * A tap during the instant replay skips it: the rest of the replay (every logged input, the round
   * end, the result and a planned reveal) runs silently in one go, then the result returns at once.
   */
  function skipReplay(): void {
    if (mode !== 'replay' || job?.kind === 'replaySkip') return
    if (job?.kind === 'replayStart') {
      skipQueued = true
      return
    }
    skipQueued = false
    const until = endT + flow.replayTailMs
    // now: the engine clock follows replay time here, so a live-clock time would lie in its future
    audio.stopAll()
    const from = Math.min(replayTime(), until)
    catchUp(
      'replaySkip',
      from,
      until,
      flow.catchUp.skipStrideMs,
      (rt) => {
        replayFeedTo(rt)
        round.advanceTo(rt)
        pump()
      },
      endReplay,
    )
  }
  /** Remember when HOOD STOLEN first showed (the rematch gate waits a beat after it). */
  function noteSleeper(): void {
    if (director.sleeperRevealed && Number.isNaN(sleeperSeenAt)) sleeperSeenAt = showNow
  }

  const eventLog: Array<GameEvent & { mode: Mode }> = []
  function pump(): void {
    for (const e of round.drain()) {
      fresh.push(e)
      eventLog.push({ ...e, mode })
      if (eventLog.length > 400) eventLog.shift()
      pressRing?.event(e, performance.now())
      if (!v2) {
        growlShown.event(e)
        bapShown.event(e)
      }
      director.handle(e)
      if (v2) {
        if (e.type === 'lessonStep' && e.step === 'done' && mode === 'fight') localStorage.setItem(LS.lessonDone, '1')
        if (mode === 'fight') challengeEvent(e)
        if (mode === 'fight') {
          const left = prompts.left
          prompts.event(e)
          // the glow's count survives a reload (C3-03): a lesson arms it, each real perfect duck counts down
          if (prompts.left !== left) localStorage.setItem(LS.duckPrompt, String(prompts.left))
        }
        if (e.type === 'lessonStep') lessonWaitFrom = e.t
        // the instant replay shows its callouts too, but not in bursts while a skip runs silently to the end; the
        // title reel's go to the HUD as the reel's (no callouts over the title)
        if (mode !== 'replay' || job === null) hud.event(e, mode === 'title')
        if (mode === 'fight') planGrab(e)
      }
      if (e.type === 'roundEnd') {
        endT = e.t
        outcome = e.outcome
        sleeperResult = e.sleeper
        if (mode === 'fight') {
          if (e.outcome === 'win') sessionWon = true
          if (lastRound) lastRound.endT = e.t
        }
      }
      if (e.type === 'dodge' && mode === 'fight') {
        dodges++
        localStorage.setItem(LS.dodges, String(dodges))
      }
    }
  }

  /**
   * Where the round may advance to at time t: t, except just short of a window close (whichever the round's next
   * transition is: the tell's, the counter's, the finisher's end or the bap bar's) while the late-input hold runs
   * (human rounds only: a bot's inputs are never late). Zero hold (input arriving within the grace) is t.
   */
  function roundTarget(t: number): number {
    if (bot !== null || mode !== 'fight') return t
    const hold = inputHold.holdMs()
    if (!(hold > 0)) return t
    return holdTarget(t, nextClose(), hold)
  }
  const closes = { durationMs: R.durationMs, barMs: B.barMs }

  function feed(inputs: readonly AnyInput[]): void {
    if (mode !== 'fight' || paused()) return
    // Judge every input at the time it is handled, not at the last frame: a window that closed (deadline + grace)
    // before this handler ran is closed for it too, whatever the frame timing. Inputs keep their own timestamps;
    // the delivery log records this round time so the replay resolves them the same way. When input has been
    // arriving later than the grace, the close waits that much longer (roundTarget), for frames and handlers alike.
    if (inputs.length) {
      const hn = roundTarget(clock())
      round.advanceTo(hn)
      roundAt = Math.max(roundAt, hn)
      inputDirty = true
    }
    for (const i of inputs) {
      input(i)
      recorded.push({ at: roundAt, input: i })
    }
    pump()
  }

  // ── input ───────────────────────────────────────────────────────────────
  const tOf = (e: Event): number => (manual ? manualNow : clock(e.timeStamp))
  /**
   * Input delivery delay (event timeStamp to handler) of real input, for the late-input hold: one sample per
   * delivered event, a batch of coalesced moves as late as its oldest.
   */
  const inputHold = new InputHold({ graceMs: R.graceMs, ...budget.inputHold })
  function noteDelivery(e: Event, coalesced: readonly Event[] = []): void {
    if (!e.isTrusted || manual || paused()) return
    let stamp = e.timeStamp
    for (const c of coalesced) stamp = Math.min(stamp, c.timeStamp)
    inputHold.note(stamp, performance.now())
  }
  /** A tap or key: draw its answer on the next refresh, and do not judge render cost around it. */
  function noteTap(): void {
    inputDirty = true
    governor.quiet(performance.now() + budget.quietMs.tap)
  }
  /** V2 presses: each pointerdown or fresh keydown is its own press (the round ignores a repeated g). */
  let v2G = 0
  /**
   * V2 press rules (src/sim/pads.ts): a press fires on pointerdown on the DUCK pad, the BAP pad or the arena (any
   * spot outside the HUD's controls: BAP), one pointer per zone, a second finger on another zone a press of its own;
   * releases, cancels, blur and pause free the zones without a press. Keys: a held key is one press.
   */
  const padTracker = new PadTracker()
  const keyTracker = new KeyTracker()
  /** Sim time the lesson's waiting step began, or its last press (the ghost thumb shows after ~4 s of nothing). */
  let lessonWaitFrom = 0
  /** The last V2 presses the round took (tests: one per pointerdown or fresh key). */
  const pressLog: Array<{ kind: HudPad; t: number; g: number }> = []
  /**
   * Dev builds only (never in a production bundle): the press ring buffer (src/sim/presslog.ts), per press its
   * event time, handler time, phase, verb, ruling, the director's clip start and the first drawn frame after it.
   */
  const pressRing = import.meta.env.DEV ? new PressLog(256) : null
  if (pressRing) pressHook.clip = (e) => pressRing.clip(e, performance.now())
  /**
   * A V2 press of `kind` at sim time t: into the round when a fight is live (its pad squashes on this frame), else
   * nothing. True when the round took it. stamp: the input event's timeStamp (the dev press log).
   */
  function v2Press(kind: HudPad, t: number, stamp = Number.NaN): boolean {
    if (!(round instanceof BeginnerRound) || mode !== 'fight' || paused() || helpOpen) return false
    const ph = round.state.phase
    if (ph === 'over' || ph === 'idle') return false
    pressRing?.press(kind, t, ph, stamp, performance.now())
    feed([{ kind, t, g: ++v2G }])
    // V3 pass 1: a press the round answers with no event (a second DUCK in the reply: 8ff159c keeps the counter and
    // emits nothing) still shows on Mango as his renewed squash (Director.press; null when the events acted it)
    director.press(kind, t)
    pressRing?.settle(performance.now())
    hud.pad(kind)
    lessonWaitFrom = t
    pressLog.push({ kind, t, g: v2G })
    if (pressLog.length > 200) pressLog.shift()
    return true
  }
  /** A pointer went down on a pad (the HUD captured it there). */
  /** The DUCK pad's place (its layout box, hidden or not; mirrored with it): a tap there is DUCK even before it shows. */
  let duckPadEl: Element | null = null
  function onDuckPad(x: number, y: number): boolean {
    duckPadEl ??= hudRoot.querySelector('.cbh-pad--duck')
    const r = duckPadEl?.getBoundingClientRect()
    return !!r && r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
  }
  function padDown(kind: HudPad, e: PointerEvent): void {
    audio.unlock()
    if (paused() || !padTracker.down(kind, e.pointerId, e.button)) return
    v2Press(kind, tOf(e), e.timeStamp)
  }
  // Every release frees its zone, wherever it lands (a HUD button may stop its bubbling).
  for (const type of ['pointerup', 'pointercancel'] as const) window.addEventListener(type, (e) => padTracker.end(e.pointerId), { capture: true, passive: true })
  // A touch's pointerdown is not a user activation (HTML: a non-mouse pointer activates on pointerup, as touchend
  // does on iOS), so the context that the press created may only be allowed to start on the lift.
  window.addEventListener('pointerup', () => audio.unlock(), { capture: true, passive: true })
  /** Help card (V2): open over the title, the pause screen or a fight (which it pauses). */
  let helpOpen = false
  function setHelp(open: boolean): void {
    if (!v2) return
    if (open && mode === 'fight' && !paused()) pause()
    helpOpen = open
    wake()
  }
  /** Help > Practice: the lesson again, from wherever the card was opened (the lesson flag is cleared first). */
  function practiceNow(): void {
    if (!v2) return
    helpOpen = false
    localStorage.removeItem(LS.lessonDone)
    if (paused()) resume()
    if (paused()) return // a lost context: the pause screen stays
    if (mode === 'replay') endReplay()
    startFight(clock(), { practice: true })
  }
  /** Result card > Exit: back to the title and its reel. */
  function exitToTitle(): void {
    if (mode === 'replay') return
    helpOpen = false
    padTracker.releaseAll()
    startAttract(clock())
  }
  /**
   * Switch Beginner ↔ Classic without a reload. The title reel restarts under the new rules so the top
   * toggles stay on screen and the other set can be picked again immediately.
   */
  function applyControls(next: Controls): void {
    localStorage.setItem(LS.controls, next)
    if (next !== controls) {
      controls = next
      v2 = next === 'beginner'
      helpOpen = false
      padTracker.releaseAll()
      keyTracker.releaseAll()
      if (paused() && glState === 'ok') resume()
      if (mode === 'replay') director.replay = false
      startAttract(manual ? manualNow : clock())
    }
    wake()
  }
  frameEl.addEventListener('pointerdown', (e) => {
    noteDelivery(e)
    noteTap()
    if ((e.target as Element).closest('[data-hud-ui]')) return
    audio.unlock()
    if (paused()) return
    if (mode === 'title') {
      // the title's full-screen hit lets its press through (src/hud/dom.ts button `through`): the fight starts on
      // the press, at its own timestamp, not on the lift's click
      if (e.button !== 0) return
      startFromTitle(tOf(e))
      // the playful bap's pointer holds the arena until it lifts (a second finger is a press of its own)
      if (round instanceof BeginnerRound && round.lesson && padTracker.down('arena', e.pointerId, e.button)) frameEl.setPointerCapture(e.pointerId)
      return
    }
    if (mode === 'replay') return skipReplay()
    if (round.state.phase === 'over') return tapAfterRound(tOf(e))
    if (round instanceof BeginnerRound) {
      // the arena: a tap outside the HUD's controls is BAP, except where the DUCK pad stands (GAME.md): until the pads
      // land (they take taps from the frame after a title tap, a rematch, a resume or a closed Help card on, and under
      // load that frame is late) a tap on the DUCK pad's place reached the arena and was a BAP (R3C2-12, C3-07)
      const zone = onDuckPad(e.clientX, e.clientY) ? 'duck' : 'arena'
      if (!padTracker.down(zone, e.pointerId, e.button)) return
      frameEl.setPointerCapture(e.pointerId)
      v2Press(zone === 'duck' ? 'duck' : 'bap', tOf(e), e.timeStamp)
      return
    }
    if (!e.isPrimary && gestures.activeGesture !== null) return
    frameEl.setPointerCapture(e.pointerId)
    feed(gestures.pointerDown(e.pointerId, tOf(e), e.clientX, e.clientY))
  })
  frameEl.addEventListener('pointermove', (e) => {
    const evs = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : []
    noteDelivery(e, evs)
    if (evs.length) for (const c of evs) feed(gestures.pointerMove(e.pointerId, tOf(c), c.clientX, c.clientY))
    else feed(gestures.pointerMove(e.pointerId, tOf(e), e.clientX, e.clientY))
  })
  frameEl.addEventListener('pointerup', (e) => {
    noteDelivery(e)
    feed(gestures.pointerUp(e.pointerId, tOf(e), e.clientX, e.clientY))
  })
  frameEl.addEventListener('pointercancel', (e) => feed(gestures.pointerCancel(e.pointerId, tOf(e))))
  frameEl.addEventListener('lostpointercapture', (e) => {
    padTracker.end(e.pointerId)
    feed(gestures.pointerCancel(e.pointerId, tOf(e)))
  })
  window.addEventListener('keydown', (e) => {
    noteDelivery(e)
    noteTap()
    if (e.code === 'KeyM') return audio.setMuted(!audio.muted)
    if (v2 && helpOpen && (e.code === 'Escape' || e.code === 'KeyH')) return setHelp(false)
    if (e.code === 'KeyP' || e.code === 'Escape') return paused() ? resume() : pause()
    if (v2 && e.code === 'KeyH' && !e.repeat) return setHelp(true)
    if (e.code === 'Space' || e.code === 'Enter' || e.code.startsWith('Arrow')) e.preventDefault()
    audio.unlock()
    // V2: a held key is one press, wherever it went (src/sim/pads.ts)
    const verb = v2 ? keyVerb(e.code, settings.leftHanded) : null
    const freshKey = verb ? keyTracker.press(e.code, e.repeat) : true
    if (paused() || helpOpen) return
    const pressKey = e.code === 'Space' || e.code === 'Enter'
    if (mode === 'title' && pressKey) {
      if (!freshKey) return
      startFromTitle(tOf(e))
      return
    }
    if (mode === 'replay' && pressKey && !e.repeat) return skipReplay()
    if (mode === 'fight' && round.state.phase === 'over' && pressKey && gestures.activeGesture === null) {
      if (!e.repeat) tapAfterRound(tOf(e))
      return
    }
    if (round instanceof BeginnerRound) {
      // V2 keys: Space/Enter BAP, A/ArrowLeft DUCK (D/ArrowRight too when mirrored), each on its press
      if (verb && freshKey) v2Press(verb, tOf(e), e.timeStamp)
      return
    }
    feed(gestures.keyDown(e.code, tOf(e), e.repeat))
  })
  window.addEventListener('keyup', (e) => {
    noteDelivery(e)
    keyTracker.release(e.code)
    feed(gestures.keyUp(e.code, tOf(e)))
  })
  // The loop stops while paused: whatever a player does on the pause screen (its toggles stop their clicks from
  // bubbling, so listen in the capture phase) wakes one frame that redraws the HUD.
  for (const type of ['pointerdown', 'click', 'keydown'] as const) {
    window.addEventListener(type, () => {
      if (paused()) wake()
    }, { capture: true, passive: true })
  }

  // ── pause on visibility loss / blur / a lost WebGL context ───────────────
  function pause(): void {
    // V2: every pad and key lets go without a press (their releases may never arrive)
    padTracker.releaseAll()
    keyTracker.releaseAll()
    if (paused() || manual) return
    const t = clock()
    feed(gestures.cancelAll(t))
    pausedAt = performance.now()
    audio.suspend()
    wake() // one frame for the pause screen, then the loop stops until resume
  }
  function resume(): void {
    // a lost context resumes only once it is back and recompiled (and then on the player's tap, like any pause)
    if (!paused() || glState !== 'ok') return
    pausedTotal += performance.now() - pausedAt
    pausedAt = NaN
    audio.unlock()
    governor.quiet(performance.now() + budget.quietMs.resume)
    nextSlice() // a catch-up paused mid-way carries on
    wake()
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') pause()
  })
  window.addEventListener('blur', () => pause())

  /**
   * WebGL context loss (a phone reclaiming the GPU, a driver reset): pause exactly like a visibility pause (the sim
   * clock stops, the pause screen shows). When the context comes back, three.js has rebuilt its own state; the
   * environment map lived in a render target and is rebuilt, every program is recompiled and every texture
   * re-uploaded behind the pause screen, and only the player's tap resumes. A context the browser has not given
   * back within render.contextGoneMs is gone: the pause screen asks for a reload, and its tap reloads.
   */
  let glState: 'ok' | 'lost' | 'restoring' | 'gone' = 'ok'
  let goneTimer = 0
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault() // ask for a restore (three.js does too)
    glState = 'lost'
    clearTimeout(goneTimer)
    goneTimer = window.setTimeout(() => {
      if (glState !== 'lost') return
      glState = 'gone'
      wake() // the pause screen's prompt changes
    }, budget.contextGoneMs)
    pause()
    wake()
  })
  canvas.addEventListener('webglcontextrestored', () => {
    // late is still better than a reload
    clearTimeout(goneTimer)
    glState = 'restoring'
    wake()
    void restoreGl()
  })
  async function restoreGl(): Promise<void> {
    const old = env
    env = createWarmEnv(stage.renderer)
    stage.scene.traverse((o) => {
      const mats = (o as THREE.Mesh).material
      for (const m of Array.isArray(mats) ? mats : mats ? [mats] : []) {
        const std = m as THREE.MeshStandardMaterial
        if (std.envMap === old) std.envMap = env
      }
    })
    await stage.precompile(true)
    if (glState !== 'restoring') return // lost again meanwhile
    glState = 'ok'
    canvasDirty = true
    governor.quiet(performance.now() + budget.quietMs.resume)
    wake()
  }

  // ── HUD view ────────────────────────────────────────────────────────────
  const view: HudView = defaultHudView()
  // The canvas size is read on resize, never per frame: a layout read there forced a style recalc every frame
  // (and in every catch-up pose). Handlers only note the new size; the next frame applies it before drawing.
  let viewW = Math.max(1, canvas.clientWidth)
  let viewH = Math.max(1, canvas.clientHeight)
  let resizePending = false
  function measure(): void {
    const w = Math.max(1, canvas.clientWidth)
    const h = Math.max(1, canvas.clientHeight)
    const dpr = window.devicePixelRatio || 1
    if (w === viewW && h === viewH && dpr === viewDpr) return
    viewW = w
    viewH = h
    viewDpr = dpr
    resizePending = true
    wake()
  }
  let viewDpr = window.devicePixelRatio || 1
  window.addEventListener('resize', measure)
  window.visualViewport?.addEventListener('resize', measure)
  if (typeof ResizeObserver === 'function') new ResizeObserver(measure).observe(canvas)
  const aspect = (): number => viewW / viewH
  /** Apply a noted resize or render-scale change (it clears the drawing buffer, so always before drawing). */
  function applySize(): boolean {
    if (!resizePending) return false
    resizePending = false
    stage.resize(viewW, viewH)
    canvasDirty = true
    return true
  }
  function buildView(now: number): HudView {
    if (round instanceof BeginnerRound) return buildViewV2(now, round)
    const s = round.state
    view.settings = { muted: audio.muted, reducedMotion: settings.reducedMotion, leftHanded: settings.leftHanded }
    view.mirrored = settings.leftHanded
    view.mango = director.nerveShown.mango
    view.cash = director.nerveShown.cash
    view.maxNerve = R.nerve
    view.timeLeftMs = s.timeLeftMs
    view.charged = s.charged
    view.growlProgress = growlShown.progress(s, now, rules.charge)
    view.counterTaps = Math.min(2, s.taps) as 0 | 1 | 2
    // the swipe lesson rides on the growl prompt (src/hud/hud.ts) and fades over the first eight dodges
    view.swipeHint = Math.max(0, 1 - dodges / 8)
    let prompt: HudPrompt = 'none'
    // The growl prompt stays up through the tell: nothing in the HUD may change when Cash stops chewing (with
    // the sound off his face is the only tell). The dodge or the hit ends it. It is up while his guard is too (a
    // hold growls then, and a bap into the paw is blocked: the hint row says to wait).
    if (s.phase === 'chew' || s.phase === 'tell' || s.phase === 'guard') prompt = 'growl'
    else if (s.phase === 'counter') prompt = 'counter'
    else if (s.phase === 'finisher') prompt = 'finisher'
    // RELEASE TO BAP takes the growl prompt's place while its bar runs (through the tell too) and for a moment after
    // it stops; the dodge, a hit and the round's end take it away
    const bar = bapShown.view(now)
    if (bar && prompt !== 'counter' && prompt !== 'finisher') prompt = 'bap'
    view.prompt = prompt
    view.bap = prompt === 'bap' ? bar : null
    view.guard = s.phase === 'guard'
    view.finisher =
      s.phase === 'finisher'
        ? {
            windowMs: rules.open,
            zoneStartMs: rules.min,
            zoneEndMs: rules.max,
            openElapsedMs: Math.max(0, now - s.finisherOpenT),
            heldMs: Number.isNaN(s.finisherPressT) || !s.holding ? null : Math.max(0, now - s.finisherPressT),
          }
        : null
    view.reload = glState === 'gone'
    if (paused()) view.screen = 'paused'
    else if (mode === 'title') view.screen = 'title'
    else if (director.resultShown && outcome && mode !== 'replay') {
      view.screen = 'result'
      const open = rematchOpen(now)
      view.result = {
        outcome,
        sleeper: sleeperResult,
        sleeperRevealed: director.sleeperRevealed,
        canReplay: open && lastRound !== null && !Number.isNaN(lastRound.endT),
        canRematch: open,
      }
    } else view.screen = 'fight'
    if (view.screen !== 'result') view.result = null
    if (mode === 'title') view.prompt = 'none'
    view.replay = mode === 'replay'
    view.controls = 'classic'
    view.v2 = null
    view.settings.classic = true
    return view
  }

  /**
   * The V2 round in the classic HUD (minimal wiring until the V2 HUD lands): nerve out of six, the clock, the shield
   * as the guard flag, the screens. No growl ring, bar, counter or finisher prompts.
   */
  function buildViewV2(now: number, r: BeginnerRound): HudView {
    const s = r.state
    view.settings = { muted: audio.muted, reducedMotion: settings.reducedMotion, leftHanded: settings.leftHanded }
    view.mirrored = settings.leftHanded
    view.mango = director.nerveShown.mango
    view.cash = director.nerveShown.cash
    view.maxNerve = beginnerRules.nerve
    view.timeLeftMs = s.timeLeftMs
    view.charged = false
    view.growlProgress = 0
    view.counterTaps = 0
    view.swipeHint = 0
    view.prompt = 'none'
    view.bap = null
    view.guard = s.shield
    view.finisher = null
    view.reload = glState === 'gone'
    if (paused()) view.screen = 'paused'
    else if (mode === 'title') view.screen = 'title'
    else if (director.resultShown && outcome && mode !== 'replay') {
      view.screen = 'result'
      const open = rematchOpen(now)
      view.result = {
        outcome,
        sleeper: sleeperResult,
        sleeperRevealed: director.sleeperRevealed,
        canReplay: open && lastRound !== null && !Number.isNaN(lastRound.endT),
        canRematch: open,
      }
    } else view.screen = 'fight'
    if (view.screen !== 'result') view.result = null
    view.replay = mode === 'replay'
    view.controls = 'beginner'
    const ph = s.phase
    const live = mode === 'fight' && view.screen === 'fight' && ph !== 'over' && ph !== 'idle'
    const waiting = live && (s.lesson === 'bap' || s.lesson === 'duck' || s.lesson === 'reply')
    const x: HudV2 = (view.v2 ??= {
      pads: false,
      lit: null,
      nudge: null,
      lesson: null,
      waitMs: 0,
      reply: false,
      clockOut: false,
      help: false,
      keys: false,
      crown: false,
      challenge: null,
      portrait: false,
      warnPose: false,
    })
    x.pads = live && !helpOpen
    x.lesson = s.lesson
    x.lit = waiting ? prompts.lit(s.lesson) : null
    x.nudge = live ? prompts.nudge(ph, s.lesson) : null
    x.waitMs = waiting ? Math.max(0, now - lessonWaitFrom) : 0
    x.reply = live && ph === 'reply'
    x.clockOut = !(s.timeLeftMs > 0)
    x.help = helpOpen
    x.keys = hoverPointer
    x.crown = crownEarned()
    // the challenge: offered on a win's card (no crown yet), live in its first exchange, then its result
    if (view.screen === 'result') x.challenge = ch.round && ch.result ? (outcome === 'loss' ? null : ch.result) : outcome === 'win' && !x.crown ? 'offer' : null
    else x.challenge = mode === 'fight' ? (ch.live ? 'live' : ch.round ? ch.result : null) : null
    x.portrait = grabbed.mango
    x.warnPose = grabbed.cash
    // V3 HUD (P2): the cue words show while the DUCK glow's count is still running (live fights only)
    x.coach = live && prompts.left > 0
    view.settings.classic = false
    return view
  }
  /** A pointer that hovers (desktop): the pads show their keys and the Help card the keyboard map. */
  const hoverPointer = matchMedia('(hover: hover) and (pointer: fine)').matches

  // ── result portraits (V2): live crops of the game frame ─────────────────
  /**
   * Mango's face for the result card (grabbed just after the round ends, and again on the victory pose) and Cash's
   * warning pose for the loss card (grabbed in each warning, the last one kept). A grab copies a square around the
   * head out of the frame just drawn (the drawing buffer is only valid in the task that drew it).
   */
  const grabbed = { mango: false, cash: false }
  const grabPlan = { mango: Number.NaN, cash: Number.NaN, mangoWin: false }
  function planGrab(e: GameEvent): void {
    if (e.type === 'roundStart') {
      grabbed.mango = false
      grabbed.cash = false
      grabPlan.mango = Number.NaN
      grabPlan.cash = Number.NaN
      grabPlan.mangoWin = false
    } else if (e.type === 'tellStart') grabPlan.cash = e.t + 380
    // Mango while both cats are framed (each chew): the card's portrait when the end shot does not show him
    else if (e.type === 'chewStart') grabPlan.mango = e.t + 250
    else if (e.type === 'roundEnd') {
      // a loss keeps the last chew's face (the KO shot is on Cash); a win or a draw takes the end
      if (e.outcome !== 'loss') grabPlan.mango = e.t + 40
      grabPlan.mangoWin = e.outcome === 'win'
    }
  }
  function grabDue(now: number): boolean {
    if (!v2 || mode !== 'fight') return false
    return (Number.isFinite(grabPlan.cash) && now >= grabPlan.cash) || (Number.isFinite(grabPlan.mango) && now >= grabPlan.mango) || (grabPlan.mangoWin && director.resultShown)
  }
  function grabNow(now: number): void {
    if (!v2 || mode !== 'fight') return
    if (Number.isFinite(grabPlan.cash) && now >= grabPlan.cash) {
      grabPlan.cash = Number.NaN
      if (grabHead('cash', 0.46, 0.1, -0.04)) grabbed.cash = true
    }
    if (Number.isFinite(grabPlan.mango) && now >= grabPlan.mango) {
      grabPlan.mango = Number.NaN
      if (grabHead('mango', 0.34, 0, 0.02)) grabbed.mango = true
    }
    if (grabPlan.mangoWin && director.resultShown) {
      // the victory pose looks down the lens (art 08): the better face for a win
      grabPlan.mangoWin = false
      if (grabHead('mango', 0.36, 0, 0.04)) grabbed.mango = true
    }
  }
  /** Copy a square `size` (share of the frame width) around a cat's head, offset by shares of the square. */
  function grabHead(who: 'mango' | 'cash', size: number, dx: number, dy: number): boolean {
    const p = cast[who].rig.worldPos('head').project(stage.camera)
    if (!(p.z < 1) || Math.abs(p.x) > 0.92 || Math.abs(p.y) > 0.92) return false
    const fw = canvas.width
    const fh = canvas.height
    const side = Math.min(fw, fh, Math.round(size * fw))
    if (side < 8) return false
    const sx = Math.max(0, Math.min(fw - side, ((p.x + 1) / 2) * fw - side / 2 + dx * side))
    const sy = Math.max(0, Math.min(fh - side, ((1 - p.y) / 2) * fh - side / 2 + dy * side))
    const out = hud.portrait(who)
    const g = out.getContext('2d')
    if (!g) return false
    const t0 = performance.now()
    g.drawImage(canvas, sx, sy, side, side, 0, 0, out.width, out.height)
    grabMs.push(Math.round((performance.now() - t0) * 100) / 100)
    if (grabMs.length > 20) grabMs.shift()
    return true
  }
  const grabMs: number[] = []

  // ── frame loop ──────────────────────────────────────────────────────────
  function step(now: number): void {
    if (mode === 'replay') {
      const rt = replayTime()
      replayStep(rt)
      if (rt > endT + flow.replayTailMs) endReplay()
      return
    }
    feed2(botInputs(now))
    fresh = []
    const target = roundTarget(now)
    round.advanceTo(target)
    roundAt = Math.max(roundAt, target)
    pump()
    audio.syncClock(now)
    director.update(now, aspect())
    showNow = director.show(now)
    fx.update(now, director)
    simShown = now
    noteSleeper()
    if (mode === 'title' && attractOver(flowView(now))) startAttract(now)
  }
  function feed2(inputs: readonly AnyInput[]): void {
    for (const i of inputs) {
      input(i)
      recorded.push({ at: roundAt, input: i })
    }
  }

  // Display cadence and the ~60 fps cap (pacing.ts; `meter`, measuring since the poster), and dynamic resolution:
  // drop render scale before ever touching input or timing (AGENTS.md), and only when the GPU is what makes frames slow.
  const governor = new ResolutionGovernor({ minScale: budget.minRenderScale, ...budget.governor })
  let rafId = 0
  /** This rAF was requested by the previous one (no gap for the refresh meter). */
  let chained = false
  let lastDrawn = Number.NaN
  let firstDrawn = Number.NaN
  /** Input changed something: draw on the next refresh even under the cap. */
  let inputDirty = false
  /** The drawing buffer was cleared (resize, restored context): redraw even while paused. */
  let canvasDirty = false
  const lastCam = { pos: new THREE.Vector3(Number.NaN, 0, 0), fov: Number.NaN }
  // Main-thread time of a drawn frame including the style, layout and paint after its callback: a message posted
  // at the end of the callback is delivered once that rendering work is done. Without it, HUD style work looked
  // like an idle main thread waiting on the GPU. Sampled on one drawn frame in render.sampleEvery, held in between.
  const frameDone = new MessageChannel()
  let frameStartAt = 0
  let frameMainMs = 0
  frameDone.port1.onmessage = () => {
    frameMainMs = performance.now() - frameStartAt
  }
  function wake(): void {
    if (rafId === 0) rafId = requestAnimationFrame(frame)
  }
  function next(): void {
    chained = true
    rafId = requestAnimationFrame(frame)
  }

  /** rAF callbacks and drawn frames so far (probes: the loop sleeps while paused). */
  const loopCount = { rafs: 0, drawn: 0 }
  function draw(): void {
    stage.render()
    loopCount.drawn++
    canvasDirty = false
  }
  function frame(realNow: number): void {
    rafId = 0
    loopCount.rafs++
    const start = performance.now()
    if (bootRaf !== 0) {
      cancelAnimationFrame(bootRaf) // the poster's refresh sampler hands over to the loop
      bootRaf = 0
    }
    meter.tick(realNow, !chained, stage.gpuMs)
    chained = false
    if (manual) {
      // capture mode: time only moves through seek(); every refresh shows that instant
      hud.update(buildView(manualNow))
      applySize()
      draw()
      grabNow(manualNow)
      return next()
    }
    if (paused()) {
      // one frame for the pause screen, then nothing until resume(), a pause-screen control, a resize or a
      // restored context wakes the loop again (it used to redraw the frozen scene at full rate)
      hud.busy(false)
      hud.update(buildView(clock(realNow)))
      if ((applySize() || canvasDirty) && !job && glState === 'ok') draw()
      return
    }
    if (job) {
      // a catch-up is running (its slices are tasks of their own): the last frame stays up, the HUD shows it is busy
      // if it takes a while, and the loop sleeps until the slice that lands wakes it (no frame work between slices,
      // so the catch-up's wall time stays close to its work)
      hud.busy(true)
      return
    }
    if (!meter.shouldDraw(realNow, lastDrawn, inputDirty || canvasDirty || resizePending)) return next()
    inputDirty = false
    const now = clock(realNow)
    step(now)
    if (job) {
      // the step started a catch-up (the title's next demo): keep the last frame up and sleep until it lands
      hud.busy(true)
      return
    }
    hud.busy(false)
    hud.update(buildView(now))
    applySize()
    draw()
    pressRing?.drawn(performance.now(), realNow)
    grabNow(now)
    const interval = realNow - lastDrawn
    lastDrawn = realNow
    if (Number.isNaN(firstDrawn)) {
      firstDrawn = realNow
      governor.quiet(realNow + budget.quietMs.boot)
    }
    noteCut(realNow)
    // work: this callback, or a recent drawn frame's whole main-thread time (sampled) if that was longer
    const scale = governor.frame({ t: realNow, intervalMs: interval, workMs: Math.max(performance.now() - start, frameMainMs), gpuMs: stage.gpuMs, budgetMs: meter.budgetMs })
    if (governor.cadenceNotGpu) {
      // a probe fit the GPU and frames were no faster: this cadence is the display's (or the CPU's), not the GPU's
      governor.cadenceNotGpu = false
      meter.trust()
    }
    if (loopCount.drawn % budget.sampleEvery === 0) {
      frameStartAt = start
      frameDone.port2.postMessage(0)
    }
    if (scale !== stage.renderScale) {
      stage.renderScale = scale
      resizePending = true // applied before the next frame draws
    }
    next()
  }
  /** A camera cut (a jump between drawn frames): its first frames build new shadows and culling, not a slow GPU. */
  function noteCut(t: number): void {
    const c = stage.camera
    if (c.position.distanceTo(lastCam.pos) > budget.cut.moveM || Math.abs(c.fov - lastCam.fov) > budget.cut.fovDeg) governor.quiet(t + budget.quietMs.cut)
    lastCam.pos.copy(c.position)
    lastCam.fov = c.fov
  }
  // Pose the fight, a chew morph and the sleeper once under the title so the first round does not compile or
  // upload on the first chew (the 217-433 ms hitch 2.6 s after the title tap).
  {
    const sleeperWas = cast.sleeper.holder.visible
    cast.sleeper.holder.visible = true
    cast.mango.stance = 'fight'
    cast.cash.stance = 'fight'
    cast.cash.chew = { start: 0, end: 400, beats: [], ex: 0, voice: [] }
    director.update(0, aspect())
    stage.render()
    director.update(120, aspect())
    stage.render()
    cast.cash.chew = null
    cast.sleeper.holder.visible = sleeperWas
    await stage.precompile(true)
  }
  startAttract(clock())
  if (capture) {
    mode = 'fight'
    director.attract = false
    const seed = Number(q.get('seed') ?? 7)
    const plan = q.get('plan')
    if (v2) {
      // a V2 capture plays its plan (src/sim/bot-v2.ts; v2win with no plan): the plan picks the lesson, round index,
      // Cash's attacks and the sleeper (or ?sleeper=1)
      const name = isV2Plan(plan) ? plan! : 'v2win'
      const po = v2PlanOptions(name)
      const sleeper = q.get('sleeper') === '1' || po.sleeper
      const o: V2Opts = { lesson: po.lesson, rematches: po.rematches, attacks: po.attacks }
      begin(seed, B2.introMs, 0, v2Player(name, seed), sleeper, o)
      lastRound = { seed, introMs: B2.introMs, forceSleeper: sleeper, log: recorded, startT: 0, endT: NaN, v2: o }
    } else {
      begin(seed, R.introMs, 0, new Bot(PLANS[plan ?? 'clean'] ?? CLEAN_KO), q.get('sleeper') === '1')
      // the replay re-simulates with the same sleeper flag, so it ends the way this round did
      lastRound = { seed, introMs: R.introMs, forceSleeper: q.get('sleeper') === '1', log: recorded, startT: 0, endT: NaN }
    }
  }
  wake()

  Object.assign(window, {
    __catbeef: {
      ready: true,
      info: () => ({
        ...stage.info(),
        renderScale: stage.renderScale,
        loaded: cast.loaded,
        set: set?.loaded ?? [],
        mode,
        phase: round.state.phase,
        audio: audio.info(),
        gl: glState,
        pacing: {
          refreshMs: meter.periodMs,
          refreshFloorMs: meter.floorMs,
          refreshTrustedMs: meter.trustedMs,
          stride: meter.stride,
          budgetMs: meter.budgetMs,
          gpuMs: stage.gpuMs,
          scaleChange: governor.lastChange,
          holdMs: inputHold.holdMs(),
          deliverySamples: inputHold.samples,
          deliveryHitches: inputHold.hitches,
          catchUp: job ? job.kind : null,
          ...loopCount,
        },
      }),
      /** Capture mode: advance the sim deterministically (60 Hz) to absolute time `ms`, then render once. */
      seek(ms: number, hz = 60): void {
        manual = true
        runCatchUp(Number.POSITIVE_INFINITY) // one started before capture took over lands first
        const h = 1000 / hz
        // the HUD samples every step like the real frame loop, so its own timers (result phases) start on time
        while (manualNow + h <= ms) {
          manualNow += h
          step(manualNow)
          hud.update(buildView(manualNow))
          // a portrait due now is grabbed from this step's frame, as the live loop does
          if (grabDue(manualNow)) {
            stage.render()
            grabNow(manualNow)
          }
        }
        if (ms > manualNow) {
          manualNow = ms
          step(ms)
        }
        hud.update(buildView(manualNow))
        stage.render()
        grabNow(manualNow)
      },
      /**
       * Capture mode: render the logged audio of sim [fromMs, toMs) offline through the real engine and
       * mix (ambience bed included) and return a 16-bit stereo WAV as base64. Null outside capture mode.
       * `pick` keeps (`only`) or drops (`without`) the director's plays by name, to measure one cue against the
       * rest of the mix; the street bed and the tell's duck stay.
       */
      async renderAudio(fromMs: number, toMs: number, pick?: { only?: readonly string[]; without?: readonly string[] }): Promise<string | null> {
        if (!capture) return null
        const kept = (c: AudioCall): boolean => c.m !== 'play' || ((!pick?.only || pick.only.includes(c.cue)) && !pick?.without?.includes(c.cue))
        const log = pick ? audioLog.filter(kept) : audioLog
        const r = await renderScript(
          Math.max(1, toMs - fromMs),
          (e) => {
            e.startAmbience()
            replayCalls(e, log, fromMs)
          },
          { limiter: true },
        )
        const bytes = encodeWav(r.buffer)
        let bin = ''
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
        return btoa(bin)
      },
      state: () => round.state,
      /** Which rules run: 'beginner' (V2, the default) or 'classic' (V1). */
      controls: () => controls,
      /** Switch rules now (and store them). No reload: the title, pause screen and fight HUD stay up. */
      setControls: (c: Controls): string => {
        applyControls(c)
        return 'active'
      },
      /** V2: start a fight that opens with the first-minute lesson (Help > Practice). */
      practice: (): void => {
        if (v2 && mode !== 'replay') startFight(manual ? manualNow : clock(), { practice: true })
      },
      /** V2: take the result card's "Can you dodge twice?" (tests, captures); false unless the rematch is open. */
      challenge: (): boolean => {
        const t = manual ? manualNow : clock()
        if (!v2 || mode !== 'fight' || round.state.phase !== 'over' || !rematchOpen(t)) return false
        startChallenge(t)
        return true
      },
      /** V2: the challenge's state this frame (tests): offer, live, won, lost or null. */
      challengeState: () => view.v2?.challenge ?? null,
      /** V2: forget the finished lesson, so the next fresh fight runs it again. */
      lessonReset: (): void => localStorage.removeItem(LS.lessonDone),
      /** V2 presses the round took, oldest first (tests): kind, sim time and press id. */
      presses: () => pressLog.map((p) => ({ ...p })),
      /**
       * Dev builds only (empty in production): the press ring buffer, oldest first. Per press: n, verb, sim t, the
       * phase it landed in, the ruling, and monotonic times (ms, performance.now): stamp (the input event), handled,
       * ruledAt, animAt (the director started its clip), poseAt and poseRaf (the next drawn frame). NaN: not reached.
       */
      pressLog: () => pressRing?.entries() ?? [],
      pressLogClear: () => pressRing?.clear(),
      /** The HUD view of the last frame (tests): screen, pads, lesson cues, result. */
      hudView: () => JSON.parse(JSON.stringify(view)) as unknown,
      /** V2 portrait grabs (probes): what was grabbed this round and the last grabs' main-thread ms. */
      grabs: () => ({ ...grabbed, ms: grabMs.slice() }),
      /** Capture mode: the director's audio calls so far (sim ms), as renderAudio replays them. */
      audioCalls: (): AudioCall[] => (capture ? audioLog.map((c) => ({ ...c })) : []),
      /** Impact effects (probes): live counts, draws, program count, stars' screen discs and both cats' eyes. */
      fx: () => fx.stats(),
      catchUps: () => catchUps.slice(),
      /** Presentation flags the flow rules read (probes): result, sleeper, and the title demo on screen. */
      director: () => ({
        resultShown: director.resultShown,
        resultAt: director.resultAt,
        sleeperPlanned: director.sleeperPlanned,
        sleeperRevealed: director.sleeperRevealed,
        sleeperSeenAt,
        showNow,
        demo: mode === 'title' ? (v2 ? v2Demo : demo ? demo.name : null) : null,
        reelK,
      }),
      /** The ending's gags and hood fits (probes, the ending e2e); `gaps` adds every cat's hood clearance now. */
      ending: (gaps = false) => director.ending.info(gaps),
      /** Recent game events (tests): each carries the app mode it happened in. */
      events: () => eventLog.slice(),
      /** Sim time now (pause-excluded). */
      now: () => (manual ? manualNow : clock()),
      mode: () => mode,
      paused: () => paused(),
      hudScreen: () => view.screen,
      /** Screen-space (CSS px, frame-relative) head and paw positions of both fighters (clipping checks). */
      faces: () => {
        const r = canvas.getBoundingClientRect()
        const proj = (v: THREE.Vector3) => {
          const p = v.clone().project(stage.camera)
          return { x: ((p.x + 1) / 2) * r.width, y: ((1 - p.y) / 2) * r.height, inFront: p.z < 1 }
        }
        return {
          frame: { w: r.width, h: r.height },
          mango: proj(cast.mango.rig.worldPos('head')),
          cash: proj(cast.cash.rig.worldPos('head')),
          // Cash's forepaw sockets (C3-03): L is the paw he cocks back in the warning
          cashPaws: { L: proj(cast.cash.rig.worldPos('socket_paw_L')), R: proj(cast.cash.rig.worldPos('socket_paw_R')) },
        }
      },
      THREE,
    },
    render_game_to_text: () => {
      if (round instanceof BeginnerRound) {
        const b = round.state
        return JSON.stringify({ mode, controls, screen: view.screen, phase: b.phase, lesson: b.lesson, nerve: b.nerve, attack: b.attack, shield: b.shield, timeLeftMs: Math.round(b.timeLeftMs), outcome: b.outcome })
      }
      const s = round.state
      return JSON.stringify({ mode, screen: view.screen, phase: s.phase, nerve: s.nerve, charged: s.charged, taps: s.taps, timeLeftMs: Math.round(s.timeLeftMs), outcome: s.outcome })
    },
  })
}
