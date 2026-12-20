// Hand aufs Herz – Wertung und Auswahl (ohne DOM, testbar).
import { silvesterQuota } from '../kit/season.js';
import { shuffle } from '../../shared/util.js';

/** Punkte für einen exakten Tipp bzw. für „knapp daneben“ (nur ab 3 Spielern). */
export const EXACT = 3;
export const NEAR = 1;

/**
 * Prüft eine Handy-Antwort. Gültig: { self: true|false, guess: ganze Zahl 0..n }.
 * @returns {{self:boolean, guess:number}|null}
 */
export function validAnswer(value, n) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { self, guess } = value;
  if (typeof self !== 'boolean') return null;
  if (typeof guess !== 'number' || !Number.isInteger(guess) || guess < 0 || guess > n) return null;
  return { self, guess };
}

/** Punkte für einen Tipp. */
export function guessPoints(guess, yes, n, double = false) {
  const diff = Math.abs(guess - yes);
  let pts = 0;
  if (diff === 0) pts = EXACT;
  else if (diff === 1 && n >= 3) pts = NEAR;
  return double ? pts * 2 : pts;
}

/**
 * @param {Record<string, {self:boolean, guess:number}>} answers  nur gültige Antworten
 * @param {number} n  Spieler im Spiel (Tipp-Bereich 0..n)
 * @param {boolean} [double]  Doppelte-Punkte-Runde
 * @returns {{ yes:number, total:number, gains:Record<string,number>, order:{id:string, guess:number, points:number, exact:boolean}[] }}
 */
export function scoreRound(answers, n, double = false) {
  const entries = Object.entries(answers);
  const yes = entries.filter(([, a]) => a.self).length;
  const gains = {};
  const order = entries
    .map(([id, a]) => {
      const points = guessPoints(a.guess, yes, n, double);
      gains[id] = points;
      return { id, guess: a.guess, points, exact: a.guess === yes };
    })
    .sort((x, y) => Math.abs(x.guess - yes) - Math.abs(y.guess - yes) || y.points - x.points);
  return { yes, total: entries.length, gains, order };
}

/**
 * Aussagen für eine Partie auswählen.
 * @param {{t:string, spicy:boolean, s?:boolean}[]} bank
 * @param {number} count
 * @param {{spicy:boolean, season:boolean|'season'|'auto'|'off', rng?:() => number}} opts
 *   season: true/false oder Stufe aus kit/season.js ('off' = Silvester-Modus „Aus“: keine Silvester-Aussagen)
 */
export function pickStatements(bank, count, { spicy, season, rng = Math.random }) {
  const pool = bank.filter((x) => (spicy || !x.spicy) && !(season === 'off' && x.s));
  const sil = shuffle(pool.filter((x) => x.s), rng);
  const rest = shuffle(pool.filter((x) => !x.s), rng);
  // In der Silvesterzeit gut ein Drittel Silvester-Aussagen, sonst höchstens eine.
  const want = silvesterQuota(season, Math.ceil(count / 3), 0.4, rng);
  const nSil = Math.min(want, sil.length);
  const picked = [...sil.slice(0, nSil), ...rest.slice(0, count - nSil)];
  return shuffle(picked, rng);
}

/** Doppelte Punkte in jeder 4. Runde (Runde 4, 8, 12 …). */
export const isDoubleRound = (index) => (index + 1) % 4 === 0;
