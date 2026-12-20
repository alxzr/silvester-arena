// Schätzeisen – Wertung (ohne DOM, testbar).

/** Punkte nach Genauigkeit: 3 / 2 / 1 / 0. */
export function accuracyPoints(q, guess) {
  if (!Number.isFinite(guess)) return 0;
  const diff = Math.abs(guess - q.a);
  const tol = q.tol ?? [0.05, 0.15, 0.3].map((f) => f * Math.abs(q.a));
  const eps = 1e-9;
  if (diff <= tol[0] + eps) return 3;
  if (diff <= tol[1] + eps) return 2;
  if (diff <= tol[2] + eps) return 1;
  return 0;
}

/** Abstand für „wer war am nächsten“: Jahreszahlen & Toleranzfragen absolut, sonst logarithmisch. */
export function distance(q, guess) {
  if (!Number.isFinite(guess)) return Infinity;
  if (q.year || q.tol || q.a <= 0) return Math.abs(guess - q.a) / Math.max(1e-9, Math.abs(q.a));
  if (guess <= 0) return Infinity; // 0 ist bei positiven Größen „unendlich weit“ daneben
  return Math.abs(Math.log(guess / q.a));
}

/**
 * @param {{a:number}} q
 * @param {Record<string, number>} guesses  id → Schätzung
 * @returns {{ gains: Record<string, number>, order: {id:string, guess:number, points:number, closest:boolean}[] }}
 */
export function scoreRound(q, guesses) {
  const entries = Object.entries(guesses).filter(([, g]) => Number.isFinite(g));
  const best = Math.min(...entries.map(([, g]) => distance(q, g)));
  const multi = entries.length > 1;
  const gains = {};
  const order = entries
    .map(([id, guess]) => {
      const closest = multi && Number.isFinite(best) && distance(q, guess) === best; // alle „unendlich weit“ → niemand
      const points = accuracyPoints(q, guess) + (closest ? 2 : 0);
      gains[id] = points;
      return { id, guess, points, closest };
    })
    .sort((x, y) => distance(q, x.guess) - distance(q, y.guess));
  return { gains, order };
}

/** Zahl hübsch auf Deutsch. */
export function fmt(n, year = false) {
  if (!Number.isFinite(n)) return '–';
  if (year) return String(Math.round(n));
  return n.toLocaleString('de-DE', { maximumFractionDigits: 3 }); // wie die große Zahl auf dem TV (bis 3 Stellen)
}

/** Einheit für den Abstand: bei Uhrzeiten zählt der Abstand in Stunden („2 Stunden“ statt „2 Uhr“). */
export function distUnit(q, dist) {
  if (q.year) return '';
  if (q.u === 'Uhr') return dist === 1 ? 'Stunde' : 'Stunden';
  return q.u ?? '';
}
