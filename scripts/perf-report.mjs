// Leistungsbericht der TV-Action-Grafik: Zeichenzeit je Bild (Median/p95), Canvas-Aufrufe je Bild,
// Speicher der Offscreen-Canvases – für feste, deterministische Szenen (scripts/perf-scenes.js).
//
//   node scripts/perf-report.mjs                 # 6× CPU-Drosselung, 1920×1080 @1x und @2x
//   node scripts/perf-report.mjs --json out.json # Ergebnisse zusätzlich als JSON
//   node scripts/perf-report.mjs --only tiel     # nur Szenen, deren Name „tiel“ enthält
//   node scripts/perf-report.mjs --throttle 4 --frames 120 --views 1920x1080@1,960x540@2
//   node scripts/perf-report.mjs --baseline      # Referenzbilder für e2e/perf-pixels.e2e.mjs schreiben
//   node scripts/perf-report.mjs --cpu           # CPU-Zeit (CDP ThreadTime) statt Uhrzeit – robust bei Last
//   node scripts/perf-report.mjs --ab 879f65f    # Vorher/Nachher: alter Stand (git-Ref) und aktueller
//                                                # abwechselnd in denselben Runden messen (robust gegen
//                                                # schwankende Rechnerlast)
//
// Gemessen wird die reine Zeichenzeit: Spiel-draw() + Rastern (getImageData erzwingt das Abarbeiten
// der aufgezeichneten Befehle). Die Logik läuft vorher und wird nicht mitgezählt.
// Headless-Chromium rastert in Software – absolute Werte sind nicht die des TV, Verhältnisse schon.
import fs from 'node:fs';
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, launch } from '../e2e/harness.mjs';
import { tmpDir, removeTmp, useForBrowsers } from '../e2e/tmp.mjs';
import { chromium } from 'playwright-core';
import { startDevServer } from '../server/dev-server.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BASELINE_DIR = path.join(ROOT, 'e2e', 'baseline');
export const PIXEL_SCENES = ['tiel-room', 'tiel-kitchen', 'tiel-balcony', 'tiel-aviary', 'kork-sprint', 'golf-spinner-snow', 'golf-pendulum', 'midnight-fireworks'];

const SCENES_SRC = fs.readFileSync(path.join(ROOT, 'scripts', 'perf-scenes.js'), 'utf8');

/** Zählt jede erzeugte Canvas (DOM + Offscreen), damit der Bericht ihren Speicher summieren kann. */
const INIT = `(() => {
  const list = (window.__createdCanvases = []);
  const ce = Document.prototype.createElement;
  Document.prototype.createElement = function (tag, o) {
    const el = ce.call(this, tag, o);
    if (String(tag).toLowerCase() === 'canvas') list.push(new WeakRef(el));
    return el;
  };
  if (window.OffscreenCanvas) {
    const O = window.OffscreenCanvas;
    window.OffscreenCanvas = class extends O { constructor(w, h) { super(w, h); list.push(new WeakRef(this)); } };
  }
})();`;

const PAGE = `<!doctype html><html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="/shared/theme.css"><link rel="stylesheet" href="/tv/tv.css">
${['golf', 'kork', 'tiel', 'draw'].map((g) => `<link rel="stylesheet" href="/games/${g}/tv.css">`).join('')}</head>
<body><div id="app" style="transform-origin:0 0"><main id="screen"></main></div></body></html>`;

/** Leere Seite auf dem Dev-Server-Ursprung (damit die Spielmodule per import() laden) mit Messmodul. */
export async function benchPage(browser, base, { width = 1920, height = 1080, dpr = 1, throttle = 1, level = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr });
  await ctx.addInitScript(INIT);
  const page = await ctx.newPage();
  await page.route((u) => u.pathname === "/__bench/", (r) => r.fulfill({ contentType: 'text/html', body: PAGE }));
  await page.goto(`${base}/__bench/?debug=1${level != null ? `&perf=${level}` : ''}`);
  await page.evaluate(() => {
    // Seite wie am TV auf den Bildschirm einpassen (vgl. fit() in web/tv/main.js)
    const s = Math.min(innerWidth / 1920, innerHeight / 1080);
    document.getElementById('app').style.transform = `scale(${s})`;
  });
  await page.addScriptTag({ type: 'module', content: `${SCENES_SRC}\nwindow.__bench = { measure, snapshot, compare, SCENES, prepare, stepOnly, drawOnly, finishPrepared };` });
  await page.waitForFunction(() => window.__bench);
  const cdp = await ctx.newCDPSession(page);
  if (throttle > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
  return { page, cdp, close: () => ctx.close() };
}

/**
 * CPU-Zeit statt Uhrzeit: misst je Bild die Rechenzeit des Haupt-Threads (CDP-Metrik ThreadTime),
 * ungedrosselt. Unabhängig davon, wie ausgelastet der Rechner gerade ist; ×Drosselfaktor ≈ gedrosselt.
 */
async function measureCpu(bp, name, frames) {
  const { page, cdp } = bp;
  await cdp.send('Performance.enable');
  const thread = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'ThreadTime').value * 1000;
  await page.evaluate((n) => window.__bench.prepare(n), name);
  // Grundkosten eines leeren Aufrufs abziehen
  const empty = [];
  for (let i = 0; i < 20; i++) {
    const a = await thread();
    await page.evaluate(() => 0);
    empty.push((await thread()) - a);
  }
  const base = statsOf(empty).median;
  const times = [];
  for (let i = 0; i < frames; i++) {
    await page.evaluate(() => window.__bench.stepOnly());
    const a = await thread();
    await page.evaluate(() => window.__bench.drawOnly());
    times.push(Math.max(0, (await thread()) - a - base));
  }
  const r = await page.evaluate(() => window.__bench.finishPrepared());
  return { name, times, ...r };
}

