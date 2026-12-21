// Abstimmung über das nächste Spiel: Auswahl der drei, Auszählung, Gleichstand/Los, Randfälle (web/core/vote.js)
// und der Ablauf am TV ohne Bildschirm (web/tv/vote.js mit echtem Raum und Uhren-Attrappe).
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Vote, VOTE_MS, REVEAL_MS, canVote, pickCandidates, tally, fitsCount } from '../web/core/vote.js';
import { VoteHost, outcome as tvOutcome, ACTS } from '../web/tv/vote.js';
import { Room } from '../web/core/room.js';
import { makeRng } from '../web/shared/util.js';

const GAMES = [
  { id: 'a', title: 'Alpha', kind: 'quiz', minPlayers: 1, maxPlayers: 4, duration: { rounds: 5, round: 60 } },
  { id: 'b', title: 'Beta', kind: 'action', minPlayers: 2, maxPlayers: 4 },
  { id: 'c', title: 'Gamma', kind: 'social', minPlayers: 3, maxPlayers: 4, options: [{ key: 'rounds', default: 5, choices: [{ value: 5 }, { value: 10 }] }] },
  { id: 'd', title: 'Delta', kind: 'skill', minPlayers: 1, maxPlayers: 2 },
  { id: 'e', title: 'Epsilon', kind: 'creative', minPlayers: 1, maxPlayers: 4 },
];
const fixed = (v) => () => v; // „Zufall“, der immer denselben Wert liefert

test('Auswahl: nur passende Spiele, höchstens drei, ohne Doppelte', () => {
  for (let seed = 1; seed < 40; seed++) {
    const ids = pickCandidates(GAMES, 3, {}, makeRng(seed));
    assert.equal(ids.length, 3);
    assert.equal(new Set(ids).size, 3);
    for (const id of ids) assert.ok(fitsCount(GAMES.find((g) => g.id === id), 3), `${id} passt zu 3`);
    assert.ok(!ids.includes('d'), 'Delta geht nur bis 2');
  }
});

test('Auswahl: heute noch nicht gespielte zuerst, dann die am wenigsten gespielten', () => {
  for (let seed = 1; seed < 40; seed++) {
    const ids = pickCandidates(GAMES, 3, { a: 2, b: 1, e: 0 }, makeRng(seed));
    assert.deepEqual([...ids].sort(), ['b', 'c', 'e'], 'a ist am häufigsten gespielt und fällt raus');
    assert.deepEqual(ids.slice(0, 2).sort(), ['c', 'e'], 'ungespielte vorn');
  }
  // Zufall unter Gleichen: verschiedene Saaten ergeben verschiedene Dreier
  const seen = new Set();
  for (let seed = 1; seed < 60; seed++) seen.add(pickCandidates(GAMES, 2, {}, makeRng(seed)).slice().sort().join(''));
  assert.ok(seen.size > 1);
});

test('Auswahl: weniger als zwei passende → keine Abstimmung; genau zwei → zwei Zettel', () => {
  const two = [GAMES[1], GAMES[2], GAMES[3]]; // bei 1 Person passt nur Delta
  assert.deepEqual(pickCandidates(two, 1), []);
  assert.equal(canVote(two, 1), false);
  assert.equal(canVote(two, 2), true); // Beta, Delta
  assert.deepEqual(pickCandidates(two, 2, {}, fixed(0)).sort(), ['b', 'd']);
  assert.equal(canVote(GAMES, 0), false, 'niemand aktiv');
});

test('Auszählung: Mehrheit gewinnt, Stimmen Inaktiver und für Fremdes zählen nicht', () => {
  const votes = new Map([['s1', 'a'], ['s2', 'a'], ['s3', 'b'], ['s9', 'b'], ['s4', 'zzz']]);
  const r = tally(['a', 'b', 'c'], votes, ['s1', 's2', 's3', 's4']);
  assert.equal(r.winner, 'a');
  assert.deepEqual(r.counts, { a: 2, b: 1, c: 0 });
  assert.equal(r.tie, false);
  assert.equal(r.empty, false);
});

