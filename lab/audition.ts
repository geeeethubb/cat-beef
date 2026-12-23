// Blind A/B/C audition of Cash's chew voice (dev server only: lab/ is not in the production build). Reads the clips
// tools/abc-audition.mjs rendered into captures/v2sound/abc/ (git-ignored) and plays them under shuffled letters.
// The clips have opaque names and abc.json says only which kind each is, so nothing the page loads before the reveal
// (its network log included) tells the versions apart; Reveal fetches key.json. The picks are kept in this tab only;
// nothing is recorded or sent.

interface Clip {
  kind: 'voice' | 'mix'
  file: string
}
interface Keyed extends Clip {
  version: 'A' | 'B' | 'C'
  lufs: number
  gainDb: number
}
interface Manifest {
  plan: string
  seed: number
  toMs: number
  made: string
  chews?: Array<{ from: number; to: number }>
  clips: Clip[]
}

const DIR = '/captures/v2sound/abc/'
const LETTERS = ['X', 'Y', 'Z'] as const
const $ = <T extends HTMLElement>(sel: string): T => document.querySelector(sel) as T

/** Each kind's own shuffle of its clips (files): knowing a letter in one says nothing about the other. */
const order: Record<Clip['kind'], string[]> = { voice: [], mix: [] }
let manifest: Manifest | null = null
const picks: Partial<Record<Clip['kind'], string>> = {}
let current: HTMLAudioElement | null = null
let queue: Array<() => void> = []

function shuffle(): void {
  for (const kind of ['voice', 'mix'] as const) {
    const v = (manifest?.clips ?? []).filter((c) => c.kind === kind).map((c) => c.file)
    for (let i = v.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[v[i], v[j]] = [v[j]!, v[i]!]
    }
    order[kind] = v
  }
  for (const k of Object.keys(picks)) delete picks[k as Clip['kind']]
  $('#answer').classList.add('hidden')
  document.querySelectorAll('button.pick').forEach((b) => b.classList.remove('on'))
}

function stop(): void {
  queue = []
  if (current) {
    current.pause()
    current = null
  }
  document.querySelectorAll('button.play').forEach((b) => b.classList.remove('on'))
}

/** The excerpt: the whole round or one chew (with 300 ms either side). */
function span(m: Manifest): { from: number; to: number } {
  const v = ($('#excerpt') as HTMLSelectElement).value
  if (v === 'all' || !m.chews) return { from: 0, to: m.toMs / 1000 }
  const c = m.chews[Number(v)]!
  return { from: Math.max(0, c.from - 300) / 1000, to: Math.min(m.toMs, c.to + 300) / 1000 }
}

function play(m: Manifest, kind: Clip['kind'], letter: number, done?: () => void): void {
  stop()
  const file = order[kind][letter]
  if (!file) return
  const a = new Audio(DIR + file)
  const { from, to } = span(m)
  const btn = document.querySelector(`button.play[data-kind="${kind}"][data-i="${letter}"]`)
  btn?.classList.add('on')
  a.currentTime = from
  current = a
  const end = (): void => {
    if (current !== a) return
    a.pause()
    current = null
    btn?.classList.remove('on')
    done?.()
  }
  a.ontimeupdate = () => {
    if (a.currentTime >= to) end()
  }
  a.onended = end
  a.play().catch(() => end())
}

function playAll(m: Manifest, kind: Clip['kind']): void {
  stop()
  const steps = LETTERS.map((_, i) => () => play(m, kind, i, () => setTimeout(() => queue.shift()?.(), 700)))
  queue = steps.slice(1)
  steps[0]!()
}

async function reveal(): Promise<void> {
  let key: Keyed[]
  try {
    const r = await fetch(DIR + 'key.json', { cache: 'no-store' })
    if (!r.ok) throw new Error(String(r.status))
    key = ((await r.json()) as { clips: Keyed[] }).clips
  } catch {
    $('#table').innerHTML = '<tr><td>No key.json next to the clips: run tools/abc-audition.mjs again.</td></tr>'
    $('#answer').classList.remove('hidden')
    return
  }
  const rows = (['voice', 'mix'] as const).flatMap((kind) =>
    LETTERS.map((L, i) => {
      const c = key.find((x) => x.file === order[kind][i])
      if (!c) return `<tr><td>${kind}</td><td>${L}</td><td colspan="4">not in key.json</td></tr>`
      const picked = picks[kind] === L ? 'your pick' : ''
      return `<tr><td>${kind}</td><td>${L}</td><td><b>${c.version}</b></td><td>${c.lufs.toFixed(1)} LUFS</td><td>${c.gainDb.toFixed(1)} dB</td><td>${picked}</td></tr>`
    }),
  )
  $('#table').innerHTML = `<tr><th>Kind</th><th>Letter</th><th>Version</th><th>Integrated</th><th>Matched by</th><th></th></tr>${rows.join('')}`
  $('#answer').classList.remove('hidden')
}

