// Persönliches Rundenergebnis fürs Handy (kit.result → text) – strukturiert statt als Freitext, damit das Handy
// nichts an Doppelpunkten oder „·“ zerlegen muss und nur echte Namen färbt (siehe web/phone/kit.js resultCard).
//
//   { rows: [[Bezeichnung, Wert], …], notes: [Notiz, …] }
//   Notiz = Text oder Liste aus Text und { name, color } (sicher ein Spielername, wird in seiner Farbe markiert)
//   Kurze Text-Notizen („am nächsten!“) zeigt das Handy als Randnotiz, lange als Absatz.

/** Ergebnis bauen; leere Zeilen/Notizen fallen weg. */
export function resultLines(rows = [], ...notes) {
  return {
    rows: rows.filter((r) => r && r[1] != null && r[1] !== ''),
    notes: notes.filter((n) => (Array.isArray(n) ? n.length : n)),
  };
}

/** Spielername als Teil einer Notiz. */
export const nameOf = (p) => ({ name: String(p?.name ?? '?'), color: p?.color ?? null });

/** Namen mit „ & “ verbinden (als Notiz-Teile). */
export function namesOf(list, sep = ' & ') {
  return list.flatMap((p, i) => (i ? [sep, nameOf(p)] : [nameOf(p)]));
}
