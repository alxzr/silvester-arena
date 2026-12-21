import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBallot, choicesFor, scoreBallot, cleanText, planFigures, OWNER_POINTS, VOTE_POINTS, MATCH_POINTS } from '../web/games/blei/logic.js';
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

const BAL = [
  { key: 'A', text: 'x', authors: ['a'] },
  { key: 'B', text: 'y', authors: ['b'] },
  { key: 'C', text: 'z', authors: ['c'] },
  { key: 'D', text: 'o', authors: [] },
];

test('Volltreffer: +1 für alle, die wie der Besitzer wählen – er selbst nicht (4 Spieler)', () => {
  // Besitzer d wählt A (Autorin a); b und c wählen auch A → je +1; a bekommt 3 + 2 + 2
  const r = scoreBallot(BAL, { d: 'A', b: 'A', c: 'A', a: 'B' }, 'd');
  assert.deepEqual(r.match.sort(), ['b', 'c']);
  assert.equal(r.ownerKey, 'A');
  assert.deepEqual(r.gains, { a: OWNER_POINTS + 2 * VOTE_POINTS, b: VOTE_POINTS + MATCH_POINTS, c: MATCH_POINTS });
  assert.equal(r.optionPts.A, OWNER_POINTS + 2 * VOTE_POINTS, 'Stimmpunkte der Deutung ohne Volltreffer');
  assert.equal(r.optionPts.B, VOTE_POINTS);
  assert.ok(!('d' in r.gains), 'Besitzer bekommt keinen Volltreffer');
});

test('Volltreffer: eigene Deutung bleibt tabu, Orakel zählt, ohne Besitzer-Stimme keiner (3 Spieler)', () => {
  const ballot = BAL.filter((o) => o.key !== 'C');
  // Besitzer c wählt a's Deutung – a kann sie nicht wählen, bekommt aber die Königsstimme; b trifft
  const r = scoreBallot(ballot, { c: 'A', a: 'A', b: 'A' }, 'c');
  assert.deepEqual(r.match, ['b']);
  assert.deepEqual(r.gains, { a: OWNER_POINTS + VOTE_POINTS, b: MATCH_POINTS });
  // Besitzer fällt aufs Orakel rein, b auch → Volltreffer für b, Orakel-Stimmen bringen sonst nichts
  const o = scoreBallot(ballot, { c: 'D', b: 'D', a: 'B' }, 'c');
  assert.deepEqual(o.match, ['b']);
  assert.deepEqual(o.gains, { b: VOTE_POINTS + MATCH_POINTS });
  assert.deepEqual(o.fooled.sort(), ['b', 'c']);
  // Besitzer stimmt nicht (oder ungültig) → kein Volltreffer
  assert.deepEqual(scoreBallot(ballot, { a: 'B', b: 'A' }, 'c').match, []);
  assert.deepEqual(scoreBallot(ballot, { c: 'Z', a: 'B', b: 'B' }, 'c').match, []);
  assert.equal(scoreBallot(ballot, { c: 'Z' }, 'c').ownerKey, null);
});

test('Volltreffer zu zweit: wer wie der Besitzer das Orakel wählt, trifft; die eigene Deutung nie', () => {
  const ballot = [{ key: 'A', text: 'x', authors: ['a'] }, { key: 'B', text: 'y', authors: ['b'] }, { key: 'C', text: 'o', authors: [] }];
  // Besitzer a: kann nur B oder Orakel wählen; b kann nur A oder Orakel – gleiche Wahl geht nur übers Orakel
  assert.deepEqual(scoreBallot(ballot, { a: 'C', b: 'C' }, 'a').match, ['b']);
  assert.deepEqual(scoreBallot(ballot, { a: 'C', b: 'C' }, 'a').gains, { b: MATCH_POINTS });
  assert.deepEqual(scoreBallot(ballot, { a: 'B', b: 'A' }, 'a').gains, { b: OWNER_POINTS, a: VOTE_POINTS });
  // b stimmt für sich selbst (ungültig) → zählt nicht, auch nicht als Treffer
  assert.deepEqual(scoreBallot(ballot, { a: 'B', b: 'B' }, 'a').gains, { b: OWNER_POINTS });
  assert.deepEqual(scoreBallot(ballot, { a: 'B', b: 'B' }, 'a').match, []);
  // zusammengelegte Deutung: Mitautoren können sie nicht wählen
  const merged = [{ key: 'A', text: 'x', authors: ['a', 'b'] }, { key: 'B', text: 'o', authors: [] }];
  assert.deepEqual(scoreBallot(merged, { c: 'A', a: 'A', b: 'A' }, 'c').match, []);
});

