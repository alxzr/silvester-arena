// Pixelvergleich: Die Leistungs-Optimierungen der Action-Grafik dürfen das Aussehen auf höchster Stufe
// nicht sichtbar verändern. Referenzbilder (halbe Auflösung) stammen vom Stand vor den Optimierungen:
//   node scripts/perf-report.mjs --baseline   (nur neu erzeugen, wenn sich das Aussehen bewusst ändert)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, launch, SHOTS } from './harness.mjs';
import { benchPage, BASELINE_DIR, PIXEL_SCENES } from '../scripts/perf-report.mjs';

let server;
let browser;
let bench;
before(async () => {
  server = await startServer();
  browser = await launch();
});
after(async () => {
  await bench?.close();
  await browser?.close();
  server?.stop();
});

for (const name of PIXEL_SCENES) {
  test(`Aussehen unverändert: ${name}`, async (t) => {
    // frische Seite je Szene (gleiche Startbedingungen wie beim Erzeugen der Referenz)
    await bench?.close();
    bench = await benchPage(browser, server.base, {});
    const now = await bench.page.evaluate((n) => window.__bench.snapshot(n), name);
    const ref = `data:image/png;base64,${fs.readFileSync(path.join(BASELINE_DIR, `${name}.png`)).toString('base64')}`;
    const r = await bench.page.evaluate(([a, b]) => window.__bench.compare(a, b), [now, ref]);
    t.diagnostic(`abweichend ${((r.diffRatio ?? 0) * 100).toFixed(3)} %, flächig ${((r.blobRatio ?? 0) * 100).toFixed(3)} %, mittlere Abweichung ${(r.meanDiff ?? 0).toFixed(3)}`);
    const bad = r.sizeMismatch || r.diffRatio > 0.003 || r.blobRatio > 0.0001 || r.meanDiff > 0.5;
    if (bad || process.env.PIXEL_SHOTS) {
      fs.mkdirSync(SHOTS, { recursive: true });
      fs.writeFileSync(path.join(SHOTS, `pixels-${name}.png`), Buffer.from(now.split(',')[1], 'base64'));
    }
    assert.ok(!r.sizeMismatch, `Bildgröße: ${JSON.stringify(r)}`);
    // kleine Toleranz: Kantenglättung/Sprite-Abtastung darf minimal abweichen, sichtbare Änderungen nicht
    assert.ok(r.diffRatio <= 0.003, `${(r.diffRatio * 100).toFixed(3)} % der Pixel weichen deutlich ab (max. 0,3 %) – siehe e2e/shots/pixels-${name}.png`);
    // ein fehlender Vogel oder verdrehter Text ist eine flächige Abweichung (≥ 0,04 %) – erlaubt sind
    // nur Einzelpixel-Säume (Kantenglättung der Sprites)
    assert.ok(r.blobRatio <= 0.0001, `${(r.blobRatio * 100).toFixed(3)} % flächige Abweichung (max. 0,01 %) – siehe e2e/shots/pixels-${name}.png`);
    assert.ok(r.meanDiff <= 0.5, `mittlere Abweichung ${r.meanDiff.toFixed(2)} (max. 0,5)`);
  });
}
