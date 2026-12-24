import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreTimes, planRounds, precisionPoints, fmtSec, revealPlan, wayOff } from '../web/games/timing/logic.js';

test('Genauigkeit gibt Punkte, die Genauesten +1', () => {
  const { gains, order } = scoreTimes(10, { a: 10.03, b: 9.8, c: 11.2, d: 14 });
  assert.deepEqual(order.map((o) => o.id), ['a', 'b', 'c', 'd']);
  assert.equal(gains.a, 5 + 1);
  assert.equal(gains.b, 2);
  assert.equal(gains.c, undefined);
  assert.equal(gains.d, undefined);
});

test('Gleichstand: beide bekommen den Bonus; allein kein Bonus', () => {
  const { gains } = scoreTimes(8, { a: 7.9, b: 8.1 });
  assert.equal(gains.a, 3 + 1);
  assert.equal(gains.b, 3 + 1);
  assert.deepEqual(scoreTimes(8, { a: 8 }).gains, { a: 5 });
  assert.deepEqual(scoreTimes(8, {}).gains, {});
});

test('Rundenplan: Ausblenden wird schneller, Countdown-Runden, nie zweimal dieselbe Zeit', () => {
  const plan = planRounds(8, () => 0.4);
  assert.equal(plan.length, 8);
  assert.ok(plan[0].visible >= plan[7].visible);
  assert.equal(plan[7].visible, 0);
  assert.equal(plan[2].mode, 'down');
  for (let i = 1; i < plan.length; i++) assert.notEqual(plan[i].target, plan[i - 1].target);
  assert.equal(precisionPoints(0.6), 1);
  assert.equal(precisionPoints(0.61), 0);
  assert.equal(fmtSec(9.876), '9,88');
});

test('kein Bonus für den „am wenigsten Schlechten“', async () => {
  const { scoreTimes } = await import('../web/games/timing/logic.js');
  const { gains, order } = scoreTimes(10, { a: 12, b: 13 });
  assert.deepEqual(gains, {});
  assert.ok(order.every((o) => !o.best));
});

test('Rundenplan: Schlussrunde blind, Störuhr, lange Runde, krumme Zeiten ohne Wiederholung', async () => {
  const { TARGETS, LONG_TARGET, FAKE_RATES } = await import('../web/games/timing/logic.js');
  const { makeRng } = await import('../web/shared/util.js');
  assert.ok(TARGETS.some((t) => !Number.isInteger(t)), 'krumme Zielzeiten dabei');
  for (let seed = 1; seed <= 60; seed++) {
    for (const n of [1, 2, 3, 5, 8, 12]) {
      const plan = planRounds(n, makeRng(seed));
      assert.equal(plan.length, n);
      const last = plan[n - 1];
      assert.equal(last.mode, 'final', `${n}: letzte Runde ist die Schlussrunde`);
      assert.equal(last.visible, 0, 'Schlussrunde blind');
      const fakes = plan.filter((r) => r.mode === 'fake');
      assert.equal(fakes.length, n >= 12 ? 2 : n >= 4 ? 1 : 0, `${n}: Störuhren`);
      for (const f of fakes) {
        assert.equal(f.visible, 0, 'Störuhr: am Handy blind');
        assert.ok(FAKE_RATES.includes(f.rate) && f.rate !== 1);
      }
      assert.notEqual(plan[0].mode, 'fake', 'erste Runde ist normal');
      assert.equal(plan.filter((r) => r.target === LONG_TARGET).length, n >= 5 ? 1 : 0, `${n}: lange Runde`);
      for (const r of plan) {
        if (r.mode === 'down') assert.ok(Number.isInteger(r.target), 'Countdown nur mit glatten Zeiten');
        assert.ok(r.visible <= Math.max(0, r.target - 2));
      }
      for (let i = 1; i < n; i++) assert.notEqual(plan[i].target, plan[i - 1].target);
      // bis 8 Runden keine Zielzeit doppelt (9 normale + eine lange)
      if (n <= 8) assert.equal(new Set(plan.map((r) => r.target)).size, n, `${n}: Wiederholung`);
    }
  }
});

test('Schlussrunde: doppelte Punkte, auch der Bonus', async () => {
  const { applyFactor } = await import('../web/games/timing/logic.js');
  const res = applyFactor(scoreTimes(10, { a: 10.03, b: 9.8, c: 14 }), 2);
  assert.deepEqual(res.gains, { a: 12, b: 4 });
  assert.deepEqual(res.order.map((o) => o.points), [12, 4, 0]);
  const same = scoreTimes(10, { a: 10 });
  assert.equal(applyFactor(same, 1), same);
});

