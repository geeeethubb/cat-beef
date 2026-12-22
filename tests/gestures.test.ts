// Gesture recognizer (docs/DESIGN.md §3 "Input rules") and its hand-off to the Round.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { rules, round as tuning } from '../src/tuning.ts'
import { GestureRecognizer } from '../src/sim/gestures.ts'
import { Harness } from '../src/sim/simulate.ts'
import type { Input } from '../src/sim/types.ts'

describe('pointer', () => {
  test('swipe at 31 px is nothing, 32 px emits once with left = distance', () => {
    const r = new GestureRecognizer()
    assert.deepEqual(r.pointerDown(1, 10, 200, 500), [{ kind: 'press', t: 10, g: 1 }])
    assert.deepEqual(r.pointerMove(1, 20, 200 - 31, 520), [])
    assert.deepEqual(r.pointerMove(1, 30, 200 - 32, 480), [{ kind: 'swipe', t: 30, g: 1, left: 32 }])
    assert.deepEqual(r.pointerMove(1, 40, 100, 500), [], 'one swipe per gesture')
    assert.deepEqual(r.pointerUp(1, 50, 90, 500), [{ kind: 'release', t: 50, g: 1 }])
  })

  test('left is the distance at the crossing move, which may overshoot', () => {
    const r = new GestureRecognizer()
    r.pointerDown(1, 0, 300, 500)
    assert.deepEqual(r.pointerMove(1, 16, 250, 500), [{ kind: 'swipe', t: 16, g: 1, left: 50 }])
  })

  test('a 31 px drag that lifts is a press and a release only', () => {
    const r = new GestureRecognizer()
    r.pointerDown(1, 0, 200, 500)
    r.pointerMove(1, 10, 169, 500)
    assert.deepEqual(r.pointerUp(1, 20, 169, 500), [{ kind: 'release', t: 20, g: 1 }])
  })

  test('only the dodge direction counts: rightward and vertical motion never swipe', () => {
    const r = new GestureRecognizer()
    r.pointerDown(1, 0, 200, 500)
    assert.deepEqual(r.pointerMove(1, 10, 260, 500), [])
    assert.deepEqual(r.pointerMove(1, 20, 200, 300), [])
    // Displacement is measured from the down point, not from the furthest point.
    assert.deepEqual(r.pointerMove(1, 30, 200 - 32, 500), [{ kind: 'swipe', t: 30, g: 1, left: 32 }])
  })

  test('slow drift while holding never swipes; a flick after it does (GAME.md: 32 px within 420 ms)', () => {
    const r = new GestureRecognizer()
    r.pointerDown(1, 0, 300, 600)
    // 2 s of drift, 1 px every 16 ms (62 px/s): 124 px in all, but never 32 px within 420 ms
    let x = 300
    for (let t = 16; t <= 1984; t += 16) assert.deepEqual(r.pointerMove(1, t, --x, 600), [], `drift at ${t} ms`)
    assert.equal(x, 176)
    // the flick is measured from where the thumb was 420 ms earlier: the sample at 1584 ms (x 201)
    assert.deepEqual(r.pointerMove(1, 2004, 160, 600), [{ kind: 'swipe', t: 2004, g: 1, left: 41 }])
    assert.deepEqual(r.pointerMove(1, 2020, 120, 600), [], 'still one swipe per gesture')
  })

  test('the window holds positions between moves: one late move after a still hold measures from the down point', () => {
    const r = new GestureRecognizer()
    r.pointerDown(1, 0, 200, 600)
    assert.deepEqual(r.pointerMove(1, 3000, 160, 600), [{ kind: 'swipe', t: 3000, g: 1, left: 40 }])
  })

  test('32 px spread over more than 420 ms is no swipe; the same 32 px inside 420 ms is', () => {
    const slow = new GestureRecognizer()
    slow.pointerDown(1, 0, 200, 600)
    for (let k = 1; k <= 32; k++) assert.deepEqual(slow.pointerMove(1, k * 15, 200 - k, 600), [], `slow at ${k * 15} ms`)
    const fast = new GestureRecognizer()
    fast.pointerDown(1, 0, 200, 600)
    for (let k = 1; k < 32; k++) assert.deepEqual(fast.pointerMove(1, k * 13, 200 - k, 600), [])
    assert.deepEqual(fast.pointerMove(1, 32 * 13, 168, 600), [{ kind: 'swipe', t: 416, g: 1, left: 32 }])
  })

  test('a fast flick whose moves were coalesced swipes on the up event', () => {
    const r = new GestureRecognizer()
    r.pointerDown(7, 0, 200, 500)
    assert.deepEqual(r.pointerUp(7, 60, 140, 500), [
      { kind: 'swipe', t: 60, g: 1, left: 60 },
      { kind: 'release', t: 60, g: 1 },
    ])
  })

  test('mirrored (left-handed): the dodge swipe goes right', () => {
    const r = new GestureRecognizer({ mirror: true })
    assert.equal(r.mirrored, true)
    r.pointerDown(1, 0, 200, 500)
    assert.deepEqual(r.pointerMove(1, 10, 100, 500), [])
    assert.deepEqual(r.pointerMove(1, 20, 232, 500), [{ kind: 'swipe', t: 20, g: 1, left: 32 }])
    r.pointerUp(1, 30, 232, 500)
    r.setMirror(false)
    r.pointerDown(1, 40, 200, 500)
    assert.deepEqual(r.pointerMove(1, 50, 260, 500), [])
    assert.deepEqual(r.pointerMove(1, 60, 168, 500), [{ kind: 'swipe', t: 60, g: 2, left: 32 }])
  })

  test('custom threshold', () => {
    const r = new GestureRecognizer({ swipePx: 48 })
    r.pointerDown(1, 0, 200, 500)
    assert.deepEqual(r.pointerMove(1, 10, 160, 500), [])
    assert.deepEqual(r.pointerMove(1, 20, 152, 500), [{ kind: 'swipe', t: 20, g: 1, left: 48 }])
  })

  test('extra fingers are ignored until the active pointer lifts', () => {
    const r = new GestureRecognizer()
    assert.deepEqual(r.pointerDown(1, 0, 200, 500), [{ kind: 'press', t: 0, g: 1 }])
    assert.deepEqual(r.pointerDown(2, 5, 300, 500), [])
    assert.deepEqual(r.pointerMove(2, 10, 100, 500), [], 'the second finger cannot swipe')
    assert.deepEqual(r.pointerUp(2, 15, 100, 500), [], 'nor release')
    assert.deepEqual(r.pointerCancel(2, 16), [], 'nor cancel')
    assert.equal(r.activeGesture, 1)
    assert.deepEqual(r.pointerUp(1, 20, 200, 500), [{ kind: 'release', t: 20, g: 1 }])
    assert.equal(r.activeGesture, null)
    // The finger that was ignored does not become active by lifting; a new down does.
    assert.deepEqual(r.pointerMove(2, 25, 0, 500), [])
    assert.deepEqual(r.pointerDown(2, 30, 300, 500), [{ kind: 'press', t: 30, g: 2 }])
  })

  test('pointercancel cancels the gesture; its later events are ignored', () => {
    const r = new GestureRecognizer()
    r.pointerDown(1, 0, 200, 500)
    assert.deepEqual(r.pointerCancel(1, 10), [{ kind: 'cancel', t: 10, g: 1 }])
    assert.deepEqual(r.pointerMove(1, 20, 100, 500), [])
    assert.deepEqual(r.pointerUp(1, 30, 100, 500), [])
  })

  test('gesture ids are monotonic, one per press', () => {
    const r = new GestureRecognizer()
    const gs: number[] = []
    for (let k = 0; k < 5; k++) {
      const [press] = r.pointerDown(1, k * 100, 200, 500)
      gs.push(press?.g ?? -1)
      r.pointerUp(1, k * 100 + 50, 200, 500)
    }
    assert.deepEqual(gs, [1, 2, 3, 4, 5])
  })
})

