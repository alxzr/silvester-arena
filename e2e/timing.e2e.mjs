// Zeitgefühl: zwei Handys starten und stoppen ihre Uhr, der TV wertet die Genauigkeit.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, shot, startGame } from './harness.mjs';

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

test('Zeitgefühl: Start/Stopp am Handy, Auflösung mit Zahlenstrahl', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await startGame(anna, 'Zeitgefühl', ['5']);
  for (const p of [anna, ben]) await p.waitForSelector('.tm-btn', { timeout: 10000 });
  await shot(tv, 'timing-1-prompt');
  await anna.locator('.tm-btn').dispatchEvent('pointerdown');
  await ben.locator('.tm-btn').dispatchEvent('pointerdown');
  await anna.waitForTimeout(1200);
  await shot(anna, 'timing-phone-running');
  await anna.waitForTimeout(3000);
  await shot(anna, 'timing-phone-hidden');
  await anna.locator('.tm-btn').dispatchEvent('pointerdown');
  await ben.waitForTimeout(800);
  await ben.locator('.tm-btn').dispatchEvent('pointerdown');
  await tv.waitForSelector('.rr-list .rr >> nth=1', { timeout: 10000 });
  await tv.waitForTimeout(800);
  await shot(tv, 'timing-2-reveal');
  await anna.waitForSelector('.kit-result, text=Du:', { timeout: 8000 }).catch(() => {});
  await shot(anna, 'timing-phone-result');
  assert.deepEqual(errors, []);
  for (const p of [tv, anna, ben]) await p.context().close();
});

test('Zeitgefühl: Doppeltipp stoppt nicht sofort, Pause setzt die laufende Uhr zurück', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=off', errors);
  const anna = await openPhone(browser, server.base, 'Cleo', errors);
  await tv.waitForSelector('.slot.filled');
  await startGame(anna, 'Zeitgefühl', ['5']);
  const btn = anna.locator('.tm-btn');
  await btn.waitFor({ timeout: 10000 });
  await btn.dispatchEvent('pointerdown');
  await btn.dispatchEvent('pointerdown'); // Prellen / Doppeltipp
  assert.equal((await btn.textContent()).trim(), 'STOPP', 'läuft weiter');
  await tv.evaluate(() => dispatchEvent(new KeyboardEvent('keydown', { key: 'MediaPlayPause' })));
  await anna.waitForSelector('body.is-paused');
  await anna.waitForFunction(() => document.querySelector('.tm-btn')?.textContent.trim() === 'START');
  await tv.waitForTimeout(1300);
  await tv.evaluate(() => dispatchEvent(new KeyboardEvent('keydown', { key: 'MediaPlayPause' })));
  await anna.waitForSelector('body:not(.is-paused)');
  await btn.dispatchEvent('pointerdown');
  await anna.waitForTimeout(1500);
  await btn.dispatchEvent('pointerdown');
  await anna.waitForSelector('text=Antwort ist drin', { timeout: 5000 }).catch(async () => {
    // Allein am Tisch → direkt aufgelöst
    await tv.waitForSelector('.rr-list .rr', { timeout: 5000 });
  });
  assert.deepEqual(errors, []);
  for (const p of [tv, anna]) await p.context().close();
});
