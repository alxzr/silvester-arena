import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DrawGame } from '../web/games/draw/logic.js';
import { DEFAULT_WORDS, ADULT, PARTY_WORDS } from '../web/games/draw/words.js';
import { makeRng } from '../web/shared/util.js';

const P = [
  { id: 'a', name: 'Anna' },
  { id: 'b', name: 'Ben' },
  { id: 'c', name: 'Cem' },
];
const words = (list) => list.map((word) => ({ word }));

function started(opts = {}) {
  const g = new DrawGame({ players: P, words: words(DEFAULT_WORDS), rounds: 1, drawTimeMs: 1000, rng: makeRng(1), ...opts });
  g.nextTurn();
  return g;
}

test('Standardpool hat genug Begriffe ohne Duplikate', () => {
  assert.ok(DEFAULT_WORDS.length >= 300, `nur ${DEFAULT_WORDS.length}`);
  assert.equal(new Set(DEFAULT_WORDS).size, DEFAULT_WORDS.length);
});

test('Jeder zeichnet pro Runde einmal, in Spielerreihenfolge', () => {
  const g = new DrawGame({ players: P, words: words(DEFAULT_WORDS), rounds: 2, rng: makeRng(2) });
  const drawers = [];
  while (g.nextTurn()) { drawers.push(g.drawer); g.choose(g.drawer, 0, 0); g.reveal(); }
  assert.deepEqual(drawers, ['a', 'b', 'c', 'a', 'b', 'c']);
  assert.equal(g.phase, 'done');
});

test('Wortwahl: 3 Optionen, nur der Zeichner darf wählen', () => {
  const g = started();
  assert.equal(g.options.length, 3);
  assert.equal(g.choose('b', 0, 0), false);
  assert.equal(g.choose('a', 1, 0), true);
  assert.equal(g.word, g.options[1]);
  assert.equal(g.phase, 'draw');
});

test('Ohne gültige Wahl wird zufällig gewählt', () => {
  const g = started();
  g.choose('a', undefined, 0);
  assert.ok(g.options.includes(g.word));
});

test('Raten: Groß/Klein, Umlaute und Leerzeichen egal; Tippfehler = knapp', () => {
  const g = new DrawGame({ players: P, words: words(['Glücksschwein']), rounds: 1, drawTimeMs: 1000, rng: makeRng(1) });
  g.nextTurn();
  g.choose('a', 0, 0);
  assert.equal(g.guess('b', 'Glueckschwein', 100), 'close');
  assert.equal(g.guess('b', 'Hund', 100), 'wrong');
  assert.equal(g.guess('b', '  glücks schwein ', 100), 'correct');
  assert.equal(g.guess('b', 'glücksschwein', 100), 'ignored', 'nur einmal Punkte');
  assert.equal(g.guess('a', 'glücksschwein', 100), 'ignored', 'Zeichner darf nicht raten');
});

test('Punkte: schneller = mehr, Erster bekommt Bonus, Zeichner pro Treffer', () => {
  const g = started();
  g.choose('a', 0, 0);
  g.guess('b', g.word, 0);
  g.guess('c', g.word, 500);
  assert.equal(g.scores.b, 50 + 250 + 50);
  assert.equal(g.scores.c, 50 + 125);
  assert.equal(g.scores.a, 160);
  assert.equal(g.phase, 'reveal', 'alle haben erraten → aufdecken');
});

test('Zeit abgelaufen → aufdecken', () => {
  const g = started();
  g.choose('a', 0, 0);
  g.tick(999);
  assert.equal(g.phase, 'draw');
  g.tick(1000);
  assert.equal(g.phase, 'reveal');
});

test('Hinweis: erst Unterstriche, später einzelne Buchstaben, beim Aufdecken alles', () => {
  const g = new DrawGame({ players: P, words: words(['Feuerwerk']), rounds: 1, drawTimeMs: 1000, rng: makeRng(1) });
  g.nextTurn();
  g.choose('a', 0, 0);
  assert.equal(g.hint(100), '_ _ _ _ _ _ _ _ _');
  const late = g.hint(990);
  const shown = late.split(' ').filter((c) => c !== '_').length;
  assert.ok(shown >= 1 && shown <= 3, late);
  g.reveal();
  assert.equal(g.hint(0), 'F e u e r w e r k');
});

