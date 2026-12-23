// V2 press rules for the pads, the arena and the keys (src/sim/pads.ts): a press on pointerdown, one pointer per
// zone, a second finger on the other zone is a press of its own, cancel and blur release without a press, key
// repeats never press.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { KeyTracker, PadTracker, keyVerb, verbOf } from '../src/sim/pads.ts'

describe('pads', () => {
  test('a pointerdown on a free pad is one press; the same pad ignores other pointers until it ends', () => {
    const p = new PadTracker()
    assert.equal(p.down('bap', 1), true)
    assert.equal(p.down('bap', 2), false, 'a second finger on the held pad')
    assert.equal(p.down('bap', 1), false, 'a repeated down of the holding pointer')
    assert.equal(p.end(2), null, 'an ignored pointer ending frees nothing')
    assert.equal(p.holding('bap'), true)
    assert.equal(p.end(1), 'bap')
    assert.equal(p.down('bap', 3), true, 'free again after the holding pointer ends')
  })

  test('a second finger on the other pad is a new press', () => {
    const p = new PadTracker()
    assert.equal(p.down('duck', 1), true)
    assert.equal(p.down('bap', 2), true)
    assert.equal(p.down('arena', 3), true, 'the arena is a zone of its own')
    assert.equal(p.down('arena', 4), false)
    assert.deepEqual([p.end(1), p.end(2), p.end(3)], ['duck', 'bap', 'arena'])
  })

  test('a double tap on one pad is two presses', () => {
    const p = new PadTracker()
    assert.equal(p.down('bap', 7), true)
    p.end(7)
    assert.equal(p.down('bap', 8), true)
  })

  test('cancel and blur release without a press; only the primary button presses', () => {
    const p = new PadTracker()
    p.down('duck', 1)
    p.down('bap', 2)
    assert.deepEqual(p.releaseAll().sort(), ['bap', 'duck'])
    assert.equal(p.holding('duck') || p.holding('bap'), false)
    assert.equal(p.down('duck', 1), true, 'the next down presses')
    assert.equal(p.down('bap', 5, 2), false, 'a right click')
    assert.equal(p.holding('bap'), false)
  })

  test('the arena fires BAP', () => {
    assert.equal(verbOf('arena'), 'bap')
    assert.equal(verbOf('bap'), 'bap')
    assert.equal(verbOf('duck'), 'duck')
  })
})

describe('keys', () => {
  test('Space and Enter BAP, A and ArrowLeft DUCK; D and ArrowRight only when mirrored', () => {
    assert.equal(keyVerb('Space'), 'bap')
    assert.equal(keyVerb('Enter'), 'bap')
    assert.equal(keyVerb('KeyA'), 'duck')
    assert.equal(keyVerb('ArrowLeft'), 'duck')
    assert.equal(keyVerb('KeyD'), null)
    assert.equal(keyVerb('ArrowRight'), null)
    assert.equal(keyVerb('KeyD', true), 'duck')
    assert.equal(keyVerb('ArrowRight', true), 'duck')
    assert.equal(keyVerb('ArrowLeft', true), 'duck')
    assert.equal(keyVerb('KeyM'), null)
  })

  test('a held key is one press: repeats and a second keydown before the keyup are not', () => {
    const k = new KeyTracker()
    assert.equal(k.press('Space'), true)
    assert.equal(k.press('Space', true), false)
    assert.equal(k.press('Space'), false, 'no keyup yet')
    k.release('Space')
    assert.equal(k.press('Space'), true)
    assert.equal(k.press('KeyA'), true, 'another key presses while Space is held')
  })

  test('blur releases every key; a repeat after it is still no press', () => {
    const k = new KeyTracker()
    k.press('KeyA')
    k.releaseAll()
    assert.equal(k.press('KeyA', true), false)
    k.release('KeyA')
    assert.equal(k.press('KeyA'), true)
  })
})
