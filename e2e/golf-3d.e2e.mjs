// Minigolf in 3D im Browser: Bild steht, Kontextverlust mitten im Schlag → 2D ohne Unterbrechung, Speicher bleibt über
// viele Bahnwechsel gleich – und ohne WebGL wird three.js gar nicht erst geladen.
// Braucht ein Chromium mit Software-WebGL (CHROMIUM=…, siehe harness.mjs); sonst laufen nur die Teile ohne WebGL.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, shot, startGame, golfShot } from './harness.mjs';

let server;
let browser;
let webgl;
before(async () => {
  server = await startServer();
  browser = await launch({ gl: true });
  const page = await browser.newPage();
  webgl = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'));
  await page.close();
});
after(async () => {
  await browser?.close();
  server?.stop();
});

/** Minigolf mit einem Handy starten; three: lief eine Anfrage nach three.js über die Leitung? */
async function play(query, errors) {
  const asked = { tv: false, phone: false };
  const watch = (page, who) => page.on('request', (r) => { if (/three\.module/.test(r.url())) asked[who] = true; });
  const tv = await openTv(browser, server.base, query, errors);
  watch(tv, 'tv');
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  watch(anna, 'phone');
  await tv.waitForSelector('.slot.filled');
  assert.equal(asked.tv, false, 'three.js nicht schon in der Lobby');
  await startGame(anna, 'Minigolf', ['3 (kurz)', 'Leicht']);
  await anna.waitForSelector('.pad', { timeout: 30000 });
  return { tv, anna, asked };
}

test('3D läuft, übersteht einen Schlag und fällt bei verlorenem Kontext ohne Unterbrechung auf 2D zurück', async (t) => {
  if (!webgl) return t.skip('dieses Chromium hat kein WebGL 2');
  const errors = [];
  const { tv, anna, asked } = await play('?season=on&golf=3d', errors);
  await tv.waitForSelector('.golf-world.d3 canvas.gl');
  assert.deepEqual(asked, { tv: true, phone: false });
  // das Bild ist gemalt (nicht einfarbig) und liegt direkt im Dokument
  await tv.waitForSelector('.golf-tag.active .name');
  await shot(tv, 'golf-3d');
  await golfShot(anna, 0, 0.8);
  await tv.waitForTimeout(400);
  await tv.evaluate(() => {
    // derselbe Weg wie bei einem Grafikabsturz am Fernseher
    const gl = document.querySelector('canvas.gl').getContext('webgl2');
    gl.getExtension('WEBGL_lose_context').loseContext();
  });
  await tv.waitForSelector('.golf-world:not(.d3)');
  assert.equal(await tv.locator('canvas.gl').count(), 0);
  assert.equal(await tv.locator('.golf-tag, .golf-plate').count(), 0, 'keine verwaisten Schilder');
  await tv.waitForFunction(() => document.querySelector('.golf-world canvas.fg').width > 100);
  // weiterspielen in 2D: nächster Zug kommt
  await anna.waitForSelector('.pad', { timeout: 40000 });
  await shot(tv, 'golf-3d-rueckfall');
  assert.deepEqual(errors.filter((e) => !/WebGL|CONTEXT_LOST/i.test(e)), []);
  for (const page of [anna, tv]) await page.context().close();
});

test('ohne WebGL spielt sich alles in 2D, three.js wird nie geladen', async () => {
  const errors = [];
  const ctx = browser.newContext;
  browser.newContext = async (...a) => {
    const c = await ctx.apply(browser, a);
    await c.addInitScript(() => {
      const real = globalThis.HTMLCanvasElement.prototype.getContext;
      globalThis.HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return /webgl/.test(kind) ? null : real.call(this, kind, ...rest); };
    });
    return c;
  };
  try {
    const { tv, anna, asked } = await play('?season=off', errors);
    assert.deepEqual(asked, { tv: false, phone: false });
    assert.equal(await tv.locator('canvas.gl').count(), 0);
    assert.ok(await tv.evaluate(() => document.querySelector('.golf-world canvas.bg').width > 100));
    await golfShot(anna, 0, 0.8);
    await anna.waitForSelector('.pad', { state: 'hidden' });
    assert.deepEqual(errors, []);
    for (const page of [anna, tv]) await page.context().close();
  } finally {
    browser.newContext = ctx;
  }
});

