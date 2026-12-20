// Deterministische Mess-Szenen für die TV-Action-Spiele (läuft im Browser, wird von
// scripts/perf-report.mjs und e2e/perf-pixels.e2e.mjs als Modul in eine leere Seite gesetzt).
//
// Jede Szene baut das echte TV-Spiel (def.create) mit einem künstlichen ctx auf, spult die Logik
// ohne Zeichnen vor und trennt dann pro Bild „Logik“ (step, nicht gemessen) und „Zeichnen“ (draw).
// Zufall ist geseedet, die Zeit läuft in festen 1/60-s-Schritten → gleiche Bilder bei jedem Lauf.

const FPS = 60;
const DT = 1 / FPS;

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const realRandom = Math.random;
function seed(n) {
  Math.random = mulberry(n);
}

const PLAYERS = [
  { id: 'p1', name: 'Anna', color: '#ff5f8a', avatar: { emoji: '🦊' } },
  { id: 'p2', name: 'Ben', color: '#5fd0ff', avatar: { emoji: '🐼' } },
  { id: 'p3', name: 'Cleo', color: '#B38CFF', avatar: { emoji: '🐸' } },
  { id: 'p4', name: 'Dario', color: '#ffd34d', avatar: { emoji: '🦁' } },
];

function fakeCtx(stage, options, players = PLAYERS) {
  const loops = [];
  let now = 0;
  const noop = () => {};
  return {
    players,
    stage,
    options,
    send: noop,
    sound: new Proxy({}, { get: () => noop }),
    toast: noop,
    customWords: () => [],
    isConnected: () => true,
    now: () => now,
    after: () => noop,
    every: () => noop,
    loop: (fn) => {
      loops.push(fn);
      return noop;
    },
    paused: false,
    finish: noop,
    setNow(v) {
      now = v;
    },
  };
}

function freshStage() {
  const screen = document.getElementById('screen');
  screen.innerHTML = '';
  return screen;
}

/** Logikschritt ohne Zeichnen (frame() des Spiels mit stummgeschaltetem draw). */
function logicOnly(game, dt, t) {
  const draw = game.draw;
  game.draw = () => {};
  try {
    game.frame(dt, t);
  } finally {
    game.draw = draw;
  }
}

// ---- Haubenalarm --------------------------------------------------------------------------------
async function tielScene(arena) {
  const { setSeasonMode } = await import('/tv/midnight.js');
  setSeasonMode('on'); // volle Last: Partyhüte, Fenster-/Himmelsfeuerwerk
  seed(4242);
  const def = (await import('/games/tiel/tv.js')).default;
  const { VAC_SWEEP } = await import('/games/tiel/logic.js');
  // 4 Vögel (Höchstzahl): 2 Spieler + 2 Computer-Sittiche
  const ctx = fakeCtx(freshStage(), { time: 90, arena, bots: 2 }, PLAYERS.slice(0, 2));
  const game = def.create(ctx);
  game.start();
  game.beginPlay();
  // Menschen-Vögel steuert hier dieselbe KI wie die Computer-Sittiche (deterministisch, lebendig)
  game.logic.birds.forEach((b, i) => {
    if (b.bot) return;
    b.bot = true;
    b.ai = { think: 0.3 + i * 0.07, goal: null, wander: 0, jumpWish: false };
  });
  let t = 0;
  for (let i = 0; i < 8 * FPS; i++) {
    t += DT;
    ctx.setNow(t * 1000);
    logicOnly(game, DT, t);
  }
  game.fx.list = [];
  game.fx.bits?.clear();
  // Staubsauger fährt während der Messung quer durchs Bild
  Object.assign(game.logic.vac, { state: 'sweep', t: VAC_SWEEP, dir: 1, x: -220, hit: new Set() });
  let n = 0;
  return {
    canvases: () => [...document.querySelectorAll('.tiel canvas.tiel-bg, .tiel canvas.tiel-fg')],
    step() {
      t += DT;
      n++;
      ctx.setNow(t * 1000);
      logicOnly(game, DT, t);
      // reichlich Partikel: Böller, Federn, Funkeln, Punkte
      if (n % 20 === 1) game.fx.boom(300 + ((n * 37) % 1300), 600);
      if (n % 15 === 1) game.fx.feathers(500 + ((n * 53) % 900), 500, 10);
      if (n % 25 === 1) game.fx.sparkle(900, 400);
      if (n % 30 === 1) game.fx.popup(700, 400, '+5', '#ffd34d');
      if (game.logic.vac.state === 'idle') Object.assign(game.logic.vac, { state: 'sweep', t: VAC_SWEEP, dir: -game.logic.vac.dir || 1, hit: new Set() });
    },
    draw: () => game.draw(DT, t),
    game,
  };
}

