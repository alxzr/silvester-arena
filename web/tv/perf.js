// Automatische Grafik-Qualität für den TV.
//
// Misst die Bildabstände der Spiel-Schleife (ctx.loop in web/core/shell.js) in einem gleitenden
// Fenster. Läuft ein Spiel mehrere Sekunden deutlich unter der Bildwiederholrate des Ausgangs
// (unter 70 %, bei 60 Hz also unter 42 FPS), wird stufenweise gespart:
//   Stufe 0  volle Grafik
//   Stufe 1  weniger Partikel, kein Hintergrundfeuerwerk, keine Daueranimationen (= body.eco)
//   Stufe 2  zusätzlich Canvas der Action-Spiele in ¾ Auflösung
//   Stufe 3  ½ Auflösung und 30-FPS-Takt (die Logik rechnet weiter in festen Schritten → gleich schnell)
// Hochgestuft wird nur zwischen zwei Spielen und höchstens eine Stufe; scheitert eine Stufe direkt nach
// dem Hochstufen wieder, bleibt sie für dieses Gerät gesperrt (kein Hin-und-her-Flattern).
// Kür (extras): Ein Spiel, das über die volle Grafik hinaus noch etwas Schöneres zeigen kann (Minigolf in 3D), meldet das
// mit wantExtras(true). Hält das Gerät damit die Bildrate nicht (rund 8 s lang unter 90 %), fällt zuerst die Kür weg und erst
// danach eine Stufe. Zurück kommt sie nur zwischen zwei Spielen; nach dem zweiten Fehlschlag bleibt sie bis zum
// nächsten App-Update aus – so springt nichts hin und her.
// Jedes Spiel führt seine eigene Kür (Name, Zahl der Schritte, Schwelle): Ruckelt Korkenknall, verliert Minigolf nichts.
// Die Stufe wird je Gerät/Viewport im localStorage gemerkt und verfällt mit einem App-Update (build).
//
// Spiele fragen: perf.level, perf.scale, perf.eco, perf.particles(n), perf.resolution() / sizeCanvas().
// URL: ?perf=0…3 legt die Stufe fest, ?perf=auto erzwingt die Automatik (unter Testautomatisierung
// – navigator.webdriver – ist sie sonst aus, damit Tests nicht von der Rechnerlast abhängen).

export const LEVELS = [
  { name: 'volle Grafik', eco: false, scale: 1, fps: 60, particles: 1 },
  { name: 'Effekte sparsam', eco: true, scale: 1, fps: 60, particles: 0.6 },
  { name: '¾ Auflösung', eco: true, scale: 0.75, fps: 60, particles: 0.5 },
  { name: '½ Auflösung, 30 FPS', eco: true, scale: 0.5, fps: 30, particles: 0.35 },
];
export const MAX_LEVEL = LEVELS.length - 1;
// Schwellen relativ zur Bildwiederholrate (requestAnimationFrame läuft im Takt des Ausgangs: 60, 50, 30 Hz …)
export const DOWN_RATIO = 0.7; // abstufen unter 70 % (60 Hz: 42 FPS)
export const UP_RATIO = 0.93; // hochstufen ab 93 % (60 Hz: ~56 FPS)
export const EXTRAS_RATIO = 0.9; // die Kür muss fast voll flüssig laufen (60 Hz: 54 FPS), sonst lohnt sie nicht
export const EXTRAS_MS = 5000; // so lange muss das Messfenster am Stück darunter liegen
export const EXTRAS_TRIES = 2;
const DEFAULT_EXTRAS = 'golf';
export const DEFAULT_REFRESH = 60;
export const DOWN_FPS = DEFAULT_REFRESH * DOWN_RATIO; // bei 60 Hz
export const UP_FPS = DEFAULT_REFRESH * UP_RATIO; // bei 60 Hz
export const WINDOW_MS = 3000; // so lange muss es am Stück ruckeln
export const GAP_MS = 250; // längere Lücke = Pause/Hintergrund, nicht werten
export const UP_MIN_MS = 20000; // … und zwar mindestens so lange auf der aktuellen Stufe
export const UP_WORK_MS = 8; // Stufe 3 (30-FPS-Takt): so wenig Arbeit pro Bild, damit der volle Takt realistisch ist
/** Übliche Bildwiederholraten von TV-Ausgängen; eine Messung wird auf die nächste davon gerundet. */
export const REFRESH_RATES = [24, 25, 30, 48, 50, 60, 72, 75, 90, 100, 120, 144];
export const STORE_KEY = 'silvester-arena.perf';
const STAGE_W = 1920;
const STAGE_H = 1080;

