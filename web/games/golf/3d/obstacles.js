// Hindernisse: Bumper, Propeller, Pendel, Schieber, Kamine/Röhren, Wind und die Fahne.
// Bewegtes liest seine Lage jedes Bild aus der Physik (spinnerSegment, moverState, windAccel) – nichts läuft nebenher.
import * as T from '../../../vendor/three.module.min.js';
import { PORTAL_R, moverState, windAccel } from '../physics.js';
import { PORTAL_COLORS } from '../render.js';
import { X, Z, ball, box, capsule, flatDisc, lathe, merge, starGeometry, tube } from './geometry.js';
import { arrows } from './field.js';
import { coat, glow, lacquered, paintedWood } from './materials.js';
import { TAU, boundsOf } from './shapes.js';
import { beamTexture, blobTexture, flagTexture, swirlTexture } from './textures.js';

const GOLD = '#f3b92f';
const INK = '#1b1630';
const RUBBER = '#22242f';
const IRON = '#5b607a';
const KICK_S = 0.4;
// Glanz (dritter Wert je Teil, siehe merge)
const METAL = 0.95;
const STEEL = 0.75;
const GLASS = 0.6;
const PAINT = 0.4; // Lack

// ---------- Bumper ----------
/** Gummiring am Fuß: genau der Radius, an dem der Ball abprallt. */
const tire = (r) => [new T.TorusGeometry(r - 7, 7, 10, 32).rotateX(Math.PI / 2).translate(0, 11, 0), RUBBER, 0.35];

/** Fass, r = Bauch, h = Höhe; Bretter kommen aus der Holztextur. */
export function barrelParts(r, h, n = 24) {
  const body = lathe([[r * 0.8, 0], [r * 0.95, h * 0.22], [r, h * 0.5], [r * 0.95, h * 0.78], [r * 0.82, h], [r * 0.74, h], [r * 0.74, h - 4]], n);
  const uv = body.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * 0.35, uv.getX(i) * 6);
  const hoops = [[0.86, 0.08], [0.965, 0.27], [0.965, 0.73], [0.87, 0.92]].map(([k, y]) => [new T.CylinderGeometry(r * k + 1.4, r * k + 1.4, h * 0.075, n, 1, true).translate(0, h * y, 0), '#4a4d5c']);
  return [[body, '#d9b48a'], [flatDisc(r * 0.75, n).translate(0, h - 3.6, 0), '#e6c49a'], ...hoops];
}

function clockParts(r, season) {
  const parts = [[tube(r, r, 24, 0, 0, 0, 32), '#8a2f3c', PAINT], [tube(r * 0.9, r * 0.86, 5, 0, 23, 0, 32), '#fff4dc']];
  for (let k = 0; k < 12; k++) parts.push([box(k % 3 ? 2 : 3.4, 1.4, r * 0.16, 0, 28, -r * 0.7).rotateY((k / 12) * TAU), INK]);
  // Saison: fünf vor zwölf · sonst zehn nach zehn
  const [h, m] = season ? [0.05, TAU / 12] : [TAU / 6, -TAU / 6];
  parts.push([box(4.4, 1.6, r * 0.44, 0, 28.6, -r * 0.2).rotateY(h), INK], [box(3, 1.6, r * 0.62, 0, 29.4, -r * 0.29).rotateY(m), INK]);
  parts.push([tube(3.6, 3.6, 3, 0, 29, 0, 10), '#e8473f']);
  return parts;
}

