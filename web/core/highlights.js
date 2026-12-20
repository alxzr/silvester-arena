// Auszeichnungen („Highlights“): Spiele melden beim Ende lustige Titel, die Ergebnis-Bildschirm
// und Siegerehrung zeigen.  Ein Highlight: { id, icon, title, text }

/**
 * Wer hat den größten Wert? Gleichstand → alle, 0/leer → niemand.
 * @param {Record<string, number>} counts
 * @returns {string[]} ids
 */
export function topOf(counts, { min = 1 } = {}) {
  const entries = Object.entries(counts).filter(([, v]) => Number.isFinite(v) && v >= min);
  if (!entries.length) return [];
  const best = Math.max(...entries.map(([, v]) => v));
  return entries.filter(([, v]) => v === best).map(([id]) => id);
}

/** Wer hat den kleinsten Wert (z. B. schnellste Zeit)? */
export function lowestOf(values) {
  const entries = Object.entries(values).filter(([, v]) => Number.isFinite(v));
  if (!entries.length) return [];
  const best = Math.min(...entries.map(([, v]) => v));
  return entries.filter(([, v]) => v === best).map(([id]) => id);
}

/**
 * Gesammelte Highlights eines Abends. Vergibt ein neues Spiel einen Titel, ersetzt es alle älteren
 * Einträge mit diesem Titel; innerhalb eines Spiels dürfen sich mehrere (Gleichstand) einen Titel teilen.
 */
export function collect(list, add, limit = 12) {
  const fresh = [];
  for (const h of add ?? []) {
    if (!h?.id || !h.title) continue;
    if (fresh.some((x) => x.title === h.title && x.id === h.id)) continue;
    fresh.push({ id: h.id, name: h.name != null ? String(h.name) : undefined, icon: String(h.icon ?? 'star'), title: String(h.title), text: String(h.text ?? '') });
  }
  const titles = new Set(fresh.map((x) => x.title));
  return [...list.filter((x) => !titles.has(x.title)), ...fresh].slice(-limit);
}

/** Titel, die alle Teilnehmer gleichermaßen bekommen hätten, sind keine Auszeichnung. */
export function dropUniversal(list, participantCount) {
  if (participantCount < 2) return list;
  const count = {};
  for (const h of list) count[h.title] = (count[h.title] ?? 0) + 1;
  return list.filter((h) => count[h.title] < participantCount);
}
