// Emoji-Orakel: eine Runde mit falschem und richtigen Tipps.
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

async function guess(p, text) {
  await p.waitForSelector('#t');
  await p.fill('#t', text);
  await p.click('#s');
}

test('Emoji-Orakel: falsch raten, richtig raten, Auflösung', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await startGame(anna, 'Emoji-Orakel', ['6']);
  await tv.waitForSelector('.rounds-intro');
  await shot(tv, 'emoji-0-intro');
  await tv.waitForSelector('.emo-q');
  const solution = await tv.getAttribute('.emo-q', 'data-solution');
  assert.ok(solution);
  await shot(tv, 'emoji-1-question');

  await guess(anna, 'Quatsch mit Soße');
  await anna.waitForSelector('#fb .wrong:has-text("Leider nicht")');
  await shot(anna, 'emoji-phone-wrong');

  // Erste Tippstufe (Wortmuster) nach 40 % der Zeit
  await tv.waitForSelector('.emo-hint .l', { timeout: 30000 });
  await shot(tv, 'emoji-2-hint');

  await guess(anna, solution.toLowerCase());
  await tv.waitForSelector('.rs-player.done');
  await anna.waitForSelector('text=Antwort ist drin');
  await guess(ben, solution);
  await tv.waitForSelector('.rounds-reveal .answer', { timeout: 5000 });
  assert.equal((await tv.textContent('.rounds-reveal .answer')).trim(), solution);
  assert.equal(await tv.locator('.rounds-reveal .rr.win').count(), 2);
  const first = await tv.textContent('.rounds-reveal .rr >> nth=0');
  assert.match(first, /Anna/);
  assert.match(first, /\+5/);
  await anna.waitForSelector('text=Punkte');
  await shot(tv, 'emoji-3-reveal');
  await shot(anna, 'emoji-phone-result');
  assert.deepEqual(errors, []);
});
