import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Room, PLAYER_COLORS, OFFER_MS, SPARE_MIN_OFFLINE_MS, STALE_ROOM_MS, LEADER_ASK_MS, sanitizeAvatar, shownFigure } from '../web/core/room.js';
import { defaultFigure } from '../web/shared/figures.js';

test('Spieler bekommen Sitzplätze und unterschiedliche Farben, max. 4', () => {
  const room = new Room();
  for (let i = 0; i < 4; i++) assert.equal(room.join(`d${i}`, `P${i}`).ok, true);
  assert.deepEqual(room.players.map((p) => p.color), PLAYER_COLORS);
  assert.deepEqual(room.players.map((p) => p.id), ['s1', 's2', 's3', 's4']);
  const full = room.join('d5', 'Zu viel');
  assert.equal(full.ok, false);
  assert.equal(full.reason, 'full');
});

test('Wiedereinstieg mit gleichem Gerät behält Platz und Punkte', () => {
  const room = new Room();
  const { player } = room.join('a', 'Anna');
  player.total = 7;
  room.setConnected(player.id, false);
  const res = room.join('a', 'Anna');
  assert.equal(res.rejoined, true);
  assert.equal(res.player.id, player.id);
  assert.equal(room.players.length, 1);
  assert.equal(res.player.total, 7);
  assert.equal(res.player.connected, true);
});

test('Neues Gerät mit gleichem Namen übernimmt getrennten Platz', () => {
  const room = new Room();
  const anna = room.join('altes-handy', 'Anna').player;
  anna.total = 12;
  room.setConnected(anna.id, false);
  const res = room.join('neues-handy', 'anna');
  assert.equal(res.ok, true);
  assert.equal(res.claimed, true);
  assert.equal(res.player.id, anna.id);
  assert.equal(res.player.device, 'neues-handy');
  assert.equal(res.player.total, 12);
  assert.equal(room.players.length, 1);
});

test('Gleicher Name, Platz noch verbunden → Rückfrage; als Neuer → Nummer', () => {
  const room = new Room();
  room.join('a', 'Max');
  const res = room.join('b', 'max');
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'nameTaken');
  assert.equal(res.seat.id, 's1');
  assert.equal(room.join('b', 'max', { asNew: true }).player.name, 'max 2');
  assert.equal(room.join('c', '   ').player.name, 'Spieler 3');
});

test('Handywechsel: verbundenen Platz nur mit force übernehmen, altes Gerät wird gemeldet', () => {
  const room = new Room();
  room.join('alt', 'Max');
  room.players[0].total = 7;
  assert.equal(room.claim('neu', 's1').ok, false);
  assert.equal(room.join('neu', 'max').reason, 'nameTaken', 'TV bietet den Platz an');
  const res = room.claim('neu', 's1', { force: true });
  assert.equal(res.ok, true);
  assert.equal(res.replaced, 'alt');
  assert.equal(room.byDevice('neu').total, 7);
  assert.equal(room.byDevice('alt'), undefined);
});

test('force übernimmt nur den Platz, den der TV diesem Gerät per nameTaken angeboten hat', () => {
  let now = 0;
  const room = new Room();
  room.now = () => now;
  room.join('leitung', 'Lea');
  room.join('ben', 'Ben');
  assert.equal(room.leader.id, 's1');
  // fremdes Gerät (auch ein schon sitzendes) schickt claim mit force für den Platz der Spielleitung
  assert.equal(room.claim('fremd', 's1', { force: true }).ok, false, 'ohne Angebot');
  assert.equal(room.claim('ben', 's1', { force: true }).ok, false, 'auch nicht von einem anderen Platz aus');
  assert.equal(room.join('fremd', 'Ben').reason, 'nameTaken'); // Angebot gilt für s2, nicht s1
  assert.equal(room.claim('fremd', 's1', { force: true }).ok, false, 'anderer Platz als angeboten');
  assert.equal(room.byDevice('leitung').id, 's1');
  // Angebot verfällt
  now += OFFER_MS + 1;
  assert.equal(room.claim('fremd', 's2', { force: true }).ok, false, 'Angebot abgelaufen');
  assert.equal(room.join('fremd', 'Ben').reason, 'nameTaken');
  const res = room.claim('fremd', 's2', { force: true });
  assert.equal(res.ok, true);
  assert.equal(res.replaced, 'ben');
  // Angebot ist verbraucht
  room.join('ben2', 'x');
  assert.equal(room.claim('fremd', 's1', { force: true }).ok, false);
});

