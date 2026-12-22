// Adversarial review of the duel rules core (src/sim): transitions crossed by a single input, equal
// timestamps, late and out-of-order delivery, the buzzer on every boundary, charge carry, malformed
// input and determinism across rounds.
//
// A test named "BUG: ..." pins what GAME.md, docs/DESIGN.md or combat.mjs require where the code
// disagreed when this review was written. The four defects are fixed in src/sim and the tests stay
// as regression guards. A test ending in "(decision)" pins the reading of a rule the docs left
// open; docs/DESIGN.md §3 records each one.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { exchange } from '../combat.mjs'
import { bap as bapTuning, rules, round as tuning } from '../src/tuning.ts'
import { Round, chewDurations } from '../src/sim/round.ts'
import { GestureRecognizer } from '../src/sim/gestures.ts'
import { Rng } from '../src/sim/rng.ts'
import { ATTRACT, Bot, CLEAN_KO, TIE } from '../src/sim/bot.ts'
import type { Plan } from '../src/sim/bot.ts'
import { Harness, auditEvents, eventsOf, firstOf, simulate, sortByTime } from '../src/sim/simulate.ts'
import type { Player } from '../src/sim/simulate.ts'
import type { GameEvent, Input, RoundState } from '../src/sim/types.ts'

const SEED = 7
const INTRO = 1000
const END = 40000
const TELL_CLOSE = rules.dodge + tuning.graceMs
const COUNTER_CLOSE = rules.counter + tuning.graceMs
const FINISHER_CLOSE = rules.open + tuning.graceMs
/** The longest an exchange can run past the buzzer: dodge at 420, second tap at +600, finisher close. */
const MAX_OVERRUN = rules.dodge + rules.counter + FINISHER_CLOSE

const harness = (seed = SEED): Harness => new Harness({ seed, introMs: INTRO })
const pairs = (events: readonly GameEvent[]): [string, number][] => events.map((e) => [e.type, e.t])
const clean = (h: Harness): void => assert.deepEqual(auditEvents(h.events), [])

/** Holds 450 ms from chew start + 50: banks a charge. */
function bankCharge(h: Harness, chewT: number): void {
  const g = h.press(chewT + 50)
  h.release(chewT + 500, g)
  assert.equal(h.state.charged, true)
}

/** Banks a charge, dodges at tell + 100 and taps at +50 and +100: returns the finisher open time. */
function openFinisher(h: Harness): number {
  bankCharge(h, h.until('chewStart').t)
  const d = h.until('tellStart').t + 100
  h.swipe(d)
  h.tap(d + 50, 10)
  h.tap(d + 100, 10)
  assert.equal(h.state.phase, 'finisher')
  return d + 100
}

/** Steps deadlines to the next tellStart and returns its time, or null when the round ends first. */
function nextTell(h: Harness): number | null {
  while (h.state.phase !== 'over') {
    for (const e of h.step()) if (e.type === 'tellStart') return e.t
  }
  return null
}

interface Aligned {
  h: Harness
  /** The buzzer: first chew start + 20 s. */
  tOut: number
  /** The dodge time `pick` chose. */
  d: number
}

/**
 * Seed sweep that puts the buzzer on an exact boundary: neutral dodges (tell + 100, no taps) until an
 * exchange for which `pick(tell, tOut)` returns a swipe offset in [0, 420]; that exchange swipes
 * there and the caller scripts the rest. `charged` banks a charge in exchange 0 first (neutral
 * dodges never spend it).
 */
function align(pick: (tell: number, tOut: number) => number | null, charged: boolean): Aligned {
  for (let seed = 1; seed <= 3000; seed++) {
    const h = harness(seed)
    const chew = h.until('chewStart').t
    const tOut = chew + tuning.durationMs
    if (charged) bankCharge(h, chew)
    for (let tell = nextTell(h); tell !== null; tell = nextTell(h)) {
      const s = pick(tell, tOut)
      if (s !== null && s >= 0 && s <= rules.dodge) {
        h.swipe(tell + s)
        return { h, tOut, d: tell + s }
      }
      h.swipe(tell + 100)
    }
  }
  throw new Error('no seed puts the buzzer on the requested boundary')
}

/**
 * An event-aware adversarial player. It aims inputs at exact window edges, the charge mark, the
 * buzzer and the rematch lock. It fires same-ms bursts (release + press, swipe + press, duplicate
 * presses), cancels mid-hold, holds across phases and presses again while holding, flinches before
 * the tell (and flicks in the chew's first flinchGraceMs), holds to the bar's gold zone edges, into
 * Cash's guard and through its end, and re-aims at the tell when the chew resumes after a guard.
 * Every input is stamped at least 1 ms after the event it reacts to, so playOut() never delivers
 * anything late.
 */
class Adversary implements Player {
  /** timeLeftMs seen at every step. */
  readonly clock: number[] = []
  private readonly rng: Rng
  private queue: Input[] = []
  private lastG = 0
  private tOut = Number.NaN
  /** This chew's growl hold, if any (a swipe while it is held belongs to it). */
  private growl: { g: number; until: number } | null = null

  constructor(seed: number) {
    this.rng = new Rng(seed)
  }

  step(state: RoundState, events: readonly GameEvent[], t: number): Input[] {
    this.observe(state, events)
    return this.take(t)
  }

  observe(state: RoundState, events: readonly GameEvent[]): void {
    this.clock.push(state.timeLeftMs)
    for (const e of events) this.react(e)
  }

  /** Time of the next queued input (Infinity when none). */
  peek(): number {
    return this.queue[0]?.t ?? Number.POSITIVE_INFINITY
  }

  take(t: number): Input[] {
    const due = this.queue.filter((i) => i.t <= t)
    this.queue = this.queue.filter((i) => i.t > t)
    return due
  }

  private one<T>(options: readonly T[]): T {
    const x = options[this.rng.int(0, options.length - 1)]
    if (x === undefined) throw new Error('nothing to choose from')
    return x
  }

  private push(...inputs: Input[]): void {
    this.queue = sortByTime([...this.queue, ...inputs])
  }

  private hold(t: number, ms: number, end: 'release' | 'cancel' = 'release'): number {
    const g = ++this.lastG
    this.push({ kind: 'press', t, g }, { kind: end, t: t + ms, g })
    return g
  }

  /** The dodge swipe (aimed at window edges) and 0-4 taps around it, from the tell at `tell`. */
  private planTell(tell: number): void {
    const r = this.rng
    if (!r.chance(0.85)) return
    const edges = [0, 1, rules.dodge - 1, rules.dodge, rules.dodge + 1, TELL_CLOSE - 1, TELL_CLOSE, TELL_CLOSE + 1]
    const at = tell + this.one([...edges, r.int(0, 480), r.int(0, rules.dodge), r.int(0, rules.dodge)])
    const growl = this.growl
    const g = growl !== null && growl.until > at ? growl.g : ++this.lastG
    this.push({ kind: 'swipe', t: at, g, left: this.one([48, 48, rules.swipe, rules.swipe - 1]) })
    for (let n = r.int(0, 4); n > 0; n--) {
      const off = this.one([0, 1, rules.counter - 1, rules.counter, rules.counter + 1, COUNTER_CLOSE, r.int(0, 300), r.int(0, 660)])
      this.hold(at + off, this.one([0, 1, 30, 80]))
    }
  }

  /** A hold length aimed at the charge mark or at an edge of the bar's gold zone and end, or a random one. */
  private holdMs(): number {
    const r = this.rng
    const c = rules.charge
    const edges = [c - 1, c, c + 1, 450, c + bapTuning.zoneStartMs - 1, c + bapTuning.zoneStartMs, c + bapTuning.zoneEndMs, c + bapTuning.zoneEndMs + 1]
    return this.one([...edges, c + bapTuning.barMs - 1, c + bapTuning.barMs, r.int(30, 900), r.int(600, 1200), 4000])
  }

