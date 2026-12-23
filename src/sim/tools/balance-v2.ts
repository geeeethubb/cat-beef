// Beginner duel (V2) balance table: outcome, round length and points by source per player model and round index.
//   node src/sim/tools/balance-v2.ts [--seeds 400] [--rounds 0,2] [--json out.json]
//   node src/sim/tools/balance-v2.ts --blind [--seeds 20] [--rounds 0,2,5]: the blind-rhythm grid (R3-01)
// Every model plays seeds 1..N at 60 Hz through simulate({ controls: 'beginner' }); the round's rules decide.
import { writeFileSync } from 'node:fs'
import { BlindRhythm, V2_MODELS, blindGrid, type Rhythm } from '../players-v2.ts'
import { simulate } from '../simulate.ts'
import { auditBeginner } from '../beginner-sim.ts'

const arg = (k: string, d: string): string => {
  const i = process.argv.indexOf(`--${k}`)
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1]! : d
}
const SEEDS = Number(arg('seeds', '400'))
const ROUNDS = arg('rounds', '0,2').split(',').map(Number)
const only = arg('models', '')

export interface V2Row {
  model: string
  round: number
  seeds: number
  win: number
  tie: number
  loss: number
  ko: number
  medianS: number
  /** Cash's nerve lost per round by source, Mango's per round by swipe. */
  quick: number
  double: number
  big: number
  swipe1: number
  swipe2: number
  bad: number
}

export function measure(model: string, round: number, seeds: number): V2Row {
  const make = V2_MODELS[model]!
  let win = 0
  let tie = 0
  let loss = 0
  let ko = 0
  let quick = 0
  let double = 0
  let big = 0
  let swipe1 = 0
  let swipe2 = 0
  let bad = 0
  const lens: number[] = []
  for (let seed = 1; seed <= seeds; seed++) {
    const { events } = simulate({ controls: 'beginner', seed, stepMs: 1000 / 60, endT: 45000, rematches: round, bot: make(seed) })
    bad += auditBeginner(events).length ? 1 : 0
    const start = events.find((e) => e.type === 'chewStart')
    const end = events.find((e) => e.type === 'roundEnd')
    if (!start || !end || end.type !== 'roundEnd') throw new Error(`${model} r${round} seed ${seed}: no round end`)
    lens.push(end.t - start.t)
    if (end.outcome === 'win') win++
    else if (end.outcome === 'tie') tie++
    else loss++
    if (end.reason === 'ko') ko++
    for (const e of events) {
      if (e.type === 'quickSlap') quick++
      else if (e.type === 'doubleSlap' && !e.lesson) double += 2
      else if (e.type === 'bigSlap') big += 3
      else if (e.type === 'struck') {
        if (e.swipe === 2) swipe2++
        else swipe1++
      }
    }
  }
  lens.sort((a, b) => a - b)
  const pct = (n: number): number => Math.round((1000 * n) / seeds) / 10
  const per = (n: number): number => Math.round((100 * n) / seeds) / 100
  return { model, round, seeds, win: pct(win), tie: pct(tie), loss: pct(loss), ko: pct(ko), medianS: Math.round(lens[Math.floor(lens.length / 2)]! / 100) / 10, quick: per(quick), double: per(double), big: per(big), swipe1: per(swipe1), swipe2: per(swipe2), bad }
}

export interface BlindRow {
  rhythm: Rhythm
  round: number
  seeds: number
  /** Rounds won, and tied with Mango never struck (both counts, of `seeds`). */
  win: number
  tie0: number
}

/** One blind rhythm on seeds 1..N at 60 Hz. */
export function measureBlind(rhythm: Rhythm, round: number, seeds: number): BlindRow {
  let win = 0
  let tie0 = 0
  for (let seed = 1; seed <= seeds; seed++) {
    const { events } = simulate({ controls: 'beginner', seed, stepMs: 1000 / 60, endT: 45000, rematches: round, bot: new BlindRhythm(seed, rhythm) })
    const end = events.find((e) => e.type === 'roundEnd')
    if (!end || end.type !== 'roundEnd') throw new Error(`blind ${JSON.stringify(rhythm)} r${round} seed ${seed}: no round end`)
    if (end.outcome === 'win') win++
    else if (end.outcome === 'tie' && !events.some((e) => e.type === 'struck')) tie0++
  }
  return { rhythm, round, seeds, win, tie0 }
}

/** Summary of a blind grid: mean win and 0-struck tie rates, and how many rhythms beat 10% of either. */
export function blindSummary(rows: readonly BlindRow[]): { configs: number; meanWin: number; meanTie0: number; over10Win: number; over10Tie0: number; worst: BlindRow } {
  const tot = rows.reduce((a, r) => a + r.seeds, 0)
  const worst = rows.reduce((a, r) => (r.win / r.seeds > a.win / a.seeds ? r : a), rows[0]!)
  return {
    configs: rows.length,
    meanWin: (100 * rows.reduce((a, r) => a + r.win, 0)) / tot,
    meanTie0: (100 * rows.reduce((a, r) => a + r.tie0, 0)) / tot,
    over10Win: rows.filter((r) => r.win / r.seeds > 0.1).length,
    over10Tie0: rows.filter((r) => r.tie0 / r.seeds > 0.1).length,
    worst,
  }
}

if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('tools/balance-v2.ts') && process.argv.includes('--blind')) {
  const pers: number[] = []
  for (let p = 600; p <= 2400; p += 150) pers.push(p)
  const seeds = Number(arg('seeds', '20'))
  for (const round of arg('rounds', '0,2,5').split(',').map(Number)) {
    const s = blindSummary(blindGrid(pers).map((r) => measureBlind(r, round, seeds)))
    const w = s.worst.rhythm
    console.log(`round ${round + 1}: ${s.configs} blind rhythms x ${seeds} seeds: mean win ${s.meanWin.toFixed(1)}%, mean 0-struck tie ${s.meanTie0.toFixed(1)}%, rhythms winning >10%: ${s.over10Win}, tying unhit >10%: ${s.over10Tie0}; worst: duck/${w.per} from ${w.off}${w.q ? ` bap+${w.q}` : ''} sd${w.sd} won ${s.worst.win}/${seeds}`)
  }
} else if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('tools/balance-v2.ts')) {
  const rows: V2Row[] = []
  for (const r of ROUNDS) for (const m of Object.keys(V2_MODELS)) if (!only || only.split(',').includes(m)) rows.push(measure(m, r, SEEDS))
  console.log(`| round | model | win % | tie % | loss % | KO % | median round s | Cash -quick | Cash -double | Cash -big | Mango -swipe1 | Mango -swipe2 | audit fails |`)
  console.log(`|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|`)
  for (const x of rows) console.log(`| ${x.round + 1} | ${x.model} | ${x.win} | ${x.tie} | ${x.loss} | ${x.ko} | ${x.medianS} | ${x.quick} | ${x.double} | ${x.big} | ${x.swipe1} | ${x.swipe2} | ${x.bad} |`)
  const out = arg('json', '')
  if (out) writeFileSync(out, JSON.stringify({ seeds: SEEDS, rows }, null, 2))
}