test('Voll: getrennte Plätze werden zur Übernahme angeboten', () => {
  const room = new Room();
  for (let i = 0; i < 4; i++) room.join(`d${i}`, `P${i}`);
  room.setConnected('s2', false);
  const res = room.join('neu', 'Fremd');
  assert.equal(res.ok, false);
  assert.deepEqual(res.claimable.map((c) => c.id), ['s2']);
  const claim = room.claim('neu', 's2');
  assert.equal(claim.ok, true);
  assert.equal(room.get('s2').device, 'neu');
  assert.equal(room.claim('noch-einer', 's2').ok, false, 'verbundener Platz ist nicht übernehmbar');
});

test('Freier Farbslot wird nach Verlassen wiederverwendet', () => {
  const room = new Room();
  room.join('a', 'A');
  room.join('b', 'B');
  room.remove('s1');
  assert.equal(room.join('c', 'C').player.color, PLAYER_COLORS[0]);
});

test('Spielleitung bleibt fest; Vertretung, solange ihr Handy weg ist; übergeben möglich', () => {
  const room = new Room();
  room.join('a', 'A');
  room.join('b', 'B');
  assert.equal(room.leader.id, 's1');
  room.setConnected('s1', false);
  assert.equal(room.leader.id, 's2');
  room.join('a', 'A');
  assert.equal(room.leader.id, 's1', 'zurück → wieder Spielleitung, obwohl jetzt „später“ verbunden');
  assert.equal(room.setLeader('s2'), true);
  assert.equal(room.leader.id, 's2');
  room.remove('s2');
  assert.equal(room.leader.id, 's1');
});

test('Abendpunkte skalieren mit der Spielerzahl, geteilte Plätze', () => {
  const room = new Room();
  ['a', 'b', 'c', 'd'].forEach((id) => room.join(id, id));
  const four = room.awardPlacements([
    { id: 's1', place: 1 }, { id: 's2', place: 1 }, { id: 's3', place: 3 }, { id: 's4', place: 4 },
  ]);
  assert.deepEqual(four.map((a) => a.award), [10, 10, 3, 1]);
  const solo = room.awardPlacements([{ id: 's1', place: 1 }]);
  assert.equal(solo[0].award, 3);
  const duo = room.awardPlacements([{ id: 's1', place: 1 }, { id: 's2', place: 2 }]);
  assert.deepEqual(duo.map((a) => a.award), [6, 2]);
});

test('Speichern und Wiederherstellen: alle getrennt, Punkte und Sitzplätze bleiben', () => {
  const room = new Room();
  room.join('a', 'Anna');
  room.join('b', 'Ben');
  room.get('s2').total = 9;
  room.setLeader('s2');
  const copy = Room.fromJSON(JSON.parse(JSON.stringify(room)));
  assert.equal(copy.leaderId, 's2');
  assert.equal(copy.players.length, 2);
  assert.ok(copy.players.every((p) => !p.connected));
  assert.equal(copy.get('s2').total, 9);
  assert.equal(copy.join('b', 'Ben').player.id, 's2', 'Gerät findet seinen Platz wieder');
  assert.equal(copy.join('c', 'Cem').player.id, 's3', 'neue Plätze zählen weiter');
});

test('Kaputte Speicherdaten ergeben einen leeren Raum', () => {
  assert.equal(Room.fromJSON(null).players.length, 0);
  assert.equal(Room.fromJSON({ v: 99 }).players.length, 0);
});

