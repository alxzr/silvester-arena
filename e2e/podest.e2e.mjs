// Podest in 3D im Browser: Ablauf, Rückfall, Freigabe, kein Dauer-Rendern, Siegerehrung mit Überspringen.
// Braucht ein Chromium mit Software-WebGL (CHROMIUM=…, siehe harness.mjs); sonst laufen nur die Teile ohne WebGL.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, shot, startGame, ceremonyDone } from './harness.mjs';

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

/** Zählt alle Grafikflächen der Seite mit: wie viele leben jetzt, wie viele lebten höchstens gleichzeitig? */
function countSurfaces() {
  const all = new Set();
  const real = globalThis.HTMLCanvasElement.prototype.getContext;
  window.__gl = { made: 0, most: 0, live: () => [...all].filter((c) => !c.isContextLost()).length };
  globalThis.HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
    const c = real.call(this, kind, ...rest);
    if (/webgl/.test(kind) && c && !all.has(c)) {
      all.add(c);
      window.__gl.made++;
      window.__gl.most = Math.max(window.__gl.most, window.__gl.live());
    }
    return c;
  };
}

/** TV mit Spielern; init läuft vor der Seite. */
async function party(names, query, { errors = [], init = countSurfaces, context = {} } = {}) {
  const ctx = browser.newContext;
  let first = true;
  browser.newContext = async (o) => {
    const c = await ctx.call(browser, first ? { ...o, ...context } : o);
    if (first) await c.addInitScript(init);
    first = false;
    return c;
  };
  try {
    const tv = await openTv(browser, server.base, `?debug=1&${query}`, errors);
    const phones = [];
    for (const n of names) phones.push(await openPhone(browser, server.base, n, errors));
    await tv.waitForSelector(`.slot.filled >> nth=${names.length - 1}`);
    return { tv, phones, errors, close: async () => { for (const p of [...phones, tv]) await p.context().close(); } };
  } finally {
    browser.newContext = ctx;
  }
}

async function finish(p, places, game = 'Schätzeisen', options = []) {
  await startGame(p.phones[0], game, options);
  await p.tv.waitForFunction(() => window.__arena.mode === 'game');
  await p.tv.evaluate((pl) => window.__arena.finishGame(pl), places);
  await p.tv.waitForSelector('.results');
}
const podium = (tv, fn, arg) => tv.evaluate(`import('/tv/podium/host.js').then((h) => (${fn})(h.currentPodium(), ${JSON.stringify(arg ?? null)}))`);
async function phase(tv, want) {
  let is;
  for (let end = Date.now() + 30_000; Date.now() < end; await tv.waitForTimeout(50)) if ((is = await podium(tv, (c) => c?.phase ?? null)) === want) return;
  assert.fail(`Podest: „${is}“ statt „${want}“`);
}
const real = (errors) => errors.filter((e) => !/WebGL|CONTEXT_LOST|KHR_parallel/i.test(e));

test('Ergebnis: Kartons fallen, danach steht ein gewöhnliches Bild – keine Grafikfläche, kein Zeichnen mehr; Lobby räumt auf', async (t) => {
  if (!webgl) return t.skip('dieses Chromium hat kein WebGL 2');
  const p = await party(['Anna', 'Ben', 'Cleo', 'Dave'], 'season=on&podest=3d');
  const { tv } = p;
  await finish(p, [2, 1, 3, 4]);
  await phase(tv, 'live');
  // Neuaufbau mitten in der Bewegung (z. B. Handy kommt zurück): dieselbe Bühne läuft weiter
  await p.phones[3].reload();
  await phase(tv, 'still');
  assert.equal(await tv.locator('.results.d3 .podium-3d canvas:not(.fig)').count(), 1);
  assert.equal(await tv.locator('.results.d3 .podium-3d canvas.fig').count(), 4, 'jede Figur als eigene Schicht');
  const s = await tv.evaluate(async () => {
    const h = (await import('/tv/podium/host.js')).currentPodium();
    const frames = h.frames;
    await new Promise((r) => setTimeout(r, 700));
    return { live: window.__gl.live(), most: window.__gl.most, more: h.frames - frames, view: !!h.view, kind: !!document.querySelector('.podium-3d canvas').getContext('2d'),
      names: [...document.querySelectorAll('.pod.in .name')].map((e) => e.textContent), points: document.querySelectorAll('.pod.in .award').length };
  });
  assert.deepEqual({ ...s, names: s.names.length }, { live: 0, most: 1, more: 0, view: false, kind: true, names: 4, points: 4 });
  assert.deepEqual([...s.names].sort(), ['Anna', 'Ben', 'Cleo', 'Dave']);
  await shot(tv, 'podest-ergebnis');
  await ceremonyDone(p.tv);
  await p.phones[0].click('#next');
  await tv.waitForSelector('.lobby');
  assert.equal(await podium(tv, (c) => c === null), true);
  assert.equal(await tv.locator('.podium-3d').count(), 0);
  assert.deepEqual(real(p.errors), []);
  await p.close();
});

