// Vector art for the V2 (beginner) HUD: original drawings in the HUD's language (faceted shapes, gold and cyan
// accents, dark plates). Static strings, never user data. Pictograms read without words: the paw for BAP, Mango
// flattening under the swipe for DUCK, Cash's paw pulled BACK (the warning) and his paw stuck in the air (the reply).

/**
 * DUCK (C3-04, decided for Zuyu): the pad stays cyan, the colour of the swipe you duck under, and its picture says
 * "Mango ducks": Mango himself, orange with dark tabby stripes and his gold chain, pancaked flat (facing right, towards
 * Cash: ears pinned back, eyes squeezed shut, chin and paws on the metal), under a curved cyan arrow (V3, 02-Duck: the
 * swipe's path, sweeping over him from Cash's side). Bold shapes and a dark outline so it reads at arm's length.
 * viewBox 0 0 140 100.
 */
export function duckSvg(id: string): string {
  return `<defs>
<linearGradient id="${id}d" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="#e4fdff"/><stop offset="0.45" stop-color="#46ebff"/><stop offset="1" stop-color="#0aa9c2"/>
</linearGradient>
<linearGradient id="${id}o" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="#ffb04a"/><stop offset="0.55" stop-color="#f07a18"/><stop offset="1" stop-color="#c2560a"/>
</linearGradient>
</defs>
<ellipse cx="72" cy="96" rx="68" ry="4" fill="#000000" fill-opacity="0.45"/>
<path fill="url(#${id}d)" stroke="#03323a" stroke-width="2.6" stroke-linejoin="round" d="M136 40 C118 4 52 -2 18 30 L26 33 L4 50 L8 22 L12 27 C50 -4 122 6 136 40 Z"/>
<path fill="none" stroke="#bff9ff" stroke-width="2.4" stroke-linecap="round" d="M118 13 L132 21 M104 7 L118 9"/>
<g stroke="#2a1405" stroke-width="3" stroke-linejoin="round">
<path fill="url(#${id}o)" d="M18 84 C8 85 2 79 4 72 C6 67 12 68 12 73 C12 77 16 79 22 78 Z"/>
<path fill="url(#${id}o)" d="M14 92 C8 88 10 78 20 74 L42 67 C58 63 78 63 94 67 L102 72 L102 94 L24 95 Z"/>
<path fill="url(#${id}o)" d="M94 74 C96 63 106 56 118 56 C130 56 139 64 139 76 C139 87 130 94 117 94 C105 94 95 87 94 74 Z"/>
<path fill="url(#${id}o)" d="M104 62 L84 55 L102 70 Z"/>
<path fill="url(#${id}o)" d="M114 57 L97 46 L109 64 Z"/>
<path fill="#ffe7c4" d="M106 91 L136 89 L139 96 L104 97 Z"/>
</g>
<g fill="#7a3206">
<path d="M40 68 L48 66 L43 80 Z"/><path d="M58 64 L66 64 L61 78 Z"/><path d="M76 64 L84 65 L80 77 Z"/>
<path d="M112 57 L118 57 L115 64 Z"/><path d="M8 72 L12 71 L11 77 Z"/>
</g>
<path fill="#ffe7c4" stroke="#2a1405" stroke-width="2" d="M124 80 C129 76 137 77 139 81 C138 88 131 91 125 89 Z"/>
<path fill="#e8697a" d="M135 77 L140 78 L137 81 Z"/>
<path fill="none" stroke="#2a1405" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" d="M115 72 L121 69 L127 72"/>
<ellipse cx="99" cy="80" rx="7" ry="14" fill="none" stroke="#3d2400" stroke-width="8"/>
<ellipse cx="99" cy="80" rx="7" ry="14" fill="none" stroke="#ffc21a" stroke-width="4.6"/>
<ellipse cx="99" cy="80" rx="7" ry="14" fill="none" stroke="#a86f00" stroke-width="1.6" stroke-dasharray="3.5 3.5"/>`
}