test('TV: Störuhr läuft erst ab START, stoppt in der Pause; Schlussrunde zählt doppelt', async () => {
  const { run, players } = await import('./stub-game.mjs');
  const def = (await import('../web/games/timing/tv.js')).default;
  const g = run(def, players(2), { rounds: 5 });
  const game = g.game;
  // Plan festlegen: Runde 1 Störuhr, Runde 2 Schlussrunde
  game.rounds = [{ target: 8, visible: 0, mode: 'fake', rate: 1.3 }, { target: 5, visible: 0, mode: 'final' }];
  g.advance(4000);
  assert.equal(game.phase, 'answer');
  assert.equal(game.fakeTimer ?? null, null, 'vor START steht die Störuhr');
  const view = g.sent.filter(([id, d]) => id === 'p1' && d.view === 'timing.play').pop()[1];
  assert.equal(view.mode, 'fake');
  assert.equal(view.visible, 0);
  g.msg('p1', { action: 'started', round: 0 });
  assert.ok(game.fakeTimer, 'Störuhr läuft');
  game.onPause();
  assert.equal(game.fakeTimer, null, 'Pause hält die Störuhr an');
  g.msg('p1', { action: 'started', round: 0 });
  g.advance(8000);
  g.msg('p1', { action: 'answer', round: 0, value: 8.02 });
  g.msg('p2', { action: 'answer', round: 0, value: 7.7 });
  g.advance(1500);
  assert.equal(game.phase, 'reveal');
  assert.equal(game.result.gains.p1, 5 + 1, 'Störuhr: normale Punkte');
  assert.ok(game.result.lines.p1.notes.some((n) => String(n).includes('30 % zu schnell')));
  g.advance(20000);
  assert.equal(game.index, 1);
  g.advance(4000);
  assert.equal(game.phase, 'answer');
  const fin = g.sent.filter(([id, d]) => id === 'p2' && d.view === 'timing.play').pop()[1];
  assert.equal(fin.mode, 'final');
  assert.equal(fin.factor, 2);
  g.msg('p1', { action: 'started', round: 1 });
  g.msg('p2', { action: 'started', round: 1 });
  g.advance(5000);
  g.msg('p1', { action: 'answer', round: 1, value: 5.1 });
  g.msg('p2', { action: 'answer', round: 1, value: 5.5 });
  g.advance(1500);
  assert.equal(game.phase, 'reveal');
  assert.deepEqual(game.result.gains, { p1: (3 + 1) * 2, p2: 1 * 2 });
  assert.match(game.result.html, /Schlussrunde/);
  assert.ok(game.result.lines.p1.notes.some((n) => String(n).includes('doppelte Punkte')));
  assert.equal(g.error, null);
});

test('TV: wer mit laufender Uhr aussetzt, hält die Runde nicht auf und zählt nicht (Rampe zeigt „setzt aus“)', async () => {
  const { run, players } = await import('./stub-game.mjs');
  const def = (await import('../web/games/timing/tv.js')).default;
  const online = { p1: true, p2: true };
  const away = { p2: false };
  const g = run(def, players(2), { rounds: 5 }, { connected: (id) => online[id], ctx: { isAway: (id) => !!away[id] } });
  const game = g.game;
  game.rounds = [{ target: 20, visible: 0, mode: 'up' }, { target: 5, visible: 0, mode: 'final' }];
  g.advance(4000);
  assert.equal(game.phase, 'answer');
  g.msg('p1', { action: 'started', round: 0 });
  g.msg('p2', { action: 'started', round: 0 });
  g.advance(3000);
  g.msg('p1', { action: 'answer', round: 0, value: 3 });
  online.p2 = false;
  away.p2 = true;
  game.onPlayerLeft('p2');
  assert.equal(game.statusMark('p2'), null, 'kein „zählt“ mehr – das Gerüst zeigt „setzt aus“');
  g.advance(1500);
  assert.equal(game.phase, 'reveal', 'Runde löst gleich auf statt am Zeitlimit');
  // Zurück, bevor die Auflösung durch ist, und die alte Uhr schickt noch eine Zeit: zählt nicht
  online.p2 = true;
  away.p2 = false;
  game.onPlayerReturned('p2');
  assert.equal(game.phase, 'reveal');
  assert.deepEqual(Object.keys(game.answers), ['p1'], 'p2 hat keine Zeit');
  assert.equal(g.error, null);
});

test('TV: Verbindung weg bei laufender Uhr → Runde läuft ohne sie weiter, Rückkehr öffnet sie nicht wieder', async () => {
  const { run, players } = await import('./stub-game.mjs');
  const def = (await import('../web/games/timing/tv.js')).default;
  const online = { p1: true, p2: true, p3: true };
  const g = run(def, players(3), { rounds: 5 }, { connected: (id) => online[id] });
  const game = g.game;
  game.rounds = [{ target: 20, visible: 0, mode: 'up' }, { target: 5, visible: 0, mode: 'final' }];
  g.advance(4000);
  for (const id of ['p1', 'p2', 'p3']) g.msg(id, { action: 'started', round: 0 });
  g.advance(2000);
  online.p3 = false;
  game.onPlayerLeft('p3');
  online.p3 = true;
  game.onPlayerReturned('p3'); // gleich wieder da – die Runde zählt für p3 trotzdem nicht mehr
  const last = g.sent.filter(([id]) => id === 'p3').pop()[1];
  assert.equal(last.view, 'kit.wait');
  assert.equal(last.kind, 'idle');
  assert.match(last.text, /Verbindung verloren.*Messung wurde abgebrochen/);
  g.msg('p3', { action: 'answer', round: 0, value: 2 });
  g.msg('p1', { action: 'answer', round: 0, value: 2.1 });
  g.msg('p2', { action: 'answer', round: 0, value: 2.2 });
  g.advance(1500);
  assert.equal(game.phase, 'reveal');
  assert.equal('p3' in game.result.gains, false);
  // Nächste Runde: wieder dabei
  g.advance(20000);
  g.advance(4000);
  assert.equal(game.phase, 'answer');
  g.msg('p3', { action: 'started', round: 1 });
  assert.ok(game.running.has('p3'));
  assert.equal(g.error, null);
});

