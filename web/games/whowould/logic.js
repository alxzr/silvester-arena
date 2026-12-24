// „Wer von uns …?“ – Wertung (ohne DOM, testbar).
import { hasOwn } from '../../shared/util.js';

/**
 * Mehrheit = die meisten Stimmen, aber mindestens 2 (eine Einzelstimme ist keine Mehrheit).
 * Mit der Mehrheit gestimmt: +2, bei Gleichstand an der Spitze nur +1.
 * Ehrenpunkt (+1) für die eindeutig Gewählte, wenn mindestens 2 *andere* auf sie gezeigt haben –
 * Selbststimmen zählen dafür nicht, sonst lohnt es sich immer, auf sich selbst zu tippen.
 * @param {Record<string, string>} votes  Wähler-id → gewählte Person-id
 * @param {string[]} playerIds  Spieler dieser Partie
 * @returns {{ counts: Record<string, number>, top: string[], gains: Record<string, number>, total: number, honor: string|null }}
 */
export function scoreVotes(votes, playerIds) {
  const counts = Object.fromEntries(playerIds.map((id) => [id, 0]));
  let total = 0;
  for (const target of Object.values(votes)) {
    if (hasOwn(counts, target)) {
      counts[target]++;
      total++;
    }
  }
  const max = Math.max(0, ...Object.values(counts));
  const top = max >= 2 ? playerIds.filter((id) => counts[id] === max) : [];
  const gains = {};
  const per = top.length === 1 ? 2 : 1;
  for (const [voter, target] of Object.entries(votes)) if (top.includes(target)) gains[voter] = (gains[voter] ?? 0) + per;
  let honor = null;
  if (top.length === 1) {
    const fromOthers = counts[top[0]] - (votes[top[0]] === top[0] ? 1 : 0);
    if (fromOthers >= 2) {
      honor = top[0];
      gains[honor] = (gains[honor] ?? 0) + 1;
    }
  }
  return { counts, top, gains, total, honor };
}

/**
 * Zeitplan der Auflösung (s ab Beginn): Die Stimmen fallen reihum, erst jede erste, dann jede zweite – die letzte landet so
 * immer bei der Spitze. Grundlage ist allein die Auszählung: Weder Absender noch Eingang einer Stimme stecken in der Folge.
 * @param {Record<string, number>} counts  aus scoreVotes
 * @param {string[]} ids  Plätze von links nach rechts
 * @returns {{drops:{id:string, k:number, at:number}[], sumAt:number, late:number, endAt:number}}
 *   drops: Aufprall der k-ten Stimme · sumAt: Zahlen erscheinen · late: Scheinwerfer steht, Schlagzeile · endAt: Punkte
 */
export function revealPlan(counts, ids) {
  const max = Math.max(0, ...ids.map((id) => counts[id]));
  const drops = [];
  for (let k = 0; k < max; k++) for (const id of ids) if (counts[id] > k) drops.push({ id, k, at: 0.85 + drops.length * 0.4 });
  if (drops.length > 1) drops[drops.length - 1].at += 0.4;
  const sumAt = drops.length ? drops[drops.length - 1].at + 0.35 : 0.5;
  const late = sumAt + 0.4;
  return { drops, sumAt, late, endAt: late + 0.85 };
}
