import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyFame, parseFame, serializeFame, recordGame, recordMixWin, recordReaction, leaderboard, masters, titles,
  normName, entryFor, FAME_VERSION, MAX_NAMES, EVENING_GAP_MS, optionsKey,
  recordSolo, soloLines, soloBetter, soloRecord, soloBoard, MAX_SOLO, importSolo,
} from '../web/tv/fame.js';
import { FameHall, soloCondition, splitLabel, shortUnit, FAME_PAGES } from '../web/tv/fame-page.js';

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
  assert.deepEqual(news, ['5. Sieg für Anna!', '10. Sieg für Anna!']);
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
  assert.deepEqual(recordMixWin(d, ['Anna']), ['Erster Party-Mix-Sieg für Anna!']);
  assert.deepEqual(recordMixWin(d, ['anna']), ['2. Party-Mix-Sieg für anna!']);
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
  assert.deepEqual(a.awards, [{ title: 'A', icon: 'star', n: 2 }]);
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

// ---- Solo-Rekorde ----------------------------------------------------------------------------
const solo = (data, gameId, score, now, { name = 'Anna', optionsKey: ok = 'rounds=8', label } = {}) => recordSolo(data, {
  game: gameId,
  optionsKey: ok,
  players: [{ id: 's1', name }],
  ranking: [{ id: 's1', place: 1, score, scoreLabel: label ?? `${score} Punkte` }],
}, now);

