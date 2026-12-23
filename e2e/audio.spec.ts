// The recorded voices under load and failure (SOUND.md step 1), checked on the decoded audio itself: the sprites'
// decode state, the rendered voice bus (the round rendered offline with only Cash's phrases, minus the street bed
// rendered alone) and the debug log (?audiodebug=1: per cue, recorded or silent, take, rate, voices, smacks).
// Cold load, warm cache (a reload), offline after decode (context.setOffline), and a failed MP3 (route abort): a
// missing recording leaves the chew's visual cue and a quiet street, never a synthesized creature. Then the same
// round played live in real time against its offline render: the same voices, takes and rates, the same times.
// And the instant replay: Cash's phrases at its slow motion, the one its fast-forward lands in joined mid-take.
// Capture mode (`loss`, seed 7): Cash chews at 1400-3254 ms, 4474-6120 ms, ... (one phrase per breath).
import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { PHRASES } from '../src/audio/samples/phrases.ts'
import { BANK } from '../src/audio/samples/bank.ts'
import { PHRASE_TIMING } from '../src/audio/pattern.ts'
import { flow, ending } from '../src/tuning.ts'

const URL = '/?capture=1&plan=loss&seed=7&audiodebug=1'
const CHEW = { from: 1400, to: 3254 }
/** Cats' voices: none may sound synthesized (cues.ts `needs`). */
const CREATURES = ['cashPhrase', 'mangoTaunt', 'lawu', 'lawuMango', 'growl', 'cashReact', 'mangoHurt', 'catHiss', 'catSpit', 'catGrumble', 'catPurr', 'catStartle', 'sleeperSnore', 'spectatorOoh']

interface Log {
  ctx: 'live' | 'offline'
  cue: string
  at: number
  start: number
  end: number
  src: string
  take: string | null
  rate: number | null
  voices: number
  smacks: number
  skipped?: string
}
interface Bank {
  state: string
  bytes: number
  fetchMs: number
  decodeMs: number
  delayMs: number
  markerScore: number
  seconds?: number
}
interface Cb {
  ready: boolean
  seek(ms: number): void
  renderAudio(a: number, b: number, p?: { only?: string[]; without?: string[] }): Promise<string | null>
  info(): { audio: { state: string; muted: boolean; samples: Bank; phrases: Bank } }
  events(): Array<{ type: string; t: number }>
  audioCalls(): Call[]
  mode(): string
  now(): number
}
interface Call {
  m: string
  cue: string
  at: number
  params?: { take?: number; durMs?: number; rate?: number; fromMs?: number }
}
type W = Window & { __catbeef?: Cb; __catbeefAudioDebug?: { log: Log[]; clear(): void } }

test.skip(({ browserName }) => browserName !== 'chromium')
test.beforeEach(({}, info) => test.skip(info.project.name !== 'phone-390', 'one viewport: the sound does not depend on it'))

/** Mono samples of a base64 16-bit WAV (renderAudio's). */
function pcm(b64: string): { x: Float64Array; sr: number } {
  const b = Buffer.from(b64, 'base64')
  const ch = b.readUInt16LE(22)
  const sr = b.readUInt32LE(24)
  let o = 12
  while (b.toString('ascii', o, o + 4) !== 'data') o += 8 + b.readUInt32LE(o + 4)
  const n = b.readUInt32LE(o + 4) / 2
  const x = new Float64Array(n / ch)
  for (let i = 0; i < x.length; i++) {
    let s = 0
    for (let c = 0; c < ch; c++) s += b.readInt16LE(o + 8 + 2 * (i * ch + c))
    x[i] = s / ch / 32768
  }
  return { x, sr }
}

/** The phone band: a 2nd-order 350 Hz high-pass (RBJ biquad), as the game's levels are measured. */
function phone(a: { x: Float64Array; sr: number }): { x: Float64Array; sr: number } {
  const w = (2 * Math.PI * 350) / a.sr
  const al = Math.sin(w) / (2 * Math.SQRT1_2)
  const c = Math.cos(w)
  const a0 = 1 + al
  const [b0, b1, b2, a1, a2] = [(1 + c) / 2 / a0, -(1 + c) / a0, (1 + c) / 2 / a0, (-2 * c) / a0, (1 - al) / a0]
  const y = new Float64Array(a.x.length)
  let [x1, x2, y1, y2] = [0, 0, 0, 0]
  for (let i = 0; i < a.x.length; i++) {
    const x0 = a.x[i]!
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
    y[i] = y0
    ;[x2, x1, y2, y1] = [x1, x0, y1, y0]
  }
  return { x: y, sr: a.sr }
}

