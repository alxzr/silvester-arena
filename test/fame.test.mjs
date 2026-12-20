import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyFame, parseFame, serializeFame, recordGame, recordMixWin, recordReaction, leaderboard, masters, titles,
  normName, entryFor, FAME_VERSION, MAX_NAMES, EVENING_GAP_MS, optionsKey,
} from '../web/tv/fame.js';

const H = 3600_000;
const players = [{ id: 's1', name: 'Anna' }, { id: 's2', name: 'Ben' }, { id: 's3', name: 'Cem' }];
const game = (data, gameId, order, now, extra = {}) => recordGame(data, {
  game: gameId,
  players,
  ranking: order.map((id, i) => ({ id, place: i + 1, scoreLabel: 'x', ...(extra.scores ? { score: extra.scores[i] } : {}) })),
  highlights: extra.highlights ?? [],
  optionsKey: extra.optionsKey,
}, now);

test('normName: Groß/Klein und Leerzeichen egal', () => {
  assert.equal(normName('  Anna  Lena '), 'anna lena');
  assert.equal(normName('ANNA'), normName('anna'));
  assert.equal(normName(null), '');
});

test('recordGame: Spiele, Siege je Spiel, Abende, Auszeichnungen', () => {
  const d = emptyFame(0);
  game(d, 'golf', ['s1', 's2', 's3'], 1000, { highlights: [{ id: 's2', icon: '🦅', title: 'Goldschnabel' }, { id: 'xx', title: 'Fremd' }] });
  game(d, 'golf', ['s2', 's1', 's3'], 2000);
  game(d, 'kork', ['s1', 's3', 's2'], 3000, { highlights: [{ id: 's2', icon: '🦅', title: 'Goldschnabel' }] });
  const anna = d.players.find((p) => p.key === 'anna');
  assert.equal(d.games, 3);
  assert.equal(anna.games, 3);
  assert.equal(anna.wins, 2);
  assert.equal(anna.evenings, 1);
  assert.deepEqual(anna.byGame, { golf: { played: 2, wins: 1 }, kork: { played: 1, wins: 1 } });
  const ben = d.players.find((p) => p.key === 'ben');
  assert.deepEqual(ben.awards, [{ title: 'Goldschnabel', icon: '🦅', n: 2 }]);
  // neuer Abend nach langer Pause
  game(d, 'golf', ['s3', 's1', 's2'], 3000 + EVENING_GAP_MS + 1);
  assert.equal(anna.evenings, 2);
  // Groß/Klein: „anna“ ist dieselbe Person, Schreibweise wird aktualisiert
  recordGame(d, { game: 'golf', players: [{ id: 'a', name: 'ANNA' }, { id: 'b', name: 'Ben' }], ranking: [{ id: 'a', place: 1 }, { id: 'b', place: 2 }] }, 4 * H + 5000);
  assert.equal(d.players.filter((p) => p.key === 'anna').length, 1);
  assert.equal(anna.name, 'ANNA');
  assert.equal(anna.wins, 3);
});

test('recordGame: Solo zählt nicht als Sieg, Gleichstand auf Platz 1 für alle', () => {
  const d = emptyFame(0);
  recordGame(d, { game: 'tiel', players: [players[0]], ranking: [{ id: 's1', place: 1 }] }, 1);
  assert.equal(d.players[0].games, 1);
  assert.equal(d.players[0].wins, 0);
  recordGame(d, { game: 'tiel', players, ranking: [{ id: 's1', place: 1 }, { id: 's2', place: 1 }, { id: 's3', place: 3 }] }, 2);
  assert.deepEqual(d.players.map((p) => p.wins), [1, 1, 0]);
  // unbrauchbare Ergebnisse ändern nichts
  assert.deepEqual(recordGame(d, { game: 'tiel', players, ranking: [] }, 3), []);
  assert.deepEqual(recordGame(d, { game: '../x', players, ranking: [{ id: 's1', place: 1 }] }, 3), []);
  assert.equal(d.games, 2);
});

test('Siegesmeilensteine als Neuigkeit', () => {
  const d = emptyFame(0);
  let news = [];
  for (let i = 0; i < 10; i++) news = news.concat(game(d, 'emoji', ['s1', 's2'], i));
  assert.deepEqual(news, ['🏆 5. Sieg für Anna!', '🏆 10. Sieg für Anna!']);
});