test('Absenkung: vom Glanz über „mittel“ nach „leicht“, nie während ein Ball rollt oder jemand zielt', async (t) => {
  if (!webgl) return t.skip('dieses Chromium hat kein WebGL 2');
  const page = await browser.newPage();
  await page.goto(`${server.base}/licenses.html?golf=3d`);
  const r = await page.evaluate(async () => {
    const { View3d } = await import('/games/golf/3d/view.js');
    const { COURSES } = await import('/games/golf/courses.js');
    const { makeBall } = await import('/games/golf/physics.js');
    const host = document.createElement('div');
    const overlay = document.createElement('div');
    document.body.append(host, overlay);
    let pauses = 0;
    const wants = [];
    const perf = { eco: false, level: 0, extras: true, scale: 1, resolution: () => 0.17, particles: (n) => n, pause: () => pauses++, wantExtras: (on) => wants.push(on) };
    let lost = 0;
    const view = new View3d({ host, overlay, players: [{ id: 'a', name: 'Anna', color: '#ff5f8a' }], season: true, perf, isEco: () => false, onLost: () => lost++, standard: 'glanz' });
    view.setCourse(COURSES[3], 4);
    const ball = makeBall(COURSES[3].tee);
    let clock = 0;
    const seen = [];
    const draw = (what, aim = null) => {
      clock += 0.05;
      view.draw({ balls: [{ id: 'a', ball, active: true, waiting: false }], time: clock, aim, playing: true, calm: false }, clock, 1920, 992);
      seen.push(`${what}: ${view.quality.name}, ${host.querySelectorAll('canvas').length} Fläche, ${pauses} Pausen`);
    };
    draw('Start');
    ball.moving = true;
    perf.extras = false;
    draw('rollt');
    draw('rollt weiter');
    ball.moving = false;
    draw('zielt', { angle: 0, power: 0.5 });
    draw('ruht');
    Object.assign(perf, { level: 1, eco: true });
    draw('Sparstufe');
    view.dispose();
    return { seen, lost, wants, left: host.children.length + overlay.children.length };
  });
  assert.deepEqual(r.seen, [
    'Start: glanz, 1 Fläche, 0 Pausen', 'rollt: glanz, 1 Fläche, 1 Pausen', 'rollt weiter: glanz, 1 Fläche, 2 Pausen', 'zielt: glanz, 1 Fläche, 3 Pausen',
    'ruht: mittel, 1 Fläche, 3 Pausen', 'Sparstufe: leicht, 1 Fläche, 3 Pausen',
  ]);
  assert.deepEqual([r.lost, r.left], [0, 0]);
  assert.deepEqual(r.wants, [true, false]);
  await page.close();
});

test('Bahnwechsel: Laden läuft hinter der Ansage, die Bedenkzeit beginnt erst mit der sichtbaren Bahn; ohne 3D-Modul geht es in 2D', async (t) => {
  if (!webgl) return t.skip('dieses Chromium hat kein WebGL 2');
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=on&golf=3d&debug=1', errors);
  const late = (route) => setTimeout(() => route.continue(), 2500); // langsamer Fernseher
  await tv.route('**/three.module.min.js', late);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  await tv.waitForSelector('.slot.filled');
  await startGame(anna, 'Minigolf', ['3 (kurz)', 'Leicht']);
  await tv.waitForSelector('.golf-intro');
  await tv.waitForTimeout(1500);
  const state = () => tv.evaluate(() => {
    const g = window.__arena.instance;
    return { stage: g.stage, shown: g.shown, banner: !!document.querySelector('.golf-intro'), turn: g.turnDeadline ?? null };
  });
  assert.deepEqual(await state(), { stage: 'intro', shown: null, banner: true, turn: null });
  await tv.waitForSelector('.golf-world.d3 canvas.gl', { timeout: 20000 });
  assert.equal((await state()).stage, 'intro', 'Ansage bleibt noch über der fertigen Bahn stehen');
  await anna.waitForSelector('.pad', { timeout: 20000 });
  // Zählkarte: die nächste Bahn steht bereit, bevor sie aufgerufen wird
  for (let i = 0; i < 12 && (await state()).stage !== 'card'; i++) {
    await tv.evaluate(() => window.__arena.instance.onSkip());
    await tv.waitForTimeout(150);
  }
  await tv.waitForFunction(() => window.__arena.instance.view3d.job?.done, null, { timeout: 20000 });
  assert.equal((await state()).stage, 'card');
  await tv.waitForFunction(() => window.__arena.instance.logic.holeIndex === 1 && window.__arena.instance.shown === '3d', null, { timeout: 20000 });
  assert.equal(await tv.evaluate(() => window.__arena.instance.view3d.job), null);
  assert.deepEqual(errors, []);
  for (const page of [anna, tv]) await page.context().close();

  // Modul lässt sich nicht laden → 2D, das Spiel läuft
  const flat = await openTv(browser, server.base, '?season=on&golf=3d', []);
  await flat.route('**/golf/3d/view.js', (route) => route.abort());
  const ben = await openPhone(browser, server.base, 'Ben', []);
  await flat.waitForSelector('.slot.filled');
  await startGame(ben, 'Minigolf', ['3 (kurz)', 'Leicht']);
  await ben.waitForSelector('.pad', { timeout: 20000 });
  assert.equal(await flat.locator('canvas.gl').count(), 0);
  assert.ok(await flat.evaluate(() => document.querySelector('.golf-world canvas.bg').width > 100 && !document.querySelector('.golf-world.soon')));
  for (const page of [ben, flat]) await page.context().close();
});

