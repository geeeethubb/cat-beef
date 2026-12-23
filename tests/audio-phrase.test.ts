// V2 chew voice: whole recorded phrases (pattern.ts phrasePlan) and their jaw annotations (samples/phrases.ts).
// The tell stays silence, one phrase per breath, no overlap with Mango's grumble, deterministic per seed; every
// take is annotated at 10 ms with peaks inside the voiced part and a closure at its end; the phrase synth plays a
// take at native speed with no smack, and the chew is silent (never synthesized) without the recordings.
import { afterEach, beforeEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { PHRASE_LENGTHS, PHRASE_QUEUE, PhraseQueue, jawTrack, type PhrasePort } from '../src/audio/chew.ts'
import { CUES } from '../src/audio/cues.ts'
import { audioDebugLog, clearAudioDebug, setAudioDebug } from '../src/audio/debug.ts'
import { createAudio } from '../src/audio/engine.ts'
import { PHRASE_TIMING, phraseJoin, phrasePlan, type ChewPhrase } from '../src/audio/pattern.ts'
import { setPhraseBankForTest } from '../src/audio/phrasebank.ts'
import { PHRASES } from '../src/audio/samples/phrases.ts'
import { round as R, bap as BAP } from '../src/tuning.ts'

const T = PHRASE_TIMING
const durations = [400, 520, BAP.resumeMinMs, 700, 850, 1000, R.chewMinMs, 1350, 1500, 1650, 1777, R.chewMaxMs, 2400]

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
            if (d >= 400) assert.ok(p.phrases.length >= 1, 'Cash speaks in every chew long enough for a phrase')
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
                const cap = d <= T.shortChewMs ? T.maxCutShort : T.maxCut
                assert.ok((take.durMs - ph.durMs) / take.durMs <= cap + 1e-9, `a faded take loses at most ${cap * 100} % (${take.durMs - ph.durMs} of ${take.durMs} ms)`)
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
    assert.ok(worst <= T.silenceMs + 1e-9, `worst silence before the tell ${worst} ms`)
  })

  test('a whole take whenever one fits (V2 review: 40 of 117 phrases were faded, by up to 26 %)', () => {
    // every room a chew of the classic mode can leave Cash: chews of 1.2-1.9 s with and without Mango's taunt (at
    // 80 ms, or 180-440 ms into a later chew), resumes from 600 ms, each with every take of the last chew avoided
    const lengths = PHRASE_LENGTHS.map((k) => k.durMs)
    const reach = T.silenceMs - T.endMs + T.maxDelayMs
    let n = 0
    let faded = 0
    let worstCut = 0
    for (let d = BAP.resumeMinMs; d <= R.chewMaxMs; d += 10)
      for (const tauntAt of [null, 80, 180, 310, 440])
        for (let avoid = -1; avoid < lengths.length; avoid++) {
          const p = phrasePlan(0, d, d * 7 + avoid, PHRASE_LENGTHS, { tauntAt, avoid })
          assert.ok(p.phrases.length === 1, `${d} ms, taunt ${tauntAt}, avoid ${avoid}: one phrase`)
          const ph = p.phrases[0]!
          const from = p.mango ? p.mango.t + p.mango.durMs + T.answerMs : T.leadMs
          const room = d - T.endMs - from
          n++
          if (ph.fadeMs > 0) {
            faded++
            assert.ok(!lengths.some((l) => l <= room && room - l <= reach), `${d} ms: faded although a whole take fits ${room} ms`)
            assert.ok(room < Math.min(...lengths), `${d} ms: faded only when the room (${room} ms) is shorter than every take`)
            worstCut = Math.max(worstCut, 1 - ph.durMs / lengths[ph.take]!)
          } else assert.equal(ph.durMs, lengths[ph.take], 'whole')
        }
    assert.ok(worstCut <= T.maxCutShort + 1e-9, `worst cut ${worstCut}`)
    // only the shortest resumes (600-670 ms: room for less than take 3's 622 ms) leave no whole take
    assert.equal(faded, 8 * 5 * 8, `${faded} of ${n} faded`)
  })

  test("Mango's taunt moves earlier rather than leave Cash a faded phrase, and stays quiet only when even that fails", () => {
    // loss seed 7's last chew (10350 ms, 1428 ms long): Mango at 412 ms left Cash 616 ms, short of every take
    const p = phrasePlan(10350, 1428, 1, PHRASE_LENGTHS, { tauntAt: 10762 })
    assert.ok(p.mango, 'Mango still taunts')
    assert.ok(p.mango!.t < 10762 && p.mango!.t >= 10350 + T.tauntEarliestMs, `earlier: at ${p.mango!.t}`)
    assert.equal(p.phrases[0]!.fadeMs, 0, "Cash's phrase whole")
    // a taunt that already leaves room stays where it was
    const q = phrasePlan(0, 1900, 1, PHRASE_LENGTHS, { tauntAt: 300 })
    assert.equal(q.mango!.t, 300)
    // too short a chew for both: Cash alone
    const r = phrasePlan(0, 900, 1, PHRASE_LENGTHS, { tauntAt: 300 })
    assert.equal(r.mango, null)
    assert.equal(r.phrases[0]!.fadeMs, 0)
  })

  test('C: the second phrase is whole too, and fills the rest after a short breath (it once played 48 % of a take)', () => {
    for (let d = R.chewMinMs; d <= R.chewMaxMs; d += 25)
      for (const seed of [1, 2, 3, 7, 11]) {
        const p = phrasePlan(0, d, seed, PHRASE_LENGTHS, { mode: 'C' })
        const cap = d <= T.shortChewMs ? T.maxCutShort : T.maxCut
        for (const ph of p.phrases) assert.ok(ph.fadeMs === 0 || 1 - ph.durMs / PHRASE_LENGTHS[ph.take]!.durMs <= cap + 1e-9, `${d} ms, seed ${seed}: take ${ph.take} plays ${ph.durMs} ms`)
        if (p.phrases.length === 2) {
          const gap = p.phrases[1]!.t - (p.phrases[0]!.t + p.phrases[0]!.durMs)
          assert.ok(gap >= T.breathMs[0] - 1e-9 && gap <= T.breathMs[1] + 1e-9, `${d} ms: a breath of ${gap} ms`)
        }
      }
  })

  test('a chew longer than any take (a slower mode): B takes a second breath rather than open the silence early', () => {
    const longest = Math.max(...PHRASE_LENGTHS.map((k) => k.durMs))
    for (const d of [3000, 3400, 4000, 4600, 6000])
      for (const seed of [1, 2, 3, 7, 11]) {
        for (const mode of ['B', 'C'] as const) {
          const p = phrasePlan(0, d, seed, PHRASE_LENGTHS, { mode })
          assert.deepEqual(phrasePlan(0, d, seed, PHRASE_LENGTHS, { mode }), p, 'deterministic')
          assert.ok(d - T.leadMs - T.endMs > longest + T.silenceMs - T.endMs + T.maxDelayMs, 'longer than one take can fill')
          assert.ok(p.phrases.length >= 2 && p.phrases.length <= 4, `${d} ms, seed ${seed}: ${p.phrases.length} breaths`)
          const ph = p.phrases as ChewPhrase[]
          for (let k = 1; k < ph.length; k++) {
            assert.notEqual(ph[k]!.take, ph[k - 1]!.take, 'another take each breath')
            assert.ok(ph[k]!.t - (ph[k - 1]!.t + ph[k - 1]!.durMs) >= T.breathMs[0] - 1e-9, 'a breath between them')
          }
          for (const x of ph.slice(0, -1)) assert.equal(x.fadeMs, 0, 'whole takes, all but the last')
          const last = ph[ph.length - 1]!
          const gap = d - (last.t + last.durMs)
          assert.ok(gap >= T.endMs - 1e-9 && gap <= T.silenceMs + 1e-9, `${d} ms, seed ${seed}: ${gap} ms of silence before the tell`)
        }
      }
    // a classic chew never needs it, nor the loss gloat (2.6 s: one long yowl)
    for (let d = R.chewMinMs; d <= R.chewMaxMs; d += 50) assert.equal(phrasePlan(0, d, 5, PHRASE_LENGTHS).phrases.length, 1)
    for (const seed of [7, 3, 11, 23, 42]) assert.equal(phrasePlan(0, 2600, seed * 7 + 5, PHRASE_LENGTHS).phrases.length, 1)
  })

  test('the next chew opens with another take when one fits whole; a whole take repeated beats a faded one', () => {
    for (const d of [1250, 1350, 1800])
      for (const seed of [1, 2, 3, 7, 11]) {
        const a = phrasePlan(0, d, seed, PHRASE_LENGTHS)
        const b = phrasePlan(5000, d, seed + 1, PHRASE_LENGTHS, { avoid: a.phrases[0]!.take })
        assert.notEqual(b.phrases[0]!.take, a.phrases[0]!.take, `${d} ms`)
        assert.equal(b.phrases[0]!.fadeMs, 0)
      }
    // 1600 ms: only take 0 (1.44 s) fits whole; it plays again rather than take 5 (1.74 s) losing 10 %
    const a = phrasePlan(0, 1600, 1, PHRASE_LENGTHS)
    assert.equal(a.phrases[0]!.take, 0)
    const b = phrasePlan(5000, 1600, 2, PHRASE_LENGTHS, { avoid: 0 })
    assert.deepEqual([b.phrases[0]!.take, b.phrases[0]!.fadeMs], [0, 0])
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

describe('PhraseQueue: a phrase owed a voice is joined where its take has got to', () => {
  /** A port that logs every play and drops it (returns null) while `drop` says so. */
  const port = (drop: (at: number) => boolean = () => false) => {
    const plays: { at: number; params: Record<string, unknown> }[] = []
    let id = 1
    const p: PhrasePort = {
      play(cue, at, params) {
        assert.equal(cue, 'cashPhrase')
        if (drop(at)) return null
        plays.push({ at, params: { ...params } })
        return { id: id++ }
      },
    }
    return { p, plays }
  }
  const ph: ChewPhrase = { t: 1000, take: 5, durMs: 1737, fadeMs: 0 }

  test('on time: played aheadMs before its own time, from its onset, once', () => {
    const q = new PhraseQueue()
    const { p, plays } = port()
    q.set([ph])
    for (let t = 0; t < 3000; t += 16) q.update(t, p)
    assert.equal(plays.length, 1)
    assert.ok(plays[0]!.at === 1000 && plays[0]!.params.fromMs === undefined)
    assert.deepEqual([plays[0]!.params.take, plays[0]!.params.durMs, plays[0]!.params.fadeMs], [5, 1737, 0])
  })

  test('a long frame over its onset: joined from where the jaw is, not dropped (it used to lose the whole yowl)', () => {
    const q = new PhraseQueue()
    const { p, plays } = port()
    q.set([ph])
    q.update(850, p)
    q.update(1180, p) // a 330 ms frame
    assert.equal(plays.length, 1)
    assert.deepEqual([plays[0]!.at, plays[0]!.params.fromMs], [1180, 180])
    // a little late (within lateMs): from its onset, and the engine sounds it at once
    const q2 = new PhraseQueue()
    const b = port()
    q2.set([ph])
    q2.update(1000 + PHRASE_QUEUE.lateMs - 5, b.p)
    assert.deepEqual([b.plays[0]!.at, b.plays[0]!.params.fromMs], [1000, undefined])
  })

  test('a dropped play (muted, the context or the recording not ready) is offered again every retryMs and joins', () => {
    const q = new PhraseQueue()
    let muted = true
    const { p, plays } = port(() => muted)
    q.set([ph])
    for (let t = 0; t <= 1500; t += 16) q.update(t, p)
    assert.equal(plays.length, 0, 'nothing while muted')
    assert.equal(q.pending, ph, 'owed')
    muted = false
    let t = 1504
    for (; plays.length === 0 && t < 3000; t += 16) q.update(t, p)
    assert.equal(plays.length, 1, 'unmuted: it sounds')
    const j = plays[0]!
    assert.ok(t - 16 - 1504 <= PHRASE_QUEUE.retryMs + 16, `within a retry (${t - 16 - 1504} ms)`)
    assert.equal(j.params.fromMs, j.at - 1000, 'from where the take has got to')
    assert.equal(q.pending, null)
    for (; t < 4000; t += 16) q.update(t, p)
    assert.equal(plays.length, 1, 'once')
  })

  test('too little of it left, or the chew cut: never rejoined', () => {
    const q = new PhraseQueue()
    let drop = true
    const { p, plays } = port(() => drop)
    q.set([ph])
    for (let t = 0; t <= 1000 + 1737 - PHRASE_TIMING.joinMinMs + 30; t += 16) q.update(t, p)
    drop = false
    for (let t = 2600; t < 4000; t += 16) q.update(t, p)
    assert.equal(plays.length, 0, 'under joinMinMs left: silence, the jaw closes on its own')
    const q2 = new PhraseQueue()
    drop = true
    q2.set([ph])
    for (let t = 0; t <= 1200; t += 16) q2.update(t, p)
    q2.cancel(1210) // a bap cuts the chew
    drop = false
    for (let t = 1216; t < 4000; t += 16) q2.update(t, p)
    assert.equal(plays.length, 0, 'a cut chew stays cut')
  })

  test('a silent catch-up (no port) owes the phrase it lands in; the first frame with sound joins it', () => {
    const q = new PhraseQueue()
    const { p, plays } = port()
    q.set([ph, { t: 3200, take: 2, durMs: 729, fadeMs: 0 }])
    for (let t = 0; t <= 1400; t += 100) q.update(t, null)
    q.update(1412.5, p, { rate: 0.75 })
    assert.deepEqual([plays[0]!.at, plays[0]!.params.fromMs, plays[0]!.params.rate], [1412.5, 412.5, 0.75])
    for (let t = 1420; t < 4000; t += 16) q.update(t, p, { rate: 0.75 })
    assert.deepEqual(plays.map((x) => [x.at, x.params.take]), [[1412.5, 5], [3200, 2]])
  })

  test('through the engine: muted, no voice; unmuted mid-yowl, the rest of the take from where it has got to', () => {
    const buffer = { duration: PHRASES.seconds, sampleRate: 44100, length: Math.round(PHRASES.seconds * 44100), numberOfChannels: 1, getChannelData: () => new Float32Array(1) } as unknown as AudioBuffer
    setPhraseBankForTest({ buffer, delay: 0 })
    try {
      const { ctx, starts } = fakeCtx()
      const e = createAudio({ context: ctx, storageKey: null })
      const live: PhrasePort = { play: (cue, at, params) => e.play(cue as 'cashPhrase', at, params as never) }
      const q = new PhraseQueue()
      q.set([ph])
      e.setMuted(true)
      for (let t = 0; t <= 1300; t += 20) q.update(t, live)
      assert.equal(starts.length, 0, 'muted: nothing started')
      e.setMuted(false)
      for (let t = 1320; t <= 1500; t += 20) q.update(t, live)
      assert.equal(starts.length, 1)
      const take = PHRASES.takes[5]!
      const from = starts[0]!.offset! - take.start
      assert.ok(from > 0.3 && from < 0.45, `joined ${from} s into the take`)
      assert.ok(Math.abs(from + starts[0]!.duration! - take.dur) < 1e-9, 'the rest of it, to its planned end')
    } finally {
      setPhraseBankForTest(null)
    }
  })
})

describe('a pause under a phrase: the live clock comes back off the jaw, and the rest of the take is replayed from where the jaw is', () => {
  /** A fake live context (no startRendering): its clock, state, suspend and resume are the test's to move. */
  function fakeLive(): { ctx: BaseAudioContext; starts: ReturnType<typeof fakeCtx>['starts']; set(s: string): void; at(sec: number): void } {
    const f = fakeCtx()
    const c = f.ctx as unknown as Record<string, unknown>
    delete c.startRendering
    c.state = 'running'
    c.onstatechange = null
    c.baseLatency = 0
    c.resume = () => Promise.resolve()
    c.suspend = () => Promise.resolve()
    return {
      ctx: f.ctx,
      starts: f.starts,
      set(s) {
        c.state = s
        ;(c.onstatechange as (() => void) | null)?.()
      },
      at(sec) {
        c.currentTime = sec
      },
    }
  }

  const g = globalThis as unknown as { AudioContext?: unknown; fetch?: unknown }
  let saved: { AudioContext?: unknown; fetch?: unknown } = {}
  beforeEach(() => {
    saved = { AudioContext: g.AudioContext, fetch: g.fetch }
  })
  afterEach(() => {
    g.AudioContext = saved.AudioContext
    g.fetch = saved.fetch
    setPhraseBankForTest(null)
  })

  /** An engine unlocked on a fake live context, take 5 sounding from sim 1000 ms (ctx 1 s), frames to sim 1500. */
  function playing() {
    const buffer = { duration: PHRASES.seconds, sampleRate: 44100, length: Math.round(PHRASES.seconds * 44100), numberOfChannels: 1, getChannelData: () => new Float32Array(1) } as unknown as AudioBuffer
    setPhraseBankForTest({ buffer, delay: 0 })
    const L = fakeLive()
    g.AudioContext = function () {
      return L.ctx
    }
    g.fetch = undefined // the voice bank stays unloaded: no network in a unit test
    const e = createAudio({ storageKey: null })
    e.unlock()
    const sources = () => L.starts.filter((s) => s.offset !== undefined)
    const frame = (ms: number, ctxS?: number): void => {
      if (ctxS !== undefined) L.at(ctxS)
      e.syncClock(ms)
    }
    frame(0, 0)
    frame(1000, 1)
    const take = PHRASES.takes[5]!
    const h = e.play('cashPhrase', 1000, { take: 5, durMs: Math.round(take.dur * 1000), fadeMs: 0 })
    assert.ok(h, 'take 5 sounds')
    for (let t = 1020; t <= 1500; t += 20) frame(t, t / 1000)
    return { e, L, h, sources, frame, take }
  }

  test('suspended 20 ms after the sim stops, running 60 ms after it starts again: 40 ms behind, so replayed from the jaw', () => {
    const { e, L, h, sources, frame, take } = playing()
    assert.equal(sources().length, 1)
    // the pause at sim 1500: the context runs on 20 ms before its suspend takes effect
    e.suspend()
    L.at(1.52)
    L.set('suspended')
    // the resume: the sim runs on at once, the context only 60 ms later
    e.unlock()
    frame(1520)
    frame(1540)
    L.set('running')
    frame(1560)
    const s = sources()
    assert.equal(s.length, 2, 'the rest of the take, started again')
    assert.ok(Math.abs(s[1]!.when - 1.52) < 1e-9, 'at once')
    const from = s[1]!.offset! - take.start
    assert.ok(Math.abs(from - 0.56) < 1e-6, `from where the jaw is (560 ms in; the old voice was at 520): ${from}`)
    assert.ok(Math.abs(s[1]!.duration! - (take.dur - 0.56)) < 1e-3, 'to the end of the take')
    assert.equal(e.isPlaying(h), true, "the director's handle reaches the new voice")
    e.stop(h, 1700)
    assert.equal(e.isPlaying(h), false, 'and stops it')
  })

  test('a smaller error, a sim jump while the context runs (the instant replay) or a phrase nearly over starts nothing again', () => {
    const a = playing()
    a.e.suspend()
    a.L.at(1.51)
    a.L.set('suspended')
    a.e.unlock()
    a.frame(1520)
    a.L.set('running')
    a.frame(1520) // 10 ms behind
    assert.equal(a.sources().length, 1, '10 ms: left alone')
    a.frame(1540, 1.53)
    a.frame(5000, 1.55) // the replay's jump back or forward while the context runs: a re-snap, not a relock
    assert.equal(a.sources().length, 1)
    const b = playing()
    for (let t = 1520; t <= 2600; t += 20) b.frame(t, t / 1000) // take 5 ends at sim 2737
    b.e.suspend()
    b.L.at(2.62)
    b.L.set('suspended')
    b.e.unlock()
    b.frame(2620)
    b.L.set('running')
    b.frame(2660) // 40 ms behind, but under 200 ms of the take left
    assert.equal(b.sources().length, 1, 'too little left to replay')
    const c = playing()
    c.e.setMuted(true)
    c.e.suspend()
    c.L.at(1.52)
    c.L.set('suspended')
    c.e.unlock()
    c.frame(1520)
    c.L.set('running')
    c.frame(1560)
    assert.equal(c.sources().length, 1, 'muted: no one-shot starts')
  })
})
