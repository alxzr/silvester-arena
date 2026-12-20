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
      const season = i % 3 === 2; // jede dritte Bahn in der Silvesterfassung
      const v = R.fitView(c, 1600, 900);
      const u = 1 / v.s;
      const t = 1.3;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, 1600, 900);
      const deco = R.paintBackdrop(g, c, i + 1, v, { season });
      g.setTransform(v.s, 0, 0, v.s, v.ox, v.oy);
      R.paintCourse(g, c, i + 1, { season, u });
      for (const z of c.zones ?? []) {
        if (z.type === 'belt') R.drawBelt(g, z, t, u);
        if (z.type === 'wind') R.drawWind(g, z, t, u);
      }
      for (const [k, p] of (c.portals ?? []).entries()) for (const [x, y] of [p.a, p.b]) R.drawPortal(g, x, y, p.r ?? 26, R.PORTAL_COLORS[k % 2], t, u);
      for (const s of c.spinners ?? []) R.drawSpinner(g, s, t, u, season);
      for (const m of c.movers ?? []) R.drawMover(g, m, t, u, season);
      R.drawFlag(g, c.hole, t, i + 1, u);
      R.drawBall(g, c.tee[0], c.tee[1], '#ff00ff', { u }); // Magenta kommt sonst nirgends vor
      g.setTransform(1, 0, 0, 1, 0, 0);
      if (deco.snow) R.drawSnow(g, t, 1600, 900);
      // Abschlag gut sichtbar: der Ring in Spielerfarbe liegt frei, nicht unter einem Hindernis
      const sx = v.ox + c.tee[0] * v.s;
      const sy = v.oy + c.tee[1] * v.s;
      const R0 = R.BALL_SCREEN_R + 4;
      const px = g.getImageData(Math.round(sx - R0), Math.round(sy - R0), 2 * R0, 2 * R0).data;
      let red = 0;
      for (let k = 0; k < px.length; k += 4) if (px[k] > 220 && px[k + 1] < 70 && px[k + 2] > 220) red++;
      return { world: deco.world, red: red > 20 };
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
  const banner = await tv.locator('.golf .banner').first().innerText();
  assert.match(banner, /Bahn 1 von 3 · Par 3/i);
  assert.match(banner, /Glockenturm[\s\S]*Dorfplatz/); // außerhalb der Saison: neutrale Welt
  assert.doesNotMatch(banner, /Winter|Silvester|Neujahr/);
  assert.match(await tv.locator('.golf .stage-head .sh-sub').innerText(), /Bahn 1\/3 · Par 3/);
  assert.match(await tv.locator('.golf .stage-head .sh-title').innerText(), /^Minigolf$/);
  // Kopf und Ansage nennen dieselbe Bahn
  await tv.waitForFunction(() => /Glockenturm/.test(document.querySelector('.golf .stage-head .sh-mid').textContent));
  await anna.waitForSelector('.pad', { timeout: 10000 });
  await golfShot(anna, 0, 0.6);
  await tv.waitForTimeout(2500); // Glocke schwingt, Ball rollt
  await shot(tv, 'golf-glockenturm');
  // weiter zur zweiten Bahn: Schläge verfallen lassen
  for (let i = 0; i < 40; i++) {
    if (/Bahn 2\/3/.test(await tv.locator('.golf .stage-head .sh-sub').innerText())) break;
    if (await anna.locator('.pad').isVisible()) await leaderMenu(anna, 'Zug überspringen');
    await tv.waitForTimeout(400);
  }
  await tv.waitForFunction(() => /Bahn 2\/3/.test(document.querySelector('.golf .stage-head .sh-sub').textContent), null, { timeout: 15000 });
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
