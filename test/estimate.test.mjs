import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accuracyPoints, scoreRound } from '../web/games/estimate/logic.js';
import { QUESTIONS } from '../web/games/estimate/questions.js';

test('Genauigkeit: relativ und mit festen Toleranzen', () => {
  const q = { a: 100 };
  assert.equal(accuracyPoints(q, 104), 3);
  assert.equal(accuracyPoints(q, 88), 2);
  assert.equal(accuracyPoints(q, 129), 1);
  assert.equal(accuracyPoints(q, 200), 0);
  const y = { a: 1989, year: true, tol: [0, 2, 5] };
  assert.equal(accuracyPoints(y, 1989), 3);
  assert.equal(accuracyPoints(y, 1991), 2);
  assert.equal(accuracyPoints(y, 1984), 1);
  assert.equal(accuracyPoints(y, 1980), 0);
});

test('Am nächsten: logarithmisch (Faktor zählt), Gleichstand für beide', () => {
  const q = { a: 1000 };
  // 500 ist Faktor 2 daneben, 1900 nur Faktor 1,9 → 1900 gewinnt
  const r = scoreRound(q, { a: 500, b: 1900 });
  assert.equal(r.order[0].id, 'b');
  assert.equal(r.gains.b, 2);
  const tie = scoreRound(q, { a: 900, b: 900 });
  assert.ok(tie.order.every((o) => o.closest));
});

test('Allein spielen: kein Bonus fürs Nächste', () => {
  const r = scoreRound({ a: 50 }, { a: 50 });
  assert.equal(r.gains.a, 3);
});

test('Fragenkatalog ist sauber', () => {
  assert.ok(QUESTIONS.length >= 60);
  for (const q of QUESTIONS) {
    assert.ok(q.q.endsWith('?'), q.q);
    assert.ok(Number.isFinite(q.a), q.q);
    assert.ok(q.year || q.u, `Einheit fehlt: ${q.q}`);
    if (q.tol) assert.ok(q.tol[0] <= q.tol[1] && q.tol[1] <= q.tol[2], q.q);
  }
  assert.ok(QUESTIONS.filter((q) => q.s).length >= 5);
});

test('Alle tippen 0 bei einer Größenfrage → niemand „am nächsten“', async () => {
  const { scoreRound } = await import('../web/games/estimate/logic.js');
  const { gains, order } = scoreRound({ a: 384400 }, { a: 0, b: 0 });
  assert.ok(order.every((o) => !o.closest));
  assert.deepEqual(gains, { a: 0, b: 0 });
});