test('Auszählung: Gleichstand → Los unter den Gleichauf liegenden (einspeisbarer Zufall)', () => {
  const votes = { s1: 'a', s2: 'c', s3: 'b' };
  const voters = ['s1', 's2', 's3'];
  const low = tally(['a', 'b', 'c'], votes, voters, () => true, fixed(0));
  const high = tally(['a', 'b', 'c'], votes, voters, () => true, fixed(0.999));
  assert.equal(low.tie, true);
  assert.deepEqual(low.top, ['a', 'b', 'c']);
  assert.equal(low.winner, 'a');
  assert.equal(high.winner, 'c');
  // nur die Gleichauf liegenden kommen ins Los
  const two = tally(['a', 'b', 'c'], { s1: 'a', s2: 'c', s3: 'c', s4: 'a', s5: 'b' }, ['s1', 's2', 's3', 's4', 's5'], () => true, fixed(0.999));
  assert.deepEqual(two.top, ['a', 'c']);
  assert.equal(two.winner, 'c');
});

test('Auszählung: niemand hat gewählt → Los unter den dreien; passt keins mehr → kein Sieger', () => {
  const r = tally(['a', 'b', 'c'], new Map(), ['s1'], () => true, fixed(0.5));
  assert.equal(r.empty, true);
  assert.equal(r.tie, false);
  assert.equal(r.winner, 'b');
  assert.equal(tally(['a', 'b'], { s1: 'a' }, ['s1'], () => false).winner, null);
});

test('Auszählung: Stimmen für ein Spiel, das nicht mehr passt, verfallen – Mehrheit unter den passenden', () => {
  const votes = { s1: 'c', s2: 'c', s3: 'a' };
  const r = tally(['a', 'b', 'c'], votes, ['s1', 's2', 's3'], (id) => id !== 'c');
  assert.equal(r.winner, 'a');
  assert.equal(r.counts.c, 2, 'Anzeige zeigt die Stimmen trotzdem');
});

test('Vote: Wahl ändern, Unbekanntes ablehnen, Inaktive streichen, alle gewählt', () => {
  const v = new Vote(['a', 'b', 'c'], { now: 1000 });
  assert.equal(v.left(1000), VOTE_MS);
  assert.equal(v.left(1000 + VOTE_MS + 5), 0);
  assert.equal(v.choose('s1', 'a'), true);
  assert.equal(v.choose('s1', 'a'), false, 'Wiederholung ändert nichts');
  assert.equal(v.choose('s1', 'b'), true, 'umentscheiden');
  assert.equal(v.choose('s2', 'x'), false);
  assert.equal(v.allIn(['s1', 's2']), false);
  assert.equal(v.choose('s2', 'c'), true);
  assert.equal(v.allIn(['s1', 's2']), true);
  assert.equal(v.allIn([]), false, 'niemand aktiv ist nicht „alle gewählt“');
  assert.equal(v.prune(['s1']), true);
  assert.deepEqual([...v.votes], [['s1', 'b']]);
  assert.equal(v.prune(['s1']), false);
  assert.equal(v.close(['s1'], () => true), 'b');
  assert.equal(v.phase, 'reveal');
  assert.equal(v.choose('s1', 'a'), false, 'nach dem Schluss keine Stimmen mehr');
});

test('Vote: neues Los, wenn der Sieger nicht mehr passt (Stimmen entscheiden dann nicht mehr)', () => {
  const v = new Vote(['a', 'b', 'c']);
  v.choose('s1', 'b');
  v.choose('s2', 'b');
  v.close(['s1', 's2'], () => true);
  assert.equal(v.result.winner, 'b');
  // b passt nicht mehr: Los unter a und c – b hätte als Zweitstimme nichts zu sagen
  assert.equal(v.close(['s1', 's2'], (id) => id !== 'b', fixed(0.999), { redraw: true }), 'c');
  assert.equal(v.result.redraw, true);
  assert.equal(v.close(['s1', 's2'], (id) => id !== 'b', fixed(0), { redraw: true }), 'a');
});

// ---- Ablauf am TV (ohne Bildschirm) -------------------------------------------------------------------

function setup({ players = ['Anna', 'Ben', 'Cem'], mode = 'lobby', rng = fixed(0), games = GAMES, mixOff = [], mixTone = null } = {}) {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 });
  const room = new Room();
  for (const n of players) room.join(`dev-${n}`, n);
  const log = { started: [], toasts: [], lobby: 0, synced: [] };
  const state = { mode, mix: null, midnight: false, playedGames: {}, gameOpts: {}, page: 2, fame: true };
  const host = new VoteHost({
    room, games, state, rng, mixOff: () => mixOff, mixTone: () => mixTone,
    start: (id, options) => { log.started.push({ id, options }); state.mode = 'game'; return true; },
    toLobby: () => { state.mode = 'lobby'; log.lobby++; host.check(); },
    closeRemote: () => {},
    syncPlayer: (seat) => log.synced.push(seat),
    syncAll: () => host.check(),
    redraw: () => { log.redraws = (log.redraws ?? 0) + 1; },
    toast: (t) => log.toasts.push(t),
  });
  const seat = (name) => room.players.find((p) => p.name === name);
  const msg = (name, m) => host.onMessage(seat(name), { type: 'vote', ...m });
  return { room, state, host, log, seat, msg };
}

