import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanAnswer, stripArticle, normKey, startsWithLetter, autoCheck, cleanTexts, allFilled, buildBallot, choicesFor,
  cleanVote, judge, pickLetters, pickCategories, drumStrip, LETTERS, MAX_LEN, POINTS,
} from '../web/games/slk/logic.js';
import { CLASSIC, FUNNY } from '../web/games/slk/categories.js';
import { freshPool, markUsed, resetUsed } from '../web/core/used-store.js';
import { MIX_OPTIONS } from '../web/core/mix.js';
import { makeRng } from '../web/shared/util.js';

const vote = (votes, lol = null) => ({ votes, lol });

beforeEach(() => resetUsed());

test('Eingabe aufräumen: Leerraum, Steuerzeichen, Länge', () => {
  assert.equal(cleanAnswer('  Berlin   Mitte \n'), 'Berlin Mitte');
  assert.equal(cleanAnswer('a\u0000b\u200bc'), 'a b c');
  assert.equal(cleanAnswer(42), '');
  assert.equal(cleanAnswer(null), '');
  assert.equal(cleanAnswer('x'.repeat(80)).length, MAX_LEN);
  // Emojis werden nicht mitten im Zeichen abgeschnitten
  const e = cleanAnswer('😂'.repeat(50));
  assert.equal([...e].length, MAX_LEN);
  assert.ok(!e.includes('\ufffd'));
  // HTML bleibt Text – escapen macht die Anzeige
  assert.equal(cleanAnswer('<b>Bonn</b>'), '<b>Bonn</b>');
});

test('Artikel am Anfang werden ignoriert – aber nur, wenn noch etwas folgt', () => {
  assert.equal(stripArticle('Der Hund'), 'Hund');
  assert.equal(stripArticle('eine Ausrede'), 'Ausrede');
  assert.equal(stripArticle('DAS   Boot'), 'Boot');
  assert.equal(stripArticle('Die'), 'Die');
  assert.equal(stripArticle('Diesel'), 'Diesel');
  assert.equal(stripArticle('Einhorn'), 'Einhorn');
  assert.equal(normKey('Der Bär'), normKey('bär'));
  assert.equal(normKey('  BÄR!'), 'baer');
  assert.equal(normKey('Ein Bär'), normKey('der baer'));
  assert.notEqual(normKey('Bär'), normKey('Bären'));
  assert.equal(normKey(''), '');
  assert.equal(normKey('🎉🎉'), '#🎉🎉');
});

test('Anfangsbuchstabe: ohne Groß/Klein, Artikel, Umlaute zählen als Grundbuchstabe', () => {
  assert.equal(startsWithLetter('Bremen', 'B'), true);
  assert.equal(startsWithLetter('bremen', 'B'), true);
  assert.equal(startsWithLetter('Der Bus kam nicht', 'B'), true);
  assert.equal(startsWithLetter('Die Bahn', 'B'), true, 'Artikel zählt nicht');
  assert.equal(startsWithLetter('Die Bahn', 'D'), true, 'mit Artikel → Abstimmung entscheidet');
  assert.equal(startsWithLetter('Die', 'D'), true, 'nur ein Artikel → das Wort selbst');
  assert.equal(startsWithLetter('Ärger mit dem Chef', 'A'), true);
  assert.equal(startsWithLetter('Österreich', 'O'), true);
  assert.equal(startsWithLetter('Éclair', 'E'), true);
  assert.equal(startsWithLetter('"Bonn"', 'B'), true, 'Anführungszeichen stören nicht');
  assert.equal(startsWithLetter('Köln', 'B'), false);
  assert.equal(startsWithLetter('', 'B'), false);
  assert.equal(autoCheck('   ', 'B'), 'empty');
  assert.equal(autoCheck('Köln', 'B'), 'letter');
  assert.equal(autoCheck('Bonn', 'B'), null);
  // Nur ein Artikel ist keine Antwort (Review E S3), „Den Haag“ geht weiter zur Abstimmung
  assert.equal(autoCheck('Der', 'D'), 'article');
  assert.equal(autoCheck('die.', 'D'), 'article');
  assert.equal(autoCheck('Eine', 'E'), 'article');
  assert.equal(autoCheck('Den Haag', 'D'), null);
  assert.equal(autoCheck('Dera', 'D'), null);
});

