// Rundenspiele über das gemeinsame Gerüst.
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

async function typeNumber(p, digits) {
  await p.waitForSelector('.kit-keys');
  for (const d of digits) await p.click(`.kit-keys button:text-is("${d}")`);
  await p.click('.kit-send');
}

test('Schätzeisen: zwei Runden mit Antworten, Überspringen, Ergebnis', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await startGame(anna, 'Schätzeisen', ['5']);
  await tv.waitForSelector('.rounds-intro');
  await typeNumber(anna, '1234');
  await shot(anna, 'estimate-phone-wait');
  await tv.waitForSelector('.rs-player.done');
  await shot(tv, 'estimate-1-question');
  // Eingabe überlebt eine Sync-Welle (hier: Spielleitung schaltet den Ton um → syncAll)
  await ben.click('.kit-keys button:text-is("9")');
  await anna.click('text=☰ Menü');
  await anna.click('.sheet >> text=Ton am TV');
  await ben.waitForTimeout(400);
  assert.equal(await ben.locator('.kit-display .num').textContent(), '9');
  await typeNumber(ben, '9');
  await tv.waitForSelector('.rounds-reveal .answer', { timeout: 5000 });
  await anna.waitForSelector('text=Punkte');
  await shot(tv, 'estimate-2-reveal');
  await shot(anna, 'estimate-phone-result');
  // Spielleitung überspringt die restlichen Fragen
  for (let i = 0; i < 20; i++) {
    if (await tv.locator('.results, .result-screen, h1:has-text("Ergebnis")').count()) break;
    await anna.click('text=☰ Menü');
    const skip = anna.locator('.sheet >> text=/^⏭️ (Zug überspringen|Überspringen)$/');
    if (await skip.count()) await skip.click();
    else { await anna.click('.sheet >> text=Schließen'); break; }
    await tv.waitForTimeout(750); // Überspringen hat eine Doppeltipp-Sperre
  }
  await tv.waitForFunction(() => !document.querySelector('.rounds'), null, { timeout: 15000 });
  await shot(tv, 'estimate-3-end');
  assert.deepEqual(errors, []);
});
