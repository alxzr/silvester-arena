import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshPool, markUsed, resetUsed } from '../web/core/used-store.js';

const pool = ['a', 'b', 'c', 'd', 'e'];
const id = (x) => x;

test('Gesehenes kommt erst wieder, wenn der Rest nicht reicht – das Älteste zuerst', () => {
  resetUsed();
  assert.deepEqual(freshPool('g', pool, id, 2), pool);
  markUsed('g', ['a', 'b']);
  markUsed('g', ['c']);
  assert.deepEqual(freshPool('g', pool, id, 2), ['d', 'e']);
  // 3 gebraucht, nur 2 frisch → „a“ (am längsten her) wird vergessen
  assert.deepEqual(freshPool('g', pool, id, 3), ['a', 'd', 'e']);
  assert.deepEqual(freshPool('g', pool, id, 5), pool);
});

test('Spiele sind getrennt, unbekannte Schlüssel stören nicht', () => {
  resetUsed();
  markUsed('x', ['a', 'zzz']);
  assert.deepEqual(freshPool('y', pool, id, 1), pool);
  assert.deepEqual(freshPool('x', pool, id, 1), ['b', 'c', 'd', 'e']);
});

test('Vergessen in einer Teilgruppe lässt andere Einträge stehen', () => {
  resetUsed();
  markUsed('g', ['a', 'b', 'x', 'y']);
  assert.deepEqual(freshPool('g', ['a', 'b'], id, 1), ['a']);
  assert.deepEqual(freshPool('g', ['x', 'y', 'z'], id, 1), ['z']);
});

test('topUp füllt auf: erst Ungesehenes, dann alles, ohne Doppelte', async () => {
  const { topUp } = await import('../web/core/used-store.js');
  assert.deepEqual(topUp(['a', 'b'], 2, ['c'], ['d']), ['a', 'b']);
  const r = topUp(['a'], 3, ['a', 'c'], ['a', 'b', 'c', 'd']);
  assert.equal(r.length, 3);
  assert.equal(r[1], 'c');
  assert.equal(new Set(r).size, 3);
  assert.equal(topUp([], 10, ['a'], ['a', 'b']).length, 2);
});

test('Schätzeisen-Auswahl bleibt auch nach vielen Partien vollständig', async () => {
  resetUsed();
  const { QUESTIONS } = await import('../web/games/estimate/questions.js');
  const { topUp: up, freshPool: fp, markUsed: mu } = await import('../web/core/used-store.js');
  for (let game = 0; game < 12; game++) {
    const pool = fp('estimate', QUESTIONS, (q) => q.q, 12);
    const sil = pool.filter((q) => q.s).slice(0, 3);
    const rest = pool.filter((q) => !q.s).slice(0, 12 - sil.length);
    const picked = up([...sil, ...rest], 12, pool, QUESTIONS);
    assert.equal(picked.length, 12, `Partie ${game + 1}`);
    mu('estimate', picked.map((q) => q.q));
  }
});

test('Beschädigter Speicher (keine Liste je Spiel, kein Objekt) lässt das Spiel nicht abstürzen', () => {
  const data = new Map();
  globalThis.localStorage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k) };
  try {
    data.set('silvester-arena.used', JSON.stringify({ g: 'kaputt', h: { a: 1 } }));
    assert.deepEqual(freshPool('g', pool, id, 2), pool);
    markUsed('h', ['a']);
    assert.deepEqual(freshPool('h', pool, id, 2), ['b', 'c', 'd', 'e']);
    for (const raw of ['[1,2]', '7', 'null']) {
      data.set('silvester-arena.used', raw);
      assert.deepEqual(freshPool('g', pool, id, 2), pool, raw);
      markUsed('g', ['a']);
    }
  } finally {
    delete globalThis.localStorage;
    resetUsed();
  }
});