  private react(e: GameEvent): void {
    const r = this.rng
    if (e.type === 'chewStart' || e.type === 'chewResume') {
      if (e.type === 'chewStart' && e.ex === 0) this.tOut = e.t + tuning.durationMs
      const tell = e.t + e.durationMs
      this.growl = null
      if (r.chance(0.65)) {
        const at = r.chance(0.35) ? tell - this.one([rules.charge + 1, rules.charge, rules.charge - 1, 1]) : e.t + r.int(1, 600)
        const ms = this.holdMs()
        this.growl = { g: this.hold(at, ms, r.chance(0.25) ? 'cancel' : 'release'), until: at + ms }
      }
      // A flick in the chew's first flinchGraceMs is noise; a flinch before the tell earns the cheap shot (the
      // tell part of the plan then goes nowhere: no tell follows).
      if (r.chance(0.1)) this.push({ kind: 'swipe', t: e.t + this.one([1, bapTuning.flinchGraceMs - 1, bapTuning.flinchGraceMs]), g: ++this.lastG, left: 48 })
      if (r.chance(0.2)) this.push({ kind: 'swipe', t: tell - this.one([1, 2, r.int(3, 300)]), g: ++this.lastG, left: 48 })
      else this.planTell(tell)
      if (this.tOut > e.t && this.tOut < tell + MAX_OVERRUN && r.chance(0.5)) this.hold(this.tOut, r.int(0, 500))
    } else if (e.type === 'guardUp') {
      // into the paw, or across the moment it should drop
      if (r.chance(0.5)) {
        const at = e.t + this.one([1, 100, r.int(1, e.ms), e.ms - rules.charge - bapTuning.zoneStartMs, e.ms - 1, e.ms])
        this.hold(Math.max(e.t + 1, at), this.holdMs(), r.chance(0.2) ? 'cancel' : 'release')
      }
    } else if (e.type === 'finisherOpen') {
      const at = e.t + this.one([1, 200, 900, rules.open - rules.min, rules.open, rules.open + 1, FINISHER_CLOSE, r.int(1, 1250)])
      const ms = this.one([rules.min - 1, rules.min, rules.max, rules.max + 1, r.int(300, 650), r.int(0, 1300)])
      if (r.chance(0.2)) {
        this.hold(at, r.int(0, ms), 'cancel')
        this.hold(at + ms + r.int(1, 200), r.int(250, 700))
      } else this.hold(at, ms)
    } else if (e.type === 'roundEnd') {
      for (const dt of [1, tuning.resultLockMs - 1, tuning.resultLockMs, tuning.resultLockMs + 1, r.int(1, 1500)]) {
        this.hold(e.t + dt, this.one([0, 40]))
      }
    }
  }
}

/** Plays a round from event to event (no frame grid); the player sees each event batch at once. */
function playOut(seed: number, player: Adversary): { events: GameEvent[]; inputs: Input[] } {
  const round = new Round({ seed })
  round.start(0)
  const events: GameEvent[] = []
  const inputs: Input[] = []
  let fresh = round.drain()
  let t = 0
  for (;;) {
    events.push(...fresh)
    if (t >= END) break
    player.observe(round.state, fresh)
    const deadline = round.peekDeadline()
    t = Math.min(player.peek(), Number.isNaN(deadline) ? END : deadline, END)
    const due = player.take(t)
    for (const i of due) round.input(i)
    inputs.push(...due)
    round.advanceTo(t)
    fresh = round.drain()
  }
  return { events, inputs }
}

/** Invariants every event log must satisfy, however its inputs arrived. */
function checkLog(events: readonly GameEvent[], label: string, ordered: boolean): void {
  const audit = auditEvents(events).filter((s) => ordered || !s.includes('time goes back'))
  assert.deepEqual(audit, [], label)
  const ends = eventsOf(events, 'roundEnd')
  assert.equal(ends.length, 1, `${label}: exactly one roundEnd`)
  const end = ends[0]
  assert.ok(end)
  const tail = events.slice(events.indexOf(end) + 1)
  assert.deepEqual(
    tail.map((e) => e.type),
    tail.length > 0 ? ['rematch'] : [],
    `${label}: after roundEnd`,
  )
  const rematch = tail[0]
  if (rematch) assert.ok(rematch.t >= end.t + tuning.resultLockMs, `${label}: rematch inside the result lock`)
  const expected = end.nerve.mango > end.nerve.cash ? 'win' : end.nerve.mango < end.nerve.cash ? 'loss' : 'tie'
  assert.equal(end.outcome, expected, `${label}: outcome`)
  const tOut = (firstOf(events, 'chewStart')?.t ?? Number.NaN) + tuning.durationMs
  const ups = eventsOf(events, 'timeUp')
  const up = ups[0]
  if (up) {
    assert.equal(ups.length, 1, label)
    assert.equal(up.t, tOut, `${label}: buzzer time`)
    const between = events.slice(events.indexOf(up) + 1, events.indexOf(end))
    assert.equal(between.filter((e) => e.type === 'chewStart' || e.type === 'tellStart').length, 0, `${label}: new exchange after the buzzer`)
    assert.ok(eventsOf(between, 'exchangeEnd').length <= 1, `${label}: more than the running exchange finished`)
    assert.ok(end.t >= tOut && end.t <= tOut + MAX_OVERRUN, `${label}: ends ${end.t - tOut} ms after the buzzer`)
  } else {
    assert.equal(end.reason, 'ko', `${label}: no buzzer, so a KO`)
    assert.ok(end.t < tOut, label)
  }
  // Counter slaps shown before exchangeEnd agree with exchange(); a finisher adds 0 or 2.
  let slaps: number[] = []
  for (const e of events) {
    if (e.type === 'tellStart') slaps = []
    else if (e.type === 'counterTap') slaps.push(e.n)
    else if (e.type === 'exchangeEnd') {
      const hits = exchange({ left: e.input.left, dodge: e.input.dodge, taps: e.input.taps }).dealt
      assert.deepEqual(slaps, [1, 2].slice(0, hits), `${label}: ex ${e.ex} counter taps`)
      assert.ok(e.result.dealt === hits || e.result.dealt === hits + 2, `${label}: ex ${e.ex} dealt ${e.result.dealt}`)
    }
  }
}

/** A Bot plan, then a rematch press 50 ms after the result lock. */
class Rematcher implements Player {
  private readonly bot: Bot
  private pending: Input | null = null

  constructor(plan: Plan) {
    this.bot = new Bot(plan)
  }

  step(state: RoundState, events: readonly GameEvent[], t: number): Input[] {
    const out = this.bot.step(state, events, t)
    for (const e of events) if (e.type === 'roundEnd') this.pending = { kind: 'press', t: e.t + tuning.resultLockMs + 50, g: 10_000 }
    const p = this.pending
    if (p && p.t <= t) {
      out.push(p)
      this.pending = null
    }
    return out
  }
}

