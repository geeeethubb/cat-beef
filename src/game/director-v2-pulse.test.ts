// A duck on the double's pulse beat is forgiven (beginner.ts pulseDuck): it must not sound or look like a mistake. The
// director's earlyDuck branch is driven here with a fake port: a plain early duck still whistles dizzy and Cash still
// raises a brow; a forgiven one plays only a lighter swish.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { V2Director, type V2Port } from './director-v2.ts'

function run(pulse: boolean): { cues: string[]; acts: string[] } {
  const cues: string[] = []
  const acts: string[] = []
  const actor = (name: string) => ({ name, instance: () => undefined, localTime: () => 0 })
  const cast = { mango: actor('mango'), cash: actor('cash') }
  const port = {
    cast, cam: {}, reducedMotion: false, replay: false, attract: false, koPending: false, ended: false, lastContact: 0,
    act: (a: { name: string }, clip: string, t: number) => void acts.push(`${a.name}:${clip}@${t}`),
    at: () => undefined,
    cue: (n: string, t: number, p?: Record<string, unknown>) => void cues.push(`${n}@${t}${p ? JSON.stringify(p) : ''}`),
    stopCue: () => undefined, show: (t: number) => t, contact: () => undefined, silence: () => undefined, voiceBusy: () => false,
    spectatorsOoh: () => undefined, chainKick: () => undefined, bounceKick: () => undefined, glint: () => undefined, rand: () => 0.5,
  } as unknown as V2Port
  const d = new V2Director(port)
  d.handle({ type: 'earlyDuck', t: 1000, ex: 0, untilT: pulse ? 1250 : 2000, ...(pulse ? { pulse: true } : {}) } as never)
  return { cues, acts }
}

test('a plain early duck is a mistake: swish, dizzy whistle, Cash raises a brow', () => {
  const r = run(false)
  assert.ok(r.cues.some((c) => c.startsWith('dizzy')))
  assert.ok(r.acts.some((a) => a.startsWith('cash:browRaise')))
})

test('a forgiven pulse duck: only a lighter swish, no dizzy, no brow', () => {
  const r = run(true)
  assert.deepEqual(r.cues.map((c) => c.split('@')[0]), ['duckSwish'])
  assert.ok(!r.acts.some((a) => a.startsWith('cash:')))
})
