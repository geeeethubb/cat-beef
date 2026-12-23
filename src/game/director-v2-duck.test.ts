// V3 pass 1: every fresh DUCK shows on Mango. A duck while he is still down renews the same pancake (its own squash
// and ear tuck, never a pop up first); a duck in the reply (the round answers it with no event) still shows through
// press(); the reply's hold and the glance up at the hanging paw run from the reply, whenever the pancake started.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { V2Director, type V2Port } from './director-v2.ts'

function rig() {
  const acts: string[] = []
  type Inst = { start: number; data: Record<string, unknown> }
  const actor = (name: string) => {
    const clips = new Map<string, Inst>()
    return {
      name,
      clips,
      instance: (c: string) => clips.get(c),
      localTime: (i: Inst, show: number) => show - i.start,
      stop: (c: string) => void clips.delete(c),
    }
  }
  const cast = { mango: actor('mango'), cash: actor('cash'), spectators: [] }
  const port = {
    cast, cam: { cut: () => undefined, move: () => undefined, kick: () => undefined }, reducedMotion: false, replay: false, attract: false, koPending: false, ended: false, lastContact: 0,
    act: (a: ReturnType<typeof actor>, clip: string, t: number, data: Record<string, unknown> = {}) => {
      acts.push(`${a.name}:${clip}@${t}`)
      a.clips.set(clip, { start: t, data: { ...data } })
    },
    at: () => undefined,
    cue: () => undefined,
    stopCue: () => undefined, show: (t: number) => t, contact: () => undefined, silence: () => undefined, voiceBusy: () => false,
    reactRoom: () => false, spectatorsOoh: () => undefined, chainKick: () => undefined, bounceKick: () => undefined, glint: () => undefined, rand: () => 0.5,
  } as unknown as V2Port
  return { d: new V2Director(port), acts, mango: cast.mango }
}

test('a forgiven duck in the gap while Mango is still flat renews the pancake instead of restarting it', () => {
  const { d, acts, mango } = rig()
  d.handle({ type: 'tellStart', t: 900, ex: 0, windowMs: 850, swipe: 1, double: true } as never)
  d.handle({ type: 'dodge', t: 1000, dodgeMs: 100, swipe: 1, reply: false } as never)
  assert.equal(acts.filter((a) => a.startsWith('mango:pancake')).length, 1)
  d.handle({ type: 'earlyDuck', t: 1100, ex: 0, untilT: 1350, pulse: true } as never)
  assert.equal(acts.filter((a) => a.startsWith('mango:pancake')).length, 1, 'no second clip from standing')
  const pk = mango.clips.get('pancake')!
  assert.deepEqual(pk.data.renew, [100])
  assert.ok((pk.data.until as number) >= 250)
})

test('a duck after he has risen is a new pancake', () => {
  const { d, acts } = rig()
  d.handle({ type: 'earlyDuck', t: 1000, ex: 0, untilT: 2000 } as never)
  d.handle({ type: 'tellStart', t: 1300, ex: 0, windowMs: 850, swipe: 1, double: false } as never)
  d.handle({ type: 'dodge', t: 1320, dodgeMs: 20, swipe: 1, reply: true } as never)
  assert.equal(acts.filter((a) => a.startsWith('mango:pancake')).length, 2)
})

test('a duck in the reply shows through press(): the same pancake squashes again, the counter hold stays', () => {
  const { d, acts, mango } = rig()
  d.handle({ type: 'tellStart', t: 1700, ex: 0, windowMs: 850, swipe: 1, double: false } as never)
  d.handle({ type: 'dodge', t: 2000, dodgeMs: 300, swipe: 1, reply: true } as never)
  d.handle({ type: 'reply', t: 2000, ex: 0, ms: 950, big: false } as never)
  const pk = mango.clips.get('pancake')!
  assert.equal(pk.data.until, 1030)
  assert.equal(pk.data.glanceAt, 90)
  assert.equal(d.press('duck', 2000), null, 'the dodge itself is the events\u2019 to act')
  assert.equal(d.press('duck', 2300), 'pancake')
  assert.equal(acts.filter((a) => a.startsWith('mango:pancake')).length, 1)
  assert.deepEqual(pk.data.renew, [300])
  assert.equal(pk.data.until, 1030, 'the reply hold is kept')
  assert.equal(d.press('bap', 2400), null)
})
