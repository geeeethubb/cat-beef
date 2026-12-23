// V2 chew voice: whole recorded phrases (pattern.ts phrasePlan) and their jaw annotations (samples/phrases.ts).
// The tell stays silence, one phrase per breath, no overlap with Mango's grumble, deterministic per seed; every
// take is annotated at 10 ms with peaks inside the voiced part and a closure at its end; the phrase synth plays a
// take at native speed with no smack, and the chew is silent (never synthesized) without the recordings.
import { afterEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { PHRASE_LENGTHS, jawTrack } from '../src/audio/chew.ts'
import { CUES } from '../src/audio/cues.ts'
import { audioDebugLog, clearAudioDebug, setAudioDebug } from '../src/audio/debug.ts'
import { createAudio } from '../src/audio/engine.ts'
import { PHRASE_TIMING, phraseJoin, phrasePlan, type ChewPhrase } from '../src/audio/pattern.ts'
import { setPhraseBankForTest } from '../src/audio/phrasebank.ts'
import { PHRASES } from '../src/audio/samples/phrases.ts'
import { round as R, bap as BAP } from '../src/tuning.ts'

const T = PHRASE_TIMING
const durations = [BAP.resumeMinMs, 700, 850, 1000, R.chewMinMs, 1350, 1500, 1650, 1777, R.chewMaxMs, 2400]

describe('phrasePlan', () => {
  for (const mode of ['B', 'C'] as const)
    for (const seed of [1, 2, 3, 7, 11, 42, 1234])
      for (const d of durations)
        for (const taunt of [false, true]) {
          test(`${mode} seed ${seed}, ${d} ms${taunt ? ', Mango taunts' : ''}`, () => {
            const start = 5000
            const tell = start + d
            const p = phrasePlan(start, d, seed, PHRASE_LENGTHS, { mode, tauntAt: taunt ? start + 80 : null, avoid: seed % PHRASE_LENGTHS.length })
            assert.deepEqual(phrasePlan(start, d, seed, PHRASE_LENGTHS, { mode, tauntAt: taunt ? start + 80 : null, avoid: seed % PHRASE_LENGTHS.length }), p, 'deterministic')
            if (d >= 700) assert.ok(p.phrases.length >= 1, 'Cash speaks in every chew long enough for a phrase')
            assert.ok(p.phrases.length <= (mode === 'C' ? 2 : 1), 'B: one phrase, C: at most two')
            let prevEnd = p.mango ? p.mango.t + p.mango.durMs : -Infinity
            if (p.mango) assert.ok(p.mango.t >= start && p.mango.durMs <= 400, 'Mango: short')
            for (const [k, ph] of p.phrases.entries()) {
              const take = PHRASE_LENGTHS[ph.take]!
              assert.ok(ph.t >= start, 'inside the chew')
              assert.ok(ph.t >= prevEnd + (k === 0 && p.mango ? T.answerMs - 1e-9 : 0), 'no overlap: Mango leaves Cash room, one phrase per breath')
              if (k > 0) assert.ok(ph.t - prevEnd >= T.breathMs[0] - 1e-9, 'a breath between phrases')
              assert.ok(ph.durMs <= take.durMs + 1e-9, 'never longer than the take')
              const end = ph.t + ph.durMs
              assert.ok(end <= tell - 10 + 1e-9, `the tell is silence (ends ${tell - end} ms before it)`)
              if (ph.fadeMs === 0) {
                assert.equal(ph.durMs, take.durMs, 'a phrase that ends on its own plays whole')
              } else {
                assert.ok(ph.durMs < take.durMs, 'a fade only when the take is longer than the room')
                assert.ok(ph.fadeMs >= 20 && ph.fadeMs <= ph.durMs)
              }
              prevEnd = end
            }
            if (mode === 'C' && p.phrases.length === 2) assert.notEqual(p.phrases[0]!.take, p.phrases[1]!.take, 'C: two different phrases')
          })
        }

  test('the opening phrase starts at once (a bap that cuts the chew early still cuts Cash off mid-yowl)', () => {
    for (const d of durations) {
      const p = phrasePlan(1000, d, 7, PHRASE_LENGTHS)
      if (p.phrases.length) assert.ok(p.phrases[0]!.t <= 1000 + T.leadMs + T.maxDelayMs, `${d}: starts by ${p.phrases[0]!.t - 1000} ms`)
    }
    for (const d of [R.chewMinMs, 1500, R.chewMaxMs]) assert.equal(phrasePlan(1000, d, 3, PHRASE_LENGTHS).phrases[0]!.t, 1000 + T.leadMs)
  })

  test('a chew leaves little silence before the tell: a snug take, or a longer one faded', () => {
    let worst = 0
    for (let d = R.chewMinMs; d <= R.chewMaxMs; d += 25)
      for (const seed of [1, 2, 3, 4, 5]) {
        const p = phrasePlan(0, d, seed, PHRASE_LENGTHS)
        const ph = p.phrases[p.phrases.length - 1]!
        worst = Math.max(worst, d - (ph.t + ph.durMs))
      }
    assert.ok(worst <= T.snugMs + T.tailMs + 1e-9, `worst silence before the tell ${worst} ms`)
  })

  test('a chew longer than any take (a slower mode): B takes a second breath rather than open the silence early', () => {
    const longest = Math.max(...PHRASE_LENGTHS.map((k) => k.durMs))
    for (const d of [3000, 3400, 4000, 4600, 6000])
      for (const seed of [1, 2, 3, 7, 11]) {
        for (const mode of ['B', 'C'] as const) {
          const p = phrasePlan(0, d, seed, PHRASE_LENGTHS, { mode })
          assert.deepEqual(phrasePlan(0, d, seed, PHRASE_LENGTHS, { mode }), p, 'deterministic')
          assert.ok(d - T.leadMs - T.tailMs > longest + T.snugMs + T.maxDelayMs, 'longer than one take can fill')
          assert.ok(p.phrases.length >= 2 && p.phrases.length <= 4, `${d} ms, seed ${seed}: ${p.phrases.length} breaths`)
          const ph = p.phrases as ChewPhrase[]
          for (let k = 1; k < ph.length; k++) {
            assert.notEqual(ph[k]!.take, ph[k - 1]!.take, 'another take each breath')
            assert.ok(ph[k]!.t - (ph[k - 1]!.t + ph[k - 1]!.durMs) >= T.breathMs[0] - 1e-9, 'a breath between them')
          }
          for (const x of ph.slice(0, -1)) assert.equal(x.fadeMs, 0, 'whole takes, all but the last')
          const last = ph[ph.length - 1]!
          const gap = d - (last.t + last.durMs)
          assert.ok(gap >= 10 - 1e-9 && gap <= T.snugMs + T.tailMs + 1e-9, `${d} ms, seed ${seed}: ${gap} ms of silence before the tell`)
        }
      }
    // a classic chew never needs it, nor the loss gloat (2.6 s: one long yowl)
    for (let d = R.chewMinMs; d <= R.chewMaxMs; d += 50) assert.equal(phrasePlan(0, d, 5, PHRASE_LENGTHS).phrases.length, 1)
    for (const seed of [7, 3, 11, 23, 42]) assert.equal(phrasePlan(0, 2600, seed * 7 + 5, PHRASE_LENGTHS).phrases.length, 1)
  })

  test('the next chew opens with another take when one fits', () => {
    for (const seed of [1, 2, 3, 7, 11]) {
      const a = phrasePlan(0, 1600, seed, PHRASE_LENGTHS)
      const b = phrasePlan(5000, 1600, seed + 1, PHRASE_LENGTHS, { avoid: a.phrases[0]!.take })
      assert.notEqual(b.phrases[0]!.take, a.phrases[0]!.take)
    }
  })
})

describe('the phrase takes', () => {
  test('every take is annotated every 10 ms: opening and rounding 0..1, peaks inside, a closure at its end', () => {
    assert.equal(PHRASES.stepMs, 10)
    assert.ok(PHRASES.takes.length >= 5)
    for (const t of PHRASES.takes) {
      const n = Math.ceil((t.dur * 1000) / PHRASES.stepMs)
      assert.ok(Math.abs(t.jaw.length - n) <= 1, `${t.id}: ${t.jaw.length} frames for ${t.dur} s`)
      assert.equal(t.round.length, t.jaw.length)
      for (const v of [...t.jaw, ...t.round]) assert.ok(v >= 0 && v <= 1)
      assert.ok(Math.max(...t.jaw) === 1, `${t.id}: opens fully once`)
      assert.ok(t.jaw[0]! <= 0.05 && t.jaw[t.jaw.length - 1]! <= 0.05, `${t.id}: starts and ends shut`)
      assert.ok(t.peaks.length >= 1 && t.peaks.every((ms) => ms > 0 && ms < t.dur * 1000), `${t.id}: peaks`)
      assert.ok(t.closures.length >= 1 && Math.abs(t.closures[t.closures.length - 1]! - t.dur * 1000) <= 20, `${t.id}: closes at its end`)
      assert.ok(t.f0 > 250 && t.f0 < 600, `${t.id}: a big tom's yowl as recorded (${t.f0} Hz)`)
      assert.equal(t.src, 'bsb-0903')
    }
  })

  test('the jaw track follows the phrase as planned: from its start, peaks in sim ms, a faded end', () => {
    const j = jawTrack({ t: 2000, take: 1, durMs: 600, fadeMs: 90 })
    assert.equal(j.t, 2000)
    assert.equal(j.end, 2600)
    assert.equal(j.fadeMs, 90)
    assert.equal(j.open, PHRASES.takes[1]!.jaw)
    assert.ok(j.peaks.every((ms) => ms >= 2000 && ms < 2600))
  })
})

/** A fake offline context that logs buffer sources (enough for the engine and the phrase synth). */
function fakeCtx(): { ctx: BaseAudioContext; starts: Array<{ when: number; offset?: number; duration?: number; rate: number }> } {
  const starts: Array<{ when: number; offset?: number; duration?: number; rate: number }> = []
  const param = (v = 0): Record<string, unknown> => {
    const p: Record<string, unknown> = { value: v, defaultValue: v }
    for (const m of ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'setTargetAtTime', 'cancelScheduledValues', 'setValueCurveAtTime']) p[m] = () => p
    return p
  }
  const node = (kind: string): Record<string, unknown> => {
    const n: Record<string, unknown> = { connect: () => undefined, disconnect: () => undefined, stop: () => undefined }
    n.start = (when = 0, offset?: number, duration?: number) => {
      if (kind === 'source') starts.push({ when, offset, duration, rate: (n.playbackRate as { value: number }).value })
    }
    return new Proxy(n, {
      get(t, k: string) {
        if (!(k in t)) t[k] = k === 'curve' || k === 'buffer' ? null : param(1)
        return t[k]
      },
      set(t, k: string, v) {
        t[k] = v
        return true
      },
    })
  }
  const ctx = {
    currentTime: 0,
    sampleRate: 48000,
    length: 48000 * 10,
    destination: node('dest'),
    startRendering: () => Promise.resolve(null),
    createGain: () => node('gain'),
    createBufferSource: () => node('source'),
    createBiquadFilter: () => node('filter'),
    createStereoPanner: () => node('pan'),
    createDynamicsCompressor: () => node('comp'),
    createWaveShaper: () => node('shaper'),
    createOscillator: () => node('osc'),
    createBuffer: (c: number, n: number, sr: number) => ({ numberOfChannels: c, length: n, sampleRate: sr, duration: n / sr, getChannelData: () => new Float32Array(n), copyToChannel: () => undefined }),
    createConstantSource: () => node('const'),
    createPeriodicWave: () => ({}),
  }
  return { ctx: ctx as unknown as BaseAudioContext, starts }
}