describe('same-millisecond inputs', () => {
  test('two presses in the same ms count as one counter hit; a later distinct press makes the second', () => {
    for (const lift of [false, true]) {
      const h = harness()
      const d = h.until('tellStart').t + 120
      h.swipe(d)
      const a = h.press(d + 80)
      // Keyboard style: Space up and Enter down in the same ms. Without the lift the round lifts it.
      if (lift) h.release(d + 80, a)
      h.press(d + 80)
      assert.deepEqual(h.all('counterTap'), [{ type: 'counterTap', t: d + 80, n: 1 }])
      assert.equal(h.state.phase, 'counter')
      assert.equal(h.state.taps, 1)
      assert.equal(h.state.nerve.cash, tuning.nerve - 1)
      h.press(d + 200)
      assert.deepEqual(
        h.all('counterTap').map((e) => [e.t, e.n]),
        [
          [d + 80, 1],
          [d + 200, 2],
        ],
      )
      const end = h.last('exchangeEnd')
      assert.ok(end)
      assert.equal(end.t, d + 200)
      assert.deepEqual(end.input.taps, [80, 80, 200])
      assert.deepEqual(end.result, exchange(end.input))
      assert.deepEqual(end.result, { taken: 0, dealt: 2, charged: false })
    }
  })

  test('swipe key and press key in the same ms: the press is a tap at dodge + 0 only when it follows the swipe', () => {
    // ArrowLeft first: its own gesture dodges, then Space is a new press 0 ms after the dodge.
    const a = harness()
    const ra = new GestureRecognizer()
    const tellA = a.until('tellStart').t
    a.input(...ra.keyDown('ArrowLeft', tellA + 150), ...ra.keyDown('Space', tellA + 150))
    assert.deepEqual(a.last('dodge'), { type: 'dodge', t: tellA + 150, dodgeMs: 150 })
    assert.deepEqual(a.all('counterTap'), [{ type: 'counterTap', t: tellA + 150, n: 1 }])
    // Space first: ArrowLeft belongs to the held Space gesture, so lifting Space is no tap.
    const b = harness()
    const rb = new GestureRecognizer()
    const tellB = b.until('tellStart').t
    b.input(...rb.keyDown('Space', tellB + 150), ...rb.keyDown('ArrowLeft', tellB + 150))
    b.input(...rb.keyUp('Space', tellB + 190))
    assert.deepEqual(b.last('dodge'), { type: 'dodge', t: tellB + 150, dodgeMs: 150 })
    b.advanceTo(tellB + 150 + COUNTER_CLOSE)
    assert.deepEqual(b.all('counterTap'), [])
    assert.deepEqual(b.last('exchangeEnd')?.input.taps, [])
  })

  test('the charge mark and a cancel in the same ms: the charge banks first and survives the cancel', () => {
    const h = harness()
    const chew = h.until('chewStart').t
    const g = h.press(chew + 100)
    h.cancel(chew + 100 + rules.charge, g)
    assert.deepEqual(pairs(h.events.slice(-3)), [
      ['charged', chew + 500],
      ['barOpen', chew + 500],
      ['growlStop', chew + 500],
    ])
    assert.equal(h.last('growlStop')?.reason, 'cancel')
    const end = h.until('exchangeEnd')
    assert.equal(end.input.growl, rules.charge)
    assert.equal(end.result.charged, true)
  })

  test('a growl reaching 400 ms exactly at the tell start banks before the tell, even when one input crosses both', () => {
    const h = harness()
    const chew = h.until('chewStart').t
    const tell = chew + h.state.chewMs
    const g = h.press(tell - rules.charge)
    h.swipe(tell + 100, 48, g)
    assert.deepEqual(pairs(h.events.slice(-5)), [
      ['charged', tell],
      ['barOpen', tell],
      ['growlStop', tell],
      ['tellStart', tell],
      ['dodge', tell + 100],
    ])
    h.advanceTo(tell + 100 + COUNTER_CLOSE)
    assert.equal(h.last('exchangeEnd')?.input.growl, rules.charge)
    assert.equal(h.last('exchangeEnd')?.result.charged, true)
  })

  test('a swipe stamped exactly at the chew end starts the tell itself and dodges at 0 ms', () => {
    const h = harness()
    const chew = h.until('chewStart').t
    const tell = chew + h.state.chewMs
    const g = h.press(tell - 600)
    h.swipe(tell, 48, g) // no advanceTo first: this one input crosses the chew -> tell transition
    assert.deepEqual(pairs(h.events.slice(-5)), [
      ['charged', tell - 200],
      ['barOpen', tell - 200],
      ['growlStop', tell],
      ['tellStart', tell],
      ['dodge', tell],
    ])
    assert.equal(h.last('dodge')?.dodgeMs, 0)
    clean(h)
  })

  test('a press exactly at the chew end is no growl; a release exactly there finds the growl already stopped by the tell', () => {
    const a = harness()
    const chewA = a.until('chewStart').t
    a.press(chewA + a.state.chewMs)
    assert.deepEqual(a.all('growlStart'), [])
    assert.equal(a.state.phase, 'tell')
    const b = harness()
    const chewB = b.until('chewStart').t
    const tellB = chewB + b.state.chewMs
    const g = b.press(tellB - 700)
    b.release(tellB, g)
    assert.deepEqual(b.all('growlStop'), [{ type: 'growlStop', t: tellB, reason: 'tell' }])
    assert.deepEqual(b.all('charged'), [{ type: 'charged', t: tellB - 300 }])
    assert.equal(b.state.holding, false)
  })
})

describe('holds across phases', () => {
  test('a hold from recover growls from the chew start: 399 ms shown 1 ms before the charge lands at exactly +400', () => {
    const h = harness()
    const first = h.until('exchangeEnd')
    h.press(first.t + 300)
    assert.equal(h.state.phase, 'recover')
    const chew = h.until('chewStart').t
    assert.deepEqual(h.last('growlStart'), { type: 'growlStart', t: chew })
    h.advanceTo(chew + rules.charge - 1)
    assert.equal(h.state.growlMs, rules.charge - 1)
    assert.equal(h.state.charged, false)
    h.advanceTo(chew + rules.charge)
    assert.deepEqual(h.last('charged'), { type: 'charged', t: chew + rules.charge })
    assert.equal(h.state.charged, true)
  })

  test('releasing a growl during the tell: one growlStop (tell), no tap, no bap, and a new gesture still dodges', () => {
    const h = harness()
    const chew = h.until('chewStart').t
    const g = h.press(chew + h.state.chewMs - 600)
    const tell = h.until('tellStart').t
    h.release(tell + 60, g)
    assert.deepEqual(h.all('growlStop'), [{ type: 'growlStop', t: tell, reason: 'tell' }])
    h.swipe(tell + 200)
    assert.deepEqual(h.last('dodge'), { type: 'dodge', t: tell + 200, dodgeMs: 200 })
    h.advanceTo(tell + 200 + COUNTER_CLOSE)
    assert.deepEqual(h.all('counterTap'), [])
    assert.deepEqual(h.last('exchangeEnd')?.result, { taken: 0, dealt: 0, charged: true })
    assert.equal(h.all('bap').length, 0)
  })

  test('a growl held through the tell dodges by swiping; held on through counter and recover it growls again in the next chew', () => {
    const h = harness()
    const chew = h.until('chewStart').t
    const g = h.press(chew + h.state.chewMs - 600)
    const tell = h.until('tellStart').t
    h.swipe(tell + 90, 48, g)
    assert.equal(h.last('dodge')?.t, tell + 90)
    const next = h.until('chewStart')
    assert.deepEqual(h.last('growlStart'), { type: 'growlStart', t: next.t })
    h.release(next.t + 50, g)
    assert.deepEqual(h.last('growlStop'), { type: 'growlStop', t: next.t + 50, reason: 'release' })
    assert.deepEqual(h.all('counterTap'), [])
    assert.equal(h.all('charged').length, 1, 'growling again while charged is cosmetic')
  })
})