test('Rekorde: Richtung aus der Platzierung, je Spiel und Optionen, nur echte Verbesserung meldet', () => {
  const d = emptyFame(0);
  // mehr ist besser
  assert.deepEqual(game(d, 'emoji', ['s1', 's2'], 1, { scores: [12, 5], optionsKey: 'r5' }), []);
  assert.equal(d.records[0].value, 12);
  assert.equal(d.records[0].better, 'high');
  assert.deepEqual(game(d, 'emoji', ['s2', 's1'], 2, { scores: [11, 3], optionsKey: 'r5' }), []);
  const news = game(d, 'emoji', ['s2', 's1'], 3, { scores: [14, 3], optionsKey: 'r5' });
  assert.equal(news.length, 1);
  assert.match(news[0], /Neuer Rekord: Ben/);
  // andere Optionen = eigener Rekord
  game(d, 'emoji', ['s3', 's1'], 4, { scores: [4, 1], optionsKey: 'r3' });
  assert.equal(d.records.length, 2);
  // weniger ist besser (Schläge)
  game(d, 'golf', ['s1', 's2'], 5, { scores: [20, 31] });
  assert.equal(d.records.find((r) => r.game === 'golf').better, 'low');
  assert.equal(game(d, 'golf', ['s2', 's1'], 6, { scores: [18, 25] }).length, 1);
  // ohne score oder bei Gleichstand: kein Rekord
  const e = emptyFame(0);
  game(e, 'golf', ['s1', 's2'], 1);
  recordGame(e, { game: 'golf', players, ranking: [{ id: 's1', place: 1, score: 5 }, { id: 's2', place: 1, score: 5 }] }, 2);
  assert.equal(e.records.length, 0);
});

test('Party-Mix-Siege und Reaktionen', () => {
  const d = emptyFame(0);
  assert.deepEqual(recordMixWin(d, ['Anna']), ['🎉 Erster Party-Mix-Sieg für Anna!']);
  assert.deepEqual(recordMixWin(d, ['anna']), ['🎉 2. Party-Mix-Sieg für anna!']);
  recordReaction(d, 'Ben', 'Anna');
  recordReaction(d, 'Ben', 'ben'); // sich selbst zählt nicht
  recordReaction(d, 'Ben');
  const ben = d.players.find((p) => p.key === 'ben');
  assert.equal(ben.sent, 3);
  assert.equal(ben.cheered, 0);
  assert.equal(d.players.find((p) => p.key === 'anna').cheered, 1);
});

test('Bestenliste, Meister je Spiel, Titel', () => {
  const d = emptyFame(0);
  for (let i = 0; i < 4; i++) game(d, 'golf', ['s1', 's2', 's3'], i);
  game(d, 'kork', ['s2', 's1', 's3'], 10, { highlights: [{ id: 's3', title: 'Pech', icon: '🙈' }] });
  game(d, 'kork', ['s2', 's1', 's3'], 11);
  entryFor(d, 'Zuschauer', 12); // nur Reaktionen, nie gespielt
  const top = leaderboard(d);
  assert.deepEqual(top.map((p) => p.name), ['Anna', 'Ben', 'Cem']);
  const m = masters(d, ['golf', 'kork', 'draw']);
  assert.deepEqual(m.map((x) => [x.game, x.name, x.wins]), [['golf', 'Anna', 4], ['kork', 'Ben', 2]]);
  const t = titles(d);
  assert.deepEqual(t.get('anna').map((x) => x.title), ['Seriensieger']);
  assert.equal(t.has('cem'), false);
});

