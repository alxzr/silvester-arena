// Korkenknall in 3D im Browser: Ziele stehen exakt an ihren Spielpositionen, Rückfall auf 2D ohne Unterbrechung (verlorener
// Kontext, Sparmodus, Modul fehlt oder kommt zu spät), Absenkung nur in ruhigen Momenten, am Ende ist alles freigegeben und
// nie gibt es zwei WebGL-Flächen zugleich – auch nicht mit dem Podest danach. Ohne WebGL wird sie gar nicht geladen.
// Braucht ein Chromium mit Software-WebGL (CHROMIUM=…, siehe harness.mjs); sonst laufen nur die Teile ohne WebGL.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, shot, startGame, leaderMenu, ceremonyDone } from './harness.mjs';

let server;
let browser;
let webgl;
const rooms = [];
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
  for (const r of rooms) r.stop();
});

/** Zählt WebGL-Flächen: jemals geöffnet, höchstens gleichzeitig, gerade offen. */
function countSurfaces() {
  const all = new Set();
  const real = globalThis.HTMLCanvasElement.prototype.getContext;
  window.__gl = { most: 0, live: () => [...all].filter((c) => !c.isContextLost()).length };
  globalThis.HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
    const c = real.call(this, kind, ...rest);
    if (/webgl/.test(kind) && c) {
      all.add(c);
      window.__gl.most = Math.max(window.__gl.most, window.__gl.live());
    }
    return c;
  };
}
function noWebgl() {
  const real = globalThis.HTMLCanvasElement.prototype.getContext;
  globalThis.HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return /webgl/.test(kind) ? null : real.call(this, kind, ...rest); };
}

/** TV und Handys, Korkenknall gestartet. prepare(tv) läuft vor dem Start, z. B. für Umleitungen. */
async function play(names, query, { init = countSurfaces, prepare } = {}) {
  const errors = [];
  const own = await startServer(); // eigener Raum: Leitung ist immer das erste Handy
  rooms.push(own);
  const make = browser.newContext;
  let first = true;
  browser.newContext = async (o) => {
    const c = await make.call(browser, o);
    if (first) await c.addInitScript(init);
    first = false;
    return c;
  };
  let tv;
  try {
    tv = await openTv(browser, own.base, `?debug=1&${query}`, errors);
  } finally {
    browser.newContext = make;
  }
  const asked = { tv: false, phone: false };
  const watch = (page, who) => page.on('request', (r) => { if (/kork\/3d\/view\.js/.test(r.url())) asked[who] = true; }); // holt three.js; auch das Podest lädt es, darum diese Datei
  watch(tv, 'tv');
  const phones = [];
  for (const n of names) phones.push(await openPhone(browser, own.base, n, errors));
  for (const p of phones) watch(p, 'phone');
  await tv.waitForSelector(`.slot.filled >> nth=${names.length - 1}`);
  assert.equal(asked.tv, false, '3D nicht schon in der Lobby');
  await prepare?.(tv);
  await startGame(phones[0], 'Korkenknall', ['60 s']);
  await tv.waitForSelector('.kork');
  return { tv, phones, asked, errors: () => errors.filter((e) => !/WebGL|CONTEXT_LOST|ERR_FAILED|Failed to load resource/i.test(e)), close: async () => { for (const p of [...phones, tv]) await p.context().close(); own.stop(); } };
}
const game = (tv, fn, arg) => tv.evaluate(([f, a]) => (0, eval)(`(${f})`)(window.__arena.instance, a), [String(fn), arg]);
const playing = (tv) => tv.waitForFunction(() => window.__arena.instance?.stage === 'play', null, { timeout: 20000 });

