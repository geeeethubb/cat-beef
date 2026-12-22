// Timing: outcomes and event logs never depend on frame rate, frame jitter or how far one
// advanceTo jumps; events carry input timestamps; late-delivered inputs are handled sanely.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { rules, round as tuning } from '../src/tuning.ts'
import { Round } from '../src/sim/round.ts'
import { Rng } from '../src/sim/rng.ts'
import { GestureRecognizer } from '../src/sim/gestures.ts'
import { ATTRACT, Bot, CLEAN_KO, FLINCH, LOSS, SPAM, TIE } from '../src/sim/bot.ts'
import { Harness, auditEvents, eventsOf, replay, simulate, sortByTime } from '../src/sim/simulate.ts'
import type { Player } from '../src/sim/simulate.ts'
import type { GameEvent, Input, RoundState } from '../src/sim/types.ts'

const END = 32000

/** 30, 60 and 120 Hz, two jitter patterns, and one single giant advanceTo. */
function steppings(endT: number): { name: string; stepMs: number | number[] }[] {
  const rng = new Rng(2024)
  const jitter = Array.from({ length: 1009 }, () => rng.range(1, 45))
  return [
    { name: '30 Hz', stepMs: 1000 / 30 },
    { name: '60 Hz', stepMs: 1000 / 60 },
    { name: '120 Hz', stepMs: 1000 / 120 },
    { name: 'jitter 1-45 ms', stepMs: jitter },
    { name: 'jitter 7/41/1/23', stepMs: [7, 41, 1, 23] },
    { name: 'one advanceTo', stepMs: endT },
  ]
}

/** Runs the same seed and inputs at every stepping and asserts identical event logs and final state. */
function assertGridFree(seed: number, inputs: readonly Input[], label: string, endT = END): GameEvent[] {
  let reference: { events: GameEvent[]; state: RoundState } | null = null
  for (const { name, stepMs } of steppings(endT)) {
    const run = simulate({ seed, inputs, stepMs, endT })
    assert.deepEqual(auditEvents(run.events), [], `${label} @ ${name}`)
    if (!reference) reference = run
    else {
      assert.deepEqual(run.events, reference.events, `${label}: events differ at ${name}`)
      assert.deepEqual(run.state, reference.state, `${label}: state differs at ${name}`)
    }
  }
  return reference?.events ?? []
}

/** A scripted player that reacts to events with inputs at absolute times (like the Bot, plus cancels). */
class Script implements Player {
  ex = 0
  /** The rich script's one bap into the guard is planned. */
  guarded = false
  private queue: Input[] = []
  private lastG = 0
  private readonly react: (e: GameEvent, s: Script) => void

  constructor(react: (e: GameEvent, s: Script) => void) {
    this.react = react
  }

  gesture(): number {
    return ++this.lastG
  }

  at(t: number, kind: 'press' | 'release' | 'cancel', g: number): void {
    this.queue = sortByTime([...this.queue, { kind, t, g }])
  }

  swipe(t: number, g = this.gesture(), left = 40): void {
    this.queue = sortByTime([...this.queue, { kind: 'swipe', t, g, left }])
  }

  step(_state: RoundState, events: readonly GameEvent[], t: number): Input[] {
    for (const e of events) {
      if (e.type === 'chewStart') this.ex = e.ex
      this.react(e, this)
    }
    const due = this.queue.filter((i) => i.t <= t)
    this.queue = this.queue.filter((i) => i.t > t)
    return due
  }
}

/**
 * Touches every rule: a cancelled growl then a banked one (let go before the gold zone), a late strike inside the
 * grace, a double counter with a missed finisher, a swipe gesture lifting in the counter, a tap in the counter
 * grace, a hold carried from recover into the chew, a flinch (Cash's cheap shot), a landed bap, a bap into the
 * raised guard (blocked, his cheap shot), the tell of the resumed chew and a swipe after its close (Mango is
 * struck at the close on his last nerve: a KO loss, so that swipe finds the round over).
 */
