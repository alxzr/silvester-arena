// Bleigießen in 3D im Browser: Guss, Teller, Abstimmung; Kontextverlust mitten im Deuten → 2D ohne Unterbrechung; Umriss am
// echten Bild; Speicher bleibt über viele Figuren gleich – und ohne WebGL wird three.js gar nicht erst geladen.
// Braucht ein Chromium mit Software-WebGL (CHROMIUM=…, siehe harness.mjs); sonst laufen nur die Teile ohne WebGL.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, shot, startGame } from './harness.mjs';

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

const TEXTS = ['Ein Igel im Schlafsack – endlich ausschlafen', 'Eine Trompete mit Schnupfen – leiser feiern'];

async function play(t, query, errors, { init, prepare } = {}) {
  const asked = { tv: false, phone: false };
  const watch = (page, who) => page.on('request', (r) => { if (/three\.module|blei\/3d\/view/.test(r.url())) asked[who] = true; });
  const real = browser.newContext;
  if (init) {
    browser.newContext = async (...a) => {
      const c = await real.apply(browser, a);
      await c.addInitScript(init);
      return c;
    };
  }
  try {
    const tv = await openTv(browser, server.base, query, errors);
    watch(tv, 'tv');
    await prepare?.(tv);
    const phones = [];
    t.after(() => Promise.all([tv, ...phones].map((p) => p.context().close().catch(() => {}))));
    for (const name of ['Anna', 'Ben']) phones.push(await openPhone(browser, server.base, name, errors));
    phones.forEach((p) => watch(p, 'phone'));
    await tv.waitForSelector('.slot.filled >> nth=1');
    assert.equal(asked.tv, false, 'three.js nicht schon in der Lobby');
    await startGame(phones[0], 'Bleigießen');
    await tv.waitForSelector('.blei-pour', { timeout: 10000, state: 'attached' });
    return { tv, phones, asked };
  } finally {
    browser.newContext = real;
  }
}

async function interpret(phones) {
  for (const [i, p] of phones.entries()) {
    await p.waitForSelector('.blei-phone textarea', { timeout: 15000 });
    await p.fill('.blei-phone textarea', TEXTS[i]);
    await p.click('.blei-phone #s');
  }
  for (const p of phones) await p.waitForSelector('.kit-choice', { timeout: 15000 });
}

const quiet = (errors) => errors.filter((e) => !/WebGL|CONTEXT_LOST/i.test(e));

test('Guss, Teller und Abstimmung in 3D; Text liegt darüber, die 2D-Figur hält den Platz', async (t) => {
  if (!webgl) return t.skip('dieses Chromium hat kein WebGL 2');
  const errors = [];
  const { tv, phones, asked } = await play(t, '?season=on&blei=3d', errors);
  await tv.waitForSelector('.rounds.d3 .blei-gl', { timeout: 15000 });
  await tv.waitForSelector('.blei-write', { timeout: 10000 });
  assert.deepEqual(asked, { tv: true, phone: false });
  await tv.waitForTimeout(1500);
  await shot(tv, 'blei-3d-write');
  assert.equal(await tv.evaluate(() => getComputedStyle(document.querySelector('.blei-disc svg')).visibility), 'hidden');
  assert.ok(await phones[0].locator('.blei-phone-fig .blei-svg').isVisible(), 'das Handy zeigt weiter die 2D-Figur');
  // Text liegt über dem Bild und ist lesbar
  assert.ok(await tv.evaluate(() => {
    const r = document.querySelector('.blei-side .q').getBoundingClientRect();
    return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2).closest('.blei-side .q') !== null;
  }));
  await interpret(phones);
  await tv.waitForSelector('.blei-vote');
  await tv.waitForTimeout(1500);
  await shot(tv, 'blei-3d-vote');
  // Beim Lesen steht die Figur: links (Figur) ändert sich nichts mehr
  const disc = await tv.locator('.blei-disc').boundingBox();
  const clip = { x: disc.x + 20, y: disc.y + 20, width: disc.width - 40, height: disc.height - 40 };
  const [a, b] = [await tv.screenshot({ clip }), (await tv.waitForTimeout(700), await tv.screenshot({ clip }))];
  assert.ok(a.equals(b), 'Figur bewegt sich während der Abstimmung');
  assert.deepEqual(quiet(errors), []);
});

