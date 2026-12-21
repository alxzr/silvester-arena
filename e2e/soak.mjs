// Dauerlauf „langer Abend“: ein TV, vier Bot-Handys, viele Spiele hintereinander (alle zwölf Spiele kommen vor).
// Nach jedem Spiel wird in der Lobby per CDP gemessen (JS-Heap nach erzwungener GC, DOM-Knoten, Event-Listener,
// Canvas- und Audio-Knoten, laufende Musikstimmen, offene Timer/rAF). Ausgabe: Tabelle + Trend über die letzten
// zehn Spiele; bei klarem Wachstum über der Schwelle endet der Lauf mit Exit-Code 1.
//
// Bewusst kein *.e2e.mjs (läuft nicht im Standard-e2e). Aufruf:  npm run soak
// Umgebung: SOAK_GAMES (Anzahl, Standard 24 = jedes Spiel zweimal, mindestens 22), SOAK_GAME_MS (Spielzeit bis zum
// erzwungenen Ende, Standard 35000), SOAK_SEED, CHROMIUM.
import { startServer, launch, watchErrors } from './harness.mjs';
import { BOTS, SHORT, rng } from './chaos-kit.mjs';

const GAME_IDS = ['golf', 'tiel', 'kork', 'draw', 'estimate', 'emoji', 'fib', 'confess', 'whowould', 'timing', 'blei', 'slk'];
// Mindestens 22: Das erste Auftreten jeder Spielsorte legt einmalig Sprite-Caches an (Canvas, Knoten, Heap) – die
// Auswertung über die letzten zehn Spiele soll erst danach beginnen, sonst sieht ein Cache wie ein Leck aus.
const COUNT = Math.max(22, Number(process.env.SOAK_GAMES) || 24);
const GAME_MS = Number(process.env.SOAK_GAME_MS) || 35_000;
const SEED = Number(process.env.SOAK_SEED) || 2026;
const NAMES = ['Anna', 'Ben', 'Cleo', 'Maximilianus'];
const LULL = new Set(['kit.wait', 'kit.result', 'golf.wait', 'kork.wait', 'tiel.wait', 'fib.result', 'draw.wait', 'draw.reveal']);
const NET_NOISE = /WebSocket connection to|ERR_INTERNET_DISCONNECTED|Failed to load resource|net::ERR/;

/**
 * Schwellen für das Wachstum je Spiel (Steigung der Ausgleichsgeraden über die letzten zehn Spiele).
 * Begründung: Ein langer Abend hat etwa 40 Spiele. Was je Spiel wächst, summiert sich darüber.
 * - Heap 250 KB/Spiel → 10 MB über 40 Spiele; das ist auf einer TV-WebView (Budget ~100–200 MB) gerade noch
 *   harmlos, alles darüber ist ein Leck. Rauschen der GC liegt bei ~50–150 KB.
 * - DOM-Knoten 40/Spiel: die Lobby wird bei jedem Wechsel neu gebaut; was bleibt, ist ein vergessenes Element.
 * - Listener 3/Spiel, Canvas 0,3/Spiel, Timer 0,3/Spiel, abgehängte DOM-Knoten 5/Spiel: jede echte Zunahme ist hier ein
 *   nicht aufgeräumtes Spiel (ein 1920×992-Bühnen-Canvas allein sind ~7,6 MB Pixelspeicher).
 * - OffscreenCanvas 1/Spiel: Sprite-Caches der Action-Spiele sind begrenzt (z. B. Haubenalarm 8 MB, LRU) – sie füllen
 *   sich mit der Zeit, wachsen aber nicht dauerhaft.
 * - Audio-Knoten 15/Spiel: Effekte/Musik erzeugen laufend kurzlebige Knoten; nur Dauerwachstum zählt.
 */
const LIMITS = {
  heapKB: 250,
  nodes: 40,
  detached: 5,
  listeners: 3,
  canvas: 0.3,
  offscreen: 1,
  audioNodes: 15,
  intervals: 0.3,
  timeouts: 0.5,
  raf: 0.3,
};

const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

