// Spielleitung übernehmen und abgeben: Gast fragt, Leitung antwortet nicht → Leitung geht über;
// Vertretung behält die Leitung; Abgeben über das Menü auch mitten im Spiel.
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

const leaders = (tv) => tv.evaluate(() => window.__arena.players.filter((p) => p.leader).map((p) => p.name));

test('Leitung verbunden, antwortet aber nicht → Gast übernimmt nach 15 s; „Behalten“ lehnt ab', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  const cem = await openPhone(browser, server.base, 'Maximilianus', errors);
  await tv.waitForSelector('.slot.filled >> nth=2');
  await ben.waitForSelector('.wait-card');

  // Ben fragt – Anna bekommt die Rückfrage, tippt aber nichts
  await ben.click('.ask-lead');
  await ben.waitForSelector('.phone-toast >> text=/Anna wird gefragt/');
  await anna.waitForSelector('.ask-sheet');
  assert.match(await anna.locator('.ask-sheet h2').innerText(), /Ben möchte die Spielleitung übernehmen/);
  await shot(anna, 'leader-1-ask');
  // ein zweiter Gast kann nicht gleichzeitig fragen
  await cem.click('.ask-lead');
  await cem.waitForSelector('.phone-toast >> text=/Ben fragt gerade schon/');
  assert.deepEqual(await leaders(tv), ['Anna']);

  await ben.waitForSelector('#me .badge', { timeout: 20000 });
  await anna.waitForSelector('.ask-sheet', { state: 'detached' });
  await anna.waitForSelector('#me .badge', { state: 'detached' });
  assert.deepEqual(await leaders(tv), ['Ben']);
  await tv.waitForSelector('#toast.show >> text=/Ben hat jetzt die Spielleitung/');
  await ben.waitForSelector('.mix-card');

  // Maximilianus fragt, Ben behält
  await cem.click('.ask-lead');
  await ben.waitForSelector('.ask-sheet');
  await shot(ben, 'leader-2-ask-ben');
  await ben.click('.ask-sheet button:text-is("Behalten")');
  await ben.waitForSelector('.ask-sheet', { state: 'detached' });
  await cem.waitForSelector('.phone-toast >> text=/Ben behält die Spielleitung/');
  assert.deepEqual(await leaders(tv), ['Ben']);

  // … und gibt beim nächsten Mal ab
  await cem.waitForTimeout(500);
  await cem.click('.ask-lead');
  await ben.click('.ask-sheet button:text-is("Abgeben")');
  await cem.waitForSelector('#me .badge');
  assert.deepEqual(await leaders(tv), ['Maximilianus']);
  assert.deepEqual(errors, []);
  for (const p of [tv, anna, ben, cem]) await p.context().close();
});

test('Getrennte Leitung: Gast übernimmt sofort; Vertretung kann die Leitung behalten', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await anna.context().close();
  await tv.waitForSelector('.slot.offline', { timeout: 20000 });
  await ben.waitForSelector('#me .badge'); // Vertretung
  await ben.click('#menu-btn');
  await shot(ben, 'leader-3-standin-menu');
  await ben.click('.sheet >> text=Leitung behalten');
  await tv.waitForSelector('#toast.show >> text=/Ben behält die Spielleitung/');
  const anna2 = await openPhone(browser, server.base, 'Anna', errors);
  await anna2.waitForSelector('.wait-card');
  await anna2.waitForTimeout(600);
  assert.deepEqual(await leaders(tv), ['Ben'], 'Leitung springt nicht zurück');
  assert.equal(await anna2.locator('#me .badge').count(), 0);

  // Ben verschwindet → Anna vertritt; Cem fragt und bekommt die Leitung sofort (feste Leitung ist weg)
  const cem = await openPhone(browser, server.base, 'Cem', errors);
  await tv.waitForSelector('.slot.filled >> nth=2');
  await ben.context().close();
  await anna2.waitForSelector('#me .badge', { timeout: 20000 });
  await cem.click('.ask-lead');
  await cem.waitForSelector('#me .badge');
  assert.deepEqual(await leaders(tv), ['Cem']);
  assert.deepEqual(errors, []);
  for (const p of [tv, anna2, cem]) await p.context().close();
});