test('Voller Raum: getrennter Platz ohne Punkte macht Neuen Platz, mit Punkten nicht', () => {
  const room = new Room();
  let t = 1000;
  room.now = () => t;
  room.canEvict = () => true;
  ['a', 'b', 'c', 'd'].forEach((d) => room.join(d, d.toUpperCase()));
  for (const p of room.players) p.total = 1;
  room.get('s3').total = 0;
  room.setConnected('s3', false);
  t += 13_000;
  assert.equal(room.join('e', 'Eva').reason, 'full', 'erst seit Sekunden weg → bleibt');
  t += SPARE_MIN_OFFLINE_MS;
  const res = room.join('e', 'Eva');
  assert.equal(res.ok, true);
  assert.equal(room.get('s3'), undefined);
  room.setConnected('s4', false);
  assert.equal(room.join('f', 'Fred').reason, 'full');
});

test('Alter Spielstand (Testlauf vom Vortag) startet einen neuen Abend', () => {
  const room = new Room();
  room.join('a', 'Anna');
  const data = JSON.parse(JSON.stringify(room));
  assert.equal(Room.fromJSON(data, { now: data.savedAt + 3600_000 }).players.length, 1);
  assert.equal(Room.fromJSON(data, { now: data.savedAt + 9 * 3600_000 }).players.length, 0);
  assert.equal(Room.fromJSON({ ...data, savedAt: undefined }).players.length, 0);
});

test('Wiedereinstieg behält den vergebenen Namen; Umbenennen nur über rename()', () => {
  const room = new Room();
  room.join('d1', 'Anna');
  const twin = room.join('d2', 'Anna', { asNew: true }).player;
  assert.equal(twin.name, 'Anna 2');
  room.setConnected(twin.id, false);
  room.join('d2', 'Anna'); // Handy meldet sich mit gespeichertem Namen
  assert.equal(twin.name, 'Anna 2');
  assert.equal(room.rename(twin.id, 'Bea'), 'Anna 2');
  assert.equal(twin.name, 'Bea');
  assert.equal(room.rename(twin.id, 'Bea'), null);
});

test('Platz übernehmen löscht den bisherigen Platz nicht, wenn er Punkte hat', () => {
  const room = new Room();
  const a = room.join('dA', 'Anna').player;
  const b = room.join('dB', 'Bob').player;
  a.total = 10;
  room.setConnected(b.id, false);
  const res = room.claim('dA', b.id);
  assert.equal(res.ok, true);
  assert.ok(room.get(a.id), 'Annas Platz mit Punkten bleibt');
  assert.equal(room.get(a.id).connected, false);
  assert.equal(room.byDevice('dA').id, b.id);
});

test('Gespeicherte Avatare werden beim Laden wie neu gemalte geprüft', () => {
  const now = 1_000_000;
  const data = {
    v: 1, savedAt: now, seatCounter: 3, leaderId: 's1',
    players: [
      { id: 's1', name: 'A', color: PLAYER_COLORS[0], total: 0, avatar: { strokes: 'kaputt' } },
      { id: 's2', name: 'B', color: PLAYER_COLORS[1], total: 0, avatar: { strokes: [{ c: 'red;x', w: 9, p: [2, -1, 'x', 0.5] }], bg: 'url(x)', hat: 'ja' } },
      { id: 's3', name: 'C', color: PLAYER_COLORS[2], total: 0, avatar: 42 },
    ],
  };
  const room = Room.fromJSON(data, { now });
  assert.equal(room.get('s1').avatar, null);
  assert.deepEqual(room.get('s2').avatar, { strokes: [{ c: '#1d1d24', w: 0.08, p: [1, 0, 0, 0.5] }] });
  assert.equal(room.get('s3').avatar, null);
  const good = { strokes: [{ c: '#ff0000', w: 0.02, p: [0.1, 0.2, 0.3, 0.4] }], bg: '#ffffff', hat: true };
  data.players[0].avatar = good;
  assert.deepEqual(Room.fromJSON(data, { now }).get('s1').avatar, good, 'gültiger Avatar bleibt unverändert');
});