// Zählt offene Intervalle, ausstehende Timeouts und angemeldete rAF-Rückrufe (im TV vor allen Skripten).
const TIMER_PROBE = () => {
  const iv = new Set();
  const to = new Set();
  const rf = new Set();
  const { setInterval: si, clearInterval: ci, setTimeout: st, clearTimeout: ct, requestAnimationFrame: ra, cancelAnimationFrame: ca } = window;
  window.setInterval = function (fn, ms, ...a) { const id = si.call(window, fn, ms, ...a); iv.add(id); return id; };
  window.clearInterval = function (id) { iv.delete(id); return ci.call(window, id); };
  window.setTimeout = function (fn, ms, ...a) {
    const id = st.call(window, function () { to.delete(id); return typeof fn === 'function' ? fn.apply(this, arguments) : undefined; }, ms, ...a);
    to.add(id);
    return id;
  };
  window.clearTimeout = function (id) { to.delete(id); return ct.call(window, id); };
  window.requestAnimationFrame = function (fn) { const id = ra.call(window, (t) => { rf.delete(id); fn(t); }); rf.add(id); return id; };
  window.cancelAnimationFrame = function (id) { rf.delete(id); return ca.call(window, id); };
  window.__timers = () => ({ intervals: iv.size, timeouts: to.size, raf: rf.size });
};