test('TV: Leitung startet, alle wählen → sofort Sieger, nach der Anzeige startet das Mehrheitsspiel', (t) => {
  const { host, state, log, msg } = setup();
  t.after(() => mock.timers.reset());
  state.gameOpts = { c: { rounds: 10 } };
  msg('Ben', { action: 'start' });
  assert.equal(host.active, false, 'nur die Leitung startet');
  msg('Anna', { action: 'start', options: { c: { rounds: 5, quatsch: 1 }, a: { foo: 1 } } });
  assert.equal(host.active, true);
  assert.equal(state.page, null, 'Galerie/Ruhmeshalle zu');
  assert.equal(state.fame, false);
  const ids = host.vote.candidates;
  assert.equal(ids.length, 3);
  assert.ok(!ids.includes('d'));
  assert.equal(host.offer(), false, 'keine zweite Abstimmung gleichzeitig');
  const [x, y] = ids;
  msg('Anna', { action: 'pick', game: y });
  msg('Ben', { action: 'pick', game: x });
  assert.equal(host.vote.phase, 'open');
  msg('Anna', { action: 'pick', game: x }); // umentschieden
  msg('Cem', { action: 'pick', game: y });
  assert.equal(host.vote.phase, 'reveal', 'alle haben gewählt → sofort Ende');
  assert.equal(log.redraws, 1, 'Sieger-Ansicht wird am TV neu aufgebaut');
  assert.equal(host.vote.result.winner, x);
  assert.equal(host.vote.result.tie, false);
  const view = host.view('s1');
  assert.equal(view.view, 'vote');
  assert.equal(view.result.winner, x);
  assert.equal(view.choices.find((c) => c.id === x).count, 2);
  mock.timers.tick(REVEAL_MS - 10);
  assert.equal(log.started.length, 0);
  mock.timers.tick(20);
  assert.equal(log.started.length, 1);
  assert.equal(log.started[0].id, x);
  if (x === 'c') assert.deepEqual(log.started[0].options, { rounds: 10 }, 'heute am TV gewählte Einstellungen gelten');
  assert.equal(host.active, false);
});

test('TV: Einstellungen – am TV gemerkte gelten vor denen vom Handy der Leitung, Unbekanntes fällt weg', (t) => {
  const { host, state, msg } = setup();
  t.after(() => mock.timers.reset());
  state.playedGames = { a: 3, b: 3, e: 3 }; // c kommt sicher in die Wahl
  msg('Anna', { action: 'start', options: { c: { rounds: 10, quatsch: 1 } } });
  assert.ok(host.vote.candidates.includes('c'));
  assert.deepEqual(host.vote.options.c, { rounds: 10 });
  host.finish();
  state.gameOpts = { c: { rounds: 5 } };
  msg('Anna', { action: 'start', options: { c: { rounds: 10 } } });
  assert.deepEqual(host.vote.options.c, { rounds: 5 });
});

test('TV: Zeit um ohne Stimmen → Los unter den dreien; Countdown läuft auch ohne Handys', (t) => {
  const { host, log, msg } = setup({ rng: fixed(0.999) });
  t.after(() => mock.timers.reset());
  msg('Anna', { action: 'start' });
  const ids = host.vote.candidates;
  mock.timers.tick(VOTE_MS + 1);
  assert.equal(host.vote.phase, 'reveal');
  assert.equal(host.vote.result.empty, true);
  assert.equal(host.vote.result.winner, ids[2]);
  mock.timers.tick(REVEAL_MS + 1);
  assert.equal(log.started[0].id, ids[2]);
});

test('TV: Gleichstand → das Los entscheidet', (t) => {
  const { host, msg } = setup({ players: ['Anna', 'Ben'] });
  t.after(() => mock.timers.reset());
  msg('Anna', { action: 'start' });
  const [x, y] = host.vote.candidates;
  msg('Anna', { action: 'pick', game: x });
  msg('Ben', { action: 'pick', game: y });
  assert.equal(host.vote.phase, 'reveal');
  assert.equal(host.vote.result.tie, true);
  assert.ok([x, y].includes(host.vote.result.winner));
});