test('TV: Störuhr läuft weiter, wenn jemand in „closing“ zurückkommt und dann startet', async () => {
  const { run, players } = await import('./stub-game.mjs');
  const def = (await import('../web/games/timing/tv.js')).default;
  const online = { p1: true, p2: true };
  const g = run(def, players(2), { rounds: 5 }, { connected: (id) => online[id] });
  const game = g.game;
  game.rounds = [{ target: 8, visible: 0, mode: 'fake', rate: 1.3 }, { target: 5, visible: 0, mode: 'final' }];
  g.advance(4000);
  g.msg('p1', { action: 'started', round: 0 });
  assert.ok(game.fakeTimer);
  g.advance(3000);
  g.msg('p1', { action: 'answer', round: 0, value: 3 });
  online.p2 = false; // p2 hatte noch nicht gestartet
  game.onPlayerLeft('p2');
  assert.equal(game.phase, 'closing');
  online.p2 = true;
  game.onPlayerReturned('p2');
  assert.equal(game.phase, 'answer');
  g.msg('p2', { action: 'started', round: 0 });
  assert.ok(game.fakeTimer, 'Störuhr tickt wieder');
  assert.ok(game.timers.includes(game.fakeTimer));
  assert.equal(g.error, null);
});

test('TV-Rampe: vor dem START „bereit?“ statt „überlegt“', async () => {
  const { run, players } = await import('./stub-game.mjs');
  const def = (await import('../web/games/timing/tv.js')).default;
  const g = run(def, players(2), { rounds: 5 });
  g.advance(4000);
  assert.match(g.game.statusMark('p1'), /bereit\?/);
  g.msg('p1', { action: 'started', round: 0 });
  assert.match(g.game.statusMark('p1'), /zählt/);
});

test('Zeitplan: Zeiger starten nacheinander, der Genaueste zuletzt; Wecker und Feder nur bei Anlass', () => {
  const order = [{ err: 0.02 }, { err: 0.4 }, { err: 0.9 }, { err: 4 }];
  const plan = revealPlan(10, order);
  for (let i = 1; i < 4; i++) assert.ok(plan.hands[i] < plan.hands[i - 1]);
  assert.equal(plan.ring, plan.stops[0]);
  assert.equal(plan.spring, plan.stops[3]);
  assert.ok(plan.rowsAt > plan.stops[0] && plan.endAt <= 4.7);
  const calm = revealPlan(10, order.slice(1, 3));
  assert.equal(calm.ring, null);
  assert.equal(calm.spring, null);
  assert.equal(revealPlan(10, []).endAt, 0);
  assert.equal(wayOff(4, 1.4), false);
  assert.equal(wayOff(18, 3.7), true);
});

test('TV: Solange jemand zählt, gibt der Ton keinen Takt vor – keine Musik, kein Ticken, keine Spannung', async () => {
  const { run, players } = await import('./stub-game.mjs');
  const def = (await import('../web/games/timing/tv.js')).default;
  const log = [];
  const sound = new Proxy({}, { get: (_, k) => (...a) => log.push([k, ...a]) });
  const g = run(def, players(2), { rounds: 3 }, { sound });
  g.advance(4000);
  assert.equal(g.game.phase, 'answer');
  assert.deepEqual(log.filter(([k]) => k === 'mood').pop(), ['mood', 'none'], 'Musik schweigt schon vor dem START');
  // Kurz vor Ablauf starten: Hier tickten sonst die letzten zehn Sekunden
  g.advance(g.game.deadline - g.clock.now() - 9000);
  g.msg('p1', { action: 'started', round: 0 });
  const from = log.findIndex((_, i) => i >= log.length - 1);
  assert.deepEqual(log[from], ['tension', false]);
  log.length = 0;
  g.advance(6000);
  assert.deepEqual(log, [], 'völlige Stille beim Zählen');
  g.msg('p1', { action: 'answer', round: 0, value: 6 });
  g.game.reveal();
  assert.deepEqual(log.filter(([k]) => k === 'mood').pop(), ['mood', null], 'Musik kommt zurück');
  assert.equal(g.error, null);
});
