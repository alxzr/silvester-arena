// Bleigießen in 3D: Von vorn hat die Figur denselben Umriss wie die 2D-Figur auf den Handys, das Netz ist heil, der Tisch
// lässt sich bauen und ganz wieder freigeben – und wo 3D nicht geht, bleibt es ohne Unterbrechung bei 2D.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeShape } from '../web/games/blei/shape.js';
import { STEP, cast, castSteps } from '../web/games/blei/3d/cast.js';
import { allowed, noteLoss, openSurface, renderWidth, wish } from '../web/games/blei/3d/support.js';
import { makeRng } from '../web/shared/util.js';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../web');
const read = (p) => fs.readFileSync(path.join(WEB, p), 'utf8');
const rng = makeRng(2027);
const SEEDS = [1, 7, 1234, ...Array.from({ length: 57 }, () => Math.floor(rng() * 2 ** 31))];

let D;
let realDocument;
before(async () => {
  realDocument = globalThis.document;
  const g = new Proxy({}, { get: (_, k) => (/Gradient$/.test(k) ? () => ({ addColorStop() {} }) : () => {}), set: () => true });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => g }) };
  D = { ...(await import('../web/games/blei/3d/scene.js')), ...(await import('../web/games/blei/3d/view.js')), ...(await import('../web/games/blei/3d/looks.js')) };
  D.T = await import('../web/vendor/three.module.min.js');
});
after(() => {
  globalThis.document = realDocument;
});

const N = 400; // Vergleichsbild: 1 Bildpunkt = 1 SVG-Einheit

/** 2D-Figur nachgerechnet wie im SVG-Filter (shape.js): Kreise, Weichzeichner 7, Rampe 30 a − 13. Ohne Tintenrand. */
function flatFigure(seed) {
  const a = new Float32Array(N * N);
  for (const [cx, cy, r] of makeShape(seed).circles) {
    for (let y = Math.max(0, Math.floor(cy - r - 1)); y <= Math.min(N - 1, cy + r + 1); y++) {
      for (let x = Math.max(0, Math.floor(cx - r - 1)); x <= Math.min(N - 1, cx + r + 1); x++) {
        a[y * N + x] = Math.max(a[y * N + x], Math.min(1, Math.max(0, r - Math.hypot(x + 0.5 - cx, y + 0.5 - cy) + 0.5)));
      }
    }
  }
  const w = Array.from({ length: 43 }, (_, i) => Math.exp(-((i - 21) ** 2) / 98));
  const sum = w.reduce((s, v) => s + v);
  const pass = (from, dx, dy) => {
    const to = new Float32Array(N * N);
    for (let y = 21; y < N - 21; y++) {
      for (let x = 21; x < N - 21; x++) {
        let v = 0;
        for (let i = -21; i <= 21; i++) v += (from[(y + i * dy) * N + x + i * dx] ?? 0) * w[i + 21];
        to[y * N + x] = v / sum;
      }
    }
    return to;
  };
  // Rand auffüllen, damit nichts abgeschnitten wird: Figuren halten 30 Einheiten Abstand
  return pass(pass(a, 1, 0), 0, 1).map((v) => (30 * v - 13 > 0.5 ? 1 : 0));
}

/** Netz so, wie die Kamera es von vorn sieht (mit Perspektive), als Bild. */
function frontView(shape, dist = 1600 / D.FIGURE_SCALE) {
  const out = new Float32Array(N * N);
  const p = shape.position;
  const at = (i) => {
    const k = dist / (dist - p[i * 3 + 2]);
    return [200 + p[i * 3] * k, 200 - p[i * 3 + 1] * k];
  };
  for (let t = 0; t < shape.index.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((q) => at(shape.index[t + q]));
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (Math.abs(area) < 1e-9) continue;
    for (let y = Math.floor(Math.min(a[1], b[1], c[1])); y <= Math.max(a[1], b[1], c[1]); y++) {
      for (let x = Math.floor(Math.min(a[0], b[0], c[0])); x <= Math.max(a[0], b[0], c[0]); x++) {
        const [px, py] = [x + 0.5, y + 0.5];
        const u = ((b[0] - px) * (c[1] - py) - (c[0] - px) * (b[1] - py)) / area;
        const v = ((c[0] - px) * (a[1] - py) - (a[0] - px) * (c[1] - py)) / area;
        if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) out[y * N + x] = 1;
      }
    }
  }
  return out;
}

/** Größter Abstand eines gesetzten Punkts in a zum nächsten gesetzten in b (bis 8). */
function reach(a, b) {
  let worst = 0;
  for (let y = 8; y < N - 8; y++) {
    for (let x = 8; x < N - 8; x++) {
      if (!a[y * N + x] || b[y * N + x]) continue;
      let d = 9;
      for (let j = -8; j <= 8; j++) for (let i = -8; i <= 8; i++) if (b[(y + j) * N + x + i]) d = Math.min(d, Math.hypot(i, j));
      worst = Math.max(worst, d);
    }
  }
  return worst;
}

