// Automatische Grafik-Stufe (web/tv/perf.js): Abstufen, Hysterese, Hochstufen nur zwischen Spielen,
// Merken je Gerät, Verfall nach App-Update – mit künstlicher Uhr (Bild-Zeitstempel in ms).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PerfGovernor, sizeCanvas, refreshFromIntervals, measuredRefresh, STORE_KEY, WINDOW_MS, UP_MIN_MS, EXTRAS_MS, EXTRAS_TRIES } from '../web/tv/perf.js';
import { GameClock, GameShell } from '../web/core/shell.js';

function memStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), map: m };
}

/** Spielt `ms` lang Bilder mit `fps` ab Zeitpunkt clock.t; gibt die neue Zeit zurück. */
function play(p, clock, ms, fps, { work = 2, ticksPerFrame = 1 } = {}) {
  const step = 1000 / fps;
  const end = clock.t + ms;
  while (clock.t < end) {
    clock.t += step;
    for (let i = ticksPerFrame - 1; i >= 0; i--) p.tick(clock.t - (i * step) / ticksPerFrame);
    p.frame(clock.t, work);
  }
  return clock.t;
}

function governor(o = {}) {
  return new PerfGovernor({ storage: memStorage(), device: 'tv-1', auto: true, ...o });
}

test('flüssig (60 FPS) bleibt Stufe 0', () => {
  const p = governor();
  const c = { t: 0 };
  p.beginGame(0);
  play(p, c, 20_000, 60);
  assert.equal(p.level, 0);
  assert.ok(Math.abs(p.fpsNow - 60) < 1);
});

test('mehrere Sekunden deutlich unter 45 FPS → stufenweise herunter bis Stufe 3', () => {
  const p = governor();
  const c = { t: 0 };
  const changes = [];
  p.onChange((l) => changes.push([l, c.t]));
  p.beginGame(0);
  play(p, c, WINDOW_MS - 200, 30);
  assert.equal(p.level, 0, 'noch kein volles Messfenster');
  play(p, c, 400, 30);
  assert.equal(p.level, 1, 'nach ~3 s Ruckeln: Stufe 1');
  play(p, c, WINDOW_MS - 300, 30);
  assert.equal(p.level, 1, 'nach dem Abstufen erst wieder ein volles Fenster abwarten');
  play(p, c, 400, 30);
  assert.equal(p.level, 2);
  play(p, c, WINDOW_MS + 100, 30);
  assert.equal(p.level, 3);
  play(p, c, 20_000, 20);
  assert.equal(p.level, 3, 'tiefer geht es nicht');
  assert.deepEqual(changes.map(([l]) => l), [1, 2, 3]);
  assert.ok(changes[1][1] - changes[0][1] >= WINDOW_MS, 'Stufen nicht im selben Moment');
});

test('kurzes Ruckeln (1 s) oder knapp unter 60 FPS stuft nicht ab', () => {
  const p = governor();
  const c = { t: 0 };
  p.beginGame(0);
  play(p, c, 5000, 60);
  play(p, c, 1000, 25);
  play(p, c, 5000, 60);
  play(p, c, 10_000, 48);
  assert.equal(p.level, 0);
});

test('Pausen und Hänger (lange Bildlücken) zählen nicht als langsame Bilder', () => {
  const p = governor();
  const c = { t: 0 };
  p.beginGame(0);
  play(p, c, 2000, 60);
  for (let i = 0; i < 20; i++) {
    c.t += 400; // App im Hintergrund / Uhr steht: nur alle 400 ms ein Bild
    p.frame(c.t, 1);
  }
  p.pause();
  play(p, c, 2000, 60);
  assert.equal(p.level, 0);
});

test('Hochstufen nur zwischen Spielen, eine Stufe, erst nach genug flüssiger Spielzeit', () => {
  const p = governor();
  p.setLevel(2);
  const c = { t: 0 };
  p.beginGame(0);
  play(p, c, UP_MIN_MS + 5000, 60);
  assert.equal(p.level, 2, 'mitten im Spiel wird nicht hochgestuft');
  p.endGame();
  assert.equal(p.level, 1, 'nach dem Spiel eine Stufe hoch');
  p.beginGame(c.t);
  play(p, c, UP_MIN_MS - 5000, 60); // zu kurzes Spiel
  p.endGame();
  assert.equal(p.level, 1, 'zu kurz gemessen → bleibt');
  p.beginGame(c.t);
  play(p, c, UP_MIN_MS + 1000, 52); // nicht flüssig genug
  p.endGame();
  assert.equal(p.level, 1);
});

