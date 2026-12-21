import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DrawGame, judgeGuess, guessPoints, drawerPoints, hintFor, hintCount } from '../web/games/draw/logic.js';
import { DEFAULT_WORDS, ADULT, PARTY_WORDS } from '../web/games/draw/words.js';
import { difficulty } from '../web/games/draw/levels.js';
import { makeRng } from '../web/shared/util.js';
import { InkGrid, maskHash, dilate, GRID, RUBBER } from '../web/games/draw/raster.js';
import { StrokeReducer, replaySchedule, replayPoints, pathLength } from '../web/games/draw/shared.js';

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
  assert.ok(DEFAULT_WORDS.length >= 450, `nur ${DEFAULT_WORDS.length}`);
  assert.equal(new Set(DEFAULT_WORDS).size, DEFAULT_WORDS.length);
});

/** Kleinschreibung, Umlaute ausgeschrieben, nur Buchstaben – wie beim Raten. */
const key = (w) => w.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z]/g, '');

test('Keine Fast-Dubletten (Groß/Klein, Umlaut-Schreibung, Plural/Infinitiv)', () => {
  for (const [name, list] of [['Standard', DEFAULT_WORDS], ['Erwachsene', ADULT], ['Party', PARTY_WORDS]]) {
    const keys = list.map(key);
    assert.equal(new Set(keys).size, keys.length, `${name}: gleiche Schreibung doppelt`);
    const set = new Set(keys);
    for (const k of keys) {
      for (const suffix of ['e', 'n', 'en', 's']) assert.ok(!set.has(k + suffix), `${name}: ${k} / ${k + suffix}`);
    }
  }
});

test('Begriffe sind einzelne, gut lesbare Wörter (Mehrwort nur im Erwachsenenpaket)', () => {
  for (const w of DEFAULT_WORDS) {
    assert.match(w, /^[A-ZÄÖÜ][A-Za-zÄÖÜäöüß-]+$/, w);
    assert.ok(w.length <= 20, `zu lang für Tipps auf dem Handy: ${w}`);
  }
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
  assert.equal(g.word, g.options[1].word);
  assert.equal(g.level, g.options[1].level);
  assert.equal(g.phase, 'draw');
});

test('Ohne gültige Wahl wird zufällig gewählt', () => {
  const g = started();
  g.choose('a', undefined, 0);
  assert.ok(g.options.some((o) => o.word === g.word));
});

test('Raten: Groß/Klein, Umlaute und Leerzeichen egal; Tippfehler = knapp', () => {
  const g = new DrawGame({ players: P, words: words(['Glücksschwein']), rounds: 1, drawTimeMs: 1000, rng: makeRng(1) });
  g.nextTurn();
  g.choose('a', 0, 0);
  assert.equal(g.guess('b', 'Glückschwien', 100), 'close');
  assert.equal(g.guess('b', 'Hund', 100), 'wrong');
  assert.equal(g.guess('b', '  glücks schwein ', 100), 'correct');
  assert.equal(g.guess('b', 'glücksschwein', 100), 'ignored', 'nur einmal Punkte');
  assert.equal(g.guess('a', 'glücksschwein', 100), 'ignored', 'Zeichner darf nicht raten');
});

test('Punkte: schneller = mehr, Erster bekommt Bonus, Zeichner pro Treffer', () => {
  const g = started();
  g.choose('a', 0, 0);
  const lvl = g.level;
  g.guess('b', g.word, 0);
  g.guess('c', g.word, 500);
  assert.equal(g.scores.b, guessPoints(1, 0, lvl));
  assert.equal(g.scores.c, guessPoints(0.5, 1, lvl));
  assert.equal(g.scores.a, drawerPoints(1, lvl, 2) + drawerPoints(0.5, lvl, 2), 'zu dritt: zwei Ratende, Gewicht ×1,5');
  assert.ok(g.scores.b > g.scores.c);
  assert.deepEqual(g.correct.map((c) => c.ms), [0, 500]);
  assert.equal(g.phase, 'reveal', 'alle haben erraten → aufdecken');
});

test('Wertung: Formel, Schwierigkeit und Rundung auf 5', () => {
  assert.equal(guessPoints(1, 0, 1), 350);
  assert.equal(guessPoints(1, 1, 1), 320);
  assert.equal(guessPoints(0, 5, 1), 50);
  assert.equal(guessPoints(0.5, 2, 2), 220); // (50 + 125) × 1,25 = 218,75 → 220
  assert.equal(guessPoints(1, 0, 3), 525);
  assert.equal(drawerPoints(1, 1), 100);
  assert.equal(drawerPoints(0, 3), 40); // 25 × 1,5 = 37,5 → 40
  for (const lvl of [1, 2, 3]) for (let r = 0; r <= 1; r += 0.05) {
    assert.equal(guessPoints(r, 0, lvl) % 5, 0);
    assert.ok(guessPoints(r + 0.05, 0, lvl) >= guessPoints(r, 0, lvl), 'schneller nie weniger');
  }
  assert.equal(guessPoints(2, 0, 1), 350, 'Rest wird begrenzt');
});