test('Solo-Rekord: erste Partie legt an, besser übertrifft, schlechter und gleich nicht', () => {
  const d = emptyFame(0);
  const first = solo(d, 'estimate', 12, 1000);
  assert.equal(first.status, 'first');
  assert.equal(first.prev, null);
  assert.deepEqual(d.solo, [{ key: 'estimate|rounds=8|solo', game: 'estimate', value: 12, better: 'high', name: 'Anna', label: '12 Punkte', at: 1000 }]);
  assert.deepEqual(soloLines(first), {
    status: 'first', title: 'Erster Solo-Rekord!', line: '12 Punkte – ab jetzt die Marke, die du knacken musst.',
    head: 'Erster Solo-Rekord!', today: '12 Punkte', best: null, note: 'Ab jetzt die Marke, die du knacken musst.',
  });

  const worse = solo(d, 'estimate', 9, 2000);
  assert.equal(worse.status, 'kept');
  assert.equal(d.solo[0].value, 12, 'schlechter: Rekord bleibt');
  assert.deepEqual(soloLines(worse), {
    status: 'kept', title: 'Dein Rekord: 12 Punkte', line: 'Heute: 9 Punkte',
    head: 'Dein Rekord bleibt stehen', today: '9 Punkte', best: { label: 'Dein Rekord', value: '12 Punkte', by: '' }, note: '',
  });

  const tie = solo(d, 'estimate', 12, 3000, { name: 'Ben' });
  assert.equal(tie.status, 'tie');
  assert.equal(d.solo[0].name, 'Anna', 'gleich: der alte Halter bleibt');
  assert.match(soloLines(tie).line, /genau wie der Rekord \(Anna, /);
  assert.equal(soloLines(tie).head, 'Rekord eingestellt!');
  assert.match(soloLines(tie).best.by, /^Anna, /, 'Gleichstand: fremder Halter mit Namen');

  const better = solo(d, 'estimate', 15, 4000, { name: 'Ben' });
  assert.equal(better.status, 'new');
  assert.equal(better.prev.value, 12);
  assert.equal(d.solo.length, 1);
  assert.deepEqual([d.solo[0].value, d.solo[0].name, d.solo[0].at], [15, 'Ben', 4000]);
  const lines = soloLines(better);
  assert.equal(lines.title, 'Neuer Solo-Rekord!');
  assert.match(lines.line, /^Heute: 15 Punkte – alter Rekord: 12 Punkte \(Anna, \d+\. .+ 1970\)$/, 'fremder Halter mit Name und Datum');
  assert.equal(lines.today, '15 Punkte');
  assert.deepEqual([lines.best.label, lines.best.value], ['Alter Rekord', '12 Punkte'], 'gleiche Einheit wie heute');
  assert.match(lines.best.by, /^Anna, /);
  // jemand anderes schafft ihn nicht: Halter mit Name und Datum, „Dein“ nur für den Halter selbst
  const other = soloLines(solo(d, 'estimate', 3, 5000, { name: 'Cem' }));
  assert.equal(other.title, 'Rekord: 15 Punkte');
  assert.match(other.line, /^Heute: 3 Punkte · Rekord hält Ben, /);
  assert.equal(soloLines(solo(d, 'estimate', 3, 5000, { name: ' BEN ' })).title, 'Dein Rekord: 15 Punkte', 'Name unabhängig von Schreibweise');
});

test('Solo-Rekord: übernommener Bestwert ohne Namen heißt „von früher“ (kein „Rekord hält früherer Rekord“)', () => {
  const take = () => {
    const d = emptyFame(0);
    assert.equal(importSolo(d, { game: 'kork', optsKey: 'time=30', value: 85, label: '85 Punkte' }), true);
    return d;
  };
  const kork = (d, score) => solo(d, 'kork', score, 1000, { optionsKey: 'time=30' });
  const kept = soloLines(kork(take(), 40));
  assert.deepEqual(kept, {
    status: 'kept', title: 'Rekord: 85 Punkte (von früher)', line: 'Heute: 40 Punkte',
    head: 'Der Rekord bleibt stehen', today: '40 Punkte', best: { label: 'Rekord', value: '85 Punkte', by: 'von früher' }, note: '',
  });
  const tie = soloLines(kork(take(), 85));
  assert.equal(tie.line, 'Heute: 85 Punkte – genau wie der Rekord von früher');
  const better = soloLines(kork(take(), 90));
  assert.equal(better.line, 'Heute: 90 Punkte – alter Rekord: 85 Punkte (von früher)');
  for (const l of [kept, tie, better]) assert.doesNotMatch(`${l.title} ${l.line}`, /früherer Rekord|hält/);
  assert.equal(better.best.by, 'von früher');
});

test('Solo-Rekord: Ergebnisbild bei negativem Wert und ohne Punkte (ui-plan 3A)', () => {
  const d = emptyFame(0);
  solo(d, 'estimate', 7, 1000);
  const neg = soloLines(solo(d, 'estimate', -2, 2000, { label: '−2 Punkte' }));
  assert.equal(neg.status, 'kept', 'negativ ist kein Rekord');
  assert.equal(neg.today, '−2 Punkte');
  assert.deepEqual(neg.best, { label: 'Dein Rekord', value: '7 Punkte', by: '' });
  const none = soloLines(solo(emptyFame(0), 'estimate', 0, 3000));
  assert.deepEqual([none.status, none.today, none.best], ['none', '0 Punkte', null]);
  assert.match(none.note, /nächsten Mal/);
});

test('Solo-Rekord: Minigolf umgekehrt – weniger Schläge sind besser', () => {
  const d = emptyFame(0);
  assert.equal(soloBetter('golf'), 'low');
  assert.equal(soloBetter('kork'), 'high');
  assert.equal(solo(d, 'golf', 24, 1, { optionsKey: 'holes=6&level=mixed', label: '24 Schläge' }).status, 'first');
  assert.equal(solo(d, 'golf', 27, 2, { optionsKey: 'holes=6&level=mixed' }).status, 'kept');
  const r = solo(d, 'golf', 21, 3, { optionsKey: 'holes=6&level=mixed', label: '21 Schläge' });
  assert.equal(r.status, 'new');
  assert.equal(soloRecord(d, 'golf', 'holes=6&level=mixed').value, 21);
  assert.equal(soloRecord(d, 'golf', 'holes=6&level=mixed').better, 'low');
});

test('Solo-Rekord: eigener Schlüssel je Einstellung, getrennt von Mehrspieler-Rekorden, Solo bleibt ohne Sieg', () => {
  const d = emptyFame(0);
  solo(d, 'golf', 20, 1, { optionsKey: 'holes=6&level=mixed' });
  assert.equal(solo(d, 'golf', 40, 2, { optionsKey: 'holes=12&level=mixed' }).status, 'first', 'andere Bahnenzahl: eigener Rekord');
  assert.equal(solo(d, 'golf', 25, 3, { optionsKey: 'holes=6&level=hard' }).status, 'first', 'andere Schwierigkeit: eigener Rekord');
  assert.equal(d.solo.length, 3);
  assert.deepEqual(d.records, [], 'keine Mehrspieler-Rekorde');
  // Mehrspieler-Partie: kein Solo-Eintrag, Solo-Partie über recordGame: kein Sieg, kein Mehrspieler-Rekord
  assert.equal(recordSolo(d, { game: 'golf', players, ranking: [{ id: 's1', place: 1, score: 3 }, { id: 's2', place: 2, score: 9 }] }, 4), null);
  const res = { game: 'golf', optionsKey: 'holes=6&level=mixed', players: [{ id: 's1', name: 'Anna' }], ranking: [{ id: 's1', place: 1, score: 18 }] };
  assert.deepEqual(recordGame(d, res, 5), []);
  assert.equal(d.players[0].wins, 0);
  assert.equal(d.players[0].games, 1);
  assert.deepEqual(d.records, []);
  assert.equal(soloRecord(d, 'golf', 'holes=6&level=mixed').value, 20, 'recordGame selbst fasst Solo-Rekorde nicht an (FameHall ruft recordSolo)');
  // ohne Zahl kein Solo-Rekord; „mehr ist besser“ mit 0: nichts angelegt
  assert.equal(recordSolo(d, { ...res, ranking: [{ id: 's1', place: 1 }] }), null);
  const zero = solo(d, 'fib', 0, 6);
  assert.equal(zero.status, 'none');
  assert.equal(soloLines(zero).title, 'Noch kein Solo-Rekord');
  assert.equal(soloRecord(d, 'fib', 'rounds=8'), null);
  // Ruhmeshalle: Standard-Einstellung bevorzugt, sonst der jüngste
  const board = soloBoard(d, ['golf', 'kork', 'fib'], { golf: 'golf|holes=6&level=mixed' });
  assert.deepEqual(board.map((r) => [r.game, r.value]), [['golf', 20]]);
  assert.equal(soloBoard(d, ['golf'])[0].key, 'golf|holes=6&level=hard|solo', 'ohne Standard: jüngster');
});

test('Solo-Rekord: alte Daten ohne Feld laden, kaputte Einträge fliegen, Rundreise', () => {
  const old = parseFame(JSON.stringify({ v: 1, since: 5, games: 3, players: [{ name: 'Anna', games: 3 }], records: [] }), 9);
  assert.deepEqual(old.solo, [], 'Stand bis 3.1: leere Liste');
  assert.equal(solo(old, 'emoji', 30, 10, { optionsKey: 'rounds=10&cat=all' }).status, 'first');
  const d = parseFame(JSON.stringify({
    v: 1,
    players: [],
    solo: [
      { key: 'golf|holes=6&level=mixed|solo', game: 'golf', value: 22, better: 'low', name: 'Anna', label: '22 Schläge', at: 4 },
      { key: 'golf|holes=6&level=mixed|solo', game: 'golf', value: 10, better: 'low', name: 'Doppelt', at: 5 },
      { key: 'golf|holes=6', game: 'golf', value: 3, better: 'low', name: 'Ohne Endung' },
      { key: 'kork|time=60|solo', game: 'kork', value: 9, better: 'low', name: 'Falsche Richtung' },
      { key: 'golf|x|solo', game: 'kork', value: 9, better: 'high', name: 'Fremder Schlüssel' },
      { key: 'kork|time=60|solo', game: 'kork', value: 'viel', better: 'high', name: 'X' },
      { key: 'kork|time=90|solo', game: 'kork', value: 51, better: 'high', name: '', at: 0 },
      null, 'quatsch',
    ],
  }));
  assert.deepEqual(d.solo.map((r) => [r.key, r.value, r.name]), [['golf|holes=6&level=mixed|solo', 22, 'Anna'], ['kork|time=90|solo', 51, '']]);
  const back = parseFame(serializeFame(d));
  assert.deepEqual(back.solo, d.solo);
  assert.match(soloLines(recordSolo(d, { game: 'kork', optionsKey: 'time=90', players: [{ id: 'a', name: 'Ben' }], ranking: [{ id: 'a', place: 1, score: 40, scoreLabel: '40 Punkte' }] }, 1)).line,
    /^Heute: 40 Punkte$/, 'übernommener Wert ohne Namen: kein Halter');
  // neuere App-Version: nichts schreiben
  const future = parseFame({ v: FAME_VERSION + 1 });
  assert.equal(solo(future, 'emoji', 30, 1), null);
});

test('Solo-Rekord: Obergrenzen – höchstens MAX_SOLO, die ältesten fliegen; Größenlimit kürzt auch Solo', () => {
  const d = emptyFame(0);
  for (let i = 0; i < MAX_SOLO + 10; i++) solo(d, 'estimate', 5, 100 + i, { optionsKey: `rounds=${i}` });
  assert.equal(d.solo.length, MAX_SOLO);
  assert.ok(!d.solo.some((r) => r.key === 'estimate|rounds=0|solo'), 'älteste fliegen');
  assert.ok(d.solo.some((r) => r.key === `estimate|rounds=${MAX_SOLO + 9}|solo`), 'neueste bleiben');
  const many = { ...emptyFame(0), solo: Array.from({ length: MAX_SOLO + 40 }, (_, i) => ({ key: `kork|time=${i}|solo`, game: 'kork', value: 1, better: 'high', name: 'A', at: i })) };
  assert.equal(parseFame(JSON.stringify(many)).solo.length, MAX_SOLO, 'beim Laden gekappt');
  const small = serializeFame(d, 2000);
  assert.ok(small.length <= 2000, `${small.length}`);
  const s = parseFame(small);
  assert.ok(s.solo.length >= 1 && s.solo.length < MAX_SOLO);
  assert.ok(s.solo.some((r) => r.key === `estimate|rounds=${MAX_SOLO + 9}|solo`), 'jüngster bleibt');
  // Namen und Solo zusammen zu groß: bleibt gültig, endet
  assert.ok(serializeFame(d, 10).length > 0);
});

test('Korkenknall: alter eigener Bestwert wandert in die Solo-Rekorde', () => {
  const store = new Map([['silvester-arena.kork.best.60', '37'], ['silvester-arena.kork.best.90', 'kaputt'], ['silvester-arena.other', 'x']]);
  const storage = {
    get length() { return store.size; },
    key: (i) => [...store.keys()][i] ?? null,
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  const hall = new FameHall(storage);
  assert.equal(soloRecord(hall.data, 'kork', 'time=60').value, 37);
  assert.equal(soloRecord(hall.data, 'kork', 'time=60').name, '');
  assert.equal(soloRecord(hall.data, 'kork', 'time=90'), null);
  assert.ok(!store.has('silvester-arena.kork.best.60'), 'nach dem Speichern gelöscht – nicht doppelt geführt');
  assert.ok(store.has('silvester-arena.other'));
  assert.equal(JSON.parse(store.get('silvester-arena.fame')).solo[0].value, 37);
  // besserer neuer Wert schlägt ihn; schlechterer alter Wert (z. B. aus einer zurückgespielten Sicherung) überschreibt nichts
  hall.recordGame({ game: 'kork', optionsKey: 'time=60', players: [{ id: 'a', name: 'Anna' }], ranking: [{ id: 'a', place: 1, score: 40, scoreLabel: '40 Punkte' }] });
  assert.equal(hall.soloResult.status, 'new');
  assert.match(hall.soloResult.line, /alter Rekord: 37 Punkte \(von früher\)/);
  // Solo-Zettel nur fürs Handy dessen, der allein gespielt hat – nicht für Nachzügler oder Zuschauer
  const res = [{ id: 'a', place: 1 }];
  assert.equal(hall.soloFor('a', res), hall.soloResult);
  assert.equal(hall.soloFor('b', res), null, 'währenddessen beigetreten: kein „Dein Rekord“ eines anderen');
  assert.equal(hall.soloFor('a', [...res, { id: 'b', place: 2 }]), null, 'Mehrspieler-Ergebnis: kein Zettel');
  store.set('silvester-arena.kork.best.60', '20');
  const again = new FameHall(storage);
  assert.equal(soloRecord(again.data, 'kork', 'time=60').value, 40);
  assert.ok(!store.has('silvester-arena.kork.best.60'));
  // Mehrspieler-Partie danach: kein Solo-Text mehr
  again.recordGame({ game: 'kork', optionsKey: 'time=60', players, ranking: [{ id: 's1', place: 1, score: 5 }, { id: 's2', place: 2, score: 3 }] });
  assert.equal(again.soloResult, null);
});

test('Solo-Rubrik: abweichende Einstellung als Kurztext', () => {
  const golf = { options: [
    { key: 'holes', label: 'Bahnen', choices: [{ value: 3, label: '3 (kurz)' }, { value: 6, label: '6' }, { value: 12, label: '12' }], default: 6 },
    { key: 'level', label: 'Schwierigkeit', choices: [{ value: 'mixed', label: 'Gemischt' }, { value: 'hard', label: 'Knifflig' }], default: 'mixed' },
  ] };
  assert.equal(soloCondition(golf, 'golf|holes=6&level=mixed|solo'), '');
  assert.equal(soloCondition(golf, 'golf|holes=12&level=hard|solo'), '12 Bahnen · Knifflig');
  assert.equal(soloCondition(golf, 'golf|holes=3&level=mixed|solo'), '3 Bahnen');
  assert.equal(soloCondition(golf, 'golf|holes=4&level=mixed|solo'), '4 Bahnen', 'Party-Mix-Wert ohne Auswahlknopf');
});

test('Ruhmeshalle: Rekordtext als große Zahl mit Einheit', () => {
  assert.deepEqual(splitLabel('23 Schläge'), { num: '23', unit: 'Schläge' });
  assert.deepEqual(splitLabel('1.234 Punkte'), { num: '1.234', unit: 'Punkte' });
  assert.deepEqual(splitLabel('-3 Punkte'), { num: '-3', unit: 'Punkte' });
  assert.deepEqual(splitLabel('', 7), { num: '7', unit: '' });
  assert.deepEqual(splitLabel('Gold'), { num: 'Gold', unit: '' }, 'ohne Zahl geht nichts verloren');
});

/** Bildschirm-Attrappe: kennt nur, ob gerade eine Ruhmeshalle darauf steht. */
const fakeScreen = () => ({
  innerHTML: '',
  querySelector(sel) { return sel === '.fame' && this.innerHTML.includes('<section class="fame ') ? {} : null; },
});
const hallGames = [{ id: 'golf', title: 'Minigolf', minPlayers: 1, options: [] }, { id: 'emoji', title: 'Emoji-Orakel', minPlayers: 1, options: [] }, { id: 'whowould', title: 'Wer würde', minPlayers: 3, options: [] }];
const memStore = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k), key: () => null, length: 0 }; };