test('TV: Leitung oder Fernbedienung bricht ab → Lobby, kein Spiel', (t) => {
  const { host, log, msg } = setup();
  t.after(() => mock.timers.reset());
  msg('Anna', { action: 'start' });
  msg('Ben', { action: 'cancel' });
  assert.equal(host.active, true, 'Gäste brechen nicht ab');
  msg('Anna', { action: 'cancel' });
  assert.equal(host.active, false);
  assert.match(log.toasts.pop(), /Abstimmung abgebrochen/);
  msg('Anna', { action: 'start' });
  host.cancel('remote');
  assert.equal(host.active, false);
  assert.match(log.toasts.pop(), /Fernbedienung/);
  mock.timers.tick(VOTE_MS + 100);
  mock.timers.tick(REVEAL_MS + 100);
  assert.equal(log.started.length, 0, 'abgebrochene Uhr startet nichts');
});

test('TV: Spieler setzt aus → Stimme zählt nicht mehr; haben die übrigen gewählt, endet es sofort', (t) => {
  const { host, room, seat, msg } = setup();
  t.after(() => mock.timers.reset());
  host.state.playedGames = { c: 5 }; // Gamma (ab 3) bleibt draußen – nach dem Aussetzen sind es nur noch zwei
  msg('Anna', { action: 'start' });
  const [p, q] = host.vote.candidates;
  msg('Cem', { action: 'pick', game: q });
  msg('Anna', { action: 'pick', game: p });
  room.setAway(seat('Cem').id, true);
  host.check(); // syncAll nach onAway
  assert.equal(host.vote.votes.has(seat('Cem').id), false, 'Stimme gestrichen');
  assert.equal(host.vote.phase, 'open');
  msg('Ben', { action: 'pick', game: q });
  // Anna p, Ben q → Gleichstand (Cems Stimme für q zählt nicht mehr)
  assert.equal(host.vote.phase, 'reveal');
  assert.equal(host.vote.result.tie, true);
  assert.equal(host.vote.result.counts[q], 1);
  // aussetzender Platz darf nicht wählen
  assert.equal(host.vote.choose('x', p), false);
});

test('TV: Wer aussetzt, wenn die anderen schon gewählt haben → sofortiges Ende; aussetzende Plätze wählen nicht', (t) => {
  const { host, room, seat, msg, log } = setup();
  t.after(() => mock.timers.reset());
  msg('Anna', { action: 'start' });
  const [x] = host.vote.candidates;
  msg('Anna', { action: 'pick', game: x });
  msg('Ben', { action: 'pick', game: x });
  room.setAway(seat('Cem').id, true);
  host.check();
  assert.equal(host.vote.phase, 'open', 'Ende wird aufgeschoben (check läuft in syncAll)');
  mock.timers.tick(1);
  assert.equal(host.vote.phase, 'reveal');
  msg('Cem', { action: 'pick', game: x });
  assert.ok(log.synced.includes(seat('Cem').id), 'aussetzender Platz bekommt nur seine Ansicht zurück');
});

test('TV: Leitung setzt aus oder ist weg → Vertretung bricht ab; die Abstimmung läuft sonst zu Ende', (t) => {
  const { host, room, seat, msg, log } = setup();
  t.after(() => mock.timers.reset());
  msg('Anna', { action: 'start' });
  room.setConnected(seat('Anna').id, false);
  host.check();
  assert.equal(host.active, true, 'läuft weiter');
  assert.equal(room.leader.name, 'Ben', 'Vertretung');
  msg('Anna', { action: 'cancel' }); // altes Handy, nachgeschickt
  assert.equal(host.active, true);
  mock.timers.tick(VOTE_MS + 10);
  mock.timers.tick(REVEAL_MS + 10);
  assert.equal(log.started.length, 1, 'zu Ende gelaufen und gestartet');
  // nächste Runde: Vertretung darf abbrechen
  log.started.length = 0;
  host.state.mode = 'lobby';
  msg('Ben', { action: 'start' });
  assert.equal(host.active, true);
  msg('Ben', { action: 'cancel' });
  assert.equal(host.active, false);
});