test('Maler-Gewicht 3 / Anzahl Ratende: Formel und Rundung', () => {
  // 70 % Restzeit, leicht (×1): 25 + 52,5 = 77,5
  assert.equal(drawerPoints(0.7, 1), 80, 'ohne Angabe wie zu viert');
  assert.equal(drawerPoints(0.7, 1, 3), 80);
  assert.equal(drawerPoints(0.7, 1, 2), 115); // × 1,5 = 116,25
  assert.equal(drawerPoints(0.7, 1, 1), 235); // × 3 = 232,5
  assert.equal(drawerPoints(1, 3, 1), 450); // 100 × 1,5 × 3
  assert.equal(drawerPoints(0, 1, 0), 25, 'ohne Ratende kein Gewicht (und keine Treffer)');
  assert.equal(drawerPoints(0.5, 2, 5), drawerPoints(0.5, 2, 3), 'mehr als drei Ratende: nie unter Gewicht 1');
});

/** Ein Zug, in dem alle Ratenden bei 70 % Restzeit treffen (Begriff „leicht“). Ergebnis: Punkte je Person. */
function turnAt70(n) {
  const g = new DrawGame({ players: [...P, { id: 'd', name: 'Dana' }].slice(0, n), words: words(DEFAULT_WORDS), rounds: 1, drawTimeMs: 10_000, rng: makeRng(7) });
  g.nextTurn();
  const easy = g.options.findIndex((o) => o.level === 1);
  assert.ok(easy >= 0, 'leichter Begriff im Angebot');
  g.choose('a', easy, 0);
  for (const id of g.guessers) assert.equal(g.guess(id, g.word, 3000), 'correct');
  assert.equal(g.phase, 'reveal');
  return { ...g.scores };
}

test('Wertung je Spielerzahl: bei einem schnell erkannten Bild liegt der Maler nah am schnellsten Rater', () => {
  // vorher (ohne Gewicht): zu zweit Maler 80 / Rater 275, zu dritt 160 / 275+245, zu viert 240 / 275+245+225;
  // zu zweit gibt es keinen Erster-Bonus (ein Rater, kein Rennen): Maler 235 / Rater 225 statt 235 / 275
  assert.deepEqual(turnAt70(2), { a: 235, b: 225 });
  assert.deepEqual(turnAt70(3), { a: 230, b: 275, c: 245 });
  assert.deepEqual(turnAt70(4), { a: 240, b: 275, c: 245, d: 225 }, 'zu viert wie bisher');
});

test('Maler-Gewicht gilt für den ganzen Zug, auch wenn jemand mittendrin wegfällt', () => {
  const g = new DrawGame({ players: [...P, { id: 'd', name: 'Dana' }], words: words(DEFAULT_WORDS), rounds: 1, drawTimeMs: 10_000, rng: makeRng(7) });
  g.nextTurn();
  g.choose('a', 0, 0);
  assert.equal(g.raters, 3);
  g.dropPlayer('d');
  g.guess('b', g.word, 0);
  assert.equal(g.scores.a, drawerPoints(1, g.level, 3), 'Gewicht vom Zugbeginn (×1), nicht ×1,5');
});

test('Zu zweit kein Erster-Bonus: Maler und Rater liegen bei jedem Treffer gleichauf oder der Maler vorn', () => {
  assert.equal(guessPoints(1, 0, 1, 1), 300);
  assert.equal(guessPoints(1, 0, 1, 2), 350, 'ab zwei Ratenden mit Bonus');
  for (let r = 0; r <= 1.0001; r += 0.05) {
    for (const lvl of [1, 2, 3]) {
      const diff = drawerPoints(r, lvl, 1) - guessPoints(r, 0, lvl, 1);
      assert.ok(diff >= 0, `r=${r.toFixed(2)} Stufe ${lvl}: Maler ${diff} hinter dem Rater`);
    }
  }
  assert.equal(drawerPoints(1, 1, 1), guessPoints(1, 0, 1, 1), 'sofort erkannt: 300 zu 300');
});

