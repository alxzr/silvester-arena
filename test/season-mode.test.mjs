// Silvester-Modus in den Spielen (Review D Nr. 1 und 10, Review E S2): „Aus“ = neutrale Party-App.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seasonInfo, silvesterQuota, seasonPool, levelOf } from '../web/games/kit/season.js';
import { plural } from '../web/games/kit/plural.js';
import { pickStatements } from '../web/games/confess/logic.js';
import { STATEMENTS } from '../web/games/confess/statements.js';
import { chooseFacts, pickFacts } from '../web/games/fib/logic.js';
import { FACTS } from '../web/games/fib/facts.js';
import { markUsed, resetUsed } from '../web/core/used-store.js';
import { PUZZLES } from '../web/games/emoji/puzzles.js';
import { QUESTIONS } from '../web/games/estimate/questions.js';
import { FUNNY, SILVESTER_CATS, XMAS_CATS } from '../web/games/slk/categories.js';
import { NEUTRAL_WORDS, DEFAULT_WORDS, SILVESTER_WORDS } from '../web/games/draw/words.js';
import { makeRng } from '../web/shared/util.js';

const JULY = new Date(2026, 6, 15);
const DEC = new Date(2026, 11, 10);
const isSil = (f) => f.c === 'silvester';

test('seasonInfo: Kontext entscheidet, fehlender Modus gilt als „auto“', () => {
  assert.deepEqual(seasonInfo({ season: true, seasonMode: 'off' }, JULY), { season: true, level: 'season', xmas: true });
  assert.deepEqual(seasonInfo({ season: false, seasonMode: 'off' }, JULY), { season: false, level: 'off', xmas: false });
  assert.deepEqual(seasonInfo({ season: false, seasonMode: 'auto' }, JULY), { season: false, level: 'auto', xmas: false });
  assert.deepEqual(seasonInfo({ season: false }, JULY), { season: false, level: 'auto', xmas: false });
  assert.equal(seasonInfo({ season: false, seasonMode: 'quatsch' }, JULY).level, 'auto');
  // Weihnachten: in der Saison oder im Dezember
  assert.equal(seasonInfo({ season: false, seasonMode: 'off' }, DEC).xmas, true);
  assert.equal(seasonInfo({ season: false, seasonMode: 'auto' }, DEC).xmas, true);
  assert.equal(levelOf(true), 'season');
  assert.equal(levelOf(false), 'auto');
  assert.equal(levelOf('off'), 'off');
});

test('silvesterQuota: Saison n, „auto“ gelegentlich eine, „Aus“ nie', () => {
  assert.equal(silvesterQuota('season', 4, 0.3, () => 0.99), 4);
  assert.equal(silvesterQuota(true, 4, 0.3, () => 0.99), 4);
  assert.equal(silvesterQuota('auto', 4, 0.3, () => 0.1), 1);
  assert.equal(silvesterQuota('auto', 4, 0.3, () => 0.5), 0);
  assert.equal(silvesterQuota(false, 4, 0.3, () => 0.1), 1);
  assert.equal(silvesterQuota('off', 4, 0.3, () => 0), 0);
});

test('seasonPool: „Aus“ ohne Silvester, Weihnachten nur mit xmas', () => {
  const off = seasonInfo({ season: false, seasonMode: 'off' }, JULY);
  assert.ok(seasonPool(PUZZLES, off).every((p) => !p.s && !p.xmas));
  assert.ok(seasonPool(QUESTIONS, off).every((q) => !q.s));
  assert.ok(seasonPool(STATEMENTS, off).every((x) => !x.s));
  const auto = seasonInfo({ season: false, seasonMode: 'auto' }, JULY);
  assert.ok(seasonPool(PUZZLES, auto).some((p) => p.s), 'auto: Silvester-Rätsel bleiben im Pool (gelegentlich eins)');
  assert.ok(seasonPool(PUZZLES, auto).every((p) => !p.xmas), 'Juli: keine Weihnachtsrätsel');
  assert.ok(seasonPool(PUZZLES, seasonInfo({ season: false }, DEC)).some((p) => p.xmas), 'Dezember: Weihnachten erlaubt');
});

test('Hand aufs Herz: bei „Aus“ keine Silvester-Aussage, auch wenn der Zufall eine wollte', () => {
  for (let seed = 1; seed < 60; seed++) {
    const picked = pickStatements(STATEMENTS, 15, { spicy: true, season: 'off', rng: makeRng(seed) });
    assert.equal(picked.filter((x) => x.s).length, 0);
    assert.equal(picked.length, 15);
  }
});

