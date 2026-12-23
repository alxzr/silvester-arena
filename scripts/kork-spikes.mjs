// Korkenknall: wie gleichmäßig läuft eine ganze Partie? Misst je Bild die Arbeit des Haupt-Threads vom Bildtakt bis nach
// Stil, Layout und Malen – Durchschnitte verstecken genau die einzelnen langen Bilder, die man am Fernseher als Ruckler sieht.
//   node scripts/kork-spikes.mjs                    # 2D und 3D
//   node scripts/kork-spikes.mjs --ab <commit>      # dazu der alte Stand in 2D
//   --throttle 6  CPU-Drosselung · --seconds 40  Spielzeit je Lauf · --rounds 3
// 3D braucht ein Chromium mit Software-WebGL (CHROMIUM=…, siehe e2e/harness.mjs); gemessen werden nur JavaScript, Layout und
// Malen, nicht die Grafikkarte.
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { GL_ARGS } from '../e2e/harness.mjs';
import { removeTmp, tmpDir, useForBrowsers } from '../e2e/tmp.mjs';
import { startDevServer } from '../server/dev-server.mjs';
import { benchPage } from './perf-report.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, def) => (process.argv.includes(`--${name}`) ? process.argv[process.argv.indexOf(`--${name}`) + 1] : def);

/** Läuft in der Seite: Partie mit vier Dauerschützen, feste Zeitschritte, gleicher Zufall bei jedem Lauf. */
async function playRound({ seconds, seed }) {
  let a = seed;
  Math.random = () => (a = (a * 16807) % 2147483647) / 2147483647;
  await Promise.all([...document.fonts].map((f) => f.load().catch(() => {})));
  const def = (await import('/games/kork/tv.js')).default;
  const players = ['Anna', 'Ben', 'Cleo', 'Dario'].map((name, i) => ({ id: `p${i}`, name, color: ['#ff5f8a', '#5fd0ff', '#B38CFF', '#ffd34d'][i] }));
  let loops = [];
  let timers = [];
  let now = 0;
  const noop = () => {};
  const ctx = {
    players, stage: document.getElementById('screen'), options: { time: 60 }, send: noop, sound: new Proxy({}, { get: () => noop }), toast: noop, isConnected: () => true, now: () => now, finish: noop,
    after: (ms, fn) => {
      const t = { at: now + ms, fn };
      timers.push(t);
      return () => { timers = timers.filter((x) => x !== t); };
    },
    loop: (fn) => {
      loops.push(fn);
      return () => { loops = loops.filter((x) => x !== fn); };
    },
  };
  // Software-WebGL rechnet auf denselben Kernen: Zeichenaufrufe weglassen, sonst misst man seinen Rückstau statt JavaScript
  for (const m of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'clear']) globalThis.WebGL2RenderingContext.prototype[m] = noop;
  const channel = new MessageChannel();
  const frame = (work) => new Promise((done) => {
    requestAnimationFrame(() => {
      const t0 = performance.now();
      work();
      channel.port1.onmessage = () => done(performance.now() - t0); // kommt erst nach Stil, Layout und Malen dran
      channel.port2.postMessage(0);
    });
  });
  const step = () => {
    now += 1000 / 60;
    for (const t of timers.filter((x) => x.at <= now)) {
      timers = timers.filter((x) => x !== t);
      t.fn();
    }
    for (const fn of loops) fn(1 / 60, now);
  };
  const game = def.create(ctx);
  const build = [];
  while (game.surface || game.pending?.steps) build.push(await frame(step)); // Regelkarte
  game.start();
  while (game.stage === 'ready') build.push(await frame(step));
  let n = 0;
  const shoot = () => {
    n++;
    players.forEach((p, i) => {
      const k = (n + i * 9) % 36;
      const angle = -Math.PI / 2 + Math.sin(n * 0.03 + i * 1.7) * 0.7;
      if (k < 30) game.onMessage(p.id, { action: 'aim', angle, power: 0.4 + (0.5 * k) / 30 });
      else if (k === 30) game.onMessage(p.id, { action: 'shoot', angle, power: 0.85 });
    });
  };
  await globalThis.startHeap?.();
  const times = [];
  let garbage = 0;
  let heap = performance.memory.usedJSHeapSize;
  for (let i = 0; i < seconds * 60; i++) {
    times.push(await frame(() => {
      shoot();
      step();
    }));
    const h = performance.memory.usedJSHeapSize;
    if (h > heap) garbage += h - heap;
    heap = h;
  }
  const mode = game.view3d ? game.view3d.quality.name : '2d';
  game.destroy();
  return { times, build, mode, garbage: garbage / times.length };
}