function rich(e: GameEvent, s: Script): void {
  const bapAt = (t: number): void => {
    const g = s.gesture()
    s.at(t, 'press', g)
    s.at(t + rules.charge + 300, 'release', g)
  }
  if (e.type === 'chewStart') {
    const tell = e.t + e.durationMs
    if (e.ex === 0) {
      const a = s.gesture()
      s.at(e.t + 30, 'press', a)
      s.at(e.t + 300, 'cancel', a)
      const b = s.gesture()
      s.at(e.t + 350, 'press', b)
      s.at(e.t + 800, 'release', b)
      s.swipe(tell + 430)
    } else if (e.ex === 1) s.swipe(tell + 200)
    else if (e.ex === 2) {
      // the dodge with a gesture that pressed first, lifting in the counter (no tap)
      const k = s.gesture()
      s.at(tell + 150, 'press', k)
      s.swipe(tell + 200, k)
      s.at(tell + 280, 'release', k)
    } else if (e.ex === 3) s.swipe(tell - 50)
    else if (e.ex === 4) bapAt(e.t + 40)
    else s.swipe(tell + 160 + (e.ex % 3) * 70)
  }
  if (e.type === 'guardUp' && s.ex === 4 && !s.guarded) {
    s.guarded = true
    bapAt(e.t + 30)
  }
  if (e.type === 'chewResume' && e.ex === 4) s.swipe(e.t + e.durationMs + 461)
  if (e.type === 'dodge') {
    const tapAt = (dt: number): void => {
      const g = s.gesture()
      s.at(e.t + dt, 'press', g)
      s.at(e.t + dt + 30, 'release', g)
    }
    if (s.ex === 1) [100, 250].forEach(tapAt)
    else if (s.ex === 2) tapAt(601)
    else if (s.ex >= 5 && s.ex % 2 === 0) tapAt(300)
  }
  if (e.type === 'finisherOpen' && s.ex === 1) {
    const g = s.gesture()
    s.at(e.t + 150, 'press', g)
    s.at(e.t + 350, 'release', g)
  }
  if (e.type === 'exchangeEnd' && e.ex === 2) {
    const g = s.gesture()
    s.at(e.t + 200, 'press', g)
    s.at(e.t + tuning.recoverCounterMs + 450, 'release', g)
  }
}

/**
 * An event-aware random player: random growls (some cancelled), pre-swipes, swipes from 0 to 480 ms
 * (in, inside the grace and after it), 0-3 taps, finisher presses of random timing and length
 * (some cancelled) and rematch presses. Hits every rule path across a few dozen seeds.
 */
function chaos(seed: number): Script {
  const rng = new Rng(seed)
  return new Script((e, s) => {
    if (e.type === 'chewStart' || e.type === 'chewResume') {
      const tell = e.t + e.durationMs
      if (rng.chance(0.7)) {
        const g = s.gesture()
        // from the chew start (baps, whiffs, growls) or late in it (held into the tell)
        const at = rng.chance(0.6) ? e.t + rng.int(-200, 600) : tell - rng.int(100, 900)
        s.at(at, 'press', g)
        s.at(at + rng.int(100, 1300), rng.chance(0.2) ? 'cancel' : 'release', g)
      }
      if (rng.chance(0.25)) s.swipe(tell - rng.int(1, 200))
      if (rng.chance(0.85)) s.swipe(tell + rng.int(0, 480))
    } else if (e.type === 'guardUp' && rng.chance(0.4)) {
      const g = s.gesture()
      const at = e.t + rng.int(1, e.ms)
      s.at(at, 'press', g)
      s.at(at + rng.int(100, 1300), 'release', g)
    } else if (e.type === 'dodge') {
      let at = e.t
      for (let n = rng.int(0, 3); n > 0; n--) {
        at += rng.int(1, 330)
        const g = s.gesture()
        s.at(at, 'press', g)
        s.at(at + rng.int(10, 60), 'release', g)
        at += 60
      }
    } else if (e.type === 'finisherOpen' && rng.chance(0.85)) {
      const g = s.gesture()
      const at = e.t + rng.int(61, 1250)
      s.at(at, 'press', g)
      s.at(at + rng.int(150, 800), rng.chance(0.15) ? 'cancel' : 'release', g)
    } else if (e.type === 'roundEnd') {
      s.at(e.t + rng.int(0, 1400), 'press', s.gesture())
    }
  })
}

