// Aussetzen und Gehen: „aktiv“ = verbunden und setzt nicht aus (web/core/room.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Room, LEADER_ASK_MS } from '../web/core/room.js';

function fourRoom() {
  const room = new Room();
  for (const n of ['Anna', 'Ben', 'Cleo', 'Dora']) room.join(n.toLowerCase(), n);
  return room;
}

test('Aussetzen: zählt nicht als aktiv, bleibt aber verbunden; wieder da → aktiv', () => {
  const room = fourRoom();
  assert.equal(room.setAway('s2', true), true, 'aktiv → inaktiv');
  assert.equal(room.get('s2').connected, true);
  assert.equal(room.isActive('s2'), false);
  assert.deepEqual(room.active().map((p) => p.id), ['s1', 's3', 's4']);
  assert.equal(room.connected().length, 4);
  assert.equal(room.setAway('s2', true), false, 'doppelt: keine Änderung');
  assert.equal(room.setAway('s2', false), true);
  assert.equal(room.isActive('s2'), true);
  assert.equal(room.setAway('nix', true), false);
});

test('Aussetzen ändert „aktiv“ nicht, wenn das Handy ohnehin getrennt ist', () => {
  const room = fourRoom();
  room.setConnected('s3', false);
  assert.equal(room.setAway('s3', true), false, 'war schon inaktiv');
  assert.equal(room.get('s3').away, true);
  // Handy kommt zurück: bleibt aussetzend, bis „Bin wieder da“
  room.join('cleo', 'Cleo');
  assert.equal(room.get('s3').connected, true);
  assert.equal(room.isActive('s3'), false);
});

test('Leitung setzt aus → Vertretung leitet; zurück → feste Leitung wieder', () => {
  const room = fourRoom();
  assert.equal(room.leader.id, 's1');
  room.setAway('s1', true);
  assert.equal(room.leader.id, 's2');
  assert.equal(room.isStandIn('s2'), true);
  assert.equal(room.leaderId, 's1', 'feste Leitung bleibt');
  room.setAway('s1', false);
  assert.equal(room.leader.id, 's1');
});

test('Setzen alle aus, bleibt die feste Leitung (niemand ist ausgesperrt)', () => {
  const room = fourRoom();
  for (const p of room.players) room.setAway(p.id, true);
  assert.equal(room.leader.id, 's1');
  room.setConnected('s1', false);
  assert.equal(room.leader.id, 's2', 'erster verbundener Platz');
});

test('Leitung übernehmen: Aussetzende können nicht bitten; setzt die Leitung aus, vertritt der Bittende sofort', () => {
  const room = fourRoom();
  room.setAway('s2', true);
  assert.equal(room.askLeader('s2'), null);
  // Leitung s1 setzt aus → s2 ist ebenfalls aus, Vertretung ist s3; s4 bittet → sofort, aber nur als Vertretung
  room.setAway('s1', true);
  assert.equal(room.askLeader('s4'), 'standIn');
  assert.equal(room.leader.id, 's4');
  assert.equal(room.isStandIn('s4'), true);
  assert.equal(room.leaderId, 's1', 'feste Leitung bleibt');
  assert.equal(room.pendingAsk(), null, 'keine Rückfrage');
  // „Bin wieder da“ → die feste Leitung hat das Menü sofort wieder
  room.setAway('s1', false);
  assert.equal(room.leader.id, 's1');
});

test('Leitung setzt aus, Bittender vertritt und wählt „Leitung behalten“ → bleibt nach „Bin wieder da“', () => {
  const room = fourRoom();
  room.setAway('s1', true);
  assert.equal(room.askLeader('s3'), 'standIn');
  assert.equal(room.setLeader('s3'), true);
  room.setAway('s1', false);
  assert.equal(room.leader.id, 's3');
  assert.equal(room.leaderId, 's3');
});

test('Leitung ist getrennt (nicht nur aussetzend) → Bitte gibt die Leitung sofort und fest ab', () => {
  const room = fourRoom();
  room.setConnected('s1', false);
  assert.equal(room.askLeader('s4'), 'now');
  assert.equal(room.leaderId, 's4');
});