function printHeap({ head }, frames) {
  const sum = {};
  const walk = (n) => {
    const { functionName, url, lineNumber } = n.callFrame;
    const key = `${functionName || '(ohne Namen)'} ${url.split('/').slice(-2).join('/').split('?')[0]}:${lineNumber + 1}`;
    sum[key] = (sum[key] ?? 0) + n.selfSize;
    n.children.forEach(walk);
  };
  walk(head);
  for (const [key, size] of Object.entries(sum).sort((x, y) => y[1] - x[1]).slice(0, 22)) console.log(`   ${String(Math.round(size / frames)).padStart(6)} Byte je Bild  ${key}`);
}

useForBrowsers();
const seconds = Number(arg('seconds', 40));
const rounds = Number(arg('rounds', 3));
const throttle = Number(arg('throttle', 6));
const ref = arg('ab', null);
const only = arg('only', '');
const here = await startDevServer({ port: 0 });
const variants = [{ name: '2D', port: here.port, query: 'kork=2d' }, { name: '3D', port: here.port, query: 'kork=3d' }];
let dir;
let old;
if (ref) {
  dir = tmpDir('ab');
  execSync(`git archive ${ref} web | tar -x -C "${dir}"`, { cwd: ROOT });
  old = await startDevServer({ port: 0, webRoot: path.join(dir, 'web') });
  variants.unshift({ name: `2D ${ref}`, port: old.port, query: '' });
}
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: ['--no-sandbox', '--enable-precise-memory-info', ...GL_ARGS] });
try {
  for (const v of variants.filter((x) => x.name.includes(only))) {
    const all = { times: [], build: [], garbage: 0, layouts: 0, mode: '' };
    for (let r = 0; r < rounds; r++) {
      const { page, cdp, close } = await benchPage(browser, `http://localhost:${v.port}`, { throttle: 1 });
      page.on('console', (m) => { if (/2D –/.test(m.text())) console.log(m.text()); });
      await page.evaluate((q) => history.replaceState(null, '', `?season=on&${q}`), v.query);
      await cdp.send('Performance.enable');
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
      const layouts = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'LayoutCount').value;
      const before = await layouts();
      const heap = process.argv.includes('--heap'); // welche Funktionen den Speichermüll machen
      if (heap) await page.exposeFunction('startHeap', () => cdp.send('HeapProfiler.startSampling', { samplingInterval: 4096, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true }));
      const one = await page.evaluate(playRound, { seconds, seed: 4242 + r });
      if (heap) printHeap((await cdp.send('HeapProfiler.stopSampling')).profile, one.times.length);
      all.layouts += (await layouts()) - before;
      all.times.push(...one.times);
      all.build.push(...one.build);
      all.garbage += one.garbage / rounds;
      all.mode = one.mode;
      await close();
    }
    const s = all.times.sort((x, y) => x - y);
    const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(1);
    console.log(`${v.name.padEnd(12)} ${all.mode.padEnd(9)} Mitte ${q(0.5)}  95 % ${q(0.95)}  99 % ${q(0.99)}  99,9 % ${q(0.999)}  max ${q(1)} ms · über 33 ms: ${s.filter((x) => x > 33).length} von ${s.length} · ${(all.garbage / 1024).toFixed(1)} KB je Bild · ${all.layouts} Layouts · Vorlauf längstes Bild ${Math.max(0, ...all.build).toFixed(0)} ms`);
  }
} finally {
  await browser.close();
  await Promise.all([here.close(), old?.close()]);
  if (dir) removeTmp(dir);
}
