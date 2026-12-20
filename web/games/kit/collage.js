// Papier-Collage für Kulissen der Rundenspiele (sceneHtml in web/games/kit/rounds.js).
// Alles flächig wie aus Tonpapier geschnitten: Form + Tintenrand + harter Schatten, keine Verläufe.
// Die Kulisse ist ein einziges statisches SVG (1920 × 992) – nichts läuft pro Frame.
import { garlandBody } from '../../shared/art.js';

export const INK = '#1B1630';
export const SHADOW = '#0E0C22';
export const PAPER = '#FFF4DC';

/**
 * Ausgeschnittenes Stück: harter Schatten (versetzte Kopie) + Fläche mit Tintenrand.
 * @param {string} el  SVG-Element ohne Abschluss, z. B. '<path d="M0 0h10v10z"' oder '<rect x="0" …'
 * @param {string} fill
 * @param {{dx?:number, dy?:number, sw?:number, shadow?:string|false}} [o]
 */
export function piece(el, fill, { dx = 6, dy = 8, sw = 4, shadow = SHADOW } = {}) {
  const sh = shadow === false ? '' : `<g transform="translate(${dx} ${dy})">${el} fill="${shadow}"/></g>`;
  return `${sh}${el} fill="${fill}" stroke="${INK}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round"/>`;
}

/** Reißzwecke (Kopf in Stempelrot). */
export const pin = (x, y, c = '#E8473F') => `<circle cx="${x + 2}" cy="${y + 3}" r="11" fill="${SHADOW}"/><circle cx="${x}" cy="${y}" r="11" fill="${c}" stroke="${INK}" stroke-width="4"/><circle cx="${x - 3}" cy="${y - 3}" r="3" fill="${PAPER}" opacity=".7"/>`;

// Konfetti-Schnipsel der Saison: liegen in der Kulisse auf der Wand, also hinter Requisiten, Zetteln und Text
const BITS = [[150, 300, 16, 7, 20, '#F2C14E'], [1765, 250, 11, 11, 35, '#FF5FA2'], [360, 600, 7, 16, -15, '#2ED3E6'], [1560, 640, 14, 6, 50, '#FFF4DC'],
  [930, 190, 7, 14, 10, '#F2C14E'], [1180, 560, 10, 10, -30, '#B38CFF'], [610, 380, 13, 6, -40, '#FF5FA2'], [1840, 470, 7, 14, 25, '#F2C14E']]
  .map(([x, y, w, h, r, c]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}" opacity=".85" transform="rotate(${r} ${x + w / 2} ${y + h / 2})"/>`).join('');
const SEASON = `<g class="scene-season" aria-hidden="true"><g transform="translate(0 -14)">${garlandBody(true)}</g>${BITS}</g>`;

/**
 * Kulissen-SVG mit Saison-Schicht (Wimpel + Konfetti nur bei html.season, siehe KIT in tv.css).
 * Die Saison-Schicht hängt direkt hinter dem Hintergrund (führende <defs> und vollflächige <rect width="1920" …>),
 * also unter Lampen, Zetteln und Werkzeug der Kulisse – Wimpel verdecken nie Requisiten.
 * @param {string} body  SVG-Inhalt im Raster 1920 × 992
 */
export function sceneSvg(body, cls = '') {
  const back = /^\s*(?:<defs>[\s\S]*?<\/defs>)?(?:\s*<rect width="1920"[^>]*\/>)+/.exec(body)?.[0] ?? '';
  return `<svg class="scene-art ${cls}" viewBox="0 0 1920 992" preserveAspectRatio="none" focusable="false">${back}${SEASON}${body.slice(back.length)}</svg>`;
}
