import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Room, PLAYER_COLORS, OFFER_MS } from '../web/core/room.js';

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

test('Lobby-Aufräumen entfernt nur getrennte Plätze ohne Punkte', () => {
  const room = new Room();
  room.join('a', 'A');
  room.join('b', 'B');
  room.get('s2').total = 3;
  room.setConnected('s1', false);
  room.setConnected('s2', false);
  room.removeDisconnected();
  assert.deepEqual(room.players.map((p) => p.id), ['s2']);
});

test('Lobby: gesperrtes Handy behält seinen Platz eine Weile', () => {
  const room = new Room();
  let t = 1000;
  room.now = () => t;
  room.join('a', 'A');
  room.join('b', 'B');
  room.setConnected('s1', false);
  t += 60_000;
  assert.equal(room.removeDisconnected(5 * 60_000), false);
  assert.equal(room.players.length, 2);
  assert.equal(room.leaderId, 's1');
  t += 5 * 60_000;
  assert.equal(room.removeDisconnected(5 * 60_000), true);
  assert.deepEqual(room.players.map((p) => p.id), ['s2']);
  assert.equal(room.leader.id, 's2');
});

test('Voller Raum: getrennter Platz ohne Punkte macht Neuen Platz, mit Punkten nicht', () => {
  const room = new Room();
  room.canEvict = () => true;
  ['a', 'b', 'c', 'd'].forEach((d) => room.join(d, d.toUpperCase()));
  for (const p of room.players) p.total = 1;
  room.get('s3').total = 0;
  room.setConnected('s3', false);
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
