#!/usr/bin/env node
// Validates the stepper's clock and touch path against the game's own logs. This script reads game state
// (window.__catbeef) to check timing; player sessions never get that (stepper.mjs hands out pictures only).
//
//   node tools/stepplay/validate.mjs --url http://127.0.0.1:4811/ --out captures/stepplay/validate
//
// Checks: Event.timeStamp of a trusted touch equals the paused fake performance.now(); a /press DUCK at a known game
// time is logged by __catbeef.presses() at that time (within one 60 Hz frame); the press is judged by the round
// (a perfect duck in the lesson and in the first real warning); frames / 30 matches the game seconds played.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { Session, parseArgs } from './stepper.mjs'

const a = parseArgs(process.argv.slice(2))
const s = new Session({ url: a.url, out: a.out ?? 'captures/stepplay/validate', seed: a.seed ?? 11, viewport: a.viewport, dpr: a.dpr })
const checks = []
const check = (name, pass, evidence) => {
  checks.push({ name, pass: !!pass, evidence })
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}: ${JSON.stringify(evidence)}`)
}
const read = () =>
  s.page.evaluate(() => {
    const cb = window.__catbeef
    const st = cb.state()
    return { simNow: cb.now(), perfNow: performance.now(), phase: st.phase, lesson: st.lesson, presses: cb.presses(), mode: cb.mode() }
  })
/** sim time = session ms + offset (constant while the game is not paused). */
const offset = async () => {
  const r = await read()
  return r.simNow - (r.perfNow - s.perf0)
}
/** Validation only: advance in 1-frame steps until the round's phase is `phase`. */
async function until(phase, maxMs = 15000) {
  const end = s.nowMs + maxMs
  while (s.nowMs < end) {
    const r = await read()
    if (r.phase === phase) return r
    await s.advance(16)
  }
  throw new Error(`phase ${phase} never came`)
}

const meta = await s.start()
check('fake clock patches Event.timeStamp', meta.tsPatch === 'clock' || meta.tsPatch === 'stepplay', { tsPatch: meta.tsPatch })
check('title reached after the pause', meta.settledMs < 8000, { settledMs: meta.settledMs })

// the title tap (on a fresh device it is also the lesson's playful bap)
const tap = await s.tapText({ text: 'Tap to fight' })
const c0 = await offset()
let r = await read()
const firstPress = r.presses[0]
check('title tap starts the fight', r.mode === 'fight', { mode: r.mode, tap })
check('the title tap is logged as the playful BAP at its game time', firstPress && firstPress.kind === 'bap' && Math.abs(firstPress.t - (tap.gameMs + c0)) <= 1000 / 60, { press: firstPress, expected: tap.gameMs + c0 })

// lesson: wait for the held warning, then DUCK at a known time
await until('lessonDuck')
await s.advance(250)
const c1 = await offset()
const duckAt = s.nowMs
const p1 = await s.press({ pad: 'duck', hold: 60 })
r = await read()
const lp = r.presses[r.presses.length - 1]
const down = (await s.page.evaluate(() => window.__stepplay.inputs.filter((i) => i.type === 'pointerdown'))).at(-1)
check('pointerdown is a trusted touch', down && down.trusted && down.pointerType === 'touch', down)
check('pointerdown timeStamp == fake performance.now() at the press', down && Math.abs(down.ts - (s.perf0 + duckAt)) < 0.001, { ts: down?.ts, expected: s.perf0 + duckAt })
check('lesson DUCK logged at its game time (within one frame)', lp && lp.kind === 'duck' && Math.abs(lp.t - (duckAt + c1)) <= 1000 / 60, { logged: lp, expected: duckAt + c1, errorMs: lp ? lp.t - (duckAt + c1) : null, press: p1 })
const ev1 = await s.page.evaluate((t) => window.__catbeef.events().filter((e) => e.t >= t - 1 && (e.type === 'dodge' || e.type === 'reply')), lp.t)
check('the lesson DUCK is a dodge at that time', ev1.some((e) => e.type === 'dodge' && Math.abs(e.t - lp.t) < 0.5), ev1.slice(0, 3))

// the held reply: BAP
await s.advance(200)
const c2 = await offset()
const bapAt = s.nowMs
await s.press({ pad: 'bap', hold: 60 })
r = await read()
const lb = r.presses[r.presses.length - 1]
check('lesson BAP logged at its game time', lb && lb.kind === 'bap' && Math.abs(lb.t - (bapAt + c2)) <= 1000 / 60, { logged: lb, expected: bapAt + c2 })

// the real round: the first warning, DUCK 300 ms into it
await until('warning', 20000)
const w = await s.page.evaluate(() => window.__catbeef.events().filter((e) => e.type === 'tellStart').at(-1))
await s.advance(300)
const c3 = await offset()
const duck2 = s.nowMs
await s.press({ pad: 'duck', hold: 60 })
r = await read()
const rd = r.presses[r.presses.length - 1]
const ev2 = await s.page.evaluate((t) => window.__catbeef.events().filter((e) => Math.abs(e.t - t) < 1 && e.type === 'dodge'), rd.t)
check('first real warning: DUCK logged at its game time', rd && rd.kind === 'duck' && Math.abs(rd.t - (duck2 + c3)) <= 1000 / 60, { logged: rd, expected: duck2 + c3, warningStart: w?.t, intoWarningMs: rd && w ? rd.t - w.t : null })
check('first real warning: the DUCK is a perfect duck (dodge event at the press time)', ev2.length > 0, ev2)

// a few steps of play to make the recording longer, then the frame count against the game time
for (let i = 0; i < 5; i++) await s.step({ ms: 400 })
const frames = s.frameK
const expectFrames = Math.floor((s.nowMs * 30) / 1000) + 1
check('recorded frames / 30 == game seconds played', frames === expectFrames, { frames, gameMs: s.nowMs, framesOver30: frames / 30, gameSeconds: s.nowMs / 1000 })
const fin = await s.finish()
const probe = spawnSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_frames,r_frame_rate,duration', '-of', 'json', fin.video], { encoding: 'utf8' })
let pr = null
try {
  pr = JSON.parse(probe.stdout).streams[0]
} catch {
  pr = { error: probe.stderr }
}
check('match.mp4 has every frame at 30 fps', pr && Number(pr.nb_read_frames) === frames && pr.r_frame_rate === '30/1', { ...pr, frames })
writeFileSync(join(s.out, 'report.json'), JSON.stringify({ checks, meta, finish: fin, at: new Date().toISOString() }, null, 2))
const failed = checks.filter((c) => !c.pass).length
console.log(`${checks.length - failed}/${checks.length} checks passed; report ${join(s.out, 'report.json')}`)
process.exit(failed ? 1 : 0)
