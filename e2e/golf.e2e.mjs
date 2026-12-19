// Neujahrs-Minigolf: alle 24 Bahnen zeichnen, Schwierigkeitsoption, neue Elemente im laufenden Spiel,
// und der Schläge-Rekord für die Ruhmeshalle.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, launch, openTv, openPhone, shot, startGame, leaderMenu, golfShot, SHOTS } from './harness.mjs';
import { COURSES } from '../web/games/golf/courses.js';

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

/** Nur diese Bahnen gelten als „heute noch nicht gespielt“ – so wird die Auswahl vorhersehbar. */
async function onlyFresh(tv, names) {
  await tv.evaluate((used) => localStorage.setItem('silvester-arena.used', JSON.stringify({ golf: used })),
    COURSES.map((c) => c.name).filter((n) => !names.includes(n)));
}

test('Alle 24 Bahnen: Screenshot je Bahn, Abschlag und Loch frei, keine Fehler', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=off', errors);
  await tv.setViewportSize({ width: 1600, height: 900 });
  await tv.waitForSelector('.slot');
  // eigene Leinwand über dem TV (das Gerüst läuft unverändert weiter)
  await tv.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<canvas id="golf-all" width="1600" height="900" style="position:fixed;left:0;top:0;z-index:99999"></canvas>'));
  fs.mkdirSync(SHOTS, { recursive: true });
  for (let i = 0; i < COURSES.length; i++) {
    const info = await tv.evaluate(async (i) => {
      const { COURSES } = await import('/games/golf/courses.js');
      const R = await import('/games/golf/render.js');
      const c = COURSES[i];
      const g = document.getElementById('golf-all').getContext('2d');
      const layer = document.createElement('canvas');
      layer.width = 1600;
      layer.height = 900;
      const deco = R.paintCourse(layer.getContext('2d'), c, i + 1);
      const t = 1.3;
      g.fillStyle = '#0b1026'; // wie der TV-Hintergrund
      g.fillRect(0, 0, 1600, 900);
      g.drawImage(layer, 0, 0);
      R.winterSky(g, deco, t);
      R.drawLights(g, deco, t);
      for (const z of c.zones ?? []) {
        if (z.type === 'boost' && z.look !== 'slope') R.drawBoost(g, z, t);
        if (z.type === 'belt') R.drawBelt(g, z, t);
        if (z.type === 'wind') R.drawWind(g, z, t);
      }
      for (const [k, p] of (c.portals ?? []).entries()) for (const [x, y] of [p.a, p.b]) R.drawPortal(g, x, y, p.r ?? 26, R.PORTAL_COLORS[k % 2], t);
      for (const s of c.spinners ?? []) R.drawSpinner(g, s, t);
      for (const m of c.movers ?? []) R.drawMover(g, m, t);
      R.drawBall(g, c.tee[0], c.tee[1], '#ff5f6d');
      R.drawFlag(g, c.hole, t, i + 1);
      if (!deco.indoor) R.drawSnow(g, t);
      // Abschlag gut sichtbar: der Ball liegt auf der hellen Matte, nicht unter einem Hindernis
      const px = g.getImageData(c.tee[0] - 6, c.tee[1] - 6, 12, 12).data;
      let red = false;
      for (let k = 0; k < px.length; k += 4) if (px[k] > 170 && px[k + 1] < 140 && px[k + 2] < 160) red = true;
      return { world: deco.world, red };
    }, i);
    assert.equal(info.world, COURSES[i].world);
    assert.ok(info.red, `Bahn ${i + 1}: Ball am Abschlag verdeckt`);
    await tv.screenshot({ path: path.join(SHOTS, `golf-course-${String(i + 1).padStart(2, '0')}.png`) });
  }
  assert.deepEqual(errors, []);
  await tv.context().close();
});