test('Rater fehlt bei der Wortwahl und kommt im Zug zurück: Maler bekommt nicht das doppelte Gewicht', () => {
  const normal = turnAt70(3);
  const g = new DrawGame({ players: P.slice(0, 3), words: words(DEFAULT_WORDS), rounds: 1, drawTimeMs: 10_000, rng: makeRng(7) });
  g.nextTurn();
  g.dropPlayer('c'); // kurz weg, während a das Wort wählt
  g.choose('a', g.options.findIndex((o) => o.level === 1), 0);
  assert.equal(g.raters, 1);
  g.restorePlayer('c');
  assert.equal(g.guess('b', g.word, 3000), 'correct');
  assert.equal(g.guess('c', g.word, 3000), 'correct');
  assert.deepEqual({ ...g.scores }, normal, 'wie ohne Unterbrechung (vorher Maler 470)');
  // Zu viert: d fehlt bei der Wortwahl (×1,5), b trifft, d kommt zurück, c und d treffen –
  // die Maler-Punkte des ganzen Zugs werden mit ×1 neu gerechnet (sonst 1,5 + 1 + 1 statt 3 × 1)
  const h = new DrawGame({ players: [...P, { id: 'd', name: 'Dana' }], words: words(DEFAULT_WORDS), rounds: 1, drawTimeMs: 10_000, rng: makeRng(7) });
  h.nextTurn();
  h.dropPlayer('d');
  h.choose('a', 0, 0);
  h.guess('b', h.word, 2000);
  assert.equal(h.scores.a, drawerPoints(0.8, h.level, 2));
  h.restorePlayer('d');
  h.guess('c', h.word, 5000);
  h.guess('d', h.word, 6000);
  assert.equal(h.phase, 'reveal');
  assert.equal(h.scores.a, drawerPoints(0.8, h.level, 3) + drawerPoints(0.5, h.level, 3) + drawerPoints(0.4, h.level, 3));
});

test('Zu zweit: ein Rater, Punkte nach Zeit, Zug endet beim Treffer', () => {
  const g = new DrawGame({ players: P.slice(0, 2), words: words(DEFAULT_WORDS), rounds: 1, drawTimeMs: 10_000, rng: makeRng(5) });
  assert.ok(g.nextTurn());
  g.choose('a', 0, 0);
  assert.equal(g.guess('b', 'quatsch', 1000), 'wrong');
  assert.equal(g.guess('b', g.word, 7500), 'correct');
  assert.equal(g.phase, 'reveal');
  assert.equal(g.scores.b, guessPoints(0.25, 0, g.level, 1));
  assert.equal(g.scores.a, drawerPoints(0.25, g.level, 1), 'Maler zu zweit ×3');
  assert.ok(g.nextTurn());
  assert.equal(g.drawer, 'b');
  g.choose('b', 2, 0);
  g.tick(10_000);
  assert.equal(g.phase, 'reveal');
  assert.equal(g.nextTurn(), false);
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
    const opts = g.options.map((o) => o.word);
    assert.ok(!opts.includes('Bens Katze'));
    assert.ok(!opts.includes('Cems Auto'));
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
  assert.ok(ADULT.length >= 100, `nur ${ADULT.length}`);
  assert.equal(new Set(ADULT).size, ADULT.length);
  assert.ok(PARTY_WORDS.length >= 75, `nur ${PARTY_WORDS.length}`);
  assert.ok(DEFAULT_WORDS.length + ADULT.length >= 650);
  for (const w of ADULT) assert.ok(w.length <= 22 && !/\s{2}/.test(w), w);
});

test('„Nur eigene“: fehlen erlaubte Begriffe, wird mit Reserve aufgefüllt (kein Absturz)', () => {
  const words = ['Eins', 'Zwei', 'Drei', 'Vier', 'Fünf', 'Sechs'].map((word) => ({ word, author: 'Anna' }));
  const g = new DrawGame({ players: [{ id: 'a', name: 'Anna' }, { id: 'b', name: 'Ben' }], words, fallback: DEFAULT_WORDS.map((word) => ({ word })), rounds: 1, rng: makeRng(4) });
  g.nextTurn(); // Anna malt
  g.nextTurn(); // Ben malt – Annas Begriffe sind tabu
  assert.equal(g.options.length, 3);
  assert.ok(g.options.every((o) => DEFAULT_WORDS.includes(o.word)));
  assert.equal(g.choose('b', undefined, 0), true);
  assert.equal(typeof g.word, 'string');
});

test('Tipp-Vergleich: Umlaute, ß, Artikel, Einzahl/Mehrzahl, Bindestriche → richtig', () => {
  const ok = [
    ['maus', 'Maus'], ['Mäuse', 'Maus'], ['Maeuse', 'Maus'], ['die Maus', 'Maus'], ['Glueckschwein', 'Glücksschwein'],
    ['Schildkrote', 'Schildkröte'], ['Hunde', 'Hund'], ['Kerzen', 'Kerze'], ['Autos', 'Auto'], ['hula hoop', 'Hula-Hoop'],
    ['HulaHoop', 'Hula-Hoop'], ['Strasse', 'Straße'], ['  FEUERWERK ', 'Feuerwerk'], ['ein Eisbär', 'Eisbär'],
  ];
  for (const [g, w] of ok) assert.equal(judgeGuess(g, w), 'correct', `${g} ~ ${w}`);
});

