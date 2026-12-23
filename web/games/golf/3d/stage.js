// Bühnenbau: Werkzeug für die Kulissen. Eine Anordnung (sets.js) sagt nur, WAS WO steht – in Feldkoordinaten, ohne
// Höhen und ohne three.js. raise() macht daraus in Schritten (siehe GolfScene.build) Gelände, Wege, Wasser,
// Requisiten, Lichtscheine und Leben:
//   selten vorkommende Requisiten  → in ein gemeinsames Netz je Material gebacken (ein Zeichenaufruf)
//   häufige (Tannen, Häuser …)     → Instanzen
//   Wege, Plätze, Markierungen     → ein Netz, das sich ans Gelände schmiegt
//   Schein, Funken, Lichterketten  → eine Punktwolke, Rauch eine zweite
// Lichtkegel sind in die Eckfarben des Bodens gerechnet; echte Lichter gibt es nur so viele, wie die Grafikstufe erlaubt.
import * as T from '../../../vendor/three.module.min.js';
import { BELOW } from './field.js';
import { Builder, X, Z, faceUp, mix, rgb } from './geometry.js';
import { coat, painted } from './materials.js';
import { PROPS, propMesh } from './props.js';
import { TAU, boundsOf, circle, edgeDist, inside, offset } from './shapes.js';
import { WAVE_TILE, blobTexture, scrolling, waterTexture } from './textures.js';

const GROUND_DROP = 30; // Gelände liegt so weit unter der Bahn
const LAMP = { color: '#ff9d45', power: 60000, reach: 700 };
/** Geländenetz: gerade so groß, dass die Kamera nie über den Rand sieht. */
const GRID = { x0: -900, y0: -1080, w: 3400, h: 2280, nx: 85, ny: 57 };

/** Weiche Kurve durch alle Punkte, etwa alle step Einheiten ein Zwischenpunkt. */
export function curve(points, step = 34, closed = false) {
  const n = points.length;
  const at = (i) => (closed ? points[(i + n) % n] : points[Math.max(0, Math.min(n - 1, i))]);
  const out = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const m = Math.max(1, Math.round(Math.hypot(c[0] - b[0], c[1] - b[1]) / step));
    for (let k = 0; k < m; k++) {
      const t = k / m;
      out.push([0, 1].map((q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t * t * t)));
    }
  }
  if (!closed) out.push(points[n - 1]);
  return out;
}

const lineDist = (x, y, line) => {
  let best = Infinity;
  for (let i = 0; i + 1 < line.length; i++) {
    const [a, b] = [line[i], line[i + 1]];
    const [ex, ey] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (y - a[1]) * ey) / (ex * ex + ey * ey || 1)));
    best = Math.min(best, Math.hypot(x - a[0] - ex * t, y - a[1] - ey * t));
  }
  return best;
};

export class Stage {
  constructor(s) {
    this.s = s;
    this.rnd = s.rnd;
    const { x0, y0, x1, y1 } = s.box;
    Object.assign(this, { L: x0, T: y0, R: x1, B: y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 });
    this.zoom = Math.max((x1 - x0) / 1300, (y1 - y0) / 640); // wie weit die Kamera für diese Bahn zurücktritt
    this.items = [];
    this.ways = []; // { line, width, … }
    this.areas = []; // Plätze und Beete { poly, color, lift }
    this.lakes = [];
    this.marks = []; // Fahrbahnstriche und Seile: freie Vierecke
    this.lights = []; // gemalte Lichter { x, y, up, color, power }
    this.sparks = []; // leuchtende Punkte { n, put(t, i, o) }
    this.puffs = []; // Rauch
    this.missed = []; // fest geplante Stücke, für die kein Platz war (die Tests erwarten: keins)
  }

  // ---------- Platz ----------
  /** Kommt das jemals ins Bild, auch wenn die Kamera dem Ball folgt? */
  seen(x, y, rad = 0, h = 0) {
    const near = this.cy + 560 * this.zoom;
    if (y - rad - h * 0.55 > near || y + rad < this.cy - 1010 * this.zoom) return false;
    return Math.abs(x - this.cx) < 900 * this.zoom + Math.max(0, near - y) * 0.37 + rad;
  }