test('Spielleitung abgeben über das Menü – auch mitten im Spiel und auf dem Ergebnis', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await startGame(anna, 'Schätzeisen');
  await tv.waitForFunction(() => window.__arena.game === 'estimate' && !window.__arena.intro);
  await anna.click('#menu-btn');
  await anna.click('.sheet >> text=Pause');
  await tv.waitForFunction(() => window.__arena.pause.includes('leader'));
  await anna.click('#menu-btn');
  await anna.click('.sheet >> text=Spielleitung abgeben');
  await anna.click('.modal .hand-to[data-name="Ben"]');
  await ben.waitForSelector('#me .badge');
  await anna.waitForSelector('#menu-btn', { state: 'detached' });
  // Ben hat jetzt „Weiter“ in der Pause
  await ben.click('#pausebar button:text-is("Weiter")');
  await tv.waitForFunction(() => !window.__arena.pause.length);
  await tv.evaluate(() => window.__arena.finishGame());
  await ben.waitForSelector('.result-phone');
  await anna.waitForSelector('.result-phone .ask-lead');
  await ben.click('#menu-btn');
  await ben.click('.sheet >> text=Spielleitung abgeben');
  await ben.click('.modal .hand-to[data-name="Anna"]');
  await anna.waitForSelector('#me .badge');
  assert.deepEqual(await leaders(tv), ['Anna']);
  assert.deepEqual(errors, []);
  for (const p of [tv, anna, ben]) await p.context().close();
});

test('Leitung setzt aus → Bitte ist nur Vertretung (Text sagt es); verlässt die Leitung den Abend, leitet die Vertretung weiter', async (t) => {
  const errors = [];
  const pages = [];
  t.after(() => Promise.all(pages.map((p) => p.context().close().catch(() => {}))));
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  pages.push(tv);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  pages.push(anna);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  pages.push(ben);
  const cem = await openPhone(browser, server.base, 'Cem', errors);
  pages.push(cem);
  await tv.waitForSelector('.slot.filled >> nth=2');
  // Anwesende Leitung: wird gefragt
  await cem.waitForSelector('.ask-lead >> text=/Anna wird kurz gefragt/');
  // Anna setzt aus → Ben vertritt automatisch; Cems Zeile sagt, dass niemand gefragt wird
  await anna.click('#menu-btn');
  await anna.click('.sheet >> text=Ich setze aus');
  await anna.waitForSelector('.away-page');
  await ben.waitForSelector('#me .badge');
  await cem.waitForSelector('.ask-lead >> text=/Anna setzt aus – du vertrittst sofort/');
  assert.doesNotMatch(await cem.innerText('.ask-lead'), /gefragt/);
  await cem.click('.ask-lead');
  await cem.waitForSelector('.phone-toast >> text=/Du vertrittst die Spielleitung, solange Anna aussetzt/');
  await ben.waitForSelector('.phone-toast >> text=/Cem vertritt jetzt die Spielleitung/');
  await ben.waitForSelector('#me .badge', { state: 'detached' });
  assert.deepEqual(await leaders(tv), ['Cem']);
  // Anna verlässt den Abend von ihrer Aussetz-Karte → Cem leitet fest weiter (nicht Ben als erster Platz)
  await anna.click('#leave-room');
  await anna.click('.modal button:text-is("Verlassen")');
  await anna.waitForSelector('#name');
  await tv.waitForFunction(() => !window.__arena.players.some((p) => p.name === 'Anna'));
  assert.deepEqual(await leaders(tv), ['Cem']);
  await cem.waitForTimeout(400);
  assert.equal(await cem.locator('#me .badge').count(), 1);
  assert.deepEqual(errors, []);
});
