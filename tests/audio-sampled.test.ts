// The recorded voices through the real engine, on a fake offline context that logs every buffer source:
// a cue plays its clip from the right place in the sprite (manifest start + measured codec delay), a wu
// ends on the beat, a la and its wu come from one yowl, takes never repeat back to back, the growl loops
// its own clip, without a bank the cats are silent (the synthesized voices only with the lab's fallback), the layers ride on their cues and the
// combat track's names resolve (or play nothing) without throwing.
import { afterEach, beforeEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { CUES, type CueName } from '../src/audio/cues.ts'
import { createAudio, setSynthFallback, type AudioEngine } from '../src/audio/engine.ts'
import { ALIASES, LAYERS, resolveCue } from '../src/audio/layers.ts'
import { clipRegion, groupClips, sampleBank, setSampleBankForTest, setSamplesEnabled, type SampleBank } from '../src/audio/samples.ts'
import { BANK } from '../src/audio/samples/bank.ts'
import { acting, bap as BAP } from '../src/tuning.ts'

interface Started {
  buffer: unknown
  when: number
  offset: number | undefined
  duration: number | undefined
  loop: boolean
  loopStart: number
  loopEnd: number
  rate: number
  /** The last stop() it was given (a stolen voice is stopped early). */
  stopAt?: number
}

/** An AudioParam that ignores automation. */
function param(value = 0): Record<string, unknown> {
  const p: Record<string, unknown> = { value, defaultValue: value }
  for (const m of ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'setTargetAtTime', 'cancelScheduledValues', 'setValueCurveAtTime', 'cancelAndHoldAtTime']) p[m] = () => p
  return p
}

/** A node: connect/disconnect, start/stop, and any AudioParam it is asked for. */
function node(log: Started[], kind: string): Record<string, unknown> {
  const n: Record<string, unknown> = {
    kind,
    connect: () => undefined,
    disconnect: () => undefined,
    stop: () => undefined,
    setPeriodicWave: () => undefined,
    getByteFrequencyData: () => undefined,
    loop: false,
    loopStart: 0,
    loopEnd: 0,
  }
  if (kind === 'source') {
    let mine: Started | undefined
    n.start = (when = 0, offset?: number, duration?: number) => {
      const rate = (n.playbackRate as { value: number }).value
      mine = { buffer: n.buffer, when, offset, duration, loop: n.loop as boolean, loopStart: n.loopStart as number, loopEnd: n.loopEnd as number, rate }
      log.push(mine)
    }
    n.stop = (when = 0) => {
      if (mine) mine.stopAt = when
    }
  } else n.start = () => undefined
  return new Proxy(n, {
    get(t, k: string) {
      if (!(k in t)) t[k] = param(k === 'playbackRate' || k === 'gain' ? 1 : 0)
      return t[k]
    },
  })
}

function fakeOffline(seconds = 20, sampleRate = 48000): { ctx: BaseAudioContext; log: Started[] } {
  const log: Started[] = []
  const ctx = {
    sampleRate,
    currentTime: 0,
    length: seconds * sampleRate,
    state: 'running',
    destination: node(log, 'dest'),
    startRendering: () => Promise.resolve(null),
    createBuffer(channels: number, length: number, rate: number) {
      const data = Array.from({ length: channels }, () => new Float32Array(length))
      return { length, sampleRate: rate, numberOfChannels: channels, duration: length / rate, getChannelData: (c: number) => data[c]!, copyToChannel: (src: Float32Array, c: number) => data[c]!.set(src) }
    },
    createBufferSource: () => node(log, 'source'),
    createGain: () => node(log, 'gain'),
    createBiquadFilter: () => node(log, 'filter'),
    createOscillator: () => node(log, 'osc'),
    createStereoPanner: () => node(log, 'pan'),
    createPanner: () => node(log, 'panner'),
    createDynamicsCompressor: () => node(log, 'comp'),
    createWaveShaper: () => node(log, 'shaper'),
    createDelay: () => node(log, 'delay'),
    createAnalyser: () => node(log, 'analyser'),
    createPeriodicWave: () => ({}),
  }
  return { ctx: ctx as unknown as BaseAudioContext, log }
}

/** The decoded sprite stand-in: only its identity and length matter to the synths. */
const SPRITE = { duration: BANK.seconds, sampleRate: 48000, length: Math.round(BANK.seconds * 48000), numberOfChannels: 1, getChannelData: () => new Float32Array(1) } as unknown as AudioBuffer
const DELAY = 0.0123
const bank: SampleBank = { buffer: SPRITE, delay: DELAY }

const fromSprite = (log: Started[]): Started[] => log.filter((s) => s.buffer === SPRITE)

