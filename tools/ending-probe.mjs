#!/usr/bin/env node
// Ending contact probe (ART.md "Hood contact • P0", the character-contact skill): drives the animation lab to the
// HOOD STOLEN cut (or another ending beat), then at each offset from the cut renders the game camera, a debug side
// view and an unoccluded view (car shell hidden, hood see-through) and measures every cat's lowest skinned vertex per
// contact group against the hood heightfield baked from the real hood_surface mesh, in the car body's frame, and every
// vertex against every mesh of the car shell (windshield, fenders, front, headlights: Ending.shellGap, exact per
// triangle), which the hood field cannot see past its own footprint. The cut frame itself is offset 0.
//
//   node tools/ending-probe.mjs --base http://localhost:5382 --out captures/v2end/before --plan clean --seed 7
//   options: --offsets 0,100,250,500,1200  --pre -2600,-900  --kick 1 (also sample at maximum suspension travel)
//            --views game,side,unoccluded  --w 390 --h 844 --dpr 1.5  --beat sleeper|victory|loss
// Writes <out>/<beat>_<offset>_<view>.png and <out>/clearance.json. Captures stay in captures/ (git-ignored).
import { chromium } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true'])
    return acc
  }, []),
)
const base = args.base ?? 'http://localhost:5382'
const out = resolve(args.out ?? 'captures/v2end/probe')
const plan = args.plan ?? 'clean'
const seed = Number(args.seed ?? 7)
const beat = args.beat ?? 'sleeper'
const offsets = (args.offsets ?? '0,100,250,500,1200').split(',').map(Number)
const pre = (args.pre ?? '').split(',').filter(Boolean).map(Number)
const views = (args.views ?? 'game,side,sideL,unoccluded').split(',')
const w = Number(args.w ?? 390)
const h = Number(args.h ?? 844)
const dpr = Number(args.dpr ?? 1.5)
mkdirSync(out, { recursive: true })

const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--use-angle=d3d11'] })
const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: dpr })
const errors = []
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
page.on('pageerror', (e) => errors.push(String(e)))
async function open() {
  await page.goto(`${base}/lab/anim.html?plan=${plan}&seed=${seed}&sleeper=${args.sleeper ?? 1}&overlay=0&t=0`, { waitUntil: 'load' })
  await page.waitForFunction(() => window.__lab && window.__lab.ready, null, { timeout: 60000 })
  await setup()
}
// set up the probe in the page: heightfield from the real hood mesh, samplers for every cat body
const setup = () => page.evaluate(async () => {
  const lab = window.__lab
  const THREE = lab.THREE
  const hood = await import('/src/render/ending/hood.ts')
  const contact = await import('/src/render/ending/contact.ts')
  const scene = lab.scene
  const hoodMesh = scene.getObjectByName('hood_surface')
  const car = scene.getObjectByName('car_body')
  car.updateWorldMatrix(true, true)
  // bake in the car body's frame: mesh local -> car local
  const toLocal = new THREE.Matrix4().copy(car.matrixWorld).invert().multiply(hoodMesh.matrixWorld)
  const g = hoodMesh.geometry
  const field = hood.bakeHoodField(g.attributes.position.array, g.index ? g.index.array : null, toLocal.elements, 0.01)
  const cats = { mango: lab.cast.mango, cash: lab.cast.cash, sleeper: lab.cast.sleeper }
  const samplers = {}
  for (const [k, a] of Object.entries(cats)) samplers[k] = contact.bodySampler(a.rig.root)
  const toCar = new THREE.Matrix4()
  window.__probe = {
    field,
    extent: hood.hoodExtent(field),
    samplers,
    measure() {
      car.updateWorldMatrix(true, false)
      toCar.copy(car.matrixWorld).invert()
      const res = { carY: car.position.y, bounce: lab.director.bounce?.x ?? null }
      for (const [k, a] of Object.entries(cats)) {
        if (!a.holder.visible) { res[k] = null; continue }
        a.holder.updateWorldMatrix(true, true)
        const gaps = contact.groupGaps(samplers[k], field, toCar, 1)
        const o = {}
        contact.GROUP_NAMES.forEach((n, i) => { if (!Number.isNaN(gaps[i])) o[n] = Math.round(gaps[i] * 10000) / 10000 })
        o._min = Math.round(contact.minGap(gaps) * 10000) / 10000
        o._shell = lab.director.ending.shellGap(a)
        o._stance = a.stance
        o._pos = a.holder.position.toArray().map((v) => Math.round(v * 1000) / 1000)
        res[k] = o
      }
      return res
    },
    cutT: null,
  }
  // debug views
  const cam = lab.camera
  const hidden = ['sedan_body', 'sedan_fender', 'sedan_front', 'sedan_glass', 'hood_shadow', 'sedan_wheels']
  window.__probe.view = (name) => {
    if (name === 'game') { lab.post(null); return }
    lab.post(() => {
      if (name === 'side' || name === 'sideL') {
        // debug side view: the car shell hidden (only the hood sheet left), slightly above the hood, from the right
        // (Cash's side) or the left (Mango's side)
        for (const n of hidden) { const o = scene.getObjectByName(n); if (o) o.visible = false }
        const sx = name === 'side' ? 1 : -1
        cam.position.set(2.3 * sx, 1.24, 0.2)
        cam.fov = 30
        cam.lookAt(0, 1.02, 0.2)
      } else if (name === 'unoccluded') {
        // the game lens, car shell hidden, the hood see-through: anything under the metal shows
        for (const n of hidden) { const o = scene.getObjectByName(n); if (o) o.visible = false }
        const m = hoodMesh.material
        m.transparent = true
        m.opacity = 0.42
        m.depthWrite = false
      }
      cam.updateProjectionMatrix()
    })
  }
  window.__probe.restore = () => {
    lab.post(null)
    for (const n of hidden) { const o = scene.getObjectByName(n); if (o) o.visible = true }
    const m = hoodMesh.material
    m.transparent = false
    m.opacity = 1
    m.depthWrite = true
  }
})