/**
 * BAP (V3, after 02-Duck): a gold paw swung up on its forearm, toe beans out, into a jagged impact star. Bold shapes
 * and a dark outline, the same 140 x 100 box as DUCK so both pads lay out alike.
 */
export function bapSvg(id: string): string {
  return `<defs>
<linearGradient id="${id}g" x1="0" y1="0" x2="0.3" y2="1">
<stop offset="0" stop-color="#fff2a6"/><stop offset="0.36" stop-color="#ffcb2e"/><stop offset="0.72" stop-color="#e9a106"/><stop offset="1" stop-color="#b47205"/>
</linearGradient>
<radialGradient id="${id}s" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#ffffff"/><stop offset="0.45" stop-color="#fff3b0"/><stop offset="1" stop-color="#ffb31a"/></radialGradient>
</defs>
<ellipse cx="60" cy="96" rx="54" ry="4" fill="#000000" fill-opacity="0.45"/>
<path fill="url(#${id}s)" stroke="#6a4200" stroke-width="2.4" stroke-linejoin="round" d="M122 6 L126 22 L139 14 L133 29 L140 36 L128 40 L132 54 L120 46 L113 58 L110 44 L98 46 L106 35 L97 26 L111 26 L110 12 L117 21 Z"/>
<g stroke="#5a3800" stroke-width="2.8" stroke-linejoin="round">
<path fill="url(#${id}g)" d="M2 98 C8 86 24 72 42 58 L62 76 C50 85 38 94 30 99 L2 99 Z"/>
<path fill="url(#${id}g)" d="M40 56 C38 34 56 20 76 22 C96 24 104 42 98 60 C92 76 72 82 56 76 C46 72 40 66 40 56 Z"/>
<ellipse fill="url(#${id}g)" cx="46" cy="30" rx="8.5" ry="10" transform="rotate(-30 46 30)"/>
<ellipse fill="url(#${id}g)" cx="62" cy="15" rx="9" ry="10.5" transform="rotate(-12 62 15)"/>
<ellipse fill="url(#${id}g)" cx="82" cy="13" rx="9" ry="10.5" transform="rotate(10 82 13)"/>
<ellipse fill="url(#${id}g)" cx="98" cy="26" rx="8.5" ry="10" transform="rotate(32 98 26)"/>
</g>
<g fill="#d9826a" stroke="#5a3800" stroke-width="1.6">
<path d="M56 56 C58 46 68 42 76 45 C84 48 86 58 81 65 C76 71 66 71 60 67 C56 64 55 60 56 56 Z"/>
<ellipse cx="47" cy="31" rx="4" ry="5" transform="rotate(-30 47 31)"/>
<ellipse cx="62" cy="17" rx="4.2" ry="5.2" transform="rotate(-12 62 17)"/>
<ellipse cx="81" cy="15" rx="4.2" ry="5.2" transform="rotate(10 81 15)"/>
<ellipse cx="96" cy="28" rx="4" ry="5" transform="rotate(32 96 28)"/>
</g>
<path fill="none" stroke="#fff6cf" stroke-opacity="0.75" stroke-width="2.2" stroke-linecap="round" d="M10 88 C20 77 30 68 40 61 M48 38 C52 31 59 27 66 27"/>`
}

/**
 * The marks on a pad's top corner (V3, 02-Duck): a check in a cyan disc on the DUCK pad when a duck is perfect, an
 * impact star with a check on the BAP pad when a slap lands. viewBox 0 0 100 100.
 */
export const DUCK_MARK_SVG =
  '<circle cx="50" cy="50" r="44" fill="#06262c" stroke="#7ff4ff" stroke-width="8"/>' +
  '<path d="M27 52 L43 68 L74 34" fill="none" stroke="#9ff8ff" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>'
export const BAP_MARK_SVG =
  '<path d="M50 2 L60 30 L88 14 L74 42 L98 50 L74 58 L88 86 L60 70 L50 98 L40 70 L12 86 L26 58 L2 50 L26 42 L12 14 L40 30 Z" fill="#2b1a00" stroke="#ffd34a" stroke-width="6" stroke-linejoin="round"/>' +
  '<path d="M31 52 L45 65 L70 37" fill="none" stroke="#ffe27a" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>'