/** Which clip a sprite play starts in. */
function clipAt(offset: number): string {
  for (const c of BANK.clips) if (offset >= c.start + DELAY - 1e-9 && offset <= c.start + DELAY + c.dur + 1e-9) return c.id
  return '?'
}

function engine(): { e: AudioEngine; log: Started[] } {
  const { ctx, log } = fakeOffline()
  return { e: createAudio({ context: ctx, storageKey: null }), log }
}

describe('recorded voices', () => {
  beforeEach(() => setSampleBankForTest(bank))
  afterEach(() => setSampleBankForTest(null))

  test('the bank is installed for the synths', () => {
    assert.equal(sampleBank(), bank)
    setSamplesEnabled(false)
    assert.equal(sampleBank(), null)
    setSamplesEnabled(true)
    assert.equal(sampleBank(), bank)
  })

  test('a la plays from a Cash yowl onset, offset by the measured codec delay', () => {
    const { e, log } = engine()
    assert.ok(e.play('lawu', 100, { syllable: 'la', intensity: 0.3, durMs: 180 }))
    const s = fromSprite(log)
    assert.equal(s.length, 1)
    const id = clipAt(s[0]!.offset!)
    assert.match(id, /^cash\.la\.\d$/)
    const c = BANK.clips.find((x) => x.id === id)!
    assert.ok(Math.abs(s[0]!.offset! - (c.start + DELAY)) < 1e-9, 'from the onset')
    assert.ok(Math.abs(s[0]!.when - 0.1) < 1e-9)
  })

  test('a wu is end-aligned: its content stops exactly at the clip end', () => {
    const { e, log } = engine()
    e.play('lawu', 100, { syllable: 'la', intensity: 0.4, durMs: 180 })
    e.play('lawu', 300, { syllable: 'wu', intensity: 0.4, durMs: 160 })
    const [la, wu] = fromSprite(log)
    const wid = clipAt(wu!.offset!)
    assert.match(wid, /^cash\.wu\.\d$/)
    const c = BANK.clips.find((x) => x.id === wid)!
    assert.ok(Math.abs(wu!.offset! + wu!.duration! - (c.start + DELAY + c.dur)) < 1e-9)
    // the pair is one yowl: la k, then wu k
    assert.equal(clipAt(la!.offset!).split('.').pop(), wid.split('.').pop())
  })

  test('hot syllables use the rough takes; the beat the tell chops holds an opening vowel', () => {
    const { e, log } = engine()
    e.play('lawu', 100, { syllable: 'la', intensity: 0.95, durMs: 170 })
    e.play('lawu', 400, { syllable: 'wu', intensity: 0.95, durMs: 420, cut: true })
    const [hot, cut] = fromSprite(log)
    assert.match(clipAt(hot!.offset!), /^cash\.la\.hot\.\d$/)
    // a 420 ms wu would reach the yowl's own closing before the tell: it holds a la vowel instead
    assert.match(clipAt(cut!.offset!), /^cash\.la(\.hot)?\.\d$/)
  })

  test('Mango taunts with his own voice', () => {
    const { e, log } = engine()
    e.play('lawuMango', 100, { syllable: 'wu', intensity: 0.45, durMs: 150 })
    assert.match(clipAt(fromSprite(log)[0]!.offset!), /^mango\.wu\.\d$/)
  })

  test('takes never repeat back to back', () => {
    const { e, log } = engine()
    for (let k = 0; k < 12; k++) e.play('mangoHurt', 100 + k * 400)
    const ids = fromSprite(log).map((s) => clipAt(s.offset!))
    assert.equal(ids.length, 12)
    for (let k = 1; k < ids.length; k++) assert.notEqual(ids[k], ids[k - 1])
    assert.ok(new Set(ids).size >= 3)
  })

  test('the growl bites with an onset take and loops a real growl until released', () => {
    const { e, log } = engine()
    const h = e.play('growl', 100)
    assert.ok(h)
    const [on, loop] = fromSprite(log)
    assert.match(clipAt(on!.offset!), /^mango\.growl\.on\.\d$/)
    assert.equal(loop!.loop, true)
    const lid = BANK.clips.find((c) => Math.abs(c.start + DELAY - loop!.loopStart) < 1e-9)
    assert.ok(lid && lid.loop, 'loops a whole loop clip')
    assert.ok(Math.abs(loop!.loopEnd - loop!.loopStart - lid.dur) < 1e-9)
    e.stop(h, 900)
  })

  test("Cash's reactions: the small ones and the finisher's squall", () => {
    const { e, log } = engine()
    e.play('cashReact', 100, { variant: 'mrrow' })
    e.play('cashReact', 500, { variant: 'mrrp' })
    const ids = fromSprite(log).map((s) => clipAt(s.offset!))
    assert.match(ids[0]!, /^cash\.squall\.\d$/)
    assert.match(ids[1]!, /^cash\.mrrp\.\d$/)
  })

  test('the crowd is several different cats', () => {
    const { e, log } = engine()
    e.play('spectatorOoh', 100)
    const ids = fromSprite(log).map((s) => clipAt(s.offset!))
    assert.ok(ids.length >= 3)
    assert.ok(ids.every((id) => id.startsWith('crowd.')))
    assert.ok(new Set(ids).size >= 3, ids.join())
  })

  test('every clip a cue plays lies inside its region of the sprite', () => {
    const { e, log } = engine()
    const cues: Array<[CueName, Record<string, unknown>?]> = [
      ['lawu', { syllable: 'la' }], ['lawu', { syllable: 'wu' }], ['lawuMango', { syllable: 'la' }], ['cashReact', { variant: 'mek' }], ['cashReact', { variant: 'mrr' }],
      ['mangoHurt'], ['spectatorOoh'], ['catHiss'], ['catSpit', { who: 'mango' }], ['catGrumble', { who: 'cash' }], ['catPurr'], ['catStartle', { who: 'cash' }],
    ]
    cues.forEach(([c, p], k) => e.play(c, 100 + k * 1000, p as never))
    const s = fromSprite(log)
    assert.ok(s.length >= cues.length + 2)
    for (const x of s) {
      const id = clipAt(x.offset!)
      assert.notEqual(id, '?', `offset ${x.offset}`)
      const r = clipRegion(bank, BANK.clips.findIndex((c) => c.id === id))
      assert.ok(x.offset! + (x.duration ?? 0) <= r.offset + r.dur + 1e-9, `${id} runs past its clip`)
    }
  })
})

