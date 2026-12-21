// Korkenknall – Testhilfe für test/kork-render.test.mjs: Die TV-Seite (tv.js + render.js) wird mit einer
// Attrappe für Canvas/DOM Bild für Bild durchgespielt. Gleicher Startwert + gleiche Eingaben müssen dieselben
// Treffer, Punkte und dieselbe Dauer ergeben – mit und ohne Zeichnen, bei 60 und 20 Bildern pro Sekunde, im
// Sparmodus und mit voller Grafik. Die Darstellung zieht keine Zahl aus dem Spiel-Zufall (Math.random).

// ---- Attrappen: 2D-Kontext, der nur mitschreibt, und ein minimales document ----
export function fakeContext(log) {
  const state = { globalAlpha: 1, font: '10px sans-serif' };
  return new Proxy(state, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'measureText') return (s) => ({ width: String(s).length * 10 });
      if (k === 'canvas') return { width: 100, height: 100 };
      return (...args) => {
        if (log) log.push([k, ...args]);
      };
    },
    set(t, k, v) {
      t[k] = v;
      return true;
    },
  });
}
export function fakeCanvas(w = 100, h = 100, log = null) {
  const ctx = fakeContext(log);
  return { width: w, height: h, style: {}, getContext: () => ctx, isConnected: true };
}
export function installDom({ eco = false, reduce = false } = {}) {
  const prev = { document: globalThis.document, OffscreenCanvas: globalThis.OffscreenCanvas, matchMedia: globalThis.matchMedia };
  globalThis.document = {
    createElement: () => Object.assign(fakeCanvas(), { remove() {}, className: '', innerHTML: '' }),
    body: { classList: { contains: (c) => c === 'eco' && eco } },
  };
  globalThis.OffscreenCanvas = class {
    constructor(w, h) {
      Object.assign(this, fakeCanvas(w, h));
    }
  };
  globalThis.matchMedia = (q) => ({ matches: reduce && q.includes('reduced-motion') });
  return () => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete globalThis[k];
      else globalThis[k] = v;
    }
  };
}
const seeded = (seed) => {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
};

const PLAYERS = ['a', 'b', 'c', 'd'].map((id, i) => ({ id, name: `Spieler${i}`, color: ['#FF7A3D', '#2ED3E6', '#FF5FA2', '#B38CFF'][i] }));
/** Vier gleichzeitige Schüsse, sich kreuzende Bahnen, äußerste Winkel (flach links/rechts, senkrecht). */
const ANGLES = [[-0.05, -1.2, -1.95, -Math.PI + 0.05], [-1.57, -2.4, -0.7, -1.0], [-Math.PI, 0, -1.3, -1.85]];

/**
 * Ganze Partie durchspielen. draw = Bild zeichnen (sonst nur Logik), fps = Bildrate, gameRng = eigener
 * Zufall der Logik (sonst Math.random wie im Spiel). Ergebnis: Ereignisse, Punkte, Statistik, Dauer.
 */
export async function play({ draw = true, fps = 60, eco = false, reduce = false, gameRng = true, season = false } = {}) {
  const restore = installDom({ eco, reduce });
  const realRandom = Math.random;
  Math.random = seeded(4711);
  try {
    const { default: def } = await import('../web/games/kork/tv.js');
    const { KorkGame } = await import('../web/games/kork/logic.js');
    const noop = () => {};
    const ctx = {
      players: PLAYERS,
      options: { time: 60 },
      season,
      finish: noop,
      send: noop,
      isConnected: () => false,
      after: () => noop,
      sound: new Proxy({}, { get: () => noop }),
    };
    const game = def.create(ctx);
    game.logic = new KorkGame({ players: PLAYERS, duration: 60, rng: gameRng ? seeded(99) : Math.random });
    // was buildDom() sonst anlegt
    game.root = { dataset: {} };
    game.refs = { banners: { children: [], appendChild: noop } };
    game.fgCanvas = fakeCanvas(1920, 992);
    game.fg = game.fgCanvas.getContext('2d');
    game.bottleImg = Object.fromEntries(PLAYERS.map((p) => [p.id, fakeCanvas(128, 262)]));
    game.stage = 'play';
    if (!draw) game.draw = noop;
    const log = [];
    const update = game.logic.update.bind(game.logic);
    game.logic.update = (dt) => {
      const ev = update(dt);
      for (const e of ev) log.push(`${e.type}:${e.id}:${e.kind ?? ''}:${e.points ?? e.lost ?? ''}`);
      return ev;
    };
    const dt = 1 / fps;
    let t = 0;
    let frames = 0;
    let shot = 0;
    while (game.stage === 'play' && frames < fps * 70) {
      const now = game.logic.t;
      // alle 0,9 s schießen alle vier gleichzeitig (Zielen vorher wie am Handy)
      if (now >= shot * 0.9) {
        const set = ANGLES[shot % ANGLES.length];
        PLAYERS.forEach((p, i) => game.onMessage(p.id, { action: 'aim', angle: set[i], power: 0.5 }));
        PLAYERS.forEach((p, i) => game.onMessage(p.id, { action: 'shoot', angle: set[i], power: 0.55 + 0.15 * ((shot + i) % 3) }));
        shot++;
      }
      t += dt;
      game.frame(dt, t);
      frames++;
    }
    const b = game.logic.bottles;
    return { log, scores: b.map((x) => x.score), stats: b.map((x) => x.stats), t: Math.round(game.logic.t * 1000), stage: game.stage };
  } finally {
    Math.random = realRandom;
    restore();
  }
}
