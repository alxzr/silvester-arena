// Andenken: Sammeln (Bleigießen, Stadt-Land-Knall, Bilder), Grenzen, Speicher, Seiten und Drossel.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  KeepsakeBook, bleiQuotes, slkQuotes, cleanQuote, quoteText, quoteContext, joinNames, makeLimiter,
  MAX_QUOTES, MAX_PICS, MAX_PIC_CHARS, MAX_TEXT, PICS_PER_PAGE, QUOTES_PER_PAGE,
} from '../web/core/keepsakes.js';
import { buildBallot, scoreBallot, quoteKeys } from '../web/games/blei/logic.js';
import { buildBallot as slkBallot, judge } from '../web/games/slk/logic.js';

const NAMES = { a: 'Anna', b: 'Ben', c: 'Cleo', d: 'Dora' };
const nameOf = (id) => NAMES[id];
const pic = (n = 0) => ({ image: `data:image/jpeg;base64,${'A'.repeat(20 + n)}`, word: `Bild ${n}`, name: 'Anna' });
const memory = () => {
  const box = { data: null, saves: 0 };
  return { box, io: { load: () => box.data && JSON.parse(box.data), save: (d) => { box.saves++; box.data = d ? JSON.stringify(d) : null; } } };
};

test('Bleigießen: nur die Deutung mit den meisten Stimmen, mit Autor und Figur-Besitzer', () => {
  const ballot = buildBallot({ a: 'Ein Dackel auf Diät', b: 'Eine Gans im Urlaub', c: 'Ein Hirsch beim Yoga' }, 'Das Orakel sagt: Glück');
  const gans = ballot.find((x) => x.text.includes('Gans')).key;
  const dackel = ballot.find((x) => x.text.includes('Dackel')).key;
  const { top } = scoreBallot(ballot, { a: gans, c: gans, b: dackel }, 'c');
  const quotes = bleiQuotes(ballot, top, 'Cleo', nameOf);
  assert.equal(quotes.length, 1);
  assert.deepEqual({ ...quotes[0], id: undefined }, { id: undefined, game: 'blei', text: 'Eine Gans im Urlaub', by: 'Ben', about: 'Cleo' });
  assert.equal(quoteContext(quotes[0]), 'Deutung für Cleos Figur');
  assert.equal(quoteText(quotes[0]), '„Eine Gans im Urlaub“ – Ben, Deutung für Cleos Figur (Bleigießen)');
});

test('Bleigießen: Orakel gewinnt → kein Spruch; Gleichstand → beide; gleiche Deutung → beide Autoren', () => {
  const ballot = [
    { key: 'A', text: 'Orakeltext', authors: [] },
    { key: 'B', text: 'Ein Kaktus mit Hut', authors: ['a', 'b'] },
    { key: 'C', text: 'Ein Schwan', authors: ['c'] },
  ];
  assert.deepEqual(bleiQuotes(ballot, ['A'], 'Dora', nameOf), []);
  const both = bleiQuotes(ballot, ['A', 'B', 'C'], 'Klaus', nameOf);
  assert.deepEqual(both.map((q) => q.by), ['Anna & Ben', 'Cleo']);
  assert.equal(quoteContext(both[0]), 'Deutung für Klaus’ Figur');
  assert.deepEqual(bleiQuotes(ballot, [], 'Dora', nameOf), []);
});

test('Bleigießen zu zweit: jede Spieler-Deutung mit echter Gegenstimme, nie das Orakel; ab drei wie gehabt', () => {
  const ballot = [
    { key: 'A', text: 'Orakel eins', authors: [] },
    { key: 'B', text: 'Ein Dackel auf Diät', authors: ['a'] },
    { key: 'C', text: 'Orakel zwei', authors: [] },
    { key: 'D', text: 'Eine Gans im Urlaub', authors: ['b'] },
  ];
  // a findet Bens Deutung, b fällt aufs Orakel rein → beide Spieler-Deutungen, keins der Orakel
  const s1 = scoreBallot(ballot, { a: 'D', b: 'A' }, 'a', { duo: true });
  assert.deepEqual(bleiQuotes(ballot, quoteKeys(ballot, s1, true), 'Anna', nameOf).map((q) => [q.text, q.by]),
    [['Ein Dackel auf Diät', 'Anna'], ['Eine Gans im Urlaub', 'Ben']]);
  // beide aufs Orakel reingefallen: trotzdem beide Deutungen (gut getarnt), Orakel nie
  const s2 = scoreBallot(ballot, { a: 'C', b: 'A' }, 'a', { duo: true });
  assert.deepEqual(quoteKeys(ballot, s2, true), ['B', 'D']);
  // nur Anna hat gedeutet, Ben hat nichts zu finden (automatisch erledigt, Stimme zählt nicht): kein Spruch
  const solo = [{ key: 'A', text: 'Orakel eins', authors: [] }, { key: 'B', text: 'Ein Dackel', authors: ['a'] }, { key: 'C', text: 'Orakel zwei', authors: [] }];
  const s3 = scoreBallot(solo, {}, 'a', { duo: true });
  assert.deepEqual(quoteKeys(solo, s3, true), []);
  // nur Bens Stimme ist echt → nur Annas Deutung (die er gesehen hat), nicht seine eigene
  const s4 = scoreBallot(ballot, { b: 'B' }, 'a', { duo: true });
  assert.deepEqual(quoteKeys(ballot, s4, true), ['B']);
  // ab drei Spielern: genau top aus scoreBallot
  const s5 = scoreBallot(ballot, { a: 'D', b: 'A' }, 'a');
  assert.deepEqual(quoteKeys(ballot, s5, false), s5.top);
});

