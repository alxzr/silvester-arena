// Zeitgefühl – Wertung und Rundenplan (ohne DOM, testbar).
//
// Jeder startet am eigenen Handy eine Stoppuhr und stoppt sie, wenn die Zielzeit erreicht scheint.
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

/** Zielzeiten: glatte und krumme Werte (Countdown nur mit glatten – „Countdown ab 13,7“ liest niemand gern). */
export const TARGETS = [5, 6.5, 7, 8, 9.5, 10, 12, 13.7, 15];
/** Die lange Runde (einmal je Partie ab 5 Runden). */
export const LONG_TARGET = 20;
/** Störuhr: so viel schneller/langsamer läuft die Uhr am TV. */
export const FAKE_RATES = [0.75, 0.85, 1.2, 1.3];
/** Schlussrunde: Punkte mal FINAL_FACTOR. */
export const FINAL_FACTOR = 2;

/**
 * Rundenplan. Arten:
 *   'up'    – Stoppuhr zählt hoch, ist anfangs ein paar Sekunden sichtbar und wird mit jeder Runde früher ausgeblendet
 *   'down'  – Countdown („Tippe bei 0 – Mitternacht!“), jede dritte Runde
 *   'fake'  – Störuhr: am Handy blind, am TV läuft sichtbar eine Uhr mit falschem Tempo (rate) – nicht hinschauen
 *   'final' – Schlussrunde: blind, doppelte Punkte
 * Zielzeiten wiederholen sich innerhalb einer Partie erst, wenn alle dran waren (nie zweimal hintereinander);
 * ab 5 Runden ist eine lange Runde (20 s) dabei, ab 4 Runden eine Störuhr (ab 12 Runden zwei).
 * @returns {{target:number, visible:number, mode:'up'|'down'|'fake'|'final', rate?:number}[]}
 */
export function planRounds(count, rng = Math.random) {
  const pick = (list) => list[Math.floor(rng() * list.length) % list.length];
  // Arten verteilen: zuletzt die Schlussrunde, jede dritte ein Countdown, Störuhr(en) und lange Runde auf freie Plätze
  const modes = Array.from({ length: count }, (_, i) => (i === count - 1 ? 'final' : i % 3 === 2 ? 'down' : 'up'));
  const free = () => modes.map((m, i) => (m === 'up' && i > 0 ? i : -1)).filter((i) => i >= 0);
  const fakes = count >= 12 ? 2 : count >= 4 ? 1 : 0;
  for (let k = 0; k < fakes; k++) {
    const f = free();
    if (f.length) modes[pick(f)] = 'fake';
  }
  const longAt = count >= 5 ? (free().length ? pick(free()) : -1) : -1;

  const out = [];
  let used = new Set();
  let last = null;
  for (let i = 0; i < count; i++) {
    const mode = modes[i];
    let target;
    if (i === longAt) target = LONG_TARGET;
    else {
      const ok = (t) => t !== last && (mode !== 'down' || Number.isInteger(t));
      if (TARGETS.every((t) => used.has(t))) used = new Set(); // alle durch → von vorn
      let pool = TARGETS.filter((t) => ok(t) && !used.has(t));
      // Countdown, aber nur noch krumme Zeiten frei: ausnahmsweise eine glatte wiederholen
      if (!pool.length) pool = TARGETS.filter(ok);
      target = pick(pool);
      used.add(target);
    }
    last = target;
    const blind = mode === 'fake' || mode === 'final';
    const visible = blind ? 0 : Math.max(0, Math.min(3 - Math.floor((i * 4) / Math.max(1, count)), Math.floor(target - 2)));
    const r = { target, visible, mode };
    if (mode === 'fake') r.rate = pick(FAKE_RATES);
    out.push(r);
  }
  return out;
}

/** Zählt die Uhr dieser Runde rückwärts? */
export const isDown = (r) => r?.mode === 'down';

/** Punkte der Schlussrunde verdoppeln (gains und Einzelwerte in order). */
export function applyFactor(res, factor) {
  if (factor === 1) return res;
  const gains = Object.fromEntries(Object.entries(res.gains).map(([id, p]) => [id, p * factor]));
  return { gains, order: res.order.map((o) => ({ ...o, points: o.points * factor })) };
}

/** Zahl hübsch auf Deutsch: 9,87 */
export const fmtSec = (s) => s.toFixed(2).replace('.', ',');

/** Meilenweit daneben? (mindestens 1,5 s und ein Fünftel der Zielzeit) – dann springt in der Auflösung eine Feder heraus. */
export const wayOff = (target, err) => err >= Math.max(1.5, target / 5);

/** Vom Start eines Zeigers bis er seine Zeit erreicht (s); danach federt er nur noch aus. */
export const HAND_RUN = 0.7;

/**
 * Zeitplan der Auflösung (s ab Beginn): Der Weiteste läuft zuerst los, der Genaueste nach einer kleinen Pause zuletzt.
 * @param {number} target
 * @param {{err:number}[]} order  Genauester zuerst (scoreTimes)
 * @returns {{hands:number[], stops:number[], rowsAt:number, ring:number|null, spring:number|null, endAt:number}}
 *   hands/stops: Start und Halt je Eintrag von order · rowsAt: erste Ergebniszeile · ring: Wecker klingelt (Punktlandung) ·
 *   spring: Feder springt heraus · endAt: Punkte werden verbucht
 */
export function revealPlan(target, order, rowStep = 0.22) {
  const n = order.length;
  if (!n) return { hands: [], stops: [], rowsAt: 0, ring: null, spring: null, endAt: 0 };
  const hands = order.map((_, i) => 0.5 + (n - 1 - i) * 0.45 + (i === 0 && n > 1 ? 0.25 : 0));
  const stops = hands.map((t) => t + HAND_RUN);
  const rowsAt = stops[0] + 0.1;
  return {
    hands,
    stops,
    rowsAt,
    ring: order[0].err <= PRECISION[0][0] ? stops[0] : null,
    spring: wayOff(target, order[n - 1].err) ? stops[n - 1] : null,
    endAt: rowsAt + (n - 1) * rowStep + 0.6,
  };
}
