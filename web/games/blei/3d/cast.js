// Bleigießen in 3D: aus den Kreisen einer Figur (shape.js) wird ein Klumpen mit Dicke und runden Kanten.
// Reine Rechnung, ohne three.js und ohne DOM.
//
// 1. Umriss: dieselbe Rechnung wie der SVG-Filter der 2D-Figur – Kreise weichzeichnen, an einer Schwelle abschneiden.
//    Von vorn sehen Fernseher und Handy deshalb dieselbe Figur (test/blei-3d.test.mjs vergleicht beide).
// 2. Dicke: Über dem Umriss spannt sich eine Haut wie bei einem Kissen (Poisson-Gleichung, Rand auf Höhe 0). Ihre Wurzel
//    ist an jeder Kante rund: dicke Stellen wölben sich hoch, dünne Arme bleiben dünn.
// 3. Netz: Vorder- und Rückseite treffen sich genau auf dem Umriss, die Normalen laufen glatt über die Kante.
//
// Der Fernseher rechnet langsam, deshalb ist castSteps() ein Generator: Zwischen zwei Schritten darf ein Bild gezeichnet
// werden (view.js), cast() rechnet alles am Stück.
import { makeRng } from '../../../shared/util.js';
import { makeShape } from '../shape.js';

export const STEP = 3; // Maschenweite in SVG-Einheiten (Figur: 0…400)
const N = 400 / STEP + 1 | 0;
const SIGMA = 7; // feGaussianBlur in shape.js
const LEVEL = 0.45; // Mitte der Rampe „30 a − 13“ des SVG-Filters
const PEARL = 5.5;
const BACK = 0.3; // Rückseite flacher: Die Figur liegt auf dem Teller
const SWEEPS = 64;

/** Dicke über dem Wert der gespannten Haut (s = Wurzel): erst steil, dann immer flacher. */
const swell = (s) => (0.95 * s) / (1 + s / 130);
const swellSlope = (s) => 0.95 / (1 + s / 130) ** 2;

/** Alles auf einmal (Tests, oder wenn es eilt). */
export function cast(seed) {
  const steps = castSteps(seed);
  for (;;) {
    const s = steps.next();
    if (s.done) return s.value;
  }
}

/**
 * @returns {Generator<void, {position:Float32Array, normal:Float32Array, index:Uint16Array, depth:number, metal:object}>}
 *   Ecken in SVG-Einheiten um die Mitte (x nach rechts, y nach oben, z nach vorn); depth: Dicke nach hinten
 */
export function* castSteps(seed) {
  const { circles, metal } = makeShape(seed);
  const f = yield* outlineField(circles);
  yield;
  const skin = yield* stretchSkin(f);
  yield;
  return { ...(yield* mesh(f, skin, seed)), metal };
}

// ---------- 1. Umriss ----------
/** Deckung der Kreise auf dem Raster, weichgezeichnet und um die Schwelle verschoben: > 0 ist innen. */
function* outlineField(circles) {
  const a = new Float32Array(N * N);
  for (const [cx, cy, r] of circles) {
    const [x0, x1] = [Math.max(0, Math.floor((cx - r) / STEP)), Math.min(N - 1, Math.ceil((cx + r) / STEP))];
    const [y0, y1] = [Math.max(0, Math.floor((cy - r) / STEP)), Math.min(N - 1, Math.ceil((cy + r) / STEP))];
    for (let j = y0; j <= y1; j++) {
      for (let i = x0; i <= x1; i++) {
        const c = (r - Math.hypot(i * STEP - cx, j * STEP - cy)) / STEP + 0.5; // Deckung der Zelle
        const k = j * N + i;
        if (c > a[k]) a[k] = Math.min(1, c);
      }
    }
  }
  yield;
  const reach = Math.ceil((SIGMA * 3) / STEP);
  const w = Array.from({ length: reach + 1 }, (_, i) => Math.exp(-((i * STEP) ** 2) / (2 * SIGMA * SIGMA)));
  const sum = w.reduce((s, v, i) => s + (i ? 2 * v : v), 0);
  const b = new Float32Array(N * N);
  const out = new Float32Array(N * N);
  for (const [from, to, along, across] of [[a, b, 1, N], [b, out, N, 1]]) {
    for (let line = 0; line < N; line++) {
      for (let i = 0; i < N; i++) {
        const k = line * across + i * along;
        let v = from[k] * w[0];
        for (let d = 1; d <= reach; d++) v += ((i >= d ? from[k - d * along] : 0) + (i + d < N ? from[k + d * along] : 0)) * w[d];
        to[k] = v / sum;
      }
      if (line % 34 === 33) yield;
    }
  }
  for (let k = 0; k < out.length; k++) out[k] -= LEVEL;
  // Winzige Tropfen, die der Filter fast ganz verschluckt: In 2D bleibt ein Klecks von der Größe des Tintenrands stehen,
  // hier eine kleine Perle.
  for (const [cx, cy] of circles) {
    const f = out[Math.round(cy / STEP) * N + Math.round(cx / STEP)];
    if (f < -0.03 || f > 0.1) continue;
    const lone = [[1, 0], [0.7, 0.7], [0, 1], [-0.7, 0.7], [-1, 0], [-0.7, -0.7], [0, -1], [0.7, -0.7]]
      .every(([dx, dy]) => (out[Math.round((cy + dy * 13) / STEP) * N + Math.round((cx + dx * 13) / STEP)] ?? -1) < -0.15);
    if (!lone) continue; // Spitze eines dünnen Arms
    for (let j = Math.ceil((cy - PEARL) / STEP); j * STEP < cy + PEARL; j++) {
      for (let i = Math.ceil((cx - PEARL) / STEP); i * STEP < cx + PEARL; i++) {
        out[j * N + i] = Math.max(out[j * N + i], 0.03 * (PEARL - Math.hypot(i * STEP - cx, j * STEP - cy)));
      }
    }
  }
  return out;
}

