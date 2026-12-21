// Spielregeln in vier Abschnitten: oben das Ziel in einem Satz, dann „So geht’s“ (Handlung), „Punkte“ und
// „Sonderfälle“. Jedes Spielmodul liefert sie als howto(n) – n = Spielerzahl der Partie (1 allein, 2 zu zweit,
// 3–4 Gruppe; 0 = unbekannt → die Fassung für die Gruppe). So zeigen Regelkarte und Hilfeblatt nur, was bei dieser
// Besetzung gilt (z. B. Bleigießen zu zweit, Solo-Rekord allein).
//
// Übers Netz gehen die Regeln unverändert als Liste von Texten (`rules`, PROTOCOL.md). Jede Zeile beginnt mit ihrem
// Abschnitt („Punkte: …“); das Handy baut daraus wieder die Abschnitte (parseRules). Fehlt ein Präfix, zeigt es die
// Zeilen wie früher als nummerierte Liste.
import { icon } from '../../shared/icons.js';

/** Abschnitte in Anzeigereihenfolge: Schlüssel, Überschrift (zugleich Zeilenpräfix im Protokoll), Zeichen. */
export const SECTIONS = [
  { key: 'goal', label: 'Ziel', icon: 'target' },
  { key: 'play', label: 'So geht’s', icon: 'phone' },
  { key: 'points', label: 'Punkte', icon: 'star' },
  { key: 'special', label: 'Sonderfälle', icon: 'bolt' },
];

// ---- Bausteine, die in mehreren Spielen gelten (jeweils gegen den Code geprüft) ----

/** Solo-Rekord je Spiel und Einstellung (tv/fame.js, recordSolo) – gilt für jedes Spiel, das man allein spielen kann. */
export const SOLO_RECORD = 'Allein spielst du gegen den Rekord dieses Fernsehers.';

/** Nachzügler-Bremse der Rundenspiele (kit/rounds.js, hurryLast: ab drei Aktiven, Standard 20 s). */
export const hurryLine = (sec = 20, what = 'Antwort') => `Fehlt nur noch eine ${what}, bleiben dafür höchstens ${sec} Sekunden.`;

/** „60, 90 oder 120“ */
export const orList = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} oder ${xs[xs.length - 1]}` : String(xs[0] ?? ''));

/** Hat das Spiel Regeln? */
export const hasRules = (def) => typeof def?.howto === 'function';

/**
 * Regeln eines Spiels für n Spieler, aufgeräumt: { goal: string, play: string[], points: string[], special: string[] }
 * (leere/ausgelassene Einträge fallen weg). null, wenn das Spiel keine Regeln hat.
 */
export function howtoOf(def, n = 0) {
  if (!hasRules(def)) return null;
  const h = def.howto(Number(n) || 0) ?? {};
  const list = (v) => (Array.isArray(v) ? v : [v]).filter((t) => typeof t === 'string' && t.trim());
  return { goal: list(h.goal)[0] ?? '', play: list(h.play), points: list(h.points), special: list(h.special) };
}

/** Regeln als Textliste fürs Netz (`rules`): „Ziel: …“, „So geht’s: …“, „Punkte: …“, „Sonderfälle: …“. */
export function rulesLines(h) {
  if (!h) return [];
  const out = [];
  for (const s of SECTIONS) for (const t of s.key === 'goal' ? [h.goal].filter(Boolean) : h[s.key] ?? []) out.push(`${s.label}: ${t}`);
  return out;
}

/** Textliste zurück in Abschnitte – null, wenn eine Zeile keinen bekannten Abschnitt trägt (ältere Form). */
export function parseRules(lines) {
  if (!Array.isArray(lines) || !lines.length) return null;
  const h = { goal: '', play: [], points: [], special: [] };
  for (const line of lines) {
    const t = String(line ?? '');
    const s = SECTIONS.find((x) => t.startsWith(`${x.label}: `));
    if (!s) return null;
    const text = t.slice(s.label.length + 2).trim();
    if (s.key === 'goal') h.goal = h.goal ? `${h.goal} ${text}` : text;
    else h[s.key].push(text);
  }
  return h;
}

/** Gesamtlänge des Regeltexts (Zeichen) – Maß dafür, wie eng die TV-Karte setzen muss. */
export const rulesLength = (h) => (h ? [h.goal, ...h.play, ...h.points, ...h.special].join('').length : 0);

const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * Regeln als HTML (TV-Regelkarte und Handy): Ziel oben, darunter die drei Abschnitte mit Überschrift.
 * delay: { start, step } in s – gestaffeltes Einblenden je Block (TV); ohne: keine Verzögerung.
 * denseAt: ab so vielen Zeichen Regeltext bekommt der Block die Klasse „dense“ (TV: enger gesetzt, damit er passt).
 */
export function howtoHtml(h, { delay = null, denseAt = Infinity } = {}) {
  if (!h) return '';
  const dense = rulesLength(h) >= denseAt;
  let i = 0;
  const anim = () => (delay ? ` style="animation-delay:${(delay.start + delay.step * i++).toFixed(2)}s"` : '');
  const goal = h.goal ? `<p class="howto-goal"${anim()}><span class="howto-gi">${icon('target')}</span><span class="howto-gt"><b class="howto-k">Ziel</b>${escHtml(h.goal)}</span></p>` : '';
  const secs = SECTIONS.filter((s) => s.key !== 'goal' && h[s.key]?.length)
    .map((s) => `<section class="howto-sec" data-sec="${s.key}"${anim()}><h3>${icon(s.icon)}<span>${s.label}</span></h3><ul>${h[s.key].map((t) => `<li>${escHtml(t)}</li>`).join('')}</ul></section>`)
    .join('');
  return `<div class="howto${dense ? ' dense' : ''}">${goal}${secs}</div>`;
}

/** Handy: Regeln aus der Textliste – gegliedert, oder (ältere Form) als nummerierte Liste. */
export function rulesListHtml(lines) {
  const h = parseRules(lines);
  if (h) return howtoHtml(h);
  return `<ol>${(Array.isArray(lines) ? lines : []).map((r) => `<li>${escHtml(r)}</li>`).join('')}</ol>`;
}
