import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBallot, choicesFor, scoreBallot, cleanText, planFigures, duoHasTarget, OWNER_POINTS, VOTE_POINTS, MATCH_POINTS, DUO_ORACLES } from '../web/games/blei/logic.js';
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

// ---- Zu zweit: „Welche ist echt?“ ----

test('Stimmzettel zu zweit: zwei Orakel-Deutungen, doppelte nur einmal', () => {
  const b = buildBallot({ a: 'Ein Hund', b: 'Ein Drache' }, ['Ein Schiff', 'Ein Kleeblatt'], makeRng(2));
  assert.equal(b.length, 4);
  assert.equal(b.filter((o) => !o.authors.length).length, DUO_ORACLES);
  assert.equal(choicesFor(b, 'a').length, 3, 'drei zur Wahl: Mitspieler + zwei Orakel');
  assert.ok(duoHasTarget(b, 'a'));
  // Orakel gleich einer Deutung oder gleich untereinander → nur einmal
  assert.equal(buildBallot({ a: 'Ein Hund', b: 'Ein Drache' }, ['ein hund', 'Ein Schiff']).length, 3);
  assert.equal(buildBallot({ a: 'Ein Hund' }, ['Ein Schiff', 'ein Schiff!']).length, 2);
  // Mitspieler hat nichts gedeutet → für a nichts zu finden
  assert.equal(duoHasTarget(buildBallot({ a: 'Ein Hund' }, ['Ein Schiff', 'Ein Kleeblatt']), 'a'), false);
});

const DUO = [
  { key: 'A', text: 'x', authors: ['a'] },
  { key: 'B', text: 'y', authors: ['b'] },
  { key: 'C', text: 'o1', authors: [] },
  { key: 'D', text: 'o2', authors: [] },
];

test('Wertung zu zweit: gefunden → Punkte für den Suchenden, reingefallen → Punkte für den Getarnten', () => {
  // Figur von a. Beide finden: a (Besitzer) +3, b +2 – keiner schenkt dem anderen etwas
  let r = scoreBallot(DUO, { a: 'B', b: 'A' }, 'a', { duo: true });
  assert.deepEqual(r.gains, { a: OWNER_POINTS, b: VOTE_POINTS });
  assert.deepEqual(r.found.sort(), ['a', 'b']);
  assert.deepEqual(r.match, [], 'kein Volltreffer zu zweit');
  // Besitzer findet, b fällt aufs Orakel rein: a +3 (gefunden) +2 (getarnt)
  r = scoreBallot(DUO, { a: 'B', b: 'C' }, 'a', { duo: true });
  assert.deepEqual(r.gains, { a: OWNER_POINTS + VOTE_POINTS });
  assert.deepEqual(r.fooled, ['b']);
  assert.equal(r.optionPts.A, VOTE_POINTS, 'Tarn-Punkte an der versteckten Deutung');
  // Besitzer fällt rein, b findet: b +3 (getarnt, Königsstimme) +2 (gefunden)
  r = scoreBallot(DUO, { a: 'D', b: 'A' }, 'a', { duo: true });
  assert.deepEqual(r.gains, { b: OWNER_POINTS + VOTE_POINTS });
  // Beide reingefallen: jeder bekommt die Stimme des anderen
  r = scoreBallot(DUO, { a: 'C', b: 'D' }, 'a', { duo: true });
  assert.deepEqual(r.gains, { b: OWNER_POINTS, a: VOTE_POINTS });
  // Eigene Deutung bleibt ungültig
  assert.deepEqual(scoreBallot(DUO, { a: 'A' }, 'a', { duo: true }).gains, {});
});

test('Wertung ab drei bleibt wie bisher (ohne duo)', () => {
  const r = scoreBallot(BAL, { d: 'A', b: 'A', c: 'A', a: 'B' }, 'd');
  assert.deepEqual(r.found, []);
  assert.deepEqual(r.gains, { a: OWNER_POINTS + 2 * VOTE_POINTS, b: VOTE_POINTS + MATCH_POINTS, c: MATCH_POINTS });
});

/** Partie zu zweit bis zur ersten Abstimmung (beide deuten). */
async function duoVote(texts = { p1: 'Deutung von Anna', p2: 'Deutung von Ben' }) {
  const { run, players } = await import('./stub-game.mjs');
  const def = (await import('../web/games/blei/tv.js')).default;
  const g = run(def, players(2), { per: 1 });
  g.advance(3000);
  for (const [id, t] of Object.entries(texts)) g.msg(id, { action: 'answer', round: g.game.index, value: t });
  g.advance(texts.p1 && texts.p2 ? 6000 : 84000);
  assert.equal(g.game.round.kind, 'vote');
  return g;
}