// ---------- 2. Haut ----------
/**
 * Δu = −4 im Umriss, u = 0 auf der Kante. Die Kante liegt zwischen den Rasterpunkten; ihr Abstand geht in die Gewichte
 * ein, sonst gäbe es Treppen. Wurzel aus u ist über einem Kreis genau eine Halbkugel.
 */
function* stretchSkin(f) {
  const nodes = [];
  for (let k = 0; k < f.length; k++) if (f[k] > 0) nodes.push(k);
  const n = nodes.length;
  const gaps = new Float32Array(n * 4); // Abstand zum Nachbarn oder zur Kante: links, rechts, oben, unten
  const weights = new Float32Array(n * 4);
  const sides = [-1, 1, -N, N];
  for (let q = 0; q < n; q++) {
    const k = nodes[q];
    for (let s = 0; s < 4; s++) {
      const o = f[k + sides[s]];
      gaps[q * 4 + s] = o > 0 ? STEP : STEP * Math.max(0.08, f[k] / (f[k] - o));
    }
    const [l, r, t, b] = gaps.subarray(q * 4, q * 4 + 4);
    const total = 2 / (l * r) + 2 / (t * b);
    weights.set([2 / (l * (l + r) * total), 2 / (r * (l + r) * total), 2 / (t * (t + b) * total), 2 / (b * (t + b) * total)], q * 4);
    if (q % 600 === 599) yield;
  }
  const source = new Float32Array(n);
  for (let q = 0; q < n; q++) {
    const [l, r, t, b] = gaps.subarray(q * 4, q * 4 + 4);
    source[q] = 4 / (2 / (l * r) + 2 / (t * b));
  }
  yield;
  const u = new Float32Array(f.length);
  for (let sweep = 0; sweep < SWEEPS; sweep++) {
    for (let q = 0; q < n; q++) {
      const k = nodes[q];
      const w = q * 4;
      const v = u[k - 1] * weights[w] + u[k + 1] * weights[w + 1] + u[k - N] * weights[w + 2] + u[k + N] * weights[w + 3] + source[q];
      u[k] += (v - u[k]) * 1.8;
      if (u[k] < 0) u[k] = 0;
    }
    if (sweep % 3 === 2) yield;
  }
  return { u, nodes, gaps };
}

/** Schlieren im Guss: weiche, verzogene Wellen – Wert und Steigung. */
function ripples(seed) {
  const rng = makeRng(seed ^ 0x5bd1e995);
  const waves = [[0.055, 1.7], [0.085, 1.0], [0.16, 0.34]].map(([freq, amp]) => {
    const a = rng() * Math.PI * 2;
    return { x: Math.cos(a) * freq, y: Math.sin(a) * freq, amp, p: rng() * 6.3, q: rng() * 6.3 };
  });
  return (x, y, out) => {
    out[0] = out[1] = out[2] = 0;
    for (const w of waves) {
      const bend = Math.sin(x * w.y * 0.7 - y * w.x * 0.7 + w.q);
      const bendSlope = Math.cos(x * w.y * 0.7 - y * w.x * 0.7 + w.q) * 1.6 * 0.7;
      const arg = x * w.x + y * w.y + w.p + 1.6 * bend;
      const c = Math.cos(arg) * w.amp;
      out[0] += Math.sin(arg) * w.amp;
      out[1] += c * (w.x + bendSlope * w.y);
      out[2] += c * (w.y - bendSlope * w.x);
    }
    return out;
  };
}

