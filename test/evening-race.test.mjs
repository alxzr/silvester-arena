// „Gesamt heute“: alter Stand, Zeilentausch und Hochzählen (web/tv/evening-race.js) – und dass eine Zeile dort startet, wo sie vorher stand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countSteps, countable, raceRows } from '../web/tv/evening-race.js';

const SEATS = ['a', 'b', 'c', 'd'];
/** totals: neuer Stand je Platz, awards: Zugewinn (null = nicht dabei) */
function race(totals, awards) {
  const st = SEATS.slice(0, totals.length).map((id, i) => ({ id, total: totals[i] })).sort((x, y) => y.total - x.total);
  for (const p of st) p.place = 1 + st.filter((x) => x.total > p.total).length;
  return raceRows(st, SEATS.map((id, i) => ({ id, award: awards[i] })).filter((r) => r.award != null), SEATS);
}
const before = (rows) => rows.map((r, i) => [i + r.shift, r.id]).sort((x, y) => x[0] - y[0]).map(([, id]) => id).join('');

test('Überholen: Zeilen starten in der alten Reihenfolge, nur wer vorbeizieht, ist hervorgehoben', () => {
  const rows = race([11, 9, 13, 7], [1, 3, 10, 6]); // vorher 10, 6, 3, 1
  assert.equal(rows.map((r) => r.id).join(''), 'cabd');
  assert.equal(before(rows), 'abcd');
  assert.deepEqual(rows.map((r) => r.shift), [2, -1, -1, 0]);
  assert.deepEqual(rows.map((r) => r.risen), [true, false, false, false]);
  assert.deepEqual(rows.map((r) => r.wasPlace), [3, 1, 2, 4]);
});

test('erstes Spiel: vorher stehen alle bei 0 in Sitzreihenfolge – das Ergebnis ist noch nicht zu erkennen', () => {
  const rows = race([1, 3, 10, 6], [1, 3, 10, 6]);
  assert.equal(before(rows), 'abcd');
  assert.ok(rows.every((r) => r.wasPlace === 1 && !r.risen));
});

test('Gleichstand, alle 0 Punkte und Zuschauer', () => {
  assert.deepEqual(race([5, 5], [5, 5]).map((r) => [r.shift, r.risen]), [[0, false], [0, false]]);
  assert.deepEqual(race([0, 0, 0], [0, 0, 0]).map((r) => r.shift), [0, 0, 0]);
  const rows = race([4, 6, 5], [4, 6, null]); // c hat nicht mitgespielt und wird von b überholt
  assert.deepEqual(rows.map((r) => [r.id, r.gain, r.risen]), [['b', 6, true], ['c', null, false], ['a', 4, false]]);
  const caught = race([5, 5], [5, 0]); // eingeholt ist noch nicht überholt
  assert.ok(caught.every((r) => !r.risen));
});

test('die Verschiebungen sind immer eine Umordnung derselben Zeilen', () => {
  for (let n = 0; n < 200; n++) {
    const awards = SEATS.map(() => [null, 0, 1, 3, 6, 10][Math.floor(Math.random() * 6)]);
    const rows = race(SEATS.map((_, i) => (n * 7 + i * 5) % 9 + (awards[i] ?? 0)), awards);
    assert.deepEqual(rows.map((r, i) => i + r.shift).sort(), [0, 1, 2, 3]);
  }
});

test('Hochzählen: steigend, wenige Schritte, ohne den Endwert', () => {
  for (const [a, b] of [[0, 1], [0, 10], [16, 26], [0, 125], [3, 3], [0, -4]]) {
    const s = countSteps(a, b);
    assert.ok(s.length <= 9 && !s.includes(b), `${a}→${b}: ${s}`);
    if (a !== b) assert.equal(s[0], a);
    s.forEach((v, i) => i && assert.ok(Math.sign(v - s[i - 1]) === Math.sign(b - a)));
  }
});

test('nur eine einzelne ganze Zahl zählt hoch', () => {
  assert.deepEqual(countable('12 Punkte'), { pre: '', num: '12', to: 12, post: ' Punkte' });
  assert.equal(countable('+7 Schläge').to, 7);
  for (const s of ['1,5 s daneben', '3 von 5', '1 Punkt', '0 Punkte', 'Test', '', null]) assert.equal(countable(s), null, String(s));
});