test('Avatar prüfen: altes Format unverändert, Figur mit und ohne Bemalung, Unfug abgewiesen', () => {
  const strokes = [{ c: '#ff0000', w: 0.02, p: [0.1, 0.2, 0.3, 0.4] }];
  const fig = { kind: 'figur', id: 'frosch', color: 1, look: 'cool', hat: 'cap', glasses: 'rund' };
  assert.deepEqual(sanitizeAvatar({ type: 'avatar', strokes, bg: '#FFD9E8', hat: true }), { strokes, bg: '#ffd9e8', hat: true });
  assert.deepEqual(sanitizeAvatar({ fig: { ...fig, x: 1 }, strokes: [], bg: '#ffd9e8', hat: true, evil: 1 }), { fig });
  assert.deepEqual(sanitizeAvatar({ fig, strokes }), { fig, strokes });
  assert.deepEqual(sanitizeAvatar({ fig: { kind: 'figur', id: 'drache' }, strokes }), { strokes }, 'unbekannte Figur: die Zeichnung bleibt');
  for (const bad of [null, undefined, 42, 'x', [], {}, { strokes: [] }, { strokes: 'x' }, { strokes: [null, { p: 'x' }] }, { fig: { kind: 'figur', id: 'constructor' } }]) {
    assert.equal(sanitizeAvatar(bad), null, JSON.stringify(bad));
  }
  const many = sanitizeAvatar({ fig, strokes: Array.from({ length: 500 }, () => ({ c: 'x', w: 1, p: Array(5000).fill(2) })) });
  assert.ok(many.strokes.length <= 80 && many.strokes.every((s) => s.p.length <= 1200 && s.w <= 0.08));
});

test('Standardfiguren: alle verschieden und den ganzen Abend fest', () => {
  const room = new Room();
  const seats = ['Anna', 'Ben', 'Cleo'].map((n) => room.join(`d${n}`, n).player);
  const base = defaultFigure('Anna', seats[0].color).id;
  assert.equal(seats[0].figure.id, base, 'wer zuerst kommt, bekommt die Figur zum Namen');
  assert.equal(new Set(seats.map((p) => p.figure.id)).size, 3);
  const [, ben, cleo] = seats.map((p) => JSON.stringify(p.figure));
  // Gleicher Name, gleiche Wunschfigur → weicht aus
  const twin = room.join('dTwin', 'anna', { asNew: true }).player;
  assert.equal(new Set(room.players.map((p) => p.figure.id)).size, 4);
  room.rename(seats[2].id, 'Zoe');
  room.remove(seats[0].id);
  room.remove(twin.id);
  assert.equal(JSON.stringify(seats[1].figure), ben, 'Gehen anderer ändert nichts');
  assert.equal(JSON.stringify(seats[2].figure), cleo, 'Umbenennen auch nicht');
  // Eigener Avatar und wieder zurück: dieselbe Figur wie vorher
  seats[1].avatar = sanitizeAvatar({ fig: { kind: 'figur', id: base } });
  assert.notEqual(room.join('dNeu', 'Anna').player.figure.id, base, 'selbst gewählte Figuren zählen als vergeben');
  assert.equal(shownFigure(seats[1]).id, base);
  seats[1].avatar = null;
  assert.equal(JSON.stringify(shownFigure(seats[1])), ben);
  seats[1].avatar = { strokes: [{ c: '#ff0000', w: 0.02, p: [0, 0] }] };
  assert.equal(shownFigure(seats[1]), null, 'Gemaltes kommt als Bild');
  // TV-Neustart
  const back = Room.fromJSON(JSON.parse(JSON.stringify(room.toJSON())));
  assert.deepEqual(back.players.map((p) => p.figure), room.players.map((p) => p.figure));
  assert.deepEqual(back.standings()[0].figure, back.get(back.standings()[0].id).figure, 'Siegerehrung kennt die Figur');
});

