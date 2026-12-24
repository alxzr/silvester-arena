// Handy-Lobby: Einstellungsblatt der Spielleitung und Spielauswahl für den Party-Mix.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, shot, openSettings, setting, leaderMenu, singleGames, mixOptions, ceremonyDone } from './harness.mjs';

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

const pressed = (sheet, sel) => sheet.locator(sel).getAttribute('aria-pressed');
const segOn = (sheet, group) => sheet.locator(`.seg[aria-label="${group}"] button[aria-pressed="true"]`).innerText();

test('Einstellungsblatt: jede Einstellung wirkt am TV und bleibt nach TV-Neustart erhalten', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await ben.waitForSelector('.wait-card');
  assert.equal(await ben.locator('#settings-open').count(), 0, 'nur die Spielleitung sieht die Einstellungen');

  // auch über das Menü erreichbar
  await anna.click('#menu-btn');
  await anna.click('.sheet >> text=Einstellungen');
  const sheet = await openSettings(anna);
  await shot(anna, 'lobby-settings');
  assert.equal(await segOn(sheet, 'Musik'), 'Leise');

  await setting(anna, 'Musik', 'Normal');
  await tv.waitForFunction(() => window.__arena.music.levels.music === 'normal');
  await sheet.locator('.set-switch[data-k="fx"]').click();
  await tv.waitForFunction(() => window.__arena.music.levels.fx === 'off');
  await sheet.locator('.set-switch[data-k="eco"]').click();
  await tv.waitForSelector('body.eco');
  await sheet.locator('.set-switch[data-k="oled"]').click();
  await tv.waitForFunction(() => JSON.parse(localStorage.getItem('arena.display') || '{}').oled === true);
  await setting(anna, 'Silvester-Modus', 'Aus');
  await tv.waitForFunction(() => document.getElementById('brand-name').textContent === 'Party-Arena');

  // Live-Stand: das Blatt bleibt offen und zeigt, was der TV meldet
  await anna.waitForFunction(() => document.querySelector('.set-switch[data-k="oled"]').getAttribute('aria-pressed') === 'true');
  assert.equal(await pressed(sheet, '.set-switch[data-k="fx"]'), 'false');
  assert.equal(await pressed(sheet, '.set-switch[data-k="eco"]'), 'true');

  // TV neu laden → alles noch da, das Blatt auf dem Handy ebenfalls
  await tv.reload();
  await tv.waitForSelector('.slot.filled >> nth=1');
  await tv.waitForSelector('body.eco');
  assert.equal(await tv.evaluate(() => document.getElementById('brand-name').textContent), 'Party-Arena');
  assert.deepEqual(await tv.evaluate(() => window.__arena.music.levels), { music: 'normal', fx: 'off' });
  assert.equal(await tv.evaluate(() => JSON.parse(localStorage.getItem('arena.display')).oled), true);
  await anna.waitForTimeout(600);
  assert.equal(await sheet.count(), 1, 'Blatt bleibt beim Live-Update offen');
  assert.equal(await segOn(sheet, 'Musik'), 'Normal');
  assert.equal(await segOn(sheet, 'Silvester-Modus'), 'Aus');
  assert.equal(await pressed(sheet, '.set-switch[data-k="eco"]'), 'true');

  // zurückstellen (Effekte an, Ton an), dann schließen per ✕
  await sheet.locator('.set-switch[data-k="eco"]').click();
  await tv.waitForSelector('body:not(.eco)');
  await anna.click('.set-close');
  await sheet.waitFor({ state: 'detached' });
  // Nach Abgabe der Spielleitung schließt das Blatt
  await openSettings(anna);
  await anna.locator('.settings-sheet button', { hasText: 'Spielleitung abgeben' }).click();
  await anna.click('.modal .hand-to[data-name="Ben"]');
  await anna.waitForSelector('.settings-sheet', { state: 'detached' });
  await ben.waitForSelector('#settings-open');
  assert.deepEqual(errors, []);
  for (const p of [tv, anna, ben]) await p.context().close();
});

