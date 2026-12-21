// Haubenalarm – Posen der Nymphensittiche (UI-Plan Paket 5 · tiel): Landung federt nur kurz und höchstens
// 5 %, die Füße bleiben dabei auf der Stange (kein Durchrutschen), die Haube schwingt nach; Absprung und
// Sinkflug haben eigene Posen; Schatten liegen nur auf der Fläche direkt unter dem Vogel; Sparmodus und
// reduzierte Bewegung zeigen sofort den Endzustand.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch } from './harness.mjs';
import { benchPage } from '../scripts/perf-report.mjs';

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

test('Landung: Füße bleiben auf der Stange, Körper federt höchstens 5 %, Haube schwingt nach', async () => {
  const bench = await benchPage(browser, server.base, {});
  try {
    const r = await bench.page.evaluate(async () => {
      const { drawBird } = await import('/games/tiel/render.js');
      const c = document.createElement('canvas');
      c.width = 400;
      c.height = 400;
      const g = c.getContext('2d', { willReadFrequently: true });
      /** Umriss (undurchsichtige Pixel) und Prüfsumme des gezeichneten Vogels */
      const shot = (bird, opts) => {
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.clearRect(0, 0, 400, 400);
        drawBird(g, { x: 200, y: 340, facing: 1, vx: 0, vy: 0, ground: true, stun: 0, happy: 0, eat: 0, walk: 0, flap: 0, ...bird }, '#ff5f8a', 0, { scale: 1.5, shadow: false, ...opts });
        const d = g.getImageData(0, 0, 400, 400).data;
        let top = 400;
        let bottom = -1;
        let sum = 0;
        for (let y = 0; y < 400; y++) {
          for (let x = 0; x < 400; x++) {
            const a = d[(y * 400 + x) * 4 + 3];
            if (a > 40) {
              if (y < top) top = y;
              bottom = y;
            }
            sum = (sum * 31 + a + d[(y * 400 + x) * 4]) >>> 0;
          }
        }
        return { top, bottom, sum };
      };
      const rest = shot({}, {});
      const lands = [0, 0.02, 0.045, 0.06, 0.07, 0.09, 0.2, 0.33].map((land) => ({ land, ...shot({}, { land }) }));
      const late = shot({}, { land: 0.45 });
      const rising = shot({ ground: false, vy: -400 }, {});
      const sinking = shot({ ground: false, vy: 300 }, {});
      const hover = shot({ ground: false, vy: 0 }, {});
      return { rest, lands, late, rising, sinking, hover };
    });
    const h = r.rest.bottom - r.rest.top;
    for (const l of r.lands) {
      assert.ok(Math.abs(l.bottom - r.rest.bottom) <= 1, `land ${l.land}: Füße bleiben auf der Stange (${l.bottom} vs ${r.rest.bottom})`);
      // Körper allein (die Haube schwingt erst ab 60 ms nach)
      if (l.land <= 0.06) assert.ok(l.top - r.rest.top <= Math.ceil(h * 0.05) + 1, `land ${l.land}: höchstens 5 % eingefedert (${l.top - r.rest.top} px von ${h})`);
    }
    const squash = r.lands.find((l) => l.land === 0.045);
    assert.ok(squash.top > r.rest.top, 'mitten in der Landung ist der Körper sichtbar eingefedert');
    assert.notEqual(r.lands.find((l) => l.land === 0.2).sum, r.rest.sum, 'nach dem Einfedern schwingt die Haube noch nach');
    assert.equal(r.late.sum, r.rest.sum, 'nach ~0,4 s ist die Landung vorbei: Ruhepose');
    assert.notEqual(r.rising.sum, r.hover.sum, 'Absprung hat eine eigene Pose (Beine angezogen, Flügel offen)');
    assert.notEqual(r.sinking.sum, r.hover.sum, 'Sinkflug hat eine eigene Pose (Schwanz aufgefächert)');
  } finally {
    await bench.close();
  }
});

