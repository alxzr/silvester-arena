import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planMix, Mix, MIX_OPTIONS, MIX_LABELS, MIX_MIN_PICK, cleanMixOff, mixWinners } from '../web/core/mix.js';
import { makeRng } from '../web/shared/util.js';

const GAMES = [
  { id: 'golf', minPlayers: 1, maxPlayers: 4 },
  { id: 'draw', minPlayers: 2, maxPlayers: 4 },
  { id: 'confess', minPlayers: 3, maxPlayers: 4 },
  { id: 'estimate', minPlayers: 1, maxPlayers: 4 },
];

test('Plan: nur passende Spiele, erst alle verschieden, keine direkte Wiederholung', () => {
  for (let seed = 1; seed < 30; seed++) {
    const plan = planMix(GAMES, 2, 7, makeRng(seed)).map((e) => e.game);
    assert.equal(plan.length, 7);
    assert.ok(!plan.includes('confess'), 'confess braucht 3');
    assert.equal(new Set(plan.slice(0, 3)).size, 3);
    for (let i = 1; i < plan.length; i++) assert.notEqual(plan[i], plan[i - 1]);
  }
});

test('Plan: kurze Optionen, leer wenn nichts passt', () => {
  const plan = planMix(GAMES, 4, 3, makeRng(3));
  for (const e of plan) assert.deepEqual(e.options, MIX_OPTIONS[e.game]);
  assert.deepEqual(planMix([{ id: 'x', minPlayers: 3, maxPlayers: 4 }], 1, 3), []);
});

test('Mix passt sich an, wenn Spieler gehen', () => {
  const m = new Mix([{ game: 'golf' }, { game: 'confess' }, { game: 'draw' }]);
  m.next();
  assert.equal(m.adapt(GAMES, 4), false);
  assert.equal(m.adapt(GAMES, 2, makeRng(1)), true);
  assert.equal(m.total, 3);
  assert.notEqual(m.plan[1].game, 'confess');
  assert.equal(m.plan[2].game, 'draw');
  m.adapt([{ id: 'golf', minPlayers: 3, maxPlayers: 4 }], 1);
  assert.equal(m.total, 1); // nichts passt mehr → Rest gestrichen
  assert.equal(m.done, true);
});

test('Mix: Spielerzahl 0 (alle setzen aus) streicht nichts', () => {
  const m = new Mix([{ game: 'golf' }, { game: 'confess' }, { game: 'draw' }]);
  m.next();
  assert.equal(m.adapt(GAMES, 0), false);
  assert.deepEqual(m.plan.map((e) => e.game), ['golf', 'confess', 'draw']);
  assert.equal(m.done, false);
});

test('Mix: Vorschau verändert den Plan nicht; adapt übernimmt danach genau die angezeigten Ersatzspiele', () => {
  const m = new Mix([{ game: 'golf' }, { game: 'confess' }, { game: 'draw' }]);
  m.next();
  const before = m.plan;
  assert.equal(m.preview(GAMES, 0), before, 'bei 0 der unveränderte Plan');
  const shown = m.preview(GAMES, 2, makeRng(1));
  assert.equal(m.plan, before, 'Plan unverändert');
  assert.notEqual(shown[1].game, 'confess');
  assert.equal(m.preview(GAMES, 2, makeRng(99)), shown, 'gleicher Stand → gleiche Vorschau');
  assert.equal(m.adapt(GAMES, 2, makeRng(42)), true);
  assert.deepEqual(m.plan.map((e) => e.game), shown.map((e) => e.game));
  // Vorschau mit 4 Spielern braucht keinen Ersatz
  const m2 = new Mix([{ game: 'golf' }, { game: 'confess' }]);
  assert.deepEqual(m2.preview(GAMES, 4).map((e) => e.game), ['golf', 'confess']);
});

test('Mix: Ablauf mit peek/done', () => {
  const m = new Mix([{ game: 'a' }, { game: 'b' }]);
  assert.equal(m.peek().game, 'a');
  assert.equal(m.next().game, 'a');
  assert.equal(m.done, false);
  assert.equal(m.peek().game, 'b');
  assert.equal(m.next().game, 'b');
  assert.equal(m.done, true);
  assert.equal(m.next(), null);
});

test('Plan mit Auswahl: abgewählte Spiele kommen nie vor, Wiederholung erst nach allen anderen', () => {
  for (let seed = 1; seed < 40; seed++) {
    const plan = planMix(GAMES, 4, 7, makeRng(seed), ['golf', 'confess', 'nope']).map((e) => e.game);
    assert.equal(plan.length, 7);
    assert.ok(plan.every((g) => g === 'golf' || g === 'confess'), plan.join());
    for (let i = 1; i < plan.length; i++) assert.notEqual(plan[i], plan[i - 1]);
    // drei Spiele ausgewählt, fünf gespielt: die ersten drei sind alle verschieden
    const three = planMix(GAMES, 4, 5, makeRng(seed), new Set(['golf', 'draw', 'estimate'])).map((e) => e.game);
    assert.equal(new Set(three.slice(0, 3)).size, 3);
    assert.ok(!three.includes('confess'));
  }
});

test('Plan mit Auswahl: unpassende ausgewählte Spiele fallen weg, leere Auswahl = leer', () => {
  const plan = planMix(GAMES, 2, 3, makeRng(2), ['confess', 'draw']).map((e) => e.game);
  assert.deepEqual(plan, ['draw', 'draw', 'draw']); // confess braucht 3 Spieler
  assert.deepEqual(planMix(GAMES, 2, 3, makeRng(2), ['confess']), []);
  assert.deepEqual(planMix(GAMES, 2, 3, makeRng(2), []), []);
  assert.equal(planMix(GAMES, 2, 3, makeRng(2), null).length, 3); // null = alle
});

