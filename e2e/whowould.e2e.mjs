// „Wer von uns …?“: drei Handys stimmen ab, Mehrheit punktet.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, shot, startGame, leaderMenu } from './harness.mjs';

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
  await ben.setViewportSize({ width: 320, height: 568 });
  await ben.waitForTimeout(500);
  const cards = await ben.locator('.kit-choice').evaluateAll((buttons) => buttons.map((b) => {
    const rect = b.getBoundingClientRect();
    return rect.left + rect.width / 2;
  }));
  assert.ok(Math.abs(cards[2] - (cards[0] + cards[1]) / 2) < 2);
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
  for (const p of [tv, anna, ben, cara]) await p.context().close();
});

test('Wer von uns: beide Spitzenplätze im Licht, Nullstimmen ohne Klotz', async () => {
  const tv = await openTv(browser, server.base, '?season=off');
  const phones = [];
  for (const name of ['WWWWWWWWWWWW', 'MMMMMMMMMMMM', 'Maximilianus', 'Dana']) {
    phones.push(await openPhone(browser, server.base, name));
  }
  await tv.waitForSelector('.slot.filled >> nth=3');
  await startGame(phones[0], 'Wer von uns', ['6']);
  const guest = phones[2];
  await guest.waitForSelector('.kit-choice');
  await guest.reload();
  await guest.waitForSelector('.faces.n4');
  for (const [width, height] of [[320, 568], [360, 640], [390, 780], [430, 932]]) {
    await guest.setViewportSize({ width, height });
    const fit = await guest.locator('.kc-l').evaluateAll((els) => els.every((el) =>
      el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight));
    assert.ok(fit, `Namen bei ${width} px vollständig`);
  }
  await shot(guest, 'whowould-long-names');
  await Promise.all(phones.map((p, i) => p.locator('.kit-choice').nth(i % 2).click()));
  await tv.waitForSelector('.ww-bars');
  assert.doesNotMatch(await tv.locator('.ww-head').textContent(), /Eindeutig/);
  assert.equal(await tv.locator('.ww-stand.top').count(), 2);
  assert.equal(await tv.locator('.ww-stack.empty').count(), 2);
  assert.equal(await tv.locator('.ww-vote').count(), 4);
  await tv.waitForSelector('.ww-spot.on >> nth=1');
  await tv.waitForTimeout(4000);
  await shot(tv, 'whowould-tie');
  for (const p of [tv, ...phones]) await p.context().close();
});

test('Wer von uns: Überspringen zeigt sofort das Endbild, Pause hält die Auflösung an', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=off', errors);
  const phones = [];
  for (const name of ['Anna', 'Ben', 'Cara']) phones.push(await openPhone(browser, server.base, name, errors));
  await tv.waitForSelector('.slot.filled >> nth=2');
  await startGame(phones[0], 'Wer von uns', ['6']);
  const vote = async () => {
    for (const p of phones) await p.waitForSelector('.kit-choice', { timeout: 20000 });
    await Promise.all(phones.map((p) => p.click('.kit-choice:has-text("Ben")')));
    await tv.waitForSelector('.ww-bars');
  };
  await vote();
  const key = () => tv.evaluate(() => dispatchEvent(new KeyboardEvent('keydown', { key: 'MediaPlayPause' })));
  await key();
  await phones[0].waitForSelector('body.is-paused');
  const states = await tv.evaluate(() => [...document.querySelectorAll('.whowould .ww-lift, .whowould .ww-spot.on')].flatMap((el) => el.getAnimations().map((a) => a.playState)));
  assert.ok(states.length && states.every((s) => s === 'paused'), states.join());
  await tv.waitForTimeout(1300);
  await key();
  await phones[0].waitForSelector('body:not(.is-paused)');
  await leaderMenu(phones[0], 'Zug überspringen');
  await tv.waitForFunction(() => document.querySelector('.ww-crown') && !document.querySelector('.rounds.whowould').getAnimations({ subtree: true }).some((a) => a.playState === 'running' && a.animationName?.startsWith('ww-') && Number.isFinite(a.effect.getComputedTiming().endTime)));
  assert.match(await tv.locator('.ww-head').textContent(), /Einstimmig: Ben/);
  assert.equal(await tv.locator('.ww-head').evaluate((el) => getComputedStyle(el).opacity), '1');
  await phones[0].waitForSelector('text=+2', { timeout: 3000 });
  assert.deepEqual(errors, []);
  for (const p of [tv, ...phones]) await p.context().close();
});
