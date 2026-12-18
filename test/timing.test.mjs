import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreTimes, planRounds, precisionPoints, fmtSec } from '../web/games/timing/logic.js';

test('Genauigkeit gibt Punkte, die Genauesten +1', () => {
  const { gains, order } = scoreTimes(10, { a: 10.03, b: 9.8, c: 11.2, d: 14 });
  assert.deepEqual(order.map((o) => o.id), ['a', 'b', 'c', 'd']);
  assert.equal(gains.a, 5 + 1);
  assert.equal(gains.b, 2);
  assert.equal(gains.c, undefined);
  assert.equal(gains.d, undefined);
});

test('Gleichstand: beide bekommen den Bonus; allein kein Bonus', () => {
  const { gains } = scoreTimes(8, { a: 7.9, b: 8.1 });
  assert.equal(gains.a, 3 + 1);
  assert.equal(gains.b, 3 + 1);
  assert.deepEqual(scoreTimes(8, { a: 8 }).gains, { a: 5 });
  assert.deepEqual(scoreTimes(8, {}).gains, {});
});

test('Rundenplan: Ausblenden wird schneller, Countdown-Runden, nie zweimal dieselbe Zeit', () => {
  const plan = planRounds(8, () => 0.4);
  assert.equal(plan.length, 8);
  assert.ok(plan[0].visible >= plan[7].visible);
  assert.equal(plan[7].visible, 0);
  assert.equal(plan[2].mode, 'down');
  for (let i = 1; i < plan.length; i++) assert.notEqual(plan[i].target, plan[i - 1].target);
  assert.equal(precisionPoints(0.6), 1);
  assert.equal(precisionPoints(0.61), 0);
  assert.equal(fmtSec(9.876), '9,88');
});

test('kein Bonus für den „am wenigsten Schlechten“', async () => {
  const { scoreTimes } = await import('../web/games/timing/logic.js');
  const { gains, order } = scoreTimes(10, { a: 12, b: 13 });
  assert.deepEqual(gains, {});
  assert.ok(order.every((o) => !o.best));
});