async function main(): Promise<void> {
  let m: Manifest
  try {
    const r = await fetch(DIR + 'abc.json', { cache: 'no-store' })
    if (!r.ok) throw new Error(String(r.status))
    m = (await r.json()) as Manifest
    manifest = m
  } catch {
    const e = $('#err')
    e.classList.remove('hidden')
    e.innerHTML = 'No clips yet. With the dev server up (<code>npx vite</code>), run <code>node tools/abc-audition.mjs --base http://localhost:5173</code> and reload.'
    return
  }
  $('#round').textContent = `Round: plan ${m.plan}, seed ${m.seed}, ${(m.toMs / 1000).toFixed(1)} s, rendered ${new Date(m.made).toLocaleString()}.`
  const sel = $('#excerpt') as HTMLSelectElement
  sel.innerHTML = '<option value="all">The whole round</option>' + (m.chews ?? []).map((c, i) => `<option value="${i}">Chew ${i + 1} (${(c.from / 1000).toFixed(1)}-${(c.to / 1000).toFixed(1)} s)</option>`).join('')
  shuffle()
  for (const kind of ['voice', 'mix'] as const) {
    const row = document.querySelector(`[data-kind="${kind}"].row`)!
    const pickRow = document.querySelector(`[data-pick="${kind}"]`)!
    LETTERS.forEach((L, i) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'play'
      b.dataset.kind = kind
      b.dataset.i = String(i)
      b.textContent = `▶ ${L}`
      b.onclick = () => play(m, kind, i)
      row.appendChild(b)
      const p = document.createElement('button')
      p.type = 'button'
      p.className = 'pick'
      p.textContent = L
      p.onclick = () => {
        picks[kind] = L
        pickRow.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === p))
      }
      pickRow.appendChild(p)
    })
  }
  document.querySelectorAll<HTMLButtonElement>('button.all').forEach((b) => (b.onclick = () => playAll(m, b.dataset.kind as Clip['kind'])))
  $('#stop').onclick = stop
  $('#shuffle').onclick = () => {
    stop()
    shuffle()
  }
  $('#reveal').onclick = () => void reveal()
}

// ── dry take or game voice (V3 pass 3): assets-src/audio/dry_pairs.py writes the pairs into captures/audition/dry/
const DRY = '/captures/audition/dry/'
interface DryPair {
  take: number
  note: string
  clips: [string, string]
}
interface DryKey {
  take: number
  files: { dry: string; game: string }
  lufs: { dry: number; game: number }
  gainDb: { dry: number; game: number }
}
const dryPicks: Record<number, string> = {}

async function dryMain(): Promise<void> {
  let pairs: DryPair[]
  try {
    const r = await fetch(DRY + 'pairs.json', { cache: 'no-store' })
    if (!r.ok) throw new Error(String(r.status))
    pairs = ((await r.json()) as { pairs: DryPair[] }).pairs
  } catch {
    const e = $('#dry-err')
    e.classList.remove('hidden')
    e.innerHTML = 'No pairs yet: run <code>python -E -P assets-src/audio/dry_pairs.py</code> and reload.'
    return
  }
  const table = $('#dry-pairs')
  for (const p of pairs) {
    const order = Math.random() < 0.5 ? p.clips : ([p.clips[1], p.clips[0]] as [string, string])
    const tr = document.createElement('tr')
    tr.innerHTML = `<td>Phrase ${p.take + 1}: ${p.note}</td>`
    order.forEach((file, i) => {
      const L = i ? 'Y' : 'X'
      const td = document.createElement('td')
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'play'
      b.textContent = `▶ ${L}`
      b.onclick = () => {
        stop()
        const a = new Audio(DRY + file)
        current = a
        b.classList.add('on')
        const end = (): void => {
          b.classList.remove('on')
          if (current === a) current = null
        }
        a.onended = end
        a.play().catch(end)
      }
      const k = document.createElement('button')
      k.type = 'button'
      k.className = 'pick'
      k.textContent = `${L} is natural`
      k.dataset.file = file
      k.onclick = () => {
        dryPicks[p.take] = file
        tr.querySelectorAll('button.pick').forEach((x) => x.classList.toggle('on', x === k))
      }
      td.append(b, ' ', k)
      tr.appendChild(td)
    })
    const ans = document.createElement('td')
    ans.className = 'dry-answer'
    ans.dataset.take = String(p.take)
    tr.appendChild(ans)
    table.appendChild(tr)
  }
  $('#dry-reveal').onclick = async () => {
    let key: DryKey[]
    try {
      const r = await fetch(DRY + 'key.json', { cache: 'no-store' })
      if (!r.ok) throw new Error(String(r.status))
      key = ((await r.json()) as { takes: DryKey[] }).takes
    } catch {
      return
    }
    document.querySelectorAll<HTMLElement>('td.dry-answer').forEach((td) => {
      const k = key.find((x) => x.take === Number(td.dataset.take))
      if (!k) return
      const pick = dryPicks[k.take]
      const which = (f: string): string => (f === k.files.dry ? 'dry' : 'game')
      const btn = td.parentElement?.querySelector<HTMLButtonElement>(`button.pick[data-file="${k.files.dry}"]`)
      const L = btn?.textContent?.[0] ?? '?'
      td.textContent = `${L} was dry (${k.lufs.dry.toFixed(1)} LUFS, both matched)${pick ? `; you picked ${which(pick)}` : ''}`
    })
  }
}

void main()
void dryMain()
