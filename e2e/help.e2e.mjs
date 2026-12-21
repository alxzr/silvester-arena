// Regeln nachlesen: Regelkarte mit Restzeit, „?“ am Handy (Spiel läuft weiter), „Regeln am TV zeigen“ der Spielleitung.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, shot, singleGames } from './harness.mjs';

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

test('Regelkarte zeigt die Restzeit; „?“ zeigt die Regeln am Handy, ohne das Spiel anzuhalten', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Maximilianus', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await singleGames(anna);
  const card = anna.locator('.game-card', { hasText: 'Schätzeisen' });
  await card.locator('.head').click();
  await anna.click('#party-start');
  await tv.waitForSelector('.rules-card .rules-left');
  const first = Number(await tv.locator('.rules-left').innerText());
  assert.ok(first >= 28 && first <= 30, `Restzeit ${first}`);
  await tv.waitForFunction((n) => Number(document.querySelector('.rules-left')?.textContent) < n, first, { timeout: 4000 });
  assert.equal(await ben.locator('#help-btn').count(), 0, 'auf der Regelkarte selbst kein „?“');
  await anna.click('.rules-phone #go');
  await tv.waitForFunction(() => window.__arena.game === 'estimate' && !window.__arena.intro);

  await ben.waitForSelector('#help-btn');
  // Angefangene Antwort: das Hilfeblatt darf sie weder abschicken noch verändern
  await ben.waitForSelector('.kit-n .kit-keys');
  await ben.click('.kit-keys .key >> text="4"');
  await ben.click('.kit-keys .key >> text="2"');
  assert.equal(await ben.locator('.kit-n .num').innerText(), '42');
  await ben.click('#help-btn');
  await ben.waitForSelector('.rules-sheet li');
  assert.match(await ben.locator('.rules-sheet h2').innerText(), /Schätzeisen/);
  assert.deepEqual(await tv.evaluate(() => window.__arena.pause), [], 'Spiel läuft weiter');
  // Gegliedert: oben das Ziel, dann So geht’s, Punkte, Sonderfälle – zu zweit ohne Nachzügler-Bremse (erst ab drei)
  assert.equal(await ben.locator('.rules-sheet .howto-goal').count(), 1);
  assert.deepEqual(await ben.locator('.rules-sheet .howto-sec h3').allInnerTexts(), ['So geht’s', 'Punkte', 'Sonderfälle'].map((s) => s.toUpperCase()));
  const sheet = await ben.locator('.rules-sheet').innerText();
  assert.match(sheet, /2 extra/);
  assert.doesNotMatch(sheet, /höchstens 20 Sekunden|Rekord/);
  await shot(ben, 'help-1-rules-sheet');
  await ben.setViewportSize({ width: 360, height: 640 });
  await shot(ben, 'help-1-rules-sheet-360');
  // Schließen mit einem Tipp genau über der Zifferntaste „9“: kein Tastendruck, die Antwort bleibt 42
  const nine = await ben.locator('.kit-keys .key >> text="9"').boundingBox();
  await ben.mouse.click(nine.x + nine.width / 2, nine.y + nine.height / 2);
  await ben.waitForSelector('.rules-sheet', { state: 'detached' });
  assert.equal(await ben.locator('.kit-n .num').innerText(), '42', 'Antwort unverändert');
  assert.equal(await ben.locator('.kit-n .kit-send').isEnabled(), true, 'noch nicht abgeschickt');
  await ben.click('#help-btn');
  await ben.waitForSelector('.rules-sheet li');
  await ben.click('.rules-sheet'); // Tipp aufs Blatt selbst schließt es ebenso
  await ben.waitForSelector('.rules-sheet', { state: 'detached' });
  assert.equal(await ben.locator('.kit-n .num').innerText(), '42');
  assert.deepEqual(errors, []);
  for (const p of [tv, anna, ben]) await p.context().close();
});

test('Spielleitung zeigt die Regeln am TV: Spiel pausiert, „Weiter“ blendet sie aus', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await singleGames(anna);
  const card = anna.locator('.catalog .game-card', { hasText: 'Emoji-Orakel' });
  await card.locator('.head').click();
  await anna.click('#party-start');
  await anna.click('.rules-phone #go');
  await tv.waitForFunction(() => window.__arena.game && !window.__arena.intro);
  await tv.waitForTimeout(700);
  await anna.click('#menu-btn');
  await anna.click('.sheet >> text=Regeln am TV zeigen');
  await tv.waitForSelector('.rules-card.again li >> nth=1');
  assert.deepEqual(await tv.evaluate(() => window.__arena.pause), ['rules']);
  assert.equal(await tv.locator('#pause').isHidden(), true, 'kein Pausenschild über der Regelkarte');
  await ben.waitForSelector('#pausebar >> text=Regeln am Fernseher');
  await tv.waitForTimeout(900);
  await shot(tv, 'help-2-rules-tv');
  await shot(anna, 'help-2-rules-leader');
  await anna.click('#pausebar button:text-is("Weiter")');
  await tv.waitForSelector('.rules-card', { state: 'detached' });
  assert.deepEqual(await tv.evaluate(() => window.__arena.pause), []);
  await ben.waitForSelector('#pausebar', { state: 'detached' });
  // nochmal – diesmal OK auf der Fernbedienung
  await tv.waitForTimeout(1300);
  await anna.click('#menu-btn');
  await anna.click('.sheet >> text=Regeln am TV zeigen');
  await tv.waitForSelector('.rules-card.again');
  await tv.keyboard.press('Enter');
  await tv.waitForSelector('.rules-card', { state: 'detached' });
  assert.deepEqual(errors, []);
  for (const p of [tv, anna, ben]) await p.context().close();
});