  /** Requisiten stehen nie auf der Bahn und verdecken sie aus Sicht der Kamera nicht. */
  clear(x, y, rad, h) {
    const { areas, box, course } = this.s;
    if (y + rad > box.y0 - 60 && y - h * 1.12 - rad < box.y1 + 60 && x + rad > box.x0 - 60 && x - rad < box.x1 + 60) {
      if (areas.some((a) => inside(x, y, a) || edgeDist(x, y, a) < rad + 38)) return false;
      for (let k = 20; k < h * 1.12; k += 20) {
        if (areas.some((a) => inside(x, y - k, a) || inside(x - rad * 0.6, y - k, a) || inside(x + rad * 0.6, y - k, a))) return false;
      }
      if (course.rooms && x > box.x0 && x < box.x1 && y > box.y0 && y < box.y1) return false; // Zwischenraum getrennter Räume bleibt frei
    }
    // Ventilatoren stehen direkt an der Bande
    return !(course.zones ?? []).some((z) => z.type === 'wind' && x > z.poly[0][0] - rad && x < z.poly[1][0] + rad && edgeDist(x, y, areas[0]) < rad + 100 && z.dir[1] * (y - this.cy) < 0);
  }

  /** Frei von Bahn, anderen Stücken, Wegen und Wasser? */
  free(x, y, rad, h, gap = 1) {
    if (!this.clear(x, y, rad, h)) return false;
    if (this.items.some((o) => o.rad && Math.hypot(o.x - x, o.y - y) < (o.rad + rad) * gap)) return false;
    if (this.ways.some((w) => !w.loose && lineDist(x, y, w.line) < w.width / 2 + rad * 0.75)) return false;
    if (this.areas.some((a) => a.keep && inside(x, y, a.poly))) return false;
    return !this.lakes.some((l) => inside(x, y, l.poly) || edgeDist(x, y, l.poly) < rad * 0.6 + 12);
  }

  // ---------- Aufstellen ----------
  /**
   * Ein Stück aufstellen, wenn dort Platz ist.
   * @param {{turn?:number, size?:number, v?:number, gap?:number, on?:boolean, up?:number}} [o] on: darf auf Weg, Platz oder
   *   Wasser stehen und andere Stücke berühren
   */
  put(kind, x, y, { turn = 0, size = 1, v = 0, gap = 1, on = false, up = 0 } = {}) {
    const p = PROPS[kind];
    const rad = p.rad * size;
    if (!(on ? this.clear(x, y, Math.min(rad, on === true ? rad : on), p.h * size) : this.free(x, y, rad, p.h * size, gap))) return null;
    if (!this.seen(x, y, rad, p.h * size)) return null;
    const item = { kind, x, y, turn, size, rad: on === true ? Math.min(rad, 16) : on ? 0 : rad, foot: rad, v: v % (p.variants ?? 1), up };
    this.items.push(item);
    for (const [dx, dy, dz, color, power, halo = 150] of p.lights?.(item.v, this.winter) ?? []) {
      const [c, q] = [Math.cos(turn), Math.sin(turn)];
      this.light(x + (dx * c + dz * q) * size, y + (dz * c - dx * q) * size, dy * size + up, color, power * size, halo * size);
    }
    for (const [dx, dy, dz, amount = 1] of p.smoke ?? []) this.smoke(x + dx * size, y + dz * size, dy * size, amount);
    return item;
  }

  /** Fest geplantes Stück (Blickfang). Passt es nicht, ist die Anordnung falsch. */
  piece(kind, x, y, o) {
    const item = this.put(kind, x, y, o);
    if (!item) this.missed.push(`${kind} ${Math.round(x)}/${Math.round(y)}`);
    return item;
  }

  /** n Stücke zufällig in einem Bereich [x0, y0, x1, y1] verteilen. */
  scatter(kind, n, [x0, y0, x1, y1], { gap = 1, size = [0.75, 1.25], turn = null } = {}) {
    const r = this.rnd;
    const p = PROPS[kind];
    for (let i = 0, k = 0; i < n * 12 && k < n; i++) {
      const o = { size: size[0] + r() * (size[1] - size[0]), turn: turn === null ? (p.facing ? (r() - 0.5) * 0.7 : r() * TAU) : turn, v: Math.floor(r() * 6), gap };
      const [x, y] = [x0 + r() * (x1 - x0), y0 + r() * (y1 - y0)];
      if (Math.abs(x - this.cx) < 260 && y > this.cy + 410 * this.zoom) continue; // dort steht das Bahnschild
      if (this.put(kind, x, y, o)) k++;
    }
  }

  /** Teilstücke (Zaun, Hecke, Mauer) an einer Linie aneinanderreihen; wo kein Platz ist, bleibt eine Lücke. */
  row(kind, points, { size = 1, on = 20, step = PROPS[kind].len * size, v = 0 } = {}) {
    for (let i = 0; i + 1 < points.length; i++) {
      const [a, b] = [points[i], points[i + 1]];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.max(1, Math.round(l / step));
      for (let k = 0; k < n; k++) {
        const [x, y] = [0, 1].map((q) => a[q] + ((b[q] - a[q]) * (k + 0.5)) / n);
        if (this.ways.some((w) => !w.loose && lineDist(x, y, w.line) < w.width / 2 + 26)) continue;
        this.put(kind, x, y, { turn: -Math.atan2(b[1] - a[1], b[0] - a[0]), size, on, v: v + k });
      }
    }
  }

