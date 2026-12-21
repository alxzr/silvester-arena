// Haubenalarm: zwei Handys steuern ihre Sittiche, danach das Pfeif-Finale bis zur Ergebniswertung.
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

const hold = async (phone, sel, ms) => {
  const el = phone.locator(sel);
  await el.dispatchEvent('pointerdown', { pointerId: 7, clientX: 0, clientY: 0 });
  await phone.waitForTimeout(ms);
  await el.dispatchEvent('pointerup', { pointerId: 7 });
};

test('Haubenalarm: laufen, hüpfen, Pfeif-Finale, Wertung', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=on', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await startGame(anna, 'Haubenalarm', ['60 s']);
  await tv.waitForSelector('.tiel canvas.tiel-fg', { timeout: 10000 });
  for (const p of [anna, ben]) await p.waitForSelector('.tp-j', { timeout: 10000 });
  await tv.waitForTimeout(3500); // 3 … 2 … 1 … Los!

  // Anna läuft nach rechts (Tastatur) und hüpft, Ben hüpft per Finger
  const x0 = await tv.evaluate(() => document.querySelector('.tiel-timer').textContent);
  await anna.keyboard.down('ArrowRight');
  await hold(ben, '.tp-j', 300);
  await anna.waitForTimeout(800);
  await anna.keyboard.up('ArrowRight');
  await anna.keyboard.press(' ');
  await tv.waitForTimeout(2500);
  await shot(tv, 'tiel-1-play');
  await shot(anna, 'tiel-phone-pad');
  const x1 = await tv.evaluate(() => document.querySelector('.tiel-timer').textContent);
  assert.ok(Number(x1) < Number(x0), 'Uhr läuft');

  // Spielleitung beendet das Hauptspiel vorzeitig → Pause → Finale
  await leaderMenu(anna, 'Zug überspringen');
  await tv.waitForSelector('.tiel-finale:not([hidden])', { timeout: 8000 });
  await shot(tv, 'tiel-2-finale-intro');
  // Erste Melodie: Hören, dann nachtippen (Anna richtig, Ben falsch)
  for (const p of [anna, ben]) await p.waitForSelector('.tiel-wh', { timeout: 12000 });
  await anna.waitForSelector('.tw-pad:not([disabled])', { timeout: 15000 });
  await shot(tv, 'tiel-3-finale-repeat');
  // Die Melodie kennt das Handy (damit ein Fehler sofort auffällt) – Anna tippt sie richtig nach
  const notes = (await anna.locator('.tiel-wh').getAttribute('data-melody')).split(',').map(Number);
  assert.ok(Array.isArray(notes) && notes.length === 3, `Melodie: ${JSON.stringify(notes)}`);
  for (const n of notes) await anna.locator(`.tw-pad[data-n="${n}"]`).dispatchEvent('pointerdown');
  await shot(anna, 'tiel-phone-whistle');
  await ben.waitForSelector('.tw-pad:not([disabled])');
  await ben.locator(`.tw-pad[data-n="${(notes[0] + 1) % 4}"]`).dispatchEvent('pointerdown');
  await tv.waitForSelector('.tf-row .ok', { timeout: 8000 });
  await tv.waitForSelector('.tf-row .bad');
  await shot(tv, 'tiel-4-judge');
  await anna.waitForSelector('.tiel-wh.ok');
  await ben.waitForSelector('.tiel-wh.bad');

  // Rest überspringen bis zum Ergebnis
  for (let i = 0; i < 20; i++) {
    if (await tv.locator('.results').count()) break;
    await leaderMenu(anna, 'Zug überspringen').catch(() => {});
    await tv.waitForTimeout(400);
  }
  await tv.waitForSelector('.results', { timeout: 15000 });
  const text = await tv.locator('.results').textContent();
  assert.match(text, /Körner/);
  assert.deepEqual(errors, []);
  for (const p of [tv, anna, ben]) await p.context().close();
});

test('Haubenalarm solo: Arena wählbar, Computer-Sittiche spielen mit, zählen aber nicht', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '', errors);
  const solo = await openPhone(browser, server.base, 'Solo', errors);
  await tv.waitForSelector('.slot.filled');
  await startGame(solo, 'Haubenalarm', ['60 s', 'Küche', 'Zwei']);
  await tv.waitForSelector('.tiel[data-arena="kitchen"]', { timeout: 10000 });
  assert.match(await tv.locator('.tiel .stage-head .sh-left').textContent(), /Küche/);
  assert.equal(await tv.locator('.tiel-chip.tiel-bot').count(), 2, 'zwei Computer-Sittiche in der Punkteleiste');
  await solo.waitForSelector('.tp-j', { timeout: 10000 });
  assert.match(await solo.locator('.tp-arena').textContent(), /Küche/);
  // Nicht nach fester Uhrzeit prüfen: Futter und Kurs der Computer-Sittiche sind zufällig (ohne festen
  // Startwert), und unter Last vergeht im TV weniger Spielzeit als Uhrzeit (die Logik kappt lange Bilder
  // auf 0,1 s). Nach ~9 s Spielzeit stehen beide in ~2 % der Partien noch bei 0, nach 6 s in ~15 % –
  // im vollen E2E-Lauf scheiterte der Test daran. Darum warten, bis einer frisst (spätestens Spielende).
  const botFed = () => [...document.querySelectorAll('.tiel-chip.tiel-bot b')].some((b) => Number(b.textContent) > 0);
  const fed = await tv.waitForFunction(botFed, null, { timeout: 60000, polling: 250 }).then(() => true, () => false);
  const botScores = await tv.locator('.tiel-chip.tiel-bot b').allTextContents();
  assert.ok(fed, `Computer-Sittiche fressen mit: ${botScores}`);
  await shot(tv, 'tiel-5-solo-kitchen');
  await leaderMenu(solo, 'Zug überspringen');
  await tv.waitForSelector('.tiel-finale:not([hidden])', { timeout: 8000 });
  for (let i = 0; i < 20; i++) {
    if (await tv.locator('.results').count()) break;
    await leaderMenu(solo, 'Zug überspringen').catch(() => {});
    await tv.waitForTimeout(400);
  }
  await tv.waitForSelector('.results', { timeout: 15000 });
  const text = await tv.locator('.results').textContent();
  assert.match(text, /Solo/);
  assert.doesNotMatch(text, /Pieps|Krümel/, 'Computer-Sittiche nicht in der Abendwertung');
  assert.deepEqual(errors, []);
  for (const p of [tv, solo]) await p.context().close();
});