/** RMS (dBFS) of a - b over sim [fromMs, toMs) (renders from 0). */
function rmsDb(a: { x: Float64Array; sr: number }, b: { x: Float64Array; sr: number } | null, fromMs: number, toMs: number): number {
  const i0 = Math.floor((fromMs / 1000) * a.sr)
  const i1 = Math.min(a.x.length, Math.floor((toMs / 1000) * a.sr))
  let e = 0
  for (let i = i0; i < i1; i++) {
    const d = a.x[i]! - (b ? b.x[i]! : 0)
    e += d * d
  }
  return 10 * Math.log10(e / Math.max(1, i1 - i0) + 1e-30)
}

async function open(page: Page): Promise<void> {
  await page.goto(URL)
  await page.waitForFunction(() => (window as W).__catbeef?.ready === true, null, { timeout: 60_000 })
}

/** Advance the capture round to `ms` (60 Hz steps; instant). */
async function seek(page: Page, ms: number): Promise<void> {
  await page.evaluate((t) => {
    const cb = (window as W).__catbeef!
    for (let s = 0; s <= t; s += 250) cb.seek(Math.min(s, t))
  }, ms)
}

async function render(page: Page, toMs: number, only?: string[]): Promise<{ x: Float64Array; sr: number }> {
  const b64 = await page.evaluate(([b, o]) => (window as W).__catbeef!.renderAudio(0, b as number, o ? { only: o as string[] } : undefined), [toMs, only ?? null] as const)
  expect(b64, 'capture mode renders').toBeTruthy()
  return pcm(b64!)
}

/** The game frame at sim `ms` (the canvas read back in the task that drew it). */
function frameAt(page: Page, ms: number): Promise<string> {
  return page.evaluate((t) => {
    const cb = (window as W).__catbeef!
    for (let s = 0; s < t; s += 250) cb.seek(s)
    cb.seek(t)
    return (document.getElementById('view') as HTMLCanvasElement).toDataURL('image/png')
  }, ms)
}

/** Two frames compared in the page: mean absolute difference (0..255) and the share of pixels that differ. */
function frameDiff(page: Page, a: string, b: string): Promise<{ mean: number; changed: number; w: number; h: number }> {
  return page.evaluate(async ([x, y]) => {
    const load = (src: string) =>
      new Promise<HTMLImageElement>((ok, no) => {
        const im = new Image()
        im.onload = () => ok(im)
        im.onerror = no
        im.src = src
      })
    const [ia, ib] = await Promise.all([load(x), load(y)])
    const px = (im: HTMLImageElement) => {
      const c = document.createElement('canvas')
      c.width = im.width
      c.height = im.height
      const g = c.getContext('2d')!
      g.drawImage(im, 0, 0)
      return g.getImageData(0, 0, im.width, im.height).data
    }
    const da = px(ia)
    const db = px(ib)
    let sum = 0
    let changed = 0
    for (let i = 0; i < da.length; i += 4) {
      const d = Math.abs(da[i]! - db[i]!) + Math.abs(da[i + 1]! - db[i + 1]!) + Math.abs(da[i + 2]! - db[i + 2]!)
      sum += d / 3
      if (d > 6) changed++
    }
    return { mean: sum / (da.length / 4), changed: changed / (da.length / 4), w: ia.width, h: ia.height }
  }, [a, b] as const)
}

const banks = (page: Page) => page.evaluate(() => (window as W).__catbeef!.info().audio)
const debugLog = (page: Page) => page.evaluate(() => (window as W).__catbeefAudioDebug?.log ?? [])

