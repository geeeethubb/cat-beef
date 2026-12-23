#!/usr/bin/env node
// A/B/C audition of Cash's chew voice (CatBeef-V2/SOUND.md step 2), rendered from the real game offline:
//
//   A  the V1 chain: la/wu syllables cut from the yowls, pitched, glided, a wet gum smack on each beat (?chew=A)
//   B  one whole recorded yowl per chew at its native speed, no smack or other synthetic mouth sound (?chew=B, the game's default)
//   C  two different whole yowls per chew a breath apart (?chew=C)
//
// The same round (plan and seed) is played in capture mode three times and rendered through the game's own engine and
// mix: the full mix (__catbeef.renderAudio, street bed included) and Cash's voice alone (the round's own audio calls for
// his voice and the tell that chokes it, replayed offline in the lab page with no street bed). Every clip is then
// measured with ffmpeg's EBU R128 filter and attenuated to the quietest clip's integrated loudness of its kind, so no
// version wins by being louder.
// The clips, a loudness table and the manifest lab/audition.html reads are written to captures/v2sound/abc/
// (git-ignored; nothing here is committed). The clips get opaque random names (clip-<hex>.wav) and abc.json lists
// them in a shuffled order with no version or gain, so neither the page nor its network log can unblind them; the
// answer is in key.json, which the page fetches only when Reveal is pressed. The raw renders, the calls and the
// debug logs go to the work/ folder under it.
//
//   npx vite --port 5173            (the dev server; lab/audition.html is served by it only)
//   node tools/abc-audition.mjs [--base http://localhost:5173] [--plan loss] [--seed 7] [--to 17000]
//   then open http://localhost:5173/lab/audition.html
import { chromium } from '@playwright/test'
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true'])
    return acc
  }, []),
)
const base = args.base ?? 'http://localhost:5173'
const plan = args.plan ?? 'loss'
const seed = Number(args.seed ?? 7)
const to = Number(args.to ?? 17000)
const out = args.out ?? 'captures/v2sound/abc'
const work = join(out, 'work')
mkdirSync(work, { recursive: true })
// the last run's clips (and any named by their version) would give the answer away
for (const f of readdirSync(out)) if (/\.wav$/.test(f)) rmSync(join(out, f))

