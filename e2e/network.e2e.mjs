// Verbindung: TV-App wird neu gestartet bzw. aktualisiert, während Handys verbunden sind.
// Erwartung: Handy zeigt „Verbindung wird wiederhergestellt“, verbindet sich selbst neu und lädt
// nach einem Versionswechsel (neuer build in /api/info) die neue Seite, ohne seinen Platz zu verlieren.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, openTv, openPhone, shot } from './harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = 20000 + Math.floor(Math.random() * 20000);
const base = `http://localhost:${port}`;

/** Dev-Server auf festem Port – jeder Start hat eine neue build-Kennung (wie eine neu installierte App). */
async function startOnPort() {
  for (let attempt = 1; ; attempt++) {
    const proc = spawn(process.execPath, ['server/dev-server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(port) }, stdio: 'pipe' });
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr += d; });
    const ok = await new Promise((resolve) => {
      const t = setTimeout(() => resolve(false), 8000);
      proc.stdout.on('data', (d) => { if (String(d).includes('TV:')) { clearTimeout(t); resolve(true); } });
      proc.once('exit', () => { clearTimeout(t); resolve(false); });
    });
    if (ok) return proc;
    proc.kill();
    // Port kann nach dem Beenden kurz noch belegt sein
    if (attempt >= 5) throw new Error(`Server startet nicht: ${stderr.slice(0, 500)}`);
    await new Promise((r) => setTimeout(r, 500));
  }
}

let browser;
let server;
before(async () => {
  browser = await launch();
  server = await startOnPort();
});
after(async () => {
  await browser?.close();
  server?.kill();
});

test('App-Neustart mit neuer Version: Handy verbindet neu und lädt die neue Seite', async () => {
  const errors = [];
  const tv = await openTv(browser, base, '', errors);
  const anna = await openPhone(browser, base, 'Anna', errors);
  await tv.waitForSelector('.slot.filled');
  await anna.evaluate(() => { window.__alteSeite = true; });

  // TV-App weg (beendet / Update wird installiert)
  server.kill();
  await new Promise((r) => server.once('exit', r));
  await anna.waitForSelector('#conn:not([hidden])', { timeout: 15000 });
  assert.match(await anna.locator('#conn').textContent(), /Verbindung/);

  // neue Version startet auf demselben Port
  server = await startOnPort();
  await anna.waitForFunction(() => !window.__alteSeite, null, { timeout: 20000 }); // neu geladen
  await anna.waitForSelector('#conn', { state: 'hidden', timeout: 15000 });
  await tv.waitForSelector('.slot.filled', { timeout: 15000 });
  assert.match(await tv.locator('.slot.filled').first().textContent(), /Anna/);
  await shot(anna, 'network-reconnected');

  // Verbindungsfehler während der Pause sind erwartet – alles andere nicht
  const unexpected = errors.filter((e) => !/WebSocket|ERR_CONNECTION_REFUSED|Failed to load resource|Failed to fetch|NetworkError/i.test(e));
  assert.deepEqual(unexpected, []);
});
