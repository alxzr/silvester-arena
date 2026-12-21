// Korkenknall – Darstellung ohne Einfluss aufs Spiel (Ablauf: test/kork-sim.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { play } from './kork-sim.mjs';

test('Darstellung ändert nichts: gleicher Startwert + gleiche Eingaben = gleiche Treffer, Punkte, Dauer', async () => {
  const ref = await play({ draw: false });
  assert.equal(ref.stage, 'over', 'Partie läuft bis „Zeit um“');
  assert.ok(ref.log.filter((l) => l.startsWith('hit')).length > 20, 'es wird reichlich getroffen');
  assert.ok(ref.log.some((l) => l.startsWith('boom')), 'auch Böller');
  assert.deepEqual(await play({ draw: true }), ref, 'volle Grafik');
  assert.deepEqual(await play({ draw: true, eco: true }), ref, 'Sparmodus');
  assert.deepEqual(await play({ draw: true, reduce: true, season: true }), ref, 'reduzierte Bewegung, Saison');
});

test('Niedrige Bildrate (20 fps): Darstellung ändert nichts', async () => {
  const ref = await play({ draw: false, fps: 20 });
  assert.ok(ref.log.some((l) => l.startsWith('hit')));
  assert.deepEqual(await play({ draw: true, fps: 20 }), ref);
});

test('Spiel-Zufall bleibt unberührt: Zeichnen zieht keine Zahl aus Math.random', async () => {
  // wie im echten Spiel: Logik nutzt Math.random – Zeichnen, Effekte und Himmelsfeuerwerk dürfen ihn nicht weiterdrehen
  const ref = await play({ draw: false, gameRng: false, season: true });
  assert.ok(ref.log.some((l) => l.startsWith('hit')));
  assert.deepEqual(await play({ draw: true, gameRng: false, season: true }), ref, 'volle Grafik, Saison');
  assert.deepEqual(await play({ draw: true, gameRng: false, eco: true }), ref, 'Sparmodus');
});

test('Vorher/Nachher: dieselbe Partie wie vor dem Umbau der Darstellung (Paket 5, Korkenknall)', async () => {
  const { createHash } = await import('node:crypto');
  const sum = (r) => ({
    hits: r.log.filter((l) => l.startsWith('hit')).length,
    booms: r.log.filter((l) => l.startsWith('boom')).length,
    scores: r.scores,
    t: r.t,
    log: createHash('sha256').update(JSON.stringify(r.log)).digest('hex').slice(0, 16),
  });
  // aufgenommen mit dem Stand vor dem Umbau (main 2ee9001), gleiche Eingaben und Startwerte
  assert.deepEqual(sum(await play({ fps: 60 })), { hits: 118, booms: 8, scores: [100, 90, 80, 25], t: 60008, log: '793485e067ae556c' });
  assert.deepEqual(sum(await play({ fps: 20 })), { hits: 119, booms: 10, scores: [54, 70, 139, 54], t: 60008, log: '5a4f74360557ec88' });
});

// ---- einzelne Darstellungsregeln ----
import { fakeCanvas, installDom } from './kork-sim.mjs';

async function withRender(fn, opts) {
  const restore = installDom(opts);
  try {
    return await fn(await import('../web/games/kork/render.js'), await import('../web/games/kork/logic.js'));
  } finally {
    restore();
  }
}
const calls = (log, name) => log.filter((c) => c[0] === name);

test('Flugspur: gleich lang bei 60 und 20 Bildern pro Sekunde', async () => {
  await withRender(({ pushTrail, TRAIL_LEN }) => {
    const len = (tr) => tr.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - tr[i - 1][0], p[1] - tr[i - 1][1]) : 0), 0);
    for (const fps of [60, 20]) {
      const tr = [];
      for (let i = 0; i < fps; i++) pushTrail(tr, i * (1500 / fps), 400); // 1500 px/s
      assert.ok(len(tr) <= TRAIL_LEN + 1500 / fps, `${fps} fps: ${len(tr)}`);
      assert.ok(len(tr) >= TRAIL_LEN - 1, `${fps} fps: Spur nicht zu kurz (${len(tr)})`);
    }
  });
});

