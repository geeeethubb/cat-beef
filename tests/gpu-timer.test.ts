// GPU frame timer (src/render/gpu-timer.ts) on a fake WebGL2 context: one render in `every` is timed and read back
// renders later, a disjoint result is dropped, a stale reading is no reading, and a GPU that falls behind (every
// query slot waiting on a result) holds the timer up only until its results come in.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { render } from '../src/tuning.ts'
import { gpuTimer, type GpuTimer } from '../src/render/gpu-timer.ts'

const TIME_ELAPSED_EXT = 0x88bf
const GPU_DISJOINT_EXT = 0x8fbb
const CURRENT_QUERY = 0x8865
const QUERY_RESULT = 0x8866
const QUERY_RESULT_AVAILABLE = 0x8867

interface FakeQuery {
  readonly id: number
  ns: number
  readyAt: number
}

/**
 * The timer-query calls of a WebGL2 context. A result is ready `latency` renders after the render that ended its
 * query, and none is ready while the GPU is `stalled` or the context lost. Render r takes (2000 + r) us on the GPU.
 */
class FakeGL {
  readonly CURRENT_QUERY = CURRENT_QUERY
  readonly QUERY_RESULT = QUERY_RESULT
  readonly QUERY_RESULT_AVAILABLE = QUERY_RESULT_AVAILABLE
  frame = 0
  latency = 1
  stalled = false
  disjointNext = false
  lost = false
  ext = true
  /** A query someone else is running (another profiler). */
  foreign: FakeQuery | null = null
  created = 0
  /** Renders a query began on. */
  readonly timed: number[] = []
  current: FakeQuery | null = null
  getExtension(name: string): unknown {
    return this.ext && name === 'EXT_disjoint_timer_query_webgl2' ? { TIME_ELAPSED_EXT, GPU_DISJOINT_EXT } : null
  }
  isContextLost(): boolean {
    return this.lost
  }
  getQuery(target: number, pname: number): FakeQuery | null {
    assert.equal(target, TIME_ELAPSED_EXT)
    assert.equal(pname, CURRENT_QUERY)
    return this.current ?? this.foreign
  }
  createQuery(): FakeQuery {
    return { id: this.created++, ns: 0, readyAt: Infinity }
  }
  beginQuery(target: number, q: FakeQuery): void {
    assert.equal(target, TIME_ELAPSED_EXT)
    assert.equal(this.current ?? this.foreign, null, 'one TIME_ELAPSED query at a time')
    this.current = q
    q.readyAt = Infinity
    this.timed.push(this.frame)
  }
  endQuery(target: number): void {
    assert.equal(target, TIME_ELAPSED_EXT)
    const q = this.current
    assert.ok(q, 'endQuery while a query runs')
    q.ns = (2000 + this.frame) * 1000
    q.readyAt = this.frame + this.latency
    this.current = null
  }
  getQueryParameter(q: FakeQuery, pname: number): unknown {
    if (pname === QUERY_RESULT_AVAILABLE) return !this.lost && !this.stalled && this.frame >= q.readyAt
    assert.equal(pname, QUERY_RESULT)
    assert.ok(this.frame >= q.readyAt, 'a result read before it is available')
    return q.ns
  }
  getParameter(pname: number): unknown {
    assert.equal(pname, GPU_DISJOINT_EXT)
    const d = this.disjointNext
    this.disjointNext = false
    return d
  }
}

const make = (gl: FakeGL, every: number = render.sampleEvery): GpuTimer =>
  gpuTimer(gl as unknown as WebGL2RenderingContext, every)

/** `count` renders as stage.render() does them (begin, draw, end), then the next frame; the reading after each. */
function renders(timer: GpuTimer, gl: FakeGL, count: number): number[] {
  const out: number[] = []
  for (let k = 0; k < count; k++) {
    timer.begin()
    timer.end()
    out.push(timer.ms)
    gl.frame++
  }
  return out
}