test('verlorener Kontext mitten im Fall: 2D übernimmt am selben Stand', async (t) => {
  if (!webgl) return t.skip('dieses Chromium hat kein WebGL 2');
  const p = await party(['Anna', 'Ben'], 'season=off&podest=3d');
  await finish(p, [1, 2]);
  await phase(p.tv, 'live');
  await podium(p.tv, (c) => { c.surface.context.getExtension('WEBGL_lose_context').loseContext(); });
  await phase(p.tv, 'flat');
  assert.equal(await p.tv.locator('.d3, .podium-3d').count(), 0);
  await p.tv.waitForTimeout(3500);
  const pods = await p.tv.$$eval('.pod', (l) => l.map((e) => [getComputedStyle(e.querySelector('.pod-who')).opacity, e.querySelector('.pod-block').offsetHeight > 100, e.style.transform]));
  assert.deepEqual(pods, [['1', true, ''], ['1', true, '']]);
  assert.equal(await p.tv.evaluate(() => window.__gl.live()), 0);
  assert.deepEqual(real(p.errors), []);
  await p.close();
});

test('3D wird nicht rechtzeitig fertig: 2D statt Warten, die Nachzügler werden verworfen', async (t) => {
  if (!webgl) return t.skip('dieses Chromium hat kein WebGL 2');
  const p = await party(['Anna', 'Ben'], 'season=off&podest=3d');
  let go;
  const held = new Promise((r) => { go = r; });
  await p.tv.context().route('**/podium/view.js', async (route) => { await held; await route.continue(); });
  await finish(p, [1, 2]);
  await phase(p.tv, 'flat');
  assert.equal(await p.tv.evaluate(() => window.__gl.live()), 0);
  go();
  await p.tv.waitForTimeout(1500);
  assert.equal(await p.tv.evaluate(() => window.__gl.live()), 0);
  assert.equal(await p.tv.locator('.d3, .podium-3d').count(), 0);
  assert.deepEqual(real(p.errors), []);
  await p.close();
});

test('ohne WebGL: alles wie bisher in 2D, three.js wird nie geladen', async () => {
  const p = await party(['Anna', 'Ben'], 'season=on', { init: () => {
    const real = globalThis.HTMLCanvasElement.prototype.getContext;
    globalThis.HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return /webgl/.test(kind) ? null : real.call(this, kind, ...rest); };
  } });
  let asked = false;
  for (const page of [p.tv, ...p.phones]) page.on('request', (r) => { if (/three\.module/.test(r.url())) asked = true; });
  await finish(p, [1, 2]);
  await p.tv.waitForTimeout(1500);
  assert.equal(await p.tv.locator('.d3, .podium-3d').count(), 0);
  await ceremonyDone(p.tv);
  await p.phones[0].click('#next');
  await p.tv.waitForSelector('.lobby');
  await p.phones[0].locator('text=Siegerehrung jetzt zeigen').click();
  await p.tv.waitForSelector('.finale:not(.showing) .cert');
  assert.equal(await p.tv.locator('.fin-show').count(), 0);
  assert.equal(asked, false);
  assert.deepEqual(p.errors, []);
  await p.close();
});

test('reduzierte Bewegung: gleich das Endbild, Siegerehrung ohne Bühne', async (t) => {
  if (!webgl) return t.skip('dieses Chromium hat kein WebGL 2');
  const p = await party(['Anna', 'Ben', 'Cleo'], 'season=on&podest=3d', { context: { reducedMotion: 'reduce' } });
  await finish(p, [1, 1, 3]);
  await phase(p.tv, 'still');
  assert.equal(await podium(p.tv, (c) => c.frames), 0, 'nichts bewegt');
  assert.equal(await p.tv.locator('.pod.in').count(), 3);
  await ceremonyDone(p.tv);
  await p.phones[0].click('#next');
  await p.tv.waitForSelector('.lobby');
  await p.phones[0].locator('text=Siegerehrung jetzt zeigen').click();
  await p.tv.waitForSelector('.finale:not(.showing) .cert');
  assert.deepEqual(real(p.errors), []);
  await p.close();
});