describe('finisher edges', () => {
  test('release exactly at open + 1200: a 650 ms hold succeeds, a 651 ms hold fails and spends the charge', () => {
    for (const held of [rules.max, rules.max + 1]) {
      const ok = held <= rules.max
      const h = harness()
      const open = openFinisher(h)
      const g = h.press(open + rules.open - held)
      h.release(open + rules.open, g)
      assert.deepEqual(h.last('finisherRelease'), { type: 'finisherRelease', t: open + rules.open, heldMs: held, success: ok })
      assert.deepEqual(h.last('exchangeEnd')?.result, { taken: 0, dealt: ok ? 4 : 2, charged: false })
    }
  })

  test('a cancel mid-hold discards the press: its stale release is ignored and a press in the grace keeps the charge', () => {
    const h = harness()
    const open = openFinisher(h)
    const g = h.press(open + 200)
    h.cancel(open + 400, g)
    h.release(open + 600, g) // the finger lifting after a pointercancel
    assert.equal(h.all('finisherRelease').length, 0)
    assert.equal(h.state.phase, 'finisher')
    assert.ok(Number.isNaN(h.state.finisherPressT))
    h.press(open + rules.open + 10)
    assert.deepEqual(h.until('finisherExpire'), { type: 'finisherExpire', t: open + FINISHER_CLOSE, pressed: false })
    const end = h.last('exchangeEnd')
    assert.equal(end?.input.press, rules.open + 10)
    assert.deepEqual(end?.result, { taken: 0, dealt: 2, charged: true })
  })

  test('a finisher press held past the close spends the charge; its late release does nothing', () => {
    const h = harness()
    const open = openFinisher(h)
    const g = h.press(open + 1000)
    assert.deepEqual(h.until('finisherExpire'), { type: 'finisherExpire', t: open + FINISHER_CLOSE, pressed: true })
    const n = h.events.length
    h.release(open + 1500, g)
    assert.equal(h.events.length, n)
    assert.deepEqual(h.last('exchangeEnd')?.result, { taken: 0, dealt: 2, charged: false })
    assert.equal(h.state.charged, false)
  })

  test('keyboard: blur mid-hold cancels the finisher press; key repeat and the stale keyup are ignored; a fresh press still lands', () => {
    const h = harness()
    const r = new GestureRecognizer()
    const chew = h.until('chewStart').t
    h.input(...r.keyDown('Space', chew + 50))
    h.input(...r.keyUp('Space', chew + 500))
    const tell = h.until('tellStart').t
    h.input(...r.keyDown('ArrowLeft', tell + 100))
    h.input(...r.keyDown('Enter', tell + 150), ...r.keyUp('Enter', tell + 170))
    h.input(...r.keyDown('Enter', tell + 220))
    assert.equal(h.last('finisherOpen')?.t, tell + 220)
    h.input(...r.keyUp('Enter', tell + 240))
    h.input(...r.keyDown('Space', tell + 300))
    h.input(...r.cancelAll(tell + 500))
    h.input(...r.keyDown('Space', tell + 530, true), ...r.keyUp('Space', tell + 700))
    assert.equal(h.all('finisherRelease').length, 0)
    assert.equal(h.state.phase, 'finisher')
    h.input(...r.keyDown('Space', tell + 800), ...r.keyUp('Space', tell + 1200))
    assert.deepEqual(h.last('finisherRelease'), { type: 'finisherRelease', t: tell + 1200, heldMs: 400, success: true })
    assert.equal(h.last('roundEnd')?.outcome, 'win')
  })

  test('an unpressed finisher keeps the charge; the next charged double counter ends in a KO within its window, Cash already at 0', () => {
    // The docs left open whether a finisher window should open when the two taps already took Cash
    // to 0. round.ts now ends the round on zero at the second tap (DESIGN §3.4 decision, pinned by
    // the next test); this test checks only what both readings agree on.
    const h = harness()
    const open = openFinisher(h)
    assert.deepEqual(h.until('finisherExpire'), { type: 'finisherExpire', t: open + FINISHER_CLOSE, pressed: false })
    assert.equal(h.state.charged, true)
    assert.equal(h.state.nerve.cash, 2)
    const tell = h.until('tellStart').t
    h.swipe(tell + 100)
    h.tap(tell + 150, 10)
    h.press(tell + 200)
    assert.equal(h.state.nerve.cash, 0)
    h.advanceTo(tell + 200 + FINISHER_CLOSE)
    const end = h.last('roundEnd')
    assert.ok(end)
    assert.equal(end.outcome, 'win')
    assert.equal(end.reason, 'ko')
    assert.deepEqual(end.nerve, { mango: tuning.nerve, cash: 0 })
    assert.ok(end.t >= tell + 200 && end.t <= tell + 200 + FINISHER_CLOSE)
    assert.equal(h.all('exchangeEnd')[1]?.input.charged, true, 'the unspent charge carried')
    clean(h)
  })

  test('a charged double counter that empties Cash ends the round at the second tap; with nerve left the window opens (decision)', () => {
    // GAME.md "End on zero": a finisher could take nothing more from Cash at 0, so none is offered
    // and the KO lands on the second slap, not up to 1240 ms later (DESIGN §3.4).
    const h = harness()
    const open = openFinisher(h)
    h.until('finisherExpire')
    assert.deepEqual([h.state.nerve.cash, h.state.charged], [2, true])
    const tell = h.until('tellStart').t
    h.swipe(tell + 100)
    h.tap(tell + 150, 10)
    h.press(tell + 200)
    assert.deepEqual(pairs(h.events.slice(-3)), [
      ['counterTap', tell + 200],
      ['exchangeEnd', tell + 200],
      ['roundEnd', tell + 200],
    ])
    assert.deepEqual(h.all('finisherOpen'), [{ type: 'finisherOpen', t: open }])
    assert.deepEqual(h.last('exchangeEnd')?.result, { taken: 0, dealt: 2, charged: true })
    const end = h.last('roundEnd')
    assert.equal(end?.reason, 'ko')
    assert.equal(end?.outcome, 'win')
    assert.deepEqual(end?.nerve, { mango: tuning.nerve, cash: 0 })
    assert.equal(h.state.phase, 'over')
    clean(h)

    // Cash at 3 after one earlier slap: the charged double counter leaves him 1, so the window opens.
    const k = harness()
    bankCharge(k, k.until('chewStart').t)
    const d0 = k.until('tellStart').t + 100
    k.swipe(d0)
    k.tap(d0 + 50, 10)
    k.until('exchangeEnd')
    assert.deepEqual([k.state.nerve.cash, k.state.charged], [3, true])
    const d1 = k.until('tellStart').t + 100
    k.swipe(d1)
    k.tap(d1 + 50, 10)
    k.tap(d1 + 100, 10)
    assert.deepEqual(k.last('finisherOpen'), { type: 'finisherOpen', t: d1 + 100 })
    assert.equal(k.state.nerve.cash, 1)
    const g = k.press(d1 + 300)
    k.release(d1 + 700, g)
    assert.equal(k.last('finisherRelease')?.success, true)
    assert.deepEqual(k.last('roundEnd')?.nerve, { mango: tuning.nerve, cash: 0 })
    clean(k)
  })
})