test('Ruhmeshalle: zwei Seiten „Gemeinsam“ und „Allein-Rekorde“ mit Seitenzahl, Blättern, frisch geöffnet auf Seite 1', (t) => {
  const hall = new FameHall(memStore());
  t.after(() => clearTimeout(hall.flipTimer));
  assert.equal(hall.flip(1), false, 'ohne offene Halle wird nicht geblättert');
  hall.recordGame({ game: 'emoji', players: players.slice(0, 2), ranking: [{ id: 's1', place: 1, score: 9, scoreLabel: '9 Punkte' }, { id: 's2', place: 2, score: 4 }], optionsKey: '' });
  hall.recordGame({ game: 'golf', players: [players[2]], ranking: [{ id: 's3', place: 1, score: 23, scoreLabel: '23 Schläge' }], optionsKey: '' });
  const screen = fakeScreen();
  hall.render(screen, { room: { players: [] }, games: hallGames });
  assert.deepEqual(FAME_PAGES.map((p) => p.title), ['Gemeinsam', 'Allein-Rekorde']);
  assert.match(screen.innerHTML, /fame-p-shared/);
  assert.match(screen.innerHTML, /Seite 1 \/ 2/);
  assert.match(screen.innerHTML, /<span class="fn-tab on" aria-current="page">Gemeinsam/);
  assert.match(screen.innerHTML, /Bleibt über alle Abende – Bilder und Sprüche sind nur Andenken für heute/);
  assert.doesNotMatch(screen.innerHTML, /<b>0<\/b>Siege/, 'kein „0 Siege“ für Cem (nur allein gespielt)');
  assert.ok(hall.flipTimer, 'blättert von selbst, weil es Allein-Rekorde gibt');
  // Blättern: Allein-Rekorde mit großer Zahl, Einheit und Name
  assert.equal(hall.flip(1), true);
  assert.match(screen.innerHTML, /fame-p-solo/);
  assert.match(screen.innerHTML, /Seite 2 \/ 2/);
  assert.match(screen.innerHTML, /<td class="fs-val"><b>23<\/b> <span>Schläge<\/span><\/td>[\s\S]*Cem/);
  // erneutes Zeichnen bei offener Halle (Abgleich) bleibt auf Seite 2, ringsum geht es zurück zu Seite 1
  hall.render(screen, { room: { players: [] }, games: hallGames });
  assert.match(screen.innerHTML, /Seite 2 \/ 2/);
  hall.flip(1);
  assert.match(screen.innerHTML, /Seite 1 \/ 2/);
  hall.flip(-1);
  assert.match(screen.innerHTML, /Seite 2 \/ 2/);
  // geschlossen und neu geöffnet → wieder Seite 1
  screen.innerHTML = '';
  hall.render(screen, { room: { players: [] }, games: hallGames });
  assert.match(screen.innerHTML, /Seite 1 \/ 2/);
});