test('Tipp-Vergleich: ein anderer Begriff der Wortliste ist keine Mehrzahl (Toast/Toaster, Burg/Burger)', () => {
  for (const [g, w] of [['Toast', 'Toaster'], ['Toaster', 'Toast'], ['Burg', 'Burger'], ['Burger', 'Burg']]) {
    assert.notEqual(judgeGuess(g, w), 'correct', `${g} ~ ${w}`);
  }
  assert.equal(judgeGuess('Toast', 'Toaster'), 'close');
  // kein Paar der mitgelieferten Listen gilt als „richtig“ füreinander
  const all = [...new Set([...DEFAULT_WORDS, ...ADULT])];
  const bad = [];
  for (const a of all) for (const b of all) if (a !== b && judgeGuess(a, b) === 'correct') bad.push(`${a}→${b}`);
  assert.deepEqual(bad, []);
  // eigene Begriffe zählen auch: „Schale“ als Tipp für „Schal“ nur „nah dran“, wenn Schale im Pool ist
  const g = new DrawGame({ players: P, words: words(['Schal', 'Schale', 'Mond']), rounds: 1, rng: makeRng(1) });
  g.nextTurn();
  g.choose(g.drawer, 0, 0);
  g.word = 'Schal';
  const guesser = P.find((p) => p.id !== g.drawer).id;
  assert.equal(g.guess(guesser, 'Schale', 0), 'close');
  assert.equal(g.guess(guesser, 'Schals', 0), 'correct');
});

test('Tipp-Vergleich: Tippfehler und Teilwörter → „ganz nah dran“', () => {
  const close = [
    ['Katzn', 'Katze'], ['Feuerwrek', 'Feuerwerk'], ['Glückschwien', 'Glücksschwein'], ['Schwein', 'Glücksschwein'],
    ['Mausefalle', 'Maus'], ['Hunt', 'Hund'], ['Raktee', 'Rakete'], ['Kamle', 'Kamel'],
  ];
  for (const [g, w] of close) assert.equal(judgeGuess(g, w), 'close', `${g} ~ ${w}`);
});

test('Tipp-Vergleich: kurze und fremde Wörter bleiben falsch', () => {
  const wrong = [['Hut', 'Hund'], ['Eis', 'Ei'], ['Pferd', 'Maus'], ['Bär', 'Tiger'], ['Ma', 'Maus'], ['Igel', 'Iglu']];
  for (const [g, w] of wrong) assert.equal(judgeGuess(g, w), 'wrong', `${g} ~ ${w}`);
  // ein Buchstabe anders bei kurzen Wörtern: nur „nah dran“ (das sieht ohnehin nur der Tipper)
  assert.equal(judgeGuess('Haus', 'Maus'), 'close');
  assert.equal(judgeGuess('   ', 'Maus'), 'empty');
  assert.equal(judgeGuess('der', 'Maus'), 'wrong');
});

test('„Knapp“ zählt nicht als Treffer und erscheint nur für den Tipper', () => {
  const g = new DrawGame({ players: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], words: [{ word: 'Maus' }, { word: 'Haus' }, { word: 'Baum' }], rounds: 1, rng: makeRng(1) });
  g.nextTurn();
  g.word = 'Maus';
  g.level = 1;
  g.phase = 'draw';
  g.deadline = 1e9;
  assert.equal(g.guess('b', 'Mous', 0), 'close');
  assert.equal(g.guess('b', 'Pferd', 0), 'wrong');
  assert.equal(g.scores.b, 0);
  assert.equal(g.guesses.b, 2);
});

test('Letzter Ratender geht → kein „niemand hat’s erraten“', () => {
  const g = new DrawGame({ players: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], words: [{ word: 'Maus' }, { word: 'Haus' }, { word: 'Baum' }], rounds: 1, rng: makeRng(1) });
  g.nextTurn();
  g.choose('a', 0, 0);
  g.dropPlayer('b');
  assert.equal(g.phase, 'draw');
});

// ---- Hinweise ----
test('Hinweisbuchstaben: erst ab gut einem Drittel der Zeit, dann nach und nach (höchstens ~35 %)', () => {
  assert.equal(hintCount(9, 0.3), 0);
  assert.equal(hintCount(9, 0.36), 1);
  assert.equal(hintCount(9, 0.85), 3);
  assert.equal(hintCount(9, 0.99), 3);
  assert.equal(hintCount(3, 0.9), 1, 'kurze Wörter: ein Buchstabe');
  let last = 0;
  for (let p = 0; p <= 1; p += 0.01) {
    const n = hintCount(12, p);
    assert.ok(n >= last && n - last <= 1, 'Buchstaben kommen einzeln dazu');
    last = n;
  }
  assert.equal(hintFor('Hula-Hoop', 0), '_ _ _ _ - _ _ _ _', 'Bindestrich bleibt sichtbar');
  assert.equal(hintFor('Blind Date', 0), '_ _ _ _ _   _ _ _ _');
  const a = hintFor('Feuerwerk', 0.6);
  const b = hintFor('Feuerwerk', 0.9);
  for (let i = 0; i < a.length; i++) if (a[i] !== '_') assert.equal(b[i], a[i], 'aufgedeckte Buchstaben bleiben stehen');
});