test('Gespeicherter Raum von früher oder mit kaputter Figur bekommt verschiedene Standardfiguren', () => {
  const now = 1_000_000;
  const players = ['Anna', 'anna', 'ANNA', 'Ben'].map((name, i) => ({ id: `s${i + 1}`, name, color: PLAYER_COLORS[i], total: 5, avatar: null, ...(i === 3 ? { figure: { kind: 'figur', id: '__proto__' } } : {}) }));
  const room = Room.fromJSON({ v: 1, savedAt: now, seatCounter: 4, leaderId: 's1', players }, { now });
  assert.equal(new Set(room.players.map((p) => p.figure.id)).size, 4);
  assert.equal(room.get('s1').figure.id, defaultFigure('Anna', PLAYER_COLORS[0]).id);
});

test('Lobby: getrennte Plätze (Avatar, Spielleitung) bleiben ohne Zeitlimit stehen', () => {
  // Früher räumte die Lobby nach 5 Minuten auf – vor dem ersten Spiel waren dann alle weg.
  assert.equal(typeof new Room().removeDisconnected, 'undefined');
});

test('Gleicher Vorname übernimmt getrennten Platz → altes Gerät wird benachrichtigt', () => {
  const room = new Room();
  room.join('max1', 'Max');
  room.setConnected('s1', false);
  const res = room.join('max2', 'Max');
  assert.equal(res.ok, true);
  assert.equal(res.replaced, 'max1');
});

test('Abgelaufenes Übernahme-Angebot: neue Rückfrage statt „belegt“; alte Angebote werden aufgeräumt', () => {
  let t = 0;
  const room = new Room();
  room.now = () => t;
  room.join('alt', 'Max');
  assert.equal(room.join('neu', 'Max').reason, 'nameTaken');
  t += OFFER_MS + 1;
  const again = room.claim('neu', 's1', { force: true });
  assert.equal(again.reason, 'nameTaken');
  assert.equal(again.seat.id, 's1');
  assert.equal(room.claim('neu', 's1', { force: true }).ok, true, 'frisches Angebot gilt');
  for (let i = 0; i < 20; i++) room.join(`x${i}`, 'Max');
  t += OFFER_MS + 1;
  room.join('y', 'Yvonne');
  assert.equal(room.offers.size, 0);
});

test('Neuer Abend im laufenden Betrieb: niemand verbunden und lange keine Änderung', () => {
  let t = 0;
  const room = new Room();
  room.now = () => t;
  room.join('a', 'Anna');
  room.get('s1').total = 5;
  t += STALE_ROOM_MS + 1;
  assert.equal(room.isStale(), false, 'Anna ist noch verbunden');
  room.setConnected('s1', false);
  t += STALE_ROOM_MS - 1;
  assert.equal(room.isStale(), false);
  t += 2;
  assert.equal(room.isStale(), true);
  room.clear();
  assert.equal(room.players.length, 0);
  assert.equal(room.leaderId, null);
  assert.equal(room.isStale(), false);
  // geladener Stand zählt ab dem Speicherzeitpunkt
  const data = { v: 1, savedAt: 1000, seatCounter: 1, leaderId: 's1', players: [{ id: 's1', name: 'A', color: PLAYER_COLORS[0], total: 3 }] };
  const loaded = Room.fromJSON(data, { now: 2000 });
  assert.equal(loaded.isStale(1000 + STALE_ROOM_MS), true);
});

test('Spielerfarben (Bastelparty): eigene Töne, nie Akzent-Gelb/Status; alte gespeicherte Farben wandern auf denselben Platz', () => {
  assert.deepEqual(PLAYER_COLORS, ['#ff7a3d', '#2ed3e6', '#ff5fa2', '#b38cff']);
  for (const reserved of ['#ffd23f', '#f2c14e', '#3fbf7f', '#ffb020', '#e8473f']) assert.ok(!PLAYER_COLORS.includes(reserved), reserved);
  const old = ['#ffcc33', '#33d6e0', '#ff5fa2', '#7be35a'];
  const data = { v: 1, savedAt: 1000, seatCounter: 4, leaderId: 's1', players: old.map((color, i) => ({ id: `s${i + 1}`, name: `P${i}`, color, total: 0 })) };
  assert.deepEqual(Room.fromJSON(data, { now: 2000 }).players.map((p) => p.color), PLAYER_COLORS);
  data.players[0].color = '#123456';
  assert.equal(Room.fromJSON(data, { now: 2000 }).players[0].color, PLAYER_COLORS[0]);
});