describe('keyboard', () => {
  test('Space and Enter press and release; key repeat is ignored', () => {
    const r = new GestureRecognizer()
    assert.deepEqual(r.keyDown('Space', 0, false), [{ kind: 'press', t: 0, g: 1 }])
    assert.deepEqual(r.keyDown('Space', 30, true), [])
    assert.deepEqual(r.keyDown('Enter', 40, false), [], 'a second press key while one is held')
    assert.deepEqual(r.keyUp('Enter', 50), [])
    assert.deepEqual(r.keyUp('Space', 60), [{ kind: 'release', t: 60, g: 1 }])
    assert.deepEqual(r.keyDown('Enter', 70), [{ kind: 'press', t: 70, g: 2 }])
    assert.deepEqual(r.keyUp('Enter', 80), [{ kind: 'release', t: 80, g: 2 }])
    assert.deepEqual(r.keyDown('KeyX', 90), [])
  })

  test('ArrowLeft / KeyA swipe with left = swipePx; alone they get their own gesture', () => {
    const r = new GestureRecognizer()
    assert.deepEqual(r.keyDown('ArrowLeft', 0), [{ kind: 'swipe', t: 0, g: 1, left: rules.swipe }])
    assert.deepEqual(r.keyDown('KeyA', 10), [{ kind: 'swipe', t: 10, g: 2, left: rules.swipe }])
    assert.deepEqual(r.keyDown('ArrowLeft', 20, true), [], 'repeat')
    assert.deepEqual(r.keyDown('ArrowRight', 30), [], 'wrong direction')
    assert.deepEqual(r.keyDown('KeyD', 40), [])
    assert.equal(r.activeGesture, null, 'a key swipe has no press to hold')
  })

  test('a key swipe while Space is held belongs to that gesture, once', () => {
    const r = new GestureRecognizer()
    r.keyDown('Space', 0)
    assert.deepEqual(r.keyDown('ArrowLeft', 100), [{ kind: 'swipe', t: 100, g: 1, left: rules.swipe }])
    assert.deepEqual(r.keyDown('KeyA', 120), [], 'one swipe per gesture')
    assert.deepEqual(r.keyUp('Space', 200), [{ kind: 'release', t: 200, g: 1 }])
  })

  test('mirrored: ArrowRight / KeyD swipe, ArrowLeft / KeyA do not', () => {
    const r = new GestureRecognizer({ mirror: true })
    assert.deepEqual(r.keyDown('ArrowLeft', 0), [])
    assert.deepEqual(r.keyDown('KeyA', 5), [])
    assert.deepEqual(r.keyDown('ArrowRight', 10), [{ kind: 'swipe', t: 10, g: 1, left: rules.swipe }])
    assert.deepEqual(r.keyDown('KeyD', 20), [{ kind: 'swipe', t: 20, g: 2, left: rules.swipe }])
  })

  test('a press key is ignored while a pointer is active, and the pointer while a key is held', () => {
    const r = new GestureRecognizer()
    r.pointerDown(1, 0, 200, 500)
    assert.deepEqual(r.keyDown('Space', 10), [])
    assert.deepEqual(r.keyUp('Space', 30), [])
    r.pointerUp(1, 40, 200, 500)
    r.keyDown('Space', 50)
    assert.deepEqual(r.pointerDown(2, 60, 200, 500), [])
    assert.deepEqual(r.pointerMove(2, 70, 100, 500), [])
    assert.deepEqual(r.keyUp('Space', 80), [{ kind: 'release', t: 80, g: 2 }])
  })

  test('a swipe key while a pointer is held is that gesture\'s one swipe (mouse hold + ArrowLeft)', () => {
    // GAME.md: "Allow a swipe while held" and "Support keyboard equivalents": the key is the swipe
    // of the active gesture, whichever source holds it, exactly as inside a held Space.
    const r = new GestureRecognizer()
    r.pointerDown(1, 0, 200, 500)
    assert.deepEqual(r.keyDown('ArrowLeft', 20), [{ kind: 'swipe', t: 20, g: 1, left: rules.swipe }])
    assert.deepEqual(r.keyDown('KeyA', 25), [], 'one swipe per gesture')
    assert.deepEqual(r.pointerMove(1, 30, 100, 500), [], 'nor a second swipe by moving')
    assert.deepEqual(r.pointerUp(1, 40, 100, 500), [{ kind: 'release', t: 40, g: 1 }])
    // A pointer that already swiped by moving keeps its one swipe.
    r.pointerDown(1, 50, 200, 500)
    assert.deepEqual(r.pointerMove(1, 60, 160, 500), [{ kind: 'swipe', t: 60, g: 2, left: 40 }])
    assert.deepEqual(r.keyDown('ArrowLeft', 70), [])
    // Mirrored: ArrowRight joins the held pointer, ArrowLeft does nothing.
    const m = new GestureRecognizer({ mirror: true })
    m.pointerDown(1, 0, 200, 500)
    assert.deepEqual(m.keyDown('ArrowLeft', 10), [])
    assert.deepEqual(m.keyDown('ArrowRight', 20), [{ kind: 'swipe', t: 20, g: 1, left: rules.swipe }])
  })

  test('cancelAll (pause, blur) cancels a held key; its keyup is then ignored', () => {
    const r = new GestureRecognizer()
    r.keyDown('Space', 0)
    assert.deepEqual(r.cancelAll(50), [{ kind: 'cancel', t: 50, g: 1 }])
    assert.deepEqual(r.keyUp('Space', 60), [])
    assert.deepEqual(r.cancelAll(70), [], 'nothing left to cancel')
    r.pointerDown(3, 80, 200, 500)
    assert.deepEqual(r.cancelAll(90), [{ kind: 'cancel', t: 90, g: 2 }])
  })
})