test('Wer von uns: Quote 0 bei „Aus“, 1 bei „auto“ (15 Runden)', async (t) => {
  const mod = await import('../web/games/whowould/tv.js').catch(() => null);
  if (!mod) return t.skip('tv.js braucht Browser-Module');
  const { PROMPTS } = await import('../web/games/whowould/prompts.js');
  const off = mod.pickPrompts(PROMPTS, 15, { spicy: true, season: 'off' }, makeRng(3));
  assert.equal(off.filter((p) => p.s).length, 0);
  const auto = mod.pickPrompts(PROMPTS, 15, { spicy: true, season: false }, makeRng(3));
  assert.equal(auto.filter((p) => p.s).length, 1);
});

test('Emoji-Orakel: „Aus“ → kein Silvester-Rätsel', async (t) => {
  const mod = await import('../web/games/emoji/tv.js').catch(() => null);
  if (!mod) return t.skip('tv.js braucht Browser-Module');
  for (let seed = 1; seed < 40; seed++) assert.equal(mod.pickPuzzles(15, 'all', 'off', makeRng(seed)).filter((p) => p.s).length, 0);
});

test('Flunkerfakten: außerhalb der Saison höchstens 1 Silvester-Fakt, auch nach vielen Partien (Review E S2)', () => {
  for (const [level, max] of [['auto', 1], ['off', 0]]) {
    resetUsed();
    const rng = makeRng(7);
    let worst = 0;
    for (let game = 0; game < 300; game++) {
      const facts = chooseFacts(FACTS, 8, { season: level, rng });
      assert.equal(facts.length, 8);
      assert.equal(new Set(facts).size, 8);
      worst = Math.max(worst, facts.filter(isSil).length);
      markUsed('fib', facts.map((f) => f.s));
    }
    assert.ok(worst <= max, `${level}: bis zu ${worst} Silvester-Fakten`);
  }
  // In der Saison weiter ein Viertel
  resetUsed();
  const season = chooseFacts(FACTS, 12, { season: 'season', rng: makeRng(2) });
  assert.equal(season.filter(isSil).length, 3);
  resetUsed();
});

test('Flunkerfakten pickFacts: kein Silvester-Lückenfüller außerhalb der Saison', () => {
  // Pool mit fast nur Silvester-Fakten: früher wurde damit aufgefüllt
  const sil = FACTS.filter(isSil).slice(0, 6);
  const rest = FACTS.filter((f) => !isSil(f)).slice(0, 10);
  for (let seed = 1; seed < 30; seed++) {
    const picked = pickFacts([...sil, ...rest], 8, { season: 'auto', rng: makeRng(seed) });
    assert.ok(picked.filter(isSil).length <= 1);
    assert.equal(pickFacts([...sil, ...rest], 8, { season: 'off', rng: makeRng(seed) }).filter(isSil).length, 0);
  }
});

test('Stadt, Land, Knall und Malen & Raten: Silvester-Kategorien/-Wörter markiert', () => {
  for (const c of [...SILVESTER_CATS, ...XMAS_CATS]) assert.ok(FUNNY.includes(c), c);
  for (const c of FUNNY) if (/Silvester|Neujahr|Weihnacht/.test(c)) assert.ok(SILVESTER_CATS.has(c) || XMAS_CATS.has(c), c);
  const sil = SILVESTER_WORDS.split(/\s+/).filter(Boolean);
  assert.ok(NEUTRAL_WORDS.length >= 350 && NEUTRAL_WORDS.length < DEFAULT_WORDS.length);
  assert.ok(NEUTRAL_WORDS.every((w) => !sil.includes(w)));
});

test('Inhalte: allgemeine Party-Themen ohne Silvester-Kennzeichen, Mond einheitlich', () => {
  for (const q of ['Wie viel Druck herrscht ungefähr in einer Flasche Champagner?', 'Bei wie viel Grad Celsius schmilzt Blei?', 'Wie viele Liter passen in eine Magnum-Flasche Sekt?']) {
    assert.ok(!QUESTIONS.find((x) => x.q === q).s, q);
  }
  const moon = QUESTIONS.find((q) => q.q === 'Welchen Durchmesser hat der Mond?').a;
  const fact = FACTS.find((f) => f.s.startsWith('Australien ist von Ost nach West breiter als der Mond'));
  assert.match(fact.x, new RegExp(`${moon} km`));
  assert.ok(!PUZZLES.some((p) => p.c === 'Filmfigur'));
});

test('plural: Ein- und Mehrzahl, typografisches Minus', () => {
  assert.equal(plural(1, 'Punkt', 'Punkte'), '1 Punkt');
  assert.equal(plural(0, 'Punkt', 'Punkte'), '0 Punkte');
  assert.equal(plural(2, 'Korn', 'Körner'), '2 Körner');
  assert.equal(plural(-1, 'Punkt', 'Punkte'), '−1 Punkt');
  assert.equal(plural(-3, 'Punkt', 'Punkte'), '−3 Punkte');
});
