// Haubenalarm – Kulissen: Jede Landefläche ist an ihrer hellen Oberkante mit Tintenkontur zu erkennen, und
// diese Kante liegt pixelgenau auf der Höhe und Breite, die die Spiellogik benutzt (auch Schaukel und Leine).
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

for (const season of [false, true]) {
  test(`Landekanten sitzen auf der Logik (${season ? 'Silvester' : 'ganzjährig'})`, async () => {
    const bench = await benchPage(browser, server.base, {});
    try {
      const bad = await bench.page.evaluate(async (season) => {
        const { ARENA_IDS, GROUND, W, TielGame } = await import('/games/tiel/logic.js');
        const { paintArena } = await import('/games/tiel/rooms.js');
        const { ArenaFx } = await import('/games/tiel/scenes.js');
        const { LIP } = await import('/games/tiel/diorama.js');
        const { INK, SCENE_TOP } = await import('/games/kit/bits.js');
        const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
        const out = [];
        for (const id of ARENA_IDS) {
          const c = document.createElement('canvas');
          c.width = W;
          c.height = 900 + SCENE_TOP;
          const g = c.getContext('2d', { willReadFrequently: true });
          g.translate(0, SCENE_TOP);
          paintArena(g, id, { season, top: SCENE_TOP });
          const game = new TielGame({ players: [], arena: id });
          game.t = 0.7; // Schaukel ausgelenkt
          game.placeSwings(0);
          new ArenaFx(id, { season }).back(g, game, 0.7, 0, true);
          const is = (x, y, hex) => {
            const d = g.getImageData(Math.round(x), Math.round(y) + SCENE_TOP, 1, 1).data;
            return rgb(hex).every((v, i) => Math.abs(v - d[i]) <= 6);
          };
          for (const p of [...game.perches, { x1: 0, x2: W, y: GROUND, kind: 'ground' }]) {
            const y = Math.round(p.y);
            const name = `${id}/${p.kind ?? 'log'}@${y}`;
            for (const f of [0.08, 0.2, 0.45, 0.8, 0.92]) {
              const x = p.x1 + f * (p.x2 - p.x1);
              if (!is(x, y + 2, LIP)) out.push(`${name}: keine helle Kante bei x=${Math.round(x)}`);
              if (!is(x, y - 3, INK)) out.push(`${name}: keine Kontur bei x=${Math.round(x)}`);
            }
            if (p.kind === 'ground' || p.kind === 'line') continue;
            const mid = y + (p.kind === 'branch' || !p.kind ? 12 : 4); // Rundholz ist in der Mitte am breitesten
            if (!is(p.x1 - 3, mid, INK) || is(p.x1 + 4, mid, INK)) out.push(`${name}: linkes Ende sitzt nicht auf x1`);
            if (!is(p.x2 + 2, mid, INK) || is(p.x2 - 5, mid, INK)) out.push(`${name}: rechtes Ende sitzt nicht auf x2`);
          }
        }
        return out;
      }, season);
      assert.deepEqual(bad, []);
    } finally {
      await bench.close();
    }
  });
}
