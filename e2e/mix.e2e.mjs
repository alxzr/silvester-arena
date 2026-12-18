// Party-Mix: drei Spiele am Stück, Ergebnisse mit Vorschau, Siegerehrung, zurück zur Lobby.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, shot } from './harness.mjs';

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

test('Party-Mix mit drei Spielen bis zur Siegerehrung', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await shot(anna, 'mix-0-phone-lobby');
  const card = anna.locator('.mix-card');
  await card.locator('button', { hasText: /^3$/ }).click();
  await card.locator('button', { hasText: 'Party starten' }).click();

  for (let i = 1; i <= 3; i++) {
    await tv.waitForFunction(() => window.__arena?.mode === 'game', null, { timeout: 8000 });
    await tv.waitForTimeout(500);
    assert.ok(await tv.evaluate(() => window.__arena.finishGame()));
    await tv.waitForSelector('.mix-line');
    assert.match(await tv.locator('.mix-badge').textContent(), new RegExp(`Spiel ${i} von 3`));
    if (i === 1) {
      // Anhalten und wieder freigeben
      await anna.click('text=Kurz anhalten');
      await tv.waitForSelector('text=angehalten');
      await anna.click('text=Automatisch weiter');
      await tv.waitForSelector('.mix-count[data-deadline]');
      await tv.waitForSelector('.award-card');
      await anna.waitForSelector('.award-pill');
      await tv.waitForTimeout(1800);
      await shot(tv, 'mix-1-results');
      await shot(anna, 'mix-1-phone-results');
    }
    await anna.click(i < 3 ? 'text=Nächstes Spiel' : 'text=Zur Siegerehrung');
  }
  await tv.waitForSelector('.finale');
  await tv.waitForSelector('.finale .award-card');
  await ben.waitForSelector('text=Abendpunkte');
  await tv.waitForTimeout(5200);
  await shot(tv, 'mix-2-finale');
  await shot(anna, 'mix-2-phone-finale');
  assert.match(await anna.locator('h1').textContent(), /gewinnst den Abend/);
  await anna.click('text=Zurück zur Lobby');
  await tv.waitForSelector('.lobby');
  for (const p of [anna, ben, tv]) await p.context().close();
  assert.deepEqual(errors, []);
});

test('Party-Mix: Abbruch beendet den ganzen Mix', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1', errors);
  const anna = await openPhone(browser, server.base, 'Zoe', errors);
  await tv.waitForSelector('.slot.filled');
  await anna.locator('.mix-card button', { hasText: 'Party starten' }).click();
  await tv.waitForFunction(() => window.__arena?.mode === 'game');
  await anna.click('text=☰ Menü');
  await anna.click('.sheet >> text=Spiel beenden');
  await anna.click('.modal-buttons >> text=Beenden');
  await tv.waitForSelector('.lobby');
  assert.equal(await tv.evaluate(() => window.__arena.mode), 'lobby');
  assert.deepEqual(errors, []);
});
