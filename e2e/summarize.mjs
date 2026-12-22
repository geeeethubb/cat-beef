// Summarise captures/playtest/report.json (written by `npm run e2e`): pass/fail per spec file per project,
// expected failures (known-issues.spec.ts), flaky/unexpected results and the measurement annotations.
// Usage: node e2e/summarize.mjs [path/to/report.json] [--notes]
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const args = process.argv.slice(2)
const notes = args.includes('--notes')
const file = args.find((a) => !a.startsWith('--')) ?? fileURLToPath(new URL('../captures/playtest/report.json', import.meta.url))
const report = JSON.parse(readFileSync(file, 'utf8'))

/** @type {Map<string, Map<string, { pass: number, fail: number, expectedFail: number, skipped: number, flaky: number }>>} */
const table = new Map()
const problems = []
const bootRetries = []
const annotations = []
const projects = new Set()

function walk(suite, fileName) {
  const f = suite.file ?? fileName
  for (const spec of suite.specs ?? []) {
    for (const t of spec.tests) {
      projects.add(t.projectName)
      const byProject = table.get(f) ?? new Map()
      table.set(f, byProject)
      const row = byProject.get(t.projectName) ?? { pass: 0, fail: 0, expectedFail: 0, skipped: 0, flaky: 0 }
      byProject.set(t.projectName, row)
      const last = t.results[t.results.length - 1]
      if (t.status === 'skipped') row.skipped++
      else if (t.status === 'expected' && t.expectedStatus === 'failed') row.expectedFail++
      else if (t.status === 'expected') row.pass++
      else if (t.status === 'flaky') row.flaky++
      else {
        row.fail++
        problems.push(`${t.projectName} ${f} :: ${spec.title}\n    ${(last?.error?.message ?? t.status).split('\n')[0]}`)
      }
      for (const a of last?.annotations ?? []) if (a.type === 'boot retry') bootRetries.push(`${t.projectName} ${f} :: ${spec.title.slice(0, 60)}: ${String(a.description).split('\n')[0]}`)
      for (const a of last?.annotations ?? []) if (a.description) annotations.push(`${t.projectName} ${spec.title.slice(0, 60)} [${a.type}] ${a.description}`)
    }
  }
  for (const s of suite.suites ?? []) walk(s, f)
}
for (const s of report.suites) walk(s, s.file)

const cols = [...projects].sort()
const cell = (r) => (r ? `${r.pass}/${r.pass + r.fail + r.flaky}${r.expectedFail ? ` (+${r.expectedFail} xfail)` : ''}${r.flaky ? ` ${r.flaky} flaky` : ''}` : '-')
console.log(['spec'.padEnd(28), ...cols.map((c) => c.padEnd(20))].join(' '))
for (const [f, byProject] of [...table].sort()) console.log([f.padEnd(28), ...cols.map((c) => cell(byProject.get(c)).padEnd(20))].join(' '))
const st = report.stats ?? {}
console.log(`\nexpected ${st.expected ?? '?'}, unexpected ${st.unexpected ?? '?'}, flaky ${st.flaky ?? '?'}, skipped ${st.skipped ?? '?'}, ${Math.round((st.duration ?? 0) / 1000)} s`)
console.log(`boot retries (page loads that never started, src mid-edit): ${bootRetries.length}`)
for (const b of bootRetries) console.log(`  ${b}`)
if (problems.length) console.log(`\nFAILURES\n  ${problems.join('\n  ')}`)
if (notes) console.log(`\nNOTES\n  ${annotations.join('\n  ')}`)