describe('recognizer into the round', () => {
  /** Feeds recognizer output into a harness. */
  const feed = (h: Harness, inputs: Input[]): void => {
    h.input(...inputs)
  }

  test('keyboard: hold Space into the tell (it closes the bar, no bap), ArrowLeft dodges, the release is no tap, a new press is', () => {
    const h = new Harness({ seed: 11, introMs: 800 })
    const r = new GestureRecognizer()
    const chew = h.until('chewStart').t
    const tell = chew + h.state.chewMs
    feed(h, r.keyDown('Space', tell - 600))
    feed(h, r.keyDown('Space', tell - 300, true))
    h.until('tellStart')
    assert.equal(h.all('charged').length, 1)
    assert.equal(h.all('barOpen').length, 1)
    assert.deepEqual(h.last('growlStop'), { type: 'growlStop', t: tell, reason: 'tell' })
    assert.equal(h.all('bap').length, 0)
    feed(h, r.keyDown('ArrowLeft', tell + 120))
    assert.deepEqual(h.last('dodge'), { type: 'dodge', t: tell + 120, dodgeMs: 120 })
    feed(h, r.keyUp('Space', tell + 150))
    assert.equal(h.all('counterTap').length, 0)
    feed(h, r.keyDown('Enter', tell + 200))
    feed(h, r.keyUp('Enter', tell + 230))
    feed(h, r.keyDown('Space', tell + 300))
    assert.deepEqual(
      h.all('counterTap').map((e) => [e.t, e.n]),
      [
        [tell + 200, 1],
        [tell + 300, 2],
      ],
    )
    assert.equal(h.state.phase, 'finisher')
    feed(h, r.keyUp('Space', tell + 340))
    feed(h, r.keyDown('Enter', tell + 400))
    feed(h, r.keyUp('Enter', tell + 800))
    const end = h.last('roundEnd')
    assert.equal(end?.outcome, 'win')
    assert.equal(end?.reason, 'ko')
  })

  test('touch: a thumb that drifts left while holding to growl is no pre-swipe, and its flick at the tell dodges', () => {
    const h = new Harness({ seed: 12, introMs: 800 })
    const r = new GestureRecognizer()
    const chew = h.until('chewStart').t
    const tell = chew + h.state.chewMs
    let x = 300
    // held late enough in the chew that the tell, not the bar's end, stops the growl
    feed(h, r.pointerDown(1, tell - 650, x, 700))
    // 0.9 px per 16 ms of drift through the rest of the chew and into the tell
    for (let t = tell - 634; t <= tell + 48; t += 16) {
      feed(h, r.pointerMove(1, t, (x -= 0.9), 700))
      h.advanceTo(t)
    }
    assert.equal(h.all('preSwipe').length, 0, 'drift is no pre-swipe')
    assert.equal(h.all('charged').length, 1, 'the hold charged')
    feed(h, r.pointerMove(1, tell + 70, x - 40, 700))
    assert.equal(h.last('dodge')?.t, tell + 70)
  })

  test('touch: press in the tell, drag 40 px left, lift, then two taps', () => {
    const h = new Harness({ seed: 12, introMs: 800 })
    const r = new GestureRecognizer()
    const tell = h.until('tellStart').t
    feed(h, r.pointerDown(1, tell + 40, 220, 700))
    feed(h, r.pointerMove(1, tell + 60, 205, 700))
    feed(h, r.pointerDown(2, tell + 70, 300, 700))
    feed(h, r.pointerMove(1, tell + 90, 180, 700))
    assert.deepEqual(h.last('dodge'), { type: 'dodge', t: tell + 90, dodgeMs: 90 })
    feed(h, r.pointerUp(1, tell + 130, 175, 700))
    feed(h, r.pointerDown(1, tell + 200, 200, 700))
    feed(h, r.pointerUp(1, tell + 240, 200, 700))
    feed(h, r.pointerDown(1, tell + 320, 200, 700))
    feed(h, r.pointerUp(1, tell + 350, 200, 700))
    const end = h.last('exchangeEnd')
    assert.deepEqual(end?.input.taps, [110, 230])
    assert.equal(end?.result.dealt, 2)
  })

  test('mouse: hold into the tell to bank, ArrowLeft in the tell dodges, lifting the mouse is no tap', () => {
    const h = new Harness({ seed: 14, introMs: 800 })
    const r = new GestureRecognizer()
    const chew = h.until('chewStart').t
    feed(h, r.pointerDown(1, chew + h.state.chewMs - 500, 200, 700))
    const tell = h.until('tellStart').t
    assert.equal(h.all('charged').length, 1)
    assert.equal(h.all('bap').length, 0)
    feed(h, r.keyDown('ArrowLeft', tell + 110))
    assert.deepEqual(h.last('dodge'), { type: 'dodge', t: tell + 110, dodgeMs: 110 })
    feed(h, r.pointerUp(1, tell + 160, 200, 700))
    assert.equal(h.all('counterTap').length, 0)
    feed(h, r.pointerDown(1, tell + 250, 200, 700))
    feed(h, r.pointerUp(1, tell + 280, 200, 700))
    assert.deepEqual(h.last('counterTap'), { type: 'counterTap', t: tell + 250, n: 1 })
    h.advanceTo(tell + 110 + rules.counter + tuning.graceMs)
    assert.deepEqual(h.last('exchangeEnd')?.input.taps, [140])
    assert.deepEqual(h.last('exchangeEnd')?.result, { taken: 0, dealt: 1, charged: true })
  })

  test('touch: hold, then lift in the gold zone: the bap lands; a second thumb held past the bar whiffs', () => {
    const h = new Harness({ seed: 12, introMs: 800 })
    const r = new GestureRecognizer()
    const chew = h.until('chewStart').t
    feed(h, r.pointerDown(1, chew + 40, 200, 700))
    feed(h, r.pointerMove(1, chew + 300, 196, 703))
    feed(h, r.pointerUp(1, chew + 40 + rules.charge + 300, 195, 703))
    assert.equal(h.last('bap')?.outcome, 'hit')
    assert.deepEqual(h.state.nerve, { mango: 4, cash: 3 })
    // the guard drops, the chew resumes: Space held from its start runs the bar out unless the tell comes first
    const resume = h.until('chewResume')
    feed(h, r.keyDown('Space', resume.t + 20))
    h.advanceTo(resume.t + 20 + rules.charge + 700)
    const runsOut = 20 + rules.charge + 700 < resume.durationMs
    assert.equal(h.last('growlStop')?.reason, runsOut ? 'bap' : 'tell')
    assert.equal(h.all('bap').length, runsOut ? 2 : 1)
    if (runsOut) assert.equal(h.last('bap')?.outcome, 'whiff')
  })

  test('blur mid-finisher cancels the press; the window stays open for a new one', () => {
    const h = new Harness({ seed: 13, introMs: 800 })
    const r = new GestureRecognizer()
    const chew = h.until('chewStart').t
    feed(h, r.pointerDown(1, chew + 20, 200, 700))
    feed(h, r.pointerUp(1, chew + 600, 200, 700))
    const tell = h.until('tellStart').t
    feed(h, r.keyDown('KeyA', tell + 100))
    feed(h, r.pointerDown(1, tell + 150, 200, 700))
    feed(h, r.pointerUp(1, tell + 170, 200, 700))
    feed(h, r.pointerDown(1, tell + 250, 200, 700))
    feed(h, r.pointerUp(1, tell + 270, 200, 700))
    const open = h.last('finisherOpen')?.t ?? Number.NaN
    assert.equal(open, tell + 250)
    feed(h, r.pointerDown(1, open + 100, 200, 700))
    feed(h, r.cancelAll(open + 500))
    feed(h, r.pointerUp(1, open + 550, 200, 700))
    assert.equal(h.all('finisherRelease').length, 0)
    feed(h, r.pointerDown(1, open + 600, 200, 700))
    feed(h, r.pointerUp(1, open + 1000, 200, 700))
    assert.deepEqual(h.last('finisherRelease'), { type: 'finisherRelease', t: open + 1000, heldMs: 400, success: true })
  })
})
