import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBallot, choicesFor, scoreBallot, cleanText, planFigures, OWNER_POINTS, VOTE_POINTS } from '../web/games/blei/logic.js';
import { makeShape, shapeSvg } from '../web/games/blei/shape.js';
import { ORACLE_TEXTS } from '../web/games/blei/oracle.js';
import { makeRng } from '../web/shared/util.js';

test('Stimmzettel: Orakel dabei, gleiche Deutungen zusammengelegt, Buchstaben als Schlüssel', () => {
  const b = buildBallot({ a: 'Ein Hund!', b: 'ein hund', c: 'Ein Drache' }, 'Ein Schiff', makeRng(1));
  assert.equal(b.length, 3);
  assert.deepEqual(b.map((o) => o.key), ['A', 'B', 'C']);
  assert.deepEqual(b.find((o) => o.authors.includes('a')).authors.sort(), ['a', 'b']);
  assert.ok(b.some((o) => !o.authors.length && o.text === 'Ein Schiff'));
  assert.equal(choicesFor(b, 'a').length, 2, 'eigene Deutung nicht wählbar');
});

test('Wertung: 2 Punkte je Stimme, Königsstimme 3, Orakel-Stimmen und Selbststimmen bringen nichts', () => {
  const ballot = [
    { key: 'A', text: 'x', authors: ['a'] },
    { key: 'B', text: 'y', authors: ['b'] },
    { key: 'C', text: 'o', authors: [] },
  ];
  const { gains, counts, fooled, top } = scoreBallot(ballot, { a: 'B', b: 'B', c: 'A', d: 'C', e: 'Z' }, 'c');
  assert.deepEqual(gains, { b: VOTE_POINTS, a: OWNER_POINTS });
  assert.equal(counts.B, 1, 'b für sich selbst zählt nicht');
  assert.deepEqual(fooled, ['d']);
  assert.deepEqual(top.sort(), ['A', 'B', 'C'].filter((k) => counts[k] === 1).sort());
  assert.ok(!Object.hasOwn(scoreBallot(ballot, { a: 'constructor' }, 'a').counts, 'constructor'));
});

test('Eingabe wird bereinigt und begrenzt', () => {
  assert.equal(cleanText('  ein   Hund '), 'ein Hund');
  assert.equal(cleanText('ab'), null);
  assert.equal(cleanText(42), null);
  assert.equal(cleanText('x'.repeat(200)).length, 90);
});

test('Figurenplan: jede Person gleich oft, nie zweimal direkt hintereinander', () => {
  for (let seed = 1; seed < 50; seed++) {
    const plan = planFigures(['a', 'b', 'c'], 2, makeRng(seed));
    assert.equal(plan.length, 6);
    for (const id of ['a', 'b', 'c']) assert.equal(plan.filter((x) => x === id).length, 2);
    for (let i = 1; i < plan.length; i++) assert.notEqual(plan[i], plan[i - 1]);
  }
});

test('Figur: deterministisch, im Rahmen, SVG mit eigener Filter-ID', () => {
  const s1 = makeShape(1234);
  assert.deepEqual(s1, makeShape(1234));
  for (const [x, y, r] of s1.circles) {
    assert.ok(x - r >= 20 && x + r <= 380 && y - r >= 20 && y + r <= 380);
  }
  const a = shapeSvg(1);
  const b = shapeSvg(1);
  assert.notEqual(a.match(/id="([^"]+)"/)[1], b.match(/id="([^"]+)"/)[1]);
});

test('Orakel-Sprüche: genug, eindeutig, kurz genug und im selben Ton', () => {
  assert.ok(ORACLE_TEXTS.length >= 120, `nur ${ORACLE_TEXTS.length}`);
  assert.equal(new Set(ORACLE_TEXTS).size, ORACLE_TEXTS.length);
  // jede Figur nur einmal – sonst erkennt man das Orakel an der Wiederholung
  const figure = (t) => t.split(' – ')[0].toLowerCase();
  assert.equal(new Set(ORACLE_TEXTS.map(figure)).size, ORACLE_TEXTS.length, 'Figur doppelt');
  for (const t of ORACLE_TEXTS) {
    // gleiche Länge wie Spieler-Eingaben (cleanText kürzt auf 90 Zeichen)
    assert.ok(t.length <= 90, t);
    assert.match(t, /^(Ein|Eine) \S.* – \S.*[.!?]$/, t);
    assert.ok(!/\s{2}|\u00c3/.test(t), t);
  }
});

test('Emoji-Deutungen werden nicht alle zusammengelegt', () => {
  const b = buildBallot({ a: '🐶🔥', b: '💸💸💸', c: 'Счастье' }, 'Ein Schiff', makeRng(2));
  assert.equal(b.length, 4);
  assert.ok(b.every((o) => o.authors.length <= 1));
});

test('Wer nur das Orakel wählen konnte, ist nicht „reingefallen“', () => {
  const ballot = buildBallot({ a: 'Ein Hund' }, 'Ein Schiff', makeRng(3));
  assert.equal(choicesFor(ballot, 'a').length, 1);
  const oracleKey = ballot.find((o) => !o.authors.length).key;
  const { fooled } = scoreBallot(ballot, { a: oracleKey, b: oracleKey }, 'b');
  assert.deepEqual(fooled, ['b']);
});

test('Spannungsmusik endet mit der Schreibrunde (auch wenn die Zeit abläuft)', async () => {
  const { run, players } = await import('./stub-game.mjs');
  const def = (await import('../web/games/blei/tv.js')).default;
  const calls = [];
  const g = run(def, players(3), { per: 1 }, { sound: { tension: (on) => calls.push(on) } });
  g.advance(3000);
  g.msg('p1', { action: 'answer', round: 0, value: 'Ein Hut voller Glück' }); // die anderen trödeln
  g.advance(82000);
  assert.equal(g.error, null);
  assert.equal(g.game.round.kind, 'vote');
  assert.deepEqual(calls, [true, false]);
  assert.equal(g.game.tense, false);
});
