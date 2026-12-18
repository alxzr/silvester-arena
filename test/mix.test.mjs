import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planMix, Mix, MIX_OPTIONS } from '../web/core/mix.js';
import { makeRng } from '../web/shared/util.js';

const GAMES = [
  { id: 'golf', minPlayers: 1, maxPlayers: 4 },
  { id: 'draw', minPlayers: 2, maxPlayers: 4 },
  { id: 'confess', minPlayers: 3, maxPlayers: 4 },
  { id: 'estimate', minPlayers: 1, maxPlayers: 4 },
];

test('Plan: nur passende Spiele, erst alle verschieden, keine direkte Wiederholung', () => {
  for (let seed = 1; seed < 30; seed++) {
    const plan = planMix(GAMES, 2, 7, makeRng(seed)).map((e) => e.game);
    assert.equal(plan.length, 7);
    assert.ok(!plan.includes('confess'), 'confess braucht 3');
    assert.equal(new Set(plan.slice(0, 3)).size, 3);
    for (let i = 1; i < plan.length; i++) assert.notEqual(plan[i], plan[i - 1]);
  }
});

test('Plan: kurze Optionen, leer wenn nichts passt', () => {
  const plan = planMix(GAMES, 4, 3, makeRng(3));
  for (const e of plan) assert.deepEqual(e.options, MIX_OPTIONS[e.game]);
  assert.deepEqual(planMix([{ id: 'x', minPlayers: 3, maxPlayers: 4 }], 1, 3), []);
});

test('Mix passt sich an, wenn Spieler gehen', () => {
  const m = new Mix([{ game: 'golf' }, { game: 'confess' }, { game: 'draw' }]);
  m.next();
  assert.equal(m.adapt(GAMES, 4), false);
  assert.equal(m.adapt(GAMES, 2, makeRng(1)), true);
  assert.equal(m.total, 3);
  assert.notEqual(m.plan[1].game, 'confess');
  assert.equal(m.plan[2].game, 'draw');
  m.adapt([{ id: 'golf', minPlayers: 3, maxPlayers: 4 }], 1);
  assert.equal(m.total, 1); // nichts passt mehr → Rest gestrichen
  assert.equal(m.done, true);
});

test('Mix: Ablauf mit peek/done', () => {
  const m = new Mix([{ game: 'a' }, { game: 'b' }]);
  assert.equal(m.peek().game, 'a');
  assert.equal(m.next().game, 'a');
  assert.equal(m.done, false);
  assert.equal(m.peek().game, 'b');
  assert.equal(m.next().game, 'b');
  assert.equal(m.done, true);
  assert.equal(m.next(), null);
});
