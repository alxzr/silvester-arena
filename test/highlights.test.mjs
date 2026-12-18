import { test } from 'node:test';
import assert from 'node:assert/strict';
import { topOf, lowestOf, collect, dropUniversal } from '../web/core/highlights.js';

test('topOf: Bester, Gleichstand, Mindestwert', () => {
  assert.deepEqual(topOf({ a: 2, b: 3 }), ['b']);
  assert.deepEqual(topOf({ a: 3, b: 3 }), ['a', 'b']);
  assert.deepEqual(topOf({ a: 0, b: 0 }), []);
  assert.deepEqual(topOf({ a: 1 }, { min: 2 }), []);
});

test('lowestOf: schnellste Zeit, unendlich zählt nicht', () => {
  assert.deepEqual(lowestOf({ a: 3200, b: 1800, c: Infinity }), ['b']);
  assert.deepEqual(lowestOf({}), []);
});

test('collect: je Titel nur das neueste, Begrenzung, kaputte Einträge raus', () => {
  let list = collect([], [{ id: 'a', icon: '⚡', title: 'Schnell', text: '1' }]);
  list = collect(list, [{ id: 'b', icon: '⚡', title: 'Schnell', text: '2' }, { title: 'ohne id' }, null]);
  assert.equal(list.length, 1);
  assert.equal(list[0].id, 'b');
  // Gleichstand im selben Spiel: beide behalten den Titel
  const tie = collect([], [{ id: 'a', title: 'Ass!' }, { id: 'b', title: 'Ass!' }]);
  assert.deepEqual(tie.map((x) => x.id), ['a', 'b']);
  // neues Spiel mit dem Titel ersetzt beide
  assert.deepEqual(collect(tie, [{ id: 'c', title: 'Ass!' }]).map((x) => x.id), ['c']);
  assert.equal(dropUniversal(tie, 2).length, 0);
  assert.equal(dropUniversal(tie, 3).length, 2);
  const many = collect([], Array.from({ length: 20 }, (_, i) => ({ id: 'a', title: `T${i}` })), 5);
  assert.deepEqual(many.map((x) => x.title), ['T15', 'T16', 'T17', 'T18', 'T19']);
});