test('Hysterese: scheitert eine Stufe gleich nach dem Hochstufen, wird sie gesperrt (kein Flattern)', () => {
  const storage = memStorage();
  const p = governor({ storage });
  p.setLevel(2);
  const c = { t: 0 };
  // flüssiges Spiel → hoch auf 1
  p.beginGame(0);
  play(p, c, UP_MIN_MS + 1000, 60);
  p.endGame();
  assert.equal(p.level, 1);
  // gleich im nächsten Spiel zu langsam → wieder 2, und 1 ist künftig gesperrt
  p.beginGame(c.t);
  play(p, c, WINDOW_MS + 500, 30);
  assert.equal(p.level, 2);
  assert.equal(p.floor, 2);
  play(p, c, UP_MIN_MS + 1000, 60);
  p.endGame();
  assert.equal(p.level, 2, 'gesperrte Stufe wird nicht erneut versucht');
  assert.equal(JSON.parse(storage.map.get(STORE_KEY)).floor, 2, 'Sperre wird gemerkt');
});

test('eine Stufe, die ein ganzes Spiel gehalten hat, darf später wieder abstufen ohne Sperre', () => {
  const p = governor();
  p.setLevel(1);
  const c = { t: 0 };
  p.beginGame(0);
  play(p, c, UP_MIN_MS + 1000, 60);
  p.endGame();
  assert.equal(p.level, 0);
  p.beginGame(c.t);
  play(p, c, UP_MIN_MS + 1000, 60);
  p.endGame(); // Stufe 0 hat ein ganzes Spiel gehalten
  p.beginGame(c.t);
  play(p, c, WINDOW_MS + 500, 30); // anderes, schwereres Spiel
  assert.equal(p.level, 1);
  assert.equal(p.floor, 0, 'keine Sperre');
});

test('Stufe 3 (30-FPS-Takt): hoch nur, wenn der Bildtakt 60 Hz hält und wenig Arbeit je Bild anfällt', () => {
  const heavy = governor();
  heavy.setLevel(3);
  const c = { t: 0 };
  heavy.beginGame(0);
  play(heavy, c, UP_MIN_MS + 1000, 30, { ticksPerFrame: 2, work: 14 });
  heavy.endGame();
  assert.equal(heavy.level, 3, 'zu viel Arbeit je Bild für 60 FPS');
  const light = governor();
  light.setLevel(3);
  light.beginGame(c.t);
  play(light, c, UP_MIN_MS + 1000, 30, { ticksPerFrame: 2, work: 4 });
  light.endGame();
  assert.equal(light.level, 2);
});

test('Stufe wird je Gerät gemerkt und verfällt mit einem App-Update (build)', () => {
  const storage = memStorage();
  const a = governor({ storage });
  a.setBuild('b1');
  a.setLevel(2);
  const again = governor({ storage });
  assert.equal(again.level, 2, 'gleiches Gerät: gemerkt');
  again.setBuild('b1');
  assert.equal(again.level, 2, 'gleicher Build: bleibt');
  const other = governor({ storage, device: 'anderer-viewport' });
  assert.equal(other.level, 0, 'anderes Gerät/Viewport: neu messen');
  const updated = governor({ storage });
  const seen = [];
  updated.onChange((l) => seen.push(l));
  assert.equal(updated.level, 2);
  updated.setBuild('b2');
  assert.equal(updated.level, 0, 'nach App-Update wieder volle Grafik');
  assert.deepEqual(seen, [0]);
  assert.equal(JSON.parse(storage.map.get(STORE_KEY)).build, 'b2');
  assert.equal(governor({ storage }).level, 0);
});

test('50-Hz-Ausgang: flüssige Spiele bleiben auf Stufe 0, nach einem Hänger geht es wieder hoch', () => {
  const p = governor();
  p.setRefresh(50);
  const c = { t: 0 };
  p.beginGame(0);
  play(p, c, 20_000, 50);
  assert.equal(p.level, 0, '50 FPS sind bei 50 Hz volle Leistung');
  play(p, c, WINDOW_MS + 500, 30); // ein echter Hänger (unter 70 % von 50 Hz)
  assert.equal(p.level, 1);
  play(p, c, UP_MIN_MS + 1000, 50);
  p.endGame();
  assert.equal(p.level, 0, 'flüssiges Spiel bei 50 Hz → wieder hoch');
  p.beginGame(c.t);
  play(p, c, UP_MIN_MS + 1000, 40); // 40 von 50 Hz ist nicht flüssig
  p.endGame();
  assert.equal(p.level, 0);
  p.setLevel(1);
  p.beginGame(c.t);
  play(p, c, UP_MIN_MS + 1000, 40);
  p.endGame();
  assert.equal(p.level, 1, '80 % des Takts reichen nicht zum Hochstufen');
});