test('Vertretung kann die Leitung behalten – das alte Handy bekommt sie dann nicht zurück', () => {
  const room = new Room();
  room.join('a', 'A');
  room.join('b', 'B');
  room.setConnected('s1', false);
  assert.equal(room.isStandIn('s2'), true);
  assert.equal(room.setLeader('s2'), true);
  assert.equal(room.isStandIn('s2'), false);
  room.join('a', 'A');
  assert.equal(room.leader.id, 's2', 'festgesetzt → bleibt bei B');
});

test('Leitung übernehmen: sofort, wenn die feste Leitung getrennt ist', () => {
  const room = new Room();
  ['a', 'b', 'c'].forEach((d) => room.join(d, d.toUpperCase()));
  room.setConnected('s1', false);
  assert.equal(room.leader.id, 's2', 'B vertritt');
  assert.equal(room.askLeader('s3'), 'now');
  assert.equal(room.leaderId, 's3');
  room.join('a', 'A');
  assert.equal(room.leader.id, 's3', 'A kommt zurück, C bleibt Leitung');
  assert.equal(room.askLeader('s3'), null, 'wer leitet, fragt nicht');
});

test('Leitung übernehmen: verbundene Leitung wird gefragt – behalten, abgeben oder Zeit läuft ab', () => {
  let t = 1000;
  const room = new Room();
  room.now = () => t;
  ['a', 'b', 'c'].forEach((d) => room.join(d, d.toUpperCase()));
  assert.equal(room.askLeader('s2'), 'ask');
  assert.equal(room.askLeader('s3'), null, 'nur eine Bitte gleichzeitig');
  assert.equal(room.askLeader('s2'), 'ask', 'nochmal tippen ändert nichts');
  assert.equal(room.askLeft(), LEADER_ASK_MS);
  t += 5000;
  assert.equal(room.settleAsk(), null, 'noch Zeit');
  assert.deepEqual(room.answerAsk(false), { from: 's2', to: 's1', given: false });
  assert.equal(room.leaderId, 's1', 'behalten');
  assert.equal(room.pendingAsk(), null);

  assert.equal(room.askLeader('s3'), 'ask');
  assert.deepEqual(room.answerAsk(true), { from: 's3', to: 's1', given: true });
  assert.equal(room.leaderId, 's3', 'abgegeben');

  assert.equal(room.askLeader('s1'), 'ask');
  t += LEADER_ASK_MS - 1;
  assert.equal(room.settleAsk(), null);
  t += 1;
  assert.equal(room.settleAsk().given, true, 'ohne Antwort geht die Leitung über');
  assert.equal(room.leaderId, 's1');
});

test('Bitte um die Leitung verfällt, wenn die Bittende geht; geht die Leitung, sofort über', () => {
  let t = 0;
  const room = new Room();
  room.now = () => t;
  ['a', 'b', 'c'].forEach((d) => room.join(d, d.toUpperCase()));
  room.askLeader('s2');
  room.setConnected('s2', false);
  assert.equal(room.pendingAsk(), null);
  t += LEADER_ASK_MS;
  assert.equal(room.settleAsk(), null);
  assert.equal(room.leaderId, 's1');

  room.askLeader('s3');
  room.setConnected('s1', false);
  assert.equal(room.settleAsk().from, 's3', 'Leitung getrennt → nicht 15 s warten');
  assert.equal(room.leaderId, 's3');

  room.join('a', 'A');
  room.askLeader('s1');
  room.setLeader('s2');
  assert.equal(room.pendingAsk(), null, 'anders vergeben → Bitte erledigt');
  room.askLeader('s1');
  room.remove('s1');
  assert.equal(room.leaderAsk, null);
});
