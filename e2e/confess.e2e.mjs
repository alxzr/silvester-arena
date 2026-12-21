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
  await anna.waitForSelector('.kw-sent');
  assert.equal(await anna.locator('.cf-opt').count(), 0);
  assert.equal(await anna.locator('.kw-mine b').textContent(), 'Tipp: 2× Ja');
  assert.equal(await ben.locator('.cf-opt.on, .cf-g.on').count(), 0);
  assert.equal(await tv.locator('.cf-hand').count(), 0);
  await anna.reload();
  await anna.waitForSelector('.kw-sent', { timeout: 8000 });
  assert.equal(await anna.locator('.cf-opt, .kw-mine').count(), 0);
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

test('Hand aufs Herz: bei Einstimmigkeit bleibt die Summe zwischen zwei anonymen Kartenpaaren', async () => {
  const tv = await openTv(browser, server.base);
  await tv.addStyleTag({ url: server.base + '/games/confess/tv.css' });
  for (const self of [false, true]) {
    await tv.evaluate(async (yes) => {
      const { default: game } = await import('/games/confess/tv.js');
      const players = ['Anna', 'Ben', 'Cara', 'Dana'].map((name) => ({ id: name, name }));
      const confess = game.create({ players, options: {} });
      const answers = Object.fromEntries(players.map(({ id }) => [id, { value: { self: yes, guess: 2 } }]));
      document.body.classList.add('eco');
      document.body.innerHTML = '<div class="confess">' + confess.score({ t: 'Test' }, answers).html + '</div>';
      document.getAnimations().forEach((a) => a.finish());
    }, self);
    const count = await tv.locator('.cf-count').boundingBox();
    const cards = await tv.locator('.cf-hand').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
    assert.equal(cards.filter((card) => card.right < count.x).length, 2);
    assert.equal(cards.filter((card) => card.left > count.x + count.width).length, 2);
    assert.equal(await tv.locator('.cf-count').textContent(), (self ? '4' : '0') + ' von 4 sagen Ja');
  }
  await tv.context().close();
});