// ---- Korkenknall --------------------------------------------------------------------------------
async function korkScene() {
  const { setSeasonMode } = await import('/tv/midnight.js');
  setSeasonMode('on');
  seed(777);
  const def = (await import('/games/kork/tv.js')).default;
  const ctx = fakeCtx(freshStage(), { time: 60 });
  const game = def.create(ctx);
  game.start();
  game.beginPlay();
  game.logic.t = 47; // kurz vor dem Schluss-Sprint (letzte 10 s)
  let t = 0;
  let n = 0;
  const shoot = () => {
    n++;
    PLAYERS.forEach((p, i) => {
      const k = (n + i * 7) % 28;
      const angle = -Math.PI / 2 + Math.sin(n * 0.05 + i) * 0.7;
      if (k < 18) game.onMessage(p.id, { action: 'aim', angle, power: 0.4 + 0.5 * (k / 18) });
      else if (k === 18) game.onMessage(p.id, { action: 'shoot', angle, power: 0.85 });
    });
  };
  for (let i = 0; i < 5 * FPS; i++) {
    t += DT;
    ctx.setNow(t * 1000);
    shoot();
    logicOnly(game, DT, t);
  }
  return {
    canvases: () => [...document.querySelectorAll('.kork canvas.kork-bg, .kork canvas.kork-fg')],
    step() {
      t += DT;
      ctx.setNow(t * 1000);
      shoot();
      logicOnly(game, DT, t);
      if (n % 40 === 0) game.fx.boom(400 + ((n * 41) % 1100), 350);
      if (n % 30 === 0) game.fx.confetti(1000, 300, 26);
    },
    draw: () => game.draw(DT, t),
    game,
  };
}

// ---- Minigolf -----------------------------------------------------------------------------------
async function golfScene(pick) {
  seed(99);
  const { COURSES } = await import('/games/golf/courses.js');
  const def = (await import('/games/golf/tv.js')).default;
  const index = COURSES.findIndex(pick);
  // Silvesterfassung fest einstellen (mit Schneefall = teuerster Fall), sonst hinge das Bild vom Datum ab
  const ctx = { ...fakeCtx(freshStage(), { holes: 3, level: 'mixed' }), season: true, seasonMode: 'on' };
  const game = def.create(ctx);
  game.logic.courses = [COURSES[index]];
  game.start();
  game.beginPlay();
  let t = 0;
  let n = 0;
  const l = game.logic;
  const hit = () => {
    const b = l.currentBall;
    if (!b || l.phase !== 'aim') return;
    const [hx, hy] = l.course.hole;
    const angle = Math.atan2(hy - b.y, hx - b.x) + 0.35;
    game.aim = { angle, power: 0.6 };
    if (n % 90 === 45) game.onMessage(l.current, { action: 'shoot', angle, power: 0.75 });
  };
  for (let i = 0; i < 60; i++) {
    t += DT;
    n++;
    ctx.setNow(t * 1000);
    hit();
    game.update(DT);
  }
  return {
    name: COURSES[index].name,
    canvases: () => [...document.querySelectorAll('.golf canvas.course')],
    step() {
      t += DT;
      n++;
      ctx.setNow(t * 1000);
      hit();
      game.update(DT);
    },
    draw: () => game.draw(t),
    game,
  };
}

// ---- Feuerwerk ----------------------------------------------------------------------------------
async function fireworksScene({ intensity, maxSparks, warm, salvo }) {
  seed(2026);
  const { Fireworks } = await import('/tv/fireworks.js');
  const stage = freshStage();
  const c = document.createElement('canvas');
  c.width = 1920;
  c.height = 1080;
  c.style.cssText = 'position:absolute;left:0;top:-84px;width:1920px;height:1080px';
  stage.append(c);
  const fw = new Fireworks(c, { intensity, maxSparks });
  fw.running = true; // eigene Schleife aus, wir takten selbst
  for (let i = 0; i < salvo; i++) fw.launch(1920 * (0.15 + (0.7 * i) / Math.max(1, salvo - 1)));
  for (let i = 0; i < warm * FPS; i++) fw.frame(DT);
  return {
    canvases: () => [c],
    step() {},
    draw: () => fw.frame(DT),
    fw,
  };
}

