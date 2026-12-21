// Haubenalarm: Die Darstellung darf den Spielverlauf nicht beeinflussen. Das echte TV-Spiel läuft mit
// festem Startwert, fester Eingabefolge und festen (absichtlich ungleichmäßigen) Bildzeiten einmal mit
// und einmal ohne Zeichnen. Positionen, Treffer, Punkte und Dauer müssen gleich sein – und gleich dem
// Referenzwert, der vor dem Umbau der Grafik (Paket 5 · tiel) mit demselben Ablauf entstand.
// Außerdem: Zeichnen und Effekte ziehen keine Zahlen aus Math.random (der Zufallsquelle der Spiellogik).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch } from './harness.mjs';
import { benchPage } from '../scripts/perf-report.mjs';

// Fingerabdruck des Spielverlaufs vor dem Grafik-Umbau (Stand 2ee9001)
const GOLDEN = {
  aviary: '62ed2d73',
  room: '52dffcd9',
};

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

/** Läuft im Browser: ganzes Hauptspiel (60 s) mit fester Eingabe; draw = mit Zeichnen. */
function runGame([arena, draw]) {
  return (async () => {
    const { setSeasonMode } = await import('/tv/midnight.js');
    setSeasonMode('on');
    const def = (await import('/games/tiel/tv.js')).default;
    const { TielGame } = await import('/games/tiel/logic.js');
    const mulberry = (seed) => {
      let a = seed >>> 0;
      return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    };
    const players = [
      { id: 'p1', name: 'Anna', color: '#ff5f8a', avatar: { emoji: '🦊' } },
      { id: 'p2', name: 'Ben', color: '#5fd0ff', avatar: { emoji: '🐼' } },
    ];
    let now = 0;
    const noop = () => {};
    const screen = document.getElementById('screen');
    screen.innerHTML = '';
    const ctx = {
      players, stage: screen, options: { time: 60, arena, bots: 2 }, send: noop, sound: new Proxy({}, { get: () => noop }),
      toast: noop, customWords: () => [], isConnected: () => true, now: () => now, after: () => noop, every: () => noop,
      loop: () => noop, paused: false, finish: noop,
    };
    const game = def.create(ctx);
    game.start();
    game.beginPlay();
    // Spiellogik mit eigenem, festem Startwert (statt Math.random)
    game.logic = new TielGame({ players, duration: 60, rng: mulberry(20261231), arena, bots: 2 });
    if (!draw) game.draw = () => {};
    let calls = 0;
    const real = Math.random;
    Math.random = () => {
      calls++;
      return real();
    };
    const L = game.logic;
    const fp = [];
    let t = 0;
    let frames = 0;
    try {
      while (!L.over && frames < 20000) {
        const i = frames++;
        // ungleichmäßige Bildzeiten wie auf einem ruckelnden TV
        const dt = [1 / 60, 1 / 60, 1 / 30, 1 / 60, 1 / 45, 0.12][i % 6];
        t += dt;
        now = t * 1000;
        // feste Eingabefolge der beiden Menschen
        L.setInput('p1', { r: i % 400 < 150, l: i % 400 >= 220 && i % 400 < 330, j: i % 70 < 12 || (i % 70 > 20 && i % 70 < 40) });
        L.setInput('p2', { l: i % 300 < 120, r: i % 300 >= 160 && i % 300 < 260, j: i % 90 < 30 });
        game.frame(dt, t);
        if (i % 120 === 0) {
          fp.push([+L.t.toFixed(9), L.itemSeq, L.vac.state, L.birds.map((b) => [b.id, b.x, b.y, b.vx, b.vy, b.ground, b.score, b.stun, b.stats.eaten, b.stats.stomps, b.stats.booms]), L.items.map((it) => [it.id, it.kind, it.x, it.y, it.landed])]);
        }
      }
    } finally {
      Math.random = real;
    }
    const final = { frames, t: +L.t.toFixed(9), stage: game.stage, ranking: L.ranking().map((r) => [r.id, r.score]), stats: L.birds.map((b) => b.stats) };
    const s = JSON.stringify([fp, final]);
    let h = 0x811c9dc5;
    for (let k = 0; k < s.length; k++) h = Math.imul(h ^ s.charCodeAt(k), 0x01000193) >>> 0;
    return { hash: h.toString(16).padStart(8, '0'), final, calls };
  })();
}

