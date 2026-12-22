// Balance table: win rate and round length per player model over many seeds (src/sim/players.ts).
//   node tools/balance.ts [--seeds 1000] [--json out.json] [--label name]
// Every model plays the same seeds at 60 Hz through simulate(); the round's own rules decide everything.
import { writeFileSync } from 'node:fs'
import { round as tuning } from '../src/tuning.ts'
import { ALWAYS_BAP, Chaos, GROWLER, HONEST, Human, Masher, NEVER_ATTACK, SKILLED } from '../src/sim/players.ts'
import { simulate } from '../src/sim/simulate.ts'
import type { Player } from '../src/sim/simulate.ts'

const arg = (k: string, d: string): string => {
  const i = process.argv.indexOf(`--${k}`)
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1]! : d
}
const SEEDS = Number(arg('seeds', '1000'))
const label = arg('label', 'now')

const MODELS: Record<string, (seed: number) => Player> = {
  skilled: (s) => new Human(SKILLED, s),
  honest: (s) => new Human(HONEST, s),
  growler: (s) => new Human(GROWLER, s),
  'never-attack': (s) => new Human(NEVER_ATTACK, s),
  'always-bap': (s) => new Human(ALWAYS_BAP, s),
  'masher-260': (s) => new Masher(260, s),
  'masher-600+taps': (s) => new Masher(600, s, [70, 230]),
  'masher-1500+taps': (s) => new Masher(1500, s, [70, 230]),
  chaos: (s) => new Chaos(s),
}

interface Row {
  model: string
  win: number
  loss: number
  tie: number
  ko: number
  meanS: number
  winMeanS: number
}

const rows: Row[] = []
for (const [name, make] of Object.entries(MODELS)) {
  let win = 0
  let loss = 0
  let tie = 0
  let ko = 0
  let len = 0
  let winLen = 0
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { events } = simulate({ seed, stepMs: 1000 / 60, endT: 30000, bot: make(seed) })
    const start = events.find((e) => e.type === 'chewStart')
    const end = events.find((e) => e.type === 'roundEnd')
    if (!end || end.type !== 'roundEnd' || !start) throw new Error(`${name} seed ${seed}: no round end`)
    const ms = end.t - start.t
    len += ms
    if (end.outcome === 'win') {
      win++
      winLen += ms
    } else if (end.outcome === 'loss') loss++
    else tie++
    if (end.reason === 'ko') ko++
  }
  rows.push({ model: name, win: win / SEEDS, loss: loss / SEEDS, tie: tie / SEEDS, ko: ko / SEEDS, meanS: len / SEEDS / 1000, winMeanS: win ? winLen / win / 1000 : NaN })
}

const pct = (x: number): string => `${(100 * x).toFixed(1)}%`
console.log(`balance (${label}): ${SEEDS} seeds per model, 60 Hz, round ${tuning.durationMs / 1000} s`)
console.log('| model | win | loss | tie | KO | mean round (s) | mean win (s) |')
console.log('|---|---:|---:|---:|---:|---:|---:|')
for (const r of rows) console.log(`| ${r.model} | ${pct(r.win)} | ${pct(r.loss)} | ${pct(r.tie)} | ${pct(r.ko)} | ${r.meanS.toFixed(2)} | ${Number.isNaN(r.winMeanS) ? '-' : r.winMeanS.toFixed(2)} |`)
const out = process.argv.indexOf('--json')
if (out >= 0 && process.argv[out + 1]) writeFileSync(process.argv[out + 1]!, JSON.stringify({ label, seeds: SEEDS, rows }, null, 2))
