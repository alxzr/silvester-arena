// Handy-Lobby: Einstellungsblatt der Spielleitung und Spielauswahl für den Party-Mix.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, shot, openSettings, setting } from './harness.mjs';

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
  await anna.click('text=☰ Menü');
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
  await anna.click('.modal button:text-is("Ben")');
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
  assert.deepEqual(await anna.locator('.mix-chip[aria-pressed="true"]').evaluateAll((els) => els.map((b) => b.dataset.id).sort()), ['estimate', 'timing']);

  // wieder anwählen klappt auch
  await anna.click('.mix-chip[data-id="golf"]');
  await tv.waitForFunction(() => !JSON.parse(localStorage.getItem('silvester-arena.mixOff')).includes('golf'));
  await anna.click('.mix-chip[data-id="golf"]');
  await tv.waitForFunction(() => JSON.parse(localStorage.getItem('silvester-arena.mixOff')).includes('golf'));

  await anna.locator('.mix-count button:text-is("7")').click();
  await anna.locator('.mix-card button', { hasText: 'Party starten' }).click();
  await tv.waitForFunction(() => window.__arena?.mixPlan);
  const plan = await tv.evaluate(() => window.__arena.mixPlan);
  assert.equal(plan.length, 7);
  assert.ok(plan.every((g) => keep.includes(g)), plan.join());
  for (let i = 1; i < plan.length; i++) assert.notEqual(plan[i], plan[i - 1]);
  assert.deepEqual(errors, []);
  for (const p of [tv, anna, ben]) await p.context().close();
});
