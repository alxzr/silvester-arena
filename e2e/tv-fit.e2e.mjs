// Android-TV-WebViews melden je nach Gerät unterschiedliche CSS-Auflösungen (z. B. Philips UHD: 960×540 bei
// hoher Pixeldichte). Das 1920×1080-Spielfeld muss immer komplett sichtbar sein – ohne Scrollen.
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

for (const [width, height, dpr] of [[1920, 1080, 1], [960, 540, 2], [1280, 720, 1.5], [960, 540, 4], [1366, 768, 1]]) {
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
