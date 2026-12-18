// Grundlegender Durchlauf: Beitreten, eigene Begriffe, Minigolf, Abbrechen, Malen & Raten.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, shot, startGame, leaderMenu, golfShot } from './harness.mjs';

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

test('Lobby → Minigolf → Abbruch → Malen & Raten', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await shot(tv, 'smoke-1-lobby');

  // eigene Begriffe
  await ben.click('text=Eigene Begriffe');
  await ben.fill('#w', 'Onkel Herbert, Bleigießen-Unfall');
  await ben.click('#add');
  await ben.waitForSelector('.wordlist .w >> nth=1');
  await ben.click('#back');

  // Minigolf
  await startGame(anna, 'Minigolf', ['3 (kurz)']);
  await golfShot(anna, 0, 0.6);
  await ben.waitForSelector('.pad', { timeout: 15000 });
  await shot(tv, 'smoke-2-golf');
  await leaderMenu(anna, 'Spiel beenden');
  await anna.click('.modal-buttons >> text=Beenden');

  // Malen & Raten
  await startGame(anna, 'Malen');
  await anna.waitForSelector('.choice');
  const word = (await anna.locator('.choice').first().textContent()).trim();
  await anna.locator('.choice').first().click();
  await anna.waitForSelector('.board canvas');
  const c = await anna.locator('.board canvas').boundingBox();
  await anna.mouse.move(c.x + 40, c.y + 40);
  await anna.mouse.down();
  for (let i = 0; i < 20; i++) await anna.mouse.move(c.x + 40 + i * 12, c.y + 40 + i * 6);
  await anna.mouse.up();
  await ben.waitForSelector('#g');
  await ben.fill('#g', 'Quatsch');
  await ben.click('#send');
  await ben.fill('#g', word);
  await ben.click('#send');
  await tv.waitForSelector('.overlay .word');
  assert.equal((await tv.locator('.overlay .word').textContent()).trim(), word);
  await shot(tv, 'smoke-3-reveal');
  assert.deepEqual(errors, []);
});