test('Offene Bitte: Leitung setzt aus → Bittender vertritt sofort; Bittende setzt aus → verfällt', () => {
  let t = 1000;
  const room = fourRoom();
  room.now = () => t;
  assert.equal(room.askLeader('s3'), 'ask');
  room.setAway('s1', true);
  assert.deepEqual(room.settleAsk(), { from: 's3', to: 's1', given: true, standIn: true });
  assert.equal(room.leaderId, 's1', 'nur Vertretung, feste Leitung bleibt');
  assert.equal(room.leader.id, 's3', 'nicht der erste aktive Platz s2');
  assert.equal(room.isStandIn('s3'), true);
  room.setAway('s1', false);
  assert.equal(room.leader.id, 's1', '„Bin wieder da“ gibt die Leitung zurück');

  const r2 = fourRoom();
  r2.now = () => t;
  assert.equal(r2.askLeader('s3'), 'ask');
  r2.setAway('s3', true);
  t += LEADER_ASK_MS + 1;
  assert.equal(r2.settleAsk(), null);
  assert.equal(r2.leaderId, 's1');
});

test('Abend verlassen ohne Punkte: Platz wird frei; Leitung geht an den nächsten', () => {
  const room = fourRoom();
  assert.deepEqual(room.leave('s1'), { kept: false, heir: null });
  assert.equal(room.get('s1'), undefined);
  assert.equal(room.players.length, 3);
  assert.equal(room.leader.id, 's2');
  assert.equal(room.join('neu', 'Emil').ok, true, 'Platz frei für Neue');
  assert.equal(room.leave('nix'), null);
});

test('Abend verlassen mit Punkten: Platz bleibt getrennt mit Punkten stehen, gleicher Name bekommt ihn zurück', () => {
  const room = fourRoom();
  room.get('s2').total = 9;
  room.setAway('s2', true);
  assert.deepEqual(room.leave('s2'), { kept: true, heir: null });
  const seat = room.get('s2');
  assert.equal(seat.connected, false);
  assert.equal(seat.device, null);
  assert.equal(seat.away, false, 'wer zurückkommt, spielt wieder mit');
  assert.equal(seat.total, 9);
  assert.equal(room.byDevice('ben'), undefined, 'Gerät hat keinen Platz mehr');
  // Gleiches Gerät tritt neu bei → wie Wiedereinstieg über den Namen
  const back = room.join('ben', 'Ben');
  assert.equal(back.ok, true);
  assert.equal(back.player.id, 's2');
  assert.equal(back.player.total, 9);
  assert.equal(room.isActive('s2'), true);
});

test('Abend verlassen im laufenden Spiel (ohne Punkte): Platz bleibt bis zum Spielende stehen', () => {
  const room = fourRoom();
  room.isBusy = (id) => id === 's3';
  assert.deepEqual(room.leave('s3'), { kept: true, heir: null });
  assert.equal(room.get('s3').connected, false);
});

test('Abend verlassen: offene Bitte um die Leitung verfällt', () => {
  const room = fourRoom();
  room.get('s2').total = 1;
  room.askLeader('s2');
  room.leave('s2');
  assert.equal(room.pendingAsk(), null);
});

test('Aussetzen überlebt einen TV-Neustart (gespeichert)', () => {
  const room = fourRoom();
  room.setAway('s4', true);
  const back = Room.fromJSON(JSON.parse(JSON.stringify(room.toJSON())), { now: Date.now() });
  assert.equal(back.get('s4').away, true);
  assert.equal(back.get('s1').away, false);
  // alter Speicherstand ohne Feld
  const old = room.toJSON();
  for (const p of old.players) delete p.away;
  assert.equal(Room.fromJSON(old, { now: Date.now() }).get('s4').away, false);
});

test('Leitung verlässt den Abend: neue feste Leitung ist ein aktiver Platz (nicht wer aussetzt)', () => {
  const room = fourRoom();
  room.setAway('s2', true);
  room.leave('s1');
  assert.equal(room.leaderId, 's3');
});

test('Gefragte Leitung verlässt den Abend (ohne Punkte) → der Bittende bekommt die Leitung', () => {
  const room = fourRoom();
  assert.equal(room.askLeader('s3'), 'ask');
  assert.deepEqual(room.leave('s1'), { kept: false, heir: 's3' });
  assert.equal(room.leaderId, 's3', 'nicht der erste aktive Platz s2');
  assert.equal(room.pendingAsk(), null);
});

test('Gefragte Leitung verlässt den Abend (mit Punkten) → der Bittende bekommt die Leitung fest', () => {
  const room = fourRoom();
  room.get('s1').total = 5;
  assert.equal(room.askLeader('s3'), 'ask');
  assert.deepEqual(room.leave('s1'), { kept: true, heir: 's3' });
  assert.equal(room.leaderId, 's3');
  assert.equal(room.leader.id, 's3');
  assert.equal(room.isStandIn('s3'), false);
});

