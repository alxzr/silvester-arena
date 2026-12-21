// Solo-Rekord auf dem Ergebnis-Handy: Zettel unter dem eigenen Platz. Die Texte rechnet der TV (tv/fame.js → soloLines).
import { icon } from '../shared/icons.js';
import { esc } from './ui.js';

/**
 * solo: { status: 'first'|'new'|'tie'|'kept'|'none', title, line, head?, today?, best?, note? } oder null → HTML
 * (leer ohne Solo-Partie). Mit `today`: Überschrift, darunter „Heute“ und der Rekord mit derselben Einheit
 * nebeneinander (fremder Halter mit Namen); ohne (älterer TV): Titel und Zeile wie bisher.
 */
export function soloCard(solo) {
  if (!solo?.title) return '';
  const win = solo.status === 'new' || solo.status === 'first';
  const best = solo.best;
  const body = solo.today != null
    ? `<div class="sc-cells"><div class="sc-cell today"><span class="sc-k">Heute</span><b class="sc-v tnum">${esc(solo.today)}</b></div>${best
      ? `<div class="sc-cell best"><span class="sc-k">${esc(best.label)}</span><b class="sc-v tnum">${esc(best.value)}</b>${best.by ? `<span class="sc-by">${esc(best.by)}</span>` : ''}</div>` : ''}</div>
      ${solo.note ? `<span class="sc-line">${esc(solo.note)}</span>` : ''}`
    : `<span class="sc-line">${esc(solo.line ?? '')}</span>`;
  return `<div class="solo-card ${esc(solo.status)}">${icon(win ? 'trophy' : 'target', { cls: 'sc-ic' })}
    <div class="sc-text"><b class="sc-title">${esc(solo.head ?? solo.title)}</b>${body}</div></div>`;
}
