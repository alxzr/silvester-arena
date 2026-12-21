// Solo-Rekord auf dem Ergebnis-Handy: Zettel unter dem eigenen Platz. Die Texte rechnet der TV (tv/fame.js → soloLines).
import { icon } from '../shared/icons.js';
import { esc } from './ui.js';

/** solo: { status: 'first'|'new'|'tie'|'kept'|'none', title, line } oder null → HTML (leer ohne Solo-Partie). */
export function soloCard(solo) {
  if (!solo?.title) return '';
  const win = solo.status === 'new' || solo.status === 'first';
  return `<div class="solo-card ${esc(solo.status)}">${icon(win ? 'trophy' : 'target', { cls: 'sc-ic' })}
    <div class="sc-text"><b class="sc-title">${esc(solo.title)}</b><span class="sc-line">${esc(solo.line ?? '')}</span></div></div>`;
}