test('Vorderansicht: gleicher Umriss wie die 2D-Figur, bei 60 Zufallsfiguren', (t) => {
  let [least, far] = [1, 0];
  for (const seed of SEEDS) {
    const flat = flatFigure(seed);
    const solid = frontView(cast(seed));
    let [both, any] = [0, 0];
    for (let k = 0; k < flat.length; k++) {
      both += flat[k] && solid[k];
      any += flat[k] || solid[k];
    }
    least = Math.min(least, both / any);
    assert.ok(both / any > 0.975, `Figur ${seed}: nur ${((both / any) * 100).toFixed(1)} % Deckung`);
    // Nichts fehlt; darüber hinaus ragt höchstens eine Perle (Tropfen, von dem in 2D nur der Tintenrand bleibt: 5 Einheiten)
    const [missing, extra] = [reach(flat, solid), reach(solid, flat)];
    far = Math.max(far, missing);
    assert.ok(missing <= 2, `Figur ${seed}: ${missing.toFixed(1)} Einheiten fehlen`);
    assert.ok(extra <= 6 || extra === 9, `Figur ${seed}: ${extra.toFixed(1)} Einheiten zu viel`);
  }
  t.diagnostic(`kleinste Deckung ${(least * 100).toFixed(2)} %, größte Lücke ${far.toFixed(2)} von 400 Einheiten`);
});

test('Netz: geschlossen, heil, nicht zu groß – und jeder Seed gibt immer dieselbe Figur', () => {
  for (const seed of SEEDS) {
    const s = cast(seed);
    for (const v of [...s.position, ...s.normal]) if (!Number.isFinite(v)) assert.fail(`Figur ${seed}: kaputte Ecke`);
    assert.ok(s.index.length / 3 < 32_000, `Figur ${seed}: ${s.index.length / 3} Dreiecke`);
    assert.ok(s.position.length / 3 < 65_536);
    // geschlossen: jede Kante gehört zu genau zwei Dreiecken mit gegenläufigem Umlauf
    const edges = new Map();
    for (let t = 0; t < s.index.length; t += 3) for (let q = 0; q < 3; q++) {
      const [a, b] = [s.index[t + q], s.index[t + ((q + 1) % 3)]];
      edges.set(a * 65_536 + b, (edges.get(a * 65_536 + b) ?? 0) + 1);
    }
    for (const [key, n] of edges) {
      const [a, b] = [Math.floor(key / 65_536), key % 65_536];
      assert.ok(n === 1 && edges.get(b * 65_536 + a) === 1, `Figur ${seed}: offene Kante`);
    }
    let [front, back] = [0, 0];
    for (let i = 2; i < s.position.length; i += 3) [front, back] = [Math.max(front, s.position[i]), Math.min(back, s.position[i])];
    assert.ok(front > 12 && front < 70 && back < -2 && back >= -s.depth - 0.01, `Figur ${seed}: Dicke ${back.toFixed()}…${front.toFixed()}`);
  }
  assert.deepEqual(cast(99).position, cast(99).position);
  assert.equal(cast(99).metal, makeShape(99).metal);
});

test('Formberechnung lässt sich auf viele Bilder verteilen', () => {
  const steps = castSteps(5);
  let n = 1;
  while (!steps.next().done) n++;
  assert.ok(n >= 15, `nur ${n} Schritte`);
  assert.equal(STEP, 3);
});

test('Schwenk: nie weiter als 25°, beide Seiten, immer wieder zurück in die Vorderansicht', () => {
  let [min, max, front] = [0, 0, 0];
  let last = D.swing(0);
  assert.equal(last, 0);
  for (let t = 0; t < 60; t += 1 / 60) {
    const a = D.swing(t);
    assert.ok(Math.abs(a - last) < 0.01, 'kein Sprung');
    last = a;
    [min, max] = [Math.min(min, a), Math.max(max, a)];
    if (Math.abs(a) < 0.01) front++;
  }
  assert.ok(Math.abs(max - D.SWING) < 1e-3 && Math.abs(min + D.SWING) < 1e-3);
  assert.ok(front / 3600 > 0.33, 'ein Drittel der Zeit ganz von vorn');
});

