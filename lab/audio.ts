// Audio lab: a button per cue, the la-wu chew with its tell, the one-exchange demo, a live master
// spectrogram, and window.__lab for offline renders (Playwright self-test: src/audio/tools/render-wavs.mjs).
import { createAudio } from '../src/audio/engine.ts'
import { CUES, CUE_NAMES, type CueName, type CueParamMap } from '../src/audio/cues.ts'
import { scheduleChewDemo, scheduleExchangeDemo, scheduleTauntDemo, type DemoTimeline } from '../src/audio/demo.ts'
import { bytesToBase64, encodeWav, renderCue as renderCueOffline, renderScript, type Rendered } from '../src/audio/offline.ts'
import { loadSamples, samplesInfo, setSamplesBase, setSamplesEnabled } from '../src/audio/samples.ts'
import { setSynthFallback } from '../src/audio/engine.ts'
import { setPhrasesBase } from '../src/audio/phrasebank.ts'
import type { AudioEngine, VoiceHandle } from '../src/audio/engine.ts'

// the lab page sits in lab/: the sprite is one level up (public/assets/audio, served at /assets/audio/)
setSamplesBase(new URL('../assets/audio/', location.href).href)
setPhrasesBase(new URL('../assets/audio/', location.href).href)
const engine = createAudio()
engine.prewarm()
const simNow = (): number => performance.now()
const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id)
  if (!el) throw new Error(`#${id} missing`)
  return el as T
}

// ---------------------------------------------------------------------------------------------- jobs

type ScriptName = 'exchange-demo' | 'chew' | 'chew-street' | 'chew-short' | 'chew-long' | 'taunt'

interface CueJob {
  file: string
  cue: CueName
  params?: Record<string, unknown>
  holdMs?: number
}
interface ScriptJob {
  file: string
  script: ScriptName
}
type Job = CueJob | ScriptJob

const SCRIPTS: Record<ScriptName, { run: (e: AudioEngine) => DemoTimeline; limiter: boolean }> = {
  'exchange-demo': { run: (e) => scheduleExchangeDemo(e, 0, 7), limiter: true },
  chew: { run: (e) => scheduleChewDemo(e, 0, 1700, 7, false), limiter: true },
  'chew-street': { run: (e) => scheduleChewDemo(e, 0, 1700, 11, true), limiter: true },
  'chew-short': { run: (e) => scheduleChewDemo(e, 0, 1200, 5, false), limiter: true },
  'chew-long': { run: (e) => scheduleChewDemo(e, 0, 1900, 9, false), limiter: true },
  taunt: { run: (e) => scheduleTauntDemo(e, 0, 3), limiter: true },
}