test('Hinweis friert ein, solange der Zeichner weg ist', () => {
  const g = new DrawGame({ players: P, words: words(['Feuerwerk']), rounds: 1, drawTimeMs: 1000, rng: makeRng(1) });
  g.nextTurn();
  g.choose('a', 0, 0);
  g.drawerAway(500);
  assert.equal(g.hint(900), g.hint(500));
  assert.equal(g.remaining(900), 500);
  g.tick(5000);
  assert.equal(g.phase, 'draw', 'Uhr steht');
  assert.equal(g.guess('b', 'Feuerwerk', 5000), 'ignored', 'keine Tipps ohne Zeichner');
  g.drawerBack(6000);
  assert.equal(g.remaining(6000), 10_000, 'mindestens 10 s nach der Rückkehr');
  assert.equal(g.guess('b', 'Feuerwerk', 6000), 'correct');
});

// ---- Begriffsauswahl ----
test('Schwierigkeit: Handliste und Schätzung nach Länge', () => {
  assert.equal(difficulty('Hund'), 1);
  assert.equal(difficulty('Neujahrskonzert'), 3);
  assert.equal(difficulty('Kaktus'), 1);
  assert.equal(difficulty('Onkel Herbert'), 2);
  assert.equal(difficulty('Unterhose auf dem Kopf'), 3);
  assert.equal(difficulty('Bus'), 1);
  const count = { 1: 0, 2: 0, 3: 0 };
  for (const w of DEFAULT_WORDS) count[difficulty(w)]++;
  for (const k of [1, 2, 3]) assert.ok(count[k] >= 100, `zu wenige der Stufe ${k}: ${count[k]}`);
});

test('Vorschläge: leicht, mittel, schwer (sortiert), eigener Begriff ist dabei', () => {
  for (let seed = 0; seed < 30; seed++) {
    const pool = [...words(DEFAULT_WORDS), { word: 'Onkel Herbert', author: 'Oma' }];
    const g = new DrawGame({ players: P, words: pool, rounds: 1, rng: makeRng(seed) });
    g.nextTurn();
    const levels = g.options.map((o) => o.level);
    assert.deepEqual([...levels].sort(), levels, 'aufsteigend');
    if (!g.options.some((o) => o.own)) assert.deepEqual(levels, [1, 2, 3]);
    if (seed === 0) assert.ok(g.options.some((o) => o.word === 'Onkel Herbert'), 'eigener Begriff wird angeboten');
  }
});

// ---- Auszeichnungen ----
test('Auszeichnungen: Picasso, Hellseher, Abstrakte Kunst, Tipp-Zahl', () => {
  const g = new DrawGame({ players: P, words: words(DEFAULT_WORDS), rounds: 1, drawTimeMs: 60_000, rng: makeRng(9) });
  g.nextTurn(); // Anna malt, Ben nach 5 s, Cem nach 20 s
  g.choose('a', 0, 0);
  g.guess('b', 'xyz', 1000);
  g.guess('b', g.word, 5000);
  g.guess('c', g.word, 20_000);
  g.nextTurn(); // Ben malt, niemand errät
  g.choose('b', 0, 0);
  g.guess('a', 'quatsch', 100);
  g.tick(60_000);
  g.nextTurn(); // Cem malt, Anna nach 3 s
  g.choose('c', 0, 0);
  g.guess('a', g.word, 3000);
  g.guess('b', g.word, 30_000);
  const s = g.stats();
  assert.deepEqual(s.picasso, { a: 5000, c: 3000 });
  assert.equal(s.seer.id, 'a');
  assert.equal(s.seer.ms, 3000);
  assert.deepEqual(s.abstract, { b: 1 });
  g.history[1].drawn = false;
  assert.deepEqual(g.stats().abstract, {}, 'leere Leinwand ist keine Kunst');
  assert.deepEqual(s.chatter, { b: 3, c: 1, a: 2 });
});

// ---- Füllen, Strich-Reduktion und Zeitraffer (rein, ohne Browser) ----
const r3 = (v) => Math.round(v * 1000) / 1000;
const circle = (cx, cy, r, n = 40, gap = 0) => {
  const p = [];
  for (let i = 0; i <= n; i++) {
    const a = gap + (i / n) * (2 * Math.PI - 2 * gap);
    p.push(r3(cx + Math.cos(a) * r), r3(cy + Math.sin(a) * r));
  }
  return p;
};

