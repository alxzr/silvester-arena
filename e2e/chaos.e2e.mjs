// Robustheit: TV-Neustart, Handy-Reload, Handywechsel, alle weg, Pause/Überspringen.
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

test('TV-Neustart behält Plätze; Handys melden sich automatisch wieder', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await tv.reload();
  await tv.waitForFunction(() => document.querySelectorAll('.slot.filled:not(.offline)').length === 2, null, { timeout: 10000 });
  const names = await tv.locator('.slot.filled .name').allTextContents();
  assert.deepEqual(names, ['Anna', 'Ben']);
  await anna.waitForSelector('.mix-card', { timeout: 5000 }); // Anna ist wieder Spielleitung
  await ben.close();
  await anna.close();
  await tv.close();
  assert.deepEqual(errors, []);
});

test('Handy-Reload im Spiel, Handywechsel per Name, alle weg → Pause → weiter', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  let ben = await openPhone(browser, server.base, 'Ben', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await startGame(anna, 'Minigolf', ['3 (kurz)']);
  await anna.waitForSelector('.pad', { timeout: 10000 });

  // Anna lädt die Seite neu, während sie dran ist → bekommt wieder das Zielpad
  await anna.reload();
  await anna.waitForSelector('.pad', { timeout: 10000 });
  await golfShot(anna, 0, 0.5);
  await ben.waitForSelector('.pad', { timeout: 15000 });

  // Bens Handy „stirbt“, neues Gerät tritt mit gleichem Namen bei → übernimmt Platz
  await ben.context().close();
  ben = await openPhone(browser, server.base, 'Ben', errors);
  await ben.click('text=Platz zurückholen'); // altes Handy gilt evtl. noch als verbunden
  await ben.waitForSelector('.pad', { timeout: 15000 });
  const seats = await tv.locator('.chip').allTextContents();
  assert.equal(seats.filter((s) => s.includes('Ben')).length, 1, 'kein „Ben 2“');

  // Spielleitung: Pause und Weiter
  await leaderMenu(anna, 'Pause');
  await tv.waitForSelector('#pause:not([hidden])');
  await shot(tv, 'chaos-1-pause');
  await leaderMenu(anna, 'Weiter');
  await tv.waitForSelector('#pause', { state: 'hidden' });

  // Überspringen: Ben verliert seinen Zug (+1), Anna ist dran
  await leaderMenu(anna, 'Zug überspringen');
  await anna.waitForSelector('.pad', { timeout: 10000 });

  // alle Handys weg → Pause mit Hinweis, kein Durchrauschen der Bahnen
  await anna.context().close();
  await ben.context().close();
  await tv.waitForSelector('#pause:not([hidden])', { timeout: 20000 });
  assert.match(await tv.locator('#pause').textContent(), /Warte auf/);
  const holeOf = async () => (await tv.locator('.stage-head [data-sh="sub"]').textContent()).match(/Bahn \d+\/\d+/)?.[0];
  const hole = await holeOf();
  assert.ok(hole, 'Kopfleiste zeigt die Bahn');
  const a2 = await openPhone(browser, server.base, 'Anna', errors);
  try { await a2.waitForSelector('.pad', { timeout: 15000 }); } catch (e) { await shot(a2, 'fail-a2'); await shot(tv, 'fail-tv'); throw e; }
  assert.equal(await holeOf(), hole, 'noch dieselbe Bahn');
  await shot(tv, 'chaos-2-back');
  await a2.context().close();
  await tv.context().close();
  assert.deepEqual(errors, []);
});

test('Avatar malen erscheint in der Lobby', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '', errors);
  const p = await openPhone(browser, server.base, 'Zoe', errors);
  await p.click('.avatar-nudge');
  await p.click('.av-kind [data-v="malen"]');
  await p.click('.av-base [data-v="blank"]');
  const c = await p.locator('.av-ink').boundingBox();
  await p.mouse.move(c.x + c.width * 0.3, c.y + c.height * 0.35);
  await p.mouse.down();
  await p.mouse.move(c.x + c.width * 0.3, c.y + c.height * 0.4, { steps: 3 });
  await p.mouse.up();
  await p.mouse.move(c.x + c.width * 0.25, c.y + c.height * 0.65);
  await p.mouse.down();
  await p.mouse.move(c.x + c.width * 0.75, c.y + c.height * 0.65, { steps: 8 });
  await p.mouse.up();
  await p.click('#save');
  await tv.waitForSelector('.slot .avatar img');
  await shot(tv, 'chaos-3-avatar');
  await p.context().close();
  await tv.context().close();
  assert.deepEqual(errors, []);
});