test('Auflösung: Volltreffer-Zeile am Handy und „+1“ am Pin des TV', async () => {
  const { run, players } = await import('./stub-game.mjs');
  const def = (await import('../web/games/blei/tv.js')).default;
  const g = run(def, players(3), { per: 1 });
  const game = g.game;
  g.advance(3000);
  const owner = game.round.fig.owner;
  const others = game.players.map((p) => p.id).filter((id) => id !== owner);
  for (const p of game.players) g.msg(p.id, { action: 'answer', round: game.index, value: `Deutung von ${p.name}` });
  g.advance(6000);
  assert.equal(game.round.kind, 'vote');
  assert.equal(game.phase, 'answer');
  const ballot = game.round.fig.ballot;
  const target = ballot.find((b) => b.authors.includes(others[0])).key;
  const own = ballot.find((b) => b.authors.includes(others[1])).key;
  g.msg(owner, { action: 'answer', round: game.index, value: target });
  g.msg(others[1], { action: 'answer', round: game.index, value: target });
  g.msg(others[0], { action: 'answer', round: game.index, value: own });
  g.advance(2000);
  assert.equal(game.phase, 'reveal');
  const res = game.result;
  assert.equal(res.gains[others[1]], MATCH_POINTS + VOTE_POINTS, 'Treffer + Stimme für eigene Deutung');
  assert.match(res.html, new RegExp(`data-gain-for="${others[1]}" data-gain-pts="${MATCH_POINTS}"`));
  const flat = (n) => (Array.isArray(n) ? n.map((x) => (typeof x === 'string' ? x : x.name)).join('') : n);
  assert.ok(res.lines[others[1]].notes.map(flat).some((t) => t.startsWith('Volltreffer')));
  // others[0]: der Besitzer wählte ihre Deutung – die konnte sie selbst nicht wählen, also kein „kein Volltreffer“
  assert.ok(!res.lines[others[0]].notes.map(flat).some((t) => /Volltreffer|anders gewählt/.test(t)));
  assert.ok(res.lines[others[0]].notes.map(flat).some((t) => t.includes('– mit Königsstimme')));
  assert.match(res.html, /Volltreffer – wie /);
  assert.ok(!res.lines[owner].notes.map(flat).some((t) => /Volltreffer|anders gewählt/.test(t)));
  assert.equal(g.error, null);
});

test('Auflösung: „anders gewählt – kein Volltreffer“ nur, wenn ein Treffer möglich war', async () => {
  const { run, players } = await import('./stub-game.mjs');
  const def = (await import('../web/games/blei/tv.js')).default;
  const g = run(def, players(3), { per: 1 });
  const game = g.game;
  g.advance(3000);
  const owner = game.round.fig.owner;
  const others = game.players.map((p) => p.id).filter((id) => id !== owner);
  for (const p of game.players) g.msg(p.id, { action: 'answer', round: game.index, value: `Deutung von ${p.name}` });
  g.advance(6000);
  const ballot = game.round.fig.ballot;
  const of = (id) => ballot.find((b) => b.authors.includes(id)).key;
  const oracle = ballot.find((b) => !b.authors.length).key;
  g.msg(owner, { action: 'answer', round: game.index, value: oracle });
  g.msg(others[0], { action: 'answer', round: game.index, value: of(others[1]) });
  g.msg(others[1], { action: 'answer', round: game.index, value: of(others[0]) });
  g.advance(2000);
  const flat = (n) => (Array.isArray(n) ? n.map((x) => (typeof x === 'string' ? x : x.name)).join('') : n);
  for (const id of others) assert.ok(game.result.lines[id].notes.map(flat).some((t) => t.includes('anders gewählt – kein Volltreffer')));
  assert.equal(g.error, null);
});