/** Cash's chew voice in each version (the isolated render keeps only these cues). */
const VOICE = { A: ['lawu'], B: ['cashPhrase'], C: ['cashPhrase'] }
const browser = await chromium.launch({ channel: args.browser ?? 'msedge', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--use-angle=d3d11'] })
// the voice alone renders in the lab page: the engine and mix with no street bed
const lab = await browser.newPage()
await lab.goto(`${base}/lab/audio.html`)
await lab.waitForTimeout(1500)
const clips = []
/** The round's chews (sim ms; the same in every version: the chew mode changes only Cash's voice and jaw). */
let chews = []
for (const v of ['A', 'B', 'C']) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await page.goto(`${base}/?capture=1&plan=${plan}&seed=${seed}&chew=${v}&audiodebug=1`)
  await page.waitForFunction(() => window.__catbeef?.ready === true, null, { timeout: 60000 })
  for (let t = 0; t <= to; t += 500) await page.evaluate((ms) => window.__catbeef.seek(ms), t)
  // Cash's voice: its plays, their stops and the tells (they choke it), as the director called them
  const calls = await page.evaluate(() => window.__catbeef.audioCalls())
  const ids = new Set(calls.filter((c) => c.m === 'play' && VOICE[v].includes(c.cue)).map((c) => c.id))
  const voiceCalls = calls.filter((c) => (c.m === 'play' && ids.has(c.id)) || (c.m === 'stop' && ids.has(c.id)) || c.m === 'tell' || c.m === 'stopAll')
  writeFileSync(join(work, `calls-${plan}-s${seed}-${v}.json`), JSON.stringify(voiceCalls, null, 1))
  const voiceB64 = await lab.evaluate(async ([ms, log]) => {
    const off = await import('/src/audio/offline.ts')
    const rec = await import('/src/audio/record.ts')
    const r = await off.renderScript(ms, (e) => rec.replayCalls(e, log, 0), { limiter: true })
    const bytes = off.encodeWav(r.buffer)
    let bin = ''
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return btoa(bin)
  }, [to, voiceCalls])
  const mixB64 = await page.evaluate(async ([a, b]) => window.__catbeef.renderAudio(a, b), [0, to])
  for (const [kind, b64] of [['voice', voiceB64], ['mix', mixB64]]) {
    const raw = join(work, `raw-${plan}-s${seed}-${v}-${kind}.wav`)
    writeFileSync(raw, Buffer.from(b64, 'base64'))
    clips.push({ version: v, kind, raw })
  }
  if (v === 'B') {
    const ev = await page.evaluate(() => window.__catbeef.events())
    const ends = ev.filter((e) => e.type === 'tellStart' || e.type === 'bap' || e.type === 'roundEnd').map((e) => e.t)
    chews = ev.filter((e) => e.type === 'chewStart' || e.type === 'chewResume').map((e) => ({ from: e.t, to: Math.min(e.t + e.durationMs, ...ends.filter((t) => t > e.t)) }))
  }
  const debug = await page.evaluate(() => (window.__catbeefAudioDebug?.log ?? []).filter((l) => l.ctx === 'offline'))
  const voice = debug.filter((l) => VOICE[v].includes(l.cue) && !l.skipped)
  writeFileSync(join(work, `debug-${plan}-s${seed}-${v}.json`), JSON.stringify(debug, null, 1))
  clips.filter((c) => c.version === v).forEach((c) => (c.voices = voice.length))
  await page.close()
}
await lab.close()
await browser.close()

/** EBU R128 integrated loudness (LUFS), loudness range and true-peak-ish sample peak, from ffmpeg. */
function r128(file) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128=peak=sample', '-f', 'null', '-'], { encoding: 'utf8' })
  const s = r.stderr.slice(r.stderr.lastIndexOf('Summary:'))
  const num = (re) => Number((s.match(re) ?? [])[1])
  return { I: num(/I:\s+(-?[\d.]+) LUFS/), LRA: num(/LRA:\s+(-?[\d.]+) LU/), peak: num(/Peak:\s+(-?[\d.]+) dBFS/) }
}
for (const c of clips) c.before = r128(c.raw)
const rows = []
for (const kind of ['voice', 'mix']) {
  const set = clips.filter((c) => c.kind === kind)
  // match to the quietest: every clip is turned down, none up
  const target = Math.min(...set.map((c) => c.before.I))
  for (const c of set) {
    c.gainDb = target - c.before.I
    c.file = `clip-${randomBytes(6).toString('hex')}.wav`
    spawnSync('ffmpeg', ['-hide_banner', '-v', 'error', '-y', '-i', c.raw, '-af', `volume=${c.gainDb.toFixed(2)}dB`, '-c:a', 'pcm_s16le', join(out, c.file)])
    c.after = r128(join(out, c.file))
    rows.push(`| ${c.version} | ${kind} | ${c.before.I.toFixed(1)} | ${c.gainDb.toFixed(1)} | ${c.after.I.toFixed(1)} | ${c.after.LRA.toFixed(1)} | ${c.after.peak.toFixed(1)} | ${c.voices} |`)
  }
}
const table = [
  `Round: plan=${plan} seed=${seed}, 0-${to} ms, rendered offline through the game's engine and mix (limiter on). Voice: Cash's chew voice alone (no street bed); mix: the whole round with the street.`,
  'Loudness: ffmpeg ebur128 (EBU R128 integrated, LRA, sample peak). Each kind matched to its quietest clip (turned down only).',
  '',
  '| Version | Kind | Integrated before (LUFS) | Gain (dB) | Integrated after (LUFS) | LRA (LU) | Peak after (dBFS) | Cash voice plays |',
  '|---|---|---|---|---|---|---|---|',
  ...rows,
].join('\n')
writeFileSync(join(work, 'loudness.md'), table + '\n')
// what the page may know before the reveal: the round and the clips (kind and opaque file), in a random order
const blind = clips.map((c) => ({ kind: c.kind, file: c.file, r: randomBytes(4).readUInt32LE(0) })).sort((a, b) => a.r - b.r)
writeFileSync(join(out, 'abc.json'), JSON.stringify({ plan, seed, toMs: to, made: new Date().toISOString(), chews, clips: blind.map(({ kind, file }) => ({ kind, file })) }, null, 1))
// the answer, fetched on Reveal
writeFileSync(join(out, 'key.json'), JSON.stringify({ clips: clips.map((c) => ({ file: c.file, version: c.version, kind: c.kind, lufs: c.after.I, gainDb: c.gainDb })) }, null, 1))
console.log(table)
