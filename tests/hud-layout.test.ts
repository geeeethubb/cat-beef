// HUD layout table (src/hud/layout.ts): the callout lane clears every prompt, the replay badge sits where only
// prompts go, and the result screen's tap targets are thumb sized without the REPLAY slop reaching the hint.
// Art units: 1u = HUD width / 941; at 360 px wide 44 CSS px = 115u. The rendered gate is e2e/readability.spec.ts.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ALARM,
  BAP_BAR,
  BAP_CALL,
  BAP_LABEL,
  BAP_THUMB,
  CALL_CENTRE,
  CAUSE_CALL,
  CAUSE_POP,
  CHEAP_CALL,
  CHEAP_POP,
  GROWL_HINT,
  CHEWED,
  DODGE_CALL,
  DRAW_PLATE,
  LANE,
  LANE_POP,
  LATE_CALL,
  PROMPT_SPANS,
  REMATCH_BTN,
  REPLAY_BADGE,
  REPLAY_BTN,
  RESULT_HINT,
  RESULT_HIT,
  SETTLED,
  STOLEN,
  lineSpan,
  rectSpan,
  scaleSpan,
  spansOverlap,
  withSlop,
  type Span,
} from '../src/hud/layout.ts'

const THUMB_U = 115
const allPrompts: Span[] = Object.values(PROMPT_SPANS).flat()
const topOf = (spans: readonly Span[]): number => Math.max(...spans.map((s) => s[1]))

describe('callout lane', () => {
  const dodge: Span[] = [lineSpan(DODGE_CALL.text), rectSpan(DODGE_CALL.arrow)]
  const late: Span[] = [lineSpan(LATE_CALL)]

  test('the lane starts above the top of every prompt', () => {
    assert.ok(LANE[0] > topOf(allPrompts), `lane ${LANE[0]} vs prompts up to ${topOf(allPrompts)}`)
  })

  test('PERFECT DODGE and TOO LATE sit inside the lane at rest and at the top of their pop-in', () => {
    for (const [name, spans, c] of [
      ['dodge', dodge, CALL_CENTRE.dodge],
      ['late', late, CALL_CENTRE.late],
    ] as const) {
      for (const s of spans) {
        assert.ok(s[0] >= LANE[0] && s[1] <= LANE[1], `${name} ${s} inside ${LANE}`)
        const popped = scaleSpan(s, c, LANE_POP)
        assert.ok(popped[1] <= LANE[1] + 1e-9, `${name} popped top ${popped[1]} <= ${LANE[1]}`)
        for (const p of allPrompts) assert.ok(!spansOverlap(s, p), `${name} ${s} clear of prompt ${p}`)
      }
    }
  })
})

describe('release to bap', () => {
  const calls = [
    ['BAP!', lineSpan(BAP_CALL), CALL_CENTRE.bap, LANE_POP],
    ['BLOCKED / WHIFF / TOO EARLY', lineSpan(CAUSE_CALL), CALL_CENTRE.cause, CAUSE_POP],
    ['CHEAP SHOT', lineSpan(CHEAP_CALL), CALL_CENTRE.cheap, CHEAP_POP],
  ] as const

  test('BAP!, the cause line and CHEAP SHOT sit inside the lane at rest and at the top of their pop-in, clear of every prompt', () => {
    for (const [name, s, c, pop] of calls) {
      assert.ok(s[0] >= LANE[0] && s[1] <= LANE[1], `${name} ${s} inside ${LANE}`)
      const popped = scaleSpan(s, c, pop)
      assert.ok(popped[0] >= LANE[0] - 1e-9 && popped[1] <= LANE[1] + 1e-9, `${name} popped ${popped} inside ${LANE}`)
      for (const p of allPrompts) assert.ok(!spansOverlap(popped, p), `${name} ${popped} clear of prompt ${p}`)
    }
  })

  test('CHEAP SHOT pops under the cause line without touching it (they show together)', () => {
    const cause = scaleSpan(lineSpan(CAUSE_CALL), CALL_CENTRE.cause, CAUSE_POP)
    const cheap = scaleSpan(lineSpan(CHEAP_CALL), CALL_CENTRE.cheap, CHEAP_POP)
    assert.ok(cheap[1] <= cause[0], `cheap ${cheap} under cause ${cause}`)
  })

  test('the bar, its label and the thumb disc stack without overlapping, under the growl prompt’s hint row', () => {
    const thumb: Span = [BAP_THUMB.cB - BAP_THUMB.d / 2, BAP_THUMB.cB + BAP_THUMB.d / 2]
    const label = lineSpan(BAP_LABEL)
    const bar: Span = [BAP_BAR.bottom - BAP_BAR.marker.over, BAP_BAR.bottom + BAP_BAR.height + BAP_BAR.marker.over]
    assert.ok(!spansOverlap(thumb, label) && !spansOverlap(label, bar), `thumb ${thumb}, label ${label}, bar ${bar}`)
    assert.ok(thumb[0] >= 0, 'the thumb disc is on the HUD')
    assert.ok(bar[1] <= GROWL_HINT.row.bottom, `the bar (up to ${bar[1]}) under the hint row (from ${GROWL_HINT.row.bottom})`)
    assert.ok(BAP_BAR.left >= 0 && BAP_BAR.left + BAP_BAR.width <= 941, 'the bar fits the HUD width')
  })
})