test('Zu zweit am TV: drei zur Wahl, „Welche ist von …?“, Punkte und Handy-Zeilen', async () => {
  const g = await duoVote();
  const game = g.game;
  assert.equal(game.phase, 'answer');
  const ballot = game.round.fig.ballot;
  assert.equal(ballot.length, 4);
  const owner = game.round.fig.owner;
  const mate = owner === 'p1' ? 'p2' : 'p1';
  const view = g.sent.filter(([to, d]) => to === mate && d.view === 'kit.choice').at(-1)[1];
  assert.equal(view.choices.length, 3);
  assert.match(view.prompt, /Welche Deutung ist von (Anna|Ben)\? Zwei sind vom Orakel/);
  const of = (id) => ballot.find((b) => b.authors.includes(id)).key;
  const oracle = ballot.find((b) => !b.authors.length).key;
  g.msg(owner, { action: 'answer', round: game.index, value: of(mate) }); // Besitzer findet
  g.msg(mate, { action: 'answer', round: game.index, value: oracle }); // Mitspieler fällt rein
  g.advance(2000);
  assert.equal(game.phase, 'reveal');
  assert.deepEqual(game.result.gains, { [owner]: OWNER_POINTS + VOTE_POINTS });
  const flat = (n) => (Array.isArray(n) ? n.map((x) => (typeof x === 'string' ? x : x.name)).join('') : n);
  const own = game.result.lines[owner].notes.map(flat);
  assert.ok(own.some((t) => t.startsWith(`Richtig erkannt – +${OWNER_POINTS}`)));
  assert.ok(own.some((t) => t.includes(`gut getarnt (+${VOTE_POINTS})`)));
  assert.ok(game.result.lines[mate].notes.map(flat).some((t) => t.startsWith('Das war das Orakel – reingefallen!')));
  assert.ok(!/Volltreffer/.test(game.result.html));
  assert.match(game.result.html, /hat’s durchschaut!/);
  assert.match(game.result.html, new RegExp(`data-gain-for="${owner}" data-gain-pts="${OWNER_POINTS}"`), '+3 am Pin des Finders');
  assert.equal(g.error, null);
});

test('Zu zweit: wer nichts zu finden hat (Mitspieler hat nicht gedeutet), ist automatisch fertig und bekommt die Fundpunkte', async () => {
  const g = await duoVote({ p1: 'Nur Anna deutet' });
  const game = g.game;
  assert.equal(game.round.fig.ballot.length, 3, 'eine Deutung + zwei Orakel');
  assert.ok(game.answers.p1?.auto, 'Anna: nichts zu finden');
  assert.ok(!game.answers.p2, 'Ben sucht Annas Deutung');
  g.msg('p2', { action: 'answer', round: game.index, value: game.round.fig.ballot.find((b) => b.authors.includes('p1')).key });
  g.advance(2000);
  assert.equal(game.phase, 'reveal');
  const pts = (id) => (game.round.fig.owner === id ? OWNER_POINTS : VOTE_POINTS);
  assert.deepEqual(game.result.gains, { p2: pts('p2'), p1: pts('p1') }, 'Ben findet, Anna bekommt ihre Fundpunkte geschenkt');
  assert.match(game.result.html, /Ben<\/b> hat nichts gedeutet – Punkte für <b data-gain-for="p1"/);
  const flat = (n) => (Array.isArray(n) ? n.map((x) => (typeof x === 'string' ? x : x.name)).join('') : n);
  assert.ok(game.result.lines.p1.notes.map(flat).some((t) => t.startsWith(`Ben hat nichts gedeutet – die Punkte gehen an dich (+${pts('p1')})`)));
  assert.ok(game.result.lines.p2.notes.map(flat).some((t) => t.includes('Du hast nichts gedeutet – Anna bekommt die Punkte geschenkt')));
  assert.equal(g.error, null);
});

test('Zu zweit: wer nicht abstimmt, zählt wie reingefallen – die Punkte gehen ans Gegenüber', async () => {
  const g = await duoVote();
  const game = g.game;
  const owner = game.round.fig.owner;
  const mate = owner === 'p1' ? 'p2' : 'p1';
  const of = (id) => game.round.fig.ballot.find((b) => b.authors.includes(id)).key;
  g.msg(owner, { action: 'answer', round: game.index, value: of(mate) }); // Besitzer findet
  g.advance(40_000); // Mitspieler lässt die Zeit ablaufen
  assert.equal(game.phase, 'reveal');
  assert.deepEqual(game.result.gains, { [owner]: OWNER_POINTS + VOTE_POINTS }, 'vorher nur +3: Nicht-Abstimmen schenkte nichts');
  assert.match(game.result.html, /hat nicht abgestimmt – zählt wie reingefallen/);
  const flat = (n) => (Array.isArray(n) ? n.map((x) => (typeof x === 'string' ? x : x.name)).join('') : n);
  assert.ok(game.result.lines[mate].notes.map(flat).some((t) => t.startsWith('Du hast nicht abgestimmt – das zählt wie reingefallen')));
  assert.ok(game.result.lines[owner].notes.map(flat).some((t) => t.includes(`hat nicht abgestimmt – die Punkte gehen an dich (+${VOTE_POINTS})`)));
  assert.deepEqual(game.fooled, {}, '„Orakelgläubig“ nur für echtes Reinfallen');
  assert.equal(g.error, null);
});