/** Random but well-formed input streams: random pointer and key traffic through the recognizer. */
function fuzz(seed: number, endT: number, fractional: boolean): Input[] {
  const rng = new Rng(seed)
  const rec = new GestureRecognizer({ mirror: rng.chance(0.2) })
  const out: Input[] = []
  for (let t = rng.range(0, 300); t < endT; t += fractional ? rng.range(0.5, 140) : rng.int(1, 140)) {
    const x = 200 - rng.range(-10, 70)
    const r = rng.next()
    if (r < 0.22) out.push(...rec.pointerDown(rng.int(1, 3), t, 200, 600))
    else if (r < 0.42) out.push(...rec.pointerMove(rng.int(1, 2), t, rec.mirrored ? 400 - x : x, 600))
    else if (r < 0.62) out.push(...rec.pointerUp(rng.int(1, 2), t, x, 600))
    else if (r < 0.65) out.push(...rec.pointerCancel(1, t))
    else if (r < 0.75) out.push(...rec.keyDown(rng.chance(0.5) ? 'Space' : 'Enter', t, rng.chance(0.1)))
    else if (r < 0.85) out.push(...rec.keyUp(rng.chance(0.5) ? 'Space' : 'Enter', t))
    else if (r < 0.96) out.push(...rec.keyDown(rng.chance(0.5) ? 'ArrowLeft' : 'ArrowRight', t, false))
    else out.push(...rec.cancelAll(t))
  }
  return out
}

describe('frame-rate independence', () => {
  test('a rich scripted round: identical at 30/60/120 Hz, under jitter and in one advanceTo', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const recorded = simulate({ seed, stepMs: 1, endT: END, bot: new Script(rich) })
      const events = assertGridFree(seed, recorded.inputs, `rich seed ${seed}`)
      assert.deepEqual(events, recorded.events, 'replaying the recorded inputs reproduces the live run')
      // The script did what it says.
      const struck = eventsOf(events, 'struck')
      assert.equal(struck[0]?.late, true, 'late strike inside the grace')
      assert.equal(eventsOf(events, 'growlStop')[0]?.reason, 'cancel')
      assert.equal(eventsOf(events, 'charged').length >= 2, true)
      assert.equal(eventsOf(events, 'finisherRelease')[0]?.success, false)
      assert.ok(eventsOf(events, 'preSwipe').length >= 1)
      assert.deepEqual(eventsOf(events, 'flinch').map((f) => f.ex), [3])
      // the resumed chew's tell: the swipe after its close finds Mango already struck at the close, on his last nerve
      assert.equal(struck[struck.length - 1]?.late, false)
      assert.deepEqual(eventsOf(events, 'bap').map((b) => b.outcome), ['hit', 'blocked'])
      assert.deepEqual(eventsOf(events, 'cheapShot').map((c) => c.cause), ['flinch', 'blocked'])
      assert.equal(eventsOf(events, 'chewResume').length, 1)
      const end = eventsOf(events, 'roundEnd')
      assert.equal(end.length, 1)
      assert.deepEqual([end[0]?.outcome, end[0]?.reason], ['loss', 'ko'])
    }
  })

  test('the bot plans: identical live at 30/60/120 Hz and under jitter, and as replays at every stepping', () => {
    const rng = new Rng(77)
    const jitter = Array.from({ length: 500 }, () => rng.range(4, 38))
    for (const [name, plan] of Object.entries({ ATTRACT, CLEAN_KO, LOSS, TIE, SPAM, FLINCH })) {
      for (const seed of [3, 9]) {
        let live: { events: GameEvent[]; inputs: Input[] } | null = null
        for (const stepMs of [1000 / 30, 1000 / 60, 1000 / 120, jitter]) {
          const run = simulate({ seed, stepMs, endT: END, bot: new Bot(plan) })
          if (!live) live = run
          else {
            assert.deepEqual(run.inputs, live.inputs, `${name}: bot inputs depend on the frame rate`)
            assert.deepEqual(run.events, live.events, `${name}: events depend on the frame rate`)
          }
        }
        assert.ok(live)
        assert.deepEqual(assertGridFree(seed, live.inputs, `${name} replay`), live.events)
      }
    }
  })

  test('an event-aware random player covering every rule path: identical at every stepping', () => {
    const seen = new Set<string>()
    for (let seed = 1; seed <= 40; seed++) {
      // Live, the player sometimes stamps a growl press before the chew start it reacts to, so it
      // arrives late; its delivery log replays the live run exactly, and re-feeding the same inputs
      // on time gives one result at every stepping.
      const recorded = simulate({ seed, stepMs: 1, endT: END, bot: chaos(seed * 31) })
      assert.deepEqual(replay({ seed, frames: recorded.frames }).events, recorded.events, `chaos ${seed} replay`)
      assertGridFree(seed, recorded.inputs, `chaos ${seed}`)
      for (const e of recorded.events) {
        if (e.type === 'struck') seen.add(e.late ? 'struck late' : 'struck')
        else if (e.type === 'growlStop') seen.add(`growlStop ${e.reason}`)
        else if (e.type === 'finisherRelease') seen.add(e.success ? 'finisher hit' : 'finisher miss')
        else if (e.type === 'finisherExpire') seen.add(e.pressed ? 'finisher expired pressed' : 'finisher expired unpressed')
        else if (e.type === 'roundEnd') seen.add(`${e.reason} ${e.outcome}`)
        else if (e.type === 'counterTap') seen.add(`counterTap ${e.n}`)
        else if (e.type === 'bap') seen.add(`bap ${e.outcome}`)
        else if (e.type === 'cheapShot') seen.add(`cheapShot ${e.cause}`)
        else seen.add(e.type)
      }
    }
    for (const path of [
      'bap hit',
      'bap blocked',
      'bap whiff',
      'cheapShot whiff',
      'cheapShot blocked',
      'cheapShot flinch',
      'guardDown',
      'chewResume',
      'struck late',
      'growlStop cancel',
      'growlStop tell',
      'charged',
      'preSwipe',
      'counterTap 2',
      'finisher hit',
      'finisher miss',
      'finisher expired pressed',
      'finisher expired unpressed',
      'ko win',
      'ko loss',
      'timeUp',
      'rematch',
    ]) {
      assert.ok(seen.has(path), `chaos never produced: ${path} (saw ${[...seen].join(', ')})`)
    }
  })

  test('fuzzed input streams (integer and fractional times): identical at every stepping', () => {
    for (let k = 1; k <= 24; k++) {
      const inputs = fuzz(1000 + k, END, k % 2 === 0)
      assertGridFree(k, inputs, `fuzz ${k}`)
    }
  })

  test('no input: one giant advanceTo equals 1 ms steps', () => {
    const a = new Round({ seed: 31 })
    a.start(0)
    a.advanceTo(100000)
    const b = new Round({ seed: 31 })
    b.start(0)
    for (let t = 1; t <= 100000; t++) b.advanceTo(t)
    assert.deepEqual(a.drain(), b.drain())
    assert.deepEqual(a.state, b.state)
  })
})