describe('the buzzer on an exact boundary', () => {
  test('at the counter close: timeUp, then the exchange resolves, then roundEnd, all in that ms', () => {
    const { h, tOut, d } = align((tell, tOut) => tOut - COUNTER_CLOSE - tell, false)
    h.tap(d + 300, 20)
    h.advanceTo(tOut + 3000)
    assert.deepEqual(pairs(h.events.slice(-3)), [
      ['timeUp', tOut],
      ['exchangeEnd', tOut],
      ['roundEnd', tOut],
    ])
    const end = h.last('roundEnd')
    assert.equal(end?.reason, 'timeout')
    assert.equal(end?.outcome, 'win')
    assert.deepEqual(end?.nerve, { mango: 4, cash: 3 })
    clean(h)
  })

  test('at the finisher close: the unpressed charge is kept and the round ends in that ms', () => {
    const { h, tOut, d } = align((tell, tOut) => tOut - FINISHER_CLOSE - 100 - tell, true)
    h.tap(d + 50, 10)
    h.tap(d + 100, 10)
    assert.equal(h.last('finisherOpen')?.t, d + 100)
    h.advanceTo(tOut + 3000)
    assert.deepEqual(pairs(h.events.slice(-4)), [
      ['timeUp', tOut],
      ['finisherExpire', tOut],
      ['exchangeEnd', tOut],
      ['roundEnd', tOut],
    ])
    assert.deepEqual(h.last('exchangeEnd')?.result, { taken: 0, dealt: 2, charged: true })
    assert.equal(h.last('roundEnd')?.reason, 'timeout')
    clean(h)
  })

  test('in the middle of a finisher hold: the window stays open; a perfect release KOs, a miss ends on time with the damage applied', () => {
    // open = tell + 100 (swipe) + 100 (second tap); the press is at open + 100 and the buzzer follows it.
    const pick = (tell: number, tOut: number): number | null => {
      const x = tOut - (tell + 200)
      return x > 100 && x < 500 ? 100 : null
    }
    for (const holdMs of [400, 1000]) {
      const ok = holdMs >= rules.min && holdMs <= rules.max
      const { h, tOut, d } = align(pick, true)
      const open = d + 100
      h.tap(d + 50, 10)
      h.tap(open, 10)
      const g = h.press(open + 100)
      h.advanceTo(tOut)
      assert.equal(h.last('timeUp')?.t, tOut)
      assert.equal(h.state.phase, 'finisher')
      assert.equal(h.state.timeLeftMs, 0)
      h.release(open + 100 + holdMs, g)
      assert.deepEqual(h.last('finisherRelease'), { type: 'finisherRelease', t: open + 100 + holdMs, heldMs: holdMs, success: ok })
      const end = h.last('roundEnd')
      assert.ok(end)
      assert.equal(end.t, open + 100 + holdMs)
      assert.equal(end.outcome, 'win')
      assert.equal(end.reason, ok ? 'ko' : 'timeout')
      assert.deepEqual(end.nerve, { mango: 4, cash: ok ? 0 : 2 })
      clean(h)
    }
  })

  test('at a charged second tap: the buzzer fires first, then the finisher still opens and resolves', () => {
    const { h, tOut, d } = align((tell, tOut) => {
      const x = tOut - (tell + 100)
      return x > 50 && x <= rules.counter ? 100 : null
    }, true)
    h.tap(d + 50, 10)
    const g = h.press(tOut)
    assert.deepEqual(pairs(h.events.slice(-3)), [
      ['timeUp', tOut],
      ['counterTap', tOut],
      ['finisherOpen', tOut],
    ])
    h.release(tOut + 10, g)
    const f = h.press(tOut + 100)
    h.release(tOut + 500, f)
    const end = h.last('roundEnd')
    assert.equal(end?.t, tOut + 500)
    assert.equal(end?.reason, 'ko')
    assert.deepEqual(end?.nerve, { mango: 4, cash: 0 })
    clean(h)
  })

  test('at a swipe: the dodge counts and the counter runs to its close before the round ends', () => {
    const { h, tOut } = align((tell, tOut) => tOut - tell, false)
    h.advanceTo(tOut + 3000)
    const from = h.events.findIndex((e) => e.type === 'timeUp')
    assert.deepEqual(pairs(h.events.slice(from)), [
      ['timeUp', tOut],
      ['dodge', tOut],
      ['exchangeEnd', tOut + COUNTER_CLOSE],
      ['roundEnd', tOut + COUNTER_CLOSE],
    ])
    assert.equal(h.last('roundEnd')?.outcome, 'tie')
    clean(h)
  })
})

describe('charge carry', () => {
  test('a banked charge survives no swipe, a short swipe, and a pre-swipe plus a late swipe, then opens the finisher', () => {
    const h = harness()
    bankCharge(h, h.until('chewStart').t)
    // Exchange 0: no swipe at all.
    h.until('tellStart')
    h.until('exchangeEnd')
    // Exchange 1: a swipe on time but 1 px short.
    let tell = h.until('tellStart').t
    h.swipe(tell + 100, rules.swipe - 1)
    // Exchange 2: a flick in the chew's first flinchGraceMs (not read), then another gesture swiping inside the grace.
    const chew2 = h.until('chewStart').t
    h.swipe(chew2 + 30)
    tell = h.until('tellStart').t
    h.swipe(tell + rules.dodge + 15)
    // Exchange 3: dodge and double counter with the carried charge.
    tell = h.until('tellStart').t
    h.swipe(tell + 100)
    h.tap(tell + 150, 10)
    h.tap(tell + 200, 10)
    assert.deepEqual(h.last('finisherOpen'), { type: 'finisherOpen', t: tell + 200 })
    const g = h.press(tell + 500)
    h.release(tell + 900, g)
    const ends = h.all('exchangeEnd')
    assert.deepEqual(
      ends.map((e) => e.input.charged),
      [false, true, true, true],
    )
    assert.deepEqual(
      ends.map((e) => e.result.charged),
      [true, true, true, false],
    )
    assert.deepEqual(
      h.all('struck').map((e) => e.late),
      [false, false, true],
    )
    const end = h.last('roundEnd')
    assert.equal(end?.outcome, 'win')
    assert.deepEqual(end?.nerve, { mango: 1, cash: 0 })
    clean(h)
  })
})

describe('growl timing on the real (fractional) clock', () => {
  test('BUG: a growl that starts at a fractional ms banks at its 400 ms mark, so it survives a later cancel', () => {
    // DESIGN §3.1: "When growl reaches rules.charge (400 ms) the charge banks immediately". The driver
    // stamps inputs with fractional performance.now()-based ms. Round.onCharge() re-derives the growl
    // as (growlStart + 400) - growlStart, which is 399.99999999999994 for about half of the start
    // times in the 400 ms just below a power of two (here 16384 ms of session clock). The charge then
    // misses its mark, banks late at the release or the tell, and is lost when the hold is cancelled
    // (pointercancel, blur, pause) before that.
    const startT = 14583.125 // with the 1000 ms intro the first chew starts at 15583.125
    const presses = Array.from({ length: 160 }, (_, k) => 15984.000123 + k * 2.4937)
    assert.ok(
      presses.some((at) => at + rules.charge - at < rules.charge),
      'the sweep includes start times whose sum rounds down',
    )
    const lost: number[] = []
    for (const at of presses) {
      const r = new Round({ seed: SEED, introMs: INTRO })
      r.start(startT)
      r.input({ kind: 'press', t: at, g: 1 })
      r.advanceTo(at + rules.charge + 1)
      const banked = r.state.charged
      r.input({ kind: 'cancel', t: at + 450, g: 1 })
      r.advanceTo(at + 5000)
      const end = eventsOf(r.drain(), 'exchangeEnd')[0]
      if (!banked || !end?.result.charged) lost.push(at)
    }
    assert.deepEqual(lost, [], `${lost.length} of ${presses.length} growls held 450 ms did not bank at 400 ms`)
  })
})

