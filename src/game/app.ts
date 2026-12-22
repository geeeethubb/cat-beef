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
import { Bot, ATTRACT, CLEAN_KO, FLINCH, LOSS, TIE, SPAM, type Plan } from '../sim/bot.ts'
import type { GameEvent, Input, Outcome } from '../sim/types.ts'
import { createHud, defaultHudView, type HudPrompt, type HudView } from '../hud/hud.ts'
import { createAudio, type AudioEngine } from '../audio/index.ts'
import { recordingPort, replayCalls, type AudioCall } from '../audio/record.ts'
import { encodeWav, renderScript } from '../audio/offline.ts'
import { rules, round as R, render as budget } from '../tuning.ts'

type Mode = 'title' | 'fight' | 'replay'

interface Settings {
  reducedMotion: boolean
  leftHanded: boolean
}

const LS = { motion: 'catbeef.reducedMotion', hand: 'catbeef.leftHanded', dodges: 'catbeef.dodges' }
const PLANS: Record<string, Plan> = { attract: ATTRACT, clean: CLEAN_KO, loss: LOSS, tie: TIE, spam: SPAM, flinch: FLINCH }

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
  const stage = createStage(canvas)
  const env = createWarmEnv(stage.renderer)
  let set: SetHandles | null = await loadSet(stage.scene, new URL('assets/set/', location.href).href, [...SET_FILES])
  if (set.loaded.length === 0) {
    addPlaceholderSet(stage.scene, { cats: false })
    set = null
  }
  const cast = await createCast(stage.scene, { base: new URL('assets/cats/', location.href).href, envMap: env })
  const cam = new CameraRig(stage.camera, 'intro')
  cam.reducedMotion = settings.reducedMotion

  // ── audio + HUD ─────────────────────────────────────────────────────────
  const audio: AudioEngine = createAudio()
  let showNow = 0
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
    { sleeperDelayMs: SHOW.sleeperDelayMs, now: () => showNow },
  )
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

  // ── clock (pause-excluded) ──────────────────────────────────────────────
  const origin = performance.now()
  let pausedTotal = 0
  let pausedAt = NaN
  let manual = capture // capture mode: time only moves through __catbeef.seek()
  let manualNow = 0
  const clock = (realT = performance.now()): number => (manual ? manualNow : realT - origin - pausedTotal)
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
  let dodges = Number(localStorage.getItem(LS.dodges) ?? 0)
  const gestures = new GestureRecognizer({ mirror: settings.leftHanded })
  // replay timeline
  let replayBase = 0
  let replayOffset = 0
  const REPLAY_SPEED = 0.75

  function begin(seed: number, introMs: number, t: number, player: Bot | null, forceSleeper = false): void {
    round = new Round({ seed, introMs, forceSleeper })
    bot = player
    recorded = []
    endT = NaN
    outcome = null
    sleeperResult = false
    audio.stopAll(t)
    round.start(t)
    roundAt = t
    pump()
  }

  function startAttract(t: number): void {
    mode = 'title'
    director.replay = false
    director.attract = true
    begin(attractSeed++, R.introMs, t, new Bot(ATTRACT))
  }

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
    audio.play('rematchWhoosh', t)
    const seed = (round.seed * 1103515245 + 12345) & 0x7fffffff
    const plan = q.get('plan')
    begin(seed, R.rematchIntroMs, t, plan && PLANS[plan] ? new Bot(PLANS[plan]!) : null, !sessionWon)
    lastRound = { seed, introMs: R.rematchIntroMs, forceSleeper: !sessionWon, log: recorded, startT: t, endT: NaN }
    mode = 'fight'
  }

  function startReplay(): void {
    if (!lastRound || Number.isNaN(lastRound.endT)) return
    mode = 'replay'
    director.replay = true
    director.attract = false
    const lr = lastRound
    // re-simulate the same seed and inputs; start the show about 2.6 s before the end
    round = new Round({ seed: lr.seed, introMs: lr.introMs, forceSleeper: lr.forceSleeper })
    bot = null
    const startShow = Math.max(lr.startT, lr.endT - 2600)
    audio.stopAll(clock())
    round.start(lr.startT)
    replayLog = lr.log
    replayK = 0
    // fast-forward silently up to startShow
    const silentAudio = director.audio
    director.audio = null
    for (let t = lr.startT; t < startShow; t += 1000 / 60) {
      replayFeedTo(t)
      round.advanceTo(t)
      for (const e of round.drain()) director.handle(e)
      director.update(t, aspect())
    }
    director.audio = silentAudio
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
      round.input(f.input)
    }
  }
  const replayTime = (): number => replayOffset + (clock() - replayBase) * REPLAY_SPEED

  const eventLog: Array<GameEvent & { mode: Mode }> = []
  function pump(): void {
    for (const e of round.drain()) {
      fresh.push(e)
      eventLog.push({ ...e, mode })
      if (eventLog.length > 400) eventLog.shift()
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
      if (e.type === 'rematch' && mode === 'fight') queueMicrotask(() => rematch(e.t))
    }
  }

  function feed(inputs: Input[]): void {
    if (mode !== 'fight' || paused()) return
    for (const i of inputs) {
      round.input(i)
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
    if (mode === 'replay') return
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
    if (mode === 'title' && (e.code === 'Space' || e.code === 'Enter')) return startFight(tOf(e))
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
    view.growlProgress = s.charged ? 1 : Math.min(1, s.growlMs / rules.charge)
    view.counterTaps = Math.min(2, s.taps) as 0 | 1 | 2
    view.swipeHint = Math.max(0, 1 - dodges / 8)
    let prompt: HudPrompt = 'none'
    if (s.phase === 'chew') prompt = 'growl'
    else if (s.phase === 'tell') prompt = 'swipe'
    else if (s.phase === 'counter') prompt = 'counter'
    else if (s.phase === 'finisher') prompt = 'finisher'
    view.prompt = prompt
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
      view.result = {
        outcome,
        sleeper: sleeperResult,
        canReplay: lastRound !== null && !Number.isNaN(lastRound.endT),
        canRematch: now >= endT + R.resultLockMs,
      }
    } else view.screen = 'fight'
    if (view.screen !== 'result') view.result = null
    if (mode === 'title') view.prompt = 'none'
    return view
  }

  // ── frame loop ──────────────────────────────────────────────────────────
  let last = performance.now()
  let ema = budget.targetFrameMs
  let slowFor = 0
  let fastFor = 0
  function step(now: number): void {
    if (mode === 'replay') {
      const rt = replayTime()
      replayFeedTo(rt)
      round.advanceTo(rt)
      pump()
      audio.syncClock(rt)
      director.update(rt, aspect())
      showNow = director.show(rt)
      if (rt > endT + 3200) {
        // back to the result screen of the real round
        mode = 'fight'
        director.replay = false
        cam.cut('combat', showNow)
      }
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
    if (mode === 'title' && !Number.isNaN(endT) && now > endT + 6500) startAttract(now)
  }
  function feed2(inputs: Input[]): void {
    for (const i of inputs) {
      round.input(i)
      recorded.push({ at: roundAt, input: i })
    }
  }

  function frame(realNow: number): void {
    const dt = realNow - last
    last = realNow
    if (!paused() && !manual) step(clock(realNow))
    hud.update(buildView(manual ? manualNow : clock(realNow)))
    stage.render()
    adaptResolution(dt)
    requestAnimationFrame(frame)
  }

  // Dynamic resolution: drop render scale before ever touching input or timing (AGENTS.md).
  function adaptResolution(dt: number): void {
    if (manual || paused() || dt <= 0 || dt > 250) return
    ema += (dt - ema) * 0.05
    if (ema > budget.targetFrameMs * 1.12) {
      slowFor += dt
      fastFor = 0
    } else if (ema < budget.targetFrameMs * 0.8) {
      fastFor += dt
      slowFor = 0
    } else {
      slowFor = 0
      fastFor = 0
    }
    if (slowFor > 1200 && stage.renderScale > budget.minRenderScale) {
      stage.renderScale = Math.max(budget.minRenderScale, stage.renderScale - 0.1)
      stage.resize()
      slowFor = 0
    } else if (fastFor > 4000 && stage.renderScale < 1) {
      stage.renderScale = Math.min(1, stage.renderScale + 0.1)
      stage.resize()
      fastFor = 0
    }
  }

  window.addEventListener('resize', () => stage.resize())
  startAttract(clock())
  if (capture) {
    mode = 'fight'
    director.attract = false
    begin(Number(q.get('seed') ?? 7), R.introMs, 0, new Bot(PLANS[q.get('plan') ?? 'clean'] ?? CLEAN_KO), q.get('sleeper') === '1')
    lastRound = { seed: Number(q.get('seed') ?? 7), introMs: R.introMs, forceSleeper: false, log: recorded, startT: 0, endT: NaN }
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
       */
      async renderAudio(fromMs: number, toMs: number): Promise<string | null> {
        if (!capture) return null
        const r = await renderScript(
          Math.max(1, toMs - fromMs),
          (e) => {
            e.startAmbience()
            replayCalls(e, audioLog, fromMs)
          },
          { limiter: true },
        )
        const bytes = encodeWav(r.buffer)
        let bin = ''
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
        return btoa(bin)
      },
      state: () => round.state,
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