test('30-Hz-Ausgang: ein ruhiges Spiel stuft nicht ab, echte Last schon; Stufe 3 kommt wieder hoch', () => {
  const p = governor();
  p.setRefresh(30);
  const c = { t: 0 };
  p.beginGame(0);
  play(p, c, 30_000, 30, { work: 2 });
  assert.equal(p.level, 0, '30 FPS sind bei 30 Hz volle Leistung');
  play(p, c, WINDOW_MS + 500, 18); // deutlich unter 70 % von 30 Hz
  assert.equal(p.level, 1);
  const low = governor();
  low.setRefresh(30);
  low.setLevel(3);
  low.beginGame(c.t);
  play(low, c, UP_MIN_MS + 1000, 30, { work: 3 }); // im 30-FPS-Takt bei 30 Hz wird jedes Bild gezeichnet
  low.endGame();
  assert.equal(low.level, 2, 'Takt hält die Bildwiederholrate → hoch');
});

test('Bildwiederholrate aus rAF-Abständen: übliche Raten, unruhige oder ausgelastete Messung zählt nicht', () => {
  const at = (ms, n = 60, jitter = 0.3) => Array.from({ length: n }, (_, i) => ms + (i % 2 ? jitter : -jitter));
  assert.equal(refreshFromIntervals(at(1000 / 60)), 60);
  assert.equal(refreshFromIntervals(at(20)), 50);
  assert.equal(refreshFromIntervals(at(1000 / 30)), 30);
  assert.equal(refreshFromIntervals(at(1000 / 59.94)), 60);
  assert.equal(refreshFromIntervals(at(1000 / 120, 120, 0.1)), 120);
  assert.equal(refreshFromIntervals(at(20, 10)), null, 'zu kurz gemessen');
  assert.equal(refreshFromIntervals(at(1000 / 42)), null, 'passt zu keiner üblichen Rate (Ruckeln)');
  const mixed = Array.from({ length: 60 }, (_, i) => (i % 3 ? 16.7 : 33.4));
  assert.equal(refreshFromIntervals(mixed), null, 'unregelmäßig');
  // Hauptthread steckt bei jedem Bild schon ~38 ms drin: lange Abstände kommen von der Last
  assert.equal(refreshFromIntervals(at(1000 / 30), Array(60).fill(38)), null);
  assert.equal(refreshFromIntervals(at(1000 / 30), Array(60).fill(2)), 30);
  // Governor übernimmt nur plausible Werte
  const p = governor();
  p.setRefresh(NaN);
  p.setRefresh(5);
  assert.equal(p.refresh, 60);
  p.setRefresh(50);
  assert.deepEqual([p.refresh, p.downFps, Math.round(p.upFps * 10) / 10], [50, 35, 46.5]);
});

test('feste Stufe per URL (?perf=2): keine Automatik, nichts gespeichert', () => {
  const storage = memStorage();
  const p = new PerfGovernor({ storage, device: 'tv-1', forced: 2 });
  assert.equal(p.level, 2);
  assert.equal(p.auto, false);
  const c = { t: 0 };
  p.beginGame(0);
  play(p, c, 10_000, 20);
  assert.equal(p.level, 2);
  assert.equal(storage.map.size, 0);
});

test('Abfrage-API: scale, fps, eco, particles, resolution', () => {
  let display = 2; // 4K-Viewport bei DPR 1: Bühne doppelt so groß wie 1920×1080
  const p = new PerfGovernor({ auto: false, display: () => display });
  assert.deepEqual([p.scale, p.fps, p.eco, p.particles(100), p.resolution()], [1, 60, false, 100, 1]);
  display = 2 / 3; // 1280×720-Viewport bei DPR 1
  assert.ok(Math.abs(p.resolution() - 2 / 3) < 1e-9, 'nicht feiner als angezeigt');
  assert.equal(p.resolution({ scaled: false }), 2 / 3);
  p.setLevel(1);
  assert.deepEqual([p.scale, p.eco, p.particles(100)], [1, true, 60]);
  p.setLevel(2);
  display = 1;
  assert.deepEqual([p.scale, p.resolution(), p.particles(100)], [0.75, 0.75, 50]);
  p.setLevel(3);
  assert.deepEqual([p.scale, p.fps, p.particles(100), p.particles(1), p.particles(0)], [0.5, 30, 35, 1, 0]);
  const manual = new PerfGovernor({ auto: false });
  manual.manualEco = true; // „Effekte reduzieren“ der Spielleitung
  assert.deepEqual([manual.level, manual.eco, manual.particles(100)], [0, true, 60]);
});

