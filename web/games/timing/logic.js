// Zeitgefühl – Wertung und Rundenplan (ohne DOM, testbar).
//
// Jede:r startet am eigenen Handy eine Stoppuhr und stoppt sie, wenn die Zielzeit erreicht scheint.
// Gemessen wird nur auf dem Handy (Start bis Stopp) – WLAN-Verzögerung spielt keine Rolle.

/** Punkte nach Genauigkeit (Abweichung in Sekunden). */
export const PRECISION = [
  [0.05, 5, 'Punktlandung!'],
  [0.15, 3, 'Sehr genau'],
  [0.3, 2, 'Gut'],
  [0.6, 1, 'Knapp'],
];

/** Bis zu dieser Abweichung gibt es den Extrapunkt „am genauesten“. */
export const BEST_MAX_ERR = 1;

/** Punkte für eine Abweichung (in s). */
export function precisionPoints(err) {
  for (const [max, pts] of PRECISION) if (err <= max) return pts;
  return 0;
}

export function precisionLabel(err) {
  for (const [max, , label] of PRECISION) if (err <= max) return label;
  return '';
}

/**
 * @param {number} target  Zielzeit in s
 * @param {Record<string, number>} times  id → gestoppte Zeit in s
 * @returns {{ gains: Record<string, number>, order: {id:string, time:number, err:number, points:number, best:boolean}[] }}
 *   Genauigkeitspunkte, dazu +1 für die Genauesten der Runde (ab 2 Mitspielenden, höchstens 1 s daneben).
 */
export function scoreTimes(target, times) {
  const order = Object.entries(times)
    .filter(([, t]) => Number.isFinite(t))
    .map(([id, time]) => {
      const err = Math.round(Math.abs(time - target) * 1000) / 1000;
      return { id, time, err, points: precisionPoints(err), best: false };
    })
    .sort((a, b) => a.err - b.err);
  // Bonus nur für echte Treffer (≤ 1 s daneben) – kein Trostpunkt für den „am wenigsten Schlechten“
  if (order.length >= 2 && order[0].err <= BEST_MAX_ERR) {
    const bestErr = order[0].err;
    for (const o of order) if (o.err === bestErr) {
      o.best = true;
      o.points += 1;
    }
  }
  const gains = Object.fromEntries(order.filter((o) => o.points > 0).map((o) => [o.id, o.points]));
  return { gains, order };
}

const TARGETS = [5, 7, 8, 10, 12, 15];

/**
 * Rundenplan: Zielzeiten gemischt, die Uhr ist anfangs ein paar Sekunden sichtbar und wird mit jeder
 * Runde früher ausgeblendet; jede dritte Runde ist ein Countdown („Tippe bei 0 – Mitternacht!“).
 * @returns {{target:number, visible:number, mode:'up'|'down'}[]}
 */
export function planRounds(count, rng = Math.random) {
  const out = [];
  let last = null;
  for (let i = 0; i < count; i++) {
    let k = Math.floor(rng() * TARGETS.length) % TARGETS.length;
    if (TARGETS[k] === last) k = (k + 1) % TARGETS.length; // nie zweimal dieselbe Zeit hintereinander
    const target = TARGETS[k];
    last = target;
    const visible = Math.max(0, 3 - Math.floor((i * 4) / Math.max(1, count)));
    out.push({ target, visible: Math.min(visible, target - 2), mode: i % 3 === 2 ? 'down' : 'up' });
  }
  return out;
}

/** Zahl hübsch auf Deutsch: 9,87 */
export const fmtSec = (s) => s.toFixed(2).replace('.', ',');