test('verlorener Grafikkontext beim Deuten: sofort 2D, das Spiel läuft weiter; Sparmodus schaltet ebenso um', async (t) => {
  if (!webgl) return t.skip('dieses Chromium hat kein WebGL 2');
  const errors = [];
  const { tv, phones } = await play(t, '?season=off&blei=3d', errors);
  await tv.waitForSelector('.rounds.d3 .blei-gl', { timeout: 15000 });
  await tv.waitForSelector('.blei-write', { timeout: 10000 });
  await tv.evaluate(() => document.querySelector('.blei-gl').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
  await tv.waitForSelector('.rounds:not(.d3)');
  assert.equal(await tv.locator('.blei-gl').count(), 0);
  assert.ok(await tv.locator('.blei-disc svg').isVisible());
  assert.ok(await tv.locator('.blei-candle').isVisible());
  await interpret(phones);
  // einmal wird es wieder versucht – die Abstimmung läuft so oder so
  await tv.waitForSelector('.blei-vote');
  await tv.evaluate(() => document.body.classList.add('eco'));
  await tv.waitForFunction(() => !document.querySelector('.blei-gl') && !document.querySelector('.rounds.d3'));
  assert.ok(await tv.locator('.blei-disc svg').isVisible());
  for (const p of phones) await p.locator('.kit-choice').first().click();
  await tv.waitForSelector('.blei-reveal', { timeout: 10000 });
  assert.ok(await tv.locator('.blei-disc svg').isVisible());
  assert.deepEqual(quiet(errors), []);
});

test('ohne WebGL läuft alles in 2D, three.js wird nie geladen', async (t) => {
  const errors = [];
  const { tv, phones, asked } = await play(t, '?season=off', errors, { init: () => {
    const real = globalThis.HTMLCanvasElement.prototype.getContext;
    globalThis.HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return /webgl/.test(kind) ? null : real.call(this, kind, ...rest); };
  } });
  assert.ok(await tv.locator('.foundry .bowl').isVisible(), 'Guss sofort in 2D, ohne Wartezeit');
  await interpret(phones);
  assert.ok(await tv.locator('.blei-disc svg').isVisible());
  assert.deepEqual(asked, { tv: false, phone: false });
  assert.equal(await tv.locator('.blei-gl').count(), 0);
  assert.deepEqual(errors, []);
});

test('3D lädt zu lange: Der Guss läuft nach kurzer Frist in 2D, danach übernimmt 3D', async (t) => {
  if (!webgl) return t.skip('dieses Chromium hat kein WebGL 2');
  const errors = [];
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const { tv, phones } = await play(t, '?season=off&blei=3d', errors, { prepare: (page) => page.route(/blei\/3d\/view\.js/, async (route) => { await held; await route.continue(); }) });
  await tv.waitForSelector('.rounds:not(.wait3d):not(.d3) .foundry .bowl', { timeout: 2400 });
  assert.equal(await tv.locator('.blei-gl').count(), 0);
  release();
  await tv.waitForSelector('.blei-write', { timeout: 10000 });
  await tv.waitForTimeout(1500);
  // spätestens die nächste Ansicht ist 3D; das Deuten selbst, falls die Bühne bis dahin fertig war
  await interpret(phones);
  await tv.waitForSelector('.rounds.d3 .blei-gl');
  assert.deepEqual(errors, []);
});

/** Seite mit einer 3D-Bühne; fn läuft im Browser. */
async function lab(fn, arg, options = {}) {
  const ctx = await browser.newContext(options);
  const page = await ctx.newPage();
  await page.goto(`${server.base}/licenses.html?blei=3d`); // irgendeine Seite vom selben Server
  try {
    return await page.evaluate(fn, arg);
  } finally {
    await ctx.close();
  }
}