test('TV: Spielerzahl fällt unter die Mindestzahl des Siegers → neues Los unter den passenden', (t) => {
  const { host, room, seat, msg, log } = setup();
  t.after(() => mock.timers.reset());
  host.state.playedGames = { a: 1, b: 1, e: 1 }; // c (ab 3) sicher dabei
  msg('Anna', { action: 'start' });
  assert.ok(host.vote.candidates.includes('c'));
  for (const n of ['Anna', 'Ben', 'Cem']) msg(n, { action: 'pick', game: 'c' });
  assert.equal(host.vote.result.winner, 'c');
  room.setAway(seat('Cem').id, true); // nur noch zwei: c passt nicht mehr
  host.check();
  mock.timers.tick(1);
  assert.equal(host.vote.phase, 'reveal');
  assert.equal(host.vote.result.redraw, true);
  assert.notEqual(host.vote.result.winner, 'c');
  const w = host.vote.result.winner;
  mock.timers.tick(REVEAL_MS + 1);
  assert.equal(log.started[0].id, w);
});

test('TV: Keins der drei passt mehr → Abbruch mit Hinweis; niemand aktiv → Abbruch', (t) => {
  const { host, room, seat, msg, log } = setup({ players: ['Anna', 'Ben', 'Cem', 'Dora'] });
  t.after(() => mock.timers.reset());
  host.games = GAMES.filter((g) => g.minPlayers >= 2); // b (2–4), c (3–4)
  msg('Anna', { action: 'start' });
  assert.deepEqual([...host.vote.candidates].sort(), ['b', 'c']);
  for (const n of ['Ben', 'Cem', 'Dora']) room.setAway(seat(n).id, true);
  host.check();
  mock.timers.tick(1);
  assert.equal(host.active, false);
  const unfit = log.toasts.pop();
  assert.match(unfit, /passt mehr zur Spielerzahl/);
  assert.doesNotMatch(unfit, /drei/, 'neutral: es können auch zwei zur Wahl stehen');
  host.games = GAMES;
  for (const n of ['Ben', 'Cem', 'Dora']) room.setAway(seat(n).id, false);
  msg('Anna', { action: 'start' });
  for (const n of ['Anna', 'Ben', 'Cem', 'Dora']) room.setAway(seat(n).id, true);
  host.check();
  mock.timers.tick(1);
  assert.equal(host.active, false);
  assert.match(log.toasts.pop(), /niemand mit/);
});

test('TV: Mitternacht bricht ab; kein Angebot im Party-Mix, um Mitternacht oder mitten im Spiel', (t) => {
  const { host, state, msg, log } = setup();
  t.after(() => mock.timers.reset());
  assert.equal(host.offer(), true);
  msg('Anna', { action: 'start' });
  state.midnight = 'final';
  host.check();
  mock.timers.tick(1);
  assert.equal(host.active, false);
  assert.equal(log.toasts.length, 0, 'kein Toast über dem Countdown');
  assert.equal(host.offer(), false);
  state.midnight = false;
  state.mix = {};
  assert.equal(host.offer(), false);
  msg('Anna', { action: 'start' });
  assert.equal(host.active, false);
  state.mix = null;
  state.mode = 'game';
  assert.equal(host.offer(), false);
  state.mode = 'results';
  assert.equal(host.offer(), true, 'auch vom Ergebnis aus');
  msg('Anna', { action: 'start' });
  assert.equal(state.mode, 'lobby', 'vom Ergebnis geht es über die Lobby');
  assert.equal(host.active, true);
});

test('TV: Spiel startet über einen anderen Weg → Abstimmung erledigt sich still', (t) => {
  const { host, state, msg, log } = setup();
  t.after(() => mock.timers.reset());
  msg('Anna', { action: 'start' });
  state.mode = 'game'; // z. B. nachgeschicktes startGame
  host.check();
  assert.equal(host.active, false);
  mock.timers.tick(VOTE_MS + 10);
  mock.timers.tick(REVEAL_MS + 10);
  assert.equal(log.started.length, 0);
});

test('TV: Ansicht nach Neuladen zeigt den eigenen Stand; Wahl für ein unpassendes Spiel wird abgelehnt', (t) => {
  const { host, msg, seat } = setup({ players: ['Anna', 'Ben'] });
  t.after(() => mock.timers.reset());
  host.games = GAMES.map((g) => (g.id === 'c' ? { ...g, minPlayers: 1 } : g));
  msg('Anna', { action: 'start' });
  const [x] = host.vote.candidates;
  msg('Ben', { action: 'pick', game: x });
  mock.timers.tick(4000);
  const v = host.view(seat('Ben').id);
  assert.equal(v.mine, x);
  assert.equal(v.phase, 'open');
  assert.ok(v.left <= VOTE_MS - 4000 && v.left > VOTE_MS - 4300);
  assert.deepEqual(v.voters.map((p) => [p.name, p.done]), [['Anna', false], ['Ben', true]]);
  assert.equal(host.view(seat('Anna').id).mine, null);
  for (const c of v.choices) assert.ok(c.title && typeof c.facts === 'string' && c.fits === true && c.count === null);
  host.games = GAMES.map((g) => (g.id === x ? { ...g, minPlayers: 4 } : g));
  msg('Anna', { action: 'pick', game: x });
  assert.equal(host.vote.votes.has(seat('Anna').id), false);
});