test('Wertung zu zweit: fehlende Stimmen – nicht abgestimmt, nichts zu finden, gleiche Texte, nicht da', () => {
  const pair = ['a', 'b'];
  // b stimmt nicht ab → zählt wie reingefallen: a bekommt bs Stimme (2)
  let r = scoreBallot(DUO, { a: 'B' }, 'a', { duo: true, pair });
  assert.deepEqual(r.gains, { a: OWNER_POINTS + VOTE_POINTS });
  assert.deepEqual(r.missed, ['b']);
  assert.deepEqual(r.fooled, []);
  assert.equal(r.optionPts.A, VOTE_POINTS);
  // Besitzer stimmt nicht ab → b bekommt 3
  r = scoreBallot(DUO, { b: 'A' }, 'a', { duo: true, pair });
  assert.deepEqual(r.gains, { b: VOTE_POINTS + OWNER_POINTS });
  // b ist nicht da (getrennt, setzt aus) → bekommt und verschenkt nichts
  r = scoreBallot(DUO, { a: 'B' }, 'a', { duo: true, pair, absent: ['b'] });
  assert.deepEqual(r.gains, { a: OWNER_POINTS });
  assert.deepEqual(r.missed, []);
  // b hat nichts geschrieben → a hat nichts zu finden und bekommt die Fundpunkte; b sucht weiter
  const onlyA = DUO.filter((o) => o.key !== 'B');
  r = scoreBallot(onlyA, { b: 'C' }, 'a', { duo: true, pair });
  assert.deepEqual(r.gifted, ['a']);
  assert.deepEqual(r.gains, { a: OWNER_POINTS + VOTE_POINTS }, 'a: 3 geschenkt + 2 getarnt');
  // gleiche Texte → beide nichts zu finden, keine Punkte
  const same = [{ key: 'A', text: 'x', authors: ['a', 'b'] }, { key: 'C', text: 'o1', authors: [] }, { key: 'D', text: 'o2', authors: [] }];
  r = scoreBallot(same, {}, 'a', { duo: true, pair });
  assert.deepEqual(r.gains, {});
  assert.deepEqual([...r.missed, ...r.gifted], []);
  // ohne pair (alte Aufrufer) wie bisher: fehlende Stimmen zählen nicht
  assert.deepEqual(scoreBallot(DUO, { a: 'B' }, 'a', { duo: true }).gains, { a: OWNER_POINTS });
});

test('Zu zweit rechnet sich nur Ehrlichkeit: Schreiben und Tippen schlagen Nicht-Schreiben und Nicht-Abstimmen', () => {
  // Erwarteter Abstand (eigene minus fremde Punkte) für Spieler a bei Figur von a (P = 3) bzw. b (P = 2):
  // Tipp mit Trefferchance p bringt p × P für mich, (1 − p) × P fürs Gegenüber.
  const pair = ['a', 'b'];
  const expected = (ballot, myVote, mateVote, owner) => {
    // myVote/mateVote: Liste [{key, w}] (Wahrscheinlichkeiten) oder null (nicht abgestimmt)
    let diff = 0;
    for (const m of myVote ?? [{ key: null, w: 1 }]) {
      for (const o of mateVote ?? [{ key: null, w: 1 }]) {
        const votes = {};
        if (m.key) votes.a = m.key;
        if (o.key) votes.b = o.key;
        const g = scoreBallot(ballot, votes, owner, { duo: true, pair }).gains;
        diff += m.w * o.w * ((g.a ?? 0) - (g.b ?? 0));
      }
    }
    return diff;
  };
  const noA = DUO.filter((o) => o.key !== 'A'); // a schreibt nichts
  for (const p of [1 / 3, 0.5, 0.8]) {
    const guessFor = (target, oracle) => [{ key: target, w: p }, { key: oracle, w: 1 - p }];
    for (const owner of ['a', 'b']) {
      const honest = expected(DUO, guessFor('B', 'C'), guessFor('A', 'C'), owner);
      const noVote = expected(DUO, null, guessFor('A', 'C'), owner);
      const noWrite = expected(noA, guessFor('B', 'C'), null, owner); // b hat dann nichts zu finden
      const both = expected(noA, null, null, owner);
      const tag = `p=${p.toFixed(2)} Besitzer ${owner}`;
      assert.ok(honest >= noVote + 1e-9, `${tag}: abstimmen ${honest} < nicht abstimmen ${noVote}`);
      assert.ok(honest >= noWrite - 1e-9, `${tag}: schreiben ${honest} < nicht schreiben ${noWrite}`);
      assert.ok(honest > both, `${tag}: ehrlich ${honest} ≤ gar nichts ${both}`);
    }
  }
});

