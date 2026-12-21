// Zurück-Taste/-Geste am Handy: schließt das oberste Blatt statt die Seite zu verlassen; ✕ räumt den Verlaufseintrag ab;
// verschachtelte Blätter; Neuladen mit offenem Blatt. Platz und Leitung bleiben dabei unverändert.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, singleGames } from './harness.mjs';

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

const seats = (tv) => tv.evaluate(() => window.__arena.players.map((p) => `${p.id}:${p.name}:${p.leader ? 'L' : ''}:${p.online === false ? 'off' : 'on'}`).join(','));
const depth = (p) => p.evaluate(() => (history.state && history.state.saSheet) || 0);
/** Verlauf ist abgeglichen (Abgleich läuft im nächsten Takt bzw. nach dem eigenen popstate). */
const settled = (p, n) => p.waitForFunction((n) => ((history.state && history.state.saSheet) || 0) === n, n);
const back = async (p) => {
  await p.goBack({ waitUntil: 'commit', timeout: 3000 }).catch(() => null);
  await p.waitForTimeout(150);
};

test('Zurück schließt Blätter (auch verschachtelt), ✕ hinterlässt keinen toten Schritt, Neuladen mit offenem Blatt', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await anna.waitForSelector('#settings-open');
  const url = anna.url();
  const before0 = await seats(tv);

  // Einstellungen → Zurück: Blatt zu, Seite und Platz bleiben
  await anna.click('#settings-open');
  await anna.waitForSelector('.settings-sheet');
  await settled(anna, 1);
  await back(anna);
  await anna.waitForSelector('.settings-sheet', { state: 'detached' });
  assert.equal(anna.url(), url);
  await anna.waitForSelector('#me .badge');
  assert.equal(await depth(anna), 0);

  // Verschachtelt: Einstellungen → Rückfrage „zurücksetzen?“ → Zurück schließt nur die Rückfrage, dann das Blatt
  await anna.click('#settings-open');
  await anna.click('.settings-sheet [data-a="reset"]');
  await anna.waitForSelector('.modal-back:not(.sheet-back) .modal');
  await settled(anna, 2);
  await back(anna);
  await anna.waitForSelector('.modal-back:not(.sheet-back)', { state: 'detached' });
  assert.equal(await anna.locator('.settings-sheet').count(), 1, 'Einstellungen bleiben offen');
  await settled(anna, 1);
  // Einstellungen → „Spielleitung abgeben“ (Menü im Blatt) → Zurück → Menü zu, Blatt offen → Zurück → alles zu
  await anna.click('.settings-sheet [data-a="leader"]');
  await anna.waitForSelector('.menu-sheet .hand-to');
  await settled(anna, 2);
  await back(anna);
  await anna.waitForSelector('.menu-sheet', { state: 'detached' });
  assert.equal(await anna.locator('.settings-sheet').count(), 1);
  await back(anna);
  await anna.waitForSelector('.settings-sheet', { state: 'detached' });
  assert.equal(anna.url(), url);
  assert.equal(await depth(anna), 0);

  // Menü → Einstellungen (ein Blatt ersetzt das andere): ein Zurück reicht, kein Eintrag bleibt übrig
  await anna.click('#menu-btn');
  await anna.click('.menu-sheet .tile:has-text("Einstellungen")');
  await anna.waitForSelector('.settings-sheet');
  await settled(anna, 1);
  await back(anna);
  await anna.waitForSelector('.settings-sheet', { state: 'detached' });
  assert.equal(anna.url(), url);
  assert.equal(await depth(anna), 0);

  // Neuladen mit offenem Blatt: Seite kommt ohne Blatt wieder, Platz und Leitung bleiben; Zurück schließt neue Blätter
  await anna.click('#settings-open');
  await settled(anna, 1);
  await anna.reload();
  await anna.waitForSelector('#settings-open');
  assert.equal(await anna.locator('.settings-sheet').count(), 0);
  assert.equal(anna.url(), url, 'URL/Query unverändert');
  await anna.click('#settings-open');
  await anna.waitForSelector('.settings-sheet');
  await back(anna);
  await anna.waitForSelector('.settings-sheet', { state: 'detached' });
  assert.equal(anna.url(), url);
  await anna.waitForSelector('#me .badge');
  await tv.waitForFunction((s) => window.__arena.players.map((p) => `${p.id}:${p.name}:${p.leader ? 'L' : ''}:${p.online === false ? 'off' : 'on'}`).join(',') === s, before0);

  // Gast: eigenes Menü per ✕ schließen → danach verhält sich Zurück wie ohne Blatt (verlässt die Seite sofort)
  await ben.click('#self-btn');
  await ben.waitForSelector('.menu-sheet');
  await settled(ben, 1);
  await ben.click('.menu-sheet .sheet-close');
  await ben.waitForSelector('.menu-sheet', { state: 'detached' });
  await settled(ben, 0);
  // daneben tippen räumt ebenso ab
  await ben.click('#self-btn');
  await settled(ben, 1);
  await ben.mouse.click(195, 40);
  await ben.waitForSelector('.menu-sheet', { state: 'detached' });
  await settled(ben, 0);
  await back(ben);
  assert.notEqual(ben.url(), url, 'ein Zurück verlässt die Seite – kein toter Schritt');

  assert.deepEqual(errors, []);
  for (const p of [tv, anna, ben]) await p.context().close();
});

test('„?“-Regelblatt im Spiel: Zurück schließt es, das Spiel läuft weiter', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await singleGames(anna);
  await anna.locator('.game-card', { hasText: 'Schätzeisen' }).locator('.head').click();
  await anna.click('#party-start');
  await anna.click('.rules-phone #go');
  await tv.waitForFunction(() => window.__arena.game === 'estimate' && !window.__arena.intro);
  const url = ben.url();
  await ben.click('#help-btn');
  await ben.waitForSelector('.rules-sheet li');
  await settled(ben, 1);
  await back(ben);
  await ben.waitForSelector('.rules-sheet', { state: 'detached' });
  assert.equal(ben.url(), url);
  assert.equal(await tv.evaluate(() => window.__arena.game), 'estimate');
  assert.equal(await depth(ben), 0);
  assert.deepEqual(errors, []);
  for (const p of [tv, anna, ben]) await p.context().close();
});

test('Rückfrage „möchte die Spielleitung übernehmen“: Zurück verlässt die Seite nicht und lässt die Frage stehen', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await ben.waitForSelector('.wait-card');
  const url = anna.url();
  await ben.click('.ask-lead');
  await anna.waitForSelector('.ask-sheet');
  await settled(anna, 1);
  await back(anna);
  await settled(anna, 1); // Eintrag neu angelegt – das nächste Zurück wird wieder abgefangen
  assert.equal(anna.url(), url);
  assert.equal(await anna.locator('.ask-sheet').count(), 1);
  await anna.click('.ask-sheet button:text-is("Behalten")');
  await anna.waitForSelector('.ask-sheet', { state: 'detached' });
  await settled(anna, 0);
  assert.deepEqual(errors, []);
  for (const p of [tv, anna, ben]) await p.context().close();
});