// ---- Party-Mix-Auswahl und Schärfe (Review 8-A, S4) -------------------------------------------------

test('Auswahl: im Party-Mix abgewählte Spiele bleiben draußen – außer es blieben weniger als zwei', () => {
  for (let seed = 1; seed < 30; seed++) {
    const ids = pickCandidates(GAMES, 3, {}, makeRng(seed), 3, ['a', 'e']);
    assert.deepEqual([...ids].sort(), ['b', 'c'], 'nur die nicht abgewählten passenden');
  }
  // nur noch eins übrig → wieder alle passenden
  for (let seed = 1; seed < 30; seed++) {
    const ids = pickCandidates(GAMES, 3, {}, makeRng(seed), 3, ['a', 'b', 'e']);
    assert.equal(ids.length, 3);
    for (const id of ids) assert.ok(fitsCount(GAMES.find((g) => g.id === id), 3));
  }
  assert.equal(pickCandidates(GAMES, 3, {}, fixed(0), 3, ['a', 'b', 'c', 'e']).length, 3, 'alles abgewählt: alle passenden');
});

const SPICY = [
  { id: 'confess', title: 'Hand aufs Herz', kind: 'social', minPlayers: 3, maxPlayers: 4,
    options: [{ key: 'rounds', default: 6, choices: [{ value: 6 }, { value: 10 }] }, { key: 'spice', default: 'spicy', choices: [{ value: 'mild', label: 'Harmlos' }, { value: 'spicy', label: 'Pikant' }] }] },
  { id: 'whowould', title: 'Wer von uns', kind: 'social', minPlayers: 3, maxPlayers: 4,
    options: [{ key: 'spice', default: 'spicy', choices: [{ value: 'mild', label: 'Harmlos' }, { value: 'spicy', label: 'Frech' }] }] },
  { id: 'x', title: 'Ix', kind: 'quiz', minPlayers: 1, maxPlayers: 4 },
  { id: 'y', title: 'Yps', kind: 'quiz', minPlayers: 1, maxPlayers: 4 },
];

test('TV: Abstimmung nimmt abgewählte Mix-Spiele nicht auf die Zettel', (t) => {
  const { host, msg } = setup({ games: SPICY, mixOff: ['confess', 'whowould'] });
  t.after(() => mock.timers.reset());
  msg('Anna', { action: 'start' });
  assert.deepEqual([...host.vote.candidates].sort(), ['x', 'y']);
});

test('TV: Schärfe – heute am TV gewählt → Handy der Leitung → Mix-Schalter Harmlos/Frech → Standard', (t) => {
  const { host, state, msg } = setup({ games: SPICY, mixTone: 'spicy' });
  t.after(() => mock.timers.reset());
  state.playedGames = { y: 5 }; // Hand aufs Herz, Wer von uns und Ix kommen sicher auf die Zettel
  const start = (m) => { host.finish(); msg('Anna', { action: 'start', ...m }); return host.vote.options; };
  // Mix-Schalter vom Handy: Harmlos
  let o = start({ tone: 'mild' });
  assert.equal(o.confess.spice, 'mild');
  assert.equal(o.whowould.spice, 'mild');
  assert.equal(o.x.spice, undefined, 'Spiele ohne Schärfe bleiben unberührt');
  assert.match(host.view('s1').choices.find((c) => c.id === 'confess').facts, /Harmlos/, 'Schärfe steht auf dem Zettel');
  // ohne Angabe vom Handy: der zuletzt am TV gestartete Mix-Ton
  o = start({});
  assert.equal(o.confess.spice, 'spicy');
  // am Handy der Leitung selbst gewählt schlägt den Mix-Schalter
  o = start({ tone: 'mild', options: { confess: { spice: 'spicy' } } });
  assert.equal(o.confess.spice, 'spicy');
  assert.equal(o.whowould.spice, 'mild');
  // heute am TV gewählt schlägt alles
  state.gameOpts = { whowould: { spice: 'spicy' } };
  o = start({ tone: 'mild', options: { whowould: { spice: 'mild' } } });
  assert.equal(o.whowould.spice, 'spicy');
  // nichts davon: Standard des Spiels (keine Angabe → Spiel nimmt seinen Standard)
  state.gameOpts = {};
  host.mixTone = () => null;
  o = start({});
  assert.equal(o.confess.spice, undefined);
  assert.match(host.view('s1').choices.find((c) => c.id === 'confess').facts, /Pikant/);
});