test('Drei Antworten vom Handy prüfen', () => {
  assert.deepEqual(cleanTexts(['Bonn', ' Bär ', '']), ['Bonn', 'Bär', '']);
  assert.deepEqual(cleanTexts(['Bonn']), ['Bonn', '', ''], 'fehlende Felder = leer');
  assert.deepEqual(cleanTexts(['a', null, undefined]), ['a', '', '']);
  assert.equal(cleanTexts('Bonn'), null);
  assert.equal(cleanTexts(['a', 'b', 'c', 'd']), null);
  assert.equal(cleanTexts(['a', 5, 'c']), null);
  assert.equal(cleanTexts({ 0: 'a' }), null);
  assert.equal(allFilled(['a', 'b', 'c']), true);
  assert.equal(allFilled(['a', ' ', 'c']), false);
  assert.equal(allFilled(['a', 'b']), false);
});

test('Stimmzettel: automatisch ungültig, gleiche Antworten zusammengelegt', () => {
  const b = buildBallot({ a: 'Bremen', b: 'bremen', c: 'Köln', d: '', e: 'Der Berg' }, 'B');
  assert.deepEqual(b.invalid, { c: 'letter', d: 'empty' });
  assert.equal(b.items.length, 2);
  assert.deepEqual(b.items[0], { key: '0', norm: 'bremen', text: 'Bremen', authors: ['a', 'b'] });
  assert.deepEqual(b.items[1].authors, ['e']);
  assert.deepEqual(b.itemOf, { a: '0', b: '0', e: '1' });
  assert.deepEqual(choicesFor(b.items, 'a').map((it) => it.key), ['1']);
  assert.deepEqual(choicesFor(b.items, 'c').map((it) => it.key), ['0', '1']);
});

test('Stimmzettel vom Handy: nur fremde Einträge, nur boolesche Stimmen, 😂 nur in Party-Kategorien', () => {
  const { items } = buildBallot({ a: 'Bonn', b: 'Bad Tölz', c: 'Berlin' }, 'B');
  assert.deepEqual(cleanVote({ votes: { 0: false, 1: true, 2: 'ja', 9: true }, lol: '1' }, items, 'c', true), { votes: { 0: false, 1: true }, lol: '1' });
  assert.deepEqual(cleanVote({ votes: { 2: true }, lol: '2' }, items, 'c', true), { votes: {}, lol: null }, 'eigene Antwort');
  assert.deepEqual(cleanVote({ votes: {}, lol: '0' }, items, 'c', false), { votes: {}, lol: null }, 'klassisch: kein 😂');
  assert.deepEqual(cleanVote({ votes: { __proto__: true } }, items, 'c', true), { votes: {}, lol: null });
  assert.equal(cleanVote(null, items, 'c', true), null);
  assert.equal(cleanVote('0', items, 'c', true), null);
});

test('Punkte: einzigartig 10, doppelt 5, als Einziger gültig 20', () => {
  const b = buildBallot({ a: 'Bremen', b: 'Bremen', c: 'Bonn', d: 'Köln' }, 'B');
  const r = judge(b, {}, false);
  assert.deepEqual(r.gains, { a: POINTS.double, b: POINTS.double, c: POINTS.unique });
  assert.equal(r.solo, null);
  // nur eine gültige Antwort überhaupt
  const solo = judge(buildBallot({ a: 'Bremen', b: '', c: 'Köln' }, 'B'), {}, false);
  assert.deepEqual(solo.gains, { a: POINTS.solo });
  assert.equal(solo.solo, 'a');
  assert.equal(solo.items[0].kind, 'solo');
  // zwei mit derselben einzigen Antwort → doppelt, kein Solo-Bonus
  const twin = judge(buildBallot({ a: 'Bremen', b: 'bremen' }, 'B'), {}, false);
  assert.deepEqual(twin.gains, { a: 5, b: 5 });
  assert.equal(twin.solo, null);
  // niemand gültig
  assert.deepEqual(judge(buildBallot({ a: '', b: 'Köln' }, 'B'), {}, false).gains, {});
});

