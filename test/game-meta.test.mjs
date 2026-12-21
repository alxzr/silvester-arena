import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KINDS, gameMinutes, gameFacts, cleanOptions } from '../web/core/game-meta.js';
import { GAMES } from '../web/games/tv-registry.js';

const ROUNDS = {
  id: 'x', minPlayers: 1, maxPlayers: 4, kind: 'quiz',
  options: [
    { key: 'rounds', label: 'Runden', choices: [{ value: 5, label: '5' }, { value: 10, label: '10' }], default: 10 },
    { key: 'time', label: 'Zeit', choices: [{ value: 20, label: '20 s' }, { value: 40, label: '40 s' }], default: 40 },
  ],
  duration: { rounds: 'rounds', round: 10, time: 'time', share: 0.5 },
};

test('Dauer: Runden × (Rundensockel + Anteil der Antwortzeit), passend zur gewählten Option', () => {
  assert.equal(gameMinutes(ROUNDS), 5); // 10 × (10 + 20) = 300 s
  assert.equal(gameMinutes(ROUNDS, { rounds: 5 }), 3); // 5 × 30 = 150 s → 2,5 → 3
  assert.equal(gameMinutes(ROUNDS, { rounds: 5, time: 20 }), 2); // 5 × 20 = 100 s
  assert.equal(gameMinutes(ROUNDS, { rounds: 99 }), 5, 'ungültige Wahl → Standard');
});

test('Dauer: Züge je Person, Sekunden je Person, Sockel; ohne Angabe null', () => {
  const turns = { minPlayers: 2, maxPlayers: 4, options: [], duration: { rounds: 2, turns: true, round: 30 } };
  assert.equal(gameMinutes(turns, {}, 2), 2);
  assert.equal(gameMinutes(turns, {}, 4), 4);
  const golf = { options: [], duration: { rounds: 3, round: 10, player: 20, base: 30 } };
  assert.equal(gameMinutes(golf, {}, 1), 2); // 30 + 3 × 30 = 120 s
  assert.equal(gameMinutes({ options: [] }), null);
  assert.equal(gameMinutes({ options: [], duration: { rounds: 1, round: 5 } }), 1, 'mindestens 1 Minute');
});

test('Kurzzeile der Karte', () => {
  assert.equal(gameFacts(ROUNDS), '1–4 Leute · Quiz · ca. 5 Min');
  assert.equal(gameFacts({ minPlayers: 3, maxPlayers: 3, options: [] }), '3 Leute');
});

test('Optionen säubern: nur bekannte Schlüssel und gültige Werte', () => {
  assert.deepEqual(cleanOptions(ROUNDS, { rounds: 5, time: 99, evil: 1 }), { rounds: 5 });
  assert.deepEqual(cleanOptions(ROUNDS, null), {});
  assert.deepEqual(cleanOptions(null, { rounds: 5 }), {});
});

test('Alle Spiele haben Art und Dauer; Dauer folgt den Optionen und bleibt plausibel', () => {
  for (const g of GAMES) {
    assert.ok(KINDS[g.kind], `${g.id}: Art`);
    for (const key of [g.duration?.rounds, g.duration?.time].filter((k) => typeof k === 'string')) {
      assert.ok(g.options.some((o) => o.key === key), `${g.id}: Option ${key}`);
    }
    for (const n of [g.minPlayers, g.maxPlayers]) {
      const min = gameMinutes(g, {}, n);
      assert.ok(min >= 1 && min <= 30, `${g.id}: ${min} Min`);
    }
    // längste Wahl dauert mindestens so lange wie die kürzeste
    const pick = (fn) => Object.fromEntries(g.options.map((o) => [o.key, fn(o.choices.map((c) => c.value).filter((v) => typeof v === 'number'))]).filter(([, v]) => v !== undefined && Number.isFinite(v)));
    assert.ok(gameMinutes(g, pick((v) => Math.max(...v)), 4) >= gameMinutes(g, pick((v) => Math.min(...v)), 4), g.id);
  }
});
