// Ein Abend im Zeitraffer: Mitternacht hält das Spiel an, Fernbedienung, Spielleitung abgeben,
// gesperrtes Handy behält in der Lobby seinen Platz.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, shot, startGame, golfShot } from './harness.mjs';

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

test('Mitternacht: Spiel bleibt danach angehalten, OK auf der Fernbedienung setzt fort', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&silvester=22&final=5&celebrate=3', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  await tv.waitForSelector('.slot.filled');
  await startGame(anna, 'Minigolf', ['3 (kurz)']);
  await tv.waitForSelector('#midnight:not([hidden])', { timeout: 25000 });
  await tv.waitForSelector('#midnight[hidden]', { state: 'attached', timeout: 25000 });
  await tv.waitForSelector('#pause:not([hidden])');
  assert.match(await tv.locator('#pause').textContent(), /Frohes Neues/);
  await shot(tv, 'evening-1-newyear-hold');
  assert.match(await tv.locator('#clock-left').textContent(), /Frohes|^$/);
  await tv.keyboard.press('Enter');
  await tv.waitForSelector('#pause[hidden]', { state: 'attached' });
  // Ergebnis → OK → Lobby
  await tv.evaluate(() => window.__arena.finishGame());
  await tv.waitForSelector('.results .remote-hint');
  await tv.waitForSelector('.corner-join svg');
  await shot(tv, 'evening-2-results');
  await tv.waitForTimeout(1300); // Doppeldruck-Schutz der Fernbedienung
  await tv.keyboard.press('Enter');
  await tv.waitForSelector('.lobby');
  assert.deepEqual(errors, []);
  await tv.context().close();
  await anna.context().close();
});

test('Spielleitung abgeben und zurückbekommen; gesperrtes Handy bleibt in der Lobby', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await anna.click('text=Spielleitung abgeben');
  await anna.click('.modal button:text-is("Ben")');
  await ben.waitForSelector('.badge');
  await ben.waitForSelector('.mix-card');
  await anna.waitForSelector('.badge', { state: 'detached' });
  // Ben gibt zurück, dann verschwindet Annas Handy
  await ben.click('text=Spielleitung abgeben');
  await ben.click('.modal button:text-is("Anna")');
  await anna.waitForSelector('.badge');
  await anna.context().close();
  await tv.waitForSelector('.slot.offline', { timeout: 20000 });
  await shot(tv, 'evening-3-offline-seat');
  assert.equal(await tv.locator('.slot.filled').count(), 2, 'Platz bleibt stehen');
  await ben.waitForSelector('.badge'); // Vertretung
  const anna2 = await openPhone(browser, server.base, 'Anna', errors);
  await anna2.waitForSelector('.badge');
  assert.equal(await tv.locator('.slot.offline').count(), 0);
  assert.deepEqual(errors, []);
  for (const p of [tv, ben, anna2]) await p.context().close();
});

test('Minigolf: gesperrtes Handy am Zug → TV wartet und ruft auf, Rückkehr setzt fort', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await startGame(anna, 'Minigolf', ['3 (kurz)']);
  await golfShot(anna, 0, 0.3);
  await ben.waitForSelector('.pad', { timeout: 15000 });
  await ben.context().close();
  await tv.waitForSelector('.golf-wait:not([hidden])', { timeout: 20000 });
  assert.match(await tv.locator('.golf-wait').textContent(), /Ben.*entsperren/);
  await shot(tv, 'evening-4-golf-wait');
  const ben2 = await openPhone(browser, server.base, 'Ben', errors);
  await ben2.waitForSelector('.pad', { timeout: 15000 });
  await tv.waitForSelector('.golf-wait', { state: 'hidden' });
  assert.deepEqual(errors, []);
  for (const p of [tv, anna, ben2]) await p.context().close();
});

test('WLAN-Code für Gäste: Spielleitung trägt WLAN ein, TV zeigt zwei QR-Codes', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  await tv.waitForSelector('.slot.filled');
  await anna.click('text=WLAN-Code für Gäste');
  await anna.fill('.modal input', 'Party-WLAN');
  await anna.click('.modal button:text-is("Weiter")');
  await anna.fill('.modal input', 'geheim123');
  await anna.click('.modal button:text-is("Anzeigen")');
  await tv.waitForSelector('#qr-wifi svg');
  await tv.waitForSelector('#qr svg');
  assert.match(await tv.locator('.qr-pair').textContent(), /Party-WLAN/);
  await shot(tv, 'evening-5-wifi');
  await anna.click('text=WLAN-Code ändern');
  await anna.fill('.modal input', '');
  await anna.click('.modal button:text-is("Weiter")');
  await tv.waitForSelector('.qr-pair', { state: 'detached' });
  assert.deepEqual(errors, []);
  for (const p of [tv, anna]) await p.context().close();
});

test('Regelkarte: nur beim ersten Mal, OK auf der Fernbedienung startet sofort', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  await tv.waitForSelector('.slot.filled');
  const card = anna.locator('.game-card', { hasText: 'Schätzeisen' });
  await card.locator('.head').click();
  await card.locator('button', { hasText: 'Los geht' }).click();
  await tv.waitForSelector('.rules-card li >> nth=2');
  await anna.waitForSelector('.rules-phone');
  await tv.waitForTimeout(1500);
  await shot(tv, 'evening-6-rules');
  await shot(anna, 'evening-6-rules-phone');
  await tv.keyboard.press('Enter');
  await tv.waitForSelector('.rules-card', { state: 'detached' });
  await anna.waitForSelector('.rules-phone', { state: 'detached' });
  // zweites Mal: keine Regelkarte
  await tv.waitForTimeout(1300);
  await anna.click('text=☰ Menü');
  await anna.click('.modal >> text=Spiel beenden');
  await anna.click('.modal-buttons >> text=Beenden');
  await anna.waitForSelector('.game-card');
  await anna.locator('.game-card', { hasText: 'Schätzeisen' }).locator('.head').click();
  await anna.locator('.game-card', { hasText: 'Schätzeisen' }).locator('button', { hasText: 'Los geht' }).click();
  await tv.waitForSelector('.rounds');
  assert.equal(await tv.locator('.rules-card').count(), 0);
  assert.deepEqual(errors, []);
  for (const p of [tv, anna]) await p.context().close();
});
