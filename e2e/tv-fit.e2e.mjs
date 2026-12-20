// Android-TV-WebViews melden je nach Gerät unterschiedliche CSS-Auflösungen (z. B. Philips UHD: 960×540 bei
// hoher Pixeldichte). Das 1920×1080-Spielfeld muss immer komplett sichtbar sein – ohne Scrollen.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPhone, startGame } from './harness.mjs';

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

// 3840×2160 @1: WebView rastert in 4K (UI des TV in 2160p) – die Seite muss trotzdem ganz passen
for (const [width, height, dpr] of [[1920, 1080, 1], [960, 540, 2], [1280, 720, 1.5], [960, 540, 4], [1366, 768, 1], [3840, 2160, 1]]) {
  test(`TV passt ganz auf den Bildschirm: ${width}×${height} @${dpr}x`, async () => {
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr, isMobile: dpr > 1 });
    const tv = await ctx.newPage();
    await tv.goto(`${server.base}/tv/?season=off`);
    await tv.waitForSelector('#app');
    await tv.waitForTimeout(300);
    const r = await tv.evaluate(() => {
      const b = document.getElementById('app').getBoundingClientRect();
      const d = document.documentElement;
      return { iw: innerWidth, ih: innerHeight, sw: d.scrollWidth, sh: d.scrollHeight, l: b.left, t: b.top, r: b.right, b: b.bottom };
    });
    await ctx.close();
    assert.equal(r.iw, width, 'Seite darf nicht breiter als der Bildschirm werden');
    assert.ok(r.sw <= width && r.sh <= height, `kein Scrollen: ${JSON.stringify(r)}`);
    assert.ok(r.l >= -0.5 && r.t >= -0.5 && r.r <= width + 0.5 && r.b <= height + 0.5, `Spielfeld komplett sichtbar: ${JSON.stringify(r)}`);
    assert.ok(Math.abs(r.r - r.l - width) < 1 || Math.abs(r.b - r.t - height) < 1, `Spielfeld füllt eine Achse: ${JSON.stringify(r)}`);
  });
}

// Action-Spiel auf 4K-Raster bzw. Philips-WebView: Spielfläche ganz sichtbar, Canvas (ganze Bühne 1920×992) nie feiner als 1920 breit
// (bei 4K skaliert der Compositor hoch), bei kleinerem Raster an die Anzeige gekoppelt.
for (const [width, height, dpr, expectW] of [[3840, 2160, 1, 1920], [960, 540, 2, 1920], [1280, 720, 1, 1280]]) {
  test(`Haubenalarm-Canvas passt und ist an die Anzeige gekoppelt: ${width}×${height} @${dpr}x`, async () => {
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr, isMobile: dpr > 1 });
    const tv = await ctx.newPage();
    await tv.goto(`${server.base}/tv/?season=off`);
    const anna = await openPhone(browser, server.base, 'Anna');
    await tv.waitForSelector('.slot.filled');
    await startGame(anna, 'Haubenalarm', ['60 s']);
    await tv.waitForSelector('.tiel canvas.tiel-fg', { timeout: 15000 });
    await tv.waitForTimeout(600);
    const r = await tv.evaluate(() => {
      const c = document.querySelector('.tiel-fg');
      const b = c.getBoundingClientRect();
      return { cw: c.width, ch: c.height, bg: document.querySelector('.tiel-bg').width, l: b.left, t: b.top, r: b.right, b: b.bottom, iw: innerWidth, ih: innerHeight };
    });
    await anna.context().close();
    await ctx.close();
    assert.equal(r.cw, expectW, `interne Breite ${r.cw}`);
    assert.equal(r.ch, Math.round((expectW * 992) / 1920)); // Bühne unter der Kopfleiste: 1080 − 88
    assert.equal(r.bg, expectW, 'statische Kulisse in derselben Auflösung');
    assert.ok(r.l >= -0.5 && r.t >= -0.5 && r.r <= r.iw + 0.5 && r.b <= r.ih + 0.5, `Canvas komplett sichtbar: ${JSON.stringify(r)}`);
    // kein „nur ein Viertel sichtbar“: die Spielfläche füllt die Bühnenbreite
    assert.ok(Math.abs(r.r - r.l - width) < 1, `Canvas füllt die Breite: ${JSON.stringify(r)}`);
  });
}
