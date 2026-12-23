// The audio tuning lives in the shared tables: the growl's shape and the layers' levels in src/tuning.ts
// (audio.growl, audio.layerDb), the ducks in the registry (src/audio/cues.ts DUCK, REPLY_DUCK). The code reads them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DUCK, REPLY_DUCK } from '../src/audio/cues.ts'
import { dbToGain } from '../src/audio/dsp.ts'
import { LAYERS } from '../src/audio/layers.ts'
import { BITE, GROWL_GAIN, GROWL_HOLD } from '../src/audio/synth/sampled.ts'
import { audio } from '../src/tuning.ts'

test("the held growl's shape comes from tuning.ts", () => {
  const g = audio.growl
  assert.equal(GROWL_GAIN, dbToGain(g.gainDb))
  assert.equal(BITE, g.bite)
  assert.deepEqual(GROWL_HOLD, { full: g.full, swell: dbToGain(g.swellDb), swellAt: g.swellAt, handoff: g.handoff })
  assert.ok(g.handoff[0] < g.handoff[1] && g.handoff[1] <= g.full && g.full < g.swellAt, 'handoff, then full voice, then the swell')
})

test("the layers' levels come from tuning.ts, and the ducks from the registry", () => {
  const db = (name: string, cue: string): unknown => LAYERS[name]?.find((l) => l.cue === cue)?.params?.gainDb
  assert.equal(db('swipeWhoosh', 'catSpit'), audio.layerDb.swipeSpit)
  assert.equal(db('finisherSlap', 'catSpit'), audio.layerDb.finisherSpit)
  assert.equal(db('bapBlocked', 'catGrumble'), audio.layerDb.blockedGrumble)
  assert.equal(db('guardUp', 'catGrumble'), audio.layerDb.guardGrumble)
  assert.equal(LAYERS.guardUp?.find((l) => l.cue === 'catGrumble')?.duck, REPLY_DUCK)
  assert.ok(Object.keys(DUCK).length >= 3)
})
