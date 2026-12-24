// „Gesamt heute“: Wie stand es vorher, wer rutscht wohin, welche Zahlen laufen durch? Reine Rechnung ohne DOM (screens.js zeichnet).

/**
 * @param {{id:string, total:number, place:number}[]} standings neue Reihenfolge, Punkte schon verbucht
 * @param {{id:string, award?:number}[]} results wer mitgespielt hat und was dazukommt
 * @param {string[]} seats Plätze in fester Reihenfolge: So stehen Punktgleiche vorher da – verrät nicht, wer gleich vorn liegt
 * @returns {object[]} Einträge samt gain (null = nicht dabei), before, wasPlace, shift: so viele Zeilen tiefer (+) oder höher (−)
 *   stand die Zeile vorher, risen: hat jemanden überholt
 */
export function raceRows(standings, results, seats) {
  const rows = standings.map((p) => {
    const r = results.find((x) => x.id === p.id);
    const gain = r ? r.award || 0 : null;
    return { ...p, gain, before: p.total - (gain ?? 0) };
  });
  const old = [...rows].sort((a, b) => b.before - a.before || seats.indexOf(a.id) - seats.indexOf(b.id));
  rows.forEach((r, i) => {
    r.wasPlace = 1 + rows.filter((x) => x.before > r.before).length;
    r.shift = old.indexOf(r) - i;
    r.risen = rows.some((x) => x.before > r.before && x.total < r.total);
  });
  return rows;
}

/** Zwischenstände beim Hochzählen: höchstens `most` Schritte, zum Ende hin langsamer; ohne den Endwert. */
export function countSteps(from, to, most = 9) {
  const n = Math.min(most, Math.abs(to - from));
  return [...new Set(Array.from({ length: n }, (_, i) => Math.round(from + (to - from) * (1 - (1 - i / n) ** 1.7))))].filter((v) => v !== to);
}

/** Zahl in einem Punktetext, die hochzählen darf: genau eine ganze Zahl ab 2 („12 Punkte“, nicht „1,5 s“ oder „3 von 5“). */
export function countable(label) {
  const m = /^(\D*?)([−-]?\d+)(\D*)$/.exec(String(label ?? ''));
  if (!m) return null;
  const to = Number(m[2].replace('−', '-'));
  return Math.abs(to) >= 2 && Math.abs(to) < 10_000 ? { pre: m[1], num: m[2], to, post: m[3] } : null;
}