await open()
// find the beat's cut: the first 60 Hz frame on which it shows
const cutT = await page.evaluate((beat) => {
  const lab = window.__lab
  const d = lab.director
  const shown = () => (beat === 'sleeper' ? d.sleeperRevealed : beat === 'victory' ? d.resultShown && d.outcome === 'win' : d.resultShown)
  let t = 0
  for (let i = 0; i < 2400 && !shown(); i++) {
    t = Math.round(((i + 1) * 1000) / 60 * 1000) / 1000
    lab.runTo(t)
  }
  return shown() ? t : null
}, beat)
if (cutT == null) {
  console.error(`no ${beat} beat within 40 s (plan ${plan}, seed ${seed})`)
  await browser.close()
  process.exit(1)
}
console.log(`${beat} cut at ${cutT} ms`)

// the lab only steps forward: reload to sample frames before the cut
const rows = []
async function sample(t, label) {
  await page.evaluate((t) => window.__lab.runTo(t), t)
  const m = await page.evaluate(() => window.__probe.measure())
  rows.push({ label, t, ...m })
  for (const v of views) {
    await page.evaluate((v) => window.__probe.view(v), v)
    await page.screenshot({ path: join(out, `${beat}_${label}_${v}.png`) })
    await page.evaluate(() => window.__probe.restore())
  }
}
// fresh page: step straight to each sample in time order (frames before the cut too)
await open()
for (const o of [...pre, ...offsets].sort((a, b) => a - b)) await sample(cutT + o, `${o >= 0 ? '+' : ''}${o}`)

let kick = null
if (args.kick) {
  // maximum suspension travel: the tie's full kick on the car at the last sampled frame, then the gaps over 600 ms
  kick = await page.evaluate(async (t0) => {
    const lab = window.__lab
    lab.director.bounce.kick(-0.5)
    const res = []
    for (let dt = 0; dt <= 600; dt += 1000 / 60) {
      lab.runTo(t0 + dt)
      const m = window.__probe.measure()
      res.push({ dt: Math.round(dt), carY: m.carY, bounce: m.bounce, mango: m.mango?._min ?? null, cash: m.cash?._min ?? null, sleeper: m.sleeper?._min ?? null, shellMm: [m.mango?._shell?.lowMm ?? null, m.cash?._shell?.lowMm ?? null, m.sleeper?._shell?.lowMm ?? null] })
    }
    return res
  }, cutT + offsets[offsets.length - 1] + 1)
  // the frame at the deepest travel
  const deep = kick.reduce((a, b) => (b.bounce < a.bounce ? b : a))
  console.log('max travel', JSON.stringify(deep))
}
const extent = await page.evaluate(() => window.__probe.extent)
writeFileSync(join(out, `clearance_${beat}.json`), JSON.stringify({ plan, seed, beat, cutT, extent, rows, kick, errors }, null, 1))
console.log(JSON.stringify(rows.map((r) => ({ label: r.label, mango: r.mango?._min, cash: r.cash?._min, sleeper: r.sleeper?._min, bounce: r.bounce })), null, 0))
// against the whole shell (mm): the lowest vertex, its group, the part under it, vertices more than 2 mm inside
const sh = (o) => (o?._shell ? `${o._shell.lowMm} ${o._shell.group}/${o._shell.part} in2=${o._shell.under2mm}` : null)
console.log('shell', JSON.stringify(rows.map((r) => ({ label: r.label, mango: sh(r.mango), cash: sh(r.cash), sleeper: sh(r.sleeper) })), null, 0))
console.log('errors', errors.length ? errors : 'none')
await browser.close()