test('Stadt, Land, Knall: nur Antworten mit Lacher, die meisten Lacher zuerst', () => {
  const ballot = slkBallot({ a: 'Bauchweh', b: 'Brille vergessen', c: 'Bank', d: 'xyz' }, 'B');
  const key = (t) => ballot.items.find((it) => it.text === t).key;
  const votes = {
    a: { votes: {}, lol: key('Brille vergessen') },
    c: { votes: {}, lol: key('Brille vergessen') },
    d: { votes: {}, lol: key('Bauchweh') },
    b: { votes: { [key('Bank')]: false }, lol: null },
  };
  const res = judge(ballot, votes, true);
  const quotes = slkQuotes(res.items, { label: 'Ausrede fürs Fitnessstudio', letter: 'B' }, nameOf);
  assert.deepEqual(quotes.map((q) => [q.text, q.by, q.lols]), [['Brille vergessen', 'Ben', 2], ['Bauchweh', 'Anna', 1]]);
  assert.equal(quoteContext(quotes[0]), 'Ausrede fürs Fitnessstudio (B) · 2 Lacher');
  // Klassische Kategorie vergibt keine Lacher → keine Sprüche
  assert.deepEqual(slkQuotes(judge(ballot, votes, false).items, { label: 'Stadt', letter: 'B' }, nameOf), []);
});

test('Sprüche: hart auf MAX_QUOTES begrenzt, die ältesten fallen raus', () => {
  const book = new KeepsakeBook();
  for (let i = 0; i < MAX_QUOTES + 7; i++) book.addQuotes([{ game: 'slk', text: `Antwort ${i}`, by: 'Anna', cat: 'Kat', letter: 'A', lols: 1 }]);
  assert.equal(book.quotes.length, MAX_QUOTES);
  assert.equal(book.quotes[0].text, `Antwort ${MAX_QUOTES + 6}`, 'neueste oben');
  assert.equal(book.quotes[MAX_QUOTES - 1].text, 'Antwort 7', 'die sieben ältesten sind raus');
  assert.equal(new Set(book.quotes.map((q) => q.id)).size, MAX_QUOTES, 'Nummern eindeutig');
  // mehrere auf einmal: Reihenfolge der Liste bleibt oben erhalten
  book.addQuotes([{ game: 'blei', text: 'Erste', by: 'Ben' }, { game: 'blei', text: 'Zweite', by: 'Ben' }]);
  assert.deepEqual(book.quotes.slice(0, 2).map((q) => q.text), ['Erste', 'Zweite']);
});

test('Bilder: höchstens MAX_PICS, zu große oder kaputte werden abgelehnt', () => {
  const book = new KeepsakeBook();
  for (let i = 0; i < MAX_PICS + 3; i++) assert.ok(book.addPic(pic(i)));
  assert.equal(book.pics.length, MAX_PICS);
  assert.equal(book.pics[0].word, `Bild ${MAX_PICS + 2}`);
  assert.equal(book.addPic({ image: `data:image/jpeg;base64,${'A'.repeat(MAX_PIC_CHARS)}`, word: 'x', name: 'y' }), null, 'zu groß für eine Nachricht');
  assert.equal(book.addPic({ image: 'javascript:alert(1)', word: 'x', name: 'y' }), null);
  assert.equal(book.addPic({ image: 42 }), null);
  assert.equal(book.pics.length, MAX_PICS);
  const first = book.pics[0];
  assert.equal(book.pic(first.id), first);
  assert.equal(book.pic(99999), null);
});

