// Vector art for the HUD (original drawings, styled after the concept stills). Strings are static, never user data.

/** One waveform bar: [x offset from centre, height, width] in art units (1u = HUD width / 941). */
export type WaveBar = readonly [dx: number, h: number, w: number]

/** Growl waveform measured from concept 03: 21 spindle bars, asymmetric, tallest at the centre. */
export const WAVE: readonly WaveBar[] = [
  [-81.3, 5.5, 4], [-72.8, 18.8, 3.6], [-65.8, 9, 4], [-58.3, 30.8, 3.8], [-53.3, 5, 3.2], [-47.5, 44.3, 3.8],
  [-40.8, 11, 4], [-32, 33, 4], [-25.8, 15.5, 3.2], [-19.3, 67.5, 5], [-9.5, 49.5, 4.6], [0, 106.5, 5],
  [11, 46.3, 5], [20.5, 20.8, 5], [30, 10.8, 4], [39.3, 18.8, 4], [49.3, 37.5, 4], [56.8, 13, 3.6],
  [64.3, 23.3, 3.6], [74.3, 12, 3.6], [81.8, 5.5, 3.6],
]

/** Small five-bar waveform for the charge badge. */
export const WAVE_BADGE: readonly WaveBar[] = [
  [-10, 5, 2.6], [-5, 10, 2.6], [0, 15, 2.8], [5, 9, 2.6], [10, 4.5, 2.6],
]

/** Cyan dodge arrow with speed streaks, pointing left (concept 04). viewBox 0 0 520 96. */
export function arrowSvg(id: string): string {
  // The two speed slits are holes in the body (even-odd fill) and the shadow is a dark offset copy: no mask
  // or filter, so the arrow rasterises in one pass and animates without a GPU blur per frame.
  const body = 'M0 48 L104 2 L87 32.5 L300 34.5 L520 46.2 L520 49.8 L300 63 L79 65.5 L67 95 Z'
  const slits = 'M246 40.6 L520 45.4 L520 46.6 L246 43.6 Z M258 54.4 L520 49.4 L520 50.6 L258 57.4 Z'
  return `<defs>
<linearGradient id="${id}g" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="520" y2="0">
<stop offset="0" stop-color="#c4fcff"/><stop offset="0.09" stop-color="#3ce9ff"/><stop offset="0.46" stop-color="#1ee6ff"/>
<stop offset="0.72" stop-color="#1ee6ff" stop-opacity="0.8"/><stop offset="1" stop-color="#1ee6ff" stop-opacity="0"/>
</linearGradient>
<linearGradient id="${id}s" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="520" y2="0">
<stop offset="0" stop-color="#00141e" stop-opacity="0.5"/><stop offset="0.72" stop-color="#00141e" stop-opacity="0.38"/><stop offset="1" stop-color="#00141e" stop-opacity="0"/>
</linearGradient>
</defs>
<path fill="url(#${id}s)" transform="translate(1.5 4)" d="${body}"/>
<path fill="url(#${id}g)" fill-rule="evenodd" d="${body} ${slits}"/>`
}

/** Faceted gold paw (concept 10 ring icon). viewBox 0 0 100 100. */
export function pawSvg(id: string): string {
  return `<defs><linearGradient id="${id}p" x1="0" y1="0" x2="0.35" y2="1">
<stop offset="0" stop-color="#fff2a6"/><stop offset="0.34" stop-color="#ffcb2e"/><stop offset="0.7" stop-color="#e9a106"/><stop offset="1" stop-color="#b47205"/>
</linearGradient></defs>
<g fill="url(#${id}p)" stroke="#6a4200" stroke-width="2.2" stroke-linejoin="round">
<path d="M50 45 L64 47 L77 58 L81 71 L75 84 L63 88 L50 83 L37 88 L25 84 L19 71 L23 58 L36 47 Z"/>
<path d="M17 38 L23 31 L30 35 L32 46 L28 55 L20 54 L15 46 Z"/>
<path d="M33 18 L40 12 L47 17 L48 30 L44 38 L35 37 L31 28 Z"/>
<path d="M67 18 L60 12 L53 17 L52 30 L56 38 L65 37 L69 28 Z"/>
<path d="M83 38 L77 31 L70 35 L68 46 L72 55 L80 54 L85 46 Z"/>
</g>
<g fill="none" stroke="#fff6cf" stroke-opacity="0.6" stroke-width="1.4" stroke-linejoin="round">
<path d="M36 47 L50 60 L64 47 M50 60 L50 83 M23 58 L50 60 L77 58 M19 71 L37 70 L50 60 L63 70 L81 71"/>
<path d="M23 31 L24 45 L32 46 M40 12 L41 26 L48 30 M60 12 L59 26 L52 30 M77 31 L76 45 L68 46"/>
</g>`
}

/** Four-point glint. viewBox -50 -50 100 100. */
export const SPARKLE_SVG =
  '<path d="M0 -50 C3 -10 10 -3 50 0 C10 3 3 10 0 50 C-3 10 -10 3 -50 0 C-10 -3 -3 -10 0 -50 Z" fill="#fffbe6"/>' +
  '<circle r="7" fill="#fff"/>'

/** Settings icons, viewBox 0 0 24 24, drawn with currentColor. */
export const ICONS = {
  sound:
    '<path d="M3.5 9.2h3.8L12 5.4v13.2l-4.7-3.8H3.5z" fill="currentColor"/>' +
    '<path d="M15.4 9.3a3.8 3.8 0 0 1 0 5.4M17.9 6.8a7.3 7.3 0 0 1 0 10.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  muted:
    '<path d="M3.5 9.2h3.8L12 5.4v13.2l-4.7-3.8H3.5z" fill="currentColor"/>' +
    '<path d="M15.6 9.6l4.8 4.8M20.4 9.6l-4.8 4.8" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  motion:
    '<circle cx="15.6" cy="12" r="4.6" fill="currentColor"/>' +
    '<path d="M2.6 8.4h6.2M1.6 12h7.2M2.6 15.6h6.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  calm:
    '<circle cx="12" cy="12" r="4.4" fill="currentColor"/>' +
    '<circle cx="12" cy="12" r="8.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-opacity="0.6"/>',
  swipe:
    '<path d="M20.5 12H6.6M10.6 7.6L6.2 12l4.4 4.4" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
} as const