test('Mix mit Auswahl: Ersatzspiele nur aus der Auswahl', () => {
  const m = new Mix([{ game: 'golf' }, { game: 'confess' }, { game: 'confess' }], ['golf', 'confess', 'estimate']);
  m.next();
  assert.equal(m.adapt(GAMES, 2, makeRng(4)), true);
  assert.ok(m.plan.slice(1).every((e) => ['golf', 'estimate'].includes(e.game)), JSON.stringify(m.plan));
});

test('Abwahl-Liste wird bereinigt: mindestens zwei Spiele bleiben', () => {
  assert.deepEqual(cleanMixOff(GAMES, ['golf', 'golf', 'xx']), ['golf']);
  assert.deepEqual(cleanMixOff(GAMES, ['golf', 'draw']), ['golf', 'draw']);
  assert.deepEqual(cleanMixOff(GAMES, ['golf', 'draw', 'confess']), []); // nur eins übrig → ungültig
  assert.deepEqual(cleanMixOff(GAMES, 'golf'), []);
  assert.equal(MIX_MIN_PICK, 2);
  assert.ok(GAMES.every((g) => typeof (MIX_LABELS[g.id] ?? g.id) === 'string'));
});

test('Party-Mix-Sieg: nach den im Mix geholten Punkten, nur Mitspieler des Mix', () => {
  // Anna führt den Abend, spielt den Mix aber nicht mit; Ben holt im Mix am meisten
  const players = [{ id: 'anna', total: 40 }, { id: 'ben', total: 25 }, { id: 'cem', total: 30 }];
  const start = new Map([['anna', 40], ['ben', 5], ['cem', 14]]);
  assert.deepEqual(mixWinners(players, start, new Set(['ben', 'cem'])), ['ben']);
  // Gleichstand im Mix → beide
  assert.deepEqual(mixWinners(players, new Map([['anna', 40], ['ben', 10], ['cem', 15]]), new Set(['ben', 'cem'])), ['ben', 'cem']);
  // Wer erst im Mix dazukam, startet bei 0
  assert.deepEqual(mixWinners([{ id: 'neu', total: 12 }, { id: 'ben', total: 20 }], new Map([['ben', 10]]), new Set(['neu', 'ben'])), ['neu']);
  assert.deepEqual(mixWinners(players, new Map(players.map((p) => [p.id, p.total])), new Set(['ben'])), []);
});

test('Mix-Einstellungen: Harmlos setzt die Schärfe, Kurz weniger Runden; Standard wie bisher, Reihenfolge unverändert', async () => {
  const { mixOptions, mixSettings, MIX_SHORT } = await import('../web/core/mix.js');
  assert.deepEqual(mixSettings(null), { tone: 'spicy', length: 'normal' });
  assert.deepEqual(mixSettings({ tone: 'x', length: 'short' }), { tone: 'spicy', length: 'short' });
  for (const id of Object.keys(MIX_OPTIONS)) assert.deepEqual(mixOptions(id), MIX_OPTIONS[id], `${id}: Standard wie bisher`);
  assert.equal(mixOptions('confess', { tone: 'mild' }).spice, 'mild');
  assert.equal(mixOptions('whowould', { tone: 'mild' }).spice, 'mild');
  assert.equal(mixOptions('estimate', { tone: 'mild' }).spice, undefined, 'nur Spiele mit Schärfe');
  for (const [id, short] of Object.entries(MIX_SHORT)) {
    assert.ok(mixOptions(id, { length: 'short' }).rounds < MIX_OPTIONS[id].rounds, `${id}: kürzer`);
    assert.equal(mixOptions(id, { length: 'short' }).rounds, short.rounds);
  }
  const a = planMix(GAMES, 4, 5, makeRng(7)).map((e) => e.game);
  const b = planMix(GAMES, 4, 5, makeRng(7), null, { tone: 'mild', length: 'short' }).map((e) => e.game);
  assert.deepEqual(a, b, 'gleiche Reihenfolge');
  const m = new Mix([{ game: 'confess' }], null, { tone: 'mild' });
  m.adapt(GAMES, 2, makeRng(1)); // confess passt nicht mehr → Ersatz mit denselben Einstellungen
  assert.equal(m.settings.tone, 'mild');
});

test('Kurze Mix-Runden nehmen die Spiele an (auch unterhalb ihrer Auswahl)', async () => {
  globalThis.location ??= { search: '' };
  const { MIX_SHORT } = await import('../web/core/mix.js');
  const { gameById } = await import('../web/games/tv-registry.js');
  for (const [id, short] of Object.entries(MIX_SHORT)) {
    const def = gameById(id);
    const choices = def.options.find((o) => o.key === 'rounds').choices.map((c) => c.value);
    if (!choices.includes(short.rounds)) {
      // Rundenzahl außerhalb der Auswahl: Das Spiel muss sie trotzdem übernehmen (Prüfung im Konstruktor,
      // entweder ausdrücklich über MIX_SHORT oder – wie Stadt, Land, Knall – über einen freien Bereich ab 1)
      const src = await import('node:fs').then((fs) => fs.readFileSync(new URL(`../web/games/${id}/tv.js`, import.meta.url), 'utf8'));
      assert.match(src, new RegExp(`MIX_SHORT\\.${id}\\.rounds|n >= 1 &&`), id);
    }
  }
});
