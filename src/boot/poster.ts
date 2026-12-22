// Loading poster: index.html and src/app.css paint it before any script or model loads. Boot feeds its bar
// from the loaders (bytes) and fades it out on the first rendered game frame.
import type * as THREE from 'three'
import type { LoadReporter } from '../render/loading.ts'

export interface Poster {
  /** Give to the loaders: download progress of every GLB and texture. */
  readonly report: LoadReporter
  /** Resolves once the poster has had a frame to reach the screen (at once when the page is hidden). */
  painted(): Promise<void>
  /** Loading done; compiling. */
  loaded(): void
  /** Fade out after the next render of `scene` (the first game frame). `instant`: no fade (captures, reduced motion). */
  hideAfterRender(scene: THREE.Scene, instant: boolean): void
}

/** Bytes assumed for a download whose size the server has not told us yet. */
const GUESS_BYTES = 300_000
/** Share of the bar the downloads fill; the rest is shader compilation. */
const DOWNLOAD_SHARE = 0.9

export function poster(): Poster {
  const el = document.getElementById('poster')
  const fill = el?.querySelector<HTMLElement>('.poster__fill') ?? null
  const items = new Map<string, { loaded: number; total: number; done: boolean }>()
  let shown = 0
  const show = (f: number): void => {
    const v = Math.min(1, Math.max(shown, f))
    if (v === shown) return
    shown = v
    if (fill) fill.style.transform = `scaleX(${v.toFixed(3)})`
  }
  const update = (): void => {
    let have = 0
    let want = 0
    for (const it of items.values()) {
      const total = it.total > 0 ? it.total : Math.max(GUESS_BYTES, it.loaded)
      want += total
      have += it.done ? total : Math.min(it.loaded, total)
    }
    if (want > 0) show((have / want) * DOWNLOAD_SHARE)
  }
  const item = (url: string): { loaded: number; total: number; done: boolean } => {
    let it = items.get(url)
    if (!it) items.set(url, (it = { loaded: 0, total: 0, done: false }))
    return it
  }
  return {
    report: {
      progress(url, loaded, total) {
        const it = item(url)
        it.loaded = Math.max(it.loaded, loaded)
        if (total > 0) it.total = total
        update()
      },
      done(url) {
        item(url).done = true
        update()
      },
    },
    painted() {
      if (!el || document.visibilityState !== 'visible') return Promise.resolve()
      // two frames: the first paints the poster, by the second the compositor has drawn it (the timer covers a tab
      // hidden meanwhile, where frames stop)
      return new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 0)))
        setTimeout(resolve, 150)
      })
    },
    loaded() {
      show(DOWNLOAD_SHARE)
    },
    hideAfterRender(scene, instant) {
      if (!el) return
      const prev = scene.onAfterRender
      scene.onAfterRender = (...args) => {
        prev.apply(scene, args)
        scene.onAfterRender = prev
        show(1)
        const remove = (): void => el.remove()
        if (instant || matchMedia('(prefers-reduced-motion: reduce)').matches) return remove()
        el.classList.add('poster--out')
        el.addEventListener('transitionend', remove, { once: true })
        setTimeout(remove, 800)
      }
    },
  }
}