describe('without the bank', () => {
  beforeEach(() => setSampleBankForTest(null))
  afterEach(() => setSynthFallback(false))

  const creatures = ['lawu', 'lawuMango', 'cashReact', 'mangoHurt', 'spectatorOoh', 'catHiss', 'catSpit', 'catGrumble', 'catPurr', 'catStartle', 'mangoTaunt'] as const

  test('no synthesized creature takes over: every cat cue plays nothing, the rest still sounds', () => {
    const { e, log } = engine()
    for (const [k, c] of creatures.entries()) assert.equal(e.play(c, 100 + k * 1000), null, c)
    assert.equal(e.play('growl', 20000), null, 'growl')
    assert.equal(log.length, 0, 'no source started for a cat')
    for (const [k, c] of (['slap', 'struck', 'duckSwish', 'collarTick', 'clack', 'finisherSlap'] as const).entries()) assert.ok(e.play(c, 30000 + k * 1000), c)
  })

  test('with the synth fallback on (the lab A/B), every creature cue plays its synthesized voice', () => {
    setSynthFallback(true)
    const { e, log } = engine()
    for (const [k, c] of (['lawu', 'lawuMango', 'cashReact', 'mangoHurt', 'spectatorOoh', 'catHiss', 'catSpit', 'catGrumble', 'catPurr', 'catStartle'] as const).entries()) {
      assert.ok(e.play(c, 100 + k * 1000), c)
    }
    const h = e.play('growl', 20000)
    assert.ok(h)
    assert.equal(fromSprite(log).length, 0)
  })
})

