// V3 tempo (Cash swats right back after a quick slap: the sim brings the tell sooner than the chew was planned): his
// voice still ends before the tell, one mouth at a time. The quick slap's shield carries the chew's new end; the
// director fades the phrase already playing to end 10 ms before it and drops the ones that would not end by then, and
// his yelp sounds only if it ends before the tell (the short "mek!" from just after the contact, else none).
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { PhraseQueue } from './chew.ts'
import { V2Director, type V2Port } from '../game/director-v2.ts'
import { actingV2 } from '../tuning.ts'
import type { GameEvent } from '../sim/types.ts'

describe('the phrase queue when the chew ends sooner', () => {
  test('phrases not played yet that would run past the new end are dropped; played ones stay', () => {
    const q = new PhraseQueue()
    const a = { t: 100, take: 0, durMs: 600, fadeMs: 0 }
    const b = { t: 900, take: 1, durMs: 500, fadeMs: 0 }
    const c = { t: 1500, take: 2, durMs: 200, fadeMs: 0 }
    q.set([a, b, c])
    const plays: number[] = []
    q.update(50, { play: (_c, t) => (plays.push(t), {}) })
    assert.deepEqual(plays, [100], 'the first is played aheadMs before its time')
    assert.deepEqual(q.until(1000), [b, c])
    assert.equal(q.upcoming(0, 5000), null)
    q.update(2000, { play: (_c, t) => (plays.push(t), {}) })
    assert.deepEqual(plays, [100], 'nothing else plays')
  })

  test('a phrase that ends by the new end is kept', () => {
    const q = new PhraseQueue()
    const a = { t: 100, take: 0, durMs: 300, fadeMs: 0 }
    q.set([a])
    assert.deepEqual(q.until(400), [])
    assert.equal(q.upcoming(0, 500), a)
  })
})

/** A V2 director over stub actors that records cues and voiceUntil, and runs its timed queue on demand. */
function harness(busy = false): { d: V2Director; calls: Array<{ name: string; t: number; params?: Record<string, unknown> }>; until: number[]; run: () => void } {
  const calls: Array<{ name: string; t: number; params?: Record<string, unknown> }> = []
  const until: number[] = []
  const queue: Array<{ t: number; fn: () => void }> = []
  const actor = (): unknown =>
    new Proxy(
      {},
      {
        get: (_o, k) => {
          if (k === 'instance') return () => null
          if (k === 'localTime') return () => 0
          if (k === 'holder') return { position: { clone: () => ({ lerp: () => ({ setY: () => ({}) }) }) } }
          return () => undefined
        },
      },
    )
  const port: V2Port = {
    cast: { mango: actor(), cash: actor(), spectators: [] } as unknown as V2Port['cast'],
    cam: { move() {}, cut() {}, kick() {} } as unknown as V2Port['cam'],
    reducedMotion: false,
    replay: false,
    attract: false,
    koPending: false,
    ended: false,
    lastContact: 0,
    act() {},
    at: (t, fn) => {
      queue.push({ t, fn })
    },
    cue: (name, t, params) => {
      calls.push(params ? { name, t, params } : { name, t })
      return null
    },
    stopCue() {},
    show: (t) => t,
    contact() {},
    silence() {},
    voiceBusy: () => busy,
    reactRoom: () => false,
    voiceUntil: (end) => {
      until.push(end)
    },
    spectatorsOoh() {},
    spectatorLateDuck: () => null,
    chainKick() {},
    bounceKick() {},
    glint() {},
    rand: () => 0.5,
  }
  const run = (): void => {
    while (queue.length) {
      queue.sort((x, y) => x.t - y.t)
      queue.shift()!.fn()
    }
  }
  return { d: new V2Director(port), calls, until, run }
}

describe('the V2 director: Cash swats right back', () => {
  const nerve = { mango: 6, cash: 5 }
  const contact = actingV2.bap.contactMs
  const slap = (h: ReturnType<typeof harness>, t: number, ms: number): void => {
    h.d.handle({ type: 'quickSlap', t, ex: 0, nerve } as GameEvent)
    h.d.handle({ type: 'shield', t, ex: 0, cause: 'slap', ms } as GameEvent)
    h.run()
  }
  const yelps = (h: ReturnType<typeof harness>): Array<{ name: string; t: number; params?: Record<string, unknown> }> => h.calls.filter((c) => c.name === 'cashReact')

  test("a quick slap's shield gives the chew's end to the voice (voiceUntil); a flinch or guard shield does not", () => {
    const h = harness()
    slap(h, 1000, 320)
    assert.deepEqual(h.until, [1320])
    h.d.handle({ type: 'shield', t: 3000, ex: 1, cause: 'guard', ms: 900 } as GameEvent)
    h.d.handle({ type: 'shield', t: 5000, ex: 2, cause: 'flinch', ms: 400 } as GameEvent)
    assert.deepEqual(h.until, [1320])
  })

  test('a quick slap still yelps: the short mek when the long yelp would run into the tell', () => {
    for (const ms of [250, 320, 450]) {
      const h = harness()
      slap(h, 1000, ms)
      const y = yelps(h)
      assert.equal(y.length, 1, `${ms} ms`)
      assert.equal(y[0]!.params?.variant, 'mek')
    }
  })

  test('the short "mek!" from just after the contact when it ends 10 ms before the tell and the long yelp would not', () => {
    const h = harness()
    const m = 1000 + contact + 30
    slap(h, 1000, m + 300 + 10 - 1000)
    assert.deepEqual(yelps(h), [{ name: 'cashReact', t: m, params: { variant: 'mek' } }])
    const busy = harness(true)
    slap(busy, 1000, m + 300 + 10 - 1000)
    assert.deepEqual(yelps(busy), [], 'not over his own phrase (one mouth)')
  })

  test('room for the whole yelp: as before (at the contact + 110, any variant)', () => {
    const h = harness()
    slap(h, 1000, 1200)
    assert.deepEqual(yelps(h), [{ name: 'cashReact', t: 1000 + contact + 110 }])
  })

  test('the chew end from one round does not reach the next (roundStart)', () => {
    const h = harness()
    slap(h, 1000, 300)
    h.d.after({ type: 'roundStart', t: 0, rematch: 1 } as unknown as GameEvent)
    const before = yelps(h).length
    h.d.handle({ type: 'quickSlap', t: 1000, ex: 0, nerve } as GameEvent)
    h.run()
    assert.deepEqual(yelps(h).slice(before), [{ name: 'cashReact', t: 1000 + contact + 110 }])
  })
})
