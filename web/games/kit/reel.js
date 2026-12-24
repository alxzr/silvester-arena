// Rollenzählwerk: Jede Ziffer steht auf einem Band, das auf die fertige Zahl zuläuft und dort einrastet. Bewegt wird nur
// transform (CSS: .reel in web/tv/tv.css), textContent ist von Anfang an der fertige Text. Ohne Animation steht er einfach da.
import { esc } from '../../tv/dom.js';

/**
 * @param {string} text  fertige Zahl, z. B. „1.234,5“ (alles außer Ziffern steht still)
 * @param {{at?:number, dur?:number, spin?:number, order?:'ltr'|'rtl'}} [o]  at: Start, dur: bis die letzte Stelle steht (s),
 *   spin: so viele Ziffern laufen mindestens durch, order: welche Stelle zuerst einrastet ('rtl' = die höchste zuletzt)
 */
export function reelHtml(text, { at = 0, dur = 1.2, spin = 6, order = 'rtl' } = {}) {
  const chars = [...String(text)];
  const total = chars.filter((c) => /\d/.test(c)).length;
  let i = 0;
  return chars.map((c) => {
    if (!/\d/.test(c)) return esc(c);
    const rank = order === 'rtl' ? total - 1 - i : i;
    i++;
    const n = spin + rank * 2;
    const band = Array.from({ length: n }, (_, k) => (k ? (Number(c) - n + k + 1000) % 10 : '?')).join('\n'); // bis zum Start steht „?“ da
    const end = total > 1 ? 0.5 + 0.5 * (rank / (total - 1)) : 1; // Anteil der Dauer, nach dem diese Stelle steht
    return `<span class="reel" style="--at:${at.toFixed(2)}s;--dur:${(dur * end).toFixed(2)}s;--roll:${n}00%"><i data-s="${band}">${c}</i></span>`;
  }).join('');
}