test('3D läuft, Korken treffen, nach dem Spiel übernimmt das Podest – nie zwei Flächen zugleich; auch beim zweiten Mal', async (t) => {
  if (!webgl) return t.skip('dieses Chromium hat kein WebGL 2');
  const p = await play(['Anna', 'Maximiliane1'], 'season=on&podest=3d');
  const { tv, phones: [anna] } = p;
  for (let round = 0; round < 2; round++) {
    if (round) {
      await startGame(anna, 'Korkenknall', ['60 s']);
    }
    await tv.waitForSelector('.kork.d3 canvas.kork-gl', { timeout: 30000 });
    assert.deepEqual(p.asked, { tv: true, phone: false });
    assert.equal(await tv.evaluate(() => window.__gl.live()), 1);
    await playing(tv);
    assert.deepEqual(await game(tv, (g) => [g.bgCanvas.width, g.fgCanvas.width]), [1, 1], '2D-Flächen halten keinen Speicher');
    // gezielt auf einen Ballon: Korken fliegt, trifft, Zahl erscheint
    await game(tv, (g) => {
      const b = g.logic.bottles[0];
      g.logic.targets.length = 0;
      for (let i = 0; i < 6; i++) g.logic.targets.push({ id: 900 + i, kind: 'balloon', color: i % 5, x: b.x, y: 420 - i * 50, vx: 0, vy: 0, rot: 0, spin: 0, age: 1, ph: 0 });
      g.onMessage(b.id, { action: 'shoot', angle: -Math.PI / 2, power: 0.8 });
    });
    await tv.waitForFunction(() => window.__arena.instance.logic.bottles[0].score > 0, null, { timeout: 15000 });
    await tv.waitForFunction(() => /[1-9]/.test(document.querySelector('.kork .chip .cs').textContent));
    if (!round) await shot(tv, 'kork-3d');
    await leaderMenu(anna, 'Zug überspringen');
    await tv.waitForSelector('.results', { timeout: 20000 });
    assert.equal(await tv.locator('canvas.kork-gl').count(), 0);
    await ceremonyDone(tv);
    await anna.click('#next', { timeout: 30000 });
    await tv.waitForSelector('.lobby', { timeout: 20000 });
  }
  assert.ok(await tv.evaluate(() => window.__gl.most) <= 1, 'nie zwei Flächen zugleich');
  assert.equal(await tv.evaluate(() => window.__gl.live()), 0, 'am Ende alles frei');
  assert.deepEqual(p.errors(), []);
  await p.close();
});

test('verlorener Kontext mitten im Spiel: 2D übernimmt am selben Stand; Aussteigen und Pause laufen weiter', async (t) => {
  if (!webgl) return t.skip('dieses Chromium hat kein WebGL 2');
  const p = await play(['Anna', 'Ben'], 'season=off');
  const { tv, phones: [anna, ben] } = p;
  await tv.waitForSelector('.kork.d3', { timeout: 30000 });
  await playing(tv);
  // Ben geht und kommt wieder: Schild und Flasche wechseln mit
  await ben.context().setOffline(true);
  await game(tv, (g) => g.onPlayerLeft(g.ctx.players[1].id));
  await tv.waitForFunction(() => { const g = window.__arena.instance; return g.signs[1].mark === 'off' && g.view3d.scene.bottles[1].away; });
  await ben.context().setOffline(false);
  await game(tv, (g) => g.onPlayerReturned(g.ctx.players[1].id));
  await tv.waitForFunction(() => { const g = window.__arena.instance; return g.signs[1].mark !== 'off' && !g.view3d.scene.bottles[1].away; });
  // Pause: Das Bild steht, es wird nichts neu gerechnet
  await leaderMenu(anna, 'Pause');
  await tv.waitForSelector('#pause:not([hidden])');
  await tv.waitForTimeout(400);
  const frames = () => game(tv, (g) => g.view3d.renderer.info.render.frame);
  const before = await frames();
  await tv.waitForTimeout(500);
  assert.equal(await frames(), before);
  await leaderMenu(anna, 'Weiter');
  await tv.waitForSelector('#pause', { state: 'hidden' });

  await game(tv, (g) => {
    g.logic.bottles[0].score = 7;
    g.view3d.renderer.getContext().getExtension('WEBGL_lose_context').loseContext();
  });
  await tv.waitForSelector('.kork:not(.d3)');
  const flat = await game(tv, (g) => ({ score: g.logic.bottles[0].score, stage: g.stage, view: !!g.view3d }));
  assert.deepEqual(flat, { score: 7, stage: 'play', view: false });
  assert.equal(await tv.locator('canvas.kork-gl, .kork-tag').count(), 0, 'keine verwaisten Flächen und Schilder');
  await tv.waitForFunction(() => document.querySelector('.kork-fg').width > 100 && document.querySelector('.kork-bg').width === 1920);
  await shot(tv, 'kork-3d-rueckfall');
  assert.deepEqual(p.errors(), []);
  await p.close();
});