/** Every WAV the self-test writes to captures/audio/. */
const JOBS: Job[] = [
  { file: 'lawu-chew', script: 'chew' },
  { file: 'lawu-chew-street', script: 'chew-street' },
  { file: 'lawu-chew-short', script: 'chew-short' },
  { file: 'lawu-chew-long', script: 'chew-long' },
  { file: 'lawu', cue: 'lawu', params: { syllable: 'la', intensity: 0.6 } },
  { file: 'lawu-la-soft', cue: 'lawu', params: { syllable: 'la', intensity: 0.2 } },
  { file: 'lawu-la-hot', cue: 'lawu', params: { syllable: 'la', intensity: 1 } },
  { file: 'lawu-wu-soft', cue: 'lawu', params: { syllable: 'wu', intensity: 0.2 } },
  { file: 'lawu-wu-hot', cue: 'lawu', params: { syllable: 'wu', intensity: 1 } },
  { file: 'lawuMango', script: 'taunt' },
  { file: 'smack', cue: 'smack', params: { kind: 'pop', intensity: 0.8 } },
  { file: 'smack-tk', cue: 'smack', params: { kind: 'tk', intensity: 0.8 } },
  { file: 'ambience', cue: 'ambience' },
  { file: 'trainPass', cue: 'trainPass' },
  { file: 'growl', cue: 'growl' },
  { file: 'charged', cue: 'charged' },
  { file: 'swipeWhoosh', cue: 'swipeWhoosh' },
  { file: 'duckSwish', cue: 'duckSwish' },
  { file: 'padDuck', cue: 'padDuck' },
  { file: 'padBap', cue: 'padBap' },
  { file: 'slap', cue: 'slap', params: { n: 1 } },
  { file: 'slap-n2', cue: 'slap', params: { n: 2 } },
  { file: 'collarTick', cue: 'collarTick' },
  { file: 'cashReact', cue: 'cashReact', params: { variant: 'mrrp' } },
  { file: 'cashReact-mek', cue: 'cashReact', params: { variant: 'mek' } },
  { file: 'cashReact-mrr', cue: 'cashReact', params: { variant: 'mrr' } },
  { file: 'cashReact-mrrow', cue: 'cashReact', params: { variant: 'mrrow' } },
  { file: 'mangoHurt', cue: 'mangoHurt' },
  { file: 'struck', cue: 'struck' },
  { file: 'finisherWindup', cue: 'finisherWindup', holdMs: 900 },
  { file: 'finisherSlap', cue: 'finisherSlap' },
  { file: 'finisherWhiff', cue: 'finisherWhiff' },
  { file: 'boxCrash', cue: 'boxCrash' },
  { file: 'carAlarm', cue: 'carAlarm' },
  { file: 'winSting', cue: 'winSting' },
  { file: 'loseSting', cue: 'loseSting' },
  { file: 'sleeperSnore', cue: 'sleeperSnore' },
  { file: 'spectatorOoh', cue: 'spectatorOoh' },
  { file: 'uiTap', cue: 'uiTap' },
  { file: 'rematchWhoosh', cue: 'rematchWhoosh' },
  { file: 'ringOpen', cue: 'ringOpen' },
  { file: 'catHiss', cue: 'catHiss', params: { who: 'cash' } },
  { file: 'catSpit', cue: 'catSpit', params: { who: 'cash' } },
  { file: 'catSpit-mango', cue: 'catSpit', params: { who: 'mango' } },
  { file: 'catGrumble', cue: 'catGrumble', params: { who: 'mango' } },
  { file: 'catGrumble-cash', cue: 'catGrumble', params: { who: 'cash' } },
  { file: 'catPurr', cue: 'catPurr', params: { who: 'mango' } },
  { file: 'catStartle', cue: 'catStartle', params: { who: 'mango' } },
  { file: 'catStartle-cash', cue: 'catStartle', params: { who: 'cash' } },
]

export interface RenderResult {
  wav: string
  peakDb: number
  loudDb: number
  phoneDb: number
  durationMs: number
  activeMs: number
  marks?: DemoTimeline['marks']
}

function pack(r: Rendered, marks?: DemoTimeline['marks']): RenderResult {
  return { wav: bytesToBase64(encodeWav(r.buffer)), peakDb: r.peakDb, loudDb: r.loudDb, phoneDb: r.phoneDb, durationMs: r.durationMs, activeMs: r.activeMs, ...(marks ? { marks } : {}) }
}

async function renderNamedScript(name: ScriptName): Promise<RenderResult> {
  const s = SCRIPTS[name]
  // Schedule once on a throwaway offline engine to learn the length, then render for real.
  const timeline = s.run(createAudio({ context: new OfflineAudioContext(2, 48000, 48000), storageKey: null }))
  const r = await renderScript(timeline.endMs + 300, (e) => void s.run(e), { limiter: s.limiter })
  return pack(r, timeline.marks)
}

async function renderCue(name: string, params?: Record<string, unknown>, holdMs?: number): Promise<RenderResult> {
  if (name in SCRIPTS) return renderNamedScript(name as ScriptName)
  if (!(name in CUES)) throw new Error(`unknown cue ${name}`)
  const cue = name as CueName
  const r = await renderCueOffline(cue, params as CueParamMap[CueName] | undefined, holdMs !== undefined ? { holdMs } : {})
  return pack(r)
}

async function renderJob(file: string): Promise<RenderResult & { file: string }> {
  const job = JOBS.find((j) => j.file === file)
  if (!job) throw new Error(`unknown job ${file}`)
  const r = 'script' in job ? await renderNamedScript(job.script) : await renderCue(job.cue, job.params, job.holdMs)
  return { file, ...r }
}

