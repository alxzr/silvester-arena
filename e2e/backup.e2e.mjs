// Sicherung des TV-Speichers über die App-Brücke (web/tv/backup.js): Der Abend übersteht einen Portwechsel.
// Die Brücke `ArenaBackup` der App wird hier im Browser nachgebildet (load/save, synchron).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPhone, watchErrors, shot } from './harness.mjs';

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

/** TV in eigenem Kontext (eigener localStorage = „anderer Port“) mit nachgebildeter Brücke. */
async function tvWithBridge(initial, errors) {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  await ctx.addInitScript((text) => {
    window.ArenaBackup = { text, saves: 0, load() { return this.text; }, save(json) { this.saves++; this.text = json; return true; } };
  }, initial);
  const tv = await ctx.newPage();
  watchErrors(tv, 'tv', errors);
  await tv.goto(`${server.base}/tv/`);
  return tv;
}

const savedKeys = (tv) => tv.evaluate(() => (window.ArenaBackup.text ? JSON.parse(window.ArenaBackup.text).keys : {}));

test('Abend und Einstellungen kommen nach einem Portwechsel aus der Sicherung zurück', async () => {
  const errors = [];
  const tv = await tvWithBridge('', errors);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  await tv.waitForSelector('.slot.filled');
  await tv.evaluate(() => localStorage.setItem('silvester-arena.customWords', '["Bleigießen"]'));
  // gedrosselt gespiegelt (alle 5 s)
  await tv.waitForFunction(() => {
    const t = window.ArenaBackup.text;
    return t && /Anna/.test(JSON.parse(t).keys['silvester-arena.room'] || '') && JSON.parse(t).keys['silvester-arena.customWords'];
  }, null, { timeout: 12000 });
  const keys = await savedKeys(tv);
  assert.ok(!('silvester-arena.perf' in keys), 'Grafik-Messwerte bleiben draußen');
  const backup = await tv.evaluate(() => window.ArenaBackup.text);
  await tv.context().close();
  await anna.context().close();

  // „Port 8081“: leerer localStorage, aber dieselbe App-Sicherung
  const tv2 = await tvWithBridge(backup, errors);
  await tv2.waitForSelector('.slot.filled');
  assert.match(await tv2.locator('.slot.filled .name').first().innerText(), /Anna/);
  assert.equal(await tv2.evaluate(() => localStorage.getItem('silvester-arena.customWords')), '["Bleigießen"]');
  assert.equal(await tv2.evaluate(() => window.ArenaBackup.saves), 0, 'eingespielt, nicht gleich wieder geschrieben');

  // bleibender Hinweis in der Lobby (MainActivity ruft das nach dem Laden auf)
  await tv2.evaluate(() => window.__arenaPortNote(8080, 8081));
  const note = tv2.locator('#port-note');
  await note.waitFor({ state: 'visible' });
  assert.match(await note.innerText(), /Port 8080 ist belegt.*Port 8081.*QR-Code.*gesichert/s);
  await shot(tv2, 'backup-port-note');
  await tv2.waitForTimeout(4500);
  assert.ok(await note.isVisible(), 'Hinweis bleibt stehen');
  assert.deepEqual(errors, []);
});

test('ohne Brücke (Browser/Dev-Server) gibt es weder Sicherung noch Hinweis', async () => {
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const tv = await ctx.newPage();
  watchErrors(tv, 'tv', errors);
  await tv.goto(`${server.base}/tv/`);
  await tv.waitForSelector('.slot');
  assert.equal(await tv.evaluate(() => localStorage.getItem('silvester-arena.backupRev')), null);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('Spielwahl per Steuerkreuz liest und schreibt den Speicher nicht; Lobby-Änderung sichert sofort', async (t) => {
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  await ctx.addInitScript(() => {
    window.ArenaBackup = { text: '', saves: 0, load() { return this.text; }, save(json) { this.saves++; this.text = json; return true; } };
    // Lesezugriffe auf den Speicher zählen (flush liest alle Schlüssel über key())
    const key = Storage.prototype.key;
    window.__keyReads = 0;
    Storage.prototype.key = function counted(i) { window.__keyReads++; return key.call(this, i); };
  });
  const tv = await ctx.newPage();
  watchErrors(tv, 'tv', errors);
  const pages = [tv];
  t.after(() => Promise.all(pages.map((p) => p.context().close().catch(() => {}))));
  await tv.goto(`${server.base}/tv/?season=off`);
  const anna = await openPhone(browser, server.base, 'Anna', errors);
  pages.push(anna);
  await tv.waitForSelector('.slot.filled');
  await tv.waitForFunction(() => window.ArenaBackup.saves > 0);
  // Fernbedienung: Menü → „Spiel wählen“
  await tv.waitForTimeout(1300);
  await tv.keyboard.press('Enter');
  await tv.waitForSelector('#remote-menu:not([hidden])');
  await tv.keyboard.press('ArrowDown');
  await tv.waitForSelector('#remote-menu .rm-btn.focus >> text=Spiel wählen');
  await tv.waitForTimeout(1300);
  await tv.keyboard.press('Enter');
  await tv.waitForSelector('.lobby.remote-pick .gp.focus');
  await tv.waitForTimeout(300);
  const before = await tv.evaluate(() => ({ reads: window.__keyReads, writes: (Storage.prototype.__arenaWrites?.() ?? 0), saves: window.ArenaBackup.saves }));
  for (let i = 0; i < 6; i++) {
    await tv.keyboard.press('ArrowRight');
    await tv.waitForTimeout(60);
  }
  const after = await tv.evaluate(() => ({ reads: window.__keyReads, writes: (Storage.prototype.__arenaWrites?.() ?? 0), saves: window.ArenaBackup.saves }));
  assert.deepEqual(after, before, 'Steuerkreuz: kein Lesen, Schreiben oder Sichern');
  // Echte Lobby-Änderung (neuer Platz) wird sofort gesichert
  const ben = await openPhone(browser, server.base, 'Ben', errors);
  pages.push(ben);
  await tv.waitForFunction(() => /Ben/.test(JSON.parse(window.ArenaBackup.text).keys['silvester-arena.room'] || ''), null, { timeout: 3000 });
  // „Beenden“ in der App: __arenaFlush sichert sofort, bevor sie den Server stoppt
  await tv.evaluate(() => localStorage.setItem('silvester-arena.customWords', '["Wunderkerze"]'));
  assert.equal(await tv.evaluate(() => window.__arenaFlush()), true);
  assert.match(await tv.evaluate(() => JSON.parse(window.ArenaBackup.text).keys['silvester-arena.customWords'] || ''), /Wunderkerze/);
  assert.deepEqual(errors, []);
});