test('sizeCanvas: interne Auflösung und Grundtransformation', () => {
  const calls = [];
  const g = { setTransform: (...a) => calls.push(a) };
  const canvas = { width: 1920, height: 900, getContext: () => g };
  sizeCanvas(canvas, 1920, 900, 0.5);
  assert.deepEqual([canvas.width, canvas.height], [960, 450]);
  assert.deepEqual(calls.at(-1), [0.5, 0, 0, 0.5, 0, 0]);
  sizeCanvas(canvas, 1920, 900, 1);
  assert.deepEqual([canvas.width, canvas.height], [1920, 900]);
  assert.deepEqual(calls.at(-1), [1, 0, 0, 1, 0, 0]);
});

test('GameShell: 30-FPS-Takt zeichnet jedes zweite Bild, Spielzeit läuft trotzdem in Echtzeit', () => {
  const p = new PerfGovernor({ auto: false });
  let rafCb = null;
  const seen = [];
  const def = {
    minPlayers: 1,
    create: (ctx) => ({ start() { ctx.loop((dt) => seen.push(dt)); }, syncPlayer() {}, onMessage() {} }),
  };
  const shell = new GameShell(def, {
    players: [{ id: 'a' }],
    stage: null,
    options: {},
    clock: new GameClock(() => 0),
    raf: (f) => { rafCb = f; },
    perf: p,
    host: { send() {}, sound: {}, toast() {}, customWords: () => [], isConnected: () => true, finish() {}, onError(e) { throw e; }, onPauseChange() {} },
  });
  shell.start();
  const run = (n, step, t0) => {
    let t = t0;
    for (let i = 0; i < n; i++) rafCb((t += step));
    return t;
  };
  let t = run(10, 1000 / 60, 0);
  assert.equal(seen.length, 10, 'Stufe 0: jedes Bild');
  p.setLevel(3);
  seen.length = 0;
  t = run(60, 1000 / 60, t);
  assert.ok(seen.length >= 29 && seen.length <= 31, `Stufe 3: ~30 von 60 Bildern (${seen.length})`);
  const sum = seen.reduce((s, x) => s + x, 0);
  assert.ok(Math.abs(sum - 1) < 0.05, `Spielzeit ≈ echte Zeit (${sum.toFixed(3)} s)`);
  // sehr langsames Gerät (8 FPS): dt bis 0,1 s – die Spiele holen in festen Schritten nach
  p.setLevel(0);
  seen.length = 0;
  run(16, 125, t);
  const slow = seen.slice(1).reduce((s, x) => s + x, 0);
  assert.ok(Math.abs(slow - 1.5) < 0.2, `bei 8 FPS vergehen 15×0,1 s (${slow.toFixed(2)})`);
  shell.destroy();
});

test('120-Hz-Ausgang: Maßstab höchstens 60 Hz – ein flüssiges 80-FPS-Spiel bleibt auf Stufe 0', () => {
  const p = governor();
  p.setRefresh(120);
  assert.deepEqual([p.downFps, Math.round(p.upFps * 10) / 10], [42, 55.8]);
  const c = { t: 0 };
  p.beginGame(0);
  play(p, c, 30_000, 80);
  assert.equal(p.level, 0);
});

test('selbst gemessene Rate gilt mindestens als 50 Hz (ausgelasteter Browser ist kein 30-Hz-Ausgang)', () => {
  assert.equal(measuredRefresh(30), 50);
  assert.equal(measuredRefresh(60), 60);
  assert.equal(measuredRefresh(120), 120);
  assert.equal(measuredRefresh(null), null);
});