async function main() {
  const t0 = Date.now();
  const r = rng(SEED);
  const server = await startServer();
  const browser = await launch();
  const errors = [];
  let noisy = 0;
  const note = (s) => console.log(`${((Date.now() - t0) / 1000).toFixed(0).padStart(5)}s ${s}`);
  try {
    const tvCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    await tvCtx.addInitScript(TIMER_PROBE);
    const tv = await tvCtx.newPage();
    watchErrors(tv, 'tv', { push: (e) => { if (!(Date.now() < noisy && NET_NOISE.test(e))) errors.push(e); } });
    await tv.goto(`${server.base}/tv/?debug=1&season=off`);
    await tv.waitForFunction(() => !!window.__arena);
    const cdp = await tvCtx.newCDPSession(tv);
    await cdp.send('Performance.enable');

    const phones = [];
    for (const name of NAMES) {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
      const page = await ctx.newPage();
      watchErrors(page, name, { push: (e) => { if (!(Date.now() < noisy && NET_NOISE.test(e))) errors.push(e); } });
      await page.goto(`${server.base}/?debug=1`);
      await page.fill('#name', name);
      await page.click('#go');
      phones.push({ name, ctx, page, seen: new Set(), busy: false });
    }
    await tv.waitForFunction(() => window.__arena.players.filter((p) => p.connected).length === 4, null, { timeout: 20_000 });
    note('4 Handys in der Lobby');

    const snap = (ph) => ph.page.evaluate(() => { const x = window.__phone; return x ? { view: x.view, data: x.data, me: x.me, ctl: x.ctl, paused: x.paused } : null; }).catch(() => null);
    const leader = async () => {
      for (const ph of phones) if ((await snap(ph))?.me?.leader) return ph;
      return null;
    };
    const exec = async (ph, act) => {
      if (act.wait) return sleep(act.wait);
      await ph.page.evaluate(([k, d]) => window.__phone?.[k](d), [act.game ? 'game' : 'send', act.game ?? act.raw]).catch(() => {});
    };

    // Ablauf: zweimal alle zwölf Spiele, jeweils gemischt (fester Seed)
    const order = [];
    while (order.length < COUNT) {
      const pass = GAME_IDS.slice();
      for (let i = pass.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [pass[i], pass[j]] = [pass[j], pass[i]]; }
      order.push(...pass);
    }
    order.length = COUNT;

    const rows = [];
    // Heap-Snapshot = vollständiger GC auch des Blink-Heaps (DOM, Canvas, Audio-Knoten). HeapProfiler.collectGarbage
    // allein lässt abgehängte DOM-Hüllen oft liegen – dann sähe jeder schon freie Bühnen-Canvas wie ein Leck aus.
    // Gezählt wird aus dem Snapshot: lebende <canvas>, OffscreenCanvas, abgehängte DOM-Knoten, Audio-Knoten.
    let snapText = '';
    cdp.on('HeapProfiler.addHeapSnapshotChunk', (e) => { snapText += e.chunk; });
    const AUDIO = /^(Gain|Oscillator|AudioBufferSource|BiquadFilter|StereoPanner|DynamicsCompressor|WaveShaper|Delay|Convolver|ConstantSource|ChannelMerger|ChannelSplitter|Analyser|IIRFilter|Panner)Node$/;
    const snapshotCounts = async () => {
      snapText = '';
      await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false });
      const snap = JSON.parse(snapText);
      snapText = '';
      const meta = snap.snapshot.meta;
      const NF = meta.node_fields.length;
      const iType = meta.node_fields.indexOf('type');
      const iName = meta.node_fields.indexOf('name');
      const native = meta.node_types[0].indexOf('native');
      const out = { canvas: 0, offscreen: 0, detached: 0, audioNodes: 0 };
      for (let i = 0; i < snap.nodes.length; i += NF) {
        if (snap.nodes[i + iType] !== native) continue;
        const name = snap.strings[snap.nodes[i + iName]];
        if (name.startsWith('<canvas') || name.startsWith('Detached <canvas')) out.canvas++;
        else if (name === 'OffscreenCanvas') out.offscreen++;
        else if (AUDIO.test(name)) out.audioNodes++;
        if (name.startsWith('Detached ')) out.detached++;
      }
      return out;
    };
    const measure = async (label) => {
      await sleep(1500); // Lobby aufgebaut, Übergangs-Timeouts durch
      // Test-Haken der Action-Spiele (nur mit ?debug=1) halten die letzte Spielinstanz fest – im echten Betrieb gibt es sie nicht
      await tv.evaluate(() => { delete window.__kork; delete window.__tiel; });
      for (let i = 0; i < 2; i++) await cdp.send('HeapProfiler.collectGarbage');
      const counts = await snapshotCounts();
      const heap = await cdp.send('Runtime.getHeapUsage');
      const { metrics } = await cdp.send('Performance.getMetrics');
      const m = Object.fromEntries(metrics.map((x) => [x.name, x.value]));
      const extra = await tv.evaluate(() => ({ timers: window.__timers(), music: window.__arena.music, inDom: document.querySelectorAll('canvas').length, mode: window.__arena.mode }));
      const row = {
        label,
        heapKB: Math.round(heap.usedSize / 1024),
        nodes: m.Nodes,
        listeners: m.JSEventListeners,
        canvas: counts.canvas,
        canvasDom: extra.inDom,
        offscreen: counts.offscreen,
        detached: counts.detached,
        audioNodes: counts.audioNodes,
        voices: extra.music?.voices ?? 0,
        musicCtx: extra.music?.ctx ?? '-',
        ...extra.timers,
      };
      rows.push(row);
      return row;
    };
    const COLS = [['label', 'Spiel', 12], ['heapKB', 'HeapKB', 7], ['nodes', 'Knoten', 6], ['detached', 'Abgeh', 5], ['listeners', 'Listen', 6], ['canvas', 'Canv', 4], ['canvasDom', 'imDOM', 5], ['offscreen', 'Offscr', 6], ['audioNodes', 'Audio', 5], ['voices', 'Stimm', 5], ['intervals', 'Intv', 4], ['timeouts', 'TOut', 4], ['raf', 'rAF', 4]];
    const fmt = (row) => COLS.map(([k, , w], i) => (i ? String(row[k]).padStart(w) : String(row[k]).padEnd(w))).join(' ');
    console.log(COLS.map(([, t, w], i) => (i ? t.padStart(w) : t.padEnd(w))).join(' '));
    console.log(fmt(await measure('Start')));

    for (let gi = 0; gi < order.length; gi++) {
      const game = order[gi];
      const lp = await leader();
      if (!lp) throw new Error('keine Spielleitung');
      await exec(lp, { raw: { type: 'startGame', game, options: SHORT[game] } });
      await tv.waitForFunction(() => window.__arena.mode === 'game', null, { timeout: 10_000 });
      for (const ph of phones) ph.seen.clear();
      const until = Date.now() + GAME_MS;
      const disturb = gi % 4; // 0: nichts, 1: Handy lädt neu, 2: Funkloch, 3: Pause der Spielleitung
      let disturbed = false;
      while (Date.now() < until) {
        const mode = await tv.evaluate(() => window.__arena.mode);
        if (mode !== 'game') break;
        if (!disturbed && Date.now() > until - GAME_MS * 0.6) {
          disturbed = true;
          const victim = phones[1 + (gi % 3)];
          noisy = Date.now() + 8000;
          if (disturb === 1) { await victim.page.reload().catch(() => {}); victim.seen.clear(); }
          else if (disturb === 2) { await victim.ctx.setOffline(true); setTimeout(() => victim.ctx.setOffline(false), 4000); }
          else if (disturb === 3) {
            const l = await leader();
            if (l) { await exec(l, { raw: { type: 'pause', on: true } }); await sleep(1500); await exec(l, { raw: { type: 'pause', on: false } }); }
          }
        }
        for (const ph of phones) {
          if (ph.busy) continue;
          const s = await snap(ph);
          if (!s || s.paused) continue;
          if (s.me?.leader && s.ctl?.paused) exec(ph, { raw: { type: 'pause', on: false } });
          const plan = BOTS[s.view]?.(s.data ?? {}, r, { leader: !!s.me?.leader });
          if (plan && !ph.seen.has(plan.key)) {
            ph.seen.add(plan.key);
            ph.busy = true;
            (async () => { for (const a of plan.acts) await exec(ph, a); })().finally(() => { ph.busy = false; });
          }
          if (s.me?.leader && LULL.has(s.view) && s.ctl?.canSkip && r() < 0.15) exec(ph, { raw: { type: 'skip' } });
        }
        await sleep(250);
      }
      let forced = false;
      if (await tv.evaluate(() => window.__arena.mode) === 'game') {
        await tv.evaluate(() => window.__arena.finishGame());
        forced = true;
      }
      await tv.waitForFunction(() => window.__arena.mode === 'results', null, { timeout: 10_000 });
      await sleep(800);
      // Zurück in die Lobby (wie „Weiter“ am Handy der Spielleitung)
      for (let tries = 0; tries < 20; tries++) {
        const l = await leader();
        if (l) await exec(l, { raw: { type: 'continue', from: 'results' } });
        if (await tv.waitForFunction(() => window.__arena.mode === 'lobby', null, { timeout: 1500 }).then(() => true, () => false)) break;
      }
      // Alle wieder verbunden?
      await tv.waitForFunction(() => window.__arena.players.filter((p) => p.connected).length === 4, null, { timeout: 30_000 });
      const row = await measure(`${gi + 1}:${game}${forced ? '*' : ''}`);
      console.log(fmt(row));
      if (errors.length) throw new Error(`Seitenfehler: ${errors.join(' | ')}`);
    }

    // ---- Auswertung: Trend über die letzten zehn Spiele ----
    const last = rows.slice(-10);
    const slope = (key) => {
      const n = last.length;
      const xs = last.map((_, i) => i);
      const ys = last.map((x) => x[key]);
      const mx = xs.reduce((a, b) => a + b, 0) / n;
      const my = ys.reduce((a, b) => a + b, 0) / n;
      let num = 0;
      let den = 0;
      for (let i = 0; i < n; i++) { num += (xs[i] - mx) * (ys[i] - my); den += (xs[i] - mx) ** 2; }
      return den ? num / den : 0;
    };
    console.log('\nTrend über die letzten 10 Spiele (Steigung je Spiel / Schwelle):');
    const bad = [];
    for (const [key, limit] of Object.entries(LIMITS)) {
      const s = slope(key);
      const first = last[0][key];
      const end = last[last.length - 1][key];
      // „klares“ Wachstum: Steigung über der Schwelle und das Ende liegt auch wirklich höher als der Anfang
      const grows = s > limit && end > first;
      console.log(`  ${key.padEnd(11)} ${s.toFixed(2).padStart(9)}  / ${String(limit).padStart(5)}   ${first} → ${end}${grows ? '   ← WÄCHST' : ''}`);
      if (grows) bad.push(key);
    }
    const maxVoices = Math.max(...rows.map((x) => x.voices));
    console.log(`  Musikstimmen höchstens ${maxVoices} (AudioContext: ${rows[rows.length - 1].musicCtx})`);
    if (maxVoices > 300) bad.push('voices');
    console.log(`\nLaufzeit ${((Date.now() - t0) / 60000).toFixed(1)} min für ${order.length} Spiele.`);
    if (bad.length) {
      console.error(`DAUERLAUF FEHLGESCHLAGEN: wächst – ${bad.join(', ')}`);
      process.exitCode = 1;
    } else console.log('Dauerlauf ok: kein Wachstum über den Schwellen.');
  } finally {
    await browser.close().catch(() => {});
    server.stop();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