test('Tisch: beide Fassungen lassen sich bauen, bleiben sparsam und geben alles wieder frei', () => {
  const { T } = D;
  for (const season of [true, false]) {
    const k = new D.Kitchen(season);
    let live = 0;
    let calls = 0;
    let triangles = 0;
    const seen = new Set();
    for (const t of [-0.3, 0.2, 0.8, 1.2, 1.7, 2.5, 6]) {
      k.pour(t, t);
      k.flicker(t);
    }
    k.posePlate(new T.Vector3(0, 350, 0), 1, 0.1, 0.3, 17);
    k.root.traverse((o) => {
      for (const v of [o.geometry, o.material, o.material?.map, o.material?.matcap, o.material?.uniforms?.uMap?.value]) {
        if (!v || seen.has(v)) continue;
        seen.add(v);
        live++;
        v.addEventListener('dispose', () => live--);
      }
      if (!o.geometry) return;
      calls++;
      const g = o.geometry;
      triangles += ((g.index ?? g.attributes.position).count / 3) * (o.isInstancedMesh ? o.count : 1);
      for (const v of g.attributes.position.array) if (!Number.isFinite(v)) assert.fail(`kaputte Ecke in ${o.type}`);
    });
    assert.ok(calls <= 24, `${calls} Zeichenaufrufe`);
    assert.ok(triangles < 40_000, `${triangles} Dreiecke`);
    k.dispose();
    assert.equal(live, 0, 'alles freigegeben');
    assert.equal(k.root.children.length, 0);
  }
});

test('Metallglanz: drei deutlich verschiedene Metalle, mit hellen Lichtern und dunklen Stellen', () => {
  const mean = [];
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
    const { metal } = makeShape(seed);
    if (mean.some((m) => m.key === metal.key)) continue;
    const m = D.withRgb(metal);
    let [sum, n, lo, hi] = [[0, 0, 0], 0, 1, 0];
    for (let y = -0.95; y < 1; y += 0.05) for (let x = -0.95; x < 1; x += 0.05) {
      if (x * x + y * y > 0.9) continue;
      const c = D.metalColor(m, x, y);
      const l = (c[0] + c[1] + c[2]) / 3;
      [lo, hi] = [Math.min(lo, l), Math.max(hi, l)];
      sum = sum.map((v, i) => v + c[i]);
      n++;
    }
    assert.ok(hi > 0.85 && lo < 0.3, `${metal.key}: ${lo.toFixed(2)}…${hi.toFixed(2)}`);
    mean.push({ key: metal.key, c: sum.map((v) => v / n) });
  }
  assert.equal(mean.length, 3);
  for (const a of mean) for (const b of mean) if (a !== b) assert.ok(Math.hypot(...a.c.map((v, i) => v - b.c[i])) > 0.12, `${a.key} und ${b.key} sehen gleich aus`);
});

test('Rückfall auf 2D: ohne WebGL, bei ?blei=2d, im Sparmodus, auf jeder Sparstufe und nach zwei verlorenen Kontexten', () => {
  const doc = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => null }) };
  assert.equal(openSurface(), null);
  globalThis.document = { createElement: () => ({ getContext: () => { throw new Error('kaputter Treiber'); } }) };
  assert.equal(openSurface(), null);
  globalThis.document = doc;
  assert.equal(wish('?blei=2d'), '2d');
  assert.equal(wish('?season=on&blei=3d'), '3d');
  assert.equal(wish('?blei=quatsch'), null);
  const perf = (o) => ({ eco: false, level: 0, resolution: () => 1, ...o });
  assert.equal(allowed(perf({ eco: true })), false);
  assert.equal(allowed(perf({ level: 1 })), false);
  assert.equal(renderWidth(perf(), 1920), 1280);
  assert.equal(renderWidth(perf({ resolution: () => 0.5 }), 1920), 960, 'nie mehr, als der Bildschirm zeigt');
  assert.equal(allowed(perf()), true);
  noteLoss();
  assert.equal(allowed(perf()), true, 'einmal darf es wieder versucht werden');
  noteLoss();
  assert.equal(allowed(perf()), false);
});

/** Statischer Modulgraph (dynamische import() zählen nicht mit). */
function graph(entry, seen = new Set()) {
  if (seen.has(entry)) return seen;
  seen.add(entry);
  const code = read(entry).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  for (const m of code.matchAll(/^\s*(?:import|export)\s[^'"`;]*?from\s*['"]([^'"]+)['"]|^\s*import\s*['"]([^'"]+)['"]/gm)) {
    graph(path.posix.normalize(path.posix.join(path.posix.dirname(entry), m[1] ?? m[2])), seen);
  }
  return seen;
}

test('three.js kommt erst mit dem Spiel am Fernseher, nie aufs Handy; dort bleibt die 2D-Figur', () => {
  const heavy = (g) => [...g].filter((f) => /three|blei\/3d\/(?!support)/.test(f));
  assert.deepEqual(heavy(graph('phone/main.js')), []);
  assert.deepEqual(heavy(graph('games/blei/phone.js')), []);
  assert.deepEqual(heavy(graph('tv/main.js')), []);
  assert.doesNotMatch(read('games/blei/phone.js'), /3d\/|three/);
  assert.match(read('games/blei/phone.js'), /shapeSvg/);
  assert.match(read('games/blei/tv.js'), /import\('\.\/3d\/view\.js'\)/);
  assert.ok(graph('games/blei/3d/view.js').has('vendor/three.module.min.js'));
});