/** Eine kleine Zeichnung mit Füllungen, Radierer und Füllen auf einer Füllung. */
function drawing() {
  return [
    { c: '#1d1d24', w: 0.018, p: circle(0.5, 0.5, 0.3) },
    { k: 'f', c: '#ffd21f', x: 0.5, y: 0.5 },
    { c: '#e53935', w: 0.008, p: [0.1, 0.1, 0.9, 0.9] },
    { k: 'f', c: '#3ab8f0', x: 0.05, y: 0.95 },
    { c: RUBBER, w: 0.07, p: [0.2, 0.5, 0.8, 0.5] },
    { k: 'f', c: '#7cc843', x: 0.6, y: 0.55 },
    { k: 'f', c: '#9b4dca', x: 0.5, y: 0.5 },
  ];
}

const masks = (ops, grid) => ops.filter((o) => o.k === 'f').map((o) => maskHash(grid.maskOf(o)));

test('Füllen: Handy (Stück für Stück) und TV (am Stück) rechnen bitgleich', () => {
  const ref = drawing();
  // „TV“: alles auf einmal
  const tv = new InkGrid();
  const tvOps = ref.map((o) => (o.k ? { ...o } : { ...o, p: [...o.p] }));
  tv.sync(tvOps);
  // „Handy“: Striche wachsen in Häppchen, zwischendurch wird abgefragt
  const phone = new InkGrid();
  const ops = [];
  const rng = makeRng(42);
  for (const o of ref) {
    if (o.k) {
      ops.push({ ...o });
      phone.sync(ops);
      continue;
    }
    const s = { c: o.c, w: o.w, p: o.p.slice(0, 2) };
    ops.push(s);
    // Häppchen wie in den 'pts'-Nachrichten: der Strich wächst nur hinten
    for (let i = 2; i < o.p.length;) {
      const step = 2 * (1 + Math.floor(rng() * 4));
      s.p.push(...o.p.slice(i, i + step));
      i += step;
      if (rng() < 0.5) phone.sync(ops);
    }
    phone.sync(ops);
  }
  assert.deepEqual(masks(ops, phone), masks(tvOps, tv));
  // Neu aufbauen (z. B. nach Rückgängig) ändert nichts an den Masken
  const again = new InkGrid();
  const copy = ref.map((o) => (o.k ? { ...o } : { ...o, p: [...o.p] }));
  again.sync(copy.slice(0, 3));
  again.sync(copy.slice(0, 2));
  again.sync(copy);
  assert.deepEqual(masks(copy, again), masks(tvOps, tv));
});

test('Füllen: Radierer-Ende, darüber neu gemalt – inkrementell (Handy) = am Stück (TV), auch beim zweiten Füllen', () => {
  // Radierer endet bei (0.5, 0.3); danach ein geschlossenes Quadrat genau durch diesen Punkt
  const rub = { c: RUBBER, w: 0.04, p: [0.2, 0.1, 0.5, 0.3] };
  const sq = { c: '#000', w: 0.018, p: [0.3, 0.3, 0.7, 0.3, 0.7, 0.7, 0.3, 0.7, 0.3, 0.3] };
  const f1 = { k: 'f', c: '#f00', x: 0.5, y: 0.5 };
  const f2 = { k: 'f', c: '#00f', x: 0.45, y: 0.55 };
  const fresh = new InkGrid();
  fresh.sync([rub, sq, f1, f2]);
  const inside = fresh.maskOf(f1).count;
  assert.ok(inside < (0.4 * GRID) ** 2, `Quadrat dicht (${inside})`);
  // Handy: canFill (sync) → push → tileOf (sync) – Strich für Strich
  const phone = new InkGrid();
  const ops = [];
  for (const op of [rub, sq, f1, f2]) {
    phone.sync(ops);
    ops.push(op);
    phone.sync(ops);
    phone.sync(ops);
  }
  assert.deepEqual(masks(ops, phone), masks(ops, fresh));
});

test('Füllen: innen bleibt innen, außen bleibt außen, Radierer öffnet Grenzen', () => {
  const g = new InkGrid();
  const ring = { c: '#000', w: 0.018, p: circle(0.5, 0.5, 0.3) };
  const inside = { k: 'f', c: '#f00', x: 0.5, y: 0.5 };
  const outside = { k: 'f', c: '#00f', x: 0.02, y: 0.02 };
  g.sync([ring, inside, outside]);
  const a = g.maskOf(inside);
  const b = g.maskOf(outside);
  const area = Math.PI * (0.3 * GRID) ** 2;
  assert.ok(a.count < area && a.count > area * 0.85, `innen ${a.count} von ~${Math.round(area)}`);
  assert.ok(b.count > GRID * GRID - area * 1.1 && b.count < GRID * GRID - area);
  for (let i = 0; i < a.mask.length; i++) assert.ok(!(a.mask[i] && b.mask[i]), 'keine Überschneidung');
  // Radierer schneidet den Ring auf → Füllung läuft aus
  const g2 = new InkGrid();
  const cut = { c: RUBBER, w: 0.05, p: [0.75, 0.5, 0.85, 0.5] };
  const fill = { k: 'f', c: '#f00', x: 0.5, y: 0.5 };
  g2.sync([ring, cut, fill]);
  assert.ok(g2.maskOf(fill).count > GRID * GRID * 0.9);
});

