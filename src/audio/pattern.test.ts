// The la-wu chew rhythm (pure): beat spacing, alternation, escalation, and the chop exactly at the tell.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { round } from '../tuning.ts'
import { chewPattern, mangoTaunt } from './pattern.ts'

const durations = [round.chewMinMs, 1350, 1500, 1650, 1777, round.chewMaxMs]

describe('chewPattern', () => {
  for (const seed of [1, 2, 3, 7, 11, 42, 1234, 99999]) {
    for (const d of durations) {
      test(`seed ${seed}, ${d} ms`, () => {
        const start = 5000
        const beats = chewPattern(start, d, seed)
        assert.ok(beats.length >= 5, `at least 5 syllables, got ${beats.length}`)
        assert.equal(beats[0]!.t, start, 'first syllable on the chew start')
        beats.forEach((b, i) => {
          assert.equal(b.syllable, i % 2 === 0 ? 'la' : 'wu', 'la/wu alternate starting with la')
          assert.ok(b.intensity >= 0 && b.intensity <= 1)
          assert.ok(b.durMs > 60, 'no blip syllables')
        })
        for (let i = 0; i + 1 < beats.length; i++) {
          const gap = beats[i + 1]!.t - beats[i]!.t
          assert.ok(gap >= 150 - 1e-9 && gap <= 260 + 1e-9, `beat ${i} spacing ${gap}`)
          const b = beats[i]!
          assert.equal(b.cut, false)
          assert.ok(Math.abs(b.smackT - (b.t + b.durMs)) < 1e-9, 'smack lands as the jaw closes')
          assert.ok(b.smackT < beats[i + 1]!.t, 'smack before the next syllable')
        }
        const last = beats[beats.length - 1]!
        assert.equal(last.cut, true, 'last syllable is chopped by the tell')
        assert.ok(Number.isNaN(last.smackT), 'no smack after the chop')
        assert.ok(Math.abs(last.t + last.durMs - (start + d)) < 1e-9, 'silence starts exactly at the tell')
        assert.ok(last.intensity >= 0.9, 'the chew peaks right before the tell')
        assert.ok(beats[0]!.intensity < last.intensity - 0.4, 'escalates')
      })
    }
  }

  test('deterministic per seed', () => {
    assert.deepEqual(chewPattern(0, 1600, 5), chewPattern(0, 1600, 5))
    assert.notDeepEqual(chewPattern(0, 1600, 5), chewPattern(0, 1600, 6))
  })
})

describe('mangoTaunt', () => {
  test('three uneven beats', () => {
    const b = mangoTaunt(100, 3)
    assert.equal(b.length, 3)
    assert.equal(b[0]!.t, 100)
    const g1 = b[1]!.t - b[0]!.t
    const g2 = b[2]!.t - b[1]!.t
    assert.ok(g1 > 0 && g2 > 0 && g1 !== g2)
  })
})