export class PerfGovernor {
  /**
   * @param {{storage?: Storage|null, device?: string, auto?: boolean, forced?: number|null,
   *   display?: () => number}} o display: Gerätepixel je Bühnenpixel (TV-Einpassung × devicePixelRatio)
   */
  constructor({ storage = null, device = '', auto = true, forced = null, display = () => 1 } = {}) {
    this.storage = storage;
    this.device = device;
    this.auto = auto && forced == null;
    this.display = display;
    this.manualEco = false;
    this.listeners = new Set();
    this.level = 0;
    this.floor = 0; // beste erlaubte Stufe (nach gescheitertem Hochstufen)
    this.ladders = {}; // Kür je Spiel: { steps, ratio, ms, down: Schritte unter dem Schönsten, failed } (gilt nur auf Stufe 0)
    this.ladder = null; // Kür, die gerade zu sehen ist
    this.played = null; // … und die des laufenden Spiels, auch wenn sie schon abgeräumt ist
    this.build = null;
    this.storedBuild = null;
    this.upgradedTo = null; // gerade hochgestuft → scheitert diese Stufe im nächsten Spiel, wird sie gesperrt
    this.inGame = false;
    this.refresh = DEFAULT_REFRESH; // gemessene Bildwiederholrate (Hz), siehe setRefresh
    this.resetWindow();
    this.resetGame(0);
    this.fpsNow = 0;
    if (forced != null) this.level = clampLevel(forced);
    else this.load();
  }

  // ---- Abfrage-API für Spiele ----
  get scale() {
    return LEVELS[this.level].scale;
  }

  get fps() {
    return LEVELS[this.level].fps;
  }

  /** Effekte reduzieren: Automatik ab Stufe 1 oder Einstellung der Spielleitung. */
  get eco() {
    return this.manualEco || LEVELS[this.level].eco;
  }

  /** Partikelzahl für die aktuelle Stufe (mindestens 1, wenn überhaupt welche gewünscht sind). */
  particles(n) {
    if (!(n > 0)) return 0;
    const f = Math.min(LEVELS[this.level].particles, this.manualEco ? 0.6 : 1);
    return Math.max(1, Math.round(n * f));
  }