test('Bittender verlässt den Abend → Bitte verfällt, Leitung bleibt', () => {
  const room = fourRoom();
  room.askLeader('s3');
  assert.deepEqual(room.leave('s3'), { kept: false, heir: null });
  assert.equal(room.leaderId, 's1');
  assert.equal(room.pendingAsk(), null);
});

// ---- Eine Regel für alle Reihenfolgen: Setzt die Leitung aus, ist jede Übernahme eine Vertretung (N2/N10) ----

test('Leitung setzt aus, Handy inzwischen gesperrt → Bitte ist trotzdem nur Vertretung', () => {
  const room = fourRoom();
  room.setAway('s1', true);
  room.setConnected('s1', false);
  assert.equal(room.askKind(), 'standIn');
  assert.equal(room.askLeader('s3'), 'standIn');
  assert.equal(room.leaderId, 's1');
  assert.equal(room.leader.id, 's3');
  room.join('anna', 'Anna');
  room.setAway('s1', false);
  assert.equal(room.leader.id, 's1');
});

test('Offene Bitte, Leitung setzt aus mit gesperrtem Handy → Vertretung (nicht fest)', () => {
  const room = fourRoom();
  assert.equal(room.askLeader('s4'), 'ask');
  room.setAway('s1', true);
  room.setConnected('s1', false);
  assert.equal(room.settleAsk().standIn, true);
  assert.equal(room.leaderId, 's1');
  assert.equal(room.leader.id, 's4');
});

test('Automatische Vertretung, ein anderer bittet → der Bittende vertritt', () => {
  const room = fourRoom();
  room.setAway('s1', true);
  assert.equal(room.leader.id, 's2');
  assert.equal(room.askLeader('s3'), 'standIn');
  assert.equal(room.leader.id, 's3');
});

for (const points of [0, 5]) {
  test(`Aussetzende Leitung verlässt den Abend (${points ? 'mit' : 'ohne'} Punkte) → Leitung bleibt bei der per Bitte bestimmten Vertretung`, () => {
    const room = fourRoom();
    room.get('s1').total = points;
    room.setAway('s1', true);
    assert.equal(room.askLeader('s3'), 'standIn');
    const res = room.leave('s1');
    assert.equal(res.heir, 's3');
    assert.equal(res.kept, points > 0);
    assert.equal(room.leaderId, 's3', 'nicht der erste aktive Platz s2');
    assert.equal(room.leader.id, 's3');
    assert.equal(room.isStandIn('s3'), false, 'jetzt fest');
  });

  test(`Aussetzende Leitung verlässt den Abend (${points ? 'mit' : 'ohne'} Punkte) → automatische Vertretung leitet fest weiter`, () => {
    const room = fourRoom();
    room.get('s1').total = points;
    room.setAway('s1', true);
    room.setAway('s2', true);
    assert.equal(room.leader.id, 's3');
    assert.equal(room.leave('s1').heir, 's3');
    assert.equal(room.leaderId, 's3');
  });
}

test('Vertretung überlebt einen TV-Neustart', () => {
  const room = fourRoom();
  room.setAway('s1', true);
  room.askLeader('s4');
  const back = Room.fromJSON(JSON.parse(JSON.stringify(room.toJSON())), { now: Date.now() });
  assert.equal(back.standInId, 's4');
  for (const n of ['Anna', 'Ben', 'Cleo', 'Dora']) back.join(n.toLowerCase(), n);
  assert.equal(back.leader.id, 's4', 'nicht wieder der erste aktive Platz');
  assert.equal(back.leaderId, 's1');
  // alter Speicherstand ohne Feld / unbekannter Platz
  const old = room.toJSON();
  delete old.standInId;
  assert.equal(Room.fromJSON(old, { now: Date.now() }).standInId, null);
  assert.equal(Room.fromJSON({ ...room.toJSON(), standInId: 's9' }, { now: Date.now() }).standInId, null);
});

test('Leitung ist zurück → Vertretung endet (setzt sie erneut aus, vertritt wieder der erste aktive Platz)', () => {
  const room = fourRoom();
  room.setAway('s1', true);
  room.askLeader('s4');
  room.setAway('s1', false);
  assert.equal(room.standInId, null);
  room.setAway('s1', true);
  assert.equal(room.leader.id, 's2');
});
