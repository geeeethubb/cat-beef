// Vector art for the V2 (beginner) HUD: original drawings in the HUD's language (faceted shapes, gold and cyan
// accents, dark plates). Static strings, never user data. Pictograms read without words: the paw for BAP, the
// flattening cat for DUCK, Cash's paw pulled BACK (the warning) and his paw stuck in the air (the reply).

/**
 * DUCK: Mango pancaked flat (facing right, towards Cash), ears pinned back, a paw swooshing over his head.
 * viewBox 0 0 140 100.
 */
export function duckSvg(id: string): string {
  return `<defs>
<linearGradient id="${id}d" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="#d4fcff"/><stop offset="0.4" stop-color="#46ebff"/><stop offset="1" stop-color="#0aa9c2"/>
</linearGradient>
<linearGradient id="${id}w" gradientUnits="userSpaceOnUse" x1="138" y1="0" x2="4" y2="0">
<stop offset="0" stop-color="#ffffff" stop-opacity="0"/><stop offset="0.22" stop-color="#ffffff" stop-opacity="0.95"/><stop offset="1" stop-color="#ffffff" stop-opacity="0.1"/>
</linearGradient>
</defs>
<path fill="url(#${id}w)" d="M138 22 C108 2 46 2 4 30 C48 12 104 12 136 30 Z"/>
<path fill="none" stroke="#ffffff" stroke-opacity="0.8" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" d="M52 38 L62 46 L72 38"/>
<g fill="url(#${id}d)" stroke="#052f37" stroke-width="2.6" stroke-linejoin="round">
<path d="M2 80 L6 72 L14 76 L24 66 L44 61 L68 60 L88 62 L98 60 L98 92 L60 94 L22 94 L8 90 Z"/>
<path d="M92 72 L96 60 L106 53 L120 52 L131 57 L138 66 L139 78 L131 87 L114 91 L100 88 Z"/>
<path d="M105 54 L84 46 L110 53 Z"/>
<path d="M117 52 L99 41 L124 53 Z"/>
<path d="M118 85 L138 84 L140 92 L116 94 Z"/>
</g>
<g fill="none" stroke="#f0feff" stroke-opacity="0.75" stroke-width="1.5" stroke-linejoin="round">
<path d="M24 66 L40 78 L68 60 M40 78 L22 94 M40 78 L70 94 M68 60 L84 78 L98 62 M84 78 L98 92"/>
<path d="M106 53 L112 68 L131 57 M112 68 L100 88 M112 68 L139 78"/>
</g>
<path fill="#052f37" d="M119 64 L129 63 L121 68 Z"/>
<path fill="#052f37" d="M136 70 L140 71 L137 74 Z"/>`
}

/** A ghost thumb (lesson demo): pad of a thumb from above, pressing down. viewBox 0 0 100 140. */
export const THUMB_SVG =
  '<path d="M30 140 L28 70 C28 40 36 18 52 18 C68 18 76 40 76 70 L74 140 Z" fill="#ffffff" fill-opacity="0.9" stroke="#0d0b09" stroke-opacity="0.45" stroke-width="3"/>' +
  '<path d="M38 52 C40 34 46 28 52 28 C60 28 66 36 67 52 C60 46 46 46 38 52 Z" fill="#e9e2d6"/>'

/**
 * Cash's warning (help card, loss card): a tuxedo cat facing left with the near paw pulled BACK behind his head,
 * jaw shut. viewBox 0 0 160 140.
 */
export function cashWarnSvg(id: string): string {
  return `<defs><linearGradient id="${id}c" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="#3a3a40"/><stop offset="1" stop-color="#141418"/></linearGradient></defs>
<g stroke="#e8fdff" stroke-width="2.4" stroke-linejoin="round">
<path fill="url(#${id}c)" d="M58 132 L62 98 L72 80 L96 70 L120 74 L136 92 L142 132 Z"/>
<path fill="url(#${id}c)" d="M28 66 L34 44 L30 22 L46 32 L62 30 L74 18 L76 40 L80 58 L70 74 L50 80 L34 78 Z"/>
<path fill="url(#${id}c)" d="M104 74 L118 50 L128 26 L138 18 L148 24 L144 34 L132 54 L120 80 Z"/>
<path fill="#f2efe8" d="M28 66 L40 64 L52 70 L50 80 L34 78 Z"/>
<path fill="#f2efe8" d="M76 84 L92 78 L98 96 L86 112 L76 102 Z"/>
<path fill="#f2efe8" d="M138 18 L148 24 L144 34 L134 30 Z"/>
</g>
<path fill="#ffd21f" d="M40 46 L50 44 L46 50 Z"/>
<path fill="none" stroke="#1ee6ff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round" d="M100 34 C108 22 118 14 130 10 M124 4 L132 9 L126 17"/>`
}

/**
 * Cash stuck (help card): the same cat with the paw thrown out over Mango's head and frozen, a stuck star over it.
 * viewBox 0 0 160 140.
 */
export function cashStuckSvg(id: string): string {
  return `<defs><linearGradient id="${id}s" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="#3a3a40"/><stop offset="1" stop-color="#141418"/></linearGradient></defs>
<g stroke="#e8fdff" stroke-width="2.4" stroke-linejoin="round">
<path fill="url(#${id}s)" d="M78 132 L82 98 L92 80 L116 70 L136 76 L150 94 L154 132 Z"/>
<path fill="url(#${id}s)" d="M70 70 L76 48 L72 26 L88 36 L104 34 L116 22 L118 44 L122 62 L112 78 L92 84 L76 82 Z"/>
<path fill="url(#${id}s)" d="M98 82 L70 66 L38 52 L18 44 L10 52 L18 60 L44 72 L86 96 Z"/>
<path fill="#f2efe8" d="M70 70 L82 68 L94 74 L92 84 L76 82 Z"/>
<path fill="#f2efe8" d="M10 52 L18 44 L26 48 L20 58 Z"/>
</g>
<path fill="#ffd21f" d="M82 50 L92 48 L88 54 Z"/>
<path fill="#ffc21a" stroke="#6a4200" stroke-width="1.6" stroke-linejoin="round" d="M18 18 L22 28 L32 30 L24 36 L26 46 L18 40 L10 46 L12 36 L4 30 L14 28 Z"/>`
}

/** A small crown (the dodge-twice challenge). viewBox 0 0 100 70. */
export const CROWN_SVG =
  '<path d="M8 62 L4 18 L28 38 L50 6 L72 38 L96 18 L92 62 Z" fill="#ffc21a" stroke="#6a4200" stroke-width="4" stroke-linejoin="round"/>' +
  '<path d="M8 62 L92 62" stroke="#fff2a6" stroke-width="3" stroke-opacity="0.8"/>' +
  '<circle cx="50" cy="44" r="6" fill="#1ee6ff" stroke="#063a44" stroke-width="2"/>'

/** Settings icons, viewBox 0 0 24 24, drawn with currentColor (the classic toggles keep theirs in art.ts). */
export const V2_ICONS = {
  help:
    '<path d="M8.6 9.2a3.4 3.4 0 1 1 5.2 2.9c-1.1.7-1.8 1.4-1.8 2.7v.6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<circle cx="12" cy="19.2" r="1.6" fill="currentColor"/>',
  classic:
    '<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2.2"/>' +
    '<path d="M8.6 12h1.2M11 9.4v5.2M13.4 10.6v2.8M15.6 11.4v1.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  pause: '<path d="M8 6.5v11M16 6.5v11" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/>',
  exit: '<path d="M14.5 6 8.5 12l6 6" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>',
} as const