test('Speicher: nur Sprüche; Neuladen behält sie, clear() löscht den Eintrag', () => {
  const { box, io } = memory();
  const book = new KeepsakeBook(io);
  book.addPic(pic());
  assert.equal(box.data, null, 'Bilder gehen nicht in den Speicher (zu groß für die Abend-Sicherung)');
  book.addQuotes([{ game: 'blei', text: 'Reich im Mai', by: 'Anna', about: 'Ben' }]);
  assert.ok(!box.data.includes('base64'), 'keine Bilddaten im Speicher');
  const again = new KeepsakeBook(io);
  assert.deepEqual(again.quotes.map((q) => q.text), ['Reich im Mai']);
  assert.equal(again.pics.length, 0);
  // neue Nummern stoßen nicht mit alten zusammen
  again.addQuotes([{ game: 'blei', text: 'Noch einer', by: 'Ben', about: 'Anna' }]);
  assert.equal(new Set(again.quotes.map((q) => q.id)).size, 2);
  again.clear();
  assert.equal(box.data, null);
  assert.deepEqual(again.counts(), { pics: 0, quotes: 0 });
});

test('Speicher kaputt oder fremd: leer bzw. nur saubere Einträge', () => {
  assert.equal(new KeepsakeBook({ load: () => { throw new Error('kaputt'); } }).quotes.length, 0);
  assert.equal(new KeepsakeBook({ load: () => 'Unsinn' }).quotes.length, 0);
  const many = Array.from({ length: 60 }, (_, i) => ({ id: i + 1, game: 'slk', text: `T${i}`, by: 'A', cat: 'K', letter: 'Q', lols: 3 }));
  const book = new KeepsakeBook({ load: () => ({ quotes: [null, { game: 'golf', text: 'x', by: 'y', id: 1 }, { id: 2, game: 'blei', text: '', by: 'A' }, ...many] }) });
  assert.equal(book.quotes.length, MAX_QUOTES);
  assert.ok(book.quotes.every((q) => q.game === 'slk'));
  assert.ok(book.nextId > Math.max(...book.quotes.map((q) => q.id)));
});

test('cleanQuote kürzt und säubert', () => {
  const q = cleanQuote({ game: 'slk', text: `  ${'x'.repeat(300)}\n`, by: 'Anna', cat: 'Kat', letter: 'b', lols: 99 });
  assert.equal(q.text.length, MAX_TEXT);
  assert.equal(q.letter, '');
  assert.equal(q.lols, 9);
  assert.equal(cleanQuote({ game: 'blei', text: 'ok', by: '' }), null);
  assert.equal(joinNames(['A', 'B', 'C']), 'A, B & C');
  assert.equal(joinNames(['A']), 'A');
});

test('TV-Galerie: erst Bilderseiten, dann Spruchseiten', () => {
  const book = new KeepsakeBook();
  assert.equal(book.pages(), 0);
  assert.equal(book.page(0), null);
  for (let i = 0; i < PICS_PER_PAGE + 1; i++) book.addPic(pic(i));
  for (let i = 0; i < QUOTES_PER_PAGE * 2 + 1; i++) book.addQuotes([{ game: 'blei', text: `S${i}`, by: 'A', about: 'B' }]);
  assert.equal(book.pages(), 2 + 3);
  assert.equal(book.page(0).kind, 'pics');
  assert.equal(book.page(1).items.length, 1);
  assert.equal(book.page(2).kind, 'quotes');
  assert.equal(book.page(2).items.length, QUOTES_PER_PAGE);
  assert.equal(book.page(4).items.length, 1);
  assert.equal(book.page(5), null);
  assert.equal(book.page(-1), null);
  assert.equal(book.page(1.5), null);
});

test('Übersicht fürs Handy enthält keine Bilddaten, aber die Sammlungs-Kennung', () => {
  const book = new KeepsakeBook();
  book.addPic(pic());
  const list = book.list();
  assert.equal(typeof list.epoch, 'string');
  assert.deepEqual(Object.keys(list.pics[0]).sort(), ['id', 'name', 'word']);
  assert.ok(JSON.stringify(list).length < 500);
});

test('Drossel je Gerät', () => {
  let t = 0;
  const ok = makeLimiter(3, 1000, () => t);
  assert.deepEqual([ok('a'), ok('a'), ok('a'), ok('a'), ok('b')], [true, true, true, false, true]);
  t = 1001;
  assert.equal(ok('a'), true);
});

test('Handy: Einstieg nennt Inhalt und Frist – nur, was es gibt', async () => {
  const { countLabel, NOTE_SHORT } = await import('../web/phone/keepsakes.js');
  assert.equal(countLabel({ pics: 3, quotes: 5 }), '3 Bilder, 5 Sprüche');
  assert.equal(countLabel({ pics: 1, quotes: 0 }), '1 Bild');
  assert.equal(countLabel({ pics: 0, quotes: 1 }), '1 Spruch');
  assert.equal(countLabel(null), '');
  assert.match(NOTE_SHORT, /^Nur für diesen Abend – Lieblingsstücke jetzt sichern$/);
});
