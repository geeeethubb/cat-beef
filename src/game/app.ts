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
import { GestureRecognizer } from '../sim/gestures.ts'
import { Bot, ATTRACT, BAP_KO, CLEAN_KO, FLINCH, LOSS, TIE, SPAM, WHIFF, type Plan } from '../sim/bot.ts'
import { attractOver, demoStartMs, rematchOpen as rematchGate, reelDemo, type Demo, type FlowView } from '../sim/flow.ts'
import type { GameEvent, Input, Outcome } from '../sim/types.ts'
import { createHud, defaultHudView, type HudPrompt, type HudView } from '../hud/hud.ts'
import { BapShown, GrowlShown } from '../hud/growl.ts'
import { createAudio, type AudioEngine } from '../audio/index.ts'
import { recordingPort, replayCalls, type AudioCall } from '../audio/record.ts'
import { encodeWav, renderScript } from '../audio/offline.ts'
import { flow, rules, round as R, render as budget } from '../tuning.ts'
import { poster } from '../boot/poster.ts'
import { createImpactFx } from '../render/fx/index.ts'

type Mode = 'title' | 'fight' | 'replay'

interface Settings {
  reducedMotion: boolean
  leftHanded: boolean
}

const LS = { motion: 'catbeef.reducedMotion', hand: 'catbeef.leftHanded', dodges: 'catbeef.dodges' }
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
  const canvas = document.getElementById('view') as HTMLCanvasElement
  const frameEl = document.getElementById('frame') as HTMLElement
  const hudRoot = document.getElementById('hud') as HTMLElement
  const settings = loadSettings()

  // ── world ───────────────────────────────────────────────────────────────
  // index.html paints the loading poster; let it reach the screen before the WebGL context and the environment
  // map keep the GPU busy
  const boot = poster()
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
  const env = createWarmEnv(stage.renderer)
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
  await stage.precompile(true)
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
      onStart: () => startFight(clock()),
      onRematch: () => rematch(clock()),
      onReplay: () => startReplay(),
      onResume: () => resume(),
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
  let round!: Round
  let bot: Bot | null = null
  let fresh: GameEvent[] = []
  /**
   * Delivery log for instant replay: every input with the round time it was fed at (the last advanceTo).
   * Replaying advances to exactly that time before feeding it, so inputs that arrived after a transition
   * they were stamped before resolve exactly as they did live (sim/simulate.ts replay()).
   */
  type Fed = { at: number; input: Input }
  let recorded: Fed[] = []
  let roundAt = 0
  let lastRound: { seed: number; introMs: number; forceSleeper: boolean; log: Fed[]; startT: number; endT: number } | null = null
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
  function input(i: Input): void {
    round.input(i)
    growlShown.input(i)
    bapShown.input(i)
  }
  /** Show time HOOD STOLEN appeared this round (NaN until the director reveals the sleeper). */
  let sleeperSeenAt = NaN
  // replay timeline
  let replayBase = 0
  let replayOffset = 0

  function begin(seed: number, introMs: number, t: number, player: Bot | null, forceSleeper = false): void {
    round = new Round({ seed, introMs, forceSleeper })
    bot = player
    recorded = []
    endT = NaN
    outcome = null
    sleeperResult = false
    sleeperSeenAt = NaN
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
    demo = reelDemo(reelK++)
    const seed = attractSeed++
    const skip = demoStartMs(demo, seed)
    begin(seed, R.introMs, t - skip, new Bot(demo.plan), demo.forceSleeper)
    if (skip > 0) fastForward(t)
  }

  /** Play the round silently from its current time up to t (the bot and the director keep up; nothing sounds). */
  function fastForward(to: number): void {
    catchUp('title', roundAt, to, flow.catchUp.strideMs, (s) => {
      if (bot) feed2(bot.step(round.state, fresh, s))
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
   * every step, so the scene lands where a live run leaves it without a long frame. Nothing sounds.
   */
  function catchUp(kind: string, from: number, to: number, strideMs: number, simAt: (t: number) => void): void {
    const wall = performance.now()
    const silent = director.audio
    director.audio = null
    const h = 1000 / 60
    let posed = from
    let poses = 1
    for (let s = from + h; s < to; s += h) {
      simAt(s)
      if (s >= to - flow.catchUp.tailMs || s - posed >= strideMs - 1e-6) {
        director.update(s, aspect())
        posed = s
        poses++
        showNow = director.show(s)
        noteSleeper()
      }
    }
    simAt(to)
    director.update(to, aspect())
    showNow = director.show(to)
    noteSleeper()
    director.audio = silent
    catchUps.push({ kind, simMs: Math.round(to - from), poses, ms: Math.round((performance.now() - wall) * 10) / 10 })
    if (catchUps.length > 20) catchUps.shift()
  }
  /** Recent catch-ups (probes): what ran, how much sim time, how many director updates, main-thread ms. */
  const catchUps: Array<{ kind: string; simMs: number; poses: number; ms: number }> = []

  function startFight(t: number): void {
    audio.unlock()
    audio.startAmbience()
    mode = 'fight'
    director.replay = false
    director.attract = false
    const plan = q.get('plan')
    const seed = Number(q.get('seed') ?? (Date.now() & 0xffffff))
    lastRound = null
    begin(seed, R.introMs, t, plan && PLANS[plan] ? new Bot(PLANS[plan]!) : null, !sessionWon)
    lastRound = { seed, introMs: R.introMs, forceSleeper: !sessionWon, log: recorded, startT: t, endT: NaN }
  }

  function rematch(t: number): void {
    if (mode === 'replay') return
    director.attract = false
    const seed = (round.seed * 1103515245 + 12345) & 0x7fffffff
    const plan = q.get('plan')
    begin(seed, R.rematchIntroMs, t, plan && PLANS[plan] ? new Bot(PLANS[plan]!) : null, !sessionWon)
    lastRound = { seed, introMs: R.rematchIntroMs, forceSleeper: !sessionWon, log: recorded, startT: t, endT: NaN }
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
  /** A tap rematches only in a fight, once the result card (and a planned HOOD STOLEN) has shown. */
  const rematchOpen = (t: number): boolean => mode === 'fight' && rematchGate(flowView(t))

  /** A tap on the game area after the round: a rematch request, never game input. */
  function tapAfterRound(t: number): void {
    if (rematchOpen(t)) rematch(t)
  }

  function startReplay(): void {
    if (!lastRound || Number.isNaN(lastRound.endT)) return
    mode = 'replay'
    director.replay = true
    director.attract = false
    const lr = lastRound
    // re-simulate the same seed and inputs; start the show flow.replayLeadMs before the end
    round = new Round({ seed: lr.seed, introMs: lr.introMs, forceSleeper: lr.forceSleeper })
    bot = null
    sleeperSeenAt = NaN
    const startShow = Math.max(lr.startT, lr.endT - flow.replayLeadMs)
    audio.stopAll(clock())
    round.start(lr.startT)
    replayLog = lr.log
    replayK = 0
    // fast-forward silently up to startShow
    catchUp('replayStart', lr.startT, startShow, flow.catchUp.strideMs, (t) => {
      replayFeedTo(t)
      round.advanceTo(t)
      for (const e of round.drain()) {
        growlShown.event(e)
        bapShown.event(e)
        director.handle(e)
      }
    })
    replayBase = clock()
    replayOffset = startShow
    cam.cut('overShoulder', director.show(startShow))
  }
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
    if (mode !== 'replay') return
    const until = endT + flow.replayTailMs
    // now: the engine clock follows replay time here, so a live-clock time would lie in its future
    audio.stopAll()
    const from = Math.min(replayTime(), until)
    catchUp('replaySkip', from, until, flow.catchUp.skipStrideMs, (rt) => {
      replayFeedTo(rt)
      round.advanceTo(rt)
      pump()
    })
    endReplay()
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
      growlShown.event(e)
      bapShown.event(e)
      director.handle(e)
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

  function feed(inputs: Input[]): void {
    if (mode !== 'fight' || paused()) return
    // Judge every input at the time it is handled, not at the last frame: a window that closed (deadline +
    // grace) before this handler ran is closed for it too, whatever the frame timing. Inputs keep their own
    // timestamps; the delivery log records this handling time so the replay resolves them the same way.
    if (inputs.length) {
      const hn = clock()
      round.advanceTo(hn)
      roundAt = Math.max(roundAt, hn)
    }
    for (const i of inputs) {
      input(i)
      recorded.push({ at: roundAt, input: i })
    }
    pump()
  }

  // ── input ───────────────────────────────────────────────────────────────
  const tOf = (e: Event): number => (manual ? manualNow : clock(e.timeStamp))
  frameEl.addEventListener('pointerdown', (e) => {
    if ((e.target as Element).closest('[data-hud-ui]')) return
    audio.unlock()
    if (paused()) return
    if (mode === 'title') {
      startFight(tOf(e))
      return
    }
    if (mode === 'replay') return skipReplay()
    if (round.state.phase === 'over') return tapAfterRound(tOf(e))
    if (!e.isPrimary && gestures.activeGesture !== null) return
    frameEl.setPointerCapture(e.pointerId)
    feed(gestures.pointerDown(e.pointerId, tOf(e), e.clientX, e.clientY))
  })
  frameEl.addEventListener('pointermove', (e) => {
    const evs = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : []
    if (evs.length) for (const c of evs) feed(gestures.pointerMove(e.pointerId, tOf(c), c.clientX, c.clientY))
    else feed(gestures.pointerMove(e.pointerId, tOf(e), e.clientX, e.clientY))
  })
  frameEl.addEventListener('pointerup', (e) => feed(gestures.pointerUp(e.pointerId, tOf(e), e.clientX, e.clientY)))
  frameEl.addEventListener('pointercancel', (e) => feed(gestures.pointerCancel(e.pointerId, tOf(e))))
  frameEl.addEventListener('lostpointercapture', (e) => feed(gestures.pointerCancel(e.pointerId, tOf(e))))
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyM') return audio.setMuted(!audio.muted)
    if (e.code === 'KeyP' || e.code === 'Escape') return paused() ? resume() : pause()
    if (e.code === 'Space' || e.code === 'Enter' || e.code.startsWith('Arrow')) e.preventDefault()
    audio.unlock()
    if (paused()) return
    const pressKey = e.code === 'Space' || e.code === 'Enter'
    if (mode === 'title' && pressKey) return startFight(tOf(e))
    if (mode === 'replay' && pressKey && !e.repeat) return skipReplay()
    if (mode === 'fight' && round.state.phase === 'over' && pressKey && gestures.activeGesture === null) {
      if (!e.repeat) tapAfterRound(tOf(e))
      return
    }
    feed(gestures.keyDown(e.code, tOf(e), e.repeat))
  })
  window.addEventListener('keyup', (e) => feed(gestures.keyUp(e.code, tOf(e))))

  // ── pause on visibility loss / blur ─────────────────────────────────────
  function pause(): void {
    if (paused() || manual) return
    const t = clock()
    feed(gestures.cancelAll(t))
    pausedAt = performance.now()
    audio.suspend()
  }
  function resume(): void {
    if (!paused()) return
    pausedTotal += performance.now() - pausedAt
    pausedAt = NaN
    audio.unlock()
    last = performance.now()
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') pause()
  })
  window.addEventListener('blur', () => pause())

  // ── HUD view ────────────────────────────────────────────────────────────
  const view: HudView = defaultHudView()
  const aspect = (): number => canvas.clientWidth / Math.max(1, canvas.clientHeight)
  function buildView(now: number): HudView {
    const s = round.state
    view.settings = { muted: audio.muted, reducedMotion: settings.reducedMotion, leftHanded: settings.leftHanded }
    view.mirrored = settings.leftHanded
    view.mango = director.nerveShown.mango
    view.cash = director.nerveShown.cash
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
    return view
  }

  // ── frame loop ──────────────────────────────────────────────────────────
  let last = performance.now()
  let ema = budget.targetFrameMs
  let slowFor = 0
  let fastFor = 0
  /** Fast time before one step back up; doubles each time a step up does not hold (no resize ping-pong). */
  let upWaitMs = 4000
  let lastUpAt = Number.NEGATIVE_INFINITY
  function step(now: number): void {
    if (mode === 'replay') {
      const rt = replayTime()
      replayStep(rt)
      if (rt > endT + flow.replayTailMs) endReplay()
      return
    }
    if (bot) feed2(bot.step(round.state, fresh, now))
    fresh = []
    round.advanceTo(now)
    roundAt = Math.max(roundAt, now)
    pump()
    audio.syncClock(now)
    director.update(now, aspect())
    showNow = director.show(now)
    fx.update(now, director)
    simShown = now
    noteSleeper()
    if (mode === 'title' && attractOver(flowView(now))) startAttract(now)
  }
  function feed2(inputs: Input[]): void {
    for (const i of inputs) {
      input(i)
      recorded.push({ at: roundAt, input: i })
    }
  }

  function frame(realNow: number): void {
    const dt = realNow - last
    last = realNow
    if (!paused() && !manual) step(clock(realNow))
    hud.update(buildView(manual ? manualNow : clock(realNow)))
    // resize before drawing: resizing clears the canvas, so a resize after render() presented a black frame
    adaptResolution(dt)
    stage.render()
    requestAnimationFrame(frame)
  }

  // Dynamic resolution: drop render scale before ever touching input or timing (AGENTS.md).
  function adaptResolution(dt: number): void {
    if (manual || paused() || dt <= 0 || dt > 250) return
    ema += (dt - ema) * 0.05
    if (ema > budget.targetFrameMs * 1.12) {
      slowFor += dt
      fastFor = 0
    } else if (ema <= budget.targetFrameMs * 1.06) {
      // holding the frame target counts as headroom: a 60 Hz display never delivers frames faster than
      // 16.7 ms, so the old 0.8 x target bar meant one slow patch kept the scale down for good
      fastFor += dt
      slowFor = 0
    } else {
      // in between (an odd missed frame): neither slow nor proof of headroom
      slowFor = 0
      fastFor = Math.max(0, fastFor - dt)
    }
    // tenths, rounded: 1 - 4 x 0.1 is not 0.6, and that sliver bought one more needless resize at the floor
    const tenth = (x: number): number => Math.round(x * 10) / 10
    if (slowFor > 1200 && stage.renderScale > budget.minRenderScale) {
      if (last - lastUpAt < 8000) upWaitMs = Math.min(64000, upWaitMs * 2)
      stage.renderScale = Math.max(budget.minRenderScale, tenth(stage.renderScale - 0.1))
      stage.resize()
      slowFor = 0
    } else if (fastFor > upWaitMs && stage.renderScale < 1) {
      stage.renderScale = Math.min(1, tenth(stage.renderScale + 0.1))
      stage.resize()
      fastFor = 0
      lastUpAt = last
    }
  }

  window.addEventListener('resize', () => stage.resize())
  startAttract(clock())
  if (capture) {
    mode = 'fight'
    director.attract = false
    begin(Number(q.get('seed') ?? 7), R.introMs, 0, new Bot(PLANS[q.get('plan') ?? 'clean'] ?? CLEAN_KO), q.get('sleeper') === '1')
    // the replay re-simulates with the same sleeper flag, so it ends the way this round did
    lastRound = { seed: Number(q.get('seed') ?? 7), introMs: R.introMs, forceSleeper: q.get('sleeper') === '1', log: recorded, startT: 0, endT: NaN }
  }
  requestAnimationFrame(frame)

  Object.assign(window, {
    __catbeef: {
      ready: true,
      info: () => ({ ...stage.info(), renderScale: stage.renderScale, loaded: cast.loaded, set: set?.loaded ?? [], mode, phase: round.state.phase, audio: audio.info() }),
      /** Capture mode: advance the sim deterministically (60 Hz) to absolute time `ms`, then render once. */
      seek(ms: number, hz = 60): void {
        manual = true
        const h = 1000 / hz
        // the HUD samples every step like the real frame loop, so its own timers (result phases) start on time
        while (manualNow + h <= ms) {
          manualNow += h
          step(manualNow)
          hud.update(buildView(manualNow))
        }
        if (ms > manualNow) {
          manualNow = ms
          step(ms)
        }
        hud.update(buildView(manualNow))
        stage.render()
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
        demo: mode === 'title' && demo ? demo.name : null,
        reelK,
      }),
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
        }
      },
      THREE,
    },
    render_game_to_text: () => {
      const s = round.state
      return JSON.stringify({ mode, screen: view.screen, phase: s.phase, nerve: s.nerve, charged: s.charged, taps: s.taps, timeLeftMs: Math.round(s.timeLeftMs), outcome: s.outcome })
    },
  })
}