describe('GPU frame timer', () => {
  test('times one render in every and reads it back on a later timed render, reusing its queries', () => {
    assert.equal(render.sampleEvery, 4)
    const gl = new FakeGL()
    const timer = make(gl)
    const ms = renders(timer, gl, 40)
    assert.deepEqual(gl.timed, [0, 4, 8, 12, 16, 20, 24, 28, 32, 36])
    assert.ok(ms.slice(0, 4).every(Number.isNaN), 'no reading before the first result is read')
    assert.deepEqual(ms.slice(4, 12), [2, 2, 2, 2, 2.004, 2.004, 2.004, 2.004], 'held between timed renders')
    assert.equal(gl.created, 2)
  })

  test('a disjoint result is dropped', () => {
    const gl = new FakeGL()
    const timer = make(gl, 4)
    renders(timer, gl, 5) // render 0's result, read on render 4
    assert.equal(timer.ms, 2)
    gl.disjointNext = true
    renders(timer, gl, 4) // render 4's, read on render 8, spans a disjoint event
    assert.equal(timer.ms, 2)
    renders(timer, gl, 4) // render 8's, read on render 12
    assert.equal(timer.ms, 2.008)
  })

  test('30 renders without a result: no reading', () => {
    const gl = new FakeGL()
    const timer = make(gl, 4)
    renders(timer, gl, 5)
    gl.stalled = true
    const ms = renders(timer, gl, 40) // renders 5-44; the last result was read on render 4
    assert.equal(ms[29], 2, '30 renders on')
    assert.ok(Number.isNaN(ms[30]!), '31 renders on')
  })

  test('a GPU that falls behind holds the timer up only until its results come in', () => {
    for (const every of [1, 4]) {
      const gl = new FakeGL()
      const timer = make(gl, every)
      renders(timer, gl, 20)
      assert.ok(Number.isFinite(timer.ms))
      // a hitch (a long upload, a busy GPU): no result for 200 renders, every query slot fills and waits
      gl.stalled = true
      renders(timer, gl, 200)
      assert.ok(Number.isNaN(timer.ms))
      const timedBefore = gl.timed.length
      gl.stalled = false
      const ms = renders(timer, gl, 2 * every + 1)
      assert.ok(Number.isFinite(ms.at(-1)!), `every ${every}: a reading again`)
      assert.ok(gl.timed.length > timedBefore, `every ${every}: timing again`)
    }
  })

  test('results three timed renders late still give a reading on every timed render', () => {
    const gl = new FakeGL()
    gl.latency = 12 // three timed renders at every 4
    const timer = make(gl, 4)
    const ms = renders(timer, gl, 100)
    assert.ok(ms.slice(16).every(Number.isFinite))
    assert.equal(ms[99], (2000 + 84) / 1000, 'render 96 reads render 84')
  })

  test("another profiler's query: the timer skips rather than nest", () => {
    const gl = new FakeGL()
    gl.foreign = { id: -1, ns: 0, readyAt: Infinity }
    const timer = make(gl, 4)
    renders(timer, gl, 12)
    assert.deepEqual(gl.timed, [])
    assert.ok(Number.isNaN(timer.ms))
    gl.foreign = null
    renders(timer, gl, 8) // renders 12-19
    assert.deepEqual(gl.timed, [12, 16])
    assert.equal(timer.ms, 2.012)
  })

  test('without the extension: no queries and no reading', () => {
    const gl = new FakeGL()
    gl.ext = false
    const timer = make(gl)
    renders(timer, gl, 20)
    assert.equal(gl.created, 0)
    assert.ok(Number.isNaN(timer.ms))
  })

  test('a restored context starts over: the old queries are dropped and the next render is timed', () => {
    const gl = new FakeGL()
    const timer = make(gl, 4)
    renders(timer, gl, 6)
    assert.equal(timer.ms, 2)
    gl.lost = true
    renders(timer, gl, 3) // renders 6-8: render 8 is due, but nothing starts or reads on a lost context
    assert.deepEqual(gl.timed, [0, 4])
    gl.lost = false
    timer.reset() // webglcontextrestored
    assert.ok(Number.isNaN(timer.ms))
    renders(timer, gl, 5) // renders 9-13
    assert.deepEqual(gl.timed, [0, 4, 9, 13])
    assert.equal(timer.ms, 2.009)
  })
})
