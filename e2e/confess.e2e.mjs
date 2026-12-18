// Hand aufs Herz: drei Handys, eine Runde, anonyme Auflösung.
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

async function answer(p, self, guess) {
  await p.waitForSelector('.cf-yn');
  await p.click(`.cf-opt[data-self="${self ? 1 : 0}"]`);
  await p.click(`.cf-g[data-g="${guess}"]`);
  await p.click('.cf-send');
}

test('Hand aufs Herz: eine Runde mit drei Handys, Auflösung ohne Einzelantworten', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  const cara = await openPhone(browser, server.base, 'Cara', errors);
  await tv.waitForSelector('.slot.filled >> nth=2');
  await startGame(anna, 'Hand aufs Herz', ['6', 'Pikant']);
  await tv.waitForSelector('.rounds-intro');
  await anna.waitForSelector('.cf-yn');
  await shot(tv, 'confess-1-question');
  // Tipp-Knöpfe 0..3 bei drei Spielern
  assert.equal(await anna.locator('.cf-g').count(), 4);
  await anna.click('.cf-opt[data-self="1"]');
  await anna.click('.cf-g[data-g="2"]');
  await shot(anna, 'confess-phone-answer');
  await anna.click('.cf-send');
  await answer(ben, false, 1);
  await tv.waitForSelector('.rs-player.done >> nth=1');
  await answer(cara, true, 2);

  await tv.waitForSelector('.rounds-reveal .cf-count', { timeout: 5000 });
  assert.equal(await tv.locator('.cf-hand').count(), 3);
  assert.equal(await tv.locator('.cf-hand.yes').count(), 2);
  assert.equal((await tv.locator('.cf-count .big').textContent()).trim(), '2');
  assert.match(await tv.locator('.cf-count .of').textContent(), /von 3/);
  // Keine Namen bei den Händen – anonym
  const handsText = await tv.locator('.cf-hands').textContent();
  for (const n of ['Anna', 'Ben', 'Cara']) assert.ok(!handsText.includes(n));
  await tv.waitForTimeout(4200); // Animation abwarten
  await shot(tv, 'confess-2-reveal');

  await anna.waitForSelector('text=+3');
  await ben.waitForSelector('text=+1');
  await cara.waitForSelector('text=+3');
  await shot(ben, 'confess-phone-result');
  assert.deepEqual(errors, []);
});