test('Ruhmeshalle: leere Rubrik erklärt sich statt Nullwerte; ganz leere Halle bleibt eine Seite', (t) => {
  const hall = new FameHall(memStore());
  t.after(() => clearTimeout(hall.flipTimer));
  const screen = fakeScreen();
  hall.render(screen, { room: { players: [] }, games: hallGames });
  assert.match(screen.innerHTML, /fame-empty/);
  assert.doesNotMatch(screen.innerHTML, /Seite 1/);
  assert.equal(hall.flipTimer, null);
  hall.recordGame({ game: 'emoji', players: players.slice(0, 2), ranking: [{ id: 's1', place: 1 }, { id: 's2', place: 2 }], optionsKey: '' });
  screen.innerHTML = '';
  hall.render(screen, { room: { players: [] }, games: hallGames });
  assert.equal(hall.flipTimer, null, 'keine Fahrt zur leeren Seite');
  hall.flip(1);
  assert.match(screen.innerHTML, /Noch kein Bestwert allein\. Wer Minigolf, Emoji-Orakel oder ein anderes Spiel allein spielt/);
});

test('Ruhmeshalle: verständliche Kurzform der Einheit für enge Kacheln, Unbekanntes bleibt ganz', (t) => {
  assert.equal(shortUnit('Punkte'), 'Pkt.');
  assert.equal(shortUnit('Punkt'), 'Pkt.');
  assert.equal(shortUnit('Schläge'), 'Schl.');
  assert.equal(shortUnit('Körner'), 'Körner');
  assert.equal(shortUnit(''), '');
  const hall = new FameHall(memStore());
  t.after(() => clearTimeout(hall.flipTimer));
  hall.recordGame({ game: 'golf', players: players.slice(0, 2), ranking: [{ id: 's1', place: 1, score: 23, scoreLabel: '23 Schläge' }, { id: 's2', place: 2, score: 30 }], optionsKey: '' });
  const screen = fakeScreen();
  hall.render(screen, { room: { players: [] }, games: hallGames });
  assert.match(screen.innerHTML, /<b class="fr-num">23<\/b> <span class="fr-unit"><span class="fu-full">Schläge<\/span><span class="fu-short">Schl\.<\/span><\/span><\/span><span class="fr-name">Anna<\/span>/);
});