test('Party-Mix: abgewählte Spiele kommen im Plan nicht vor, mindestens zwei bleiben', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await mixOptions(anna);
  const chips = anna.locator('.mix-chip');
  await chips.first().waitFor();
  const all = await chips.evaluateAll((els) => els.map((b) => ({ id: b.dataset.id, unfit: b.classList.contains('unfit') })));
  assert.ok(all.length >= 10);
  assert.ok(all.some((g) => g.unfit), 'Spiele ab drei Spielern sind bei zweien ausgegraut');
  const keep = ['timing', 'estimate'];
  for (const g of all) {
    if (keep.includes(g.id)) continue;
    await anna.click(`.mix-chip[data-id="${g.id}"]`);
    await anna.waitForSelector(`.mix-chip[data-id="${g.id}"][aria-pressed="false"]`);
  }
  await tv.waitForFunction((n) => JSON.parse(localStorage.getItem('silvester-arena.mixOff') || '[]').length === n, all.length - 2);
  // dritte Abwahl geht nicht
  await anna.click('.mix-chip[data-id="timing"]');
  await anna.waitForSelector('.phone-toast');
  assert.equal(await anna.getAttribute('.mix-chip[data-id="timing"]', 'aria-pressed'), 'true');
  assert.match(await anna.innerText('.mix-label'), /2 von/i);
  await shot(anna, 'lobby-mix-pick');

  // Auswahl übersteht einen TV-Neustart
  await tv.reload();
  await tv.waitForSelector('.slot.filled >> nth=1');
  await anna.waitForTimeout(600);
  await mixOptions(anna);
  assert.deepEqual(await anna.locator('.mix-chip[aria-pressed="true"]').evaluateAll((els) => els.map((b) => b.dataset.id).sort()), ['estimate', 'timing']);

  // wieder anwählen klappt auch
  await anna.click('.mix-chip[data-id="golf"]');
  await tv.waitForFunction(() => !JSON.parse(localStorage.getItem('silvester-arena.mixOff')).includes('golf'));
  await anna.click('.mix-chip[data-id="golf"]');
  await tv.waitForFunction(() => JSON.parse(localStorage.getItem('silvester-arena.mixOff')).includes('golf'));

  await anna.locator('.mix-count button:text-is("7")').click();
  await anna.locator('#party-start').click();
  await tv.waitForFunction(() => window.__arena?.mixPlan);
  const plan = await tv.evaluate(() => window.__arena.mixPlan);
  assert.equal(plan.length, 7);
  assert.ok(plan.every((g) => keep.includes(g)), plan.join());
  for (let i = 1; i < plan.length; i++) assert.notEqual(plan[i], plan[i - 1]);
  assert.deepEqual(errors, []);
  for (const p of [tv, anna, ben]) await p.context().close();
});

test('Start, während ein Platz gerade getrennt ist → Rückfrage an die Spielleitung (Review F, 3)', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const tom = await openPhone(browser, server.base, 'Tom', errors);
  await tv.waitForSelector('.slot.filled >> nth=1');
  await tom.context().close(); // Handy gesperrt / WhatsApp
  await tv.waitForFunction(() => window.__arena.players.some((p) => p.name === 'Tom' && !p.connected), null, { timeout: 15_000 });
  await singleGames(anna);
  const card = anna.locator('.catalog .game-card', { hasText: 'Schätzeisen' });
  await card.locator('.head').click();
  await anna.click('#party-start');
  await anna.waitForSelector('.modal >> text=Bei Tom ist die Verbindung weg – trotzdem starten?');
  await shot(anna, 'lobby-start-away');
  await anna.click('.modal-buttons >> text=Abbrechen');
  await anna.waitForTimeout(300);
  assert.equal(await tv.evaluate(() => window.__arena.mode), 'lobby');
  await anna.click('#party-start');
  await anna.click('.modal-buttons >> text=Trotzdem starten');
  await tv.waitForFunction(() => window.__arena.mode === 'game');
  assert.deepEqual(errors, []);
  for (const p of [tv, anna]) await p.context().close();
});

