import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validAnswer, guessPoints, scoreRound, pickStatements, isDoubleRound } from '../web/games/confess/logic.js';
import { STATEMENTS } from '../web/games/confess/statements.js';
import { makeRng as seeded } from '../web/shared/util.js';

test('Tipp-Punkte: exakt 3, knapp 1 (ab 3 Spielern), sonst 0', () => {
  assert.equal(guessPoints(2, 2, 4), 3);
  assert.equal(guessPoints(1, 2, 4), 1);
  assert.equal(guessPoints(3, 2, 3), 1);
  assert.equal(guessPoints(0, 2, 4), 0);
  // zu zweit gibt es kein „knapp daneben“
  assert.equal(guessPoints(1, 2, 2), 0);
  assert.equal(guessPoints(2, 2, 2), 3);
  // Doppelte Punkte
  assert.equal(guessPoints(2, 2, 3, true), 6);
  assert.equal(guessPoints(1, 2, 3, true), 2);
});

test('Runde werten: Ja zählen, Punkte verteilen, Reihenfolge nach Nähe', () => {
  const r = scoreRound({
    a: { self: true, guess: 2 },
    b: { self: false, guess: 0 },
    c: { self: true, guess: 1 },
  }, 3);
  assert.equal(r.yes, 2);
  assert.equal(r.total, 3);
  assert.deepEqual(r.gains, { a: 3, b: 0, c: 1 });
  assert.deepEqual(r.order.map((o) => o.id), ['a', 'c', 'b']);
  assert.ok(r.order[0].exact);
  const empty = scoreRound({}, 3);
  assert.equal(empty.yes, 0);
  assert.equal(empty.total, 0);
});

test('Ergebnis enthält keine Einzelantworten', () => {
  const r = scoreRound({ a: { self: true, guess: 1 }, b: { self: false, guess: 1 } }, 2);
  assert.ok(!JSON.stringify(r).includes('self'));
});

test('Antworten prüfen: kaputte Werte werden ignoriert', () => {
  assert.deepEqual(validAnswer({ self: true, guess: 2 }, 3), { self: true, guess: 2 });
  assert.deepEqual(validAnswer({ self: false, guess: 0, extra: 'x' }, 3), { self: false, guess: 0 });
  for (const bad of [null, undefined, 3, 'ja', [], {}, { self: 'true', guess: 1 }, { self: true }, { self: true, guess: -1 },
    { self: true, guess: 4 }, { self: true, guess: 1.5 }, { self: true, guess: '2' }, { self: true, guess: NaN }]) {
    assert.equal(validAnswer(bad, 3), null, JSON.stringify(bad));
  }
});

test('Aussagen auswählen: Schärfe-Filter, Silvesterzeit, keine Doppelten', () => {
  const r = seeded(7);
  const mild = pickStatements(STATEMENTS, 15, { spicy: false, season: false, rng: r });
  assert.equal(mild.length, 15);
  assert.ok(mild.every((x) => !x.spicy));
  assert.equal(new Set(mild.map((x) => x.t)).size, 15);
  const sil = pickStatements(STATEMENTS, 15, { spicy: false, season: true, rng: r });
  assert.equal(sil.filter((x) => x.s).length, 5);
  const off = pickStatements(STATEMENTS, 10, { spicy: true, season: false, rng: r });
  assert.ok(off.filter((x) => x.s).length <= 1);
  assert.deepEqual([0, 1, 2, 3, 7, 11].map(isDoubleRound), [false, false, false, true, true, true]);
});

test('Aussagenkatalog ist sauber', () => {
  assert.ok(STATEMENTS.length >= 300, `nur ${STATEMENTS.length}`);
  assert.equal(new Set(STATEMENTS.map((x) => x.t)).size, STATEMENTS.length, 'doppelte Aussage');
  const norm = (t) => t.toLowerCase().replace(/[^a-zäöüß]/g, '');
  assert.equal(new Set(STATEMENTS.map((x) => norm(x.t))).size, STATEMENTS.length, 'fast doppelte Aussage');
  for (const x of STATEMENTS) {
    assert.equal(typeof x.spicy, 'boolean', x.t);
    assert.ok(x.t.startsWith('Ich '), x.t);
    assert.ok(/[.!?]$/.test(x.t), x.t);
    // TV (68 px, max. drei Zeilen) und 360-px-Handy – siehe e2e/content-fit.e2e.mjs
    assert.ok(x.t.length <= 105, `zu lang: ${x.t}`);
    assert.ok(!/\s{2}|\u00c3/.test(x.t), x.t);
    if (x.s !== undefined) assert.equal(x.s, true, x.t);
  }
  assert.ok(STATEMENTS.filter((x) => x.s).length >= 40);
  assert.ok(STATEMENTS.filter((x) => x.spicy).length >= 60);
  assert.ok(STATEMENTS.filter((x) => !x.spicy).length >= 200);
  // auch „Harmlos“ hat genug Silvester-Aussagen für mehrere Abende in der Saison
  assert.ok(STATEMENTS.filter((x) => x.s && !x.spicy).length >= 25);
});