test('Korken: Schweif endet hinter dem Korken, Korken startet mit dem Kopf in Flugrichtung', async () => {
  await withRender(({ drawCork, pushTrail }) => {
    const log = [];
    const g = fakeCanvas(10, 10, log).getContext('2d');
    const c = { x: 500, y: 300, rot: 0, trail: [] };
    const trail = [];
    for (let i = 0; i <= 10; i++) pushTrail(trail, 300 + i * 20, 300);
    drawCork(g, c, '#FF7A3D', { trail, a0: 0 });
    const ends = calls(log, 'lineTo').map((x) => x[1]);
    assert.ok(Math.max(...ends) <= 500 - 20, `Schweif reicht bis ${Math.max(...ends)}`);
    const rot = calls(log, 'rotate').at(-1)[1];
    assert.ok(Math.abs(rot - Math.PI / 2) < 1e-9, 'Kopf zeigt nach rechts (Flugrichtung)');
  });
});

test('Sparmodus/reduzierte Bewegung: kein Rückstoß, kein Knall, keine Halsschnipsel', async () => {
  await withRender(({ drawBottle, Fx }) => {
    const b = { x: 480, angle: -1.2, recoil: 1, reload: 0.8, jam: 0, lucky: 0, aim: null, away: false };
    const run = (calm) => {
      const log = [];
      const g = fakeCanvas(10, 10, log).getContext('2d');
      drawBottle(g, b, fakeCanvas(128, 262), '#FF7A3D', 1, { calm });
      return log;
    };
    const busy = run(false);
    const calm = run(true);
    const kicks = (log) => calls(log, 'translate').map((x) => x[2]).filter((y) => y > 0 && y < 10);
    assert.ok(kicks(busy).length && Math.max(...kicks(busy)) <= 4, 'Rückstoß höchstens 4 px');
    assert.deepEqual(kicks(calm), [], 'ruhig: kein Rückstoß');
    assert.ok(calls(calm, 'drawImage').length < calls(busy, 'drawImage').length, 'ruhig: kein Mündungsknall');
    const fx = new Fx();
    fx.calm = true;
    fx.shreds(100, 100, -1.5);
    assert.equal(fx.list.length, 0);
    fx.calm = false;
    fx.shreds(100, 100, -1.5);
    assert.ok(fx.list.length >= 2 && fx.list.length <= 4, `2–4 Halsschnipsel, nicht ${fx.list.length}`);
    for (const p of fx.list) assert.ok(Math.hypot(p.vx, p.vy) * p.max < 80, 'bleiben in Halsnähe');
  });
});

test('Treffer: Marke am Ziel, Punkte in Spielerfarbe daneben – auch im Sparmodus', async () => {
  await withRender(async () => {
    const { default: def } = await import('../web/games/kork/tv.js');
    const noop = () => {};
    const players = [{ id: 'a', name: 'Anna', color: '#2ED3E6' }];
    const game = def.create({ players, options: { time: 60 }, season: false, finish: noop, send: noop, isConnected: () => false, after: () => noop, sound: new Proxy({}, { get: () => noop }) });
    game.fx.eco = true;
    game.onEvent({ type: 'hit', id: 'a', kind: 'balloon', points: 2, combo: 1, double: true, multi: 1, x: 600, y: 400, color: 0 });
    const mark = game.fx.list.find((p) => p.k === 'mark');
    assert.ok(mark, 'Treffermarke');
    assert.deepEqual([mark.x, mark.y], [600, 400]);
    const text = game.fx.list.find((p) => p.k === 'text');
    assert.ok(text.x > 600 + 40, 'Punkte daneben, nicht darüber');
    assert.ok([...game.fx.texts.keys()].some((k) => k.startsWith('+2|#2ED3E6|')), 'in Spielerfarbe');
  });
});

test('Kulisse: saisonfrei ohne Schild und Wimpel, in der Saison mit Jahresschild (Jahr aus dem Datum)', async () => {
  await withRender(({ paintScene, signYear }) => {
    const texts = (season) => {
      const log = [];
      paintScene(fakeCanvas(10, 10, log).getContext('2d'), { season, top: 92 });
      return calls(log, 'fillText').map((x) => x[1]);
    };
    assert.deepEqual(texts(false), []);
    assert.deepEqual(texts(true), [`PROSIT ${signYear()}!`]);
    assert.equal(signYear(new Date(2030, 11, 20)), 2031);
    assert.equal(signYear(new Date(2031, 0, 1)), 2031);
  });
});