  /** Interne Canvas-Auflösung relativ zu den logischen Spielkoordinaten (≤ 1: nie mehr als 1920×900). */
  resolution({ scaled = true } = {}) {
    const d = Math.min(1, Math.max(0.25, this.display() || 1));
    return d * (scaled ? this.scale : 1);
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Abstufen unter / Hochstufen ab so vielen FPS (relativ zur Bildwiederholrate, höchstens 60 Hz als Maßstab –
   *  ein 120-Hz-Ausgang darf ein flüssiges 80-FPS-Spiel nicht abstufen). */
  get downFps() {
    return Math.min(this.refresh, 60) * DOWN_RATIO;
  }

  get upFps() {
    return Math.min(this.refresh, 60) * UP_RATIO;
  }

  /** Gemessene Bildwiederholrate des Ausgangs (Hz, aus refreshFromIntervals); ungültig → bleibt. */
  setRefresh(hz) {
    if (Number.isFinite(hz) && hz >= 20 && hz <= 240) this.refresh = hz;
  }

  // ---- Messung (aus der Spiel-Schleife) ----
  resetWindow() {
    this.win = []; // Zeitstempel gezeichneter Bilder im Fenster
    this.extrasSlow = null; // seit wann es mit Kür zäh läuft
  }

  resetGame(t) {
    this.game = { since: t, frames: 0, ticks: 0, work: 0, last: null, lastTick: null, time: 0, tickTime: 0 };
  }

  beginGame(t = 0) {
    this.inGame = true;
    this.played = this.ladder;
    this.resetWindow();
    this.resetGame(t);
  }

  /** Spiel vorbei: ggf. eine Stufe hoch (nur hier – nie mitten im Spiel). */
  endGame() {
    if (!this.inGame) return;
    this.inGame = false;
    const g = this.game;
    this.resetWindow();
    // diese Stufe hat ein ganzes Spiel gehalten (nur wenn lange genug gespielt) → keine Sperre mehr
    if (this.upgradedTo === this.level && g.time >= UP_MIN_MS) this.upgradedTo = null;
    if (this.auto && this.level === 0) return void this.retryExtras(g);
    if (!this.auto) return;
    const target = this.level - 1;
    if (target < this.floor || g.time < UP_MIN_MS) return;
    const fps = (g.frames * 1000) / g.time;
    const smooth = this.fps < 60
      ? (g.ticks * 1000) / Math.max(1, g.tickTime) >= this.upFps && g.work / Math.max(1, g.frames) <= UP_WORK_MS
      : fps >= this.upFps;
    if (!smooth) return;
    this.upgradedTo = target;
    this.setLevel(target);
  }

  /**
   * Spiel mit Kür beginnt (true) oder endet (false).
   * @param {{name?:string, steps?:number, ratio?:number, ms?:number}} [o] steps: So oft lässt sich die Kür verkleinern;
   *   ratio, ms: Bleibt die Bildrate so lange am Stück unter diesem Anteil, geht es einen Schritt hinunter
   */
  wantExtras(on, { name = DEFAULT_EXTRAS, ...how } = {}) {
    this.ladder = on ? Object.assign(this.extrasOf(name), how) : null;
    if (on) this.played = this.ladder;
    this.resetWindow();
  }

  extrasOf(name) {
    if (!this.ladders[name]) this.ladders[name] = { steps: 1, ratio: EXTRAS_RATIO, ms: EXTRAS_MS, down: 0, failed: 0 };
    return this.ladders[name];
  }

  /** Wie viele Schritte unter dem Schönsten soll die Kür dieses Spiels bleiben? */
  stepsDown(name) {
    return this.extrasOf(name).down;
  }

  /** Kürzel für Spiele mit nur einem Schritt (Minigolf). */
  get extras() {
    return this.stepsDown(DEFAULT_EXTRAS) === 0;
  }

  get extrasFailed() {
    return this.extrasOf(DEFAULT_EXTRAS).failed;
  }

  dropExtras() {
    this.ladder.down++;
    this.ladder.failed++;
    this.save();
  }

  /** Lief ein ganzes Spiel mit weniger Kür rund, darf der nächste Schritt noch einmal zeigen, ob er geht. */
  retryExtras(g) {
    const l = this.played ?? this.extrasOf(DEFAULT_EXTRAS);
    if (!l.down || l.failed >= EXTRAS_TRIES * l.steps || g.time < UP_MIN_MS) return;
    if ((g.frames * 1000) / g.time >= this.upFps) l.down--;
  }

  /** Jeder requestAnimationFrame-Takt (auch übersprungene Bilder im 30-FPS-Takt). */
  tick(t) {
    const g = this.game;
    if (g.lastTick != null && t - g.lastTick < GAP_MS) {
      g.ticks++;
      g.tickTime += t - g.lastTick;
    }
    g.lastTick = t;
  }

  /** Ein gezeichnetes Spielbild zur Zeit t (ms); work = Rechenzeit der Schleife in ms. */
  frame(t, work = 0) {
    const g = this.game;
    if (g.last != null && t - g.last < GAP_MS) {
      g.frames++;
      g.time += t - g.last;
      g.work += work;
    }
    g.last = t;
    const w = this.win;
    if (w.length && t - w[w.length - 1] >= GAP_MS) w.length = 0; // Pause/Hänger: neu anfangen
    w.push(t);
    while (w.length > 2 && t - w[1] >= WINDOW_MS) w.shift();
    const span = t - w[0];
    if (span > 0) this.fpsNow = ((w.length - 1) * 1000) / span;
    if (!this.auto || this.level >= MAX_LEVEL || span < WINDOW_MS) return;
    const l = this.ladder;
    if (l && l.down < l.steps && this.level === 0) {
      if (this.fpsNow >= Math.min(this.refresh, 60) * l.ratio) return void (this.extrasSlow = null);
      // ein einzelner Hänger (Bahnwechsel) steckt nur ein Fenster lang in der Messung – der zählt nicht
      if (this.extrasSlow === null) this.extrasSlow = t;
      if (t - this.extrasSlow < l.ms) return;
      this.dropExtras();
      this.resetWindow();
      this.resetGame(t);
      return;
    }
    if (this.fpsNow < this.downFps) {
      // gerade erst hochgestuft und schon wieder zu langsam → diese Stufe künftig auslassen
      if (this.upgradedTo === this.level) this.floor = this.level + 1;
      this.upgradedTo = null;
      this.setLevel(this.level + 1);
      this.resetWindow();
      this.resetGame(t);
    }
  }

  /** Pause (Spieluhr steht, App im Hintergrund): Lücke nicht als langsames Bild werten. */
  pause() {
    this.resetWindow();
    this.game.last = null;
    this.game.lastTick = null;
  }

  // ---- Stufe setzen / merken ----
  setLevel(level) {
    level = clampLevel(level);
    if (level === this.level) return;
    this.level = level;
    this.save();
    for (const fn of this.listeners) fn(level);
  }

  /** Build-Kennung des Servers (/api/info): nach einem App-Update gilt die gemerkte Stufe nicht mehr. */
  setBuild(build) {
    if (!build || build === this.build) return;
    this.build = build;
    if (this.auto && this.storedBuild != null && this.storedBuild !== build) {
      this.floor = 0;
      for (const l of Object.values(this.ladders)) l.down = l.failed = 0;
      this.upgradedTo = null;
      this.storedBuild = build;
      this.setLevel(0);
    }
    this.storedBuild = build;
    this.save();
  }

  load() {
    try {
      const s = JSON.parse(this.storage?.getItem(STORE_KEY) || 'null');
      if (!s || s.device !== this.device) return;
      this.level = clampLevel(s.level);
      this.floor = clampLevel(s.floor ?? 0);
      for (const [name, [down, failed, steps]] of Object.entries(s.extras ?? { [DEFAULT_EXTRAS]: [1, s.extrasFailed ?? 0, 1] })) {
        // nach einem Neustart noch einmal von vorn, bis die Versuche aufgebraucht sind
        Object.assign(this.extrasOf(name), { steps, failed, down: failed >= EXTRAS_TRIES * steps ? down : 0 });
      }
      this.storedBuild = s.build ?? null;
    } catch {
      /* Standardwerte */
    }
  }

  save() {
    if (!this.auto) return;
    try {
      this.storage?.setItem(STORE_KEY, JSON.stringify({ device: this.device, build: this.storedBuild ?? null, level: this.level, floor: this.floor, extras: Object.fromEntries(Object.entries(this.ladders).map(([k, l]) => [k, [l.down, l.failed, l.steps]])) }));
    } catch {
      /* nur Sitzung */
    }
  }

  describe() {
    return `Stufe ${this.level} (${LEVELS[this.level].name})${this.auto ? '' : ' fest'}${this.floor ? `, höchstens ${this.floor}` : ''}${this.manualEco ? ', Effekte manuell reduziert' : ''}`;
  }
}

/**
 * Bildwiederholrate aus requestAnimationFrame-Abständen (ms), gemessen außerhalb der Spiele.
 * busy (optional) = je Bild, wie weit der Hauptthread beim Messaufruf schon im Bild steckte (ms).
 * Gerundet auf die nächste übliche Rate. Keine verlässliche Messung → null (dann bleibt der alte Wert):
 *  - zu wenige oder unregelmäßige Abstände (weniger als 3/4 nahe am Median),
 *  - Median passt zu keiner üblichen Rate,
 *  - der Hauptthread ist ausgelastet (lange Bilder kommen dann von der Last, nicht vom Ausgang).
 */
export function refreshFromIntervals(intervals, busy = []) {
  const xs = intervals.filter((x) => x > 2 && x < 100).sort((a, b) => a - b);
  if (xs.length < 20) return null;
  const median = xs[Math.floor(xs.length / 2)];
  if (xs.filter((x) => Math.abs(x - median) <= median * 0.1).length < xs.length * 0.75) return null;
  const load = [...busy].sort((a, b) => a - b)[Math.floor(busy.length / 2)] ?? 0;
  if (load > median * 0.4) return null;
  const hz = 1000 / median;
  const best = REFRESH_RATES.reduce((x, y) => (Math.abs(y - hz) < Math.abs(x - hz) ? y : x));
  return Math.abs(best - hz) / best <= 0.06 ? best : null;
}

function clampLevel(n) {
  const v = Math.round(Number(n));
  return Number.isFinite(v) ? Math.max(0, Math.min(MAX_LEVEL, v)) : 0;
}

/**
 * Canvas auf die interne Auflösung k bringen (logische Größe w×h bleibt das Koordinatensystem).
 * Setzt die Grundtransformation – am Anfang jedes Bildes aufrufen. Gibt den Kontext zurück.
 */
export function sizeCanvas(canvas, w, h, k = perf.resolution(), g = canvas.getContext('2d')) {
  const cw = Math.max(1, Math.round(w * k));
  const ch = Math.max(1, Math.round(h * k));
  if (canvas.width !== cw || canvas.height !== ch) {
    canvas.width = cw;
    canvas.height = ch;
  }
  g.setTransform(cw / w, 0, 0, ch / h, 0, 0);
  return g;
}

// ---- Gemeinsame Instanz der TV-Seite ----
function browserGovernor() {
  if (typeof window === 'undefined' || typeof location === 'undefined') return new PerfGovernor({ auto: false });
  const q = new URLSearchParams(location.search).get('perf');
  const forced = q != null && /^[0-3]$/.test(q) ? Number(q) : null;
  let storage = null;
  try {
    storage = window.localStorage;
  } catch {
    /* gesperrt */
  }
  const display = () => Math.min(innerWidth / STAGE_W, innerHeight / STAGE_H) * (devicePixelRatio || 1);
  const device = `${navigator.userAgent}|${screen.width}x${screen.height}|${innerWidth}x${innerHeight}@${devicePixelRatio}`;
  const auto = q === 'auto' || (forced == null && !navigator.webdriver);
  return new PerfGovernor({ storage, device, auto, forced, display });
}

export const perf = browserGovernor();

/**
 * Selbst gemessene Rate (nicht vom Gerät gemeldet) nach unten bei 50 Hz begrenzen: ein ausgelasteter
 * Browser zeichnet gleichmäßig mit 30 FPS und sähe sonst aus wie ein 30-Hz-Ausgang – er stufte dann nie ab.
 */
export function measuredRefresh(hz) {
  return hz ? Math.max(50, hz) : null;
}

/**
 * Bildwiederholrate messen (Median der rAF-Abstände über ~1 s) – nur außerhalb der Spiele, damit die
 * Spiellast die Messung nicht verfälscht. Beim Start und nach jeder Rückkehr aus dem Hintergrund.
 * Die Android-App meldet die Rate des Display-Modus direkt (window.__arenaRefresh) – die gilt dann.
 */
function measureRefresh(governor) {
  if (typeof requestAnimationFrame !== 'function' || typeof document === 'undefined') return;
  let running = false;
  let fromDevice = false;
  globalThis.__arenaRefresh = (hz) => {
    if (!(Number.isFinite(Number(hz)) && Number(hz) >= 20)) return;
    fromDevice = true;
    governor.setRefresh(Math.round(Number(hz) * 100) / 100);
  };
  const run = () => {
    if (fromDevice || running || document.visibilityState === 'hidden') return;
    if (governor.inGame) return void setTimeout(run, 15_000); // später zwischen zwei Spielen
    running = true;
    const gaps = [];
    const busy = [];
    let last = null;
    const start = performance.now();
    const step = (t) => {
      busy.push(Math.max(0, performance.now() - t));
      if (last != null) gaps.push(t - last);
      last = t;
      if (fromDevice || governor.inGame || document.visibilityState === 'hidden') {
        running = false;
        if (governor.inGame) setTimeout(run, 15_000);
        return;
      }
      if (t - start < 1200) return void requestAnimationFrame(step);
      running = false;
      const hz = measuredRefresh(refreshFromIntervals(gaps, busy));
      if (hz) governor.setRefresh(hz);
    };
    requestAnimationFrame(step);
  };
  setTimeout(run, 500);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') setTimeout(run, 500); });
}
if (typeof window !== 'undefined') measureRefresh(perf);

// ---- Debug: kleine FPS-Anzeige in der Ecke (tv/?debug=1) ----
export function showPerfBadge(parent = document.getElementById('app')) {
  if (!parent || document.getElementById('perf-badge')) return;
  const el = document.createElement('div');
  el.id = 'perf-badge';
  parent.append(el);
  let n = 0;
  let since = performance.now();
  let rafFps = 0;
  const count = () => {
    n++;
    requestAnimationFrame(count);
  };
  requestAnimationFrame(count);
  setInterval(() => {
    const now = performance.now();
    rafFps = Math.round((n * 1000) / (now - since));
    n = 0;
    since = now;
    const k = perf.resolution();
    const fps = perf.inGame ? `Spiel ${Math.round(perf.fpsNow)} FPS` : `${rafFps} FPS`;
    el.textContent = `${fps} (${perf.refresh} Hz) · Stufe ${perf.level}${perf.auto ? '' : ' (fest)'}${perf.eco ? ' · Eco' : ''} · Canvas ${Math.round(1920 * k)}×${Math.round(900 * k)}`;
  }, 500);
}
