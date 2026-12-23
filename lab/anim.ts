// Animation lab: the real round controller played by a scripted bot, performed by the director.
// Query: ?plan=attract|clean|loss|tie|spam &seed=7 &speed=0.25 &glb=0 (debug skeletons) &set=0 &sleeper=1
// Deterministic capture: window.__lab.runTo(ms) steps the sim at 60 Hz to an absolute sim time.
import * as THREE from 'three'
import { createStage } from '../src/render/stage.ts'
import { loadSet, SET_FILES } from '../src/render/set/loadSet.ts'
import { createCast } from '../src/render/cat/cast.ts'
import { createWarmEnv } from '../src/render/envmap.ts'
import { CameraRig } from '../src/render/camera.ts'
import { Director } from '../src/game/director.ts'
import { Round } from '../src/sim/round.ts'
import { Bot, ATTRACT, CLEAN_KO, LOSS, TIE, SPAM, type Plan } from '../src/sim/bot.ts'
import type { GameEvent } from '../src/sim/types.ts'
import { addPlaceholderSet } from '../src/render/placeholder.ts'
import { createImpactFx } from '../src/render/fx/index.ts'

const q = new URLSearchParams(location.search)
const PLANS: Record<string, Plan> = { attract: ATTRACT, clean: CLEAN_KO, loss: LOSS, tie: TIE, spam: SPAM }
const plan = PLANS[q.get('plan') ?? 'attract'] ?? ATTRACT
let seed = Number(q.get('seed') ?? 7)
let speed = Number(q.get('speed') ?? 1)
const forceSleeper = q.get('sleeper') === '1'
/** How long a finished round holds before the lab starts the next one (ms; ?hold= for long ending films). */
const holdMs = Number(q.get('hold') ?? 7500)

const canvas = document.getElementById('view') as HTMLCanvasElement
const stage = createStage(canvas)
const env = createWarmEnv(stage.renderer)
const setHandles =
  q.get('set') === '0' ? null : await loadSet(stage.scene, new URL('/assets/set/', location.origin).href, [...SET_FILES])
if (!setHandles || setHandles.loaded.length === 0) addPlaceholderSet(stage.scene, { cats: false })
const cast = await createCast(stage.scene, {
  base: new URL('/assets/cats/', location.origin).href,
  envMap: env,
  debug: q.get('glb') === '0',
})
const cam = new CameraRig(stage.camera)
const director = new Director(cast, cam, { set: setHandles })
// impact effects (?rm=1: reduced motion): the lab plays no sound, so the decorated port only queues the effects
const fx = createImpactFx(stage, cast, { reducedMotion: () => q.get('rm') === '1' })
director.audio = fx.port(director.audio)

// ── debug overlay ─────────────────────────────────────────────────────────
const hud = document.getElementById('hud')!
const log = document.createElement('pre')
log.style.cssText =
  'position:absolute;left:6px;bottom:6px;margin:0;font:11px/1.3 ui-monospace,monospace;color:#fff;text-shadow:0 1px 2px #000;white-space:pre-wrap;max-width:94%'
if (q.get('overlay') !== '0') hud.appendChild(log)
const recent: string[] = []

let round!: Round
let bot!: Bot
let fresh: GameEvent[] = []
let simNow = 0
let endAt = Infinity
const allEvents: GameEvent[] = []

function startRound(t: number, rematch: boolean): void {
  round = new Round({ seed, forceSleeper, introMs: rematch ? 520 : undefined })
  bot = new Bot(plan)
  round.start(t)
  fresh = round.drain()
  feed(fresh)
  endAt = Infinity
}

function feed(evs: GameEvent[]): void {
  for (const e of evs) {
    director.handle(e)
    allEvents.push(e)
    recent.push(`${String(Math.round(e.t)).padStart(6)} ${e.type}${'n' in e ? ' n=' + e.n : ''}${'outcome' in e ? ' ' + e.outcome : ''}`)
    if (e.type === 'roundEnd') endAt = e.t
  }
  while (recent.length > 9) recent.shift()
}

function step(dt: number): void {
  simNow += dt
  const ins = bot.step(round.state, fresh, simNow)
  for (const i of ins) round.input(i)
  round.advanceTo(simNow)
  fresh = round.drain()
  feed(fresh)
  if (simNow > endAt + holdMs) {
    seed++
    startRound(simNow, true)
  }
}

/** Optional diagnostic hook run after the director poses the cats and before rendering. */
let post: (() => void) | null = null
function draw(): void {
  director.update(simNow, canvas.clientWidth / Math.max(1, canvas.clientHeight))
  fx.update(simNow, director)
  if (post) post()
  stage.render()
  log.textContent = `${round.state.phase.padEnd(8)} t=${Math.round(simNow)}  x${speed}  seed ${seed}\n${recent.join('\n')}`
}

startRound(0, false)
let last = performance.now()
let paused = q.has('t')
function frame(now: number): void {
  const dt = Math.min(50, now - last)
  last = now
  if (!paused) step(dt * speed)
  draw()
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
window.addEventListener('resize', () => stage.resize())

const lab = {
  ready: true,
  /** Step the sim deterministically to absolute sim time `ms` (60 Hz) and render. */
  runTo(ms: number, hz = 60): void {
    paused = true
    const h = 1000 / hz
    // update the director every step like the app's frame loop and capture seek: its timed queue (strike
    // timers, camera returns) runs in update(), so a long jump must not fire it all at the end, out of order
    const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight)
    while (simNow + h <= ms) {
      step(h)
      director.update(simNow, aspect)
      fx.update(simNow, director)
    }
    if (ms > simNow) step(ms - simNow)
    draw()
  },
  pause(): void {
    paused = true
  },
  play(s = 1): void {
    speed = s
    paused = false
  },
  /** Diagnostics: run `fn` after posing every frame (e.g. reset bones to isolate a deformation). */
  post(fn: (() => void) | null): void {
    post = fn
    draw()
  },
  events: () => allEvents.map((e) => ({ type: e.type, t: e.t })),
  info: () => ({ ...stage.info(), loaded: cast.loaded, set: setHandles?.loaded ?? [], phase: round.state.phase, simNow }),
  scene: stage.scene,
  camera: stage.camera,
  director,
  cast,
  fx,
  THREE,
}
Object.assign(window, { __lab: lab })
if (q.has('t')) lab.runTo(Number(q.get('t')))