describe('event times', () => {
  test('events carry input and deadline times, not frame times (30 Hz)', () => {
    const seed = 21
    const tell = simulate({ seed, stepMs: 5, endT: 4000 }).events.find((e) => e.type === 'tellStart')?.t ?? 0
    const d = tell + 103
    const inputs: Input[] = [
      { kind: 'swipe', t: d, g: 1, left: 40 },
      { kind: 'press', t: d + 137, g: 2 },
      { kind: 'release', t: d + 171, g: 2 },
    ]
    const run = simulate({ seed, inputs, stepMs: 1000 / 30, endT: 8000 })
    assert.deepEqual(eventsOf(run.events, 'dodge'), [{ type: 'dodge', t: d, dodgeMs: 103 }])
    assert.deepEqual(eventsOf(run.events, 'counterTap'), [{ type: 'counterTap', t: d + 137, n: 1 }])
    assert.equal(eventsOf(run.events, 'exchangeEnd')[0]?.t, d + rules.counter + tuning.graceMs)
    // The next exchange gets no swipe: struck exactly at tellStart + 460 whatever the frame grid.
    const tells = eventsOf(run.events, 'tellStart')
    const struck = eventsOf(run.events, 'struck')
    assert.equal(struck[0]?.t, (tells[1]?.t ?? 0) + rules.dodge + tuning.graceMs)
  })

  test('events are emitted in non-decreasing time order', () => {
    for (let k = 1; k <= 10; k++) {
      const run = simulate({ seed: k, inputs: fuzz(k, END, true), stepMs: 1000 / 60, endT: END })
      for (let n = 1; n < run.events.length; n++) {
        assert.ok((run.events[n]?.t ?? 0) >= (run.events[n - 1]?.t ?? 0), `seed ${k} event ${n}`)
      }
    }
  })
})

