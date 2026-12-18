// „Wer von uns …?“: drei Handys stimmen ab, Mehrheit punktet.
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

test('Wer von uns: eine Runde mit Mehrheit', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  const cara = await openPhone(browser, server.base, 'Cara', errors);
  await tv.waitForSelector('.slot.filled >> nth=2');
  await startGame(anna, 'Wer von uns', ['6']);
  for (const p of [anna, ben, cara]) await p.waitForSelector('.kit-choice', { timeout: 8000 });
  await shot(tv, 'whowould-1-question');
  await shot(ben, 'whowould-phone-vote');
  assert.equal(await ben.locator('.kit-choice:has-text("(ich)")').count(), 1);
  await anna.click('.kit-choice:has-text("Ben")');
  await cara.click('.kit-choice:has-text("Ben")');
  await ben.click('.kit-choice:has-text("Anna")');
  await tv.waitForSelector('.ww-bars');
  await tv.waitForTimeout(3000);
  await shot(tv, 'whowould-2-reveal');
  assert.match(await tv.locator('.ww-head').textContent(), /Ben/);
  await anna.waitForSelector('text=+2', { timeout: 5000 });
  await ben.waitForSelector('text=+1', { timeout: 5000 });
  await shot(ben, 'whowould-phone-result');
  assert.deepEqual(errors, []);
});