test('Minigolf knifflig: neue Elemente laufen auf dem TV, Themenwelt im Banner', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=off', errors);
  // Großes Finale (Schieber, Band, Böller, Kamin) und Fassrollbahn (Fässer, Band) als knifflige Bahnen
  await onlyFresh(tv, ['Glockenturm', 'Großes Finale', 'Fassrollbahn']);
  await tv.reload();
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  await tv.waitForSelector('.slot.filled');
  const card = anna.locator('.catalog .game-card', { hasText: 'Minigolf' });
  await card.locator('.head').click();
  assert.match(await card.innerText(), /Schwierigkeit[\s\S]*Gemischt[\s\S]*Leicht[\s\S]*Knifflig/i);
  await startGame(anna, 'Minigolf', ['3 (kurz)', 'Knifflig']);
  await tv.waitForSelector('.golf .banner');
  assert.match(await tv.locator('.golf .banner').first().innerText(), /Bahn 1 · Winterdorf · Par 3/);
  assert.match(await tv.locator('.golf .game-head .sub').innerText(), /Bahn 1\/3 · Glockenturm · Par 3/);
  await anna.waitForSelector('.pad', { timeout: 10000 });
  await golfShot(anna, 0, 0.6);
  await tv.waitForTimeout(2500); // Glocke schwingt, Ball rollt
  await shot(tv, 'golf-glockenturm');
  // weiter zur zweiten Bahn: Schläge verfallen lassen
  for (let i = 0; i < 40; i++) {
    if (/Bahn 2\/3/.test(await tv.locator('.golf .game-head .sub').innerText())) break;
    if (await anna.locator('.pad').isVisible()) await leaderMenu(anna, 'Zug überspringen');
    await tv.waitForTimeout(400);
  }
  await tv.waitForFunction(() => /Bahn 2\/3/.test(document.querySelector('.golf .game-head .sub').textContent), null, { timeout: 15000 });
  await tv.waitForTimeout(2600);
  await shot(tv, 'golf-knifflig-2');
  assert.deepEqual(errors, []);
  for (const page of [anna, tv]) await page.context().close();
});

test('Minigolf: Rangliste liefert Gesamtschläge als Rekord für die Ruhmeshalle (weniger ist besser)', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=off', errors);
  // drei Bahnen, auf denen ein voller gerader Schlag vom Abschlag einlocht
  await onlyFresh(tv, ['Aufwärmrunde', 'Sektflaschen-Slalom', 'Zugefrorener See']);
  await tv.evaluate(() => localStorage.removeItem('silvester-arena.fame'));
  await tv.reload();
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await startGame(anna, 'Minigolf', ['3 (kurz)', 'Leicht']);
  // Anna locht jeweils mit einem Schlag ein, Bens Züge verfallen, bis er aufhebt
  for (let i = 0; i < 200; i++) {
    if (await anna.locator('.result-phone').isVisible()) break;
    if (await anna.locator('.pad').isVisible()) {
      await golfShot(anna, 0, 1.3);
      await anna.waitForSelector('.pad', { state: 'hidden' });
    } else if (await ben.locator('.pad').isVisible()) {
      await leaderMenu(anna, 'Zug überspringen');
      await anna.waitForTimeout(250);
    } else await anna.waitForTimeout(300);
  }
  await shot(tv, 'golf-fame-end');
  await anna.waitForSelector('.result-phone', { timeout: 20000 });
  const fame = await tv.evaluate(() => JSON.parse(localStorage.getItem('silvester-arena.fame')));
  const rec = fame.records.find((r) => r.game === 'golf' || String(r.key).startsWith('golf'));
  assert.ok(rec, `kein Minigolf-Rekord in ${JSON.stringify(fame.records)}`);
  assert.equal(rec.value, 3);
  assert.equal(rec.better, 'low');
  assert.equal(rec.name, 'Anna');
  assert.deepEqual(errors, []);
  for (const page of [anna, ben, tv]) await page.context().close();
});
