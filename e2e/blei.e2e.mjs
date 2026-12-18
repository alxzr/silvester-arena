// Bleigießen: drei Handys deuten eine Figur, stimmen ab, der TV löst mit Autor:innen auf.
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

test('Bleigießen: deuten, abstimmen (nicht für sich selbst), Auflösung', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=off', errors);
  const phones = [
    await openPhone(browser, server.base, 'Anna', errors),
    await openPhone(browser, server.base, 'Ben', errors),
    await openPhone(browser, server.base, 'Cleo', errors),
  ];
  await tv.waitForSelector('.slot.filled >> nth=2');
  await startGame(phones[0], 'Bleigießen');
  await tv.waitForSelector('.blei-pour', { timeout: 10000 });
  await tv.waitForTimeout(1700);
  await shot(tv, 'blei-1-pour');
  const texts = ['Ein Dackel auf Diät – weniger Chips im neuen Jahr', 'Ein Hirsch mit Hexenschuss – endlich Yoga', 'Eine Gans mit Sonnenbrille – Urlaub!'];
  for (const [i, p] of phones.entries()) {
    await p.waitForSelector('.blei-phone textarea', { timeout: 10000 });
    await p.fill('.blei-phone textarea', texts[i]);
  }
  await tv.waitForSelector('.blei-write');
  await shot(tv, 'blei-2-write');
  await shot(phones[1], 'blei-phone-write');
  for (const p of phones) await p.click('.blei-phone #s');
  // Abstimmung: jeder sieht 3 Optionen (4 minus die eigene)
  for (const p of phones) await p.waitForSelector('.kit-choice', { timeout: 10000 });
  await tv.waitForSelector('.blei-vote');
  await shot(tv, 'blei-3-vote');
  await shot(phones[0], 'blei-phone-vote');
  for (const [i, p] of phones.entries()) {
    const labels = await p.locator('.kit-choice').allTextContents();
    assert.equal(labels.length, 3, `${i}: ${labels}`);
    assert.ok(!labels.some((l) => l.includes(texts[i])), 'eigene Deutung nicht wählbar');
  }
  // Anna und Ben stimmen für Cleos Gans, Cleo für den Dackel
  await phones[0].click(`.kit-choice:has-text("Gans")`);
  await phones[1].click(`.kit-choice:has-text("Gans")`);
  await phones[2].click(`.kit-choice:has-text("Dackel")`);
  await tv.waitForSelector('.blei-res.top', { timeout: 10000 });
  await tv.waitForTimeout(3500);
  await shot(tv, 'blei-4-reveal');
  const top = await tv.locator('.blei-res.top').textContent();
  assert.ok(top.includes('Gans') && top.includes('Cleo'), top);
  await phones[2].waitForSelector('text=Stimmen', { timeout: 8000 });
  await shot(phones[2], 'blei-phone-result');
  assert.deepEqual(errors, []);
  for (const p of [tv, ...phones]) await p.context().close();
});

test('Bleigießen: nicht abgeschickter Entwurf zählt beim Überspringen', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?season=off', errors);
  const dora = await openPhone(browser, server.base, 'Dora', errors);
  const emil = await openPhone(browser, server.base, 'Emil', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await startGame(dora, 'Bleigießen');
  for (const p of [dora, emil]) await p.waitForSelector('.blei-phone textarea', { timeout: 10000 });
  await dora.fill('.blei-phone textarea', 'Ein Seepferdchen – Schwimmkurs!');
  await dora.click('.blei-phone #s');
  await emil.fill('.blei-phone textarea', 'Ein Kaktus mit Hut – Karriere');
  await emil.waitForTimeout(1000); // Entwurf geht nach 600 ms raus
  await leaderMenu(dora, 'Zug überspringen');
  await dora.waitForSelector('.kit-choice', { timeout: 10000 });
  const labels = await dora.locator('.kit-choice').allTextContents();
  assert.ok(labels.some((l) => l.includes('Kaktus')), labels.join(' | '));
  assert.deepEqual(errors, []);
  for (const p of [tv, dora, emil]) await p.context().close();
});
