// Automatische Grafik-Stufe: Ein künstlich gebremster TV (jedes Bild kostet ~38 ms → ~25 FPS) stuft
// mitten im Haubenalarm stufenweise herunter. Das Spiel bleibt steuerbar und die Spielzeit läuft
// weiter wie die echte Zeit (gleich lange Runde), die Stufe wird gemerkt und in der Debug-Ecke gezeigt.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPhone, startGame, shot, watchErrors } from './harness.mjs';

let server;
let browser;
before(async () => {
  server = await startServer();
  browser = await launch();
});
after(async () => {
  await browser?.close();
  server?.stop();
});

/** Bremst den TV: das erste requestAnimationFrame-Callback jedes Bildes rechnet `ms` lang (busy wait). */
const SLOW = (ms) => `(() => {
  window.__slowMs = ${ms};
  const raf = window.requestAnimationFrame.bind(window);
  let lastT = -1;
  window.requestAnimationFrame = (cb) => raf((t) => {
    if (t !== lastT) {
      lastT = t;
      const end = performance.now() + (window.__slowMs || 0);
      while (performance.now() < end) {}
    }
    cb(t);
  });
})();`;

test('Gebremster TV stuft herunter, Haubenalarm bleibt spielbar und gleich schnell', async () => {
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  await ctx.addInitScript(SLOW(38));
  const tv = await ctx.newPage();
  watchErrors(tv, 'tv', errors);
  // ?perf=auto: Automatik auch unter Testautomatisierung (sonst bewusst aus)
  await tv.goto(`${server.base}/tv/?debug=1&season=off&perf=auto`);
  await tv.waitForSelector('#perf-badge');
  await tv.waitForFunction(() => /Stufe 0/.test(document.getElementById('perf-badge').textContent), null, { timeout: 5000 });
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  await tv.waitForSelector('.slot.filled');
  await startGame(anna, 'Haubenalarm', ['60 s']);
  await tv.waitForFunction(() => window.__tiel?.stage === 'play', null, { timeout: 20000 });
  await anna.waitForSelector('.tp-j', { timeout: 10000 });

  // Messbeginn: Spielzeit (Logik) gegen echte Zeit
  const t0 = await tv.evaluate(() => ({ wall: performance.now(), game: window.__tiel.logic.t }));
  // Stufe 3 nach ~3 × 3 s Ruckeln
  await tv.waitForFunction(() => window.__perf.level === 3, null, { timeout: 25000 });
  // das nächste Bild (30-FPS-Takt, unter Last auch später) zeichnet erst in der neuen Auflösung
  await tv.waitForFunction(() => document.querySelector('.tiel-fg').width === 960, null, { timeout: 2000 }).catch(() => {});
  const at3 = await tv.evaluate(() => ({
    canvas: document.querySelector('.tiel-fg').width,
    eco: document.body.classList.contains('eco'),
    fps: window.__perf.fps,
    stored: JSON.parse(localStorage.getItem('silvester-arena.perf')),
  }));
  assert.equal(at3.canvas, 960, 'Stufe 3: halbe Canvas-Auflösung');
  assert.equal(at3.eco, true, 'ab Stufe 1: Effekte reduziert (body.eco)');
  assert.equal(at3.fps, 30);
  assert.equal(at3.stored.level, 3, 'Stufe im localStorage gemerkt');

  // Spielbar: Anna läuft nach rechts – ihr Sittich bewegt sich
  const x0 = await tv.evaluate(() => window.__tiel.logic.byId[Object.keys(window.__tiel.byId)[0]].x);
  await anna.keyboard.down('ArrowRight');
  await anna.waitForTimeout(900);
  await anna.keyboard.up('ArrowRight');
  const x1 = await tv.evaluate(() => window.__tiel.logic.byId[Object.keys(window.__tiel.byId)[0]].x);
  assert.ok(x1 - x0 > 60 || x1 > 1800, `Sittich läuft nach rechts (${x0.toFixed(0)} → ${x1.toFixed(0)})`);

  // Gleich lange Runde: die Spielzeit lief trotz ~25 FPS und Abstufen wie die echte Zeit
  await tv.waitForTimeout(3000);
  const t1 = await tv.evaluate(() => ({ wall: performance.now(), game: window.__tiel.logic.t }));
  const wall = (t1.wall - t0.wall) / 1000;
  const game = t1.game - t0.game;
  assert.ok(wall > 8, `genug gemessen (${wall.toFixed(1)} s)`);
  assert.ok(Math.abs(game / wall - 1) < 0.1, `Spielzeit ${game.toFixed(1)} s in ${wall.toFixed(1)} s echter Zeit`);

  const badge = await tv.textContent('#perf-badge');
  assert.match(badge, /Stufe 3/);
  await shot(tv, 'perf-auto-level3');

  // Mitten im Spiel wird nicht wieder hochgestuft, auch wenn es plötzlich flüssig läuft
  await tv.evaluate(() => { window.__slowMs = 0; });
  await tv.waitForTimeout(1500);
  assert.equal(await tv.evaluate(() => window.__perf.level), 3);

  // Lobby im Debug-Modus zeigt die Stufe; nach Neustart (gleiches Gerät) bleibt sie gemerkt
  await tv.evaluate(() => window.__arena.finishGame());
  await tv.reload();
  await tv.waitForSelector('#perf-badge');
  await tv.waitForFunction(() => /Stufe 3/.test(document.getElementById('perf-badge').textContent), null, { timeout: 5000 });
  await ctx.close();
  assert.deepEqual(errors, []);
});

test('Ohne ?perf=auto bleibt die Automatik unter Testautomatisierung aus (stabile Tests)', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  await ctx.addInitScript(SLOW(40));
  const tv = await ctx.newPage();
  await tv.goto(`${server.base}/tv/?debug=1&season=off`);
  await tv.waitForSelector('#perf-badge');
  await tv.waitForTimeout(1200);
  assert.match(await tv.textContent('#perf-badge'), /Stufe 0 \(fest\)/);
  await ctx.close();
});