// ------------------------------------------------------------------------------------------------ UI

const stateEl = $('state')
const muteEl = $<HTMLInputElement>('mute')
const logEl = $('log')
muteEl.checked = engine.muted

function ensure(): void {
  engine.unlock()
}

function log(lines: string[]): void {
  logEl.textContent = lines.join('\n')
}

function bindRange(id: string, fmt: (v: number) => string): () => number {
  const el = $<HTMLInputElement>(id)
  const out = $(`${id}V`)
  const upd = (): void => {
    out.textContent = fmt(Number(el.value))
  }
  el.addEventListener('input', upd)
  upd()
  return () => Number(el.value)
}

const intensity = bindRange('int', (v) => v.toFixed(2))
const pitch = bindRange('pitch', (v) => v.toFixed(1))
const chewMs = bindRange('chewMs', (v) => String(v))
const street = $<HTMLInputElement>('street')

const at = (): number => simNow() + 30

function describe(t0: number, tl: DemoTimeline): void {
  log(tl.marks.map((m) => `${String(Math.round(m.t - t0)).padStart(5)} ms  ${m.label}`))
}

$('chew').addEventListener('click', () => {
  ensure()
  const t0 = at()
  if (street.checked) engine.startAmbience()
  describe(t0, scheduleChewDemo(engine, t0, chewMs(), Math.floor(Math.random() * 1e6), false))
})
$('la').addEventListener('click', () => {
  ensure()
  engine.play('lawu', at(), { syllable: 'la', intensity: intensity(), pitch: pitch() })
})
$('wu').addEventListener('click', () => {
  ensure()
  engine.play('lawu', at(), { syllable: 'wu', intensity: intensity(), pitch: pitch() })
})
$('smackTk').addEventListener('click', () => {
  ensure()
  engine.play('smack', at(), { kind: 'tk', intensity: intensity() })
})
$('smackPop').addEventListener('click', () => {
  ensure()
  engine.play('smack', at(), { kind: 'pop', intensity: intensity() })
})
$('taunt').addEventListener('click', () => {
  ensure()
  const t0 = at()
  describe(t0, scheduleTauntDemo(engine, t0, Math.floor(Math.random() * 1e6)))
})
$('demo').addEventListener('click', () => {
  ensure()
  engine.stopAll()
  const t0 = at() + 50
  describe(t0, scheduleExchangeDemo(engine, t0, Math.floor(Math.random() * 1e6)))
})
$('stopAll').addEventListener('click', () => {
  ensure()
  engine.stopAll()
  for (const k of Object.keys(heldHandles) as CueName[]) delete heldHandles[k]
  refreshHeld()
})
$('duck').addEventListener('click', () => {
  ensure()
  engine.duckAmbience(simNow(), 12, 500)
})
$('demoWav').addEventListener('click', async () => {
  const r = await renderNamedScript('exchange-demo')
  const bin = Uint8Array.from(atob(r.wav), (c) => c.charCodeAt(0))
  const url = URL.createObjectURL(new Blob([bin], { type: 'audio/wav' }))
  const a = document.createElement('a')
  a.href = url
  a.download = 'exchange-demo.wav'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
})
const realEl = document.getElementById('real') as HTMLInputElement | null
realEl?.addEventListener('change', () => {
  setSamplesEnabled(realEl.checked)
  // the A/B: with the real cats off, the synthesized voices stand in (the game itself plays nothing then)
  setSynthFallback(!realEl.checked)
})
muteEl.addEventListener('change', () => {
  ensure()
  engine.setMuted(muteEl.checked)
})
window.addEventListener('keydown', (e) => {
  if (e.key === 'm' || e.key === 'M') {
    engine.setMuted(!engine.muted)
    muteEl.checked = engine.muted
  }
})

const heldHandles: Partial<Record<CueName, VoiceHandle>> = {}
const grid = $('grid')
const heldButtons: Array<[CueName, HTMLButtonElement]> = []