test('Modul fehlt oder kommt zu spät: Das Spiel wartet nie, spielt in 2D und gibt die Fläche zurück', async (t) => {
  if (!webgl) return t.skip('dieses Chromium hat kein WebGL 2');
  const broken = await play(['Anna'], 'season=on', { prepare: (tv) => tv.route('**/kork/3d/view.js', (r) => r.abort()) });
  await playing(broken.tv);
  assert.equal(await broken.tv.locator('.kork.d3').count(), 0);
  assert.equal(await broken.tv.evaluate(() => window.__gl.live()), 0);
  assert.deepEqual(broken.errors(), []);
  await broken.close();

  let go;
  const held = new Promise((r) => { go = r; });
  const late = await play(['Ben'], 'season=on', { prepare: (tv) => tv.route('**/kork/3d/view.js', async (r) => { await held; await r.continue(); }) });
  await playing(late.tv);
  assert.ok(await late.tv.evaluate(() => document.querySelector('.kork-bg').width === 1920), 'die 2D-Kulisse steht');
  await game(late.tv, (g) => { g.logic.t = 6; });
  await late.tv.evaluate(() => history.replaceState(null, '', document.URL.replace('kork=3d', 'kork='))); // ohne Zwang gilt die Frist
  await late.tv.waitForFunction(() => window.__gl.live() === 0);
  go();
  await late.tv.waitForTimeout(1200);
  assert.equal(await late.tv.evaluate(() => window.__gl.live()), 0);
  assert.equal(await late.tv.locator('.kork.d3').count(), 0);
  assert.deepEqual(late.errors(), []);
  await late.close();
});

test('ohne WebGL, mit ?kork=2d und im Sparmodus wird die 3D-Bühne nie geladen', async () => {
  for (const [query, init] of [['season=off', noWebgl], ['season=on&kork=2d', countSurfaces], ['season=on&perf=1', countSurfaces]]) {
    const p = await play(['Anna'], query, { init });
    await playing(p.tv);
    assert.deepEqual(p.asked, { tv: false, phone: false }, query);
    assert.equal(await p.tv.locator('.kork.d3, canvas.kork-gl').count(), 0);
    assert.deepEqual(p.errors(), []);
    await p.close();
  }
});

/** Spiel ohne Hülle auf leerer Seite, Schritt für Schritt von Hand. */
async function bench(fn, arg) {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.goto(`${server.base}/licenses.html?kork=3d`);
  try {
    return await page.evaluate(async ([src, a]) => {
      document.body.innerHTML = '<main id="s"></main>';
      const { perf } = await import('/tv/perf.js');
      const calls = { pause: 0, want: [] };
      const state = { down: 0 };
      perf.resolution = () => 0.17;
      perf.stepsDown = () => state.down;
      perf.pause = () => calls.pause++;
      perf.wantExtras = (on) => calls.want.push(on);
      const def = (await import('/games/kork/tv.js')).default;
      const start = async (names, season) => {
        let loops = [];
        let now = 0;
        const noop = () => {};
        const players = names.map((name, i) => ({ id: `p${i}`, name, color: ['#ff5f8a', '#5fd0ff', '#B38CFF', '#ffd34d'][i] }));
        const g = def.create({ players, stage: document.getElementById('s'), options: { time: 60 }, season, seasonMode: season ? 'on' : 'off', send: noop, sound: new Proxy({}, { get: () => noop }), toast: noop, isConnected: () => true, now: () => now, after: () => noop, finish: noop,
          loop: (f) => { loops.push(f); return () => { loops = loops.filter((x) => x !== f); }; } });
        const step = (dt = 1 / 60) => { now += dt * 1000; for (const f of loops) f(dt, now); };
        while (g.surface || g.pending?.steps) { step(); await new Promise((ok) => { requestAnimationFrame(ok); }); }
        g.start();
        g.beginPlay();
        step();
        return { g, step };
      };
      return (0, eval)(`(${src})`)({ start, perf, calls, state }, a);
    }, [String(fn), arg]);
  } finally {
    await page.close();
  }
}

test('jedes Ziel, jeder Korken und jede Flasche steht im Bild genau dort, wo die Spiellogik sie hat', async (t) => {
  if (!webgl) return t.skip('dieses Chromium hat kein WebGL 2');
  const worst = await bench(async ({ start }) => {
    const T = await import('/vendor/three.module.min.js');
    const { g, step } = await start(['A', 'B', 'C', 'D'], false);
    const kinds = ['balloon', 'goldBalloon', 'star', 'clover', 'pig', 'bomb'];
    const { scene } = g.view3d;
    const m = new T.Matrix4();
    const v = new T.Vector3();
    let off = 0;
    const check = (mesh, i, x, y) => {
      mesh.getMatrixAt(i, m);
      v.setFromMatrixPosition(m).project(scene.camera);
      off = Math.max(off, Math.hypot((v.x * 0.5 + 0.5) * 1920 - x, (0.5 - v.y * 0.5) * 992 - 92 - y)); // 92 px Kulisse über dem Spielfeld
    };
    for (const [x, y] of [[60, 40], [1860, 60], [960, 300], [90, 700], [1830, 640]]) {
      for (const kind of kinds) {
        g.logic.targets.length = g.logic.corks.length = g.logic.trays.length = 0;
        for (let id = 1; id <= 3; id++) g.logic.targets.push({ id, kind, color: 1, x: x + id, y, vx: 0, vy: 0, rot: 0.4, spin: 0, age: 1, ph: 1, freq: 1 });
        scene.camera.updateMatrixWorld();
        g.draw3d(1 / 60, 1, true);
        const swarm = scene[kind === 'goldBalloon' ? 'balloon' : kind];
        g.logic.targets.forEach((o, i) => check(swarm.mesh, i, o.x, o.y));
      }
    }
    step();
    g.destroy();
    return off;
  });
  assert.ok(worst < 0.5, `größte Abweichung ${worst} px`);
});