export const SCENES = {
  'tiel-room': () => tielScene('room'),
  'tiel-kitchen': () => tielScene('kitchen'),
  'tiel-balcony': () => tielScene('balcony'),
  'tiel-aviary': () => tielScene('aviary'),
  'kork-sprint': () => korkScene(),
  'golf-spinner-snow': () => golfScene((c) => c.spinners?.length && c.zones?.some((z) => z.type === 'snow')),
  'golf-pendulum': () => golfScene((c) => c.movers?.some((m) => m.kind === 'pendulum')),
  'golf-slider': () => golfScene((c) => c.movers?.some((m) => m.kind === 'slider')),
  'midnight-fireworks': () => fireworksScene({ intensity: 4.5, maxSparks: 1100, warm: 3, salvo: 4 }),
  'lobby-fireworks': () => fireworksScene({ intensity: 0.35, maxSparks: 600, warm: 1.2, salvo: 2 }),
};

// ---- Messwerkzeuge ------------------------------------------------------------------------------

const COUNTED = ['fill', 'stroke', 'fillRect', 'strokeRect', 'clearRect', 'drawImage', 'fillText', 'strokeText', 'createLinearGradient', 'createRadialGradient', 'save', 'restore', 'beginPath', 'clip', 'measureText', 'getImageData', 'putImageData', 'setLineDash'];
const counts = {};
let counting = false;
function patchCounting() {
  if (globalThis.__countPatched) return;
  globalThis.__countPatched = true;
  for (const C of [globalThis.CanvasRenderingContext2D, globalThis.OffscreenCanvasRenderingContext2D]) {
    if (!C) continue;
    for (const m of COUNTED) {
      const orig = C.prototype[m];
      if (typeof orig !== 'function') continue;
      C.prototype[m] = function (...a) {
        if (counting) counts[m] = (counts[m] ?? 0) + 1;
        return orig.apply(this, a);
      };
    }
  }
}

/** Zeichenbefehle bis zum fertigen Bild ausführen (sonst misst man nur das Aufzeichnen). */
function flush(canvases) {
  for (const c of canvases) c.getContext('2d').getImageData(0, 0, 1, 1);
}

export function stats(list) {
  const s = [...list].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return { median: q(0.5), p95: q(0.95), max: s[s.length - 1] };
}

function canvasMemory() {
  const list = (globalThis.__createdCanvases ?? []).map((r) => r.deref()).filter(Boolean);
  let off = 0;
  let offN = 0;
  for (const c of list) {
    if (c.isConnected) continue;
    off += (c.width || 0) * (c.height || 0) * 4;
    offN++;
  }
  let dom = 0;
  for (const c of document.querySelectorAll('canvas')) dom += c.width * c.height * 4;
  return { offscreenMB: +(off / 2 ** 20).toFixed(1), offscreenCount: offN, domMB: +(dom / 2 ** 20).toFixed(1) };
}

/** Szene messen: Zeichenzeit (inkl. Rastern), Canvas-Aufrufe pro Bild, Speicher. */
export async function measure(name, { frames = 150 } = {}) {
  patchCounting();
  const sc = await SCENES[name]();
  // 1) Zeit
  const times = [];
  for (let i = 0; i < frames; i++) {
    sc.step();
    const t0 = performance.now();
    sc.draw();
    flush(sc.canvases());
    times.push(performance.now() - t0);
  }
  // 2) Aufrufe (eigener Durchgang, das Zählen kostet selbst Zeit)
  for (const k of Object.keys(counts)) delete counts[k];
  const callFrames = 30;
  for (let i = 0; i < callFrames; i++) {
    sc.step();
    counting = true;
    sc.draw();
    counting = false;
  }
  const calls = Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, Math.round(v / callFrames)]));
  const total = Object.values(calls).reduce((s, v) => s + v, 0);
  const res = sc.canvases().map((c) => `${c.width}×${c.height}`).join(' + ');
  Math.random = realRandom;
  return { name, ...stats(times), times, calls: { total, ...calls }, memory: canvasMemory(), res, extra: sc.name ?? '' };
}