describe('replay badge', () => {
  test('inside the prompt band (the prompts are hidden in the replay) and under the callout lane', () => {
    const spans = [rectSpan(REPLAY_BADGE.plate), lineSpan(REPLAY_BADGE.hint)]
    for (const s of spans) assert.ok(s[0] >= 0 && s[1] < LANE[0], `badge ${s}`)
  })
})

describe('result screen', () => {
  const replay = withSlop(REPLAY_BTN.rect, REPLAY_BTN.slop)
  const rematch = withSlop(REMATCH_BTN.rect, REMATCH_BTN.slop)
  const hint = lineSpan(RESULT_HINT)

  test('both targets are at least 44 CSS px each way at 360 px wide', () => {
    for (const [name, r] of [
      ['replay', replay],
      ['rematch', rematch],
    ] as const) {
      assert.ok(r.width >= THUMB_U && r.height >= THUMB_U, `${name} ${r.width} x ${r.height}u`)
    }
  })

  test('the REPLAY slop stops above the tap hint; the two slops meet without overlapping', () => {
    assert.ok(rectSpan(replay)[0] >= hint[1], `replay slop from B ${rectSpan(replay)[0]}, hint up to ${hint[1]}`)
    assert.equal(rectSpan(replay)[1], rectSpan(rematch)[0])
  })

  test('the hint line has its own rematch target, full width, from the bottom up to the REPLAY slop', () => {
    // the browser moves a touch to the nearest clickable element: the hint needs one of its own under it
    assert.deepEqual([RESULT_HIT.left, RESULT_HIT.width], [0, 941])
    assert.equal(rectSpan(RESULT_HIT)[0], 0)
    assert.equal(rectSpan(RESULT_HIT)[1], rectSpan(replay)[0], 'it ends where the REPLAY slop starts')
    assert.ok(rectSpan(RESULT_HIT)[1] >= hint[1], 'it covers the whole hint line box')
    assert.ok(RESULT_HIT.height >= THUMB_U * 0.4, `${RESULT_HIT.height}u tall`)
  })

  test('the headings clear the REMATCH plate once it shows', () => {
    const plateTop = rectSpan(REMATCH_BTN.rect)[1]
    const settled = lineSpan(SETTLED.text).map((b) => b + SETTLED.lift) as unknown as Span
    assert.ok(SETTLED.spark1.bottom + SETTLED.lift >= rectSpan(rematch)[1], 'the spark under BEEF SETTLED clears the REMATCH slop')
    assert.ok(settled[0] > plateTop)
    for (const t of [STOLEN, CHEWED, ALARM]) assert.ok(lineSpan(t)[0] >= rectSpan(rematch)[1], `heading line box from ${lineSpan(t)[0]}`)
    assert.ok(DRAW_PLATE.bottom >= lineSpan(ALARM)[0] + 0.7 * ALARM.F, 'DRAW sits above the CAR ALARM caps')
  })
})
