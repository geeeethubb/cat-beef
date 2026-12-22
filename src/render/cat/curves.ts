// Time-based easing and keyframe curves. All animation is a function of elapsed ms, never frame count.
export type Ease = 'lin' | 'in' | 'out' | 'inOut' | 'outBack' | 'inBack' | 'outElastic' | 'step' | 'snap'

export const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x)

export function ease(e: Ease, x: number): number {
  const t = clamp01(x)
  switch (e) {
    case 'lin':
      return t
    case 'in':
      return t * t * t
    case 'out':
      return 1 - (1 - t) ** 3
    case 'inOut':
      return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2
    case 'outBack': {
      const c1 = 1.9
      const c3 = c1 + 1
      return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2
    }
    case 'inBack': {
      const c1 = 1.7
      return (c1 + 1) * t * t * t - c1 * t * t
    }
    case 'outElastic':
      return t === 0 || t === 1 ? t : 2 ** (-10 * t) * Math.sin((t * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1
    case 'step':
      return t < 1 ? 0 : 1
    case 'snap':
      // very fast start, used for the first visible frame of a reaction
      return 1 - (1 - t) ** 6
  }
}

/** A keyframe: [time ms, value, ease into this key]. */
export type Key = readonly [number, number, Ease?]

/** Sample piecewise keys (sorted by time). Holds the first/last value outside the range. */
export function curve(t: number, keys: readonly Key[]): number {
  const n = keys.length
  if (n === 0) return 0
  const first = keys[0]!
  if (t <= first[0]) return first[1]
  for (let i = 1; i < n; i++) {
    const k = keys[i]!
    if (t <= k[0]) {
      const p = keys[i - 1]!
      const span = k[0] - p[0]
      const u = span <= 0 ? 1 : (t - p[0]) / span
      return p[1] + (k[1] - p[1]) * ease(k[2] ?? 'inOut', u)
    }
  }
  return keys[n - 1]![1]
}

/** 0 → 1 between a and b (ms) with easing. */
export function ramp(t: number, a: number, b: number, e: Ease = 'inOut'): number {
  if (b <= a) return t >= a ? 1 : 0
  return ease(e, (t - a) / (b - a))
}

/** Attack-hold-release envelope (ms). */
export function envelope(t: number, attack: number, hold: number, release: number, eA: Ease = 'out', eR: Ease = 'inOut'): number {
  if (t < 0) return 0
  if (t < attack) return ease(eA, t / attack)
  if (t < attack + hold) return 1
  if (t < attack + hold + release) return 1 - ease(eR, (t - attack - hold) / release)
  return 0
}

/**
 * Weight (1 → 0) of an inertialized hand-off offset at blend progress u (0..1). Smooth hand-offs ease the
 * offset out with a smoothstep; a snap hand-off (input-driven or explosive clips: growl, dodge, slaps, the
 * finisher, Cash's strike) drops it fast-out, so the first frame after the start already shows most of the new
 * motion and the last frames still land without a jerk (zero slope at u = 1).
 */
export function handOffWeight(u: number, snap: boolean): number {
  const x = clamp01(u)
  return snap ? (1 - x) ** 3 : 1 - x * x * (3 - 2 * x)
}

/**
 * Where a hand-off offset starts decaying (anim ms): at the time of the pose it was captured from (the frame
 * shown last), so the first frame after a clip starts is already part way into the blend and never repeats the
 * previous pose. A long gap since that frame (a hidden actor, a strided catch-up) counts as one frame of maxGapMs.
 */
export function handOffStart(now: number, lastShownAt: number, maxGapMs = 50): number {
  return now - Math.max(0, Math.min(maxGapMs, now - lastShownAt))
}

/** Cheap deterministic value noise in [-1, 1] for organic jitter. */
export function noise1(x: number, seed = 0): number {
  const i = Math.floor(x)
  const f = x - i
  const h = (n: number) => {
    const s = Math.sin((n + seed * 101.7) * 127.1) * 43758.5453
    return (s - Math.floor(s)) * 2 - 1
  }
  const u = f * f * (3 - 2 * f)
  return h(i) * (1 - u) + h(i + 1) * u
}
