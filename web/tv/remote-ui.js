// Fernbedienungs-Menü (ui-plan 6B): Knöpfe mit Fokus-Pfeil und Fußzeile, die sagt, was OK und Zurück gerade tun.
import { esc } from './dom.js';
import { icon } from '../shared/icons.js';

/** Knopf im Fernbedienungs-Menü (Lobby-Menü und Pausenschild); Fokus = Pfeil davor, Rahmen, angehoben. */
export function remoteBtn(it, focus) {
  return `<div class="rm-btn ${focus ? 'focus' : ''} ${it.off ? 'off' : ''} ${it.danger ? 'danger' : ''}" data-id="${it.id}">
    ${focus ? '<span class="rm-arrow" aria-hidden="true"></span>' : ''}${it.icon ? icon(it.icon, { cls: 'rb-ic' }) : ''}<span class="rb-txt"><b>${esc(it.label)}</b>${it.sub ? `<small>${esc(it.sub)}</small>` : ''}</span></div>`;
}

/** Fußzeile: tatsächliche Wirkung von OK und Zurück, z. B. remoteKeys('Party-Mix starten', 'Menü schließen'). */
export function remoteKeys(ok, back) {
  const key = (k, what) => `<span class="rk"><span class="key">${k}</span> ${esc(what)}</span>`;
  return `<div class="rm-hint rm-keys">${ok ? key('OK', ok) : ''}${back ? key('Zurück', back) : ''}</div>`;
}
