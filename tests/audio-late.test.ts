// Late plays (src/audio/cues.ts lateAllowanceMs): the director fires contact cues from its timed queue
// on the next frame, so after a hitch they arrive late. They must sound late rather than vanish; the
// chew's syllables and the cues the tell chokes keep the strict window so nothing lands in the tell.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { CUES, CUE_NAMES, LATE_MS, lateAllowanceMs } from '../src/audio/cues.ts'

describe('late allowance', () => {
  test('the chew and the tell-choked cues stay strict', () => {
    for (const c of ['lawu', 'lawuMango', 'smack', 'growl', 'charged', 'ringOpen'] as const) {
      assert.equal(lateAllowanceMs(CUES[c]), LATE_MS.strict, c)
    }
  })

  test('contacts, reactions, whooshes and stings sound late rather than vanish', () => {
    for (const c of ['slap', 'finisherSlap', 'struck', 'collarTick', 'cashReact', 'mangoHurt', 'spectatorOoh', 'swipeWhoosh', 'duckSwish', 'finisherWhiff', 'boxCrash', 'winSting', 'loseSting', 'carAlarm', 'rematchWhoosh', 'uiTap', 'catHiss', 'catSpit', 'catGrumble', 'catPurr', 'catStartle'] as const) {
      assert.ok(lateAllowanceMs(CUES[c]) >= 250, `${c}: ${lateAllowanceMs(CUES[c])} ms`)
    }
  })

  test('a hitch of a few phone frames still lands the hit', () => {
    // a 30 fps phone frame plus a GC pause: the queue fires about 120 ms after the contact
    const late = 120
    for (const c of ['slap', 'finisherSlap', 'struck'] as const) assert.ok(late <= lateAllowanceMs(CUES[c]), c)
    assert.ok(late > lateAllowanceMs(CUES.lawu), 'a stale chew syllable is still dropped')
  })

  test('only cues the tell chokes are strict, unless a cue opts out', () => {
    for (const c of CUE_NAMES) {
      const d = CUES[c]
      if (d.lateMs !== undefined) assert.equal(lateAllowanceMs(d), d.lateMs, c)
      else assert.equal(lateAllowanceMs(d), d.chokeOnTell ? LATE_MS.strict : LATE_MS.lenient, c)
    }
    assert.equal(lateAllowanceMs({ lateMs: 5, chokeOnTell: true }), 5, 'an explicit allowance wins')
  })
})