  // ---------- Boden ----------
  /** Weg oder Straße. loose: Requisiten dürfen darauf stehen. */
  way(points, width, o = {}) {
    const line = o.straight ? points : curve(points);
    this.ways.push({ line, width, color: '#7a7468', edge: null, rim: 7, grain: 0.1, ...o });
    return line;
  }

  /** Platz, Beet, Teppich: ebenes Vieleck. keep: bleibt frei von Requisiten. */
  area(poly, color, { lift = 2.2, keep = false } = {}) {
    this.areas.push({ poly, color, lift, keep });
  }

  rect(x, y, w, h, color, o) {
    this.area([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], color, o);
  }

  disc(x, y, r, color, o) {
    this.area(circle(x, y, r, 28), color, o);
  }

  /** Strich auf der Fahrbahn; gap > 0: gestrichelt. */
  stripe(a, b, width, color, { dash = 0, gap = 0, lift = 4 } = {}) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [ux, uy] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    for (let t = 0; t < l; t += dash + gap || l) {
      const e = dash ? Math.min(l, t + dash) : l;
      this.marks.push({ color, at: [[t, -1], [t, 1], [e, 1], [e, -1]].map(([k, q]) => [a[0] + ux * k - uy * q * width * 0.5, a[1] + uy * k + ux * q * width * 0.5, lift]) });
    }
  }

  /** Gewässer; tones: [Ufer, flach, tief], shore: Farbe des Uferstreifens, slope: wie weit das flache Wasser reicht. */
  lake(points, { tones = ['#3b6f80', '#245468', '#173f56'], shore = '#8d8468', width = 30, slope = 1 } = {}) {
    const poly = curve(points, 46, true);
    this.lakes.push({ poly, tones, shore, width, slope });
    const b = boundsOf(poly);
    const near = [Math.max(b.x0, this.cx - 1000), Math.max(b.y0, this.cy - 700), Math.min(b.x1, this.cx + 1000), Math.min(b.y1, this.cy + 560)];
    // Lichtreflexe auf dem Wasser bzw. Kratzer und Risse im Eis
    for (let i = 0; i < 46; i++) {
      const [x, y] = [near[0] + this.rnd() * (near[2] - near[0]), near[1] + this.rnd() * (near[3] - near[1])];
      const l = 12 + this.rnd() * 26;
      const a = this.winter ? this.rnd() * 3 : 0;
      const end = [x + Math.cos(a) * l * (this.winter ? 2.4 : 1), y + Math.sin(a) * l * 2.4];
      if (inside(x, y, poly) && inside(...end, poly) && edgeDist(x, y, poly) > 20) this.stripe([x, y], end, this.winter ? 2 : 2.6, this.winter ? '#c9d8ee' : '#79a5ad', { lift: 2.6 });
    }
    return poly;
  }

  // ---------- Licht und Leben ----------
  light(x, y, up, color = LAMP.color, power = 1, halo = 150) {
    this.lights.push({ x, y, up, color, power, halo });
  }

  /** Rauchfahne; steht bei t = 0 (ruhige Darstellung) schon schön verteilt da. */
  smoke(x, y, up, amount = 1) {
    const tone = this.winter ? [0.13, 0.14, 0.24] : [0.4, 0.42, 0.52]; // vor Schnee dunkler, sonst sieht man ihn nicht
    this.puffs.push({ x, y, up, n: 7, put: (t, i, o) => {
      const p = (t * 0.09 + i / 7 + Math.abs(x) * 0.01) % 1;
      o.move((Math.sin(p * 5 + i) * 8 + 120) * p, p * 16 * amount, 125 * p); // zieht mit dem Wind über die Dächer – steil nach oben verließe er sofort das Bild
      o.color(...tone, 0.6 * Math.sin(Math.PI * Math.min(1, p * 1.05 + 0.04)) * (1 - p * 0.5));
      o.size = (60 + p * 150) * amount;
    } });
  }

  /** Lichterkette zwischen zwei Punkten in Höhe up. */
  garland(a, b, up, { sag = 26, colors = ['#ffc45c', '#ff8a5c', '#8fd0ff', '#ffe9b8'], step = 34, size = 42 } = {}) {
    const n = Math.max(3, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    const at = (f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, up - sag * 4 * f * (1 - f)];
    for (let i = 0; i < n; i++) {
      const [p, q] = [at(i / n), at((i + 1) / n)];
      this.marks.push({ color: '#23243a', at: [[p[0], p[1] - 1.3, p[2]], [p[0], p[1] + 1.3, p[2]], [q[0], q[1] + 1.3, q[2]], [q[0], q[1] - 1.3, q[2]]] });
    }
    const c = colors.map(rgb);
    this.sparks.push({ x: 0, y: 0, up: 0, flat: true, n: n - 1, put: (t, i, o) => {
      const [x, y, h] = at((i + 1) / n);
      o.move(x, this.hill(x, y) + GROUND_DROP + h - 4, y);
      const k = 0.78 + 0.22 * Math.sin(t * 1.7 + i * 2.4 + a[0]);
      o.color(...c[i % c.length], k);
      o.size = size;
    } });
  }

  /** Glühwürmchen in einem Bereich. */
  flies(n, [x0, y0, x1, y1], color = '#d8ff7a') {
    const spots = [];
    for (let i = 0; i < n * 8 && spots.length < n; i++) {
      const p = [x0 + this.rnd() * (x1 - x0), y0 + this.rnd() * (y1 - y0), 22 + this.rnd() * 46];
      if (this.clear(p[0], p[1], 30, 60) && this.seen(p[0], p[1])) spots.push(p);
    }
    const c = rgb(color);
    this.sparks.push({ x: 0, y: 0, up: 0, n: spots.length, put: (t, i, o) => {
      const [x, y, h] = spots[i];
      o.move(x + Math.sin(t * 0.5 + i * 1.9) * 26, this.hill(x, y) + GROUND_DROP + h + Math.sin(t * 0.8 + i) * 12, y + Math.cos(t * 0.4 + i * 2.7) * 22);
      o.color(...c, 0.35 + 0.6 * Math.max(0, Math.sin(t * 1.3 + i * 2.1 + 1)));
      o.size = 15;
    } });
  }

  /** Feuerschein mit aufsteigenden Funken. */
  fire(x, y, up, n = 7) {
    this.sparks.push({ x, y, up, n, put: (t, i, o) => {
      const p = (t * 0.45 + i / n) % 1;
      o.move(Math.sin(i * 2.4 + p * 5) * 9, p * 62, Math.cos(i * 1.7) * 7);
      o.color(1, 0.55 - p * 0.3, 0.12, (1 - p) * 0.9);
      o.size = i ? 9 : 14;
    } });
  }

  /** Kleines Feuerwerk über den Dächern, weit weg und gedämpft; in Ruhe unsichtbar. */
  fireworks(spots) {
    const colors = ['#ffd38a', '#ff8f9c', '#9fd4ff', '#c9a8ff'].map(rgb);
    const n = 22;
    spots.forEach(([x, y, up], k) => this.sparks.push({ x, y, up, n, put: (t, i, o) => {
      const cycle = t / 5.2 + k * 0.47;
      const p = (cycle % 1) * 2.6;
      const c = colors[(Math.floor(cycle) + k) % colors.length];
      const a = i * 2.39996;
      const f = 1 - 2 * ((i + 0.5) / n);
      const q = 58 * (1 - (1 - Math.min(1, p)) ** 3);
      const ring = Math.sqrt(1 - f * f);
      o.move(Math.cos(a) * ring * q, f * q - 26 * p * p, Math.sin(a) * ring * q * 0.5);
      o.color(...c, t && p < 1 ? 0.8 * (1 - p) ** 0.8 : 0);
      o.size = 46;
      if (i) return;
      o.move(0, -40, 40); // Widerschein auf Dächern und Schnee
      o.color(...c, t && p < 1 ? 0.5 * (1 - p) : 0);
      o.size = 620;
    } }));
  }

  /** Bewegtes Stück: move(t, setzen) legt mit setzen(i, x, y, turn, up) die Lage der n Exemplare fest (t = 0: Ruhelage). */
  moving(kind, n, move, { v = 0 } = {}) {
    this.movers = [...(this.movers ?? []), { kind, n, move, v }];
  }

  // ---------- Bauen ----------
  *raise() {
    this.ground();
    yield;
    this.props();
    this.actors();
    yield;
    const rest = this.realLights();
    this.shine = this.painter(rest);
    this.groundMesh();
    yield;
    this.flats();
    this.water();
    this.halos();
    this.cloud('Rauch', this.puffs, { blending: T.NormalBlending, opacity: 1 });
    this.cloud('Funken', this.sparks, { blending: T.AdditiveBlending, opacity: 1, toneMapped: false });
  }

  /** Höhen auf dem Raster; hill() rechnet genau auf den Dreiecken des Netzes, damit Wege weder schweben noch versinken. */
  ground() {
    const { s } = this;
    const { x0, y0, w, h, nx, ny } = GRID;
    const base = (x, y) => s.height(x, y) - GROUND_DROP;
    const q = [s.rnd() * 9, s.rnd() * 9, s.rnd() * 9];
    const b = s.box;
    const natural = (x, y) => {
      if (!s.world.hills) return base(x, y);
      const far = Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.y0 - y, 0, y - b.y1));
      let d = far;
      if (far < 230) {
        d = Infinity;
        for (const a of s.areas) d = Math.min(d, inside(x, y, a) ? 0 : edgeDist(x, y, a));
      }
      const k = Math.min(1, Math.max(0, (d - 50) / 180));
      return base(x, y) + k * (16 * Math.sin(x / 130 + q[0]) * Math.cos(y / 110 + q[1]) + 9 * Math.sin(x / 47 + y / 61 + q[2]) + 8);
    };
    const shores = this.lakes.map(({ poly }) => ({ poly: poly.length > 40 ? poly.filter((_, i) => i % 3 === 0) : poly, box: boundsOf(poly) }));
    const [dx, dy] = [w / nx, h / ny];
    const row = nx + 1;
    const grid = (this.grid = new Float32Array(row * (ny + 1)));
    for (let j = 0; j <= ny; j++) {
      for (let i = 0; i <= nx; i++) {
        const [x, y] = [x0 + i * dx, y0 + j * dy];
        let up = natural(x, y);
        for (const l of shores) {
          if (x < l.box.x0 - 190 || x > l.box.x1 + 190 || y < l.box.y0 - 190 || y > l.box.y1 + 190) continue;
          const d = inside(x, y, l.poly) ? 0 : edgeDist(x, y, l.poly);
          const k = Math.min(1, Math.max(0, (d - 60) / 130));
          up = -GROUND_DROP - 3 + (up + GROUND_DROP + 3) * k * k * (3 - 2 * k);
        }
        grid[j * row + i] = up;
      }
    }
    if (s.world.hills) this.level(grid);
    this.hill = (x, y) => {
      const u = Math.max(0, Math.min(nx - 0.001, (x - x0) / dx));
      const v = Math.max(0, Math.min(ny - 0.001, (y - y0) / dy));
      const [i, j] = [Math.floor(u), Math.floor(v)];
      const [fx, fy] = [u - i, v - j];
      const a = j * row + i;
      return fy > fx
        ? grid[a] + (grid[a + row] - grid[a]) * fy + (grid[a + row + 1] - grid[a + row]) * fx
        : grid[a] + (grid[a + 1] - grid[a]) * fx + (grid[a + row + 1] - grid[a + 1]) * fy;
    };
  }

  /** Unter breiten Stücken ist das Gelände eben, sonst versänke die halbe Kante im Hügel. */
  level(grid) {
    const { x0, y0, w, h, nx, ny } = GRID;
    const [dx, dy] = [w / nx, h / ny];
    for (const it of this.items) {
      if (it.foot < 40 || PROPS[it.kind].many || PROPS[it.kind].len || it.kind === 'rock') continue;
      const reach = it.foot + 34;
      const [i0, i1] = [Math.max(0, Math.floor((it.x - reach - x0) / dx)), Math.min(nx, Math.ceil((it.x + reach - x0) / dx))];
      const [j0, j1] = [Math.max(0, Math.floor((it.y - reach - y0) / dy)), Math.min(ny, Math.ceil((it.y + reach - y0) / dy))];
      const mid = grid[Math.round((it.y - y0) / dy) * (nx + 1) + Math.round((it.x - x0) / dx)];
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const d = Math.hypot(x0 + i * dx - it.x, y0 + j * dy - it.y);
          if (d < reach) grid[j * (nx + 1) + i] += (mid - grid[j * (nx + 1) + i]) * Math.min(1, (reach - d) / 24);
        }
      }
    }
  }

  groundMesh() {
    const { s, grid } = this;
    const { x0, y0, w, h, nx, ny } = GRID;
    const n = grid.length;
    const [pos, uv, col] = [new Float32Array(n * 3), new Float32Array(n * 2), new Float32Array(n * 3)];
    const index = new Uint16Array(nx * ny * 6);
    for (let j = 0, k = 0, q = 0; j <= ny; j++) {
      for (let i = 0; i <= nx; i++, k++) {
        const [x, y] = [x0 + (w * i) / nx, y0 + (h * j) / ny];
        pos.set([X(x), grid[k], Z(y)], k * 3);
        uv.set([x, y], k * 2);
        col.set(this.shine(x, y, grid[k]), k * 3);
        if (i === nx || j === ny) continue;
        const [a, b] = [k, k + nx + 1];
        index.set([a, b, b + 1, a, b + 1, a + 1], q);
        q += 6;
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('uv', new T.BufferAttribute(uv, 2));
    g.setAttribute('color', new T.BufferAttribute(col, 3));
    g.setIndex(new T.BufferAttribute(index, 1));
    g.computeVertexNormals();
    s.mesh(g, s.world.ground(s), { cast: false, order: BELOW.ground });
  }

  /** Helligkeit des Bodens unter allen gemalten Lichtern, als Faktor [r, g, b]. */
  painter(lights) {
    const white = [1, 1, 1];
    const list = lights.map((l) => ({ ...l, tone: mix(l.color, white, 0.25), h: this.hill(l.x, l.y) + l.up }));
    const far = LAMP.reach ** 2;
    return (x, y, z) => {
      const out = [1, 1, 1];
      for (const l of list) {
        const up = l.h - z;
        const flat = (l.x - x) ** 2 + (l.y - y) ** 2;
        if (flat > far || up <= 0) continue;
        const d2 = flat + up * up;
        const fade = Math.max(0, 1 - (d2 / far) ** 2);
        const k = Math.min(3, ((l.power * LAMP.power) / d2) * fade * fade * (up / Math.sqrt(d2)) / 1.9); // 1,9: so hell ist der Boden ohne Laterne etwa
        for (let c = 0; c < 3; c++) out[c] = Math.min(5, out[c] + l.tone[c] * k);
      }
      return out;
    };
  }

  /** Die mittigste Laterne wirft echtes Licht (so viele, wie die Stufe erlaubt). @returns die übrigen Lichter */
  realLights() {
    const { s } = this;
    const order = [...this.lights].filter((l) => l.power >= 0.99).sort((a, b) => Math.hypot(a.x - this.cx, a.y - this.cy) - Math.hypot(b.x - this.cx, b.y - this.cy));
    const real = [];
    for (let k = 0; k < s.quality.lights; k++) {
      const spot = order[k];
      const power = spot ? LAMP.power * Math.min(1, spot.power) : 0;
      const l = new T.PointLight(spot?.color ?? LAMP.color, power, LAMP.reach, 2); // Anzahl bleibt je Stufe gleich (sonst übersetzt three.js neu)
      if (spot) {
        l.position.set(X(spot.x), this.hill(spot.x, spot.y) + spot.up, Z(spot.y));
        real.push(spot);
      }
      s.root.add(l);
      if (s.world.flicker) s.anim((t) => { l.intensity = power * (1 + 0.07 * Math.sin(t * 11) + 0.05 * Math.sin(t * 17)); });
    }
    return this.lights.filter((l) => !real.includes(l));
  }

  /** Requisiten: gebacken oder als Instanzen. */
  props() {
    const { s } = this;
    this.solid = []; // alle Netze mit Requisiten (für die Prüfung „nichts verdeckt die Bahn“)
    const many = new Map();
    const baked = new Map();
    for (const it of this.items) {
      const p = PROPS[it.kind];
      it.z = this.hill(it.x, it.y) + it.up - (it.up ? 0 : 2);
      const material = p.material ?? painted;
      const cast = p.shadow !== false;
      const [map, key] = p.many ? [many, `${it.kind} ${it.v}`] : [baked, `${material.name} ${cast}`];
      if (!map.has(key)) map.set(key, { material, cast, list: [] });
      map.get(key).list.push(it);
    }
    for (const { list, material, cast } of many.values()) {
      const g = propMesh(s.pool, list[0].kind, list[0].v, this.winter);
      const o = s.instances(g, material(s.pool), list.length, { cast, shared: true });
      this.solid.push(o);
      list.forEach((it, i) => o.setMatrixAt(i, s.matrix(X(it.x), it.z, Z(it.y), it.turn, it.size)));
    }
    for (const { list, material, cast } of baked.values()) this.solid.push(s.mesh(this.bake(list), material(s.pool), { cast }));
  }

  /** Viele Requisiten zu einem Netz verschmelzen. */
  bake(list) {
    const sources = list.map((it) => propMesh(this.s.pool, it.kind, it.v, this.winter).attributes);
    const total = sources.reduce((n, a) => n + a.position.count, 0);
    const [pos, nor, col] = [new Float32Array(total * 3), new Float32Array(total * 3), new Float32Array(total * 3)];
    const uv = new Float32Array(total * 2);
    const gloss = sources.some((a) => a.gloss) ? new Float32Array(total) : null;
    let o = 0;
    list.forEach((it, k) => {
      const a = sources[k];
      const [p, n] = [a.position.array, a.normal.array];
      const [c, q] = [Math.cos(it.turn), Math.sin(it.turn)];
      const [x, z] = [X(it.x), Z(it.y)];
      for (let i = 0; i < p.length; i += 3) {
        const j = o * 3 + i;
        pos[j] = x + (p[i] * c + p[i + 2] * q) * it.size;
        pos[j + 1] = it.z + p[i + 1] * it.size;
        pos[j + 2] = z + (p[i + 2] * c - p[i] * q) * it.size;
        nor[j] = n[i] * c + n[i + 2] * q;
        nor[j + 1] = n[i + 1];
        nor[j + 2] = n[i + 2] * c - n[i] * q;
      }
      col.set(a.color.array, o * 3);
      uv.set(a.uv.array, o * 2);
      if (gloss && a.gloss) gloss.set(a.gloss.array, o);
      o += a.position.count;
    });
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('normal', new T.BufferAttribute(nor, 3));
    g.setAttribute('uv', new T.BufferAttribute(uv, 2));
    g.setAttribute('color', new T.BufferAttribute(col, 3));
    if (gloss) g.setAttribute('gloss', new T.BufferAttribute(gloss, 1));
    return g;
  }

  /** Fahrende Autos, laufende Kisten, drehende Räder: je Sorte ein Zeichenaufruf ohne eigenen Schatten. */
  actors() {
    const { s } = this;
    for (const { kind, n, move, v } of this.movers ?? []) {
      const o = s.instances(propMesh(s.pool, kind, v, this.winter), (PROPS[kind].material ?? painted)(s.pool), n, { cast: false, shared: true });
      this.solid.push(o);
      const set = (i, x, y, turn = 0, up = 0, tilt = 0) => {
        const spin = this.spin ?? (this.spin = new T.Euler(0, 0, 0, 'YXZ'));
        spin.set(0, turn, tilt);
        o.setMatrixAt(i, s.pose(X(x), this.hill(x, y) + up, Z(y), spin, 1, 1, 1));
      };
      let shown = null;
      s.anim((t) => {
        if (t === shown) return;
        shown = t;
        move(t, set);
        o.instanceMatrix.needsUpdate = true;
      });
    }
  }

  flats() {
    const g = new Builder();
    const noise = (x, y) => Math.sin(x * 0.071 + y * 0.053) * Math.sin(x * 0.043 - y * 0.087);
    const put = (x, y, up, color, grain = 0) => {
      const z = this.hill(x, y) + up;
      const lit = this.shine(x, y, z);
      const k = 1 + grain * noise(x, y);
      return g.vertex(X(x), z, Z(y), 0, 0, [color[0] * lit[0] * k, color[1] * lit[1] * k, color[2] * lit[2] * k]);
    };
    for (const { poly, color, lift } of this.areas) {
      const c = rgb(color);
      g.polygon(poly, [], (x, y) => put(x, y, lift, c));
    }
    this.ways.forEach((w, order) => {
      const [c, e] = [rgb(w.color), rgb(w.edge ?? w.color)];
      const half = w.width / 2;
      const across = w.edge ? [[-half, e], [-half + w.rim, e], [-half + w.rim, c], [0, c], [half - w.rim, c], [half - w.rim, e], [half, e]] : [[-half, c], [0, c], [half, c]];
      const line = w.straight ? w.line.flatMap((p, i) => {
        const q = w.line[i + 1];
        if (!q) return [p];
        const n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 60);
        return Array.from({ length: n }, (_, k) => [p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n]);
      }) : w.line;
      let last = null;
      line.forEach(([x, y], i) => {
        const [a, b] = [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const [nx, ny] = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
        const ring = across.map(([d, color]) => put(x + nx * d, y + ny * d, 2.6 + order * 0.35 + (w.lift ?? 0), color, w.grain));
        if (last) for (let k = 0; k + 1 < ring.length; k++) if (across[k][0] !== across[k + 1][0]) g.quad(last[k], last[k + 1], ring[k + 1], ring[k]);
        last = ring;
      });
    });
    for (const { at, color } of this.marks) {
      const c = rgb(color);
      g.quad(...at.map(([x, y, up]) => put(x, y, up, c)));
    }
    for (const l of this.lakes) {
      const [outer, inner] = [offset(l.poly, l.width), offset(l.poly, -4)];
      const c = rgb(l.shore);
      const n = l.poly.length;
      const ring = [outer, l.poly, inner].map((p, i) => p.map(([x, y]) => put(x, y, [0.6, 4, 3.4][i], c, 0.16)));
      for (const k of [0, 1]) for (let i = 0; i < n; i++) g.quad(ring[k][i], ring[k][(i + 1) % n], ring[k + 1][(i + 1) % n], ring[k + 1][i]);
    }
    if (!g.count) return;
    this.s.mesh(faceUp(g.build()), painted(this.s.pool), { cast: false, order: BELOW.lawn });
  }

  /** Seen: am Ufer hell, zur Mitte tief; das Wellenbild zieht langsam. */
  water() {
    if (!this.lakes.length) return;
    const { s } = this;
    const g = new Builder();
    for (const l of this.lakes) {
      const tones = l.tones.map(rgb);
      const put = (color) => ([x, y]) => {
        const z = -GROUND_DROP + 1.4;
        const lit = this.shine(x, y, z);
        return g.vertex(X(x), z, Z(y), x, y, color.map((c, k) => c * (1 + (lit[k] - 1) * 0.7)));
      };
      const rings = [[0, 0], [14, 0], [38, 1], [90, 2]].map(([d, k]) => offset(l.poly, -d * l.slope).map(put(tones[k])));
      const n = l.poly.length;
      for (let k = 0; k + 1 < rings.length; k++) for (let i = 0; i < n; i++) g.quad(rings[k][i], rings[k][(i + 1) % n], rings[k + 1][(i + 1) % n], rings[k + 1][i]);
      g.polygon(offset(l.poly, -90 * l.slope), [], (x, y) => put(tones[2])([x, y]));
    }
    const built = faceUp(g.build());
    for (let i = 0; i < g.count; i++) built.attributes.normal.setXYZ(i, 0, 1, 0);
    const m = s.pool.get(`See ${this.winter}`, () => {
      if (this.winter) return coat(s.pool, { vertexColors: true, side: T.DoubleSide, gloss: 0.5, mirror: 0.5 }); // zugefroren
      const map = scrolling(s.pool, waterTexture(s.pool, '#d4dade', 'wellen'));
      map.repeat.set(0.6 / WAVE_TILE, 0.6 / WAVE_TILE);
      return coat(s.pool, { map, vertexColors: true, side: T.DoubleSide, gloss: 0.5, mirror: 0.5 });
    });
    s.mesh(built, m, { cast: false, order: BELOW.lawn });
    if (!this.winter) s.anim((t) => { m.map.offset.set((t * 0.018) % 1, (t * 0.012) % 1); });
  }

  /** Schein um Laternen, Kerzen und Fenster (liegt mit in der Funkenwolke). */
  halos() {
    const spots = this.lights.filter((l) => l.halo > 0);
    const { flicker } = this.s.world;
    this.sparks.unshift({ x: 0, y: 0, up: 0, n: spots.length, put: (t, i, o) => {
      const l = spots[i];
      o.move(l.x, this.hill(l.x, l.y) + GROUND_DROP + l.up, l.y);
      o.color(...rgb(l.color), 0.4 * (flicker ? 1 + 0.12 * Math.sin(t * 9 + i * 2.2) + 0.08 * Math.sin(t * 15 + i) : 1));
      o.size = l.halo;
    } });
  }

  /** Eine Punktwolke aus allen Quellen einer Art; Größe, Farbe und Deckkraft je Punkt. */
  cloud(key, sources, options) {
    const { s } = this;
    const n = sources.reduce((q, e) => q + e.n, 0);
    if (!n) return;
    const [pos, col, scale] = [new Float32Array(n * 3), new Float32Array(n * 4), new Float32Array(n)];
    const g = s.pool.add(new T.BufferGeometry());
    g.setAttribute('position', new T.BufferAttribute(pos, 3).setUsage(T.DynamicDrawUsage));
    g.setAttribute('color', new T.BufferAttribute(col, 4).setUsage(T.DynamicDrawUsage));
    g.setAttribute('grain', new T.BufferAttribute(scale, 1).setUsage(T.DynamicDrawUsage));
    const m = s.pool.get(`Punkte ${key}`, () => {
      const p = new T.PointsMaterial({ map: blobTexture(s.pool), size: 1, transparent: true, vertexColors: true, depthWrite: false, ...options });
      p.onBeforeCompile = sized;
      return p;
    });
    const points = new T.Points(g, m);
    points.frustumCulled = false;
    points.renderOrder = 3;
    s.root.add(points);
    let k = 0;
    let base = null;
    const o = {
      size: 1,
      move(x, up, y) {
        const [px, py] = [base.x + x, base.y + y];
        pos[k * 3] = X(px);
        pos[k * 3 + 1] = base.z + up;
        pos[k * 3 + 2] = Z(py);
      },
      color(r, gr, b, a) {
        col[k * 4] = r;
        col[k * 4 + 1] = gr;
        col[k * 4 + 2] = b;
        col[k * 4 + 3] = a;
      },
    };
    const list = sources.map((e) => ({ ...e, z: e.x || e.y ? this.hill(e.x, e.y) + e.up : -GROUND_DROP + e.up }));
    let shown = null;
    s.anim((t) => {
      if (t === shown) return; // ruhig: nichts zu tun
      shown = t;
      k = 0;
      for (const e of list) {
        base = e;
        for (let i = 0; i < e.n; i++, k++) {
          e.put(t, i, o);
          scale[k] = o.size;
        }
      }
      for (const a of [g.attributes.position, g.attributes.color, g.attributes.grain]) a.needsUpdate = true;
    });
  }
}

/** Punktgröße je Ecke. */
function sized(shader) {
  shader.vertexShader = shader.vertexShader.replace('uniform float size;', 'uniform float size;\nattribute float grain;').replace('gl_PointSize = size;', 'gl_PointSize = size * grain;');
}