describe('layers and aliases', () => {
  beforeEach(() => setSampleBankForTest(bank))
  afterEach(() => setSampleBankForTest(null))

  test('every layer and alias names a real cue, and layers never start before their cue', () => {
    for (const [name, ls] of Object.entries(LAYERS)) {
      for (const l of ls) {
        assert.ok(l.cue in CUES, `${name} → ${l.cue}`)
        assert.ok(l.dt >= 0, name)
        assert.equal(CUES[l.cue].held, false, `${name}: a layer is a one-shot`)
      }
    }
    for (const [name, a] of Object.entries(ALIASES)) if (a.cue) assert.ok(a.cue in CUES, `${name} → ${a.cue}`)
  })

  test('a registry cue keeps its own entry; an alias applies only to names without one', () => {
    assert.equal(resolveCue('struck')?.cue, 'struck')
    for (const name of Object.keys(ALIASES)) if (name in CUES) assert.equal(resolveCue(name)?.cue, name)
    // The combat track gives bapHit and growlHold registry entries of their own; the aliases cover them only
    // in a build without those entries.
    const hit = resolveCue('bapHit', { gainDb: 2 })
    if ('bapHit' in CUES) assert.equal(hit?.cue, 'bapHit')
    else {
      assert.equal(hit?.cue, 'slap')
      assert.deepEqual(hit?.params, { n: 1, gainDb: 2 })
    }
    assert.equal(resolveCue('growlHold')?.cue, 'growlHold' in CUES ? 'growlHold' : 'growl')
    assert.equal(resolveCue('guardUp')?.cue ?? null, 'guardUp' in CUES ? 'guardUp' : null)
    assert.equal(resolveCue('noSuchCue'), null)
  })

  test("Cash's strike lands with a spit; his cheap shot hisses", () => {
    const { e } = engine()
    const h = e.play('struck', 100)
    assert.equal(h?.cue, 'struck')
    assert.ok(e.isPlaying(h))
    const before = e.info().voices
    e.play('cheapShot' as CueName, 2000)
    assert.equal(e.info().voices, before + 2, 'struck + catHiss')
  })

  test('the combat names play, held or not, and a name nothing is defined for plays nothing', () => {
    const { e } = engine()
    const g = e.play('growlHold' as CueName, 100)
    assert.equal(g?.cue, 'growlHold' in CUES ? 'growlHold' : 'growl')
    e.stop(g, 800)
    assert.ok(e.play('bapSwing' as CueName, 1000))
    assert.ok(e.play('bapHit' as CueName, 1500))
    assert.ok(e.play('bapBlocked' as CueName, 2500))
    assert.ok(e.play('guardUp' as CueName, 3500))
    assert.equal(e.play('noSuchCue' as CueName, 4000), null)
    assert.doesNotThrow(() => e.stop(null, 4100))
  })

  test("a blocked bap and Cash's guard both grumble, in either order, each to its end", () => {
    // the round (src/game/director.ts): the blocked bap's contact at +110 ms (bapBlocked; Mango grumbles 60 ms
    // later), the cheap shot that answers it at +220 and Cash's guard back up 150 ms after that (guardUp; he
    // grumbles at once). Mango's grumble is still sounding when Cash's starts.
    const contact = acting.slap.contactMs
    const guard = BAP.cheapShotMs + 150
    const orders: Array<[string, Array<[CueName, number]>]> = [
      ['blocked bap, then the guard', [['bapBlocked' as CueName, 1000 + contact], ['guardUp' as CueName, 1000 + guard]]],
      ['the guard, then a blocked bap', [['guardUp' as CueName, 1000], ['bapBlocked' as CueName, 1200]]],
    ]
    for (const [name, plays] of orders) {
      const { e, log } = engine()
      for (const [c, t] of plays) assert.ok(e.play(c, t), `${name}: ${c}`)
      const grumbles = fromSprite(log).filter((x) => /^(mango|cash)\.grumble\.\d$/.test(clipAt(x.offset!)))
      assert.deepEqual(grumbles.map((x) => clipAt(x.offset!).split('.')[0]).sort(), ['cash', 'mango'], name)
      for (const x of grumbles) {
        const id = clipAt(x.offset!)
        const natural = x.when + (x.duration ?? BANK.clips.find((c) => c.id === id)!.dur) / x.rate
        assert.ok(x.stopAt === undefined || x.stopAt >= natural - 1e-3, `${name}: ${id} cut off at ${x.stopAt} (ends ${natural})`)
      }
    }
  })

  test('each cat keeps its own grumble cooldown, whether the call names the cat or not', () => {
    const { e, log } = engine()
    assert.ok(e.play('catGrumble', 1000))
    assert.equal(e.play('catGrumble', 1200, { who: 'mango' }), null, "Mango's second grumble 200 ms later")
    assert.ok(e.play('catGrumble', 1200, { who: 'cash' }), "Cash's, at the same moment")
    assert.equal(e.play('catGrumble', 1300, { who: 'cash' }), null, "Cash's second, 100 ms later")
    assert.ok(e.play('catGrumble', 1500), "Mango's again, 500 ms on")
    const who = fromSprite(log).map((x) => clipAt(x.offset!).split('.')[0])
    assert.deepEqual(who, ['mango', 'cash', 'mango'])
  })

  test('a cue dropped by its cooldown drops its layers', () => {
    const { e } = engine()
    assert.ok(e.play('struck', 100))
    const n = e.info().voices
    assert.equal(e.play('struck', 120), null)
    assert.equal(e.info().voices, n)
  })

  test('muted, a one-shot and its layers stay silent', () => {
    const { e } = engine()
    e.setMuted(true)
    assert.equal(e.play('struck', 100), null)
    assert.equal(e.info().voices, 0)
    e.setMuted(false)
  })
})

describe('bank groups the layers rely on', () => {
  test('cat sounds have their takes', () => {
    for (const g of ['hiss', 'spit', 'cash.grumble', 'mango.grumble', 'purr', 'cash.mrrp', 'mango.mrrp']) assert.ok(groupClips(g).length >= 2, g)
  })
})