describe('late delivery across a transition', () => {
  test('BUG: a press stamped before the dodge but delivered after it is not a counter tap', () => {
    // DESIGN §3.3: "A tap is a new press ... with 0 ≤ t − dodge ≤ 600"; §3: the controller "processes
    // each input at its own timestamp". Round.input() clamps a late press to the phase start, so a
    // press made 10 ms before the swipe, delivered after it, becomes a tap at dodge + 0.
    const h = harness()
    const tell = h.until('tellStart').t
    h.swipe(tell + 150)
    h.input({ kind: 'press', t: tell + 140, g: 900 }, { kind: 'release', t: tell + 170, g: 900 })
    h.advanceTo(tell + 150 + COUNTER_CLOSE)
    assert.deepEqual(h.all('counterTap'), [])
    assert.equal(h.last('exchangeEnd')?.result.dealt, 0)
  })

  test('a press stamped before the second tap but delivered after it is not the finisher press; a later new press is', () => {
    // DESIGN §3.4: the finisher press is the first new press after the window opens (at the second
    // tap). Clamped to the opening, the stale press would have been a finisher press at 0 ms.
    const h = harness()
    bankCharge(h, h.until('chewStart').t)
    const d = h.until('tellStart').t + 100
    h.swipe(d)
    h.tap(d + 50, 10)
    h.tap(d + 100, 10)
    assert.equal(h.state.phase, 'finisher')
    h.input({ kind: 'press', t: d + 90, g: 900 }, { kind: 'release', t: d + 400, g: 900 })
    assert.deepEqual(h.all('finisherPress'), [])
    assert.ok(Number.isNaN(h.state.finisherPressT))
    assert.equal(h.state.phase, 'finisher')
    const g = h.press(d + 500)
    h.release(d + 900, g)
    assert.deepEqual(h.last('finisherRelease'), { type: 'finisherRelease', t: d + 900, heldMs: 400, success: true })
    assert.equal(h.last('exchangeEnd')?.input.press, 400)
    clean(h)
  })

  test('a swipe stamped inside the grace but delivered after the close is a flinch; the strike lands at the close, not late', () => {
    const h = harness()
    const tell = h.until('tellStart').t
    h.advanceTo(tell + TELL_CLOSE + 8)
    h.swipe(tell + rules.dodge + 10)
    assert.deepEqual(h.all('struck'), [{ type: 'struck', t: tell + TELL_CLOSE, late: false, nerve: { mango: 3, cash: 4 } }])
    assert.deepEqual(h.last('preSwipe'), { type: 'preSwipe', t: tell + TELL_CLOSE })
    assert.equal(h.last('exchangeEnd')?.input.dodge, undefined)
  })

  test('a second tap stamped in the window but delivered after the close neither hits nor opens the finisher; the charge carries', () => {
    const h = harness()
    bankCharge(h, h.until('chewStart').t)
    const d = h.until('tellStart').t + 100
    h.swipe(d)
    h.tap(d + 50, 10)
    h.advanceTo(d + COUNTER_CLOSE + 5)
    const g = h.press(d + 590) // 55 ms late: past the 40 ms grace
    h.release(d + COUNTER_CLOSE + 20, g)
    assert.equal(h.all('counterTap').length, 1)
    assert.equal(h.all('finisherOpen').length, 0)
    const end = h.last('exchangeEnd')
    assert.equal(end?.t, d + COUNTER_CLOSE)
    assert.deepEqual(end?.result, { taken: 0, dealt: 1, charged: true })
    assert.equal(h.all('growlStart').length, 1, 'the late hold, lifted in recover, never growls')
  })

  test('a release stamped before the charge mark but delivered after it: the banked charge stands (decision)', () => {
    // "Nothing already emitted is rewritten": a 395 ms hold whose release arrives after the 400 ms
    // mark keeps the charge. The log then shows growlStop 5 ms before the charged event it follows.
    const h = harness()
    const chew = h.until('chewStart').t
    const g = h.press(chew + 100)
    h.advanceTo(chew + 100 + rules.charge + 6)
    h.release(chew + 100 + rules.charge - 5, g)
    assert.deepEqual(h.all('charged'), [{ type: 'charged', t: chew + 500 }])
    assert.equal(h.state.charged, true)
    assert.equal(h.until('exchangeEnd').result.charged, true)
  })
})

describe('counter agreement', () => {
  test('counterTap events and the displayed nerve agree with exchange() for random tap patterns', () => {
    const rng = new Rng(2027)
    const choose = (xs: readonly number[]): number => xs[rng.int(0, xs.length - 1)] ?? 0
    for (let k = 0; k < 250; k++) {
      const h = harness(1 + (k % 13))
      const tell = h.until('tellStart').t
      const d = tell + rng.int(0, rules.dodge)
      // The swipe gesture goes down at the tell start and lifts somewhere in the counter: never a tap.
      const sg = h.press(tell)
      h.swipe(d, 48, sg)
      const offsets = Array.from({ length: rng.int(0, 5) }, () => choose([0, 0, 1, 299, 300, 599, 600, 601, 640, 641, rng.int(0, 700)])).sort(
        (a, b) => a - b,
      )
      const inputs: Input[] = [{ kind: 'release', t: d + rng.int(0, 300), g: sg }]
      offsets.forEach((off, j) => {
        const g = 1000 + j
        inputs.push({ kind: 'press', t: d + off, g }, { kind: 'release', t: d + off + choose([0, 5, 25]), g })
      })
      // Expected from the rules: distinct press times in [0, 600] count, two at most, and the
      // counter ends at the second; presses after the close are not counter presses at all.
      const counted = new Set<number>()
      const expectTaps: [number, number][] = []
      const recorded: number[] = []
      for (const off of offsets) {
        if (counted.size >= 2 || off > COUNTER_CLOSE) break
        recorded.push(off)
        if (off <= rules.counter && !counted.has(off)) {
          counted.add(off)
          expectTaps.push([d + off, counted.size])
        }
      }
      const nerveAtTap: number[] = []
      for (const i of sortByTime(inputs)) {
        const before = h.all('counterTap').length
        h.input(i)
        if (h.all('counterTap').length > before) nerveAtTap.push(h.state.nerve.cash)
      }
      h.advanceTo(d + COUNTER_CLOSE)
      const label = `pattern ${k}: dodge +${d - tell}, taps ${offsets.join(',')}`
      assert.deepEqual(
        h.all('counterTap').map((e) => [e.t, e.n]),
        expectTaps,
        label,
      )
      assert.deepEqual(
        nerveAtTap,
        expectTaps.map(([, n]) => tuning.nerve - n),
        label,
      )
      const end = h.all('exchangeEnd')[0]
      assert.ok(end, label)
      assert.deepEqual(end.input.taps, recorded, label)
      assert.deepEqual(end.result, exchange(end.input), label)
      assert.equal(end.result.dealt, counted.size, label)
      assert.equal(end.nerve.cash, tuning.nerve - counted.size, label)
    }
  })
})