// ---------- 3. Netz ----------
function* mesh(f, { u, nodes, gaps }, seed) {
  const front = new Int32Array(f.length).fill(-1); // Rasterpunkt → Ecke der Vorderseite; Rückseite = +1
  const position = [];
  const normal = [];
  const push = (gx, gy, z, nx, ny, nz) => {
    const l = Math.hypot(nx, ny, nz) || 1;
    position.push(gx - 200, 200 - gy, z);
    normal.push(nx / l, -ny / l, nz / l);
    return position.length / 3 - 1;
  };
  const wave = ripples(seed);
  const o = [0, 0, 0];
  let depth = 0;
  for (let q = 0; q < nodes.length; q++) {
    const k = nodes[q];
    const x = (k % N) * STEP;
    const y = Math.floor(k / N) * STEP;
    const g = q * 4;
    const slope = (d, a, b) => ((u[k + d] - u[k]) * a) / (b * (a + b)) + ((u[k] - u[k - d]) * b) / (a * (a + b));
    const ux = slope(1, gaps[g], gaps[g + 1]);
    const uy = slope(N, gaps[g + 2], gaps[g + 3]);
    const s = Math.sqrt(u[k]);
    const steep = swellSlope(s) / 2; // dz/dx = steep · ux / s
    const fade = Math.min(1, s / 26); // Schlieren laufen zur Kante aus
    wave(x, y, o);
    const z = swell(s);
    front[k] = push(x, y, Math.max(0.2, z + o[0] * fade), -steep * ux - o[1] * fade * s, -steep * uy - o[2] * fade * s, s);
    push(x, y, -z * BACK, -steep * BACK * ux, -steep * BACK * uy, -s);
    depth = Math.max(depth, z * BACK);
    if (q % 400 === 399) yield;
  }
  yield;

  // Ecken auf der Kante: genau zwischen einem Punkt innen und einem außen, Normale liegt in der Bildebene
  const edges = new Map();
  const slopeAt = (k, d) => f[k + d] - f[k - d];
  const edge = (a, b) => {
    const key = a < b ? a * 2 * N * N + b : b * 2 * N * N + a;
    let v = edges.get(key);
    if (v === undefined) {
      const t = f[a] / (f[a] - f[b]);
      const mix = (p, q) => p + (q - p) * t;
      v = push(
        mix(a % N, b % N) * STEP, mix(Math.floor(a / N), Math.floor(b / N)) * STEP, 0,
        -mix(slopeAt(a, 1), slopeAt(b, 1)), -mix(slopeAt(a, N), slopeAt(b, N)), 0,
      );
      edges.set(key, v);
    }
    return v;
  };
  const index = [];
  const ring = [];
  for (let j = 0; j < N - 1; j++) {
    for (let i = 0; i < N - 1; i++) {
      const k = j * N + i;
      const c = [k, k + N, k + N + 1, k + 1]; // gegen den Uhrzeigersinn von vorn gesehen
      let inside = 0;
      for (const v of c) if (f[v] > 0) inside++;
      if (!inside) continue;
      const saddle = inside === 2 && f[c[0]] > 0 === f[c[2]] > 0;
      ring.length = 0; // [Ecke, auf der Kante?]
      for (let e = 0; e < 4; e++) {
        const a = c[e];
        const b = c[(e + 1) % 4];
        if (f[a] > 0) ring.push(front[a], 0);
        if (f[a] > 0 !== f[b] > 0) ring.push(f[a] > 0 ? edge(a, b) : edge(b, a), 1);
      }
      const n = ring.length / 2;
      const tri = (p, q, r) => {
        index.push(ring[p * 2], ring[q * 2], ring[r * 2]);
        const back = (v) => ring[v * 2] + (ring[v * 2 + 1] ? 0 : 1);
        index.push(back(p), back(r), back(q));
      };
      if (saddle && f[c[0]] + f[c[1]] + f[c[2]] + f[c[3]] <= 0) {
        // zwei Ecken schräg gegenüber, dazwischen außen: zwei einzelne Zipfel
        const first = f[c[0]] > 0 ? 0 : 1; // Lage der ersten inneren Ecke im Ring
        const p = first ? 1 : 0;
        tri(p, p + 1, (p + n - 1) % n);
        tri((p + 3) % n, (p + 4) % n, (p + 2) % n);
      } else for (let t = 1; t < n - 1; t++) tri(0, t, t + 1);
    }
    if (j % 8 === 7) yield;
  }
  return { position: new Float32Array(position), normal: new Float32Array(normal), index: new Uint16Array(index), depth };
}