test('parseFame: kaputte Daten werden vertragen', () => {
  for (const raw of [null, '', '{kaputt', '[]', '42', 'null', JSON.stringify({ players: 'x', records: 5 })]) {
    const d = parseFame(raw, 7);
    assert.equal(d.v, FAME_VERSION);
    assert.deepEqual(d.players, []);
    assert.deepEqual(d.records, []);
  }
  const d = parseFame(JSON.stringify({
    v: 1,
    since: 'gestern',
    games: -5,
    players: [
      null,
      { name: '' },
      { name: 'Anna', games: '3', wins: 99, evenings: -1, sent: 1e12, byGame: { golf: { played: 2, wins: 5 }, '__proto__': { played: 1 }, 'x/y': { played: 1 } }, awards: [{ title: 'A', n: 2 }, { title: 'A', n: 3 }, { title: '' }, 'quatsch'] },
      { name: 'anna', games: 1, wins: 1, lastAt: 50 },
    ],
    records: [{ game: 'golf', key: 'golf|', value: 20, better: 'low', name: 'Anna' }, { game: 'golf', value: 'NaN', better: 'low', name: 'B' }, { game: 'kork', key: 'golf|x', value: 1, better: 'high', name: 'C' }],
  }), 9);
  assert.equal(d.games, 0);
  assert.equal(d.since, 9);
  assert.equal(d.players.length, 1, 'doppelte Namen werden zusammengeführt');
  const a = d.players[0];
  assert.equal(a.games, 4);
  assert.equal(a.wins, 4, 'nie mehr Siege als Spiele');
  assert.equal(a.evenings, 0);
  assert.equal(a.sent, 1e7);
  assert.equal(a.name, 'anna', 'jüngste Schreibweise');
  assert.deepEqual(Object.keys(a.byGame), ['golf']);
  assert.equal(a.byGame.golf.wins, 2);
  assert.equal(Object.getPrototypeOf(a.byGame), Object.prototype);
  assert.deepEqual(a.awards, [{ title: 'A', icon: '🏅', n: 2 }]);
  assert.deepEqual(d.records.map((r) => r.key), ['golf|']);
});

test('parseFame: Vorläufer ohne Version wird übernommen, neuere Version bleibt unangetastet', () => {
  const old = parseFame({ players: { Anna: { games: 2, wins: 1 }, Ben: 'kaputt' } }, 5);
  assert.equal(old.v, FAME_VERSION);
  assert.deepEqual(old.players.map((p) => [p.name, p.games, p.wins]), [['Anna', 2, 1], ['Ben', 0, 0]]);
  const future = parseFame({ v: FAME_VERSION + 1, players: [{ name: 'X', games: 1 }] });
  assert.equal(future.readOnly, true);
  assert.deepEqual(game(future, 'golf', ['s1', 's2'], 1), []);
  assert.equal(future.players.length, 0);
});

test('Rundreise und Größenlimit: älteste Namen werden verdrängt', () => {
  const d = emptyFame(0);
  for (let i = 0; i < MAX_NAMES + 15; i++) {
    recordGame(d, { game: 'golf', players: [{ id: 'a', name: `Name ${i}` }, { id: 'b', name: `Gast ${i}` }], ranking: [{ id: 'a', place: 1 }, { id: 'b', place: 2 }] }, 1000 + i);
  }
  assert.equal(d.players.length, MAX_NAMES);
  assert.ok(d.players.some((p) => p.name === `Name ${MAX_NAMES + 14}`), 'neueste bleiben');
  assert.ok(!d.players.some((p) => p.name === 'Name 0'), 'älteste fliegen');
  const back = parseFame(serializeFame(d));
  assert.deepEqual(back.players, d.players);
  // knappes Limit: wird kleiner, bleibt gültig, die neuesten bleiben
  const small = serializeFame(d, 3000);
  assert.ok(small.length <= 3000, `${small.length}`);
  const s = parseFame(small);
  assert.ok(s.players.length >= 1);
  assert.ok(s.players.some((p) => p.name === `Name ${MAX_NAMES + 14}`));
  assert.equal(JSON.parse(serializeFame({ ...emptyFame(1), readOnly: true })).readOnly, undefined);
});

test('Ruhmeshalle zeigt den Rekord der Standard-Optionen, nicht den jüngsten', () => {
  const def = { options: [{ key: 'secs', default: 120, choices: [{ value: 60 }, { value: 120 }] }] };
  assert.equal(optionsKey(def, {}), 'secs=120');
  assert.equal(optionsKey(def, { secs: 60 }), 'secs=60');
  assert.equal(optionsKey({ options: [{ key: 'rounds', default: 3, choices: [{ value: 3 }, { value: 5 }] }] }, { rounds: 2 }), 'rounds=2', 'roher Wert (Party-Mix)');
  const d = emptyFame(0);
  game(d, 'kork', ['s1', 's2'], 1, { scores: [142, 50], optionsKey: 'secs=120' });
  game(d, 'kork', ['s2', 's1'], 2, { scores: [38, 10], optionsKey: 'secs=60' });
  const [m] = masters(d, ['kork'], { kork: 'kork|secs=120' });
  assert.equal(m.record.value, 142);
  assert.equal(masters(d, ['kork'])[0].record.value, 38, 'ohne Standard-Schlüssel: jüngster');
});