// Einzelschritte für die CPU-Zeit-Messung (perf-report --cpu misst zwischen den Aufrufen per CDP)
let current = null;
// Webschriften vorab laden: sonst malen Text-Sprites (Namensschilder) je nach Ladezeitpunkt mal in der
// Ersatzschrift, mal in der echten – Pixelvergleich und Messung wären nicht reproduzierbar.
async function loadFonts() {
  if (!document.fonts) return;
  await Promise.all([...document.fonts].map((f) => f.load().catch(() => {})));
  await document.fonts.ready;
}

export async function prepare(name) {
  await loadFonts();
  patchCounting();
  current = await SCENES[name]();
}
export function stepOnly() {
  current.step();
}
export function drawOnly() {
  current.draw();
  flush(current.canvases());
}
export function finishPrepared() {
  const res = current.canvases().map((c) => `${c.width}×${c.height}`).join(' + ');
  for (const k of Object.keys(counts)) delete counts[k];
  const callFrames = 30;
  for (let i = 0; i < callFrames; i++) {
    current.step();
    counting = true;
    current.draw();
    counting = false;
  }
  const calls = Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, Math.round(v / callFrames)]));
  const total = Object.values(calls).reduce((s, v) => s + v, 0);
  Math.random = realRandom;
  return { calls: { total, ...calls }, memory: canvasMemory(), res, extra: current.name ?? '' };
}

/**
 * Szene bis Bild n spielen und alle Ebenen zu einem Bild zusammensetzen (für Pixelvergleiche).
 * scale: Bildgröße relativ zur Anzeigegröße der Ebenen (0.5 → halbe Auflösung, kleine Referenzdateien).
 */
export async function snapshot(name, { frames = 40, scale = 0.5 } = {}) {
  await loadFonts();
  const sc = await SCENES[name]();
  for (let i = 0; i < frames; i++) {
    sc.step();
    sc.draw();
  }
  const layers = sc.canvases();
  const w = layers[0].getBoundingClientRect().width || 1920;
  const h = layers[0].getBoundingClientRect().height || 900;
  const out = document.createElement('canvas');
  out.width = Math.round(w * scale);
  out.height = Math.round(h * scale);
  const g = out.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, out.width, out.height);
  for (const c of layers) g.drawImage(c, 0, 0, out.width, out.height);
  Math.random = realRandom;
  return out.toDataURL('image/png');
}

/** Zwei Bilder (data-URLs) vergleichen: Anteil abweichender Pixel und mittlere Abweichung. */
export async function compare(a, b, { threshold = 40 } = {}) {
  const load = (src) => new Promise((ok, fail) => {
    const im = new Image();
    im.onload = () => ok(im);
    im.onerror = fail;
    im.src = src;
  });
  const [ia, ib] = await Promise.all([load(a), load(b)]);
  if (ia.width !== ib.width || ia.height !== ib.height) return { sizeMismatch: true, a: [ia.width, ia.height], b: [ib.width, ib.height] };
  const px = (im) => {
    const c = document.createElement('canvas');
    c.width = im.width;
    c.height = im.height;
    const g = c.getContext('2d');
    g.drawImage(im, 0, 0);
    return g.getImageData(0, 0, c.width, c.height).data;
  };
  const da = px(ia);
  const db = px(ib);
  let diff = 0;
  let sum = 0;
  const n = da.length / 4;
  const w = ia.width;
  const mask = new Uint8Array(n);
  for (let i = 0, j = 0; i < da.length; i += 4, j++) {
    const d = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2]));
    sum += d;
    if (d > threshold) {
      diff++;
      mask[j] = 1;
    }
  }
  // Flächige Abweichungen: Pixel, deren ganze 3×3-Umgebung abweicht. Kantenglättung und um einen
  // Bruchteil verschobene Kanten erzeugen nur dünne Säume, ein fehlender/verdrehter Gegenstand Flächen.
  let blob = 0;
  for (let y = 1; y < ia.height - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const j = y * w + x;
      if (mask[j] && mask[j - 1] && mask[j + 1] && mask[j - w] && mask[j + w] && mask[j - w - 1] && mask[j - w + 1] && mask[j + w - 1] && mask[j + w + 1]) blob++;
    }
  }
  return { diffRatio: diff / n, meanDiff: sum / n, blobRatio: blob / n };
}
