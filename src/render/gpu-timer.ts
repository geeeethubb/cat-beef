// GPU frame timer for the dynamic-resolution governor (src/game/pacing.ts): EXT_disjoint_timer_query_webgl2 around
// one render in `every`. Only plain WebGL2 calls on the context it is given, so tests drive it with a fake context.

/** Unread results the timer keeps: with this many outstanding it starts no query until one is read. */
const MAX_PENDING = 4
/** Renders without a result after which there is no reading (the timer may be blocked or starved). */
const MAX_AGE = 30

export interface GpuTimer {
  /** Before a render: starts a query on one render in `every`. */
  begin(): void
  /** After a render: ends its query and, on a timed render, reads every result that is ready. */
  end(): void
  /** After a restored context: the extension and the queries died with the old one. */
  reset(): void
  /** GPU ms of a recent timed render; NaN without the extension, or after MAX_AGE renders without a result. */
  readonly ms: number
}

/**
 * One TIME_ELAPSED query around one render in `every`, read back a few renders later (results are never ready in the
 * frame that issued them); a disjoint result (clock change, context switch) is dropped. The results are read on every
 * timed render, whether or not its own query started: when the GPU falls MAX_PENDING timed renders behind, the queue
 * drains once the results come in, and the timer carries on.
 */
export function gpuTimer(gl: WebGL2RenderingContext, every: number): GpuTimer {
  type Ext = { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number }
  const n = Math.max(1, Math.floor(every))
  let ext: Ext | null = null
  const pending: WebGLQuery[] = []
  const free: WebGLQuery[] = []
  let active: WebGLQuery | null = null
  let ms = Number.NaN
  /** Renders since the last result. */
  let age = 0
  let renders = 0
  /** This render is a timed one: a query was due, whether or not it could start. */
  let due = false
  const reset = (): void => {
    ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as Ext | null
    pending.length = 0
    free.length = 0
    active = null
    ms = Number.NaN
    age = 0
    renders = 0
    due = false
  }
  reset()
  return {
    begin() {
      due = renders++ % n === 0
      if (!due || !ext || active || pending.length >= MAX_PENDING || gl.isContextLost()) return
      // someone else's timer is running (one query per target at a time): skip rather than raise GL errors
      if (gl.getQuery(ext.TIME_ELAPSED_EXT, gl.CURRENT_QUERY)) return
      const q = free.pop() ?? gl.createQuery()
      if (!q) return
      gl.beginQuery(ext.TIME_ELAPSED_EXT, q)
      active = q
    },
    end() {
      age++
      if (!ext || !due) return
      due = false
      if (active) {
        gl.endQuery(ext.TIME_ELAPSED_EXT)
        pending.push(active)
        active = null
      }
      while (pending.length) {
        const q = pending[0]!
        if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break
        const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT) as boolean
        const ns = gl.getQueryParameter(q, gl.QUERY_RESULT) as number
        pending.shift()
        free.push(q)
        if (!disjoint) {
          ms = ns / 1e6
          age = 0
        }
      }
    },
    reset,
    get ms() {
      return age > MAX_AGE ? Number.NaN : ms
    },
  }
}