/**
 * A laurel branch for the win banner (03-Hood), the left one: gold leaves up a curved stem. The right one is the same
 * drawing mirrored (CSS). viewBox 0 0 60 120.
 */
export const LAUREL_SVG =
  '<path d="M46 116 C20 98 10 70 16 36 C18 24 24 12 30 4" fill="none" stroke="#c98a0a" stroke-width="4" stroke-linecap="round"/>' +
  '<g fill="#ffc21a" stroke="#6a4200" stroke-width="1.8" stroke-linejoin="round">' +
  '<path d="M30 6 C38 8 42 16 38 24 C32 20 28 14 30 6 Z"/><path d="M22 22 C14 18 6 22 6 30 C14 32 20 28 22 22 Z"/>' +
  '<path d="M24 34 C32 34 38 42 34 50 C26 48 22 42 24 34 Z"/><path d="M16 46 C8 42 0 48 2 56 C10 58 16 52 16 46 Z"/>' +
  '<path d="M22 60 C30 60 36 68 32 76 C24 74 20 68 22 60 Z"/><path d="M16 72 C8 70 2 76 4 84 C12 86 18 80 16 72 Z"/>' +
  '<path d="M28 84 C36 86 40 94 34 100 C28 98 26 92 28 84 Z"/><path d="M24 96 C16 96 12 104 16 110 C24 110 26 102 24 96 Z"/>' +
  '</g>'

/**
 * The top bar's portraits (V3, after 02-Duck): each fighter's face, front on, glaring. Mango: a broad orange tabby
 * head with round cheeks, forehead stripes, amber eyes under heavy lids and his gold chain at the bottom edge. Cash: a
 * black head with a white blaze and muzzle, yellow eyes, and the notch in his left ear (the viewer's right).
 * viewBox 0 0 100 100.
 */
