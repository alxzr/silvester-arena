// Aussetzen im laufenden Spiel: Die Hülle reicht „aktiv“ als isConnected durch, Rundenspiele warten nicht auf Aussetzende.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run, players } from './stub-game.mjs';
import { GameShell, GameClock } from '../web/core/shell.js';
import { Room } from '../web/core/room.js';

const estimate = (await import('../web/games/estimate/tv.js')).default;

test('Hülle: isAway kommt im ctx an; Weggehen/Zurückkommen erreicht das Spiel, zu wenige Aktive → Pause', () => {
  const room = new Room();
  for (const n of ['Anna', 'Ben']) room.join(n, n);
  const calls = [];
  const def = {
    minPlayers: 2,
    create: (ctx) => ({ ctx, start() {}, syncPlayer() {}, onMessage() {}, onPlayerLeft: (id) => calls.push(`left ${id}`), onPlayerReturned: (id) => calls.push(`back ${id}`) }),
  };
  const host = {
    send() {}, sound: {}, toast() {}, customWords: () => [], finish() {}, onError: (e) => { throw e; }, onPauseChange() {},
    isConnected: (id) => room.isActive(id), isAway: (id) => !!room.get(id)?.away,
  };
  const shell = new GameShell(def, { players: room.players, stage: null, options: {}, host, clock: new GameClock(() => 0), raf: null });
  shell.start();
  assert.equal(shell.ctx.isAway('s2'), false);
  // wie main.js onAway: Raum ändern, bei Wechsel von „aktiv“ die Hülle informieren
  assert.equal(room.setAway('s2', true), true);
  shell.playerLeft('s2');
  assert.equal(shell.ctx.isAway('s2'), true);
  assert.equal(shell.ctx.isConnected('s2'), false);
  assert.ok(shell.pauseReasons.has('players'), 'zu zweit: Spiel wartet');
  assert.equal(room.setAway('s2', false), true);
  shell.playerReturned('s2');
  assert.equal(shell.pauseReasons.has('players'), false);
  assert.deepEqual(calls, ['left s2', 'back s2']);
  shell.destroy();
});

test('Hülle ohne isAway im Host (ältere Aufrufer): ctx.isAway ist immer false', () => {
  const def = { minPlayers: 1, create: (ctx) => ({ ctx, start() {}, syncPlayer() {}, onMessage() {} }) };
  const host = { send() {}, sound: {}, toast() {}, customWords: () => [], finish() {}, onError: (e) => { throw e; }, onPauseChange() {}, isConnected: () => true };
  const shell = new GameShell(def, { players: [{ id: 'a' }], stage: null, options: {}, host, clock: new GameClock(() => 0), raf: null });
  assert.equal(shell.ctx.isAway('a'), false);
  shell.destroy();
});

test('Rundenspiel: Aussetzende bremsen nicht – Runde schließt, sobald die anderen drei geantwortet haben; zurück → spielt mit', () => {
  const room = new Room();
  for (const n of ['Anna', 'Ben', 'Cem', 'Dana']) room.join(n, n);
  const ids = { p1: 's1', p2: 's2', p3: 's3', p4: 's4' };
  const g = run(estimate, players(4), { rounds: 3, time: 25 }, {
    connected: (id) => room.isActive(ids[id]),
    ctx: { isAway: (id) => !!room.get(ids[id])?.away },
  });
  g.advance(3000);
  assert.equal(g.game.phase, 'answer');
  room.setAway('s2', true);
  g.game.onPlayerLeft('p2');
  for (const id of ['p1', 'p3', 'p4']) g.msg(id, { action: 'answer', round: 0, value: 100 });
  assert.equal(g.game.phase, 'closing', 'nicht bis zum Zeitlimit gewartet');
  g.advance(1500);
  assert.equal(g.game.phase, 'reveal');
  // Ben ist wieder da und spielt die nächste Runde mit: Sie wartet jetzt auch auf ihn
  room.setAway('s2', false);
  g.game.onPlayerReturned('p2');
  while (g.game.phase !== 'answer' && !g.error) g.advance(500);
  assert.equal(g.game.index, 1);
  for (const id of ['p1', 'p3', 'p4']) g.msg(id, { action: 'answer', round: 1, value: 100 });
  assert.equal(g.game.phase, 'answer', 'wartet auf Ben');
  g.msg('p2', { action: 'answer', round: 1, value: 90 });
  assert.equal(g.game.phase, 'closing');
  assert.equal(g.error, null);
});

test('Minigolf: Wer aussetzt, wird ohne „Handy entsperren“-Wartezeit übersprungen; zurück → spielt wieder mit', async () => {
  globalThis.localStorage ??= undefined;
  const def = (await import('../web/games/golf/tv.js')).default;
  const away = new Set();
  const g = run(def, players(3), { holes: 3, level: 'easy' }, {
    connected: (id) => !away.has(id),
    ctx: { isAway: (id) => away.has(id) },
    patch: (game) => { for (const k of ['renderStatic', 'banner', 'showWait', 'renderHead', 'renderCard', 'ripple']) game[k] = () => {}; },
  });
  const tick = (ms) => g.advance(ms, 10, () => g.game.update(0.01));
  tick(3000);
  const l = g.game.logic;
  const id = l.current;
  away.add(id);
  g.game.onPlayerLeft(id);
  assert.equal(g.game.waitingFor, null, 'keine Wartefrist');
  assert.notEqual(l.current, id, 'Zug ist weiter');
  assert.match(g.toasts.join(' '), /setzt aus – Zug übersprungen/);
  away.delete(id);
  g.game.onPlayerReturned(id);
  assert.ok(l.order.includes(id));
  assert.equal(g.error, null);
});