test('Umriss am echten Bild: 3D von vorn deckt sich mit dem SVG der Handys – in der Schreibrunde wie klein in der Auflösung', async (t) => {
  if (!webgl) return t.skip('dieses Chromium hat kein WebGL 2');
  const seeds = [5, 7, 1701057193, 2056767043, 1423734695, 823293436, 1202335162, 374445367];
  const r = await lab(async (seeds) => {
    const { BleiView } = await import('/games/blei/3d/view.js');
    const { shapeSvg } = await import('/games/blei/shape.js');
    const view = new BleiView({ season: false, perf: { resolution: () => 1 }, onLost() {} });
    await view.warmUp();
    const Z = 300;
    const g = Object.assign(document.createElement('canvas'), { width: Z, height: Z }).getContext('2d', { willReadFrequently: true });
    const mask = (paint) => {
      g.clearRect(0, 0, Z, Z);
      paint();
      const { data } = g.getImageData(0, 0, Z, Z);
      return Uint8Array.from({ length: Z * Z }, (_, i) => (data[i * 4] > 127 ? 1 : 0));
    };
    const out = [];
    for (const seed of seeds) {
      // nur der Metallkörper des Filters, weiß – ohne Tintenrand und Schlagschatten
      const svg = shapeSvg(seed, { size: Z }).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ')
        .replace(/<feMerge>.*<\/feMerge>/, '<feFlood flood-color="#fff"/><feComposite in2="goo" operator="in"/>')
        .replace(/<g fill=[\s\S]*<\/g>/, '');
      const img = document.createElement('img');
      img.src = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
      await img.decode();
      const flat = mask(() => g.drawImage(img, 0, 0, Z, Z));
      for (const place of [{ x: 376, y: 432, size: 1 }, { x: 260, y: 520, size: 0.6 }]) {
        view.serve(seed, 0, place, false);
        view.draw(5);
        const { root } = view.kitchen;
        const figure = view.casts.get(seed).mesh;
        const shown = root.children.map((c) => c.visible);
        const { background } = root;
        root.background = null;
        for (const c of root.children) c.visible = c === figure;
        view.heat.value = 1; // glüht hell: überall deutlich über der Schwelle
        view.renderer.setClearColor('#000000');
        view.renderer.render(root, view.camera);
        const f = view.canvas.width / 1920;
        const s = 560 * place.size;
        const solid = mask(() => g.drawImage(view.canvas, (place.x - s / 2) * f, (place.y - s / 2) * f, s * f, s * f, 0, 0, Z, Z));
        root.children.forEach((c, i) => { c.visible = shown[i]; });
        root.background = background;
        view.heat.value = 0;
        let [both, any] = [0, 0];
        for (let i = 0; i < flat.length; i++) {
          both += flat[i] & solid[i];
          any += flat[i] | solid[i];
        }
        out.push(both / any);
      }
    }
    view.dispose();
    return out;
  }, seeds);
  t.diagnostic(`Deckung: ${r.map((v) => (v * 100).toFixed(1)).join(' ')} %`);
  for (const v of r) assert.ok(v > 0.95, `nur ${(v * 100).toFixed(1)} % Deckung`);
});

test('Speicher: wächst über 16 Figuren nicht, bleibt unter dem Budget und ist am Ende leer; reduzierte Bewegung zeigt nur Endbilder', async (t) => {
  if (!webgl) return t.skip('dieses Chromium hat kein WebGL 2');
  const run = async () => {
    const { BleiView } = await import('/games/blei/3d/view.js');
    let lost = 0;
    const view = new BleiView({ season: true, perf: { resolution: () => 0.17 }, onLost: () => lost++ });
    await view.warmUp();
    document.body.append(view.canvas);
    const { info } = view.renderer;
    const memory = [];
    let [calls, triangles, clock] = [0, 0, 0];
    const phase = (s) => {
      const before = info.render.frame;
      for (let i = 0; i < s * 5; i++) {
        view.draw((clock += 0.2));
        [calls, triangles] = [Math.max(calls, info.render.calls), Math.max(triangles, info.render.triangles)];
      }
      return info.render.frame - before;
    };
    const frames = [];
    for (let n = 0; n < 16; n++) {
      view.pour(n, clock);
      view.prepare(n + 1);
      frames.push(phase(2.6));
      view.serve(n, clock, { x: 376, y: 432, size: 1 }, true);
      frames.push(phase(3));
      view.serve(n, clock, { x: 300, y: 400, size: 0.6 }, false);
      frames.push(phase(3));
      memory.push(`${info.memory.geometries}/${info.memory.textures}`);
    }
    // Während des Ladens weggehen: räumt sich selbst auf
    const hasty = new BleiView({ season: true, perf: { resolution: () => 0.17 }, onLost: () => lost++ });
    const warming = hasty.warmUp();
    hasty.dispose();
    await warming;
    view.dispose();
    return {
      memory, calls, triangles, lost, frames: frames.slice(-3), end: [info.memory.geometries, info.memory.textures], canvases: document.querySelectorAll('canvas').length,
      gone: [view, hasty].map((v) => v.renderer.getContext().isContextLost()), hasty: [hasty.renderer.info.memory.geometries, hasty.renderer.info.memory.textures],
    };
  };
  const r = await lab(run);
  t.diagnostic(`Geometrien/Texturen: ${r.memory[3]}; höchstens ${r.calls} Zeichenaufrufe, ${r.triangles} Dreiecke; Bilder je Phase ${r.frames}`);
  assert.equal(new Set(r.memory.slice(3)).size, 1, r.memory.join(' '));
  assert.ok(r.calls <= 40 && r.triangles < 90_000);
  assert.deepEqual(r.end, [0, 0]);
  assert.deepEqual(r.hasty, [0, 0]);
  assert.equal(r.canvases, 0);
  assert.equal(r.lost, 0, 'eigenes Schließen ist kein Kontextverlust');
  assert.deepEqual(r.gone, [true, true], 'Kontexte sind zurückgegeben');
  const calm = await lab(run, null, { reducedMotion: 'reduce' });
  assert.ok(calm.frames.every((n) => n <= 2), `reduzierte Bewegung: ${calm.frames} Bilder`);
});