export function mangoFaceSvg(id: string): string {
  return `<defs><linearGradient id="${id}f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffb04a"/><stop offset="0.6" stop-color="#f07a18"/><stop offset="1" stop-color="#c2560a"/></linearGradient></defs>
<rect width="100" height="100" fill="#3a2410"/>
<g stroke="#2a1405" stroke-width="2.6" stroke-linejoin="round">
<path fill="url(#${id}f)" d="M12 44 L18 8 L42 26 Z"/><path fill="url(#${id}f)" d="M88 44 L82 8 L58 26 Z"/>
<path fill="#e8899a" stroke-width="1.4" d="M19 34 L21 16 L34 27 Z"/><path fill="#e8899a" stroke-width="1.4" d="M81 34 L79 16 L66 27 Z"/>
<path fill="url(#${id}f)" d="M16 32 C30 20 70 20 84 32 C97 46 97 72 84 86 C70 98 30 98 16 86 C3 72 3 46 16 32 Z"/>
</g>
<g stroke="#8c3c06" stroke-width="4.2" stroke-linecap="round" fill="none">
<path d="M43 25 L46 38"/><path d="M50 23 L50 38"/><path d="M57 25 L54 38"/>
<path d="M8 60 L22 62"/><path d="M9 70 L22 69"/><path d="M92 60 L78 62"/><path d="M91 70 L78 69"/>
</g>
<ellipse cx="50" cy="73" rx="17" ry="11" fill="#ffdcae"/>
<path fill="#ffcf3a" stroke="#2a1405" stroke-width="2" d="M26 52 C30 46 40 46 44 53 C40 57 31 57 26 52 Z"/>
<path fill="#ffcf3a" stroke="#2a1405" stroke-width="2" d="M74 52 C70 46 60 46 56 53 C60 57 69 57 74 52 Z"/>
<path fill="#1a0c02" d="M34 48 L36 48 L37 56 L33 56 Z"/><path fill="#1a0c02" d="M66 48 L64 48 L63 56 L67 56 Z"/>
<path stroke="#2a1405" stroke-width="4.6" stroke-linecap="round" d="M24 46 L45 51"/><path stroke="#2a1405" stroke-width="4.6" stroke-linecap="round" d="M76 46 L55 51"/>
<path fill="#e8697a" stroke="#2a1405" stroke-width="1.4" d="M45 64 L55 64 L50 70 Z"/>
<path fill="none" stroke="#2a1405" stroke-width="2" stroke-linecap="round" d="M50 70 L50 74 M43 77 C46 79 50 76 50 74 C50 76 54 79 57 77"/>
<path fill="none" stroke="#5a3a00" stroke-width="8" d="M6 99 C26 90 74 90 94 99"/>
<path fill="none" stroke="#ffc21a" stroke-width="5.4" stroke-dasharray="7 2.5" d="M6 99 C26 90 74 90 94 99"/>`
}
export function cashFaceSvg(id: string): string {
  return `<defs><linearGradient id="${id}f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a3a42"/><stop offset="1" stop-color="#121216"/></linearGradient></defs>
<rect width="100" height="100" fill="#0c2a30"/>
<g stroke="#c8f6ff" stroke-width="2.2" stroke-linejoin="round">
<path fill="url(#${id}f)" d="M12 44 L16 6 L42 26 Z"/>
<path fill="url(#${id}f)" d="M88 44 L86 22 L80 24 L82 12 L78 6 L58 26 Z"/>
<path fill="url(#${id}f)" d="M16 32 C30 20 70 20 84 32 C97 46 97 72 84 86 C70 98 30 98 16 86 C3 72 3 46 16 32 Z"/>
</g>
<path fill="#d8707e" d="M20 33 L19 15 L33 27 Z"/>
<path fill="#f2efe8" d="M50 34 L44 54 C38 62 34 70 36 80 C40 92 60 92 64 80 C66 70 62 62 56 54 Z"/>
<path fill="#ffd21a" stroke="#000000" stroke-width="2" d="M24 53 C28 46 39 46 43 54 C38 58 29 58 24 53 Z"/>
<path fill="#ffd21a" stroke="#000000" stroke-width="2" d="M76 53 C72 46 61 46 57 54 C62 58 71 58 76 53 Z"/>
<path fill="#000000" d="M33 48 L35 48 L36 57 L32 57 Z"/><path fill="#000000" d="M67 48 L65 48 L64 57 L68 57 Z"/>
<path stroke="#000000" stroke-width="4.6" stroke-linecap="round" d="M22 46 L44 52"/><path stroke="#000000" stroke-width="4.6" stroke-linecap="round" d="M78 46 L56 52"/>
<path fill="#e07a88" stroke="#3a3a42" stroke-width="1.2" d="M45 66 L55 66 L50 71 Z"/>
<path fill="none" stroke="#3a3a42" stroke-width="2" stroke-linecap="round" d="M50 71 L50 75 M43 78 C46 80 50 77 50 75 C50 77 54 80 57 78"/>`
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
 * Cash's double (the "twice" hint): the warning cat with TWO swoosh arcs, one after the other. viewBox 0 0 160 140.
 */
export function cashTwiceSvg(id: string): string {
  return `${cashWarnSvg(id)}
<path fill="none" stroke="#1ee6ff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round" d="M84 50 C92 38 102 30 114 26 M108 20 L116 25 L110 33"/>
<path fill="#ffd21f" stroke="#6a4200" stroke-width="1.4" d="M146 104 m-9 0 a9 9 0 1 0 18 0 a9 9 0 1 0 -18 0"/>
<path fill="#3a2500" d="M143 99 L149 99 L146 103 L149 103 L149 110 L143 110 L143 108 L147 108 L147 105 L143 105 Z"/>`
}

/**
 * Too early (the "too-early" hint): Mango's orange head knocked dizzy, spiral eyes and stars circling, and a gold
 * hourglass: wait for the paw. Distinct from Cash's warning picture on purpose (R1, cycle 2). viewBox 0 0 160 140.
 */
export function mangoDizzySvg(id: string): string {
  return `<defs><linearGradient id="${id}m" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="#ffc062"/><stop offset="1" stop-color="#d9731a"/></linearGradient></defs>
<g transform="rotate(-12 70 86)" stroke="#2a1505" stroke-width="2.6" stroke-linejoin="round">
<path fill="url(#${id}m)" d="M30 92 L36 66 L30 40 L52 54 L70 50 L88 54 L110 40 L104 66 L110 92 L94 112 L70 118 L46 112 Z"/>
<path fill="#fff1dc" d="M56 98 L70 92 L84 98 L78 110 L70 112 L62 110 Z"/>
<path fill="none" stroke-width="3" stroke-linecap="round" d="M54 78 m-8 0 a8 8 0 1 1 8 8 a5 5 0 1 1 -5 -5 a2 2 0 1 1 2 2"/>
<path fill="none" stroke-width="3" stroke-linecap="round" d="M88 78 m-8 0 a8 8 0 1 1 8 8 a5 5 0 1 1 -5 -5 a2 2 0 1 1 2 2"/>
<path fill="#2a1505" d="M66 94 L74 94 L70 99 Z"/>
</g>
<g fill="#ffd21f" stroke="#6a4200" stroke-width="1.4" stroke-linejoin="round">
<path d="M22 22 L25 30 L33 31 L27 36 L29 44 L22 40 L15 44 L17 36 L11 31 L19 30 Z"/>
<path d="M66 6 L68 12 L74 12 L69 16 L71 22 L66 18 L61 22 L63 16 L58 12 L64 12 Z"/>
<path d="M108 18 L111 25 L118 26 L113 30 L115 37 L108 33 L101 37 L103 30 L98 26 L105 25 Z"/>
</g>
<path fill="none" stroke="#ffffff" stroke-opacity="0.85" stroke-width="2.4" stroke-linecap="round" d="M14 52 C40 30 96 26 124 46"/>
<g stroke="#6a4200" stroke-width="2" stroke-linejoin="round">
<path fill="#ffd21f" d="M128 88 L156 88 L156 92 L146 106 L156 120 L156 124 L128 124 L128 120 L138 106 L128 92 Z"/>
<path fill="#fff6c8" d="M133 93 L151 93 L142 104 Z"/>
<path fill="#c98a00" stroke="none" d="M134 120 L150 120 L142 112 Z"/>
</g>`
}

/**
 * Wait for the swoosh (the "wait" hint, a duck on the double's pulse beat): two gold shoulder bumps, then an arrow
 * to the cyan swoosh arc: the bumps are not the swipe, duck the swoosh. viewBox 0 0 160 140.
 */
export function pulseWaitSvg(id: string): string {
  return `<defs><linearGradient id="${id}p" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="#3a3a40"/><stop offset="1" stop-color="#141418"/></linearGradient></defs>
<path fill="url(#${id}p)" stroke="#e8fdff" stroke-width="2.4" stroke-linejoin="round" d="M8 132 L12 100 L26 84 L48 78 L66 84 L76 100 L80 132 Z"/>
<g fill="#ffd21f" stroke="#6a4200" stroke-width="1.8">
<circle cx="30" cy="60" r="9"/><circle cx="58" cy="54" r="9"/>
</g>
<g fill="none" stroke="#ffd21f" stroke-width="2.2" stroke-linecap="round">
<path d="M22 46 L18 40 M30 44 L30 37 M38 46 L42 40"/><path d="M50 40 L46 34 M58 38 L58 31 M66 40 L70 34"/>
</g>
<path fill="none" stroke="#ffffff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" d="M82 74 L100 74 M94 67 L101 74 L94 81"/>
<path fill="none" stroke="#1ee6ff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" d="M106 104 C114 72 132 50 152 42 M144 34 L154 41 L146 50"/>`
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