/** The chew's voice bus, decoded: Cash's phrases rendered alone minus the street bed alone (dBFS RMS over the chew). */
async function chewVoice(page: Page): Promise<{ voice: number; bed: number; phoneVoice: number; phoneBed: number; phrases: Log[] }> {
  await seek(page, CHEW.to + 100)
  const voice = await render(page, CHEW.to, ['cashPhrase'])
  const bed = await render(page, CHEW.to, [])
  const log = (await debugLog(page)).filter((l) => l.ctx === 'offline' && l.cue === 'cashPhrase' && l.start < CHEW.to)
  const [pv, pb] = [phone(voice), phone(bed)]
  return { voice: rmsDb(voice, bed, CHEW.from, CHEW.to), bed: rmsDb(bed, null, CHEW.from, CHEW.to), phoneVoice: rmsDb(pv, pb, CHEW.from, CHEW.to), phoneBed: rmsDb(pb, null, CHEW.from, CHEW.to), phrases: log }
}

function expectDecoded(b: Bank, what: string, seconds: number): void {
  expect(b.state, `${what} decoded`).toBe('ready')
  expect(b.bytes, `${what} bytes`).toBeGreaterThan(10_000)
  expect(b.markerScore, `${what}: the sync pulse found`).toBeGreaterThan(0.9)
  expect(b.delayMs, `${what}: codec delay (ms)`).toBeGreaterThan(-1)
  expect(b.delayMs).toBeLessThan(100)
  if (b.seconds !== undefined) expect(Math.abs(b.seconds - seconds), `${what} length`).toBeLessThan(0.1)
}