test('Auszählung: Stimmen nur für Spiele, die nicht mehr passen → kein „Keiner hat gewählt“, sondern neues Los', () => {
  const r = tally(['a', 'b', 'c'], { s1: 'b' }, ['s1', 's2'], (id) => id !== 'b', fixed(0));
  assert.equal(r.empty, false);
  assert.equal(r.stale, true);
  assert.equal(r.winner, 'a');
  const v = new Vote(['a', 'b', 'c']);
  v.choose('s1', 'b');
  v.close(['s1', 's2'], (id) => id !== 'b', fixed(0));
  assert.equal(v.result.redraw, true, 'zeigt „Passt nicht mehr – das Los entscheidet neu“');
  assert.equal(v.result.empty, false);
  assert.equal(tally(['a', 'b'], {}, ['s1'], () => true, fixed(0)).empty, true, 'wirklich keine Stimme bleibt „empty“');
});

test('TV: Tipp oder Abbruch aus einer früheren Abstimmung wirkt nicht in der nächsten', (t) => {
  const { host, msg } = setup();
  t.after(() => mock.timers.reset());
  msg('Anna', { action: 'start' });
  const old = host.vote.id;
  host.finish();
  msg('Anna', { action: 'start' });
  const [x] = host.vote.candidates;
  msg('Ben', { action: 'pick', game: x, id: old });
  assert.equal(host.vote.votes.has('s2'), false, 'alter Tipp verworfen');
  msg('Anna', { action: 'cancel', id: old });
  assert.equal(host.active, true, 'alter Abbruch verworfen');
  msg('Ben', { action: 'pick', game: x, id: host.vote.id });
  assert.equal(host.vote.votes.get('s2'), x);
  msg('Anna', { action: 'cancel', id: host.vote.id });
  assert.equal(host.active, false);
});

test('Handy: Schärfe geht zur Abstimmung nur mit, wenn selbst angetippt (Standardwert verdeckt den Mix-Schalter nicht)', async () => {
  const { savedOptions } = await import('../web/phone/vote.js');
  const all = { confess: { rounds: 10, spice: 'spicy' }, whowould: { spice: 'mild' }, x: 'kaputt' };
  assert.deepEqual(savedOptions(all, { whowould: { spice: true } }), { confess: { rounds: 10 }, whowould: { spice: 'mild' } });
  assert.deepEqual(savedOptions(all, {}), { confess: { rounds: 10 }, whowould: {} }, 'ältere Handys ohne Merker: übrige Einstellungen bleiben');
});

// ---- Anzeige (Paket 3B): zwei/drei Plakate, nur freigegebene Infos bis zur Auflösung, Losgründe unterscheiden ----