describe('cashPhrase through the engine', () => {
  afterEach(() => {
    setPhraseBankForTest(null)
    setAudioDebug(false)
    clearAudioDebug()
  })

  test('a take plays whole from its place in the sprite at rate 1, with no smack', () => {
    const buffer = { duration: PHRASES.seconds, sampleRate: 44100, length: Math.round(PHRASES.seconds * 44100), numberOfChannels: 1, getChannelData: () => new Float32Array(1) } as unknown as AudioBuffer
    setPhraseBankForTest({ buffer, delay: 0.001 })
    setAudioDebug(true)
    const { ctx, starts } = fakeCtx()
    const e = createAudio({ context: ctx, storageKey: null })
    const take = PHRASES.takes[2]!
    assert.ok(e.play('cashPhrase', 500, { take: 2 }))
    assert.equal(starts.length, 1, 'one source: the whole phrase')
    assert.ok(Math.abs(starts[0]!.offset! - (take.start + 0.001)) < 1e-9, 'from the take start plus the codec delay')
    assert.ok(Math.abs(starts[0]!.duration! - take.dur) < 1e-9, 'uncut')
    assert.equal(starts[0]!.rate, 1, 'native speed and pitch')
    const log = audioDebugLog().filter((l) => l.cue === 'cashPhrase')
    assert.equal(log.length, 1)
    assert.equal(log[0]!.src, 'recorded')
    assert.equal(log[0]!.take, take.id)
    assert.equal(log[0]!.rate, 1)
    assert.equal(log[0]!.smacks, 0)
  })

  test('the instant replay: a take at its slow motion, and one joined mid-take from where it has got to', () => {
    const buffer = { duration: PHRASES.seconds, sampleRate: 44100, length: Math.round(PHRASES.seconds * 44100), numberOfChannels: 1, getChannelData: () => new Float32Array(1) } as unknown as AudioBuffer
    setPhraseBankForTest({ buffer, delay: 0.001 })
    setAudioDebug(true)
    const { ctx, starts } = fakeCtx()
    const e = createAudio({ context: ctx, storageKey: null })
    const take = PHRASES.takes[3]!
    assert.ok(e.play('cashPhrase', 500, { take: 3, rate: 0.75 }))
    assert.ok(e.play('cashPhrase', 5000, { take: 3, rate: 0.75, fromMs: 400 }))
    assert.equal(starts.length, 2)
    assert.ok(Math.abs(starts[0]!.offset! - (take.start + 0.001)) < 1e-9, 'from its onset')
    assert.ok(Math.abs(starts[0]!.duration! - take.dur) < 1e-9, 'the whole take')
    assert.ok(Math.abs(starts[1]!.offset! - (take.start + 0.001 + 0.4)) < 1e-9, 'joined 400 ms into the take')
    assert.ok(Math.abs(starts[1]!.duration! - (take.dur - 0.4)) < 1e-9, 'the rest of it')
    for (const st of starts) assert.equal(st.rate, 0.75, 'at the replay speed')
    const log = audioDebugLog().filter((l) => l.cue === 'cashPhrase')
    assert.deepEqual(log.map((l) => l.rate), [0.75, 0.75])
    // in context time the take lasts dur / 0.75; the replay's sim time runs at 0.75 of it, so in sim time the take
    // spans its own length, as in play, and the jaw (on sim time) stays on it
    assert.ok(Math.abs(log[0]!.end - log[0]!.start - (take.dur * 1000) / 0.75) < 1, `${log[0]!.end - log[0]!.start} ms of context time`)
    assert.ok(Math.abs(log[1]!.end - log[1]!.start - ((take.dur - 0.4) * 1000) / 0.75) < 1)
  })

  test('phraseJoin: a phrase seen again after a silent catch-up is joined where its take has got to', () => {
    const p: ChewPhrase = { t: 1000, take: 0, durMs: 1200, fadeMs: 0 }
    assert.equal(phraseJoin(p, 950), 0, 'not begun: at its own time')
    assert.equal(phraseJoin(p, 1000), 0)
    assert.equal(phraseJoin(p, 1450), 450, 'mid-take: from there')
    assert.equal(phraseJoin(p, 1000 + 1200 - PHRASE_TIMING.joinMinMs), 1200 - PHRASE_TIMING.joinMinMs)
    assert.equal(phraseJoin(p, 1000 + 1200 - PHRASE_TIMING.joinMinMs + 1), null, 'too little left')
    assert.equal(phraseJoin(p, 4000), null, 'over')
  })

  test('without the phrases the chew is silent and the log says why', () => {
    setPhraseBankForTest(null)
    setAudioDebug(true)
    const { ctx, starts } = fakeCtx()
    const e = createAudio({ context: ctx, storageKey: null })
    assert.equal(e.play('cashPhrase', 500, { take: 0 }), null)
    assert.equal(starts.length, 0)
    const log = audioDebugLog().filter((l) => l.cue === 'cashPhrase')
    assert.equal(log[0]?.src, 'silent')
    assert.equal(log[0]?.skipped, 'phrases')
    assert.equal(CUES.cashPhrase.needs, 'phrases')
    assert.equal(CUES.cashPhrase.pitchVar, 0, 'no pitch variation: native')
  })
})