test('Füllen: winzige Lücken im Umriss laufen nicht aus, auf dicker Linie gibt es nichts zu füllen', () => {
  const g = new InkGrid();
  const ring = { c: '#000', w: 0.008, p: circle(0.5, 0.5, 0.25, 60, 0.008) };
  const fill = { k: 'f', c: '#f00', x: 0.5, y: 0.5 };
  g.sync([ring, fill]);
  assert.ok(g.maskOf(fill).count < Math.PI * (0.25 * GRID) ** 2);
  const thick = new InkGrid();
  thick.sync([{ c: '#000', w: 0.08, p: [0.1, 0.5, 0.9, 0.5] }]);
  assert.equal(thick.canFill(0.5, 0.5), false);
  assert.equal(thick.canFill(0.5, 0.1), true);
  // dicht neben dem Strich wird die nächste freie Zelle genommen
  const thin = new InkGrid();
  thin.sync([{ c: '#000', w: 0.008, p: [0.1, 0.5, 0.9, 0.5] }]);
  assert.equal(thin.canFill(0.5, 0.5), true);
});

test('Füllen ist schnell genug für schwache Geräte', () => {
  const g = new InkGrid();
  const rng = makeRng(3);
  const ops = [];
  for (let k = 0; k < 120; k++) {
    const p = [];
    let x = rng();
    let y = rng();
    for (let i = 0; i < 80; i++) {
      x = Math.min(1, Math.max(0, x + (rng() - 0.5) * 0.03));
      y = Math.min(1, Math.max(0, y + (rng() - 0.5) * 0.03));
      p.push(r3(x), r3(y));
    }
    ops.push({ c: '#000', w: [0.008, 0.018, 0.04][k % 3], p });
  }
  for (let k = 0; k < 10; k++) ops.push({ k: 'f', c: '#f00', x: r3(rng()), y: r3(rng()) });
  const t0 = performance.now();
  g.sync(ops);
  const ms = performance.now() - t0;
  assert.ok(ms < 5000, `${ms.toFixed(0)} ms`); // typisch ~100 ms; großzügig für ausgelastete Testrechner
  const m = ops.filter((o) => o.k).map((o) => g.maskOf(o)).find(Boolean);
  if (m) assert.ok(dilate(m).reduce((n, v) => n + v, 0) >= m.count, 'Ausdehnen wächst');
});

test('Strich-Reduktion: Gerade schrumpft auf wenige Punkte, Kreis behält seine Form', () => {
  const red = new StrokeReducer();
  const out = [...red.start(0.1, 0.5)];
  for (let i = 1; i <= 200; i++) out.push(...red.add(r3(0.1 + i * 0.004), 0.5));
  out.push(...red.end());
  const n = out.length / 2;
  assert.ok(n <= 20, `Gerade: ${n} Punkte`);
  assert.deepEqual(out.slice(-2), [0.9, 0.5], 'Endpunkt bleibt');

  const raw = [];
  for (let i = 0; i <= 400; i++) {
    const a = (i / 400) * 2 * Math.PI;
    raw.push([r3(0.5 + Math.cos(a) * 0.3), r3(0.5 + Math.sin(a) * 0.3)]);
  }
  const red2 = new StrokeReducer();
  const pts = [...red2.start(...raw[0])];
  for (const q of raw.slice(1)) pts.push(...red2.add(...q));
  pts.push(...red2.end());
  const m = pts.length / 2;
  assert.ok(m < 200 && m > 25, `Kreis: ${m} von 401 Punkten`);
  // jeder Rohpunkt liegt nah an der reduzierten Linie
  const seg = (px, py, ax, ay, bx, by) => {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  };
  for (const [x, y] of raw) {
    let best = Infinity;
    for (let i = 0; i + 3 < pts.length; i += 2) best = Math.min(best, seg(x, y, pts[i], pts[i + 1], pts[i + 2], pts[i + 3]));
    assert.ok(best < 0.004, `Abweichung ${best}`);
  }
  // Zittern unterhalb der Mindestdistanz erzeugt keine Punkte
  const red3 = new StrokeReducer();
  red3.start(0.5, 0.5);
  for (let i = 0; i < 50; i++) assert.deepEqual(red3.add(0.5 + (i % 2) * 0.001, 0.5), []);
});