test('Eigene Begriffe eines Mitspielers werden ihm nicht verraten', () => {
  const pool = [
    { word: 'Bens Katze', author: 'Ben' },
    { word: 'Cems Auto', author: 'Cem' },
    { word: 'Annas Idee', author: 'Anna' },
    { word: 'Fremd', author: 'Oma' },
    { word: 'Haus' },
  ];
  for (let seed = 0; seed < 20; seed++) {
    const g = new DrawGame({ players: P, words: pool, rounds: 1, rng: makeRng(seed) });
    g.nextTurn(); // Anna zeichnet
    assert.ok(!g.options.includes('Bens Katze'));
    assert.ok(!g.options.includes('Cems Auto'));
  }
});

test('Zeichner verlässt das Spiel → Zug endet, wird künftig übersprungen', () => {
  const g = new DrawGame({ players: P, words: words(DEFAULT_WORDS), rounds: 2, rng: makeRng(3) });
  g.nextTurn();
  g.choose('a', 0, 0);
  g.dropPlayer('a');
  assert.equal(g.phase, 'reveal');
  const next = [];
  while (g.nextTurn()) { next.push(g.drawer); g.reveal(); }
  assert.deepEqual(next, ['b', 'c', 'b', 'c']);
});

test('Rater verlässt das Spiel → wenn alle übrigen erraten haben, wird aufgedeckt', () => {
  const g = started();
  g.choose('a', 0, 0);
  g.guess('b', g.word, 0);
  g.dropPlayer('c');
  assert.equal(g.phase, 'reveal');
});

test('Rangliste mit geteilten Plätzen', () => {
  const g = started();
  g.scores = { a: 100, b: 100, c: 5 };
  assert.deepEqual(g.ranking().map((r) => [r.id, r.place]), [['a', 1], ['b', 1], ['c', 3]]);
});

test('Wortpakete: genug Begriffe, keine Duplikate', () => {
  assert.ok(ADULT.length >= 50, `nur ${ADULT.length}`);
  assert.equal(new Set(ADULT).size, ADULT.length);
  assert.ok(PARTY_WORDS.length >= 40);
  for (const w of ADULT) assert.ok(w.length <= 22 && !/\s{2}/.test(w), w);
});

test('„Nur eigene“: fehlen erlaubte Begriffe, wird mit Reserve aufgefüllt (kein Absturz)', () => {
  const words = ['Eins', 'Zwei', 'Drei', 'Vier', 'Fünf', 'Sechs'].map((word) => ({ word, author: 'Anna' }));
  const g = new DrawGame({ players: [{ id: 'a', name: 'Anna' }, { id: 'b', name: 'Ben' }], words, fallback: DEFAULT_WORDS.map((word) => ({ word })), rounds: 1, rng: makeRng(4) });
  g.nextTurn(); // Anna malt
  g.nextTurn(); // Ben malt – Annas Begriffe sind tabu
  assert.equal(g.options.length, 3);
  assert.ok(g.options.every((w) => DEFAULT_WORDS.includes(w)));
  assert.equal(g.choose('b', undefined, 0), true);
  assert.equal(typeof g.word, 'string');
});

test('Rateversuche, die die Lösung enthalten, gelten als „knapp“ (werden nicht gezeigt)', () => {
  const g = new DrawGame({ players: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], words: [{ word: 'Maus' }, { word: 'Haus' }, { word: 'Baum' }], rounds: 1, rng: makeRng(1) });
  g.nextTurn();
  g.word = 'Maus';
  g.phase = 'draw';
  g.deadline = 1e9;
  assert.equal(g.guess('b', 'die Maus', 0), 'close');
  assert.equal(g.guess('b', 'Mäuse', 0), 'close');
  assert.equal(g.guess('b', 'Pferd', 0), 'wrong');
  g.word = 'Hund';
  assert.equal(g.guess('b', 'Hut', 0), 'wrong', 'andere kurze Wörter bleiben sichtbar');
});

test('Letzter Ratender geht → kein „niemand hat’s erraten“', () => {
  const g = new DrawGame({ players: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], words: [{ word: 'Maus' }, { word: 'Haus' }, { word: 'Baum' }], rounds: 1, rng: makeRng(1) });
  g.nextTurn();
  g.choose('a', 0, 0);
  g.dropPlayer('b');
  assert.equal(g.phase, 'draw');
});