test('Kür: fällt vor der ersten Stufe weg, kommt einmal zwischen zwei Spielen wieder und bleibt nach dem zweiten Fehlschlag aus', () => {
  const storage = memStorage();
  const p = governor({ storage });
  const c = { t: 0 };
  const levels = [];
  p.onChange((l) => levels.push(l));
  const game = (ms, fps) => {
    p.beginGame(c.t);
    p.wantExtras(true);
    play(p, c, ms, fps);
  };
  p.setBuild('a');
  game(WINDOW_MS + EXTRAS_MS - 300, 50);
  assert.equal(p.extras, true, 'erst nach dem Messfenster und EXTRAS_MS');
  play(p, c, 600, 50);
  assert.equal(p.extras, false, '50 FPS sind für die Kür zu wenig');
  assert.equal(p.level, 0, '… für die volle Grafik ohne Kür aber nicht');
  play(p, c, UP_MIN_MS + 1000, 60);
  assert.equal(p.extras, false, 'nie mitten im Spiel zurück');
  p.endGame();
  assert.equal(p.extras, true, 'zweiter Versuch');
  game(WINDOW_MS + EXTRAS_MS + 300, 48);
  assert.equal(p.extras, false);
  assert.equal(p.extrasFailed, EXTRAS_TRIES);
  for (let i = 0; i < 3; i++) {
    play(p, c, UP_MIN_MS + 1000, 60);
    p.endGame();
    assert.equal(p.extras, false, 'jetzt ist Schluss');
    p.beginGame(c.t);
  }
  assert.deepEqual(levels, []);
  play(p, c, WINDOW_MS + 300, 30);
  assert.equal(p.level, 1, 'auch ohne Kür zu langsam: dann die Stufe');

  const again = governor({ storage });
  assert.equal(again.extras, false, 'gemerkt je Gerät');
  again.setBuild('b');
  assert.equal(again.extras, true, 'nach einem App-Update neu versuchen');
});

test('Kür: kurzer Hänger beim Bahnwechsel oder Pause zählt nicht; Spiele ohne Kür berührt das nicht', () => {
  const p = governor();
  const c = { t: 0 };
  p.beginGame(0);
  p.wantExtras(true);
  for (let i = 0; i < 4; i++) {
    play(p, c, 8000, 60);
    play(p, c, 700, 12); // Bahn bauen
  }
  play(p, c, WINDOW_MS + 500, 50);
  p.pause(); // View3d wartet mit dem Umschalten auf das Ende des Schlags
  play(p, c, WINDOW_MS + 500, 50);
  assert.equal(p.extras, true);
  p.wantExtras(false);
  play(p, c, 20_000, 50);
  assert.equal(p.extras, true);
  assert.equal(p.level, 0);
});

test('Kür in mehreren Schritten (Korkenknall): 55 FPS und kurze Einbrüche zählen nicht, andere Spiele verlieren nichts', () => {
  const storage = memStorage();
  const kork = { name: 'kork', steps: 2, ratio: 0.8, ms: 10_000 };
  const p = governor({ storage });
  const c = { t: 0 };
  p.setBuild('a');
  p.beginGame(0);
  p.wantExtras(true, kork);
  play(p, c, 60_000, 55);
  for (let i = 0; i < 6; i++) {
    play(p, c, 4000, 30);
    play(p, c, 6000, 60);
  }
  assert.equal(p.stepsDown('kork'), 0, 'weder 55 FPS noch Einbrüche von ein paar Sekunden');
  play(p, c, WINDOW_MS + 10_000 + 500, 40);
  assert.equal(p.stepsDown('kork'), 1);
  play(p, c, WINDOW_MS + 10_000 + 500, 40);
  assert.equal(p.stepsDown('kork'), 2);
  assert.equal(p.level, 0, 'erst die Kür, dann die Stufe');
  play(p, c, WINDOW_MS + 500, 40);
  assert.equal(p.level, 1);
  assert.equal(p.extras, true, 'Minigolf behält seine Kür');

  // nach einem Neustart von vorn; ein flüssiges Spiel gibt höchstens einen Schritt zurück, und zwar nur dem gespielten Spiel
  p.wantExtras(false);
  const q = governor({ storage });
  assert.equal(q.stepsDown('kork'), 0);
  const d = { t: 0 };
  q.level = 0;
  q.beginGame(0);
  q.wantExtras(true, kork);
  play(q, d, WINDOW_MS + 10_000 + 500, 40);
  assert.equal(q.stepsDown('kork'), 1);
  play(q, d, UP_MIN_MS + 1000, 60);
  q.wantExtras(false); // räumt vor dem Spielende ab
  q.endGame();
  assert.equal(q.stepsDown('kork'), 0);
});