test.describe('the recorded voices', () => {
  test('cold load: both sprites fetched and decoded; the chew is one whole recorded phrase per breath, uncut, at rate 1', async ({ browser }, info) => {
    const context = await browser.newContext()
    const page = await context.newPage()
    await open(page)
    const r = await chewVoice(page)
    const a = await banks(page)
    expectDecoded(a.samples, 'cats.mp3', BANK.seconds)
    expectDecoded(a.phrases, 'phrases.mp3', PHRASES.seconds)
    expect(r.phrases.length, 'one phrase this chew (B)').toBe(1)
    const planned = (await page.evaluate(() => (window as W).__catbeef!.audioCalls())).filter((c) => c.m === 'play' && c.cue === 'cashPhrase' && c.at < CHEW.to)
    expect(planned.length).toBe(1)
    for (const p of r.phrases) {
      expect(p.src).toBe('recorded')
      expect(p.take).toMatch(/^cash\.phrase\.\d$/)
      expect(p.rate, 'native speed and pitch').toBe(1)
      expect(p.smacks, 'no wet smack').toBe(0)
      // uncut: planned as the whole take, and it sounds for the take's whole length
      const take = PHRASES.takes.find((k) => k.id === p.take)!
      expect(planned[0]!.params!.durMs, 'planned whole (no fade)').toBe(Math.round(take.dur * 1000))
      expect(Math.abs(p.end - p.start - take.dur * 1000), 'sounds the whole take (ms)').toBeLessThan(1)
    }
    expect(r.voice, 'the phrase is in the decoded render').toBeGreaterThan(-36)
    expect(r.phoneVoice - r.phoneBed, 'over the street in the phone band').toBeGreaterThan(6)
    await info.attach('cold.json', { body: JSON.stringify({ voiceDb: r.voice, bedDb: r.bed, phoneVoiceDb: r.phoneVoice, phoneBedDb: r.phoneBed, phrases: r.phrases, samples: a.samples, phrasesInfo: a.phrases }, null, 1), contentType: 'application/json' })
    await context.close()
  })

  test('warm cache: a reload decodes the same buffers, and the chew renders the same to 0.01 dB', async ({ browser }, info) => {
    const context = await browser.newContext()
    const page = await context.newPage()
    await open(page)
    const cold = await chewVoice(page)
    const statuses: string[] = []
    page.on('response', (res) => {
      if (/\/(cats|phrases)\.mp3/.test(res.url())) statuses.push(`${res.url().split('/').pop()} ${res.status()}`)
    })
    await page.reload()
    await page.waitForFunction(() => (window as W).__catbeef?.ready === true, null, { timeout: 60_000 })
    const warm = await chewVoice(page)
    const a = await banks(page)
    expectDecoded(a.samples, 'cats.mp3 (warm)', BANK.seconds)
    expectDecoded(a.phrases, 'phrases.mp3 (warm)', PHRASES.seconds)
    expect(statuses.length, 'both sprites asked for again').toBeGreaterThanOrEqual(2)
    expect(Math.abs(warm.voice - cold.voice)).toBeLessThan(0.01)
    expect(warm.phrases.map((p) => [p.take, Math.round(p.start)])).toEqual(cold.phrases.map((p) => [p.take, Math.round(p.start)]))
    await info.attach('warm.json', { body: JSON.stringify({ statuses, cold: cold.voice, warm: warm.voice, fetchMs: [a.samples.fetchMs, a.phrases.fetchMs] }, null, 1), contentType: 'application/json' })
    await context.close()
  })

  test('offline after decode: the buffers stay, the next chews still sound', async ({ browser }, info) => {
    const context = await browser.newContext()
    const page = await context.newPage()
    await open(page)
    const online = await chewVoice(page)
    await context.setOffline(true)
    const failed: string[] = []
    page.on('requestfailed', (r) => failed.push(r.url()))
    // the second chew (4474-6120 ms), rendered with the network gone
    await seek(page, 6300)
    const voice = await render(page, 6200, ['cashPhrase'])
    const bed = await render(page, 6200, [])
    const second = rmsDb(voice, bed, 4474, 6120)
    const firstAgain = rmsDb(voice, bed, CHEW.from, CHEW.to)
    const a = await banks(page)
    expect(a.samples.state).toBe('ready')
    expect(a.phrases.state).toBe('ready')
    expect(Math.abs(firstAgain - online.voice), 'the first chew, offline, as online').toBeLessThan(0.01)
    expect(second, 'the second chew sounds').toBeGreaterThan(-36)
    expect(failed.filter((u) => /\.mp3/.test(u)), 'nothing refetched').toEqual([])
    await info.attach('offline.json', { body: JSON.stringify({ onlineDb: online.voice, offlineFirstDb: firstAgain, offlineSecondDb: second }, null, 1), contentType: 'application/json' })
    await context.setOffline(false)
    await context.close()
  })

  for (const lost of [['phrases.mp3'], ['phrases.mp3', 'cats.mp3']]) {
    test(`a failed ${lost.join(' and ')}: the chew stays visual, the street stays quiet, no synthesized creature`, async ({ browser }, info) => {
      // the reference: everything loads
      const okCtx = await browser.newContext()
      const ok = await okCtx.newPage()
      await open(ok)
      const okShot = await frameAt(ok, 1990)
      const okBed = await render(ok, CHEW.to, [])
      const okMix = await render(ok, CHEW.to)
      await okCtx.close()

      const context: BrowserContext = await browser.newContext()
      for (const f of lost) await context.route(`**/${f}*`, (r) => r.abort('failed'))
      const page = await context.newPage()
      await open(page)
      // 1990 ms: the first phrase's first peak; the jaw comes from the plan, not the decoded buffer
      const shot = await frameAt(page, 1990)
      const mix = await render(page, CHEW.to)
      const bed = await render(page, CHEW.to, [])
      const a = await banks(page)
      expect(a.phrases.state, 'phrases.mp3 failed').toBe('failed')
      if (lost.includes('cats.mp3')) expect(a.samples.state).toBe('failed')
      else expect(a.samples.state).toBe('ready')
      await seek(page, 6300)
      const ev = await page.evaluate(() => (window as W).__catbeef!.events().map((e) => e.type))
      expect(ev, 'the round runs: chew and tell').toEqual(expect.arrayContaining(['chewStart', 'tellStart', 'struck']))
      const fd = await frameDiff(page, shot, okShot)
      expect(fd.w, 'a frame was read back').toBeGreaterThan(100)
      expect(fd.changed, "Cash's mouth at the phrase peak: the same frame as with the recording").toBeLessThan(0.002)
      // the chew, rendered whole: only the street, as quiet as it is with the recordings
      const chew = rmsDb(mix, bed, CHEW.from, CHEW.to)
      const quiet = rmsDb(bed, null, CHEW.from, CHEW.to)
      const okQuiet = rmsDb(okBed, null, CHEW.from, CHEW.to)
      const okChew = rmsDb(okMix, okBed, CHEW.from, CHEW.to)
      if (lost.includes('cats.mp3')) expect(chew, 'nothing over the street in the chew').toBeLessThan(-90)
      else expect(chew, "Mango's taunt only (his voice is in cats.mp3)").toBeLessThan(okChew - 3)
      expect(Math.abs(quiet - okQuiet), 'the street bed as before').toBeLessThan(0.05)
      expect(quiet, 'and quiet').toBeLessThan(-20)
      const log = (await debugLog(page)).filter((l) => l.ctx === 'offline' && CREATURES.includes(l.cue))
      expect(log.filter((l) => l.src === 'synth'), 'no synthesized creature').toEqual([])
      const phrases = log.filter((l) => l.cue === 'cashPhrase')
      expect(phrases.length, "Cash's phrases still asked for").toBeGreaterThan(0)
      for (const p of phrases) expect([p.src, p.skipped]).toEqual(['silent', 'phrases'])
      await info.attach(`failed-${lost.length}.json`, { body: JSON.stringify({ lost, frameDiff: fd, chewOverBedDb: chew, okChewOverBedDb: okChew, bedDb: quiet, okBedDb: okQuiet, states: [a.samples.state, a.phrases.state], log }, null, 1), contentType: 'application/json' })
      await context.close()
    })
  }

  test('live in real time against the offline render of the same round: the same voices, takes and times; muted, the director calls the same', async ({ browser }, info) => {
    const context = await browser.newContext()
    const page = await context.newPage()
    await open(page)
    // a key the game does not use: a trusted gesture that unlocks the live context (app.ts keydown)
    await page.keyboard.press('KeyQ')
    await page.waitForFunction(() => {
      const a = (window as W).__catbeef!.info().audio
      return a.state === 'running' && a.phrases.state === 'ready' && a.samples.state === 'ready'
    }, null, { timeout: 30_000 })
    await page.evaluate(() => (window as W).__catbeefAudioDebug?.clear())
    // the sim at the wall clock's pace, 50 ms at a time, to 9.8 s (three chews, two strikes, Mango's taunts);
    // muted over the first strike (3.0-4.0 s): a muted live engine skips its one-shots, the director still calls them
    const MUTE = [3000, 4000] as const
    const END = 9800
    const t0 = Date.now()
    for (let t = 50; t <= END; t += 50) {
      const wait = t0 + t - Date.now()
      if (wait > 0) await page.waitForTimeout(wait)
      await page.evaluate((ms) => (window as W).__catbeef!.seek(ms), t)
      if (t === MUTE[0] || t === MUTE[1]) await page.keyboard.press('KeyM')
    }
    expect((await banks(page)).muted, 'unmuted again').toBe(false)
    const live = (await debugLog(page)).filter((l) => l.ctx === 'live' && l.cue !== 'ambience')
    const calls = await page.evaluate(() => (window as unknown as { __catbeef: { audioCalls(): Array<{ m: string; cue?: string; at: number }> } }).__catbeef.audioCalls())
    const mix = await render(page, END)
    const off = (await debugLog(page)).filter((l) => l.ctx === 'offline' && l.cue !== 'ambience' && l.at < END - 100)
    const inMute = (l: { at: number }): boolean => l.at >= MUTE[0] - 60 && l.at <= MUTE[1] + 60
    const key = (l: Log): string => `${l.cue} at ${Math.round(l.at)}`
    const liveBy = new Map(live.map((l) => [key(l), l]))
    const rows = off.filter((l) => !inMute(l)).map((o) => {
      const l = liveBy.get(key(o))
      return { cue: o.cue, at: Math.round(o.at), offline: o.skipped ?? o.src, live: l ? (l.skipped ?? l.src) : 'missing', offTake: o.take, take: l?.take ?? null, offRate: o.rate, rate: l?.rate ?? null, dStartMs: l ? Math.round((l.start - o.start) * 10) / 10 : null, smacks: [o.smacks, l?.smacks ?? null] }
    })
    const rotated = rows.filter((r) => r.take !== r.offTake).map((r) => `${r.cue} ${r.at}: live ${r.take}, offline ${r.offTake}`)
    const muted = { rotated, called: calls.filter((c) => c.m === 'play' && inMute(c)).map((c) => `${c.cue} ${Math.round(c.at)}`), live: live.filter(inMute).map(key), offline: off.filter(inMute).map(key) }
    await info.attach('parity.json', { body: JSON.stringify({ rows, muted }, null, 1), contentType: 'application/json' })
    expect(rows.length, "the round's voices outside the mute").toBeGreaterThan(8)
    expect(rows.filter((r) => r.cue === 'cashPhrase').length).toBeGreaterThanOrEqual(3)
    for (const r of rows) {
      expect(r.live, `${r.cue} at ${r.at}: offline ${r.offline}, live ${r.live}`).toBe(r.offline)
      // a muted live engine skips its one-shots, so the bank's "not the same take twice" memory (synth/sampled.ts
      // pickClip, per context) has not moved on: after the mute a rotating take can differ. Cash's phrases are
      // the director's plan: always the same.
      if (r.at < MUTE[0] || r.cue === 'cashPhrase') expect(r.take, `${r.cue} at ${r.at}: take`).toBe(r.offTake)
      else expect(typeof r.take === typeof r.offTake, `${r.cue} at ${r.at}: a take both ways`).toBe(true)
      expect(r.rate).toBe(r.offRate)
      expect(r.smacks[1]).toBe(r.smacks[0])
      expect(Math.abs(r.dStartMs ?? 0), `${r.cue} at ${r.at}: start live - offline (ms)`).toBeLessThan(40)
    }
    expect(live.filter((l) => !inMute(l) && l.at < END - 100).length, 'nothing live the offline render lacks').toBe(rows.length)
    expect(muted.called.length, 'the director called the strike while muted').toBeGreaterThan(2)
    expect(muted.offline.length, 'and the offline render plays it').toBeGreaterThan(2)
    expect(muted.live, 'the muted live engine started none of its one-shots').toEqual([])
    expect(rmsDb(mix, null, CHEW.from, CHEW.to), 'the offline render is never muted').toBeGreaterThan(-40)
    await context.close()
  })

  /**
   * A capture round to its result, then the instant replay through the Replay plate, stepped to its end (50 ms of
   * the page's clock a step). `watchMs`: the result plays on this long after the round end before Replay is tapped
   * (the loss gag's cut back to Cash). Cash's phrase calls of the round and of the replay, every call of the round,
   * the round end, the replay's first sim time, and the live engine's log.
   */
  async function replayed(page: Page, plan: string, seed: number, watchMs = 0): Promise<{ round: Call[]; replay: Call[]; calls: Call[]; endT: number; show: number; log: Log[] }> {
    await page.goto(`/?capture=1&plan=${plan}&seed=${seed}&audiodebug=1`)
    await page.waitForFunction(() => (window as W).__catbeef?.ready === true, null, { timeout: 60_000 })
    await page.keyboard.press('KeyQ')
    await page.waitForFunction(() => {
      const a = (window as W).__catbeef!.info().audio
      return a.state === 'running' && a.phrases.state === 'ready'
    }, null, { timeout: 30_000 })
    for (let t = 500; !(await page.locator('.cbh-replay.is-on').count()); t += 500) {
      expect(t, 'the result shows its Replay plate').toBeLessThan(30_000)
      await page.evaluate((ms) => (window as W).__catbeef!.seek(ms), t)
    }
    const end = (await page.evaluate(() => (window as W).__catbeef!.events())).find((e) => e.type === 'roundEnd')!
    for (let t = (await page.evaluate(() => (window as W).__catbeef!.now())) + 50; t <= end.t + watchMs; t += 50) await page.evaluate((ms) => (window as W).__catbeef!.seek(ms), t)
    await expect(page.locator('.cbh-replay.is-on'), 'the Replay plate is still up').toHaveCount(1)
    const calls = await page.evaluate(() => (window as W).__catbeef!.audioCalls())
    await page.locator('.cbh-replay').click()
    await expect.poll(() => page.evaluate(() => (window as W).__catbeef!.mode()), { message: 'Replay starts the instant replay' }).toBe('replay')
    const t0 = await page.evaluate(() => (window as W).__catbeef!.now())
    for (let k = 1; (await page.evaluate(() => (window as W).__catbeef!.mode())) === 'replay'; k++) {
      expect(k, 'the replay runs its course').toBeLessThan(400)
      await page.evaluate((ms) => (window as W).__catbeef!.seek(ms), t0 + 50 * k)
    }
    const phrase = (c: Call): boolean => c.m === 'play' && c.cue === 'cashPhrase'
    const after = await page.evaluate((n) => (window as W).__catbeef!.audioCalls().slice(n), calls.length)
    return { round: calls.filter(phrase), replay: after.filter(phrase), calls, endT: end.t, show: end.t - flow.replayLeadMs, log: (await debugLog(page)).filter((l) => l.ctx === 'live' && l.cue === 'cashPhrase') }
  }

  test("the instant replay: Cash's phrases at its slow motion, the take the fast-forward lands in joined where it has got to", async ({ browser }) => {
    const context = await browser.newContext()
    const page = await context.newPage()
    // whiff, seed 7: the replay starts 2600 ms before the KO, 86 ms into Cash's second phrase
    const w = await replayed(page, 'whiff', 7)
    const inside = w.round.find((c) => c.at < w.show && c.at + c.params!.durMs! - PHRASE_TIMING.joinMinMs > w.show)
    expect(inside, `a phrase of the round spans the replay's start (${Math.round(w.show)} ms)`).toBeTruthy()
    expect(w.replay.length, "the replay's phrase calls").toBe(1)
    const j = w.replay[0]!
    expect([j.params!.take, j.params!.durMs, j.params!.rate], 'the same take, as planned, at the replay speed').toEqual([inside!.params!.take, inside!.params!.durMs, flow.replaySpeed])
    expect(j.at - w.show, "joined on the replay's first frame").toBeGreaterThanOrEqual(0)
    expect(j.at - w.show).toBeLessThan(40)
    expect(j.params!.fromMs!, 'from where the take has got to').toBeCloseTo(j.at - inside!.at, 6)
    expect(w.log.filter((l) => Math.abs(l.at - j.at) < 1e-6).map((l) => [l.src, l.take, l.rate]), 'the live engine plays the recording, slowed').toEqual([['recorded', PHRASES.takes[j.params!.take!]!.id, flow.replaySpeed]])
    // loss, seed 7, Replay tapped once the result has cut back to Cash (src/game/ending.ts loss): the replay starts
    // between phrases. Under the deli bag Cash is silent (the bag's bites and Mango's grumbles are what sound); his
    // gloat is one whole phrase from just before the cut back (a sound bridge, gloatAtMs - 200), past the replay's
    // tail. The replay plays the round's phrases inside its span at their own times, slowed, from their onsets.
    const G = ending.lossGag
    const l = await replayed(page, 'loss', 7, G.gloatAtMs)
    expect(l.round.some((c) => c.at < l.show && c.at + c.params!.durMs! > l.show), 'no phrase spans this replay start').toBe(false)
    const ahead = l.round.filter((c) => c.at > l.show)
    expect(ahead.length, "the round's phrases after the replay start (the last chew, the gloat)").toBe(2)
    const gloat = ahead[1]!
    expect(gloat.at - l.endT, 'the gloat starts at most 200 ms before the cut back').toBeGreaterThanOrEqual(G.gloatAtMs - 200)
    expect(gloat.at - l.endT, 'and before it').toBeLessThan(G.gloatAtMs)
    expect(gloat.at + gloat.params!.durMs! - l.endT, 'one whole phrase sounding on into the shot of Cash').toBeGreaterThan(G.gloatAtMs + 1000)
    expect(l.calls.filter((c) => c.m === 'play' && (c.cue === 'cashPhrase' || c.cue === 'lawu') && c.at > l.endT && c.at < gloat.at).map((c) => `${c.cue} ${Math.round(c.at - l.endT)}`), "nothing of Cash's voice under the bag").toEqual([])
    expect(l.calls.filter((c) => c.m === 'play' && c.cue === 'smack' && c.at > l.endT && c.at < gloat.at).length, "the bag's bites").toBe(G.chews)
    const inSpan = ahead.filter((c) => c.at < l.endT + flow.replayTailMs)
    expect(inSpan.length, "the last chew inside the replay's span; the gloat past its tail").toBe(1)
    expect(l.replay.map((c) => [c.at, c.params!.take, c.params!.durMs, c.params!.rate, c.params!.fromMs]), 'each at its own time, slowed, from its onset').toEqual(inSpan.map((c) => [c.at, c.params!.take, c.params!.durMs, flow.replaySpeed, undefined]))
    expect(l.round.every((c) => c.params!.rate === undefined && c.params!.fromMs === undefined), 'in play: native speed, from the onset').toBe(true)
    await context.close()
  })
})
