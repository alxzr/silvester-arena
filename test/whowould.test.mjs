import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreVotes } from '../web/games/whowould/logic.js';
import { PROMPTS } from '../web/games/whowould/prompts.js';

const ids = ['a', 'b', 'c', 'd'];

test('Mehrheit: +2 für alle, die mit ihr stimmen; eindeutiger Sieger +1', () => {
  const r = scoreVotes({ a: 'b', b: 'b', c: 'b', d: 'a' }, ids);
  assert.deepEqual(r.top, ['b']);
  assert.equal(r.counts.b, 3);
  assert.equal(r.gains.a, 2);
  assert.equal(r.gains.b, 2 + 1);
  assert.equal(r.gains.c, 2);
  assert.equal(r.gains.d, undefined);
});

test('Gleichstand an der Spitze: +1 für alle, die mit einer der Spitzen stimmen, kein Ehrenpunkt', () => {
  const r = scoreVotes({ a: 'b', b: 'a', c: 'a', d: 'b' }, ids);
  assert.deepEqual(r.top, ['a', 'b']);
  assert.deepEqual(r.gains, { a: 1, b: 1, c: 1, d: 1 });
  assert.equal(r.honor, null);
});

test('Jeder tippt anders: keine Mehrheit, keine Punkte', () => {
  const r = scoreVotes({ a: 'b', b: 'c', c: 'a' }, ['a', 'b', 'c']);
  assert.deepEqual(r.top, []);
  assert.deepEqual(r.gains, {});
  assert.equal(r.total, 3);
});

test('Einzelstimme ist keine Mehrheit', () => {
  const r = scoreVotes({ a: 'b' }, ids);
  assert.deepEqual(r.top, []);
  assert.deepEqual(r.gains, {});
});

test('Selbststimme zählt nicht für den Ehrenpunkt', () => {
  const self = scoreVotes({ a: 'a', b: 'a', c: 'c' }, ['a', 'b', 'c']);
  assert.deepEqual(self.top, ['a']);
  assert.equal(self.honor, null);
  assert.equal(self.gains.a, 2);
  const others = scoreVotes({ a: 'b', b: 'c', c: 'b' }, ['a', 'b', 'c']);
  assert.equal(others.honor, 'b');
  assert.equal(others.gains.b, 1);
});

test('Geerbte Schlüssel wie „constructor“ sind keine Stimmen', () => {
  const r = scoreVotes({ a: 'constructor', b: 'toString' }, ids);
  assert.equal(r.total, 0);
});

test('Ungültige Stimmen zählen nicht, niemand gestimmt → keine Punkte', () => {
  const r = scoreVotes({ a: 'zzz' }, ids);
  assert.equal(r.total, 0);
  assert.deepEqual(r.top, []);
  assert.deepEqual(r.gains, {});
});

test('Satzkatalog ist sauber', () => {
  assert.ok(PROMPTS.length >= 70);
  assert.equal(new Set(PROMPTS.map((p) => p.t)).size, PROMPTS.length);
  for (const p of PROMPTS) assert.ok(p.t.startsWith('… ') && p.t.endsWith('?'), p.t);
  assert.ok(PROMPTS.filter((p) => p.s).length >= 12);
  assert.ok(PROMPTS.filter((p) => !p.spicy).length >= 50);
});