test('Absenkung „fast hoch“ → „mittel“ → „leicht“ → 2D: nie, während jemand zielt oder ein Korken fliegt, und ohne neue Fläche', async (t) => {
  if (!webgl) return t.skip('dieses Chromium hat kein WebGL 2');
  const r = await bench(async ({ start, perf, calls, state }) => {
    const { g, step } = await start(['A', 'B'], true);
    const first = g.view3d.canvas;
    const seen = [];
    const note = (what) => seen.push(`${what}: ${g.view3d ? `${g.view3d.quality.name}${g.view3d.canvas === first ? '' : ' NEUE FLÄCHE'}` : '2D'}`);
    const run = async (n) => { for (let i = 0; i < n; i++) { step(); await new Promise((ok) => { requestAnimationFrame(ok); }); } };
    note('Start');
    g.onMessage('p0', { action: 'aim', angle: -1.5, power: 0.5 });
    state.down = 1;
    await run(140);
    note('zielt');
    g.onMessage('p0', { action: 'shoot', angle: -1.5, power: 0.9 });
    step();
    note('fliegt');
    const paused = calls.pause > 100;
    while (!g.quiet) step();
    step();
    note('ruht');
    state.down = 2;
    await run(140);
    note('ruht weiter');
    const shadow = g.view3d.scene.sun.shadow.map;
    g.onMessage('p1', { action: 'aim', angle: -1.5, power: 0.5 });
    perf.level = 1;
    step();
    note('zielt, Sparstufe');
    g.logic.bottles[1].aim = null;
    step();
    note('Sparstufe');
    const flat = g.fgCanvas.width > 100 && g.bgCanvas.width === 1920;
    g.destroy();
    return { seen, paused, want: calls.want, flat, shadow };
  });
  assert.deepEqual(r, {
    seen: ['Start: fasthoch', 'zielt: fasthoch', 'fliegt: fasthoch', 'ruht: mittel', 'ruht weiter: leicht', 'zielt, Sparstufe: leicht', 'Sparstufe: 2D'],
    paused: true, want: [true, false], flat: true, shadow: null,
  });
});

test('Speicher: Eine ganze Partie legt nichts nach, das Schließen gibt alles zurück', async (t) => {
  if (!webgl) return t.skip('dieses Chromium hat kein WebGL 2');
  const r = await bench(async ({ start }) => {
    const out = [];
    for (const season of [true, false, true]) {
      const { g, step } = await start(['Anna', 'Ben', 'Cleo', 'WWWWWWWWWWWW'], season);
      const { renderer } = g.view3d;
      const memory = () => `${renderer.info.memory.geometries}/${renderer.info.memory.textures}/${renderer.info.programs.length}`;
      const before = memory();
      const draw = g.draw3d;
      let n = 0;
      for (let i = 0; i < 1500; i++) {
        n++;
        g.ctx.players.forEach((p, k) => {
          const c = (n + k * 9) % 36;
          const angle = -Math.PI / 2 + Math.sin(n * 0.03 + k * 1.7) * 0.7;
          if (c < 30) g.onMessage(p.id, { action: 'aim', angle, power: 0.6 });
          else if (c === 30) g.onMessage(p.id, { action: 'shoot', angle, power: 0.85 });
        });
        g.draw3d = i % 50 ? function (dt) { this.fx.tick(dt); } : draw; // nur jedes 50. Bild malen: Software-WebGL ist langsam
        step();
      }
      g.logic.t = 59.99;
      g.draw3d = draw;
      step();
      const during = memory();
      const tags = document.querySelectorAll('.kork-tag').length;
      g.destroy();
      const { geometries, textures } = renderer.info.memory;
      out.push({ same: before === during || `${before} → ${during}`, tags, end: `${geometries}/${textures}`, lost: renderer.getContext().isContextLost(), left: document.querySelectorAll('.kork-gl, .kork-tag').length });
    }
    return out;
  });
  for (const one of r) assert.deepEqual(one, { same: true, tags: 12, end: '0/0', lost: true, left: 0 });
});