test('Mehrheit: mehr 👎 als 👍 → gilt nicht; Gleichstand und keine Stimmen → gilt', () => {
  const b = buildBallot({ a: 'Bremen', b: 'Bonn', c: 'Bielefeld', d: 'Berlin' }, 'B');
  const r = judge(b, {
    a: vote({ 1: false, 2: false, 3: true }),
    b: vote({ 0: true, 2: false, 3: true }),
    c: vote({ 0: true, 1: true }),
    d: vote({ 0: false, 1: false, 2: true }),
  }, false);
  const it = Object.fromEntries(r.items.map((x) => [x.text, x]));
  assert.equal(it.Bremen.valid, true); // 2 : 1
  assert.equal(it.Bonn.valid, false); // 1 : 2
  assert.equal(it.Bielefeld.valid, false); // 1 : 2
  assert.equal(it.Berlin.valid, true); // 2 : 0
  assert.deepEqual(it.Bonn.downs.sort(), ['a', 'd']);
  // nach Ablehnung von Bonn und Bielefeld bleiben Bremen und Berlin – beide einzigartig
  assert.deepEqual(r.gains, { a: 10, d: 10 });
  // Gleichstand
  const tie = judge(buildBallot({ a: 'Bremen', b: 'Bonn', c: 'Berlin' }, 'B'), { b: vote({ 0: false }), c: vote({ 0: true }) }, false);
  assert.equal(tie.items[0].valid, true);
});

test('Eigennamen mit Artikel („Den Haag“, „Die Ärzte“) gehen zur Abstimmung statt automatisch raus', () => {
  for (const t of ['Den Haag', 'Die Ärzte', 'Die Toten Hosen', 'Der Pate', 'Das Boot', 'Des Moines']) assert.equal(autoCheck(t, 'D'), null, t);
  assert.equal(autoCheck('Ein Fisch namens Wanda', 'E'), null);
  assert.equal(autoCheck('Der Bus', 'B'), null);
  assert.equal(autoCheck('Der Bus', 'K'), 'letter');
  assert.equal(autoCheck('Die Ärzte', 'A'), null);
  const b = buildBallot({ a: 'Den Haag', b: 'Dortmund' }, 'D');
  assert.deepEqual(b.invalid, {});
  assert.equal(b.items.length, 2);
});

test('Doppelantwort: Mitautor:innen zählen als stilles 👍 – eine Gegenstimme kippt sie nicht', () => {
  // A und B schreiben beide „Affe“, C „Aal“; C lehnt „Affe“ ab, A und B lassen „Aal“ gelten
  const b = buildBallot({ a: 'Affe', b: 'Affe', c: 'Aal' }, 'A');
  const r = judge(b, { c: vote({ 0: false }), a: vote({ 1: true }), b: vote({ 1: true }) }, false);
  assert.equal(r.items[0].valid, true);
  assert.equal(r.solo, null);
  assert.deepEqual(r.gains, { a: 5, b: 5, c: 10 });
  // Zwei Gegenstimmen gegen zwei Autor:innen (ohne 👍) kippen sie schon
  const b4 = buildBallot({ a: 'Affe', b: 'Affe', c: 'Aal', d: 'Ameise' }, 'A');
  const r4 = judge(b4, { c: vote({ 0: false }), d: vote({ 0: false }) }, false);
  assert.equal(r4.items[0].valid, false);
});

test('Zu zweit entscheidet die eine Gegenstimme – und aus einer gültigen wird Solo', () => {
  const b = buildBallot({ a: 'Bremen', b: 'Bonn' }, 'B');
  const r = judge(b, { a: vote({ 1: false }), b: vote({ 0: true }) }, false);
  assert.equal(r.items[1].valid, false);
  assert.deepEqual(r.gains, { a: POINTS.solo });
  // eigene Stimme über die eigene Antwort zählt nie
  const self = judge(b, { a: vote({ 0: false, 1: true }), b: vote({ 1: false, 0: true }) }, false);
  assert.deepEqual(self.gains, { a: 10, b: 10 });
});