function statsOf(list) {
  const s = [...list].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return { median: q(0.5), p95: q(0.95), max: s[s.length - 1] };
}

function arg(name, def) {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? def : process.argv[i + 1];
}

async function main() {
  const throttle = Number(arg('throttle', 6));
  const frames = Number(arg('frames', 150));
  const only = arg('only', '');
  // Ansichten: Breite×Höhe@DPR (CSS-Viewport). 960×540@2 = Philips-UHD-WebView (rastert 1920×1080).
  const views = arg('views', '1920x1080@1,1920x1080@2').split(',').map((v) => {
    const [, w, h, d] = v.match(/(\d+)x(\d+)@([\d.]+)/);
    return { width: +w, height: +h, dpr: +d, label: v };
  });
  const server = await startServer();
  // --gpu: Canvas über die GPU-Rasterung (SwiftShader) statt Skia-Software – näher an der TV-WebView,
  // dort zählen Aufrufe/Pfade/Verläufe stärker als die reine Pixelfläche.
  const browser = process.argv.includes('--gpu')
    ? (useForBrowsers(), await chromium.launch({
      executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
      args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--enable-accelerated-2d-canvas'],
    }))
    : await launch();
  // --level N: neuen Stand mit fester Grafikstufe messen (der alte kennt keine Stufen)
  const level = arg('level', null);
  let abDir = null;
  try {
    if (process.argv.includes('--baseline')) {
      fs.mkdirSync(BASELINE_DIR, { recursive: true });
      const { page, close } = await benchPage(browser, server.base, {});
      for (const name of PIXEL_SCENES) {
        const url = await page.evaluate((n) => window.__bench.snapshot(n), name);
        fs.writeFileSync(path.join(BASELINE_DIR, `${name}.png`), Buffer.from(url.split(',')[1], 'base64'));
        console.log('Referenzbild', name);
      }
      await close();
      return;
    }
    const names = Object.keys(await (async () => {
      const { page, close } = await benchPage(browser, server.base, {});
      const n = await page.evaluate(() => Object.fromEntries(Object.keys(window.__bench.SCENES).map((k) => [k, 1])));
      await close();
      return n;
    })()).filter((n) => n.includes(only));
    const results = [];
    const ab = arg('ab', null);
    const variants = [{ label: ab ? 'nachher' : '', base: server.base }];
    if (ab) {
      // alten Stand der Weboberfläche auspacken und auf eigenem Port bereitstellen
      // (Temp-Ordner unter <Temp>/silvester-arena/, wird am Ende bzw. bei Abbruch gelöscht)
      abDir = tmpDir('ab');
      execSync(`git archive ${ab} web | tar -x -C "${abDir}"`, { cwd: ROOT });
      const old = await startDevServer({ port: 0, webRoot: path.join(abDir, 'web') });
      variants.unshift({ label: 'vorher', base: `http://localhost:${old.port}`, close: old.close });
    }
    const rounds = ab ? Number(arg('rounds', 3)) : 1;
    const cpu = process.argv.includes('--cpu');
    if (cpu) console.log('CPU-Zeit des Haupt-Threads je Bild (ungedrosselt) – mal Drosselfaktor ≈ gedrosselte Zeit');
    for (const view of views) {
      for (const name of names) {
        const acc = variants.map(() => ({ times: [], r: null }));
        for (let round = 0; round < rounds; round++) {
          // abwechselnde Reihenfolge, damit Lastschwankungen beide Stände gleich treffen
          const order = round % 2 ? [...variants.keys()].reverse() : [...variants.keys()];
          for (const vi of order) {
            // frische Seite je Messung: keine Sprite-Caches/GC-Reste der vorigen Szene
            const bp = await benchPage(browser, variants[vi].base, { ...view, throttle: cpu ? 1 : throttle, level: variants[vi].label === 'vorher' ? null : level });
            const f = Math.ceil(frames / rounds);
            const r = cpu ? await measureCpu(bp, name, f) : await bp.page.evaluate(([n, ff]) => window.__bench.measure(n, { frames: ff }), [name, f]);
            await bp.close();
            acc[vi].times.push(...r.times);
            acc[vi].r = r;
          }
        }
        acc.forEach(({ times, r }, vi) => {
          Object.assign(r, statsOf(times), { view: view.label, variant: variants[vi].label });
          delete r.times;
          results.push(r);
          const c = r.calls;
          console.log(`${`${name}${r.extra ? ` (${r.extra})` : ''} ${view.label}${r.variant ? ` ${r.variant}` : ''}`.padEnd(60)} median ${r.median.toFixed(2).padStart(6)} ms  p95 ${r.p95.toFixed(2).padStart(6)} ms  ` +
            `Aufrufe ${String(c.total).padStart(5)} (fill ${c.fill ?? 0}, stroke ${c.stroke ?? 0}, drawImage ${c.drawImage ?? 0}, Verläufe ${(c.createLinearGradient ?? 0) + (c.createRadialGradient ?? 0)}, save ${c.save ?? 0})  ` +
            `Offscreen ${r.memory.offscreenMB} MB/${r.memory.offscreenCount}  Canvas ${r.res}`);
        });
      }
    }
    for (const v of variants) await v.close?.();
    const out = arg('json', null);
    if (out) fs.writeFileSync(out, JSON.stringify({ throttle, frames, at: new Date().toISOString(), results }, null, 2));
  } finally {
    await browser.close();
    server.stop();
    if (abDir) removeTmp(abDir);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