/** look → Körper; r ist immer der Radius aus der Physik. */
const BUMPERS = {
  star: (r) => [[tube(r, r, 24, 0, 0, 0, 32), '#2d2c66', PAINT], [tube(r * 1.0, r * 0.94, 3, 0, 23.6, 0, 32), '#4a489a', PAINT], [starGeometry(r * 0.92, 5).translate(0, 28, 0), GOLD, METAL]],
  // Schlanke Flasche in einem Gummiring: Der Ring zeigt, wo der Ball abprallt, die Flasche behält ihre Form
  bottle: (r, season) => {
    const [glass, shine] = season ? ['#174a34', '#6fc49a'] : ['#6b2f2a', '#d99a72'];
    const q = r * 0.72;
    const streak = (x, y, z) => (Math.abs(Math.atan2(z, x) - 2.2) < 0.2 ? shine : glass); // Lichtstreif im Glas
    return [
      [lathe([[0, 2], [q * 0.94, 2], [q, 6], [q, 58], [q * 0.93, 68], [q * 0.62, 84], [q * 0.4, 94], [q * 0.36, 118]], 28), streak, GLASS],
      [new T.CylinderGeometry(q + 0.6, q + 0.6, 30, 28, 1, true).translate(0, 38, 0), '#fbeecb'],
      [new T.CylinderGeometry(q + 0.9, q + 0.9, 4, 28, 1, true).translate(0, 50, 0), season ? GOLD : '#b9432f', PAINT],
      [new T.CylinderGeometry(q + 0.9, q + 0.9, 4, 28, 1, true).translate(0, 26, 0), season ? GOLD : '#b9432f', PAINT],
      [new T.CircleGeometry(8, 5, 0.3).translate(0, 38, q + 1.6), season ? GOLD : '#b9432f'],
      [lathe([[q * 0.5, 89], [q * 0.45, 96], [q * 0.42, 118], [q * 0.5, 120], [q * 0.5, 126], [q * 0.4, 128]], 18), season ? GOLD : '#d8a24a', season ? METAL : PAINT],
      [lathe([[q * 0.4, 128], [q * 0.56, 131], [q * 0.56, 138], [q * 0.3, 144], [0, 145]], 16), season ? '#ffe19a' : '#c9955c', season ? METAL : 0],
      tire(r),
    ];
  },
  clock: clockParts,
  barrel: (r) => [...barrelParts(r * 0.84, 50), tire(r)],
  cork: (r) => [
    [lathe([[0, 0], [r * 0.7, 0], [r * 0.74, 4], [r * 0.7, 26], [r * 0.86, 32], [r * 0.9, 44], [r * 0.78, 51], [r * 0.4, 54], [0, 55]], 22), (x, y, z) => (Math.sin(x * 1.3 + y * 0.7) * Math.sin(z * 1.1 - y * 0.5) > 0.55 ? '#a8743f' : '#dcb07a')],
    [new T.TorusGeometry(r * 0.73, 1.8, 6, 24).rotateX(Math.PI / 2).translate(0, 29, 0), GOLD, METAL],
    tire(r),
  ],
  cracker: (r, season) => (season
    // Böller mit Goldbanderole und Zündschnur
    ? [
      [tube(r * 0.72, r * 0.72, 46, 0, 0, 0, 24), '#e8473f'],
      [new T.CylinderGeometry(r * 0.74, r * 0.74, 7, 24, 1, true).translate(0, 36, 0), GOLD, METAL],
      [flatDisc(r * 0.5, 20).translate(0, 46.6, 0), GOLD, METAL],
      [new T.TorusGeometry(9, 1.5, 6, 12, Math.PI * 0.9).translate(9, 46, 0), '#e5d3a8'],
      [ball(4.4, 18, 48, 0, 8, 6), [6, 3.4, 0.9]],
      tire(r),
    ]
    // Ganzjahr: Gummipilz
    : [
      [tube(r * 0.5, r * 0.42, 22, 0, 0, 0, 18), '#fff0d6'],
      [lathe([[r * 0.84, 20], [r * 0.9, 25], [r * 0.76, 38], [r * 0.42, 48], [0, 51]], 26), (x, y, z) => {
        const a = Math.atan2(z, x);
        return Math.hypot(x, z) < r * 0.2 || (Math.abs(Math.sin(a * 2.5)) < 0.42 && y > 28 && y < 44) ? '#fff4dc' : '#e8473f';
      }, PAINT],
      tire(r),
    ]),
};
export const BUMPER_LOOKS = Object.keys(BUMPERS);
const WOODEN = ['barrel'];

