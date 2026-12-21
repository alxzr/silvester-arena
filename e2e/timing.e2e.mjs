// Zeitgefühl: zwei Handys starten und stoppen ihre Uhr, der TV wertet die Genauigkeit.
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

test('Zeitgefühl zu viert: Störuhr läuft am TV, Schlussrunde blind mit doppelten Punkten', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=off', errors);
  const names = ['Anna', 'Maximilianus', 'Cem', 'Dana'];
  const phones = [];
  for (const n of names) phones.push(await openPhone(browser, server.base, n, errors));
  const [anna] = phones;
  await tv.waitForSelector('.slot.filled >> nth=3');
  await startGame(anna, 'Zeitgefühl', ['5']);
  const press = () => Promise.all(phones.map((p) => p.locator('.tm-btn').dispatchEvent('pointerdown')));
  let sawFake = false;
  let sawFinal = false;
  for (let round = 0; round < 5; round++) {
    await anna.waitForSelector('.tm-btn:not(:disabled)', { timeout: 20000 });
    const fake = await tv.locator('.rounds[data-phase="answer"] .tm-watchbox.fake').count();
    const final = await anna.locator('.tm-banner.final').count();
    if (!fake && !final) {
      // uninteressante Runde: überspringen (Antwortphase → Auflösung → nächste Runde)
      await leaderMenu(anna, 'Zug überspringen');
      await tv.waitForSelector('.rounds[data-phase="reveal"]', { timeout: 10000 });
      await leaderMenu(anna, 'Zug überspringen');
      await tv.waitForSelector('.rounds[data-phase="intro"], .results, #results', { timeout: 10000 }).catch(() => {});
      continue;
    }
    if (fake) {
      sawFake = true;
      assert.equal(await anna.locator('.tm-banner.fake').count(), 1, 'Störuhr am Handy angesagt');
      await press();
      await tv.waitForTimeout(2600);
      const read = (await tv.locator('.tm-fakeread').textContent()).trim();
      assert.notEqual(read, '0,0', 'Störuhr läuft');
      assert.ok(!(await tv.locator('.rounds.tm-covered').count()), 'kein Tuch über der Störuhr');
      await shot(tv, 'timing-fake-tv');
      await shot(phones[1], 'timing-fake-phone');
    } else {
      sawFinal = true;
      assert.match(await tv.locator('.tm-final').textContent(), /Schlussrunde/);
      await shot(tv, 'timing-final-tv');
      await shot(phones[1], 'timing-final-phone');
      await press();
      await tv.waitForTimeout(2600);
    }
    await press();
    await tv.waitForSelector('.rr-list .rr >> nth=3', { timeout: 10000 });
    await tv.waitForTimeout(2500);
    await shot(tv, fake ? 'timing-fake-reveal' : 'timing-final-reveal');
    if (final) {
      await shot(phones[1], 'timing-final-phone-result');
      break;
    }
    await leaderMenu(anna, 'Zug überspringen');
  }
  assert.ok(sawFake && sawFinal, 'Störuhr und Schlussrunde gesehen');
  assert.deepEqual(errors, []);
  for (const p of [tv, ...phones]) await p.context().close();
});