for (const standard of ['mittel', 'fasthoch', 'hoch']) test(`Speicher („${standard}“): renderer.info.memory wächst über 96 Bahnwechsel nicht und ist am Ende leer`, async (t) => {
  if (!webgl) return t.skip('dieses Chromium hat kein WebGL 2');
  const page = await browser.newPage();
  await page.goto(`${server.base}/licenses.html?golf=3d`); // irgendeine Seite vom selben Server
  const r = await page.evaluate(async (standard) => {
    const { View3d } = await import('/games/golf/3d/view.js');
    const { COURSES } = await import('/games/golf/courses.js');
    const { makeBall } = await import('/games/golf/physics.js');
    const host = document.createElement('div');
    const overlay = document.createElement('div');
    document.body.append(host, overlay);
    const perf = { eco: false, level: 0, scale: 1, resolution: () => 0.17, particles: (n) => n };
    const players = ['#ff5f8a', '#2ED3E6', '#B38CFF', '#ffd34d'].map((color, i) => ({ id: `p${i}`, name: `P${i}`, color }));
    let lost = 0;
    let sweep = [];
    const view = new View3d({ host, overlay, players, season: true, perf, isEco: () => false, onLost: () => lost++, standard });
    let clock = 0;
    const laps = [];
    for (let lap = 0; lap < 4; lap++) {
      sweep = [];
      COURSES.forEach((c, i) => {
        // jede zweite Runde wie im Spiel: Schritt für Schritt vorbereiten, während die alte Bahn noch zu sehen ist
        if (lap % 2) {
          if (i % 5 === 4) view.prepare(COURSES[0], 1, 1920, 992); // abgebrochene Vorbereitung bleibt nicht liegen
          while (!view.prepare(c, i + 1, 1920, 992));
          view.show();
        } else view.setCourse(c, i + 1);
        const balls = players.map((p, k) => ({ id: p.id, ball: makeBall(c.tee), active: k === 0, waiting: k > 0 }));
        for (let f = 0; f < 2; f++) view.draw({ balls, time: (clock += 0.1), aim: { angle: 0, power: 0.5 }, playing: true, calm: false }, clock, 1920, 992);
        const { geometries, textures } = view.renderer.info.memory;
        sweep.push(`${geometries}/${textures}/${view.renderer.info.programs.length}`);
      });
      laps.push(sweep);
    }
    const { renderer } = view;
    view.dispose();
    return { laps, end: { ...renderer.info.memory }, lost, left: host.children.length + overlay.children.length, gone: renderer.getContext().isContextLost() };
  }, standard);
  t.diagnostic(`Geometrien/Texturen/Programme je Bahn: ${r.laps[3].join(' ')}`);
  assert.deepEqual(r.laps[2], r.laps[1], 'dritte Runde wie die zweite');
  assert.deepEqual(r.laps[3], r.laps[1], 'vierte Runde wie die zweite');
  assert.equal(r.end.geometries, 0);
  // „hoch“: three.js zählt eine Hilfstextur seiner Umgebungskarte nicht ab; sie wächst nicht mit und geht mit dem Kontext weg
  assert.equal(r.end.textures, standard === 'hoch' ? 1 : 0);
  assert.equal(r.left, 0);
  assert.equal(r.lost, 0, 'eigenes Schließen ist kein Kontextverlust');
  assert.equal(r.gone, true, 'Kontext ist zurückgegeben');
  await page.close();
});
