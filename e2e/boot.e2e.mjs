// Start-Check (tv/index.html, phone/index.html): Frist ab dem Anfordern von main.js, TV 25 s, Handy 15 s;
// „Neu laden“ erst nach 3 s antippbar (am TV dann mit Fokus); Hinweis verschwindet, sobald main.js doch noch startet.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch } from './harness.mjs';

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

for (const [kind, url, mainPath, limit] of [['tv', '/tv/', '/tv/main.js', 25_000], ['phone', '/', '/phone/main.js', 15_000]]) {
  test(`${kind}: langsames main.js – Hinweis erst nach ${limit / 1000} s, Knopf erst nach 3 s, verschwindet beim Start`, async () => {
    const ctx = await browser.newContext({ viewport: kind === 'tv' ? { width: 1920, height: 1080 } : { width: 390, height: 780 } });
    const page = await ctx.newPage();
    await page.clock.install();
    let release;
    const held = new Promise((r) => { release = r; });
    await page.route(`**${mainPath}`, async (route) => {
      await held; // hängt, bis der Test es freigibt (sehr langsame TV-Box / zähes WLAN)
      await route.fulfill({ contentType: 'text/javascript', body: 'window.__arenaBooted = true;' });
    });
    await page.goto(`${server.base}${url}`, { waitUntil: 'domcontentloaded' }); // „load“ wartet aufs hängende Modul
    await page.waitForFunction(() => !!document.querySelector('script[src$="main.js"]'));

    await page.clock.runFor(8_000); // alte Frist
    assert.equal(await page.locator('#boot-fail').count(), 0, 'nach 8 s noch kein Hinweis');
    await page.clock.runFor(limit - 8_000 - 1_000);
    assert.equal(await page.locator('#boot-fail').count(), 0, 'kurz vor der Frist noch kein Hinweis');
    await page.clock.runFor(2_000);
    await page.waitForSelector('#boot-fail');
    const text = await page.innerText('#boot-fail');
    assert.match(text, /verschwindet dieser Hinweis von selbst|dieser Hinweis verschwindet von selbst/, 'ohne Fehler: „lädt noch“');
    assert.doesNotMatch(text, /App neu starten/);
    assert.equal(await page.locator('#boot-retry').isDisabled(), true, 'Neu laden ist erst gesperrt');
    assert.notEqual(await page.evaluate(() => document.activeElement?.id), 'boot-retry', 'kein Fokus auf „Neu laden“');
    await page.keyboard.press('Enter'); // versehentliches OK
    await page.clock.runFor(3_100);
    assert.equal(await page.locator('#boot-retry').isDisabled(), false, 'nach 3 s antippbar');
    if (kind === 'tv') {
      // „lädt noch“: kein Fokus von selbst – ein OK bricht den fast fertigen Start nicht ab; erst eine Richtungstaste fokussiert
      assert.notEqual(await page.evaluate(() => document.activeElement?.id), 'boot-retry', 'TV: lädt noch → kein Fokus von selbst');
      await page.keyboard.press('Enter');
      assert.equal(await page.locator('#boot-fail').count(), 1, 'OK lädt nicht neu');
      await page.keyboard.press('ArrowDown');
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'boot-retry', 'TV: Richtungstaste → Fokus für die Fernbedienung');
    }

    release();
    await page.waitForFunction(() => window.__arenaBooted === true);
    await page.clock.runFor(600);
    await page.waitForSelector('#boot-fail', { state: 'detached' });
    await ctx.close();
  });
}

test('tv: echter Ladefehler – „Neu laden“ bekommt nach 3 s von selbst den Fokus', async (t) => {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  t.after(() => ctx.close().catch(() => {}));
  const page = await ctx.newPage();
  await page.clock.install();
  await page.route('**/tv/main.js', (route) => route.fulfill({ contentType: 'text/javascript', body: 'throw new Error("kaputt");' }));
  await page.goto(`${server.base}/tv/`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => (window.__arenaErrors || []).length > 0);
  await page.clock.runFor(26_000);
  await page.waitForSelector('#boot-fail');
  assert.match(await page.innerText('#boot-fail'), /startet nicht/);
  assert.notEqual(await page.evaluate(() => document.activeElement?.id), 'boot-retry');
  await page.clock.runFor(3_100);
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'boot-retry', 'Fehler: Fokus gleich da');
});