test('TV-Anzeige: zwei Kandidaten → zwei gleich große Plakate ohne Lücke; bis zur Auflösung keine Stimmenzahl', (t) => {
  const { host, msg } = setup({ players: ['Anna', 'Ben', 'Cem', 'Dora'] });
  t.after(() => mock.timers.reset());
  host.games = GAMES.filter((g) => g.minPlayers >= 2); // nur b und c passen → zwei zur Wahl
  msg('Anna', { action: 'start' });
  const [x, y] = host.vote.candidates;
  msg('Anna', { action: 'pick', game: x });
  msg('Ben', { action: 'pick', game: x });
  const open = host.html();
  assert.match(open, /class="vote-screen open two"/, 'Variante für zwei Plakate');
  assert.equal(open.match(/<li class="vt-card/g).length, 2);
  assert.doesNotMatch(open, /Stimmen?</, 'keine Zwischenstände vor der Auflösung');
  assert.match(open, /die meisten Stimmen gewinnen/);
  assert.doesNotMatch(open, /Mehrheit|drei/);
  msg('Cem', { action: 'pick', game: y });
  msg('Dora', { action: 'pick', game: x });
  const done = host.html();
  assert.match(done, /class="vote-screen reveal two"/);
  assert.match(done, /3 Stimmen/);
  assert.match(done, /Die meisten Stimmen entscheiden/);
  assert.match(done, new RegExp(`${host.games.find((g) => g.id === x).title} · 3 von 4 Stimmen`));
  assert.match(done, /Gewonnen!/);
});

test('TV-Anzeige: Gleichstand markiert alle Gleichauf liegenden, gezogen wird einer', (t) => {
  const { host, msg } = setup({ players: ['Anna', 'Ben'] });
  t.after(() => mock.timers.reset());
  msg('Anna', { action: 'start' });
  const [x, y, z] = host.vote.candidates;
  msg('Anna', { action: 'pick', game: x });
  msg('Ben', { action: 'pick', game: y });
  const html = host.html();
  assert.match(html, /Gleichstand – das Los entscheidet/);
  assert.match(html, /Gezogen!/);
  assert.equal((html.match(/class="vt-tied"/g) ?? []).length, 1, 'der nicht gezogene Gleichauf-Kandidat');
  const loser = [x, y].find((id) => id !== host.vote.result.winner);
  assert.match(html, new RegExp(`vt-card lose tied" data-id="${loser}"`));
  assert.doesNotMatch(html, new RegExp(`tied" data-id="${z}"`), 'das Spiel ohne Stimme ist nicht gleichauf');
});

test('Ausgang (TV): meiste Stimmen, Gleichstand, alle enthalten und ungültig gewordene Auswahl sind verschieden', () => {
  const title = (id) => ({ a: 'Alpha', b: 'Beta', c: 'Gamma' }[id]);
  const base = { counts: { a: 2, b: 1, c: 0 }, tie: false, empty: false, redraw: false, top: ['a'], winner: 'a' };
  const most = tvOutcome(base, title, 3);
  assert.deepEqual([most.kind, most.lot, most.line], ['most', false, 'Alpha · 2 von 3 Stimmen']);
  const tie = tvOutcome({ ...base, counts: { a: 1, b: 1, c: 1 }, tie: true, top: ['a', 'b', 'c'] }, title, 3);
  assert.equal(tie.kind, 'tie');
  assert.equal(tie.line, 'Alpha, Beta und Gamma mit je 1 Stimme');
  const empty = tvOutcome({ ...base, counts: { a: 0, b: 0, c: 0 }, empty: true, top: ['a', 'b', 'c'] }, title, 3);
  assert.equal(empty.kind, 'empty');
  assert.match(empty.title, /Niemand hat gewählt/);
  const redraw = tvOutcome({ ...base, redraw: true }, title, 3);
  assert.equal(redraw.kind, 'redraw');
  assert.match(redraw.title, /passt nicht mehr/);
  assert.ok([tie, empty, redraw].every((o) => o.lot));
  assert.equal(new Set([most, tie, empty, redraw].map((o) => o.title)).size, 4, 'vier verschiedene Überschriften');
});

test('Plakat-Tätigkeit: kurz und für jedes Spiel der Sammlung vorhanden', async () => {
  const { GAMES: all } = await import('../web/games/tv-registry.js');
  for (const id of all.map((g) => g.id)) {
    assert.ok(ACTS[id], `${id}: Tätigkeit fehlt`);
    assert.ok(ACTS[id].length <= 36, `${id}: „${ACTS[id]}“ ist zu lang fürs Plakat`);
  }
});

test('Ausgang (Handy): Gleichauf aus den Zählungen, ungültige Spiele zählen nicht mit', async () => {
  const { outcome } = await import('../web/phone/vote.js');
  const ch = (id, count, fits = true) => ({ id, title: id, fits, count });
  const tie = outcome({ winner: 'a', tie: true, empty: false, redraw: false }, [ch('a', 1), ch('b', 1), ch('c', 0)], 2);
  assert.deepEqual(tie.top, ['a', 'b']);
  assert.equal(tie.kicker, 'Gleichstand');
  assert.match(tie.line, /Je 1 Stimme – das Los/);
  const most = outcome({ winner: 'a', tie: false, empty: false, redraw: false }, [ch('a', 2), ch('b', 1)], 3);
  assert.deepEqual([most.kind, most.lot, most.line, most.top], ['most', false, '2 von 3 Stimmen', []]);
  const empty = outcome({ winner: 'b', tie: false, empty: true, redraw: false }, [ch('a', 0), ch('b', 0)], 2);
  assert.equal(empty.kind, 'empty');
  assert.match(empty.line, /Niemand hat gewählt/);
  const redraw = outcome({ winner: 'b', tie: false, empty: false, redraw: true }, [ch('a', 2, false), ch('b', 0)], 2);
  assert.equal(redraw.kind, 'redraw');
  assert.equal(redraw.kicker, 'Neu gelost');
  assert.equal(new Set([tie.kicker, most.kicker, empty.kicker, redraw.kicker]).size, 4, 'vier verschiedene Gründe');
});
