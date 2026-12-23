// Contact ducks (cues.ts DUCK, engine.ts): a fake offline context records the audio graph and evaluates every gain's
// automation, so a test reads what a voice really gets at a moment: the product of the gains on its path to the
// output. Each scenario is played twice, with and without the contact's duck, and compared: the duck alone is
// what changes (same calls, same seeds, same graph). A landed bap dips the growl held under it and gives it back,
// the growl re-pressed just before the paw lands dips deeper, the bap's own spit never dips, a voice that starts
// inside the hold starts dipped and one after it is untouched, overlapping ducks are continuous, and a rematch
// clears them.
import { afterEach, beforeEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { CASH_MOUTH, CUES, DUCK, MOUTH_FADE_MS, REPLY_DUCK, type ContactDuck, type CueName, VOICE_DUCK } from '../src/audio/cues.ts'
import { gainToDb } from '../src/audio/dsp.ts'
import { createAudio, type AudioEngine } from '../src/audio/engine.ts'
import { LAYERS, type Layer } from '../src/audio/layers.ts'
import { setPhraseBankForTest } from '../src/audio/phrasebank.ts'
import { PHRASES } from '../src/audio/samples/phrases.ts'
import { setSampleBankForTest, type SampleBank } from '../src/audio/samples.ts'
import { BANK } from '../src/audio/samples/bank.ts'

interface Ev {
  kind: 'set' | 'linear' | 'target'
  t: number
  v: number
  tau: number
}

/** An AudioParam that keeps its automation and can say its value at a time (the Web Audio rules used here). */
class Param {
  value: number
  readonly defaultValue: number
  events: Ev[] = []
  constructor(v: number) {
    this.value = v
    this.defaultValue = v
  }
  private add(e: Ev): this {
    this.events.push(e)
    this.events.sort((a, b) => a.t - b.t) // stable: same-time events keep their order
    return this
  }
  setValueAtTime(v: number, t: number): this {
    return this.add({ kind: 'set', t, v, tau: 0 })
  }
  linearRampToValueAtTime(v: number, t: number): this {
    return this.add({ kind: 'linear', t, v, tau: 0 })
  }
  exponentialRampToValueAtTime(v: number, t: number): this {
    return this.add({ kind: 'linear', t, v, tau: 0 })
  }
  setTargetAtTime(v: number, t: number, tau: number): this {
    return this.add({ kind: 'target', t, v, tau })
  }
  setValueCurveAtTime(curve: ArrayLike<number>, t: number, d: number): this {
    this.add({ kind: 'set', t, v: curve[0] ?? 0, tau: 0 })
    return this.add({ kind: 'linear', t: t + d, v: curve[curve.length - 1] ?? 0, tau: 0 })
  }
  cancelScheduledValues(t: number): this {
    this.events = this.events.filter((e) => e.t < t)
    return this
  }
  cancelAndHoldAtTime(t: number): this {
    return this.cancelScheduledValues(t)
  }
  at(T: number): number {
    let seg: (t: number) => number = () => this.value
    let prevT = 0
    let prevV = this.value
    for (const e of this.events) {
      if (e.t > T) {
        if (e.kind === 'linear') return prevV + ((e.v - prevV) * (T - prevT)) / Math.max(1e-12, e.t - prevT)
        return seg(T)
      }
      const from = seg(e.t)
      if (e.kind === 'target') {
        const { v, tau, t } = e
        seg = (x) => v + (from - v) * Math.exp(-(x - t) / Math.max(1e-9, tau))
        prevV = from
      } else {
        const v = e.v
        seg = () => v
        prevV = v
      }
      prevT = e.t
    }
    return seg(T)
  }
}

interface FakeNode {
  readonly kind: string
  readonly out: FakeNode[]
  started?: number
  buffer?: unknown
  [k: string]: unknown
}

const PARAMS = new Set(['gain', 'frequency', 'Q', 'detune', 'playbackRate', 'pan', 'threshold', 'knee', 'ratio', 'attack', 'release', 'delayTime', 'positionX', 'positionY', 'positionZ'])

function makeNode(kind: string, all: FakeNode[]): FakeNode {
  const n: Record<string, unknown> = {
    kind,
    out: [],
    connect(d: unknown) {
      if (d && typeof d === 'object' && 'kind' in d) (n.out as unknown[]).push(d)
      return d
    },
    disconnect() {
      n.out = []
    },
    start(when = 0) {
      n.started = when
    },
    stop() {},
    setPeriodicWave() {},
    getByteFrequencyData() {},
    setPosition() {},
  }
  const p = new Proxy(n, {
    get(t, k: string) {
      if (!(k in t) && PARAMS.has(k)) t[k] = new Param(k === 'gain' || k === 'playbackRate' ? 1 : 0)
      return t[k]
    },
  }) as unknown as FakeNode
  all.push(p)
  return p
}

function fakeOffline(seconds = 8, sampleRate = 48000): { ctx: BaseAudioContext; nodes: FakeNode[] } {
  const nodes: FakeNode[] = []
  const dest = makeNode('dest', nodes)
  const ctx = {
    sampleRate,
    currentTime: 0,
    length: seconds * sampleRate,
    state: 'running',
    destination: dest,
    startRendering: () => Promise.resolve(null),
    createBuffer(channels: number, length: number, rate: number) {
      const data = Array.from({ length: channels }, () => new Float32Array(length))
      return { length, sampleRate: rate, numberOfChannels: channels, duration: length / rate, getChannelData: (c: number) => data[c]!, copyToChannel: (src: Float32Array, c: number) => data[c]!.set(src) }
    },
    createBufferSource: () => makeNode('source', nodes),
    createGain: () => makeNode('gain', nodes),
    createBiquadFilter: () => makeNode('filter', nodes),
    createOscillator: () => makeNode('osc', nodes),
    createStereoPanner: () => makeNode('pan', nodes),
    createPanner: () => makeNode('panner', nodes),
    createDynamicsCompressor: () => makeNode('comp', nodes),
    createWaveShaper: () => makeNode('shaper', nodes),
    createDelay: () => makeNode('delay', nodes),
    createAnalyser: () => makeNode('analyser', nodes),
    createPeriodicWave: () => ({}),
  }
  return { ctx: ctx as unknown as BaseAudioContext, nodes }
}

/** The loudest path's gain (linear) from a node to the destination at time T. */
function pathGain(n: FakeNode, T: number, seen = new Set<FakeNode>()): number {
  if (n.kind === 'dest') return 1
  if (seen.has(n)) return 0
  seen.add(n)
  const own = n.kind === 'gain' ? (n.gain as Param).at(T) : 1
  let best = 0
  for (const d of n.out) best = Math.max(best, pathGain(d, T, new Set(seen)))
  return own * best
}

const SPRITE = { duration: BANK.seconds, sampleRate: 48000, length: Math.round(BANK.seconds * 48000), numberOfChannels: 1, getChannelData: () => new Float32Array(1) } as unknown as AudioBuffer
const DELAY = 0.0123
const bank: SampleBank = { buffer: SPRITE, delay: DELAY }

/** Which clip a sprite source plays (by its start offset), or 'synth' for a computed buffer. */
function clipOf(s: FakeNode): string {
  if (s.buffer !== SPRITE) return 'synth'
  const off = (s as { off?: number }).off ?? 0
  for (const c of BANK.clips) if (off >= c.start + DELAY - 1e-9 && off <= c.start + DELAY + c.dur + 1e-9) return c.id
  return '?'
}

type Script = (e: AudioEngine) => void

/** Play a script twice, with the ducks as registered and with none; returns both graphs' sources. */
function twice(script: Script, cues: CueName[] = ['bapHit', 'slap', 'finisherSlap', 'bapSwing']): { on: FakeNode[]; off: FakeNode[] } {
  const run = (): FakeNode[] => {
    const { ctx, nodes } = fakeOffline()
    // remember where each sprite source starts reading (start(when, offset))
    const orig = ctx.createBufferSource.bind(ctx)
    ;(ctx as unknown as { createBufferSource: () => FakeNode }).createBufferSource = () => {
      const s = orig() as unknown as FakeNode
      s.start = (when = 0, offset = 0) => {
        s.started = when
        ;(s as { off?: number }).off = offset
      }
      return s as never
    }
    script(createAudio({ context: ctx, storageKey: null }))
    return nodes.filter((n) => n.kind === 'source' && n.started !== undefined)
  }
  const on = run()
  const saved = new Map(cues.map((c) => [c, (CUES[c] as { duck?: ContactDuck }).duck]))
  try {
    for (const c of cues) (CUES[c] as { duck?: ContactDuck }).duck = undefined
    return { on, off: run() }
  } finally {
    for (const [c, d] of saved) (CUES[c] as { duck?: ContactDuck }).duck = d
  }
}

/** Play a script twice: with guardUp's layers as registered, and with its grumble's reply duck taken off. */
function twiceReply(script: Script): { on: FakeNode[]; off: FakeNode[] } {
  const L = LAYERS as Record<string, readonly Layer[]>
  const saved = L.guardUp!
  const on = twice(script, []).on
  try {
    L.guardUp = saved.map(({ duck: _d, ...l }) => l)
    return { on, off: twice(script, []).on }
  } finally {
    L.guardUp = saved
  }
}

/** The duck's effect (dB) on the k-th source matching `pick` at time T (ms). */
function duckDb(r: { on: FakeNode[]; off: FakeNode[] }, pick: (s: FakeNode) => boolean, Tms: number, k = 0): number {
  const a = r.on.filter(pick)[k]
  const b = r.off.filter(pick)[k]
  assert.ok(a && b, 'the source is there in both runs')
  const ga = pathGain(a, Tms / 1000)
  const gb = pathGain(b, Tms / 1000)
  assert.ok(gb > 0, `the source sounds at ${Tms} ms`)
  return gainToDb(ga / gb)
}

const loopSrc = (s: FakeNode): boolean => s.buffer === SPRITE && s.loop === true && clipOf(s).startsWith('mango.growl.loop')
const near = (v: number, want: number, tol: number, what: string): void => assert.ok(Math.abs(v - want) <= tol, `${what}: ${v.toFixed(2)} dB, want ${want} ± ${tol}`)

describe('contact ducks', () => {
  beforeEach(() => setSampleBankForTest(bank))
  afterEach(() => setSampleBankForTest(null))

  test('the ducks are a few dB, a few ms in and 120-200 ms out (the bap round, docs/CUES.md)', () => {
    for (const [name, d] of Object.entries(DUCK)) {
      assert.ok(d.db >= 4 && d.db <= 6, `${name} dips 4-6 dB`)
      assert.ok(d.attackMs > 0 && d.attackMs <= 8, `${name} attack`)
      assert.ok(d.releaseMs >= 120 && d.releaseMs <= 200, `${name} release`)
      assert.ok(d.freshDb > d.db && d.freshMs >= 80, `${name} holds a fresh onset down further`)
    }
    for (const c of ['bapHit', 'slap', 'finisherSlap', 'bapSwing'] as const) assert.ok(CUES[c].duck, `${c} ducks`)
    for (const c of ['lawu', 'growl', 'cheapShot', 'guardUp'] as const) assert.equal(CUES[c].duck, undefined, `${c} does not`)
    // the voices ease the street down a little while they sound (VOICE_DUCK), and nothing else
    for (const c of ['cashPhrase', 'mangoTaunt', 'catGrumble', 'mangoHurt'] as const) {
      const d = CUES[c].duck
      assert.equal(d, VOICE_DUCK, `${c}: the street under a voice`)
    }
    assert.deepEqual([...VOICE_DUCK.targets].sort(), ['ambience', 'trainPass'], 'only the street and the train')
    assert.ok(VOICE_DUCK.db <= 3 && VOICE_DUCK.attackMs >= 60 && VOICE_DUCK.releaseMs >= 200, 'subtle and slow')
  })

  test('a landed bap dips the held growl, holds, and gives it back', () => {
    const d = DUCK.hit
    const r = twice((e) => {
      e.play('growl', 100)
      e.play('bapHit', 1000, { n: 2 })
    })
    near(duckDb(r, loopSrc, 995), 0, 0.01, 'before the contact')
    // 95 % of the way (in gain) by attackMs
    near(duckDb(r, loopSrc, 1000 + d.attackMs), -d.db, 0.4, 'after the attack')
    near(duckDb(r, loopSrc, 1000 + 2 * d.attackMs), -d.db, 0.05, 'twice the attack')
    near(duckDb(r, loopSrc, 1000 + d.holdMs), -d.db, 0.05, 'at the end of the hold')
    assert.ok(duckDb(r, loopSrc, 1000 + d.holdMs + d.releaseMs) > -0.4, 'back within 0.4 dB after the release')
    near(duckDb(r, loopSrc, 1000 + d.holdMs + 2 * d.releaseMs), 0, 0.05, 'whole again')
  })

  test("the growl re-pressed just before the paw lands is held down deeper (its bite covered the hit)", () => {
    const d = DUCK.hit
    const r = twice((e) => {
      e.play('growl', 950) // 50 ms before the contact, as attract round's re-press
      e.play('bapHit', 1000, { n: 2 })
    })
    const onset = (s: FakeNode): boolean => s.buffer === SPRITE && clipOf(s).startsWith('mango.growl.on')
    near(duckDb(r, onset, 1000 + 2 * d.attackMs), -d.freshDb, 0.5, 'the onset take')
    near(duckDb(r, onset, 990), 0, 0.01, 'untouched before the contact')
    // an older growl only gets the ordinary dip
    const old = twice((e) => {
      e.play('growl', 1000 - d.freshMs - 30)
      e.play('bapHit', 1000, { n: 2 })
    })
    near(duckDb(old, onset, 1000 + 2 * d.attackMs), -d.db, 0.5, 'a growl older than freshMs')
  })

  test("the bap's own layer (Mango's spit) never dips; another play's spit does", () => {
    const spit = (s: FakeNode): boolean => s.buffer === SPRITE && clipOf(s).startsWith('spit.')
    const own = twice((e) => {
      e.play('bapHit', 1000, { n: 2 })
    })
    const dt = LAYERS.bapHit?.find((l) => l.cue === 'catSpit')?.dt ?? 0
    for (const T of [6, 15, 30, 70].map((x) => 1000 + dt + x)) near(duckDb(own, spit, T), 0, 1e-6, `own spit at ${T}`)
    const other = twice((e) => {
      e.play('catSpit', 1010, { who: 'cash' })
      e.play('bapHit', 1030, { n: 2 })
    })
    near(duckDb(other, spit, 1030 + 2 * DUCK.hit.attackMs, 0), -DUCK.hit.freshDb, 0.5, "Cash's spit 20 ms before the contact")
  })

  test('a voice that starts inside the hold starts dipped; one after the hold is untouched', () => {
    const d = DUCK.hit
    const r = twice((e) => {
      e.play('bapHit', 1000, { n: 2 })
      e.play('cashReact', 1000 + d.holdMs / 2)
      e.play('mangoHurt', 1000 + d.holdMs + 40)
    })
    const clip = (prefix: string) => (s: FakeNode): boolean => clipOf(s).startsWith(prefix)
    near(duckDb(r, clip('cash.'), 1000 + d.holdMs / 2 + 3), -d.db, 0.05, 'cashReact as it starts')
    near(duckDb(r, clip('mango.hurt'), 1000 + d.holdMs + 45), 0, 1e-6, 'mangoHurt after the hold')
  })

  test('overlapping ducks: the deepest wins, nothing jumps, and the last one sets the release', () => {
    const r = twice((e) => {
      e.play('growl', 100)
      e.play('slap', 1000, { n: 1 })
      e.play('slap', 1030, { n: 2 })
      e.play('finisherSlap', 1060)
    })
    near(duckDb(r, loopSrc, 1060 + DUCK.finisher.holdMs - 1), -DUCK.finisher.db, 0.2, 'the deeper finisher duck')
    let prev = duckDb(r, loopSrc, 990)
    for (let T = 990.5; T < 1600; T += 0.5) {
      const v = duckDb(r, loopSrc, T)
      assert.ok(Math.abs(v - prev) < 2, `no jump at ${T} ms (${prev.toFixed(2)} -> ${v.toFixed(2)} dB)`)
      prev = v
    }
    assert.ok(duckDb(r, loopSrc, 1060 + DUCK.finisher.holdMs + DUCK.finisher.releaseMs) > -0.4, 'recovered')
  })

  test('the swing ducks too (the growl it releases is still sounding)', () => {
    const r = twice((e) => {
      const g = e.play('growl', 100)
      e.stop(g, 1000)
      e.play('bapSwing', 1000)
    })
    near(duckDb(r, loopSrc, 1000 + DUCK.swing.attackMs * 2), -DUCK.swing.db, 0.5, 'the releasing growl')
  })

  test("Cash's grumble back (guardUp) dips the crowd while it speaks, never the player's growl", () => {
    const d = REPLY_DUCK
    assert.ok(LAYERS.guardUp?.some((l) => l.cue === 'catGrumble' && l.duck === d), "guardUp's grumble carries the reply duck")
    assert.ok(!(d.targets as readonly string[]).includes('growl'), 'the growl is not a target')
    const react = (s: FakeNode): boolean => /^cash\.(mrrp|mek|mrr|squall)/.test(clipOf(s))
    const grumble = (s: FakeNode): boolean => clipOf(s).startsWith('cash.grumble')
    const crowd = (s: FakeNode): boolean => clipOf(s).startsWith('crowd.')
    const r = twiceReply((e) => {
      e.play('growl', 100)
      e.play('spectatorOoh', 800)
      e.play('cashReact', 990)
      e.play('guardUp', 1000)
      // the player re-presses the growl for the next bap while Cash grumbles (classic): it must come in whole
      e.play('growl', 1200)
    })
    near(duckDb(r, crowd, 995), 0, 0.01, 'the crowd before the grumble')
    near(duckDb(r, crowd, 1000 + 2 * d.attackMs), -d.db, 0.1, 'the crowd as Cash grumbles')
    near(duckDb(r, loopSrc, 1000 + 2 * d.attackMs), 0, 1e-6, 'the held growl')
    near(duckDb(r, loopSrc, 1000 + d.holdMs, 1), 0, 1e-6, 'the re-pressed growl')
    near(duckDb(r, react, 1050), 0, 1e-6, "Cash's reaction (not a target)")
    near(duckDb(r, grumble, 1200), 0, 1e-6, 'the grumble itself (its own play)')
  })

  test("one mouth: Cash's phrase starts as his grumble ends (a 60 ms fade, silent at the onset); Mango's voice and the growl play on", () => {
    const pb = { duration: PHRASES.seconds, sampleRate: 44100, length: Math.round(PHRASES.seconds * 44100), numberOfChannels: 1, getChannelData: () => new Float32Array(1) } as unknown as AudioBuffer
    setPhraseBankForTest({ buffer: pb, delay: 0.001 })
    try {
      assert.deepEqual(CUES.cashPhrase.mouth, CASH_MOUTH)
      const run = (phrase: boolean): FakeNode[] => {
        const { ctx, nodes } = fakeOffline()
        const orig = ctx.createBufferSource.bind(ctx)
        ;(ctx as unknown as { createBufferSource: () => FakeNode }).createBufferSource = () => {
          const s = orig() as unknown as FakeNode
          s.start = (when = 0, offset = 0) => {
            s.started = when
            ;(s as { off?: number }).off = offset
          }
          return s as never
        }
        const e = createAudio({ context: ctx, storageKey: null })
        e.play('growl', 100)
        e.play('guardUp', 1000)
        e.play('catGrumble', 1010, { who: 'mango' })
        if (phrase) e.play('cashPhrase', 1300, { take: 3 })
        return nodes.filter((n) => n.kind === 'source' && n.started !== undefined)
      }
      const r = { on: run(true), off: run(false) }
      const cash = (s: FakeNode): boolean => clipOf(s).startsWith('cash.grumble')
      const mango = (s: FakeNode): boolean => clipOf(s).startsWith('mango.grumble')
      near(duckDb(r, cash, 1300 - MOUTH_FADE_MS - 5), 0, 0.01, "Cash's grumble before the fade")
      const at = pathGain(r.on.filter(cash)[0]!, 1.3005)
      assert.ok(at < 1e-6, `silent at the phrase onset (${at})`)
      near(duckDb(r, loopSrc, 1350), 0, 0.01, "the player's growl")
      const m = r.on.filter(mango)[0]!
      assert.ok(pathGain(m, 1.35) > 0, "Mango's grumble sounds on")
    } finally {
      setPhraseBankForTest(null)
    }
  })

  test("one mouth for Mango: his taunt never sounds over the player's growl (skipped over it, silenced by it)", () => {
    assert.deepEqual(CUES.mangoTaunt.yieldsTo, ['growl'])
    const run = (script: Script): FakeNode[] => {
      const { ctx, nodes } = fakeOffline()
      const orig = ctx.createBufferSource.bind(ctx)
      ;(ctx as unknown as { createBufferSource: () => FakeNode }).createBufferSource = () => {
        const s = orig() as unknown as FakeNode
        s.start = (when = 0, offset = 0) => {
          s.started = when
          ;(s as { off?: number }).off = offset
        }
        return s as never
      }
      script(createAudio({ context: ctx, storageKey: null }))
      return nodes.filter((n) => n.kind === 'source' && n.started !== undefined)
    }
    const taunt = (s: FakeNode): boolean => clipOf(s).startsWith('mango.grumble')
    // the growl held first: the taunt does not start
    assert.equal(run((e) => {
      e.play('growl', 100)
      assert.equal(e.play('mangoTaunt', 300, { durMs: 320 }), null)
    }).filter(taunt).length, 0)
    // the taunt asked for first (at chew start, for 80 ms later), the growl pressed before it begins: it never sounds
    const early = run((e) => {
      e.play('mangoTaunt', 480, { durMs: 320 })
      e.play('growl', 440)
    })
    for (const s of early.filter(taunt)) for (const T of [0.49, 0.6, 0.75]) assert.ok(pathGain(s, T) < 1e-6, `silent at ${T}`)
    // the taunt sounding, then the growl: it fades out from the press (60 ms), the growl whole
    const late = run((e) => {
      e.play('mangoTaunt', 100, { durMs: 320 })
      e.play('growl', 250)
    })
    const t = late.filter(taunt)[0]!
    assert.ok(pathGain(t, 0.24) > 0.01, 'the taunt before the press')
    assert.ok(pathGain(t, 0.25 + MOUTH_FADE_MS / 1000 + 0.002) < 1e-6, 'gone 60 ms after it')
    assert.ok(pathGain(late.filter(loopSrc)[0]!, 0.6) > 0.01, 'the growl plays')
  })

  test("Cash's grumble waits for Mango's hurt to end, at most its maxMs; without a hurt it starts on the guard", () => {
    const after = LAYERS.guardUp!.find((l) => l.cue === 'catGrumble')!.after!
    assert.ok(after.cues.includes('mangoHurt') && after.maxMs <= 600)
    const starts = (script: Script): { grumble: number; hurt: number | undefined } => {
      const src = twice(script, []).on
      const g = src.find((s) => clipOf(s).startsWith('cash.grumble'))
      const h = src.find((s) => clipOf(s).startsWith('mango.hurt'))
      assert.ok(g?.started !== undefined, 'the grumble plays')
      return { grumble: g.started, hurt: h?.started }
    }
    // an offline context: sim ms 0 is ctx 0 s
    const alone = starts((e) => {
      e.play('collarTick', 900)
      e.play('guardUp', 930)
    })
    near(alone.grumble * 1000, 930, 0.01, 'without a hurt: on the guard (ms)')
    const hurt = starts((e) => {
      e.play('mangoHurt', 900)
      e.play('guardUp', 930)
    })
    assert.ok(hurt.hurt !== undefined)
    const wait = (hurt.grumble - hurt.hurt) * 1000
    assert.ok(wait >= 300 && wait <= 30 + after.maxMs + 1e-6, `the grumble starts ${wait.toFixed(0)} ms after the hurt`)
  })

  test("the street comes back when Cash's phrase is cut early (a bap), not at the phrase's planned end", () => {
    const pb = { duration: PHRASES.seconds, sampleRate: 44100, length: Math.round(PHRASES.seconds * 44100), numberOfChannels: 1, getChannelData: () => new Float32Array(1) } as unknown as AudioBuffer
    setPhraseBankForTest({ buffer: pb, delay: 0.001 })
    try {
      const street = (s: FakeNode): boolean => s.buffer !== SPRITE && s.buffer !== pb && s.loop === true
      const run = (cut: boolean): { on: FakeNode[]; off: FakeNode[] } =>
        twice((e) => {
          e.startAmbience()
          const h = e.play('cashPhrase', 1000, { take: 5 }) // 1737 ms: planned to end at 2737
          if (cut) e.stop(h, 1500)
        }, ['cashPhrase'])
      const whole = run(false)
      const cut = run(true)
      near(duckDb(whole, street, 1400), -VOICE_DUCK.db, 0.1, 'under the phrase')
      near(duckDb(cut, street, 1400), -VOICE_DUCK.db, 0.1, 'under the phrase, before the cut')
      near(duckDb(whole, street, 2400), -VOICE_DUCK.db, 0.1, 'held to the end of a whole phrase')
      // cut at 1500 (a 25 ms fade): back within 0.4 dB one release later, as after a phrase that ends there
      assert.ok(duckDb(cut, street, 1530 + VOICE_DUCK.releaseMs) > -0.4, `the street back after the cut (${duckDb(cut, street, 1530 + VOICE_DUCK.releaseMs).toFixed(2)} dB)`)
      near(duckDb(cut, street, 2400), 0, 0.05, 'whole again long before the planned end')
    } finally {
      setPhraseBankForTest(null)
    }
  })

  test('a rematch (stopAll) clears the ducks', () => {
    const r = twice((e) => {
      e.play('bapHit', 1000, { n: 2 })
      e.stopAll(1010)
      e.play('cashReact', 1020)
    })
    near(duckDb(r, (s) => clipOf(s).startsWith('cash.'), 1030), 0, 1e-6, 'a voice after the rematch')
  })
})