test('Siegerehrung: erst die Bühne, dann die Urkunde; OK überspringt nur die Bühne und achtet auf die Sperre', async (t) => {
  if (!webgl) return t.skip('dieses Chromium hat kein WebGL 2');
  const p = await party(['Anna', 'Ben', 'Cleo'], 'season=on&podest=3d');
  const { tv, phones } = p;
  const start = async () => {
    await phones[0].locator('text=Siegerehrung jetzt zeigen').click();
    await tv.waitForSelector('.finale.showing .fin-show');
  };
  await finish(p, [1, 2, 3]);
  await ceremonyDone(tv);
  await phones[0].click('#next');
  await tv.waitForSelector('.lobby');
  // 1. ganz durchlaufen lassen, samt Neuaufbau mittendrin
  await start();
  assert.equal(await tv.locator('.cert').isVisible(), false);
  await phase(tv, 'live');
  await phones[2].reload();
  await phase(tv, 'still');
  await shot(tv, 'podest-siegerehrung');
  await tv.waitForSelector('.finale:not(.showing) .cert', { timeout: 15_000 });
  await tv.waitForFunction(() => window.__arena.finaleReady, null, { timeout: 5000 });
  await tv.waitForSelector('.fin-show', { state: 'detached' });
  assert.equal(await tv.evaluate(() => window.__gl.live()), 0);
  await shot(tv, 'podest-urkunde');
  await tv.keyboard.press('Enter');
  await tv.waitForSelector('.lobby');
  // 2. überspringen: ein Doppeltipp ganz am Anfang zählt nicht, danach führt OK zur Urkunde und erst das nächste zur Lobby
  await tv.waitForTimeout(1300);
  await start();
  await tv.keyboard.press('Enter');
  assert.equal(await tv.locator('.finale.showing').count(), 1, 'Sperre am Anfang');
  await tv.waitForTimeout(1700);
  await tv.keyboard.press('Enter');
  await tv.waitForSelector('.finale:not(.showing) .cert');
  assert.equal(await tv.evaluate(() => window.__arena.finaleReady), false);
  assert.equal(await tv.evaluate(() => window.__arena.mode), 'finale');
  await tv.waitForFunction(() => window.__arena.music?.want === 'fanfare' || window.__arena.finaleReady);
  await tv.waitForFunction(() => window.__arena.finaleReady, null, { timeout: 5000 });
  await tv.waitForSelector('.fin-show', { state: 'detached' });
  assert.equal(await tv.evaluate(() => window.__gl.live()), 0);
  await tv.keyboard.press('Enter');
  await tv.waitForSelector('.lobby');
  assert.ok(await tv.evaluate(() => window.__gl.most) <= 1);
  assert.deepEqual(real(p.errors), []);
  await p.close();
});

test('nach dem 3D-Minigolf: seine Fläche ist weg, bevor die Bühne aufgeht', async (t) => {
  if (!webgl) return t.skip('dieses Chromium hat kein WebGL 2');
  const p = await party(['Anna', 'Ben'], 'season=on&podest=3d&golf=3d');
  await startGame(p.phones[0], 'Minigolf', ['3 (kurz)']);
  await p.tv.waitForSelector('.golf-world.d3 canvas.gl', { timeout: 30_000 });
  await p.tv.evaluate(() => { window.__gl.most = 0; window.__arena.finishGame([1, 2]); });
  await phase(p.tv, 'still');
  assert.deepEqual(await p.tv.evaluate(() => [window.__gl.most, window.__gl.live()]), [1, 0]);
  assert.deepEqual(real(p.errors), []);
  await p.close();
});

test('Speicher: 60 Durchläufe hinterlassen nichts', async (t) => {
  if (!webgl) return t.skip('dieses Chromium hat kein WebGL 2');
  const page = await browser.newPage();
  await page.addInitScript(countSurfaces);
  await page.goto(`${server.base}/licenses.html?podest=3d`);
  const r = await page.evaluate(async () => {
    const h = await import('/tv/podium/host.js');
    const ends = new Set();
    for (let i = 0; i < 60; i++) {
      const root = document.createElement('div');
      root.style.cssText = 'position:absolute;inset:0;width:1920px;height:1080px';
      const n = (i % 4) + 1;
      const order = Array.from({ length: n }, (_, k) => ({ id: `p${k}`, name: `P${k}`, color: '#2ED3E6', place: k + 1, win: k === 0, at: 0 }));
      root.innerHTML = order.map((_, k) => `<div style="position:absolute;top:700px;left:${60 + k * 308}px;width:286px;height:100px"></div>`).join('');
      document.body.append(root);
      const p = h.openPodium(i);
      p.mount(root, [...root.children], { order, winnerAt: 0, season: i % 2 === 0, top: 168, lively: i % 4 > 1 });
      while (!p.view) await new Promise((f) => setTimeout(f, 2));
      const { renderer } = p.view;
      // jeder dritte Durchlauf wird schon beim Laden oder im Fall verlassen, die übrigen laufen bis zum Endbild
      if (i % 3) {
        while (p.phase === 'wait') await new Promise((f) => setTimeout(f, 5));
        p.t0 -= 1e6;
        while (p.phase !== 'still') await new Promise((f) => setTimeout(f, 5));
      } else if (i % 2) await new Promise((f) => setTimeout(f, 60));
      h.closePodium();
      root.remove();
      await new Promise((f) => setTimeout(f, 40));
      ends.add(`${renderer.info.memory.geometries}/${renderer.info.memory.textures} ${renderer.getContext().isContextLost()}`);
    }
    return { ends: [...ends], live: window.__gl.live(), most: window.__gl.most, made: window.__gl.made };
  });
  assert.deepEqual(r, { ends: ['0/0 true'], live: 0, most: 1, made: 60 });
  await page.close();
});