/** Läuft im Browser: TV-Spiel mit fester Szene; liefert Schattenflächen und Bild-Prüfsummen nach einer Landung. */
function poseScene([mode]) {
  return (async () => {
    const { setSeasonMode } = await import('/tv/midnight.js');
    setSeasonMode('off');
    document.body.classList.toggle('eco', mode === 'eco');
    const def = (await import('/games/tiel/tv.js')).default;
    const players = [{ id: 'p1', name: 'Anna', color: '#ff5f8a', avatar: { emoji: '🦊' } }];
    const noop = () => {};
    const screen = document.getElementById('screen');
    screen.innerHTML = '';
    const ctx = {
      players, stage: screen, options: { time: 60, arena: 'aviary', bots: 0 }, send: noop, sound: new Proxy({}, { get: () => noop }),
      toast: noop, customWords: () => [], isConnected: () => true, now: () => 0, after: () => noop, every: () => noop,
      loop: () => noop, paused: false, finish: noop,
    };
    const game = def.create(ctx);
    game.start();
    game.beginPlay();
    const L = game.logic;
    const b = L.birds[0];
    const perch = L.perches.filter((p) => p.kind !== 'line').sort((a, c) => (c.x2 - c.x1) - (a.x2 - a.x1))[0];
    const mid = (perch.x1 + perch.x2) / 2;
    // Fläche unter dem Vogel: über der Stange → Stange; neben allen Stangen → Boden; steht → seine Stange
    const under = (x, y, ground = false, on = null) => {
      const s = game.surfaceUnder({ x, y, ground, on });
      return { y: s.y, p: s.p ? [s.p.x1, s.p.x2] : null };
    };
    const shadows = {
      perch: [perch.x1, perch.x2, perch.y],
      above: under(mid, perch.y - 200),
      below: under(mid, perch.y + 10),
      standing: under(mid, perch.y, true, perch),
    };
    // Landung zeichnen und mit dem Ruhezustand vergleichen (gleiche Zeit, gleiche Lage)
    L.items = [];
    Object.assign(b, { x: mid, y: perch.y, vx: 0, vy: 0, ground: true, on: perch, happy: 0, flap: 0 });
    const hash = () => {
      const c = game.fgCanvas;
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let h = 0x811c9dc5;
      for (let i = 0; i < d.length; i += 7) h = Math.imul(h ^ d[i], 0x01000193) >>> 0;
      return h;
    };
    const t = 10;
    game.pose.clear();
    game.pose.set(b.id, { ground: true, landT: -1e9, ox: null, oy: null, spot: 0 });
    game.draw(0, t);
    const still = hash();
    game.pose.set(b.id, { ground: false, landT: -1e9, ox: null, oy: null, spot: 0 }); // war eben noch in der Luft
    game.draw(0, t + 0.045);
    game.pose.get(b.id).landT = t; // mitten im Einfedern (wie oben, nur mit Zeit t + 45 ms)
    game.draw(0, t + 0.045);
    const landing = hash();
    game.pose.get(b.id).landT = -1e9;
    game.draw(0, t + 0.045);
    const restSame = hash();
    document.body.classList.remove('eco');
    return { shadows, still, landing, restSame };
  })();
}

test('Schatten nur auf der Fläche darunter; Sparmodus und reduzierte Bewegung ohne Nachfedern', async () => {
  for (const mode of ['full', 'eco', 'reduced']) {
    const bench = await benchPage(browser, server.base, {});
    try {
      if (mode === 'reduced') await bench.page.emulateMedia({ reducedMotion: 'reduce' });
      const r = await bench.page.evaluate(poseScene, [mode]);
      const [x1, x2, y] = r.shadows.perch;
      assert.deepEqual(r.shadows.above, { y, p: [x1, x2] }, 'über der Stange: Schatten auf der Stange');
      assert.notDeepEqual(r.shadows.below.p, [x1, x2], 'unter der Stange: nicht auf der Stange darüber');
      assert.ok(r.shadows.below.y > y, 'unter der Stange: Schatten tiefer');
      assert.deepEqual(r.shadows.standing, { y, p: [x1, x2] }, 'stehend: Schatten auf der eigenen Stange');
      if (mode === 'full') assert.notEqual(r.landing, r.restSame, 'volle Grafik: Landung federt sichtbar');
      else assert.equal(r.landing, r.restSame, `${mode}: Landung ohne Zusatzanimation (Endzustand sofort)`);
    } finally {
      await bench.close();
    }
  }
});
