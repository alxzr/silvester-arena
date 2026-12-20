import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameClock, GameShell } from '../web/core/shell.js';

function fakeTime() {
  let t = 1000;
  return { now: () => t, advance: (ms) => { t += ms; } };
}

test('Uhr steht während der Pause, Gründe werden gezählt', () => {
  const time = fakeTime();
  const c = new GameClock(time.now);
  time.advance(100);
  assert.equal(c.now(), 100);
  c.pause('midnight');
  c.pause('players');
  time.advance(5000);
  assert.equal(c.now(), 100);
  assert.equal(c.resume('midnight'), false, 'noch ein Grund offen');
  time.advance(1000);
  assert.equal(c.now(), 100);
  assert.equal(c.resume('players'), true);
  time.advance(50);
  assert.equal(c.now(), 150);
});

test('Timer feuern in virtueller Zeit und nicht während der Pause', () => {
  const time = fakeTime();
  const c = new GameClock(time.now);
  const fired = [];
  c.after(1000, () => fired.push('a'));
  const stopB = c.every(300, () => fired.push('b'));
  time.advance(650);
  c.pump();
  assert.deepEqual(fired, ['b', 'b']);
  c.pause('x');
  time.advance(10_000);
  c.pump();
  assert.deepEqual(fired, ['b', 'b']);
  c.resume('x');
  time.advance(400);
  c.pump();
  assert.deepEqual(fired, ['b', 'b', 'b', 'a']);
  stopB();
  time.advance(1000);
  c.pump();
  assert.deepEqual(fired, ['b', 'b', 'b', 'a']);
});

test('Timer, die neue Timer anlegen, laufen nach Fälligkeit', () => {
  const time = fakeTime();
  const c = new GameClock(time.now);
  const order = [];
  c.after(100, () => { order.push(1); c.after(0, () => order.push(2)); });
  c.after(200, () => order.push(3));
  time.advance(300);
  c.pump();
  assert.deepEqual(order, [1, 3, 2], 'neuer Timer ist erst ab "jetzt" fällig');
});

function makeShell(gameImpl, { min = 1, connected = new Set(['a', 'b']), intro = null } = {}) {
  const time = fakeTime();
  const calls = { errors: [], finished: [], pauses: [], sent: [] };
  const def = { minPlayers: min, create: (ctx) => gameImpl(ctx) };
  const shell = new GameShell(def, {
    players: [{ id: 'a' }, { id: 'b' }],
    stage: null,
    options: {},
    intro,
    clock: new GameClock(time.now),
    raf: null,
    host: {
      send: (id, d) => calls.sent.push([id, d]),
      sound: {},
      toast() {},
      customWords: () => [],
      isConnected: (id) => connected.has(id),
      finish: (r) => calls.finished.push(r),
      onError: (e) => calls.errors.push(e.message),
      onPauseChange: (r) => calls.pauses.push([...r]),
    },
  });
  return { shell, time, calls, connected };
}

test('Fehler im Spiel beenden das Spiel sauber statt den TV einzufrieren', () => {
  const { shell, calls } = makeShell(() => ({
    start() {},
    onMessage() { throw new Error('kaputt'); },
    syncPlayer() {},
  }));
  shell.start();
  shell.message('a', {});
  assert.deepEqual(calls.errors, ['kaputt']);
  shell.message('a', {});
  assert.equal(calls.errors.length, 1, 'tote Instanz nimmt nichts mehr an');
  clearInterval(shell.timer);
});

test('Zu wenige Spieler → Pause; Rückkehr → weiter und Handys werden neu synchronisiert', () => {
  const synced = [];
  const { shell, connected, calls } = makeShell(() => ({
    start() {},
    onMessage() {},
    syncPlayer: (id) => synced.push(id),
    onPlayerLeft() {},
    onPlayerReturned() {},
  }), { min: 2 });
  shell.start();
  assert.equal(shell.clock.paused, false);
  connected.delete('b');
  shell.playerLeft('b');
  assert.deepEqual([...shell.pauseReasons], ['players']);
  const received = [];
  shell.game.onMessage = (id) => received.push(id);
  shell.message('a', {});
  assert.deepEqual(received, [], 'Eingaben während Pause werden verworfen');
  connected.add('b');
  shell.playerReturned('b');
  assert.equal(shell.clock.paused, false);
  assert.ok(synced.includes('a') && synced.includes('b'));
  assert.ok(calls.pauses.length >= 2);
  clearInterval(shell.timer);
});