describe('late delivery', () => {
  test('a swipe stamped 415 ms but delivered at 445 ms (inside the grace) still dodges at 415', () => {
    const h = new Harness({ seed: 5, introMs: 900 })
    const tell = h.until('tellStart').t
    h.advanceTo(tell + 445)
    h.swipe(tell + 415)
    assert.deepEqual(h.last('dodge'), { type: 'dodge', t: tell + 415, dodgeMs: 415 })
    assert.equal(h.state.phaseStart, tell + 415)
    h.tap(tell + 415 + 500)
    assert.deepEqual(h.until('exchangeEnd').input.taps, [500])
  })

  test('a swipe delivered after the window closed is a flinch, the exchange stays a hit', () => {
    const h = new Harness({ seed: 5, introMs: 900 })
    const tell = h.until('tellStart').t
    h.advanceTo(tell + 470)
    h.swipe(tell + 415)
    assert.deepEqual(h.all('dodge'), [])
    assert.deepEqual(h.last('preSwipe'), { type: 'preSwipe', t: tell + rules.dodge + tuning.graceMs })
    assert.equal(h.last('exchangeEnd')?.input.left, undefined)
  })

  test('a pre-swipe delivered after the tell started stays a pre-swipe', () => {
    const h = new Harness({ seed: 5, introMs: 900 })
    const tell = h.until('tellStart').t
    h.advanceTo(tell + 20)
    h.swipe(tell - 5)
    assert.deepEqual(h.last('preSwipe'), { type: 'preSwipe', t: tell })
    assert.equal(h.state.phase, 'tell')
    h.swipe(tell + 100)
    assert.deepEqual(h.last('dodge'), { type: 'dodge', t: tell + 100, dodgeMs: 100 })
  })

  test('a press stamped in the intro but delivered in the chew growls from chew start', () => {
    const h = new Harness({ seed: 5, introMs: 900 })
    const chew = h.until('chewStart').t
    h.advanceTo(chew + 30)
    const g = h.press(chew - 40)
    assert.deepEqual(h.last('growlStart'), { type: 'growlStart', t: chew })
    h.release(chew + 400, g)
    assert.deepEqual(h.all('charged'), [{ type: 'charged', t: chew + 400 }])
  })

  test('a release stamped before the tell but delivered after it is clamped; the growl stopped at the tell', () => {
    const h = new Harness({ seed: 5, introMs: 900 })
    const chew = h.until('chewStart').t
    const g = h.press(chew + h.state.chewMs - 600)
    const tell = h.until('tellStart').t
    h.advanceTo(tell + 10)
    h.release(tell - 15, g)
    assert.deepEqual(h.all('growlStop'), [{ type: 'growlStop', t: tell, reason: 'tell' }])
    assert.equal(h.state.holding, false)
  })

  test('a press stamped before the round ended does not skip the result lock', () => {
    const h = new Harness({ seed: 5, introMs: 900 })
    const end = h.until('roundEnd')
    h.advanceTo(end.t + tuning.resultLockMs + 100)
    h.press(end.t - 10)
    assert.deepEqual(h.all('rematch'), [])
  })

  test('instant replay: the delivery log reproduces late deliveries; re-feeding stamps on time may not', () => {
    // A hold stamped wholly inside recover but delivered after the next chew started is clamped to
    // the chew start (a zero-length growl). On time, the same hold never touches the chew.
    const late: Player = {
      step(_state, events, t) {
        const chew = events.find((e) => e.type === 'chewStart' && e.ex === 1)
        if (!chew) return []
        const hold: Input[] = [
          { kind: 'press', t: chew.t - 100, g: 900 },
          { kind: 'release', t: chew.t - 50, g: 900 },
        ]
        return hold.filter((i) => i.t <= t)
      },
    }
    const live = simulate({ seed: 3, stepMs: 1000 / 60, endT: 12000, bot: late })
    const chew1 = eventsOf(live.events, 'chewStart')[1]?.t ?? Number.NaN
    assert.deepEqual(
      live.events.filter((e) => e.type === 'growlStart' || e.type === 'growlStop'),
      [
        { type: 'growlStart', t: chew1 },
        { type: 'growlStop', t: chew1, reason: 'release' },
      ],
    )
    assert.deepEqual(replay({ seed: 3, frames: live.frames }).events, live.events)
    const onTime = simulate({ seed: 3, stepMs: 1000 / 60, endT: 12000, inputs: live.inputs })
    assert.equal(eventsOf(onTime.events, 'growlStart').length, 0)
  })

  test('out-of-order and duplicate inputs never break the audit', () => {
    for (let k = 1; k <= 12; k++) {
      const rng = new Rng(k * 7)
      const inputs = fuzz(k, END, true).map((i) => ({ ...i, t: i.t + (rng.chance(0.3) ? -rng.range(0, 60) : 0) }))
      const r = new Round({ seed: k })
      r.start(0)
      const events: GameEvent[] = []
      for (const i of inputs) {
        r.advanceTo(i.t + rng.range(0, 30))
        r.input(i)
        if (rng.chance(0.05)) r.input(i)
        events.push(...r.drain())
      }
      r.advanceTo(END)
      events.push(...r.drain())
      assert.deepEqual(
        auditEvents(events).filter((s) => !s.includes('time goes back')),
        [],
        `seed ${k}`,
      )
      assert.equal(eventsOf(events, 'roundEnd').length, 1)
    }
  })
})