/** Gleiche Bumper teilen sich einen Zeichenaufruf (Instanzen); ein Treffer staucht nur den getroffenen. */
function buildBumpers(s) {
  const groups = new Map();
  for (const b of s.course.bumpers ?? []) {
    const key = `${b.look ?? 'star'} ${b.r}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(b);
  }
  const items = [];
  for (const list of groups.values()) {
    const look = list[0].look ?? 'star';
    const g = merge(BUMPERS[look](list[0].r, s.season));
    const mesh = s.instances(g, WOODEN.includes(look) ? paintedWood(s.pool) : lacquered(s.pool), list.length);
    list.forEach((b, i) => {
      const it = { b, mesh, i, hitAt: -9 };
      it.pose = (sx, sy) => mesh.setMatrixAt(i, s.matrix(X(b.x), s.height(b.x, b.y), Z(b.y), 0, sx, sy));
      it.pose(1, 1);
      items.push(it);
    });
  }
  s.anim((clock, time, t) => {
    for (const it of items) {
      const age = t - it.hitAt;
      if (age > KICK_S && it.still) continue;
      it.still = age > KICK_S;
      const k = it.still ? 0 : Math.sin(age * 32) * it.force * (1 - age / KICK_S);
      it.pose(1 + k, 1 - k * 0.8);
      it.mesh.instanceMatrix.needsUpdate = true;
    }
  });
  /** Bumper nahe (x, y) federt; kräftig bei Gummi, sonst nur ein Zittern. */
  return (x, y, t) => {
    let best = null;
    for (const it of items) {
      const d = Math.hypot(it.b.x - x, it.b.y - y) - it.b.r;
      if (d < 46 && (!best || d < best.d)) best = { d, it };
    }
    if (best) Object.assign(best.it, { hitAt: t, still: false, force: best.it.b.kick ? 0.16 : 0.05 });
    return best?.it.b ?? null;
  };
}

// ---------- Propeller ----------
function buildSpinners(s) {
  for (const sp of s.course.spinners ?? []) {
    const wood = s.season ? '#dcb07a' : '#c98b4e';
    const g = merge([
      // Halbdicke 7 wie SPINNER_HALF in der Physik
      [capsule(sp.len, 7, 15).translate(0, 4, 0), (x) => (Math.abs(x) > sp.len * 0.36 ? '#e8473f' : wood)],
      [tube(11, 11, 27, 0, 0, 0, 18), IRON, STEEL],
      [tube(12.5, 9, 6, 0, 24, 0, 18), GOLD, METAL],
      [ball(5, 0, 32, 0, 12, 8), '#ffd977', METAL],
    ]);
    const o = s.mesh(g, lacquered(s.pool), { moves: true });
    o.position.set(X(sp.x), s.height(sp.x, sp.y), Z(sp.y));
    s.anim((t, time) => { o.rotation.y = -((sp.phase ?? 0) + sp.speed * time); });
  }
}

// ---------- Pendel ----------
/** Gewichte; der größte Umfang liegt auf Höhe des Balls und misst genau r. */
const WEIGHTS = {
  bell: (r) => [
    [lathe([[0, 66], [r * 0.3, 65], [r * 0.5, 58], [r * 0.56, 40], [r * 0.68, 24], [r * 0.9, 12], [r, 6], [r * 0.96, 3], [r * 0.8, 7], [0, 12]].reverse(), 32), '#f0b43a', METAL],
    [new T.TorusGeometry(r * 0.72, 1.8, 6, 32).rotateX(Math.PI / 2).translate(0, 20, 0), '#a8701a', METAL],
    [ball(r * 0.22, 0, 5, 0, 12, 8), '#8a5a14', STEEL],
  ],
  rocket: (r) => [
    [lathe([[0, 3], [r * 0.7, 3], [r, 9], [r, 44], [r * 0.82, 58], [r * 0.45, 70], [0, 76]], 28), '#e8473f', PAINT],
    [new T.CylinderGeometry(r + 0.6, r + 0.6, 9, 28, 1, true).translate(0, 30, 0), '#fff4dc'],
    [new T.CylinderGeometry(r + 0.8, r + 0.8, 3, 28, 1, true).translate(0, 18, 0), GOLD, METAL],
    ...[0, 1, 2, 3].map((k) => [box(2.4, 26, r * 0.5, 0, 0, r * 0.75).rotateY((k * Math.PI) / 2 + 0.4), GOLD, METAL]),
  ],
  weight: (r) => [
    [lathe([[0, 2], [r * 0.7, 2], [r, 8], [r, 24], [r * 0.8, 42], [r * 0.4, 52], [0, 54]], 28), '#4d5168', STEEL],
    [new T.CylinderGeometry(r + 0.6, r + 0.6, 7, 28, 1, true).translate(0, 16, 0), '#ffd23f'],
    [tube(6, 6, 14, 0, 52, 0, 10), '#8a8fa8', STEEL],
  ],
};

/** Welches Gewicht hängt? Außerhalb der Silvesterzeit schwingt statt der Rakete ein Eisengewicht. */
const weightOf = (m, season) => (m.look === 'rocket' && !season ? 'weight' : m.look);

const ARM_Y = 118;
function buildPendulum(s, m) {
  const y0 = s.height(m.x, m.y);
  const post = s.mesh(merge([[tube(13, 9, ARM_Y + 24, 0, -20, 0, 14), IRON, STEEL], [ball(9, 0, ARM_Y + 6, 0, 12, 8), GOLD, METAL]]), lacquered(s.pool));
  post.position.set(X(m.x), y0, Z(m.y) - 13);
  const look = weightOf(m, s.season);
  const hang = WEIGHTS[look](m.r).map(([g, c]) => [g.translate(0, 0, m.len), c]);
  const top = Math.max(...hang.map(([g]) => { g.computeBoundingBox(); return g.boundingBox.max.y; }));
  const arm = s.mesh(merge([
    ...hang,
    [box(8, 9, m.len + 22, 0, ARM_Y - 8, m.len / 2 - 5), '#c98b4e'],
    [tube(2, 2, ARM_Y - top - 6, 0, top - 2, m.len, 8), IRON, STEEL],
  ]), lacquered(s.pool), { moves: true });
  arm.position.set(X(m.x), y0, Z(m.y));
  s.anim((t, time) => { arm.rotation.y = moverState(m, time).angle; });
  // Schwingbereich auf dem Boden
  track(s, m, new T.RingGeometry(m.len - m.r, m.len + m.r, 40, 1, -Math.PI / 2 - m.amp, m.amp * 2).rotateX(-Math.PI / 2).translate(X(m.x), y0 + 1.3, Z(m.y)));
}

function track(s, m, geometry) {
  const material = s.pool.get('auflage Fahrweg', () => new T.MeshBasicMaterial({ color: '#04140c', transparent: true, opacity: 0.2, depthWrite: false, side: T.DoubleSide }));
  s.mesh(geometry, material, { cast: false, recv: false, order: 1 });
}

// ---------- Schieber ----------
/** Körper liegt längs x, Länge len + 2r, Tiefe 2r (Kapsel der Physik). */
const SLIDERS = {
  tram(len, r) {
    const l = len + 2 * r;
    const parts = [
      [capsule(len, r, 34, { round: 12 }).translate(0, 4, 0), (x, y) => (y < 14 ? '#c23a34' : '#ffd23f'), PAINT],
      [capsule(len - 8, r - 3, 7, { round: 9 }).translate(0, 38, 0), '#fff4dc'],
      [box(26, 5, r * 1.1, 0, 45, 0), '#8a8fa8'],
    ];
    for (const side of [-1, 1]) {
      const n = Math.floor((l - 40) / 34);
      for (let i = 0; i < n; i++) parts.push([box(24, 13, 1.4, (i - (n - 1) / 2) * 34, 19, side * (r + 0.2)), [2.6, 1.9, 0.9]]);
      parts.push([box(1.4, 13, r * 1.2, side * (l / 2 + 0.2), 19, 0), '#9fd0f0', GLASS], [ball(3.4, side * (l / 2), 11, 0, 8, 6), [4, 3, 1.4]]);
    }
    return parts;
  },
  barrel: (len, r) => barrelParts(r, len + 2 * r - 4).map(([g, c]) => [g.translate(0, -(len + 2 * r - 4) / 2, 0).rotateZ(Math.PI / 2), c]),
  crate(len, r) {
    const l = len + 2 * r;
    const parts = [[capsule(len, r - 1, 34, { round: 3 }), '#b9793f']];
    for (const side of [-1, 1]) {
      for (const y of [1, 27]) parts.push([box(l - 4, 7, 2, 0, y, side * (r - 0.6)), '#8a5a32']);
      for (const x of [-l / 2 + 5, 0, l / 2 - 5]) parts.push([box(7, 34, 2.4, x, 0, side * (r - 0.6)), '#8a5a32']);
      parts.push([box(2, 7, 2 * r - 4, side * (l / 2 - 1), 27, 0), '#8a5a32']);
    }
    parts.push([box(l - 14, 1.5, 7, 0, 34, 0), '#8a5a32'], [box(24, 0.8, 15, 0, 35.4, 0), '#e8473f']);
    return parts;
  },
};
const ROLLING = ['barrel'];

function buildSlider(s, m) {
  const r = (m.w ?? 22) / 2;
  const rolls = ROLLING.includes(m.look);
  const inner = s.mesh(merge(SLIDERS[m.look](m.len, r)), WOODEN.includes(m.look) ? paintedWood(s.pool) : lacquered(s.pool), { moves: true });
  const dir = Math.atan2(m.b[1] - m.a[1], m.b[0] - m.a[0]);
  const total = Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1]);
  const y0 = s.height(m.a[0], m.a[1]);
  inner.rotation.order = 'YXZ';
  s.anim((t, time) => {
    const st = moverState(m, time);
    inner.position.set(X(st.x), y0 + (rolls ? r : 0), Z(st.y));
    inner.rotation.y = -m.angle;
    // Fässer rollen genau so weit, wie sie fahren
    if (rolls) inner.rotation.x = ((st.x - m.a[0]) * Math.cos(dir) + (st.y - m.a[1]) * Math.sin(dir)) / r;
  });
  const mid = [(m.a[0] + m.b[0]) / 2, (m.a[1] + m.b[1]) / 2];
  // überstrichene Fläche: der Körper kann längs oder quer zu seiner Fahrt liegen
  const long = Math.abs(Math.cos(m.angle - dir)) * m.len + 2 * r;
  const wide = Math.abs(Math.sin(m.angle - dir)) * m.len + 2 * r;
  const along = new T.PlaneGeometry(total + long, wide).rotateX(-Math.PI / 2).rotateY(-dir).translate(X(mid[0]), y0 + 1.3, Z(mid[1]));
  track(s, m, along);
  if (m.look === 'tram') {
    // Schienen quer über die ganze Bahn
    const b = boundsOf(s.areas[0]);
    const parts = [];
    for (const k of [-0.32, 0.32]) parts.push([box(5, 1.2, b.y1 - b.y0, X(mid[0] + m.len * k), 0.6, Z((b.y0 + b.y1) / 2)), '#aab0c8', STEEL]);
    s.mesh(merge(parts), lacquered(s.pool), { cast: false });
  }
}

const MOVERS = { pendulum: buildPendulum, slider: buildSlider };
export const MOVER_KINDS = Object.keys(MOVERS);
export const MOVER_LOOKS = { pendulum: Object.keys(WEIGHTS), slider: Object.keys(SLIDERS) };

// ---------- Kamine und Röhren ----------
/**
 * Paare erkennt man an der Farbe des Rings und der Lichtsäule; das zweite Paar trägt zusätzlich helle Kerben
 * im Ring (auch ohne Farbsehen unterscheidbar). Der Ring liegt flach: Der Ball rollt ungebremst hinein.
 */
function buildPortals(s) {
  const ends = (s.course.portals ?? []).flatMap((p, i) => [p.a, p.b].map(([x, y]) => ({ x, y, r: p.r ?? PORTAL_R, i })));
  if (!ends.length) return;
  const parts = [];
  for (const { x, y, r, i } of ends) {
    const color = PORTAL_COLORS[i % PORTAL_COLORS.length];
    const y0 = s.height(x, y);
    const put = (g, c, shine) => parts.push([g.translate(X(x), y0, Z(y)), c, shine]);
    put(new T.CylinderGeometry(r, r, 30, 28, 3, true).translate(0, -15, 0), (px, py) => (s.season ? (py > y0 - 8 ? '#a8452e' : '#5a2418') : py > y0 - 8 ? '#aeb4cc' : '#4d5168'));
    const n = 24;
    for (let k = 0; k < n; k++) {
      const notch = i % 2 === 1 && k % 6 < 2;
      put(new T.RingGeometry(r + 1, r + 9, 2, 1, (k / n) * TAU, TAU / n).rotateX(-Math.PI / 2).translate(0, 2.2, 0), notch ? '#fff4dc' : color);
      // Einfassung: Backsteine (Winter) bzw. Blech
      put(new T.RingGeometry(r + 9, r + 16, 2, 1, (k / n) * TAU, TAU / n).rotateX(-Math.PI / 2).translate(0, 1.5, 0), s.season ? (k % 2 ? '#a8452e' : '#c9674a') : k % 2 ? '#8a8fa8' : '#a7adc4', s.season ? 0 : STEEL);
    }
  }
  s.mesh(merge(parts), lacquered(s.pool), { cast: false });

  const spin = s.instances(new T.CircleGeometry(1, 28).rotateX(-Math.PI / 2), s.pool.get('Wirbel', () => new T.MeshBasicMaterial({ map: swirlTexture(s.pool) })), ends.length, { cast: false, recv: false });
  const beam = s.instances(new T.CylinderGeometry(1, 1, 1, 24, 1, true).translate(0, 0.5, 0), glow(s.pool, 'Lichtsäule', { map: beamTexture(s.pool), opacity: 0.42, side: T.DoubleSide }), ends.length, { cast: false, recv: false });
  beam.renderOrder = 4;
  const c = new T.Color();
  ends.forEach((e, k) => {
    c.set(PORTAL_COLORS[e.i % PORTAL_COLORS.length]);
    spin.setColorAt(k, c);
    beam.setColorAt(k, c);
    beam.setMatrixAt(k, s.matrix(X(e.x), s.height(e.x, e.y) - 4, Z(e.y), 0, e.r + 4, 62));
  });
  s.anim((t) => {
    ends.forEach((e, k) => spin.setMatrixAt(k, s.matrix(X(e.x), s.height(e.x, e.y) - 13, Z(e.y), t * 2.4, e.r, 1)));
    spin.instanceMatrix.needsUpdate = true;
  });
}

// ---------- Wind ----------
const STREAKS = 14;
/** Wind: Pfeile am Boden, Windfahnen in der Luft, Ventilator dort, wo er herkommt. Alles schwillt mit der Böe an. */
export function buildWind(s, zone) {
  const gust = (time) => windAccel(zone, time) / (zone.accel || 1); // 0,15 … 1
  arrows(s, zone, { color: '#eef6ff', step: 92, size: 17, pulse: (time) => 0.12 + 0.5 * gust(time) });
  const b = boundsOf(zone.poly);
  const [dx, dy] = zone.dir;
  const span = dx ? b.x1 - b.x0 : b.y1 - b.y0;
  const width = dx ? b.y1 - b.y0 : b.x1 - b.x0;
  const m = s.pool.add(new T.MeshBasicMaterial({ map: blobTexture(s.pool), color: '#ffffff', transparent: true, depthWrite: false, side: T.DoubleSide }));
  const lines = s.instances(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), m, STREAKS, { cast: false, recv: false });
  lines.renderOrder = 6;
  const angle = -Math.atan2(dy, dx);
  const lanes = Array.from({ length: STREAKS }, (_, i) => ({ lane: ((i * 0.37) % 1) * 0.86 + 0.07, start: (i * 0.29) % 1, y: 12 + ((i * 17) % 34) }));
  let way = 0;
  let last = 0;
  s.anim((t, time) => {
    const f = gust(time);
    way += Math.max(0, Math.min(0.1, time - last)) * (0.3 + f * 0.75);
    last = time;
    m.opacity = 0.2 + 0.65 * f;
    lanes.forEach((q, i) => {
      const p = (q.start + way * (0.8 + q.lane * 0.5)) % 1;
      const length = (70 + 90 * f) * Math.min(1, Math.min(p, 1 - p) * 7 + 0.02); // an den Rändern ein- und ausblenden
      const along = (p - 0.5) * (span - 30);
      const across = (q.lane - 0.5) * width;
      const x = (b.x0 + b.x1) / 2 + dx * along - dy * across;
      const y = (b.y0 + b.y1) / 2 + dy * along + dx * across;
      lines.setMatrixAt(i, s.matrix(X(x), q.y + s.height(x, y), Z(y), angle, length, 1, 5));
    });
    lines.instanceMatrix.needsUpdate = true;
  });
  fan(s, zone, b, gust);
}

/** Ventilator hinter der Bande, aus der der Wind bläst. */
function fan(s, zone, b, gust) {
  const [dx, dy] = zone.dir;
  const field = boundsOf(s.areas[0]);
  const x = dx ? (dx > 0 ? field.x0 - 52 : field.x1 + 52) : (b.x0 + b.x1) / 2;
  const y = dy ? (dy > 0 ? field.y0 - 52 : field.y1 + 52) : (b.y0 + b.y1) / 2;
  const front = dy < 0; // steht vor der Bahn: niedrig halten, damit er nichts verdeckt
  const r = front ? 26 : 40;
  const hub = front ? 6 : 40;
  const turn = Math.atan2(dx, dy); // Achse z zeigt in Windrichtung
  const base = s.mesh(merge([
    [box(r * 1.3, 6, 34, 0, -30), '#3a3d55'],
    [box(9, hub + 24, 9, 0, -26, -6), '#4a4e6a'],
    [new T.TorusGeometry(r + 3, 3, 6, 28).translate(0, hub, 0), '#c9cde4', STEEL],
    [ball(6, 0, hub, 3, 10, 8), '#e8473f'],
  ]), lacquered(s.pool));
  base.position.set(X(x), 0, Z(y));
  base.rotation.y = turn;
  const blades = s.mesh(merge([0, 1, 2, 3].map((k) => [box(r * 0.42, r * 0.92, 2, 0, 3).rotateY(0.5).rotateZ((k * Math.PI) / 2), k % 2 ? '#fff4dc' : '#ffd23f'])), lacquered(s.pool), { cast: false });
  blades.position.set(X(x), hub, Z(y));
  blades.rotation.order = 'YXZ';
  blades.rotation.y = turn;
  let last = 0;
  s.anim((t, time) => {
    blades.rotation.z += Math.max(0, Math.min(0.1, time - last)) * (3 + 13 * gust(time));
    last = time;
  });
}

// ---------- Fahne ----------
function buildFlag(s) {
  const [hx, hy] = s.course.hole;
  const y0 = s.height(hx, hy);
  s.mesh(merge([[tube(1.9, 1.7, 150, 0, -41, 0, 8), '#f4f6fb'], [ball(4.4, 0, 111, 0, 12, 8), GOLD, METAL]]).translate(X(hx), y0, Z(hy)), lacquered(s.pool));
  const cloth = new T.PlaneGeometry(82, 52, 12, 3).translate(41, 0, 0);
  const m = s.pool.add(coat(s.pool, { map: flagTexture(s.pool, s.no), side: T.DoubleSide, emissive: '#5a1410' }));
  const o = s.mesh(cloth, m);
  o.position.set(X(hx) + 1, y0 + 82, Z(hy));
  const rest = cloth.attributes.position.array.slice();
  s.anim((t) => {
    const p = cloth.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = rest[i * 3];
      p.setXYZ(i, x, rest[i * 3 + 1] * (1 - x * 0.004) - x * 0.04, Math.sin(t * 4 - x * 0.09) * x * 0.1);
    }
    p.needsUpdate = true;
    cloth.computeVertexNormals();
  });
}

/** @returns {{kick:(x:number, y:number, t:number)=>object|null}} */
export function buildObstacles(s) {
  const kick = buildBumpers(s);
  buildSpinners(s);
  for (const m of s.course.movers ?? []) MOVERS[m.kind](s, m);
  buildPortals(s);
  buildFlag(s);
  return { kick };
}

