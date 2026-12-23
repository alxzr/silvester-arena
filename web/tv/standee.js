// Pappaufsteller: Figuren zum Hinstellen (Lobby-Bühne, Dach um Mitternacht). Eine Figur ist rundherum ausgeschnitten;
// ein gemaltes Bild steckt als runde Scheibe auf einem Stiel. Beide sind gleich groß und stehen unten auf.
import { avatarHtml, isDrawn } from './avatar.js';
import { FRAMES } from '../shared/figures.js';

const RATIO = FRAMES.cutout.h / FRAMES.cutout.w;

/**
 * @param {object} p Spieler (wie avatarHtml) @param {number} width Breite in px, die Höhe ergibt sich
 * @param {{mood?:'normal'|'dran'|'jubel'|'autsch', cls?:string}} [o]
 */
export function standeeHtml(p, width, { mood = 'normal', cls = '' } = {}) {
  const drawn = isDrawn(p);
  const art = drawn ? `<i class="sd-stick"></i>${avatarHtml(p, Math.round(width * 0.74))}` : avatarHtml(p, width, { mood, frame: 'cutout', hi: true });
  return `<span class="standee ${drawn ? 'sd-drawn' : ''} ${cls}" style="width:${width}px;height:${Math.round(width * RATIO)}px">${art}</span>`;
}