test('Ruhmeshalle am TV: OK schließt sie, ohne verbundene Handys schließt sie von selbst (Review F, 8)', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  await tv.waitForSelector('.slot.filled');
  await anna.click('#fame-open');
  await tv.waitForSelector('.fame');
  await tv.keyboard.press('Enter');
  await tv.waitForSelector('.fame', { state: 'detached' });
  await anna.waitForSelector('#fame-open:has-text("Ruhmeshalle")');
  await anna.click('#fame-open');
  await tv.waitForSelector('.fame');
  await anna.context().close(); // Spielleitung sperrt das Handy
  await tv.waitForSelector('.fame', { state: 'detached', timeout: 20_000 });
  await tv.waitForSelector('.lobby');
  assert.deepEqual(errors, []);
  await tv.context().close();
});

test('Ton am TV aus: 🔇 sichtbar, im Einstellungsblatt, Doppeltipp ändert nichts, nach Neustart wieder an (Review F, 6)', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  await tv.waitForSelector('.slot.filled');
  await anna.goto(`${server.base}/?debug=1`); // Test-Haken; meldet sich mit gespeichertem Namen wieder an
  await anna.waitForFunction(() => window.__phone?.view === 'lobby');
  assert.equal(await tv.isHidden('#mute-mark'), true);
  await leaderMenu(anna, 'Ton am TV aus');
  await tv.waitForSelector('#mute-mark:not([hidden])');
  // nachgeschickter gleicher Wunsch schaltet nicht zurück
  await anna.evaluate(() => window.__phone.send({ type: 'mute', on: true }));
  await tv.waitForTimeout(300);
  assert.equal(await tv.isVisible('#mute-mark'), true);
  const sheet = await openSettings(anna);
  await sheet.locator('.set-muted:not([hidden])').waitFor();
  await shot(anna, 'lobby-settings-muted');
  await shot(tv, 'lobby-muted');
  await sheet.locator('.set-muted').click();
  await tv.waitForSelector('#mute-mark[hidden]', { state: 'attached' });
  await sheet.locator('.set-muted[hidden]').waitFor({ state: 'attached' });
  await anna.click('.set-close');
  // wieder aus, dann TV neu starten → Ton ist wieder an
  await leaderMenu(anna, 'Ton am TV aus');
  await tv.waitForSelector('#mute-mark:not([hidden])');
  await tv.reload();
  await tv.waitForSelector('.slot.filled');
  assert.equal(await tv.isHidden('#mute-mark'), true);
  assert.deepEqual(errors, []);
  for (const p of [tv, anna]) await p.context().close();
});

test('Abendwertung zurücksetzen: Regelkarten gibt es wieder (Review F, 5)', async () => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  await tv.waitForSelector('.slot.filled');
  const start = async () => {
    await singleGames(anna);
    const card = anna.locator('.catalog .game-card', { hasText: 'Zeitgefühl' });
    if (await card.locator('.head').getAttribute('aria-expanded') !== 'true') await card.locator('.head').click();
    await anna.click('#party-start');
    await tv.waitForFunction(() => window.__arena.mode === 'game');
  };
  await start();
  assert.equal(await tv.evaluate(() => window.__arena.intro), true, 'erstes Mal: Regelkarte');
  await anna.click('.rules-phone #go');
  await tv.waitForFunction(() => !window.__arena.intro);
  await tv.waitForTimeout(700);
  assert.ok(await tv.evaluate(() => window.__arena.finishGame()));
  await ceremonyDone(tv);
  await anna.click('#next'); // „Weiter“ – nicht der Scroll-Hinweis „Weiter unten“
  await tv.waitForFunction(() => window.__arena.mode === 'lobby');
  const sheet = await openSettings(anna);
  await sheet.locator('button', { hasText: 'Abendwertung zurücksetzen' }).click();
  await anna.click('.modal-buttons >> text=Zurücksetzen');
  await tv.waitForFunction(() => !localStorage.getItem('silvester-arena.rules'));
  await anna.click('.set-close');
  await start();
  assert.equal(await tv.evaluate(() => window.__arena.intro), true, 'nach dem Zurücksetzen wieder mit Regelkarte');
  assert.deepEqual(errors, []);
  for (const p of [tv, anna]) await p.context().close();
});