test('Ab drei: weiter ein Orakel und „trifft’s?“-Abstimmung', async () => {
  const { run, players } = await import('./stub-game.mjs');
  const def = (await import('../web/games/blei/tv.js')).default;
  const g = run(def, players(3), { per: 1 });
  g.advance(3000);
  for (const p of g.game.players) g.msg(p.id, { action: 'answer', round: g.game.index, value: `Deutung von ${p.name}` });
  g.advance(6000);
  assert.equal(g.game.round.fig.ballot.filter((b) => !b.authors.length).length, 1);
  const view = g.sent.filter(([, d]) => d.view === 'kit.choice').at(-1)[1];
  assert.match(view.prompt, /passt am besten/);
  assert.equal(g.error, null);
});

test('Aus drei Aktiven werden zwei: diese Figur wird zu zweit gewertet („Welche ist echt?“), danach wieder ab drei', async () => {
  const { run, players } = await import('./stub-game.mjs');
  const def = (await import('../web/games/blei/tv.js')).default;
  const online = new Set(['p1', 'p2', 'p3']);
  const g = run(def, players(3), { per: 1 }, { connected: (id) => online.has(id) });
  const game = g.game;
  g.advance(3000);
  assert.equal(game.round.kind, 'write');
  for (const p of game.players) g.msg(p.id, { action: 'answer', round: game.index, value: `Deutung von ${p.name}` });
  g.advance(6000);
  assert.equal(game.round.fig.duo, false, 'erste Figur zu dritt');
  assert.equal(game.round.fig.ballot.filter((b) => !b.authors.length).length, 1);
  g.advance(40_000); // Abstimmung läuft ab
  g.advance(15_000); // Auflösung → nächste Figur
  assert.equal(game.round.kind, 'write');
  // Cem setzt aus, Anna und Ben deuten
  online.delete('p3');
  game.onPlayerLeft('p3');
  g.msg('p1', { action: 'answer', round: game.index, value: 'Anna sieht einen Hund' });
  g.msg('p2', { action: 'answer', round: game.index, value: 'Ben sieht einen Drachen' });
  g.advance(6000);
  const fig = game.round.fig;
  assert.equal(game.round.kind, 'vote');
  assert.equal(fig.duo, true);
  assert.deepEqual([...fig.pair].sort(), ['p1', 'p2']);
  assert.equal(fig.ballot.length, 4, 'zwei Deutungen + zwei Orakel');
  assert.ok(game.answers.p3?.auto, 'Cem stimmt bei dieser Figur nicht mit');
  const view = g.sent.filter(([to, d]) => to === 'p1' && d.view === 'kit.choice').at(-1)[1];
  assert.match(view.prompt, /Welche Deutung ist von Ben\?/);
  const of = (id) => fig.ballot.find((b) => b.authors.includes(id)).key;
  g.msg('p1', { action: 'answer', round: game.index, value: of('p2') });
  g.msg('p2', { action: 'answer', round: game.index, value: fig.ballot.find((b) => !b.authors.length).key });
  g.advance(2000);
  assert.equal(game.phase, 'reveal');
  const p1pts = fig.owner === 'p1' ? OWNER_POINTS : VOTE_POINTS;
  const p2pts = fig.owner === 'p2' ? OWNER_POINTS : VOTE_POINTS;
  assert.deepEqual(game.result.gains, { p1: p1pts + p2pts }, 'Anna findet und ist gut getarnt');
  assert.match(game.result.html, /hat’s durchschaut!/);
  assert.equal(g.error, null);
});

test('Regelkarte: zu zweit eigene Regeln (Tarnen, nicht abgestimmt = reingefallen), ab drei die allgemeinen', async () => {
  const def = (await import('../web/games/blei/tv.js')).default;
  const { howtoOf, rulesLines } = await import('../web/games/kit/howto.js');
  assert.deepEqual(howtoOf(def, 3), howtoOf(def, 4));
  const duo = rulesLines(howtoOf(def, 2));
  assert.ok(duo.some((r) => /fürs Orakel hält/.test(r)));
  assert.ok(duo.some((r) => /Nicht abgestimmt zählt wie reingefallen/.test(r)));
  assert.ok(!duo.some((r) => /\+1/.test(r)), 'kein Volltreffer zu zweit');
  assert.ok(!rulesLines(howtoOf(def, 3)).some((r) => /Nicht abgestimmt|Welche ist echt\?.*tippst/.test(r)), 'ab drei kein Duo-Ballast');
});