test('😂: +5 an die Autor:innen der witzigsten fremden Antwort, nur in Party-Kategorien', () => {
  const b = buildBallot({ a: 'Bus verpasst', b: 'Bett zu bequem', c: 'Bett zu bequem', d: 'Bahnstreik' }, 'B');
  const votes = { a: vote({}, '1'), b: vote({}, '0'), d: vote({}, '1'), c: vote({}, '1') };
  const r = judge(b, votes, true);
  // „Bett zu bequem“ (b, c): doppelt 5 + 2× 😂 (a, d – c's eigene zählt nicht) = 15 je
  assert.deepEqual(r.gains, { a: 15, b: 15, c: 15, d: 10 });
  assert.deepEqual(r.items[1].lols.sort(), ['a', 'd']);
  assert.deepEqual(judge(b, votes, false).gains, { a: 10, b: 5, c: 5, d: 10 }, 'klassisch: 😂 zählt nicht');
  // 😂 gibt es auch für eine abgelehnte Antwort (witzig, aber falsch)
  const no = judge(buildBallot({ a: 'Blödsinn', b: 'Bahn' }, 'B'), { b: vote({ 0: false }, '0') }, true);
  assert.equal(no.items[0].valid, false);
  assert.deepEqual(no.gains, { a: 5, b: 20 });
});

test('Wertung ist robust gegen Unsinn im Stimmzettel', () => {
  const b = buildBallot({ a: 'Bremen', b: 'Bonn' }, 'B');
  assert.doesNotThrow(() => judge(b, { a: null, b: vote({ x: true, 0: 'ja' }, 'zz'), z: vote({ 1: false }) }, true));
  const r = judge(b, { a: null, b: vote({ x: true, 0: 'ja' }, 'zz') }, true);
  assert.deepEqual(r.gains, { a: 10, b: 10 });
});

test('Buchstaben: keine seltenen, keine Umlaute, keine Wiederholung', () => {
  for (const l of ['Q', 'X', 'Y', 'C', 'Ä', 'Ö', 'Ü']) assert.ok(!LETTERS.includes(l), l);
  const rng = makeRng(7);
  const ls = pickLetters(5, rng);
  assert.equal(ls.length, 5);
  assert.equal(new Set(ls).size, 5);
  assert.equal(new Set(pickLetters(LETTERS.length, rng)).size, LETTERS.length);
  const strip = drumStrip('M', 18, rng);
  assert.equal(strip.length, 18);
  assert.equal(strip.at(-1), 'M');
  assert.ok(!strip.slice(0, -1).includes('M'));
  for (let i = 1; i < strip.length; i++) assert.notEqual(strip[i], strip[i - 1]);
});

test('Kategorien je Runde: eine klassische, zwei Party, nichts doppelt', () => {
  const rounds = pickCategories(5, CLASSIC, FUNNY, makeRng(3));
  assert.equal(rounds.length, 5);
  const all = rounds.flat().map((c) => c.label);
  assert.equal(new Set(all).size, 15);
  for (const r of rounds) {
    assert.equal(r.filter((c) => !c.funny).length, 1);
    assert.ok(CLASSIC.includes(r.find((c) => !c.funny).label));
    for (const c of r.filter((x) => x.funny)) assert.ok(FUNNY.includes(c.label));
  }
  // die klassische steht nicht immer vorn
  const firsts = new Set(Array.from({ length: 30 }, (_, i) => pickCategories(1, CLASSIC, FUNNY, makeRng(i))[0].findIndex((c) => !c.funny)));
  assert.ok(firsts.size > 1);
});

test('Kategorien: genug, kurz genug, eindeutig', () => {
  assert.ok(CLASSIC.length >= 30, `nur ${CLASSIC.length} klassische`);
  assert.ok(FUNNY.length >= 90, `nur ${FUNNY.length} lustige`);
  const seen = new Set();
  for (const c of [...CLASSIC, ...FUNNY]) {
    assert.equal(c, c.trim());
    assert.ok(c.length >= 3 && c.length <= 42, `Länge: ${c}`);
    const k = c.toLowerCase();
    assert.ok(!seen.has(k), `doppelt: ${c}`);
    seen.add(k);
  }
});

test('Keine Wiederholung über Partien: used-store liefert erst Ungespieltes', () => {
  const first = freshPool('slk', FUNNY, (s) => s, 6).slice(0, 6);
  markUsed('slk', first);
  const next = freshPool('slk', FUNNY, (s) => s, 6);
  assert.equal(next.length, FUNNY.length - 6);
  for (const c of first) assert.ok(!next.includes(c));
  // Klassische und lustige teilen sich den Speicher, stören sich aber nicht
  assert.equal(freshPool('slk', CLASSIC, (s) => s, 3).length, CLASSIC.length);
});

test('Party-Mix: kurze Fassung', () => {
  assert.deepEqual(MIX_OPTIONS.slk, { rounds: 2, time: 45 });
});