describe('event log invariants', () => {
  test('adversarial in-order play: audit-clean, time-ordered, nothing after roundEnd but one rematch, a sane clock, grid-free', () => {
    const seen = new Set<string>()
    // 160 seeds: the rarest path, a finisher window that expires unpressed, first shows at seed 148.
    for (let seed = 1; seed <= 160; seed++) {
      const player = new Adversary(seed * 7919)
      const { events, inputs } = playOut(seed, player)
      const label = `adversary seed ${seed}`
      checkLog(events, label, true)
      const clockBad = player.clock.filter((x, k) => !(x >= 0 && x <= tuning.durationMs) || x > (player.clock[k - 1] ?? tuning.durationMs))
      assert.deepEqual(clockBad, [], `${label}: timeLeftMs out of range or rising`)
      for (const stepMs of [1000 / 60, [16.7, 3, 33.4, 1, 9]]) {
        assert.deepEqual(simulate({ seed, inputs, stepMs, endT: END }).events, events, `${label}: depends on the frame grid`)
      }
      for (const e of events) {
        if (e.type === 'struck') seen.add(e.late ? 'struck late' : 'struck')
        else if (e.type === 'growlStop') seen.add(`growlStop ${e.reason}`)
        else if (e.type === 'counterTap') seen.add(`counterTap ${e.n}`)
        else if (e.type === 'finisherRelease') seen.add(e.success ? 'finisher hit' : 'finisher miss')
        else if (e.type === 'finisherExpire') seen.add(e.pressed ? 'expired pressed' : 'expired unpressed')
        else if (e.type === 'roundEnd') seen.add(`${e.reason} ${e.outcome}`)
        else if (e.type === 'bap') seen.add(`bap ${e.outcome}${Number.isNaN(e.release) ? ' held out' : ''}`)
        else if (e.type === 'cheapShot') seen.add(`cheapShot ${e.cause}`)
        else seen.add(e.type)
      }
    }
    const paths = ['struck late', 'growlStop cancel', 'growlStop tell', 'growlStop bap', 'charged', 'barOpen', 'preSwipe', 'flinch', 'counterTap 2', 'finisher hit']
    paths.push('finisher miss', 'expired pressed', 'expired unpressed', 'timeUp', 'rematch', 'ko loss', 'ko win')
    paths.push('bap hit', 'bap blocked', 'bap whiff', 'bap whiff held out', 'bap blocked held out', 'cheapShot whiff', 'cheapShot blocked', 'cheapShot flinch')
    paths.push('guardUp', 'guardDown', 'chewResume')
    for (const path of paths) assert.ok(seen.has(path), `the adversary never produced ${path} (saw ${[...seen].join(', ')})`)
  })

  test('late, duplicated, out-of-order and NaN-stamped delivery never breaks the round invariants', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const { inputs } = playOut(seed, new Adversary(seed * 104729))
      const rng = new Rng(seed * 13)
      const r = new Round({ seed })
      r.start(0)
      const events: GameEvent[] = []
      const clock: number[] = []
      for (const i of inputs) {
        if (rng.chance(0.3)) r.advanceTo(i.t + rng.range(0, 70)) // this one arrives late
        const j: Input = rng.chance(0.15) ? { ...i, t: i.t - rng.range(0, 40) } : i // or stamped early
        r.input(j)
        if (rng.chance(0.05)) r.input(j)
        if (rng.chance(0.03)) r.input({ ...j, t: Number.NaN })
        events.push(...r.drain())
        clock.push(r.state.timeLeftMs)
      }
      r.advanceTo(END)
      events.push(...r.drain())
      checkLog(events, `late seed ${seed}`, false)
      assert.ok(
        clock.every((x) => x >= 0 && x <= tuning.durationMs),
        `late seed ${seed}: timeLeftMs out of range`,
      )
    }
  })
})

describe('clock robustness', () => {
  test('advanceTo with an earlier t is harmless: no events, no state change, the same round afterwards', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const { inputs } = playOut(seed, new Adversary(seed * 31))
      const ref = simulate({ seed, inputs, stepMs: 10, endT: END })
      const r = new Round({ seed })
      r.start(0)
      const events: GameEvent[] = []
      let k = 0
      for (let t = 10; t <= END; t += 10) {
        for (let i = inputs[k]; i && i.t <= t; i = inputs[++k]) r.input(i)
        r.advanceTo(t)
        events.push(...r.drain())
        const before = r.state
        r.advanceTo(t - 250)
        r.advanceTo(t - 0.5)
        r.advanceTo(Number.NEGATIVE_INFINITY)
        assert.deepEqual(r.drain(), [], `seed ${seed} at ${t}`)
        assert.deepEqual(r.state, before, `seed ${seed} at ${t}`)
      }
      assert.deepEqual(events, ref.events, `seed ${seed}`)
      assert.deepEqual(r.state, ref.state, `seed ${seed}`)
    }
  })

  test('non-finite and non-number timestamps are ignored by input(), start() and advanceTo(NaN)', () => {
    const h = harness()
    const chew = h.until('chewStart').t
    const g = h.press(chew + 100)
    h.advanceTo(chew + 200)
    const before = h.state
    const bad: unknown[] = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, undefined, null, '1300', {}]
    for (const t of bad) {
      for (const kind of ['press', 'release', 'cancel', 'swipe']) {
        h.round.input({ kind, t, g: kind === 'press' ? 99 : g, left: 48 } as unknown as Input)
      }
    }
    h.round.advanceTo(Number.NaN)
    assert.deepEqual(h.round.drain(), [])
    assert.deepEqual(h.state, before)
    for (const t of bad) {
      const r = new Round({ seed: SEED })
      r.start(t as number)
      assert.equal(r.state.phase, 'idle', `start(${String(t)})`)
      assert.deepEqual(r.drain(), [])
    }
  })

  test('BUG: advanceTo() ignores targets that are not finite numbers, as start() and input() do', () => {
    // advanceTo() rejects only NaN. undefined fails every `d.t > target` test, so the loop fires every
    // remaining deadline and the round finishes on the spot (4 strikes, KO loss). +Infinity before
    // start() sets `now` to Infinity for good: the round that follows reports now NaN and
    // timeLeftMs 0 throughout (RoundState: "Latest time the controller has advanced to",
    // "Remaining round time").
    const problems: string[] = []
    const r = new Round({ seed: SEED, introMs: INTRO })
    r.start(0)
    r.advanceTo(INTRO + 100)
    r.drain()
    const before = r.state
    r.advanceTo(undefined as unknown as number)
    const fired = r.drain().map((e) => e.type)
    if (fired.length > 0 || r.state.phase !== before.phase) problems.push(`advanceTo(undefined) in the chew fired: ${fired.join(', ')}`)
    const idle = new Round({ seed: SEED, introMs: INTRO })
    idle.advanceTo(Number.POSITIVE_INFINITY)
    idle.start(0)
    idle.advanceTo(INTRO + 500)
    const s = idle.state
    if (s.now !== INTRO + 500 || s.timeLeftMs !== tuning.durationMs - 500) {
      problems.push(`after advanceTo(Infinity) while idle, at ${INTRO + 500}: now ${s.now}, timeLeftMs ${s.timeLeftMs}`)
    }
    assert.deepEqual(problems, [])
  })
})

describe('determinism', () => {
  test('very large, negative, fractional and non-finite seeds give valid, deterministic rounds', () => {
    const seeds = [0, -1, 0.5, 123456.789, 2 ** 31, 2 ** 32, 2 ** 32 + 7, 2 ** 53, Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER]
    seeds.push(1e300, -1e300, Number.MAX_VALUE, Number.NaN, Number.POSITIVE_INFINITY)
    for (const seed of seeds) {
      const a = simulate({ seed, stepMs: 16, endT: END, bot: new Bot(ATTRACT) })
      const b = simulate({ seed, stepMs: 1000 / 60, endT: END, bot: new Bot(ATTRACT) })
      assert.deepEqual(b.events, a.events, `seed ${seed}`)
      assert.deepEqual(auditEvents(a.events), [], `seed ${seed}`)
      assert.equal(firstOf(a.events, 'roundEnd')?.outcome, 'win', `seed ${seed}`)
      const chews = eventsOf(a.events, 'chewStart').map((c) => c.durationMs)
      assert.ok(chews.every((c) => Number.isInteger(c) && c >= tuning.chewMinMs && c <= tuning.chewMaxMs), `seed ${seed}: ${chews.join(',')}`)
      assert.deepEqual(chews, chewDurations(seed, chews.length))
    }
  })

  test('ten consecutive rounds from fresh Round objects are identical for identical seeds, wherever they start', () => {
    const players: [string, () => Player][] = [
      ['ATTRACT', () => new Bot(ATTRACT)],
      ['TIE', () => new Bot(TIE)],
      ['adversary', () => new Adversary(77)],
    ]
    for (const [name, make] of players) {
      let ref: GameEvent[] | null = null
      for (let k = 0; k < 10; k++) {
        const startT = k * 61_003
        const run = simulate({ seed: 0x5eed, stepMs: 5, startT, endT: startT + END, bot: make() })
        const rel = run.events.map((e) => ({ ...e, t: e.t - startT }))
        if (!ref) ref = rel
        else assert.deepEqual(rel, ref, `${name}: round ${k} differs`)
      }
    }
  })

  test('ten chained rematches with the same seed replay the same round each time', () => {
    let t0 = 0
    const logs: GameEvent[][] = []
    for (let k = 0; k < 10; k++) {
      const introMs = k === 0 ? tuning.introMs : tuning.rematchIntroMs
      const run = simulate({ seed: 31337, introMs, stepMs: 1000 / 60, startT: t0, endT: t0 + END, bot: new Rematcher(CLEAN_KO) })
      const rematch = firstOf(run.events, 'rematch')
      assert.ok(rematch, `round ${k} asked for a rematch`)
      const start = t0
      logs.push(run.events.filter((e) => e.t <= rematch.t).map((e) => ({ ...e, t: e.t - start })))
      t0 = rematch.t
    }
    for (let k = 2; k < 10; k++) assert.deepEqual(logs[k], logs[1], `rematch ${k}`)
    // The first round differs only by its longer intro.
    const strip = (log: readonly GameEvent[] | undefined, dt: number): GameEvent[] =>
      (log ?? []).filter((e) => e.type !== 'roundStart').map((e) => ({ ...e, t: e.t - dt }))
    assert.deepEqual(strip(logs[0], tuning.introMs - tuning.rematchIntroMs), strip(logs[1], 0))
  })

  test('two rounds advanced in lockstep do not influence each other', () => {
    const solo = [1, 2].map((seed) => simulate({ seed, inputs: playOut(seed, new Adversary(seed + 40)).inputs, stepMs: 5, endT: END }))
    const rounds = [1, 2].map((seed) => new Round({ seed }))
    const logs: GameEvent[][] = [[], []]
    for (const r of rounds) r.start(0)
    const frames = solo[0]?.frames ?? []
    frames.forEach((_, k) => {
      rounds.forEach((r, j) => {
        const f = solo[j]?.frames[k]
        if (!f) return
        for (const i of f.inputs) r.input(i)
        r.advanceTo(f.t)
        logs[j]?.push(...r.drain())
      })
    })
    assert.ok(frames.length > 0)
    assert.deepEqual(logs[0], solo[0]?.events)
    assert.deepEqual(logs[1], solo[1]?.events)
  })
})

