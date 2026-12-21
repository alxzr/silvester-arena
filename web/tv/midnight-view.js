// Darstellung des Mitternachts-Overlays (ui-plan 6A): Countdown im Ring, Feier mit Jahreszahl und Namen.
// Reine Bausteine ohne eigene Uhr – Zeit und Phase kommen von MidnightClock (midnight.js) über main.js.
import { esc } from './dom.js';
import { formatLeft } from './midnight.js';

/** Ruhige Mitte fürs Mitternachts-Feuerwerk (Anteile der Breite / Höhe, siehe Fireworks.calm). */
export const MIDNIGHT_CALM = { x0: 0.27, x1: 0.73, top: 0.1 };

/**
 * Namen der Gäste in höchstens zwei ruhigen Zeilen: Passen sie nicht in eine (über `perLine` Zeichen), werden sie
 * nach Länge ausgewogen auf zwei Zeilen verteilt – nie mitten im Namen getrennt.
 * @param {string[]} names
 * @returns {string[][]} Zeilen mit Namen
 */
export function nameLines(names, perLine = 40) {
  const list = names.filter(Boolean);
  const len = (a) => a.reduce((n, x) => n + x.length, 0) + Math.max(0, a.length - 1) * 3;
  if (list.length < 2 || len(list) <= perLine) return list.length ? [list] : [];
  let best = 1;
  let bestDiff = Infinity;
  for (let i = 1; i < list.length; i++) {
    const d = Math.abs(len(list.slice(0, i)) - len(list.slice(i)));
    if (d < bestDiff) { bestDiff = d; best = i; }
  }
  return [list.slice(0, best), list.slice(best)];
}

/** Countdown: über 10 s als Uhr, die letzten 10 s als Zahl im Ring (feste Breite – „10“ und „1“ stehen gleich). */
export function countdownHtml(s, leftMs, { year, rehearsal }) {
  const target = rehearsal ? 'Probe' : `bis ${year}`;
  if (s > 10) return `<div class="label">${rehearsal ? 'Probe-Countdown' : `Countdown bis ${year}`}</div><div class="count small">${formatLeft(leftMs)}</div>`;
  return `<div class="final-count ${s <= 3 ? 'hot' : ''}"><svg class="ring" viewBox="0 0 200 200"><circle class="track" cx="100" cy="100" r="92"/><circle cx="100" cy="100" r="92"/></svg><div class="wave"></div><div class="count beat" data-digits="${String(s).length}">${s}</div></div>
    <div class="label target">${target}</div>`;
}

/** 0:00 – Gruß, Jahreszahl und die Namen aller Gäste (lange Namen in zwei Zeilen). */
export function celebrateHtml(year, names) {
  const digits = [...String(year)].map((c, i) => `<span style="animation-delay:${0.35 + i * 0.12}s">${c}</span>`).join('');
  const lines = nameLines(names);
  const namesHtml = lines.length ? `<div class="names">${lines.map((l) => `<div class="nl">${l.map((n) => `<span class="nm">${esc(n)}</span>`).join('<i> · </i>')}</div>`).join('')}</div>` : '';
  return `<div class="flash"></div><div class="happy">Frohes neues Jahr!</div><div class="year">${digits}</div>${namesHtml}`;
}