function refreshHeld(): void {
  for (const [cue, b] of heldButtons) b.classList.toggle('active', engine.isPlaying(heldHandles[cue] ?? null))
}

function addButton(label: string, sub: string, onPress: (b: HTMLButtonElement) => void, cls = ''): HTMLButtonElement {
  const b = document.createElement('button')
  b.className = cls
  b.innerHTML = `${label}<small>${sub}</small>`
  b.addEventListener('click', () => {
    ensure()
    onPress(b)
  })
  grid.append(b)
  return b
}

for (const cue of CUE_NAMES) {
  const def = CUES[cue]
  if (cue === 'ambience') {
    const b = addButton('ambience', 'street bed (world bus)', () => {
      if (b.classList.toggle('active')) engine.startAmbience()
      else engine.stopAmbience()
    }, 'held')
    continue
  }
  if (def.held) {
    const b = addButton(cue, `${def.bus} · held`, () => {
      const h = heldHandles[cue]
      if (h && engine.isPlaying(h)) {
        engine.stop(h, simNow())
        delete heldHandles[cue]
      } else {
        const nh = engine.play(cue, simNow())
        if (nh) heldHandles[cue] = nh
      }
      setTimeout(refreshHeld, 50)
    }, 'held')
    heldButtons.push([cue, b])
    continue
  }
  addButton(cue, `${def.bus} · ${def.renderMs} ms`, () => {
    engine.play(cue, at())
  })
  if (cue === 'slap') addButton('slap n=2', 'second counter tap', () => engine.play('slap', at(), { n: 2 }))
  if (cue === 'cashReact') {
    for (const v of ['mrrp', 'mek', 'mrr', 'mrrow'] as const) addButton(`cashReact ${v}`, 'variant', () => engine.play('cashReact', at(), { variant: v }), 'cash')
  }
}

// ------------------------------------------------------------------------------------- spectrogram

const canvas = $<HTMLCanvasElement>('spec')
const g2d = canvas.getContext('2d')
let bins: Uint8Array<ArrayBuffer> | null = null

function drawSpectrogram(): void {
  const an = engine.tap()
  if (!an || !g2d) return
  if (!bins || bins.length !== an.frequencyBinCount) bins = new Uint8Array(an.frequencyBinCount)
  an.getByteFrequencyData(bins)
  const w = canvas.width
  const h = canvas.height
  g2d.drawImage(canvas, -2, 0)
  const nyq = (engine.context?.sampleRate ?? 48000) / 2
  const maxHz = 10000
  for (let y = 0; y < h; y++) {
    const hz = ((h - 1 - y) / (h - 1)) * maxHz
    const v = bins[Math.min(bins.length - 1, Math.floor((hz / nyq) * bins.length))] ?? 0
    const r = Math.min(255, v * 1.4)
    const gg = Math.max(0, v * 1.2 - 80)
    const b = Math.max(0, 120 - v)
    g2d.fillStyle = `rgb(${r | 0},${gg | 0},${(b * (v / 255)) | 0})`
    g2d.fillRect(w - 2, y, 2, 1)
  }
}

function frame(): void {
  engine.syncClock(simNow())
  const i = engine.info()
  const b = i.samples
  const bank = b.state === 'ready' ? `cats ${Math.round(b.totalMs)} ms` : `cats ${b.state}`
  stateEl.textContent = `${i.state} · ${i.sampleRate || '—'} Hz · voices ${i.voices}${i.muted ? ' · muted' : ''} · ${bank}`
  stateEl.classList.toggle('on', i.state === 'running')
  if (i.state === 'running') drawSpectrogram()
  refreshHeld()
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)

// ------------------------------------------------------------------------------------- automation

const lab = {
  ready: true,
  cues: CUE_NAMES,
  jobs: JOBS.map((j) => j.file),
  renderCue,
  renderJob,
  engine,
  info: () => engine.info(),
  /** The recorded voices: wait for them, read their state, or switch them off for an A/B render. */
  samples: { load: () => loadSamples().then(() => samplesInfo()), info: samplesInfo, enable: setSamplesEnabled },
}
Object.assign(window, { __lab: lab })