test('Strich-Reduktion senkt die Datenmenge deutlich (Häppchen bleiben klein)', () => {
  const red = new StrokeReducer();
  let raw = 0;
  let kept = 0;
  red.start(0.2, 0.2);
  for (let i = 0; i < 2000; i++) {
    const a = i / 60;
    raw += 2;
    kept += red.add(r3(0.5 + Math.cos(a) * 0.25 * (1 + i / 4000)), r3(0.5 + Math.sin(a) * 0.25)).length;
  }
  assert.ok(kept < raw * 0.6, `${kept} von ${raw} Werten`);
});

test('Zeitraffer: Fenster lückenlos, proportional zur Strichlänge, Ende = Gesamtzeit', () => {
  const ops = [
    { c: '#000', w: 0.01, p: [0, 0, 1, 0] },
    { k: 'f', c: '#f00', x: 0.5, y: 0.5 },
    { c: '#000', w: 0.01, p: [0, 0, 0.5, 0] },
    { c: '#000', w: 0.01, p: [0.2, 0.2] },
  ];
  const plan = replaySchedule(ops, 3500);
  assert.equal(plan.length, 4);
  assert.equal(plan[0].start, 0);
  assert.ok(Math.abs(plan.at(-1).end - 3500) < 1e-6);
  for (let i = 1; i < plan.length; i++) assert.equal(plan[i].start, plan[i - 1].end);
  const len = (i) => plan[i].end - plan[i].start;
  assert.ok(len(0) > len(2) * 1.7, 'längerer Strich dauert länger');
  assert.ok(len(3) > 0, 'auch ein Punkt bekommt Zeit');
  assert.equal(pathLength(ops[0].p), 1);
  // Punkte erscheinen monoton bis zum vollständigen Strich
  const s = { p: Array.from({ length: 20 }, (_, i) => i / 20) };
  let last = 0;
  for (let t = -100; t <= 1100; t += 50) {
    const n = replayPoints(s, { start: 0, end: 1000 }, t);
    assert.ok(n >= last);
    last = n;
  }
  assert.equal(last, 10);
  assert.deepEqual(replaySchedule([], 3500), []);
});

test('Pakete „Ab 18“ und „Silvester & Party“ reichen für mehrere Abende, Schwierigkeiten gemischt', () => {
  assert.ok(ADULT.length >= 160, `nur ${ADULT.length}`);
  assert.ok(PARTY_WORDS.length >= 105, `nur ${PARTY_WORDS.length}`);
  for (const list of [ADULT, PARTY_WORDS]) {
    const count = { 1: 0, 2: 0, 3: 0 };
    for (const w of list) count[difficulty(w)]++;
    assert.ok(count[2] > 0 && count[3] > 0, JSON.stringify(count));
  }
});

test('TV: aussetzender Zeichner wird sofort übersprungen, ein getrennter abgewartet', async () => {
  globalThis.localStorage ??= undefined;
  const { run, players, stub } = await import('./stub-game.mjs');
  const def = (await import('../web/games/draw/tv.js')).default;
  for (const sitout of [true, false]) {
    const online = { p1: true, p2: true, p3: true };
    const away = {};
    const g = run(def, players(3), { rounds: 1 }, { connected: (id) => online[id], ctx: { isAway: (id) => !!away[id] }, patch: (game) => { game.head = stub; game.painter = stub; for (const k of ['renderAll', 'renderSide', 'setRowState', 'renderAway', 'buildCrowd', 'bubble']) game[k] = () => {}; } });
    g.advance(6000);
    const l = g.game.logic;
    const drawer = l.drawer;
    assert.ok(drawer);
    assert.ok(l.phase === 'choose' || l.phase === 'draw', l.phase);
    online[drawer] = false;
    if (sitout) away[drawer] = true;
    g.game.onPlayerLeft(drawer);
    g.advance(1000);
    const moved = l.phase === 'reveal' || l.drawer !== drawer;
    if (sitout) assert.ok(moved, 'kein 25-s-Warten');
    else assert.ok(!moved && g.game.awayUntil !== null, 'gesperrtes Handy: kurz warten');
    assert.equal(g.error, null);
  }
});

test('Schwierigkeit: jeder handverlesene Eintrag steht auch in einer Wortliste (keine verwaisten Begriffe)', async () => {
  const { LISTED } = await import('../web/games/draw/levels.js');
  const { DEFAULT_WORDS: all, ADULT } = await import('../web/games/draw/words.js');
  const known = new Set([...all, ...ADULT]);
  for (const [lvl, list] of Object.entries(LISTED)) {
    const orphans = list.filter((w) => !known.has(w));
    assert.deepEqual(orphans, [], `${lvl}: kommt nie dran`);
  }
});