describe('gesture recognizer', () => {
  test('BUG: a pointer that went down at a non-finite x never produces a swipe', () => {
    // DESIGN §3.2: a swipe needs the pointer to move ≥ 32 px in the dodge direction "from where it
    // went down". track() checks the move's x but not the down x, so NaN (or a down at ±Infinity on
    // the far side) passes `d < swipePx` and emits a swipe whose `left` is NaN or Infinity.
    const swipes: string[] = []
    for (const mirror of [false, true]) {
      for (const x0 of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
        const r = new GestureRecognizer({ mirror })
        r.pointerDown(1, 0, x0, 500)
        const out = [...r.pointerMove(1, 10, 200, 500), ...r.pointerUp(1, 20, 150, 500)]
        for (const i of out) if (i.kind === 'swipe') swipes.push(`mirror ${String(mirror)}, down at ${x0}: left ${i.left}`)
      }
    }
    assert.deepEqual(swipes, [])
  })

  test('exchange() treats a NaN swipe distance as a full dodge, so no NaN may reach it', () => {
    assert.deepEqual(exchange({ left: Number.NaN, dodge: 100 }), { taken: 0, dealt: 0, charged: false })
  })

  test('the round ignores a swipe whose distance is not a finite number; the gesture can still swipe (decision)', () => {
    // A swipe of unknown length is malformed input, like a non-finite timestamp: no dodge, no
    // strike, no flinch, and it does not use up the gesture's one swipe.
    const h = harness()
    const tell = h.until('tellStart').t
    const g = h.press(tell + 20)
    const before = h.events.length
    for (const left of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, undefined, '48']) {
      h.input({ kind: 'swipe', t: tell + 60, g, left } as unknown as Input)
    }
    assert.deepEqual(h.events.slice(before), [])
    assert.equal(h.state.phase, 'tell')
    h.swipe(tell + 90, 48, g)
    assert.deepEqual(h.last('dodge'), { type: 'dodge', t: tell + 90, dodgeMs: 90 })
    clean(h)
  })

  test('keyboard and pointer mixed: one active gesture at a time; ignored traffic never reaches the round (decision)', () => {
    // The docs only say extra fingers are ignored; gestures.ts also treats a held Space/Enter as the
    // one active gesture, so a finger during it (and Space/Enter during a finger) is ignored too. A
    // swipe key joins whichever gesture is active (gestures.test.ts, DESIGN §3 input rules).
    const h = harness()
    const r = new GestureRecognizer()
    const feed = (...batches: Input[][]): void => {
      for (const b of batches) h.input(...b)
    }
    const chew = h.until('chewStart').t
    const tell = chew + h.state.chewMs
    // Space held late enough in the chew that the tell, not the bar's end, stops the growl
    feed(r.keyDown('Space', tell - 600))
    // A finger while Space is held: no press, no swipe, no release, before or during the tell.
    feed(r.pointerDown(1, tell - 500, 200, 600), r.pointerMove(1, tell - 480, 100, 600), r.pointerUp(1, tell - 460, 100, 600))
    feed(r.pointerDown(2, tell + 50, 200, 600), r.pointerMove(2, tell + 60, 120, 600))
    feed(r.keyDown('ArrowLeft', tell + 100))
    assert.deepEqual(h.all('dodge'), [{ type: 'dodge', t: tell + 100, dodgeMs: 100 }])
    assert.equal(h.all('charged').length, 1)
    // Space owned the swipe, so lifting it is no tap; pointer 2 was never active.
    feed(r.pointerUp(2, tell + 120, 120, 600), r.keyUp('Space', tell + 150))
    assert.deepEqual(h.all('counterTap'), [])
    feed(r.pointerDown(3, tell + 200, 200, 600))
    feed(r.keyDown('Enter', tell + 230), r.keyUp('Enter', tell + 240))
    feed(r.pointerUp(3, tell + 250, 200, 600))
    feed(r.keyDown('Enter', tell + 300))
    assert.deepEqual(
      h.all('counterTap').map((e) => [e.t, e.n]),
      [
        [tell + 200, 1],
        [tell + 300, 2],
      ],
    )
    assert.equal(h.last('finisherOpen')?.t, tell + 300)
    feed(r.keyUp('Enter', tell + 320), r.pointerDown(4, tell + 400, 200, 600), r.pointerUp(4, tell + 800, 200, 600))
    assert.deepEqual(h.last('finisherRelease'), { type: 'finisherRelease', t: tell + 800, heldMs: 400, success: true })
    assert.equal(h.last('roundEnd')?.outcome, 'win')
    clean(h)
  })
})

describe('after the round', () => {
  test('nothing but a single rematch follows roundEnd, whatever is fed', () => {
    const h = harness()
    const r = new GestureRecognizer()
    const end = h.until('roundEnd')
    const n = h.events.length
    for (let t = end.t; t <= end.t + 3 * tuning.resultLockMs; t += 37) {
      h.input(...r.pointerDown(1, t, 200, 600), ...r.pointerMove(1, t + 5, 120, 600), ...r.pointerUp(1, t + 9, 120, 600))
      h.input(...r.keyDown('ArrowLeft', t + 11), ...r.keyDown('Space', t + 13), ...r.cancelAll(t + 15))
      h.advanceTo(t + 20)
    }
    h.round.start(end.t + 5000)
    h.advanceTo(end.t + 60000)
    const after = h.events.slice(n)
    assert.deepEqual(
      after.map((e) => e.type),
      ['rematch'],
    )
    const t = after[0]?.t ?? Number.NaN
    assert.ok(t >= end.t + tuning.resultLockMs && t < end.t + tuning.resultLockMs + 37, String(t - end.t))
    assert.equal(h.state.phase, 'over')
  })
})
