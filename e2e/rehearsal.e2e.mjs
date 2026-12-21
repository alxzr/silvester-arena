// Mitternacht proben: Einstellungen → „Mitternacht proben“ – Countdown und Feuerwerk als „Probe“, danach ist
// alles wie vorher (Lobby, Speicher, echte Uhr). Auch im Ganzjahres-Modus.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openTv, openPhone, openSettings } from './harness.mjs';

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

const closeAll = (pages) => () => Promise.all(pages.map((p) => p.context().close().catch(() => {})));
const arena = (tv, key) => tv.evaluate((k) => window.__arena[k], key);
// Gespeicherter Stand des TV (der Raum wird regelmäßig mit neuem Zeitstempel gesichert – der zählt nicht)
const storage = (tv) => tv.evaluate(() => Object.fromEntries(Object.keys(localStorage).sort()
  .map((k) => [k, localStorage.getItem(k).replace(/"savedAt":\d+,/, '')])));

test('Mitternacht proben: Probe-Countdown und Feuerwerk, danach unverändert zurück in die Lobby', async (t) => {
  const errors = [];
  const tv = await openTv(browser, server.base, '?debug=1&season=off', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  t.after(closeAll([tv, anna, ben]));

  const sheet = await openSettings(anna);
  const line = await sheet.locator('.set-tvclock').textContent();
  assert.match(line, /^Der Fernseher zählt bis 0:00\. Seine Uhr zeigt gerade \d{1,2}:\d\d\.$/);
  const before = await storage(tv);

  await sheet.locator('[data-a="rehearse"]').click();
  await tv.locator('#midnight:not([hidden]) .mn-probe:not([hidden])').waitFor();
  assert.equal(await arena(tv, 'rehearsal'), true);
  assert.equal(await arena(tv, 'midnight'), 'final');
  await tv.locator('#midnight-text .label', { hasText: 'Probe' }).waitFor();
  // Handys: als Probe beschriftet, nur die Spielleitung kann sie beenden
  await anna.locator('.midnight-phone .probe-tag').waitFor();
  await ben.locator('.midnight-phone .probe-tag').waitFor();
  assert.equal(await anna.locator('.probe-stop').count(), 1);
  assert.equal(await ben.locator('.probe-stop').count(), 0);
  assert.match(await anna.locator('.midnight-phone h1').textContent(), /Probe/);

  // nach 20 s: Feuerwerk – weiterhin „Probe“
  await tv.locator('#midnight.celebrate .mn-probe:not([hidden])').waitFor({ timeout: 25_000 });
  await anna.locator('.midnight-phone.happy .probe-tag').waitFor();
  await anna.click('#rocket'); // Raketen gehen auch in der Probe
  // nach weiteren 15 s: zurück in die Lobby, kein „Frohes Neues“-Halt
  await tv.locator('#midnight').waitFor({ state: 'hidden', timeout: 20_000 });
  assert.equal(await arena(tv, 'rehearsal'), false);
  assert.equal(await arena(tv, 'midnight'), false);
  assert.equal(await arena(tv, 'mode'), 'lobby');
  await anna.locator('#settings-open').waitFor();
  assert.deepEqual(await storage(tv), before, 'Probe speichert nichts');

  // Noch einmal – und mit Zurück auf der Fernbedienung abbrechen
  await (await openSettings(anna)).locator('[data-a="rehearse"]').click();
  await tv.locator('#midnight:not([hidden])').waitFor();
  await anna.locator('.probe-tag').waitFor(); // erst wenn das Handy die Probe zeigt (sonst schließt sie das nächste Blatt)
  await tv.keyboard.press('Escape');
  await tv.locator('#midnight').waitFor({ state: 'hidden' });
  // … und am Handy beenden
  await anna.locator('#settings-open').waitFor();
  await (await openSettings(anna)).locator('[data-a="rehearse"]').click();
  await anna.locator('.probe-stop').click();
  await tv.locator('#midnight').waitFor({ state: 'hidden' });
  await anna.locator('#settings-open').waitFor();
  assert.equal(await arena(tv, 'mode'), 'lobby');
  assert.deepEqual(errors, []);
});