test('Timer über ctx sind gegen Fehler geschützt', () => {
  const { shell, time, calls } = makeShell((ctx) => ({
    start() { ctx.after(100, () => { throw new Error('timer kaputt'); }); },
    onMessage() {},
    syncPlayer() {},
  }));
  shell.start();
  time.advance(200);
  shell.clock.pump();
  assert.deepEqual(calls.errors, ['timer kaputt']);
  clearInterval(shell.timer);
});

test('finish beendet genau einmal', () => {
  const { shell, calls } = makeShell((ctx) => ({
    start() { ctx.finish([{ id: 'a', place: 1 }]); ctx.finish([]); },
    onMessage() {},
    syncPlayer() {},
  }));
  shell.start();
  assert.equal(calls.finished.length, 1);
});

test('Regelkarte: Spiel startet erst nach Ablauf oder Überspringen, Eingaben bis dahin verworfen', () => {
  const log = [];
  const intro = { ms: 5000, html: '', view: { type: 'view', view: 'rules' } };
  const { shell, time, calls } = makeShell(() => ({
    start() { log.push('start'); },
    onMessage() { log.push('msg'); },
    syncPlayer(id) { log.push(`sync ${id}`); },
    onSkip() { log.push('skip'); },
  }), { intro });
  shell.start();
  assert.equal(shell.inIntro, true);
  assert.ok(calls.sent.some(([, d]) => d.view === 'rules'));
  shell.message('a', {});
  shell.skip(); // überspringt die Karte, nicht den Spielzug
  assert.deepEqual(log.slice(0, 1), ['start']);
  assert.ok(!log.includes('msg') && !log.includes('skip'));
  time.advance(6000);
  shell.clock.pump();
  assert.equal(log.filter((x) => x === 'start').length, 1, 'Timer startet nicht doppelt');
  shell.destroy();

  const log2 = [];
  const b = makeShell(() => ({ start() { log2.push('start'); }, onMessage() {}, syncPlayer() {} }), { intro });
  b.shell.start();
  b.time.advance(4000);
  b.shell.clock.pump();
  assert.deepEqual(log2, []);
  b.time.advance(1500);
  b.shell.clock.pump();
  assert.deepEqual(log2, ['start']);
  b.shell.destroy();
});

test('Regelkarte: wer währenddessen geht, wird dem Spiel nach dem Start gemeldet; „gesehen“ erst beim Start', () => {
  const left = [];
  let begun = 0;
  const intro = { ms: 5000, html: '', view: { type: 'view', view: 'rules' }, onBegin: () => begun++ };
  const { shell, connected } = makeShell(() => ({
    start() {},
    onMessage() {},
    syncPlayer() {},
    onPlayerLeft: (id) => left.push(id),
  }), { intro });
  shell.start();
  connected.delete('b');
  shell.playerLeft('b');
  assert.deepEqual(left, [], 'während der Karte noch nicht');
  assert.equal(begun, 0);
  shell.skip();
  assert.deepEqual(left, ['b']);
  assert.equal(begun, 1);
  shell.destroy();
});

test('Spiel-Kontext trägt Silvester-Zustand (season, seasonMode)', () => {
  let ctx = null;
  const def = { minPlayers: 1, create: (c) => { ctx = c; return {}; } };
  const host = { send() {}, sound: {}, toast() {}, customWords: () => [], isConnected: () => true, finish() {}, onError() {}, onPauseChange() {} };
  new GameShell(def, { players: [{ id: 'a' }], stage: null, options: {}, raf: null, host, season: true, seasonMode: 'on' });
  assert.equal(ctx.season, true);
  assert.equal(ctx.seasonMode, 'on');
  new GameShell(def, { players: [{ id: 'a' }], stage: null, options: {}, raf: null, host });
  assert.equal(ctx.season, false);
  assert.equal(ctx.seasonMode, 'auto');
});

test('Nachrichten von Plätzen außerhalb des Spiels erreichen das Spiel nicht', () => {
  const got = [];
  const { shell } = makeShell(() => ({ start() {}, onMessage: (id) => got.push(id) }));
  shell.start();
  shell.message('a', { action: 'x' });
  shell.message('zuschauer', { action: 'x' });
  clearInterval(shell.timer);
  assert.deepEqual(got, ['a']);
});

test('Absturz in onPlayerLeft: tote Shell meldet keine Pause mehr', () => {
  const connected = new Set(['a', 'b']);
  const { shell, calls } = makeShell(() => ({ start() {}, onPlayerLeft() { throw new Error('kaputt'); } }), { min: 2, connected });
  shell.start();
  const before = calls.pauses.length;
  connected.delete('b');
  shell.playerLeft('b');
  clearInterval(shell.timer);
  assert.equal(calls.errors.length, 1);
  assert.equal(calls.pauses.length, before, 'kein onPauseChange nach dem Absturz');
});