for (const arena of Object.keys(GOLDEN)) {
  test(`Darstellung verändert den Spielverlauf nicht (${arena})`, async (t) => {
    const bench = await benchPage(browser, server.base, {});
    try {
      const drawn = await bench.page.evaluate(runGame, [arena, true]);
      const bare = await bench.page.evaluate(runGame, [arena, false]);
      t.diagnostic(`mit Zeichnen ${drawn.hash}, ohne ${bare.hash}, ${drawn.final.frames} Bilder, Punkte ${JSON.stringify(drawn.final.ranking)}, Math.random beim Zeichnen: ${drawn.calls}`);
      assert.equal(drawn.final.stage, 'break', 'Hauptspiel endet regulär');
      assert.ok(drawn.final.ranking.some(([, s]) => s > 0), 'es wurde gefressen');
      assert.deepEqual(drawn.final, bare.final, 'Endstand mit und ohne Zeichnen gleich');
      assert.equal(drawn.hash, bare.hash, 'Verlauf mit und ohne Zeichnen gleich');
      assert.equal(drawn.hash, GOLDEN[arena], 'Verlauf wie vor dem Grafik-Umbau');
      assert.equal(drawn.calls, 0, 'Zeichnen/Effekte nutzen eine eigene Zufallsquelle, nicht Math.random');
    } finally {
      await bench.close();
    }
  });
}

/** Läuft im Browser: Silvester-Kulisse ein paar Sekunden zeichnen; zählt Raketen/Funken des Fenster-/Balkonfeuerwerks. */
function seasonFireworks([arena, mode]) {
  return (async () => {
    const { setSeasonMode } = await import('/tv/midnight.js');
    setSeasonMode('on');
    const def = (await import('/games/tiel/tv.js')).default;
    const noop = () => {};
    const screen = document.getElementById('screen');
    screen.innerHTML = '';
    document.body.classList.toggle('eco', mode === 'eco');
    const players = [{ id: 'p1', name: 'Anna', color: '#ff5f8a', avatar: { emoji: '🦊' } }];
    const ctx = {
      players, stage: screen, options: { time: 60, arena, bots: 1 }, send: noop, sound: new Proxy({}, { get: () => noop }),
      toast: noop, customWords: () => [], isConnected: () => true, now: () => 0, after: () => noop, every: () => noop,
      loop: () => noop, paused: false, finish: noop,
    };
    const game = def.create(ctx);
    game.start();
    game.beginPlay();
    const fw = arena === 'room' ? game.windowFw : game.arenaFx.sky;
    let seen = 0;
    for (let i = 0; i < 360; i++) {
      game.draw(1 / 60, i / 60);
      seen = Math.max(seen, (fw.parts?.length ?? 0) + (fw.rockets?.length ?? 0));
    }
    document.body.classList.remove('eco');
    return { exists: !!fw, seen };
  })();
}

test('Silvester-Feuerwerk in der Kulisse (Fenster, Balkon) ruht im Sparmodus und bei reduzierter Bewegung', async () => {
  const bench = await benchPage(browser, server.base, {});
  try {
    for (const arena of ['room', 'balcony']) {
      const full = await bench.page.evaluate(seasonFireworks, [arena, 'full']);
      assert.ok(full.exists && full.seen > 0, `${arena}: Feuerwerk läuft bei voller Bewegung`);
      const eco = await bench.page.evaluate(seasonFireworks, [arena, 'eco']);
      assert.equal(eco.seen, 0, `${arena}: nichts im Sparmodus`);
      await bench.page.emulateMedia({ reducedMotion: 'reduce' });
      const calm = await bench.page.evaluate(seasonFireworks, [arena, 'full']);
      await bench.page.emulateMedia({ reducedMotion: 'no-preference' });
      assert.equal(calm.seen, 0, `${arena}: nichts bei reduzierter Bewegung`);
    }
  } finally {
    await bench.close();
  }
});
